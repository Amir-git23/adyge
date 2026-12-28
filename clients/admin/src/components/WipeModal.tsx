import { useEffect, useState, type CSSProperties } from 'react';
import { api } from '../api';

type Step = 'warning' | 'pin' | 'phrase' | 'code' | 'done';

export function WipeModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [step, setStep] = useState<Step>('warning');
  const [agree, setAgree] = useState(false);
  const [pin, setPin] = useState('');
  const [phrase, setPhrase] = useState('');
  const [deleteUploads, setDeleteUploads] = useState(true);
  const [code, setCode] = useState('');
  const [serverCode, setServerCode] = useState('');
  const [notBefore, setNotBefore] = useState(0);
  const [expiresAt, setExpiresAt] = useState(0);
  const [nowTs, setNowTs] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [result, setResult] = useState<any>(null);

  useEffect(() => {
    const t = setInterval(() => setNowTs(Date.now()), 250);
    return () => clearInterval(t);
  }, []);

  const waitLeft = Math.max(0, Math.ceil((notBefore - nowTs) / 1000));
  const expiresLeft = Math.max(0, Math.ceil((expiresAt - nowTs) / 1000));
  const canSubmitCode = waitLeft === 0 && expiresLeft > 0 && code.trim().length === 6;

  async function prepare() {
    setErr('');
    if (phrase.trim().toUpperCase() !== 'СТЕРЕТЬ ВСЁ') {
      setErr('Фраза должна быть точно: СТЕРЕТЬ ВСЁ');
      return;
    }
    setBusy(true);
    try {
      const r = await api('/api/admin/wipe/prepare', {
        method: 'POST',
        body: JSON.stringify({ pin, phrase: phrase.trim(), deleteUploads }),
      });
      setServerCode(r.code);
      setNotBefore(r.notBefore);
      setExpiresAt(r.expiresAt);
      setStep('code');
    } catch (e: any) {
      setErr(e.message || 'Ошибка');
    } finally { setBusy(false); }
  }

  async function execute() {
    setErr('');
    setBusy(true);
    try {
      const r = await api('/api/admin/wipe/execute', {
        method: 'POST',
        body: JSON.stringify({
          pin,
          phrase: phrase.trim(),
          deleteUploads,
          confirmationCode: code.trim(),
        }),
      });
      setResult(r);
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
        border: '1px solid #7f1d1d', maxWidth: 520, width: '100%',
        boxShadow: '0 0 40px rgba(239,68,68,0.25)',
      }}>
        <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--danger)', marginBottom: 8 }}>
          ⚠️ Полный сброс данных
        </div>

        {step === 'warning' && (
          <>
            <div style={{ fontSize: 14, lineHeight: 1.6, opacity: 0.85, marginBottom: 12 }}>
              Это действие удалит <b>все</b> данные платформы: пользователей (кроме пересозданного админа),
              комнаты, матчи, статистику, транзакции, инвентарь, предметы, редкости, кейсы, достижения,
              промокоды, Бэзэр, турниры, коллективные кейсы, сессии, настройки и аудит.
            </div>
            <div style={{ fontSize: 14, color: 'var(--danger)', marginBottom: 12 }}>
              Перед удалением будет автоматически создан бэкап БД в папке <code>backups/</code>.
            </div>
            <div style={{ fontSize: 14, color: 'var(--orange)', marginBottom: 12 }}>
              Администратор будет пересоздан с PIN из файла <code>.env</code>. После сброса потребуется войти заново.
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, marginBottom: 16 }}>
              <input type="checkbox" checked={agree} onChange={e => setAgree(e.target.checked)} />
              Я понимаю, что все данные будут удалены безвозвратно
            </label>
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={onClose} style={btnGhost}>Отмена</button>
              <button disabled={!agree} onClick={() => setStep('pin')} style={{ ...btnDanger, opacity: agree ? 1 : 0.4 }}>
                Продолжить
              </button>
            </div>
          </>
        )}

        {step === 'pin' && (
          <>
            <div style={{ fontSize: 14, opacity: 0.8, marginBottom: 12 }}>
              Введите PIN администратора для подтверждения личности.
            </div>
            <input value={pin} onChange={e => setPin(e.target.value)} type="password" inputMode="numeric"
              placeholder="PIN" style={inputStyle} />
            {err && <div style={{ color: 'var(--danger)', fontSize: 12, marginTop: 8 }}>{err}</div>}
            <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
              <button onClick={() => setStep('warning')} style={btnGhost}>Назад</button>
              <button disabled={!pin.trim()} onClick={() => { setErr(''); setStep('phrase'); }}
                style={{ ...btnDanger, opacity: pin.trim() ? 1 : 0.4 }}>
                Далее
              </button>
            </div>
          </>
        )}

        {step === 'phrase' && (
          <>
            <div style={{ fontSize: 14, opacity: 0.8, marginBottom: 12 }}>
              Введите фразу <b style={{ color: 'var(--danger)' }}>СТЕРЕТЬ ВСЁ</b> (точно, заглавными).
            </div>
            <input value={phrase} onChange={e => setPhrase(e.target.value)} placeholder="СТЕРЕТЬ ВСЁ" style={inputStyle} />
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, marginTop: 12 }}>
              <input type="checkbox" checked={deleteUploads} onChange={e => setDeleteUploads(e.target.checked)} />
              Также удалить загруженные файлы (uploads)
            </label>
            {err && <div style={{ color: 'var(--danger)', fontSize: 12, marginTop: 8 }}>{err}</div>}
            <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
              <button onClick={() => setStep('pin')} style={btnGhost}>Назад</button>
              <button disabled={busy || phrase.trim().toUpperCase() !== 'СТЕРЕТЬ ВСЁ'} onClick={prepare}
                style={{ ...btnDanger, opacity: phrase.trim().toUpperCase() === 'СТЕРЕТЬ ВСЁ' ? 1 : 0.4 }}>
                {busy ? '…' : 'Получить код подтверждения'}
              </button>
            </div>
          </>
        )}

        {step === 'code' && (
          <>
            <div style={{ fontSize: 14, opacity: 0.8, marginBottom: 8 }}>
              Одноразовый код подтверждения (действует до {new Date(expiresAt).toLocaleTimeString('ru-RU')}):
            </div>
            <div style={{
              padding: 16, background: 'var(--bg-deep)', borderRadius: 12, textAlign: 'center',
              marginBottom: 12, border: '1px solid var(--border)',
            }}>
              <div style={{ fontSize: 32, fontWeight: 800, letterSpacing: 8, color: 'var(--warn)' }}>{serverCode}</div>
            </div>
            {waitLeft > 0 ? (
              <div style={{ fontSize: 14, color: 'var(--orange)', marginBottom: 12 }}>
                Защита от случайного нажатия: подождите {waitLeft} сек…
              </div>
            ) : (
              <div style={{ fontSize: 14, color: 'var(--ok)', marginBottom: 12 }}>
                Можно вводить код. Осталось {expiresLeft} сек.
              </div>
            )}
            <input
              value={code}
              onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              disabled={waitLeft > 0}
              placeholder="Введите код"
              style={{ ...inputStyle, textAlign: 'center', letterSpacing: 4, fontSize: 18 }}
            />
            {err && <div style={{ color: 'var(--danger)', fontSize: 12, marginTop: 8 }}>{err}</div>}
            <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
              <button onClick={() => setStep('phrase')} style={btnGhost}>Назад</button>
              <button disabled={!canSubmitCode || busy} onClick={execute}
                style={{ ...btnDanger, opacity: canSubmitCode ? 1 : 0.4 }}>
                {busy ? '…' : 'СТЕРЕТЬ ВСЁ ОКОНЧАТЕЛЬНО'}
              </button>
            </div>
          </>
        )}

        {step === 'done' && (
          <>
            <div style={{ fontSize: 14, color: 'var(--ok)', marginBottom: 12 }}>
              ✅ Данные удалены. Бэкап: <code>{result?.backup}</code>
            </div>
            <div style={{ fontSize: 12, opacity: 0.7, marginBottom: 16 }}>
              Администратор пересоздан с PIN из <code>.env</code>. Сейчас вы выйдете из админки.
            </div>
            <button onClick={onDone} style={btnDanger}>Понятно</button>
          </>
        )}
      </div>
    </div>
  );
}

const inputStyle: CSSProperties = {
  width: '100%', padding: 12, fontSize: 15, background: 'var(--bg-deep)', color: 'var(--text)',
  border: '1px solid var(--border)', borderRadius: 10, outline: 'none', boxSizing: 'border-box',
};
const btnGhost: CSSProperties = {
  padding: '10px 16px', fontSize: 14, fontWeight: 600, background: 'transparent',
  color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 8, cursor: 'pointer',
};
const btnDanger: CSSProperties = {
  padding: '10px 16px', fontSize: 14, fontWeight: 700,
  background: 'linear-gradient(90deg,#dc2626,#b91c1c)', color: '#fff',
  border: 'none', borderRadius: 8, cursor: 'pointer',
};