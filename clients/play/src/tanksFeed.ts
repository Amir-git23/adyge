/**
 * Лента состояния «Танков» для телефона. Сервер шлёт game:public и game:private 20 раз в
 * секунду; App кладёт их сюда (без setState всего приложения), а экран танков подписывается
 * сам. События боя (fire/hit/kill) — для вибрации и звука на телефоне.
 */
import type { TanksEvent } from '../../../games/tanks/engine';

class TanksFeed {
  private pub: any = null;
  private priv: any = null;
  private lPub = new Set<() => void>();
  private lPriv = new Set<() => void>();
  events: TanksEvent[] = [];
  getPub = () => this.pub;
  getPriv = () => this.priv;
  subscribePub = (l: () => void) => { this.lPub.add(l); return () => { this.lPub.delete(l); }; };
  subscribePriv = (l: () => void) => { this.lPriv.add(l); return () => { this.lPriv.delete(l); }; };
  pushPub(g: any) { this.pub = g; for (const l of this.lPub) l(); }
  pushPriv(g: any) { this.priv = g; for (const l of this.lPriv) l(); }
  event(ev: TanksEvent) { this.events.push(ev); if (this.events.length > 120) this.events.splice(0, 60); }
  drain(): TanksEvent[] { const e = this.events; this.events = []; return e; }
  reset() { this.pub = null; this.priv = null; this.events = []; for (const l of this.lPub) l(); for (const l of this.lPriv) l(); }
}
export const tanksFeed = new TanksFeed();
