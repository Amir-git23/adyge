import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { io } from 'socket.io-client';
import { toast } from '../components/Toast';
import { api, WS_URL } from '../api';
import { cardCss, backBtnCss, PlayerLink, fmtDate, fmtPoints } from './ui';

const PLACE_ACCENT: Record<number, string> = { 1: '#f59e0b', 2: '#c0c8d8', 3: '#cd7f32' };

const STATUS_LABELS: Record<string, string> = {
  draft: 'Набор участников',
  active: 'Идёт',
  running: 'Идёт',
  finished: 'Завершён',
};

const ROUND_STATUS: Record<string, string> = {
  pending: 'ожидание',
  scheduled: 'ожидание',
  active: 'идёт',
  playing: 'идёт',
  in_progress: 'идёт',
  finished: 'завершён',
  done: 'завершён',
};

function roundStatusLabel(s?: string | null): string {
  return (s && ROUND_STATUS[s]) || s || '—';
}

const num = (v: unknown): number => (typeof v === 'number' && isFinite(v) ? v : 0);

/** Сторона игрока за столом: из players[].side, иначе по whiteUserId стола. */
function sideOf(table: any, userId: number): 'w' | 'b' | null {
  const p = (table?.players || []).find((x: any) => x?.userId === userId);
  if (p?.side === 'w' || p?.side === 'b') return p.side;
  if (typeof table?.whiteUserId === 'number') return table.whiteUserId === userId ? 'w' : 'b';
  return null;
}

const LIVE_STATUSES = ['active', 'playing', 'in_progress'];
const isLiveStatus = (s?: string | null) => !!s && LIVE_STATUSES.includes(s);

/** Короткая запись турнира для списка — из полного снимка события tournament:update */
function listItemFromDetails(t: any) {
  return {
    id: t.id, name: t.name, status: t.status, gameModuleId: t.gameModuleId, gameName: t.gameName,
    format: t.format, formatLabel: t.formatLabel, roundsPlanned: t.roundsPlanned, currentRound: t.currentRound,
    participantsCount: Array.isArray(t.participants) ? t.participants.length : (t.participantsCount ?? 0),
    createdAt: t.createdAt, startedAt: t.startedAt,
  };
}

export function TournamentScreen({ onBack, onOpenPlayer, myUserId, onJoinRoom, currentRoomId, initialSelected, liveList, refreshKey, onSeen }: {
  onBack: () => void;
  onOpenPlayer?: (userId: number) => void;
  myUserId?: number | null;
  /** Войти в комнату стола через основной сокет приложения (запасной путь к автопересадке). */
  onJoinRoom?: (code: string) => Promise<boolean>;
  currentRoomId?: number | null;
  /** Сразу открыть карточку турнира (глубокая ссылка). */
  initialSelected?: number | null;
  /** Живой список из App (обновляется событием tournament:update); null — экран грузит список сам */
  liveList?: any[] | null;
  /** Счётчик обновлений турнира — карточка открытого турнира перечитывается и без сокета экрана */
  refreshKey?: number;
  /** Экран открыт — новые турниры считаются просмотренными */
  onSeen?: () => void;
}) {
  const [ownList, setOwnList] = useState<any[] | null>(null);
  const [selected, setSelected] = useState<number | null>(initialSelected ?? null);
  const [details, setDetails] = useState<any>(null);
  const socketRef = useRef<any>(null);
  // список из App — свежий; собственная загрузка только пока его нет
  const list: any[] = liveList ?? ownList ?? [];

  async function loadList() {
    try {
      const d = await api('/api/tournaments');
      setOwnList(d.tournaments || []);
    } catch {}
  }
  useEffect(() => { if (liveList == null) loadList(); }, [liveList == null]);
  useEffect(() => { onSeen?.(); }, []);

  async function loadDetails(id: number) {
    try {
      const d = await api(`/api/tournaments/${id}`);
      setDetails(d.tournament);
    } catch {}
  }
  useEffect(() => {
    if (selected !== null) loadDetails(selected);
    const t = setInterval(() => { if (selected !== null) loadDetails(selected); }, 4000);
    return () => clearInterval(t);
  }, [selected]);
  // после любого обновления турнира перечитываем открытую карточку (страховка при потере сокета)
  useEffect(() => { if (selected !== null) loadDetails(selected); }, [refreshKey]);

  // Живое обновление через сокет (не дожидаясь опроса раз в 4 с): карточка — если открыт этот
  // турнир, список — всегда (новый турнир, запись участников, старт тура видны сразу)
  useEffect(() => {
    const s = io(WS_URL, { withCredentials: true, transports: ['websocket', 'polling'] });
    socketRef.current = s;
    s.on('tournament:update', (payload: any) => {
      const t = payload?.tournament;
      if (!t?.id) return;
      if (t.id === selected) setDetails(t);
      setOwnList(prev => {
        const cur = prev ?? [];
        const item = listItemFromDetails(t);
        const idx = cur.findIndex(x => x.id === item.id);
        if (idx >= 0) { const next = [...cur]; next[idx] = { ...cur[idx], ...item }; return next; }
        return [item, ...cur];
      });
    });
    return () => { s.disconnect(); socketRef.current = null; };
  }, [selected]);

  async function join(id: number) {
    try {
      await api(`/api/tournaments/${id}/join`, { method: 'POST' });
      await loadDetails(id);
      await loadList();
    } catch (e: any) { toast(e.message, 'error'); }
  }
  async function leave(id: number) {
    try {
      await api(`/api/tournaments/${id}/leave`, { method: 'POST' });
      await loadDetails(id);
      await loadList();
    } catch (e: any) { toast(e.message, 'error'); }
  }

  // «За доску»: room:join с кодом стола. Обычно игрок попадает в комнату сам (автопересадка);
  // это запасной путь, если сокет комнаты был потерян.
  const goToFile = async (code: string) => {
    if (onJoinRoom) { await onJoinRoom(code); return; }
    const s = socketRef.current;
    if (!s) return;
    s.emit('room:join', { code }, (res: any) => {
      if (!res?.ok) toast(res?.error?.message || 'Не удалось войти за стол', 'error');
    });
  };

  if (selected !== null && details) {
    const isBracket = details.format === 'single_elim' || details.format === 'double_elim';
    const joined = myUserId != null && (details.participants || []).some((p: any) => p.userId === myUserId);
    const statusLabel = STATUS_LABELS[details.status] || details.status;
    return (
      <div style={{ padding: 16 }}>
        <button onClick={() => { setSelected(null); setDetails(null); }} style={backBtnCss}>← Назад</button>

        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, marginTop: 12, flexWrap: 'wrap' }}>
          <h2 style={{ fontSize: 20, margin: 0, lineHeight: 1.25 }}>{details.name}</h2>
          {details.formatLabel && (
            <span style={{
              fontSize: 12, fontWeight: 800, padding: '3px 10px', borderRadius: 999,
              background: 'rgba(139,92,246,0.16)', border: '1px solid rgba(139,92,246,0.55)', color: '#c4b5fd',
              marginTop: 3, whiteSpace: 'nowrap',
            }}>{details.formatLabel}</span>
          )}
        </div>

        <div style={{ fontSize: 12, opacity: 0.65, marginTop: 6, marginBottom: 14, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <span>{details.gameName}</span>
          <span style={{ color: details.status === 'active' ? '#4ade80' : details.status === 'finished' ? '#94a3b8' : '#f59e0b', fontWeight: 700 }}>
            ● {statusLabel}
          </span>
          <span>Раунд {details.currentRound} из {details.roundsPlanned}</span>
          {details.lives != null && (
            <span style={{
              padding: '1px 8px', borderRadius: 999, fontSize: 11, fontWeight: 700,
              background: 'rgba(248,113,113,0.14)', border: '1px solid rgba(248,113,113,0.5)', color: '#f87171',
            }}>Жизни: {details.lives}</span>
          )}
        </div>

        {details.myMatch && (
          <MyMatchCard match={details.myMatch} tournament={details} myUserId={myUserId}
            onOpenPlayer={onOpenPlayer} onGoToFile={goToFile} inRoom={currentRoomId != null && currentRoomId === details.myMatch.roomId} />
        )}

        {details.status === 'draft' && (
          <button
            onClick={() => (joined ? leave(details.id) : join(details.id))}
            style={{
              ...btnCss, width: '100%', marginTop: 12,
              background: joined
                ? 'transparent'
                : 'linear-gradient(90deg,var(--accent),var(--gradient))',
              color: joined ? '#f87171' : '#fff',
              border: joined ? '1px solid rgba(248,113,113,0.55)' : 'none',
            }}>
            {joined ? 'Покинуть турнир' : 'Участвовать'}
          </button>
        )}

        <Standings participants={details.participants || []} onOpenPlayer={onOpenPlayer} />

        {isBracket ? (
          <BracketView rounds={details.rounds || []} bracket={details.bracket} participants={details.participants || []}
            onOpenPlayer={onOpenPlayer} myUserId={myUserId} />
        ) : (
          <RoundsList rounds={details.rounds || []} onOpenPlayer={onOpenPlayer} />
        )}

        {details.autoAdvance === false && details.status === 'active' && (
          <div style={{ fontSize: 12, opacity: 0.6, marginTop: 12 }}>
            Следующий тур начинает ведущий — после окончания всех партий тура.
          </div>
        )}

        <div style={{ fontSize: 11, opacity: 0.45, marginTop: 16 }}>
          Создан: {fmtDate(details.createdAt)}
        </div>
      </div>
    );
  }

  return (
    <div style={{ padding: 16 }}>
      <style>{`@keyframes ts-live { 0%, 100% { opacity: 1; } 50% { opacity: 0.3; } }`}</style>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <h1 style={{ fontSize: 22, margin: 0 }}>Турниры</h1>
        <button onClick={onBack} style={backBtnCss}>← Назад</button>
      </div>
      <div style={{ fontSize: 11, opacity: 0.5, margin: '-8px 0 12px' }}>Список обновляется сам — когда ведущий создаёт турнир, он появится здесь сразу</div>
      {list.length === 0 && <div className="lg" style={{ padding: 20, background: 'var(--card-bg)', borderRadius: 12, opacity: 0.7 }}>Турниров пока нет — как только ведущий создаст турнир, он появится здесь сам</div>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {list.map(t => (
          <button className="lg" key={t.id} onClick={() => setSelected(t.id)} style={{
            padding: 14, background: 'var(--card-bg)',
            borderRadius: 'var(--radius)', border: '1px solid var(--card-border)',
            textAlign: 'left', color: 'var(--text)', cursor: 'pointer',
            display: 'flex', alignItems: 'flex-start', gap: 12, width: '100%',
          }}>
            <div style={{
              width: 40, height: 40, borderRadius: 12, flexShrink: 0,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              background: t.status === 'active' ? 'rgba(74,222,128,0.14)' : 'rgba(245,158,11,0.14)',
              border: `1px solid ${t.status === 'active' ? 'rgba(74,222,128,0.45)' : 'rgba(245,158,11,0.45)'}`,
              fontSize: 20,
            }}>{t.gameModuleId === 'chess' ? '♞' : '🏔'}</div>
            <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontWeight: 700, fontSize: 15, lineHeight: 1.25 }}>{t.name}</div>
              <div style={{ fontSize: 11, opacity: 0.65, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                {t.status === 'active' && <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#4ade80', animation: 'ts-live 1.4s ease-in-out infinite', flexShrink: 0 }} />}
                <span style={{ whiteSpace: 'nowrap' }}>{t.status === 'active' ? `Идёт · раунд ${t.currentRound}/${t.roundsPlanned}` : STATUS_LABELS[t.status] || t.status}</span>
                <span style={{ whiteSpace: 'nowrap' }}>· {t.participantsCount} участн.</span>
              </div>
              {t.formatLabel && (
                <div style={{ fontSize: 10, fontWeight: 800, padding: '3px 8px', borderRadius: 999, alignSelf: 'flex-start',
                  background: 'rgba(139,92,246,0.16)', border: '1px solid rgba(139,92,246,0.5)', color: '#c4b5fd' }}>
                  {t.formatLabel}
                </div>
              )}
            </div>
            <span style={{ fontSize: 20, opacity: 0.5, alignSelf: 'center' }}>›</span>
          </button>
        ))}
      </div>
    </div>
  );
}

// ─── «Мой следующий матч» ────────────────────────────────────────────────────

function MyMatchCard({ match, tournament, myUserId, onOpenPlayer, onGoToFile, inRoom }: {
  match: any; tournament: any; myUserId?: number | null; onOpenPlayer?: (userId: number) => void;
  onGoToFile: (code: string) => void; inRoom: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const [joining, setJoining] = useState(false);
  const isLive = match.status
    ? isLiveStatus(String(match.status))
    : tournament.currentRound === match.roundNumber;
  const finished = match.status === 'finished' || match.status === 'done';
  const players: any[] = Array.isArray(match.players) ? match.players : [];

  // Мой цвет: стол знает, кто белыми (sides-модули: шахматы)
  const mySide: 'w' | 'b' | null = typeof match.whiteUserId === 'number' && myUserId != null
    ? (match.whiteUserId === myUserId ? 'w' : 'b')
    : null;

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(String(match.joinCode || ''));
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {}
  }

  async function goToFile() {
    if (!match.joinCode || joining) return;
    setJoining(true);
    try { await onGoToFile(String(match.joinCode)); } finally { setJoining(false); }
  }

  return (
    <div style={{
      background: 'linear-gradient(120deg, var(--accent, #22d3ee), var(--gradient, #8b5cf6))',
      padding: 2, borderRadius: 16, marginTop: 4, marginBottom: 12,
      boxShadow: '0 8px 26px rgba(34,211,238,0.22)',
    }}>
      <div className="lg" style={{ background: 'var(--card-bg)', borderRadius: 14, padding: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: 1.2, color: 'var(--accent, #22d3ee)' }}>
            {isLive ? 'МОЙ МАТЧ — ИДЁТ СЕЙЧАС' : 'МОЙ СЛЕДУЮЩИЙ МАТЧ'}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            {match.tiebreak && (
              <span style={{
                fontSize: 12, fontWeight: 800, padding: '3px 9px', borderRadius: 999,
                background: 'rgba(245,158,11,0.16)', border: '1px solid rgba(245,158,11,0.6)', color: '#fbbf24', whiteSpace: 'nowrap',
              }}>⚔ Тай-брейк</span>
            )}
            {isLive && (
              <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 800, color: '#4ade80' }}>
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#4ade80', boxShadow: '0 0 8px #4ade80', display: 'inline-block' }} />
                LIVE
              </span>
            )}
          </div>
        </div>

        <div style={{ fontSize: 13, opacity: 0.8, marginTop: 6 }}>
          Раунд {match.roundNumber} · Стол {match.tableNumber}
        </div>

        {/* Мой цвет за доской */}
        {myUserId != null && players.some(p => p?.userId === myUserId) && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 10, fontSize: 14, fontWeight: 700 }}>
            <SideChip side={mySide} />
            <span>{mySide === 'w' ? 'Вы играете белыми' : mySide === 'b' ? 'Вы играете чёрными' : 'Цвет определится при старте партии'}</span>
          </div>
        )}

        {match.joinCode && (
          <button onClick={copyCode} style={{
            marginTop: 12, width: '100%', padding: '12px 14px',
            background: 'rgba(0,0,0,0.3)', border: '1px dashed rgba(34,211,238,0.6)', borderRadius: 12,
            color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          }}>
            <span>
              <span style={{ display: 'block', fontSize: 11, opacity: 0.6, textAlign: 'left', letterSpacing: 1 }}>
                КОД СТОЛА
              </span>
              <span style={{ fontSize: 30, fontWeight: 900, letterSpacing: 6, color: 'var(--accent, #22d3ee)', textShadow: '0 0 14px rgba(34,211,238,0.5)' }}>
                {match.joinCode}
              </span>
            </span>
            <span style={{ fontSize: 12, fontWeight: 700, opacity: 0.8 }}>
              {copied ? 'Скопировано' : 'Нажми, чтобы скопировать'}
            </span>
          </button>
        )}

        {/* За доску — запасной вход, если автопересадка не сработала */}
        {match.joinCode && !finished && !inRoom && (
          <button type="button" onClick={goToFile} style={{
            marginTop: 10, width: '100%', minHeight: 48, padding: '12px 16px', borderRadius: 12, cursor: 'pointer',
            background: 'linear-gradient(90deg, var(--accent, #22d3ee), var(--gradient, #8b5cf6))', color: '#fff',
            border: 'none', fontSize: 15, fontWeight: 800, boxShadow: '0 6px 20px rgba(34,211,238,0.3)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, opacity: joining ? 0.7 : 1,
          }}>
            {joining ? 'Вход за стол…' : 'За доску →'}
          </button>
        )}

        {players.length > 0 && (
          <div style={{ marginTop: 12 }}>
            <div style={{ fontSize: 12, opacity: 0.6, marginBottom: 6 }}>За столом</div>
            {players.map((p: any) => {
              const side = p?.side === 'w' || p?.side === 'b' ? p.side : (typeof match.whiteUserId === 'number' ? (match.whiteUserId === p?.userId ? 'w' : 'b') : null);
              return (
                <div key={p.userId} style={{
                  display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8,
                  padding: '5px 0', borderBottom: '1px solid var(--card-border)', fontSize: 13,
                }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                    <SideChip side={side} />
                    <PlayerLink userId={p.userId} nickname={p.nickname} onOpen={onOpenPlayer} />
                  </span>
                  <span style={{ opacity: 0.7, whiteSpace: 'nowrap' }}>
                    {p.draw ? 'ничья' : p.place != null ? `место ${p.place}` : ''}
                    {p.points != null && (p.draw || p.place != null) ? ' · ' : ''}
                    {p.points != null ? `${fmtPoints(p.points)} очк.` : ''}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

/** Квадрат цвета фигур (⬜ белые / ⬛ чёрные). */
function SideChip({ side }: { side: 'w' | 'b' | null }) {
  if (!side) return null;
  return (
    <span role="img" aria-label={side === 'w' ? 'белые' : 'чёрные'} style={{
      width: 12, height: 12, borderRadius: 3, flexShrink: 0, display: 'inline-block',
      background: side === 'w' ? '#f3e9d2' : '#1f2937',
      border: `1px solid ${side === 'w' ? '#9c8358' : '#000'}`,
      boxShadow: '0 0 0 1px rgba(255,255,255,0.2)',
    }} />
  );
}

// ─── Таблица результатов ─────────────────────────────────────────────────────

function Standings({ participants, onOpenPlayer }: {
  participants: any[]; onOpenPlayer?: (userId: number) => void;
}) {
  const tb = (p: any, key: 'buchholz' | 'berger') => num(p?.tiebreaks?.[key]);
  // Итоговый порядок: очки → Бухгольц → Бергер → победы → сумма очков
  const sorted = [...participants].sort((a, b) =>
    num(b.points) - num(a.points) ||
    tb(b, 'buchholz') - tb(a, 'buchholz') ||
    tb(b, 'berger') - tb(a, 'berger') ||
    num(b.wins) - num(a.wins) ||
    num(b.totalScore) - num(a.totalScore));

  const showDraws = participants.some(p => typeof p?.draws === 'number');
  const showTb = participants.some(p => typeof p?.tiebreaks?.buchholz === 'number' || typeof p?.tiebreaks?.berger === 'number');
  const hasByes = participants.some(p => num(p?.byes) > 0);

  const th: CSSProperties = { textAlign: 'right', fontWeight: 700, flexShrink: 0 };
  const td: CSSProperties = { textAlign: 'right', flexShrink: 0 };

  return (
    <div style={{ marginTop: 16 }}>
      <h3 style={{ fontSize: 15, margin: '0 0 10px' }}>Таблица результатов</h3>
      <div className="lg" style={{ ...cardCss, padding: '10px 10px 6px', overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
        <div style={{ minWidth: showTb ? 330 : 250 }}>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12, opacity: 0.6, fontWeight: 700, paddingBottom: 6, borderBottom: '1px solid var(--card-border)' }}>
            <span style={{ width: 26, flexShrink: 0 }}>#</span>
            <span style={{ flex: 1, minWidth: 60 }}>Игрок</span>
            <span style={{ ...th, width: 44 }}>Очки</span>
            <span style={{ ...th, width: 24 }} title="Победы">О</span>
            {showDraws && <span style={{ ...th, width: 24 }} title="Ничьи">Н</span>}
            <span style={{ ...th, width: 24 }} title="Поражения">П</span>
            {showTb && <span style={{ ...th, width: 38 }} title="Коэффициент Бухгольца">Бхц</span>}
            {showTb && <span style={{ ...th, width: 36 }} title="Коэффициент Бергера">Брг</span>}
          </div>
          {sorted.map((p, i) => {
            const place = i + 1;
            const accent = PLACE_ACCENT[place];
            const whites = num(p?.whiteCount);
            const blacks = num(p?.blackCount);
            const showSides = whites + blacks > 0;
            return (
              <div key={p.userId} style={{
                display: 'flex', gap: 6, alignItems: 'center', fontSize: 13,
                padding: '7px 0', borderBottom: '1px solid var(--card-border)',
                opacity: p.eliminated ? 0.5 : 1,
              }}>
                <span style={{ width: 26, flexShrink: 0, fontWeight: 800, color: accent || 'inherit', display: 'flex', alignItems: 'center', gap: 3 }}>
                  {p.rank != null ? p.rank : place}
                  {accent && <span style={{ width: 5, height: 5, borderRadius: '50%', background: accent, display: 'inline-block' }} />}
                </span>
                <span style={{ flex: 1, minWidth: 60, display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <PlayerLink userId={p.userId} nickname={p.nickname} onOpen={onOpenPlayer} style={{ fontWeight: 600 }} />
                    {p.eliminated && (
                      <span style={{
                        fontSize: 11, fontWeight: 800, padding: '1px 6px', borderRadius: 999,
                        background: 'rgba(248,113,113,0.14)', border: '1px solid rgba(248,113,113,0.45)', color: '#f87171',
                      }}>
                        выбыл{p.outPlace != null ? ` · место ${p.outPlace}` : ''}
                      </span>
                    )}
                  </span>
                  {(showSides || num(p?.byes) > 0) && (
                    <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, opacity: 0.85 }}>
                      {showSides && (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <SideChip side="w" />{whites}
                          <span style={{ width: 4 }} />
                          <SideChip side="b" />{blacks}
                        </span>
                      )}
                      {num(p?.byes) > 0 && (
                        <span style={{
                          fontSize: 11, fontWeight: 700, padding: '1px 7px', borderRadius: 999,
                          background: 'rgba(148,163,184,0.14)', border: '1px solid rgba(148,163,184,0.4)', color: '#cbd5e1',
                        }}>бай{num(p.byes) > 1 ? ` ×${num(p.byes)}` : ''}</span>
                      )}
                    </span>
                  )}
                </span>
                <span style={{ ...td, width: 44, color: 'var(--accent, #22d3ee)', fontWeight: 700 }}>{fmtPoints(p.points)}</span>
                <span style={{ ...td, width: 24, color: '#4ade80' }}>{num(p.wins)}</span>
                {showDraws && <span style={{ ...td, width: 24, color: '#fbbf24' }}>{num(p.draws)}</span>}
                <span style={{ ...td, width: 24, color: '#f87171' }}>{num(p.losses)}</span>
                {showTb && <span style={{ ...td, width: 38, opacity: 0.8 }}>{fmtTb(p?.tiebreaks?.buchholz)}</span>}
                {showTb && <span style={{ ...td, width: 36, opacity: 0.8 }}>{fmtTb(p?.tiebreaks?.berger)}</span>}
              </div>
            );
          })}
          {sorted.length === 0 && <div style={{ fontSize: 12, opacity: 0.6, paddingTop: 8 }}>Пока нет участников</div>}
        </div>
      </div>
      {hasByes && (
        <div style={{ fontSize: 12, opacity: 0.55, marginTop: 6 }}>бай — партия без соперника, очки начисляются как за победу</div>
      )}
    </div>
  );
}

/** Бухгольц/Бергер: бывают четверти (4.25) — до двух знаков без хвоста, половина — «½». */
function fmtTb(v: unknown): string {
  if (typeof v !== 'number' || !isFinite(v)) return '—';
  const r = Math.round(v * 100) / 100;
  if (Number.isInteger(r)) return String(r);
  if (Math.abs(r * 2 - Math.round(r * 2)) < 1e-9) return fmtPoints(r);
  return String(r).replace('.', ',');
}

// ─── Сетка на вылет ──────────────────────────────────────────────────────────

function BracketView({ rounds, bracket, participants, onOpenPlayer, myUserId }: {
  rounds: any[]; bracket: any; participants: any[]; onOpenPlayer?: (userId: number) => void; myUserId?: number | null;
}) {
  if (!rounds.length && !(bracket?.matches?.length > 0)) return null;
  return (
    <div style={{ marginTop: 16 }}>
      <h3 style={{ fontSize: 15, margin: '0 0 10px' }}>Сетка</h3>
      {bracket && Array.isArray(bracket.matches) && bracket.matches.length > 0 ? (
        <SeededBracket bracket={bracket} rounds={rounds} participants={participants} onOpenPlayer={onOpenPlayer} myUserId={myUserId} />
      ) : (
        <div style={{
          display: 'flex', gap: 12, overflowX: 'auto', paddingBottom: 8,
          WebkitOverflowScrolling: 'touch',
        }}>
          {rounds.map(r => (
            <div key={r.roundNumber} style={{ minWidth: 200, maxWidth: 240, flexShrink: 0 }}>
              <div style={{
                fontSize: 12, fontWeight: 800, marginBottom: 8,
                display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                color: r.status === 'finished' ? '#94a3b8' : 'var(--accent, #22d3ee)',
              }}>
                <span>Раунд {r.roundNumber}</span>
                <span style={{ fontSize: 11, opacity: 0.7 }}>{roundStatusLabel(r.status)}</span>
              </div>
              {(r.tables || []).map((tb: any) => (
                <MatchCard key={tb.id} table={tb} onOpenPlayer={onOpenPlayer} />
              ))}
              {(!r.tables || r.tables.length === 0) && (
                <div style={{
                  padding: 12, fontSize: 12, opacity: 0.5, textAlign: 'center',
                  border: '1px dashed var(--card-border)', borderRadius: 12,
                }}>Столы не назначены</div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Колонки по кругам; карточки распределены равномерно по высоте, чтобы пары сходились к следующим. */
function SeededBracket({ bracket, rounds, participants, onOpenPlayer, myUserId }: {
  bracket: any; rounds: any[]; participants: any[]; onOpenPlayer?: (userId: number) => void; myUserId?: number | null;
}) {
  const nick = (id: number) => participants.find(p => p?.userId === id)?.nickname || `Игрок ${id}`;
  const seedOf = (id: number) => (bracket.seeds || []).find((s: any) => s?.userId === id)?.seed;
  const tableById = new Map<number, any>();
  for (const r of rounds) for (const tb of (r.tables || [])) tableById.set(tb.id, tb);

  const byRound = new Map<number, any[]>();
  for (const m of bracket.matches) {
    const rn = num(m?.roundNumber) || 1;
    if (!byRound.has(rn)) byRound.set(rn, []);
    byRound.get(rn)!.push(m);
  }
  const roundNumbers = [...byRound.keys()].sort((a, b) => a - b);
  const last = roundNumbers[roundNumbers.length - 1];
  const label = (r: number) => r === last ? 'Финал' : r === last - 1 ? 'Полуфинал' : r === last - 2 ? 'Четвертьфинал' : `Раунд ${r}`;

  return (
    <div style={{ display: 'flex', gap: 10, overflowX: 'auto', paddingBottom: 8, WebkitOverflowScrolling: 'touch' }}>
      {roundNumbers.map(rn => (
        <div key={rn} style={{ minWidth: 196, flexShrink: 0, display: 'flex', flexDirection: 'column', justifyContent: 'space-around', gap: 10 }}>
          <div style={{
            fontSize: 12, fontWeight: 800, marginBottom: 2, color: '#a9b2cc',
          }}>{label(rn)}</div>
          {(byRound.get(rn) || []).sort((a, b) => num(a.tableNumber) - num(b.tableNumber)).map((m, idx) => {
            const table = tableById.get(m.tableId);
            const finished = !!m.winnerUserId || table?.status === 'finished' || table?.status === 'done';
            const playing = !finished && isLiveStatus(table?.status);
            return (
              <div key={m.tableId ?? `${rn}-${idx}`} style={{
                padding: 10, borderRadius: 12, fontSize: 12.5, flex: 1,
                background: finished ? 'rgba(0,0,0,0.25)' : 'var(--card-bg)',
                border: `1px solid ${playing ? 'rgba(34,211,238,0.55)' : 'var(--card-border)'}`,
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, opacity: 0.75, marginBottom: 6, gap: 6 }}>
                  <span style={{ fontWeight: 700 }}>Матч {m.tableNumber ?? idx + 1}{table?.tiebreak ? ' · ⚔ тай-брейк' : ''}</span>
                  <span style={{ fontWeight: 800, color: 'var(--accent, #22d3ee)', whiteSpace: 'nowrap' }}>{m.scoreText || (playing ? 'идёт' : finished ? '' : '—')}</span>
                </div>
                {(m.players || []).map((pid: number | null, slot: number) => {
                  const other = (m.players || [])[slot === 0 ? 1 : 0];
                  const isBye = pid == null && m.winnerUserId != null && m.winnerUserId === other;
                  const isWinner = pid != null && m.winnerUserId === pid;
                  const isLoser = pid != null && m.winnerUserId != null && m.winnerUserId !== pid;
                  const seed = pid != null ? seedOf(pid) : null;
                  return (
                    <div key={slot} style={{
                      display: 'flex', alignItems: 'center', gap: 6, padding: '4px 0', minHeight: 24,
                      color: isWinner ? '#4ade80' : isLoser ? 'rgba(169,178,204,0.6)' : 'inherit',
                      fontWeight: isWinner ? 800 : 500,
                    }}>
                      <span style={{ width: 20, flexShrink: 0, fontSize: 12, opacity: 0.6, fontVariantNumeric: 'tabular-nums' }}>{seed != null ? `#${seed}` : ''}</span>
                      <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {pid == null
                          ? (isBye
                            ? <span style={{ fontSize: 11, fontWeight: 700, padding: '1px 7px', borderRadius: 999, background: 'rgba(148,163,184,0.14)', border: '1px solid rgba(148,163,184,0.4)', color: '#cbd5e1' }}>Бай</span>
                            : <span style={{ opacity: 0.45 }}>Ожидает соперника</span>)
                          : <PlayerLink userId={pid} nickname={nick(pid)} onOpen={onOpenPlayer}
                            style={{ fontWeight: isWinner ? 800 : pid === myUserId ? 700 : 500, color: pid === myUserId ? 'var(--accent, #22d3ee)' : undefined }} />}
                      </span>
                      {isWinner && <span aria-label="победитель" style={{ color: '#4ade80', fontWeight: 900 }}>✓</span>}
                      {table && pid != null && <SideChip side={sideOf(table, pid)} />}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function MatchCard({ table, onOpenPlayer }: { table: any; onOpenPlayer?: (userId: number) => void }) {
  const players = [...(table.players || [])].sort((a: any, b: any) => (a.place ?? 99) - (b.place ?? 99));
  const finished = table.status === 'finished' || table.status === 'done';
  return (
    <div style={{
      padding: 10, borderRadius: 12, marginBottom: 8, fontSize: 12.5,
      background: finished ? 'rgba(0,0,0,0.25)' : 'var(--card-bg)',
      border: `1px solid ${finished ? 'var(--card-border)' : 'rgba(34,211,238,0.45)'}`,
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, opacity: 0.6, marginBottom: 5 }}>
        <span>Стол {table.tableNumber}</span>
        <span>{roundStatusLabel(table.status)}</span>
      </div>
      {players.map((p: any) => {
        const isWinner = p.place === 1 && !p.draw;
        return (
          <div key={p.userId} style={{
            display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6,
            padding: '3px 0',
            color: isWinner ? '#4ade80' : p.place != null ? 'inherit' : '#a9b2cc',
            fontWeight: isWinner ? 800 : 500,
          }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
              <SideChip side={sideOf(table, p.userId)} />
              <PlayerLink userId={p.userId} nickname={p.nickname} onOpen={onOpenPlayer} />
            </span>
            <span style={{ fontSize: 12, opacity: 0.75, whiteSpace: 'nowrap' }}>
              {p.draw ? '½' : p.place != null ? `${p.place} место` : ''}
              {p.points != null ? ` · ${fmtPoints(p.points)} очк.` : ''}
            </span>
          </div>
        );
      })}
    </div>
  );
}

// ─── Список раундов/столов (rounds / swiss) ──────────────────────────────────

function RoundsList({ rounds, onOpenPlayer }: { rounds: any[]; onOpenPlayer?: (userId: number) => void }) {
  if (!rounds.length) return null;
  return (
    <div style={{ marginTop: 16 }}>
      <h3 style={{ fontSize: 15, margin: '0 0 10px' }}>Раунды</h3>
      {rounds.map((r: any) => (
        <div key={r.roundNumber} style={{ marginTop: 4, marginBottom: 14 }}>
          <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>
            Раунд {r.roundNumber}
            <span style={{
              marginLeft: 8, fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 999,
              background: r.status === 'finished' ? 'rgba(148,163,184,0.14)' : 'rgba(74,222,128,0.14)',
              border: `1px solid ${r.status === 'finished' ? 'rgba(148,163,184,0.4)' : 'rgba(74,222,128,0.45)'}`,
              color: r.status === 'finished' ? '#94a3b8' : '#4ade80',
            }}>{roundStatusLabel(r.status)}</span>
          </div>
          {(r.tables || []).map((tb: any) => {
            const players = [...(tb.players || [])].sort((a: any, b: any) => {
              const sa = sideOf(tb, a.userId), sb = sideOf(tb, b.userId);
              if (sa !== sb) return sa === 'w' ? -1 : sb === 'w' ? 1 : 0;
              return (a.place ?? 99) - (b.place ?? 99);
            });
            const finished = tb.status === 'finished' || tb.status === 'done';
            return (
              <div className="lg" key={tb.id} style={{
                padding: 10, background: 'var(--card-bg)', borderRadius: 12, marginBottom: 8,
                fontSize: 12.5, border: `1px solid ${isLiveStatus(tb.status) ? 'rgba(34,211,238,0.45)' : 'var(--card-border)'}`,
              }}>
                <div style={{ fontWeight: 700, marginBottom: 4, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    Стол #{tb.tableNumber}
                    {tb.tiebreak && (
                      <span style={{
                        fontSize: 11, fontWeight: 800, padding: '2px 8px', borderRadius: 999,
                        background: 'rgba(245,158,11,0.16)', border: '1px solid rgba(245,158,11,0.6)', color: '#fbbf24', whiteSpace: 'nowrap',
                      }}>⚔ Тай-брейк</span>
                    )}
                    {num(tb.rematchCount) > 0 && (
                      <span style={{ fontSize: 11, opacity: 0.6, whiteSpace: 'nowrap' }}>повтор {tb.rematchCount}</span>
                    )}
                  </span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 8, whiteSpace: 'nowrap' }}>
                    {tb.scoreText && <span style={{ fontWeight: 800, color: 'var(--accent, #22d3ee)', fontSize: 13 }}>{tb.scoreText}</span>}
                    {tb.joinCode && <span style={{ opacity: 0.7, fontWeight: 600 }}>код {tb.joinCode}</span>}
                  </span>
                </div>
                {players.map((p: any) => {
                  const isWinner = p.place === 1 && !p.draw;
                  return (
                    <div key={p.userId} style={{
                      display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, padding: '3px 0',
                      color: isWinner ? '#4ade80' : undefined, fontWeight: isWinner ? 800 : 500,
                    }}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                        <SideChip side={sideOf(tb, p.userId)} />
                        <PlayerLink userId={p.userId} nickname={p.nickname} onOpen={onOpenPlayer} />
                      </span>
                      <span style={{ opacity: 0.7, whiteSpace: 'nowrap' }}>
                        {p.draw ? 'ничья' : finished && p.place != null ? `место: ${p.place}` : ''}
                        {p.points != null ? `${finished || p.draw ? ' · ' : ''}${fmtPoints(p.points)} очк.` : ''}
                      </span>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

const btnCss: CSSProperties = {
  padding: '13px 20px', fontSize: 14, fontWeight: 700,
  background: 'linear-gradient(90deg,#22d3ee,#8b5cf6)', color: '#fff',
  border: 'none', borderRadius: 12, cursor: 'pointer',
};
