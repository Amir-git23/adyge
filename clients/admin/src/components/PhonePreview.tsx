import { assetUrl } from './ItemPreview';
import { PLAYER_THEME_DEFAULTS } from './itemForms';

// Мини-превью телефона для темы (cosmetic_theme). Рамка 9:16, внутри — шапка как на
// главной странице игрока, карточка и нижняя навигация, раскрашенные теми же полями
// previewConfig, которые читает buildTheme в clients/play/src/App.tsx:
// bg, bgImage, bgOverlay, accent, gradient, textColor, cardBg, cardBorder,
// navBg, radius, font, effects.

interface PhonePreviewProps { cfg: Record<string, any> }

/** Пункты нижней навигации — как BottomNav в клиенте игрока */
const NAV = [
  { label: 'Главная', icon: '🏠' }, { label: 'Правила', icon: '📖' }, { label: 'Инвентарь', icon: '🎒' },
  { label: 'Магазин', icon: '🛍' }, { label: 'Награды', icon: '🏆' }, { label: 'Профиль', icon: '👤' },
];

export function PhonePreview({ cfg }: PhonePreviewProps) {
  const T = PLAYER_THEME_DEFAULTS;
  const bg = cfg.bg || T.bg;
  const bgImage = cfg.bgImage ? assetUrl(cfg.bgImage) : null;
  const overlay = cfg.bgOverlay || T.bgOverlay;
  const accent = cfg.accent || T.accent;
  const gradient = cfg.gradient || T.gradient;
  const textColor = cfg.textColor || T.textColor;
  const cardBg = cfg.cardBg || T.cardBg;
  const cardBorder = cfg.cardBorder || T.cardBorder;
  const navBg = cfg.navBg || T.navBg;
  const radius = typeof cfg.radius === 'number' ? cfg.radius : T.radius;
  const font = cfg.font || undefined;
  const fx: Record<string, any> = cfg.effects || {};

  return (
    <div className="ie-phone">
      <div style={{
        position: 'relative', width: '100%', height: '100%', overflow: 'hidden',
        borderRadius: 25, background: bg, color: textColor, fontFamily: font,
        display: 'flex', flexDirection: 'column',
      }}>
        {bgImage && (
          <div style={{ position: 'absolute', inset: 0, background: `${overlay} url(${bgImage}) center/cover` }} />
        )}

        <div style={{ position: 'relative', flex: 1, minHeight: 0, padding: 9, display: 'flex', flexDirection: 'column', gap: 7 }}>
          {/* Шапка: аватар, имя, титул, время */}
          <div style={{
            padding: 9, borderRadius: radius, display: 'flex', alignItems: 'center', gap: 7,
            background: `linear-gradient(145deg, ${cardBg}, ${gradient}33)`,
            border: `1px solid ${accent}44`,
            boxShadow: fx.neonGlow ? `0 0 22px ${accent}77` : `0 0 24px ${accent}22`,
          }}>
            <div style={{
              width: 26, height: 26, flexShrink: 0, borderRadius: '50%', fontSize: 13,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              background: `${accent}33`, border: `1.5px solid ${accent}`,
            }}>🙂</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 6.5, opacity: 0.7 }}>Добрый вечер,</div>
              <div style={{ fontSize: 12, fontWeight: 800, lineHeight: 1.15 }}>Аслан</div>
              <div style={{
                display: 'inline-block', marginTop: 2, fontSize: 6, fontWeight: 700, padding: '1px 5px', borderRadius: 5,
                background: '#1e2648', color: '#facc15', border: '1px solid #facc1544',
              }}>Хан гор</div>
            </div>
            <div style={{
              padding: '3px 6px', borderRadius: 8, fontSize: 7, fontWeight: 700,
              background: `${accent}22`, border: `1px solid ${accent}66`, color: accent,
            }}>19:42</div>
          </div>

          {/* Карточка с «данными» */}
          <div style={{
            flex: 1, padding: 9, borderRadius: radius,
            background: fx.glassmorphism ? `${cardBg}cc` : cardBg,
            border: `1px solid ${cardBorder}`,
            backdropFilter: fx.glassmorphism ? 'blur(6px)' : undefined,
            display: 'flex', flexDirection: 'column', gap: 5,
          }}>
            <div style={{ fontSize: 8.5, fontWeight: 700 }}>Мой профиль</div>
            <div style={{ height: 5, width: '72%', borderRadius: 3, background: accent, boxShadow: `0 0 6px ${accent}` }} />
            <div style={{ height: 4, width: '50%', borderRadius: 2, background: accent, opacity: 0.55 }} />
            <div style={{ height: 4, width: '62%', borderRadius: 2, background: textColor, opacity: 0.35 }} />
            <div style={{ display: 'flex', gap: 4, marginTop: 'auto' }}>
              {[0, 1, 2].map(i => (
                <div key={i} style={{
                  flex: 1, height: 22, borderRadius: Math.max(3, radius - 6),
                  background: `${accent}1a`, border: `1px solid ${accent}44`,
                }} />
              ))}
            </div>
          </div>

          {/* Кнопка */}
          <div style={{
            padding: '6px 8px', borderRadius: radius, textAlign: 'center',
            fontSize: 8, fontWeight: 700, color: '#ffffff',
            background: `linear-gradient(90deg, ${accent}, ${gradient})`,
          }}>Играть</div>
        </div>

        {/* Нижняя навигация */}
        <nav style={{
          position: 'relative', flexShrink: 0, display: 'flex', padding: '5px 0 6px',
          background: navBg, backdropFilter: 'blur(12px)', borderTop: `1px solid ${cardBorder}`,
        }}>
          {NAV.map((it, i) => {
            const active = i === 0;
            return (
              <div key={it.label} style={{
                flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2,
                fontSize: 6, fontWeight: 600, color: active ? accent : '#7c86a6',
              }}>
                <span style={{ fontSize: 11, lineHeight: 1, filter: active ? `drop-shadow(0 0 6px ${accent})` : 'none' }}>{it.icon}</span>
                <span>{it.label}</span>
              </div>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
