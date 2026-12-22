import fs from 'node:fs';
import path from 'node:path';
import { db } from '../db/db.ts';

const backupsDir = path.resolve(process.cwd(), '../backups');

export async function createBackup(tag: string): Promise<string> {
  fs.mkdirSync(backupsDir, { recursive: true });
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const safeTag = tag.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40);
  const dest = path.join(backupsDir, `adyge-${ts}-${safeTag}.db`);
  await (db as any).backup(dest);
  return dest;
}