// Заставка «Адыгэ»: эмблема собирается из летящих стрел и звёзд, снизу появляется
// надпись «АДЫГЭ». Движок не зависит от React: сам строит DOM внутри контейнера,
// SVG — стрелы, звёзды и буквы, canvas — шлейфы, искры, ударные волны и вспышки,
// звук синтезируется через Web Audio (никаких внешних файлов — работает офлайн).
//
// Варианты:
//   'full'    — вход на ТВ: ободок, три стрелы, 12 звёзд, диск, надпись (~4.3 с)
//   'compact' — экран входа на телефоне и в админке: то же быстрее и компактнее (~3.3 с)
//   'burst'   — «штамп» на событие (старт матча): эмблема вырастает с ударной волной (~1.9 с)
import {
  LOGO_STARS, LOGO_ARROWS, ARROW_TIP_Y, KNOT_D, KNOT_DARK_D, KNOT_LIGHT_D,
  WORDMARK_LETTERS, WORDMARK_WIDTH, WORDMARK_CAP,
  LOGO_GOLD_STOPS, LOGO_GREEN_STOPS, LOGO_BADGE_R, LOGO_RIM_R, LOGO_EMBLEM_SHIFT,
  EMBLEM_TOP, EMBLEM_BOTTOM, LOGO_GOLD,
} from './logo';

export type IntroVariant = 'full' | 'compact' | 'burst';

export interface IntroOptions {
  variant?: IntroVariant;
  /** Звук (по умолчанию включён; браузер может разрешить его только после клика) */
  sound?: boolean;
  /** Подпись под эмблемой (для 'burst') */
  caption?: string;
  /** Во весь экран поверх приложения (по умолчанию: всё, кроме 'compact'):
   *  непрозрачный фирменный фон и пропуск нажатием. Встроенная заставка фона не имеет */
  overlay?: boolean;
  /** Вызывается один раз: принудительно завершена (skipped) или дошла до конца */
  onDone?: (skipped: boolean) => void;
}

interface Timing {
  ring: [number, number] | null;
  arrowLaunch: number[];
  arrowFlight: number;
  starLaunch: number;
  starStagger: number;
  starFlight: number;
  completeAt: number;
  wordAt: number;
  letterStagger: number;
  letterDur: number;
  sweepAt: number;
  sweepDur: number;
  doneAt: number;
}

const TIMING: Record<IntroVariant, Timing> = {
  full: {
    ring: [0, 0.7], arrowLaunch: [0.25, 0.47, 0.69], arrowFlight: 0.32,
    starLaunch: 1.15, starStagger: 0.095, starFlight: 0.26,
    completeAt: 2.5, wordAt: 2.75, letterStagger: 0.1, letterDur: 0.4, sweepAt: 3.5, sweepDur: 0.65, doneAt: 4.25,
  },
  compact: {
    ring: null, arrowLaunch: [0.08, 0.26, 0.44], arrowFlight: 0.3,
    starLaunch: 0.78, starStagger: 0.065, starFlight: 0.24,
    completeAt: 1.86, wordAt: 2.02, letterStagger: 0.08, letterDur: 0.34, sweepAt: 2.62, sweepDur: 0.55, doneAt: 3.3,
  },
  burst: {
    ring: [0, 0.5], arrowLaunch: [], arrowFlight: 0,
    starLaunch: 0, starStagger: 0, starFlight: 0,
    completeAt: 0, wordAt: 0, letterStagger: 0, letterDur: 0, sweepAt: 0.7, sweepDur: 0.65, doneAt: 1.6,
  },
};

// Надпись: базовая линия ниже края диска
const WORD_GAP = 56;
const WORD_BASELINE = LOGO_BADGE_R + WORD_GAP + WORDMARK_CAP;
const WORD_DESCENDER = 30;
const SHIFT = LOGO_EMBLEM_SHIFT;
// Кадр: знак + надпись (или только знак для 'burst')
const VIEW_FULL = { x: -400, y: -400, w: 800, h: 940 };
const VIEW_BURST = { x: -400, y: -440, w: 800, h: 900 };
// Центр дуги звёзд: звёзды прилетают «снаружи» дуги
const ARC_CY = 100;

const SVG_NS = 'http://www.w3.org/2000/svg';

// Пентатоника до мажор — звёзды «звенят» восходящей гаммой слева направо
const STAR_NOTES = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.7, 1318.5, 1568.0, 1760.0, 2093.0, 2349.3];

const CSS = `
.bi-root{position:relative;width:100%;height:100%;overflow:hidden;font-family:'Golos Text','Segoe UI',system-ui,sans-serif;}
.bi-bg{position:absolute;inset:0;background:radial-gradient(circle at 50% 42%,#0f5e33 0%,#0a4525 48%,#052815 100%);opacity:0;transition:opacity .5s ease;}
.bi-root.bi-bg-on .bi-bg{opacity:1;}
.bi-veil{position:absolute;inset:0;background:radial-gradient(circle at 50% 45%,rgba(8,58,32,.78),rgba(4,28,16,.9));opacity:0;transition:opacity .35s ease;}
.bi-root.bi-veil-on .bi-veil{opacity:1;}
.bi-stage{position:absolute;inset:0;will-change:transform;}
.bi-fx{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;}
.bi-svg{position:absolute;inset:0;width:100%;height:100%;display:block;overflow:visible;}
.bi-skip{position:absolute;right:22px;bottom:20px;padding:8px 16px;border-radius:999px;border:1px solid rgba(255,225,120,.45);
  background:rgba(6,40,22,.72);color:#ffe27a;font:600 14px/1.2 'Golos Text','Segoe UI',system-ui,sans-serif;letter-spacing:.3px;
  cursor:pointer;opacity:0;transition:opacity .35s ease,background .2s ease,transform .15s ease;}
.bi-skip:hover{background:rgba(255,226,122,.18);border-color:#ffe27a;transform:translateY(-1px);}
.bi-skip.bi-show{opacity:.85;}
.bi-skip.bi-show:hover{opacity:1;}
.bi-hint{position:absolute;left:50%;bottom:24px;transform:translateX(-50%);padding:8px 16px;border-radius:999px;
  border:1px solid rgba(255,225,120,.4);background:rgba(6,40,22,.72);color:#ffe9a8;font:500 14px/1.3 'Golos Text','Segoe UI',system-ui,sans-serif;
  opacity:0;transition:opacity .4s ease;white-space:nowrap;cursor:pointer;}
.bi-hint.bi-show{opacity:.9;}
.bi-caption{position:absolute;left:0;right:0;top:86.5%;text-align:center;font-family:'Philosopher','PT Serif',Georgia,serif;
  font-weight:700;font-size:clamp(22px,4.6vmin,54px);letter-spacing:.22em;color:#ffe27a;text-transform:uppercase;
  opacity:0;transform:translateY(18px);text-shadow:0 2px 18px rgba(0,0,0,.45);}
.bi-caption.bi-show{animation:bi-cap-in .7s cubic-bezier(.2,.9,.3,1.2) forwards;}
@keyframes bi-cap-in{to{opacity:1;transform:translateY(0);}}
`;

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const e = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}
function div(cls: string, text?: string) {
  const d = document.createElement('div');
  d.className = cls;
  if (text) d.textContent = text;
  return d;
}
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const easeOutCubic = (u: number) => 1 - Math.pow(1 - u, 3);
const easeOutBack = (u: number, s = 1.6) => 1 + (s + 1) * Math.pow(u - 1, 3) + s * Math.pow(u - 1, 2);
const easeInPow = (u: number, p: number) => Math.pow(u, p);
const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
/** Пружина после удара: короткий «вход» и затухающие колебания */
function spring(t: number, amp: number, kick = 0.028, decay = 14, freq = 46) {
  if (t <= 0) return 0;
  if (t < kick) return amp * Math.sin((t / kick) * Math.PI * 0.5);
  const t2 = t - kick;
  return amp * Math.exp(-t2 * decay) * Math.cos(t2 * freq);
}
/** transform вокруг опорной точки (cx, cy) */
function about(cx: number, cy: number, inner: string, pre = '') {
  return `${pre}translate(${cx} ${cy}) ${inner} translate(${-cx} ${-cy})`;
}

// ═════════════════════════════════════════════════════════════════════════════
//  Звук: всё синтезируется, внешних файлов нет
// ═════════════════════════════════════════════════════════════════════════════
type SfxName = 'whoosh' | 'starWhoosh' | 'thunk' | 'ting' | 'chord' | 'boom' | 'tick' | 'shimmer' | 'rise';

class Sound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  muted = false;

  /** Контекст создаётся лениво; без действия пользователя браузер держит его «на паузе» */
  private ensure(): AudioContext | null {
    if (this.ctx) return this.ctx;
    try {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.55;
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    } catch { return null; }
    return this.ctx;
  }
  /** true, если звук реально пойдёт (контекст запущен и не выключен) */
  get ready(): boolean { return !!this.ctx && this.ctx.state === 'running' && !this.muted; }
  /** Вызывается из обработчика действия пользователя */
  unlock(): void {
    const c = this.ensure();
    if (c && c.state === 'suspended') c.resume().catch(() => {});
  }
  setMuted(m: boolean) { this.muted = m; }

  private env(t0: number, a: number, d: number, peak: number, node: GainNode) {
    const g = node.gain;
    g.setValueAtTime(0.0001, t0);
    g.linearRampToValueAtTime(peak, t0 + a);
    g.exponentialRampToValueAtTime(0.0001, t0 + a + d);
  }
  private noiseSource(t0: number, dur: number) {
    const c = this.ctx!;
    const s = c.createBufferSource();
    s.buffer = this.noise!;
    s.loop = true;
    s.start(t0);
    s.stop(t0 + dur + 0.05);
    return s;
  }
  private tone(t0: number, type: OscillatorType, f0: number, f1: number, a: number, d: number, amp: number) {
    const c = this.ctx!;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t0);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t0 + a + d * 0.6);
    const g = c.createGain();
    this.env(t0, a, d, amp, g);
    o.connect(g).connect(this.master!);
    o.start(t0);
    o.stop(t0 + a + d + 0.05);
  }
  play(name: SfxName, arg = 1) {
    if (!this.ready) return;
    const c = this.ctx!;
    const t0 = c.currentTime + 0.005;
    const out = this.master!;
    switch (name) {
      case 'whoosh': {
        // стрела: шум, фильтр раскрывается к моменту удара
        const dur = 0.34;
        const s = this.noiseSource(t0, dur);
        const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.1;
        f.frequency.setValueAtTime(260, t0); f.frequency.exponentialRampToValueAtTime(1700, t0 + dur * 0.9);
        const g = c.createGain(); this.env(t0, dur * 0.55, dur * 0.45, 0.35 * arg, g);
        s.connect(f).connect(g).connect(out);
        break;
      }
      case 'starWhoosh': {
        const dur = 0.24;
        const s = this.noiseSource(t0, dur);
        const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 2.2;
        f.frequency.setValueAtTime(900, t0); f.frequency.exponentialRampToValueAtTime(3200, t0 + dur);
        const g = c.createGain(); this.env(t0, dur * 0.6, dur * 0.4, 0.14, g);
        s.connect(f).connect(g).connect(out);
        break;
      }
      case 'thunk': {
        // удар стрелы: низкий тон + шум + короткий «щелчок»
        this.tone(t0, 'sine', 120 * arg, 46, 0.004, 0.28, 0.9);
        const s = this.noiseSource(t0, 0.12);
        const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 650;
        const g2 = c.createGain(); this.env(t0, 0.003, 0.11, 0.5, g2);
        s.connect(f).connect(g2).connect(out);
        this.tone(t0, 'triangle', 1900, 1900, 0.002, 0.045, 0.2);
        break;
      }
      case 'ting': {
        // звезда: колокольчик с обертонами
        const fr = arg;
        [[1, 0.5, 0.9], [2.0, 0.18, 0.5], [3.01, 0.07, 0.3]].forEach(([m, amp, d]) => {
          this.tone(t0, 'sine', fr * m * 1.012, fr * m, 0.003, d, amp);
        });
        break;
      }
      case 'chord': {
        // тёплый аккорд ре мажор при сборке эмблемы
        [146.83, 220.0, 293.66, 369.99, 440.0].forEach((fr, i) => {
          [0, 1].forEach(k => {
            const o = c.createOscillator(); o.type = k ? 'sine' : 'triangle';
            o.frequency.value = fr * (k ? 1.003 : 0.997);
            const g = c.createGain();
            g.gain.setValueAtTime(0.0001, t0);
            g.gain.linearRampToValueAtTime(0.16 - i * 0.018, t0 + 0.14);
            g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.6);
            o.connect(g).connect(out); o.start(t0); o.stop(t0 + 1.7);
          });
        });
        break;
      }
      case 'boom': this.tone(t0, 'sine', 82, 34, 0.006, 0.6, 1.0); break;
      case 'tick': {
        // буква: мягкий короткий удар
        this.tone(t0, 'sine', 880, 880, 0.002, 0.09, 0.26);
        this.tone(t0, 'sine', 1320, 1320, 0.002, 0.09, 0.1);
        break;
      }
      case 'shimmer': {
        // блеск надписи: быстрый восходящий арпеджио и «искристый» шум
        [1318.5, 1568.0, 1760.0, 2093.0, 2349.3, 2637.0, 3136.0, 3520.0].forEach((fr, i) => {
          this.tone(t0 + i * 0.045, 'sine', fr, fr, 0.003, 0.38, 0.12);
        });
        const s = this.noiseSource(t0, 0.6);
        const f = c.createBiquadFilter(); f.type = 'highpass';
        f.frequency.setValueAtTime(5000, t0); f.frequency.exponentialRampToValueAtTime(9000, t0 + 0.6);
        const g = c.createGain(); this.env(t0, 0.25, 0.35, 0.07, g);
        s.connect(f).connect(g).connect(out);
        break;
      }
      case 'rise': {
        // нарастание под рисование ободка
        const dur = 0.7;
        const s = this.noiseSource(t0, dur);
        const f = c.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 0.8;
        f.frequency.setValueAtTime(200, t0); f.frequency.exponentialRampToValueAtTime(1800, t0 + dur);
        const g = c.createGain(); this.env(t0, dur * 0.85, dur * 0.15, 0.2, g);
        s.connect(f).connect(g).connect(out);
        break;
      }
    }
  }
}

const sound = new Sound();
// Первый жест пользователя на странице включает звук (правила автовоспроизведения браузеров)
if (typeof window !== 'undefined') {
  const unlock = () => sound.unlock();
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock);
  window.addEventListener('touchstart', unlock, { passive: true });
}

/** Звуки заставки: включение/выключение и проверка, разрешён ли звук браузером */
export const brandSfx = {
  get locked(): boolean { return !sound.ready; },
  get muted(): boolean { return sound.muted; },
  unlock: () => sound.unlock(),
  setMuted: (m: boolean) => sound.setMuted(m),
};

// ═════════════════════════════════════════════════════════════════════════════
//  Движок
// ═════════════════════════════════════════════════════════════════════════════
interface Particle { x: number; y: number; vx: number; vy: number; life: number; maxLife: number; size: number; stretch: number; color: string; drag: number; gravity: number; }
interface Ring { x: number; y: number; r0: number; r1: number; life: number; maxLife: number; width: number; alpha: number; color: string; }
interface Flash { x: number; y: number; r: number; life: number; maxLife: number; rot: number; }
interface Trail { x: number; y: number; dx: number; dy: number; len: number; width: number; alpha: number; plain?: boolean; }

export class BrandIntro {
  private root: HTMLDivElement;
  private stage: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private opts: Required<IntroOptions>;
  private variant: IntroVariant;
  private overlay: boolean;
  private T: Timing;
  private view: { x: number; y: number; w: number; h: number };

  private badge!: SVGGElement;
  private disc!: SVGGElement;
  private rim!: SVGCircleElement;
  private rimShadow!: SVGCircleElement;
  private arrows: SVGGElement[] = [];
  private stars: SVGGElement[] = [];
  private knot!: SVGGElement;
  private word!: SVGGElement;
  private letters: SVGPathElement[] = [];
  private letterPivot: number[] = [];
  private wordSweep!: SVGRectElement;
  private emblemSweep!: SVGRectElement;
  private captionEl: HTMLDivElement;
  private hintEl: HTMLButtonElement;
  private skipBtn: HTMLButtonElement;

  private particles: Particle[] = [];
  private rings: Ring[] = [];
  private flashes: Flash[] = [];
  private trails: Trail[] = [];
  private fired = new Set<string>();
  private raf = 0;
  private t0 = 0;
  private prev = 0;
  private running = false;
  private finished = false;
  private trauma = 0;
  private kickX = 0;
  private kickY = 0;
  private kickR = 0;
  private scale = 1;
  private ox = 0;
  private oy = 0;
  private dpr = 1;
  private resizeObs: ResizeObserver | null = null;

  constructor(container: HTMLElement, opts: IntroOptions = {}) {
    this.opts = {
      variant: opts.variant || 'full',
      sound: opts.sound !== false,
      caption: opts.caption || '',
      overlay: opts.overlay ?? ((opts.variant || 'full') !== 'compact'),
      onDone: opts.onDone || (() => {}),
    };
    this.variant = this.opts.variant;
    this.overlay = this.opts.overlay;
    this.T = TIMING[this.variant];
    this.view = this.variant === 'burst' ? VIEW_BURST : VIEW_FULL;

    this.root = div('bi-root');
    // Фон входа непрозрачен с первого кадра — экран под ним не просвечивает
    if (this.overlay && this.variant !== 'burst') this.root.classList.add('bi-bg-on');
    this.root.appendChild(div('bi-bg'));
    this.root.appendChild(div('bi-veil'));
    const style = document.createElement('style');
    style.textContent = CSS;
    this.root.appendChild(style);

    this.stage = div('bi-stage');
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'bi-fx';
    this.stage.appendChild(this.canvas);
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('canvas 2d недоступен');
    this.ctx = ctx;
    this.buildSvg();
    this.root.appendChild(this.stage);

    this.captionEl = div('bi-caption', this.opts.caption);
    this.root.appendChild(this.captionEl);
    this.hintEl = document.createElement('button');
    this.hintEl.className = 'bi-hint';
    this.hintEl.type = 'button';
    this.hintEl.textContent = '🔇 Включить звук';
    this.hintEl.addEventListener('click', e => { e.stopPropagation(); sound.unlock(); this.hintEl.classList.remove('bi-show'); });
    this.root.appendChild(this.hintEl);
    this.skipBtn = document.createElement('button');
    this.skipBtn.className = 'bi-skip';
    this.skipBtn.type = 'button';
    this.skipBtn.textContent = 'Пропустить';
    this.skipBtn.addEventListener('click', e => { e.stopPropagation(); this.skip(); });
    this.root.appendChild(this.skipBtn);

    container.appendChild(this.root);
    this.resize();
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObs = new ResizeObserver(() => this.resize());
      this.resizeObs.observe(container);
    } else {
      window.addEventListener('resize', this.resize);
    }
  }

  // ── SVG ────────────────────────────────────────────────────────────────────
  private buildSvg() {
    const svg = el('svg', { class: 'bi-svg', viewBox: `${this.view.x} ${this.view.y} ${this.view.w} ${this.view.h}`, preserveAspectRatio: 'xMidYMid meet' });
    const defs = el('defs');
    const stops = (list: Array<[number, string]>) => list.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('');
    const emblemD = LOGO_ARROWS.map(a => a.d).join('') + LOGO_STARS.map(s => s.d).join('') + KNOT_D;
    defs.innerHTML = `
<linearGradient id="bi-gold" x1="0" y1="${EMBLEM_TOP + SHIFT}" x2="0" y2="${EMBLEM_BOTTOM + SHIFT}" gradientUnits="userSpaceOnUse">${stops(LOGO_GOLD_STOPS)}</linearGradient>
<radialGradient id="bi-disc" cx="50%" cy="36%" r="72%">${stops(LOGO_GREEN_STOPS)}</radialGradient>
<radialGradient id="bi-dshadow" cx="50%" cy="50%" r="50%"><stop offset="0.66" stop-color="#000" stop-opacity="0.4"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
<linearGradient id="bi-rim" x1="0" y1="${-LOGO_RIM_R}" x2="0" y2="${LOGO_RIM_R}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#FFE98A"/><stop offset="0.5" stop-color="${LOGO_GOLD}"/><stop offset="1" stop-color="#B57A05"/></linearGradient>
<linearGradient id="bi-sheen" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.16"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
<linearGradient id="bi-shine" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="0.45" stop-color="#fff" stop-opacity="0.85"/><stop offset="0.55" stop-color="#fff" stop-opacity="0.85"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
<linearGradient id="bi-word" x1="0" y1="${-WORDMARK_CAP - 4}" x2="0" y2="${WORD_DESCENDER}" gradientUnits="userSpaceOnUse">${stops(LOGO_GOLD_STOPS)}</linearGradient>
<clipPath id="bi-clip-emblem"><path d="${emblemD}"/></clipPath>
<clipPath id="bi-clip-word">${WORDMARK_LETTERS.map(l => `<path d="${l.d}"/>`).join('')}</clipPath>`;
    svg.appendChild(defs);

    // Знак целиком (диск, ободок, эмблема) — масштабируется в режиме 'burst'
    this.badge = el('g');
    svg.appendChild(this.badge);
    this.disc = el('g');
    // Тень под диском — заранее построенный градиент вместо CSS-фильтра drop-shadow:
    // фильтр пересчитывается на каждый кадр анимации и был главной причиной подлагиваний
    this.disc.appendChild(el('circle', { r: LOGO_BADGE_R + 46, fill: 'url(#bi-dshadow)' }));
    this.disc.appendChild(el('circle', { r: LOGO_BADGE_R, fill: 'url(#bi-disc)' }));
    this.disc.appendChild(el('ellipse', { cx: 0, cy: -175, rx: 250, ry: 165, fill: 'url(#bi-sheen)', opacity: 0.6 }));
    this.disc.style.opacity = '0';
    if (this.variant === 'compact') {
      // На экране входа знак стоит на фоне страницы: полупрозрачный диск виден сразу,
      // чтобы золото читалось даже на светлой теме
      this.disc.style.opacity = '0.55';
    }
    this.badge.appendChild(this.disc);

    this.rim = el('circle', { r: LOGO_RIM_R, fill: 'none', stroke: 'url(#bi-rim)', 'stroke-width': 6, pathLength: 1, 'stroke-dasharray': 1, 'stroke-dashoffset': 1, transform: 'rotate(-90)' });
    this.rim.style.opacity = '0';
    if (this.variant === 'compact') { this.rim.style.opacity = '0.55'; this.rim.setAttribute('stroke-dashoffset', '0'); }
    this.badge.appendChild(this.rim);
    this.rimShadow = el('circle', { r: LOGO_RIM_R - 8, fill: 'none', stroke: '#032', 'stroke-opacity': 0.18, 'stroke-width': 2 });
    this.rimShadow.style.opacity = '0';
    this.badge.appendChild(this.rimShadow);

    // Эмблема: стрелы, звёзды и узел летят по отдельности
    const emblem = el('g', { transform: `translate(0 ${SHIFT})` });
    const facet = (d: string, dark: string, light: string) => {
      const g = el('g');
      g.appendChild(el('path', { d, fill: 'url(#bi-gold)' }));
      const gd = el('g', { fill: '#000', opacity: 0.17 }); gd.appendChild(el('path', { d: dark })); g.appendChild(gd);
      const gl = el('g', { fill: '#fff', opacity: 0.3 }); gl.appendChild(el('path', { d: light })); g.appendChild(gl);
      g.style.opacity = '0';
      return g;
    };
    for (const a of LOGO_ARROWS) { const g = facet(a.d, a.dark, a.light); this.arrows.push(g); emblem.appendChild(g); }
    for (const s of LOGO_STARS) { const g = facet(s.d, s.dark, s.light); this.stars.push(g); emblem.appendChild(g); }
    this.knot = facet(KNOT_D, KNOT_DARK_D, KNOT_LIGHT_D);
    emblem.appendChild(this.knot);
    // Блик, проходящий по эмблеме в момент сборки
    this.emblemSweep = el('rect', { x: -760, y: EMBLEM_TOP - 40, width: 260, height: EMBLEM_BOTTOM - EMBLEM_TOP + 80, fill: 'url(#bi-shine)', transform: 'skewX(-22)', 'clip-path': 'url(#bi-clip-emblem)' });
    this.emblemSweep.style.opacity = '0';
    emblem.appendChild(this.emblemSweep);
    this.badge.appendChild(emblem);

    // Надпись «АДЫГЭ»
    this.word = el('g', { transform: `translate(0 ${WORD_BASELINE})`, fill: 'url(#bi-word)' });
    for (const l of WORDMARK_LETTERS) {
      const p = el('path', { d: l.d });
      p.style.opacity = '0';
      this.letters.push(p);
      this.letterPivot.push(l.x + l.w / 2);
      this.word.appendChild(p);
    }
    this.wordSweep = el('rect', { x: -WORDMARK_WIDTH / 2 - 140, y: -WORDMARK_CAP - 10, width: 150, height: WORDMARK_CAP + WORD_DESCENDER + 20, fill: 'url(#bi-shine)', transform: 'skewX(-20)', 'clip-path': 'url(#bi-clip-word)' });
    this.wordSweep.style.opacity = '0';
    this.word.appendChild(this.wordSweep);
    svg.appendChild(this.word);

    this.stage.appendChild(svg);
  }

  // ── Координаты: мир → пиксели ─────────────────────────────────────────────
  private resize = () => {
    const w = this.root.clientWidth || 1, h = this.root.clientHeight || 1;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.scale = Math.min(w / this.view.w, h / this.view.h);
    this.ox = (w - this.view.w * this.scale) / 2 - this.view.x * this.scale;
    this.oy = (h - this.view.h * this.scale) / 2 - this.view.y * this.scale;
  };

  // ── Управление ─────────────────────────────────────────────────────────────
  play() {
    if (this.running || this.finished) return;
    this.running = true;
    this.t0 = 0; this.prev = 0;
    if (this.variant === 'burst') this.root.classList.add('bi-veil-on');
    // Пропуск — только явной кнопкой; случайное касание (например, при включении звука)
    // заставку не обрывает. На ТВ, где ведущий щёлкает мышью, работает и клик по экрану.
    if (this.overlay && this.variant !== 'burst') this.skipBtn.classList.add('bi-show');
    if (this.variant === 'full') this.root.addEventListener('pointerdown', this.onTap);
    window.addEventListener('keydown', this.onKey);
    if (this.opts.sound) {
      sound.unlock();
      // Браузер держит звук «на паузе» до первого клика — предлагаем включить
      window.setTimeout(() => {
        // Подсказка уместна только на большом экране входа ТВ; в компактном блоке ей нет места
        if (this.running && this.variant === 'full' && !sound.ready && !sound.muted) this.hintEl.classList.add('bi-show');
      }, 900);
    }
    this.raf = requestAnimationFrame(this.tick);
  }
  private onTap = (e: PointerEvent) => {
    const target = e.target as HTMLElement | null;
    if (target && target.closest('.bi-hint')) return;
    this.skip();
  };
  private onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.skip(); }
  };

  /** Пропуск: показать готовый знак и завершить */
  skip() {
    if (!this.running) return;
    this.showFinal();
    this.caption(true);
    this.finish(true);
  }
  private caption(on: boolean) {
    if (this.opts.caption && on) this.captionEl.classList.add('bi-show');
  }
  private finish(skipped: boolean) {
    if (this.finished) return;
    this.finished = true;
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.root.removeEventListener('pointerdown', this.onTap);
    window.removeEventListener('keydown', this.onKey);
    this.skipBtn.classList.remove('bi-show');
    this.hintEl.classList.remove('bi-show');
    this.particles = []; this.rings = []; this.flashes = []; this.trails = [];
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.stage.style.transform = '';
    this.opts.onDone(skipped);
  }
  /** Остановить всё и убрать заставку из DOM */
  stop() {
    this.running = false; this.finished = true;
    cancelAnimationFrame(this.raf);
    this.resizeObs?.disconnect();
    window.removeEventListener('resize', this.resize);
    window.removeEventListener('keydown', this.onKey);
    this.root.remove();
  }

  // ── Итоговый кадр ─────────────────────────────────────────────────────────
  private showFinal() {
    const set = (g: SVGElement) => { g.style.opacity = '1'; g.removeAttribute('transform'); };
    this.disc.style.opacity = '1';
    this.rim.style.opacity = '1'; this.rim.setAttribute('stroke-dashoffset', '0');
    this.rimShadow.style.opacity = '1';
    this.arrows.forEach(set);
    this.stars.forEach(set);
    set(this.knot);
    this.letters.forEach(p => { p.style.opacity = '1'; p.removeAttribute('transform'); });
    this.emblemSweep.style.opacity = '0';
    this.wordSweep.style.opacity = '0';
  }

  // ── Эффекты ────────────────────────────────────────────────────────────────
  /** Удар в точке (x, y) эмблемы; (dx, dy) — направление подлёта */
  private hit(x: number, y: number, dx: number, dy: number, strength: number, big: boolean) {
    const hy = y + SHIFT;
    // На телефоне (compact) эффектов меньше — плавность важнее плотности искр
    const economy = this.variant === 'compact' ? 0.6 : 1;
    const sparkN = Math.round((big ? 34 * strength : 9) * economy);
    for (let i = 0; i < sparkN; i++) {
      const back = Math.random() < 0.7;
      const base = Math.atan2(-dy, -dx);
      const a = back ? base + (Math.random() - 0.5) * Math.PI * 1.1 : Math.random() * Math.PI * 2;
      const sp = (big ? 190 : 90) + Math.random() * (big ? 520 : 220) * strength;
      const roll = Math.random();
      this.particles.push({
        x, y: hy, vx: Math.cos(a) * sp + dx * 70, vy: Math.sin(a) * sp + dy * 70,
        life: 0, maxLife: 0.25 + Math.random() * 0.4, size: 1.4 + Math.random() * 2.2, stretch: 2.4 + Math.random() * 3,
        color: roll > 0.7 ? '#ffffff' : roll > 0.3 ? '#fff59a' : '#f5c81a', drag: 0.9, gravity: 60,
      });
    }
    const dustN = Math.round((big ? 10 : 3) * economy);
    for (let i = 0; i < dustN; i++) {
      const a = Math.random() * Math.PI * 2, sp = 20 + Math.random() * 70;
      this.particles.push({
        x, y: hy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0, maxLife: 0.4 + Math.random() * 0.35,
        size: 2 + Math.random() * 3.5, stretch: 1, color: 'rgba(255,240,170,0.35)', drag: 0.94, gravity: -12,
      });
    }
    const rings = big ? 3 : 1;
    for (let i = 0; i < rings; i++) {
      this.rings.push({ x, y: hy, r0: 6, r1: (big ? 150 : 46) * (0.76 + i * 0.24) * (0.85 + strength * 0.2), life: 0, maxLife: (big ? 0.5 : 0.3) + i * 0.08, width: (big ? 4 : 2.2) * (1 - i * 0.22), alpha: 0.9, color: '255,246,140' });
    }
    this.flashes.push({ x, y: hy, r: big ? 46 * strength : 16, life: 0, maxLife: big ? 0.2 : 0.12, rot: Math.random() * Math.PI });
    // Толчок «камеры» вдоль направления удара
    this.kickX += dx * strength * (big ? 9 : 3);
    this.kickY += dy * strength * (big ? 9 : 3);
    this.kickR += (Math.random() - 0.5) * strength * (big ? 0.01 : 0.003);
    this.trauma = Math.min(1, this.trauma + strength * (big ? 0.4 : 0.14));
  }
  private burstParticles(x: number, y: number, n: number, speed: number) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, sp = speed * (0.35 + Math.random() * 0.65);
      this.particles.push({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0, maxLife: 0.4 + Math.random() * 0.5,
        size: 1.6 + Math.random() * 2.6, stretch: 2, color: Math.random() > 0.5 ? '#fff6b0' : '#ffd84a', drag: 0.92, gravity: 40,
      });
    }
  }
  private shockwave(r0: number, r1: number, width: number, alpha: number, color: string, maxLife = 0.7) {
    this.rings.push({ x: 0, y: SHIFT, r0, r1, life: 0, maxLife, width, alpha, color });
  }

  private draw(dt: number) {
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(this.dpr * this.scale, 0, 0, this.dpr * this.scale, this.dpr * this.ox, this.dpr * this.oy);
    ctx.globalCompositeOperation = 'lighter';

    // Шлейфы летящих элементов (собираются за кадр и сразу рисуются)
    for (const t of this.trails) {
      if (t.plain) {
        // звёзды: сплошной цвет — заметно дешевле градиента на каждый кадр
        ctx.strokeStyle = `rgba(255,240,150,${t.alpha.toFixed(3)})`;
      } else {
        const g = ctx.createLinearGradient(t.x, t.y, t.x + t.dx * t.len, t.y + t.dy * t.len);
        g.addColorStop(0, `rgba(255,250,190,${t.alpha})`);
        g.addColorStop(0.35, `rgba(255,216,74,${t.alpha * 0.55})`);
        g.addColorStop(1, 'rgba(255,216,74,0)');
        ctx.strokeStyle = g;
      }
      ctx.lineCap = 'round'; ctx.lineWidth = t.width;
      ctx.beginPath(); ctx.moveTo(t.x, t.y); ctx.lineTo(t.x + t.dx * t.len, t.y + t.dy * t.len); ctx.stroke();
    }
    this.trails.length = 0;

    // Ударные волны
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life += dt;
      if (r.life >= r.maxLife) { this.rings.splice(i, 1); continue; }
      const u = r.life / r.maxLife;
      ctx.strokeStyle = `rgba(${r.color},${(r.alpha * Math.pow(1 - u, 1.8)).toFixed(3)})`;
      ctx.lineWidth = Math.max(0.3, r.width * (1 - u * 0.7));
      ctx.beginPath(); ctx.arc(r.x, r.y, lerp(r.r0, r.r1, easeOutCubic(u)), 0, Math.PI * 2); ctx.stroke();
    }
    // Вспышки — четырёхлучевые искры
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      f.life += dt;
      if (f.life >= f.maxLife) { this.flashes.splice(i, 1); continue; }
      const u = f.life / f.maxLife;
      const a = Math.pow(1 - u, 2) * 0.85, rr = f.r * (0.5 + 0.7 * u);
      ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot);
      ctx.fillStyle = `rgba(255,253,215,${a.toFixed(3)})`;
      for (let k = 0; k < 2; k++) {
        ctx.rotate(k * Math.PI * 0.5);
        ctx.beginPath(); ctx.moveTo(-rr, 0); ctx.lineTo(0, -rr * 0.12); ctx.lineTo(rr, 0); ctx.lineTo(0, rr * 0.12); ctx.closePath(); ctx.fill();
      }
      ctx.restore();
    }
    // Искры и пыль
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) { this.particles.splice(i, 1); continue; }
      const drag = Math.pow(p.drag, dt * 60);
      p.vx *= drag; p.vy = p.vy * drag + p.gravity * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      const u = p.life / p.maxLife;
      const speed = Math.hypot(p.vx, p.vy);
      ctx.globalAlpha = 1 - u * u;
      if (p.stretch > 1 && speed > 12) {
        const len = Math.min(30, speed * 0.024 * p.stretch), nx = p.vx / speed, ny = p.vy / speed;
        ctx.strokeStyle = p.color; ctx.lineWidth = p.size * (1 - u * 0.4); ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(p.x - nx * len, p.y - ny * len); ctx.lineTo(p.x, p.y); ctx.stroke();
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(0.4, p.size * (1 - u * 0.5)), 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  /** Дрожание «камеры»: затухающее, с толчком от ударов.
   *  При системной настройке «убрать анимации» экран не трясётся — сама заставка играет целиком */
  private shake(dt: number) {
    if (prefersReducedMotion()) { this.stage.style.transform = ''; this.trauma = 0; return; }
    this.trauma = Math.max(0, this.trauma - dt * 2.6);
    const decay = Math.pow(0.0008, dt);
    this.kickX *= decay; this.kickY *= decay; this.kickR *= decay;
    const q = this.trauma * this.trauma;
    const now = performance.now();
    const x = this.kickX + Math.sin(now * 0.047) * q * 7;
    const y = this.kickY + Math.cos(now * 0.061) * q * 7;
    const r = this.kickR + (Math.sin(now * 0.039) * q * 0.22 * Math.PI) / 180;
    this.stage.style.transform = `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0) rotate(${r.toFixed(4)}deg)`;
  }

  // ── Главный цикл ───────────────────────────────────────────────────────────
  private tick = (now: number) => {
    if (!this.running) return;
    if (!this.t0) { this.t0 = now; this.prev = now; }
    const t = (now - this.t0) / 1000;
    const dt = Math.min((now - this.prev) / 1000, 0.05);
    this.prev = now;
    const T = this.T;
    const fire = (key: string, fn: () => void) => { if (!this.fired.has(key)) { this.fired.add(key); fn(); } };

    if (this.variant === 'burst') {
      // Эмблема вырастает с «выбросом», ударная волна и искры разлетаются, блик проходит по знаку
      const u = clamp01(t / 0.55);
      this.badge.setAttribute('transform', `scale(${(u >= 1 ? 1 : easeOutBack(u, 1.9)).toFixed(4)})`);
      this.disc.style.opacity = String(clamp01(t / 0.25));
      this.rim.style.opacity = '1';
      this.rim.setAttribute('stroke-dashoffset', String(1 - easeOutCubic(clamp01(t / 0.5))));
      this.rimShadow.style.opacity = '1';
      this.arrows.forEach(g => { g.style.opacity = '1'; });
      this.stars.forEach(g => { g.style.opacity = '1'; });
      this.knot.style.opacity = '1';
      fire('burst', () => {
        sound.play('boom'); sound.play('chord');
        this.shockwave(200, 640, 5, 0.8, '255,240,150');
        this.shockwave(120, 480, 3, 0.6, '255,255,255', 0.55);
        this.burstParticles(0, SHIFT, 46, 420);
        this.trauma = Math.min(1, this.trauma + 0.5);
      });
      const sweep = (t - T.sweepAt) / T.sweepDur;
      if (sweep >= 0 && sweep <= 1) {
        this.emblemSweep.style.opacity = '1';
        this.emblemSweep.setAttribute('x', String(lerp(-760, 760, easeOutCubic(sweep))));
      } else this.emblemSweep.style.opacity = '0';
      if (t >= 0.55) this.caption(true);
      if (t >= T.doneAt) { this.finish(false); return; }
      this.shake(dt);
      this.draw(dt);
      this.raf = requestAnimationFrame(this.tick);
      return;
    }

    // Ободок рисуется по кругу
    if (T.ring) {
      const u = clamp01((t - T.ring[0]) / (T.ring[1] - T.ring[0]));
      this.rim.style.opacity = u > 0 ? '1' : '0';
      this.rim.setAttribute('stroke-dashoffset', String(1 - easeOutCubic(u)));
      if (u > 0) fire('rise', () => sound.play('rise'));
    }

    // Стрелы: разгоняются по своей оси и втыкаются в центр
    this.arrows.forEach((g, i) => {
      const a = LOGO_ARROWS[i].angle;
      const rad = (a * Math.PI) / 180;
      const dx = -Math.sin(rad), dy = Math.cos(rad);            // откуда летит
      const launch = T.arrowLaunch[i], flight = T.arrowFlight;
      if (t < launch) return;
      if (g.style.opacity !== '1') { g.style.opacity = '1'; sound.play('whoosh', 1); }
      const tf = t - launch;
      if (tf < flight) {
        const u = tf / flight;
        const rem = (1 - easeInPow(u, 2.5)) * 900;
        const x = dx * rem, y = dy * rem;
        g.setAttribute('transform', `translate(${x.toFixed(2)} ${y.toFixed(2)})`);
        this.trails.push({ x, y: y + SHIFT, dx, dy, len: 220 + u * 160, width: 9 + u * 5, alpha: 0.8 });
      } else {
        const th = tf - flight;
        const over = spring(th, 14, 0.03, 16, 44);
        const wob = spring(th, 2.4, 0.03, 13, 40);
        const tipX = -ARROW_TIP_Y * Math.sin(rad), tipY = ARROW_TIP_Y * Math.cos(rad);
        g.setAttribute('transform', about(tipX, tipY, `rotate(${wob.toFixed(3)})`, `translate(${(-dx * over).toFixed(2)} ${(-dy * over).toFixed(2)}) `));
        fire('arrow' + i, () => {
          this.hit(0, 0, dx, dy, i === 2 ? 1.5 : 1.15, true);
          sound.play('thunk', i === 2 ? 0.85 : 1 + i * 0.08);
        });
      }
    });

    // Звёзды: слетаются снаружи дуги, крутясь, и встают на места
    this.stars.forEach((g, i) => {
      const s = LOGO_STARS[i];
      const launch = T.starLaunch + i * T.starStagger, flight = T.starFlight;
      if (t < launch) return;
      if (g.style.opacity !== '1') { g.style.opacity = '1'; sound.play('starWhoosh'); }
      const tf = t - launch;
      let rx = s.x, ry = s.y - ARC_CY;
      const rl = Math.hypot(rx, ry) || 1; rx /= rl; ry /= rl;
      const spin = (i % 2 ? -1 : 1) * (2.2 + (i % 3) * 0.3);
      if (tf < flight) {
        const u = tf / flight;
        const e = easeInPow(u, 2.3);
        const rem = (1 - e) * 520;
        const ox = rx * rem, oy = ry * rem;
        g.setAttribute('transform', about(s.x, s.y, `rotate(${(spin * 360 * (1 - e)).toFixed(1)}) scale(${(1 + 0.18 * u).toFixed(3)})`, `translate(${ox.toFixed(2)} ${oy.toFixed(2)}) `));
        this.trails.push({ x: s.x + ox, y: s.y + oy + SHIFT, dx: rx, dy: ry, len: 90 + u * 60, width: 7, alpha: 0.7, plain: true });
      } else {
        const th = tf - flight;
        const over = spring(th, 10, 0.028, 18, 50);
        const sq = Math.exp(-th * 22) * Math.cos(th * 54);
        const wob = spring(th, 18, 0.03, 15, 42);
        const ox = -rx * over, oy = -ry * over;
        g.setAttribute('transform', about(s.x, s.y, `rotate(${wob.toFixed(2)}) scale(${(1 - 0.22 * sq).toFixed(3)} ${(1 + 0.26 * sq).toFixed(3)})`, `translate(${ox.toFixed(2)} ${oy.toFixed(2)}) `));
        fire('star' + i, () => {
          this.hit(s.x, s.y, rx, ry, 0.6, false);
          sound.play('ting', STAR_NOTES[i % STAR_NOTES.length]);
        });
      }
    });

    // Узел на пересечении — после третьей стрелы
    const knotAt = T.arrowLaunch[2] + T.arrowFlight;
    if (t >= knotAt) {
      const u = clamp01((t - knotAt) / 0.35);
      this.knot.style.opacity = '1';
      this.knot.setAttribute('transform', `scale(${easeOutBack(u, 2.2).toFixed(3)})`);
    }

    // Сборка: появляется диск, ударная волна, блик проходит по эмблеме
    if (t >= T.completeAt) {
      const u = clamp01((t - T.completeAt) / 0.5);
      this.disc.style.opacity = String(this.variant === 'compact' ? lerp(0.55, 1, easeOutCubic(u)) : easeOutCubic(clamp01(u * 1.4)));
      this.disc.setAttribute('transform', `scale(${lerp(this.variant === 'compact' ? 0.92 : 0.72, 1, easeOutBack(u, 1.4)).toFixed(4)})`);
      if (this.variant === 'compact') this.rim.style.opacity = String(lerp(0.55, 1, easeOutCubic(u)));
      this.rimShadow.style.opacity = String(easeOutCubic(u));
      fire('complete', () => {
        sound.play('boom'); sound.play('chord');
        this.shockwave(60, 560, 5, 0.85, '255,240,150', 0.75);
        this.burstParticles(0, SHIFT - 20, 40, 360);
        this.trauma = Math.min(1, this.trauma + 0.35);
      });
      const sweep = (t - (T.completeAt + 0.15)) / 0.6;
      if (sweep >= 0 && sweep <= 1) {
        this.emblemSweep.style.opacity = '1';
        this.emblemSweep.setAttribute('x', String(lerp(-760, 760, easeOutCubic(sweep))));
      } else this.emblemSweep.style.opacity = '0';
    }

    // Надпись «АДЫГЭ»: буквы поднимаются по одной, затем по слову проходит блеск
    this.letters.forEach((p, i) => {
      const at = T.wordAt + i * T.letterStagger;
      if (t < at) return;
      const u = clamp01((t - at) / T.letterDur);
      fire('letter' + i, () => sound.play('tick'));
      p.style.opacity = String(clamp01(u * 2));
      const cx = this.letterPivot[i];
      p.setAttribute('transform', `translate(0 ${lerp(26, 0, easeOutBack(u, 1.8)).toFixed(2)}) ` + about(cx, -WORDMARK_CAP / 2, `scale(${lerp(0.86, 1, easeOutBack(u, 1.6)).toFixed(3)})`));
    });
    const sweep = (t - T.sweepAt) / T.sweepDur;
    if (sweep >= 0 && sweep <= 1) {
      this.wordSweep.style.opacity = '1';
      this.wordSweep.setAttribute('x', String(lerp(-WORDMARK_WIDTH / 2 - 140, WORDMARK_WIDTH / 2 + 40, easeOutCubic(sweep))));
      fire('shimmer', () => sound.play('shimmer'));
    } else this.wordSweep.style.opacity = '0';
    if (t >= T.sweepAt && t < T.sweepAt + 0.9 && Math.random() < 0.5) {
      // искры поднимаются из надписи
      this.particles.push({
        x: (Math.random() - 0.5) * WORDMARK_WIDTH, y: WORD_BASELINE - Math.random() * WORDMARK_CAP,
        vx: (Math.random() - 0.5) * 30, vy: -40 - Math.random() * 60, life: 0, maxLife: 0.6 + Math.random() * 0.5,
        size: 1.2 + Math.random() * 1.6, stretch: 1, color: '#fff7c2', drag: 0.97, gravity: -10,
      });
    }

    this.shake(dt);
    this.draw(dt);
    if (t >= T.doneAt) { this.finish(false); return; }
    this.raf = requestAnimationFrame(this.tick);
  };
}

function prefersReducedMotion(): boolean {
  return typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}
