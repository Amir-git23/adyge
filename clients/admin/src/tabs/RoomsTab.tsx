import { useEffect, useState, type CSSProperties } from 'react';
import { api } from '../api';
import { TanksSettingsFields, TANKS_FORM_DEFAULTS, tanksSummary, TanksRoomSettings } from '../components/TanksSettings';
import { toast } from '../components/Toast';
import {
  ChessSettingsFields, CHESS_DEFAULTS, chessSettingsFrom, chessRoomLabel, formatTimeControl, isDuelModule, DUEL_GAME_META,
} from '../components/ChessSettings';
import { isAdminMockHash, MOCK_MODULES, MOCK_ROOMS } from '../chessMock';

const AUL_DEFAULTS = {
  revealSeconds: 30,
  stageSeconds: 20,
  morningSeconds: 15,
  speechesEnabled: true,
  speechSeconds: 25,
  daySeconds: 120,
  votingSeconds: 30,
  voteResultSeconds: 15,
  mafiaCount: 1,
  doctorCount: 1,
  commissarCount: 1,
  mistressCount: 1,
  tamadaCount: 0,
  voiceEnabled: true,
  allowAbstain: true,
  doctorSelfHeal: true,
  showDeadRole: true,
  morningRevealSeconds: 6,
  betsEnabled: true,
  betsMinStake: 10,
  betsMaxStake: 200,
  betsPayoutPct: 100,
  voiceRate: 0.9,
  voicePitch: 0.8,
  voiceVolume: 1,
  voiceName: '',
};

const AUL_PRESETS: Array<{ id: string; name: string; desc: string; settings: any }> = [
  {
    id: 'fast', name: '⚡ Быстрая (вечерняя)',
    desc: 'Короткие фазы, 2 альмаста, ходы по 15с',
    settings: { revealSeconds: 20, stageSeconds: 15, morningSeconds: 10, daySeconds: 60, votingSeconds: 20, voteResultSeconds: 8, mafiaCount: 2, doctorCount: 1, commissarCount: 1, mistressCount: 0, tamadaCount: 0, voiceEnabled: true, speechesEnabled: false },
  },
  {
    id: 'standard', name: '🏔 Стандарт',
    desc: 'Классический баланс: 1 альмаст, все роли',
    settings: { revealSeconds: 30, stageSeconds: 20, morningSeconds: 15, daySeconds: 120, votingSeconds: 30, voteResultSeconds: 15, mafiaCount: 1, doctorCount: 1, commissarCount: 1, mistressCount: 1, tamadaCount: 0, voiceEnabled: true },
  },
  {
    id: 'classic', name: '🎭 Классика',
    desc: 'Медленный темп, долгие обсуждения',
    settings: { revealSeconds: 40, stageSeconds: 25, morningSeconds: 20, daySeconds: 180, votingSeconds: 45, voteResultSeconds: 15, mafiaCount: 1, doctorCount: 1, commissarCount: 1, mistressCount: 1, tamadaCount: 0, voiceEnabled: true },
  },
  {
    id: 'hardcore', name: '🔥 Хардкор',
    desc: 'Много альмастов, ходы по 12с',
    settings: { revealSeconds: 20, stageSeconds: 12, morningSeconds: 8, daySeconds: 45, votingSeconds: 15, voteResultSeconds: 6, mafiaCount: 2, doctorCount: 1, commissarCount: 1, mistressCount: 1, tamadaCount: 0, voiceEnabled: true },
  },
  {
    id: 'big', name: '🎩 Большая компания (10+)',
    desc: 'Для полного стола: 3 альмаста и тхамада с двойным голосом',
    settings: { revealSeconds: 35, stageSeconds: 20, morningSeconds: 15, daySeconds: 150, votingSeconds: 40, voteResultSeconds: 15, mafiaCount: 3, doctorCount: 1, commissarCount: 1, mistressCount: 1, tamadaCount: 1, voiceEnabled: true },
  },
  {
    id: 'huge', name: '🏔 Весь аул (20–50)',
    desc: 'Большая компания: 6 альмастов, по 3 лекаря и следопыта, 2 заговорщика и 2 тхамады',
    settings: { revealSeconds: 45, stageSeconds: 18, morningSeconds: 15, daySeconds: 180, votingSeconds: 60, voteResultSeconds: 20, mafiaCount: 6, doctorCount: 3, commissarCount: 3, mistressCount: 2, tamadaCount: 2, voiceEnabled: true },
  },
];

export function RoomsTab() {
  const [rooms, setRooms] = useState<any[]>([]);
  const [modules, setModules] = useState<any[]>([]);
  const [selModule, setSelModule] = useState('');
  const [modRoomId, setModRoomId] = useState<number | null>(null);
  const [settingsRoomId, setSettingsRoomId] = useState<number | null>(null);
  // Настройки шахмат для создаваемой комнаты (ключи — как в контракте §1)
  const [chessForm, setChessForm] = useState<any>(() => ({ ...CHESS_DEFAULTS }));
  const [tanksForm, setTanksForm] = useState<any>(() => ({ ...TANKS_FORM_DEFAULTS }));
  const isTanks = selModule === 'tanks';
  const isDuel = isDuelModule(selModule);
  const duelMeta = isDuel ? DUEL_GAME_META[selModule as 'chess' | 'checkers'] : null;
  const mock = isAdminMockHash();

  async function loadAll() {
    if (mock) {
      // мок без сервера (#rooms-mock): комната шахмат в лобби + комната «аула»
      setRooms(MOCK_ROOMS);
      setModules(MOCK_MODULES);
      if (!selModule) setSelModule(MOCK_MODULES[0].id);
      return;
    }
    const [r, m] = await Promise.all([api('/api/admin/rooms'), api('/api/admin/modules')]);
    setRooms(r.rooms.filter(Boolean));
    setModules(m.modules);
    if (m.modules.length && !selModule) setSelModule(m.modules[0].id);
  }
  useEffect(() => { loadAll(); }, []);

  function selectModule(id: string) {
    setSelModule(id);
    if (isDuelModule(id)) setChessForm({ ...CHESS_DEFAULTS });
  }

  async function createRoom() {
    if (!selModule) return;
    try {
      if (mock) { toast(`Комната «${modules.find(m => m.id === selModule)?.name || selModule}» создана (мок, без сервера)`, 'info'); return; }
      await api('/api/admin/rooms', {
        method: 'POST',
        body: JSON.stringify({ gameModuleId: selModule, settings: isDuel ? { ...chessForm } : isTanks ? { ...tanksForm } : {} }),
      });
      await loadAll();
    } catch (e: any) { toast(e.message, 'error'); }
  }
  async function makeActive(id: number) {
    await api(`/api/admin/rooms/${id}/active`, { method: 'POST' });
    loadAll();
  }
  async function startMatch(id: number) {
    try {
      await api(`/api/admin/rooms/${id}/start`, { method: 'POST' });
      loadAll();
    } catch (e: any) { toast(e.message, 'error'); }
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
    } catch (e: any) { toast(e.message, 'error'); }
  }

  return (
    <div>
      <h1 style={{ fontSize: 26, marginBottom: 16 }}>Комнаты и игры</h1>
      <div style={{ display: 'flex', gap: 8, marginBottom: 20, alignItems: 'center', flexWrap: 'wrap' }}>
        <span style={{ opacity: 0.7 }}>Игра:</span>
        <select value={selModule} onChange={e => selectModule(e.target.value)}
          style={{ padding: 10, background: 'var(--bg-deep)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 8 }}>
          {modules.map(m => <option key={m.id} value={m.id}>{m.name} (v{m.version}, {m.min_players}-{m.max_players})</option>)}
        </select>
        <button onClick={createRoom} disabled={!selModule} style={btn}>Создать комнату</button>
      </div>

      {/* Шахматы и шашки: настройки задаются сразу при создании — контроль, цвет, тай-брейк */}
      {isTanks && (
        <div style={{ ...cardStyle, marginBottom: 20, borderColor: 'color-mix(in srgb, var(--accent) 40%, transparent)' }}>
          <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 12 }}>🪖 Танки — настройки новой комнаты</div>
          <TanksSettingsFields form={tanksForm} set={(k, val) => setTanksForm((f: any) => ({ ...f, [k]: val }))} />
          <div style={{ padding: 10, background: 'var(--bg-deep)', borderRadius: 8, fontSize: 12, opacity: 0.85, marginTop: 10 }}>
            Итог: <b>{tanksSummary(tanksForm)}</b>. Все настройки можно изменить в лобби комнаты (кнопка «⚙ Настройки»).
          </div>
        </div>
      )}

      {isDuel && duelMeta && (
        <div style={{ ...cardStyle, marginBottom: 20, borderColor: 'color-mix(in srgb, var(--accent) 40%, transparent)' }}>
          <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 12 }}>{duelMeta.icon} {duelMeta.name} — настройки новой комнаты</div>
          <ChessSettingsFields form={chessForm} set={(k, val) => setChessForm((f: any) => ({ ...f, [k]: val }))} game={selModule as 'chess' | 'checkers'} />
          <div style={{ padding: 10, background: 'var(--bg-deep)', borderRadius: 8, fontSize: 12, opacity: 0.85 }}>
            Итог: <b>{formatTimeControl(chessForm.baseMinutes, chessForm.incrementSeconds)}</b>
            {' · '}{duelMeta.variantLabel(chessForm)}
            {' · '}{chessForm.tiebreak ? `Армагеддон ${chessForm.armageddon.whiteMinutes}+0 / ${chessForm.armageddon.blackMinutes}+0` : 'без тай-брейка'}
            {' · '}цвет белых: {chessForm.whiteUserId === null ? 'случайно' : `игрок #${chessForm.whiteUserId}`}
            . Все настройки можно изменить в лобби комнаты (кнопка «⚙ Настройки»).
          </div>
        </div>
      )}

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
        <td style={td}>
          {r.gameName}
          {/* шахматы/шашки: контроль и вариант рядом с названием игры */}
          {isDuelModule(r.gameModuleId) && (
            <div style={{ marginTop: 3 }}>
              <span style={{
                display: 'inline-block', padding: '1px 8px', fontSize: 11, fontWeight: 700, borderRadius: 6,
                background: 'color-mix(in srgb, var(--accent) 12%, transparent)', color: 'var(--accent-ink)',
                border: '1px solid color-mix(in srgb, var(--accent) 35%, transparent)', fontVariantNumeric: 'tabular-nums',
              }}>{chessRoomLabel(r.settings)}</span>
            </div>
          )}
        </td>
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
                <button onClick={onStart} style={{ ...smallBtn, background: 'var(--ok)' }}>Старт</button>
                <button onClick={onSettings} style={{ ...smallBtn, background: 'var(--violet)', color: 'var(--on-accent)' }}>
                  ⚙ Настройки
                </button>
              </>
            )}
            {r.status !== 'closed' && (
              <>
                <button onClick={onModerators} style={{ ...smallBtn, background: '#7c3aed', color: '#fff' }}>
                  Модераторы
                </button>
                <button onClick={onClose} style={{ ...smallBtn, background: 'var(--danger)' }}>Закрыть</button>
              </>
            )}
            {r.status === 'finished' && (
              <button onClick={onRestart} style={{ ...smallBtn, background: 'var(--ok)' }}>
                🔄 Рестарт в лобби
              </button>
            )}
          </div>
        </td>
      </tr>
      {expandedMods && (
        <tr>
          <td colSpan={7} style={{ background: 'var(--surface-2)', padding: 16 }}>
            <ModeratorsPanel room={r} />
          </td>
        </tr>
      )}
      {expandedSettings && (
        <tr>
          <td colSpan={7} style={{ background: 'var(--surface-2)', padding: 16 }}>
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
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  }

  if (isDuelModule(room.gameModuleId)) return <ChessRoomSettings room={room} onSaved={onSaved} game={room.gameModuleId} />;
  if (room.gameModuleId === 'tanks') return <TanksRoomSettings room={room} onSaved={onSaved} />;

  if (!isAul) {
    return (
      <div style={{ fontSize: 14, opacity: 0.7 }}>
        Для этой игры специализированных настроек нет. Настройки можно задать JSON-ом при создании.
      </div>
    );
  }

  const playersCount = room.players.length;
  const preview = (() => {
    const n = playersCount;
    let mafia = Math.max(1, Math.min(form.mafiaCount, Math.floor((n - 1) / 2), 10));
    let doctor = n >= 5 ? Math.min(form.doctorCount, n >= 16 ? 3 : n >= 9 ? 2 : 1) : 0;
    let commissar = n >= 5 ? Math.min(form.commissarCount, n >= 16 ? 3 : n >= 9 ? 2 : 1) : 0;
    let mistress = n >= 8 ? Math.min(form.mistressCount, n >= 20 ? 2 : 1) : 0;
    let tamada = n >= 10 ? Math.min(form.tamadaCount, n >= 20 ? 2 : 1) : 0;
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

  // Предупреждения по составу ролей при текущем числе игроков
  const warnings: string[] = [];
  if (playersCount > 0) {
    if (form.speechesEnabled && playersCount > 0) {
      const spMin = Math.round((form.speechSeconds * playersCount) / 60);
      if (spMin > 8) {
        warnings.push(`Выступления при ${playersCount} игроках займут ≈ ${spMin} мин за раунд. Уменьшите время выступления или выключите их.`);
      }
    }
    if (playersCount < 5 && (form.doctorCount > 0 || form.commissarCount > 0)) {
      warnings.push(`При ${playersCount} игроках лекарь и следопыт не появятся — они активируются от 5 игроков.`);
    }
    if (playersCount < 8 && form.mistressCount > 0) {
      warnings.push(`При ${playersCount} игроках заговорщик не появится — он активируется от 8 игроков.`);
    }
    if (playersCount < 10 && form.tamadaCount > 0) {
      warnings.push(`При ${playersCount} игроках тхамада не появится — он активируется от 10 игроков.`);
    }
    const specialTotal = preview.mafia + preview.doctor + preview.commissar + preview.mistress + preview.tamada;
    if (specialTotal >= playersCount) {
      warnings.push('Специальных ролей столько же, сколько игроков, — мирных горцев не останется. Уменьшите роли.');
    }
  }

  // Оценка длительности раунда
  const est = (() => {
    const activeRoles = (form.mafiaCount > 0 ? 1 : 0) + (form.doctorCount > 0 ? 1 : 0)
      + (form.commissarCount > 0 ? 1 : 0) + (form.mistressCount > 0 ? 1 : 0);
    const night = form.stageSeconds * Math.max(1, activeRoles) + form.morningSeconds;
    const speeches = form.speechesEnabled ? form.speechSeconds * Math.max(0, playersCount) : 0;
    const day = speeches + form.daySeconds + form.votingSeconds + form.voteResultSeconds;
    const rounds = playersCount >= 8 ? 4 : playersCount >= 5 ? 3 : 2;
    return { night, day, total: (night + day) * rounds + form.revealSeconds, rounds };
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
            style={{ ...smallBtn, background: 'var(--surface-2)', color: 'var(--text)', border: '1px solid color-mix(in srgb, var(--accent) 33%, transparent)' }}>
            {p.name}
          </button>
        ))}
        <button
          onClick={() => setForm({ ...AUL_DEFAULTS })}
          title='Вернуть значения по умолчанию'
          style={{ ...smallBtn, background: '#2a2a2a', color: 'var(--text)', border: '1px solid #666' }}>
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
          Ночь идёт по стадиям: альмасты → лекарь → следопыт → заговорщик. Роль делает выбор —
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
        <div style={sectionTitleStyle}>💬 Выступления, день и голосование</div>
        <div style={sectionHintStyle}>
          Перед общим обсуждением каждый живой игрок по очереди говорит своё слово (выступление).
          Говорящий может закончить раньше кнопкой «Я закончил говорить», иначе время истекает и слово
          переходит следующему. После всех выступлений начинается общее обсуждение. В голосовании
          счёт голосов у каждого виден всем в реальном времени. В последние 10 секунд голосования
          ТВ называет имена тех, кто ещё не проголосовал.
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 10 }}>
          <BoolField
            label="Поочерёдные выступления перед обсуждением"
            hint="Каждый игрок говорит по очереди, потом общее обсуждение. Выключите, если обсуждение сразу общее."
            checked={!!form.speechesEnabled} onChange={v => set('speechesEnabled', v)}
          />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
          <NumField label="Выступление одного игрока (сек)" value={form.speechSeconds} min={10} max={120} onChange={v => set('speechSeconds', v)} />
          <NumField label="Общее обсуждение (сек)" value={form.daySeconds} min={30} max={600} onChange={v => set('daySeconds', v)} />
          <NumField label="Голосование (сек)" value={form.votingSeconds} min={10} max={180} onChange={v => set('votingSeconds', v)} />
          <NumField label="Итог голосования (сек)" value={form.voteResultSeconds} min={5} max={60} onChange={v => set('voteResultSeconds', v)} />
        </div>
      </div>

      {/* ===== Секция: состав ролей ===== */}
      <div style={{ ...sectionStyle }}>
        <div style={sectionTitleStyle}>👥 Состав ролей</div>
        <div style={sectionHintStyle}>
          Роли выдаются случайно. Следопыт и лекарь появляются от 5 игроков, заговорщик — от 8, тхамада — от 10. В компаниях 16+ разрешено по 3 лекаря/следопыта, в 20+ — по 2 заговорщика и тхамады.
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
          <NumField label="🌑 Альмастов (мафия)" value={form.mafiaCount} min={1} max={10} onChange={v => set('mafiaCount', v)} />
          <NumField label="💊 Лекарей" value={form.doctorCount} min={0} max={3} onChange={v => set('doctorCount', v)} />
          <NumField label="🔍 Следопытов" value={form.commissarCount} min={0} max={3} onChange={v => set('commissarCount', v)} />
          <NumField label="🎭 Заговорщиков" value={form.mistressCount} min={0} max={2} onChange={v => set('mistressCount', v)} />
          <NumField label="🎩 Тхамада (двойной голос)" value={form.tamadaCount} min={0} max={2} onChange={v => set('tamadaCount', v)} />
        </div>
      </div>

      {/* ===== Секция: правила ===== */}
      <div style={{ ...sectionStyle }}>
        <div style={sectionTitleStyle}>📜 Правила голосования и ночи</div>
        <div style={sectionHintStyle}>
          Тонкие настройки для разных компаний. По умолчанию всё включено — классический баланс.
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <BoolField
            label="Разрешить воздерживаться в голосовании"
            hint="Если выключено — каждый живой игрок обязан выбрать кого-то. Хорошо для быстрых игр."
            checked={!!form.allowAbstain} onChange={v => set('allowAbstain', v)}
          />
          <BoolField
            label="Лекарь может лечить себя"
            hint="Классически можно. Выключите — лекарь станет рискованнее в игре."
            checked={!!form.doctorSelfHeal} onChange={v => set('doctorSelfHeal', v)}
          />
          <BoolField
            label="Показывать роль изгнанного голосованием"
            hint="Если выключено — после голосования не объявляют, альмаст это был или свой (интенсивнее для опытных игроков)."
            checked={!!form.showDeadRole} onChange={v => set('showDeadRole', v)}
          />
          <NumField
            label="🌙 Тёмный субтитр утра: секунд до раскрытия"
            hint="Ночью убитого не объявляют сразу: сначала на ТВ идёт зашифрованный субтитр, который никто не может прочитать, затем имя раскрывается всем одновременно."
            value={form.morningRevealSeconds} min={0} max={20} onChange={v => set('morningRevealSeconds', v)}
          />
        </div>
      </div>

      {/* ===== Секция: ставки наблюдателей (проценты в этом лобби) ===== */}
      <div style={{ ...sectionStyle }}>
        <div style={sectionTitleStyle}>💰 Ставки наблюдателей в этом лобби</div>
        <div style={sectionHintStyle}>
          Выбывшие игроки ставят жьгъэ на исход. Проценты выигрыша задаёшь ты: 100% = вернул ставку ×2, 50% = ×1.5.
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <BoolField
            label="Ставки включены в этом лобби"
            hint="Если выключено — экран ставки у выбывших не появится."
            checked={!!form.betsEnabled} onChange={v => set('betsEnabled', v)}
          />
          <NumField
            label="Минимальная ставка (жьгъэ)"
            value={form.betsMinStake} min={1} max={10000} onChange={v => set('betsMinStake', v)}
          />
          <NumField
            label="Максимальная ставка (жьгъэ)"
            value={form.betsMaxStake} min={1} max={100000} onChange={v => set('betsMaxStake', v)}
          />
          <NumField
            label="Макс. процент выигрыша (день 1)"
            hint="Ставить в начале матча выгоднее: день 1 — этот процент, дальше с каждой ночью меньше (80% → 60% → 45% → 30%), в концовке — ещё меньше. 100 = ×2."
            value={form.betsPayoutPct} min={0} max={500} onChange={v => set('betsPayoutPct', v)}
          />
        </div>
      </div>

      {/* ===== Секция: озвучка ===== */}
      <VoiceSettingsSection form={form} set={set} />

      <div style={{ padding: 10, background: 'var(--bg-deep)', borderRadius: 8, marginBottom: 12, fontSize: 12, opacity: 0.85 }}>
        Предпросмотр при {playersCount} игроках:
        🌑 Альмастов: <b>{preview.mafia}</b> · 🔍 Следопыт: <b>{preview.commissar}</b> · 💊 Лекарь: <b>{preview.doctor}</b> · 🎭 Заговорщик: <b>{preview.mistress}</b>{preview.tamada > 0 && <> · 🎩 Тхамада: <b>{preview.tamada}</b></>} · 🏔 Горцев: <b>{preview.civilians}</b>
        <div style={{ marginTop: 6, color: 'var(--warn)' }}>
          ⏱ Примерная длительность раунда ≈ {Math.max(1, Math.round(est.total / 60))} мин
          ({est.rounds} раунда: ночь ≈ {est.night}с + день ≈ {Math.round(est.day / 60)} мин, раздача ролей {form.revealSeconds}с)
        </div>
      </div>

      {warnings.length > 0 && (
        <div style={{ padding: 10, background: 'rgba(250,204,21,0.08)', border: '1px solid rgba(250,204,21,0.45)', borderRadius: 8, marginBottom: 12 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--warn)', marginBottom: 6 }}>⚠ Проверьте настройки</div>
          {warnings.map((w, i) => (
            <div key={i} style={{ fontSize: 12, opacity: 0.85, lineHeight: 1.5, marginBottom: 4 }}>• {w}</div>
          ))}
        </div>
      )}

      <button onClick={save} disabled={busy} style={btn}>
        {busy ? '…' : 'Сохранить настройки'}
      </button>
    </div>
  );
}

const sectionStyle: CSSProperties = {
  border: '1px solid var(--border)',
  borderRadius: 10,
  padding: 12,
  marginBottom: 12,
  background: 'var(--bg-deep)',
};

/* ===== Шахматы: настройки комнаты в лобби (вместо формы «аула») =====
   Ключи — плоские, как в контракте §1. Сервер заменяет settings целиком,
   поэтому сохраняем поверх остальных ключей комнаты (озвучка и т. д.). */
function ChessRoomSettings({ room, onSaved, game = 'chess' }: { room: any; onSaved: () => void; game?: 'chess' | 'checkers' }) {
  const duelMeta = DUEL_GAME_META[game] || DUEL_GAME_META.chess;
  const initial = () => ({ ...chessSettingsFrom(room.settings), voiceEnabled: room?.settings?.voiceEnabled !== false });
  const [form, setForm] = useState<any>(initial);
  const [busy, setBusy] = useState(false);

  useEffect(() => { setForm(initial()); }, [room.id, room.settings]);

  function set(k: string, v: any) {
    setForm((f: any) => ({ ...f, [k]: v }));
  }

  async function save() {
    setBusy(true);
    try {
      if (isAdminMockHash()) {
        toast('Настройки шахмат сохранены (мок, без сервера)', 'info');
        onSaved();
        return;
      }
      const chess = chessSettingsFrom(form);
      await api(`/api/admin/rooms/${room.id}/settings`, {
        method: 'PATCH',
        body: JSON.stringify({ settings: { ...(room.settings || {}), ...chess, voiceEnabled: form.voiceEnabled !== false } }),
      });
      toast(`Настройки «${duelMeta.name}» сохранены`);
      onSaved();
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  }

  const s = chessSettingsFrom(form);
  return (
    <div style={{ maxWidth: 860 }}>
      <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 12 }}>
        {duelMeta.icon} Настройки «{duelMeta.name}» · комната #{room.id} ({room.joinCode}) · игроков: {room.players?.length ?? 0}
      </div>

      <ChessSettingsFields form={s} set={set} players={room.players} showVoice voiceEnabled={form.voiceEnabled} game={game} />

      <div style={{ padding: 10, background: 'var(--bg-deep)', borderRadius: 8, marginBottom: 12, fontSize: 12, opacity: 0.85 }}>
        Итог: <b>{formatTimeControl(s.baseMinutes, s.incrementSeconds)}</b>
        {' · '}{duelMeta.variantLabel(s)}
        {' · '}{s.tiebreak ? `Армагеддон ${s.armageddon.whiteMinutes}+0 / ${s.armageddon.blackMinutes}+0` : 'без тай-брейка'}
        {' · '}цвет белых: {s.whiteUserId === null ? 'случайно' : (room.players || []).find((p: any) => p.userId === s.whiteUserId)?.nickname || `#${s.whiteUserId}`}
        <div style={{ marginTop: 6, opacity: 0.75 }}>
          Настройки доступны только в лобби. Часы, вариант и тай-брейк действуют с начала партии.
        </div>
      </div>

      <button onClick={save} disabled={busy} style={btn}>
        {busy ? '…' : 'Сохранить настройки'}
      </button>
    </div>
  );
}

const sectionTitleStyle: CSSProperties = {
  fontSize: 14,
  fontWeight: 700,
  marginBottom: 6,
  color: '#8ab4ff',
};

const sectionHintStyle: CSSProperties = {
  fontSize: 12,
  opacity: 0.65,
  marginBottom: 10,
  lineHeight: 1.5,
};

function NumField({ label, value, min, max, onChange }: any) {
  return (
    <div>
      <label style={{ display: 'block', fontSize: 12, opacity: 0.6, marginBottom: 4 }}>{label}</label>
      <input
        type="number"
        min={min}
        max={max}
        value={value}
        onChange={e => {
          const n = parseInt(e.target.value, 10);
          onChange(Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : min);
        }}
        style={{ width: '100%', padding: 8, fontSize: 14, background: 'var(--bg-deep)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 8, outline: 'none' }}
      />
    </div>
  );
}

function BoolField({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
      <input
        type="checkbox"
        checked={checked}
        onChange={e => onChange(e.target.checked)}
        style={{ marginTop: 3, width: 16, height: 16, cursor: 'pointer' }}
      />
      <div>
        <div style={{ fontSize: 14, fontWeight: 600 }}>{label}</div>
        {hint && <div style={{ fontSize: 12, opacity: 0.55, marginTop: 2, lineHeight: 1.4 }}>{hint}</div>}
      </div>
    </div>
  );
}

/* ===== Секция озвучки в админке: вкл/выкл, голос, скорость, тон, громкость, тест ===== */

function VoiceSettingsSection({ form, set }: { form: any; set: (k: string, v: any) => void }) {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() => tryListVoices());
  const [tested, setTested] = useState(false);

  useEffect(() => {
    const t1 = setTimeout(() => setVoices(tryListVoices()), 600);
    const t2 = setTimeout(() => setVoices(tryListVoices()), 2000);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, []);

  const speechSupported = typeof window !== 'undefined' && !!(window as any).speechSynthesis;

  function testVoice() {
    try {
      const synth = window.speechSynthesis;
      if (!synth) return;
      synth.cancel();
      const u = new SpeechSynthesisUtterance(
        'Горцы! Ночь опускается на аул. Альмасты, сделайте свой выбор — осталось десять секунд.'
      );
      u.lang = 'ru-RU';
      u.rate = form.voiceRate;
      u.pitch = form.voicePitch;
      u.volume = form.voiceVolume;
      if (form.voiceName) {
        const v = voices.find(x => x.name === form.voiceName);
        if (v) u.voice = v;
      }
      synth.speak(u);
      setTested(true);
    } catch {}
  }

  return (
    <div style={{ ...sectionStyle }}>
      <div style={sectionTitleStyle}>🔊 Озвучка на ТВ (голос ведущего)</div>
      <div style={sectionHintStyle}>
        Ведущий на ТВ озвучивает фразы, ходы ролей и обратный отсчёт «10…1».
        Настройки комнаты — базовые; на каждом ТВ их можно дополнительно подстроить кнопкой ⚙ Голос.
      </div>

      <div style={{ marginBottom: 12 }}>
        <BoolField
          label="Озвучка включена"
          hint="Выключите, если играете без звука или ТВ без колонок."
          checked={!!form.voiceEnabled} onChange={v => set('voiceEnabled', v)}
        />
      </div>

      {form.voiceEnabled && (
        <>
          <div style={{ marginBottom: 12 }}>
            <label style={{ display: 'block', fontSize: 12, opacity: 0.6, marginBottom: 4 }}>
              Голос (пусто — авто, лучший русский голос системы на ТВ)
            </label>
            <select
              value={form.voiceName || ''}
              onChange={e => set('voiceName', e.target.value)}
              style={{ width: '100%', padding: 10, fontSize: 14, background: 'var(--bg-deep)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 8, outline: 'none' }}
            >
              <option value="">Авто</option>
              {voices.map(v => (
                <option key={v.name} value={v.name}>
                  {v.name} — {v.lang}{/^ru(-|_)?/i.test(v.lang) ? ' (русский)' : ''}
                </option>
              ))}
            </select>
            <div style={{ fontSize: 12, opacity: 0.55, marginTop: 4 }}>
              {!speechSupported
                ? 'В этом браузере нет синтеза речи — список голосов недоступен. Настройки всё равно сохранятся и подействуют на ТВ.'
                : `Список из этого браузера: найдено голосов ${voices.length}. На ТВ список может отличаться.`}
            </div>
          </div>

          <SliderField label="Скорость речи" min={0.5} max={1.5} step={0.05}
            value={form.voiceRate} onChange={v => set('voiceRate', v)} format={(v: number) => v.toFixed(2) + 'x'} />
          <SliderField label="Тон голоса" min={0.5} max={1.5} step={0.05}
            value={form.voicePitch} onChange={v => set('voicePitch', v)} format={(v: number) => v.toFixed(2)} />
          <SliderField label="Громкость" min={0} max={1} step={0.05}
            value={form.voiceVolume} onChange={v => set('voiceVolume', v)} format={(v: number) => Math.round(v * 100) + '%'} />

          {speechSupported && (
            <button onClick={testVoice} style={{ ...smallBtn, background: 'var(--accent)', color: 'var(--on-accent)', marginTop: 4 }}>
              ▶ Проверить голос в этом браузере
            </button>
          )}
          {tested && (
            <div style={{ fontSize: 12, opacity: 0.6, marginTop: 6 }}>
              Финальный звук зависит от голосов, установленных на компьютере, к которому подключён ТВ.
            </div>
          )}
        </>
      )}
    </div>
  );
}

function tryListVoices(): SpeechSynthesisVoice[] {
  try {
    const all = window.speechSynthesis?.getVoices() || [];
    const ru = all.filter(v => /^ru(-|_)?/i.test(v.lang));
    const rest = all.filter(v => !/^ru(-|_)?/i.test(v.lang));
    return [...ru, ...rest];
  } catch {
    return [];
  }
}

function SliderField({
  label, min, max, step, value, onChange, format,
}: {
  label: string; min: number; max: number; step: number;
  value: number; onChange: (v: number) => void; format: (v: number) => string;
}) {
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
        <span style={{ fontWeight: 700, color: '#8ab4ff' }}>{label}</span>
        <span style={{ opacity: 0.75, fontVariantNumeric: 'tabular-nums' }}>{format(value)}</span>
      </div>
      <input
        type="range" min={min} max={max} step={step} value={value}
        onChange={e => onChange(parseFloat(e.target.value))}
        style={{ width: '100%', accentColor: 'var(--accent)' }}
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
    } catch (e: any) { toast(e.message, 'error'); }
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

      {mods.length === 0 && <div style={{ opacity: 0.6, fontSize: 14 }}>Модераторов нет</div>}
      {mods.map(m => (
        <div key={m.userId} style={{
          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          padding: '6px 0', borderBottom: '1px solid var(--border)', fontSize: 14,
        }}>
          <span>{m.nickname} <span style={{ opacity: 0.6 }}>#{m.userId}</span> · <b style={{ color: 'var(--warn)' }}>{m.mode}</b></span>
          <button onClick={() => remove(m.userId)} style={{ ...smallBtn, background: 'var(--danger)' }}>Снять</button>
        </div>
      ))}
    </div>
  );
}

const inp = (w: number): CSSProperties => ({
  padding: 10, fontSize: 14, background: 'var(--bg-deep)', color: 'var(--text)',
  border: '1px solid var(--border)', borderRadius: 8, outline: 'none', width: w,
});
const cardStyle: CSSProperties = {
  background: 'linear-gradient(145deg, var(--surface) 0%, var(--bg-deep) 100%)',
  border: '1px solid var(--border-soft)', borderRadius: 18, padding: 18,
};
const theadRow: CSSProperties = { textAlign: 'left', fontSize: 12 };
const tbodyRow: CSSProperties = { borderTop: '1px solid var(--surface-2)', fontSize: 12 };
const th: CSSProperties = { padding: '8px 10px', fontWeight: 600 };
const td: CSSProperties = { padding: '9px 10px' };
const btn: CSSProperties = {
  padding: '10px 18px', fontSize: 14, fontWeight: 700,
  background: 'linear-gradient(90deg,var(--accent),var(--violet))', color: 'var(--accent-text)',
  border: 'none', borderRadius: 9, cursor: 'pointer',
};
const smallBtn: CSSProperties = {
  padding: '6px 10px', fontSize: 12, fontWeight: 700,
  background: 'var(--accent)', color: 'var(--on-accent)', border: 'none', borderRadius: 6, cursor: 'pointer',
};