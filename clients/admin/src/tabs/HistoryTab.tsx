import { Fragment, useEffect, useState, type CSSProperties } from 'react';
import { api } from '../api';
import { toast } from '../components/Toast';
import { ConfirmModal } from '../components/ConfirmModal';
import { downloadFile, toCSV, toJSON } from '../utils/export';
import { dataColor } from '../components/tint';

type Sub = 'transactions' | 'openings' | 'sales' | 'audit' | 'chronicle';

export function HistoryTab() {
  const [sub, setSub] = useState<Sub>('transactions');
  return (
    <div>
      <h1 style={{ fontSize: 28, marginBottom: 16 }}>История</h1>
      <div style={{ display: 'flex', gap: 4, marginBottom: 20, background: 'var(--surface-2)', borderRadius: 12, padding: 4, maxWidth: 760 }}>
        <button onClick={() => setSub('transactions')} style={seg(sub === 'transactions')}>Транзакции</button>
        <button onClick={() => setSub('openings')} style={seg(sub === 'openings')}>Открытия кейсов</button>
        <button onClick={() => setSub('sales')} style={seg(sub === 'sales')}>Продажи</button>
        <button onClick={() => setSub('audit')} style={seg(sub === 'audit')}>Аудит</button>
        <button onClick={() => setSub('chronicle')} style={seg(sub === 'chronicle')}>Хроника матчей</button>
      </div>
      {sub === 'transactions' && <TransactionsView />}
      {sub === 'openings' && <OpeningsView />}
      {sub === 'sales' && <SalesView />}
      {sub === 'audit' && <AuditView />}
      {sub === 'chronicle' && <ChronicleView />}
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
        <button onClick={() => exportData('csv')} style={{ ...btn, background: 'var(--ok)' }}>CSV</button>
        <button onClick={() => exportData('json')} style={{ ...btn, background: 'var(--ok)' }}>JSON</button>
      </div>
      <table>
        <thead><tr><th>ID</th><th>Время</th><th>Игрок</th><th>Сумма</th><th>Баланс</th><th>Reason</th><th>Админ</th><th>Note</th></tr></thead>
        <tbody>
          {txs.map(t => (
            <tr key={t.id}>
              <td>{t.id}</td>
              <td>{new Date(t.createdAt).toLocaleString('ru-RU')}</td>
              <td>{t.userNick} <span style={{ opacity: 0.6 }}>#{t.userId}</span></td>
              <td style={{ fontWeight: 600, color: t.amount > 0 ? 'var(--ok)' : 'var(--danger)' }}>{t.amount > 0 ? '+' : ''}{t.amount}</td>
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
        <button onClick={() => exportData('csv')} style={{ ...btn, background: 'var(--ok)' }}>CSV</button>
        <button onClick={() => exportData('json')} style={{ ...btn, background: 'var(--ok)' }}>JSON</button>
      </div>
      <table>
        <thead><tr><th>ID</th><th>Время</th><th>Игрок</th><th>Кейс</th><th>Предмет</th><th>Редкость</th><th>Pity</th><th>Статус</th><th></th></tr></thead>
        <tbody>
          {list.map(o => (
            <tr key={o.id}>
              <td>{o.id}</td>
              <td>{new Date(o.createdAt).toLocaleString('ru-RU')}</td>
              <td>{o.userNick} <span style={{ opacity: 0.6 }}>#{o.userId}</span></td>
              <td>{o.caseName}</td>
              <td>{o.itemName}</td>
              <td><span style={dataColor(o.rarityColor)}>{o.rarityName}</span></td>
              <td>{o.pityTriggered ? '★' : ''}</td>
              <td>{o.revokedAt ? '❌ отозвано' : '✅'}</td>
              <td>
                {!o.revokedAt && (
                  <button
                    onClick={() => { setReason(''); setRevokeTarget({ id: o.id, reason: '' }); }}
                    style={{ ...sBtn, background: 'var(--danger)' }}
                  >Отозвать</button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {revokeTarget && (
        <div style={{ marginTop: 12, padding: 12, background: 'var(--surface-2)', borderRadius: 8 }}>
          <div style={{ fontSize: 14, marginBottom: 8 }}>Причина отзыва открытия #{revokeTarget.id}</div>
          <input value={reason} onChange={e => setReason(e.target.value)} placeholder="Причина" style={{ ...inp(), width: '100%' }} />
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button onClick={() => setRevokeTarget(null)} style={sBtn}>Отмена</button>
            <button
              disabled={!reason.trim()}
              onClick={() => setRevokeTarget({ id: revokeTarget.id, reason: reason.trim() })}
              style={{ ...sBtn, background: 'var(--warn)', opacity: reason.trim() ? 1 : 0.5 }}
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
        <button onClick={() => exportData('csv')} style={{ ...btn, background: 'var(--ok)' }}>CSV</button>
        <button onClick={() => exportData('json')} style={{ ...btn, background: 'var(--ok)' }}>JSON</button>
      </div>
      <table>
        <thead><tr><th>ID</th><th>Время</th><th>Игрок</th><th>Предмет</th><th>Кол-во</th><th>Цена</th><th>Итого</th><th>Статус</th></tr></thead>
        <tbody>
          {list.map(s => (
            <tr key={s.id}>
              <td>{s.id}</td>
              <td>{new Date(s.createdAt).toLocaleString('ru-RU')}</td>
              <td>{s.userNick} <span style={{ opacity: 0.6 }}>#{s.userId}</span></td>
              <td>{s.itemName}</td>
              <td>{s.quantity}</td>
              <td>{s.unitPrice}</td>
              <td style={{ color: 'var(--warn)' }}>{s.total}</td>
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
        <button onClick={() => exportData('csv')} style={{ ...btn, background: 'var(--ok)' }}>CSV</button>
        <button onClick={() => exportData('json')} style={{ ...btn, background: 'var(--ok)' }}>JSON</button>
      </div>
      <table>
        <thead><tr><th>ID</th><th>Время</th><th>Админ</th><th>Действие</th><th>Цель</th><th>Причина</th></tr></thead>
        <tbody>
          {list.map(a => (
            <tr key={a.id}>
              <td>{a.id}</td>
              <td>{new Date(a.created_at).toLocaleString('ru-RU')}</td>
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
  flex: 1, padding: 10, fontSize: 14, fontWeight: 600, border: 'none', borderRadius: 8,
  background: active ? 'var(--warn)' : 'transparent', color: active ? 'var(--bg-deep)' : 'var(--text)', cursor: 'pointer',
});
const inp = (w?: number): CSSProperties => ({
  padding: 10, fontSize: 14, background: 'var(--bg-deep)', color: 'var(--text)',
  border: '1px solid var(--border)', borderRadius: 8, outline: 'none', width: w,
});
const btn: CSSProperties = { padding: '10px 16px', fontSize: 14, fontWeight: 600, background: 'var(--warn)', color: 'var(--on-accent)', border: 'none', borderRadius: 8, cursor: 'pointer' };
const sBtn: CSSProperties = { padding: '6px 10px', fontSize: 12, fontWeight: 600, background: 'var(--warn)', color: 'var(--on-accent)', border: 'none', borderRadius: 6 };

// ==================== ХРОНИКА МАТЧЕЙ ====================

const EVENT_TYPES: Array<{ value: string; label: string; color: string }> = [
  { value: 'match_started', label: 'матч начался', color: 'var(--ok)' },
  { value: 'match_finished', label: 'матч завершён', color: 'var(--accent)' },
  { value: 'achievement', label: 'достижение', color: 'var(--orange)' },
  { value: 'tournament_round', label: 'раунд турнира', color: 'var(--violet)' },
  { value: 'tournament_champion', label: 'чемпион турнира', color: 'var(--warn)' },
];

const PAGE_SIZE = 50;

function eventTypeMeta(type: string) {
  return EVENT_TYPES.find(t => t.value === type) || { value: type, label: type, color: 'var(--text-muted)' };
}

function ChronicleView() {
  const [events, setEvents] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [modules, setModules] = useState<any[]>([]);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [game, setGame] = useState('');
  const [type, setType] = useState('');
  const [playerId, setPlayerId] = useState('');
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    api('/api/admin/modules').then(d => setModules(d.modules || [])).catch(() => {});
  }, []);

  function buildQuery(offset: number): string {
    const qs = new URLSearchParams();
    if (from) qs.set('from', from);
    if (to) qs.set('to', to);
    if (game) qs.set('game', game);
    if (type) qs.set('type', type);
    if (playerId) qs.set('playerId', playerId);
    if (q.trim()) qs.set('q', q.trim());
    qs.set('limit', String(PAGE_SIZE));
    qs.set('offset', String(offset));
    return qs.toString();
  }

  async function load() {
    setLoading(true);
    try {
      const d = await api(`/api/admin/history/chronicle?${buildQuery(0)}`);
      setEvents(d.events || []);
      setTotal(d.total || 0);
      setExpanded(null);
    } catch (e: any) { toast(e.message, 'error'); }
    setLoading(false);
  }
  useEffect(() => { load(); /* eslint-disable-line react-hooks/exhaustive-deps */ }, []);

  async function showMore() {
    setLoading(true);
    try {
      const d = await api(`/api/admin/history/chronicle?${buildQuery(events.length)}`);
      setEvents(prev => [...prev, ...(d.events || [])]);
      setTotal(d.total || 0);
    } catch (e: any) { toast(e.message, 'error'); }
    setLoading(false);
  }

  function exportData(kind: 'csv' | 'json') {
    const cols = [
      { key: 'id', label: 'id' },
      { key: 'ts', label: 'time' },
      { key: 'type', label: 'type' },
      { key: 'title', label: 'title' },
      { key: 'gameModuleId', label: 'game' },
      { key: 'matchId', label: 'matchId' },
      { key: 'roomId', label: 'roomId' },
      { key: 'tournamentId', label: 'tournamentId' },
      { key: 'actorNick', label: 'actorNick' },
      { key: 'targetNick', label: 'targetNick' },
    ];
    if (kind === 'csv') downloadFile('chronicle.csv', toCSV(events, cols), 'text/csv;charset=utf-8');
    else downloadFile('chronicle.json', toJSON(events), 'application/json');
  }

  const hasMore = events.length < total;

  return (
    <div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8, marginBottom: 12 }}>
        <div>
          <div style={{ fontSize: 12, opacity: 0.55, marginBottom: 4 }}>Дата с</div>
          <input type="date" value={from} onChange={e => setFrom(e.target.value)} style={{ ...inp(), width: '100%' }} />
        </div>
        <div>
          <div style={{ fontSize: 12, opacity: 0.55, marginBottom: 4 }}>Дата по</div>
          <input type="date" value={to} onChange={e => setTo(e.target.value)} style={{ ...inp(), width: '100%' }} />
        </div>
        <div>
          <div style={{ fontSize: 12, opacity: 0.55, marginBottom: 4 }}>Игра</div>
          <select value={game} onChange={e => setGame(e.target.value)} style={{ ...inp(), width: '100%' }}>
            <option value="">все игры</option>
            {modules.map((m: any) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </div>
        <div>
          <div style={{ fontSize: 12, opacity: 0.55, marginBottom: 4 }}>Тип события</div>
          <select value={type} onChange={e => setType(e.target.value)} style={{ ...inp(), width: '100%' }}>
            <option value="">все типы</option>
            {EVENT_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </div>
        <div>
          <div style={{ fontSize: 12, opacity: 0.55, marginBottom: 4 }}>ID игрока</div>
          <input value={playerId} onChange={e => setPlayerId(e.target.value.replace(/\D/g, ''))} placeholder="userId" style={{ ...inp(), width: '100%' }} />
        </div>
        <div>
          <div style={{ fontSize: 12, opacity: 0.55, marginBottom: 4 }}>Поиск</div>
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="ник, название…" style={{ ...inp(), width: '100%' }} />
        </div>
      </div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap', alignItems: 'center' }}>
        <button onClick={load} style={btn}>Применить</button>
        <button onClick={() => exportData('csv')} style={{ ...btn, background: 'var(--ok)' }}>CSV</button>
        <button onClick={() => exportData('json')} style={{ ...btn, background: 'var(--ok)' }}>JSON</button>
        <div style={{ fontSize: 12, opacity: 0.6 }}>Показано {events.length} из {total}</div>
        {loading && <div style={{ fontSize: 12, color: 'var(--accent)' }}>Загрузка…</div>}
      </div>

      <table>
        <thead>
          <tr><th>Время</th><th>Тип</th><th>Событие</th><th>Игра</th><th>Матч/Комната</th><th>Инициатор</th><th></th></tr>
        </thead>
        <tbody>
          {events.map(ev => {
            const meta = eventTypeMeta(ev.type);
            const isOpen = expanded === ev.id;
            return (
              <Fragment key={ev.id}>
                <tr
                  onClick={() => setExpanded(isOpen ? null : ev.id)}
                  style={{ cursor: 'pointer', background: isOpen ? 'rgba(34,211,238,0.06)' : undefined }}
                >
                  <td style={{ whiteSpace: 'nowrap' }}>{new Date(ev.ts).toLocaleString('ru-RU')}</td>
                  <td>
                    <span style={{
                      padding: '2px 8px', fontSize: 12, fontWeight: 700,
                      background: `${meta.color}22`, color: meta.color,
                      borderRadius: 6, border: `1px solid ${meta.color}55`, whiteSpace: 'nowrap',
                    }}>{meta.label}</span>
                  </td>
                  <td style={{ maxWidth: 420 }}>{ev.title}</td>
                  <td style={{ opacity: 0.7, fontSize: 12 }}>{ev.gameModuleId || '—'}</td>
                  <td style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                    {ev.matchId ? `матч #${ev.matchId}` : ''}
                    {ev.matchId && ev.roomId ? ' · ' : ''}
                    {ev.roomId ? `комната #${ev.roomId}` : ''}
                    {!ev.matchId && !ev.roomId && ev.tournamentId ? `турнир #${ev.tournamentId}` : ''}
                    {!ev.matchId && !ev.roomId && !ev.tournamentId && '—'}
                  </td>
                  <td>{ev.actorNick || ev.targetNick || '—'}</td>
                  <td style={{ opacity: 0.6 }}>{isOpen ? '▲' : '▼'}</td>
                </tr>
                {isOpen && (
                  <tr>
                    <td colSpan={7} style={{ background: 'var(--bg-deep)' }}>
                      <div style={{ padding: '6px 4px' }}>
                        <div style={{ fontSize: 12, opacity: 0.55, marginBottom: 6 }}>Полезная нагрузка события</div>
                        {renderPayload(ev)}
                        <pre style={{
                          margin: '8px 0 0', fontSize: 12, lineHeight: 1.5, color: 'var(--text-muted)',
                          background: 'var(--bg-deep)', border: '1px solid var(--border)', borderRadius: 8,
                          padding: 10, overflowX: 'auto', maxHeight: 280, overflowY: 'auto',
                        }}>{JSON.stringify(ev.payload ?? {}, null, 2)}</pre>
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
          {events.length === 0 && !loading && (
            <tr><td colSpan={7} style={{ textAlign: 'center', opacity: 0.6, padding: 20 }}>Событий нет</td></tr>
          )}
        </tbody>
      </table>

      {hasMore && (
        <div style={{ textAlign: 'center', marginTop: 14 }}>
          <button onClick={showMore} disabled={loading} style={btn}>
            Показать ещё ({total - events.length})
          </button>
        </div>
      )}
    </div>
  );
}

function renderPayload(ev: any) {
  const p = ev.payload || {};
  const chips: Array<{ label: string; value: string; color?: string }> = [];
  if (p.durationMin != null) chips.push({ label: 'длительность', value: `${p.durationMin} мин`, color: 'var(--accent)' });
  if (p.playerCount != null) chips.push({ label: 'игроков', value: String(p.playerCount) });
  if (p.roundNumber != null) chips.push({ label: 'раунд', value: String(p.roundNumber), color: 'var(--violet)' });
  if (p.tables != null) chips.push({ label: 'столов', value: String(p.tables) });
  if (p.cause) chips.push({ label: 'причина', value: String(p.cause) });
  if (p.role) chips.push({ label: 'роль', value: String(p.role), color: 'var(--orange)' });
  if (p.day != null) chips.push({ label: 'день', value: String(p.day) });

  const list = (arr: any[], color: string, fmt: (x: any) => string) => (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
      {arr.map((x, i) => (
        <span key={i} style={{
          padding: '2px 8px', fontSize: 12, background: `${color}18`, color,
          border: `1px solid ${color}44`, borderRadius: 6,
        }}>{fmt(x)}</span>
      ))}
    </div>
  );

  return (
    <div style={{ fontSize: 12 }}>
      {chips.length > 0 && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 6 }}>
          {chips.map((c, i) => (
            <span key={i} style={{
              padding: '2px 8px', fontSize: 12, background: 'rgba(148,163,184,0.12)',
              color: c.color || 'var(--text-muted)', border: '1px solid rgba(148,163,184,0.25)', borderRadius: 6,
            }}>{c.label}: <b>{c.value}</b></span>
          ))}
        </div>
      )}
      {Array.isArray(p.winners) && p.winners.length > 0 && (
        <div style={{ marginBottom: 6 }}>
          <div style={{ opacity: 0.55, marginBottom: 2 }}>Победители</div>
          {list(p.winners, 'var(--ok)', (x: any) => `${x.nickname} — ${x.score}`)}
        </div>
      )}
      {Array.isArray(p.eliminations) && p.eliminations.length > 0 && (
        <div style={{ marginBottom: 6 }}>
          <div style={{ opacity: 0.55, marginBottom: 2 }}>Выбывания</div>
          {list(p.eliminations, 'var(--danger)', (x: any) => `${x.nickname} · день ${x.day}${x.cause ? ` · ${x.cause}` : ''}${x.role ? ` · ${x.role}` : ''}`)}
        </div>
      )}
      {Array.isArray(p.topScores) && p.topScores.length > 0 && (
        <div style={{ marginBottom: 6 }}>
          <div style={{ opacity: 0.55, marginBottom: 2 }}>Лучшие счёты</div>
          {list(p.topScores, 'var(--accent)', (x: any) => `${x.nickname} — ${x.score}`)}
        </div>
      )}
      {Array.isArray(p.champions) && p.champions.length > 0 && (
        <div style={{ marginBottom: 6 }}>
          <div style={{ opacity: 0.55, marginBottom: 2 }}>Чемпионы</div>
          {list(p.champions, 'var(--warn)', (x: any) => x.nickname)}
        </div>
      )}
    </div>
  );
}