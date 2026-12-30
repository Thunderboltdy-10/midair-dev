// The part that ships inside the program. No dependencies, runs anywhere JS runs.
//
// Vocabulary
//   gen     one compiled version of one module. Holds a slot per function: `f12` is
//           undefined until something newer replaces function 12.
//   entry   one replacement for one function, linked to the one before it.
//   scope   a compiled-in accessor for the variables of one live function call,
//           so newer code can read and write them.
//   epoch   a period between two switches. Async work remembers the epoch it began
//           in, and keeps getting that epoch's code until it finishes.

import { Wire } from './wire.js';

const own = Object.hasOwn;
const def = Object.defineProperty;
const isObj = (x) => x !== null && typeof x === 'object';

const macrotask = typeof setImmediate === 'function' ? (f) => setImmediate(f) : (() => {
  const ch = new MessageChannel(), q = [];
  ch.port1.onmessage = () => q.shift()?.();
  return (f) => { q.push(f); ch.port2.postMessage(0); };
})();
const sleep = (ms) => new Promise((r) => { const t = setTimeout(r, ms); t.unref?.(); });

/** Goes up when update files start to need something that older copies of this file do not have. */
export const LEVEL = 3;
class Runtime {
  ep = null;                      // epoch of the old work running right now, or null
  back = -1;                      // the next call goes to its version from this switch or earlier
  pins = new Map();               // function number -> oldest switch whose version is still needed
  now = { seq: 0, n: 0 };         // current epoch and how many async calls belong to it
  old = 0;                        // async calls still running from earlier epochs
  epochs = [];
  alias = new Map();              // file -> the module it stands for now, once it has been renewed
  mods = new Map();               // module -> { gens, view, loaded, late }
  entries = new Map();            // function number -> newest entry
  shapes = new Map();             // shape -> { list: [conversion] }
  extras = new Map();             // scope id -> variables added since
  extraSeq = 0;
  recasts = new Map();            // scope id -> variables whose meaning changed
  symbols = new Map();
  here = new Map();               // plain JavaScript that goes along with the program -> its address
  listeners = new Set();
  busy = Promise.resolve();
  version = null;
  config = null;
  waiters = new Set();
  status = { state: 'idle', history: [] };
  wire = new Wire(this);          // what is exchanged with other programs

  // ---- called by compiled code ------------------------------------------------

  gen(mod, slots) {
    const m = this.mod(mod);
    slots.mod = mod;
    m.gens.push(slots);
    if (slots.rel !== undefined && this.entries.size) { // part of a page that is only loaded now: what has been replaced since it was built is replaced here too
      const at = this.order.indexOf(slots.rel); if (at >= 0) for (const k in slots) { const e = k[0] === 'f' && this.entries.get(+k.slice(1)); if (e && this.order.indexOf(e.rel) > at) slots[k] = e; }
    }
    return slots;
  }
  order = [];                     // versions this program has run, oldest first
  packages = new Map();           // packages that updates may use
  /** `part`: only the names that were used, because the package is large. Several files may each bring some. */
  give(name, x, part) { const h = this.packages.get(name); if (!h || !part) this.packages.set(name, x); else if (this.some.has(name)) Object.defineProperties(h, Object.getOwnPropertyDescriptors(x)); if (part) { if (!h) this.some.add(name); } else this.some.delete(name); }
  some = new Set();
  /** What a page loads later: `ways.at` file -> the file that brings it, `ways.roots` how to load that, `ways.packages` who uses a package. */
  opens(ways) { this.ways = ways; for (const id in ways.at) { const m = this.mod(id); m.open ??= () => ways.roots[ways.at[id]](); } }
  mod(id) {
    let m = this.mods.get(id);
    if (!m) this.mods.set(id, m = { id, gens: [], view: Object.create(null), loaded: false, late: [] });
    return m;
  }
  /** `import()` of a project file from inside an update. */
  async open(id) {
    const m = this.mod(id);
    if (!m.loaded) await (m.open ?? m.gens[0].open)();
    return '$default' in m.view ? Object.create(m.view, { default: { get: () => m.view.$default } }) : m.view;
  }
  /** `import(name)` where the name is only known while the program runs. */
  load1(name, from) {
    if (!/^\.\.?\//.test(name)) return this.imp(name);
    const at = decodeURI(new URL(name, 'x://x/' + from).pathname.slice(1)), stem = at.replace(/\.[cm]?[jt]sx?$/, '');
    for (const id of [at, ...['.ts', '.tsx', '.mts', '.js', '.jsx', '.mjs'].map((x) => stem + x), ...['.ts', '.tsx', '.js'].map((x) => `${at}/index${x}`)]) { const now = this.alias.get(id) ?? id; if (this.mods.has(now)) return this.open(now); }
    return this.imp(this.at(at)?.href ?? name);
  }
  /** Address of a file in the build of the version running now. `first`: where it was in the build we started from. */
  at(file, first) { const v = this.next ?? this.version; return first && (!this.home || v === this.config?.version) ? first : this.home ? new URL(file, this.home(v)) : undefined; }
  /** Files that go along with the program without being part of it. The copy that is loaded stays the only one. */
  carry(files, url) { for (const f of files) if (!this.here.has(f)) this.here.set(f, new URL(f, url).href); }
  meta(mod, file) { const g = this.mod(mod).gens.find((x) => x.meta); return g ? g.meta() : { url: this.at(file)?.href }; }
  /** Is this the program that starts with one of these files? */
  runs(starts) { return starts.some((s) => this.mods.get(s)?.loaded || [...this.mods.values()].some((m) => m.loaded && m.id.replace(/@.*/, '') === s.replace(/@.*/, ''))); }
  sym(name) {
    let s = this.symbols.get(name);
    if (!s) this.symbols.set(name, s = Symbol(name));
    return s;
  }
  /** End of a module's first run: publish its top-level names. */
  load(mod, consts, vars) {
    const m = this.mod(mod);
    for (const k in consts) if (!own(m.view, k)) def(m.view, k, { value: consts[k], writable: true, enumerable: true, configurable: true });
    for (const k in vars) def(m.view, k, { get: vars[k][0], set: vars[k][1], enumerable: true, configurable: true });
    m.loaded = true;
    for (const f of m.late.splice(0)) f();
  }

  /** Which code should run for this call? null means the caller's own body. */
  pick(e, s) {
    if (e === undefined) return null;
    if (this.back !== -1) { const b = this.back; this.back = -1; while (e !== null && e.seq > b) e = e.prev; return e === null ? null : e.fn; }
    if (this.ep !== null) {
      const seq = this.ep.seq, all = this.ep.all;
      while (e !== null && e.seq > seq && (!e.force || all)) e = e.prev;
      if (e === null) return null;
    }
    if (e.fn !== null) return e.fn;
    if (e.make === null) return null; // a gate with nothing behind it
    if (s === null) return e.made ??= e.make(null);
    let c = s.c;
    if (c === undefined) s.c = c = new Map();
    let f = c.get(e);
    if (f === undefined) c.set(e, f = e.make(s));
    return f;
  }

  // Async bookkeeping. $z in compiled code means "this call has suspended before".
  I() { const c = this.ep ?? this.now; c.n++; if (c !== this.now) this.old++; return c; }
  O(c, z) {
    c.n--;
    if (c !== this.now) { this.old--; if (c.n === 0) this.drained(); }
    if (z) this.ep = null;
    if (this.waiters.size) this.poke();
  }
  L(v, z) { if (z) this.ep = null; return v; }
  R(v, c) { this.ep = c === this.now ? null : c; return v; }
  /** A natural break in long-running work: move on to the newest code. */
  P(c, e) {
    if (c === this.now) return c;
    if (e !== undefined && e.linked) return c;
    c.n--; this.now.n++; this.old--;
    if (c.n === 0) this.drained();
    return this.now;
  }
  /** Async iteration that hands the epoch back while it waits. */
  A(src, suspend) {
    const rt = this;
    return { [Symbol.asyncIterator]() {
      const it = src[Symbol.asyncIterator]?.() ?? src[Symbol.iterator]();
      const go = (k) => (v) => { const p = it[k](v); if (suspend()) rt.ep = null; return p; };
      const o = { next: go('next') };
      if (it.return) o.return = go('return');
      return o;
    } };
  }

  /** The variables of a live call, as an object newer code can use. */
  view(s) {
    let v = s.v;
    if (v === undefined) {
      const p = s(-1), meta = s(-2);
      v = Object.create(p ? this.view(p) : null);
      meta.names.forEach((n, i) => def(v, n, { get: () => s(i), set: (x) => { s(i, 1, x); }, enumerable: true, configurable: true }));
      s.v = v; s.x = -1;
    } else if (s.x === this.extraSeq) return v;
    else { const p = s(-1); if (p) this.view(p); }
    s.x = this.extraSeq;
    const casts = this.recasts.get(s(-2).id); if (casts !== undefined) this.#recast(s, v, casts, false);
    for (const { name, init } of this.extras.get(s(-2).id) ?? []) {
      if (own(v, name)) continue;
      let set = false, val;
      def(v, name, { get: () => { if (!set) { val = init(s); set = true; } return val; }, set: (x) => { val = x; set = true; }, enumerable: true, configurable: true });
    }
    if (casts !== undefined) this.#recast(s, v, casts, true);
    return v;
  }
  /** Variables of a call that began before their meaning changed. Each is converted once. */
  #recast(s, v, casts, late) {
    const meta = s(-2), done = s.d ??= new Set();
    for (const r of casts) {
      if (done.has(r) || !r.old.has(meta)) continue;
      const i = meta.names.indexOf(r.name); if (i < 0 && !(late && r.extra)) continue;
      const x = i < 0 ? v[r.name] : s(i); done.add(r);
      if (r.graph) this.through([[x, r.node]], r.graph, r.f);
      else if (r.path || r.box) this.within(x, r.path, r.box, r.f);
      else if (r.fixed) { const y = r.f(x); def(v, r.name, { get: () => y, enumerable: true, configurable: true }); }
      else v[r.name] = r.f(x);
    }
  }

  // ---- data -------------------------------------------------------------------

  U(key) { let u = this.shapes.get(key); if (!u) this.shapes.set(key, u = { key, list: [], level: 0, mark: Symbol(`midair ${key}`) }); return u; }
  /** The variables of the call that made this object, found through one of the functions it still has. undefined: it was not made there. */
  from(o, list, self) {
    for (const [k, how, id] of list) {
      const f = Object.getOwnPropertyDescriptor(o, k)?.[how]; if (typeof f !== 'function' || !new RegExp(`\\.f${id}\\b`).test(Function.prototype.toString.call(f))) continue;
      const slot = 'f' + id, put = [], { ep, back } = this; let got, me; const e = { fn: null, make: (s) => { got = s; return function () { me = this; }; }, prev: null, seq: -1 };
      for (const m of this.mods.values()) for (const g of m.gens) if (slot in g) { put.push([g, g[slot]]); g[slot] = e; }
      this.ep = null; this.back = -1; try { f.call(o)?.next?.(); } catch { /* a generator has nothing to hand on */ } finally { for (const [g, x] of put) g[slot] = x; this.ep = ep; this.back = back; }
      if (got !== undefined) { got?.c?.delete(e); return self ? me : got; }
    }
    return undefined;
  }
  /** Give a constant that others may hold on to the content it has now. Returns what the name should stand for. */
  morph(o, n, undo, seen = new Map()) {
    if (typeof o === 'function' && typeof n === 'function') { const id = (f) => Function.prototype.toString.call(f).match(/\.f(\d+)\b/)?.[1]; return id(o) !== undefined && id(o) === id(n) ? o : n; }
    if (!isObj(o) || !isObj(n) || o === n || Object.isFrozen(o) || Object.getPrototypeOf(o) !== Object.getPrototypeOf(n)) return n;
    if (seen.has(n)) return seen.get(n); seen.set(n, o); const go = (x, y) => this.morph(x, y, undo, seen);
    if (Array.isArray(o)) {
      const was = [...o], left = new Set(was), text = (x) => { try { return JSON.stringify(x); } catch { return x; } }, name = (x) => (isObj(x) ? x.id ?? x.key ?? x.name ?? x.type ?? x.path : undefined), take = (t) => { for (const x of left) if (isObj(x) && t(x)) { left.delete(x); return x; } };
      const same = n.map((y) => (isObj(y) ? take((x) => text(x) === text(y)) : undefined)), like = n.map((y, i) => same[i] ?? (isObj(y) ? take((x) => name(y) !== undefined && name(x) === name(y)) ?? (was.length === n.length && left.has(was[i]) && name(y) === undefined ? was[i] : undefined) : undefined));
      const next = n.map((y, i) => (like[i] ? go(like[i], y) : y)); o.length = 0; o.push(...next); undo?.push(() => { o.length = 0; o.push(...was); }); return o;
    }
    if (o instanceof Map) { const was = [...o]; const next = [...n].map(([k, v]) => [k, o.has(k) ? go(o.get(k), v) : v]); o.clear(); for (const [k, v] of next) o.set(k, v); undo?.push(() => { o.clear(); for (const [k, v] of was) o.set(k, v); }); return o; }
    if (o instanceof Set) { const was = [...o]; o.clear(); for (const v of n) o.add(v); undo?.push(() => { o.clear(); for (const v of was) o.add(v); }); return o; }
    if (![Object.prototype, null].includes(Object.getPrototypeOf(o))) return n;
    const was = Object.getOwnPropertyDescriptors(o); undo?.push(() => { for (const k of Reflect.ownKeys(o)) delete o[k]; Object.defineProperties(o, was); });
    for (const k of Reflect.ownKeys(o)) if (!own(n, k)) delete o[k];
    for (const k of Reflect.ownKeys(n)) { const d = Object.getOwnPropertyDescriptor(n, k); if ('value' in d && was[k] && 'value' in was[k]) d.value = go(was[k].value, d.value); def(o, k, d); }
    return o;
  }
  /** And what `this` was in that call. */
  self(o, list) { return this.from(o, list, true); }
  /** Functions an object would have had if it had been made now. */
  grow(o, list) { for (const [k, how, f] of list) if (how === 'value') def(o, k, { value: f, writable: true, enumerable: true, configurable: true }); else def(o, k, { ...(Object.hasOwn(o, k) ? { get: Object.getOwnPropertyDescriptor(o, k).get, set: Object.getOwnPropertyDescriptor(o, k).set } : {}), [how]: f, enumerable: true, configurable: true }); }
  /** An object of a type that other code fills in: first whoever made it, then what every new one starts with. */
  fill(o, by, give) { for (const u of by) this.up(o, u); const n = {}; for (const k in give) if (!(k in o)) n[k] = give[k](); return n; }
  /** Bring one object up to date, in place. Cheap when it already is. */
  up(o, u) {
    if (isObj(o)) for (const m of u.list) if (m.keep === undefined && this.stale(o, m)) this.convert(o, m);
    return o;
  }
  /** Was this object made before a field got an unrelated new meaning? Then it stays with the old code. */
  kept(o, u) { if (isObj(o)) for (const m of u.list) if (m.keep !== undefined && (this.stale(o, m) || m.had?.has(o))) return m; return null; }
  /** Call `f` as it was before the switch that brought `m`. What it calls in turn is up to date. */
  before(m, f, self, args) { this.back = m.before; try { return f.apply(self, args); } finally { this.back = -1; } }
  /** Work values out from what the object holds, with the functions of the release that asked for it. */
  again(m, o, n, f) {
    const v = Object.create(Object.getPrototypeOf(o), Object.getOwnPropertyDescriptors(o)), ep = this.ep;
    for (const k of Reflect.ownKeys(n)) def(v, k, { value: n[k], writable: true, enumerable: true, configurable: true });
    this.ep = { seq: m.seq, n: 0, all: true }; try { f(v); } finally { this.ep = ep; } return n;
  }
  /** A converted object may carry stand-ins for its old fields; those do not make it old. */
  stale(o, m) { if (m.level !== undefined) return (o[m.mark] ?? 0) < m.level; return m.isOld(o) && (m.shared === undefined || !m.shared.has(o)); }
  convert(o, m) {
    if (m.active) return;            // the conversion itself reads old fields
    if (Object.isFrozen(o)) throw new TypeError(`midair: cannot convert a frozen ${m.key}`);
    m.active = true;
    let next;
    try { next = m.up(o); } finally { m.active = false; }
    const late = m.late?.(o);
    for (const k of m.removed) delete o[k];
    for (const k of Reflect.ownKeys(next)) def(o, k, { value: next[k], writable: true, enumerable: true, configurable: true });
    if (m.level !== undefined) { for (const k of this.U(m.key).list) if (k.keep !== undefined && this.stale(o, k)) (k.had ??= new WeakSet()).add(o); o[m.mark] = m.level; }
    if (late) { const ep = this.ep; this.ep = { seq: m.seq, n: 0, all: true }; try { late(); } finally { this.ep = ep; } } // a field that is an accessor now
    if (m.down && this.old > 0 && !m.proto) this.legacy(o, m);
    m.count++;
  }
  /** Let unfinished old work keep using the fields it knows. */
  legacy(o, m) {
    const rt = this;
    (m.shared ??= new WeakSet()).add(o);
    for (const k of m.removed) if (!(k in o)) def(o, k, {
      configurable: true, enumerable: false,
      get() { if (m.active) return undefined; rt.up(this, rt.U(m.key)); return m.down(this)[k]; },
      set(x) { const old = m.down(this); old[k] = x; const next = m.up(old); for (const f in next) this[f] = next[f]; },
    });
  }
  // An old price and a new price are both just numbers, so objects made by new code carry a
  // mark (a hidden property that JSON and loops do not see). No mark means: made before.
  K(o, u) { if (u.level > 0 && Object.isExtensible(o)) o[u.mark] = u.level; if (this.old > 0) for (const m of u.list) if (m.down && !m.proto) this.legacy(o, m); return o; }
  /** Convert everything reachable through a type description before it leaves the program. */
  deep(x, d) {
    if (!isObj(x)) return x;
    if (d.s) for (const u of d.s) this.up(x, u);
    if (d.a) for (const y of x) this.deep(y, d.a);
    if (d.m && x instanceof Map) for (const y of x.values()) this.deep(y, d.m);
    if (d.i) for (const k in x) this.deep(x[k], d.i);
    if (d.f) for (const k in d.f) this.deep(x[k], d.f[k]);
    return x;
  }
  /** Values that just arrived from outside are in the new form already. */
  fresh(x, d) {
    if (!isObj(x)) return x;
    if (typeof x.then === 'function') return x.then((y) => this.fresh(y, d));
    if (d.s) for (const u of d.s) this.K(x, u);
    if (d.a && typeof x[Symbol.iterator] === 'function') for (const y of x) this.fresh(y, d.a);
    if (d.m && x instanceof Map) for (const y of x.values()) this.fresh(y, d.m);
    if (d.i) for (const k in x) this.fresh(x[k], d.i);
    if (d.f) for (const k in d.f) this.fresh(x[k], d.f[k]);
    return x;
  }
  /** Loop over a list whose items are taken apart in the loop header. */
  *each(list, d) { for (const x of list) yield this.deep(x, d); }

  /** A change of scale: x * k + c. */
  scale(k, c, round) {
    const whole = Number.isInteger(k) && Number.isInteger(c), inv = +(1 / k).toPrecision(12), times = Number.isInteger(k) || !Number.isInteger(inv);
    return (x) => {
      if (typeof x === 'number' && c !== 0 && !round && x !== 0) { // 32 * 5/9 - 160/9 is 0, not -3.5e-15
        const a = x * k, y = a + c, p = 10 ** (14 - Math.ceil(Math.log10(Math.max(Math.abs(a), Math.abs(c))))), z = Math.round(y * p) / p; return Number.isFinite(z) ? z + 0 : y;
      }
      if (typeof x === 'number') { const y = times ? x * k + c : x / inv + c; if (Number.isSafeInteger(y) && y !== 0) return y; return round ? Math.round(+y.toPrecision(15)) : Number.isFinite(y) ? +y.toPrecision(15) : y; }
      if (typeof x === 'boolean') return !x;
      if (typeof x === 'bigint') return whole ? x * BigInt(k) + BigInt(c) : x / BigInt(inv) + BigInt(Math.round(c));
      return x;
    };
  }
  /** And back: (y - c) / k, as exact as the numbers allow. */
  unscale(k, c) {
    return (y) => {
      if (typeof y === 'boolean') return !y; if (typeof y === 'bigint') return (y - BigInt(c)) / BigInt(k); if (typeof y !== 'number') return y;
      const x = (y - c) / k; if (Number.isSafeInteger(x) || !Number.isFinite(x)) return x + 0; if (c === 0) return +x.toPrecision(15);
      const p = 10 ** (14 - Math.ceil(Math.log10(Math.max(Math.abs(y), Math.abs(c)) / Math.abs(k)))), z = Math.round(x * p) / p; return Number.isFinite(z) ? z + 0 : x;
    };
  }
  codes(list) { const m = new Map(list); return (x) => (m.has(x) ? m.get(x) : x); }
  only(f) { return (x) => (x === null || x === undefined ? x : f(x)); }
  /** The converted fields of one old object. */
  part(o, list) { const out = {}; for (const [k, box, f] of list) if (own(o, k)) { if (box) { this.within(o[k], null, true, f); out[k] = o[k]; } else out[k] = f(o[k]); } return out; }
  /** Convert a value kept inside an object or a list, in place. */
  within(x, path, box, f, undo) {
    const last = path?.length ? path.length - (box ? 0 : 1) : 0;
    for (let i = 0; i < last; i++) { if (!isObj(x)) return; x = x[path[i]]; }
    if (!isObj(x)) return;
    if (!box) { const k = path[last]; if (k in x) { const o = x[k]; x[k] = f(o); undo?.push(() => { x[k] = o; }); } return; }
    if (undo) { const o = x instanceof Map || x instanceof Set || Array.isArray(x) ? [...x] : { ...x }; undo.push(() => { if (Array.isArray(x)) o.forEach((v, i) => { x[i] = v; }); else if (x instanceof Map) for (const [k, v] of o) x.set(k, v); else if (x instanceof Set) { x.clear(); for (const v of o) x.add(v); } else Object.assign(x, o); }); }
    if (Array.isArray(x)) for (let i = 0; i < x.length; i++) { if (i in x) x[i] = f(x[i]); }
    else if (x instanceof Map) for (const [k, v] of [...x]) x.set(k, f(v));
    else if (x instanceof Set) { const l = [...x].map(f); x.clear(); for (const y of l) x.add(y); }
    else for (const k of Object.keys(x)) x[k] = f(x[k]);
  }
  /** The same for data without named types: walks everything that leads to a place (core/heap.js), and changes each value there once, however many ways lead to it. */
  through(roots, graph, f, undo) {
    const seen = new Map(), done = new Map(), todo = [...roots], once = (x, k) => { let s = done.get(x); if (!s) done.set(x, s = new Set()); return s.has(k) ? false : (s.add(k), true); };
    const every = (x, k) => (x instanceof Map ? (k === '[]' || k === '*' ? [...x.keys()] : x.has(k) ? [k] : []) : k === '[]' ? (Array.isArray(x) || ArrayBuffer.isView(x) ? [...x.keys()] : []) : k === '*' ? Object.keys(x) : k in x ? [k] : []), get = (x, k) => (x instanceof Map ? x.get(k) : x[k]), set = (x, k, v) => { if (x instanceof Map) x.set(k, v); else x[k] = v; };
    for (const [x, n] of todo) {
      if (!isObj(x)) continue; let s = seen.get(x); if (!s) seen.set(x, s = new Set()); if (s.has(n)) continue; s.add(n);
      for (const [name, to, hit] of graph[n] ?? []) {
        const k = name[0] === '#' ? this.sym(name.slice(1)) : name; // a private field
        if (x instanceof Set) { if (k !== '[]' && k !== '*') continue; if (!hit) { for (const v of x) todo.push([v, to]); continue; } if (!once(x, '[]')) continue; const o = [...x]; x.clear(); for (const v of o) x.add(isObj(v) ? v : f(v)); undo?.push(() => { x.clear(); for (const v of o) x.add(v); }); continue; }
        for (const i of every(x, k)) { const v = get(x, i); if (isObj(v)) { todo.push([v, to]); continue; } if (hit && v !== undefined && once(x, i)) { set(x, i, f(v)); undo?.push(() => set(x, i, v)); } }
      }
    }
  }
  hookClass(cls, m) {
    const rt = this, proto = cls.prototype;
    m.proto = proto;
    for (const k of m.added) if (!(k in proto)) def(proto, k, {
      configurable: true, enumerable: false,
      get() { if (this === proto || !rt.stale(this, m)) return undefined; rt.up(this, rt.U(m.key)); return own(this, k) ? this[k] : undefined; },
      set(v) { if (rt.stale(this, m) && !m.active) rt.up(this, rt.U(m.key)); def(this, k, { value: v, writable: true, enumerable: true, configurable: true }); },
    });
    if (typeof proto.toJSON !== 'function') def(proto, 'toJSON', { configurable: true, writable: true, enumerable: false, value() { return rt.up(this, rt.U(m.key)); } });
    if (m.down && this.old > 0) { m.compat = m.removed.filter((k) => !(k in proto)); this.legacy(proto, m); }
  }

  // ---- applying an update -----------------------------------------------------

  on(f) { this.listeners.add(f); return () => this.listeners.delete(f); }
  emit(type, data = {}) { for (const f of this.listeners) try { f({ type, ...data }); } catch (e) { console.error(e); } }

  /** Queue an update. Resolves when every step has switched. */
  apply(update, opts = {}) {
    const p = this.busy.then(() => this.#apply(update, opts));
    this.busy = p.catch(() => {});
    return p;
  }

  async #apply(update, { imp = update.imp, barrier, holdMs = 250, quietMs = 5000 } = {}) {
    const { from, to } = update.release;
    if (this.version !== null && from !== this.version) throw new Error(`midair: update is for ${from}, this program is ${this.version}`);
    if ((update.level ?? 1) > LEVEL) throw new Error(`midair: ${to} was made with a newer midair than the one inside this program. Restart it to update`);
    this.status.state = 'preparing';
    const undo = [];
    try {
      // Everything that can fail or take time happens before anything is switched.
      const ext = {};
      this.imp = imp;
      // Files the program has not needed yet would otherwise arrive later as old code.
      const here = update.parts && new Set(update.parts.filter((p) => this.runs(p.starts)).flatMap((p) => p.files)); // a page does not load what only its workers use
      if (update.links && this.ways) { // a page of a larger program: load what the new code needs, and nothing else
        const todo = update.modules.filter((id) => this.mods.get(id)?.loaded && !update.fresh.includes(id)), seen = new Set(todo), has = async (id) => { const m = this.mods.get(id); if (m && !m.loaded && m.open) await m.open(); };
        for (const id of todo) for (const x of update.links[id] ?? []) if (!seen.has(x)) { seen.add(x); if (update.fresh.includes(x)) todo.push(x); else await has(x); }
        for (const s of update.externals) if (!this.packages.has(s) && update.needs[s]?.some((id) => seen.has(id)) && this.ways.packages[s]) await has(this.ways.packages[s]);
        for (const s of Object.keys(update.needs)) update.needs[s] = update.needs[s].filter((id) => seen.has(id) || !this.mods.has(id));
      } else for (const id of update.modules) { const m = this.mods.get(id); if (here && !here.has(id)) continue; if (!m || m.loaded || !m.gens[0]?.open) continue;
        // An optional part that cannot start here (a package it needs is not installed) will not start later either. That is no reason to stay behind.
        try { await m.gens[0].open(); } catch (e) { if (e instanceof TypeError && /fetch|import|load/i.test(e.message)) throw e; } // the network, on the other hand, comes back
      }
      for (const s of update.externals) { const f = s.startsWith('here:') && s.slice(5); if (f && !this.here.has(f) && this.home) this.here.set(f, new URL(f, this.home(to)).href); 
        // A package that only such a part uses may be missing. Anything else must have what it needs before the switch.
        try { ext[s] = await imp(f ? this.here.get(f) : s); } catch (e) { const by = update.needs?.[s]; if (!by?.length || by.some((id) => { const m = this.mods.get(id); return !m || m.loaded || !m.gens[0]?.open; })) throw e; } }
      const steps = update.default(this, ext);
      for (const s of steps) { s.parts = s.make(); await new Promise(macrotask); }
      this.emit('ready', { from, to });
      if (barrier) await barrier();
      this.status.state = 'switching'; this.next = to;
      const report = [];
      let todo = steps.filter((s) => s.op !== 'run');
      const first = todo.filter((s) => s.op === 'add');
      if (first.length) { await new Promise(macrotask); for (const s of first) report.push(this.#flip(s, undo)); }
      todo = todo.filter((s) => s.op !== 'add');
      const free = todo.filter((s) => s.wait !== 'quiet');
      if (free.length) { await new Promise(macrotask); for (const s of free) report.push(this.#flip(s, undo)); }
      for (const s of todo.filter((s) => s.wait === 'quiet')) report.push(await this.#quiet(s, undo, holdMs, quietMs));
      for (const s of steps.filter((s) => s.op === 'run')) { await new Promise(macrotask); for (const f of s.parts.run) f(); }
      this.version = to; this.next = undefined; this.order.push(to);
      const done = { from, to, steps: report, renewed: update.renewed ?? [], ...(update.site ? { site: update.site } : {}), at: Date.now() };
      this.status = { state: 'idle', history: [...this.status.history, done] };
      this.last = update.reversible ? { from, to, undo } : null;
      this.emit('updated', done);
      return done;
    } catch (e) {
      for (const f of undo.reverse()) f();
      this.status.state = 'idle'; this.next = undefined;
      this.emit('failed', { from, to, error: e });
      throw e;
    }
  }

  /** Undo the last update, when it changed code only. */
  rollback() {
    const l = this.last;
    if (!l) throw new Error('midair: the last update cannot be undone (it changed data)');
    for (const f of l.undo.reverse()) f();
    this.last = null; this.version = l.from;
    this.emit('updated', { from: l.to, to: l.from, steps: [], rollback: true });
  }

  live(step) { let n = 0; for (const id of step.fns) for (const m of this.mods.values()) for (const g of m.gens) n += g['a' + id] ?? 0; return n; }

  /** Wait for a moment when none of the old code in this step is part-way through. */
  async #quiet(step, undo, holdMs, quietMs) {
    const t0 = performance.now();
    for (let round = 0; ; round++) {
      await new Promise(macrotask);
      if (this.live(step) === 0) return this.#flip(step, undo, performance.now() - t0);
      let hit;
      const idle = new Promise((r) => { hit = () => { if (this.live(step) === 0) r(true); }; });
      this.waiters.add(hit);
      // Patient at first. If the program is never quiet, briefly hold new calls to
      // exactly these functions so the ones in progress can finish.
      // Held calls can be what the ones in progress are waiting for. So hold everything
      // once, and if that does not help, let work that has begun make its calls,
      // for a little longer each time, but never more than a second.
      // If even that was too short, the program is known to be never quiet: the next pause is short at first,
      // and grows, so that work which really takes long does not hold others up all the time.
      const turn = round % 3, gate = turn > 0 ? this.#gate(step) : null, rest = round === 0 ? quietMs : Math.min(quietMs, holdMs * 2 ** (round / 3 + 1));
      if (turn === 2) { const c = this.now; this.epochs.push(c); this.old += c.n; this.now = { seq: c.seq, n: 0 }; if (c.n === 0) this.drained(); }
      let t; await Promise.race([idle, new Promise((r) => { t = setTimeout(r, turn === 2 ? Math.min(holdMs * 2 ** ((round - 2) / 3), holdMs * 4) : gate ? holdMs : rest); if (!gate) t.unref?.(); })]); // while calls are held, nothing else may keep the program alive
      clearTimeout(t); this.waiters.delete(hit);
      if (gate) {
        await new Promise((r) => queueMicrotask(r));
        const ok = this.live(step) === 0;
        const rep = ok ? this.#flip(step, undo, performance.now() - t0) : null;
        gate();
        if (rep) return rep;
        this.emit('waiting', { step: step.id, units: step.units, forMs: Math.round(performance.now() - t0) });
      }
    }
  }
  #gate(step) {
    let open; const p = new Promise((r) => { open = r; }); const put = [];
    for (const id of step.fns) for (const m of this.mods.values()) for (const g of m.gens) {
      if (!(('f' + id) in g) || !(('a' + id) in g)) continue;
      if (g['f' + id] === undefined) { const e = { fn: null, make: null, prev: null, seq: -1, gate: p }; g['f' + id] = e; put.push(() => { if (g['f' + id] === e) g['f' + id] = undefined; }); }
      else { const e = g['f' + id]; e.gate = p; put.push(() => { e.gate = undefined; }); }
    }
    return () => { for (const f of put) f(); open(); };
  }
  poke() { for (const f of [...this.waiters]) f(); }

  /** The switch itself: assignments only, inside one task, so nothing can see half of it. */
  #flip(step, undo, waited = 0) {
    const p = step.parts, t = performance.now();
    const before = this.now;
    this.epochs.push(before);
    this.old += before.n;
    this.now = { seq: before.seq + 1, n: 0 };
    const seq = this.now.seq;
    for (const f of p.first ?? []) f(undo);
    for (const [mod, name, value] of p.set ?? []) this.#whenLoaded(mod, () => {
      const v = this.mod(mod).view, prev = Object.getOwnPropertyDescriptor(v, name);
      def(v, name, { value, writable: true, enumerable: true, configurable: true });
      undo.push(() => { if (prev) def(v, name, prev); else delete v[name]; });
    });
    for (const r of p.recasts ?? []) {
      r.old = new WeakSet(); r.extra = !!this.extras.get(r.scope)?.some((x) => x.name === r.name);
      for (const m of this.mods.values()) for (const g of m.gens) if (g.rel !== step.rel) for (const k in g) if (k[0] === 's' && g[k]?.id === r.scope) r.old.add(g[k]);
      const l = this.recasts.get(r.scope) ?? []; l.push(r); this.recasts.set(r.scope, l); this.extraSeq++;
      undo.push(() => { l.splice(l.indexOf(r), 1); });
    }
    for (const x of p.scopes ?? []) { const l = this.extras.get(x.scope) ?? []; if (!l.some((y) => y.name === x.name)) { l.push(x); this.extras.set(x.scope, l); } }
    if (p.scopes?.length) this.extraSeq++;
    for (const m of p.shapes ?? []) {
      const u = this.U(m.key); u.list.push(m); m.count = 0;
      if (m.marks || m.keep) { m.level = ++u.level; m.mark = u.mark; }
      m.before = before.seq; m.seq = seq; const pins = (m.ids ?? []).map((id) => [id, this.pins.get(id)]);
      for (const [id, x] of pins) this.pins.set(id, Math.min(x ?? Infinity, m.keep ? before.seq : seq));
      undo.push(() => { u.list.splice(u.list.indexOf(m), 1); for (const [id, x] of pins) x === undefined ? this.pins.delete(id) : this.pins.set(id, x); });
      if (m.cls) this.#whenLoaded(m.mod, () => this.hookClass(m.cls(), m));
    }
    for (const [target, from, name] of p.defs ?? []) {
      const d = Object.getOwnPropertyDescriptor(from, name);
      const prev = Object.getOwnPropertyDescriptor(target(), name);
      def(target(), name, d);
      undo.push(() => { if (prev) def(target(), name, prev); else delete target()[name]; });
    }
    for (const f of p.fns ?? []) {
      const e = { fn: f.fn ?? null, make: f.make ?? null, seq, rel: step.rel, prev: this.entries.get(f.id) ?? null, force: step.wait === 'quiet', linked: step.linked, gate: undefined };
      const key = 'f' + f.id, prev = this.entries.get(f.id);
      this.entries.set(f.id, e);
      const put = (g, x) => { if (key in g && !(g.rel === step.rel && x === e)) g[key] = x; };
      const m = this.mod(f.mod);
      for (const g of m.gens) put(g, e);
      undo.push(() => { if (prev) this.entries.set(f.id, prev); else this.entries.delete(f.id); for (const g of m.gens) put(g, prev); });
    }
    for (const f of p.last ?? []) f(undo);
    const ms = performance.now() - t;
    if (before.n === 0) this.drained();
    return { id: step.id, wait: step.wait, units: step.units, waitedMs: +waited.toFixed(2), switchMs: +ms.toFixed(3) };
  }
  #whenLoaded(mod, f) { const m = this.mod(mod); if (m.loaded) f(); else m.late.push(f); }

  /** An old epoch has no work left: forget code only it could reach. */
  drained() {
    this.epochs = this.epochs.filter((e) => e.n > 0);
    const floor = this.epochs.length ? this.epochs[0].seq : this.now.seq;
    for (const [id, e] of this.entries) {
      let x = e; const need = Math.min(floor, this.pins.get(id) ?? Infinity);
      while (x && x.seq > need) x = x.prev;
      if (x) x.prev = null;
    }
    if (this.old === 0) {
      if (this.wire.top) this.wire.top.prev = null;
      for (const u of this.shapes.values()) for (const m of u.list) if (m.compat) { for (const k of m.compat) delete m.proto[k]; m.compat = null; }
      if (this.listeners.size) this.emit('drained');
    }
  }
}

const KEY = Symbol.for('midair.runtime.1');
/** One runtime per program, even if this file is bundled twice. */
export const $r = globalThis[KEY] ??= new Runtime();
export const live = {
  get version() { return $r.version; },
  get status() { return $r.status; },
  on: (f) => $r.on(f),
  apply: (u, o) => $r.apply(u, o),
  rollback: () => $r.rollback(),
};
export default live;
