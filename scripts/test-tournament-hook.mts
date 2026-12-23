/* Тест: хук завершения турнирного матча — выбывание, чемпион, хроника */
process.env.DB_PATH = '/home/z/my-project/adyge/data/adyge.db';

async function main() {
  const { handleRoomFinished } = await import('../server/src/tournaments/hooks.ts');
  const { getTournamentDetails } = await import('../server/src/tournaments/manager.ts');
  const { db } = await import('../server/src/db/db.ts');

  const details = getTournamentDetails(Number(process.env.TID || 2));
  const table = details!.rounds[0].tables[0];
  const players = table.players.map((p: any) => p.userId);

  // Имитируем завершение матча: первый — победитель (place 1), остальные проигравшие
  const results = players.map((userId: number, i: number) => ({
    userId,
    place: i === 0 ? 1 : 2 + i,
    score: i === 0 ? 12 : 3,
  }));

  handleRoomFinished(table.roomId, results);

  const after = getTournamentDetails(Number(process.env.TID || 2));
  console.log('status:', after!.status);
  console.log('rounds:', after!.rounds.map((r: any) => `${r.roundNumber}:${r.status}`));
  const champ = after!.participants.filter((p: any) => p.outPlace === 1);
  console.log('champions:', champ.map((c: any) => `${c.nickname} (uid ${c.userId})`));
  console.log('eliminated:', after!.participants.filter((p: any) => p.eliminated).map((p: any) => p.nickname));
  console.log('chronicle events:', db.prepare("SELECT type, title FROM chronicle_events ORDER BY id DESC LIMIT 4").all());
  process.exit(0);
}
main().catch(e => { console.error(e); process.exit(1); });
