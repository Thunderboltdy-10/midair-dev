// What runs inside each process of an application, next to its code. It decides nothing. It tells the core what begins and ends, and does what the
// core asks for. It keeps no list of what happened: only numbers of pieces of work that are still going on.
import { DEED, ORDER } from './core.js';
const NAME = Symbol.for('midair'), SHOWN = Symbol.for('midair.shown'); // what shows everything once more, and hears who shows something, if a library can do that

export class Agent {
  #stale = false; #core; #host; #slots = new Map(); #next = null; #loaded = null; #listeners = new Map(); #channels = new Map(); #early = new Map(); #late = []; #unheard = []; #began = false;
  /** What the variables at the top of the program are called, and how to get to them. */
  g = Object.create(null);
  /** Files next to the code that are the same in every version. */
  libraries = new Map();
  /** The piece of work that runs at this moment, or null. */
  j = null;
  /** Functions that were called from outside although the build did not expect it. With one of these, nothing is replaced any more. */
  strange = new Set();
  /**
   * @param {import('./core.js').Core} core
   * @param {{me: number, version: string, patient: boolean, tell(report: any[]): void, load(target: string): Promise<void>, hold?(): any[], drop?(target: string): void}} host
   *   `load` gets the verified code for an update and runs it, which only calls `ready`. `hold` waits for the next order without letting anything else happen. Where there is none, only what comes through `gate` can wait.
   */
  constructor(core, host) { this.#core = core; this.#host = host; core.ask(3, [host.me, host.patient, host.version]); this.version = host.version; }
  install() { globalThis[NAME] = this; return this; }

  // ---- For the host ---------------------------------------------------------------------------------------------------------------------
  /** An order from the coordinator: attempt, target, waits, peers, lost, and what to do. */
  order([attempt, target, waits, peers, lost, what]) { if (ORDER[what] === 'stage') this.#next = { attempt, target }; this.#at([6, attempt, target, waits, peers, lost, what]); }
  /** The way to another process of the application. `post` sends, and what arrives is given to `arrive`. */
  channel(role, to, post) {
    this.#channels.set(role, { to, post }); for (const { j, v } of this.#early.get(role)?.splice(0) ?? []) { post([0, this.#at([4, j, to]).ticket, v]); this.#at([3, j]); }
  }
  /** That process is not there any more. What is sent to it waits for the next one. */
  parted(role) { this.#channels.delete(role); }
  arrive(role, m) {
    if (m[0] === 1) { this.#at([5, m[1], m[2]]); return; }
    // While the program still starts, it may not listen yet. What arrives then waits for it.
    if (this.#unheard.length || !this.#began && !this.#listeners.get(role)?.size) { this.#unheard.push([role, m]); return; } this.#hear(role, m);
  }
  #catchUp(all) { while (this.#unheard.length && (all || this.#began || this.#listeners.get(this.#unheard[0][0])?.size)) this.#hear(...this.#unheard.shift()); }
  #hear(role, m) {
    let say; while ((say = this.#at([1, m[1]])).wait) this.order(this.#host.hold());
    const was = this.j; this.j = say.job; try { for (const f of [...this.#listeners.get(role) ?? []]) { try { f({ data: m[2] }); } catch (e) { report(e); } } } finally { this.j = was; this.#at([3, say.job]); }
  }
  gone(who) { this.#catchUp(true); this.#at([8, who]); }
  stand() { return this.#core.stand()[0]; }

  // ---- For the code ---------------------------------------------------------------------------------------------------------------------
  slot(name) { let s = this.#slots.get(name); if (!s) this.#slots.set(name, s = { name, f: null }); return s; }
  define(vars) { Object.defineProperties(this.g, Object.getOwnPropertyDescriptors(vars)); }
  /** Something is being shown by the part of the program that calls this. */
  look() { for (const s of globalThis[SHOWN] ?? []) try { s.look(); } catch { /* it was called like any other function */ } }
  add(name, value) { Object.defineProperty(this.g, name, { value, writable: true, enumerable: true, configurable: true }); }
  /** What turns the running version into this one is ready, and is not to be done yet. Code is only loaded once, also if it takes several attempts until it is needed. */
  ready(target, run) { this.#loaded = { target, run }; }
  start() { this.j = this.#begin('start'); } started() { const j = this.j; this.j = null; this.#at([3, j]); this.#began = true; queueMicrotask(() => this.#catchUp()); }

  #begin(name) {
    let say = this.#at([0, name]); if (!say.wait) return say.job;
    // Whoever calls needs the answer now, and where nothing can be held, the update is given up instead. After something was promised that is too late.
    if (!this.#host.hold) { this.#at([9, 0]); say = this.#at([0, name]); this.#at([9, 1]); if (say.wait) throw new Error('midair: this cannot wait'); return say.job; }
    while (say.wait) { this.order(this.#host.hold()); say = this.#at([0, name]); } return say.job;
  }
  /** Something that whoever calls does not wait for, such as an answer to a request. While an update is on its way it is put off, and then everything comes in its order. */
  gate(slot, f, next = false) {
    if (this.j !== null) return f(); let say; if (!next && this.#late.length || (say = this.#at([0, slot.name])).wait) { if (next) this.#late.unshift([slot, f]); else this.#late.push([slot, f]); return; }
    this.j = say.job; try { return f(); } finally { this.j = null; this.#at([3, say.job]); }
  }
  /** One in each turn, as if it had just come. What has to wait again is let in after the next update. */
  #letIn() { const l = this.#late, x = l.shift(); if (!x) return; try { this.gate(x[0], x[1], true); } catch (e) { report(e); } if (l.length && l[0][1] !== x[1]) setTimeout(() => this.#letIn()); }
  /** Something outside calls. Inside of a piece of work that runs already, it belongs to that. */
  begin(slot) { return this.j === null ? this.j = this.#begin(slot.name) : null; }
  done(j) { if (j !== null) { this.j = null; this.#at([3, j]); } }
  /** What is in a field of several lines is only put there as its `value`, as far as the build could see. If it is not so, that is noticed here. */
  fields() {
    const agent = this, P = globalThis.HTMLTextAreaElement?.prototype; if (!P) return; const of = (k) => { for (let o = Object.getPrototypeOf(P); o; o = Object.getPrototypeOf(o)) { const d = Object.getOwnPropertyDescriptor(o, k); if (d) return d; } };
    for (const k of ['textContent', 'innerText', 'innerHTML', 'nodeValue', 'defaultValue', 'append', 'prepend', 'replaceChildren', 'appendChild', 'insertBefore', 'replaceChild', 'removeChild', 'insertAdjacentHTML', 'insertAdjacentText', 'insertAdjacentElement', 'setHTMLUnsafe', 'setHTML', 'normalize']) {
      const d = Object.getOwnPropertyDescriptor(P, k) ?? of(k); if (!d) continue; const f = d.set ?? d.value; if (typeof f !== 'function') continue;
      const g = { [k](...l) { agent.odd({ name: `${k} of a field` }); return Reflect.apply(f, this, l); } }[k]; Object.defineProperty(P, k, d.set ? { ...d, set: g } : { ...d, value: g });
    }
  }
  odd(slot) { this.strange.add(slot.name); }
  /** A function that waits for things. `first` is false as soon as it has waited once: whoever called it has then gone on long ago. */
  in(slot) { if (this.j === null) return { j: this.j = this.#begin(slot.name), alone: true }; this.#at([2, this.j]); return { j: this.j, alone: false }; }
  off(t, v) { if (t.alone) this.j = null; return v; }
  on(t, v) { this.j = t.j; t.alone = true; return v; }
  up(t) { if (this.j !== t.j) { this.j = t.j; t.alone = true; } }
  end(t) { if (t.alone) this.j = null; this.#at([3, t.j]); }
  then(p, how, l) {
    const j = this.j; if (j === null || !(p instanceof Promise)) return p[how](...l); this.#at([2, j]);
    const over = () => { this.j = null; this.#at([3, j]); }, go = (f) => (v) => { this.j = j; try { return f(v); } finally { over(); } }, is = (f) => typeof f === 'function';
    if (how === 'finally') return p.finally(go(is(l[0]) ? () => l[0]() : () => {})); const [a, b] = how === 'catch' ? [undefined, l[0]] : l;
    return p.then(go(is(a) ? a : (v) => v), go(is(b) ? b : (e) => { throw e; }));
  }
  connect(role) {
    let l = this.#listeners.get(role); if (!l) this.#listeners.set(role, l = new Set());
    return { postMessage: (v) => {
      const own = this.begin({ name: 'message' }), c = this.#channels.get(role);
      try { if (c) c.post([0, this.#at([4, this.j, c.to]).ticket, v]); else { this.#at([2, this.j]); let e = this.#early.get(role); if (!e) this.#early.set(role, e = []); e.push({ j: this.j, v: structuredClone(v) }); } } finally { this.done(own); }
    }, addEventListener: (_, f) => { l.add(f); queueMicrotask(() => this.#catchUp()); }, removeEventListener: (_, f) => { l.delete(f); } };
  }

  // ---- What the core answers ------------------------------------------------------------------------------------------------------------
  #at(e) {
    const say = {};
    for (const a of this.#core.ask(4, e)) switch (a[0]) {
      case 0: this.#host.tell([a[1], a[2]]); break; case 1: this.#do(a[1], DEED[a[2]], a[2]); break; case 2: say.job = a[1]; break; case 3: say.wait = true; break; case 4: say.ticket = a[1]; break;
      case 5: for (const c of this.#channels.values()) if (c.to === a[1]) c.post([1, a[2], this.#host.me]); break;
      case 6: if (this.#stale) { this.#stale = false; queueMicrotask(() => { for (const s of globalThis[SHOWN] ?? []) try { s.again(); } catch (e) { report(e); } }); } if (this.#late.length) setTimeout(() => this.#letIn()); break; case 8: this.#host.mourn?.(a[1]); break; default: throw new Error('midair: work was counted wrongly');
    }
    return say;
  }
  #do(attempt, deed, n) {
    const next = this.#next, run = () => this.#loaded?.target === next?.target ? this.#loaded?.run : undefined, did = (ok) => this.#at([7, attempt, n, ok]);
    if (deed === 'stage') {
      const say = () => { if (this.strange.size) this.#host.trouble?.('called from outside: ' + [...this.strange].slice(0, 5).join(', ')); return did(!!run() && !this.strange.size); };
      if (this.strange.size || run()) queueMicrotask(say); else this.#host.load(next.target).then(say, (e) => { this.#host.trouble?.(String(e?.message ?? e)); did(false); }); return;
    }
    if (deed === 'convert') return did(!!run() && !this.strange.size);
    // From here on there is only one way. It changes which code is found, and nothing else.
    if (deed === 'switch') { let ok = true; try { run()(); this.version = next.target; this.#stale = true; } catch (e) { ok = false; report(e); } return did(ok); }
    if (deed === 'retire') { this.#next = this.#loaded = null; return did(true); } if (deed === 'drop' && next?.attempt === attempt) { this.#next = null; this.#host.drop?.(next.target); }
  }
}
const report = (e) => { if (typeof reportError === 'function') reportError(e); else queueMicrotask(() => { throw e; }); };
