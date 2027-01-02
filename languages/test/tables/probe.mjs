// Calls everything that the table of JavaScript names on real objects, and writes down what really happened, in the same form as Probe.java. Run with what to call as JSON lines `[class, name, how many]`.
import fs from 'node:fs'; import path from 'node:path'; import url from 'node:url'; import querystring from 'node:querystring';

/** Something of the program that can be found again wherever it gets to. */
class T { constructor(of, i) { Object.defineProperty(this, 'of', { value: of }); this.id = `${of}.${i}`; } toString() { return `<${this.id}>`; } }
const some = (i, k) => Array.from({ length: k }, (_, j) => new T('p' + i, j)), two = (i, k) => some(i, k).map((x, j) => [x, new T('p' + i, j + 10)]);
const MAKERS = { array: some, map: (i, k) => new Map(two(i, k)), set: (i, k) => new Set(some(i, k)), object: (i, k) => Object.fromEntries(some(i, k).map((x, j) => ['k' + j, x])), iterator: (i, k) => some(i, k)[Symbol.iterator](), pairs: two, lists: (i, k) => [some(i, k)], numbers: (i, k) => [3, 1, 2].slice(0, k) };
/** A function of the program, that notes what it is called with. One that something only looks at is not called. */
const fn = (i, calls, way) => { let odd = false; return function (...a) { const s = calls[i] ??= new Set(); for (const x of a) if (!once(x)) for (const n of see(x).names) s.add(n); odd = !odd; return way ? new T('f' + i, 0) : odd; }; };
const GIFTS = { '#0': () => 0, '#1': () => 1, '-1': () => -1, new: (i) => new T('P' + i, 5), there: null, text: () => 'k0', function: (i, k, c) => fn(i, c, 1), question: (i, k, c) => fn(i, c, 0), ...MAKERS };
const plain = (o) => o === null || typeof o !== 'object' && typeof o !== 'function', once = (o) => !plain(o) && typeof o.next === 'function';
const parts = (o) => o instanceof Map ? [...o].flat() : o instanceof Set ? [...o] : Array.isArray(o) ? Array.from(o) : once(o) ? [...o] : typeof o === 'object' ? Object.entries(o).map((x) => x[1]) : [];
/** Whose things are in something, whose are inside of it, and how it looks. */
function see(o, all = []) {
  const names = new Set(), inner = new Set(), text = []; const walk = (o, depth) => {
    if (depth > 5) return; all.forEach((a, i) => { if (a === o && !plain(o) && !(o instanceof T)) names.add('P' + i); }); if (o instanceof T) { names.add(o.of); text.push(o.id); if (depth) inner.add(o.of); return; }
    if (plain(o)) { text.push(String(o)); return; } if (typeof o === 'function') { text.push('function'); return; } if (depth && once(o)) { text.push('iterator'); return; } text.push('('); for (const x of parts(o)) walk(x, depth + 1); text.push(')'); };
  walk(o, 0); return { names, inner, text: text.join(' ') };
}
const opened = (o) => !plain(o) && typeof o === 'object' && !once(o) && !(o instanceof T);

function run(call, hows, first, size, calls) {
  const a = first ? [MAKERS[first](0, size)] : []; for (const h of hows) { const i = a.length; if (h === 'there') { const x = a.length && !once(a[0]) ? parts(a[0]).find((y) => y instanceof T) : undefined; if (!x) return null; a.push(x); continue; } a.push(GIFTS[h](i, size, calls)); }
  const before = a.map((x) => opened(x) ? see(x) : null), r = call(...a), got = see(r, a), changed = [], put = {}, after = {}, views = [];
  if (hows.includes('there')) got.inner.clear();
  before.forEach((b, i) => { if (!b) return; const now = see(a[i]); after[i] = now.text; if (now.text !== b.text) { changed.push(String(i)); put[i] = [...now.names].filter((n) => !b.names.has(n)); } });
  before.forEach((b, i) => { if (!b || plain(r) || r === a[i] || r instanceof T || parts(a[i]).includes(r)) return; for (const w of [() => r.push(new T('v', 1)), () => r.add(new T('v', 1)), () => r.set('v', 1), () => r.clear(), () => { r.length = 0; }, () => { r.v = new T('v', 1); }]) try { w(); } catch { /* it has no such thing */ } if (see(a[i]).text !== after[i]) views.push(String(i)); });
  return { hows: [...hows, String(size)], gives: got.names, itself: r instanceof T ? got.names : [], inner: hows.some((h) => /^(pairs|lists|map|iterator)$/.test(h)) ? [] : got.inner, text: got.text, changed, put, after, views };
}
const pick = (n) => n === 0 ? [[]] : pick(n - 1).flatMap((l) => Object.keys(GIFTS).map((g) => [...l, g]));
function probe(from, key, call, first, most) {
  let done = 0; for (let n = 0; n <= most; n++) {
    const calls = {}, runs = [], off = first ? 1 : 0; for (const hows of pick(n)) for (const size of [2, 3]) { try { const r = run(call, hows, first, size, calls); if (r) runs.push(r); } catch { /* not like that */ } } if (!runs.length) continue;
    const by = new Map(runs.map((r) => [r.hows.join(), r])), depends = new Set(), keeps = new Set(), all = (k) => [...new Set(runs.flatMap((r) => [...r[k]]))].sort(), put = {};
    for (const r of runs) { r.hows.forEach((h, at) => { const last = at === r.hows.length - 1, other = last ? { 2: '3' }[h] : { '#0': '#1', new: 'there' }[h]; if (!other || last && !first) return; const o = by.get([...r.hows.slice(0, at), other, ...r.hows.slice(at + 1)].join()); if (!o) return; const d = last ? 'p0' : 'P' + (at + off);
      if (r.text !== o.text) depends.add(d); if (!last) for (const i of Object.keys(r.after)) if (r.after[i] !== o.after[i]) keeps.add(`${i}:${d}`); }); for (const [i, l] of Object.entries(r.put)) if (l.length) put[i] = [...new Set([...put[i] ?? [], ...l])]; }
    done++; console.log(JSON.stringify({ from, key, n: n + off, runs: runs.length, gives: all('gives'), inner: all('inner'), itself: all('itself'), asked: [], views: all('views'), changed: all('changed'), depends: [...depends], keeps: [...keeps], put, calls: Object.fromEntries(Object.entries(calls).map(([i, s]) => [i, [...s]])) }));
  }
  if (!done) console.log(JSON.stringify({ from, key, none: 'nothing that can be given' }));
}
for (const line of fs.readFileSync(0, 'utf8').split('\n').filter(Boolean)) {
  const [from, key, most] = JSON.parse(line), name = key.split(':')[0];
  if (from === 'new') { const C = globalThis[name]; probe(from, key, (...a) => new C(...a), null, most); continue; }
  if (from) { probe(from, key, name === '(next)' ? (o) => o[Symbol.iterator]().next().value : (o, ...a) => { if (typeof o[name] !== 'function') throw new Error('no'); return o[name](...a); }, from, most); continue; }
  const f = name.split('.').reduce((o, k) => o?.[k], { ...Object.fromEntries(Object.getOwnPropertyNames(globalThis).map((k) => [k, globalThis[k]])), path, url, querystring }); if (typeof f !== 'function') { console.log(JSON.stringify({ from, key, none: 'not there' })); continue; } const at = name.split('.')[0]; probe(from, key, (...a) => f.apply(globalThis[at] ?? null, a), null, most);
}
