import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { QRCodeCanvas } from 'qrcode.react';
import { SERVER_URL, WS_URL, resolveAssetUrl } from './api';
import { MountainAulGameScreen } from './MountainAul';
import {
  speak, initSpeech, stopSpeaking, getEffectiveVoiceConfig, saveLocalVoiceConfig,
  resetLocalVoiceConfig, hasLocalOverride, applyRoomVoiceSettings, listVoices,
  isSpeechSupported, hasRuVoices, type VoiceConfig,
} from './speech';
import { pickLobbyPhrase } from './tvPhrases';

interface EmotePopup { id: number; nickname: string; emoteId: string; }
interface EventBanner { id: number; text: string; kind: 'info' | 'finish' | 'big'; }
interface PlayLink { ip: string; url: string; label: string; }

function buildPlayUrls(ips: string[], code?: string): PlayLink[] {
  const loc = window.location;
  const proto = loc.protocol;
  const tvPort = loc.port;
  const host = loc.hostname;
  const isViteDev = tvPort === '5173' || tvPort === '5174' || tvPort === '5175';
  const list = ips.length ? ips : [host];
  return list.map(ip => {
    const base = !isViteDev
      ? `${proto}//${ip}${tvPort ? ':' + tvPort : ''}/play`
      : `${proto}//${ip}:5174/play`;
    const url = code ? `${base}?code=${code}` : base;
    return {
      ip, url,
      label: isViteDev ? `${ip}:5174` : `${ip}${tvPort ? ':' + tvPort : ''}`,
    };
  });
}

function previewAulRoles(n: number, rawSettings: any) {
  const s = rawSettings || {};
  const mafiaCfg = Math.max(1, parseInt(s.mafiaCount ?? '1', 10) || 1);
  const docCfg = parseInt(s.doctorCount ?? '1', 10) || 0;
  const comCfg = parseInt(s.commissarCount ?? '1', 10) || 0;
  const misCfg = parseInt(s.mistressCount ?? '1', 10) || 0;
  const tamCfg = parseInt(s.tamadaCount ?? '0', 10) || 0;

  let mafia = Math.max(1, Math.min(mafiaCfg, Math.floor((n - 1) / 2), 10));
  let doctor = n >= 5 ? Math.min(docCfg, n >= 16 ? 3 : n >= 9 ? 2 : 1) : 0;
  let commissar = n >= 5 ? Math.min(comCfg, n >= 16 ? 3 : n >= 9 ? 2 : 1) : 0;
  let mistress = n >= 8 ? Math.min(misCfg, n >= 20 ? 2 : 1) : 0;
  let tamada = n >= 10 ? Math.min(tamCfg, n >= 20 ? 2 : 1) : 0;
  while (mafia + doctor + commissar + mistress + tamada >= n && (doctor + commissar + mistress + tamada) > 0) {
    if (tamada > 0) tamada--;
    else if (mistress > 0) mistress--;
    else if (commissar > 0) commissar--;
    else if (doctor > 0) doctor--;
    else break;
  }
  const civilians = Math.max(0, n - mafia - doctor - commissar - mistress - tamada);
  return { mafia, doctor, commissar, mistress, tamada, civilians };
}

/** Приблизительная длительность одного раунда «аула» в секундах */
function estimateRoundSeconds(rawSettings: any, players: number) {
  const s = rawSettings || {};
  const num = (v: any, d: number) => parseInt(v ?? d, 10) || d;
  const activeRoles = (s.mafiaCount > 0 || s.mafiaCount === undefined ? 1 : 0)
    + (num(s.doctorCount, 1) > 0 ? 1 : 0)
    + (num(s.commissarCount, 1) > 0 ? 1 : 0)
    + (num(s.mistressCount, 1) > 0 ? 1 : 0);
  const night = num(s.stageSeconds, 20) * Math.max(1, activeRoles) + num(s.morningSeconds, 15);
  const speeches = s.speechesEnabled !== false ? num(s.speechSeconds, 25) * players : 0;
  const day = speeches + num(s.daySeconds, 120) + num(s.votingSeconds, 30) + num(s.voteResultSeconds, 15);
  // раундов обычно 2–4 в зависимости от числа игроков
  const rounds = players >= 25 ? 6 : players >= 12 ? 5 : players >= 8 ? 4 : players >= 5 ? 3 : 2;
  return {
    perDay: day,
    perNight: night,
    total: (night + day) * rounds + num(s.revealSeconds, 30),
  };
}

function App() {
  const [room, setRoom] = useState<any>(null);
  const [gamePublic, setGamePublic] = useState<any>(null);
  const [emotes, setEmotes] = useState<EmotePopup[]>([]);
  const [banners, setBanners] = useState<EventBanner[]>([]);
  const [lanIps, setLanIps] = useState<string[]>([]);
  const [liveBoard, setLiveBoard] = useState<any>(null);
  const [collectiveCase, setCollectiveCase] = useState<any>(null);
  const [voicePanelOpen, setVoicePanelOpen] = useState(false);
  const socketRef = useRef<Socket | null>(null);
  const prevPlayersRef = useRef<number>(0);
  const prevSettingsRef = useRef<string>('');
  const prevRoomIdRef = useRef<number | null>(null);

  function pushBanner(text: string, kind: EventBanner['kind'] = 'info', ms = 2500) {
    const id = Date.now() + Math.random();
    setBanners(prev => [...prev, { id, text, kind }]);
    setTimeout(() => setBanners(prev => prev.filter(b => b.id !== id)), ms);
  }

  function speakLobby(text: string) {
    if (!text) return;
    speak(text, { interrupt: false });
  }

  async function loadActive(s?: Socket) {
    try {
      const res = await fetch(`${SERVER_URL}/api/tv/active`, { credentials: 'include' });
      const data = await res.json();
      setRoom(data.room);
      setGamePublic(data.gamePublic);
      if (data.room && (s || socketRef.current)) {
        (s || socketRef.current)!.emit('tv:subscribe', { roomId: data.room.id });
      }
    } catch (e) { console.error(e); }
  }

  async function loadLiveBoard() {
    try {
      const res = await fetch(`${SERVER_URL}/api/tv/live-board`, { credentials: 'include' });
      const d = await res.json();
      setLiveBoard(d);
    } catch {}
  }

  useEffect(() => {
    initSpeech();
    fetch(`${SERVER_URL}/api/network`)
      .then(r => r.json())
      .then(d => { if (Array.isArray(d.ips)) setLanIps(d.ips); })
      .catch(() => {});

    loadLiveBoard();
    const poll = setInterval(loadLiveBoard, 10000);

    const s = io(WS_URL, { withCredentials: true, transports: ['websocket', 'polling'] });
    socketRef.current = s;

    s.on('connect', () => loadActive(s));
    s.on('tv:active-changed', () => loadActive(s));
    s.on('room:state', (st: any) => setRoom(st));
    s.on('game:public', (g: any) => setGamePublic(g));
    s.on('game:finished', () => {
      pushBanner('🏆 Матч завершён!', 'finish', 4000);
      setGamePublic(null);
    });
    s.on('room:closed', () => {
      setRoom(null);
      setGamePublic(null);
      setCollectiveCase(null);
    });
    s.on('session:end-all', () => loadActive(s));

    s.on('emote:show', (e: any) => {
      const id = Date.now() + Math.random();
      setEmotes(prev => [...prev, { id, nickname: e.nickname, emoteId: e.emoteId }]);
      setTimeout(() => setEmotes(prev => prev.filter(x => x.id !== id)), 3000);
    });

    s.on('game:event', (ev: any) => {
      if (ev.type === 'paused') pushBanner('⏸ Матч на паузе');
      else if (ev.type === 'resumed') pushBanner('▶ Матч продолжен');
      else if (ev.type === 'timer_extended') pushBanner(`⏱ Таймер +${ev.data?.seconds} сек`);
      else if (ev.type === 'finished') pushBanner('🏆 Матч завершён!', 'finish', 4000);
    });

    s.on('collective-case:update', (cc: any) => setCollectiveCase(cc));
    s.on('collective-case:opened', (cc: any) => {
      setCollectiveCase(cc);
      if (cc?.result?.prize) {
        pushBanner(
          `🎁 ${cc.result.prize.itemName} — ${cc.result.winners.map((w: any) => w.nickname).join(', ')}`,
          'finish', 5000,
        );
      }
    });

    s.on('tournament:update', () => loadLiveBoard());

    return () => { clearInterval(poll); s.disconnect(); };
  }, []);

  // Озвучка событий лобби
  useEffect(() => {
    if (!room || room.status !== 'lobby') {
      prevPlayersRef.current = 0;
      prevSettingsRef.current = '';
      prevRoomIdRef.current = null;
      return;
    }
    const voiceOn = room.settings?.voiceEnabled !== false;

    // Смена комнаты / вход в лобби
    if (prevRoomIdRef.current !== room.id) {
      prevRoomIdRef.current = room.id;
      prevPlayersRef.current = room.players?.length || 0;
      prevSettingsRef.current = JSON.stringify(room.settings || {});
      if (voiceOn) speakLobby(`${pickLobbyPhrase('welcome')} Комната ${room.gameName}. Введите код ${room.joinCode} на телефоне.`);
      return;
    }

    // Новый игрок
    const count = room.players?.length || 0;
    if (count > prevPlayersRef.current) {
      const newest = room.players[count - 1];
      if (voiceOn) {
        speakLobby(newest ? pickLobbyPhrase('joined', { name: newest.nickname }) : 'Новый игрок присоединился.');
      }
      if (count === 3 && room.gameModuleId === 'mountain_aul' && voiceOn) {
        setTimeout(() => speakLobby(pickLobbyPhrase('enough')), 1200);
      }
      if (count === 50 && voiceOn) {
        setTimeout(() => speakLobby(pickLobbyPhrase('full')), 800);
      }
    }
    prevPlayersRef.current = count;

    // Смена настроек
    const sJson = JSON.stringify(room.settings || {});
    if (sJson !== prevSettingsRef.current) {
      prevSettingsRef.current = sJson;
      if (voiceOn) speakLobby(pickLobbyPhrase('settings'));
    }
  }, [room]);

  const playLink = room
    ? buildPlayUrls(lanIps, room.joinCode)[0]
    : buildPlayUrls(lanIps)[0];

  // Голос: настройки комнаты — базовые (локальные настройки ТВ их перекрывают)
  const rs = room?.settings || {};
  const roomVoice = {
    rate: rs.voiceRate,
    pitch: rs.voicePitch,
    volume: rs.voiceVolume,
    name: rs.voiceName ?? gamePublic?.settings?.voice?.name ?? '',
  };
  useEffect(() => {
    applyRoomVoiceSettings(roomVoice);
  }, [JSON.stringify(roomVoice)]);

  return (
    <div style={{ display: 'flex', height: '100vh', overflow: 'hidden', background: '#070912', color: '#e8ecf5' }}>
      <div style={{ flex: 1, overflow: 'auto', position: 'relative' }}>
        {emotes.length > 0 && (
          <div style={{ position: 'fixed', right: 360, bottom: 32, display: 'flex', flexDirection: 'column', gap: 12, zIndex: 9999 }}>
            {emotes.map(e => (
              <div key={e.id} style={{
                padding: '12px 20px', background: '#1c2030', borderRadius: 16,
                border: '1px solid #3b0764', display: 'flex', alignItems: 'center', gap: 12,
                fontSize: 28, boxShadow: '0 8px 24px rgba(0,0,0,0.5)',
              }}>
                <span style={{ fontSize: 36 }}>{e.emoteId}</span>
                <span style={{ fontSize: 16, opacity: 0.8 }}>{e.nickname}</span>
              </div>
            ))}
          </div>
        )}

        {banners.length > 0 && (
          <div style={{ position: 'fixed', top: 24, left: 0, right: 340, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, zIndex: 9999, pointerEvents: 'none' }}>
            {banners.map(b => (
              <div key={b.id} style={{
                padding: b.kind === 'finish' ? '20px 44px' : '12px 24px',
                background: b.kind === 'finish' ? '#166534' : '#7c3aed',
                borderRadius: 16,
                fontSize: b.kind === 'finish' ? 30 : 20,
                fontWeight: 700,
                boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
              }}>{b.text}</div>
            ))}
          </div>
        )}

        {!room ? (
          <WaitingScreen />
        ) : room.status === 'playing' && gamePublic ? (
          room.gameModuleId === 'mountain_aul'
            ? <MountainAulGameScreen room={room} game={gamePublic} />
            : <GameScreen room={room} game={gamePublic} />
        ) : (
          <LobbyScreen room={room} lanIps={lanIps} collectiveCase={collectiveCase} />
        )}
      </div>

      <aside style={{
        width: 320, borderLeft: '1px solid #1a2040', padding: 16,
        background: 'linear-gradient(180deg, #0a0e1f 0%, #070912 100%)',
        display: 'flex', flexDirection: 'column', gap: 14, overflow: 'auto',
      }}>
        <button
          onClick={() => { stopSpeaking(); setVoicePanelOpen(true); }}
          title="Настройки озвучки"
          style={{
            position: 'absolute', top: 16, right: 336, zIndex: 10000,
            padding: '8px 16px', fontSize: 14, fontWeight: 700,
            background: 'rgba(13,17,36,0.9)', color: '#e8ecf5',
            border: '1px solid #22d3ee55', borderRadius: 10, cursor: 'pointer',
          }}
        >
          ⚙ Голос
        </button>
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: 10, opacity: 0.55, letterSpacing: 2 }}>ЖИВОЕ ТАБЛО</div>
          <div style={{ fontSize: 16, fontWeight: 800, letterSpacing: 3, color: '#22d3ee' }}>АДЫГЭ</div>
        </div>

        {liveBoard?.tournament && (
          <SideCard title="🏆 Турнир" accent="#facc15">
            <div style={{ fontSize: 14, fontWeight: 700 }}>{liveBoard.tournament.name}</div>
            <div style={{ fontSize: 11, opacity: 0.65, marginTop: 4 }}>
              {liveBoard.tournament.status === 'active'
                ? `Раунд ${liveBoard.tournament.currentRound} / ${liveBoard.tournament.roundsPlanned}`
                : 'Ожидает старта'}
              {' · '}{liveBoard.tournament.participantsCount} участн.
            </div>
            {liveBoard.tournament.top?.length > 0 && (
              <div style={{ marginTop: 8 }}>
                {liveBoard.tournament.top.map((p: any, i: number) => (
                  <div key={i} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '2px 0' }}>
                    <span>#{i + 1} {p.nickname}</span>
                    <span style={{ color: '#facc15', fontWeight: 700 }}>{p.points}</span>
                  </div>
                ))}
              </div>
            )}
          </SideCard>
        )}

        {collectiveCase && collectiveCase.status === 'collecting' && (
          <SideCard title="🎁 Коллективный кейс" accent="#ec4899">
            <div style={{ fontSize: 13, fontWeight: 700 }}>{collectiveCase.caseName}</div>
            <div style={{ fontSize: 11, opacity: 0.65, marginTop: 4 }}>
              Ключей: {collectiveCase.keysCollected} / {collectiveCase.keysNeeded}
            </div>
            <div style={{ marginTop: 6, height: 8, background: '#0a0e1f', borderRadius: 4, overflow: 'hidden' }}>
              <div style={{
                width: `${Math.min(100, (collectiveCase.keysCollected / collectiveCase.keysNeeded) * 100)}%`,
                height: '100%', background: 'linear-gradient(90deg,#ec4899,#8b5cf6)',
                boxShadow: '0 0 10px #ec4899',
              }} />
            </div>
          </SideCard>
        )}

        <SideCard title="💰 Топ жьгъе" accent="#22d3ee">
          {liveBoard?.topEarners?.length === 0 && (
            <div style={{ fontSize: 11, opacity: 0.5 }}>Сегодня ещё никого</div>
          )}
          {liveBoard?.topEarners?.map((e: any, i: number) => (
            <div key={e.userId} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '4px 0' }}>
              <span><span style={{ opacity: 0.5 }}>#{i + 1}</span> {e.nickname}</span>
              <span style={{ color: '#22d3ee', fontWeight: 700 }}>+{e.earned}</span>
            </div>
          ))}
        </SideCard>

        <SideCard title="🏅 Достижения" accent="#8b5cf6">
          {liveBoard?.latestAchievements?.length === 0 && (
            <div style={{ fontSize: 11, opacity: 0.5 }}>Пока пусто</div>
          )}
          {liveBoard?.latestAchievements?.map((a: any, i: number) => (
            <div key={i} style={{ fontSize: 11, padding: '3px 0' }}>
              <b>{a.nickname}</b> <span style={{ opacity: 0.7 }}>→ {a.name}</span>
            </div>
          ))}
        </SideCard>

        {playLink && (
          <div style={{ marginTop: 'auto', padding: 10, background: '#0a0e1f', borderRadius: 12, textAlign: 'center', border: '1px solid #1a2040' }}>
            <div style={{ fontSize: 10, opacity: 0.55, letterSpacing: 2, marginBottom: 6 }}>ВОЙТИ С ТЕЛЕФОНА</div>
            <div style={{ background: '#fff', padding: 8, borderRadius: 10, display: 'inline-block' }}>
              <QRCodeCanvas value={playLink.url} size={150} />
            </div>
            <div style={{ fontSize: 11, color: '#22d3ee', marginTop: 6, fontWeight: 700 }}>{playLink.label}</div>
            {room && (
              <div style={{ fontSize: 11, opacity: 0.7, marginTop: 4 }}>
                Код: <b style={{ color: '#facc15', letterSpacing: 2 }}>{room.joinCode}</b>
              </div>
            )}
          </div>
        )}
      </aside>

      {voicePanelOpen && (
        <VoiceSettingsPanel
          roomVoice={roomVoice}
          onClose={() => setVoicePanelOpen(false)}
        />
      )}
    </div>
  );
}

function SideCard({ title, accent, children }: { title: string; accent: string; children: any }) {
  return (
    <div style={{
      padding: 12, background: '#0d1124', borderRadius: 12,
      border: `1px solid ${accent}44`, boxShadow: `0 0 16px ${accent}11`,
    }}>
      <div style={{ fontSize: 11, fontWeight: 700, color: accent, marginBottom: 8, letterSpacing: 1 }}>{title}</div>
      {children}
    </div>
  );
}

function WaitingScreen() {
  return (
    <div style={{
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
      minHeight: '100vh', padding: 40, gap: 18, position: 'relative', overflow: 'hidden',
      background: 'radial-gradient(circle at 50% 35%, #101426, #070912)',
    }}>
      <style>{`
        @keyframes tv-float { 0%, 100% { transform: translateY(0) rotate(-4deg); } 50% { transform: translateY(-14px) rotate(5deg); } }
        @keyframes tv-glow { 0%, 100% { filter: drop-shadow(0 0 20px rgba(168,85,247,0.5)); } 50% { filter: drop-shadow(0 0 55px rgba(168,85,247,0.9)); } }
        @keyframes tv-embers { 0% { transform: translateY(0); opacity: 0; } 15% { opacity: 0.9; } 100% { transform: translateY(-90vh) translateX(30px); opacity: 0; } }
        @keyframes tv-fade { from { opacity: 0; transform: translateY(18px); } to { opacity: 1; transform: translateY(0); } }
        .tv-anim { animation: tv-fade 0.7s ease-out both; }
      `}</style>
      {/* искры костра */}
      {Array.from({ length: 14 }, (_, i) => (
        <div key={i} style={{
          position: 'absolute', left: `${(i * 71) % 100}%`, bottom: -10,
          width: 5 + (i % 3) * 2, height: 5 + (i % 3) * 2, borderRadius: '50%',
          background: i % 2 ? '#fbbf24' : '#f97316',
          boxShadow: '0 0 10px #fbbf24',
          animation: `tv-embers ${4 + (i % 5)}s linear ${i * 0.6}s infinite`,
        }} />
      ))}
      <div style={{ fontSize: 96, animation: 'tv-float 5s ease-in-out infinite, tv-glow 3s ease-in-out infinite' }}>🏔</div>
      <h1 className="tv-anim" style={{ fontSize: 76, margin: 0, letterSpacing: 10, color: '#e8ecf5', textShadow: '0 0 40px rgba(168,85,247,0.5)', animationDelay: '0.1s' }}>АДЫГЭ</h1>
      <div className="tv-anim" style={{ fontSize: 22, opacity: 0.75, animationDelay: '0.25s' }}>Нет активной комнаты</div>
      <div className="tv-anim" style={{ fontSize: 15, opacity: 0.5, animationDelay: '0.4s' }}>Создайте комнату в админке — и горцы соберутся у костра</div>
    </div>
  );
}

function PlayerRow({ p }: { p: any }) {
  return (
    <div style={{
      padding: '16px 22px', background: '#1c2030', borderRadius: 14,
      border: p.ready ? '2px solid #4ade80' : '2px solid #2a3042',
      minWidth: 190, display: 'flex', alignItems: 'center', gap: 14,
      boxShadow: '0 4px 16px rgba(0,0,0,0.3)',
    }}>
      {p.avatarUrl ? (
        <img src={resolveAssetUrl(p.avatarUrl) || ''} alt=""
          style={{ width: 44, height: 44, borderRadius: '50%', border: '2px solid #22d3ee', objectFit: 'cover' }} />
      ) : p.avatarEmoji ? (
        <div style={{ fontSize: 34 }}>{p.avatarEmoji}</div>
      ) : (
        <div style={{ fontSize: 30 }}>👤</div>
      )}
      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{ fontSize: 22, fontWeight: 700 }}>{p.nickname}</div>
          {p.isModerator && <span style={{ fontSize: 14, color: '#facc15' }}>⚙</span>}
        </div>
        {p.titleName && (
          <div style={{ fontSize: 13, color: p.titleColor || '#facc15', marginTop: 2 }}>{p.titleName}</div>
        )}
        <div style={{ fontSize: 11, opacity: p.online ? 0.7 : 0.4, marginTop: 2 }}>
          {p.online ? '● в сети' : '○ не в сети'}
        </div>
      </div>
    </div>
  );
}

function LobbyScreen({ room, lanIps, collectiveCase }: any) {
  const links = buildPlayUrls(lanIps, room.joinCode);
  const isAul = room.gameModuleId === 'mountain_aul';
  const rolesPreview = isAul ? previewAulRoles(room.players.length, room.settings) : null;
  const timeEst = isAul ? estimateRoundSeconds(room.settings, room.players.length) : null;
  const s = room.settings || {};

  return (
    <div style={{ padding: 36, minHeight: '100vh', display: 'flex', flexDirection: 'column', gap: 24, background: isAul ? 'radial-gradient(circle at 30% 20%, #1e1b4b, #05060c)' : 'transparent' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h1 style={{ fontSize: 52, margin: 0, fontWeight: 900, letterSpacing: 2 }}>
            {room.gameName}
          </h1>
          <div style={{ fontSize: 15, opacity: 0.6, marginTop: 6 }}>
            Лобби · ожидание горцев · {room.players.length} в ауле
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <div style={{ fontSize: 28, padding: '12px 28px', background: '#1c2030', borderRadius: 18, border: '1px solid #2a3042' }}>
            Код: <b style={{ letterSpacing: 8, color: '#facc15' }}>{room.joinCode}</b>
          </div>
        </div>
      </div>

      <div style={{ flex: 1, display: 'flex', gap: 28 }}>
        {/* Левая часть — игроки */}
        <div style={{ flex: 1.2, display: 'flex', flexDirection: 'column', gap: 16 }}>
          <h2 style={{ fontSize: 28, margin: 0, opacity: 0.9 }}>Горцы в ауле ({room.players.length})</h2>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignContent: 'flex-start' }}>
            {room.players.map((p: any) => <PlayerRow key={p.userId} p={p} />)}
            {room.players.length === 0 && (
              <div style={{ opacity: 0.55, fontSize: 20, padding: 20, border: '1px dashed #2a3042', borderRadius: 16 }}>
                Пока никто не подключился. Отсканируйте QR справа.
              </div>
            )}
          </div>

          {collectiveCase && collectiveCase.status === 'collecting' && (
            <div style={{ padding: 16, background: '#12172e', borderRadius: 16, border: '1px solid #ec489955', marginTop: 8 }}>
              <div style={{ fontSize: 13, color: '#ec4899', fontWeight: 700, marginBottom: 6 }}>
                🎁 Коллективный кейс: {collectiveCase.caseName}
              </div>
              <div style={{ fontSize: 13, opacity: 0.8 }}>
                Ключей: {collectiveCase.keysCollected} / {collectiveCase.keysNeeded}
              </div>
            </div>
          )}
        </div>

        {/* Правая часть — QR + настройки + роли */}
        <div style={{ width: 380, display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{
            padding: 18, background: '#0d1124', borderRadius: 18, border: '1px solid #22d3ee33',
            textAlign: 'center',
          }}>
            <div style={{ fontSize: 12, opacity: 0.6, letterSpacing: 2, marginBottom: 8 }}>
              ВОЙТИ С ТЕЛЕФОНА
            </div>
            <div style={{ background: '#fff', padding: 12, borderRadius: 14, display: 'inline-block' }}>
              <QRCodeCanvas value={links[0]?.url || ''} size={links.length > 1 ? 180 : 240} />
            </div>
            <div style={{ fontSize: 14, marginTop: 10, fontWeight: 700, color: '#22d3ee' }}>
              {links[0]?.label}
            </div>
            <div style={{ fontSize: 13, opacity: 0.75, marginTop: 4 }}>
              или введите код <b style={{ color: '#facc15', letterSpacing: 2 }}>{room.joinCode}</b>
            </div>
          </div>

          {isAul && (
            <div style={{
              padding: 16, background: 'linear-gradient(145deg, #12172e, #1a1230)',
              borderRadius: 18, border: '1px solid #a855f766',
              boxShadow: '0 0 24px rgba(168,85,247,0.15)',
            }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: '#a855f7', marginBottom: 10, letterSpacing: 1 }}>
                🎭 РАСПРЕДЕЛЕНИЕ РОЛЕЙ (предпросмотр)
              </div>
              {rolesPreview && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 14 }}>
                  <div style={{ padding: 8, borderRadius: 8, background: 'rgba(239,68,68,0.12)', border: '1px solid #ef444455' }}>
                    🌑 Чужаков: <b>{rolesPreview.mafia}</b>
                  </div>
                  <div style={{ padding: 8, borderRadius: 8, background: 'rgba(96,165,250,0.12)', border: '1px solid #60a5fa55' }}>
                    🔍 Следопыт: <b>{rolesPreview.commissar}</b>
                  </div>
                  <div style={{ padding: 8, borderRadius: 8, background: 'rgba(74,222,128,0.12)', border: '1px solid #4ade8055' }}>
                    💊 Лекарь: <b>{rolesPreview.doctor}</b>
                  </div>
                  <div style={{ padding: 8, borderRadius: 8, background: 'rgba(236,72,153,0.12)', border: '1px solid #ec489955' }}>
                    🎭 Заговорщик: <b>{rolesPreview.mistress}</b>
                  </div>
                  <div style={{ gridColumn: 'span 2', padding: 8, borderRadius: 8, background: 'rgba(148,163,184,0.12)', border: '1px solid #94a3b855' }}>
                    🏔 Простых горцев: <b>{rolesPreview.civilians}</b>
                    {rolesPreview.tamada > 0 && <> · 🎩 Тхамада: <b>{rolesPreview.tamada}</b></>}
                  </div>
                </div>
              )}

              <div style={{ marginTop: 12, fontSize: 12, opacity: 0.75, lineHeight: 1.6 }}>
                <div>🌙 Ход роли ночью: {s.stageSeconds ?? 20}с · ☀️ Утро: {s.morningSeconds ?? 15}с</div>
                <div>
                  🎤 Выступления: {s.speechesEnabled === false ? 'выкл' : `${s.speechSeconds ?? 25}с / игрок`}
                  {' · '}💬 Обсуждение: {s.daySeconds ?? 120}с · 🗳 Голосование: {s.votingSeconds ?? 30}с
                </div>
                <div>
                  🎭 Раздача ролей: {s.revealSeconds ?? 30}с · 🔊 Озвучка: {s.voiceEnabled !== false ? 'вкл' : 'выкл'}
                </div>
                {timeEst && (
                  <div style={{ marginTop: 6, color: '#facc15' }}>
                    ⏱ Раунд на {room.players.length} горцев ≈ {Math.max(1, Math.round(timeEst.total / 60))} мин
                    (ночь ≈ {Math.round(timeEst.perNight)}с, день ≈ {Math.round(timeEst.perDay / 60)} мин)
                  </div>
                )}
              </div>
            </div>
          )}

          <div style={{
            padding: 14, background: '#12172e', borderRadius: 14, border: '1px solid #2a3042',
            fontSize: 13, opacity: 0.75, textAlign: 'center',
          }}>
            Старт игры — из админки. Настройки можно менять до старта.
          </div>
        </div>
      </div>
    </div>
  );
}

function GameScreen({ room, game }: any) {
  const turnPlayer = game.players?.find((p: any) => p.userId === game.turnUserId);
  return (
    <div style={{ padding: 40, minHeight: '100vh' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 32 }}>
        <h1 style={{ fontSize: 40, margin: 0 }}>{room.gameName}</h1>
        <div style={{ fontSize: 20, opacity: 0.7 }}>
          Раунд {game.round} {turnPlayer && <>· Ходит: <b style={{ color: '#facc15' }}>{turnPlayer.nickname}</b></>}
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
        {game.players?.map((p: any) => {
          const rp = room.players.find((x: any) => x.userId === p.userId);
          return (
            <div key={p.userId} style={{
              padding: 20, background: '#1c2030', borderRadius: 14,
              outline: p.userId === game.turnUserId ? '3px solid #facc15' : 'none',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {rp?.avatarUrl ? (
                  <img src={resolveAssetUrl(rp.avatarUrl) || ''} alt=""
                    style={{ width: 26, height: 26, borderRadius: '50%', objectFit: 'cover' }} />
                ) : rp?.avatarEmoji ? (
                  <span style={{ fontSize: 22 }}>{rp.avatarEmoji}</span>
                ) : null}
                <span style={{ fontSize: 20, opacity: 0.8 }}>{p.nickname}</span>
                {rp?.titleName && (
                  <span style={{
                    fontSize: 11, padding: '2px 6px', borderRadius: 4,
                    background: '#2a3042', color: rp.titleColor || '#facc15',
                  }}>{rp.titleName}</span>
                )}
              </div>
              <div style={{ fontSize: 40, fontWeight: 700, color: '#facc15' }}>{p.score}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default App;

/* ==================== Панель настроек озвучки (ТВ) ==================== */

function VoiceSettingsPanel({ roomVoice, onClose }: { roomVoice: any; onClose: () => void }) {
  const [cfg, setCfg] = useState<VoiceConfig>(() => getEffectiveVoiceConfig());
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() => listVoices());
  const [hasOverride, setHasOverride] = useState(() => hasLocalOverride());
  const [tested, setTested] = useState(false);

  // голоса могли ещё не догрузиться
  useEffect(() => {
    const t1 = setTimeout(() => setVoices(listVoices()), 600);
    const t2 = setTimeout(() => setVoices(listVoices()), 2000);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, []);

  function upd(patch: Partial<VoiceConfig>) {
    const next = { ...cfg, ...patch };
    setCfg(next);
    saveLocalVoiceConfig(patch);
    setHasOverride(true);
  }

  function preview(text: string) {
    saveLocalVoiceConfig({});
    setTested(true);
    speak(text, { interrupt: true });
  }

  const ruCount = voices.filter(v => /^ru(-|_)?/i.test(v.lang)).length;

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 20000,
      background: 'rgba(0,0,0,0.75)', display: 'flex', alignItems: 'center', justifyContent: 'center',
    }} onClick={onClose}>
      <div
        onClick={e => e.stopPropagation()}
        style={{
          width: 640, maxHeight: '86vh', overflow: 'auto',
          background: 'linear-gradient(160deg, #12172e, #0a0e1f)',
          border: '1px solid #22d3ee55', borderRadius: 20, padding: 28,
          boxShadow: '0 20px 80px rgba(0,0,0,0.7)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 }}>
          <div style={{ fontSize: 24, fontWeight: 900, color: '#22d3ee' }}>🔊 Настройки озвучки</div>
          <button onClick={onClose} style={{
            padding: '8px 16px', fontSize: 14, fontWeight: 700,
            background: '#1c2030', color: '#e8ecf5',
            border: '1px solid #2a3042', borderRadius: 10, cursor: 'pointer',
          }}>Закрыть</button>
        </div>

        {!isSpeechSupported() && (
          <div style={{ padding: 12, borderRadius: 10, background: 'rgba(248,113,113,0.15)', border: '1px solid #f87171', fontSize: 14, marginBottom: 14 }}>
            В этом браузере синтез речи не поддерживается. Откройте ТВ в Chrome/Edge/Safari.
          </div>
        )}
        {isSpeechSupported() && voices.length > 0 && ruCount === 0 && (
          <div style={{ padding: 12, borderRadius: 10, background: 'rgba(250,204,21,0.12)', border: '1px solid rgba(250,204,21,0.5)', fontSize: 13, marginBottom: 14, color: '#facc15' }}>
            Русские голоса не найдены в системе. Установите русский голосовой пакет (Windows: Параметры → Время и язык → Речь) — иначе озвучка будет на другом языке.
          </div>
        )}

        {/* Вкл/выкл */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
          <button
            onClick={() => upd({ muted: !cfg.muted })}
            style={{
              padding: '10px 22px', fontSize: 15, fontWeight: 800, borderRadius: 12,
              border: 'none', cursor: 'pointer',
              background: cfg.muted ? '#7f1d1d' : '#14532d',
              color: '#fff',
            }}
          >
            {cfg.muted ? '🔇 Озвучка выключена — включить' : '🔊 Озвучка включена — выключить'}
          </button>
          <span style={{ fontSize: 12, opacity: 0.6 }}>Горячий переключатель ведущего</span>
        </div>

        {/* Выбор голоса */}
        <div style={{ marginBottom: 16 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: '#8ab4ff', marginBottom: 6 }}>Голос ведущего</div>
          <select
            value={cfg.voiceName}
            onChange={e => upd({ voiceName: e.target.value })}
            style={{ width: '100%', padding: 12, fontSize: 15, background: '#0a0e1f', color: '#e8ecf5', border: '1px solid #242b52', borderRadius: 10 }}
          >
            <option value="">Авто (лучший русский голос системы)</option>
            {voices.map(v => (
              <option key={v.name} value={v.name}>
                {v.name} — {v.lang}{/^ru(-|_)?/i.test(v.lang) ? ' 🇷🇺' : ''}
              </option>
            ))}
          </select>
          <div style={{ fontSize: 11, opacity: 0.55, marginTop: 4 }}>
            Найдено голосов: {voices.length}, русских: {ruCount}
          </div>
        </div>

        {/* Слайдеры */}
        <Slider label="Скорость речи" min={0.5} max={1.5} step={0.05}
          value={cfg.rate} onChange={v => upd({ rate: v })} format={v => v.toFixed(2) + 'x'} />
        <Slider label="Тон голоса" min={0.5} max={1.5} step={0.05}
          value={cfg.pitch} onChange={v => upd({ pitch: v })} format={v => v.toFixed(2)} />
        <Slider label="Громкость" min={0} max={1} step={0.05}
          value={cfg.volume} onChange={v => upd({ volume: v })} format={v => Math.round(v * 100) + '%'} />

        {/* Тест и сброс */}
        <div style={{ display: 'flex', gap: 10, marginTop: 18, flexWrap: 'wrap' }}>
          <button
            onClick={() => preview('Горцы! Ночь опускается на аул. Чужаки, сделайте свой выбор — осталось десять секунд.')}
            style={{
              padding: '12px 22px', fontSize: 15, fontWeight: 800, borderRadius: 12,
              background: 'linear-gradient(90deg,#22d3ee,#8b5cf6)', color: '#fff',
              border: 'none', cursor: 'pointer',
            }}
          >
            ▶ Проверить голос
          </button>
          {hasOverride && (
            <button
              onClick={() => { resetLocalVoiceConfig(); setCfg(getEffectiveVoiceConfig()); setHasOverride(false); setTested(false); }}
              style={{
                padding: '12px 22px', fontSize: 15, fontWeight: 700, borderRadius: 12,
                background: '#2a2a2a', color: '#e8ecf5', border: '1px solid #666', cursor: 'pointer',
              }}
            >
              ↺ Сбросить настройки ТВ (вернуть из комнаты)
            </button>
          )}
        </div>

        {tested && (
          <div style={{ fontSize: 12, opacity: 0.6, marginTop: 10 }}>
            Если тишина: проверьте громкость ТВ/монитора, включена ли озвучка выше, и что браузер
            разрешает автоплей звука (нажмите что-нибудь на странице, если требуется).
          </div>
        )}

        <div style={{ fontSize: 11, opacity: 0.5, marginTop: 16, lineHeight: 1.6 }}>
          Базовые настройки задаёт ведущий в админке (скорость/тон/громкость/голос комнаты).
          Здесь вы настраиваете голос именно этого ТВ — локальные настройки имеют приоритет.
        </div>
      </div>
    </div>
  );
}

function Slider({
  label, min, max, step, value, onChange, format,
}: {
  label: string; min: number; max: number; step: number;
  value: number; onChange: (v: number) => void; format: (v: number) => string;
}) {
  return (
    <div style={{ marginBottom: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 6 }}>
        <span style={{ fontWeight: 700, color: '#8ab4ff' }}>{label}</span>
        <span style={{ opacity: 0.75, fontVariantNumeric: 'tabular-nums' }}>{format(value)}</span>
      </div>
      <input
        type="range" min={min} max={max} step={step} value={value}
        onChange={e => onChange(parseFloat(e.target.value))}
        style={{ width: '100%', accentColor: '#22d3ee' }}
      />
    </div>
  );
}