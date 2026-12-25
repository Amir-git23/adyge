import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { config } from '../config.ts';
import { gameModules } from '../rooms/manager.ts';
import { db, now } from '../db/db.ts';
import type { GameModule } from '../../../shared/src/index.ts';

export async function loadGameModules() {
  if (!fs.existsSync(config.gamesDir)) {
    console.warn(`[games] Директория модулей не найдена: ${config.gamesDir}`);
    return;
  }
  const entries = fs.readdirSync(config.gamesDir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    // '_'-префикс — служебные папки (шаблоны вроде _template), не игровые модули
    if (entry.name.startsWith('.') || entry.name.startsWith('_')) continue;

    const indexPath = path.join(config.gamesDir, entry.name, 'index.ts');
    const indexPathJs = path.join(config.gamesDir, entry.name, 'index.js');
    const target = fs.existsSync(indexPath) ? indexPath : fs.existsSync(indexPathJs) ? indexPathJs : null;
    if (!target) continue;

    try {
      const mod = await import(pathToFileURL(target).href);
      const game: GameModule = mod.default || mod.game || mod;
      if (!game || !game.id || typeof game.createState !== 'function') {
        console.warn(`[games] ${entry.name}: не является GameModule, пропуск`);
        continue;
      }
      gameModules.set(game.id, game);
      const ts = now();
      db.prepare(`
        INSERT INTO game_modules (id, name, version, enabled, min_players, max_players, updated_at)
        VALUES (?, ?, ?, 1, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET name = excluded.name, version = excluded.version,
          min_players = excluded.min_players, max_players = excluded.max_players, updated_at = excluded.updated_at
      `).run(game.id, game.name, game.version, game.minPlayers, game.maxPlayers, ts);
      console.log(`[games] Загружен модуль: ${game.id} (${game.name} v${game.version})`);
    } catch (e: any) {
      console.error(`[games] Ошибка загрузки ${entry.name}:`, e?.message || e);
    }
  }
}