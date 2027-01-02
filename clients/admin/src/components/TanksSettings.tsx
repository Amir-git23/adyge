import { useEffect, useState, type CSSProperties } from 'react';
import { api } from '../api';
import { toast } from './Toast';
import { MapPicker } from './TankCatalogCards';
import { MAPS, GAME_MODES } from '../../../../games/tanks/engine';
import { mapSummary } from '../../../../shared/src/tanks/mapPreview';

// ─── «Танки»: настройки комнаты (создание и лобби) ───────────────────────────────
// Те же ключи, что читает mergeSettings в games/tanks/engine.ts.

export const TANKS_FORM_DEFAULTS = { mode: 'ffa', durationS: 180, upgrades: 'full', powerups: true, mapId: 0, weather: 'auto', gameMode: 'deathmatch', bots: 0, artillery: 'rare' };
const ARTILLERY_NAMES: Record<string, string> = { off: 'Выкл', rare: 'Редко — 2 зоны раз в 32 с', often: 'Часто — 4 зоны раз в 20 с' };
const MODE_NAME: Record<string, string> = Object.fromEntries(GAME_MODES.map(g => [g.id, g.name]));
const WEATHER_NAMES: Record<string, string> = { auto: 'Как на карте', clear: 'Ясно', rain: 'Дождь (скольжение)', fog: 'Туман (дальность −18 %)', night: 'Ночь (турели видят ближе)', snow: 'Снег (ход −10 %)' };
export const TANK_MAPS = MAPS.map(m => m.name);

const inp: CSSProperties = {
  width: '100%', padding: '8px 10px', fontSize: 14, background: 'var(--bg-deep)', color: 'var(--text)',
  border: '1px solid var(--border)', borderRadius: 8, outline: 'none',
};

export function TanksSettingsFields({ form, set }: { form: Record<string, any>; set: (k: string, v: any) => void }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
      <label style={{ fontSize: 13, fontWeight: 700 }}>Режим
        <select value={form.mode} onChange={e => set('mode', e.target.value)} style={inp}>
          <option value="ffa">Каждый за себя (2–8 игроков)</option>
          <option value="teams">Команды (чётное число игроков)</option>
        </select>
      </label>
      <label style={{ fontSize: 13, fontWeight: 700 }}>Режим боя
        <select value={form.gameMode || 'deathmatch'} onChange={e => set('gameMode', e.target.value)} style={inp}>
          {GAME_MODES.map(g => <option key={g.id} value={g.id}>{g.name}{g.players ? ` (${g.players})` : ''}</option>)}
        </select>
        <span style={{ fontWeight: 500, opacity: 0.65, fontSize: 12 }}>{GAME_MODES.find(g => g.id === (form.gameMode || 'deathmatch'))?.hint}{form.gameMode === 'blitz' ? ' — длительность игнорируется' : ''}</span>
      </label>
      <label style={{ fontSize: 13, fontWeight: 700 }}>Длительность боя: {form.durationS} с
        <input type="range" min={30} max={600} step={15} value={form.durationS} onChange={e => set('durationS', +e.target.value)} style={{ width: '100%', accentColor: 'var(--accent)' }} />
      </label>
      <label style={{ fontSize: 13, fontWeight: 700 }}>Улучшения гаража
        <select value={form.upgrades} onChange={e => set('upgrades', e.target.value)} style={inp}>
          <option value="full">Учитывать полностью</option>
          <option value="cap2">Не выше 2-го уровня</option>
          <option value="off">Только навык — без улучшений (для турниров)</option>
        </select>
      </label>
      <div style={{ fontSize: 13, fontWeight: 700, gridColumn: '1 / -1' }}>
        Карта <span style={{ fontWeight: 500, opacity: 0.6 }}>— так её увидят игроки до боя</span>
        <div style={{ marginTop: 6 }}>
          <MapPicker value={Number(form.mapId) || 0} onChange={v => set('mapId', v)} mode={form.mode} />
        </div>
        <div style={{ fontSize: 12, fontWeight: 500, opacity: 0.65, marginTop: 4 }}>{mapSummary(Number(form.mapId) || 0).hint}</div>
      </div>
      <label style={{ fontSize: 13, fontWeight: 700 }}>Погода
        <select value={form.weather || 'auto'} onChange={e => set('weather', e.target.value)} style={inp}>
          {Object.keys(WEATHER_NAMES).map(w => <option key={w} value={w}>{WEATHER_NAMES[w]}</option>)}
        </select>
      </label>
      <label style={{ fontSize: 13, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8, paddingTop: 22 }}>
        <input type="checkbox" checked={!!form.powerups} onChange={e => set('powerups', e.target.checked)} /> Бонусы на поле (аптечка, ускорение, мины, дым, бронебойные и фугасные снаряды, ярость)
      </label>
      <label style={{ fontSize: 13, fontWeight: 700 }}>🤖 Боты в бою
        <select value={String(form.bots ?? 0)} onChange={e => set('bots', +e.target.value)} style={inp}>
          {[0, 1, 2, 3, 4, 5, 6].map(n => <option key={n} value={n}>{n === 0 ? 'Нет — только игроки' : `${n} ${n === 1 ? 'бот' : n < 5 ? 'бота' : 'ботов'}`}</option>)}
        </select>
        <span style={{ fontWeight: 500, opacity: 0.65, fontSize: 12 }}>Серверные машины без телефона: заполняют арену, если игроков мало. В командах добирают меньшую сторону; считать их за противников в наградах не будем.</span>
      </label>
      <label style={{ fontSize: 13, fontWeight: 700 }}>💣 Миномётный обстрел
        <select value={form.artillery || 'off'} onChange={e => set('artillery', e.target.value)} style={inp}>
          {Object.keys(ARTILLERY_NAMES).map(a => <option key={a} value={a}>{ARTILLERY_NAMES[a]}</option>)}
        </select>
        <span style={{ fontWeight: 500, opacity: 0.65, fontSize: 12 }}>По арене бьёт миномёт: зоны отмечаются за 2,5 с — успейте уйти. Заставляет двигаться и разбивает ящики.</span>
      </label>
    </div>
  );
}

export function tanksSummary(f: Record<string, any>): string {
  return [
    f.mode === 'teams' ? 'команды' : 'каждый за себя',
    MODE_NAME[f.gameMode || 'deathmatch'] || 'перестрелка',
    `${f.gameMode === 'blitz' ? 60 : f.durationS} с`,
    f.upgrades === 'off' ? 'только навык' : f.upgrades === 'cap2' ? 'улучшения ≤ 2 ур.' : 'с улучшениями',
    TANK_MAPS[f.mapId] || TANK_MAPS[0],
    WEATHER_NAMES[f.weather || 'auto'] ? (f.weather && f.weather !== 'auto' ? WEATHER_NAMES[f.weather].replace(/ \(.*\)/, '').toLowerCase() : 'погода по карте') : 'погода по карте',
    f.powerups ? 'с бонусами' : 'без бонусов',
    ...(Number(f.bots) > 0 ? [`🤖 ботов: ${Number(f.bots)}`] : []),
    ...(f.artillery && f.artillery !== 'off' ? [`💣 обстрел: ${f.artillery === 'often' ? 'часто' : 'редко'}`] : []),
  ].join(' · ');
}

/** Настройки уже созданной комнаты (лобби): сохраняются PATCH /api/admin/rooms/:id/settings */
export function TanksRoomSettings({ room, onSaved }: { room: any; onSaved: () => void }) {
  const [form, setForm] = useState<Record<string, any>>({ ...TANKS_FORM_DEFAULTS, ...(room.settings || {}) });
  const [busy, setBusy] = useState(false);
  useEffect(() => { setForm({ ...TANKS_FORM_DEFAULTS, ...(room.settings || {}) }); }, [room.id, room.settings]);
  const set = (k: string, v: any) => setForm(f => ({ ...f, [k]: v }));
  async function save() {
    setBusy(true);
    try {
      await api(`/api/admin/rooms/${room.id}/settings`, { method: 'PATCH', body: JSON.stringify({ settings: form }) });
      toast('Настройки танков сохранены');
      onSaved();
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  }
  return (
    <div>
      <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 12 }}>🪖 Танки — настройки комнаты</div>
      <TanksSettingsFields form={form} set={set} />
      <div style={{ display: 'flex', gap: 10, marginTop: 14, alignItems: 'center' }}>
        <button type="button" className="btn-logout" onClick={save} disabled={busy}>{busy ? 'Сохранение…' : 'Сохранить'}</button>
        <span style={{ fontSize: 12, opacity: 0.7 }}>Итог: {tanksSummary(form)}</span>
      </div>
      <div style={{ marginTop: 10, fontSize: 12, opacity: 0.65 }}>
        Матч идёт 50 раз в секунду на сервере, изменения управления применяются сразу: телефоны шлют только намерение (вектор хода, угол прицела, «огонь», способность, мина, дым, тип снаряда), урон и скорость считает сервер.
        Возрождение — 3 с, защита после возрождения — 2,5 с (выстрел снимает её). Зоны поражения: лоб ×0,8, борт ×1,15, корма ×1,4.
        Турели на карте нейтральные: танк, постоявший рядом 2,5 с, захватывает их (в командах — на команду); разрушенная турель возрождается через 18 с.
        Таран: урон от относительной скорости × массы — тяжёлые бьют лёгких. Последняя минута — убийства ×2, при равенстве — внезапная смерть (+30 с, решает первый фраг).
        Режимы боя: «Контроль точки» (очко за секунду владения), «Последний герой» (без возрождения), «Гонка вооружений» (фраг пересаживает на следующую машину, победа — фраг на «Громе»), «Блиц» (60 с), «Дуэль» (1×1).
      </div>
    </div>
  );
}
