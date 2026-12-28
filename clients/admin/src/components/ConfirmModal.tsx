import { useEffect, useState, type CSSProperties } from 'react';
import { api } from '../api';

export function ConfirmModal({ action, payload, title, onConfirm, onCancel }: {
  action: string;
  payload: any;
  title?: string;
  onConfirm: (code: string) => Promise<void> | void;
  onCancel: () => void;
}) {
  const [code, setCode] = useState('');
  const [input, setInput] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const r = await api('/api/admin/confirmation/request', {
          method: 'POST',
          body: JSON.stringify({ action, payload }),
        });
        setCode(r.code);
      } catch (e: any) { setErr(e.message); }
    })();
    // payload — новый объект на каждом рендере; зависим от его содержимого, иначе
    // код запрашивается заново при каждом нажатии клавиши и «меняется на глазах»
  }, [action, JSON.stringify(payload)]);

  async function submit() {
    setErr(''); setBusy(true);
    try {
      await onConfirm(input.trim());
    } catch (e: any) { setErr(e.message); }
    finally { setBusy(false); }
  }

  const inputStyle: CSSProperties = {
    width: '100%', padding: 14, fontSize: 18, textAlign: 'center', letterSpacing: 4,
    background: 'var(--bg-deep)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 12, outline: 'none',
  };

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.65)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10000 }}>
      <div style={{ background: 'var(--surface-2)', padding: 24, borderRadius: 16, width: 420, border: '1px solid var(--border)' }}>
        <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 8 }}>{title || 'Подтверждение действия'}</div>
        <div style={{ fontSize: 14, opacity: 0.7, marginBottom: 16 }}>
          Одноразовый код (действует 60 сек). Введите его для подтверждения.
        </div>
        <div style={{ padding: 16, background: 'var(--bg-deep)', borderRadius: 12, textAlign: 'center', marginBottom: 16 }}>
          <div style={{ fontSize: 12, opacity: 0.6 }}>Код</div>
          <div style={{ fontSize: 36, fontWeight: 700, letterSpacing: 8, color: 'var(--warn)' }}>{code || '…'}</div>
        </div>
        <input
          value={input}
          onChange={e => setInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
          placeholder="Введите код"
          style={inputStyle}
        />
        {err && <div style={{ color: 'var(--danger)', marginTop: 8 }}>{err}</div>}
        <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
          <button onClick={onCancel} disabled={busy} style={{
            flex: 1, padding: 12, background: 'transparent', color: 'var(--text)',
            border: '1px solid var(--border)', borderRadius: 8,
          }}>Отмена</button>
          <button onClick={submit} disabled={busy || input.length !== 6} style={{
            flex: 1, padding: 12, background: 'var(--warn)', color: 'var(--on-accent)',
            border: 'none', borderRadius: 8, fontWeight: 600,
            opacity: (busy || input.length !== 6) ? 0.5 : 1,
          }}>
            {busy ? '…' : 'Подтвердить'}
          </button>
        </div>
      </div>
    </div>
  );
}