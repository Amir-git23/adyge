import { useCallback, useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { api } from './api';
import { useAdminLiquidGlass } from './components/LiquidGlass';
import { UsersTab } from './tabs/UsersTab';
import { NicknameRequestsTab } from './tabs/NicknameRequestsTab';
import { RoomsTab } from './tabs/RoomsTab';
import { ItemsTab } from './tabs/ItemsTab';
import { TournamentsTab } from './tabs/TournamentsTab';
import { CollectiveCasesTab } from './tabs/CollectiveCasesTab';
import { CasesTab } from './tabs/CasesTab';
import { PromosTab } from './tabs/PromosTab';
import { TanksTab } from './tabs/TanksTab';
import { HistoryTab } from './tabs/HistoryTab';
import { AnalyticsTab } from './tabs/AnalyticsTab';
import { SettingsTab } from './tabs/SettingsTab';
import { BazaarTab } from './tabs/BazaarTab';
import { AchievementsTab } from './tabs/AchievementsTab';
import { GuidesTab } from './tabs/GuidesTab';
import {
  Sparkline, CircularGauge, MultiRing, MiniBarChart, AreaChart, DotMeter, cardStyle,
} from './components/charts';
import {
  IconHome, IconGamepad, IconTrophy, IconBook, IconUsers, IconPencil, IconGem, IconBox, IconGift,
  IconStore, IconTicket, IconMedal, IconSliders, IconCoins, IconChart, IconClock,
  IconChevronDown, IconLogout, IconUser,
} from './components/icons';
import { ToastHost, toast } from './components/Toast';
import { BrandMark } from './components/Brand';
import { BrandIntro } from './components/BrandIntro';
import './styles/shell.css';
import { dataColor } from './components/tint';

// Тема панели: светлая «день» по умолчанию, тёмная «вечер» — по кнопке в верхнем баре
type Theme = 'light' | 'dark';
const THEME_KEY = 'adyge_admin_theme';
function currentTheme(): Theme {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}
function applyTheme(t: Theme) {
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem(THEME_KEY, t); } catch {}
}

type Tab = 'overview' | 'analytics' | 'users' | 'nickname-requests' | 'bazaar' | 'rooms' | 'tanks' | 'tournaments' | 'collective-cases' | 'economy' | 'items' | 'cases' | 'promos' | 'achievements' | 'guides' | 'history' | 'settings';
type GroupId = 'game' | 'people' | 'shop' | 'rare';

interface NavItem { id: Tab; label: string; icon: (p: { size?: number }) => JSX.Element }
interface NavGroup { id: GroupId; title: string; short: string; color: string; items: NavItem[] }

/**
 * Четыре тематические группы — по углам экрана:
 * левая рейка — «Игра» (сверху) и «Люди» (снизу), правая — «Магазин и предметы» (сверху)
 * и «Редко используемое» (снизу). Бэкапы живут внутри раздела «Настройки».
 */
const GROUPS: Record<GroupId, NavGroup> = {
  game: {
    id: 'game', title: 'Игра', short: 'Игра', color: 'var(--accent)',
    items: [
      { id: 'overview', label: 'Главная', icon: IconHome },
      { id: 'rooms', label: 'Комнаты и игры', icon: IconGamepad },
      { id: 'tanks', label: 'Танки', icon: IconGamepad },
      { id: 'tournaments', label: 'Турниры', icon: IconTrophy },
      { id: 'guides', label: 'Гайды', icon: IconBook },
    ],
  },
  people: {
    id: 'people', title: 'Люди', short: 'Люди', color: 'var(--ok)',
    items: [
      { id: 'users', label: 'Пользователи', icon: IconUsers },
      { id: 'nickname-requests', label: 'Заявки на ник', icon: IconPencil },
    ],
  },
  shop: {
    id: 'shop', title: 'Магазин и предметы', short: 'Магазин', color: 'var(--orange)',
    items: [
      { id: 'items', label: 'Предметы', icon: IconGem },
      { id: 'cases', label: 'Кейсы', icon: IconBox },
      { id: 'collective-cases', label: 'Коллективные кейсы', icon: IconGift },
      { id: 'bazaar', label: 'Бэзэр', icon: IconStore },
      { id: 'promos', label: 'Промокоды', icon: IconTicket },
      { id: 'achievements', label: 'Достижения', icon: IconMedal },
    ],
  },
  rare: {
    id: 'rare', title: 'Редко используемое', short: 'Прочее', color: 'var(--violet-light)',
    items: [
      { id: 'settings', label: 'Настройки', icon: IconSliders },
      { id: 'economy', label: 'Экономика', icon: IconCoins },
      { id: 'analytics', label: 'Аналитика', icon: IconChart },
      { id: 'history', label: 'История', icon: IconClock },
    ],
  },
};

const GROUP_ORDER: GroupId[] = ['game', 'people', 'shop', 'rare'];
const DEFAULT_TAB: Tab = 'overview';
const TAB_IDS: readonly string[] = GROUP_ORDER.flatMap(g => GROUPS[g].items.map(i => i.id));

/** Текущий раздел из адреса (#tournaments); неизвестный или пустой хэш — «Главная».
 *  Мок-режимы (#tournaments-mock, #rooms-mock) открывают тот же раздел с мок-данными без сервера. */
function tabFromHash(): Tab {
  let h = window.location.hash.replace(/^#\/?/, '');
  if (h.endsWith('-mock')) h = h.slice(0, -'-mock'.length);
  return TAB_IDS.includes(h) ? (h as Tab) : DEFAULT_TAB;
}

/** Группа и пункт, которым принадлежит раздел */
function locate(id: Tab): { group: NavGroup; item: NavItem } {
  for (const gid of GROUP_ORDER) {
    const group = GROUPS[gid];
    const item = group.items.find(i => i.id === id);
    if (item) return { group, item };
  }
  return { group: GROUPS.game, item: GROUPS.game.items[0] };
}

const cs = (...parts: Array<string | false | undefined>) => parts.filter(Boolean).join(' ');

export default function App() {
  const [admin, setAdmin] = useState<any>(null);
  const [tab, setTabState] = useState<Tab>(tabFromHash);
  const [openMenu, setOpenMenu] = useState<GroupId | null>(null);
  const [theme, setTheme] = useState<Theme>(currentTheme);
  // Жидкое стекло панели: профиль admin с сервера, живая настройка из вкладки «Настройки»
  const { glass: adminGlass, setGlass: setAdminGlass } = useAdminLiquidGlass(theme);
  const contentRef = useRef<HTMLElement>(null);
  const menuBarRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    (async () => {
      try {
        // Мок-режим (#…-mock): панель открывается без сервера и без входа
        if ((import.meta as any).env?.DEV && window.location.hash.includes('mock')) { setAdmin({ nickname: 'Ведущий (мок)', roles: ['admin'] }); return; }
        const me = await api('/api/admin/me');
        setAdmin(me.admin);
      } catch {}
    })();
  }, []);

  // Назад/вперёд и ручной ввод адреса
  useEffect(() => {
    const onHash = () => setTabState(tabFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // Раздел фиксируется в адресе (#tab), чтобы F5 не сбрасывал выбор (мок-суффикс сохраняем)
  const setTab = useCallback((t: Tab) => {
    setOpenMenu(null);
    setTabState(t);
    if (tabFromHash() !== t) window.location.hash = window.location.hash.includes('mock') ? `${t}-mock` : t;
  }, []);

  // Новый раздел открывается с начала страницы
  useEffect(() => { contentRef.current?.scrollTo({ top: 0, left: 0 }); }, [tab]);

  // Клик мимо меню или Escape закрывает выпадающий список (узкая раскладка)
  useEffect(() => {
    if (!openMenu) return;
    const onDown = (e: PointerEvent) => {
      if (menuBarRef.current && !menuBarRef.current.contains(e.target as Node)) setOpenMenu(null);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpenMenu(null); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [openMenu]);

  const { group, item } = locate(tab);
  useEffect(() => { document.title = `${item.label} — Адыгэ, панель ведущего`; }, [item.label]);

  async function logout() {
    try { await api('/api/admin/logout', { method: 'POST' }); } catch {}
    setAdmin(null);
  }

  if (!admin) return <LoginScreen onLogin={setAdmin} />;

  return (
    <div className="shell">
      <header className="topbar lg lg--soft">
        <div className="brand">
          <span className="brand-mark"><BrandMark size={38} title /></span>
          <div className="brand-text">
            <span className="brand-name">АДЫГЭ</span>
            <span className="brand-sub">Панель ведущего</span>
          </div>
        </div>

        <MenuBar current={tab} open={openMenu} onToggle={setOpenMenu} onSelect={setTab} rootRef={menuBarRef} />

        <div className="indicator" title="Текущий раздел">
          <span className="indicator-dot" style={{ background: group.color, boxShadow: `0 0 6px ${group.color}` }} />
          <span className="indicator-group">{group.title}</span>
          <span className="indicator-sep">/</span>
          <span className="indicator-current">{item.label}</span>
        </div>

        <div className="topbar-end">
          <span className="user-chip" title={`Вы вошли как ${admin.nickname}`}>
            <IconUser size={18} />
            <span>{admin.nickname}</span>
          </span>
          <button
            type="button"
            className="btn-ghost"
            title={theme === 'dark' ? 'Включить светлую тему «день»' : 'Включить тёмную тему «вечер»'}
            aria-label="Переключить тему"
            onClick={() => { const next = theme === 'dark' ? 'light' : 'dark'; applyTheme(next); setTheme(next); }}
          >
            {theme === 'dark' ? '☀ День' : '☾ Вечер'}
          </button>
          <button type="button" className="btn-logout" onClick={logout}>
            <IconLogout size={18} />Выйти
          </button>
        </div>
      </header>

      <ToastHost />

      <div className="shell-body">
        <nav className="rail rail--left lg lg--soft" aria-label="Разделы «Игра» и «Люди»">
          <RailGroup group={GROUPS.game} tab={tab} onSelect={setTab} />
          <div className="rail-spacer" />
          <RailGroup group={GROUPS.people} tab={tab} onSelect={setTab} />
        </nav>

        <main className="content" ref={contentRef}>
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
          {tab === 'tanks' && <TanksTab />}
          {tab === 'achievements' && <AchievementsTab />}
          {tab === 'guides' && <GuidesTab />}
          {tab === 'history' && <HistoryTab />}
          {tab === 'settings' && <SettingsTab theme={theme} onAdminGlass={setAdminGlass} />}
        </main>

        <nav className="rail rail--right lg lg--soft" aria-label="Разделы магазина и редкие">
          <RailGroup group={GROUPS.shop} tab={tab} onSelect={setTab} />
          <div className="rail-spacer" />
          <RailGroup group={GROUPS.rare} tab={tab} onSelect={setTab} />
        </nav>
      </div>
    </div>
  );
}

/** Группа разделов: приглушённый заголовок + вертикальная стопка пилюль */
function RailGroup({ group, tab, onSelect }: { group: NavGroup; tab: Tab; onSelect: (t: Tab) => void }) {
  return (
    <section className="rail-group" aria-label={group.title} style={{ '--group-color': group.color } as CSSProperties}>
      <div className="group-title"><span className="group-dot" /><span>{group.title}</span></div>
      {group.items.map(it => {
        const active = it.id === tab;
        return (
          <button
            key={it.id} type="button" title={it.label} data-tab={it.id}
            className={cs('pill', active && 'pill--active')}
            aria-current={active ? 'page' : undefined}
            onClick={() => onSelect(it.id)}
          >
            <it.icon size={20} />
            <span className="pill-label">{it.label}</span>
          </button>
        );
      })}
    </section>
  );
}

interface MenuBarProps {
  current: Tab;
  open: GroupId | null;
  onToggle: (id: GroupId | null) => void;
  onSelect: (t: Tab) => void;
  rootRef: RefObject<HTMLDivElement>;
}

/** Четыре «меню»-кнопки вместо реек на ширине < 1100 px */
function MenuBar({ current, open, onToggle, onSelect, rootRef }: MenuBarProps) {
  const lastIdx = GROUP_ORDER.length - 1;
  return (
    <div className="menu-bar" ref={rootRef}>
      {GROUP_ORDER.map((id, idx) => {
        const g = GROUPS[id];
        const isOpen = open === id;
        const inGroup = g.items.some(it => it.id === current);
        return (
          <div key={id} className={cs('menu', idx === lastIdx && 'menu--right')}>
            <button
              type="button"
              className={cs('menu-btn', inGroup && !isOpen && 'menu-btn--active')}
              aria-expanded={isOpen} aria-haspopup="menu" aria-controls={`menu-${id}`}
              onClick={() => onToggle(isOpen ? null : id)}
            >
              <span className="group-dot" style={{ '--group-color': g.color } as CSSProperties} />
              <span>{g.short}</span>
              <span className="chevron"><IconChevronDown size={16} /></span>
            </button>
            {isOpen && (
              <div id={`menu-${id}`} className="menu-dropdown" role="menu" aria-label={g.title}>
                <div className="menu-dropdown-title">{g.title}</div>
                {g.items.map(it => {
                  const active = it.id === current;
                  return (
                    <button
                      key={it.id} type="button" role="menuitemradio" aria-checked={active} data-tab={it.id}
                      className={cs('pill', active && 'pill--active')}
                      onClick={() => onSelect(it.id)}
                    >
                      <it.icon size={20} />
                      <span className="pill-label">{it.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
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
      minHeight: '100vh', background: 'radial-gradient(circle at 30% 20%, var(--surface-2) 0%, var(--bg-deep) 60%)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text)',
    }}>
      <form onSubmit={e => { e.preventDefault(); submit(); }} style={{ ...cardStyle, width: 400, padding: 32, margin: 16 }}>
        <div style={{ textAlign: 'center', marginBottom: 24 }}>
          <BrandIntro variant="compact" mode="inline" style={{ width: 220, height: 220, margin: '-14px auto 2px' }} />
          <div style={{ fontSize: 12, color: 'var(--text-muted)', letterSpacing: 2, marginTop: 4 }}>ПАНЕЛЬ ВЕДУЩЕГО</div>
        </div>
        <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>Ник</label>
        <input value={nickname} onChange={e => setNickname(e.target.value)} style={inputDark} />
        <label style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 14, display: 'block' }}>PIN</label>
        <input value={pin} onChange={e => setPin(e.target.value)} type="password" inputMode="numeric" autoComplete="current-password" style={inputDark} />
        {err && <div role="alert" style={{ color: 'var(--danger)', marginTop: 10, fontSize: 14 }}>{err}</div>}
        <button type="submit" disabled={!pin} style={{
          marginTop: 22, width: '100%', padding: 14, fontSize: 15, fontWeight: 700,
          background: 'linear-gradient(90deg, var(--accent), var(--violet))', color: 'var(--accent-text)',
          border: 'none', borderRadius: 12, cursor: 'pointer',
          boxShadow: 'var(--glow)', opacity: pin ? 1 : 0.6,
        }}>Войти</button>
      </form>
    </div>
  );
}

// ==================== OVERVIEW (адаптация 2-го референса) ====================

/** Ряды дашборда переносятся на узком содержимом, а одинокая карточка растягивается на всю ширину */
const rowStyle: CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 16, marginBottom: 18 };
const flexCard: CSSProperties = { ...cardStyle, flex: '1 1 280px', minWidth: 0 };
const kpiCard: CSSProperties = { ...flexCard, flex: '1 1 170px', position: 'relative', overflow: 'hidden' };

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
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 22 }}>
        <div>
          <h1 style={{ fontFamily: 'var(--font-display)', fontSize: 26, fontWeight: 700, lineHeight: 1.2, margin: 0 }}>
            Дашборд платформы
          </h1>
          <div style={{ fontSize: 14, color: 'var(--text-muted)', marginTop: 4 }}>Сводка активности «Адыгэ» в реальном времени</div>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <Pill color="var(--accent)">Онлайн: {data.onlineCount}</Pill>
          <Pill color="var(--violet-light)">Комнат: {data.roomsActive}</Pill>
          <Pill color="var(--pink)">Жьгъе: {data.currencyInCirculation}</Pill>
        </div>
      </div>

      {/* Верхний ряд: 4 KPI со спарклайнами */}
      <div style={rowStyle}>
        <KpiCard
          title="Пользователи" value={data.usersTotal} sub={`Онлайн ${onlinePct}%`}
          color="var(--accent)" series={txSeries}
        />
        <KpiCard
          title="Матчи (7 дн.)" value={matchesSeries.reduce((a: number, b: number) => a + b, 0)}
          sub={`Всего комнат: ${data.roomsTotal}`}
          color="var(--violet-light)" series={matchesSeries}
        />
        <KpiCard
          title="Оборот жьгъе" value={data.currencyInCirculation}
          sub={`Транзакций: ${data.txCount}`}
          color="var(--pink)" series={balanceSeries}
        />
        <KpiCard
          title="Открытия кейсов" value={data.caseOpeningsTotal}
          sub={`За 7 дн.: ${caseSeries.reduce((a: number, b: number) => a + b, 0)}`}
          color="var(--orange)" series={caseSeries}
        />
      </div>

      {/* Средний ряд: круги, мульти-ринг, статус */}
      <div style={rowStyle}>
        <div style={flexCard}>
          <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 14 }}>Активность игроков</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
            <CircularGauge
              value={onlinePct} max={100} size={120}
              color="var(--accent)" gradientTo="var(--violet)"
              label={`${onlinePct}%`} sublabel="онлайн"
            />
            <div style={{ flex: 1 }}>
              <RowStat label="Активные" value={data.usersTotal} color="var(--accent)" />
              <RowStat label="Заблокированы" value={data.usersBlocked} color="var(--danger)" />
              <RowStat label="Архив" value={data.usersArchived} color="var(--text-muted)" />
              <RowStat label="Играют сейчас" value={data.roomsPlaying} color="var(--ok)" />
            </div>
          </div>
        </div>

        <div style={flexCard}>
          <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 14 }}>Сводка модулей</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
            <div style={{ position: 'relative' }}>
              <MultiRing
                size={120}
                rings={[
                  { value: data.system.activeItems, max: Math.max(10, data.system.activeItems), color: 'var(--accent)' },
                  { value: data.system.activeCases, max: Math.max(5, data.system.activeCases), color: 'var(--pink)' },
                  { value: data.system.ruleCount, max: Math.max(5, data.system.ruleCount), color: 'var(--violet-light)' },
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
              <RowStat label="Предметов" value={data.system.activeItems} color="var(--accent)" />
              <RowStat label="Кейсов" value={data.system.activeCases} color="var(--pink)" />
              <RowStat label="Правил экономики" value={data.system.ruleCount} color="var(--violet-light)" />
            </div>
          </div>
        </div>

        <div style={flexCard}>
          <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 14 }}>Состояние сервера</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <CircularGauge
              value={100 - dbPct} max={100} size={96} color="var(--accent)" gradientTo="var(--ok)"
              label={`${dbPct}MB`} sublabel="БД"
            />
            <div style={{ flex: 1 }}>
              <DotMeterRow label="Память" percent={memPct} color="var(--pink)" />
              <DotMeterRow label="Бэкапы" percent={Math.min(100, (data.system.backupsCount || 0) * 20)} color="var(--accent)" />
              <div style={{ fontSize: 12, opacity: 0.6, marginTop: 6 }}>
                Uptime: {formatUptime(data.system.uptimeSec)} · Node {data.system.nodeVersion}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Графики: столбики + площадь */}
      <div style={rowStyle}>
        <div style={flexCard}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
            <div style={{ fontSize: 14, fontWeight: 700 }}>Недельная активность (матчи)</div>
            <div style={{ fontSize: 12, color: 'var(--accent)' }}>7 дней</div>
          </div>
          <MiniBarChart data={matchesSeries} labels={labels} color="var(--accent)" height={140} />
        </div>

        <div style={flexCard}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
            <div style={{ fontSize: 14, fontWeight: 700 }}>Оборот жьгъе по дням</div>
            <div style={{ fontSize: 12, color: 'var(--pink)' }}>{data.txVolume} всего</div>
          </div>
          <AreaChart data={balanceSeries} color="var(--pink)" height={150} />
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6, fontSize: 12, opacity: 0.6 }}>
            {labels.map((l: string, i: number) => <span key={i}>{l}</span>)}
          </div>
        </div>
      </div>

      {/* Нижний ряд: редкости, топ игроков, последние события */}
      <div style={{ ...rowStyle, marginBottom: 0 }}>
        <div style={flexCard}>
          <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 12 }}>Дропы по редкостям</div>
          {(data.rarities || []).map((r: any) => {
            const total = data.rarities.reduce((s: number, x: any) => s + x.count, 0) || 1;
            const pct = Math.round((r.count / total) * 100);
            return (
              <div key={r.id} style={{ marginBottom: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
                  <span style={dataColor(r.color)}>{r.name}</span>
                  <span style={{ opacity: 0.7 }}>{r.count} ({pct}%)</span>
                </div>
                <div style={{ height: 7, background: 'var(--bg-deep)', borderRadius: 4, overflow: 'hidden' }}>
                  <div style={{ width: `${pct}%`, height: '100%', background: r.color || 'var(--accent)', boxShadow: `0 0 8px ${r.color || 'var(--accent)'}` }} />
                </div>
              </div>
            );
          })}
          {(!data.rarities || data.rarities.length === 0) && <div style={{ opacity: 0.6, fontSize: 12 }}>Нет данных</div>}
        </div>

        <div style={flexCard}>
          <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 12 }}>Топ по балансу</div>
          {(data.topUsers || []).map((u: any, idx: number) => (
            <div key={u.id} style={{
              display: 'flex', justifyContent: 'space-between', alignItems: 'center',
              padding: '7px 0', borderBottom: '1px solid var(--surface-2)', fontSize: 14,
            }}>
              <span><span style={{ opacity: 0.6, marginRight: 6 }}>#{idx + 1}</span>{u.nickname}</span>
              <span style={{ color: 'var(--accent)', fontWeight: 700 }}>{u.balance} жьгъе</span>
            </div>
          ))}
        </div>

        <div style={flexCard}>
          <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 12 }}>Последние действия админов</div>
          {(data.recentAudit || []).slice(0, 6).map((a: any) => (
            <div key={a.id} style={{
              display: 'flex', gap: 10, padding: '7px 0',
              borderBottom: '1px solid var(--surface-2)', fontSize: 12, alignItems: 'center',
            }}>
              <span style={{
                width: 8, height: 8, borderRadius: '50%',
                background: a.action.includes('block') ? 'var(--danger)' : a.action.includes('backup') ? 'var(--accent)' : 'var(--violet-light)',
                boxShadow: '0 0 8px currentColor',
              }} />
              <div style={{ flex: 1 }}>
                <div><b>{a.admin_nick}</b> · {a.action}</div>
                <div style={{ opacity: 0.55 }}>{new Date(a.created_at).toLocaleString('ru-RU')} {a.reason ? `· ${a.reason}` : ''}</div>
              </div>
            </div>
          ))}
          {(!data.recentAudit || data.recentAudit.length === 0) && <div style={{ opacity: 0.6, fontSize: 12 }}>Пока пусто</div>}
        </div>
      </div>
    </div>
  );
}

function KpiCard({ title, value, sub, color, series }: any) {
  return (
    <div style={kpiCard}>
      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 6 }}>{title}</div>
      <div style={{ fontSize: 28, fontWeight: 800, color, fontFamily: 'var(--font-display)' }}>{value}</div>
      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 10 }}>{sub}</div>
      <Sparkline data={series && series.length ? series : [0, 1, 0, 1]} color={color} height={36} />
    </div>
  );
}

function RowStat({ label, value, color }: any) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0', fontSize: 14 }}>
      <span style={{ opacity: 0.7 }}>{label}</span>
      <span style={{ color, fontWeight: 700 }}>{value}</span>
    </div>
  );
}

function DotMeterRow({ label, percent, color }: any) {
  return (
    <div style={{ marginBottom: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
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
    } catch (e: any) { toast(e.message, 'error'); }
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
            <tr style={{ textAlign: 'left', fontSize: 12 }}>
              <th style={th}>ID</th><th style={th}>Scope</th><th style={th}>Область</th>
              <th style={th}>Событие</th><th style={th}>Сумма</th><th style={th}>Активно</th><th style={th}></th>
            </tr>
          </thead>
          <tbody>
            {rules.map(r => (
              <tr key={r.id} style={{ borderTop: '1px solid var(--surface-2)', fontSize: 14 }}>
                <td style={td}>{r.id}</td>
                <td style={td}>{r.scope}</td>
                <td style={td}>
                  {r.scope === 'game' && <code>{r.game_module_id}</code>}
                  {r.scope === 'user' && <>{r.user_nick ? `${r.user_nick} (#${r.user_id})` : `#${r.user_id}`}</>}
                  {r.scope === 'global' && <span style={{ opacity: 0.6 }}>все</span>}
                </td>
                <td style={td}>{r.event}</td>
                <td style={{ ...td, color: 'var(--accent)', fontWeight: 700 }}>{r.amount}</td>
                <td style={td}>{r.active ? '✅' : '❌'}</td>
                <td style={td}>
                  <button onClick={() => toggle(r.id, !r.active)} style={smallBtn}>
                    {r.active ? 'Off' : 'On'}
                  </button>{' '}
                  <button onClick={() => remove(r.id)} style={{ ...smallBtn, background: 'var(--danger)', color: 'var(--on-accent)' }}>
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
  padding: 10, fontSize: 14, background: 'var(--bg-deep)', color: 'var(--text)',
  border: '1px solid var(--border)', borderRadius: 9, outline: 'none',
};
const btnPrimary: CSSProperties = {
  padding: '10px 18px', fontSize: 14, fontWeight: 700,
  background: 'linear-gradient(90deg, var(--accent), var(--violet))', color: 'var(--accent-text)',
  border: 'none', borderRadius: 9, cursor: 'pointer',
  boxShadow: '0 4px 16px rgba(34,211,238,0.3)',
};
const smallBtn: CSSProperties = {
  padding: '6px 10px', fontSize: 12, fontWeight: 600,
  background: 'var(--accent)', color: 'var(--on-accent)', border: 'none', borderRadius: 6, cursor: 'pointer',
};