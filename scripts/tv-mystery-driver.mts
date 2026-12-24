// Драйвер визуального теста ТВ:
//  - партия 8 игроков, длинное утро с «тёмным субтитром» (45с, раскрытие через 22с)
//  - автоматические ночные действия (чужаки убивают, лекарь лечит другого)
//  - в первый день один игрок делает публичный ПРОГНОЗ роли
//  - затем голосование (для дождя эмодзи на ТВ)
// Запуск: npx tsx scripts/tv-mystery-driver.mts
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
  await api('admin', '/api/admin/login', { method: 'POST', body: JSON.stringify({ nickname: 'tvtest_admin', pin: '1234' }) });

  const names = ['Аслан', 'Мадина', 'Тимур', 'Динара', 'Нарт', 'Бэзэр', 'Амир', 'Лэйна'];
  for (const n of names) {
    try { await api(n, '/api/auth/register', { method: 'POST', body: JSON.stringify({ nickname: n, pin: '1234', deviceId: 'dev-' + n }) }); } catch {}
    await api(n, '/api/auth/login', { method: 'POST', body: JSON.stringify({ nickname: n, pin: '1234', deviceId: 'dev-' + n }) });
  }

  const active = await api('admin', '/api/tv/active').catch(() => null);
  let roomId: number; let code: string;
  const act = (active as any)?.room;
  if (act && act.status === 'lobby') { roomId = act.id; code = act.joinCode; }
  else {
    const created = await api('admin', '/api/admin/rooms', { method: 'POST', body: JSON.stringify({ gameModuleId: 'mountain_aul', settings: {} }) });
    roomId = created.room.id; code = created.room.joinCode;
    await api('admin', `/api/admin/rooms/${roomId}/active`, { method: 'POST' });
  }

  for (const n of names) await api(n, '/api/rooms/leave', { method: 'POST', body: '{}' }).catch(() => {});
  await sleep(300);
  for (const n of names) await api(n, '/api/rooms/join', { method: 'POST', body: JSON.stringify({ code }) }).catch(() => {});
  for (const n of names) await api(n, '/api/rooms/ready', { method: 'POST', body: JSON.stringify({ ready: true }) }).catch(() => {});

  await api('admin', `/api/admin/rooms/${roomId}/settings`, {
    method: 'PATCH',
    body: JSON.stringify({ settings: {
      mafiaCount: 2, doctorCount: 0, commissarCount: 0, mistressCount: 0, tamadaCount: 0,
      revealSeconds: 3, stageSeconds: 3, morningSeconds: 4, morningRevealSeconds: 1,
      daySeconds: 8, votingSeconds: 8, voteResultSeconds: 5, speechesEnabled: false, voiceEnabled: false,
    } }),
  });

  await api('admin', `/api/admin/rooms/${roomId}/start`, { method: 'POST' });
  console.log('MATCH STARTED room', roomId, 'code', code);

  // Сокеты игроков
  const sockets: any[] = [];
  const myId = new Map<any, number>();
  const lastPriv = new Map<any, any>();
  let predictionPlaced = false;
  const voteLock: Record<number, boolean> = {};
  const mafiaIdsGlobal = new Set<number>();

  for (const n of names) {
    const ck = jars.get(n);
    const s: any = io(BASE, { withCredentials: true, transports: ['polling', 'websocket'], extraHeaders: { Cookie: ck } });
    s.nick = n;
    sockets.push(s);
    s.on('game:private', (p: any) => {
      lastPriv.set(s, p);
      const idx = names.indexOf(s.nick);
      if (p.allPlayers && p.allPlayers[idx]) myId.set(s, p.allPlayers[idx].userId);
      const uid = myId.get(s);
      if (p.myRole === 'mafia' && uid) mafiaIdsGlobal.add(uid);

      // Ночные действия
      if (p.phase === 'night' && p.isAlive) {
        const canAct = ['mafia', 'doctor', 'commissar', 'mistress'].includes(p.myRole) && p.stageRole === p.myRole;
        if (canAct) {
          // все чужаки процесса уже известны (их private views пришли)
          const mafiaIds = new Set<number>();
          for (const s2 of sockets) {
            const lp = lastPriv.get(s2);
            const id2 = myId.get(s2);
            if (lp?.myRole === 'mafia' && id2) mafiaIds.add(id2);
          }
          const alive = (p.alivePlayers || []).filter((x: any) => !mafiaIds.has(x.userId));
          if (!alive.length) return;
          const consensus = alive[0].userId; // общая цель всех чужаков
          const cur = p.nightAction?.targetId ?? null;
          if (p.myRole === 'mafia' ? cur !== consensus : cur === null) {
            const targetId = p.myRole === 'mafia' ? consensus
              : (alive.find((x: any) => x.userId !== uid) || alive[0]).userId;
            s.emit('game:action', { action: 'night_action', data: { targetId } }, (r: any) => {
              console.log(n, p.myRole, '->', targetId, r?.ok ? 'ok' : 'err ' + (r?.error?.message || '?'));
            });
          }
        }
        return;
      }

      // Голосование: все живые голосуют против чужака (драйвер знает их)
      if (p.phase === 'voting' && p.isAlive && p.myVote === null && !(myId.get(s) in voteLock)) {
        const uid = myId.get(s);
        const mafiaAlive = [...mafiaIdsGlobal].filter(id => (p.alivePlayers || []).some((x: any) => x.userId === id));
        const t = mafiaAlive.length ? mafiaAlive[0] : (p.alivePlayers || []).find((x: any) => x.userId !== uid)?.userId;
        if (t) {
          voteLock[myId.get(s)] = true;
          s.emit('game:action', { action: 'vote', data: { targetId: t } }, (r: any) => {
            console.log(n, 'vote ->', t, r?.ok ? 'ok' : 'err ' + (r?.error?.message || '?'));
          });
        }
        return;
      }

      // Прогноз роли: мирный игрок предсказывает известного чужака (гарантированно верный)
      if (!predictionPlaced && s === sockets[1] && (p.phase === 'day' || p.phase === 'voting') && p.isAlive && p.dayNumber >= 1) {
        const mafiaAlive = [...mafiaIdsGlobal].filter(id => (p.alivePlayers || []).some((x: any) => x.userId === id));
        const t = mafiaAlive.length ? mafiaAlive[0] : (p.alivePlayers || []).find((x: any) => x.userId !== uid)?.userId;
        if (t) {
          predictionPlaced = true;
          s.emit('prediction:place', { targetUserId: t, guessedRole: 'mafia' }, (r: any) => {
            console.log('PREDICTION', s.nick, '->', t, ': mafia', r?.ok ? 'ok x' + (r.prediction?.multiplier ?? '?') : 'err ' + (r?.error?.message || '?'));
          });
        }
      }
    });
    await sleep(100);
  }

  sockets[0].on('match:rewards', (d: any) => {
    console.log('MATCH_REWARDS:');
    for (const r of (d.breakdown || []).slice(0, 8)) {
      console.log('  ', r.nickname, '=', r.total, '|', r.items.map((i: any) => `${i.label}:${i.amount}`).join(', '));
    }
  });
  sockets[0].on('match:awards', (d: any) => {
    console.log('MATCH_AWARDS:', (d.awards || []).map((a: any) => `${a.title}=${a.nickname}(+${a.prize})`).join('; '));
  });
  sockets[0].on('prediction:settled', (d: any) => {
    console.log('PREDICTION_SETTLED:', (d.predictions || []).map((p: any) => `${p.nickname}:${p.correct ? '+' + p.payout : 'мимо'}`).join(', '));
  });
  sockets[0].on('bet:settled', (d: any) => {
    console.log('BET_SETTLED:', (d.bets || []).map((b: any) => `${b.nickname}:${b.won ? '+' + b.prize : 'проигрыш'}`).join(', '));
  });

  // Лог фаз из public-вью (по сокету первого игрока)
  sockets[0].on('game:public', (g: any) => {
    const key = `${g.phase}|${g.dayNumber}`;
    if (key !== (globalThis as any).__lastPhase) {
      (globalThis as any).__lastPhase = key;
      if (g.phase === 'finished') {
        console.log('FINISHED! winner:', g.winner);
        console.log('HOLDING 25s for screenshots...');
      }
      console.log('PHASE:', g.phase, 'day', g.dayNumber, '| morningReveal:', g.morningReveal ? `скрыто до ${new Date(g.morningReveal.revealAt).toISOString()}` : '—', '| alive:', g.aliveCount);
    }
  });

  console.log('Фазы идут — снимайте ТВ. Скрипт держит соединение 150с.');
  await sleep(420000);
  console.log('done');
  process.exit(0);
}

main().catch(e => { console.error(e); process.exit(1); });
