import { useEffect, useRef, useState, useCallback, useMemo, type CSSProperties } from 'react';
import { io, type Socket } from 'socket.io-client';
import { api, getDeviceId, WS_URL, SERVER_URL, resolveAssetUrl } from './api';
import { InventoryScreen } from './screens/InventoryScreen';
import { BrandIntro } from './components/BrandIntro';
import { BrandLockup } from './components/Brand';
import { ToastHost, confirmDialog } from './components/Toast';
import { ShopScreen } from './screens/ShopScreen';
import { TournamentScreen } from './screens/TournamentScreen';
import { ChronicleScreen } from './screens/ChronicleScreen';
import { PlayerProfileScreen } from './screens/PlayerProfileScreen';
import { CollectiveCaseBar } from './components/CollectiveCaseBar';
import { CollectiveCeremonyModal } from './components/CollectiveCeremonyModal';
import { AreaChart, MiniBarChart, Sparkline } from './components/charts';
import { MountainAulPhone } from './MountainAul';
import { ChessPhone, ChessLobbyCard, chessSoundForEvent } from './Chess';
import { CheckersPhone, CheckersLobbyCard, CheckersDisc } from './Checkers';
import { TanksPhone, TanksLobbyCard, TanksGarageScreen } from './Tanks';
import { tanksFeed } from './tanksFeed';
import { GuidesScreen } from './screens/GuidesScreen';
import { MatchAwardsModal } from './components/MatchAwards';
import { Icon } from './icons';
import { roleLabel, fmtPoints } from './screens/ui';
import { resolveGlass, GLASS_DEFAULTS, type LiquidGlassConfig } from '../../../shared/src/liquid-glass/config';
import { applyLiquidGlass } from '../../../shared/src/liquid-glass/runtime';

type Screen = 'auth' | 'change-pin' | 'main' | 'lobby' | 'game' | 'finished' | 'chronicle' | 'player' | 'guides' | 'tanks';
type Tab = 'home' | 'inventory' | 'shop' | 'achievements' | 'profile' | 'tournaments' | 'guides';

interface Toast { id: number; text: string; kind: 'info' | 'reward' | 'achievement' | 'error' | 'emote'; }

// Базовые реакции — бесплатны у всех (совпадает с FREE_EMOTES на сервере)
const DEFAULT_EMOTES = ['😀', '😂', '😢', '🔥', '👍', '❤️', '😱', '👏'];
// Имена игр для списка турниров: /api/tournaments отдаёт только id модуля
const GAME_NAMES: Record<string, string> = { chess: 'Шахматы', checkers: 'Шашки', mountain_aul: 'Тайна горного аула', tanks: 'Танки' };
/** Партия один на один (шахматы, шашки): экран партии, цвета, контроль времени, ничья/сдача */
const isDuelModule = (gameModuleId: string | null | undefined): boolean => gameModuleId === 'chess' || gameModuleId === 'checkers';
const gameNameOf = (id: string, fallback?: string) => fallback || GAME_NAMES[id] || id;

function buildTheme(ed: Record<string, any>, gameId?: string, globalGlass?: unknown) {
  const pick = (gameId && ed['theme:' + gameId]) || ed.theme;
  const raw = pick?.previewConfig || {};
  // Жидкое стекло: общий профиль с сервера → поверх него настройки самой темы (previewConfig.glass).
  // Решает только glass.enabled; старый флаг effects.glassmorphism (раньше «зарезервирован»
  // и по умолчанию false у всех сохранённых тем) стекло не выключает.
  const glassBase = resolveGlass(globalGlass, GLASS_DEFAULTS);
  const glass: LiquidGlassConfig = resolveGlass(raw.glass ?? {}, glassBase);
  return {
    glass,
    bg: raw.bg || '#070912',
    bgImage: raw.bgImage || null,
    bgOverlay: raw.bgOverlay || 'rgba(0,0,0,0.35)',
    accent: raw.accent || '#22d3ee',
    gradient: raw.gradient || '#8b5cf6',
    textColor: raw.textColor || '#e8ecf5',
    cardBg: raw.cardBg || '#12172e',
    cardBorder: raw.cardBorder || '#1f2544',
    navBg: raw.navBg || 'rgba(10,14,28,0.95)',
    radius: typeof raw.radius === 'number' ? raw.radius : 14,
    font: raw.font || undefined,
    effects: raw.effects || {},
    appliesTo: raw.appliesTo || 'global',
    // Раскраска шахматной доски (тема «для шахмат» или общая); фигуры с контуром читаются на любом цвете
    board: {
      light: raw.board?.light || '#f0d9b5',
      dark: raw.board?.dark || '#b58863',
    },
  };
}

function previewAulRoles(n: number, s: any = {}) {
  const mafiaCfg = Math.max(1, parseInt(s.mafiaCount ?? '1', 10) || 1);
  const docCfg = parseInt(s.doctorCount ?? '1', 10) || 0;
  const comCfg = parseInt(s.commissarCount ?? '1', 10) || 0;
  const misCfg = parseInt(s.mistressCount ?? '1', 10) || 0;
  let mafia = Math.max(1, Math.min(mafiaCfg, Math.floor((n - 1) / 2)));
  let doctor = n >= 5 ? docCfg : 0;
  let commissar = n >= 5 ? comCfg : 0;
  let mistress = n >= 6 ? misCfg : 0;
  while (mafia + doctor + commissar + mistress >= n && (doctor + commissar + mistress) > 0) {
    if (mistress > 0) mistress--;
    else if (commissar > 0) commissar--;
    else if (doctor > 0) doctor--;
    else break;
  }
  const civilians = Math.max(0, n - mafia - doctor - commissar - mistress);
  return { mafia, doctor, commissar, mistress, civilians };
}

// Заставка при каждом открытии страницы игры: знак собирается, затем растворяется,
// открывая приложение. На телефоне это запуск приложения, по QR — вход в игру.
// Нажатие пропускает заставку; #nointro открывает страницу без неё (для проверок).
export default function App() {
  const [intro, setIntro] = useState<'play' | 'done'>(() =>
    typeof window !== 'undefined' && window.location.hash === '#nointro' ? 'done' : 'play');
  return (
    <>
      <AppInner />
      {intro === 'play' && <BrandIntro variant="compact" mode="overlay" onDone={() => window.setTimeout(() => setIntro('done'), 950)} />}
    </>
  );
}

function AppInner() {
  const [user, setUser] = useState<any>(null);
  // Сразу после входа или регистрации экран меняется: на мгновение закрываем его от нажатий,
  // чтобы «хвост» быстрых касаний кнопки не попал в элементы главного экрана
  const [tapShield, setTapShield] = useState(false);
  useEffect(() => {
    if (!tapShield) return;
    const t = window.setTimeout(() => setTapShield(false), 700);
    return () => window.clearTimeout(t);
  }, [tapShield]);
  const userRef = useRef<any>(null);
  userRef.current = user;
  const [balance, setBalance] = useState(0);
  const [screen, setScreen] = useState<Screen>('auth');
  // Глубокая ссылка с ТВ (?open=guides): сразу открываем справочник правил
  const [tab, setTab] = useState<Tab>(() =>
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('open') === 'guides'
      ? 'guides' : 'home');
  const [room, setRoom] = useState<any>(null);
  const [gamePrivate, setGamePrivate] = useState<any>(null);
  // Публичное состояние игры (game:public): для шахмат — доска, часы, история
  const [gamePublic, setGamePublic] = useState<any>(null);
  // Последнее событие игры (game:event); _seq растёт с каждым событием, чтобы
  // компонент отреагировал даже на два подряд одинаковых события (звук, «Шах!»)
  const [lastGameEvent, setLastGameEvent] = useState<any>(null);
  const eventSeqRef = useRef(0);
  const roomRef = useRef<any>(null);
  roomRef.current = room;
  const [results, setResults] = useState<any>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [achUnlock, setAchUnlock] = useState<any>(null);
  const [connLost, setConnLost] = useState(false);
  const [playerProfileId, setPlayerProfileId] = useState<number | null>(null);
  const [awards, setAwards] = useState<{ awards: any[]; mvp: any } | null>(null);
  const [mvpResult, setMvpResult] = useState<any>(null);
  // Разбивка заработка за матч: «за что именно выданы жьгъэ»
  const [rewardsBreakdown, setRewardsBreakdown] = useState<any[]>([]);
  // Торжественное открытие коллективного кейса
  const [collectiveCeremony, setCollectiveCeremony] = useState<any>(null);
  const prevScreenRef = useRef<Screen>('main');
  const socketRef = useRef<Socket | null>(null);
  // Турниры: живой список (событие tournament:update) и счётчик новых, о которых игрок ещё не посмотрел.
  // null — список ещё не загружен; тогда событие не «анонсирует» турнир как новый.
  const [tournaments, setTournaments] = useState<any[] | null>(null);
  const tournamentsRef = useRef<any[] | null>(null);
  tournamentsRef.current = tournaments;
  // новый турнир считается «непросмотренным», только если список турниров сейчас не открыт
  const tabRef = useRef<Tab>('home');
  tabRef.current = tab;
  const [tournamentsUnread, setTournamentsUnread] = useState(0);
  const [tournamentsTick, setTournamentsTick] = useState(0);
  const upsertTournament = useCallback((t: any) => {
    if (!t?.id) return;
    const item = {
      id: t.id, name: t.name, status: t.status, gameModuleId: t.gameModuleId, gameName: t.gameName,
      format: t.format, formatLabel: t.formatLabel, roundsPlanned: t.roundsPlanned, currentRound: t.currentRound,
      participantsCount: Array.isArray(t.participants) ? t.participants.length : (t.participantsCount ?? 0),
      createdAt: t.createdAt, startedAt: t.startedAt,
    };
    setTournaments(prev => {
      if (prev === null) return null;
      const idx = prev.findIndex(x => x.id === item.id);
      if (idx >= 0) { const next = [...prev]; next[idx] = { ...prev[idx], ...item }; return next; }
      return [item, ...prev];
    });
    setTournamentsTick(k => k + 1);
  }, []);

  const ed = user?.equippedDetails || {};
  // Общий профиль жидкого стекла (настраивается в админке); тема игрока может его перекрыть
  const [globalGlass, setGlobalGlass] = useState<unknown>(undefined);
  useEffect(() => {
    let alive = true;
    api('/api/settings/appearance').then(d => { if (alive) setGlobalGlass(d?.glass?.play ?? null); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  const theme = useMemo(() => buildTheme(ed, room?.gameModuleId, globalGlass), [user, room, globalGlass]);
  // Стекло: переменные на <html>, SVG-фильтр, живая анимация. Выключено — поверхности темы как раньше.
  useEffect(() => {
    applyLiquidGlass({
      cfg: theme.glass,
      theme: { cardBg: theme.cardBg, textColor: theme.textColor, accent: theme.accent },
    });
  }, [theme]);
  const avatar = ed.avatar;
  const emojis: string[] = useMemo(() => {
    const es = ed.emote_set?.previewConfig;
    if (es?.emojis && Array.isArray(es.emojis) && es.emojis.length) return es.emojis.slice(0, 8);
    if (es?.emoji) return [es.emoji, ...DEFAULT_EMOTES.slice(1, 5)];
    return DEFAULT_EMOTES;
  }, [user]);

  // Кнопка «Назад» Android-приложения: страница сама решает, есть ли куда возвращаться.
  // Приложение вызывает window.adygeBack() и получает true, если возврат выполнен внутри игры
  // (магазин → профиль → главный), или false — тогда оно сворачивается, не выкидывая
  // на экран настройки сервера.
  const navRef = useRef({ screen, tab });
  navRef.current = { screen, tab };
  useEffect(() => {
    (window as any).adygeBack = (): boolean => {
      const { screen: s, tab: t } = navRef.current;
      if (s === 'chronicle' || s === 'player' || s === 'guides') {
        setScreen(prevScreenRef.current && prevScreenRef.current !== s ? prevScreenRef.current : 'main');
        return true;
      }
      if (s === 'main' && t !== 'home') { setTab('home'); return true; }
      return false;
    };
    return () => { delete (window as any).adygeBack; };
  }, []);

  // Джойстик «Танков»: быстрый вход в сокет без подтверждения (состояние придёт тиком)
  const sendInput = useCallback((input: unknown) => { socketRef.current?.emit('game:input', { input }); }, []);
  const addToast = useCallback((text: string, kind: Toast['kind'] = 'info') => {
    const id = Date.now() + Math.random();
    setToasts(t => [...t, { id, text, kind }]);
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 4000);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const me = await api('/api/me');
        setUser(me.user);
        setBalance(me.user.balance || 0);
        if (me.user.mustChangePin) { setScreen('change-pin'); return; }
        await connectWS();
        setTapShield(true);
        setScreen('main');
      } catch {
        // Куки могли не сохраниться в приложении — входим по токену запомненного устройства
        const saved = localStorage.getItem('adyge_remember');
        if (saved) {
          try {
            await api('/api/auth/remember', { method: 'POST', body: JSON.stringify({ token: saved, deviceId: getDeviceId() }) });
            const me = await api('/api/me');
            setUser(me.user);
            setBalance(me.user.balance || 0);
            if (me.user.mustChangePin) { setScreen('change-pin'); return; }
            await connectWS();
            setTapShield(true);
            setScreen('main');
            return;
          } catch {
            localStorage.removeItem('adyge_remember');
          }
        }
        setScreen('auth');
      }
    })();
    return () => { socketRef.current?.disconnect(); };
  }, []);

  // Список турниров грузится один раз после любого входа (вход, регистрация, смена ПИНа, автозход)
  useEffect(() => {
    if (!user || tournaments !== null) return;
    api('/api/tournaments').then(d => setTournaments(d.tournaments || [])).catch(() => setTournaments([]));
  }, [user, tournaments]);

  async function connectWS() {
    if (socketRef.current) return;
    const s = io(WS_URL, { withCredentials: true, transports: ['websocket', 'polling'] });
    socketRef.current = s;

    s.on('room:state', (st: any) => {
      setRoom(st);
      // Реванш: комната вернулась в лобби — события и доска прошлой партии больше не нужны
      if (st?.status === 'lobby') { setGamePublic(null); setLastGameEvent(null); }
      if (st?.status === 'playing') setScreen('game');
      else if (st?.status === 'lobby') setScreen('lobby');
      else if (st?.status === 'finished') setScreen('finished');
    });
    // Индикатор связи: помогает понять, что телефон отвалился от Wi-Fi/сервера
    s.on('connect', () => setConnLost(false));
    s.on('disconnect', (reason: string) => {
      if (reason !== 'io client disconnect') setConnLost(true);
    });
    s.on('connect_error', () => setConnLost(true));
    // «Танки»: 20 снимков в секунду — в ленту экрана танков, без перерисовки всего приложения
    s.on('game:private', (gp: any) => { if (gp?.game === 'tanks') { tanksFeed.pushPriv(gp); return; } setGamePrivate(gp); });
    s.on('game:public', (gp: any) => { if (gp?.game === 'tanks') { tanksFeed.pushPub(gp); return; } setGamePublic(gp); });
    s.on('game:finished', ({ results }: any) => { setResults(results); setScreen('finished'); });
    s.on('room:closed', () => { setRoom(null); setGamePrivate(null); setGamePublic(null); setLastGameEvent(null); setResults(null); setScreen('main'); setTab('home'); });
    s.on('session:end-all', () => { socketRef.current?.disconnect(); socketRef.current = null; setUser(null); setScreen('auth'); });
    s.on('player:kicked', () => { addToast('Вас кикнули из комнаты', 'error'); setRoom(null); setGamePrivate(null); setGamePublic(null); setLastGameEvent(null); setScreen('main'); setTab('home'); });
    s.on('balance:update', ({ balance }: any) => setBalance(balance));
    s.on('equipped:changed', () => {
      api('/api/me').then(me => { setUser(me.user); setBalance(me.user.balance || 0); }).catch(() => {});
    });
    s.on('notification', (n: any) => {
      if (n.type === 'nickname_approved' || n.type === 'nickname_rejected') {
        // Ведущий рассмотрел заявку на ник — обновляем профиль и статус заявки
        addToast(n.text, n.type === 'nickname_approved' ? 'reward' : 'info');
        refreshMe();
        (window as any).dispatchEvent(new CustomEvent('adyge:nickname-reviewed'));
        return;
      }
      if (n.type === 'reward' || n.type === 'admin_currency') addToast(n.text, 'reward');
      else if (n.type === 'achievement') addToast(n.text, 'achievement');
      else if (n.type === 'blocked') addToast(n.text || 'Аккаунт заблокирован', 'error');
      else addToast(n.text || 'Уведомление', 'info');
    });
    s.on('emote:show', (e: any) => addToast(`${e.nickname}: ${e.emoteId}`, 'emote'));
    s.on('achievement:unlocked', (a: any) => {
      if (userRef.current && a.userId === userRef.current.id) setAchUnlock(a);
    });
    s.on('game:event', (ev: any) => {
      if (roomRef.current?.gameModuleId === 'tanks' && typeof ev?.type === 'string') { tanksFeed.event(ev); return; }
      // Шахматы и шашки: событие уходит в экран партии (звуки, «Шах!», «Дамка!», ошибки). Звук
      // играем и здесь, сразу: вслед за последним событием приходит game:finished и экран партии
      // закрывается, не успев отреагировать; chessSoundForEvent не даёт одному событию прозвучать дважды.
      if (isDuelModule(roomRef.current?.gameModuleId) && ev && typeof ev === 'object') {
        const stored = { ...ev, _seq: ++eventSeqRef.current };
        setLastGameEvent(stored);
        chessSoundForEvent(stored);
        return;
      }
      if (ev.type === 'paused') addToast('Матч на паузе', 'info');
      else if (ev.type === 'resumed') addToast('Матч продолжен', 'info');
      else if (ev.type === 'timer_extended') addToast(`Таймер +${ev.data?.seconds} сек`, 'info');
    });

    // ==================== Награды партии (MVP по алгоритмам + номинации) ====================
    s.on('match:awards', (d: any) => {
      setMvpResult(null);
      setAwards({ awards: d.awards || [], mvp: d.mvp || null });
    });
    s.on('match:mvp-result', (d: any) => {
      setAwards(null);
      setMvpResult(d);
      if (d.mvp && userRef.current?.id === d.mvp.userId) {
        addToast(`Ты — MVP партии! +${d.mvp.prize} жьгъэ`, 'reward');
      }
    });

    // ==================== Ставки наблюдателей ====================
    s.on('bet:placed', (b: any) => {
      if (b.userId === userRef.current?.id) {
        addToast(`Ставка принята: ${b.stake} жьгъе на ${b.prediction === 'mafia' ? 'альмастов' : 'аул'}`, 'info');
      }
    });
    s.on('bet:settled', (d: any) => {
      const mine = (d.bets || []).find((b: any) => b.userId === userRef.current?.id);
      if (mine) {
        addToast(
          mine.won ? `Прогноз верный! +${mine.prize} жьгъе` : 'Ставка не сыграла',
          mine.won ? 'reward' : 'info',
        );
      }
    });

    // ==================== Прогнозы ролей ====================
    s.on('prediction:made', (p: any) => {
      if (p.userId === userRef.current?.id) {
        addToast(`Прогноз принят: ${p.targetNickname} — ${p.roleName} (×${p.multiplier})`, 'info');
      } else {
        addToast(`${p.nickname}: «${p.targetNickname} — ${p.roleName}»`, 'info');
      }
    });
    s.on('prediction:settled', (d: any) => {
      const mine = (d.predictions || []).filter((p: any) => p.userId === userRef.current?.id);
      for (const p of mine) {
        addToast(
          p.correct ? `Прогноз верный: ${p.targetNickname} — ${p.roleName}! +${p.payout} жьгъе`
            : `Прогноз не сыграл: ${p.targetNickname} был не ${p.roleName.toLowerCase()}`,
          p.correct ? 'reward' : 'info',
        );
      }
    });

    // ==================== Турниры: живой список ====================
    // Сервер рассылает tournament:update при создании турнира, записи участников,
    // старте туров и результатах — список на телефоне обновляется сам.
    s.on('tournament:update', (payload: any) => {
      const t = payload?.tournament;
      if (!t?.id) return;
      const known = tournamentsRef.current;
      if (known !== null && !known.some(x => x.id === t.id)) {
        addToast(`🏆 Новый турнир «${t.name || ''}» — набор участников`, 'info');
        if (tabRef.current !== 'tournaments') setTournamentsUnread(u => u + 1);
      }
      upsertTournament(t);
    });

    // ==================== Реванш ====================
    s.on('room:rematch', (d: any) => {
      const who = d?.byUserId === userRef.current?.id ? 'Реванш! Возвращаемся в лобби' : 'Кто-то предложил реванш — все вернулись в лобби';
      addToast(who, 'info');
    });

    // ==================== Разбивка заработка ====================
    s.on('match:rewards', (d: any) => {
      setRewardsBreakdown(d.breakdown || []);
    });

    // ==================== Коллективный кейс: торжественное открытие ====================
    s.on('collective-case:opened', (cc: any) => {
      if (cc?.result?.prize) setCollectiveCeremony(cc);
    });

    // Дев-проверка церемонии: откройте телефон с #cc-test
    if (window.location.hash === '#cc-test') {
      setTimeout(() => {
        setCollectiveCeremony({
          caseName: 'Аульская лотерея (демо)',
          result: {
            prize: {
              itemName: 'Золотой конь', rarityName: 'Легендарная', rarityColor: '#f59e0b',
              rarityOrder: 40, itemCategory: 'avatar', previewConfig: { emoji: '🐴' },
            },
            winners: [
              { nickname: 'Амир', item: true, currency: 0 },
              { nickname: 'Тхамада', item: false, currency: 60 },
            ],
          },
        });
      }, 1200);
    }
  }

  async function refreshMe() {
    try {
      const me = await api('/api/me');
      setUser(me.user);
      setBalance(me.user.balance || 0);
    } catch {}
  }

  async function logout() {
    try { await api('/api/auth/logout', { method: 'POST', body: JSON.stringify({ deviceId: getDeviceId() }) }); } catch {}
    localStorage.removeItem('adyge_remember');
    socketRef.current?.disconnect(); socketRef.current = null;
    setUser(null); setRoom(null); setGamePrivate(null); setGamePublic(null); setLastGameEvent(null);
    setTournaments(null); setTournamentsUnread(0);
    setScreen('auth'); setTab('home');
  }

  const openChronicle = useCallback(() => {
    prevScreenRef.current = screen;
    setScreen('chronicle');
  }, [screen]);

  const openPlayerProfile = useCallback((userId: number) => {
    prevScreenRef.current = screen;
    setPlayerProfileId(userId);
    setScreen('player');
  }, [screen]);

  const sendMod = (type: string, data?: any) => {
    socketRef.current?.emit('mod:action', { type, data }, (res: any) => {
      if (!res?.ok) addToast(res?.error?.message || 'Ошибка', 'error');
    });
  };
  const sendEmote = (emoteId: string) => {
    socketRef.current?.emit('emote:send', { emoteId }, (res: any) => {
      if (!res?.ok) addToast(res?.error?.message || 'Ошибка', 'error');
    });
  };
  /** выбор команды в лобби (командные игры): null — «как решит ведущий» (авторасстановка) */
  const sendTeam = (team: 'red' | 'blue' | null) => {
    socketRef.current?.emit('room:team', { team }, (res: any) => {
      if (!res?.ok) addToast(res?.error?.message || 'Не удалось выбрать команду', 'error');
    });
  };

  const bgImage = theme.bgImage ? resolveAssetUrl(theme.bgImage) : null;
  const rootStyle: CSSProperties = {
    minHeight: '100vh',
    background: bgImage
      ? `${theme.bgOverlay} url(${bgImage}) center/cover fixed no-repeat`
      : theme.bg,
    color: theme.textColor,
    fontFamily: theme.font,
    ['--accent' as any]: theme.accent,
    ['--gradient' as any]: theme.gradient,
    ['--bg' as any]: theme.bg,
    ['--card-bg' as any]: theme.cardBg,
    ['--card-border' as any]: theme.cardBorder,
    ['--text' as any]: theme.textColor,
    ['--radius' as any]: theme.radius + 'px',
    ['--nav-bg' as any]: theme.navBg,
    ['--bg-input' as any]: 'rgba(0,0,0,0.28)',
    ['--ch-light' as any]: theme.board.light,
    ['--ch-dark' as any]: theme.board.dark,
  };

  const ToastLayer = (
    <div style={{ position: 'fixed', top: 16, left: 0, right: 0, zIndex: 9999, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, pointerEvents: 'none' }}>
      {connLost && (
        <div style={{
          padding: '10px 18px', borderRadius: 12, fontSize: 13, fontWeight: 700,
          background: '#7f1d1d', color: '#fff', border: '1px solid #f87171',
          boxShadow: '0 8px 24px rgba(0,0,0,0.45)', pointerEvents: 'auto',
        }}>
          ⚠ Нет связи с сервером ({WS_URL}). Проверь Wi-Fi и перезагрузи страницу.
        </div>
      )}
      {toasts.map(t => (
        <div key={t.id} style={{
          padding: '12px 20px', borderRadius: 12, fontSize: t.kind === 'emote' ? 20 : 14, fontWeight: 600,
          background: t.kind === 'reward' ? '#166534' : t.kind === 'achievement' ? '#7c3aed'
            : t.kind === 'error' ? '#7f1d1d' : t.kind === 'emote' ? '#3b0764' : 'var(--card-bg)',
          color: '#fff', border: '1px solid rgba(255,255,255,0.12)',
          boxShadow: '0 8px 24px rgba(0,0,0,0.45)', maxWidth: 360,
        }}>{t.text}</div>
      ))}
    </div>
  );

  const AwardsLayer = (
    <>
      {awards && (
        <MatchAwardsModal
          awards={awards.awards} mvp={awards.mvp}
          myUserId={user.id}
          rewardsBreakdown={rewardsBreakdown}
          onClose={() => setAwards(null)} />
      )}
      {mvpResult && (
        <MatchAwardsModal awards={[]} mvp={mvpResult.mvp} myUserId={user.id}
          onClose={() => setMvpResult(null)} />
      )}
    </>
  );

  if (screen === 'change-pin' && user) {
    return (
      <div style={rootStyle}>
        {ToastLayer}<ToastHost />
        {tapShield && <div style={{ position: 'fixed', inset: 0, zIndex: 99999 }} aria-hidden />}
        <ChangePinScreen forced
          onDone={async () => {
            const me = await api('/api/me');
            setUser({ ...me.user, mustChangePin: false });
            await connectWS();
            setScreen('main');
          }}
          onCancel={async () => { await logout(); }} />
      </div>
    );
  }

  if (screen === 'auth' || !user) {
    return (
      <div style={rootStyle}>
        {ToastLayer}<ToastHost />
        {tapShield && <div style={{ position: 'fixed', inset: 0, zIndex: 99999 }} aria-hidden />}
        <AuthScreen onAuth={async (u) => {
          setUser(u); setBalance(u.balance || 0);
          if (u.mustChangePin) { setScreen('change-pin'); return; }
          await connectWS();
          setTapShield(true);
          setScreen('main');
        }} />
      </div>
    );
  }

  if (screen === 'lobby' && room) return (
    <div style={rootStyle}>
      {ToastLayer}<ToastHost />
        {tapShield && <div style={{ position: 'fixed', inset: 0, zIndex: 99999 }} aria-hidden />}
      {AwardsLayer}
      <LobbyScreen room={room} emojis={emojis} myUserId={user.id} onTeam={sendTeam}
        onLeave={async () => {
          socketRef.current?.emit('room:leave', {});
          await api('/api/rooms/leave', { method: 'POST' });
          setRoom(null); setScreen('main');
        }}
        onEmote={sendEmote}
        onOpenGuides={() => { prevScreenRef.current = 'lobby'; setScreen('guides'); }}
        onOpenTanks={() => { prevScreenRef.current = 'lobby'; setScreen('tanks'); }} />
    </div>
  );

  if (screen === 'game' && room) return (
    <div style={rootStyle}>
      {ToastLayer}<ToastHost />
        {tapShield && <div style={{ position: 'fixed', inset: 0, zIndex: 99999 }} aria-hidden />}
      {AwardsLayer}
      <GameScreen room={room} onInput={sendInput} priv={gamePrivate} myUserId={user.id} emojis={emojis}
        pub={gamePublic} lastEvent={lastGameEvent}
        onAction={(action: string, data: any) => {
          socketRef.current?.emit('game:action', { action, data }, (res: any) => {
            if (!res?.ok) addToast(res?.error?.message || 'Ошибка хода', 'error');
          });
        }}
        onMod={sendMod} onEmote={sendEmote}
        onBet={(prediction: string, stake: number, ack: any) => {
          socketRef.current?.emit('bet:place', { prediction, stake }, ack);
        }}
        onPredict={(targetUserId: number, guessedRole: string, ack: any) => {
          socketRef.current?.emit('prediction:place', { targetUserId, guessedRole }, ack);
        }}
        balance={balance} />
    </div>
  );

  if (screen === 'finished') return (
    <div style={rootStyle}>
      {ToastLayer}<ToastHost />
        {tapShield && <div style={{ position: 'fixed', inset: 0, zIndex: 99999 }} aria-hidden />}
      {AwardsLayer}
      <FinishedScreen results={results} room={room} onBack={() => { setRoom(null); setResults(null); setScreen('main'); }}
        onRematch={() => {
          socketRef.current?.emit('room:rematch', {}, (res: any) => {
            if (!res?.ok) addToast(res?.error?.message || 'Не удалось начать реванш', 'error');
          });
        }} />
    </div>
  );

  if (screen === 'chronicle') return (
    <div style={rootStyle}>
      {ToastLayer}<ToastHost />
        {tapShield && <div style={{ position: 'fixed', inset: 0, zIndex: 99999 }} aria-hidden />}
      <ChronicleScreen
        myUserId={user.id}
        onBack={() => setScreen(prevScreenRef.current)}
        onOpenPlayer={openPlayerProfile} />
    </div>
  );

  if (screen === 'player' && playerProfileId !== null) return (
    <div style={rootStyle}>
      {ToastLayer}<ToastHost />
        {tapShield && <div style={{ position: 'fixed', inset: 0, zIndex: 99999 }} aria-hidden />}
      {AwardsLayer}
      <PlayerProfileScreen
        userId={playerProfileId}
        onBack={() => setScreen(prevScreenRef.current)}
        onOpenPlayer={openPlayerProfile} />
    </div>
  );

  if (screen === 'tanks') return (
    <div style={rootStyle}>
      {ToastLayer}<ToastHost />
      {AwardsLayer}
      <TanksGarageScreen onBack={() => setScreen(prevScreenRef.current || 'main')} onBalance={setBalance} onToast={(t, k) => addToast(t, (k as Toast['kind']) || 'info')} />
    </div>
  );

  if (screen === 'guides') return (
    <div style={rootStyle}>
      {ToastLayer}<ToastHost />
        {tapShield && <div style={{ position: 'fixed', inset: 0, zIndex: 99999 }} aria-hidden />}
      {AwardsLayer}
      <GuidesScreen
        onBack={() => setScreen(prevScreenRef.current || 'lobby')}
        myRole={gamePrivate?.myRole || null} />
    </div>
  );

  return (
    <div style={rootStyle}>
      <style>{`@keyframes home-tourney-in { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }`}</style>
      {ToastLayer}<ToastHost />
        {tapShield && <div style={{ position: 'fixed', inset: 0, zIndex: 99999 }} aria-hidden />}
      {AwardsLayer}
      {achUnlock && (
        <AchievementUnlockOverlay a={achUnlock} onClose={() => setAchUnlock(null)} />
      )}
      {collectiveCeremony && (
        <CollectiveCeremonyModal data={collectiveCeremony} onClose={() => setCollectiveCeremony(null)} />
      )}
      <div style={{ minHeight: '100vh', paddingBottom: 84 }}>
        {tab === 'home' && (
          <HomeTab user={user} balance={balance} avatar={avatar} theme={theme} onOpenTanks={() => { prevScreenRef.current = 'main'; setScreen('tanks'); }}
            tournaments={tournaments}
            tournamentsUnread={tournamentsUnread}
            onOpenTournaments={() => setTab('tournaments')}
            onJoin={async (code: string) => {
              try {
                await api('/api/rooms/join', { method: 'POST', body: JSON.stringify({ code }) });
                socketRef.current?.emit('room:join', { code }, (res: any) => {
                  if (res?.ok) { setRoom(res.room); setScreen('lobby'); }
                  else addToast(res?.error?.message || 'Не удалось войти', 'error');
                });
              } catch (e: any) { addToast(e.message || 'Ошибка', 'error'); }
            }}
            setTab={setTab} />
        )}
        {tab === 'inventory' && <InventoryScreen onGoShop={() => setTab('shop')} onEquipped={refreshMe} /> }
        {tab === 'shop' && <ShopScreen onOpenGarage={() => { prevScreenRef.current = 'main'; setScreen('tanks'); }} onBalance={setBalance} />}
        {tab === 'achievements' && <AchievementsTab />}
        {tab === 'profile' && <ProfileTab user={user} balance={balance} avatar={avatar} theme={theme} onLogout={logout} refreshBalance={refreshMe} onOpenChronicle={openChronicle} />}
        {tab === 'tournaments' && (
          <TournamentScreen onBack={() => setTab('home')} onOpenPlayer={openPlayerProfile} myUserId={user.id}
            currentRoomId={room?.id ?? null}
            liveList={tournaments}
            refreshKey={tournamentsTick}
            onSeen={() => setTournamentsUnread(0)}
            onJoinRoom={async (code: string) => {
              // «За доску» в карточке матча: room:join через основной сокет приложения,
              // чтобы именно он попал в socket-комнату (game:public приходит в комнату)
              const s = socketRef.current;
              if (!s) { addToast('Нет связи с сервером', 'error'); return false; }
              return new Promise<boolean>((resolve) => {
                s.emit('room:join', { code }, (res: any) => {
                  if (!res?.ok) { addToast(res?.error?.message || 'Не удалось войти за стол', 'error'); resolve(false); return; }
                  const st = res.room;
                  if (st) {
                    setRoom(st);
                    setScreen(st.status === 'playing' ? 'game' : st.status === 'finished' ? 'finished' : 'lobby');
                  }
                  resolve(true);
                });
              });
            }} />
        )}
        {tab === 'guides' && <GuidesScreen myRole={gamePrivate?.myRole || null} />}
      </div>
      <BottomNav tab={tab} setTab={setTab} accent={theme.accent} />
    </div>
  );
}

function BottomNav({ tab, setTab, accent }: { tab: Tab; setTab: (t: Tab) => void; accent: string }) {
  const items: Array<{ id: Tab; label: string; icon: string }> = [
    { id: 'home', label: 'Главная', icon: '🏠' },
    { id: 'guides', label: 'Правила', icon: '📖' },
    { id: 'inventory', label: 'Инвентарь', icon: '🎒' },
    { id: 'shop', label: 'Магазин', icon: '🛍' },
    { id: 'achievements', label: 'Награды', icon: '🏆' },
    { id: 'profile', label: 'Профиль', icon: '👤' },
  ];
  return (
    <nav className="lg lg--quiet" style={{
      position: 'fixed', bottom: 0, left: 0, right: 0,
      background: 'var(--nav-bg)',
      borderTop: '1px solid var(--card-border)', display: 'flex', padding: '6px 0',
      paddingBottom: 'calc(6px + env(safe-area-inset-bottom, 0px))', zIndex: 100,
    }}>
      {items.map(it => (
        <button key={it.id} onClick={() => setTab(it.id)} style={{
          flex: 1, background: 'transparent', border: 'none',
          display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3,
          padding: '6px 0', fontSize: 10, fontWeight: 600,
          color: tab === it.id ? accent : '#7c86a6',
        }}>
          <span style={{ fontSize: 20, filter: tab === it.id ? `drop-shadow(0 0 8px ${accent})` : 'none' }}>{it.icon}</span>
          <span>{it.label}</span>
        </button>
      ))}
    </nav>
  );
}

function HomeTab({ user, balance, avatar, theme, onJoin, setTab, tournaments, tournamentsUnread, onOpenTournaments, onOpenTanks }: any) {
  const [dash, setDash] = useState<any>(null);
  const [codeInput, setCodeInput] = useState('');
  const [nowTime, setNowTime] = useState(new Date());

  // Плашка турнира: идущий важнее набирающего; обновляется сама по событию tournament:update
  const tourney = useMemo(() => {
    const list = Array.isArray(tournaments) ? tournaments : [];
    return list.find((t: any) => t.status === 'active') || list.find((t: any) => t.status === 'draft') || null;
  }, [tournaments]);
  const tourneyStatus = !tourney ? ''
    : tourney.status === 'active' ? `Идёт · раунд ${tourney.currentRound}/${tourney.roundsPlanned}`
    : 'Набор участников';
  const tourneyGameIcon = tourney?.gameModuleId === 'chess' ? '♞' : tourney?.gameModuleId === 'checkers' ? '◉' : tourney?.gameModuleId === 'tanks' ? '🪖' : '🏔';

  useEffect(() => { const t = setInterval(() => setNowTime(new Date()), 30000); return () => clearInterval(t); }, []);

  async function loadDash() {
    try { const d = await api('/api/me/dashboard'); setDash(d); } catch {}
  }
  useEffect(() => {
    const url = new URL(window.location.href);
    const c = url.searchParams.get('code');
    if (c) setCodeInput(c);
    loadDash();
  }, []);

  const summary = dash?.summary || { matchesPlayed: 0, wins: 0, winrate: 0, rating: 1000, caseOpensTotal: 0, todayCaseOpens: 0, itemsOwned: 0, achievementsUnlocked: 0, rank: null };
  const act = dash?.activity7d || [];
  const matchesBars = act.map((d: any) => d.matches);
  const labels = act.map((d: any) => d.label);

  const hour = nowTime.getHours();
  const greeting = hour < 6 ? 'Доброй ночи' : hour < 12 ? 'Доброе утро' : hour < 18 ? 'Добрый день' : 'Добрый вечер';
  const timeStr = nowTime.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  const winratePct = Math.round((summary.winrate || 0) * 100);
  const avatarUrl = avatar?.previewConfig?.url ? resolveAssetUrl(avatar.previewConfig.url) : null;

  return (
    <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{
        padding: 18, borderRadius: 'var(--radius)',
        background: `linear-gradient(145deg, var(--card-bg), ${theme.gradient}33)`,
        border: `1px solid ${theme.accent}44`,
        boxShadow: `0 0 24px ${theme.accent}22`,
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            {avatar ? (
              avatarUrl ? (
                <img src={avatarUrl} alt=""
                  style={{ width: 52, height: 52, borderRadius: '50%', border: `2px solid ${theme.accent}`, objectFit: 'cover' }} />
              ) : (
                <div style={{
                  width: 52, height: 52, borderRadius: '50%',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  background: `${theme.accent}33`, border: `2px solid ${theme.accent}`,
                  fontSize: 26,
                }}>{avatar.previewConfig?.emoji || '😎'}</div>
              )
            ) : (
              <div style={{
                width: 52, height: 52, borderRadius: '50%',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                background: `${theme.accent}22`, border: `2px dashed ${theme.accent}44`,
                fontSize: 22, opacity: 0.7,
              }}>👤</div>
            )}
            <div>
              <div style={{ fontSize: 12, opacity: 0.7 }}>{greeting},</div>
              <div style={{ fontSize: 22, fontWeight: 800 }}>{user.nickname}</div>
              {user.equippedDetails?.title && (
                <div style={{
                  display: 'inline-block', marginTop: 4,
                  fontSize: 10, padding: '2px 8px', borderRadius: 6,
                  background: '#1e2648',
                  color: user.equippedDetails.title.previewConfig?.color || '#facc15',
                  textShadow: `0 0 8px ${user.equippedDetails.title.previewConfig?.color || '#facc15'}`,
                  border: `1px solid ${(user.equippedDetails.title.previewConfig?.color || '#facc15')}44`,
                }}>
                  {user.equippedDetails.title.previewConfig?.text || user.equippedDetails.title.name}
                </div>
              )}
            </div>
          </div>
          <div style={{
            padding: '6px 12px', borderRadius: 12, fontSize: 12, fontWeight: 700,
            background: `${theme.accent}22`, border: `1px solid ${theme.accent}66`, color: theme.accent,
          }}>{timeStr}</div>
        </div>
      </div>

      <div className="lg" style={{ padding: 16, background: 'var(--card-bg)', borderRadius: 'var(--radius)', border: '1px solid var(--card-border)' }}>
        <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 10 }}>Войти в комнату</div>
        <div style={{ display: 'flex', gap: 8 }}>
          <input value={codeInput} onChange={e => setCodeInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder="6-значный код" inputMode="numeric"
            style={{ ...inputStyle, marginTop: 0, flex: 1, fontSize: 20, letterSpacing: 5, textAlign: 'center' }} />
          <button onClick={() => onJoin(codeInput)} disabled={codeInput.length !== 6}
            style={{
              padding: '12px 20px', fontWeight: 700, fontSize: 14,
              background: `linear-gradient(90deg,${theme.accent},${theme.gradient})`,
              color: '#fff', border: 'none', borderRadius: 12, cursor: 'pointer',
              opacity: codeInput.length !== 6 ? 0.5 : 1,
            }}>Войти</button>
        </div>
      </div>

      {tourney && (
        <button type="button" onClick={onOpenTournaments} style={{
          display: 'flex', alignItems: 'center', gap: 12, textAlign: 'left', width: '100%', cursor: 'pointer',
          padding: 14, borderRadius: 'var(--radius)', color: 'var(--text)',
          background: `linear-gradient(90deg, ${theme.accent}22, ${theme.gradient}22)`,
          border: `1px solid ${tourney.status === 'active' ? '#4ade8066' : `${theme.accent}66`}`,
          animation: 'home-tourney-in 0.4s ease-out both', position: 'relative', overflow: 'hidden',
        }}>
          <span style={{ fontSize: 30, flexShrink: 0 }}>{tourneyGameIcon}</span>
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: 'block', fontSize: 10, fontWeight: 800, letterSpacing: 1, color: tourney.status === 'active' ? '#4ade80' : theme.accent }}>
              🏆 ТУРНИР · {tourneyStatus}
            </span>
            <span style={{ display: 'block', fontSize: 15, fontWeight: 800, marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{tourney.name}</span>
            <span style={{ display: 'block', fontSize: 11, opacity: 0.7, marginTop: 2 }}>
              {gameNameOf(tourney.gameModuleId, tourney.gameName)} · {tourney.formatLabel} · {tourney.participantsCount} участн.
            </span>
          </span>
          {tournamentsUnread > 0 && (
            <span style={{ position: 'absolute', top: 8, right: 8, minWidth: 20, height: 20, padding: '0 6px', borderRadius: 999, fontSize: 11, fontWeight: 800,
              display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#ef4444', color: '#fff' }}>{tournamentsUnread}</span>
          )}
          <span style={{ fontSize: 20, opacity: 0.7 }}>›</span>
        </button>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <div className="lg" style={{ padding: 14, background: 'var(--card-bg)', borderRadius: 'var(--radius)', border: '1px solid var(--card-border)' }}>
          <div style={{ fontSize: 12, fontWeight: 700 }}>Винрейт</div>
          <div style={{ fontSize: 26, fontWeight: 800, color: 'var(--accent)', marginTop: 6 }}>{winratePct}%</div>
          <div style={{ fontSize: 11, opacity: 0.65, marginTop: 4 }}>
            {summary.matchesPlayed} матчей · {summary.wins} побед
          </div>
        </div>
        <div className="lg" style={{ padding: 14, background: 'var(--card-bg)', borderRadius: 'var(--radius)', border: '1px solid var(--card-border)' }}>
          <div style={{ fontSize: 12, fontWeight: 700 }}>Баланс</div>
          <div style={{ fontSize: 26, fontWeight: 800, color: '#f59e0b', marginTop: 6 }}>{balance}</div>
          <div style={{ fontSize: 11, opacity: 0.65, marginTop: 4 }}>жьгъе</div>
        </div>
      </div>

      <div className="lg" style={{ padding: 14, background: 'var(--card-bg)', borderRadius: 'var(--radius)', border: '1px solid var(--card-border)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
          <div style={{ fontSize: 13, fontWeight: 700 }}>Активность</div>
          <div style={{ fontSize: 10, opacity: 0.55 }}>7 дней</div>
        </div>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8, height: 70 }}>
          {matchesBars.map((v: number, i: number) => {
            const max = Math.max(1, ...matchesBars);
            const pct = Math.max(6, (v / max) * 100);
            return (
              <div key={i} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', height: '100%', justifyContent: 'flex-end' }}>
                <div style={{
                  width: '100%', height: `${pct}%`,
                  background: `linear-gradient(180deg,var(--accent),var(--gradient))`,
                  borderRadius: 4, minHeight: 4,
                }} />
                <div style={{ fontSize: 9, opacity: 0.5, marginTop: 4 }}>{labels[i]}</div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="lg" style={{ padding: 14, background: 'var(--card-bg)', borderRadius: 'var(--radius)', border: '1px solid var(--card-border)' }}>
        <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 10 }}>Быстрые действия</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
          {[
            { icon: '🎒', label: 'Инвентарь', tab: 'inventory' },
            { icon: '🛍', label: 'Магазин', tab: 'shop' },
            { icon: '🏆', label: 'Турниры', tab: 'tournaments' },
            { icon: '👤', label: 'Профиль', tab: 'profile' },
            { icon: '🎁', label: 'Кейсы', tab: 'inventory' },
            { icon: '📊', label: 'Статистика', tab: 'profile' },
            { icon: '🪖', label: 'Танки', tab: '__tanks' },
          ].map((s, i) => (
            <button key={i} onClick={() => s.tab === '__tanks' ? onOpenTanks() : setTab(s.tab as any)} style={{
              padding: '12px 8px', background: `${theme.accent}11`,
              border: `1px solid ${theme.accent}44`, borderRadius: 12,
              display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6,
              color: 'var(--text)', cursor: 'pointer', position: 'relative',
            }}>
              <span style={{ fontSize: 22 }}>{s.icon}</span>
              <span style={{ fontSize: 11, fontWeight: 600 }}>{s.label}</span>
              {s.tab === 'tournaments' && tournamentsUnread > 0 && (
                <span style={{ position: 'absolute', top: 6, right: 6, minWidth: 18, height: 18, padding: '0 5px', borderRadius: 999, fontSize: 10, fontWeight: 800,
                  display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#ef4444', color: '#fff' }}>{tournamentsUnread}</span>
              )}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function ChangePinScreen({ forced, onDone, onCancel }: any) {
  const [oldPin, setOldPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit() {
    setErr('');
    if (newPin !== confirmPin) return setErr('ПИНы не совпадают');
    if (newPin.length < 4) return setErr('Минимум 4 цифры');
    setBusy(true);
    try {
      await api('/api/auth/me/pin', { method: 'POST', body: JSON.stringify({ oldPin, newPin }) });
      onDone();
    } catch (e: any) { setErr(e.message || 'Ошибка'); }
    finally { setBusy(false); }
  }

  return (
    <div style={{ maxWidth: 420, margin: '0 auto', padding: 24, minHeight: '100vh', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
      <h1 style={{ fontSize: 26, marginBottom: 8 }}>{forced ? 'Смените ПИН' : 'Смена ПИНа'}</h1>
      {forced && <div style={{ fontSize: 13, opacity: 0.7, marginBottom: 16 }}>Требуется сменить временный ПИН.</div>}
      <label style={{ fontSize: 13, opacity: 0.7 }}>Текущий ПИН</label>
      <input value={oldPin} onChange={e => setOldPin(e.target.value)} type="password" inputMode="numeric" maxLength={8} style={inputStyle} />
      <label style={{ fontSize: 13, opacity: 0.7, marginTop: 12 }}>Новый ПИН</label>
      <input value={newPin} onChange={e => setNewPin(e.target.value)} type="password" inputMode="numeric" maxLength={8} style={inputStyle} />
      <label style={{ fontSize: 13, opacity: 0.7, marginTop: 12 }}>Подтвердите</label>
      <input value={confirmPin} onChange={e => setConfirmPin(e.target.value)} type="password" inputMode="numeric" maxLength={8} style={inputStyle} />
      {err && <div style={{ color: '#f87171', marginTop: 12 }}>{err}</div>}
      <button onClick={submit} disabled={busy || !oldPin || !newPin}
        style={{ ...btn('primary'), marginTop: 20, width: '100%', opacity: (!oldPin || !newPin) ? 0.5 : 1 }}>
        {busy ? '…' : 'Сохранить'}
      </button>
      {!forced && <button onClick={onCancel} style={{ ...btn('ghost'), marginTop: 10, width: '100%' }}>Отмена</button>}
    </div>
  );
}

// ─── Достижения (общая платформа) ────────────────────────────────────────────

const ACH_RARITY: Record<string, { name: string; color: string }> = {
  common:    { name: 'Тропа новичка',   color: '#94a3b8' },
  rare:      { name: 'Слава аула',      color: '#60a5fa' },
  epic:      { name: 'Песня джигита',   color: '#a855f7' },
  legendary: { name: 'Легенда гор',     color: '#f59e0b' },
  mythic:    { name: 'Предание нартов', color: '#f0abfc' },
};

const ACH_CSS = `
@keyframes ach-card-in { 0% { transform: scale(0.4) rotate(-10deg); opacity: 0; } 55% { transform: scale(1.12) rotate(4deg); opacity: 1; } 75% { transform: scale(0.96) rotate(-2deg); } 100% { transform: scale(1) rotate(0); opacity: 1; } }
@keyframes ach-burst { 0% { transform: scale(0); opacity: 0.9; } 100% { transform: scale(2.6); opacity: 0; } }
@keyframes ach-shine { 0% { background-position: -220% 0; } 100% { background-position: 220% 0; } }
@keyframes ach-glow { 0%, 100% { box-shadow: 0 0 18px var(--ac), 0 10px 40px rgba(0,0,0,0.5); } 50% { box-shadow: 0 0 42px var(--ac), 0 10px 40px rgba(0,0,0,0.5); } }
@keyframes ach-float { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-7px); } }
@keyframes ach-fade-in { from { opacity: 0; } to { opacity: 1; } }
`;

function AchievementsTab() {
  const [list, setList] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<any>(null);

  const load = useCallback(() => {
    api('/api/me/achievements').then(d => setList(d.achievements || [])).catch(() => {}).finally(() => setLoading(false));
  }, []);
  useEffect(() => { load(); }, []);

  // при разблокировке обновить список
  useEffect(() => {
    const s = io(WS_URL, { withCredentials: true, transports: ['websocket', 'polling'] });
    s.on('achievement:unlocked', () => setTimeout(load, 500));
    return () => { s.disconnect(); };
  }, [load]);

  const unlockedCount = list.filter(a => a.unlocked).length;

  return (
    <div style={{ padding: 16 }}>
      <style>{ACH_CSS}</style>
      <h1 style={{ fontSize: 22, margin: '0 0 4px' }}>Достижения</h1>
      <div style={{ fontSize: 12, opacity: 0.6, marginBottom: 14 }}>
        Выбито: <b style={{ color: 'var(--accent)' }}>{unlockedCount}</b> из {list.length}
      </div>
      {loading && <div style={{ opacity: 0.6 }}>Загрузка…</div>}
      {!loading && list.length === 0 && (
        <div className="lg" style={{ padding: 20, background: 'var(--card-bg)', borderRadius: 'var(--radius)', opacity: 0.7, fontSize: 13 }}>
          Пока нет достижений.
        </div>
      )}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {list.map(a => <AchievementCard key={a.id} a={a} onOpen={() => setSelected(a)} />)}
      </div>

      {selected && (
        <AchievementDetail a={selected} onClose={() => setSelected(null)} />
      )}
    </div>
  );
}

function AchievementCard({ a, onOpen }: { a: any; onOpen: () => void }) {
  const rar = ACH_RARITY[a.rarity] || ACH_RARITY.common;
  const cur = (a.rewards || []).find((r: any) => r.type === 'currency')?.amount || 0;
  const dim = !a.unlocked;

  return (
    <button
      onClick={onOpen}
      style={{
        width: '100%', textAlign: 'left', position: 'relative', overflow: 'hidden',
        padding: 14, borderRadius: 14, cursor: 'pointer',
        background: a.unlocked
          ? `linear-gradient(145deg, var(--card-bg), ${rar.color}14)`
          : 'var(--card-bg)',
        border: `1.5px solid ${a.unlocked ? rar.color : 'var(--card-border)'}`,
        opacity: dim ? 0.82 : 1,
        color: 'var(--text-color, #e8ecf5)',
      }}
    >
      {a.unlocked && (
        <div style={{
          position: 'absolute', top: -30, right: -30, width: 110, height: 110, borderRadius: '50%',
          background: `radial-gradient(circle, ${rar.color}30, transparent 70%)`, pointerEvents: 'none',
        }} />
      )}
      <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
        <div style={{
          width: 52, height: 52, borderRadius: '50%', flexShrink: 0,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: a.unlocked ? `radial-gradient(circle, ${rar.color}30, transparent 75%)` : 'rgba(0,0,0,0.35)',
          border: `2px solid ${a.unlocked ? rar.color : 'var(--card-border)'}`,
          boxShadow: a.unlocked ? `0 0 14px ${rar.color}55` : 'none',
        }}>
          {a.unlocked
            ? <Icon name={(a.icon as any) || 'medal'} size={30} color={rar.color} />
            : <Icon name="medal" size={28} color={`${rar.color}77`} style={{ opacity: 0.7 }} />}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 14.5, fontWeight: 800 }}>{a.name}</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4, flexWrap: 'wrap' }}>
            <span style={{
              fontSize: 10.5, fontWeight: 800, padding: '2px 8px', borderRadius: 8,
              background: `${rar.color}1f`, border: `1px solid ${rar.color}55`, color: rar.color,
            }}>{rar.name}</span>
            {cur > 0 && (
              <span style={{ fontSize: 11, color: '#22d3ee', fontWeight: 700 }}>+{cur} жьгъе</span>
            )}
            {a.unlocked && <span style={{ fontSize: 11, color: '#4ade80', fontWeight: 700 }}>выбито</span>}
          </div>
          {!a.unlocked && a.hint && (
            <div style={{ fontSize: 11, opacity: 0.55, marginTop: 5, fontStyle: 'italic' }}>{a.hint}</div>
          )}
        </div>
      </div>
    </button>
  );
}

function AchievementDetail({ a, onClose }: { a: any; onClose: () => void }) {
  const rar = ACH_RARITY[a.rarity] || ACH_RARITY.common;
  const cur = (a.rewards || []).find((r: any) => r.type === 'currency')?.amount || 0;

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed', inset: 0, zIndex: 5000,
        background: 'rgba(0,0,0,0.78)', backdropFilter: 'blur(4px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20,
        animation: 'ach-fade-in 0.25s ease-out both',
      }}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{
          ['--ac' as any]: `${rar.color}aa`,
          width: '100%', maxWidth: 420, position: 'relative', overflow: 'hidden',
          padding: 26, borderRadius: 20, textAlign: 'center',
          background: `linear-gradient(160deg, var(--card-bg), ${rar.color}18)`,
          border: `2px solid ${rar.color}`,
          animation: 'ach-card-in 0.6s cubic-bezier(0.2, 1.3, 0.4, 1) both, ach-glow 2.4s ease-in-out 0.6s infinite',
          color: 'var(--text-color, #e8ecf5)',
        }}
      >
        {/* разлетающиеся кольца */}
        {a.unlocked && [0, 0.25, 0.5].map(d => (
          <div key={d} style={{
            position: 'absolute', top: 74, left: '50%', width: 90, height: 90,
            marginLeft: -45, borderRadius: '50%', border: `2px solid ${rar.color}`,
            animation: `ach-burst 1.4s ease-out ${d}s both`, pointerEvents: 'none',
          }} />
        ))}

        <button
          onClick={onClose}
          style={{
            position: 'absolute', top: 10, right: 12, padding: '4px 10px',
            background: 'rgba(0,0,0,0.35)', color: '#e8ecf5',
            border: '1px solid rgba(255,255,255,0.25)', borderRadius: 8,
            cursor: 'pointer', fontSize: 12,
          }}
        >
          Закрыть
        </button>

        <div style={{ fontSize: 11, letterSpacing: 3, opacity: 0.7, fontWeight: 800 }}>
          {a.unlocked ? 'ДОСТИЖЕНИЕ ВЫБИТО' : 'ДОСТИЖЕНИЕ'}
        </div>

        <div style={{
          margin: '16px auto 10px', width: 92, height: 92, borderRadius: '50%',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: `radial-gradient(circle, ${rar.color}33, transparent 72%)`,
          border: `2.5px solid ${rar.color}`,
          boxShadow: `0 0 26px ${rar.color}77`,
          animation: 'ach-float 2.4s ease-in-out infinite',
        }}>
          {a.unlocked
            ? <Icon name={(a.icon as any) || 'medal'} size={52} color={rar.color} strokeWidth={1.5} />
            : <Icon name="medal" size={48} color={`${rar.color}66`} style={{ opacity: 0.75 }} />}
        </div>

        <div style={{
          fontSize: 22, fontWeight: 900,
          ...(a.unlocked ? {
            background: `linear-gradient(90deg, #f2f4fb 30%, ${rar.color} 50%, #f2f4fb 70%)`,
            backgroundSize: '200% 100%',
            WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent',
            animation: 'ach-shine 2.6s linear infinite',
          } : {}),
        }}>
          {a.name}
        </div>

        <div style={{
          marginTop: 8, display: 'inline-block', fontSize: 11.5, fontWeight: 800,
          padding: '3px 12px', borderRadius: 9,
          background: `${rar.color}1f`, border: `1px solid ${rar.color}66`, color: rar.color,
        }}>
          {rar.name}
        </div>

        <div style={{ marginTop: 14, fontSize: 13.5, lineHeight: 1.6, opacity: 0.9 }}>
          {a.description || (
            <>
              <b style={{ color: rar.color }}>Условие скрыто до получения.</b>
              {a.hint && <div style={{ marginTop: 6, opacity: 0.7, fontStyle: 'italic', fontSize: 12.5 }}>{a.hint}</div>}
            </>
          )}
        </div>

        {cur > 0 && (
          <div style={{
            marginTop: 16, display: 'inline-flex', alignItems: 'center', gap: 8,
            padding: '8px 18px', borderRadius: 12, fontSize: 15, fontWeight: 800,
            background: 'rgba(34,211,238,0.12)', border: '1px solid rgba(34,211,238,0.45)', color: '#22d3ee',
          }}>
            <Icon name="flame" size={15} color="#22d3ee" />
            Награда: +{cur} жьгъе
          </div>
        )}

        {a.unlockedAt && (
          <div style={{ marginTop: 12, fontSize: 11, opacity: 0.55 }}>
            Выбито: {new Date(a.unlockedAt * 1000).toLocaleString('ru-RU')}
          </div>
        )}
      </div>
    </div>
  );
}

/* Оверлей разблокировки на весь экран (приходит по сокету в момент матча) */
function AchievementUnlockOverlay({ a, onClose }: { a: any; onClose: () => void }) {
  const rar = ACH_RARITY[a.rarity] || ACH_RARITY.legendary;
  const color = a.rarityColor || rar.color;
  useEffect(() => {
    const t = setTimeout(onClose, 6500);
    return () => clearTimeout(t);
  }, [onClose]);

  return (
    <div onClick={onClose} style={{
      position: 'fixed', inset: 0, zIndex: 6000, pointerEvents: 'auto',
      background: 'rgba(0,0,0,0.82)', backdropFilter: 'blur(4px)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20,
      animation: 'ach-fade-in 0.25s ease-out both',
    }}>
      <div style={{
        ['--ac' as any]: `${color}bb`,
        width: '100%', maxWidth: 380, position: 'relative', overflow: 'hidden',
        padding: 26, borderRadius: 20, textAlign: 'center',
        background: 'linear-gradient(160deg, #12172e, #1c1030)',
        border: `2.5px solid ${color}`,
        animation: 'ach-card-in 0.7s cubic-bezier(0.2, 1.35, 0.4, 1) both, ach-glow 2.2s ease-in-out 0.7s infinite',
        color: '#f2f4fb',
      }}>
        {[0, 0.3].map(d => (
          <div key={d} style={{
            position: 'absolute', top: 84, left: '50%', width: 100, height: 100,
            marginLeft: -50, borderRadius: '50%', border: `2px solid ${color}`,
            animation: `ach-burst 1.5s ease-out ${d}s both`, pointerEvents: 'none',
          }} />
        ))}
        <div style={{ fontSize: 11, letterSpacing: 4, opacity: 0.75, fontWeight: 800 }}>НОВОЕ ДОСТИЖЕНИЕ</div>
        <div style={{
          margin: '16px auto 10px', width: 96, height: 96, borderRadius: '50%',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: `radial-gradient(circle, ${color}33, transparent 72%)`,
          border: `2.5px solid ${color}`, boxShadow: `0 0 30px ${color}88`,
          animation: 'ach-float 2.2s ease-in-out infinite',
        }}>
          <Icon name={(a.icon as any) || 'medal'} size={54} color={color} strokeWidth={1.5} />
        </div>
        <div style={{
          fontSize: 24, fontWeight: 900,
          background: `linear-gradient(90deg, #f2f4fb 30%, ${color} 50%, #f2f4fb 70%)`,
          backgroundSize: '200% 100%',
          WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent',
          animation: 'ach-shine 2.6s linear infinite',
        }}>
          {a.name}
        </div>
        <div style={{ marginTop: 6, fontSize: 13, fontWeight: 800, color }}>{a.rarityName || rar.name}</div>
        {a.currency > 0 && (
          <div style={{ marginTop: 12, fontSize: 16, fontWeight: 800, color: '#22d3ee' }}>
            +{a.currency} жьгъе
          </div>
        )}
      </div>
    </div>
  );
}

function ProfileTab({ user, balance, avatar, theme, onLogout, onOpenChronicle }: any) {
  const [stats, setStats] = useState<any[]>([]);
  const [txs, setTxs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showChangePin, setShowChangePin] = useState(false);
  // Заявка на смену ника: последняя заявка игрока (pending / approved / rejected) или null
  const [nickReq, setNickReq] = useState<any>(undefined);
  const [showNick, setShowNick] = useState(false);
  const loadNickReq = () => api('/api/me/nickname/request').then(d => setNickReq(d.request || null)).catch(() => setNickReq(null));
  // Внутри Android-приложения: смена сервера из профиля (мост AdygeNative)
  const native = (window as any).AdygeNative;

  async function loadAll() {
    setLoading(true);
    try {
      const [s, t] = await Promise.all([api('/api/me/stats'), api('/api/me/transactions?limit=20')]);
      setStats(s.stats || []);
      setTxs(t.transactions || []);
    } finally { setLoading(false); }
  }
  useEffect(() => { loadAll(); loadNickReq(); }, []);
  useEffect(() => {
    const h = () => loadNickReq();
    window.addEventListener('adyge:nickname-reviewed', h);
    return () => window.removeEventListener('adyge:nickname-reviewed', h);
  }, []);

  if (showChangePin) {
    return <ChangePinScreen onDone={() => setShowChangePin(false)} onCancel={() => setShowChangePin(false)} />;
  }

  const globalStat = stats.find(s => s.gameModuleId === 'global');
  const gameStats = stats.filter(s => s.gameModuleId !== 'global');
  const avatarUrl = avatar?.previewConfig?.url ? resolveAssetUrl(avatar.previewConfig.url) : null;

  return (
    <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {avatar ? (
            avatarUrl ? (
              <img src={avatarUrl} alt=""
                style={{ width: 56, height: 56, borderRadius: '50%', border: '2px solid var(--accent)', objectFit: 'cover' }} />
            ) : (
              <div style={{
                width: 56, height: 56, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center',
                background: `${theme.accent}33`, border: '2px solid var(--accent)', fontSize: 28,
              }}>{avatar.previewConfig?.emoji || '😎'}</div>
            )
          ) : (
            <div style={{
              width: 56, height: 56, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center',
              background: `${theme.accent}22`, border: '2px dashed var(--accent)', fontSize: 24, opacity: 0.7,
            }}>👤</div>
          )}
          <div>
            <div style={{ fontSize: 12, opacity: 0.6 }}>Профиль</div>
            <div style={{ fontSize: 22, fontWeight: 800 }}>{user.nickname}</div>
            {nickReq && (nickReq.status !== 'approved' || Date.now() - nickReq.reviewedAt < 7 * 24 * 3600 * 1000) && (
              <div style={{ fontSize: 12, marginTop: 2, color: nickReq.status === 'pending' ? 'var(--accent)' : nickReq.status === 'rejected' ? '#f87171' : '#4ade80' }}>
                {nickReq.status === 'pending' && <>Заявка на «{nickReq.newNickname}» на рассмотрении</>}
                {nickReq.status === 'approved' && <>Ник изменён: «{nickReq.oldNickname}» → «{nickReq.newNickname}»</>}
                {nickReq.status === 'rejected' && <>Заявка на «{nickReq.newNickname}» отклонена{nickReq.rejectReason ? `: ${nickReq.rejectReason}` : ''}</>}
              </div>
            )}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          <button onClick={() => setShowNick(true)} style={btn('ghost')} title="Отправить ведущему заявку на новый ник">Сменить ник</button>
          <button onClick={() => setShowChangePin(true)} style={btn('ghost')}>ПИН</button>
          <button onClick={onLogout} style={btn('ghost')}>Выйти</button>
        </div>
      </div>

      {showNick && <NicknameChangeModal current={user.nickname} onClose={() => setShowNick(false)} onSent={() => { setShowNick(false); loadNickReq(); }} />}

      {native && typeof native.showSetup === 'function' && (
        <div className="lg" style={{ padding: 14, background: 'var(--card-bg)', borderRadius: 'var(--radius)', border: '1px solid var(--card-border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 12, opacity: 0.6 }}>Сервер</div>
            <div style={{ fontSize: 14, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{native.getServerUrl ? native.getServerUrl() : ''}</div>
            <div style={{ fontSize: 12, opacity: 0.6, marginTop: 2 }}>Если адрес ноутбука ведущего изменился</div>
          </div>
          <button onClick={() => native.showSetup()} style={{ ...btn('ghost'), flexShrink: 0 }}>Сменить сервер</button>
        </div>
      )}

      <div className="lg" style={{ padding: 14, background: 'var(--card-bg)', borderRadius: 'var(--radius)', border: '1px solid var(--card-border)' }}>
        <div style={{ fontSize: 12, opacity: 0.6 }}>Баланс</div>
        <div style={{ fontSize: 26, fontWeight: 800, color: 'var(--accent)' }}>{balance} жьгъе</div>
      </div>

      {globalStat && (
        <div className="lg" style={{ padding: 14, background: 'var(--card-bg)', borderRadius: 'var(--radius)', border: '1px solid var(--card-border)' }}>
          <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>Общая статистика</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
            <StatBox label="Матчей" value={globalStat.matchesPlayed} />
            <StatBox label="Побед" value={globalStat.wins} />
            <StatBox label="Winrate" value={Math.round(globalStat.winrate * 100) + '%'} />
          </div>
        </div>
      )}

      <PersonalStatsSection onOpenChronicle={onOpenChronicle} />

      {gameStats.length > 0 && (
        <div className="lg" style={{ padding: 14, background: 'var(--card-bg)', borderRadius: 'var(--radius)', border: '1px solid var(--card-border)' }}>
          <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>По играм</div>
          {gameStats.map(g => (
            <div key={g.gameModuleId} style={{
              padding: '8px 0', borderBottom: '1px solid var(--card-border)',
              display: 'flex', justifyContent: 'space-between', fontSize: 13,
            }}>
              <div>
                <div style={{ fontWeight: 600 }}>{g.gameModuleId}</div>
                <div style={{ fontSize: 11, opacity: 0.6 }}>{g.matchesPlayed} матчей · {g.wins} побед</div>
              </div>
              <div style={{ color: 'var(--accent)', fontSize: 16, fontWeight: 700 }}>{g.rating}</div>
            </div>
          ))}
        </div>
      )}

      <div className="lg" style={{ padding: 14, background: 'var(--card-bg)', borderRadius: 'var(--radius)', border: '1px solid var(--card-border)' }}>
        <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>Транзакции</div>
        {loading && <div style={{ opacity: 0.6, fontSize: 12 }}>Загрузка…</div>}
        {!loading && txs.length === 0 && <div style={{ opacity: 0.5, fontSize: 12 }}>Пока нет</div>}
        {txs.map(t => (
          <div key={t.id} style={{
            padding: '7px 0', borderBottom: '1px solid var(--card-border)', fontSize: 12,
            display: 'flex', justifyContent: 'space-between',
          }}>
            <div>
              <div>{t.reason}</div>
              <div style={{ fontSize: 10, opacity: 0.5 }}>{new Date(t.createdAt).toLocaleString('ru-RU')}</div>
            </div>
            <div style={{ fontWeight: 700, color: t.amount > 0 ? '#4ade80' : '#f87171' }}>
              {t.amount > 0 ? '+' : ''}{t.amount}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function StatBox({ label, value }: any) {
  return (
    <div>
      <div style={{ fontSize: 10, opacity: 0.6 }}>{label}</div>
      <div style={{ fontSize: 17, fontWeight: 700, color: 'var(--accent)' }}>{value}</div>
    </div>
  );
}

// ─── Личная статистика (stats-detail) ────────────────────────────────────────

function PersonalStatsSection({ onOpenChronicle }: { onOpenChronicle?: () => void }) {
  const [game, setGame] = useState<'all' | 'mountain_aul'>('all');
  const [d, setD] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api('/api/me/stats-detail' + (game === 'all' ? '' : `?game=${game}`))
      .then((data: any) => { if (!cancelled) setD(data); })
      .catch(() => {})
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [game]);

  const winrateTrend: number[] = (d?.winrateTrend || []).map((x: any) => Math.round((x.winrate ?? 0) * 1000) / 10);
  const ratingTrend: number[] = (d?.ratingTrend || []).map((x: any) => x.rating ?? 0);
  const roles = d?.favoriteRoles || [];
  const activity: number[] = d?.activityByHour || [];
  const hourLabels = activity.map((_: number, i: number) => (i % 3 === 0 ? String(i) : ''));
  const maxRoleCount = Math.max(1, ...roles.map((r: any) => r.count || 0));
  const hasData = (d?.totalMatches ?? 0) > 0;

  return (
    <div className="lg" style={{ padding: 14, background: 'var(--card-bg)', borderRadius: 'var(--radius)', border: '1px solid var(--card-border)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, gap: 8 }}>
        <div style={{ fontSize: 13, fontWeight: 700 }}>Личная статистика</div>
        {onOpenChronicle && (
          <button onClick={onOpenChronicle} style={{
            padding: '7px 12px', fontSize: 12, fontWeight: 700, cursor: 'pointer',
            background: 'rgba(139,92,246,0.16)', color: '#c4b5fd',
            border: '1px solid rgba(139,92,246,0.55)', borderRadius: 10, whiteSpace: 'nowrap',
          }}>Хроника аула</button>
        )}
      </div>

      <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
        <ChipSmall active={game === 'all'} onClick={() => setGame('all')}>Все игры</ChipSmall>
        <ChipSmall active={game === 'mountain_aul'} onClick={() => setGame('mountain_aul')}>Горный аул</ChipSmall>
      </div>

      {loading && <div style={{ opacity: 0.6, fontSize: 12 }}>Загрузка…</div>}

      {!loading && d && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
            <StatTileSm label="Средняя длительность" value={d.avgDurationMin != null ? `${d.avgDurationMin} мин` : '—'} />
            <StatTileSm label="Медиана" value={d.medianDurationMin != null ? `${d.medianDurationMin} мин` : '—'} />
            <StatTileSm label="Всего матчей" value={d.totalMatches ?? 0} />
            <StatTileSm label="Винрейт" value={Math.round((d.winrate ?? 0) * 100) + '%'} color="#4ade80" />
          </div>

          {!hasData && <div style={{ fontSize: 12, opacity: 0.6 }}>Пока нет матчей — тренды появятся после игр.</div>}

          {hasData && winrateTrend.length >= 2 && (
            <div>
              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>Винрейт по матчам, %</div>
              <AreaChart data={winrateTrend} color="#4ade80" height={110} />
            </div>
          )}

          {hasData && ratingTrend.length >= 2 && (
            <div>
              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>Рейтинг</div>
              <Sparkline data={ratingTrend} color="#f59e0b" height={64} />
            </div>
          )}

          {roles.length > 0 && (
            <div>
              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8 }}>Любимые роли</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {roles.map((r: any, i: number) => {
                  const pct = Math.round(((r.count || 0) / maxRoleCount) * 100);
                  return (
                    <div key={`${r.role}-${i}`} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <span style={{ fontSize: 12, fontWeight: 600, width: 96, flexShrink: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {roleLabel(r.role)}
                      </span>
                      <div style={{ flex: 1, height: 10, borderRadius: 999, background: 'rgba(0,0,0,0.3)', overflow: 'hidden' }}>
                        <div style={{
                          height: '100%', width: `${Math.max(6, pct)}%`, borderRadius: 999,
                          background: 'linear-gradient(90deg, var(--accent, #22d3ee), var(--gradient, #8b5cf6))',
                        }} />
                      </div>
                      <span style={{ fontSize: 12, opacity: 0.6, width: 24, textAlign: 'right' }}>{r.count}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {hasData && activity.some(v => v > 0) && (
            <div>
              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>Активность по часам</div>
              <MiniBarChart data={activity} labels={hourLabels} color="#22d3ee" height={80} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ChipSmall({ active, onClick, children }: { active?: boolean; onClick?: () => void; children: any }) {
  return (
    <button onClick={onClick} style={{
      padding: '6px 12px', borderRadius: 999, fontSize: 12, fontWeight: 700, cursor: 'pointer',
      background: active ? 'linear-gradient(90deg, var(--accent, #22d3ee), var(--gradient, #8b5cf6))' : 'rgba(0,0,0,0.25)',
      color: active ? '#fff' : '#a9b2cc',
      border: `1px solid ${active ? 'transparent' : 'var(--card-border)'}`,
    }}>{children}</button>
  );
}

function StatTileSm({ label, value, color }: { label: string; value: any; color?: string }) {
  return (
    <div style={{ padding: '9px 12px', background: 'rgba(0,0,0,0.22)', borderRadius: 12, border: '1px solid var(--card-border)' }}>
      <div style={{ fontSize: 10, opacity: 0.6 }}>{label}</div>
      <div style={{ fontSize: 16, fontWeight: 800, color: color || 'var(--accent)', marginTop: 3 }}>{value}</div>
    </div>
  );
}

function AuthScreen({ onAuth }: { onAuth: (u: any) => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [nickname, setNickname] = useState('');
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);
  // Секретная комбинация ведущего: 5 быстрых нажатий на логотип открывают экран подключения
  // к серверу — если адрес ноутбука изменился, а вход ещё не выполнен
  const logoTaps = useRef<number[]>([]);
  const onLogoTap = () => {
    const now = Date.now();
    logoTaps.current = logoTaps.current.filter(t => now - t < 2500);
    logoTaps.current.push(now);
    if (logoTaps.current.length >= 5) {
      logoTaps.current = [];
      (window as any).AdygeNative?.showSetup?.();
    }
  };

  async function submit() {
    setErr(''); setLoading(true);
    try {
      const deviceId = getDeviceId();
      const path = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const r = await api(path, { method: 'POST', body: JSON.stringify({ nickname, pin, deviceId }) });
      // Запоминаем устройство: в следующий раз приложение откроется сразу, без ника и ПИНа
      if (r?.remember) localStorage.setItem('adyge_remember', r.remember);
      const me = await api('/api/me');
      onAuth(me.user);
    } catch (e: any) { setErr(e.message || 'Ошибка'); }
    finally { setLoading(false); }
  }

  return (
    <div style={{ maxWidth: 420, margin: '0 auto', padding: 24, minHeight: '100vh', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
      <div onClick={onLogoTap} style={{ width: 150, margin: '0 auto', cursor: 'default' }}>
        <BrandLockup size={150} />
      </div>
      <div className="lg" style={{ display: 'flex', marginBottom: 24, borderRadius: 12, overflow: 'hidden', background: 'var(--card-bg)' }}>
        <button onClick={() => { setMode('login'); setErr(''); }} style={tabStyle(mode === 'login')}>Вход</button>
        <button onClick={() => { setMode('register'); setErr(''); }} style={tabStyle(mode === 'register')}>Регистрация</button>
      </div>
      <label style={{ fontSize: 13, opacity: 0.7 }}>Ник (3–16, буквы/цифры/_)</label>
      <input value={nickname} onChange={e => setNickname(e.target.value)} placeholder="например: Аслан" style={inputStyle} autoCapitalize="off" autoCorrect="off" />
      <label style={{ fontSize: 13, opacity: 0.7, marginTop: 14 }}>ПИН (4 цифры)</label>
      <input value={pin} onChange={e => setPin(e.target.value)} placeholder="••••" type="password" inputMode="numeric" maxLength={4} style={inputStyle} />
      {err && <div style={{ color: '#f87171', marginTop: 12 }}>{err}</div>}
      <button onClick={submit} disabled={loading || !nickname || pin.length < 4}
        style={{ ...btn('primary'), marginTop: 22, width: '100%', padding: 15, fontSize: 16, opacity: (!nickname || pin.length < 4) ? 0.5 : 1 }}>
        {loading ? '…' : mode === 'login' ? 'Войти' : 'Создать аккаунт'}
      </button>
    </div>
  );
}

/** Заявка на смену ника: игрок вводит новый ник, ведущий рассматривает её в админке */
function NicknameChangeModal({ current, onClose, onSent }: { current: string; onClose: () => void; onSent: () => void }) {
  const [value, setValue] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const inputStyle: React.CSSProperties = {
    width: '100%', padding: '12px 14px', borderRadius: 12, fontSize: 16, boxSizing: 'border-box',
    background: 'rgba(0,0,0,0.25)', border: '1px solid var(--card-border)', color: 'var(--text)', outline: 'none',
  };
  const valid = /^[\p{L}\p{N}_]+$/u.test(value.trim()) && value.trim().length >= 3 && value.trim().length <= 16;

  async function submit() {
    setErr(''); setBusy(true);
    try {
      await api('/api/me/nickname/request', { method: 'POST', body: JSON.stringify({ newNickname: value.trim() }) });
      onSent();
    } catch (e: any) { setErr(e.message || 'Не удалось отправить заявку'); }
    finally { setBusy(false); }
  }

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 50000, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      <div className="lg" onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 380, padding: 22, borderRadius: 18, background: 'var(--card-bg)', border: '1px solid var(--card-border)', boxShadow: '0 20px 60px rgba(0,0,0,0.5)' }}>
        <div style={{ fontSize: 20, fontWeight: 800, marginBottom: 4 }}>Сменить ник</div>
        <div style={{ fontSize: 13, opacity: 0.7, marginBottom: 16 }}>Сейчас: <b>{current}</b>. Новый ник рассмотрит ведущий — обычно это занимает пару минут.</div>
        <label style={{ fontSize: 13, opacity: 0.7 }}>Новый ник (3–16 символов: буквы, цифры, _)</label>
        <input value={value} onChange={e => { setValue(e.target.value); setErr(''); }} maxLength={16} autoCapitalize="off" autoCorrect="off" placeholder="например: Аслан" style={{ ...inputStyle, marginTop: 6 }} />
        {err && <div role="alert" style={{ color: '#f87171', marginTop: 10, fontSize: 13 }}>{err}</div>}
        <div style={{ display: 'flex', gap: 10, marginTop: 20 }}>
          <button onClick={onClose} style={{ ...btn('ghost'), flex: 1, padding: '12px 14px', fontSize: 14 }}>Отмена</button>
          <button onClick={submit} disabled={!valid || busy} style={{ ...btn('primary'), flex: 1, opacity: !valid || busy ? 0.5 : 1 }}>
            {busy ? '…' : 'Отправить заявку'}
          </button>
        </div>
      </div>
    </div>
  );
}

function EmoteBar({ onEmote, emojis }: { onEmote: (e: string) => void; emojis: string[] }) {
  return (
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      {emojis.map(e => (
        <button className="lg" key={e} onClick={() => onEmote(e)} style={{
          padding: '8px 12px', fontSize: 22, background: 'var(--card-bg)',
          border: '1px solid var(--card-border)', borderRadius: 12, color: '#fff', cursor: 'pointer',
        }}>{e}</button>
      ))}
    </div>
  );
}

function LobbyScreen({ room, onLeave, onEmote, emojis, onOpenGuides, onOpenTanks, myUserId, onTeam }: any) {
  const [showEmotes, setShowEmotes] = useState(false);
  const isAul = room.gameModuleId === 'mountain_aul';

  return (
    <div style={{ padding: 16, minHeight: '100vh', display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <div style={{ fontSize: 12, opacity: 0.6 }}>Комната {room.joinCode}</div>
          <div style={{ fontSize: 22, fontWeight: 800 }}>{room.gameName}</div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button onClick={() => setShowEmotes(!showEmotes)} style={btn('ghost')}>😀</button>
          <button onClick={onLeave} style={btn('ghost')}>Выйти</button>
        </div>
      </div>
      {showEmotes && <EmoteBar emojis={emojis} onEmote={(e) => { onEmote(e); setShowEmotes(false); }} />}

      <CollectiveCaseBar roomId={room.id} />

      {isAul && (() => {
        const s = room.settings || {};
        const rp = previewAulRoles(room.players.length, s);
        return (
          <div style={{ padding: 16, background: 'linear-gradient(145deg, #12172e, #1a1230)', borderRadius: 'var(--radius)', border: '1px solid #a855f766', boxShadow: '0 0 24px rgba(168,85,247,0.15)' }}>
            <div style={{ fontSize: 12, fontWeight: 800, color: '#a855f7', letterSpacing: 1, marginBottom: 10 }}>
              🎭 РАСПРЕДЕЛЕНИЕ РОЛЕЙ (предпросмотр)
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 13 }}>
              <div style={{ padding: 8, borderRadius: 8, background: 'rgba(239,68,68,0.12)', border: '1px solid #ef444455' }}>
                🌑 Альмастов: <b>{rp.mafia}</b>
              </div>
              <div style={{ padding: 8, borderRadius: 8, background: 'rgba(96,165,250,0.12)', border: '1px solid #60a5fa55' }}>
                🔍 Следопыт: <b>{rp.commissar}</b>
              </div>
              <div style={{ padding: 8, borderRadius: 8, background: 'rgba(74,222,128,0.12)', border: '1px solid #4ade8055' }}>
                💊 Лекарь: <b>{rp.doctor}</b>
              </div>
              <div style={{ padding: 8, borderRadius: 8, background: 'rgba(236,72,153,0.12)', border: '1px solid #ec489955' }}>
                🎭 Заговорщик: <b>{rp.mistress}</b>
              </div>
              <div style={{ gridColumn: 'span 2', padding: 8, borderRadius: 8, background: 'rgba(148,163,184,0.12)', border: '1px solid #94a3b855' }}>
                🏔 Простых горцев: <b>{rp.civilians}</b>
              </div>
            </div>
            <div style={{ fontSize: 11, opacity: 0.7, marginTop: 10, lineHeight: 1.6 }}>
              🌙 Ночь: {s.nightSeconds ?? 45}с · ☀️ Утро: {s.morningSeconds ?? 15}с · 💬 День: {s.daySeconds ?? 120}с · 🗳 Голосование: {s.votingSeconds ?? 30}с
            </div>
          </div>
        );
      })()}

      {/* Шахматы: контроль времени, вариант, игроки и цвета */}
      {room.gameModuleId === 'chess' && <ChessLobbyCard room={room} />}
      {room.gameModuleId === 'checkers' && <CheckersLobbyCard room={room} />}
      {room.gameModuleId === 'tanks' && <TanksLobbyCard room={room} onOpenGarage={onOpenTanks} myUserId={myUserId} onTeam={onTeam} />}

      <div className="lg" style={{ padding: 14, background: 'var(--card-bg)', borderRadius: 'var(--radius)', border: '1px solid var(--card-border)' }}>
        <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 10 }}>Игроки ({room.players.length})</div>
        {room.players.map((p: any) => (
          <div key={p.userId} style={{
            padding: '8px 0', borderBottom: '1px solid var(--card-border)',
            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {p.avatarUrl ? (
                <img src={resolveAssetUrl(p.avatarUrl) || ''} alt="" style={{ width: 24, height: 24, borderRadius: '50%', objectFit: 'cover' }} />
              ) : p.avatarEmoji ? (
                <span style={{ fontSize: 20 }}>{p.avatarEmoji}</span>
              ) : (
                <span style={{ fontSize: 18 }}>👤</span>
              )}
              <span>{p.nickname}</span>
              {p.titleName && (
                <span style={{ fontSize: 10, padding: '2px 6px', borderRadius: 4, background: '#1e2648', color: p.titleColor || '#facc15' }}>
                  {p.titleName}
                </span>
              )}
              {p.isModerator && <span style={{ fontSize: 12, color: 'var(--accent)' }}>⚙</span>}
            </div>
            <span style={{ fontSize: 11, opacity: 0.6 }}>{p.online ? '● online' : 'offline'}</span>
          </div>
        ))}
      </div>
      <div className="lg" style={{ padding: 14, background: 'var(--card-bg)', borderRadius: 'var(--radius)', textAlign: 'center', border: '1px solid var(--card-border)' }}>
        <div style={{ fontSize: 15, fontWeight: 700 }}>Ожидание старта матча…</div>
        <div style={{ fontSize: 12, opacity: 0.6, marginTop: 6 }}>Старт — из админки</div>
      </div>

      {/* Как играть? — гайд по текущей игре */}
      <button
        onClick={onOpenGuides}
        style={{
          width: '100%', padding: 16, fontSize: 15, fontWeight: 800,
          background: 'linear-gradient(90deg, #8b5cf6, #6d28d9)', color: '#fff',
          border: 'none', borderRadius: 14, cursor: 'pointer',
          boxShadow: '0 6px 20px rgba(139,92,246,0.35)',
        }}
      >
        📖 Как играть? Правила и роли
      </button>
    </div>
  );
}

function GameScreen({ room, priv, myUserId, onAction, onInput, onMod, onEmote, emojis, onBet, onPredict, balance, pub, lastEvent }: any) {
  // Танки: телефон — джойстик; вход уходит в сокет 20 раз в секунду, состояние — из ленты
  // во всех играх работает кнопка реакции (😀 в шапке): реакция уходит в комнату и показывается на ТВ
  const emote = { onEmote, emojis };
  if (room.gameModuleId === 'tanks') {
    return <TanksPhone myUserId={myUserId} send={onInput} {...emote} />;
  }
  if (room.gameModuleId === 'mountain_aul') {
    return <MountainAulPhone room={room} priv={priv} myUserId={myUserId} onAction={onAction} onBet={onBet} onPredict={onPredict} balance={balance} {...emote} />;
  }
  // Шахматы: доска, часы и история — в публичном состоянии (pub), мои права — в priv
  if (room.gameModuleId === 'chess') {
    return <ChessPhone room={room} priv={priv} myUserId={myUserId} onAction={onAction} lastEvent={lastEvent} pub={pub} {...emote} />;
  }
  if (room.gameModuleId === 'checkers') {
    return <CheckersPhone room={room} priv={priv} myUserId={myUserId} onAction={onAction} lastEvent={lastEvent} pub={pub} {...emote} />;
  }

  const [showMod, setShowMod] = useState(false);
  const [showEmotes, setShowEmotes] = useState(false);
  const [kickId, setKickId] = useState('');
  const [extendSec, setExtendSec] = useState('30');
  const me = room.players.find((p: any) => p.userId === myUserId);
  const isMod = !!me?.isModerator;

  return (
    <div style={{ padding: 16, minHeight: '100vh', display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ fontSize: 18, fontWeight: 800 }}>{room.gameName}</div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button onClick={() => setShowEmotes(!showEmotes)} style={btn('ghost')}>😀</button>
          {isMod && <button onClick={() => setShowMod(!showMod)} style={btn('ghost')}>⚙</button>}
        </div>
      </div>

      {showEmotes && <EmoteBar emojis={emojis} onEmote={(e) => { onEmote(e); setShowEmotes(false); }} />}

      {showMod && (
        <div className="lg" style={{ padding: 14, background: 'var(--card-bg)', borderRadius: 12, border: '1px solid var(--accent)' }}>
          <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 10, color: 'var(--accent)' }}>Панель модератора</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
            <button onClick={() => onMod('pause')} style={sBtn}>⏸ Пауза</button>
            <button onClick={() => onMod('resume')} style={sBtn}>▶ Продолжить</button>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 10 }}>
            <input value={extendSec} onChange={e => setExtendSec(e.target.value.replace(/\D/g, ''))}
              style={{ width: 70, padding: 8, background: 'var(--bg-input)', color: 'var(--text)', border: '1px solid var(--card-border)', borderRadius: 6 }} />
            <button onClick={() => onMod('extend_timer', { seconds: parseInt(extendSec, 10) || 30 })} style={sBtn}>Продлить таймер</button>
          </div>
          <button onClick={async () => { if (await confirmDialog('Закрыть комнату?')) onMod('close_room'); }}
            style={{ ...sBtn, background: '#7f1d1d', color: '#fff' }}>Закрыть</button>
        </div>
      )}

      <CollectiveCaseBar roomId={room.id} />

      {priv && (
        <div className="lg" style={{ padding: 18, background: 'var(--card-bg)', borderRadius: 'var(--radius)', textAlign: 'center', border: '1px solid var(--card-border)' }}>
          <div style={{ fontSize: 12, opacity: 0.6 }}>Твоя тайна</div>
          <div style={{ fontSize: 72, margin: '8px 0' }}>{priv.mySecret || '—'}</div>
          <div style={{ fontSize: 14, opacity: 0.75 }}>Очки: <b style={{ color: 'var(--accent)' }}>{priv.myScore}</b></div>
        </div>
      )}

      <div className="lg" style={{ padding: 14, background: 'var(--card-bg)', borderRadius: 'var(--radius)', border: '1px solid var(--card-border)', flex: 1 }}>
        <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 10 }}>Игровое поле</div>
        {room.players.map((p: any) => (
          <div key={p.userId} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', alignItems: 'center' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              {p.avatarUrl ? <img src={resolveAssetUrl(p.avatarUrl) || ''} alt="" style={{ width: 22, height: 22, borderRadius: '50%', objectFit: 'cover' }} /> :
                p.avatarEmoji ? <span style={{ fontSize: 18 }}>{p.avatarEmoji}</span> :
                <span style={{ fontSize: 16 }}>👤</span>}
              <span>{p.nickname}</span>
            </div>
          </div>
        ))}
      </div>

      <button onClick={() => onAction('move', { delta: 1 })} disabled={!priv?.isMyTurn}
        style={{ ...btn('primary'), padding: 22, fontSize: 20, opacity: priv?.isMyTurn ? 1 : 0.4 }}>
        {priv?.isMyTurn ? 'Сделать ход (+1)' : 'Не твой ход'}
      </button>
    </div>
  );
}

function FinishedScreen({ results, room, onBack, onRematch }: any) {
  // Итоги матчей приходят в порядке мест; ники берём из состояния комнаты
  const nickOf = (userId: number): string => {
    const p = (room?.players || []).find((x: any) => x.userId === userId);
    return p?.nickname || `Игрок ${userId}`;
  };
  const rows = [...(results || [])].sort((a: any, b: any) => (a.place || 99) - (b.place || 99));
  // Ничья: сервер помечает результаты флагом draw (обоим place = 1); на старый сервер
  // ориентируемся по совпадению первого места у двух игроков
  const isDraw = rows.some((r: any) => r?.draw === true) || (rows.length === 2 && rows.every((r: any) => r?.place === 1));
  const isChess = room?.gameModuleId === 'chess';
  const isCheckers = room?.gameModuleId === 'checkers';
  const isDuel = isDuelModule(room?.gameModuleId);
  const reasonText = isDuel ? (rows.find((r: any) => r?.stats?.reasonText)?.stats?.reasonText ?? null) : null;
  return (
    <div style={{ padding: 16, minHeight: '100vh', display: 'flex', flexDirection: 'column', gap: 16 }}>
      <h1 style={{ fontSize: 26, textAlign: 'center', fontWeight: 800, marginBottom: 0 }}>
        {isDraw && rows.length <= 2 ? 'Ничья' : 'Матч завершён'}
      </h1>
      {reasonText && (
        <div style={{ textAlign: 'center', fontSize: 15, opacity: 0.75, marginTop: -8 }}>
          {isDraw ? 'Партия завершилась вничью' : 'Партия завершилась'} · {reasonText}
        </div>
      )}
      <div className="lg" style={{ padding: 14, background: 'var(--card-bg)', borderRadius: 'var(--radius)', border: '1px solid var(--card-border)' }}>
        {rows.length === 0 && <div style={{ textAlign: 'center', opacity: 0.7, fontSize: 14 }}>Итоги боя — на общем экране</div>}
        {rows.map((r: any, i: number) => (
          <div key={r.userId} style={{
            display: 'flex', alignItems: 'center', gap: 10,
            padding: '9px 0', borderBottom: i < rows.length - 1 ? '1px solid var(--card-border)' : 'none',
          }}>
            <span style={{ fontWeight: 900, minWidth: isDraw ? 56 : 30, color: r.place === 1 && !isDraw ? 'var(--accent)' : isDraw ? '#fbbf24' : undefined }}>
              {isDraw ? 'Ничья' : `#${r.place}`}
            </span>
            {isChess && (r.stats?.color === 'w' || r.stats?.color === 'b') && (
              <span aria-label={r.stats.color === 'w' ? 'белые' : 'чёрные'} style={{
                width: 14, height: 14, borderRadius: 3, flexShrink: 0, display: 'inline-block',
                background: r.stats.color === 'w' ? '#f3e9d2' : '#1f2937',
                border: `1px solid ${r.stats.color === 'w' ? '#9c8358' : '#000'}`,
              }} />
            )}
            {isCheckers && (r.stats?.color === 'w' || r.stats?.color === 'b') && (
              <CheckersDisc piece={r.stats.color === 'w' ? 'w' : 'b'} />
            )}
            <span style={{ flex: 1, fontWeight: 700 }}>{nickOf(r.userId)}</span>
            {room?.gameModuleId === 'tanks' && r.stats?.kills != null && (
              <span style={{ opacity: 0.65, fontSize: 13, marginRight: 8 }}>{r.stats.kills} уничтожено · {r.stats.damage} урона</span>
            )}
            <span style={{ color: 'var(--accent)' }}>{fmtPoints(r.score)}</span>
          </div>
        ))}
      </div>
      {onRematch && (
        <button onClick={onRematch} style={{ ...btn('primary'), padding: 18, fontSize: 17 }}>
          Реванш — сыграть ещё раз
        </button>
      )}
      <button onClick={onBack} style={{ ...btn('ghost'), padding: 16, fontSize: 15 }}>На главную</button>
    </div>
  );
}

const inputStyle: CSSProperties = {
  width: '100%', padding: 14, fontSize: 15, marginTop: 8,
  background: 'var(--bg-input, #0a0e1f)', color: 'var(--text, #e8ecf5)',
  border: '1px solid var(--card-border, #242b52)', borderRadius: 12, outline: 'none',
};

function btn(kind: 'primary' | 'ghost'): CSSProperties {
  if (kind === 'primary') return {
    padding: '12px 22px', fontSize: 15, fontWeight: 700,
    background: 'linear-gradient(90deg, var(--accent, #22d3ee), var(--gradient, #8b5cf6))',
    color: '#fff', border: 'none', borderRadius: 12, cursor: 'pointer',
    boxShadow: '0 6px 20px rgba(34,211,238,0.3)',
  };
  return {
    padding: '8px 14px', fontSize: 13,
    background: 'transparent', color: 'var(--text, #e8ecf5)',
    border: '1px solid var(--card-border, #242b52)', borderRadius: 10, cursor: 'pointer',
  };
}

function tabStyle(active: boolean): CSSProperties {
  return {
    flex: 1, padding: 13, fontSize: 14, fontWeight: 700,
    background: active ? 'linear-gradient(90deg,#22d3ee,#8b5cf6)' : 'transparent',
    color: active ? '#fff' : '#a9b2cc',
    border: 'none', cursor: 'pointer',
  };
}

const sBtn: CSSProperties = {
  padding: '8px 12px', fontSize: 12, fontWeight: 700,
  background: '#22d3ee', color: '#070912', border: 'none', borderRadius: 7, cursor: 'pointer',
};