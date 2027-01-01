/**
 * Реакции (эмодзи) во время партии: кнопка в шапке экрана и всплывающая палитра.
 * Кнопка есть в каждой игре — «Танки», «Аул», шахматы, шашки; отправка уходит через общий
 * обработчик App (socket `emote:send`), и комната получает `emote:show`: ТВ рисует пузырь
 * (в «Танках» — над машиной игрока), телефоны — короткий тост.
 */
import { useState } from 'react';

/** базовый набор — совпадает с DEFAULT_EMOTES в App и FREE_EMOTES на сервере */
export const BASE_EMOTES = ['😀', '😂', '😢', '🔥', '👍', '❤️', '😱', '👏'];

export function ReactionButton({ onEmote, emojis, label = 'Реакция' }: { onEmote: (e: string) => void; emojis?: string[]; label?: string }) {
  const [open, setOpen] = useState(false);
  const list = emojis && emojis.length ? emojis : BASE_EMOTES;
  return (
    <div style={{ position: 'relative', flexShrink: 0 }}>
      <button type="button" aria-label={label} aria-expanded={open} title={label}
        onClick={() => setOpen(o => !o)}
        style={{ padding: '8px 11px', borderRadius: 999, border: '1px solid var(--card-border, rgba(255,255,255,0.16))', background: open ? 'var(--accent, #22d3ee)' : 'rgba(255,255,255,0.07)', color: open ? '#06121a' : 'inherit', fontSize: 18, lineHeight: 1, cursor: 'pointer' }}>
        😀
      </button>
      {open && (
        <>
          {/* прозрачная подложка: касание мимо палитры закрывает её */}
          <div aria-hidden onClick={() => setOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 10490 }} />
          <div role="menu" style={{ position: 'absolute', right: 0, top: 'calc(100% + 6px)', zIndex: 10500, display: 'flex', flexWrap: 'wrap', gap: 6, padding: 10, borderRadius: 14, background: 'var(--card-bg, rgba(10,14,22,0.96))', border: '1px solid var(--card-border, rgba(255,255,255,0.16))', boxShadow: '0 10px 30px rgba(0,0,0,0.45)', width: 236 }}>
            {list.map(e => (
              <button key={e} type="button" role="menuitem" aria-label={`Реакция ${e}`} onClick={() => { onEmote(e); setOpen(false); }}
                style={{ fontSize: 26, width: 48, height: 48, borderRadius: 12, border: 'none', background: 'rgba(255,255,255,0.07)', cursor: 'pointer' }}>{e}</button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
