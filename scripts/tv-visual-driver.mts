// Визуальный прогон для скриншотов ТВ (запрос 21): лобби → ночь → речи → обсуждение →
// голосование → ПОБЕДА АЛЬМАСТОВ (страшный финальный дождь). Держит финал 150с.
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
  const db = new Database(dbPath);
  db.pragma('foreign_keys = OFF');
  db.prepare("UPDATE rooms SET status='closed', is_active=0 WHERE status IN ('lobby','playing','finished')").run();
  // Экипировка из магазина (то, что УЖЕ есть): эмоции, титулы, аватар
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
  const give = (nick: string, code: string, slot: string) => {
    const u = db.prepare('SELECT id FROM users WHERE nickname = ?').get(nick) as any;
    const item = db.prepare('SELECT id FROM items WHERE code = ?').get(code) as any;
    if (!u || !item) { console.log(`SKIP ${code} → ${nick}`); return; }
    db.prepare('INSERT OR IGNORE INTO user_inventory (user_id, item_id, quantity, source, granted_at) VALUES (?, ?, 1, ?, 1798457700000)').run(u.id, item.id, 'seed');
    db.prepare('INSERT INTO user_equipped (user_id, slot, item_id, equipped_at) VALUES (?, ?, ?, 1798457700000) ON CONFLICT(user_id,slot) DO UPDATE SET item_id=excluded.item_id').run(u.id, slot, item.id);
    console.log(`${code} (${slot}) → ${nick}`);
  };
  give('БТ1', 'emote_classic', 'emote_set');
  give('БТ1', 'han_title', 'title');
  give('БТ2', 'papaha', 'avatar');
  give('БТ2', 'ukh_title', 'title');
  db.pragma('foreign_keys = ON');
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

  setCookie(adminCk);
  const created = await api('/api/admin/rooms', {
    method: 'POST',
    body: JSON.stringify({
      gameModuleId: 'mountain_aul',
      settings: {
        mafiaCount: 1, doctorCount: 0, commissarCount: 0, mistressCount: 0, tamadaCount: 0,
        stageSeconds: 15, revealSeconds: 6, morningSeconds: 6,
        speechesEnabled: true, speechSeconds: 8, daySeconds: 30, votingSeconds: 25, voteResultSeconds: 8,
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
  // ЛОББИ: держим 35с — скриншоты табло + скрытая панель
  console.log('HOLD lobby 35s');
  await sleep(35000);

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
  await sleep(1500);
  const S = (id: number) => socks[players.findIndex(p => p.id === id)];
  for (const p of players) await emit(S(p.id), 'game:action', { action: 'acknowledge' }).catch(() => {});
  await sleep(900);

  const mafia = players.find(p => privs[p.id]?.myRole === 'mafia');
  const towns = players.filter(p => privs[p.id]?.myRole !== 'mafia');
  console.log('mafia:', mafia?.nick, '| towns:', towns.map(t => t.nick).join(','));

  // Ночь 1: альмаст медлит (скриншот ночной панели и дождя) — действие НЕ делаем
  await sleep(16000);

  // Ждём фазы речи → обсуждение → голосование
  for (let i = 0; i < 150; i++) {
    await sleep(1000);
    const phases = Object.values(privs).map((p: any) => p?.phase);
    if (phases.includes('voting')) break;
  }
  console.log('voting day 1');
  // Голосуем изгонять МИРНОГО игрока (не альмаста) → после ночи 2 альмасты побеждают
  const voteOut = towns[0];
  const killNext = towns[1] || towns[0];
  for (const p of players.filter(x => x.id !== voteOut.id)) {
    await emit(S(p.id), 'game:action', { action: 'vote', data: { targetId: voteOut.id } }).catch(e => console.log('vote warn', e.message));
  }
  await emit(S(voteOut.id), 'game:action', { action: 'vote', data: { targetId: killNext.id } }).catch(() => {});
  // Итог голосования → ночь 2
  for (let i = 0; i < 40; i++) {
    await sleep(1000);
    const ph = mafia ? privs[mafia.id]?.phase : Object.values(privs)[0]?.phase;
    if (ph === 'night') break;
  }
  console.log('night 2 — альмаст добивает');
  if (mafia) {
    for (let i = 0; i < 10; i++) {
      const st = privs[mafia.id]?.nightStage;
      if (st) break;
      await sleep(800);
    }
    await emit(S(mafia.id), 'game:action', { action: 'night_action', data: { targetId: killNext.id } }).catch(e => console.log('night2 warn:', e.message));
  }
  // Ждём финал (победа альмастов)
  for (let i = 0; i < 60; i++) {
    await sleep(1000);
    if (Object.values(privs).some((p: any) => p?.phase === 'finished')) break;
  }
  const winner = Object.values(privs)[0]?.winner;
  console.log('finished, winner =', JSON.stringify(winner), '— держим 150с');
  await sleep(150000);
  console.log('done');
  process.exit(0);
}
main().catch(e => { console.error('FAIL', e); process.exit(1); });
