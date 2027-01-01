/**
 * ТВ-экран «Танков»: общая арена на Canvas (60 кадров/с, интерполяция между снимками
 * сервера 20 Гц), эффекты (вспышки, искры, взрывы, дым, тряска), HUD (таймер, таблица,
 * лента убийств, отсчёт, итоги) и звуки WebAudio без файлов.
 * Состояние приходит через tanksFeed (App кладёт туда game:public и game:event).
 */
import React, { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { tanksFeed, RENDER_DELAY_MS, type Snap } from './tanksFeed';
import type { TanksEvent } from '../../../games/tanks/engine';
import { tankById, CLASS_NAMES } from '../../../games/tanks/catalog';
import { mapTheme, mapSummary } from '../../../shared/src/tanks/mapPreview';

const ARENA_W = 1600, ARENA_H = 900;
/** цвета игроков: в командах — красный/синий, в «каждом за себя» — палитра */
const FFA_COLORS = ['#38bdf8', '#f472b6', '#facc15', '#4ade80', '#fb923c', '#a78bfa', '#f87171', '#2dd4bf'];
const TEAM_COLORS: Record<string, string> = { red: '#ef4444', blue: '#3b82f6' };
const FONT = 'var(--tv-font-body, system-ui), system-ui, sans-serif';

export function tankColor(p: { team: string; id: number }, mode: string): string {
  return mode === 'teams' ? TEAM_COLORS[p.team] || '#fff' : FFA_COLORS[p.id % FFA_COLORS.length];
}

function fmtTime(s: number): string {
  const t = Math.max(0, Math.ceil(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}

// ─── Звуки (WebAudio, генерируются) ─────────────────────────────────────────────
let audioCtx: AudioContext | null = null;
function audio(): AudioContext | null {
  if (!audioCtx) {
    const Ctor = window.AudioContext || (window as any).webkitAudioContext;
    if (!Ctor) return null;
    audioCtx = new Ctor();
  }
  if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
  return audioCtx;
}
function noiseBuffer(ctx: AudioContext, dur: number): AudioBuffer {
  const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  return buf;
}
function sfx(kind: 'fire' | 'hit' | 'kill' | 'powerup' | 'beep' | 'go' | 'finish', muted: boolean): void {
  if (muted) return;
  const ctx = audio(); if (!ctx) return;
  const t = ctx.currentTime;
  const master = ctx.createGain(); master.connect(ctx.destination);
  if (kind === 'fire') {
    const n = ctx.createBufferSource(); n.buffer = noiseBuffer(ctx, 0.12);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.35, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    n.connect(f).connect(g).connect(master); n.start(t);
    const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(160, t); o.frequency.exponentialRampToValueAtTime(60, t + 0.12);
    const g2 = ctx.createGain(); g2.gain.setValueAtTime(0.25, t); g2.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    o.connect(g2).connect(master); o.start(t); o.stop(t + 0.15);
  } else if (kind === 'hit') {
    const o = ctx.createOscillator(); o.type = 'square'; o.frequency.setValueAtTime(2200, t); o.frequency.exponentialRampToValueAtTime(900, t + 0.07);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.18, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
    o.connect(g).connect(master); o.start(t); o.stop(t + 0.09);
  } else if (kind === 'kill') {
    const n = ctx.createBufferSource(); n.buffer = noiseBuffer(ctx, 0.6);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(1200, t); f.frequency.exponentialRampToValueAtTime(120, t + 0.6);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.6, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.6);
    n.connect(f).connect(g).connect(master); n.start(t);
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(30, t + 0.5);
    const g2 = ctx.createGain(); g2.gain.setValueAtTime(0.5, t); g2.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
    o.connect(g2).connect(master); o.start(t); o.stop(t + 0.6);
  } else if (kind === 'powerup') {
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(600, t); o.frequency.exponentialRampToValueAtTime(1400, t + 0.18);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.2, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    o.connect(g).connect(master); o.start(t); o.stop(t + 0.25);
  } else if (kind === 'beep') {
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 660;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.25, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    o.connect(g).connect(master); o.start(t); o.stop(t + 0.2);
  } else if (kind === 'go') {
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 990;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.3, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
    o.connect(g).connect(master); o.start(t); o.stop(t + 0.5);
  } else {
    [523, 659, 784].forEach((f, i) => {
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f;
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t + i * 0.12); g.gain.exponentialRampToValueAtTime(0.25, t + i * 0.12 + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.12 + 0.9);
      o.connect(g).connect(master); o.start(t + i * 0.12); o.stop(t + i * 0.12 + 1);
    });
  }
}

// ─── Эффекты ────────────────────────────────────────────────────────────────────
interface P { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number; color: string; kind: 'spark' | 'smoke' | 'fire' }
interface Ring { x: number; y: number; r: number; max: number; life: number; color: string }
interface DmgText { x: number; y: number; life: number; max: number; text: string; color: string }
interface Fx { parts: P[]; rings: Ring[]; shake: number; flashes: Map<number, number>; texts: DmgText[]; lastSmoke: Map<number, number> }

function onEvent(fx: Fx, ev: TanksEvent, mode: string, muted: boolean): void {
  switch (ev.type) {
    case 'fire': {
      fx.flashes.set(ev.ownerId, 0.08);
      for (let i = 0; i < 5; i++) fx.parts.push({ x: ev.x, y: ev.y, vx: Math.cos(ev.angle + (Math.random() - 0.5)) * 220, vy: Math.sin(ev.angle + (Math.random() - 0.5)) * 220, life: 0.15, max: 0.15, size: 5, color: '#ffd166', kind: 'fire' });
      sfx('fire', muted); break;
    }
    case 'hit':
      for (let i = 0; i < 10; i++) { const a = Math.random() * Math.PI * 2, v = 120 + Math.random() * 240; fx.parts.push({ x: ev.x, y: ev.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.35, max: 0.35, size: 3, color: i % 2 ? '#ffe29a' : '#fff', kind: 'spark' }); }
      fx.rings.push({ x: ev.x, y: ev.y, r: 6, max: 26, life: 0.25, color: '#ffe29a' });
      fx.texts.push({ x: ev.x, y: ev.y - 30, life: 0.9, max: 0.9, text: `−${Math.round(ev.damage)}`, color: '#fff' });
      sfx('hit', muted); break;
    case 'kill': {
      for (let i = 0; i < 36; i++) { const a = Math.random() * Math.PI * 2, v = 60 + Math.random() * 320; fx.parts.push({ x: ev.x, y: ev.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.6 + Math.random() * 0.5, max: 1.1, size: 4 + Math.random() * 7, color: ['#ffb347', '#ff6b35', '#ffd166', '#7a8699'][i % 4], kind: i % 3 === 0 ? 'smoke' : 'fire' }); }
      fx.rings.push({ x: ev.x, y: ev.y, r: 10, max: 120, life: 0.55, color: '#ffb347' });
      fx.rings.push({ x: ev.x, y: ev.y, r: 4, max: 60, life: 0.35, color: '#ffffff' });
      fx.shake = Math.min(18, fx.shake + 14);
      sfx('kill', muted); break;
    }
    case 'shellLost':
      for (let i = 0; i < 4; i++) { const a = Math.random() * Math.PI * 2, v = 60 + Math.random() * 100; fx.parts.push({ x: ev.x, y: ev.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.25, max: 0.25, size: 2, color: '#cbd5e1', kind: 'spark' }); }
      break;
    case 'powerup:pick':
      fx.rings.push({ x: ev.x, y: ev.y, r: 8, max: 70, life: 0.45, color: ev.kind === 'repair' ? '#4ade80' : '#facc15' });
      sfx('powerup', muted); break;
    case 'powerup:spawn':
      fx.rings.push({ x: ev.x, y: ev.y, r: 40, max: 8, life: 0.5, color: '#ffffff' }); break;
    case 'respawn':
      fx.rings.push({ x: ev.x, y: ev.y, r: 60, max: 10, life: 0.6, color: '#7dd3fc' }); break;
    case 'countdown': sfx('beep', muted); break;
    case 'start': sfx('go', muted); break;
    case 'finish': sfx('finish', muted); break;
  }
}

// ─── Отрисовка ──────────────────────────────────────────────────────────────────

/** Параметры силуэта по классу: длина ствола, ширина корпуса, башня */
function classShape(tankId: string): { barrel: number; hullW: number; hullL: number; turret: number; barrelW: number } {
  switch (tankById(tankId)?.class) {
    case 'light': return { barrel: 1.25, hullW: 1.0, hullL: 1.75, turret: 0.5, barrelW: 0.14 };
    case 'heavy': return { barrel: 1.45, hullW: 1.4, hullL: 2.0, turret: 0.66, barrelW: 0.24 };
    case 'td': return { barrel: 2.1, hullW: 1.15, hullL: 1.85, turret: 0.5, barrelW: 0.13 };
    default: return { barrel: 1.5, hullW: 1.2, hullL: 1.9, turret: 0.58, barrelW: 0.18 };
  }
}

function drawTank(ctx: CanvasRenderingContext2D, p: any, color: string, flash: number, muzzle: number, t: number, elapsed = 0): void {
  const r = p.radius || 40;
  const sh = classShape(p.tankId);
  const hw = r * sh.hullW, hl = r * sh.hullL;
  ctx.save();
  ctx.translate(p.x, p.y);
  // тень
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath(); ctx.ellipse(4, 6, r * 1.05, r * 0.9, 0, 0, Math.PI * 2); ctx.fill();
  // ускорение — огненный след
  if (p.boost && p.boost > 0) {
    ctx.save(); ctx.rotate(p.angle + Math.PI);
    const g = ctx.createLinearGradient(0, 0, r * 1.8, 0); g.addColorStop(0, 'rgba(251,146,60,0.75)'); g.addColorStop(1, 'rgba(251,146,60,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(r * 0.6, -r * 0.5); ctx.lineTo(r * 1.8, 0); ctx.lineTo(r * 0.6, r * 0.5); ctx.closePath(); ctx.fill(); ctx.restore();
  }
  ctx.rotate(p.angle);
  // гусеницы
  ctx.fillStyle = '#0f141b';
  rr(ctx, -hl * 0.55, -hw * 0.78, hl * 1.1, hw * 0.3, 4); ctx.fill();
  rr(ctx, -hl * 0.55, hw * 0.48, hl * 1.1, hw * 0.3, 4); ctx.fill();
  // корпус
  const hull = ctx.createLinearGradient(0, -hw * 0.6, 0, hw * 0.6);
  hull.addColorStop(0, shade(color, 1.25)); hull.addColorStop(0.5, color); hull.addColorStop(1, shade(color, 0.65));
  ctx.fillStyle = hull;
  rr(ctx, -hl * 0.5, -hw * 0.54, hl, hw * 1.08, 6); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.lineWidth = 2; ctx.stroke();
  // «нос» корпуса — светлая полоса спереди
  ctx.fillStyle = 'rgba(255,255,255,0.14)'; rr(ctx, hl * 0.3, -hw * 0.4, hl * 0.16, hw * 0.8, 3); ctx.fill();
  // башня
  ctx.rotate(-p.angle); ctx.rotate(p.turret);
  const bl = r * sh.barrel, bw = r * sh.barrelW;
  ctx.fillStyle = '#1b2230'; rr(ctx, r * sh.turret * 0.6, -bw / 2, bl, bw, 3); ctx.fill();
  ctx.fillStyle = '#2a3343'; rr(ctx, r * sh.turret * 0.6 + bl - bw * 1.6, -bw * 0.9, bw * 1.6, bw * 1.8, 3); ctx.fill();
  const tr = r * sh.turret;
  const tur = ctx.createRadialGradient(-tr * 0.3, -tr * 0.3, 2, 0, 0, tr);
  tur.addColorStop(0, shade(color, 1.45)); tur.addColorStop(1, shade(color, 0.8));
  ctx.fillStyle = tur; ctx.beginPath(); ctx.arc(0, 0, tr, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.beginPath(); ctx.arc(-tr * 0.3, -tr * 0.3, tr * 0.22, 0, Math.PI * 2); ctx.fill();
  // вспышка выстрела
  if (muzzle > 0) {
    const k = muzzle / 0.08;
    ctx.fillStyle = `rgba(255,220,120,${k})`;
    const tip = r * sh.turret * 0.6 + bl;
    ctx.beginPath(); ctx.moveTo(tip, 0); ctx.lineTo(tip + 40 * k, -14 * k); ctx.lineTo(tip + 52 * k, 0); ctx.lineTo(tip + 40 * k, 14 * k); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
  // вспышка попадания
  if (flash > 0) {
    ctx.save(); ctx.translate(p.x, p.y); ctx.fillStyle = `rgba(255,255,255,${Math.min(0.8, flash / 0.18 * 0.8)})`;
    ctx.beginPath(); ctx.arc(0, 0, r * 1.15, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  }
  // щит возрождения
  if (p.shield && p.shield > elapsed) {
    const pulse = 0.5 + 0.5 * Math.sin(t / 160);
    ctx.save(); ctx.strokeStyle = `rgba(125,211,252,${0.5 + 0.4 * pulse})`; ctx.lineWidth = 3; ctx.setLineDash([10, 8]); ctx.lineDashOffset = -t / 30;
    ctx.beginPath(); ctx.arc(p.x, p.y, r * 1.45, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = `rgba(125,211,252,${0.08 + 0.08 * pulse})`; ctx.fill(); ctx.restore();
  }
}

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function shade(hex: string, k: number): string {
  const m = hex.match(/^#([0-9a-f]{6})$/i); if (!m) return hex;
  const n = parseInt(m[1], 16); const f = (v: number) => Math.max(0, Math.min(255, Math.round(v * k)));
  return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

function lerp(a: number, b: number, t: number): number { return a + (b - a) * t; }
function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return a + d * t;
}

// ─── Экран ──────────────────────────────────────────────────────────────────────

export function TanksTvScreen({ room, sfxMuted }: { room: any; sfxMuted: boolean }) {
  const cur = useSyncExternalStore(tanksFeed.subscribe, tanksFeed.get);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fxRef = useRef<Fx>({ parts: [], rings: [], shake: 0, flashes: new Map(), texts: [], lastSmoke: new Map() });
  const muteRef = useRef(sfxMuted); muteRef.current = sfxMuted;
  const roomRef = useRef(room); roomRef.current = room;
  const [countdown, setCountdown] = useState<number | null>(null);
  const [banner, setBanner] = useState<{ text: string; color: string; at: number } | null>(null);

  // события → эффекты и звук
  useEffect(() => {
    const id = setInterval(() => {
      const evs = tanksFeed.drain();
      if (!evs.length) return;
      const mode = tanksFeed.get()?.settings?.mode || 'ffa';
      for (const ev of evs) {
        onEvent(fxRef.current, ev, mode, muteRef.current);
        if (ev.type === 'kill') setBanner({ text: ev.killerName ? `${ev.killerName} уничтожил ${ev.victimName}` : `${ev.victimName} уничтожен`, color: ev.killerName ? (tankColor({ team: '', id: 0 }, mode) && '#facc15') : '#94a3b8', at: Date.now() });
      }
    }, 30);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    if (cur?.status === 'countdown') setCountdown(Math.ceil(cur.countdownLeft)); else setCountdown(null);
  }, [cur?.countdownLeft, cur?.status]);

  useLayoutEffect(() => {
    const canvas = canvasRef.current; if (!canvas) return;
    const ctx = canvas.getContext('2d'); if (!ctx) return;
    let raf = 0;
    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.floor(window.innerWidth * dpr); canvas.height = Math.floor(window.innerHeight * dpr);
    };
    resize();
    window.addEventListener('resize', resize);
    let last = performance.now();
    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      const fx = fxRef.current;
      const W = canvas.width, H = canvas.height;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      // поле арены: 16:9, отступы под HUD
      const s = Math.min(W / (ARENA_W + 500), H / (ARENA_H + 190));
      const ox = (W - ARENA_W * s) / 2, oy = (H - ARENA_H * s) / 2 + 18 * dpr;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#070a10'; ctx.fillRect(0, 0, W, H);
      // фон-виньетка
      const bg = ctx.createRadialGradient(W / 2, H / 2, H * 0.2, W / 2, H / 2, H * 0.95);
      bg.addColorStop(0, '#121a28'); bg.addColorStop(1, '#070a10'); ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
      // тряска
      let shx = 0, shy = 0;
      if (fx.shake > 0.2) { shx = (Math.random() - 0.5) * fx.shake * dpr; shy = (Math.random() - 0.5) * fx.shake * dpr; fx.shake *= Math.pow(0.02, dt); }
      ctx.setTransform(s, 0, 0, s, ox + shx, oy + shy);
      const { a, b, alpha } = tanksFeed.pair(now - RENDER_DELAY_MS);
      const g = b?.g || a?.g;
      // поле — в палитре карты
      const th = g ? mapTheme(g.map?.id) : mapTheme(0);
      ctx.fillStyle = th.floor; ctx.fillRect(0, 0, ARENA_W, ARENA_H);
      ctx.strokeStyle = 'rgba(255,255,255,0.045)'; ctx.lineWidth = 1 / s;
      for (let x = 0; x <= ARENA_W; x += 80) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, ARENA_H); ctx.stroke(); }
      for (let y = 0; y <= ARENA_H; y += 80) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(ARENA_W, y); ctx.stroke(); }
      // мягкие пятна на полу
      const floor = ctx.createRadialGradient(ARENA_W / 2, ARENA_H / 2, 50, ARENA_W / 2, ARENA_H / 2, ARENA_W * 0.6);
      floor.addColorStop(0, th.accent + '14'); floor.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = floor; ctx.fillRect(0, 0, ARENA_W, ARENA_H);
      // рамка арены — цветом темы
      ctx.strokeStyle = th.accent; ctx.lineWidth = 6; ctx.shadowColor = th.accent; ctx.shadowBlur = 24; ctx.strokeRect(3, 3, ARENA_W - 6, ARENA_H - 6); ctx.shadowBlur = 0;
      if (!g) { raf = requestAnimationFrame(frame); return; }
      const t = alpha;
      // препятствия
      for (const o of g.obstacles || []) {
        ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.fillRect(o.x + 6, o.y + 8, o.w, o.h);
        const og = ctx.createLinearGradient(o.x, o.y, o.x, o.y + o.h); og.addColorStop(0, th.wallTop); og.addColorStop(1, th.wall);
        ctx.fillStyle = og; ctx.fillRect(o.x, o.y, o.w, o.h);
        ctx.strokeStyle = th.wallEdge; ctx.lineWidth = 3; ctx.strokeRect(o.x + 1.5, o.y + 1.5, o.w - 3, o.h - 3);
        ctx.fillStyle = 'rgba(255,255,255,0.14)'; ctx.fillRect(o.x + 3, o.y + 3, o.w - 6, 6);
        ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 2;
        for (let x = o.x + 40; x < o.x + o.w; x += 40) { ctx.beginPath(); ctx.moveTo(x, o.y + 4); ctx.lineTo(x, o.y + o.h - 4); ctx.stroke(); }
      }
      // бонусы
      for (const pu of g.powerups || []) {
        const pulse = 0.5 + 0.5 * Math.sin(now / 180 + pu.id);
        const col = pu.kind === 'repair' ? '#4ade80' : '#facc15';
        ctx.save(); ctx.translate(pu.x, pu.y);
        ctx.shadowColor = col; ctx.shadowBlur = 18 + 10 * pulse;
        ctx.fillStyle = col; ctx.globalAlpha = 0.18 + 0.12 * pulse; ctx.beginPath(); ctx.arc(0, 0, 26, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1; ctx.beginPath(); ctx.arc(0, 0, 14, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0;
        ctx.fillStyle = '#0b1220';
        if (pu.kind === 'repair') { ctx.fillRect(-8, -2.5, 16, 5); ctx.fillRect(-2.5, -8, 5, 16); }
        else { ctx.beginPath(); ctx.moveTo(2, -9); ctx.lineTo(-6, 1); ctx.lineTo(-1, 1); ctx.lineTo(-2, 9); ctx.lineTo(6, -1); ctx.lineTo(1, -1); ctx.closePath(); ctx.fill(); }
        ctx.restore();
      }
      // снаряды
      const shellPrev = new Map<number, { x: number; y: number }>();
      for (const s0 of a?.g?.shells || []) shellPrev.set(s0.id, s0);
      for (const sh of g.shells || []) {
        const p0 = shellPrev.get(sh.id);
        const x = p0 ? lerp(p0.x, sh.x, t) : sh.x, y = p0 ? lerp(p0.y, sh.y, t) : sh.y;
        const len = 26;
        const tr = ctx.createLinearGradient(x - sh.vx / Math.hypot(sh.vx, sh.vy) * len, y - sh.vy / Math.hypot(sh.vx, sh.vy) * len, x, y);
        tr.addColorStop(0, 'rgba(255,200,80,0)'); tr.addColorStop(1, 'rgba(255,200,80,0.9)');
        ctx.strokeStyle = tr; ctx.lineWidth = 4; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(x - sh.vx / Math.hypot(sh.vx, sh.vy) * len, y - sh.vy / Math.hypot(sh.vx, sh.vy) * len); ctx.lineTo(x, y); ctx.stroke();
        ctx.shadowColor = '#ffd166'; ctx.shadowBlur = 14; ctx.fillStyle = '#fff3c4'; ctx.beginPath(); ctx.arc(x, y, 4.5, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0;
      }
      // танки: сначала мёртвые (обломки), затем живые
      const prevById = new Map<number, any>(); for (const p of a?.g?.players || []) prevById.set(p.id, p);
      const mode = g.settings?.mode || 'ffa';
      const players: any[] = g.players || [];
      for (const p of players) {
        const color = tankColor(p, mode);
        const q = prevById.get(p.id);
        const pp = { ...p, x: q && q.alive && p.alive ? lerp(q.x, p.x, t) : p.x, y: q && q.alive && p.alive ? lerp(q.y, p.y, t) : p.y, angle: q ? lerpAngle(q.angle, p.angle, t) : p.angle, turret: q ? lerpAngle(q.turret, p.turret, t) : p.turret };
        if (!p.alive) {
          // остов: обгоревший корпус с тонким дымом и отсчётом возрождения
          ctx.save(); ctx.translate(pp.x, pp.y); ctx.rotate(pp.angle); ctx.fillStyle = '#1a1f28';
          rr(ctx, -p.radius * 0.9, -p.radius * 0.6, p.radius * 1.8, p.radius * 1.2, 6); ctx.fill();
          ctx.strokeStyle = 'rgba(255,120,60,0.35)'; ctx.lineWidth = 2; ctx.stroke();
          ctx.fillStyle = '#0d1016'; ctx.beginPath(); ctx.arc(0, 0, p.radius * 0.5, 0, Math.PI * 2); ctx.fill(); ctx.restore();
          const lastS = fx.lastSmoke.get(p.id) || 0;
          if (now - lastS > 260) { fx.lastSmoke.set(p.id, now); fx.parts.push({ x: pp.x + (Math.random() - 0.5) * 20, y: pp.y, vx: 0, vy: -30 - Math.random() * 20, life: 1.4, max: 1.4, size: 10, color: '#555', kind: 'smoke' }); }
          if (p.respawnIn > 0) {
            ctx.font = `800 ${Math.round(p.radius * 0.8)}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillText(String(Math.ceil(p.respawnIn)), pp.x + 2, pp.y + 2);
            ctx.fillStyle = '#fbbf24'; ctx.fillText(String(Math.ceil(p.respawnIn)), pp.x, pp.y);
          }
          continue;
        }
        // дым у повреждённой машины (< 35 % HP)
        if (p.hp / p.maxHp < 0.35) {
          const lastS = fx.lastSmoke.get(p.id) || 0;
          if (now - lastS > 180) { fx.lastSmoke.set(p.id, now); fx.parts.push({ x: pp.x + (Math.random() - 0.5) * 24, y: pp.y, vx: 0, vy: -40 - Math.random() * 30, life: 1.1, max: 1.1, size: 9, color: '#666', kind: 'smoke' }); }
        }
        drawTank(ctx, pp, color, p.flash || 0, fx.flashes.get(p.userId) || 0, now, g.elapsed || 0);
        for (const [k, v] of fx.flashes) { const nv = v - dt; if (nv <= 0) fx.flashes.delete(k); else fx.flashes.set(k, nv); }
        // имя и полоска HP
        const r = p.radius || 40;
        ctx.font = `700 ${Math.max(14, r * 0.5)}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
        ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillText(p.nickname, pp.x + 1, pp.y - r - 15);
        ctx.fillStyle = color; ctx.fillText(p.nickname, pp.x, pp.y - r - 16);
        const bw = r * 2.4, bh = 7, frac = Math.max(0, Math.min(1, p.hp / p.maxHp));
        ctx.fillStyle = 'rgba(0,0,0,0.6)'; rr(ctx, pp.x - bw / 2, pp.y - r - 12, bw, bh, 3.5); ctx.fill();
        const hg = ctx.createLinearGradient(pp.x - bw / 2, 0, pp.x + bw / 2, 0);
        hg.addColorStop(0, frac > 0.5 ? '#4ade80' : '#facc15'); hg.addColorStop(1, frac > 0.5 ? '#22c55e' : frac > 0.25 ? '#f59e0b' : '#ef4444');
        ctx.fillStyle = hg; if (frac > 0) { rr(ctx, pp.x - bw / 2, pp.y - r - 12, Math.max(bh, bw * frac), bh, 3.5); ctx.fill(); }
      }
      // эффекты
      for (let i = fx.parts.length - 1; i >= 0; i--) {
        const p = fx.parts[i]; p.life -= dt; if (p.life <= 0) { fx.parts.splice(i, 1); continue; }
        p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= Math.pow(0.1, dt); p.vy *= Math.pow(0.1, dt);
        const k = p.life / p.max;
        if (p.kind === 'smoke') { ctx.fillStyle = `rgba(120,130,150,${k * 0.45})`; ctx.beginPath(); ctx.arc(p.x, p.y - (1 - k) * 30, p.size * (1 + (1 - k) * 1.5), 0, Math.PI * 2); ctx.fill(); }
        else { ctx.globalAlpha = k; ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (p.kind === 'fire' ? k : 1), 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1; }
      }
      for (let i = fx.rings.length - 1; i >= 0; i--) {
        const rg = fx.rings[i]; rg.life -= dt; if (rg.life <= 0) { fx.rings.splice(i, 1); continue; }
        const k = 1 - rg.life / 0.55; const rad = rg.max > rg.r ? lerp(rg.r, rg.max, Math.min(1, k)) : lerp(rg.r, rg.max, Math.min(1, k));
        ctx.strokeStyle = rg.color; ctx.globalAlpha = Math.max(0, rg.life / 0.55); ctx.lineWidth = 4 * (rg.life / 0.55) + 1;
        ctx.beginPath(); ctx.arc(rg.x, rg.y, rad, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1;
      }
      for (let i = fx.texts.length - 1; i >= 0; i--) {
        const tx = fx.texts[i]; tx.life -= dt; if (tx.life <= 0) { fx.texts.splice(i, 1); continue; }
        const k = tx.life / tx.max;
        ctx.globalAlpha = Math.min(1, k * 2); ctx.font = `900 ${Math.round(26 + (1 - k) * 8)}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.strokeText(tx.text, tx.x, tx.y - (1 - k) * 40);
        ctx.fillStyle = tx.color; ctx.fillText(tx.text, tx.x, tx.y - (1 - k) * 40); ctx.globalAlpha = 1;
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', resize); };
  }, []);

  const players = cur?.players || [];
  const mode = cur?.settings?.mode || 'ffa';
  const sorted = [...players].sort((x, y) => y.kills - x.kills || (y.hp / y.maxHp) - (x.hp / x.maxHp));
  const leader = sorted[0];
  const status = cur?.status;
  const roomName = roomRef.current?.name || roomRef.current?.title;

  return (
    <div className="tanks-tv" style={{ position: 'fixed', inset: 0, color: '#e8ecf5', fontFamily: FONT, overflow: 'hidden' }}>
      <canvas ref={canvasRef} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' }} />
      {/* верх: таймер и режим */}
      <div style={{ position: 'absolute', top: 14, left: '50%', transform: 'translateX(-50%)', display: 'flex', alignItems: 'center', gap: 14 }}>
        <div className="lg lg--quiet" style={{ padding: '8px 22px', borderRadius: 999, border: '1px solid rgba(255,255,255,0.14)', background: 'rgba(10,14,22,0.6)', fontSize: 30, fontWeight: 800, fontVariantNumeric: 'tabular-nums', color: (cur?.timeLeft ?? 99) <= 10 && status === 'playing' ? '#f87171' : '#fff' }}>
          {status === 'countdown' ? 'Подготовка' : fmtTime(cur?.timeLeft ?? 0)}
        </div>
        <div style={{ fontSize: 16, opacity: 0.75 }}>{mode === 'teams' ? 'Команды' : 'Каждый за себя'} · {cur?.map?.name || ''}{roomName ? ` · ${roomName}` : ''}</div>
      </div>
      {/* лента убийств */}
      <div style={{ position: 'absolute', top: 70, left: 18, display: 'flex', flexDirection: 'column', gap: 6 }}>
        {(cur?.killFeed || []).slice(0, 4).map((k: any, i: number) => {
          const kp = players.find(p => p.userId === k.killerId), vp = players.find(p => p.userId === k.victimId);
          return (
            <div key={k.id} className="lg lg--quiet" style={{ padding: '7px 14px', borderRadius: 10, background: 'rgba(10,14,22,0.75)', border: '1px solid rgba(255,255,255,0.14)', fontSize: 17, opacity: 1 - i * 0.2, display: 'flex', gap: 8, alignItems: 'center', alignSelf: 'flex-start' }}>
              <span style={{ color: kp ? tankColor(kp, mode) : '#94a3b8', fontWeight: 700 }}>{k.killerName || 'Поле боя'}</span>
              <span style={{ opacity: 0.6 }}>уничтожил</span>
              <span style={{ color: vp ? tankColor(vp, mode) : '#94a3b8', fontWeight: 700 }}>{k.victimName}</span>
            </div>
          );
        })}
      </div>
      {/* таблица */}
      <div className="lg lg--quiet" style={{ position: 'absolute', top: 70, right: 12, padding: 10, borderRadius: 14, background: 'rgba(10,14,22,0.78)', border: '1px solid rgba(255,255,255,0.14)', minWidth: 214 }}>
        <div style={{ fontSize: 13, opacity: 0.6, marginBottom: 6, letterSpacing: 1 }}>ТАБЛИЦА · K / D</div>
        {sorted.map((p: any) => {
          const def = tankById(p.tankId);
          return (
            <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '4px 0', opacity: p.alive ? 1 : 0.55 }}>
              <span style={{ width: 10, height: 10, borderRadius: 3, background: tankColor(p, mode), boxShadow: p.id === leader?.id ? '0 0 10px #facc15' : 'none' }} />
              <span style={{ flex: 1, fontWeight: 700, fontSize: 17, whiteSpace: 'nowrap' }}>{p.id === leader?.id ? '👑 ' : ''}{p.nickname}</span>
              <span style={{ opacity: 0.6, fontSize: 13 }}>{def?.name || p.tankId}</span>
              <span style={{ fontVariantNumeric: 'tabular-nums', fontSize: 17, width: 56, textAlign: 'right' }}>{p.kills} / {p.deaths}</span>
            </div>
          );
        })}
      </div>
      {/* баннер убийства */}
      {banner && Date.now() - banner.at < 2200 && (
        <div key={banner.at} style={{ position: 'absolute', top: 120, left: '50%', transform: 'translateX(-50%)', padding: '10px 26px', borderRadius: 999, background: 'rgba(10,14,22,0.78)', border: '1px solid rgba(250,204,21,0.4)', fontSize: 22, fontWeight: 800, color: banner.color, whiteSpace: 'nowrap', animation: 'tanks-banner 2.2s ease-out both' }}>
          💥 {banner.text}
          <style>{`@keyframes tanks-banner{from{transform:translate(-50%,-16px);opacity:0}12%{transform:translate(-50%,0);opacity:1}80%{opacity:1}to{opacity:0}}`}</style>
        </div>
      )}
      {/* разведка: карта и игроки на точках перед боем */}
      {status === 'countdown' && cur && (
        <div className="lg lg--quiet" style={{ position: 'absolute', right: 12, top: 300, width: 214, padding: 12, borderRadius: 14, background: 'rgba(10,14,22,0.8)', border: '1px solid rgba(255,255,255,0.14)' }}>
          <div style={{ fontSize: 12, opacity: 0.6, letterSpacing: 1 }}>РАЗВЕДКА · КАРТА</div>
          <div style={{ fontFamily: 'var(--tv-font-display, Georgia), serif', fontSize: 24, marginTop: 2 }}>{cur.map?.name}</div>
          <div style={{ fontSize: 13, opacity: 0.75, marginTop: 4, lineHeight: 1.4 }}>{mapSummary(cur.map?.id ?? 0).hint}</div>
          <div style={{ fontSize: 12, opacity: 0.7, marginTop: 8, display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span><span style={{ color: '#4ade80' }}>●</span> аптечка +35 %</span>
            <span><span style={{ color: '#facc15' }}>●</span> ускорение ×1,45</span>
            <span><span style={{ color: '#7dd3fc' }}>◌</span> защита 2,5 с после возрождения</span>
          </div>
        </div>
      )}
      {/* отсчёт */}
      {countdown != null && countdown > 0 && (
        <div key={countdown} style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
          <div style={{ fontSize: 220, fontWeight: 900, color: '#fff', textShadow: '0 0 60px rgba(59,130,246,0.9)', animation: 'tanks-count 1s ease-out both' }}>{countdown}</div>
          <style>{`@keyframes tanks-count{from{transform:scale(1.6);opacity:0}30%{opacity:1}to{transform:scale(1);opacity:0.15}}`}</style>
        </div>
      )}
      {/* старт */}
      {status === 'playing' && (cur?.elapsed ?? 99) < 1.6 && (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
          <div style={{ fontSize: 110, fontWeight: 900, color: '#facc15', textShadow: '0 0 50px rgba(250,204,21,0.8)', animation: 'tanks-go 1.6s ease-out both' }}>БОЙ!</div>
          <style>{`@keyframes tanks-go{from{transform:scale(0.4);opacity:0}25%{transform:scale(1.1);opacity:1}to{transform:scale(1.3);opacity:0}}`}</style>
        </div>
      )}
      {/* итоги */}
      {status === 'finished' && (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(4,7,12,0.55)' }}>
          <div className="lg" style={{ padding: '28px 40px', borderRadius: 22, background: 'rgba(10,14,22,0.8)', border: '1px solid rgba(255,255,255,0.16)', minWidth: 520, textAlign: 'center' }}>
            <div style={{ fontFamily: 'var(--tv-font-display, Georgia), serif', fontSize: 40, marginBottom: 12 }}>Бой окончен</div>
            {mode === 'teams' && (
              <div style={{ fontSize: 22, color: cur?.result?.winnerTeam === 'red' ? '#ef4444' : cur?.result?.winnerTeam === 'blue' ? '#3b82f6' : '#facc15', fontWeight: 800, marginBottom: 10 }}>
                {cur?.result?.winnerTeam ? (cur.result.winnerTeam === 'red' ? 'Победила Красная команда' : 'Победила Синяя команда') : 'Ничья между командами'}
              </div>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr repeat(3, auto)', gap: '6px 18px', alignItems: 'center', fontSize: 20, marginTop: 8, textAlign: 'left' }}>
              <span style={{ opacity: 0.5, fontSize: 13 }}>#</span><span style={{ opacity: 0.5, fontSize: 13 }}>Игрок</span><span style={{ opacity: 0.5, fontSize: 13 }}>Уничтожено</span><span style={{ opacity: 0.5, fontSize: 13 }}>Смертей</span><span style={{ opacity: 0.5, fontSize: 13 }}>Урон</span>
              {sorted.map((p: any, i: number) => (
                <React.Fragment key={p.id}>
                  <span style={{ fontSize: 24 }}>{['🥇', '🥈', '🥉'][i] || `${i + 1}.`}</span>
                  <span style={{ color: tankColor(p, mode), fontWeight: 800 }}>{p.nickname} <span style={{ opacity: 0.55, fontWeight: 400, fontSize: 14 }}>{tankById(p.tankId)?.name}</span></span>
                  <span style={{ fontVariantNumeric: 'tabular-nums' }}>{p.kills}</span>
                  <span style={{ fontVariantNumeric: 'tabular-nums' }}>{p.deaths}</span>
                  <span style={{ fontVariantNumeric: 'tabular-nums' }}>{p.dmg ?? 0}</span>
                </React.Fragment>
              ))}
            </div>
          </div>
        </div>
      )}
      {!cur && <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 28, opacity: 0.7 }}>Ожидание боя…</div>}
    </div>
  );
}

export const TANKS_TV_STYLE = {} as CSSProperties;
