// Прогон матча для скриншотов ТВ: ночь (альмаст) → речи → обсуждение → голосование → финал.
// Игроки с экипировкой из магазина: БТ1 — набор эмоций + титул «Хан гор», БТ2 — аватар + титул.
// В конце матч доводится до победы аула (альмаста изгоняют голосованием) и ДЕРЖИТСЯ финальный экран.
import { createRequire } from 'node:module';
import { io } from 'socket.io-client';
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
function wsConnect(cookie: string, onSock?: (s: any) => void): Promise<any> {
  return new Promise((resolve, reject) => {
    const s = io(BASE, { transports: ['websocket'], extraHeaders: { cookie } });
    s.on('connect', () => { onSock?.(s); resolve(s); });
    s.on('connect_error', reject);
    setTimeout(() => reject(new Error('ws timeout')), 8000);
  });
}
function emit(s: any, ev: string, payload: any): Promise<any> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout ${ev}`)), 6000);
    s.emit(ev, payload, (r: any) => { clearTimeout(t); r?.ok === false ? reject(new Error(r?.error?.message || 'ws error')) : resolve(r); });
  });
}

async function main() {
  const dbPath = process.env.DB_PATH || '/home/z/my-project/adyge/data/adyge.db';
  // Очистка старых тестовых пользователей/комнат
  const db = new Database(dbPath);
  db.pragma('foreign_keys = OFF');
  const users = db.prepare("SELECT id FROM users WHERE nickname LIKE 'БТ%'").all();
  for (const u of users) {
    for (const t of ['match_bets', 'match_awards', 'device_accounts', 'user_achievements', 'transactions', 'wallets', 'room_players', 'match_players', 'user_sessions', 'user_equipped', 'user_inventory', 'users']) {
      try { db.prepare('DELETE FROM ' + t + ' WHERE user_id=?').run(u.id); } catch {}
    }
  }
  db.prepare("UPDATE rooms SET status='closed', is_active=0 WHERE status IN ('lobby','playing','finished')").run();
  db.pragma('foreign_keys = ON');

  // Магазин: набор эмоций + конфиги аватара/титулов
  const emoteItem = db.prepare("SELECT id FROM items WHERE code = 'emote_classic'").get() as any;
  if (!emoteItem) {
    db.prepare(`INSERT INTO items (code, name, description, category, rarity_id, asset_path, preview_config,
                 price, sell_price, soulbound, in_shop, active, created_at)
                 VALUES ('emote_classic', 'Горные эмоции', 'Классический набор эмоций аула', 'cosmetic_emote',
                 NULL, NULL, ?, 100, 40, 0, 1, 1, ?)`)
      .run(JSON.stringify({ emojis: ['😀', '😂', '🔥', '👏', '😮', '🤝'] }), 1798457700000);
  }
  db.prepare("UPDATE items SET preview_config = ? WHERE code = 'papaha'").run(JSON.stringify({ emoji: '🎩' }));
  db.prepare("UPDATE items SET preview_config = ? WHERE code = 'han_title'").run(JSON.stringify({ text: 'Хан гор', color: '#facc15' }));
  db.prepare("UPDATE items SET preview_config = ? WHERE code = 'ukh_title'").run(JSON.stringify({ text: 'Уница', color: '#22d3ee' }));
  db.close();

  await api('/api/admin/login', { method: 'POST', body: JSON.stringify({ nickname: 'admin', pin: '4321' }) });
  const adminCk = cookieHeader();

  const players: Array<{ nick: string; cookie: string; id: number }> = [];
  for (let i = 1; i <= 4; i++) {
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

  // Экипировка из магазина (то, что уже есть): эмоции/титулы/аватар
  const db2 = new Database(dbPath);
  const give = (nick: string, code: string, slot: string) => {
    const u = db2.prepare('SELECT id FROM users WHERE nickname = ?').get(nick) as any;
    const item = db2.prepare('SELECT id FROM items WHERE code = ?').get(code) as any;
    if (!u || !item) { console.log(`SKIP ${code} → ${nick}`); return; }
    db2.prepare('INSERT OR IGNORE INTO user_inventory (user_id, item_id, quantity, source, granted_at) VALUES (?, ?, 1, ?, 1798457700000)').run(u.id, item.id, 'seed');
    db2.prepare('INSERT INTO user_equipped (user_id, slot, item_id, equipped_at) VALUES (?, ?, ?, 1798457700000) ON CONFLICT(user_id,slot) DO UPDATE SET item_id=excluded.item_id').run(u.id, slot, item.id);
    console.log(`${code} (${slot}) → ${nick}`);
  };
  give('БТ1', 'emote_classic', 'emote_set');
  give('БТ1', 'han_title', 'title');
  give('БТ2', 'papaha', 'avatar');
  give('БТ2', 'ukh_title', 'title');
  db2.close();

  setCookie(adminCk);
  const created = await api('/api/admin/rooms', {
    method: 'POST',
    body: JSON.stringify({
      gameModuleId: 'mountain_aul',
      settings: {
        mafiaCount: 1, doctorCount: 0, commissarCount: 0, mistressCount: 0, tamadaCount: 0,
        stageSeconds: 15, revealSeconds: 6, morningSeconds: 6,
        speechesEnabled: true, speechSeconds: 10, daySeconds: 30, votingSeconds: 25, voteResultSeconds: 8,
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
  await api(`/api/admin/rooms/${room.id}/start`, { method: 'POST' });
  console.log('start: ok');

  const socks: any[] = [];
  const privs: Record<number, any> = {};
  for (const p of players) {
    const s = await wsConnect(p.cookie, (sock) => {
      sock.on('game:private', (gp: any) => { privs[p.id] = gp; });
    });
    socks.push(s);
  }
  await sleep(1200);
  const S = (id: number) => socks[players.findIndex(p => p.id === id)];
  for (const p of players) await emit(S(p.id), 'game:action', { action: 'acknowledge' }).catch(() => {});
  await sleep(800);

  const mafia = players.find(p => privs[p.id]?.myRole === 'mafia');
  console.log('mafia:', mafia?.nick, mafia?.id);
  if (mafia) {
    const victim = players.find(p => p.id !== mafia.id)!;
    await emit(S(mafia.id), 'game:action', { action: 'night_action', data: { targetId: victim.id } }).catch(e => console.log('night warn:', e.message));
  }
  // Ночь идёт по таймеру 15с — держим паузу, ТВ показывает карточку хода и дождь
  await sleep(14000);

  // Ждём речей/дня/голосования
  for (let i = 0; i < 120; i++) {
    await sleep(1000);
    const phases = Object.values(privs).map((p: any) => p?.phase);
    if (phases.includes('voting')) break;
  }
  console.log('voting phase');
  if (mafia) {
    for (const p of players) {
      const target = p.id === mafia.id ? players.find(x => x.id !== mafia.id)!.id : mafia.id;
      await emit(S(p.id), 'game:action', { action: 'vote', data: { targetId: target } }).catch(e => console.log('vote warn', e.message));
    }
  }
  // Ждём финал
  for (let i = 0; i < 30; i++) {
    await sleep(1000);
    if (Object.values(privs).some((p: any) => p?.phase === 'finished' || p?.winner)) break;
  }
  console.log('final screen — держим 180с для скриншотов');
  await sleep(180000);
  console.log('done');
  process.exit(0);
}
main().catch(e => { console.error('FAIL', e); process.exit(1); });
