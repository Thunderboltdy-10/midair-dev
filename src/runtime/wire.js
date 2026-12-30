// Messages between programs that are not updated at the same moment (PROTOCOL.md, 6.3).
//
// Programs that exchange data share a contract: a counter that goes up whenever something in
// that data changes its meaning or its form. Two rules keep every pair of versions correct:
//   - What is sent has the oldest form that can still be made, so old programs just work.
//     Only if there is no old form does it carry a label: {"midair":"shop:3","data":…}.
//   - What arrives without a label has the first form. Whoever reads it brings it up to date.
//
// A description says where the shared types sit inside a value:
//   {s:['Item']} an Item   {a:…} list   {i:…} record   {f:{name:…}} fields
//   {x:'kind',v:{a:…}} one of several, told apart by a field   {r:1} whatever `tell` said it is

const plain = JSON.parse, own = Object.hasOwn, isObj = (x) => x !== null && typeof x === 'object';
const put = (o, k, value) => Object.defineProperty(o, k, { value, writable: true, enumerable: true, configurable: true });

export class Wire {
  top = null;               // newest contract, linked to the ones older work may still use
  marks = false;            // this program was updated while running: arrivals must be told from older objects
  tags = new WeakMap();     // object that arrived -> the number its message was written in
  read = new WeakSet();     // rows that are up to date already
  told = new WeakMap();     // object on its way out through untyped code -> its description
  descs = new Map(); nums = new Map();
  constructor(rt) { this.rt = rt; }

  /** Install a contract. From the build once, and again from every update that changes it. */
  use(c, force = false, undo) {
    const prev = this.top;
    for (const e of c.steps) for (const k in e.s) e.s[k] = this.#step(e.s[k]);
    Object.assign(c, { prev, seq: this.rt.now.seq, force, last: c.steps.at(-1)?.n ?? 1, plans: new Map() });
    this.top = c; if (undo) { this.marks ||= c.steps.length > 0; undo.push(() => { this.top = prev; }); }
    if (!c.own) this.#listen();
  }
  /** JSON.parse for code that reads what it saved. A program with a history of its own leaves everybody else's parsing alone. */
  parse = (text, reviver) => { const v = plain(text, reviver); return isObj(v) ? this.arrived(v, String(text)) : v; };
  /** Unfinished old work keeps the contract it began with, like it keeps its code. */
  now(ep = this.rt.ep) { let c = this.top; if (ep !== null) while (c !== null && c.seq > ep.seq && !c.force) c = c.prev; return c; }
  desc(d) { let x = this.descs.get(d); if (x === undefined) this.descs.set(d, x = JSON.parse(d)); return x; }

  // ---- what one entry of the history does to one object ----------------------------------

  #step(e) {
    const rt = this.rt, up = [], down = [];
    for (const f in e.f ?? {}) {
      const x = e.f[f], g = x.map ? rt.codes(x.map) : x.up ?? rt.scale(x.k, x.c, x.round);
      const back = x.map ? rt.codes(x.map.map(([a, b]) => [b, a])) : x.down ?? (x.k === undefined ? null : rt.unscale(x.k, x.c));
      const set = f === '__proto__' ? (o, v) => put(o, f, v) : (o, v) => { o[f] = v; };
      const go = (h) => (o) => { if (!own(o, f) || o[f] === null || o[f] === undefined) return; if (x.box) { const v = Array.isArray(o[f]) ? [...o[f]] : { ...o[f] }; rt.within(v, null, true, h); set(o, v); } else set(o, h(o[f])); };
      up.push(go(g)); if (back) down.push(go(back));
    }
    const all = (list, more, drop) => (o) => { const n = more?.(o); for (const f of list) f(o); for (const k of drop ?? []) delete o[k]; for (const k in n ?? {}) put(o, k, n[k]); };
    return { up: e.unreadable ? null : all(up, e.up, e.gone), down: e.unwritable ? null : all(down, e.down, e.add) };
  }

  // ---- arriving -------------------------------------------------------------------------

  /** Everything JSON.parse returns comes through here: take off labels, remember their numbers. */
  arrived(v, text) {
    const c = this.now(); if (c === null || !isObj(v)) return v;
    if (c.steps.length === 0 && !this.marks && !text.includes('"midair"')) return v;
    const box = { v }, todo = [[box, 1]];
    while (todo.length) {
      const [o, n] = todo.pop();
      for (const k in o) {
        let x = o[k], m = n; if (!isObj(x)) continue;
        while (typeof x.midair === 'string' && own(x, 'data') && (c.names ?? [c.name]).includes(x.midair.slice(0, x.midair.lastIndexOf(':')))) {
          m = +x.midair.slice(x.midair.lastIndexOf(':') + 1); if (!(m >= 1)) break;
          if (m > c.n) throw this.#stop(`it was written as ${x.midair}, and this program knows ${c.name}:${c.n}`, 'new');
          put(o, k, x = x.data); if (!isObj(x)) break;
        }
        if (!isObj(x)) continue;
        if (m < c.last || this.marks) this.tags.set(x, m);
        todo.push([x, m]);
      }
    }
    return box.v;
  }
  /** A message that arrived is about to be used as a known type. */
  take(v, d, shallow, at = '', row = false, ep = this.rt.ep) {
    if (!isObj(v)) return v;
    if (typeof v.then === 'function') { const e = ep ?? this.rt.now; return v.then((x) => this.take(x, d, shallow, at, row, e)); }
    const c = this.now(ep); if (c === null || c.steps.length === 0 && !this.marks) return v;
    if (shallow && !this.tags.has(v)) return v;
    this.at = c.base?.[at]; this.row = row; try { this.#up(v, this.desc(d), c); } finally { this.row = false; } return v;
  }
  #up(v, d, c) {
    if (!isObj(v) || !d) return;
    let n = this.tags.get(v); this.tags.delete(v);
    if (this.row && n === undefined && !this.read.has(v)) n = 1; if (this.row) this.read.add(v); // a row from a database, not a message
    if (d.x) return this.#each(v, d.v[v[d.x]], c, n);
    this.#each(v, d, c, n);
  }
  #each(v, d, c, n) {
    if (!d) return;
    if (d.a && Array.isArray(v)) { for (const x of v) this.#up(x, d.a, c); return; }
    if (d.s) {
      if (n === undefined) return; // not from a message: one of this program's own objects
      for (const e of c.steps) for (const k of d.s) if (e.n > Math.max(n, this.at?.[k] ?? 1)) { const s = e.s[k]; if (!s) continue; if (!s.up) throw this.#stop(`it holds ${k} as it was before ${c.name}:${e.n}`, 'old'); s.up(v); }
      for (const k of d.s) { const t = c.shapes[k]; if (!t) continue; const u = this.rt.shapes.get(t.key); if (u) this.rt.K(v, u); for (const f in t.f) if (own(v, f)) this.#up(v[f], t.f[f], c); }
      return;
    }
    if (d.i) for (const k in v) this.#up(v[k], d.i, c);
    if (d.f) for (const k in d.f) if (own(v, k)) this.#up(v[k], d.f[k], c);
  }
  #stop(why, side) {
    const e = Object.assign(new Error(`midair: update required. A message cannot be read: ${why}`), { code: 'MIDAIR_UPDATE', side, status: 426, statusCode: 426 });
    this.rt.emit('update-required', { side, error: e }); return e;
  }

  // ---- leaving --------------------------------------------------------------------------

  /** A value on its way to other programs, in the oldest form that can still be made. */
  give(v, d, at = '', row = false, ep = this.rt.ep) {
    if (!isObj(v)) return v;
    if (typeof v.then === 'function') { const e = ep ?? this.rt.now; return v.then((x) => this.give(x, d, at, row, e)); }
    const c = this.now(ep); if (c === null || c.steps.length === 0) return v;
    let t = this.desc(d); if (d.includes('"r":')) t = this.#resolve(v, t); if (!t) return v;
    const by = c.plans.get(at) ?? c.plans.set(at, new WeakMap()).get(at); let p = by.get(t); if (p === undefined) by.set(t, p = this.#plan(c, t, c.base?.[at] ?? {}));
    if (row && p.low > 1) throw this.#stop('the place it is saved in cannot hold its new form', 'old');
    const x = p.any && (p.low < c.last || this.marks) ? this.#down(v, t, c, p) : v;
    return p.low > 1 ? { midair: `${c.name}:${p.low}`, data: x } : x;
  }
  /** One value at a time: 0 up, 1 up and rounded, 2 back down. */
  num(x, k, c, how) {
    const id = `${k} ${c} ${how}`; let f = this.nums.get(id); if (f === undefined) this.nums.set(id, f = how === 2 ? this.rt.unscale(k, c) : this.rt.scale(k, c, how === 1));
    return Array.isArray(x) ? x.map(f) : f(x);
  }
  code(x, map) { return Array.isArray(x) ? x.map((y) => this.code(y, map)) : map.find(([a]) => a === x)?.[1] ?? x; }
  /** Says what a value is, before it goes through code that does not know. Always, because the contract can change on the way. */
  tell(v, d) { if (isObj(v)) this.told.set(v, this.desc(d)); return v; }
  #resolve(v, d) {
    if (!d || !isObj(v)) return d; if (d.r) return this.told.get(v) ?? null;
    if (!d.f) return d; const f = {}; for (const k in d.f) { const x = this.#resolve(v[k], d.f[k]); if (x) f[k] = x; } return { ...d, f };
  }
  /** How far back can a value like this go? */
  #plan(c, d, base) {
    const on = new Set(), see = (x) => { if (!x) return; for (const k of x.s ?? []) if (!on.has(k)) { on.add(k); Object.values(c.shapes[k]?.f ?? {}).forEach(see); } see(x.a); see(x.i); Object.values(x.f ?? {}).forEach(see); Object.values(x.v ?? {}).forEach(see); };
    see(d); let low = 1, any = false;
    for (const e of c.steps) for (const k of on) if (e.s[k] && e.n > (base[k] ?? 1)) { any = true; if (!e.s[k].down) low = e.n; }
    return { low, any, base };
  }
  /** Never touches the program's own objects: whatever changes is copied. */
  #down(v, d, c, p) {
    if (!isObj(v) || !d) return v;
    if (d.x) return this.#down(v, d.v[v[d.x]], c, p);
    if (d.a && Array.isArray(v)) return v.map((x) => this.#down(x, d.a, c, p));
    // Code that is still on its way out may hold an object from before the last switch.
    if (d.s) for (const k of d.s) { const u = this.rt.shapes.get(c.shapes[k]?.key); if (u) this.rt.up(v, u); }
    if (typeof v.toJSON === 'function') { v = v.toJSON(); if (!isObj(v)) return v; }
    if (d.s) {
      const o = { ...v };
      for (const k of d.s) { const t = c.shapes[k]?.f; for (const f in t) if (own(o, f)) o[f] = this.#down(o[f], t[f], c, p); }
      for (let i = c.steps.length - 1; i >= 0 && c.steps[i].n > p.low; i--) for (const k of d.s) if (c.steps[i].n > (p.base[k] ?? 1)) c.steps[i].s[k]?.down(o);
      return o;
    }
    if (!d.i && !d.f) return v;
    const o = { ...v };
    if (d.i) for (const k in o) o[k] = this.#down(o[k], d.i, c, p);
    if (d.f) for (const k in d.f) if (own(o, k)) o[k] = this.#down(o[k], d.f[k], c, p);
    return o;
  }

  /** Libraries parse messages too, so this has to sit where everyone passes. Only programs with a contract get it. */
  #listen() {
    if (JSON.parse.midair) return; const wire = this, parse = JSON.parse;
    const mine = function (text, reviver) { const v = parse(text, reviver); return isObj(v) ? wire.arrived(v, typeof text === 'string' ? text : String(text)) : v; };
    mine.midair = true; Object.defineProperty(mine, 'name', { value: 'parse' }); JSON.parse = mine;
    for (const K of [globalThis.Response, globalThis.Request]) if (typeof K?.prototype?.json === 'function') Object.defineProperty(K.prototype, 'json', { configurable: true, enumerable: true, writable: true, value: async function json() { return JSON.parse(await this.text()); } });
  }
}
