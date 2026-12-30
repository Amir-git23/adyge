import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import {
  v, FONT_DISPLAY, FONT_BODY, MiniBoard, Badge, BoardPlayerRow, scoreTextOf, HeaderButton,
  useMeasure, formatClock, useServerNow, clocksAt,
} from './Chess';
import { useServerCountdown, formatCountdown } from './useServerCountdown';
import { speak } from './speech';

// ============================================================
//  ТУРНИРНЫЙ ЭФИР НА ТВ
//  Показывается, когда идёт турнир (или набирается участники) и ни один
//  стол не выведен «на ТВ» отдельно. Данные: GET /api/tv/tournament
//  (tournament — полный снимок getTournamentDetails, boards — сводка столов
//  текущего тура) + события сокета tournament:update / tournament:boards.
//
//  Шахматы: большая «главная» доска с часами (автоматически переключается
//  на самые напряжённые партии) + лента остальных досок + таблица.
//  Другие игры («Тайна горного аула»): карточки столов — фаза, день, живые
//  игроки и таймер. Плюс таблица лидеров, сетка, лента результатов,
//  заставка начала тура и церемония награждения — с озвучкой ведущего.
// ============================================================

export interface TournamentTvProps {
  tournament: any;
  boards: any | null;
  /** ширина правой панели «Живое табло»; эфир занимает остальную часть экрана */
  sideW: number;
  /** адрес для входа с телефона (QR в режиме набора участников) */
  playUrl: string | null;
  /** открыть стол отдельно: App эмитит tv:subscribe { roomId } */
  onSelectRoom: (roomId: number) => void;
  /** закрыть эфир (вернуться к обычному экрану) */
  onClose: () => void;
}

const fmtPts = (n: any): string => {
  const x = Number(n) || 0;
  const whole = Math.floor(x);
  const frac = x - whole;
  const w = whole > 0 ? String(whole) : '';
  if (Math.abs(frac - 0.5) < 1e-9) return `${w}½`;
  if (frac === 0) return String(whole);
  return String(Math.round(x * 100) / 100);
};

const PHASE_META: Record<string, { label: string; icon: string; night?: boolean }> = {
  reveal: { label: 'Раздача ролей', icon: '🃏' },
  night: { label: 'Ночь', icon: '🌙', night: true },
  morning: { label: 'Утро', icon: '🌅' },
  speeches: { label: 'Выступления', icon: '🗣' },
  discussion: { label: 'Обсуждение', icon: '💬' },
  voting: { label: 'Голосование', icon: '🗳' },
  vote_result: { label: 'Итоги голосования', icon: '📜' },
  finished: { label: 'Партия окончена', icon: '🏁' },
};

const GAME_ICONS: Record<string, string> = { chess: '♞', checkers: '◉', mountain_aul: '🏔' };
/** Партии один на один (шахматы, шашки): доски с белыми/чёрными, контроль времени, счёт 1–0 */
const isDuelModule = (id: string | null | undefined): boolean => id === 'chess' || id === 'checkers';
const gameIcon = (id: string) => GAME_ICONS[id] || '🎲';

const MEDALS = ['🥇', '🥈', '🥉'];

const CSS = `
@keyframes trn-ticker { from { transform: translateX(0); } to { transform: translateX(-50%); } }
@keyframes trn-in { from { opacity: 0; transform: translateY(18px) scale(0.985); } to { opacity: 1; transform: none; } }
@keyframes trn-pop { 0% { transform: scale(0.6); opacity: 0; } 60% { transform: scale(1.08); opacity: 1; } 100% { transform: scale(1); } }
@keyframes trn-live { 0%, 100% { opacity: 1; } 50% { opacity: 0.35; } }
@keyframes trn-shine { from { background-position: -200% 0; } to { background-position: 200% 0; } }
@keyframes trn-confetti { 0% { transform: translateY(-10vh) rotate(0deg); opacity: 1; } 100% { transform: translateY(110vh) rotate(720deg); opacity: 0.9; } }
@keyframes trn-pulse { 0%, 100% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--tv-accent) 55%, transparent); } 50% { box-shadow: 0 0 0 10px transparent; } }
.trn-card { animation: trn-in 0.45s cubic-bezier(0.2, 0.9, 0.3, 1) both; }
.trn-scroll::-webkit-scrollbar { width: 6px; height: 6px; }
.trn-scroll::-webkit-scrollbar-thumb { background: color-mix(in srgb, var(--tv-accent) 40%, transparent); border-radius: 3px; }
`;

function cardStyle(extra?: CSSProperties): CSSProperties {
  return {
    background: 'var(--tv-card)', border: '1px solid var(--tv-border)', borderRadius: v(18),
    boxShadow: '0 10px 30px rgba(0,0,0,0.25)', fontFamily: FONT_BODY, color: 'var(--tv-text)',
    ...extra,
  };
}

// ─── Лента результатов ────────────────────────────────────────────────────

interface ResultItem { key: string; roundNumber: number; tableNumber: number; text: string; tone: 'win' | 'draw' }

function collectResults(t: any): ResultItem[] {
  const out: ResultItem[] = [];
  const isDuel = isDuelModule(t?.gameModuleId);
  for (const r of t?.rounds || []) {
    for (const tb of r.tables || []) {
      if (tb.status !== 'finished' || !tb.players?.length) continue;
      let text = '';
      let tone: ResultItem['tone'] = 'win';
      if (isDuel && tb.players.length === 2) {
        const [a, b] = tb.players;
        text = `${a.nickname} ${tb.scoreText || '—'} ${b.nickname}`;
        tone = a.draw || b.draw || (a.place === b.place) ? 'draw' : 'win';
      } else {
        const winners = tb.players.filter((p: any) => p.place === 1);
        if (winners.length === 1) text = `Стол ${tb.tableNumber}: победа — ${winners[0].nickname}`;
        else if (winners.length > 1) text = `Стол ${tb.tableNumber}: победители — ${winners.map((w: any) => w.nickname).join(', ')}`;
        else text = `Стол ${tb.tableNumber}: сыгран`;
        tone = winners.length > 1 ? 'draw' : 'win';
      }
      if (isDuel) text = `Стол ${tb.tableNumber}: ${text}`;
      out.push({ key: `${r.roundNumber}-${tb.id}`, roundNumber: r.roundNumber, tableNumber: tb.tableNumber, text, tone });
    }
  }
  // свежие туры — первыми
  return out.sort((a, b) => b.roundNumber - a.roundNumber || b.tableNumber - a.tableNumber);
}

function ResultText({ item }: { item: ResultItem }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: v(10), padding: `0 ${v(22)}`, whiteSpace: 'nowrap' }}>
      <span style={{ opacity: 0.55, fontSize: v(20) }}>тур {item.roundNumber}</span>
      <span style={{ fontWeight: 700 }}>{item.text}</span>
      <span style={{ fontSize: v(20), color: item.tone === 'draw' ? '#c7d2fe' : '#fde68a' }}>{item.tone === 'draw' ? '½' : '★'}</span>
    </span>
  );
}

// ─── Карточка стола «аула» ─────────────────────────────────────────────────

function AulTableCard({ board, index, onSelect, big }: { board: any; index: number; onSelect: (roomId: number) => void; big?: boolean }) {
  const k = big ? 1.35 : 1;
  const pub = board?.public || null;
  const players: any[] = Array.isArray(board?.players) ? board.players : [];
  const deadIds = new Set<number>((pub?.dead || []).map((d: any) => d.userId));
  const finished = board?.status === 'finished' || pub?.phase === 'finished' || pub?.status === 'finished';
  const cd = useServerCountdown(pub, pub?.phaseTotalSeconds);
  const meta = PHASE_META[pub?.phase] || { label: pub?.phase ? 'Игра идёт' : 'Ожидание игроков', icon: '⏳' };
  const alive = pub?.aliveCount ?? players.filter(p => !deadIds.has(p.userId)).length;
  const winner = pub?.winner;
  const night = !!meta.night;
  const timerOn = !finished && cd.total > 0 && cd.seconds > 0;

  const chips = players.map(p => {
    const dead = deadIds.has(p.userId);
    return (
      <span key={p.userId} style={{
        padding: `${v(4 * k)} ${v(12 * k)}`, borderRadius: 999, fontSize: v(20 * k), fontWeight: 600, whiteSpace: 'nowrap',
        background: dead ? 'rgba(148,163,184,0.10)' : 'color-mix(in srgb, var(--tv-accent) 16%, transparent)',
        border: `1px solid ${dead ? 'var(--tv-border)' : 'color-mix(in srgb, var(--tv-accent) 50%, transparent)'}`,
        color: dead ? 'var(--tv-text-dim)' : 'var(--tv-text)', textDecoration: dead ? 'line-through' : 'none', opacity: dead ? 0.7 : 1,
      }}>{p.nickname}</span>
    );
  });

  return (
    <div className="trn-card lg lg--soft" role="button" tabIndex={0} onClick={() => { if (board?.roomId != null) onSelect(board.roomId); }}
      onKeyDown={e => { if (e.key === 'Enter' && board?.roomId != null) onSelect(board.roomId); }}
      style={{
        ...cardStyle({ padding: `${v(16)} ${v(20)}`, cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: v(10), overflow: 'hidden' }),
        animationDelay: `${index * 0.05}s`,
        borderColor: finished ? 'var(--tv-border)' : 'color-mix(in srgb, var(--tv-accent) 40%, transparent)',
      }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: v(10), flexWrap: 'wrap' }}>
        <span style={{ fontFamily: FONT_DISPLAY, fontSize: v(28 * k), fontWeight: 700 }}>Стол {board?.tableNumber ?? '—'}</span>
        <Badge tone={finished ? 'dim' : 'accent'}>{finished ? 'завершён' : pub ? 'идёт' : 'ожидание'}</Badge>
        <span style={{ marginLeft: 'auto', fontSize: v(22 * k), fontWeight: 700, opacity: 0.8 }}>♥ {alive} / {players.length}</span>
      </div>

      {finished ? (
        <div style={{
          padding: `${v(14 * k)} ${v(16 * k)}`, borderRadius: v(12), fontSize: v(26 * k), fontWeight: 800, textAlign: 'center',
          background: winner === 'mafia' ? 'rgba(248,113,113,0.16)' : 'rgba(74,222,128,0.14)',
          color: winner === 'mafia' ? '#fca5a5' : '#86efac', border: '1px solid rgba(255,255,255,0.12)',
        }}>
          {winner === 'mafia' ? '🌙 Победа альмастов' : winner === 'town' ? '☀️ Победа аула' : 'Партия завершена'}
        </div>
      ) : pub ? (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: v(10), fontSize: v(24 * k), fontWeight: 700, color: night ? '#c4b5fd' : 'var(--tv-accent)' }}>
            <span style={{ fontSize: v(28 * k) }}>{meta.icon}</span>
            <span>{meta.label}</span>
            {typeof pub.dayNumber === 'number' && pub.dayNumber > 0 && <span style={{ opacity: 0.6, fontWeight: 600 }}>· день {pub.dayNumber}</span>}
            {timerOn && (
              <span style={{ marginLeft: 'auto', fontVariantNumeric: 'tabular-nums', color: cd.seconds <= 10 ? '#f87171' : 'var(--tv-text)' }}>{formatCountdown(cd.seconds)}</span>
            )}
          </div>
          {timerOn && (
            <div style={{ height: v(8), borderRadius: 4, background: 'rgba(0,0,0,0.35)', overflow: 'hidden' }}>
              <div style={{
                width: `${Math.max(0, Math.min(100, cd.fraction * 100))}%`, height: '100%', borderRadius: 4,
                background: night ? 'linear-gradient(90deg,#8b5cf6,#c4b5fd)' : 'linear-gradient(90deg,var(--tv-accent),var(--tv-gradient))',
                transition: 'width 0.25s linear',
              }} />
            </div>
          )}
        </>
      ) : (
        <div style={{ fontSize: v(22), opacity: 0.6 }}>Игроки пересаживаются за стол…</div>
      )}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: v(6) }}>{chips}</div>
    </div>
  );
}

// ─── Шахматы: компактная карточка доски ─────────────────────────────────────

function CompactBoardCard({ board, index, active, onPick, onOpen }: {
  board: any; index: number; active: boolean; onPick: () => void; onOpen: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { width } = useMeasure(ref);
  const pub = board?.public || null;
  const finished = board?.status === 'finished' || pub?.status === 'finished';
  const size = Math.max(0, Math.min(width - 2 * Math.round(width * 0.06), Math.round(width * 0.62)));
  const last = Array.isArray(pub?.history) ? pub.history[pub.history.length - 1] : null;
  const moveNo = last ? `${Math.floor((pub.history.length - 1) / 2) + 1}${last.color === 'b' ? '…' : '.'} ${last.san}` : '';
  const score = scoreTextOf(board);
  return (
    <div ref={ref} className="trn-card lg lg--soft" role="button" tabIndex={0}
      onClick={onPick} onKeyDown={e => { if (e.key === 'Enter') onPick(); }}
      style={{
        ...cardStyle({ padding: `${v(12)} ${v(16)}`, cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: v(8) }),
        animationDelay: `${index * 0.05}s`,
        borderColor: active ? 'var(--tv-accent)' : 'var(--tv-border)',
        boxShadow: active ? '0 0 0 3px color-mix(in srgb, var(--tv-accent) 35%, transparent), 0 10px 30px rgba(0,0,0,0.25)' : undefined,
        opacity: finished ? 0.72 : 1,
      }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: v(8), flexWrap: 'wrap' }}>
        <span style={{ fontFamily: FONT_DISPLAY, fontSize: v(24), fontWeight: 700 }}>Стол {board?.tableNumber ?? '—'}</span>
        {board?.tiebreak && <Badge tone="red">Тай-брейк</Badge>}
        <span style={{ marginLeft: 'auto', fontSize: v(20), color: 'var(--tv-text-dim)' }}>{finished ? (score || '—') : pub ? 'идёт' : 'ожидание'}</span>
      </div>
      <div style={{ display: 'flex', gap: v(12), alignItems: 'center' }}>
        <div style={{ position: 'relative', flexShrink: 0, alignSelf: 'center' }}>
          {pub?.board ? (
            <MiniBoard board={pub.board} size={size} lastMove={pub.lastMove} checkSquare={pub.check ? pub.checkSquare : null} checkers={pub?.game === 'checkers'} />
          ) : (
            <div style={{ width: size, height: size, borderRadius: 8, opacity: 0.35, background: 'repeating-conic-gradient(#c9a56f 0% 25%, #7a5232 0% 50%) 50% / 25% 25%' }} />
          )}
          {finished && (
            <div style={{
              position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
              background: 'rgba(8,7,12,0.62)', borderRadius: 8, fontFamily: FONT_DISPLAY, fontSize: v(40), fontWeight: 700, color: '#fde68a',
            }}>{score || '—'}</div>
          )}
        </div>
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: v(6) }}>
          <BoardPlayerRow color="w" name={board?.white?.nickname} pub={pub} />
          <BoardPlayerRow color="b" name={board?.black?.nickname} pub={pub} />
          <div style={{ fontSize: v(19), color: 'var(--tv-text-dim)', minHeight: v(24), whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {finished ? (pub?.result?.reasonText || 'Партия завершена') : moveNo ? `Ход: ${moveNo}` : 'Ожидание первого хода'}
          </div>
        </div>
      </div>
      <button type="button" onClick={e => { e.stopPropagation(); onOpen(); }}
        style={{ alignSelf: 'flex-end', padding: `${v(4)} ${v(12)}`, fontSize: v(18), fontWeight: 700, cursor: 'pointer', borderRadius: 8,
          background: 'transparent', color: 'var(--tv-accent)', border: '1px solid color-mix(in srgb, var(--tv-accent) 50%, transparent)' }}>
        Показать на ТВ →
      </button>
    </div>
  );
}

// ─── Главная шахматная доска ─────────────────────────────────────────────────

function FeaturedBoard({ board, onOpen, auto, onToggleAuto, canOpen }: {
  board: any | null; onOpen: () => void; auto: boolean; onToggleAuto: () => void; canOpen: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { width, height } = useMeasure(ref);
  const pub = board?.public || null;
  const finished = board?.status === 'finished' || pub?.status === 'finished';
  const now = useServerNow(pub);
  const clocks = clocksAt(pub, now);
  // доска — квадрат, вписанный в площадку минус строки игроков и подпись
  const chrome = Math.round(width * 0.42);
  const size = Math.max(0, Math.min(width - 2 * Math.round(width * 0.03), height - chrome));
  const last = Array.isArray(pub?.history) ? pub.history[pub.history.length - 1] : null;
  const moveNo = last ? `${Math.floor((pub.history.length - 1) / 2) + 1}${last.color === 'b' ? '…' : '.'} ${last.san}` : '';
  const tension = !finished && pub ? (pub.check ? 'Шах!' : (clocks.w !== null && clocks.w < 30000) || (clocks.b !== null && clocks.b < 30000) ? 'Мало времени!' : null) : null;

  return (
    <div ref={ref} style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', gap: v(12), justifyContent: 'center' }}>
      {board ? (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: v(12), flexWrap: 'wrap' }}>
            <span style={{ fontFamily: FONT_DISPLAY, fontSize: v(34), fontWeight: 700 }}>Стол {board.tableNumber ?? '—'}</span>
            {board.tiebreak && <Badge tone="red">⚔ Тай-брейк · Армагеддон</Badge>}
            {tension && <Badge tone="red">{tension}</Badge>}
            {finished && <Badge tone="gold">{scoreTextOf(board) || 'завершена'}</Badge>}
            <span style={{ flex: 1 }} />
            <button type="button" onClick={onToggleAuto} title="Автоматически переключать главную доску на самые напряжённые партии"
              style={{ padding: `${v(5)} ${v(14)}`, fontSize: v(20), fontWeight: 700, cursor: 'pointer', borderRadius: 999,
                background: auto ? 'color-mix(in srgb, var(--tv-accent) 18%, transparent)' : 'transparent',
                color: auto ? 'var(--tv-accent)' : 'var(--tv-text-dim)',
                border: `1px solid ${auto ? 'color-mix(in srgb, var(--tv-accent) 55%, transparent)' : 'var(--tv-border)'}` }}>
              ⟳ Авто · 12 с
            </button>
            {canOpen && (
              <button type="button" onClick={onOpen}
                style={{ padding: `${v(5)} ${v(14)}`, fontSize: v(20), fontWeight: 700, cursor: 'pointer', borderRadius: 999,
                  background: 'var(--tv-accent)', color: 'var(--tv-bg)', border: 'none' }}>
                Открыть стол на ТВ →
              </button>
            )}
          </div>
          <BoardPlayerRow color="w" name={board.white?.nickname} pub={pub} />
          <div key={`b-${board?.tableId ?? 'none'}`} style={{ alignSelf: 'center', position: 'relative', animation: 'trn-pop 0.5s ease-out both' }}>
            {pub?.board ? (
              <MiniBoard board={pub.board} size={size} lastMove={pub.lastMove} checkSquare={pub.check ? pub.checkSquare : null} checkers={pub?.game === 'checkers'} />
            ) : (
              <div style={{
                width: size, height: size, borderRadius: 12, display: 'flex', alignItems: 'center', justifyContent: 'center',
                background: 'repeating-conic-gradient(#c9a56f 0% 25%, #7a5232 0% 50%) 50% / 25% 25%', opacity: 0.4,
                fontSize: v(28), color: '#fff', textShadow: '0 1px 4px #000',
              }}>Партия не начата</div>
            )}
            {finished && (
              <div style={{
                position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: v(6),
                background: 'rgba(8,7,12,0.66)', borderRadius: 12, fontFamily: FONT_DISPLAY,
              }}>
                <div style={{ fontSize: v(96), fontWeight: 700, color: '#fde68a', lineHeight: 1, fontVariantNumeric: 'tabular-nums', textShadow: '0 2px 18px rgba(0,0,0,0.9)' }}>{scoreTextOf(board) || '—'}</div>
                {pub?.result?.reasonText && <div style={{ fontSize: v(26), fontFamily: FONT_BODY, opacity: 0.95 }}>{pub.result.reasonText}</div>}
              </div>
            )}
          </div>
          <BoardPlayerRow color="b" name={board.black?.nickname} pub={pub} />
          <div style={{ textAlign: 'center', fontSize: v(22), color: 'var(--tv-text-dim)', minHeight: v(28) }}>
            {finished ? 'Партия завершена — результат внесён в таблицу' : moveNo ? `Последний ход: ${moveNo}` : 'Ожидание первого хода'}
          </div>
        </>
      ) : (
        <div className="lg" style={{ ...cardStyle({ padding: v(40), textAlign: 'center', fontSize: v(30), opacity: 0.7 }), margin: 'auto' }}>
          Доски этого тура ещё не созданы
        </div>
      )}
    </div>
  );
}

// ─── Таблица и сетка ───────────────────────────────────────────────────────

function StandingsPanel({ t }: { t: any }) {
  const [tab, setTab] = useState<'table' | 'bracket'>('table');
  const hasBracket = !!t?.bracket && Array.isArray(t.bracket.matches) && t.bracket.matches.length > 0;
  const participants: any[] = t?.participants || [];
  const byId = new Map<number, any>(participants.map((p: any) => [p.userId, p]));
  const isDuel = isDuelModule(t?.gameModuleId);
  const draws = participants.some((p: any) => (p.draws || 0) > 0);
  const roundsArr = Array.from(new Set<number>(((t?.bracket?.matches || []) as any[]).map((m: any) => m.roundNumber))).sort((a, b) => a - b);

  return (
    <div className="lg" style={{ ...cardStyle({ padding: `${v(16)} ${v(18)}`, display: 'flex', flexDirection: 'column', gap: v(10) }), height: '100%' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: v(10) }}>
        <span style={{ fontFamily: FONT_DISPLAY, fontSize: v(26), fontWeight: 700, whiteSpace: 'nowrap' }}>{t?.status === 'finished' ? 'Итоги' : 'Положение'}</span>
        <span style={{ flex: 1 }} />
        {hasBracket && (
          <>
            <button type="button" onClick={() => setTab('table')} style={{ padding: `${v(4)} ${v(12)}`, fontSize: v(19), fontWeight: 700, cursor: 'pointer', borderRadius: 999,
              background: tab === 'table' ? 'color-mix(in srgb, var(--tv-accent) 18%, transparent)' : 'transparent', color: tab === 'table' ? 'var(--tv-accent)' : 'var(--tv-text-dim)',
              border: `1px solid ${tab === 'table' ? 'color-mix(in srgb, var(--tv-accent) 55%, transparent)' : 'var(--tv-border)'}` }}>Таблица</button>
            <button type="button" onClick={() => setTab('bracket')} style={{ padding: `${v(4)} ${v(12)}`, fontSize: v(19), fontWeight: 700, cursor: 'pointer', borderRadius: 999,
              background: tab === 'bracket' ? 'color-mix(in srgb, var(--tv-accent) 18%, transparent)' : 'transparent', color: tab === 'bracket' ? 'var(--tv-accent)' : 'var(--tv-text-dim)',
              border: `1px solid ${tab === 'bracket' ? 'color-mix(in srgb, var(--tv-accent) 55%, transparent)' : 'var(--tv-border)'}` }}>Сетка</button>
          </>
        )}
      </div>
      {(!hasBracket || tab === 'table') && (
        <div className="trn-scroll" style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: v(6) }}>
          <div style={{ display: 'grid', gridTemplateColumns: `${v(54)} 1fr ${v(70)} ${v(96)}`, gap: v(8), fontSize: v(18), opacity: 0.55, padding: `0 ${v(10)}`, fontWeight: 700 }}>
            <span>#</span><span>Игрок</span><span style={{ textAlign: 'right' }}>Очки</span><span style={{ textAlign: 'right' }}>{isDuel ? 'Б/Ч' : 'В-Н-П'}</span>
          </div>
          {participants.map((p: any, i: number) => {
            const rank = p.eliminated ? null : (p.rank ?? i + 1);
            const medal = rank != null && rank <= 3 && Number(p.points) > 0 ? MEDALS[rank - 1] : null;
            return (
              <div key={p.userId} style={{
                display: 'grid', gridTemplateColumns: `${v(54)} 1fr ${v(70)} ${v(96)}`, alignItems: 'center', gap: v(8),
                padding: `${v(7)} ${v(10)}`, borderRadius: v(10), fontSize: v(22), fontWeight: 600,
                background: medal ? 'rgba(250,204,21,0.10)' : 'transparent',
                border: `1px solid ${medal ? 'rgba(250,204,21,0.30)' : 'transparent'}`,
                opacity: p.eliminated ? 0.55 : 1,
              }}>
                <span style={{ fontSize: v(22) }}>{medal || (rank != null ? `#${rank}` : '×')}</span>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: medal ? 800 : 600 }}>
                  {p.nickname}
                  {p.eliminated && <span style={{ fontSize: v(16), opacity: 0.7, marginLeft: v(6) }}>выбыл{p.outPlace ? ` · ${p.outPlace}-е` : ''}</span>}
                </span>
                <span style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontWeight: 800, color: medal ? '#fde68a' : 'var(--tv-accent)' }}>{fmtPts(p.points)}</span>
                <span style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums', opacity: 0.75, fontSize: v(19) }}>
                  {isDuel ? `⬜${p.whiteCount || 0} ⬛${p.blackCount || 0}` : `${p.wins || 0}${draws ? `-${p.draws || 0}` : ''}-${p.losses || 0}`}
                </span>
              </div>
            );
          })}
          {participants.length === 0 && <div style={{ opacity: 0.6, textAlign: 'center', padding: v(20), fontSize: v(22) }}>Пока нет участников</div>}
        </div>
      )}
      {hasBracket && tab === 'bracket' && (
        <div className="trn-scroll" style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
          <div style={{ display: 'flex', gap: v(14), alignItems: 'flex-start', minWidth: 'max-content' }}>
            {roundsArr.map((r, ri) => {
              const ms = (t.bracket.matches as any[]).filter(m => m.roundNumber === r).sort((a, b) => a.tableNumber - b.tableNumber);
              const label = ri === roundsArr.length - 1 ? 'Финал' : ri === roundsArr.length - 2 && roundsArr.length > 2 ? 'Полуфинал' : `Тур ${r}`;
              return (
                <div key={r} style={{ display: 'flex', flexDirection: 'column', gap: v(8), minWidth: v(230) }}>
                  <div style={{ textAlign: 'center', fontSize: v(19), fontWeight: 800, color: 'var(--tv-accent)', letterSpacing: 1 }}>{label}</div>
                  {ms.map((m: any) => {
                    const [a, b] = m.players || [];
                    const na = a == null ? null : (byId.get(a)?.nickname || `#${a}`);
                    const nb = b == null ? null : (byId.get(b)?.nickname || `#${b}`);
                    const row = (uid: number | null, nick: string | null, idx: 0 | 1) => {
                      const isWin = uid != null && m.winnerUserId === uid;
                      const bye = (idx === 0 ? b : a) == null && uid != null;
                      return (
                        <div key={idx} style={{
                          display: 'flex', justifyContent: 'space-between', gap: v(8), padding: `${v(5)} ${v(10)}`, fontSize: v(19), borderRadius: v(8),
                          background: isWin ? 'color-mix(in srgb, var(--tv-accent) 18%, transparent)' : 'rgba(255,255,255,0.04)',
                          fontWeight: isWin ? 800 : 500, opacity: uid == null ? 0.45 : 1,
                        }}>
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{nick || 'Ожидает соперника'}{bye && <span style={{ opacity: 0.6 }}> · бай</span>}</span>
                          {isWin && <span style={{ color: '#fde68a' }}>★</span>}
                        </div>
                      );
                    };
                    return (
                      <div key={`${r}-${m.tableNumber}`} style={{ display: 'flex', flexDirection: 'column', gap: 3, padding: v(6), borderRadius: v(10), border: '1px solid var(--tv-border)', background: 'rgba(0,0,0,0.18)' }}>
                        <div style={{ fontSize: v(15), opacity: 0.5, padding: `0 ${v(6)}` }}>стол {m.tableNumber}{m.scoreText ? ` · ${m.scoreText}` : ''}</div>
                        {row(a, na, 0)}
                        {row(b, nb, 1)}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Режим набора участников ─────────────────────────────────────────────────

function DraftScreen({ t, playUrl }: { t: any; playUrl: string | null }) {
  const parts: any[] = t?.participants || [];
  return (
    <div style={{ flex: 1, display: 'flex', gap: v(28), alignItems: 'stretch', minHeight: 0 }}>
      <div className="lg trn-card" style={{ ...cardStyle({ flex: 1, padding: v(40), display: 'flex', flexDirection: 'column', gap: v(18), justifyContent: 'center' }) }}>
        <div style={{ fontSize: v(26), opacity: 0.7, letterSpacing: 4, fontWeight: 700 }}>НАБОР УЧАСТНИКОВ</div>
        <div style={{ fontFamily: FONT_DISPLAY, fontSize: v(44), fontWeight: 700 }}>{t.name}</div>
        <div style={{ display: 'flex', gap: v(12), flexWrap: 'wrap', alignItems: 'center' }}>
          <Badge tone="accent">{gameIcon(t.gameModuleId)} {t.gameName}</Badge>
          <Badge tone="violet">{t.formatLabel}</Badge>
          {isDuelT(t) && <Badge tone="gold">⏱ {duelLabel(t)}</Badge>}
          <Badge tone="blue">{t.roundsPlanned} {plural(t.roundsPlanned, 'тур', 'тура', 'туров')}</Badge>
        </div>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: v(14), marginTop: v(10) }}>
          <span key={`n-${parts.length}`} style={{ fontFamily: FONT_DISPLAY, fontSize: v(110), fontWeight: 700, color: 'var(--tv-accent)', lineHeight: 1, animation: 'trn-pop 0.5s ease-out both' }}>{parts.length}</span>
          <span style={{ fontSize: v(30), opacity: 0.8 }}>{plural(parts.length, 'участник', 'участника', 'участников')}</span>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: v(8), maxHeight: v(260), overflowY: 'auto' }} className="trn-scroll">
          {parts.map((p: any) => (
            <span key={p.userId} className="trn-card" style={{ padding: `${v(7)} ${v(16)}`, borderRadius: 999, fontSize: v(24), fontWeight: 700, background: 'color-mix(in srgb, var(--tv-accent) 14%, transparent)', border: '1px solid color-mix(in srgb, var(--tv-accent) 45%, transparent)' }}>{p.nickname}</span>
          ))}
          {parts.length === 0 && <span style={{ fontSize: v(26), opacity: 0.6 }}>Пока никто не записался</span>}
        </div>
        <div style={{ fontSize: v(24), opacity: 0.75, marginTop: v(6), animation: 'trn-live 1.6s ease-in-out infinite' }}>
          Откройте на телефоне вкладку «Турниры» и нажмите «Участвовать»
        </div>
      </div>
      {playUrl && (
        <div className="lg trn-card" style={{ ...cardStyle({ width: v(380), flexShrink: 0, padding: v(26), display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: v(14), textAlign: 'center' }) }}>
          <div style={{ fontSize: v(22), opacity: 0.8, letterSpacing: 3 }}>ВОЙТИ С ТЕЛЕФОНА</div>
          <div style={{ background: '#fff', padding: 10, borderRadius: 12 }}>
            <QRCodeCanvas value={playUrl} size={220} />
          </div>
          <div style={{ fontSize: v(20), color: 'var(--tv-accent)', fontWeight: 700, wordBreak: 'break-all' }}>{playUrl}</div>
        </div>
      )}
    </div>
  );
}

const isDuelT = (t: any) => isDuelModule(t?.gameModuleId);
function duelLabel(t: any) {
  const s = t?.settings || {};
  const b = Number(s.baseMinutes) || 0, i = Number(s.incrementSeconds) || 0;
  const tc = !b && !i ? 'Без часов' : `${b}+${i}`;
  return `${tc}${s.variant === '960' ? ' · 960' : ''}`;
}
function plural(n: number, one: string, few: string, many: string) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

// ─── Заставка начала тура ────────────────────────────────────────────────────

function RoundIntro({ t, boards }: { t: any; boards: any | null }) {
  const list: any[] = Array.isArray(boards?.boards) ? boards.boards : [];
  const isDuel = isDuelT(t);
  const pairs = list.map(b => {
    if (isDuel && b.white && b.black) return `${b.white.nickname} — ${b.black.nickname}`;
    const n = b.players?.length || 0;
    return `${n} ${plural(n, 'игрок', 'игрока', 'игроков')}: ${(b.players || []).slice(0, 4).map((p: any) => p.nickname).join(', ')}${n > 4 ? '…' : ''}`;
  });
  return (
    <div style={{
      position: 'fixed', top: 0, bottom: 0, left: 0, right: 0, zIndex: 80, pointerEvents: 'none',
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: v(18),
      background: 'radial-gradient(circle at 50% 40%, color-mix(in srgb, var(--tv-accent) 22%, transparent), rgba(5,8,18,0.92) 70%)',
      animation: 'trn-in 0.5s ease-out both', fontFamily: FONT_BODY, color: 'var(--tv-text)',
    }}>
      <div style={{ fontSize: v(26), letterSpacing: 6, opacity: 0.7, fontWeight: 700 }}>{t.name}</div>
      <div style={{ fontFamily: FONT_DISPLAY, fontSize: v(120), fontWeight: 700, lineHeight: 1, color: 'var(--tv-accent)', animation: 'trn-pop 0.6s cubic-bezier(0.2,1.2,0.4,1) both' }}>
        {(t.format === 'single_elim' || t.format === 'double_elim') && list.length === 1 ? 'Финал' : `Тур ${t.currentRound}`}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: v(10), maxWidth: '80%' }}>
        {pairs.map((p, i) => (
          <div key={i} className="lg trn-card" style={{ ...cardStyle({ padding: `${v(8)} ${v(18)}`, fontSize: v(26), fontWeight: 600 }), animationDelay: `${0.25 + i * 0.08}s` }}>
            <span style={{ opacity: 0.55, marginRight: v(10) }}>Стол {list[i]?.tableNumber ?? i + 1}</span>{p}
          </div>
        ))}
        {pairs.length === 0 && <div style={{ fontSize: v(30), opacity: 0.7 }}>Столы формируются…</div>}
      </div>
    </div>
  );
}

// ─── Церемония награждения ────────────────────────────────────────────────────

function ChampionOverlay({ t }: { t: any }) {
  const parts: any[] = (t?.participants || []).slice().sort((a: any, b: any) => (a.eliminated ? 1 : 0) - (b.eliminated ? 1 : 0) || (a.rank ?? 99) - (b.rank ?? 99) || b.points - a.points);
  const champ = parts[0];
  const rest = parts.slice(1, 3);
  const confetti = useMemo(() => Array.from({ length: 60 }, (_, i) => ({
    left: Math.random() * 100, delay: Math.random() * 3, dur: 3.5 + Math.random() * 2.5,
    color: ['#fde68a', '#22d3ee', '#a78bfa', '#86efac', '#fca5a5', '#ffffff'][i % 6], size: 8 + Math.random() * 10,
  })), []);
  return (
    <div style={{
      position: 'fixed', top: 0, bottom: 0, left: 0, right: 0, zIndex: 90, overflow: 'hidden', pointerEvents: 'none',
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: v(16),
      background: 'linear-gradient(180deg, rgba(5,8,18,0.90) 0%, rgba(8,10,22,0.97) 100%), radial-gradient(circle at 50% 45%, rgba(250,204,21,0.22), transparent 60%)',
      animation: 'trn-in 0.6s ease-out both', fontFamily: FONT_BODY, color: 'var(--tv-text)',
    }}>
      {confetti.map((c, i) => (
        <div key={i} style={{
          position: 'absolute', left: `${c.left}%`, top: 0, width: c.size, height: c.size * 0.5, background: c.color, borderRadius: 2, opacity: 0,
          animation: `trn-confetti ${c.dur}s linear ${c.delay}s infinite`,
        }} />
      ))}
      <div style={{ fontSize: v(26), letterSpacing: 6, opacity: 0.75, fontWeight: 700 }}>ТУРНИР ЗАВЕРШЁН</div>
      <div style={{ fontFamily: FONT_DISPLAY, fontSize: v(34), opacity: 0.9 }}>{t.name}</div>
      {champ && (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: v(6), animation: 'trn-pop 0.7s cubic-bezier(0.2,1.2,0.4,1) both' }}>
          <div style={{ fontSize: v(150), lineHeight: 1 }}>🏆</div>
          <div style={{ fontSize: v(26), opacity: 0.7, letterSpacing: 3, fontWeight: 700 }}>ЧЕМПИОН</div>
          <div style={{
            fontFamily: FONT_DISPLAY, fontSize: v(96), fontWeight: 700, lineHeight: 1.05, textAlign: 'center', padding: `0 ${v(30)}`,
            backgroundImage: 'linear-gradient(90deg, #fde68a 0%, #fff7d6 50%, #fde68a 100%)', backgroundSize: '200% 100%',
            WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent', animation: 'trn-shine 3s linear infinite',
          }}>{champ.nickname}</div>
          <div style={{ fontSize: v(30), color: 'var(--tv-accent)', fontWeight: 800 }}>{fmtPts(champ.points)} {plural(Number.isInteger(champ.points) ? champ.points : 2, 'очко', 'очка', 'очков')}</div>
        </div>
      )}
      <div style={{ display: 'flex', gap: v(16), flexWrap: 'wrap', justifyContent: 'center' }}>
        {rest.map((p: any, i: number) => (
          <div key={p.userId} className="lg trn-card" style={{ ...cardStyle({ padding: `${v(10)} ${v(22)}`, display: 'flex', alignItems: 'center', gap: v(12) }), animationDelay: `${0.5 + i * 0.15}s` }}>
            <span style={{ fontSize: v(44) }}>{MEDALS[i + 1]}</span>
            <span style={{ fontSize: v(28), fontWeight: 700 }}>{p.nickname}</span>
            <span style={{ fontSize: v(24), color: 'var(--tv-accent)', fontWeight: 800 }}>{fmtPts(p.points)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Главный компонент ──────────────────────────────────────────────────────

export function TournamentBroadcast({ tournament: t, boards, sideW, playUrl, onSelectRoom, onClose }: TournamentTvProps) {
  const list: any[] = Array.isArray(boards?.boards) ? boards.boards : [];
  const isDuel = isDuelT(t);
  const [featuredId, setFeaturedId] = useState<number | null>(null);
  const pinnedUntilRef = useRef<number>(0);
  const [auto, setAuto] = useState(true);
  const [intro, setIntro] = useState<{ id: number; round: number; key: number } | null>(null);
  const prevRoundRef = useRef<string>('');
  const seenResultsRef = useRef<Set<number> | null>(null);
  const seenResultsTournamentRef = useRef<number | null>(null);
  const spokeFinishRef = useRef<number | null>(null);
  const boardsRef = useRef(list);
  boardsRef.current = list;
  const tRef = useRef(t);
  tRef.current = t;

  const playing = list.filter(b => b?.status === 'playing' && b?.public && b.public.status !== 'finished');
  const done = list.filter(b => b?.status === 'finished' || b?.public?.status === 'finished' || b?.public?.phase === 'finished');
  const featured = useMemo(() => {
    if (!isDuel) return null;
    if (featuredId != null) {
      const f = list.find(b => b?.tableId === featuredId);
      if (f) return f;
    }
    return pickTense(playing, null) || list.find(b => b?.public) || list[0] || null;
  }, [isDuel, featuredId, boards]);
  const results = useMemo(() => collectResults(t), [t]);

  // Автопереключение главной доски каждые 12 с — на самую напряжённую (шах, меньше всех времени)
  useEffect(() => {
    if (!isDuel || !auto) return;
    const timer = setInterval(() => {
      if (Date.now() < pinnedUntilRef.current) return;
      const cur = boardsRef.current;
      const pl = cur.filter(b => b?.status === 'playing' && b?.public && b.public.status !== 'finished');
      const next = pickTense(pl, featuredId);
      if (next && next.tableId !== featuredId) setFeaturedId(next.tableId);
    }, 12000);
    return () => clearInterval(timer);
  }, [isDuel, auto, featuredId]);

  // Начало тура: заставка с парами + голос ведущего
  useEffect(() => {
    if (!t || t.status !== 'active') { prevRoundRef.current = ''; return; }
    const key = `${t.id}:${t.currentRound}`;
    if (prevRoundRef.current === key) return;
    const firstSeen = prevRoundRef.current === '';
    prevRoundRef.current = key;
    if (!t.currentRound) return;
    // при перезагрузке ТВ посреди тура заставку не показываем — только если тур начался только что
    const startedAt = (t.rounds || []).find((r: any) => r.roundNumber === t.currentRound)?.startedAt;
    if (firstSeen && !(typeof startedAt === 'number' && Date.now() - startedAt < 90000)) return;
    setIntro({ id: t.id, round: t.currentRound, key: Date.now() });
    const timer = setTimeout(() => setIntro(null), 8000);
    // пары приходят отдельным событием tournament:boards — даём им долететь
    const speech = setTimeout(() => {
      const listNow = boardsRef.current;
      let text = `Тур ${t.currentRound}.`;
      if (isDuel) {
        const pairs = listNow.filter(b => b.white && b.black);
        text += ' ' + pairs.slice(0, 4).map(b => `Стол ${b.tableNumber}: ${b.white.nickname} против ${b.black.nickname}`).join('. ');
        if (pairs.length > 4) text += `. И ещё ${pairs.length - 4} ${plural(pairs.length - 4, 'стол', 'стола', 'столов')}.`;
      } else {
        const n = listNow.reduce((s, b) => s + ((b.players || []).length), 0);
        text += ` За ${listNow.length} ${plural(listNow.length, 'столом', 'столами', 'столами')} ${n} ${plural(n, 'игрок', 'игрока', 'игроков')}.`;
      }
      speak(text, { interrupt: true });
    }, 1500);
    return () => { clearTimeout(timer); clearTimeout(speech); };
  }, [t?.id, t?.status, t?.currentRound, isDuel]);

  // Новые результаты: объявляем голосом (только появившиеся, не старые при загрузке)
  useEffect(() => {
    if (!t) return;
    const finishedNow = new Set<number>();
    for (const r of t.rounds || []) for (const tb of r.tables || []) if (tb.status === 'finished') finishedNow.add(tb.id);
    const seen = seenResultsRef.current;
    if (seen && seenResultsTournamentRef.current === t.id) {
      for (const id of finishedNow) {
        if (seen.has(id)) continue;
        const r = (t.rounds || []).find((rr: any) => (rr.tables || []).some((tb: any) => tb.id === id));
        const tb = r?.tables?.find((x: any) => x.id === id);
        if (tb) {
          let text = `Стол ${tb.tableNumber}: `;
          if (isDuel && tb.players?.length === 2) {
            const [a, b] = tb.players;
            const aWin = a.place === 1 && !a.draw, bWin = b.place === 1 && !b.draw;
            text += aWin && !bWin ? `${a.nickname} побеждает ${b.nickname}` : bWin && !aWin ? `${b.nickname} побеждает ${a.nickname}` : `ничья, ${a.nickname} и ${b.nickname}`;
          } else {
            const pub = list.find(b => b.tableId === id)?.public;
            text += pub?.winner === 'mafia' ? 'победа альмастов' : pub?.winner === 'town' ? 'победа аула' : 'партия завершена';
          }
          speak(text, { interrupt: false });
        }
      }
    }
    seenResultsRef.current = finishedNow;
    seenResultsTournamentRef.current = t.id;
  }, [t]);

  // Финал: церемония + голос
  const finished = t?.status === 'finished';
  useEffect(() => {
    if (!finished || !t) return;
    if (spokeFinishRef.current === t.id) return;
    spokeFinishRef.current = t.id;
    const champ = t.participants?.[0];
    speak(`Турнир «${t.name}» завершён. Чемпион — ${champ?.nickname || 'не определён'}! Поздравляем!`, { interrupt: true });
  }, [finished, t?.id]);

  const pick = (id: number) => { setFeaturedId(id); pinnedUntilRef.current = Date.now() + 45000; };
  // в сетке число туров задаёт её глубина, а не roundsPlanned
  const bracketRounds = Array.isArray(t?.bracket?.matches) && t.bracket.matches.length
    ? Math.max(...t.bracket.matches.map((m: any) => m.roundNumber || 0)) : null;
  const totalRounds = bracketRounds ?? t?.roundsPlanned ?? null;
  const roundTables = (t?.rounds || []).find((r: any) => r.roundNumber === t?.currentRound)?.tables || [];
  const roundDone = roundTables.filter((tb: any) => tb.status === 'finished').length;

  return (
    <div style={{
      position: 'fixed', top: 0, bottom: 0, left: 0, right: sideW, zIndex: 40, boxSizing: 'border-box',
      display: 'flex', flexDirection: 'column', gap: v(14), padding: `${v(16)} ${v(28)} ${v(12)}`,
      background: 'radial-gradient(circle at 50% 20%, color-mix(in srgb, var(--tv-accent) 9%, transparent), transparent 60%)',
      fontFamily: FONT_BODY, color: 'var(--tv-text)', animation: 'trn-in 0.4s ease-out both',
    }}>
      <style>{CSS}</style>

      {/* Шапка */}
      <div style={{ display: 'flex', alignItems: 'center', gap: v(14), flexShrink: 0, flexWrap: 'nowrap', minWidth: 0 }}>
        <span style={{ fontSize: v(40), flexShrink: 0 }}>🏆</span>
        <span style={{ fontFamily: FONT_DISPLAY, fontSize: v(42), fontWeight: 700, lineHeight: 1.1, minWidth: 0, flex: '0 1 auto', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.name}</span>
        <Badge tone="accent">{gameIcon(t.gameModuleId)} {t.gameName}</Badge>
        <Badge tone="violet">{t.formatLabel}</Badge>
        {isDuel && <Badge tone="gold">⏱ {duelLabel(t)}</Badge>}
        {t.status === 'active' && (
          <>
            <Badge tone="red"><span style={{ animation: 'trn-live 1.4s ease-in-out infinite' }}>●</span> тур {t.currentRound} / {totalRounds ?? '—'}</Badge>
            {list.length > 0 && <Badge tone="dim">{done.length} / {list.length} сыграно</Badge>}
          </>
        )}
        {t.status === 'draft' && <Badge tone="blue">набор участников</Badge>}
        <span style={{ flex: 1 }} />
        <HeaderButton onClick={onClose} title="Закрыть турнирный эфир">× Обычный экран</HeaderButton>
      </div>

      {t.status === 'active' && roundTables.length > 0 && (
        <div style={{ flexShrink: 0, height: v(8), borderRadius: 4, background: 'rgba(0,0,0,0.35)', overflow: 'hidden' }}>
          <div style={{ width: `${Math.round((roundDone / roundTables.length) * 100)}%`, height: '100%', borderRadius: 4, background: 'linear-gradient(90deg, var(--tv-accent), var(--tv-gradient))', transition: 'width 0.6s ease' }} />
        </div>
      )}

      {t.status === 'draft' ? (
        <DraftScreen t={t} playUrl={playUrl} />
      ) : (
        <div style={{ flex: 1, minHeight: 0, display: 'flex', gap: v(18) }}>
          {/* Центр: доски / столы */}
          {isDuel ? (
            <>
              <FeaturedBoard
                board={featured}
                auto={auto}
                onToggleAuto={() => setAuto(a => !a)}
                canOpen={featured?.roomId != null}
                onOpen={() => { if (featured?.roomId != null) onSelectRoom(featured.roomId); }}
              />
              <div className="trn-scroll" style={{ width: '38%', flexShrink: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: v(12) }}>
                {list.map((b, i) => (
                  <CompactBoardCard key={b?.tableId ?? i} board={b} index={i} active={featured?.tableId === b?.tableId}
                    onPick={() => pick(b.tableId)} onOpen={() => { if (b?.roomId != null) onSelectRoom(b.roomId); }} />
                ))}
                {list.length === 0 && <div style={{ opacity: 0.6, fontSize: v(26), textAlign: 'center', padding: v(30) }}>Доски этого тура ещё не созданы</div>}
              </div>
            </>
          ) : (
            <div className="trn-scroll" style={{ flex: 1, minWidth: 0, overflowY: 'auto' }}>
              <div style={{ display: 'grid', gridTemplateColumns: list.length === 1 ? 'minmax(0, 760px)' : `repeat(auto-fill, minmax(${v(520)}, 1fr))`, gap: v(14), alignContent: 'start', justifyContent: 'center' }}>
                {list.map((b, i) => <AulTableCard key={b?.tableId ?? i} board={b} index={i} onSelect={onSelectRoom} big={list.length <= 2} />)}
                {list.length === 0 && <div style={{ gridColumn: '1 / -1', opacity: 0.6, fontSize: v(30), padding: v(30), textAlign: 'center' }}>Столы тура ещё не созданы</div>}
              </div>
              {/* один стол — показываем хронику партии: фразы ведущего по дням */}
              {list.length === 1 && Array.isArray(list[0]?.public?.log) && list[0].public.log.length > 0 && (
                <div className="lg trn-card" style={{ ...cardStyle({ padding: `${v(14)} ${v(20)}`, marginTop: v(14), maxWidth: 760 }), display: 'flex', flexDirection: 'column', gap: v(4) }}>
                  <div style={{ fontSize: v(20), fontWeight: 800, letterSpacing: 2, opacity: 0.6, marginBottom: v(6) }}>ХРОНИКА СТОЛА</div>
                  {list[0].public.log.slice(0, 6).map((l: any, i: number) => (
                    <div key={`${l.ts}-${i}`} style={{ display: 'flex', gap: v(12), fontSize: v(23), padding: `${v(5)} 0`, lineHeight: 1.35, opacity: Math.max(0.35, 1 - i * 0.13), animation: 'trn-in 0.4s ease-out both' }}>
                      <span style={{ flexShrink: 0, opacity: 0.55, fontVariantNumeric: 'tabular-nums', fontWeight: 700 }}>день {l.day}</span>
                      <span style={{ flex: 1 }}>{l.text}</span>
                    </div>
                  ))}
                </div>
              )}
              <div style={{ fontSize: v(22), opacity: 0.55, textAlign: 'center', padding: v(16) }}>
                Нажмите на стол — ТВ покажет партию за ним крупно
              </div>
            </div>
          )}

          {/* Правая колонка: таблица / сетка */}
          <div style={{ width: v(470), flexShrink: 0, minHeight: 0 }}>
            <StandingsPanel t={t} />
          </div>
        </div>
      )}

      {/* Лента результатов */}
      {t.status !== 'draft' && (
        <div className="lg" style={{ ...cardStyle({ flexShrink: 0, height: v(50), display: 'flex', alignItems: 'center', overflow: 'hidden', padding: 0 }), opacity: results.length ? 1 : 0.55 }}>
          <span style={{ flexShrink: 0, padding: `0 ${v(18)}`, fontSize: v(20), fontWeight: 800, letterSpacing: 2, color: 'var(--tv-accent)', background: 'color-mix(in srgb, var(--tv-accent) 12%, transparent)', height: '100%', display: 'flex', alignItems: 'center' }}>РЕЗУЛЬТАТЫ</span>
          {results.length ? (
            <div style={{ flex: 1, minWidth: 0, overflow: 'hidden' }}>
              <div style={{ display: 'flex', width: 'max-content', animation: `trn-ticker ${Math.max(18, results.length * 6)}s linear infinite`, fontSize: v(22) }}>
                {[...results, ...results].map((r, i) => <ResultText key={`${r.key}-${i}`} item={r} />)}
              </div>
            </div>
          ) : (
            <span style={{ padding: `0 ${v(18)}`, fontSize: v(22), opacity: 0.7 }}>Пока нет сыгранных партий</span>
          )}
        </div>
      )}

      {intro && <RoundIntro t={t} boards={boards} />}
      {finished && <ChampionOverlay t={t} />}
    </div>
  );
}

/** Остаток времени стороны (мс) с учётом хода, который уже тикает */
function remainingMs(b: any, side: 'w' | 'b'): number {
  const pub = b?.public || {};
  const c = pub?.clocks?.[side];
  if (typeof c !== 'number') return Number.MAX_SAFE_INTEGER;
  if (pub.turn === side && typeof pub.turnStartedAt === 'number' && typeof pub.serverNow === 'number') {
    return Math.max(0, c - (pub.serverNow - pub.turnStartedAt));
  }
  return c;
}

/** Самая напряжённая доска: шах, затем минимум времени; не текущая */
function pickTense(playing: any[], currentId: number | null): any | null {
  if (!playing.length) return null;
  const score = (b: any) => (b.public?.check ? -1e12 : 0) + Math.min(remainingMs(b, 'w'), remainingMs(b, 'b'));
  const sorted = [...playing].sort((a, b) => score(a) - score(b));
  return sorted.find(b => b.tableId !== currentId) || sorted[0];
}

export default TournamentBroadcast;
