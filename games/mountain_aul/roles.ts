export type RoleId = 'civilian' | 'mafia' | 'commissar' | 'doctor' | 'mistress' | 'tamada';

/**
 * Ключи SVG-иконок в кавказском стиле — см. файл icons.tsx в клиентах tv и play.
 * emoji остаётся как запасной вариант для старых клиентов.
 */
export type IconKey =
  | 'mountain' | 'dagger' | 'eagle' | 'horse' | 'saber' | 'crown'
  | 'papakha' | 'hood' | 'jug' | 'path' | 'moon' | 'sun'
  | 'scroll' | 'urn' | 'trophy' | 'flame' | 'cards' | 'scales'
  | 'medal' | 'person' | 'snowman';

export interface RoleDef {
  id: RoleId;
  name: string;
  shortName: string;
  icon: IconKey;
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
    icon: 'mountain',
    emoji: '🏔',
    team: 'town',
    description: 'Ты — обычный житель аула. Твоя задача — вычислить альмастов и изгнать их на голосовании. Слушай, наблюдай, делай выводы.',
    nightAction: false,
  },
  mafia: {
    id: 'mafia',
    name: 'Альмаст',
    shortName: 'Альмаст',
    icon: 'snowman',
    emoji: '🧌',
    team: 'mafia',
    description: 'Ты — альмаст. Каждую ночь ты выбираешь жертву. Цель — уничтожить всех мирных. Днём притворяйся своим.',
    nightAction: true,
  },
  commissar: {
    id: 'commissar',
    name: 'Следопыт аула',
    shortName: 'Следопыт',
    icon: 'eagle',
    emoji: '🔍',
    team: 'town',
    description: 'Ты — следопыт. Каждую ночь проверяешь одного игрока и узнаёшь, альмаст ли он. Помогай аулу найти альмастов.',
    nightAction: true,
  },
  doctor: {
    id: 'doctor',
    name: 'Лекарь аула',
    shortName: 'Лекарь',
    icon: 'jug',
    emoji: '💊',
    team: 'town',
    description: 'Ты — лекарь. Каждую ночь выбираешь игрока и лечишь его. Если альмасты попытаются его убить — он выживет. Себя лечить можно, но нельзя лечить одного и того же две ночи подряд.',
    nightAction: true,
  },
  mistress: {
    id: 'mistress',
    name: 'Заговорщик',
    shortName: 'Заговорщик',
    icon: 'hood',
    emoji: '🎭',
    team: 'town',
    description: 'Ты — заговорщик. Каждую ночь блокируешь одного игрока — его ночное действие не сработает. Нельзя блокировать одного и того же две ночи подряд.',
    nightAction: true,
  },
  tamada: {
    id: 'tamada',
    name: 'Тхамада аула',
    shortName: 'Тхамада',
    icon: 'papakha',
    emoji: '🎩',
    team: 'town',
    description: 'Ты — тхамада, уважаемый старшина аула. Ночью ты спишь как все, но днём твоё слово весит вдвое: твой голос на голосовании считается за два голоса. Пользуйся авторитетом мудро.',
    nightAction: false,
  },
};
