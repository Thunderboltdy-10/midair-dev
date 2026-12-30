// Types as data. A map says what a type looks like instead of what it was called in the
// source, so `(a: Partial<B>) => C[]` and `(a: Readonly<Partial<B>>) => Array<C>` are the same.
//
//   'string'            string, number, boolean, bigint, symbol, null, undefined, void, never, object, any, unknown
//   {l:v}               exactly this value          {u:[…]}   one of these       {n:[…]}  all of these at once
//   {a:t}               list                        {t:[…]}   fixed list
//   {r:'id', g:[…]}     something with a name: a shape of this program, or 'lib:Map'
//   {o:{k:[t,opt]},i:t} fields, and what any other key holds
//   {f:[[t,opt,rest]…], y:t}  a function            {e:'id', v:{A:0}}  members of an enum
//   {p:'T'}             a type parameter            {x:'…'}   anything else, as text

const str = (t) => (typeof t === 'string' ? t : JSON.stringify(t));
const LIB = { Map: ['ReadonlyMap'], Set: ['ReadonlySet'], Promise: ['PromiseLike'], Array: ['ReadonlyArray', 'Iterable', 'ArrayLike'] };
export const isTree = (t) => typeof t === 'object' || /^(string|number|boolean|bigint|symbol|null|undefined|void|never|object|any|unknown)$/.test(t);
export const maybe = (t) => t === 'undefined' || t === 'void' || t === 'any' || t === 'unknown' || !!t.u?.some(maybe);
/** Does this type hold `test` anywhere inside, without looking through names? */
export function has(t, test) { return !!test(t) || typeof t === 'object' && [...(t.u ?? t.n ?? t.t ?? []), ...(t.a ? [t.a] : []), ...(t.g ?? []), ...(t.i ? [t.i] : []), ...Object.values(t.o ?? {}).map((x) => x[0])].some((x) => has(x, test)); }

/**
 * Can every value of type `a` (old) be used where `b` (new) is wanted? Only code of the new version will use it.
 * @param {{A?: object, B?: object, code?: boolean, any?: boolean}} cx shapes of the old and the new program. `code`: functions
 *   inside data belong to the program and change with it. `any` is set if the answer rests on a type the old program left open.
 */
export function fits(a, b, cx = {}, seen = new Set()) {
  if (a === b || b === 'any' || b === 'unknown' || a === 'never') return true;
  if (a === 'any' || a === 'unknown') { cx.any = true; return a === 'any'; }
  const sa = str(a), sb = str(b); if (sa === sb) return true;
  const key = sa + '\n' + sb; if (seen.has(key)) return true; seen.add(key);
  const go = (x, y) => fits(x, y, cx, seen);
  if (a.u) return a.u.every((x) => go(x, b));
  if (a === 'boolean' && b.u) return b.u.includes('boolean') || [true, false].every((l) => b.u.some((y) => y.l === l));
  if (a.v && (b.v || b.u)) { // members of an enum are the same if the name and the value are
    const l = [b, ...(b.u ?? [])].filter((y) => y.e === a.e && y.v), v = Object.assign({}, ...l.map((y) => y.v)); if (l.length && (cx.enums?.[a.e] || Object.keys(a.v).every((k) => v[k] === a.v[k]))) { if (cx.enums?.[a.e]) cx.enum = true; return true; }
    return !!b.u && b.u.some((y) => !y.v && go(a, y));
  }
  if (b.u) return b.u.some((y) => go(a, y));
  if (b.n) return b.n.every((y) => go(a, y));
  if (a.n) return a.n.some((x) => go(x, b));
  if (a.v) return Object.values(a.v).every((l) => typeof l === b);
  if ('l' in Object(a)) return typeof a.l === b || typeof b === 'object' && 'l' in b && a.l === b.l;
  if (a === 'undefined' || a === 'void') return b === 'undefined' || b === 'void';
  if (b === 'object') return typeof a === 'object' && !a.x && !a.p;
  if (typeof a === 'string' || typeof b === 'string') return b === 'string' && !!a.x?.startsWith('`');
  if (a.x || b.x) cx.vague = true;
  if (a.p && b.p) return true;
  if (a.f && b.f) return !!cx.code || callFits(a, b, cx, seen);
  if (a.a && b.a) return go(a.a, b.a);
  if (a.t && b.a) return a.t.every((x) => go(x, b.a));
  if (a.t && b.t) return a.t.length === b.t.length && a.t.every((x, i) => go(x, b.t[i]));
  const lib = (r) => (r?.startsWith('lib:') ? r.slice(4) : null), an = a.a || a.t ? 'Array' : lib(a.r), ag = a.a ? [a.a] : a.t ? [{ u: a.t }] : a.g ?? [];
  if (b.r && an && !an.startsWith('Weak')) { const bn = lib(b.r); return !!bn && (an === bn || !!LIB[an]?.includes(bn)) && ag.length === (b.g ?? []).length && ag.every((x, i) => go(x, b.g[i])); }
  if (a.r === b.r && /^lib:Weak(Map|Set)$/.test(a.r)) return a.r === 'lib:WeakSet' || !a.g?.[1] || !b.g?.[1] || go(a.g[1], b.g[1]); // nobody can list the keys
  if (a.r && a.r === b.r) return (a.g ?? []).length !== (b.g ?? []).length || (a.g ?? []).every((x, i) => go(x, b.g[i])); // its own fields are compared on their own
  const fa = open(a, cx.A), fb = open(b, cx.B); if (!fa || !fb) return false;
  for (const [k, [t, opt]] of Object.entries(fb.o)) {
    const o = Object.hasOwn(fa.o, k) ? fa.o[k] : null; // `toString` is a name like any other
    if (!o) { if (!opt && !maybe(t) && !fa.also?.includes(k)) return false; } else if (o[1] && !opt && !maybe(t) || !go(o[0], t)) return false;
  }
  return !fb.i || (fa.i ? go(fa.i, fb.i) : Object.values(fa.o).every(([t]) => go(t, fb.i)));
}
/** The fields behind a type, looking a name up. */
function open(t, shapes) {
  if (t.o) return t; const s = t.r && shapes?.[t.r]; if (!s) return null;
  return { o: Object.fromEntries(Object.entries(s.fields).map(([k, f]) => [k, [f.is ?? f.type, f.optional]])), also: s.also };
}
function callFits(a, b, cx, seen) {
  const back = { ...cx, A: cx.B, B: cx.A };
  for (let i = 0; i < b.f.length; i++) {
    const p = b.f[i], q = a.f[i] ?? (a.f.at(-1)?.[2] ? a.f.at(-1) : null); // what is passed now, what the old function takes
    if (q && !fits(p[0], q[0], back, new Set(seen))) return false;
  }
  return a.f.slice(b.f.length).every((q) => q[1] || q[2]) && (b.y === 'void' || fits(a.y, b.y, cx, seen));
}
