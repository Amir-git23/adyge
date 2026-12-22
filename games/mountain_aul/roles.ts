export type RoleId = 'civilian' | 'mafia' | 'commissar' | 'doctor' | 'mistress' | 'tamada';

export interface RoleDef {
  id: RoleId;
  name: string;
  shortName: string;
  emoji: string;
  team: 'town' | 'mafia';
  description: string;
  nightAction: boolean;
}

export const ROLES: Record<RoleId, RoleDef> = {
  civilian: {
    id: 'civilian',
    name: 'Простой горец',
    shortName: 'Горец',
    emoji: '🏔',
    team: 'town',
    description: 'Ты — обычный житель аула. Твоя задача — вычислить чужаков и изгнать их на голосовании. Слушай, наблюдай, делай выводы.',
    nightAction: false,
  },
  mafia: {
    id: 'mafia',
    name: 'Чужак из гор',
    shortName: 'Чужак',
    emoji: '🌑',
    team: 'mafia',
    description: 'Ты — чужак. Каждую ночь ты выбираешь жертву. Цель — уничтожить всех мирных. Днём притворяйся своим.',
    nightAction: true,
  },
  commissar: {
    id: 'commissar',
    name: 'Следопыт аула',
    shortName: 'Следопыт',
    emoji: '🔍',
    team: 'town',
    description: 'Ты — следопыт. Каждую ночь проверяешь одного игрока и узнаёшь, чужак ли он. Помогай аулу найти мафию.',
    nightAction: true,
  },
  doctor: {
    id: 'doctor',
    name: 'Лекарь аула',
    shortName: 'Лекарь',
    emoji: '💊',
    team: 'town',
    description: 'Ты — лекарь. Каждую ночь выбираешь игрока и лечишь его. Если чужаки попытаются его убить — он выживет. Себя лечить можно, но нельзя лечить одного и того же две ночи подряд.',
    nightAction: true,
  },
  mistress: {
    id: 'mistress',
    name: 'Заговорщик',
    shortName: 'Заговорщик',
    emoji: '🎭',
    team: 'town',
    description: 'Ты — заговорщик. Каждую ночь блокируешь одного игрока — его ночное действие не сработает. Нельзя блокировать одного и того же две ночи подряд.',
    nightAction: true,
  },
  tamada: {
    id: 'tamada',
    name: 'Тхамада аула',
    shortName: 'Тхамада',
    emoji: '🎩',
    team: 'town',
    description: 'Ты — тхамада, уважаемый старшина аула. Ночью ты спишь как все, но днём твоё слово весит вдвое: твой голос на голосовании считается за два голоса. Пользуйся авторитетом мудро.',
    nightAction: false,
  },
};