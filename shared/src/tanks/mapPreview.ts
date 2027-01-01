/**
 * Превью карт «Танков» для телефона, ТВ и админки: та же отрисовка, что и в бою
 * (shared/src/tanks/mapArt.ts), поверх — точки возрождения, бонусы и танки.
 */
import { MAPS, SPAWN_POINTS, TEAM_SPAWNS, ARENA_W, ARENA_H } from '../../../games/tanks/engine.ts';
import { MAP_PALETTES, WALL, mapById, mapTheme as paletteOf, paintArena, mapSummary as summaryOf, type MapPalette } from './mapArt.ts';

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
  paintArena(ctx, mapId, { detail: s < 0.3 ? 0 : s < 0.75 ? 1 : 2, surroundings: false, markings: true });
  const th = paletteOf(mapId);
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
    ctx.fillStyle = pu.kind === 'repair' ? '#4ade80' : '#facc15';
    ctx.beginPath(); ctx.arc(pu.x, pu.y, 14, 0, Math.PI * 2); ctx.fill();
  }
  for (const p of opts.players || []) {
    if (p.alive === false) continue;
    ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.beginPath(); ctx.arc(p.x + 3, p.y + 4, p.me ? 30 : 22, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.me ? 30 : 22, 0, Math.PI * 2); ctx.fill();
    if (p.me) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 5; ctx.stroke(); }
  }
}
