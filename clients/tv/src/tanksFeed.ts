/**
 * Лента состояния «Танков» для ТВ. Сервер присылает game:public 20 раз в секунду; чтобы
 * не перерисовывать всё приложение на каждый снимок, App кладёт снимки сюда, а экран
 * танков подписывается сам (useSyncExternalStore) и рисует канвас с интерполяцией
 * между снимками — движение на 60 кадрах/с при 20 снимках/с.
 */
import type { TanksEvent } from '../../../games/tanks/engine';

export interface Snap { g: any; at: number }

class TanksFeed {
  private snaps: Snap[] = [];
  private cur: any = null;
  private listeners = new Set<() => void>();
  /** события боя с последнего кадра (fire/hit/kill/…) — экран забирает их сам */
  events: TanksEvent[] = [];
  /** когда пришёл последний снимок (performance.now) */
  lastAt = 0;

  get = () => this.cur;
  subscribe = (l: () => void) => { this.listeners.add(l); return () => { this.listeners.delete(l); }; };

  push(g: any): void {
    this.cur = g;
    this.lastAt = performance.now();
    this.snaps.push({ g, at: this.lastAt });
    if (this.snaps.length > 6) this.snaps.shift();
    for (const l of this.listeners) l();
  }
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

  reset(): void { this.snaps = []; this.cur = null; this.events = []; this.lastAt = 0; for (const l of this.listeners) l(); }
}

export const tanksFeed = new TanksFeed();
/** задержка отрисовки: показываем состояние на ~1,5 снимка позади, чтобы всегда было чем интерполировать */
export const RENDER_DELAY_MS = 70;
