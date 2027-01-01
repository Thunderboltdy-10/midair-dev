// Which steps of a piece of work matter for one thing that is kept? Everything else may change without that thing coming out differently.
//
// A step is { t, w, r } with its text, what it puts something into and what it looks at. It may also be:
//   go    it calls a function of the program, which has steps of its own
//   all   it concerns everything: others may run now, or the work may be over
//   exit  what comes after it in the same function may not happen
// A box is { t, r, of: [[name, steps], ...], loop } with steps that are taken on a condition, or several times.

/** All steps of a list as a text, for people who look at it, and for what has to be the same as a whole. */
export const flat = (list) => list.flatMap((s) => s.of ? [s.t, ...s.of.flatMap(([name, l], i) => [...i || name ? [name] : [], ...flat(l)]), 'end'] : [s.t]).join('\n');

/** @param {{stepsOf: (x: any) => any[], reach: (x: any) => Set<any>, nameOf: Map<any, string>, fieldOf: Map<string, [string, string]>, system: (name: string) => [string, string | null] | null, apart: (a: string, b: string) => boolean, hash: (s: string) => string}} o */
export function slicer({ stepsOf, reach, nameOf, fieldOf, system, apart, hash }) {
  const each = (list, f) => { for (const s of list) { f(s); if (s.of) for (const [, l] of s.of) each(l, f); } };
  const about = new Map();
  /** Everything about one beginning that does not depend on what is asked. */
  const look = (x) => {
    let a = about.get(x); if (a) return a; const order = [x], seen = new Set(order); for (const u of order) each(stepsOf(u), (s) => { if (s.go && !seen.has(s.go)) { seen.add(s.go); order.push(s.go); } });
    // What can be reached without a step that says so is taken as a whole.
    const loose = new Set([...reach(x)].filter((u) => !seen.has(u))); for (const u of loose) order.push(u);
    const names = new Set(), sites = new Map(), outside = []; for (const u of order) each(stepsOf(u), (s) => { for (const n of s.w ?? []) names.add(n); });
    for (const n of names) { const f = fieldOf.get(n); if (f) { let l = sites.get(f[0]); if (!l) sites.set(f[0], l = []); l.push([n, f[1]]); } const o = system(n); if (o) outside.push([n, ...o]); }
    const memo = new Map(), meant = (r) => { let l = memo.get(r); if (l) return l; if (r[0] === '<') { const i = r.indexOf('|'), role = r.slice(1, i), f = r.slice(i + 1); l = outside.filter(([, q, g]) => q === role && (f === '*' || g === null || !apart(f, g))).map(([n]) => n); } else { const f = fieldOf.get(r); l = f ? (sites.get(f[0]) ?? []).filter(([, g]) => g === f[1] || g === '*' || f[1] === '*').map(([n]) => n) : names.has(r) ? [r] : []; } memo.set(r, l); return l; };
    const index = new Map(order.map((u) => { const w = new Set(), go = new Set(); let all = loose.has(u); each(stepsOf(u), (s) => { for (const n of s.w ?? []) w.add(n); if (s.go) go.add(s.go); all ||= !!s.all; }); return [u, { w, go, all }]; }));
    about.set(x, a = { order, loose, meant, index, same: new Map() }); return a;
  };
  /** What this beginning does to one thing that is kept. Null if nothing in the steps says how. */
  return (x, name) => {
    const { order, loose, meant, index, same } = look(x), need = new Set([name]), rel = new Set(); let more = true;
    const want = (refs) => { for (const r of refs ?? []) for (const n of meant(r)) if (!need.has(n)) { need.add(n); more = true; } };
    const wanted = (s) => s.all || s.w?.some((n) => need.has(n)) || s.go && rel.has(s.go), holds = (l) => l.some((s) => s.of ? s.of.some(([, k]) => holds(k)) : wanted(s));
    const visit = (list, follows, full) => { // from the end to the beginning, because a way out only matters if something comes after it
      const out = []; let any = false; for (let i = list.length - 1; i >= 0; i--) { const s = list[i];
        if (s.of) { const f = follows || s.loop && s.of.some(([, l]) => holds(l)), in1 = s.of.map(([n, l]) => [n, visit(l, f, full)]); if (!full && !in1.some(([, r]) => r.out.length)) continue; want(s.r); out.push('end'); for (const [n, r] of in1.reverse()) { out.push(...r.out, n); any ||= r.any; } out.push(s.t); if (in1.some(([, r]) => r.any) || full) follows = true; }
        else if (full || wanted(s) || s.exit && follows) { want(s.r); out.push(s.t); if (!s.exit || s.all) { any = true; follows = true; } } }
      return { any, out }; };
    let text = new Map(); for (const u of order) if (index.get(u).all) rel.add(u);
    while (more) { more = false; text = new Map(); for (const u of order) { const i = index.get(u); if (!i.all && !rel.has(u) && ![...i.w].some((n) => need.has(n)) && ![...i.go].some((y) => rel.has(y))) continue; const r = visit(stepsOf(u), false, loose.has(u)); if (r.any && !rel.has(u)) { rel.add(u); more = true; } text.set(u, r.out.reverse().join('\n')); } }
    if (!need.size || ![...rel].some((u) => index.get(u).w.has(name))) return null;
    const key = [...need].sort().join('\n'); if (same.has(key)) return same.get(key);
    const ids = new Map(), all = [...text].filter(([u]) => rel.has(u)).map(([u, t]) => `${u === x ? 'begin' : u.type ? 'start' : nameOf.get(u)}:\n${t}`).join('\n\n').replace(/‹[^›]*›/g, (n) => { let i = ids.get(n); if (i === undefined) ids.set(n, i = ids.size); return `‹${i}›`; });
    const r = { text: all, digest: hash(all) }; same.set(key, r); return r;
  };
}
