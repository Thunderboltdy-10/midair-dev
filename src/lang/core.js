// The one small language every other language is translated into.
//
// Terms are plain JSON: ['op', '*', ['var', 'price'], ['lit', 100]]. They can be run (here), which
// is how a translation is checked against the real language, and followed (facts.js), which is how
// midair finds out what stored data means. Nothing in here belongs to any particular language.
//
//   values      lit var self op and or else if get opt at at1 call new list map text fn put bump gather
//   statements  do let set when while until for keys pairs loop return break continue throw try def class expr
//   items       item spread entry same param rest method field

/** A question this form has no answer to: say so, never guess. */
export class Odd { constructor(why) { this.message = why; } }
export const odd = (why) => { throw new Odd(why); };
class Jump { constructor(kind, value) { this.kind = kind; this.value = value; } }
/** Something the program itself threw. */
export class Thrown { constructor(value) { this.value = value; } }

const N = (x) => typeof x === 'number', S = (x) => typeof x === 'string', B = (x) => typeof x === 'boolean', L = Array.isArray;
export const rec = (x) => x !== null && typeof x === 'object' && !L(x);
const alike = (x, y) => (B(x) && N(y) || N(x) && B(y) ? odd('1 or true?') : L(x) && L(y) ? x.length === y.length && x.every((v, i) => alike(v, y[i])) : x === y);
const nums = (f) => (x, y) => (N(x) && N(y) ? f(x, y) : odd('not numbers'));
const order = (f) => (x, y) => (N(x) && N(y) || S(x) && S(y) ? f(x, y) : odd('not comparable'));
const bits = (f) => nums((x, y) => (Number.isInteger(x) && Number.isInteger(y) ? f(x, y) : odd('not whole')));
const words = (x) => (S(x) ? x : N(x) ? String(x) : odd('not text'));
/** Every calculation midair can recognise. A language's own signs and functions are matched to these by trying them out. */
export const OPS = {
  '+': (x, y) => (N(x) && N(y) ? x + y : S(x) && S(y) ? x + y : odd('+')), '-': nums((x, y) => x - y), '*': nums((x, y) => x * y),
  '/': nums((x, y) => (y ? x / y : odd('/0'))), intdiv: nums((x, y) => (y ? Math.trunc(x / y) : odd('/0'))), floordiv: nums((x, y) => (y ? Math.floor(x / y) : odd('/0'))),
  '%': nums((x, y) => (y ? x % y : odd('/0'))), mod: nums((x, y) => (y ? x - y * Math.floor(x / y) : odd('/0'))), '**': nums((x, y) => x ** y),
  '==': (x, y) => (x !== null && y !== null && typeof x !== typeof y ? odd('==') : rec(x) || L(x) ? odd('same object?') : x === y), '!=': (x, y) => !OPS['=='](x, y),
  '<': order((x, y) => x < y), '>': order((x, y) => x > y), '<=': order((x, y) => x <= y), '>=': order((x, y) => x >= y), cmp: order((x, y) => (x < y ? -1 : x > y ? 1 : 0)),
  '&': bits((x, y) => x & y), '|': bits((x, y) => x | y), '^': bits((x, y) => x ^ y), '<<': bits((x, y) => (y >= 0 && y < 24 ? x << y : odd('<<'))), '>>': bits((x, y) => (y >= 0 && y < 32 ? x >> y : odd('>>'))),
  join2: (x, y) => words(x) + words(y), has: (x, y) => (L(y) ? y.some((v) => alike(v, x)) : S(y) && S(x) ? y.includes(x) : rec(y) && S(x) ? Object.hasOwn(y, x) : odd('has')),
  hasval: (x, y) => (L(y) ? y.some((v) => alike(v, x)) : odd('hasval')), haskey: (x, y) => (L(y) && N(x) ? x >= 0 && x < y.length : rec(y) && S(x) ? Object.hasOwn(y, x) : odd('haskey')),
  '!': (x) => !yes(x), span: (x, y) => (x !== null && !N(x) || y !== null && !N(y) ? odd('span') : new Span(x, y)), neg: (x) => (N(x) ? -x : odd('neg')), num: (x) => (N(x) ? x : S(x) && x.trim() !== '' && !Number.isNaN(+x) ? +x : odd('num')), '~': (x) => (N(x) && Number.isInteger(x) ? ~x : odd('~')), nothing: () => null,
  round: (x, d = 0) => { if (!N(x) || !N(d)) odd('round'); const k = 10 ** d, y = x * k; return Math.abs(Math.abs(y % 1) - 0.5) < 1e-9 ? odd('a half') : Math.round(y) / k; }, floor: (x) => (N(x) ? Math.floor(x) : odd('floor')), ceil: (x) => (N(x) ? Math.ceil(x) : odd('ceil')), trunc: (x) => (N(x) ? Math.trunc(x) : odd('trunc')),
  abs: (x) => (N(x) ? Math.abs(x) : odd('abs')), sqrt: (x) => (N(x) && x >= 0 ? Math.sqrt(x) : odd('sqrt')), sign: (x) => (N(x) ? Math.sign(x) : odd('sign')),
  min: (...a) => (a.length > 1 && a.every(N) ? Math.min(...a) : odd('min')), max: (...a) => (a.length > 1 && a.every(N) ? Math.max(...a) : odd('max')),
  least: (l) => (L(l) && l.length && (l.every(N) || l.every(S)) ? l.reduce((x, y) => (y < x ? y : x)) : odd('least')), most: (l) => (L(l) && l.length && (l.every(N) || l.every(S)) ? l.reduce((x, y) => (y > x ? y : x)) : odd('most')), total: (l) => (L(l) && l.every(N) ? l.reduce((x, y) => x + y, 0) : odd('total')),
  size: (x) => (S(x) || L(x) ? x.length : odd('size')), count: (x) => (S(x) || L(x) ? x.length : rec(x) ? Object.keys(x).length : odd('count')), str: (x) => words(x), int: (x) => Math.trunc(OPS.num(x)), fixed: (x, d = 0) => (N(x) && N(d) && d >= 0 && d < 20 ? x.toFixed(d) : odd('fixed')),
  upper: (x) => (S(x) ? x.toUpperCase() : odd('upper')), lower: (x) => (S(x) ? x.toLowerCase() : odd('lower')), trim: (x) => (S(x) ? x.trim() : odd('trim')), split: (x, y) => (S(x) && S(y) && y ? x.split(y) : odd('split')),
  join: (l, y) => (L(l) && S(y) && l.every((x) => S(x) || N(x)) ? l.join(y) : odd('join')), keys: (o) => (rec(o) ? Object.keys(o) : odd('keys')), values: (o) => (rec(o) ? Object.values(o) : odd('values')), pairs: (o) => (rec(o) ? Object.entries(o) : odd('pairs')),
  frompairs: (l) => (L(l) && l.every((p) => L(p) && p.length === 2 && (S(p[0]) || N(p[0]))) ? Object.fromEntries(l) : odd('frompairs')), unique: (l) => (L(l) && l.every((x) => N(x) || S(x)) ? [...new Set(l)] : odd('unique')),
  copy: (x) => (L(x) ? [...x] : rec(x) ? { ...x } : odd('copy')), sorted: (l) => (L(l) && l.every(N) ? [...l].sort((x, y) => x - y) : L(l) && l.every(S) ? [...l].sort() : odd('sorted')), reversed: (l) => (L(l) ? [...l].reverse() : odd('reversed')),
  starts: (x, y) => (S(x) && S(y) ? x.startsWith(y) : odd('starts')), ends: (x, y) => (S(x) && S(y) ? x.endsWith(y) : odd('ends')), place: (x, y) => (S(x) && S(y) ? x.indexOf(y) : L(x) && !rec(y) && !L(y) ? x.indexOf(y) : odd('place')), swap: (x, y, z) => (S(x) && S(y) && y && S(z) ? x.replaceAll(y, z) : odd('swap')), part: (x, y, z = null) => (L(x) || S(x) ? x.slice(N(y) ? y : 0, z ?? undefined) : odd('part')),
  isnum: (x) => N(x), islist: (x) => L(x), flat: (l) => (L(l) ? l.flat() : odd('flat')),
  concat: (x, y) => (L(x) && L(y) ? [...x, ...y] : odd('concat')), merge: (x, y) => (rec(x) && rec(y) ? { ...x, ...y } : odd('merge')), range: (x, y) => (N(x) && N(y) && y - x < 1e4 ? Array.from({ length: Math.max(0, y - x) }, (_, i) => x + i) : odd('range')), upto: (x) => OPS.range(0, x), through: (x, y) => OPS.range(x, N(y) ? y + 1 : y), first: (l) => (L(l) && l.length ? l[0] : odd('first')), last: (l) => (L(l) && l.length ? l.at(-1) : odd('last')),
};
/** Calculations that change what they are given. */
export const DEEDS = {
  push: (l, ...x) => (L(l) && x.length ? void l.push(...x) : odd('push')), unshift: (l, ...x) => (L(l) && x.length ? void l.unshift(...x) : odd('unshift')), extend: (l, m) => (L(l) && L(m) ? void l.push(...m) : odd('extend')), pop: (l) => (L(l) && l.length ? l.pop() : odd('pop')), shift: (l) => (L(l) && l.length ? l.shift() : odd('shift')),
  assign: (o, p) => (rec(o) && rec(p) ? void Object.assign(o, p) : odd('assign')), drop: (o, k) => (rec(o) && S(k) && Object.hasOwn(o, k) ? void delete o[k] : odd('drop')), insert: (l, i, x) => (L(l) && N(i) && i >= 0 && i <= l.length && x !== undefined ? void l.splice(i, 0, x) : odd('insert')), clear: (l) => (L(l) ? void (l.length = 0) : rec(l) ? void Object.keys(l).forEach((k) => delete l[k]) : odd('clear')),
  ensure: (o, k, d = null) => (rec(o) && (S(k) || N(k)) ? (Object.hasOwn(o, k) ? o[k] : (o[k] = d)) : odd('ensure')),
  include: (l, x) => (L(l) && x !== undefined ? void (l.includes(x) || l.push(x)) : odd('include')), remove: (l, x) => { const i = L(l) ? l.indexOf(x) : -1; return i < 0 ? odd('remove') : void l.splice(i, 1); },
  sort: (l) => { const x = OPS.sorted(l); l.splice(0, l.length, ...x); return l; }, flip: (l) => (L(l) ? l.reverse() : odd('flip')),
  store: (o, k, v) => (rec(o) && (S(k) || N(k)) && v !== undefined ? void (o[k] = v) : odd('store')), fetch: (o, k, d = null) => (rec(o) && (S(k) || N(k)) ? (Object.hasOwn(o, k) ? o[k] : d) : odd('fetch')),
};
/** Calculations that take a function. */
const SUBS = {
  mapped: (r, l, f) => (L(l) ? l.map((x) => r(f, [x])) : odd('mapped')), kept: (r, l, f) => (L(l) ? l.filter((x) => yes(r(f, [x]))) : odd('kept')), each: (r, l, f) => (L(l) ? void l.forEach((x) => r(f, [x])) : odd('each')),
  spreadmap: (r, l, f) => (L(l) ? l.flatMap((x) => { const y = r(f, [x]); return y !== null && typeof y === 'object' && !L(y) ? odd('spreadmap') : y; }) : odd('spreadmap')),
  ordered: (r, l, f) => (L(l) && l.length > 1 ? [...l].sort((x, y) => { const a = r(f, [x, y]), b = r(f, [y, x]); return N(a) && N(b) && Math.sign(a) === -Math.sign(b) ? a : odd('no order'); }) : odd('ordered')), arrange: (r, l, f) => { const x = SUBS.ordered(r, l, f); l.splice(0, l.length, ...x); return l; },
  ranked: (r, l, f) => (L(l) && l.length > 1 ? l.map((x) => [r(f, [x]), x]).sort(([x], [y]) => OPS.cmp(x, y)).map(([, x]) => x) : odd('ranked')), rank: (r, l, f) => { const x = SUBS.ranked(r, l, f); l.splice(0, l.length, ...x); return null; },
  fold: (r, l, f, z) => (L(l) && z !== undefined ? l.reduce((a, x) => r(f, [a, x]), z) : odd('fold')), found: (r, l, f) => (L(l) ? l.find((x) => yes(r(f, [x]))) ?? null : odd('found')), any: (r, l, f) => (L(l) ? l.some((x) => yes(r(f, [x]))) : odd('any')), all: (r, l, f) => (L(l) ? l.every((x) => yes(r(f, [x]))) : odd('all')),
};
export const CALLS = SUBS;
/** Which other things count as true differs per language, and is found out like everything else. */
const sort = (x) => (x === null ? 'none' : N(x) ? (x ? 'number' : 'zero') : S(x) ? (x ? 'text' : 'no text') : L(x) ? (x.length ? 'list' : 'empty list') : Object.keys(x).length ? 'thing' : 'empty thing');
let truth = {}; const yes = (x) => (B(x) ? x : truth[sort(x)] ?? odd('neither true nor false'));

/** A value that is still to come: nothing can be done with it but wait. */
export class Later { constructor(value) { this.value = value; } }
class Span { constructor(a, b) { this.a = a; this.b = b; } }
export class Fn { constructor(run, name) { this.run = run; this.name = name; } }
/** A value of which only one thing is known: it was worked out from these, without changing anything. */
export const SOME = { some: true };
export class Kind { constructor(name, base, methods, fields) { this.name = name; this.base = base; this.methods = methods; this.fields = fields; this.own = new Map(); } find(k) { return this.methods.get(k) ?? this.base?.find(k); } }
/** What going through a map gives: this differs per language, and is found by trying. */
const OVER = { keys: Object.keys, values: Object.values, pairs: Object.entries };
const KIND = new WeakMap(), word = (x) => (S(x) ? x : x[0] === 'var' || x[0] === 'lit' && S(x[1]) ? x[1] : odd('not a name'));

/** A name that is about to get its value: whether it can be used already differs per language. */
const SOON = { soon: true }, names = (p) => (S(p) ? [p] : p[0] === 'var' ? [p[1]] : p[0] === 'entry' ? names(p[2]) : p[0] === 'list' || p[0] === 'map' ? p[1].flatMap(names) : ['param', 'item', 'same', 'rest', 'spread'].includes(p[0]) ? names(p[1]) : []);

class Scope {
  constructor(up, fn = false) { this.up = up; this.fn = fn; this.vars = new Map(); }
  find(n) { for (let s = this; s; s = s.up) if (s.vars.has(n)) return s; return null; }
  get(n) { const s = this.find(n), v = s ? s.vars.get(n) : odd('unknown name ' + n); return v === SOON ? odd('not there yet ' + n) : v; }
  home() { let s = this; while (s.up && !s.fn) s = s.up; return s; }
  set(n, v) { if (this.outer?.has(n)) { let s = this; while (s.up) s = s.up; s.vars.set(n, v); return; } (this.find(n) ?? this.home()).vars.set(n, v); }
}

/** Runs terms. `rules` holds the few habits that differ per language and are found by experiment, such as whether a function may set an outer name. */
export class Machine {
  constructor(vars = {}, rules = {}, fuel = 20000) { this.top = new Scope(null, true); this.rules = rules; truth = rules.truth ?? {}; this.fuel = fuel; this.self = null; for (const k in vars) this.top.vars.set(k, vars[k]); }
  call(f, args) { if (f instanceof Kind) return this.make(f, args); if (!(f instanceof Fn)) odd('not a function'); return f.run(this.bind(f, args), null); }
  bind(f, args) { if (args.named) { if (!f.params) odd('names of arguments'); const a = [...args]; for (const n in args.named) { const i = f.params.indexOf(n); if (i < 0 || a[i] !== undefined) odd('no such argument'); a[i] = args.named[n]; } args = a; } return args; }
  /** A method, on the thing it belongs to: which some languages pass as the first argument. */
  on(m, args, o) { return m.selfish ? m.run(this.bind(m, [o, ...args]), null) : m.run(this.bind(m, args), o); }
  make(k, args) { const o = {}; KIND.set(o, k); const init = (c) => { if (!c) return; init(c.base); for (const [n, e, s] of c.fields) o[n] = this.ev(e, s, o); }; init(k); for (const n of [this.rules.ctor, 'constructor']) { const m = k.find(n); if (m) { this.on(m, args, o); break; } } return o; }
  list(items, s, self) { const out = []; for (const x of items) if (x[0] === 'spread') { const v = this.ev(x[1], s, self); if (!L(v)) odd('spread'); out.push(...v); } else if (x[0] === 'named') (out.named ??= {})[x[1]] = this.ev(x[2], s, self); else out.push(this.ev(x[0] === 'item' ? x[1] : x, s, self)); return out; }
  fn(name, params, body, s, self0, flags = {}) {
    params = params.map((p) => (p[0] === 'var' ? ['param', p[1]] : p[0] === 'item' ? ['param', p[1]] : p[0] === 'spread' ? ['rest', p[1]] : p));
    const early = params.map((p) => (p[3] === 'early' ? this.ev(p[2], s, self0) : undefined)); const f = new Fn((args, self) => {
      if (flags.strict && args.length > params.length && !params.some((p) => p[0] === 'rest')) odd('too many arguments');
      const t = new Scope(s, true); t.out = []; if (name && flags.named) t.vars.set(name, f); for (const p of params) if (p[0] === 'param' && !S(p[1]) && p[1][0] !== 'var') for (const n of names(p)) t.vars.set(n, SOON); let i = 0; if (flags.selfish) { t.vars.set(params[0][1], self); i = 1; } const p0 = i;
      for (; i < params.length; i++) { const p = params[i], v = args[i - p0]; if (p[0] === 'rest') this.write(p[1], args.slice(i - p0), t, self, true); else if (p[0] === 'param') this.write(p[1], v !== undefined ? v : p[3] === 'early' ? early[i] : p[2] ? this.ev(p[2], t, self) : flags.strict ? odd('missing argument') : null, t, self, true); else odd('parameter ' + p[0]); }
      const me = flags.arrow ? self0 : self;
      if (flags.value) return this.ev(body, t, me);
      try { this.ex(body, t, me); } catch (e) { if (e instanceof Jump && e.kind === 'return') return flags.gen || t.out.length ? t.out : e.value; throw e; } return flags.gen || t.out.length ? t.out : null;
    }, name); f.params = params.map((p) => (S(p[1]) ? p[1] : p[1][0] === 'var' ? p[1][1] : null)); f.arity = params.filter((p) => p[0] === 'param' && !p[2]).length - (flags.selfish ? 1 : 0); return f;
  }
  key(k, s, self) { return S(k) ? k : (k = this.ev(k, s, self), S(k) || N(k) ? k : odd('key')); }
  /** `soft`: what is not there is nothing, instead of an error. */
  read(o, k, self, soft) { if (soft && o !== null) { try { return this.read(o, k, self); } catch (e) { if (e instanceof Odd && (S(k) || N(k))) return null; throw e; } } if (o === null || o === undefined) odd('nothing there'); if (k instanceof Span) return L(o) || S(o) ? o.slice(k.a ?? 0, k.b ?? undefined) : odd('part of what?'); if (o instanceof Later) odd('not here yet'); if (rec(o) && !(o instanceof Fn) && !(o instanceof Kind)) { if (Object.hasOwn(o, k)) return o[k]; const m = KIND.get(o)?.find(k); if (m?.getter) return this.on(m, [], o); if (m) return Object.assign(new Fn((a) => this.on(m, a, o), k), { params: m.selfish ? m.params.slice(1) : m.params }); return odd('no ' + k); } if (o instanceof Kind && o.own.has(k)) return o.own.get(k); if (L(o) && N(k)) return Number.isInteger(k) && k >= 0 && k < o.length ? o[k] : this.rules.wrap && k < 0 && -k <= o.length ? o.at(k) : odd('out of range'); if (S(o) && N(k) && Number.isInteger(k) && k >= 0 && k < o.length) return o[k]; return odd('no ' + k); }
  /** Puts a value into a place. `own`: a name is made here (true), or in the function around it ('home'), instead of looked up outwards. */
  write(p, v, s, self, own) {
    if (S(p)) p = ['var', p]; if (p[0] === 'var') return own === true ? void s.vars.set(p[1], v) : own === 'home' && !s.home().outer?.has(p[1]) ? void s.home().vars.set(p[1], v) : own === 'home' ? s.home().set(p[1], v) : s.set(p[1], v); if (p[0] === 'own') return void s.home().vars.set(p[1], v);
    if (p[0] === 'get' || p[0] === 'at' || p[0] === 'at1') { const o = this.ev(p[1], s, self); let k = p[0] === 'get' ? p[2] : this.ev(p[2], s, self); if (p[0] === 'at1' && L(o)) k -= 1; if (rec(o) && !L(o) && !Object.hasOwn(o, k)) { const m = KIND.get(o)?.find('=' + k); if (m) return void this.on(m, [v], o); if (KIND.get(o)?.find(k)?.getter) odd('cannot store there'); } if (L(o) ? Number.isInteger(k) && k >= 0 && k <= o.length : rec(o) && S(k)) { o[k] = v; return; } odd('cannot store there'); }
    if (p[0] === 'list') { if (!L(v)) odd('cannot unpack'); p[1].forEach((q, i) => { if (q[0] === 'spread') this.write(q[1], v.slice(i), s, self, own); else this.write(q[0] === 'item' ? q[1] : q, v[i] ?? odd('too few'), s, self, own); }); return; }
    if (p[0] === 'map') { if (N(v) || B(v)) v = {}; if (!rec(v)) odd('cannot unpack'); for (const q of p[1]) { if (q[0] === 'same' || q[0] === 'var') this.write(q[1], v[q[1]] ?? null, s, self, own); else if (q[0] === 'entry') this.write(q[2], v[this.key(q[1], s, self)] ?? null, s, self, own); else if (q[0] === 'param') this.write(q[1], v[word(q[1])] ?? this.ev(q[2], s, self), s, self, own); else if (q[0] === 'spread' || q[0] === 'rest') { const had = p[1].map((x) => (S(x[1]) ? x[1] : x[1]?.[1])); this.write(q[1], Object.fromEntries(Object.entries(v).filter(([k]) => !had.includes(k))), s, self, own); } else odd('cannot unpack ' + q[0]); } return; }
    odd('not a place: ' + p[0]);
  }
  ev(e, s, self) {
    if (--this.fuel < 0) odd('too long'); const v = (i) => this.ev(e[i], s, self);
    switch (e[0]) {
      case 'lit': return e[1] !== null && typeof e[1] === 'object' ? structuredClone(e[1]) : e[1]; case 'var': return s.get(e[1]); case 'self': return self ?? null;
      case 'op': { const f = OPS[e[1]]; if (f) return f(...e.slice(2).map((_, i) => v(i + 2))); const d = DEEDS[e[1]]; if (d) return d(...e.slice(2).map((_, i) => v(i + 2))) ?? null; const g = SUBS[e[1]]; if (g) return g((h, a) => this.call(h, a), ...e.slice(2).map((_, i) => v(i + 2))) ?? null; return odd('unknown calculation ' + e[1]); }
      case 'and': { const x = v(1); return yes(x) ? v(2) : x; } case 'or': { const x = v(1); return yes(x) ? x : v(2); } case 'else': return v(1) ?? v(2); case 'if': return yes(v(1)) ? v(2) : v(3);
      case 'get': return this.read(v(1), e[2], self, e[3]); case 'opt': { const o = v(1); return o === null ? null : this.read(o, S(e[2]) ? e[2] : v(2), self, true); } case 'at': return this.read(v(1), v(2), self, e[3]); case 'at1': { const o = v(1), k = v(2); return this.read(o, L(o) && N(k) ? k - 1 : k, self, e[3]); }
      case 'call': { if (e[1]?.[0] === 'get' && e[1][1]?.[0] !== undefined) { const o = this.ev(e[1][1], s, self), f = this.read(o, e[1][2], self, e[1][3]), a = this.list(e[2], s, self); return f instanceof Fn && Object.hasOwn(o, e[1][2]) ? f.run(this.bind(f, a), o) : this.call(f, a); } const f = v(1); return this.call(f, this.list(e[2], s, self)); } case 'new': { const f = v(1); return f instanceof Kind ? this.make(f, this.list(e[2], s, self)) : odd('not a class'); }
      case 'list': return this.list(e[1], s, self); case 'text': return e[1].filter((x) => x[0] !== 'nop').map((x) => { const t = this.ev(x[0] === 'item' ? x[1] : x, s, self); return S(t) || N(t) ? String(t) : odd('text'); }).join('');
      case 'map': { const o = {}; for (const x of e[1]) if (x[0] === 'entry') o[this.key(x[1], s, self)] = this.ev(x[2], s, self); else if (x[0] === 'same') o[x[1]] = s.get(x[1]); else if (x[0] === 'spread') { const y = this.ev(x[1], s, self); if (!rec(y)) odd('spread'); Object.assign(o, y); } else if (x[0] === 'method' && (x[4]?.getter || x[4]?.setter)) { const f = this.fn(x[1], x[2], x[3], s, self, x[4]), was = Object.getOwnPropertyDescriptor(o, x[1]); Object.defineProperty(o, x[1], { enumerable: true, configurable: true, get: x[4].getter ? () => this.on(f, [], o) : was?.get ?? (() => null), set: x[4].setter ? (v) => void this.on(f, [v], o) : was?.set ?? (() => odd('cannot store there')) }); } else if (x[0] === 'method') o[x[1]] = this.fn(x[1], x[2], x[3], s, self, x[4]); else odd('map ' + x[0]); return o; }
      case 'fn': return this.fn(e[1], e[2], e[3], s, self, e[4]); case 'put': { const x = v(2); this.write(e[1], x, s, self); return x; }
      case 'bump': { const x = v(1), y = OPS[e[2]](x, v(3)); this.write(e[1], y, s, self); return e[4] === 'after' ? x : y; }
      case 'gather': case 'gathermap': { const out = [], go = (i, t) => { if (i === e[2].length) { out.push(e[0] === 'gather' ? this.ev(e[1], t, self) : [this.key(e[1][1], t, self), this.ev(e[1][2], t, self)]); return; } const c = e[2][i]; if (c[0] === 'only') { if (yes(this.ev(c[1], t, self))) go(i + 1, t); return; } if (c[0] !== 'each') odd('gather'); const l = this.ev(c[2], t, self), o = L(l) || S(l) ? [...l] : rec(l) && this.rules.over ? OVER[this.rules.over](l) : odd('gather'); for (const x of o) { const u = new Scope(t); this.write(c[1], x, u, self, true); go(i + 1, u); } }; go(0, s); return e[0] === 'gather' ? out : Object.fromEntries(out); }
      case 'yield': { const x = e[1] ? this.ev(e[1], s, self) : null; let f = s; while (f && !f.out) f = f.up; if (!f) odd('yield'); f.out.push(x); return null; }
      case 'wait': { const x = v(1); return x instanceof Later ? x.value : x; } case 'both': v(1); return v(2); case 'some': for (let i = 1; i < e.length; i++) v(i); return SOME;
    } return odd('unknown ' + e[0]);
  }
  body(b, s, self) { try { this.ex(b, new Scope(s), self); } catch (j) { if (!(j instanceof Jump) || j.kind === 'return') throw j; return j.kind === 'break'; } return false; }
  ex(e, s, self) {
    if (--this.fuel < 0) odd('too long');
    switch (e[0]) {
      case 'do': { const up = (x) => x[0] === 'def' && !x[2].some((p) => p[3] === 'early'); for (const x of e[1]) if (up(x)) this.ex(x, s, self); for (const x of e[1]) if (!up(x)) this.ex(x, s, self); return; } case 'block': return this.ex(e[1], new Scope(s), self);
      case 'nop': return; case 'outer': { const h = s.home(); h.outer ??= new Set(); for (const x of e[1]) h.outer.add(word(x[0] === 'item' || x[0] === 'param' ? x[1] : x)); return; } case 'expr': this.ev(e[1], s, self); return; case 'let': { const v = e[2] ? this.ev(e[2], s, self) : null; this.write(e[1], v, s, self, true); return; } case 'set': return this.write(e[1], this.ev(e[2], s, self), s, self, e[3]); case 'change': return this.write(e[1], (OPS[e[2]] ?? odd(e[2]))(this.ev(e[1], s, self), this.ev(e[3], s, self)), s, self, e[4]);
      case 'when': if (yes(this.ev(e[1], s, self))) this.ex(e[2], new Scope(s), self); else if (e[3]) this.ex(e[3], new Scope(s), self); return; case 'unless': if (!yes(this.ev(e[1], s, self))) this.ex(e[2], new Scope(s), self); return;
      case 'cases': for (const c of e[1]) if (c[0] === 'otherwise' || yes(this.ev(c[1], s, self))) return this.ex(c.at(-1), new Scope(s), self); return;
      case 'while': while (yes(this.ev(e[1], s, self))) if (this.body(e[2], s, self)) break; return; case 'until': do { if (this.body(e[2], s, self)) break; } while (yes(this.ev(e[1], s, self)) === (e[3] !== 'stop')); return;
      case 'for': case 'keys': case 'pairs': { const c = this.ev(e[2], s, self); let l; if (e[0] === 'for') l = L(c) ? c : S(c) ? [...c] : rec(c) && this.rules.over ? OVER[this.rules.over](c) : odd('for'); else if (e[0] === 'keys') l = rec(c) ? Object.keys(c) : L(c) || S(c) ? [...c].map((_, i) => String(i)) : odd('keys'); else l = rec(c) ? Object.entries(c) : L(c) ? c.map((x, i) => [i + (this.rules.one ? 1 : 0), x]) : odd('pairs'); const own = e[4] === 'leak' ? 'home' : true; for (const x of l) { const t = new Scope(s); if (e[0] === 'pairs') { this.write(e[1][0], x[0], t, self, own); this.write(e[1][1], x[1], t, self, own); } else this.write(e[1], x, t, self, own); if (this.body(e[3], t, self)) break; } return; }
      case 'loop': { const t = new Scope(s); if (e[1]) this.st(e[1], t, self); while (!e[2] || yes(this.ev(e[2], t, self))) { if (this.body(e[4], t, self)) break; if (e[3]) this.st(e[3], t, self); } return; } case 'count': { const t = new Scope(s), to = this.ev(e[3], s, self); for (let i = this.ev(e[2], s, self); i <= to; i++) { t.vars.set(e[1], i); if (this.body(e[4], t, self)) break; } return; }
      case 'return': throw new Jump('return', e[1] ? this.ev(e[1], s, self) : null); case 'break': throw new Jump('break'); case 'continue': throw new Jump('continue'); case 'throw': throw new Thrown(e[1] ? this.ev(e[1], s, self) : null);
      case 'try': try { this.ex(e[1], s, self); } catch (x) { if (!(x instanceof Thrown) || !e[3]) throw x; const t = new Scope(s); if (e[2]) this.write(e[2], x.value, t, self, true); this.ex(e[3], t, self); } finally { if (e[4]) this.ex(e[4], s, self); } return;
      case 'switch': { const v = this.ev(e[1], s, self), t = new Scope(s); let k = e[2].findIndex((c) => c[0] === 'case' && OPS['=='](v, this.ev(c[1], t, self))); if (k < 0) k = e[2].findIndex((c) => c[0] === 'otherwise'); if (k < 0) return; try { for (const c of e[2].slice(k)) this.ex(c.at(-1), t, self); } catch (j) { if (!(j instanceof Jump) || j.kind !== 'break') throw j; } return; }
      case 'catches': { let done = false; const f = e[2].find((c) => c[0] === 'finally'); try { this.ex(e[1], s, self); done = true; } catch (x) { if (!(x instanceof Thrown)) throw x; const c = e[2].find((c) => { if (c[0] !== 'catch') return false; const k = c[3]?.[0] === 'as' ? c[3][1] : c[3]; if (!k) return true; const v = this.ev(k, s, self), a = L(v) ? v : [v]; return a.some((y) => (y instanceof Kind ? KIND.get(x.value) === y : odd('catch'))); }); if (!c) throw x; const t = new Scope(s), n = c[1] ?? (c[3]?.[0] === 'as' ? c[3][2] : null); if (n) this.write(n, x.value, t, self, true); this.ex(c[2], t, self); } finally { if (done) { const o = e[2].find((c) => c[0] === 'otherwise'); if (o) this.ex(o[1], s, self); } if (f) this.ex(f[1], s, self); } return; }
      case 'def': (e[4]?.home ? s.home() : s).vars.set(word(e[1]), Object.assign(this.fn(word(e[1]), e[2], e[3], s, self, e[4]), { own: true })); return;
      case 'with': { const t = new Scope(s); for (const x of e[1]) { const v = this.ev(x[0] === 'item' || x[0] === 'as' ? x[1] : x, s, self); if (!rec(v) || v.held === undefined) odd('with'); if (x[0] === 'as') this.write(x[2], v.held ?? null, s, self, 'home'); } this.ex(e[2], t, self); return; }
      case 'deco': { const l = e[1].map((x) => this.ev(x[0] === 'item' ? x[1] : x, s, self)), d = made(e[2]); if (!d) odd('nothing to wrap'); this.ex(e[2], s, self); const b = s.home().vars.has(d) ? s.home() : s; let v = b.vars.get(d); for (const f of l.reverse()) v = this.call(f, [v]); b.vars.set(d, v && v.own === undefined && v instanceof Fn ? Object.assign(v, { own: true }) : v); return; }
      case 'classdo': { const t = new Scope(s, true), k = new Kind(word(e[1]), e[2] ? this.ev(e[2], s, self) : null, new Map(), []); if (e[2] && !(k.base instanceof Kind)) odd('not a class'); this.ex(e[3], t, self); for (const [n, x] of t.vars) if (x instanceof Fn && x.own !== undefined) { x.selfish = true; k.methods.set(n, x); } else k.fields.push([n, ['lit', x], s]); s.home().vars.set(word(e[1]), k); return; }
      case 'class': { const k = new Kind(word(e[1]), e[2] ? this.ev(e[2], s, self) : null, new Map(), []); if (e[2] && !(k.base instanceof Kind)) odd('not a class'); s.vars.set(k.name, k); for (const x of e[3]) if (x[0] === 'method' && x[4]?.static) { const f = this.fn(x[1], x[2], x[3], s, self, x[4]); k.own.set(x[1], Object.assign(new Fn((a) => f.run(a, k), x[1]), { params: f.params })); } else if (x[0] === 'field' && x[3]?.static) k.own.set(x[1], this.ev(x[2], s, k)); else if (x[0] === 'method') k.methods.set((x[4]?.setter ? '=' : '') + x[1], Object.assign(this.fn(x[1], x[2], x[3], s, self, x[4]), x[4]?.getter ? { getter: true } : {})); else if (x[0] === 'field') k.fields.push([x[1], x[2] ?? ['lit', null], s]); else if (x[0] !== 'nop') odd('class ' + x[0]); s.vars.set(k.name, k); return; }
    } return this.ev(e, s, self);
  }
  st(e, s, self) { return this.ex(e, s, self); }
}

/** A value written down the same way for every language. A function is shown by what it does. */
export function shown(v, call, d = 0) {
  if (v === undefined || v === null) return null; if (N(v)) return Number.isFinite(v) ? +v.toPrecision(10) + 0 : String(v); if (S(v) || B(v)) return v; if (d > 5) return '…';
  if (L(v)) return v.map((x) => shown(x, call, d + 1)); if (v instanceof Kind) return { '#': 'class' };
  if (v instanceof Fn) return { '#': 'fn', does: d ? [] : [[], [5], [5, 7]].map((a) => { try { return [shown(call(v, a), call, d + 1)]; } catch (e) { if (e instanceof Jump || e instanceof Thrown) return null; if (e instanceof Odd) return null; throw e; } }) };
  return Object.fromEntries(Object.keys(v).sort().map((k) => [k, shown(v[k], call, d + 1)]));
}
/** The name a piece of a program gives to the function or class it makes. */
export const made = (t) => (['def', 'class', 'classdo'].includes(t?.[0]) ? word(t[1]) : t?.[0] === 'block' ? made(t[1]) : t?.[0] === 'do' && t[1].length === 1 ? made(t[1][0]) : null);
