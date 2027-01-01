/**
 * «Танки» на телефоне: экран управления (два джойстика: ход и прицел с огнём), карточка в лобби
 * и гараж (машины, улучшения, выбор). Поле боя — на ТВ; здесь только своё состояние
 * (HP, перезарядка, возрождение) и таблица. Вход шлётся в сокет 20 раз в секунду.
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { api } from './api';
import { tanksFeed } from './tanksFeed';
import { cardCss } from './screens/ui';
import {
  TANK_CATALOG, CLASS_NAMES, UPGRADE_LINES, UPGRADE_MAX_LEVEL, tankPower, effectiveStats, type TankStats, type Upgrades, type UpgradeLine,
} from '../../../games/tanks/catalog';
import type { TanksEvent } from '../../../games/tanks/engine';

const FFA_COLORS = ['#38bdf8', '#f472b6', '#facc15', '#4ade80', '#fb923c', '#a78bfa', '#f87171', '#2dd4bf'];
const VIBRATE = (p: number | number[]) => { try { navigator.vibrate?.(p); } catch { /* не поддерживается */ } };
const MODE_NAMES: Record<string, string> = { ffa: 'Каждый за себя', teams: 'Команды' };
const UPGRADES_MODE_NAMES: Record<string, string> = { full: 'Улучшения учитываются', cap2: 'Улучшения не выше 2-го уровня', off: 'Только навык — без улучшений' };

// ─── Виртуальный джойстик ───────────────────────────────────────────────────────

function Stick({ label, color, onChange, size = 132 }: { label: string; color: string; onChange: (x: number, y: number, active: boolean) => void; size?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [knob, setKnob] = useState<{ x: number; y: number } | null>(null);
  const active = useRef<number | null>(null);
  const update = (ev: React.PointerEvent) => {
    const el = ref.current; if (!el) return;
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    let dx = ev.clientX - cx, dy = ev.clientY - cy;
    const max = r.width / 2 - 30;
    const len = Math.hypot(dx, dy);
    if (len > max) { dx = dx / len * max; dy = dy / len * max; }
    setKnob({ x: dx, y: dy });
    onChange(dx / max, dy / max, true);
  };
  return (
    <div ref={ref} role="application" aria-label={label}
      onPointerDown={e => { active.current = e.pointerId; (e.target as HTMLElement).setPointerCapture?.(e.pointerId); update(e); }}
      onPointerMove={e => { if (active.current === e.pointerId) update(e); }}
      onPointerUp={e => { if (active.current === e.pointerId) { active.current = null; setKnob(null); onChange(0, 0, false); } }}
      onPointerCancel={() => { active.current = null; setKnob(null); onChange(0, 0, false); }}
      style={{
        width: size, height: size, borderRadius: '50%', position: 'relative', touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none',
        background: 'rgba(10,14,22,0.55)', border: `2px solid ${color}88`,
        boxShadow: `inset 0 0 30px ${color}22, 0 6px 20px rgba(0,0,0,0.4)`,
      }}>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: `${color}66`, fontWeight: 800, fontSize: 10, letterSpacing: 1, pointerEvents: 'none' }}>
        {label.toUpperCase()}
      </div>
      <div style={{
        position: 'absolute', left: '50%', top: '50%', width: 56, height: 56, borderRadius: '50%', pointerEvents: 'none',
        transform: `translate(calc(-50% + ${knob?.x || 0}px), calc(-50% + ${knob?.y || 0}px))`,
        background: `radial-gradient(circle at 35% 35%, ${color}, ${color}aa 60%, #0b1220)`, border: '2px solid rgba(255,255,255,0.5)',
        boxShadow: `0 4px 14px ${color}66, inset 0 2px 4px rgba(255,255,255,0.4)`, transition: knob ? 'none' : 'transform 120ms ease-out',
      }} />
    </div>
  );
}

// ─── Экран управления ───────────────────────────────────────────────────────────

export function TanksPhone({ myUserId, send }: { myUserId: number; send: (input: unknown) => void }) {
  const priv = useSyncExternalStore(tanksFeed.subscribePriv, tanksFeed.getPriv);
  const pub = useSyncExternalStore(tanksFeed.subscribePub, tanksFeed.getPub);
  const input = useRef<{ move: { x: number; y: number }; aim: number | null; fire: boolean }>({ move: { x: 0, y: 0 }, aim: null, fire: false });
  const [lastKill, setLastKill] = useState<{ text: string; at: number } | null>(null);

  // вход в сокет — 20 раз в секунду (лимит сервера 30)
  useEffect(() => {
    const id = setInterval(() => send(input.current), 50);
    return () => { clearInterval(id); send({ move: { x: 0, y: 0 }, aim: null, fire: false }); };
  }, [send]);

  // события: вибрация, свои попадания и убийства
  useEffect(() => {
    const id = setInterval(() => {
      const evs = tanksFeed.drain();
      for (const ev of evs) {
        if (ev.type === 'fire' && ev.ownerId === myUserId) VIBRATE(15);
        else if (ev.type === 'hit' && ev.targetId === myUserId) VIBRATE(60);
        else if (ev.type === 'hit' && ev.ownerId === myUserId) VIBRATE(10);
        else if (ev.type === 'kill') {
          if (ev.killerId === myUserId && ev.victimId !== myUserId) { VIBRATE([40, 40, 80]); setLastKill({ text: `Вы уничтожили: ${ev.victimName}`, at: Date.now() }); }
          else if (ev.victimId === myUserId) { VIBRATE(200); setLastKill({ text: ev.killerName ? `Вас уничтожил: ${ev.killerName}` : 'Вы подорвались', at: Date.now() }); }
        }
      }
    }, 60);
    return () => clearInterval(id);
  }, [myUserId]);

  const tank = priv?.tank;
  const status = priv?.status;
  const hp = tank?.hp ?? 0, maxHp = tank?.maxHp ?? 1;
  const reloadFrac = tank ? (tank.reloadTotal ? 1 - Math.min(1, tank.reload / tank.reloadTotal) : 1) : 0;
  const board = (priv?.board || []) as Array<{ id: number; n: string; team: string; k: number; d: number; hp: number }>;
  const sorted = [...board].sort((a, b) => b.k - a.k || b.hp - a.hp);
  const mode = pub?.settings?.mode || 'ffa';

  return (
    <div style={{ position: 'fixed', inset: 0, display: 'flex', flexDirection: 'column', color: 'var(--text)', fontFamily: 'var(--font-body)', overflow: 'hidden', touchAction: 'none' }}>
      {/* верх: HP, перезарядка, счёт */}
      <div className="lg lg--quiet" style={{ margin: '12px 12px 0', padding: 12, borderRadius: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', fontSize: 13, marginBottom: 6 }}>
          <span style={{ fontWeight: 800 }}>{tank?.nickname || 'Танк'}</span>
          <span style={{ opacity: 0.75 }}>{mode === 'teams' ? 'Команды' : 'Каждый за себя'} · {fmtTime(priv?.timeLeft ?? 0)}</span>
        </div>
        <div style={{ height: 14, borderRadius: 7, background: 'rgba(0,0,0,0.45)', overflow: 'hidden', border: '1px solid rgba(255,255,255,0.12)' }}>
          <div style={{ height: '100%', width: `${Math.max(0, hp / maxHp * 100)}%`, background: hp / maxHp > 0.5 ? 'linear-gradient(90deg,#22c55e,#4ade80)' : hp / maxHp > 0.25 ? 'linear-gradient(90deg,#d97706,#fbbf24)' : 'linear-gradient(90deg,#dc2626,#f87171)', transition: 'width 120ms' }} />
        </div>
        <div style={{ height: 6, marginTop: 6, borderRadius: 3, background: 'rgba(0,0,0,0.45)', overflow: 'hidden' }}>
          <div style={{ height: '100%', width: `${reloadFrac * 100}%`, background: 'linear-gradient(90deg,#0ea5e9,#38bdf8)', transition: 'width 60ms linear' }} />
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6, fontSize: 12 }}>
          <span>{Math.ceil(hp)} / {maxHp} HP</span>
          <span>{reloadFrac >= 1 ? '● Готово' : 'Перезарядка…'}</span>
          <span>Уничтожено: <b>{tank?.kills ?? 0}</b> · Смертей: <b>{tank?.deaths ?? 0}</b></span>
        </div>
        {(tank?.shield ?? 0) > 0 && <div style={{ marginTop: 6, fontSize: 12, color: '#7dd3fc', fontWeight: 700 }}>🛡 Защита после возрождения — выстрел снимает её</div>}
      </div>

      {/* середина: таблица и подсказка */}
      <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
        {lastKill && Date.now() - lastKill.at < 4000 && (
          <div style={{ textAlign: 'center', fontWeight: 800, fontSize: 15, color: '#facc15', textShadow: '0 2px 8px rgba(0,0,0,0.8)' }}>{lastKill.text}</div>
        )}
        <Minimap pub={pub} myId={tank?.id} />
        <div className="lg lg--quiet" style={{ padding: 10, borderRadius: 14 }}>
          {sorted.map(p => {
            const me = p.n === tank?.nickname;
            return (
              <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0', fontSize: 13, opacity: p.hp <= 0 ? 0.5 : 1, fontWeight: me ? 800 : 500 }}>
                <span style={{ width: 9, height: 9, borderRadius: 2, background: mode === 'teams' ? (p.team === 'blue' ? '#3b82f6' : '#ef4444') : FFA_COLORS[p.id % FFA_COLORS.length] }} />
                <span style={{ flex: 1 }}>{p.n}{me ? ' (вы)' : ''}</span>
                <span style={{ opacity: 0.6, fontVariantNumeric: 'tabular-nums' }}>{p.k} / {p.d}</span>
              </div>
            );
          })}
        </div>
        <div style={{ textAlign: 'center', opacity: 0.55, fontSize: 12, marginTop: 'auto' }}>Поле боя — на общем экране. Смотрите туда, а не на телефон.</div>
      </div>

      {/* низ: джойстики */}
      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '0 18px calc(18px + env(safe-area-inset-bottom, 0px))', alignItems: 'flex-end' }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
          <Stick label="Ход" color="#38bdf8" onChange={(x, y, a) => { input.current.move = { x, y }; if (!a) input.current.move = { x: 0, y: 0 }; }} />
          <span style={{ fontSize: 11, opacity: 0.6 }}>ход</span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
          <Stick label="Огонь" color="#f472b6" size={150} onChange={(x, y, a) => {
            const len = Math.hypot(x, y);
            input.current.aim = a && len > 0.12 ? Math.atan2(y, x) : null;
            input.current.fire = a && len > 0.3;
          }} />
          <span style={{ fontSize: 11, opacity: 0.6 }}>прицел — тяните дальше для выстрела</span>
        </div>
      </div>

      {/* оверлеи */}
      {status === 'countdown' && (
        <Overlay><div style={{ fontSize: 96, fontWeight: 900 }}>{Math.ceil(priv?.countdownLeft ?? 3)}</div><div style={{ opacity: 0.8 }}>Приготовьтесь</div></Overlay>
      )}
      {tank && !tank.alive && status === 'playing' && (
        <Overlay><div style={{ fontSize: 22, fontWeight: 800, marginBottom: 6 }}>Машина уничтожена</div><div style={{ fontSize: 48, fontWeight: 900 }}>{Math.ceil(tank.respawnIn)}</div><div style={{ opacity: 0.7 }}>до возрождения</div></Overlay>
      )}
      {status === 'finished' && <Overlay><div style={{ fontSize: 26, fontWeight: 900 }}>Бой окончен</div><div style={{ opacity: 0.8, marginTop: 6 }}>Итоги — на общем экране</div></Overlay>}
    </div>
  );
}

/** Мини-карта арены: препятствия, бонусы, все танки (свой — крупнее, с направлением башни) */
function Minimap({ pub, myId }: { pub: any; myId?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current; if (!c || !pub) return;
    const ctx = c.getContext('2d'); if (!ctx) return;
    const W = 1600, H = 900;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(8,12,20,0.6)'; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(59,130,246,0.7)'; ctx.lineWidth = 8; ctx.strokeRect(4, 4, W - 8, H - 8);
    ctx.fillStyle = '#2a3343';
    for (const o of pub.obstacles || []) ctx.fillRect(o.x, o.y, o.w, o.h);
    for (const pu of pub.powerups || []) { ctx.fillStyle = pu.kind === 'repair' ? '#4ade80' : '#facc15'; ctx.beginPath(); ctx.arc(pu.x, pu.y, 18, 0, Math.PI * 2); ctx.fill(); }
    const mode = pub.settings?.mode || 'ffa';
    for (const p of pub.players || []) {
      if (!p.alive) continue;
      const me = p.id === myId;
      ctx.fillStyle = mode === 'teams' ? (p.team === 'blue' ? '#3b82f6' : '#ef4444') : FFA_COLORS[p.id % FFA_COLORS.length];
      ctx.beginPath(); ctx.arc(p.x, p.y, me ? 34 : 24, 0, Math.PI * 2); ctx.fill();
      if (me) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 8; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + Math.cos(p.turret) * 70, p.y + Math.sin(p.turret) * 70); ctx.stroke(); ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(p.x, p.y, 44, 0, Math.PI * 2); ctx.stroke(); }
    }
  }, [pub, myId]);
  return <canvas ref={ref} width={1600} height={900} style={{ width: '100%', aspectRatio: '16 / 9', height: 'auto', borderRadius: 14, display: 'block', border: '1px solid rgba(255,255,255,0.12)' }} />;
}

function Overlay({ children }: { children: ReactNode }) {
  return <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: 'rgba(4,7,12,0.55)', pointerEvents: 'none', textAlign: 'center', fontFamily: 'var(--font-display)' }}>{children}</div>;
}
function fmtTime(s: number) { const t = Math.max(0, Math.ceil(s)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; }

// ─── Данные гаража ──────────────────────────────────────────────────────────────

export interface GarageData {
  selected: string; balance: number;
  tanks: Array<{ id: string; owned: boolean; selected: boolean; upgrades: Upgrades; acquiredBy: string | null }>;
  details: Array<{ id: string; stats: TankStats; next: Array<{ line: UpgradeLine; level: number; max: number; cost: number }> }>;
}
export async function loadGarage(): Promise<GarageData> { return api('/api/tanks/garage') as Promise<GarageData>; }

// ─── Карточка в лобби ───────────────────────────────────────────────────────────

export function TanksLobbyCard({ room, onOpenGarage }: { room: any; onOpenGarage: () => void }) {
  const [g, setG] = useState<GarageData | null>(null);
  useEffect(() => { loadGarage().then(setG).catch(() => {}); }, []);
  const s = room?.settings || {};
  const cur = g?.tanks.find(t => t.selected);
  const def = TANK_CATALOG.find(t => t.id === cur?.id);
  return (
    <div className="lg" style={{ ...cardCss, padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontWeight: 800, fontSize: 15 }}>🪖 Танки</span>
        <button onClick={onOpenGarage} style={{ padding: '6px 12px', borderRadius: 10, background: 'var(--accent)', color: '#06121a', border: 'none', fontWeight: 800, fontSize: 13, cursor: 'pointer' }}>Гараж</button>
      </div>
      <div style={{ fontSize: 13, opacity: 0.85, lineHeight: 1.5 }}>
        {MODE_NAMES[s.mode] || 'Каждый за себя'} · {Math.round(s.durationS || 180)} с · {UPGRADES_MODE_NAMES[s.upgrades] || UPGRADES_MODE_NAMES.full}
      </div>
      {g && cur && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13 }}>
          <span style={{ fontSize: 22 }}>🚗</span>
          <span>Ваша машина: <b>{def?.name || cur.id}</b>{def ? ` · ${CLASS_NAMES[def.class]}` : ''}</span>
          <span style={{ marginLeft: 'auto', opacity: 0.7 }}>{cur.upgrades.gun + cur.upgrades.armor + cur.upgrades.engine + cur.upgrades.reload}/20 ур.</span>
        </div>
      )}
      <div style={{ fontSize: 12, opacity: 0.6 }}>Телефон — джойстики: слева ход, справа прицел и огонь. Поле боя — на ТВ.</div>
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
              <div style={{ fontSize: 13, opacity: 0.65 }}>{CLASS_NAMES[d.class]}</div>
              <div style={{ fontWeight: 800, fontSize: 16 }}>{d.name}</div>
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
              <div>
                <div style={{ fontFamily: 'var(--font-display)', fontSize: 24, fontWeight: 700 }}>{def.name}</div>
                <div style={{ fontSize: 12, opacity: 0.65, marginTop: 2 }}>{CLASS_NAMES[def.class]} · {def.description}</div>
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
