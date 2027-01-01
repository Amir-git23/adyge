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
import { mapSummary } from '../../../shared/src/tanks/mapPreview';
import { paintArena, mapTheme, mapLights, withAlpha, SCENE, MARGIN_X, MARGIN_Y, type MapLight } from '../../../shared/src/tanks/mapArt';
import { drawTankModel, drawTankShadow, TANK_DESIGNS } from '../../../shared/src/tanks/models';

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
interface Ambient { x: number; y: number; vx: number; vy: number; s: number; a: number; ph: number }
interface TrackMark { x: number; y: number; a: number; life: number }
interface Fx { parts: P[]; rings: Ring[]; shake: number; flashes: Map<number, number>; texts: DmgText[]; lastSmoke: Map<number, number>; ambient: Ambient[]; ambientKind: string; tracks: TrackMark[]; lastTrack: Map<number, { x: number; y: number }> }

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

/** Машина на поле: тень, след ускорения, модель по её дизайну, вспышки и щит возрождения */
function drawTank(ctx: CanvasRenderingContext2D, p: any, color: string, flash: number, muzzle: number, t: number, elapsed: number): void {
  const r = p.radius || 40;
  ctx.save();
  ctx.translate(p.x, p.y);
  drawTankShadow(ctx, r, p.angle);
  // ускорение — огненный след за кормой
  if (p.boost && p.boost > elapsed) {
    ctx.save(); ctx.rotate(p.angle + Math.PI);
    const flick = 0.8 + 0.2 * Math.sin(t / 40);
    const g = ctx.createLinearGradient(0, 0, r * 2.2, 0); g.addColorStop(0, `rgba(251,146,60,${0.8 * flick})`); g.addColorStop(0.5, `rgba(251,113,133,${0.4 * flick})`); g.addColorStop(1, 'rgba(251,146,60,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(r * 0.8, -r * 0.45); ctx.lineTo(r * 2.3, 0); ctx.lineTo(r * 0.8, r * 0.45); ctx.closePath(); ctx.fill();
    ctx.fillStyle = `rgba(255,255,255,${0.35 * flick})`; ctx.beginPath(); ctx.moveTo(r * 0.8, -r * 0.18); ctx.lineTo(r * 1.5, 0); ctx.lineTo(r * 0.8, r * 0.18); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  const tip = drawTankModel(ctx, p.tankId, r, p.angle, p.turret, color, { t, detail: 1 });
  // вспышка выстрела на кончике ствола
  if (muzzle > 0) {
    const k = muzzle / 0.08;
    ctx.save(); ctx.rotate(p.turret);
    const grd = ctx.createRadialGradient(tip, 0, 2, tip, 0, 46 * k);
    grd.addColorStop(0, `rgba(255,255,230,${k})`); grd.addColorStop(0.4, `rgba(255,200,90,${0.8 * k})`); grd.addColorStop(1, 'rgba(255,150,60,0)');
    ctx.fillStyle = grd; ctx.beginPath(); ctx.arc(tip, 0, 46 * k, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = `rgba(255,230,150,${k})`;
    ctx.beginPath(); ctx.moveTo(tip, 0); ctx.lineTo(tip + 34 * k, -13 * k); ctx.lineTo(tip + 54 * k, 0); ctx.lineTo(tip + 34 * k, 13 * k); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  ctx.restore();
  // вспышка попадания
  if (flash > 0) {
    ctx.save(); ctx.translate(p.x, p.y); ctx.fillStyle = `rgba(255,255,255,${Math.min(0.7, flash / 0.18 * 0.7)})`;
    ctx.beginPath(); ctx.arc(0, 0, r * 1.15, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  }
  // щит возрождения
  if (p.shield && p.shield > elapsed) {
    const pulse = 0.5 + 0.5 * Math.sin(t / 160);
    ctx.save(); ctx.strokeStyle = `rgba(125,211,252,${0.55 + 0.4 * pulse})`; ctx.lineWidth = 3; ctx.setLineDash([10, 8]); ctx.lineDashOffset = -t / 30;
    ctx.beginPath(); ctx.arc(p.x, p.y, r * 1.45, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = `rgba(125,211,252,${0.08 + 0.08 * pulse})`; ctx.fill();
    ctx.strokeStyle = `rgba(255,255,255,${0.12 + 0.2 * pulse})`; ctx.lineWidth = 8; ctx.setLineDash([]); ctx.stroke(); ctx.restore();
  }
}

/** «Погода» над ареной: снег, пыль, угли, листья или дымка — по теме карты */
function seedAmbient(fx: Fx, kind: string): void {
  fx.ambientKind = kind; fx.ambient = [];
  const n = kind === 'snow' ? 90 : kind === 'ember' ? 40 : kind === 'leaf' ? 34 : kind === 'dust' ? 60 : 44;
  for (let i = 0; i < n; i++) fx.ambient.push({ x: Math.random() * ARENA_W, y: Math.random() * ARENA_H, vx: 0, vy: 0, s: 1 + Math.random() * 2.2, a: 0.25 + Math.random() * 0.5, ph: Math.random() * 6.28 });
}

function drawAmbient(ctx: CanvasRenderingContext2D, fx: Fx, kind: string, color: string, dt: number, now: number, lights: MapLight[]): void {
  for (const p of fx.ambient) {
    switch (kind) {
      case 'snow': p.x += (28 + Math.sin(now / 900 + p.ph) * 18) * dt; p.y += (55 + p.s * 16) * dt; if (p.y > ARENA_H + 10) { p.y = -10; p.x = Math.random() * ARENA_W; } if (p.x > ARENA_W + 10) p.x = -10; break;
      case 'ember': p.y -= (26 + p.s * 10) * dt; p.x += Math.sin(now / 500 + p.ph) * 14 * dt; if (p.y < -10) { const L = lights[Math.floor(Math.random() * lights.length)] || { x: ARENA_W / 2, y: ARENA_H / 2 }; p.x = L.x + (Math.random() - 0.5) * 60; p.y = L.y + (Math.random() - 0.5) * 30; } break;
      case 'leaf': p.x += (22 + Math.sin(now / 700 + p.ph) * 26) * dt; p.y += (24 + Math.cos(now / 500 + p.ph) * 14) * dt; if (p.y > ARENA_H + 10 || p.x > ARENA_W + 10) { p.y = -10; p.x = Math.random() * ARENA_W; } break;
      default: p.x += (kind === 'dust' ? 16 : 5) * dt + Math.sin(now / 1500 + p.ph) * 6 * dt; p.y += Math.cos(now / 1700 + p.ph) * 5 * dt; if (p.x > ARENA_W + 10) p.x = -10;
    }
    const tw = 0.6 + 0.4 * Math.sin(now / 300 + p.ph * 3);
    ctx.globalAlpha = p.a * tw * (kind === 'haze' ? 0.35 : 1);
    ctx.fillStyle = color;
    if (kind === 'leaf') { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(now / 400 + p.ph); ctx.beginPath(); ctx.ellipse(0, 0, p.s * 2.4, p.s * 1.1, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore(); }
    else { ctx.beginPath(); ctx.arc(p.x, p.y, kind === 'haze' ? p.s * 6 : kind === 'ember' ? p.s * 1.1 : p.s, 0, Math.PI * 2); ctx.fill(); }
  }
  ctx.globalAlpha = 1;
}

const rrf = rr;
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
  const layerRef = useRef<{ key: string; canvas: HTMLCanvasElement } | null>(null);
  const fxRef = useRef<Fx>({ parts: [], rings: [], shake: 0, flashes: new Map(), texts: [], lastSmoke: new Map(), ambient: [], ambientKind: '', tracks: [], lastTrack: new Map() });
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
      // тряска экрана
      let shx = 0, shy = 0;
      if (fx.shake > 0.2) { shx = (Math.random() - 0.5) * fx.shake * dpr; shy = (Math.random() - 0.5) * fx.shake * dpr; fx.shake *= Math.pow(0.02, dt); }
      const { a, b, alpha } = tanksFeed.pair(now - RENDER_DELAY_MS);
      const g = b?.g || a?.g;
      const mapId = Number(g?.map?.id ?? 0) || 0;
      const th = mapTheme(mapId);
      // фон-виньетка в тонах карты
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const bg = ctx.createRadialGradient(W / 2, H / 2, H * 0.2, W / 2, H / 2, H * 0.95);
      bg.addColorStop(0, th.sky[0]); bg.addColorStop(1, th.sky[1]); ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
      // земля, пол, стены и препятствия рисуются один раз на карту и масштаб — в отдельный слой
      const key = `${mapId}|${s.toFixed(4)}`;
      if (!layerRef.current || layerRef.current.key !== key) {
        const cv = document.createElement('canvas');
        cv.width = Math.ceil(SCENE.w * s); cv.height = Math.ceil(SCENE.h * s);
        const lc = cv.getContext('2d');
        if (lc) { lc.setTransform(s, 0, 0, s, MARGIN_X * s, MARGIN_Y * s); paintArena(lc, mapId, { detail: s >= 0.8 ? 2 : 1 }); }
        layerRef.current = { key, canvas: cv };
      }
      if (fx.ambientKind !== th.particle) seedAmbient(fx, th.particle);
      ctx.drawImage(layerRef.current.canvas, ox - MARGIN_X * s + shx, oy - MARGIN_Y * s + shy);
      ctx.setTransform(s, 0, 0, s, ox + shx, oy + shy);
      if (!g) { raf = requestAnimationFrame(frame); return; }
      const t = alpha;
      // мерцающие источники света: факелы, окна, фонари
      const lights = mapLights(mapId);
      ctx.globalCompositeOperation = 'lighter';
      lights.forEach((L, i) => {
        const k = L.flicker ? 0.17 + 0.05 * Math.sin(now / 90 + i * 1.7) + 0.03 * Math.sin(now / 37 + i) : 0.10;
        const lg = ctx.createRadialGradient(L.x, L.y, 10, L.x, L.y, L.r);
        lg.addColorStop(0, th.light + k.toFixed(3) + ')'); lg.addColorStop(1, th.light + '0)');
        ctx.fillStyle = lg; ctx.fillRect(L.x - L.r, L.y - L.r, L.r * 2, L.r * 2);
      });
      ctx.globalCompositeOperation = 'source-over';
      // бонусы: аптечка и ускорение покачиваются и светятся
      for (const pu of g.powerups || []) {
        const pulse = 0.5 + 0.5 * Math.sin(now / 180 + pu.id);
        const bob = Math.sin(now / 320 + pu.id) * 3;
        const col = pu.kind === 'repair' ? '#4ade80' : '#facc15';
        ctx.save(); ctx.translate(pu.x, pu.y);
        ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(0, 10, 16, 6, 0, 0, Math.PI * 2); ctx.fill();
        ctx.translate(0, bob);
        ctx.shadowColor = col; ctx.shadowBlur = 20 + 12 * pulse;
        ctx.fillStyle = col; ctx.globalAlpha = 0.2 + 0.12 * pulse; ctx.beginPath(); ctx.arc(0, 0, 28, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
        if (pu.kind === 'repair') { rrf(ctx, -13, -13, 26, 26, 6); ctx.fillStyle = '#166534'; ctx.fill(); ctx.shadowBlur = 0; ctx.strokeStyle = col; ctx.lineWidth = 2.5; ctx.stroke(); ctx.fillStyle = '#dcfce7'; ctx.fillRect(-8, -3, 16, 6); ctx.fillRect(-3, -8, 6, 16); }
        else { ctx.beginPath(); ctx.moveTo(0, -16); ctx.lineTo(16, 0); ctx.lineTo(0, 16); ctx.lineTo(-16, 0); ctx.closePath(); ctx.fillStyle = '#713f12'; ctx.fill(); ctx.shadowBlur = 0; ctx.strokeStyle = col; ctx.lineWidth = 2.5; ctx.stroke(); ctx.fillStyle = '#fef08a'; ctx.beginPath(); ctx.moveTo(2, -10); ctx.lineTo(-7, 1); ctx.lineTo(-1, 1); ctx.lineTo(-2, 10); ctx.lineTo(7, -1); ctx.lineTo(1, -1); ctx.closePath(); ctx.fill(); }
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
      // следы гусениц: пара меток через каждые 26 единиц пути, медленно тают
      for (const p of players) {
        if (!p.alive) continue;
        const lt = fx.lastTrack.get(p.id);
        if (!lt || Math.hypot(p.x - lt.x, p.y - lt.y) > 26) {
          fx.lastTrack.set(p.id, { x: p.x, y: p.y });
          const c = Math.cos(p.angle), sn = Math.sin(p.angle), off = (p.radius || 40) * 0.62;
          fx.tracks.push({ x: p.x - sn * off, y: p.y + c * off, a: p.angle, life: 3.5 }, { x: p.x + sn * off, y: p.y - c * off, a: p.angle, life: 3.5 });
        }
      }
      if (fx.tracks.length > 420) fx.tracks.splice(0, fx.tracks.length - 420);
      for (let i = fx.tracks.length - 1; i >= 0; i--) {
        const m = fx.tracks[i]; m.life -= dt; if (m.life <= 0) { fx.tracks.splice(i, 1); continue; }
        ctx.save(); ctx.translate(m.x, m.y); ctx.rotate(m.a);
        ctx.fillStyle = `rgba(0,0,0,${(0.22 * Math.min(1, m.life / 3.5)).toFixed(3)})`; ctx.fillRect(-5, -2.5, 10, 5); ctx.restore();
      }
      for (const p of players) {
        const color = tankColor(p, mode);
        const q = prevById.get(p.id);
        const pp = { ...p, x: q && q.alive && p.alive ? lerp(q.x, p.x, t) : p.x, y: q && q.alive && p.alive ? lerp(q.y, p.y, t) : p.y, angle: q ? lerpAngle(q.angle, p.angle, t) : p.angle, turret: q ? lerpAngle(q.turret, p.turret, t) : p.turret };
        if (!p.alive) {
          // остов: обгоревший корпус с тонким дымом и отсчётом возрождения
          ctx.save(); ctx.translate(pp.x, pp.y); drawTankShadow(ctx, p.radius || 40, pp.angle);
          drawTankModel(ctx, p.tankId, p.radius || 40, pp.angle, pp.turret, color, { dead: true, t: now, detail: 1 }); ctx.restore();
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
      drawAmbient(ctx, fx, th.particle, th.particleColor, dt, now, lights);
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
          <div style={{ fontSize: 12, opacity: 0.6, fontStyle: 'italic', marginTop: 2 }}>{mapSummary(cur.map?.id ?? 0).tagline}</div>
          <div style={{ fontSize: 12, opacity: 0.75, marginTop: 4, lineHeight: 1.4 }}>{mapSummary(cur.map?.id ?? 0).hint}</div>
          <div style={{ fontSize: 12, opacity: 0.7, marginTop: 8, display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span><span style={{ color: '#4ade80' }}>●</span> аптечка +35 %</span>
            <span><span style={{ color: '#facc15' }}>●</span> ускорение ×1,45</span>
            <span><span style={{ color: '#7dd3fc' }}>◌</span> защита 2,5 с после возрождения</span>
          </div>
          <div style={{ fontSize: 12, opacity: 0.6, letterSpacing: 1, marginTop: 10 }}>МАШИНЫ В БОЮ</div>
          <div style={{ fontSize: 12, marginTop: 4, display: 'flex', flexDirection: 'column', gap: 5 }}>
            {players.slice(0, 8).map((p: any) => { const d = TANK_DESIGNS[p.tankId] || TANK_DESIGNS.aslan; return (
              <div key={p.id} style={{ display: 'grid', gridTemplateColumns: '10px 1fr', gap: 6, alignItems: 'baseline' }}>
                <span style={{ width: 10, height: 10, borderRadius: 3, background: tankColor(p, mode), display: 'inline-block' }} />
                <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}><b>{p.nickname}</b> · {tankById(p.tankId)?.name || p.tankId} <span style={{ opacity: 0.6 }}>— {d.title.toLowerCase()}</span></span>
              </div>
            ); })}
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
