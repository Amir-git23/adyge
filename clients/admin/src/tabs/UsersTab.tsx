import { useEffect, useState, type CSSProperties } from 'react';
import { api } from '../api';
import { toast } from '../components/Toast';
import { ConfirmModal } from '../components/ConfirmModal';

export function UsersTab() {
  const [users, setUsers] = useState<any[]>([]);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);

  async function load() {
    setLoading(true);
    try {
      const data = await api(`/api/admin/users?q=${encodeURIComponent(q)}`);
      setUsers(data.users);
    } finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);

  if (selectedId !== null) {
    return <UserCard id={selectedId} onBack={() => { setSelectedId(null); load(); }} />;
  }

  return (
    <div>
      <h1 style={{ fontSize: 28, marginBottom: 16 }}>Пользователи</h1>
      <BulkPanel onDone={load} />
      <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Поиск по нику"
          style={{ flex: 1, ...inputStyle, marginTop: 0 }} />
        <button onClick={load} disabled={loading} style={btn}>Найти</button>
      </div>
      <table>
        <thead><tr><th>ID</th><th>Ник</th><th>Статус</th><th>Баланс</th><th></th></tr></thead>
        <tbody>
          {users.map(u => (
            <tr key={u.id}>
              <td>{u.id}</td>
              <td>{u.nickname}</td>
              <td>{u.status}</td>
              <td style={{ color: 'var(--warn)', fontWeight: 600 }}>{u.balance ?? 0}</td>
              <td><button onClick={() => setSelectedId(u.id)} style={smallBtn}>Открыть</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function BulkPanel({ onDone }: { onDone: () => void }) {
  const [filterMode, setFilterMode] = useState<'search' | 'status' | 'ids'>('search');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('active');
  const [ids, setIds] = useState('');
  const [operation, setOperation] = useState<'currency' | 'item' | 'block'>('currency');
  const [amount, setAmount] = useState('');
  const [itemId, setItemId] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [reason, setReason] = useState('');
  const [preview, setPreview] = useState<any>(null);
  const [confirm, setConfirm] = useState(false);
  const [items, setItems] = useState<any[]>([]);

  useEffect(() => {
    api('/api/admin/items?includeArchived=1').then(d => setItems(d.items)).catch(() => {});
  }, []);

  function buildFilter() {
    if (filterMode === 'ids') {
      const userIds = ids.split(',').map(s => parseInt(s.trim(), 10)).filter(n => Number.isFinite(n));
      return { userIds };
    }
    if (filterMode === 'status') return { status };
    return { nicknameLike: search.trim() };
  }

  function payload() {
    return {
      filter: buildFilter(),
      operation,
      amount: operation === 'currency' ? parseInt(amount, 10) : undefined,
      itemId: operation === 'item' ? parseInt(itemId, 10) : undefined,
      quantity: operation === 'item' ? parseInt(quantity, 10) || 1 : undefined,
      untilAt: operation === 'block' ? null : undefined,
      reason: reason.trim(),
    };
  }

  async function doPreview() {
    try {
      const r = await api('/api/admin/bulk/preview', { method: 'POST', body: JSON.stringify(payload()) });
      setPreview(r);
    } catch (e: any) { toast(e.message, 'error'); }
  }

  return (
    <div style={{ padding: 16, background: 'var(--surface-2)', borderRadius: 12, marginBottom: 20 }}>
      <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 12 }}>Массовая операция</div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
        <select value={filterMode} onChange={e => setFilterMode(e.target.value as any)} style={inp(230)}>
          <option value="search">Фильтр: ник содержит</option>
          <option value="status">Фильтр: статус</option>
          <option value="ids">Список ID через запятую</option>
        </select>
        {filterMode === 'search' && (
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="часть ника" style={{ ...inp(180), flex: '1 1 180px' }} />
        )}
        {filterMode === 'status' && (
          <select value={status} onChange={e => setStatus(e.target.value)} style={inp(160)}>
            <option value="active">active</option>
            <option value="blocked">blocked</option>
            <option value="archived">archived</option>
          </select>
        )}
        {filterMode === 'ids' && (
          <input value={ids} onChange={e => setIds(e.target.value)} placeholder="1,2,3" style={{ ...inp(200), flex: '1 1 200px' }} />
        )}
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
        <select value={operation} onChange={e => setOperation(e.target.value as any)} style={inp(190)}>
          <option value="currency">Валюта ±</option>
          <option value="item">Выдать предмет</option>
          <option value="block">Заблокировать</option>
        </select>
        {operation === 'currency' && (
          <input value={amount} onChange={e => setAmount(e.target.value.replace(/[^\-\d]/g, ''))} placeholder="±сумма" style={inp(130)} />
        )}
        {operation === 'item' && (
          <>
            <select value={itemId} onChange={e => setItemId(e.target.value)} style={inp(200)}>
              <option value="">— предмет —</option>
              {items.map((it: any) => <option key={it.id} value={it.id}>{it.name} (#{it.id})</option>)}
            </select>
            <input value={quantity} onChange={e => setQuantity(e.target.value.replace(/\D/g, ''))} placeholder="кол-во" style={inp(80)} />
          </>
        )}
        <input value={reason} onChange={e => setReason(e.target.value)} placeholder="Причина (обязательно)" style={{ ...inp(280), flex: '1 1 260px' }} />
      </div>

      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <button onClick={doPreview} style={{ ...smallBtn, padding: '10px 18px', borderRadius: 10 }}>Предпросмотр</button>
        <button
          onClick={() => setConfirm(true)}
          disabled={!preview || !reason.trim()}
          style={{ ...smallBtn, padding: '10px 18px', borderRadius: 10, background: 'var(--danger)', opacity: (!preview || !reason.trim()) ? 0.5 : 1 }}
        >
          Выполнить
        </button>
        {preview && (
          <span style={{ fontSize: 14, opacity: 0.7 }}>
            Под фильтр: <b>{preview.count}</b> польз.
            {preview.total > 0 && <> · Итого: <b style={{ color: 'var(--warn)' }}>{preview.total}</b> жьгъе</>}
          </span>
        )}
      </div>

      {preview && preview.users.length > 0 && (
        <div style={{ marginTop: 12, maxHeight: 180, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 8, padding: 8 }}>
          {preview.users.map((u: any) => (
            <div key={u.id} style={{ fontSize: 12, display: 'flex', justifyContent: 'space-between', padding: '4px 0' }}>
              <span>#{u.id} {u.nickname}</span>
              <span style={{ opacity: 0.6 }}>{u.status} · {u.balance ?? 0}</span>
            </div>
          ))}
        </div>
      )}

      {confirm && (
        <ConfirmModal
          action={'bulk_' + operation}
          payload={payload()}
          title="Массовая операция"
          onCancel={() => setConfirm(false)}
          onConfirm={async (code) => {
            const r = await api('/api/admin/bulk/execute', {
              method: 'POST',
              body: JSON.stringify({ ...payload(), confirmationCode: code }),
            });
            setConfirm(false);
            setPreview(null);
            toast(`Обработано: ${r.processed}${r.errors?.length ? `\nОшибки:\n${r.errors.join('\n')}` : ''}`);
            onDone();
          }}
        />
      )}
    </div>
  );
}

function UserCard({ id, onBack }: { id: number; onBack: () => void }) {
  const [data, setData] = useState<any>(null);
  const [txs, setTxs] = useState<any[]>([]);
  const [cases, setCases] = useState<any[]>([]);
  const [blocks, setBlocks] = useState<any[]>([]);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetReason, setResetReason] = useState('');
  const [caseId, setCaseId] = useState('');
  const [dailyLimit, setDailyLimit] = useState('');
  const [blockReason, setBlockReason] = useState('');
  const [blockDuration, setBlockDuration] = useState('permanent');
  const [deleteState, setDeleteState] = useState<{ step: 'input' | 'confirm'; reason: string } | null>(null);

  async function load() {
    const [d, t, c, bl] = await Promise.all([
      api(`/api/admin/users/${id}`),
      api(`/api/admin/users/${id}/transactions?limit=30`),
      api('/api/admin/cases'),
      api(`/api/admin/blocks/users/${id}/blocks`),
    ]);
    setData(d); setTxs(t.transactions || []); setCases(c.cases || []); setBlocks(bl.blocks || []);
    if (c.cases?.length && !caseId) setCaseId(String(c.cases[0].id));
  }
  useEffect(() => { load(); }, [id]);

  async function adjust() {
    const amt = parseInt(amount, 10);
    if (!amt || !reason.trim()) return;
    setBusy(true);
    try {
      await api(`/api/admin/users/${id}/currency`, {
        method: 'POST',
        body: JSON.stringify({ amount: amt, reason: reason.trim(), note: note.trim() || undefined }),
      });
      setAmount(''); setReason(''); setNote('');
      await load();
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  }

  async function saveCaseLimit() {
    if (!caseId) return;
    try {
      await api(`/api/admin/users/${id}/case-limits`, {
        method: 'POST',
        body: JSON.stringify({ caseId: parseInt(caseId, 10), dailyLimit: dailyLimit === '' ? null : parseInt(dailyLimit, 10) }),
      });
      toast('Лимит сохранён');
    } catch (e: any) { toast(e.message, 'error'); }
  }

  if (!data) return <div>Загрузка…</div>;
  const u = data.user;

  return (
    <div>
      <button onClick={onBack} style={{ ...btn, marginBottom: 16, padding: '8px 14px' }}>← Назад</button>
      <h1 style={{ fontSize: 28, marginBottom: 4 }}>{u.nickname}</h1>
      <div style={{ fontSize: 14, opacity: 0.6, marginBottom: 20 }}>
        ID {u.id} · {u.roles.join(', ')} · {u.status}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16, marginBottom: 24 }}>
        <Stat label="Баланс" value={`${u.balance} жьгъе`} />
        <Stat label="Регистрация" value={new Date(u.createdAt).toLocaleDateString('ru-RU')} />
        <Stat label="Последний вход" value={u.lastSeenAt ? new Date(u.lastSeenAt).toLocaleString('ru-RU') : '—'} />
      </div>

      <Section title="Начислить / списать">
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input value={amount} onChange={e => setAmount(e.target.value.replace(/[^\-\d]/g, ''))}
            placeholder="±сумма" style={{ ...inputStyle, marginTop: 0, width: 120 }} />
          <input value={reason} onChange={e => setReason(e.target.value)}
            placeholder="Причина (обязательно)" style={{ ...inputStyle, marginTop: 0, flex: 1, minWidth: 200 }} />
          <input value={note} onChange={e => setNote(e.target.value)}
            placeholder="Комментарий" style={{ ...inputStyle, marginTop: 0, flex: 1, minWidth: 200 }} />
          <button onClick={adjust} disabled={busy} style={btn}>{busy ? '…' : 'Применить'}</button>
        </div>
      </Section>

      <Section title="Override дневного лимита кейса">
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <select value={caseId} onChange={e => setCaseId(e.target.value)} style={{ ...inputStyle, marginTop: 0, width: 200 }}>
            {cases.map((c: any) => <option key={c.id} value={c.id}>{c.name} (#{c.id})</option>)}
          </select>
          <input value={dailyLimit} onChange={e => setDailyLimit(e.target.value.replace(/\D/g, ''))}
            placeholder="лимит (пусто = сброс)" style={{ ...inputStyle, marginTop: 0, width: 200 }} />
          <button onClick={saveCaseLimit} style={btn}>Сохранить</button>
        </div>
      </Section>

      <Section title="Статистика">
        {data.stats.length === 0 && <div style={{ opacity: 0.6 }}>Нет матчей</div>}
        {data.stats.map((s: any) => (
          <div key={s.gameModuleId} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
            <span>{s.gameModuleId}</span>
            <span style={{ opacity: 0.7 }}>
              {s.matchesPlayed} матчей · {s.wins} побед · winrate {Math.round(s.winrate * 100)}% ·{' '}
              <b style={{ color: 'var(--warn)' }}>{s.rating}</b>
            </span>
          </div>
        ))}
      </Section>

      <Section title="Блокировка">
        {u.status === 'blocked' ? (
          <div>
            <div style={{ marginBottom: 12, padding: 12, background: '#7f1d1d', borderRadius: 8, fontSize: 14 }}>
              Аккаунт <b>заблокирован</b>
            </div>
            <button
              onClick={async () => {
                try {
                  await api(`/api/admin/blocks/users/${id}/unblock`, { method: 'POST' });
                  await load();
                } catch (e: any) { toast(e.message, 'error'); }
              }}
              style={{ ...smallBtn, background: 'var(--ok)' }}
            >
              Разблокировать
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input value={blockReason} onChange={e => setBlockReason(e.target.value)}
              placeholder="Причина блокировки" style={{ ...inputStyle, marginTop: 0, flex: 1, minWidth: 200 }} />
            <select value={blockDuration} onChange={e => setBlockDuration(e.target.value)} style={{ ...inputStyle, marginTop: 0, width: 180 }}>
              <option value="permanent">Бессрочно</option>
              <option value="1">1 час</option>
              <option value="24">24 часа</option>
              <option value="168">7 дней</option>
              <option value="720">30 дней</option>
            </select>
            <button
              onClick={async () => {
                if (!blockReason.trim()) return;
                const untilAt = blockDuration === 'permanent'
                  ? null
                  : Date.now() + parseInt(blockDuration, 10) * 3600 * 1000;
                try {
                  await api(`/api/admin/blocks/users/${id}/block`, {
                    method: 'POST',
                    body: JSON.stringify({ reason: blockReason.trim(), untilAt }),
                  });
                  setBlockReason('');
                  await load();
                } catch (e: any) { toast(e.message, 'error'); }
              }}
              disabled={!blockReason.trim()}
              style={{ ...smallBtn, background: 'var(--danger)', opacity: blockReason.trim() ? 1 : 0.5 }}
            >
              Заблокировать
            </button>
          </div>
        )}
      </Section>

      <Section title="История блокировок">
        {blocks.length === 0 && <div style={{ opacity: 0.6 }}>Не блокировался</div>}
        {blocks.map(b => (
          <div key={b.id} style={{ padding: '8px 0', borderBottom: '1px solid var(--border)', fontSize: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>{new Date(b.createdAt).toLocaleString('ru-RU')} · {b.createdByNick}</span>
              <span style={{ color: b.isActive ? 'var(--danger)' : 'var(--ok)' }}>
                {b.isActive ? 'активна' : 'снята'}
              </span>
            </div>
            <div style={{ opacity: 0.7 }}>
              {b.reason}{b.untilAt ? ` · до ${new Date(b.untilAt).toLocaleString('ru-RU')}` : ' · бессрочно'}
            </div>
          </div>
        ))}
      </Section>

      <Section title="Действия">
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input value={resetReason} onChange={e => setResetReason(e.target.value)}
            placeholder="Причина сброса ПИНа" style={{ ...inputStyle, marginTop: 0, flex: 1, minWidth: 200 }} />
          <button
            onClick={() => setConfirmReset(true)}
            disabled={!resetReason.trim()}
            style={{ ...smallBtn, background: 'var(--danger)', opacity: resetReason.trim() ? 1 : 0.5 }}
          >
            Сбросить ПИН
          </button>
        </div>
      </Section>

      <Section title="Архивация / удаление">
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          {u.status !== 'archived' && (
            <button
              onClick={async () => {
                if (!confirm('Архивировать аккаунт? Данные сохранятся, вход будет запрещён. Обратимо.')) return;
                try {
                  await api(`/api/admin/accounts/users/${id}/archive`, { method: 'POST' });
                  await load();
                } catch (e: any) { toast(e.message, 'error'); }
              }}
              style={{ ...smallBtn, background: 'var(--warn)' }}
            >
              Архивировать
            </button>
          )}
          {u.status === 'archived' && (
            <>
              <button
                onClick={async () => {
                  await api(`/api/admin/accounts/users/${id}/unarchive`, { method: 'POST' });
                  await load();
                }}
                style={{ ...smallBtn, background: 'var(--ok)' }}
              >
                Разархивировать
              </button>
              <button
                onClick={() => setDeleteState({ step: 'input', reason: '' })}
                style={{ ...smallBtn, background: '#7f1d1d', color: '#fff' }}
              >
                Удалить (необратимо)
              </button>
            </>
          )}
        </div>
        <div style={{ fontSize: 12, opacity: 0.6, marginTop: 8 }}>
          Удалить можно только пустой аккаунт (без матчей, транзакций, инвентаря). Требуется подтверждающий код.
        </div>

        {deleteState?.step === 'input' && (
          <div style={{ marginTop: 12, padding: 12, background: 'var(--bg-deep)', borderRadius: 8 }}>
            <div style={{ fontSize: 14, marginBottom: 8 }}>Причина удаления:</div>
            <input
              value={deleteState.reason}
              onChange={e => setDeleteState({ step: 'input', reason: e.target.value })}
              placeholder="Причина (обязательно)"
              style={{ ...inputStyle, marginTop: 0 }}
            />
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              <button onClick={() => setDeleteState(null)} style={smallBtn}>Отмена</button>
              <button
                disabled={!deleteState.reason.trim()}
                onClick={() => setDeleteState({ step: 'confirm', reason: deleteState.reason.trim() })}
                style={{ ...smallBtn, background: 'var(--danger)', opacity: deleteState.reason.trim() ? 1 : 0.5 }}
              >
                Далее → код
              </button>
            </div>
          </div>
        )}
          {/* Удалить с историей — принудительно */}
  {u.status === 'archived' && (
    <button
      onClick={() => setDeleteState({ step: 'input', reason: '', force: true } as any)}
      style={{ ...smallBtn, background: '#7f1d1d', color: '#fff', marginLeft: 8 }}
    >
      Удалить с историей (force)
    </button>
  )}
      </Section>

      <Section title="Транзакции (последние 30)">
        {txs.length === 0 && <div style={{ opacity: 0.6 }}>Нет транзакций</div>}
        {txs.map(t => (
          <div key={t.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--border)', fontSize: 14 }}>
            <div>
              <div>{t.reason}{t.note ? ` · ${t.note}` : ''}</div>
              <div style={{ fontSize: 12, opacity: 0.6 }}>{new Date(t.createdAt).toLocaleString('ru-RU')}</div>
            </div>
            <div style={{ fontWeight: 600, color: t.amount > 0 ? 'var(--ok)' : 'var(--danger)' }}>
              {t.amount > 0 ? '+' : ''}{t.amount}
            </div>
          </div>
        ))}
      </Section>

      {confirmReset && (
        <ConfirmModal
          action="reset_pin"
          payload={{ userId: id, reason: resetReason.trim() }}
          title="Сбросить ПИН пользователю"
          onCancel={() => setConfirmReset(false)}
          onConfirm={async (code) => {
            const r = await api(`/api/admin/users/${id}/pin/reset`, {
              method: 'POST',
              body: JSON.stringify({ reason: resetReason.trim(), confirmationCode: code }),
            });
            setConfirmReset(false);
            setResetReason('');
            toast(`Временный PIN: ${r.tempPin}`);
            load();
          }}
        />
      )}
      {deleteState?.step === 'confirm' && (
  <ConfirmModal
    action="delete_user"
    payload={{ userId: id, reason: deleteState.reason, force: (deleteState as any).force || false }}
    title={(deleteState as any).force ? 'Удалить пользователя СО ВСЕЙ ИСТОРИЕЙ' : 'Удалить пользователя (необратимо)'}
    onCancel={() => setDeleteState(null)}
    onConfirm={async (code) => {
      await api(`/api/admin/accounts/users/${id}/delete`, {
        method: 'POST',
        body: JSON.stringify({
          reason: deleteState.reason,
          confirmationCode: code,
          force: !!(deleteState as any).force,
        }),
      });
      setDeleteState(null);
      onBack();
    }}
  />
)}
    </div>
  );
}

function Section({ title, children }: any) {
  return (
    <div style={{ marginBottom: 24 }}>
      <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 12 }}>{title}</div>
      <div style={{ padding: 16, background: 'var(--surface-2)', borderRadius: 12 }}>{children}</div>
    </div>
  );
}
function Stat({ label, value }: any) {
  return (
    <div style={{ padding: 20, background: 'var(--surface-2)', borderRadius: 12 }}>
      <div style={{ fontSize: 12, opacity: 0.6 }}>{label}</div>
      <div style={{ fontSize: 24, fontWeight: 700, color: 'var(--warn)', marginTop: 6 }}>{value}</div>
    </div>
  );
}

const inputStyle: CSSProperties = {
  width: '100%', padding: 12, fontSize: 14, marginTop: 6,
  background: 'var(--bg-deep)', color: 'var(--text)',
  border: '1px solid var(--border)', borderRadius: 8, outline: 'none',
};
const inp = (w: number): CSSProperties => ({
  padding: 10, fontSize: 14, background: 'var(--bg-deep)', color: 'var(--text)',
  border: '1px solid var(--border)', borderRadius: 8, outline: 'none', width: w,
});
const btn: CSSProperties = {
  padding: '12px 20px', fontSize: 14, fontWeight: 600,
  background: 'var(--warn)', color: 'var(--on-accent)', border: 'none', borderRadius: 8,
};
const smallBtn: CSSProperties = {
  padding: '8px 12px', fontSize: 12, fontWeight: 600,
  background: 'var(--warn)', color: 'var(--on-accent)', border: 'none', borderRadius: 6,
};