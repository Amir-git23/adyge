/**
 * «Танки» на телефоне: экран управления (два джойстика: ход и прицел с огнём), карточка в лобби
 * и гараж (машины, улучшения, выбор). Поле боя — на ТВ; здесь только своё состояние
 * (HP, перезарядка, возрождение) и таблица. Изменения входа уходят в сокет сразу (до 60 раз в секунду).
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { api } from './api';
import { toast } from './components/Toast';
import { tanksFeed } from './tanksFeed';
import { cardCss } from './screens/ui';
import {
  TANK_CATALOG, CLASS_NAMES, ABILITIES, abilityOfTank, abilityOfClass, UPGRADE_LINES, UPGRADE_MAX_LEVEL, tankPower, effectiveStats, type TankStats, type Upgrades, type UpgradeLine, type CamoSpec, type CamoPattern,
} from '../../../games/tanks/catalog';
import { POWERUP_INFO, WEATHER, MAPS, GAME_MODES, resolveTeams, parseTeamPrefs, matchParticipants, BOT_MAX, type TanksEvent } from '../../../games/tanks/engine';
import { ReactionButton } from './components/Emotes';
import { drawMapPreview, mapSummary } from '../../../shared/src/tanks/mapPreview';
import { paintTankPortrait, tankDesign, drawCamoOverlay, CAMO_PATTERN_LABELS } from '../../../shared/src/tanks/models';

const FFA_COLORS = ['#38bdf8', '#f472b6', '#facc15', '#4ade80', '#fb923c', '#a78bfa', '#f87171', '#2dd4bf'];
const VIBRATE = (p: number | number[]) => { try { navigator.vibrate?.(p); } catch { /* не поддерживается */ } };
const MODE_NAMES: Record<string, string> = { ffa: 'Каждый за себя', teams: 'Команды' };
const UPGRADES_MODE_NAMES: Record<string, string> = { full: 'Улучшения учитываются', cap2: 'Улучшения не выше 2-го уровня', off: 'Только навык — без улучшений' };
const WEATHER_LABEL = (w: string) => (WEATHER as any)[w]?.label || '';

// ─── Виртуальный джойстик ───────────────────────────────────────────────────────
// Мемоизирован: экран перерисовывается ~10 раз в секунду (HP, перезарядка), а джойстик — только при касании.

const Stick = memo(function Stick({ label, color, onChange, size = 120, ring, threshold, onRing }: { label: string; color: string; onChange: (x: number, y: number, active: boolean) => void; size?: number; ring?: number; threshold?: number; onRing?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const knobRef = useRef<HTMLDivElement | null>(null);
  // геометрия джойстика кэшируется на время касания: getBoundingClientRect на каждом движении пальца не нужен
  const rectRef = useRef<{ cx: number; cy: number; max: number } | null>(null);
  const active = useRef<number | null>(null);
  const cb = useRef(onChange); cb.current = onChange;
  const measure = () => {
    const el = ref.current; if (!el) return null;
    const r = el.getBoundingClientRect();
    return (rectRef.current = { cx: r.left + r.width / 2, cy: r.top + r.height / 2, max: r.width / 2 - 26 });
  };
  const update = (ev: React.PointerEvent) => {
    const g = rectRef.current || measure(); if (!g) return;
    let dx = ev.clientX - g.cx, dy = ev.clientY - g.cy;
    const max = g.max, len = Math.hypot(dx, dy);
    if (len > max) { dx = dx / len * max; dy = dy / len * max; }
    // ручка двигается через стиль напрямую — без setState на каждом пикселе движения
    const k = knobRef.current;
    if (k) k.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    cb.current(dx / max, dy / max, true);
  };
  const release = (id: number) => {
    if (active.current !== id) return;
    active.current = null;
    const k = knobRef.current;
    if (k) k.style.transform = 'translate(-50%, -50%)';
    cb.current(0, 0, false);
  };
  return (
    <div ref={ref} role="application" aria-label={label}
      onPointerDown={e => { active.current = e.pointerId; rectRef.current = null; (e.target as HTMLElement).setPointerCapture?.(e.pointerId); update(e); }}
      onPointerMove={e => { if (active.current === e.pointerId) update(e); }}
      onPointerUp={e => release(e.pointerId)}
      onPointerCancel={() => release(active.current ?? -1)}
      style={{
        width: size, height: size, borderRadius: '50%', position: 'relative', touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none',
        background: 'rgba(10,14,22,0.55)', border: `2px solid ${color}88`,
        boxShadow: `inset 0 0 30px ${color}22, 0 6px 20px rgba(0,0,0,0.4)`,
      }}>
      {threshold != null && <div style={{ position: 'absolute', left: '50%', top: '50%', width: `${threshold * 200}%`, height: `${threshold * 200}%`, transform: 'translate(-50%, -50%)', borderRadius: '50%', border: '2px dashed rgba(255,255,255,0.25)', pointerEvents: 'none' }} />}
      {ring != null && (
        <svg viewBox="0 0 100 100" style={{ position: 'absolute', inset: -4, width: 'calc(100% + 8px)', height: 'calc(100% + 8px)', transform: 'rotate(-90deg)', pointerEvents: 'none' }} aria-hidden>
          <circle cx="50" cy="50" r="47" fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="5" />
          <circle cx="50" cy="50" r="47" fill="none" stroke={ring >= 1 ? '#4ade80' : '#fbbf24'} strokeWidth="5" strokeDasharray={`${Math.max(0, Math.min(1, ring)) * 295.3} 295.3`} strokeLinecap="round" style={{ transition: 'stroke-dasharray 60ms linear' }} />
        </svg>
      )}
      <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: `${color}66`, fontWeight: 800, fontSize: 10, letterSpacing: 1, pointerEvents: 'none' }}>
        {onRing || label.toUpperCase()}
      </div>
      <div ref={knobRef} data-knob style={{
        position: 'absolute', left: '50%', top: '50%', width: 52, height: 52, borderRadius: '50%', pointerEvents: 'none', willChange: 'transform',
        transform: 'translate(-50%, -50%)',
        background: `radial-gradient(circle at 35% 35%, ${color}, ${color}aa 60%, #0b1220)`, border: '2px solid rgba(255,255,255,0.5)',
        boxShadow: `0 4px 14px ${color}66, inset 0 2px 4px rgba(255,255,255,0.4)`, transition: 'transform 120ms ease-out',
      }} />
    </div>
  );
});

// ─── Экран управления ───────────────────────────────────────────────────────────
// Горизонтальная ориентация, минимум отрисовки: джойстики, своё состояние и кнопки действий.
// Поле боя — на ТВ; мини-карт и таблиц здесь нет — телефон только шлёт намерение и показывает HP/перезарядку.

/** карточки HUD — без «жидкого стекла» (backdrop-filterblur на телефоне дорог) */
const HUD: CSSProperties = { background: 'rgba(10,14,22,0.74)', border: '1px solid rgba(255,255,255,0.12)', boxShadow: '0 4px 14px rgba(0,0,0,0.35)' };
type Input = { move: { x: number; y: number }; aim: number | null; fire: boolean; ability: boolean; drop: 'mine' | 'smoke' | null; ammo: 'std' | 'ap' | 'he' };
const EMPTY_INPUT = (u: Input) => ({ move: { x: u.move.x, y: u.move.y }, aim: u.aim, fire: u.fire, ability: u.ability, drop: u.drop, ammo: u.ammo });

export function TanksPhone({ myUserId, send, onEmote, emojis }: { myUserId: number; send: (input: unknown) => void; onEmote?: (e: string) => void; emojis?: string[] }) {
  const priv = useSyncExternalStore(tanksFeed.subscribePriv, tanksFeed.getPriv);
  const input = useRef<Input>({ move: { x: 0, y: 0 }, aim: null, fire: false, ability: false, drop: null, ammo: 'std' });
  const sendRef = useRef(send); sendRef.current = send;
  const lastSend = useRef(0);
  // изменение управления уходит сразу, но не чаще 60 раз в секунду (лимит сервера) — джойстик и огонь без задержки;
  // отпускание и нажатия кнопок — всегда без троттлинга: остановка машины и способность не должны ждать следующего слота
  const sendNow = () => { lastSend.current = performance.now(); sendRef.current(EMPTY_INPUT(input.current)); };
  const flush = () => { if (performance.now() - lastSend.current >= 16) sendNow(); };
  const [lastKill, setLastKill] = useState<{ text: string; at: number } | null>(null);
  const [hits, setHits] = useState<Array<{ id: number; angle: number; at: number }>>([]);
  const [log, setLog] = useState<Array<{ id: number; text: string; color?: string }>>([]);
  const [portrait, setPortrait] = useState(false);

  // ориентация: в портрете — просьба повернуть; при первом касании пробуем закрепить альбомный режим.
  // Состояние меняется только при смене ориентации — повороты экрана не перерисовывают интерфейс лишний раз
  useEffect(() => {
    const check = () => { const p = window.innerHeight > window.innerWidth * 1.02; setPortrait(prev => (prev === p ? prev : p)); };
    check();
    window.addEventListener('resize', check); window.addEventListener('orientationchange', check);
    return () => { window.removeEventListener('resize', check); window.removeEventListener('orientationchange', check); };
  }, []);
  const lockLandscape = () => {
    (async () => {
      try {
        const el = document.documentElement as any;
        if (!document.fullscreenElement && el.requestFullscreen) await el.requestFullscreen();
      } catch { /* полноэкранный режим не обязателен */ }
      try { await (screen.orientation as any).lock?.('landscape'); } catch { /* WebView без lock — покажем подсказку */ }
    })();
  };

  // удерживаемые команды (джойстик, огонь) сервер помнит сам — достаточно напоминать о них, пока палец замер
  // (не чаще 20 раз в секунду и только если ничего не отправлялось последние 50 мс): так телефон не упирается
  // в лимит 60 сообщений/с, и ни одно нажатие не теряется. Без напоминания сервер гасит вход через секунду
  useEffect(() => {
    const id = setInterval(() => { if (performance.now() - lastSend.current >= 50) sendNow(); }, 50);
    return () => { clearInterval(id); sendRef.current(EMPTY_INPUT({ move: { x: 0, y: 0 }, aim: null, fire: false, ability: false, drop: null, ammo: input.current.ammo })); };
  }, []);

  // события: вибрация, свои попадания и убийства
  useEffect(() => {
    const id = setInterval(() => {
      const evs = tanksFeed.drain();
      if (!evs.length) return;
      const my = tanksFeed.getPriv()?.tank;
      for (const ev of evs) {
        if (ev.type === 'barrage:warn') {
          // предупреждение слышат все: в зоне — сильная вибрация и команда уходить
          const me = tanksFeed.getPriv()?.tank;
          const inside = me && (ev as any).spots?.some((z: any) => Math.hypot(z.x - me.x, z.y - me.y) <= z.r + 10);
          VIBRATE(inside ? [40, 60, 40, 60, 40] : 30);
          setLog(l => [...l.slice(-2), { id: Date.now() + Math.random(), text: inside ? '💣 Вы под обстрелом — уходите из круга!' : '💣 Миномётный обстрел — вне красных кругов', color: '#f87171' }]);
        }
        else if (ev.type === 'barrage:boom') { const me = tanksFeed.getPriv()?.tank; if (me && Math.hypot((ev as any).x - me.x, (ev as any).y - me.y) < 420) VIBRATE(25); }
        else if (ev.type === 'fire' && ev.ownerId === myUserId) VIBRATE(15);
        else if (ev.type === 'hit' && ev.targetId === myUserId) {
          VIBRATE(60);
          if (my) setHits(h => [...h.slice(-5), { id: Date.now() + Math.random(), angle: Math.atan2(ev.y - my.y, ev.x - my.x), at: Date.now() }]);
          if (ev.ricochet) setLog(l => [...l.slice(-2), { id: Date.now() + Math.random(), text: 'Рикошет! Лобовая плита отбила снаряд', color: '#a5f3fc' }]);
          else if (ev.zone === 'rear') setLog(l => [...l.slice(-2), { id: Date.now() + Math.random(), text: 'Попадание в корму — берегите тыл!', color: '#fb7185' }]);
        }
        else if (ev.type === 'hit' && ev.ownerId === myUserId) VIBRATE(10);
        else if (ev.type === 'ability' && ev.userId === myUserId) { VIBRATE(35); const ab = ABILITIES[ev.kind as keyof typeof ABILITIES]; setLog(l => [...l.slice(-2), { id: Date.now() + Math.random(), text: `${ab?.icon || ''} ${ab?.name || 'Способность'}`, color: '#fbbf24' }]); }
        else if (ev.type === 'turret:capture' && ev.ownerId === myUserId) { VIBRATE([30, 40, 60]); setLog(l => [...l.slice(-2), { id: Date.now() + Math.random(), text: '◉ Турель ваша', color: '#34d399' }]); }
        else if (ev.type === 'powerup:pick' && ev.userId === myUserId) setLog(l => [...l.slice(-2), { id: Date.now() + Math.random(), text: POWERUP_INFO[ev.kind]?.label || ev.kind, color: POWERUP_INFO[ev.kind]?.color }]);
        else if (ev.type === 'kill') {
          setLog(l => [...l.slice(-2), { id: Date.now() + Math.random(), text: ev.killerName && ev.killerId !== ev.victimId ? `${ev.killerName} ✕ ${ev.victimName}` : `${ev.victimName} — подорван`, color: ev.killerId === myUserId || ev.victimId === myUserId ? '#fbbf24' : undefined }]);
          if (ev.killerId === myUserId && ev.victimId !== myUserId) { VIBRATE([40, 40, 80]); setLastKill({ text: `Вы уничтожили: ${ev.victimName}`, at: Date.now() }); }
          else if (ev.victimId === myUserId) { VIBRATE(200); setLastKill({ text: ev.killerName ? `Вас уничтожил: ${ev.killerName}` : 'Вы подорвались', at: Date.now() }); }
        }
      }
    }, 60);
    return () => clearInterval(id);
  }, [myUserId]);

  const tank = priv?.tank;
  const status = priv?.status;
  const hp = tank?.hp ?? 0, maxHp = tank?.maxHp || 1;
  const reloadFrac = tank ? (tank.reloadTotal ? 1 - Math.min(1, tank.reload / tank.reloadTotal) : 1) : 0;
  const mode = priv?.mode || 'ffa';
  const def = tank ? TANK_CATALOG.find(t => t.id === tank.tankId) : null;
  const now = priv?.elapsed ?? 0;
  const left = (until?: number) => (until && until > now ? until - now : 0);
  const shieldLeft = left(tank?.shield), boostLeft = left(tank?.boost), guardLeft = left(tank?.guard), rageLeft = left(tank?.rage), fastLeft = left(tank?.fastReload), sniperLeft = left(tank?.sniper);
  const ab = tank?.ability;
  const ammo = tank?.ammo || { sel: 'std', ap: 0, he: 0 };
  const ammoName = ammo.sel === 'ap' ? 'бронебойные' : ammo.sel === 'he' ? 'фугасные' : 'обычные';
  const chips: Array<{ color: string; text: string }> = [];
  if (shieldLeft > 0) chips.push({ color: '#7dd3fc', text: `🛡 ${shieldLeft.toFixed(1)}` });
  if (guardLeft > 0) chips.push({ color: '#f59e0b', text: `⬡ щит ${guardLeft.toFixed(1)}` });
  if (rageLeft > 0) chips.push({ color: '#ef4444', text: `🔥 ярость ${rageLeft.toFixed(1)}` });
  if (fastLeft > 0) chips.push({ color: '#c084fc', text: `⚡ адреналин ${fastLeft.toFixed(1)}` });
  if (boostLeft > 0) chips.push({ color: '#facc15', text: `⚡ ускорение ${boostLeft.toFixed(1)}` });
  if (sniperLeft > 0) chips.push({ color: '#fde68a', text: '◎ снайперский' });
  if (ammo.sel !== 'std') chips.push({ color: ammo.sel === 'ap' ? '#a5f3fc' : '#fb923c', text: `${ammo.sel === 'ap' ? 'бронебойные' : 'фугасные'} ×${ammo[ammo.sel]}` });
  // драма матча: серия, финальная минута ×2, внезапная смерть, владение точкой
  const streak = tank?.streak ?? 0;
  if (streak >= 3) chips.push({ color: streak >= 5 ? '#fb923c' : '#facc15', text: `🔥 ${streak} подряд` });
  // ЭМИ врага, залп «Вулкана» под гусеницами и ракета на хвосте
  if ((tank?.ability?.jam ?? 0) > 0) chips.push({ color: '#38bdf8', text: `⛔ ЭМИ: орудие отключено ${(tank!.ability!.jam as number).toFixed(1)}` });
  if (priv?.incoming) chips.push({ color: '#f87171', text: '🚀 за вами ракета — дым!' });
  if (priv?.mortars?.length && tank && priv.mortars.some((m: any) => Math.hypot(m.x - tank.x, m.y - tank.y) <= 90)) chips.push({ color: '#fb923c', text: '💥 залп — уходите из круга!' });
  // миномётный обстрел: если моя машина в отмеченной зоне — срочно уходить
  if (priv?.barrage?.length && tank) {
    const inSpot = priv.barrage.find((b: any) => Math.hypot(b.x - tank.x, b.y - tank.y) <= b.r + 10);
    if (inSpot) chips.push({ color: '#f87171', text: `💣 обстрел через ${inSpot.in.toFixed(1)} — уходите!` });
  }
  if (priv?.suddenDeath) chips.push({ color: '#f87171', text: '☠️ смерть решает' });
  else if (priv?.finalMinute) chips.push({ color: '#fb923c', text: '⏱ фраги ×2' });
  // чья сторона держит точку/зону: 'вы', команда или соперник
  const sideName = (h: string | null | undefined) => {
    const mine = h === `p:${tank?.id}` || (mode === 'teams' && h === `team:${tank?.team}`);
    return { mine, text: !h ? 'никто' : h === 'team:red' ? 'красные' : h === 'team:blue' ? 'синие' : mine ? 'вы' : 'соперник' };
  };
  if (priv?.control) {
    const h = priv.control.holder as string | null;
    const w = sideName(h);
    chips.push({ color: !h ? '#e2e8f0' : w.mine ? '#4ade80' : '#f87171', text: `◉ точка: ${w.text}${Math.floor(tank?.points ?? 0) ? ` · ${Math.floor(tank?.points ?? 0)}` : ''}` });
  }
  // «Царь горы»: зона и очки до порога; «Захват флага»: кто чей флаг несёт; «Звенья»: запас возрождений
  if (priv?.hill) {
    const w = sideName(priv.hill.holder as string | null);
    const pts = Math.floor((priv.board || []).filter((b: any) => mode === 'teams' && tank ? b.team === tank.team : b.id === tank?.id).reduce((sum: number, b: any) => sum + (b.pts || 0), 0));
    chips.push({ color: priv.hill.holder ? (w.mine ? '#4ade80' : '#f87171') : '#fde68a', text: `⛰ зона: ${w.text} · ${pts}/${priv.hill.target}${priv.hill.nextIn <= 5 ? ' · скоро переезд' : ''}` });
  }
  if (priv?.flags?.length) {
    const enemy = priv.flags.find((f: any) => f.carrierId != null && f.team !== tank?.team);
    const ours = priv.flags.find((f: any) => f.team === tank?.team && f.carrierId != null && f.carrierId !== tank?.id);
    if (tank?.carrying) chips.push({ color: '#facc15', text: '⚑ вы несёте флаг — на базу!' });
    else if (enemy) chips.push({ color: '#4ade80', text: '⚑ ваш игрок несёт флаг' });
    if (ours) chips.push({ color: '#f87171', text: '⚑ наш флаг уносят!' });
    else if (priv.flags.some((f: any) => f.team === tank?.team && !f.home)) chips.push({ color: '#fb923c', text: '⚑ наш флаг на поле — верните' });
  }
  if (priv?.teamRespawns && tank) chips.push({ color: priv.teamRespawns[tank.team] <= 2 ? '#f87171' : '#7dd3fc', text: `⟳ запас команды: ${priv.teamRespawns[tank.team]}` });

  // карточки HUD мемоизированы: массив чипсов и строки счёта меняются, только когда изменился их текст
  const chipsKey = chips.map(c => c.text).join('|');
  const stableChips = useMemo(() => chips, [chipsKey]);
  const teamsHud = mode === 'teams' && ['koth', 'ctf', 'squads', 'control', 'deathmatch'].includes(priv?.gameMode || '');
  const teamRed = teamsHud ? teamScore(priv, 'red') : '';
  const teamBlue = teamsHud ? teamScore(priv, 'blue') : '';

  const pulse = (set: (v: Input) => void, clear: (v: Input) => void) => { set(input.current); sendNow(); setTimeout(() => { clear(input.current); sendNow(); }, 120); };
  const pressAbility = useCallback(() => pulse(v => { v.ability = true; }, v => { v.ability = false; }), []);
  const pressMine = useCallback(() => pulse(v => { v.drop = 'mine'; }, v => { v.drop = null; }), []);
  const pressSmoke = useCallback(() => pulse(v => { v.drop = 'smoke'; }, v => { v.drop = null; }), []);
  const cycleAmmo = () => {
    const t = tanksFeed.getPriv()?.tank;
    const ap = t?.ammo?.ap ?? 0, he = t?.ammo?.he ?? 0;
    const order: Array<'std' | 'ap' | 'he'> = ['std', ...(ap > 0 ? ['ap' as const] : []), ...(he > 0 ? ['he' as const] : [])];
    const i = order.indexOf(input.current.ammo);
    input.current.ammo = order[(i + 1) % order.length];
    sendNow();
  };
  const onMove = useCallback((x: number, y: number, a: boolean) => { input.current.move = a ? { x, y } : { x: 0, y: 0 }; if (a) flush(); else sendNow(); }, []);
  const onAim = useCallback((x: number, y: number, a: boolean) => {
    const len = Math.hypot(x, y);
    input.current.aim = a && len > 0.12 ? Math.atan2(y, x) : null;
    input.current.fire = a && len > 0.3;
    if (a) flush(); else sendNow();
  }, []);

  return (
    <div onPointerDown={lockLandscape} style={{ position: 'fixed', inset: 0, color: 'var(--text)', fontFamily: 'var(--font-body)', overflow: 'hidden', touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none', background: 'radial-gradient(ellipse at center, #121a2b 0%, #070a12 75%)' }}>
      {/* верх слева: машина, HP, эффекты — перерисовывается только когда эти значения изменились */}
      <TopLeftCard nickname={tank?.nickname || 'Танк'} tankName={def ? `${def.name} · ${CLASS_NAMES[def.class]}` : ''} teams={mode === 'teams'}
        hp={Math.ceil(hp)} hpFrac={Math.max(0, hp / maxHp)} maxHp={maxHp} chips={stableChips} reloadText={reloadFrac < 1 ? `перезарядка ${(tank?.reload ?? 0).toFixed(1)} с` : ''} />
      {/* верх по центру: таймер и рядом кнопка реакции */}
      <TimerPill seconds={priv?.timeLeft ?? 0} low={(priv?.timeLeft ?? 99) <= 10 && status === 'playing'} />
      {onEmote && status === 'playing' && (
        <div style={{ position: 'absolute', left: '50%', top: 9, transform: 'translateX(calc(-50% + 62px))', zIndex: 70 }}>
          <ReactionButton onEmote={onEmote} emojis={emojis} />
        </div>
      )}
      {/* верх справа: счёт и погода */}
      <ScoreCard kills={tank?.kills ?? 0} deaths={tank?.deaths ?? 0} captures={tank?.captures ?? 0} red={teamRed} blue={teamBlue} flagTarget={priv?.flagTarget ?? 0}
        mapLine={`${priv?.map?.name || ''}${priv?.weather && priv.weather !== 'clear' ? ` · ${WEATHER_LABEL(priv.weather)}` : ''}`} />
      {/* откуда прилетело: стрелки вокруг центра */}
      <div style={{ position: 'absolute', left: '50%', top: '50%', width: 0, height: 0, pointerEvents: 'none' }}>
        {hits.filter(h => Date.now() - h.at < 900).map(h => (
          <div key={h.id} style={{ position: 'absolute', left: -14, top: -120, width: 28, height: 28, transformOrigin: '14px 120px', transform: `rotate(${h.angle + Math.PI / 2}rad)`, opacity: 1 - (Date.now() - h.at) / 900 }}>
            <div style={{ width: 0, height: 0, borderLeft: '14px solid transparent', borderRight: '14px solid transparent', borderBottom: '26px solid #ef4444', filter: 'drop-shadow(0 0 6px rgba(239,68,68,0.8))' }} />
          </div>
        ))}
      </div>
      {/* центр: короткие сообщения */}
      <div style={{ position: 'absolute', left: '50%', top: 56, transform: 'translateX(-50%)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3, pointerEvents: 'none', maxWidth: '60vw' }}>
        {lastKill && Date.now() - lastKill.at < 3000 && <div style={{ fontWeight: 800, fontSize: 16, color: '#facc15', textShadow: '0 2px 8px rgba(0,0,0,0.8)', whiteSpace: 'nowrap' }}>{lastKill.text}</div>}
        {log.slice(-2).reverse().map(l => <div key={l.id} style={{ fontSize: 12, color: l.color, textShadow: '0 1px 4px rgba(0,0,0,0.9)', whiteSpace: 'nowrap' }}>{l.text}</div>)}
      </div>

      {/* низ: слева ход, по центру кнопки действий, справа прицел и огонь */}
      <div style={{ position: 'absolute', left: 14, bottom: 12 }}>
        <Stick label="Ход" color="#38bdf8" size={136} onChange={onMove} />
      </div>
      <div style={{ position: 'absolute', right: 14, bottom: 8 }}>
        <Stick label="Огонь" color="#f472b6" size={152} ring={reloadFrac} threshold={0.3} onRing={reloadFrac >= 1 ? 'ГОТОВО' : '…'} onChange={onAim} />
      </div>
      <div style={{ position: 'absolute', left: '50%', bottom: 32, transform: 'translateX(-50%)', display: 'flex', gap: 16 }}>
        <ActionButton icon={ab?.icon || '⚡'} label={ab?.short || 'способность'} color={ab?.kind === 'dash' ? '#a5f3fc' : ab?.kind === 'guard' ? '#f59e0b' : ab?.kind === 'sniper' ? '#fde68a' : '#c084fc'}
          ready={!!ab && ab.readyIn <= 0} cooldown={ab?.cooldown || 1} readyIn={ab?.readyIn ?? 0} activeUntil={ab?.activeUntil ?? 0} now={now} onTap={pressAbility} />
        <ActionButton icon="●" label="мина" color="#fb7185" count={tank?.mines ?? 0} ready={(tank?.mines ?? 0) > 0 && (tank?.deployReadyIn ?? 0) <= 0} cooldown={0.8} readyIn={tank?.deployReadyIn ?? 0} activeUntil={0} now={now} onTap={pressMine} />
        <ActionButton icon="☁" label="дым" color="#cbd5e1" count={tank?.smokes ?? 0} ready={(tank?.smokes ?? 0) > 0 && (tank?.deployReadyIn ?? 0) <= 0} cooldown={0.8} readyIn={tank?.deployReadyIn ?? 0} activeUntil={0} now={now} onTap={pressSmoke} />
        <ActionButton icon={ammo.sel === 'ap' ? '➤' : ammo.sel === 'he' ? '◉' : '•'} label={ammoName} color={ammo.sel === 'ap' ? '#a5f3fc' : ammo.sel === 'he' ? '#fb923c' : '#fde68a'}
          count={ammo.sel === 'std' ? (ammo.ap + ammo.he > 0 ? ammo.ap + ammo.he : -1) : ammo[ammo.sel]} ready={ammo.ap + ammo.he > 0} cooldown={0} readyIn={0} activeUntil={0} now={now} onTap={cycleAmmo} />
      </div>

      {/* оверлеи */}
      {status === 'countdown' && (
        <Overlay>
          <div style={{ ...HUD, width: 'min(80vw, 520px)', padding: 12, borderRadius: 18 }}>
            <div style={{ fontSize: 12, opacity: 0.6, letterSpacing: 1, textAlign: 'center' }}>{mode === 'teams' ? 'КОМАНДЫ' : 'КАЖДЫЙ ЗА СЕБЯ'} · {(GAME_MODES.find(g => g.id === priv?.gameMode)?.name || 'ПЕРЕСТРЕЛКА').toUpperCase()} · КАРТА «{priv?.map?.name || 'Арена'}»{priv?.weather && priv.weather !== 'clear' ? ` · ${WEATHER_LABEL(priv.weather).toUpperCase()}` : ''}</div>
            {priv?.gameMode && MODE_HINTS[priv.gameMode] && <div style={{ textAlign: 'center', fontSize: 12, opacity: 0.85, marginTop: 4, color: '#fde68a' }}>{MODE_HINTS[priv.gameMode]}</div>}
            <div style={{ textAlign: 'center', fontSize: 12, opacity: 0.75, marginTop: 4 }}>{mapSummary(priv?.map?.id ?? 0).hint}</div>
            <div style={{ textAlign: 'center', fontSize: 12, opacity: 0.85, marginTop: 4, color: '#34d399' }}>◉ турели — постойте рядом 2,5 с, чтобы захватить</div>
            {ab && <div style={{ textAlign: 'center', fontSize: 12, opacity: 0.75, marginTop: 4, lineHeight: 1.35 }}>{ab.icon} <b style={{ color: '#fbbf24' }}>{ab.name}</b> — {abilityOfClass(def?.class).description}. Кнопка слева внизу.</div>}
            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'baseline', gap: 10, marginTop: 6 }}>
              <div style={{ fontSize: 52, fontWeight: 900, lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>{Math.ceil(priv?.countdownLeft ?? 3)}</div>
              <div style={{ opacity: 0.8, fontSize: 13 }}>приготовьтесь</div>
            </div>
          </div>
        </Overlay>
      )}
      {tank && !tank.alive && status === 'playing' && (tank.out ? (
        <Overlay>
          <div style={{ fontSize: 22, fontWeight: 800, marginBottom: 6 }}>Вы выбыли</div>
          <div style={{ fontSize: 14, opacity: 0.8, maxWidth: 360, lineHeight: 1.4 }}>Запас возрождений команды исчерпан. Поддержите своих реакцией — итоги на общем экране</div>
        </Overlay>
      ) : (
        <Overlay><div style={{ fontSize: 20, fontWeight: 800, marginBottom: 4 }}>Машина уничтожена</div><div style={{ fontSize: 44, fontWeight: 900 }}>{Math.ceil(tank.respawnIn)}</div><div style={{ opacity: 0.7 }}>до возрождения{priv?.teamRespawns ? ` · запас команды: ${priv.teamRespawns[tank.team]}` : ''}</div></Overlay>
      ))}
      {status === 'finished' && <Overlay><div style={{ fontSize: 24, fontWeight: 900 }}>Бой окончен</div><div style={{ opacity: 0.8, marginTop: 4 }}>Итоги — на общем экране</div></Overlay>}
      {portrait && status === 'playing' && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 50, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: 'rgba(4,7,12,0.92)', textAlign: 'center', padding: 24 }}>
          <div style={{ fontSize: 64, animation: 'tanks-rotate 1.6s ease-in-out infinite' }}>📱</div>
          <div style={{ fontFamily: 'var(--font-display)', fontSize: 26, fontWeight: 900, marginTop: 12 }}>Поверните телефон горизонтально</div>
          <div style={{ opacity: 0.7, fontSize: 14, marginTop: 6 }}>Джойстики удобнее в альбомном режиме. Коснитесь экрана, чтобы закрепить поворот.</div>
          <style>{`@keyframes tanks-rotate{0%,100%{transform:rotate(0)}50%{transform:rotate(90deg)}}`}</style>
        </div>
      )}
    </div>
  );
}

function Chip({ color, children }: { color: string; children: ReactNode }) {
  return <span style={{ fontSize: 11, color, fontWeight: 700, padding: '1px 7px', borderRadius: 999, background: `${color}1f`, border: `1px solid ${color}55`, whiteSpace: 'nowrap' }}>{children}</span>;
}

/* Карточки HUD мемоизированы: экран подписан на ленту ~10 раз в секунду, но перерисовывается
   только та карточка, у которой изменились примитивные props (HP, таймер, счёт). */
const TopLeftCard = memo(function TopLeftCard({ nickname, tankName, teams, hp, hpFrac, maxHp, chips, reloadText }: {
  nickname: string; tankName: string; teams: boolean; hp: number; hpFrac: number; maxHp: number; chips: Array<{ color: string; text: string }>; reloadText: string;
}) {
  return (
    <div style={{ ...HUD, position: 'absolute', left: 10, top: 8, padding: '8px 12px', borderRadius: 14, minWidth: 200, maxWidth: '40vw' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10 }}>
        <span style={{ fontWeight: 800, fontSize: 14, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{nickname}</span>
        <span style={{ fontSize: 11, opacity: 0.65, whiteSpace: 'nowrap' }}>{tankName}{teams ? ' · команды' : ''}</span>
      </div>
      <div style={{ height: 12, borderRadius: 6, background: 'rgba(0,0,0,0.45)', overflow: 'hidden', border: '1px solid rgba(255,255,255,0.12)', position: 'relative', marginTop: 4 }}>
        <div style={{ height: '100%', width: `${hpFrac * 100}%`, background: hpFrac > 0.5 ? 'linear-gradient(90deg,#22c55e,#4ade80)' : hpFrac > 0.25 ? 'linear-gradient(90deg,#d97706,#fbbf24)' : 'linear-gradient(90deg,#dc2626,#f87171)', transition: 'width 100ms' }} />
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 800, textShadow: '0 1px 2px rgba(0,0,0,0.8)', fontVariantNumeric: 'tabular-nums' }}>{hp} / {maxHp}</div>
      </div>
      <div style={{ display: 'flex', gap: 4, marginTop: 4, flexWrap: 'wrap', minHeight: 16 }}>
        {chips.slice(0, 4).map(c => <Chip key={c.text} color={c.color}>{c.text}</Chip>)}
        {reloadText && <span style={{ fontSize: 11, opacity: 0.75, fontVariantNumeric: 'tabular-nums', alignSelf: 'center' }}>{reloadText}</span>}
      </div>
    </div>
  );
});

const TimerPill = memo(function TimerPill({ seconds, low }: { seconds: number; low: boolean }) {
  const text = fmtTime(seconds);
  return (
    <div style={{ ...HUD, position: 'absolute', left: '50%', top: 8, transform: 'translateX(-50%)', padding: '4px 16px', borderRadius: 999, fontSize: 22, fontWeight: 800, fontVariantNumeric: 'tabular-nums', color: low ? '#f87171' : '#fff' }}>
      {text}
    </div>
  );
});

const ScoreCard = memo(function ScoreCard({ kills, deaths, captures, red, blue, flagTarget, mapLine }: { kills: number; deaths: number; captures: number; red: string; blue: string; flagTarget: number; mapLine: string }) {
  return (
    <div style={{ ...HUD, position: 'absolute', right: 10, top: 8, padding: '8px 12px', borderRadius: 14, textAlign: 'right', fontSize: 12, fontVariantNumeric: 'tabular-nums' }}>
      <div style={{ fontWeight: 800, fontSize: 14 }}>Уничтожено <b>{kills}</b> · Смертей <b>{deaths}</b>{captures ? ` · ⚑ ${captures}` : ''}</div>
      {red && (
        <div style={{ fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap' }}>
          <span style={{ color: '#f87171' }}>🔴 {red}</span>
          <span style={{ opacity: 0.5 }}> : </span>
          <span style={{ color: '#60a5fa' }}>{blue} 🔵</span>
          {flagTarget ? ` / ${flagTarget}` : ''}
        </div>
      )}
      <div style={{ opacity: 0.6, fontSize: 11, whiteSpace: 'nowrap' }}>{mapLine}</div>
    </div>
  );
});

/** Круглая кнопка действия: кольцо перезарядки, счётчик зарядов, подпись */
function ActionButton({ icon, label, color, ready, cooldown, readyIn, activeUntil, now, onTap, count }: { icon: string; label: string; color: string; ready: boolean; cooldown: number; readyIn: number; activeUntil: number; now: number; onTap: () => void; count?: number }) {
  const frac = cooldown > 0 ? Math.max(0, Math.min(1, 1 - readyIn / cooldown)) : 1;
  const active = activeUntil > now;
  return (
    <button type="button" onPointerDown={e => { e.preventDefault(); if (ready) { VIBRATE(12); onTap(); } }} disabled={!ready}
      aria-label={label}
      style={{ width: 58, height: 58, borderRadius: '50%', position: 'relative', border: `2px solid ${ready || active ? color : 'rgba(255,255,255,0.18)'}`, background: ready ? `${color}22` : 'rgba(10,14,22,0.5)', color: ready ? color : 'rgba(255,255,255,0.35)', cursor: ready ? 'pointer' : 'default', padding: 0, touchAction: 'none', boxShadow: active ? `0 0 18px ${color}` : 'none', transition: 'box-shadow 120ms, border-color 120ms' }}>
      {cooldown > 0 && !ready && (
        <svg viewBox="0 0 100 100" style={{ position: 'absolute', inset: -3, width: 'calc(100% + 6px)', height: 'calc(100% + 6px)', transform: 'rotate(-90deg)', pointerEvents: 'none' }} aria-hidden>
          <circle cx="50" cy="50" r="47" fill="none" stroke={color} strokeWidth="5" strokeDasharray={`${frac * 295.3} 295.3`} strokeLinecap="round" opacity={0.7} />
        </svg>
      )}
      <div style={{ fontSize: 20, lineHeight: 1 }}>{icon}</div>
      {count != null && count >= 0 && <span style={{ position: 'absolute', right: -4, top: -4, minWidth: 18, height: 18, borderRadius: 9, background: color, color: '#0b1220', fontSize: 10, fontWeight: 900, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 4px' }}>×{count}</span>}
      {cooldown > 0 && !ready && <span style={{ position: 'absolute', left: 0, right: 0, bottom: -16, fontSize: 10, color: 'rgba(255,255,255,0.6)', textAlign: 'center' }}>{readyIn.toFixed(1)}</span>}
      {cooldown === 0 && <span style={{ position: 'absolute', left: -24, right: -24, top: '100%', marginTop: 2, fontSize: 10, color: ready ? 'rgba(255,255,255,0.8)' : 'rgba(255,255,255,0.4)', textAlign: 'center', whiteSpace: 'nowrap' }}>{label}</span>}
    </button>
  );
}

function Overlay({ children }: { children: ReactNode }) {
  return <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: 'rgba(4,7,12,0.55)', pointerEvents: 'none', textAlign: 'center', fontFamily: 'var(--font-display)' }}>{children}</div>;
}
function fmtTime(s: number) { const t = Math.max(0, Math.ceil(s)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; }
/** подсказка режима на экране отсчёта */
const MODE_HINTS: Record<string, string> = {
  squads: '⟳ у каждого звена общий запас возрождений — когда он кончится, выбывшие больше не выйдут',
  koth: '⛰ зона переезжает каждые 30 секунд: удержите её своей стороной — очко в секунду, 60 очков — победа',
  ctf: '⚑ унесите флаг противника на свою базу, пока ваш флаг дома. Носитель медленнее — прикрывайте своего',
  control: '◉ держите точку в центре одной стороной — очко за секунду владения',
};
/** командный счёт по режиму из компактной таблицы телефона */
function teamScore(priv: any, team: 'red' | 'blue'): string {
  const rows = (priv?.board || []).filter((b: any) => b.team === team);
  const gm = priv?.gameMode;
  if (gm === 'koth' || gm === 'control') return String(rows.reduce((n: number, b: any) => n + Math.floor(b.pts || 0), 0));
  if (gm === 'ctf') return String(rows.reduce((n: number, b: any) => n + (b.fc || 0), 0));
  if (gm === 'squads') return `${rows.reduce((n: number, b: any) => n + (b.k || 0), 0)} · ⟳${priv?.teamRespawns?.[team] ?? '—'}`;
  return String(rows.reduce((n: number, b: any) => n + (b.k || 0), 0));
}

// ─── Данные гаража ──────────────────────────────────────────────────────────────

export interface GarageCamo {
  code: string; name: string; pattern: CamoPattern | null; colors: string[];
  rarityName: string | null; rarityColor: string | null;
  owned: boolean; equipped: boolean; price: number | null; inShop: boolean;
}
export interface GarageData {
  selected: string; balance: number;
  tanks: Array<{ id: string; owned: boolean; selected: boolean; upgrades: Upgrades; acquiredBy: string | null }>;
  details: Array<{ id: string; stats: TankStats; next: Array<{ line: UpgradeLine; level: number; max: number; cost: number }> }>;
  /** камуфляжи каталога: какие в инвентаре и какой надет */
  camos?: GarageCamo[];
}
export async function loadGarage(): Promise<GarageData> { return api('/api/tanks/garage') as Promise<GarageData>; }
const NO_CAMOS: GarageCamo[] = [];
/** Рисунок камуфляжа для портрета и образца или null */
const camoSpec = (c?: GarageCamo | null): CamoSpec | null => (c && c.pattern && c.colors.length >= 2 ? { pattern: c.pattern, colors: c.colors } : null);

/** Образец камуфляжа 44×44: тот же рисунок, что на корпусе (drawCamoOverlay), на цвете машины */
function CamoSwatch({ camo, base }: { camo: CamoSpec | null; base: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current; if (!c) return;
    const ctx = c.getContext('2d'); if (!ctx) return;
    const W = c.width, h = W / 2, k = 20;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, W, W);
    ctx.translate(h, h);
    ctx.beginPath(); ctx.moveTo(-h + k, -h); ctx.arcTo(h, -h, h, h, k); ctx.arcTo(h, h, -h, h, k); ctx.arcTo(-h, h, -h, -h, k); ctx.arcTo(-h, -h, h, -h, k); ctx.closePath();
    ctx.fillStyle = base; ctx.fill();
    if (camo) { ctx.save(); ctx.clip(); drawCamoOverlay(ctx, h, camo, 7); ctx.restore(); return; }
    // «без камуфляжа» — косая черта
    ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-h * 0.45, h * 0.45); ctx.lineTo(h * 0.45, -h * 0.45); ctx.stroke();
  }, [camo, base]);
  return <canvas ref={ref} width={88} height={88} style={{ width: 44, height: 44, display: 'block', borderRadius: 10 }} aria-hidden />;
}

/** Кнопка-образец в ряду камуфляжей: надетый — с галкой, не купленный — затемнён с замком */
function CamoChip({ camo, base, active, onPick }: { camo: GarageCamo | null; base: string; active: boolean; onPick: () => void }) {
  const locked = !!camo && !camo.owned;
  const spec = useMemo(() => camoSpec(camo), [camo]);
  const name = camo ? camo.name : 'Без камуфляжа';
  return (
    <button type="button" onClick={onPick} aria-pressed={active} aria-label={camo ? `Камуфляж ${name}` : name} style={{
      flex: '0 0 68px', padding: '4px 2px 6px', borderRadius: 12, textAlign: 'center', cursor: 'pointer', fontFamily: 'inherit',
      background: active ? 'rgba(34,211,238,0.12)' : 'var(--card-bg)', color: 'var(--text)',
      border: `2px solid ${active ? 'var(--accent)' : camo?.rarityColor || 'rgba(255,255,255,0.25)'}`, opacity: locked ? 0.5 : 1,
    }}>
      <div style={{ position: 'relative', width: 44, height: 44, margin: '0 auto' }}>
        <CamoSwatch camo={spec} base={base} />
        {locked && <span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18, filter: 'drop-shadow(0 1px 2px #000)' }}>🔒</span>}
        {active && <span style={{ position: 'absolute', right: -4, top: -4, width: 16, height: 16, borderRadius: 8, background: '#4ade80', color: '#06121a', fontSize: 11, fontWeight: 900, lineHeight: '16px' }}>✓</span>}
      </div>
      <div style={{ fontSize: 10, fontWeight: 700, lineHeight: 1.15, marginTop: 5, height: 23, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>{name}</div>
      <div style={{ fontSize: 9, opacity: 0.75, color: camo?.rarityColor || undefined, whiteSpace: 'nowrap' }}>
        {camo && (active ? 'надет' : locked ? (camo.inShop && camo.price ? `${camo.price} жьгъе` : 'в кейсе') : (camo.rarityName || CAMO_PATTERN_LABELS[camo.pattern || 'stripes']))}
      </div>
    </button>
  );
}

// ─── Карточка в лобби ───────────────────────────────────────────────────────────

export function MapPreview({ mapId, spawns = 'ffa', flags = false }: { mapId: number; spawns?: false | 'ffa' | 'teams'; flags?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { if (ref.current) drawMapPreview(ref.current, mapId, { spawns, flags }); }, [mapId, spawns, flags]);
  return <canvas ref={ref} width={640} height={360} style={{ width: '100%', height: 'auto', aspectRatio: '16 / 9', borderRadius: 12, display: 'block', border: '1px solid var(--card-border)' }} />;
}

export function TanksLobbyCard({ room, onOpenGarage, myUserId, onTeam }: { room: any; onOpenGarage: () => void; myUserId?: number; onTeam?: (team: 'red' | 'blue' | null) => void }) {
  const [g, setG] = useState<GarageData | null>(null);
  useEffect(() => { loadGarage().then(setG).catch(() => {}); }, []);
  const s = room?.settings || {};
  // командные режимы: игроки выбирают стороны в лобби; без выбора — добор в меньшую команду
  const teamsMode = s.mode === 'teams' || s.gameMode === 'squads' || s.gameMode === 'ctf';
  const teamMode: 'teams' | 'ffa' = teamsMode ? 'teams' : 'ffa';
  const players: Array<{ userId: number; nickname: string }> = room?.players || [];
  // боты комнаты добирают меньшую команду: баланс и ростеры считаем вместе с ними
  const bots = Math.max(0, Math.min(BOT_MAX, Math.floor(Number(s.bots) || 0)));
  const everyone = matchParticipants(players, { bots });
  const prefs = parseTeamPrefs(s.teams);
  const sides = resolveTeams(everyone, 'teams', prefs);
  const withBadge = (p: { userId: number; nickname: string }) => (p.userId < 0 ? { ...p, nickname: `🤖 ${p.nickname}` } : p);
  const red = everyone.filter((_p, i) => sides[i] === 'red').map(withBadge), blue = everyone.filter((_p, i) => sides[i] === 'blue').map(withBadge);
  const balanced = red.length === blue.length;
  const artillery = s.artillery === 'often' ? 'часто' : s.artillery === 'rare' ? 'редко' : '';
  const myPick = myUserId ? prefs[myUserId] : undefined;
  const mapId = Number(s.mapId) || 0;
  const info = mapSummary(mapId);
  const cur = g?.tanks.find(t => t.selected);
  const def = TANK_CATALOG.find(t => t.id === cur?.id);
  const worn = useMemo(() => camoSpec(g?.camos?.find(c => c.equipped) || null), [g]);
  return (
    <div className="lg" style={{ ...cardCss, padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontWeight: 800, fontSize: 15 }}>🪖 Танки</span>
        <button onClick={onOpenGarage} style={{ padding: '6px 12px', borderRadius: 10, background: 'var(--accent)', color: '#06121a', border: 'none', fontWeight: 800, fontSize: 13, cursor: 'pointer' }}>Гараж</button>
      </div>
      <div style={{ fontSize: 13, opacity: 0.85, lineHeight: 1.5 }}>
        {MODE_NAMES[teamMode] || 'Каждый за себя'}{GAME_MODES.find(m => m.id === s.gameMode && m.id !== 'deathmatch') ? ` · ${GAME_MODES.find(m => m.id === s.gameMode)!.name}` : ''} · {Math.round(s.durationS || 180)} с{bots ? ` · 🤖 ботов: ${bots}` : ''}{artillery ? ` · 💣 обстрел: ${artillery}` : ''} с · {UPGRADES_MODE_NAMES[s.upgrades] || UPGRADES_MODE_NAMES.full}
      </div>
      {teamsMode && (
        <div style={{ padding: 10, borderRadius: 12, background: 'rgba(0,0,0,0.18)', border: '1px solid var(--card-border)' }}>
          <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>Команды {balanced ? '' : <span style={{ color: '#f87171' }}>· не поровну — бой не начнётся</span>}</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <TeamRoster color="#f87171" label="Красные" list={red} />
            <TeamRoster color="#60a5fa" label="Синие" list={blue} />
          </div>
          {myUserId && onTeam && (
            <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
              <button onClick={() => onTeam('red')} aria-pressed={myPick === 'red'} style={{ flex: 1, padding: '8px 6px', borderRadius: 10, border: myPick === 'red' ? '2px solid #f87171' : '1px solid var(--card-border)', background: myPick === 'red' ? 'rgba(248,113,113,0.18)' : 'transparent', color: 'var(--text)', fontWeight: 800, fontSize: 12, cursor: 'pointer' }}>🔴 В красные</button>
              <button onClick={() => onTeam('blue')} aria-pressed={myPick === 'blue'} style={{ flex: 1, padding: '8px 6px', borderRadius: 10, border: myPick === 'blue' ? '2px solid #60a5fa' : '1px solid var(--card-border)', background: myPick === 'blue' ? 'rgba(96,165,250,0.18)' : 'transparent', color: 'var(--text)', fontWeight: 800, fontSize: 12, cursor: 'pointer' }}>🔵 В синие</button>
              <button onClick={() => onTeam(null)} disabled={!myPick} aria-pressed={!myPick} style={{ flex: 1, padding: '8px 6px', borderRadius: 10, border: '1px solid var(--card-border)', background: 'transparent', color: 'var(--text)', fontWeight: 800, fontSize: 12, cursor: myPick ? 'pointer' : 'default', opacity: myPick ? 1 : 0.6 }}>Авто</button>
            </div>
          )}
          <div style={{ fontSize: 11, opacity: 0.6, marginTop: 6 }}>Сторону выбирает каждый сам; без выбора игроки добираются поровну.{bots ? ` 🤖 Боты (${bots}) встают в меньшую команду.` : ''}</div>
        </div>
      )}
      <div>
        <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 4 }}>🗺 Карта «{info.name}» · {info.theme}</div>
        <MapPreview mapId={mapId} spawns={teamMode === 'teams' ? 'teams' : 'ffa'} flags={s.gameMode === 'ctf'} />
        <div style={{ fontSize: 11, opacity: 0.6, marginTop: 4 }}>{info.hint}. Кружки — точки возрождения, восьмиугольники — нейтральные турели{s.gameMode === 'ctf' ? ', флажки — базы команд' : ''}.</div>
        <div style={{ fontSize: 11, opacity: 0.75, marginTop: 2 }}>Погода: <b>{WEATHER_LABEL(s.weather === 'auto' || !s.weather ? (MAPS[mapId]?.weather || 'clear') : s.weather)}</b> · лоб ×0,8 / борт ×1,15 / корма ×1,4 · рикошеты от стали и льда</div>
      </div>
      {g && cur && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13 }}>
          <TankPortrait tankId={def?.id || 'aslan'} size={56} camo={worn} />
          <span>Ваша машина: <b>{def?.name || cur.id}</b>{def ? ` · ${CLASS_NAMES[def.class]}` : ''}</span>
          <span style={{ marginLeft: 'auto', opacity: 0.7 }}>{cur.upgrades.gun + cur.upgrades.armor + cur.upgrades.engine + cur.upgrades.reload}/20 ур.</span>
        </div>
      )}
      <div style={{ fontSize: 12, opacity: 0.6 }}>Телефон — джойстики: слева ход, справа прицел и огонь. Поле боя — на ТВ.</div>
    </div>
  );
}

function TeamRoster({ color, label, list }: { color: string; label: string; list: Array<{ userId: number; nickname: string }> }) {
  return (
    <div style={{ padding: '6px 8px', borderRadius: 10, border: `1px solid ${color}55`, background: `${color}14` }}>
      <div style={{ fontSize: 11, fontWeight: 800, color }}>{label} · {list.length}</div>
      {list.length === 0 && <div style={{ fontSize: 11, opacity: 0.5 }}>пусто</div>}
      {list.map(p => <div key={p.userId} style={{ fontSize: 12, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.nickname}</div>)}
    </div>
  );
}

// ─── Гараж ──────────────────────────────────────────────────────────────────────

export function TanksGarageScreen({ onBack, onBalance, onToast }: { onBack: () => void; onBalance: (b: number) => void; onToast: (t: string, kind?: string) => void }) {
  const [g, setG] = useState<GarageData | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { loadGarage().then(d => { setG(d); setSel(d.selected); }).catch(e => onToast(String(e.message || e), 'error')); }, []);
  const current = g?.tanks.find(t => t.id === sel) || null;
  const def = TANK_CATALOG.find(t => t.id === sel) || null;
  const detail = g?.details.find(d => d.id === sel) || null;
  const camos = g?.camos || NO_CAMOS;
  const worn = camos.find(c => c.equipped) || null;
  const wornSpec = useMemo(() => camoSpec(worn), [worn]);

  async function act(fn: () => Promise<any>, okMsg: string) {
    setBusy(true);
    try {
      const r = await fn();
      const d = await loadGarage();
      setG(d); onBalance(d.balance);
      if (okMsg) onToast(okMsg);
      return r;
    } catch (e: any) { onToast(e?.message || 'Не получилось', 'error'); }
    finally { setBusy(false); }
  }
  /** Надеть/снять камуфляж; не купленный — подсказка, где взять */
  function pickCamo(c: GarageCamo | null) {
    if (c && !c.owned) { onToast(c.inShop && c.price ? `«${c.name}» продаётся в магазине за ${c.price} жьгъе` : `«${c.name}» выпадает из «Танкового кейса»`); return; }
    act(() => api('/api/tanks/camo', { method: 'POST', body: JSON.stringify({ code: c ? c.code : 'none' }) }), c ? `Камуфляж «${c.name}» надет` : 'Камуфляж снят');
  }

  if (!g) return <div style={{ padding: 20, color: 'var(--text)' }}>Загрузка гаража…</div>;
  const stats = detail?.stats || (def ? effectiveStats(def, current?.upgrades || { engine: 0, armor: 0, gun: 0, reload: 0 }) : null);

  return (
    <div style={{ minHeight: '100vh', color: 'var(--text)', fontFamily: 'var(--font-body)', paddingBottom: 24 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 14px 8px' }}>
        <button onClick={onBack} style={{ padding: '8px 14px', borderRadius: 10, background: 'transparent', color: 'var(--text)', border: '1px solid var(--card-border)', cursor: 'pointer', fontSize: 13 }}>← Назад</button>
        <div style={{ fontFamily: 'var(--font-display)', fontSize: 24, fontWeight: 700 }}>Гараж танков</div>
        <div style={{ marginLeft: 'auto', fontWeight: 800, color: '#fbbf24' }}>{g.balance} жьгъе</div>
      </div>

      <div style={{ display: 'flex', gap: 10, overflowX: 'auto', padding: '6px 14px 12px', scrollSnapType: 'x mandatory' }}>
        {g.tanks.map(t => {
          const d = TANK_CATALOG.find(x => x.id === t.id)!;
          const active = t.id === sel;
          return (
            <button key={t.id} onClick={() => setSel(t.id)} className={active ? 'lg' : undefined} style={{
              flex: '0 0 128px', padding: 12, borderRadius: 14, textAlign: 'left', cursor: 'pointer', scrollSnapAlign: 'start',
              background: active ? undefined : 'var(--card-bg)', color: 'var(--text)', border: active ? `2px solid var(--accent)` : '1px solid var(--card-border)',
              opacity: t.owned ? 1 : 0.85, fontFamily: 'inherit',
            }}>
              <TankPortrait tankId={t.id} size={96} />
              <div style={{ fontSize: 12, opacity: 0.65, marginTop: 2 }}>{CLASS_NAMES[d.class]} · {abilityOfTank(d).icon} {abilityOfTank(d).short}</div>
              <div style={{ fontWeight: 800, fontSize: 16, lineHeight: 1.15 }}>{d.name}</div>
              <div style={{ fontSize: 12, marginTop: 4, opacity: t.owned ? 0.9 : 0.75, color: t.owned ? (t.selected ? '#4ade80' : undefined) : '#fbbf24' }}>
                {t.owned ? (t.selected ? '✓ Выбрана' : 'В гараже') : `${d.price} жьгъе`}
              </div>
            </button>
          );
        })}
      </div>

      {def && current && stats && (
        <div style={{ padding: '0 14px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="lg" style={{ ...cardCss, padding: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
              <TankPortrait tankId={def.id} size={124} animate camo={wornSpec} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontFamily: 'var(--font-display)', fontSize: 24, fontWeight: 700, lineHeight: 1.1 }}>{def.name}</div>
                <div style={{ fontSize: 13, fontWeight: 700, marginTop: 3, color: tankDesign(def.id).accent }}>{tankDesign(def.id).title}</div>
                <div style={{ fontSize: 12, opacity: 0.65, marginTop: 4 }}>{CLASS_NAMES[def.class]} · {def.description}</div>
                <div style={{ fontSize: 12, opacity: 0.85, marginTop: 4, color: '#fbbf24' }}>{abilityOfTank(def).icon} <b>{abilityOfTank(def).name}</b> — {abilityOfTank(def).description} <span style={{ opacity: 0.7 }}>· перезарядка {abilityOfTank(def).cooldown} с</span></div>
                <div style={{ fontSize: 12, opacity: 0.75, marginTop: 4, fontStyle: 'italic' }}>{tankDesign(def.id).feature}</div>
              </div>
              <div style={{ textAlign: 'right', fontSize: 12, opacity: 0.8 }}>
                <div>Индекс силы</div>
                <div style={{ fontSize: 20, fontWeight: 900, color: 'var(--accent)' }}>{tankPower(def, current.upgrades).withUpgrades}</div>
                <div style={{ opacity: 0.5 }}>база {tankPower(def).base}</div>
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px 14px', marginTop: 12 }}>
              {statRows(stats, def.stats).map(r => (
                <div key={r.label}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}><span>{r.label}</span><span style={{ opacity: 0.8 }}>{r.text}</span></div>
                  <div style={{ height: 6, borderRadius: 3, background: 'rgba(0,0,0,0.4)', overflow: 'hidden' }}><div style={{ height: '100%', width: `${r.pct}%`, background: 'var(--accent)' }} /></div>
                </div>
              ))}
            </div>
          </div>

          {camos.length > 0 && (
            <div className="lg" style={{ ...cardCss, padding: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
                <div style={{ fontWeight: 800, fontSize: 15 }}>Камуфляж</div>
                <div style={{ fontSize: 11, opacity: 0.6 }}>Косметика — на бой не влияет</div>
              </div>
              <div style={{ display: 'flex', gap: 8, overflowX: 'auto', marginTop: 10, paddingBottom: 2 }}>
                <CamoChip camo={null} base={tankDesign(def.id).house} active={!worn} onPick={() => pickCamo(null)} />
                {camos.map(c => <CamoChip key={c.code} camo={c} base={tankDesign(def.id).house} active={!!c.equipped} onPick={() => pickCamo(c)} />)}
              </div>
              <div style={{ fontSize: 11, opacity: 0.55, marginTop: 8 }}>🔒 — не куплен: выпадает из «Танкового кейса», обычные есть и в магазине</div>
            </div>
          )}

          <div className="lg" style={{ ...cardCss, padding: 16 }}>
            <div style={{ fontWeight: 800, fontSize: 15, marginBottom: 4 }}>Улучшения</div>
            <div style={{ fontSize: 12, opacity: 0.6, marginBottom: 10 }}>До 5 уровня каждая линия. Максимум: +20…25 % к характеристике.</div>
            {UPGRADE_LINES.map(l => {
              const n = detail?.next.find(x => x.line === l.id);
              const lvl = current.upgrades[l.id];
              return (
                <div key={l.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderTop: '1px solid var(--card-border)' }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 13, fontWeight: 700 }}>{l.name} <span style={{ opacity: 0.5, fontWeight: 400, fontSize: 11 }}>· {l.hint}</span></div>
                    <div style={{ display: 'flex', gap: 4, marginTop: 5 }}>
                      {Array.from({ length: UPGRADE_MAX_LEVEL }, (_, i) => <span key={i} style={{ width: 18, height: 6, borderRadius: 3, background: i < lvl ? 'var(--accent)' : 'rgba(255,255,255,0.12)' }} />)}
                    </div>
                  </div>
                  <button disabled={!current.owned || busy || !n || n.level >= n.max} onClick={() => act(() => api('/api/tanks/upgrade', { method: 'POST', body: JSON.stringify({ tankId: current.id, line: l.id }) }), `${l.name}: уровень ${lvl + 1}`)}
                    style={{ padding: '8px 12px', borderRadius: 10, border: 'none', cursor: 'pointer', fontWeight: 800, fontSize: 12, background: !current.owned || !n || n.level >= n.max ? 'rgba(255,255,255,0.08)' : 'var(--accent)', color: !current.owned || !n || n.level >= n.max ? 'rgba(255,255,255,0.5)' : '#06121a' }}>
                    {!current.owned ? 'Сначала купить' : !n || n.level >= n.max ? 'Максимум' : `Улучшить · ${n.cost}`}
                  </button>
                </div>
              );
            })}
          </div>

          <button disabled={busy || current.owned && current.selected} onClick={() => current.owned
            ? act(() => api('/api/tanks/select', { method: 'POST', body: JSON.stringify({ tankId: current.id }) }), `Выбрана машина «${def.name}»`)
            : act(() => api('/api/tanks/buy', { method: 'POST', body: JSON.stringify({ tankId: current.id }) }), `Куплена машина «${def.name}»`)}
            style={{ padding: 16, borderRadius: 14, border: 'none', fontWeight: 900, fontSize: 16, cursor: 'pointer', fontFamily: 'var(--font-display)',
              background: current.owned && current.selected ? 'rgba(74,222,128,0.15)' : 'linear-gradient(90deg, var(--accent), var(--gradient))', color: current.owned && current.selected ? '#4ade80' : '#fff' }}>
            {current.owned ? (current.selected ? '✓ Эта машина выходит в бой' : 'Выбрать для боя') : `Купить за ${def.price} жьгъе`}
          </button>
          {current.acquiredBy === 'admin' && <div style={{ fontSize: 12, opacity: 0.6, textAlign: 'center' }}>Подарок ведущего</div>}
        </div>
      )}
    </div>
  );
}

function statRows(st: TankStats, base: TankStats) {
  const pct = (v: number, max: number) => Math.round(Math.min(1, v / max) * 100);
  const fmt = (v: number, d = 0) => v.toFixed(d);
  return [
    { label: 'Прочность', text: `${fmt(st.hp)}`, pct: pct(st.hp, 200), up: st.hp !== base.hp },
    { label: 'Скорость', text: fmt(st.speed), pct: pct(st.speed, 300) },
    { label: 'Броня', text: `−${fmt(st.armor * 100)} % урона`, pct: pct(st.armor, 0.4) },
    { label: 'Урон', text: fmt(st.damage), pct: pct(st.damage, 80) },
    { label: 'Перезарядка', text: `${fmt(st.reload, 2)} с`, pct: pct(1.6 - st.reload * 0.5, 1.1) },
    { label: 'Дальность', text: fmt(st.shellSpeed * st.shellLife), pct: pct(st.shellSpeed * st.shellLife, 1700) },
  ];
}

// ─── Раздел магазина «Танки» ─────────────────────────────────────────────────────

/** Витрина танков в магазине: все машины, цены и состояние; покупка — сразу, прокачка — в гараже */
export function ShopTanks({ onOpenGarage, onBalance }: { onOpenGarage?: () => void; onBalance?: (b: number) => void }) {
  const [cat, setCat] = useState<any>(null);
  const [g, setG] = useState<GarageData | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => {
    Promise.all([api('/api/tanks/catalog'), loadGarage()]).then(([c, gg]) => { setCat(c); setG(gg); }).catch(e => toast(e.message, 'error'));
  };
  useEffect(() => { load(); }, []);
  if (!cat || !g) return <div style={{ opacity: 0.6 }}>Загрузка…</div>;
  async function buy(id: string) {
    setBusy(true);
    try { const r = await api('/api/tanks/buy', { method: 'POST', body: JSON.stringify({ tankId: id }) }); toast(`Машина куплена — она в гараже`); onBalance?.(r.balance); load(); }
    catch (e: any) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  }
  const byId = new Map((g.tanks || []).map((t: any) => [t.id, t]));
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <div style={{ fontSize: 12, opacity: 0.6 }}>Машины для «Танков». Все характеристики открыты; у всех машин одинаковый «бюджет силы» — разные только роли.</div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {cat.catalog.filter((t: any) => !t.disabled).map((t: any) => {
          const mine = byId.get(t.id);
          const power = t.power?.base;
          return (
            <div key={t.id} className="lg" style={{ display: 'flex', gap: 12, padding: 14, borderRadius: 14, alignItems: 'center' }}>
              <TankPortrait tankId={t.id} size={72} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 800, fontSize: 15, lineHeight: 1.2 }}>{t.name}</div>
                <div style={{ fontSize: 11, fontWeight: 700, marginTop: 1, color: tankDesign(t.id).accent }}>{tankDesign(t.id).title}</div>
                <div style={{ fontSize: 11, opacity: 0.6, fontWeight: 600 }}>{t.className} · {abilityOfClass(t.className === 'Лёгкий' ? 'light' : t.className === 'Тяжёлый' ? 'heavy' : t.className === 'Истребитель' ? 'td' : 'medium').name} · сила {power ?? '—'}</div>
                <div style={{ fontSize: 12, opacity: 0.75, marginTop: 2 }}>{t.description}</div>
                <div style={{ fontSize: 11, opacity: 0.6, marginTop: 4 }}>Прочность {t.stats.hp} · скорость {t.stats.speed} · урон {t.stats.damage} · перезарядка {t.stats.reload} с</div>
              </div>
              {mine?.owned ? (
                <span style={{ fontSize: 12, fontWeight: 800, color: mine.selected ? '#4ade80' : undefined, whiteSpace: 'nowrap' }}>{mine.selected ? '✓ Выбрана' : 'В гараже'}</span>
              ) : (
                <button disabled={busy} onClick={() => buy(t.id)} style={{ padding: '10px 14px', borderRadius: 10, border: 'none', background: 'linear-gradient(90deg,#22d3ee,#8b5cf6)', color: '#fff', fontWeight: 800, cursor: 'pointer', whiteSpace: 'nowrap' }}>
                  {t.price === 0 ? 'Бесплатно' : `${t.price} жьгъе`}
                </button>
              )}
            </div>
          );
        })}
      </div>
      {onOpenGarage && <button onClick={onOpenGarage} style={{ marginTop: 14, width: '100%', padding: 14, borderRadius: 12, border: '1px solid var(--card-border)', background: 'transparent', color: 'var(--text)', fontWeight: 800, cursor: 'pointer' }}>Открыть гараж: улучшения и выбор машины</button>}
    </div>
  );
}

/** Портрет машины: та же модель, что и в бою. В крупном виде башня плавно «осматривается» */
export function TankPortrait({ tankId, size = 96, animate = false, color, camo }: { tankId: string; size?: number | string; animate?: boolean; color?: string; camo?: CamoSpec | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current; if (!c) return;
    if (!animate) { paintTankPortrait(c, tankId, { t: 900, sweep: false, color, camo }); return; }
    let raf = 0; const t0 = performance.now();
    const loop = (now: number) => { paintTankPortrait(c, tankId, { t: now - t0, color, camo }); raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [tankId, animate, color, camo]);
  return <canvas ref={ref} width={220} height={220} style={{ width: size, height: size, display: 'block' }} aria-hidden />;
}
