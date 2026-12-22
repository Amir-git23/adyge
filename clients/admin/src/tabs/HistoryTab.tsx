import { useEffect, useState, type CSSProperties } from 'react';
import { api } from '../api';
import { ConfirmModal } from '../components/ConfirmModal';
import { downloadFile, toCSV, toJSON } from '../utils/export';

type Sub = 'transactions' | 'openings' | 'sales' | 'audit';

export function HistoryTab() {
  const [sub, setSub] = useState<Sub>('transactions');
  return (
    <div>
      <h1 style={{ fontSize: 28, marginBottom: 16 }}>История</h1>
      <div style={{ display: 'flex', gap: 4, marginBottom: 20, background: '#1c2030', borderRadius: 12, padding: 4, maxWidth: 620 }}>
        <button onClick={() => setSub('transactions')} style={seg(sub === 'transactions')}>Транзакции</button>
        <button onClick={() => setSub('openings')} style={seg(sub === 'openings')}>Открытия кейсов</button>
        <button onClick={() => setSub('sales')} style={seg(sub === 'sales')}>Продажи</button>
        <button onClick={() => setSub('audit')} style={seg(sub === 'audit')}>Аудит</button>
      </div>
      {sub === 'transactions' && <TransactionsView />}
      {sub === 'openings' && <OpeningsView />}
      {sub === 'sales' && <SalesView />}
      {sub === 'audit' && <AuditView />}
    </div>
  );
}

function TransactionsView() {
  const [txs, setTxs] = useState<any[]>([]);
  const [reason, setReason] = useState('');
  const [userId, setUserId] = useState('');

  async function load() {
    const qs = new URLSearchParams();
    if (reason) qs.set('reason', reason);
    if (userId) qs.set('userId', userId);
    qs.set('limit', '200');
    const d = await api(`/api/admin/history/transactions?${qs}`);
    setTxs(d.transactions || []);
  }
  useEffect(() => { load(); }, []);

  function exportData(kind: 'csv' | 'json') {
    const cols = [
      { key: 'id', label: 'id' },
      { key: 'createdAt', label: 'createdAt' },
      { key: 'userId', label: 'userId' },
      { key: 'userNick', label: 'userNick' },
      { key: 'amount', label: 'amount' },
      { key: 'balanceAfter', label: 'balanceAfter' },
      { key: 'reason', label: 'reason' },
      { key: 'adminNick', label: 'adminNick' },
      { key: 'note', label: 'note' },
    ];
    if (kind === 'csv') downloadFile('transactions.csv', toCSV(txs, cols), 'text/csv;charset=utf-8');
    else downloadFile('transactions.json', toJSON(txs), 'application/json');
  }

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
        <input value={reason} onChange={e => setReason(e.target.value)} placeholder="reason" style={{ ...inp(), flex: 1 }} />
        <input value={userId} onChange={e => setUserId(e.target.value.replace(/\D/g, ''))} placeholder="userId" style={inp(100)} />
        <button onClick={load} style={btn}>Обновить</button>
        <button onClick={() => exportData('csv')} style={{ ...btn, background: '#4ade80' }}>CSV</button>
        <button onClick={() => exportData('json')} style={{ ...btn, background: '#4ade80' }}>JSON</button>
      </div>
      <table>
        <thead><tr><th>ID</th><th>Время</th><th>Игрок</th><th>Сумма</th><th>Баланс</th><th>Reason</th><th>Админ</th><th>Note</th></tr></thead>
        <tbody>
          {txs.map(t => (
            <tr key={t.id}>
              <td>{t.id}</td>
              <td>{new Date(t.createdAt).toLocaleString()}</td>
              <td>{t.userNick} <span style={{ opacity: 0.5 }}>#{t.userId}</span></td>
              <td style={{ fontWeight: 600, color: t.amount > 0 ? '#4ade80' : '#f87171' }}>{t.amount > 0 ? '+' : ''}{t.amount}</td>
              <td>{t.balanceAfter}</td>
              <td>{t.reason}</td>
              <td>{t.adminNick || '—'}</td>
              <td style={{ opacity: 0.6, fontSize: 12 }}>{t.note || ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function OpeningsView() {
  const [list, setList] = useState<any[]>([]);
  const [revokeTarget, setRevokeTarget] = useState<{ id: number; reason: string } | null>(null);
  const [reason, setReason] = useState('');

  async function load() {
    const d = await api('/api/admin/history/case-openings?limit=200');
    setList(d.openings || []);
  }
  useEffect(() => { load(); }, []);

  function exportData(kind: 'csv' | 'json') {
    const cols = [
      { key: 'id', label: 'id' }, { key: 'createdAt', label: 'createdAt' },
      { key: 'userNick', label: 'userNick' }, { key: 'caseName', label: 'caseName' },
      { key: 'itemName', label: 'itemName' }, { key: 'rarityName', label: 'rarityName' },
      { key: 'pityTriggered', label: 'pityTriggered' }, { key: 'revokedAt', label: 'revokedAt' },
    ];
    if (kind === 'csv') downloadFile('case-openings.csv', toCSV(list, cols), 'text/csv;charset=utf-8');
    else downloadFile('case-openings.json', toJSON(list), 'application/json');
  }

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        <button onClick={load} style={btn}>Обновить</button>
        <button onClick={() => exportData('csv')} style={{ ...btn, background: '#4ade80' }}>CSV</button>
        <button onClick={() => exportData('json')} style={{ ...btn, background: '#4ade80' }}>JSON</button>
      </div>
      <table>
        <thead><tr><th>ID</th><th>Время</th><th>Игрок</th><th>Кейс</th><th>Предмет</th><th>Редкость</th><th>Pity</th><th>Статус</th><th></th></tr></thead>
        <tbody>
          {list.map(o => (
            <tr key={o.id}>
              <td>{o.id}</td>
              <td>{new Date(o.createdAt).toLocaleString()}</td>
              <td>{o.userNick} <span style={{ opacity: 0.5 }}>#{o.userId}</span></td>
              <td>{o.caseName}</td>
              <td>{o.itemName}</td>
              <td><span style={{ color: o.rarityColor }}>{o.rarityName}</span></td>
              <td>{o.pityTriggered ? '★' : ''}</td>
              <td>{o.revokedAt ? '❌ отозвано' : '✅'}</td>
              <td>
                {!o.revokedAt && (
                  <button
                    onClick={() => { setReason(''); setRevokeTarget({ id: o.id, reason: '' }); }}
                    style={{ ...sBtn, background: '#f87171' }}
                  >Отозвать</button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {revokeTarget && (
        <div style={{ marginTop: 12, padding: 12, background: '#1c2030', borderRadius: 8 }}>
          <div style={{ fontSize: 13, marginBottom: 8 }}>Причина отзыва открытия #{revokeTarget.id}</div>
          <input value={reason} onChange={e => setReason(e.target.value)} placeholder="Причина" style={{ ...inp(), width: '100%' }} />
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button onClick={() => setRevokeTarget(null)} style={sBtn}>Отмена</button>
            <button
              disabled={!reason.trim()}
              onClick={() => setRevokeTarget({ id: revokeTarget.id, reason: reason.trim() })}
              style={{ ...sBtn, background: '#facc15', opacity: reason.trim() ? 1 : 0.5 }}
            >Подтвердить причину</button>
          </div>
        </div>
      )}

      {revokeTarget && revokeTarget.reason && (
        <ConfirmModal
          action="revoke_case_opening"
          payload={{ openingId: revokeTarget.id, reason: revokeTarget.reason }}
          title={`Отозвать открытие #${revokeTarget.id}`}
          onCancel={() => setRevokeTarget(null)}
          onConfirm={async (code) => {
            await api(`/api/admin/reverts/case-openings/${revokeTarget.id}`, {
              method: 'POST',
              body: JSON.stringify({ reason: revokeTarget.reason, confirmationCode: code }),
            });
            setRevokeTarget(null);
            await load();
          }}
        />
      )}
    </div>
  );
}

function SalesView() {
  const [list, setList] = useState<any[]>([]);
  async function load() {
    const d = await api('/api/admin/history/sales?limit=200');
    setList(d.sales || []);
  }
  useEffect(() => { load(); }, []);

  function exportData(kind: 'csv' | 'json') {
    const cols = [
      { key: 'id', label: 'id' }, { key: 'createdAt', label: 'createdAt' },
      { key: 'userNick', label: 'userNick' }, { key: 'itemName', label: 'itemName' },
      { key: 'quantity', label: 'quantity' }, { key: 'unitPrice', label: 'unitPrice' },
      { key: 'total', label: 'total' }, { key: 'revokedAt', label: 'revokedAt' },
    ];
    if (kind === 'csv') downloadFile('sales.csv', toCSV(list, cols), 'text/csv;charset=utf-8');
    else downloadFile('sales.json', toJSON(list), 'application/json');
  }

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        <button onClick={load} style={btn}>Обновить</button>
        <button onClick={() => exportData('csv')} style={{ ...btn, background: '#4ade80' }}>CSV</button>
        <button onClick={() => exportData('json')} style={{ ...btn, background: '#4ade80' }}>JSON</button>
      </div>
      <table>
        <thead><tr><th>ID</th><th>Время</th><th>Игрок</th><th>Предмет</th><th>Кол-во</th><th>Цена</th><th>Итого</th><th>Статус</th></tr></thead>
        <tbody>
          {list.map(s => (
            <tr key={s.id}>
              <td>{s.id}</td>
              <td>{new Date(s.createdAt).toLocaleString()}</td>
              <td>{s.userNick} <span style={{ opacity: 0.5 }}>#{s.userId}</span></td>
              <td>{s.itemName}</td>
              <td>{s.quantity}</td>
              <td>{s.unitPrice}</td>
              <td style={{ color: '#facc15' }}>{s.total}</td>
              <td>{s.revokedAt ? '❌ отозвана' : '✅'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AuditView() {
  const [list, setList] = useState<any[]>([]);
  async function load() {
    const d = await api('/api/admin/history/audit?limit=200');
    setList(d.audit || []);
  }
  useEffect(() => { load(); }, []);

  function exportData(kind: 'csv' | 'json') {
    const cols = [
      { key: 'id', label: 'id' }, { key: 'created_at', label: 'created_at' },
      { key: 'admin_nick', label: 'admin_nick' }, { key: 'action', label: 'action' },
      { key: 'target_type', label: 'target_type' }, { key: 'target_id', label: 'target_id' },
      { key: 'reason', label: 'reason' },
    ];
    if (kind === 'csv') downloadFile('audit.csv', toCSV(list, cols), 'text/csv;charset=utf-8');
    else downloadFile('audit.json', toJSON(list), 'application/json');
  }

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        <button onClick={load} style={btn}>Обновить</button>
        <button onClick={() => exportData('csv')} style={{ ...btn, background: '#4ade80' }}>CSV</button>
        <button onClick={() => exportData('json')} style={{ ...btn, background: '#4ade80' }}>JSON</button>
      </div>
      <table>
        <thead><tr><th>ID</th><th>Время</th><th>Админ</th><th>Действие</th><th>Цель</th><th>Причина</th></tr></thead>
        <tbody>
          {list.map(a => (
            <tr key={a.id}>
              <td>{a.id}</td>
              <td>{new Date(a.created_at).toLocaleString()}</td>
              <td>{a.admin_nick}</td>
              <td>{a.action}</td>
              <td>{a.target_type}{a.target_id ? `#${a.target_id}` : ''}</td>
              <td style={{ opacity: 0.7 }}>{a.reason || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const seg = (active: boolean): CSSProperties => ({
  flex: 1, padding: 10, fontSize: 13, fontWeight: 600, border: 'none', borderRadius: 8,
  background: active ? '#facc15' : 'transparent', color: active ? '#0b0d12' : '#e8e6e1',
});
const inp = (w?: number): CSSProperties => ({
  padding: 10, fontSize: 13, background: '#0b0d12', color: '#e8e6e1',
  border: '1px solid #2a3042', borderRadius: 8, outline: 'none', width: w,
});
const btn: CSSProperties = { padding: '10px 16px', fontSize: 14, fontWeight: 600, background: '#facc15', color: '#0b0d12', border: 'none', borderRadius: 8 };
const sBtn: CSSProperties = { padding: '6px 10px', fontSize: 12, fontWeight: 600, background: '#facc15', color: '#0b0d12', border: 'none', borderRadius: 6 };