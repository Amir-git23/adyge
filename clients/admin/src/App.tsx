import { useEffect, useState, type CSSProperties } from 'react';
import { api } from './api';
import { UsersTab } from './tabs/UsersTab';
import { NicknameRequestsTab } from './tabs/NicknameRequestsTab';
import { RoomsTab } from './tabs/RoomsTab';
import { ItemsTab } from './tabs/ItemsTab';
import { TournamentsTab } from './tabs/TournamentsTab';
import { CollectiveCasesTab } from './tabs/CollectiveCasesTab';
import { CasesTab } from './tabs/CasesTab';
import { PromosTab } from './tabs/PromosTab';
import { HistoryTab } from './tabs/HistoryTab';
import { AnalyticsTab } from './tabs/AnalyticsTab';
import { SettingsTab } from './tabs/SettingsTab';
import { BazaarTab } from './tabs/BazaarTab';
import { AchievementsTab } from './tabs/AchievementsTab';
import { GuidesTab } from './tabs/GuidesTab';
import {
  Sparkline, CircularGauge, MultiRing, MiniBarChart, AreaChart, DotMeter, cardStyle,
} from './components/charts';

type Tab = 'overview' | 'analytics' | 'users' | 'nickname-requests' | 'bazaar' | 'rooms' | 'tournaments' | 'collective-cases' | 'economy' | 'items' | 'cases' | 'promos' | 'achievements' | 'guides' | 'history' | 'settings';

export default function App() {
  const [admin, setAdmin] = useState<any>(null);
  const [tab, setTab] = useState<Tab>('overview');

  useEffect(() => {
    (async () => {
      try {
        const me = await api('/api/admin/me');
        setAdmin(me.admin);
      } catch {}
    })();
  }, []);

  if (!admin) return <LoginScreen onLogin={setAdmin} />;

  return (
    <div style={{ display: 'flex', minHeight: '100vh', background: '#080b16', color: '#e8ecf5' }}>
      <aside style={{
        width: 250, background: 'linear-gradient(180deg, #0f1429 0%, #0a0e1f 100%)',
        borderRight: '1px solid #1c2242', padding: 20, display: 'flex', flexDirection: 'column', gap: 4,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 28 }}>
          <div style={{
            width: 38, height: 38, borderRadius: 12,
            background: 'linear-gradient(135deg, #ec4899, #8b5cf6)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontWeight: 800, fontSize: 18, color: '#fff',
            boxShadow: '0 0 20px rgba(236,72,153,0.45)',
          }}>А</div>
          <div>
            <div style={{ fontSize: 18, fontWeight: 800, letterSpacing: 1 }}>АДЫГЭ</div>
            <div style={{ fontSize: 10, opacity: 0.5 }}>ADMIN PANEL</div>
          </div>
        </div>
        <NavBtn active={tab === 'overview'} onClick={() => setTab('overview')} icon="📊">Главная</NavBtn>
        <NavBtn active={tab === 'analytics'} onClick={() => setTab('analytics')} icon="📈">Аналитика</NavBtn>
        <NavBtn active={tab === 'users'} onClick={() => setTab('users')} icon="👥">Пользователи</NavBtn>
        <NavBtn active={tab === 'nickname-requests'} onClick={() => setTab('nickname-requests')} icon="✏️">Заявки на ник</NavBtn>
        <NavBtn active={tab === 'bazaar'} onClick={() => setTab('bazaar')} icon="🏪">Бэзэр</NavBtn>
        <NavBtn active={tab === 'tournaments'} onClick={() => setTab('tournaments')} icon="🏆">Турниры</NavBtn>
        <NavBtn active={tab === 'collective-cases'} onClick={() => setTab('collective-cases')} icon="🎁">Коллективные кейсы</NavBtn>
        <NavBtn active={tab === 'rooms'} onClick={() => setTab('rooms')} icon="🎮">Комнаты и игры</NavBtn>
        <NavBtn active={tab === 'economy'} onClick={() => setTab('economy')} icon="💰">Экономика</NavBtn>
        <NavBtn active={tab === 'items'} onClick={() => setTab('items')} icon="💎">Предметы</NavBtn>
        <NavBtn active={tab === 'cases'} onClick={() => setTab('cases')} icon="🎁">Кейсы</NavBtn>
        <NavBtn active={tab === 'promos'} onClick={() => setTab('promos')} icon="🏷️">Промокоды</NavBtn>
        <NavBtn active={tab === 'achievements'} onClick={() => setTab('achievements')} icon="🏆">Достижения</NavBtn>
        <NavBtn active={tab === 'guides'} onClick={() => setTab('guides')} icon="📖">Гайды</NavBtn>
        <NavBtn active={tab === 'history'} onClick={() => setTab('history')} icon="🕘">История</NavBtn>
        <NavBtn active={tab === 'settings'} onClick={() => setTab('settings')} icon="⚙️">Настройки</NavBtn>
        <div style={{ flex: 1 }} />
        <div style={{ fontSize: 12, opacity: 0.6, marginBottom: 8 }}>👤 {admin.nickname}</div>
        <button onClick={async () => {
          await api('/api/admin/logout', { method: 'POST' });
          setAdmin(null);
        }} style={{
          padding: 10, background: 'rgba(34,211,238,0.1)', color: '#22d3ee',
          border: '1px solid rgba(34,211,238,0.35)', borderRadius: 10, fontWeight: 600,
        }}>
          Выйти
        </button>
      </aside>

      <main style={{ flex: 1, padding: 28, overflow: 'auto' }}>
        {tab === 'overview' && <OverviewTab />}
        {tab === 'analytics' && <AnalyticsTab />}
        {tab === 'users' && <UsersTab />}
        {tab === 'nickname-requests' && <NicknameRequestsTab />}
        {tab === 'bazaar' && <BazaarTab />}
        {tab === 'tournaments' && <TournamentsTab />}
        {tab === 'collective-cases' && <CollectiveCasesTab />}
        {tab === 'rooms' && <RoomsTab />}
        {tab === 'economy' && <EconomyTab />}
        {tab === 'items' && <ItemsTab />}
        {tab === 'cases' && <CasesTab />}
        {tab === 'promos' && <PromosTab />}
        {tab === 'achievements' && <AchievementsTab />}
        {tab === 'guides' && <GuidesTab />}
        {tab === 'history' && <HistoryTab />}
        {tab === 'settings' && <SettingsTab />}
      </main>
    </div>
  );
}

function NavBtn({ active, onClick, children, icon }: any) {
  return (
    <button onClick={onClick} style={{
      padding: '11px 14px', textAlign: 'left', fontSize: 14,
      display: 'flex', alignItems: 'center', gap: 10,
      background: active ? 'linear-gradient(90deg, rgba(34,211,238,0.22), rgba(139,92,246,0.12))' : 'transparent',
      color: active ? '#22d3ee' : '#a9b2cc',
      border: active ? '1px solid rgba(34,211,238,0.3)' : '1px solid transparent',
      borderRadius: 10, fontWeight: active ? 700 : 500, cursor: 'pointer',
    }}>
      <span>{icon}</span><span>{children}</span>
    </button>
  );
}

function LoginScreen({ onLogin }: any) {
  const [nickname, setNickname] = useState('admin');
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');

  async function submit() {
    setErr('');
    try {
      const data = await api('/api/admin/login', {
        method: 'POST', body: JSON.stringify({ nickname, pin }),
      });
      onLogin(data.admin);
    } catch (e: any) { setErr(e.message || 'Ошибка'); }
  }

  return (
    <div style={{
      minHeight: '100vh', background: 'radial-gradient(circle at 30% 20%, #1b1040 0%, #080b16 60%)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#e8ecf5',
    }}>
      <div style={{ ...cardStyle, width: 400, padding: 32 }}>
        <div style={{ textAlign: 'center', marginBottom: 24 }}>
          <div style={{
            width: 52, height: 52, margin: '0 auto 12px', borderRadius: 16,
            background: 'linear-gradient(135deg, #ec4899, #8b5cf6)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontWeight: 800, fontSize: 24, boxShadow: '0 0 24px rgba(236,72,153,0.5)',
          }}>А</div>
          <div style={{ fontSize: 22, fontWeight: 800, letterSpacing: 3 }}>АДЫГЭ · АДМИН</div>
        </div>
        <label style={{ fontSize: 12, opacity: 0.7 }}>Ник</label>
        <input value={nickname} onChange={e => setNickname(e.target.value)} style={inputDark} />
        <label style={{ fontSize: 12, opacity: 0.7, marginTop: 14, display: 'block' }}>PIN</label>
        <input value={pin} onChange={e => setPin(e.target.value)} type="password" style={inputDark} />
        {err && <div style={{ color: '#f87171', marginTop: 10, fontSize: 13 }}>{err}</div>}
        <button onClick={submit} style={{
          marginTop: 22, width: '100%', padding: 14, fontSize: 15, fontWeight: 700,
          background: 'linear-gradient(90deg, #22d3ee, #8b5cf6)', color: '#fff',
          border: 'none', borderRadius: 12, cursor: 'pointer',
          boxShadow: '0 8px 24px rgba(34,211,238,0.35)',
        }}>Войти</button>
      </div>
    </div>
  );
}

// ==================== OVERVIEW (адаптация 2-го референса) ====================

function OverviewTab() {
  const [data, setData] = useState<any>(null);
  useEffect(() => {
    api('/api/admin/overview').then(setData).catch(() => {});
  }, []);
  if (!data) return <div style={{ opacity: 0.6 }}>Загрузка дашборда…</div>;

  const act = data.activity7d || [];
  const balanceSeries = act.map((d: any) => d.volume || 0);
  const matchesSeries = act.map((d: any) => d.matches || 0);
  const txSeries = act.map((d: any) => d.transactions || 0);
  const caseSeries = act.map((d: any) => d.caseOpens || 0);
  const labels = act.map((d: any) => d.label);

  const onlinePct = data.usersTotal > 0 ? Math.round((data.onlineCount / data.usersTotal) * 100) : 0;
  const dbPct = Math.min(100, Math.round((data.system?.dbSizeMb || 0) * 10));
  const memPct = Math.min(100, Math.round((data.system?.memoryMb || 0) / 512 * 100));

  return (
    <div>
      {/* Шапка */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 22 }}>
        <div>
          <div style={{ fontSize: 26, fontWeight: 800 }}>Дашборд платформы</div>
          <div style={{ fontSize: 13, opacity: 0.6 }}>Сводка активности «Адыгэ» в реальном времени</div>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <Pill color="#22d3ee">Онлайн: {data.onlineCount}</Pill>
          <Pill color="#8b5cf6">Комнат: {data.roomsActive}</Pill>
          <Pill color="#ec4899">Жьгъе: {data.currencyInCirculation}</Pill>
        </div>
      </div>

      {/* Верхний ряд: 4 KPI со спарклайнами */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 16, marginBottom: 18 }}>
        <KpiCard
          title="Пользователи" value={data.usersTotal} sub={`Онлайн ${onlinePct}%`}
          color="#22d3ee" series={txSeries}
        />
        <KpiCard
          title="Матчи (7 дн.)" value={matchesSeries.reduce((a: number, b: number) => a + b, 0)}
          sub={`Всего комнат: ${data.roomsTotal}`}
          color="#8b5cf6" series={matchesSeries}
        />
        <KpiCard
          title="Оборот жьгъе" value={data.currencyInCirculation}
          sub={`Транзакций: ${data.txCount}`}
          color="#ec4899" series={balanceSeries}
        />
        <KpiCard
          title="Открытия кейсов" value={data.caseOpeningsTotal}
          sub={`За 7 дн.: ${caseSeries.reduce((a: number, b: number) => a + b, 0)}`}
          color="#f59e0b" series={caseSeries}
        />
      </div>

      {/* Средний ряд: круги, мульти-ринг, статус */}
      <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1.2fr 1fr', gap: 16, marginBottom: 18 }}>
        <div style={cardStyle}>
          <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 14 }}>Активность игроков</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
            <CircularGauge
              value={onlinePct} max={100} size={120}
              color="#22d3ee" gradientTo="#8b5cf6"
              label={`${onlinePct}%`} sublabel="онлайн"
            />
            <div style={{ flex: 1 }}>
              <RowStat label="Активные" value={data.usersTotal} color="#22d3ee" />
              <RowStat label="Заблокированы" value={data.usersBlocked} color="#f87171" />
              <RowStat label="Архив" value={data.usersArchived} color="#94a3b8" />
              <RowStat label="Играют сейчас" value={data.roomsPlaying} color="#4ade80" />
            </div>
          </div>
        </div>

        <div style={cardStyle}>
          <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 14 }}>Сводка модулей</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
            <div style={{ position: 'relative' }}>
              <MultiRing
                size={120}
                rings={[
                  { value: data.system.activeItems, max: Math.max(10, data.system.activeItems), color: '#22d3ee' },
                  { value: data.system.activeCases, max: Math.max(5, data.system.activeCases), color: '#ec4899' },
                  { value: data.system.ruleCount, max: Math.max(5, data.system.ruleCount), color: '#8b5cf6' },
                ]}
              />
              <div style={{
                position: 'absolute', inset: 0, display: 'flex', alignItems: 'center',
                justifyContent: 'center', fontWeight: 800, fontSize: 18,
              }}>
                {data.system.activeItems}
              </div>
            </div>
            <div style={{ flex: 1 }}>
              <RowStat label="Предметов" value={data.system.activeItems} color="#22d3ee" />
              <RowStat label="Кейсов" value={data.system.activeCases} color="#ec4899" />
              <RowStat label="Правил экономики" value={data.system.ruleCount} color="#8b5cf6" />
            </div>
          </div>
        </div>

        <div style={cardStyle}>
          <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 14 }}>Состояние сервера</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <CircularGauge
              value={100 - dbPct} max={100} size={96} color="#22d3ee" gradientTo="#4ade80"
              label={`${dbPct}MB`} sublabel="БД"
            />
            <div style={{ flex: 1 }}>
              <DotMeterRow label="Память" percent={memPct} color="#ec4899" />
              <DotMeterRow label="Бэкапы" percent={Math.min(100, (data.system.backupsCount || 0) * 20)} color="#22d3ee" />
              <div style={{ fontSize: 11, opacity: 0.6, marginTop: 6 }}>
                Uptime: {formatUptime(data.system.uptimeSec)} · Node {data.system.nodeVersion}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Графики: столбики + площадь */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 18 }}>
        <div style={cardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
            <div style={{ fontSize: 14, fontWeight: 700 }}>Недельная активность (матчи)</div>
            <div style={{ fontSize: 12, color: '#22d3ee' }}>7 дней</div>
          </div>
          <MiniBarChart data={matchesSeries} labels={labels} color="#22d3ee" height={140} />
        </div>

        <div style={cardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
            <div style={{ fontSize: 14, fontWeight: 700 }}>Оборот жьгъе по дням</div>
            <div style={{ fontSize: 12, color: '#ec4899' }}>{data.txVolume} всего</div>
          </div>
          <AreaChart data={balanceSeries} color="#ec4899" height={150} />
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6, fontSize: 11, opacity: 0.5 }}>
            {labels.map((l: string, i: number) => <span key={i}>{l}</span>)}
          </div>
        </div>
      </div>

      {/* Нижний ряд: редкости, топ игроков, последние события */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1.2fr', gap: 16 }}>
        <div style={cardStyle}>
          <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 12 }}>Дропы по редкостям</div>
          {(data.rarities || []).map((r: any) => {
            const total = data.rarities.reduce((s: number, x: any) => s + x.count, 0) || 1;
            const pct = Math.round((r.count / total) * 100);
            return (
              <div key={r.id} style={{ marginBottom: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
                  <span style={{ color: r.color }}>{r.name}</span>
                  <span style={{ opacity: 0.7 }}>{r.count} ({pct}%)</span>
                </div>
                <div style={{ height: 7, background: '#0a0e1f', borderRadius: 4, overflow: 'hidden' }}>
                  <div style={{ width: `${pct}%`, height: '100%', background: r.color || '#22d3ee', boxShadow: `0 0 8px ${r.color || '#22d3ee'}` }} />
                </div>
              </div>
            );
          })}
          {(!data.rarities || data.rarities.length === 0) && <div style={{ opacity: 0.5, fontSize: 12 }}>Нет данных</div>}
        </div>

        <div style={cardStyle}>
          <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 12 }}>Топ по балансу</div>
          {(data.topUsers || []).map((u: any, idx: number) => (
            <div key={u.id} style={{
              display: 'flex', justifyContent: 'space-between', alignItems: 'center',
              padding: '7px 0', borderBottom: '1px solid #1a2040', fontSize: 13,
            }}>
              <span><span style={{ opacity: 0.5, marginRight: 6 }}>#{idx + 1}</span>{u.nickname}</span>
              <span style={{ color: '#22d3ee', fontWeight: 700 }}>{u.balance} жьгъе</span>
            </div>
          ))}
        </div>

        <div style={cardStyle}>
          <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 12 }}>Последние действия админов</div>
          {(data.recentAudit || []).slice(0, 6).map((a: any) => (
            <div key={a.id} style={{
              display: 'flex', gap: 10, padding: '7px 0',
              borderBottom: '1px solid #1a2040', fontSize: 12, alignItems: 'center',
            }}>
              <span style={{
                width: 8, height: 8, borderRadius: '50%',
                background: a.action.includes('block') ? '#f87171' : a.action.includes('backup') ? '#22d3ee' : '#8b5cf6',
                boxShadow: '0 0 8px currentColor',
              }} />
              <div style={{ flex: 1 }}>
                <div><b>{a.admin_nick}</b> · {a.action}</div>
                <div style={{ opacity: 0.55 }}>{new Date(a.created_at).toLocaleString()} {a.reason ? `· ${a.reason}` : ''}</div>
              </div>
            </div>
          ))}
          {(!data.recentAudit || data.recentAudit.length === 0) && <div style={{ opacity: 0.5, fontSize: 12 }}>Пока пусто</div>}
        </div>
      </div>
    </div>
  );
}

function KpiCard({ title, value, sub, color, series }: any) {
  return (
    <div style={{ ...cardStyle, position: 'relative', overflow: 'hidden' }}>
      <div style={{ fontSize: 12, opacity: 0.65, marginBottom: 6 }}>{title}</div>
      <div style={{ fontSize: 28, fontWeight: 800, color }}>{value}</div>
      <div style={{ fontSize: 11, opacity: 0.55, marginBottom: 10 }}>{sub}</div>
      <Sparkline data={series && series.length ? series : [0, 1, 0, 1]} color={color} height={36} />
    </div>
  );
}

function RowStat({ label, value, color }: any) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0', fontSize: 13 }}>
      <span style={{ opacity: 0.7 }}>{label}</span>
      <span style={{ color, fontWeight: 700 }}>{value}</span>
    </div>
  );
}

function DotMeterRow({ label, percent, color }: any) {
  return (
    <div style={{ marginBottom: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, marginBottom: 4 }}>
        <span style={{ opacity: 0.65 }}>{label}</span>
        <span style={{ color }}>{percent}%</span>
      </div>
      <DotMeter percent={percent} color={color} count={8} />
    </div>
  );
}

function Pill({ children, color }: any) {
  return (
    <div style={{
      padding: '8px 14px', borderRadius: 12, fontSize: 12, fontWeight: 700,
      background: `${color}1a`, border: `1px solid ${color}55`, color,
    }}>{children}</div>
  );
}

function formatUptime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return `${h}ч ${m}м`;
}

// ==================== ECONOMY ====================

function EconomyTab() {
  const [rules, setRules] = useState<any[]>([]);
  const [form, setForm] = useState({ scope: 'global', event: 'match_play', amount: 10, gameModuleId: '', userId: '' });

  async function load() {
    const d = await api('/api/admin/economy-rules');
    setRules(d.rules);
  }
  useEffect(() => { load(); }, []);

  async function create() {
    try {
      await api('/api/admin/economy-rules', {
        method: 'POST',
        body: JSON.stringify({
          scope: form.scope,
          event: form.event.trim(),
          amount: parseInt(String(form.amount), 10) || 0,
          gameModuleId: form.scope === 'game' ? form.gameModuleId.trim() || null : null,
          userId: form.scope === 'user' ? parseInt(form.userId, 10) || null : null,
        }),
      });
      await load();
    } catch (e: any) { alert(e.message); }
  }

  async function toggle(id: number, active: boolean) {
    await api(`/api/admin/economy-rules/${id}`, {
      method: 'PATCH', body: JSON.stringify({ active }),
    });
    load();
  }

  async function remove(id: number) {
    if (!confirm('Удалить правило?')) return;
    await api(`/api/admin/economy-rules/${id}`, { method: 'DELETE' });
    load();
  }

  return (
    <div>
      <h1 style={{ fontSize: 26, marginBottom: 16 }}>Экономика</h1>

      <div style={{ ...cardStyle, marginBottom: 20 }}>
        <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 12 }}>Новое правило</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <select value={form.scope} onChange={e => setForm({ ...form, scope: e.target.value })} style={inputDark}>
            <option value="global">global</option>
            <option value="game">game</option>
            <option value="user">user</option>
          </select>
          {form.scope === 'game' && (
            <input value={form.gameModuleId} onChange={e => setForm({ ...form, gameModuleId: e.target.value })}
              placeholder="gameModuleId (_template)" style={{ ...inputDark, width: 180 }} />
          )}
          {form.scope === 'user' && (
            <input value={form.userId} onChange={e => setForm({ ...form, userId: e.target.value })}
              placeholder="userId" style={{ ...inputDark, width: 100 }} />
          )}
          <input value={form.event} onChange={e => setForm({ ...form, event: e.target.value })}
            placeholder="событие (match_play, match_win)" style={{ ...inputDark, flex: 1, minWidth: 180 }} />
          <input value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value as any })}
            placeholder="сумма" style={{ ...inputDark, width: 100 }} />
          <button onClick={create} style={btnPrimary}>Создать</button>
        </div>
      </div>

      <div style={cardStyle}>
        <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 12 }}>Правила ({rules.length})</div>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ textAlign: 'left', opacity: 0.6, fontSize: 12 }}>
              <th style={th}>ID</th><th style={th}>Scope</th><th style={th}>Область</th>
              <th style={th}>Событие</th><th style={th}>Сумма</th><th style={th}>Активно</th><th style={th}></th>
            </tr>
          </thead>
          <tbody>
            {rules.map(r => (
              <tr key={r.id} style={{ borderTop: '1px solid #1a2040', fontSize: 13 }}>
                <td style={td}>{r.id}</td>
                <td style={td}>{r.scope}</td>
                <td style={td}>
                  {r.scope === 'game' && <code>{r.game_module_id}</code>}
                  {r.scope === 'user' && <>{r.user_nick ? `${r.user_nick} (#${r.user_id})` : `#${r.user_id}`}</>}
                  {r.scope === 'global' && <span style={{ opacity: 0.6 }}>все</span>}
                </td>
                <td style={td}>{r.event}</td>
                <td style={{ ...td, color: '#22d3ee', fontWeight: 700 }}>{r.amount}</td>
                <td style={td}>{r.active ? '✅' : '❌'}</td>
                <td style={td}>
                  <button onClick={() => toggle(r.id, !r.active)} style={smallBtn}>
                    {r.active ? 'Off' : 'On'}
                  </button>{' '}
                  <button onClick={() => remove(r.id)} style={{ ...smallBtn, background: '#f87171', color: '#fff' }}>
                    Удалить
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const th: CSSProperties = { padding: '8px 10px', fontWeight: 600 };
const td: CSSProperties = { padding: '9px 10px' };
const inputDark: CSSProperties = {
  padding: 10, fontSize: 13, background: '#0a0e1f', color: '#e8ecf5',
  border: '1px solid #242b52', borderRadius: 9, outline: 'none',
};
const btnPrimary: CSSProperties = {
  padding: '10px 18px', fontSize: 13, fontWeight: 700,
  background: 'linear-gradient(90deg, #22d3ee, #8b5cf6)', color: '#fff',
  border: 'none', borderRadius: 9, cursor: 'pointer',
  boxShadow: '0 4px 16px rgba(34,211,238,0.3)',
};
const smallBtn: CSSProperties = {
  padding: '6px 10px', fontSize: 12, fontWeight: 600,
  background: '#22d3ee', color: '#080b16', border: 'none', borderRadius: 6, cursor: 'pointer',
};