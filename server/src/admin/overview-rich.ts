import { db, now } from '../db/db.ts';
import fs from 'node:fs';
import path from 'node:path';
import { env } from '../env.ts';
import { config } from '../config.ts';

function last7Days() {
  const out: Array<{ key: string; label: string; start: number; end: number }> = [];
  const nowDate = new Date();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() - i);
    const start = d.getTime();
    const end = start + 24 * 3600 * 1000;
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const label = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'][d.getDay()];
    out.push({ key, label, start, end });
  }
  return out;
}

export function buildAdminOverview() {
  const onlineCount = (db.prepare(
    "SELECT COUNT(DISTINCT user_id) as c FROM user_sessions WHERE revoked_at IS NULL",
  ).get() as any).c;
  const usersTotal = (db.prepare("SELECT COUNT(*) as c FROM users WHERE status = 'active'").get() as any).c;
  const usersBlocked = (db.prepare("SELECT COUNT(*) as c FROM users WHERE status = 'blocked'").get() as any).c;
  const usersArchived = (db.prepare("SELECT COUNT(*) as c FROM users WHERE status = 'archived'").get() as any).c;

  const roomsActive = (db.prepare("SELECT COUNT(*) as c FROM rooms WHERE status IN ('lobby','playing')").get() as any).c;
  const roomsPlaying = (db.prepare("SELECT COUNT(*) as c FROM rooms WHERE status = 'playing'").get() as any).c;
  const roomsTotal = (db.prepare("SELECT COUNT(*) as c FROM rooms").get() as any).c;

  const currencyInCirculation = (db.prepare("SELECT COALESCE(SUM(balance),0) as s FROM wallets").get() as any).s;
  const txCount = (db.prepare("SELECT COUNT(*) as c FROM transactions").get() as any).c;
  const txVolume = (db.prepare("SELECT COALESCE(SUM(ABS(amount)),0) as s FROM transactions").get() as any).s;

  const caseOpeningsTotal = (db.prepare("SELECT COUNT(*) as c FROM case_openings WHERE revoked_at IS NULL").get() as any).c;
  const salesTotal = (db.prepare("SELECT COUNT(*) as c FROM sales WHERE revoked_at IS NULL").get() as any).c;

  const recentAudit = db.prepare(`
    SELECT al.*, u.nickname as admin_nick FROM admin_audit_log al
    JOIN users u ON u.id = al.admin_id
    ORDER BY al.created_at DESC LIMIT 12
  `).all();

  const days = last7Days();
  const fromTs = days[0].start;

  const matchRows = db.prepare(
    'SELECT started_at FROM matches WHERE started_at >= ?',
  ).all(fromTs) as Array<{ started_at: number }>;
  const txRows = db.prepare(
    'SELECT amount, created_at FROM transactions WHERE created_at >= ?',
  ).all(fromTs) as Array<{ amount: number; created_at: number }>;
  const caseRows = db.prepare(
    'SELECT created_at FROM case_openings WHERE created_at >= ? AND revoked_at IS NULL',
  ).all(fromTs) as Array<{ created_at: number }>;

  const activity7d = days.map(d => ({
    day: d.key,
    label: d.label,
    matches: matchRows.filter(x => x.started_at >= d.start && x.started_at < d.end).length,
    transactions: txRows.filter(x => x.created_at >= d.start && x.created_at < d.end).length,
    caseOpens: caseRows.filter(x => x.created_at >= d.start && x.created_at < d.end).length,
    volume: txRows
      .filter(x => x.created_at >= d.start && x.created_at < d.end)
      .reduce((s, x) => s + Math.abs(x.amount), 0),
  }));

  const rarities = db.prepare(`
    SELECT r.id, r.name, r.color, r.sort_order, COUNT(co.id) as count
    FROM rarities r
    LEFT JOIN case_openings co ON co.rarity_id = r.id AND co.revoked_at IS NULL
    WHERE r.active = 1
    GROUP BY r.id
    ORDER BY r.sort_order ASC
  `).all() as any[];

  const games = db.prepare(`
    SELECT game_module_id, COUNT(*) as matches
    FROM matches GROUP BY game_module_id ORDER BY matches DESC LIMIT 6
  `).all() as any[];

  const topUsers = db.prepare(`
    SELECT u.id, u.nickname, w.balance
    FROM wallets w JOIN users u ON u.id = w.user_id
    ORDER BY w.balance DESC LIMIT 5
  `).all() as any[];

  const recentMatches = db.prepare(`
    SELECT m.id, m.game_module_id, m.started_at, m.finished_at, r.join_code
    FROM matches m LEFT JOIN rooms r ON r.id = m.room_id
    ORDER BY m.started_at DESC LIMIT 5
  `).all() as any[];

  let dbSizeMb = 0;
  try { dbSizeMb = fs.statSync(config.dbPath).size / (1024 * 1024); } catch {}

  let backupsCount = 0;
  try {
    backupsCount = fs.readdirSync(env.backupsDir).filter(f => f.endsWith('.db')).length;
  } catch {}

  const memoryMb = process.memoryUsage().rss / (1024 * 1024);
  const uptimeSec = Math.floor(process.uptime());

  const ruleCount = (db.prepare('SELECT COUNT(*) as c FROM economy_rules WHERE active = 1').get() as any).c;
  const activeItems = (db.prepare('SELECT COUNT(*) as c FROM items WHERE active = 1 AND archived_at IS NULL').get() as any).c;
  const activeCases = (db.prepare('SELECT COUNT(*) as c FROM cases WHERE active = 1 AND archived_at IS NULL').get() as any).c;

  return {
    onlineCount, usersTotal, usersBlocked, usersArchived,
    roomsActive, roomsPlaying, roomsTotal,
    currencyInCirculation, txCount, txVolume,
    caseOpeningsTotal, salesTotal,
    recentAudit,
    activity7d,
    rarities: rarities.map(r => ({
      id: r.id, name: r.name, color: r.color, sortOrder: r.sort_order, count: r.count,
    })),
    games: games.map(g => ({ gameModuleId: g.game_module_id, matches: g.matches })),
    topUsers: topUsers.map(u => ({ id: u.id, nickname: u.nickname, balance: u.balance })),
    recentMatches: recentMatches.map(m => ({
      id: m.id, gameModuleId: m.game_module_id, startedAt: m.started_at,
      finishedAt: m.finished_at, joinCode: m.join_code,
    })),
    system: {
      dbSizeMb: Number(dbSizeMb.toFixed(2)),
      backupsCount,
      memoryMb: Number(memoryMb.toFixed(1)),
      uptimeSec,
      nodeVersion: process.version,
      ruleCount, activeItems, activeCases,
    },
  };
}