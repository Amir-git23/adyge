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
    speak(game.phrase, { interrupt: true });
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
      speak(`${who}, сделайте свой выбор — осталось ${secondsLeft}`, { interrupt: true });
    } else if (game.phase === 'voting') {
      const names = game.pendingVoters.slice(0, 6).join(', ');
      const more = game.pendingVoters.length > 6 ? ` и ещё ${game.pendingVoters.length - 6}` : '';
      speak(`${names}${more}, сделайте свой выбор — осталось ${secondsLeft}`, { interrupt: true });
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
    speeches: { name: `ВЫСТУПЛЕНИЯ · ДЕНЬ ${game.dayNumber}`, emoji: '🎤', color: '#c084fc', bg: 'radial-gradient(circle at 50% 30%, #4a1d96, #070912)' },
    day: { name: `ОБЩЕЕ ОБСУЖДЕНИЕ · ДЕНЬ ${game.dayNumber}`, emoji: '💬', color: '#22d3ee', bg: 'radial-gradient(circle at 50% 30%, #0c4a6e, #070912)' },
    voting: { name: 'ГОЛОСОВАНИЕ', emoji: '🗳', color: '#ec4899', bg: 'radial-gradient(circle at 50% 30%, #831843, #070912)' },
    vote_result: { name: 'ИТОГ ГОЛОСОВАНИЯ', emoji: '📊', color: '#f87171', bg: 'radial-gradient(circle at 50% 30%, #7f1d1d, #070912)' },
    finished: { name: 'ИГРА ЗАВЕРШЕНА', emoji: '🏆', color: '#4ade80', bg: 'radial-gradient(circle at 50% 30%, #14532d, #070912)' },
  };

  const pm = phaseMeta[game.phase] || phaseMeta.reveal;
  const isNight = game.phase === 'night';
  const isMorning = game.phase === 'morning';

  return (
    <div style={{
      minHeight: '100vh', background: pm.bg, color: '#f1f5f9',
      padding: 40, display: 'flex', flexDirection: 'column', gap: 24,
      fontFamily: 'system-ui, -apple-system, sans-serif',
      position: 'relative', overflow: 'hidden',
    }}>
      <style>{`
        @keyframes aul-blink { 0%, 100% { opacity: 1; } 50% { opacity: 0.25; } }
        @keyframes aul-pulse { 0%, 100% { box-shadow: 0 0 0 0 rgba(248,113,113,0.55); } 50% { box-shadow: 0 0 60px 12px rgba(248,113,113,0.55); } }
        @keyframes aul-fade-up { from { opacity: 0; transform: translateY(26px); } to { opacity: 1; transform: translateY(0); } }
        @keyframes aul-phrase-in { 0% { opacity: 0; transform: translateY(18px) scale(0.97); } 60% { opacity: 1; } 100% { opacity: 1; transform: translateY(0) scale(1); } }
        @keyframes aul-row-in { from { opacity: 0; transform: translateX(-18px); } to { opacity: 1; transform: translateX(0); } }
        @keyframes aul-dead-in { 0% { opacity: 0; transform: scale(0.85); filter: grayscale(0); } 100% { opacity: 1; transform: scale(1); filter: grayscale(1); } }
        @keyframes aul-timer-pop { 0% { transform: scale(1); } 50% { transform: scale(1.12); } 100% { transform: scale(1); } }
        @keyframes aul-vote-pop { 0% { transform: scale(0.4); opacity: 0; } 70% { transform: scale(1.25); } 100% { transform: scale(1); opacity: 1; } }
        @keyframes aul-moon-float { 0%, 100% { transform: translateY(0) rotate(-8deg); } 50% { transform: translateY(-18px) rotate(6deg); } }
        @keyframes aul-sun-rise { 0% { transform: translateY(60px) scale(0.8); opacity: 0; } 100% { transform: translateY(0) scale(1); opacity: 1; } }
        @keyframes aul-star { 0%, 100% { opacity: 0.15; } 50% { opacity: 0.9; } }
        @keyframes aul-winner { 0% { transform: scale(0.6); opacity: 0; } 60% { transform: scale(1.15); } 100% { transform: scale(1); opacity: 1; } }
        @keyframes aul-confetti { 0% { transform: translateY(-40px) rotate(0deg); opacity: 1; } 100% { transform: translateY(110vh) rotate(720deg); opacity: 0.3; } }
        @keyframes aul-glow { 0%, 100% { filter: drop-shadow(0 0 30px currentColor); } 50% { filter: drop-shadow(0 0 60px currentColor); } }
        .aul-anim-phase { animation: aul-fade-up 0.5s ease-out both; }
        .aul-anim-phrase { animation: aul-phrase-in 0.55s cubic-bezier(0.2, 0.8, 0.3, 1) both; }
        .aul-anim-row { animation: aul-row-in 0.4s ease-out both; }
        .aul-anim-dead { animation: aul-dead-in 0.6s ease-out both; }
        .aul-anim-timer { animation: aul-timer-pop 0.9s ease-in-out infinite; }
        .aul-anim-vote { animation: aul-vote-pop 0.45s cubic-bezier(0.2, 1.4, 0.4, 1) both; }
        .aul-anim-winner { animation: aul-winner 0.8s cubic-bezier(0.2, 1.4, 0.4, 1) both; }
      `}</style>

      {/* Атмосферный слой: звёзды ночью, солнце утром */}
      {isNight && <AmbientNight />}
      {isMorning && (
        <div style={{
          position: 'fixed', right: 60, top: 40, fontSize: 130,
          animation: 'aul-sun-rise 1.2s ease-out both, aul-glow 3s ease-in-out 1.2s infinite',
          color: '#fbbf24', pointerEvents: 'none',
        }}>☀️</div>
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', zIndex: 2 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 20 }} className="aul-anim-phase">
          <div style={{ fontSize: 96, filter: `drop-shadow(0 0 30px ${pm.color})`, animation: 'aul-glow 3s ease-in-out infinite' }}>{pm.emoji}</div>
          <div>
            <div style={{ fontSize: 52, fontWeight: 900, letterSpacing: 4, color: pm.color, textShadow: `0 0 30px ${pm.color}` }}>
              {pm.name}
            </div>
            <div style={{ fontSize: 18, opacity: 0.7, marginTop: 4 }}>Тайна горного аула · комната {room.joinCode}</div>
          </div>
        </div>

        {game.phase !== 'finished' && (
          <div
            className={secondsLeft <= 10 ? 'aul-anim-timer' : ''}
            style={{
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

      {/* Статистика дня: живых / выбыло / счёт голосов */}
      <div style={{ display: 'flex', gap: 14, zIndex: 2, flexWrap: 'wrap' }}>
        <div style={{ padding: '10px 22px', borderRadius: 14, background: 'rgba(74,222,128,0.1)', border: '1px solid rgba(74,222,128,0.4)', fontSize: 20, fontWeight: 800, color: '#4ade80' }}>
          🟢 Живых: {game.aliveCount}
        </div>
        <div style={{ padding: '10px 22px', borderRadius: 14, background: 'rgba(248,113,113,0.1)', border: '1px solid rgba(248,113,113,0.4)', fontSize: 20, fontWeight: 800, color: '#f87171' }}>
          ⚫ Выбыло: {game.dead.length}
        </div>
        {game.phase === 'voting' && (
          <div style={{
            padding: '10px 22px', borderRadius: 14, fontSize: 20, fontWeight: 800, color: '#ec4899',
            background: 'rgba(236,72,153,0.1)', border: '1px solid rgba(236,72,153,0.4)',
          }}>
            🗳 Проголосовало: {game.votedCount} / {game.aliveCount}
          </div>
        )}
      </div>

      {/* Стадия ночи: кто ходит */}
      {game.phase === 'night' && game.nightStage && (
        <div className="aul-anim-phase" style={{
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
      <div key={game.phrase} className="aul-anim-phrase" style={{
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
        <div className="aul-anim-phase" style={{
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
                {game.ack.ready.map((p: any, i: number) => (
                  <span key={p.userId} className="aul-anim-row" style={{
                    animationDelay: `${Math.min(i * 0.06, 1.2)}s`,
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

      {/* Выступления: большой экран текущего спикера */}
      {game.phase === 'speeches' && game.speech && (
        <div className="aul-anim-phase" style={{
          padding: '26px 40px', borderRadius: 24,
          background: 'linear-gradient(120deg, rgba(74,29,150,0.55), rgba(0,0,0,0.6))',
          border: '2px solid #c084fc',
          display: 'flex', alignItems: 'center', gap: 32,
          boxShadow: '0 0 50px rgba(192,132,252,0.25)',
        }}>
          <div style={{ fontSize: 96, animation: 'aul-glow 2.5s ease-in-out infinite' }}>🎤</div>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 20, opacity: 0.75, letterSpacing: 2 }}>
              СЕЙЧАС ГОВОРИТ · ВЫСТУПЛЕНИЕ {game.speech.index} ИЗ {game.speech.total}
            </div>
            <div style={{ fontSize: 64, fontWeight: 900, color: '#e9d5ff', textShadow: '0 0 40px rgba(192,132,252,0.6)' }}>
              {game.speech.nickname}
            </div>
          </div>
          <div style={{ textAlign: 'right', maxWidth: 420 }}>
            <div style={{ fontSize: 16, opacity: 0.75, marginBottom: 8 }}>
              Дальше выступают:
            </div>
            <div style={{ fontSize: 22, fontWeight: 700, color: '#d8b4fe' }}>
              {game.speech.upcoming.length > 0
                ? game.speech.upcoming.slice(0, 4).map((p: any) => p.nickname).join(' → ') + (game.speech.upcoming.length > 4 ? ` → … (${game.speech.upcoming.length})` : '')
                : 'последнее выступление'}
            </div>
            <div style={{ marginTop: 10, height: 10, borderRadius: 5, overflow: 'hidden', background: 'rgba(0,0,0,0.5)' }}>
              <div style={{
                height: '100%', width: `${(game.speech.index / game.speech.total) * 100}%`,
                background: 'linear-gradient(90deg, #c084fc, #8b5cf6)',
                transition: 'width 0.5s ease',
              }} />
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

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 320px', gap: 24, flex: 1, minHeight: 0 }}>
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
                живой счёт голосов
              </span>
            )}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {game.alive.map((p: any, i: number) => {
              const maxVotes = game.phase === 'voting' || game.phase === 'vote_result'
                ? Math.max(0, ...game.alive.map((x: any) => x.votes || 0)) : 0;
              const isLeader = maxVotes > 0 && (p.votes || 0) === maxVotes;
              return (
                <div key={p.userId} className={p.votes > 0 ? 'aul-anim-row' : ''} style={{
                  animationDelay: `${Math.min(i * 0.04, 1)}s`,
                  padding: '14px 20px', borderRadius: 12,
                  background: isLeader ? 'rgba(236,72,153,0.22)' : 'rgba(74,222,128,0.08)',
                  border: isLeader ? '2px solid #ec4899' : '1px solid rgba(74,222,128,0.25)',
                  display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                  fontSize: 22, fontWeight: 600,
                }}>
                  <span>{p.nickname}</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    {isLeader && game.phase === 'voting' && (
                      <span style={{ fontSize: 14, fontWeight: 800, color: '#f9a8d4' }}>лидирует</span>
                    )}
                    {p.votes > 0 && (
                      <span key={p.votes} className="aul-anim-vote" style={{
                        padding: '4px 14px', borderRadius: 12,
                        background: isLeader ? '#ec4899' : 'rgba(239,68,68,0.85)',
                        color: '#fff',
                        fontSize: 18, fontWeight: 800,
                      }}>
                        {p.votes} 🗳
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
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
              <div key={p.userId} className="aul-anim-dead" style={{
                padding: '12px 20px', borderRadius: 12,
                background: 'rgba(248,113,113,0.08)', border: '1px solid rgba(248,113,113,0.25)',
                display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                fontSize: 20, fontWeight: 600,
              }}>
                <span style={{ opacity: 0.85 }}>{p.nickname}</span>
                <span style={{ fontSize: 14, opacity: 0.7 }}>
                  {p.cause === 'mafia' ? `🌑 ночь ${p.dayNumber}` : `🗳 день ${p.dayNumber}`}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Хроника аула */}
        <div style={{
          padding: 20, borderRadius: 20,
          background: 'rgba(0,0,0,0.5)', border: '2px solid rgba(168,85,247,0.35)',
          overflow: 'auto', display: 'flex', flexDirection: 'column',
        }}>
          <div style={{ fontSize: 20, fontWeight: 800, color: '#c084fc', marginBottom: 12 }}>
            📜 Хроника аула
          </div>
          {(!game.log || game.log.length === 0) && (
            <div style={{ fontSize: 15, opacity: 0.5 }}>Пока тихо…</div>
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {(game.log || []).map((e: any, i: number) => (
              <div key={`${e.ts}-${i}`} className="aul-anim-row" style={{
                animationDelay: `${Math.min(i * 0.05, 0.6)}s`,
                padding: '8px 12px', borderRadius: 10,
                background: 'rgba(168,85,247,0.08)', border: '1px solid rgba(168,85,247,0.2)',
                fontSize: 13, lineHeight: 1.4, opacity: 1 - i * 0.06,
              }}>
                <span style={{ opacity: 0.55, marginRight: 6 }}>{phaseDayLabel(e)}</span>
                {e.text}
              </div>
            ))}
          </div>
        </div>
      </div>

      {game.phase === 'vote_result' && game.lastVote && (
        <div className="aul-anim-phase" style={{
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
                <div key={uid} className="aul-anim-vote" style={{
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
        <div style={{ position: 'fixed', inset: 0, zIndex: 5, pointerEvents: 'none' }}>
          {game.winner === 'town' && <Confetti />}
        </div>
      )}

      {game.phase === 'finished' && (
        <div className="aul-anim-winner" style={{
          padding: 24, borderRadius: 20,
          background: game.winner === 'town' ? 'rgba(74,222,128,0.15)' : 'rgba(239,68,68,0.15)',
          border: `3px solid ${game.winner === 'town' ? '#4ade80' : '#ef4444'}`,
          textAlign: 'center', zIndex: 6,
        }}>
          <div style={{ fontSize: 56, fontWeight: 900, color: game.winner === 'town' ? '#4ade80' : '#f87171' }}>
            {game.winner === 'town' ? '🏔 Аул победил!' : '🌑 Чужаки победили!'}
          </div>
        </div>
      )}
    </div>
  );
}

function phaseDayLabel(e: any): string {
  if (e.phase === 'night') return `🌙 Д${e.day}`;
  if (e.phase === 'morning') return `☀️ Д${e.day}`;
  if (e.phase === 'day') return `💬 Д${e.day}`;
  if (e.phase === 'voting') return `🗳 Д${e.day}`;
  if (e.phase === 'vote_result') return `📊 Д${e.day}`;
  return '🎭';
}

function AmbientNight() {
  const stars = Array.from({ length: 26 }, (_, i) => ({
    left: `${(i * 37) % 100}%`,
    top: `${(i * 53) % 70}%`,
    delay: `${(i % 7) * 0.4}s`,
    size: 10 + (i % 3) * 6,
  }));
  return (
    <div style={{ position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 0 }}>
      {stars.map((s, i) => (
        <div key={i} style={{
          position: 'absolute', left: s.left, top: s.top, fontSize: s.size,
          animation: `aul-star ${2 + (i % 5) * 0.6}s ease-in-out ${s.delay} infinite`,
        }}>✦</div>
      ))}
      <div style={{
        position: 'absolute', right: 70, top: 50, fontSize: 120,
        animation: 'aul-moon-float 6s ease-in-out infinite',
        filter: 'drop-shadow(0 0 40px rgba(165,180,252,0.6))',
      }}>🌙</div>
    </div>
  );
}

function Confetti() {
  const pieces = Array.from({ length: 40 }, (_, i) => ({
    left: `${(i * 97) % 100}%`,
    delay: `${(i % 10) * 0.18}s`,
    dur: `${2.4 + (i % 5) * 0.4}s`,
    emoji: ['🎉', '🎊', '✨', '🧡'][i % 4],
  }));
  return (
    <>
      {pieces.map((p, i) => (
        <div key={i} style={{
          position: 'absolute', left: p.left, top: -60, fontSize: 26,
          animation: `aul-confetti ${p.dur} linear ${p.delay} infinite`,
        }}>{p.emoji}</div>
      ))}
    </>
  );
}
