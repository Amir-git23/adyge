// Диктор ТВ v2 — движок озвучки, переписанный с нуля.
//
// Проблемы старого движка, которые здесь устранены:
//   1) голос выбирался ЗАНОВО на каждую фразу → мужской и женский голоса перемешивались;
//   2) очередь не защищена от дублей → одна и та же фраза произносилась по нескольку раз;
//   3) cancel() + speak() в один кадр давали «заикание» и повтор хвоста фразы (баг Chromium);
//   4) если ТВ случайно открыт в двух вкладках, обе говорили одновременно.
//
// Решения v2:
//   • голос закрепляется ОДИН раз (с приоритетом мужских русских голосов) и не меняется;
//   • строгая одно-поточная очередь с поколениями (generation) — никакого двойного потока;
//   • дедупликация: та же фраза не повторяется дважды (ни в очереди, ни в пределах 9 секунд);
//   • длинные фразы режутся на предложения — Chromium не обрезает и не «залипает»;
//   • выбор лидера между вкладками (BroadcastChannel) — говорит только одна вкладка ТВ;
//   • watchdog: если синтез «замолчал на паузе» — возобновляем; завис — принудительно освобождаем.
//
// Приоритет настроек:
//   1) локальная панель настроек ТВ (кнопка ⚙, localStorage, только при override)
//   2) настройки комнаты из админки (voiceRate/voicePitch/voiceVolume/voiceName)
//   3) значения по умолчанию

const LS_KEY = 'adyge_voice_config';
const LS_OVERRIDE_KEY = 'adyge_voice_override';

export interface VoiceConfig {
  voiceName: string; // имя голоса; '' — авто (лучший мужской русский)
  rate: number;      // 0.5–1.5
  pitch: number;     // 0.5–1.5
  volume: number;    // 0–1
  muted: boolean;
}

export const DEFAULT_VOICE_CONFIG: VoiceConfig = {
  voiceName: '',
  rate: 0.9,
  pitch: 0.8,
  volume: 1,
  muted: false,
};

let roomConfig: Partial<VoiceConfig> = {};
let localConfig: Partial<VoiceConfig> | null = loadLocal();

function loadLocal(): Partial<VoiceConfig> | null {
  try {
    if (localStorage.getItem(LS_OVERRIDE_KEY) !== '1') return null;
    const raw = localStorage.getItem(LS_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function getEffectiveVoiceConfig(): VoiceConfig {
  return { ...DEFAULT_VOICE_CONFIG, ...roomConfig, ...(localConfig || {}) };
}

export function getVoiceConfig(): VoiceConfig {
  return getEffectiveVoiceConfig();
}

/** Настройки голоса из комнаты (базовые, перекрываются локальными) */
export function applyRoomVoiceSettings(v: any) {
  if (!v || typeof v !== 'object') return;
  roomConfig = {};
  if (typeof v.rate === 'number') roomConfig.rate = clamp(v.rate, 0.5, 1.5);
  if (typeof v.pitch === 'number') roomConfig.pitch = clamp(v.pitch, 0.5, 1.5);
  if (typeof v.volume === 'number') roomConfig.volume = clamp(v.volume, 0, 1);
  if (typeof v.name === 'string') roomConfig.voiceName = v.name.slice(0, 100);
}

function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v));
}

/** Сохранить локальные настройки ТВ (создаёт override) */
export function saveLocalVoiceConfig(cfg: Partial<VoiceConfig>) {
  const merged = { ...getEffectiveVoiceConfig(), ...cfg };
  localConfig = merged;
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(merged));
    localStorage.setItem(LS_OVERRIDE_KEY, '1');
  } catch {}
}

/** Убрать локальный override — снова слушать настройки комнаты */
export function resetLocalVoiceConfig() {
  localConfig = null;
  try {
    localStorage.removeItem(LS_KEY);
    localStorage.removeItem(LS_OVERRIDE_KEY);
  } catch {}
}

export function hasLocalOverride(): boolean {
  try { return localStorage.getItem(LS_OVERRIDE_KEY) === '1'; } catch { return false; }
}

// ==================== Лидер вкладок (защита от двойной озвучки) ====================
// Если ТВ открыт в двух вкладках — говорит только «лидер». Лидер — самая старая вкладка.
const TAB_CHANNEL = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('adyge-tv-voice') : null;
const tabId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const bornAtRef = Date.now();
let lastLeaderBeat = 0;      // когда лидер в последний раз подал признак жизни
let myBeatAt = 0;            // когда я последний раз объявлял себя

function iAmVoiceLeader(): boolean {
  if (!TAB_CHANNEL) return true;
  // лидер — вкладка с самым ранним временем запуска, которая подаёт признаки жизни
  const freshLeader = Date.now() - lastLeaderBeat < 4500;
  if (!freshLeader) {
    // никто не объявил себя — берём роль сами (и объявляемся)
    announceSelf();
    return true;
  }
  return false;
}

function announceSelf() {
  if (!TAB_CHANNEL) return;
  myBeatAt = Date.now();
  try { TAB_CHANNEL.postMessage({ type: 'beat', tabId, bornAt: bornAtRef }); } catch {}
}

if (TAB_CHANNEL) {
  TAB_CHANNEL.onmessage = (ev: MessageEvent) => {
    const d = ev.data || {};
    if (d.type !== 'beat' || d.tabId === tabId) return;
    // чужой beat: он лидер, если родился раньше меня ИЛИ я только появился
    if ((d.bornAt ?? 0) <= bornAtRef) lastLeaderBeat = Date.now();
    else {
      // я родился раньше — напоминаю о себе, чтобы остаться лидером
      try { TAB_CHANNEL.postMessage({ type: 'beat', tabId, bornAt: bornAtRef }); } catch {}
    }
  };
  // сразу заявляем о себе и держим heartbeat
  setTimeout(announceSelf, 120);
  setInterval(announceSelf, 2200);
}

// ==================== Голоса системы ====================

let voicesCache: SpeechSynthesisVoice[] = [];
let pinnedVoice: SpeechSynthesisVoice | null = null;
let pinnedVoiceName: string | null = null;

function refreshVoices(): SpeechSynthesisVoice[] {
  try {
    const synth = window.speechSynthesis;
    if (!synth) return [];
    voicesCache = synth.getVoices() || [];
  } catch {}
  return voicesCache;
}

export function initSpeech() {
  try {
    const synth = window.speechSynthesis;
    if (!synth) return;
    refreshVoices();
    if (synth.onvoiceschanged !== undefined) {
      synth.onvoiceschanged = () => { refreshVoices(); ensurePinnedVoice(); };
    }
    // Некоторые браузеры отдают список голосов с задержкой
    setTimeout(() => { refreshVoices(); ensurePinnedVoice(); }, 500);
    setTimeout(() => { refreshVoices(); ensurePinnedVoice(); }, 1500);
    setTimeout(() => { refreshVoices(); ensurePinnedVoice(); }, 4000);
  } catch {}
}

/** Список голосов: сначала русские, потом остальные */
export function listVoices(): SpeechSynthesisVoice[] {
  const all = refreshVoices();
  const ru = all.filter(v => /^ru(-|_)?/i.test(v.lang));
  const rest = all.filter(v => !/^ru(-|_)?/i.test(v.lang));
  return [...ru, ...rest];
}

export function hasRuVoices(): boolean {
  return refreshVoices().some(v => /^ru(-|_)?/i.test(v.lang));
}

/** Имя голоса, который реально закреплён сейчас (для панели настроек) */
export function getActiveVoiceName(): string {
  ensurePinnedVoice();
  return pinnedVoice?.name || pinnedVoiceName || '';
}

// Известные МУЖСКИЕ русские голоса — приоритет при автовыборе.
const MALE_HINTS = [
  'pavel', 'павел', 'artemiy', 'артем', 'artem', 'yuri', 'юрий', 'maxim', 'максим',
  'dmitri', 'dmitry', 'дмитрий', 'aleksandr', 'alexander', 'александр', 'kirill', 'кирилл',
  'andrey', 'андрей', 'sergey', 'сергей', 'ivan', 'иван', 'igor', 'егор', 'ruslan', 'русслан',
  'male', 'мужской',
];
// Женские — явно отодвигаем, даже если система отдаёт их первыми.
const FEMALE_HINTS = [
  'milena', 'милена', 'alyona', 'алена', 'alena', 'female', 'женский',
  'katya', 'катя', 'irina', 'ирина', 'svetlana', 'светлана', 'tatyana', 'татьяна',
  'Google русский', 'Google Русский',
];

function isMaleVoice(v: SpeechSynthesisVoice): boolean {
  const n = v.name.toLowerCase();
  return MALE_HINTS.some(h => n.includes(h));
}
function isFemaleVoice(v: SpeechSynthesisVoice): boolean {
  const n = v.name.toLowerCase();
  return FEMALE_HINTS.some(h => n.includes(h.toLowerCase()));
}
function isRu(v: SpeechSynthesisVoice): boolean {
  return /^ru(-|_)?/i.test(v.lang);
}

function findVoiceByName(name: string): SpeechSynthesisVoice | null {
  const all = refreshVoices();
  if (!name) return null;
  const lower = name.toLowerCase();
  return (
    all.find(v => v.name.toLowerCase() === lower) ||
    all.find(v => v.name.toLowerCase().includes(lower)) ||
    null
  );
}

/**
 * Закрепить голос ОДИН раз. Пока закреплённый голос жив — он не меняется,
 * чтобы диктор не «перевоплощался» посреди рассказа.
 */
function ensurePinnedVoice() {
  const cfg = getEffectiveVoiceConfig();
  const all = refreshVoices();

  // Явно выбранный голос (из панели или комнаты) — главный приоритет.
  if (cfg.voiceName) {
    if (pinnedVoiceName === cfg.voiceName && pinnedVoice && all.includes(pinnedVoice)) return;
    const v = findVoiceByName(cfg.voiceName);
    if (v) { pinnedVoice = v; pinnedVoiceName = cfg.voiceName; return; }
  } else if (pinnedVoice && all.includes(pinnedVoice)) {
    return; // авто-голос уже закреплён и жив
  }

  if (!all.length) { pinnedVoice = null; pinnedVoiceName = null; return; }

  const ru = all.filter(isRu);
  const pool = ru.length ? ru : all;

  // 1) мужской русский, локальный (не сетевой Google — он дёргается)
  const localMale = pool.find(v => isMaleVoice(v) && !isFemaleVoice(v) && v.localService)
    || pool.find(v => isMaleVoice(v) && !isFemaleVoice(v) && !/google/i.test(v.name))
    || pool.find(v => isMaleVoice(v) && !isFemaleVoice(v));
  // 2) нейтральный русский (не женский, не сетевой)
  const neutral = pool.find(v => !isFemaleVoice(v) && v.localService)
    || pool.find(v => !isFemaleVoice(v) && !/google/i.test(v.name))
    || pool.find(v => !isFemaleVoice(v));
  // 3) любой русский (даже женский — тишина хуже)
  const anyRu = ru[0] || pool[0] || all[0];

  pinnedVoice = localMale || neutral || anyRu || null;
  pinnedVoiceName = pinnedVoice?.name || null;
}

// ==================== Очередь озвучки ====================

interface QueueItem {
  chunks: string[];
  key: string;
  enqueuedAt: number;
}

const queue: QueueItem[] = [];
let speaking = false;
let generation = 0;          // ++ при каждой отмене: колбэки «прошлых жизней» игнорируются
let stuckTimer: ReturnType<typeof setTimeout> | null = null;
let watchdogTimer: ReturnType<typeof setInterval> | null = null;
const recentSpoken = new Map<string, number>(); // key → ts последнего произнесения
const DEDUP_WINDOW_MS = 9000;
const QUEUE_CAP = 6;
const GAP_BETWEEN_ITEMS_MS = 320;

function normKey(text: string): string {
  return text.toLowerCase().replace(/[«»"'.,!?;:\s—–-]+/g, '').slice(0, 160);
}

function isDuplicate(text: string): boolean {
  const key = normKey(text);
  if (!key) return true;
  const now = Date.now();
  if (queue.some(q => q.key === key)) return true;
  const last = recentSpoken.get(key);
  if (last && now - last < DEDUP_WINDOW_MS) return true;
  return false;
}

function rememberSpoken(text: string) {
  const key = normKey(text);
  recentSpoken.set(key, Date.now());
  if (recentSpoken.size > 60) {
    const now = Date.now();
    for (const [k, ts] of recentSpoken) {
      if (now - ts > DEDUP_WINDOW_MS * 2) recentSpoken.delete(k);
    }
  }
}

/** Разбить фразу на куски ≤ maxLen по границам предложений (баг Chromium на длинных фразах) */
function splitChunks(text: string, maxLen = 180): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return [clean];
  const sentences = clean.split(/(?<=[.!?…])\s+/);
  const out: string[] = [];
  let cur = '';
  for (let s of sentences) {
    while (s.length > maxLen) {
      // очень длинное предложение — режем по запятым/пробелам
      let cut = s.lastIndexOf(',', maxLen);
      if (cut < maxLen * 0.5) cut = s.lastIndexOf(' ', maxLen);
      if (cut < 40) cut = maxLen;
      out.push(s.slice(0, cut).trim());
      s = s.slice(cut).trim();
    }
    if (cur && (cur + ' ' + s).length > maxLen) {
      out.push(cur); cur = s;
    } else {
      cur = cur ? cur + ' ' + s : s;
    }
  }
  if (cur) out.push(cur);
  return out.filter(Boolean);
}

function ensureWatchdog() {
  if (watchdogTimer) return;
  watchdogTimer = setInterval(() => {
    try {
      const synth = window.speechSynthesis;
      if (!synth) return;
      // классический баг Chromium: синтез «замирает» в paused
      if (synth.paused && (speaking || synth.speaking)) synth.resume();
    } catch {}
  }, 1200);
}

function clearStuckTimer() {
  if (stuckTimer) { clearTimeout(stuckTimer); stuckTimer = null; }
}

function armStuckTimer(item: QueueItem) {
  clearStuckTimer();
  const chars = item.chunks.reduce((s, c) => s + c.length, 0);
  const rate = Math.max(0.5, getEffectiveVoiceConfig().rate);
  const budget = Math.min(60000, (chars * 110) / rate + 6000);
  stuckTimer = setTimeout(() => {
    // синтез завис — жёстко освобождаем и идём дальше
    generation++;
    try { window.speechSynthesis?.cancel(); } catch {}
    speaking = false;
    setTimeout(runNext, 60);
  }, budget);
}

export function speak(text: string, opts: { interrupt?: boolean } = {}) {
  if (!text) return;
  const cfg = getEffectiveVoiceConfig();
  if (cfg.muted) return;
  if (cfg.volume <= 0) return;
  if (!isSpeechSupported()) return;

  try {
    if (opts.interrupt) {
      stopSpeaking();
      // маленькая пауза после cancel(): Chromium иначе «заикается» на первом слоге
      setTimeout(() => enqueue(text), 70);
      return;
    }
    enqueue(text);
  } catch {}
}

function enqueue(text: string) {
  if (!iAmVoiceLeader()) return;                 // говорит другая вкладка ТВ
  if (isDuplicate(text)) return;                 // не повторяем ту же фразу
  ensurePinnedVoice();
  const key = normKey(text);
  rememberSpoken(text);
  const item: QueueItem = { chunks: splitChunks(text), key, enqueuedAt: Date.now() };
  queue.push(item);
  while (queue.length > QUEUE_CAP) queue.shift(); // перегруз — роняем самое старое
  ensureWatchdog();
  if (!speaking) runNext();
}

function runNext() {
  try {
    const synth = window.speechSynthesis;
    if (!synth) { speaking = false; return; }
    if (speaking) return;
    const item = queue.shift();
    if (!item) { speaking = false; clearStuckTimer(); return; }
    speaking = true;
    armStuckTimer(item);

    const myGen = generation;
    const cfg = getEffectiveVoiceConfig();
    speakChunkChain(synth, item, 0, myGen, cfg);
  } catch {
    speaking = false;
  }
}

function speakChunkChain(
  synth: SpeechSynthesis,
  item: QueueItem,
  idx: number,
  myGen: number,
  cfg: VoiceConfig,
) {
  if (myGen !== generation) { finishItem(item, myGen); return; } // отменено
  const chunk = item.chunks[idx];
  if (chunk === undefined) { finishItem(item, myGen); return; }

  let u: SpeechSynthesisUtterance;
  try {
    u = new SpeechSynthesisUtterance(chunk);
  } catch {
    finishItem(item, myGen);
    return;
  }
  u.lang = 'ru-RU';
  u.rate = cfg.rate;
  u.pitch = cfg.pitch;
  u.volume = cfg.volume;
  ensurePinnedVoice();
  if (pinnedVoice) u.voice = pinnedVoice;

  u.onend = () => {
    if (myGen !== generation) return;
    setTimeout(() => speakChunkChain(synth, item, idx + 1, myGen, cfg), 40);
  };
  u.onerror = () => {
    if (myGen !== generation) return;
    setTimeout(() => speakChunkChain(synth, item, idx + 1, myGen, cfg), 40);
  };

  try {
    synth.speak(u);
    if (synth.paused) synth.resume();
  } catch {
    setTimeout(() => speakChunkChain(synth, item, idx + 1, myGen, cfg), 40);
  }
}

function finishItem(_item: QueueItem, myGen: number) {
  if (myGen !== generation) return;
  clearStuckTimer();
  speaking = false;
  setTimeout(runNext, GAP_BETWEEN_ITEMS_MS);
}

/** Мгновенно замолчать (например, при открытии настроек или новой фазе) */
export function stopSpeaking() {
  generation++;          // все колбэки прошлых фраз становятся недействительными
  queue.length = 0;
  clearStuckTimer();
  speaking = false;
  try {
    window.speechSynthesis?.cancel();
  } catch {}
}

export function isSpeechSupported(): boolean {
  return typeof window !== 'undefined' && !!window.speechSynthesis;
}
