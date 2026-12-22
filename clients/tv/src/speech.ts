// Голосовой движок ТВ (Web Speech API) с полной настройкой:
// голос, скорость, тон, громкость, отключение.
//
// Приоритет настроек:
//   1) локальная панель настроек ТВ (кнопка ⚙, сохраняется в localStorage,
//      только если пользователь её менял — флаг override)
//   2) настройки комнаты из админки (voiceRate/voicePitch/voiceVolume/voiceName)
//   3) значения по умолчанию

const LS_KEY = 'adyge_voice_config';
const LS_OVERRIDE_KEY = 'adyge_voice_override';

export interface VoiceConfig {
  voiceName: string; // имя голоса; '' — авто (первый русский)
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

// ===== Голоса системы =====

let voicesCache: SpeechSynthesisVoice[] = [];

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
      synth.onvoiceschanged = () => refreshVoices();
    }
    // Некоторые браузеры отдают список голосов с задержкой
    setTimeout(() => refreshVoices(), 500);
    setTimeout(() => refreshVoices(), 1500);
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

function pickVoice(preferredName: string): SpeechSynthesisVoice | null {
  const all = refreshVoices();
  if (!all.length) return null;
  if (preferredName) {
    const exact = all.find(v => v.name === preferredName);
    if (exact) return exact;
    const fuzzy = all.find(v => v.name.toLowerCase().includes(preferredName.toLowerCase()));
    if (fuzzy) return fuzzy;
  }
  const ru = all.find(v => /^ru(-|_)?/i.test(v.lang));
  return ru || all[0] || null;
}

// ===== Очередь озвучки =====

const queue: string[] = [];
let speaking = false;

export function speak(text: string, opts: { interrupt?: boolean } = {}) {
  if (!text) return;
  const cfg = getEffectiveVoiceConfig();
  if (cfg.muted) return;
  if (cfg.volume <= 0) return;
  try {
    const synth = window.speechSynthesis;
    if (!synth) return;
    if (opts.interrupt) {
      queue.length = 0;
      synth.cancel();
      speaking = false;
    }
    queue.push(text);
    if (!speaking) runNext();
  } catch {}
}

function runNext() {
  try {
    const synth = window.speechSynthesis;
    if (!synth) { speaking = false; return; }
    const next = queue.shift();
    if (!next) { speaking = false; return; }
    speaking = true;
    const cfg = getEffectiveVoiceConfig();

    const u = new SpeechSynthesisUtterance(next);
    u.lang = 'ru-RU';
    u.rate = cfg.rate;
    u.pitch = cfg.pitch;
    u.volume = cfg.volume;
    const voice = pickVoice(cfg.voiceName);
    if (voice) u.voice = voice;

    u.onend = () => { speaking = false; runNext(); };
    u.onerror = () => { speaking = false; runNext(); };

    synth.speak(u);
  } catch {
    speaking = false;
  }
}

/** Мгновенно замолчать (например, при открытии настроек) */
export function stopSpeaking() {
  try {
    queue.length = 0;
    window.speechSynthesis?.cancel();
    speaking = false;
  } catch {}
}

export function isSpeechSupported(): boolean {
  return typeof window !== 'undefined' && !!window.speechSynthesis;
}
