import { useEffect, useState } from 'react';

// Всплывающие уведомления админки вместо блокирующего alert().
//   toast('Создано')                 — успех (зелёный)
//   toast(e.message, 'error')        — ошибка (красный)
//   toast('Проверено', 'info')       — нейтральное
type Kind = 'success' | 'error' | 'info';
interface Toast { id: number; text: string; kind: Kind }

let counter = 0;
const listeners = new Set<(t: Toast[]) => void>();
let items: Toast[] = [];

function emit() { for (const l of listeners) l(items); }

export function toast(text: string, kind: Kind = 'success') {
  const id = ++counter;
  items = [...items.slice(-3), { id, text, kind }];
  emit();
  // ошибки и важное (временный PIN) висят дольше
  const ttl = kind === 'error' ? 7000 : 5000;
  setTimeout(() => { items = items.filter(t => t.id !== id); emit(); }, ttl);
}

const COLORS: Record<Kind, { bg: string; border: string; icon: string }> = {
  success: { bg: '#0B6B3A', border: '#34d399', icon: '✓' },
  error: { bg: '#7f1d1d', border: '#f87171', icon: '✕' },
  info: { bg: '#1e293b', border: '#94a3b8', icon: 'ℹ' },
};

export function ToastHost() {
  const [list, setList] = useState<Toast[]>(items);
  useEffect(() => {
    listeners.add(setList);
    return () => { listeners.delete(setList); };
  }, []);
  if (!list.length) return null;
  return (
    <div style={{ position: 'fixed', right: 20, bottom: 20, zIndex: 9999, display: 'flex', flexDirection: 'column', gap: 8, maxWidth: 420 }}>
      {list.map(t => {
        const c = COLORS[t.kind];
        return (
          <div key={t.id} onClick={() => { items = items.filter(x => x.id !== t.id); emit(); }}
            style={{
              display: 'flex', alignItems: 'flex-start', gap: 10, padding: '12px 16px', borderRadius: 12,
              background: c.bg, color: '#fff', border: `1px solid ${c.border}`,
              boxShadow: '0 10px 30px rgba(0,0,0,0.35)', fontSize: 14, lineHeight: 1.45,
              cursor: 'pointer', whiteSpace: 'pre-wrap', animation: 'adyge-toast-in 220ms ease-out',
            }}>
            <span style={{ flex: '0 0 auto', width: 20, height: 20, borderRadius: '50%', background: c.border, color: c.bg, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 800, marginTop: 1 }}>{c.icon}</span>
            <span>{t.text}</span>
          </div>
        );
      })}
      <style>{`@keyframes adyge-toast-in { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: none; } }`}</style>
    </div>
  );
}
