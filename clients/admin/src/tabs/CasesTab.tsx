import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { api } from '../api';
import { toast } from '../components/Toast';
import { dataColor } from '../components/tint';

// ==================== Вкладка «Кейсы» ====================
// Просто и удобно: карточка кейса → понятный редактор из шагов,
// живые проценты у каждого предмета и встроенный симулятор-гистограмма.

const COLOR_PRESETS = ['var(--accent)', 'var(--violet)', 'var(--pink)', 'var(--orange)', 'var(--danger)', 'var(--ok)', '#eab308', '#f97316', 'var(--text-muted)', 'var(--warn)'];

export function CasesTab() {
  const [cases, setCases] = useState<any[]>([]);
  const [items, setItems] = useState<any[]>([]);
  const [rarities, setRarities] = useState<any[]>([]);
  const [showNew, setShowNew] = useState(false);
  const [openId, setOpenId] = useState<number | null>(null);
  const [err, setErr] = useState('');

  async function load() {
    try {
      const [c, i, r] = await Promise.all([
        api('/api/admin/cases'),
        api('/api/admin/items?includeArchived=1'),
        api('/api/admin/items/rarities'),
      ]);
      setCases(c.cases || []); setItems(i.items || []); setRarities(r.rarities || []);
      setErr('');
    } catch (e: any) { setErr(e.message); }
  }
  useEffect(() => { load(); }, []);

  const itemsById = useMemo(() => new Map(items.map((i: any) => [i.id, i])), [items]);

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h1 style={{ fontSize: 26, margin: 0 }}>Кейсы и лотереи</h1>
          <div style={{ fontSize: 12, opacity: 0.6, marginTop: 4 }}>
            {cases.filter(c => c.active).length} активных из {cases.length} · цвет кейса автоматически красит его ключ
          </div>
        </div>
        <button onClick={() => { setShowNew(!showNew); setOpenId(null); }} style={btn}>{showNew ? 'Свернуть форму' : '+ Создать кейс'}</button>
      </div>
      {err && <div style={{ padding: 10, background: 'color-mix(in srgb, var(--danger) 13%, transparent)', border: '1px solid color-mix(in srgb, var(--danger) 33%, transparent)', borderRadius: 9, marginBottom: 12, fontSize: 12, color: 'var(--danger)' }}>{err}</div>}

      {rarities.length === 0 && (
        <div style={{ padding: 12, background: 'rgba(250,204,21,0.09)', border: '1px solid rgba(250,204,21,0.45)', borderRadius: 10, marginBottom: 12, fontSize: 14, color: 'var(--warn)' }}>
          Сначала создай редкости во вкладке «Предметы и редкости → Редкости» — они задают шансы кейса.
          Стандартный набор заливается одной кнопкой.
        </div>
      )}
      {items.filter((i: any) => i.category === 'key').length === 0 && (
        <div style={{ padding: 12, background: 'rgba(34,211,238,0.08)', border: '1px solid rgba(34,211,238,0.4)', borderRadius: 10, marginBottom: 12, fontSize: 14 }}>
          Ключей пока нет. Ключ — это предмет с категорией «🔑 Ключ» во вкладке «Предметы и редкости».
          Создай его там (категория «Ключ», отметь Soulbound), затем выбери здесь.
        </div>
      )}

      {showNew && (
        <CaseEditor
          mode="new"
          items={items} rarities={rarities}
          onDone={() => { setShowNew(false); load(); }}
          onCancel={() => setShowNew(false)}
        />
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {cases.length === 0 && (
          <div style={{ ...cardStyle, textAlign: 'center', padding: 30, opacity: 0.7 }}>
            Кейсов пока нет. Нажми «+ Создать кейс».
          </div>
        )}
        {cases.map(c => (
          <CaseCard
            key={c.id}
            c={c}
            items={items} rarities={rarities} itemsById={itemsById}
            open={openId === c.id}
            onToggleOpen={() => setOpenId(openId === c.id ? null : c.id)}
            onChanged={load}
          />
        ))}
      </div>
    </div>
  );
}

// ==================== Шансы содержимого (теоретические) ====================

/** Полупрозрачный цвет редкости (приглушённый, если у редкости нет своего цвета) */
function cm(hex: string | undefined, alpha = 0.27): string {
  return `color-mix(in srgb, ${hex || 'var(--text-muted)'} ${Math.round(alpha * 100)}%, transparent)`;
}

function computeChances(tiers: any[], contents: any[]) {
  const tierTotal = tiers.reduce((s, t) => s + (t.weight || 0), 0);
  const tierProb: Record<number, number> = {};
  for (const t of tiers) tierProb[t.rarityId] = tierTotal > 0 ? t.weight / tierTotal : 0;
  return contents.map((it: any) => {
    const siblings = contents.filter((x: any) => x.rarityId === it.rarityId);
    const sTotal = siblings.reduce((s: number, x: any) => s + (x.weight || 0), 0);
    return { ...it, chance: (tierProb[it.rarityId] || 0) * (sTotal > 0 ? (it.weight || 0) / sTotal : 0) };
  }).sort((a: any, b: any) => b.chance - a.chance);
}

// ==================== Встроенный симулятор: гистограмма выпадений ====================

function SimPanel({ c, rarities, onClose }: any) {
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<any>(null);
  const rarityById = useMemo(() => new Map<any, any>(rarities.map((r: any) => [r.id, r] as [any, any])), [rarities]);
  const chances = useMemo(() => computeChances(c.tiers || [], c.items || []), [c]);

  async function run(n: number) {
    setBusy(true);
    try {
      const r = await api(`/api/admin/cases/${c.id}/simulate`, { method: 'POST', body: JSON.stringify({ n }) });
      setRes(r.result);
    } catch (e: any) { toast(e.message, 'error'); }
    setBusy(false);
  }

  // Теоретические проценты по редкостям
  const tierTotal = (c.tiers || []).reduce((s: number, t: any) => s + (t.weight || 0), 0);

  return (
    <div style={{ marginTop: 12, padding: 14, borderRadius: 14, background: 'rgba(34,211,238,0.05)', border: '1px solid rgba(34,211,238,0.35)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
        <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--accent)' }}>
          🎲 Проверка наудачу — сколько реально выпадает
          <span style={{ fontSize: 12, opacity: 0.6, marginLeft: 8, fontWeight: 500 }}>по активной версии кейса</span>
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          {[1000, 10000].map(n => (
            <button key={n} onClick={() => run(n)} disabled={busy} style={{ ...sBtn, background: 'var(--accent)' }}>
              {busy ? '…' : `Открыть ×${n.toLocaleString('ru-RU')}`}
            </button>
          ))}
          <button onClick={onClose} style={ghostBtn}>Скрыть</button>
        </div>
      </div>

      {!res && <div style={{ fontSize: 12, opacity: 0.6 }}>Нажми кнопку — сервер прокрутит виртуальные открытия и покажет, что выпадает на самом деле.</div>}

      {res && (
        <div>
          {/* Гистограмма по редкостям: факт vs теория */}
          <div style={{ marginBottom: 12 }}>
            <div style={{ fontSize: 12, fontWeight: 800, opacity: 0.7, marginBottom: 6 }}>РЕДКОСТИ — факт (полоса) против теории (метка ▲)</div>
            {Object.entries(res.byRarity).sort((a: any, b: any) => b[1] - a[1]).map(([name, cnt]: any) => {
              const actual = cnt / res.total * 100;
              const th = (c.tiers || []).find((t: any) => rarityById.get(t.rarityId)?.name === name);
              const thPct = th && tierTotal > 0 ? th.weight / tierTotal * 100 : null;
              const rcolor = rarityById.get(th?.rarityId)?.color || 'var(--text-muted)';
              return (
                <div key={name} style={{ marginBottom: 7 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, fontWeight: 700, marginBottom: 2 }}>
                    <span style={{ color: rcolor }}>{name}</span>
                    <span style={{ opacity: 0.75 }}>{actual.toFixed(2)}%{thPct !== null && <span style={{ opacity: 0.6 }}> (теория {thPct.toFixed(2)}%)</span>}</span>
                  </div>
                  <div style={{ position: 'relative', height: 14, borderRadius: 7, background: 'rgba(0,0,0,0.4)', overflow: 'hidden' }}>
                    <div style={{ height: '100%', width: `${Math.min(100, actual)}%`, background: `linear-gradient(90deg, ${rcolor}cc, ${rcolor}77)`, borderRadius: 7 }} />
                    {thPct !== null && (
                      <div style={{ position: 'absolute', left: `calc(${Math.min(100, thPct)}% - 5px)`, top: 0, bottom: 0, width: 10, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <div style={{ width: 0, height: 0, borderLeft: '5px solid transparent', borderRight: '5px solid transparent', borderTop: `7px solid ${rcolor}`, filter: 'drop-shadow(0 0 3px rgba(0,0,0,0.8))' }} />
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Топ предметов */}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
            {Object.entries(res.byItem).sort((a: any, b: any) => b[1] - a[1]).slice(0, 10).map(([name, cnt]: any) => (
              <span key={name} style={{ fontSize: 12, fontWeight: 700, padding: '3px 9px', borderRadius: 7, background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(255,255,255,0.14)' }}>
                {name}: <b>{(cnt / res.total * 100).toFixed(1)}%</b>
              </span>
            ))}
          </div>
          <div style={{ fontSize: 12, opacity: 0.7 }}>
            Гарантия (pity) сработала: <b>{res.pityTriggers}</b> раз из {res.total.toLocaleString('ru-RU')} ({(res.pityTriggers / res.total * 100).toFixed(1)}%)
          </div>
        </div>
      )}
    </div>
  );
}

// ==================== Карточка кейса ====================

function CaseCard({ c, items, rarities, itemsById, open, onToggleOpen, onChanged }: any) {
  const isLottery = (c.kind || 'box') === 'lottery';
  const color: string = c.color || (isLottery ? 'var(--orange)' : 'var(--accent)');
  const tiers = c.tiers || [];
  const contents = c.items || [];
  const tierTotal = tiers.reduce((s: number, t: any) => s + (t.weight || 0), 0);
  const pity = (c.pityRules && c.pityRules[0]) || null;
  const rarityById = new Map<any, any>(rarities.map((r: any) => [r.id, r] as [any, any]));
  const pityRarityName = pity ? rarityById.get(pity.minRarityId)?.name : null;
  const [simOpen, setSimOpen] = useState(false);

  const chances = useMemo(() => computeChances(tiers, contents), [tiers, contents]);

  async function toggleActive() {
    try { await api(`/api/admin/cases/${c.id}`, { method: 'PATCH', body: JSON.stringify({ active: !c.active }) }); onChanged(); }
    catch (e: any) { toast(e.message, 'error'); }
  }
  async function archive() {
    if (!confirm(`Архивировать «${c.name}»? Кейс скроется из магазина и сrossoff.`)) return;
    try { await api(`/api/admin/cases/${c.id}/archive`, { method: 'POST' }); onChanged(); }
    catch (e: any) { toast(e.message, 'error'); }
  }

  return (
    <div style={{
      ...cardStyle,
      borderLeft: `4px solid ${color}`,
      boxShadow: open ? `0 0 24px ${color}33` : 'none',
    }}>
      {/* Шапка карточки */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div style={{
          width: 46, height: 46, borderRadius: 12, flexShrink: 0, fontSize: 24,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: `${color}1c`, border: `1px solid ${color}55`,
          filter: `drop-shadow(0 0 6px ${color}66)`,
        }}>{isLottery ? '🎟' : '🎁'}</div>

        <div style={{ flex: 1, minWidth: 220 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 16, fontWeight: 800 }}>{c.name}</span>
            <span style={{ padding: '2px 8px', fontSize: 12, fontWeight: 800, background: `${color}2a`, color, borderRadius: 6, letterSpacing: 1 }}>
              {isLottery ? 'ЛОТЕРЕЯ' : 'КЕЙС'}
            </span>
            {!c.active && <span style={{ padding: '2px 8px', fontSize: 12, fontWeight: 800, background: 'color-mix(in srgb, var(--danger) 16%, transparent)', color: 'var(--danger)', borderRadius: 6 }}>ВЫКЛ</span>}
            {c.archivedAt && <span style={{ padding: '2px 8px', fontSize: 12, fontWeight: 800, background: 'color-mix(in srgb, var(--text-muted) 16%, transparent)', color: 'var(--text-muted)', borderRadius: 6 }}>АРХИВ</span>}
          </div>
          <div style={{ fontSize: 12, opacity: 0.6, marginTop: 3, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <code style={{ color }}>{c.code}</code>
            <span>{isLottery ? `билет ${c.ticketPrice} жьгъе` : `🔑 ${c.keyName}`}</span>
            <span>v{c.activeVersionNumber || '—'}</span>
            <span>{contents.length} предметов</span>
            {pity && <span>pity: {pity.thresholdN}+ → {pityRarityName || `редкость ${pity.minRarityId}`}</span>}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button onClick={onToggleOpen} style={{ ...sBtn, background: open ? 'var(--violet)' : 'var(--accent)' }}>{open ? 'Закрыть редактор' : 'Редактор'}</button>
          <button onClick={() => setSimOpen(!simOpen)} style={{ ...sBtn, background: simOpen ? '#0e7490' : '#0e7490' }}>🎲 Наудачу</button>
          <button onClick={toggleActive} style={ghostBtn}>{c.active ? 'Выключить' : 'Включить'}</button>
          <button onClick={archive} style={{ ...ghostBtn, color: 'var(--danger)', borderColor: 'color-mix(in srgb, var(--danger) 33%, transparent)' }}>Архив</button>
        </div>
      </div>

      {/* Полоса шансов по редкостям + топ предметов */}
      {!open && chances.length > 0 && (
        <div style={{ marginTop: 10 }}>
          {tierTotal > 0 && (
            <div style={{ height: 12, borderRadius: 6, overflow: 'hidden', display: 'flex', marginBottom: 7 }}>
              {tiers.map((t: any, i: number) => {
                const r = rarityById.get(t.rarityId);
                const pct = t.weight / tierTotal * 100;
                return <div key={i} style={{ width: `${pct}%`, background: r?.color || 'var(--text-muted)' }} title={`${r?.name}: ${pct.toFixed(1)}%`} />;
              })}
            </div>
          )}
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {chances.slice(0, 8).map((it: any) => (
              <span key={it.itemId} style={{
                display: 'inline-flex', alignItems: 'center', gap: 5,
                fontSize: 12.5, fontWeight: 700, padding: '3px 8px', borderRadius: 7,
                background: 'rgba(0,0,0,0.3)', border: `1px solid ${cm(it.rarityColor)}`,
              }}>
                <span style={{ width: 7, height: 7, borderRadius: '50%', background: it.rarityColor || 'var(--text-muted)' }} />
                {(itemsById.get(it.itemId)?.name) || `#${it.itemId}`}
                <span style={{ opacity: 0.6 }}>{(it.chance * 100).toFixed(1)}%</span>
              </span>
            ))}
            {chances.length > 8 && <span style={{ fontSize: 12.5, opacity: 0.6, alignSelf: 'center' }}>+{chances.length - 8} ещё</span>}
          </div>
        </div>
      )}

      {/* Симулятор */}
      {simOpen && <SimPanel c={c} rarities={rarities} onClose={() => setSimOpen(false)} />}

      {/* Редактор */}
      {open && (
        <CaseEditor
          mode="edit"
          c={c} items={items} rarities={rarities}
          onDone={() => { onChanged(); }}
          onCancel={onToggleOpen}
        />
      )}
    </div>
  );
}

// ==================== Редактор кейса: 4 понятных шага ====================

function SectionTitle({ n, title, hint }: { n: number; title: string; hint?: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, margin: '18px 0 8px', flexWrap: 'wrap' }}>
      <span style={{
        width: 26, height: 26, borderRadius: '50%', flexShrink: 0,
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        fontSize: 14, fontWeight: 900, color: 'var(--on-accent)', background: 'linear-gradient(135deg,var(--accent),var(--violet))',
      }}>{n}</span>
      <span style={{ fontSize: 15, fontWeight: 800 }}>{title}</span>
      {hint && <span style={{ fontSize: 12, opacity: 0.55 }}>{hint}</span>}
    </div>
  );
}

function WeightStepper({ value, onChange, color }: { value: number; onChange: (v: number) => void; color?: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
      <button onClick={() => onChange(Math.max(1, value - Math.max(1, Math.round(value * 0.2))))} style={stepBtn}>−</button>
      <input
        type="number" min={1} value={value}
        onChange={e => onChange(Math.max(1, parseInt(e.target.value) || 1))}
        style={{ ...inp(64), padding: 6, textAlign: 'center', borderColor: color ? `${color}66` : undefined }}
        title="Вес"
      />
      <button onClick={() => onChange(value + Math.max(1, Math.round(value * 0.2)))} style={stepBtn}>+</button>
    </div>
  );
}

function CaseEditor({ mode, c, items, rarities, onDone, onCancel }: any) {
  const isNew = mode === 'new';
  const isLottery0 = isNew ? 'box' : (c.kind || 'box');
  const [kind, setKind] = useState<'box' | 'lottery'>(isLottery0);
  const [name, setName] = useState(isNew ? '' : c.name);
  const [code, setCode] = useState(isNew ? '' : c.code);
  const [description, setDescription] = useState(isNew ? '' : (c.description || ''));
  const [ticketPrice, setTicketPrice] = useState(isNew ? '' : String(c.ticketPrice || ''));
  const [keyItemId, setKeyItemId] = useState(isNew ? '' : String(c.keyItemId || ''));
  const [color, setColor] = useState<string>(isNew ? COLOR_PRESETS[0] : (c.color || COLOR_PRESETS[0]));
  const [dailyLimit, setDailyLimit] = useState(isNew ? '' : String(((c as any).dailyLimit ?? '') === 'null' ? '' : ((c as any).dailyLimit ?? '')));
  const [tiers, setTiers] = useState<Array<{ rarityId: number; weight: number }>>(
    isNew
      ? rarities.map((r: any, i: number) => ({ rarityId: r.id, weight: [50, 30, 12, 6, 2][i] ?? 5 }))
      : (c.tiers || []).map((t: any) => ({ rarityId: t.rarityId, weight: t.weight })),
  );
  const [contents, setContents] = useState<Array<{ itemId: number; rarityId: number; weight: number }>>(
    isNew ? [] : (c.items || []).map((it: any) => ({ itemId: it.itemId, rarityId: it.rarityId, weight: it.weight })),
  );
  const [pityRarityId, setPityRarityId] = useState(isNew ? '' : String((c.pityRules?.[0]?.minRarityId) || ''));
  const [pityN, setPityN] = useState(isNew ? '' : String((c.pityRules?.[0]?.thresholdN) || ''));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [okMsg, setOkMsg] = useState('');
  const [search, setSearch] = useState('');

  const keys = items.filter((i: any) => i.category === 'key' && !i.archived);
  const rarityById = useMemo(() => new Map<any, any>(rarities.map((r: any) => [r.id, r] as [any, any])), [rarities]);

  const tierTotal = tiers.reduce((s, t) => s + t.weight, 0);
  const tierProb = (rid: number) => {
    const t = tiers.find(x => x.rarityId === rid);
    return tierTotal > 0 && t ? t.weight / tierTotal : 0;
  };
  const itemChance = (rid: number, weight: number) => {
    const siblings = contents.filter(x => x.rarityId === rid);
    const sTotal = siblings.reduce((s, x) => s + x.weight, 0);
    return tierProb(rid) * (sTotal > 0 ? weight / sTotal : 0);
  };

  // Предметы, сгруппированные по редкости — так состав кейса читается с одного взгляда
  const byRarity = useMemo(() => {
    const m = new Map<number, Array<{ itemId: number; rarityId: number; weight: number; index: number }>>();
    contents.forEach((sel, index) => {
      const arr = m.get(sel.rarityId) || [];
      arr.push({ ...sel, index });
      m.set(sel.rarityId, arr);
    });
    return m;
  }, [contents]);

  function autoCode() {
    if (!isNew) return;
    const base = name.trim().toLowerCase()
      .replace(/[^a-zа-я0-9\s_-]/gi, '')
      .replace(/\s+/g, '_');
    setCode(base || code);
  }

  async function saveMain() {
    setBusy(true); setErr(''); setOkMsg('');
    try {
      if (isNew) {
        if (!code.trim() || !name.trim() || !keyItemId) throw new Error('Заполни код, название и выбери ключ');
        if (!tiers.length || !contents.length) throw new Error('Добавь редкости и хотя бы один предмет');
        if (kind === 'lottery' && !ticketPrice) throw new Error('Для лотереи нужна цена билета');
        await api('/api/admin/cases', {
          method: 'POST',
          body: JSON.stringify({
            code: code.trim(), name: name.trim(), description: description.trim() || undefined,
            keyItemId: parseInt(keyItemId, 10), kind,
            ticketPrice: kind === 'lottery' ? parseInt(ticketPrice, 10) : null,
            color, tiers, items: contents,
            pity: pityRarityId && pityN ? { minRarityId: parseInt(pityRarityId, 10), thresholdN: parseInt(pityN, 10) } : null,
            dailyLimit: dailyLimit ? parseInt(dailyLimit, 10) : null,
          }),
        });
        onDone();
      } else {
        const patch: any = {
          name: name.trim(), description: description.trim(),
          color, kind, active: c.active,
        };
        if (kind === 'lottery') {
          if (!ticketPrice) throw new Error('Для лотереи нужна цена билета');
          patch.ticketPrice = parseInt(ticketPrice, 10);
        }
        if (keyItemId) patch.keyItemId = parseInt(keyItemId, 10);
        await api(`/api/admin/cases/${c.id}`, { method: 'PATCH', body: JSON.stringify(patch) });
        if (dailyLimit) await api(`/api/admin/cases/${c.id}/limits`, { method: 'POST', body: JSON.stringify({ defaultDailyLimit: parseInt(dailyLimit, 10) }) });
        setOkMsg('Основное сохранено');
        onDone();
      }
    } catch (e: any) { setErr(e.message); }
    setBusy(false);
  }

  async function saveVersion(activate: boolean) {
    setBusy(true); setErr(''); setOkMsg('');
    try {
      if (!contents.length) throw new Error('Добавь хотя бы один предмет');
      if (!tiers.length) throw new Error('Нужны веса редкостей');
      await api(`/api/admin/cases/${c.id}/versions`, {
        method: 'POST',
        body: JSON.stringify({
          tiers, items: contents,
          pity: pityRarityId && pityN ? { minRarityId: parseInt(pityRarityId, 10), thresholdN: parseInt(pityN, 10) } : null,
          activate,
        }),
      });
      setOkMsg(activate ? 'Новая версия создана и активирована' : 'Черновик версии сохранён (не активен)');
      onDone();
    } catch (e: any) { setErr(e.message); }
    setBusy(false);
  }

  const filteredItems = items.filter((i: any) => {
    if (i.archived) return false;
    if (!search.trim()) return true;
    return String(i.name).toLowerCase().includes(search.toLowerCase()) || String(i.code || '').includes(search.toLowerCase());
  });

  const pityRarityName = pityRarityId ? rarityById.get(parseInt(pityRarityId, 10))?.name : null;

  return (
    <div style={{ marginTop: 14, borderTop: `1px solid ${color}33`, paddingTop: 4 }}>
      {/* ШАГ 1 — тип и основное */}
      <SectionTitle n={1} title="Что это и как открывается" hint="тип, название, цена входа" />
      {isNew && (
        <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
          {(['box', 'lottery'] as const).map(k => (
            <button key={k} onClick={() => setKind(k)} style={{
              flex: 1, padding: 12, fontSize: 14, fontWeight: 700, cursor: 'pointer',
              background: kind === k ? `${color}22` : 'var(--bg-deep)',
              color: kind === k ? color : 'var(--text-muted)',
              border: kind === k ? `1px solid ${color}` : '1px solid var(--border)',
              borderRadius: 10, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4,
            }}>
              <span style={{ fontSize: 22 }}>{k === 'box' ? '🎁' : '🎟'}</span>
              <span>{k === 'box' ? 'Кейс — открывается ключом' : 'Лотерея — за жьгъэ, без ключа'}</span>
            </button>
          ))}
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8, marginBottom: 8 }}>
        {isNew ? (
          <>
            <input placeholder="Название, напр. «Золотой аул»" value={name} onChange={e => { setName(e.target.value); autoCode(); }} style={inp()} />
            <input placeholder="Код (a-z, цифры, _)" value={code} onChange={e => setCode(e.target.value)} style={inp()} />
          </>
        ) : (
          <input placeholder="Название" value={name} onChange={e => setName(e.target.value)} style={inp()} />
        )}
        {kind === 'box' ? (
          <select value={keyItemId} onChange={e => setKeyItemId(e.target.value)} style={inp()}>
            <option value="">— ключ для открытия —</option>
            {keys.map((k: any) => <option key={k.id} value={k.id}>{k.name} (#{k.id}){k.color ? '' : ' · без цвета'}</option>)}
          </select>
        ) : (
          <input placeholder="Цена билета (жьгъе)" value={ticketPrice} onChange={e => setTicketPrice(e.target.value.replace(/\D/g, ''))} style={inp()} />
        )}
        <input placeholder="Лимит открытий в сутки (пусто = без лимита)" value={dailyLimit} onChange={e => setDailyLimit(e.target.value.replace(/\D/g, ''))} style={inp()} />
        <input placeholder="Описание (видят игроки)" value={description} onChange={e => setDescription(e.target.value)} style={inp()} />
      </div>

      {/* Цвет */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 4 }}>
        <div style={{ fontSize: 12, fontWeight: 700, opacity: 0.75 }}>Цвет кейса и его ключа:</div>
        {COLOR_PRESETS.map(cl => (
          <button key={cl} onClick={() => setColor(cl)} title={cl} style={{
            width: 26, height: 26, borderRadius: '50%', cursor: 'pointer',
            background: cl, border: color === cl ? '2px solid #fff' : '1px solid rgba(255,255,255,0.3)',
            boxShadow: color === cl ? `0 0 10px ${cl}` : 'none',
          }} />
        ))}
        <input type="color" value={color.toUpperCase()} onChange={e => setColor(e.target.value)} style={{ width: 34, height: 26, cursor: 'pointer', border: 'none', background: 'transparent' }} />
      </div>

      {/* ШАГ 2 — шансы редкостей */}
      <SectionTitle n={2} title="Шансы редкостей" hint="сначала решаем, какая редкость выпадет" />
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
        {tiers.map((t, i) => {
          const r = rarityById.get(t.rarityId);
          const pct = tierTotal > 0 ? (t.weight / tierTotal * 100) : 0;
          return (
            <div key={i} style={{
              display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px',
              borderRadius: 10, background: 'rgba(0,0,0,0.3)', border: `1px solid ${cm(r?.color)}`,
            }}>
              <span style={{ width: 12, height: 12, borderRadius: '50%', background: r?.color || 'var(--text-muted)', boxShadow: `0 0 8px ${cm(r?.color, 0.53)}` }} />
              <select value={t.rarityId} onChange={e => { const n = [...tiers]; n[i].rarityId = parseInt(e.target.value, 10); setTiers(n); }} style={{ ...inp(120), padding: 6 }}>
                {rarities.map((r2: any) => <option key={r2.id} value={r2.id}>{r2.name}</option>)}
              </select>
              <WeightStepper value={t.weight} onChange={(v: number) => { const n = [...tiers]; n[i].weight = v; setTiers(n); }} color={r?.color} />
              <span style={{ fontSize: 15, fontWeight: 900, width: 58, textAlign: 'right', ...dataColor(r?.color) }}>{pct.toFixed(1)}%</span>
              <button onClick={() => setTiers(tiers.filter((_, j) => j !== i))} style={delBtn}>✕</button>
            </div>
          );
        })}
        {rarities.length > 0 && (
          <button onClick={() => {
            const missing = rarities.find((r: any) => !tiers.some(t => t.rarityId === r.id));
            if (missing) setTiers([...tiers, { rarityId: missing.id, weight: 5 }]);
          }} style={addBtn}>+ редкость</button>
        )}
      </div>
      {tiers.length > 0 && (
        <div style={{ height: 12, borderRadius: 6, overflow: 'hidden', display: 'flex', marginBottom: 4 }}>
          {tiers.map((t, i) => {
            const r = rarityById.get(t.rarityId);
            const pct = tierTotal > 0 ? (t.weight / tierTotal * 100) : 0;
            return <div key={i} style={{ width: `${pct}%`, background: r?.color || 'var(--text-muted)' }} title={`${r?.name}: ${pct.toFixed(1)}%`} />;
          })}
        </div>
      )}

      {/* ШАГ 3 — предметы */}
      <SectionTitle n={3} title="Что лежит внутри" hint="внутри выбранной редкости предметы делят её шанс по весам" />
      {/* Сгруппированный список */}
      {[...byRarity.entries()].map(([rid, list]) => {
        const r = rarityById.get(rid);
        const groupPct = tierProb(rid) * 100;
        return (
          <div key={rid} style={{ marginBottom: 10, borderRadius: 12, border: `1px solid ${cm(r?.color)}`, overflow: 'hidden' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '7px 12px', background: `color-mix(in srgb, ${r?.color || 'var(--text-muted)'} 8%, transparent)` }}>
              <span style={{ fontSize: 14, fontWeight: 800, display: 'inline-flex', alignItems: 'center', ...dataColor(r?.color), gap: 7 }}>
                <span style={{ width: 9, height: 9, borderRadius: '50%', background: r?.color || 'var(--text-muted)' }} />
                {r?.name || `редкость ${rid}`} · {list.length} шт
              </span>
              <span style={{ fontSize: 12, fontWeight: 800, opacity: 0.7 }}>вся группа: {groupPct.toFixed(1)}%</span>
            </div>
            <div style={{ padding: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
              {list.map(sel => {
                const ch = itemChance(sel.rarityId, sel.weight);
                const info: any = [...items].find(x => x.id === sel.itemId);
                return (
                  <div key={sel.index} style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <select value={sel.itemId} onChange={e => {
                      const n = [...contents];
                      const newItemId = parseInt(e.target.value, 10);
                      const info2: any = [...items].find(x => x.id === newItemId);
                      n[sel.index] = { itemId: newItemId, rarityId: info2?.rarityId || sel.rarityId, weight: sel.weight };
                      setContents(n);
                    }} style={{ ...inp(), maxWidth: 260, padding: 7 }} disabled={!isNew}>
                      {items.map((itm: any) => <option key={itm.id} value={itm.id}>{itm.name} (#{itm.id})</option>)}
                    </select>
                    <WeightStepper value={sel.weight} onChange={(v: number) => { const n = [...contents]; n[sel.index] = { ...sel, weight: v }; setContents(n); }} />
                    <span style={{ fontSize: 14, fontWeight: 900, width: 70, textAlign: 'right', ...dataColor(r?.color) }}>
                      {(ch * 100).toFixed(2)}%
                    </span>
                    {info && <span style={{ fontSize: 12, opacity: 0.6 }}>{info.category}</span>}
                    <button onClick={() => setContents(contents.filter((_, j) => j !== sel.index))} style={delBtn}>✕</button>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
      {!isNew && contents.length === 0 && (
        <div style={{ fontSize: 12, opacity: 0.55, padding: '8px 0' }}>
          Предметы берутся из активной версии. Добавь предметы и сохрани как новую версию.
        </div>
      )}

      {/* Добавление предметов: поиск + клик */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 6 }}>
        <input placeholder="Найти предмет для добавления…" value={search} onChange={e => setSearch(e.target.value)} style={inp()} />
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', maxHeight: 150, overflowY: 'auto', padding: 6, background: 'rgba(0,0,0,0.25)', borderRadius: 10, marginBottom: 4 }}>
        {filteredItems.map((it: any) => (
          <button key={it.id} onClick={() => {
            if (contents.some(x => x.itemId === it.id)) return;
            setContents([...contents, { itemId: it.id, rarityId: it.rarityId || rarities[0]?.id, weight: 10 }]);
            setSearch('');
          }} style={{
            display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 700,
            padding: '5px 9px', borderRadius: 8, cursor: 'pointer',
            background: contents.some(x => x.itemId === it.id) ? `${it.rarityColor || 'var(--text-muted)'}33` : 'rgba(255,255,255,0.05)',
            border: `1px solid color-mix(in srgb, ${it.rarityColor || 'var(--text-muted)'} 33%, transparent)`, color: 'var(--text)',
            opacity: contents.some(x => x.itemId === it.id) ? 0.55 : 1,
          }}>
            <span style={{ width: 7, height: 7, borderRadius: '50%', background: it.rarityColor || 'var(--text-muted)' }} />
            {it.name}
          </button>
        ))}
      </div>

      {/* ШАГ 4 — гарантия */}
      <SectionTitle n={4} title="Гарантия (pity)" hint="страховка от долгой засухи" />
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', background: 'rgba(0,0,0,0.25)', borderRadius: 12, padding: '10px 12px' }}>
        <span style={{ fontSize: 14, opacity: 0.85 }}>Если редкость</span>
        <select value={pityRarityId} onChange={e => setPityRarityId(e.target.value)} style={inp(160)}>
          <option value="">— выкл —</option>
          {rarities.map((r: any) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
        <span style={{ fontSize: 14, opacity: 0.85 }}>не выпадала</span>
        <input placeholder="N" value={pityN} onChange={e => setPityN(e.target.value.replace(/\D/g, ''))} style={inp(70)} />
        <span style={{ fontSize: 14, opacity: 0.85 }}>открытий подряд — следующее открытие гарантированно даст её или выше.</span>
        {pityRarityId && pityN && (
          <span style={{ fontSize: 12, fontWeight: 800, color: 'var(--warn)' }}>
            Итого: не повезло {pityN} раз → гарантия {pityRarityName}+
          </span>
        )}
      </div>

      {/* Ошибки / успех */}
      {err && <div style={{ marginTop: 10, padding: 10, background: 'color-mix(in srgb, var(--danger) 13%, transparent)', border: '1px solid color-mix(in srgb, var(--danger) 33%, transparent)', borderRadius: 9, fontSize: 12, color: 'var(--danger)' }}>{err}</div>}
      {okMsg && <div style={{ marginTop: 10, padding: 10, background: 'color-mix(in srgb, var(--ok) 13%, transparent)', border: '1px solid color-mix(in srgb, var(--ok) 33%, transparent)', borderRadius: 9, fontSize: 12, color: 'var(--ok)' }}>{okMsg}</div>}

      {/* Кнопки сохранения */}
      <div style={{ marginTop: 14, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {isNew ? (
          <button onClick={saveMain} disabled={busy} style={btn}>{busy ? 'Создаём…' : 'Создать кейс'}</button>
        ) : (
          <>
            <button onClick={saveMain} disabled={busy} style={btn}>Сохранить основное</button>
            <button onClick={() => saveVersion(true)} disabled={busy} style={{ ...btn, background: 'linear-gradient(90deg,var(--violet),var(--pink))' }}>Сохранить предметы как новую версию (активировать)</button>
            <button onClick={() => saveVersion(false)} disabled={busy} style={ghostBtn}>Черновик версии</button>
          </>
        )}
        <button onClick={onCancel} style={ghostBtn}>{isNew ? 'Отмена' : 'Закрыть'}</button>
      </div>
      {!isNew && (
        <div style={{ fontSize: 12, opacity: 0.6, marginTop: 8 }}>
          «Сохранить основное» меняет название/цвет/ключ/лимит. Изменения предметов и шансов вступают в силу только через новую версию — так игроки не видят полусохранённые шансы.
        </div>
      )}
    </div>
  );
}

// ==================== Стили ====================

const cardStyle: CSSProperties = {
  background: 'linear-gradient(145deg, var(--surface) 0%, var(--bg-deep) 100%)',
  border: '1px solid var(--border-soft)', borderRadius: 18, padding: 18,
};
const inp = (w?: number): CSSProperties => ({
  padding: 10, fontSize: 14, background: 'var(--bg-deep)', color: 'var(--text)',
  border: '1px solid var(--border)', borderRadius: 9, outline: 'none', width: w ?? '100%',
});
const btn: CSSProperties = {
  padding: '10px 18px', fontSize: 14, fontWeight: 700,
  background: 'linear-gradient(90deg,var(--accent),var(--violet))', color: 'var(--accent-text)',
  border: 'none', borderRadius: 9, cursor: 'pointer',
};
const sBtn: CSSProperties = {
  padding: '6px 12px', fontSize: 12, fontWeight: 700,
  background: 'var(--accent)', color: 'var(--on-accent)', border: 'none', borderRadius: 6, cursor: 'pointer',
};
const ghostBtn: CSSProperties = {
  padding: '6px 12px', fontSize: 12, fontWeight: 700,
  background: 'transparent', color: 'var(--text-muted)',
  border: '1px solid var(--border)', borderRadius: 6, cursor: 'pointer',
};
const delBtn: CSSProperties = {
  padding: '4px 9px', fontSize: 12, fontWeight: 700,
  background: 'color-mix(in srgb, var(--danger) 20%, transparent)', color: 'var(--danger)',
  border: '1px solid color-mix(in srgb, var(--danger) 33%, transparent)', borderRadius: 6, cursor: 'pointer', flexShrink: 0,
};
const addBtn: CSSProperties = {
  padding: '6px 12px', fontSize: 12, fontWeight: 700,
  background: 'color-mix(in srgb, var(--ok) 13%, transparent)', color: 'var(--ok)',
  border: '1px solid color-mix(in srgb, var(--ok) 33%, transparent)', borderRadius: 6, cursor: 'pointer',
};
const stepBtn: CSSProperties = {
  width: 24, height: 24, fontSize: 14, fontWeight: 900, lineHeight: 1,
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
  background: 'rgba(255,255,255,0.07)', color: 'var(--text)',
  border: '1px solid rgba(255,255,255,0.18)', borderRadius: 7, cursor: 'pointer', flexShrink: 0,
};
