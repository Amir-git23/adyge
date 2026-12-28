import { useEffect, useState, type CSSProperties } from 'react';
import { api, SERVER_URL } from '../api';

export function RestoreModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [step, setStep] = useState<'form' | 'code' | 'done'>('form');
  const [file, setFile] = useState<File | null>(null);
  const [reason, setReason] = useState('');
  const [agree, setAgree] = useState(false);
  const [code, setCode] = useState('');
  const [serverCode, setServerCode] = useState('');
  const [expiresAt, setExpiresAt] = useState(0);
  const [nowTs, setNowTs] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [result, setResult] = useState<any>(null);

  useEffect(() => {
    const t = setInterval(() => setNowTs(Date.now()), 500);
    return () => clearInterval(t);
  }, []);

  const expiresLeft = Math.max(0, Math.ceil((expiresAt - nowTs) / 1000));

  async function requestCode() {
    setErr('');
    if (!file) return setErr('Выберите .db файл');
    if (!reason.trim()) return setErr('Укажите причину');
    if (!agree) return setErr('Подтвердите, что понимаете последствия');
    setBusy(true);
    try {
      const r = await api('/api/admin/confirmation/request', {
        method: 'POST',
        body: JSON.stringify({
          action: 'restore_backup',
          payload: { reason: reason.trim() },
        }),
      });
      setServerCode(r.code);
      setExpiresAt(r.expiresAt);
      setStep('code');
    } catch (e: any) {
      setErr(e.message || 'Ошибка');
    } finally { setBusy(false); }
  }

  async function execute() {
    setErr('');
    if (!file) return setErr('Файл потерян');
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('reason', reason.trim());
      fd.append('confirmationCode', code.trim());

      const res = await fetch(`${SERVER_URL}/api/admin/backups/restore`, {
        method: 'POST',
        credentials: 'include',
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error?.message || 'Ошибка восстановления');
      }
      setResult(data);
      setStep('done');
    } catch (e: any) {
      setErr(e.message || 'Ошибка');
    } finally { setBusy(false); }
  }

  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', zIndex: 10000,
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20,
    }}>
      <div style={{
        background: 'var(--bg-deep)', padding: 24, borderRadius: 18,
        border: '1px solid color-mix(in srgb, var(--accent) 33%, transparent)', maxWidth: 520, width: '100%',
        boxShadow: '0 0 40px rgba(34,211,238,0.2)',
      }}>
        <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--accent)', marginBottom: 8 }}>
          ♻ Восстановление из бэкапа
        </div>

        {step === 'form' && (
          <>
            <div style={{ fontSize: 14, lineHeight: 1.6, opacity: 0.85, marginBottom: 12 }}>
              Текущие данные будут заменены содержимым выбранного <code>.db</code> файла.
              Перед заменой автоматически создаётся safety-копия текущей БД в папке <code>backups/</code>.
            </div>

            <label style={lbl}>Файл бэкапа (.db)</label>
            <input
              type="file"
              accept=".db,application/x-sqlite3,application/octet-stream"
              onChange={e => setFile(e.target.files?.[0] || null)}
              style={{ fontSize: 12, color: 'var(--text)', marginBottom: 12, display: 'block' }}
            />
            {file && (
              <div style={{ fontSize: 12, opacity: 0.7, marginBottom: 12 }}>
                Выбран: <b>{file.name}</b> ({(file.size / 1024).toFixed(1)} KB)
              </div>
            )}

            <label style={lbl}>Причина восстановления</label>
            <input
              value={reason}
              onChange={e => setReason(e.target.value)}
              placeholder="Например: откат после тестов"
              style={inputStyle}
            />

            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, marginTop: 14 }}>
              <input type="checkbox" checked={agree} onChange={e => setAgree(e.target.checked)} />
              Я понимаю, что текущие данные будут перезаписаны
            </label>

            {err && <div style={{ color: 'var(--danger)', fontSize: 12, marginTop: 10 }}>{err}</div>}

            <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
              <button onClick={onClose} style={btnGhost}>Отмена</button>
              <button
                disabled={busy || !file || !reason.trim() || !agree}
                onClick={requestCode}
                style={{ ...btnPrimary, opacity: (busy || !file || !reason.trim() || !agree) ? 0.4 : 1 }}
              >
                {busy ? '…' : 'Получить код подтверждения'}
              </button>
            </div>
          </>
        )}

        {step === 'code' && (
          <>
            <div style={{ fontSize: 14, opacity: 0.8, marginBottom: 8 }}>
              Одноразовый код (действует до {new Date(expiresAt).toLocaleTimeString('ru-RU')}):
            </div>
            <div style={{
              padding: 16, background: 'var(--bg-deep)', borderRadius: 12, textAlign: 'center',
              marginBottom: 12, border: '1px solid var(--border)',
            }}>
              <div style={{ fontSize: 32, fontWeight: 800, letterSpacing: 8, color: 'var(--warn)' }}>{serverCode}</div>
            </div>

            <input
              value={code}
              onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="Введите код"
              style={{ ...inputStyle, textAlign: 'center', letterSpacing: 4, fontSize: 18 }}
            />

            <div style={{ fontSize: 12, opacity: 0.65, marginTop: 8 }}>
              Осталось: {expiresLeft} сек. Файл: <b>{file?.name}</b>
            </div>

            {err && <div style={{ color: 'var(--danger)', fontSize: 12, marginTop: 8 }}>{err}</div>}

            <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
              <button onClick={() => { setStep('form'); setErr(''); }} style={btnGhost}>Назад</button>
              <button
                disabled={busy || code.length !== 6 || expiresLeft === 0}
                onClick={execute}
                style={{ ...btnPrimary, opacity: (busy || code.length !== 6 || expiresLeft === 0) ? 0.4 : 1 }}
              >
                {busy ? '…' : 'Восстановить'}
              </button>
            </div>
          </>
        )}

        {step === 'done' && (
          <>
            <div style={{ fontSize: 14, color: 'var(--ok)', marginBottom: 10 }}>
              ✅ Бэкап восстановлен.
            </div>
            {result?.safetyBackup && (
              <div style={{ fontSize: 12, opacity: 0.75, marginBottom: 10 }}>
                Safety-копия текущей БД: <code>{result.safetyBackup}</code>
              </div>
            )}
            <div style={{ fontSize: 12, opacity: 0.7, marginBottom: 16 }}>
              Скорее всего потребуется войти заново (сессии из бэкапа заменят текущие).
            </div>
            <button onClick={onDone} style={btnPrimary}>Понятно</button>
          </>
        )}
      </div>
    </div>
  );
}

const lbl: CSSProperties = { display: 'block', fontSize: 12, opacity: 0.6, marginBottom: 4 };
const inputStyle: CSSProperties = {
  width: '100%', padding: 12, fontSize: 14, background: 'var(--bg-deep)', color: 'var(--text)',
  border: '1px solid var(--border)', borderRadius: 10, outline: 'none', boxSizing: 'border-box',
};
const btnGhost: CSSProperties = {
  padding: '10px 16px', fontSize: 14, fontWeight: 600, background: 'transparent',
  color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 8, cursor: 'pointer',
};
const btnPrimary: CSSProperties = {
  padding: '10px 16px', fontSize: 14, fontWeight: 700,
  background: 'linear-gradient(90deg,var(--accent),var(--violet))', color: 'var(--accent-text)',
  border: 'none', borderRadius: 8, cursor: 'pointer',
};