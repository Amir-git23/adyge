import { resolveTeams, parseTeamPrefs } from '../../../games/tanks/engine';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { io, type Socket } from 'socket.io-client';
import { QRCodeCanvas } from 'qrcode.react';
import { SERVER_URL, WS_URL, resolveAssetUrl } from './api';
import { MountainAulGameScreen } from './MountainAul';
import { ChessTvScreen, type ChessTvEvent } from './Chess';
import { TournamentBroadcast } from './Tournament';
import {
  chessMockVariant, chessMockState, chessMockEvents, chessMockGame, chessMockRoom,
  MOCK_TOURNAMENT_BOARDS, MOCK_RESULT_MATE, type ChessMockVariant,
} from './chessMock';
import {
  speak, initSpeech, stopSpeaking, getEffectiveVoiceConfig, saveLocalVoiceConfig,
  resetLocalVoiceConfig, hasLocalOverride, applyRoomVoiceSettings, listVoices,
  isSpeechSupported, hasRuVoices, getActiveVoiceName, type VoiceConfig,
} from './speech';
import { pickLobbyPhrase } from './tvPhrases';
import { resolveGlass, GLASS_DEFAULTS, type LiquidGlassConfig } from '../../../shared/src/liquid-glass/config';
import { applyLiquidGlass } from '../../../shared/src/liquid-glass/runtime';
import {
  TV_THEMES, themeToStyle, resolveTheme, getSavedThemeChoice, saveThemeChoice,
  rankOf, type TvTheme, type ThemeFx,
} from './tvTheme';
import {
  pickEntryAnim, resetAnimPools, shopAnimToStyle, TV_GLOBAL_CSS,
} from './tvAnims';
import { Icon, RoleIcon } from './icons';
import { BrandMark, BrandLockup } from './components/Brand';
import { BrandIntro } from './components/BrandIntro';
import { brandSfx } from '../../../shared/src/brand/intro';

/** Партии один на один (шахматы, шашки) — общий ТВ-экран ChessTvScreen с финальным оверлеем */
const isDuelModule = (gameModuleId: string | null | undefined): boolean => gameModuleId === 'chess' || gameModuleId === 'checkers';
import { TanksTvScreen } from './Tanks';
import { tanksFeed } from './tanksFeed';

interface EmotePopup { id: number; userId: number | null; nickname: string; emoteId: string; left: number; drift: number; dur: number; size: number; at: number; }
interface EventBanner { id: number; text: string; kind: 'info' | 'finish' | 'big'; }
interface PlayLink { ip: string; url: string; label: string; loopback: boolean; }
interface AchPopup {
  id: number; nickname: string; name: string;
  rarityName: string; rarityColor: string; icon: string | null; currency: number;
}
// На ТВ из наград остаётся ТОЛЬКО лучший игрок матча — в финальном экране.
// Номинации/заработок/MVP-оверлеи убраны: финал — победитель, роли, MVP.

// Выбранный IP сохраняется на ТВ — чтобы после перезагрузки не сбрасывался
const IP_PREF_KEY = 'adyge_tv_ip';
function loadPreferredIp(): string {
  try { return localStorage.getItem(IP_PREF_KEY) || ''; } catch { return ''; }
}
function savePreferredIp(ip: string) {
  try { localStorage.setItem(IP_PREF_KEY, ip); } catch { /* приватный режим */ }
}

// Правая панель «Живое табло»: по умолчанию СКРЫТА (загромождает экран),
// показ/скрытие запоминается — ведущий решает сам. Явное 'shown' открывает.
const SIDE_PREF_KEY = 'adyge_tv_side';
function loadSideOpen(): boolean {
  try { return localStorage.getItem(SIDE_PREF_KEY) === 'shown'; } catch { return false; }
}
function saveSideOpen(open: boolean) {
  try { localStorage.setItem(SIDE_PREF_KEY, open ? 'shown' : 'hidden'); } catch { /* приватный режим */ }
}

// Турнирный эфир: 'auto' — показывается, когда идёт турнир и ни один стол не выведен на ТВ;
// 'on' — всегда поверх всего; 'off' — выключен. Выбор ведущего запоминается.
type TournamentView = 'auto' | 'on' | 'off';
const TOURN_PREF_KEY = 'adyge_tv_tournament';
function loadTournamentView(): TournamentView {
  try {
    const x = localStorage.getItem(TOURN_PREF_KEY);
    return x === 'on' || x === 'off' ? x : 'auto';
  } catch { return 'auto'; }
}
function saveTournamentView(v: TournamentView) {
  try { localStorage.setItem(TOURN_PREF_KEY, v); } catch { /* приватный режим */ }
}

// vmin-масштаб: значения заданы для 1920×1080 (1vmin = 10.8px), на 1280×720 всё
// уменьшается пропорционально (0.667×) — ничего не налезает друг на друга.
const v = (px: number): string => `${(px / 10.8).toFixed(3)}vmin`;
// Тот же масштаб в пикселях — для SVG-иконок, которым нужны числа
const vpx = (px: number): number => Math.round((px / 10.8) * Math.min(window.innerWidth || 1920, window.innerHeight || 1080) / 100);
// Типографика: заголовочный (Philosopher) и основной (Golos Text) стеки
const FONT_DISPLAY = 'var(--tv-font-display)';
const FONT_BODY = 'var(--tv-font-body)';

/** Единая тонкая рамка 1px с лёгкой тенью — вместо светящихся «карточек» */
const CARD_STYLE: CSSProperties = {
  background: 'var(--tv-card)',
  border: '1px solid var(--tv-border)',
  borderRadius: '20px',
  boxShadow: '0 8px 24px rgba(0,0,0,0.28)',
};

/** Адрес страницы игры для телефонов — со слешем в конце: он одинаково открывается и с сервера
 *  (порт 3000), и с Vite в режиме разработки (5174), без лишних перенаправлений. */
function buildPlayUrls(ips: string[], code?: string): PlayLink[] {
  const loc = window.location;
  const proto = loc.protocol;
  const tvPort = loc.port;
  const host = loc.hostname;
  const isViteDev = tvPort === '5173' || tvPort === '5174' || tvPort === '5175';
  const isLoopback = (h: string) => h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]';
  const list = ips.length ? ips : [host];
  const port = isViteDev ? '5174' : tvPort;
  return list.map(ip => {
    // IPv6-адрес в URL пишется в квадратных скобках
    const hostPart = ip.includes(':') && !ip.startsWith('[') ? `[${ip}]` : ip;
    const origin = `${proto}//${hostPart}${port ? ':' + port : ''}`;
    const base = `${origin}/play/`;
    return {
      ip, url: code ? `${base}?code=${code}` : base,
      label: `${origin}/play`,
      loopback: isLoopback(ip),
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
  // Лучший игрок матча (приходит событиями match:awards / match:mvp-result)
  const [matchMvp, setMatchMvp] = useState<any>(null);
  // Анонс прогноза роли («Амир: „X — Альмаст!"») — драма дня на ТВ
  const [predictionBanner, setPredictionBanner] = useState<any>(null);
  const [lanIps, setLanIps] = useState<string[]>([]);
  const [ipIdx, setIpIdx] = useState(0);
  const [liveBoard, setLiveBoard] = useState<any>(null);
  const [collectiveCase, setCollectiveCase] = useState<any>(null);
  // Шахматы: последнее событие партии (счётчик seq различает одинаковые события),
  // обзор досок турнира (payload «tournament:boards») и признак открытого обзора
  const [chessEvent, setChessEvent] = useState<ChessTvEvent | null>(null);
  const chessEventSeq = useRef(0);
  const [tournamentBoards, setTournamentBoards] = useState<any>(null);
  const [chessOverview, setChessOverview] = useState(false);
  // Турнирный эфир: текущий турнир (GET /api/tv/tournament) и режим показа
  const [tvTournament, setTvTournament] = useState<any>(null);
  const [tournamentView, setTournamentView] = useState<TournamentView>(() => loadTournamentView());
  // Мок-режим шахмат (#chess-mock…): сервер не нужен, данные из chessMock.ts
  const chessMock: ChessMockVariant | null = useMemo(() => chessMockVariant(), []);
  const [voicePanelOpen, setVoicePanelOpen] = useState(false);
  const [themePanelOpen, setThemePanelOpen] = useState(false);
  const [themeChoice, setThemeChoice] = useState<string>(() => getSavedThemeChoice());
  // Правая панель «ЖИВОЕ ТАБЛО» — можно убрать, состояние сохраняется
  const [sideOpen, setSideOpen] = useState<boolean>(() => loadSideOpen());
  const toggleSide = () => setSideOpen(v => { saveSideOpen(!v); return !v; });
  // Заставка при входе: играет при каждой загрузке ТВ. Если матч уже идёт (ТВ перезагрузили
  // посреди игры) — не закрываем игру, показываем сразу экран. #nointro — для проверок;
  // мок-режимы (#…-mock) заставку тоже пропускают.
  const [intro, setIntro] = useState<'wait' | 'play' | 'done'>(() =>
    (window.location.hash === '#nointro' || window.location.hash.includes('mock')) ? 'done' : 'wait');
  // «Штамп» эмблемы в момент старта матча
  const [bumperKey, setBumperKey] = useState(0);
  const prevStatusRef = useRef<string | null>(null);
  // Звуки заставки: включение/выключение запоминается на ТВ
  const [sfxMuted, setSfxMuted] = useState<boolean>(() => {
    try { return localStorage.getItem('adyge_tv_sfx_muted') === '1'; } catch { return false; }
  });
  useEffect(() => { brandSfx.setMuted(sfxMuted); }, [sfxMuted]);
  function toggleSfx() {
    setSfxMuted(m => {
      try { localStorage.setItem('adyge_tv_sfx_muted', m ? '0' : '1'); } catch { /* приватный режим */ }
      return !m;
    });
  }
  const socketRef = useRef<Socket | null>(null);
  const roomRef = useRef<any>(null);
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

  // Жидкое стекло ТВ: общий профиль с сервера (админка) → поверх него fx.glass самой темы.
  // ТВ показывает ноутбук в Chromium — качество high: линза у кромки, радужная кромка, живая рябь.
  const [serverGlass, setServerGlass] = useState<unknown>(undefined);
  useEffect(() => {
    let alive = true;
    fetch(`${SERVER_URL}/api/settings/appearance`).then(r => r.ok ? r.json() : Promise.reject()).then(d => { if (alive) setServerGlass(d?.glass?.tv ?? null); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  const glassTheme: LiquidGlassConfig = useMemo(
    () => resolveGlass(theme.fx.glass ?? {}, resolveGlass(serverGlass, { ...GLASS_DEFAULTS, refraction: 0.55, sheen: 0.55, blur: 18 })),
    [theme, serverGlass],
  );
  useEffect(() => {
    applyLiquidGlass({
      cfg: glassTheme,
      theme: { cardBg: theme.vars.cardBg, textColor: theme.vars.textColor, accent: theme.vars.accent },
    });
  }, [glassTheme, theme]);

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
      roomRef.current = data.room;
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

  // Турнирный эфир: сервер сам выбирает турнир (идущий, иначе набирающий участников)
  async function loadTvTournament() {
    try {
      const res = await fetch(`${SERVER_URL}/api/tv/tournament`, { credentials: 'include' });
      const d = await res.json();
      setTvTournament(d?.tournament || null);
      if (d?.boards && !chessOverview) setTournamentBoards(d.boards);
    } catch {}
  }

  useEffect(() => {
    initSpeech();

    // Мок-режим шахмат (#chess-mock…): без сервера и сокета — комната и партия из chessMock.ts.
    // Вариант «play» проигрывает сценарий по полуходам: снимок game:public + события game:event.
    if (chessMock) {
      const { room, game } = chessMockState(chessMock);
      roomRef.current = room;
      setRoom(room);
      setGamePublic(game);
      if (chessMock === 'overview') { setTournamentBoards(MOCK_TOURNAMENT_BOARDS); setChessOverview(true); }
      if (chessMock === 'play') {
        let step = 0;
        // #chess-mock-play-fast — полуход каждые 0.7 с (для быстрых проверок), иначе 3.5 с
        const period = window.location.hash.includes('fast') ? 700 : 3500;
        const t = setInterval(() => {
          step += 1;
          if (step > 14) { clearInterval(t); return; }
          setGamePublic(chessMockGame({ step, result: step >= 14 ? MOCK_RESULT_MATE : null }));
          for (const ev of chessMockEvents(step)) {
            chessEventSeq.current += 1;
            setChessEvent({ type: ev.type, data: ev.data, seq: chessEventSeq.current });
          }
        }, period);
        return () => clearInterval(t);
      }
      return;
    }

    fetch(`${SERVER_URL}/api/network`)
      .then(r => r.json())
      .then(d => { if (Array.isArray(d.ips)) setLanIps(d.ips); })
      .catch(() => {});

    loadLiveBoard();
    loadTvTournament();
    const poll = setInterval(() => { loadLiveBoard(); loadTvTournament(); }, 10000);
    // Страховка: пока комната не отображается, периодически перепроверяем активную комнату
    const activePoll = setInterval(() => { if (!roomRef.current) loadActive(); }, 15000);

    const s = io(WS_URL, { withCredentials: true, transports: ['websocket', 'polling'] });
    socketRef.current = s;

    s.on('connect', () => loadActive(s));
    s.on('tv:active-changed', () => loadActive(s));
    s.on('room:state', (st: any) => { roomRef.current = st; setRoom(st); if (st?.status === 'lobby') { setGamePublic(null); if (st?.gameModuleId === 'tanks') tanksFeed.reset(); } });
    s.on('game:public', (g: any) => {
      // «Танки»: 20 снимков в секунду — в ленту для экрана танков, без перерисовки всего приложения
      if (g?.game === 'tanks') { tanksFeed.push(g); return; }
      setGamePublic(g);
    });
    s.on('game:finished', () => {
      pushBanner('Матч завершён!', 'finish', 4000);
    });
    s.on('room:closed', () => {
      roomRef.current = null;
      setRoom(null);
      setGamePublic(null);
      setCollectiveCase(null);
    });
    s.on('session:end-all', () => loadActive(s));

    s.on('emote:show', (e: any) => {
      const id = Date.now() + Math.random();
      // Живые реакции: максимум 12 пузырей, дальше вытесняют старые
      setEmotes(prev => [...prev.slice(-11), {
        id, userId: typeof e.userId === 'number' ? e.userId : null, nickname: e.nickname, emoteId: e.emoteId, at: Date.now(),
        left: 3 + Math.random() * 62,
        drift: (Math.random() - 0.5) * 130,
        dur: 3.8 + Math.random() * 1.8,
        size: 30 + Math.random() * 14,
      }]);
      setTimeout(() => setEmotes(prev => prev.filter(x => x.id !== id)), 6200);
    });

    s.on('game:event', (ev: any) => {
      if (roomRef.current?.gameModuleId === 'tanks' && typeof ev?.type === 'string') { tanksFeed.event(ev); return; }
      // Экран шахмат/шашек живёт событиями: щелчок/удар, «Шах!», «Дамка!», слайд фигуры.
      // Счётчик seq — чтобы два одинаковых события подряд сработали оба.
      if (isDuelModule(roomRef.current?.gameModuleId)) {
        chessEventSeq.current += 1;
        setChessEvent({ type: ev?.type, data: ev?.data, seq: chessEventSeq.current });
      }
      if (ev.type === 'paused') pushBanner('Матч на паузе');
      else if (ev.type === 'resumed') pushBanner('Матч продолжен');
      else if (ev.type === 'timer_extended') pushBanner(`Таймер +${ev.data?.seconds} сек`);
      else if (ev.type === 'finished') pushBanner('Матч завершён!', 'finish', 4000);
    });

    // Все доски текущего тура турнира — ответ на tv:tournament { tournamentId }
    s.on('tournament:boards', (p: any) => setTournamentBoards(p));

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

    s.on('tournament:update', () => { loadLiveBoard(); loadTvTournament(); });

    // ==================== Награды партии: на ТВ остаётся только MVP ====================
    s.on('match:awards', (d: any) => {
      if (d.mvp) setMatchMvp(d.mvp);
    });
    s.on('match:mvp-result', (d: any) => {
      if (d.mvp) setMatchMvp(d.mvp);
    });

    // ==================== Ставки наблюдателей ====================
    s.on('bet:placed', (b: any) => {
      pushBanner(`Ставка: ${b.nickname} ставит ${b.stake} на ${b.prediction === 'mafia' ? 'альмастов' : 'аул'}`, 'info', 3600);
      speak(`${b.nickname} ставит ${b.stake} жыгъе на ${b.prediction === 'mafia' ? 'альмастов' : 'аул'}.`, { interrupt: false });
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

    // Разбивка заработка идёт только в телефоны — на ТВ её больше не показываем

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

    return () => { clearInterval(poll); clearInterval(activePoll); s.disconnect(); };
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

  // Если список IP обновился — подставляем сохранённый ранее адрес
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

  // Даём 350 мс на первый ответ сервера: если матч уже идёт — заставку не показываем
  useEffect(() => {
    if (intro !== 'wait') return;
    const t = window.setTimeout(() => {
      setIntro(roomRef.current?.status === 'playing' ? 'done' : 'play');
    }, 350);
    return () => window.clearTimeout(t);
  }, [intro]);

  // Лобби → игра: эмблема «выштамповывается» на ТВ со звуком
  useEffect(() => {
    const prev = prevStatusRef.current;
    const cur = room?.status ?? null;
    prevStatusRef.current = cur;
    if (prev === 'lobby' && cur === 'playing') setBumperKey(k => k + 1);
  }, [room?.status]);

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

  // ===== Шахматы: обзор всех досок турнира =====
  // Открытие/закрытие обзора эмитит tv:tournament { tournamentId | null }; выбор доски —
  // tv:subscribe { roomId }: сервер сам пришлёт room:state + game:public этой доски.
  function changeChessOverview(open: boolean) {
    setChessOverview(open);
    if (chessMock && open) setTournamentBoards(MOCK_TOURNAMENT_BOARDS);
  }
  function selectChessBoard(roomId: number) {
    socketRef.current?.emit('tv:subscribe', { roomId });
    if (chessMock) {
      // без сервера: показываем мок-снимок выбранной доски
      const b = MOCK_TOURNAMENT_BOARDS.boards.find((x: any) => x.roomId === roomId);
      if (b?.public) {
        const r = chessMockRoom(b.public, { id: roomId, joinCode: `T${roomId}` });
        roomRef.current = r;
        setRoom(r);
        setGamePublic(b.public);
      }
    }
  }
  // Комната сменилась или шахматный экран ушёл — обзор закрываем и отпускаем подписку
  useEffect(() => {
    if (!chessOverview || isDuelModule(room?.gameModuleId)) return;
    setChessOverview(false);
  }, [chessOverview, room?.gameModuleId]);

  // ===== Турнирный эфир =====
  // Показывается для идущего турнира (или набирающего участников), когда ни один
  // стол не выведен на ТВ; «Турнир» в углу переключает: авто → всегда → выкл.
  const showBroadcast = !!tvTournament && (tournamentView === 'on' || (tournamentView === 'auto' && !room));
  function cycleTournamentView() {
    const next: TournamentView = tournamentView === 'auto' ? 'on' : tournamentView === 'on' ? 'off' : 'auto';
    saveTournamentView(next);
    setTournamentView(next);
    pushBanner(next === 'auto' ? 'Турнирный эфир: автоматически' : next === 'on' ? 'Турнирный эфир: всегда на экране' : 'Турнирный эфир выключен');
  }
  // Подписка на доски турнира одна на всё: эфир или обзор досок в шахматном экране.
  // Иначе два места по очереди входили бы и выходили из socket-комнаты турнира.
  const wantBoardsTournamentId = (showBroadcast || chessOverview)
    ? (roomRef.current?.settings?.tournamentId ?? tvTournament?.id ?? null)
    : null;
  useEffect(() => {
    socketRef.current?.emit('tv:tournament', { tournamentId: wantBoardsTournamentId });
  }, [wantBoardsTournamentId]);

  return (
    <div style={{
      display: 'flex', height: '100vh', overflow: 'hidden', position: 'relative',
      background: `radial-gradient(circle at 50% 30%, var(--tv-bg-accent), var(--tv-bg) 78%)`,
      color: 'var(--tv-text)',
      fontFamily: FONT_BODY,
      ...themeToStyle(theme),
    }}>
      <style>{TV_GLOBAL_CSS}</style>
      <ThemeFxBackground theme={theme} />
      {/* Заставка входа: пока решаем, показывать ли её, экран уже закрыт фирменным фоном */}
      {intro === 'wait' && <div style={{ position: 'fixed', inset: 0, zIndex: 100000, background: 'radial-gradient(circle at 50% 42%, #0f5e33 0%, #0a4525 48%, #052815 100%)' }} />}
      {/* После заставки экран ждёт, пока она растворится, и только тогда снимается */}
      {intro === 'play' && <BrandIntro variant="full" sound={!sfxMuted} onDone={() => window.setTimeout(() => setIntro('done'), 950)} />}
      {bumperKey > 0 && <BrandIntro key={bumperKey} variant="burst" caption="Матч начинается" sound={!sfxMuted} />}

      <div style={{ flex: 1, overflow: 'hidden', position: 'relative', zIndex: 1 }}>
        {emotes.length > 0 && emotes.map(e => (
          <div key={e.id} style={{
            position: 'fixed', left: `${e.left}%`, bottom: 40, zIndex: 200, pointerEvents: 'none',
            ['--react-drift' as any]: `${e.drift}px`,
            animation: `tv-react-rise ${e.dur}s ease-out forwards`,
          }}>
            <div style={{
              display: 'flex', alignItems: 'center', gap: 10,
              padding: '8px 18px 8px 14px', borderRadius: 999,
              background: 'rgba(3,7,18,0.72)', border: '1px solid rgba(148,163,184,0.28)',
              boxShadow: '0 4px 14px rgba(0,0,0,0.35)',
              animation: 'tv-react-sway 3.4s ease-in-out infinite',
            }}>
              <span style={{ fontSize: e.size, lineHeight: 1 }}>{e.emoteId}</span>
              <span style={{ fontSize: 22, fontWeight: 700, color: '#e2e8f0', whiteSpace: 'nowrap' }}>{e.nickname}</span>
            </div>
          </div>
        ))}

        {banners.length > 0 && (
          <div style={{ position: 'fixed', top: 24, left: 0, right: sideOpen ? 440 : 0, transition: 'right 0.35s ease', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, zIndex: 9999, pointerEvents: 'none' }}>
            {banners.map(b => (
              <div key={b.id} style={{
                fontFamily: FONT_BODY,
                padding: b.kind === 'finish' ? '20px 44px' : '14px 32px',
                background: b.kind === 'finish' ? 'rgba(22,101,52,0.94)' : 'rgba(67,56,202,0.92)',
                borderRadius: 20,
                border: b.kind === 'finish' ? '1px solid rgba(74,222,128,0.55)' : '1px solid rgba(167,139,250,0.55)',
                fontSize: b.kind === 'finish' ? 34 : 26,
                fontWeight: 700,
                letterSpacing: 0.3,
                boxShadow: '0 10px 30px rgba(0,0,0,0.45)',
                animation: 'tv-banner-in 0.55s cubic-bezier(0.2, 1.1, 0.4, 1) both',
              }}>{b.text}</div>
            ))}
          </div>
        )}

        {achPopups.length > 0 && (
          <div style={{ position: 'fixed', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 22, zIndex: 30000, pointerEvents: 'none' }}>
            {achPopups.map(a => <AchievementPopup key={a.id} a={a} />)}
          </div>
        )}

        {showBroadcast && tvTournament ? (
          <TournamentBroadcast
            tournament={tvTournament}
            boards={tournamentBoards}
            sideW={sideOpen ? 424 : 0}
            playUrl={playLink?.url}
            onClose={() => { saveTournamentView('off'); setTournamentView('off'); }}
            onSelectRoom={(roomId) => {
              saveTournamentView('auto'); setTournamentView('auto');
              socketRef.current?.emit('tv:subscribe', { roomId });
            }}
          />
        ) : !room ? (
          <WaitingScreen playUrl={playLink?.url} />
        ) : room.gameModuleId === 'tanks' && (room.status === 'playing' || tanksFeed.get()?.status === 'finished') ? (
          <TanksTvScreen room={room} sfxMuted={sfxMuted} emotes={emotes} />
        ) : (room.status === 'playing' || gamePublic?.winner
             // шахматы/шашки: финальный оверлей остаётся на экране, пока комната не сменится
             || (isDuelModule(room.gameModuleId) && gamePublic?.status === 'finished')) && gamePublic ? (
          room.gameModuleId === 'mountain_aul'
            ? <MountainAulGameScreen room={room} game={gamePublic} predictionBanner={predictionBanner} matchMvp={matchMvp} sidebarOpen={sideOpen} />
            : isDuelModule(room.gameModuleId)
            ? <ChessTvScreen
                room={room} game={gamePublic} lastEvent={chessEvent} sidebarOpen={sideOpen}
                boards={tournamentBoards} overviewOpen={chessOverview}
                onOverviewChange={changeChessOverview} onSelectBoard={selectChessBoard}
                sfxMuted={sfxMuted}
              />
            : <GameScreen room={room} game={gamePublic} />
        ) : (
          <LobbyScreen room={room} lanIps={lanIps} collectiveCase={collectiveCase} playUrl={playLink?.url} ipIdx={ipIdx} onChooseIp={chooseIp} />
        )}
      </div>

      {/* ===== Правая панель «ЖИВОЕ ТАБЛО» — можно убрать, состояние сохраняется ===== */}
      <aside style={{
        width: sideOpen ? 424 : 0,
        borderLeft: sideOpen ? '1px solid var(--tv-border)' : '1px solid transparent',
        padding: sideOpen ? 24 : 0,
        transition: 'width 0.35s ease, padding 0.35s ease',
        background: 'color-mix(in srgb, var(--tv-bg) 90%, black)',
        backdropFilter: 'blur(6px)',
        display: 'flex', flexDirection: 'column', gap: 16, overflow: 'hidden',
        zIndex: 2, flexShrink: 0, fontFamily: FONT_BODY,
      }}>
        <div className="tv-scroll" style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 16, height: '100%', minHeight: 0, overflowY: 'auto' }}>
        <div style={{ textAlign: 'center', flexShrink: 0 }}>
          <div style={{ fontSize: 22, opacity: 0.8, letterSpacing: 3 }}>ЖИВОЕ ТАБЛО</div>
          <div style={{
            fontFamily: FONT_DISPLAY, fontSize: 44, fontWeight: 700, letterSpacing: 6, color: 'var(--tv-accent)', lineHeight: 1.15,
          }}>АДЫГЭ</div>
        </div>

        {liveBoard?.overallTop?.length > 0 && (
          <SideCard title="ОБЩИЙ РЕЙТИНГ · ТОП ПО ВСЕМ" accent="#facc15">
            {liveBoard.overallTop.slice(0, 3).map((p: any, i: number) => (
              <div key={p.userId} style={{
                display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                fontSize: 24, fontWeight: 700, padding: '8px 12px', borderRadius: 12, gap: 12,
                background: i === 0 ? 'rgba(250,204,21,0.14)' : i === 1 ? 'rgba(203,213,225,0.10)' : 'rgba(196,132,90,0.10)',
                border: `1px solid ${i === 0 ? '#facc1555' : i === 1 ? '#cbd5e144' : '#c4845a44'}`,
                marginBottom: 6,
              }}>
                <span>{['🥇', '🥈', '🥉'][i]} {p.nickname}</span>
                <span style={{ color: '#facc15', fontWeight: 900 }}>{p.rating}</span>
              </div>
            ))}
            {liveBoard.overallTop.slice(3, 6).map((p: any, i: number) => (
              <div key={p.userId} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 22, padding: '4px 12px', opacity: 0.85, gap: 12 }}>
                <span><span style={{ opacity: 0.5 }}>#{i + 4}</span> {p.nickname}</span>
                <span style={{ fontWeight: 700 }}>{p.rating}</span>
              </div>
            ))}
          </SideCard>
        )}

        {liveBoard?.records && (liveBoard.records.bestMatch || liveBoard.records.matchesTotal > 0) && (
          <SideCard title="РЕКОРДЫ АУЛА" accent="#f97316">
            {liveBoard.records.bestMatch && (
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, minWidth: 0, fontSize: 22, padding: '5px 0' }}>
                <span style={{ flexShrink: 0 }}>🏆 Рекорд партии</span>
                <span style={{ fontWeight: 800, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{liveBoard.records.bestMatch.nickname} · {liveBoard.records.bestMatch.score}</span>
              </div>
            )}
            {liveBoard.records.mvpKing && (
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, minWidth: 0, fontSize: 22, padding: '5px 0' }}>
                <span style={{ flexShrink: 0 }}>🎖 MVP-король</span>
                <span style={{ fontWeight: 800, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{liveBoard.records.mvpKing.nickname} ×{liveBoard.records.mvpKing.count}</span>
              </div>
            )}
            {liveBoard.records.mostWins && (
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, minWidth: 0, fontSize: 22, padding: '5px 0' }}>
                <span style={{ flexShrink: 0 }}>🗡 Король побед</span>
                <span style={{ fontWeight: 800, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{liveBoard.records.mostWins.nickname} · {liveBoard.records.mostWins.wins}</span>
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, minWidth: 0, fontSize: 22, padding: '5px 0' }}>
              <span style={{ flexShrink: 0 }}>⚔️ Матчей сыграно</span>
              <span style={{ fontWeight: 800 }}>{liveBoard.records.matchesTotal}</span>
            </div>
            {liveBoard.records.mafiaWinsPct != null && (
              <div style={{ marginTop: 6 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 22, opacity: 0.9, gap: 12 }}>
                  <span>Альмасты побеждают в</span>
                  <b style={{ color: '#f87171' }}>{liveBoard.records.mafiaWinsPct}%</b>
                </div>
                <div style={{ marginTop: 8, height: 8, background: 'rgba(0,0,0,0.4)', borderRadius: 4, overflow: 'hidden' }}>
                  <div style={{
                    width: `${liveBoard.records.mafiaWinsPct}%`, height: '100%',
                    background: '#ef4444',
                  }} />
                </div>
              </div>
            )}
            {liveBoard.today?.matches > 0 && (
              <div style={{ marginTop: 8, fontSize: 22, opacity: 0.8 }}>
                Сегодня: {liveBoard.today.matches} партий · +{liveBoard.today.earned} жьгъе всем аулом
              </div>
            )}
          </SideCard>
        )}

        {liveBoard?.tournament && (
          <SideCard title="Турнир" accent="var(--tv-accent)">
            <div style={{ fontSize: 26, fontWeight: 700 }}>{liveBoard.tournament.name}</div>
            <div style={{ fontSize: 22, opacity: 0.8, marginTop: 6 }}>
              {liveBoard.tournament.status === 'active'
                ? `Раунд ${liveBoard.tournament.currentRound} / ${liveBoard.tournament.roundsPlanned}`
                : 'Ожидает старта'}
              {' · '}{liveBoard.tournament.participantsCount} участн.
            </div>
            {liveBoard.tournament.top?.length > 0 && (
              <div style={{ marginTop: 10 }}>
                {liveBoard.tournament.top.map((p: any, i: number) => (
                  <div key={i} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 22, padding: '4px 0', gap: 12 }}>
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
            <div style={{ fontSize: 26, fontWeight: 700 }}>{collectiveCase.caseName}</div>
            <div style={{ fontSize: 22, opacity: 0.8, marginTop: 6 }}>
              Ключей: {collectiveCase.keysCollected} / {collectiveCase.keysNeeded}
            </div>
            <div style={{ marginTop: 8, height: 8, background: 'rgba(0,0,0,0.4)', borderRadius: 4, overflow: 'hidden' }}>
              <div style={{
                width: `${Math.min(100, (collectiveCase.keysCollected / collectiveCase.keysNeeded) * 100)}%`,
                height: '100%', background: '#ec4899',
              }} />
            </div>
          </SideCard>
        )}

        {liveBoard?.topEarners?.length > 0 && (
          <SideCard title="ТОП ЖЬГЪЕ СЕГОДНЯ" accent="#22d3ee">
            {liveBoard.topEarners.map((e: any, i: number) => (
              <div key={e.userId} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 22, padding: '5px 0' }}>
                <span><span style={{ opacity: 0.5 }}>#{i + 1}</span> {e.nickname}</span>
                <span style={{ color: '#22d3ee', fontWeight: 700 }}>+{e.earned}</span>
              </div>
            ))}
          </SideCard>
        )}

        {liveBoard?.latestAchievements?.length > 0 && (
          <SideCard title="ДОСТИЖЕНИЯ" accent="#8b5cf6">
            {liveBoard.latestAchievements.slice(0, 4).map((a: any, i: number) => (
              <div key={i} style={{ fontSize: 22, padding: '5px 0', display: 'flex', gap: 10, minWidth: 0 }}>
                <b style={{ whiteSpace: 'nowrap' }}>{a.nickname}</b> <span style={{ opacity: 0.8, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>→ {a.name}</span>
              </div>
            ))}
          </SideCard>
        )}

        {playLink && !(room && room.status === 'lobby') && (
          <div className="lg" style={{ marginTop: 'auto', flexShrink: 0, padding: 20, ...CARD_STYLE, textAlign: 'center' }}>
            <div style={{ fontSize: 22, opacity: 0.8, letterSpacing: 3, marginBottom: 12 }}>ВОЙТИ С ТЕЛЕФОНА</div>
            <div style={{ background: '#fff', padding: 10, borderRadius: 12, display: 'inline-block' }}>
              <QRCodeCanvas value={playLink.url} size={200} />
            </div>
            <div style={{ fontSize: 20, color: 'var(--tv-accent)', marginTop: 12, fontWeight: 700, wordBreak: 'break-all' }}>{playLink.label}</div>
            {room && (
              <div style={{ fontSize: 26, opacity: 0.85, marginTop: 6 }}>
                Код: <b style={{ color: '#facc15', letterSpacing: 4 }}>{room.joinCode}</b>
              </div>
            )}
          </div>
        )}
        </div>
      </aside>

      {/* Служебные кнопки ведущего: маленькие, полупрозрачные (0.45 → 1 при наведении),
          в правом нижнем углу — не пересекаются с таймером, кодом комнаты и фразами */}
      <div style={{ position: 'absolute', bottom: 3, right: sideOpen ? 436 : 12, transition: 'right 0.35s ease', zIndex: 10000, display: 'flex', gap: 6 }}>
        <button
          className="tv-ctl"
          onClick={() => { stopSpeaking(); setThemePanelOpen(true); }}
          title="Тема ТВ-экрана"
          style={{
            padding: '3px 10px', fontSize: 16, fontWeight: 500, lineHeight: 1.3,
            background: 'rgba(10,13,26,0.8)', color: 'var(--tv-text)',
            border: '1px solid var(--tv-border)', borderRadius: 10, cursor: 'pointer',
            display: 'inline-flex', alignItems: 'center', gap: 6,
          }}
        >
          <Icon name="flame" size={14} color="var(--tv-accent)" /> Тема
        </button>
        <button
          className="tv-ctl"
          onClick={() => { stopSpeaking(); setVoicePanelOpen(true); }}
          title="Настройки озвучки"
          style={{
            padding: '3px 10px', fontSize: 16, fontWeight: 500, lineHeight: 1.3,
            background: 'rgba(10,13,26,0.8)', color: 'var(--tv-text)',
            border: '1px solid var(--tv-border)', borderRadius: 10, cursor: 'pointer',
          }}
        >
          Голос
        </button>
        <button
          className="tv-ctl"
          onClick={() => { stopSpeaking(); cycleTournamentView(); }}
          title="Турнирный эфир: автоматически · всегда · выключить"
          style={{
            padding: '3px 10px', fontSize: 16, fontWeight: 500, lineHeight: 1.3,
            background: (showBroadcast || tvTournament) ? 'rgba(10,13,26,0.8)' : 'rgba(10,13,26,0.45)',
            color: showBroadcast ? 'var(--tv-accent)' : 'var(--tv-text)',
            border: showBroadcast ? '1px solid color-mix(in srgb, var(--tv-accent) 55%, transparent)' : '1px solid var(--tv-border)',
            borderRadius: 10, cursor: 'pointer', opacity: tvTournament ? 1 : 0.6,
          }}
        >
          🏆 {tournamentView === 'auto' ? 'Турнир · авто' : tournamentView === 'on' ? 'Турнир · всегда' : 'Турнир · выкл'}
        </button>
        <button
          className="tv-ctl"
          onClick={() => { stopSpeaking(); toggleSide(); }}
          title={sideOpen ? 'Скрыть правую панель' : 'Показать правую панель'}
          style={{
            padding: '3px 10px', fontSize: 16, fontWeight: 500, lineHeight: 1.3,
            background: 'rgba(10,13,26,0.8)', color: 'var(--tv-text)',
            border: '1px solid var(--tv-border)', borderRadius: 10, cursor: 'pointer',
          }}
        >
          {sideOpen ? 'Скрыть табло' : 'Табло'}
        </button>
      </div>

      {voicePanelOpen && (
        <VoiceSettingsPanel
          roomVoice={roomVoice}
          sfxMuted={sfxMuted}
          onToggleSfx={toggleSfx}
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
    <div className="lg" style={{
      padding: 20, ...CARD_STYLE,
    }}>
      <div style={{ fontSize: 22, fontWeight: 700, color: accent, marginBottom: 12, letterSpacing: 1.5 }}>{title}</div>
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

  useEffect(() => {
    const t = setInterval(() => setTipIdx(i => (i + 1) % tips.length), 6200);
    return () => clearInterval(t);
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
      height: '100vh', boxSizing: 'border-box', padding: v(48), gap: v(40), position: 'relative', overflow: 'hidden',
    }}>
      {/* Знак «Адыгэ» с надписью: 12 звёзд и три стрелы (флаг Адыгеи) */}
      <div className="tv-anim">
        <BrandLockup size={vpx(260)} title />
      </div>
      <div className="tv-anim" style={{ fontSize: v(36), opacity: 0.85, animationDelay: '0.25s' }}>
        Нет активной комнаты
      </div>

      {/* Idle-слайд: правила игры + QR «открыть правила на телефоне» */}
      {guide && cur && (
        <div key={slide} className="tv-anim" style={{
          maxWidth: v(1180), width: '100%', display: 'flex', gap: v(40), alignItems: 'stretch',
          animation: 'tv-in-rise 0.8s ease-out both',
        }}>
          <div className="lg" style={{ flex: 1, minWidth: 0, padding: `${v(32)} ${v(40)}`, ...CARD_STYLE }}>
            <div style={{ fontSize: 22, letterSpacing: 3, opacity: 0.8, marginBottom: 16 }}>
              КАК ИГРАТЬ · {guide.title.toUpperCase()}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 16 }}>
              <Icon name={iconKey} size={40} color={guide.color || 'var(--tv-accent)'} />
              <div style={{ fontFamily: FONT_DISPLAY, fontSize: v(44), fontWeight: 700, lineHeight: 1.2 }}>{cur.title}</div>
            </div>
            <div style={{ fontSize: v(30), lineHeight: 1.5, opacity: 0.9, display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{cur.text}</div>
            <div style={{ display: 'flex', gap: 8, marginTop: v(28) }}>
              {slides.map((_: any, i: number) => (
                <div key={i} style={{
                  height: 6, flex: 1, borderRadius: 3,
                  background: i === slide % slides.length ? (guide.color || 'var(--tv-accent)') : 'var(--tv-border)',
                }} />
              ))}
            </div>
          </div>
          {guidesUrl && (
            <div className="lg" style={{
              padding: v(24), borderRadius: 20, textAlign: 'center', ...CARD_STYLE,
              display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 16, flexShrink: 0,
            }}>
              <div style={{ background: '#fff', padding: 10, borderRadius: 12, display: 'inline-block' }}>
                <QRCodeCanvas value={guidesUrl} size={176} />
              </div>
              <div style={{ fontSize: 24, opacity: 0.85 }}>Правила на телефоне</div>
            </div>
          )}
        </div>
      )}

      {!guide && (
        <div className="lg" key={tipIdx} style={{
          fontSize: v(30), opacity: 0.9, animation: 'tv-in-rise 0.8s ease-out both',
          padding: `${v(20)} ${v(40)}`, ...CARD_STYLE,
          display: 'flex', alignItems: 'center', gap: 20, maxWidth: v(1200),
        }}>
          <Icon name="flame" size={36} color="#facc15" />
          <span>{tips[tipIdx]}</span>
        </div>
      )}
    </div>
  );
}

// ─── Карточка игрока («игровое поле») ────────────────────────────────────────

function PlayerCard({ p, team }: { p: any; team?: 'red' | 'blue' | null }) {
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
    <div className="lg lg--soft" style={{
      padding: v(20), paddingLeft: v(24),
      // готовность видна сквозь стекло зелёным отсветом снизу
      ['--lg-ambient' as any]: p.ready ? 'rgba(74,222,128,0.26)' : undefined,
      background: p.ready ? 'color-mix(in srgb, var(--tv-card) 88%, #4ade80)' : 'var(--tv-card)',
      borderRadius: 20,
      border: p.ready ? '1.5px solid #4ade80' : '1px solid var(--tv-border)',
      minWidth: 0, minHeight: v(140),
      display: 'flex', alignItems: 'center', gap: v(16),
      boxShadow: '0 6px 18px rgba(0,0,0,0.25)',
      animation: `${entryAnim} 0.85s cubic-bezier(0.2, 1.2, 0.35, 1) both`,
      opacity: p.online ? 1 : 0.55,
      position: 'relative',
      transition: 'opacity 0.4s',
    }}>
      {/* Аватар с тонкой рамкой редкости */}
      <div style={{
        width: v(72), height: v(72), borderRadius: '50%', flexShrink: 0,
        padding: 3,
        background: `conic-gradient(${rarityColor}, transparent 55%, ${rarityColor})`,
      }}>
        {p.avatarUrl ? (
          <img src={resolveAssetUrl(p.avatarUrl) || ''} alt=""
            style={{ width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover', background: '#101426' }} />
        ) : (
          <div style={{
            width: '100%', height: '100%', borderRadius: '50%',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: 'linear-gradient(135deg, rgba(34,211,238,0.18), rgba(139,92,246,0.18))',
          }}><Icon name="person" size={40} color="var(--tv-accent)" /></div>
        )}
      </div>

      <div style={{ flex: 1, minWidth: 0 }}>
        {/* Ник + корона модератора */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div
            style={{
              fontFamily: FONT_DISPLAY, fontSize: v(40), fontWeight: 700, lineHeight: 1.15,
              whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
              ...(animStyle?.animation ? { display: 'inline-block', animation: animStyle.animation } : {}),
            }}
          >
            {p.nickname}
          </div>
          {team && (
            <span title={team === 'red' ? 'Красные' : 'Синие'} style={{ flexShrink: 0, padding: '2px 12px', borderRadius: 999, fontSize: v(22), fontWeight: 700, color: '#fff', background: team === 'red' ? 'rgba(239,68,68,0.85)' : 'rgba(59,130,246,0.85)' }}>
              {team === 'red' ? '🔴' : '🔵'}
            </span>
          )}
          {p.isModerator && <span title="Модератор"><Icon name="crown" size={28} color="#facc15" /></span>}
          {/* «В сети / не в сети» — только цветная точка, без текста */}
          <span title={p.online ? 'в сети' : 'не в сети'} style={{
            width: 14, height: 14, borderRadius: '50%', flexShrink: 0,
            background: p.online ? '#4ade80' : '#64748b',
            boxShadow: p.online ? '0 0 0 3px rgba(74,222,128,0.18)' : 'none',
          }} />
        </div>

        {/* Титул из магазина */}
        {titleText && (
          <div style={{
            fontSize: v(26), marginTop: 6, fontWeight: 700, color: titleColor,
            whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
          }}>
            «{titleText}»
          </div>
        )}

        {/* Звание по рейтингу + винрейт + готовность */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginTop: 10, flexWrap: 'nowrap', minWidth: 0, overflow: 'hidden' }}>
          <span title={[typeof p.rating === 'number' ? `Рейтинг: ${p.rating}` : '', p.winRate != null ? `Побед: ${p.winRate}%` : ''].filter(Boolean).join(' · ') || undefined} style={{
            fontSize: v(22), fontWeight: 700, padding: '2px 12px', borderRadius: 999,
            background: `${rank.color}22`, border: `1px solid ${rank.color}66`, color: rank.color,
            display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap', flexShrink: 0,
          }}>
            <Icon name={(rank.icon as any) || 'path'} size={20} color={rank.color} />
            {rank.name}
          </span>
          {/* Готовность: галочка зелёным, «ожидает» — приглушённо */}
          <span style={{ fontSize: v(22), fontWeight: 700, whiteSpace: 'nowrap', opacity: p.ready ? 1 : 0.7, color: p.ready ? '#4ade80' : 'var(--tv-text)', flexShrink: 0 }}>
            {p.ready ? '✓ готов' : 'ждёт'}
          </span>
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
  // «Танки» с командами: стороны из лобби (выбор игроков + добор поровну) — плитки подсвечены цветом
  const lobbyTeams = useMemo(() => {
    if (room.gameModuleId !== 'tanks') return null;
    const st = room.settings || {};
    if (st.mode !== 'teams' && st.gameMode !== 'squads' && st.gameMode !== 'ctf') return null;
    const players: Array<{ userId: number }> = (room.players || []).map((p: any) => ({ userId: p.userId }));
    const sides = resolveTeams(players, 'teams', parseTeamPrefs(st.teams));
    const out: Record<number, 'red' | 'blue'> = {};
    players.forEach((p, i) => { out[p.userId] = sides[i]; });
    return out;
  }, [room.gameModuleId, room.settings, room.players]);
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

  // Роли — одной строкой с иконками (только ненулевые)
  const roleLine: Array<{ role: string; color: string; label: string; count: number }> = rolesPreview ? ([
    { role: 'mafia', color: '#f87171', label: 'альмаст', count: rolesPreview.mafia },
    { role: 'doctor', color: '#4ade80', label: 'лекарь', count: rolesPreview.doctor },
    { role: 'commissar', color: '#60a5fa', label: 'следопыт', count: rolesPreview.commissar },
    { role: 'mistress', color: '#ec4899', label: 'заговорщик', count: rolesPreview.mistress },
    { role: 'tamada', color: '#facc15', label: 'тхамада', count: rolesPreview.tamada },
  ] as any).filter((r: any) => r.count > 0) : [];
  const civilians = rolesPreview ? rolesPreview.civilians : 0;

  // Длительность — одной строкой
  const durationParts = isAul ? [
    `Ход роли ${s.stageSeconds ?? 20}с`,
    `утро ${s.morningSeconds ?? 15}с`,
    s.speechesEnabled === false ? 'выступления выкл' : `речь ${s.speechSeconds ?? 25}с`,
    `обсуждение ${s.daySeconds ?? 120}с`,
    `голосование ${s.votingSeconds ?? 30}с`,
  ] : [];
  if (timeEst) {
    durationParts.push(`партия на ${room.players.length} горцев ≈ ${Math.max(1, Math.round(timeEst.total / 60))} мин`);
  }

  return (
    <div style={{ padding: `${v(48)} ${v(64)} ${v(48)}`, height: '100vh', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: v(32), overflow: 'hidden' }}>
      {/* Шапка: название игры + счётчики */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: v(32), flexShrink: 0 }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: v(20), minWidth: 0 }}>
            <BrandMark size={vpx(60)} />
            <h1 style={{ fontFamily: FONT_DISPLAY, fontSize: v(64), margin: 0, fontWeight: 700, letterSpacing: 2, lineHeight: 1.15, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>
              {room.gameName}
            </h1>
          </div>
          <div style={{ display: 'flex', gap: 16, marginTop: v(16), flexWrap: 'wrap', fontSize: v(26) }}>
            <Chip label="Горцев" value={String(room.players.length)} />
            {room.gameModuleId === 'tanks' && Number(room.settings?.bots) > 0 && <Chip label="🤖 Ботов" value={String(room.settings.bots)} />}
            <Chip label="В сети" value={String(onlineCount)} />
            <Chip label="Готовы" value={String(readyCount)} accent="#fbbf24" />
          </div>
        </div>
      </div>

      {/* Коллективный кейс — тонкая полоса-прогресс под шапкой */}
      {collectiveCase && collectiveCase.status === 'collecting' && (
        <div style={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: v(24), fontSize: v(24) }}>
          <span style={{ color: '#ec4899', fontWeight: 700, whiteSpace: 'nowrap' }}>Коллективный кейс: {collectiveCase.caseName}</span>
          <div style={{ flex: 1, height: 8, background: 'rgba(255,255,255,0.08)', borderRadius: 4, overflow: 'hidden' }}>
            <div style={{
              width: `${Math.min(100, (collectiveCase.keysCollected / collectiveCase.keysNeeded) * 100)}%`,
              height: '100%', background: '#ec4899', transition: 'width 0.4s ease',
            }} />
          </div>
          <span style={{ opacity: 0.85, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
            Ключей: {collectiveCase.keysCollected} / {collectiveCase.keysNeeded}
          </span>
        </div>
      )}

      <div style={{ flex: 1, minHeight: 0, display: 'flex', gap: v(48) }}>
        {/* Слева — крупные плитки игроков */}
        <div style={{ flex: 1, minWidth: 0, minHeight: 0, overflowY: 'auto' }} className="tv-scroll">
          <div style={{ display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(${v(360)}, 1fr))`, gap: v(16), alignContent: 'flex-start' }}>
            {room.players.map((p: any) => <PlayerCard key={p.userId} p={p} team={lobbyTeams ? lobbyTeams[p.userId] ?? null : null} />)}
            {room.players.length === 0 && (
              <div style={{ opacity: 0.8, fontSize: v(32), padding: v(32), border: '1px dashed var(--tv-border)', borderRadius: 20, gridColumn: '1 / -1' }}>
                Пока никто не подключился. Отсканируйте QR-код справа.
              </div>
            )}
          </div>
        </div>

        {/* Справа — ОДНА карточка «Войти с телефона» */}
        <div style={{ width: v(540), flexShrink: 0, display: 'flex', flexDirection: 'column', gap: v(24), justifyContent: 'flex-start', overflowY: 'auto' }} className="tv-scroll">
          <div className="lg" style={{
            padding: `${v(28)} ${v(32)} ${v(24)}`, ...CARD_STYLE,
            textAlign: 'center', whiteSpace: 'nowrap',
          }}>
            <div style={{ fontSize: v(28), opacity: 0.85, letterSpacing: 3, marginBottom: v(16) }}>
              ВОЙТИ С ТЕЛЕФОНА
            </div>
            <div style={{ background: '#fff', padding: 14, borderRadius: 20, display: 'inline-block' }}>
              <QRCodeCanvas value={links[ipIdx]?.url || links[0]?.url || ''} size={vpx(220)} />
            </div>
            <div style={{ fontSize: v(32), marginTop: v(16), fontWeight: 700, color: 'var(--tv-accent)', fontVariantNumeric: 'tabular-nums', lineHeight: 1.2 }}>
              {links[ipIdx]?.label || links[0]?.label}
            </div>
            {(links[ipIdx]?.loopback ?? true) && (
              <div style={{ fontSize: v(22), marginTop: v(8), color: '#fbbf24', lineHeight: 1.35 }}>
                LAN-адрес не найден: с телефона этот код не сработает. Проверьте Wi-Fi ноутбука.
              </div>
            )}
            <div style={{ fontSize: v(32), opacity: 0.9, marginTop: v(4) }}>
              или введите код
            </div>
            <div style={{ fontSize: v(56), fontWeight: 700, color: '#facc15', letterSpacing: v(10), marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>
              {room.joinCode}
            </div>
            {links.length > 1 && (
              <div style={{ display: 'flex', gap: 12, justifyContent: 'center', marginTop: v(24), flexWrap: 'wrap' }}>
                {links.map((l: PlayLink, i: number) => (
                  <button key={l.url} onClick={() => onChooseIp?.(i)} style={{
                    fontSize: v(24), padding: '8px 18px', borderRadius: 999, cursor: 'pointer',
                    background: i === ipIdx ? 'var(--tv-accent)' : 'transparent',
                    color: i === ipIdx ? '#0b0b12' : 'var(--tv-text)',
                    border: `1px solid ${i === ipIdx ? 'var(--tv-accent)' : 'var(--tv-border)'}`,
                    opacity: i === ipIdx ? 1 : 0.8,
                  }}>{l.label}</button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Низ лобби: роли одной строкой + длительность одной строкой + «как играть» */}
      <div style={{ flexShrink: 0, display: 'flex', flexDirection: 'column', gap: v(12), fontSize: v(24), color: 'var(--tv-text)' }}>
        {isAul && rolesPreview && (
          <div style={{ display: 'flex', alignItems: 'center', gap: v(28), flexWrap: 'wrap' }}>
            <span style={{ color: 'var(--tv-accent)', fontWeight: 700, letterSpacing: 1 }}>РОЛИ</span>
            {roleLine.map((r: any) => (
              <span key={r.role} style={{ display: 'inline-flex', alignItems: 'center', gap: 10, color: r.color }}>
                <RoleIcon role={r.role} size={28} color={r.color} />
                <b style={{ color: 'var(--tv-text)' }}>{r.count}</b> {r.label}
              </span>
            ))}
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10, color: '#cbd5e1' }}>
              <RoleIcon role="civilian" size={28} color="#cbd5e1" />
              <b style={{ color: 'var(--tv-text)' }}>{civilians}</b> горцев
            </span>
          </div>
        )}
        {isAul && (
          <div style={{ opacity: 0.85, display: 'flex', flexWrap: 'wrap', gap: '6px 28px' }}>
            {durationParts.map((t, i) => <span key={i}>{t}</span>)}
          </div>
        )}
        {rulesGuide && (
          <div style={{ display: 'flex', alignItems: 'center', gap: v(24), minWidth: 0 }}>
            {guidesUrl && (
              <span style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                <span style={{ background: '#fff', padding: 5, borderRadius: 12, display: 'inline-block', lineHeight: 0 }}>
                  <QRCodeCanvas value={guidesUrl} size={104} />
                </span>
                <span style={{ opacity: 0.8, fontSize: v(18), lineHeight: 1.15, textAlign: 'center', whiteSpace: 'nowrap' }}>правила<br />на телефоне</span>
              </span>
            )}
            <span style={{ color: rulesGuide.color || 'var(--tv-accent)', fontWeight: 700, letterSpacing: 1, whiteSpace: 'nowrap' }}>КАК ИГРАТЬ</span>
            <span style={{ opacity: 0.9, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', flex: 1, minWidth: 0 }}>{rulesGuide.goal}</span>
          </div>
        )}
      </div>
    </div>
  );
}

function Chip({ label, value, accent }: { label: string; value: string; accent?: string }) {
  return (
    <span style={{
      fontSize: 26, fontWeight: 500, padding: '4px 8px 4px 0', borderRadius: 999,
      color: 'var(--tv-text)', opacity: 0.9,
    }}>
      {label}: <b style={{ color: accent || 'var(--tv-accent)' }}>{value}</b>
    </span>
  );
}

// ─── Экран игры (не «аул») ───────────────────────────────────────────────────

function GameScreen({ room, game }: any) {
  const turnPlayer = game.players?.find((p: any) => p.userId === game.turnUserId);
  return (
    <div style={{ padding: `${v(48)} ${v(64)}`, height: '100vh', boxSizing: 'border-box', overflow: 'hidden', display: 'flex', flexDirection: 'column', gap: v(40) }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: v(32) }}>
        <h1 style={{
          fontFamily: FONT_DISPLAY, fontSize: v(64), margin: 0, fontWeight: 700, lineHeight: 1.15,
          whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0,
        }}>{room.gameName}</h1>
        <div style={{ fontSize: v(32), opacity: 0.9, whiteSpace: 'nowrap' }}>
          Раунд {game.round} {turnPlayer && <>· Ходит: <b style={{ color: '#facc15' }}>{turnPlayer.nickname}</b></>}
        </div>
      </div>
      <div className="tv-scroll" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(v(260) as any, 1fr))', gap: v(20), alignContent: 'flex-start', overflowY: 'auto', flex: 1, minHeight: 0 }}>
        {game.players?.map((p: any) => {
          const rp = room.players.find((x: any) => x.userId === p.userId);
          const rank = rankOf(rp?.rating);
          return (
            <div className="lg lg--soft" key={p.userId} style={{
              padding: v(24), ...CARD_STYLE,
              border: p.userId === game.turnUserId ? '1.5px solid #facc15' : '1px solid var(--tv-border)',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
                {rp?.avatarUrl ? (
                  <img src={resolveAssetUrl(rp.avatarUrl) || ''} alt=""
                    style={{ width: 56, height: 56, borderRadius: '50%', objectFit: 'cover', border: `2px solid ${rp.avatarRarityColor || 'var(--tv-accent)'}` }} />
                ) : (
                  <span style={{ display: 'inline-flex' }}><Icon name="person" size={40} color="var(--tv-accent)" /></span>
                )}
                <span style={{ fontFamily: FONT_DISPLAY, fontSize: v(40), fontWeight: 700 }}>{p.nickname}</span>
                {(rp?.titleText || rp?.titleName) && (
                  <span style={{
                    fontSize: 22, padding: '2px 12px', borderRadius: 999,
                    background: 'rgba(255,255,255,0.06)', color: rp.titleColor || '#facc15',
                  }}>{rp.titleText || rp.titleName}</span>
                )}
                <span style={{
                  fontSize: 22, padding: '2px 12px', borderRadius: 999,
                  background: `${rank.color}22`, border: `1px solid ${rank.color}55`, color: rank.color,
                  display: 'inline-flex', alignItems: 'center', gap: 6,
                }}>
                  <Icon name={(rank.icon as any) || 'path'} size={18} color={rank.color} /> {rank.name}
                </span>
              </div>
              <div style={{ fontSize: v(56), fontWeight: 700, color: '#facc15', marginTop: v(16), fontVariantNumeric: 'tabular-nums' }}>{p.score}</div>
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
          width: 900, maxHeight: '90vh', overflow: 'auto',
          background: 'linear-gradient(160deg, #12172e, #0a0e1f)',
          border: '1px solid #22d3ee55', borderRadius: 20, padding: 40,
          boxShadow: '0 20px 80px rgba(0,0,0,0.7)', fontFamily: FONT_BODY,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
          <div style={{ fontFamily: FONT_DISPLAY, fontSize: 44, fontWeight: 700, color: '#22d3ee' }}>🎨 Тема ТВ-экрана</div>
          <button onClick={onClose} style={{
            padding: '10px 24px', fontSize: 24, fontWeight: 500,
            background: '#1c2030', color: '#e8ecf5',
            border: '1px solid #2a3042', borderRadius: 12, cursor: 'pointer',
          }}>Закрыть</button>
        </div>

        <div style={{ fontSize: 24, opacity: 0.85, marginBottom: 24, lineHeight: 1.5 }}>
          В режиме «Авто» ТВ сам берёт тему, отдельную для текущей игры (например,
          «Ночь у костра» для Тайны горного аула), а если её нет — общую тему.
          Выбор сохраняется на этом ТВ.
        </div>

        <button
          onClick={() => onChoose('auto')}
          style={{
            width: '100%', textAlign: 'left', padding: 24, marginBottom: 20,
            background: current === 'auto' ? 'rgba(34,211,238,0.14)' : '#0d1124',
            border: current === 'auto' ? '1.5px solid #22d3ee' : '1px solid #2a3042',
            borderRadius: 16, cursor: 'pointer', color: '#e8ecf5',
          }}
        >
          <div style={{ fontSize: 30, fontWeight: 700, color: current === 'auto' ? '#22d3ee' : '#e8ecf5' }}>
            🔄 Авто — подбирать под игру
          </div>
          <div style={{ fontSize: 22, opacity: 0.75, marginTop: 6 }}>
            Тема меняется автоматически при смене игры
          </div>
        </button>

        {gameThemes.length > 0 && (
          <>
            <div style={{ fontSize: 24, fontWeight: 700, color: '#a855f7', margin: '8px 0', letterSpacing: 2 }}>
              ТЕМЫ ИГР
            </div>
            {gameThemes.map(t => (
              <ThemeRow key={t.id} t={t} selected={current === t.id} onChoose={onChoose} />
            ))}
          </>
        )}

        <div style={{ fontSize: 24, fontWeight: 700, color: '#22d3ee', margin: '20px 0 12px', letterSpacing: 2 }}>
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
        padding: 20, marginBottom: 14, fontFamily: FONT_BODY,
        background: selected ? 'rgba(34,211,238,0.12)' : '#0d1124',
        border: selected ? '1.5px solid #22d3ee' : '1px solid #2a3042',
        borderRadius: 16, cursor: 'pointer', color: '#e8ecf5',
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
          borderRadius: 3, background: t.vars.accent,
        }} />
        <div style={{
          position: 'absolute', bottom: 8, left: 8, right: 8, height: 14,
          borderRadius: 5, background: t.vars.cardBg, border: `1px solid ${t.vars.accent}44`,
        }} />
      </div>
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: 30, fontWeight: 700 }}>
          {t.name}
          {t.appliesTo !== 'global' && (
            <span style={{
              marginLeft: 12, fontSize: 20, padding: '3px 12px', borderRadius: 999, verticalAlign: 'middle',
              background: 'rgba(168,85,247,0.18)', border: '1px solid rgba(168,85,247,0.5)',
              color: '#d8b4fe', fontWeight: 700,
            }}>
              для игры
            </span>
          )}
        </div>
        <div style={{ fontSize: 22, opacity: 0.75, marginTop: 4 }}>{t.description}</div>
      </div>
      {selected && <div style={{ color: '#22d3ee', fontSize: 28 }}>✔</div>}
    </button>
  );
}

/* ==================== Панель настроек озвучки (ТВ) ==================== */

function VoiceSettingsPanel({ roomVoice, sfxMuted, onToggleSfx, onClose }: { roomVoice: any; sfxMuted: boolean; onToggleSfx: () => void; onClose: () => void }) {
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
          width: 860, maxHeight: '90vh', overflow: 'auto',
          background: 'linear-gradient(160deg, #12172e, #0a0e1f)',
          border: '1px solid #22d3ee55', borderRadius: 20, padding: 40,
          boxShadow: '0 20px 80px rgba(0,0,0,0.7)', fontFamily: FONT_BODY,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
          <div style={{ fontFamily: FONT_DISPLAY, fontSize: 44, fontWeight: 700, color: '#22d3ee' }}>🔊 Настройки озвучки</div>
          <button onClick={onClose} style={{
            padding: '10px 24px', fontSize: 24, fontWeight: 500,
            background: '#1c2030', color: '#e8ecf5',
            border: '1px solid #2a3042', borderRadius: 12, cursor: 'pointer',
          }}>Закрыть</button>
        </div>

        {!isSpeechSupported() && (
          <div style={{ padding: 16, borderRadius: 12, background: 'rgba(248,113,113,0.15)', border: '1px solid #f87171', fontSize: 24, marginBottom: 20 }}>
            В этом браузере синтез речи не поддерживается. Откройте ТВ в Chrome/Edge/Safari.
          </div>
        )}
        {isSpeechSupported() && voices.length > 0 && ruCount === 0 && (
          <div style={{ padding: 16, borderRadius: 12, background: 'rgba(250,204,21,0.12)', border: '1px solid rgba(250,204,21,0.5)', fontSize: 22, marginBottom: 20, color: '#facc15', lineHeight: 1.4 }}>
            Русские голоса не найдены в системе. Установите русский голосовой пакет (Windows: Параметры → Время и язык → Речь) — иначе озвучка будет на другом языке.
          </div>
        )}

        {/* Вкл/выкл */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
          <button
            onClick={() => upd({ muted: !cfg.muted })}
            style={{
              padding: '12px 28px', fontSize: 26, fontWeight: 700, borderRadius: 12,
              border: 'none', cursor: 'pointer',
              background: cfg.muted ? '#7f1d1d' : '#14532d',
              color: '#fff',
            }}
          >
            {cfg.muted ? '🔇 Озвучка выключена — включить' : '🔊 Озвучка включена — выключить'}
          </button>
          <span style={{ fontSize: 22, opacity: 0.75 }}>Горячий переключатель ведущего</span>
        </div>

        {/* Звуки заставки (вход на ТВ и старт матча) — отдельно от озвучки */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
          <button
            onClick={onToggleSfx}
            style={{
              padding: '12px 28px', fontSize: 26, fontWeight: 700, borderRadius: 12,
              border: 'none', cursor: 'pointer',
              background: sfxMuted ? '#7f1d1d' : '#14532d',
              color: '#fff',
            }}
          >
            {sfxMuted ? '🔇 Звуки заставки выключены — включить' : '🔔 Звуки заставки включены — выключить'}
          </button>
          <span style={{ fontSize: 22, opacity: 0.75 }}>Стрелы, звёзды и надпись при входе и старте матча</span>
        </div>

        {/* Выбор голоса */}
        <div style={{ marginBottom: 16 }}>
          <div style={{ fontSize: 26, fontWeight: 700, color: '#8ab4ff', marginBottom: 10 }}>Голос ведущего</div>
          <select
            value={cfg.voiceName}
            onChange={e => upd({ voiceName: e.target.value })}
            style={{ width: '100%', padding: 14, fontSize: 24, background: '#0a0e1f', color: '#e8ecf5', border: '1px solid #242b52', borderRadius: 12, fontFamily: FONT_BODY }}
          >
            <option value="">Авто (лучший русский голос системы)</option>
            {voices.map(v => (
              <option key={v.name} value={v.name}>
                {v.name} — {v.lang}{/^ru(-|_)?/i.test(v.lang) ? ' 🇷🇺' : ''}
              </option>
            ))}
          </select>
          <div style={{ fontSize: 22, opacity: 0.75, marginTop: 8 }}>
            Найдено голосов: {voices.length}, русских: {ruCount}
          </div>
          <div style={{
            marginTop: 12, padding: '12px 16px', fontSize: 22, fontWeight: 700,
            background: 'rgba(74, 222, 128, 0.12)', border: '1px solid rgba(74, 222, 128, 0.45)',
            borderRadius: 12, color: '#4ade80',
          }}>
            Сейчас говорит: {getActiveVoiceName() || 'голос ещё не закреплён'}
            <span style={{ opacity: 0.75, fontWeight: 400, marginLeft: 8 }}>
              (диктор больше не переключает голоса посреди рассказа)
            </span>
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
            onClick={() => preview('Горцы! Ночь опускается на аул. Альмасты, сделайте свой выбор — осталось десять секунд.')}
            style={{
              padding: '14px 28px', fontSize: 26, fontWeight: 700, borderRadius: 12,
              background: '#0e7490', color: '#fff',
              border: 'none', cursor: 'pointer',
            }}
          >
            ▶ Проверить голос
          </button>
          {hasOverride && (
            <button
              onClick={() => { resetLocalVoiceConfig(); setCfg(getEffectiveVoiceConfig()); setHasOverride(false); setTested(false); }}
              style={{
                padding: '14px 28px', fontSize: 26, fontWeight: 500, borderRadius: 12,
                background: '#2a2a2a', color: '#e8ecf5', border: '1px solid #666', cursor: 'pointer',
              }}
            >
              ↺ Сбросить настройки ТВ (вернуть из комнаты)
            </button>
          )}
        </div>

        {tested && (
          <div style={{ fontSize: 22, opacity: 0.75, marginTop: 12, lineHeight: 1.4 }}>
            Если тишина: проверьте громкость ТВ/монитора, включена ли озвучка выше, и что браузер
            разрешает автоплей звука (нажмите что-нибудь на странице, если требуется).
          </div>
        )}

        <div style={{ fontSize: 22, opacity: 0.7, marginTop: 20, lineHeight: 1.5 }}>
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
    <div style={{ marginBottom: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 26, marginBottom: 10 }}>
        <span style={{ fontWeight: 700, color: '#8ab4ff' }}>{label}</span>
        <span style={{ opacity: 0.85, fontVariantNumeric: 'tabular-nums' }}>{format(value)}</span>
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
      position: 'relative', width: 720, maxWidth: '80vw', fontFamily: FONT_BODY,
      // eslint-disable-next-line
      ['--ach-color' as any]: `${color}bb`,
      background: 'linear-gradient(160deg, rgba(12,16,34,0.97), rgba(20,14,40,0.97))',
      borderRadius: 24,
      border: `1.5px solid ${color}`,
      padding: '40px 56px 36px',
      textAlign: 'center',
      color: '#f2f4fb',
      animation: 'tv-ach-in 0.8s cubic-bezier(0.2, 1.35, 0.4, 1) both, tv-ach-glow 2.2s ease-in-out 0.8s infinite, tv-ach-out 0.6s ease-in 7s both',
    }}>
      {/* вращающиеся лучи за карточкой */}
      <div style={{ position: 'absolute', top: '50%', left: '50%', width: 900, height: 900, pointerEvents: 'none', zIndex: -1, opacity: 0.22 }}>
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

      <div style={{ fontSize: 24, letterSpacing: 4, opacity: 0.85, fontWeight: 700 }}>
        НОВОЕ ДОСТИЖЕНИЕ
      </div>

      <div style={{
        margin: '20px auto 12px', width: 128, height: 128, borderRadius: '50%',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: `radial-gradient(circle, ${color}33, transparent 72%)`,
        border: `1.5px solid ${color}`,
      }}>
        <Icon name={(a.icon as any) || 'medal'} size={72} color={color} strokeWidth={1.5} />
      </div>

      <div style={{
        fontFamily: FONT_DISPLAY, fontSize: 52, fontWeight: 700, letterSpacing: 1, margin: '8px 0 4px', color: '#f2f4fb', lineHeight: 1.2,
      }}>
        {a.name}
      </div>

      <div style={{ fontSize: 28, fontWeight: 700, color, letterSpacing: 1 }}>
        «{a.rarityName}»
      </div>

      <div style={{ fontSize: 32, marginTop: 16, opacity: 0.95 }}>
        Горец <b style={{ color, fontWeight: 700 }}>{a.nickname}</b>
      </div>

      {a.currency > 0 && (
        <div style={{
          marginTop: 16, display: 'inline-flex', alignItems: 'center', gap: 10,
          padding: '8px 20px', borderRadius: 999, fontSize: 26, fontWeight: 700,
          background: 'rgba(34,211,238,0.14)', border: '1px solid rgba(34,211,238,0.5)', color: '#22d3ee',
        }}>
          <Icon name="flame" size={22} color="#22d3ee" />
          +{a.currency} жьгъе
        </div>
      )}
    </div>
  );
}
