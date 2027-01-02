/**
 * Лента состояния «Танков» для телефона. Сервер шлёт game:private ~17 раз в секунду; App кладёт их
 * сюда, а экран танков подписывается сам. Уведомления подписчиков ограничены ~10 Гц (всегда последним
 * снимком): телефону в бою нужны только HP и перезарядка, и перерисовывать интерфейс 40 раз в секунду
 * ему незачем — от этого телефон «тормозил». События боя (fire/hit/kill) — для вибрации и подсказок.
 */
import type { TanksEvent } from '../../../games/tanks/engine';

const NOTIFY_MS = 90;

class TanksFeed {
  private pub: any = null;
  private priv: any = null;
  private lPub = new Set<() => void>();
  private lPriv = new Set<() => void>();
  private lastPriv = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  events: TanksEvent[] = [];
  getPub = () => this.pub;
  getPriv = () => this.priv;
  subscribePub = (l: () => void) => { this.lPub.add(l); return () => { this.lPub.delete(l); }; };
  subscribePriv = (l: () => void) => { this.lPriv.add(l); return () => { this.lPriv.delete(l); }; };
  /** публичный снимок телефону в бою не нужен (лёгкая выжимка от сервера) — просто храним */
  pushPub(g: any) { this.pub = g; }
  pushPriv(g: any) {
    this.priv = g;
    const t = performance.now();
    if (t - this.lastPriv >= NOTIFY_MS) { this.lastPriv = t; this.notifyPriv(); return; }
    if (this.timer) return;
    this.timer = setTimeout(() => { this.timer = null; this.lastPriv = performance.now(); this.notifyPriv(); }, NOTIFY_MS - (t - this.lastPriv));
  }
  private notifyPriv() { for (const l of this.lPriv) l(); }
  event(ev: TanksEvent) { this.events.push(ev); if (this.events.length > 120) this.events.splice(0, 60); }
  drain(): TanksEvent[] { const e = this.events; this.events = []; return e; }
  reset() { this.pub = null; this.priv = null; this.events = []; if (this.timer) { clearTimeout(this.timer); this.timer = null; } for (const l of this.lPriv) l(); }
}
export const tanksFeed = new TanksFeed();
