/**
 * Демо «Танков» на телефоне без сервера (только в разработке): /play/#tanks-mock.
 * Двигатель с ботами гоняется локально; «мой» танк — первый, им управляет джойстик.
 */
import { createTanksState, advance, STEP, setInput, type TanksState } from '../../../games/tanks/engine';
import { tanksFeed } from './tanksFeed';
import { TanksPhone } from './Tanks';
import { applyLiquidGlass } from '../../../shared/src/liquid-glass/runtime';
import { GLASS_DEFAULTS } from '../../../shared/src/liquid-glass/config';

export function TanksMockHarness() {
  let st: TanksState | null = null;
  if (!st) {
    applyLiquidGlass({ cfg: GLASS_DEFAULTS, theme: { cardBg: '#12172e', textColor: '#e8ecf5', accent: '#22d3ee' } });
    st = createTanksState(
      [0, 1, 2, 3].map(i => ({ userId: 100 + i, nickname: ['Аслан', 'Нарт', 'Тамара', 'Марьян'][i], loadout: { tankId: ['aslan', 'veter', 'sokol', 'nart'][i], upgrades: { engine: 0, armor: 0, gun: 0, reload: 0 } } })),
      { mode: 'ffa', durationS: 180, powerups: true, mapId: 0 }, 3,
    );
    const state = st;
    const pub = () => ({
      game: 'tanks', status: state.status, settings: state.settings, arena: state.arena, map: state.map, obstacles: state.obstacles,
      players: state.players.map(p => ({ id: p.id, userId: p.userId, nickname: p.nickname, team: p.team, tankId: p.tankId, x: p.x, y: p.y, angle: p.angle, turret: p.turret, hp: p.hp, maxHp: p.stats.hp, alive: p.alive, respawnIn: 0, shield: p.shieldUntil, boost: p.boostUntil, flash: p.flash, radius: p.stats.radius, kills: p.score.kills, deaths: p.score.deaths })),
      shells: state.shells, powerups: state.powerups, killFeed: state.killFeed, elapsed: state.elapsed, timeLeft: state.timeLeft, countdownLeft: state.countdownLeft, serverNow: Date.now(),
    });
    const priv = (me = 100) => {
      const m = state.players.find(p => p.userId === me)!;
      return {
        game: 'tanks', you: m.id, status: state.status, timeLeft: state.timeLeft, countdownLeft: state.countdownLeft,
        tank: { ...pub().players[m.id], respawnIn: m.alive ? 0 : Math.max(0, m.respawnAt - state.elapsed), reload: m.reloadLeft, reloadTotal: m.stats.reload },
        board: state.players.map(p => ({ id: p.id, n: p.nickname, team: p.team, k: p.score.kills, d: p.score.deaths, hp: Math.max(0, Math.round(p.hp)) })),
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
  return <TanksPhone myUserId={100} send={(input) => { if (st) setInput(st, 100, input, st.elapsed); }} />;
}
