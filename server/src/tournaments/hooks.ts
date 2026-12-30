import { db } from '../db/db.ts';
import { recordTableResult, type TableOutcome } from './manager.ts';
import type { MatchResult } from '../../../shared/src/index.ts';

export function handleRoomFinished(roomId: number, results: MatchResult[]): void {
  const tbl = db.prepare("SELECT * FROM tournament_tables WHERE room_id = ? AND status = 'playing'")
    .get(roomId) as any;
  if (!tbl) return;

  let outcome: TableOutcome;
  try {
    outcome = recordTableResult(tbl, results);
  } catch (e) {
    console.error('[tournament-hook]', e);
    return;
  }
  if (outcome.action === 'none') return;

  // Продолжение (переигровка на том же столе или следующий тур) откладываем на микрозадачу:
  // finishMatch пометит комнату завершённой только ПОСЛЕ этого хука, а пересадка игроков
  // требует, чтобы старая комната перестала быть активной (иначе joinRoom ответит
  // «Вы уже в другой активной комнате»). Микрозадача выполняется после текущего синхронного кода.
  import('./manager.ts')
    .then(m => m.continueAfterTable(outcome))
    .catch(e => console.error('[tournament] continuation failed', e));
}
