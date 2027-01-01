/**
 * Превью карт «Танков» для телефона, ТВ и админки: арена с препятствиями, точками
 * возрождения (и, если есть снимок боя, — танками). Одна и та же картинка везде, чтобы
 * игрок видел карту ещё до начала боя.
 */
import { MAPS, SPAWN_POINTS, TEAM_SPAWNS, ARENA_W, ARENA_H, type Obstacle } from '../../../games/tanks/engine.ts';

export const MAP_THEMES: Record<string, { floor: string; wall: string; wallTop: string; wallEdge: string; accent: string; label: string }> = {
  stone: { floor: '#121822', wall: '#4a5568', wallTop: '#6b7a91', wallEdge: '#2b3442', accent: '#60a5fa', label: 'каменные стены' },
  canyon: { floor: '#1a1512', wall: '#7c5a3c', wallTop: '#a67c52', wallEdge: '#3d2b1c', accent: '#fb923c', label: 'скалы' },
  plaza: { floor: '#101a1a', wall: '#3f6d6a', wallTop: '#5e9490', wallEdge: '#1f3b3a', accent: '#2dd4bf', label: 'здания' },
};

export function mapTheme(mapId: number) {
  return MAP_THEMES[MAPS[mapId]?.theme] || MAP_THEMES.stone;
}

export function mapById(id: number | unknown): (typeof MAPS)[number] {
  return MAPS[Number(id) || 0] || MAPS[0];
}

export interface MapPreviewOpts {
  /** точки возрождения: false — не рисовать, 'ffa' — по периметру, 'teams' — слева красные, справа синие */
  spawns?: false | 'ffa' | 'teams';
  /** живые танки: [{ x, y, color, me }] */
  players?: Array<{ x: number; y: number; color: string; me?: boolean; alive?: boolean }>;
  /** подсветить выбранную точку (например, свою) */
  powerups?: Array<{ x: number; y: number; kind: string }>;
}

/** Рисует превью в канвас (размер канваса задаёт вызывающий; координаты арены масштабируются) */
export function drawMapPreview(canvas: HTMLCanvasElement, mapId: number, opts: MapPreviewOpts = {}): void {
  const ctx = canvas.getContext('2d'); if (!ctx) return;
  const W = canvas.width, H = canvas.height;
  const s = Math.min(W / ARENA_W, H / ARENA_H);
  const ox = (W - ARENA_W * s) / 2, oy = (H - ARENA_H * s) / 2;
  const th = mapTheme(mapId);
  const map = mapById(mapId);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#070a10'; ctx.fillRect(0, 0, W, H);
  ctx.setTransform(s, 0, 0, s, ox, oy);
  // пол
  const g = ctx.createRadialGradient(ARENA_W / 2, ARENA_H / 2, 60, ARENA_W / 2, ARENA_H / 2, ARENA_W * 0.65);
  g.addColorStop(0, th.floor); g.addColorStop(1, '#0a0e15');
  ctx.fillStyle = g; ctx.fillRect(0, 0, ARENA_W, ARENA_H);
  // сетка
  ctx.strokeStyle = 'rgba(255,255,255,0.05)'; ctx.lineWidth = 1.5 / s;
  for (let x = 0; x <= ARENA_W; x += 100) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, ARENA_H); ctx.stroke(); }
  for (let y = 0; y <= ARENA_H; y += 100) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(ARENA_W, y); ctx.stroke(); }
  // препятствия
  for (const o of map.obstacles) drawBlock(ctx, o, th, s);
  // точки возрождения
  if (opts.spawns) {
    const pts = opts.spawns === 'teams' ? [...TEAM_SPAWNS.red.map(p => ({ ...p, c: '#ef4444' })), ...TEAM_SPAWNS.blue.map(p => ({ ...p, c: '#3b82f6' }))] : SPAWN_POINTS.map(p => ({ ...p, c: th.accent }));
    for (const p of pts) {
      ctx.beginPath(); ctx.arc(p.x, p.y, 26, 0, Math.PI * 2);
      ctx.fillStyle = p.c + '33'; ctx.fill();
      ctx.strokeStyle = p.c; ctx.lineWidth = 4; ctx.setLineDash([12, 10]); ctx.stroke(); ctx.setLineDash([]);
    }
  }
  for (const pu of opts.powerups || []) {
    ctx.fillStyle = pu.kind === 'repair' ? '#4ade80' : '#facc15';
    ctx.beginPath(); ctx.arc(pu.x, pu.y, 14, 0, Math.PI * 2); ctx.fill();
  }
  for (const p of opts.players || []) {
    if (p.alive === false) continue;
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.me ? 30 : 22, 0, Math.PI * 2); ctx.fill();
    if (p.me) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 5; ctx.stroke(); }
  }
  // рамка
  ctx.strokeStyle = th.accent; ctx.lineWidth = 8; ctx.strokeRect(4, 4, ARENA_W - 8, ARENA_H - 8);
}

function drawBlock(ctx: CanvasRenderingContext2D, o: Obstacle, th: { wall: string; wallTop: string; wallEdge: string }, s: number): void {
  ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(o.x + 10, o.y + 12, o.w, o.h);
  const g = ctx.createLinearGradient(o.x, o.y, o.x, o.y + o.h);
  g.addColorStop(0, th.wallTop); g.addColorStop(1, th.wall);
  ctx.fillStyle = g; ctx.fillRect(o.x, o.y, o.w, o.h);
  ctx.strokeStyle = th.wallEdge; ctx.lineWidth = 4; ctx.strokeRect(o.x + 2, o.y + 2, o.w - 4, o.h - 4);
  ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(o.x + 6, o.y + 6, o.w - 12, 8);
}

/** Краткое описание карты для лобби и настроек */
export function mapSummary(mapId: number): { name: string; theme: string; blocks: number; hint: string } {
  const map = mapById(mapId);
  const byId: Record<number, string> = {
    0: 'Центральная стена и угловые укрытия: бой идёт вокруг центра',
    1: 'Четыре скалы у краёв и укрытие в центре: длинные коридоры по бокам',
    2: 'Два больших здания и проходы сверху и снизу: близкий бой в центре',
  };
  return { name: map.name, theme: mapTheme(map.id).label, blocks: map.obstacles.length, hint: byId[map.id] || '' };
}
