/**
 * Модуль игры «Танки» для платформы «Адыгэ»: телефон — джойстик, ТВ — экран.
 * Симуляция — в engine.ts, каталог машин и улучшений — в catalog.ts. Здесь: действия
 * игроков (вход с джойстика), тик 50 Гц, публичная вьюха для ТВ, приватная для телефона,
 * итоги по местам. Контракт — agent-ctx/7-tanks-contract.md.
 */
import crypto from 'node:crypto';
import type { GameModule, PlayerInfo, GameEvent, MatchResult } from '../../shared/src/index.ts';
import {
  createTanksState, advance, setInput, standings, isFinished, MAX_INPUT_RATE_HZ, mergeSettings, MAPS, WEATHER, GAME_MODES, matchParticipants, botsCount, BOT_MAX, ARTILLERY,
  parseTeamPrefs, resolveTeams, teamsBalanced, isOut, HILL_CAPTURE_S, HILL_TARGET, CTF_TARGET,
  type TanksState, type TanksEvent, type Tank, type Mode, type UpgradesMode, type GameMode,
} from './engine.ts';
import { normalizeLoadout, abilityOfTank, ABILITIES, type TankDef, type Loadout } from './catalog.ts';

export type { TanksState, TanksEvent } from './engine.ts';

const WEATHER_OPTIONS = [
  { value: 'auto', label: 'Как на карте' },
  ...(Object.keys(WEATHER) as Array<keyof typeof WEATHER>).map(w => ({ value: w, label: WEATHER[w].label })),
];

const MOD: GameModule = {
  id: 'tanks',
  name: 'Танки',
  version: '5.1.0',
  minPlayers: 2,
  maxPlayers: 8,

  /** Реальное время: сервер считает матч 50 раз в секунду (шаг ≤ 20 мс — управление мгновенное),
   *  телефоны шлют вход до 60 раз в секунду */
  realtime: { tickHz: 50, inputHz: MAX_INPUT_RATE_HZ },
  /** гараж игроков (выбранная машина и улучшения) — от серверного модуля tanks */
  loadouts: 'tanks',
  /** сколько всего машин в матче: игроки + боты комнаты (минимум проверяется по этому числу) */
  participants: (humans, options) => humans + botsCount(options),

  settingsSchema: {
    mode: { type: 'select', default: 'ffa', label: 'Режим', options: [{ value: 'ffa', label: 'Каждый за себя' }, { value: 'teams', label: 'Команды (нужно чётное число игроков)' }] },
    durationS: { type: 'number', default: 180, label: 'Длительность боя (сек; 30–900)' },
    upgrades: { type: 'select', default: 'full', label: 'Улучшения гаража', options: [{ value: 'full', label: 'Учитывать полностью' }, { value: 'cap2', label: 'Не выше 2-го уровня' }, { value: 'off', label: 'Только навык (без улучшений)' }] },
    powerups: { type: 'boolean', default: true, label: 'Бонусы на поле (аптечка, ускорение, мины, дым, снаряды, ярость)' },
    mapId: { type: 'number', default: 0, label: `Карта (0–${MAPS.length - 1}: ${MAPS.map(m => m.name).join(', ')})` },
    weather: { type: 'select', default: 'auto', label: 'Погода', options: WEATHER_OPTIONS },
    gameMode: { type: 'select', default: 'deathmatch', label: 'Режим боя', options: GAME_MODES.map(g => ({ value: g.id, label: g.name, hint: g.hint })) },
    bots: { type: 'number', default: 0, label: `Боты (0–${BOT_MAX}): серверные машины без телефона — добирают команды и заполняют арену` },
    artillery: { type: 'select', default: 'off', label: 'Миномётный обстрел', options: [{ value: 'off', label: 'Выкл' }, { value: 'rare', label: 'Редко (2 зоны раз в 32 с)' }, { value: 'often', label: 'Часто (4 зоны раз в 20 с)' }] },
  },

  /**
   * Проверка перед стартом: команды — только с чётным числом игроков и уравновешенными сторонами
   * (выбор в лобби), дуэль — ровно двое, звенья — 4 или 6, флаг — чётное число от четырёх
   */
  validateStart(humans, options) {
    // проверяем тот же состав, что получит createState: игроки + боты
    const players = matchParticipants(humans, options);
    const st = mergeSettings(options);
    const gm = st.gameMode;
    if (players.length > 8) return `С ботами получается ${players.length} машин — максимум 8. Уменьшите число ботов`;
    if (gm === 'squads' && players.length !== 4 && players.length !== 6) {
      return 'Для «Звеньев» нужно 4 или 6 игроков (2×2 или 3×3)';
    }
    if (gm === 'ctf' && (players.length % 2 !== 0 || players.length < 4)) {
      return 'Для «Захвата флага» нужно чётное число игроков — от четырёх';
    }
    if (gm === 'duel' && players.length !== 2) {
      return 'Для «Дуэли» нужно ровно два игрока';
    }
    if (gm === 'lastman' && st.mode === 'teams') {
      return '«Последний герой» играется только в режиме «Каждый за себя»';
    }
    if (st.mode === 'teams') {
      if (players.length % 2 !== 0) return 'Для режима «Команды» нужно чётное число игроков';
      // стороны из лобби: выбранные — как выбрали, остальные добираются в меньшую команду; итог должен быть поровну
      const teams = resolveTeams(players, 'teams', parseTeamPrefs(options.teams));
      if (!teamsBalanced(teams)) {
        const red = teams.filter(t => t === 'red').length;
        return `Команды не уравновешены: красных ${red}, синих ${players.length - red}. Выберите стороны в лобби поровну`;
      }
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
    const t = state.elapsed;
    return {
      game: 'tanks',
      status: state.status,
      settings: state.settings,
      arena: state.arena,
      map: state.map,
      obstacles: state.obstacles,
      obstaclesVersion: state.obstaclesVersion,
      zones: state.zones,
      weather: state.weather,
      gameMode: state.gameMode,
      finalMinute: state.finalMinute,
      suddenDeath: state.suddenDeath,
      result: state.result,
      control: state.control ? { x: state.control.x, y: state.control.y, r: state.control.r, holder: state.control.holder, capturer: state.control.capturer, progress: r2(state.control.progress / 2.5) } : null,
      // «Царь горы»: зона, ротация и порог; «Захват флага»: флаги; «Звенья»: запас возрождений команд
      hill: state.hill ? {
        x: state.hill.x, y: state.hill.y, r: state.hill.r, holder: state.hill.holder, capturer: state.hill.capturer, progress: r2(state.hill.progress / HILL_CAPTURE_S),
        index: state.hill.index, total: state.hillSpots.length, nextIn: r1(Math.max(0, state.hill.nextAt - t)), next: state.hill.next, target: HILL_TARGET,
      } : null,
      flags: state.flags.map(f => ({ team: f.team, x: r1(f.x), y: r1(f.y), carrierId: f.carrierId, home: f.home, returnIn: !f.home && f.carrierId == null ? r1(Math.max(0, f.returnAt - t)) : 0 })),
      teamRespawns: state.teamRespawns ? { ...state.teamRespawns } : null,
      flagTarget: state.gameMode === 'ctf' ? CTF_TARGET : null,
      // миномётный обстрел: отмеченные зоны и сколько секунд до удара
      barrage: state.barrage.map(b => ({ x: r1(b.x), y: r1(b.y), r: b.r, in: r1(Math.max(0, b.at - t)) })),
      // самонаводящиеся ракеты и точки падения залпа «Вулкана»
      missiles: state.missiles.map(m => ({ id: m.id, ownerId: m.ownerId, x: r1(m.x), y: r1(m.y), angle: r1(m.angle), targetId: m.targetId })),
      mortars: state.mortars.map(m => ({ id: m.id, x: r1(m.x), y: r1(m.y), in: r1(Math.max(0, m.at - t)) })),
      winReason: state.winReason,
      players: state.players.map(p => ({ ...publicTank(p, t), bot: !!p.bot, flag: state.flags.find(f => f.carrierId === p.id)?.team ?? null, out: isOut(state, p), fc: p.score.flagCaptures, fr: p.score.flagReturns, jam: r1(Math.max(0, p.jamUntil - t)) })),
      shells: state.shells.map(s => ({ id: s.id, ownerId: s.ownerId, x: r1(s.x), y: r1(s.y), vx: s.vx, vy: s.vy, life: s.life, kind: s.kind, bounces: s.bounces })),
      powerups: state.powerups.map(p => ({ id: p.id, kind: p.kind, x: r1(p.x), y: r1(p.y) })),
      mines: state.mines.map(m => ({ id: m.id, ownerId: m.ownerId, x: r1(m.x), y: r1(m.y), armed: t - m.placedAt >= 1 })),
      smokes: state.smokes.map(sm => ({ id: sm.id, x: r1(sm.x), y: r1(sm.y), r: sm.r, bornAt: sm.bornAt, until: sm.until })),
      turrets: state.turrets.map(tr => ({
        id: tr.id, x: tr.x, y: tr.y, hp: Math.round(tr.hp), maxHp: 220, alive: tr.alive, respawnIn: tr.alive ? 0 : Math.max(0, tr.respawnAt - t),
        ownerId: tr.ownerId, team: tr.team, angle: r1(tr.angle), capture: r2(tr.capture / 2.5), capturer: tr.capturer,
      })),
      killFeed: state.killFeed,
      elapsed: t,
      timeLeft: state.timeLeft,
      countdownLeft: state.countdownLeft,
      serverNow: Date.now(),
    };
  },

  getPrivateView(state: TanksState, playerId: number) {
    const me = state.players.find(p => p.userId === playerId);
    const t = state.elapsed;
    const ab = me ? ABILITIES[me.abilityKind] : null;
    return {
      game: 'tanks',
      you: me ? me.id : null,
      status: state.status,
      timeLeft: state.timeLeft,
      countdownLeft: state.countdownLeft,
      // телефону хватает приватного снимка: время матча, погода и карта — тоже здесь;
      // serverNow — момент создания снимка ( QA «мгновенности управления» и синхронизация часов)
      serverNow: Date.now(),
      elapsed: t,
      weather: state.weather,
      map: { id: state.map.id, name: state.map.name },
      mode: state.settings.mode,
      gameMode: state.gameMode,
      finalMinute: state.finalMinute,
      suddenDeath: state.suddenDeath,
      control: state.control ? { x: state.control.x, y: state.control.y, r: state.control.r, holder: state.control.holder, progress: r2(state.control.progress / 2.5) } : null,
      hill: state.hill ? { x: state.hill.x, y: state.hill.y, r: state.hill.r, holder: state.hill.holder, progress: r2(state.hill.progress / HILL_CAPTURE_S), index: state.hill.index, total: state.hillSpots.length, nextIn: r1(Math.max(0, state.hill.nextAt - t)), next: state.hill.next, target: HILL_TARGET } : null,
      flags: state.flags.map(f => ({ team: f.team, x: r1(f.x), y: r1(f.y), carrierId: f.carrierId, home: f.home, returnIn: !f.home && f.carrierId == null ? r1(Math.max(0, f.returnAt - t)) : 0 })),
      flagTarget: state.gameMode === 'ctf' ? CTF_TARGET : null,
      teamRespawns: state.teamRespawns ? { ...state.teamRespawns } : null,
      barrage: state.barrage.map(b => ({ x: r1(b.x), y: r1(b.y), r: b.r, in: r1(Math.max(0, b.at - t)) })),
      mortars: state.mortars.map(m => ({ id: m.id, x: r1(m.x), y: r1(m.y), in: r1(Math.max(0, m.at - t)) })),
      // за моей машиной летит ракета — на телефоне предупреждение
      incoming: state.missiles.some(m => m.targetId === me?.id && m.ownerId !== me?.id) ? 1 : 0,
      // свой танк — целиком (для полоски HP, перезарядки, отсчёта возрождения)
      tank: me ? {
        ...publicTank(me, t), respawnIn: me.alive || isOut(state, me) ? 0 : Math.max(0, me.respawnAt - t), out: isOut(state, me), carrying: state.flags.find(f => f.carrierId === me.id)?.team ?? null, fc: me.score.flagCaptures, reload: me.reloadLeft, reloadTotal: me.stats.reload,
        ammo: { sel: me.ammoSel, ap: me.ammo.ap, he: me.ammo.he }, mines: me.mines, smokes: me.smokes,
        deployReadyIn: Math.max(0, me.deployReadyAt - t),
        ability: ab ? { kind: ab.kind, name: ab.name, short: ab.short, icon: ab.icon, cooldown: ab.cooldown, readyIn: Math.max(0, me.abilityReadyAt - t), activeUntil: abilityActiveUntil(me), jam: r1(Math.max(0, me.jamUntil - t)) } : null,
      } : null,
      // таблица — компактно
      board: state.players.map(p => ({ id: p.id, n: p.nickname, bot: !!p.bot, team: p.team, k: p.score.kills, d: p.score.deaths, hp: Math.max(0, Math.round(p.hp)), c: p.score.captures, pts: Math.floor(p.score.points), lvl: p.armsLevel, fc: p.score.flagCaptures })),
      killFeed: state.killFeed.slice(0, 4),
    };
  },

  isFinished,
  /** Турнир: победа стола — 3, ничья — 1, поражение — 0; в «Сетке на вылет» выживает только победитель стола */
  tournament: { winPoints: 3, drawPoints: 1, lossPoints: 0 },

  getResults(state: TanksState): MatchResult[] {
    if (!isFinished(state)) return [];
    const st = standings(state);
    // боты — не пользователи: в итогах матча (награды, достижения, турниры) их нет, места считаются по всем машинам
    return state.players.filter(p => !p.bot).map(p => {
      const row = st.find(s => s.userId === p.userId)!;
      return {
        userId: p.userId, place: row.place, draw: row.draw, score: row.score,
        stats: resultStats(state, p, row),
      };
    });
  },

  /** Контекст для достижений: места и все показатели игроков (контракт — в awards/achievements) */
  getMatchContext(state: TanksState) {
    const st = standings(state);
    return {
      gameModuleId: 'tanks', mode: state.settings.mode, gameMode: state.gameMode,
      winnerTeam: state.result?.winnerTeam ?? null, durationS: state.settings.durationS,
      players: state.players.filter(p => !p.bot).map(p => {
        const row = st.find(s => s.userId === p.userId)!;
        return { userId: p.userId, place: row.place, draw: row.draw, ...resultStats(state, p, row) };
      }),
    };
  },
};

function r1(n: number) { return Math.round(n * 10) / 10; }
function r2(n: number) { return Math.round(n * 100) / 100; }

/** до какого момента действует способность (для индикатора), 0 — не активна */
function abilityActiveUntil(p: Tank): number {
  return Math.max(p.dashUntil, p.fastReloadUntil, p.guardUntil, p.sniperUntil);
}

/** Показатели игрока для итогов: экономика, награды и достижения читают именно эти поля */
function resultStats(state: TanksState, p: Tank, row: ReturnType<typeof standings>[number]) {
  return {
    kills: row.kills, deaths: row.deaths, damage: row.damage, accuracy: Math.round(row.accuracy * 100), botKills: p.score.botKills, botDamage: Math.round(p.score.botDamage), tankAbility: p.abilityKind,
    shots: p.score.shots, hits: p.score.hits,
    tank: p.tankId, mode: state.settings.mode, gameMode: state.gameMode, team: state.settings.mode === 'teams' ? p.team : null,
    captures: row.captures, turrets: row.turrets,
    bestStreak: p.score.bestStreak, firstBlood: p.score.firstBlood, leaderKills: p.score.leaderKills, revenges: p.score.revenges,
    ricochetKills: p.score.ricochetKills, mineKills: p.score.mineKills, ramKills: p.score.ramKills, turretKills: p.score.turretKills,
    survived: state.gameMode === 'lastman' ? (p.alive ? 1 : 0) : 0,
    points: Math.floor(p.score.points), armsLevel: p.armsLevel,
    flagCaptures: p.score.flagCaptures, flagReturns: p.score.flagReturns,
  };
}

/** Публичный танк: без входа игрока (его знает только сервер) и без служебных полей */
function publicTank(p: Tank, elapsed: number) {
  return {
    id: p.id, userId: p.userId, nickname: p.nickname, team: p.team, tankId: p.tankId, camo: p.camo || null, armsLevel: p.armsLevel,
    x: r1(p.x), y: r1(p.y), angle: p.angle, turret: p.turret, vx: r1(p.vx), vy: r1(p.vy),
    hp: Math.max(0, Math.round(p.hp * 10) / 10), maxHp: p.stats.hp,
    alive: p.alive, respawnIn: p.alive ? 0 : Math.max(0, p.respawnAt - elapsed), shield: p.shieldUntil, boost: p.boostUntil,
    guard: p.guardUntil, rage: p.rageUntil, dash: p.dashUntil, fastReload: p.fastReloadUntil, sniper: p.sniperUntil, ammo: p.ammoSel,
    flash: p.flash, radius: p.stats.radius, cls: p.cls,
    kills: p.score.kills, deaths: p.score.deaths, dmg: Math.round(p.score.damage), captures: p.score.captures,
    streak: p.score.streak, bestStreak: p.score.bestStreak, points: r1(p.score.points),
  };
}

export default MOD;
export type { Mode, UpgradesMode, GameMode };
