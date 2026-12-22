import { useEffect, useState, type CSSProperties } from 'react';
import { api } from '../api';

const AUL_DEFAULTS = {
  revealSeconds: 30,
  stageSeconds: 20,
  morningSeconds: 15,
  daySeconds: 120,
  votingSeconds: 30,
  voteResultSeconds: 15,
  mafiaCount: 1,
  doctorCount: 1,
  commissarCount: 1,
  mistressCount: 1,
  tamadaCount: 0,
  voiceEnabled: true,
};

const AUL_PRESETS: Array<{ id: string; name: string; desc: string; settings: any }> = [
  {
    id: 'fast', name: '⚡ Быстрая (вечерняя)',
    desc: 'Короткие фазы, 2 чужака, ходы по 15с',
    settings: { revealSeconds: 20, stageSeconds: 15, morningSeconds: 10, daySeconds: 60, votingSeconds: 20, voteResultSeconds: 8, mafiaCount: 2, doctorCount: 1, commissarCount: 1, mistressCount: 0, tamadaCount: 0, voiceEnabled: true },
  },
  {
    id: 'standard', name: '🏔 Стандарт',
    desc: 'Классический баланс: 1 чужак, все роли',
    settings: { revealSeconds: 30, stageSeconds: 20, morningSeconds: 15, daySeconds: 120, votingSeconds: 30, voteResultSeconds: 15, mafiaCount: 1, doctorCount: 1, commissarCount: 1, mistressCount: 1, tamadaCount: 0, voiceEnabled: true },
  },
  {
    id: 'classic', name: '🎭 Классика',
    desc: 'Медленный темп, долгие обсуждения',
    settings: { revealSeconds: 40, stageSeconds: 25, morningSeconds: 20, daySeconds: 180, votingSeconds: 45, voteResultSeconds: 15, mafiaCount: 1, doctorCount: 1, commissarCount: 1, mistressCount: 1, tamadaCount: 0, voiceEnabled: true },
  },
  {
    id: 'hardcore', name: '🔥 Хардкор',
    desc: 'Много чужаков, ходы по 12с',
    settings: { revealSeconds: 20, stageSeconds: 12, morningSeconds: 8, daySeconds: 45, votingSeconds: 15, voteResultSeconds: 6, mafiaCount: 2, doctorCount: 1, commissarCount: 1, mistressCount: 1, tamadaCount: 0, voiceEnabled: true },
  },
  {
    id: 'big', name: '🎩 Большая компания (10+)',
    desc: 'Для полного стола: 3 чужака и тхамада с двойным голосом',
    settings: { revealSeconds: 35, stageSeconds: 20, morningSeconds: 15, daySeconds: 150, votingSeconds: 40, voteResultSeconds: 15, mafiaCount: 3, doctorCount: 1, commissarCount: 1, mistressCount: 1, tamadaCount: 1, voiceEnabled: true },
  },
];

export function RoomsTab() {
  const [rooms, setRooms] = useState<any[]>([]);
  const [modules, setModules] = useState<any[]>([]);
  const [selModule, setSelModule] = useState('');
  const [modRoomId, setModRoomId] = useState<number | null>(null);
  const [settingsRoomId, setSettingsRoomId] = useState<number | null>(null);

  async function loadAll() {
    const [r, m] = await Promise.all([api('/api/admin/rooms'), api('/api/admin/modules')]);
    setRooms(r.rooms.filter(Boolean));
    setModules(m.modules);
    if (m.modules.length && !selModule) setSelModule(m.modules[0].id);
  }
  useEffect(() => { loadAll(); }, []);

  async function createRoom() {
    if (!selModule) return;
    try {
      await api('/api/admin/rooms', { method: 'POST', body: JSON.stringify({ gameModuleId: selModule, settings: {} }) });
      await loadAll();
    } catch (e: any) { alert(e.message); }
  }
  async function makeActive(id: number) {
    await api(`/api/admin/rooms/${id}/active`, { method: 'POST' });
    loadAll();
  }
  async function startMatch(id: number) {
    try {
      await api(`/api/admin/rooms/${id}/start`, { method: 'POST' });
      loadAll();
    } catch (e: any) { alert(e.message); }
  }
  async function closeRoom(id: number) {
    if (!confirm('Закрыть комнату?')) return;
    await api(`/api/admin/rooms/${id}/close`, { method: 'POST' });
    loadAll();
  }
  async function restartRoom(id: number) {
    if (!confirm('Начать новый раунд в этой комнате? Игроки останутся, игра начнётся заново из лобби.')) return;
    try {
      await api(`/api/admin/rooms/${id}/restart`, { method: 'POST' });
      await loadAll();
    } catch (e: any) { alert(e.message); }
  }

  return (
    <div>
      <h1 style={{ fontSize: 26, marginBottom: 16 }}>Комнаты и игры</h1>
      <div style={{ display: 'flex', gap: 8, marginBottom: 20, alignItems: 'center', flexWrap: 'wrap' }}>
        <span style={{ opacity: 0.7 }}>Игра:</span>
        <select value={selModule} onChange={e => setSelModule(e.target.value)}
          style={{ padding: 10, background: '#0b0d12', color: '#e8e6e1', border: '1px solid #2a3042', borderRadius: 8 }}>
          {modules.map(m => <option key={m.id} value={m.id}>{m.name} (v{m.version}, {m.min_players}-{m.max_players})</option>)}
        </select>
        <button onClick={createRoom} disabled={!selModule} style={btn}>Создать комнату</button>
      </div>

      <div style={cardStyle}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={theadRow}>
              <th style={th}>ID</th><th style={th}>Код</th><th style={th}>Игра</th><th style={th}>Статус</th><th style={th}>Игроков</th><th style={th}>Активна</th><th style={th}>Действия</th>
            </tr>
          </thead>
          <tbody>
            {rooms.map(r => (
              <FragmentRow
                key={r.id}
                room={r}
                onMakeActive={() => makeActive(r.id)}
                onStart={() => startMatch(r.id)}
                onClose={() => closeRoom(r.id)}
                onRestart={() => restartRoom(r.id)}
                onModerators={() => setModRoomId(modRoomId === r.id ? null : r.id)}
                onSettings={() => setSettingsRoomId(settingsRoomId === r.id ? null : r.id)}
                expandedMods={modRoomId === r.id}
                expandedSettings={settingsRoomId === r.id}
                onReload={loadAll}
              />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function FragmentRow({
  room: r, onMakeActive, onStart, onClose, onRestart, onModerators, onSettings,
  expandedMods, expandedSettings, onReload,
}: any) {
  return (
    <>
      <tr style={tbodyRow}>
        <td style={td}>{r.id}</td>
        <td style={{ ...td, fontFamily: 'monospace', letterSpacing: 2 }}>{r.joinCode}</td>
        <td style={td}>{r.gameName}</td>
        <td style={td}>{r.status}</td>
        <td style={td}>{r.players.length}</td>
        <td style={td}>{r.isActive ? '✅' : ''}</td>
        <td style={td}>
          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
            {!r.isActive && r.status !== 'closed' && (
              <button onClick={onMakeActive} style={smallBtn}>На ТВ</button>
            )}
            {r.status === 'lobby' && (
              <>
                <button onClick={onStart} style={{ ...smallBtn, background: '#4ade80' }}>Старт</button>
                <button onClick={onSettings} style={{ ...smallBtn, background: '#a855f7', color: '#fff' }}>
                  ⚙ Настройки
                </button>
              </>
            )}
            {r.status !== 'closed' && (
              <>
                <button onClick={onModerators} style={{ ...smallBtn, background: '#7c3aed', color: '#fff' }}>
                  Модераторы
                </button>
                <button onClick={onClose} style={{ ...smallBtn, background: '#f87171' }}>Закрыть</button>
              </>
            )}
            {r.status === 'finished' && (
              <button onClick={onRestart} style={{ ...smallBtn, background: '#4ade80' }}>
                🔄 Рестарт в лобби
              </button>
            )}
          </div>
        </td>
      </tr>
      {expandedMods && (
        <tr>
          <td colSpan={7} style={{ background: '#131722', padding: 16 }}>
            <ModeratorsPanel room={r} />
          </td>
        </tr>
      )}
      {expandedSettings && (
        <tr>
          <td colSpan={7} style={{ background: '#131722', padding: 16 }}>
            <RoomSettingsPanel room={r} onSaved={onReload} />
          </td>
        </tr>
      )}
    </>
  );
}

function RoomSettingsPanel({ room, onSaved }: { room: any; onSaved: () => void }) {
  const isAul = room.gameModuleId === 'mountain_aul';
  const [form, setForm] = useState<any>(() => ({ ...AUL_DEFAULTS, ...(room.settings || {}) }));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setForm({ ...AUL_DEFAULTS, ...(room.settings || {}) });
  }, [room.id, room.settings]);

  function set(k: string, v: any) {
    setForm((f: any) => ({ ...f, [k]: v }));
  }

  async function save() {
    setBusy(true);
    try {
      await api(`/api/admin/rooms/${room.id}/settings`, {
        method: 'PATCH',
        body: JSON.stringify({ settings: form }),
      });
      onSaved();
    } catch (e: any) { alert(e.message); }
    finally { setBusy(false); }
  }

  if (!isAul) {
    return (
      <div style={{ fontSize: 13, opacity: 0.7 }}>
        Для этой игры специализированных настроек нет. Настройки можно задать JSON-ом при создании.
      </div>
    );
  }

  const playersCount = room.players.length;
  const preview = (() => {
    const n = playersCount;
    let mafia = Math.max(1, Math.min(form.mafiaCount, Math.floor((n - 1) / 2)));
    let doctor = n >= 5 ? form.doctorCount : 0;
    let commissar = n >= 5 ? form.commissarCount : 0;
    let mistress = n >= 6 ? form.mistressCount : 0;
    let tamada = n >= 7 ? form.tamadaCount : 0;
    while (mafia + doctor + commissar + mistress + tamada >= n && (doctor + commissar + mistress + tamada) > 0) {
      if (tamada > 0) tamada--;
      else if (mistress > 0) mistress--;
      else if (commissar > 0) commissar--;
      else if (doctor > 0) doctor--;
      else break;
    }
    const civilians = Math.max(0, n - mafia - doctor - commissar - mistress - tamada);
    return { mafia, doctor, commissar, mistress, tamada, civilians };
  })();

  return (
    <div>
      <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 12 }}>
        ⚙ Настройки «Тайна горного аула» · комната #{room.id} ({room.joinCode})
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
        {AUL_PRESETS.map(p => (
          <button key={p.id}
            onClick={() => setForm({ ...AUL_DEFAULTS, ...p.settings })}
            title={p.desc}
            style={{ ...smallBtn, background: '#1e2648', color: '#e8ecf5', border: '1px solid #22d3ee55' }}>
            {p.name}
          </button>
        ))}
        <button
          onClick={() => setForm({ ...AUL_DEFAULTS })}
          title='Вернуть значения по умолчанию'
          style={{ ...smallBtn, background: '#2a2a2a', color: '#e8ecf5', border: '1px solid #666' }}>
          ↺ Сброс
        </button>
      </div>

      {/* ===== Секция: раздача ролей ===== */}
      <div style={{ ...sectionStyle }}>
        <div style={sectionTitleStyle}>🎭 Раздача ролей</div>
        <div style={sectionHintStyle}>
          Игроки видят закрытую карту на телефоне. Карта переворачивается по нажатию, после чего
          игрок жмёт «Ознакомился». Игра начнётся, когда ознакомятся все. Если время истечёт — стартуем без отставших.
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
          <NumField label="Ознакомление с ролями (сек)" value={form.revealSeconds} min={10} max={120} onChange={v => set('revealSeconds', v)} />
        </div>
      </div>

      {/* ===== Секция: ночь по ролям ===== */}
      <div style={{ ...sectionStyle }}>
        <div style={sectionTitleStyle}>🌙 Ночь — ходы по очереди</div>
        <div style={sectionHintStyle}>
          Ночь идёт по стадиям: чужаки → лекарь → следопыт → заговорщик. Роль делает выбор —
          и игра сразу переходит к следующей стадии, без ожидания таймера. Если время стадии истечёт,
          идём дальше без отставшего. Ночь ≈ количество активных ролей × {form.stageSeconds}с.
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
          <NumField label="Ход одной роли (сек)" value={form.stageSeconds} min={10} max={60} onChange={v => set('stageSeconds', v)} />
          <NumField label="Утро — новости (сек)" value={form.morningSeconds} min={5} max={60} onChange={v => set('morningSeconds', v)} />
        </div>
      </div>

      {/* ===== Секция: день и голосование ===== */}
      <div style={{ ...sectionStyle }}>
        <div style={sectionTitleStyle}>💬 День и голосование</div>
        <div style={sectionHintStyle}>
          В последние 10 секунд голосования ТВ называет имена тех, кто ещё не проголосовал.
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
          <NumField label="День — обсуждение (сек)" value={form.daySeconds} min={30} max={600} onChange={v => set('daySeconds', v)} />
          <NumField label="Голосование (сек)" value={form.votingSeconds} min={10} max={180} onChange={v => set('votingSeconds', v)} />
          <NumField label="Итог голосования (сек)" value={form.voteResultSeconds} min={5} max={60} onChange={v => set('voteResultSeconds', v)} />
        </div>
      </div>

      {/* ===== Секция: состав ролей ===== */}
      <div style={{ ...sectionStyle }}>
        <div style={sectionTitleStyle}>👥 Состав ролей</div>
        <div style={sectionHintStyle}>
          Роли выдаются случайно. Следопыт и лекарь появляются от 5 игроков, заговорщик — от 6, тхамада — от 7.
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
          <NumField label="🌑 Чужаков (мафия)" value={form.mafiaCount} min={1} max={5} onChange={v => set('mafiaCount', v)} />
          <NumField label="💊 Лекарей" value={form.doctorCount} min={0} max={2} onChange={v => set('doctorCount', v)} />
          <NumField label="🔍 Следопытов" value={form.commissarCount} min={0} max={2} onChange={v => set('commissarCount', v)} />
          <NumField label="🎭 Заговорщиков" value={form.mistressCount} min={0} max={1} onChange={v => set('mistressCount', v)} />
          <NumField label="🎩 Тхамада (двойной голос)" value={form.tamadaCount} min={0} max={1} onChange={v => set('tamadaCount', v)} />
        </div>
      </div>

      {/* ===== Секция: эффекты ===== */}
      <div style={{ ...sectionStyle }}>
        <div style={sectionTitleStyle}>🔊 Озвучка на ТВ</div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
          <input type="checkbox" checked={!!form.voiceEnabled} onChange={e => set('voiceEnabled', e.target.checked)} />
          Ведущий озвучивает фразы, ходы ролей и обратный отсчёт «10…1» голосом
        </label>
      </div>

      <div style={{ padding: 10, background: '#0a0e1f', borderRadius: 8, marginBottom: 12, fontSize: 12, opacity: 0.85 }}>
        Предпросмотр при {playersCount} игроках:
        🌑 Чужаков: <b>{preview.mafia}</b> · 🔍 Следопыт: <b>{preview.commissar}</b> · 💊 Лекарь: <b>{preview.doctor}</b> · 🎭 Заговорщик: <b>{preview.mistress}</b>{preview.tamada > 0 && <> · 🎩 Тхамада: <b>{preview.tamada}</b></>} · 🏔 Горцев: <b>{preview.civilians}</b>
      </div>

      <button onClick={save} disabled={busy} style={btn}>
        {busy ? '…' : 'Сохранить настройки'}
      </button>
    </div>
  );
}

const sectionStyle: CSSProperties = {
  border: '1px solid #242b52',
  borderRadius: 10,
  padding: 12,
  marginBottom: 12,
  background: '#0c1128',
};

const sectionTitleStyle: CSSProperties = {
  fontSize: 14,
  fontWeight: 700,
  marginBottom: 6,
  color: '#8ab4ff',
};

const sectionHintStyle: CSSProperties = {
  fontSize: 11,
  opacity: 0.65,
  marginBottom: 10,
  lineHeight: 1.5,
};

function NumField({ label, value, min, max, onChange }: any) {
  return (
    <div>
      <label style={{ display: 'block', fontSize: 11, opacity: 0.6, marginBottom: 4 }}>{label}</label>
      <input
        type="number"
        min={min}
        max={max}
        value={value}
        onChange={e => {
          const n = parseInt(e.target.value, 10);
          onChange(Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : min);
        }}
        style={{ width: '100%', padding: 8, fontSize: 13, background: '#0a0e1f', color: '#e8ecf5', border: '1px solid #242b52', borderRadius: 8, outline: 'none' }}
      />
    </div>
  );
}

function ModeratorsPanel({ room }: { room: any }) {
  const [mods, setMods] = useState<any[]>([]);
  const [selUser, setSelUser] = useState('');
  const [mode, setMode] = useState('player_mod');

  async function load() {
    const d = await api(`/api/admin/room-moderators/${room.id}`);
    setMods(d.moderators || []);
  }
  useEffect(() => { load(); }, [room.id]);

  async function assign() {
    if (!selUser) return;
    try {
      await api(`/api/admin/room-moderators/${room.id}`, {
        method: 'POST',
        body: JSON.stringify({ userId: parseInt(selUser, 10), mode }),
      });
      setSelUser('');
      await load();
    } catch (e: any) { alert(e.message); }
  }

  async function remove(userId: number) {
    await api(`/api/admin/room-moderators/${room.id}/${userId}`, { method: 'DELETE' });
    await load();
  }

  return (
    <div>
      <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>
        Модераторы комнаты #{room.id} ({room.joinCode})
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 12, flexWrap: 'wrap' }}>
        <select value={selUser} onChange={e => setSelUser(e.target.value)} style={inp(220)}>
          <option value="">— выбрать игрока —</option>
          {room.players.map((p: any) => (
            <option key={p.userId} value={p.userId}>
              {p.nickname} {p.isModerator ? `(уже ${p.moderatorMode})` : ''}
            </option>
          ))}
        </select>
        <select value={mode} onChange={e => setMode(e.target.value)} style={inp(180)}>
          <option value="player_mod">player_mod</option>
          <option value="observer_mod">observer_mod</option>
          <option value="host">host</option>
        </select>
        <button onClick={assign} disabled={!selUser} style={smallBtn}>Назначить</button>
      </div>

      {mods.length === 0 && <div style={{ opacity: 0.6, fontSize: 13 }}>Модераторов нет</div>}
      {mods.map(m => (
        <div key={m.userId} style={{
          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          padding: '6px 0', borderBottom: '1px solid #2a3042', fontSize: 13,
        }}>
          <span>{m.nickname} <span style={{ opacity: 0.6 }}>#{m.userId}</span> · <b style={{ color: '#facc15' }}>{m.mode}</b></span>
          <button onClick={() => remove(m.userId)} style={{ ...smallBtn, background: '#f87171' }}>Снять</button>
        </div>
      ))}
    </div>
  );
}

const inp = (w: number): CSSProperties => ({
  padding: 10, fontSize: 13, background: '#0b0d12', color: '#e8e6e1',
  border: '1px solid #2a3042', borderRadius: 8, outline: 'none', width: w,
});
const cardStyle: CSSProperties = {
  background: 'linear-gradient(145deg, #12172e 0%, #0d1124 100%)',
  border: '1px solid #1f2544', borderRadius: 18, padding: 18,
};
const theadRow: CSSProperties = { textAlign: 'left', opacity: 0.6, fontSize: 11 };
const tbodyRow: CSSProperties = { borderTop: '1px solid #1a2040', fontSize: 12 };
const th: CSSProperties = { padding: '8px 10px', fontWeight: 600 };
const td: CSSProperties = { padding: '9px 10px' };
const btn: CSSProperties = {
  padding: '10px 18px', fontSize: 13, fontWeight: 700,
  background: 'linear-gradient(90deg,#22d3ee,#8b5cf6)', color: '#fff',
  border: 'none', borderRadius: 9, cursor: 'pointer',
};
const smallBtn: CSSProperties = {
  padding: '6px 10px', fontSize: 11, fontWeight: 700,
  background: '#22d3ee', color: '#070912', border: 'none', borderRadius: 6, cursor: 'pointer',
};