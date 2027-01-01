export const SCHEMA_SQL = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

-- ===================== РЕДКОСТИ И ПРЕДМЕТЫ =====================

CREATE TABLE IF NOT EXISTS rarities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  category TEXT NOT NULL,
  rarity_id INTEGER REFERENCES rarities(id),
  asset_path TEXT,
  price INTEGER,
  sell_price INTEGER,
  soulbound INTEGER NOT NULL DEFAULT 0,
  in_shop INTEGER NOT NULL DEFAULT 0,
  color TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  archived_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_items_category ON items(category, active);

-- ===================== ПОЛЬЗОВАТЕЛИ И ДОСТУП =====================

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nickname TEXT NOT NULL UNIQUE,
  avatar_item_id INTEGER REFERENCES items(id),
  status TEXT NOT NULL DEFAULT 'active',
  pin_hash TEXT,
  pin_plain TEXT,
  pin_changed_at INTEGER,
  must_change_pin INTEGER NOT NULL DEFAULT 0,
  failed_login_count INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER
);

CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  first_seen_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS device_accounts (
  device_id TEXT NOT NULL REFERENCES devices(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  first_login_at INTEGER NOT NULL,
  PRIMARY KEY (device_id, user_id)
);

CREATE TABLE IF NOT EXISTS user_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  token_hash TEXT NOT NULL UNIQUE,
  device_id TEXT REFERENCES devices(id),
  device_info TEXT,
  ip TEXT,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  expires_at INTEGER,
  revoked_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON user_sessions(user_id, revoked_at);
CREATE INDEX IF NOT EXISTS idx_sessions_token ON user_sessions(token_hash);

CREATE TABLE IF NOT EXISTS user_remember (
  device_id TEXT NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id),
  token_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (device_id, user_id)
);
CREATE TABLE IF NOT EXISTS admin_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  token_hash TEXT NOT NULL UNIQUE,
  ip TEXT,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  expires_at INTEGER,
  revoked_at INTEGER
);

CREATE TABLE IF NOT EXISTS login_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id),
  login_tried TEXT,
  device_id TEXT,
  device_info TEXT,
  ip TEXT,
  success INTEGER NOT NULL,
  reason TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_login_attempts_user ON login_attempts(user_id, created_at);

CREATE TABLE IF NOT EXISTS nickname_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  old_nickname TEXT NOT NULL,
  new_nickname TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL,
  reviewed_by INTEGER REFERENCES users(id),
  reviewed_at INTEGER,
  reject_reason TEXT
);
CREATE INDEX IF NOT EXISTS idx_nickname_requests_status ON nickname_requests(status, created_at);

CREATE TABLE IF NOT EXISTS system_settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_by INTEGER REFERENCES users(id),
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_roles (
  user_id INTEGER NOT NULL REFERENCES users(id),
  role_id INTEGER NOT NULL REFERENCES roles(id),
  granted_by INTEGER REFERENCES users(id),
  granted_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, role_id)
);

CREATE TABLE IF NOT EXISTS user_blocks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  reason TEXT NOT NULL,
  until_at INTEGER,
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  revoked_at INTEGER,
  revoked_by INTEGER REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_user_blocks_user ON user_blocks(user_id, revoked_at);

-- ===================== ЭКОНОМИКА =====================

CREATE TABLE IF NOT EXISTS wallets (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  balance INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  amount INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  reason TEXT NOT NULL,
  source_type TEXT,
  source_id INTEGER,
  admin_id INTEGER REFERENCES users(id),
  note TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_transactions_user ON transactions(user_id, created_at);

CREATE TABLE IF NOT EXISTS economy_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scope TEXT NOT NULL,
  game_module_id TEXT,
  user_id INTEGER REFERENCES users(id),
  event TEXT NOT NULL,
  amount INTEGER NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER REFERENCES users(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER
);

-- ===================== ИНВЕНТАРЬ И МАГАЗИН =====================

CREATE TABLE IF NOT EXISTS user_inventory (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  item_id INTEGER NOT NULL REFERENCES items(id),
  quantity INTEGER NOT NULL DEFAULT 1,
  source TEXT NOT NULL,
  source_id INTEGER,
  granted_by INTEGER REFERENCES users(id),
  granted_at INTEGER NOT NULL,
  UNIQUE(user_id, item_id)
);
CREATE INDEX IF NOT EXISTS idx_inventory_user ON user_inventory(user_id);

CREATE TABLE IF NOT EXISTS user_equipped (
  user_id INTEGER NOT NULL REFERENCES users(id),
  slot TEXT NOT NULL,
  item_id INTEGER NOT NULL REFERENCES items(id),
  equipped_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, slot)
);

CREATE TABLE IF NOT EXISTS sales (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  item_id INTEGER NOT NULL REFERENCES items(id),
  quantity INTEGER NOT NULL,
  unit_price INTEGER NOT NULL,
  total INTEGER NOT NULL,
  transaction_id INTEGER REFERENCES transactions(id),
  created_at INTEGER NOT NULL,
  revoked_at INTEGER,
  revoked_by INTEGER REFERENCES users(id)
);

-- ===================== КЕЙСЫ =====================

CREATE TABLE IF NOT EXISTS cases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  color TEXT,
  key_item_id INTEGER NOT NULL REFERENCES items(id),
  active INTEGER NOT NULL DEFAULT 1,
  archived_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER
);

CREATE TABLE IF NOT EXISTS case_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id INTEGER NOT NULL REFERENCES cases(id),
  version INTEGER NOT NULL,
  active INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id),
  created_at INTEGER NOT NULL,
  UNIQUE(case_id, version)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_case_one_active ON case_versions(case_id) WHERE active = 1;

CREATE TABLE IF NOT EXISTS case_tiers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  version_id INTEGER NOT NULL REFERENCES case_versions(id),
  rarity_id INTEGER NOT NULL REFERENCES rarities(id),
  weight INTEGER NOT NULL,
  UNIQUE(version_id, rarity_id)
);

CREATE TABLE IF NOT EXISTS case_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  version_id INTEGER NOT NULL REFERENCES case_versions(id),
  item_id INTEGER NOT NULL REFERENCES items(id),
  rarity_id INTEGER NOT NULL REFERENCES rarities(id),
  weight INTEGER NOT NULL,
  UNIQUE(version_id, item_id)
);

CREATE TABLE IF NOT EXISTS case_pity_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  version_id INTEGER NOT NULL REFERENCES case_versions(id),
  min_rarity_id INTEGER NOT NULL REFERENCES rarities(id),
  threshold_n INTEGER NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS case_openings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  case_id INTEGER NOT NULL REFERENCES cases(id),
  version_id INTEGER NOT NULL REFERENCES case_versions(id),
  roll_tier INTEGER NOT NULL,
  roll_item INTEGER NOT NULL,
  rarity_id INTEGER NOT NULL REFERENCES rarities(id),
  item_id INTEGER NOT NULL REFERENCES items(id),
  pity_triggered INTEGER NOT NULL DEFAULT 0,
  key_consumed INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  revoked_at INTEGER,
  revoked_by INTEGER REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_case_openings_user ON case_openings(user_id, created_at);

CREATE TABLE IF NOT EXISTS user_case_pity (
  user_id INTEGER NOT NULL REFERENCES users(id),
  case_id INTEGER NOT NULL REFERENCES cases(id),
  counter INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, case_id)
);

CREATE TABLE IF NOT EXISTS case_limits (
  case_id INTEGER PRIMARY KEY REFERENCES cases(id),
  default_daily_limit INTEGER
);

CREATE TABLE IF NOT EXISTS user_case_limit_overrides (
  user_id INTEGER NOT NULL REFERENCES users(id),
  case_id INTEGER NOT NULL REFERENCES cases(id),
  daily_limit INTEGER NOT NULL,
  PRIMARY KEY (user_id, case_id)
);

CREATE TABLE IF NOT EXISTS user_case_opens (
  user_id INTEGER NOT NULL REFERENCES users(id),
  case_id INTEGER NOT NULL REFERENCES cases(id),
  day TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, case_id, day)
);

-- ===================== ДОСТИЖЕНИЯ =====================

CREATE TABLE IF NOT EXISTS achievements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  condition_type TEXT NOT NULL,
  condition_value INTEGER NOT NULL,
  condition_game_module_id TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER
);

CREATE TABLE IF NOT EXISTS achievement_rewards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  achievement_id INTEGER NOT NULL REFERENCES achievements(id),
  reward_type TEXT NOT NULL,
  currency_amount INTEGER,
  item_id INTEGER REFERENCES items(id),
  item_quantity INTEGER
);

CREATE TABLE IF NOT EXISTS user_achievements (
  user_id INTEGER NOT NULL REFERENCES users(id),
  achievement_id INTEGER NOT NULL REFERENCES achievements(id),
  unlocked_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, achievement_id)
);

-- ===================== ПРОМОКОДЫ =====================

CREATE TABLE IF NOT EXISTS promo_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL,
  currency_amount INTEGER,
  item_id INTEGER REFERENCES items(id),
  item_quantity INTEGER,
  max_activations INTEGER,
  per_user_limit INTEGER NOT NULL DEFAULT 1,
  used_count INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER,
  active INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER REFERENCES users(id),
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS promo_redemptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  promo_id INTEGER NOT NULL REFERENCES promo_codes(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  device_id TEXT,
  redeemed_at INTEGER NOT NULL,
  revoked_at INTEGER,
  revoked_by INTEGER REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_promo_redemptions_user ON promo_redemptions(user_id, promo_id);

-- ===================== КОМНАТЫ И МАТЧИ =====================

CREATE TABLE IF NOT EXISTS game_modules (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  version TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0,
  min_players INTEGER NOT NULL,
  max_players INTEGER NOT NULL,
  updated_at INTEGER
);

CREATE TABLE IF NOT EXISTS rooms (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  join_code TEXT NOT NULL UNIQUE,
  game_module_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'lobby',
  settings_json TEXT,
  is_active INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id),
  created_at INTEGER NOT NULL,
  started_at INTEGER,
  finished_at INTEGER,
  closed_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_rooms_status ON rooms(status);

CREATE TABLE IF NOT EXISTS room_players (
  room_id INTEGER NOT NULL REFERENCES rooms(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  joined_at INTEGER NOT NULL,
  ready INTEGER NOT NULL DEFAULT 0,
  left_at INTEGER,
  PRIMARY KEY (room_id, user_id)
);

CREATE TABLE IF NOT EXISTS room_moderators (
  room_id INTEGER NOT NULL REFERENCES rooms(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  mode TEXT NOT NULL,
  assigned_by INTEGER REFERENCES users(id),
  assigned_at INTEGER NOT NULL,
  PRIMARY KEY (room_id, user_id)
);

CREATE TABLE IF NOT EXISTS matches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  room_id INTEGER REFERENCES rooms(id),
  game_module_id TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  finished_at INTEGER,
  result_json TEXT
);

CREATE TABLE IF NOT EXISTS match_players (
  match_id INTEGER NOT NULL REFERENCES matches(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  place INTEGER,
  score INTEGER,
  stats_json TEXT,
  PRIMARY KEY (match_id, user_id)
);

-- ===================== СТАТИСТИКА И РЕЙТИНГ =====================

CREATE TABLE IF NOT EXISTS profile_stats (
  user_id INTEGER NOT NULL REFERENCES users(id),
  game_module_id TEXT NOT NULL,
  matches_played INTEGER NOT NULL DEFAULT 0,
  wins INTEGER NOT NULL DEFAULT 0,
  rating INTEGER NOT NULL DEFAULT 1000,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, game_module_id)
);

CREATE TABLE IF NOT EXISTS rating_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  game_module_id TEXT NOT NULL,
  rating INTEGER NOT NULL,
  delta INTEGER NOT NULL,
  match_id INTEGER REFERENCES matches(id),
  recorded_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rating_history_user ON rating_history(user_id, game_module_id, recorded_at);

-- ===================== АДМИНКА =====================

CREATE TABLE IF NOT EXISTS admin_audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_id INTEGER NOT NULL REFERENCES users(id),
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id INTEGER,
  before_json TEXT,
  after_json TEXT,
  reason TEXT,
  confirmed_by_code INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_admin ON admin_audit_log(admin_id, created_at);
CREATE INDEX IF NOT EXISTS idx_audit_target ON admin_audit_log(target_type, target_id);

CREATE TABLE IF NOT EXISTS confirmation_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL,
  admin_id INTEGER NOT NULL REFERENCES users(id),
  action TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER,
  created_at INTEGER NOT NULL
);

-- ===================== БЭЗЭР (рынок) =====================

CREATE TABLE IF NOT EXISTS bazaar_listings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  seller_id INTEGER NOT NULL REFERENCES users(id),
  item_id INTEGER NOT NULL REFERENCES items(id),
  quantity INTEGER NOT NULL,
  price_per_unit INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL,
  updated_at INTEGER,
  reviewed_by INTEGER REFERENCES users(id),
  reviewed_at INTEGER,
  review_reason TEXT,
  buyer_id INTEGER REFERENCES users(id),
  sold_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_bazaar_status ON bazaar_listings(status, created_at);
CREATE INDEX IF NOT EXISTS idx_bazaar_seller ON bazaar_listings(seller_id);

-- ===================== ТУРНИРЫ =====================

CREATE TABLE IF NOT EXISTS tournaments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  game_module_id TEXT NOT NULL,
  rounds_planned INTEGER NOT NULL DEFAULT 3,
  current_round INTEGER NOT NULL DEFAULT 0,
  settings_json TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at INTEGER NOT NULL,
  started_at INTEGER,
  finished_at INTEGER
);

CREATE TABLE IF NOT EXISTS tournament_participants (
  tournament_id INTEGER NOT NULL REFERENCES tournaments(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  points INTEGER NOT NULL DEFAULT 0,
  wins INTEGER NOT NULL DEFAULT 0,
  total_score INTEGER NOT NULL DEFAULT 0,
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (tournament_id, user_id)
);

CREATE TABLE IF NOT EXISTS tournament_rounds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tournament_id INTEGER NOT NULL REFERENCES tournaments(id),
  round_number INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  started_at INTEGER,
  finished_at INTEGER,
  UNIQUE(tournament_id, round_number)
);

CREATE TABLE IF NOT EXISTS tournament_tables (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  round_id INTEGER NOT NULL REFERENCES tournament_rounds(id),
  room_id INTEGER REFERENCES rooms(id),
  table_number INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  match_id INTEGER REFERENCES matches(id),
  UNIQUE(round_id, table_number)
);

CREATE TABLE IF NOT EXISTS tournament_table_players (
  table_id INTEGER NOT NULL REFERENCES tournament_tables(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  place INTEGER,
  points INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (table_id, user_id)
);

-- ===================== ХРОНИКА АУЛА (лента событий) =====================

CREATE TABLE IF NOT EXISTS chronicle_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  type TEXT NOT NULL,
  game_module_id TEXT,
  room_id INTEGER,
  match_id INTEGER,
  tournament_id INTEGER,
  actor_user_id INTEGER REFERENCES users(id),
  target_user_id INTEGER REFERENCES users(id),
  title TEXT NOT NULL,
  payload_json TEXT
);
CREATE INDEX IF NOT EXISTS idx_chronicle_ts ON chronicle_events(ts DESC);
CREATE INDEX IF NOT EXISTS idx_chronicle_type ON chronicle_events(type, ts DESC);
CREATE INDEX IF NOT EXISTS idx_chronicle_actor ON chronicle_events(actor_user_id, ts DESC);

-- ===================== КОЛЛЕКТИВНЫЕ КЕЙСЫ =====================

CREATE TABLE IF NOT EXISTS collective_cases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  room_id INTEGER NOT NULL REFERENCES rooms(id),
  case_id INTEGER NOT NULL REFERENCES cases(id),
  status TEXT NOT NULL DEFAULT 'collecting',
  distribution TEXT NOT NULL DEFAULT 'random',
  keys_needed INTEGER NOT NULL DEFAULT 2,
  keys_collected INTEGER NOT NULL DEFAULT 0,
  winner_user_id INTEGER REFERENCES users(id),
  result_json TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at INTEGER NOT NULL,
  opened_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_cc_room ON collective_cases(room_id, status);

CREATE TABLE IF NOT EXISTS collective_case_contributions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  collective_case_id INTEGER NOT NULL REFERENCES collective_cases(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  key_item_id INTEGER REFERENCES items(id),
  contribution_type TEXT NOT NULL DEFAULT 'key',
  created_at INTEGER NOT NULL
);

-- ===================== ГАЙДЫ (роли и игры) =====================

CREATE TABLE IF NOT EXISTS guides (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL DEFAULT 'role',           -- 'game' | 'role'
  game_module_id TEXT,                          -- null = для всей платформы
  role_code TEXT,                               -- для kind='role'
  language TEXT NOT NULL DEFAULT 'ru',
  title TEXT NOT NULL,
  subtitle TEXT,
  goal TEXT,
  phases_json TEXT,                             -- [{title, text}]
  tips_json TEXT,                               -- string[]
  mistakes_json TEXT,                           -- string[]
  icon TEXT,
  color TEXT,
  image_url TEXT,
  video_url TEXT,
  sort_order INTEGER NOT NULL DEFAULT 100,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_guides_game ON guides(game_module_id, kind, role_code);

-- ===================== НАГРАДЫ ПАРТИИ (MVP и номинации) =====================

CREATE TABLE IF NOT EXISTS match_awards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  match_id INTEGER NOT NULL REFERENCES matches(id),
  room_id INTEGER,
  type TEXT NOT NULL,            -- 'best_detective' | 'best_liar' | 'most_suspicious' | 'mvp'
  title TEXT NOT NULL,
  user_id INTEGER REFERENCES users(id),
  votes INTEGER,                 -- для MVP — число голосов
  prize INTEGER NOT NULL DEFAULT 0,
  auto INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_match_awards_match ON match_awards(match_id);

-- ===================== СТАВКИ НАБЛЮДАТЕЛЕЙ (выбывшие) =====================

CREATE TABLE IF NOT EXISTS match_bets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  match_id INTEGER NOT NULL REFERENCES matches(id),
  room_id INTEGER,
  user_id INTEGER NOT NULL REFERENCES users(id),
  prediction TEXT NOT NULL,      -- 'town' | 'mafia'
  stake INTEGER NOT NULL,
  day_number INTEGER NOT NULL DEFAULT 1,  -- ночь, когда сделана ставка (раньше = выше %)
  payout_pct INTEGER,            -- зафиксированный на момент ставки % выигрыша
  payout INTEGER NOT NULL DEFAULT 0,
  settled INTEGER NOT NULL DEFAULT 0,
  won INTEGER,                   -- 1/0/null (матч не завершён)
  created_at INTEGER NOT NULL,
  settled_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_match_bets_match ON match_bets(match_id);
CREATE INDEX IF NOT EXISTS idx_match_bets_user ON match_bets(user_id, created_at);

-- ===================== ПРОГНОЗЫ РОЛЕЙ («Амир — мафия») =====================

CREATE TABLE IF NOT EXISTS role_predictions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  match_id INTEGER NOT NULL REFERENCES matches(id),
  room_id INTEGER,
  user_id INTEGER NOT NULL REFERENCES users(id),       -- кто предсказал
  target_user_id INTEGER NOT NULL REFERENCES users(id), -- про кого
  guessed_role TEXT NOT NULL,    --RoleId (mafia/doctor/commissar/mistress/tamada/civilian)
  day_number INTEGER NOT NULL DEFAULT 1,               -- на какой день сделан прогноз
  multiplier REAL NOT NULL DEFAULT 1,                  -- коэффициент (чем раньше — тем больше)
  base_amount INTEGER NOT NULL DEFAULT 10,             -- базовая выплата на момент прогноза
  correct INTEGER,               -- 1/0/null (матч не завершён)
  payout INTEGER NOT NULL DEFAULT 0,
  settled INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  settled_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_role_predictions_match ON role_predictions(match_id);
CREATE INDEX IF NOT EXISTS idx_role_predictions_user ON role_predictions(user_id, created_at);
`;

/**
 * Идемпотентные ALTER-миграции для уже существующих БД.
 * Вызывается после SCHEMA_SQL. Новые таблицы уже созданы выше
 * (все CREATE TABLE IF NOT EXISTS), поэтому здесь только ALTER COLUMN.
 */
export function ensureAlterMigrations(db: any): void {
  const hasCol = (table: string, column: string): boolean => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    return cols.some(c => c.name === column);
  };

  // items.preview_config — JSON с параметрами визуала предмета
  if (!hasCol('items', 'preview_config')) {
    db.exec(`ALTER TABLE items ADD COLUMN preview_config TEXT`);
  }

  // cases.kind — 'box' (ключ) | 'lottery' (валюта)
  if (!hasCol('cases', 'kind')) {
    db.exec(`ALTER TABLE cases ADD COLUMN kind TEXT NOT NULL DEFAULT 'box'`);
  }

  // cases.ticket_price — цена билета лотереи
  if (!hasCol('cases', 'ticket_price')) {
    db.exec(`ALTER TABLE cases ADD COLUMN ticket_price INTEGER`);
  }

  // Достижения: редкость (5 уровней), скрытое условие, иконка, привязка к игре
  if (!hasCol('achievements', 'rarity')) {
    db.exec(`ALTER TABLE achievements ADD COLUMN rarity TEXT NOT NULL DEFAULT 'common'`);
  }
  if (!hasCol('achievements', 'hidden')) {
    db.exec(`ALTER TABLE achievements ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0`);
  }
  if (!hasCol('achievements', 'icon')) {
    db.exec(`ALTER TABLE achievements ADD COLUMN icon TEXT`);
  }
  if (!hasCol('achievements', 'hint')) {
    db.exec(`ALTER TABLE achievements ADD COLUMN hint TEXT`);
  }
  if (!hasCol('user_achievements', 'match_id')) {
    db.exec(`ALTER TABLE user_achievements ADD COLUMN match_id INTEGER`);
  }

  // Турниры: формат (rounds | swiss | single_elim | double_elim)
  if (!hasCol('tournaments', 'format')) {
    db.exec(`ALTER TABLE tournaments ADD COLUMN format TEXT NOT NULL DEFAULT 'rounds'`);
  }

  // Участники турнира: поражения (для сеток на выбывание), флаг выбытия, место выбытия
  if (!hasCol('tournament_participants', 'losses')) {
    db.exec(`ALTER TABLE tournament_participants ADD COLUMN losses INTEGER NOT NULL DEFAULT 0`);
  }
  if (!hasCol('tournament_participants', 'eliminated')) {
    db.exec(`ALTER TABLE tournament_participants ADD COLUMN eliminated INTEGER NOT NULL DEFAULT 0`);
  }
  if (!hasCol('tournament_participants', 'out_place')) {
    db.exec(`ALTER TABLE tournament_participants ADD COLUMN out_place INTEGER`);
  }
  // Раунд, в котором участник выбыл (для итоговой расстановки мест в сетке)
  if (!hasCol('tournament_participants', 'eliminated_round')) {
    db.exec(`ALTER TABLE tournament_participants ADD COLUMN eliminated_round INTEGER`);
  }

  // Участники: ничьи (шахматы: очки за ничью, wins/losses не трогаем) и байи (швейцарка)
  if (!hasCol('tournament_participants', 'draws')) {
    db.exec(`ALTER TABLE tournament_participants ADD COLUMN draws INTEGER NOT NULL DEFAULT 0`);
  }
  if (!hasCol('tournament_participants', 'byes')) {
    db.exec(`ALTER TABLE tournament_participants ADD COLUMN byes INTEGER NOT NULL DEFAULT 0`);
  }

  // Игрок за столом: сторона ('w' | 'b' — для модулей с sides) и флаг ничьей
  if (!hasCol('tournament_table_players', 'side')) {
    db.exec(`ALTER TABLE tournament_table_players ADD COLUMN side TEXT`);
  }
  if (!hasCol('tournament_table_players', 'draw')) {
    db.exec(`ALTER TABLE tournament_table_players ADD COLUMN draw INTEGER NOT NULL DEFAULT 0`);
  }

  // Стол: число переигровок (тай-брейков после ничьей) и кто играет белым
  if (!hasCol('tournament_tables', 'rematch_count')) {
    db.exec(`ALTER TABLE tournament_tables ADD COLUMN rematch_count INTEGER NOT NULL DEFAULT 0`);
  }
  if (!hasCol('tournament_tables', 'white_user_id')) {
    db.exec(`ALTER TABLE tournament_tables ADD COLUMN white_user_id INTEGER`);
  }
  // Журнал цветов стола по партиям: [[белый, чёрный], ...] — тай-брейк меняет цвета на тех же местах
  if (!hasCol('tournament_tables', 'sides_json')) {
    db.exec(`ALTER TABLE tournament_tables ADD COLUMN sides_json TEXT`);
  }

  // Сетка на вылет (1-на-1): посев по рейтингу — { size, seeds: [{userId, seed}], slots }
  if (!hasCol('tournaments', 'bracket_json')) {
    db.exec(`ALTER TABLE tournaments ADD COLUMN bracket_json TEXT`);
  }

  // Матчи: количество игроков (для аналитики)
  if (!hasCol('matches', 'player_count')) {
    db.exec(`ALTER TABLE matches ADD COLUMN player_count INTEGER`);
  }

  // Ставки: ночь ставки и зафиксированный процент выигрыша
  // (чем раньше ставка — тем выше процент: алгоритм убывающих ночей)
  if (!hasCol('match_bets', 'day_number')) {
    db.exec(`ALTER TABLE match_bets ADD COLUMN day_number INTEGER NOT NULL DEFAULT 1`);
  }
  if (!hasCol('match_bets', 'payout_pct')) {
    db.exec(`ALTER TABLE match_bets ADD COLUMN payout_pct INTEGER`);
  }

  // items.color / cases.color — цвет предмета и кейса (ключ подкрашивается под кейс)
  if (!hasCol('items', 'color')) {
    db.exec(`ALTER TABLE items ADD COLUMN color TEXT`);
  }
  if (!hasCol('cases', 'color')) {
    db.exec(`ALTER TABLE cases ADD COLUMN color TEXT`);
  }

  // ─── Танки: гараж игроков (купленные машины, улучшения, выбранная машина) ───
  db.exec(`CREATE TABLE IF NOT EXISTS tank_garage (
    user_id INTEGER NOT NULL,
    tank_id TEXT NOT NULL,
    acquired_at INTEGER NOT NULL,
    acquired_by TEXT NOT NULL DEFAULT 'default',
    PRIMARY KEY (user_id, tank_id)
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS tank_upgrades (
    user_id INTEGER NOT NULL,
    tank_id TEXT NOT NULL,
    line TEXT NOT NULL,
    level INTEGER NOT NULL,
    PRIMARY KEY (user_id, tank_id, line)
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS tank_selected (
    user_id INTEGER PRIMARY KEY,
    tank_id TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  )`);
  // Карьера в «Танках»: накопительная статистика за все бои (для наград и достижений).
  // last_match_id — последний учтённый бой: повторный расчёт того же матча ничего не дублирует.
  db.exec(`CREATE TABLE IF NOT EXISTS tank_career (
    user_id INTEGER PRIMARY KEY,
    matches INTEGER NOT NULL DEFAULT 0,
    wins INTEGER NOT NULL DEFAULT 0,
    kills INTEGER NOT NULL DEFAULT 0,
    deaths INTEGER NOT NULL DEFAULT 0,
    damage INTEGER NOT NULL DEFAULT 0,
    points INTEGER NOT NULL DEFAULT 0,
    captures INTEGER NOT NULL DEFAULT 0,
    turrets_destroyed INTEGER NOT NULL DEFAULT 0,
    best_streak INTEGER NOT NULL DEFAULT 0,
    ricochet_kills INTEGER NOT NULL DEFAULT 0,
    mine_kills INTEGER NOT NULL DEFAULT 0,
    ram_kills INTEGER NOT NULL DEFAULT 0,
    last_match_id INTEGER,
    updated_at INTEGER NOT NULL
  )`);
}
