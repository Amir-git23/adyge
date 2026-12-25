import { useEffect, useMemo, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { QRCodeCanvas } from 'qrcode.react';
import { SERVER_URL, WS_URL, resolveAssetUrl } from './api';
import { MountainAulGameScreen } from './MountainAul';
import {
  speak, initSpeech, stopSpeaking, getEffectiveVoiceConfig, saveLocalVoiceConfig,
  resetLocalVoiceConfig, hasLocalOverride, applyRoomVoiceSettings, listVoices,
  isSpeechSupported, hasRuVoices, type VoiceConfig,
} from './speech';
import { pickLobbyPhrase } from './tvPhrases';
import {
  TV_THEMES, themeToStyle, resolveTheme, getSavedThemeChoice, saveThemeChoice,
  rankOf, type TvTheme, type ThemeFx,
} from './tvTheme';
import {
  pickEntryAnim, resetAnimPools, shopAnimToStyle, TV_GLOBAL_CSS,
} from './tvAnims';
import { Icon, RoleIcon } from './icons';

interface EmotePopup { id: number; nickname: string; emoteId: string; }
interface EventBanner { id: number; text: string; kind: 'info' | 'finish' | 'big'; }
interface PlayLink { ip: string; url: string; label: string; }
interface AchPopup {
  id: number; nickname: string; name: string;
  rarityName: string; rarityColor: string; icon: string | null; currency: number;
}
interface AwardsInfo {
  awards: Array<{ type: string; title: string; userId: number; nickname: string; description: string; prize: number }>;
  mvpVoting: any | null;
}

// Выбранный IP сохраняется на ТВ — чтобы после перезагрузки не сбрасывался
const IP_PREF_KEY = 'adyge_tv_ip';
function loadPreferredIp(): string {
  try { return localStorage.getItem(IP_PREF_KEY) || ''; } catch { return ''; }
}
function savePreferredIp(ip: string) {
  try { localStorage.setItem(IP_PREF_KEY, ip); } catch {}
}

function buildPlayUrls(ips: string[], code?: string): PlayLink[] {
  const loc = window.location;
  const proto = loc.protocol;
  const tvPort = loc.port;
  const host = loc.hostname;
  const isViteDev = tvPort === '5173' || tvPort === '5174' || tvPort === '5175';
  const list = ips.length ? ips : [host];
  return list.map(ip => {
    const base = !isViteDev
      ? `${proto}//${ip}${tvPort ? ':' + tvPort : ''}/play`
      : `${proto}//${ip}:5174/play`;
    const url = code ? `${base}?code=${code}` : base;
    return {
      ip, url,
      label: isViteDev ? `${ip}:5174` : `${ip}${tvPort ? ':' + tvPort : ''}`,
    };
  });
}

function previewAulRoles(n: number, rawSettings: any) {
  const s = rawSettings || {};
  const mafiaCfg = Math.max(1, parseInt(s.mafiaCount ?? '1', 10) || 1);
  const docCfg = parseInt(s.doctorCount ?? '1', 10) || 0;
  const comCfg = parseInt(s.commissarCount ?? '1', 10) || 0;
  const misCfg = parseInt(s.mistressCount ?? '1', 10) || 0;
  const tamCfg = parseInt(s.tamadaCount ?? '0', 10) || 0;

  let mafia = Math.max(1, Math.min(mafiaCfg, Math.floor((n - 1) / 2), 10));
  let doctor = n >= 5 ? Math.min(docCfg, n >= 16 ? 3 : n >= 9 ? 2 : 1) : 0;
  let commissar = n >= 5 ? Math.min(comCfg, n >= 16 ? 3 : n >= 9 ? 2 : 1) : 0;
  let mistress = n >= 8 ? Math.min(misCfg, n >= 20 ? 2 : 1) : 0;
  let tamada = n >= 10 ? Math.min(tamCfg, n >= 20 ? 2 : 1) : 0;
  while (mafia + doctor + commissar + mistress + tamada >= n && (doctor + commissar + mistress + tamada) > 0) {
    if (tamada > 0) tamada--;
    else if (mistress > 0) mistress--;
    else if (commissar > 0) commissar--;
    else if (doctor > 0) doctor--;
    else break;
  }
  const civilians = Math.max(0, n - mafia - doctor - commissar - mistress - tamada);
  return { mafia, doctor, commissar, mistress, tamada, civilians };
}

/** Приблизительная длительность одного раунда «аула» в секундах */
function estimateRoundSeconds(rawSettings: any, players: number) {
  const s = rawSettings || {};
  const num = (v: any, d: number) => parseInt(v ?? d, 10) || d;
  const activeRoles = (s.mafiaCount > 0 || s.mafiaCount === undefined ? 1 : 0)
    + (num(s.doctorCount, 1) > 0 ? 1 : 0)
    + (num(s.commissarCount, 1) > 0 ? 1 : 0)
    + (num(s.mistressCount, 1) > 0 ? 1 : 0);
  const night = num(s.stageSeconds, 20) * Math.max(1, activeRoles) + num(s.morningSeconds, 15);
  const speeches = s.speechesEnabled !== false ? num(s.speechSeconds, 25) * players : 0;
  const day = speeches + num(s.daySeconds, 120) + num(s.votingSeconds, 30) + num(s.voteResultSeconds, 15);
  const rounds = players >= 25 ? 6 : players >= 12 ? 5 : players >= 8 ? 4 : players >= 5 ? 3 : 2;
  return {
    perDay: day,
    perNight: night,
    total: (night + day) * rounds + num(s.revealSeconds, 30),
  };
}

// ─── Фоновые эффекты темы ────────────────────────────────────────────────────

function ThemeFxBackground({ theme }: { theme: TvTheme }) {
  const fx = theme.fx;
  const particles = useMemo(() => {
    const rnd = (a: number, b: number) => a + Math.random() * (b - a);
    switch (fx.particles) {
      case 'embers':
        return Array.from({ length: 22 }, (_, i) => ({
          left: rnd(0, 100), size: rnd(4, 9), dur: rnd(4, 9), delay: rnd(0, 9),
          color: i % 3 === 0 ? '#fde68a' : i % 3 === 1 ? '#f59e0b' : '#f97316',
          cls: 'tv-ember-rise',
        }));
      case 'snow':
        return Array.from({ length: 34 }, () => ({
          left: rnd(0, 100), size: rnd(3, 8), dur: rnd(7, 15), delay: rnd(0, 14),
          color: '#ffffff', cls: 'tv-snow-fall',
        }));
      case 'fireflies':
        return Array.from({ length: 18 }, () => ({
          left: rnd(0, 100), size: rnd(3, 6), dur: rnd(6, 12), delay: rnd(0, 10),
          color: '#a3e635', cls: 'tv-fly-wander',
        }));
      case 'stars':
        return Array.from({ length: 40 }, () => ({
          left: rnd(0, 100), size: rnd(1.5, 3.5), dur: rnd(2, 6), delay: rnd(0, 5),
          color: '#e2e8f0', cls: 'tv-star-twinkle',
        }));
      case 'petals':
        return Array.from({ length: 16 }, () => ({
          left: rnd(0, 100), size: rnd(5, 9), dur: rnd(8, 16), delay: rnd(0, 14),
          color: '#fbbf24', cls: 'tv-petal-drift',
        }));
      default:
        return [];
    }
  }, [theme.id]);

  return (
    <div style={{ position: 'fixed', inset: 0, overflow: 'hidden', pointerEvents: 'none', zIndex: 0 }}>
      {/* неоновая сетка */}
      {fx.particles === 'neon' && (
        <div style={{
          position: 'absolute', inset: 0, opacity: 0.16,
          background: 'linear-gradient(rgba(255,0,255,0.45) 1px, transparent 1px), linear-gradient(90deg, rgba(0,255,255,0.45) 1px, transparent 1px)',
          backgroundSize: '90px 90px',
          animation: 'tv-neon-move 3.2s linear infinite',
        }} />
      )}
      {/* силуэт гор */}
      {fx.mountains && (
        <>
          <svg viewBox="0 0 1440 320" preserveAspectRatio="none" style={{
            position: 'absolute', bottom: -12, left: 0, width: '100%', height: '34vh',
            opacity: 0.42, filter: 'blur(0.4px)',
          }}>
            <path fill="var(--tv-bg-accent)" d="M0,224 L120,160 L260,250 L400,120 L540,230 L660,90 L800,210 L940,140 L1080,240 L1220,110 L1340,200 L1440,150 L1440,320 L0,320 Z" />
          </svg>
          <svg viewBox="0 0 1440 220" preserveAspectRatio="none" style={{
            position: 'absolute', bottom: -8, left: 0, width: '100%', height: '22vh',
            opacity: 0.65,
          }}>
            <path fill="rgba(0,0,0,0.55)" d="M0,160 L180,90 L330,170 L480,70 L640,160 L820,100 L980,180 L1140,80 L1300,150 L1440,110 L1440,220 L0,220 Z" />
          </svg>
          <div style={{
            position: 'absolute', bottom: 0, left: '-10%', width: '120%', height: '12vh',
            background: 'linear-gradient(180deg, transparent, rgba(255,255,255,0.045))',
            animation: 'tv-mist-drift 26s ease-in-out infinite',
          }} />
        </>
      )}
      {/* частицы */}
      {particles.map((p, i) => (
        <div key={`${theme.id}-${i}`} style={{
          position: 'absolute',
          left: `${p.left}%`,
          bottom: p.cls === 'tv-snow-fall' || p.cls === 'tv-petal-drift' ? undefined : -10,
          top: p.cls === 'tv-snow-fall' || p.cls === 'tv-petal-drift' ? -12 : undefined,
          width: p.size, height: p.size, borderRadius: '50%',
          background: p.color,
          boxShadow: `0 0 ${p.size * 2.2}px ${p.color}`,
          opacity: 0,
          animation: `${p.cls} ${p.dur}s linear ${p.delay}s infinite`,
        }} />
      ))}
      {/* пульсирующая виньетка */}
      {fx.vignettePulse && (
        <div style={{
          position: 'absolute', inset: 0,
          boxShadow: `inset 0 0 22vh var(--tv-accent)`,
          animation: 'tv-vignette-pulse 5s ease-in-out infinite',
        }} />
      )}
    </div>
  );
}

// ─── Корневое приложение ─────────────────────────────────────────────────────

function App() {
  const [room, setRoom] = useState<any>(null);
  const [gamePublic, setGamePublic] = useState<any>(null);
  const [emotes, setEmotes] = useState<EmotePopup[]>([]);
  const [banners, setBanners] = useState<EventBanner[]>([]);
  const [achPopups, setAchPopups] = useState<AchPopup[]>([]);
  const [awardsInfo, setAwardsInfo] = useState<AwardsInfo | null>(null);
  const [mvpResult, setMvpResult] = useState<any>(null);
  // Анонс прогноза роли («Амир: „X — Чужак!"») — драма дня на ТВ
  const [predictionBanner, setPredictionBanner] = useState<any>(null);
  // Полная разбивка заработка за матч (за что выданы жьгъэ)
  const [matchRewards, setMatchRewards] = useState<any>(null);
  const [lanIps, setLanIps] = useState<string[]>([]);
  // Индекс выбранного IP (если их несколько — можно переключить, если один не работает)
  const [ipIdx, setIpIdx] = useState(0);
  const [liveBoard, setLiveBoard] = useState<any>(null);
  const [collectiveCase, setCollectiveCase] = useState<any>(null);
  const [voicePanelOpen, setVoicePanelOpen] = useState(false);
  const [themePanelOpen, setThemePanelOpen] = useState(false);
  const [themeChoice, setThemeChoice] = useState<string>(() => getSavedThemeChoice());
  const socketRef = useRef<Socket | null>(null);
  const prevPlayersRef = useRef<number>(0);
  const prevSettingsRef = useRef<string>('');
  const prevRoomIdRef = useRef<number | null>(null);

  const theme = useMemo(() => {
    if (themeChoice !== 'auto') {
      const t = TV_THEMES.find(t => t.id === themeChoice);
      if (t) return t;
    }
    return resolveTheme(room?.gameModuleId);
  }, [themeChoice, room?.gameModuleId]);

  function pushBanner(text: string, kind: EventBanner['kind'] = 'info', ms = 2500) {
    const id = Date.now() + Math.random();
    setBanners(prev => [...prev, { id, text, kind }]);
    setTimeout(() => setBanners(prev => prev.filter(b => b.id !== id)), ms);
  }

  function speakLobby(text: string) {
    if (!text) return;
    speak(text, { interrupt: false });
  }

  async function loadActive(s?: Socket) {
    try {
      const res = await fetch(`${SERVER_URL}/api/tv/active`, { credentials: 'include' });
      const data = await res.json();
      setRoom(data.room);
      setGamePublic(data.gamePublic);
      if (data.room && (s || socketRef.current)) {
        (s || socketRef.current)!.emit('tv:subscribe', { roomId: data.room.id });
      }
    } catch (e) { console.error(e); }
  }

  async function loadLiveBoard() {
    try {
      const res = await fetch(`${SERVER_URL}/api/tv/live-board`, { credentials: 'include' });
      const d = await res.json();
      setLiveBoard(d);
    } catch {}
  }

  useEffect(() => {
    initSpeech();
    fetch(`${SERVER_URL}/api/network`)
      .then(r => r.json())
      .then(d => { if (Array.isArray(d.ips)) setLanIps(d.ips); })
      .catch(() => {});

    loadLiveBoard();
    const poll = setInterval(loadLiveBoard, 10000);

    const s = io(WS_URL, { withCredentials: true, transports: ['websocket', 'polling'] });
    socketRef.current = s;

    s.on('connect', () => loadActive(s));
    s.on('tv:active-changed', () => loadActive(s));
    s.on('room:state', (st: any) => setRoom(st));
    s.on('game:public', (g: any) => {
      setGamePublic(g);
      // Новая партия — сбрасываем разбивку прошлого матча
      if (g?.phase === 'reveal') setMatchRewards(null);
    });
    s.on('game:finished', () => {
      pushBanner('Матч завершён!', 'finish', 4000);
      setGamePublic(null);
    });
    s.on('room:closed', () => {
      setRoom(null);
      setGamePublic(null);
      setCollectiveCase(null);
    });
    s.on('session:end-all', () => loadActive(s));

    s.on('emote:show', (e: any) => {
      const id = Date.now() + Math.random();
      setEmotes(prev => [...prev, { id, nickname: e.nickname, emoteId: e.emoteId }]);
      setTimeout(() => setEmotes(prev => prev.filter(x => x.id !== id)), 3200);
    });

    s.on('game:event', (ev: any) => {
      if (ev.type === 'paused') pushBanner('Матч на паузе');
      else if (ev.type === 'resumed') pushBanner('Матч продолжен');
      else if (ev.type === 'timer_extended') pushBanner(`Таймер +${ev.data?.seconds} сек`);
      else if (ev.type === 'finished') pushBanner('Матч завершён!', 'finish', 4000);
    });

    s.on('collective-case:update', (cc: any) => setCollectiveCase(cc));
    s.on('collective-case:opened', (cc: any) => {
      setCollectiveCase(cc);
      if (cc?.result?.prize) {
        pushBanner(
          `${cc.result.prize.itemName} — ${cc.result.winners.map((w: any) => w.nickname).join(', ')}`,
          'finish', 5000,
        );
      }
    });

    // Кто-то выбил достижение — красивый оверлей с озвучкой на ТВ
    s.on('achievement:unlocked', (a: any) => {
      const popup: AchPopup = {
        id: Date.now() + Math.random(),
        nickname: a.nickname, name: a.name,
        rarityName: a.rarityName || '', rarityColor: a.rarityColor || '#facc15',
        icon: a.icon || 'medal', currency: a.currency || 0,
      };
      setAchPopups(prev => [...prev.slice(-2), popup]); // не больше 3 на экране
      setTimeout(() => setAchPopups(prev => prev.filter(x => x.id !== popup.id)), 7600);
      speak(`Горец ${a.nickname} выбивает достижение «${a.name}»! Редкость: ${a.rarityName}.`, { interrupt: false });
    });

    s.on('tournament:update', () => loadLiveBoard());

    // ==================== Награды партии (MVP + номинации) ====================
    s.on('match:awards', (d: any) => {
      const info: AwardsInfo = { awards: d.awards || [], mvpVoting: d.mvpVoting || null };
      setAwardsInfo(info);
      setTimeout(() => setAwardsInfo(prev => (prev === info ? null : prev)), 12000);
      if (info.awards.length) {
        const txt = info.awards.map(a => `${a.title} — ${a.nickname}`).join('. ');
        speak(`Награды партии! ${txt}.`, { interrupt: false });
      }
    });
    s.on('match:awards:update', (v: any) => {
      setAwardsInfo(prev => (prev ? { ...prev, mvpVoting: v } : { awards: [], mvpVoting: v }));
    });
    s.on('match:mvp-result', (d: any) => {
      setAwardsInfo(null);
      setMvpResult(d);
      setTimeout(() => setMvpResult(prev => (prev === d ? null : prev)), 12000);
      if (d.mvp) {
        const ratingTxt = d.mvp.rating !== null && d.mvp.rating !== undefined
          ? ` Рейтинг по алгоритму: ${d.mvp.rating}` + (d.mvp.topFactors?.length ? `. ${d.mvp.topFactors.join('. ')}.` : '')
          : '';
        speak(`MVP партии — ${d.mvp.nickname}! ${d.mvp.votes} голосов и лучший рейтинг игры.${ratingTxt} Награда ${d.mvp.prize} жыгъе.`, { interrupt: false });
      }
    });

    // ==================== Ставки наблюдателей ====================
    s.on('bet:placed', (b: any) => {
      pushBanner(`Ставка: ${b.nickname} ставит ${b.stake} на ${b.prediction === 'mafia' ? 'чужаков' : 'аул'}`, 'info', 3600);
      speak(`${b.nickname} ставит ${b.stake} жыгъе на ${b.prediction === 'mafia' ? 'чужаков' : 'аул'}.`, { interrupt: false });
    });
    s.on('bet:settled', (d: any) => {
      const winners = (d.bets || []).filter((b: any) => b.won);
      if (winners.length) {
        const txt = winners.map((w: any) => `${w.nickname} +${w.prize}`).join(', ');
        pushBanner(`Ставки: угадали ${winners.length} — ${txt}`, 'finish', 5200);
        speak(`Ставки рассчитаны. Удачные прогнозы: ${winners.map((w: any) => `${w.nickname}, плюс ${w.prize} жыгъе`).join('. ')}.`, { interrupt: false });
      } else if ((d.bets || []).length) {
        pushBanner('Ставки рассчитаны: никто не угадал', 'info', 4200);
        speak('Ставки рассчитаны. В этот раз никто не угадал.', { interrupt: false });
      }
    });

    // ==================== Прогнозы ролей ====================
    s.on('prediction:made', (p: any) => {
      const banner = { ...p, id: Date.now() + Math.random() };
      setPredictionBanner(banner);
      setTimeout(() => setPredictionBanner(prev => (prev === banner ? null : prev)), 7000);
      speak(`${p.nickname} заявляет: ${p.targetNickname} — ${p.roleName}!`, { interrupt: false });
    });

    // ==================== Разбивка заработка за матч ====================
    s.on('match:rewards', (d: any) => {
      setMatchRewards(d);
      const top = (d.breakdown || [])[0];
      if (top && top.total > 0) {
        const items = (top.items || []).filter((i: any) => i.amount > 0).slice(0, 3)
          .map((i: any) => `${i.label} плюс ${i.amount}`).join('. ');
        speak(`Заработано за партию: ${top.nickname} — ${top.total} жыгъе. ${items}.`, { interrupt: false });
      }
    });

    // Дев-проверка анимации: откройте ТВ с #ach-test в адресе
    if (window.location.hash === '#ach-test') {
      setTimeout(() => {
        const popup: AchPopup = {
          id: 1, nickname: 'Аслан', name: 'Синхронный залп',
          rarityName: 'Предание нартов', rarityColor: '#f0abfc',
          icon: 'saber', currency: 2500,
        };
        setAchPopups(prev => [...prev, popup]);
        setTimeout(() => setAchPopups(prev => prev.filter(x => x.id !== 1)), 7600);
      }, 1800);
    }

    return () => { clearInterval(poll); s.disconnect(); };
  }, []);

  // Озвучка событий лобби
  useEffect(() => {
    if (!room || room.status !== 'lobby') {
      prevPlayersRef.current = 0;
      prevSettingsRef.current = '';
      prevRoomIdRef.current = null;
      return;
    }
    const voiceOn = room.settings?.voiceEnabled !== false;

    // Смена комнаты / вход в лобби
    if (prevRoomIdRef.current !== room.id) {
      prevRoomIdRef.current = room.id;
      prevPlayersRef.current = room.players?.length || 0;
      prevSettingsRef.current = JSON.stringify(room.settings || {});
      resetAnimPools();
      if (voiceOn) speakLobby(`${pickLobbyPhrase('welcome')} Комната ${room.gameName}. Введите код ${room.joinCode} на телефоне.`);
      return;
    }

    // Новый игрок
    const count = room.players?.length || 0;
    if (count > prevPlayersRef.current) {
      const newest = room.players[count - 1];
      if (voiceOn) {
        speakLobby(newest ? pickLobbyPhrase('joined', { name: newest.nickname }) : 'Новый игрок присоединился.');
      }
      if (count === 3 && room.gameModuleId === 'mountain_aul' && voiceOn) {
        setTimeout(() => speakLobby(pickLobbyPhrase('enough')), 1200);
      }
      if (count === 50 && voiceOn) {
        setTimeout(() => speakLobby(pickLobbyPhrase('full')), 800);
      }
    }
    prevPlayersRef.current = count;

    // Смена настроек
    const sJson = JSON.stringify(room.settings || {});
    if (sJson !== prevSettingsRef.current) {
      prevSettingsRef.current = sJson;
      if (voiceOn) speakLobby(pickLobbyPhrase('settings'));
    }
  }, [room]);

  // Если список IP обновился — сначала подставляем сохранённый ранее адрес
  useEffect(() => {
    if (!lanIps.length) return;
    const preferred = loadPreferredIp();
    const i = preferred ? lanIps.findIndex(x => x === preferred) : -1;
    setIpIdx(i >= 0 ? i : 0);
  }, [lanIps]);

  function chooseIp(i: number) {
    setIpIdx(i);
    if (lanIps[i]) savePreferredIp(lanIps[i]);
  }

  const playLink = room
    ? buildPlayUrls(lanIps, room.joinCode)[Math.min(ipIdx, Math.max(0, lanIps.length - 1))]
    : buildPlayUrls(lanIps)[Math.min(ipIdx, Math.max(0, lanIps.length - 1))] || null;

  // Голос: настройки комнаты — базовые (локальные настройки ТВ их перекрывают)
  const rs = room?.settings || {};
  const roomVoice = {
    rate: rs.voiceRate,
    pitch: rs.voicePitch,
    volume: rs.voiceVolume,
    name: rs.voiceName ?? gamePublic?.settings?.voice?.name ?? '',
  };
  useEffect(() => {
    applyRoomVoiceSettings(roomVoice);
  }, [JSON.stringify(roomVoice)]);

  function chooseTheme(id: string) {
    saveThemeChoice(id);
    setThemeChoice(id);
  }

  return (
    <div style={{
      display: 'flex', height: '100vh', overflow: 'hidden',
      background: `radial-gradient(circle at 50% 30%, var(--tv-bg-accent), var(--tv-bg) 78%)`,
      color: 'var(--tv-text)',
      ...themeToStyle(theme),
    }}>
      <style>{TV_GLOBAL_CSS}</style>
      <ThemeFxBackground theme={theme} />

      <div style={{ flex: 1, overflow: 'auto', position: 'relative', zIndex: 1 }}>
        {emotes.length > 0 && (
          <div style={{ position: 'fixed', left: 40, bottom: 36, display: 'flex', flexDirection: 'column', gap: 14, zIndex: 9999 }}>
            {emotes.map(e => (
              <div key={e.id} style={{
                padding: '14px 26px',
                background: 'var(--tv-card)',
                borderRadius: 20,
                border: '2px solid var(--tv-accent)',
                display: 'flex', alignItems: 'center', gap: 14,
                fontSize: 30,
                boxShadow: `0 10px 34px rgba(0,0,0,0.55), 0 0 26px var(--tv-glow)`,
                animation: 'tv-emote-pop 0.7s cubic-bezier(0.2, 1.4, 0.4, 1) both, tv-emote-float 2.4s ease-in-out 0.7s infinite',
              }}>
                <span style={{ fontSize: 44, filter: 'drop-shadow(0 0 12px rgba(255,255,255,0.35))' }}>{e.emoteId}</span>
                <span style={{ fontSize: 18, opacity: 0.85, fontWeight: 700 }}>{e.nickname}</span>
              </div>
            ))}
          </div>
        )}

        {banners.length > 0 && (
          <div style={{ position: 'fixed', top: 24, left: 0, right: 340, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, zIndex: 9999, pointerEvents: 'none' }}>
            {banners.map(b => (
              <div key={b.id} style={{
                padding: b.kind === 'finish' ? '22px 48px' : '14px 28px',
                background: b.kind === 'finish'
                  ? 'linear-gradient(135deg, #166534, #052e16)'
                  : 'linear-gradient(135deg, #7c3aed, #312e81)',
                borderRadius: 18,
                border: b.kind === 'finish' ? '2px solid #4ade8088' : '2px solid #a78bfa88',
                fontSize: b.kind === 'finish' ? 32 : 21,
                fontWeight: 800,
                letterSpacing: 0.5,
                boxShadow: '0 14px 44px rgba(0,0,0,0.6)',
                animation: 'tv-banner-in 0.55s cubic-bezier(0.2, 1.3, 0.4, 1) both',
              }}>{b.text}</div>
            ))}
          </div>
        )}

        {achPopups.length > 0 && (
          <div style={{ position: 'fixed', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 22, zIndex: 30000, pointerEvents: 'none' }}>
            {achPopups.map(a => <AchievementPopup key={a.id} a={a} />)}
          </div>
        )}

        {awardsInfo && <AwardsOverlay info={awardsInfo} matchRewards={matchRewards} />}
        {mvpResult && <MvpOverlay data={mvpResult} />}

        {!room ? (
          <WaitingScreen playUrl={playLink?.url} />
        ) : room.status === 'playing' && gamePublic ? (
          room.gameModuleId === 'mountain_aul'
            ? <MountainAulGameScreen room={room} game={gamePublic} predictionBanner={predictionBanner} matchRewards={matchRewards} />
            : <GameScreen room={room} game={gamePublic} />
        ) : (
          <LobbyScreen room={room} lanIps={lanIps} collectiveCase={collectiveCase} playUrl={playLink?.url}
            ipIdx={ipIdx} onChooseIp={chooseIp} />
        )}
      </div>

      <aside style={{
        width: 320, borderLeft: '1px solid var(--tv-border)', padding: 16,
        background: 'color-mix(in srgb, var(--tv-bg) 82%, black)',
        backdropFilter: 'blur(6px)',
        display: 'flex', flexDirection: 'column', gap: 14, overflow: 'auto',
        zIndex: 2,
      }}>
        <div style={{ position: 'absolute', top: 16, right: 336, zIndex: 10000, display: 'flex', gap: 8 }}>
          <button
            onClick={() => { stopSpeaking(); setThemePanelOpen(true); }}
            title="Тема ТВ-экрана"
            style={{
              padding: '8px 16px', fontSize: 14, fontWeight: 700,
              background: 'rgba(10,13,26,0.92)', color: 'var(--tv-text)',
              border: '1px solid var(--tv-border)', borderRadius: 10, cursor: 'pointer',
              display: 'inline-flex', alignItems: 'center', gap: 7,
            }}
          >
            <Icon name="flame" size={15} color="var(--tv-accent)" /> Тема
          </button>
          <button
            onClick={() => { stopSpeaking(); setVoicePanelOpen(true); }}
            title="Настройки озвучки"
            style={{
              padding: '8px 16px', fontSize: 14, fontWeight: 700,
              background: 'rgba(10,13,26,0.92)', color: 'var(--tv-text)',
              border: '1px solid var(--tv-border)', borderRadius: 10, cursor: 'pointer',
            }}
          >
            Голос
          </button>
        </div>
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: 10, opacity: 0.55, letterSpacing: 2 }}>ЖИВОЕ ТАБЛО</div>
          <div style={{
            fontSize: 17, fontWeight: 900, letterSpacing: 4, color: 'var(--tv-accent)',
            textShadow: '0 0 16px var(--tv-glow)',
          }}>АДЫГЭ</div>
        </div>

        {liveBoard?.tournament && (
          <SideCard title="Турнир" accent="var(--tv-accent)">
            <div style={{ fontSize: 14, fontWeight: 700 }}>{liveBoard.tournament.name}</div>
            <div style={{ fontSize: 11, opacity: 0.65, marginTop: 4 }}>
              {liveBoard.tournament.status === 'active'
                ? `Раунд ${liveBoard.tournament.currentRound} / ${liveBoard.tournament.roundsPlanned}`
                : 'Ожидает старта'}
              {' · '}{liveBoard.tournament.participantsCount} участн.
            </div>
            {liveBoard.tournament.top?.length > 0 && (
              <div style={{ marginTop: 8 }}>
                {liveBoard.tournament.top.map((p: any, i: number) => (
                  <div key={i} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '2px 0' }}>
                    <span>#{i + 1} {p.nickname}</span>
                    <span style={{ color: '#facc15', fontWeight: 700 }}>{p.points}</span>
                  </div>
                ))}
              </div>
            )}
          </SideCard>
        )}

        {collectiveCase && collectiveCase.status === 'collecting' && (
          <SideCard title="Коллективный кейс" accent="#ec4899">
            <div style={{ fontSize: 13, fontWeight: 700 }}>{collectiveCase.caseName}</div>
            <div style={{ fontSize: 11, opacity: 0.65, marginTop: 4 }}>
              Ключей: {collectiveCase.keysCollected} / {collectiveCase.keysNeeded}
            </div>
            <div style={{ marginTop: 6, height: 8, background: 'rgba(0,0,0,0.4)', borderRadius: 4, overflow: 'hidden' }}>
              <div style={{
                width: `${Math.min(100, (collectiveCase.keysCollected / collectiveCase.keysNeeded) * 100)}%`,
                height: '100%', background: 'linear-gradient(90deg,#ec4899,#8b5cf6)',
                boxShadow: '0 0 10px #ec4899',
              }} />
            </div>
          </SideCard>
        )}

        <SideCard title="Топ жьгъе" accent="#22d3ee">
          {liveBoard?.topEarners?.length === 0 && (
            <div style={{ fontSize: 11, opacity: 0.5 }}>Сегодня ещё никого</div>
          )}
          {liveBoard?.topEarners?.map((e: any, i: number) => (
            <div key={e.userId} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '4px 0' }}>
              <span><span style={{ opacity: 0.5 }}>#{i + 1}</span> {e.nickname}</span>
              <span style={{ color: '#22d3ee', fontWeight: 700 }}>+{e.earned}</span>
            </div>
          ))}
        </SideCard>

        <SideCard title="Достижения" accent="#8b5cf6">
          {liveBoard?.latestAchievements?.length === 0 && (
            <div style={{ fontSize: 11, opacity: 0.5 }}>Пока пусто</div>
          )}
          {liveBoard?.latestAchievements?.map((a: any, i: number) => (
            <div key={i} style={{ fontSize: 11, padding: '3px 0' }}>
              <b>{a.nickname}</b> <span style={{ opacity: 0.7 }}>→ {a.name}</span>
            </div>
          ))}
        </SideCard>

        {playLink && (
          <div style={{ marginTop: 'auto', padding: 10, background: 'var(--tv-card)', borderRadius: 12, textAlign: 'center', border: '1px solid var(--tv-border)' }}>
            <div style={{ fontSize: 10, opacity: 0.55, letterSpacing: 2, marginBottom: 6 }}>ВОЙТИ С ТЕЛЕФОНА</div>
            <div style={{ background: '#fff', padding: 8, borderRadius: 10, display: 'inline-block' }}>
              <QRCodeCanvas value={playLink.url} size={150} />
            </div>
            <div style={{ fontSize: 11, color: 'var(--tv-accent)', marginTop: 6, fontWeight: 700 }}>{playLink.label}</div>
            {lanIps.length > 1 && (
              <div style={{ marginTop: 8, display: 'flex', gap: 6, justifyContent: 'center', flexWrap: 'wrap' }}>
                {lanIps.map((ip: string, i: number) => (
                  <button
                    key={ip}
                    onClick={() => chooseIp(i)}
                    style={{
                      cursor: 'pointer', fontSize: 10, fontWeight: 700, padding: '4px 9px',
                      borderRadius: 8,
                      background: i === ipIdx ? 'var(--tv-accent)' : 'transparent',
                      color: i === ipIdx ? '#0b0b12' : 'var(--tv-text)',
                      border: '1px solid var(--tv-border)',
                      opacity: i === ipIdx ? 1 : 0.6,
                    }}
                  >{i + 1}: {ip}</button>
                ))}
              </div>
            )}
            {room && (
              <div style={{ fontSize: 11, opacity: 0.7, marginTop: 4 }}>
                Код: <b style={{ color: '#facc15', letterSpacing: 2 }}>{room.joinCode}</b>
              </div>
            )}
          </div>
        )}
      </aside>

      {voicePanelOpen && (
        <VoiceSettingsPanel
          roomVoice={roomVoice}
          onClose={() => setVoicePanelOpen(false)}
        />
      )}
      {themePanelOpen && (
        <ThemePickerPanel
          current={themeChoice}
          gameModuleId={room?.gameModuleId || null}
          onChoose={chooseTheme}
          onClose={() => setThemePanelOpen(false)}
        />
      )}
    </div>
  );
}

// ─── Вспомогательные компоненты ──────────────────────────────────────────────

function SideCard({ title, accent, children }: { title: string; accent: string; children: any }) {
  return (
    <div style={{
      padding: 12,
      background: 'var(--tv-card)',
      borderRadius: 'var(--tv-radius)',
      border: '1px solid var(--tv-border)',
      boxShadow: '0 0 16px var(--tv-glow)',
    }}>
      <div style={{ fontSize: 11, fontWeight: 700, color: accent, marginBottom: 8, letterSpacing: 1 }}>{title}</div>
      {children}
    </div>
  );
}

function WaitingScreen({ playUrl }: { playUrl?: string }) {
  const tips = [
    'Подключайтесь с телефона — код появится на экране.',
    'Каждый горец получает скрытую роль. Никому не показывайте карту!',
    'Побеждает та сторона, что разгадает тайну первой.',
    'Звания растут с победами: Джигит, Всадник, Горец, Бек, Пщы…',
    'Из магазина можно надеть тему, титул, анимацию и эмоции.',
    'Коллективные кейсы открываются ключами всей команды.',
  ];
  const [tipIdx, setTipIdx] = useState(0);
  const [guide, setGuide] = useState<any>(null);
  const [slide, setSlide] = useState(0);

  // Гайд по игре — idle-слайд «Как играть» с QR на телефон
  useEffect(() => {
    fetch(`${SERVER_URL}/api/guides?game=mountain_aul&kind=game`, { credentials: 'include' })
      .then(r => r.json())
      .then(d => setGuide(d.guides?.[0] || null))
      .catch(() => {});
  }, []);

  const slides: Array<{ title: string; text: string }> = guide
    ? [
        ...(guide.phases || []).map((p: any) => ({ title: p.title, text: p.text })),
        ...(guide.tips || []).slice(0, 4).map((t: string, i: number) => ({ title: `Совет ${i + 1}`, text: t })),
      ]
    : tips.map(t => ({ title: 'Совет', text: t }));

  useEffect(() => {
    if (slides.length === 0) return;
    const t = setInterval(() => setSlide(i => (i + 1) % slides.length), 6200);
    return () => clearInterval(t);
  }, [slides.length]);

  const cur = slides.length ? slides[slide % slides.length] : null;
  const guidesUrl = playUrl ? `${playUrl}${playUrl.includes('?') ? '&' : '?'}open=guides` : '';
  const iconKey: any = guide?.icon || 'mountain';

  return (
    <div style={{
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
      minHeight: '100vh', padding: 40, gap: 20, position: 'relative',
    }}>
      <div style={{ animation: 'tv-float 5s ease-in-out infinite, tv-glow 3s ease-in-out infinite' }}>
        <Icon name="mountain" size={110} color="var(--tv-accent)" strokeWidth={1.4} />
      </div>
      <h1 className="tv-anim" style={{
        fontSize: 84, margin: 0, letterSpacing: 12, fontWeight: 900,
        background: 'linear-gradient(90deg, var(--tv-text) 30%, var(--tv-accent) 50%, var(--tv-text) 70%)',
        backgroundSize: '200% 100%',
        WebkitBackgroundClip: 'text',
        backgroundClip: 'text',
        color: 'transparent',
        animation: 'tv-title-shine 6s linear infinite, tv-fade 0.7s ease-out both',
      }}>АДЫГЭ</h1>
      <div className="tv-anim" style={{ fontSize: 22, opacity: 0.75, animationDelay: '0.25s' }}>
        Нет активной комнаты
      </div>

      {/* Idle-слайд: правила игры + QR «открыть правила на телефоне» */}
      {guide && cur && (
        <div key={slide} className="tv-anim" style={{
          maxWidth: 860, display: 'flex', gap: 20, alignItems: 'stretch',
          animation: 'tv-in-rise 0.8s ease-out both',
        }}>
          <div style={{
            flex: 1, padding: '18px 26px', borderRadius: 16,
            border: `1px solid ${guide.color || 'var(--tv-accent)'}55`,
            background: 'var(--tv-card)', boxShadow: '0 0 24px var(--tv-glow)',
          }}>
            <div style={{ fontSize: 12, letterSpacing: 2, opacity: 0.6, marginBottom: 6 }}>
              КАК ИГРАТЬ · {guide.title.toUpperCase()}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 8 }}>
              <Icon name={iconKey} size={26} color={guide.color || 'var(--tv-accent)'} />
              <div style={{ fontSize: 24, fontWeight: 900 }}>{cur.title}</div>
            </div>
            <div style={{ fontSize: 17, lineHeight: 1.55, opacity: 0.85 }}>{cur.text}</div>
            <div style={{ display: 'flex', gap: 6, marginTop: 12 }}>
              {slides.map((_: any, i: number) => (
                <div key={i} style={{
                  height: 4, flex: 1, borderRadius: 2,
                  background: i === slide % slides.length ? (guide.color || 'var(--tv-accent)') : 'var(--tv-border)',
                }} />
              ))}
            </div>
          </div>
          {guidesUrl && (
            <div style={{
              padding: 14, borderRadius: 16, textAlign: 'center',
              background: 'var(--tv-card)', border: '1px solid var(--tv-border)',
              display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8,
            }}>
              <div style={{ background: '#fff', padding: 8, borderRadius: 10, display: 'inline-block' }}>
                <QRCodeCanvas value={guidesUrl} size={120} />
              </div>
              <div style={{ fontSize: 12, opacity: 0.75 }}>Правила на телефоне</div>
            </div>
          )}
        </div>
      )}

      {!guide && (
        <div key={tipIdx} style={{
          fontSize: 17, opacity: 0.62, animation: 'tv-in-rise 0.8s ease-out both',
          padding: '10px 26px', borderRadius: 14,
          border: '1px dashed var(--tv-border)', background: 'var(--tv-card)',
          display: 'flex', alignItems: 'center', gap: 10,
        }}>
          <Icon name="flame" size={18} color="#facc15" />
          <span>{tips[tipIdx]}</span>
        </div>
      )}
    </div>
  );
}

// ─── Карточка игрока («игровое поле») ────────────────────────────────────────

function PlayerCard({ p }: { p: any }) {
  // Ленивая инициализация: иначе pickEntryAnim вызывается на каждый рендер,
  // пул анимаций игрока быстро исчерпывается и анимации начинают повторяться
  const entryAnimRef = useRef<string | null>(null);
  if (entryAnimRef.current === null) entryAnimRef.current = pickEntryAnim(p.userId);
  const entryAnim = entryAnimRef.current;
  const rank = rankOf(p.rating);
  const animStyle = shopAnimToStyle(p.animation, 'var(--tv-accent)');
  const rarityColor = p.avatarRarityColor || 'var(--tv-accent)';
  const titleText = p.titleText || p.titleName;
  const titleColor = p.titleColor || p.titleRarityColor || '#facc15';

  return (
    <div style={{
      padding: '18px 22px',
      background: p.ready
        ? 'linear-gradient(150deg, var(--tv-card), rgba(74,222,128,0.10))'
        : 'var(--tv-card)',
      borderRadius: 'var(--tv-radius)',
      border: p.ready ? '2px solid #4ade80' : '2px solid var(--tv-border)',
      minWidth: 240,
      display: 'flex', alignItems: 'center', gap: 16,
      boxShadow: p.ready
        ? '0 6px 22px rgba(0,0,0,0.4), 0 0 24px rgba(74,222,128,0.25)'
        : '0 6px 22px rgba(0,0,0,0.4), 0 0 18px var(--tv-glow)',
      animation: `${entryAnim} 0.85s cubic-bezier(0.2, 1.2, 0.35, 1) both`,
      opacity: p.online ? 1 : 0.45,
      position: 'relative',
      transition: 'opacity 0.4s',
    }}>
      {/* Аватар с рамкой редкости */}
      <div style={{
        width: 62, height: 62, borderRadius: '50%', flexShrink: 0,
        padding: 3,
        background: `conic-gradient(${rarityColor}, transparent 55%, ${rarityColor})`,
        boxShadow: `0 0 ${p.avatarRarityColor ? 18 : 8}px ${rarityColor}55`,
      }}>
        {p.avatarUrl ? (
          <img src={resolveAssetUrl(p.avatarUrl) || ''} alt=""
            style={{ width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover', background: '#101426' }} />
        ) : (
          <div style={{
            width: '100%', height: '100%', borderRadius: '50%',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: 'linear-gradient(135deg, rgba(34,211,238,0.18), rgba(139,92,246,0.18))',
          }}><Icon name="person" size={34} color="var(--tv-accent)" /></div>
        )}
      </div>

      <div style={{ flex: 1, minWidth: 0 }}>
        {/* Ник + корона модератора */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div
            style={{
              fontSize: 23, fontWeight: 800, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
              ...(animStyle?.animation ? { display: 'inline-block', animation: animStyle.animation } : {}),
            }}
          >
            {p.nickname}
          </div>
          {p.isModerator && <span title="Модератор"><Icon name="crown" size={17} color="#facc15" /></span>}
        </div>

        {/* Титул из магазина */}
        {titleText && (
          <div style={{
            fontSize: 13.5, marginTop: 3, fontWeight: 700, color: titleColor,
            textShadow: p.titleGlow === false ? 'none' : `0 0 10px ${titleColor}`,
            whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
          }}>
            «{titleText}»
          </div>
        )}

        {/* Звание по рейтингу + винрейт */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4, flexWrap: 'wrap' }}>
          <span style={{
            fontSize: 11.5, fontWeight: 800, padding: '2px 8px', borderRadius: 8,
            background: `${rank.color}22`, border: `1px solid ${rank.color}66`, color: rank.color,
            display: 'inline-flex', alignItems: 'center', gap: 5,
          }}>
            <Icon name={(rank.icon as any) || 'path'} size={13} color={rank.color} />
            {rank.name}{typeof p.rating === 'number' ? ` · ${p.rating}` : ''}
          </span>
          {p.winRate !== null && (
            <span style={{ fontSize: 11.5, opacity: 0.65 }}>
              Побед: <b style={{ color: '#4ade80' }}>{p.winRate}%</b>
            </span>
          )}
        </div>

        <div style={{ fontSize: 11, opacity: p.online ? 0.7 : 0.4, marginTop: 3 }}>
          {p.online ? '● в сети' : '○ не в сети'} · {p.ready ? '✅ готов' : '… ожидает'}
        </div>
      </div>
    </div>
  );
}

// ─── Лобби — главное «игровое поле» ──────────────────────────────────────────

function LobbyScreen({ room, lanIps, collectiveCase, playUrl, ipIdx = 0, onChooseIp }: any) {
  const links = buildPlayUrls(lanIps, room.joinCode);
  const isAul = room.gameModuleId === 'mountain_aul';
  const rolesPreview = isAul ? previewAulRoles(room.players.length, room.settings) : null;
  const timeEst = isAul ? estimateRoundSeconds(room.settings, room.players.length) : null;
  const s = room.settings || {};
  const readyCount = (room.players || []).filter((p: any) => p.ready).length;
  const onlineCount = (room.players || []).filter((p: any) => p.online).length;

  // Слайд правил в лобби (между партиями) + QR на телефон
  const [rulesGuide, setRulesGuide] = useState<any>(null);
  useEffect(() => {
    fetch(`${SERVER_URL}/api/guides?game=${room.gameModuleId}&kind=game`, { credentials: 'include' })
      .then(r => r.json())
      .then(d => setRulesGuide(d.guides?.[0] || null))
      .catch(() => {});
  }, [room.gameModuleId]);
  const guidesUrl = playUrl ? `${playUrl}${playUrl.includes('?') ? '&' : '?'}open=guides` : '';

  return (
    <div style={{ padding: 36, minHeight: '100vh', display: 'flex', flexDirection: 'column', gap: 24 }}>
      {/* Шапка игрового поля */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 20 }}>
        <div>
          <h1 style={{
            fontSize: 54, margin: 0, fontWeight: 900, letterSpacing: 3,
            background: 'linear-gradient(90deg, var(--tv-text) 30%, var(--tv-accent) 50%, var(--tv-text) 70%)',
            backgroundSize: '200% 100%',
            WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent',
            animation: 'tv-title-shine 7s linear infinite',
          }}>
            {room.gameName}
          </h1>
          <div style={{ display: 'flex', gap: 10, marginTop: 10, flexWrap: 'wrap' }}>
            <Chip label="Горцев" value={String(room.players.length)} accent="var(--tv-accent)" />
            <Chip label="В сети" value={String(onlineCount)} accent="#4ade80" />
            <Chip label="Готовы" value={String(readyCount)} accent="#fbbf24" />
          </div>
        </div>
        <div style={{
          fontSize: 30, padding: '14px 32px',
          background: 'var(--tv-card)',
          borderRadius: 'var(--tv-radius)',
          border: '2px solid var(--tv-border)',
          boxShadow: '0 0 30px var(--tv-glow)',
        }}>
          Код: <b style={{ letterSpacing: 9, color: '#facc15', animation: 'tv-code-glow 2.6s ease-in-out infinite' }}>{room.joinCode}</b>
        </div>
      </div>

      <div style={{ flex: 1, display: 'flex', gap: 28 }}>
        {/* Левая часть — карточки игроков */}
        <div style={{ flex: 1.35, display: 'flex', flexDirection: 'column', gap: 16 }}>
          <h2 style={{ fontSize: 28, margin: 0, opacity: 0.92 }}>Горцы в ауле ({room.players.length})</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 14, alignContent: 'flex-start' }}>
            {room.players.map((p: any) => <PlayerCard key={p.userId} p={p} />)}
            {room.players.length === 0 && (
              <div style={{ opacity: 0.55, fontSize: 20, padding: 22, border: '1px dashed var(--tv-border)', borderRadius: 16, gridColumn: '1 / -1' }}>
                Пока никто не подключился. Отсканируйте QR справа.
              </div>
            )}
          </div>

          {collectiveCase && collectiveCase.status === 'collecting' && (
            <div style={{ padding: 16, background: 'var(--tv-card)', borderRadius: 16, border: '1px solid #ec489955', marginTop: 8 }}>
              <div style={{ fontSize: 13, color: '#ec4899', fontWeight: 700, marginBottom: 6 }}>
                Коллективный кейс: {collectiveCase.caseName}
              </div>
              <div style={{ fontSize: 13, opacity: 0.8 }}>
                Ключей: {collectiveCase.keysCollected} / {collectiveCase.keysNeeded}
              </div>
            </div>
          )}
        </div>

        {/* Правая часть — QR + настройки + роли */}
        <div style={{ width: 380, display: 'flex', flexDirection: 'column', gap: 16, flexShrink: 0 }}>
          <div style={{
            padding: 18, background: 'var(--tv-card)', borderRadius: 'var(--tv-radius)',
            border: '2px solid var(--tv-border)', boxShadow: '0 0 26px var(--tv-glow)',
            textAlign: 'center',
          }}>
            <div style={{ fontSize: 12, opacity: 0.6, letterSpacing: 2, marginBottom: 8 }}>
              ВОЙТИ С ТЕЛЕФОНА
            </div>
            <div style={{ background: '#fff', padding: 12, borderRadius: 14, display: 'inline-block' }}>
              <QRCodeCanvas value={links[ipIdx]?.url || ''} size={links.length > 1 ? 180 : 240} />
            </div>
            <div style={{ fontSize: 14, marginTop: 10, fontWeight: 700, color: 'var(--tv-accent)' }}>
              {links[ipIdx]?.label}
            </div>
            {links.length > 1 && (
              <div style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
                {links.map((l: PlayLink, i: number) => (
                  <button
                    key={l.ip}
                    onClick={() => onChooseIp?.(i)}
                    style={{
                      cursor: 'pointer', fontSize: 13, fontWeight: 700, padding: '7px 14px',
                      borderRadius: 10, letterSpacing: 1,
                      background: i === ipIdx ? 'var(--tv-accent)' : 'transparent',
                      color: i === ipIdx ? '#0b0b12' : 'var(--tv-text)',
                      border: `1px solid ${i === ipIdx ? 'var(--tv-accent)' : 'var(--tv-border)'}`,
                      boxShadow: i === ipIdx ? '0 0 14px var(--tv-glow)' : 'none',
                      opacity: i === ipIdx ? 1 : 0.7,
                    }}
                  >{l.label}</button>
                ))}
                <div style={{ width: '100%', fontSize: 11, opacity: 0.55 }}>
                  Не открывается? Нажмите другой адрес — QR переключится.
                </div>
              </div>
            )}
            <div style={{ fontSize: 13, opacity: 0.75, marginTop: 4 }}>
              или введите код <b style={{ color: '#facc15', letterSpacing: 2 }}>{room.joinCode}</b>
            </div>
          </div>

          {/* Правила игры: слайд «как играть» + QR на телефон (не спойлерит) */}
          {rulesGuide && (
            <div style={{
              padding: 16,
              background: 'linear-gradient(145deg, var(--tv-card), color-mix(in srgb, var(--tv-card) 85%, var(--tv-gradient)))',
              borderRadius: 'var(--tv-radius)', border: `1px solid ${rulesGuide.color || 'var(--tv-accent)'}55`,
              boxShadow: '0 0 24px var(--tv-glow)',
              display: 'flex', gap: 14, alignItems: 'center',
            }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 12, fontWeight: 800, color: rulesGuide.color || 'var(--tv-accent)', letterSpacing: 1, marginBottom: 6 }}>
                  КАК ИГРАТЬ
                </div>
                <div style={{ fontSize: 13, opacity: 0.85, lineHeight: 1.55 }}>
                  {rulesGuide.goal}
                </div>
                {(rulesGuide.tips || []).length > 0 && (
                  <div style={{ fontSize: 11, opacity: 0.6, marginTop: 8, lineHeight: 1.5 }}>
                    Совет: {rulesGuide.tips[0]}
                  </div>
                )}
              </div>
              {guidesUrl && (
                <div style={{ textAlign: 'center', flexShrink: 0 }}>
                  <div style={{ background: '#fff', padding: 6, borderRadius: 8, display: 'inline-block' }}>
                    <QRCodeCanvas value={guidesUrl} size={84} />
                  </div>
                  <div style={{ fontSize: 10, opacity: 0.65, marginTop: 4 }}>Правила<br />на телефоне</div>
                </div>
              )}
            </div>
          )}

          {isAul && (
            <div style={{
              padding: 16,
              background: 'linear-gradient(145deg, var(--tv-card), color-mix(in srgb, var(--tv-card) 85%, var(--tv-gradient)))',
              borderRadius: 'var(--tv-radius)', border: '1px solid var(--tv-border)',
              boxShadow: '0 0 24px var(--tv-glow)',
            }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--tv-accent)', marginBottom: 10, letterSpacing: 1 }}>
                РАСПРЕДЕЛЕНИЕ РОЛЕЙ (предпросмотр)
              </div>
              {rolesPreview && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 14 }}>
                  <div style={{ padding: 8, borderRadius: 8, background: 'rgba(239,68,68,0.12)', border: '1px solid #ef444455', display: 'flex', alignItems: 'center', gap: 7 }}>
                    <RoleIcon role="mafia" size={17} color="#f87171" /> Чужаков: <b>{rolesPreview.mafia}</b>
                  </div>
                  <div style={{ padding: 8, borderRadius: 8, background: 'rgba(96,165,250,0.12)', border: '1px solid #60a5fa55', display: 'flex', alignItems: 'center', gap: 7 }}>
                    <RoleIcon role="commissar" size={17} color="#60a5fa" /> Следопыт: <b>{rolesPreview.commissar}</b>
                  </div>
                  <div style={{ padding: 8, borderRadius: 8, background: 'rgba(74,222,128,0.12)', border: '1px solid #4ade8055', display: 'flex', alignItems: 'center', gap: 7 }}>
                    <RoleIcon role="doctor" size={17} color="#4ade80" /> Лекарь: <b>{rolesPreview.doctor}</b>
                  </div>
                  <div style={{ padding: 8, borderRadius: 8, background: 'rgba(236,72,153,0.12)', border: '1px solid #ec489955', display: 'flex', alignItems: 'center', gap: 7 }}>
                    <RoleIcon role="mistress" size={17} color="#ec4899" /> Заговорщик: <b>{rolesPreview.mistress}</b>
                  </div>
                  <div style={{ gridColumn: 'span 2', padding: 8, borderRadius: 8, background: 'rgba(148,163,184,0.12)', border: '1px solid #94a3b855', display: 'flex', alignItems: 'center', gap: 7 }}>
                    <RoleIcon role="civilian" size={17} color="#94a3b8" /> Простых горцев: <b>{rolesPreview.civilians}</b>
                    {rolesPreview.tamada > 0 && <>
                      <span style={{ marginLeft: 8, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        <RoleIcon role="tamada" size={17} color="#facc15" /> Тхамада: <b>{rolesPreview.tamada}</b>
                      </span>
                    </>}
                  </div>
                </div>
              )}

              <div style={{ marginTop: 12, fontSize: 12, opacity: 0.75, lineHeight: 1.6 }}>
                <div>Ход роли ночью: {s.stageSeconds ?? 20}с · Утро: {s.morningSeconds ?? 15}с</div>
                <div>
                  Выступления: {s.speechesEnabled === false ? 'выкл' : `${s.speechSeconds ?? 25}с / игрок`}
                  {' · '}Обсуждение: {s.daySeconds ?? 120}с · Голосование: {s.votingSeconds ?? 30}с
                </div>
                <div>
                  Раздача ролей: {s.revealSeconds ?? 30}с · Озвучка: {s.voiceEnabled !== false ? 'вкл' : 'выкл'}
                </div>
                {timeEst && (
                  <div style={{ marginTop: 6, color: '#facc15' }}>
                    Раунд на {room.players.length} горцев ≈ {Math.max(1, Math.round(timeEst.total / 60))} мин
                    (ночь ≈ {Math.round(timeEst.perNight)}с, день ≈ {Math.round(timeEst.perDay / 60)} мин)
                  </div>
                )}
              </div>
            </div>
          )}

          <div style={{
            padding: 14, background: 'var(--tv-card)', borderRadius: 14, border: '1px solid var(--tv-border)',
            fontSize: 13, opacity: 0.75, textAlign: 'center',
          }}>
            Старт игры — из админки. Настройки можно менять до старта.
          </div>
        </div>
      </div>
    </div>
  );
}

function Chip({ label, value, accent }: { label: string; value: string; accent: string }) {
  return (
    <span style={{
      fontSize: 15, fontWeight: 700, padding: '6px 16px', borderRadius: 12,
      background: `${accent === 'var(--tv-accent)' ? 'var(--tv-card)' : accent + '1c'}`,
      border: `1px solid ${accent === 'var(--tv-accent)' ? 'var(--tv-border)' : accent + '55'}`,
      color: accent === 'var(--tv-accent)' ? 'var(--tv-text)' : accent,
    }}>
      {label}: <b>{value}</b>
    </span>
  );
}

// ─── Экран игры (не «аул») ───────────────────────────────────────────────────

function GameScreen({ room, game }: any) {
  const turnPlayer = game.players?.find((p: any) => p.userId === game.turnUserId);
  return (
    <div style={{ padding: 40, minHeight: '100vh' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 32 }}>
        <h1 style={{
          fontSize: 42, margin: 0, fontWeight: 900,
          background: 'linear-gradient(90deg, var(--tv-text) 30%, var(--tv-accent) 50%, var(--tv-text) 70%)',
          backgroundSize: '200% 100%', WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent',
          animation: 'tv-title-shine 7s linear infinite',
        }}>{room.gameName}</h1>
        <div style={{ fontSize: 20, opacity: 0.7 }}>
          Раунд {game.round} {turnPlayer && <>· Ходит: <b style={{ color: '#facc15' }}>{turnPlayer.nickname}</b></>}
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
        {game.players?.map((p: any) => {
          const rp = room.players.find((x: any) => x.userId === p.userId);
          const rank = rankOf(rp?.rating);
          return (
            <div key={p.userId} style={{
              padding: 20, background: 'var(--tv-card)', borderRadius: 'var(--tv-radius)',
              border: '1px solid var(--tv-border)',
              outline: p.userId === game.turnUserId ? '3px solid #facc15' : 'none',
              boxShadow: '0 0 18px var(--tv-glow)',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                {rp?.avatarUrl ? (
                  <img src={resolveAssetUrl(rp.avatarUrl) || ''} alt=""
                    style={{ width: 30, height: 30, borderRadius: '50%', objectFit: 'cover', border: `2px solid ${rp.avatarRarityColor || 'var(--tv-accent)'}` }} />
                ) : (
                  <span style={{ display: 'inline-flex' }}><Icon name="person" size={24} color="var(--tv-accent)" /></span>
                )}
                <span style={{ fontSize: 20, opacity: 0.85, fontWeight: 700 }}>{p.nickname}</span>
                {(rp?.titleText || rp?.titleName) && (
                  <span style={{
                    fontSize: 11, padding: '2px 6px', borderRadius: 4,
                    background: '#2a3042', color: rp.titleColor || '#facc15',
                  }}>{rp.titleText || rp.titleName}</span>
                )}
                <span style={{
                  fontSize: 10.5, padding: '2px 6px', borderRadius: 6,
                  background: `${rank.color}22`, border: `1px solid ${rank.color}55`, color: rank.color,
                  display: 'inline-flex', alignItems: 'center', gap: 4,
                }}>
                  <Icon name={(rank.icon as any) || 'path'} size={11} color={rank.color} /> {rank.name}
                </span>
              </div>
              <div style={{ fontSize: 40, fontWeight: 700, color: '#facc15' }}>{p.score}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default App;

// ─── Панель выбора темы ТВ ───────────────────────────────────────────────────

function ThemePickerPanel({
  current, gameModuleId, onChoose, onClose,
}: {
  current: string;
  gameModuleId: string | null;
  onChoose: (id: string) => void;
  onClose: () => void;
}) {
  const gameThemes = TV_THEMES.filter(t => t.appliesTo !== 'global');
  const globalThemes = TV_THEMES.filter(t => t.appliesTo === 'global');

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 20000,
      background: 'rgba(0,0,0,0.75)', display: 'flex', alignItems: 'center', justifyContent: 'center',
    }} onClick={onClose}>
      <div
        onClick={e => e.stopPropagation()}
        style={{
          width: 700, maxHeight: '86vh', overflow: 'auto',
          background: 'linear-gradient(160deg, #12172e, #0a0e1f)',
          border: '1px solid #22d3ee55', borderRadius: 20, padding: 28,
          boxShadow: '0 20px 80px rgba(0,0,0,0.7)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <div style={{ fontSize: 24, fontWeight: 900, color: '#22d3ee' }}>🎨 Тема ТВ-экрана</div>
          <button onClick={onClose} style={{
            padding: '8px 16px', fontSize: 14, fontWeight: 700,
            background: '#1c2030', color: '#e8ecf5',
            border: '1px solid #2a3042', borderRadius: 10, cursor: 'pointer',
          }}>Закрыть</button>
        </div>

        <div style={{ fontSize: 13, opacity: 0.65, marginBottom: 16, lineHeight: 1.5 }}>
          В режиме «Авто» ТВ сам берёт тему, отдельную для текущей игры (например,
          «Ночь у костра» для Тайны горного аула), а если её нет — общую тему.
          Выбор сохраняется на этом ТВ.
        </div>

        <button
          onClick={() => onChoose('auto')}
          style={{
            width: '100%', textAlign: 'left', padding: 16, marginBottom: 16,
            background: current === 'auto' ? 'rgba(34,211,238,0.14)' : '#0d1124',
            border: current === 'auto' ? '2px solid #22d3ee' : '1px solid #2a3042',
            borderRadius: 14, cursor: 'pointer', color: '#e8ecf5',
          }}
        >
          <div style={{ fontSize: 16, fontWeight: 800, color: current === 'auto' ? '#22d3ee' : '#e8ecf5' }}>
            🔄 Авто — подбирать под игру
          </div>
          <div style={{ fontSize: 12, opacity: 0.6, marginTop: 3 }}>
            Тема меняется автоматически при смене игры
          </div>
        </button>

        {gameThemes.length > 0 && (
          <>
            <div style={{ fontSize: 13, fontWeight: 800, color: '#a855f7', margin: '8px 0', letterSpacing: 1 }}>
              ТЕМЫ ИГР
            </div>
            {gameThemes.map(t => (
              <ThemeRow key={t.id} t={t} selected={current === t.id} onChoose={onChoose} />
            ))}
          </>
        )}

        <div style={{ fontSize: 13, fontWeight: 800, color: '#22d3ee', margin: '14px 0 8px', letterSpacing: 1 }}>
          ОБЩИЕ ТЕМЫ
        </div>
        {globalThemes.map(t => (
          <ThemeRow key={t.id} t={t} selected={current === t.id} onChoose={onChoose} />
        ))}
      </div>
    </div>
  );
}

function ThemeRow({ t, selected, onChoose }: { t: TvTheme; selected: boolean; onChoose: (id: string) => void }) {
  return (
    <button
      onClick={() => onChoose(t.id)}
      style={{
        width: '100%', display: 'flex', alignItems: 'center', gap: 14, textAlign: 'left',
        padding: 14, marginBottom: 10,
        background: selected ? 'rgba(34,211,238,0.12)' : '#0d1124',
        border: selected ? '2px solid #22d3ee' : '1px solid #2a3042',
        borderRadius: 14, cursor: 'pointer', color: '#e8ecf5',
      }}
    >
      <div style={{
        width: 84, height: 52, borderRadius: 10, flexShrink: 0, position: 'relative', overflow: 'hidden',
        background: `linear-gradient(135deg, ${t.vars.bg} 0%, ${t.vars.gradient}44 100%)`,
        border: `1px solid ${t.vars.accent}66`,
        boxShadow: `0 0 14px ${t.vars.accent}33`,
      }}>
        <div style={{
          position: 'absolute', top: 8, left: 8, width: '52%', height: 5,
          borderRadius: 3, background: t.vars.accent, boxShadow: `0 0 8px ${t.vars.accent}`,
        }} />
        <div style={{
          position: 'absolute', bottom: 8, left: 8, right: 8, height: 14,
          borderRadius: 5, background: t.vars.cardBg, border: `1px solid ${t.vars.accent}44`,
        }} />
      </div>
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: 16, fontWeight: 800 }}>
          {t.name}
          {t.appliesTo !== 'global' && (
            <span style={{
              marginLeft: 8, fontSize: 10, padding: '3px 8px', borderRadius: 6,
              background: 'rgba(168,85,247,0.18)', border: '1px solid rgba(168,85,247,0.5)',
              color: '#d8b4fe', fontWeight: 700,
            }}>
              для игры
            </span>
          )}
        </div>
        <div style={{ fontSize: 12, opacity: 0.6, marginTop: 2 }}>{t.description}</div>
      </div>
      {selected && <div style={{ color: '#22d3ee', fontSize: 20 }}>✔</div>}
    </button>
  );
}

/* ==================== Панель настроек озвучки (ТВ) ==================== */

function VoiceSettingsPanel({ roomVoice, onClose }: { roomVoice: any; onClose: () => void }) {
  const [cfg, setCfg] = useState<VoiceConfig>(() => getEffectiveVoiceConfig());
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() => listVoices());
  const [hasOverride, setHasOverride] = useState(() => hasLocalOverride());
  const [tested, setTested] = useState(false);

  // голоса могли ещё не догрузиться
  useEffect(() => {
    const t1 = setTimeout(() => setVoices(listVoices()), 600);
    const t2 = setTimeout(() => setVoices(listVoices()), 2000);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, []);

  function upd(patch: Partial<VoiceConfig>) {
    const next = { ...cfg, ...patch };
    setCfg(next);
    saveLocalVoiceConfig(patch);
    setHasOverride(true);
  }

  function preview(text: string) {
    saveLocalVoiceConfig({});
    setTested(true);
    speak(text, { interrupt: true });
  }

  const ruCount = voices.filter(v => /^ru(-|_)?/i.test(v.lang)).length;

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 20000,
      background: 'rgba(0,0,0,0.75)', display: 'flex', alignItems: 'center', justifyContent: 'center',
    }} onClick={onClose}>
      <div
        onClick={e => e.stopPropagation()}
        style={{
          width: 640, maxHeight: '86vh', overflow: 'auto',
          background: 'linear-gradient(160deg, #12172e, #0a0e1f)',
          border: '1px solid #22d3ee55', borderRadius: 20, padding: 28,
          boxShadow: '0 20px 80px rgba(0,0,0,0.7)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 }}>
          <div style={{ fontSize: 24, fontWeight: 900, color: '#22d3ee' }}>🔊 Настройки озвучки</div>
          <button onClick={onClose} style={{
            padding: '8px 16px', fontSize: 14, fontWeight: 700,
            background: '#1c2030', color: '#e8ecf5',
            border: '1px solid #2a3042', borderRadius: 10, cursor: 'pointer',
          }}>Закрыть</button>
        </div>

        {!isSpeechSupported() && (
          <div style={{ padding: 12, borderRadius: 10, background: 'rgba(248,113,113,0.15)', border: '1px solid #f87171', fontSize: 14, marginBottom: 14 }}>
            В этом браузере синтез речи не поддерживается. Откройте ТВ в Chrome/Edge/Safari.
          </div>
        )}
        {isSpeechSupported() && voices.length > 0 && ruCount === 0 && (
          <div style={{ padding: 12, borderRadius: 10, background: 'rgba(250,204,21,0.12)', border: '1px solid rgba(250,204,21,0.5)', fontSize: 13, marginBottom: 14, color: '#facc15' }}>
            Русские голоса не найдены в системе. Установите русский голосовой пакет (Windows: Параметры → Время и язык → Речь) — иначе озвучка будет на другом языке.
          </div>
        )}

        {/* Вкл/выкл */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
          <button
            onClick={() => upd({ muted: !cfg.muted })}
            style={{
              padding: '10px 22px', fontSize: 15, fontWeight: 800, borderRadius: 12,
              border: 'none', cursor: 'pointer',
              background: cfg.muted ? '#7f1d1d' : '#14532d',
              color: '#fff',
            }}
          >
            {cfg.muted ? '🔇 Озвучка выключена — включить' : '🔊 Озвучка включена — выключить'}
          </button>
          <span style={{ fontSize: 12, opacity: 0.6 }}>Горячий переключатель ведущего</span>
        </div>

        {/* Выбор голоса */}
        <div style={{ marginBottom: 16 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: '#8ab4ff', marginBottom: 6 }}>Голос ведущего</div>
          <select
            value={cfg.voiceName}
            onChange={e => upd({ voiceName: e.target.value })}
            style={{ width: '100%', padding: 12, fontSize: 15, background: '#0a0e1f', color: '#e8ecf5', border: '1px solid #242b52', borderRadius: 10 }}
          >
            <option value="">Авто (лучший русский голос системы)</option>
            {voices.map(v => (
              <option key={v.name} value={v.name}>
                {v.name} — {v.lang}{/^ru(-|_)?/i.test(v.lang) ? ' 🇷🇺' : ''}
              </option>
            ))}
          </select>
          <div style={{ fontSize: 11, opacity: 0.55, marginTop: 4 }}>
            Найдено голосов: {voices.length}, русских: {ruCount}
          </div>
        </div>

        {/* Слайдеры */}
        <Slider label="Скорость речи" min={0.5} max={1.5} step={0.05}
          value={cfg.rate} onChange={v => upd({ rate: v })} format={v => v.toFixed(2) + 'x'} />
        <Slider label="Тон голоса" min={0.5} max={1.5} step={0.05}
          value={cfg.pitch} onChange={v => upd({ pitch: v })} format={v => v.toFixed(2)} />
        <Slider label="Громкость" min={0} max={1} step={0.05}
          value={cfg.volume} onChange={v => upd({ volume: v })} format={v => Math.round(v * 100) + '%'} />

        {/* Тест и сброс */}
        <div style={{ display: 'flex', gap: 10, marginTop: 18, flexWrap: 'wrap' }}>
          <button
            onClick={() => preview('Горцы! Ночь опускается на аул. Чужаки, сделайте свой выбор — осталось десять секунд.')}
            style={{
              padding: '12px 22px', fontSize: 15, fontWeight: 800, borderRadius: 12,
              background: 'linear-gradient(90deg,#22d3ee,#8b5cf6)', color: '#fff',
              border: 'none', cursor: 'pointer',
            }}
          >
            ▶ Проверить голос
          </button>
          {hasOverride && (
            <button
              onClick={() => { resetLocalVoiceConfig(); setCfg(getEffectiveVoiceConfig()); setHasOverride(false); setTested(false); }}
              style={{
                padding: '12px 22px', fontSize: 15, fontWeight: 700, borderRadius: 12,
                background: '#2a2a2a', color: '#e8ecf5', border: '1px solid #666', cursor: 'pointer',
              }}
            >
              ↺ Сбросить настройки ТВ (вернуть из комнаты)
            </button>
          )}
        </div>

        {tested && (
          <div style={{ fontSize: 12, opacity: 0.6, marginTop: 10 }}>
            Если тишина: проверьте громкость ТВ/монитора, включена ли озвучка выше, и что браузер
            разрешает автоплей звука (нажмите что-нибудь на странице, если требуется).
          </div>
        )}

        <div style={{ fontSize: 11, opacity: 0.5, marginTop: 16, lineHeight: 1.6 }}>
          Базовые настройки задаёт ведущий в админке (скорость/тон/громкость/голос комнаты).
          Здесь вы настраиваете голос именно этого ТВ — локальные настройки имеют приоритет.
        </div>
      </div>
    </div>
  );
}

function Slider({
  label, min, max, step, value, onChange, format,
}: {
  label: string; min: number; max: number; step: number;
  value: number; onChange: (v: number) => void; format: (v: number) => string;
}) {
  return (
    <div style={{ marginBottom: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 6 }}>
        <span style={{ fontWeight: 700, color: '#8ab4ff' }}>{label}</span>
        <span style={{ opacity: 0.75, fontVariantNumeric: 'tabular-nums' }}>{format(value)}</span>
      </div>
      <input
        type="range" min={min} max={max} step={step} value={value}
        onChange={e => onChange(parseFloat(e.target.value))}
        style={{ width: '100%', accentColor: '#22d3ee' }}
      />
    </div>
  );
}

/* ==================== Оверлей выбитого достижения (ТВ) ==================== */

function AchievementPopup({ a }: { a: AchPopup }) {
  const color = a.rarityColor || '#facc15';
  const rays = Array.from({ length: 12 }, (_, i) => i * 30);

  return (
    <div style={{
      position: 'relative', width: 560, maxWidth: '80vw',
      // eslint-disable-next-line
      ['--ach-color' as any]: `${color}bb`,
      background: 'linear-gradient(160deg, rgba(12,16,34,0.97), rgba(20,14,40,0.97))',
      borderRadius: 26,
      border: `3px solid ${color}`,
      padding: '30px 40px 26px',
      textAlign: 'center',
      color: '#f2f4fb',
      animation: 'tv-ach-in 0.8s cubic-bezier(0.2, 1.35, 0.4, 1) both, tv-ach-glow 2.2s ease-in-out 0.8s infinite, tv-ach-out 0.6s ease-in 7s both',
    }}>
      {/* вращающиеся лучи за карточкой */}
      <div style={{ position: 'absolute', top: '50%', left: '50%', width: 900, height: 900, pointerEvents: 'none', zIndex: -1, opacity: 0.5 }}>
        {rays.map(deg => (
          <div key={deg} style={{
            position: 'absolute', top: '50%', left: '50%', width: 420, height: 3,
            transformOrigin: '0 50%',
            transform: `translate(0, -50%) rotate(${deg}deg)`,
            background: `linear-gradient(90deg, ${color}55, transparent)`,
            filter: 'blur(1px)',
          }} />
        ))}
      </div>

      <div style={{ fontSize: 12, letterSpacing: 4, opacity: 0.75, fontWeight: 700 }}>
        НОВОЕ ДОСТИЖЕНИЕ
      </div>

      <div style={{
        margin: '14px auto 8px', width: 108, height: 108, borderRadius: '50%',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: `radial-gradient(circle, ${color}33, transparent 72%)`,
        border: `2.5px solid ${color}`,
        boxShadow: `0 0 34px ${color}88, inset 0 0 26px ${color}44`,
        animation: 'tv-ach-medal 2s ease-in-out 0.8s infinite',
      }}>
        <Icon name={(a.icon as any) || 'medal'} size={62} color={color} strokeWidth={1.5} />
      </div>

      <div style={{
        fontSize: 34, fontWeight: 900, letterSpacing: 1, margin: '6px 0 2px',
        background: `linear-gradient(90deg, #f2f4fb 30%, ${color} 50%, #f2f4fb 70%)`,
        backgroundSize: '200% 100%',
        WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent',
        animation: 'tv-ach-shine 2.6s linear infinite',
      }}>
        {a.name}
      </div>

      <div style={{ fontSize: 14, fontWeight: 800, color, letterSpacing: 1 }}>
        «{a.rarityName}»
      </div>

      <div style={{ fontSize: 20, marginTop: 12, opacity: 0.95 }}>
        Горец <b style={{ color }}>{a.nickname}</b>
      </div>

      {a.currency > 0 && (
        <div style={{
          marginTop: 10, display: 'inline-flex', alignItems: 'center', gap: 8,
          padding: '7px 18px', borderRadius: 12, fontSize: 16, fontWeight: 800,
          background: 'rgba(34,211,238,0.14)', border: '1px solid rgba(34,211,238,0.5)', color: '#22d3ee',
        }}>
          <Icon name="flame" size={16} color="#22d3ee" />
          +{a.currency} жьгъе
        </div>
      )}
    </div>
  );
}

// ─── Оверлей наград партии («Лучший детектив», «Лучший лжец», …) ─────────────

const AWARD_META: Record<string, { icon: string; color: string }> = {
  best_detective: { icon: 'eagle', color: '#60a5fa' },
  best_liar: { icon: 'dagger', color: '#ef4444' },
  most_suspicious: { icon: 'scales', color: '#facc15' },
  mvp: { icon: 'medal', color: '#4ade80' },
};

function AwardsOverlay({ info, matchRewards }: { info: AwardsInfo; matchRewards?: any }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);

  const v = info.mvpVoting;
  const secLeft = v ? Math.max(0, Math.ceil((v.endsAt - now) / 1000)) : 0;
  const topEarners: any[] = (matchRewards?.breakdown || []).slice(0, 3);

  return (
    <div style={{
      position: 'fixed', top: 90, left: 0, right: 340, zIndex: 28000,
      display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, pointerEvents: 'none',
    }}>
      <div style={{
        padding: '10px 40px', borderRadius: 16,
        background: 'linear-gradient(135deg, #7c3aed, #312e81)',
        border: '2px solid #facc1588', fontSize: 26, fontWeight: 900, letterSpacing: 2,
        boxShadow: '0 14px 44px rgba(0,0,0,0.6)', color: '#facc15',
        animation: 'tv-banner-in 0.55s cubic-bezier(0.2, 1.3, 0.4, 1) both',
      }}>
        Награды партии
      </div>

      {/* Заработано за партию: за что именно выданы жьгъэ (топ-3) */}
      {topEarners.length > 0 && (
        <div style={{
          minWidth: 560, padding: '14px 30px', borderRadius: 18,
          background: 'linear-gradient(135deg, rgba(8,47,73,0.95), rgba(3,7,18,0.95))',
          border: '2px solid rgba(34,211,238,0.55)',
          boxShadow: '0 12px 36px rgba(0,0,0,0.55), 0 0 24px rgba(34,211,238,0.3)',
          animation: 'tv-banner-in 0.6s cubic-bezier(0.2, 1.3, 0.4, 1) both',
        }}>
          <div style={{ fontSize: 14, fontWeight: 900, letterSpacing: 2, color: '#22d3ee', marginBottom: 8 }}>
            ЗАРАБОТАНО ЗА ПАРТИЮ — за что выданы жьгъэ
          </div>
          {topEarners.map((r, i) => (
            <div key={r.userId} style={{ padding: '5px 0', borderTop: i ? '1px solid rgba(34,211,238,0.2)' : 'none' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <span style={{ fontSize: 22, fontWeight: 900 }}>{r.nickname}</span>
                <span style={{ fontSize: 22, fontWeight: 900, color: r.total >= 0 ? '#4ade80' : '#f87171' }}>
                  {r.total >= 0 ? '+' : ''}{r.total} жьгъэ
                </span>
              </div>
              <div style={{ fontSize: 13, opacity: 0.7, lineHeight: 1.45 }}>
                {r.items.map((it: any, j: number) => (
                  <span key={j} style={{ marginRight: 14, whiteSpace: 'nowrap' }}>
                    {it.label} <b style={{ color: it.amount >= 0 ? '#4ade80' : '#f87171' }}>{it.amount >= 0 ? '+' : ''}{it.amount}</b>
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {info.awards.map((a, i) => {
        const meta = AWARD_META[a.type] || { icon: 'medal', color: '#4ade80' };
        return (
          <div key={a.type + i} style={{
            minWidth: 460, padding: '16px 28px', borderRadius: 18,
            background: 'var(--tv-card)', border: `2px solid ${meta.color}77`,
            display: 'flex', alignItems: 'center', gap: 18,
            boxShadow: `0 12px 36px rgba(0,0,0,0.55), 0 0 24px ${meta.color}44`,
            animation: `tv-banner-in 0.6s cubic-bezier(0.2, 1.3, 0.4, 1) ${i * 0.25}s both`,
          }}>
            <div style={{ filter: `drop-shadow(0 0 12px ${meta.color})` }}>
              <Icon name={meta.icon as any} size={44} color={meta.color} />
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 15, letterSpacing: 1, color: meta.color, fontWeight: 800 }}>{a.title.toUpperCase()}</div>
              <div style={{ fontSize: 30, fontWeight: 900 }}>{a.nickname}</div>
              <div style={{ fontSize: 13, opacity: 0.65, marginTop: 2 }}>{a.description}</div>
            </div>
            {a.prize > 0 && (
              <div style={{
                padding: '8px 16px', borderRadius: 12, fontSize: 18, fontWeight: 800,
                background: 'rgba(34,211,238,0.12)', border: '1px solid rgba(34,211,238,0.5)', color: '#22d3ee',
              }}>+{a.prize}</div>
            )}
          </div>
        );
      })}

      {/* Голосование за MVP */}
      {v && (
        <div style={{
          minWidth: 460, padding: '16px 28px', borderRadius: 18,
          background: 'var(--tv-card)', border: '2px solid #4ade8077',
          boxShadow: '0 12px 36px rgba(0,0,0,0.55), 0 0 24px rgba(74,222,128,0.3)',
          animation: 'tv-banner-in 0.6s cubic-bezier(0.2, 1.3, 0.4, 1) 0.4s both',
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <div style={{ fontSize: 17, fontWeight: 900, color: '#4ade80', letterSpacing: 1 }}>
              КТО MVP ПАРТИИ? Голосуй на телефоне
            </div>
            <div style={{
              padding: '5px 14px', borderRadius: 10, background: 'rgba(0,0,0,0.5)',
              border: '1px solid #4ade8066', color: '#4ade80', fontWeight: 900, fontSize: 18,
              fontVariantNumeric: 'tabular-nums',
            }}>{Math.floor(secLeft / 60)}:{String(secLeft % 60).padStart(2, '0')}</div>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {(v.candidates || []).map((c: any) => {
              const cnt = v.counts?.[c.userId] || 0;
              return (
                <div key={c.userId} style={{
                  padding: '6px 14px', borderRadius: 10, fontSize: 15, fontWeight: 700,
                  background: cnt > 0 ? 'rgba(74,222,128,0.14)' : 'rgba(0,0,0,0.35)',
                  border: cnt > 0 ? '1px solid #4ade8077' : '1px solid var(--tv-border)',
                }}>
                  {c.nickname}{cnt > 0 && <span style={{ color: '#4ade80', marginLeft: 8 }}>{cnt}</span>}
                </div>
              );
            })}
          </div>
          <div style={{ fontSize: 12, opacity: 0.6, marginTop: 8 }}>
            Проголосовали: {v.votedCount || 0} / {v.totalVoters || 0}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Оверлей «MVP партии» по итогам голосования ──────────────────────────────

function MvpOverlay({ data }: { data: any }) {
  const mvp = data.mvp;
  if (!mvp) {
    return (
      <div style={{
        position: 'fixed', top: 90, left: 0, right: 340, zIndex: 28000,
        display: 'flex', justifyContent: 'center', pointerEvents: 'none',
      }}>
        <div style={{
          padding: '18px 44px', borderRadius: 18, background: 'var(--tv-card)',
          border: '2px solid var(--tv-border)', fontSize: 22, fontWeight: 800, opacity: 0.9,
          animation: 'tv-banner-in 0.55s cubic-bezier(0.2, 1.3, 0.4, 1) both',
        }}>
          {data.message || 'MVP не присуждён'}
        </div>
      </div>
    );
  }
  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 28000,
      display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none',
    }}>
      <div style={{
        textAlign: 'center', padding: '40px 70px', borderRadius: 26,
        background: 'linear-gradient(150deg, rgba(20,83,45,0.95), rgba(15,10,31,0.97))',
        border: '3px solid #4ade80', boxShadow: '0 0 80px rgba(74,222,128,0.4)',
        animation: 'tv-banner-in 0.7s cubic-bezier(0.2, 1.3, 0.4, 1) both',
      }}>
        <div style={{ display: 'flex', justifyContent: 'center', animation: 'tv-float 4s ease-in-out infinite' }}>
          <Icon name="medal" size={92} color="#4ade80" />
        </div>
        <div style={{ fontSize: 15, letterSpacing: 4, color: '#4ade80', marginTop: 12, fontWeight: 800 }}>
          MVP ПАРТИИ
        </div>
        <div style={{ fontSize: 56, fontWeight: 900, margin: '8px 0', color: '#f2f4fb' }}>{mvp.nickname}</div>
        <div style={{ fontSize: 18, opacity: 0.8 }}>
          {mvp.votes} голосов горцев
        </div>
        {mvp.prize > 0 && (
          <div style={{
            marginTop: 14, display: 'inline-flex', alignItems: 'center', gap: 8,
            padding: '9px 22px', borderRadius: 14, fontSize: 22, fontWeight: 900,
            background: 'rgba(34,211,238,0.14)', border: '1px solid rgba(34,211,238,0.5)', color: '#22d3ee',
          }}>
            <Icon name="flame" size={18} color="#22d3ee" />
            +{mvp.prize} жьгъе
          </div>
        )}
      </div>
    </div>
  );
}
