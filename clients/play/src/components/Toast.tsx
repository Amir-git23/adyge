import { useEffect, useState } from 'react';

// Глобальные уведомления и подтверждения для телефона (вместо системных alert/confirm).
//   toast('Куплено')                      — успех
//   toast(e.message, 'error')             — ошибка
//   await confirmDialog('Купить «X»?')    — модалка «Да / Отмена» (Promise<boolean>)
type Kind = 'success' | 'error' | 'info';
interface Toast { id: number; text: string; kind: Kind }
interface Dialog { id: number; text: string; ok: string; cancel: string; resolve: (v: boolean) => void }

let counter = 0;
let toasts: Toast[] = [];
let dialog: Dialog | null = null;
const listeners = new Set<() => void>();
const emit = () => { for (const l of listeners) l(); };

export function toast(text: string, kind: Kind = 'success') {
  const id = ++counter;
  toasts = [...toasts.slice(-2), { id, text, kind }];
  emit();
  setTimeout(() => { toasts = toasts.filter(t => t.id !== id); emit(); }, kind === 'error' ? 6000 : 3500);
}

export function confirmDialog(text: string, ok = 'Да', cancel = 'Отмена'): Promise<boolean> {
  return new Promise(resolve => {
    dialog = { id: ++counter, text, ok, cancel, resolve };
    emit();
  });
}
function closeDialog(result: boolean) {
  const d = dialog; dialog = null; emit();
  d?.resolve(result);
}

export function ToastHost() {
  const [, force] = useState(0);
  useEffect(() => { const f = () => force(v => v + 1); listeners.add(f); return () => { listeners.delete(f); }; }, []);
  return (
    <>
      {/* тосты — над нижней навигацией */}
      <div style={{ position: 'fixed', left: 12, right: 12, bottom: 'calc(84px + env(safe-area-inset-bottom, 0px))', zIndex: 9999, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, pointerEvents: 'none' }}>
        {toasts.map(t => (
          <div key={t.id} onClick={() => { toasts = toasts.filter(x => x.id !== t.id); emit(); }} style={{
            pointerEvents: 'auto', cursor: 'pointer', maxWidth: 360, padding: '12px 18px', borderRadius: 14, fontSize: 14, fontWeight: 600, lineHeight: 1.4,
            background: t.kind === 'error' ? '#7f1d1d' : t.kind === 'info' ? '#1e293b' : '#166534',
            color: '#fff', border: `1px solid ${t.kind === 'error' ? '#f87171' : t.kind === 'info' ? '#94a3b8' : '#4ade80'}`,
            boxShadow: '0 10px 30px rgba(0,0,0,0.45)', animation: 'adyge-toast-in 200ms ease-out',
          }}>{t.kind === 'error' ? '✕ ' : t.kind === 'info' ? 'ℹ ' : '✓ '}{t.text}</div>
        ))}
      </div>

      {dialog && (
        <div onClick={() => closeDialog(false)} style={{ position: 'fixed', inset: 0, zIndex: 10000, background: 'rgba(2,6,23,0.7)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', animation: 'adyge-fade-in 160ms ease-out' }}>
          <div onClick={e => e.stopPropagation()} style={{
            width: '100%', maxWidth: 440, margin: '0 auto', padding: '22px 20px calc(22px + env(safe-area-inset-bottom, 0px))',
            background: 'linear-gradient(180deg, #141a2e, #0f1425)', color: '#e8e6e1',
            border: '1px solid rgba(255,255,255,0.1)', borderBottom: 'none', borderRadius: '24px 24px 0 0',
            boxShadow: '0 -20px 60px rgba(0,0,0,0.6)', animation: 'adyge-sheet-in 240ms cubic-bezier(0.2, 0.9, 0.3, 1)',
          }}>
            <div style={{ width: 44, height: 4, borderRadius: 2, background: 'rgba(255,255,255,0.18)', margin: '0 auto 16px' }} />
            <div style={{ fontSize: 17, fontWeight: 700, lineHeight: 1.45, marginBottom: 18 }}>{dialog.text}</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <button onClick={() => closeDialog(false)} style={{ padding: '14px 12px', borderRadius: 14, fontSize: 15, fontWeight: 700, background: 'rgba(255,255,255,0.08)', color: '#cbd5e1', border: '1px solid rgba(255,255,255,0.14)', cursor: 'pointer' }}>{dialog.cancel}</button>
              <button onClick={() => closeDialog(true)} autoFocus style={{ padding: '14px 12px', borderRadius: 14, fontSize: 15, fontWeight: 800, background: 'linear-gradient(90deg, #22d3ee, #8b5cf6)', color: '#0b0d12', border: 'none', cursor: 'pointer', boxShadow: '0 6px 24px rgba(139,92,246,0.45)' }}>{dialog.ok}</button>
            </div>
          </div>
        </div>
      )}
      <style>{`@keyframes adyge-toast-in { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: none; } }
@keyframes adyge-fade-in { from { opacity: 0; } to { opacity: 1; } }
@keyframes adyge-sheet-in { from { transform: translateY(40px); opacity: 0; } to { transform: none; opacity: 1; } }`}</style>
    </>
  );
}
