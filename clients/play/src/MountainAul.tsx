import { ReactionButton } from './components/Emotes';
import { useEffect, useState, type CSSProperties } from 'react';
import { api } from './api';
import { Icon, RoleIcon } from './icons';
import { useServerCountdown, formatCountdown } from './useServerCountdown';

interface PhaseMeta {
  icon: string; // ключ SVG-иконки из icons.tsx
  name: string;
  color: string;
  bg: string;
  instruction: string;
}

const PHASE_META: Record<string, PhaseMeta> = {
  reveal: {
    icon: 'cards', name: 'Раздача ролей', color: '#a855f7',
    bg: 'linear-gradient(160deg, #2e1065 0%, #0f0a1f 100%)',
    instruction: 'Запомни свою роль. Никому не показывай экран.',
  },
  night: {
    icon: 'moon', name: 'Ночь', color: '#818cf8',
    bg: 'linear-gradient(160deg, #1e1b4b 0%, #05060c 100%)',
    instruction: 'Аул спит. Только избранные не спят этой ночью.',
  },
  morning: {
    icon: 'sun', name: 'Утро', color: '#fbbf24',
    bg: 'linear-gradient(160deg, #78350f 0%, #0f0a1f 100%)',
    instruction: 'Новости на ТВ. Кто-то не пережил эту ночь…',
  },
  speeches: {
    icon: 'scroll', name: 'Выступления', color: '#c084fc',
    bg: 'linear-gradient(160deg, #4a1d96 0%, #0f0a1f 100%)',
    instruction: 'Каждый скажет своё слово. Потом — общее обсуждение.',
  },
  day: {
    icon: 'chat', name: 'Общее обсуждение', color: '#22d3ee',
    bg: 'linear-gradient(160deg, #0c4a6e 0%, #0f0a1f 100%)',
    instruction: 'Все высказались. Теперь спрашивайте, спорьте, ищите альмастов.',
  },
  voting: {
    icon: 'urn', name: 'Голосование', color: '#ec4899',
    bg: 'linear-gradient(160deg, #831843 0%, #0f0a1f 100%)',
    instruction: 'Один из вас должен покинуть аул. Выбирай.',
  },
  vote_result: {
    icon: 'scales', name: 'Итог голосования', color: '#f87171',
    bg: 'linear-gradient(160deg, #7f1d1d 0%, #0f0a1f 100%)',
    instruction: 'Аул сделал свой выбор. Смотри на ТВ.',
  },
  finished: {
    icon: 'trophy', name: 'Игра завершена', color: '#4ade80',
    bg: 'linear-gradient(160deg, #14532d 0%, #0f0a1f 100%)',
    instruction: 'Тайна аула раскрыта.',
  },
};

const ANIM_CSS = `
@keyframes ap-fade-up { from { opacity: 0; transform: translateY(22px); } to { opacity: 1; transform: translateY(0); } }
@keyframes ap-slide { from { opacity: 0; transform: translateX(26px); } to { opacity: 1; transform: translateX(0); } }
@keyframes ap-pop { 0% { transform: scale(0.5); opacity: 0; } 70% { transform: scale(1.15); } 100% { transform: scale(1); opacity: 1; } }
@keyframes ap-shake { 0%, 100% { transform: translateX(0); } 20% { transform: translateX(-8px); } 40% { transform: translateX(8px); } 60% { transform: translateX(-5px); } 80% { transform: translateX(5px); } }
@keyframes ap-glow { 0%, 100% { box-shadow: 0 0 12px rgba(255,255,255,0.08); } 50% { box-shadow: 0 0 30px rgba(255,255,255,0.28); } }
@keyframes ap-shimmer { 0% { opacity: 0.55; } 50% { opacity: 1; } 100% { opacity: 0.55; } }
@keyframes ap-float { 0%, 100% { transform: translateY(0) rotate(-6deg); } 50% { transform: translateY(-10px) rotate(6deg); } }
@keyframes ap-blink { 0%, 100% { opacity: 1; } 50% { opacity: 0.3; } }
@keyframes ap-winner { 0% { transform: scale(0.6); opacity: 0; } 60% { transform: scale(1.14); } 100% { transform: scale(1); opacity: 1; } }
@keyframes ap-bar { from { width: 0% !important; } }
.ap-in { animation: ap-fade-up 0.45s ease-out both; }
.ap-in2 { animation: ap-slide 0.45s ease-out both; }
.ap-pop { animation: ap-pop 0.4s cubic-bezier(0.2, 1.4, 0.4, 1) both; }
.ap-shake { animation: ap-shake 0.5s ease-out both; }
.ap-glow { animation: ap-glow 1.6s ease-in-out infinite; }
.ap-float { animation: ap-float 4s ease-in-out infinite; }
.ap-winner { animation: ap-winner 0.7s cubic-bezier(0.2, 1.4, 0.4, 1) both; }
`;

export function MountainAulPhone({
  room, priv, myUserId, onAction, onBet, onPredict, balance, onEmote, emojis,
}: { room: any; priv: any; myUserId: number; onAction: (a: string, d: any) => void; onBet?: (prediction: string, stake: number, ack: (res: any) => void) => void; onPredict?: (targetUserId: number, guessedRole: string, ack: (res: any) => void) => void; balance?: number; onEmote?: (e: string) => void; emojis?: string[] }) {
  const [selectedTarget, setSelectedTarget] = useState<number | null>(null);
  const [voteTarget, setVoteTarget] = useState<number | null>(null);
  const [showConfirmVote, setShowConfirmVote] = useState<number | null>(null);
  // Гайды: карточка роли при первом входе + «?» поверх партии
  const [roleGuide, setRoleGuide] = useState<any>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [roleCardOpen, setRoleCardOpen] = useState(priv?.phase === 'reveal');
  // Отдельная кнопка ставок — открывает понятную модалку со ставкой
  const [betsOpen, setBetsOpen] = useState(false);
  // Таймер фазы — по часам СЕРВЕРА (см. useServerCountdown): телефон и ТВ
  // показывают одно число, отсчёт не замирает и не зависит от часов телефона
  const cd = useServerCountdown(priv, priv?.phaseTotalSeconds);

  useEffect(() => {
    setSelectedTarget(null);
    setVoteTarget(null);
    setShowConfirmVote(null);
  }, [priv?.phase, priv?.dayNumber]);

  // Гайд по моей роли (для модалки первого входа и кнопки «?»)
  useEffect(() => {
    if (!priv?.myRole) return;
    api('/api/guides?game=mountain_aul&kind=role')
      .then(d => {
        const g = (d.guides || []).find((x: any) => x.roleCode === priv.myRole);
        setRoleGuide(g || null);
      })
      .catch(() => {});
  }, [priv?.myRole]);

  if (!priv) {
    return (
      <div style={{ padding: 40, textAlign: 'center', opacity: 0.7 }}>
        Загрузка состояния игры…
      </div>
    );
  }

  const phase = priv.phase;
  const meta = PHASE_META[phase] || PHASE_META.reveal;
  // Секунды — по часам сервера (useServerCountdown); формат совпадает с ТВ
  const secondsLeft = cd.seconds;
  const totalPhaseSeconds = priv.phaseTotalSeconds || getTotalPhaseSeconds(phase, room.settings);
  const progressPct = totalPhaseSeconds > 0
    ? Math.round(Math.max(0, Math.min(1, cd.remaining / totalPhaseSeconds)) * 100)
    : 0;
  const timeStr = formatCountdown(cd.seconds);
  // Заголовок шапки: «Ночь 1», «Выступления · день 2», «Раздача ролей»
  const headerTitle = phase === 'night'
    ? `Ночь ${priv.dayNumber || 1}`
    : phase === 'reveal' || !(priv.dayNumber > 0) ? meta.name : `${meta.name} · день ${priv.dayNumber}`;

  if (phase === 'finished') {
    return <FinishedView priv={priv} />;
  }

  const isMafiaTeam = priv.myTeam === 'mafia';
  const teamColor = isMafiaTeam ? '#ef4444' : '#60a5fa';

  return (
    <div style={{
      // Экран НЕ прокручивается целиком: всё влезает в один экран,
      // а прокрутка — только внутри контента, если игроков очень много
      height: '100dvh',
      overflow: 'hidden',
      background: meta.bg,
      color: '#f1f5f9',
      padding: '10px 12px calc(10px + env(safe-area-inset-bottom, 0px))',
      display: 'flex',
      flexDirection: 'column',
      gap: 10,
    }}>
      <style>{ANIM_CSS}</style>

      {/* Шапка фазы — две строки, всегда видна. Раньше иконка, название, таймер и три
          кнопки стояли в один ряд: на 390 px названию оставалось ~0 px и оно
          переносилось по буквам. Теперь: строка 1 — название + таймер, строка 2 — действия */}
      <div className="ap-in" key={`${phase}-${priv.dayNumber}`} style={{
        padding: '10px 12px 10px 14px',
        borderRadius: 16,
        background: 'rgba(0,0,0,0.45)',
        border: `1px solid ${meta.color}66`,
        boxShadow: `0 0 24px ${meta.color}22`,
        flexShrink: 0,
        display: 'flex', flexDirection: 'column', gap: 8,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div className={phase === 'night' ? 'ap-float' : ''} style={{ filter: `drop-shadow(0 0 12px ${meta.color})`, flexShrink: 0 }}>
            <Icon name={meta.icon as any} size={34} color={meta.color} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{
              fontSize: 20, fontWeight: 700, lineHeight: 1.15,
              fontFamily: 'var(--font-display)',
              color: meta.color,
              whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
            }}>
              {headerTitle}
            </div>
            <div style={{ fontSize: 12, opacity: 0.78, marginTop: 2, lineHeight: 1.25 }}>{meta.instruction}</div>
          </div>
          {/* реакция (эмодзи) — видна на общем экране */}
          {onEmote && <ReactionButton onEmote={onEmote} emojis={emojis} />}
          <div style={{
            padding: '6px 12px', borderRadius: 12,
            background: 'rgba(0,0,0,0.6)',
            border: `1px solid ${secondsLeft <= 10 ? '#f87171' : meta.color}66`,
            fontSize: 22, fontWeight: 700, fontVariantNumeric: 'tabular-nums',
            color: secondsLeft <= 10 ? '#f87171' : meta.color,
            minWidth: 64, textAlign: 'center', flexShrink: 0,
            animation: secondsLeft <= 10 ? 'ap-blink 1s infinite' : undefined,
          }}>{timeStr}</div>
        </div>

        {phase !== 'reveal' && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {/* Кнопка ставок — отдельная, всегда под рукой */}
            {priv.bets?.enabled && (
              <button
                onClick={() => setBetsOpen(true)}
                title="Ставки"
                style={{
                  height: 34, padding: '0 12px 0 9px', borderRadius: 17, flexShrink: 0,
                  background: 'rgba(34,211,238,0.12)', color: '#22d3ee',
                  border: '1px solid #22d3ee77', fontSize: 13, fontWeight: 600,
                  cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6,
                }}
              ><Icon name="coins" size={15} color="#22d3ee" />Ставки</button>
            )}
            {/* Карточка роли — красивая карточка по нажатию */}
            <button
              onClick={() => setRoleCardOpen(true)}
              title="Моя роль"
              style={{
                height: 34, padding: '0 12px 0 9px', borderRadius: 17, flexShrink: 0,
                background: 'rgba(0,0,0,0.55)', color: '#e8ecf5',
                border: `1px solid ${teamColor}77`, fontSize: 13, fontWeight: 600,
                cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6,
              }}
            ><RoleIcon role={priv.myRole} size={18} color={teamColor} />Моя роль</button>
            {/* «?» — полный гайд по моей роли поверх партии */}
            <button
              onClick={() => setGuideOpen(true)}
              title="Гайд по моей роли"
              style={{
                height: 34, padding: '0 12px', borderRadius: 17, flexShrink: 0,
                background: 'rgba(0,0,0,0.55)', color: '#e8ecf5',
                border: `1px solid ${teamColor}77`, fontSize: 13, fontWeight: 600,
                cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6,
              }}
            ><span style={{ fontSize: 16, fontWeight: 700 }}>?</span>Гайд</button>
          </div>
        )}
      </div>

      {/* Прогресс-бар фазы */}
      <div style={{ height: 4, background: 'rgba(0,0,0,0.45)', borderRadius: 4, overflow: 'hidden', flexShrink: 0 }}>
        <div style={{
          height: '100%',
          width: `${progressPct}%`,
          background: `linear-gradient(90deg, ${meta.color}, ${meta.color}88)`,
          transition: 'width 0.5s linear',
          animation: 'ap-shimmer 1.6s ease-in-out infinite',
        }} />
      </div>

      {/* Контент фазы: занимает всё место между шапкой и низом экрана.
          Прокрутка только внутри этого блока — шапка и таймер всегда на месте */}
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflowY: 'auto', gap: 10 }}>
      {/* Фраза ведущего (если есть) */}
      {priv.phrase && (
        <div key={priv.phrase} className="ap-in2" style={{
          padding: '10px 14px', borderRadius: 14,
          background: 'rgba(0,0,0,0.4)', border: `1px solid ${meta.color}44`,
          fontSize: 13, lineHeight: 1.5, textAlign: 'center', opacity: 0.9,
          flexShrink: 0,
        }}>
          {priv.phrase}
        </div>
      )}

      {/* Контент по фазе */}
      {phase === 'reveal' && <RevealView priv={priv} onAction={onAction} />}
      {phase === 'night' && (
        <NightView
          priv={priv}
          myUserId={myUserId}
          selectedTarget={selectedTarget}
          setSelectedTarget={setSelectedTarget}
          onAction={onAction}
          onBet={onBet}
          onPredict={onPredict}
          balance={balance}
        />
      )}
      {phase === 'morning' && <MorningView priv={priv} />}
      {phase === 'speeches' && (
        <SpeechesView priv={priv} myUserId={myUserId} onAction={onAction} onBet={onBet} onPredict={onPredict} balance={balance} />
      )}
      {phase === 'day' && <DayView priv={priv} myUserId={myUserId} onPredict={onPredict} />}
      {phase === 'voting' && (
        <VotingView
          priv={priv}
          myUserId={myUserId}
          voteTarget={voteTarget}
          setVoteTarget={setVoteTarget}
          showConfirmVote={showConfirmVote}
          setShowConfirmVote={setShowConfirmVote}
          onAction={onAction}
          onBet={onBet}
          onPredict={onPredict}
          balance={balance}
        />
      )}
      {phase === 'vote_result' && <VoteResultView priv={priv} />}
      </div>

      {/* Модалка карточки роли при первом входе в игру */}
      {roleCardOpen && phase === 'reveal' && (
        <RoleGuideModal
          priv={priv} guide={roleGuide} teamColor={isMafiaTeam ? '#ef4444' : '#60a5fa'}
          firstEntry
          onClose={() => setRoleCardOpen(false)}
        />
      )}

      {/* Кнопка карты роли: красивая карточка в любой момент партии */}
      {roleCardOpen && phase !== 'reveal' && (
        <RoleCardModal
          priv={priv}
          onClose={() => setRoleCardOpen(false)}
        />
      )}

      {/* Отдельная модалка ставок: всё понятно в одном месте */}
      {betsOpen && (
        <BetsModal
          priv={priv}
          balance={balance}
          onBet={onBet}
          onClose={() => setBetsOpen(false)}
        />
      )}

      {/* «?» поверх партии — гайд роли, игра не останавливается */}
      {guideOpen && (
        <RoleGuideModal
          priv={priv} guide={roleGuide} teamColor={isMafiaTeam ? '#ef4444' : '#60a5fa'}
          onClose={() => setGuideOpen(false)}
        />
      )}
    </div>
  );
}

function getTotalPhaseSeconds(phase: string, settings: any): number {
  const s = settings || {};
  switch (phase) {
    case 'reveal': return parseInt(s.revealSeconds ?? '30', 10) || 30;
    case 'night': return parseInt(s.stageSeconds ?? '20', 10) || 20;
    case 'morning': return parseInt(s.morningSeconds ?? '15', 10) || 15;
    case 'speeches': return parseInt(s.speechSeconds ?? '25', 10) || 25;
    case 'day': return parseInt(s.daySeconds ?? '120', 10) || 120;
    case 'voting': return parseInt(s.votingSeconds ?? '30', 10) || 30;
    case 'vote_result': return parseInt(s.voteResultSeconds ?? '15', 10) || 15;
    default: return 0;
  }
}

/* ==================== REVEAL ==================== */

function RevealView({ priv, onAction }: { priv: any; onAction: (a: string, d?: any) => void }) {
  const isMafia = priv.myTeam === 'mafia';
  const isTamada = priv.myRole === 'tamada';
  const teammates = priv.mafiaTeammates || [];
  const [flipped, setFlipped] = useState(false);

  // Карта всегда начинается закрытой: при смене дня/новой игре — снова закрываем
  useEffect(() => { setFlipped(false); }, [priv?.dayNumber, priv?.ackTotal]);

  const acked = !!priv.ackSelf;
  const ackCount = priv.ackCount ?? 0;
  const ackTotal = priv.ackTotal ?? 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14, flex: 1 }}>
      {/* Переворачивающаяся карта роли */}
      <div className="ap-in" style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 14, minHeight: 340 }}>
        {!flipped ? (
          /* Лицо карты — рубашка. Роль физически НЕ отрисована в DOM, пока карта не перевернута:
             на любых устройствах (даже без поддержки 3D-трансформаций) роль не может «просвечивать». */
          <div
            onClick={() => setFlipped(true)}
            style={{
              flex: 1, minHeight: 340, cursor: 'pointer',
              borderRadius: 24, textAlign: 'center',
              display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12,
              background: 'linear-gradient(145deg, #1e1b4b, #0f172a)',
              border: '2px solid #6366f1',
              animation: 'aul-card-glow 2.4s ease-in-out infinite',
            }}
          >
            <style>{`
              @keyframes aul-card-glow { 0%, 100% { box-shadow: 0 0 40px rgba(99,102,241,0.35); } 50% { box-shadow: 0 0 70px rgba(99,102,241,0.6); } }
              @keyframes aul-tap-hint { 0%, 100% { transform: translateY(0); opacity: 0.8; } 50% { transform: translateY(-8px); opacity: 1; } }
              @keyframes aul-flip-in { 0% { transform: rotateY(90deg) scale(0.9); opacity: 0; } 60% { transform: rotateY(-8deg) scale(1.02); opacity: 1; } 100% { transform: rotateY(0) scale(1); opacity: 1; } }
            `}</style>
            <div className="ap-float" style={{ lineHeight: 1 }}><Icon name="cards" size={92} color="#c7d2fe" strokeWidth={1.3} /></div>
            <div style={{ fontSize: 22, fontWeight: 900, letterSpacing: 1 }}>Твоя роль — тайна</div>
            <div style={{ fontSize: 13, opacity: 0.75, lineHeight: 1.6, maxWidth: 300 }}>
              Нажми на карту, чтобы посмотреть.<br />Никому не показывай экран!
            </div>
            <div style={{
              marginTop: 6, padding: '8px 20px', borderRadius: 12,
              background: 'rgba(99,102,241,0.2)', border: '1px solid #6366f1aa',
              fontSize: 13, fontWeight: 700, color: '#c7d2fe',
              animation: 'aul-tap-hint 1.6s ease-in-out infinite',
            }}>
              Нажми, чтобы перевернуть
            </div>
          </div>
        ) : (
          /* Оборот — роль (рендерится только когда карта перевернута) */
          <div
            className="ap-pop"
            style={{
              flex: 1, minHeight: 340,
              borderRadius: 24, textAlign: 'center',
              padding: 20,
              display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6,
              background: isMafia
                ? 'linear-gradient(145deg, #450a0a, #1f2937)'
                : 'linear-gradient(145deg, #1e3a8a, #0f172a)',
              border: `2px solid ${isMafia ? '#ef4444' : '#60a5fa'}`,
              boxShadow: `0 0 40px ${isMafia ? 'rgba(239,68,68,0.35)' : 'rgba(96,165,250,0.35)'}`,
              animation: 'aul-flip-in 0.55s cubic-bezier(0.3, 0.9, 0.4, 1) both',
            }}
          >
            <style>{`
              @keyframes aul-flip-in { 0% { transform: rotateY(90deg) scale(0.9); opacity: 0; } 60% { transform: rotateY(-8deg) scale(1.02); opacity: 1; } 100% { transform: rotateY(0) scale(1); opacity: 1; } }
            `}</style>
            <div style={{ lineHeight: 1 }}><RoleIcon role={priv.myRole} size={84} color={isMafia ? '#fca5a5' : '#93c5fd'} /></div>
            <div style={{ fontSize: 24, fontWeight: 900, letterSpacing: 1 }}>
              {priv.myRoleName}
            </div>
            <div style={{
              display: 'inline-block', marginTop: 4,
              padding: '4px 12px', borderRadius: 10,
              background: isMafia ? 'rgba(239,68,68,0.2)' : 'rgba(96,165,250,0.2)',
              fontSize: 10, fontWeight: 700, letterSpacing: 1,
              color: isMafia ? '#fca5a5' : '#93c5fd',
              border: `1px solid ${isMafia ? '#ef444488' : '#60a5fa88'}`,
            }}>
              {isMafia ? 'КОМАНДА ЧУЖАКОВ' : 'КОМАНДА АУЛА'}
            </div>
            <div style={{ fontSize: 12, opacity: 0.85, lineHeight: 1.5, maxWidth: 320, marginTop: 6 }}>
              {priv.myRoleDescription}
            </div>
            {isTamada && (
              <div style={{
                marginTop: 6, padding: '8px 12px', borderRadius: 10,
                background: 'rgba(250,204,21,0.12)', border: '1px solid rgba(250,204,21,0.45)',
                fontSize: 11, fontWeight: 700, color: '#facc15',
              }}>
                Твой голос считается за два!
              </div>
            )}
            <button
              onClick={() => setFlipped(false)}
              style={{
                marginTop: 10, padding: '10px 22px', fontSize: 13, fontWeight: 800,
                background: 'rgba(0,0,0,0.5)', color: '#e8ecf5',
                border: '1px solid rgba(255,255,255,0.25)', borderRadius: 12,
                cursor: 'pointer',
              }}
            >
              Скрыть карту
            </button>
          </div>
        )}
      </div>

      {/* Кнопка ознакомления */}
      {flipped && !acked && (
        <button
          className="ap-in"
          onClick={() => onAction('acknowledge')}
          style={{
            width: '100%', padding: 18, fontSize: 17, fontWeight: 800,
            background: 'linear-gradient(90deg, #4ade80, #16a34a)',
            color: '#052e16', border: 'none', borderRadius: 16,
            cursor: 'pointer',
            boxShadow: '0 6px 24px rgba(74,222,128,0.45)',
          }}
        >
          Ознакомился
        </button>
      )}

      {acked && (
        <div className="ap-in" style={{
          padding: 16, borderRadius: 16, textAlign: 'center',
          background: 'rgba(74,222,128,0.1)', border: '1px solid rgba(74,222,128,0.45)',
        }}>
          <div style={{ fontSize: 16, fontWeight: 800, color: '#4ade80' }}>
            Ты ознакомился — жди остальных ({ackCount} / {ackTotal})
          </div>
          <div style={{
            marginTop: 8, height: 8, borderRadius: 4, overflow: 'hidden',
            background: 'rgba(0,0,0,0.4)',
          }}>
            <div style={{
              height: '100%', width: `${ackTotal ? (ackCount / ackTotal) * 100 : 0}%`,
              background: 'linear-gradient(90deg,#4ade80,#16a34a)',
              transition: 'width 0.4s ease',
            }} />
          </div>
          <div style={{ fontSize: 12, opacity: 0.7, marginTop: 6 }}>
            Игра начнётся, когда все посмотрят свои роли.
          </div>
        </div>
      )}

      {isMafia && teammates.length > 0 && flipped && (
        <div className="ap-in2" style={{
          padding: 14, borderRadius: 14,
          background: 'rgba(239,68,68,0.08)',
          border: '1px solid rgba(239,68,68,0.35)',
        }}>
          <div style={{ fontSize: 11, opacity: 0.7, letterSpacing: 1, textTransform: 'uppercase', marginBottom: 8 }}>
            Твоя команда альмастов
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {teammates.map((t: any) => (
              <span key={t.userId} style={{
                padding: '5px 10px', borderRadius: 8,
                background: 'rgba(239,68,68,0.18)',
                border: '1px solid rgba(239,68,68,0.4)',
                fontSize: 13, fontWeight: 700,
              }}><span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><RoleIcon role="mafia" size={13} color="#fca5a5" /> {t.nickname}</span></span>
            ))}
          </div>
          <div style={{ fontSize: 11, opacity: 0.6, marginTop: 8 }}>
            Договоритесь заранее ночью: убивайте согласованно.
          </div>
        </div>
      )}

      <div style={{
        padding: 14, borderRadius: 14,
        background: 'rgba(0,0,0,0.45)',
        border: '1px solid rgba(255,255,255,0.1)',
        fontSize: 12, opacity: 0.85, lineHeight: 1.6,
      }}>
        <b style={{ color: '#facc15' }}>Важно:</b> этот экран — только для тебя.
        На ТВ роли не показываются — там только список, кто ознакомился.
      </div>
    </div>
  );
}

/* ==================== NIGHT ==================== */

function NightView({
  priv, myUserId, selectedTarget, setSelectedTarget, onAction, onBet, onPredict, balance,
}: any) {
  // При изменении выбора альмастами подставляем текущую цель в селектор
  useEffect(() => {
    if (priv?.nightAction?.submitted && priv?.canChangeNightAction && selectedTarget === null) {
      setSelectedTarget(priv.nightAction.targetId ?? null);
    }
  }, [priv?.nightAction?.submitted, priv?.canChangeNightAction]);

  if (!priv.isAlive) return <DeadView priv={priv} phase="night" onBet={onBet} onPredict={onPredict} myUserId={myUserId} balance={balance} />;

  const hasActionRole = ['mafia', 'doctor', 'commissar', 'mistress'].includes(priv.myRole);

  if (!hasActionRole) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, flex: 1 }}>
        <div className="ap-in" style={{
          padding: 36, borderRadius: 20, textAlign: 'center',
          background: 'rgba(0,0,0,0.45)',
          border: '1px solid rgba(255,255,255,0.1)',
        }}>
          <div className="ap-float" style={{ display: 'flex', justifyContent: 'center' }}><Icon name="moon" size={68} color="#94a3b8" /></div>
          <div style={{ fontSize: 20, fontWeight: 800, marginTop: 10 }}>Ты спишь</div>
          <div style={{ fontSize: 13, opacity: 0.7, marginTop: 8, lineHeight: 1.5 }}>
            Ты — {priv.myRoleName}. Ночью ты не действуешь.<br />
            Жди утра — на ТВ объявят новости.
          </div>
        </div>
      </div>
    );
  }

  // Сейчас ход другой роли — ждём своей очереди
  if (priv.stageRole !== priv.myRole) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, flex: 1 }}>
        <div className="ap-in" style={{
          padding: 36, borderRadius: 20, textAlign: 'center',
          background: 'rgba(0,0,0,0.45)',
          border: '1px solid rgba(129,140,248,0.35)',
        }}>
          <div className="ap-float" style={{ display: 'flex', justifyContent: 'center' }}><Icon name="moon" size={68} color="#a5b4fc" /></div>
          <div style={{ fontSize: 20, fontWeight: 800, marginTop: 10, color: '#a5b4fc' }}>
            Сейчас ходит: {priv.stageRoleName || '…'}
          </div>
          <div style={{ fontSize: 13, opacity: 0.75, marginTop: 8, lineHeight: 1.5 }}>
            {priv.stageTotal > 0 && `Стадия ${priv.stageNumber} из ${priv.stageTotal}. `}
            {priv.nightAction?.submitted
              ? 'Свой выбор ты уже сделал.'
              : 'Жди своей очереди — на ТВ объявят, когда ходить тебе.'}
          </div>
        </div>
        {priv.myRole === 'commissar' && priv.checkResults?.length > 0 && (
          <CheckResults priv={priv} />
        )}
        <div style={{ fontSize: 11, opacity: 0.5, textAlign: 'center', marginTop: 'auto' }}>
          Твоя роль: <RoleIcon role={priv.myRole} size={13} /> {priv.myRoleName}
        </div>
      </div>
    );
  }

  // Наш ход
  const submitted = priv.nightAction?.submitted;
  const myTargetId = priv.nightAction?.targetId;
  const targetPlayer = priv.alivePlayers.find((p: any) => p.userId === myTargetId);

  const roleConfig: Record<string, { title: string; hint: string; color: string; verb: string }> = {
    mafia: {
      title: 'Выбери жертву',
      hint: priv.mafiaTeammates?.length
        ? `Альмастов в команде: ${priv.mafiaTeammates.length + 1} (включая тебя). Согласуй жертву: убьёт тот, чей выбор выбран большинством.`
        : 'Этой ночью альмаст убьёт выбранного горца. Если лекарь успеет — жертва выживет.',
      color: '#ef4444', verb: 'убить',
    },
    doctor: {
      title: 'Кого лечить?',
      hint: priv.doctorSelfHeal === false
        ? 'Если альмаст выберет этого же игрока — жертва выживет. Себя лечить в этой игре нельзя, как и одного и того же две ночи подряд.'
        : 'Если альмаст выберет этого же игрока — жертва выживет. Себя лечить можно, но нельзя лечить одного и того же две ночи подряд.',
      color: '#4ade80', verb: 'лечить',
    },
    commissar: {
      title: 'Кого проверить?',
      hint: 'Ты узнаешь, альмаст ли этот игрок. Результат придёт ночью.',
      color: '#60a5fa', verb: 'проверить',
    },
    mistress: {
      title: 'Кого заблокировать?',
      hint: 'Его ночное действие не сработает. Если это альмаст — жертва выживет. Нельзя блокировать одного и того же две ночи подряд.',
      color: '#ec4899', verb: 'заблокировать',
    },
  };
  const cfg = roleConfig[priv.myRole] || roleConfig.mafia;

  if (submitted && targetPlayer && !(priv.myRole === 'mafia' && priv.canChangeNightAction && (priv.mafiaPicks?.length ?? 0) > 1)) {
    // Следопыт: сразу после подтверждения — красивая карточка с результатом проверки
    if (priv.myRole === 'commissar' && priv.nightCheckResult) {
      return <CheckRevealCard priv={priv} result={priv.nightCheckResult} />;
    }
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, flex: 1 }}>
        <div className="ap-pop" style={{
          padding: 28, borderRadius: 20, textAlign: 'center',
          background: `linear-gradient(145deg, ${cfg.color}22, rgba(0,0,0,0.5))`,
          border: `2px solid ${cfg.color}88`,
          boxShadow: `0 0 32px ${cfg.color}33`,
        }}>
          <div style={{ display: 'flex', justifyContent: 'center' }}><Icon name="trophy" size={54} color={cfg.color} /></div>
          <div style={{ fontSize: 20, fontWeight: 800, marginTop: 10, color: cfg.color }}>
            Выбор сделан
          </div>
          <div style={{ fontSize: 15, opacity: 0.85, marginTop: 8 }}>
            Ты выбрал: <b>{targetPlayer.nickname}</b>
          </div>
          <div style={{ fontSize: 12, opacity: 0.65, marginTop: 12 }}>
            Жди утра…
          </div>
        </div>
      </div>
    );
  }

  // Совместное решение альмастов: кто кого выбрал сейчас + статус согласия
  const showJointMafia = priv.myRole === 'mafia'
    && (priv.mafiaPicks?.length ?? 0) > 1
    && priv.stageRole === 'mafia';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, flex: 1 }}>
      <div className={`ap-in ${priv.myTurn ? 'ap-glow' : ''}`} style={{
        padding: 16, borderRadius: 14, textAlign: 'center',
        background: `linear-gradient(145deg, ${cfg.color}22, rgba(0,0,0,0.5))`,
        border: `1px solid ${cfg.color}88`,
      }}>
        <div style={{ fontSize: 20, fontWeight: 800 }}>
          {submitted && priv.canChangeNightAction ? 'Измени свой выбор' : cfg.title}
        </div>
        <div style={{ fontSize: 12, opacity: 0.75, marginTop: 6, lineHeight: 1.5 }}>
          {showJointMafia
            ? 'Вы выбираете жертву СОВМЕСТНО: договоритесь и выберите одну и ту же цель — стадия закончится досрочно. Выбор можно менять до конца хода.'
            : cfg.hint}
        </div>
      </div>

      {showJointMafia && <MafiaPicks priv={priv} myUserId={myUserId} />}

      <div style={{ fontSize: 12, opacity: 0.65, letterSpacing: 1, textTransform: 'uppercase', marginTop: 4 }}>
        Выбери игрока
      </div>

      {/* Сетка в 2 колонки: даже 20+ игроков видны почти без прокрутки */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
        {priv.alivePlayers
          .filter((p: any) => {
            if (p.userId === myUserId) {
              // Себя можно выбрать только лекарю, и только если это разрешено настройками
              return priv.myRole === 'doctor' && priv.doctorSelfHeal !== false;
            }
            return true;
          })
          .map((p: any) => {
            const isSel = selectedTarget === p.userId;
            const isMe = p.userId === myUserId;
            const isLastNight = p.userId === priv.lastHealTarget || p.userId === priv.lastBlockTarget;
            return (
              <button
                key={p.userId}
                className={isSel ? 'ap-pop' : 'ap-in'}
                onClick={() => setSelectedTarget(p.userId)}
                style={{
                  padding: '10px 12px',
                  borderRadius: 12,
                  textAlign: 'left',
                  background: isSel ? `${cfg.color}33` : 'rgba(0,0,0,0.4)',
                  border: isSel ? `2px solid ${cfg.color}` : '1px solid rgba(255,255,255,0.1)',
                  color: '#f1f5f9',
                  fontSize: 14, fontWeight: 600,
                  cursor: 'pointer',
                  display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                  transition: 'all 0.15s',
                  boxShadow: isSel ? `0 0 20px ${cfg.color}44` : 'none',
                  opacity: isLastNight && !isSel ? 0.55 : 1,
                }}
              >
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.nickname}</span>
                <span style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                  {isLastNight && !isSel && (
                    <span style={{
                      fontSize: 9, padding: '2px 6px', borderRadius: 6,
                      background: 'rgba(250,204,21,0.15)',
                      border: '1px solid rgba(250,204,21,0.4)',
                      color: '#facc15',
                    }}>был(а)</span>
                  )}
                  {isMe && (
                    <span style={{
                      fontSize: 9, padding: '2px 6px', borderRadius: 6,
                      background: 'rgba(255,255,255,0.1)',
                    }}>ты</span>
                  )}
                  {isSel && <span style={{ fontSize: 18, color: cfg.color }}>●</span>}
                  {showJointMafia && (() => {
                    const pickers = priv.mafiaPicks.filter((m: any) => m.targetId === p.userId);
                    if (!pickers.length) return null;
                    return (
                      <span style={{
                        fontSize: 9, padding: '2px 6px', borderRadius: 6,
                        background: 'rgba(239,68,68,0.22)', border: '1px solid rgba(239,68,68,0.5)',
                        color: '#fca5a5', fontWeight: 700,
                      }}>
                        {pickers.map((m: any) => m.nickname).join(', ')}
                      </span>
                    );
                  })()}
                </span>
              </button>
            );
          })}
      </div>

      <div style={{ position: 'sticky', bottom: 14, marginTop: 'auto', paddingTop: 8 }}>
        <button
          disabled={!selectedTarget}
          onClick={() => { if (selectedTarget) onAction('night_action', { targetId: selectedTarget }); }}
          style={{
            width: '100%',
            padding: 18, fontSize: 17, fontWeight: 800,
            background: selectedTarget
              ? `linear-gradient(90deg, ${cfg.color}, ${cfg.color}cc)`
              : 'rgba(255,255,255,0.1)',
            color: '#fff',
            border: 'none', borderRadius: 16,
            cursor: selectedTarget ? 'pointer' : 'not-allowed',
            boxShadow: selectedTarget ? `0 6px 24px ${cfg.color}66` : 'none',
            opacity: selectedTarget ? 1 : 0.4,
            transition: 'transform 0.1s',
          }}
        >
          {selectedTarget
            ? (submitted && priv.canChangeNightAction
              ? 'Изменить выбор'
              : `Подтвердить: ${cfg.verb}`)
            : 'Сначала выбери игрока'}
        </button>
      </div>

      {priv.myRole === 'commissar' && priv.checkResults?.length > 0 && (
        <CheckResults priv={priv} />
      )}
    </div>
  );
}

/** Совместное решение альмастов: кто какую цель выбрал прямо сейчас */
function MafiaPicks({ priv, myUserId }: any) {
  const picks: any[] = priv.mafiaPicks || [];
  const withTarget = picks.filter((m: any) => m.targetId !== null);
  const targets = new Map<number, string[]>();
  for (const m of picks) {
    if (m.targetId === null) continue;
    const arr = targets.get(m.targetId) || [];
    arr.push(m.nickname);
    targets.set(m.targetId, arr);
  }
  const unanimous = withTarget.length === picks.length && targets.size === 1;
  const nameOf = (uid: number) =>
    priv.alivePlayers.find((p: any) => p.userId === uid)?.nickname || `#${uid}`;

  return (
    <div className="ap-in" style={{
      padding: 12, borderRadius: 14,
      background: unanimous ? 'rgba(22,101,52,0.25)' : 'rgba(0,0,0,0.4)',
      border: unanimous ? '1px solid rgba(74,222,128,0.6)' : '1px solid rgba(239,68,68,0.35)',
    }}>
      <div style={{
        fontSize: 11, letterSpacing: 1, textTransform: 'uppercase', marginBottom: 8,
        color: unanimous ? '#4ade80' : '#fca5a5', fontWeight: 800,
      }}>
        {unanimous
          ? 'Договорились! Стадия завершится досрочно'
          : `Выбираете вместе: выбрали ${withTarget.length} из ${picks.length}`}
      </div>
      {[...targets.entries()].map(([uid, names]) => (
        <div key={uid} style={{
          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          padding: '6px 10px', borderRadius: 10, marginBottom: 6,
          background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.3)',
          fontSize: 13,
        }}>
          <span style={{ fontWeight: 700 }}>{nameOf(uid)}</span>
          <span style={{ opacity: 0.8 }}>{names.join(', ')}</span>
        </div>
      ))}
      {picks.filter((m: any) => m.targetId === null).length > 0 && (
        <div style={{ fontSize: 12, opacity: 0.6 }}>
          Ещё не выбрали: {picks.filter((m: any) => m.targetId === null).map((m: any) =>
            m.userId === myUserId ? 'ты' : m.nickname).join(', ')}
        </div>
      )}
    </div>
  );
}

function CheckResults({ priv }: { priv: any }) {
  return (
    <div className="ap-in2" style={{ padding: 12, background: 'rgba(0,0,0,0.45)', borderRadius: 14, border: '1px solid rgba(96,165,250,0.3)' }}>
      <div style={{ fontSize: 11, opacity: 0.6, marginBottom: 8, letterSpacing: 1, textTransform: 'uppercase', color: '#60a5fa' }}>
        Дневник следопыта — все проверки
      </div>
      {priv.checkResults.map((c: any, i: number) => {
        const target = priv.alivePlayers.find((p: any) => p.userId === c.targetId)
          || priv.deadPlayers.find((p: any) => p.userId === c.targetId);
        const mafia = !!c.isMafia;
        return (
          <div key={i} style={{
            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
            padding: '8px 12px', marginBottom: 5, borderRadius: 11,
            background: mafia ? 'rgba(239,68,68,0.12)' : 'rgba(74,222,128,0.1)',
            border: `1px solid ${mafia ? 'rgba(239,68,68,0.45)' : 'rgba(74,222,128,0.4)'}`,
            fontSize: 13, fontWeight: 700,
          }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
              <RoleIcon role={mafia ? 'mafia' : 'civilian'} size={15} color={mafia ? '#fca5a5' : '#4ade80'} />
              {target?.nickname || `#${c.targetId}`}
              <span style={{ fontSize: 10, opacity: 0.55, fontWeight: 600 }}>ночь {c.dayNumber}</span>
            </span>
            <span style={{ color: mafia ? '#f87171' : '#4ade80', fontWeight: 900 }}>
              {mafia ? 'АЛЬМАСТ!' : 'СВОЙ'}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Мгновенная красивая карточка результата проверки следопыта:
 * появляется СРАЗУ после нажатия «Подтвердить», не дожидаясь конца ночи.
 */
function CheckRevealCard({ priv, result }: { priv: any; result: { targetId: number; isMafia: boolean } }) {
  const mafia = !!result.isMafia;
  const target = priv.alivePlayers.find((p: any) => p.userId === result.targetId)
    || priv.deadPlayers.find((p: any) => p.userId === result.targetId);
  const color = mafia ? '#ef4444' : '#4ade80';
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14, flex: 1, justifyContent: 'center' }}>
      <div className="ap-pop" style={{
        padding: 26, borderRadius: 22, textAlign: 'center',
        background: mafia
          ? 'linear-gradient(160deg, #450a0a, rgba(0,0,0,0.65))'
          : 'linear-gradient(160deg, #052e16, rgba(0,0,0,0.65))',
        border: `3px solid ${color}`,
        boxShadow: `0 0 48px ${color}55`,
      }}>
        <style>{`@keyframes aul-check-pop { 0% { transform: scale(0.4) rotate(-8deg); opacity: 0; } 60% { transform: scale(1.18) rotate(2deg); } 100% { transform: scale(1) rotate(0); opacity: 1; } }`}</style>
        <div style={{ fontSize: 12, letterSpacing: 2, opacity: 0.7, textTransform: 'uppercase' }}>
          Результат проверки
        </div>
        <div style={{ margin: '14px 0', animation: 'aul-check-pop 0.6s cubic-bezier(0.3, 1.2, 0.4, 1) both' }}>
          <RoleIcon role={mafia ? 'mafia' : 'civilian'} size={110} color={color} />
        </div>
        <div style={{ fontSize: 21, fontWeight: 800, opacity: 0.9 }}>{target?.nickname || `#${result.targetId}`}</div>
        <div style={{
          fontSize: 42, fontWeight: 900, color, marginTop: 8, letterSpacing: 2,
          textShadow: `0 0 30px ${color}88`,
        }}>
          {mafia ? 'АЛЬМАСТ!' : 'СВОЙ'}
        </div>
        <div style={{ fontSize: 12, opacity: 0.65, marginTop: 12, lineHeight: 1.5 }}>
          {mafia
            ? 'Орёл не ошибается — ты нашёл врага аула. Утром расскажи аулу!'
            : 'Этот горец чист. Продолжай искать альмастов.'}
        </div>
      </div>
      <CheckResults priv={priv} />
    </div>
  );
}

/* ==================== MORNING ==================== */

function MorningView({ priv }: { priv: any }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14, flex: 1 }}>
      <div className="ap-in" style={{
        padding: 36, borderRadius: 20, textAlign: 'center',
        background: 'rgba(0,0,0,0.45)',
        border: '1px solid rgba(255,255,255,0.1)',
      }}>
        <div className="ap-float" style={{ display: 'flex', justifyContent: 'center' }}><Icon name="sun" size={68} color="#fbbf24" /></div>
        <div style={{ fontSize: 20, fontWeight: 800, marginTop: 10 }}>Наступило утро</div>
        <div style={{ fontSize: 13, opacity: 0.7, marginTop: 8, lineHeight: 1.5 }}>
          Посмотри на ТВ — там объявят, кто не пережил ночь.
        </div>
      </div>
      <div className="ap-in2" style={{
        padding: 14, borderRadius: 14,
        background: 'rgba(0,0,0,0.4)',
        border: '1px solid rgba(255,255,255,0.1)',
      }}>
        <div style={{ fontSize: 11, opacity: 0.6, letterSpacing: 1, textTransform: 'uppercase', marginBottom: 8 }}>
          В ауле сейчас
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {priv.alivePlayers.map((p: any) => (
            <span key={p.userId} style={{
              padding: '4px 10px', borderRadius: 8,
              background: 'rgba(74,222,128,0.15)',
              border: '1px solid rgba(74,222,128,0.3)',
              fontSize: 12, fontWeight: 600,
            }}>{p.nickname}</span>
          ))}
        </div>
      </div>
      <div style={{ fontSize: 11, opacity: 0.5, textAlign: 'center' }}>
        Твоя роль: <RoleIcon role={priv.myRole} size={13} /> {priv.myRoleName}
      </div>
    </div>
  );
}

/* ==================== SPEECHES ==================== */

function SpeechesView({ priv, myUserId, onAction, onBet, onPredict, balance }: { priv: any; myUserId: number; onAction: (a: string, d?: any) => void; onBet?: any; onPredict?: any; balance?: number }) {
  if (!priv.isAlive) return <DeadView priv={priv} phase="speeches" onBet={onBet} onPredict={onPredict} myUserId={myUserId} balance={balance} />;

  const sp = priv.speech || {};
  const isMyTurn = !!sp.isMyTurn;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14, flex: 1 }}>
      {isMyTurn ? (
        <div className="ap-glow ap-in" style={{
          padding: 28, borderRadius: 20, textAlign: 'center',
          background: 'linear-gradient(145deg, #4a1d96cc, rgba(0,0,0,0.5))',
          border: '2px solid #c084fc',
          boxShadow: '0 0 32px rgba(192,132,252,0.35)',
        }}>
          <div className="ap-float" style={{ display: 'flex', justifyContent: 'center' }}><Icon name="scroll" size={58} color="#c084fc" /></div>
          <div style={{ fontSize: 24, fontWeight: 900, marginTop: 10, color: '#c084fc' }}>
            Сейчас говоришь ТЫ
          </div>
          <div style={{ fontSize: 13, opacity: 0.8, marginTop: 8, lineHeight: 1.5 }}>
            Выступление {sp.index} из {sp.total}. Расскажи аулу о своих подозрениях.
            Когда закончишь — нажми кнопку внизу.
          </div>
        </div>
      ) : (
        <div className="ap-in" style={{
          padding: 28, borderRadius: 20, textAlign: 'center',
          background: 'rgba(0,0,0,0.45)',
          border: '1px solid rgba(192,132,252,0.4)',
        }}>
          <div className="ap-float" style={{ display: 'flex', justifyContent: 'center' }}><Icon name="scroll" size={52} color="#c084fc" /></div>
          <div style={{ fontSize: 15, opacity: 0.7, marginTop: 8 }}>Сейчас говорит</div>
          <div style={{ fontSize: 28, fontWeight: 900, color: '#c084fc', marginTop: 4 }}>
            {sp.speakerName || '…'}
          </div>
          <div style={{ fontSize: 12, opacity: 0.7, marginTop: 8 }}>
            Выступление {sp.index} из {sp.total} · слушаем молча
          </div>
        </div>
      )}

      {/* Очередь выступающих */}
      <div className="ap-in2" style={{
        padding: 14, borderRadius: 14,
        background: 'rgba(0,0,0,0.4)',
        border: '1px solid rgba(255,255,255,0.1)',
      }}>
        <div style={{ fontSize: 11, opacity: 0.6, letterSpacing: 1, textTransform: 'uppercase', marginBottom: 8 }}>
          {isMyTurn ? 'Дальше выступают' : 'Очередь выступлений'}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {(sp.upcoming || []).slice(0, 10).map((p: any, i: number) => (
            <span key={p.userId} className="ap-in" style={{
              animationDelay: `${Math.min(i * 0.04, 0.8)}s`,
              padding: '4px 10px', borderRadius: 8,
              background: p.userId === myUserId ? 'rgba(192,132,252,0.25)' : 'rgba(148,163,184,0.12)',
              border: p.userId === myUserId ? '1px solid rgba(192,132,252,0.5)' : '1px solid rgba(148,163,184,0.3)',
              fontSize: 12, fontWeight: 600,
            }}>{i + 1}. {p.nickname}</span>
          ))}
          {(sp.upcoming || []).length === 0 && (
            <span style={{ fontSize: 12, opacity: 0.5 }}>
              {isMyTurn ? 'Ты последний выступающий' : 'Это последнее выступление'}
            </span>
          )}
        </div>
      </div>

      {isMyTurn && (
        <div style={{ position: 'sticky', bottom: 14, marginTop: 'auto', paddingTop: 8 }}>
          <button
            className="ap-in"
            onClick={() => onAction('speech_done')}
            style={{
              width: '100%', padding: 18, fontSize: 17, fontWeight: 800,
              background: 'linear-gradient(90deg, #c084fc, #8b5cf6)',
              color: '#fff', border: 'none', borderRadius: 16,
              cursor: 'pointer',
              boxShadow: '0 6px 24px rgba(192,132,252,0.45)',
            }}
          >
            Я закончил говорить — передать слово
          </button>
          <div style={{ fontSize: 11, opacity: 0.6, textAlign: 'center', marginTop: 6 }}>
            Больше сказать нечего? Передай слово следующему или жди таймера.
          </div>
        </div>
      )}

      <div style={{ fontSize: 11, opacity: 0.5, textAlign: 'center' }}>
        Твоя роль: <RoleIcon role={priv.myRole} size={13} /> {priv.myRoleName}
      </div>
    </div>
  );
}

/* ==================== DAY ==================== */

function DayView({ priv, myUserId, onPredict }: { priv: any; myUserId?: number; onPredict?: any }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14, flex: 1 }}>
      <div className="ap-in" style={{
        padding: 36, borderRadius: 20, textAlign: 'center',
        background: 'rgba(0,0,0,0.45)',
        border: '1px solid rgba(255,255,255,0.1)',
      }}>
        <div className="ap-float" style={{ display: 'flex', justifyContent: 'center' }}><Icon name="chat" size={66} color="#67e8f9" /></div>
        <div style={{ fontSize: 20, fontWeight: 800, marginTop: 10 }}>Общее обсуждение</div>
        <div style={{ fontSize: 13, opacity: 0.7, marginTop: 8, lineHeight: 1.5 }}>
          Выступления закончены. Спрашивай, спорь, сомневайся — и слушай ответы.
        </div>
      </div>

      <PredictionPanel priv={priv} myUserId={myUserId} onPredict={onPredict} />

      <div className="ap-in2" style={{
        padding: 14, borderRadius: 14,
        background: 'rgba(0,0,0,0.4)',
        border: '1px solid rgba(255,255,255,0.1)',
      }}>
        <div style={{ fontSize: 11, opacity: 0.6, letterSpacing: 1, textTransform: 'uppercase', marginBottom: 8 }}>
          В ауле сейчас
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {priv.alivePlayers.map((p: any) => (
            <span key={p.userId} style={{
              padding: '4px 10px', borderRadius: 8,
              background: 'rgba(74,222,128,0.15)',
              border: '1px solid rgba(74,222,128,0.3)',
              fontSize: 12, fontWeight: 600,
            }}>{p.nickname}</span>
          ))}
        </div>
      </div>

      <div style={{ fontSize: 11, opacity: 0.5, textAlign: 'center' }}>
        Твоя роль: <RoleIcon role={priv.myRole} size={13} /> {priv.myRoleName}
        {!priv.isAlive && ' · ты мёртв'}
      </div>
    </div>
  );
}

/* ==================== VOTING ==================== */

function VotingView({
  priv, myUserId, voteTarget, setVoteTarget, showConfirmVote, setShowConfirmVote, onAction, onBet, onPredict, balance,
}: any) {
  if (!priv.isAlive) return <DeadView priv={priv} phase="voting" onBet={onBet} onPredict={onPredict} myUserId={myUserId} balance={balance} />;

  const hasVoted = priv.myVote !== null && priv.myVote !== undefined;

  if (hasVoted) {
    const votedFor = priv.myVote
      ? priv.alivePlayers.find((p: any) => p.userId === priv.myVote)
      : null;
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, flex: 1 }}>
        <div className="ap-pop" style={{
          padding: 28, borderRadius: 20, textAlign: 'center',
          background: 'linear-gradient(145deg, #be185d22, rgba(0,0,0,0.5))',
          border: '2px solid #ec489988',
          boxShadow: '0 0 32px rgba(236,72,153,0.3)',
        }}>
          <div style={{ display: 'flex', justifyContent: 'center' }}><Icon name="trophy" size={54} color="#ec4899" /></div>
          <div style={{ fontSize: 20, fontWeight: 800, marginTop: 10, color: '#ec4899' }}>
            Голос учтён
          </div>
          <div style={{ fontSize: 15, opacity: 0.85, marginTop: 8 }}>
            {votedFor ? `Ты проголосовал за: ${votedFor.nickname}` : 'Ты воздержался'}
          </div>
          {priv.liveVotes && Object.keys(priv.liveVotes).length > 0 && (
            <div style={{ marginTop: 14, textAlign: 'left' }}>
              <div style={{ fontSize: 11, opacity: 0.6, letterSpacing: 1, textTransform: 'uppercase', marginBottom: 6 }}>
                Живой счёт голосов
              </div>
              {Object.entries(priv.liveVotes).sort((a: any, b: any) => b[1] - a[1]).map(([uid, cnt]: any) => {
                const p = priv.alivePlayers.find((x: any) => x.userId === Number(uid));
                return (
                  <div key={uid} style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0', fontSize: 13 }}>
                    <span>{p?.nickname || `#${uid}`}</span>
                    <span style={{ color: '#ec4899', fontWeight: 800 }}>{cnt}</span>
                  </div>
                );
              })}
            </div>
          )}
          <div style={{ fontSize: 12, opacity: 0.65, marginTop: 12 }}>
            Жди, пока проголосуют остальные…
          </div>
        </div>
      </div>
    );
  }

  if (showConfirmVote !== null) {
    const target = priv.alivePlayers.find((p: any) => p.userId === showConfirmVote);
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, flex: 1 }}>
        <div className="ap-in" style={{
          padding: 28, borderRadius: 20, textAlign: 'center',
          background: 'rgba(0,0,0,0.5)',
          border: '2px solid #ec4899',
        }}>
          <div style={{ display: 'flex', justifyContent: 'center' }}><Icon name="urn" size={44} color="#f9a8d4" /></div>
          <div style={{ fontSize: 20, fontWeight: 800, marginTop: 8 }}>
            Изгнать {target?.nickname}?
          </div>
          <div style={{ fontSize: 13, opacity: 0.75, marginTop: 8, lineHeight: 1.5 }}>
            Ты уверен? Голос нельзя изменить.
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 'auto' }}>
          <button
            className="ap-in2"
            onClick={() => { onAction('vote', { targetId: showConfirmVote }); setShowConfirmVote(null); }}
            style={{
              width: '100%', padding: 18, fontSize: 17, fontWeight: 800,
              background: 'linear-gradient(90deg, #ec4899, #be185d)',
              color: '#fff', border: 'none', borderRadius: 16,
              boxShadow: '0 6px 24px rgba(236,72,153,0.5)',
              cursor: 'pointer',
            }}
          >
            Да, изгнать
          </button>
          <button
            onClick={() => setShowConfirmVote(null)}
            style={{
              width: '100%', padding: 16, fontSize: 15, fontWeight: 700,
              background: 'rgba(255,255,255,0.08)',
              color: '#f1f5f9',
              border: '1px solid rgba(255,255,255,0.15)',
              borderRadius: 14, cursor: 'pointer',
            }}
          >
            ← Вернуться к выбору
          </button>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, flex: 1 }}>
      <div className="ap-in" style={{
        padding: 16, borderRadius: 14, textAlign: 'center',
        background: 'linear-gradient(145deg, #831843, rgba(0,0,0,0.5))',
        border: '1px solid #be185d88',
      }}>
        <div style={{ fontSize: 20, fontWeight: 800 }}>Кого изгнать из аула?</div>
        <div style={{ fontSize: 12, opacity: 0.75, marginTop: 6 }}>
          {priv.voteWeight > 1
            ? `Твой голос — тхамада — считается за ${priv.voteWeight}. Большинство решает судьбу.`
            : 'Один голос — один игрок. Большинство решает судьбу.'}
        </div>
        {priv.liveVotes && (
          <div style={{ fontSize: 12, fontWeight: 700, color: '#f9a8d4', marginTop: 6 }}>
            ⏱ Голоса видны всем в реальном времени
          </div>
        )}
      </div>

      <div style={{ fontSize: 12, opacity: 0.65, letterSpacing: 1, textTransform: 'uppercase', marginTop: 4 }}>
        Выбери подозреваемого
      </div>

      {/* Сетка в 2 колонки — всё видно сразу, без долгой прокрутки */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
        {priv.alivePlayers
          .filter((p: any) => p.userId !== myUserId)
          .map((p: any) => {
            const isSel = voteTarget === p.userId;
            const lv = (priv.liveVotes || {}) as Record<number, number>;
            const votes = priv.liveVotes ? (lv[p.userId] || 0) : 0;
            const leader = votes > 0 && votes === Math.max(0, ...Object.values(lv));
            return (
              <button
                key={p.userId}
                className={isSel ? 'ap-pop' : 'ap-in'}
                onClick={() => setVoteTarget(p.userId)}
                style={{
                  padding: '10px 12px',
                  borderRadius: 12,
                  textAlign: 'left',
                  background: isSel ? 'rgba(236,72,153,0.25)' : 'rgba(0,0,0,0.4)',
                  border: isSel ? '2px solid #ec4899' : leader ? '1px solid #f9a8d488' : '1px solid rgba(255,255,255,0.1)',
                  color: '#f1f5f9',
                  fontSize: 14, fontWeight: 600,
                  cursor: 'pointer',
                  display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                  transition: 'all 0.15s',
                  boxShadow: isSel ? '0 0 20px rgba(236,72,153,0.4)' : 'none',
                }}
              >
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.nickname}</span>
                <span style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                  {votes > 0 && (
                    <span key={votes} className="ap-pop" style={{
                      padding: '2px 8px', borderRadius: 9,
                      background: leader ? '#ec4899' : 'rgba(236,72,153,0.25)',
                      border: '1px solid #ec4899',
                      color: '#fff', fontSize: 12, fontWeight: 800,
                    }}>{votes}</span>
                  )}
                  {isSel && <span style={{ fontSize: 18, color: '#ec4899' }}>●</span>}
                </span>
              </button>
            );
          })}
      </div>

      <div style={{ position: 'sticky', bottom: 14, marginTop: 'auto', paddingTop: 8, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <button
          disabled={!voteTarget}
          onClick={() => { if (voteTarget) setShowConfirmVote(voteTarget); }}
          style={{
            width: '100%', padding: 18, fontSize: 17, fontWeight: 800,
            background: voteTarget
              ? 'linear-gradient(90deg, #ec4899, #be185d)'
              : 'rgba(255,255,255,0.1)',
            color: '#fff',
            border: 'none', borderRadius: 16,
            cursor: voteTarget ? 'pointer' : 'not-allowed',
            boxShadow: voteTarget ? '0 6px 24px rgba(236,72,153,0.5)' : 'none',
            opacity: voteTarget ? 1 : 0.4,
          }}
        >
          {voteTarget ? 'Изгнать' : 'Сначала выбери игрока'}
        </button>
        {priv.allowAbstain !== false && (
          <button
            onClick={() => { onAction('vote', { targetId: null }); }}
            style={{
              width: '100%', padding: 14, fontSize: 14, fontWeight: 700,
              background: 'rgba(255,255,255,0.06)',
              color: '#f1f5f9',
              border: '1px solid rgba(255,255,255,0.15)',
              borderRadius: 12, cursor: 'pointer',
            }}
          >
            Воздержаться
          </button>
        )}
      </div>
    </div>
  );
}

/* ==================== VOTE RESULT ==================== */

function VoteResultView({ priv }: { priv: any }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14, flex: 1 }}>
      <div className="ap-in" style={{
        padding: 36, borderRadius: 20, textAlign: 'center',
        background: 'rgba(0,0,0,0.45)',
        border: '1px solid rgba(255,255,255,0.1)',
      }}>
        <div className="ap-float" style={{ display: 'flex', justifyContent: 'center' }}><Icon name="scales" size={64} color="#f87171" /></div>
        <div style={{ fontSize: 20, fontWeight: 800, marginTop: 10 }}>Итог голосования</div>
        <div style={{ fontSize: 13, opacity: 0.7, marginTop: 8, lineHeight: 1.5 }}>
          Аул сделал свой выбор. Смотри на ТВ — там объявят результат.
        </div>
      </div>
      <div style={{ fontSize: 11, opacity: 0.5, textAlign: 'center' }}>
        Твоя роль: <RoleIcon role={priv.myRole} size={13} /> {priv.myRoleName}
      </div>
    </div>
  );
}

/* ==================== DEAD + СТАВКА НАБЛЮДАТЕЛЯ ==================== */

/* ==================== ПРОГНОЗ РОЛИ («Амир — мафия») ==================== */

const PREDICT_ROLES: Array<{ id: string; name: string }> = [
  { id: 'mafia', name: 'Альмаст' },
  { id: 'commissar', name: 'Следопыт' },
  { id: 'doctor', name: 'Лекарь' },
  { id: 'mistress', name: 'Заговорщик' },
  { id: 'tamada', name: 'Тхамада' },
  { id: 'civilian', name: 'Горец' },
];

/**
 * Панель прогнозов ролей: «Игрок X — Альмаст». Публично, анонс уходит на ТВ.
 * Алгоритм платит больше за РАННИЕ верные прогнозы: день 1 — ×3,
 * в концовке (когда всё ясно) — сильно меньше. Про выбывшего прогнозировать нельзя.
 */
function PredictionPanel({ priv, myUserId, onPredict }: { priv: any; myUserId?: number; onPredict?: any }) {
  const [open, setOpen] = useState(false);
  const [mine, setMine] = useState<any[]>([]);
  const [maxPer, setMaxPer] = useState(3);
  const [mult, setMult] = useState<{ dayNumber: number; multiplier: number; base: number } | null>(null);
  const [target, setTarget] = useState<number | null>(null);
  const [role, setRole] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const loadMine = () => {
    api('/api/predictions/my')
      .then((d: any) => { setMine(d.predictions || []); setMaxPer(d.maxPerMatch || 3); })
      .catch(() => {});
    api('/api/predictions/multiplier')
      .then((d: any) => setMult({ dayNumber: d.dayNumber, multiplier: d.multiplier, base: d.base }))
      .catch(() => {});
  };

  useEffect(() => { loadMine(); }, []);

  const remaining = maxPer - mine.length;
  const targets = (priv.alivePlayers || []).filter(
    (p: any) => p.userId !== myUserId && !mine.some(m => m.targetUserId === p.userId),
  );
  const canPlace = onPredict && !busy && remaining > 0 && target !== null && role !== null;

  function place() {
    if (!canPlace || target === null || role === null) return;
    setBusy(true); setErr('');
    onPredict(target, role, (res: any) => {
      setBusy(false);
      if (res?.ok) {
        setTarget(null); setRole(null);
        loadMine();
      } else {
        setErr(res?.error?.message || 'Не удалось отправить прогноз');
      }
    });
  }

  if (!onPredict) return null;

  return (
    <div className="ap-in2" style={{
      borderRadius: 14, background: 'rgba(59,7,100,0.18)', border: '1px solid rgba(192,132,252,0.45)', overflow: 'hidden',
    }}>
      <button onClick={() => setOpen(!open)} style={{
        width: '100%', padding: '12px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center',
        background: 'transparent', border: 'none', color: '#f1f5f9', cursor: 'pointer',
      }}>
        <span style={{ fontSize: 13, fontWeight: 800, color: '#c084fc', letterSpacing: 1 }}>
          ПРОГНОЗ РОЛИ · «Ник — роль»
        </span>
        <span style={{ fontSize: 12, fontWeight: 800, color: remaining > 0 ? '#c084fc' : '#7c86a6' }}>
          {remaining > 0 ? `осталось ${remaining}` : 'лимит исчерпан'} {open ? '▲' : '▼'}
        </span>
      </button>

      {open && (
        <div style={{ padding: '0 14px 14px' }}>
          <div style={{ fontSize: 11, opacity: 0.65, lineHeight: 1.5, marginBottom: 10 }}>
            Заяви всем: кто в ауле альмаст. Прогноз видят все, аул услышит его на ТВ.
            Чем раньше угадаешь — тем больше жьгъэ:
            {mult && ` сейчас ×${mult.multiplier} (день ${mult.dayNumber})`}.
            В концовке, когда всё и так ясно, платят мало.
          </div>

          {mine.length > 0 && (
            <div style={{ marginBottom: 10 }}>
              {mine.map(m => (
                <div key={m.id} style={{
                  display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                  padding: '6px 10px', borderRadius: 9, marginBottom: 4,
                  background: 'rgba(192,132,252,0.1)', border: '1px solid rgba(192,132,252,0.35)', fontSize: 12,
                }}>
                  <span>
                    {priv.alivePlayers?.find((p: any) => p.userId === m.targetUserId)?.nickname
                      || `#${m.targetUserId}`} — {PREDICT_ROLES.find(r => r.id === m.guessedRole)?.name || m.guessedRole}
                  </span>
                  <span style={{ fontWeight: 800, color: '#c084fc' }}>
                    ×{m.multiplier}{m.settled ? (m.correct ? ` · +${m.payout}` : ' · мимо') : ''}
                  </span>
                </div>
              ))}
            </div>
          )}

          {remaining > 0 ? (
            <>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
                {targets.map((p: any) => (
                  <button key={p.userId} onClick={() => setTarget(p.userId)} style={{
                    padding: '7px 12px', borderRadius: 10, fontSize: 12, fontWeight: 700,
                    background: target === p.userId ? 'rgba(192,132,252,0.3)' : 'rgba(255,255,255,0.05)',
                    border: target === p.userId ? '2px solid #c084fc' : '1px solid rgba(255,255,255,0.15)',
                    color: '#f1f5f9', cursor: 'pointer',
                  }}>{p.nickname}</button>
                ))}
                {targets.length === 0 && <span style={{ fontSize: 12, opacity: 0.5 }}>Все живые уже под прогнозом</span>}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
                {PREDICT_ROLES.map(r => (
                  <button key={r.id} onClick={() => setRole(r.id)} style={{
                    display: 'flex', alignItems: 'center', gap: 5,
                    padding: '7px 10px', borderRadius: 10, fontSize: 12, fontWeight: 700,
                    background: role === r.id ? 'rgba(250,204,21,0.22)' : 'rgba(255,255,255,0.05)',
                    border: role === r.id ? '2px solid #facc15' : '1px solid rgba(255,255,255,0.15)',
                    color: '#f1f5f9', cursor: 'pointer',
                  }}>
                    <RoleIcon role={r.id as any} size={13} color={role === r.id ? '#facc15' : '#94a3b8'} /> {r.name}
                  </button>
                ))}
              </div>
              {err && <div style={{ fontSize: 12, color: '#f87171', marginBottom: 8 }}>{err}</div>}
              <button disabled={!canPlace} onClick={place} style={{
                width: '100%', padding: 14, fontSize: 15, fontWeight: 800,
                background: canPlace ? 'linear-gradient(90deg, #a855f7, #6d28d9)' : 'rgba(255,255,255,0.08)',
                color: canPlace ? '#fff' : '#7c86a6', border: 'none', borderRadius: 12,
                cursor: canPlace ? 'pointer' : 'not-allowed',
              }}>
                {busy ? 'Заявляем аулу…' : 'Заявить прогноз на ТВ'}
              </button>
            </>
          ) : (
            <div style={{ fontSize: 12, opacity: 0.55, textAlign: 'center' }}>
              Больше прогнозов на этот матч нет — ждём раскрытия ролей.
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function DeadView({ priv, phase, onBet, onPredict, myUserId, balance }: { priv: any; phase: string; onBet?: any; onPredict?: any; myUserId?: number; balance?: number }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14, flex: 1 }}>
      <div className="ap-shake" style={{
        padding: 22, borderRadius: 20, textAlign: 'center',
        background: 'rgba(0,0,0,0.55)',
        border: '1px solid rgba(248,113,113,0.35)',
      }}>
        <div className="ap-float" style={{ display: 'flex', justifyContent: 'center' }}><Icon name="person" size={54} color="#f87171" strokeWidth={1.4} /></div>
        <div style={{ fontSize: 20, fontWeight: 800, marginTop: 10, color: '#f87171' }}>
          Ты мёртв
        </div>
        <div style={{ fontSize: 13, opacity: 0.75, marginTop: 8, lineHeight: 1.5 }}>
          {phase === 'night' && 'Ночь. Аул спит. Ты наблюдаешь с небес.'}
          {phase === 'voting' && 'Голосование идёт без тебя. Смотри на ТВ.'}
          {phase === 'day' && 'Обсуждение идёт без тебя.'}
          {phase === 'speeches' && 'Выступления идут. Ты можешь только наблюдать.'}
          {phase === 'morning' && 'Утро. Смотри новости на ТВ.'}
        </div>
      </div>

      {/* Прогнозы ролей: мёртвому тоже интересно угадывать роли */}
      <PredictionPanel priv={priv} myUserId={myUserId} onPredict={onPredict} />

      {/* Ставка наблюдателя: прогноз на исход за жьгъэ */}
      <BetContent priv={priv} balance={balance} onBet={onBet} />

      <div style={{ fontSize: 11, opacity: 0.5, textAlign: 'center', marginTop: 'auto' }}>
        Твоя роль была: <RoleIcon role={priv.myRole} size={13} /> {priv.myRoleName}
      </div>
    </div>
  );
}

/** Форма ставки наблюдателя: используется в DeadView и в модалке «Ставки» */
function BetContent({ priv, balance, onBet, compact }: { priv: any; balance?: number; onBet?: any; compact?: boolean }) {
  const [cfg, setCfg] = useState<any>(null);
  const [myBet, setMyBet] = useState<any>(null);
  const [pred, setPred] = useState<'town' | 'mafia'>('town');
  const [stake, setStake] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    api('/api/bets/config').then(setCfg).catch(() => {});
    api('/api/bets/my')
      .then((d: any) => { if (d.bet) setMyBet(d.bet); })
      .catch(() => {});
  }, []);

  function placeBet() {
    if (!onBet || busy) return;
    const s = parseInt(stake, 10) || 0;
    setBusy(true); setErr('');
    onBet(pred, s, (res: any) => {
      setBusy(false);
      if (res?.ok) setMyBet(res.bet);
      else setErr(res?.error?.message || 'Не удалось сделать ставку');
    });
  }

  // Ставки настраиваются в лобби (проценты/мин/макс) — priv.bets приоритетнее глобального конфига
  const betsCfg = (() => {
    const b = priv?.bets;
    if (b && b.enabled !== undefined) return { ...cfg, ...b };
    return cfg;
  })();
  const minStake = betsCfg?.minStake ?? 10;
  const maxStake = Math.min(betsCfg?.maxStake ?? 200, Math.max(0, (balance ?? 0)));
  const stakeNum = parseInt(stake, 10) || 0;
  const canBet = betsCfg?.enabled && !myBet && stakeNum >= minStake && stakeNum <= maxStake;

  if (betsCfg && betsCfg.enabled === false) {
    return <div style={{ fontSize: 12, opacity: 0.55, textAlign: 'center' }}>Ставки в этой комнате отключены.</div>;
  }

  return (
    <div className="ap-in" style={{
      padding: 16, borderRadius: 16,
      background: 'rgba(34,211,238,0.06)', border: '1px solid rgba(34,211,238,0.4)',
    }}>
      <div style={{ fontSize: 12, fontWeight: 800, color: '#22d3ee', letterSpacing: 1, marginBottom: 6 }}>
        СТАВКА НАБЛЮДАТЕЛЯ
      </div>
      <div style={{ fontSize: 12, opacity: 0.7, lineHeight: 1.5, marginBottom: 12 }}>
        Кто победит в этой партии? Угадаешь — вернёшь ставку
        {betsCfg?.payoutPctNow !== undefined
          ? ` +${betsCfg.payoutPctNow}%`
          : ` ×${betsCfg?.multiplier ?? 2}`} жьгъэ.
        <div style={{ marginTop: 5, fontWeight: 700, color: '#67e8f9' }}>
          {betsCfg?.dayNumber ? `Сейчас ночь ${betsCfg.dayNumber} — ` : ''}чем раньше ставка,
          тем выше процент: с каждой ночью он падает.
        </div>
      </div>

      {myBet ? (
        <div style={{
          padding: 12, borderRadius: 12, textAlign: 'center', fontSize: 14, fontWeight: 700,
          background: 'rgba(74,222,128,0.1)', border: '1px solid rgba(74,222,128,0.4)',
        }}>
          Ставка принята: <b>{myBet.stake} жьгъэ</b> на{' '}
          <b style={{ color: myBet.prediction === 'mafia' ? '#f87171' : '#4ade80' }}>
            {myBet.prediction === 'mafia' ? 'альмастов' : 'аул'}
          </b>
          {myBet.payoutPct !== undefined && myBet.payoutPct !== null && (
            <span style={{ color: '#22d3ee' }}> · +{myBet.payoutPct}% к выигрышу</span>
          )}
          <div style={{ fontSize: 11, opacity: 0.6, marginTop: 6 }}>
            Итоги будут объявлены на ТВ в конце партии.
          </div>
        </div>
      ) : !priv.isAlive ? (
        <>
          <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
            <button
              onClick={() => setPred('town')}
              style={{
                flex: 1, padding: 14, borderRadius: 12, fontSize: 14, fontWeight: 800,
                background: pred === 'town' ? 'rgba(74,222,128,0.18)' : 'rgba(255,255,255,0.05)',
                border: pred === 'town' ? '2px solid #4ade80' : '1px solid rgba(255,255,255,0.15)',
                color: '#f1f5f9', cursor: 'pointer',
              }}
            >
              Аул (мирные)
            </button>
            <button
              onClick={() => setPred('mafia')}
              style={{
                flex: 1, padding: 14, borderRadius: 12, fontSize: 14, fontWeight: 800,
                background: pred === 'mafia' ? 'rgba(239,68,68,0.18)' : 'rgba(255,255,255,0.05)',
                border: pred === 'mafia' ? '2px solid #ef4444' : '1px solid rgba(255,255,255,0.15)',
                color: '#f1f5f9', cursor: 'pointer',
              }}
            >
              Альмасты
            </button>
          </div>

          <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
            <input
              value={stake}
              onChange={e => setStake(e.target.value.replace(/\D/g, ''))}
              placeholder={`Ставка (${minStake}–${betsCfg?.maxStake ?? 200})`}
              inputMode="numeric"
              style={{
                flex: 1, padding: '12px 14px', fontSize: 15, fontWeight: 700,
                background: 'rgba(0,0,0,0.4)', color: '#f1f5f9',
                border: '1px solid rgba(255,255,255,0.18)', borderRadius: 12, outline: 'none',
              }}
            />
            {[minStake, 50, 100].filter((v, i, a) => v >= minStake && v <= (betsCfg?.maxStake ?? 200) && a.indexOf(v) === i).map(v => (
              <button key={v} onClick={() => setStake(String(v))} style={{
                padding: '8px 12px', borderRadius: 10, fontSize: 12, fontWeight: 800,
                background: 'rgba(34,211,238,0.12)', border: '1px solid rgba(34,211,238,0.4)',
                color: '#22d3ee', cursor: 'pointer', flexShrink: 0,
              }}>{v}</button>
            ))}
          </div>

          {err && <div style={{ fontSize: 12, color: '#f87171', marginBottom: 8 }}>{err}</div>}

          <button
            disabled={!canBet || busy}
            onClick={placeBet}
            style={{
              width: '100%', padding: 15, fontSize: 16, fontWeight: 800,
              background: canBet ? 'linear-gradient(90deg, #22d3ee, #0e7490)' : 'rgba(255,255,255,0.08)',
              color: canBet ? '#04252b' : '#7c86a6',
              border: 'none', borderRadius: 14, cursor: canBet ? 'pointer' : 'not-allowed',
            }}
          >
            {busy ? 'Ставим…' : `Поставить ${stakeNum || minStake} жьгъэ на ${pred === 'mafia' ? 'альмастов' : 'аул'}`}
          </button>
          <div style={{ fontSize: 11, opacity: 0.55, marginTop: 8, textAlign: 'center' }}>
            Баланс: {balance ?? 0} жьгъэ · одна ставка на партию, изменить нельзя
          </div>
        </>
      ) : (
        <div style={{ fontSize: 12, opacity: 0.65, textAlign: 'center', lineHeight: 1.5 }}>
          Ставка доступна, когда выбываешь из партии.
          Пока ты жив — набирайся информации, а ставка подождёт.
        </div>
      )}
    </div>
  );
}

/** Модалка «Ставки» — открывается кнопкой в шапке игры */
function BetsModal({ priv, balance, onBet, onClose }: { priv: any; balance?: number; onBet?: any; onClose: () => void }) {
  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 11000,
      background: 'rgba(3,5,12,0.85)', backdropFilter: 'blur(6px)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 18,
      animation: 'ap-fade-up 0.3s ease-out both',
    }} onClick={onClose}>
      <div style={{
        width: '100%', maxWidth: 430, maxHeight: '86vh', overflowY: 'auto',
        borderRadius: 20, padding: 20,
        background: 'linear-gradient(160deg, #082b33, #0f0a1f)',
        border: '2px solid #22d3ee',
        boxShadow: '0 0 60px rgba(34,211,238,0.4)',
        animation: 'ap-pop 0.4s cubic-bezier(0.2, 1.4, 0.4, 1) both',
      }} onClick={(e: any) => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
          <div style={{
            width: 50, height: 50, borderRadius: 14, flexShrink: 0,
            background: 'rgba(34,211,238,0.15)', border: '1px solid #22d3ee88',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}><Icon name="coins" size={28} color="#22d3ee" /></div>
          <div>
            <div style={{ fontSize: 20, fontWeight: 900 }}>Ставка на исход партии</div>
            <div style={{ fontSize: 12, opacity: 0.65 }}>Одна ставка на партию — поставь и смотри на ТВ</div>
          </div>
        </div>
        <BetContent priv={priv} balance={balance} onBet={onBet} />
        <button
          onClick={onClose}
          style={{
            marginTop: 14, width: '100%', padding: 14, fontSize: 15, fontWeight: 900,
            background: 'rgba(255,255,255,0.08)', color: '#e8ecf5',
            border: '1px solid rgba(255,255,255,0.2)', borderRadius: 14, cursor: 'pointer',
          }}
        >Закрыть</button>
      </div>
    </div>
  );
}

/** Красивая карточка моей роли — по кнопке в шапке, в любой момент партии */
function RoleCardModal({ priv, onClose }: { priv: any; onClose: () => void }) {
  const isMafia = priv.myTeam === 'mafia';
  const color = isMafia ? '#ef4444' : '#60a5fa';
  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 11000,
      background: 'rgba(3,5,12,0.88)', backdropFilter: 'blur(8px)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 18,
      animation: 'ap-fade-up 0.25s ease-out both',
    }} onClick={onClose}>
      <div style={{
        width: '100%', maxWidth: 380, borderRadius: 26, padding: 26, textAlign: 'center',
        background: isMafia
          ? 'linear-gradient(160deg, #450a0a, #0f0a1f)'
          : 'linear-gradient(160deg, #1e3a8a, #0f0a1f)',
        border: `2px solid ${color}`,
        boxShadow: `0 0 60px ${color}66`,
        animation: 'ap-pop 0.45s cubic-bezier(0.2, 1.4, 0.4, 1) both',
      }} onClick={(e: any) => e.stopPropagation()}>
        <div className="ap-float" style={{ lineHeight: 1 }}>
          <RoleIcon role={priv.myRole} size={100} color={color} />
        </div>
        <div style={{ fontSize: 25, fontWeight: 900, marginTop: 12 }}>{priv.myRoleName}</div>
        <div style={{
          display: 'inline-block', marginTop: 8, padding: '5px 14px', borderRadius: 10,
          background: `${color}22`, border: `1px solid ${color}77`,
          fontSize: 11, fontWeight: 800, letterSpacing: 1, color,
        }}>
          {isMafia ? 'КОМАНДА АЛЬМАСТОВ' : 'КОМАНДА АУЛА'}
        </div>
        <div style={{ fontSize: 13, opacity: 0.85, lineHeight: 1.55, marginTop: 14 }}>
          {priv.myRoleDescription}
        </div>
        <div style={{ fontSize: 11, opacity: 0.5, marginTop: 12 }}>
          Никому не показывай экран!
        </div>
        <button
          onClick={onClose}
          style={{
            marginTop: 16, width: '100%', padding: 14, fontSize: 15, fontWeight: 900,
            background: `linear-gradient(90deg, ${color}, ${isMafia ? '#b91c1c' : '#2563eb'})`,
            color: '#fff', border: 'none', borderRadius: 14, cursor: 'pointer',
            boxShadow: `0 6px 24px ${color}55`,
          }}
        >Скрыть карту</button>
      </div>
    </div>
  );
}

/* ==================== FINISHED ==================== */

function FinishedView({ priv }: { priv: any }) {
  const winner = priv.winner;
  const iWon = (winner === 'town' && priv.myTeam === 'town') || (winner === 'mafia' && priv.myTeam === 'mafia');
  const winnerName = winner === 'town' ? 'Аул победил' : 'Альмасты победили';
  const st = priv.myStats || {};

  return (
    <div style={{
      minHeight: '100vh',
      background: iWon
        ? 'linear-gradient(160deg, #14532d 0%, #0f0a1f 100%)'
        : 'linear-gradient(160deg, #7f1d1d 0%, #0f0a1f 100%)',
      color: '#f1f5f9',
      padding: 16,
      display: 'flex', flexDirection: 'column', gap: 14,
    }}>
      <style>{ANIM_CSS}</style>

      <div className="ap-winner" style={{
        padding: 28, borderRadius: 20, textAlign: 'center',
        background: 'rgba(0,0,0,0.45)',
        border: `2px solid ${iWon ? '#4ade80' : '#f87171'}`,
        boxShadow: `0 0 40px ${iWon ? 'rgba(74,222,128,0.35)' : 'rgba(248,113,113,0.35)'}`,
      }}>
        <div className="ap-float" style={{ display: 'flex', justifyContent: 'center' }}><Icon name={iWon ? 'trophy' : 'person'} size={60} color={iWon ? '#4ade80' : '#f87171'} /></div>
        <div style={{ fontSize: 26, fontWeight: 900, marginTop: 8, color: iWon ? '#4ade80' : '#f87171' }}>
          {iWon ? 'Победа!' : 'Поражение'}
        </div>
        <div style={{ fontSize: 14, opacity: 0.75, marginTop: 8 }}>{winnerName}</div>
      </div>

      <div className="ap-in" style={{
        padding: 16, background: 'rgba(0,0,0,0.45)', borderRadius: 14,
        border: '1px solid rgba(255,255,255,0.1)',
      }}>
        <div style={{ fontSize: 11, opacity: 0.6, letterSpacing: 1, textTransform: 'uppercase', marginBottom: 8 }}>
          Твоя роль
        </div>
        <div style={{ fontSize: 20, fontWeight: 800 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><RoleIcon role={priv.myRole} size={18} /> {priv.myRoleName}</span>
        </div>
        {(st.checks > 0 || st.heals > 0 || st.saves > 0 || st.kills > 0 || st.votes > 0) && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
            {st.checks > 0 && <StatChip color="#60a5fa" label={`проверок: ${st.checks}`} />}
            {st.correctChecks > 0 && <StatChip color="#f87171" label={`нашёл альмастов: ${st.correctChecks}`} />}
            {st.heals > 0 && <StatChip color="#4ade80" label={`лечений: ${st.heals}`} />}
            {st.saves > 0 && <StatChip color="#4ade80" label={`спасений: ${st.saves}`} />}
            {st.kills > 0 && <StatChip color="#ef4444" label={`убийств: ${st.kills}`} />}
            {st.blocks > 0 && <StatChip color="#ec4899" label={`блокировок: ${st.blocks}`} />}
            {st.votes > 0 && <StatChip color="#facc15" label={`голосов: ${st.votes}`} />}
          </div>
        )}
      </div>

      {priv.allRoles && (
        <div className="ap-in2" style={{
          padding: 16, background: 'rgba(0,0,0,0.45)', borderRadius: 14,
          border: '1px solid rgba(255,255,255,0.1)',
        }}>
          <div style={{ fontSize: 11, opacity: 0.6, letterSpacing: 1, textTransform: 'uppercase', marginBottom: 8 }}>
            Все роли
          </div>
          {priv.allRoles.map((r: any) => {
            const pl = priv.allPlayers?.find((p: any) => p.userId === r.userId);
            return (
              <div key={r.userId} style={{
                display: 'flex', justifyContent: 'space-between',
                padding: '6px 0', borderBottom: '1px solid rgba(255,255,255,0.06)',
                fontSize: 13,
              }}>
                <span>{pl?.nickname || `#${r.userId}`}</span>
                <span style={{ color: r.isMafia ? '#f87171' : '#4ade80', fontWeight: 700 }}>
                  {r.roleName}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function StatChip({ color, label }: { color: string; label: string }) {
  return (
    <span className="ap-pop" style={{
      padding: '4px 10px', borderRadius: 8, fontSize: 11, fontWeight: 700,
      background: `${color}22`, border: `1px solid ${color}66`, color,
    }}>{label}</span>
  );
}

/* ==================== ГАЙД РОЛИ (модалка) ==================== */

/**
 * Модалка с гайдом по моей роли:
 *  - при первом входе в игру (фаза раздачи) — «Понятно, играем»;
 *  - по кнопке «?» во время партии — игра не останавливается.
 */
function RoleGuideModal({ priv, guide, teamColor, onClose, firstEntry }: {
  priv: any;
  guide: any;
  teamColor: string;
  onClose: () => void;
  firstEntry?: boolean;
}) {
  const isMafia = priv.myTeam === 'mafia';
  const tips = guide?.tips || [];

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 11000,
      background: 'rgba(3,5,12,0.85)', backdropFilter: 'blur(6px)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 18,
      animation: 'ap-fade-up 0.3s ease-out both',
    }} onClick={firstEntry ? undefined : onClose}>
      <div style={{
        width: '100%', maxWidth: 420, maxHeight: '86vh', overflowY: 'auto',
        borderRadius: 20, padding: 22,
        background: isMafia
          ? 'linear-gradient(160deg, #2a0a0a, #0f0a1f)'
          : 'linear-gradient(160deg, #0a1a3a, #0f0a1f)',
        border: `2px solid ${teamColor}`,
        boxShadow: `0 0 60px ${teamColor}55`,
        animation: 'ap-pop 0.4s cubic-bezier(0.2, 1.4, 0.4, 1) both',
      }} onClick={(e: any) => e.stopPropagation()}>
        {/* Иконка и название роли */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 12 }}>
          <div style={{
            width: 58, height: 58, borderRadius: 16, flexShrink: 0,
            background: `${teamColor}22`, border: `1px solid ${teamColor}77`,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            <RoleIcon role={priv.myRole} size={34} color={teamColor} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 21, fontWeight: 900, lineHeight: 1.15 }}>{priv.myRoleName}</div>
            {guide?.subtitle && (
              <div style={{ fontSize: 12, opacity: 0.65, marginTop: 3 }}>{guide.subtitle}</div>
            )}
          </div>
        </div>

        <div style={{
          display: 'inline-block', padding: '4px 12px', borderRadius: 9,
          background: `${teamColor}22`, border: `1px solid ${teamColor}66`,
          fontSize: 10, fontWeight: 800, letterSpacing: 1, color: teamColor,
          marginBottom: 12,
        }}>
          {isMafia ? 'КОМАНДА ЧУЖАКОВ' : 'КОМАНДА АУЛА'}
        </div>

        {/* Короткий текст: кто ты */}
        <div style={{
          padding: 12, borderRadius: 12, fontSize: 13, lineHeight: 1.55,
          background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)',
          marginBottom: 12,
        }}>
          {priv.myRoleDescription}
        </div>

        {/* Цель из гайда */}
        {guide?.goal && (
          <div style={{
            padding: 12, borderRadius: 12, fontSize: 13, lineHeight: 1.55,
            background: `${teamColor}14`, border: `1px solid ${teamColor}44`,
            marginBottom: 12,
          }}>
            <b style={{ color: teamColor }}>Твоя цель:</b> {guide.goal}
          </div>
        )}

        {/* Фазы */}
        {(guide?.phases || []).map((p: any, i: number) => (
          <div key={i} style={{
            padding: '9px 12px', marginBottom: 6, borderRadius: 10,
            fontSize: 12.5, lineHeight: 1.5,
            background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)',
          }}>
            <b style={{ color: teamColor }}>{p.title}.</b> {p.text}
          </div>
        ))}

        {/* Советы */}
        {tips.length > 0 && (
          <div style={{ marginTop: 10 }}>
            <div style={{ fontSize: 11, opacity: 0.6, letterSpacing: 1, textTransform: 'uppercase', marginBottom: 6 }}>
              Советы
            </div>
            {tips.slice(0, 3).map((t: string, i: number) => (
              <div key={i} style={{ fontSize: 12.5, lineHeight: 1.5, padding: '4px 0 4px 16px', position: 'relative', opacity: 0.85 }}>
                <span style={{ position: 'absolute', left: 0, color: teamColor }}>•</span>{t}
              </div>
            ))}
          </div>
        )}

        {/* Частая ошибка */}
        {(guide?.mistakes || []).length > 0 && (
          <div style={{
            marginTop: 10, padding: 12, borderRadius: 12, fontSize: 12.5, lineHeight: 1.5,
            background: 'rgba(248,113,113,0.08)', border: '1px solid rgba(248,113,113,0.35)',
          }}>
            <b style={{ color: '#f87171' }}>Не делай так:</b> {guide.mistakes[0]}
          </div>
        )}

        <button
          onClick={onClose}
          style={{
            marginTop: 16, width: '100%', padding: 15, fontSize: 16, fontWeight: 900,
            background: `linear-gradient(90deg, ${teamColor}, ${isMafia ? '#b91c1c' : '#2563eb'})`,
            color: '#fff', border: 'none', borderRadius: 14, cursor: 'pointer',
            boxShadow: `0 6px 24px ${teamColor}55`,
          }}
        >
          {firstEntry ? 'Понятно, играем' : 'Закрыть гайд'}
        </button>
      </div>
    </div>
  );
}
