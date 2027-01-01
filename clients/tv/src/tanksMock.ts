/**
 * Демо-бои «Танков» на ТВ без сервера (только в разработке): /tv/#tanks-mock.
 * Двигатель гоняется локально с ботами и кладёт снимки в tanksFeed — так же, как это
 * делает сервер. Для проверки отрисовки и эффектов.
 */
import { createTanksState, advance, STEP, FLAG_BASES, type TanksState } from '../../../games/tanks/engine';
import { tanksFeed } from './tanksFeed';

export function startTanksMock(): () => void {
  // параметры демо — в хэше после #tanks-mock: /tv/#tanks-mock?n=6&mode=teams&map=1
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  const mode = params.get('mode') === 'teams' ? 'teams' : 'ffa';
  const n = Math.min(8, Math.max(2, Number(params.get('n')) || 4));
  const tanks = ['aslan', 'veter', 'shtorm', 'sokol', 'nart', 'grom', 'aslan', 'veter'];
  const names = ['Аслан', 'Нарт', 'Тамара', 'Марьян', 'Бэда', 'Къэрал', 'Джэгу', 'Адыиф'];
  const state: TanksState = createTanksState(
    Array.from({ length: n }, (_, i) => ({ userId: 100 + i, nickname: names[i], loadout: { tankId: tanks[i], upgrades: { engine: i % 3, armor: i % 2, gun: 0, reload: 0 }, camo: i % 3 === 1 ? { pattern: 'tiger', colors: ['#1f2937', '#d97706', '#111827'] } as any : i % 3 === 2 ? { pattern: 'winter', colors: ['#e5e7eb', '#94a3b8'] } as any : null } })),
    { mode, durationS: Number(params.get('dur')) || 180, powerups: true, mapId: Number(params.get('map')) || 0, weather: params.get('weather') || 'auto', gameMode: params.get('gm') || 'deathmatch' }, 7,
  );
  tanksFeed.reset();
  let alive = true;
  const fireAt = new Map<number, number>();
  const tick = () => {
    if (!alive) return;
    // боты: едут к ближайшему врагу, целятся с ошибкой, стреляют
    for (const p of state.players) {
      if (!p.alive) continue;
      const foes = state.players.filter(q => q.alive && q.id !== p.id && (mode !== 'teams' || q.team !== p.team));
      const target = foes.sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
      if (!target) continue;
      const dx = target.x - p.x, dy = target.y - p.y, d = Math.hypot(dx, dy) || 1;
      const wobble = Math.sin(state.elapsed * 0.9 + p.id) * 0.6;
      const keep = 260 + 60 * Math.sin(p.id + state.elapsed * 0.3);
      const toward = d > keep ? 1 : -0.6;
      const mx = (dx / d) * toward + (-dy / d) * wobble * 0.6, my = (dy / d) * toward + (dx / d) * wobble * 0.6;
      const m = Math.hypot(mx, my) || 1;
      const aim = Math.atan2(dy, dx) + Math.sin(state.elapsed * 2 + p.id * 2) * 0.12;
      const fire = d < 700 && (fireAt.get(p.id) ?? 0) <= state.elapsed;
      if (fire) fireAt.set(p.id, state.elapsed + 0.15 + Math.random() * 0.4);
      // боты иногда пользуются способностью, минами и дымом
      const ability = Math.sin(state.elapsed * 0.7 + p.id * 2) > 0.995;
      const drop = Math.sin(state.elapsed * 0.5 + p.id) > 0.997 ? (p.mines > 0 ? 'mine' : 'smoke') : null;
      // к ближайшей нейтральной или чужой турели, если она рядом
      const tr = state.turrets.find(q => q.alive && q.ownerId !== p.id && Math.hypot(q.x - p.x, q.y - p.y) < 320);
      const cp = state.hill ? (Math.hypot(state.hill.x - p.x, state.hill.y - p.y) > 60 ? state.hill : null)
        : state.flags.length ? (() => { const own = state.flags.find(f => f.team === p.team)!; const foe = state.flags.find(f => f.team !== p.team)!; const carrying = foe.carrierId === p.id; const goal = carrying ? (own.home ? FLAG_BASES[p.team as 'red' | 'blue'] : foe) : own.carrierId != null ? { x: own.x, y: own.y } : foe; return Math.hypot(goal.x - p.x, goal.y - p.y) > 20 ? goal : null; })()
        : state.control && Math.hypot(state.control.x - p.x, state.control.y - p.y) > 60 ? state.control : null;
      const mvx = cp ? (cp.x - p.x) / 320 : tr ? (tr.x - p.x) / 320 : mx / m * Math.min(1, m), mvy = cp ? (cp.y - p.y) / 320 : tr ? (tr.y - p.y) / 320 : my / m * Math.min(1, m);
      p.input = { move: { x: mvx, y: mvy }, aim, fire, ability, drop, ammo: p.ammoSel };
      p.lastInputAt = state.elapsed;
    }
    const events = advance(state, STEP, performance.now());
    const t = state.elapsed;
    tanksFeed.push({
      game: 'tanks', status: state.status, settings: state.settings, arena: state.arena, map: state.map, obstacles: state.obstacles, obstaclesVersion: state.obstaclesVersion,
      zones: state.zones, weather: state.weather, gameMode: state.gameMode, finalMinute: state.finalMinute, suddenDeath: state.suddenDeath, result: state.result,
      control: state.control ? { x: state.control.x, y: state.control.y, r: state.control.r, holder: state.control.holder, capturer: state.control.capturer, progress: Math.round(state.control.progress / 2.5 * 100) / 100 } : null,
      hill: state.hill ? { x: state.hill.x, y: state.hill.y, r: state.hill.r, holder: state.hill.holder, capturer: state.hill.capturer, progress: Math.round(state.hill.progress / 2.5 * 100) / 100, index: state.hill.index, total: state.hillSpots.length, nextIn: Math.max(0, state.hill.nextAt - t), next: state.hill.next, target: 60 } : null,
      flags: state.flags.map(f => ({ team: f.team, x: f.x, y: f.y, carrierId: f.carrierId, home: f.home, returnIn: !f.home && f.carrierId == null ? Math.max(0, f.returnAt - t) : 0 })),
      flagTarget: state.gameMode === 'ctf' ? 3 : null, teamRespawns: state.teamRespawns ? { ...state.teamRespawns } : null, winReason: state.winReason,
      players: state.players.map(p => ({ id: p.id, userId: p.userId, nickname: p.nickname, team: p.team, tankId: p.tankId, x: p.x, y: p.y, angle: p.angle, turret: p.turret, hp: p.hp, maxHp: p.stats.hp, alive: p.alive, respawnIn: p.alive ? 0 : Math.max(0, p.respawnAt - t), shield: p.shieldUntil, boost: p.boostUntil, guard: p.guardUntil, rage: p.rageUntil, dash: p.dashUntil, fastReload: p.fastReloadUntil, sniper: p.sniperUntil, ammo: p.ammoSel, flash: p.flash, radius: p.stats.radius, cls: p.cls, kills: p.score.kills, deaths: p.score.deaths, captures: p.score.captures, streak: p.score.streak, bestStreak: p.score.bestStreak, points: p.score.points, armsLevel: p.armsLevel, camo: p.camo || null, flag: state.flags.find(f => f.carrierId === p.id)?.team ?? null, fc: p.score.flagCaptures, fr: p.score.flagReturns, out: !p.alive && !!state.teamRespawns && state.teamRespawns[p.team] <= 0 })),
      shells: state.shells, powerups: state.powerups,
      mines: state.mines.map(m => ({ id: m.id, ownerId: m.ownerId, x: m.x, y: m.y, armed: t - m.placedAt >= 1 })),
      smokes: state.smokes, turrets: state.turrets.map(tr => ({ id: tr.id, x: tr.x, y: tr.y, hp: tr.hp, maxHp: 220, alive: tr.alive, respawnIn: tr.alive ? 0 : Math.max(0, tr.respawnAt - t), ownerId: tr.ownerId, team: tr.team, angle: tr.angle, capture: tr.capture / 2.5, capturer: tr.capturer })),
      killFeed: state.killFeed, elapsed: t, timeLeft: state.timeLeft, countdownLeft: state.countdownLeft, serverNow: Date.now(),
    });
    for (const ev of events) tanksFeed.event(ev);
    if (state.status === 'finished') { setTimeout(() => { if (alive) startTanksMock(); }, 6000); alive = false; return; }
    setTimeout(tick, STEP * 1000);
  };
  tick();
  return () => { alive = false; };
}
