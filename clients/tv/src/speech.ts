let cachedVoice: SpeechSynthesisVoice | null = null;
let voicesReady = false;

function pickRuVoice(): SpeechSynthesisVoice | null {
  try {
    const synth = (window as any).speechSynthesis;
    if (!synth) return null;
    const voices: SpeechSynthesisVoice[] = synth.getVoices();
    if (!voices.length) return null;
    const ru = voices.find(v => /^ru(-|_)?/i.test(v.lang));
    return ru || voices[0] || null;
  } catch {
    return null;
  }
}

export function initSpeech() {
  try {
    const synth = (window as any).speechSynthesis;
    if (!synth) return;
    const load = () => {
      cachedVoice = pickRuVoice();
      voicesReady = !!cachedVoice;
    };
    load();
    if (synth.onvoiceschanged !== undefined) {
      synth.onvoiceschanged = load;
    }
    setTimeout(load, 500);
  } catch {}
}

const queue: Array<{ text: string; rate: number; pitch: number }> = [];
let speaking = false;

export function speak(text: string, opts: { rate?: number; pitch?: number; interrupt?: boolean } = {}) {
  if (!text) return;
  try {
    const synth = (window as any).speechSynthesis;
    if (!synth) return;
    const rate = opts.rate ?? 0.88;
    const pitch = opts.pitch ?? 0.78;

    if (opts.interrupt) {
      queue.length = 0;
      synth.cancel();
      speaking = false;
    }

    queue.push({ text, rate, pitch });
    if (!speaking) runNext();
  } catch {}
}

function runNext() {
  try {
    const synth = (window as any).speechSynthesis;
    if (!synth) { speaking = false; return; }
    const next = queue.shift();
    if (!next) { speaking = false; return; }
    speaking = true;
    if (!cachedVoice) cachedVoice = pickRuVoice();

    const u = new SpeechSynthesisUtterance(next.text);
    u.lang = 'ru-RU';
    u.rate = next.rate;
    u.pitch = next.pitch;
    if (cachedVoice) u.voice = cachedVoice;

    u.onend = () => { speaking = false; runNext(); };
    u.onerror = () => { speaking = false; runNext(); };

    synth.speak(u);
  } catch {
    speaking = false;
  }
}

export function isSpeechSupported(): boolean {
  return typeof window !== 'undefined' && !!(window as any).speechSynthesis;
}