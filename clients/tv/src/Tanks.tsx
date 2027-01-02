/**
 * ТВ-экран «Танков»: общая арена на Canvas (60 кадров/с, интерполяция между снимками
 * сервера 20 Гц), эффекты (вспышки, искры, взрывы, дым, тряска), HUD (таймер, таблица,
 * лента убийств, отсчёт, итоги) и звуки WebAudio без файлов.
 * Состояние приходит через tanksFeed (App кладёт туда game:public и game:event).
 */
import React, { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { tanksFeed, RENDER_DELAY_MS, type Snap } from './tanksFeed';
import { ARENA_W, ARENA_H, POWERUP_INFO, TURRET_RADIUS, TURRET_HP, WEATHER, ZONE_FX, GAME_MODES, isPointsMode, FLAG_BASES, HILL_TARGET, CTF_TARGET, type TanksEvent } from '../../../games/tanks/engine';
import { tankById, CLASS_NAMES, ABILITIES } from '../../../games/tanks/catalog';
import { mapSummary } from '../../../shared/src/tanks/mapPreview';
import { paintArena, drawTurretPad, mapTheme, mapLights, withAlpha, SCENE, MARGIN_X, MARGIN_Y, type MapLight } from '../../../shared/src/tanks/mapArt';
import { drawTankModel, drawTankShadow, TANK_DESIGNS } from '../../../shared/src/tanks/models';
/** цвета игроков: в командах — красный/синий, в «каждом за себя» — палитра */
const FFA_COLORS = ['#38bdf8', '#f472b6', '#facc15', '#4ade80', '#fb923c', '#a78bfa', '#f87171', '#2dd4bf'];
const TEAM_COLORS: Record<string, string> = { red: '#ef4444', blue: '#3b82f6' };
const FONT = 'var(--tv-font-body, system-ui), system-ui, sans-serif';
/** canvas не понимает css-переменные в font — только конкретное семейство (иначе подписи падают до 10 px по умолчанию) */
const CANVAS_FONT = '"Golos Text", "Segoe UI", Roboto, system-ui, sans-serif';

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
function sfx(kind: 'fire' | 'hit' | 'kill' | 'powerup' | 'beep' | 'go' | 'finish' | 'ricochet' | 'ability' | 'mine' | 'smoke' | 'capture' | 'turret' | 'break' | 'streak', muted: boolean): void {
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
  } else if (kind === 'ricochet') {
    // звонкий «дзынь» уходящего снаряда
    const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(2400, t); o.frequency.exponentialRampToValueAtTime(700, t + 0.16);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    o.connect(g).connect(master); o.start(t); o.stop(t + 0.2);
  } else if (kind === 'ability') {
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(180, t); o.frequency.exponentialRampToValueAtTime(900, t + 0.22);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1400;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.14, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(f).connect(g).connect(master); o.start(t); o.stop(t + 0.32);
  } else if (kind === 'mine') {
    const n = ctx.createBufferSource(); n.buffer = noiseBuffer(ctx, 0.5);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(600, t); f.frequency.exponentialRampToValueAtTime(80, t + 0.5);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.55, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
    n.connect(f).connect(g).connect(master); n.start(t);
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(70, t); o.frequency.exponentialRampToValueAtTime(25, t + 0.4);
    const g2 = ctx.createGain(); g2.gain.setValueAtTime(0.5, t); g2.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
    o.connect(g2).connect(master); o.start(t); o.stop(t + 0.5);
  } else if (kind === 'smoke') {
    const n = ctx.createBufferSource(); n.buffer = noiseBuffer(ctx, 0.7);
    const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 2500;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.16, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
    n.connect(f).connect(g).connect(master); n.start(t);
  } else if (kind === 'capture') {
    [660, 880, 1320].forEach((fq, i) => { const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = fq; const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t + i * 0.08); g.gain.exponentialRampToValueAtTime(0.2, t + i * 0.08 + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.08 + 0.35); o.connect(g).connect(master); o.start(t + i * 0.08); o.stop(t + i * 0.08 + 0.4); });
  } else if (kind === 'turret') {
    const n = ctx.createBufferSource(); n.buffer = noiseBuffer(ctx, 0.08);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1500;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.22, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    n.connect(f).connect(g).connect(master); n.start(t);
  } else if (kind === 'break') {
    const n = ctx.createBufferSource(); n.buffer = noiseBuffer(ctx, 0.45);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(1800, t); f.frequency.exponentialRampToValueAtTime(200, t + 0.45);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.4, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
    n.connect(f).connect(g).connect(master); n.start(t);
  } else if (kind === 'streak') {
    // восходящее «ви-и-ип» серии
    for (let i = 0; i < 3; i++) { const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(520 * Math.pow(1.26, i), t + i * 0.07); o.frequency.exponentialRampToValueAtTime(520 * Math.pow(1.26, i) * 1.5, t + i * 0.07 + 0.12); const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t + i * 0.07); g.gain.exponentialRampToValueAtTime(0.16, t + i * 0.07 + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.07 + 0.22); o.connect(g).connect(master); o.start(t + i * 0.07); o.stop(t + i * 0.07 + 0.25); }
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

/** радиусы эффектов из движка (совпадают с MISSILE_SPLASH_R / MORTAR_R) */
const E_MISSILE_SPLASH = 90, E_MORTAR_R = 80;

function onEvent(fx: Fx, ev: TanksEvent, mode: string, muted: boolean): void {
  switch (ev.type) {
    case 'fire': {
      fx.flashes.set(ev.ownerId, 0.08);
      for (let i = 0; i < 5; i++) fx.parts.push({ x: ev.x, y: ev.y, vx: Math.cos(ev.angle + (Math.random() - 0.5)) * 220, vy: Math.sin(ev.angle + (Math.random() - 0.5)) * 220, life: 0.15, max: 0.15, size: 5, color: '#ffd166', kind: 'fire' });
      sfx('fire', muted); break;
    }
    case 'hit': {
      const turret = ev.kind === 'turret';
      for (let i = 0; i < (ev.splash ? 6 : 10); i++) { const a = Math.random() * Math.PI * 2, v = 120 + Math.random() * 240; fx.parts.push({ x: ev.x, y: ev.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.35, max: 0.35, size: 3, color: i % 2 ? (ev.kind === 'ap' ? '#a5f3fc' : '#ffe29a') : '#fff', kind: 'spark' }); }
      fx.rings.push({ x: ev.x, y: ev.y, r: 6, max: 26, life: 0.25, color: ev.kind === 'he' ? '#fb923c' : '#ffe29a' });
      if (!ev.splash) {
        const zone = ev.ricochet ? 'Рикошет ' : ev.zone === 'rear' ? 'Корма ' : ev.zone === 'side' ? 'Борт ' : 'Лоб ';
        fx.texts.push({ x: ev.x, y: ev.y - 30, life: 0.9, max: 0.9, text: `${zone}−${Math.round(ev.damage)}`, color: ev.ricochet ? '#a5f3fc' : ev.zone === 'rear' ? '#fb7185' : turret ? '#cbd5e1' : '#fff' });
      }
      sfx('hit', muted); break;
    }
    case 'ricochet':
      for (let i = 0; i < 7; i++) { const a = Math.random() * Math.PI * 2, v = 80 + Math.random() * 200; fx.parts.push({ x: ev.x, y: ev.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.3, max: 0.3, size: 2.5, color: '#e0f2fe', kind: 'spark' }); }
      fx.rings.push({ x: ev.x, y: ev.y, r: 4, max: 22, life: 0.3, color: '#e0f2fe' });
      fx.texts.push({ x: ev.x, y: ev.y - 24, life: 0.7, max: 0.7, text: 'Рикошет!', color: '#a5f3fc' });
      sfx('ricochet', muted); break;
    case 'obstacle:hit':
      for (let i = 0; i < 8; i++) { const a = Math.random() * Math.PI * 2, v = 40 + Math.random() * 140; fx.parts.push({ x: ev.x + (Math.random() - 0.5) * 40, y: ev.y + (Math.random() - 0.5) * 30, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40, life: 0.5, max: 0.5, size: 4 + Math.random() * 4, color: '#9a8f7a', kind: 'smoke' }); }
      break;
    case 'obstacle:destroy': {
      const cx = ev.x + ev.w / 2, cy = ev.y + ev.h / 2;
      for (let i = 0; i < 28; i++) { const px = ev.x + Math.random() * ev.w, py = ev.y + Math.random() * ev.h, a = Math.random() * Math.PI * 2, v = 60 + Math.random() * 220; fx.parts.push({ x: px, y: py, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, life: 0.6 + Math.random() * 0.5, max: 1.1, size: 4 + Math.random() * 6, color: ['#8a7a5a', '#6b5a3e', '#a39c90', '#555'][i % 4], kind: 'smoke' }); }
      fx.rings.push({ x: cx, y: cy, r: 10, max: Math.max(ev.w, ev.h) * 0.9, life: 0.45, color: '#d6c9a8' });
      fx.shake = Math.min(18, fx.shake + 5);
      sfx('break', muted); break;
    }
    case 'ability': {
      const ab = ABILITIES[(ev as any).kind as keyof typeof ABILITIES];
      const col = ev.kind === 'dash' ? '#a5f3fc' : ev.kind === 'guard' ? '#f59e0b' : ev.kind === 'sniper' ? '#fde68a' : (ev as any).kind === 'missile' ? '#f87171' : (ev as any).kind === 'mortar' ? '#fb923c' : (ev as any).kind === 'jam' ? '#38bdf8' : (ev as any).kind === 'fort' ? '#d6b36a' : '#c084fc';
      fx.rings.push({ x: ev.x, y: ev.y, r: 20, max: 90, life: 0.5, color: col });
      fx.texts.push({ x: ev.x, y: ev.y - 60, life: 1.1, max: 1.1, text: (ab?.name || '').toUpperCase(), color: col });
      sfx('ability', muted); break;
    }
    case 'mine:place':
      fx.rings.push({ x: ev.x, y: ev.y, r: 4, max: 18, life: 0.3, color: '#fb7185' }); break;
    case 'mine:explode': {
      for (let i = 0; i < 30; i++) { const a = Math.random() * Math.PI * 2, v = 80 + Math.random() * 300; fx.parts.push({ x: ev.x, y: ev.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.5 + Math.random() * 0.5, max: 1, size: 4 + Math.random() * 7, color: ['#ffb347', '#ff6b35', '#ffd166', '#7a8699'][i % 4], kind: i % 3 === 0 ? 'smoke' : 'fire' }); }
      fx.rings.push({ x: ev.x, y: ev.y, r: 10, max: 100, life: 0.5, color: '#ffb347' });
      fx.shake = Math.min(18, fx.shake + 10);
      sfx('mine', muted); break;
    }
    case 'smoke':
      fx.rings.push({ x: ev.x, y: ev.y, r: 20, max: 125, life: 0.6, color: '#e2e8f0' });
      sfx('smoke', muted); break;
    case 'turret:hit':
      for (let i = 0; i < 8; i++) { const a = Math.random() * Math.PI * 2, v = 100 + Math.random() * 200; fx.parts.push({ x: ev.x, y: ev.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.3, max: 0.3, size: 3, color: i % 2 ? '#ffd166' : '#fff', kind: 'spark' }); }
      fx.texts.push({ x: ev.x, y: ev.y - 30, life: 0.8, max: 0.8, text: `−${Math.round(ev.damage)}`, color: '#cbd5e1' });
      sfx('hit', muted); break;
    case 'turret:destroy': {
      for (let i = 0; i < 40; i++) { const a = Math.random() * Math.PI * 2, v = 60 + Math.random() * 320; fx.parts.push({ x: ev.x, y: ev.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.6 + Math.random() * 0.6, max: 1.2, size: 4 + Math.random() * 7, color: ['#ffb347', '#ff6b35', '#ffd166', '#6b7280'][i % 4], kind: i % 3 === 0 ? 'smoke' : 'fire' }); }
      fx.rings.push({ x: ev.x, y: ev.y, r: 10, max: 130, life: 0.55, color: '#ffb347' });
      fx.shake = Math.min(18, fx.shake + 12);
      sfx('kill', muted); break;
    }
    case 'turret:respawn':
      fx.rings.push({ x: ev.x, y: ev.y, r: 60, max: 12, life: 0.6, color: '#e2e8f0' }); break;
    case 'turret:capture': {
      const p = (tanksFeed.get()?.players || []).find((q: any) => q.userId === ev.ownerId);
      const col = p ? tankColor(p, mode) : '#fff';
      fx.rings.push({ x: ev.x, y: ev.y, r: 30, max: 110, life: 0.6, color: col });
      fx.texts.push({ x: ev.x, y: ev.y - 50, life: 1.4, max: 1.4, text: `ТУРЕЛЬ: ${p?.nickname || ''}`, color: col });
      sfx('capture', muted); break;
    }
    case 'turret:fire':
      fx.parts.push({ x: ev.x, y: ev.y, vx: Math.cos(ev.angle) * 120, vy: Math.sin(ev.angle) * 120, life: 0.12, max: 0.12, size: 4, color: '#ffd166', kind: 'fire' });
      sfx('turret', muted); break;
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
      fx.rings.push({ x: ev.x, y: ev.y, r: 8, max: 70, life: 0.45, color: POWERUP_INFO[ev.kind]?.color || '#facc15' });
      fx.texts.push({ x: ev.x, y: ev.y - 34, life: 1.1, max: 1.1, text: POWERUP_INFO[ev.kind]?.label || '', color: POWERUP_INFO[ev.kind]?.color || '#fff' });
      sfx('powerup', muted); break;
    case 'powerup:spawn':
      fx.rings.push({ x: ev.x, y: ev.y, r: 40, max: 8, life: 0.5, color: '#ffffff' }); break;
    case 'respawn':
      fx.rings.push({ x: ev.x, y: ev.y, r: 60, max: 10, life: 0.6, color: '#7dd3fc' }); break;
    case 'ram': {
      for (let i = 0; i < 14; i++) { const a = Math.random() * Math.PI * 2, v = 80 + Math.random() * 200; fx.parts.push({ x: ev.x, y: ev.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.3, max: 0.3, size: 3, color: i % 2 ? '#fef3c7' : '#94a3b8', kind: 'spark' }); }
      fx.rings.push({ x: ev.x, y: ev.y, r: 8, max: 48, life: 0.35, color: '#e2e8f0' });
      fx.texts.push({ x: ev.x, y: ev.y - 28, life: 0.8, max: 0.8, text: `ТАРАН −${Math.round(ev.damage)}`, color: '#fde68a' });
      fx.shake = Math.min(18, fx.shake + 4);
      sfx('break', muted); break;
    }
    case 'streak': {
      const col = ev.n >= 7 ? '#f43f5e' : ev.n >= 5 ? '#fb923c' : '#facc15';
      fx.rings.push({ x: ev.x, y: ev.y, r: 20, max: 130, life: 0.6, color: col });
      fx.texts.push({ x: ev.x, y: ev.y - 70, life: 1.4, max: 1.4, text: `${ev.n} ПОДРЯД!`, color: col });
      sfx('streak', muted); break;
    }
    case 'firstBlood':
      fx.rings.push({ x: ev.x, y: ev.y, r: 20, max: 140, life: 0.6, color: '#ef4444' });
      fx.texts.push({ x: ev.x, y: ev.y - 70, life: 1.5, max: 1.5, text: 'ПЕРВАЯ КРОВЬ', color: '#f87171' });
      sfx('streak', muted); break;
    case 'leaderKill':
      fx.rings.push({ x: ev.x, y: ev.y, r: 20, max: 140, life: 0.6, color: '#facc15' });
      fx.texts.push({ x: ev.x, y: ev.y - 70, life: 1.5, max: 1.5, text: 'ЛИДЕР СНЯТ', color: '#facc15' });
      sfx('streak', muted); break;
    case 'revenge':
      fx.rings.push({ x: ev.x, y: ev.y, r: 20, max: 120, life: 0.6, color: '#c084fc' });
      fx.texts.push({ x: ev.x, y: ev.y - 70, life: 1.5, max: 1.5, text: 'МЕСТЬ', color: '#d8b4fe' });
      sfx('streak', muted); break;
    case 'control:capture': {
      const col = ev.holder === 'team:red' ? TEAM_COLORS.red : ev.holder === 'team:blue' ? TEAM_COLORS.blue : '#facc15';
      fx.rings.push({ x: ev.x, y: ev.y, r: 30, max: 150, life: 0.7, color: col });
      fx.texts.push({ x: ev.x, y: ev.y - 60, life: 1.4, max: 1.4, text: 'ТОЧКА ЗАХВАЧЕНА', color: col });
      sfx('capture', muted); break;
    }
    case 'rankUp': {
      const q = (tanksFeed.get()?.players || []).find((x: any) => x.userId === ev.userId);
      fx.rings.push({ x: q?.x || 0, y: q?.y || 0, r: 20, max: 110, life: 0.6, color: '#34d399' });
      fx.texts.push({ x: q?.x || 0, y: (q?.y || 0) - 60, life: 1.2, max: 1.2, text: `«${tankById(ev.tankId)?.name || ev.tankId}»`, color: '#34d399' });
      sfx('powerup', muted); break;
    }
    case 'modeWin':
      sfx('finish', muted); break;
    case 'hill:move':
      fx.rings.push({ x: ev.x, y: ev.y, r: HILL_TARGET, max: 10, life: 0.8, color: '#fde68a' });
      sfx('beep', muted); break;
    case 'barrage:warn':
      sfx('beep', muted); break;
    case 'missile:launch':
      // пуск: облако дыма позади машины
      for (let i = 0; i < 16; i++) { const a = (ev as any).angle + Math.PI + (Math.random() - 0.5) * 0.9, v = 60 + Math.random() * 120; fx.parts.push({ x: ev.x, y: ev.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.5 + Math.random() * 0.4, max: 0.9, size: 6 + Math.random() * 6, color: '#cbd5e1', kind: 'smoke' }); }
      sfx('fire', muted); break;
    case 'missile:hit':
      for (let i = 0; i < 40; i++) { const a = Math.random() * Math.PI * 2, v = 80 + Math.random() * 300; fx.parts.push({ x: ev.x, y: ev.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.5 + Math.random() * 0.6, max: 1.1, size: 5 + Math.random() * 8, color: ['#f87171', '#fb923c', '#ffd166', '#94a3b8'][i % 4], kind: i % 3 === 0 ? 'smoke' : 'fire' }); }
      fx.rings.push({ x: ev.x, y: ev.y, r: 10, max: E_MISSILE_SPLASH, life: 0.5, color: '#f87171' });
      fx.shake = Math.min(20, fx.shake + 11);
      sfx('mine', muted); break;
    case 'mortar:fire':
      fx.rings.push({ x: ev.x, y: ev.y, r: 30, max: 70, life: 0.4, color: '#fb923c' });
      fx.shake = Math.min(14, fx.shake + 5);
      sfx('fire', muted); break;
    case 'mortar:boom':
      for (let i = 0; i < 26; i++) { const a = Math.random() * Math.PI * 2, v = 60 + Math.random() * 220; fx.parts.push({ x: ev.x, y: ev.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.5 + Math.random() * 0.5, max: 1, size: 5 + Math.random() * 7, color: ['#fb923c', '#ffd166', '#a8a29e', '#78716c'][i % 4], kind: i % 3 === 0 ? 'smoke' : 'fire' }); }
      fx.rings.push({ x: ev.x, y: ev.y, r: 10, max: E_MORTAR_R, life: 0.45, color: '#fb923c' });
      fx.shake = Math.min(16, fx.shake + 7);
      sfx('mine', muted); break;
    case 'jam':
      fx.rings.push({ x: ev.x, y: ev.y, r: 20, max: (ev as any).r, life: 0.6, color: '#38bdf8' });
      for (let i = 0; i < 24; i++) { const a = Math.random() * Math.PI * 2, v = 120 + Math.random() * 200; fx.parts.push({ x: ev.x, y: ev.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.4 + Math.random() * 0.3, max: 0.7, size: 3 + Math.random() * 3, color: i % 2 ? '#38bdf8' : '#e0f2fe', kind: 'spark' }); }
      sfx('ability', muted); break;
    case 'fort':
      for (let i = 0; i < 20; i++) { fx.parts.push({ x: (ev as any).x + Math.random() * (ev as any).w, y: (ev as any).y + Math.random() * (ev as any).h, vx: (Math.random() - 0.5) * 60, vy: -20 - Math.random() * 40, life: 0.6, max: 0.6, size: 6 + Math.random() * 5, color: '#d6b36a', kind: 'smoke' }); }
      sfx('break', muted); break;
    case 'barrage:boom': {
      // миномётный удар: столб огня, пыль по кругу, ударная волна и встряска
      for (let i = 0; i < 46; i++) {
        const a = Math.random() * Math.PI * 2, v = 60 + Math.random() * 260, up = 120 + Math.random() * 260;
        fx.parts.push({ x: ev.x + Math.cos(a) * Math.random() * ev.r * 0.5, y: ev.y + Math.sin(a) * Math.random() * ev.r * 0.5, vx: Math.cos(a) * v, vy: Math.sin(a) * v - up, life: 0.6 + Math.random() * 0.6, max: 1.2, size: 5 + Math.random() * 9, color: ['#ffb347', '#ff6b35', '#ffd166', '#6b7280', '#9ca3af'][i % 5], kind: i % 3 === 0 ? 'smoke' : 'fire' });
      }
      fx.rings.push({ x: ev.x, y: ev.y, r: 20, max: ev.r, life: 0.55, color: '#f87171' });
      fx.rings.push({ x: ev.x, y: ev.y, r: 10, max: ev.r * 0.6, life: 0.4, color: '#ffd166' });
      fx.shake = Math.min(22, fx.shake + 12);
      sfx('mine', muted); break;
    }
    case 'hill:capture':
      fx.rings.push({ x: ev.x, y: ev.y, r: 30, max: 150, life: 0.7, color: '#fde68a' });
      fx.texts.push({ x: ev.x, y: ev.y - 60, life: 1.4, max: 1.4, text: 'ГОРА ВЗЯТА', color: '#fde68a' });
      sfx('capture', muted); break;
    case 'flag:take':
      fx.rings.push({ x: ev.x, y: ev.y, r: 20, max: 90, life: 0.6, color: '#facc15' });
      sfx('capture', muted); break;
    case 'flag:drop':
      fx.rings.push({ x: ev.x, y: ev.y, r: 10, max: 60, life: 0.5, color: '#e2e8f0' });
      sfx('hit', muted); break;
    case 'flag:capture': {
      const q = (tanksFeed.get()?.players || []).find((x: any) => x.userId === ev.userId);
      fx.rings.push({ x: q?.x || 0, y: q?.y || 0, r: 30, max: 180, life: 0.8, color: '#facc15' });
      fx.texts.push({ x: q?.x || 0, y: (q?.y || 0) - 70, life: 1.6, max: 1.6, text: `ФЛАГ: ${ev.nickname}`, color: '#facc15' });
      sfx('streak', muted); break;
    }
    case 'flag:return':
      sfx('powerup', muted); break;
    case 'finalMinute':
      sfx('go', muted); break;
    case 'suddenDeath':
      sfx('finish', muted); break;
    case 'countdown': sfx('beep', muted); break;
    case 'start': sfx('go', muted); break;
    case 'finish': sfx('finish', muted); break;
  }
}

// ─── Отрисовка ──────────────────────────────────────────────────────────────────

/** Спрайты свечения: радиальный градиент рисуется один раз на цвет, дальше — дешёвая копия drawImage
 *  (shadowBlur и createRadialGradient на каждом кадре — самые дорогие операции холста) */
const glowCache = new Map<string, HTMLCanvasElement>();
const rgbCache = new Map<string, string>();
function rgbOf(color: string): string {
  let v = rgbCache.get(color);
  if (v) return v;
  if (color.startsWith('rgb')) v = color.replace(/^rgba?\(/, '').replace(/\)$/, '').split(',').slice(0, 3).join(',');
  else {
    const h = color.replace('#', '');
    const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
    v = `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
  }
  rgbCache.set(color, v);
  return v;
}
function glowSprite(rgb: string): HTMLCanvasElement {
  let c = glowCache.get(rgb);
  if (!c) {
    c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, `rgba(${rgb},1)`); gr.addColorStop(0.45, `rgba(${rgb},0.45)`); gr.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    glowCache.set(rgb, c);
  }
  return c;
}
function drawGlow(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, alpha: number): void {
  if (alpha <= 0 || r <= 0) return;
  ctx.globalAlpha = Math.min(1, alpha);
  ctx.drawImage(glowSprite(rgbOf(color)), x - r, y - r, r * 2, r * 2);
  ctx.globalAlpha = 1;
}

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
  // щит способности — оранжевый шестигранник
  if (p.guard && p.guard > elapsed) {
    const pulse = 0.5 + 0.5 * Math.sin(t / 110);
    ctx.save(); ctx.rotate(t / 900); ctx.strokeStyle = `rgba(245,158,11,${0.6 + 0.35 * pulse})`; ctx.lineWidth = 4;
    ctx.beginPath(); for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; const px = Math.cos(a) * r * 1.5, py = Math.sin(a) * r * 1.5; if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); } ctx.closePath(); ctx.stroke();
    ctx.fillStyle = `rgba(245,158,11,${0.10 + 0.10 * pulse})`; ctx.fill(); ctx.restore();
  }
  // ярость — красное свечение под корпусом
  if (p.rage && p.rage > elapsed) {
    const pulse = 0.5 + 0.5 * Math.sin(t / 70);
    const rg = ctx.createRadialGradient(0, 0, r * 0.4, 0, 0, r * 1.7);
    rg.addColorStop(0, `rgba(239,68,68,${0.35 + 0.25 * pulse})`); rg.addColorStop(1, 'rgba(239,68,68,0)');
    ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(0, 0, r * 1.7, 0, Math.PI * 2); ctx.fill();
  }
  const tip = drawTankModel(ctx, p.tankId, r, p.angle, p.turret, color, { t, detail: 1, camo: p.camo || null });
  // снайперский заряд — светится ствол
  if (p.sniper && p.sniper > elapsed) {
    ctx.save(); ctx.rotate(p.turret); drawGlow(ctx, tip, 0, 22, '#fde68a', 0.5 + 0.4 * Math.sin(t / 60)); ctx.fillStyle = `rgba(253,230,138,${0.6 + 0.4 * Math.sin(t / 60)})`; ctx.beginPath(); ctx.arc(tip, 0, 5, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  }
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
    ctx.save(); ctx.translate(p.x, p.y); ctx.fillStyle = `rgba(255,255,255,${Math.min(0.45, flash / 0.18 * 0.45)})`;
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

/** Единоличный лидер (для короны баунти): по очкам режима, строго больше второго */
function leaderOf(players: any[], gameMode: string): number | null {
  const score = (p: any) => isPointsMode(gameMode as any) ? Math.floor(p.points || 0) : gameMode === 'armsrace' ? (p.armsLevel || 0) * 1000 + (p.kills || 0) : p.kills;
  const sorted = [...players].sort((x, y) => score(y) - score(x));
  if (sorted.length < 2 || !(score(sorted[0]) > 0) || score(sorted[0]) === score(sorted[1])) return null;
  return sorted[0].id;
}

/** Цвет стороны точки: команда — красный/синий, игрок — его цвет, никто — белый */
function sideColor(holder: string | null | undefined, mode: string, players: any[]): string {
  if (!holder) return '#e2e8f0';
  if (holder === 'team:red') return TEAM_COLORS.red;
  if (holder === 'team:blue') return TEAM_COLORS.blue;
  const p = players.find(q => `p:${q.id}` === holder);
  return p ? tankColor(p, mode) : '#facc15';
}

/** Точка «Контроля» (и зона «Царя горы»): круг на земле, цвет владельца, дуга захвата и подпись */
function drawControlPoint(ctx: CanvasRenderingContext2D, c: any, now: number, mode: string, players: any[], label = 'ТОЧКА', icon = '◉'): void {
  const col = sideColor(c.holder, mode, players);
  const capCol = sideColor(c.capturer, mode, players);
  const pulse = 0.5 + 0.5 * Math.sin(now / 400);
  ctx.save(); ctx.translate(c.x, c.y);
  ctx.fillStyle = c.holder ? withAlpha(col, 0.12 + 0.06 * pulse) : 'rgba(226,232,240,0.06)';
  ctx.beginPath(); ctx.arc(0, 0, c.r, 0, Math.PI * 2); ctx.fill();
  ctx.setLineDash([14, 10]); ctx.lineDashOffset = -now / 60; ctx.lineWidth = 4; ctx.strokeStyle = c.holder ? withAlpha(col, 0.75) : 'rgba(226,232,240,0.55)';
  ctx.beginPath(); ctx.arc(0, 0, c.r, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
  if (c.capturer && c.progress > 0) { ctx.lineWidth = 7; ctx.strokeStyle = capCol; ctx.beginPath(); ctx.arc(0, 0, c.r - 9, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, c.progress)); ctx.stroke(); }
  ctx.rotate(Math.PI / 4); ctx.fillStyle = c.holder ? col : 'rgba(226,232,240,0.85)'; ctx.fillRect(-14, -14, 28, 28); ctx.rotate(-Math.PI / 4);
  ctx.fillStyle = '#0b1220'; ctx.font = `900 15px ${CANVAS_FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(icon, 0, 1);
  ctx.font = `800 17px ${CANVAS_FONT}`; ctx.textBaseline = 'top'; ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.7)';
  ctx.strokeText(label, 0, c.r + 8); ctx.fillStyle = c.holder ? col : '#e2e8f0'; ctx.fillText(label, 0, c.r + 8);
  ctx.restore();
}

/** Зона «Царя горы»: та же отрисовка, что у точки, плюс призрачная метка следующей позиции перед переездом */
function drawHill(ctx: CanvasRenderingContext2D, h: any, now: number, mode: string, players: any[]): void {
  if (h.next) {
    ctx.save(); ctx.translate(h.next.x, h.next.y);
    ctx.fillStyle = 'rgba(250,204,21,0.07)'; ctx.beginPath(); ctx.arc(0, 0, h.r, 0, Math.PI * 2); ctx.fill();
    ctx.setLineDash([10, 12]); ctx.lineDashOffset = -now / 50; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(250,204,21,0.6)';
    ctx.beginPath(); ctx.arc(0, 0, h.r, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    ctx.font = `800 17px ${CANVAS_FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.strokeText('ДАЛЕЕ', 0, 0); ctx.fillStyle = '#fde68a'; ctx.fillText('ДАЛЕЕ', 0, 0);
    ctx.restore();
  }
  drawControlPoint(ctx, h, now, mode, players, 'ГОРА', '⛰');
}

/** База команды в «Захвате флага»: цветная площадка с подписью */
function drawFlagBase(ctx: CanvasRenderingContext2D, team: string, now: number): void {
  const b = FLAG_BASES[team as 'red' | 'blue']; const col = TEAM_COLORS[team as 'red' | 'blue'];
  const pulse = 0.5 + 0.5 * Math.sin(now / 500);
  ctx.save(); ctx.translate(b.x, b.y);
  ctx.fillStyle = withAlpha(col, 0.14 + 0.05 * pulse); ctx.beginPath(); ctx.arc(0, 0, 62, 0, Math.PI * 2); ctx.fill();
  ctx.setLineDash([12, 8]); ctx.lineWidth = 3; ctx.strokeStyle = withAlpha(col, 0.75); ctx.beginPath(); ctx.arc(0, 0, 62, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
  ctx.font = `900 15px ${CANVAS_FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.7)';
  ctx.strokeText('БАЗА', 0, 76); ctx.fillStyle = col; ctx.fillText('БАЗА', 0, 76);
  ctx.restore();
}

/** Флаг: на базе или на поле — на подставке с таймером возврата; у носителя — над машиной */
function drawFlag(ctx: CanvasRenderingContext2D, f: any, now: number, players: any[], elapsed: number): void {
  const col = TEAM_COLORS[f.team as 'red' | 'blue'];
  const carrier = f.carrierId != null ? players.find(q => q.id === f.carrierId) : null;
  const bob = carrier ? 0 : Math.sin(now / 300 + (f.team === 'red' ? 1 : 2)) * 3;
  ctx.save(); ctx.translate(f.x, f.y);
  const ground = carrier ? -((carrier.radius || 40) * 0.2) : 0;
  if (!carrier) {
    ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(2, 4, 14, 6, 0, 0, Math.PI * 2); ctx.fill();
    if (!f.home) {
      const k = 0.5 + 0.5 * Math.sin(now / 120);
      ctx.strokeStyle = withAlpha(col, 0.5 + 0.4 * k); ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0, 26 + 6 * k, 0, Math.PI * 2); ctx.stroke();
      if (f.returnIn > 0) {
        ctx.font = `900 16px ${CANVAS_FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.75)';
        ctx.strokeText(`${Math.ceil(f.returnIn)}`, 0, -72); ctx.fillStyle = '#fff'; ctx.fillText(`${Math.ceil(f.returnIn)}`, 0, -72);
      }
    }
  }
  const top = ground - 48 + bob;
  ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 4; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(0, ground); ctx.lineTo(0, top); ctx.stroke();
  ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(2, top); ctx.lineTo(36, top + 11); ctx.lineTo(2, top + 22); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.restore();
  void elapsed;
}

/** Реакция игрока: эмодзи над именем машины — появляется и тает */
function drawEmote(ctx: CanvasRenderingContext2D, x: number, y: number, emoji: string, age: number, s: number): void {
  const pop = Math.min(1, age / 0.2), fade = age < 2.6 ? 1 : Math.max(0, 1 - (age - 2.6) / 0.6);
  if (fade <= 0) return;
  const size = Math.max(26, 30 / s) * (0.6 + 0.4 * pop);
  ctx.save(); ctx.globalAlpha = fade; ctx.translate(x, y - (1 - pop) * 10);
  ctx.font = `${Math.round(size)}px ${CANVAS_FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineWidth = Math.max(3, 4 / s); ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.strokeText(emoji, 0, 0);
  ctx.fillText(emoji, 0, 0);
  ctx.restore();
}

/** «Погода» над ареной: снег, пыль, угли, листья или дымка — по теме карты */
function seedAmbient(fx: Fx, kind: string): void {
  fx.ambientKind = kind; fx.ambient = [];
  const n = kind === 'snow' ? 90 : kind === 'rain' ? 150 : kind === 'fog' ? 26 : kind === 'ember' ? 40 : kind === 'leaf' ? 34 : kind === 'dust' ? 60 : 44;
  for (let i = 0; i < n; i++) fx.ambient.push({ x: Math.random() * ARENA_W, y: Math.random() * ARENA_H, vx: 0, vy: 0, s: 1 + Math.random() * 2.2, a: 0.25 + Math.random() * 0.5, ph: Math.random() * 6.28 });
}

function drawAmbient(ctx: CanvasRenderingContext2D, fx: Fx, kind: string, color: string, dt: number, now: number, lights: MapLight[]): void {
  for (const p of fx.ambient) {
    switch (kind) {
      case 'rain': p.x += 120 * dt; p.y += (900 + p.s * 200) * dt; if (p.y > ARENA_H + 10) { p.y = -10; p.x = Math.random() * ARENA_W; } if (p.x > ARENA_W + 10) p.x = -10; break;
      case 'fog': p.x += (6 + p.s * 2) * dt + Math.sin(now / 2400 + p.ph) * 4 * dt; p.y += Math.cos(now / 3100 + p.ph) * 3 * dt; if (p.x > ARENA_W + 200) p.x = -200; break;
      case 'snow': p.x += (28 + Math.sin(now / 900 + p.ph) * 18) * dt; p.y += (55 + p.s * 16) * dt; if (p.y > ARENA_H + 10) { p.y = -10; p.x = Math.random() * ARENA_W; } if (p.x > ARENA_W + 10) p.x = -10; break;
      case 'ember': p.y -= (26 + p.s * 10) * dt; p.x += Math.sin(now / 500 + p.ph) * 14 * dt; if (p.y < -10) { const L = lights[Math.floor(Math.random() * lights.length)] || { x: ARENA_W / 2, y: ARENA_H / 2 }; p.x = L.x + (Math.random() - 0.5) * 60; p.y = L.y + (Math.random() - 0.5) * 30; } break;
      case 'leaf': p.x += (22 + Math.sin(now / 700 + p.ph) * 26) * dt; p.y += (24 + Math.cos(now / 500 + p.ph) * 14) * dt; if (p.y > ARENA_H + 10 || p.x > ARENA_W + 10) { p.y = -10; p.x = Math.random() * ARENA_W; } break;
      default: p.x += (kind === 'dust' ? 16 : 5) * dt + Math.sin(now / 1500 + p.ph) * 6 * dt; p.y += Math.cos(now / 1700 + p.ph) * 5 * dt; if (p.x > ARENA_W + 10) p.x = -10;
    }
    const tw = 0.6 + 0.4 * Math.sin(now / 300 + p.ph * 3);
    if (kind === 'rain') {
      ctx.globalAlpha = p.a * 0.5; ctx.strokeStyle = '#dbeafe'; ctx.lineWidth = 1.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - 7, p.y - 26); ctx.stroke(); continue;
    }
    if (kind === 'fog') {
      drawGlow(ctx, p.x, p.y, 220 + p.s * 60, '#dce6eb', p.a * 0.16); continue;
    }
    ctx.globalAlpha = p.a * tw * (kind === 'haze' ? 0.35 : 1);
    ctx.fillStyle = color;
    if (kind === 'leaf') { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(now / 400 + p.ph); ctx.beginPath(); ctx.ellipse(0, 0, p.s * 2.4, p.s * 1.1, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore(); }
    else { ctx.beginPath(); ctx.arc(p.x, p.y, kind === 'haze' ? p.s * 6 : kind === 'ember' ? p.s * 1.1 : p.s, 0, Math.PI * 2); ctx.fill(); }
  }
  ctx.globalAlpha = 1;
}

const players0 = (g: any) => (g?.players || []) as any[];
function drawTurret(ctx: CanvasRenderingContext2D, tr: any, now: number, elapsed: number, mode: string): void {
  const players = players0(tanksFeed.get());
  if (!tr.alive) {
    // остов: тёмная тумба, дым, отсчёт возрождения
    ctx.save(); ctx.translate(tr.x, tr.y);
    ctx.fillStyle = '#151920'; ctx.beginPath(); ctx.arc(0, 0, TURRET_RADIUS, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#3b4250'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(-14, -14); ctx.lineTo(14, 14); ctx.moveTo(14, -14); ctx.lineTo(-14, 14); ctx.stroke();
    ctx.restore();
    if (tr.respawnIn > 0) {
      ctx.font = `800 20px ${CANVAS_FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillText(String(Math.ceil(tr.respawnIn)), tr.x + 1, tr.y - 36);
      ctx.fillStyle = '#cbd5e1'; ctx.fillText(String(Math.ceil(tr.respawnIn)), tr.x, tr.y - 37);
    }
    return;
  }
  const owner = tr.ownerId != null ? players.find((q: any) => q.id === tr.ownerId) : null;
  const col = owner ? tankColor(owner, mode) : '#cbd5e1';
  ctx.save(); ctx.translate(tr.x, tr.y);
  drawTurretPad(ctx, 0, 0, mapTheme(Number(tanksFeed.get()?.map?.id ?? 0)));
  // прогресс захвата — дуга
  if (tr.capture > 0) {
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(0, 0, 34, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, tr.capture)); ctx.stroke(); ctx.lineCap = 'butt';
  }
  // кольцо владельца
  ctx.strokeStyle = col; ctx.lineWidth = owner ? 4 : 2; ctx.globalAlpha = owner ? 1 : 0.45; ctx.beginPath(); ctx.arc(0, 0, TURRET_RADIUS + 5, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1;
  // ствол
  ctx.save(); ctx.rotate(tr.angle);
  ctx.fillStyle = '#2b3543'; ctx.fillRect(6, -6, TURRET_RADIUS + 14, 12); ctx.fillStyle = '#6b7a8f'; ctx.fillRect(6, -3, TURRET_RADIUS + 10, 6);
  ctx.restore();
  // купол
  ctx.beginPath(); ctx.arc(0, 0, 16, 0, Math.PI * 2); ctx.fillStyle = owner ? col : '#8a94a3'; ctx.fill(); ctx.strokeStyle = '#1b1f26'; ctx.lineWidth = 2.5; ctx.stroke();
  ctx.beginPath(); ctx.arc(-4, -5, 5, 0, Math.PI * 2); ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fill();
  ctx.restore();
  // полоска прочности, если повреждена
  if (tr.hp < tr.maxHp) {
    const bw = 56, frac = Math.max(0, tr.hp / (tr.maxHp || TURRET_HP));
    ctx.fillStyle = 'rgba(0,0,0,0.6)'; rr(ctx, tr.x - bw / 2, tr.y - 48, bw, 6, 3); ctx.fill();
    ctx.fillStyle = frac > 0.5 ? '#94a3b8' : frac > 0.25 ? '#fbbf24' : '#ef4444'; if (frac > 0) { rr(ctx, tr.x - bw / 2, tr.y - 48, Math.max(6, bw * frac), 6, 3); ctx.fill(); }
  }
  void now; void elapsed;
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

/** Ночь: тёмный слой, в котором «вырезаны» круги света вокруг танков, турелей и вспышек */
function drawNight(ctx: CanvasRenderingContext2D, ref: React.MutableRefObject<HTMLCanvasElement | null>, W: number, H: number, players: any[], turrets: any[], fx: Fx, s: number, ox: number, oy: number, now: number): void {
  let cv = ref.current;
  if (!cv || cv.width !== W || cv.height !== H) { cv = document.createElement('canvas'); cv.width = W; cv.height = H; ref.current = cv; }
  const nc = cv.getContext('2d'); if (!nc) return;
  nc.setTransform(1, 0, 0, 1, 0, 0);
  nc.globalCompositeOperation = 'source-over';
  nc.fillStyle = 'rgba(3,5,14,0.66)'; nc.fillRect(0, 0, W, H);
  nc.globalCompositeOperation = 'destination-out';
  const hole = (x: number, y: number, r: number, a: number) => {
    const g = nc.createRadialGradient(ox + x * s, oy + y * s, r * s * 0.15, ox + x * s, oy + y * s, r * s);
    g.addColorStop(0, `rgba(0,0,0,${a})`); g.addColorStop(1, 'rgba(0,0,0,0)');
    nc.fillStyle = g; nc.beginPath(); nc.arc(ox + x * s, oy + y * s, r * s, 0, Math.PI * 2); nc.fill();
  };
  for (const p of players) if (p.alive) hole(p.x, p.y, 300 + 10 * Math.sin(now / 500 + p.id), 1);
  for (const tr of turrets) if (tr.alive) hole(tr.x, tr.y, tr.ownerId != null ? 230 : 150, 0.9);
  for (const q of fx.parts) if (q.kind === 'fire') hole(q.x, q.y, 120 * (q.life / q.max) + 30, 0.9);
  for (const r of fx.rings) hole(r.x, r.y, 160, 0.5 * (r.life / 0.55));
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(cv, 0, 0);
}

// ─── Экран ──────────────────────────────────────────────────────────────────────

export interface TanksTvEmote { userId: number | null; emoteId: string; at: number }
export function TanksTvScreen({ room, sfxMuted, emotes }: { room: any; sfxMuted: boolean; emotes?: TanksTvEmote[] }) {
  const cur = useSyncExternalStore(tanksFeed.subscribe, tanksFeed.get);
  // реакции приходят через React-проп, а кадр рисуется в raf-цикле — читаем через ref
  const emotesRef = useRef<TanksTvEmote[]>([]);
  emotesRef.current = (emotes || []).filter(e => Date.now() - e.at < 3300);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const layerRef = useRef<{ key: string; canvas: HTMLCanvasElement } | null>(null);
  const nightRef = useRef<HTMLCanvasElement | null>(null);
  const fxRef = useRef<Fx>({ parts: [], rings: [], shake: 0, flashes: new Map(), texts: [], lastSmoke: new Map(), ambient: [], ambientKind: '', tracks: [], lastTrack: new Map() });
  const muteRef = useRef(sfxMuted); muteRef.current = sfxMuted;
  const roomRef = useRef(room); roomRef.current = room;
  const [countdown, setCountdown] = useState<number | null>(null);
  const [banner, setBanner] = useState<{ text: string; color: string; at: number; icon: string } | null>(null);

  // события → эффекты и звук
  useEffect(() => {
    const id = setInterval(() => {
      const evs = tanksFeed.drain();
      if (!evs.length) return;
      const mode = tanksFeed.get()?.settings?.mode || 'ffa';
      for (const ev of evs) {
        onEvent(fxRef.current, ev, mode, muteRef.current);
        const B = (icon: string, text: string, color: string) => setBanner({ icon, text, color, at: Date.now() });
        const nickOf = (pred: (q: any) => boolean) => (tanksFeed.get()?.players || []).find(pred)?.nickname || 'Игрок';
        if (ev.type === 'kill') B('💥', ev.killerName ? `${ev.killerName}  ✕  ${ev.victimName}` : `${ev.victimName} — подорван`, ev.killerName ? '#facc15' : '#94a3b8');
        else if (ev.type === 'streak') B('🔥', `${ev.nickname}: ${ev.n} подряд${ev.n >= 5 ? '!' : ''} — на кураже`, ev.n >= 5 ? '#fb923c' : '#facc15');
        else if (ev.type === 'firstBlood') B('🩸', `Первая кровь — ${ev.nickname}`, '#f87171');
        else if (ev.type === 'barrage:warn') B('💣', 'Миномётный обстрел — уходите из красных зон', '#f87171');
        else if (ev.type === 'leaderKill') B('👑', `${ev.nickname} снял лидера · ${ev.victimName}`, '#facc15');
        else if (ev.type === 'revenge') B('⚔️', `${ev.nickname} отомстил · ${ev.victimName}`, '#c084fc');
        else if (ev.type === 'finalMinute') B('⏱', 'Финальная минута — убийства ×2', '#fb923c');
        else if (ev.type === 'suddenDeath') B('☠️', 'Внезапная смерть — первое убийство решает всё', '#f87171');
        else if (ev.type === 'control:capture') B('◉', `Точка захвачена · ${ev.holder === 'team:red' ? 'Красные' : ev.holder === 'team:blue' ? 'Синие' : nickOf(q => `p:${q.id}` === ev.holder)}`, '#34d399');
        else if (ev.type === 'hill:move') B('⛰', 'Зона переезжает — держите новую гору!', '#fde68a');
        else if (ev.type === 'hill:capture') B('⛰', `Гора взята · ${ev.holder === 'team:red' ? 'Красные' : ev.holder === 'team:blue' ? 'Синие' : nickOf(q => `p:${q.id}` === ev.holder)}`, '#fde68a');
        else if (ev.type === 'flag:take') B('⚑', `${ev.nickname} уносит ${ev.team === 'red' ? 'красный' : 'синий'} флаг!`, ev.team === 'red' ? '#f87171' : '#60a5fa');
        else if (ev.type === 'flag:drop') B('⚑', `${ev.team === 'red' ? 'Красный' : 'Синий'} флаг упал — верните его!`, '#94a3b8');
        else if (ev.type === 'flag:return') B('⚑', `${ev.team === 'red' ? 'Красный' : 'Синий'} флаг снова дома`, ev.team === 'red' ? '#f87171' : '#60a5fa');
        else if (ev.type === 'flag:capture') B('🏆', `${ev.nickname} приносит флаг! Захват ${ev.team === 'red' ? 'красных' : 'синих'}`, ev.team === 'red' ? '#f87171' : '#60a5fa');
        else if (ev.type === 'modeWin' && ev.reason === 'eliminated') B('🏆', ev.nickname ? `${ev.nickname} — звено противника выбито!` : 'Оба звена выбиты — ничья', '#facc15');
        else if (ev.type === 'modeWin' && ev.reason === 'target') B('🏆', ev.nickname ? `${ev.nickname} — победа по очкам!` : 'Порог достигнут — победа!', '#facc15');
        else if (ev.type === 'rankUp') B('⬆️', `${nickOf(q => q.userId === ev.userId)} пересаживается на «${tankById(ev.tankId)?.name || ev.tankId}»`, '#34d399');
        else if (ev.type === 'modeWin') B('🏆', ev.userId != null ? `${ev.nickname} — победа!` : 'Бой окончен', '#facc15');
        else if (ev.type === 'turret:capture') B('🛡', `Турель захвачена · ${ev.ownerId >= 0 ? nickOf(q => q.userId === ev.ownerId) : 'Никто'}`, '#34d399');
        else if (ev.type === 'turret:destroy') B('🛡', 'Турель уничтожена', '#94a3b8');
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
      // 640 — место под таблицу справа и ленту убийств слева, чтобы HUD не наезжал на поле
      const s = Math.min(W / (ARENA_W + 640), H / (ARENA_H + 190));
      const ox = (W - ARENA_W * s) / 2, oy = (H - ARENA_H * s) / 2 + 18 * dpr;
      // тряска экрана
      let shx = 0, shy = 0;
      if (fx.shake > 0.2) { shx = (Math.random() - 0.5) * fx.shake * dpr; shy = (Math.random() - 0.5) * fx.shake * dpr; fx.shake *= Math.pow(0.02, dt); }
      const { a, b, alpha } = tanksFeed.pair(now - RENDER_DELAY_MS);
      const g = b?.g || a?.g;
      // «комната играет» приходит раньше первого снимка арены: пока снимка нет, кадр ничего не рисует
      // (раньше здесь падали на g.weather — и холст оставался пустым весь бой)
      if (!g) { raf = requestAnimationFrame(frame); return; }
      const mapId = Number(g?.map?.id ?? 0) || 0;
      const th = mapTheme(mapId);
      // фон-виньетка в тонах карты
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const bg = ctx.createRadialGradient(W / 2, H / 2, H * 0.2, W / 2, H / 2, H * 0.95);
      bg.addColorStop(0, th.sky[0]); bg.addColorStop(1, th.sky[1]); ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
      // земля, пол, стены и препятствия рисуются один раз на карту, масштаб и версию препятствий — в отдельный слой
      const weather: string = g.weather || 'clear';
      const key = `${mapId}|${s.toFixed(4)}|${g.obstaclesVersion ?? 0}|${weather}`;
      if (!layerRef.current || layerRef.current.key !== key) {
        const cv = document.createElement('canvas');
        cv.width = Math.ceil(SCENE.w * s); cv.height = Math.ceil(SCENE.h * s);
        const lc = cv.getContext('2d');
        // ночь рисуем поверх каждый кадр (с «фарами» танков), поэтому в статичном слое её нет
        if (lc) { lc.setTransform(s, 0, 0, s, MARGIN_X * s, MARGIN_Y * s); paintArena(lc, mapId, { detail: s >= 0.8 ? 2 : 1, obstacles: g.obstacles || undefined, turrets: false, night: false }); }
        layerRef.current = { key, canvas: cv };
      }
      const particle = weather === 'rain' ? 'rain' : weather === 'fog' ? 'fog' : weather === 'snow' ? 'snow' : th.particle;
      if (fx.ambientKind !== particle) seedAmbient(fx, particle);
      ctx.drawImage(layerRef.current.canvas, ox - MARGIN_X * s + shx, oy - MARGIN_Y * s + shy);
      ctx.setTransform(s, 0, 0, s, ox + shx, oy + shy);
      const t = alpha;
      const mode: string = g.settings?.mode || 'ffa';
      const gameMode: string = g.gameMode || 'deathmatch';
      // мерцающие источники света: факелы, окна, фонари
      const lights = mapLights(mapId);
      ctx.globalCompositeOperation = 'lighter';
      const lightRgb = rgbOf(th.light + '1)');
      lights.forEach((L, i) => {
        const k = L.flicker ? 0.17 + 0.05 * Math.sin(now / 90 + i * 1.7) + 0.03 * Math.sin(now / 37 + i) : 0.10;
        ctx.globalAlpha = k * 2.2;
        ctx.drawImage(glowSprite(lightRgb), L.x - L.r, L.y - L.r, L.r * 2, L.r * 2);
      });
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      // бонусы: покачиваются и светятся; у каждого вида своя фигура
      for (const pu of g.powerups || []) {
        const pulse = 0.5 + 0.5 * Math.sin(now / 180 + pu.id);
        const bob = Math.sin(now / 320 + pu.id) * 3;
        const col = POWERUP_INFO[pu.kind]?.color || '#facc15';
        ctx.save(); ctx.translate(pu.x, pu.y);
        ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(0, 10, 16, 6, 0, 0, Math.PI * 2); ctx.fill();
        ctx.translate(0, bob);
        drawGlow(ctx, 0, 0, 34 + 8 * pulse, col, 0.55 + 0.3 * pulse);
        ctx.fillStyle = col; ctx.globalAlpha = 0.2 + 0.12 * pulse; ctx.beginPath(); ctx.arc(0, 0, 28, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1; ctx.shadowBlur = 0;
        if (pu.kind === 'repair') { rrf(ctx, -13, -13, 26, 26, 6); ctx.fillStyle = '#166534'; ctx.fill(); ctx.shadowBlur = 0; ctx.strokeStyle = col; ctx.lineWidth = 2.5; ctx.stroke(); ctx.fillStyle = '#dcfce7'; ctx.fillRect(-8, -3, 16, 6); ctx.fillRect(-3, -8, 6, 16); }
        else if (pu.kind === 'boost') { ctx.beginPath(); ctx.moveTo(0, -16); ctx.lineTo(16, 0); ctx.lineTo(0, 16); ctx.lineTo(-16, 0); ctx.closePath(); ctx.fillStyle = '#713f12'; ctx.fill(); ctx.shadowBlur = 0; ctx.strokeStyle = col; ctx.lineWidth = 2.5; ctx.stroke(); ctx.fillStyle = '#fef08a'; ctx.beginPath(); ctx.moveTo(2, -10); ctx.lineTo(-7, 1); ctx.lineTo(-1, 1); ctx.lineTo(-2, 10); ctx.lineTo(7, -1); ctx.lineTo(1, -1); ctx.closePath(); ctx.fill(); }
        else if (pu.kind === 'mine') { ctx.beginPath(); ctx.arc(0, 0, 13, 0, Math.PI * 2); ctx.fillStyle = '#3b1d24'; ctx.fill(); ctx.shadowBlur = 0; ctx.strokeStyle = col; ctx.lineWidth = 2.5; ctx.stroke(); ctx.fillStyle = col; for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; ctx.fillRect(Math.cos(a) * 14 - 2, Math.sin(a) * 14 - 2, 4, 4); } ctx.beginPath(); ctx.arc(0, 0, 4, 0, Math.PI * 2); ctx.fillStyle = `rgba(255,255,255,${0.5 + 0.5 * pulse})`; ctx.fill(); }
        else if (pu.kind === 'smoke') { rrf(ctx, -10, -15, 20, 30, 6); ctx.fillStyle = '#475569'; ctx.fill(); ctx.shadowBlur = 0; ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 2.5; ctx.stroke(); ctx.fillStyle = '#e2e8f0'; ctx.fillRect(-10, -6, 20, 5); ctx.globalAlpha = 0.6 + 0.4 * pulse; ctx.beginPath(); ctx.arc(0, -22, 7, 0, Math.PI * 2); ctx.arc(6, -30, 5, 0, Math.PI * 2); ctx.fill(); }
        else if (pu.kind === 'ap') { ctx.shadowBlur = 0; ctx.beginPath(); ctx.moveTo(0, -17); ctx.lineTo(7, -4); ctx.lineTo(7, 14); ctx.lineTo(-7, 14); ctx.lineTo(-7, -4); ctx.closePath(); ctx.fillStyle = '#cffafe'; ctx.fill(); ctx.strokeStyle = col; ctx.lineWidth = 2.5; ctx.stroke(); ctx.fillStyle = '#0e7490'; ctx.fillRect(-7, 8, 14, 6); }
        else if (pu.kind === 'he') { ctx.beginPath(); ctx.arc(0, 2, 13, 0, Math.PI * 2); ctx.fillStyle = '#9a3412'; ctx.fill(); ctx.shadowBlur = 0; ctx.strokeStyle = col; ctx.lineWidth = 2.5; ctx.stroke(); ctx.fillStyle = '#ffedd5'; ctx.beginPath(); ctx.arc(-4, -2, 3, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = '#ffedd5'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(4, -10); ctx.lineTo(8, -18); ctx.stroke(); ctx.fillStyle = '#fde68a'; ctx.beginPath(); ctx.arc(8, -19, 2.5, 0, Math.PI * 2); ctx.fill(); }
        else { ctx.shadowBlur = 0; ctx.beginPath(); ctx.moveTo(0, 15); ctx.bezierCurveTo(-16, 4, -8, -8, -2, -16); ctx.bezierCurveTo(-1, -8, 4, -10, 4, -15); ctx.bezierCurveTo(12, -4, 14, 6, 0, 15); ctx.fillStyle = '#7f1d1d'; ctx.fill(); ctx.strokeStyle = col; ctx.lineWidth = 2.5; ctx.stroke(); ctx.fillStyle = '#fecaca'; ctx.beginPath(); ctx.moveTo(0, 10); ctx.bezierCurveTo(-6, 4, -2, -2, 1, -6); ctx.bezierCurveTo(3, 0, 6, 3, 0, 10); ctx.fill(); }
        ctx.restore();
      }
      // точка «Контроля»: круг на земле, цвет владельца, дуга захвата
      if (g.control) drawControlPoint(ctx, g.control, now, mode, players0(g));
      // «Царь горы»: зона и метка следующей позиции; «Захват флага»: базы
      if (g.hill) drawHill(ctx, g.hill, now, mode, players0(g));
      if (g.flags?.length) { for (const f of g.flags) drawFlagBase(ctx, f.team, now); }
      // турели: тумба, ствол, кольцо владельца, прогресс захвата, полоска прочности
      for (const tr of g.turrets || []) drawTurret(ctx, tr, now, g.elapsed || 0, mode);
      // мины: тёмный диск с мигающим огоньком (жёлтый — взводится, красный — готова)
      for (const m of g.mines || []) {
        const owner = players0(g).find((q: any) => q.id === m.ownerId);
        const col = owner ? tankColor(owner, mode) : '#fb7185';
        const blink = m.armed ? (0.5 + 0.5 * Math.sin(now / 90 + m.id)) : (0.5 + 0.5 * Math.sin(now / 300 + m.id));
        ctx.save(); ctx.translate(m.x, m.y);
        ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(2, 4, 11, 6, 0, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.fillStyle = '#1f2937'; ctx.fill(); ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.stroke();
        drawGlow(ctx, 0, 0, 14, m.armed ? '#fb7185' : '#facc15', 0.35 + 0.45 * blink);
        ctx.fillStyle = m.armed ? `rgba(251,113,133,${0.4 + 0.6 * blink})` : `rgba(250,204,21,${0.4 + 0.6 * blink})`;
        ctx.beginPath(); ctx.arc(0, 0, 3.2, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      }
      // залп «Вулкана»: жёлтые отметки падения с отсчётом
      for (const m of g.mortars || []) {
        ctx.save();
        ctx.globalAlpha = 0.22 + 0.1 * Math.sin(now / 80);
        ctx.fillStyle = '#fb923c'; ctx.beginPath(); ctx.arc(m.x, m.y, 80, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 0.95; ctx.strokeStyle = '#fde68a'; ctx.lineWidth = 2.5 / s; ctx.setLineDash([10 / s, 8 / s]);
        ctx.beginPath(); ctx.arc(m.x, m.y, 80, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
        ctx.font = `${Math.round(Math.max(12, 22 / s))}px ${CANVAS_FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillText(`💥 ${m.in.toFixed(1)}`, m.x + 2 / s, m.y + 2 / s);
        ctx.fillStyle = '#fef3c7'; ctx.fillText(`💥 ${m.in.toFixed(1)}`, m.x, m.y);
        ctx.restore();
      }
      // самонаводящиеся ракеты: корпус, пламя и дымный след; пунктир — захваченная цель
      for (const ms of g.missiles || []) {
        const tx = ms.x - Math.cos(ms.angle) * 14, ty = ms.y - Math.sin(ms.angle) * 14;
        if (Math.random() < 0.6) fx.parts.push({ x: tx, y: ty, vx: (Math.random() - 0.5) * 30, vy: (Math.random() - 0.5) * 30, life: 0.5, max: 0.5, size: 5 + Math.random() * 4, color: '#cbd5e1', kind: 'smoke' });
        const tgt = (g.players || []).find((q: any) => q.id === ms.targetId);
        if (tgt) { ctx.save(); ctx.globalAlpha = 0.5; ctx.strokeStyle = '#f87171'; ctx.lineWidth = 2 / s; ctx.setLineDash([6 / s, 8 / s]); ctx.beginPath(); ctx.moveTo(ms.x, ms.y); ctx.lineTo(tgt.x, tgt.y); ctx.stroke(); ctx.setLineDash([]); ctx.restore(); }
        // ракета крупнее снаряда: её видно издалека — за ней следит весь зал
        const k = Math.max(1.5, 1 / s * 0.9);
        ctx.save(); ctx.translate(ms.x, ms.y); ctx.rotate(ms.angle); ctx.scale(k, k);
        ctx.fillStyle = 'rgba(248,113,113,0.35)'; ctx.beginPath(); ctx.arc(0, 0, 16, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fecaca'; ctx.beginPath(); ctx.moveTo(16, 0); ctx.lineTo(-6, -7); ctx.lineTo(-10, 0); ctx.lineTo(-6, 7); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#b91c1c'; ctx.fillRect(-6, -3.5, 12, 7);
        ctx.fillStyle = '#fde68a'; ctx.beginPath(); ctx.moveTo(-10, 0); ctx.lineTo(-26 - Math.random() * 10, 0); ctx.lineTo(-12, -5); ctx.lineTo(-9, 0); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
      // миномётный обстрел: красные зоны с отсчётом — за 2,5 с нужно успеть уйти
      for (const b of g.barrage || []) {
        const k = 1 - Math.min(1, Math.max(0, b.in / 2.5));
        ctx.save();
        ctx.globalAlpha = 0.2 + 0.22 * k + 0.08 * Math.sin(now / 90);
        ctx.fillStyle = '#ef4444'; ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 0.5; ctx.fillStyle = '#fca5a5'; ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.arc(b.x, b.y, b.r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k); ctx.closePath(); ctx.fill();
        ctx.globalAlpha = 0.95; ctx.strokeStyle = '#f87171'; ctx.lineWidth = 3 / s; ctx.setLineDash([16 / s, 10 / s]);
        ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
        ctx.font = `${Math.round(Math.max(14, 26 / s))}px ${CANVAS_FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = 'rgba(0,0,0,0.65)'; ctx.fillText(`💣 ${b.in.toFixed(1)}`, b.x + 2 / s, b.y + 2 / s);
        ctx.fillStyle = '#fecaca'; ctx.fillText(`💣 ${b.in.toFixed(1)}`, b.x, b.y);
        ctx.restore();
      }
      // дымовые завесы: несколько мягких клубов, у краёв россыпь
      for (const sm of g.smokes || []) {
        const left = sm.until - (g.elapsed || 0), age = (g.elapsed || 0) - sm.bornAt;
        const k = Math.min(1, age / 0.6) * Math.min(1, left / 1.2);
        ctx.save(); ctx.translate(sm.x, sm.y);
        for (let i = 0; i < 7; i++) {
          const a = (i / 7) * Math.PI * 2 + now / 9000, rr = sm.r * 0.42 * (1 + 0.1 * Math.sin(now / 700 + i));
          const x = Math.cos(a) * rr, y = Math.sin(a) * rr;
          const gr = ctx.createRadialGradient(x, y, 0, x, y, sm.r * 0.62);
          gr.addColorStop(0, `rgba(203,213,225,${0.85 * k})`); gr.addColorStop(0.6, `rgba(148,163,184,${0.6 * k})`); gr.addColorStop(1, 'rgba(148,163,184,0)');
          ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(x, y, sm.r * 0.62, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
      }
      // снаряды
      const shellPrev = new Map<number, { x: number; y: number }>();
      for (const s0 of a?.g?.shells || []) shellPrev.set(s0.id, s0);
      for (const sh of g.shells || []) {
        const p0 = shellPrev.get(sh.id);
        const x = p0 ? lerp(p0.x, sh.x, t) : sh.x, y = p0 ? lerp(p0.y, sh.y, t) : sh.y;
        // цвет и след по типу снаряда: обычный — янтарный, бронебойный — тонкий голубой, фугасный — толстый оранжевый, снайперский — белый, турельный — серый
        const kind: string = sh.kind || 'std';
        const col = kind === 'ap' ? ['rgba(165,243,252,', '#cffafe'] : kind === 'he' ? ['rgba(251,146,60,', '#ffedd5'] : kind === 'sniper' ? ['rgba(253,230,138,', '#ffffff'] : kind === 'turret' ? ['rgba(203,213,225,', '#f1f5f9'] : ['rgba(255,200,80,', '#fff3c4'];
        const len = kind === 'sniper' ? 46 : kind === 'he' ? 18 : kind === 'turret' ? 18 : 26;
        const sp = Math.hypot(sh.vx, sh.vy) || 1;
        const tr = ctx.createLinearGradient(x - (sh.vx / sp) * len, y - (sh.vy / sp) * len, x, y);
        tr.addColorStop(0, col[0] + '0)'); tr.addColorStop(1, col[0] + (sh.bounces ? '0.6)' : '0.9)'));
        ctx.strokeStyle = tr; ctx.lineWidth = kind === 'ap' ? 2.5 : kind === 'he' ? 6 : 4; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(x - (sh.vx / sp) * len, y - (sh.vy / sp) * len); ctx.lineTo(x, y); ctx.stroke();
        drawGlow(ctx, x, y, kind === 'sniper' ? 24 : 16, col[1], kind === 'sniper' ? 0.9 : 0.7);
        ctx.fillStyle = col[1]; ctx.beginPath(); ctx.arc(x, y, kind === 'he' ? 5.5 : 4.5, 0, Math.PI * 2); ctx.fill();
      }
      // танки: сначала мёртвые (обломки), затем живые
      const prevById = new Map<number, any>(); for (const p of a?.g?.players || []) prevById.set(p.id, p);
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
          drawTankModel(ctx, p.tankId, p.radius || 40, pp.angle, pp.turret, color, { dead: true, t: now, detail: 1, camo: p.camo || null }); ctx.restore();
          const lastS = fx.lastSmoke.get(p.id) || 0;
          if (now - lastS > 260) { fx.lastSmoke.set(p.id, now); fx.parts.push({ x: pp.x + (Math.random() - 0.5) * 20, y: pp.y, vx: 0, vy: -30 - Math.random() * 20, life: 1.4, max: 1.4, size: 10, color: '#555', kind: 'smoke' }); }
          if (p.respawnIn > 0) {
            ctx.font = `800 ${Math.round(Math.max(p.radius * 0.8, 16 / s))}px ${CANVAS_FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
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
        if (p.flag) drawFlag(ctx, { team: p.flag, x: pp.x, y: pp.y, carrierId: p.id, home: false, returnIn: 0 }, now, players, g.elapsed || 0);
        for (const [k, v] of fx.flashes) { const nv = v - dt; if (nv <= 0) fx.flashes.delete(k); else fx.flashes.set(k, nv); }
        // имя и полоска HP
        // подписи не мельче 13 px на экране независимо от масштаба арены
        const r = p.radius || 40;
        const namePx = Math.max(14, r * 0.5, 13 / s), bh = Math.max(7, 4 / s), bw = Math.max(r * 2.4, 54 / s);
        const ny = r + 14 / s + bh;
        ctx.font = `700 ${namePx}px ${CANVAS_FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
        // баунти: корона над единоличным лидером; серия — огонёк с числом
        const leaderId = leaderOf(players, gameMode);
        const label = p.bot ? `🤖 ${p.nickname}` : p.nickname;
        if (p.jam > 0) { ctx.font = `${Math.round(namePx * 0.9)}px ${CANVAS_FONT}`; ctx.fillStyle = '#38bdf8'; ctx.fillText('⛔ ЭМИ', pp.x, pp.y - ny - 2 - namePx * 1.1); }
        ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillText(label, pp.x + 1, pp.y - ny - 1);
        ctx.fillStyle = color; ctx.fillText(label, pp.x, pp.y - ny - 2);
        if (leaderId != null && p.id === leaderId) { ctx.font = `${Math.round(namePx * 0.9)}px ${CANVAS_FONT}`; ctx.fillText('👑', pp.x + label.length * namePx * 0.3 + 10 / s, pp.y - ny - 2); }
        if ((p.streak || 0) >= 3) { ctx.font = `800 ${Math.round(namePx * 0.85)}px ${CANVAS_FONT}`; ctx.fillStyle = (p.streak || 0) >= 5 ? '#fb923c' : '#facc15'; ctx.fillText(`🔥${p.streak}`, pp.x - label.length * namePx * 0.3 - 10 / s, pp.y - ny - 2); }
        const frac = Math.max(0, Math.min(1, p.hp / p.maxHp));
        ctx.fillStyle = 'rgba(0,0,0,0.6)'; rr(ctx, pp.x - bw / 2, pp.y - r - 12 / s, bw, bh, 3.5); ctx.fill();
        const hg = ctx.createLinearGradient(pp.x - bw / 2, 0, pp.x + bw / 2, 0);
        hg.addColorStop(0, frac > 0.5 ? '#4ade80' : '#facc15'); hg.addColorStop(1, frac > 0.5 ? '#22c55e' : frac > 0.25 ? '#f59e0b' : '#ef4444');
        ctx.fillStyle = hg; if (frac > 0) { rr(ctx, pp.x - bw / 2, pp.y - r - 12 / s, Math.max(bh, bw * frac), bh, 3.5); ctx.fill(); }
        // реакции: эмодзи над именем (кто отправил — тот и показывает)
        for (const em of emotesRef.current || []) if (em.userId === p.userId) drawEmote(ctx, pp.x, pp.y - ny - namePx - 16 / s, em.emoteId, (Date.now() - em.at) / 1000, s);
      }
      // лежащие флаги (без носителя) — поверх машин
      for (const f of g.flags || []) if (f.carrierId == null) drawFlag(ctx, f, now, players, g.elapsed || 0);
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
        ctx.globalAlpha = Math.min(1, k * 2); ctx.font = `900 ${Math.round(Math.max(24, 18 / s) + (1 - k) * 8)}px ${CANVAS_FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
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
  const gameMode: string = cur?.gameMode || 'deathmatch';
  const scoreOf = (p: any) => isPointsMode(gameMode as any) ? Math.floor(p.points || 0) : gameMode === 'armsrace' ? (p.armsLevel || 0) * 1000 + (p.kills || 0) : gameMode === 'ctf' ? (p.fc || 0) * 1000 + (p.kills || 0) : p.kills;
  const sorted = [...players].sort((x, y) => scoreOf(y) - scoreOf(x) || (y.hp / y.maxHp) - (x.hp / x.maxHp));
  // командный счёт по режиму: очки зоны / флаги / уничтожения (+ запас возрождений звена)
  const pointsMode = isPointsMode(gameMode as any);
  const ofTeam = (team: string, pick: (p: any) => number) => players.filter(p => p.team === team).reduce((n, p) => n + pick(p), 0);
  const teamLabel = (team: 'red' | 'blue') => pointsMode ? `⛰ ${Math.floor(ofTeam(team, p => p.points || 0))} / ${cur?.hill?.target ?? HILL_TARGET}`
    : gameMode === 'ctf' ? `⚑ ${ofTeam(team, p => p.fc || 0)} / ${cur?.flagTarget ?? CTF_TARGET}`
    : `✕ ${ofTeam(team, p => p.kills || 0)}`;
  const squadSize = players.length ? players.filter(p => p.team === 'red').length : 0;
  const modeName = gameMode === 'squads' ? `Звенья ${squadSize}×${squadSize}` : GAME_MODES.find(m => m.id === gameMode)?.name || '';
  const leader = sorted[0];
  const status = cur?.status;
  const roomName = roomRef.current?.name || roomRef.current?.title;

  return (
    <div className="tanks-tv" style={{ position: 'fixed', inset: 0, color: '#e8ecf5', fontFamily: FONT, overflow: 'hidden' }}>
      <canvas ref={canvasRef} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' }} />
      {/* верх: таймер и режим */}
      <div style={{ position: 'absolute', top: 14, left: '50%', transform: 'translateX(-50%)', display: 'flex', alignItems: 'center', gap: 14 }}>
        <div className="lg lg--quiet" style={{ padding: '8px 22px', borderRadius: 999, border: `1px solid ${cur?.suddenDeath ? 'rgba(248,113,113,0.6)' : cur?.finalMinute ? 'rgba(251,146,60,0.5)' : 'rgba(255,255,255,0.14)'}`, background: 'rgba(10,14,22,0.6)', fontSize: 30, fontWeight: 800, fontVariantNumeric: 'tabular-nums', color: cur?.suddenDeath ? '#f87171' : cur?.finalMinute ? '#fb923c' : (cur?.timeLeft ?? 99) <= 10 && status === 'playing' ? '#f87171' : '#fff' }}>
          {status === 'countdown' ? 'Подготовка' : fmtTime(cur?.timeLeft ?? 0)}{cur?.suddenDeath && status === 'playing' ? ' ☠' : cur?.finalMinute && status === 'playing' ? ' ×2' : ''}
        </div>
        <div style={{ fontSize: 16, opacity: 0.75 }}>{modeName} · {mode === 'teams' ? 'Команды' : 'Каждый за себя'} · {cur?.map?.name || ''}{cur?.weather ? ` · ${WEATHER[cur.weather as keyof typeof WEATHER]?.label || ''}` : ''}{roomName ? ` · ${roomName}` : ''}</div>
      </div>
      {/* командный счёт: красные слева, синие справа; для звеньев — общий запас возрождений */}
      {mode === 'teams' && status !== 'finished' && (
        <div className="lg lg--quiet" style={{ position: 'absolute', top: 62, left: '50%', transform: 'translateX(-50%)', display: 'flex', alignItems: 'center', gap: 14, padding: '5px 16px', borderRadius: 999, background: 'rgba(10,14,22,0.72)', border: '1px solid rgba(255,255,255,0.14)', fontSize: 19, fontWeight: 800, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
          <span style={{ color: '#f87171' }}>🔴 {teamLabel('red')}</span>
          {gameMode === 'squads' && cur?.teamRespawns && <span style={{ opacity: 0.7, fontSize: 15 }}>· запас ⟳{cur.teamRespawns.red} : {cur.teamRespawns.blue}</span>}
          {gameMode === 'koth' && cur?.hill && <span style={{ opacity: 0.7, fontSize: 15 }}>· смена зоны через {Math.ceil(cur.hill.nextIn)} с</span>}
          <span style={{ color: '#60a5fa' }}>{teamLabel('blue')} 🔵</span>
        </div>
      )}
      {/* лента убийств */}
      <div style={{ position: 'absolute', top: 70, left: 18, display: 'flex', flexDirection: 'column', gap: 6 }}>
        {(cur?.killFeed || []).slice(0, 4).map((k: any, i: number) => {
          const kp = players.find(p => p.userId === k.killerId), vp = players.find(p => p.userId === k.victimId);
          return (
            <div key={k.id} className="lg lg--quiet" style={{ padding: '7px 14px', borderRadius: 10, background: 'rgba(10,14,22,0.75)', border: '1px solid rgba(255,255,255,0.14)', fontSize: 17, opacity: 1 - i * 0.2, display: 'flex', gap: 8, alignItems: 'center', alignSelf: 'flex-start' }}>
              <span style={{ color: kp ? tankColor(kp, mode) : '#94a3b8', fontWeight: 700 }}>{k.killerName || 'Поле боя'}</span>
              <span style={{ opacity: 0.6 }}>✕</span>
              <span style={{ color: vp ? tankColor(vp, mode) : '#94a3b8', fontWeight: 700 }}>{k.victimName}</span>
            </div>
          );
        })}
      </div>
      {/* таблица */}
      <div className="lg lg--quiet" style={{ position: 'absolute', top: 70, right: 12, padding: '8px 12px', borderRadius: 14, background: 'rgba(10,14,22,0.78)', border: '1px solid rgba(255,255,255,0.14)', minWidth: 0 }}>
        <div style={{ fontSize: 13, opacity: 0.6, marginBottom: 6, letterSpacing: 1 }}>{pointsMode ? (gameMode === 'koth' ? 'ТАБЛИЦА · ОЧКИ ГОРЫ' : 'ТАБЛИЦА · ОЧКИ ТОЧКИ') : gameMode === 'armsrace' ? 'ТАБЛИЦА · СТУПЕНЬ / K' : gameMode === 'ctf' ? 'ТАБЛИЦА · ФЛАГИ / K' : 'ТАБЛИЦА · K / D'}</div>
        {sorted.map((p: any) => {
          const def = tankById(p.tankId);
          return (
            <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '4px 0', opacity: p.alive ? 1 : 0.55 }}>
              <span style={{ width: 10, height: 10, borderRadius: 3, background: tankColor(p, mode), boxShadow: p.id === leader?.id ? '0 0 10px #facc15' : 'none' }} />
              <span style={{ flex: 1, fontWeight: 700, fontSize: 17, whiteSpace: 'nowrap' }} title={def?.name || p.tankId}>{p.id === leader?.id ? '👑 ' : ''}{p.bot ? '🤖 ' : ''}{p.nickname}</span>
              <span style={{ opacity: 0.7, fontSize: 13, width: 28, textAlign: 'right' }}>{pointsMode ? `${gameMode === 'koth' ? '⛰' : '◉'}${Math.floor(p.points || 0)}` : gameMode === 'armsrace' ? `⬆${p.armsLevel || 0}` : gameMode === 'ctf' ? `⚑${p.fc || 0}` : p.captures ? `⚑${p.captures}` : ''}</span>
              <span style={{ fontVariantNumeric: 'tabular-nums', fontSize: 17, width: 56, textAlign: 'right' }}>{p.kills} / {p.deaths}{p.out ? ' · ✕' : p.flag ? ' ⚑' : ''}</span>
            </div>
          );
        })}
      </div>
      {/* баннер убийства */}
      {banner && Date.now() - banner.at < 2200 && (
        <div key={banner.at} style={{ position: 'absolute', top: 120, left: '50%', transform: 'translateX(-50%)', padding: '10px 26px', borderRadius: 999, background: 'rgba(10,14,22,0.78)', border: '1px solid rgba(250,204,21,0.4)', fontSize: 22, fontWeight: 800, color: banner.color, whiteSpace: 'nowrap', animation: 'tanks-banner 2.2s ease-out both' }}>
          {banner.icon} {banner.text}
          <style>{`@keyframes tanks-banner{from{transform:translate(-50%,-16px);opacity:0}12%{transform:translate(-50%,0);opacity:1}80%{opacity:1}to{opacity:0}}`}</style>
        </div>
      )}
      {/* разведка: карта и игроки на точках перед боем */}
      {status === 'countdown' && cur && (
        <div className="lg lg--quiet" style={{ position: 'absolute', right: 12, top: 300, width: 228, padding: 12, borderRadius: 14, background: 'rgba(10,14,22,0.8)', border: '1px solid rgba(255,255,255,0.14)', maxHeight: 'calc(100vh - 320px)', overflow: 'auto', fontSize: 11 }}>
          <div style={{ fontSize: 12, opacity: 0.6, letterSpacing: 1 }}>РАЗВЕДКА · КАРТА</div>
          <div style={{ fontFamily: 'var(--tv-font-display, Georgia), serif', fontSize: 24, marginTop: 2 }}>{cur.map?.name}</div>
          <div style={{ fontSize: 12, opacity: 0.6, fontStyle: 'italic', marginTop: 2 }}>{mapSummary(cur.map?.id ?? 0).tagline}</div>
          <div style={{ fontSize: 12, opacity: 0.75, marginTop: 4, lineHeight: 1.4 }}>{mapSummary(cur.map?.id ?? 0).hint}</div>
          <div style={{ fontSize: 12, opacity: 0.8, marginTop: 8, display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span><span style={{ color: '#cbd5e1' }}>◉</span> турелей: {(cur.turrets || []).length} — постойте рядом 2,5 с, чтобы захватить</span>
            <span><span style={{ color: '#fb7185' }}>●</span> лоб ×0,8 · борт ×1,15 · корма ×1,4 — подставляйте лоб</span>
            <span><span style={{ color: '#a5f3fc' }}>✧</span> скользящие снаряды рикошетят от стали, скал и льда</span>
            <span><span style={{ color: '#d6c9a8' }}>▣</span> кирпич, дерево и мешки разрушаются; сталь и скала — нет</span>
            <span style={{ color: WEATHER[cur.weather as keyof typeof WEATHER]?.label ? '#e2e8f0' : undefined }}>Погода: <b>{WEATHER[cur.weather as keyof typeof WEATHER]?.label || '—'}</b>{cur.weather === 'rain' ? ' — машины скользят' : cur.weather === 'fog' ? ' — дальность −18 %' : cur.weather === 'night' ? ' — темно, турели видят ближе' : cur.weather === 'snow' ? ' — ход −10 %' : ''}</span>
            {(cur.zones || []).some((z: any) => z.kind === 'water') && <span><span style={{ color: '#38bdf8' }}>≈</span> вода ×0,55 к скорости · <span style={{ color: '#a16207' }}>▒</span> грязь ×0,7</span>}
          </div>
          <div style={{ fontSize: 12, opacity: 0.7, marginTop: 8, display: 'flex', flexDirection: 'column', gap: 4 }}>
            {(Object.keys(POWERUP_INFO) as Array<keyof typeof POWERUP_INFO>).map(k => <span key={k}><span style={{ color: POWERUP_INFO[k].color }}>●</span> {POWERUP_INFO[k].label.toLowerCase()}</span>)}
            <span><span style={{ color: '#7dd3fc' }}>◌</span> защита 2,5 с после возрождения</span>
          </div>
          {gameMode === 'squads' && <div style={{ fontSize: 12, opacity: 0.8, marginTop: 8, lineHeight: 1.4 }}><span style={{ color: '#7dd3fc' }}>⟳</span> у каждого звена общий запас возрождений — {cur.teamRespawns?.red}; когда он исчерпан, выбывшие больше не выходят, а звено без машин проигрывает</div>}
          {gameMode === 'koth' && <div style={{ fontSize: 12, opacity: 0.8, marginTop: 8, lineHeight: 1.4 }}><span style={{ color: '#fde68a' }}>⛰</span> зона переезжает каждые 30 секунд; удержите её одной стороной — очко в секунду, <b>{cur.hill?.target}</b> очков — победа</div>}
          {gameMode === 'ctf' && <div style={{ fontSize: 12, opacity: 0.8, marginTop: 8, lineHeight: 1.4 }}><span style={{ color: '#facc15' }}>⚑</span> унесите флаг противника на свою базу, пока ваш стоит дома; носитель медленнее, флаг с погибшего падает и возвращается за 15 секунд; <b>{cur.flagTarget}</b> захвата — победа</div>}
          <div style={{ fontSize: 12, opacity: 0.6, letterSpacing: 1, marginTop: 10 }}>МАШИНЫ В БОЮ</div>
          <div style={{ fontSize: 12, marginTop: 4, display: 'flex', flexDirection: 'column', gap: 5 }}>
            {players.slice(0, 8).map((p: any) => { const d = TANK_DESIGNS[p.tankId] || TANK_DESIGNS.aslan; return (
              <div key={p.id} style={{ display: 'grid', gridTemplateColumns: '10px 1fr', gap: 6, alignItems: 'baseline' }}>
                <span style={{ width: 10, height: 10, borderRadius: 3, background: tankColor(p, mode), display: 'inline-block' }} />
                <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}><b>{p.bot ? '🤖 ' : ''}{p.nickname}</b> · {tankById(p.tankId)?.name || p.tankId} <span style={{ opacity: 0.6 }}>— {d.title.toLowerCase()}</span></span>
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
            {cur?.result?.reason === 'sudden_death' && <div style={{ fontSize: 16, opacity: 0.7, marginTop: -8, marginBottom: 8 }}>Решено во внезапной смерти</div>}
            {cur?.result?.winnerUserId != null && mode !== 'teams' && <div style={{ fontSize: 24, color: '#facc15', fontWeight: 800, marginBottom: 10 }}>🏆 Победитель — {players.find((p: any) => p.userId === cur.result.winnerUserId)?.nickname || ''}</div>}
            {cur?.result?.reason === 'armsrace' && <div style={{ fontSize: 16, opacity: 0.7, marginBottom: 8 }}>Фраг на «Громе» завершает гонку</div>}
            {cur?.result?.reason === 'target' && <div style={{ fontSize: 16, opacity: 0.7, marginBottom: 8 }}>{gameMode === 'ctf' ? 'Победа по захватам флага' : 'Победа по очкам горы'}</div>}
            {cur?.result?.reason === 'eliminated' && <div style={{ fontSize: 16, opacity: 0.7, marginBottom: 8 }}>{cur?.result?.winnerTeam ? 'Звено противника выбито — запас возрождений исчерпан' : 'Оба звена выбиты'}</div>}
            {mode === 'teams' && (
              <div style={{ fontSize: 22, color: cur?.result?.winnerTeam === 'red' ? '#ef4444' : cur?.result?.winnerTeam === 'blue' ? '#3b82f6' : '#facc15', fontWeight: 800, marginBottom: 10 }}>
                {cur?.result?.winnerTeam ? (cur.result.winnerTeam === 'red' ? 'Победила Красная команда' : 'Победила Синяя команда') : 'Ничья между командами'}
              </div>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr repeat(4, auto)', gap: '6px 18px', alignItems: 'center', fontSize: 20, marginTop: 8, textAlign: 'left' }}>
              <span style={{ opacity: 0.5, fontSize: 13 }}>#</span><span style={{ opacity: 0.5, fontSize: 13 }}>Игрок</span><span style={{ opacity: 0.5, fontSize: 13 }}>{pointsMode ? (gameMode === 'koth' ? 'Очки горы' : 'Очки точки') : gameMode === 'armsrace' ? 'Ступень' : gameMode === 'ctf' ? 'Флаги' : 'Уничтожено'}</span><span style={{ opacity: 0.5, fontSize: 13 }}>Смертей</span><span style={{ opacity: 0.5, fontSize: 13 }}>Урон</span><span style={{ opacity: 0.5, fontSize: 13 }}>{pointsMode ? 'Фраги' : gameMode === 'ctf' ? 'Возвраты' : 'Турели'}</span>
              {sorted.map((p: any, i: number) => (
                <React.Fragment key={p.id}>
                  <span style={{ fontSize: 24 }}>{['🥇', '🥈', '🥉'][i] || `${i + 1}.`}</span>
                  <span style={{ color: tankColor(p, mode), fontWeight: 800 }}>{p.bot ? '🤖 ' : ''}{p.nickname} <span style={{ opacity: 0.55, fontWeight: 400, fontSize: 14 }}>{tankById(p.tankId)?.name}</span></span>
                  <span style={{ fontVariantNumeric: 'tabular-nums' }}>{pointsMode ? `${gameMode === 'koth' ? '⛰' : '◉'} ${Math.floor(p.points || 0)}` : gameMode === 'armsrace' ? `⬆ ${p.armsLevel || 0}` : gameMode === 'ctf' ? `⚑ ${p.fc || 0}` : p.kills}</span>
                  <span style={{ fontVariantNumeric: 'tabular-nums' }}>{p.deaths}</span>
                  <span style={{ fontVariantNumeric: 'tabular-nums' }}>{p.dmg ?? 0}</span>
                  <span style={{ fontVariantNumeric: 'tabular-nums', fontSize: 15 }}>{pointsMode ? p.kills : gameMode === 'ctf' ? `↩ ${p.fr ?? 0}` : `⚑ ${p.captures ?? 0}`}</span>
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
