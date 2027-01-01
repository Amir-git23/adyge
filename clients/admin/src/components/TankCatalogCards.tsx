import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { api } from '../api';
import { toast } from './Toast';
import { CLASS_NAMES, STAT_SCALE, type TankClass } from '../../../../games/tanks/catalog';
import { MAPS } from '../../../../games/tanks/engine';
import { drawMapPreview, mapSummary } from '../../../../shared/src/tanks/mapPreview';

// ─── «Танки»: каталог машин простыми карточками ─────────────────────────────────
// Одна карточка = одна машина: силуэт, класс, цена, пять главных характеристик
// полосками и индекс силы. Правки — в раскрывающейся панели карточки. Эту же
// карточку показывает раздел «Танки» во вкладке «Магазин», чтобы танки не
// смешивались с обычными предметами. Правки накладываются на базовый каталог
// games/tanks/catalog.ts и хранятся на сервере (system_settings tanks.catalog).

export interface TankRow {
  id: string; name: string; class: TankClass; className: string; description: string; price: number; disabled: boolean;
  stats: { hp: number; speed: number; armor: number; damage: number; reload: number; shellSpeed: number; shellLife: number; turnRate: number; turretTurn: number; radius: number };
  power: { base: number; maxed: number } | undefined;
}
export type TankDraft = Record<string, Partial<TankRow> & { stats?: Partial<TankRow['stats']> }>;

const CLASS_COLOR: Record<TankClass, string> = { light: '#34d399', medium: '#38bdf8', heavy: '#f59e0b', td: '#a78bfa' };

/** Силуэт машины по классу: размеры зависят от класса, поэтому карточки читаются с одного взгляда */
export function TankSilhouette({ cls, color, size = 72 }: { cls: string; color?: string; size?: number }) {
  const c = color || CLASS_COLOR[(cls as TankClass) || 'medium'];
  const w = cls === 'heavy' ? 42 : cls === 'light' ? 28 : 34, l = cls === 'td' ? 58 : cls === 'light' ? 48 : 52;
  const barrel = cls === 'td' ? 34 : cls === 'heavy' ? 24 : 28;
  const m = size / 2;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden style={{ flexShrink: 0, filter: 'drop-shadow(0 4px 8px rgba(0,0,0,0.5))' }}>
      <rect x={m - l / 2 - 2} y={m - w / 2 - 6} width={l + 4} height={7} rx={3} fill="#0b0f15" />
      <rect x={m - l / 2 - 2} y={m + w / 2 - 1} width={l + 4} height={7} rx={3} fill="#0b0f15" />
      <rect x={m - l / 2} y={m - w / 2} width={l} height={w} rx={6} fill={c} stroke="rgba(0,0,0,0.55)" strokeWidth={1.5} />
      <rect x={m - l / 2 + 3} y={m - w / 2 + 3} width={l - 6} height={w * 0.3} rx={3} fill="rgba(255,255,255,0.18)" />
      <rect x={m} y={m - (cls === 'heavy' ? 5 : 4)} width={barrel} height={cls === 'heavy' ? 10 : 8} rx={2} fill="#1b2230" stroke="rgba(0,0,0,0.6)" />
      <circle cx={m} cy={m} r={cls === 'heavy' ? 15 : cls === 'light' ? 10 : 12} fill={c} stroke="rgba(0,0,0,0.55)" strokeWidth={1.5} />
      <circle cx={m - 3} cy={m - 3} r={3.5} fill="rgba(255,255,255,0.45)" />
    </svg>
  );
}

/** Полоска характеристики: длина = значение / максимум по каталогу */
function StatBar({ label, value, max, fmt, invert }: { label: string; value: number; max: number; fmt?: (v: number) => string; invert?: boolean }) {
  // invert: меньше — лучше (перезарядка), полоска показывает «хорошесть»
  const pct = Math.max(4, Math.min(100, (invert ? 1 - value / max : value / max) * 100));
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '92px 1fr 54px', alignItems: 'center', gap: 8, fontSize: 12 }}>
      <span style={{ opacity: 0.7 }}>{label}</span>
      <div style={{ height: 6, borderRadius: 999, background: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
        <div style={{ width: `${pct}%`, height: '100%', borderRadius: 999, background: 'linear-gradient(90deg, var(--accent), #8b5cf6)' }} />
      </div>
      <span style={{ fontVariantNumeric: 'tabular-nums', textAlign: 'right', opacity: 0.9 }}>{fmt ? fmt(value) : value}</span>
    </div>
  );
}

const KEY_STATS: Array<keyof TankRow['stats']> = ['hp', 'speed', 'armor', 'damage', 'reload'];
const EXTRA_STATS: Array<{ k: keyof TankRow['stats']; label: string; step: number }> = [
  { k: 'shellSpeed', label: 'Скорость снаряда', step: 10 }, { k: 'shellLife', label: 'Дальность (время снаряда), с', step: 0.1 },
  { k: 'turnRate', label: 'Скорость поворота', step: 0.1 }, { k: 'turretTurn', label: 'Скорость башни', step: 0.1 }, { k: 'radius', label: 'Размер (радиус)', step: 1 },
];
const fmtStat = (k: keyof TankRow['stats'], v: number) => k === 'armor' ? `${Math.round(v * 100)}%` : k === 'reload' || k === 'shellLife' ? `${v} с` : `${v}`;

const inp: CSSProperties = {
  width: '100%', padding: '7px 9px', fontSize: 13, background: 'var(--bg-deep)', color: 'var(--text)',
  border: '1px solid var(--border)', borderRadius: 8, outline: 'none', fontVariantNumeric: 'tabular-nums', boxSizing: 'border-box',
};

function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} title={label}
      style={{ width: 44, height: 24, borderRadius: 999, border: 'none', cursor: 'pointer', padding: 2, background: on ? 'var(--accent)' : 'rgba(255,255,255,0.15)', transition: 'background 150ms', flexShrink: 0 }}>
      <div style={{ width: 20, height: 20, borderRadius: '50%', background: '#fff', transform: `translateX(${on ? 20 : 0}px)`, transition: 'transform 150ms' }} />
    </button>
  );
}

function TankCard({ row, d, edit, onReset, disabled }: { row: TankRow; d: Partial<TankRow> & { stats?: Partial<TankRow['stats']> }; edit: (id: string, patch: any) => void; onReset: (id: string) => void; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const stats = { ...row.stats, ...(d.stats || {}) };
  const price = d.price ?? row.price;
  const name = d.name ?? row.name;
  const isOff = d.disabled ?? row.disabled;
  const dirtyCard = Object.keys(d).length > 0;
  const maxHp = 200, maxSpeed = 260, maxArmor = 0.4, maxDmg = 70, maxReload = 4;
  return (
    <div style={{ padding: 16, borderRadius: 16, background: 'var(--surface-2)', border: `1px solid ${isOff ? 'var(--border)' : 'var(--border-soft)'}`, opacity: isOff ? 0.55 : 1, display: 'flex', flexDirection: 'column', gap: 12, transition: 'opacity 200ms' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <TankSilhouette cls={row.class} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 18, fontWeight: 800, lineHeight: 1.15 }}>{name}</div>
          <div style={{ display: 'flex', gap: 6, marginTop: 5, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 999, color: '#0b0f15', background: CLASS_COLOR[row.class] }}>{row.className}</span>
            <span style={{ fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 999, background: 'rgba(255,255,255,0.08)' }}>сила {row.power?.base ?? '—'} → {row.power?.maxed ?? '—'}</span>
            {dirtyCard && <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 999, background: 'rgba(250,204,21,0.18)', color: '#facc15' }}>не сохранено</span>}
          </div>
        </div>
        <Toggle on={!isOff} onChange={v => edit(row.id, { disabled: !v })} label={isOff ? 'Включить машину' : 'Выключить машину'} />
      </div>
      <div style={{ fontSize: 12, opacity: 0.75, lineHeight: 1.45 }}>{row.description}</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
        <StatBar label="Прочность" value={stats.hp} max={maxHp} />
        <StatBar label="Скорость" value={stats.speed} max={maxSpeed} />
        <StatBar label="Броня" value={stats.armor} max={maxArmor} fmt={v => `${Math.round(v * 100)}%`} />
        <StatBar label="Урон" value={stats.damage} max={maxDmg} />
        <span title="Короче перезарядка — чаще стрельба; полоска длиннее у более скорострельных"><StatBar label="Перезарядка" value={stats.reload} max={maxReload} fmt={v => `${v} с`} invert /></span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingTop: 4, borderTop: '1px solid var(--border-soft)' }}>
        <div style={{ fontSize: 20, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>
          {price === 0 ? <span style={{ color: '#4ade80' }}>Бесплатно</span> : <>{price} <span style={{ fontSize: 12, fontWeight: 500, opacity: 0.6 }}>жьгъе</span></>}
        </div>
        <button type="button" className="btn-ghost" onClick={() => setOpen(o => !o)}>{open ? 'Свернуть' : 'Изменить'}</button>
      </div>
      {open && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 12, borderRadius: 12, background: 'var(--bg-deep)' }}>
          <label style={{ fontSize: 12, fontWeight: 700, display: 'flex', flexDirection: 'column', gap: 4 }}>Название
            <input value={name} onChange={e => edit(row.id, { name: e.target.value })} style={inp} />
          </label>
          <label style={{ fontSize: 12, fontWeight: 700, display: 'flex', flexDirection: 'column', gap: 4 }}>Цена, жьгъе (0 — бесплатно)
            <input type="number" min={0} value={price} onChange={e => edit(row.id, { price: Math.max(0, +e.target.value) })} style={inp} />
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            {KEY_STATS.map(k => (
              <label key={k} style={{ fontSize: 12, fontWeight: 700, display: 'flex', flexDirection: 'column', gap: 4 }}>{STAT_SCALE[k].label}
                <input type="number" step={k === 'armor' ? 0.01 : k === 'reload' ? 0.05 : 1} min={0} value={stats[k]} onChange={e => edit(row.id, { stats: { ...(d.stats || {}), [k]: +e.target.value } })} style={inp} />
              </label>
            ))}
          </div>
          <details style={{ fontSize: 12 }}>
            <summary style={{ cursor: 'pointer', fontWeight: 700, opacity: 0.8 }}>Тонкие настройки</summary>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 8 }}>
              {EXTRA_STATS.map(s => (
                <label key={s.k} style={{ fontWeight: 600, display: 'flex', flexDirection: 'column', gap: 4, opacity: 0.85 }}>{s.label}
                  <input type="number" step={s.step} min={0} value={stats[s.k]} onChange={e => edit(row.id, { stats: { ...(d.stats || {}), [s.k]: +e.target.value } })} style={inp} />
                </label>
              ))}
            </div>
          </details>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <button type="button" className="btn-ghost" onClick={() => onReset(row.id)} disabled={disabled}>Сбросить к базовым</button>
            <span style={{ fontSize: 11, opacity: 0.6 }}>Индекс силы пересчитается после сохранения.</span>
          </div>
        </div>
      )}
    </div>
  );
}

/** Каталог: загрузка, правки, сохранение. Используется и во вкладке «Танки», и в разделе магазина. */
export function TanksCatalogView({ compact }: { compact?: boolean } = {}) {
  const [rows, setRows] = useState<TankRow[] | null>(null);
  const [draft, setDraft] = useState<TankDraft>({});
  const [busy, setBusy] = useState(false);
  function load() {
    api('/api/admin/tanks/config').then((d: any) => setRows(d.catalog)).catch((e: any) => toast(e.message, 'error'));
  }
  useEffect(() => { load(); }, []);
  const edit = (id: string, patch: any) => setDraft(prev => ({ ...prev, [id]: { ...prev[id], ...patch } }));
  const dirty = Object.keys(draft).length > 0;
  async function save() {
    setBusy(true);
    try {
      const tanks: Record<string, any> = {};
      for (const [id, p] of Object.entries(draft)) {
        tanks[id] = { ...(p.price !== undefined ? { price: p.price } : {}), ...(p.disabled !== undefined ? { disabled: p.disabled } : {}), ...(p.name !== undefined ? { name: p.name } : {}), ...(p.stats ? { stats: p.stats } : {}) };
      }
      const r = await api('/api/admin/tanks/config', { method: 'PUT', body: JSON.stringify({ tanks }) });
      setRows(r.config.catalog); setDraft({});
      toast('Каталог танков сохранён');
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  }
  async function resetTank(id: string) {
    try { const r = await api(`/api/admin/tanks/config/${id}/reset`, { method: 'POST' }); setRows(r.config.catalog); setDraft({}); toast('Машина сброшена к базовым значениям'); }
    catch (e: any) { toast(e.message, 'error'); }
  }
  if (!rows) return <div style={{ opacity: 0.6 }}>Загрузка каталога…</div>;
  const minPower = Math.min(...rows.map(r => r.power?.base ?? 55)), maxPower = Math.max(...rows.map(r => r.power?.base ?? 55));
  return (
    <div>
      {!compact && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14, fontSize: 12 }}>
          <span style={{ padding: '4px 10px', borderRadius: 999, background: 'var(--surface-2)' }}>6 машин · 4 класса</span>
          <span style={{ padding: '4px 10px', borderRadius: 999, background: 'var(--surface-2)' }}>индекс силы {minPower}–{maxPower} — у всех равный бюджет</span>
          <span style={{ padding: '4px 10px', borderRadius: 999, background: 'var(--surface-2)' }}>полные улучшения: до {rows[0]?.power?.maxed ?? '—'}</span>
          <span style={{ padding: '4px 10px', borderRadius: 999, background: 'var(--surface-2)' }}>выключено: {rows.filter(r => r.disabled).length}</span>
        </div>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 14 }}>
        {rows.map(r => <TankCard key={r.id} row={r} d={draft[r.id] || {}} edit={edit} onReset={resetTank} disabled={busy} />)}
      </div>
      <div style={{ position: 'sticky', bottom: 12, display: dirty ? 'flex' : 'none', gap: 10, marginTop: 14, padding: 12, borderRadius: 12, background: 'var(--surface-2)', border: '1px solid var(--accent)', alignItems: 'center', boxShadow: '0 8px 30px rgba(0,0,0,0.4)' }}>
        <button type="button" className="btn-logout" onClick={save} disabled={busy}>{busy ? 'Сохранение…' : 'Сохранить каталог'}</button>
        <button type="button" className="btn-ghost" onClick={() => setDraft({})}>Отменить правки</button>
        <span style={{ fontSize: 12, opacity: 0.7 }}>Изменено машин: {Object.keys(draft).length}</span>
      </div>
    </div>
  );
}

/** Инструменты ведущего: выдать машину и сбросить улучшения — простые карточки */
export function TanksTools() {
  const [rows, setRows] = useState<TankRow[]>([]);
  const [grant, setGrant] = useState({ user: '', tankId: 'veter' });
  const [reset, setReset] = useState({ userId: '', tankId: 'aslan' });
  useEffect(() => { api('/api/admin/tanks/config').then((d: any) => setRows(d.catalog)).catch(() => {}); }, []);
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 14 }}>
      <div style={{ padding: 16, borderRadius: 16, background: 'var(--surface-2)', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontSize: 15, fontWeight: 800 }}>🎁 Выдать машину игроку</div>
        <input placeholder="ID или ник игрока" value={grant.user} onChange={e => setGrant({ ...grant, user: e.target.value })} style={inp} />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
          {rows.filter(r => !r.disabled).map(r => (
            <button key={r.id} type="button" onClick={() => setGrant({ ...grant, tankId: r.id })} title={r.description}
              style={{ padding: 6, borderRadius: 10, cursor: 'pointer', border: `2px solid ${grant.tankId === r.id ? 'var(--accent)' : 'transparent'}`, background: grant.tankId === r.id ? 'rgba(255,255,255,0.08)' : 'transparent', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, color: 'var(--text)' }}>
              <TankSilhouette cls={r.class} size={40} />
              <span style={{ fontSize: 11, fontWeight: 700 }}>{r.name}</span>
            </button>
          ))}
        </div>
        <button type="button" className="btn-ghost" onClick={async () => {
          try { await api('/api/admin/tanks/grant', { method: 'POST', body: JSON.stringify({ userId: grant.user.includes(',') || Number.isNaN(+grant.user) ? grant.user : +grant.user, tankId: grant.tankId }) }); toast('Машина выдана'); }
          catch (e: any) { toast(e.message, 'error'); }
        }} disabled={!grant.user}>Выдать</button>
        <div style={{ fontSize: 12, opacity: 0.65 }}>Без списания жьгъе; запишется в аудит и пометится в гараже игрока как «подарок ведущего».</div>
      </div>
      <div style={{ padding: 16, borderRadius: 16, background: 'var(--surface-2)', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontSize: 15, fontWeight: 800 }}>♻️ Сбросить улучшения игрока</div>
        <input placeholder="ID игрока" type="number" value={reset.userId} onChange={e => setReset({ ...reset, userId: e.target.value })} style={inp} />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
          {rows.map(r => (
            <button key={r.id} type="button" onClick={() => setReset({ ...reset, tankId: r.id })}
              style={{ padding: 6, borderRadius: 10, cursor: 'pointer', border: `2px solid ${reset.tankId === r.id ? 'var(--accent)' : 'transparent'}`, background: reset.tankId === r.id ? 'rgba(255,255,255,0.08)' : 'transparent', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, color: 'var(--text)' }}>
              <TankSilhouette cls={r.class} size={40} />
              <span style={{ fontSize: 11, fontWeight: 700 }}>{r.name}</span>
            </button>
          ))}
        </div>
        <button type="button" className="btn-ghost" onClick={async () => {
          try { await api('/api/admin/tanks/upgrades/reset', { method: 'POST', body: JSON.stringify({ userId: +reset.userId, tankId: reset.tankId }) }); toast('Улучшения сброшены'); }
          catch (e: any) { toast(e.message, 'error'); }
        }} disabled={!reset.userId}>Сбросить</button>
        <div style={{ fontSize: 12, opacity: 0.65 }}>Жьгъе за улучшения не возвращается — используйте при спорных ситуациях вместе с ручным начислением.</div>
      </div>
    </div>
  );
}

/** Выбор карты с превью — для настроек комнаты: ведущий и игроки видят карту до начала боя */
export function MapPicker({ value, onChange, mode }: { value: number; onChange: (id: number) => void; mode?: string }) {
  const refs = useRef<Array<HTMLCanvasElement | null>>([]);
  useEffect(() => {
    refs.current.forEach((c, i) => { if (c) drawMapPreview(c, i, { spawns: mode === 'teams' ? 'teams' : 'ffa' }); });
  }, [value, mode]);
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8 }}>
      {MAPS.map((m, i) => {
        const info = mapSummary(i);
        return (
          <button key={m.id} type="button" onClick={() => onChange(i)} title={info.hint}
            style={{ padding: 6, borderRadius: 12, cursor: 'pointer', border: `2px solid ${value === i ? 'var(--accent)' : 'var(--border-soft)'}`, background: value === i ? 'rgba(255,255,255,0.06)' : 'transparent', color: 'var(--text)', display: 'flex', flexDirection: 'column', gap: 4, textAlign: 'left', opacity: value === i ? 1 : 0.75, transition: 'opacity 150ms, border-color 150ms' }}>
            <canvas ref={el => { refs.current[i] = el; }} width={320} height={180} style={{ width: '100%', height: 'auto', borderRadius: 8, display: 'block', background: '#070a10' }} />
            <span style={{ fontSize: 12, fontWeight: 800, padding: '0 2px' }}>{m.name} <span style={{ fontWeight: 500, opacity: 0.6 }}>· {info.theme}</span></span>
            <span style={{ fontSize: 10, opacity: 0.6, padding: '0 2px', lineHeight: 1.3 }}>{info.hint}</span>
          </button>
        );
      })}
    </div>
  );
}
