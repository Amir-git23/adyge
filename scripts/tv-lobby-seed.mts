// Тестовый скрипт: создаёт пользователей, комнату и наполняет лобби,
// чтобы визуально проверить ТВ-экран (аватарки, титулы, звания).
// Запуск: node scripts/tv-lobby-seed.mts (из корня репо, нужен запущенный сервер)
const BASE = 'http://127.0.0.1:3000';

const jars = new Map<string, string>(); // name -> cookie

async function api(name, path, opts = {}) {
  const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
  const ck = jars.get(name);
  if (ck) headers['Cookie'] = ck;
  const res = await fetch(BASE + path, { ...opts, headers });
  const setCookie = res.headers.get('set-cookie');
  if (setCookie) jars.set(name, setCookie.split(';')[0]);
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  if (!res.ok) throw new Error(`${path}: ${res.status} ${text.slice(0, 200)}`);
  return data;
}

async function main() {
  // 1. Пользователи
  const users = [
    { name: 'Аслан', emoji: null },
    { name: 'Мадина', emoji: null },
    { name: 'Тимур', emoji: null },
    { name: 'Динара', emoji: null },
    { name: 'Нарт', emoji: null },
  ];
  for (const u of users) {
    try {
      await api(u.name, '/api/auth/register', { method: 'POST', body: JSON.stringify({ nickname: u.name, pin: '1234', deviceId: 'dev-' + u.name }) });
    } catch (e) { if (!/409|CONFLICT/i.test(String(e))) console.log('reg', u.name, e.message); }
    await api(u.name, '/api/auth/login', { method: 'POST', body: JSON.stringify({ nickname: u.name, pin: '1234', deviceId: 'dev-' + u.name }) }).catch(e => console.log('login', u.name, e.message));
  }

  // 2. Админ — логин в админку (роль admin уже выдана в БД)
  const { execSync } = await import('node:child_process');
  await api('admin', '/api/admin/login', { method: 'POST', body: JSON.stringify({ nickname: 'tvtest_admin', pin: '1234' }) });

  // 3. Комната
  const created = await api('admin', '/api/admin/rooms', { method: 'POST', body: JSON.stringify({ gameModuleId: 'mountain_aul', settings: {} }) });
  const room = created.room;
  console.log('room', room.id, room.joinCode);

  // 4. Игроки входят
  for (const u of users) {
    const r = await api(u.name, '/api/rooms/join', { method: 'POST', body: JSON.stringify({ code: room.joinCode }) });
    console.log('joined', u.name, r.joinCode || 'ok');
  }

  // 5. Готовность части игроков
  await api('Мадина', '/api/rooms/ready', { method: 'POST', body: JSON.stringify({ ready: true }) }).catch(() => {});
  await api('Нарт', '/api/rooms/ready', { method: 'POST', body: JSON.stringify({ ready: true }) }).catch(() => {});

  // 6. Косметика напрямую в БД: титул, редкий аватар, анимация, рейтинг
  execSync(`cd server && node -e "
    const Database = require('better-sqlite3');
    const db = new Database('../data/adyge.db');
    const ensureRarity = (code, name, color, sort) => {
      let r = db.prepare('SELECT id FROM rarities WHERE code = ?').get(code);
      if (!r) { db.prepare('INSERT INTO rarities (code,name,color,sort_order,active) VALUES (?,?,?,?,1)').run(code,name,color,sort); r = db.prepare('SELECT id FROM rarities WHERE code = ?').get(code); }
      return r.id;
    };
    const legendId = ensureRarity('legend','Легендарный','#f0abfc',6);
    const rareId = ensureRarity('rare','Редкий','#60a5fa',3);
    const mkItem = (code,name,cat,rar,preview,price) => {
      let i = db.prepare('SELECT id FROM items WHERE code = ?').get(code);
      if (!i) { db.prepare('INSERT INTO items (code,name,description,category,rarity_id,asset_path,preview_config,price,sell_price,soulbound,in_shop,active,created_at) VALUES (?,?,?,?,?,?,?,?,?,0,1,1,strftime(\\'%s\\',\\'now\\'))').run(code,name,null,cat,rar,null,JSON.stringify(preview),price,Math.floor(price/2)); i = db.prepare('SELECT id FROM items WHERE code = ?').get(code); }
      return i.id;
    };
    const give = (user, item, slot) => {
      const u = db.prepare('SELECT id FROM users WHERE nickname = ?').get(user);
      db.prepare('INSERT OR IGNORE INTO user_inventory (user_id,item_id,quantity,source,granted_at) VALUES (?,?,1,\\'test\\',strftime(\\'%s\\',\\'now\\'))').run(u.id,item);
      db.prepare('INSERT INTO user_equipped (user_id,slot,item_id,equipped_at) VALUES (?,?,?,strftime(\\'%s\\',\\'now\\')) ON CONFLICT(user_id,slot) DO UPDATE SET item_id = excluded.item_id').run(u.id,slot,item);
    };
    const t1 = mkItem('title_hanstem','Ханэ-тхамада','title',legendId,{text:'Ханэ-тхамада',color:'#f0abfc',glow:true},900);
    const t2 = mkItem('title_sovet','Светский лев','title',rareId,{text:'Светский лев',color:'#60a5fa',glow:false},300);
    const a1 = mkItem('avatar_oren','Орёл','avatar',legendId,{emoji:'🦅'},500);
    const a2 = mkItem('avatar_papaha','Папаха','avatar',rareId,{emoji:'🎩'},250);
    const an1 = mkItem('anim_pulse_g','Пульсация','cosmetic_animation',rareId,{animationName:'pulse',duration:1800,color:'#22d3ee'},200);
    give('Аслан',t1,'title'); give('Аслан',a1,'avatar'); give('Аслан',an1,'animation_set');
    give('Мадина',t2,'title'); give('Мадина',a2,'avatar');
    give('Тимур',an1,'animation_set');
    // рейтинги/звания
    const stats = [['Аслан',1420,18,24],['Мадина',1180,11,20],['Тимур',1040,6,15],['Динара',980,2,10],['Нарт',null,0,0]];
    for (const [nick,rating,wins,matches] of stats) {
      const u = db.prepare('SELECT id FROM users WHERE nickname = ?').get(nick);
      if (rating === null) continue;
      db.prepare('INSERT INTO profile_stats (user_id,game_module_id,matches_played,wins,rating,updated_at) VALUES (?,\\'mountain_aul\\',?,?,?,strftime(\\'%s\\',\\'now\\')) ON CONFLICT(user_id,game_module_id) DO UPDATE SET rating = excluded.rating, matches_played = excluded.matches_played, wins = excluded.wins').run(u.id,matches,wins,rating);
    }
    console.log('cosmetics ok');
  "`, { stdio: 'inherit' });

  // 7. Дёргаем room:state — переподключение socket у ТВ подхватит через tv:active-changed? Достаточно обновления страницы
  console.log('DONE. Join code:', room.joinCode);
}

main().catch(e => { console.error('FATAL', e); process.exit(1); });
