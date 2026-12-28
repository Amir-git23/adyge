import { useId } from 'react';
import { SERVER_URL } from '../api';

// Порт clients/play/src/components/ItemPreview.tsx: рендер и цвета один в один —
// превью в админке должно выглядеть так же, как карточка в инвентаре игрока.
// Правки формата здесь синхронизируются с клиентом вручную.

/** Адрес ассета с учётом адреса сервера (аналог resolveAssetUrl клиента игрока) */
export function assetUrl(url?: string | null): string | null {
  if (!url) return null;
  if (/^(https?:)?\/\//i.test(url) || url.startsWith('data:')) return url;
  return `${SERVER_URL}${url.startsWith('/') ? '' : '/'}${url}`;
}

/**
 * Гарнитура для контейнеров с эмодзи: цветные эмодзи-шрифты первыми, затем текстовый.
 * Иначе браузер на десктопе берёт монохромные глифы из текстовой резервной гарнитуры
 * (DejaVu Sans), и сетка эмодзи «выезжает» на соседние элементы. Применять только
 * к контейнерам с эмодзи: в Noto Color Emoji есть и свои цифры.
 */
export const EMOJI_FONT = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", var(--font-body), sans-serif';

export function ItemPreview({ item, size = 'md' }: { item: any; size?: 'sm' | 'md' | 'lg' }) {
  const uid = useId().replace(/:/g, '');
  const cat = item.category || '';
  const cfg = item.previewConfig || {};
  const dim = size === 'sm' ? 48 : size === 'md' ? 96 : 140;
  const font = size === 'sm' ? 24 : size === 'md' ? 48 : 70;

  if (cat === 'cosmetic_emote') {
    const emojis: string[] = Array.isArray(cfg.emojis) && cfg.emojis.length
      ? cfg.emojis
      : (cfg.emoji ? [cfg.emoji] : ['😀']);
    if (emojis.length > 1) {
      return (
        <div style={{
          display: 'grid',
          gridTemplateColumns: emojis.length <= 2 ? `repeat(${emojis.length}, 1fr)` : 'repeat(2, 1fr)',
          gap: 4, width: dim, height: dim,
          alignItems: 'center', justifyItems: 'center',
          fontSize: font * 0.55,
        }}>
          {emojis.slice(0, 6).map((e, i) => <span key={i}>{e}</span>)}
        </div>
      );
    }
    return (
      <>
        <style>{`@keyframes bounce_${uid} { 0%,100%{transform:translateY(0)} 50%{transform:translateY(-14%)} }`}</style>
        <div style={{
          width: dim, height: dim, display: 'flex', alignItems: 'center', justifyContent: 'center',
          borderRadius: 16, background: 'radial-gradient(circle, rgba(34,211,238,0.15), transparent 70%)',
          fontSize: font, animation: `bounce_${uid} 1.6s ease-in-out infinite`,
        }}>{emojis[0]}</div>
      </>
    );
  }

  if (cat === 'cosmetic_animation') {
    const name = cfg.animationName || 'pulse';
    const dur = cfg.duration || 1200;
    const color = cfg.color || '#22d3ee';
    let kf = '';
    if (name === 'bounce') kf = '0%,100%{transform:translateY(0)} 50%{transform:translateY(-14px)}';
    else if (name === 'spin') kf = '0%{transform:rotate(0deg)} 100%{transform:rotate(360deg)}';
    else if (name === 'glow') kf = `0%,100%{box-shadow:0 0 8px ${color}} 50%{box-shadow:0 0 32px ${color}}`;
    else kf = '0%,100%{transform:scale(1);opacity:1} 50%{transform:scale(1.15);opacity:0.75}';
    return (
      <>
        <style>{`@keyframes anim_${uid} { ${kf} }`}</style>
        <div style={{
          width: dim, height: dim, display: 'flex', alignItems: 'center', justifyContent: 'center',
          borderRadius: 18, background: 'linear-gradient(135deg,#12172e,#1e254a)',
          border: `1px solid ${color}55`,
          animation: `anim_${uid} ${dur}ms ease-in-out infinite`,
          color, fontSize: font * 0.5,
        }}>✨</div>
      </>
    );
  }

  if (cat === 'cosmetic_theme') {
    const bg = cfg.bg || '#0b0d12';
    const accent = cfg.accent || '#22d3ee';
    const gradient = cfg.gradient || '#8b5cf6';
    const cardBg = cfg.cardBg || '#12172e';
    const cardBorder = cfg.cardBorder || '#1f2544';
    const radius = typeof cfg.radius === 'number' ? cfg.radius : 14;
    const bgImage = cfg.bgImage ? assetUrl(cfg.bgImage) : null;
    const overlay = cfg.bgOverlay || 'rgba(0,0,0,0.35)';
    const width = size === 'sm' ? 70 : size === 'md' ? 120 : 180;
    const height = size === 'sm' ? 48 : size === 'md' ? 78 : 110;

    return (
      <div style={{
        width, height, borderRadius: radius, overflow: 'hidden',
        background: bgImage ? `${overlay} url(${bgImage}) center/cover` : `linear-gradient(135deg, ${bg} 0%, ${gradient}33 100%)`,
        border: `1px solid ${cardBorder}`, boxShadow: `0 0 24px ${accent}33`,
        padding: 8, display: 'flex', flexDirection: 'column', gap: 4,
      }}>
        <div style={{ height: 6, borderRadius: 3, background: accent, width: '55%', boxShadow: `0 0 8px ${accent}` }} />
        <div style={{ height: 4, borderRadius: 2, background: accent, opacity: 0.5, width: '80%' }} />
        <div style={{ flex: 1, borderRadius: Math.max(4, radius - 4), background: cardBg, opacity: 0.85, marginTop: 2 }} />
      </div>
    );
  }

  if (cat === 'avatar') {
    const url = cfg.url ? assetUrl(cfg.url) : null;
    if (url) {
      return (
        <div style={{
          width: dim, height: dim, borderRadius: '50%', overflow: 'hidden',
          border: '2px solid #22d3ee', boxShadow: '0 0 20px rgba(34,211,238,0.4)',
        }}>
          <img src={url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        </div>
      );
    }
    return (
      <div style={{
        width: dim, height: dim, borderRadius: '50%',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: 'linear-gradient(135deg,#22d3ee44,#8b5cf644)',
        border: '2px solid #22d3ee', fontSize: font, boxShadow: '0 0 20px rgba(34,211,238,0.4)',
      }}>{cfg.emoji || '😎'}</div>
    );
  }

  if (cat === 'title') {
    const text = cfg.text || item.name || 'Титул';
    const color = cfg.color || '#facc15';
    const glow = cfg.glow !== false;
    return (
      <div style={{
        padding: size === 'sm' ? '4px 10px' : '8px 16px',
        borderRadius: 8, background: '#1e2648',
        border: `1px solid ${color}88`,
        color, fontWeight: 700, fontSize: size === 'sm' ? 11 : 14,
        textShadow: glow ? `0 0 10px ${color}` : 'none',
      }}>{text}</div>
    );
  }

  if (cat === 'key') {
    // Цвет ключа = цвет кейса, к которому он подходит (item.color), иначе редкость/золото
    const keyColor: string = item.color || cfg.color || item.rarityColor || '#f59e0b';
    return (
      <>
        <style>{`@keyframes keyshim_${uid} { 0%,100%{filter:drop-shadow(0 0 8px ${keyColor})} 50%{filter:drop-shadow(0 0 20px ${keyColor})} }`}</style>
        <div style={{
          width: dim, height: dim, display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: font, borderRadius: 14,
          background: `radial-gradient(circle, ${keyColor}26, transparent 72%)`,
          border: `1px solid ${keyColor}55`,
          animation: `keyshim_${uid} 2.2s ease-in-out infinite`,
        }}>
          <span style={{ color: keyColor, textShadow: `0 0 14px ${keyColor}` }}>🔑</span>
        </div>
      </>
    );
  }

  return (
    <div style={{ width: dim, height: dim, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: font }}>📦</div>
  );
}
