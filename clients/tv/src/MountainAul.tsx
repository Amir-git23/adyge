import { useEffect, useMemo, useRef, useState } from 'react';
import { speak } from './speech';
import { Icon, RoleIcon } from './icons';
import yetiUrl from './assets/almasts_yeti.png';

// Лицо Альмаста — картинка с горного фото (страшный снежный человек).
// Используется ночью: карточка хода и «дождь» альмастов.
const ALMASTS_FACE = yetiUrl;

// ============================================================
//  ТВ-ЭКРАН «Тайна горного аула» — главное игровое поле.
//  Кинематографичные фазы, анимация на каждый случай,
//  живые голоса, раскрытие ролей в финале.
// ============================================================

type PhraseStyle = {
  color: string;
  border: string;
  bg: string;
  anim: string;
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
  reveal_start: { color: '#c4b5fd', border: '#a855f7', bg: 'rgba(46,16,101,0.55)', anim: 'aul-rise', icon: 'cards' },
  stage_mafia: { color: '#fca5a5', border: '#dc2626', bg: 'rgba(80,7,7,0.6)', anim: 'aul-spot', icon: 'snowman' },
  stage_doctor: { color: '#86efac', border: '#16a34a', bg: 'rgba(5,46,22,0.55)', anim: 'aul-spot', icon: 'jug' },
  stage_commissar: { color: '#7dd3fc', border: '#0284c7', bg: 'rgba(12,41,82,0.55)', anim: 'aul-spot', icon: 'eagle' },
  stage_mistress: { color: '#f0abfc', border: '#c026d3', bg: 'rgba(59,7,100,0.55)', anim: 'aul-spot', icon: 'hood' },
  night_fall: { color: '#a5b4fc', border: '#4338ca', bg: 'rgba(23,23,60,0.65)', anim: 'aul-fog', icon: 'moon' },
  night_last_call: { color: '#fbbf24', border: '#d97706', bg: 'rgba(69,26,3,0.65)', anim: 'aul-shake', icon: 'flame' },
  night_silent: { color: '#94a3b8', border: '#475569', bg: 'rgba(15,23,42,0.6)', anim: 'aul-rise', icon: 'moon' },
  night_peaceful: { color: '#fde68a', border: '#f59e0b', bg: 'rgba(69,46,3,0.5)', anim: 'aul-sunburst', icon: 'sun' },
  night_healed_only: { color: '#6ee7b7', border: '#10b981', bg: 'rgba(6,52,40,0.55)', anim: 'aul-heal', icon: 'jug' },
  night_mystery: { color: '#94a3b8', border: '#334155', bg: 'rgba(2,6,23,0.85)', anim: 'aul-mystery', icon: 'moon' },
  night_death: { color: '#fca5a5', border: '#b91c1c', bg: 'rgba(76,5,5,0.7)', anim: 'aul-doom', icon: 'dagger' },
  day_start: { color: '#67e8f9', border: '#0891b2', bg: 'rgba(8,47,73,0.55)', anim: 'aul-rise', icon: 'chat' },
  speeches_start: { color: '#e9d5ff', border: '#9333ea', bg: 'rgba(59,7,100,0.55)', anim: 'aul-rise', icon: 'scroll' },
  speech_next: { color: '#e9d5ff', border: '#9333ea', bg: 'rgba(59,7,100,0.55)', anim: 'aul-rise', icon: 'scroll' },
  speech_last: { color: '#f5d0fe', border: '#a21caf', bg: 'rgba(70,4,90,0.6)', anim: 'aul-spot', icon: 'scroll' },
  speeches_end: { color: '#67e8f9', border: '#0891b2', bg: 'rgba(8,47,73,0.55)', anim: 'aul-rise', icon: 'chat' },
  voting_start: { color: '#f9a8d4', border: '#db2777', bg: 'rgba(83,7,55,0.6)', anim: 'aul-rise', icon: 'urn' },
  vote_eliminated_mafia: { color: '#86efac', border: '#16a34a', bg: 'rgba(5,46,22,0.6)', anim: 'aul-flash', icon: 'trophy' },
  vote_eliminated_town: { color: '#cbd5e1', border: '#64748b', bg: 'rgba(30,41,59,0.65)', anim: 'aul-doom', icon: 'path' },
  vote_eliminated_neutral: { color: '#e2e8f0', border: '#64748b', bg: 'rgba(30,41,59,0.6)', anim: 'aul-rise', icon: 'path' },
  vote_tie: { color: '#fcd34d', border: '#d97706', bg: 'rgba(69,46,3,0.55)', anim: 'aul-shake', icon: 'scales' },
  vote_none: { color: '#cbd5e1', border: '#64748b', bg: 'rgba(30,41,59,0.6)', anim: 'aul-rise', icon: 'moon' },
  game_over_town: { color: '#fcd34d', border: '#eab308', bg: 'rgba(59,46,3,0.5)', anim: 'aul-sunburst', icon: 'trophy' },
  game_over_mafia: { color: '#fca5a5', border: '#991b1b', bg: 'rgba(50,5,5,0.7)', anim: 'aul-doom', icon: 'dagger' },
};

const PHASE_FALLBACK_STYLE: Record<string, string> = {
  reveal: 'aul-rise', night: 'aul-fog', morning: 'aul-sunburst',
  speeches: 'aul-rise', day: 'aul-rise', voting: 'aul-rise',
  vote_result: 'aul-rise', finished: 'aul-sunburst',
};

/** Нейтральные иконки «дождя» для игроков без эмоций/аватарки из магазина */
const DEFAULT_SPEECH_EMOJIS = ['🏔️', '🔥', '🍵', '☀️', '💬', '📜'];

/** Дождь ночью: образ РОЛИ (никогда не вещи игрока — иначе раскрытие ролей).
 *  Альмасты — страшная картинка с горного фото + тролль-эмодзи. */
type RainEntry = { kind: 'emoji' | 'text' | 'img'; value: string; color?: string };
function nightRainEntries(role: string, fallbackEmoji?: string): RainEntry[] {
  if (role === 'mafia') {
    return [
      { kind: 'img', value: ALMASTS_FACE },
      { kind: 'emoji', value: '🧌' },
      { kind: 'emoji', value: '❄️' },
    ];
  }
  return toEntries([fallbackEmoji || '🌙', '⭐', '✨']);
}
function toEntries(emojis: string[]): RainEntry[] { return emojis.map(e => ({ kind: 'emoji', value: e })); }
/** Мягкий нейтральный дождь для общего обсуждения */
const DAY_AMBIENT_EMOJIS = ['🏔️', '🔥', '🍵', '☀️', '🫖', '🍞', '💬', '⭐'];

function phraseStyle(category?: string, phase?: string): PhraseStyle {
  if (category && PHRASE_STYLES[category]) return PHRASE_STYLES[category];
  const anim = PHASE_FALLBACK_STYLE[phase || ''] || 'aul-rise';
  return { color: '#e2e8f0', border: '#475569', bg: 'rgba(15,23,42,0.6)', anim, icon: 'scroll' };
}

export function MountainAulGameScreen({ room, game, predictionBanner, matchMvp, sidebarOpen }: { room: any; game: any; predictionBanner?: any; matchMvp?: any; sidebarOpen?: boolean }) {
  const [now, setNow] = useState(Date.now());
  const [tick, setTick] = useState(0); // ротация имён отставших
  const spokenRef = useRef<string>('');
  // Якорь таймера: остаток секунд приходит С СЕРВЕРА — ТВ с кривыми часами
  // показывает правильное время, потому что считаем от момента получения
  const [timerAnchor, setTimerAnchor] = useState<{ v: number; at: number } | null>(null);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 400);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const t = setInterval(() => setTick(v => v + 1), 2000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (game && game.phaseSecondsLeft != null) setTimerAnchor({ v: game.phaseSecondsLeft, at: Date.now() });
  }, [game?.phase, game?.dayNumber, game?.phaseEndsAt]);

  // ============================================================
  //  «ДОЖДЬ» ИЗ ЭМОЦИЙ/АВАТАРОК/ТИТУЛОВ — реакция на действия игроков.
  //  Ночь: иконка ТЕКУЩЕЙ РОЛИ (никогда не вещи игрока — иначе раскрытие).
  //  День: то, что игрок купил и экипировал в магазине — набор эмоций,
  //  аватарка и титул (титул падает цветным текстом). Без покупки — нейтральные.
  // ============================================================
  const [rain, setRain] = useState<{ id: number; entries: RainEntry[]; mode: 'burst' | 'ambient' } | null>(null);

  // Что падает из магазина: набор эмоций + эмодзи-аватарка + титул игрока
  const playerRainEntries = (uid: number): RainEntry[] => {
    const r = game?.rain?.[uid];
    if (!r) return [];
    const out: RainEntry[] = [];
    for (const e of (r.emojis || []).slice(0, 6)) out.push({ kind: 'emoji', value: e });
    for (const t of (r.texts || []).slice(0, 2)) out.push({ kind: 'text', value: t.text, color: t.color || '#facc15' });
    return out;
  };

  // Новая ночная стадия → крупный дождь из образа роли («ходит Лекарь» и т.д.).
  // Альмасты — страшная картинка с фото + тролль-эмодзи.
  const nightStageKeyRef = useRef<string>('');
  useEffect(() => {
    const st = game?.nightStage;
    if (game?.phase === 'night' && st) {
      const key = `${game.dayNumber}|${st.role}|${st.stageNumber}`;
      if (nightStageKeyRef.current !== key) {
        nightStageKeyRef.current = key;
        setRain({ id: Date.now(), entries: nightRainEntries(st.role, st.emoji), mode: 'burst' });
      }
    }
  }, [game?.phase, game?.dayNumber, game?.nightStage?.role, game?.nightStage?.stageNumber]);

  // Кто-то из роли сделал выбор ночью → короткий всплеск образа роли (БЕЗ имён)
  const nightPendingRef = useRef<number>(-1);
  useEffect(() => {
    if (game?.phase !== 'night' || !game?.nightStage) { nightPendingRef.current = -1; return; }
    const pc = game.nightStage.pendingCount ?? 0;
    if (nightPendingRef.current >= 0 && pc < nightPendingRef.current) {
      setRain({ id: Date.now(), entries: nightRainEntries(game.nightStage.role, game.nightStage.emoji), mode: 'burst' });
    }
    nightPendingRef.current = pc;
  }, [game?.phase, game?.nightStage?.pendingCount, game?.nightStage?.role]);

  // Выступление: дождь из эмоций/аватарки/титула говорящего (магазин) или нейтральных
  const speakerRef = useRef<number | null>(null);
  useEffect(() => {
    const sp = game?.speech;
    if (game?.phase === 'speeches' && sp?.userId != null) {
      if (speakerRef.current !== sp.userId) {
        speakerRef.current = sp.userId;
        const entries = playerRainEntries(sp.userId);
        setRain({ id: Date.now(), entries: entries.length ? entries : toEntries(DEFAULT_SPEECH_EMOJIS), mode: 'burst' });
      }
    } else {
      speakerRef.current = null;
    }
  }, [game?.phase, game?.speech?.userId, game?.rain]);

  // Голосование: каждый голос → всплеск эмоций/титула проголосовавшего (голосование открытое)
  const votesRef = useRef<Record<number, number> | null>(null);
  useEffect(() => {
    if (game?.phase === 'voting') {
      const cur: Record<number, number> = {};
      for (const p of game.alive || []) cur[p.userId] = p.votes || 0;
      const prev = votesRef.current;
      if (prev) {
        for (const uid of Object.keys(cur)) {
          const id = Number(uid);
          if ((cur[id] || 0) > (prev[id] || 0)) {
            const entries = playerRainEntries(id);
            setRain({ id: Date.now(), entries: entries.length ? entries : toEntries(['⚖️', '🗳️']), mode: 'burst' });
            break; // один голос за раз — ждём следующий
          }
        }
      }
      votesRef.current = cur;
    } else {
      votesRef.current = null;
    }
  }, [game?.phase, game?.alive]);

  // Автоуборка «всплеска» после окончания анимации
  useEffect(() => {
    if (!rain || rain.mode !== 'burst') return;
    const t = setTimeout(() => setRain(null), 9500);
    return () => clearTimeout(t);
  }, [rain?.id]);

  const secondsLeft = timerAnchor
    ? Math.max(0, timerAnchor.v - Math.floor((now - timerAnchor.at) / 1000))
    : 0;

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
    game?.phase === 'night' && game?.nightStage && (game.nightStage.pendingCount ?? 0) > 0 && secondsLeft <= 10 && secondsLeft > 0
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
      // Роль вместо имени: «Амир3, сделайте выбор» сразу раскрывал бы, кто лекарь/альмаст
      const who = st.roleName;
      speak(`${who}, сделайте свой выбор — осталось ${secondsLeft}`, { interrupt: true });
    } else if (game.phase === 'voting') {
      const names = game.pendingVoters.slice(0, 6).join(', ');
      const more = game.pendingVoters.length > 6 ? ` и ещё ${game.pendingVoters.length - 6}` : '';
      speak(`${names}${more}, сделайте свой выбор — осталось ${secondsLeft}`, { interrupt: true });
    }
  }, [countdownKey, game?.settings?.voiceEnabled]);

  const laggersCount: number =
    game?.phase === 'night' && game?.nightStage
      ? game.nightStage.pendingCount ?? 0
      : 0;
  const laggers: string[] =
    game?.phase === 'voting' ? game?.pendingVoters || [] : [];
  const warning = secondsLeft <= 10 && secondsLeft > 0 && (game?.phase === 'voting' ? laggers.length > 0 : laggersCount > 0);
  // Ночью имена отставших НЕ показываем и НЕ называем — это раскрытие ролей
  const waitingNames: string[] = game?.phase === 'reveal'
    ? (game?.ack?.waiting.map((p: any) => p.nickname) || [])
    : laggers;
  const rotateName = waitingNames.length ? waitingNames[tick % waitingNames.length] : null;

  if (!game) return <div style={{ padding: 40 }}>Загрузка…</div>;

  const total = game.phaseTotalSeconds || phaseTotalSeconds(game);
  const timePct = total > 0 ? Math.max(0, Math.min(1, secondsLeft / total)) : 0;
  const danger = secondsLeft <= 10;

  const min = Math.floor(secondsLeft / 60);
  const sec = secondsLeft % 60;
  const timeStr = min > 0 ? `${min}:${String(sec).padStart(2, '0')}` : `${sec}с`;

  const pm = phaseMeta(game);
  const ps = phraseStyle(game.phraseCategory, game.phase);
  const isNight = game.phase === 'night';
  const isMorning = game.phase === 'morning';
  const showRoles = game.settings?.showDeadRole !== false;

  return (
    <div style={{
      height: '100vh', boxSizing: 'border-box', background: pm.bg, color: '#f1f5f9',
      padding: '22px 36px 26px', display: 'flex', flexDirection: 'column', gap: 14,
      fontFamily: 'system-ui, -apple-system, sans-serif',
      position: 'relative', overflow: 'hidden',
    }}>
      <style>{GLOBAL_CSS}</style>

      {/* ===== Атмосферные слои ===== */}
      {isNight && <AmbientNight />}
      {isMorning && <AmbientMorning />}
      {game.phase === 'day' && <AmbientDay />}
      {game.phase === 'day' && <IconRain entries={toEntries(DAY_AMBIENT_EMOJIS)} mode="ambient" />}
      {game.phase === 'voting' && <AmbientVoting />}
      {rain && <IconRain key={rain.id} entries={rain.entries} mode={rain.mode} />}
      <VillageSilhouette tint={pm.color} />

      {/* ===== Анонс прогноза роли («Амир: „X — Альмаст!"”) ===== */}
      {predictionBanner && <PredictionAccusation p={predictionBanner} sidebarOpen={sidebarOpen !== false} />}

      {/* ===== Тёмный субтитр утра: имя погибшего ещё НИКТО не знает ===== */}
      {game.phase === 'morning' && game.morningReveal && now < game.morningReveal.revealAt && (
        <MorningMystery revealAt={game.morningReveal.revealAt} count={game.morningReveal.count} now={now} />
      )}

      {/* ===== Шапка ===== */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', zIndex: 2 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 22 }} className="aul-rise">
          <div style={{ filter: `drop-shadow(0 0 30px ${pm.color})`, animation: 'aul-glow 3s ease-in-out infinite' }}><Icon name={pm.icon as any} size={92} color={pm.color} strokeWidth={1.5} /></div>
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
      <div key={game.phraseSeq ?? game.phrase} className={ps.anim} style={{
        position: 'relative', zIndex: 2,
        padding: '26px 44px', borderRadius: 26,
        background: ps.bg, border: `2px solid ${ps.border}`,
        boxShadow: `0 0 44px ${ps.border}44, inset 0 0 30px rgba(0,0,0,0.35)`,
        fontSize: 34, fontWeight: 700, textAlign: 'center', lineHeight: 1.35,
        color: ps.color, minHeight: 120,
        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 18,
        animation: warning ? 'aul-blink 0.8s infinite' : undefined,
      }}>
        <span style={{ animation: 'aul-float-soft 3s ease-in-out infinite' }}><Icon name={ps.icon as any} size={44} color={ps.color} /></span>
        <span>{game.phrase}</span>
      </div>

      {/* ===== Специфичные панели фаз ===== */}
      {game.phase === 'reveal' && game.ack && <RevealPanel game={game} secondsLeft={secondsLeft} />}

      {game.phase === 'night' && game.nightStage && <NightPanel game={game} />}

      {game.phase === 'speeches' && game.speech && <SpeechPanel game={game} secondsLeft={secondsLeft} total={total} />}

      {/* ===== Мигающее предупреждение отставшим (голосование) ===== */}
      {game.phase !== 'reveal' && warning && game.phase === 'voting' && rotateName && (
        <div key={rotateName} style={{
          position: 'relative', zIndex: 2,
          padding: '16px 36px', borderRadius: 20, textAlign: 'center',
          background: 'rgba(127,29,29,0.65)', border: '3px solid #f87171',
          animation: 'aul-blink 0.8s infinite',
        }}>
          <div style={{ fontSize: 36, fontWeight: 900, color: '#fca5a5' }}>
            {rotateName}, пожалуйста, сделайте свой выбор!
          </div>
          <div style={{ fontSize: 18, opacity: 0.85, marginTop: 4 }}>
            Все отставшие: {waitingNames.join(', ')} · осталось {secondsLeft}с
          </div>
        </div>
      )}

      {/* ===== Ночное предупреждение — БЕЗ имён (имя раскрыло бы роль) ===== */}
      {game.phase === 'night' && game.nightStage && warning && (
        <div style={{
          position: 'relative', zIndex: 2,
          padding: '14px 36px', borderRadius: 20, textAlign: 'center',
          background: 'rgba(127,29,29,0.65)', border: '3px solid #f87171',
          animation: 'aul-blink 0.8s infinite',
        }}>
          <div style={{ fontSize: 34, fontWeight: 900, color: '#fca5a5' }}>
            {game.nightStage.roleName}, время истекает!
          </div>
          <div style={{ fontSize: 18, opacity: 0.85, marginTop: 4 }}>
            Осталось: {secondsLeft}с
          </div>
        </div>
      )}

      {/* ===== Игровое поле: голосование — стрелки «кто за кого» ===== */}
      {game.phase === 'voting' || game.phase === 'vote_result' ? (
        <VoteBoard game={game} showRoles={showRoles} />
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 320px', gap: 20, flex: 1, minHeight: 0, zIndex: 2 }}>
          <PlayersBoard game={game} />
          <DeadBoard game={game} showRoles={showRoles} />
          <Chronicle game={game} />
        </div>
      )}

      {/* ===== Финал ===== */}
      {game.phase === 'finished' && (
        <WinnerOverlay game={game} matchMvp={matchMvp} sidebarOpen={sidebarOpen !== false} />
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

/** Красивый формат времени: 65с → «1:05», 7с → «7с» */
function fmtTime(secondsLeft: number): string {
  const s = Math.max(0, Math.floor(secondsLeft));
  const min = Math.floor(s / 60);
  const sec = s % 60;
  return min > 0 ? `${min}:${String(sec).padStart(2, '0')}` : `${sec}с`;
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
    <div className={pulse ? 'aul-heartbeat' : ''} style={{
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
    <div className={danger ? 'aul-heartbeat' : ''} style={{ position: 'relative', width: 148, height: 148, zIndex: 2 }}>
      {/* вращающаяся пунктирная внешняя ободка */}
      <svg width={148} height={148} style={{
        position: 'absolute', inset: 0,
        animation: `aul-ring-spin ${danger ? 6 : 14}s linear infinite`,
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
        animation: danger ? 'aul-glow 1.2s ease-in-out infinite' : 'aul-glow 3s ease-in-out infinite',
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
          {/* бегущий блик */}
          <div style={{
            position: 'absolute', inset: 0,
            background: 'linear-gradient(90deg, transparent 30%, rgba(255,255,255,0.5) 50%, transparent 70%)',
            backgroundSize: '200% 100%',
            animation: 'aul-shine-move 2.2s linear infinite',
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
            boxShadow: `0 0 ${danger ? 26 : 12}px ${danger ? 10 : 5}px ${color}`,            animation: danger ? 'aul-ember-throb 0.7s ease-in-out infinite' : 'aul-ember-throb 1.6s ease-in-out infinite',
            transition: 'left 0.4s linear',
          }} />
        )}
      </div>
      {/* искры над угльком */}
      {pct > 0.005 && [0, 1, 2].map(i => (
        <div key={i} style={{
          position: 'absolute', left: `calc(${head}% - 2px)`, top: -2,
          width: 4, height: 4, borderRadius: '50%', background: '#fde68a',
          boxShadow: '0 0 6px #fbbf24', opacity: 0,
          animation: `aul-spark ${0.9 + i * 0.35}s ease-out ${i * 0.3}s infinite`,
        }} />
      ))}
    </div>
  );
}

/** (Фуллскрин-переход с большой иконкой в центре экрана УБРАН — он закрывал игру) */

/** Ознакомление с ролями */
function RevealPanel({ game, secondsLeft }: any) {
  const ack = game.ack;
  const done = ack.waiting.length === 0;
  return (
    <div className="aul-rise" style={{
      position: 'relative', zIndex: 2, padding: 22, borderRadius: 22,
      background: 'rgba(0,0,0,0.5)',
      border: `2px solid ${done ? 'rgba(74,222,128,0.5)' : 'rgba(250,204,21,0.5)'}`,
      ...( !done && secondsLeft <= 10 ? { borderColor: '#f87171', animation: 'aul-pulse 1s infinite' } : {}),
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
              <span key={p.userId} className="aul-row" style={{
                animationDelay: `${Math.min(i * 0.06, 1.2)}s`,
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
              <span key={p.userId} className="aul-row" style={{
                animationDelay: `${Math.min(i * 0.06, 1.2)}s`,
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
    <div key={`${st.role}-${st.stageNumber}`} className="aul-rise" style={{
      position: 'relative', zIndex: 2,
      padding: '20px 40px', borderRadius: 24,
      background: style.bg, border: `2px solid ${style.border}`,
      boxShadow: `0 0 50px ${style.border}55`,
      display: 'flex', alignItems: 'center', justifyContent: 'space-between',
      overflow: 'hidden',
    }}>
      <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 8, background: style.border, boxShadow: `0 0 24px ${style.border}` }} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 22 }}>
        <span style={{ animation: 'aul-float-soft 3.5s ease-in-out infinite', filter: `drop-shadow(0 0 24px ${style.border})` }}>
          {st.role === 'mafia'
            ? <img src={ALMASTS_FACE} alt="" style={{ width: 76, height: 76, borderRadius: '50%', objectFit: 'cover', display: 'block', boxShadow: `0 0 24px ${style.border}` }} />
            : <RoleIcon role={st.role} size={66} color={style.color} />}
        </span>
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
            {st.pendingCount > 0 && (
              <span style={{ fontSize: 18, fontWeight: 700, color: '#fbbf24', marginLeft: 8 }}>
                · ещё не выбрали: {st.pendingCount}
              </span>
            )}
          </div>
          {/* Совместное решение альмастов — прогресс согласия */}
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
                  Альмасты выбирают вместе: выбор можно менять до конца хода. Договоритесь — и стадия завершится досрочно.
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      {st.pendingCount > 0 && (
        <div className="aul-shimmer" style={{
          fontSize: 21, fontWeight: 800, color: '#fbbf24', textAlign: 'right', maxWidth: 420,
          padding: '10px 18px', borderRadius: 14, background: 'rgba(251,191,36,0.08)', border: '1px solid rgba(251,191,36,0.35)',
        }}>
          {/* Никаких имён: имя отставшего = раскрытая роль. Только роль и число */}
          {st.roleName} — ждём выбор · осталось выбрать: {st.pendingCount}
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
    <div key={`${sp.userId}-${sp.index}`} className="aul-rise" style={{
      position: 'relative', zIndex: 2,
      padding: '24px 44px', borderRadius: 26,
      background: 'linear-gradient(120deg, rgba(74,29,150,0.6), rgba(0,0,0,0.65))',
      border: '2px solid #c084fc',
      boxShadow: '0 0 60px rgba(192,132,252,0.3)',
      display: 'flex', alignItems: 'center', gap: 34,
      overflow: 'hidden',
    }}>
      {/* пульсирующее кольцо вокруг микрофона */}
      <div style={{ position: 'relative', width: 110, height: 110, flexShrink: 0 }}>
        <div style={{ position: 'absolute', inset: 0, borderRadius: '50%', border: '3px solid #c084fc', animation: 'aul-ripple 2s ease-out infinite' }} />
        <div style={{ position: 'absolute', inset: 0, borderRadius: '50%', border: '3px solid #c084fc', animation: 'aul-ripple 2s ease-out 1s infinite' }} />
        <div style={{
          position: 'absolute', inset: 10, borderRadius: '50%', background: 'rgba(147,51,234,0.25)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          animation: 'aul-float-soft 2.5s ease-in-out infinite',
        }}><Icon name="scroll" size={52} color="#e9d5ff" strokeWidth={1.5} /></div>
      </div>

      <div style={{ flex: 1 }}>
        <div style={{ fontSize: 18, opacity: 0.8, letterSpacing: 2, marginBottom: 6 }}>
          СЕЙЧАС ГОВОРИТ · ВЫСТУПЛЕНИЕ {sp.index} ИЗ {sp.total}{isLast ? ' · ПОСЛЕДНЕЕ' : ''}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
          {(() => {
            const ic = game.icons?.[sp.userId];
            return ic?.emoji ? (
              <span style={{
                fontSize: 64, lineHeight: 1,
                filter: `drop-shadow(0 0 26px ${ic.color || '#c084fc'})`,
                animation: 'aul-float-soft 2.6s ease-in-out infinite',
              }}>{ic.emoji}</span>
            ) : null;
          })()}
          <span style={{ fontSize: 58, fontWeight: 900, color: '#f3e8ff', textShadow: '0 0 40px rgba(192,132,252,0.7)', lineHeight: 1.05 }}>
            {sp.nickname}
          </span>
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
            <span key={p.userId} className="aul-row" style={{
              animationDelay: `${i * 0.08}s`,
              padding: '4px 12px', borderRadius: 999, fontSize: 15, fontWeight: 700,
              background: 'rgba(192,132,252,0.12)', border: '1px solid rgba(192,132,252,0.35)', color: '#e9d5ff',
            }}>{p.nickname}</span>
          ))}
          {sp.upcoming.length > 6 && (
            <span style={{ fontSize: 15, opacity: 0.7, alignSelf: 'center' }}>+{sp.upcoming.length - 6}</span>
          )}
        </div>
        <div style={{ marginTop: 10, fontSize: 26, fontWeight: 900, color: pct < 0.35 ? '#f87171' : '#c084fc', fontVariantNumeric: 'tabular-nums' }}>
          ⏱ {fmtTime(secondsLeft)}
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
            <div key={p.userId} className={votes > 0 ? 'aul-row' : 'aul-row'} style={{
              animationDelay: `${Math.min(i * 0.03, 0.8)}s`,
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
                  {isLeader && <span style={{ animation: 'aul-float-soft 2s ease-in-out infinite', display: 'inline-flex' }}><Icon name="crown" size={18} color="#facc15" /></span>}
                  {(() => {
                    const ic = game.icons?.[p.userId];
                    return ic?.emoji ? <span style={{ fontSize: 22, lineHeight: 1, filter: `drop-shadow(0 0 10px ${ic.color || '#e2e8f0'}66)` }}>{ic.emoji}</span> : null;
                  })()}
                  {p.nickname}
                  {isLeader && game.phase === 'voting' && (
                    <span style={{ fontSize: 12, fontWeight: 900, color: '#f9a8d4', letterSpacing: 1 }}>ЛИДИРУЕТ</span>
                  )}
                </span>
                {voting && (
                  <span key={votes} className="aul-vote-pop" style={{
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
          <div key={p.userId} className="aul-dead-in" style={{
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
          <div key={`${e.ts}-${i}`} className="aul-row" style={{
            animationDelay: `${Math.min(i * 0.04, 0.5)}s`,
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

/** Голосование на ТВ: живые стрелки «кто за кого».
 *  voting — стрелки обновляются в реальном времени,
 *  vote_result — финальная картина + вердикт. Полностью заменяет старый
 *  бардак из трёх панелей и сухого счёта. */
const ARROW_COLORS = ['#ec4899', '#f97316', '#eab308', '#4ade80', '#22d3ee', '#818cf8', '#c084fc', '#fb7185', '#2dd4bf', '#a3e635'];

function VoteBoard({ game, showRoles }: any) {
  const lv = game.lastVote;
  const isResult = game.phase === 'vote_result' && !!lv;
  const cast: any[] = Array.isArray(game.votesCast) ? game.votesCast : [];
  const castByVoter = new Map<number, any>(cast.map((c: any) => [c.voterId, c]));

  // Цели: живые + (в итогах) изгнанный — его строка нужна для стрелок.
  // В итогах цели сортируются по голосам — лидер (изгнанный) сверху, сразу виден.
  const targets: any[] = [...game.alive];
  if (isResult && lv.eliminated !== null && !targets.some((t: any) => t.userId === lv.eliminated)) {
    const d = game.dead.find((x: any) => x.userId === lv.eliminated);
    targets.push({
      userId: lv.eliminated, nickname: d?.nickname || `#${lv.eliminated}`,
      votes: lv.votesByTarget?.[String(lv.eliminated)] || 0, isOut: true,
    });
  }
  if (isResult) targets.sort((a: any, b: any) => (b.votes || 0) - (a.votes || 0));
  // Голосующие: живые + (в итогах) изгнанный — он голосовал до изгнания
  const voters: any[] = [...game.alive];
  if (isResult && lv.eliminated !== null && !voters.some((v: any) => v.userId === lv.eliminated)) {
    const d = game.dead.find((x: any) => x.userId === lv.eliminated);
    voters.push({ userId: lv.eliminated, nickname: d?.nickname || `#${lv.eliminated}`, votes: 0, isOut: true });
  }

  const targetIdx = new Map<number, number>(targets.map((t: any, i: number) => [t.userId, i]));
  const votesTotal = cast.filter((c: any) => c.targetId !== null).reduce((s: number, c: any) => s + (c.weight || 1), 0);
  const hasWeight2 = cast.some((c: any) => (c.weight || 1) > 1 && c.targetId !== null);

  const ROW_H = 46;
  const ROW_GAP = 9;
  const STEP = ROW_H + ROW_GAP;
  const MID_W = 190;
  const listH = voters.length * STEP - ROW_GAP;

  const rowStyle: React.CSSProperties = {
    height: ROW_H, display: 'flex', alignItems: 'center', gap: 10,
    padding: '0 14px', borderRadius: 12, boxSizing: 'border-box',
    background: 'rgba(0,0,0,0.45)', border: '1px solid rgba(236,72,153,0.22)',
  };

  // Вердикт (только для итога)
  let verdict: React.ReactNode = null;
  if (isResult) {
    const out = game.dead.find((d: any) => d.userId === lv.eliminated);
    if (lv.eliminated !== null && out) {
      const mafiaOut = out.isMafia === true;
      verdict = (
        <div className="aul-rise" style={{
          padding: '14px 34px', borderRadius: 18, textAlign: 'center',
          background: mafiaOut ? 'rgba(20,83,45,0.5)' : 'rgba(76,5,5,0.5)',
          border: `2px solid ${mafiaOut ? '#4ade80' : '#ef4444'}`,
          boxShadow: `0 0 34px ${mafiaOut ? 'rgba(74,222,128,0.3)' : 'rgba(239,68,68,0.3)'}`,
        }}>
          <div style={{ fontSize: 30, fontWeight: 900, color: mafiaOut ? '#86efac' : '#fca5a5' }}>
            {out.nickname} покидает аул{mafiaOut ? ' — это Альмаст!' : ''}
          </div>
          {showRoles && out.roleName && (
            <div style={{ fontSize: 17, fontWeight: 800, color: mafiaOut ? '#4ade80' : '#f87171', marginTop: 2 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}><RoleIcon role={out.role} size={17} /> {out.roleName}</span>
            </div>
          )}
        </div>
      );
    } else {
      const nobody = cast.length === 0;
      verdict = (
        <div className="aul-rise" style={{
          padding: '12px 34px', borderRadius: 18, textAlign: 'center',
          background: 'rgba(69,26,3,0.5)', border: '2px solid #f59e0b',
        }}>
          <div style={{ fontSize: 27, fontWeight: 900, color: '#fcd34d' }}>
            {nobody ? 'Никто не голосовал' : 'Ничья! Аул не смог решить'}
          </div>
        </div>
      );
    }
  }

  return (
    <div className="aul-rise" style={{
      position: 'relative', zIndex: 2, flex: 1, minHeight: 0,
      display: 'flex', flexDirection: 'column', gap: 12,
      padding: 18, borderRadius: 22, boxSizing: 'border-box',
      background: 'rgba(0,0,0,0.5)', border: '2px solid rgba(236,72,153,0.35)',
      boxShadow: '0 0 40px rgba(236,72,153,0.15)',
    }}>
      {/* Шапка доски */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
        <div style={{ fontSize: 23, fontWeight: 900, color: '#ec4899', display: 'flex', alignItems: 'center', gap: 10 }}>
          <Icon name="urn" size={22} color="#ec4899" />
          {isResult ? `РАСКЛАД ГОЛОСОВ · День ${game.dayNumber}` : 'КТО ЗА КОГО · ГОЛОСОВАНИЕ'}
          {!isResult && <span style={{ width: 10, height: 10, borderRadius: '50%', background: '#ec4899', animation: 'aul-blink 1s infinite', boxShadow: '0 0 10px #ec4899' }} />}
        </div>
        <div style={{ fontSize: 16, fontWeight: 800, color: '#f9a8d4' }}>
          {isResult
            ? `${votesTotal} ${pluralVotes(votesTotal)} подано`
            : `проголосовало ${game.votedCount} из ${game.aliveCount}`}
        </div>
      </div>

      {verdict}

      {/* Доска со стрелками */}
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain' }}>
        <div style={{ display: 'grid', gridTemplateColumns: `1fr ${MID_W}px 1fr` }}>
          {/* КТО голосовал */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: ROW_GAP }}>
            {voters.map((v: any, i: number) => {
              const c = castByVoter.get(v.userId);
              const tIdx = c?.targetId !== null && c?.targetId !== undefined ? targetIdx.get(c.targetId) : undefined;
              const tColor = tIdx !== undefined ? ARROW_COLORS[tIdx % ARROW_COLORS.length] : null;
              return (
                <div key={v.userId} style={{
                  ...rowStyle,
                  opacity: v.isOut ? 0.75 : 1,
                  border: v.isOut ? '1px solid rgba(248,113,113,0.4)' : undefined,
                }}>
                  {(() => {
                    const ic = game.icons?.[v.userId];
                    return ic?.emoji ? <span style={{ fontSize: 20, lineHeight: 1 }}>{ic.emoji}</span> : null;
                  })()}
                  <span style={{ fontSize: 18, fontWeight: 800, flex: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', textDecoration: v.isOut ? 'line-through' : undefined, opacity: v.isOut ? 0.7 : 1 }}>
                    {v.nickname}
                  </span>
                  {c?.targetId !== null && c?.targetId !== undefined && (
                    <span style={{
                      fontSize: 13, fontWeight: 900, padding: '2px 9px', borderRadius: 8,
                      background: `${tColor || '#94a3b8'}2e`, color: tColor || '#94a3b8', border: `1px solid ${(tColor || '#94a3b8')}66`,
                      whiteSpace: 'nowrap',
                    }}>→ {targets[tIdx!]?.nickname}{(c.weight || 1) > 1 ? ' ×2' : ''}</span>
                  )}
                  {c && c.targetId === null && (
                    <span style={{ fontSize: 13, fontWeight: 800, padding: '2px 9px', borderRadius: 8, background: 'rgba(148,163,184,0.15)', color: '#94a3b8', border: '1px solid rgba(148,163,184,0.35)' }}>
                      воздержался
                    </span>
                  )}
                  {!c && (
                    <span style={{ fontSize: 13, fontWeight: 800, padding: '2px 9px', borderRadius: 8, background: 'rgba(236,72,153,0.12)', color: '#f9a8d4', border: '1px dashed rgba(236,72,153,0.5)', animation: isResult ? undefined : 'aul-blink 1.4s infinite' }}>
                      {isResult ? 'не голосовал' : 'думает…'}
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          {/* СТРЕЛКИ */}
          <div style={{ position: 'relative' }}>
            <svg width={MID_W} height={Math.max(1, listH)} style={{ display: 'block', position: 'absolute', top: 0, left: 0 }}>
              <defs>
                {targets.map((t: any, i: number) => (
                  <marker key={`m${i}`} id={`arrow-${i}`} markerWidth="9" markerHeight="9" refX="7" refY="4.5" orient="auto">
                    <path d="M0,0 L9,4.5 L0,9 z" fill={ARROW_COLORS[i % ARROW_COLORS.length]} />
                  </marker>
                ))}
              </defs>
              {cast.filter((c: any) => c.targetId !== null).map((c: any, ai: number) => {
                const vIdx = voters.findIndex((v: any) => v.userId === c.voterId);
                const tIdx = targetIdx.get(c.targetId);
                if (vIdx < 0 || tIdx === undefined) return null;
                const y1 = vIdx * STEP + ROW_H / 2;
                const fan = Math.max(-13, Math.min(13, (vIdx - tIdx) * 5));
                const y2 = tIdx * STEP + ROW_H / 2 + fan;
                const color = ARROW_COLORS[tIdx % ARROW_COLORS.length];
                const w2 = (c.weight || 1) > 1;
                const mid = MID_W / 2;
                return (
                  <g key={ai}>
                    <path
                      d={`M 2 ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${MID_W - 3} ${y2}`}
                      fill="none" stroke={color} strokeWidth={w2 ? 4.5 : 2.6}
                      strokeOpacity={isResult ? 0.95 : 0.85} strokeLinecap="round"
                      markerEnd={`url(#arrow-${tIdx})`}
                      style={{ filter: `drop-shadow(0 0 4px ${color}88)` }}
                    />
                    {w2 && (
                      <text x={mid - 8} y={(y1 + y2) / 2 - 6} fill="#fbbf24" fontSize="13" fontWeight="900">×2</text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>

          {/* ЗА КОГО */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: ROW_GAP }}>
            {(() => {
              const maxVotes = Math.max(0, ...targets.map((t: any) => t.votes || 0));
              return targets.map((t: any, i: number) => {
                const votes = t.votes || 0;
                const leader = !isResult && maxVotes > 0 && votes === maxVotes;
                const out = isResult && lv.eliminated === t.userId;
                const color = ARROW_COLORS[i % ARROW_COLORS.length];
                return (
                  <div key={t.userId} style={{
                    ...rowStyle,
                    background: out ? 'rgba(239,68,68,0.22)' : leader ? 'rgba(236,72,153,0.14)' : 'rgba(0,0,0,0.45)',
                    border: out ? '2px solid #ef4444' : leader ? `2px solid ${color}` : '1px solid rgba(236,72,153,0.22)',
                    justifyContent: 'space-between',
                  }}>
                    <span style={{ fontSize: 18, fontWeight: 800, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', textDecoration: out ? 'line-through' : undefined }}>
                      {t.nickname}
                    </span>
                    <span key={votes} className="aul-vote-pop" style={{
                      minWidth: 40, textAlign: 'center', padding: '3px 12px', borderRadius: 10,
                      background: votes > 0 ? (out ? '#ef4444' : color) : 'rgba(255,255,255,0.08)',
                      color: votes > 0 ? '#fff' : '#64748b', fontSize: 16, fontWeight: 900,
                    }}>
                      {votes}
                    </span>
                  </div>
                );
              });
            })()}
          </div>
        </div>
      </div>

      {/* Нижняя строка: выбывшие + подсказка тамады */}
      <div style={{ flexShrink: 0, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 14, fontSize: 15, fontWeight: 700 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', minWidth: 0 }}>
          <span style={{ color: '#f87171', display: 'inline-flex', alignItems: 'center', gap: 6 }}><Icon name="person" size={15} color="#f87171" /> Выбыли:</span>
          {game.dead.length === 0
            ? <span style={{ opacity: 0.5 }}>пока никого</span>
            : game.dead.map((d: any) => (
              <span key={d.userId} style={{ padding: '2px 10px', borderRadius: 8, background: 'rgba(127,29,29,0.35)', border: '1px solid rgba(248,113,113,0.4)', color: '#fecaca', textDecoration: 'line-through', textDecorationColor: 'rgba(248,113,113,0.5)', whiteSpace: 'nowrap' }}>
                {d.nickname}
              </span>
            ))}
        </div>
        {hasWeight2 && <span style={{ flexShrink: 0, color: '#fbbf24', fontSize: 14 }}>тамада голосует ×2</span>}
      </div>
    </div>
  );
}

/** Разбор матча: ночные шёпоты (кто кому что шепнул) и голосования дня.
 *  Автоматическая вертикальная прокрутка, пауза при наведении. */
function MatchRecapPanel({ recap }: { recap: any }) {
  if (!recap) return null;
  const blocks: any[] = [];
  const sectionTitle: React.CSSProperties = {
    fontSize: 18, fontWeight: 900, color: '#c084fc', letterSpacing: 1, marginBottom: 6,
    display: 'flex', alignItems: 'center', gap: 8,
  };
  const line: React.CSSProperties = {
    fontSize: 15.5, fontWeight: 600, padding: '4px 0 4px 10px', lineHeight: 1.45,
    borderLeft: '2px solid rgba(168,85,247,0.35)', marginBottom: 2,
  };

  (recap.nights || []).forEach((n: any) => {
    const wh = n.whispers || [];
    blocks.push(
      <div key={`n${n.dayNumber}`} style={{ marginBottom: 16 }}>
        <div style={sectionTitle}>🌙 Ночь {n.dayNumber}</div>
        {wh.length === 0 && <div style={{ ...line, opacity: 0.65 }}>Ночь прошла без шёпотов</div>}
        {wh.map((w: any, wi: number) => (
          <div key={wi} style={{ ...line, display: 'flex', alignItems: 'baseline', gap: 7, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 17 }}>{w.actorEmoji}</span>
            <span style={{ fontWeight: 800 }}>{w.actorName}</span>
            <span style={{ opacity: 0.72, fontSize: 14 }}>{w.actorRoleName}</span>
            <span style={{ opacity: 0.85 }}>{w.verb}:</span>
            <span style={{ fontWeight: 900, color: '#fcd34d' }}>{w.targetName}</span>
            {w.checkIsMafia === true && <span style={{ color: '#f87171', fontWeight: 900 }}>— Альмаст!</span>}
            {w.checkIsMafia === false && <span style={{ color: '#86efac', fontWeight: 800 }}>— горец</span>}
            {w.savedLife && <span style={{ color: '#4ade80', fontWeight: 900 }}>— и не зря!</span>}
            {w.blocked && <span style={{ opacity: 0.55 }}>— ход запутан</span>}
          </div>
        ))}
        {n.saved && (
          <div style={{ ...line, color: '#4ade80', fontWeight: 800 }}>
            🛡 Лекарь спас{n.killedName || n.killTargetName ? ` ${n.killedName || n.killTargetName}` : ' цель'}!
          </div>
        )}
        {!n.saved && n.killed !== null && (
          <div style={{ ...line, color: '#f87171', fontWeight: 800 }}>
            💀 Утром аул узнал: погиб {n.killedName}
          </div>
        )}
        {!n.saved && n.killed === null && (
          <div style={{ ...line, opacity: 0.7 }}>Ночь прошла спокойно — аул проснулся в полном составе</div>
        )}
      </div>
    );
  });

  (recap.votes || []).forEach((v: any) => {
    blocks.push(
      <div key={`v${v.dayNumber}`} style={{ marginBottom: 16 }}>
        <div style={sectionTitle}>⚖️ Голосование · День {v.dayNumber}</div>
        {(v.cast || []).map((c: any, ci: number) => (
          <div key={ci} style={{ ...line, display: 'flex', alignItems: 'baseline', gap: 7 }}>
            <span style={{ fontWeight: 800 }}>{c.voterName}</span>
            <span style={{ fontWeight: 900, color: c.targetId === null ? '#94a3b8' : '#fcd34d' }}>
              {c.targetId === null ? '— воздержался' : `→ ${c.targetName}`}
            </span>
            {c.weight > 1 && c.targetId !== null && (
              <span style={{ fontSize: 12, border: '1px solid rgba(251,191,36,0.45)', borderRadius: 6, padding: '0 6px', color: '#fbbf24', fontWeight: 800 }}>×2 тамада</span>
            )}
          </div>
        ))}
        {v.eliminated !== null ? (
          <div style={{ ...line, fontWeight: 900, color: v.eliminatedIsMafia ? '#4ade80' : '#f87171' }}>
            ☠️ {v.eliminatedName} изгнан{v.eliminatedRoleName ? ` · ${v.eliminatedRoleName}` : ''}{v.unanimous ? ' · единогласно' : ''}
          </div>
        ) : (
          <div style={{ ...line, color: '#fbbf24', fontWeight: 800 }}>⚖️ Итог: аул никого не изгнал</div>
        )}
      </div>
    );
  });

  if (blocks.length === 0) {
    return (
      <div style={{ fontSize: 15, opacity: 0.6, padding: 10 }}>
        Матч был очень коротким — событий для разбора почти нет.
      </div>
    );
  }

  const dur = Math.max(26, Math.min(150, blocks.length * 7));
  return (
    <div style={{ position: 'relative', overflow: 'hidden', height: '100%' }}>
      <style>{`
        @keyframes aul-recap-scroll { 0% { transform: translateY(0); } 100% { transform: translateY(-50%); } }
        .aul-recap-inner:hover { animation-play-state: paused; }
      `}</style>
      <div className="aul-recap-inner" style={{ animation: `aul-recap-scroll ${dur}s linear infinite` }}>
        <div>{blocks}</div>
        <div aria-hidden="true">{blocks}</div>
      </div>
    </div>
  );
}
/** Финал: ТОЛЬКО победитель, кто есть кто и лучший игрок матча.
 *  Никакого заработка — деньги/ставки/номинации остаются в телефоне. */
function WinnerOverlay({ game, matchMvp, sidebarOpen }: { game: any; matchMvp?: any; sidebarOpen?: boolean }) {
  const townWon = game.winner === 'town';
  const summary: any[] = game.statsSummary || [];
  const mvp = matchMvp || null;

  // Озвучка финала: победитель + лучший игрок матча — и ничего больше
  const finishedRef = useRef<string>('');
  useEffect(() => {
    if (!game?.settings?.voiceEnabled) return;
    if (game?.phase !== 'finished') return;
    const key = `final|${game?.dayNumber}|${game?.winner}|${mvp?.nickname || ''}`;
    if (finishedRef.current === key) return;
    finishedRef.current = key;
    const who = townWon ? 'Победил аул!' : 'Победили альмасты!';
    speak(mvp?.nickname ? `${who} Лучший игрок матча — ${mvp.nickname}!` : who, { interrupt: true });
  }, [game?.phase, game?.settings?.voiceEnabled, game?.winner, mvp?.nickname]);

  return (
    <div style={{
      position: 'fixed', top: 0, bottom: 0, left: 0, right: sidebarOpen ? 320 : 0, /* не заезжаем под правую панель ТВ */
      transition: 'right 0.35s ease',
      zIndex: 40,
      background: townWon ? 'rgba(6,40,20,0.96)' : 'rgba(16,3,3,0.97)',
      display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14,
      padding: '22px 36px 16px', overflow: 'hidden',
    }}>
      {townWon ? <Confetti /> : <FinaleRain />}

      {/* ===== Баннер победителя ===== */}
      <div className="aul-winner" style={{ textAlign: 'center', flexShrink: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 18 }}>
          <div style={{ animation: 'aul-float-soft 3s ease-in-out infinite' }}>
            <Icon name={townWon ? 'mountain' : 'dagger'} size={64} color={townWon ? '#4ade80' : '#f87171'} strokeWidth={1.4} />
          </div>
          <div style={{ fontSize: 58, fontWeight: 900, color: townWon ? '#4ade80' : '#f87171', textShadow: townWon ? '0 0 50px rgba(74,222,128,0.7)' : '0 0 50px rgba(239,68,68,0.7)' }}>
            {townWon ? 'Аул победил!' : 'Альмасты победили!'}
          </div>
        </div>
      </div>

      {/* ===== Лучший игрок матча — единственная награда на ТВ ===== */}
      {mvp?.nickname && (
        <div className="aul-rise" style={{
          display: 'flex', alignItems: 'center', gap: 20, flexShrink: 0,
          padding: '14px 40px', borderRadius: 22,
          background: 'linear-gradient(135deg, rgba(20,83,45,0.92), rgba(15,10,31,0.95))',
          border: '2px solid #4ade80',
          boxShadow: '0 0 60px rgba(74,222,128,0.35)',
        }}>
          <div style={{ animation: 'aul-float-soft 3s ease-in-out infinite', filter: 'drop-shadow(0 0 14px #4ade80)' }}>
            <Icon name="medal" size={52} color="#4ade80" />
          </div>
          <div>
            <div style={{ fontSize: 16, letterSpacing: 3, color: '#4ade80', fontWeight: 900 }}>ЛУЧШИЙ ИГРОК МАТЧА</div>
            <div style={{ fontSize: 40, fontWeight: 900, color: '#f2f4fb', lineHeight: 1.15 }}>{mvp.nickname}</div>
          </div>
          <div style={{
            padding: '8px 18px', borderRadius: 14, fontSize: 24, fontWeight: 900,
            background: 'rgba(74,222,128,0.14)', border: '1px solid rgba(74,222,128,0.5)', color: '#4ade80',
          }}>{mvp.total} б.</div>
        </div>
      )}

      {/* ===== Кто есть кто + Разбор матча ===== */}
      {(summary.length > 0 || game.recap) && (
        <div className="aul-rise" style={{
          display: 'flex', gap: 16, minHeight: 0,
          width: '100%', flex: 1,
        }}>
        {/* Левая колонка: роли всех игроков */}
        <div style={{
          borderRadius: 20, padding: '16px 24px', display: 'flex', flexDirection: 'column', minHeight: 0,
          flex: 1, minWidth: 0,
          background: 'rgba(3,7,18,0.78)', border: '2px solid rgba(34,197,94,0.4)',
          boxShadow: '0 0 40px rgba(34,197,94,0.15)',
        }}>
          <div style={{ fontSize: 20, fontWeight: 900, color: '#4ade80', letterSpacing: 2, marginBottom: 10 }}>
            КТО ЕСТЬ КТО
          </div>
          <div style={{
            display: 'flex', flexWrap: 'wrap', gap: 10, alignContent: 'flex-start',
            overflowY: 'auto', flex: 1, minHeight: 0,
          }}>
            {summary.map((p, i) => (
              <div key={p.userId} className="aul-rise" style={{
                animationDelay: `${Math.min(i * 0.05, 1.2)}s`,
                padding: '10px 16px', borderRadius: 12, minWidth: 200, flex: '1 0 200px', maxWidth: 300,
                background: p.isMafia ? 'rgba(153,27,27,0.4)' : 'rgba(22,101,52,0.35)',
                border: `2px solid ${p.isMafia ? '#ef4444' : '#22c55e'}`,
                opacity: p.survived ? 1 : 0.62,
              }}>
                <div style={{ fontSize: 18, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 8 }}>
                  <RoleIcon role={p.role} size={20} color={p.isMafia ? '#fca5a5' : '#a7f3d0'} />
                  {p.nickname}
                  {!p.survived && <span style={{ fontSize: 12, opacity: 0.75 }}>· выбыл</span>}
                </div>
                <div style={{ fontSize: 15, fontWeight: 700, color: p.isMafia ? '#fca5a5' : '#a7f3d0', marginTop: 3 }}>
                  {p.roleName}
                </div>
              </div>
            ))}
          </div>
          {/* Публичный состав матча — заполняет низ панели полезной информацией */}
          <div style={{
            flexShrink: 0, borderTop: '1px solid rgba(34,197,94,0.3)', marginTop: 10, paddingTop: 10,
            display: 'flex', justifyContent: 'center', flexWrap: 'wrap', gap: '8px 26px',
            fontSize: 15, fontWeight: 700, opacity: 0.9,
          }}>
            <span style={{ color: '#a5b4fc' }}>🌙 Ночей: {game.dayNumber}</span>
            <span style={{ color: '#fca5a5' }}>🧌 Альмастов: {summary.filter((p: any) => p.isMafia).length}</span>
            <span style={{ color: '#86efac' }}>⛰ Горцев: {summary.filter((p: any) => !p.isMafia).length}</span>
            <span style={{ color: '#fcd34d' }}>💀 Погибло: {summary.filter((p: any) => !p.survived).length}</span>
          </div>
        </div>

        {/* Правая колонка: разбор матча — шёпоты и голосования, автопрокрутка */}
        <div style={{
          borderRadius: 20, padding: '16px 20px', display: 'flex', flexDirection: 'column', minHeight: 0,
          flex: 1.1, minWidth: 0,
          background: 'rgba(3,7,18,0.78)', border: '2px solid rgba(168,85,247,0.45)',
          boxShadow: '0 0 40px rgba(168,85,247,0.12)',
        }}>
          <div style={{ fontSize: 20, fontWeight: 900, color: '#c084fc', letterSpacing: 2, marginBottom: 10, flexShrink: 0, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'nowrap', whiteSpace: 'nowrap' }}>
            🔍 РАЗБОР МАТЧА
            <span style={{ fontSize: 11, fontWeight: 700, opacity: 0.55, letterSpacing: 0.5, whiteSpace: 'nowrap' }}>убийства · голоса · шёпоты</span>
          </div>
          <div style={{ flex: 1, minHeight: 0 }}>
            <MatchRecapPanel recap={game.recap} />
          </div>
        </div>
        </div>
      )}

      {/* ===== Подсказка: как сыграть ещё раз ===== */}
      <div style={{ flexShrink: 0, fontSize: 16, opacity: 0.7, zIndex: 2 }}>
        Сыграть ещё — кнопка «Сыграть ещё» в телефоне · комната вернулась в лобби
      </div>
    </div>
  );
}

// ============================================================
//  Атмосферные слои
// ============================================================

function AmbientNight() {
  const stars = useMemo(() => Array.from({ length: 34 }, (_, i) => ({
    left: `${(i * 37) % 100}%`,
    top: `${(i * 53) % 75}%`,
    delay: `${(i % 7) * 0.4}s`,
    size: 8 + (i % 3) * 6,
  })), []);
  const clouds = useMemo(() => Array.from({ length: 4 }, (_, i) => ({
    top: `${8 + i * 14}%`,
    delay: `${i * 9}s`,
    dur: `${50 + i * 14}s`,
    scale: 1 + (i % 3) * 0.35,
  })), []);
  return (
    <div style={{ position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 0 }}>
      {stars.map((s, i) => (
        <div key={i} style={{
          position: 'absolute', left: s.left, top: s.top,
          width: s.size, height: s.size, borderRadius: '50%', background: '#e2e8f0',
          boxShadow: '0 0 8px #e2e8f0',
          animation: `aul-star ${2 + (i % 5) * 0.6}s ease-in-out ${s.delay} infinite`,
        }} />
      ))}
      {clouds.map((c, i) => (
        <div key={`c${i}`} style={{
          position: 'absolute', top: c.top, left: '-20%', width: 150, height: 46, opacity: 0.12,
          borderRadius: 46, background: '#c7d2fe',
          transform: `scale(${c.scale})`,
          animation: `aul-drift ${c.dur} linear ${c.delay} infinite`,
        }} />
      ))}
      <div style={{
        position: 'absolute', right: 70, top: 50,
        animation: 'aul-moon-float 6s ease-in-out infinite',
        filter: 'drop-shadow(0 0 40px rgba(165,180,252,0.6))',
      }}><Icon name="moon" size={104} color="#c7d2fe" strokeWidth={1.6} /></div>
      {/* светлячки у костра */}
      {Array.from({ length: 7 }, (_, i) => (
        <div key={`f${i}`} style={{
          position: 'absolute', left: `${10 + i * 12}%`, bottom: `${12 + (i % 3) * 8}%`,
          width: 6, height: 6, borderRadius: '50%',
          background: '#fbbf24', boxShadow: '0 0 12px #fbbf24',
          animation: `aul-firefly ${4 + (i % 4)}s ease-in-out ${i * 0.7}s infinite`,
        }} />
      ))}
    </div>
  );
}

function AmbientMorning() {
  return (
    <div style={{ position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 0 }}>
      <div style={{
        position: 'absolute', right: 80, top: 30, width: 260, height: 260,
        borderRadius: '50%',
        background: 'radial-gradient(circle, rgba(251,191,36,0.5), rgba(251,191,36,0) 70%)',
        animation: 'aul-pulse-soft 4s ease-in-out infinite',
      }} />
      <div style={{
        position: 'absolute', right: 130, top: 55,
        animation: 'aul-sun-rise 1.2s ease-out both, aul-float-soft 5s ease-in-out 1.2s infinite',
        filter: 'drop-shadow(0 0 50px rgba(251,191,36,0.8))',
      }}><Icon name="sun" size={116} color="#fbbf24" strokeWidth={1.5} /></div>
      {/* восходящие лучи */}
      <div style={{
        position: 'absolute', right: 20, top: -120, width: 420, height: 420,
        background: 'conic-gradient(from 0deg, rgba(251,191,36,0.12) 0deg, transparent 15deg, rgba(251,191,36,0.12) 30deg, transparent 45deg, rgba(251,191,36,0.12) 60deg, transparent 75deg, rgba(251,191,36,0.12) 90deg, transparent 105deg, rgba(251,191,36,0.12) 120deg, transparent 135deg, rgba(251,191,36,0.12) 150deg, transparent 165deg, rgba(251,191,36,0.12) 180deg, transparent 195deg, rgba(251,191,36,0.12) 210deg, transparent 225deg, rgba(251,191,36,0.12) 240deg, transparent 255deg, rgba(251,191,36,0.12) 270deg, transparent 285deg, rgba(251,191,36,0.12) 300deg, transparent 315deg, rgba(251,191,36,0.12) 330deg, transparent 345deg, rgba(251,191,36,0.12) 360deg)',
        borderRadius: '50%',
        animation: 'aul-rays 40s linear infinite',
        opacity: 0.5,
      }} />
    </div>
  );
}

function AmbientDay() {
  const clouds = Array.from({ length: 5 }, (_, i) => ({
    top: `${5 + i * 15}%`,
    delay: `${i * 7}s`,
    dur: `${60 + i * 12}s`,
    size: 60 + (i % 3) * 30,
  }));
  return (
    <div style={{ position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 0 }}>
      {clouds.map((c, i) => (
        <div key={i} style={{
          position: 'absolute', top: c.top, left: '-15%', width: c.size, height: c.size * 0.38,
          borderRadius: c.size, background: '#e2e8f0', opacity: 0.14,
          animation: `aul-drift ${c.dur} linear ${c.delay} infinite`,
        }} />
      ))}
    </div>
  );
}

/**
 * Голосование на ТВ: ЕДИНСТВЕННАЯ анимация — «дождь эмодзи», написан с нуля.
 * Старые анимации (бюллетени, пульс) полностью удалены из кода.
 * Дождь многослойный: дальний план (мелкие, медленные) и передний (крупные, быстрые),
 * каждый шар качается по ветру (sway) и медленно вращается.
 */
/**
 * Универсальный «дождь».
 *  - mode='ambient': постоянный мягкий дождь (общее обсуждение);
 *  - mode='burst'  : короткий плотный всплеск (2 волны) — ночь, речь, голос.
 * Капли: эмодзи, цветной текст (титул) или картинка (лицо Альмаста).
 */
function IconRain({ entries, mode }: { entries: RainEntry[]; mode: 'burst' | 'ambient' }) {
  const drops = useMemo(() => {
    const out: Array<{
      left: string; entry: RainEntry; size: number;
      delay: string; dur: string; sway: number; swayDur: string;
      opacity: number; front: boolean;
    }> = [];
    const list = entries.length ? entries : toEntries(['🏔️']);
    const pick = (i: number) => list[i % list.length];
    const waves = mode === 'burst' ? 2 : 1;
    const farCount = mode === 'burst' ? 20 : 14;
    const frontCount = mode === 'burst' ? 8 : 5;
    for (let w = 0; w < waves; w++) {
      for (let i = 0; i < farCount; i++) {
        const k = w * farCount + i;
        out.push({
          left: `${(k * 47 + (k % 7) * 6) % 100}%`,
          entry: pick(k),
          size: 16 + (k % 4) * 6,
          delay: `${w * 2.8 + (k % 11) * 0.45}s`,
          dur: `${4.2 + (k % 5) * 0.6}s`,
          sway: 26 + (k % 6) * 14,
          swayDur: `${2 + (k % 3) * 0.7}s`,
          opacity: 0.4 + (k % 3) * 0.12,
          front: false,
        });
      }
      for (let i = 0; i < frontCount; i++) {
        const k = w * frontCount + i;
        out.push({
          left: `${(k * 131 + 13) % 100}%`,
          entry: pick(k + 2),
          size: 42 + (k % 3) * 16,
          delay: `${w * 2.8 + (k % 6) * 0.8}s`,
          dur: `${3 + (k % 4) * 0.5}s`,
          sway: 40 + (k % 4) * 20,
          swayDur: `${1.6 + (k % 3) * 0.6}s`,
          opacity: 0.9,
          front: true,
        });
      }
    }
    return out;
  }, [entries, mode]);
  const iterations = mode === 'burst' ? 3 : 'infinite';
  return (
    <div style={{ position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 0, overflow: 'hidden' }}>
      {drops.map((d, i) => {
        const e = d.entry;
        const isImg = e.kind === 'img';
        const isText = e.kind === 'text';
        return (
          <div key={`drop${i}`} style={{
            position: 'absolute', left: d.left, top: -70,
            fontSize: d.size, opacity: d.opacity, zIndex: d.front ? 2 : 1,
            fontWeight: isText ? 900 : undefined,
            color: isText ? (e.color || '#facc15') : undefined,
            whiteSpace: 'nowrap' as const,
            textShadow: isText ? `0 0 14px ${e.color || '#facc15'}` : undefined,
            filter: isText
              ? undefined
              : (d.front
                ? 'drop-shadow(0 6px 16px rgba(0,0,0,0.75))'
                : 'drop-shadow(0 3px 8px rgba(0,0,0,0.5))'),
            animation: `aul-rain-fall ${d.dur} linear ${d.delay} ${iterations}, aul-rain-sway ${d.swayDur} ease-in-out ${d.delay} ${iterations}`,
            ['--sway' as any]: `${d.sway}px`,
          }}>{isImg
            ? <img src={e.value} alt="" style={{ width: d.size * 1.15, height: d.size * 1.15, borderRadius: '50%', objectFit: 'cover', display: 'block' }} />
            : e.value}</div>
        );
      })}
    </div>
  );
}

function AmbientVoting() {
  const drops = useMemo(() => {
    const EMOJIS = ['🗳️', '⚖️', '🔥', '😱', '🤔', '👏', '🤫', '💔', '😈', '😇', '👀', '🎭', '🏆', '💀', '🙏', '🎩'];
    const out: Array<{
      left: string; emoji: string; size: number;
      delay: string; dur: string; sway: number; swayDur: string;
      opacity: number; front: boolean;
    }> = [];
    // Дальний слой: много мелких капель
    for (let i = 0; i < 22; i++) {
      out.push({
        left: `${(i * 47 + (i % 7) * 6) % 100}%`,
        emoji: EMOJIS[(i * 5) % EMOJIS.length],
        size: 16 + (i % 4) * 6,
        delay: `${(i % 11) * 0.5}s`,
        dur: `${4.6 + (i % 5) * 0.7}s`,
        sway: 26 + (i % 6) * 14,
        swayDur: `${2 + (i % 3) * 0.7}s`,
        opacity: 0.35 + (i % 3) * 0.12,
        front: false,
      });
    }
    // Передний слой: мало крупных капель — они «летят на зрителя»
    for (let i = 0; i < 9; i++) {
      out.push({
        left: `${(i * 131 + 13) % 100}%`,
        emoji: EMOJIS[(i * 7 + 3) % EMOJIS.length],
        size: 40 + (i % 3) * 16,
        delay: `${(i % 6) * 0.9}s`,
        dur: `${3 + (i % 4) * 0.6}s`,
        sway: 40 + (i % 4) * 20,
        swayDur: `${1.6 + (i % 3) * 0.6}s`,
        opacity: 0.85,
        front: true,
      });
    }
    return out;
  }, []);
  return (
    <div style={{ position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 0, overflow: 'hidden' }}>
      {drops.map((d, i) => (
        <div key={`drop${i}`} style={{
          position: 'absolute', left: d.left, top: -70,
          fontSize: d.size, opacity: d.opacity, zIndex: d.front ? 2 : 1,
          filter: d.front
            ? 'drop-shadow(0 6px 16px rgba(0,0,0,0.75))'
            : 'drop-shadow(0 3px 8px rgba(0,0,0,0.5))',
          animation: `aul-rain-fall ${d.dur} linear ${d.delay} infinite, aul-rain-sway ${d.swayDur} ease-in-out ${d.delay} infinite`,
          ['--sway' as any]: `${d.sway}px`,
        }}>{d.emoji}</div>
      ))}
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
      animation: 'aul-mystery-in 1.2s ease-out both',
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end',
      paddingBottom: '9vh',
    }}>
      {/* Сканер-полосы — «шифровка» */}
      <div style={{
        position: 'absolute', inset: 0,
        background: 'repeating-linear-gradient(0deg, rgba(148,163,184,0.05) 0 2px, transparent 2px 7px)',
        animation: 'aul-mystery-scan 2.6s linear infinite',
      }} />
      <div style={{
        fontSize: 15, fontWeight: 800, letterSpacing: 6, color: '#64748b', marginBottom: 14,
        animation: 'aul-shimmer 2s ease-in-out infinite',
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

/** Анонс прогноза роли: «Амир: „X — Альмаст!“» */
function PredictionAccusation({ p, sidebarOpen }: { p: any; sidebarOpen?: boolean }) {
  return (
    <div key={p.id} style={{
      position: 'fixed', top: 170, right: sidebarOpen ? 384 : 64, transition: 'right 0.35s ease', zIndex: 60, pointerEvents: 'none',
      maxWidth: 470, padding: '18px 26px', borderRadius: 20,
      background: 'linear-gradient(140deg, rgba(59,7,100,0.92), rgba(24,8,47,0.95))',
      border: '2px solid #c084fc', boxShadow: '0 0 50px rgba(192,132,252,0.45)',
      animation: 'aul-accusation 0.6s cubic-bezier(0.2, 1.4, 0.4, 1) both',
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

function Confetti() {
  const pieces = useMemo(() => Array.from({ length: 46 }, (_, i) => ({
    left: `${(i * 97) % 100}%`,
    delay: `${(i % 10) * 0.16}s`,
    dur: `${2.4 + (i % 5) * 0.4}s`,
    color: ['#fbbf24', '#f59e0b', '#22d3ee', '#a855f7', '#f0abfc'][i % 5],
  })), []);
  return (
    <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 1 }}>
      {pieces.map((p, i) => (
        <div key={i} style={{
          position: 'absolute', left: p.left, top: -60, width: 12, height: 12,
          background: p.color, borderRadius: 2, transform: 'rotate(45deg)',
          boxShadow: `0 0 8px ${p.color}`, opacity: 0.9,
          animation: `aul-confetti ${p.dur} linear ${p.delay} infinite`,
        }} />
      ))}
    </div>
  );
}

/** Финал альмастов: страшный атмосферный дождь — лицо Альмаста с фото, тролли, снег, следы.
 *  Старые красные полосы-«дождь» и молнии удалены — они выглядели как царапины на экране. */
function FinaleRain() {
  const entries: RainEntry[] = useMemo(() => [
    { kind: 'img', value: ALMASTS_FACE },
    { kind: 'emoji', value: '🧌' },
    { kind: 'emoji', value: '❄️' },
    { kind: 'emoji', value: '🌑' },
    { kind: 'emoji', value: '🐾' },
    { kind: 'emoji', value: '😈' },
    { kind: 'emoji', value: '🕯️' },
  ], []);
  const drops = useMemo(() => {
    const out: Array<{ left: string; entry: RainEntry; size: number; delay: string; dur: string; sway: number; swayDur: string; opacity: number; front: boolean }> = [];
    const pick = (i: number) => entries[i % entries.length];
    // Дальний слой: много мелких, медленных
    for (let i = 0; i < 22; i++) {
      out.push({
        left: `${(i * 47 + (i % 7) * 6) % 100}%`, entry: pick(i),
        size: 18 + (i % 4) * 7,
        delay: `${(i % 11) * 0.5}s`, dur: `${5 + (i % 5) * 0.7}s`,
        sway: 26 + (i % 6) * 14, swayDur: `${2 + (i % 3) * 0.7}s`,
        opacity: 0.3 + (i % 3) * 0.1, front: false,
      });
    }
    // Передний слой: крупные, пугающие
    for (let i = 0; i < 9; i++) {
      out.push({
        left: `${(i * 131 + 13) % 100}%`, entry: pick((i * 3 + 1) % entries.length),
        size: 46 + (i % 3) * 18,
        delay: `${(i % 6) * 0.9}s`, dur: `${3.4 + (i % 4) * 0.6}s`,
        sway: 40 + (i % 4) * 20, swayDur: `${1.8 + (i % 3) * 0.6}s`,
        opacity: 0.88, front: true,
      });
    }
    return out;
  }, [entries]);
  return (
    <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 1, overflow: 'hidden' }}>
      {drops.map((d, i) => (
        <div key={`drop${i}`} style={{
          position: 'absolute', left: d.left, top: -70,
          fontSize: d.size, opacity: d.opacity, zIndex: d.front ? 2 : 1,
          filter: d.front
            ? 'drop-shadow(0 6px 16px rgba(0,0,0,0.8))'
            : 'drop-shadow(0 3px 8px rgba(0,0,0,0.55))',
          animation: `aul-rain-fall ${d.dur} linear ${d.delay} infinite, aul-rain-sway ${d.swayDur} ease-in-out ${d.delay} infinite`,
          ['--sway' as any]: `${d.sway}px`,
        }}>{d.entry.kind === 'img'
          ? <img src={d.entry.value} alt="" style={{ width: d.size * 1.15, height: d.size * 1.15, borderRadius: '50%', objectFit: 'cover', display: 'block' }} />
          : d.entry.value}</div>
      ))}
      {/* тёмная пульсирующая виньетка — жуть без «царапин» */}
      <div style={{ position: 'absolute', inset: 0, boxShadow: 'inset 0 0 22vh rgba(153,27,27,0.35)', animation: 'aul-pulse-soft 5s ease-in-out infinite' }} />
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
const GLOBAL_CSS = `
  @keyframes aul-blink { 0%, 100% { opacity: 1; } 50% { opacity: 0.25; } }
  @keyframes aul-pulse { 0%, 100% { box-shadow: 0 0 0 0 rgba(248,113,113,0.55); } 50% { box-shadow: 0 0 60px 12px rgba(248,113,113,0.55); } }
  @keyframes aul-pulse-soft { 0%, 100% { opacity: 0.6; transform: scale(1); } 50% { opacity: 1; transform: scale(1.06); } }
  @keyframes aul-rise { from { opacity: 0; transform: translateY(26px) scale(0.98); } to { opacity: 1; transform: translateY(0) scale(1); } }
  @keyframes aul-row { from { opacity: 0; transform: translateX(-16px); } to { opacity: 1; transform: translateX(0); } }
  @keyframes aul-dead-in { 0% { opacity: 0; transform: scale(0.85); filter: grayscale(0); } 100% { opacity: 1; transform: scale(1); filter: grayscale(1); } }
  @keyframes aul-vote-pop { 0% { transform: scale(0.4); opacity: 0; } 70% { transform: scale(1.25); } 100% { transform: scale(1); opacity: 1; } }
  @keyframes aul-winner { 0% { transform: scale(0.6); opacity: 0; } 60% { transform: scale(1.12); } 100% { transform: scale(1); opacity: 1; } }
  @keyframes aul-confetti { 0% { transform: translateY(-40px) rotate(0deg); opacity: 1; } 100% { transform: translateY(110vh) rotate(720deg); opacity: 0.3; } }
  @keyframes aul-glow { 0%, 100% { filter: drop-shadow(0 0 30px currentColor); } 50% { filter: drop-shadow(0 0 60px currentColor); } }
  @keyframes aul-ring-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
  @keyframes aul-shine-move { from { background-position: 200% 0; } to { background-position: -200% 0; } }
  @keyframes aul-ember-throb { 0%, 100% { transform: translateY(-50%) scale(1); opacity: 0.9; } 50% { transform: translateY(-50%) scale(1.3); opacity: 1; } }
  @keyframes aul-spark { 0% { transform: translate(0, 0); opacity: 1; } 100% { transform: translate(-14px, -26px); opacity: 0; } }
  @keyframes aul-heartbeat { 0%, 100% { transform: scale(1); } 12% { transform: scale(1.06); } 24% { transform: scale(1); } 36% { transform: scale(1.05); } 48% { transform: scale(1); } }
  @keyframes aul-float-soft { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-10px); } }
  @keyframes aul-moon-float { 0%, 100% { transform: translateY(0) rotate(-8deg); } 50% { transform: translateY(-16px) rotate(6deg); } }
  @keyframes aul-sun-rise { 0% { transform: translateY(60px) scale(0.8); opacity: 0; } 100% { transform: translateY(0) scale(1); opacity: 1; } }
  @keyframes aul-star { 0%, 100% { opacity: 0.15; } 50% { opacity: 0.9; } }
  @keyframes aul-drift { from { transform: translateX(0); } to { transform: translateX(130vw); } }
  @keyframes aul-firefly { 0%, 100% { transform: translate(0, 0); opacity: 0.2; } 25% { transform: translate(14px, -18px); opacity: 1; } 50% { transform: translate(-10px, -34px); opacity: 0.4; } 75% { transform: translate(18px, -10px); opacity: 0.9; } }
  @keyframes aul-rays { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
  @keyframes aul-rain { 0% { transform: translateY(-60px); opacity: 0; } 15% { opacity: 0.8; } 100% { transform: translateY(110vh); opacity: 0.2; } }
  @keyframes aul-ripple { 0% { transform: scale(0.8); opacity: 0.9; } 100% { transform: scale(1.5); opacity: 0; } }
  /* стили баннера фраз */
  @keyframes aul-fog { 0% { opacity: 0; transform: translateY(18px); filter: blur(6px); } 55% { opacity: 1; filter: blur(0); } 100% { opacity: 1; transform: translateY(0); } }
  @keyframes aul-spot { 0% { opacity: 0; transform: scale(0.92); box-shadow: 0 0 0 rgba(0,0,0,0); } 60% { opacity: 1; transform: scale(1.02); } 100% { opacity: 1; transform: scale(1); } }
  @keyframes aul-shake { 0% { opacity: 0; transform: translateX(0) scale(0.95); } 15% { transform: translateX(-12px); } 30% { transform: translateX(10px); } 45% { transform: translateX(-7px); } 60% { transform: translateX(5px); opacity: 1; } 100% { transform: translateX(0); opacity: 1; } }
  @keyframes aul-doom { 0% { opacity: 0; transform: scale(1.04); background-color: rgba(120,0,0,0.85); } 100% { opacity: 1; transform: scale(1); } }
  @keyframes aul-sunburst { 0% { opacity: 0; transform: scale(0.9); box-shadow: 0 0 0 rgba(251,191,36,0); } 55% { opacity: 1; box-shadow: 0 0 90px rgba(251,191,36,0.5); } 100% { opacity: 1; transform: scale(1); box-shadow: 0 0 40px rgba(251,191,36,0.25); } }
  @keyframes aul-heal { 0% { opacity: 0; transform: translateY(14px) scale(0.96); filter: brightness(1.8); } 100% { opacity: 1; transform: translateY(0) scale(1); filter: brightness(1); } }
  @keyframes aul-flash { 0% { opacity: 0; filter: brightness(2.4); } 25% { opacity: 1; filter: brightness(1.6); } 45% { filter: brightness(1); } 100% { opacity: 1; } }
  @keyframes aul-shimmer { 0%, 100% { opacity: 1; } 50% { opacity: 0.55; } }
  /* Тёмный субтитр утра */
  @keyframes aul-mystery { 0% { opacity: 0; transform: translateY(20px); filter: blur(8px) brightness(0.4); } 60% { filter: blur(2px) brightness(0.9); } 100% { opacity: 1; transform: translateY(0); filter: blur(0) brightness(1); } }
  @keyframes aul-mystery-in { from { opacity: 0; } to { opacity: 1; } }
  @keyframes aul-mystery-scan { from { transform: translateY(-40px); } to { transform: translateY(40px); } }
  /* Дождь эмодзи на голосовании — единственная анимация голосования, с нуля */
  @keyframes aul-rain-fall {
    0% { transform: translateY(-80px) rotate(-10deg); opacity: 0; }
    7% { opacity: 0.9; }
    55% { transform: translateY(58vh) rotate(14deg); }
    88% { opacity: 0.7; }
    100% { transform: translateY(114vh) rotate(-8deg); opacity: 0; }
  }
  @keyframes aul-rain-sway {
    0% { margin-left: calc(var(--sway, 30px) * -0.6); }
    50% { margin-left: var(--sway, 30px); }
    100% { margin-left: calc(var(--sway, 30px) * -0.6); }
  }
  /* Анонс прогноза роли */
  @keyframes aul-accusation { 0% { opacity: 0; transform: translateX(70px) scale(0.9); } 60% { transform: translateX(-6px) scale(1.03); } 100% { opacity: 1; transform: translateX(0) scale(1); } }
  /* переходы фаз */
  @keyframes aul-tr-night { 0% { opacity: 0; } 25% { opacity: 1; } 70% { opacity: 1; } 100% { opacity: 0; } }
  @keyframes aul-tr-morning { 0% { opacity: 0; filter: brightness(2.2); } 20% { opacity: 1; filter: brightness(1.4); } 70% { opacity: 1; filter: brightness(1); } 100% { opacity: 0; } }
  @keyframes aul-tr-day { 0% { opacity: 0; } 20% { opacity: 1; } 70% { opacity: 1; } 100% { opacity: 0; } }
  @keyframes aul-tr-voting { 0% { opacity: 0; transform: scale(1.1); } 25% { opacity: 1; transform: scale(1); } 70% { opacity: 1; } 100% { opacity: 0; } }
  @keyframes aul-tr-icon { 0% { transform: scale(0.3) rotate(-30deg); opacity: 0; } 35% { transform: scale(1.2) rotate(6deg); opacity: 1; } 55% { transform: scale(1) rotate(0deg); } 85% { transform: scale(1.06); opacity: 1; } 100% { transform: scale(1.4); opacity: 0; } }
  .aul-anim-row { animation: aul-row 0.4s ease-out both; }
`;
