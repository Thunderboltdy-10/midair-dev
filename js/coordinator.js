// The one place where it is decided which version an application is. It only carries out what the core says, and is the same in every kind of application.
import { PHASE } from './core.js';
const RESULT = ['deferred', 'active', 'complete', 'stuck'];

export class Coordinator {
  #core; #host; #tries = 0; #began = 0; #offer = null; #timers = new Set();
  /**
   * @param {import('./core.js').Core} core
   * @param {{version: string, send(to: number, order: any[]): void, store(version: string): Promise<boolean | null>, look(): Promise<string>, admit(who: number, version: string): void, result?(r: any): void, patience?: number, rest?: number}} host
   *   `store` makes the decision last, and says whether it did, or null if nobody knows.
   */
  constructor(core, host) { this.#core = core; this.#host = host; core.ask(5, host.version); }
  get version() { return this.#core.stand()[1][2]; } get phase() { return PHASE[this.#core.stand()[1][0]]; }
  join(who) { this.#on([2, who]); } leave(who) { this.#on([3, who]); } report(who, [attempt, r]) { this.#on([1, who, attempt, r]); }
  /** An update that the checker accepts for the version that runs. It is tried until it comes through, or another one is offered. */
  offer(version, waits) { this.#offer = { version, waits }; this.#tries = 0; this.#on([0, version, waits]); }
  stop() { for (const t of this.#timers) clearTimeout(t); this.#timers.clear(); this.#offer = null; }
  #wait(ms, f) { const t = setTimeout(() => { this.#timers.delete(t); f(); }, ms); this.#timers.add(t); }
  #on(h) {
    if (h[0] === 0) this.#began = Date.now();
    for (const c of this.#core.ask(6, h)) switch (c[0]) {
      case 0: this.#host.send(c[1], c.slice(2)); break;
      case 1: this.#host.store(c[2]).then((ok) => this.#on([5, c[1], ok === true ? 1 : ok === false ? 0 : 2]), () => this.#on([5, c[1], 2])); break;
      case 2: this.#host.look().then((v) => this.#on([6, c[1], v]), () => this.#wait(1000, () => this.#on([5, c[1], 2]))); break;
      case 3: this.#host.admit(c[1], c[2]); break; case 4: this.#wait(this.#host.patience ?? 2000, () => this.#on([4, c[1], c[2]])); break;
      case 5: { const [n, ...more] = c[2], result = RESULT[n]; this.#host.result?.({ result, attempt: c[1], more }); if (result === 'complete') this.#offer = null;
        // Somebody was busy, or the disk was full. It is tried again, soon at first and then every few seconds. An attempt that comes to nothing costs next to nothing.
        // Where others had to wait for it, such as requests to a server, the pause is long against that (`rest` times as long).
        if (result === 'deferred' && this.#offer) this.#wait(Math.max((this.#host.rest ?? 0) * (Date.now() - this.#began), Math.min(4000, 50 * 2 ** this.#tries++) * (0.5 + Math.random() / 2)), () => this.#offer && this.#on([0, this.#offer.version, this.#offer.waits])); if (result === 'stuck') this.#wait(1000, () => this.#on([7])); break; }
    }
  }
}
