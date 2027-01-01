/**
 * Модуль игры «Танки» для платформы «Адыгэ»: телефон — джойстик, ТВ — экран.
 * Симуляция — в engine.ts, каталог машин и улучшений — в catalog.ts. Здесь: действия
 * игроков (вход с джойстика), тик 20 Гц, публичная вьюха для ТВ, приватная для телефона,
 * итоги по местам. Контракт — agent-ctx/7-tanks-contract.md.
 */
import crypto from 'node:crypto';
import type { GameModule, PlayerInfo, GameEvent, MatchResult } from '../../shared/src/index.ts';
import {
  createTanksState, advance, setInput, standings, isFinished, MAX_INPUT_RATE_HZ, mergeSettings, MAPS,
  type TanksState, type TanksEvent, type Tank, type Mode, type UpgradesMode,
} from './engine.ts';
import { TANK_CATALOG, normalizeLoadout, type TankDef, type Loadout } from './catalog.ts';

export type { TanksState, TanksEvent } from './engine.ts';

const MOD: GameModule = {
  id: 'tanks',
  name: 'Танки',
  version: '1.0.0',
  minPlayers: 2,
  maxPlayers: 8,

  /** Реальное время: сервер считает матч 20 раз в секунду, телефоны шлют вход до 30 раз в секунду */
  realtime: { tickHz: 20, inputHz: MAX_INPUT_RATE_HZ },
  /** гараж игроков (выбранная машина и улучшения) — от серверного модуля tanks */
  loadouts: 'tanks',

  settingsSchema: {
    mode: { type: 'select', default: 'ffa', label: 'Режим', options: [{ value: 'ffa', label: 'Каждый за себя' }, { value: 'teams', label: 'Команды (нужно чётное число игроков)' }] },
    durationS: { type: 'number', default: 180, label: 'Длительность боя (сек; 30–900)' },
    upgrades: { type: 'select', default: 'full', label: 'Улучшения гаража', options: [{ value: 'full', label: 'Учитывать полностью' }, { value: 'cap2', label: 'Не выше 2-го уровня' }, { value: 'off', label: 'Только навык (без улучшений)' }] },
    powerups: { type: 'boolean', default: true, label: 'Бонусы на поле (аптечка, ускорение)' },
    mapId: { type: 'number', default: 0, label: `Карта (0–${MAPS.length - 1}: ${MAPS.map(m => m.name).join(', ')})` },
  },

  /** Проверка перед стартом: команды — только с чётным числом игроков */
  validateStart(players, options) {
    if (mergeSettings(options).mode === 'teams' && players.length % 2 !== 0) {
      return 'Для режима «Команды» нужно чётное число игроков';
    }
    return null;
  },

  createState(players: PlayerInfo[], options: Record<string, any>): TanksState {
    const settings = { ...options };
    // служебные поля менеджера комнат: гаражи игроков и каталог (правки админа)
    const loadouts = (options.__loadouts || undefined) as Record<number, Loadout | null> | undefined;
    const catalog = (options.__catalog || undefined) as TankDef[] | undefined;
    delete settings.__loadouts; delete settings.__catalog;
    return createTanksState(
      players.map(p => ({ userId: p.userId, nickname: p.nickname })),
      settings, crypto.randomInt(1, 2 ** 31), loadouts, catalog,
    );
  },

  /** Вход с джойстика: только сохранить намерение игрока, симуляция — в тике */
  onInput(state: TanksState, playerId: number, input: unknown, _now: number): { state: TanksState; events: GameEvent[] } {
    setInput(state, playerId, input, state.elapsed);
    return { state, events: [] };
  },

  onAction(state: TanksState, playerId: number, action: string, data: any) {
    if (action === 'input') return MOD.onInput!(state, playerId, data, Date.now());
    return { state, events: [{ type: 'error', data: { message: `Неизвестное действие: ${action}` } }] };
  },

  onTick(state: TanksState, now: number): { state: TanksState; events: GameEvent[] } {
    const last = state.lastTickAt ?? now;
    const events = advance(state, (now - last) / 1000, now);
    return { state, events: events as unknown as GameEvent[] };
  },

  getPublicView(state: TanksState) {
    return {
      game: 'tanks',
      status: state.status,
      settings: state.settings,
      arena: state.arena,
      map: state.map,
      obstacles: state.obstacles,
      players: state.players.map(p => publicTank(p, state.elapsed)),
      shells: state.shells.map(s => ({ id: s.id, ownerId: s.ownerId, x: r1(s.x), y: r1(s.y), vx: s.vx, vy: s.vy, life: s.life })),
      powerups: state.powerups.map(p => ({ id: p.id, kind: p.kind, x: r1(p.x), y: r1(p.y) })),
      killFeed: state.killFeed,
      elapsed: state.elapsed,
      timeLeft: state.timeLeft,
      countdownLeft: state.countdownLeft,
      serverNow: Date.now(),
    };
  },

  getPrivateView(state: TanksState, playerId: number) {
    const me = state.players.find(p => p.userId === playerId);
    return {
      game: 'tanks',
      you: me ? me.id : null,
      status: state.status,
      timeLeft: state.timeLeft,
      countdownLeft: state.countdownLeft,
      // свой танк — целиком (для полоски HP, перезарядки, отсчёта возрождения)
      tank: me ? { ...publicTank(me, state.elapsed), respawnIn: me.alive ? 0 : Math.max(0, me.respawnAt - state.elapsed), reload: me.reloadLeft, reloadTotal: me.stats.reload } : null,
      // таблица — компактно
      board: state.players.map(p => ({ id: p.id, n: p.nickname, team: p.team, k: p.score.kills, d: p.score.deaths, hp: Math.max(0, Math.round(p.hp)) })),
      killFeed: state.killFeed.slice(0, 4),
    };
  },

  isFinished,
  getResults(state: TanksState): MatchResult[] {
    if (!isFinished(state)) return [];
    const st = standings(state);
    return state.players.map(p => {
      const row = st.find(s => s.userId === p.userId)!;
      return {
        userId: p.userId, place: row.place, draw: row.draw, score: row.score,
        stats: { kills: row.kills, deaths: row.deaths, damage: row.damage, accuracy: Math.round(row.accuracy * 100), tank: p.tankId, mode: state.settings.mode, team: state.settings.mode === 'teams' ? p.team : null },
      };
    });
  },

  getMatchContext(state: TanksState) {
    return { gameModuleId: 'tanks', mode: state.settings.mode, winnerTeam: state.result?.winnerTeam ?? null, durationS: state.settings.durationS };
  },
};

function r1(n: number) { return Math.round(n * 10) / 10; }

/** Публичный танк: без входа игрока (его знает только сервер) и без служебных полей */
function publicTank(p: Tank, elapsed: number) {
  return {
    id: p.id, userId: p.userId, nickname: p.nickname, team: p.team, tankId: p.tankId,
    x: r1(p.x), y: r1(p.y), angle: p.angle, turret: p.turret,
    hp: Math.max(0, Math.round(p.hp * 10) / 10), maxHp: p.stats.hp,
    alive: p.alive, respawnIn: p.alive ? 0 : Math.max(0, p.respawnAt - elapsed), shield: p.shieldUntil, boost: p.boostUntil,
    flash: p.flash, radius: p.stats.radius,
    kills: p.score.kills, deaths: p.score.deaths, dmg: Math.round(p.score.damage),
  };
}

export default MOD;
export type { Mode, UpgradesMode };
