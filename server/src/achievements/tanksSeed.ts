// ─── Сид достижений «Танков» ─────────────────────────────────────────────────
// Идемпотентно: создаёт достижения и их награды (жьгъе) при старте сервера.
// Накопительные — видимые, считают карьеру (tank_career, см. TANKS_CAREER_CONDITIONS
// в check.ts); событийные — скрытые, оцениваются по контексту одного боя
// (MATCH_CHECKERS в match.ts). Суммы наград админ может менять — сид перезаписывает
// только описание/редкость.

import { db, now } from '../db/db.ts';
import { achRarityByCode } from './defs.ts';

export const TANKS_MODULE_ID = 'tanks';

interface TanksAchSeed {
  code: string;
  name: string;
  description: string;
  rarity: string;
  icon: string;
  hint: string; // короткая подсказка (для скрытого условия видна до получения)
  /** Накопительное условие карьеры (код из TANKS_CAREER_CONDITIONS) или 'match_event' — за один бой */
  conditionType: string;
  conditionValue: number;
}

export const TANKS_ACHIEVEMENTS: TanksAchSeed[] = [
  // ─── Накопительные (по карьере, видимые) ───
  {
    code: 'tanks_first_frag',
    name: 'Первый фраг',
    description: 'Уничтожить первый танк противника за карьеру.',
    rarity: 'common',
    icon: 'dagger',
    hint: 'Уничтожьте 1 танк за карьеру',
    conditionType: 'tanks_kills',
    conditionValue: 1,
  },
  {
    code: 'tanks_ten_kills',
    name: 'Десяток',
    description: 'Уничтожить 10 танков противника за карьеру.',
    rarity: 'common',
    icon: 'medal',
    hint: 'Уничтожьте 10 танков за карьеру',
    conditionType: 'tanks_kills',
    conditionValue: 10,
  },
  {
    code: 'tanks_hundred_kills',
    name: 'Сотня',
    description: 'Уничтожить 100 танков противника за карьеру.',
    rarity: 'epic',
    icon: 'trophy',
    hint: 'Уничтожьте 100 танков за карьеру',
    conditionType: 'tanks_kills',
    conditionValue: 100,
  },
  {
    code: 'tanks_capturer',
    name: 'Захватчик',
    description: 'Захватить 10 турелей за карьеру.',
    rarity: 'rare',
    icon: 'crown',
    hint: 'Захватите 10 турелей за карьеру',
    conditionType: 'tanks_captures',
    conditionValue: 10,
  },
  {
    code: 'tanks_turret_threat',
    name: 'Гроза турелей',
    description: 'Уничтожить 10 турелей за карьеру.',
    rarity: 'rare',
    icon: 'flame',
    hint: 'Уничтожьте 10 турелей за карьеру',
    conditionType: 'tanks_turrets',
    conditionValue: 10,
  },
  {
    code: 'tanks_ricochet_master',
    name: 'Мастер рикошета',
    description: 'Уничтожить 5 танков рикошетом за карьеру.',
    rarity: 'epic',
    icon: 'saber',
    hint: 'Уничтожьте 5 танков рикошетом',
    conditionType: 'tanks_ricochet_kills',
    conditionValue: 5,
  },
  {
    code: 'tanks_sapper',
    name: 'Сапёр',
    description: 'Уничтожить 5 танков минами за карьеру.',
    rarity: 'rare',
    icon: 'flame',
    hint: 'Уничтожьте 5 танков минами',
    conditionType: 'tanks_mine_kills',
    conditionValue: 5,
  },
  {
    code: 'tanks_ram',
    name: 'Таран',
    description: 'Уничтожить танк тараном.',
    rarity: 'rare',
    icon: 'horse',
    hint: 'Уничтожьте танк тараном',
    conditionType: 'tanks_ram_kills',
    conditionValue: 1,
  },
  {
    code: 'tanks_winner',
    name: 'Победитель',
    description: 'Выиграть 5 боёв.',
    rarity: 'rare',
    icon: 'trophy',
    hint: 'Выиграйте 5 боёв',
    conditionType: 'tanks_wins',
    conditionValue: 5,
  },
  {
    code: 'tanks_veteran',
    name: 'Ветеран',
    description: 'Провести 50 боёв.',
    rarity: 'rare',
    icon: 'papakha',
    hint: 'Проведите 50 боёв',
    conditionType: 'tanks_matches',
    conditionValue: 50,
  },
  {
    code: 'tanks_steel_wall',
    name: 'Стальная стена',
    description: 'Серия из 5 уничтожений подряд.',
    rarity: 'epic',
    icon: 'mountain',
    hint: 'Серия из 5 уничтожений подряд',
    conditionType: 'tanks_best_streak',
    conditionValue: 5,
  },

  // ─── Событийные (за один бой, скрытые) ───
  {
    code: 'tanks_five_streak',
    name: 'Пять подряд',
    description: 'Уничтожить 5 танков подряд в одном бою.',
    rarity: 'epic',
    icon: 'flame',
    hint: 'Пять уничтожений подряд в одном бою',
    conditionType: 'match_event',
    conditionValue: 1,
  },
  {
    code: 'tanks_reflected',
    name: 'Отражённый',
    description: 'Уничтожить танк рикошетом.',
    rarity: 'rare',
    icon: 'moon',
    hint: 'Снаряд от стены — точно в цель',
    conditionType: 'match_event',
    conditionValue: 1,
  },
  {
    code: 'tanks_first_blood_win',
    name: 'Первая кровь — и победа',
    description: 'Совершить первое уничтожение боя и занять первое место.',
    rarity: 'rare',
    icon: 'dagger',
    hint: 'Первое уничтожение боя — и победа в нём',
    conditionType: 'match_event',
    conditionValue: 1,
  },
  {
    code: 'tanks_untouchable',
    name: 'Неприкосновенный',
    description: 'Уничтожить 3 танка за бой, ни разу не погибнув.',
    rarity: 'epic',
    icon: 'hood',
    hint: 'Три уничтожения — и ни одной смерти',
    conditionType: 'match_event',
    conditionValue: 1,
  },
  {
    code: 'tanks_turret_lord',
    name: 'Хозяин турелей',
    description: 'Захватить 3 турели за один бой.',
    rarity: 'rare',
    icon: 'crown',
    hint: 'Три захвата турелей за один бой',
    conditionType: 'match_event',
    conditionValue: 1,
  },
  {
    code: 'tanks_avenger',
    name: 'Мститель',
    description: 'Совершить 2 мести за один бой.',
    rarity: 'rare',
    icon: 'saber',
    hint: 'Дважды отомстить за свою гибель в одном бою',
    conditionType: 'match_event',
    conditionValue: 1,
  },
  {
    code: 'tanks_rammer',
    name: 'Таранщик',
    description: 'Уничтожить тараном 2 танка за один бой.',
    rarity: 'epic',
    icon: 'horse',
    hint: 'Два уничтожения тараном за один бой',
    conditionType: 'match_event',
    conditionValue: 1,
  },
];

/** Идемпотентный сид: создаёт/обновляет достижения «Танков» и их жьгъе-награды */
export function ensureTanksAchievementsSeed(): void {
  const ts = now();
  for (const a of TANKS_ACHIEVEMENTS) {
    const rarity = achRarityByCode(a.rarity);
    const hidden = a.conditionType === 'match_event' ? 1 : 0; // условие одного боя скрыто до получения
    let row = db.prepare('SELECT id FROM achievements WHERE code = ?').get(a.code) as { id: number } | undefined;
    let achId: number;
    if (!row) {
      const info = db.prepare(`
        INSERT INTO achievements (code, name, description, condition_type, condition_value,
          condition_game_module_id, rarity, hidden, icon, hint, active, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
      `).run(a.code, a.name, a.description, a.conditionType, a.conditionValue, TANKS_MODULE_ID, a.rarity, hidden, a.icon, a.hint, ts);
      achId = Number(info.lastInsertRowid);
    } else {
      achId = row.id;
      // имя/описание/редкость/иконку обновляем, награды не трогаем (их правит админка)
      db.prepare('UPDATE achievements SET name = ?, description = ?, rarity = ?, icon = ?, hint = ?, updated_at = ? WHERE id = ?')
        .run(a.name, a.description, a.rarity, a.icon, a.hint, ts, achId);
    }

    const reward = db.prepare('SELECT id FROM achievement_rewards WHERE achievement_id = ? AND reward_type = \'currency\'')
      .get(achId) as { id: number } | undefined;
    if (!reward) {
      db.prepare('INSERT INTO achievement_rewards (achievement_id, reward_type, currency_amount) VALUES (?, \'currency\', ?)')
        .run(achId, rarity.defaultReward);
    }
  }
}
