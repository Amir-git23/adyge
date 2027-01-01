// ─── Сид достижений «Тайны горного аула» ─────────────────────────────────────
// Идемпотентно: создаёт достижения и их награды (жьгъе) при старте сервера.
// Суммы наград админ может менять — сид перезаписывает только описание/редкость.

import { db, now } from '../db/db.ts';
import { achRarityByCode } from './defs.ts';
import { ensureTanksAchievementsSeed } from './tanksSeed.ts';

interface AchSeed {
  code: string;
  name: string;
  roleLabel: string;
  description: string;
  rarity: string;
  icon: string;
  hint: string; // короткая подсказка для скрытого условия (видна до получения)
}

export const MOUNTAIN_AUL_ACHIEVEMENTS: AchSeed[] = [
  {
    code: 'aul_healer_invisible',
    name: 'Лекарь-невидимка',
    roleLabel: 'Лекарь',
    description: 'За один матч спасти от ночного убийства 3 разных игроков, ни разу не вылечив одного и того же дважды, и победить.',
    rarity: 'epic',
    icon: 'jug',
    hint: 'Три разных спасения, ни одного повтора — и победа аула',
  },
  {
    code: 'aul_tracker_no_miss',
    name: 'Следопыт без права на ошибку',
    roleLabel: 'Следопыт',
    description: 'Проверить Альмаста в первую же ночь, но до его изгнания ни разу не проголосовать против него; при этом Альмаст изгнан голосованием.',
    rarity: 'rare',
    icon: 'eagle',
    hint: 'Первая ночь — верная проверка, но пусть аул сам найдёт альмаста',
  },
  {
    code: 'aul_tamada_dictator',
    name: 'Тхамада-диктатор',
    roleLabel: 'Тхамада',
    description: 'Провести два изгнания подряд единогласным голосованием и самому ни разу не проголосовать против мирного.',
    rarity: 'rare',
    icon: 'crown',
    hint: 'Два единогласных изгнания подряд — и ни одного голоса против мирного',
  },
  {
    code: 'aul_plotter_invisible',
    name: 'Заговорщик-невидимка',
    roleLabel: 'Заговорщик',
    description: 'Победить, ни разу не попав под проверку Следопыта и не получив ни одного голоса на голосованиях.',
    rarity: 'epic',
    icon: 'hood',
    hint: 'Тень среди горцев: ни проверки, ни одного голоса против тебя',
  },
  {
    code: 'aul_perfect_night',
    name: 'Идеальная ночь',
    roleLabel: 'Команда мирных',
    description: 'В одну ночь: Лекарь спасает цель Альмаста, Следопыт проверяет Альмаста, Заговорщик блокирует Альмаста; все выживают, а днём Альмаст изгнан.',
    rarity: 'legendary',
    icon: 'flame',
    hint: 'Одна ночь, где сработали все: спасение, проверка и блок Альмаста',
  },
  {
    code: 'aul_no_one_left',
    name: 'Никто не ушёл',
    roleLabel: 'Мирные',
    description: 'Победить, не потеряв за всю игру ни одного мирного игрока — ни ночью, ни днём.',
    rarity: 'common',
    icon: 'mountain',
    hint: 'Весь аул возвращается домой: ни одной потери среди мирных',
  },
  {
    code: 'aul_clean_job',
    name: 'Чистая работа',
    roleLabel: 'Альмасты',
    description: 'Альмасты побеждают, ни один альмаст не был изгнан, и ни одно ночное убийство не было заблокировано Заговорщиком.',
    rarity: 'epic',
    icon: 'dagger',
    hint: 'Ни один альмаст не изгнан, заговорщик не помешал ни одной ночи',
  },
  {
    code: 'aul_sync_volley',
    name: 'Синхронный залп',
    roleLabel: 'Альмасты',
    description: 'В одну ночь Альмаст убивает игрока, которого в ту же ночь Лекарь пытался спасти, но спасение не сработало из-за блока Заговорщика.',
    rarity: 'mythic',
    icon: 'saber',
    hint: 'Кинжал бьёт ровно туда, где лекарь бессилен — спасение сорвано блоком',
  },
  {
    code: 'aul_silent_night',
    name: 'Ночь без шума',
    roleLabel: 'Заговорщик',
    description: 'Заговорщик за один матч дважды блокирует ночное убийство Мафии, ни разу не попав под проверку Следопыта, и мирные побеждают.',
    rarity: 'legendary',
    icon: 'moon',
    hint: 'Дважды перехватить руку альмаста в ночи — и остаться тенью',
  },
  {
    code: 'aul_last_night',
    name: 'Последняя ночь',
    roleLabel: 'Заговорщик',
    description: 'В финальную ночь Заговорщик блокирует убийство Мафии, а на следующий день Мафия изгнана голосованием.',
    rarity: 'epic',
    icon: 'moon',
    hint: 'Последняя ночь под контролем — и альмаст изгнан на рассвете',
  },
];

/** Идемпотентный сид: создаёт/обновляет достижения и их жьгъе-награды */
export function ensureAchievementsSeed(): void {
  const ts = now();
  for (const a of MOUNTAIN_AUL_ACHIEVEMENTS) {
    const rarity = achRarityByCode(a.rarity);
    let row = db.prepare('SELECT id FROM achievements WHERE code = ?').get(a.code) as { id: number } | undefined;
    let achId: number;
    if (!row) {
      const info = db.prepare(`
        INSERT INTO achievements (code, name, description, condition_type, condition_value,
          condition_game_module_id, rarity, hidden, icon, hint, active, created_at)
        VALUES (?, ?, ?, 'match_event', 1, 'mountain_aul', ?, 1, ?, ?, 1, ?)
      `).run(a.code, a.name, a.description, a.rarity, a.icon, a.hint, ts);
      achId = Number(info.lastInsertRowid);
    } else {
      achId = row.id;
      // имя/редкость/иконку обновляем, награды не трогаем (их правит админка)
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

/** Все сиды достижений («Тайна горного аула» + «Танки») — вызывается при старте сервера */
export function ensureAllAchievementsSeed(): void {
  ensureAchievementsSeed();
  ensureTanksAchievementsSeed();
}
