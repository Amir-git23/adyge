import { useEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { speak } from './speech';
import { resolveAssetUrl } from './api';
import { CheckersDisc, CheckersIcon, type CheckersPiece } from './pieces';

// ============================================================
//  ТВ-ЭКРАН «Шахматы» / «Шашки» — витрина партии на большом общем экране.
//  Данные — контракт agent-ctx/3-chess-contract.md: §1 (публичное
//  состояние + события game:event) и §3 (обзор «tournament:boards»);
//  шашки присылают ту же форму (agent-ctx/5-checkers-contract.md) и
//  отличаются полем game === 'checkers': другие фигуры-кружки,
//  «Взятие обязательно» и баннеры «Дамка!» / «Взято N!».
//  Раскладка: шапка → панель чёрных → доска → панель белых,
//  справа — список ходов. Всё в vmin-масштабе (1920×1080 → 1280×720).
// ============================================================

type Color = 'w' | 'b';
type Tone = 'red' | 'gold' | 'blue';

/** Шашки: поле game публичного состояния надёжнее room.gameModuleId (после перезагрузки ТВ комната приходит раньше партии) */
const isCheckersGame = (game: any, room: any): boolean => game?.game === 'checkers' || (!game && room?.gameModuleId === 'checkers');

// vmin-масштаб: значения заданы для 1920×1080 (1vmin = 10.8px)
export const v = (px: number): string => `${(px / 10.8).toFixed(3)}vmin`;
/** Тот же масштаб в пикселях — для мест, где нужны числа (размер глифа) */
const vpx = (px: number): number => Math.round((px / 10.8) * Math.min(window.innerWidth || 1920, window.innerHeight || 1080) / 100);
export const FONT_DISPLAY = 'var(--tv-font-display)';
export const FONT_BODY = 'var(--tv-font-body)';

/** Монохромные фигуры Unicode: обе стороны рисуются залитым глифом, цвет задаём сами —
 *  так фигуры читаются с дивана на любом ТВ (контурные ♔♕♖ на тёмном фоне слишком тонкие). */
const GLYPH: Record<string, string> = {
  K: '♚', Q: '♛', R: '♜', B: '♝', N: '♞', P: '♟\uFE0E',
  k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟\uFE0E',
};
/** U+265F (пешка) есть в эмодзи-шрифтах — вариационный селектор FE0E требует текстовый вид */
const PIECE_FONT = '"Segoe UI Symbol", "Noto Sans Symbols 2", "Noto Sans Symbols2", "Apple Symbols", "DejaVu Sans", "FreeSerif", "Noto Sans Symbols", sans-serif';
const isWhitePiece = (p: string): boolean => p === p.toUpperCase();

// Тёплое дерево — светлая клёновая и тёмная ореховая клетки
const SQ_LIGHT = '#ebd3a3';
const SQ_DARK = '#a5703f';
const LAST_MOVE_TINT = 'rgba(255, 208, 64, 0.42)';
const CHECK_GLOW = 'radial-gradient(circle, rgba(255, 70, 70, 0.92) 0%, rgba(255, 70, 70, 0.42) 48%, rgba(255,70,70,0) 72%)';
const FILE_LABELS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

const CARD: CSSProperties = {
  background: 'var(--tv-card)',
  border: '1px solid var(--tv-border)',
  borderRadius: 20,
  boxShadow: '0 8px 24px rgba(0,0,0,0.28)',
};

const CSS = `
@keyframes chess-slide { from { transform: translate(var(--sx, 0%), var(--sy, 0%)); } to { transform: translate(0, 0); } }
@keyframes chess-ghost { from { opacity: 1; transform: scale(1); } to { opacity: 0; transform: scale(0.7); } }
@keyframes chess-glow { 0%, 100% { opacity: 0.55; } 50% { opacity: 1; } }
@keyframes chess-lowpulse { 0%, 100% { opacity: 1; text-shadow: 0 0 18px rgba(248,113,113,0.55); } 50% { opacity: 0.55; text-shadow: 0 0 4px rgba(248,113,113,0.2); } }
@keyframes chess-banner {
  0% { opacity: 0; transform: translateX(-50%) translateY(28px) scale(0.75); }
  18% { opacity: 1; transform: translateX(-50%) translateY(0) scale(1.06); }
  28% { transform: translateX(-50%) scale(1); }
  82% { opacity: 1; transform: translateX(-50%) translateY(0); }
  100% { opacity: 0; transform: translateX(-50%) translateY(-18px); }
}
@keyframes chess-fade-in { from { opacity: 0; } to { opacity: 1; } }
@keyframes chess-title-in { 0% { opacity: 0; transform: scale(0.65); } 60% { opacity: 1; transform: scale(1.05); } 100% { opacity: 1; transform: scale(1); } }
@keyframes chess-rise-in { from { opacity: 0; transform: translateY(22px); } to { opacity: 1; transform: translateY(0); } }
@keyframes chess-confetti {
  0% { transform: translate(0, 0) rotate(0deg); opacity: 0; }
  6% { opacity: 1; }
  100% { transform: translate(var(--tx, 0px), 112vh) rotate(var(--rot, 540deg)); opacity: 0.85; }
}
.chess-btn { opacity: 0.78; transition: opacity 0.2s ease, background 0.2s ease, border-color 0.2s ease; cursor: pointer; }
.chess-btn:hover, .chess-btn:focus-visible { opacity: 1; border-color: var(--tv-accent) !important; }
.chess-card { cursor: pointer; transition: transform 0.2s ease, border-color 0.2s ease, box-shadow 0.2s ease; animation: chess-rise-in 0.5s ease-out both; }
.chess-card:hover { transform: translateY(-3px); border-color: var(--tv-accent) !important; box-shadow: 0 14px 34px rgba(0,0,0,0.45) !important; }
`;

// ─── Утилиты ───────────────────────────────────────────────────────────────

/** Фигура: заливка + контур в 8 направлениях (text-shadow работает во всех браузерах) */
function pieceStyle(piece: string, size: number): CSSProperties {
  const white = isWhitePiece(piece);
  const px = Math.max(0.8, size * 0.03);
  const outline = white ? '#3b2414' : 'rgba(255, 236, 205, 0.8)';
  const sh: string[] = [];
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    sh.push(`${(dx * px).toFixed(2)}px ${(dy * px).toFixed(2)}px 0 ${outline}`);
  }
  sh.push(`0 ${(px * 2).toFixed(2)}px ${(px * 3).toFixed(2)}px rgba(0,0,0,0.45)`);
  return {
    fontFamily: PIECE_FONT, fontSize: size, lineHeight: 1, fontWeight: 400,
    color: white ? '#f8f2e3' : '#231910',
    textShadow: sh.join(', '),
    userSelect: 'none',
  };
}

/** mm:ss; ближе 20 с — десятые (ss.t) */
export function formatClock(ms: number): string {
  const total = Math.max(0, ms);
  if (total < 20000) {
    const t = Math.floor(total / 100);
    return `${Math.floor(t / 10)}.${t % 10}`;
  }
  const s = Math.ceil(total / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
}

/** Часы по формуле контракта: remaining = clocks[turn] − (serverNowAtClient − turnStartedAt) */
export function clocksAt(game: any, serverNowAtClient: number): { w: number | null; b: number | null } {
  const c = game?.clocks;
  if (!c || typeof c.w !== 'number' || typeof c.b !== 'number') return { w: null, b: null };
  let w = c.w, b = c.b;
  if (game?.status !== 'finished' && typeof game?.turnStartedAt === 'number') {
    const elapsed = Math.max(0, serverNowAtClient - game.turnStartedAt);
    if (game.turn === 'b') b = Math.max(0, b - elapsed); else w = Math.max(0, w - elapsed);
  }
  return { w, b };
}

function isMate(result: any): boolean {
  const r = String(result?.reason || '').toLowerCase();
  return r === 'checkmate' || r === 'mate';
}
function scoreOf(result: any): string {
  if (!result) return '';
  return result.winner === 'w' ? '1–0' : result.winner === 'b' ? '0–1' : result.winner === 'draw' ? '½–½' : '';
}
function timeControlLabel(game: any, room: any): string {
  const tc = game?.timeControl;
  const base = typeof tc?.baseMinutes === 'number' ? tc.baseMinutes : Number(room?.settings?.baseMinutes ?? 10);
  const inc = typeof tc?.incrementSeconds === 'number' ? tc.incrementSeconds : Number(room?.settings?.incrementSeconds ?? 5);
  if (!base && !inc) return 'Без часов';
  return `${base}+${inc}`;
}
function pluralMoves(n: number): string {
  const n10 = n % 10, n100 = n % 100;
  if (n10 === 1 && n100 !== 11) return 'ход';
  if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return 'хода';
  return 'ходов';
}

// ─── Звуки: синтез Web Audio (без файлов) ───────────────────────────────────

let audioCtx: AudioContext | null = null;
function audio(): AudioContext | null {
  try {
    const Ctor = window.AudioContext || (window as any).webkitAudioContext;
    if (!Ctor) return null;
    if (!audioCtx) audioCtx = new Ctor();
    if (audioCtx.state === 'suspended') void audioCtx.resume().catch(() => {});
    return audioCtx;
  } catch { return null; }
}
function tone(ctx: AudioContext, o: { freq: number; to?: number; type: OscillatorType; dur: number; gain: number; at?: number }) {
  const t0 = ctx.currentTime + (o.at || 0);
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = o.type;
  osc.frequency.setValueAtTime(o.freq, t0);
  if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t0 + o.dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(o.gain, t0 + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
  osc.connect(g).connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + o.dur + 0.03);
}
export type ChessSfx = 'move' | 'capture' | 'check' | 'mate' | 'draw' | 'offer';
export function chessSfx(kind: ChessSfx): void {
  const ctx = audio();
  if (!ctx || ctx.state !== 'running') return;
  switch (kind) {
    case 'move':     // короткий «щелчок» дерева
      tone(ctx, { freq: 1600, to: 720, type: 'triangle', dur: 0.055, gain: 0.22 });
      break;
    case 'capture':  // глухой удар + шорох
      tone(ctx, { freq: 175, to: 52, type: 'sine', dur: 0.2, gain: 0.6 });
      tone(ctx, { freq: 950, to: 280, type: 'square', dur: 0.05, gain: 0.07 });
      break;
    case 'check':
      tone(ctx, { freq: 880, type: 'sine', dur: 0.14, gain: 0.18 });
      tone(ctx, { freq: 1174.7, type: 'sine', dur: 0.22, gain: 0.18, at: 0.13 });
      break;
    case 'mate':
      [523.3, 659.3, 784, 1046.5].forEach((f, i) => tone(ctx, { freq: f, type: 'triangle', dur: 0.24, gain: 0.16, at: i * 0.11 }));
      break;
    case 'draw':
      tone(ctx, { freq: 659.3, type: 'sine', dur: 0.2, gain: 0.16 });
      tone(ctx, { freq: 493.9, type: 'sine', dur: 0.32, gain: 0.16, at: 0.2 });
      break;
    case 'offer':
      tone(ctx, { freq: 740, type: 'sine', dur: 0.12, gain: 0.12 });
      tone(ctx, { freq: 740, type: 'sine', dur: 0.12, gain: 0.12, at: 0.16 });
      break;
  }
}

// ─── Хуки ──────────────────────────────────────────────────────────────────

/** Серверное время «сейчас» на клиенте: смещение запоминается при получении снимка,
 *  тик 200 мс перерисовывает часы. */
export function useServerNow(game: any): number {
  const [, setTick] = useState(0);
  const syncRef = useRef<{ game: any; offset: number } | null>(null);
  if (game && syncRef.current?.game !== game) {
    const serverNow = typeof game.serverNow === 'number' ? game.serverNow : null;
    syncRef.current = { game, offset: serverNow !== null ? serverNow - performance.now() : 0 };
  }
  useEffect(() => {
    const t = setInterval(() => setTick(x => x + 1), 200);
    return () => clearInterval(t);
  }, []);
  if (!game || typeof game.serverNow !== 'number') return Date.now();
  return syncRef.current!.offset + performance.now();
}

/** Размер контейнера (ResizeObserver) — для квадратной доски */
export function useMeasure(ref: RefObject<HTMLElement>): { width: number; height: number } {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const calc = () => {
      const r = el.getBoundingClientRect();
      setSize(prev => (Math.abs(prev.width - r.width) < 1 && Math.abs(prev.height - r.height) < 1)
        ? prev : { width: Math.floor(r.width), height: Math.floor(r.height) });
    };
    calc();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(calc); ro.observe(el); }
    window.addEventListener('resize', calc);
    return () => { ro?.disconnect(); window.removeEventListener('resize', calc); };
  }, [ref]);
  return size;
}

// ─── Слайд-анимация: сопоставляем фигуры до/после хода ─────────────────────

interface Slides {
  seq: number;
  /** клетка назначения → смещение в клетках, откуда фигура приехала */
  moves: Record<number, { dx: number; dy: number }>;
  /** взятые фигуры: растворяются на своих клетках */
  ghosts: Array<{ sq: number; piece: string }>;
}

function computeSlides(prev: any[], cur: any[], hint: { from: number; to: number } | null | undefined, seq: number): Slides | null {
  if (!Array.isArray(prev) || !Array.isArray(cur) || prev.length !== 64 || cur.length !== 64) return null;
  const vacated: number[] = [];
  let changed = false;
  for (let i = 0; i < 64; i++) {
    if (prev[i] !== cur[i]) { changed = true; if (prev[i]) vacated.push(i); }
  }
  if (!changed) return null;
  const used = new Set<number>();
  const moves: Slides['moves'] = {};
  for (let to = 0; to < 64; to++) {
    const p = cur[to];
    if (!p || prev[to] === p) continue;
    let from = -1;
    // подсказка lastMove: превращение пешки меняет букву — доверяем полю from
    if (hint && hint.to === to && typeof hint.from === 'number' && prev[hint.from] && cur[hint.from] !== prev[hint.from]) {
      from = hint.from;
    } else {
      // та же буква среди освободившихся клеток (рокировка двигает и короля, и ладью)
      from = vacated.find(s => !used.has(s) && prev[s] === p) ?? -1;
    }
    if (from >= 0) {
      used.add(from);
      moves[to] = { dx: (from % 8) - (to % 8), dy: Math.floor(from / 8) - Math.floor(to / 8) };
    }
  }
  const ghosts = vacated.filter(s => !used.has(s)).map(sq => ({ sq, piece: prev[sq] }));
  return { seq, moves, ghosts };
}

// ─── Доска ─────────────────────────────────────────────────────────────────

function BoardGrid({ flipped }: { flipped: boolean }) {
  // порядок клеток на экране: сверху ranks 8→1 (или наоборот при повороте)
  const cells: number[] = [];
  for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
    cells.push(flipped ? row * 8 + (7 - col) : (7 - row) * 8 + col);
  }
  return cells;
}

function ChessBoard({ board, size, flipped, lastMove, checkSquare, slides, checkers }: {
  board: any[] | null | undefined; size: number; flipped: boolean;
  lastMove?: { from: number; to: number; path?: number[] } | null; checkSquare?: number | null; slides?: Slides | null;
  /** шашки: вместо глифов — кружки, последний ход подсвечивается по всему пути взятия */
  checkers?: boolean;
}) {
  if (!size) return null;
  const pad = Math.round(size * 0.052);
  const inner = size - pad * 2;
  const cell = inner / 8;
  const fontSize = Math.round(cell * 0.86);
  const discSize = Math.round(cell * 0.8);
  const coordSize = Math.max(11, Math.round(cell * 0.3));
  const cells = BoardGrid({ flipped });
  const sqOf = (row: number, col: number) => cells[row * 8 + col];
  const lastPath = checkers && Array.isArray(lastMove?.path) ? lastMove!.path : [];
  const isLastSq = (sq: number) => !!lastMove && (sq === lastMove.from || sq === lastMove.to || lastPath.includes(sq));
  const pieceView = (p: string) => checkers
    ? <CheckersDisc piece={p as CheckersPiece} size={discSize} />
    : <span style={pieceStyle(p, fontSize)}>{GLYPH[p] || ''}</span>;
  // сетки лежат во внутреннем контейнере (он уже стоит внутри padding рамки)
  const grid: CSSProperties = {
    position: 'absolute', inset: 0,
    display: 'grid', gridTemplateColumns: 'repeat(8, 1fr)', gridTemplateRows: 'repeat(8, 1fr)',
  };
  const coordStyle: CSSProperties = {
    position: 'absolute', fontFamily: FONT_BODY, fontSize: coordSize, fontWeight: 700,
    color: 'rgba(255, 228, 185, 0.78)', pointerEvents: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center',
  };
  return (
    <div style={{
      width: size, height: size, position: 'relative', boxSizing: 'border-box', flexShrink: 0,
      borderRadius: v(18), padding: pad,
      background: 'linear-gradient(155deg, #5c3b22 0%, #3c2515 55%, #2a190e 100%)',
      border: '1px solid color-mix(in srgb, var(--tv-accent) 55%, transparent)',
      boxShadow: '0 26px 64px rgba(0,0,0,0.6), inset 0 1px 0 rgba(255,225,180,0.2)',
    }}>
      <div style={{ position: 'relative', width: inner, height: inner, boxShadow: '0 0 0 2px rgba(18,9,3,0.9)' }}>
        {/* клетки + подсветки */}
        <div style={grid}>
          {cells.map(sq => {
            const light = (sq % 8 + Math.floor(sq / 8)) % 2 === 1; // a1 — тёмная
            const isLast = isLastSq(sq);
            return (
              <div key={sq} style={{ position: 'relative', background: light ? SQ_LIGHT : SQ_DARK }}>
                {isLast && <div style={{ position: 'absolute', inset: 0, background: LAST_MOVE_TINT }} />}
                {checkSquare === sq && <div style={{ position: 'absolute', inset: 0, background: CHECK_GLOW }} />}
              </div>
            );
          })}
        </div>
        {/* взятые фигуры растворяются под ходившей */}
        <div style={{ ...grid, pointerEvents: 'none' }}>
          {slides?.ghosts.map(g => {
            const idx = cells.indexOf(g.sq);
            if (idx < 0) return null;
            return (
              <div key={`${g.sq}-${slides.seq}-g`} style={{ gridArea: `${Math.floor(idx / 8) + 1} / ${idx % 8 + 1}`, display: 'flex', alignItems: 'center', justifyContent: 'center', animation: 'chess-ghost 260ms ease-out forwards' }}>
                {pieceView(g.piece)}
              </div>
            );
          })}
        </div>
        {/* фигуры */}
        <div style={{ ...grid, pointerEvents: 'none' }}>
          {cells.map((sq, idx) => {
            const p = board?.[sq];
            if (!p) return null;
            const slide = slides?.moves[sq];
            return (
              <div key={slide ? `${sq}-${slides!.seq}` : sq} style={{
                gridArea: `${Math.floor(idx / 8) + 1} / ${idx % 8 + 1}`,
                position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center',
                zIndex: slide ? 2 : 1,
                ...(slide ? {
                  animation: 'chess-slide 250ms cubic-bezier(0.2, 0.8, 0.2, 1) both',
                  ['--sx' as any]: `${slide.dx * 100}%`, ['--sy' as any]: `${slide.dy * 100}%`,
                } : {}),
              }}>
                {pieceView(p)}
              </div>
            );
          })}
        </div>
      </div>
      {/* координаты: слева — ранги, снизу — файлы */}
      {Array.from({ length: 8 }, (_, i) => (
        <div key={`r${i}`} style={{ ...coordStyle, left: 0, width: pad, top: pad + i * cell, height: cell }}>{flipped ? i + 1 : 8 - i}</div>
      ))}
      {Array.from({ length: 8 }, (_, i) => (
        <div key={`f${i}`} style={{ ...coordStyle, bottom: 0, height: pad, left: pad + i * cell, width: cell }}>{FILE_LABELS[flipped ? 7 - i : i]}</div>
      ))}
    </div>
  );
}

/** Мини-доска для обзора турнира: белые всегда снизу; `checkers` — рисовать кружки шашек */
export function MiniBoard({ board, size, lastMove, checkSquare, checkers }: { board: any[] | null | undefined; size: number; lastMove?: { from: number; to: number; path?: number[] } | null; checkSquare?: number | null; checkers?: boolean }) {
  if (!size || size < 8) return null;
  const cell = size / 8;
  const fontSize = Math.round(cell * 0.84);
  const cells = BoardGrid({ flipped: false });
  const lastPath = checkers && Array.isArray(lastMove?.path) ? lastMove!.path : [];
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(8, 1fr)', width: size, height: size, borderRadius: 8, overflow: 'hidden', boxShadow: '0 0 0 2px rgba(18,9,3,0.9), 0 10px 26px rgba(0,0,0,0.45)' }}>
      {cells.map(sq => {
        const light = (sq % 8 + Math.floor(sq / 8)) % 2 === 1;
        const p = board?.[sq];
        const isLast = !!lastMove && (sq === lastMove.from || sq === lastMove.to || lastPath.includes(sq));
        return (
          <div key={sq} style={{ position: 'relative', background: light ? SQ_LIGHT : SQ_DARK, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {isLast && <div style={{ position: 'absolute', inset: 0, background: LAST_MOVE_TINT }} />}
            {checkSquare === sq && <div style={{ position: 'absolute', inset: 0, background: CHECK_GLOW }} />}
            {p && (checkers ? <CheckersDisc piece={p as CheckersPiece} size={Math.round(cell * 0.8)} /> : <span style={pieceStyle(p, fontSize)}>{GLYPH[p] || ''}</span>)}
          </div>
        );
      })}
    </div>
  );
}

// ─── Панель игрока ─────────────────────────────────────────────────────────

function Avatar({ player, size }: { player: any; size: string }) {
  const url = player?.avatarUrl ? resolveAssetUrl(player.avatarUrl) : null;
  if (url) {
    return <img src={url} alt="" style={{ width: size, height: size, borderRadius: '50%', objectFit: 'cover', flexShrink: 0, background: '#101426', border: `2px solid ${player.avatarRarityColor || 'var(--tv-accent)'}` }} />;
  }
  if (player?.avatarEmoji) {
    return <div style={{ width: size, height: size, borderRadius: '50%', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'linear-gradient(135deg, rgba(34,211,238,0.18), rgba(139,92,246,0.18))', fontSize: `calc(${size} * 0.6)` }}>{player.avatarEmoji}</div>;
  }
  return (
    <div style={{ width: size, height: size, borderRadius: '50%', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'linear-gradient(135deg, rgba(34,211,238,0.18), rgba(139,92,246,0.18))', border: '1px solid var(--tv-border)' }}>
      <span style={{ fontSize: `calc(${size} * 0.6)` }}>🧑</span>
    </div>
  );
}

function Clock({ ms, active, finished }: { ms: number | null; active: boolean; finished: boolean }) {
  const base: CSSProperties = { minWidth: v(230), textAlign: 'right', whiteSpace: 'nowrap', flexShrink: 0 };
  if (ms === null) {
    return <div style={{ ...base, fontSize: v(30), fontWeight: 600, color: 'var(--tv-text-dim)' }}>Без часов</div>;
  }
  const low = ms < 20000 && !finished;
  return (
    <div className={low ? 'chess-lowpulse' : undefined} style={{
      ...base, fontVariantNumeric: 'tabular-nums', fontWeight: 700, fontSize: v(78), lineHeight: 1, letterSpacing: v(1),
      color: low ? '#f87171' : '#f6f0e2',
      opacity: active || finished ? 1 : 0.6,
      transition: 'opacity 0.3s ease',
    }}>{formatClock(ms)}</div>
  );
}

function PlayerPanel({ color, name, player, clockMs, active, captured, advantage, finished, checkers }: {
  color: Color; name: string; player: any; clockMs: number | null; active: boolean;
  /** шахматы — список взятых фигур; шашки — число взятых шашек */
  captured: string[] | number | null | undefined; advantage: number; finished: boolean; checkers?: boolean;
}) {
  const label = color === 'w' ? 'Белые' : 'Чёрные';
  const title = player?.titleText || player?.titleName || null;
  const titleColor = player?.titleColor || player?.titleRarityColor || '#facc15';
  const rating = typeof player?.rating === 'number' ? player.rating : null;
  const list = Array.isArray(captured) ? captured : [];
  const takenCount = typeof captured === 'number' ? captured : 0;
  const takenPiece: CheckersPiece = color === 'w' ? 'b' : 'w';
  return (
    <div className="lg" style={{
      position: 'relative', height: v(104), flexShrink: 0, display: 'flex', alignItems: 'center', gap: v(18),
      padding: `0 ${v(26)}`, borderRadius: 20, background: 'var(--tv-card)', overflow: 'hidden',
      border: `1px solid ${active ? 'color-mix(in srgb, var(--tv-accent) 80%, transparent)' : 'var(--tv-border)'}`,
      boxShadow: active ? '0 0 34px color-mix(in srgb, var(--tv-accent) 30%, transparent), 0 8px 24px rgba(0,0,0,0.28)' : '0 8px 24px rgba(0,0,0,0.28)',
      transition: 'box-shadow 0.35s ease, border-color 0.35s ease',
    }}>
      {active && !finished && (
        <div className="chess-glow" style={{
          position: 'absolute', inset: 0, pointerEvents: 'none', animation: 'chess-glow 1.6s ease-in-out infinite',
          boxShadow: 'inset 0 0 0 2px var(--tv-accent), inset 0 0 40px color-mix(in srgb, var(--tv-accent) 22%, transparent)',
        }} />
      )}
      {/* цвет стороны */}
      <span style={{
        width: v(30), height: v(30), borderRadius: 9, flexShrink: 0,
        background: color === 'w' ? '#f3ecd9' : '#1b130e',
        border: `2px solid ${color === 'w' ? '#ffffff' : 'rgba(255,255,255,0.6)'}`,
        boxShadow: '0 2px 6px rgba(0,0,0,0.45)',
      }} />
      <Avatar player={player} size={v(66)} />
      <div style={{ minWidth: 0, flex: '0 1 auto' }}>
        <div style={{ fontFamily: FONT_DISPLAY, fontSize: v(40), fontWeight: 700, lineHeight: 1.1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {name || label}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: v(10), marginTop: v(4), fontSize: v(22), whiteSpace: 'nowrap', overflow: 'hidden' }}>
          {title && <span style={{ color: titleColor, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis' }}>«{title}»</span>}
          <span style={{
            padding: `1px ${v(12)}`, borderRadius: 999, fontWeight: 700, color: 'var(--tv-text-dim)',
            background: 'rgba(255,255,255,0.07)', border: '1px solid var(--tv-border)',
          }}>{rating !== null ? `⚑ ${rating}` : label}</span>
        </div>
      </div>
      {/* взятые фигуры + перевес (в шашках — кружки взятых шашек) */}
      <div style={{ flex: '1 1 auto', minWidth: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: v(6), overflow: 'hidden', padding: `0 ${v(10)}` }}>
        {checkers
          ? Array.from({ length: Math.min(12, takenCount) }, (_, i) => (
              <span key={i} style={{ flexShrink: 0, opacity: i >= takenCount - 1 ? 1 : 0.92 }}><CheckersDisc piece={takenPiece} size={vpx(34)} /></span>
            ))
          : list.map((p, i) => (
              <span key={i} style={{ ...pieceStyle(p, vpx(40)), fontSize: v(38), lineHeight: 1, flexShrink: 0 }}>{GLYPH[p] || ''}</span>
            ))}
        {checkers && takenCount > 0 && <span style={{ fontSize: v(26), fontWeight: 800, color: '#fde68a', marginLeft: v(4), whiteSpace: 'nowrap' }}>×{takenCount}</span>}
        {advantage > 0 && <span style={{ fontSize: v(26), fontWeight: 800, color: '#fbbf24', marginLeft: v(6) }}>+{advantage}</span>}
      </div>
      <Clock ms={clockMs} active={active} finished={finished} />
    </div>
  );
}

// ─── Список ходов ──────────────────────────────────────────────────────────

function MoveList({ history, turn, label, drawOffer, finished, hint }: {
  history: any[] | null | undefined; turn: Color; label: string; drawOffer: any; finished: boolean;
  /** подсказка под пустым списком (у шашек — про обязательное взятие) */
  hint?: string;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const list = Array.isArray(history) ? history : [];
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [list.length]);
  const rows: Array<{ n: number; w: any; b: any }> = [];
  for (let i = 0; i < list.length; i += 2) rows.push({ n: i / 2 + 1, w: list[i], b: list[i + 1] });
  const lastIdx = list.length - 1;
  const sanStyle = (h: any, idx: number): CSSProperties => {
    const latest = !finished && idx === lastIdx;
    // запись взятия в шашках — через двоеточие («f4:d6:b4»), у шахмат фигура в san — заглавная буква x
    const isCapture = typeof h?.san === 'string' && (h.san.includes(':') || /x|×/.test(h.san));
    return {
      display: 'flex', alignItems: 'baseline', gap: v(8), minWidth: 0, padding: `0 ${v(10)}`, borderRadius: 8, lineHeight: `${v(32)}`,
      fontWeight: latest ? 800 : 600,
      color: latest ? 'var(--tv-accent)' : isCapture ? '#fde68a' : 'var(--tv-text)',
      background: latest ? 'color-mix(in srgb, var(--tv-accent) 22%, transparent)' : 'transparent',
      whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
    };
  };
  return (
    <div className="lg" style={{ ...CARD, height: '100%', display: 'flex', flexDirection: 'column', minHeight: 0, padding: `${v(18)} 0 ${v(14)}`, overflow: 'hidden' }}>
      <div style={{ padding: `0 ${v(20)}`, marginBottom: v(10), display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: v(10) }}>
        <div style={{ fontFamily: FONT_DISPLAY, fontSize: v(34), fontWeight: 700, letterSpacing: 1 }}>Ходы</div>
        <div style={{ fontSize: v(22), color: 'var(--tv-text-dim)', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{label}</div>
      </div>
      <div ref={scrollRef} className="tv-scroll" style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: `0 ${v(14)}` }}>
        {rows.length === 0 && <div style={{ opacity: 0.55, fontSize: v(26), padding: v(10) }}>{hint || 'Первый ход за белыми'}</div>}
        {rows.map((r, ri) => {
          const wIdx = ri * 2, bIdx = ri * 2 + 1;
          return (
            <div key={r.n} style={{ display: 'grid', gridTemplateColumns: `${v(54)} 1fr 1fr`, alignItems: 'center', height: v(38), fontSize: v(26) }}>
              <span style={{ color: 'var(--tv-text-dim)', fontVariantNumeric: 'tabular-nums', paddingLeft: v(6) }}>{r.n}.</span>
              {r.w && (
                <span style={sanStyle(r.w, wIdx)}>
                  {r.w.san}
                  {typeof r.w.clockAfter === 'number' && <span style={{ fontSize: v(18), opacity: 0.55, fontWeight: 500 }}>{formatClock(r.w.clockAfter)}</span>}
                </span>
              )}
              {r.b && (
                <span style={sanStyle(r.b, bIdx)}>
                  {r.b.san}
                  {typeof r.b.clockAfter === 'number' && <span style={{ fontSize: v(18), opacity: 0.55, fontWeight: 500 }}>{formatClock(r.b.clockAfter)}</span>}
                </span>
              )}
            </div>
          );
        })}
        {list.length > 0 && <div style={{ height: v(6) }} />}
      </div>
      <div style={{ padding: `${v(10)} ${v(20)} 0`, borderTop: '1px solid var(--tv-border)', display: 'flex', flexDirection: 'column', gap: v(6), fontSize: v(24), flexShrink: 0 }}>
        {!finished ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: v(10) }}>
            <span style={{ width: v(20), height: v(20), borderRadius: 5, background: turn === 'w' ? '#f3ecd9' : '#1b130e', border: '2px solid rgba(255,255,255,0.7)' }} />
            <span>Ход {turn === 'w' ? 'белых' : 'чёрных'}</span>
            {drawOffer && <span style={{ marginLeft: 'auto', color: '#a5b4fc', fontWeight: 700 }}>ничья?</span>}
          </div>
        ) : (
          <div style={{ opacity: 0.8 }}>Партия завершена</div>
        )}
      </div>
    </div>
  );
}

// ─── Мелкие элементы ───────────────────────────────────────────────────────

export function Badge({ children, tone = 'accent' }: { children: any; tone?: 'accent' | 'gold' | 'red' | 'violet' | 'blue' | 'dim' }) {
  const colors = {
    accent: ['color-mix(in srgb, var(--tv-accent) 18%, transparent)', 'color-mix(in srgb, var(--tv-accent) 55%, transparent)', 'var(--tv-accent)'],
    gold: ['rgba(250,204,21,0.14)', 'rgba(250,204,21,0.5)', '#fde68a'],
    red: ['rgba(248,113,113,0.16)', 'rgba(248,113,113,0.55)', '#fca5a5'],
    violet: ['rgba(167,139,250,0.16)', 'rgba(167,139,250,0.5)', '#d8b4fe'],
    blue: ['rgba(165,180,252,0.16)', 'rgba(165,180,252,0.5)', '#c7d2fe'],
    dim: ['rgba(255,255,255,0.06)', 'var(--tv-border)', 'var(--tv-text-dim)'],
  }[tone];
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: v(8), whiteSpace: 'nowrap',
      padding: `${v(5)} ${v(16)}`, borderRadius: 999, fontSize: v(24), fontWeight: 700,
      background: colors[0], border: `1px solid ${colors[1]}`, color: colors[2],
    }}>{children}</span>
  );
}

export function HeaderButton({ onClick, children, title }: { onClick: () => void; children: any; title?: string }) {
  return (
    <button className="chess-btn" onClick={onClick} title={title} style={{
      padding: `${v(8)} ${v(18)}`, fontSize: v(24), fontWeight: 600, borderRadius: 12,
      background: 'rgba(10,13,26,0.8)', color: 'var(--tv-text)', border: '1px solid var(--tv-border)', cursor: 'pointer',
      display: 'inline-flex', alignItems: 'center', gap: v(8), whiteSpace: 'nowrap',
    }}>{children}</button>
  );
}

function Banner({ banner }: { banner: { id: number; text: string; tone: Tone } | null }) {
  if (!banner) return null;
  const color = banner.tone === 'red' ? '#fca5a5' : banner.tone === 'gold' ? '#fde68a' : '#a5b4fc';
  return (
    <div key={banner.id} style={{
      position: 'absolute', left: '50%', top: v(30), zIndex: 30, pointerEvents: 'none',
      padding: `${v(10)} ${v(60)}`, borderRadius: 26, whiteSpace: 'nowrap',
      background: 'rgba(10,8,14,0.86)', border: `2px solid ${color}`, boxShadow: `0 0 44px ${color}66, 0 16px 40px rgba(0,0,0,0.5)`,
      fontFamily: FONT_DISPLAY, fontSize: v(88), fontWeight: 700, color, letterSpacing: v(4), lineHeight: 1.15,
      animation: 'chess-banner 1.9s cubic-bezier(0.2, 0.9, 0.3, 1) both',
    }}>{banner.text}</div>
  );
}

function ConfettiBurst({ winner }: { winner: 'w' | 'b' }) {
  const palette = winner === 'w'
    ? ['#fff7e0', '#fde68a', '#fbbf24', '#f3ecd9', '#e2e8f0']
    : ['#c4b5fd', '#a78bfa', '#818cf8', '#e2e8f0', '#6d28d9'];
  const pieces = useMemo(() => Array.from({ length: 130 }, (_, i) => ({
    left: Math.random() * 100, delay: Math.random() * 0.9, dur: 2.8 + Math.random() * 2,
    tx: (Math.random() - 0.5) * 240, rot: 360 + Math.random() * 900,
    w: 8 + Math.random() * 12, h: 6 + Math.random() * 10, round: Math.random() < 0.3,
    color: palette[i % palette.length],
  })), [winner]);
  return (
    <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none', zIndex: 1 }}>
      {pieces.map((p, i) => (
        <span key={i} style={{
          position: 'absolute', left: `${p.left}%`, top: '-6vh', width: p.w, height: p.round ? p.w : p.h,
          borderRadius: p.round ? '50%' : 2, background: p.color, opacity: 0,
          ['--tx' as any]: `${p.tx}px`, ['--rot' as any]: `${p.rot}deg`,
          animation: `chess-confetti ${p.dur}s cubic-bezier(0.2, 0.6, 0.4, 1) ${p.delay}s forwards`,
        }} />
      ))}
    </div>
  );
}

/** Финал: остаётся, пока комната не сменится (лобби / другая комната снимут экран в App) */
function FinalOverlay({ game, sideW }: { game: any; sideW: number }) {
  const r = game?.result || {};
  const winner: 'w' | 'b' | 'draw' | undefined = r.winner;
  const title = winner === 'draw' ? 'Ничья' : winner === 'w' ? 'Победа белых' : winner === 'b' ? 'Победа чёрных' : 'Партия завершена';
  const score = scoreOf(r);
  const accent = winner === 'w' ? '#fde68a' : winner === 'b' ? '#c4b5fd' : '#cbd5e1';
  const moves = Math.floor((Array.isArray(game?.history) ? game.history.length : 0) / 2);
  // «— по соглашению сторон»: после тире причина пишется со строчной буквы
  const reasonText = String(r.reasonText || 'партия завершена');
  const reason = reasonText.charAt(0).toLowerCase() + reasonText.slice(1);
  const white = game?.white || game?.players?.find((p: any) => p.color === 'w') || null;
  const black = game?.black || game?.players?.find((p: any) => p.color === 'b') || null;
  const rowStyle = (color: Color): CSSProperties => ({
    display: 'flex', alignItems: 'center', gap: v(16), padding: `${v(12)} ${v(28)}`, borderRadius: 18,
    background: 'rgba(255,255,255,0.06)', border: `1px solid ${color === (winner === 'draw' ? '' : winner) ? accent : 'var(--tv-border)'}`,
    opacity: winner && winner !== 'draw' && color !== winner ? 0.7 : 1,
  });
  const swatch = (color: Color) => (
    <span style={{ width: v(28), height: v(28), borderRadius: 8, flexShrink: 0, background: color === 'w' ? '#f3ecd9' : '#1b130e', border: `2px solid ${color === 'w' ? '#fff' : 'rgba(255,255,255,0.6)'}` }} />
  );
  return (
    <div style={{
      position: 'fixed', top: 0, bottom: 0, left: 0, right: sideW, zIndex: 40,
      background: 'radial-gradient(circle at 50% 35%, rgba(28,22,40,0.9), rgba(8,7,12,0.94) 70%)',
      backdropFilter: 'blur(3px)', animation: 'chess-fade-in 0.8s ease-out both',
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: v(26),
      padding: v(48), boxSizing: 'border-box', overflow: 'hidden', fontFamily: FONT_BODY, color: 'var(--tv-text)',
    }}>
      {winner && winner !== 'draw' && <ConfettiBurst winner={winner} />}
      <div style={{ position: 'relative', zIndex: 2, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: v(22) }}>
        <div style={{ fontSize: v(30), letterSpacing: v(7), opacity: 0.7, fontWeight: 700, animation: 'chess-fade-in 0.6s ease-out both' }}>ПАРТИЯ ЗАВЕРШЕНА</div>
        <div style={{ fontFamily: FONT_DISPLAY, fontSize: v(128), fontWeight: 700, color: accent, lineHeight: 1.1, textAlign: 'center', animation: 'chess-title-in 0.9s cubic-bezier(0.2, 1.2, 0.4, 1) both', textShadow: `0 0 ${v(50)} ${accent}55` }}>
          {title}
        </div>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: v(20), fontSize: v(46), opacity: 0.95, animation: 'chess-rise-in 0.7s 0.25s ease-out both' }}>
          <span>— {reason}</span>
          {score && <span style={{ fontFamily: FONT_DISPLAY, fontSize: v(64), fontWeight: 700, color: accent, fontVariantNumeric: 'tabular-nums' }}>{score}</span>}
        </div>
        {(white || black) && (
          <div style={{ display: 'flex', gap: v(24), flexWrap: 'wrap', justifyContent: 'center', animation: 'chess-rise-in 0.7s 0.4s ease-out both' }}>
            {white && (
              <div style={rowStyle('w')}>
                {swatch('w')}
                <div>
                  <div style={{ fontFamily: FONT_DISPLAY, fontSize: v(40), fontWeight: 700, lineHeight: 1.15 }}>{white.nickname}</div>
                  <div style={{ fontSize: v(22), opacity: 0.7 }}>белые</div>
                </div>
              </div>
            )}
            {black && (
              <div style={rowStyle('b')}>
                {swatch('b')}
                <div>
                  <div style={{ fontFamily: FONT_DISPLAY, fontSize: v(40), fontWeight: 700, lineHeight: 1.15 }}>{black.nickname}</div>
                  <div style={{ fontSize: v(22), opacity: 0.7 }}>чёрные</div>
                </div>
              </div>
            )}
          </div>
        )}
        <div style={{ fontSize: v(26), opacity: 0.7, animation: 'chess-rise-in 0.7s 0.5s ease-out both' }}>
          {moves > 0 ? `${moves} ${pluralMoves(moves)}` : ''}
          {game?.tiebreak ? ' · Армагеддон · тай-брейк' : ''}
          {moves > 0 && !game?.tiebreak && game?.variant === '960' ? ' · Chess960' : ''}
        </div>
      </div>
    </div>
  );
}

// ─── Обзор турнира ─────────────────────────────────────────────────────────

export function scoreTextOf(board: any): string {
  return board?.scoreText ?? board?.public?.scoreText ?? scoreOf(board?.public?.result) ?? '';
}

export function BoardPlayerRow({ color, name, pub }: { color: Color; name: string | null | undefined; pub: any }) {
  const now = useServerNow(pub);
  const clocks = clocksAt(pub, now);
  const ms = clocks[color];
  const turn = pub?.turn === color && pub?.status !== 'finished';
  const low = ms !== null && ms < 20000 && !pub?.finished && pub?.status !== 'finished';
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: v(12), fontSize: v(26), minWidth: 0 }}>
      <span style={{ width: v(20), height: v(20), borderRadius: 5, flexShrink: 0, background: color === 'w' ? '#f3ecd9' : '#1b130e', border: '2px solid rgba(255,255,255,0.65)' }} />
      <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: turn ? 800 : 500, color: turn ? 'var(--tv-accent)' : 'var(--tv-text)' }}>
        {name || '—'}
      </span>
      <span style={{
        fontVariantNumeric: 'tabular-nums', fontWeight: 700, whiteSpace: 'nowrap',
        fontSize: v(30),
        color: low ? '#f87171' : turn ? 'var(--tv-text)' : 'var(--tv-text-dim)',
      }}>{ms === null ? '—' : formatClock(ms)}</span>
    </div>
  );
}

function BoardCard({ board, index, onSelect }: { board: any; index: number; onSelect: (roomId: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const { width } = useMeasure(ref);
  const pub = board?.public || null;
  const finished = pub?.status === 'finished' || board?.status === 'finished';
  const scoreText = scoreTextOf(board);
  const last = Array.isArray(pub?.history) ? pub.history[pub.history.length - 1] : null;
  const moveNo = last ? `${Math.floor((pub.history.length - 1) / 2) + 1}${last.color === 'b' ? '…' : '.'} ${last.san}` : '';
  const miniSize = Math.max(0, width - 2 * Math.round(width * 0.045));
  const statusTone = finished || !pub ? 'dim' : 'accent';
  return (
    <div ref={ref} className="chess-card lg lg--soft" role="button" tabIndex={0}
      onClick={() => { if (board?.roomId != null) onSelect(board.roomId); }}
      onKeyDown={e => { if (e.key === 'Enter' && board?.roomId != null) onSelect(board.roomId); }}
      style={{
        position: 'relative', padding: '4.5%', borderRadius: 22, background: 'var(--tv-card)', border: '1px solid var(--tv-border)',
        boxShadow: '0 8px 24px rgba(0,0,0,0.28)', display: 'flex', flexDirection: 'column', gap: '3%',
        animationDelay: `${index * 0.06}s`, overflow: 'hidden',
      }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: v(10), flexWrap: 'wrap' }}>
        <span style={{ fontFamily: FONT_DISPLAY, fontSize: v(30), fontWeight: 700 }}>Стол {board?.tableNumber ?? '—'}</span>
        {board?.tiebreak && <Badge tone="red">Тай-брейк</Badge>}
        <span style={{ marginLeft: 'auto' }}><Badge tone={statusTone}>{finished ? 'завершён' : pub ? 'идёт' : 'ожидание'}</Badge></span>
      </div>
      <BoardPlayerRow color="w" name={board?.white?.nickname} pub={pub} />
      <div style={{ alignSelf: 'center', position: 'relative' }}>
        {pub?.board ? (
          <MiniBoard board={pub.board} size={miniSize} lastMove={pub.lastMove} checkSquare={pub.check ? pub.checkSquare : null} checkers={pub?.game === 'checkers'} />
        ) : (
          <div style={{ width: miniSize, height: miniSize, borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'repeating-conic-gradient(#c9a56f 0% 25%, #7a5232 0% 50%) 50% / 25% 25%', opacity: 0.35, fontSize: v(26), color: '#fff', textShadow: '0 1px 4px #000' }}>
            Партия не начата
          </div>
        )}
        {finished && (
          <div style={{
            position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: v(4),
            background: 'rgba(8,7,12,0.6)', borderRadius: 8, fontFamily: FONT_DISPLAY,
          }}>
            <div style={{ fontSize: v(56), fontWeight: 700, color: '#fde68a', lineHeight: 1, fontVariantNumeric: 'tabular-nums', textShadow: '0 2px 14px rgba(0,0,0,0.8)' }}>{scoreText || '—'}</div>
            {pub?.result?.reasonText && <div style={{ fontSize: v(22), fontFamily: FONT_BODY, opacity: 0.9 }}>{pub.result.reasonText}</div>}
          </div>
        )}
      </div>
      <BoardPlayerRow color="b" name={board?.black?.nickname} pub={pub} />
      <div style={{ fontSize: v(22), color: 'var(--tv-text-dim)', minHeight: v(28), whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
        {finished ? (pub?.result?.winner === 'draw' ? 'Ничья' : `${pub?.result?.winner === 'w' ? 'Победа белых' : 'Победа чёрных'}`) : moveNo ? `Последний ход: ${moveNo}` : 'Ожидание игроков'}
      </div>
    </div>
  );
}

function TournamentOverview({ boards, sideW, onSelect, onClose }: {
  boards: any | null; sideW: number; onSelect: (roomId: number) => void; onClose: () => void;
}) {
  const list: any[] = Array.isArray(boards?.boards) ? boards.boards : [];
  const playing = list.filter(b => b?.status === 'playing').length;
  const done = list.filter(b => b?.status === 'finished' || b?.public?.status === 'finished').length;
  return (
    <div style={{
      position: 'fixed', top: 0, bottom: 0, left: 0, right: sideW, zIndex: 50,
      background: 'rgba(7,9,16,0.95)', backdropFilter: 'blur(6px)', animation: 'chess-fade-in 0.35s ease-out both',
      display: 'flex', flexDirection: 'column', gap: v(18), padding: `${v(24)} ${v(40)} ${v(48)}`,
      boxSizing: 'border-box', fontFamily: FONT_BODY, color: 'var(--tv-text)',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: v(20), flexShrink: 0, flexWrap: 'wrap' }}>
        <div style={{ fontFamily: FONT_DISPLAY, fontSize: v(54), fontWeight: 700, letterSpacing: 1 }}>Все доски турнира</div>
        {boards?.roundNumber != null && <Badge tone="gold">тур {boards.roundNumber}</Badge>}
        <Badge tone="dim">{playing} идут · {done} завершены · {list.length} всего</Badge>
        <div style={{ flex: 1 }} />
        <HeaderButton onClick={onClose} title="Вернуться к текущей доске">× Закрыть</HeaderButton>
      </div>
      <div className="tv-scroll" style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(${v(400)}, 1fr))`, gap: v(22), alignContent: 'start' }}>
          {list.map((b, i) => <BoardCard key={b?.roomId ?? i} board={b} index={i} onSelect={onSelect} />)}
          {list.length === 0 && (
            <div style={{ gridColumn: '1 / -1', opacity: 0.6, fontSize: v(30), padding: v(30), textAlign: 'center' }}>
              Доски этого тура ещё не созданы
            </div>
          )}
        </div>
      </div>
      <div style={{ fontSize: v(22), opacity: 0.6, textAlign: 'center', flexShrink: 0 }}>Нажмите на доску, чтобы показать её на ТВ</div>
    </div>
  );
}

// ─── Главный экран ─────────────────────────────────────────────────────────

export interface ChessTvEvent { type: string; data: any; seq: number }

export interface ChessTvProps {
  room: any;
  game: any;
  /** последнее событие game:event (счётчик seq различает одинаковые события) */
  lastEvent?: ChessTvEvent | null;
  sidebarOpen?: boolean;
  /** payload «tournament:boards» текущего турнира (или null) */
  boards?: any | null;
  overviewOpen?: boolean;
  /** открыть/закрыть обзор: App эмитит tv:tournament { tournamentId | null } */
  onOverviewChange?: (open: boolean) => void;
  /** выбрать доску: App эмитит tv:subscribe { roomId } */
  onSelectBoard?: (roomId: number) => void;
  /** «Звуки заставки выключены» на этом ТВ — тогда и шахматные звуки молчат */
  sfxMuted?: boolean;
}

interface BannerState { id: number; text: string; tone: Tone }

export function ChessTvScreen({ room, game, lastEvent, sidebarOpen, boards, overviewOpen, onOverviewChange, onSelectBoard, sfxMuted }: ChessTvProps) {
  const [flipped, setFlipped] = useState(false);
  const [banner, setBanner] = useState<BannerState | null>(null);
  const bannerTimer = useRef(0);
  const lastCheckAtRef = useRef(0);
  const finishKeyRef = useRef('');
  const areaRef = useRef<HTMLDivElement>(null);
  const { width: areaW, height: areaH } = useMeasure(areaRef);
  const boardSize = Math.max(0, Math.min(areaW, areaH));

  const voiceOn = room?.settings?.voiceEnabled !== false;
  const sfxOn = !sfxMuted;
  const serverNow = useServerNow(game);
  const clocks = clocksAt(game, serverNow);
  const finished = game?.status === 'finished';
  const turn: Color = game?.turn === 'b' ? 'b' : 'w';

  // ── Слайд-анимация: сравниваем доску до и после (set-state-при-рендере: без мигания)
  const initPrev = () => ({ game, board: game?.board, len: Array.isArray(game?.history) ? game.history.length : null, roomId: room?.id });
  const [prev, setPrev] = useState(initPrev);
  const [slides, setSlides] = useState<Slides | null>(null);
  if (prev.game !== game && game) {
    const len = Array.isArray(game.history) ? game.history.length : null;
    // анимируем только тогда, когда это действительно следующий ход той же партии
    if (prev.roomId === room?.id && Array.isArray(prev.board) && prev.len !== null && len === prev.len + 1) {
      setSlides(computeSlides(prev.board, game.board, game.lastMove, len));
    }
    setPrev({ game, board: game.board, len, roomId: room?.id });
  }
  useEffect(() => {
    if (!slides) return;
    const t = setTimeout(() => setSlides(null), 420);
    return () => clearTimeout(t);
  }, [slides]);

  function showBanner(text: string, tone: Tone, ms = 1900) {
    const id = Date.now() + Math.random();
    setBanner({ id, text, tone });
    window.clearTimeout(bannerTimer.current);
    bannerTimer.current = window.setTimeout(() => setBanner(b => (b?.id === id ? null : b)), ms);
  }
  function announceCheck() {
    const now = Date.now();
    if (now - lastCheckAtRef.current < 900) return; // move{check} и check приходят парой
    lastCheckAtRef.current = now;
    showBanner('Шах!', 'red');
    if (sfxOn) chessSfx('check');
    if (voiceOn) speak('Шах', { interrupt: true });
  }

  // ── События партии: звуки и баннеры
  const checkers = isCheckersGame(game, room);
  const evSeq = lastEvent?.seq;
  useEffect(() => {
    const ev = lastEvent;
    if (!ev) return;
    const d = ev.data || {};
    switch (ev.type) {
      case 'move':
        if (sfxOn) chessSfx(d.captured ? 'capture' : 'move');
        if (d.check) announceCheck();
        // шашки: длинное взятие (в событии — число побитых шашек) — целая связка на экране
        if (checkers && typeof d.captured === 'number' && d.captured >= 2) {
          showBanner(`Взято ${d.captured.length}!`, 'gold', 1800);
          if (voiceOn) speak(`Взято ${d.captured.length}`, { interrupt: true });
        }
        break;
      case 'check':
        announceCheck();
        break;
      case 'checkmate':
        showBanner('Мат!', 'gold', 2400);
        break;
      case 'promotion':
        // шашки: простая дошла до последнего ряда и стала дамкой
        if (checkers) {
          showBanner('Дамка!', 'gold', 2000);
          if (sfxOn) chessSfx('capture');
          if (voiceOn) speak('Дамка', { interrupt: true });
        }
        break;
      case 'draw_offered':
        showBanner(`${d.byColor === 'w' ? 'Белые' : 'Чёрные'} предлагают ничью`, 'blue', 2600);
        if (sfxOn) chessSfx('offer');
        break;
      case 'resign':
        showBanner(`${d.byColor === 'w' ? 'Белые' : 'Чёрные'} сдались`, 'blue', 2200);
        break;
      case 'timeout':
        showBanner(d.draw ? 'Флаг упал — ничья' : 'Флаг упал!', 'red', 2200);
        break;
      default:
        break;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [evSeq]);

  // ── Финал: по состоянию (надёжнее события: оверлей покажется и после перезагрузки ТВ)
  const result = game?.result || null;
  const finishKey = finished && result ? `${room?.id}|${game?.createdAt}|${result.winner}|${result.reason}` : '';
  useEffect(() => {
    if (!finishKey || finishKeyRef.current === finishKey) return;
    finishKeyRef.current = finishKey;
    const mate = isMate(result);
    const draw = result.winner === 'draw';
    if (mate) showBanner('Мат!', 'gold', 2400);
    else if (draw) showBanner('Ничья', 'blue', 2200);
    else showBanner(`${result.winner === 'w' ? 'Победа белых' : 'Победа чёрных'}!`, 'gold', 2400);
    if (sfxOn) chessSfx(mate || !draw ? 'mate' : 'draw');
    if (voiceOn) {
      if (mate) speak('Мат', { interrupt: true });
      else if (draw) speak('Ничья', { interrupt: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finishKey]);

  // ── Разблокировка звука: браузеры разрешают AudioContext после первого действия на странице
  useEffect(() => {
    const unlock = () => { audio(); };
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => { window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock); };
  }, []);

  // ── Данные
  const board = Array.isArray(game?.board) ? game.board : [];
  const history = Array.isArray(game?.history) ? game.history : [];
  const rp = (uid: number | null | undefined) => (room?.players || []).find((p: any) => p.userId === uid) || null;
  const white = game?.white || game?.players?.find?.((p: any) => p.color === 'w') || { userId: room?.settings?.whiteUserId ?? null, nickname: null };
  const black = game?.black || game?.players?.find?.((p: any) => p.color === 'b') || { userId: null, nickname: null };
  const whiteName = white?.nickname || rp(white?.userId)?.nickname || '';
  const blackName = black?.nickname || rp(black?.userId)?.nickname || '';
  const tournament = game?.tournament || (room?.settings?.tournamentId ? { id: room.settings.tournamentId, roundNumber: room.settings.roundNumber, tableNumber: room.settings.tableNumber } : null);
  const tcLabel = timeControlLabel(game, room);
  // шахматы: captured — списки фигур; шашки: captured — числа взятых шашек (captured.w — сколько взяли белые)
  const capturedW: string[] | number = checkers
    ? Number(game?.captured?.w ?? 0)
    : Array.isArray(game?.captured?.w) ? game.captured.w : [];
  const capturedB: string[] | number = checkers
    ? Number(game?.captured?.b ?? 0)
    : Array.isArray(game?.captured?.b) ? game.captured.b : [];
  const matW = typeof game?.material?.w === 'number' ? game.material.w : (checkers ? Number(capturedW) : 0);
  const matB = typeof game?.material?.b === 'number' ? game.material.b : (checkers ? Number(capturedB) : 0);
  const advantage = matW - matB;
  const checkSquare = game?.check ? (typeof game.checkSquare === 'number' ? game.checkSquare : kingSquare(board, turn)) : null;
  const mustCapture = checkers && game?.mustCapture === true && !finished;
  const sideW = sidebarOpen ? 424 : 0;
  const open = !!overviewOpen;

  return (
    <div style={{
      height: '100vh', boxSizing: 'border-box', position: 'relative', overflow: 'hidden',
      padding: `${v(14)} ${v(40)} ${v(48)}`, display: 'flex', flexDirection: 'column', gap: v(10),
      fontFamily: FONT_BODY, color: 'var(--tv-text)',
    }}>
      <style>{CSS}</style>

      {/* ===== Шапка ===== */}
      <div style={{ display: 'flex', alignItems: 'center', gap: v(14), height: v(66), flexShrink: 0, minWidth: 0 }}>
        {checkers ? <CheckersIcon size={vpx(50)} /> : <span style={pieceStyle('N', vpx(52))}>♞&#xFE0E;</span>}
        <div style={{ fontFamily: FONT_DISPLAY, fontSize: v(50), fontWeight: 700, letterSpacing: 2, whiteSpace: 'nowrap' }}>{checkers ? 'Шашки' : 'Шахматы'}</div>
        {game?.variant === '960' || room?.settings?.variant === '960' ? <Badge tone="violet">Chess960</Badge> : null}
        {tournament && <Badge tone="gold">Турнир · тур {tournament.roundNumber ?? '—'} · стол {tournament.tableNumber ?? '—'}</Badge>}
        {(game?.tiebreak || room?.settings?.tiebreak) && <Badge tone="red">Армагеддон · тай-брейк</Badge>}
        <Badge tone="dim">{tcLabel}</Badge>
        {/* шашки: у стороны, которой ходить, все ходы — взятия (правило большинства) */}
        {mustCapture && <Badge tone="gold">⚡ Взятие обязательно</Badge>}
        {game?.drawOffer && !finished && (
          <Badge tone="blue">{game.drawOffer.byColor === 'w' ? 'Белые' : 'Чёрные'} предлагают ничью</Badge>
        )}
        <div style={{ flex: 1 }} />
        {tournament?.id != null && (
          <HeaderButton onClick={() => onOverviewChange?.(!open)} title="Показать все доски этого тура">
            ▦ Доски турнира
          </HeaderButton>
        )}
        <HeaderButton onClick={() => setFlipped(f => !f)} title="Повернуть доску (чёрные снизу)">
          ⇅ Повернуть доску
        </HeaderButton>
      </div>

      {/* ===== Основная зона ===== */}
      <div style={{ flex: 1, minHeight: 0, display: 'flex', gap: v(24), minWidth: 0 }}>
        <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', gap: v(10), position: 'relative' }}>
          <PlayerPanel color="b" name={blackName} player={rp(black?.userId)} clockMs={clocks.b} active={!finished && turn === 'b'}
            captured={capturedB} advantage={-advantage} finished={finished} checkers={checkers} />
          <div ref={areaRef} style={{ flex: 1, minHeight: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative' }}>
            <ChessBoard board={board} size={boardSize} flipped={flipped} lastMove={game?.lastMove} checkSquare={checkSquare} slides={slides} checkers={checkers} />
            <Banner banner={banner} />
          </div>
          <PlayerPanel color="w" name={whiteName} player={rp(white?.userId)} clockMs={clocks.w} active={!finished && turn === 'w'}
            captured={capturedW} advantage={advantage} finished={finished} checkers={checkers} />
        </div>
        <div style={{ width: v(372), flexShrink: 0, minHeight: 0 }}>
          <MoveList history={history} turn={turn} label={tcLabel} drawOffer={game?.drawOffer} finished={finished}
            hint={checkers ? 'Первый ход за белыми · взятие обязательно' : undefined} />
        </div>
      </div>

      {/* ===== Финал: остаётся до смены комнаты ===== */}
      {finished && <FinalOverlay game={game} sideW={sideW} />}

      {/* ===== Обзор всех досок турнира ===== */}
      {open && (
        <TournamentOverview
          boards={boards}
          sideW={sideW}
          onClose={() => onOverviewChange?.(false)}
          onSelect={roomId => { onSelectBoard?.(roomId); onOverviewChange?.(false); }}
        />
      )}
    </div>
  );
}

/** Клетка короля стороны `color` (для подсветки шаха, если checkSquare не прислан) */
function kingSquare(board: any[], color: Color): number | null {
  const k = color === 'w' ? 'K' : 'k';
  const idx = board?.indexOf?.(k);
  return typeof idx === 'number' && idx >= 0 ? idx : null;
}

export default ChessTvScreen;
