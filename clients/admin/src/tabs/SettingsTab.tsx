import { useEffect, useState, type CSSProperties } from 'react';
import { api } from '../api';
import { toast } from '../components/Toast';
import { ConfirmModal } from '../components/ConfirmModal';
import { WipeModal } from '../components/WipeModal';
import { RestoreModal } from '../components/RestoreModal';
import { GlassSettings } from '../components/GlassSettings';
import type { LiquidGlassConfig } from '../components/LiquidGlass';

export function SettingsTab({ theme, onAdminGlass }: {
  /** тема панели «день/вечер» — от неё зависит подложка стекла в образце */
  theme: 'light' | 'dark';
  /** применить черновик профиля админки сразу ко всей панели */
  onAdminGlass: (g: LiquidGlassConfig) => void;
}) {
  const [s, setS] = useState<any>(null);
  const [confirm, setConfirm] = useState<null | { kind: 'save' | 'end-all' }>(null);
  const [endReason, setEndReason] = useState('');
  const [backups, setBackups] = useState<any[]>([]);
  const [backupBusy, setBackupBusy] = useState(false);
  const [showWipe, setShowWipe] = useState(false);
  const [showRestore, setShowRestore] = useState(false);

  async function load() {
    const d = await api('/api/admin/settings/auth');
    setS(d);
  }
  async function loadBackups() {
    try {
      const d = await api('/api/admin/backups');
      setBackups(d.backups || []);
    } catch {}
  }
  useEffect(() => { load(); loadBackups(); }, []);

  async function createBackup() {
    setBackupBusy(true);
    try {
      const r = await api('/api/admin/backups', { method: 'POST', body: JSON.stringify({ tag: 'manual' }) });
      toast(`Бэкап создан: ${r.backup}`);
      await loadBackups();
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setBackupBusy(false); }
  }

  if (!s) return <div>Загрузка…</div>;

  const inp = (): CSSProperties => ({
    width: '100%', padding: 10, fontSize: 14, marginTop: 4,
    background: 'var(--bg-deep)', color: 'var(--text)',
    border: '1px solid var(--border)', borderRadius: 8, outline: 'none',
  });

  return (
    <div>
      <h1 style={{ fontSize: 28, marginBottom: 16 }}>Настройки аутентификации</h1>

      <div style={{ padding: 16, background: 'var(--surface-2)', borderRadius: 12, maxWidth: 640 }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <label style={{ fontSize: 14 }}>
            Режим
            <select value={s.mode} onChange={e => setS({ ...s, mode: e.target.value })} style={inp()}>
              <option value="lan_pin">LAN-PIN (4 цифры)</option>
              <option value="strict">Строгий (пароль ≥8)</option>
            </select>
          </label>
          <label style={{ fontSize: 14 }}>
            Длина PIN
            <input type="number" value={s.pinLength} onChange={e => setS({ ...s, pinLength: parseInt(e.target.value) || 4 })} style={inp()} />
          </label>
          <label style={{ fontSize: 14 }}>
            Мин. длина пароля
            <input type="number" value={s.passwordMin} onChange={e => setS({ ...s, passwordMin: parseInt(e.target.value) || 8 })} style={inp()} />
          </label>
          <label style={{ fontSize: 14 }}>
            Макс. неудач
            <input type="number" value={s.maxFailed} onChange={e => setS({ ...s, maxFailed: parseInt(e.target.value) || 5 })} style={inp()} />
          </label>
          <label style={{ fontSize: 14 }}>
            Блокировка (мин)
            <input type="number" value={s.lockMinutes} onChange={e => setS({ ...s, lockMinutes: parseInt(e.target.value) || 5 })} style={inp()} />
          </label>
          <label style={{ fontSize: 14 }}>
            Аккаунтов на устройство
            <input type="number" value={s.maxAccountsPerDevice} onChange={e => setS({ ...s, maxAccountsPerDevice: parseInt(e.target.value) || 3 })} style={inp()} />
          </label>
        </div>

        <button
          onClick={() => setConfirm({ kind: 'save' })}
          style={{ marginTop: 16, padding: '12px 20px', background: 'var(--warn)', color: 'var(--on-accent)', border: 'none', borderRadius: 8, fontWeight: 600 }}
        >
          Сохранить (с подтверждением)
        </button>
      </div>

      <h2 style={{ fontSize: 20, marginTop: 32, marginBottom: 12 }}>Бэкапы базы</h2>
      <div style={{ padding: 16, background: 'var(--surface-2)', borderRadius: 12, maxWidth: 640 }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 12, flexWrap: 'wrap' }}>
          <button onClick={createBackup} disabled={backupBusy} style={{ padding: '12px 20px', background: 'var(--warn)', color: 'var(--on-accent)', border: 'none', borderRadius: 8, fontWeight: 600 }}>
            {backupBusy ? 'Создаю…' : 'Создать бэкап'}
          </button>
          <button onClick={loadBackups} style={{ padding: '12px 20px', background: 'transparent', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 8 }}>
            Обновить список
          </button>
          <button onClick={() => setShowRestore(true)} style={{
            padding: '12px 20px', fontWeight: 700, color: 'var(--accent-text)',
            background: 'linear-gradient(90deg,var(--accent),var(--violet))',
            border: 'none', borderRadius: 8, cursor: 'pointer',
          }}>
            ♻ Восстановить из файла
          </button>
        </div>
        <div style={{ fontSize: 12, opacity: 0.6, marginBottom: 8 }}>
          Файлы сохраняются в папку <code>backups/</code> в корне проекта. Для восстановления выберите любой <code>.db</code> файл — текущая БД перед заменой будет сохранена как safety-копия.
        </div>
        {backups.length === 0 && <div style={{ opacity: 0.6, fontSize: 14 }}>Бэкапов пока нет</div>}
        {backups.map(b => (
          <div key={b.name} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--border)', fontSize: 14 }}>
            <span style={{ fontFamily: 'monospace' }}>{b.name}</span>
            <span style={{ opacity: 0.6 }}>{(b.size / 1024).toFixed(1)} KB · {new Date(b.createdAt).toLocaleString('ru-RU')}</span>
          </div>
        ))}
      </div>

      <h2 style={{ fontSize: 20, marginTop: 32, marginBottom: 12 }}>Опасные операции</h2>
      <div style={{ padding: 16, background: 'var(--surface-2)', borderRadius: 12, maxWidth: 640, border: '1px solid #7f1d1d' }}>
        <div style={{ fontSize: 14, marginBottom: 12 }}>Завершить все пользовательские сессии и закрыть активные комнаты.</div>
        <input
          value={endReason}
          onChange={e => setEndReason(e.target.value)}
          placeholder="Причина (обязательно)"
          style={{ ...inp(), marginBottom: 8 }}
        />
        <button
          onClick={() => { if (endReason.trim().length >= 3) setConfirm({ kind: 'end-all' }); }}
          disabled={endReason.trim().length < 3}
          style={{ padding: '12px 20px', background: 'var(--danger)', color: 'var(--on-accent)', border: 'none', borderRadius: 8, fontWeight: 600, opacity: endReason.trim().length < 3 ? 0.5 : 1 }}
        >
          Завершить все сессии
        </button>
      </div>

      <h2 style={{ fontSize: 20, marginTop: 32, marginBottom: 12, color: 'var(--danger)' }}>Полный сброс данных</h2>
      <div style={{ padding: 16, background: 'var(--surface-2)', borderRadius: 12, maxWidth: 640, border: '1px solid #7f1d1d' }}>
        <div style={{ fontSize: 14, marginBottom: 12 }}>
          Удалить все данные платформы и вернуть заводское состояние. Требует PIN, фразу, одноразовый код и 5 секунд ожидания.
        </div>
        <button
          onClick={() => setShowWipe(true)}
          style={{
            padding: '12px 20px',
            background: 'linear-gradient(90deg,#dc2626,#b91c1c)',
            color: '#fff', border: 'none', borderRadius: 8, fontWeight: 700, cursor: 'pointer',
          }}
        >
          СТЕРЕТЬ ВСЁ (заводской сброс)
        </button>
      </div>

      {confirm?.kind === 'save' && (
        <ConfirmModal
          action="auth_settings_change"
          payload={{
            mode: s.mode, pinLength: s.pinLength, passwordMin: s.passwordMin,
            maxFailed: s.maxFailed, lockMinutes: s.lockMinutes, maxAccountsPerDevice: s.maxAccountsPerDevice,
          }}
          title="Изменить настройки аутентификации"
          onCancel={() => setConfirm(null)}
          onConfirm={async (code) => {
            await api('/api/admin/settings/auth', {
              method: 'PATCH',
              body: JSON.stringify({
                mode: s.mode, pinLength: s.pinLength, passwordMin: s.passwordMin,
                maxFailed: s.maxFailed, lockMinutes: s.lockMinutes, maxAccountsPerDevice: s.maxAccountsPerDevice,
                confirmationCode: code,
              }),
            });
            setConfirm(null);
            await load();
          }}
        />
      )}

      {confirm?.kind === 'end-all' && (
        <ConfirmModal
          action="end_all_sessions"
          payload={{ reason: endReason }}
          title="Завершить все сессии"
          onCancel={() => setConfirm(null)}
          onConfirm={async (code) => {
            await api('/api/admin/session/end-all', {
              method: 'POST',
              body: JSON.stringify({ reason: endReason, confirmationCode: code }),
            });
            setConfirm(null);
            setEndReason('');
          }}
        />
      )}

      {showWipe && (
        <WipeModal
          onClose={() => setShowWipe(false)}
          onDone={async () => {
            setShowWipe(false);
            try { await api('/api/admin/logout', { method: 'POST' }); } catch {}
            window.location.reload();
          }}
        />
      )}

      {showRestore && (
        <RestoreModal
          onClose={() => setShowRestore(false)}
          onDone={() => {
            setShowRestore(false);
            window.location.reload();
          }}
        />
      )}
      <GlassSettings theme={theme} onAdminGlass={onAdminGlass} />
    </div>
  );
}