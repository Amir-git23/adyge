import { useEffect, useRef, useState } from 'react';
import { speak } from './speech';
import { Icon, RoleIcon } from './icons';

// ============================================================
//  ТВ-ЭКРАН «Тайна горного аула» — главное игровое поле.
//  Без анимаций: на экране только дождь (см. tvAnims.ts).
// ============================================================

type PhraseStyle = {
  color: string;
  border: string;
  bg: string;
  icon: string; // ключ SVG-иконки из icons.tsx
};

/** Русское склонение: 1 голос, 2 голоса, 5 голосов */
function pluralVotes(n: number): string {
  const n10 = n % 10;
  const n100 = n % 100;
  if (n10 === 1 && n100 !== 11) return 'голос';
  if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return 'голоса';
  return 'голосов';
}

// Уникальная анимация и стиль баннера под каждую категорию фразы
const PHRASE_STYLES: Record<string, PhraseStyle> = {
  reveal_start: { color: '#c4b5fd', border: '#a855f7', bg: 'rgba(46,16,101,0.55)', icon: 'cards' },
  stage_mafia: { color: '#fca5a5', border: '#dc2626', bg: 'rgba(80,7,7,0.6)', icon: 'dagger' },
  stage_doctor: { color: '#86efac', border: '#16a34a', bg: 'rgba(5,46,22,0.55)', icon: 'jug' },
  stage_commissar: { color: '#7dd3fc', border: '#0284c7', bg: 'rgba(12,41,82,0.55)', icon: 'eagle' },
  stage_mistress: { color: '#f0abfc', border: '#c026d3', bg: 'rgba(59,7,100,0.55)', icon: 'hood' },
  night_fall: { color: '#a5b4fc', border: '#4338ca', bg: 'rgba(23,23,60,0.65)', icon: 'moon' },
  night_last_call: { color: '#fbbf24', border: '#d97706', bg: 'rgba(69,26,3,0.65)', icon: 'flame' },
  night_silent: { color: '#94a3b8', border: '#475569', bg: 'rgba(15,23,42,0.6)', icon: 'moon' },
  night_peaceful: { color: '#fde68a', border: '#f59e0b', bg: 'rgba(69,46,3,0.5)', icon: 'sun' },
  night_healed_only: { color: '#6ee7b7', border: '#10b981', bg: 'rgba(6,52,40,0.55)', icon: 'jug' },
  night_mystery: { color: '#94a3b8', border: '#334155', bg: 'rgba(2,6,23,0.85)', icon: 'moon' },
  night_death: { color: '#fca5a5', border: '#b91c1c', bg: 'rgba(76,5,5,0.7)', icon: 'dagger' },
  day_start: { color: '#67e8f9', border: '#0891b2', bg: 'rgba(8,47,73,0.55)', icon: 'chat' },
  speeches_start: { color: '#e9d5ff', border: '#9333ea', bg: 'rgba(59,7,100,0.55)', icon: 'scroll' },
  speech_next: { color: '#e9d5ff', border: '#9333ea', bg: 'rgba(59,7,100,0.55)', icon: 'scroll' },
  speech_last: { color: '#f5d0fe', border: '#a21caf', bg: 'rgba(70,4,90,0.6)', icon: 'scroll' },
  speeches_end: { color: '#67e8f9', border: '#0891b2', bg: 'rgba(8,47,73,0.55)', icon: 'chat' },
  voting_start: { color: '#f9a8d4', border: '#db2777', bg: 'rgba(83,7,55,0.6)', icon: 'urn' },
  vote_eliminated_mafia: { color: '#86efac', border: '#16a34a', bg: 'rgba(5,46,22,0.6)', icon: 'trophy' },
  vote_eliminated_town: { color: '#cbd5e1', border: '#64748b', bg: 'rgba(30,41,59,0.65)', icon: 'path' },
  vote_eliminated_neutral: { color: '#e2e8f0', border: '#64748b', bg: 'rgba(30,41,59,0.6)', icon: 'path' },
  vote_tie: { color: '#fcd34d', border: '#d97706', bg: 'rgba(69,46,3,0.55)', icon: 'scales' },
  vote_none: { color: '#cbd5e1', border: '#64748b', bg: 'rgba(30,41,59,0.6)', icon: 'moon' },
  game_over_town: { color: '#fcd34d', border: '#eab308', bg: 'rgba(59,46,3,0.5)', icon: 'trophy' },
  game_over_mafia: { color: '#fca5a5', border: '#991b1b', bg: 'rgba(50,5,5,0.7)', icon: 'dagger' },
};

function phraseStyle(category?: string, phase?: string): PhraseStyle {
  void phase;
  if (category && PHRASE_STYLES[category]) return PHRASE_STYLES[category];
  return { color: '#e2e8f0', border: '#475569', bg: 'rgba(15,23,42,0.6)', icon: 'scroll' };
}

export function MountainAulGameScreen({ room, game, predictionBanner, matchRewards }: { room: any; game: any; predictionBanner?: any; matchRewards?: any }) {
  const [now, setNow] = useState(Date.now());
  const [tick, setTick] = useState(0); // ротация имён отставших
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
  useEffect(() => {
    if (!game?.settings?.voiceEnabled) return;
    if (!game?.phrase) return;
    if (spokenRef.current === game.phrase) return;
    spokenRef.current = game.phrase;
    speak(game.phrase, { interrupt: true });
  }, [game?.phrase, game?.settings?.voiceEnabled]);

  // ===== Диктор: итоги голосования — называем число голосов против изгнанного =====
  const voteAnnKey =
    game?.phase === 'vote_result' && game?.lastVote
      ? `voteAnn|${game.dayNumber}|${game.lastVote.eliminated ?? 'none'}`
      : null;
  const voteAnnouncedRef = useRef<string>('');
  useEffect(() => {
    if (!voteAnnKey) return;
    if (!game?.settings?.voiceEnabled) return;
    if (voteAnnouncedRef.current === voteAnnKey) return;
    voteAnnouncedRef.current = voteAnnKey;
    const lv = game.lastVote;
    if (!lv || lv.eliminated === null || lv.eliminated === undefined) return; // фраза уже сказала про ничью/молчание
    const votes = lv.votesByTarget?.[lv.eliminated] ?? 0;
    const word = pluralVotes(votes);
    // даём основной фразе договорить, затем добавляем счёт
    const t = setTimeout(() => {
      speak(`За него отдали ${votes} ${word}.`, { interrupt: false });
    }, 3400);
    return () => clearTimeout(t);
  }, [voteAnnKey, game?.settings?.voiceEnabled]);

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

  const total = phaseTotalSeconds(game);
  const timePct = total > 0 ? Math.max(0, Math.min(1, secondsLeft / total)) : 0;
  const danger = secondsLeft <= 10;

  const min = Math.floor(secondsLeft / 60);
  const sec = secondsLeft % 60;
  const timeStr = min > 0 ? `${min}:${String(sec).padStart(2, '0')}` : `${sec}с`;

  const pm = phaseMeta(game);
  const ps = phraseStyle(game.phraseCategory, game.phase);
  const showRoles = game.settings?.showDeadRole !== false;

  return (
    <div style={{
      minHeight: '100vh', background: pm.bg, color: '#f1f5f9',
      padding: '28px 44px 36px', display: 'flex', flexDirection: 'column', gap: 18,
      fontFamily: 'system-ui, -apple-system, sans-serif',
      position: 'relative', overflow: 'hidden',
    }}>

      {/* ===== Атмосферные слои ===== */}
      <VillageSilhouette tint={pm.color} />

      {/* ===== Анонс прогноза роли («Амир: „X — Чужак!"”) ===== */}
      {predictionBanner && <PredictionAccusation p={predictionBanner} />}

      {/* ===== Тёмный субтитр утра: имя погибшего ещё НИКТО не знает ===== */}
      {game.phase === 'morning' && game.morningReveal && now < game.morningReveal.revealAt && (
        <MorningMystery revealAt={game.morningReveal.revealAt} count={game.morningReveal.count} now={now} />
      )}

      {/* ===== Шапка ===== */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', zIndex: 2 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 22 }}>
          <div style={{ filter: `drop-shadow(0 0 30px ${pm.color})` }}><Icon name={pm.icon as any} size={92} color={pm.color} strokeWidth={1.5} /></div>
          <div>
            <div style={{ fontSize: 48, fontWeight: 900, letterSpacing: 3, color: pm.color, textShadow: `0 0 30px ${pm.color}`, lineHeight: 1.1 }}>
              {pm.name}
            </div>
            <div style={{ display: 'flex', gap: 10, marginTop: 8 }}>
              <Chip>Тайна горного аула</Chip>
              <Chip accent="#facc15">комната {room.joinCode}</Chip>
              {game.dayNumber > 0 && <Chip accent={pm.color}>{pm.dayLabel}</Chip>}
            </div>
          </div>
        </div>

        {game.phase !== 'finished' && (
          <TimerRing
            timeStr={timeStr}
            pct={timePct}
            color={danger ? '#f87171' : pm.color}
            danger={danger}
          />
        )}
      </div>

      {/* ===== Горящий шнур времени ===== */}
      {game.phase !== 'finished' && (
        <TimeFuse pct={timePct} color={danger ? '#f87171' : pm.color} danger={danger} />
      )}

      {/* ===== Статистика ===== */}
      <div style={{ display: 'flex', gap: 12, zIndex: 2, flexWrap: 'wrap' }}>
        <StatChip color="#4ade80" icon={<Icon name="person" size={20} color="#4ade80" />} label="Живых" value={game.aliveCount} pulse />
        <StatChip color="#f87171" icon={<Icon name="person" size={20} color="#f87171" style={{ opacity: 0.5 }} />} label="Выбыло" value={game.dead.length} />
        {game.phase === 'voting' && (
          <StatChip color="#ec4899" icon={<Icon name="urn" size={20} color="#ec4899" />} label="Проголосовало" value={`${game.votedCount} / ${game.aliveCount}`} pulse />
        )}
        {game.phase === 'night' && game.nightStage && (
          <StatChip color="#a5b4fc" icon={<RoleIcon role={game.nightStage.role} size={20} color="#a5b4fc" />} label={`Стадия ${game.nightStage.stageNumber}/${game.nightStage.totalStages}`} value={game.nightStage.roleName} />
        )}
      </div>

      {/* ===== Фраза ведущего — центральный баннер ===== */}
      <div key={game.phraseSeq ?? game.phrase} style={{
        position: 'relative', zIndex: 2,
        padding: '26px 44px', borderRadius: 26,
        background: ps.bg, border: `2px solid ${ps.border}`,
        boxShadow: `0 0 44px ${ps.border}44, inset 0 0 30px rgba(0,0,0,0.35)`,
        fontSize: 34, fontWeight: 700, textAlign: 'center', lineHeight: 1.35,
        color: ps.color, minHeight: 120,
        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 18,
        borderColor: warning ? '#f87171' : undefined,
      }}>
        <Icon name={ps.icon as any} size={44} color={ps.color} />
        <span>{game.phrase}</span>
      </div>

      {/* ===== Специфичные панели фаз ===== */}
      {game.phase === 'reveal' && game.ack && <RevealPanel game={game} secondsLeft={secondsLeft} />}

      {game.phase === 'night' && game.nightStage && <NightPanel game={game} />}

      {game.phase === 'speeches' && game.speech && <SpeechPanel game={game} secondsLeft={secondsLeft} total={total} />}

      {/* ===== Мигающее предупреждение отставшим ===== */}
      {game.phase !== 'reveal' && warning && rotateName && (
        <div key={rotateName} style={{
          position: 'relative', zIndex: 2,
          padding: '16px 36px', borderRadius: 20, textAlign: 'center',
          background: 'rgba(127,29,29,0.65)', border: '3px solid #f87171',
        }}>
          <div style={{ fontSize: 36, fontWeight: 900, color: '#fca5a5' }}>
            {rotateName}, пожалуйста, сделайте свой выбор!
          </div>
          <div style={{ fontSize: 18, opacity: 0.85, marginTop: 4 }}>
            Все отставшие: {waitingNames.join(', ')} · осталось {secondsLeft}с
          </div>
        </div>
      )}

      {/* ===== Игровое поле: игроки + хроника ===== */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 320px', gap: 20, flex: 1, minHeight: 0, zIndex: 2 }}>
        <PlayersBoard game={game} />
        <DeadBoard game={game} showRoles={showRoles} />
        <Chronicle game={game} />
      </div>

      {/* ===== Итог голосования ===== */}
      {game.phase === 'vote_result' && game.lastVote && <VoteResultPanel game={game} />}

      {/* ===== Финал ===== */}
      {game.phase === 'finished' && (
        <WinnerOverlay game={game} matchRewards={matchRewards} />
      )}
    </div>
  );
}

// ============================================================
//  Вспомогательные компоненты
// ============================================================

function phaseMeta(game: any) {
  const meta: Record<string, { name: string; icon: string; color: string; bg: string; dayLabel: string }> = {
    reveal: { name: 'ОЗНАКОМЛЕНИЕ С РОЛЯМИ', icon: 'cards', color: '#a855f7', bg: 'radial-gradient(circle at 50% 30%, #2e1065, #070912)', dayLabel: 'Карты розданы' },
    night: { name: `НОЧЬ ${game.dayNumber}`, icon: 'moon', color: '#818cf8', bg: 'radial-gradient(circle at 50% 30%, #1e1b4b, #030712)', dayLabel: `Ночь ${game.dayNumber}` },
    morning: { name: `УТРО ${game.dayNumber}`, icon: 'sun', color: '#fbbf24', bg: 'radial-gradient(circle at 50% 30%, #78350f, #070912)', dayLabel: `День ${game.dayNumber}` },
    speeches: { name: 'ВЫСТУПЛЕНИЯ', icon: 'scroll', color: '#c084fc', bg: 'radial-gradient(circle at 50% 30%, #4a1d96, #070912)', dayLabel: `День ${game.dayNumber}` },
    day: { name: 'ОБЩЕЕ ОБСУЖДЕНИЕ', icon: 'chat', color: '#22d3ee', bg: 'radial-gradient(circle at 50% 30%, #0c4a6e, #070912)', dayLabel: `День ${game.dayNumber}` },
    voting: { name: 'ГОЛОСОВАНИЕ', icon: 'urn', color: '#ec4899', bg: 'radial-gradient(circle at 50% 30%, #831843, #070912)', dayLabel: `День ${game.dayNumber}` },
    vote_result: { name: 'ИТОГ ГОЛОСОВАНИЯ', icon: 'scales', color: '#f87171', bg: 'radial-gradient(circle at 50% 30%, #7f1d1d, #070912)', dayLabel: `День ${game.dayNumber}` },
    finished: { name: 'ИГРА ЗАВЕРШЕНА', icon: 'trophy', color: '#4ade80', bg: 'radial-gradient(circle at 50% 30%, #14532d, #070912)', dayLabel: 'Финал' },
  };
  return meta[game.phase] || meta.reveal;
}

function phaseTotalSeconds(game: any): number {
  const t = game?.settings?.timers || {};
  switch (game?.phase) {
    case 'reveal': return t.revealSeconds || 30;
    case 'night': return t.stageSeconds || 20;
    case 'morning': return t.morningSeconds || 15;
    case 'speeches': return t.speechSeconds || 25;
    case 'day': return t.daySeconds || 120;
    case 'voting': return t.votingSeconds || 30;
    case 'vote_result': return t.voteResultSeconds || 15;
    default: return 0;
  }
}

function Chip({ children, accent }: { children: any; accent?: string }) {
  return (
    <span style={{
      padding: '4px 14px', borderRadius: 999, fontSize: 15, fontWeight: 800,
      background: accent ? `${accent}1f` : 'rgba(255,255,255,0.07)',
      border: `1px solid ${accent ? accent + '55' : 'rgba(255,255,255,0.15)'}`,
      color: accent || 'rgba(255,255,255,0.75)',
      letterSpacing: 1,
    }}>{children}</span>
  );
}

function StatChip({ icon, label, value, color, pulse }: any) {
  return (
    <div style={{
      padding: '8px 20px', borderRadius: 14, fontSize: 19, fontWeight: 800,
      background: `${color}14`, border: `1px solid ${color}55`, color,
      display: 'flex', alignItems: 'center', gap: 8,
    }}>
      <span style={{ fontSize: 22 }}>{icon}</span>
      <span style={{ opacity: 0.8 }}>{label}:</span>
      <span style={{ minWidth: 28, textAlign: 'center' }}>{value}</span>
    </div>
  );
}

/** Таймер v2 — круговой индикатор с градиентом, вращающейся ободкой и свечением */
function TimerRing({ timeStr, pct, color, danger }: { timeStr: string; pct: number; color: string; danger: boolean }) {
  const R = 50;
  const C = 2 * Math.PI * R;
  const uid = 'tg';
  return (
    <div style={{ position: 'relative', width: 148, height: 148, zIndex: 2 }}>
      {/* статичная пунктирная внешняя ободка */}
      <svg width={148} height={148} style={{
        position: 'absolute', inset: 0,
      }}>
        <circle cx={74} cy={74} r={66} fill="none" stroke={`${color}44`} strokeWidth={2}
          strokeDasharray="4 9" strokeLinecap="round" />
      </svg>
      <svg width={148} height={148} style={{ transform: 'rotate(-90deg)', position: 'absolute', inset: 0 }}>
        <defs>
          <linearGradient id={`${uid}-grad`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={color} />
            <stop offset="100%" stopColor={danger ? '#fbbf24' : '#ffffff88'} />
          </linearGradient>
        </defs>
        <circle cx={74} cy={74} r={R} fill="rgba(0,0,0,0.5)" stroke="rgba(255,255,255,0.1)" strokeWidth={11} />
        {/* фоновая дуга-хвостик */}
        <circle cx={74} cy={74} r={R} fill="none" stroke={`${color}22`} strokeWidth={11} strokeLinecap="round"
          strokeDasharray={C} strokeDashoffset={C * (1 - 0.999)} />
        <circle
          cx={74} cy={74} r={R} fill="none"
          stroke={`url(#${uid}-grad)`} strokeWidth={11} strokeLinecap="round"
          strokeDasharray={C}
          strokeDashoffset={C * (1 - pct)}
          style={{
            transition: 'stroke-dashoffset 0.4s linear, stroke 0.4s',
            filter: `drop-shadow(0 0 ${danger ? 16 : 9}px ${color})`,
          }}
        />
        {/* светящийся «кончик» дуги */}
        <circle
          cx={74 + R * Math.cos(2 * Math.PI * (1 - pct))}
          cy={74 + R * Math.sin(2 * Math.PI * (1 - pct))}
          r={danger ? 8 : 5.5}
          fill="#fff"
          opacity={pct > 0.01 ? 0.95 : 0}
          style={{
            filter: `drop-shadow(0 0 ${danger ? 14 : 8}px ${color})`,
            transition: 'cx 0.4s linear, cy 0.4s linear, r 0.3s',
          }}
        />
      </svg>
      {/* внутреннее пульсирующее свечение */}
      <div style={{
        position: 'absolute', inset: 22, borderRadius: '50%',
        background: `radial-gradient(circle, ${color}33, transparent 70%)`,
      }} />
      <div style={{
        position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 1,
      }}>
        <div style={{
          fontSize: 36, fontWeight: 900, color, fontVariantNumeric: 'tabular-nums',
          textShadow: `0 0 22px ${color}`, lineHeight: 1,
        }}>{timeStr}</div>
        <div style={{ fontSize: 10, letterSpacing: 3, color: `${color}bb`, fontWeight: 700 }}>
          {Math.round(pct * 100)}%
        </div>
      </div>
    </div>
  );
}

/** Горящий шнур времени — полноширинная полоса под шапкой: 
 *  догорает к нулю, на конце — углёк с искрами, деления — четверти фазы */
function TimeFuse({ pct, color, danger }: { pct: number; color: string; danger: boolean }) {
  const head = pct * 100; // позиция уголька (полоса сокращается слева направо)
  return (
    <div style={{ position: 'relative', zIndex: 2, padding: '4px 2px 2px' }}>
      <div style={{
        position: 'relative', height: danger ? 16 : 12, borderRadius: 8,
        background: 'rgba(0,0,0,0.55)', border: `1px solid ${color}33`,
        boxShadow: 'inset 0 2px 8px rgba(0,0,0,0.6)',
        overflow: 'visible',
      }}>
        {/* несгоревшая часть */}
        <div style={{
          position: 'absolute', left: 0, top: 0, bottom: 0,
          width: `${head}%`,
          borderRadius: 8, overflow: 'hidden',
          transition: 'width 0.4s linear',
        }}>
          <div style={{
            position: 'absolute', inset: 0,
            background: danger
              ? `linear-gradient(90deg, ${color}, #fbbf24, ${color})`
              : `linear-gradient(90deg, ${color}88, ${color})`,
            boxShadow: `0 0 ${danger ? 22 : 10}px ${color}aa`,
          }} />
        </div>
        {/* деления-четверти */}
        {[25, 50, 75].map(q => (
          <div key={q} style={{
            position: 'absolute', left: `${q}%`, top: 2, bottom: 2, width: 2,
            borderRadius: 1, background: 'rgba(255,255,255,0.22)',
          }} />
        ))}
        {/* углёк на конце */}
        {pct > 0.005 && (
          <div style={{
            position: 'absolute', left: `calc(${head}% - ${danger ? 9 : 6}px)`, top: '50%',
            width: danger ? 18 : 12, height: danger ? 18 : 12, borderRadius: '50%',
            transform: 'translateY(-50%)',
            background: 'radial-gradient(circle, #fff7e0 0%, #fbbf24 45%, #f97316 80%, transparent 100%)',
            boxShadow: `0 0 ${danger ? 26 : 12}px ${danger ? 10 : 5}px ${color}`,
            transition: 'left 0.4s linear',
          }} />
        )}
      </div>
    </div>
  );
}

/** Ознакомление с ролями */
function RevealPanel({ game, secondsLeft }: any) {
  const ack = game.ack;
  const done = ack.waiting.length === 0;
  return (
    <div style={{
      position: 'relative', zIndex: 2, padding: 22, borderRadius: 22,
      background: 'rgba(0,0,0,0.5)',
      border: `2px solid ${done ? 'rgba(74,222,128,0.5)' : 'rgba(250,204,21,0.5)'}`,
      ...( !done && secondsLeft <= 10 ? { borderColor: '#f87171' } : {}),
    }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
        <div style={{ fontSize: 25, fontWeight: 900, color: done ? '#4ade80' : '#fbbf24' }}>
          {done ? 'Все ознакомились — начинаем!' : `Ознакомились: ${ack.readyCount} / ${ack.totalCount}`}
        </div>
        {!done && (
          <div style={{ minWidth: 220, height: 12, borderRadius: 6, overflow: 'hidden', background: 'rgba(0,0,0,0.5)' }}>
            <div style={{
              height: '100%', width: `${(ack.readyCount / Math.max(1, ack.totalCount)) * 100}%`,
              background: 'linear-gradient(90deg, #fbbf24, #f59e0b)',
              boxShadow: '0 0 12px #fbbf24', transition: 'width 0.4s ease',
            }} />
          </div>
        )}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 }}>
        <div>
          <div style={{ fontSize: 17, fontWeight: 700, color: '#4ade80', marginBottom: 8 }}>Ознакомились</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {ack.ready.length === 0 && <span style={{ fontSize: 16, opacity: 0.5 }}>Пока никто…</span>}
            {ack.ready.map((p: any, i: number) => (
              <span key={p.userId} style={{
                padding: '6px 14px', borderRadius: 10,
                background: 'rgba(74,222,128,0.15)', border: '1px solid rgba(74,222,128,0.4)',
                fontSize: 18, fontWeight: 700,
              }}>· {p.nickname}</span>
            ))}
          </div>
        </div>
        <div>
          <div style={{ fontSize: 17, fontWeight: 700, color: '#f87171', marginBottom: 8 }}>Ещё не ознакомились</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {ack.waiting.length === 0 && <span style={{ fontSize: 16, opacity: 0.5 }}>—</span>}
            {ack.waiting.map((p: any, i: number) => (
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
  );
}

/** Ночь: кто ходит — кинематографичная карточка */
function NightPanel({ game }: any) {
  const st = game.nightStage;
  const dots = Array.from({ length: st.totalStages }, (_, i) => i);
  const style = phraseStyle('stage_' + st.role, 'night');
  return (
    <div key={`${st.role}-${st.stageNumber}`} style={{
      position: 'relative', zIndex: 2,
      padding: '20px 40px', borderRadius: 24,
      background: style.bg, border: `2px solid ${style.border}`,
      boxShadow: `0 0 50px ${style.border}55`,
      display: 'flex', alignItems: 'center', justifyContent: 'space-between',
      overflow: 'hidden',
    }}>
      <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 8, background: style.border, boxShadow: `0 0 24px ${style.border}` }} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 22 }}>
        <span style={{ filter: `drop-shadow(0 0 24px ${style.border})` }}><RoleIcon role={st.role} size={66} color={style.color} /></span>
        <div>
          <div style={{ fontSize: 40, fontWeight: 900, color: style.color }}>
            Ходит: {st.roleName}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 8 }}>
            {dots.map(i => (
              <div key={i} style={{
                width: i === st.stageNumber - 1 ? 34 : 14, height: 8, borderRadius: 4,
                background: i === st.stageNumber - 1 ? style.color : i < st.stageNumber - 1 ? `${style.color}77` : 'rgba(255,255,255,0.18)',
                boxShadow: i === st.stageNumber - 1 ? `0 0 10px ${style.color}` : 'none',
                transition: 'all 0.4s ease',
              }} />
            ))}
            {st.pending.length > 0 && (
              <span style={{ fontSize: 18, fontWeight: 700, color: '#fbbf24', marginLeft: 8 }}>
                · ещё не выбрали: {st.pending.length}
              </span>
            )}
          </div>
          {/* Совместное решение чужаков — прогресс согласия */}
          {st.joint && (
            <div style={{ marginTop: 12, maxWidth: 520 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
                <span style={{
                  fontSize: 15, fontWeight: 800,
                  color: st.joint.unanimous ? '#4ade80' : '#fbbf24',
                }}>
                  {st.joint.unanimous
                    ? 'Договорились — решение единое!'
                    : `Совместное решение: выбрали ${st.joint.picked} из ${st.joint.total} · макс. согласие: ${st.joint.agreement}`}
                </span>
              </div>
              <div style={{
                height: 10, borderRadius: 5, background: 'rgba(0,0,0,0.5)',
                border: `1px solid ${style.border}55`, overflow: 'hidden',
              }}>
                <div style={{
                  height: '100%',
                  width: `${st.joint.total ? (st.joint.agreement / st.joint.total) * 100 : 0}%`,
                  borderRadius: 5,
                  background: st.joint.unanimous
                    ? 'linear-gradient(90deg,#22c55e,#4ade80)'
                    : 'linear-gradient(90deg,#f59e0b,#fbbf24)',
                  boxShadow: st.joint.unanimous ? '0 0 12px #4ade80' : '0 0 10px #fbbf24',
                  transition: 'width 0.4s ease',
                }} />
              </div>
              {!st.joint.unanimous && (
                <div style={{ fontSize: 13, opacity: 0.7, marginTop: 5 }}>
                  Чужаки выбирают вместе: выбор можно менять до конца хода. Договоритесь — и стадия завершится досрочно.
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      {st.pending.length > 0 && (
        <div style={{
          fontSize: 21, fontWeight: 800, color: '#fbbf24', textAlign: 'right', maxWidth: 420,
          padding: '10px 18px', borderRadius: 14, background: 'rgba(251,191,36,0.08)', border: '1px solid rgba(251,191,36,0.35)',
        }}>
          {st.pending.map((p: any) => p.nickname).join(', ')} — выбирайте
        </div>
      )}
    </div>
  );
}

/** Выступления: подиум текущего спикера */
function SpeechPanel({ game, secondsLeft, total }: any) {
  const sp = game.speech;
  const pct = total > 0 ? Math.max(0, Math.min(1, secondsLeft / total)) : 0;
  const isLast = sp.index >= sp.total;
  return (
    <div key={`${sp.userId}-${sp.index}`} style={{
      position: 'relative', zIndex: 2,
      padding: '24px 44px', borderRadius: 26,
      background: 'linear-gradient(120deg, rgba(74,29,150,0.6), rgba(0,0,0,0.65))',
      border: '2px solid #c084fc',
      boxShadow: '0 0 60px rgba(192,132,252,0.3)',
      display: 'flex', alignItems: 'center', gap: 34,
      overflow: 'hidden',
    }}>
      <div style={{ position: 'relative', width: 110, height: 110, flexShrink: 0 }}>
        <div style={{
          position: 'absolute', inset: 10, borderRadius: '50%', background: 'rgba(147,51,234,0.25)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}><Icon name="scroll" size={52} color="#e9d5ff" strokeWidth={1.5} /></div>
      </div>

      <div style={{ flex: 1 }}>
        <div style={{ fontSize: 18, opacity: 0.8, letterSpacing: 2, marginBottom: 6 }}>
          СЕЙЧАС ГОВОРИТ · ВЫСТУПЛЕНИЕ {sp.index} ИЗ {sp.total}{isLast ? ' · ПОСЛЕДНЕЕ' : ''}
        </div>
        <div style={{ fontSize: 58, fontWeight: 900, color: '#f3e8ff', textShadow: '0 0 40px rgba(192,132,252,0.7)', lineHeight: 1.05 }}>
          {sp.nickname}
        </div>
        <div style={{ marginTop: 10, height: 12, borderRadius: 6, overflow: 'hidden', background: 'rgba(0,0,0,0.5)' }}>
          <div style={{
            height: '100%', width: `${(sp.index / sp.total) * 100}%`,
            background: 'linear-gradient(90deg, #c084fc, #8b5cf6)',
            boxShadow: '0 0 14px #c084fc', transition: 'width 0.5s ease',
          }} />
        </div>
      </div>

      <div style={{ textAlign: 'right', maxWidth: 430 }}>
        <div style={{ fontSize: 15, opacity: 0.75, marginBottom: 8 }}>Дальше выступают:</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, justifyContent: 'flex-end' }}>
          {sp.upcoming.length === 0 && (
            <span style={{ fontSize: 18, fontWeight: 700, color: '#e9d5ff' }}>последнее выступление</span>
          )}
          {sp.upcoming.slice(0, 6).map((p: any, i: number) => (
            <span key={p.userId} style={{
              padding: '4px 12px', borderRadius: 999, fontSize: 15, fontWeight: 700,
              background: 'rgba(192,132,252,0.12)', border: '1px solid rgba(192,132,252,0.35)', color: '#e9d5ff',
            }}>{p.nickname}</span>
          ))}
          {sp.upcoming.length > 6 && (
            <span style={{ fontSize: 15, opacity: 0.7, alignSelf: 'center' }}>+{sp.upcoming.length - 6}</span>
          )}
        </div>
        <div style={{ marginTop: 10, fontSize: 26, fontWeight: 900, color: pct < 0.35 ? '#f87171' : '#c084fc', fontVariantNumeric: 'tabular-nums' }}>
          ⏱ {secondsLeft}с
        </div>
      </div>
    </div>
  );
}

/** Живые игроки с барами голосов */
function PlayersBoard({ game }: any) {
  const voting = game.phase === 'voting' || game.phase === 'vote_result';
  const maxVotes = voting ? Math.max(0, ...game.alive.map((x: any) => x.votes || 0)) : 0;
  return (
    <div style={{
      padding: 20, borderRadius: 22,
      background: 'rgba(0,0,0,0.5)', border: '2px solid rgba(74,222,128,0.4)',
      overflow: 'auto',
    }}>
      <div style={{ fontSize: 24, fontWeight: 800, color: '#4ade80', marginBottom: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><Icon name="person" size={18} color="#4ade80" /> Живые ({game.alive.length})</span>
        {game.phase === 'voting' && <span style={{ fontSize: 14, opacity: 0.75 }}>живой счёт голосов</span>}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
        {game.alive.map((p: any, i: number) => {
          const votes = p.votes || 0;
          const isLeader = maxVotes > 0 && votes === maxVotes;
          return (
            <div key={p.userId} style={{
              padding: '10px 16px', borderRadius: 14,
              background: isLeader ? 'rgba(236,72,153,0.18)' : 'rgba(74,222,128,0.07)',
              border: isLeader ? '2px solid #ec4899' : '1px solid rgba(74,222,128,0.22)',
              position: 'relative', overflow: 'hidden',
            }}>
              {/* полоса голосов на фоне карточки */}
              {voting && maxVotes > 0 && votes > 0 && (
                <div style={{
                  position: 'absolute', left: 0, top: 0, bottom: 0,
                  width: `${(votes / maxVotes) * 100}%`,
                  background: isLeader
                    ? 'linear-gradient(90deg, rgba(236,72,153,0.3), rgba(236,72,153,0.08))'
                    : 'linear-gradient(90deg, rgba(239,68,68,0.22), rgba(239,68,68,0.05))',
                  transition: 'width 0.5s ease',
                }} />
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', position: 'relative' }}>
                <span style={{ fontSize: 20, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
                  {isLeader && <span style={{ display: 'inline-flex' }}><Icon name="crown" size={18} color="#facc15" /></span>}
                  {p.nickname}
                  {isLeader && game.phase === 'voting' && (
                    <span style={{ fontSize: 12, fontWeight: 900, color: '#f9a8d4', letterSpacing: 1 }}>ЛИДИРУЕТ</span>
                  )}
                </span>
                {voting && (
                  <span key={votes} style={{
                    padding: '3px 13px', borderRadius: 12,
                    background: votes > 0 ? (isLeader ? '#ec4899' : 'rgba(239,68,68,0.85)') : 'rgba(255,255,255,0.1)',
                    color: '#fff', fontSize: 16, fontWeight: 900,
                    boxShadow: votes > 0 ? '0 0 16px rgba(236,72,153,0.5)' : 'none',
                  }}>
                    {votes}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Выбывшие с раскрытием роли */
function DeadBoard({ game, showRoles }: any) {
  return (
    <div style={{
      padding: 20, borderRadius: 22,
      background: 'rgba(0,0,0,0.5)', border: '2px solid rgba(248,113,113,0.4)',
      overflow: 'auto',
    }}>
      <div style={{ fontSize: 24, fontWeight: 800, color: '#f87171', marginBottom: 14 }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><Icon name="person" size={18} color="#f87171" style={{ opacity: 0.55 }} /> Выбыли ({game.dead.length})</span>
      </div>
      {game.dead.length === 0 && (
        <div style={{ fontSize: 17, opacity: 0.5 }}>Пока никто не покидал аул…</div>
      )}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
        {game.dead.map((p: any) => (
          <div key={p.userId} style={{
            padding: '10px 16px', borderRadius: 14,
            background: p.isMafia && showRoles ? 'rgba(153,27,27,0.18)' : 'rgba(248,113,113,0.07)',
            border: p.isMafia && showRoles ? '1px solid rgba(220,38,38,0.5)' : '1px solid rgba(248,113,113,0.22)',
            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          }}>
            <div>
              <div style={{ fontSize: 19, fontWeight: 700, opacity: 0.85, textDecoration: 'line-through', textDecorationColor: 'rgba(248,113,113,0.6)' }}>
                {p.nickname}
              </div>
              {showRoles && p.roleName && (
                <div style={{ fontSize: 13, fontWeight: 700, marginTop: 2, color: p.isMafia ? '#fca5a5' : '#cbd5e1' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><RoleIcon role={p.role} size={14} /> {p.roleName}</span>
                </div>
              )}
            </div>
            <span style={{ fontSize: 13, opacity: 0.7, textAlign: 'right' }}>
              {p.cause === 'mafia'
                ? <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Icon name="dagger" size={14} color="#f87171" /> убит ночью {p.dayNumber}</span>
                : <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Icon name="urn" size={14} color="#f87171" /> изгнан в день {p.dayNumber}</span>}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Хроника аула */
function Chronicle({ game }: any) {
  return (
    <div style={{
      padding: 18, borderRadius: 22,
      background: 'rgba(0,0,0,0.5)', border: '2px solid rgba(168,85,247,0.35)',
      overflow: 'auto', display: 'flex', flexDirection: 'column',
    }}>
      <div style={{ fontSize: 19, fontWeight: 800, color: '#c084fc', marginBottom: 10 }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><Icon name="scroll" size={17} color="#c084fc" /> Хроника аула</span>
      </div>
      {(!game.log || game.log.length === 0) && (
        <div style={{ fontSize: 15, opacity: 0.5 }}>Пока тихо…</div>
      )}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
        {(game.log || []).map((e: any, i: number) => (
          <div key={`${e.ts}-${i}`} style={{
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
  );
}

/** Итог голосования: ранжированный список с барами */
function VoteResultPanel({ game }: any) {
  const lv = game.lastVote;
  const entries = Object.entries(lv.votesByTarget || {}) as [string, number][];
  const max = Math.max(0, ...entries.map(([, c]) => c));
  const eliminatedId = lv.eliminated !== null ? String(lv.eliminated) : null;
  return (
    <div style={{
      position: 'relative', zIndex: 2, padding: 22, borderRadius: 22,
      background: 'rgba(0,0,0,0.55)', border: '2px solid #ef4444',
      boxShadow: '0 0 40px rgba(239,68,68,0.25)',
    }}>
      <div style={{ fontSize: 23, fontWeight: 900, color: '#f87171', marginBottom: 12 }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><Icon name="scales" size={19} color="#f87171" /> Результат голосования{lv.tie ? ' · НИЧЬЯ' : ''}{lv.eliminated === null && !lv.tie ? ' · НИКТО НЕ ВЫБРАН' : ''}</span>
      </div>
      {entries.length === 0 && <div style={{ fontSize: 19, opacity: 0.7 }}>Никто не голосовал</div>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {entries.sort((a, b) => b[1] - a[1]).map(([uid, count]) => {
          const p = game.dead.find((d: any) => d.userId === Number(uid))
            || game.alive.find((a: any) => a.userId === Number(uid));
          const isOut = uid === eliminatedId;
          return (
            <div key={uid} style={{
              display: 'flex', alignItems: 'center', gap: 14,
              padding: '8px 16px', borderRadius: 12,
              background: isOut ? 'rgba(239,68,68,0.28)' : 'rgba(239,68,68,0.08)',
              border: isOut ? '2px solid #ef4444' : '1px solid rgba(239,68,68,0.25)',
            }}>
              <span style={{ fontSize: 19, fontWeight: 800, minWidth: 180 }}>
                {p?.nickname || `#${uid}`}{isOut && <span style={{ fontSize: 12, opacity: 0.7, marginLeft: 6 }}>· выбыл</span>}
              </span>
              <div style={{ flex: 1, height: 12, borderRadius: 6, overflow: 'hidden', background: 'rgba(0,0,0,0.5)' }}>
                <div style={{
                  height: '100%', width: `${max > 0 ? (count / max) * 100 : 0}%`,
                  background: isOut ? 'linear-gradient(90deg, #ef4444, #f87171)' : 'rgba(239,68,68,0.6)',
                  boxShadow: '0 0 10px rgba(239,68,68,0.6)', transition: 'width 0.6s ease',
                }} />
              </div>
              <span style={{ fontSize: 19, fontWeight: 900, color: '#f87171', minWidth: 46, textAlign: 'right' }}>
                {count}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Финал: победитель + раскрытие всех ролей + разбивка заработка */
function WinnerOverlay({ game, matchRewards }: { game: any; matchRewards?: any }) {
  const townWon = game.winner === 'town';
  const summary: any[] = game.statsSummary || [];
  const rows: any[] = (matchRewards?.breakdown || []).filter((r: any) => r.items?.length);
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 40, background: townWon ? 'rgba(6,40,20,0.94)' : 'rgba(20,4,4,0.95)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 26, padding: 40, overflow: 'auto' }}>
      <div style={{ textAlign: 'center' }}>
        <div style={{ marginBottom: 6 }}>
          <Icon name={townWon ? 'mountain' : 'dagger'} size={112} color={townWon ? '#4ade80' : '#f87171'} strokeWidth={1.4} />
        </div>
        <div style={{ fontSize: 64, fontWeight: 900, color: townWon ? '#4ade80' : '#f87171', textShadow: townWon ? '0 0 50px rgba(74,222,128,0.7)' : '0 0 50px rgba(239,68,68,0.7)' }}>
          {townWon ? 'Аул победил!' : 'Чужаки победили!'}
        </div>
        <div style={{ fontSize: 22, opacity: 0.8, marginTop: 8 }}>{game.phrase}</div>
      </div>

      {summary.length > 0 && (
        <div style={{
          display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'center',
          maxWidth: 1100, zIndex: 2,
        }}>
          {summary.map((p, i) => (
            <div key={p.userId} style={{
              padding: '10px 18px', borderRadius: 14, minWidth: 200,
              background: p.isMafia ? 'rgba(153,27,27,0.4)' : 'rgba(22,101,52,0.35)',
              border: `2px solid ${p.isMafia ? '#ef4444' : '#22c55e'}`,
              opacity: p.survived ? 1 : 0.62,
            }}>
              <div style={{ fontSize: 18, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 8 }}>
                <RoleIcon role={p.role} size={22} color={p.isMafia ? '#fca5a5' : '#a7f3d0'} />
                {p.nickname}
                {!p.survived && <span style={{ fontSize: 13, opacity: 0.75 }}>· выбыл</span>}
              </div>
              <div style={{ fontSize: 14, fontWeight: 700, color: p.isMafia ? '#fca5a5' : '#a7f3d0', marginTop: 3 }}>
                {p.roleName}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ===== Заработано за партию: за что именно выданы жьгъэ ===== */}
      {rows.length > 0 && (
        <div style={{
          maxWidth: 760, width: '92%', zIndex: 2, borderRadius: 20, padding: '18px 26px',
          background: 'rgba(3,7,18,0.78)', border: '2px solid rgba(34,211,238,0.45)',
          boxShadow: '0 0 44px rgba(34,211,238,0.2)',
        }}>
          <div style={{ fontSize: 20, fontWeight: 900, color: '#22d3ee', letterSpacing: 2, marginBottom: 12 }}>
            ЗАРАБОТАНО ЗА ПАРТИЮ
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {rows.slice(0, 6).map((r, i) => (
              <div key={r.userId} style={{
                padding: '10px 16px', borderRadius: 14,
                background: 'rgba(34,211,238,0.06)', border: '1px solid rgba(34,211,238,0.3)',
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <span style={{ fontSize: 21, fontWeight: 900 }}>{r.nickname}</span>
                  <span style={{
                    fontSize: 22, fontWeight: 900, color: r.total >= 0 ? '#4ade80' : '#f87171',
                    fontVariantNumeric: 'tabular-nums',
                  }}>{r.total >= 0 ? '+' : ''}{r.total} жьгъэ</span>
                </div>
                <div style={{ fontSize: 15, opacity: 0.75, marginTop: 4, lineHeight: 1.5 }}>
                  {r.items.map((it: any, j: number) => (
                    <span key={j} style={{ marginRight: 12, whiteSpace: 'nowrap' }}>
                      {it.label} <b style={{ color: it.amount >= 0 ? '#4ade80' : '#f87171' }}>{it.amount >= 0 ? '+' : ''}{it.amount}</b>
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** Кинематографичный «тёмный субтитр»: имя погибшего показывается зашифрованным, читать нельзя */
function MorningMystery({ revealAt, count, now }: { revealAt: number; count: number; now: number }) {
  const [seed, setSeed] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setSeed(v => v + 1), 120);
    return () => clearInterval(t);
  }, []);
  const CHARS = '▓▒░█▄▀■▪◦●◆◇⌂⍟⎔␦';
  const scramble = (len: number) => {
    let out = '';
    for (let i = 0; i < len; i++) {
      out += CHARS[Math.floor((Math.sin(seed * 7.3 + i * 13.7) + 1) * (CHARS.length / 2)) % CHARS.length];
    }
    return out;
  };
  const secLeft = Math.max(0, Math.ceil((revealAt - now) / 1000));
  const names = Array.from({ length: count }, (_, i) => scramble(6 + (i % 3) * 3));
  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 45, pointerEvents: 'none',
      background: 'radial-gradient(ellipse at 50% 70%, rgba(2,6,23,0.88), rgba(0,0,0,0.97))',
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end',
      paddingBottom: '9vh',
    }}>
      {/* Сканер-полосы — «шифровка» */}
      <div style={{
        position: 'absolute', inset: 0,
        background: 'repeating-linear-gradient(0deg, rgba(148,163,184,0.05) 0 2px, transparent 2px 7px)',
      }} />
      <div style={{
        fontSize: 15, fontWeight: 800, letterSpacing: 6, color: '#64748b', marginBottom: 14,
      }}>НОЧЬ УНЕСЛА {count > 1 ? `КОГО-ТО (${count})` : 'КОГО-ТО'} С СОБОЙ…</div>
      {/* Субтитр-шифровка: никто не может прочитать */}
      {names.map((n, i) => (
        <div key={i} style={{
          fontFamily: 'Georgia, serif', fontSize: 58, fontWeight: 900, color: '#e2e8f0',
          letterSpacing: 10, filter: 'blur(9px)', opacity: 0.85, lineHeight: 1.25,
          textShadow: '0 0 30px rgba(148,163,184,0.5)',
        }}>{n}</div>
      ))}
      <div style={{
        marginTop: 20, display: 'flex', alignItems: 'center', gap: 14,
        padding: '10px 26px', borderRadius: 999, background: 'rgba(15,23,42,0.75)',
        border: '1px solid rgba(148,163,184,0.35)',
      }}>
        <span style={{ fontSize: 17, color: '#94a3b8', fontWeight: 700 }}>Имя узнают все одновременно через</span>
        <span style={{
          fontSize: 26, fontWeight: 900, color: '#fbbf24', minWidth: 44, textAlign: 'center',
          fontVariantNumeric: 'tabular-nums', textShadow: '0 0 18px rgba(251,191,36,0.7)',
        }}>{secLeft}</span>
      </div>
    </div>
  );
}

/** Анонс прогноза роли: «Амир: „X — Чужак!“» */
function PredictionAccusation({ p }: { p: any }) {
  return (
    <div key={p.id} style={{
      position: 'fixed', top: 170, right: 384, zIndex: 60, pointerEvents: 'none',
      maxWidth: 470, padding: '18px 26px', borderRadius: 20,
      background: 'linear-gradient(140deg, rgba(59,7,100,0.92), rgba(24,8,47,0.95))',
      border: '2px solid #c084fc', boxShadow: '0 0 50px rgba(192,132,252,0.45)',
    }}>
      <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: 3, color: '#c084fc', marginBottom: 6 }}>
        ПРОГНОЗ РОЛИ · ДЕНЬ {p.dayNumber} · КОЭФФИЦИЕНТ ×{p.multiplier}
      </div>
      <div style={{ fontSize: 30, fontWeight: 900, color: '#f5d0fe', lineHeight: 1.3 }}>
        {p.nickname}: <span style={{ color: '#fbbf24' }}>«{p.targetNickname} — {p.roleName}!»</span>
      </div>
      <div style={{ fontSize: 13, opacity: 0.65, marginTop: 6, color: '#e9d5ff' }}>
        Угадает — получит жьгъэ. Чем раньше угадал, тем больше платит аул.
      </div>
    </div>
  );
}

function VillageSilhouette({ tint }: { tint: string }) {
  return (
    <div style={{
      position: 'fixed', left: 0, right: 0, bottom: 0, height: 150, zIndex: 0,
      pointerEvents: 'none', opacity: 0.5,
      background: 'linear-gradient(to top, rgba(7,9,18,0.95), transparent)',
      clipPath: 'polygon(0% 100%, 0% 55%, 6% 40%, 11% 62%, 18% 30%, 24% 55%, 31% 22%, 38% 58%, 45% 35%, 52% 65%, 60% 28%, 67% 52%, 74% 38%, 81% 60%, 88% 32%, 94% 55%, 100% 45%, 100% 100%)',
    }}>
      <div style={{
        position: 'absolute', left: 0, right: 0, bottom: 0, height: '100%',
        background: `linear-gradient(to top, ${tint}18, transparent)`,
      }} />
    </div>
  );
}

function phaseDayLabel(e: any): string {
  if (e.phase === 'night') return `Ночь ${e.day}`;
  if (e.phase === 'morning') return `Утро ${e.day}`;
  if (e.phase === 'day') return `День ${e.day}`;
  if (e.phase === 'voting') return `Голос. ${e.day}`;
  if (e.phase === 'vote_result') return `Итог ${e.day}`;
  return '';
}

// ============================================================
//  Все CSS-анимации ТВ-экрана
// ============================================================
// Анимаций на ТВ больше нет — единственная анимация платформы это дождь (tvAnims.ts).
