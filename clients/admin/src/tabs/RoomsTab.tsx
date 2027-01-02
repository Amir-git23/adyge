import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { api } from '../api';
import { TanksSettingsFields, TANKS_FORM_DEFAULTS, tanksSummary, TanksRoomSettings } from '../components/TanksSettings';
import { toast } from '../components/Toast';
import {
  ChessSettingsFields, CHESS_DEFAULTS, chessSettingsFrom, chessRoomLabel, formatTimeControl, isDuelModule, DUEL_GAME_META,
} from '../components/ChessSettings';
import { isAdminMockHash, MOCK_MODULES, MOCK_ROOMS } from '../chessMock';
import { GAME_MODES, MAPS, resolveTeams, parseTeamPrefs, matchParticipants, type GameMode } from '../../../../games/tanks/engine';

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

/** иконка и короткое описание игры для плиток выбора */
const GAME_META: Record<string, { icon: string; hint: string }> = {
  mountain_aul: { icon: '🏔', hint: 'Роли на телефонах, обсуждение и голосование на общем экране' },
  chess: { icon: '♞', hint: 'Партия с часами: доска на телефоне и на ТВ' },
  checkers: { icon: '◉', hint: 'Русские шашки: доска на телефоне и на ТВ' },
  tanks: { icon: '🪖', hint: 'Аркада в реальном времени: телефон — джойстик, ТВ — поле боя' },
};
const STATUS_META: Record<string, { label: string; color: string; bg: string }> = {
  lobby: { label: 'Лобби · ждём игроков', color: '#b45309', bg: 'rgba(251,191,36,0.18)' },
  playing: { label: 'Идёт партия', color: '#047857', bg: 'rgba(74,222,128,0.18)' },
  finished: { label: 'Завершена', color: '#475569', bg: 'rgba(148,163,184,0.2)' },
  closed: { label: 'Закрыта', color: '#64748b', bg: 'rgba(100,116,139,0.14)' },
};
const POLL_MS = 2000;

export function RoomsTab() {
  const [rooms, setRooms] = useState<any[]>([]);
  const [modules, setModules] = useState<any[]>([]);
  const [selModule, setSelModule] = useState('');
  const [panel, setPanel] = useState<{ id: number; kind: 'settings' | 'mods' | 'teams' } | null>(null);
  const [confirm, setConfirm] = useState<{ title: string; text: string; confirmLabel: string; danger?: boolean; run: () => Promise<void> } | null>(null);
  const [showArchive, setShowArchive] = useState(false);
  const [creating, setCreating] = useState(false);
  const [aulPreset, setAulPreset] = useState('standard');
  // Настройки шахмат для создаваемой комнаты (ключи — как в контракте §1)
  const [chessForm, setChessForm] = useState<any>(() => ({ ...CHESS_DEFAULTS }));
  const [tanksForm, setTanksForm] = useState<any>(() => ({ ...TANKS_FORM_DEFAULTS }));
  const mock = isAdminMockHash();
  const mod = (id: string) => modules.find(m => m.id === id);
  const isTanks = selModule === 'tanks';
  const isDuel = isDuelModule(selModule);
  const duelMeta = isDuel ? DUEL_GAME_META[selModule as 'chess' | 'checkers'] : null;

  async function loadRooms() {
    if (mock) { setRooms(MOCK_ROOMS); return; }
    const r = await api('/api/admin/rooms');
    const list = r.rooms.filter(Boolean);
    // опрос каждые 2 с: если ничего не изменилось — состояние не трогаем, чтобы не мигать формами
    setRooms(prev => (JSON.stringify(prev) === JSON.stringify(list) ? prev : list));
  }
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
  useEffect(() => {
    if (mock) return;
    const id = setInterval(() => { loadRooms().catch(() => {}); }, POLL_MS);
    return () => clearInterval(id);
  }, [mock]);

  function selectModule(id: string) {
    setSelModule(id);
    if (isDuelModule(id)) setChessForm({ ...CHESS_DEFAULTS });
  }

  async function createRoom() {
    if (!selModule) return;
    setCreating(true);
    try {
      if (mock) { toast(`Комната «${mod(selModule)?.name || selModule}» создана (мок, без сервера)`, 'info'); return; }
      const preset = AUL_PRESETS.find(p => p.id === aulPreset);
      const settings = isDuel ? { ...chessForm } : isTanks ? { ...tanksForm } : selModule === 'mountain_aul' ? { ...(preset?.settings || {}) } : {};
      const r = await api('/api/admin/rooms', { method: 'POST', body: JSON.stringify({ gameModuleId: selModule, settings }) });
      await loadRooms();
      const code = r?.room?.joinCode;
      toast(code ? `Комната «${mod(selModule)?.name || selModule}» создана — код ${code}. Поделитесь кодом или выведите комнату на ТВ` : 'Комната создана');
      // новую комнату сразу показываем на ТВ — игрокам проще подключиться по QR-коду
      if (code && r?.room?.id) {
        try { await api(`/api/admin/rooms/${r.room.id}/active`, { method: 'POST' }); await loadRooms(); } catch { /* не критично */ }
      }
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setCreating(false); }
  }
  async function run(label: string, fn: () => Promise<void>) {
    try { await fn(); toast(label); await loadRooms(); } catch (e: any) { toast(e.message, 'error'); }
  }
  const makeActive = (id: number) => run('Комната выведена на ТВ', () => api(`/api/admin/rooms/${id}/active`, { method: 'POST' }));
  const startMatch = (id: number) => run('Матч запущен', () => api(`/api/admin/rooms/${id}/start`, { method: 'POST' }));
  const closeRoom = (r: any) => setConfirm({
    title: `Закрыть комнату ${r.joinCode}?`, text: 'Игроки окажутся вне комнаты, текущий бой прервётся. Код перестанет работать.', confirmLabel: 'Закрыть комнату', danger: true,
    run: async () => { await api(`/api/admin/rooms/${r.id}/close`, { method: 'POST' }); },
  });
  const restartRoom = (r: any) => setConfirm({
    title: 'Вернуть комнату в лобби?', text: 'Игроки останутся на местах, партия начнётся заново. Турнирный стол перезапустить нельзя — следующую партию запускает менеджер турнира.', confirmLabel: 'Вернуть в лобби',
    run: async () => { await api(`/api/admin/rooms/${r.id}/restart`, { method: 'POST' }); },
  });
  const setPaused = (r: any, paused: boolean) => run(paused ? 'Матч на паузе' : 'Матч продолжен', () => api(`/api/admin/rooms/${r.id}/pause`, { method: 'POST', body: JSON.stringify({ paused }) }));
  const setTeam = (roomId: number, userId: number, team: 'red' | 'blue' | null) =>
    api(`/api/admin/rooms/${roomId}/teams`, { method: 'PATCH', body: JSON.stringify({ userId, team }) }).then(loadRooms).catch((e: any) => toast(e.message, 'error'));
  const togglePanel = (id: number, kind: 'settings' | 'mods' | 'teams') => setPanel(p => (p && p.id === id && p.kind === kind ? null : { id, kind }));
  const copyCode = async (code: string) => {
    try { await navigator.clipboard?.writeText(String(code)); toast(`Код ${code} скопирован`); } catch { toast(`Код комнаты: ${code}`, 'info'); }
  };

  // сортировка: комната на ТВ → лобби → в бою → завершённые; закрытые — в архив
  const rank: Record<string, number> = { lobby: 0, playing: 0, finished: 2, closed: 3 };
  const sorted = useMemo(() => [...rooms].sort((a, b) => (Number(!!b.isActive) - Number(!!a.isActive)) || (rank[a.status] ?? 1) - (rank[b.status] ?? 1) || (a.status === 'lobby' ? 0 : 0) || a.id - b.id), [rooms]);
  const live = sorted.filter(r => r.status !== 'closed');
  const archive = sorted.filter(r => r.status === 'closed');
  const activeRoom = live.find(r => r.isActive);

  const createCard = (
    <CreateRoomCard
      modules={modules} selModule={selModule} onSelect={selectModule} onCreate={createRoom} creating={creating}
      isTanks={isTanks} isDuel={isDuel} duelMeta={duelMeta} chessForm={chessForm} setChessForm={setChessForm}
      tanksForm={tanksForm} setTanksForm={setTanksForm} aulPreset={aulPreset} setAulPreset={setAulPreset} activeRoom={activeRoom}
    />
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18, paddingBottom: 40 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 16, flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ fontSize: 26, marginBottom: 6 }}>Комнаты и игры</h1>
          <div style={{ fontSize: 13, opacity: 0.7, maxWidth: 720, lineHeight: 1.5 }}>
            Создайте комнату и выведите её на ТВ — игроки подключаются по коду или QR-коду. Когда все соберутся, запустите матч.
            {!mock && <span style={{ marginLeft: 8, opacity: 0.7 }}>· список обновляется автоматически</span>}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <StatChip label="Лобби" value={String(live.filter(r => r.status === 'lobby').length)} />
          <StatChip label="В бою" value={String(live.filter(r => r.status === 'playing').length)} />
          <StatChip label="На ТВ" value={activeRoom ? `код ${activeRoom.joinCode}` : '—'} accent />
        </div>
      </div>

      {/* Пока нет ни одной открытой комнаты — сначала создание; когда комнаты есть — ведущему важнее
          видеть их (кто собрался, идёт ли бой), поэтому список стоит выше, а «Новая комната» ниже */}
      {live.length === 0 && createCard}

      <div>
        <div style={sectionTitleStyle}>Комнаты {live.length > 0 && <span style={{ opacity: 0.5, fontWeight: 500 }}>· {live.length}</span>}</div>
        {live.length === 0 && (
          <div style={{ ...cardStyle, padding: 28, textAlign: 'center', opacity: 0.75 }}>
            <div style={{ fontSize: 34, marginBottom: 8 }}>🎲</div>
            <div style={{ fontWeight: 700, marginBottom: 4 }}>Комнат пока нет</div>
            <div style={{ fontSize: 13 }}>Выберите игру и нажмите «Создать комнату» — код для подключения появится здесь.</div>
          </div>
        )}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {live.map(r => (
            <RoomCard
              key={r.id} room={r} module={mod(r.gameModuleId)} panel={panel} onTogglePanel={togglePanel} onReload={loadRooms}
              onMakeActive={() => makeActive(r.id)} onStart={() => startMatch(r.id)} onClose={() => closeRoom(r)} onRestart={() => restartRoom(r)}
              onPaused={(p) => setPaused(r, p)} onTeam={(userId, team) => setTeam(r.id, userId, team)} onCopy={() => copyCode(r.joinCode)}
            />
          ))}
        </div>
        {archive.length > 0 && (
          <div style={{ marginTop: 14 }}>
            <button onClick={() => setShowArchive(v => !v)} style={{ ...linkBtn, fontSize: 13 }}>
              {showArchive ? '▾' : '▸'} Закрытые комнаты ({archive.length})
            </button>
            {showArchive && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 10, opacity: 0.7 }}>
                {archive.map(r => <RoomCard key={r.id} room={r} module={mod(r.gameModuleId)} panel={null} onTogglePanel={() => {}} onReload={loadRooms}
                  onMakeActive={() => {}} onStart={() => {}} onClose={() => {}} onRestart={() => {}} onPaused={() => {}} onTeam={() => {}} onCopy={() => copyCode(r.joinCode)} />)}
              </div>
            )}
          </div>
        )}
      </div>

      {live.length > 0 && createCard}

      {confirm && (
        <ConfirmDialog title={confirm.title} text={confirm.text} confirmLabel={confirm.confirmLabel} danger={confirm.danger}
          onCancel={() => setConfirm(null)}
          onConfirm={async () => { const c = confirm; setConfirm(null); await run('Готово', c.run); }} />
      )}
    </div>
  );
}

function StatChip({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, padding: '6px 12px', borderRadius: 999, border: `1px solid ${accent ? 'color-mix(in srgb, var(--accent) 45%, transparent)' : 'var(--border)'}`, background: accent ? 'color-mix(in srgb, var(--accent) 12%, transparent)' : 'var(--surface)', fontVariantNumeric: 'tabular-nums' }}>
      <span style={{ fontSize: 11, opacity: 0.65 }}>{label}</span>
      <span style={{ fontSize: 14, fontWeight: 800, color: accent ? 'var(--accent-ink)' : 'var(--text)' }}>{value}</span>
    </div>
  );
}

/** Создание комнаты: выбор игры плитками → настройки → кнопка */
function CreateRoomCard({ modules, selModule, onSelect, onCreate, creating, isTanks, isDuel, duelMeta, chessForm, setChessForm, tanksForm, setTanksForm, aulPreset, setAulPreset, activeRoom }: any) {
  const steps = (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 700, opacity: 0.6, letterSpacing: 1 }}>
      <span>1 ИГРА</span><span>→</span><span>2 НАСТРОЙКИ</span><span>→</span><span>3 СОЗДАТЬ</span>
    </div>
  );
  return (
    <div style={{ ...cardStyle, borderColor: 'color-mix(in srgb, var(--accent) 35%, transparent)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
        <div style={{ fontSize: 15, fontWeight: 700 }}>Новая комната</div>
        {steps}
      </div>
      {modules.length === 0 && <div style={{ fontSize: 13, opacity: 0.6 }}>Загрузка игр…</div>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10, marginBottom: 14 }}>
        {modules.filter(m => m.id !== '_template').map(m => {
          const meta = GAME_META[m.id] || { icon: '🎮', hint: '' };
          const on = m.id === selModule;
          return (
            <button key={m.id} onClick={() => onSelect(m.id)} aria-pressed={on}
              style={{ textAlign: 'left', padding: 12, borderRadius: 14, cursor: 'pointer', border: on ? '2px solid var(--accent)' : '1px solid var(--border)', background: on ? 'color-mix(in srgb, var(--accent) 12%, transparent)' : 'var(--surface-2)', color: 'var(--text)', transition: 'border-color 120ms, background 120ms', display: 'flex', gap: 10, alignItems: 'flex-start' }}>
              <span style={{ fontSize: 26, lineHeight: 1 }}>{meta.icon}</span>
              <span style={{ minWidth: 0, flex: 1 }}>
                <span style={{ display: 'block', fontWeight: 800, fontSize: 14 }}>{m.name}</span>
                <span style={{ display: 'block', fontSize: 11, opacity: 0.6, marginTop: 2, lineHeight: 1.35 }}>{meta.hint}</span>
                <span style={{ display: 'inline-block', marginTop: 6, fontSize: 11, fontWeight: 700, padding: '1px 8px', borderRadius: 999, background: on ? 'var(--accent)' : 'var(--surface-2)', color: on ? 'var(--on-accent)' : 'var(--text)', opacity: on ? 1 : 0.75 }}>
                  {m.min_players === m.max_players ? `${m.min_players} игрока` : `${m.min_players}–${m.max_players} игроков`}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {isTanks && (
        <div style={{ padding: 12, borderRadius: 12, background: 'var(--bg-deep)', border: '1px solid var(--border-soft)' }}>
          <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8, opacity: 0.8 }}>Настройки боя</div>
          <TanksSettingsFields form={tanksForm} set={(k: string, val: any) => setTanksForm((f: any) => ({ ...f, [k]: val }))} />
          <div style={{ padding: '8px 10px', background: 'var(--surface-2)', borderRadius: 8, fontSize: 12, opacity: 0.85, marginTop: 10 }}>
            Итог: <b>{tanksSummary(tanksForm)}</b>. Всё это можно изменить позже в настройках комнаты.
          </div>
        </div>
      )}
      {isDuel && duelMeta && (
        <div style={{ padding: 12, borderRadius: 12, background: 'var(--bg-deep)', border: '1px solid var(--border-soft)' }}>
          <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8, opacity: 0.8 }}>{duelMeta.icon} Настройки партии</div>
          <ChessSettingsFields form={chessForm} set={(k: string, val: any) => setChessForm((f: any) => ({ ...f, [k]: val }))} game={selModule as 'chess' | 'checkers'} />
          <div style={{ padding: '8px 10px', background: 'var(--surface-2)', borderRadius: 8, fontSize: 12, opacity: 0.85, marginTop: 10 }}>
            Итог: <b>{formatTimeControl(chessForm.baseMinutes, chessForm.incrementSeconds)}</b>
            {' · '}{duelMeta.variantLabel(chessForm)}
            {' · '}{chessForm.tiebreak ? `Армагеддон ${chessForm.armageddon.whiteMinutes}+0 / ${chessForm.armageddon.blackMinutes}+0` : 'без тай-брейка'}
            . Цвет белых определится случайно; при желании зададите его в настройках комнаты.
          </div>
        </div>
      )}
      {selModule === 'mountain_aul' && (
        <div style={{ padding: 12, borderRadius: 12, background: 'var(--bg-deep)', border: '1px solid var(--border-soft)' }}>
          <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8, opacity: 0.8 }}>Темп игры</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {AUL_PRESETS.map(p => (
              <button key={p.id} onClick={() => setAulPreset(p.id)} aria-pressed={aulPreset === p.id} title={p.desc}
                style={{ ...smallBtn, background: aulPreset === p.id ? 'var(--accent)' : 'var(--surface-2)', color: aulPreset === p.id ? 'var(--on-accent)' : 'var(--text)', border: '1px solid var(--border)', fontWeight: 700 }}>
                {p.name}
              </button>
            ))}
          </div>
          <div style={{ fontSize: 12, opacity: 0.6, marginTop: 8 }}>{AUL_PRESETS.find(p => p.id === aulPreset)?.desc}. Роли, таймеры и голосование можно настроить в комнате после создания.</div>
        </div>
      )}
      {selModule && !isTanks && !isDuel && selModule !== 'mountain_aul' && (
        <div style={{ fontSize: 13, opacity: 0.65, padding: 10, background: 'var(--bg-deep)', borderRadius: 12 }}>У этой игры нет отдельных настроек — комната создаётся с правилами по умолчанию.</div>
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginTop: 14, flexWrap: 'wrap' }}>
        <button onClick={onCreate} disabled={!selModule || creating} style={{ ...btn, fontSize: 15, padding: '12px 22px', opacity: !selModule || creating ? 0.6 : 1 }}>
          {creating ? 'Создание…' : '+ Создать комнату'}
        </button>
        <span style={{ fontSize: 12, opacity: 0.65 }}>
          {activeRoom ? <>Сейчас на ТВ — комната {activeRoom.joinCode} ({activeRoom.gameName}). Новая комната займёт её место.</> : 'Новая комната сразу появится на общем экране с QR-кодом для подключения.'}
        </span>
      </div>
    </div>
  );
}

/** Карточка комнаты: статус, код, настройки, игроки и действия по состоянию */
function RoomCard({ room: r, module, panel, onTogglePanel, onReload, onMakeActive, onStart, onClose, onRestart, onPaused, onTeam, onCopy }: any) {
  const status = STATUS_META[r.status] || { label: r.status, color: 'var(--text)', bg: 'var(--surface-2)' };
  const minPlayers = module?.min_players ?? 2, maxPlayers = module?.max_players ?? 8;
  const players: any[] = r.players || [];
  // боты «Танков» считаются машинами боя: с ними матч можно начать и с одним игроком
  const bots = r.gameModuleId === 'tanks' ? Number(r.settings?.bots) || 0 : 0;
  const need = Math.max(0, minPlayers - players.length - bots);
  const closed = r.status === 'closed';
  const match = r.match;
  const teamsMode = r.gameModuleId === 'tanks' && (r.settings?.mode === 'teams' || r.settings?.gameMode === 'squads' || r.settings?.gameMode === 'ctf');
  const balance = teamsMode ? teamBalance(r) : null;
  const canStart = r.status === 'lobby' && need === 0 && !(balance && !balance.ok);
  const startHint = r.status !== 'lobby' ? '' : need > 0 ? `Нужно ещё ${need} ${plural(need, ['игрок', 'игрока', 'игроков'])}${r.gameModuleId === 'tanks' ? ' — или добавьте ботов в настройках' : ''}` : balance && !balance.ok ? 'Команды не уравновешены — расставьте стороны' : match ? '' : 'Все игроки в сборе';
  const chips = roomChips(r);
  const toggle = (kind: 'settings' | 'mods' | 'teams') => () => onTogglePanel(r.id, kind);
  const open = (kind: string) => panel && panel.id === r.id && panel.kind === kind;

  return (
    <div style={{ ...cardStyle, padding: 16, opacity: closed ? 0.6 : 1, borderColor: r.isActive && !closed ? 'color-mix(in srgb, var(--ok) 55%, transparent)' : 'var(--border-soft)', boxShadow: r.isActive && !closed ? '0 0 0 3px color-mix(in srgb, var(--ok) 14%, transparent)' : undefined }}>
      <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <div style={{ fontSize: 34, lineHeight: 1, marginTop: 2 }}>{(GAME_META[r.gameModuleId] || { icon: '🎮' }).icon}</div>
        <div style={{ flex: 1, minWidth: 240 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 17, fontWeight: 800 }}>{r.gameName}</span>
            <span style={{ padding: '2px 10px', borderRadius: 999, fontSize: 12, fontWeight: 800, color: status.color, background: status.bg }}>{status.label}{match?.paused ? ' · пауза' : ''}</span>
            {r.isActive && !closed && <span title="Комната показана на общем экране" style={{ padding: '2px 10px', borderRadius: 999, fontSize: 12, fontWeight: 800, color: '#b91c1c', background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.35)' }}>📺 На ТВ</span>}
            {r.settings?.tournamentId != null && <span title="Стол турнира: перезапуск и реванш — только через менеджер турнира" style={{ padding: '2px 10px', borderRadius: 999, fontSize: 12, fontWeight: 700, background: 'var(--surface-2)' }}>🏆 стол турнира</span>}
            <span style={{ fontSize: 11, opacity: 0.45 }}>#{r.id}</span>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
            {chips.map((c, i) => <span key={i} style={{ fontSize: 12, padding: '2px 9px', borderRadius: 8, background: 'var(--surface-2)', border: '1px solid var(--border-soft)', whiteSpace: 'nowrap' }}>{c}</span>)}
          </div>
        </div>
        <button onClick={onCopy} title="Скопировать код" style={{ textAlign: 'right', background: 'transparent', border: '1px dashed var(--border)', borderRadius: 12, padding: '6px 14px', cursor: 'pointer', color: 'var(--text)' }}>
          <div style={{ fontSize: 11, opacity: 0.55 }}>Код для подключения</div>
          <div style={{ fontFamily: 'monospace', fontSize: 26, fontWeight: 800, letterSpacing: 4, lineHeight: 1.15 }}>{r.joinCode}</div>
          <div style={{ fontSize: 11, opacity: 0.55 }}>⧉ скопировать</div>
        </button>
      </div>

      {/* игроки */}
      <div style={{ marginTop: 12 }}>
        <div style={{ fontSize: 12, opacity: 0.6, marginBottom: 6 }}>
          Игроки <b style={{ color: 'var(--text)' }}>{players.length}</b> / {maxPlayers}{players.length > 0 && players.some((p: any) => !p.online) ? ` · офлайн: ${players.filter((p: any) => !p.online).length}` : ''}
          {r.status === 'lobby' && <> · готовы <b style={{ color: 'var(--text)' }}>{players.filter((p: any) => p.ready).length}</b></>}
        </div>
        {players.length === 0 ? (
          <div style={{ fontSize: 13, opacity: 0.55, padding: '8px 0' }}>Никто ещё не подключился — выведите комнату на ТВ и назовите код.</div>
        ) : (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {players.map((p: any) => {
              const team = balance?.sides[p.userId];
              return (
                <span key={p.userId} title={`${p.nickname}${p.isModerator ? ' · модератор' : ''}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 10px 4px 6px', borderRadius: 999, background: 'var(--surface-2)', border: `1px solid ${team ? (team === 'red' ? 'rgba(239,68,68,0.5)' : 'rgba(59,130,246,0.5)') : 'var(--border-soft)'}`, fontSize: 13, opacity: p.online ? 1 : 0.5 }}>
                  <span style={{ width: 22, height: 22, borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: team ? (team === 'red' ? 'rgba(239,68,68,0.9)' : 'rgba(59,130,246,0.9)') : 'var(--accent)', color: '#fff', fontSize: 12, fontWeight: 800 }}>{p.avatarEmoji || (p.nickname || '?').slice(0, 1).toUpperCase()}</span>
                  {p.nickname}
                  {p.isModerator && <span title="Модератор">👑</span>}
                  {r.status === 'lobby' && <span style={{ color: p.ready ? 'var(--ok)' : 'var(--text-muted)', fontSize: 11 }}>{p.ready ? '✓ готов' : 'ждёт'}</span>}
                </span>
              );
            })}
          </div>
        )}
      </div>

      {/* ход боя */}
      {r.status === 'playing' && (
        <div style={{ marginTop: 10, padding: '8px 12px', borderRadius: 10, background: 'var(--bg-deep)', fontSize: 13, display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center' }}>
          {match ? (
            <>
              <span style={{ fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{match.countdownLeft > 0 ? `Отсчёт: ${Math.ceil(match.countdownLeft)}` : match.paused ? 'Пауза' : `Осталось ${fmtClock(match.timeLeft)}`}</span>
              {match.gameMode && <span style={{ opacity: 0.6 }}>{GAME_MODES.find(g => g.id === match.gameMode)?.name}</span>}
            </>
          ) : <span style={{ opacity: 0.7 }}>Партия идёт — ходите на общем экране или в «Истории».</span>}
          <span style={{ marginLeft: 'auto', fontSize: 12, opacity: 0.6 }}>Состояние на ТВ и телефонах — в реальном времени</span>
        </div>
      )}

      {/* действия */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 14 }}>
        {r.status === 'lobby' && (
          <>
            <button onClick={onStart} disabled={!canStart} title={startHint} style={{ ...actionBtn, background: 'var(--ok)', opacity: canStart ? 1 : 0.55 }}>▶ Старт</button>
            <span style={{ fontSize: 12, opacity: 0.6 }}>{startHint}</span>
          </>
        )}
        {r.status === 'playing' && (
          <button onClick={() => onPaused(!match?.paused)} style={actionBtn}>{match?.paused ? '▶ Продолжить' : '⏸ Пауза'}</button>
        )}
        {r.status === 'finished' && (
          <button onClick={onRestart} disabled={r.settings?.tournamentId != null} title={r.settings?.tournamentId != null ? 'Стол турнира — следующую партию запускает менеджер турнира' : ''} style={{ ...actionBtn, background: 'var(--ok)', opacity: r.settings?.tournamentId != null ? 0.5 : 1 }}>🔄 Реванш в лобби</button>
        )}
        {!closed && r.status !== 'playing' && !r.isActive && (
          <button onClick={onMakeActive} title="Показать комнату на общем экране с QR-кодом" style={actionBtn}>📺 На ТВ</button>
        )}
        {r.status === 'lobby' && (
          <button onClick={toggle('settings')} style={{ ...actionBtn, background: open('settings') ? 'var(--violet)' : undefined }}>⚙ Настройки</button>
        )}
        {teamsMode && r.status === 'lobby' && (
          <button onClick={toggle('teams')} style={{ ...actionBtn, background: open('teams') ? 'var(--violet)' : undefined }}>🔴🔵 Команды{balance && !balance.ok ? ' ⚠' : ''}</button>
        )}
        {!closed && (
          <button onClick={toggle('mods')} style={{ ...actionBtn, background: open('mods') ? 'var(--violet)' : undefined }}>👑 Модераторы</button>
        )}
        {!closed && (
          <button onClick={onClose} style={{ ...actionBtn, background: 'var(--danger)', marginLeft: 'auto' }}>Закрыть комнату</button>
        )}
      </div>

      {open('settings') && r.status === 'lobby' && (
        <div style={{ marginTop: 14, padding: 16, borderRadius: 12, background: 'var(--surface-2)', border: '1px solid var(--border-soft)' }}>
          <RoomSettingsPanel room={r} onSaved={onReload} />
        </div>
      )}
      {open('teams') && teamsMode && r.status === 'lobby' && (
        <div style={{ marginTop: 14, padding: 16, borderRadius: 12, background: 'var(--surface-2)', border: '1px solid var(--border-soft)' }}>
          <TeamsPanel room={r} balance={balance} onTeam={onTeam} />
        </div>
      )}
      {open('mods') && (
        <div style={{ marginTop: 14, padding: 16, borderRadius: 12, background: 'var(--surface-2)', border: '1px solid var(--border-soft)' }}>
          <ModeratorsPanel room={r} />
        </div>
      )}
    </div>
  );
}

/** Расстановка по командам для «Танков»: кто выбрал сам, кого расставил ведущий */
function TeamsPanel({ room, balance, onTeam }: { room: any; balance: any; onTeam: (userId: number, team: 'red' | 'blue' | null) => void }) {
  const prefs = parseTeamPrefs(room.settings?.teams);
  const players: any[] = room.players || [];
  const col = (team: 'red' | 'blue', label: string, color: string) => (
    <div style={{ flex: 1, minWidth: 220, padding: 12, borderRadius: 12, border: `1px solid ${color}66`, background: `${color}14` }}>
      <div style={{ fontWeight: 800, fontSize: 13, color, marginBottom: 8 }}>{label} · {players.filter((p: any) => balance.sides[p.userId] === team).length}</div>
      {players.filter((p: any) => balance.sides[p.userId] === team).map((p: any) => (
        <div key={p.userId} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '5px 0', borderBottom: '1px solid var(--border-soft)', fontSize: 13 }}>
          <span style={{ flex: 1 }}>{p.nickname}{prefs[p.userId] ? <span style={{ fontSize: 11, opacity: 0.55 }}> · выбрал сам</span> : <span style={{ fontSize: 11, opacity: 0.55 }}> · автодбор</span>}</span>
          <button onClick={() => onTeam(p.userId, team === 'red' ? 'blue' : 'red')} style={{ ...smallBtn, background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border)' }} title="Перевести в другую команду">→ {team === 'red' ? 'в синие' : 'в красные'}</button>
        </div>
      ))}
    </div>
  );
  return (
    <div>
      <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 6 }}>Команды · комната {room.joinCode}</div>
      <div style={{ fontSize: 12, opacity: 0.65, marginBottom: 10, lineHeight: 1.5 }}>
        Игроки выбирают сторону сами на телефоне; без выбора они добираются поровну. Вы можете перевести любого игрока — кнопка справа от имени.
        {balance && !balance.ok && <div style={{ color: 'var(--danger)', fontWeight: 700, marginTop: 4 }}>⚠ Команды не уравновешены: красных {balance.red}, синих {balance.blue}. Бой не начнётся, пока не станет поровну.</div>}
        {balance && balance.ok && <div style={{ color: 'var(--ok)', marginTop: 4 }}>Уравновешено: {balance.red} × {balance.blue}.{balance.bots > 0 ? ` Включая 🤖 ${balance.bots} ${plural(balance.bots, ['бота', 'ботов', 'ботов'])} — они встают в меньшую команду.` : ''}</div>}
        {balance && !balance.ok && balance.bots > 0 && <div style={{ fontSize: 12, opacity: 0.7, marginTop: 2 }}>🤖 Ботов: {balance.bots}. Измените число ботов или сторон в «Настройки», чтобы стало поровну.</div>}
      </div>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        {col('red', 'Красные', '#ef4444')}
        {col('blue', 'Синие', '#3b82f6')}
      </div>
      <button onClick={() => players.forEach((p: any) => prefs[p.userId] && onTeam(p.userId, null))} style={{ ...smallBtn, background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border)', marginTop: 10 }}>↺ Сбросить выбор игроков (все — автодбор)</button>
    </div>
  );
}

/** стороны по правилам движка: выбранные — как выбрали, остальные добираются в меньшую команду */
function teamBalance(room: any): { ok: boolean; red: number; blue: number; bots: number; sides: Record<number, 'red' | 'blue'> } {
  const humans: Array<{ userId: number; nickname: string }> = (room.players || []).map((p: any) => ({ userId: p.userId, nickname: String(p.nickname || '') }));
  // боты добирают меньшую сторону — баланс считаем по всем машинам
  const all = matchParticipants(humans, room.settings || {});
  const sides = resolveTeams(all, 'teams', parseTeamPrefs(room.settings?.teams));
  const out: Record<number, 'red' | 'blue'> = {};
  humans.forEach((p, i) => { out[p.userId] = sides[i]; });
  const red = sides.filter(t => t === 'red').length, blue = sides.length - red;
  return { ok: red === blue, red, blue, bots: all.length - humans.length, sides: out };
}

/** короткие плашки настроек комнаты */
function roomChips(r: any): string[] {
  const s = r.settings || {};
  const out: string[] = [];
  if (r.gameModuleId === 'tanks') {
    const gm: GameMode | undefined = GAME_MODES.find(g => g.id === (s.gameMode || 'deathmatch'))?.id as GameMode | undefined;
    const teamsOnly = s.gameMode === 'squads' || s.gameMode === 'ctf';
    out.push(teamsOnly || s.mode === 'teams' ? 'Команды' : 'Каждый за себя');
    if (s.gameMode && s.gameMode !== 'deathmatch') out.push(GAME_MODES.find(g => g.id === s.gameMode)?.name || s.gameMode);
    out.push(`${s.gameMode === 'blitz' ? 60 : Math.round(s.durationS || 180)} с`);
    if (MAPS[Number(s.mapId) || 0]) out.push(`карта ${MAPS[Number(s.mapId) || 0].name}`);
    if (s.weather && s.weather !== 'auto') out.push(WEATHER_SHORT[s.weather] || s.weather);
    out.push(s.upgrades === 'off' ? 'без улучшений' : s.upgrades === 'cap2' ? 'улучшения ≤ 2 ур.' : 'с улучшениями');
    out.push(s.powerups === false ? 'без бонусов' : 'с бонусами');
    if (Number(s.bots) > 0) out.push(`🤖 ${Number(s.bots)}`);
    if (s.artillery && s.artillery !== 'off') out.push('💣 обстрел');
    void gm;
  } else if (isDuelModule(r.gameModuleId)) {
    out.push(chessRoomLabel(s));
  } else if (r.gameModuleId === 'mountain_aul') {
    const preset = AUL_PRESETS.find(p => p.id === 'standard');
    void preset;
    out.push(`альмастов ${s.mafiaCount ?? 1}`);
    if (s.speechesEnabled === false) out.push('без выступлений');
    out.push(`день ${Math.round((s.daySeconds ?? 120) / 60)} мин`);
  }
  return out.filter(Boolean);
}
const WEATHER_SHORT: Record<string, string> = { clear: 'ясно', rain: 'дождь', fog: 'туман', night: 'ночь', snow: 'снег' };
function fmtClock(sec: number) { const t = Math.max(0, Math.round(sec)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; }
function plural(n: number, forms: [string, string, string]) { const m10 = n % 10, m100 = n % 100; return m10 === 1 && m100 !== 11 ? forms[0] : m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20) ? forms[1] : forms[2]; }

/** Простое подтверждение «да / нет» (вместо системного confirm) */
function ConfirmDialog({ title, text, confirmLabel, danger, onConfirm, onCancel }: { title: string; text: string; confirmLabel: string; danger?: boolean; onConfirm: () => Promise<void>; onCancel: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <div onClick={onCancel} style={{ position: 'fixed', inset: 0, zIndex: 10000, background: 'rgba(2,6,23,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }} role="dialog" aria-modal="true">
      <div onClick={e => e.stopPropagation()} style={{ width: 'min(460px, 100%)', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 16, padding: 20, boxShadow: '0 20px 60px rgba(0,0,0,0.35)' }}>
        <div style={{ fontSize: 17, fontWeight: 800, marginBottom: 8 }}>{title}</div>
        <div style={{ fontSize: 14, opacity: 0.8, lineHeight: 1.5 }}>{text}</div>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 18 }}>
          <button onClick={onCancel} style={{ ...actionBtn, background: 'var(--surface-2)' }}>Отмена</button>
          <button onClick={async () => { setBusy(true); try { await onConfirm(); } finally { setBusy(false); } }} disabled={busy} style={{ ...actionBtn, background: danger ? 'var(--danger)' : 'var(--ok)', opacity: busy ? 0.6 : 1 }}>{busy ? '…' : confirmLabel}</button>
        </div>
      </div>
    </div>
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
/** кнопка действия в карточке: нейтральная, цвет — через background */
const actionBtn: CSSProperties = {
  padding: '8px 14px', fontSize: 13, fontWeight: 700,
  background: 'var(--surface-2)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 10, cursor: 'pointer',
  transition: 'filter 120ms, transform 80ms',
};
const linkBtn: CSSProperties = {
  background: 'transparent', border: 'none', color: 'var(--text)', cursor: 'pointer', padding: '4px 6px', opacity: 0.8,
};
const btn: CSSProperties = {
  padding: '10px 18px', fontSize: 14, fontWeight: 700,
  background: 'linear-gradient(90deg,var(--accent),var(--violet))', color: 'var(--accent-text)',
  border: 'none', borderRadius: 9, cursor: 'pointer',
};
const smallBtn: CSSProperties = {
  padding: '6px 10px', fontSize: 12, fontWeight: 700,
  background: 'var(--accent)', color: 'var(--on-accent)', border: 'none', borderRadius: 6, cursor: 'pointer',
};