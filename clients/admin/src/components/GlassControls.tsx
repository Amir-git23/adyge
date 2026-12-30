import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import {
  GLASS_PRESETS, GLASS_QUALITIES, GLASS_RANGES, applyGlassPreset, glassEquals,
  type LiquidGlassConfig, type GlassPresetId,
} from '../../../../shared/src/liquid-glass/config';
import type { GlassProfileId } from './LiquidGlass';

/** Поля-ползунки в порядке панели */
const SLIDERS: Array<keyof LiquidGlassConfig> = ['opacity', 'blur', 'saturation', 'brightness', 'refraction', 'ripple', 'chromatic', 'highlight', 'sheen', 'grain', 'shadow', 'edge', 'motion'];
/** Поля, которые имеет смысл крутить только на высоком качестве (SVG-фильтр) */
const LENS_ONLY: Partial<Record<keyof LiquidGlassConfig, string>> = {
  refraction: 'Только на высоком качестве (Chromium)',
  ripple: 'Только на высоком качестве (Chromium)',
  chromatic: 'Только на высоком качестве (Chromium)',
};

const UNIT: Partial<Record<keyof LiquidGlassConfig, (n: number) => string>> = {
  opacity: n => `${Math.round(n * 100)}%`, blur: n => `${n} px`, saturation: n => `${n}%`, brightness: n => `${n}%`,
  refraction: n => `${Math.round(n * 100)}%`, ripple: n => `${Math.round(n * 100)}%`, chromatic: n => `${Math.round(n * 100)}%`,
  highlight: n => `${Math.round(n * 100)}%`, sheen: n => `${Math.round(n * 100)}%`, grain: n => `${Math.round(n * 100)}%`,
  shadow: n => `${Math.round(n * 100)}%`, edge: n => `${n} px`, motion: n => (n === 0 ? 'статично' : `×${n.toFixed(2)}`),
};

export function GlassControls({ value, onChange, compact, profile = 'play' }: {
  value: LiquidGlassConfig; onChange: (next: LiquidGlassConfig) => void; compact?: boolean; profile?: GlassProfileId;
}) {
  // «Своё» — как только сдвинули ползунок после пресета
  const set = <K extends keyof LiquidGlassConfig>(k: K, v: LiquidGlassConfig[K], keepPreset = false) =>
    onChange({ ...value, [k]: v, ...(keepPreset ? {} : { preset: 'custom' as GlassPresetId }) });
  const high = value.quality === 'high' || (value.quality === 'auto' && profile !== 'play');

  return (
    <div className="gc" data-compact={compact ? '1' : '0'}>
      <style>{GC_CSS}</style>
      <div className="gc-presets" role="radiogroup" aria-label="Пресет стекла">
        {GLASS_PRESETS.filter(p => p.id !== 'custom').map(p => (
          <button key={p.id} type="button" role="radio" aria-checked={value.preset === p.id}
            className={`gc-preset${value.preset === p.id ? ' gc-preset--on' : ''}`} title={p.description}
            onClick={() => onChange(applyGlassPreset({ ...value, enabled: true }, p.id))}>
            <span className={`gc-swatch gc-swatch--${p.id}`} aria-hidden="true" />
            <span className="gc-preset-name">{p.name}</span>
          </button>
        ))}
        <span className={`gc-preset-name gc-custom${value.preset === 'custom' ? ' gc-custom--on' : ''}`}>{value.preset === 'custom' ? '● Своя настройка' : 'Сдвиньте ползунок — своя'}</span>
      </div>

      <div className="gc-toggles">
        <label className="gc-toggle">
          <input type="checkbox" checked={value.enabled} onChange={e => set('enabled', e.target.checked, true)} />
          <span className="gc-switch" aria-hidden="true" />
          <span>Стекло включено<small>Выключено — обычные поверхности темы</small></span>
        </label>
        <label className="gc-toggle">
          <input type="checkbox" checked={value.reactive} onChange={e => set('reactive', e.target.checked)} />
          <span className="gc-switch" aria-hidden="true" />
          <span>Блик за пальцем или курсором<small>Свет движется за указателем по поверхности</small></span>
        </label>
        <label className="gc-quality">
          Качество
          <select value={value.quality} onChange={e => set('quality', e.target.value as LiquidGlassConfig['quality'])}>
            {GLASS_QUALITIES.map(q => <option key={q.id} value={q.id}>{q.name}</option>)}
          </select>
          <small>{GLASS_QUALITIES.find(q => q.id === value.quality)?.description}</small>
        </label>
      </div>

      <div className="gc-sliders">
        {SLIDERS.map(k => {
          const r = GLASS_RANGES[k];
          const dim = LENS_ONLY[k] && !high;
          return (
            <label key={k} className={`gc-slider${dim ? ' gc-slider--dim' : ''}`} title={dim ? LENS_ONLY[k] : r.hint}>
              <span className="gc-slider-head">
                <span>{r.label}</span>
                <span className="gc-slider-val">{(UNIT[k] || ((n: number) => String(n)))(value[k] as number)}</span>
              </span>
              <input type="range" min={r.min} max={r.max} step={r.step} value={value[k] as number}
                onChange={e => set(k, parseFloat(e.target.value))} style={{ '--gc-pct': `${((value[k] as number) - r.min) / (r.max - r.min) * 100}%` } as CSSProperties} />
              {!compact && <span className="gc-hint">{dim ? LENS_ONLY[k] : r.hint}</span>}
            </label>
          );
        })}
      </div>
    </div>
  );
}

export const GC_CSS = `
.gc { display: flex; flex-direction: column; gap: 14px; }
.gc-presets { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.gc-preset { display: inline-flex; align-items: center; gap: 8px; padding: 6px 12px 6px 8px; border-radius: 999px; cursor: pointer;
  background: var(--field, var(--bg-deep)); color: var(--text); border: 1px solid var(--border); font: inherit; font-size: 13px; font-weight: 600; }
.gc-preset--on { border-color: var(--accent); box-shadow: var(--glow); }
.gc-swatch { width: 22px; height: 22px; border-radius: 7px; border: 1px solid rgba(255,255,255,0.5);
  background: linear-gradient(135deg, #7dd3fc, #8b5cf6 60%, #f472b6); position: relative; overflow: hidden; box-shadow: inset 0 1px 0 rgba(255,255,255,0.7); }
.gc-swatch::after { content: ''; position: absolute; inset: 0; background: linear-gradient(115deg, transparent 30%, rgba(255,255,255,0.65) 50%, transparent 70%); }
.gc-swatch--crystal { filter: saturate(1.4) brightness(1.15); }
.gc-swatch--frosted { filter: saturate(0.7) brightness(1.25) blur(0.6px); }
.gc-swatch--tinted { filter: saturate(1.6) brightness(0.9); }
.gc-swatch--smoky { filter: saturate(0.6) brightness(0.6); }
.gc-custom { font-size: 12px; opacity: 0.7; padding-left: 4px; }
.gc-custom--on { opacity: 1; color: var(--accent-ink); font-weight: 700; }
.gc-toggles { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px 18px; }
.gc-toggle { display: flex; align-items: center; gap: 10px; cursor: pointer; font-size: 14px; }
.gc-toggle input { position: absolute; opacity: 0; width: 0; height: 0; }
.gc-switch { flex: none; width: 38px; height: 22px; border-radius: 999px; background: var(--border-strong); position: relative; transition: background 160ms; }
.gc-switch::after { content: ''; position: absolute; top: 3px; left: 3px; width: 16px; height: 16px; border-radius: 50%; background: #fff; box-shadow: 0 1px 2px rgba(0,0,0,0.3); transition: transform 160ms; }
.gc-toggle input:checked + .gc-switch { background: var(--accent); }
.gc-toggle input:checked + .gc-switch::after { transform: translateX(16px); }
.gc-toggle input:focus-visible + .gc-switch { outline: 2px solid var(--accent); outline-offset: 2px; }
.gc-toggle small, .gc-quality small { display: block; font-size: 11px; opacity: 0.7; font-weight: 400; }
.gc-quality { display: flex; flex-direction: column; gap: 3px; font-size: 14px; }
.gc-quality select { padding: 7px 10px; border-radius: 8px; border: 1px solid var(--border); background: var(--field, var(--bg-deep)); color: var(--text); font: inherit; }
.gc-sliders { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 10px 22px; }
.gc[data-compact="1"] .gc-sliders { grid-template-columns: 1fr 1fr; }
.gc-slider { display: flex; flex-direction: column; gap: 2px; font-size: 13px; font-weight: 600; }
.gc-slider--dim { opacity: 0.5; }
.gc-slider-head { display: flex; justify-content: space-between; }
.gc-slider-val { font-variant-numeric: tabular-nums; color: var(--accent-ink); }
.gc-slider input[type="range"] { width: 100%; height: 22px; margin: 0; accent-color: var(--accent); cursor: pointer; }
.gc-hint { font-size: 11px; opacity: 0.65; font-weight: 400; line-height: 1.35; }
`;

/** Сравнение для memo (чтобы не перерисовывать предпросмотр зря) */
export function useGlassMemo(cfg: LiquidGlassConfig, dep: unknown): LiquidGlassConfig {
  return useMemo(() => cfg, [dep, glassKey(cfg)]);
}
export function glassKey(c: LiquidGlassConfig): string { return JSON.stringify(c); }
export function sameGlass(a: LiquidGlassConfig | null, b: LiquidGlassConfig | null): boolean { return glassEquals(a, b); }
export function GlassHint({ children }: { children: ReactNode }) { return <span className="gc-hint">{children}</span>; }
