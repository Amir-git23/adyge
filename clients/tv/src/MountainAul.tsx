import { useEffect, useRef, useState } from 'react';
import { speak } from './speech';

export function MountainAulGameScreen({ room, game }: { room: any; game: any }) {
  const [now, setNow] = useState(Date.now());
  const [tick, setTick] = useState(0); // для ротации имён отставших
  const spokenRef = useRef<string>('');

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 400);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const t = setInterval(() => setTick(v => v + 1), 2000);
    return () => clearInterval(t);
  }, []);

  const secondsLeft = game ? Math.max(0, Math.ceil((game.phaseEndsAt - now) / 1000)) : 0;

  // ===== Озвучка =====
  // 1. Фразы ведущего (фазы, стадии ночи) — по смене фразы
  useEffect(() => {
    if (!game?.settings?.voiceEnabled) return;
    if (!game?.phrase) return;
    if (spokenRef.current === game.phrase) return;
    spokenRef.current = game.phrase;
    speak(game.phrase, { rate: 0.86, pitch: 0.75, interrupt: true });
  }, [game?.phrase, game?.settings?.voiceEnabled]);

  // 2. Отсчёт в последние 10 секунд: «Мафия, сделайте свой выбор — 10…1»
  const countdownKey =
    game?.phase === 'night' && game?.nightStage && game.nightStage.pending.length > 0 && secondsLeft <= 10 && secondsLeft > 0
      ? `night|${game.dayNumber}|${game.nightStage.role}|${game.nightStage.stageNumber}|${secondsLeft}`
      : game?.phase === 'voting' && game?.pendingVoters?.length > 0 && secondsLeft <= 10 && secondsLeft > 0
        ? `vote|${game.dayNumber}|${secondsLeft}`
        : null;
  useEffect(() => {
    if (!countdownKey) return;
    if (!game?.settings?.voiceEnabled) return;
    if (spokenRef.current === countdownKey) return;
    spokenRef.current = countdownKey;
    if (game.phase === 'night') {
      const st = game.nightStage;
      const who = st.pending.length === 1 ? st.pending[0].nickname : st.roleName;
      speak(`${who}, сделайте свой выбор — осталось ${secondsLeft}`, { rate: 0.95, pitch: 0.75, interrupt: true });
    } else if (game.phase === 'voting') {
      const names = game.pendingVoters.join(', ');
      speak(`${names}, сделайте свой выбор — осталось ${secondsLeft}`, { rate: 0.95, pitch: 0.75, interrupt: true });
    }
  }, [countdownKey, game?.settings?.voiceEnabled]);

  // Отставшие (для мигания и ротации имён)
  const laggers: string[] =
    game?.phase === 'night' && game?.nightStage
      ? game.nightStage.pending.map((p: any) => p.nickname)
      : game?.phase === 'voting'
        ? game?.pendingVoters || []
        : [];
  const warning = secondsLeft <= 10 && secondsLeft > 0 && laggers.length > 0;
  const waitingNames: string[] = game?.phase === 'reveal' ? (game?.ack?.waiting.map((p: any) => p.nickname) || []) : laggers;
  const rotateName = waitingNames.length ? waitingNames[tick % waitingNames.length] : null;

  if (!game) return <div style={{ padding: 40 }}>Загрузка…</div>;

  const min = Math.floor(secondsLeft / 60);
  const sec = secondsLeft % 60;
  const timeStr = min > 0 ? `${min}:${String(sec).padStart(2, '0')}` : `${sec}с`;

  const phaseMeta: Record<string, { name: string; emoji: string; color: string; bg: string }> = {
    reveal: { name: 'ОЗНАКОМЛЕНИЕ С РОЛЯМИ', emoji: '🎭', color: '#a855f7', bg: 'radial-gradient(circle at 50% 30%, #2e1065, #070912)' },
    night: { name: `НОЧЬ ${game.dayNumber}`, emoji: '🌙', color: '#818cf8', bg: 'radial-gradient(circle at 50% 30%, #1e1b4b, #030712)' },
    morning: { name: `УТРО ${game.dayNumber}`, emoji: '☀️', color: '#fbbf24', bg: 'radial-gradient(circle at 50% 30%, #78350f, #070912)' },
    day: { name: `ДЕНЬ ${game.dayNumber}`, emoji: '💬', color: '#22d3ee', bg: 'radial-gradient(circle at 50% 30%, #0c4a6e, #070912)' },
    voting: { name: 'ГОЛОСОВАНИЕ', emoji: '🗳', color: '#ec4899', bg: 'radial-gradient(circle at 50% 30%, #831843, #070912)' },
    vote_result: { name: 'ИТОГ ГОЛОСОВАНИЯ', emoji: '📊', color: '#f87171', bg: 'radial-gradient(circle at 50% 30%, #7f1d1d, #070912)' },
    finished: { name: 'ИГРА ЗАВЕРШЕНА', emoji: '🏆', color: '#4ade80', bg: 'radial-gradient(circle at 50% 30%, #14532d, #070912)' },
  };

  const pm = phaseMeta[game.phase] || phaseMeta.reveal;

  return (
    <div style={{
      minHeight: '100vh', background: pm.bg, color: '#f1f5f9',
      padding: 40, display: 'flex', flexDirection: 'column', gap: 24,
      fontFamily: 'system-ui, -apple-system, sans-serif',
    }}>
      <style>{`
        @keyframes aul-blink { 0%, 100% { opacity: 1; } 50% { opacity: 0.25; } }
        @keyframes aul-pulse { 0%, 100% { box-shadow: 0 0 0 0 rgba(248,113,113,0.55); } 50% { box-shadow: 0 0 60px 12px rgba(248,113,113,0.55); } }
      `}</style>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
          <div style={{ fontSize: 96, filter: `drop-shadow(0 0 30px ${pm.color})` }}>{pm.emoji}</div>
          <div>
            <div style={{ fontSize: 52, fontWeight: 900, letterSpacing: 4, color: pm.color, textShadow: `0 0 30px ${pm.color}` }}>
              {pm.name}
            </div>
            <div style={{ fontSize: 18, opacity: 0.7, marginTop: 4 }}>Тайна горного аула · комната {room.joinCode}</div>
          </div>
        </div>

        {game.phase !== 'finished' && (
          <div style={{
            padding: '20px 40px', borderRadius: 24, background: 'rgba(0,0,0,0.45)',
            border: `2px solid ${pm.color}55`,
            fontSize: 72, fontWeight: 900, fontVariantNumeric: 'tabular-nums',
            color: secondsLeft <= 10 ? '#f87171' : pm.color,
            textShadow: `0 0 30px ${secondsLeft <= 10 ? '#f87171' : pm.color}`,
            minWidth: 200, textAlign: 'center',
          }}>
            {timeStr}
          </div>
        )}
      </div>

      {/* Стадия ночи: кто ходит */}
      {game.phase === 'night' && game.nightStage && (
        <div style={{
          padding: '22px 40px', borderRadius: 24,
          background: 'rgba(0,0,0,0.55)', border: '2px solid #818cf8aa',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
            <span style={{ fontSize: 60 }}>{game.nightStage.emoji}</span>
            <div>
              <div style={{ fontSize: 40, fontWeight: 900, color: '#a5b4fc' }}>
                Ходит: {game.nightStage.roleName}
              </div>
              <div style={{ fontSize: 18, opacity: 0.7, marginTop: 4 }}>
                Стадия {game.nightStage.stageNumber} из {game.nightStage.totalStages}
                {game.nightStage.pending.length > 0 && ` · ещё не выбрали: ${game.nightStage.pending.length}`}
              </div>
            </div>
          </div>
          {game.nightStage.pending.length > 0 && (
            <div style={{ fontSize: 22, fontWeight: 700, color: '#fbbf24', textAlign: 'right' }}>
              {game.nightStage.pending.map((p: any) => p.nickname).join(', ')} — выбирайте
            </div>
          )}
        </div>
      )}

      {/* Фраза ведущего */}
      <div key={game.phrase} style={{
        padding: '28px 40px', borderRadius: 24,
        background: 'rgba(0,0,0,0.55)', border: `2px solid ${pm.color}88`,
        fontSize: 34, fontWeight: 700, textAlign: 'center', lineHeight: 1.3,
        color: '#fff', minHeight: 130,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        animation: warning ? 'aul-blink 0.8s infinite' : undefined,
      }}>
        {game.phrase}
      </div>

      {/* Экран ознакомления: кто готов, кто нет */}
      {game.phase === 'reveal' && game.ack && (
        <div style={{
          padding: 24, borderRadius: 20,
          background: 'rgba(0,0,0,0.5)',
          border: `2px solid ${game.ack.waiting.length > 0 ? 'rgba(250,204,21,0.5)' : 'rgba(74,222,128,0.5)'}`,
          ...(game.ack.waiting.length > 0 && secondsLeft <= 10 ? {
            borderColor: '#f87171',
            animation: 'aul-pulse 1s infinite',
          } : {}),
        }}>
          <div style={{ fontSize: 26, fontWeight: 800, marginBottom: 14, color: game.ack.waiting.length > 0 ? '#fbbf24' : '#4ade80' }}>
            {game.ack.waiting.length > 0
              ? `⚠ Ознакомились: ${game.ack.readyCount} / ${game.ack.totalCount}`
              : '✓ Все ознакомились — начинаем!'}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 }}>
            <div>
              <div style={{ fontSize: 18, fontWeight: 700, color: '#4ade80', marginBottom: 8 }}>Ознакомились</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {game.ack.ready.length === 0 && <span style={{ fontSize: 16, opacity: 0.5 }}>Пока никто…</span>}
                {game.ack.ready.map((p: any) => (
                  <span key={p.userId} style={{
                    padding: '6px 14px', borderRadius: 10,
                    background: 'rgba(74,222,128,0.15)', border: '1px solid rgba(74,222,128,0.4)',
                    fontSize: 18, fontWeight: 700,
                  }}>✓ {p.nickname}</span>
                ))}
              </div>
            </div>
            <div>
              <div style={{ fontSize: 18, fontWeight: 700, color: '#f87171', marginBottom: 8 }}>Ещё не ознакомились</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {game.ack.waiting.length === 0 && <span style={{ fontSize: 16, opacity: 0.5 }}>—</span>}
                {game.ack.waiting.map((p: any) => (
                  <span key={p.userId} style={{
                    padding: '6px 14px', borderRadius: 10,
                    background: 'rgba(248,113,113,0.15)', border: '1px solid rgba(248,113,113,0.4)',
                    fontSize: 18, fontWeight: 700,
                  }}>⏳ {p.nickname}</span>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Мигающее предупреждение с именами отставших (последние 10 секунд) */}
      {game.phase !== 'reveal' && warning && rotateName && (
        <div key={rotateName} style={{
          padding: '20px 36px', borderRadius: 20, textAlign: 'center',
          background: 'rgba(127,29,29,0.6)', border: '3px solid #f87171',
          animation: 'aul-blink 0.8s infinite',
        }}>
          <div style={{ fontSize: 38, fontWeight: 900, color: '#fca5a5' }}>
            🙏 {rotateName}, пожалуйста, сделайте свой выбор!
          </div>
          <div style={{ fontSize: 20, opacity: 0.85, marginTop: 6 }}>
            Все отставшие: {waitingNames.join(', ')} · осталось {secondsLeft}с
          </div>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24, flex: 1, minHeight: 0 }}>
        {/* Живые */}
        <div style={{
          padding: 24, borderRadius: 20,
          background: 'rgba(0,0,0,0.5)', border: '2px solid rgba(74,222,128,0.4)',
          overflow: 'auto',
        }}>
          <div style={{ fontSize: 26, fontWeight: 800, color: '#4ade80', marginBottom: 16 }}>
            🟢 Живые ({game.alive.length})
            {game.phase === 'voting' && (
              <span style={{ fontSize: 16, opacity: 0.75, marginLeft: 12 }}>
                проголосовало: {game.votedCount} / {game.aliveCount}
              </span>
            )}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {game.alive.map((p: any) => (
              <div key={p.userId} style={{
                padding: '14px 20px', borderRadius: 12,
                background: 'rgba(74,222,128,0.08)', border: '1px solid rgba(74,222,128,0.25)',
                display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                fontSize: 22, fontWeight: 600,
              }}>
                <span>{p.nickname}</span>
                {p.votes > 0 && (
                  <span style={{
                    padding: '4px 14px', borderRadius: 12,
                    background: '#ef4444', color: '#fff',
                    fontSize: 18, fontWeight: 800,
                  }}>
                    {p.votes} 🗳
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Мёртвые */}
        <div style={{
          padding: 24, borderRadius: 20,
          background: 'rgba(0,0,0,0.5)', border: '2px solid rgba(248,113,113,0.4)',
          overflow: 'auto',
        }}>
          <div style={{ fontSize: 26, fontWeight: 800, color: '#f87171', marginBottom: 16 }}>
            ⚫ Выбыли ({game.dead.length})
          </div>
          {game.dead.length === 0 && (
            <div style={{ fontSize: 18, opacity: 0.5 }}>Пока никто не покидал аул…</div>
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {game.dead.map((p: any) => (
              <div key={p.userId} style={{
                padding: '12px 20px', borderRadius: 12,
                background: 'rgba(248,113,113,0.08)', border: '1px solid rgba(248,113,113,0.25)',
                display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                fontSize: 20, fontWeight: 600,
              }}>
                <span>{p.nickname}</span>
                <span style={{ fontSize: 14, opacity: 0.7 }}>
                  {p.cause === 'mafia' ? `🌑 ночь ${p.dayNumber}` : `🗳 день ${p.dayNumber}`}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {game.phase === 'vote_result' && game.lastVote && (
        <div style={{
          padding: 24, borderRadius: 20,
          background: 'rgba(0,0,0,0.5)', border: '2px solid #ef4444',
        }}>
          <div style={{ fontSize: 24, fontWeight: 800, color: '#f87171', marginBottom: 12 }}>
            📊 Результат голосования
          </div>
          {Object.entries(game.lastVote.votesByTarget).length === 0 && (
            <div style={{ fontSize: 20, opacity: 0.7 }}>Никто не голосовал</div>
          )}
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            {Object.entries(game.lastVote.votesByTarget).map(([uid, count]: any) => {
              const p = game.dead.find((d: any) => d.userId === Number(uid))
                || game.alive.find((a: any) => a.userId === Number(uid));
              return (
                <div key={uid} style={{
                  padding: '10px 18px', borderRadius: 12,
                  background: 'rgba(239,68,68,0.2)', border: '1px solid #ef4444',
                  fontSize: 20, fontWeight: 700,
                }}>
                  {p?.nickname || `#${uid}`}: {count}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {game.phase === 'finished' && (
        <div style={{
          padding: 24, borderRadius: 20,
          background: game.winner === 'town' ? 'rgba(74,222,128,0.15)' : 'rgba(239,68,68,0.15)',
          border: `3px solid ${game.winner === 'town' ? '#4ade80' : '#ef4444'}`,
          textAlign: 'center',
        }}>
          <div style={{ fontSize: 56, fontWeight: 900, color: game.winner === 'town' ? '#4ade80' : '#f87171' }}>
            {game.winner === 'town' ? '🏔 Аул победил!' : '🌑 Чужаки победили!'}
          </div>
        </div>
      )}
    </div>
  );
}
