import { assetUrl } from './ItemPreview';
import { PLAYER_THEME_DEFAULTS, boardOf } from './itemForms';
import { resolveGlass, GLASS_DEFAULTS, type LiquidGlassConfig } from '../../../../shared/src/liquid-glass/config';
import { glassVars } from '../../../../shared/src/liquid-glass/css';

// Мини-превью телефона для темы (cosmetic_theme). Рамка 9:16, внутри — либо главный
// экран игрока (шапка, карточка, нижняя навигация), либо экран партии той игры,
// к которой привязана тема (view="game" + game=модуль):
//  - шахматы/шашки: доска раскрашена цветами темы (board.light / board.dark), часы,
//    список ходов и кнопки — теми же полями previewConfig, которые читает buildTheme
//    в clients/play/src/App.tsx: bg, bgImage, bgOverlay, accent, gradient, textColor,
//    cardBg, cardBorder, navBg, radius, font, effects, board;
//  - «Тайна горного аула»: фаза дня, таймер, живые игроки и кнопки действия.

interface PhonePreviewProps {
  cfg: Record<string, any>;
  /** какой экран показывать: главный или партию игры */
  view?: 'home' | 'game';
  /** модуль игры для экрана партии (appliesTo темы); пусто/глобально — шахматы как витрина доски */
  game?: string | null;
}

/** Пункты нижней навигации — как BottomNav в клиенте игрока */
const NAV = [
  { label: 'Главная', icon: '🏠' }, { label: 'Правила', icon: '📖' }, { label: 'Инвентарь', icon: '🎒' },
  { label: 'Магазин', icon: '🛍' }, { label: 'Награды', icon: '🏆' }, { label: 'Профиль', icon: '👤' },
];

// ─── Шахматы ────────────────────────────────────────────────────────────────

/** Начальная расстановка (a8…h1) для превью доски */
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR'.split('/');
const GLYPH: Record<string, string> = {
  r: '♜', n: '♞', b: '♝', q: '♛', k: '♚', p: '♟',
  R: '♖', N: '♘', B: '♗', Q: '♕', K: '♔', P: '♙',
};

// ─── Шашки: демо-позиция (8 строк сверху вниз: 8-я горизонталь → 1-я; '.' — пусто,
// w/W/b/B по контракту шашек; все шашки стоят на тёмных полях (file + rank) чётный) ──
const CHECKERS_ROWS = [
  '.b.b.b.b', // 8
  'b.b.b.b.', // 7
  '.b.b..b.', // 6  — b6, d6, f6, h6
  '........', // 5
  '...w....', // 4  — d4 (последний ход c3–d4)
  '..W.....', // 3  — c3 — дамка белых
  '.w.w.w.w', // 2
  'W.w.w.w.', // 1  — a1 дамка
];
const ckAt = (sq: number): string | null => {
  const f = sq % 8, r = Math.floor(sq / 8); // строки записаны сверху вниз: ранг 8 — верх экрана
  const ch = CHECKERS_ROWS[r]?.[f] || '.';
  return ch === '.' ? null : ch;
};

/** Кружок шашки (у дамки — корона) */
function CkDisc({ piece, size }: { piece: string; size: number }) {
  const white = piece === 'w' || piece === 'W';
  const king = piece === 'W' || piece === 'B';
  return (
    <span style={{
      width: size, height: size, borderRadius: '50%', position: 'relative', display: 'inline-flex',
      alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box', lineHeight: 1,
      background: white
        ? 'radial-gradient(circle at 36% 30%, #fffdf5 0%, #f3e7c6 50%, #cbb482 100%)'
        : 'radial-gradient(circle at 36% 30%, #5a5a68 0%, #2a2a33 50%, #101016 100%)',
      border: `${Math.max(1, Math.round(size * 0.09))}px solid ${white ? '#7a6238' : '#c9c0ad'}`,
      boxShadow: '0 1px 3px rgba(0,0,0,0.4)',
    }}>
      {king && <span style={{ fontSize: size * 0.62, lineHeight: 1, color: white ? '#5c420e' : '#fde68a' }}>♛</span>}
    </span>
  );
}

interface DuelShared {
  cfg: Record<string, any>; accent: string; gradient: string; textColor: string;
  cardBg: string; cardBorder: string; radius: number; font?: string;
}

function DuelPreview({ kind, cfg, accent, gradient, textColor, cardBg, cardBorder, radius, font }: DuelShared & { kind: 'chess' | 'checkers' }) {
  const board = boardOf(cfg);
  const isCk = kind === 'checkers';
  const title = isCk ? 'Шашки' : 'Шахматы';
  // шахматы: (file + rank) нечётный → светлая, a1 — тёмная; шашки: игра по тёмным (file + rank чётный)
  const isLight = (sq: number) => isCk ? (sq % 8 + Math.floor(sq / 8)) % 2 === 0 : (sq % 8 + Math.floor(sq / 8)) % 2 === 1;
  const isLast = (sq: number) => isCk ? sq === 18 || sq === 27 : sq === 36; // шашки: c3→d4; шахматы: e2→e4
  const cells = Array.from({ length: 64 }, (_, sq) => sq);
  const chessGlyphs = START.flatMap(row => row.split('').flatMap(ch => ch === '8' ? Array(8).fill(null) : [ch]));
  // Явный текстовый шрифт: контейнер превью наследует стек с эмодзи-шрифтами первыми,
  // из-за них цифры часов и нотация ходов растягиваются по интервалам
  const textFont = `${font ? `${font}, ` : ''}'Golos Text', 'Segoe UI', system-ui, sans-serif`;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, height: '100%', fontFamily: textFont }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 9, fontWeight: 800, color: textColor }}>
        {isCk ? (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
            <CkDisc piece="w" size={9} /><CkDisc piece="b" size={9} />
          </span>
        ) : <span style={{ fontSize: 14 }}>♞</span>}
        {title}
        <span style={{ marginLeft: 'auto', fontSize: 7, fontWeight: 700, padding: '2px 6px', borderRadius: 6, background: `${accent}22`, border: `1px solid ${accent}66`, color: accent, whiteSpace: 'nowrap' }}>тур · 10+5</span>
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
            {isCk
              ? <CkDisc piece={i === 0 ? 'b' : 'w'} size={9} />
              : <span style={{ width: 8, height: 8, borderRadius: 2, background: i === 0 ? '#1b130e' : '#f3ecd9', border: '1px solid rgba(255,255,255,0.7)' }} />}
            <span style={{ flex: 1 }}>{p.name}</span>
            {isCk && <span style={{ fontSize: 7, opacity: 0.65, whiteSpace: 'nowrap' }}>взято {i === 0 ? 2 : 1}</span>}
            <span style={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', flexShrink: 0 }}>{p.t}</span>
          </div>
        ))}
        <div style={{
          display: 'grid', gridTemplateColumns: 'repeat(8, 1fr)', borderRadius: 6, overflow: 'hidden', order: 1,
          border: `2px solid ${cardBorder}`, boxShadow: '0 4px 10px rgba(0,0,0,0.35)',
        }}>
          {cells.map(sq => {
            const light = isLight(sq);
            const bg = light ? board.light : board.dark;
            const piece = isCk ? ckAt(sq) : chessGlyphs[sq];
            return (
              <div key={sq} style={{ position: 'relative', aspectRatio: '1 / 1', background: bg, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                {isLast(sq) && <div style={{ position: 'absolute', inset: 0, background: `${accent}55` }} />}
                {piece && (isCk
                  ? <span style={{ position: 'relative', display: 'inline-flex' }}><CkDisc piece={piece} size={13} /></span>
                  : <span style={{ position: 'relative', fontSize: 9, lineHeight: 1, color: piece === piece.toUpperCase() ? '#f8f2e3' : '#231910',
                    textShadow: piece === piece.toUpperCase() ? '0 0 1px #2b1d0e, 0 0 1px #2b1d0e' : '0 0 1px rgba(255,236,205,0.8)' }}>{GLYPH[piece]}</span>)}
              </div>
            );
          })}
        </div>
      </div>
      <div style={{ flex: 1, minHeight: 0, padding: '4px 6px', borderRadius: 8, background: cardBg, border: `1px solid ${cardBorder}`, fontSize: 7.5, color: textColor, overflow: 'hidden' }}>
        <div style={{ fontWeight: 800, opacity: 0.6, fontSize: 6.5, letterSpacing: 1, marginBottom: 2 }}>ХОДЫ</div>
        <div style={{ display: 'grid', gridTemplateColumns: '10px 1fr 1fr', gap: 1, fontVariantNumeric: 'tabular-nums' }}>
          {(isCk
            ? [['1.', 'c3-d4', 'b6-c5'], ['2.', 'd4:b6', 'a7:c5'], ['3.', 'e3-d4', 'c5:e3']]
            : [['1.', 'e4', 'e5'], ['2.', 'Nf3', 'Nc6'], ['3.', 'Bb5', 'a6']]
          ).map(r => r.map((c, i) => <span key={i} style={{ opacity: i === 0 ? 0.5 : 1 }}>{c}</span>))}
        </div>
      </div>
      <div style={{ display: 'flex', gap: 4 }}>
        <div style={{ flex: 1, padding: '4px 4px', borderRadius: Math.max(3, radius - 6), textAlign: 'center', fontSize: 7, fontWeight: 700, background: `linear-gradient(90deg, ${accent}, ${gradient})`, color: '#fff' }}>Предложить ничью</div>
        <div style={{ flex: 1, padding: '4px 4px', borderRadius: Math.max(3, radius - 6), textAlign: 'center', fontSize: 7, fontWeight: 700, background: cardBg, border: `1px solid ${cardBorder}`, color: textColor }}>Сдаться</div>
      </div>
    </div>
  );
}

// ─── Тайна горного аула: фаза дня, таймер, живые игроки ─────────────────────

function AulPreview({ accent, gradient, textColor, cardBg, cardBorder, radius, font }: Omit<DuelShared, 'cfg'>) {
  const players = [
    { name: 'Аслан', emoji: '🙂', me: true, out: false, speaking: true },
    { name: 'Марина', emoji: '😎', me: false, out: false, speaking: false },
    { name: 'Тимур', emoji: '🧐', me: false, out: false, speaking: false },
    { name: 'Динара', emoji: '😄', me: false, out: true, speaking: false },
    { name: 'Нарт', emoji: '🙂', me: false, out: false, speaking: false },
  ];
  const textFont = `${font ? `${font}, ` : ''}'Golos Text', 'Segoe UI', system-ui, sans-serif`;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, height: '100%', fontFamily: textFont }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 9, fontWeight: 800, color: textColor }}>
        <span style={{ fontSize: 13 }}>🏔</span> Тайна горного аула
        <span style={{ marginLeft: 'auto', fontSize: 7, fontWeight: 700, padding: '2px 6px', borderRadius: 6, background: `${accent}22`, border: `1px solid ${accent}66`, color: accent }}>день 2 · тур 1</span>
      </div>
      <div style={{
        padding: '5px 7px', borderRadius: 8, background: cardBg, border: `1px solid ${cardBorder}`,
        display: 'flex', alignItems: 'center', gap: 6, fontSize: 8, fontWeight: 800, color: textColor,
      }}>
        <span style={{ padding: '2px 6px', borderRadius: 6, background: `linear-gradient(90deg, ${accent}, ${gradient})`, color: '#fff', fontSize: 7.5 }}>Обсуждение</span>
        <span style={{ flex: 1, opacity: 0.75 }}>Речи: у каждого 45 секунд</span>
        <span style={{ fontVariantNumeric: 'tabular-nums', color: accent }}>01:32</span>
      </div>
      <div style={{ height: 4, borderRadius: 3, background: cardBorder, overflow: 'hidden' }}>
        <div style={{ width: '62%', height: '100%', background: `linear-gradient(90deg, ${accent}, ${gradient})` }} />
      </div>
      <div style={{ flex: 1, minHeight: 0, padding: '4px 6px', borderRadius: 8, background: cardBg, border: `1px solid ${cardBorder}`, fontSize: 8, color: textColor, overflow: 'hidden' }}>
        <div style={{ fontWeight: 800, opacity: 0.6, fontSize: 6.5, letterSpacing: 1, marginBottom: 3 }}>АУЛ · 4/5 ЖИВЫ</div>
        {players.map(p => (
          <div key={p.name} style={{
            display: 'flex', alignItems: 'center', gap: 5, padding: '3px 4px', borderRadius: 6, fontSize: 8, fontWeight: 700,
            background: p.speaking ? `${accent}1f` : 'transparent',
            border: `1px solid ${p.speaking ? `${accent}55` : 'transparent'}`,
            opacity: p.out ? 0.45 : 1, marginBottom: 2,
          }}>
            <span style={{ fontSize: 10 }}>{p.emoji}</span>
            <span style={{ flex: 1, textDecoration: p.out ? 'line-through' : 'none' }}>{p.name}</span>
            {p.me && <span style={{ fontSize: 6.5, fontWeight: 800, padding: '1px 4px', borderRadius: 5, background: `${accent}2e`, border: `1px solid ${accent}66`, color: accent }}>ты</span>}
            {p.out && <span style={{ fontSize: 6.5, opacity: 0.7 }}>выбыл</span>}
            {p.speaking && <span style={{ color: accent }}>🗣</span>}
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 4 }}>
        <div style={{ flex: 1, padding: '4px 4px', borderRadius: Math.max(3, radius - 6), textAlign: 'center', fontSize: 7, fontWeight: 700, background: `linear-gradient(90deg, ${accent}, ${gradient})`, color: '#fff' }}>🎙 Речь</div>
        <div style={{ flex: 1, padding: '4px 4px', borderRadius: Math.max(3, radius - 6), textAlign: 'center', fontSize: 7, fontWeight: 700, background: cardBg, border: `1px solid ${cardBorder}`, color: textColor }}>Голосовать</div>
      </div>
    </div>
  );
}

export function PhonePreview({ cfg, view = 'home', game = null }: PhonePreviewProps) {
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
  // Жидкое стекло темы — как в buildTheme клиента телефона: решает только previewConfig.glass.enabled
  const glass: LiquidGlassConfig = resolveGlass(cfg.glass ?? {}, GLASS_DEFAULTS);
  const glassStyle = glass.enabled
    ? (glassVars(glass, { cardBg, textColor, accent }, 'medium', 'lg-preview-play') as React.CSSProperties)
    : {};
  // экран партии: игра — из привязки темы; общая тема без привязки показывает шахматы (витрина доски)
  const duelKind: 'chess' | 'checkers' = game === 'checkers' ? 'checkers' : 'chess';
  const isAul = game === 'mountain_aul';

  return (
    <div className="ie-phone">
      <div style={{
        position: 'relative', width: '100%', height: '100%', overflow: 'hidden',
        borderRadius: 25, background: bg, color: textColor, fontFamily: font,
        display: 'flex', flexDirection: 'column',
        ...glassStyle,
      }} data-lg={glass.enabled ? 'on' : 'off'}>
        {bgImage && (
          <div style={{ position: 'absolute', inset: 0, background: `${overlay} url(${bgImage}) center/cover` }} />
        )}

        {view === 'game' ? (
          <div style={{ position: 'relative', flex: 1, minHeight: 0, padding: 8, display: 'flex', flexDirection: 'column' }}>
            {isAul ? (
              <AulPreview accent={accent} gradient={gradient} textColor={textColor} cardBg={cardBg} cardBorder={cardBorder} radius={radius} font={font} />
            ) : (
              <DuelPreview key={duelKind} kind={duelKind} cfg={cfg} accent={accent} gradient={gradient} textColor={textColor} cardBg={cardBg} cardBorder={cardBorder} radius={radius} font={font} />
            )}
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
          <div className={glass.enabled ? 'lg' : undefined} style={{
            flex: 1, padding: 9, borderRadius: radius,
            background: cardBg,
            border: `1px solid ${cardBorder}`,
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
        <nav className={glass.enabled ? 'lg lg--quiet' : undefined} style={{
          position: 'relative', flexShrink: 0, display: 'flex', padding: '5px 0 6px',
          background: navBg, backdropFilter: 'blur(12px)', borderTop: `1px solid ${cardBorder}`,
        }}>
          {NAV.map((it, i) => {
            const active = view === 'game' ? i === 1 : i === 0;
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
