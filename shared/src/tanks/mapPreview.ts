/**
 * Превью карт «Танков» для телефона, ТВ и админки: та же отрисовка, что и в бою
 * (shared/src/tanks/mapArt.ts), поверх — точки возрождения, бонусы и танки.
 */
import { MAPS, SPAWN_POINTS, TEAM_SPAWNS, ARENA_W, ARENA_H, POWERUP_INFO, FLAG_BASES, type ObstacleDef } from '../../../games/tanks/engine.ts';
import { MAP_PALETTES, WALL, mapById, mapTheme as paletteOf, paintArena, drawTurretPad, mapSummary as summaryOf, type MapPalette } from './mapArt.ts';

export { MAP_PALETTES as MAP_THEMES, mapById };
export type { MapPalette };
export const mapTheme = (mapId: number | undefined): MapPalette => paletteOf(mapId);
export const mapSummary = summaryOf;

export { MAPS };

export interface MapPreviewOpts {
  /** точки возрождения: false — не рисовать, 'ffa' — по периметру, 'teams' — слева красные, справа синие */
  spawns?: false | 'ffa' | 'teams';
  /** живые танки: [{ x, y, color, me }] */
  players?: Array<{ x: number; y: number; color: string; me?: boolean; alive?: boolean }>;
  /** подсветить выбранную точку (например, свою) */
  powerups?: Array<{ x: number; y: number; kind: string }>;
  /** препятствия из состояния матча: разрушенные исчезают, повреждённые — с трещинами */
  obstacles?: ObstacleDef[];
  /** турели из матча: [{ x, y, color? }] — цвет владельца; без color — нейтральная */
  turrets?: Array<{ x: number; y: number; color?: string | null; dead?: boolean }>;
  /** мины и дым для мини-карты */
  mines?: Array<{ x: number; y: number; own?: boolean }>;
  smokes?: Array<{ x: number; y: number; r: number }>;
  /** базы с флагами «Захвата флага»: красная слева, синяя справа */
  flags?: boolean;
}

/** Рисует превью в канвас (размер канваса задаёт вызывающий; арена масштабируется целиком) */
export function drawMapPreview(canvas: HTMLCanvasElement, mapId: number, opts: MapPreviewOpts = {}): void {
  const ctx = canvas.getContext('2d'); if (!ctx) return;
  const W = canvas.width, H = canvas.height;
  const pad = WALL + 14;
  const s = Math.min(W / (ARENA_W + 2 * pad), H / (ARENA_H + 2 * pad));
  const ox = (W - ARENA_W * s) / 2, oy = (H - ARENA_H * s) / 2;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#070a10'; ctx.fillRect(0, 0, W, H);
  ctx.setTransform(s, 0, 0, s, ox, oy);
  const live = !!opts.turrets;
  paintArena(ctx, mapId, { detail: s < 0.3 ? 0 : s < 0.75 ? 1 : 2, surroundings: false, markings: true, obstacles: opts.obstacles, turrets: !live });
  const th = paletteOf(mapId);
  for (const sm of opts.smokes || []) {
    ctx.fillStyle = 'rgba(200,205,215,0.45)'; ctx.beginPath(); ctx.arc(sm.x, sm.y, sm.r, 0, Math.PI * 2); ctx.fill();
  }
  for (const t of opts.turrets || []) {
    drawTurretPad(ctx, t.x, t.y, th);
    if (t.dead) { ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(t.x - 16, t.y - 16); ctx.lineTo(t.x + 16, t.y + 16); ctx.moveTo(t.x + 16, t.y - 16); ctx.lineTo(t.x - 16, t.y + 16); ctx.stroke(); continue; }
    ctx.strokeStyle = t.color || '#e8ecf5'; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(t.x, t.y, 20, 0, Math.PI * 2); ctx.stroke();
  }
  if (opts.flags) {
    for (const team of ['red', 'blue'] as const) {
      const b = FLAG_BASES[team], c = team === 'red' ? '#ef4444' : '#3b82f6';
      ctx.beginPath(); ctx.arc(b.x, b.y, 62, 0, Math.PI * 2); ctx.fillStyle = c + '33'; ctx.fill();
      ctx.strokeStyle = c; ctx.lineWidth = 5; ctx.setLineDash([14, 10]); ctx.stroke(); ctx.setLineDash([]);
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 6; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(b.x - 6, b.y + 26); ctx.lineTo(b.x - 6, b.y - 30); ctx.stroke();
      ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(b.x - 4, b.y - 30); ctx.lineTo(b.x + 30, b.y - 18); ctx.lineTo(b.x - 4, b.y - 6); ctx.closePath(); ctx.fill();
    }
  }
  for (const m of opts.mines || []) {
    ctx.fillStyle = m.own ? '#fb7185' : 'rgba(251,113,133,0.55)'; ctx.beginPath(); ctx.arc(m.x, m.y, 10, 0, Math.PI * 2); ctx.fill();
    if (m.own) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.stroke(); }
  }
  // точки возрождения — заметнее, чем в бою
  if (opts.spawns) {
    const pts = opts.spawns === 'teams' ? [...TEAM_SPAWNS.red.map(p => ({ ...p, c: '#ef4444' })), ...TEAM_SPAWNS.blue.map(p => ({ ...p, c: '#3b82f6' }))] : SPAWN_POINTS.map(p => ({ ...p, c: th.accent }));
    for (const p of pts) {
      ctx.beginPath(); ctx.arc(p.x, p.y, 26, 0, Math.PI * 2);
      ctx.fillStyle = p.c + '44'; ctx.fill();
      ctx.strokeStyle = p.c; ctx.lineWidth = 4; ctx.setLineDash([12, 10]); ctx.stroke(); ctx.setLineDash([]);
    }
  }
  for (const pu of opts.powerups || []) {
    const col = (POWERUP_INFO as any)[pu.kind]?.color || '#facc15';
    ctx.fillStyle = col;
    ctx.shadowColor = col; ctx.shadowBlur = 12;
    ctx.beginPath(); ctx.arc(pu.x, pu.y, 14, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
  }
  for (const p of opts.players || []) {
    if (p.alive === false) continue;
    ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.beginPath(); ctx.arc(p.x + 3, p.y + 4, p.me ? 30 : 22, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.me ? 30 : 22, 0, Math.PI * 2); ctx.fill();
    if (p.me) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 5; ctx.stroke(); }
  }
}
