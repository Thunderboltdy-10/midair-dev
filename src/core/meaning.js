// Has stored data changed its meaning? (euros to cents, seconds to milliseconds, ...)
//
// The type stays `number`, so nothing else would notice. What gives it away is the code
// around the value. For every place that stores a value, an adapter reports facts:
//   type      'n' number, 's' string, 'b' yes/no
//   writes    how values get there       [{ e: price * 100, at: 'addItem' }]
//   reads     what is done with them     [{ e: '€' + (□ / 100), at: 'show' }]
//   at        where the value lives, so it can be converted; null if it cannot be
//   transient a local variable: values pass through it but are never kept
//   outside   values also arrive from outside the program (JSON, network)
//
// If only the reads changed, stored values are still what a fresh program would have stored:
// nothing to convert. If both changed, we look for a conversion under which the new program
// does exactly what the old one did. Finding one that also makes the readers agree is strong
// evidence, and it is applied. Finding none means only the author can know, and the release
// waits for them.
//
// Expressions are plain JSON so any language can produce them:
//   {n:5} {s:'€'} {loc:'app#Item.price'} {in:'name', t?:'s'} {hole:1} {op:'*', a:[…]} {op:'call:f', a:[…], t?:'n'}
// A write may carry `g`, a fingerprint of the conditions around it; a read may be `soft`:
// the value leaves the program untouched, which says nothing about what it means. A write is
// `open` when it stands for callers that may or may not exist, next to ones that do.

const UNITS = /[€$£¥¢%°]|\b(?:eur|euros?|usd|dollars?|cents?|gbp|pounds?|pence|ms|millis(?:econds)?|secs?|seconds?|mins?|minutes?|hrs?|hours?|days?|weeks?|months?|years?|kg|kilos?|grams?|lbs?|oz|km|miles?|meters?|metres?|cm|mm|ft|feet|inch(?:es)?|celsius|fahrenheit|kelvin|bytes?|kb|mb|gb|bits?|percent)\b/gi;
const ROUNDS = 7, BLANK = '<□>';
const mixed = new Map(), mix = (s) => { let r = mixed.get(s); if (r === undefined) { if (mixed.size > 2e5) mixed.clear(); mixed.set(s, r = mix0(s)); } return r; };
const mix0 = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); return ((h ^ (h >>> 15)) >>> 0); };
/** A repeatable, money-like sample (two decimals) for an unknown input. */
const sample = (id, i, whole) => (i < 2 ? 1 + mix(id + '#' + i) % 97 : (1 + mix(id + '#' + i) % 49999) / (whole ? 1 : 100));
const num = (x) => (Math.abs(x) < 1e-9 ? 0 : Number(x.toPrecision(9)));
/** 0.5555555555555552 is 5/9: a conversion that is almost right loses a little every time it is used. */
export const exact = (x) => { for (let q = 1; q <= 1000; q++) { const r = x * q; if (Math.abs(r) >= 0.5 && Math.abs(r - Math.round(r)) < 1e-10 * Math.max(1, Math.abs(r))) return Math.round(r) / q; } return Math.abs(x) < 1e-9 ? 0 : Number(x.toPrecision(13)); };
const show = (x) => (typeof x === 'number' ? String(num(x)) : x);
const quoted = (x) => typeof x === 'string' && (x[0] === '"' || x === BLANK);

function run(e, env) {
  if ('n' in e) return e.n;
  if ('s' in e) return `"${e.s}"`;
  if (e.hole) return env.hole;
  if (e.loc) return env.loc(e.loc, e.t);
  if (e.in !== undefined) return e.t === 's' ? `<${e.in}>` : e.t === 'b' ? mix(e.in + env.i) & 1 : sample(e.in, env.i, e.whole);
  if (e.op === 'cond') { const c = run(e.a[0], env); if (typeof c === 'number') return run(e.a[c ? 1 : 2], env); }
  const a = e.a.map((x) => run(x, env)), N = a.every((x) => typeof x === 'number');
  if (e.op === 'text') return 'T[' + a.map((x, i) => ('s' in e.a[i] ? (e.a[i].s.match(UNITS) ?? []).join().toLowerCase() : show(x).replace(/^T\[(.*)\]$/, '$1'))).filter((x) => x !== '').join('|') + ']';
  if (N) switch (e.op) {
    case '+': return a[0] + a[1]; case '-': return a.length === 1 ? -a[0] : a[0] - a[1];
    case '*': return a[0] * a[1]; case '/': return a[0] / a[1]; case '%': return a[0] % a[1]; case '**': return a[0] ** a[1];
    case 'round': return env.flat ? a[0] : Math.round(num(a[0])); case 'floor': return Math.floor(num(a[0])); case 'ceil': return Math.ceil(num(a[0])); case 'trunc': return Math.trunc(num(a[0]));
    case 'fixed': return Number(num(a[0]).toFixed(Math.min(20, Math.max(0, a[1] ?? 0)))); case 'number': return a[0]; case 'sign': return Math.sign(num(a[0]));
    case 'abs': return Math.abs(a[0]); case 'min': return Math.min(...a); case 'max': return Math.max(...a);
    case '<': return +(num(a[0]) < num(a[1])); case '>': return +(num(a[0]) > num(a[1])); case '<=': return +(num(a[0]) <= num(a[1])); case '>=': return +(num(a[0]) >= num(a[1]));
    case '==': return +(num(a[0]) === num(a[1])); case '!=': return +(num(a[0]) !== num(a[1])); case '!': return +!a[0];
    case '&&': return a[0] ? a[1] : a[0]; case '||': return a[0] ? a[0] : a[1];
  }
  else if (a.length === 2 && quoted(a[0]) && quoted(a[1]) && (e.op === '==' || e.op === '!=')) return +((a[0] === a[1]) === (e.op === '=='));
  if (e.op === 'if' && a.length === 1 && typeof a[0] === 'number') return a[0] ? 'if(yes)' : 'if(no)';
  const t = `${e.op}(${a.map(show).join(',')})`;
  return e.t === 'n' ? sample(t, 0) : t;
}
const same = (x, y) => (typeof x === 'number' && typeof y === 'number' ? (Number.isNaN(x) && Number.isNaN(y)) || Math.abs(x - y) <= 1e-6 * Math.max(1, Math.abs(x), Math.abs(y)) : x === y);
export const walk = (e, f) => { f(e); e.a?.forEach((x) => walk(x, f)); };
const consts = (list) => { const s = new Set(); for (const e of list) walk(e, (x) => { if ('n' in x && Number.isFinite(x.n)) s.add(x.n); else if ('s' in x) s.add(`"${x.s}"`); }); return [...s].slice(0, 16); };
const ID = { k: 1, c: 0 }, SWAP = { k: -1, c: 1 };
const ap = (g, x) => (g.map ? g.map.find(([o]) => o === x)?.[1] ?? x : typeof x === 'number' ? x * g.k + g.c : x);
const isId = (g) => !g.map && Math.abs(g.k - 1) < 1e-12 && Math.abs(g.c) < 1e-12;
const isConst = (e) => 'n' in e || 's' in e;
const keys = new WeakMap(), key = (e) => { if (e === null || typeof e !== 'object') return JSON.stringify(e); let k = keys.get(e); if (k === undefined) keys.set(e, k = JSON.stringify(e)); return k; };
const listed = (l) => (l ?? []).map((x) => (x.e ? x : { e: x }));

/** The constant part of a product: 100 in `limit * 100`. */
const factor = (e) => ('n' in e ? e.n : e.op === '*' ? factor(e.a[0]) * factor(e.a[1]) : e.op === '/' ? factor(e.a[0]) / factor(e.a[1]) : e.op === '-' && e.a.length === 1 ? -factor(e.a[0]) : ROUNDING.has(e.op) ? factor(e.a[0]) : 1);
const ROUNDING = new Set(['round', 'floor', 'ceil', 'trunc', 'number', 'fixed', 'abs']);
const label = (e, i) => { const l = [e.a[i - 1]?.s?.match(UNITS)?.at(-1), e.a[i + 1]?.s?.match(UNITS)?.[0], e.a[i + 1]?.s?.match(/^\s?([\p{L}/%°€$£]\S*)/u)?.[1]?.replace(/[.,;:!?)\]}'"]+$/, '')]; return l.filter(Boolean).join().toLowerCase(); };
/** How one value is used, whatever it is combined with: its scale, what it is compared with, the unit shown next to it. */
const seen = new WeakMap();
function uses(e, is = (x) => x.hole) {
  if (is === undefined) return []; const out = [];
  const go = (x) => { // the uses that are still "the value itself, scaled"
    if (is(x)) return [{ k: 1, c: 0 }]; if (!x.a) return [];
    const all = x.a.map(go), at = all.findIndex((l) => l.length); if (at < 0) return [];
    if (x.op === 'cond') { for (const u of all[0]) out.push({ ...u, end: 'if' }); return all.slice(1).flat(); }
    const l = all.flat(), y = x.a.length === 2 && !all[1 - at].length ? x.a[1 - at] : null;
    if (ROUNDING.has(x.op) || x.op === 'min' || x.op === 'max') return l;
    if (x.op === '-' && x.a.length === 1) return l.map((u) => ({ k: -u.k, c: -u.c }));
    if ((x.op === '+' || x.op === '-') && x.a.length === 2) { const n = y && 'n' in y ? y.n : 0, neg = x.op === '-' && at === 1; return l.map((u) => (neg ? { k: -u.k, c: n - u.c } : { k: u.k, c: u.c + (x.op === '-' ? -n : n) })); }
    if (x.op === '*' && y) { const f = factor(y); return l.map((u) => ({ k: u.k * f, c: u.c * f })); }
    if (x.op === '/' && y && at === 0) { const f = factor(y); return l.map((u) => ({ k: u.k / f, c: u.c / f })); }
    const cmp = /^([<>]=?|[=!]=)$/.test(x.op), text = x.op === 'text';
    x.a.forEach((z, i) => { for (const u of all[i]) out.push(cmp && y ? { end: 'cmp', v: 's' in y ? y.s : 'n' in y ? num((y.n - u.c) / u.k) : num(factor(y) / u.k) } : { ...u, end: text ? 'text' : x.op + i, ...(text ? { l: label(x, i) } : {}) }); });
    return [];
  };
  for (const u of go(e)) out.push({ ...u, end: 'all' });
  return out.map((u) => key({ ...u, ...(u.k !== undefined ? { k: num(u.k), c: num(u.c) } : {}) }));
}
/** Is there anything in `v` that treats the value itself differently from `r`? Changes around it do not count. */
const treats = (r, v, text) => { // what a text is handed to says how it is read; for a number that says little
  const get = (e) => seen.get(e) ?? seen.set(e, uses(e)).get(e), o = get(r), n = get(v), bare = (l) => l.map((x) => { const { end, ...u } = JSON.parse(x); return text ? x : key(u); });
  const gone = bare(o.filter((x) => !n.includes(x))), fresh = bare(n.filter((x) => !o.includes(x)));
  return gone.some((x) => !fresh.includes(x)) && fresh.some((x) => !gone.includes(x));
};
/** Does `e` still measure what `id` measures? `price * count` does, `sin(angle)` does not. */
const carries = (e, id) => uses(e, (x) => x.loc === id).some((x) => JSON.parse(x).end === 'all');

/** What has to happen to stored values for the new program to carry on where the old one was. */
export function meanings(A = {}, B = {}, { skip = () => false, given = {}, test = null, moved = new Set(), free = [], kept = () => false } = {}) {
  // A place that can only hold whole numbers (`whole`) is tried with whole numbers.
  const tryOut = (id, i) => sample('L' + id, i, A[id]?.whole && B[id]?.whole);
  const a = {}, b = {}, out = { convert: {}, ask: [], notes: [], via: [], doors: {}, odd: {}, guess: {} };
  free = [...free, ...Object.keys(B).filter((id) => B[id].door === 'in')];
  const ids = Object.keys(B).filter((id) => A[id] && A[id].type === B[id].type && !skip(id));
  for (const id of ids) for (const [to, from] of [[a, A], [b, B]]) {
    const f = from[id], reads = listed(f.reads);
    // Showing a string says nothing about it; comparing or parsing it does.
    // Whatever arrived from outside was read the old way too, so it says nothing about a conversion.
    to[id] = { ...f, writes: listed(f.writes).filter((w) => w.e.in !== 'outside'), reads: reads.filter((r) => !r.soft && !(f.type === 's' && r.e.op === 'text')), soft: reads.filter((r) => r.soft) };
  }
  // `return price * 100` turning into `return price`: handed on untouched says a lot at a place where that was, or is, not so.
  for (const id of ids) for (const [v, o] of [[a, b], [b, a]]) {
    const at = new Set(v[id].reads.filter((r) => r.at !== undefined).map((r) => r.at)), here = new Set(v[id].soft.map((r) => `${r.at} ${key(r.e)}`));
    const now = o[id].soft.filter((r) => at.has(r.at) && !o[id].reads.some((x) => x.at === r.at) && !here.has(`${r.at} ${key(r.e)}`)); if (now.length) o[id].reads = [...o[id].reads, ...now];
  }
  // `shown = row.price + ' €'` says as much about the price as printing it would.
  for (const id of ids) if (B[id].door === 'in' || kept(id) || !a[id].reads.length && !b[id].reads.length) for (const v of [a, b]) for (const m of ids) if (m !== id && b[m].type === 's' && b[m].door !== 'out') for (const w of v[m].writes) {
    let has = false; const put = (e) => (e.loc === id ? ((has = true), { hole: 1 }) : e.a ? { ...e, a: e.a.map(put) } : e), e = put(w.e); if (has && !e.hole) v[id].reads.push({ e, at: `${w.at}=${m}` });
  }
  for (const id of ids) { // `f(x)` turning into `f(x) * 100` shows that f gives a number, in both versions
    const sure = new Set(), all = [...a[id].writes, ...b[id].writes], plain = ({ t, ...e }) => key(e);
    for (const w of all) walk(w.e, (x) => { if (x.t === 'n' && x.op?.startsWith('call:')) sure.add(plain(x)); });
    const mark = (e) => { const x = e.a ? { ...e, a: e.a.map(mark) } : e; return !x.t && x.op?.startsWith('call:') && sure.has(plain(x)) ? { ...x, t: 'n' } : x; };
    if (sure.size) for (const v of [a, b]) v[id].writes = v[id].writes.map((w) => ({ ...w, e: mark(w.e) }));
  }
  for (const id of ids) { // unseen callers prove nothing by staying the same
    const both = (w, l) => w.open && l.some((x) => x.open && key(x.e) === key(w.e)), x = a[id].writes, y = b[id].writes;
    a[id].writes = x.filter((w) => !both(w, y)); b[id].writes = y.filter((w) => !both(w, x));
  }
  const G = new Map(), g = (id) => G.get(id) ?? ID, coded = (x) => (x?.map ? { ...x, map: x.map.map((p) => p.map((v) => (typeof v === 'string' ? `"${v}"` : v))) } : x);
  // A value that only ever comes from another program means whatever the place it is put into means.
  const alias = new Map(), bareTo = (l, f) => l.some((w) => w.e.loc === f);
  for (const f of free) if (b[f] && !a[f].writes.length && !b[f].writes.length) for (const m of ids) if (m !== f && a[m].type === a[f].type && bareTo(a[m].writes, f) && bareTo(b[m].writes, f)) alias.set(m, [...(alias.get(m) ?? []), f]);
  // `price > Number(query.min)`, unchanged: things that are compared are measured alike.
  const against = (l, f) => l.some((r) => { let hit = false; walk(r.e, (x) => { if (/^([<>]=?|[=!]=)$/.test(x.op ?? '') && x.a.length === 2 && x.a.some((y) => y.hole) && x.a.some((y) => y.loc === f)) hit = true; }); return hit; });
  for (const f of free) if (b[f]?.door === 'in' && !a[f].writes.length && !b[f].writes.length) for (const m of ids) if (m !== f && a[m].type === a[f].type && !b[m].door && against(a[m].reads, f) && against(b[m].reads, f) && !(alias.get(m) ?? []).includes(f)) alias.set(m, [...(alias.get(m) ?? []), f]);
  // `price: Math.round(row.price * 100)`, unchanged: the column moves with the price, as long as it is only a scale.
  const scaled = new Set(), prop = (w, f) => { let n = 0; walk(w.e, (x) => { if (x.loc || x.in !== undefined || 's' in x) n += x.loc === f ? 1 : 2; }); if (n !== 1) return false; const at = (x) => run(w.e, { i: 0, hole: 0, loc: () => x }); return [3, 41, 100, 2500].every((x) => { const y = at(x); return typeof y === 'number' && y !== 0 && same(at(x * 10), y * 10) && same(at(x * 1000), y * 1000); }); };
  for (const f of free) if (b[f]?.door === 'in' && !a[f].writes.length) for (const m of ids) if (m !== f && b[m].type === 'n' && b[m].door !== 'out') { const w = b[m].writes.find((x) => x.e.a && prop(x, f)); if (w && a[m].writes.some((x) => key(x.e) === key(w.e))) { alias.set(m, [...(alias.get(m) ?? []), f]); scaled.add(f); } }
  if (alias.size) { const set = G.set, del = G.delete; G.set = (k, v) => { set.call(G, k, v); for (const f of alias.get(k) ?? []) if (!scaled.has(f) || !v.map && v.c === 0) set.call(G, f, v); return G; }; G.delete = (k) => { for (const f of alias.get(k) ?? []) del.call(G, f); return del.call(G, k); }; }
  const place = (id, i, t) => { if (moved.has(id)) id = 'a renamed field'; const ty = b[id]?.type ?? B[id]?.type ?? A[id]?.type ?? t; return ty === 's' ? `<${id}>` : ty === 'b' ? mix('L' + id + i) & 1 : tryOut(id, i); };
  // `flat`: rounding aside. `Math.round(minutes * 60)` is minutes times 60, and what is stored is rounded too.
  const env = (i, conv, hole, flat) => ({ i, hole, flat, loc: (id, t) => { const m = g(id).map; if (m?.length) return m[i % m.length][conv ? 1 : 0]; /* a relabelled code only ever is one of its codes */ return conv ? ap(g(id), place(id, i, t)) : place(id, i, t); } });
  const moves = (e) => { let r = false; walk(e, (x) => { if (x.loc && !isId(g(x.loc))) r = true; }); return r; };
  // The same few thousand calculations are compared with each other again and again, so each is worked out once per input.
  const told = new WeakMap(), touches = new WeakMap();
  const val = (e, i, conv, hole, flat) => {
    if (conv || G.size) { let l = touches.get(e); if (!l) { const s = new Set(); walk(e, (x) => { if (x.loc) s.add(x.loc); }); touches.set(e, l = [...s]); } if (l.some((x) => (conv ? !isId(g(x)) : g(x).map))) return run(e, env(i, conv, hole, flat)); }
    let m = told.get(e); if (!m) told.set(e, m = new Map()); m = m.get(hole) ?? m.set(hole, []).get(hole);
    const at = i * 2 + (flat ? 1 : 0); return at in m ? m[at] : (m[at] = run(e, env(i, false, hole, flat)));
  };
  const sameWrite = (id, w, v) => { const gl = g(id), flat = !isId(gl) || moves(v); for (let i = 0; i < ROUNDS; i++) if (!same(ap(gl, val(w, i, false, undefined, flat)), val(v, i, true, undefined, flat))) return false; return true; };
  const points = (id, r, v) => {
    const t = b[id].type, c = consts([r, v]); if (t === 'b') return [0, 1];
    const m = g(id).map?.map((x) => x[0]) ?? [];
    if (t === 's') return [BLANK, ...c.filter((x) => typeof x === 'string'), ...m];
    return [...Array(ROUNDS).keys()].map((i) => tryOut(id, i)).concat(c.filter((x) => typeof x === 'number').flatMap((x) => [x, x + 1, x - 1]), m);
  };
  const sameRead = (id, r, v, gl = g(id)) => {
    // A relabelled code only ever takes the values that are written, so only those count.
    if (b[id].type === 'n' && !gl.map) { const x = tryOut(id, 0); if (!same(val(r, 0, false, x), val(v, 0, true, ap(gl, x)))) return false; }
    const pts = gl.map ? gl.map.map((x) => x[0]) : points(id, r, v);
    return pts.every((x, i) => same(val(r, i % ROUNDS, false, x), val(v, i % ROUNDS, true, ap(gl, x))));
  };
  /** Old expressions that nothing in the new version matches, and new ones that match nothing old. */
  const cmp = (id, part) => {
    const o = a[id][part], n = b[id][part], fn = part === 'writes' ? sameWrite : sameRead, hit = new Set(), plain = G.size === 0;
    const eq = (x, y) => (plain && key(x.e) === key(y.e)) || fn(id, x.e, y.e);
    const near = (x) => (x.at === undefined ? [] : n.filter((y) => y.at === x.at)), left = [];
    const look = (x, l) => { let ok = false; for (const y of l) if (eq(x, y)) { ok = true; hit.add(y); } return ok; };
    for (const x of o) { const l = near(x); if (l.length && !look(x, l)) left.push([x, true]); else if (!l.length) left.push([x, false]); }
    // Code moves around. But where the place is still there, only new code that nothing else
    // accounts for can be the same code moved: a line that was forgotten looks just like a
    // different line that was not. Constants say nothing by themselves and have to stay put.
    const spare = n.filter((y) => !hit.has(y));
    const gone = left.filter(([x, stays]) => !(stays ? !(part === 'writes' && isConst(x.e)) && look(x, spare) : look(x, n))), fresh = n.filter((x) => !hit.has(x));
    // Code that was simply deleted, with nothing new left over that could be it, contradicts nothing.
    return { gone: gone.filter(([, stays]) => stays || fresh.length).map(([x]) => x), fresh };
  };
  if (test) { for (const id in test) if (b[id]) G.set(id, coded(test[id])); return Object.fromEntries(ids.map((id) => [id, [...cmp(id, 'writes').gone, ...cmp(id, 'reads').gone].map((x) => (x.at ?? id).replace(/<.*/, ''))])); }
  const changed = (d) => d.gone.length > 0 && d.fresh.length > 0;
  const W = new Map(ids.map((id) => [id, cmp(id, 'writes')])), R = new Map(ids.map((id) => [id, cmp(id, 'reads')]));

  // Which stored values are computed from which others?
  const feeds = new Map(ids.map((id) => [id, new Set()]));
  for (const id of ids) for (const w of [...a[id].writes, ...b[id].writes]) walk(w.e, (x) => { if (x.loc && x.loc !== id) feeds.get(x.loc)?.add(id); });
  const reach = (id, seen = new Set()) => { if (!seen.has(id)) { seen.add(id); for (const m of feeds.get(id)) reach(m, seen); } return seen; };

  const near = (id, seen = new Set()) => { if (!seen.has(id)) { seen.add(id); for (const m of feeds.get(id)) if ([...a[m].writes, ...b[m].writes].some((w) => carries(w.e, id))) near(m, seen); } return seen; };
  const fit = (id, { gone, fresh }) => {
    if (b[id].type === 'b') return [SWAP];
    const out = [], add = (x) => { if (!out.some((o) => key(o) === key(x))) out.push(x); };
    for (const flat of [false, true]) if (!flat || !out.length) for (const { e: w } of gone) for (const { e: v } of fresh) {
      // `total = total + 5` says as much about the scale as `total = 5` does.
      const at0 = (e) => ({ ...e, loc: (l, t) => (l === id ? 0 : e.loc(l, t)) });
      const p = []; for (let i = 0; i < ROUNDS; i++) { const x = run(w, at0(env(i, false, undefined, flat))), y = run(v, at0(env(i, true, undefined, flat))); if (typeof x !== 'number' || typeof y !== 'number') break; p.push([x, y]); }
      if (p.length < ROUNDS) continue;
      const [x0, y0] = p[0], q = p.find(([x]) => !same(x, x0)); let c = null;
      if (q) { const k = (q[1] - y0) / (q[0] - x0); c = { k: exact(k), c: exact(y0 - k * x0) }; if (!p.every(([x, y]) => same(ap(c, x), y))) continue; }
      else if (x0 !== 0 && y0 !== 0) c = { k: exact(y0 / x0), c: 0 };
      if (c && c.k !== 0 && Number.isFinite(c.k) && !isId(c)) add(c);
    }
    const codes = relabel(id); if (codes) add(codes);
    return out.slice(0, 8);
  };
  /** Every value that is ever written is a constant, and each place now writes another one. */
  const relabel = (id) => {
    // `done ? 'closed' : 'open'` writes two constants. What is read back from where it was saved is one of them.
    const parts = (w) => (w.e.op === 'cond' ? w.e.a.slice(1).flatMap((e) => parts({ at: w.at, e })) : w.e.loc && b[w.e.loc]?.door === 'in' ? [] : [w]), [A, B] = [a, b].map((x) => x[id].writes.flatMap(parts));
    if (!A.length || ![...A, ...B].every((w) => isConst(w.e))) return null;
    const m = new Map(), v = (w) => w.e.n ?? `"${w.e.s}"`, by = (l) => { const o = {}; l.forEach((w, i) => (o[w.at ?? i] ??= []).push(w)); return o; };
    const o = by(A), n = by(B);
    for (const at in o) { if (n[at]?.length !== o[at].length) return null; for (let i = 0; i < o[at].length; i++) { const x = v(o[at][i]), y = v(n[at][i]); if (m.has(x) && m.get(x) !== y) return null; m.set(x, y); } }
    if (new Set(m.values()).size !== m.size) return null;
    const map = [...m]; return map.some(([x, y]) => x !== y) ? { map } : null;
  };
  /** What could have happened to a value? Code that saves it and was itself edited says little. */
  const cands = (id, d) => (b[id].door !== 'out' || key(a[id].writes.map((w) => w.e)) === key(b[id].writes.map((w) => w.e)) ? [...G.values(), ...fit(id, d)] : [...G.values()]).filter((x) => !isId(x));
  /** Does everything that depends on `id` still work out, converting what has to be converted? */
  const settle = (start, first) => {
    const before = new Map(G), back = () => { G.clear(); for (const [k, v] of before) G.set(k, v); return false; };
    G.set(start, first); const queue = [start], done = new Set([start]);
    while (queue.length) {
      const id = queue.shift(), d = cmp(id, 'writes');
      if (d.gone.length) {
        if (id === start) return back();
        const up = cands(id, d);
        const ok = up.find((c) => { const was = G.get(id); G.set(id, c); if (!cmp(id, 'writes').gone.length) return true; if (was) G.set(id, was); else G.delete(id); return false; });
        if (!ok) return back();
      }
      if (!isId(g(id))) for (const m of feeds.get(id)) if (!done.has(m)) { done.add(m); queue.push(m); }
    }
    // The readers have the last word, and at least one changed reader has to agree in earnest:
    // a comparison that is false either way proves nothing.
    let proof = false;
    for (const id of [...done]) for (const f of alias.get(id) ?? []) done.add(f);
    const good = [...done].every((id) => {
      if (cmp(id, 'writes').gone.length || cmp(id, 'reads').gone.length) return false;
      if (!isId(g(id))) for (const { e: r } of R.get(id).gone) {
        const pts = g(id).map ? g(id).map.map((x) => x[0]) : b[id].type === 'b' ? [0, 1] : [...Array(ROUNDS).keys()].map((i) => tryOut(id, i));
        if (new Set(pts.map((x) => show(run(r, env(0, false, x))))).size > (g(id).map || b[id].type === 'b' ? 1 : 2)) proof = true;
      }
      return true;
    });
    return good && proof || back();
  };

  const odds = new Map(); // what did not fit the best conversion found
  /** Values that are used side by side have to be worked out together. */
  const together = () => {
    const pick = (id) => { const d = cmp(id, 'writes'); if (!d.gone.length) return false; const was = G.get(id); for (const c of [...new Map(cands(id, d).map((x) => [key(x), x])).values()]) { G.set(id, c); if (!cmp(id, 'writes').gone.length) return true; } was ? G.set(id, was) : G.delete(id); return false; };
    const start = ids.filter((id) => b[id].type !== 'b' && !(id in given) && !G.has(id) && changed(W.get(id))), mine = new Set();
    for (let n = 0; n < 6; n++) { let moved = false; for (const id of new Set([...start, ...[...G.keys()].flatMap((x) => [...(feeds.get(x) ?? [])])])) if (!(id in given) && b[id].type !== 'b' && pick(id)) { moved = true; mine.add(id); } if (!moved) break; }
    // Whatever shares an expression stands or falls together.
    const up = new Map(), root = (x) => { while (up.has(x)) x = up.get(x); return x; }, join = (x, y) => { x = root(x); y = root(y); if (x !== y) up.set(x, y); };
    const bad = new Set(), odd = [], sure = new Set(), locs = (e) => { const l = []; walk(e, (x) => { if (x.loc && mine.has(x.loc)) l.push(x.loc); }); return l; };
    for (const id of ids) {
      const near = mine.has(id) ? [id] : [];
      for (const part of ['writes', 'reads']) {
        const gone = new Set(cmp(id, part).gone);
        for (const x of [...a[id][part], ...b[id][part]]) { const l = [...near, ...locs(x.e)]; for (const y of l) { join(l[0], y); if (gone.has(x)) bad.add(y); } if (l.length && gone.has(x)) odd.push([l[0], x]); }
      }
      if (mine.has(id)) for (const { e: r } of R.get(id).gone) { const pts = g(id).map ? g(id).map.map((x) => x[0]) : [...Array(ROUNDS).keys()].map((i) => tryOut(id, i)); if (new Set(pts.map((x) => show(run(r, env(0, false, x))))).size > (g(id).map ? 1 : 2)) sure.add(id); }
    }
    const lost = new Set([...bad].map(root)), proven = new Set([...sure].map(root));
    for (const [y, x] of odd) for (const id of mine) if (root(id) === root(y)) (odds.get(id) ?? odds.set(id, new Set()).get(id)).add(x);
    for (const id of mine) if (lost.has(root(id)) || !proven.has(root(id))) G.delete(id);
  };

  const example = (id) => {
    if (b[id].type !== 'n') return null;
    const f = (e) => { if (e.op === 'return') e = e.a[0]; if (e.op === 'text') e = { ...e, a: e.a.filter((x) => { let own = 's' in x; walk(x, (y) => { own ||= !!y.hole; }); return own; }) }; return String(show(run(e, env(0, false, 5)))).replace(/^T\[(.*)\]$/, '$1').replaceAll('|', ' '); };
    for (const r of R.get(id).gone) for (const v of R.get(id).fresh) { if (r.at !== v.at) continue; const x = f(r.e), y = f(v.e); if (x !== y && !/[<(]/.test(x + y)) return `a stored 5 was used as ${x}; the new code would use it as ${y}`; }
    return null;
  };
  // A guess is only worth showing if it comes from a calculation, or from several constants that agree.
  // `n = n + 1` turning into `n = n + 10` is a constant too.
  const fixed = (id, w) => { let own = true; walk(w.e, (x) => { if (x.in !== undefined || x.op?.startsWith('call:') || x.loc && x.loc !== id) own = false; }); return own; };
  const trust = (id, c) => (c && !c.map && W.get(id).gone.some((w) => !fixed(id, w)) ? c : null);
  /** Only constants changed. That happens all the time, so look for a sign that they are connected. */
  const linked = (id, readers, cands) => {
    const v = (l) => new Set(consts(l.map((w) => w.e))), was = v(W.get(id).gone), now = v(W.get(id).fresh);
    const codes = (e) => { const l = []; walk(e, (x) => { if ((x.op === '==' || x.op === '!=') && x.a.some((y) => y.hole)) l.push(...x.a); }); return consts(l); }; // what it is compared with
    return readers.some((m) => { const d = R.get(m); return d.gone.some((r) => d.fresh.some((n) => r.at === n.at && ((m === id && codes(r.e).some((x) => was.has(x) && !now.has(x)) && codes(n.e).some((x) => now.has(x) && !was.has(x))) || m === id && cands.some((c) => sameRead(id, r.e, n.e, c))))); });
  };
  /** `score + ' clicks'` turning into `score + '/10'`: the word right behind the value says what it is. */
  const renamed = (id) => {
    const tags = (l) => { const o = {}; for (const r of l) walk(r.e, (x) => { if (x.op === 'text') x.a.forEach((y, i) => { let has = false; walk(y, (z) => { has ||= !!z.hole; }); const t = has && x.a[i + 1]?.s?.match(/^\s?([\p{L}/%°€$£]\S*)/u)?.[1].replace(/[.,;:!?)\]}'"]+$/, '').toLowerCase(); if (t) (o[r.at] ??= new Set()).add(t); }); }); return o; };
    const o = tags(a[id].reads), n = tags(b[id].reads);
    for (const at in o) if (n[at] && ![...o[at]].some((x) => n[at].has(x))) return `"${[...o[at]][0]}" became "${[...n[at]][0]}"`;
    return null;
  };
  const asked = new Set(), ask = (id, x) => {
    // Values that only pass through a local variable: ask about where they end up.
    const real = b[id].transient ? [...near(id)].filter((m) => !b[m].transient) : [id];
    for (const m of real) if (!asked.has(m) && !G.has(m)) { asked.add(m); out.ask.push({ id: m, example: example(m), guess: null, odd: [...new Set([...(odds.get(m) ?? [])].map((y) => y.at).filter(Boolean))], ...x }); if (globalThis.process?.env.MIDAIR_WHY) console.error(m, [...(odds.get(m) ?? [])].map((y) => JSON.stringify(y))); }
  };
  const strictly = (id) => key(a[id].writes.map((w) => [w.at, w.g, w.e]).sort()) === key(b[id].writes.map((w) => [w.at, w.g, w.e]).sort());

  // Answers from the author come first. Whatever is computed from those values has to follow.
  for (const id in given) if (b[id] && given[id]) G.set(id, coded(given[id]));
  for (const id in given) if (b[id]) for (const queue = [...feeds.get(id)], done = new Set([id]); queue.length;) {
    const m = queue.shift(); if (done.has(m) || m in given) continue; done.add(m);
    const d = cmp(m, 'writes'); if (given[id] && !d.gone.length) continue;
    const ok = given[id] && cands(m, d).find((c) => { if (isId(c)) return false; G.set(m, c); if (!cmp(m, 'writes').gone.length && !cmp(m, 'reads').gone.length) return true; G.delete(m); return false; });
    if (!ok) { ask(m, { why: `it is computed from ${id}, which changed its meaning` }); continue; }
    queue.push(...feeds.get(m));
  }
  together();
  // Values read from where they were saved: only what is done with them can have changed.
  const guessed = new Set(), maybe = ids.filter((id) => b[id].type !== 'b' && !(id in given) && (b[id].door === 'in' || kept(id)) && !changed(W.get(id)) && changed(R.get(id)));
  for (let more = true; more;) {
    more = false; const open = new Set(maybe.filter((id) => !G.has(id)));
    for (const id of open) {
      const d = cmp(id, 'reads'); if (!changed(d)) { open.delete(id); continue; }
      let mixed = false; for (const x of [...d.gone, ...d.fresh]) walk(x.e, (y) => { if (y.loc && y.loc !== id && open.has(y.loc) && b[y.loc].type === b[id].type) mixed = true; }); if (mixed) continue; // which of the two is it?
      const k = new Set(), nums = (s) => (String(s).match(/-?\d+(\.\d+)?(e[+-]?\d+)?/g) ?? []).map(Number);
      if (b[id].type === 'n') for (const r of d.gone) for (const v of d.fresh) if (r.at === v.at) for (let i = 0; i < ROUNDS; i++) { const x = tryOut(id, i), m = nums(show(run(r.e, env(i, false, x)))), n = nums(show(run(v.e, env(i, true, x)))); k.add(m.length === 1 && n.length === 1 && m[0] && n[0] ? exact(num(m[0] / n[0])) : 0); }
      const c = [...[...G.values()].filter((x) => !!x.map === (b[id].type === 's')), ...(k.size === 1 && !k.has(0) ? [{ k: [...k][0], c: 0 }] : [])].find((x) => { if (isId(x)) return false; G.set(id, x); if (!cmp(id, 'reads').gone.length && !cmp(id, 'writes').gone.length) return true; G.delete(id); return false; });
      if (c) { guessed.add(id); more = true; }
    }
  }

  for (const id of ids) {
    if (G.has(id) || asked.has(id) || id in given) continue;
    if (b[id].type === 'b') {
      const d = R.get(id), flips = d.gone.some((r) => d.fresh.some((v) => (r.at === undefined || r.at === v.at) && sameRead(id, r.e, v.e, SWAP)));
      if (!flips || strictly(id) || b[id].transient) continue;
      if (changed(W.get(id)) && settle(id, SWAP)) continue;
      ask(id, { why: 'yes and no may have traded places' }); continue;
    }
    if (!changed(W.get(id))) continue;
    const readers = [...reach(id)].filter((m) => changed(R.get(m)));
    const c = fit(id, W.get(id));
    if (readers.length) {
      if (c.some((x) => settle(id, x))) continue;
      if (W.get(id).gone.every((w) => fixed(id, w)) && !linked(id, readers, c)) continue;
      // In a big change nearly everything is connected to something that changed. Ask only if a value itself is treated differently somewhere.
      const own = [...near(id)].filter((m) => R.get(m).gone.some((r) => R.get(m).fresh.some((v) => (r.at === undefined || r.at === v.at) && treats(r.e, v.e, b[m].type === 's'))));
      if (!own.length) { out.notes.push(`${id}: worked out differently now, and the code around it changed too, but the value itself is used as before. Taken as the same`); continue; }
      ask(id, { why: 'the code that stores it and the code that uses it both changed', guess: trust(id, c[0]) });
    } else if (!b[id].transient) {
      // Nobody reads it differently. If new values are plainly the old ones on another scale, old
      // and new would sit side by side, so ask. Otherwise it is an ordinary change of formula.
      const all = W.get(id).gone.filter((w) => isConst(w.e)), scale = trust(id, c.find((x) => !x.map)) ?? (all.length > 1 && all.length === W.get(id).gone.length && c.filter((x) => !x.map).length === 1 && new Set(all.map((w) => w.e.n)).size > 1 ? c.find((x) => !x.map) : null);
      if (scale && scale.k > 0 && scale.k !== 1) ask(id, { why: 'new values are stored on a different scale, but the code that uses them did not change', example: `where 5 was stored before, ${show(ap(scale, 5))} is stored now`, guess: scale });
      else if (W.get(id).gone.some((w) => !isConst(w.e)) && renamed(id)) ask(id, { why: `new values are worked out differently, and shown as something else (${renamed(id)})` });
      else if (W.get(id).gone.some((w) => !isConst(w.e))) out.notes.push(`${id}: new values are computed differently. Everything that reads it is unchanged, so existing values stay as they are`);
    }
  }
  for (const id of ids) {
    if (G.has(id) || asked.has(id) || b[id].transient || b[id].type === 'b' || !b[id].outside || changed(W.get(id)) || !changed(R.get(id))) continue;
    if ([...asked].some((x) => reach(x).has(id))) continue;
    // Values that come from outside: the sender may have changed, and no code here would show it.
    const d = R.get(id), nums = (s) => (String(s).match(/-?\d+(\.\d+)?(e[+-]?\d+)?/g) ?? []).map(Number);
    const scaled = (r, v) => { const k = new Set(); for (let i = 0; i < ROUNDS; i++) { const x = tryOut(id, i), m = nums(show(run(r, env(i, false, x)))), n = nums(show(run(v, env(i, false, x)))); if (m.length !== 1 || n.length !== 1 || !m[0] || same(m[0], n[0])) return false; k.add(num(n[0] / m[0]).toPrecision(3)); } return k.size <= 2; };
    if (b[id].type === 'n' && d.gone.some((r) => d.fresh.some((v) => scaled(r.e, v.e) || labels(r.e) !== labels(v.e)))) ask(id, { why: `it comes from outside the program (${b[id].outside}) and is now used differently`, outside: true });
  }
  // Doors that save: what leaves has to be what an old program would have saved.
  for (const id of ids) if (b[id].door === 'out' && !G.has(id)) {
    // A code (`'open'` to `'OPEN'`) has no formula to test: it goes along with the value it is.
    const code = b[id].writes.length && b[id].writes.every((w) => w.e.loc && g(w.e.loc).map && key(g(w.e.loc)) === key(g(b[id].writes[0].e.loc))) ? g(b[id].writes[0].e.loc) : null; if (code) { G.set(id, code); continue; }
    const d = cmp(id, 'writes'); if (!changed(d)) continue; const inputs = [...a[id].writes, ...b[id].writes].flatMap((w) => { const l = []; walk(w.e, (x) => { if (x.loc && G.has(x.loc) && !isId(g(x.loc))) l.push(x.loc); }); return l; });
    if (cands(id, d).some((c) => { G.set(id, c); if (!cmp(id, 'writes').gone.length) return true; G.delete(id); return false; })) continue;
    const c = trust(id, fit(id, d).find((x) => !x.map)); if (c && c.k > 0 && !isId(c) && !inputs.length) { out.odd[id] = `where 5 was saved before, ${show(ap(c, 5))} would be saved now`; out.guess[id] = { ...c, round: true }; } else if (inputs.length) out.odd[id] = `it is worked out differently now, from ${[...new Set(inputs)].join(', ')}, which changed too`;
  }
  // Text that is put together elsewhere and saved here: nothing converts the values in it.
  for (const id of ids) if (b[id].door === 'out' && b[id].type === 's' && !G.has(id) && !out.odd[id]) {
    const hit = new Set(), seen = new Set(), look = (e, shown) => { if (e.loc) { if (!isId(g(e.loc))) { if (shown || g(e.loc).map) hit.add(e.loc); } else if (b[e.loc]?.type === 's' && !seen.has(e.loc)) { seen.add(e.loc); for (const w of b[e.loc].writes) look(w.e, shown); } } if (e.op === 'cond' || e.op === '==' || e.op === '!=') return e.a.slice(e.op === 'cond' ? 1 : 2).forEach((x) => look(x, shown)); e.a?.forEach((x) => look(x, shown || e.op === 'text')); };
    for (const w of b[id].writes) look(w.e, false); if (hit.size) out.odd[id] = `it is text made from ${[...hit].join(', ')}, which changed`;
  }
  // What is read and what is saved confirm each other.
  const outs = new Set([...G].filter(([id]) => b[id].door === 'out').map(([, x]) => key(x)));
  for (const id of guessed) if (!outs.has(key(G.get(id)))) out.guessed = [...(out.guessed ?? []), id];
  const via = new Set(); for (const [id, x] of G) if (!isId(x)) for (const u of [...(a[id].via ?? []), ...(b[id].via ?? [])]) via.add(u); out.via = [...via];
  for (const [id, x] of G) if (!isId(x) && !b[id].transient && !(id in given)) {
    const n = b[id].writes.filter((w) => !isConst(w.e) && b[w.e.loc]?.door !== 'in'), whole = (w) => w.e.op === 'round' || Number.isInteger(w.e.n);
    const real = (v) => (typeof v === 'string' ? JSON.parse(`"${v.slice(1, -1).replace(/[\\"]/g, '\\$&')}"`) : v);
    out.convert[id] = x.map ? { map: x.map.map(([o, v]) => [real(o), real(v)]) } : { ...x, round: n.length ? n.every(whole) : b[id].writes.length > 0 && b[id].writes.every(whole) && x.k !== -1 };
    const soft = [...new Set(b[id].soft.map((r) => r.e.op.replace(/^call:/, '')))].filter((x) => x !== 'structuredClone' && !x.startsWith('console.')); if (soft.length) out.notes.push(`${id}: whoever receives it from ${soft.slice(0, 3).join(', ')} will get converted values too`);
  }
  const real = (v) => (typeof v === 'string' ? v.slice(1, -1) : v), into = (id) => ids.find((m) => b[m].writes.some((w) => w.e.loc === id));
  for (const [id, x] of G) if (b[id].door && !isId(x)) out.doors[id] = { ...(x.map ? { map: x.map.map((p) => p.map(real)) } : { ...x, round: !!out.convert[into(id)]?.round }), ...(guessed.has(id) && !outs.has(key(x)) ? { guess: true } : {}) };
  out.moved = Object.fromEntries([...G].filter(([, x]) => !isId(x)).map(([id, x]) => [id, x.map ? { map: x.map.map((p) => p.map(real)) } : x]));
  return out;
}
/** What an author's own conversion amounts to: a scale if it is one, or null. */
export function probe(f) {
  try { const p = [3, 8, 0.5, 120].map((x) => [x, f(x)]); if (!p.every(([, y]) => typeof y === 'number')) return null; const k = num((p[1][1] - p[0][1]) / 5), c = num(p[0][1] - 3 * k); return k && p.every(([x, y]) => Math.abs(x * k + c - y) <= Math.max(0.5, 1e-6 * Math.abs(y))) ? { k, c } : null; } catch { return null; }
}
const labels = (e) => { const s = []; walk(e, (x) => { if ('s' in x) s.push(...(x.s.match(UNITS) ?? [])); }); return s.join().toLowerCase(); };

export const describe = (g) => (g.map ? g.map.filter(([x, y]) => x !== y).map(([x, y]) => `${JSON.stringify(x)} becomes ${JSON.stringify(y)}`).join(', ')
  : g.k === -1 && g.c === 1 ? 'swap yes and no'
  : `${same(g.k, 1) ? '' : g.k >= 1 || g.k < 0 || !Number.isInteger(num(1 / g.k)) ? `multiply by ${num(g.k)}` : `divide by ${num(1 / g.k)}`}${g.c ? `${same(g.k, 1) ? '' : ', then '}${g.c > 0 ? 'add' : 'subtract'} ${num(Math.abs(g.c))}` : ''}`);
