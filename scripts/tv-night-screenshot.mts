// Медленный прогон матча для скриншотов ТВ: ночь (3 стадии) → речи → обсуждение → голосование.
// Ночные действия НЕ делаем — стадии идут по таймеру (20с), ТВ успевает показать NightPanel и дождь.
// БТ1 и БТ2 получают экипированные иконки из магазина (☃️ и 🦅) — для дождя и речей.
import { createRequire } from 'node:module';
const require2 = createRequire('/home/z/my-project/adyge/server/package.json');
const Database = require2('better-sqlite3');

const BASE = 'http://localhost:3000';
let cookieJar: Record<string, string> = {};
function cookieHeader(): string { return Object.entries(cookieJar).map(([k, v]) => `${k}=${v}`).join('; '); }
function absorbCookies(res: any): void {
  const raw = res.headers.getSetCookie?.() || [];
  for (const c of raw) { const [pair] = c.split(';'); const i = pair.indexOf('='); cookieJar[pair.slice(0, i)] = pair.slice(i + 1); }
}
async function api(path: string, opts: RequestInit = {}): Promise<any> {
  const res = await fetch(`${BASE}${path}`, { ...opts, headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(), ...(opts.headers || {}) } });
  absorbCookies(res);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${path}: ${res.status} ${JSON.stringify(data)}`);
  return data;
}
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
function setCookie(ck: string): void { cookieJar = {}; for (const pair of ck.split('; ')) { const i = pair.indexOf('='); cookieJar[pair.slice(0, i)] = pair.slice(i + 1); } }

async function main() {
  // Очистка старых тестовых пользователей/комнат
  const db = new Database(process.env.DB_PATH || '/home/z/my-project/adyge/data/adyge.db');
  db.pragma('foreign_keys = OFF');
  const users = db.prepare("SELECT id FROM users WHERE nickname LIKE 'БТ%'").all();
  for (const u of users) {
    for (const t of ['match_bets', 'match_awards', 'device_accounts', 'user_achievements', 'transactions', 'wallets', 'room_players', 'match_players', 'user_sessions', 'user_equipped', 'user_inventory', 'users']) {
      try { db.prepare('DELETE FROM ' + t + ' WHERE user_id=?').run(u.id); } catch {}
    }
  }
  db.prepare("UPDATE rooms SET status='closed', is_active=0 WHERE status IN ('lobby','playing','finished')").run();
  db.pragma('foreign_keys = ON');
  db.close();

  await api('/api/admin/login', { method: 'POST', body: JSON.stringify({ nickname: 'admin', pin: '4321' }) });
  const adminCk = cookieHeader();

  const players: Array<{ nick: string; cookie: string; id: number }> = [];
  for (let i = 1; i <= 6; i++) {
    const nick = `БТ${i}`;
    cookieJar = {};
    try {
      await api('/api/auth/register', { method: 'POST', body: JSON.stringify({ nickname: nick, pin: '1234', deviceId: 'dev-tv-' + i }) });
    } catch {
      await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ nickname: nick, pin: '1234', deviceId: 'dev-tv-' + i }) });
    }
    const me = await api('/api/me');
    players.push({ nick, cookie: cookieHeader(), id: me.user.id });
  }
  console.log('players:', players.map(p => `${p.nick}#${p.id}`).join(', '));

  // Магазин: БТ1 — набор эмоций + титул «Хан гор», БТ2 — эмодзи-аватар + титул
  const db2 = new Database(process.env.DB_PATH || '/home/z/my-project/adyge/data/adyge.db');
  const emoteItem = db2.prepare("SELECT id FROM items WHERE code = 'emote_classic'").get() as any;
  if (!emoteItem) {
    db2.prepare(`INSERT INTO items (code, name, description, category, rarity_id, asset_path, preview_config,
                 price, sell_price, soulbound, in_shop, active, created_at)
                 VALUES ('emote_classic', 'Горные эмоции', 'Классический набор эмоций аула', 'cosmetic_emote',
                 NULL, NULL, ?, 100, 40, 0, 1, 1, ?)`)
      .run(JSON.stringify({ emojis: ['😀', '😂', '🔥', '👏', '😮', '🤝'] }), 1798457700000);
  }
  const give = (nick: string, kind: 'emote' | 'title' | 'avatar', code: string, slot: string) => {
    const u = db2.prepare('SELECT id FROM users WHERE nickname = ?').get(nick) as any;
    const item = db2.prepare('SELECT id FROM items WHERE code = ?').get(code) as any;
    if (!u || !item) return;
    db2.prepare('INSERT OR IGNORE INTO user_inventory (user_id, item_id, quantity, source, granted_at) VALUES (?, ?, 1, ?, 1798457700000)').run(u.id, item.id, 'seed');
    db2.prepare('INSERT INTO user_equipped (user_id, slot, item_id, equipped_at) VALUES (?, ?, ?, 1798457700000) ON CONFLICT(user_id,slot) DO UPDATE SET item_id=excluded.item_id').run(u.id, slot, item.id);
    console.log(`${kind} ${code} → ${nick}`);
  };
  give('БТ1', 'emote', 'emote_classic', 'emote_set');
  give('БТ1', 'title', 'han_title', 'title');
  give('БТ2', 'avatar', 'papaha', 'avatar');
  give('БТ2', 'title', 'ukh_title', 'title');
  // Аватар-предмет «Папаха» без картинки → добавим эмодзи-конфиг
  db2.prepare("UPDATE items SET preview_config = ? WHERE code = 'papaha' AND (preview_config IS NULL OR preview_config = '')").run(JSON.stringify({ emoji: '🎩' }));
  db2.prepare("UPDATE items SET preview_config = ? WHERE code = 'han_title' AND (preview_config IS NULL OR preview_config = '')").run(JSON.stringify({ text: 'Хан гор', color: '#facc15' }));
  db2.prepare("UPDATE items SET preview_config = ? WHERE code = 'ukh_title' AND (preview_config IS NULL OR preview_config = '')").run(JSON.stringify({ text: 'Уница', color: '#22d3ee' }));
  db2.close();

  setCookie(adminCk);
  const created = await api('/api/admin/rooms', {
    method: 'POST',
    body: JSON.stringify({
      gameModuleId: 'mountain_aul',
      settings: {
        mafiaCount: 1, doctorCount: 1, commissarCount: 1, mistressCount: 0, tamadaCount: 1,
        stageSeconds: 20, revealSeconds: 8, morningSeconds: 8,
        speechesEnabled: true, speechSeconds: 18, daySeconds: 60, votingSeconds: 30, voteResultSeconds: 8,
      },
    }),
  });
  const room = created.room;
  console.log('room:', room.joinCode, room.id);

  for (const p of players) {
    setCookie(p.cookie);
    await api('/api/rooms/join', { method: 'POST', body: JSON.stringify({ code: room.joinCode }) });
  }

  setCookie(adminCk);
  await api(`/api/admin/rooms/${room.id}/active`, { method: 'POST', body: JSON.stringify({ active: true }) });
  const startRes = await api(`/api/admin/rooms/${room.id}/start`, { method: 'POST' });
  console.log('start:', startRes.ok === false ? JSON.stringify(startRes) : 'ok');

  // Держим матч живым ~4 минуты — ночные стадии по таймеру, потом речи/день/голосование
  console.log('HOLD: держим матч ~240с для скриншотов');
  await sleep(240000);
  console.log('done');
  process.exit(0);
}
main().catch(e => { console.error('FAIL', e); process.exit(1); });
