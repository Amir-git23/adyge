import { ReactionButton } from './components/Emotes';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { confirmDialog, toast } from './components/Toast';
import { resolveAssetUrl } from './api';

// ─── Шахматы на телефоне ──────────────────────────────────────────────────────
// Форма данных — agent-ctx/3-chess-contract.md, §1:
//   pub  (game:public)  — доска, история, часы, игроки, статус — вся комната;
//   priv (game:private) — мой цвет, легальные ходы, права на ничью/сдачу.
// Часы считает клиент: remaining = clocks[turn] − (serverNowAtClient − turnStartedAt).

export type ChessColor = 'w' | 'b';
export type ChessPromo = 'q' | 'r' | 'b' | 'n';

export interface ChessHistoryItem {
  san: string; from: number; to: number; color: ChessColor; clockAfter?: number; timeSpent?: number;
}

export interface ChessPublicView {
  game: 'chess';
  variant?: 'standard' | '960';
  startFen?: string | null;
  board?: (string | null)[];
  turn?: ChessColor;
  players?: Array<{ userId: number; nickname: string; color: ChessColor }>;
  white?: { userId: number; nickname: string };
  black?: { userId: number; nickname: string };
  clocks?: { w: number; b: number } | null;
  turnStartedAt?: number | null;
  serverNow?: number;
  timeControl?: { baseMinutes: number; incrementSeconds: number } | null;
  status?: 'playing' | 'finished';
  result?: { winner: ChessColor | 'draw'; reason: string; reasonText: string } | null;
  lastMove?: { from: number; to: number } | null;
  check?: boolean;
  checkSquare?: number | null;
  history?: ChessHistoryItem[];
  moveNumber?: number;
  captured?: { w: string[]; b: string[] };
  material?: { w: number; b: number };
  drawOffer?: { byColor: ChessColor } | null;
  tiebreak?: boolean;
  armageddon?: { whiteMinutes: number; blackMinutes: number } | null;
  tournament?: { id: number; roundNumber: number; tableNumber: number } | null;
  createdAt?: number;
}

export interface ChessPrivateView {
  game: 'chess';
  color?: ChessColor | null;
  isMyTurn?: boolean;
  legalMoves?: Array<{ from: number; to: number; promotions?: ChessPromo[]; capture?: boolean }>;
  drawOfferFromOpponent?: boolean;
  canOfferDraw?: boolean;
  canClaimThreefold?: boolean;
  canClaimFifty?: boolean;
  repetitionCount?: number;
  myClock?: number | null;
  oppClock?: number | null;
  serverNow?: number;
  lastError?: { message: string; at: number } | null;
}

/** Последнее событие game:event (App добавляет _seq, чтобы повторные события тоже срабатывали). */
export interface ChessGameEvent { type: string; data?: any; _seq?: number }

export interface ChessPhoneProps {
  room: any;
  priv: ChessPrivateView | null;
  myUserId: number;
  onAction: (action: string, data: any) => void;
  lastEvent?: ChessGameEvent | null;
  /** Публичное состояние партии (game:public): доска, часы, история. */
  pub?: ChessPublicView | null;
  /** реакции (эмодзи) — кнопка в шапке; без onEmote кнопки нет */
  onEmote?: (e: string) => void;
  emojis?: string[];
}

// ─── Утилиты ─────────────────────────────────────────────────────────────────

const FILES = 'abcdefgh';
const sqName = (sq: number) => FILES[sq & 7] + (Math.floor(sq / 8) + 1);
const fileOf = (sq: number) => sq & 7;
const rankOf = (sq: number) => sq >> 3;
/** Буквы в верхнем регистре — белые фигуры, в нижнем — чёрные. */
const isWhitePiece = (p: string | null | undefined): boolean => !!p && p >= 'A' && p <= 'Z';

const GLYPH: Record<string, string> = {
  K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘', P: '♙',
  k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟',
};
const PROMO_ORDER: ChessPromo[] = ['q', 'r', 'b', 'n'];
const PROMO_LABEL: Record<string, string> = { q: 'Ферзь', r: 'Ладья', b: 'Слон', n: 'Конь' };

const PIECE_NAMES: Record<string, [string, string]> = {
  K: ['белый король', 'чёрный король'], Q: ['белый ферзь', 'чёрный ферзь'],
  R: ['белая ладья', 'чёрная ладья'], B: ['белый слон', 'чёрный слон'],
  N: ['белый конь', 'чёрный конь'], P: ['белая пешка', 'чёрная пешка'],
};

/** Название фигуры для озвучки экраном («e2: белая пешка»). */
function pieceLabel(p: string): string {
  const pair = PIECE_NAMES[p.toUpperCase()] || [p, p];
  return pair[isWhitePiece(p) ? 0 : 1];
}

/**
 * Индекс доски ↔ индекс отображения. Обратна сама себе.
 * Без поворота левый верхний угол — a8 (белые снизу); при flipped — h1 (чёрные снизу):
 * меняется только порядок файлов, горизонтали остаются на местах (1-я сверху).
 */
function flipIndex(i: number, flipped: boolean): number {
  return flipped ? (i >> 3) * 8 + (7 - (i & 7)) : (7 - (i >> 3)) * 8 + (i & 7);
}

/** «10+5», «3+2» или «Без часов». */
export function formatTimeControl(tc?: { baseMinutes?: number; incrementSeconds?: number } | null): string {
  if (!tc || typeof tc.baseMinutes !== 'number' || tc.baseMinutes <= 0) return 'Без часов';
  return `${tc.baseMinutes}+${tc.incrementSeconds ?? 0}`;
}

export function chessVariantLabel(variant?: string | null): string {
  return variant === '960' ? 'Chess960' : 'Классические';
}

/** mm:ss; последние 20 секунд — с десятыми (0:12.4). */
export function formatChessClock(ms: number | null | undefined): string {
  if (ms == null || !isFinite(ms)) return '—';
  const total = Math.max(0, ms);
  if (total < 20000) {
    const s = Math.floor(total / 1000);
    const tenths = Math.floor((total % 1000) / 100);
    return `0:${String(s).padStart(2, '0')}.${tenths}`;
  }
  const totalSec = Math.ceil(total / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

// ─── Звуки (Web Audio, синтезируются на месте) ────────────────────────────────

let audioCtx: AudioContext | null = null;
let audioUnlocked = false;

function getAudioCtx(): AudioContext | null {
  try {
    if (!audioCtx) {
      const AC: typeof AudioContext | undefined = window.AudioContext || (window as any).webkitAudioContext;
      if (!AC) return null;
      audioCtx = new AC();
    }
    if (audioCtx.state === 'suspended' && audioUnlocked) audioCtx.resume().catch(() => {});
    return audioCtx.state === 'running' ? audioCtx : null;
  } catch {
    return null;
  }
}

interface ToneOpts { f: number; f2?: number; t?: number; d: number; g: number; type?: OscillatorType }

function tone(ctx: AudioContext, o: ToneOpts) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const t0 = ctx.currentTime + (o.t ?? 0);
  osc.type = o.type || 'sine';
  osc.frequency.setValueAtTime(o.f, t0);
  if (o.f2) osc.frequency.exponentialRampToValueAtTime(o.f2, t0 + o.d);
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(o.g, t0 + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + o.d);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + o.d + 0.03);
}

type ChessSound = 'move' | 'capture' | 'check' | 'end' | 'notify' | 'error';

const SOUND_RECIPES: Record<ChessSound, ToneOpts[]> = {
  // мягкий «деревянный» стук
  move: [
    { f: 1150, f2: 680, d: 0.045, g: 0.10, type: 'triangle' },
    { f: 250, f2: 170, d: 0.09, g: 0.22 },
  ],
  // глухой удар пониже
  capture: [
    { f: 900, f2: 380, d: 0.04, g: 0.09, type: 'square' },
    { f: 175, f2: 62, d: 0.17, g: 0.42 },
  ],
  // тревожный двойной сигнал
  check: [
    { f: 880, d: 0.09, g: 0.16, type: 'triangle' },
    { f: 1046, d: 0.11, g: 0.16, type: 'triangle', t: 0.13 },
  ],
  // финальный аккорд
  end: [
    { f: 523.25, d: 0.7, g: 0.15 },
    { f: 659.25, d: 0.7, g: 0.13, t: 0.11 },
    { f: 783.99, d: 0.85, g: 0.13, t: 0.22 },
  ],
  // предложение ничьей
  notify: [
    { f: 659, d: 0.1, g: 0.12, type: 'triangle' },
    { f: 880, d: 0.14, g: 0.12, type: 'triangle', t: 0.11 },
  ],
  error: [{ f: 220, d: 0.13, g: 0.12, type: 'square' }],
};

function playSound(name: ChessSound) {
  const ctx = getAudioCtx();
  if (!ctx) return;
  try {
    for (const recipe of SOUND_RECIPES[name]) tone(ctx, recipe);
  } catch { /* звук не должен ломать игру */ }
}

/** Разрешить звук: вызывается из обработчика касания (браузеры требуют жест пользователя). */
export function unlockChessAudio() {
  audioUnlocked = true;
  getAudioCtx();
}

const soundedEvents = new WeakSet<object>();

/**
 * Звук для события партии. Один и тот же объект события звучит один раз:
 * App проигрывает финальный аккорд прямо в обработчике сокета (экран шахмат
 * тут же сменяется экраном итогов и не успевает отреагировать сам),
 * ChessPhone — для остальных событий.
 */
export function chessSoundForEvent(ev: ChessGameEvent | null | undefined) {
  if (!ev || typeof ev !== 'object') return;
  if (soundedEvents.has(ev)) return;
  soundedEvents.add(ev);
  const d = ev.data || {};
  switch (ev.type) {
    case 'move': playSound(d.captured ? 'capture' : 'move'); break;
    case 'check': playSound('check'); break;
    case 'draw_offered': playSound('notify'); break;
    case 'error': playSound('error'); break;
    case 'resign': case 'timeout': case 'draw': case 'finished': playSound('end'); break;
    default: break;
  }
}

// ─── Часы по времени сервера (тик 200 мс) ─────────────────────────────────────

interface ClockPair { w: number | null; b: number | null }

function useChessClocks(pub: ChessPublicView | null): ClockPair {
  const [, setTick] = useState(0);
  const syncRef = useRef<{ serverNow: number; perf: number } | null>(null);

  useEffect(() => {
    const t = window.setInterval(() => setTick(v => v + 1), 200);
    return () => window.clearInterval(t);
  }, []);

  // Каждый новый снимок (новое serverNow) пересинхронизирует часы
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
  const elapsed = (color: ChessColor) =>
    playing && pub?.turn === color && startedAt != null ? Math.max(0, nowServer - startedAt) : 0;
  return { w: Math.max(0, clocks.w - elapsed('w')), b: Math.max(0, clocks.b - elapsed('b')) };
}

// ─── Оформление ───────────────────────────────────────────────────────────────

// Цвета доски — из темы игрока (--ch-light / --ch-dark задают buildTheme в App.tsx);
// стандартная раскраска —fallback для телефонов без темы
const LIGHT_SQUARE = 'var(--ch-light, #f0d9b5)';
const DARK_SQUARE = 'var(--ch-dark, #b58863)';
const ACCENT = 'var(--accent, #22d3ee)';
const PIECE_FONT = "'Segoe UI Symbol', 'Noto Sans Symbols 2', 'DejaVu Sans', 'FreeSerif', 'Apple Symbols', sans-serif";

const CHESS_CSS = `
.ch-board { display: grid; grid-template-columns: repeat(8, minmax(0, 1fr)); grid-template-rows: repeat(8, minmax(0, 1fr));
  aspect-ratio: 1 / 1; width: 100%; user-select: none; -webkit-user-select: none; }
.ch-square { appearance: none; -webkit-appearance: none; position: relative; display: block; margin: 0; padding: 0; border: none;
  outline: none; font-family: inherit; touch-action: manipulation; -webkit-tap-highlight-color: transparent; }
.ch-square:focus-visible { outline: 3px solid #22d3ee; outline-offset: -3px; z-index: 3; }
.ch-piece { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; line-height: 1;
  font-family: ${PIECE_FONT}; pointer-events: none; will-change: transform; }
/* Размер фигуры = 0,8 клетки: доска занимает всю ширину экрана минус поля */
@media (max-width: 559px) { .ch-piece { font-size: calc((100vw - 20px) / 10); } }
@media (min-width: 560px) { .ch-piece { font-size: 50px; } }
/* Фигурные глифы Юникода рисуются цветом текста — поэтому цвет задаём явно.
   Контур — восьмислойная тень (как на ТВ), а не text-stroke: stroke обводит линии
   контурных глифов белых фигур с двух сторон и визуально «заливает» их. */
.ch-piece-w { color: #f8f2e3; text-shadow: -1px 0 0 #2b1d0e, 1px 0 0 #2b1d0e, 0 -1px 0 #2b1d0e, 0 1px 0 #2b1d0e,
  -1px -1px 0 #2b1d0e, 1px -1px 0 #2b1d0e, -1px 1px 0 #2b1d0e, 1px 1px 0 #2b1d0e, 0 2px 3px rgba(0,0,0,0.4); }
.ch-piece-b { color: #231910; text-shadow: -1px 0 0 rgba(255,236,205,0.8), 1px 0 0 rgba(255,236,205,0.8),
  0 -1px 0 rgba(255,236,205,0.8), 0 1px 0 rgba(255,236,205,0.8), -1px -1px 0 rgba(255,236,205,0.8),
  1px -1px 0 rgba(255,236,205,0.8), -1px 1px 0 rgba(255,236,205,0.8), 1px 1px 0 rgba(255,236,205,0.8), 0 2px 3px rgba(0,0,0,0.4); }
.ch-slide { animation: ch-slide 180ms ease-out both; }
@keyframes ch-slide { from { transform: translate(var(--dx), var(--dy)); } to { transform: translate(0, 0); } }
@keyframes ch-pop { from { transform: scale(0.7); opacity: 0; } 70% { transform: scale(1.08); opacity: 1; } to { transform: scale(1); opacity: 1; } }
@keyframes ch-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.4; } }
@keyframes ch-check { 0%, 100% { box-shadow: inset 0 0 0 3px #ef4444, 0 0 10px rgba(239,68,68,0.7); }
  50% { box-shadow: inset 0 0 0 3px #ef4444, 0 0 26px rgba(239,68,68,1); } }
@keyframes ch-shimmer { 0%, 100% { opacity: 0.25; } 50% { opacity: 0.55; } }
`;

function btnStyle(kind: 'primary' | 'ghost' | 'danger'): CSSProperties {
  const base: CSSProperties = {
    minHeight: 40, padding: '8px 12px', borderRadius: 12, fontSize: 13, fontWeight: 700, cursor: 'pointer',
    lineHeight: 1.2, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6,
  };
  if (kind === 'primary') {
    return { ...base, background: 'linear-gradient(90deg, var(--accent, #22d3ee), var(--gradient, #8b5cf6))', color: '#fff', border: 'none', boxShadow: '0 6px 20px rgba(34,211,238,0.3)' };
  }
  if (kind === 'danger') {
    return { ...base, background: 'rgba(127,29,29,0.35)', color: '#fca5a5', border: '1px solid rgba(248,113,113,0.5)' };
  }
  return { ...base, background: 'var(--card-bg, #12172e)', color: 'var(--text, #e8ecf5)', border: '1px solid var(--card-border, #242b52)' };
}

function Badge({ children, color = '#c4b5fd', bg = 'rgba(139,92,246,0.16)', border = 'rgba(139,92,246,0.55)' }: {
  children: ReactNode; color?: string; bg?: string; border?: string;
}) {
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 13, fontWeight: 800, padding: '3px 9px', borderRadius: 999,
      background: bg, border: `1px solid ${border}`, color, whiteSpace: 'nowrap', lineHeight: 1.3,
    }}>{children}</span>
  );
}

function ColorChip({ color }: { color: ChessColor }) {
  return (
    <span aria-hidden style={{
      width: 12, height: 12, borderRadius: 3, flexShrink: 0, display: 'inline-block',
      background: color === 'w' ? '#f3e9d2' : '#1f2937',
      border: `1px solid ${color === 'w' ? '#9c8358' : '#000'}`,
      boxShadow: '0 0 0 1px rgba(255,255,255,0.2)',
    }} />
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

// ─── Экран партии ─────────────────────────────────────────────────────────────

export function ChessPhone(props: ChessPhoneProps) {
  const { room, priv, myUserId, onAction, lastEvent } = props;
  const pub: ChessPublicView | null = props.pub ?? null;
  const rawBoard = pub?.board;
  const board: (string | null)[] | null = Array.isArray(rawBoard) && rawBoard.length === 64 ? rawBoard : null;
  const myColor: ChessColor | null = priv?.color === 'w' || priv?.color === 'b' ? priv.color : null;
  const finished = pub?.status === 'finished';
  const history: ChessHistoryItem[] = Array.isArray(pub?.history) ? pub.history : [];
  const lm = pub?.lastMove;
  const lmKey = lm && typeof lm.from === 'number' && typeof lm.to === 'number' ? `${lm.from}:${lm.to}` : '';
  const boardKey = `${history.length}|${pub?.moveNumber ?? ''}|${lmKey}`;

  // Ориентация: мой цвет внизу; «Повернуть» — принудительно (сбрасывается при смене цвета)
  const [flipOverride, setFlipOverride] = useState<boolean | null>(null);
  useEffect(() => { setFlipOverride(null); }, [myColor]);
  const flipped = flipOverride ?? myColor === 'b';

  const [selected, setSelected] = useState<number | null>(null);
  const [promotion, setPromotion] = useState<{ from: number; to: number; promotions: ChessPromo[] } | null>(null);
  const [checkSeq, setCheckSeq] = useState<number | null>(null);

  // Новый снимок доски или смена хода снимает выделение
  useEffect(() => { setSelected(null); }, [boardKey, priv?.isMyTurn, pub?.turn]);

  const canInput = !!priv && !!myColor && priv.isMyTurn === true && !finished && !promotion;

  // Легальные ходы из priv: карта «from:to» → ход и цели для выбранной фигуры
  const legalMoves = Array.isArray(priv?.legalMoves) ? priv.legalMoves : [];
  const legalByKey = useMemo(() => {
    const m = new Map<string, { from: number; to: number; promotions?: ChessPromo[]; capture?: boolean }>();
    for (const mv of legalMoves) {
      if (mv && typeof mv.from === 'number' && typeof mv.to === 'number') m.set(`${mv.from}:${mv.to}`, mv);
    }
    return m;
  }, [legalMoves]);
  const targets = useMemo(() => {
    const m = new Map<number, { promotions?: ChessPromo[]; capture?: boolean }>();
    if (selected != null) for (const mv of legalMoves) if (mv && mv.from === selected) m.set(mv.to, mv);
    return m;
  }, [legalMoves, selected]);

  // Анимация только что сходившей фигуры (скольжение ≈180 мс): смещение считается
  // в процентах от клетки, поэтому без замеров и без дёрганья раскладки.
  const animRef = useRef<{ key: string; from: Record<number, number> }>({ key: boardKey, from: {} });
  if (animRef.current.key !== boardKey) {
    const from: Record<number, number> = {};
    if (board && lm && lmKey) {
      from[lm.to] = lm.from;
      const moved = board[lm.to];
      // Рокировка: вместе с королём переезжает и ладья
      if ((moved === 'K' || moved === 'k') && Math.abs(fileOf(lm.from) - fileOf(lm.to)) === 2) {
        const rank = rankOf(lm.from);
        const kingside = fileOf(lm.to) > fileOf(lm.from);
        const rookFrom = rank * 8 + (kingside ? 7 : 0);
        const rookTo = rank * 8 + (kingside ? 5 : 3);
        if (board[rookTo] === (moved === 'K' ? 'R' : 'r')) from[rookTo] = rookFrom;
      }
    }
    animRef.current = { key: boardKey, from };
  }
  const animFrom = animRef.current.from;

  // ─── События: звуки, «Шах!», ошибки ───
  const lastEventRef = useRef<ChessGameEvent | null | undefined>(lastEvent);
  const lastToastRef = useRef<{ msg: string; at: number } | null>(null);
  const showError = (msg: string) => {
    const now = Date.now();
    const last = lastToastRef.current;
    // Одно и то же сообщение приходит и событием, и в priv.lastError, и в ответе на действие
    if (last && last.msg === msg && now - last.at < 1500) return;
    lastToastRef.current = { msg, at: now };
    toast(msg, 'error');
  };
  useEffect(() => {
    if (!lastEvent || lastEvent === lastEventRef.current) return;
    lastEventRef.current = lastEvent;
    chessSoundForEvent(lastEvent);
    const d = lastEvent.data || {};
    if (lastEvent.type === 'error') showError(String(d?.message || 'Недопустимое действие'));
    else if (lastEvent.type === 'check' || (lastEvent.type === 'move' && d?.check)) setCheckSeq(lastEvent._seq ?? Date.now());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastEvent]);
  useEffect(() => {
    if (checkSeq == null) return;
    const t = window.setTimeout(() => setCheckSeq(null), 1100);
    return () => window.clearTimeout(t);
  }, [checkSeq]);

  // Ошибка из priv.lastError — показывается один раз (ключ — at)
  const lastErrorAtRef = useRef<number | null>(null);
  const lastErrorAt = priv?.lastError?.at;
  const lastErrorMsg = priv?.lastError?.message;
  useEffect(() => {
    if (!lastErrorMsg || typeof lastErrorAt !== 'number') return;
    if (lastErrorAtRef.current === lastErrorAt) return;
    lastErrorAtRef.current = lastErrorAt;
    showError(lastErrorMsg);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastErrorAt, lastErrorMsg]);

  const clocks = useChessClocks(pub);

  // История ходов парами. Хук обязан стоять ДО раннего return (скелетон): иначе при приходе
  // состояния партия рендерит «больше хуков, чем раньше», и экран телефона падает.
  const pairs = useMemo(() => {
    const out: Array<{ num: number; w?: ChessHistoryItem; b?: ChessHistoryItem }> = [];
    for (let i = 0; i < history.length; i += 2) out.push({ num: i / 2 + 1, w: history[i], b: history[i + 1] });
    return out;
  }, [history]);

  const listRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [history.length]);

  // Состояние ещё не получено — скелетон
  if (!priv || !board) return <ChessSkeleton />;

  // ─── Игроки ───
  const roomPlayers: any[] = Array.isArray(room?.players) ? room.players : [];
  const playerOf = (color: ChessColor) => {
    const info = color === 'w' ? pub?.white : pub?.black;
    const fromList = (pub?.players || []).find(p => p?.color === color);
    const userId: number | null = info?.userId ?? fromList?.userId ?? null;
    const rp = roomPlayers.find(p => p?.userId && p.userId === userId);
    const nickname = info?.nickname || fromList?.nickname || rp?.nickname || (color === 'w' ? 'Белые' : 'Чёрные');
    return {
      userId,
      nickname,
      avatarUrl: rp?.avatarUrl ? resolveAssetUrl(rp.avatarUrl) : null,
      avatarEmoji: rp?.avatarEmoji ?? null,
    };
  };
  const white = playerOf('w');
  const black = playerOf('b');
  const oppColor: ChessColor = myColor === 'b' ? 'w' : 'b';
  const captured = { w: Array.isArray(pub?.captured?.w) ? pub.captured.w : [], b: Array.isArray(pub?.captured?.b) ? pub.captured.b : [] };
  const material = { w: pub?.material?.w ?? 0, b: pub?.material?.b ?? 0 };
  const diffW = material.w - material.b;
  const meColor: ChessColor = myColor || 'w';

  // ─── Строка статуса ───
  const result = pub?.result;
  const opponentOffers = !finished && !!myColor &&
    (priv?.drawOfferFromOpponent === true || (!!pub?.drawOffer && pub.drawOffer.byColor !== myColor));
  const myOffer = !finished && !!myColor && pub?.drawOffer?.byColor === myColor;
  let statusText: string;
  let statusColor = ACCENT;
  if (finished) {
    if (result?.winner === 'draw') { statusText = `Ничья — ${result.reasonText || 'по соглашению сторон'}`; statusColor = '#fbbf24'; }
    else if (!myColor) { statusText = `Партия окончена${result?.reasonText ? ` · ${result.reasonText}` : ''}`; statusColor = '#cbd5e1'; }
    else if (result && result.winner === myColor) { statusText = 'Победа!'; statusColor = '#4ade80'; }
    else if (result) { statusText = `Поражение${result.reasonText ? ` · ${result.reasonText}` : ''}`; statusColor = '#f87171'; }
    else { statusText = 'Партия окончена'; statusColor = '#cbd5e1'; }
  } else if (pub?.check) {
    statusText = myColor
      ? (priv?.isMyTurn ? 'Шах! Ваш ход — король под ударом' : 'Шах! Ход соперника')
      : `Шах! Ход ${pub?.turn === 'w' ? 'белых' : 'чёрных'}`;
    statusColor = '#f87171';
  } else if (!myColor) {
    statusText = `Ход ${pub?.turn === 'w' ? 'белых' : 'чёрных'}`;
    statusColor = '#a9b2cc';
  } else if (priv?.isMyTurn) {
    statusText = 'Ваш ход';
  } else {
    statusText = 'Ход соперника';
    statusColor = '#a9b2cc';
  }

  const canAct = !!myColor && !finished;
  const showOffer = canAct && priv?.canOfferDraw === true && !pub?.drawOffer;
  const checkSquare = pub?.check && typeof pub?.checkSquare === 'number' ? pub.checkSquare : null;

  const tapSquare = (sq: number) => {
    if (promotion) return;
    if (selected != null) {
      const mv = legalByKey.get(`${selected}:${sq}`);
      if (mv) {
        if (Array.isArray(mv.promotions) && mv.promotions.length > 0) {
          setPromotion({ from: selected, to: sq, promotions: mv.promotions });
        } else {
          setSelected(null);
          onAction('move', { from: selected, to: sq });
        }
        return;
      }
    }
    const piece = board[sq];
    const own = !!piece && !!myColor && (myColor === 'w' ? isWhitePiece(piece) : !isWhitePiece(piece));
    if (canInput && own) { setSelected(sq === selected ? null : sq); return; }
    setSelected(null);
  };

  const doResign = async () => {
    if (await confirmDialog('Сдаться? Партия будет засчитана сопернику.', 'Сдаться')) onAction('resign', {});
  };

  const lastIdx = history.length - 1;

  return (
    <div style={{ padding: '10px 8px calc(16px + env(safe-area-inset-bottom, 0px))', minHeight: '100vh', display: 'flex', flexDirection: 'column', gap: 8 }}
      onPointerDownCapture={unlockChessAudio}>
      <style>{CHESS_CSS}</style>

      {/* Шапка: название, значки, поворот доски */}
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
          <span style={{ fontFamily: 'var(--font-display)', fontSize: 20, fontWeight: 700, lineHeight: 1.1 }}>Шахматы</span>
          {pub?.variant === '960' && <Badge>Chess960</Badge>}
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
        {props.onEmote && <ReactionButton onEmote={props.onEmote} emojis={props.emojis} />}
        <button type="button" onClick={() => setFlipOverride(!flipped)} style={{ ...btnStyle('ghost'), flexShrink: 0, padding: '8px 10px' }}
          aria-label="Повернуть доску" aria-pressed={flipped}>
          <span aria-hidden style={{ fontSize: 16 }}>↻</span> Повернуть
        </button>
      </div>

      {/* Соперник */}
      <PlayerBar color={oppColor} player={oppColor === 'w' ? white : black} captured={captured[oppColor]}
        diff={oppColor === 'w' ? diffW : -diffW} clock={clocks[oppColor]} active={!finished && pub?.turn === oppColor} />

      {/* Доска */}
      <div style={{ position: 'relative', borderRadius: 12, overflow: 'hidden', border: '2px solid #3a2a1c', boxShadow: '0 10px 30px rgba(0,0,0,0.45), 0 0 0 1px rgba(255,255,255,0.06)' }}>
        <div className="ch-board" role="group" aria-label="Шахматная доска">
          {Array.from({ length: 64 }, (_, di) => {
            const sq = flipIndex(di, flipped);
            const piece = board[sq];
            const light = (fileOf(sq) + rankOf(sq)) % 2 === 1;
            const isLast = !!lmKey && (sq === lm!.from || sq === lm!.to);
            const isSelected = sq === selected;
            const target = targets.get(sq);
            const isCheck = checkSquare === sq;
            const origin = animFrom[sq];
            const dFrom = origin != null ? flipIndex(origin, flipped) : null;
            const fileLabel = di >= 56 ? FILES[flipped ? 7 - (di & 7) : di & 7] : null;
            const rankLabel = (di & 7) === 0 ? String(flipped ? (di >> 3) + 1 : 8 - (di >> 3)) : null;
            // Подписи координат подбираются под цвета темы: на светлой клетке — тёмный тон, на тёмной — светлый
            const coordColor = light ? 'color-mix(in srgb, var(--ch-dark, #b58863) 70%, black)' : 'color-mix(in srgb, var(--ch-light, #f0d9b5) 85%, white)';
            const coordShadow = light ? '0 0 3px var(--ch-light, #f0d9b5), 0 0 2px var(--ch-light, #f0d9b5)' : '0 0 3px var(--ch-dark, #b58863), 0 0 2px var(--ch-dark, #b58863)';
            const label = `${sqName(sq)}: ${piece ? pieceLabel(piece) : 'пусто'}${isLast ? ', последний ход' : ''}${isSelected ? ', выбрано' : ''}${target ? ', можно походить' : ''}`;
            return (
              <button key={di} type="button" className="ch-square" onClick={() => tapSquare(sq)} aria-label={label}
                style={{ background: light ? LIGHT_SQUARE : DARK_SQUARE }}>
                {isLast && <span aria-hidden style={{ position: 'absolute', inset: 0, background: 'rgba(255, 213, 79, 0.38)' }} />}
                {isSelected && <span aria-hidden style={{ position: 'absolute', inset: 0, background: 'rgba(255, 213, 79, 0.62)' }} />}
                {isCheck && <span aria-hidden style={{ position: 'absolute', inset: 0, animation: 'ch-check 1s ease-in-out infinite' }} />}
                {piece && (
                  <span
                    key={origin != null ? 'anim' : 'still'}
                    className={`ch-piece ch-piece-${isWhitePiece(piece) ? 'w' : 'b'}${origin != null ? ' ch-slide' : ''}`}
                    style={origin != null && dFrom != null ? ({
                      ['--dx' as any]: `${((dFrom & 7) - (di & 7)) * 100}%`,
                      ['--dy' as any]: `${((dFrom >> 3) - (di >> 3)) * 100}%`,
                    } as CSSProperties) : undefined}>
                    {GLYPH[piece] || ''}
                  </span>
                )}
                {target && !piece && (
                  <span aria-hidden style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <span style={{ width: '30%', height: '30%', borderRadius: '50%', background: 'rgba(15,23,42,0.42)' }} />
                  </span>
                )}
                {target && !!piece && (
                  <span aria-hidden style={{ position: 'absolute', inset: 3, borderRadius: '50%', boxShadow: 'inset 0 0 0 4px rgba(220,38,38,0.8)' }} />
                )}
                {rankLabel && <span aria-hidden style={{ position: 'absolute', top: 1, left: 3, fontSize: 13, fontWeight: 800, lineHeight: 1.1, color: coordColor, textShadow: coordShadow }}>{rankLabel}</span>}
                {fileLabel && <span aria-hidden style={{ position: 'absolute', bottom: 1, right: 3, fontSize: 13, fontWeight: 800, lineHeight: 1.1, color: coordColor, textShadow: coordShadow }}>{fileLabel}</span>}
              </button>
            );
          })}
        </div>
        {/* «Шах!» на миг поверх доски */}
        {checkSeq != null && (
          <div aria-live="assertive" style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
            <div style={{ fontFamily: 'var(--font-display)', fontSize: 54, fontWeight: 700, color: '#ef4444', textShadow: '0 2px 0 #fff, 0 0 24px rgba(0,0,0,0.6), 0 0 6px #fff', animation: 'ch-pop 180ms ease-out both' }}>
              Шах!
            </div>
          </div>
        )}
      </div>

      {/* Я */}
      <PlayerBar color={meColor} player={meColor === 'w' ? white : black} captured={captured[meColor]}
        diff={meColor === 'w' ? diffW : -diffW} clock={clocks[meColor]} active={!finished && !!myColor && pub?.turn === myColor} isMe={!!myColor} />

      {/* Статус и действия */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div aria-live="polite" style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 36, padding: '6px 12px', borderRadius: 12, background: 'var(--card-bg, #12172e)', border: `1px solid ${statusColor}55`, fontSize: 14, fontWeight: 700, color: statusColor }}>
          <span aria-hidden style={{ width: 8, height: 8, borderRadius: '50%', background: statusColor, boxShadow: `0 0 8px ${statusColor}`, flexShrink: 0, animation: !finished && (priv?.isMyTurn || pub?.check) ? 'ch-pulse 1.2s ease-in-out infinite' : undefined }} />
          <span style={{ flex: 1, minWidth: 0 }}>{statusText}</span>
          {myOffer && <span style={{ fontSize: 13, fontWeight: 600, opacity: 0.8, whiteSpace: 'nowrap' }}>ждём ответа</span>}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {showOffer && (
            <button type="button" onClick={() => onAction('offer_draw', {})} style={{ ...btnStyle('ghost'), flex: '1 1 auto' }}>½ Предложить ничью</button>
          )}
          {canAct && priv?.canClaimThreefold === true && (
            <button type="button" onClick={() => onAction('claim_draw', { type: 'threefold' })} style={{ ...btnStyle('ghost'), flex: '1 1 auto', flexDirection: 'column', gap: 2 }}>
              <span>Заявить ничью</span>
              <span style={{ fontSize: 13, fontWeight: 500, opacity: 0.75 }}>троекратное повторение</span>
            </button>
          )}
          {canAct && priv?.canClaimFifty === true && (
            <button type="button" onClick={() => onAction('claim_draw', { type: 'fifty' })} style={{ ...btnStyle('ghost'), flex: '1 1 auto', flexDirection: 'column', gap: 2 }}>
              <span>Заявить ничью</span>
              <span style={{ fontSize: 13, fontWeight: 500, opacity: 0.75 }}>правило 50 ходов</span>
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
          ХОДЫ · {history.length}
        </div>
        {history.length === 0 ? (
          <div style={{ fontSize: 13, opacity: 0.55, padding: '6px 0 10px' }}>Пока нет ходов — первый ход за белыми</div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: '34px 1fr 1fr' }}>
            {pairs.map(pair => {
              const iw = 2 * (pair.num - 1);
              const ib = iw + 1;
              const cell = (idx: number): CSSProperties => ({
                fontSize: 13.5, padding: '3px 8px', borderRadius: 6,
                fontWeight: lastIdx === idx ? 800 : 400,
                background: lastIdx === idx ? 'rgba(34,211,238,0.18)' : 'transparent',
                color: lastIdx === idx ? ACCENT : 'inherit',
                whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
              });
              return (
                <div key={pair.num} style={{ display: 'contents' }}>
                  <span style={{ fontSize: 13, opacity: 0.55, padding: '3px 0', fontVariantNumeric: 'tabular-nums' }}>{pair.num}.</span>
                  <span style={cell(iw)}>{pair.w?.san}</span>
                  <span style={cell(ib)}>{pair.b?.san}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Превращение пешки */}
      {promotion && (
        <Sheet title="Превращение пешки" subtitle="Выбери, в какую фигуру превратится пешка" onClose={() => { setPromotion(null); setSelected(null); }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
            {(promotion.promotions.length ? promotion.promotions : PROMO_ORDER).map(p => (
              <button key={p} type="button" onClick={() => { const { from, to } = promotion; setPromotion(null); setSelected(null); onAction('move', { from, to, promotion: p }); }}
                style={{ minHeight: 76, borderRadius: 14, background: 'var(--card-bg, #12172e)', border: '1px solid var(--card-border, #1f2544)', color: 'var(--text)', cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2, fontSize: 13, fontWeight: 700 }}>
                <span aria-hidden style={{ fontFamily: PIECE_FONT, fontSize: 38, lineHeight: 1 }}>{GLYPH[myColor === 'b' ? p : p.toUpperCase()]}</span>
                {PROMO_LABEL[p]}
              </button>
            ))}
          </div>
        </Sheet>
      )}

      {/* Соперник предлагает ничью */}
      {opponentOffers && (
        <Modal title="Соперник предлагает ничью" text="Согласиться — партия закончится вничью. Отказ — игра продолжится.">
          <div style={{ display: 'flex', gap: 10 }}>
            <button type="button" onClick={() => onAction('decline_draw', {})} style={{ ...btnStyle('ghost'), flex: 1 }}>Отказаться</button>
            <button type="button" onClick={() => onAction('accept_draw', {})} style={{ ...btnStyle('primary'), flex: 1 }}>Согласиться</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ─── Плашка игрока: аватар, цвет, взятые фигуры, часы ─────────────────────────

function PlayerBar({ color, player, captured, diff, clock, active, isMe }: {
  color: ChessColor;
  player: { userId: number | null; nickname: string; avatarUrl: string | null; avatarEmoji: string | null };
  captured: string[];
  diff: number;
  clock: number | null;
  active: boolean;
  isMe?: boolean;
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
          <ColorChip color={color} />
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{player.nickname}</span>
          {isMe && <span style={{ fontSize: 13, fontWeight: 600, opacity: 0.6, flexShrink: 0 }}>(вы)</span>}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', minHeight: 18, fontSize: 14, letterSpacing: 1, whiteSpace: 'nowrap', overflow: 'hidden' }}>
          {captured.map((p, i) => (
            <span key={i} aria-hidden className={`ch-piece ch-piece-${isWhitePiece(p) ? 'w' : 'b'}`}
              style={{ position: 'static', inset: 'auto', fontSize: 17 }}>{GLYPH[p] || ''}</span>
          ))}
          {diff > 0 && <span style={{ fontSize: 13, fontWeight: 800, color: '#4ade80', marginLeft: 4 }}>+{diff}</span>}
        </div>
      </div>
      <div style={{ flexShrink: 0, minWidth: 92, padding: '6px 10px', borderRadius: 12, background: 'rgba(0,0,0,0.45)', fontVariantNumeric: 'tabular-nums', textAlign: 'center',
        border: `1px solid ${flagged ? '#ef4444' : low ? '#f87171' : active ? 'rgba(34,211,238,0.6)' : 'var(--card-border, #1f2544)'}`,
        color: low || flagged ? '#f87171' : active ? '#fff' : '#a9b2cc', fontWeight: 800, fontSize: 20, lineHeight: 1.1,
        animation: low ? 'ch-pulse 0.9s ease-in-out infinite' : undefined }}>
        {clock == null ? <span style={{ fontSize: 14, fontWeight: 700 }}>Без часов</span> : formatChessClock(clock)}
      </div>
    </div>
  );
}

// ─── Модальные окна ───────────────────────────────────────────────────────────

function Sheet({ title, subtitle, onClose, children }: { title: string; subtitle?: string; onClose: () => void; children: ReactNode }) {
  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 10001, background: 'rgba(2,6,23,0.7)', backdropFilter: 'blur(3px)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}
      role="dialog" aria-modal="true" aria-label={title}>
      <div onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 440, padding: '18px 16px calc(18px + env(safe-area-inset-bottom, 0px))', background: 'linear-gradient(180deg, #141a2e, #0f1425)', color: '#e8e6e1', border: '1px solid rgba(255,255,255,0.1)', borderBottom: 'none', borderRadius: '24px 24px 0 0', boxShadow: '0 -20px 60px rgba(0,0,0,0.6)', animation: 'ch-pop 180ms ease-out both' }}>
        <div style={{ width: 44, height: 4, borderRadius: 2, background: 'rgba(255,255,255,0.18)', margin: '0 auto 14px' }} />
        <div style={{ fontSize: 17, fontWeight: 700, marginBottom: 4 }}>{title}</div>
        {subtitle && <div style={{ fontSize: 13, opacity: 0.7, marginBottom: 14 }}>{subtitle}</div>}
        {children}
      </div>
    </div>
  );
}

function Modal({ title, text, children }: { title: string; text?: string; children: ReactNode }) {
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 10001, background: 'rgba(2,6,23,0.72)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}
      role="dialog" aria-modal="true" aria-label={title}>
      <div style={{ width: '100%', maxWidth: 380, background: 'linear-gradient(180deg, #141a2e, #0f1425)', color: '#e8e6e1', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 20, padding: 20, boxShadow: '0 24px 60px rgba(0,0,0,0.6)', animation: 'ch-pop 180ms ease-out both' }}>
        <div style={{ fontFamily: 'var(--font-display)', fontSize: 19, fontWeight: 700, marginBottom: 8 }}>{title}</div>
        {text && <div style={{ fontSize: 14, opacity: 0.8, lineHeight: 1.5, marginBottom: 18 }}>{text}</div>}
        {children}
      </div>
    </div>
  );
}

/** Состояние партии ещё не получено. */
function ChessSkeleton() {
  return (
    <div style={{ padding: 16, minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 18 }}>
      <style>{CHESS_CSS}</style>
      <div aria-hidden style={{ width: '100%', maxWidth: 520, aspectRatio: '1 / 1', borderRadius: 12, opacity: 0.3, animation: 'ch-shimmer 1.6s ease-in-out infinite',
        background: 'repeating-conic-gradient(#f0d9b5 0% 25%, #b58863 0% 50%)', backgroundSize: '25% 25%' }} />
      <div role="status" style={{ fontSize: 15, fontWeight: 700, opacity: 0.8 }}>Подключение к партии…</div>
      <div style={{ fontSize: 13, opacity: 0.55 }}>Получаем доску и часы с сервера</div>
    </div>
  );
}

// ─── Карточка шахмат в лобби ──────────────────────────────────────────────────

/** Компактная карточка для экрана лобби: контроль времени, вариант, игроки и их цвета. */
export function ChessLobbyCard({ room }: { room: any }) {
  const s = room?.settings || {};
  const players: any[] = Array.isArray(room?.players) ? room.players : [];
  const fixedWhite = typeof s.whiteUserId === 'number';
  return (
    <div style={{ padding: 14, borderRadius: 'var(--radius, 14px)', border: '1px solid rgba(245,158,11,0.35)', background: 'linear-gradient(145deg, var(--card-bg, #12172e), rgba(245,158,11,0.10))', display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <span aria-hidden style={{ fontFamily: PIECE_FONT, fontSize: 30, lineHeight: 1 }}>♞</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 16, fontWeight: 800 }}>Шахматы</div>
          <div style={{ fontSize: 13, opacity: 0.65 }}>Партия один на один</div>
        </div>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        <Badge color="#fbbf24" bg="rgba(245,158,11,0.14)" border="rgba(245,158,11,0.5)">⏱ {formatTimeControl(s)}</Badge>
        <Badge>{chessVariantLabel(s.variant)}</Badge>
        {s.tiebreak && <Badge color="#f87171" bg="rgba(248,113,113,0.12)" border="rgba(248,113,113,0.45)">Армагеддон</Badge>}
      </div>
      <div>
        <div style={{ fontSize: 13, opacity: 0.6, marginBottom: 6 }}>Игроки ({players.length}/2)</div>
        {players.map((p: any) => (
          <div key={p?.userId} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0', fontSize: 14, fontWeight: 600 }}>
            <Avatar url={p?.avatarUrl ? resolveAssetUrl(p.avatarUrl) : null} emoji={p?.avatarEmoji ?? null} />
            <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p?.nickname}</span>
            {fixedWhite && <span style={{ fontSize: 13, fontWeight: 700, opacity: 0.85 }}>{p?.userId === s.whiteUserId ? '⬜ белые' : '⬛ чёрные'}</span>}
          </div>
        ))}
        {!fixedWhite && <div style={{ fontSize: 13, opacity: 0.75, marginTop: 6 }}>Белые / чёрные определятся при старте</div>}
      </div>
    </div>
  );
}
