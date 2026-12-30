import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { api } from '../api';
import {
  resolveGlass, GLASS_DEFAULTS, glassEquals, luminance, parseColor, type LiquidGlassConfig, type GlassThemeContext,
} from '../../../../shared/src/liquid-glass/config';
import { applyLiquidGlass, detectDevice, setQualityOverride, clearQualityCap, registerGlassFilter, type GlassDevice, type ResolvedQuality } from '../../../../shared/src/liquid-glass/runtime';
import { glassVars, glassFeatures } from '../../../../shared/src/liquid-glass/css';

export { resolveGlass, GLASS_DEFAULTS, glassEquals };
export type { LiquidGlassConfig, GlassThemeContext, ResolvedQuality };

/** Профили стекла с сервера: телефон, ТВ, админка */
export interface GlassProfiles { play: LiquidGlassConfig; tv: LiquidGlassConfig; admin: LiquidGlassConfig }
export type GlassProfileId = keyof GlassProfiles;

/** Контекст темы админки для подложки «auto» */
export function adminGlassTheme(theme: 'light' | 'dark'): GlassThemeContext {
  return theme === 'dark'
    ? { cardBg: '#1b2748', textColor: '#eef2fa', accent: '#2fd4f0' }
    : { cardBg: '#ffffff', textColor: '#17233a', accent: '#0c6b86' };
}

export const ADMIN_GLASS_DEFAULTS: LiquidGlassConfig = { ...GLASS_DEFAULTS, opacity: 0.38, blur: 18, sheen: 0.45, refraction: 0.35 };

/**
 * Стекло всей админки: загружает профиль admin с сервера, применяет к <html> и следит
 * за темой «день/вечер». Возвращает профиль и функцию его обновления (для вкладки настроек).
 */
export function useAdminLiquidGlass(theme: 'light' | 'dark'): {
  glass: LiquidGlassConfig; setGlass: (g: LiquidGlassConfig) => void; reload: () => void; quality: ResolvedQuality | null; device: GlassDevice;
} {
  const [glass, setGlass] = useState<LiquidGlassConfig>(() => resolveGlass(null, ADMIN_GLASS_DEFAULTS));
  const [quality, setQuality] = useState<ResolvedQuality | null>(null);
  const device = useMemo(() => detectDevice(), []);
  const reload = () => {
    api('/api/admin/settings/appearance').then((d: any) => setGlass(resolveGlass(d?.glass?.admin, ADMIN_GLASS_DEFAULTS))).catch(() => {});
  };
  useEffect(() => { reload(); }, []);
  useEffect(() => {
    const q = applyLiquidGlass({ cfg: glass, theme: adminGlassTheme(theme), device });
    setQuality(q);
  }, [glass, theme, device]);
  return { glass, setGlass, reload, quality, device };
}

/** Качество для предпросмотра: на телефоне/ТВ может отличаться от качества самого ноутбука */
export function previewQuality(q: LiquidGlassConfig['quality'], target: GlassProfileId, device: GlassDevice): ResolvedQuality {
  const resolved = q === 'auto' ? (target === 'play' ? 'medium' : target === 'tv' ? 'high' : (device.chromium && !device.mobile ? 'high' : 'medium')) : q;
  return resolved;
}

/**
 * Живая стеклянная карточка-образец: показывает настройки так, как они будут выглядеть
 * на выбранном клиенте. Переменные вешаются прямо на элемент — общий runtime не трогается.
 */
export function GlassPreview({ cfg, profile, theme, device, children, style }: {
  cfg: LiquidGlassConfig; profile: GlassProfileId; theme: GlassThemeContext; device: GlassDevice; children?: ReactNode; style?: CSSProperties;
}) {
  const q = previewQuality(cfg.quality, profile, device);
  const filterId = `lg-preview-${profile}`;
  const vars = glassVars(cfg, theme, q, filterId);
  const f = glassFeatures(cfg, q);
  const light = (() => { const c = parseColor(theme.textColor || ''); return c ? luminance(c) > 0.5 : false; })();
  useEffect(() => { if (f.lens) registerGlassFilter(filterId, cfg); }, [filterId, cfg, f.lens]);
  return (
    <div data-lg={cfg.enabled ? 'on' : 'off'} className="lg-preview" style={{
      borderRadius: 18, padding: 18, position: 'relative', isolation: 'isolate', color: theme.textColor || undefined,
      border: '1px solid rgba(255,255,255,0.18)', ...style,
    }}>
      {/* пёстрый живой фон — как движущиеся цвета за стеклом на ТВ или фото-тема на телефоне */}
      <div aria-hidden style={{
        position: 'absolute', inset: -28, zIndex: -2, borderRadius: 26, overflow: 'hidden',
        background: light
          ? 'linear-gradient(135deg,#e8eef7,#d9cdf0 45%,#cfe3f4)'
          : 'linear-gradient(135deg,#0a0d1c,#241040 50%,#0a2a3a)',
      }}>
        <div style={{ position: 'absolute', width: 150, height: 150, borderRadius: '50%', left: '6%', top: '10%', background: 'radial-gradient(circle at 35% 35%,#fff8,#f472b6 50%,#0006)', animation: 'lg-preview-float 9s ease-in-out infinite alternate' }} />
        <div style={{ position: 'absolute', width: 120, height: 120, borderRadius: '50%', right: '10%', bottom: '5%', background: 'radial-gradient(circle at 35% 35%,#fff8,#22d3ee 50%,#0006)', animation: 'lg-preview-float 11s ease-in-out infinite alternate-reverse' }} />
        <div style={{ position: 'absolute', width: 100, height: 100, borderRadius: '50%', left: '40%', bottom: '-10%', background: 'radial-gradient(circle at 35% 35%,#fff8,#fbbf24 50%,#0006)', animation: 'lg-preview-float 13s ease-in-out infinite alternate' }} />
      </div>
      <div className={cfg.enabled ? 'lg' : undefined} data-lg={cfg.enabled ? 'on' : 'off'} style={{
        ...(cfg.enabled ? vars : {}), borderRadius: 16, padding: 16, position: 'relative',
        ...(!cfg.enabled ? { background: String(theme.cardBg || 'rgba(20,24,40,0.9)'), border: '1px solid rgba(255,255,255,0.14)' } : {}),
      }}>
        <style>{`@keyframes lg-preview-float{from{transform:translate(0,0) scale(1)}to{transform:translate(40px,-30px) scale(1.18)}}`}</style>
        <div style={{ fontFamily: 'var(--font-display)', fontSize: 20, fontWeight: 700, marginBottom: 6 }}>
          {profile === 'play' ? 'Телефон' : profile === 'tv' ? 'ТВ' : 'Админка'} · {cfg.enabled ? (f.lens ? 'с линзой' : f.backdrop ? 'размытие' : 'лёгкое') : 'стекло выключено'}
        </div>
        <div style={{ fontSize: 13, lineHeight: 1.5, opacity: 0.86 }}>
          Сквозь стекло видны движущиеся цвета. У кромки они преломляются, блик медленно плывёт по поверхности.
        </div>
        {children}
      </div>
    </div>
  );
}

/** Сбросить запомненное автопонижение качества (кнопка в настройках) */
export function resetGlassQualityCap(): void {
  clearQualityCap();
  setQualityOverride(null);
}
