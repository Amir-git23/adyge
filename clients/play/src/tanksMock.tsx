/**
 * Демо «Танков» на телефоне без сервера (только в разработке): /play/#tanks-mock.
 * Двигатель с ботами гоняется локально; «мой» танк — первый, им управляет джойстик.
 */
import { createTanksState, advance, STEP, setInput, type TanksState } from '../../../games/tanks/engine';
import { abilityOfClass } from '../../../games/tanks/catalog';
import { tanksFeed } from './tanksFeed';
import { TanksPhone } from './Tanks';
import { applyLiquidGlass } from '../../../shared/src/liquid-glass/runtime';
import { toast } from './components/Toast';
import { GLASS_DEFAULTS } from '../../../shared/src/liquid-glass/config';

export function TanksMockHarness() {
  let st: TanksState | null = null;
  if (!st) {
    applyLiquidGlass({ cfg: GLASS_DEFAULTS, theme: { cardBg: '#12172e', textColor: '#e8ecf5', accent: '#22d3ee' } });
    st = createTanksState(
      [0, 1, 2, 3].map(i => ({ userId: 100 + i, nickname: ['Аслан', 'Нарт', 'Тамара', 'Марьян'][i], loadout: { tankId: ['aslan', 'veter', 'sokol', 'nart'][i], upgrades: { engine: 0, armor: 0, gun: 0, reload: 0 } } })),
      { mode: new URLSearchParams(location.hash.split('?')[1] || '').get('mode') === 'teams' ? 'teams' : 'ffa', gameMode: new URLSearchParams(location.hash.split('?')[1] || '').get('gm') || 'deathmatch', durationS: 180, powerups: true, mapId: Number(new URLSearchParams(location.hash.split('?')[1] || '').get('map')) || 0 }, 3,
    );
    const state = st;
    state.players.forEach(p => { p.mines = 2; p.smokes = 2; p.ammo.ap = 5; p.ammo.he = 5; });
    const pub = () => ({
      game: 'tanks', status: state.status, settings: state.settings, arena: state.arena, map: state.map, obstacles: state.obstacles, obstaclesVersion: state.obstaclesVersion, zones: state.zones, weather: state.weather,
      players: state.players.map(p => ({ id: p.id, userId: p.userId, nickname: p.nickname, team: p.team, tankId: p.tankId, x: p.x, y: p.y, angle: p.angle, turret: p.turret, hp: p.hp, maxHp: p.stats.hp, alive: p.alive, respawnIn: 0, shield: p.shieldUntil, boost: p.boostUntil, guard: p.guardUntil, rage: p.rageUntil, dash: p.dashUntil, fastReload: p.fastReloadUntil, sniper: p.sniperUntil, ammo: p.ammoSel, flash: p.flash, radius: p.stats.radius, kills: p.score.kills, deaths: p.score.deaths, captures: p.score.captures, streak: p.score.streak, bestStreak: p.score.bestStreak, points: p.score.points, armsLevel: p.armsLevel, camo: p.camo || null })),
      shells: state.shells, powerups: state.powerups, mines: state.mines.map(m => ({ id: m.id, ownerId: m.ownerId, x: m.x, y: m.y, armed: state.elapsed - m.placedAt >= 1 })), smokes: state.smokes,
      turrets: state.turrets.map(tr => ({ id: tr.id, x: tr.x, y: tr.y, hp: tr.hp, maxHp: 220, alive: tr.alive, respawnIn: 0, ownerId: tr.ownerId, team: tr.team, angle: tr.angle, capture: tr.capture / 2.5, capturer: tr.capturer })),
      killFeed: state.killFeed, elapsed: state.elapsed, timeLeft: state.timeLeft, countdownLeft: state.countdownLeft, serverNow: Date.now(),
    });
    const priv = (me = 100) => {
      const m = state.players.find(p => p.userId === me)!;
      return {
        game: 'tanks', you: m.id, status: state.status, timeLeft: state.timeLeft, countdownLeft: state.countdownLeft,
        elapsed: state.elapsed, weather: state.weather, map: { id: state.map.id, name: state.map.name }, mode: state.settings.mode, gameMode: state.gameMode,
        hill: state.hill ? { x: state.hill.x, y: state.hill.y, r: state.hill.r, holder: state.hill.holder, progress: state.hill.progress / 2.5, index: state.hill.index, total: state.hillSpots.length, nextIn: Math.max(0, state.hill.nextAt - state.elapsed), next: state.hill.next, target: 60 } : null,
        flags: state.flags.map(f => ({ team: f.team, x: f.x, y: f.y, carrierId: f.carrierId, home: f.home, returnIn: !f.home && f.carrierId == null ? Math.max(0, f.returnAt - state.elapsed) : 0 })),
        flagTarget: state.gameMode === 'ctf' ? 3 : null, teamRespawns: state.teamRespawns ? { ...state.teamRespawns } : null,
        tank: {
          ...pub().players[m.id], respawnIn: m.alive ? 0 : Math.max(0, m.respawnAt - state.elapsed), reload: m.reloadLeft, reloadTotal: m.stats.reload,
          ammo: { sel: m.ammoSel, ap: m.ammo.ap, he: m.ammo.he }, mines: m.mines, smokes: m.smokes, deployReadyIn: Math.max(0, m.deployReadyAt - state.elapsed),
          out: !m.alive && !!state.teamRespawns && state.teamRespawns[m.team] <= 0, carrying: state.flags.find(f => f.carrierId === m.id)?.team ?? null, fc: m.score.flagCaptures,
          ability: (() => { const a = abilityOfClass(m.cls); return { kind: a.kind, name: a.name, short: a.short, icon: a.icon, cooldown: a.cooldown, readyIn: Math.max(0, m.abilityReadyAt - state.elapsed), activeUntil: Math.max(m.dashUntil, m.fastReloadUntil, m.guardUntil, m.sniperUntil) }; })(),
        },
        board: state.players.map(p => ({ id: p.id, n: p.nickname, team: p.team, k: p.score.kills, d: p.score.deaths, hp: Math.max(0, Math.round(p.hp)), c: p.score.captures, pts: Math.floor(p.score.points), fc: p.score.flagCaptures })),
        killFeed: state.killFeed.slice(0, 4),
      };
    };
    const tick = () => {
      for (const p of state.players) {
        if (!p.alive || p.userId === 100) continue;
        const t = state.players.find(q => q.alive && q.userId !== p.userId);
        if (!t) continue;
        const dx = t.x - p.x, dy = t.y - p.y, d = Math.hypot(dx, dy) || 1;
        p.input = { move: { x: dx / d * 0.7, y: dy / d * 0.7 }, aim: Math.atan2(dy, dx), fire: d < 700 };
        p.lastInputAt = state.elapsed;
      }
      const ev = advance(state, STEP, performance.now());
      tanksFeed.pushPub(pub()); tanksFeed.pushPriv(priv());
      for (const e of ev) tanksFeed.event(e);
      setTimeout(tick, STEP * 1000);
    };
    tick();
  }
  return <TanksPhone myUserId={100} send={(input) => { if (st) setInput(st, 100, input, st.elapsed); }} onEmote={e => toast(`Реакция ${e} — в бою она появится на ТВ`, 'info')} />;
}
