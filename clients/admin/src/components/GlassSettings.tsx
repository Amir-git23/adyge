import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { toast } from './Toast';
import { GlassControls } from './GlassControls';
import { GlassPreview, adminGlassTheme, resolveGlass, ADMIN_GLASS_DEFAULTS, resetGlassQualityCap, type GlassProfileId, type GlassProfiles, type LiquidGlassConfig } from './LiquidGlass';
import { currentQuality, onQualityDowngrade, detectDevice } from '../../../../shared/src/liquid-glass/runtime';

const PROFILES: Array<{ id: GlassProfileId; name: string; hint: string }> = [
  { id: 'play', name: 'Телефон', hint: 'Карточки, нижняя навигация, окна игрока' },
  { id: 'tv', name: 'ТВ', hint: 'Панели общего экрана' },
  { id: 'admin', name: 'Админка', hint: 'Панель ведущего — эта страница' },
];
const DEFAULTS: Record<GlassProfileId, LiquidGlassConfig> = {
  play: resolveGlass(null),
  tv: resolveGlass(null, { ...ADMIN_GLASS_DEFAULTS, refraction: 0.55, sheen: 0.55, blur: 18, opacity: 0.32 }),
  admin: ADMIN_GLASS_DEFAULTS,
};

/**
 * «Жидкое стекло» — общие профили для телефона, ТВ и админки. Ползунки админки применяются
 * к панели сразу (живая настройка), «Сохранить» записывает всё на сервер; телефон и ТВ
 * подхватят профили при следующем открытии. Тема игрока (предмет «тема») перекрывает
 * профиль телефона своим разделом «Жидкое стекло».
 */
export function GlassSettings({ theme, onAdminGlass }: { theme: 'light' | 'dark'; onAdminGlass: (g: LiquidGlassConfig) => void }) {
  const [saved, setSaved] = useState<GlassProfiles | null>(null);
  const [draft, setDraft] = useState<GlassProfiles | null>(null);
  const [tab, setTab] = useState<GlassProfileId>('admin');
  const [busy, setBusy] = useState(false);
  const [downgraded, setDowngraded] = useState<string | null>(null);
  const device = useMemo(() => detectDevice(), []);

  function load() {
    api('/api/admin/settings/appearance').then((d: any) => {
      const p: GlassProfiles = { play: resolveGlass(d?.glass?.play, DEFAULTS.play), tv: resolveGlass(d?.glass?.tv, DEFAULTS.tv), admin: resolveGlass(d?.glass?.admin, DEFAULTS.admin) };
      setSaved(p); setDraft(p);
    }).catch((e: any) => toast(e.message, 'error'));
  }
  useEffect(() => { load(); }, []);
  useEffect(() => { onQualityDowngrade(q => setDowngraded(q)); return () => { onQualityDowngrade(null); }; }, []);

  // Черновик админки — сразу на всю панель: двигаем ползунок и видим результат
  useEffect(() => { if (draft) onAdminGlass(draft.admin); }, [draft?.admin]);
  // Пример телефона и ТВ показываем с их же качеством; фильтр линзы предпросмотра — под их конфиг
  const dirty = !!saved && !!draft && (['play', 'tv', 'admin'] as const).some(k => JSON.stringify(saved[k]) !== JSON.stringify(draft[k]));

  async function save() {
    if (!draft) return;
    setBusy(true);
    try {
      const r = await api('/api/admin/settings/appearance', { method: 'PATCH', body: JSON.stringify(draft) });
      const p = r.glass as GlassProfiles;
      setSaved(p); setDraft(p); toast('Оформление сохранено — телефон и ТВ подхватят при открытии');
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  }

  if (!draft) return <div style={{ opacity: 0.6 }}>Загрузка оформления…</div>;
  const cur = draft[tab];
  const ctx = tab === 'admin' ? adminGlassTheme(theme) : tab === 'tv' ? { cardBg: '#12172e', textColor: '#f5f0e6', accent: '#f59e0b' } : { cardBg: '#12172e', textColor: '#e8ecf5', accent: '#22d3ee' };

  return (
    <section style={{ marginTop: 28 }}>
      <h1 style={{ fontSize: 28, marginBottom: 6 }}>Жидкое стекло</h1>
      <p style={{ margin: '0 0 16px', opacity: 0.75, fontSize: 14 }}>
        Прозрачные «стеклянные» поверхности с преломлением у кромки, плывущим бликом и живой рябью.
        Настройки общие для всех: телефон, ТВ и эта панель. Игрок может перекрыть их своей темой.
      </p>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.3fr) minmax(280px, 0.9fr)', gap: 18, alignItems: 'start' }}>
        <div style={{ padding: 18, background: 'var(--surface-2)', borderRadius: 14 }}>
          <div role="tablist" aria-label="Клиент" style={{ display: 'flex', gap: 6, marginBottom: 14, flexWrap: 'wrap' }}>
            {PROFILES.map(p => (
              <button key={p.id} type="button" role="tab" aria-selected={tab === p.id} title={p.hint} onClick={() => setTab(p.id)}
                style={{ padding: '8px 16px', borderRadius: 999, cursor: 'pointer', font: 'inherit', fontWeight: 700, fontSize: 13,
                  background: tab === p.id ? 'var(--accent)' : 'var(--surface)', color: tab === p.id ? 'var(--on-accent)' : 'var(--text)',
                  border: `1px solid ${tab === p.id ? 'var(--accent)' : 'var(--border)'}` }}>
                {p.name}
              </button>
            ))}
          </div>
          <GlassControls key={tab} value={cur} profile={tab} onChange={g => setDraft({ ...draft, [tab]: g })} />
          <div style={{ display: 'flex', gap: 10, marginTop: 16, flexWrap: 'wrap', alignItems: 'center' }}>
            <button type="button" className="btn-logout" disabled={!dirty || busy} onClick={save} style={{ opacity: dirty ? 1 : 0.5, cursor: dirty ? 'pointer' : 'default' }}>
              {busy ? 'Сохранение…' : 'Сохранить на сервере'}
            </button>
            <button type="button" className="btn-ghost" disabled={!dirty} onClick={() => { setDraft(saved); onAdminGlass(saved!.admin); }}>Отменить изменения</button>
            <button type="button" className="btn-ghost" onClick={() => { setDraft({ ...draft, [tab]: DEFAULTS[tab] }); }}>Сбросить вкладку</button>
            {dirty && <span style={{ fontSize: 12, opacity: 0.7 }}>Есть несохранённые изменения</span>}
          </div>
          {downgraded && (
            <div style={{ marginTop: 12, fontSize: 13, color: 'var(--warn)' }}>
              Стекло замедлило панель — качество снижено до «{downgraded === 'low' ? 'лёгкое' : 'среднее'}».{' '}
              <button type="button" className="btn-ghost" onClick={() => { resetGlassQualityCap(); setDowngraded(null); onAdminGlass(draft.admin); }}>Вернуть качество</button>
            </div>
          )}
          <p style={{ fontSize: 12, opacity: 0.65, marginTop: 12 }}>
            Сейчас на этой панели: качество «{currentQuality() === 'high' ? 'высокое' : currentQuality() === 'medium' ? 'среднее' : 'лёгкое'}».
            Линза и радужная кромка — только Chromium (Chrome, Edge); телефон по умолчанию работает без линзы, чтобы не расходовать батарею.
          </p>
        </div>

        <div style={{ position: 'sticky', top: 12 }}>
          <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>Живой образец · {PROFILES.find(p => p.id === tab)?.name}</div>
          <GlassPreview cfg={cur} profile={tab} theme={ctx} device={device} />
          <div style={{ fontSize: 12, opacity: 0.65, marginTop: 40, lineHeight: 1.4 }}>
            Образец показывает выбранный профиль. Сдвигайте ползунки — образец и (для админки) вся панель меняются сразу.
          </div>
        </div>
      </div>
    </section>
  );
}
