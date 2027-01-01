// A whole application without an operating system: a window, a program behind it, a disk and somebody who saves and types. Each process has
// its own copy of the compiled core, and the one that decides has another. What happens next is always chosen here, from a seed, among all
// that could happen, messages in any order included. Nothing waits for a clock. What is right is looked at from outside, never asked of the core.
import { loadCore } from '../../js/load-node.js';
import { DEED, PHASE, ORDER } from '../../js/core.js';
const first = loadCore();

export const dice = (seed) => { let s = seed >>> 0; return (n) => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) % n; }; };

/** What the two versions do. A says seconds and its writer makes milliseconds of them, B says milliseconds. Each understands only itself. */
const code = { A: { send: () => 7, write: (v) => v * 1000, show: (n) => 'saved ' + n }, B: { send: () => 7000, write: (v) => v, show: (n) => `saved ${n}, all well` } };
const waits = ['click save', 'finish save'];

export class World {
  constructor(seed, o = {}) {
    Object.assign(this, { roll: dice(seed), o: { saves: 4, keys: 6, offers: 1, patient: false, ...o }, pool: [], held: [], store: [], ops: [], typed: 0, results: [], log: [], disk: 'A', watches: [], waited: 0 });
    this.coord = first.another(); this.coord.ask(5, this.disk); this.procs = new Map(); this.n = 0; this.join('window'); this.join('behind');
  }
  /* The host: carries messages and does what the core asks for. */
  join(role) { const id = this.n++; this.procs.set(id, { id, role, core: first.another(), code: null, jobs: new Map(), dead: false }); this.decide([2, id]); return id; }
  /** A process is gone. Everybody hears of it, each after all that it had sent them. */
  lose(p) { p.dead = true; this.died = true; this.decide([3, p.id]); for (const q of this.procs.values()) if (!q.dead && q.code) this.mourn(q, p); }
  /** As with any pipe: that the other end is gone is heard after everything that it had sent. */
  mourn(q, p) { this.later(`${q.role} hears that ${p.role} is gone`, () => { if (q.dead) return; if (this.pool.some((x) => x.from === p && x.to === q)) this.mourn(q, p); else this.at(q, [8, p.id]); }); }
  of(role) { return [...this.procs.values()].find((p) => p.role === role && !p.dead); }
  later(name, f, from, to) { this.pool.push({ name, f, from, to, slow: this.roll(4) === 0 }); } // some take very much longer than others
  decide(h) {
    for (const c of this.coord.ask(6, h)) {
      if (c[0] === 0) { const [, m, a, t, w, peers, lost, o] = c, p = this.procs.get(m); this.later(`${ORDER[o]} to ${p.role}`, () => { if (!p.dead) this.at(p, [6, a, t, w, peers, lost, o]); if (this.o.twice && this.roll(2)) this.later(`${ORDER[o]} to ${p.role} again`, () => !p.dead && this.at(p, [6, a, t, w, peers, lost, o])); }); }
      else if (c[0] === 1) this.later('write the decision', () => this.write(c[1], c[2]));
      else if (c[0] === 2) this.later('read the decision', () => this.decide([6, c[1], this.disk]));
      else if (c[0] === 3) { const p = this.procs.get(c[1]); p.code = c[2]; p.core.ask(3, [p.id, this.o.patient, p.code]); for (const f of this.held.splice(0)) this.later('what had to wait', f); }
      else if (c[0] === 4) { if (this.o.late) this.later(`too late for ${PHASE[c[2]]}`, () => this.decide([4, c[1], c[2]])); this.watches.push([c[1], c[2]]); }
      else this.results.push(c[2]);
    }
  }
  write(a, v) {
    const how = this.o.disk ? this.roll(4) : 0; // written, not written, and both without anybody knowing
    if (how === 0 || how === 2) this.disk = v; this.decide([5, a, [1, 0, 2, 2][how]]);
  }
  /** Something happened in a process. Gives back what the core said about the work itself. */
  at(p, e) {
    const say = {}; const acts = this.o.deaf ? this.o.deaf(p, e, () => p.core.ask(4, e)) : p.core.ask(4, e);
    for (const x of acts) {
      if (x[0] === 0) { const r = x[2]; this.later(`${p.role} answers`, () => { if (!p.dead) this.decide([1, p.id, x[1], r]); if (this.o.twice && this.roll(2)) this.later(`${p.role} answers again`, () => this.decide([1, p.id, x[1], r])); }); }
      else if (x[0] === 1) this.later(`${p.role}: ${DEED[x[2]]}`, () => { if (p.dead) return; const ok = !(this.o.fail === DEED[x[2]] && this.roll(3) === 0); if (ok && DEED[x[2]] === 'switch') p.code = this.target; this.at(p, [7, x[1], x[2], ok]); });
      else if (x[0] === 2) say.job = x[1]; else if (x[0] === 3) say.wait = true; else if (x[0] === 4) say.ticket = x[1];
      else if (x[0] === 5) { const q = this.procs.get(x[1]); this.later(`${q.role} hears that it is over`, () => !q.dead && this.at(q, [5, x[2], p.id]), p, q); }
      else if (x[0] === 6) { const h = this.held.splice(0); for (const f of h) this.later('what had to wait', f); } else if (x[0] === 8) this.mourn(p, this.procs.get(x[1])); else throw new Error('the core lost count');
    }
    return say;
  }
  /* The application. */
  save(op = { n: this.ops.length, saw: [], replies: 0 }) {
    const w = this.of('window'); if (!this.ops.includes(op)) this.ops.push(op); op.home = w;
    if (!w.code || !this.of('behind').code) { this.held.push(() => this.save(op)); return; } // one of them may not start yet
    const b = this.at(w, [0, 'click save']); if (b.wait) { this.waited++; this.held.push(() => this.save(op)); return; }
    op.saw.push(w.code); const v = code[w.code].send(), back = this.of('behind');
    const { ticket } = this.at(w, [4, b.job, back.id]);
    const arrives = () => {
      if (back.dead) { op.lost = true; if (!w.dead) this.at(w, [3, b.job]); return; }
      const took = this.at(back, [1, ticket]); if (took.wait) { this.held.push(arrives); return; } const j = took.job; op.saw.push(back.code); const n = code[back.code].write(v); this.store.push({ op: op.n, n });
      // It goes on for a while, and hands something on to itself.
      const t2 = this.at(back, [4, j, back.id]).ticket;
      this.later('the writer finishes', () => { if (back.dead) return; const k = this.at(back, [1, t2]).job; op.saw.push(back.code); this.at(back, [3, k]); });
      this.later('the answer arrives', () => { if (w.dead || op.lost) return; op.saw.push(w.code); op.replies++; op.shown = code[w.code].show(n); this.at(w, [3, b.job]); }, back, w);
      this.at(back, [3, j]);
    };
    this.later('the save arrives', arrives, w, back);
  }
  key() { const w = this.of('window'); if (!w.code) { this.held.push(() => this.key()); return; } const b = this.at(w, [0, 'key']); if (b.wait) throw new Error('typing had to wait'); this.typed++; this.at(w, [3, b.job]); }
  offer(v = 'B') { this.target = v; this.decide([0, v, waits]); }
  /** Lets everything happen, in an order that the seed decides. */
  run() {
    const todo = [...Array(this.o.saves).fill(['save', () => this.save()]), ...Array(this.o.keys).fill(['key', () => this.key()]), ...Array(this.o.offers).fill(['offer', () => this.offer()]), ...(this.o.also ?? []).map((f) => ['also', () => f(this)])];
    const pace = 1 + this.roll(8); // how much happens before somebody does something else
    for (let i = 0; todo.length || this.pool.length; i++) {
      if (i > 5000) throw new Error('it never comes to an end'); const some = () => todo.length && (!this.pool.length || this.roll(pace) === 0) ? this.roll(todo.length) : todo.length + this.roll(this.pool.length); let k = some(); for (let t = 0; t < 6 && this.pool[k - todo.length]?.slow; t++) k = some();
      const [name, f] = k < todo.length ? todo.splice(k, 1)[0] : ((x) => [x.name, x.f])(this.pool.splice(k - todo.length, 1)[0]); this.log.push(name); f(); this.o.each?.(this);
    }
    return this;
  }
  /** Nobody does anything, and an update is offered: it has to come through. */
  calm() { const { late, disk, fail } = this.o; Object.assign(this.o, { late: false, disk: false, fail: null }); for (const [a, p] of this.watches.splice(0)) this.decide([4, a, p]); if (this.coord.ask(7, 0)[1][2] !== 'B') this.offer(); this.o.saves = this.o.keys = this.o.offers = 0; this.o.also = []; this.run(); Object.assign(this.o, { late, disk, fail }); return this; }
  /** What anybody outside can see to be wrong. */
  wrong() {
    const out = [];
    for (const s of this.store) if (s.n !== 7000) out.push(`save ${s.op} stored ${s.n}`);
    for (const op of this.ops) { if (new Set(op.saw).size > 1) out.push(`save ${op.n} saw ${op.saw}`); const w = this.store.filter((s) => s.op === op.n).length; if (w > 1) out.push(`save ${op.n} was written ${w} times`); if (!op.lost && !op.home.dead && !this.died && (w !== 1 || op.replies !== 1)) out.push(`save ${op.n} was lost`); }
    for (const p of this.procs.values()) if (!p.dead && p.code && p.core.ask(7, 0)[0][5] !== p.code) out.push('the core and the host disagree about what runs');
    if (this.held.length) out.push('something still waits'); const live = [...this.procs.values()].filter((p) => !p.dead && p.code); if (new Set(live.map((p) => p.code)).size > 1) out.push('two versions are running'); if (live.some((p) => p.code !== this.disk)) out.push('the next start would be another version');
    return out;
  }
  state() { const [m, c] = this.coord.ask(7, 0); return { phase: PHASE[c[0]], version: c[2], disk: this.disk }; }
}
