import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { speak } from './speech';
import { useServerCountdown, formatCountdown } from './useServerCountdown';
import { Icon, RoleIcon } from './icons';
import yetiUrl from './assets/almasts_yeti.png';

// Лицо Альмаста — картинка с горного фото (страшный снежный человек).
// Используется ночью: карточка хода и «дождь» альмастов.
const ALMASTS_FACE = yetiUrl;

// ============================================================
//  ТВ-ЭКРАН «Тайна горного аула» — главное игровое поле.
//  Три смысловые зоны: шапка (фаза + день + таймер), центр (главное
//  сообщение фазы), низ (игроки). Второстепенное — компактной полосой
//  и только когда есть содержимое.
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

// vmin-масштаб: значения заданы для 1920×1080 (1vmin = 10.8px); на 1280×720
// всё пропорционально меньше (0.667×) — экран 720p помещается целиком.
const v = (px: number): string => `${(px / 10.8).toFixed(3)}vmin`;
// Типографика: заголовки и имена — Philosopher, всё остальное и цифры — Golos Text
const FONT_DISPLAY = 'var(--tv-font-display)';
const FONT_BODY = 'var(--tv-font-body)';
/** «Всплеск» дождя — не чаще одного раза в 3 с */
const BURST_MIN_INTERVAL_MS = 3000;
/** Ночь: заголовок стадии — имя РОЛИ (никогда не игроки: имя = раскрытие роли) */
const NIGHT_STAGE_TITLE: Record<string, string> = {
  mafia: 'Ход альмастов', doctor: 'Ход лекаря', commissar: 'Ход следопыта', mistress: 'Ход заговорщика',
};

// Уникальный стиль баннера под каждую категорию фразы. Анимация появления —
// только мягкая (подъём / из тумана / проявление), без мигания.
const PHRASE_STYLES: Record<string, PhraseStyle> = {
  reveal_start: { color: '#c4b5fd', border: '#a855f7', bg: 'rgba(46,16,101,0.55)', anim: 'aul-rise', icon: 'cards' },
  stage_mafia: { color: '#fca5a5', border: '#dc2626', bg: 'rgba(80,7,7,0.6)', anim: 'aul-spot', icon: 'snowman' },
  stage_doctor: { color: '#86efac', border: '#16a34a', bg: 'rgba(5,46,22,0.55)', anim: 'aul-spot', icon: 'jug' },
  stage_commissar: { color: '#7dd3fc', border: '#0284c7', bg: 'rgba(12,41,82,0.55)', anim: 'aul-spot', icon: 'eagle' },
  stage_mistress: { color: '#f0abfc', border: '#c026d3', bg: 'rgba(59,7,100,0.55)', anim: 'aul-spot', icon: 'hood' },
  night_fall: { color: '#a5b4fc', border: '#4338ca', bg: 'rgba(23,23,60,0.65)', anim: 'aul-fog', icon: 'moon' },
  night_last_call: { color: '#fbbf24', border: '#d97706', bg: 'rgba(69,26,3,0.65)', anim: 'aul-rise', icon: 'flame' },
  night_silent: { color: '#94a3b8', border: '#475569', bg: 'rgba(15,23,42,0.6)', anim: 'aul-rise', icon: 'moon' },
  night_peaceful: { color: '#fde68a', border: '#f59e0b', bg: 'rgba(69,46,3,0.5)', anim: 'aul-rise', icon: 'sun' },
  night_healed_only: { color: '#6ee7b7', border: '#10b981', bg: 'rgba(6,52,40,0.55)', anim: 'aul-rise', icon: 'jug' },
  night_mystery: { color: '#94a3b8', border: '#334155', bg: 'rgba(2,6,23,0.85)', anim: 'aul-fog', icon: 'moon' },
  night_death: { color: '#fca5a5', border: '#b91c1c', bg: 'rgba(76,5,5,0.7)', anim: 'aul-rise', icon: 'dagger' },
  day_start: { color: '#67e8f9', border: '#0891b2', bg: 'rgba(8,47,73,0.55)', anim: 'aul-rise', icon: 'chat' },
  speeches_start: { color: '#e9d5ff', border: '#9333ea', bg: 'rgba(59,7,100,0.55)', anim: 'aul-rise', icon: 'scroll' },
  speech_next: { color: '#e9d5ff', border: '#9333ea', bg: 'rgba(59,7,100,0.55)', anim: 'aul-rise', icon: 'scroll' },
  speech_last: { color: '#f5d0fe', border: '#a21caf', bg: 'rgba(70,4,90,0.6)', anim: 'aul-spot', icon: 'scroll' },
  speeches_end: { color: '#67e8f9', border: '#0891b2', bg: 'rgba(8,47,73,0.55)', anim: 'aul-rise', icon: 'chat' },
  voting_start: { color: '#f9a8d4', border: '#db2777', bg: 'rgba(83,7,55,0.6)', anim: 'aul-rise', icon: 'urn' },
  vote_eliminated_mafia: { color: '#86efac', border: '#16a34a', bg: 'rgba(5,46,22,0.6)', anim: 'aul-rise', icon: 'trophy' },
  vote_eliminated_town: { color: '#cbd5e1', border: '#64748b', bg: 'rgba(30,41,59,0.65)', anim: 'aul-rise', icon: 'path' },
  vote_eliminated_neutral: { color: '#e2e8f0', border: '#64748b', bg: 'rgba(30,41,59,0.6)', anim: 'aul-rise', icon: 'path' },
  vote_tie: { color: '#fcd34d', border: '#d97706', bg: 'rgba(69,46,3,0.55)', anim: 'aul-rise', icon: 'scales' },
  vote_none: { color: '#cbd5e1', border: '#64748b', bg: 'rgba(30,41,59,0.6)', anim: 'aul-rise', icon: 'moon' },
  game_over_town: { color: '#fcd34d', border: '#eab308', bg: 'rgba(59,46,3,0.5)', anim: 'aul-rise', icon: 'trophy' },
  game_over_mafia: { color: '#fca5a5', border: '#991b1b', bg: 'rgba(50,5,5,0.7)', anim: 'aul-rise', icon: 'dagger' },
};

const PHASE_FALLBACK_STYLE: Record<string, string> = {
  reveal: 'aul-rise', night: 'aul-fog', morning: 'aul-rise',
  speeches: 'aul-rise', day: 'aul-rise', voting: 'aul-rise',
  vote_result: 'aul-rise', finished: 'aul-rise',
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

/** Вердикт голосования — крупный заголовок центра в итогах */
function voteVerdict(game: any, showRoles: boolean): { title: string; sub?: string; tone: 'good' | 'bad' | 'neutral' } {
  const lv = game.lastVote;
  if (!lv) return { title: 'Итог голосования', tone: 'neutral' };
  if (lv.eliminated !== null && lv.eliminated !== undefined) {
    const out = game.dead.find((d: any) => d.userId === lv.eliminated);
    const mafiaOut = out?.isMafia === true;
    return {
      title: `${out?.nickname || ''} покидает аул${mafiaOut ? ' — это Альмаст!' : ''}`,
      sub: showRoles && out?.roleName ? out.roleName : undefined,
      tone: mafiaOut ? 'good' : 'bad',
    };
  }
  return { title: (game.votesCast || []).length === 0 ? 'Никто не голосовал' : 'Ничья! Аул не смог решить', tone: 'neutral' };
}

export function MountainAulGameScreen({ room, game, predictionBanner, matchMvp, sidebarOpen }: { room: any; game: any; predictionBanner?: any; matchMvp?: any; sidebarOpen?: boolean }) {
  const [tick, setTick] = useState(0); // ротация имён отставших
  const spokenRef = useRef<string>('');
  // Таймер фазы — по часам СЕРВЕРА (сервер шлёт serverNow и phaseEndsAt в game:public).
  // ТВ и телефоны считают на одной сетке и показывают одно и то же число.
  const countdown = useServerCountdown(game, game?.phaseTotalSeconds ?? phaseTotalSeconds(game));
  const secondsLeft = countdown.seconds;

  useEffect(() => {
    const t = setInterval(() => setTick(vv => vv + 1), 2000);
    return () => clearInterval(t);
  }, []);

  // Часы сервера — для сравнения с серверскими метками (revealAt «тёмного субтитра» утра)
  const serverClockRef = useRef<{ at: number; serverNow: number } | null>(null);
  if (typeof game?.serverNow === 'number' && serverClockRef.current?.serverNow !== game.serverNow) {
    serverClockRef.current = { at: performance.now(), serverNow: game.serverNow };
  }
  const serverNowMs = serverClockRef.current
    ? serverClockRef.current.serverNow + (performance.now() - serverClockRef.current.at)
    : Date.now();

  // ============================================================
  //  «ДОЖДЬ» ИЗ ЭМОЦИЙ/АВАТАРОК/ТИТУЛОВ — реакция на действия игроков.
  //  Ночь: иконка ТЕКУЩЕЙ РОЛИ (никогда не вещи игрока — иначе раскрытие).
  //  День: то, что игрок купил и экипировал в магазине — набор эмоций,
  //  аватарка и титул (титул падает цветным текстом). Без покупки — нейтральные.
  //  Дождь незаметен для чтения: мало элементов, мелкие, полупрозрачные,
  //  только у кромок экрана и под контентом; «всплеск» — не чаще раза в 3 с.
  // ============================================================
  const [rain, setRain] = useState<{ id: number; entries: RainEntry[]; mode: 'burst' | 'ambient' } | null>(null);
  const lastBurstRef = useRef(0);
  const fireBurst = (entries: RainEntry[]) => {
    const t = Date.now();
    if (t - lastBurstRef.current < BURST_MIN_INTERVAL_MS) return;
    lastBurstRef.current = t;
    setRain({ id: t, entries, mode: 'burst' });
  };

  // Что падает из магазина: набор эмоций + эмодзи-аватарка + титул игрока
  const playerRainEntries = (uid: number): RainEntry[] => {
    const r = game?.rain?.[uid];
    if (!r) return [];
    const out: RainEntry[] = [];
    for (const e of (r.emojis || []).slice(0, 6)) out.push({ kind: 'emoji', value: e });
    for (const t of (r.texts || []).slice(0, 2)) out.push({ kind: 'text', value: t.text, color: t.color || '#facc15' });
    return out;
  };

  // Новая ночная стадия → короткий всплеск образа роли («ходит Лекарь» и т.д.).
  const nightStageKeyRef = useRef<string>('');
  useEffect(() => {
    const st = game?.nightStage;
    if (game?.phase === 'night' && st) {
      const key = `${game.dayNumber}|${st.role}|${st.stageNumber}`;
      if (nightStageKeyRef.current !== key) {
        nightStageKeyRef.current = key;
        fireBurst(nightRainEntries(st.role, st.emoji));
      }
    }
  }, [game?.phase, game?.dayNumber, game?.nightStage?.role, game?.nightStage?.stageNumber]);

  // Кто-то из роли сделал выбор ночью → короткий всплеск образа роли (БЕЗ имён)
  const nightPendingRef = useRef<number>(-1);
  useEffect(() => {
    if (game?.phase !== 'night' || !game?.nightStage) { nightPendingRef.current = -1; return; }
    const pc = game.nightStage.pendingCount ?? 0;
    if (nightPendingRef.current >= 0 && pc < nightPendingRef.current) {
      fireBurst(nightRainEntries(game.nightStage.role, game.nightStage.emoji));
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
        fireBurst(entries.length ? entries : toEntries(DEFAULT_SPEECH_EMOJIS));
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
            fireBurst(entries.length ? entries : toEntries(['⚖️', '🗳️']));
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

  const timePct = countdown.fraction;
  const danger = secondsLeft <= 10;
  const timeStr = formatCountdown(secondsLeft);

  const pm = phaseMeta(game);
  const ps = phraseStyle(game.phraseCategory, game.phase);
  const isNight = game.phase === 'night';
  const isMorning = game.phase === 'morning';
  const showRoles = game.settings?.showDeadRole !== false;
  const isVotingPhase = game.phase === 'voting' || game.phase === 'vote_result';
  const sideW = sidebarOpen ? 424 : 0;
  const timerColor = danger ? '#f87171' : pm.color;

  // ─── Заголовок центра: главное слово фазы (крупно, Philosopher) ───
  let heading: ReactNode = pm.name;
  let headingIcon: string = ps.icon;
  let headingColor = pm.color;
  if (game.phase === 'reveal') {
    heading = 'Карты розданы';
  } else if (game.phase === 'night' && game.nightStage) {
    heading = NIGHT_STAGE_TITLE[game.nightStage.role] || `Ходит: ${game.nightStage.roleName}`;
    headingIcon = game.nightStage.icon || ps.icon;
    headingColor = ps.color;
  } else if (game.phase === 'morning') {
    heading = 'Утро в ауле';
  } else if (game.phase === 'day') {
    heading = 'Общее обсуждение';
  } else if (game.phase === 'voting') {
    heading = 'Кто за кого?';
  } else if (game.phase === 'vote_result') {
    const vd = voteVerdict(game, showRoles);
    heading = vd.title;
    headingColor = vd.tone === 'good' ? '#86efac' : vd.tone === 'bad' ? '#fca5a5' : '#fcd34d';
  }

  // ─── Второстепенная полоса: хроника (2 строки) и выбывшие — только когда есть ───
  const chronicleLines = (game.log || []).slice(0, 2);
  const hasStrip = chronicleLines.length > 0 || game.dead.length > 0;

  return (
    <div style={{
      height: '100vh', boxSizing: 'border-box', background: pm.bg, color: '#f1f5f9',
      // снизу отступ больше: там служебные кнопки Тема/Голос/Табло — плитки их не касаются
      padding: `${v(32)} ${v(64)} ${v(52)}`, display: 'flex', flexDirection: 'column', gap: v(40),
      fontFamily: FONT_BODY,
      position: 'relative', overflow: 'hidden',
    }}>
      <style>{GLOBAL_CSS}</style>

      {/* ===== Атмосферные слои (статичные, под контентом) ===== */}
      {isNight && <AmbientNight />}
      {isMorning && <AmbientMorning />}
      {game.phase === 'day' && <AmbientDay />}
      {game.phase === 'day' && <IconRain entries={toEntries(DAY_AMBIENT_EMOJIS)} mode="ambient" />}
      {game.phase === 'voting' && <AmbientVoting />}
      {rain && <IconRain key={rain.id} entries={rain.entries} mode={rain.mode} />}
      <VillageSilhouette tint={pm.color} />

      {/* ===== Анонс прогноза роли («Амир: „X — Альмаст!“») ===== */}
      {predictionBanner && <PredictionAccusation p={predictionBanner} sidebarOpen={sidebarOpen} sideW={sideW} />}

      {/* ===== Тёмный субтитр утра: имя погибшего ещё НИКТО не знает ===== */}
      {game.phase === 'morning' && game.morningReveal && serverNowMs < game.morningReveal.revealAt && (
        <MorningMystery revealAt={game.morningReveal.revealAt} count={game.morningReveal.count} now={serverNowMs} />
      )}

      {/* ===== ЗОНА А. Шапка: фаза + день + ОДИН таймер (в финале скрыта за оверлеем) ===== */}
      {game.phase !== 'finished' && <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: v(40), zIndex: 2, flexShrink: 0 }}>
        <div className="aul-rise" style={{ display: 'flex', alignItems: 'center', gap: v(24), minWidth: 0 }}>
          <Icon name={pm.icon as any} size={96} color={pm.color} strokeWidth={1.5} style={{ width: v(80), height: v(80), flexShrink: 0 }} />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontFamily: FONT_DISPLAY, fontSize: v(72), fontWeight: 700, letterSpacing: 2, color: pm.color, lineHeight: 1.15, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {pm.name}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: v(28), marginTop: v(8), fontSize: 28, flexWrap: 'wrap' }}>
              <Chip>Тайна горного аула</Chip>
              <Chip accent="#facc15">комната {room.joinCode}</Chip>
              {game.dayNumber > 0 && <Chip accent={pm.color}>{pm.dayLabel}</Chip>}
              <StatChip color="#4ade80" icon={<Icon name="person" size={22} color="#4ade80" />} label="Живых" value={game.aliveCount} />
              {game.dead.length > 0 && (
                <StatChip color="#f87171" icon={<Icon name="person" size={22} color="#f87171" style={{ opacity: 0.6 }} />} label="Выбыло" value={game.dead.length} />
              )}
              {game.phase === 'night' && game.nightStage && (
                <StatChip color="#a5b4fc" icon={<RoleIcon role={game.nightStage.role} size={22} color="#a5b4fc" />} label="Стадия" value={`${game.nightStage.stageNumber} из ${game.nightStage.totalStages}`} />
              )}
            </div>
          </div>
        </div>

        <TimerRing
          timeStr={timeStr}
          pct={timePct}
          color={timerColor}
          danger={danger}
        />
      </div>}

      {/* ===== ЗОНА Б. Центр: главное сообщение фазы ===== */}
      {game.phase !== 'finished' && <div style={{ flex: isVotingPhase ? '0 0 auto' : '1 1 auto', minHeight: 0, display: 'flex', flexDirection: 'column', alignItems: 'stretch', justifyContent: 'center', gap: v(24), zIndex: 2, overflow: 'hidden' }}>

        {/* Заголовок фазы (для выступлений его рисует SpeechPanel) */}
        {game.phase !== 'speeches' && game.phase !== 'finished' && (
          <div key={`${game.phase}-${game.nightStage?.role || ''}-${game.lastVote?.eliminated ?? ''}`} className={ps.anim} style={{
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: v(20), minWidth: 0,
          }}>
            <Icon name={headingIcon as any} size={64} color={headingColor} strokeWidth={1.5} style={{ width: v(60), height: v(60), flexShrink: 0 }} />
            <div style={{ fontFamily: FONT_DISPLAY, fontSize: v(84), fontWeight: 700, color: headingColor, lineHeight: 1.15, textAlign: 'center', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>
              {heading}
            </div>
          </div>
        )}

        {game.phase === 'speeches' && game.speech && <SpeechPanel game={game} />}

        {/* Фраза ведущего — максимум 2 строки */}
        {(
          <div key={game.phraseSeq ?? game.phrase} className={ps.anim} style={{
            position: 'relative', alignSelf: 'center', maxWidth: '100%', overflow: 'hidden',
            padding: `${v(18)} ${v(40)}`, borderRadius: 20,
            background: ps.bg, border: `1px solid ${ps.border}`,
            color: ps.color, fontSize: v(40), fontWeight: 500, textAlign: 'center', lineHeight: 1.35,
            display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical',
          }}>
            {game.phrase}
          </div>
        )}

        {/* Специфичные панели фаз: прогресс стадии / ознакомления */}
        {game.phase === 'reveal' && game.ack && <RevealPanel game={game} secondsLeft={secondsLeft} />}
        {game.phase === 'night' && game.nightStage && <NightPanel game={game} />}

        {/* ===== Предупреждение отставшим (голосование, только последние 10 с таймера) ===== */}
        {game.phase !== 'reveal' && warning && game.phase === 'voting' && rotateName && (
          <div key={rotateName} className="aul-warn" style={{
            position: 'relative', zIndex: 2, alignSelf: 'center',
            padding: `${v(14)} ${v(36)}`, borderRadius: 20, textAlign: 'center',
            background: 'rgba(127,29,29,0.7)', border: '1.5px solid #f87171',
          }}>
            <div style={{ fontSize: v(36), fontWeight: 700, color: '#fca5a5' }}>
              {rotateName}, пожалуйста, сделайте свой выбор!
            </div>
            <div style={{ fontSize: 22, opacity: 0.9, marginTop: 4 }}>
              Ещё выбирают: {waitingNames.join(', ')} · осталось {secondsLeft}с
            </div>
          </div>
        )}

        {/* ===== Ночное предупреждение — БЕЗ имён (имя раскрыло бы роль) ===== */}
        {game.phase === 'night' && game.nightStage && warning && (
          <div className="aul-warn" style={{
            position: 'relative', zIndex: 2, alignSelf: 'center',
            padding: `${v(14)} ${v(36)}`, borderRadius: 20, textAlign: 'center',
            background: 'rgba(127,29,29,0.7)', border: '1.5px solid #f87171',
          }}>
            <div style={{ fontSize: v(36), fontWeight: 700, color: '#fca5a5' }}>
              {game.nightStage.roleName}, время истекает!
            </div>
            <div style={{ fontSize: 22, opacity: 0.9, marginTop: 4 }}>
              Осталось: {secondsLeft}с
            </div>
          </div>
        )}
      </div>}

      {/* ===== Второстепенная полоса: хроника и выбывшие (1–2 строки, только с содержимым) ===== */}
      {hasStrip && game.phase !== 'finished' && !isVotingPhase && (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: v(32), zIndex: 2, flexShrink: 0, minHeight: 30 }}>
          <Chronicle game={game} />
          {game.dead.length > 0 && (
            <div style={{ fontSize: 22, opacity: 0.8, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', flexShrink: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ color: '#f87171', display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}><Icon name="person" size={18} color="#f87171" /> Выбыли:</span>
              {game.dead.map((d: any) => (
                <span key={d.userId} style={{ textDecoration: 'line-through', textDecorationColor: 'rgba(248,113,113,0.6)' }}>
                  {d.nickname}{showRoles && d.roleName ? ` (${d.roleName})` : ''}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ===== ЗОНА В. Низ: игроки (голосование — доска «кто за кого») ===== */}
      {game.phase !== 'finished' && (
        <div style={{ flex: 1, minHeight: 0, zIndex: 2, display: 'flex' }}>
          {isVotingPhase
            ? <VoteBoard game={game} showRoles={showRoles} />
            : <PlayersBoard game={game} showRoles={showRoles} color={pm.color} />}
        </div>
      )}

      {/* ===== Финал ===== */}
      {game.phase === 'finished' && (
        <WinnerOverlay game={game} matchMvp={matchMvp} sidebarOpen={sidebarOpen} />
      )}
    </div>
  );
}

// ============================================================
//  Вспомогательные компоненты
// ============================================================

/** vmin в пикселях — для SVG-размеров, которым нужны числа, а не CSS-строки */
function useVminPx(): number {
  const calc = () => Math.min(window.innerWidth, window.innerHeight) / 100;
  const [u, setU] = useState(calc);
  useEffect(() => {
    const on = () => setU(calc());
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return u;
}
/** Размер в px по vmin-масштабу (значение задано для 1080p) */
const vp = (u: number, px: number): number => Math.round((px / 10.8) * u);

function phaseMeta(game: any) {
  const meta: Record<string, { name: string; icon: string; color: string; bg: string; dayLabel: string }> = {
    reveal: { name: 'Знакомство с ролями', icon: 'cards', color: '#c084fc', bg: 'radial-gradient(circle at 50% 30%, #2e1065, #070912)', dayLabel: 'Карты розданы' },
    night: { name: `Ночь ${game.dayNumber}`, icon: 'moon', color: '#a5b4fc', bg: 'radial-gradient(circle at 50% 30%, #1e1b4b, #030712)', dayLabel: `Ночь ${game.dayNumber}` },
    morning: { name: `Утро ${game.dayNumber}`, icon: 'sun', color: '#fbbf24', bg: 'radial-gradient(circle at 50% 30%, #78350f, #070912)', dayLabel: `День ${game.dayNumber}` },
    speeches: { name: 'Выступления', icon: 'scroll', color: '#d8b4fe', bg: 'radial-gradient(circle at 50% 30%, #4a1d96, #070912)', dayLabel: `День ${game.dayNumber}` },
    day: { name: 'Обсуждение', icon: 'chat', color: '#67e8f9', bg: 'radial-gradient(circle at 50% 30%, #0c4a6e, #070912)', dayLabel: `День ${game.dayNumber}` },
    voting: { name: 'Голосование', icon: 'urn', color: '#f9a8d4', bg: 'radial-gradient(circle at 50% 30%, #831843, #070912)', dayLabel: `День ${game.dayNumber}` },
    vote_result: { name: 'Итог голосования', icon: 'scales', color: '#fca5a5', bg: 'radial-gradient(circle at 50% 30%, #7f1d1d, #070912)', dayLabel: `День ${game.dayNumber}` },
    finished: { name: 'Игра завершена', icon: 'trophy', color: '#4ade80', bg: 'radial-gradient(circle at 50% 30%, #14532d, #070912)', dayLabel: 'Финал' },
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

/** Красивый формат времени: 65с → «1:05», 7с → «7с» (тот же, что на телефоне) */
function fmtTime(secondsLeft: number): string {
  return formatCountdown(secondsLeft);
}

function Chip({ children, accent }: { children: any; accent?: string }) {
  return (
    <span style={{
      fontSize: 28, fontWeight: 500, whiteSpace: 'nowrap',
      color: accent || 'var(--tv-text, #f1f5f9)', opacity: accent ? 0.9 : 0.8,
    }}>{children}</span>
  );
}

/** Компактный счётчик в шапке («Живых: 8») — без свечения и пульсации */
function StatChip({ icon, label, value, color }: any) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 28, fontWeight: 500, color: '#e2e8f0', whiteSpace: 'nowrap' }}>
      <span style={{ display: 'inline-flex' }}>{icon}</span>
      <span style={{ opacity: 0.8 }}>{label}:</span>
      <b style={{ color, fontWeight: 700 }}>{value}</b>
    </span>
  );
}

/** Таймер фазы — ОДИН на экране: крупные табличные цифры (Golos Text) и тонкая полоса
 *  прогресса под ними. Пульс — только в последние 10 секунд. */
function TimerRing({ timeStr, pct, color, danger }: { timeStr: string; pct: number; color: string; danger: boolean }) {
  return (
    <div className={danger ? 'aul-heartbeat' : ''} style={{
      position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: v(8),
      padding: `${v(8)} ${v(28)}`, borderRadius: 20, flexShrink: 0,
      background: 'rgba(0,0,0,0.35)', border: '1px solid rgba(255,255,255,0.12)',
      boxSizing: 'border-box', zIndex: 2,
    }}>
      <div className="tv-num" style={{
        fontFamily: FONT_BODY, fontSize: v(112), fontWeight: 700, color,
        fontVariantNumeric: 'tabular-nums', lineHeight: 1, whiteSpace: 'nowrap',
        letterSpacing: v(2),
      }}>{timeStr}</div>
      <TimeFuse pct={pct} color={color} danger={danger} />
    </div>
  );
}

/** Горящий шнур времени — тонкая полоса прогресса под цифрами таймера:
 *  догорает к нулю. Без искр и уголька — только спокойная полоса. */
function TimeFuse({ pct, color, danger }: { pct: number; color: string; danger: boolean }) {
  const head = Math.max(0, Math.min(1, pct)) * 100; // полоса сокращается слева направо
  return (
    <div style={{ position: 'relative', width: '100%', minWidth: v(240), padding: 0 }}>
      <div style={{
        position: 'relative', height: 6, borderRadius: 3,
        background: 'rgba(255,255,255,0.12)',
        overflow: 'hidden',
      }}>
        {/* несгоревшая часть */}
        <div style={{
          position: 'absolute', left: 0, top: 0, bottom: 0,
          width: `${head}%`,
          transition: 'width 0.4s linear',
        }}>
          <div style={{
            position: 'absolute', inset: 0,
            background: danger ? '#fbbf24' : color,
            opacity: 0.9,
          }} />
        </div>
        {/* деления-четверти */}
        {[25, 50, 75].map(q => (
          <div key={q} style={{
            position: 'absolute', left: `${q}%`, top: 0, bottom: 0, width: 1,
            background: 'rgba(0,0,0,0.35)',
          }} />
        ))}
      </div>
    </div>
  );
}

/** (Фуллскрин-переход с большой иконкой в центре экрана УБРАН — он закрывал игру) */

/** Ознакомление с ролями: счёт «ознакомились X из Y» + тонкий прогресс.
 *  Имена готовых/ждущих — метками на плитках игроков внизу. */
function RevealPanel({ game, secondsLeft }: any) {
  const ack = game.ack;
  const done = ack.waiting.length === 0;
  const warn = !done && secondsLeft <= 10;
  const pctDone = (ack.readyCount / Math.max(1, ack.totalCount)) * 100;
  return (
    <div className="aul-rise" style={{
      position: 'relative', zIndex: 2, alignSelf: 'center', boxSizing: 'border-box',
      width: `min(100%, ${v(960)})`,
      padding: `${v(16)} ${v(32)}`, borderRadius: 20,
      background: 'rgba(0,0,0,0.4)',
      border: `1px solid ${done ? 'rgba(74,222,128,0.5)' : warn ? '#f87171' : 'rgba(250,204,21,0.45)'}`,
      display: 'flex', flexDirection: 'column', gap: v(12), overflow: 'hidden',
    }}>
      <div style={{ fontSize: v(36), fontWeight: 700, color: done ? '#4ade80' : warn ? '#f87171' : '#fbbf24', textAlign: 'center' }}>
        {done ? 'Все ознакомились — начинаем!' : `Ознакомились: ${ack.readyCount} из ${ack.totalCount}`}
      </div>
      {!done && (
        <div style={{ width: '100%', height: v(12), borderRadius: 6, overflow: 'hidden', background: 'rgba(255,255,255,0.1)' }}>
          <div style={{
            height: '100%', width: `${pctDone}%`,
            background: warn ? '#f87171' : '#fbbf24',
            transition: 'width 0.4s ease',
          }} />
        </div>
      )}
    </div>
  );
}

/** Ночь: кто ходит — роль, номер стадии и сколько ещё не выбрали (без имён) */
function NightPanel({ game }: any) {
  const st = game.nightStage;
  const dots = Array.from({ length: st.totalStages }, (_, i) => i);
  const style = phraseStyle('stage_' + st.role, 'night');
  return (
    <div key={`${st.role}-${st.stageNumber}`} className="aul-rise" style={{
      position: 'relative', zIndex: 2, alignSelf: 'center', boxSizing: 'border-box',
      maxWidth: '100%', width: `min(100%, ${v(1040)})`,
      padding: `${v(14)} ${v(28)}`, borderRadius: 20,
      background: 'rgba(0,0,0,0.4)',
      border: `1px solid ${style.border}`,
      display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: v(24),
      overflow: 'hidden',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: v(20), minWidth: 0 }}>
        {st.role === 'mafia'
          ? <img src={ALMASTS_FACE} alt="" style={{ width: v(56), height: v(56), borderRadius: '50%', objectFit: 'cover', display: 'block', flexShrink: 0 } as CSSProperties} />
          : <RoleIcon role={st.role} size={56} color={style.color} style={{ width: v(56), height: v(56), flexShrink: 0 } as CSSProperties} />}
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 28, opacity: 0.9, whiteSpace: 'nowrap' }}>
            {st.roleName} · стадия {st.stageNumber} из {st.totalStages}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 10 }}>
            {dots.map(i => (
              <div key={i} style={{
                width: v(34), height: 6, borderRadius: 3,
                background: i === st.stageNumber - 1 ? style.color : i < st.stageNumber - 1 ? `${style.color}88` : 'rgba(255,255,255,0.18)',
                transition: 'background 0.4s ease',
              }} />
            ))}
          </div>
          {/* Совместное решение альмастов — прогресс согласия */}
          {st.joint && (
            <div style={{ marginTop: v(14), maxWidth: v(560) }}>
              <div style={{ fontSize: 24, fontWeight: 700, color: st.joint.unanimous ? '#4ade80' : '#fbbf24', marginBottom: 8 }}>
                {st.joint.unanimous
                  ? 'Договорились — решение единое!'
                  : `Совместное решение: выбрали ${st.joint.picked} из ${st.joint.total} · согласие: ${st.joint.agreement}`}
              </div>
              <div style={{ height: 8, borderRadius: 4, background: 'rgba(255,255,255,0.12)', overflow: 'hidden' }}>
                <div style={{
                  height: '100%',
                  width: `${st.joint.total ? (st.joint.agreement / st.joint.total) * 100 : 0}%`,
                  borderRadius: 4,
                  background: st.joint.unanimous ? '#4ade80' : '#fbbf24',
                  transition: 'width 0.4s ease',
                }} />
              </div>
              {!st.joint.unanimous && (
                <div style={{ fontSize: 22, opacity: 0.8, marginTop: 8 }}>
                  Альмасты выбирают вместе: выбор можно менять до конца хода. Договоритесь — и стадия завершится досрочно.
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      {st.pendingCount > 0 && (
        <div className="tv-num" style={{
          fontSize: v(36), fontWeight: 700, color: '#fbbf24', textAlign: 'right', whiteSpace: 'nowrap', flexShrink: 0,
        }}>
          {/* Никаких имён: имя отставшего = раскрытая роль. Только число */}
          ещё выбирают: {st.pendingCount}
        </div>
      )}
    </div>
  );
}

/** Выступления: крупно «сейчас говорит», очередь следующих (3 имени) и тонкий прогресс */
function SpeechPanel({ game }: any) {
  const sp = game.speech;
  const isLast = sp.index >= sp.total;
  const upcoming = sp.upcoming || [];
  return (
    <div key={`${sp.userId}-${sp.index}`} className="aul-rise" style={{
      position: 'relative', zIndex: 2, alignSelf: 'center', boxSizing: 'border-box',
      width: `min(100%, ${v(1400)})`,
      padding: `${v(20)} ${v(40)}`, borderRadius: 20,
      background: 'linear-gradient(120deg, rgba(74,29,150,0.45), rgba(0,0,0,0.45))',
      border: '1px solid #c084fc',
      display: 'flex', flexDirection: 'column', alignItems: 'center', gap: v(14),
      overflow: 'hidden',
    }}>
      <div style={{ fontSize: 28, letterSpacing: 2, opacity: 0.9, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%' }}>
        СЕЙЧАС ГОВОРИТ · ВЫСТУПЛЕНИЕ {sp.index} ИЗ {sp.total}{isLast ? ' · ПОСЛЕДНЕЕ' : ''}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: v(20), minWidth: 0, maxWidth: '100%' }}>
        {(() => {
          const ic = game.icons?.[sp.userId];
          return ic?.emoji ? <span style={{ fontSize: 48, lineHeight: 1, flexShrink: 0 }}>{ic.emoji}</span> : null;
        })()}
        <span style={{ fontFamily: FONT_DISPLAY, fontSize: v(88), fontWeight: 700, color: '#f3e8ff', lineHeight: 1.15, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>
          {sp.nickname}
        </span>
      </div>
      <div style={{ fontSize: 30, opacity: 0.9, display: 'flex', gap: v(20), alignItems: 'center', flexWrap: 'wrap', justifyContent: 'center' }}>
        <span style={{ opacity: 0.75 }}>Дальше:</span>
        {upcoming.length === 0 && (
          <span style={{ fontWeight: 700, color: '#e9d5ff' }}>последнее выступление</span>
        )}
        {upcoming.slice(0, 3).map((p: any) => (
          <span key={p.userId} style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontWeight: 700, color: '#e9d5ff' }}>
            <Icon name="chat" size={24} color="#c084fc" />{p.nickname}
          </span>
        ))}
        {upcoming.length > 3 && (
          <span style={{ opacity: 0.7, fontVariantNumeric: 'tabular-nums' }}>+{upcoming.length - 3}</span>
        )}
      </div>
      {/* Тонкий прогресс очереди выступлений */}
      <div style={{ width: `min(100%, ${v(900)})`, height: 6, borderRadius: 3, overflow: 'hidden', background: 'rgba(255,255,255,0.14)' }}>
        <div style={{
          height: '100%', width: `${(sp.index / sp.total) * 100}%`,
          background: '#c084fc', transition: 'width 0.5s ease',
        }} />
      </div>
    </div>
  );
}

/** Плитка игрока внизу экрана: имя (Philosopher), метка, при голосовании — счётчик */
function PlayerTile({ nickname, emoji, dim, border, bg, strike, right, sub }: {
  nickname: string; emoji?: string | null; dim?: boolean; border?: string; bg?: string;
  strike?: boolean; right?: ReactNode; sub?: ReactNode;
}) {
  return (
    <div style={{
      padding: `${v(8)} ${v(18)}`, borderRadius: 20, boxSizing: 'border-box',
      background: bg || 'rgba(255,255,255,0.05)',
      border: border || '1px solid rgba(255,255,255,0.12)',
      display: 'flex', alignItems: 'center', gap: v(12), minWidth: 0, minHeight: v(72),
      opacity: dim ? 0.55 : 1,
      filter: dim ? 'grayscale(0.7)' : 'none',
      overflow: 'hidden',
    }}>
      {emoji ? <span style={{ fontSize: 30, lineHeight: 1, flexShrink: 0 }}>{emoji}</span> : null}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{
          fontFamily: FONT_DISPLAY, fontSize: v(38), fontWeight: 700, lineHeight: 1.15,
          whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
          textDecoration: strike ? 'line-through' : undefined, textDecorationColor: 'rgba(248,113,113,0.6)',
        }}>{nickname}</div>
        {sub}
      </div>
      {right}
    </div>
  );
}

/** Колонки сетки игроков: 8 человек — 2 ряда, крупные плитки */
function gridColumns(n: number): number {
  if (n <= 4) return Math.max(1, n);
  if (n <= 12) return 4;
  if (n <= 30) return 6;
  return 8;
}

/** Игроки аула: живые плитки, ниже — выбывшие (приглушены, с меткой) */
function PlayersBoard({ game, showRoles, color }: any) {
  const phase = game.phase;
  const speakerId = phase === 'speeches' ? game.speech?.userId : null;
  const ack = phase === 'reveal' ? game.ack : null;
  const readyIds = new Set<number>((ack?.ready || []).map((p: any) => p.userId));
  const waitingIds = new Set<number>((ack?.waiting || []).map((p: any) => p.userId));
  const n = (game.alive?.length || 0) + (game.dead?.length || 0);
  return (
    <div className="tv-scroll" style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '2px' }}>
      <div style={{
        display: 'grid', gridTemplateColumns: `repeat(${gridColumns(n)}, minmax(0, 1fr))`,
        gap: v(14), alignContent: 'center', height: '100%', boxSizing: 'border-box',
      }}>
        {game.alive.map((p: any) => {
          const ic = game.icons?.[p.userId];
          const speaker = p.userId === speakerId;
          return (
            <PlayerTile
              key={p.userId}
              nickname={p.nickname}
              emoji={ic?.emoji}
              border={speaker ? `1.5px solid ${color}` : undefined}
              bg={speaker ? 'rgba(192,132,252,0.14)' : undefined}
              right={ack ? (
                readyIds.has(p.userId)
                  ? <span style={{ fontSize: 28, color: '#4ade80', fontWeight: 700 }}>✓</span>
                  : waitingIds.has(p.userId)
                    ? <span style={{ fontSize: 22, color: '#fbbf24', whiteSpace: 'nowrap' }}>ждём</span>
                    : null
              ) : speaker ? (
                <span style={{ fontSize: 22, color, whiteSpace: 'nowrap', fontWeight: 700 }}>говорит</span>
              ) : null}
            />
          );
        })}
        <DeadBoard game={game} showRoles={showRoles} />
      </div>
    </div>
  );
}

/** Выбывшие: приглушённые плитки с меткой и ролью (если роли показываются) */
function DeadBoard({ game, showRoles }: any) {
  return (
    <>
      {game.dead.map((p: any) => (
        <PlayerTile
          key={p.userId}
          nickname={p.nickname}
          dim
          strike
          border={showRoles && p.isMafia ? '1px solid rgba(239,68,68,0.45)' : undefined}
          sub={showRoles && p.roleName ? (
            <div style={{ fontSize: 22, opacity: 0.85, display: 'inline-flex', alignItems: 'center', gap: 6, color: p.isMafia ? '#fca5a5' : '#cbd5e1' }}>
              <RoleIcon role={p.role} size={20} /> {p.roleName}
            </div>
          ) : (
            <div style={{ fontSize: 22, opacity: 0.8 }}>
              {p.cause === 'mafia' ? 'погиб ночью' : `изгнан в день ${p.dayNumber}`}
            </div>
          )}
        />
      ))}
    </>
  );
}

/** Хроника аула — одна-две строки второстепенного текста */
function Chronicle({ game }: any) {
  const lines = (game.log || []).slice(0, 2);
  if (lines.length === 0) return null;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: '1 1 auto', fontSize: 22, opacity: 0.8, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
      <span style={{ display: 'inline-flex', flexShrink: 0 }}><Icon name="scroll" size={20} color="#c084fc" /></span>
      <span style={{ color: '#c084fc', fontWeight: 700, flexShrink: 0 }}>Хроника:</span>
      {lines.map((e: any, i: number) => (
        <span key={`${e.ts}-${i}`} style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {i > 0 ? '· ' : ''}<span style={{ opacity: 0.7 }}>{phaseDayLabel(e)}</span> {e.text}
        </span>
      ))}
    </div>
  );
}

/** Голосование на ТВ: живые стрелки «кто за кого».
 *  voting — стрелки обновляются в реальном времени,
 *  vote_result — финальная картина. Стрелки тонкие и идут своей колонкой
 *  между именами — ничего не налезает на текст. */
const ARROW_COLORS = ['#ec4899', '#f97316', '#eab308', '#4ade80', '#22d3ee', '#818cf8', '#c084fc', '#fb7185', '#2dd4bf', '#a3e635'];

function VoteBoard({ game, showRoles }: any) {
  const u = useVminPx();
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

  const ROW_H = vp(u, 48);
  const ROW_GAP = vp(u, 4);
  const STEP = ROW_H + ROW_GAP;
  const MID_W = vp(u, 240);
  const listH = Math.max(1, voters.length * STEP - ROW_GAP);

  const rowStyle: CSSProperties = {
    height: ROW_H, display: 'flex', alignItems: 'center', gap: 10,
    padding: `0 ${v(16)}`, borderRadius: 14, boxSizing: 'border-box',
    background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(236,72,153,0.18)',
  };
  const nameStyle: CSSProperties = {
    fontFamily: FONT_DISPLAY, fontSize: v(32), fontWeight: 700, lineHeight: 1.15,
    whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0,
  };
  const badgeStyle = (bg: string, color: string, border: string): CSSProperties => ({
    fontSize: 22, fontWeight: 500, padding: '2px 12px', borderRadius: 999, whiteSpace: 'nowrap',
    background: bg, color, border: `1px solid ${border}`,
  });

  return (
    <div className="aul-rise" style={{
      position: 'relative', zIndex: 2, flex: 1, minHeight: 0,
      display: 'flex', flexDirection: 'column', gap: v(8),
      padding: `${v(12)} ${v(24)}`, borderRadius: 20, boxSizing: 'border-box',
      background: 'rgba(0,0,0,0.42)', border: '1px solid rgba(236,72,153,0.3)',
      overflow: 'hidden',
    }}>
      {/* Шапка доски */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: v(24), flexShrink: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: v(14), fontSize: v(34), fontWeight: 700, color: '#f9a8d4', minWidth: 0 }}>
          <Icon name="urn" size={34} color="#f9a8d4" />
          <span style={{ fontFamily: FONT_DISPLAY, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {isResult ? `Расклад голосов · День ${game.dayNumber}` : 'Кто за кого'}
          </span>
        </div>
        <div className="tv-num" style={{ fontSize: 28, fontWeight: 700, color: '#f9a8d4', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
          {isResult
            ? `${votesTotal} ${pluralVotes(votesTotal)} подано`
            : `проголосовало ${game.votedCount} из ${game.aliveCount}`}
        </div>
      </div>

      {/* Доска со стрелками */}
      <div className="tv-scroll" style={{ flex: 1, minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain' }}>
        <div style={{ display: 'grid', gridTemplateColumns: `1fr ${MID_W}px 1fr` }}>
          {/* КТО голосовал */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: ROW_GAP }}>
            {voters.map((v: any) => {
              const c = castByVoter.get(v.userId);
              const tIdx = c?.targetId !== null && c?.targetId !== undefined ? targetIdx.get(c.targetId) : undefined;
              const tColor = tIdx !== undefined ? ARROW_COLORS[tIdx % ARROW_COLORS.length] : null;
              return (
                <div key={v.userId} style={{
                  ...rowStyle,
                  opacity: v.isOut ? 0.7 : 1,
                  border: v.isOut ? '1px solid rgba(248,113,113,0.4)' : undefined,
                }}>
                  {(() => {
                    const ic = game.icons?.[v.userId];
                    return ic?.emoji ? <span style={{ fontSize: 26, lineHeight: 1 }}>{ic.emoji}</span> : null;
                  })()}
                  <span style={{ ...nameStyle, flex: 1, textDecoration: v.isOut ? 'line-through' : undefined, opacity: v.isOut ? 0.7 : 1 }}>
                    {v.nickname}
                  </span>
                  {/* Цвет цели — тонкой меткой слева от имени, стрелка идёт в средней колонке */}
                  {tColor && <span style={{ width: 10, height: 28, borderRadius: 3, background: tColor, flexShrink: 0 }} />}
                  {c && c.targetId === null && (
                    <span style={badgeStyle('rgba(148,163,184,0.15)', '#94a3b8', 'rgba(148,163,184,0.35)')}>
                      воздержался
                    </span>
                  )}
                  {!c && (
                    <span style={badgeStyle('rgba(236,72,153,0.12)', '#f9a8d4', 'rgba(236,72,153,0.5)')}>
                      {isResult ? 'не голосовал' : 'думает…'}
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          {/* СТРЕЛКИ — тонкие линии в отдельной колонке */}
          <div style={{ position: 'relative' }}>
            <svg width={MID_W} height={listH} style={{ display: 'block', position: 'absolute', top: 0, left: 0 }}>
              <defs>
                {targets.map((t: any, i: number) => (
                  <marker key={`m${i}`} id={`arrow-${i}`} markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
                    <path d="M0,0 L8,4 L0,8 z" fill={ARROW_COLORS[i % ARROW_COLORS.length]} />
                  </marker>
                ))}
              </defs>
              {cast.filter((c: any) => c.targetId !== null).map((c: any, ai: number) => {
                const vIdx = voters.findIndex((v: any) => v.userId === c.voterId);
                const tIdx = targetIdx.get(c.targetId);
                if (vIdx < 0 || tIdx === undefined) return null;
                const y1 = vIdx * STEP + ROW_H / 2;
                const fan = Math.max(-10, Math.min(10, (vIdx - tIdx) * 4));
                const y2 = tIdx * STEP + ROW_H / 2 + fan;
                const color = ARROW_COLORS[tIdx % ARROW_COLORS.length];
                const w2 = (c.weight || 1) > 1;
                const mid = MID_W / 2;
                return (
                  <g key={ai}>
                    <path
                      d={`M 4 ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${MID_W - 6} ${y2}`}
                      fill="none" stroke={color} strokeWidth={w2 ? 3.5 : 1.75}
                      strokeOpacity={isResult ? 0.9 : 0.75} strokeLinecap="round"
                      markerEnd={`url(#arrow-${tIdx})`}
                    />
                    {w2 && (
                      <text x={mid} y={(y1 + y2) / 2 - 8} fill="#fbbf24" fontSize="20" fontWeight="700" textAnchor="middle">×2</text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>

          {/* ЗА КОГО — крупные живые счётчики */}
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
                    background: out ? 'rgba(239,68,68,0.18)' : leader ? 'rgba(236,72,153,0.1)' : 'rgba(255,255,255,0.05)',
                    border: out ? '1.5px solid #ef4444' : leader ? `1.5px solid ${color}` : '1px solid rgba(236,72,153,0.18)',
                    justifyContent: 'space-between',
                  }}>
                    <span style={{ ...nameStyle, textDecoration: out ? 'line-through' : undefined, opacity: t.isOut && !out ? 0.7 : 1 }}>
                      {t.nickname}
                    </span>
                    <span key={votes} className="aul-vote-pop tv-num" style={{
                      minWidth: v(60), textAlign: 'center', padding: `${v(2)} ${v(14)}`, borderRadius: 14,
                      background: votes > 0 ? (out ? '#ef4444' : color) : 'rgba(255,255,255,0.08)',
                      color: votes > 0 ? '#fff' : '#94a3b8', fontSize: v(32), fontWeight: 700, lineHeight: 1.15,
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

      {/* Подсказка про двойной голос тхамады */}
      {hasWeight2 && (
        <div style={{ flexShrink: 0, fontSize: 22, color: '#fbbf24' }}>тамада голосует ×2</div>
      )}
    </div>
  );
}

/** Разбор матча: ночные шёпоты (кто кому что шепнул) и голосования дня.
 *  Автоматическая вертикальная прокрутка, пауза при наведении. */
function MatchRecapPanel({ recap }: { recap: any }) {
  if (!recap) return null;
  const blocks: any[] = [];
  const sectionTitle: CSSProperties = {
    fontSize: 26, fontWeight: 700, color: '#c084fc', letterSpacing: 1, marginBottom: 10,
    display: 'flex', alignItems: 'center', gap: 8,
  };
  const line: CSSProperties = {
    fontSize: 22, fontWeight: 500, padding: '4px 0 4px 12px', lineHeight: 1.45,
    borderLeft: '2px solid rgba(168,85,247,0.35)', marginBottom: 4,
  };

  (recap.nights || []).forEach((n: any) => {
    const wh = n.whispers || [];
    blocks.push(
      <div key={`n${n.dayNumber}`} style={{ marginBottom: 20 }}>
        <div style={sectionTitle}>🌙 Ночь {n.dayNumber}</div>
        {wh.length === 0 && <div style={{ ...line, opacity: 0.75 }}>Ночь прошла без шёпотов</div>}
        {wh.map((w: any, wi: number) => (
          <div key={wi} style={{ ...line, display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 24 }}>{w.actorEmoji}</span>
            <span style={{ fontWeight: 700 }}>{w.actorName}</span>
            <span style={{ opacity: 0.7 }}>{w.actorRoleName}</span>
            <span style={{ opacity: 0.9 }}>{w.verb}:</span>
            <span style={{ fontWeight: 700, color: '#fcd34d' }}>{w.targetName}</span>
            {w.checkIsMafia === true && <span style={{ color: '#f87171', fontWeight: 700 }}>— Альмаст!</span>}
            {w.checkIsMafia === false && <span style={{ color: '#86efac', fontWeight: 700 }}>— горец</span>}
            {w.savedLife && <span style={{ color: '#4ade80', fontWeight: 700 }}>— и не зря!</span>}
            {w.blocked && <span style={{ opacity: 0.6 }}>— ход запутан</span>}
          </div>
        ))}
        {n.saved && (
          <div style={{ ...line, color: '#4ade80', fontWeight: 700 }}>
            🛡 Лекарь спас{n.killedName || n.killTargetName ? ` ${n.killedName || n.killTargetName}` : ' цель'}!
          </div>
        )}
        {!n.saved && n.killed !== null && (
          <div style={{ ...line, color: '#f87171', fontWeight: 700 }}>
            💀 Утром аул узнал: погиб {n.killedName}
          </div>
        )}
        {!n.saved && n.killed === null && (
          <div style={{ ...line, opacity: 0.75 }}>Ночь прошла спокойно — аул проснулся в полном составе</div>
        )}
      </div>
    );
  });

  (recap.votes || []).forEach((v: any) => {
    blocks.push(
      <div key={`v${v.dayNumber}`} style={{ marginBottom: 20 }}>
        <div style={sectionTitle}>⚖️ Голосование · День {v.dayNumber}</div>
        {(v.cast || []).map((c: any, ci: number) => (
          <div key={ci} style={{ ...line, display: 'flex', alignItems: 'baseline', gap: 8 }}>
            <span style={{ fontWeight: 700 }}>{c.voterName}</span>
            <span style={{ fontWeight: 700, color: c.targetId === null ? '#94a3b8' : '#fcd34d' }}>
              {c.targetId === null ? '— воздержался' : `→ ${c.targetName}`}
            </span>
            {c.weight > 1 && c.targetId !== null && (
              <span style={{ fontSize: 22, border: '1px solid rgba(251,191,36,0.45)', borderRadius: 6, padding: '0 8px', color: '#fbbf24', fontWeight: 700 }}>×2 тамада</span>
            )}
          </div>
        ))}
        {v.eliminated !== null ? (
          <div style={{ ...line, fontWeight: 700, color: v.eliminatedIsMafia ? '#4ade80' : '#f87171' }}>
            ☠️ {v.eliminatedName} изгнан{v.eliminatedRoleName ? ` · ${v.eliminatedRoleName}` : ''}{v.unanimous ? ' · единогласно' : ''}
          </div>
        ) : (
          <div style={{ ...line, color: '#fbbf24', fontWeight: 700 }}>⚖️ Итог: аул никого не изгнал</div>
        )}
      </div>
    );
  });

  if (blocks.length === 0) {
    return (
      <div style={{ fontSize: 22, opacity: 0.7, padding: 10 }}>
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
      <div className="aul-recap-inner" style={{ animation: `aul-recap-scroll ${dur}s linear infinite`, fontFamily: FONT_BODY }}>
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
  const winColor = townWon ? '#4ade80' : '#f87171';
  const sideW = sidebarOpen ? 424 : 0;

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
      position: 'fixed', top: 0, bottom: 0, left: 0, right: sideW, /* не заезжаем под правую панель ТВ */
      transition: 'right 0.35s ease',
      zIndex: 40,
      background: townWon ? 'rgba(6,40,20,0.96)' : 'rgba(16,3,3,0.97)',
      display: 'flex', flexDirection: 'column', alignItems: 'center', gap: v(28),
      padding: `${v(48)} ${v(64)}`, boxSizing: 'border-box', overflow: 'hidden',
      fontFamily: FONT_BODY,
    }}>
      {townWon ? <Confetti /> : <FinaleRain />}

      {/* ===== Баннер победителя ===== */}
      <div className="aul-winner" style={{ textAlign: 'center', flexShrink: 0, position: 'relative' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: v(24) }}>
          <Icon name={townWon ? 'mountain' : 'dagger'} size={96} color={winColor} strokeWidth={1.4} style={{ width: v(88), height: v(88) }} />
          <div style={{ fontFamily: FONT_DISPLAY, fontSize: v(96), fontWeight: 700, color: winColor, lineHeight: 1.15 }}>
            {townWon ? 'Аул победил!' : 'Альмасты победили!'}
          </div>
        </div>
      </div>

      {/* ===== Лучший игрок матча — единственная награда на ТВ ===== */}
      {mvp?.nickname && (
        <div className="aul-rise" style={{
          display: 'flex', alignItems: 'center', gap: v(24), flexShrink: 0,
          padding: `${v(16)} ${v(40)}`, borderRadius: 20,
          background: 'rgba(20,83,45,0.6)', border: `1.5px solid ${winColor}`, position: 'relative',
        }}>
          <Icon name="medal" size={56} color={winColor} />
          <div>
            <div style={{ fontSize: 24, letterSpacing: 3, color: winColor, fontWeight: 700 }}>ЛУЧШИЙ ИГРОК МАТЧА</div>
            <div style={{ fontFamily: FONT_DISPLAY, fontSize: v(48), fontWeight: 700, color: '#f2f4fb', lineHeight: 1.15 }}>{mvp.nickname}</div>
          </div>
          <div className="tv-num" style={{
            padding: `${v(8)} ${v(20)}`, borderRadius: 14, fontSize: v(32), fontWeight: 700,
            background: 'rgba(74,222,128,0.12)', border: `1px solid rgba(74,222,128,0.4)`, color: '#86efac',
          }}>{mvp.total} б.</div>
        </div>
      )}

      {/* ===== Кто есть кто + Разбор матча ===== */}
      {(summary.length > 0 || game.recap) && (
        <div className="aul-rise" style={{
          display: 'flex', gap: v(24), minHeight: 0,
          width: '100%', flex: 1, position: 'relative',
        }}>
          {/* Левая колонка: роли всех игроков */}
          <div style={{
            borderRadius: 20, padding: `${v(20)} ${v(28)}`, display: 'flex', flexDirection: 'column', minHeight: 0,
            flex: 1.2, minWidth: 0,
            background: 'rgba(3,7,18,0.7)', border: `1px solid ${winColor}66`,
          }}>
            <div style={{ fontFamily: FONT_DISPLAY, fontSize: v(36), fontWeight: 700, color: winColor, letterSpacing: 2, marginBottom: v(16), flexShrink: 0 }}>
              Кто есть кто
            </div>
            <div className="tv-scroll" style={{
              display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: v(12),
              alignContent: 'flex-start', overflowY: 'auto', flex: 1, minHeight: 0,
            }}>
              {summary.map((p, i: number) => (
                <div key={p.userId} className="aul-rise" style={{
                  animationDelay: `${Math.min(i * 0.05, 1.2)}s`,
                  padding: `${v(12)} ${v(16)}`, borderRadius: 16, minWidth: 0,
                  background: p.isMafia ? 'rgba(153,27,27,0.3)' : 'rgba(22,101,52,0.28)',
                  border: `1px solid ${p.isMafia ? '#ef4444' : '#22c55e'}`,
                  opacity: p.survived ? 1 : 0.65,
                }}>
                  <div style={{ fontFamily: FONT_DISPLAY, fontSize: v(32), fontWeight: 700, display: 'flex', alignItems: 'center', gap: 10, lineHeight: 1.15, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    <RoleIcon role={p.role} size={28} color={p.isMafia ? '#fca5a5' : '#a7f3d0'} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.nickname}</span>
                  </div>
                  <div style={{ fontSize: 22, fontWeight: 500, color: p.isMafia ? '#fca5a5' : '#a7f3d0', marginTop: 4, lineHeight: 1.3 }}>
                    {p.roleName}{!p.survived ? ' · выбыл' : ''}
                  </div>
                </div>
              ))}
            </div>
            {/* Публичный состав матча */}
            <div style={{
              flexShrink: 0, borderTop: `1px solid ${winColor}44`, marginTop: v(14), paddingTop: v(12),
              display: 'flex', justifyContent: 'center', flexWrap: 'wrap', gap: `8px 28px`,
              fontSize: 24, fontWeight: 500,
            }}>
              <span style={{ color: '#a5b4fc' }}>🌙 Ночей: {game.dayNumber}</span>
              <span style={{ color: '#fca5a5' }}>🧌 Альмастов: {summary.filter((p: any) => p.isMafia).length}</span>
              <span style={{ color: '#86efac' }}>⛰ Горцев: {summary.filter((p: any) => !p.isMafia).length}</span>
              <span style={{ color: '#fcd34d' }}>💀 Погибло: {summary.filter((p: any) => !p.survived).length}</span>
            </div>
          </div>

          {/* Правая колонка: разбор матча — шёпоты и голосования, автопрокрутка */}
          {game.recap && (
            <div style={{
              borderRadius: 20, padding: `${v(20)} ${v(24)}`, display: 'flex', flexDirection: 'column', minHeight: 0,
              flex: 1, minWidth: 0,
              background: 'rgba(3,7,18,0.7)', border: '1px solid rgba(168,85,247,0.4)',
            }}>
              <div style={{ fontFamily: FONT_DISPLAY, fontSize: v(36), fontWeight: 700, color: '#c084fc', letterSpacing: 2, marginBottom: v(16), flexShrink: 0, display: 'flex', alignItems: 'baseline', gap: v(16), whiteSpace: 'nowrap', overflow: 'hidden' }}>
                Разбор матча
                <span style={{ fontSize: 22, fontWeight: 500, opacity: 0.7, letterSpacing: 0 }}>убийства · голоса · шёпоты</span>
              </div>
              <div style={{ flex: 1, minHeight: 0 }}>
                <MatchRecapPanel recap={game.recap} />
              </div>
            </div>
          )}
        </div>
      )}

      {/* ===== Подсказка: как сыграть ещё раз ===== */}
      <div style={{ flexShrink: 0, fontSize: 24, opacity: 0.8, zIndex: 2, position: 'relative' }}>
        Сыграть ещё — кнопка «Сыграть ещё» в телефоне · комната вернулась в лобби
      </div>
    </div>
  );
}

// ============================================================
//  Атмосферные слои — статичные, под контентом, без пульсации
// ============================================================

function AmbientNight() {
  const stars = useMemo(() => Array.from({ length: 26 }, (_, i) => ({
    left: `${(i * 37) % 100}%`,
    top: `${(i * 53) % 60}%`,
    size: 2 + (i % 3),
  })), []);
  return (
    <div style={{ position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 0 }}>
      {stars.map((s, i) => (
        <div key={i} style={{
          position: 'absolute', left: s.left, top: s.top,
          width: s.size, height: s.size, borderRadius: '50%', background: '#e2e8f0', opacity: 0.45,
        }} />
      ))}
      {/* Луна — в свободной части шапки, между заголовком и таймером (не под цифрами) */}
      <div style={{
        position: 'absolute', right: '24vw', top: 56, opacity: 0.5,
      }}><Icon name="moon" size={120} color="#c7d2fe" strokeWidth={1.6} style={{ width: v(110), height: v(110) }} /></div>
      {/* светлячки у костра — статичные точки */}
      {Array.from({ length: 6 }, (_, i) => (
        <div key={`f${i}`} style={{
          position: 'absolute', left: `${12 + i * 14}%`, bottom: `${6 + (i % 3) * 5}%`,
          width: 5, height: 5, borderRadius: '50%',
          background: '#fbbf24', opacity: 0.5,
        }} />
      ))}
    </div>
  );
}

function AmbientMorning() {
  return (
    <div style={{ position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 0 }}>
      <div style={{
        position: 'absolute', right: '21vw', top: 30, width: 260, height: 260,
        borderRadius: '50%',
        background: 'radial-gradient(circle, rgba(251,191,36,0.35), rgba(251,191,36,0) 70%)',
      }} />
      <div style={{
        position: 'absolute', right: '23vw', top: 55, opacity: 0.6,
      }}><Icon name="sun" size={116} color="#fbbf24" strokeWidth={1.5} style={{ width: v(110), height: v(110) }} /></div>
      {/* лучи восхода — статичные, едва заметные */}
      <div style={{
        position: 'absolute', right: '14vw', top: -120, width: 420, height: 420,
        background: 'conic-gradient(from 0deg, rgba(251,191,36,0.08) 0deg, transparent 15deg, rgba(251,191,36,0.08) 30deg, transparent 45deg, rgba(251,191,36,0.08) 60deg, transparent 75deg, rgba(251,191,36,0.08) 90deg, transparent 105deg, rgba(251,191,36,0.08) 120deg, transparent 135deg, rgba(251,191,36,0.08) 150deg, transparent 165deg, rgba(251,191,36,0.08) 180deg, transparent 195deg, rgba(251,191,36,0.08) 210deg, transparent 225deg, rgba(251,191,36,0.08) 240deg, transparent 255deg, rgba(251,191,36,0.08) 270deg, transparent 285deg, rgba(251,191,36,0.08) 300deg, transparent 315deg, rgba(251,191,36,0.08) 330deg, transparent 345deg, rgba(251,191,36,0.08) 360deg)',
        borderRadius: '50%',
        opacity: 0.5,
      }} />
    </div>
  );
}

function AmbientDay() {
  const clouds = Array.from({ length: 4 }, (_, i) => ({
    top: `${6 + i * 18}%`, left: `${10 + i * 22}%`, size: 80 + (i % 3) * 30,
  }));
  return (
    <div style={{ position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 0 }}>
      {clouds.map((c, i) => (
        <div key={i} style={{
          position: 'absolute', top: c.top, left: c.left, width: c.size, height: c.size * 0.45,
          borderRadius: '50%', background: '#e2e8f0', opacity: 0.07, filter: 'blur(14px)',
        }} />
      ))}
    </div>
  );
}

/**
 * Универсальный «дождь»: капли летят сверху вниз через весь экран.
 *  - mode='ambient': постоянный редкий дождь (обсуждение, голосование, финал);
 *  - mode='burst'  : короткий густой всплеск (2 прохода) — ночь, речь, голос.
 * Слой НИЖЕ контента и полупрозрачный: капли видны в «воздухе», текст не перекрывают.
 * Капли: эмодзи, цветной текст (титул) или картинка (лицо Альмаста).
 */
function IconRain({ entries, mode }: { entries: RainEntry[]; mode: 'burst' | 'ambient' }) {
  return (
    <div style={{
      position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 0, overflow: 'hidden',
      // Дождь идёт над аулом — в шапке и «воздухе», — и растворяется туманом над списком
      // игроков: плитки полупрозрачные, и капли за ними мешали бы читать имена
      WebkitMaskImage: RAIN_MASK, maskImage: RAIN_MASK,
    }} aria-hidden>
      <RainDrops entries={entries} iterations={mode === 'burst' ? 2 : 'infinite'} variant={mode === 'burst' ? 'burst' : 'ambient'} />
    </div>
  );
}

/**
 * Капли дождя: падают СВЕРХУ ВНИЗ через весь экран, как настоящий дождь, и только
 * покачиваются из стороны в сторону. Слой лежит ПОД контентом (z-index 0), поэтому
 * капли видны в «воздухе» между панелями и не мешают читать текст.
 *  - ambient — постоянный редкий дождь (обсуждение, голосование);
 *  - burst   — густой короткий всплеск (ночь, речь, голос, финал);
 *  - finale  — конфетти/лицо Альмаста в финале.
 */
type RainVariant = 'ambient' | 'burst' | 'finale';
/** Дождь появляется под шапкой (≈15 % высоты — там названия фаз) и тает туманом
 *  над хроникой и списком игроков (от 66 % к 82 %) — имена остаются чистыми */
const RAIN_MASK = 'linear-gradient(to bottom, transparent 0%, #000 15%, #000 66%, transparent 82%)';

function RainDrops({ entries, iterations, variant = 'ambient' }: { entries: RainEntry[]; iterations: number | 'infinite'; variant?: RainVariant }) {
  const drops = useMemo(() => {
    const list = entries.length ? entries : toEntries(['🏔️']);
    const count = variant === 'burst' ? 24 : variant === 'finale' ? 16 : 12;
    return Array.from({ length: count }, (_, i) => {
      const entry = list[i % list.length];
      const rnd = Math.random();
      const base = entry.kind === 'img' ? 36 : entry.kind === 'text' ? 22 : 26;
      const dur = variant === 'burst' ? 4.5 + rnd * 3 : 7 + rnd * 6;
      return {
        left: 2 + Math.random() * 94,
        entry,
        size: Math.round(base + rnd * (variant === 'burst' ? 22 : 12)),
        dur,
        delay: variant === 'burst' ? +((Math.random() * 1.6).toFixed(2)) : +((Math.random() * dur).toFixed(2)),
        sway: 12 + rnd * 18,
        swayDur: +(2.6 + rnd * 1.8).toFixed(1),
        opacity: variant === 'burst' ? 0.55 + rnd * 0.25 : variant === 'finale' ? 0.4 + rnd * 0.3 : 0.35 + rnd * 0.25,
      };
    });
  }, [entries, variant]);
  return (
    <div style={{ position: 'absolute', inset: 0, overflow: 'hidden' }} aria-hidden>
      {drops.map((d, i) => {
        const e = d.entry;
        const isImg = e.kind === 'img';
        const isText = e.kind === 'text';
        return (
          <div key={`drop${i}`} style={{
            position: 'absolute', left: `${d.left}%`, top: 0, lineHeight: 1,
            animation: `aul-rain-fall ${d.dur}s linear ${d.delay}s ${iterations}`,
            willChange: 'transform',
          }}>
            <div style={{
              display: 'inline-block', fontSize: d.size, opacity: d.opacity,
              fontWeight: isText ? 700 : undefined,
              color: isText ? (e.color || '#facc15') : undefined,
              whiteSpace: 'nowrap' as const,
              ['--sway' as any]: `${d.sway}px`,
              animation: `aul-rain-sway ${d.swayDur}s ease-in-out ${d.delay}s infinite alternate`,
            }}>{isImg
              ? <img src={e.value} alt="" style={{ width: d.size * 1.1, height: d.size * 1.1, borderRadius: '50%', objectFit: 'cover', display: 'block' }} />
              : e.value}</div>
          </div>
        );
      })}
    </div>
  );
}

/** Голосование: лёгкий дождь урн и весов — тот же незаметный режим, что и IconRain */
function AmbientVoting() {
  return <IconRain entries={toEntries(['🗳️', '⚖️'])} mode="ambient" />;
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
  // Портал в body: внутри игрового слоя оверлей жил бы в чужом stacking context,
  // и нижние панели (хроника, плитки игроков) просвечивали бы сквозь «тёмный субтитр»
  return createPortal(
    <div style={{
      position: 'fixed', inset: 0, zIndex: 15000, pointerEvents: 'none',
      background: 'radial-gradient(ellipse at 50% 70%, rgba(2,6,23,0.92), rgba(0,0,0,0.98))',
      animation: 'aul-mystery-in 1.2s ease-out both',
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
      fontFamily: FONT_BODY,
    }}>
      {/* Сканер-полосы — «шифровка» */}
      <div style={{
        position: 'absolute', inset: 0,
        background: 'repeating-linear-gradient(0deg, rgba(148,163,184,0.05) 0 2px, transparent 2px 7px)',
      }} />
      <div style={{
        fontSize: 30, fontWeight: 700, letterSpacing: 6, color: '#94a3b8', marginBottom: v(24),
      }}>НОЧЬ УНЕСЛА {count > 1 ? `КОГО-ТО (${count})` : 'КОГО-ТО'} С СОБОЙ…</div>
      {/* Субтитр-шифровка: никто не может прочитать */}
      {names.map((n, i) => (
        <div key={i} style={{
          fontFamily: FONT_DISPLAY, fontSize: v(76), fontWeight: 700, color: '#e2e8f0',
          letterSpacing: 10, filter: 'blur(9px)', opacity: 0.85, lineHeight: 1.25,
        }}>{n}</div>
      ))}
      <div style={{
        marginTop: v(32), display: 'flex', alignItems: 'center', gap: v(16),
        padding: `${v(12)} ${v(28)}`, borderRadius: 999, background: 'rgba(15,23,42,0.8)',
        border: '1px solid rgba(148,163,184,0.35)',
      }}>
        <span style={{ fontSize: 30, color: '#cbd5e1', fontWeight: 500 }}>Имя узнают все одновременно через</span>
        <span className="tv-num" style={{
          fontSize: v(48), fontWeight: 700, color: '#fbbf24', minWidth: v(60), textAlign: 'center',
          fontVariantNumeric: 'tabular-nums',
        }}>{secLeft}</span>
        <span style={{ fontSize: 30, color: '#cbd5e1', fontWeight: 500 }}>с</span>
      </div>
    </div>,
    document.body,
  );
}

/** Анонс прогноза роли: «Амир: „X — Альмаст!“» — у нижней кромки, не на тексте */
function PredictionAccusation({ p, sidebarOpen, sideW }: { p: any; sidebarOpen?: boolean; sideW?: number }) {
  return (
    <div key={p.id} style={{
      position: 'fixed', bottom: '11vh', right: (sideW ?? (sidebarOpen ? 424 : 0)) + 64, transition: 'right 0.35s ease', zIndex: 60, pointerEvents: 'none',
      maxWidth: v(560), padding: `${v(16)} ${v(28)}`, borderRadius: 20,
      background: 'rgba(46,16,101,0.94)',
      border: '1.5px solid #c084fc', boxShadow: '0 10px 30px rgba(0,0,0,0.45)',
      animation: 'aul-accusation 0.6s cubic-bezier(0.2, 1.2, 0.4, 1) both',
      fontFamily: FONT_BODY,
    }}>
      <div style={{ fontSize: 22, fontWeight: 700, letterSpacing: 3, color: '#c084fc', marginBottom: 10 }}>
        ПРОГНОЗ РОЛИ · ДЕНЬ {p.dayNumber} · КОЭФФИЦИЕНТ ×{p.multiplier}
      </div>
      <div style={{ fontSize: v(38), fontWeight: 700, color: '#f5d0fe', lineHeight: 1.3 }}>
        {p.nickname}: <span style={{ color: '#fbbf24' }}>«{p.targetNickname} — {p.roleName}!»</span>
      </div>
      <div style={{ fontSize: 22, opacity: 0.8, marginTop: 8, color: '#e9d5ff' }}>
        Угадает — получит жьгъэ. Чем раньше угадал, тем больше платит аул.
      </div>
    </div>
  );
}

function VillageSilhouette({ tint }: { tint: string }) {
  return (
    <div style={{
      position: 'fixed', left: 0, right: 0, bottom: 0, height: 150, zIndex: 0,
      pointerEvents: 'none', opacity: 0.35,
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

/** Финал аула: редкие цветные конфетти у кромок экрана — незаметные, как и дождь */
function Confetti() {
  const entries: RainEntry[] = useMemo(() => ([
    { kind: 'text', value: '◆', color: '#fbbf24' },
    { kind: 'text', value: '✦', color: '#22d3ee' },
    { kind: 'text', value: '●', color: '#a855f7' },
    { kind: 'text', value: '✦', color: '#4ade80' },
  ] as RainEntry[]), []);
  return (
    <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 0, overflow: 'hidden' }}>
      <RainDrops entries={entries} iterations="infinite" variant="finale" />
    </div>
  );
}

/** Финал альмастов: лицо Альмаста с фото, тролли и снег падают дождём под текстом */
function FinaleRain() {
  const entries: RainEntry[] = useMemo(() => [
    { kind: 'img', value: ALMASTS_FACE },
    { kind: 'emoji', value: '🧌' },
    { kind: 'emoji', value: '❄️' },
    { kind: 'emoji', value: '🌑' },
    { kind: 'emoji', value: '🐾' },
  ], []);
  return (
    <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 0, overflow: 'hidden' }}>
      <RainDrops entries={entries} iterations="infinite" variant="finale" />
      {/* тёмная статичная виньетка */}
      <div style={{ position: 'absolute', inset: 0, boxShadow: 'inset 0 0 22vh rgba(153,27,27,0.3)' }} />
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
//  CSS-анимации ТВ-экрана — только появление и дрейф; пульс/мигание
//  остаются лишь у таймера в последние 10 секунд
// ============================================================
const GLOBAL_CSS = `
  @keyframes aul-pulse { 0%, 100% { box-shadow: 0 0 0 0 rgba(248,113,113,0.55); } 50% { box-shadow: 0 0 40px 6px rgba(248,113,113,0.55); } }
  @keyframes aul-rise { from { opacity: 0; transform: translateY(26px) scale(0.98); } to { opacity: 1; transform: translateY(0) scale(1); } }
  @keyframes aul-row { from { opacity: 0; transform: translateX(-16px); } to { opacity: 1; transform: translateX(0); } }
  @keyframes aul-vote-pop { 0% { transform: scale(0.6); opacity: 0; } 70% { transform: scale(1.15); } 100% { transform: scale(1); opacity: 1; } }
  @keyframes aul-winner { 0% { transform: scale(0.85); opacity: 0; } 60% { transform: scale(1.04); } 100% { transform: scale(1); opacity: 1; } }
  @keyframes aul-heartbeat { 0%, 100% { transform: scale(1); } 12% { transform: scale(1.03); } 24% { transform: scale(1); } 36% { transform: scale(1.025); } 48% { transform: scale(1); } }
  /* стили появления баннера фраз */
  @keyframes aul-fog { 0% { opacity: 0; transform: translateY(18px); filter: blur(6px); } 55% { opacity: 1; filter: blur(0); } 100% { opacity: 1; transform: translateY(0); } }
  @keyframes aul-spot { 0% { opacity: 0; transform: scale(0.97); } 60% { opacity: 1; transform: scale(1.01); } 100% { opacity: 1; transform: scale(1); } }
  @keyframes aul-shake { 0% { opacity: 0; transform: translateX(0) scale(0.97); } 15% { transform: translateX(-8px); } 30% { transform: translateX(7px); } 45% { transform: translateX(-5px); } 60% { transform: translateX(3px); opacity: 1; } 100% { transform: translateX(0); opacity: 1; } }
  @keyframes aul-doom { 0% { opacity: 0; transform: scale(1.03); } 100% { opacity: 1; transform: scale(1); } }
  @keyframes aul-sunburst { 0% { opacity: 0; transform: scale(0.95); } 55% { opacity: 1; } 100% { opacity: 1; transform: scale(1); } }
  @keyframes aul-heal { 0% { opacity: 0; transform: translateY(14px) scale(0.97); filter: brightness(1.5); } 100% { opacity: 1; transform: translateY(0) scale(1); filter: brightness(1); } }
  @keyframes aul-flash { 0% { opacity: 0; filter: brightness(1.8); } 25% { opacity: 1; filter: brightness(1.3); } 45% { filter: brightness(1); } 100% { opacity: 1; } }
  @keyframes aul-shimmer { 0%, 100% { opacity: 1; } 50% { opacity: 0.75; } }
  /* Тёмный субтитр утра */
  @keyframes aul-mystery { 0% { opacity: 0; transform: translateY(20px); filter: blur(8px) brightness(0.4); } 60% { filter: blur(2px) brightness(0.9); } 100% { opacity: 1; transform: translateY(0); filter: blur(0) brightness(1); } }
  @keyframes aul-mystery-in { from { opacity: 0; } to { opacity: 1; } }
  @keyframes aul-mystery-scan { from { transform: translateY(-40px); } to { transform: translateY(40px); } }
  /* Дождь: капля падает сверху вниз через весь экран и плавно покачивается */
  @keyframes aul-rain-fall {
    0% { transform: translateY(-14vh); opacity: 0; }
    6% { opacity: 1; }
    94% { opacity: 1; }
    100% { transform: translateY(112vh); opacity: 0; }
  }
  @keyframes aul-rain-sway {
    from { transform: translateX(calc(var(--sway, 14px) * -1)) rotate(-7deg); }
    to { transform: translateX(var(--sway, 14px)) rotate(7deg); }
  }
  /* Анонс прогноза роли */
  @keyframes aul-accusation { 0% { opacity: 0; transform: translateY(30px); } 60% { transform: translateY(-4px); } 100% { opacity: 1; transform: translateY(0); } }
  /* Предупреждение отставшим (последние 10 секунд) */
  .aul-warn { animation: aul-warn-in 0.4s ease-out both; }
  @keyframes aul-warn-in { from { opacity: 0; transform: scale(0.96); } to { opacity: 1; transform: scale(1); } }
`;
