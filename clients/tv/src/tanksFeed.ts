/**
 * Лента состояния «Танков» для ТВ. Сервер присылает game:public 50 раз в секунду; чтобы
 * не перерисовывать всё приложение на каждый снимок, App кладёт снимки сюда, а экран
 * танков подписывается сам (useSyncExternalStore) и рисует канвас с интерполяцией
 * между снимками — движение на 60 кадрах/с при 50 снимках/с.
 */
import type { TanksEvent } from '../../../games/tanks/engine';

export interface Snap { g: any; at: number }

/** интерфейсу ТВ (таблица, таймер, баннеры) хватает ~12 обновлений в секунду; канвас читает снимки напрямую */
const NOTIFY_MS = 80;

class TanksFeed {
  private snaps: Snap[] = [];
  private cur: any = null;
  private listeners = new Set<() => void>();
  private lastNotify = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** события боя с последнего кадра (fire/hit/kill/…) — экран забирает их сам */
  events: TanksEvent[] = [];
  /** когда пришёл последний снимок (performance.now) */
  lastAt = 0;

  get = () => this.cur;
  subscribe = (l: () => void) => { this.listeners.add(l); return () => { this.listeners.delete(l); }; };

  push(g: any): void {
    const prev = this.cur;
    this.cur = g;
    this.lastAt = performance.now();
    this.snaps.push({ g, at: this.lastAt });
    if (this.snaps.length > 8) this.snaps.shift();
    // снимок доступен канвасу сразу; подписчиков React уведомляем не чаще NOTIFY_MS,
    // кроме смены статуса (бой окончен, пауза) — она должна быть видна немедленно
    const important = !prev || prev.status !== g.status || !!g.result !== !!prev.result || prev.suddenDeath !== g.suddenDeath;
    const t = this.lastAt;
    if (important || t - this.lastNotify >= NOTIFY_MS) { this.lastNotify = t; this.notify(); return; }
    if (this.timer) return;
    this.timer = setTimeout(() => { this.timer = null; this.lastNotify = performance.now(); this.notify(); }, NOTIFY_MS - (t - this.lastNotify));
  }
  private notify(): void { for (const l of this.listeners) l(); }
  event(ev: TanksEvent): void { this.events.push(ev); if (this.events.length > 200) this.events.splice(0, 100); }
  drain(): TanksEvent[] { const e = this.events; this.events = []; return e; }

  /** Два соседних снимка для интерполяции на момент renderTime (performance.now) */
  pair(renderTime: number): { a: Snap | null; b: Snap | null; alpha: number } {
    const s = this.snaps;
    if (s.length === 0) return { a: null, b: null, alpha: 0 };
    if (s.length === 1) return { a: s[0], b: s[0], alpha: 0 };
    for (let i = s.length - 1; i > 0; i--) {
      if (s[i - 1].at <= renderTime) {
        const a = s[i - 1], b = s[i];
        const span = Math.max(1, b.at - a.at);
        return { a, b, alpha: Math.min(1.2, Math.max(0, (renderTime - a.at) / span)) };
      }
    }
    return { a: s[0], b: s[1], alpha: 0 };
  }

  reset(): void { this.snaps = []; this.cur = null; this.events = []; this.lastAt = 0; if (this.timer) { clearTimeout(this.timer); this.timer = null; } for (const l of this.listeners) l(); }
}

export const tanksFeed = new TanksFeed();
/** задержка отрисовки: показываем состояние на ~1,5 снимка позади, чтобы всегда было чем интерполировать */
export const RENDER_DELAY_MS = 40;
