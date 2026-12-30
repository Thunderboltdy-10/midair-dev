// Follows every value of a program, whatever language it was written in, and says where stored
// values come from and what is done with them: the facts core/meaning.js compares between versions.
//
// It runs the program's terms (read.js) with symbols instead of values. A function is run at every
// place that calls it, both sides of a choice are run, and a value that is stored becomes a "cell"
// that remembers what was written to it and how it was used. What midair cannot follow is marked
// as such, never guessed.
import { createHash } from 'node:crypto';
import { fill } from './learn.js';
import { made } from './core.js';
import { Types } from './types.js';

const DEEP = 3, SMALL = 60, BIG = 70, WORK = 3e5;
const hash = (s) => createHash('sha256').update(s).digest('hex').slice(0, 12);
const THING = { in: 'thing' }, Z = Symbol('size'), large = (e) => e[Z] ?? 1;
/** A calculation. One that grows too long is cut down to the stored values in it. */
const op = (o, l, t) => { const a = l.includes(undefined) || l.includes(null) ? l.map((x) => x ?? THING) : l; let n = 1; for (const x of a) n += large(x); if (n > BIG) { const s = new Set(), go = (x) => { if (s.size > 5) return; if (x.loc) s.add(x.loc.root); x.a?.forEach(go); }; a.forEach(go); return { op: 'long:' + o, a: [...s].map((loc) => ({ loc })), ...(t ? { t } : {}), [Z]: s.size + 1 }; } return t ? { op: o, a, t, [Z]: n } : { op: o, a, [Z]: n }; }, HOLE = { hole: 1 }, S = (x) => typeof x === 'string';
const lit = (x) => (typeof x === 'number' ? { e: { n: x }, t: 'n' } : S(x) ? { e: { s: x }, t: 's' } : typeof x === 'boolean' ? { e: { n: +x }, t: 'b' } : x === null ? { e: { in: 'nothing' }, none: true } : { e: { in: 'constant ' + JSON.stringify(x) } });
const joined = (...l) => { if (l.length === 2) { const [a, b] = l; if (!a || !b || a === b) return a ?? b; const [x, y] = a.size >= b.size ? [a, b] : [b, a]; let all = true; for (const t of y) if (!x.has(t)) { all = false; break; } if (all) return x; } const s = new Set(); for (const o of l) if (o) for (const x of o) s.add(x); return s.size ? s : undefined; };
const SAME = { mod: '%', neg: '-', cmp: 'cmp', and: '&&', or: '||' }, NUM = new Set(['-', '*', '/', '%', 'mod', '**', 'neg', 'round', 'floor', 'ceil', 'trunc', 'abs', 'sign', 'sqrt', 'num', 'int', 'intdiv', 'floordiv', '&', '|', '^', '<<', '>>', '~', 'min', 'max']), TEST = new Set(['==', '!=', '<', '>', '<=', '>=', '!', 'has', 'hasval', 'haskey', 'starts', 'ends', 'isnum', 'islist']);

/** A place that holds values. Two places that are read by the same piece of code hold the same kind of thing, and become one. */
class Cell {
  constructor(kind) { this.kind = kind; this.is = null; this.o = new Set(); this.via = new Set(); this.writes = []; this.reads = []; this.t = undefined; }
  get root() { let c = this; while (c.is) c = c.is; return c; }
}
class Thing { constructor(kind, site) { this.kind = kind; this.site = site; this.f = new Map(); } }
class Scope { constructor(up, fn) { this.up = up; this.fn = fn; this.vars = new Map(); } find(n) { for (let s = this; s; s = s.up) { const b = s.vars.get(n); if (b) return b; } return null; } home() { let s = this; while (s.up && !s.fn) s = s.up; return s; } }

export class Follow {
  /**
   * `files`: [{ id, term, know }], where know is what was learned about the language; `find(from, id)` says which file an import means.
   * `types`: what a type checker knows, for languages that have one (types.js says how it is written down). Without it, everything still works.
   */
  constructor(files, { find = () => null, types = null } = {}) { this.files = files; this.find = find; this.types = types && new Types(types); this.named = new Map(); this.shaped = new Map(); this.doors = new Map(); this.things = new Map(); this.cells = new Map(); this.mods = new Map(files.map((f) => [f.id, { ...f, out: new Map() }])); this.lost = new Set(); this.filled = new Map(); this.copies = new Map(); this.inT = new Map(); this.used = new Set(); }

  // ---- places ------------------------------------------------------------------------
  thing(kind, site, key = '') { let m = this.things.get(site); if (!m) this.things.set(site, m = new Map()); const k = kind + key; let t = m.get(k); if (!t) { m.set(k, t = new Thing(kind, site)); t.path = this.path; this.grew = true; } return t; }
  /** A place in a thing. A list written with a few values has a place for each of them, until somebody goes through it without saying which. */
  field(t, k) { if (t.shape) { const d = this.types.shapes[t.shape]?.[k]; if (d && d[0] !== t.shape) return this.field(this.shape(d[0]), k); } if (t.slots !== undefined) { if (!t.flat && k === '[]') { t.flat = true; this.grew = true; const c = this.field(t, '[]'); for (const [n, x] of [...t.f]) if (n !== '[]') { this.one(x, c); t.f.delete(n); } } if (t.flat && /^\d+$/.test(k)) k = '[]'; } let c = t.f.get(k); if (!c) { t.f.set(k, c = new Cell('field')); c.of = t; c.name = k; if (t.kind === 'out' && !t.given) c.outside = true; const T = t.shape ? this.types.shapes[t.shape]?.[k]?.[1] : t.T && (t.T.f?.[k] ?? t.T.tuple?.[k] ?? (k === '[]' ? t.T.of ?? t.T.p : k === '*' || t.kind === 'map' ? t.T.map : null)); if (T) this.declare(c, T); this.grew = true; } return c.root; }

  typedPath(t) { return !!t.shape || !!t.T; }
  names(t) { return [...new Set([...t.f.keys(), ...Object.keys(this.types?.shapes[t.shape] ?? {})])]; }
  typeAt(e) { return e.from === undefined ? null : this.file.types?.at.get(e.from + ':' + e.to); }

  // ---- what the types say ------------------------------------------------------------
  /** Everything of one declared type is one thing: that is how it is looked after while the program runs. */
  shape(id) { let t = this.shaped.get(id); if (!t) { t = this.thing('inst', id); t.shape = id; t.given = true; this.shaped.set(id, t); } return t; }
  /** A place whose type is known, before anything was put into it. */
  declare(c, T) { if (c.T) return; c.T = T; if (T.k && !c.t) c.t = T.k; if (T.enum) c.enum = T.enum; for (const x of this.typed(T, c, '').o ?? []) c.o.add(x); }
  /** Something of this type, wherever it comes from. */
  typed(T, site, n) {
    if (T.k) return { e: { in: n, ...(T.k === 'n' ? {} : { t: T.k }) }, t: T.k }; if (T.s) return { e: { in: n }, o: new Set(T.s.map((s) => this.shape(s))) };
    if (!(T.of || T.map || T.f || T.p || T.tuple)) return { e: { in: n } }; const t = this.thing(T.of || T.p || T.tuple ? 'list' : 'map', site, 'typed'); t.T ??= T; t.given = true; if (T.tuple) t.slots = T.tuple.length; return { e: { in: n }, o: new Set([t]) };
  }
  /** What was worked out about a value, and what its type says, put together. */
  fit(v, e) {
    const F = this.file.types, k = e.from + ':' + e.to, T = F.at.get(k); if (F.doors) { const d = F.doors.get(k); if (d) return this.door(d, v); } if (!T) return v;
    if (T.is !== undefined) return { ...lit(T.is), T }; if (T.any) { if (v.e && !v.e.a) v = { ...v, e: { ...v.e, [ANY]: 1 } }; else if (v.e) v.e[ANY] = 1; return v; }
    if (T.k) return v.t || v.none ? v : { ...v, t: T.k, e: v.e && !v.e.loc && T.k !== 'n' ? { ...v.e, t: T.k } : v.e };
    const from = F.from?.get(k); if (from) this.arrives(T, from); if (v.none) return v;
    if (T.s) { const o = new Set(); let odd = !v.o; for (const t of v.o ?? []) if (t.fn || t.kind === 'class' || t.shape && (T.s.includes(t.shape) || T.s.some((s) => this.akin(s, t.shape)))) o.add(t); else { odd = true; if (t.f) this.carry(t, T.s, k); } if (odd) for (const s of T.s) o.add(this.shape(s)); return { ...v, o }; }
    if (v.o) { let real = false; for (const t of v.o) if (t.kind !== 'out') { real = true; if ((t.kind === 'list' || t.kind === 'map') && !t.T && !t.shape && !!(T.of || T.p || T.tuple) === (t.kind === 'list')) { t.T = T; for (const [n, c] of t.f) { const D = T.f?.[n] ?? T.tuple?.[n] ?? (t.kind === 'list' ? T.of ?? T.p : T.map); if (D) this.declare(c.root, D); } } } if (real) return v; }
    const w = this.typed(T, e, v.e?.in ?? 'thing'); return w.o ? { ...v, o: w.o } : v;
  }
  /** Is one of these a more special kind of the other? */
  akin(a, b) { const has = (x, y) => Object.values(this.types.shapes[x] ?? {}).some((d) => d[0] === y); return has(a, b) || has(b, a); }
  /** A thing of one type is used as another: the same values, known by other names. */
  carry(t, shapes, site) {
    const id = this.path + ' ' + site; let had = this.carried.get(t); if (!had) this.carried.set(t, had = new Set()); if (had.has(id)) return; had.add(id);
    for (const s of shapes) for (const n in this.types.shapes[s]) { const has = t.shape ? this.types.shapes[t.shape]?.[n] : t.f.has(n); if (!has) continue; const a = this.field(t, n), b = this.field(this.shape(s), n); if (a !== b) this.put(b, this.get(a)); }
  }
  /** Values of this type come from somewhere midair cannot see. */
  arrives(T, name, deep = 0) {
    if (deep > 3 || !T) return; for (const s of T.s ?? []) for (const n in this.types.shapes[s]) { const c = this.field(this.shape(s), n), D = this.types.shapes[s][n][1]; if (D?.k) { c.outside ??= name; c.writes.push({ e: { in: 'outside', t: D.k }, at: 'outside', g: [] }); } }
    for (const D of [T.of, T.map, T.p, ...Object.values(T.f ?? {}), ...(T.tuple ?? [])]) this.arrives(D, name, deep + 1);
  }
  /** A place where another program, or something saved, hands a value over or is handed one. */
  door(d, v) {
    let c = this.doors.get(d.id); if (!c) { this.doors.set(d.id, c = new Cell('door')); c.name = d.id; c.t = d.type; c.door = d.way; c.V = { id: d.id, at: null, transient: 1 }; if (d.way === 'in') c.outside = d.m; }
    if (d.way === 'in') return this.get(c); this.put(c, d.list ? this.items(v) : v); return { e: { in: 'sent', ...(d.type === 'n' ? {} : { t: d.type }) }, t: d.type, sent: true };
  }
  /** What is read from one of several places. Without types they are one place from then on. */
  some(cells) { let c = null; const own = []; for (const x of cells) if (x.T || x.of?.shape) own.push(this.get(x)); else c = c ? this.one(c, x) : x; if (c) own.push(this.get(c)); return own.length ? own.reduce((a, b) => this.cond(null, a, b)) : null; }
  one(a, b) { a = a.root; b = b.root; if (a === b) return a; b.is = a; for (const x of b.o) a.o.add(x); for (const x of b.via) a.via.add(x); a.t ??= b.t; a.outside ||= b.outside; a.writes.push(...b.writes); a.reads.push(...b.reads); this.grew = true; return a; }
  put(c, v, how) { c = c.root; for (const t of this.stack) c.via.add(t.fn.path); if (v.o) for (const x of v.o) if (!c.o.has(x)) { c.o.add(x); this.grew = true; } if (v.t && !c.t) { c.t = v.t; this.grew = true; } if (v.e && !v.none && !(v.e.loc === c)) c.writes.push({ e: v.e, at: this.path, g: this.guards.slice(), ...(this.open ? { open: 1 } : {}), ...(v.src ? { src: v.src } : {}), ...how }); if (v.e && has(v.e, ANY)) c.outside ??= 'data without a type'; }
  get(c) { c = c.root; for (const t of this.stack) c.via.add(t.fn.path); return { e: { loc: c }, t: c.t, o: c.o.size ? c.o : undefined }; }
  isNum(v) { if (!v.t && !v.e?.t && v.e?.op?.startsWith('call:')) { v.e.t = v.t = 'n'; return; } if (!v.t && v.e?.loc) { const c = v.e.loc.root; if (!c.t) { c.t = 'n'; this.grew = true; } } else if (!v.t && v.e?.in && this.inT.get(v.e.in) !== 'n') { this.inT.set(v.e.in, 'n'); this.grew = true; } }
  /** The end of a calculation: every stored value in it was read this way. */
  sink(o, ...vs) {
    const a = vs.filter((v) => v?.e && !v.none).map((v) => v.e); if (!a.length) return; const e = op(o, a);
    const locs = new Set(); const go = (x) => { if (x.loc) locs.add(x.loc.root); x.a?.forEach(go); }; go(e); for (const c of locs) { const cut = (x) => (x.loc ? (x.loc.root === c ? HOLE : x) : x.a ? { ...x, a: x.a.map(cut) } : x); const r = { e: cut(e), at: this.path }; if (o !== 'if' && a.length === 1 && a[0].loc) r.soft = 1; c.reads.push(r); }
  }
  /** Something midair cannot follow gets hold of a value: all of it has been read, and functions in it may be called. */
  away(v, o) { if (!v?.o) return; for (const t of v.o) { let m = this.gone.get(t); if (!m) this.gone.set(t, m = new Map()); m.set(o + this.path, [o, this.path]); this.free(t); } }
  free(t) { if (this.loose.has(t)) return; this.loose.add(t); if (t.fn) { this.roots.add(t); return; } for (const c of t.f.values()) for (const x of c.root.o) this.free(x); }
  /** Whole things that leave the program take what is in them along. */
  left() { for (const [t0, m] of this.gone) { const seen = new Set(), all = [...m.values()].slice(0, 12), go = (t, d) => { if (seen.has(t) || d > 3 || seen.size > 60 || t.fn) return; seen.add(t); for (const c of t.f.values()) { const r = c.root; if (r.t && r.t !== 'b' || !r.t && !r.o.size) for (const [o, at] of all) r.reads.push({ e: op(o, [HOLE]), at, soft: 1 }); for (const x of r.o) go(x, d + 1); } }; go(t0, 0); } }

  /** A number is handed to something midair cannot follow. That is written down, so that a change of it is asked about and never passed over. */
  dim(what, site, vs) { if (site?.from === undefined) site = this.spot; const seen = new Set(), all = vs.filter((v) => v?.e && v.t !== 's').map((v) => v.e), go = (v) => { for (const t of v?.o ?? []) if (/^(map|list|inst)$/.test(t.kind) && !seen.has(t) && seen.size < 20) { seen.add(t); for (const c of t.f.values()) { all.push({ loc: c.root }); go(c.root); } } }; vs.forEach(go); for (const e of all) this.dims.push({ fn: this.path, what, e, say: site?.from === undefined ? '' : (this.file.text ?? '').slice(site.from, site.to).replace(/\s+/g, ' ').slice(0, 90) }); }

  /** Something from outside gets one of the program's own things together with a number: it may well put the one into the other. */
  deep(n, args, site) { const own = args.some((a) => [...a.o ?? []].some((t) => /^(map|list|inst)$/.test(t.kind) && t.site !== null)); if (own) this.dim('call:' + n, site, args); }

  // ---- values ------------------------------------------------------------------------
  text(...vs) { const a = vs.flatMap((v) => (v.e?.op === 'text' ? v.e.a : [v.e ?? { in: 'thing' }])); return { e: op('text', a), t: 's' }; }
  cond(c, x, y) { const e = x.e && y.e && !x.none && !y.none ? (JSON.stringify(plain(x.e)) === JSON.stringify(plain(y.e)) ? x.e : op('cond', [c?.e ?? { in: 'choice', t: 'b' }, x.e, y.e])) : x.none ? y.e : x.e; return { e, t: x.t ?? y.t, o: joined(x.o, y.o) }; }
  ofKind(v, k) { return v.o ? [...v.o].filter((t) => t.kind === k) : []; }
  /** What going through a value gives, one after the other. */
  each(v) { const over = this.file.know.rules?.over, m = this.ofKind(v, 'map'); if (!m.length || !over || over === 'values') return this.items(v); if (over === 'keys') return { e: { in: 'key', t: 's' }, t: 's' }; let c = null; for (const t of m) for (const k of t.f.size ? t.f.keys() : ['*']) { const x = this.field(t, k); c = c ? this.cond(null, c, this.get(x)) : this.get(x); } const p = this.thing('list', m[0].f, 'pair'); this.row(p, [{ e: { in: 'key', t: 's' }, t: 's' }, c]); return { o: new Set([p]) }; }
  /** Gives each value its own place in a list. */
  row(t, vs) { t.slots = vs.length; vs.forEach((x, i) => this.put(this.field(t, String(i)), x)); }
  /** What is in a list, whichever item it is. */
  items(v) { const l = new Set(); for (const t of v.o ?? []) if (t.kind === 'list' || t.kind === 'out') l.add(this.field(t, '[]')); else if (t.kind === 'map') l.add(this.field(t, '*')); return this.some(l) ?? { e: { in: `item of ${this.path}` } }; }
  list(site, v, key) { const t = this.thing('list', site, key); if (v) this.put(this.field(t, '[]'), v); return { o: new Set([t]) }; }
  /** A list with the same items as another. */
  alike(site, v) { const l = [...(v.o ?? [])].filter((t) => t.kind === 'list'); if (!l.length || l.some((t) => t.T)) return this.list(site, this.items(v)); const t = this.thing('list', site), c = this.field(t, '[]'); for (const x of l) this.one(this.field(x, '[]'), c); return { o: new Set([t]) }; }
  read(v, k, site) {
    if (S(k) || typeof k === 'number') {
      const cells = new Set(), own = []; for (const t of v.o ?? []) { if (t.kind === 'list' && typeof k === 'number') { const at = t.slots !== undefined && !t.flat ? (k < 0 ? k + t.slots : k) : -1; if (at >= t.slots) { own.push(lit(null)); continue; } cells.add(this.field(t, at < 0 ? '[]' : String(at))); continue; } if (t.kind === 'list') continue; if (t.kind === 'mod') { const x = t.get(k); if (x) own.push(x); continue; } const m = t.kind === 'inst' && !t.f.has(k) ? method(t.cls, k) : null; if (m) { own.push(m.fn.getter ? this.enter(m, [], v, site) : { o: new Set([m]) }); continue; } const x = this.field(t, String(k)), get = t.kind === 'map' ? [...x.o].find((y) => y.fn?.getter) : null; if (get) { own.push(this.enter(get, [], v, site)); continue; } cells.add(x); }
      const c = this.some(cells); if (c) own.push(c); return own.length ? own.reduce((a, b) => this.cond(null, a, b)) : { e: v.e ? op('get:' + k, [v.e]) : { in: `${k} of something` } };
    }
    return this.items(v);
  }
  write(p, v, s, self, own) {
    if (S(p)) p = ['var', p]; switch (p[0]) {
      case 'var': case 'own': { const n = p[1], V = p.from === undefined ? null : this.file.types?.vars.get(p.from), b0 = own === true ? null : own === 'home' ? s.home().vars.get(n) : s.find(n), at = own === true ? s : s.home(), b = b0 ?? (at.vars.get(n) && own !== true ? at.vars.get(n) : this.bind(at, n, V)); const fixed = !this.moves.has(n) && (at.up ? !V?.at : this.file.types && !V || v.e && !v.e.loc && ('n' in v.e || 's' in v.e)); if (!b0 && fixed) { b.v = v; if (!at.up && v.t) this.put(b.cell, v, { idle: 1 }); } else { if (b.v) { this.put(b.cell, b.v); b.v = null; } this.put(b.cell, v); } if (!at.up) this.put(b.cell, { o: v.o }); return; }
      case 'get': case 'at': case 'at1': { const o = this.ev(p[1], s, self), k = p[0] === 'get' ? p[2] : key(this.ev(p[2], s, self)); if (!o.o) { this.dim('kept', p, [v]); return this.sink('kept', v); } for (const t of o.o) { const set = t.kind === 'inst' && k !== null ? method(t.cls, '=' + k) : t.kind === 'map' && k !== null && t.f.has('=' + k) ? [...this.field(t, '=' + k).o][0] : null; if (set?.fn) { this.enter(set, [v], { o: new Set([t]) }, p); continue; } if (t.kind !== 'mod') this.put(this.field(t, t.kind === 'list' ? (typeof k === 'number' && t.slots > k && k >= 0 ? String(k) : '[]') : k ?? '*'), v); } return; }
      case 'list': p[1].forEach((q, i) => { if (q[0] === 'nop') return; if (q[0] === 'spread' || q[0] === 'rest') return this.write(q[1], this.alike(q, v), s, self, own); this.write(q[0] === 'item' ? q[1] : q[0] === 'param' ? q[1] : q, this.read(v, i, q), s, self, own); }); return;
      case 'map': for (const q of p[1]) { if (q[0] === 'same' || q[0] === 'var') this.write(Object.assign(['var', q[1]], { from: q.from }), this.read(v, q[1], q), s, self, own); else if (q[0] === 'entry') this.write(q[2], this.read(v, S(q[1]) ? q[1] : key(this.ev(q[1], s, self)) ?? '*', q), s, self, own); else if (q[0] === 'param') this.write(q[1], this.cond(null, this.read(v, word(q[1]), q), this.ev(q[2], s, self)), s, self, own); else if (q[0] === 'spread' || q[0] === 'rest') this.write(q[1], v, s, self, own); } return;
      case 'item': return this.write(p[1], v, s, self, own); case 'param': return this.write(p[1], p[2] ? this.cond(null, v, this.ev(p[2], s, self)) : v, s, self, own); case 'self': return;
    } this.ev(p, s, self); this.sink('kept', v);
  }
  /** Notes where a value was written down, for whoever wants to work it out again. */
  from(v, e) { return this.file.types ? { ...v, src: e.from === undefined ? null : [this.file.id, e.from, e.to] } : v; }
  bind(s, n, V) { const b = { v: null, cell: null }; let m = this.cells.get(s.key); if (!m) this.cells.set(s.key, m = new Map()); b.cell = m.get(n); if (!b.cell) { m.set(n, b.cell = new Cell(s.up ? 'local' : 'state')); b.cell.name = V?.id ?? `${s.up ? this.path + '~' : this.file.id + '#'}${n}`; b.cell.typed = !!this.file.types; if (V) { b.cell.V = V; if (V.T) this.declare(b.cell, V.T); } this.grew = true; } s.vars.set(n, b); return b; }
  fnOf(name, params, body, s, self, flags = {}) { const t = this.thing('fn', body, name ?? ''); t.fn = { name, params, body, s, self, flags, path: this.file.types?.fns.get(body?.from + ':' + body?.to) ?? `${this.path}${this.path === this.file.id ? '#' : flags.method || this.path === this.inside ? '.' : '/'}${name ?? this.near ?? 'fn'}`, file: this.file }; this.fns.add(t); this.named.set(t.fn.path, t); return { o: new Set([t]) }; }

  ev(e, s, self) { const v = this.ev1(e, s, self); return e.from !== undefined && this.file.types ? this.fit(v, e) : v; }
  ev1(e, s, self) {
    if (++this.work > this.limit) throw FULL; if (!Array.isArray(e)) return { e: THING }; const v = (i) => this.ev(e[i], s, self);
    switch (e[0]) {
      case 'val': return e[1]; case 'lit': if (e.from !== undefined) this.file.saw?.set(e.from, e.to); return lit(e[1]); case 'self': return self ?? { e: { in: 'self' } };
      case 'var': { const b = s.find(e[1]); if (b) return b.v ?? this.get(b.cell); return this.file.dark?.has(e[1]) ? { e: { in: e[1] } } : { e: { in: e[1] }, free: e[1] }; }
      case 'op': return this.calc(e[1], e.slice(2).map((x) => this.ev(x, s, self)), e, s);
      case 'and': { const x = v(1); this.guards.push(x.e); const y = v(2); this.guards.pop(); return x.t === 'b' && y.t === 'b' ? { e: op('&&', [x.e, y.e]), t: 'b' } : this.cond(x, y, x); }
      case 'or': { const x = v(1), y = v(2); return x.t === 'b' && y.t === 'b' ? { e: op('||', [x.e, y.e]), t: 'b' } : this.cond(x, x, y); } case 'else': return this.cond(null, v(1), v(2));
      case 'if': { const c = v(1); this.sink('if', c); this.guards.push(c.e); const x = v(2), y = v(3); this.guards.pop(); return this.cond(c, x, y); }
      case 'get': case 'opt': { const o = v(1), k = S(e[2]) ? e[2] : key(this.ev(e[2], s, self)); if (o.free && !o.o) return { e: { in: `${o.free}.${k}` }, free: `${o.free}.${k}` }; return this.read(o, k ?? null, e); }
      case 'at': case 'at1': { const o = v(1); if (e[2][0] === 'op' && e[2][1] === 'span') return o.t === 's' ? { e: op('call:part', [o.e]), t: 's' } : this.alike(e, o); const k = this.ev(e[2], s, self); if (k.e && !('n' in k.e) && !('s' in k.e)) this.sink('key', k); return this.read(o, key(k), e); }
      case 'call': case 'new': return this.call(e, s, self);
      case 'list': { const T = this.typeAt(e), spread = !!T?.of || e[1].some((x) => x[0] === 'spread'), vs = e[1].filter((x) => x[0] !== 'nop').map((x) => (x[0] === 'spread' ? this.items(this.ev(x[1], s, self)) : this.ev(x[0] === 'item' ? x[1] : x, s, self))), r = this.list(e); const [t] = r.o; if (T && !t.T && (T.of || T.tuple)) t.T = T; if (spread || !vs.length || vs.length > 12 || t.slots !== undefined && t.slots !== vs.length) for (const x of vs) this.put(this.field(t, '[]'), x); else this.row(t, vs); return r; }
      case 'text': return this.text(...e[1].filter((x) => x[0] !== 'nop').map((x) => this.ev(x[0] === 'item' ? x[1] : x, s, self)));
      case 'map': { const T = this.typeAt(e), t = T?.s?.length === 1 ? this.shape(T.s[0]) : this.thing('map', e); for (const x of e[1]) { const near = this.near; if (x[0] === 'entry') { const k = S(x[1]) ? x[1] : key(this.ev(x[1], s, self)); this.near = k ?? near; this.put(this.field(t, k ?? '*'), this.from(this.ev(x[2], s, self), x[2])); } else if (x[0] === 'same') { const y = Object.assign(['var', x[1]], { from: x.from, to: x.to }); this.put(this.field(t, x[1]), this.from(this.ev(y, s, self), y)); } else if (x[0] === 'var') this.put(this.field(t, x[1]), this.ev(x, s, self)); else if (x[0] === 'spread') { const o = this.ev(x[1], s, self); for (const y of o.o ?? []) if (y.f && y !== t) for (const k of this.names(y)) { const a = this.field(y, k), b = this.field(t, k); if (a !== b) this.put(b, this.get(a)); } } else if (x[0] === 'method') this.put(this.field(t, (x[4]?.setter ? '=' : '') + x[1]), this.fnOf(x[1], x[2], x[3], s, null, x[4])); else this.ev(x, s, self); this.near = near; } return { o: new Set([t]) }; }
      case 'fn': return this.fnOf(e[1], e[2], e[3], s, self, e[4]); case 'put': { const x = v(2); this.near = word(e[1]); this.write(e[1], this.from(x, e[2]), s, self); return x; }
      case 'bump': { const x = v(1), y = this.calc(e[2], [x, v(3)], e, s); this.write(e[1], y, s, self); return e[4] === 'after' ? x : y; }
      case 'gather': case 'gathermap': { const t = new Scope(s); t.key = e; for (const c of e[2]) if (c[0] === 'only') this.sink('if', this.ev(c[1], t, self)); else this.write(c[1], this.each(this.ev(c[2], t, self)), t, self, true); if (e[0] === 'gather') return this.list(e, this.ev(e[1], t, self)); const m = this.thing('map', e); this.ev(e[1][1], t, self); this.put(this.field(m, '*'), this.ev(e[1][2], t, self)); return { o: new Set([m]) }; }
      case 'yield': { const x = e[1] ? v(1) : lit(null); if (!this.ret) this.dim('yield', e, [x]); this.ret?.push({ v: this.list(e, x), g: [], gen: true }); return { e: { in: 'sent' } }; }
      case 'wait': return v(1); case 'both': v(1); return v(2);
      case 'some': { const l = e.slice(1).map((x) => this.ev(x, s, self)); l.forEach((x) => this.away(x, 'some')); return { e: op('call:some', l.map((x) => x.e).filter(Boolean)) }; }
      case 'unknown': return this.unknown(e, s, self);
    }
    if (ACTS.has(e[0])) this.ex(e, s, self); else return this.unknown(['unknown', e[0], ...e.slice(1).filter(Array.isArray).flatMap((x) => (S(x[0]) ? [x] : x))], s, self); return { e: { in: String(e[0]) } };
  }
  /** Nothing is known about how the parts of this are combined: each part is still followed on its own. */
  unknown(e, s, self) { this.lost.add(e[1]); const a = []; for (const x of e.slice(2)) { const v = this.ev(x, s, self); this.away(v, 'in:' + e[1]); if (v.e) a.push(v.e); } if (a.length) { this.sink('in:' + e[1], ...a.map((y) => ({ e: y }))); this.dim('in:' + e[1], e, a.map((y) => ({ e: y }))); } return { e: op('in:' + e[1], a) }; }

  /** One calculation, on symbols. */
  calc(o, a, site, s) {
    const [x, y, z] = a, E = () => a.map((v) => v.e ?? { in: 'thing' }), elem = () => this.items(x), into = (v) => { for (const t of x.o ?? []) if (t.kind === 'list' || t.kind === 'out') this.put(this.field(t, '[]'), v); }, run = (f, args) => this.apply(f, args, site);
    if (KEEPS.has(o) && ![...x?.o ?? []].some((t) => t.kind !== 'out' || t.given)) this.dim('call:' + o, site, a.slice(1)); // kept in something nobody knows the whereabouts of
    if (o === '+') { if (a.some((v) => v.t === 's')) return this.text(...a); if (a.some((v) => v.t === 'n') && a.every((v) => !v.o)) a.forEach((v) => this.isNum(v)); return { e: op('+', E()), t: a.every((v) => v.t === 'n') ? 'n' : undefined }; }
    if (NUM.has(o)) { a.forEach((v) => v.e && this.isNum(v)); const e = o === 'intdiv' ? op('trunc', [op('/', E(), 'n')], 'n') : o === 'floordiv' ? op('floor', [op('/', E(), 'n')], 'n') : o === 'int' ? op('trunc', [op('number', E(), 'n')], 'n') : o === 'num' ? (x.t === 'n' ? x.e : op('number', E(), 'n')) : o === 'round' && y ? op('fixed', E(), 'n') : op(SAME[o] ?? o, E(), 'n'); return { e, t: 'n' }; }
    if (o === 'fixed') { this.isNum(x); return this.text({ e: op('fixed', [x.e ?? { in: 'thing' }, y?.e ?? { n: 0 }]) }); } if (o === 'str') return x.t === 's' ? x : this.text(x); if (o === 'join2') return this.text(x, y);
    if (o === '!') { return { e: op('!', E()), t: 'b' }; } if (TEST.has(o)) { if (/^(has|hasval)$/.test(o) && y?.o) { const i = this.items(y); if (i.t) return { e: op('==', [x.e ?? { in: 'thing' }, i.e]), t: 'b' }; } return { e: op(o, E()), t: 'b' }; }
    switch (o) {
      case 'nothing': return lit(null); case 'span': return { e: { in: 'span' } }; case 'size': case 'count': return { e: x.t === 's' ? op('call:size', [x.e], 'n') : { in: `size of ${[...x.o ?? []].map((t) => t.path)[0] ?? this.path}`, t: 'n' }, t: 'n' };
      case 'upper': case 'lower': case 'trim': case 'swap': return { e: op('call:' + o, E(), 's'), t: 's' }; case 'part': return x.o ? this.alike(site, x) : { e: op('call:part', E()), t: x.t }; case 'join': return { e: op('call:join', [elem().e, y?.e].filter(Boolean), 's'), t: 's' }; case 'split': return this.list(site, { e: op('call:split', E(), 's'), t: 's' }); case 'place': return { e: op('call:place', E(), 'n'), t: 'n' };
      case 'copy': case 'merge': case 'assign': { if (x.o && this.ofKind(x, 'list').length) return this.alike(site, x); const t = o === 'assign' ? null : this.thing('map', site); for (const to of t ? [t] : x.o ?? []) for (const v of o === 'assign' ? a.slice(1) : a) for (const m of v.o ?? []) if (m !== to && m.f) for (const k of this.names(m)) { const a = this.field(m, k), b = this.field(to, k); if (a !== b) this.put(b, this.get(a)); } return t ? { o: new Set([t]) } : x; }
      case 'frompairs': { const t = this.thing('map', site), i = this.items(x); this.put(this.field(t, '*'), i.o ? this.read(i, 1, site) : { e: { in: 'item' } }); return { o: new Set([t]) }; } case 'unique': case 'sorted': case 'reversed': case 'flat': if (o === 'flat' && elem().o) return this.alike(site, { o: elem().o }); return this.alike(site, x); case 'sort': case 'flip': return x;
      case 'concat': { const r = this.list(site); for (const v of a) this.put(this.field([...r.o][0], '[]'), v.o && this.ofKind(v, 'list').length ? this.items(v) : v); return r; } case 'range': case 'upto': case 'through': return this.list(site, { e: { in: 'count', t: 'n' }, t: 'n' });
      case 'first': case 'last': case 'pop': case 'shift': case 'least': case 'most': return elem(); case 'total': { const c = this.keep(site, 'sum'); this.put(c, lit(0)); this.put(c, { e: op('+', [{ loc: c }, elem().e], 'n'), t: 'n' }); return this.get(c); }
      case 'keys': return this.list(site, { e: { in: 'key', t: 's' }, t: 's' }); case 'values': case 'pairs': { const t = this.thing('list', site, 'v'), c = this.field(t, '[]'); let i = null; for (const m of x.o ?? []) if (m.f) for (const f of m.f.keys()) i = i ? this.cond(null, i, this.get(this.field(m, f))) : this.get(this.field(m, f)); i ??= { e: { in: 'item' } }; if (o === 'values') this.put(c, i); else { const p = this.thing('list', site, 'pair'); this.row(p, [{ e: { in: 'key', t: 's' }, t: 's' }, i]); this.put(c, { o: new Set([p]) }); } return { o: new Set([t]) }; }
      case 'push': case 'unshift': case 'include': a.slice(1).forEach(into); return lit(null); case 'insert': into(z); return lit(null); case 'extend': into(this.items(y)); return lit(null);
      case 'ensure': { const k = key(y); for (const t of x.o ?? []) this.put(this.field(t, k ?? '*'), z ?? lit(null)); return this.read(x, k ?? '*', site); } case 'store': case 'fetch': { const k = key(y); if (o === 'fetch') { const r = this.read(x, k ?? '*', site); return z ? this.cond(null, r, z) : r; } for (const t of x.o ?? []) this.put(this.field(t, k ?? '*'), z); return lit(null); } case 'drop': case 'clear': case 'remove': return lit(null);
      case 'ordered': case 'arrange': this.sink('sign', run(y, [elem(), elem()])); return o === 'arrange' ? x : this.alike(site, x); case 'ranked': case 'rank': { const k = run(y, [elem()]); if (k.e) this.sink('sign', { e: op('-', [k.e, k.e]) }); return o === 'rank' ? lit(null) : this.alike(site, x); }
      case 'mapped': return this.list(site, run(y, [elem()])); case 'spreadmap': { const r = run(y, [elem()]); return this.ofKind(r, 'list').length ? this.alike(site, r) : this.list(site, r); }
      case 'kept': this.sink('if', run(y, [elem()])); return this.alike(site, x); case 'found': this.sink('if', run(y, [elem()])); return elem(); case 'any': case 'all': this.sink('if', run(y, [elem()])); return { e: { in: o, t: 'b' }, t: 'b' }; case 'each': run(y, [elem()]); return lit(null);
      case 'fold': { const c = this.keep(site, 'sum'); this.put(c, z ?? elem()); this.put(c, run(y, [this.get(c), elem()])); return this.get(c); }
    }
    return { e: op('call:' + o, E()) };
  }
  /** A value that is built up along the way, such as a sum. */
  keep(site, n, path) { let m = this.cells.get(site); if (!m) this.cells.set(site, m = new Map()); let c = m.get(n); if (!c) { m.set(n, c = new Cell('local')); c.name = path ? path + n : `${this.path}~${n}`; } return c.root; }

  // ---- calls -------------------------------------------------------------------------
  call(e, s, self) {
    if (e.from !== undefined) this.spot = e;
    const f = e[1], args = (e[2] ?? []).map((x) => (x[0] === 'named' ? { ...this.ev(x[2], s, self), named: x[1] } : x[0] === 'spread' ? { ...this.items(this.ev(x[1], s, self)), spread: true } : this.ev(x[0] === 'item' ? x[1] : x, s, self)));
    // The type checker knows which function a call leads to, also where the value does not show it: a method of an interface, or of the class above.
    const known = this.file.types?.calls?.get(e.from + ':' + e.to), far = known && this.named.get(known);
    if (f[0] === 'get' || f[0] === 'opt') {
      const o = this.ev(f[1], s, self), k = f[2]; if (!o.free) { const own = [...o.o ?? []].flatMap((t) => (t.kind === 'mod' ? [...t.get(k)?.o ?? []] : t.kind === 'inst' && !t.f.has(k) ? [method(t.cls, k)].filter(Boolean) : t.f?.has(k) ? [...this.field(t, k).o] : [])).filter((t) => t.fn || t.kind === 'class'); if (!own.length && far) own.push(far); if (own.length) return this.run(own, args, f[1][0] === 'unknown' ? self : o, e); if ([...o.o ?? []].every((t) => !t.f?.has(k))) { const r = this.builtin('.' + k, [o, ...args], e, s); if (r) return r; } this.away(o, 'call:' + k); this.dim('call:' + k, e, args); return this.outside(k, [o, ...args], e); }
      const n = `${o.free}.${k}`, r = this.builtin((e[0] === 'new' ? 'new ' : '') + n, args, e, s); if (!r) this.deep(n, args, e); return r ?? this.outside(n, args, e);
    }
    const g = this.ev(f, s, self), l = [...g.o ?? []].filter((t) => t.fn || t.kind === 'class'); if (l.length) return this.run(l, args, null, e); if (far) return this.run([far], args, f[0] === 'unknown' ? self : null, e); const n = g.free ?? 'something'; if (!g.free) this.dim('call:something', e, args); return (g.free && this.builtin((e[0] === 'new' ? 'new ' : '') + n, args, e, s)) || (g.free && this.deep(n, args, e), this.outside(n, args, e));
  }
  builtin(name, args, site, s) {
    const as = args.filter((a) => a.named).map((a) => a.named), m = this.file.know.builtins?.[name]?.[args.length - (name[0] === '.' ? 1 : 0) + (as.length ? '=' + as : '')]; if (args.some((a) => a.spread)) return this.any(name, args, site, s); if (!m) return null; let t = m.any ?? m[''];
    if (!t) { // the meaning for these sorts of arguments; for one of unknown sort, the one that all possible sorts share
      const sort = (a) => { const l = new Set(); if (a.t) l.add({ s: 'text', n: 'number', b: 'truth' }[a.t]); if (a.none) l.add('nothing'); for (const o of a.o ?? []) if (o.fn || o.kind === 'class') l.add('callable'); else if (o.kind !== 'out' || o.f.size) l.add(o.kind === 'list' ? 'list' : 'map'); return l; }, sorts = args.map(sort), fits = Object.keys(m).filter((k) => k.split('|').every((x, i) => !sorts[i].size || sorts[i].has(x))), sure = fits.filter((k) => !/^(some|\?)$/.test(m[k][0])), same = (l) => l.length && new Set(l.map((k) => JSON.stringify(m[k]))).size === 1, itself = (k) => JSON.stringify(m[k]) === '["$",0]', real = sure.filter((k) => !itself(k));
      const l = same(fits) ? fits : same(sure) ? sure : same(real) ? real : []; if (l.length) { t = m[l[0]]; args.forEach((a, i) => { if (!sorts[i].size && t[0] !== 'some' && l.every((k) => k.split('|')[i] === 'number')) this.isNum(a); }); } else if (fits.length) t = fits.some((k) => m[k][0] === '?') ? null : ['some', ...args.map((_, i) => ['$', i])];
    }
    if (!t || t[0] === '?') return null; const deed = t[0] === 'deed'; if (deed) t = t[1];
    if (t[0] === 'some') { const o = 'call:' + name.replace(/^\./, ''); for (const a of args) this.away(a, o); this.sink(o, ...args); return { e: op(o, args.map((a) => a.e).filter(Boolean)) }; }
    // Written out once per place that calls it, so that what it makes is the same thing every time.
    let had = this.filled.get(site); if (!had) this.filled.set(site, had = new Map()); const k = JSON.stringify(t); let x = had.get(k); if (!x) { const at = args.map(() => ['val', null]); had.set(k, x = { at, term: fill(t, at) }); } const was = x.at.map((y) => y[1]); x.at.forEach((y, i) => { y[1] = args[i]; }); let r; try { r = this.ev(x.term, s, null); } finally { x.at.forEach((y, i) => { y[1] = was[i]; }); }
    return deed ? { e: { in: 'result of ' + name } } : r;
  }
  /** `max(0, ...list)`: what does the same to two and to three things does it to any number of them. */
  any(name, args, site, s) { const on = name[0] === '.' ? 1 : 0, l = [2, 3].map((n) => { const m = this.file.know.builtins?.[name]?.[n], ops = new Set(Object.values(m ?? {}).map((t) => (t[0] === 'deed' ? t[1] : t)).filter((t) => !/^(some|\?)$/.test(t[0])).map((t) => (t[0] === 'op' && t.length === n + on + 2 && t.slice(2).every((x, i) => x[0] === '$' && x[1] === i) ? t[1] : '?'))); return ops.size === 1 ? [...ops][0] : null; }); return l[0] && l[0] !== '?' && l[0] === l[1] ? this.calc(l[0], args, site, s) : null; }
  outside(n, args, site) { const o = 'call:' + n;
    for (const a of args) if (a.e && 's' in a.e) for (const [, v] of a.e.s.matchAll(/\b(\w+)\s*[-+*/%&|^?<>]*=(?!=)/g)) if (this.mods.get(this.file.id).scope?.vars.has(v)) { this.dims.push({ fn: this.path, what: o, e: { op: '*', a: [a.e] }, say: a.e.s.slice(0, 90) }); break; } // a text that is run as code
    this.sink(o, ...args); for (const a of args) this.away(a, o); const t = this.thing('out', site); return { e: op(o, args.map((a) => a.e).filter(Boolean)), o: new Set([t]) }; }
  apply(f, args, site) { const l = [...f?.o ?? []].filter((t) => t.fn || t.kind === 'class'); if (!l.length) this.dim('call:something', site, args); return l.length ? this.run(l, args, null, site) : this.outside('something', args, site); }
  run(l, args, self, site) { let r = null; for (const t of l) { const v = t.kind === 'class' ? this.make(t, args, site) : l.length > 3 ? ((t.called = true), this.shared(t, args, self ?? t.fn.self)) : this.enter(t, args, self ?? t.fn.self, site); r = r ? this.cond(null, r, v) : v; } return r; }
  /** A function or class that is handed to others as it is made, such as `@cache`. What the language's own ones do to it was tried out. */
  wrapped(e, s, self) {
    const n = made(e[2]); this.ex(e[2], s, self); const b = n && (s.vars.get(n) ?? s.home().vars.get(n)); if (!b) return;
    for (const x of [...e[1]].reverse()) {
      const f = x[0] === 'item' ? x[1] : x, d = f[0] === 'call' ? f[1] : f, now = b.v ?? this.get(b.cell), g = this.ev(d, s, self), l = [...now.o ?? []]; if ([...g.o ?? []].some((t) => t.fn || t.kind === 'class')) { b.v = this.apply(f === d ? g : this.ev(f, s, self), [now], f); continue; }
      const how = g.free && this.file.know.wraps?.[`${g.free}${f === d ? '' : wrote(this.file.text, d, f)}`]; if (how === 'same') continue; if (how === 'getter') { for (const t of l) if (t.fn) t.fn.getter = true; continue; } if (how === 'static') { for (const t of l) if (t.fn) t.fn.fixed = true; continue; } if (how === 'fields') { for (const t of l) if (t.kind === 'class') t.auto = fields(e[2]); continue; }
      this.lost.add('@' + (g.free ?? 'something')); this.away(now, '@' + (g.free ?? 'something')); for (const t of l) if (t.kind === 'class') t.odd = true;
    }
  }
  instance(t) { const o = t.shape0 ? this.shape(t.shape0) : this.thing('inst', t.site); o.cls = t; return o; }
  make(t, args, site) { const o = this.instance(t); for (let k = t; k; k = k.base) k.made = true; const v = { o: new Set([o]) }; for (let k = t; k; k = k.base) for (const [n, e, s] of k.fields ?? []) this.put(this.field(o, n), this.from(this.ev(e, s, v), e)); const c = method(t, this.file.know.rules?.ctor ?? 'constructor'); if (c) this.enter(c, args, v, site); else if (args.length) { let auto = null; for (let k = t; k && !auto; k = k.base) auto = k.auto; const pos = args.filter((a) => !a.named); if (auto && pos.length <= auto.length) { pos.forEach((a, i) => this.put(this.field(o, auto[i]), a)); for (const a of args) if (a.named) this.put(this.field(o, a.named), a); } else args.forEach((a, i) => { const p = this.keep(t.site, `(${a.named ?? i})`, `${t.file}#${t.name}`); p.lost = true; this.put(p, a); this.dim('new ' + t.name, site, [a]); this.away(a, 'new ' + t.name); }); } return v; }
  /** A larger function is followed once, with everything its callers hand to it; small ones are followed anew at every call. */
  shared(t, args, self) {
    const f = t.fn, ps = f.params.slice(f.selfish ? 1 : 0); t.shared = true; if (self?.o) this.put(this.keep(f.body, 'self'), { o: self.o });
    const at = (i) => this.keep(f.body, `(${i})`, f.path), rest = ps.findIndex((p) => p[0] === 'rest' || p[0] === 'spread'), pos = args.filter((a) => !a.named); pos.forEach((a, i) => this.put(at(rest >= 0 && i > rest ? rest : i), a)); for (const a of args) if (a.named) { const i = ps.findIndex((p) => word(p) === a.named); if (i >= 0) this.put(at(i), a); }
    ps.forEach((p, i) => { if (p[0] === 'param' && p[2] && !pos[i]) t.fewer = true; }); return this.get(this.keep(f.body, '()', f.path));
  }
  enter(t, args, self, site, root) {
    const f = t.fn; if (!root) t.called = true; if (!root && (this.stack.length > DEEP || heavy(f.body) > SMALL || this.stack.includes(t))) return this.shared(t, args, self);
    const s = new Scope(f.s, true); s.key = f.body; const was = [this.path, this.file, this.ret, this.guards]; this.path = f.path; this.file = f.file; this.ret = []; this.guards = [...this.guards]; this.stack.push(t); let at = 0; if (f.selfish) { this.write(f.params[0][0] === 'param' ? f.params[0][1] : f.params[0], self ?? lit(null), s, self, true); at = 1; }
    const named = Object.fromEntries(args.filter((a) => a.named).map((a) => [a.named, a])), pos = args.filter((a) => !a.named); f.params.slice(at).forEach((p, i) => { if (p[0] === 'rest' || p[0] === 'spread') { const r = this.list(p); for (const a of pos.slice(i)) this.put(this.field([...r.o][0], '[]'), a); return this.write(p[1], r, s, self, true); } const q = p[0] === 'param' || p[0] === 'item' ? p[1] : p, n = word(q), given = named[n] ?? pos[i], d = p[0] === 'param' && p[2] ? this.ev(p[2], s, self) : null; this.write(q, given ? (given.maybe && d ? this.cond(null, given, d) : given) : d ?? lit(null), s, self, true); });
    let r; try { if (f.flags?.value) r = this.ev(f.body, s, f.flags.arrow && f.self !== undefined ? f.self ?? self : self); else { this.ex(f.body, s, f.flags?.arrow && f.self ? f.self : self); let l = this.ret; if (f.flags?.gen) l = l.filter((x) => x.gen); r = l.length ? l.at(-1).v : lit(null); for (let i = l.length - 2; i >= 0; i--) r = this.cond(l[i].g.length > was[3].length ? { e: l[i].g.at(-1) } : null, l[i].v, r); } } finally { this.stack.pop(); [this.path, this.file, this.ret, this.guards] = was; }
    return r;
  }
  // ---- statements --------------------------------------------------------------------
  under(c, f) { this.guards.push(c?.e ?? { in: 'choice' }); try { f(); } finally { this.guards.pop(); } }
  ex(e, s, self) {
    if (++this.work > this.limit) throw FULL; if (this.file.types?.made?.has(e.from + ':' + e.to)) return; const inner = (x, up = s) => { const t = new Scope(up); t.key = x; return this.ex(x, t, self); }, test = (x) => { const c = this.ev(x, s, self); this.sink('if', c); return c; };
    switch (e[0]) {
      case 'do': for (const x of e[1]) if (x[0] === 'def' || x[0] === 'export' && x[1]?.[0] === 'def') this.ex(x, s, self); for (const x of e[1]) { if (x[0] === 'def' || x[0] === 'export' && x[1]?.[0] === 'def') continue; const n = this.ret?.length ?? 0; this.ex(x, s, self); if (this.ret?.length > n && x[0] === 'when' && !x[3] && leaves(x[2])) { /* the rest only runs when this did not */ } } return;
      case 'block': return s.up || s.key !== undefined ? inner(e[1]) : this.ex(e[1], s, self); case 'outer': { const h = s.home(); let top = s; while (top.up) top = top.up; for (const x of e[1]) { const n = word(x); (h.outer ??= new Map()).set(n, top.vars.get(n) ?? this.bind(top, n)); h.vars.set(n, h.outer.get(n)); } return; } case 'nop': case 'break': case 'continue': return;
      case 'expr': this.ev(e[1], s, self); return; case 'let': case 'set': { this.near = word(e[1]) ?? this.near; const v = e[2] ? this.ev(e[2], s, self) : null; if (v) this.write(e[1], this.from(v, e[2]), s, self, e[0] === 'let' ? true : e[3]); else if (word(e[1])) this.bind(s, word(e[1]), this.file.types?.vars.get(e[1].from)); return; }
      case 'change': this.write(e[1], this.calc(e[2], [this.ev(e[1], s, self), this.ev(e[3], s, self)], e, s), s, self, e[4]); return;
      case 'when': case 'unless': { const c = test(e[1]); this.under(c, () => inner(e[2])); if (e[3]) this.under({ e: op('!', [c.e ?? { in: 'choice' }]) }, () => inner(e[3])); return; }
      case 'cases': for (const c of e[1]) { if (c[0] === 'case') { const v = test(c[1]); this.under(v, () => inner(c[2])); } else inner(c.at(-1)); } return;
      case 'while': case 'until': { const c = test(e[1]); this.under(c, () => inner(e[2])); return; }
      case 'for': case 'keys': case 'pairs': { const c = this.ev(e[2], s, self), t = new Scope(s); t.key = e; const own = e[4] === 'leak' ? 'home' : true, k = { e: { in: 'key', t: 's' }, t: 's' }; if (e[0] === 'for') this.write(e[1], c.t === 's' ? { e: op('call:part', [c.e]), t: 's' } : this.each(c), t, self, own); else if (e[0] === 'keys') this.write(e[1], k, t, self, own); else { this.write(e[1][0], k, t, self, own); this.write(e[1][1], this.items(c), t, self, own); } inner(e[3], t); return; }
      case 'loop': { const t = new Scope(s); t.key = e; if (e[1]) this.ex(e[1], t, self); if (e[2]) this.sink('if', this.ev(e[2], t, self)); inner(e[4], t); if (e[3]) this.ex(e[3], t, self); return; }
      case 'count': { const t = new Scope(s); t.key = e; this.sink('if', this.ev(e[3], s, self)); this.write(e[1], this.ev(e[2], s, self), t, self, true); inner(e[4], t); return; }
      case 'return': { const v = e[1] ? this.ev(e[1], s, self) : lit(null); if (!this.ret) this.dim('return', e, [v]); this.ret?.push({ v, g: [...this.guards] }); return; } case 'throw': if (e[1]) this.ev(e[1], s, self); return;
      case 'try': inner(e[1]); if (e[3]) { const t = new Scope(s); t.key = e; if (e[2]) this.write(e[2], { e: { in: 'error' }, o: new Set([this.thing('out', e)]) }, t, self, true); inner(e[3], t); } if (e[4]) inner(e[4]); return;
      case 'catches': inner(e[1]); for (const c of e[2]) { const t = new Scope(s); t.key = c; const n = c[0] === 'catch' ? c[1] ?? (c[3]?.[0] === 'as' ? c[3][2] : null) : null; if (n) this.write(n, { e: { in: 'error' }, o: new Set([this.thing('out', c)]) }, t, self, true); this.ex(c[0] === 'catch' ? c[2] : c[1], t, self); } return;
      case 'switch': { const v = this.ev(e[1], s, self), t = new Scope(s); t.key = e; for (const c of e[2]) { if (c[0] === 'case') { const w = this.ev(c[1], s, self), x = { e: op('==', [v.e ?? { in: 'thing' }, w.e ?? { in: 'thing' }]), t: 'b' }; this.sink('if', x); this.under(x, () => this.ex(c[2], t, self)); } else this.ex(c.at(-1), t, self); } return; }
      case 'with': { const t = new Scope(s); t.key = e; for (const x of e[1]) { const v = this.ev(x[0] === 'item' || x[0] === 'as' ? x[1] : x, s, self); if (x[0] === 'as') this.write(x[2], v, s, self, 'home'); } inner(e[2], t); return; }
      case 'def': { const n = word(e[1]), v = this.fnOf(n, e[2], e[3], s, self, e[4]); this.bind(e[4]?.home ? s.home() : s, n).v = v; return; }
      case 'deco': return this.wrapped(e, s, self);
      case 'class': case 'classdo': { const n = word(e[1]), t = this.thing('class', e), was = this.path; t.name = n; t.file = this.file.id; t.at = this.path; t.made = false; t.shape0 = this.file.types?.classes.get(e.to); if (t.shape0) this.shape(t.shape0).cls = t; t.base = e[2] ? [...this.ev(e[2], s, self).o ?? []].find((x) => x.kind === 'class') : null; t.methods = new Map(); t.fields = []; this.bind(s.home(), n).v = { o: new Set([t]) }; this.path = `${this.path}${this.path === this.file.id ? '#' : '/'}${n}`;
        if (e[0] === 'class') for (const x of e[3]) { if (x[0] === 'method' && x[4]?.static) this.put(this.field(t, x[1]), this.fnOf(x[1], x[2], x[3], s, { o: new Set([t]) }, { ...x[4], method: true })); else if (x[0] === 'field' && x[3]?.static) this.put(this.field(t, x[1]), this.ev(x[2], s, { o: new Set([t]) })); else if (x[0] === 'method') { const [m] = this.fnOf(x[1], x[2], x[3], s, null, { ...x[4], method: true }).o; m.owner = t; if (x[4]?.getter) m.fn.getter = true; t.methods.set((x[4]?.setter ? '=' : '') + x[1], m); } else if (x[0] === 'field') t.fields.push([x[1], x[2] ?? ['lit', null], s]); else this.ev(x, s, self); }
        else { const b = new Scope(s, true); b.key = e; const out = this.inside; this.inside = this.path; this.ex(e[3], b, self); this.inside = out; for (const [k, x] of b.vars) { const m = [...x.v?.o ?? []].find((y) => y.fn); if (m) { m.fn.selfish = !m.fn.fixed; m.owner = t; t.methods.set(k, m); } else t.fields.push([k, ['val', x.v ?? this.get(x.cell)], s]); } } this.path = was; return; }
      case 'export': { this.ex(e[1], s, self); const m = this.mods.get(this.file.id); for (const [as, n] of e[2]) m.out.set(as, n); return; }
      case 'import': for (const l of e[1]) { const to = this.find(l.from, this.file.id), m = to && this.mods.get(to), b = this.bind(s, l.as); if (m && l.name !== '*' && !s.up) this.copies.set(`${this.file.id}#${l.as}`, `${m.id}#${l.name}`); const sub = l.name !== '*' && this.mods.get(this.find(`${l.from}.${l.name}`, this.file.id)); b.v = sub ? { o: new Set([this.module(sub)]) } : m ? (l.name === '*' ? { o: new Set([this.module(m)]) } : { lazy: [m, l.name] }) : { e: { in: `${l.from}.${l.name}` }, free: l.name === '*' ? l.as : `${l.from}.${l.name}` }; if (b.v.lazy) Object.defineProperty(b, 'v', { get: () => this.given(m, l.name) ?? { e: { in: `${l.from}.${l.name}` } }, set() {}, configurable: true }); } return;
    } if (!ACTS.has(e[0])) this.ev(e, s, self);
  }
  dead(t, out) { const f = t.fn, n = f.name; if (!n || !out.size || out.has(n) || t.owner || f.path !== `${f.file.id}#${n}`) return false; f.file.uses ??= uses(f.file.term); return !f.file.uses.has(n); }
  given(m, n) { const b = m.scope?.vars.get(m.out.size ? m.out.get(n) ?? n : n); return b ? b.v ?? this.get(b.cell) : null; }
  module(m) { const t = this.thing('mod', m.term); t.get = (k) => this.given(m, k); return t; }

  // ---- the whole program ---------------------------------------------------------------
  /** Names that are given another value later on: only the others can be replaced by what they stand for. */
  moving(term) { const out = new Set(), set = new Map(); const name = (p) => { if (!Array.isArray(p)) return; if (p[0] === 'var') out.add(p[1]); else if (p[0] === 'list' || p[0] === 'map') p[1].forEach((q) => name(q[0] === 'entry' ? q[2] : q[0] === 'same' ? ['var', q[1]] : q[0] === 'var' ? q : q[1])); }; const go = (t, f) => { if (!Array.isArray(t)) return; if (['put', 'bump', 'change'].includes(t[0])) name(t[1]); if (t[0] === 'set') { const n = word(t[1]); if (n) { const k = `${f}:${n}`; set.set(k, (set.get(k) ?? 0) + 1); if (set.get(k) > 1 || !t[3]) out.add(n); } else name(t[1]); } const g = t[0] === 'def' || t[0] === 'fn' || t[0] === 'method' ? ++id : f; t.forEach((x) => go(x, g)); }; let id = 0; go(term, 0); return out; }
  facts() {
    this.heavy = new Set(); for (const f of this.files) { f.types = this.types?.files[f.id]; f.moves = this.moving(f.term); f.saw = new Map(); f.dark = f.term.dark; } const full = [];
    for (let round = 0; round < 8; round++) {
      this.grew = false; this.carried = new Map(); for (const c of this.doors.values()) { c.writes = []; c.reads = []; c.via.clear(); } this.dims = []; this.gone = new Map(); this.loose = new Set(); this.fns = new Set(); this.roots = new Set(); for (const m of this.cells.values()) for (const c of m.values()) { c.writes = []; c.reads = []; c.via.clear(); } for (const m of this.things.values()) for (const t of m.values()) { t.called = t.shared = false; for (const c of t.f.values()) { c.writes = []; c.reads = []; c.via.clear(); } }
      const start = (f, go) => { this.file = f; this.path = f.id; this.stack = []; this.guards = []; this.ret = null; this.work = 0; this.limit = WORK; this.near = null; this.moves = f.moves; try { go(); } catch (x) { if (x !== FULL && !(x instanceof RangeError)) throw x; full.push(f.id); this.heavy.add(this.stack[0]?.fn.body ?? f.term); if (process.env.WHY) console.log(f.id, String(x.stack ?? x).split('\n').slice(0, 9).join('\n')); } };
      for (const f of this.files) { const m = this.mods.get(f.id); m.scope = new Scope(null, true); m.scope.key = f.term; start(f, () => this.ex(f.term[0] === 'block' ? f.term[1] : f.term, m.scope, null)); }
      // Whatever can be called from outside is, with values nobody knows anything about.
      const names = new Map(this.files.map((f) => [f.id, new Set([...this.mods.get(f.id).out.values()])])), done = new Set(), given = (t) => this.roots.has(t) || t.fn.path === `${t.fn.file.id}#${t.fn.name}` && names.get(t.fn.file.id).has(t.fn.name);
      // What a file with a list of exports neither gives away nor mentions again can never run.
      for (const t of this.fns) if (this.dead(t, names.get(t.fn.file.id))) done.add(t);
      const alone = new Set(); // First what others surely get hold of, then what nobody called so far. One that somebody did call in the last round has to wait until the end: its caller may still come.
      const OPEN = [(t) => t.shared || given(t), (t) => !t.called && !this.used.has(t), (t) => !t.called];
      for (let more = true; more;) { more = false; for (const [n, open] of OPEN.entries()) { if (more) break; for (const t of [...this.fns]) { if (done.has(t) || !open(t)) continue; const f = t.fn; done.add(t); more = true; if (n) alone.add(t);
        start(f.file, () => { const own = !t.called || given(t); this.open = t.called && own; const args = f.params.slice(f.selfish ? 1 : 0).map((p, i) => { const n = `${f.path}(${i})`, o = this.thing('out', p); if (!this.roots.has(t)) o.given = true; if (t.shared) { const c = this.keep(f.body, `(${i})`, f.path); if (own) this.put(c, { e: { in: n, ...(c.t ? { t: c.t } : {}) } }); return { ...this.get(c), maybe: true, spread: p[0] === 'rest' }; } return p[0] === 'rest' ? { e: { in: n }, spread: true } : { e: { in: n, ...(this.inT.has(n) ? { t: this.inT.get(n) } : {}) }, t: this.inT.get(n), o: this.inT.has(n) ? undefined : new Set([o]), maybe: true }; }); let self = f.self; if (t.owner) { const o = this.instance(t.owner); self = { o: new Set([o]) }; } else if (t.shared) { const c = this.keep(f.body, 'self'); if (c.o.size) self = this.get(c); } this.path = f.path; this.open = this.open && !t.shared; const r = this.enter(t, args, self, f.body, true); this.path = f.path; if (t.shared) this.put(this.keep(f.body, '()', f.path), r); if (own) { this.sink('return', r); this.away(r, 'return'); } }); this.open = false; } } }
      for (const t of alone) if (t.called && !this.used.has(t)) { this.used.add(t); this.grew = true; }
      // Somebody else may make things of a class that this program never makes.
      for (const m of this.things.values()) for (const t of m.values()) if (t.kind === 'class' && t.fields?.length && !t.made) { const f = this.files.find((x) => x.id === t.file); start(f, () => { this.path = t.at; const o = { o: new Set([this.instance(t)]) }; for (const [n, e, s] of t.fields) this.put(this.field([...o.o][0], n), this.from(this.ev(e, s, o), e)); }); }
      this.rounds = round + 1; if (!this.grew) break;
    }
    if (this.types) this.boxes(); this.left(); this.full = [...new Set(full)]; return this.write_();
  }
  /** Every place that is still there when no function runs, and how to get to it: from the variables of a file, or from one that a stored function holds on to. */
  heap_() {
    const steps = (c) => { const l = []; if (c) for (const t of c.o ?? []) if (t.f && !t.fn && t.kind !== 'mod' && t.kind !== 'class') for (const [k, x] of t.f) l.push([t.cls && k[0] === '#' ? `#${t.cls.file}#${t.cls.name}${k}` : k, x.root]); return l; };
    const kept = [], had = new Set(), keep = (t) => { if (!had.has(t)) { had.add(t); kept.push(t); } }, spread = (from) => { const seen = new Set(from), todo = [...from]; for (const c of todo) { for (const t of c.o ?? []) { if (t.fn) keep(t); if (t.kind === 'inst') for (let k = t.cls; k; k = k.base) for (const m of k.methods?.values() ?? []) keep(m); } for (const [, x] of steps(c)) if (!seen.has(x)) { seen.add(x); todo.push(x); } } return seen; };
    const vars = [...this.cells.values()].flatMap((m) => [...m.values()]).filter((c) => c.kind === 'state'), always = spread([...new Set(vars.map((c) => c.root))]), held = new Map(), copied = new Set(), inside = new Map();
    for (const t of this.loose) if (t.fn) keep(t); for (const m of this.things.values()) for (const t of m.values()) if (t.kind === 'inst') for (const x of t.f.values()) spread([x.root]);
    for (const t of kept) { // what a function that lives on can still see
      const words = said(t.fn.body); for (let s = t.fn.s; s?.up; s = s.up) for (const [n, b] of s.vars) { if (inside.has(b) || !words.has(n)) continue; const v = b.v, at = v ? { o: v.o } : b.cell.root; inside.set(b, at); if (v?.e) locs(v.e, copied); for (const c of spread([at])) { let l = held.get(c); if (!l) held.set(c, l = new Set()); l.add(b); } }
    }
    const owners = new Map(); for (const m of this.things.values()) for (const t of m.values()) if (t.f && !t.fn) for (const [k, x] of t.f) { let l = owners.get(x.root); if (!l) owners.set(x.root, l = []); l.push([t, k]); }
    const ids = new Map(), id = (c) => { let n = ids.get(c); if (!n) ids.set(c, n = ids.size + 1); return n; }, no = { at: null };
    const at = (c) => {
      const own = owners.get(c) ?? [], inst = own.filter(([t]) => t.kind === 'inst'), l = held.get(c), here = always.has(c); if (copied.has(c) || c.lost) return no;
      if (!here && !l) return inst.length ? no : { at: null, transient: 1 }; if (here && l || l?.size > 1) return no; if (own.some(([t]) => t.f.has('*') && t.f.size > 1)) return no;
      return { at: { cell: id(c), ...(l ? { local: [...l][0].cell.name } : {}) } };
    };
    const graph = () => { // only what leads to a value somebody asked about
      const from = new Map(), all = new Map(), add = (c) => { const l = steps(c); all.set(c, l); for (const [, x] of l) { let s = from.get(x); if (!s) from.set(x, s = new Set()); s.add(c); } }; for (const c of new Set([...always, ...held.keys(), ...inside.values()])) add(c);
      const todo = [...ids.keys()], near = new Set(todo); for (const c of todo) for (const x of from.get(c) ?? []) if (!near.has(x)) { near.add(x); todo.push(x); }
      const roots = {}, out = {}; for (const c of vars) if (near.has(c.root)) roots[c.name] = id(c.root); for (const [b, c] of inside) if (near.has(c)) roots[b.cell.name] = id(c); for (const c of near) { const l = [...new Map((all.get(c) ?? []).filter(([, x]) => near.has(x)).map(([k, x]) => [`${k} ${id(x)}`, [k, id(x)]])).values()]; if (l.length) out[id(c)] = l; }
      return { roots, steps: out };
    };
    return { at, graph };
  }
  /** Lists that one variable or field may hold are one place. */
  boxes() { const all = [...this.shaped.values()].flatMap((t) => [...t.f.values()]); for (const m of this.cells.values()) for (const c of m.values()) if (c.V?.at) all.push(c); for (const c0 of all) { const l = [...c0.root.o].filter((t) => t.kind === 'list' && !t.T?.tuple || t.kind === 'map' && t.T?.map); for (const t of l) { const k = t.kind === 'list' ? '[]' : '*'; if (t.f.size || t.T) { if (t.kind === 'map') { const c = this.field(t, k); for (const [n, x] of [...t.f]) if (n !== k) { this.one(c, x); t.f.delete(n); } } this.one(this.field(l[0], l[0].kind === 'list' ? '[]' : '*'), this.field(t, k)); } } } }
  /** Where the typed values are while no function runs: a variable, a field of a type, or what is in a list there. */
  places() {
    const out = new Map(), put = (c0, at) => { const c = c0.root, had = out.get(c); if (had) { if (!had.promised && JSON.stringify(had.at) !== JSON.stringify(at) && at.box) out.set(c, { at: null, shared: 1 }); return; } out.set(c, c.T?.p || late(c.of?.T) ? { at: null, promised: 1 } : { at }); if (!at.box) for (const t of c.o) if (t.kind === 'list' && !t.T?.tuple || t.kind === 'map' && t.T?.map) for (const x of new Set(t.f.values())) put(x, { ...at, box: 1 }); };
    const late = (T) => !!(T && (T.p || T.of?.p || T.map?.p)); if (!this.types) return out;
    for (const m of this.cells.values()) for (const c of m.values()) if (c.V?.at) put(c, c.V.at); for (const t of this.shaped.values()) for (const [k, c] of t.f) if (this.types.shapes[t.shape]?.[k]) put(c, { shape: t.shape, field: k }); return out;
  }
  /** A value that only passes through, such as an item of a list that is made to be added up, is not a place of its own: what is done with it is done with what went into it. */
  settled() {
    const heap = this.heap0 = this.heap_(), typed = this.places(), plainly = heap.at; heap.at = (c) => { if (c.door) return { at: null, transient: 1, door: c.door }; const p = typed.get(c); if (p) return p; if (c.of?.kind === 'class') return { at: null }; const h = plainly(c); return h.at && (c.typed || c.of && this.typedPath(c.of)) ? { at: null } : h; }; const into = new Map(), all = new Set(); for (const m of [...this.cells.values(), ...[...this.things.values()].flatMap((m) => [...m.values()].map((t) => t.f))]) for (const c of m.values()) all.add(c.root);
    for (const c of all) { if (!c.writes.length || c.outside || c.lost || c.kind === 'state' || c.writes.some((w) => w.open || w.idle)) continue; const [w] = c.writes, k = JSON.stringify(plain(w.e)); if (c.writes.some((x) => x !== w && JSON.stringify(plain(x.e)) !== k) || !heap.at(c).transient) continue; const l = new Set(); locs(w.e, l); if (l.has(c) || large(w.e) > 30) continue; into.set(c, w.e); }
    for (const c of all) { // what is added up on the way is so many times what went into it
      if (into.has(c) || c.kind === 'state' || c.outside || c.lost || c.writes.length < 2 || c.t !== 'n' || !heap.at(c).transient) continue; const me = (e) => e.loc?.root === c, more = c.writes.filter((w) => !('n' in w.e && w.e.n === 0)), l = new Set(); if (!more.length || more.length === c.writes.length || !more.every((w) => (w.e.op === '+' || w.e.op === '-') && me(w.e.a[0]))) continue; const seen = new Map(more.map((w) => [JSON.stringify(plain(w.e.a[1])), [w.e.op, w.e.a[1], w.at]])), parts = [...seen.values()].map(([o, x, at]) => op('*', [x, { in: `times at ${at}`, t: 'n' }, ...(o === '-' ? [{ n: -1 }] : [])].reduce((a, b) => (a ? op('*', [a, b], 'n') : b), null) && [[x, { in: `times at ${at}`, t: 'n' }].reduce((a, b) => op('*', [a, b], 'n')), { n: o === '-' ? -1 : 1 }], 'n')); parts.forEach((x) => locs(x, l)); if (l.has(c) || parts.length > 3) continue; into.set(c, parts.reduce((a, b) => op('+', [a, b], 'n')));
    }
    const busy = new Set(), full = (e) => { if (e.loc) { const c = e.loc.root, x = into.get(c); if (!x || busy.has(c)) return e; busy.add(c); const r = full(x); busy.delete(c); into.set(c, r); return r; } return e.a && large(e) < BIG ? { ...e, a: e.a.map(full) } : e; };
    for (const c of [...into.keys()]) { const l = new Set(); locs(full({ loc: c }), l); if (l.has(c)) into.delete(c); }
    const fill1 = (e, x) => (e.hole ? x : e.a ? { ...e, a: e.a.map((y) => fill1(y, x)) } : e), at = (e, c) => (e.loc ? (e.loc.root === c ? HOLE : e) : e.a ? { ...e, a: e.a.map((y) => at(y, c)) } : e), had = new Map(); for (const c of all) { had.set(c, c.reads); if (into.has(c)) c.reads = []; else c.reads = c.reads.map((r) => ({ ...r, e: full(r.e) })); }
    for (const [c, e] of into) { const l = new Set(); locs(e, l); for (const r of had.get(c)) for (const x of l) if (!into.has(x)) x.reads.push({ ...r, e: fill1(full(r.e), at(e, x)), ...(r.soft && e.loc ? { soft: 1 } : { soft: undefined }) }); for (const x of l) for (const v of c.via) x.via.add(v); }
    this.dims = this.dims.flatMap((d) => { const e = full(d.e), c = e.loc?.root; return c && heap.at(c).transient ? c.writes.map((w) => ({ ...d, e: full(w.e) })) : [{ ...d, e }]; }); // what is only in something that was handed over is nowhere else to be found
    for (const c of all) c.writes = into.has(c) ? [] : c.writes.map((w) => ({ ...w, e: full(w.e) }));
  }
  /** Names places by how they are reached, so that both versions of a program call them the same, and writes the facts down. */
  write_() {
    this.settled();
    const names = new Map(), queue = [], give = (c, n) => { c = c.root; if (names.has(c)) return; names.set(c, n); for (const t of c.o) tell(t, n); }, shapes = new Map(), heap = this.heap0;
    const tell = (t, n) => { if (shapes.has(t) || t.kind === 'mod' || t.fn) return; if (t.kind === 'class') { shapes.set(t, n); for (const [k, c] of t.f) give(c, `${t.file}#${t.name}.static ${k}`); return; } const S1 = t.shape ?? (t.kind === 'inst' ? `${t.cls.file}#${t.cls.name}` : t.kind === 'list' ? n + '[]' : n); shapes.set(t, S1); queue.push([t, S1]); };
    const flush = () => { while (queue.length) { const [t, n] = queue.shift(); for (const [k, c] of t.f) give(c, t.kind !== 'list' ? (t.T?.map && k === '*' ? n + '[]' : `${n}.${k}`) : k === '[]' ? n : `${n.slice(0, -1)}${k}]`); } };
    const cells = [...this.cells].flatMap(([k, m]) => [...m.values()]); for (const c of cells) if (c.kind === 'state') give(c, c.name); flush(); for (const t of this.shaped.values()) tell(t, ''); for (const m of this.things.values()) for (const t of m.values()) if (t.kind === 'inst' && t.cls) tell(t, ''); flush(); for (const c of this.doors.values()) give(c, c.name); for (const c of cells) if (c.kind !== 'state') give(c, c.name); flush(); for (const m of this.things.values()) for (const t of m.values()) tell(t, `${t.path}/${t.kind}`); flush();
    const out = {}, one = new Map(), ir = (e) => (e.loc ? { loc: names.get(e.loc.root) ?? '?', ...(e.loc.root.t === 's' ? { t: 's' } : {}) } : e.a ? { ...e, a: e.a.map(ir) } : e); for (const [c, n] of names) { let k = n; for (let i = 2; one.has(k) && one.get(k) !== c; i++) k = `${n}'${i}`; one.set(k, c); names.set(c, k); }
    for (const [c, n] of names) { const t = c.t ?? '?'; if (!c.door && !c.writes.length && !c.reads.length || !c.t && c.o.size && ![...c.o].every((x) => x.kind === 'out')) continue; if (c.writes.length && c.writes.every((w) => w.idle)) continue; const uniq = (l) => [...new Map(l.map((x) => [JSON.stringify(x), x])).values()];
      out[n] = { type: t, ...heap.at(c), via: [...c.via], ...(c.outside ? { outside: c.outside === true ? 'data without a type' : c.outside } : {}), ...(c.enum ? { enum: c.enum } : {}), writes: uniq(c.writes.map((w) => ({ e: ir(w.e), at: w.at, g: hash(JSON.stringify(w.g.map((g) => g && ir(g)))), ...(w.open ? { open: 1 } : {}) }))), reads: uniq(c.reads.map((r) => ({ ...r, e: ir(r.e) }))) }; }
    this.sites = {}; if (this.types) for (const [c, n] of names) if (out[n]?.at?.shape && !out[n].at.box) this.sites[n] = c.writes.some((w) => !w.src && w.at !== 'outside') ? null : [...new Map(c.writes.filter((w) => w.src).map((w) => [w.src.join(), w.src])).values()];
    this.heap = heap.graph(); this.dark(); return out;
  }
  /** What is not understood about each function, as far as numbers go: numbers that were handed to something unknown, and numbers in the text that were never even looked at. */
  dark() {
    const out = this.blind = {}, add = (fn, key, say) => { (out[fn] ??= {})[hash(key)] = say; };
    for (const { fn, what, e, say } of this.dims) { let n = false, told = false; const go = (x) => { if ('n' in x || NUM.has(x.op) || x.op === '+' && x.t === 'n') n = true; if (x.loc && !(!x.loc.root.t && x.loc.root.o.size && ![...x.loc.root.o].every((y) => y.kind === 'out'))) told = true; x.a?.forEach(go); }; go(e); if (n && !told) add(fn, what + JSON.stringify(plain(e)), say); }
    for (const f of this.files) { if (!f.numbers) continue; const own = [...this.fns].filter((t) => t.fn.file === f && t.fn.body?.from !== undefined).map((t) => t.fn), saw = [...f.saw].sort((a, b) => a[0] - b[0]), over = [...this.heavy].filter((b) => b === f.term || own.some((x) => x.body === b));
      for (const [from, to] of f.numbers) { const fn = own.filter((x) => x.body.from <= from && x.body.to >= to).sort((a, b) => a.body.to - a.body.from - (b.body.to - b.body.from))[0], inside = over.some((b) => (fn ? b === fn.body || b.from <= from && b.to >= to : b === f.term)); if (!inside) { let lo = 0, hi = saw.length; while (lo < hi) { const m = (lo + hi) >> 1; if (saw[m][0] <= from) lo = m + 1; else hi = m; } let hit = false; for (let i = lo - 1; i >= 0 && i > lo - 40 && !hit; i--) hit = saw[i][1] >= to; if (hit) continue; }
        const line = f.text.slice(f.text.lastIndexOf('\n', from) + 1, (f.text.indexOf('\n', to) + 1 || f.text.length + 1) - 1).replace(/\s+/g, ' ').trim(); add(fn?.path ?? f.id, line, line.slice(0, 90)); } }
    this.paths = [...new Set([...this.files.map((f) => f.id), ...[...this.fns].map((t) => t.fn.path)])];
  }
}
/** Every name that is written down in a piece of a program. */
/** Every name that is looked at somewhere, as opposed to only being given a value. */
const uses = (t) => { const s = new Set(), go = (x) => { if (!Array.isArray(x)) return; if (x[0] === 'var') s.add(x[1]); else if (x[0] === 'same') s.add(x[1]); for (let i = (x[0] === 'let' || x[0] === 'def' || x[0] === 'set') && word(x[1]) ? 2 : 0; i < x.length; i++) go(x[i]); }; go(t); return s; };
const said = (b) => { if (!b.said) { const s = new Set(), go = (x) => { if (Array.isArray(x)) x.forEach(go); else if (S(x)) s.add(x); }; go(b); b.said = s; } return b.said; };
const locs = (e, into) => { if (e.loc) into.add(e.loc.root); e.a?.forEach((x) => locs(x, into)); };
/** How much there is to follow in a function. */
const heavy = (b) => { if (b.heavy === undefined) { let n = 0; const go = (x) => { if (Array.isArray(x)) { n++; x.forEach(go); } }; go(b); b.heavy = n; } return b.heavy; };
const ACTS = new Set('do block nop break continue expr let set change when unless cases while until for keys pairs loop count return throw try catches switch with def class classdo export import outer'.split(' '));
const KEEPS = new Set(['push', 'unshift', 'include', 'extend', 'insert', 'store', 'ensure', 'assign']);
const ANY = Symbol('without a type'), has = (e, k) => !!e[k] || !!e.a?.some((x) => has(x, k)), FULL = Symbol('too much to follow'), word = (p) => (S(p) ? p : p?.[0] === 'var' || p?.[0] === 'lit' && S(p[1]) ? p[1] : p?.[0] === 'param' || p?.[0] === 'item' ? word(p[1]) : null), key = (v) => (v?.e && 's' in v.e ? v.e.s : v?.e && 'n' in v.e ? v.e.n : null);
const method = (c, k) => { for (; c; c = c.base) { const m = c.methods?.get(k); if (m) return m; } return null; };
const leaves = (x) => x?.[0] === 'return' || x?.[0] === 'throw' || x?.[0] === 'block' && leaves(x[1]) || x?.[0] === 'do' && x[1].some(leaves);
const plain = (e) => (e.loc ? { loc: e.loc.root.name ?? 'x' } : e.a ? { ...e, a: e.a.map(plain) } : e);
/** The parts of a class that are only announced, in the order they are written. */
const fields = (t) => { const out = [], go = (x) => { if (!Array.isArray(x)) return; if (['do', 'block'].includes(x[0])) return x[0] === 'do' ? x[1].forEach(go) : go(x[1]); if (['let', 'set', 'nop', 'field', 'unknown'].includes(x[0])) { const n = word(x[x[0] === 'unknown' ? 2 : 1]); if (n && !out.includes(n)) out.push(n); } }; go(t[0] === 'classdo' ? t[3] : t[0] === 'class' ? ['do', t[3]] : t?.[1]?.[0]?.[3] ?? t[1]?.[3]); return out; };
const wrote = (text, d, f) => (text ?? '').slice(d.to, f.to);
