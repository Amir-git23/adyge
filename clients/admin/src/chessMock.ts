// ============================================================
//  МОК-ДАННЫЕ АДМИНКИ — шахматы и турниры (контракт agent-ctx/3-chess-contract.md §5).
//  Используются ТОЛЬКО когда адрес страницы содержит «mock»:
//    #tournaments-mock  — вкладка «Турниры» (список, создание, детали, сетка, судейство)
//    #rooms-mock        — вкладка «Комнаты» с шахматной комнатой в лобби
//  Форма объектов повторяет ответы сервера: /api/admin/modules, /api/admin/users,
//  /api/admin/rooms, /api/admin/tournaments, /api/admin/tournaments/:id.
// ============================================================

export function isAdminMockHash(hash: string = window.location.hash): boolean {
  return hash.includes('mock');
}

export const MOCK_MODULES = [
  { id: 'chess', name: 'Шахматы', version: '1.0.0', min_players: 2, max_players: 2 },
  { id: 'mountain_aul', name: 'Тайна горного аула', version: '2.3.0', min_players: 5, max_players: 50 },
];

export const MOCK_USERS = [
  { id: 1, nickname: 'Аслан', rating: 1240 }, { id: 2, nickname: 'Мурат', rating: 1385 },
  { id: 3, nickname: 'Люда', rating: 1105 }, { id: 4, nickname: 'Амин', rating: 1520 },
  { id: 5, nickname: 'Беслан', rating: 990 }, { id: 6, nickname: 'Дина', rating: 1310 },
  { id: 7, nickname: 'Заур', rating: 1180 }, { id: 8, nickname: 'Камила', rating: 1440 },
  { id: 9, nickname: 'Тимур', rating: 1060 }, { id: 10, nickname: 'Арина', rating: 1275 },
  { id: 11, nickname: 'Руслан', rating: 1195 }, { id: 12, nickname: 'Лейла', rating: 1330 },
];
const user = (id: number) => MOCK_USERS.find(u => u.id === id)!;

// ─── Комнаты ───────────────────────────────────────────────────────────────

export const MOCK_ROOMS = [
  {
    id: 311, joinCode: 'CH7K2', gameModuleId: 'chess', gameName: 'Шахматы', status: 'lobby', isActive: true,
    players: [{ userId: 1, nickname: 'Аслан', ready: true, online: true }, { userId: 2, nickname: 'Мурат', ready: false, online: true }],
    settings: { baseMinutes: 10, incrementSeconds: 5, variant: 'standard', whiteUserId: null, tiebreak: false, armageddon: { whiteMinutes: 3, blackMinutes: 2 }, voiceEnabled: true },
  },
  {
    id: 310, joinCode: 'BL73Q', gameModuleId: 'chess', gameName: 'Шахматы', status: 'playing', isActive: false,
    players: [{ userId: 3, nickname: 'Люда', ready: true, online: true }, { userId: 4, nickname: 'Амин', ready: true, online: true }],
    settings: { baseMinutes: 3, incrementSeconds: 2, variant: '960', whiteUserId: 4, tiebreak: true, armageddon: { whiteMinutes: 4, blackMinutes: 3 }, voiceEnabled: true, tournamentId: 12, roundNumber: 1, tableNumber: 2 },
  },
  {
    id: 305, joinCode: 'AUL18', gameModuleId: 'mountain_aul', gameName: 'Тайна горного аула', status: 'lobby', isActive: false,
    players: [5, 6, 7, 8, 9].map(id => ({ userId: id, nickname: user(id).nickname, ready: true, online: true })),
    settings: { revealSeconds: 30, stageSeconds: 20, mafiaCount: 1, doctorCount: 1, commissarCount: 1 },
  },
];

// ─── Турниры: список ───────────────────────────────────────────────────────

export const MOCK_TOURNAMENTS = [
  { id: 12, name: 'Вечерний блиц · сетка', gameName: 'Шахматы', currentRound: 2, roundsPlanned: 3, participantsCount: 8, status: 'active' },
  { id: 11, name: 'Рапид по-швейцарски', gameName: 'Шахматы', currentRound: 3, roundsPlanned: 3, participantsCount: 6, status: 'active' },
  { id: 10, name: 'Кубок аула', gameName: 'Тайна горного аула', currentRound: 0, roundsPlanned: 3, participantsCount: 8, status: 'draft' },
  { id: 9, name: 'Блиц до полуночи', gameName: 'Шахматы', currentRound: 3, roundsPlanned: 3, participantsCount: 4, status: 'finished' },
];

// ─── Турнир 12: сетка на вылет, 8 участников, туры 1–2 сыграны/идут, финал ждёт ──

/** игрок стола: side — цвет для шахмат, draw — ничья */
const tp = (userId: number, place: number | null, points: number, side: 'w' | 'b' | null = null, draw = false) =>
  ({ userId, nickname: user(userId).nickname, place, points, side, draw });

function table(id: number, tableNumber: number, status: string, players: any[], extra: any = {}) {
  return { id, tableNumber, status, roomId: 4000 + id, joinCode: status === 'playing' || status === 'active' ? `T${id}B${tableNumber}` : null, players, tiebreak: false, rematchCount: 0, whiteUserId: null, scoreText: null, ...extra };
}

export const MOCK_TOURNAMENT_12 = {
  id: 12, name: 'Вечерний блиц · сетка', status: 'active', gameModuleId: 'chess', gameName: 'Шахматы',
  format: 'single_elim', formatLabel: 'Сетка на вылет', lives: null, roundsPlanned: 3, currentRound: 2,
  settings: { baseMinutes: 3, incrementSeconds: 2, variant: 'standard', tiebreak: true, armageddon: { whiteMinutes: 3, blackMinutes: 2 }, autoAdvance: true },
  autoAdvance: true,
  createdAt: Date.now() - 1000 * 60 * 95, startedAt: Date.now() - 1000 * 60 * 80, finishedAt: null,
  participants: [
    { userId: 4, nickname: 'Амин', points: 1, wins: 1, losses: 0, draws: 0, totalScore: 1, rating: 1520, eliminated: false, outPlace: null, rank: 1, byes: 0, tiebreaks: null, whiteCount: 1, blackCount: 0 },
    { userId: 12, nickname: 'Лейла', points: 1, wins: 1, losses: 0, draws: 0, totalScore: 1, rating: 1330, eliminated: false, outPlace: null, rank: 2, byes: 0, tiebreaks: null, whiteCount: 0, blackCount: 1 },
    { userId: 2, nickname: 'Мурат', points: 1, wins: 1, losses: 0, draws: 0, totalScore: 1, rating: 1385, eliminated: false, outPlace: null, rank: 3, byes: 0, tiebreaks: null, whiteCount: 1, blackCount: 0 },
    { userId: 8, nickname: 'Камила', points: 1, wins: 1, losses: 0, draws: 0, totalScore: 1, rating: 1440, eliminated: false, outPlace: null, rank: 4, byes: 0, tiebreaks: null, whiteCount: 0, blackCount: 1 },
    { userId: 6, nickname: 'Дина', points: 0, wins: 0, losses: 1, draws: 0, totalScore: 0, rating: 1310, eliminated: true, outPlace: 5, rank: null, byes: 0, tiebreaks: null, whiteCount: 1, blackCount: 0 },
    { userId: 1, nickname: 'Аслан', points: 0, wins: 0, losses: 1, draws: 0, totalScore: 0, rating: 1240, eliminated: true, outPlace: 6, rank: null, byes: 0, tiebreaks: null, whiteCount: 1, blackCount: 0 },
    { userId: 10, nickname: 'Арина', points: 0, wins: 0, losses: 1, draws: 0, totalScore: 0, rating: 1275, eliminated: true, outPlace: 7, rank: null, byes: 0, tiebreaks: null, whiteCount: 0, blackCount: 1 },
    { userId: 5, nickname: 'Беслан', points: 0, wins: 0, losses: 1, draws: 0, totalScore: 0, rating: 990, eliminated: true, outPlace: 8, rank: null, byes: 0, tiebreaks: null, whiteCount: 0, blackCount: 1 },
  ],
  rounds: [
    {
      roundNumber: 1, status: 'finished', startedAt: Date.now() - 1000 * 60 * 80, finishedAt: Date.now() - 1000 * 60 * 55,
      tables: [
        table(1, 1, 'finished', [tp(4, 1, 1, 'w'), tp(5, 2, 0, 'b')], { whiteUserId: 4, scoreText: '1–0' }),
        table(2, 2, 'finished', [tp(6, 2, 0, 'w'), tp(12, 1, 1, 'b')], { whiteUserId: 6, scoreText: '0–1' }),
        // основная партия закончилась вничью → Армагеддон на том же столе, Мурат победил
        table(3, 3, 'finished', [tp(2, 1, 1, 'w'), tp(10, 2, 0, 'b')], { whiteUserId: 2, scoreText: '1–0', rematchCount: 1, tiebreak: false }),
        table(4, 4, 'finished', [tp(1, 2, 0, 'w'), tp(8, 1, 1, 'b')], { whiteUserId: 1, scoreText: '0–1' }),
      ],
    },
    {
      roundNumber: 2, status: 'playing', startedAt: Date.now() - 1000 * 60 * 20, finishedAt: null,
      tables: [
        table(5, 5, 'playing', [tp(12, null, 0, 'w'), tp(4, null, 0, 'b')], { whiteUserId: 12, joinCode: 'SF1K9' }),
        // ничья в полуфинале → сейчас идёт тай-брейк (Армагеддон), цвет изменён
        table(6, 6, 'playing', [tp(2, null, 0, 'w'), tp(8, null, 0, 'b')], { whiteUserId: 2, joinCode: 'SF2M3', rematchCount: 1, tiebreak: true }),
      ],
    },
    {
      roundNumber: 3, status: 'pending', startedAt: null, finishedAt: null,
      tables: [table(7, 7, 'waiting', [], {})],
    },
  ],
  // посев по рейтингу, байи — верхним сеяным (здесь их нет: 8 участников = степень двойки)
  bracket: {
    size: 8,
    seeds: [4, 8, 2, 12, 6, 10, 1, 5].map((userId, i) => ({ userId, seed: i + 1 })),
    matches: [
      { roundNumber: 1, tableNumber: 1, tableId: 1, players: [4, 5], winnerUserId: 4, scoreText: '1–0' },
      { roundNumber: 1, tableNumber: 2, tableId: 2, players: [12, 6], winnerUserId: 12, scoreText: '0–1' },
      { roundNumber: 1, tableNumber: 3, tableId: 3, players: [2, 10], winnerUserId: 2, scoreText: '1–0' },
      { roundNumber: 1, tableNumber: 4, tableId: 4, players: [8, 1], winnerUserId: 8, scoreText: '0–1' },
      { roundNumber: 2, tableNumber: 5, tableId: 5, players: [4, 12], winnerUserId: null, scoreText: null },
      { roundNumber: 2, tableNumber: 6, tableId: 6, players: [2, 8], winnerUserId: null, scoreText: null },
      { roundNumber: 3, tableNumber: 7, tableId: 7, players: [null, null], winnerUserId: null, scoreText: null },
    ],
  },
  myMatch: null,
};

// ─── Турнир 11: швейцарка, 6 участников, туры 1–2 сыграны, тур 3 идёт; autoAdvance выключен ──

export const MOCK_TOURNAMENT_11 = {
  id: 11, name: 'Рапид по-швейцарски', status: 'active', gameModuleId: 'chess', gameName: 'Шахматы',
  format: 'swiss', formatLabel: 'Швейцарская система', lives: null, roundsPlanned: 3, currentRound: 3,
  settings: { baseMinutes: 10, incrementSeconds: 5, variant: 'standard', tiebreak: false, autoAdvance: false },
  autoAdvance: false,
  createdAt: Date.now() - 1000 * 60 * 150, startedAt: Date.now() - 1000 * 60 * 140, finishedAt: null,
  participants: [
    // очки → Бухгольц → Бергер → победы
    { userId: 9, nickname: 'Тимур', points: 2, wins: 2, losses: 0, draws: 0, totalScore: 2, rating: 1060, eliminated: false, outPlace: null, rank: 1, byes: 0, tiebreaks: { buchholz: 3.5, berger: 5.5 }, whiteCount: 2, blackCount: 1 },
    { userId: 10, nickname: 'Арина', points: 1.5, wins: 1, losses: 0, draws: 1, totalScore: 1.5, rating: 1275, eliminated: false, outPlace: null, rank: 2, byes: 0, tiebreaks: { buchholz: 4, berger: 4.5 }, whiteCount: 2, blackCount: 1 },
    { userId: 11, nickname: 'Руслан', points: 1, wins: 0, losses: 0, draws: 2, totalScore: 1, rating: 1195, eliminated: false, outPlace: null, rank: 3, byes: 0, tiebreaks: { buchholz: 4, berger: 3 }, whiteCount: 1, blackCount: 2 },
    { userId: 7, nickname: 'Заур', points: 1, wins: 1, losses: 1, draws: 0, totalScore: 1, rating: 1180, eliminated: false, outPlace: null, rank: 4, byes: 1, tiebreaks: { buchholz: 3, berger: 2 }, whiteCount: 1, blackCount: 1 },
    { userId: 3, nickname: 'Люда', points: 0.5, wins: 0, losses: 1, draws: 1, totalScore: 0.5, rating: 1105, eliminated: false, outPlace: null, rank: 5, byes: 0, tiebreaks: { buchholz: 3.5, berger: 1 }, whiteCount: 1, blackCount: 2 },
    { userId: 5, nickname: 'Беслан', points: 0, wins: 0, losses: 2, draws: 0, totalScore: 0, rating: 990, eliminated: false, outPlace: null, rank: 6, byes: 0, tiebreaks: { buchholz: 4.5, berger: 0 }, whiteCount: 2, blackCount: 1 },
  ],
  rounds: [
    {
      roundNumber: 1, status: 'finished', startedAt: Date.now() - 1000 * 60 * 140, finishedAt: Date.now() - 1000 * 60 * 110,
      tables: [
        table(11, 1, 'finished', [tp(3, 2, 0, 'w'), tp(9, 1, 1, 'b')], { whiteUserId: 3, scoreText: '0–1' }),
        table(12, 2, 'finished', [tp(10, 1, 0.5, 'w', true), tp(11, 1, 0.5, 'b', true)], { whiteUserId: 10, scoreText: '½–½' }),
        table(13, 3, 'finished', [tp(7, 1, 1, 'w'), tp(5, 2, 0, 'b')], { whiteUserId: 7, scoreText: '1–0' }),
      ],
    },
    {
      roundNumber: 2, status: 'finished', startedAt: Date.now() - 1000 * 60 * 100, finishedAt: Date.now() - 1000 * 60 * 60,
      tables: [
        table(14, 4, 'finished', [tp(9, 1, 0.5, 'w', true), tp(10, 1, 0.5, 'b', true)], { whiteUserId: 9, scoreText: '½–½' }),
        table(15, 5, 'finished', [tp(11, 1, 0.5, 'w', true), tp(3, 1, 0.5, 'b', true)], { whiteUserId: 11, scoreText: '½–½' }),
        table(16, 6, 'finished', [tp(10, 1, 1, 'w'), tp(5, 2, 0, 'b')], { whiteUserId: 10, scoreText: '1–0' }),
      ],
    },
    {
      roundNumber: 3, status: 'playing', startedAt: Date.now() - 1000 * 60 * 8, finishedAt: null,
      tables: [
        table(17, 7, 'playing', [tp(9, null, 0, 'w'), tp(11, null, 0, 'b')], { whiteUserId: 9, joinCode: 'R3A1' }),
        table(18, 8, 'playing', [tp(3, null, 0, 'w'), tp(10, null, 0, 'b')], { whiteUserId: 3, joinCode: 'R3B2' }),
        // бай — нижнему в таблице, у кого его ещё не было
        table(19, 9, 'finished', [{ userId: 7, nickname: 'Заур', place: 1, points: 1, side: null, draw: false }], { scoreText: null, bye: true }),
      ],
    },
  ],
  bracket: null,
  myMatch: null,
};

// ─── Турнир 10: «Тайна горного аула», черновик — старая форма данных (без draws/tiebreaks) ───

export const MOCK_TOURNAMENT_10 = {
  id: 10, name: 'Кубок аула', status: 'draft', gameModuleId: 'mountain_aul', gameName: 'Тайна горного аула',
  format: 'rounds', formatLabel: 'Турнирная таблица', lives: null, roundsPlanned: 3, currentRound: 0,
  settings: {}, createdAt: Date.now() - 1000 * 60 * 10, startedAt: null, finishedAt: null,
  participants: [5, 6, 7, 8, 9, 1, 2, 3].map((id, i) => ({
    userId: id, nickname: user(id).nickname, points: 0, wins: 0, totalScore: 0, rating: user(id).rating, losses: 0,
    eliminated: false, outPlace: null, rank: i + 1,
  })),
  rounds: [],
  myMatch: null,
};

// ─── Турнир 9: завершённый блиц по круговой (ничьи, тай-брейки Бухгольца/Бергера) ───

export const MOCK_TOURNAMENT_9 = {
  id: 9, name: 'Блиц до полуночи', status: 'finished', gameModuleId: 'chess', gameName: 'Шахматы',
  format: 'rounds', formatLabel: 'Турнирная таблица', lives: null, roundsPlanned: 3, currentRound: 3,
  settings: { baseMinutes: 3, incrementSeconds: 2, autoAdvance: true }, autoAdvance: true,
  createdAt: Date.now() - 1000 * 60 * 60 * 26, startedAt: Date.now() - 1000 * 60 * 60 * 25, finishedAt: Date.now() - 1000 * 60 * 60 * 22,
  participants: [
    { userId: 8, nickname: 'Камила', points: 2.5, wins: 2, losses: 0, draws: 1, totalScore: 2.5, rating: 1440, eliminated: false, outPlace: null, rank: 1, byes: 0, tiebreaks: { buchholz: 3.5, berger: 6.5 }, whiteCount: 2, blackCount: 1 },
    { userId: 12, nickname: 'Лейла', points: 2, wins: 2, losses: 1, draws: 0, totalScore: 2, rating: 1330, eliminated: false, outPlace: null, rank: 2, byes: 0, tiebreaks: { buchholz: 3.5, berger: 5 }, whiteCount: 1, blackCount: 2 },
    { userId: 4, nickname: 'Амин', points: 1.5, wins: 1, losses: 1, draws: 1, totalScore: 1.5, rating: 1520, eliminated: false, outPlace: null, rank: 3, byes: 0, tiebreaks: { buchholz: 3.5, berger: 3.5 }, whiteCount: 2, blackCount: 1 },
    { userId: 6, nickname: 'Дина', points: 0, wins: 0, losses: 3, draws: 0, totalScore: 0, rating: 1310, eliminated: false, outPlace: null, rank: 4, byes: 0, tiebreaks: { buchholz: 3.5, berger: 0 }, whiteCount: 1, blackCount: 2 },
  ],
  rounds: [
    { roundNumber: 1, status: 'finished', tables: [
      table(21, 1, 'finished', [tp(8, 1, 0.5, 'w', true), tp(4, 1, 0.5, 'b', true)], { whiteUserId: 8, scoreText: '½–½' }),
      table(22, 2, 'finished', [tp(12, 1, 1, 'w'), tp(6, 2, 0, 'b')], { whiteUserId: 12, scoreText: '1–0' }),
    ] },
    { roundNumber: 2, status: 'finished', tables: [
      table(23, 3, 'finished', [tp(8, 1, 1, 'w'), tp(12, 2, 0, 'b')], { whiteUserId: 8, scoreText: '1–0' }),
      table(24, 4, 'finished', [tp(4, 1, 1, 'w'), tp(6, 2, 0, 'b')], { whiteUserId: 4, scoreText: '1–0' }),
    ] },
    { roundNumber: 3, status: 'finished', tables: [
      table(25, 5, 'finished', [tp(8, 1, 1, 'w'), tp(6, 2, 0, 'b')], { whiteUserId: 8, scoreText: '1–0' }),
      table(26, 6, 'finished', [tp(12, 1, 1, 'w'), tp(4, 2, 0, 'b')], { whiteUserId: 12, scoreText: '1–0' }),
    ] },
  ],
  bracket: null,
  myMatch: null,
};

export function mockTournamentDetails(id: number): any {
  return ({ 12: MOCK_TOURNAMENT_12, 11: MOCK_TOURNAMENT_11, 10: MOCK_TOURNAMENT_10, 9: MOCK_TOURNAMENT_9 } as any)[id] || null;
}
