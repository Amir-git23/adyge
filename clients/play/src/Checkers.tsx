import { ReactionButton } from './components/Emotes';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { confirmDialog, toast } from './components/Toast';
import { resolveAssetUrl } from './api';
import { formatChessClock, formatTimeControl, chessSoundForEvent, unlockChessAudio, type ChessGameEvent } from './Chess';

// ─── Шашки (русские) на телефоне ───────────────────────────────────────────────
// Форма данных повторяет шахматный контракт (agent-ctx/3-chess-contract.md),
// контракт шашек — agent-ctx/5-checkers-contract.md:
//   pub  (game:public)  — доска, история, часы, игроки, статус — вся комната;
//   priv (game:private) — мой цвет, легальные ходы (с путём взятия), права на ничью/сдачу.

export type CkColor = 'w' | 'b';
export type CkPiece = 'w' | 'W' | 'b' | 'B';

export interface CheckersHistoryItem {
  san: string; from: number; to: number; color: CkColor; clockAfter?: number; timeSpent?: number; captured?: number; promotion?: boolean;
}

export interface CheckersPublicView {
  game: 'checkers';
  board?: (CkPiece | null)[];
  turn?: CkColor;
  players?: Array<{ userId: number; nickname: string; color: CkColor }>;
  white?: { userId: number; nickname: string };
  black?: { userId: number; nickname: string };
  clocks?: { w: number; b: number } | null;
  turnStartedAt?: number | null;
  serverNow?: number;
  timeControl?: { baseMinutes: number; incrementSeconds: number } | null;
  status?: 'playing' | 'finished';
  result?: { winner: CkColor | 'draw'; reason: string; reasonText: string } | null;
  lastMove?: { from: number; to: number; path: number[] } | null;
  mustCapture?: boolean;
  history?: CheckersHistoryItem[];
  captured?: { w: number; b: number };
  pieces?: { w: number; b: number };
  drawOffer?: { byColor: CkColor } | null;
  tiebreak?: boolean;
  armageddon?: { whiteMinutes: number; blackMinutes: number } | null;
  tournament?: { id: number; roundNumber: number; tableNumber: number } | null;
}

export interface CheckersPrivateView {
  game: 'checkers';
  color?: CkColor | null;
  isMyTurn?: boolean;
  legalMoves?: Array<{ from: number; to: number; path: number[]; captured: number; capture: boolean; promotes: boolean }>;
  mustCapture?: boolean;
  drawOfferFromOpponent?: boolean;
  canOfferDraw?: boolean;
  canClaimThreefold?: boolean;
  repetitionCount?: number;
  myClock?: number | null;
  oppClock?: number | null;
  serverNow?: number;
  lastError?: { message: string; at: number } | null;
}

export interface CheckersPhoneProps {
  room: any;
  priv: CheckersPrivateView | null;
  myUserId: number;
  onAction: (action: string, data: any) => void;
  lastEvent?: ChessGameEvent | null;
  pub?: CheckersPublicView | null;
  /** реакции (эмодзи) — кнопка в шапке; без onEmote кнопки нет */
  onEmote?: (e: string) => void;
  emojis?: string[];
}

// ─── Утилиты ─────────────────────────────────────────────────────────────────

const FILES = 'abcdefgh';
const sqName = (sq: number) => FILES[sq & 7] + (Math.floor(sq / 8) + 1);
const fileOf = (sq: number) => sq & 7;
const rankOf = (sq: number) => sq >> 3;
const isDark = (sq: number) => (fileOf(sq) + rankOf(sq)) % 2 === 0;
const isWhite = (p: CkPiece | null | undefined): boolean => p === 'w' || p === 'W';
const isKingPiece = (p: CkPiece | null | undefined): boolean => p === 'W' || p === 'B';
function pieceLabel(p: CkPiece): string {
  const side = isWhite(p) ? 'белая' : 'чёрная';
  return isKingPiece(p) ? `${side} дамка` : `${side} шашка`;
}
/** Индекс доски ↔ индекс отображения (белые снизу; при flipped — чёрные снизу). */
function flipIndex(i: number, flipped: boolean): number {
  return flipped ? (i >> 3) * 8 + (7 - (i & 7)) : (7 - (i >> 3)) * 8 + (i & 7);
}

const ACCENT = 'var(--accent, #22d3ee)';
const LIGHT_SQUARE = 'var(--ch-light, #f0d9b5)';
const DARK_SQUARE = 'var(--ch-dark, #b58863)';
const CROWN_FONT = "'Segoe UI Symbol', 'Noto Sans Symbols 2', 'DejaVu Sans', 'FreeSerif', 'Apple Symbols', serif";

const CHECKERS_CSS = `
.ck-board { display: grid; grid-template-columns: repeat(8, minmax(0, 1fr)); grid-template-rows: repeat(8, minmax(0, 1fr));
  aspect-ratio: 1 / 1; width: 100%; user-select: none; -webkit-user-select: none; }
.ck-square { appearance: none; -webkit-appearance: none; position: relative; display: block; margin: 0; padding: 0; border: none;
  outline: none; font-family: inherit; touch-action: manipulation; -webkit-tap-highlight-color: transparent; }
.ck-square:focus-visible { outline: 3px solid #22d3ee; outline-offset: -3px; z-index: 3; }
.ck-piece { position: absolute; inset: 11%; border-radius: 50%; display: flex; align-items: center; justify-content: center;
  pointer-events: none; line-height: 1; box-shadow: 0 3px 6px rgba(0,0,0,0.35); }
.ck-piece::before { content: ''; position: absolute; inset: 14%; border-radius: 50%; border: 1px solid rgba(0,0,0,0.25); }
.ck-piece-w { background: radial-gradient(circle at 38% 32%, #fffaf0 0%, #f1e6c8 55%, #cdb98c 100%); border: 2px solid #7a6238; }
.ck-piece-b { background: radial-gradient(circle at 38% 32%, #4b4b58 0%, #26262e 55%, #0f0f14 100%); border: 2px solid #b9b2a0; }
.ck-piece-b::before { border-color: rgba(255,255,255,0.22); }
.ck-crown { position: relative; font-family: ${CROWN_FONT}; font-size: 0.62em; }
.ck-crown-w { color: #6b4f14; text-shadow: 0 1px 0 rgba(255,255,255,0.6); }
.ck-crown-b { color: #fde68a; text-shadow: 0 1px 0 rgba(0,0,0,0.8); }
@media (max-width: 559px) { .ck-piece { font-size: calc((100vw - 20px) / 12); } }
@media (min-width: 560px) { .ck-piece { font-size: 42px; } }
@keyframes ck-pop { from { transform: scale(0.6); opacity: 0; } 70% { transform: scale(1.1); opacity: 1; } to { transform: scale(1); opacity: 1; } }
@keyframes ck-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.4; } }
@keyframes ck-drop { from { transform: translateY(-14%) scale(1.12); opacity: 0.3; } to { transform: none; opacity: 1; } }
.ck-drop { animation: ck-drop 160ms ease-out both; }
.ck-target { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; pointer-events: none; }
.ck-target-dot { width: 28%; height: 28%; border-radius: 50%; background: rgba(15,23,42,0.45); box-shadow: 0 0 0 2px rgba(255,255,255,0.25); }
.ck-target-ring { position: absolute; inset: 6%; border-radius: 50%; box-shadow: inset 0 0 0 4px rgba(220,38,38,0.85); }
`;

function btnStyle(kind: 'primary' | 'ghost' | 'danger'): CSSProperties {
  const base: CSSProperties = {
    minHeight: 40, padding: '8px 12px', borderRadius: 12, fontSize: 13, fontWeight: 700, cursor: 'pointer',
    lineHeight: 1.2, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6,
  };
  if (kind === 'primary') {
    return { ...base, background: `linear-gradient(90deg, ${ACCENT}, var(--gradient, #8b5cf6))`, color: '#fff', border: 'none', boxShadow: '0 6px 20px rgba(34,211,238,0.3)' };
  }
  if (kind === 'danger') {
    return { ...base, background: 'rgba(127,29,29,0.35)', color: '#fca5a5', border: '1px solid rgba(248,113,113,0.5)' };
  }
  return { ...base, background: 'var(--card-bg, #12172e)', color: 'var(--text, #e8ecf5)', border: '1px solid var(--card-border, #242b52)' };
}

function Badge({ children, color = '#c4b5fd', bg = 'rgba(139,92,246,0.16)', border = 'rgba(139,92,246,0.55)' }: {
  children: React.ReactNode; color?: string; bg?: string; border?: string;
}) {
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 13, fontWeight: 800, padding: '3px 9px', borderRadius: 999,
      background: bg, border: `1px solid ${border}`, color, whiteSpace: 'nowrap', lineHeight: 1.3,
    }}>{children}</span>
  );
}

/** Шашка для плачек и лобби: цветной кружок, у дамки — корона */
export function CheckersDisc({ piece, size = 14 }: { piece: CkPiece; size?: number }) {
  const white = isWhite(piece);
  return (
    <span aria-hidden style={{
      width: size, height: size, borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
      background: white ? 'radial-gradient(circle at 38% 32%, #fffaf0, #d9c79c)' : 'radial-gradient(circle at 38% 32%, #4b4b58, #15151b)',
      border: `1.5px solid ${white ? '#7a6238' : '#b9b2a0'}`, boxShadow: '0 1px 2px rgba(0,0,0,0.4)',
      fontFamily: CROWN_FONT, fontSize: size * 0.7, lineHeight: 1,
      color: white ? '#6b4f14' : '#fde68a',
    }}>{isKingPiece(piece) ? '♛' : ''}</span>
  );
}

function Avatar({ url, emoji }: { url: string | null; emoji: string | null }) {
  const [broken, setBroken] = useState(false);
  if (url && !broken) {
    return (
      <img src={url} alt="" onError={() => setBroken(true)}
        style={{ width: 36, height: 36, borderRadius: '50%', objectFit: 'cover', flexShrink: 0, border: '2px solid rgba(255,255,255,0.22)' }} />
    );
  }
  return (
    <span aria-hidden style={{ width: 36, height: 36, borderRadius: '50%', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(255,255,255,0.08)', fontSize: 20 }}>
      {emoji || '👤'}
    </span>
  );
}

// ─── Часы по времени сервера (тик 200 мс) ─────────────────────────────────────

function useClocks(pub: CheckersPublicView | null | undefined): { w: number | null; b: number | null } {
  const [, setTick] = useState(0);
  const syncRef = useRef<{ serverNow: number; perf: number } | null>(null);
  useEffect(() => {
    const t = window.setInterval(() => setTick(v => v + 1), 200);
    return () => window.clearInterval(t);
  }, []);
  const serverNow = typeof pub?.serverNow === 'number' ? pub.serverNow : null;
  if (syncRef.current === null || syncRef.current.serverNow !== serverNow) {
    syncRef.current = { serverNow: serverNow ?? 0, perf: performance.now() };
  }
  const sync = syncRef.current;
  const nowServer = sync.serverNow + (performance.now() - sync.perf);
  const c = pub?.clocks;
  const clocks = c && typeof c.w === 'number' && typeof c.b === 'number' ? c : null;
  if (!clocks) return { w: null, b: null };
  const playing = pub?.status === 'playing';
  const startedAt = typeof pub?.turnStartedAt === 'number' ? pub.turnStartedAt : null;
  const elapsed = (color: CkColor) =>
    playing && pub?.turn === color && startedAt != null ? Math.max(0, nowServer - startedAt) : 0;
  return { w: Math.max(0, clocks.w - elapsed('w')), b: Math.max(0, clocks.b - elapsed('b')) };
}

// ─── Экран партии ─────────────────────────────────────────────────────────────

export function CheckersPhone({ room, priv, myUserId, onAction, lastEvent, pub, onEmote, emojis }: CheckersPhoneProps) {
  const [flippedOverride, setFlippedOverride] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [promoSeq, setPromoSeq] = useState<number | null>(null);
  const [captureFx, setCaptureFx] = useState<{ n: number; id: number } | null>(null);
  const shownErrorRef = useRef<number | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const board: (CkPiece | null)[] = Array.isArray(pub?.board) ? pub.board : Array(64).fill(null);
  const history: CheckersHistoryItem[] = Array.isArray(pub?.history) ? pub.history : [];
  const lm = pub?.lastMove ?? null;
  const myColor = priv?.color ?? null;
  const flipped = flippedOverride ? !!(myColor === 'b') ? false : true : myColor === 'b';
  const meColor: CkColor = myColor || 'w';
  const oppColor: CkColor = meColor === 'b' ? 'w' : 'b';
  const finished = pub?.status === 'finished';
  const clocks = useClocks(pub);

  // Все ходы партии — по одному в строке (у взятий запись длинная)
  const pairs = useMemo(() => {
    const out: Array<{ num: number; w?: CheckersHistoryItem; b?: CheckersHistoryItem }> = [];
    for (let i = 0; i < history.length; i += 2) out.push({ num: i / 2 + 1, w: history[i], b: history[i + 1] });
    return out;
  }, [history]);
  const lastIdx = history.length - 1;

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [history.length]);

  // Мой ход закончился (или доска сменилась) — снимаем выделение
  const turnKey = `${pub?.turn}-${history.length}`;
  useEffect(() => { setSelected(null); }, [turnKey, myColor]);

  // События: звук, «Дамка!», «Взято N» поверх доски, ошибки
  useEffect(() => {
    if (!lastEvent || typeof lastEvent !== 'object') return;
    const seq = (lastEvent as any)._seq;
    if (lastEvent.type === 'promotion') setPromoSeq(seq ?? Date.now());
    const n = typeof lastEvent.data?.captured === 'number' ? lastEvent.data.captured : 0;
    if (lastEvent.type === 'move' && n >= 2) setCaptureFx({ n, id: seq ?? Date.now() });
    if (lastEvent.type === 'error') toast(lastEvent.data?.message || 'Ошибка хода', 'error');
    if (lastEvent.type === 'draw_offered' && lastEvent.data?.byColor !== myColor) toast('Соперник предлагает ничью', 'info');
  }, [lastEvent, myColor]);
  useEffect(() => { chessSoundForEvent(lastEvent); }, [lastEvent]);
  useEffect(() => {
    if (!promoSeq) return;
    const t = window.setTimeout(() => setPromoSeq(null), 1400);
    return () => window.clearTimeout(t);
  }, [promoSeq]);
  useEffect(() => {
    if (!captureFx) return;
    const t = window.setTimeout(() => setCaptureFx(null), 1200);
    return () => window.clearTimeout(t);
  }, [captureFx]);
  useEffect(() => {
    const e = priv?.lastError;
    if (!e || shownErrorRef.current === e.at) return;
    shownErrorRef.current = e.at;
    toast(e.message, 'error');
  }, [priv?.lastError]);

  const roomPlayers: any[] = Array.isArray(room?.players) ? room.players : [];
  const playerOf = (color: CkColor) => {
    const info = color === 'w' ? pub?.white : pub?.black;
    const fromList = (pub?.players || []).find(p => p?.color === color);
    const userId: number | null = info?.userId ?? fromList?.userId ?? null;
    const rp = roomPlayers.find(p => p?.userId && p.userId === userId);
    return {
      userId,
      nickname: info?.nickname || fromList?.nickname || rp?.nickname || (color === 'w' ? 'Белые' : 'Чёрные'),
      avatarUrl: rp?.avatarUrl ? resolveAssetUrl(rp.avatarUrl) : null,
      avatarEmoji: rp?.avatarEmoji ?? null,
    };
  };
  const white = playerOf('w');
  const black = playerOf('b');
  const captured = { w: pub?.captured?.w ?? 0, b: pub?.captured?.b ?? 0 };

  const myTurn = !finished && !!myColor && priv?.isMyTurn === true;
  const moves = myTurn ? (priv?.legalMoves || []) : [];
  const mustCapture = !!priv?.mustCapture;
  const movesFrom = (from: number) => moves.filter(m => m.from === from);

  const tapSquare = (sq: number) => {
    if (!myTurn) return;
    if (selected !== null) {
      const cand = movesFrom(selected).filter(m => m.to === sq);
      if (cand.length > 0) {
        // несколько маршрутов с общим началом и концом: все бьют столько же — берём первый
        const m = cand[0];
        onAction('move', { from: m.from, to: m.to, path: m.path });
        setSelected(null);
        return;
      }
    }
    const piece = board[sq];
    if (piece && isWhite(piece) === (myColor === 'w') && movesFrom(sq).length > 0) {
      setSelected(selected === sq ? null : sq);
      return;
    }
    if (selected !== null) setSelected(null);
  };

  // Статус
  const result = pub?.result;
  const opponentOffers = !finished && !!myColor && priv?.drawOfferFromOpponent === true;
  const myOffer = !finished && !!myColor && pub?.drawOffer?.byColor === myColor;
  let statusText: string;
  let statusColor = ACCENT;
  if (finished) {
    if (result?.winner === 'draw') { statusText = `Ничья — ${result.reasonText || 'по соглашению сторон'}`; statusColor = '#fbbf24'; }
    else if (!myColor) { statusText = `Партия окончена${result?.reasonText ? ` · ${result.reasonText}` : ''}`; statusColor = '#cbd5e1'; }
    else if (result && result.winner === myColor) { statusText = 'Победа!'; statusColor = '#4ade80'; }
    else if (result) { statusText = `Поражение${result.reasonText ? ` · ${result.reasonText}` : ''}`; statusColor = '#f87171'; }
    else { statusText = 'Партия окончена'; statusColor = '#cbd5e1'; }
  } else if (myTurn) {
    statusText = mustCapture ? 'Ваш ход — взятие обязательно' : 'Ваш ход';
  } else if (!myColor) {
    statusText = `Ход ${pub?.turn === 'w' ? 'белых' : 'чёрных'}${pub?.mustCapture ? ' · взятие обязательно' : ''}`;
    statusColor = '#a9b2cc';
  } else {
    statusText = `Ход соперника${pub?.mustCapture ? ' · у него взятие' : ''}`;
    statusColor = '#a9b2cc';
  }

  const canAct = !finished && !!myColor;
  const doResign = async () => {
    if (await confirmDialog('Сдаться? Партия будет проиграна.', 'Сдаться')) onAction('resign', {});
  };
  const targets = new Map<number, 'quiet' | 'capture'>();
  if (selected !== null) for (const m of movesFrom(selected)) targets.set(m.to, m.capture ? 'capture' : 'quiet');
  const pathSquares = new Set<number>();
  if (selected !== null) for (const m of movesFrom(selected)) for (const p of m.path) if (p !== m.to) pathSquares.add(p);
  const lmKey = lm ? `${lm.from}-${lm.to}-${history.length}` : null;

  return (
    <div style={{ padding: '10px 8px calc(16px + env(safe-area-inset-bottom, 0px))', minHeight: '100vh', display: 'flex', flexDirection: 'column', gap: 8 }}
      onPointerDownCapture={unlockChessAudio}>
      <style>{CHECKERS_CSS}</style>

      {/* Шапка */}
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
          <span style={{ fontFamily: 'var(--font-display)', fontSize: 20, fontWeight: 700, lineHeight: 1.1 }}>Шашки</span>
          {pub?.tiebreak && (
            <Badge color="#fbbf24" bg="rgba(245,158,11,0.14)" border="rgba(245,158,11,0.55)">
              Армагеддон{pub.armageddon ? ` · ⬜${pub.armageddon.whiteMinutes}′ ⬛${pub.armageddon.blackMinutes}′` : ''}
            </Badge>
          )}
          {!pub?.tiebreak && (
            <Badge color="#a9b2cc" bg="rgba(148,163,184,0.1)" border="rgba(148,163,184,0.35)">{formatTimeControl(pub?.timeControl)}</Badge>
          )}
          {pub?.tournament && (
            <Badge color="#4ade80" bg="rgba(74,222,128,0.12)" border="rgba(74,222,128,0.45)">
              Турнир · тур {pub.tournament.roundNumber} · стол {pub.tournament.tableNumber}
            </Badge>
          )}
        </div>
        {onEmote && <ReactionButton onEmote={onEmote} emojis={emojis} />}
        <button type="button" onClick={() => setFlippedOverride(v => !v)} style={{ ...btnStyle('ghost'), flexShrink: 0, padding: '8px 10px' }}
          aria-label="Повернуть доску" aria-pressed={flipped}>
          <span aria-hidden style={{ fontSize: 16 }}>↻</span> Повернуть
        </button>
      </div>

      {/* Соперник */}
      <PlayerBar color={oppColor} player={oppColor === 'w' ? white : black} taken={captured[oppColor]} clock={clocks[oppColor]} active={!finished && pub?.turn === oppColor} />

      {/* Доска */}
      <div style={{ position: 'relative', borderRadius: 12, overflow: 'hidden', border: '2px solid #3a2a1c', boxShadow: '0 10px 30px rgba(0,0,0,0.45), 0 0 0 1px rgba(255,255,255,0.06)' }}>
        <div className="ck-board" role="group" aria-label="Доска шашек">
          {Array.from({ length: 64 }, (_, di) => {
            const sq = flipIndex(di, flipped);
            const piece = board[sq];
            const dark = isDark(sq);
            const isLast = !!lmKey && (sq === lm!.from || sq === lm!.to || lm!.path.includes(sq));
            const isSelected = sq === selected;
            const target = targets.get(sq);
            const onPath = pathSquares.has(sq);
            const fileLabel = di >= 56 ? FILES[flipped ? 7 - (di & 7) : di & 7] : null;
            const rankLabel = (di & 7) === 0 ? String(flipped ? (di >> 3) + 1 : 8 - (di >> 3)) : null;
            const coordColor = !dark ? 'color-mix(in srgb, var(--ch-dark, #b58863) 70%, black)' : 'color-mix(in srgb, var(--ch-light, #f0d9b5) 85%, white)';
            const label = `${sqName(sq)}: ${piece ? pieceLabel(piece) : dark ? 'пусто' : 'светлое поле'}${isLast ? ', последний ход' : ''}${isSelected ? ', выбрано' : ''}${target ? ', можно походить' : ''}`;
            const justMoved = lm && lm.to === sq && history.length > 0;
            return (
              <button key={di} type="button" className="ck-square" onClick={() => tapSquare(sq)} aria-label={label} disabled={!dark}
                style={{ background: dark ? DARK_SQUARE : LIGHT_SQUARE, cursor: dark ? 'pointer' : 'default' }}>
                {isLast && <span aria-hidden style={{ position: 'absolute', inset: 0, background: 'rgba(255, 213, 79, 0.32)' }} />}
                {onPath && <span aria-hidden style={{ position: 'absolute', inset: 0, background: 'rgba(255, 213, 79, 0.22)' }} />}
                {isSelected && <span aria-hidden style={{ position: 'absolute', inset: 0, background: 'rgba(255, 213, 79, 0.6)' }} />}
                {piece && (
                  <span key={justMoved ? `m${history.length}` : 'still'} className={`ck-piece ck-piece-${isWhite(piece) ? 'w' : 'b'}${justMoved ? ' ck-drop' : ''}`}
                    aria-hidden>
                    {isKingPiece(piece) && <span className={`ck-crown ck-crown-${isWhite(piece) ? 'w' : 'b'}`}>♛</span>}
                  </span>
                )}
                {target && (
                  <span className="ck-target">
                    <span className="ck-target-dot" />
                    {target === 'capture' && <span className="ck-target-ring" />}
                  </span>
                )}
                {rankLabel && <span aria-hidden style={{ position: 'absolute', top: 1, left: 3, fontSize: 12, fontWeight: 800, lineHeight: 1.1, color: coordColor, textShadow: '0 0 2px rgba(0,0,0,0.4)' }}>{rankLabel}</span>}
                {fileLabel && <span aria-hidden style={{ position: 'absolute', bottom: 1, right: 3, fontSize: 12, fontWeight: 800, lineHeight: 1.1, color: coordColor, textShadow: '0 0 2px rgba(0,0,0,0.4)' }}>{fileLabel}</span>}
              </button>
            );
          })}
        </div>
        {/* «Дамка!» / «×2» на миг поверх доски */}
        {(promoSeq != null || captureFx != null) && (
          <div aria-live="assertive" style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6, pointerEvents: 'none' }}>
            {captureFx != null && (
              <div key={`c${captureFx.id}`} style={{ fontFamily: 'var(--font-display)', fontSize: 54, fontWeight: 700, color: '#fde68a', textShadow: '0 2px 0 #7c2d12, 0 0 24px rgba(0,0,0,0.7), 0 0 6px #7c2d12', animation: 'ck-pop 220ms ease-out both' }}>
                ×{captureFx.n}!
              </div>
            )}
            {promoSeq != null && (
              <div key={`p${promoSeq}`} style={{ fontFamily: 'var(--font-display)', fontSize: 40, fontWeight: 700, color: '#4ade80', textShadow: '0 2px 0 #14532d, 0 0 24px rgba(0,0,0,0.7)', animation: 'ck-pop 220ms ease-out both' }}>
                Дамка!
              </div>
            )}
          </div>
        )}
      </div>

      {/* Я */}
      <PlayerBar color={meColor} player={meColor === 'w' ? white : black} taken={captured[meColor]} clock={clocks[meColor]} active={!finished && !!myColor && pub?.turn === myColor} isMe={!!myColor} />

      {/* Статус и действия */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div aria-live="polite" style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 36, padding: '6px 12px', borderRadius: 12, background: 'var(--card-bg, #12172e)', border: `1px solid ${statusColor}55`, fontSize: 14, fontWeight: 700, color: statusColor }}>
          <span aria-hidden style={{ width: 8, height: 8, borderRadius: '50%', background: statusColor, boxShadow: `0 0 8px ${statusColor}`, flexShrink: 0, animation: !finished && myTurn ? 'ck-pulse 1.2s ease-in-out infinite' : undefined }} />
          <span style={{ flex: 1, minWidth: 0 }}>{statusText}</span>
          {myOffer && <span style={{ fontSize: 13, fontWeight: 600, opacity: 0.8, whiteSpace: 'nowrap' }}>ждём ответа</span>}
        </div>
        {opponentOffers && (
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', padding: 10, borderRadius: 12, background: 'rgba(245,158,11,0.12)', border: '1px solid rgba(245,158,11,0.45)', fontSize: 13, fontWeight: 700 }}>
            <span style={{ flex: 1 }}>Соперник предлагает ничью</span>
            <button type="button" onClick={() => onAction('accept_draw', {})} style={{ ...btnStyle('primary'), padding: '6px 12px' }}>Согласиться</button>
            <button type="button" onClick={() => onAction('decline_draw', {})} style={{ ...btnStyle('ghost'), padding: '6px 12px' }}>Отказать</button>
          </div>
        )}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {canAct && !pub?.drawOffer && (
            <button type="button" onClick={() => onAction('offer_draw', {})} style={{ ...btnStyle('ghost'), flex: '1 1 auto' }}>½ Предложить ничью</button>
          )}
          {canAct && priv?.canClaimThreefold === true && (
            <button type="button" onClick={() => onAction('claim_draw', { type: 'threefold' })} style={{ ...btnStyle('ghost'), flex: '1 1 auto', flexDirection: 'column', gap: 2 }}>
              <span>Заявить ничью</span>
              <span style={{ fontSize: 13, fontWeight: 500, opacity: 0.75 }}>троекратное повторение</span>
            </button>
          )}
          {canAct && (
            <button type="button" onClick={doResign} style={{ ...btnStyle('danger'), flex: '0 0 auto' }}>🏳 Сдаться</button>
          )}
        </div>
      </div>

      {/* История ходов */}
      <div ref={listRef} role="log" aria-label="Ходы партии" style={{ background: 'var(--card-bg, #12172e)', border: '1px solid var(--card-border, #1f2544)', borderRadius: 14, padding: '0 10px 8px', maxHeight: 148, overflowY: 'auto', flex: 1, minHeight: 76 }}>
        <div style={{ position: 'sticky', top: 0, zIndex: 1, background: 'var(--card-bg, #12172e)', padding: '8px 0 6px', fontSize: 13, fontWeight: 800, letterSpacing: 1, color: '#a9b2cc' }}>
          ХОДЫ · {history.length} · взято <CheckersDisc piece="b" size={11} /> {captured.w} · <CheckersDisc piece="w" size={11} /> {captured.b}
        </div>
        {history.length === 0 ? (
          <div style={{ fontSize: 13, opacity: 0.55, padding: '6px 0 10px' }}>Пока нет ходов — первый ход за белыми. Взятие обязательно.</div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: '34px 1fr 1fr' }}>
            {pairs.map(pair => {
              const iw = 2 * (pair.num - 1);
              const ib = iw + 1;
              const cell = (idx: number, h?: CheckersHistoryItem): CSSProperties => ({
                fontSize: 13, padding: '3px 8px', borderRadius: 6,
                fontWeight: lastIdx === idx ? 800 : 400,
                background: lastIdx === idx ? 'rgba(34,211,238,0.18)' : 'transparent',
                color: lastIdx === idx ? ACCENT : (h?.captured ? '#fde68a' : 'inherit'),
                whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
              });
              return (
                <div key={pair.num} style={{ display: 'contents' }}>
                  <span style={{ fontSize: 13, opacity: 0.55, padding: '3px 0', fontVariantNumeric: 'tabular-nums' }}>{pair.num}.</span>
                  <span style={cell(iw, pair.w)} title={pair.w?.san}>{pair.w?.san}{pair.w?.promotion ? '♛' : ''}</span>
                  <span style={cell(ib, pair.b)} title={pair.b?.san}>{pair.b?.san}{pair.b?.promotion ? '♛' : ''}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Плашка игрока ────────────────────────────────────────────────────────────

function PlayerBar({ color, player, taken, clock, active, isMe }: {
  color: CkColor; player: { userId: number | null; nickname: string; avatarUrl: string | null; avatarEmoji: string | null };
  taken: number; clock: number | null; active: boolean; isMe?: boolean;
}) {
  const low = active && clock != null && clock < 20000;
  const flagged = active && clock != null && clock <= 0;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 10px 6px 6px', borderRadius: 14, background: 'var(--card-bg, #12172e)',
      border: `1px solid ${active ? 'rgba(34,211,238,0.55)' : 'var(--card-border, #1f2544)'}`,
      boxShadow: active ? '0 0 0 1px rgba(34,211,238,0.18), 0 6px 18px rgba(0,0,0,0.3)' : 'none' }}>
      <Avatar url={player.avatarUrl} emoji={player.avatarEmoji} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 14, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden' }}>
          <CheckersDisc piece={color === 'w' ? 'w' : 'b'} size={13} />
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{player.nickname}</span>
          {isMe && <span style={{ fontSize: 13, fontWeight: 600, opacity: 0.6, flexShrink: 0 }}>(вы)</span>}
        </div>
        <div style={{ fontSize: 12, opacity: 0.65, minHeight: 16 }}>взято шашек: {taken}</div>
      </div>
      <div style={{ flexShrink: 0, minWidth: 92, padding: '6px 10px', borderRadius: 12, background: 'rgba(0,0,0,0.45)', fontVariantNumeric: 'tabular-nums', textAlign: 'center',
        border: `1px solid ${flagged ? '#ef4444' : low ? '#f87171' : active ? 'rgba(34,211,238,0.6)' : 'var(--card-border, #1f2544)'}`,
        color: low || flagged ? '#f87171' : active ? '#fff' : '#a9b2cc', fontWeight: 800, fontSize: 20, lineHeight: 1.1,
        animation: low ? 'ck-pulse 0.9s ease-in-out infinite' : undefined }}>
        {clock == null ? <span style={{ fontSize: 14, fontWeight: 700 }}>Без часов</span> : formatChessClock(clock)}
      </div>
    </div>
  );
}

/** Состояние партии ещё не получено. */
export function CheckersSkeleton() {
  return (
    <div style={{ padding: 16, minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 18 }}>
      <style>{CHECKERS_CSS}</style>
      <div aria-hidden style={{ width: '100%', maxWidth: 520, aspectRatio: '1 / 1', borderRadius: 12, opacity: 0.3, animation: 'ck-pulse 1.6s ease-in-out infinite',
        background: 'repeating-conic-gradient(#f0d9b5 0% 25%, #b58863 0% 50%)', backgroundSize: '25% 25%' }} />
      <div role="status" style={{ fontSize: 15, fontWeight: 700, opacity: 0.8 }}>Подключение к партии…</div>
      <div style={{ fontSize: 13, opacity: 0.55 }}>Получаем доску и часы с сервера</div>
    </div>
  );
}

// ─── Карточка шашек в лобби ──────────────────────────────────────────────────

/** Компактная карточка для экрана лобби: контроль времени, игроки и их цвета. */
export function CheckersLobbyCard({ room }: { room: any }) {
  const s = room?.settings || {};
  const players: any[] = Array.isArray(room?.players) ? room.players : [];
  const fixedWhite = typeof s.whiteUserId === 'number';
  return (
    <div style={{ padding: 14, borderRadius: 'var(--radius, 14px)', border: '1px solid rgba(245,158,11,0.35)', background: 'linear-gradient(145deg, var(--card-bg, #12172e), rgba(245,158,11,0.10))', display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <span aria-hidden style={{ display: 'flex', gap: 2 }}><CheckersDisc piece="w" size={24} /><CheckersDisc piece="b" size={24} /><CheckersDisc piece="W" size={24} /></span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 16, fontWeight: 800 }}>Шашки</div>
          <div style={{ fontSize: 13, opacity: 0.65 }}>Партия один на один · русские шашки</div>
        </div>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        <Badge color="#fbbf24" bg="rgba(245,158,11,0.14)" border="rgba(245,158,11,0.5)">⏱ {formatTimeControl(s)}</Badge>
        <Badge>Взятие обязательно</Badge>
        {s.tiebreak && <Badge color="#f87171" bg="rgba(248,113,113,0.12)" border="rgba(248,113,113,0.45)">Армагеддон</Badge>}
      </div>
      <div>
        <div style={{ fontSize: 13, opacity: 0.6, marginBottom: 6 }}>Игроки ({players.length}/2)</div>
        {players.map((p: any) => (
          <div key={p?.userId} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0', fontSize: 14, fontWeight: 600 }}>
            <Avatar url={p?.avatarUrl ? resolveAssetUrl(p.avatarUrl) : null} emoji={p?.avatarEmoji ?? null} />
            <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p?.nickname}</span>
            {fixedWhite && <CheckersDisc piece={p?.userId === s.whiteUserId ? 'w' : 'b'} size={14} />}
          </div>
        ))}
        {!fixedWhite && (
          <div style={{ fontSize: 12, opacity: 0.6, padding: '4px 0 2px' }}>Белые / чёрные определятся при старте</div>
        )}
      </div>
    </div>
  );
}
