import { db, now, tx } from '../db/db.ts';

// ==================== ГАЙДЫ: запросы и сиды ====================

export interface GuidePhase { title: string; text: string }

export interface Guide {
  id: number;
  code: string;
  kind: 'game' | 'role';
  gameModuleId: string | null;
  roleCode: string | null;
  language: string;
  title: string;
  subtitle: string | null;
  goal: string | null;
  phases: GuidePhase[];
  tips: string[];
  mistakes: string[];
  icon: string | null;
  color: string | null;
  imageUrl: string | null;
  videoUrl: string | null;
  sortOrder: number;
  active: boolean;
}

function mapGuide(r: any): Guide {
  let phases: GuidePhase[] = [];
  try { phases = r.phases_json ? JSON.parse(r.phases_json) : []; } catch {}
  let tips: string[] = [];
  try { tips = r.tips_json ? JSON.parse(r.tips_json) : []; } catch {}
  let mistakes: string[] = [];
  try { mistakes = r.mistakes_json ? JSON.parse(r.mistakes_json) : []; } catch {}
  return {
    id: r.id,
    code: r.code,
    kind: r.kind,
    gameModuleId: r.game_module_id ?? null,
    roleCode: r.role_code ?? null,
    language: r.language,
    title: r.title,
    subtitle: r.subtitle ?? null,
    goal: r.goal ?? null,
    phases,
    tips,
    mistakes,
    icon: r.icon ?? null,
    color: r.color ?? null,
    imageUrl: r.image_url ?? null,
    videoUrl: r.video_url ?? null,
    sortOrder: r.sort_order,
    active: r.active === 1,
  };
}

export function listGuides(filter: { gameModuleId?: string; kind?: string; activeOnly?: boolean } = {}): Guide[] {
  const cond: string[] = [];
  const args: any[] = [];
  if (filter.activeOnly) cond.push('active = 1');
  if (filter.kind) { cond.push('kind = ?'); args.push(filter.kind); }
  if (filter.gameModuleId) {
    // гайд игры + глобальные гайды платформы
    cond.push('(game_module_id = ? OR game_module_id IS NULL)');
    args.push(filter.gameModuleId);
  }
  const where = cond.length ? `WHERE ${cond.join(' AND ')}` : '';
  const rows = db.prepare(`SELECT * FROM guides ${where} ORDER BY sort_order ASC, id ASC`).all(...args);
  return rows.map(mapGuide);
}

export function getGuideByCode(code: string): Guide | null {
  const r = db.prepare('SELECT * FROM guides WHERE code = ?').get(code) as any;
  return r ? mapGuide(r) : null;
}

export function getGameGuide(gameModuleId: string): Guide | null {
  const r = db.prepare(
    "SELECT * FROM guides WHERE kind = 'game' AND game_module_id = ? AND active = 1 ORDER BY sort_order ASC LIMIT 1",
  ).get(gameModuleId) as any;
  return r ? mapGuide(r) : null;
}

export function getRoleGuide(gameModuleId: string, roleCode: string): Guide | null {
  const r = db.prepare(
    "SELECT * FROM guides WHERE kind = 'role' AND game_module_id = ? AND role_code = ? AND active = 1 LIMIT 1",
  ).get(gameModuleId, roleCode) as any;
  return r ? mapGuide(r) : null;
}

export interface GuideInput {
  code?: string;
  kind: string;
  gameModuleId?: string | null;
  roleCode?: string | null;
  language?: string;
  title: string;
  subtitle?: string | null;
  goal?: string | null;
  phases?: GuidePhase[];
  tips?: string[];
  mistakes?: string[];
  icon?: string | null;
  color?: string | null;
  imageUrl?: string | null;
  videoUrl?: string | null;
  sortOrder?: number;
  active?: boolean;
}

export function createGuide(input: GuideInput): Guide {
  const code = (input.code || `g_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`).slice(0, 80);
  const ts = now();
  db.prepare(`
    INSERT INTO guides (code, kind, game_module_id, role_code, language, title, subtitle, goal,
      phases_json, tips_json, mistakes_json, icon, color, image_url, video_url, sort_order, active, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    code,
    input.kind === 'game' ? 'game' : 'role',
    input.gameModuleId ?? null,
    input.roleCode ?? null,
    (input.language || 'ru').slice(0, 8),
    input.title.slice(0, 160),
    input.subtitle ?? null,
    input.goal ?? null,
    JSON.stringify(input.phases ?? []),
    JSON.stringify(input.tips ?? []),
    JSON.stringify(input.mistakes ?? []),
    input.icon ?? null,
    input.color ?? null,
    input.imageUrl ?? null,
    input.videoUrl ?? null,
    input.sortOrder ?? 100,
    input.active === false ? 0 : 1,
    ts, ts,
  );
  return getGuideByCode(code)!;
}

export function updateGuide(id: number, input: Partial<GuideInput>): Guide | null {
  const existing = db.prepare('SELECT * FROM guides WHERE id = ?').get(id) as any;
  if (!existing) return null;
  const ts = now();
  db.prepare(`
    UPDATE guides SET
      kind = ?, game_module_id = ?, role_code = ?, language = ?, title = ?, subtitle = ?, goal = ?,
      phases_json = ?, tips_json = ?, mistakes_json = ?, icon = ?, color = ?, image_url = ?, video_url = ?,
      sort_order = ?, active = ?, updated_at = ?
    WHERE id = ?
  `).run(
    input.kind ? (input.kind === 'game' ? 'game' : 'role') : existing.kind,
    input.gameModuleId !== undefined ? input.gameModuleId : existing.game_module_id,
    input.roleCode !== undefined ? input.roleCode : existing.role_code,
    input.language ?? existing.language,
    input.title?.slice(0, 160) ?? existing.title,
    input.subtitle !== undefined ? input.subtitle : existing.subtitle,
    input.goal !== undefined ? input.goal : existing.goal,
    input.phases ? JSON.stringify(input.phases) : existing.phases_json,
    input.tips ? JSON.stringify(input.tips) : existing.tips_json,
    input.mistakes ? JSON.stringify(input.mistakes) : existing.mistakes_json,
    input.icon !== undefined ? input.icon : existing.icon,
    input.color !== undefined ? input.color : existing.color,
    input.imageUrl !== undefined ? input.imageUrl : existing.image_url,
    input.videoUrl !== undefined ? input.videoUrl : existing.video_url,
    input.sortOrder ?? existing.sort_order,
    input.active !== undefined ? (input.active ? 1 : 0) : existing.active,
    ts, id,
  );
  const r = db.prepare('SELECT code FROM guides WHERE id = ?').get(id) as any;
  return r ? getGuideByCode(r.code) : null;
}

export function deleteGuide(id: number): boolean {
  const info = db.prepare('DELETE FROM guides WHERE id = ?').run(id);
  return info.changes > 0;
}

// ==================== СИДЫ ДЛЯ ТАЙНЫ ГОРНОГО АУЛА ====================

const AUL_GAME_GUIDE: GuideInput = {
  code: 'aul_game',
  kind: 'game',
  gameModuleId: 'mountain_aul',
  title: 'Тайна горного аула',
  subtitle: 'Как устроена игра: цель, фазы, победа',
  goal: 'Мирные должны вычислить и изгнать всех альмастов. Альмасты — незаметно проредить аул, пока их не раскрыли.',
  icon: 'mountain',
  color: '#a855f7',
  sortOrder: 10,
  phases: [
    { title: 'Раздача ролей', text: 'Каждый получает скрытую карту роли на своём телефоне. Никому не показывай экран. Нажми «Ознакомился», когда прочитаешь.' },
    { title: 'Ночь', text: 'Аул спит. Активные роли ходят по очереди: альмасты выбирают жертву, лекарь лечит, следопыт проверяет, заговорщик блокирует. Выбор делается на телефоне.' },
    { title: 'Утро', text: 'ТВ объявляет новости: кто не пережил ночь. Обсуждай, кто мог это сделать.' },
    { title: 'Выступления и обсуждение', text: 'Каждый игрок по очереди говорит своё слово, затем — общее обсуждение. Задавай вопросы, лови на противоречиях.' },
    { title: 'Голосование', text: 'Аул решает, кого изгнать. Голосуй на телефоне. Тхамада голосует за двоих. Кто набрал больше голосов — покидает аул.' },
    { title: 'Итог', text: 'Роль изгнанного раскрывается на ТВ (если включено). Потом снова ночь — пока одна из сторон не победит.' },
  ],
  tips: [
    'Условие победы: альмасты побеждают, когда их не меньше, чем мирных. Мирные — когда все альмасты изгнаны.',
    'Слушай выступления внимательно: противоречия — главная улика.',
    'Не раскрывай особую роль без необходимости — ночью тебя могут убить.',
    'Ночью выбирай цель заранее, время хода ограничено.',
  ],
  mistakes: [
    'Показывать свой экран другим игрокам.',
    'Голосовать «по дружбе» — аул от этого проигрывает.',
    'Молчать весь день: молчун кажется альмастом.',
  ],
};

const AUL_ROLE_GUIDES: GuideInput[] = [
  {
    code: 'aul_role_civilian',
    kind: 'role',
    gameModuleId: 'mountain_aul',
    roleCode: 'civilian',
    title: 'Простой горец',
    subtitle: 'Мирный житель без ночных способностей',
    goal: 'Вычислить альмастов и изгнать их голосованием. Ночью ты спишь — твоя сила днём.',
    icon: 'mountain',
    color: '#4ade80',
    sortOrder: 20,
    phases: [
      { title: 'Ночь', text: 'Ты спишь. Ничего не нажимай — просто жди утра.' },
      { title: 'День', text: 'Слушай каждого. Запоминай, кто и что говорил в прошлые дни, сверяй с событиями ночи.' },
      { title: 'Голосование', text: 'Голосуй за того, кто кажется альмастом. Если сомневаешься — лучше воздержаться, чем изгнать своего.' },
    ],
    tips: [
      'Веди в голове счёт: кто кого защищал и обвинял.',
      'Спрашивай «почему» — альмастам сложно несколько дней подряд объяснять всё логично.',
      'Доверяй следователю, если он спокойно и уверенно называет альмаста.',
      'Не бойся обвинять первым: молчание не спасает мирного.',
    ],
    mistakes: [
      'Голосовать за первого попавшегося — так аул изгоняет своих.',
      'Верить громким обещаниям без логики.',
      'Защищать друга без аргументов, только потому что друг.',
    ],
  },
  {
    code: 'aul_role_mafia',
    kind: 'role',
    gameModuleId: 'mountain_aul',
    roleCode: 'mafia',
    title: 'Альмаст',
    subtitle: 'Ночной охотник, днём притворяется своим',
    goal: 'Уничтожить мирных, чтобы их осталось не больше, чем альмастов. Не быть раскрытым.',
    icon: 'dagger',
    color: '#ef4444',
    sortOrder: 30,
    phases: [
      { title: 'Ночь', text: 'Выбери жертву. Если альмастов несколько — вы принимаете СОВМЕСТНОЕ решение: выбор можно менять до конца хода, досрочно — только при полном согласии всех альмастов.' },
      { title: 'День', text: 'Притворяйся мирным: обвиняй осторожно, защищайся спокойно, не перебарщивай.' },
      { title: 'Голосование', text: 'Голосуй вместе с большинством, но не веди его слишком явно — заметят.' },
    ],
    tips: [
      'Договоритесь о «легенде»: кто кого обвиняет первым, чтобы не палить друг друга.',
      'Не трогай ночью того, кто днём защищает альмастов, — он твой лучший щит.',
      'Если следопыт назвал тебя — не паникуй, задавай вопросы и раскалывай его версию.',
      'Держи эмоции ровными: истерика выдаёт.',
    ],
    mistakes: [
      'Спорить с напарником днём.',
      'Убивать самых активных мирных в первую же ночь — это слишком заметно.',
      'Голосовать против напарника, когда этого можно избежать.',
    ],
  },
  {
    code: 'aul_role_commissar',
    kind: 'role',
    gameModuleId: 'mountain_aul',
    roleCode: 'commissar',
    title: 'Следопыт аула',
    subtitle: 'Ночью проверяет: альмаст или свой',
    goal: 'Найти всех альмастов проверками и убедить аул их изгнать — не раскрывшись раньше времени.',
    icon: 'eagle',
    color: '#60a5fa',
    sortOrder: 40,
    phases: [
      { title: 'Ночь', text: 'Выбери игрока для проверки. Результат увидишь на телефоне: «альмаст» или «мирный». Проверка не сработает, если тебя заблокировал заговорщик.' },
      { title: 'День', text: 'Запоминай, кого проверял. Не раскрывайся в первый день — убьют.' },
      { title: 'Голосование', text: 'Когда накопились проверки — говори уверенно и называй альмаста, но не слишком рано.' },
    ],
    tips: [
      'Проверяй тех, кто ведёт себя подозрительно, а не друзей.',
      'Открывайся, когда альмаст уже найден и есть план голосования.',
      'Если тебя блокируют каждую ночь — чередуй поведение и попроси лекаря помочь.',
      'Не проверяй одного и того же дважды: пользы нет.',
    ],
    mistakes: [
      'Раскрываться в первый день без проверок за спиной.',
      'Проверять наугад всех подряд — лучше план.',
      'Молчать, когда нашёл альмаста: аул изгонит твоего союзника.',
    ],
  },
  {
    code: 'aul_role_doctor',
    kind: 'role',
    gameModuleId: 'mountain_aul',
    roleCode: 'doctor',
    title: 'Лекарь аула',
    subtitle: 'Ночью спасает одного игрока от убийства',
    goal: 'Держать мирных живыми: угадать, кого ночью выберут альмасты, и вылечить его.',
    icon: 'jug',
    color: '#4ade80',
    sortOrder: 50,
    phases: [
      { title: 'Ночь', text: 'Выбери, кого лечить. Если альмасты нападут именно на него — он выживет. Себя лечить можно (если разрешено настройкой), но нельзя лечить одного и того же две ночи подряд.' },
      { title: 'День', text: 'Слушай обсуждение: на активных и заметных чаще нападают ночью. Учитывай это при выборе цели.' },
      { title: 'Голосование', text: 'Голосуй как мирный: твоя сила — в ночных спасениях, а не в словах.' },
    ],
    tips: [
      'Лечи тех, кто даёт аулу информацию: следопыт, тхамада.',
      'Если ночь прошла без жертв — возможно, ты угадал. Запомни это.',
      'Лечение себя — иногда единственный способ дожить до конца.',
      'Не лечи самого тихого игрока: альмасты его почти не трогают.',
    ],
    mistakes: [
      'Лечить одного и того же игрока каждую ночь (игра не даст, но так ты теряешь ночи).',
      'Ставить всегда на себя — аул останется без защиты.',
      'Выдавать себя, если кто-то чудом выжил ночью.',
    ],
  },
  {
    code: 'aul_role_mistress',
    kind: 'role',
    gameModuleId: 'mountain_aul',
    roleCode: 'mistress',
    title: 'Заговорщик',
    subtitle: 'Ночью блокирует способность одного игрока',
    goal: 'Мешать альмастам: вовремя блокировать альмаста — и ночное убийство не состоится.',
    icon: 'hood',
    color: '#ec4899',
    sortOrder: 60,
    phases: [
      { title: 'Ночь', text: 'Выбери игрока — его ночное действие не сработает. Если заблокировать альмаста, жертва будет спасена. Нельзя блокировать одного и того же игрока две ночи подряд.' },
      { title: 'День', text: 'Анализируй: если ночью убийства не было — возможно, твой блок сработал, или лекарь спас жертву.' },
      { title: 'Голосование', text: 'Голосуй вместе с аулом. Твоя ценность — в точных ночных блоках.' },
    ],
    tips: [
      'Блокируй самых активных подозреваемых: вероятность попасть в альмаста выше.',
      'Чередуй цели: непредсказуемый блок сбивает альмастов с плана.',
      'Если убийств нет несколько ночей — координируйся с лекарем мысленно.',
      'Не говори днём, кого блокировал, — альмасты учтут это.',
    ],
    mistakes: [
      'Блокировать мирных без причины — ночь потрачена зря.',
      'Блокировать одного и того же игрока по привычке.',
      'Сливать себя публично.',
    ],
  },
  {
    code: 'aul_role_tamada',
    kind: 'role',
    gameModuleId: 'mountain_aul',
    roleCode: 'tamada',
    title: 'Тхамада аула',
    subtitle: 'Уважаемый старшина: голос считается за два',
    goal: 'Направлять обсуждение и голосование, чтобы аул изгонял альмастов, а не своих.',
    icon: 'papakha',
    color: '#facc15',
    sortOrder: 70,
    phases: [
      { title: 'Ночь', text: 'Ты спишь как все мирные. Ночных действий у тебя нет.' },
      { title: 'День', text: 'Управляй порядком: задавай вопросы, подводи итоги, пресекай пустую болтовню.' },
      { title: 'Голосование', text: 'Твой голос — за двоих. Не голосуй, пока не уверен: двойной голос ошибается с двойной силой.' },
    ],
    tips: [
      'Держи слово ближе к концу обсуждения — после тебя голосовать легче.',
      'Обобщай аргументы вслух: «Сегодня сказали вот это…».',
      'Береги двойной голос для решающего дня.',
      'Советуйся со следователем, если он раскрылся.',
    ],
    mistakes: [
      'Тратить двойной голос на сомнительного кандидата.',
      'Давить авторитетом без аргументов — аул перестанет слушать.',
      'Забывать, что без ночной защиты ты должен быть осторожен днём.',
    ],
  },
];

// ==================== СИДЫ ДЛЯ ШАХМАТ ====================

const CHESS_GAME_GUIDE: GuideInput = {
  code: 'chess_game',
  kind: 'game',
  gameModuleId: 'chess',
  title: 'Шахматы на телефоне',
  subtitle: 'Как ходить, следить за часами и предлагать ничью',
  goal: 'Поставить мат королю соперника. Партия идёт на двух телефонах, а на ТВ все видят одну и ту же доску.',
  icon: 'crown',
  color: '#facc15',
  sortOrder: 15,
  phases: [
    { title: 'Старт', text: 'Когда ведущий запускает матч, цвета определяются случайно (или так, как решил ведущий / турнир). Доска на вашем телефоне всегда повёрнута так, что ваши фигуры снизу. Белые ходят первыми.' },
    { title: 'Как ходить', text: 'Нажмите на свою фигуру — подсветятся все клетки, куда она может пойти: точка — тихий ход, кольцо — взятие. Нажмите на подсвеченную клетку, и ход уйдёт на сервер. Ходы, оставляющие короля под шахом, не предлагаются.' },
    { title: 'Превращение пешки', text: 'Когда пешка доходит до последней горизонтали, открывается выбор: ферзь, ладья, слон или конь. Пока вы не выберете, ход не считается сделанным.' },
    { title: 'Рокировка и взятие на проходе', text: 'Рокировка: нажмите на короля, затем на клетку ладьи (или на клетку через одну от короля). Взятие на проходе: пешка бьёт на пустую клетку сбоку, когда соперник только что прошёл мимо на два поля.' },
    { title: 'Часы', text: 'Если выбран контроль времени, часы тикают только у того, кто ходит. После вашего хода к вашим часам прибавляется добавка (если она есть). Просрочка — поражение, но только если у соперника хватает материала для мата.' },
    { title: 'Ничья и сдача', text: 'Кнопки под доской: «Предложить ничью» (соперник согласится или откажется), «Сдаться», а также «Заявить ничью», когда доступна — при троекратном повторении позиции или правиле 50 ходов.' },
    { title: 'Турнир', text: 'В турнире после партии вы автоматически пересаживаетесь за новую доску следующего тура. Цвета чередуются. В сетке на вылет ничья означает тай-брейк «Армагеддон»: у белых больше времени, но ничья в нём — победа чёрных.' },
  ],
  tips: [
    'Смотрите на часы соперника: в цейтноте игроки ошибаются чаще.',
    'Включите звук — ход, взятие и шах озвучиваются короткими сигналами.',
    'Доску можно повернуть кнопкой «Повернуть».',
    'Шахматы-960 в настройках комнаты — фигуры на последней горизонтали расставляются случайно, правила рокировки те же.',
  ],
  mistakes: [
    'Тянуть время без надобности — часы не останавливаются.',
    'Предлагать ничью каждый ход: предложение действует до хода соперника, повторные ничего не меняют.',
    'Забыть выбрать фигуру при превращении пешки.',
  ],
};

const CHESS_RULES_GUIDE: GuideInput = {
  code: 'chess_rules',
  kind: 'game',
  gameModuleId: 'chess',
  title: 'Правила шахмат (ФИДЕ, кратко)',
  subtitle: 'Ходы фигур, особые ходы и все способы закончить партию',
  goal: 'Мат королю соперника. Мат — король под шахом и не имеет ни одного легального хода, чтобы его избежать.',
  icon: 'shield',
  color: '#94a3b8',
  sortOrder: 16,
  phases: [
    { title: 'Фигуры', text: 'Король — на одно поле в любую сторону. Ферзь — на любое число полей по вертикали, горизонтали или диагонали. Ладья — по вертикали и горизонтали. Слон — по диагонали. Конь — буквой «Г», перепрыгивает фигуры. Пешка — вперёд на одно поле, бьёт по диагонали вперёд; с начальной позиции может пойти на два.' },
    { title: 'Рокировка', text: 'Король и ладья не ходили ранее, между ними нет фигур, король не под шахом и ни одно поле, которое он пересекает или занимает, не атаковано. Король сдвигается на два поля, ладья встаёт рядом с ним. Рокировка — единственный ход двумя фигурами.' },
    { title: 'Взятие на проходе', text: 'Пешка соперника сходила с начальной позиции на два поля и встала рядом с вашей пешкой — её можно побить как обычно, но только сразу следующим ходом.' },
    { title: 'Превращение', text: 'Пешка, достигшая последней горизонтали, обязана превратиться в ферзя, ладью, слона или коня своего цвета. Выбор не ограничен фигурами, которые уже взяты.' },
    { title: 'Шах и мат', text: 'Запрещено делать ход, после которого ваш король остаётся под шахом. Если шах нельзя устранить — мат, партия проиграна.' },
    { title: 'Ничья', text: 'Пат — у ходящего нет легальных ходов, но король не под шахом. Троекратное повторение позиции и 50 ходов без ходов пешками и взятий — по заявлению игрока. Мёртвая позиция (например, король против короля) — сразу. По соглашению сторон — в любой момент.' },
    { title: 'Соревнования', text: 'Партии играются с часами: контроль бывает классический, рапид (10–60 минут) и блиц (до 10 минут). Нелегальный ход или просрочка времени могут означать поражение. В варианте Chess960 фигуры последней горизонтали расставляются случайно.' },
  ],
  tips: [
    'Запомните: пешка не может бить вперёд, а слон всегда остаётся на клетках своего цвета.',
    'Рокировка — лучший способ увести короля из центра в начале партии.',
    'Проигравшая сторона может сдаться в любой момент — это экономит время турнира.',
  ],
  mistakes: [
    'Считать, что пат — победа: пат всегда ничья.',
    'Пытаться рокироваться, когда король под шахом.',
    'Забывать про взятие на проходе после хода пешки на два поля.',
  ],
};

/** Засеять гайды по умолчанию (только если кода ещё нет) */
/** Переименование «Чужаки с гор» → «Альмасты» в старых записях гайдов (разовое, идемпотентно) */
function renameChuzhakiInGuides(): void {
  const rows = db.prepare("SELECT id, title, goal, subtitle, phases_json, tips_json, mistakes_json FROM guides").all() as any[];
  const map: Array<[RegExp, string]> = [
    [/Чужак из гор/g, 'Альмаст'],
    [/Чужаки с гор/g, 'Альмасты'],
    [/Чужаки/g, 'Альмасты'],
    [/Чужака/g, 'альмаста'],
    [/Чужаку/g, 'альмасту'],
    [/Чужаком/g, 'альмастом'],
    [/Чужаке/g, 'альмасте'],
    [/Чужак/g, 'Альмаст'],
    [/чужаков/g, 'альмастов'],
    [/чужакам/g, 'альмастам'],
    [/чужаки/g, 'альмасты'],
    [/чужака/g, 'альмаста'],
    [/чужаком/g, 'альмастом'],
    [/чужак/g, 'альмаст'],
  ];
  for (const r of rows) {
    const fields = ['title', 'goal', 'subtitle', 'phases_json', 'tips_json', 'mistakes_json'];
    const updates: string[] = [];
    const vals: any[] = [];
    let changed = false;
    for (const f of fields) {
      let v = r[f];
      if (typeof v !== 'string') continue;
      for (const [re, to] of map) {
        if (re.test(v)) { v = v.replace(re, to); changed = true; }
      }
      updates.push(`${f} = ?`);
      vals.push(v);
    }
    if (changed) {
      vals.push(r.id);
      db.prepare(`UPDATE guides SET ${updates.join(', ')} WHERE id = ?`).run(...vals);
    }
  }
}

export function ensureGuidesSeed(): void {
  tx(() => {
    for (const g of [AUL_GAME_GUIDE, ...AUL_ROLE_GUIDES, CHESS_GAME_GUIDE, CHESS_RULES_GUIDE]) {
      const exists = db.prepare('SELECT 1 FROM guides WHERE code = ?').get(g.code);
      if (!exists) createGuide(g);
    }
    renameChuzhakiInGuides();
  });
}
