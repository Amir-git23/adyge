import { assetUrl } from './ItemPreview';
import { PLAYER_THEME_DEFAULTS, boardOf } from './itemForms';

// Мини-превью телефона для темы (cosmetic_theme). Рамка 9:16, внутри — либо главный
// экран игрока (шапка, карточка, нижняя навигация), либо экран партии шахмат
// (view="chess"): доска раскрашена цветами темы (board.light / board.dark), часы,
// список ходов и кнопки — теми же полями previewConfig, которые читает buildTheme
// в clients/play/src/App.tsx: bg, bgImage, bgOverlay, accent, gradient, textColor,
// cardBg, cardBorder, navBg, radius, font, effects, board.

interface PhonePreviewProps {
  cfg: Record<string, any>;
  /** какой экран показывать: главный или партию шахмат */
  view?: 'home' | 'chess';
}

/** Пункты нижней навигации — как BottomNav в клиенте игрока */
const NAV = [
  { label: 'Главная', icon: '🏠' }, { label: 'Правила', icon: '📖' }, { label: 'Инвентарь', icon: '🎒' },
  { label: 'Магазин', icon: '🛍' }, { label: 'Награды', icon: '🏆' }, { label: 'Профиль', icon: '👤' },
];

/** Начальная расстановка (a8…h1) для превью доски */
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR'.split('/');
const GLYPH: Record<string, string> = {
  r: '♜', n: '♞', b: '♝', q: '♛', k: '♚', p: '♟',
  R: '♖', N: '♘', B: '♗', Q: '♕', K: '♔', P: '♙',
};

function ChessPreview({ cfg, accent, gradient, textColor, cardBg, cardBorder, radius, font }: {
  cfg: Record<string, any>; accent: string; gradient: string; textColor: string;
  cardBg: string; cardBorder: string; radius: number; font?: string;
}) {
  const board = boardOf(cfg);
  // цвет клетки: (file + rank) нечётный → светлая, a1 — тёмная
  const glyphs = START.flatMap(row => row.split('').flatMap(ch => ch === '8' ? Array(8).fill(null) : [ch]));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, height: '100%', fontFamily: font }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 9, fontWeight: 800, color: textColor }}>
        <span style={{ fontSize: 14 }}>♞</span> Шахматы
        <span style={{ marginLeft: 'auto', fontSize: 7, fontWeight: 700, padding: '2px 6px', borderRadius: 6, background: `${accent}22`, border: `1px solid ${accent}66`, color: accent }}>тур · 10+5</span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        {[
          { name: 'Нарт', t: '0:07:42', on: false },
          { name: 'Аслан', t: '0:09:15', on: true },
        ].map((p, i) => (
          <div key={p.name} style={{
            display: 'flex', alignItems: 'center', gap: 5, padding: '4px 6px', borderRadius: 8, fontSize: 8.5, fontWeight: 700,
            background: cardBg, border: `1px solid ${p.on ? accent : cardBorder}`, color: p.on ? accent : textColor,
            order: i === 0 ? 0 : 2,
          }}>
            <span style={{ width: 8, height: 8, borderRadius: 2, background: i === 0 ? '#1b130e' : '#f3ecd9', border: '1px solid rgba(255,255,255,0.7)' }} />
            <span style={{ flex: 1 }}>{p.name}</span>
            <span style={{ fontVariantNumeric: 'tabular-nums' }}>{p.t}</span>
          </div>
        ))}
        <div style={{
          display: 'grid', gridTemplateColumns: 'repeat(8, 1fr)', borderRadius: 6, overflow: 'hidden', order: 1,
          border: `2px solid ${cardBorder}`, boxShadow: '0 4px 10px rgba(0,0,0,0.35)',
        }}>
          {glyphs.map((g, sq) => {
            const file = sq % 8, rank = Math.floor(sq / 8);
            const light = (file + rank) % 2 === 1;
            const isLast = sq === 36; // e2→e4 подсветка «последний ход»
            return (
              <div key={sq} style={{ position: 'relative', aspectRatio: '1 / 1', background: light ? board.light : board.dark, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                {isLast && <div style={{ position: 'absolute', inset: 0, background: `${accent}55` }} />}
                {g && <span style={{ position: 'relative', fontSize: 9, lineHeight: 1, color: g === g.toUpperCase() ? '#f8f2e3' : '#231910',
                  textShadow: g === g.toUpperCase() ? '0 0 1px #2b1d0e, 0 0 1px #2b1d0e' : '0 0 1px rgba(255,236,205,0.8)' }}>{GLYPH[g]}</span>}
              </div>
            );
          })}
        </div>
      </div>
      <div style={{ flex: 1, minHeight: 0, padding: '4px 6px', borderRadius: 8, background: cardBg, border: `1px solid ${cardBorder}`, fontSize: 7.5, color: textColor, overflow: 'hidden' }}>
        <div style={{ fontWeight: 800, opacity: 0.6, fontSize: 6.5, letterSpacing: 1, marginBottom: 2 }}>ХОДЫ</div>
        <div style={{ display: 'grid', gridTemplateColumns: '10px 1fr 1fr', gap: 1, fontVariantNumeric: 'tabular-nums' }}>
          {[['1.', 'e4', 'e5'], ['2.', 'Nf3', 'Nc6'], ['3.', 'Bb5', 'a6']].map(r => r.map((c, i) => <span key={i} style={{ opacity: i === 0 ? 0.5 : 1 }}>{c}</span>))}
        </div>
      </div>
      <div style={{ display: 'flex', gap: 4 }}>
        <div style={{ flex: 1, padding: '4px 4px', borderRadius: Math.max(3, radius - 6), textAlign: 'center', fontSize: 7, fontWeight: 700, background: `linear-gradient(90deg, ${accent}, ${gradient})`, color: '#fff' }}>Предложить ничью</div>
        <div style={{ flex: 1, padding: '4px 4px', borderRadius: Math.max(3, radius - 6), textAlign: 'center', fontSize: 7, fontWeight: 700, background: cardBg, border: `1px solid ${cardBorder}`, color: textColor }}>Сдаться</div>
      </div>
    </div>
  );
}

export function PhonePreview({ cfg, view = 'home' }: PhonePreviewProps) {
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

        {view === 'chess' ? (
          <div style={{ position: 'relative', flex: 1, minHeight: 0, padding: 8, display: 'flex', flexDirection: 'column' }}>
            <ChessPreview cfg={cfg} accent={accent} gradient={gradient} textColor={textColor} cardBg={cardBg} cardBorder={cardBorder} radius={radius} font={font} />
          </div>
        ) : (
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
        )}

        {/* Нижняя навигация */}
        <nav style={{
          position: 'relative', flexShrink: 0, display: 'flex', padding: '5px 0 6px',
          background: navBg, backdropFilter: 'blur(12px)', borderTop: `1px solid ${cardBorder}`,
        }}>
          {NAV.map((it, i) => {
            const active = view === 'chess' ? i === 1 : i === 0;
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
