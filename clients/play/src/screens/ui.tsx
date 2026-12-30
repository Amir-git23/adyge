import type { CSSProperties, ReactNode } from 'react';

// ─── Общие помощники для экранов игрока ──────────────────────────────────────

/** Приводит timestamp к миллисекундам (сервер местами отдаёт секунды). */
export function normTs(ts?: number | null): number | null {
  if (!ts || ts <= 0) return null;
  return ts < 1e12 ? ts * 1000 : ts;
}

/** Относительное время по-русски: «2 ч назад», «3 дн назад», дата. */
export function relativeTime(ts?: number | null): string {
  const t = normTs(ts);
  if (!t) return '—';
  const diff = Date.now() - t;
  const min = Math.floor(diff / 60000);
  if (min < 1) return 'только что';
  if (min < 60) return `${min} мин назад`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} ч назад`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d} дн назад`;
  return new Date(t).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
}

export function fmtDate(ts?: number | null): string {
  const t = normTs(ts);
  if (!t) return '—';
  return new Date(t).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export const ROLE_META: Record<string, { label: string; color: string }> = {
  civilian:  { label: 'Горец',      color: '#4ade80' },
  mafia:     { label: 'Альмаст',      color: '#f87171' },
  commissar: { label: 'Следопыт',   color: '#60a5fa' },
  doctor:    { label: 'Лекарь',     color: '#22d3ee' },
  mistress:  { label: 'Заговорщик', color: '#ec4899' },
  tamada:    { label: 'Тамада',     color: '#f59e0b' },
};

export function roleLabel(role?: string | null): string {
  if (!role) return '—';
  return ROLE_META[role]?.label || role;
}

export const GAME_LABELS: Record<string, string> = {
  mountain_aul: 'Горный аул',
  chess: 'Шахматы',
};

export function gameLabel(id?: string | null): string {
  if (!id) return '—';
  return GAME_LABELS[id] || id;
}

/**
 * Очки/счёт матча: с шахмат они могут быть дробными (½ за ничью).
 * Целые — как есть (2), половина — «½», полтора — «1½»; без хвоста нулей.
 */
export function fmtPoints(n: number | null | undefined): string {
  if (n == null || !isFinite(Number(n))) return '—';
  const v = Math.round(Number(n) * 10) / 10;
  const sign = v < 0 ? '−' : '';
  const abs = Math.abs(v);
  const intPart = Math.floor(abs);
  const frac = Math.round((abs - intPart) * 10) / 10;
  if (frac === 0.5) return `${sign}${intPart > 0 ? intPart : ''}½`;
  if (frac === 0) return `${sign}${intPart}`;
  return `${sign}${abs}`;
}

/** Очки с подписью: «1½ очк.» */
export function fmtPointsLabel(n: number | null | undefined): string {
  return `${fmtPoints(n)} очк.`;
}

export const RARITY_COLORS: Record<string, string> = {
  common: '#94a3b8',
  rare: '#60a5fa',
  epic: '#a855f7',
  legendary: '#f59e0b',
  mythic: '#f0abfc',
};

export const PLACE_COLORS: Record<number, string> = {
  1: '#f59e0b',
  2: '#c0c8d8',
  3: '#cd7f32',
};

export const cardCss: CSSProperties = {
  background: 'var(--card-bg)',
  borderRadius: 'var(--radius, 14px)',
  border: '1px solid var(--card-border)',
  padding: 14,
};

export const backBtnCss: CSSProperties = {
  padding: '8px 14px', background: 'transparent', color: 'var(--text, #e8ecf5)',
  border: '1px solid var(--card-border)', borderRadius: 10, cursor: 'pointer', fontSize: 13,
};

export function Chip({ active, onClick, children, style }: {
  active?: boolean; onClick?: () => void; children: ReactNode; style?: CSSProperties;
}) {
  return (
    <button onClick={onClick} style={{
      padding: '7px 12px', borderRadius: 999, fontSize: 12, fontWeight: 700, cursor: 'pointer',
      background: active ? 'linear-gradient(90deg, var(--accent, #22d3ee), var(--gradient, #8b5cf6))' : 'var(--card-bg)',
      color: active ? '#fff' : '#a9b2cc',
      border: `1px solid ${active ? 'transparent' : 'var(--card-border)'}`,
      whiteSpace: 'nowrap', flexShrink: 0,
      ...style,
    }}>{children}</button>
  );
}

export function StatTile({ label, value, color }: { label: string; value: ReactNode; color?: string }) {
  return (
    <div style={{ padding: '10px 12px', background: 'rgba(0,0,0,0.22)', borderRadius: 12, border: '1px solid var(--card-border)' }}>
      <div style={{ fontSize: 10.5, opacity: 0.6 }}>{label}</div>
      <div style={{ fontSize: 17, fontWeight: 800, color: color || 'var(--accent, #22d3ee)', marginTop: 3 }}>{value}</div>
    </div>
  );
}

/** Кликабельный ник другого игрока. */
export function PlayerLink({ userId, nickname, onOpen, style }: {
  userId: number; nickname: string; onOpen?: (userId: number) => void; style?: CSSProperties;
}) {
  if (!onOpen) return <span style={style}>{nickname}</span>;
  return (
    <span
      onClick={(e) => { e.stopPropagation(); onOpen(userId); }}
      style={{
        cursor: 'pointer',
        textDecoration: 'underline',
        textDecorationStyle: 'dotted',
        textDecorationColor: 'rgba(232,236,245,0.45)',
        textUnderlineOffset: 3,
        ...style,
      }}
      title="Открыть профиль"
    >
      {nickname}
    </span>
  );
}

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
      <div style={{ fontSize: 13.5, fontWeight: 800 }}>{children}</div>
      {right}
    </div>
  );
}
