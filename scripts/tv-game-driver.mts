// Драйвер живого теста ТВ: собирает 6 игроков в комнате 2 мафии, стартует матч,
// проходит фазы, чтобы на ТВ можно было снять таймер и панель совместного решения.
// Запуск: npx tsx scripts/tv-game-driver.mts
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { io } = require('../clients/tv/node_modules/socket.io-client') as typeof import('socket.io-client');

const BASE = 'http://127.0.0.1:3000';
const jars = new Map<string, string>();

async function api(name: string, path: string, opts: any = {}) {
  const headers: any = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
  const ck = jars.get(name);
  if (ck) headers.Cookie = ck;
  const res = await fetch(BASE + path, { ...opts, headers });
  const sc = res.headers.get('set-cookie');
  if (sc) jars.set(name, sc.split(';')[0]);
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  if (!res.ok) throw new Error(`${path}: ${res.status} ${text.slice(0, 150)}`);
  return data;
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

async function main() {
  // админ
  await api('admin', '/api/admin/login', { method: 'POST', body: JSON.stringify({ nickname: 'tvtest_admin', pin: '1234' }) });

  // игроки 1..6 (логинимся по нику)
  const names = ['Аслан', 'Мадина', 'Тимур', 'Динара', 'Нарт', 'Бэзэр'];
  for (const n of names) {
    try { await api(n, '/api/auth/register', { method: 'POST', body: JSON.stringify({ nickname: n, pin: '1234', deviceId: 'dev-' + n }) }); } catch {}
    await api(n, '/api/auth/login', { method: 'POST', body: JSON.stringify({ nickname: n, pin: '1234', deviceId: 'dev-' + n }) });
  }

  // активная комната
  const active = await api('admin', '/api/tv/active').catch(() => null);
  let roomId: number;
  let code: string;
  const act = (active as any)?.room;
  if (act && act.status === 'lobby') { roomId = act.id; code = act.joinCode; }
  else {
    const created = await api('admin', '/api/admin/rooms', { method: 'POST', body: JSON.stringify({ gameModuleId: 'mountain_aul', settings: {} }) });
    roomId = created.room.id; code = created.room.joinCode;
    await api('admin', `/api/admin/rooms/${roomId}/active`, { method: 'POST' });
  }

  // все выходят из старых комнат и входят в новую
  for (const n of names) {
    await api(n, '/api/rooms/leave', { method: 'POST', body: '{}' }).catch(() => {});
  }
  await sleep(300);
  for (const n of names) {
    await api(n, '/api/rooms/join', { method: 'POST', body: JSON.stringify({ code }) }).catch(e => console.log('join', n, e.message.slice(0, 60)));
  }
  // готовность всех
  for (const n of names) {
    await api(n, '/api/rooms/ready', { method: 'POST', body: JSON.stringify({ ready: true }) }).catch(() => {});
  }

  // настройки: 2 мафии, короткие таймеры
  await api('admin', `/api/admin/rooms/${roomId}/settings`, {
    method: 'PATCH',
    body: JSON.stringify({ settings: { mafiaCount: 2, doctorCount: 1, commissarCount: 1, mistressCount: 0, tamadaCount: 0, revealSeconds: 90, stageSeconds: 60, morningSeconds: 12, daySeconds: 60, votingSeconds: 45, voteResultSeconds: 10, speechesEnabled: false, voiceEnabled: false } }),
  }).catch(e => console.log('settings:', e.message));

  // старт
  await api('admin', `/api/admin/rooms/${roomId}/start`, { method: 'POST' });
  console.log('match started, room', roomId, 'code', code);
  console.log('REVEAL phase — снимайте ТВ');

  // сокеты игроков (обработчики ночи вешаем СРАЗУ — до ознакомления)
  const myIdBySocket = new Map<any, number>();
  const lastPriv = new Map<any, any>();
  let roundSwitch = 1;
  setTimeout(() => { roundSwitch = 2; console.log('>>> раунд 2: согласование'); }, 20000);
  const sockets: any[] = [];
  for (const n of names) {
    const ck = jars.get(n);
    const s: any = io(BASE, { withCredentials: true, transports: ['polling', 'websocket'], extraHeaders: { Cookie: ck } });
    s.nick = n;
    sockets.push(s);
    s.on('game:private', (p: any) => {
      lastPriv.set(s, p);
      const idx = names.indexOf(s.nick);
      if (p.allPlayers && p.allPlayers[idx]) myIdBySocket.set(s, p.allPlayers[idx].userId);
      const myId = myIdBySocket.get(s);
      if (p.phase !== 'night' || !p.isAlive) return;
      const canAct = (p.myRole === 'mafia' && p.stageRole === 'mafia')
        || (p.myRole === 'doctor' && p.stageRole === 'doctor')
        || (p.myRole === 'commissar' && p.stageRole === 'commissar');
      if (!canAct) return;
      const alive = (p.alivePlayers || []).filter((x: any) => x.userId !== myId);
      if (!alive.length) return;
      let targetId: number | null = null;
      if (p.myRole === 'mafia') {
        if (p.nightAction?.targetId === null) {
          // первый выбор: по индексу сокета — разные цели
          targetId = alive[idx % alive.length].userId;
        } else if (p.nightAction?.canChange && roundSwitch === 2) {
          // согласование: все выбирают первую живую цель
          targetId = alive[0].userId;
          if (p.nightAction.targetId === targetId) return; // уже согласован
        } else return;
      } else {
        if (p.nightAction?.targetId !== null) return;
        targetId = alive[0].userId;
      }
      s.emit('game:action', { action: 'night_action', data: { targetId } }, (r: any) => {
        console.log(s.nick, p.myRole, '→', targetId, r?.ok ? 'ok' : 'err: ' + (r?.error?.message || '?'));
      });
    });
    await sleep(120);
  }
  await sleep(800);

  // Раунд 2: раз в 3 секунды чужаки повторно отправляют согласованную цель,
  // пока не наступит единогласие (сервер broadcast’ит каждое действие — напарник узнаёт)
  setInterval(() => {
    if (roundSwitch !== 2) return;
    for (const s of sockets) {
      const last = lastPriv.get(s);
      if (!last || last.phase !== 'night' || last.myRole !== 'mafia' || last.stageRole !== 'mafia') continue;
      const myId = myIdBySocket.get(s);
      const alive = (last.alivePlayers || []).filter((x: any) => x.userId !== myId);
      if (!alive.length) continue;
      s.emit('game:action', { action: 'night_action', data: { targetId: alive[0].userId } }, () => {});
    }
  }, 3000);

  // дождаться раздачи: каждый ознакамливается
  await sleep(1500);
  for (const s of sockets) {
    s.emit('game:action', { action: 'acknowledge', data: {} }, (r: any) => console.log(s.nick, "ack", JSON.stringify(r)));
  }
  await sleep(1200);

  // НОЧЬ: выбор выполняется в обработчиках game:private выше.

  console.log('DONE — игра идёт, ТВ показывает фазы');
  // держим процесс живым, чтобы сокеты не рвались
  setInterval(() => {}, 1 << 30);
}

main().catch(e => { console.error('FATAL', e); process.exit(1); });
