import { useEffect, useState, type CSSProperties } from 'react';
import { api } from '../api';
import { cardStyle, HeatMap, MiniBarChart, AreaChart } from '../components/charts';

const WEEKDAY_LABELS = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];

export function AnalyticsTab() {
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    api('/api/admin/analytics').then(setData).catch((e: any) => setErr(e.message || 'Ошибка загрузки'));
  }, []);

  if (err) return <div style={{ color: 'var(--danger)' }}>Ошибка: {err}</div>;
  if (!data) return <div style={{ opacity: 0.6 }}>Загрузка аналитики…</div>;

  const totals = data.totals || {};
  const heatmap: number[][] = data.heatmap || [];
  const hourTotals: number[] = data.hourTotals || [];
  const peakHours: any[] = data.peakHours || [];
  const weekdayTotals: any[] = data.weekdayTotals || [];
  const popularGames: any[] = data.popularGames || [];
  const matchesPerDay: any[] = data.matchesPerDay || [];
  const newUsersPerWeek: any[] = data.newUsersPerWeek || [];

  const maxWeekday = Math.max(1, ...weekdayTotals.map((w: any) => w.count));
  const maxMatchesPerDay = Math.max(1, ...popularGames.map((g: any) => g.matches));

  return (
    <div>
      <div style={{ marginBottom: 22 }}>
        <div style={{ fontSize: 26, fontWeight: 800 }}>Аналитика</div>
        <div style={{ fontSize: 14, opacity: 0.6 }}>Игровая активность за последние 30 дней и динамика роста</div>
      </div>

      {/* Итоги */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 16, marginBottom: 18 }}>
        <StatBox label="Матчей за 30 дней" value={totals.matches30d ?? 0} color="var(--accent)" />
        <StatBox label="Средняя длительность" value={`${totals.avgDurationMin ?? 0} мин`} color="var(--violet-light)" />
        <StatBox label="Завершено матчей" value={totals.finished30d ?? 0} color="var(--ok)" />
        <StatBox label="Активных за 7 дней" value={totals.activePlayers7d ?? 0} color="var(--orange)" />
      </div>

      {/* Тепловая карта + пиковые часы + любимые дни */}
      {/* Ряд переносится: на узком содержимом теплокарта занимает всю строку */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, marginBottom: 18 }}>
        <div style={{ ...cardStyle, flex: '2 1 600px', minWidth: 0 }}>
          <div style={cardHead}>Тепловая карта активности (день недели × час)</div>
          <HeatMap
            matrix={heatmap}
            rowLabels={data.weekdayLabels || WEEKDAY_LABELS}
            colLabels={Array.from({ length: 24 }, (_, h) => String(h))}
          />
        </div>

        <div style={{ ...cardStyle, flex: '1 1 240px', minWidth: 0 }}>
          <div style={cardHead}>Пиковые часы</div>
          {peakHours.length === 0 && <div style={emptyStyle}>Нет данных</div>}
          {peakHours.map((p: any, i: number) => (
            <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '7px 0', borderBottom: '1px solid var(--surface-2)', fontSize: 14 }}>
              <span style={{ fontWeight: 700, color: 'var(--accent)' }}>{String(p.hour).padStart(2, '0')}:00</span>
              <span style={{ opacity: 0.7 }}>{p.count} матчей</span>
            </div>
          ))}
        </div>

        <div style={{ ...cardStyle, flex: '1 1 240px', minWidth: 0 }}>
          <div style={cardHead}>Любимые дни недели</div>
          {weekdayTotals.length === 0 && <div style={emptyStyle}>Нет данных</div>}
          {weekdayTotals.map((w: any, i: number) => (
            <div key={i} style={{ marginBottom: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
                <span style={{ fontWeight: 600 }}>{w.weekday}</span>
                <span style={{ opacity: 0.7 }}>{w.count}</span>
              </div>
              <div style={{ height: 8, background: 'var(--bg-deep)', borderRadius: 4, overflow: 'hidden' }}>
                <div style={{
                  width: `${Math.round((w.count / maxWeekday) * 100)}%`, height: '100%',
                  background: 'linear-gradient(90deg, var(--accent), var(--violet))',
                  boxShadow: '0 0 8px rgba(34,211,238,0.6)',
                }} />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Популярные игры */}
      <div style={{ ...cardStyle, marginBottom: 18 }}>
        <div style={cardHead}>Популярные игры</div>
        {popularGames.length === 0 && <div style={emptyStyle}>Нет данных за последние 30 дней</div>}
        {popularGames.map((g: any) => (
          <div key={g.gameModuleId} style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '10px 0', borderBottom: '1px solid var(--surface-2)', flexWrap: 'wrap' }}>
            <div style={{ minWidth: 220, flex: '1 1 220px' }}>
              <div style={{ fontSize: 14, fontWeight: 700 }}>{g.gameName}</div>
              <div style={{ fontSize: 12, opacity: 0.6 }}><code>{g.gameModuleId}</code></div>
            </div>
            <div style={{ flex: '2 1 260px', minWidth: 260 }}>
              <div style={{ height: 8, background: 'var(--bg-deep)', borderRadius: 4, overflow: 'hidden' }}>
                <div style={{
                  width: `${Math.round((g.matches / maxMatchesPerDay) * 100)}%`, height: '100%',
                  background: 'linear-gradient(90deg, var(--accent), var(--violet))',
                  boxShadow: '0 0 8px rgba(34,211,238,0.6)',
                }} />
              </div>
            </div>
            <div style={{ display: 'flex', gap: 18, minWidth: 280 }}>
              <Metric label="матчей" value={g.matches} color="var(--accent)" />
              <Metric label="средняя длит." value={`${g.avgDurationMin} мин`} color="var(--violet-light)" />
              <Metric label="сред. игроков" value={g.avgPlayers} color="var(--ok)" />
            </div>
          </div>
        ))}
      </div>

      {/* Графики */}
      <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: 16 }}>
        <div style={cardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
            <div style={cardHeadNoMargin}>Матчи по дням</div>
            <div style={{ fontSize: 12, color: 'var(--accent)' }}>{matchesPerDay.length} дней</div>
          </div>
          <AreaChart data={matchesPerDay.map((d: any) => d.count)} color="var(--accent)" height={170} />
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6, fontSize: 12, opacity: 0.6 }}>
            <span>{matchesPerDay[0]?.day || ''}</span>
            <span>пик: {Math.max(0, ...matchesPerDay.map((d: any) => d.count))}</span>
            <span>{matchesPerDay[matchesPerDay.length - 1]?.day || ''}</span>
          </div>
        </div>

        <div style={cardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
            <div style={cardHeadNoMargin}>Новые игроки по неделям</div>
            <div style={{ fontSize: 12, color: 'var(--violet-light)' }}>{newUsersPerWeek.length} недель</div>
          </div>
          <MiniBarChart
            data={newUsersPerWeek.map((w: any) => w.count)}
            labels={newUsersPerWeek.map((w: any) => formatDateShort(w.week))}
            color="var(--violet-light)"
            height={150}
          />
        </div>
      </div>
    </div>
  );
}

function StatBox({ label, value, color }: { label: string; value: any; color: string }) {
  return (
    <div style={cardStyle}>
      <div style={{ fontSize: 12, opacity: 0.65, marginBottom: 8 }}>{label}</div>
      <div style={{ fontSize: 30, fontWeight: 800, color }}>{value}</div>
    </div>
  );
}

function Metric({ label, value, color }: { label: string; value: any; color: string }) {
  return (
    <div>
      <div style={{ fontSize: 16, fontWeight: 800, color }}>{value}</div>
      <div style={{ fontSize: 12, opacity: 0.55 }}>{label}</div>
    </div>
  );
}

function formatDateShort(iso: string): string {
  if (!iso) return '';
  const [, m, d] = iso.split('-');
  return `${d}.${m}`;
}

const cardHead: CSSProperties = { fontSize: 14, fontWeight: 700, marginBottom: 14 };
const cardHeadNoMargin: CSSProperties = { fontSize: 14, fontWeight: 700 };
const emptyStyle: CSSProperties = { opacity: 0.6, fontSize: 14 };
