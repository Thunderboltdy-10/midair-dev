// Which steps of a piece of work matter for one thing that is kept? Everything else may change without that thing coming out differently.
//
// A step is { t, w, r } with its text, what it puts something into and what it looks at. It may also have:
//   go     it calls this function of the program, which has steps of its own; `later` if that may still be at work when the next step is taken
//   all    a word for it. Others may run now, or nothing may come after it. So its place matters for everything, but what it says matters only for what it
//          puts something into, and that is looked at by itself
//   exit   what comes after it in the same function may not happen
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
    const { order, loose, meant, index, same } = look(x), rel = new Set(), after = new Map([[x, new Set([name])]]), before = new Map(), always = new Set(); let more = true;
    const grow = (to, from) => { for (const n of from) if (!to.has(n)) { to.add(n); more = true; } return to; };
    for (const u of loose) { rel.add(u); each(stepsOf(u), (s) => { for (const r of s.r) for (const n of meant(r)) always.add(n); for (const n of s.w ?? []) if (n === name) always.add(n); }); }
    /** `need` is what somebody looks at afterwards. It grows on the way from the end to the beginning. */
    const visit = (list, need, follows, full) => {
      const out = []; let any = false; const want = (refs) => { for (const r of refs) for (const n of meant(r)) need.add(n); };
      for (let i = list.length - 1; i >= 0; i--) { const s = list[i];
        if (s.of) {
          let f = follows, parts; if (s.loop) { for (;;) { const size = need.size; parts = s.of.toReversed().map(([n, l]) => [n, visit(l, need, f, full)]); const g = f || parts.some(([, r]) => r.any); if (full || parts.some(([, r]) => r.out.length)) want(s.r); if (need.size === size && g === f) break; f = g; } } // what comes around again looks at what was done before
          else { const was = [...need]; parts = s.of.toReversed().map(([n, l]) => { const k = new Set(was), r = visit(l, k, f, full); for (const x of k) need.add(x); return [n, r]; }); }
          if (!full && !parts.some(([, r]) => r.out.length)) continue; want(s.r); out.push('end'); for (const [n, r] of parts) { out.push(...r.out, n); any ||= r.any; } out.push(s.t); if (any || full) follows = true; continue;
        }
        const puts = s.w?.some((n) => need.has(n) || always.has(n)), calls = s.go && rel.has(s.go);
        if (s.go) { let a = after.get(s.go); if (!a) after.set(s.go, a = new Set()); grow(a, need); }
        if (full || puts || calls) { want(s.r); if (calls) { const b = before.get(s.go) ?? []; for (const n of b) need.add(n); if (s.later) grow(always, b); } out.push(s.t); any = true; follows = true; }
        else if (s.all) { out.push(s.all); any = true; follows = true; } else if (s.exit && follows) out.push(s.t); }
      return { any, out }; };
    // All of these only grow, so a function has to be looked at again only if one of them has become larger.
    const text = new Map(), done = new Map(), state = (u, i) => { let n = always.size + ',' + (after.get(u)?.size ?? -1); for (const y of i.go) n += ',' + (before.get(y)?.size ?? -1) + (rel.has(y) ? '+' : ''); return n; };
    while (more) { more = false; for (const u of order) { const i = index.get(u), a = after.get(u); if (!a && !i.all) continue; const now = state(u, i); if (done.get(u) === now) continue; done.set(u, now); const need = new Set(a ?? []); if (!i.all && !rel.has(u) && ![...i.w].some((n) => need.has(n) || always.has(n)) && ![...i.go].some((y) => rel.has(y))) { let b = before.get(u); if (!b) before.set(u, b = new Set()); grow(b, need); for (const y of i.go) { let c = after.get(y); if (!c) after.set(y, c = new Set()); grow(c, need); } continue; }
      const r = visit(stepsOf(u), need, false, loose.has(u)); let b = before.get(u); if (!b) before.set(u, b = new Set()); grow(b, need); if (r.any && !rel.has(u)) { rel.add(u); more = true; } text.set(u, r.out.reverse().join('\n')); } }
    if (![...rel].some((u) => index.get(u).w.has(name))) return null;
    const ids = new Map(), all = [...text].filter(([u]) => rel.has(u)).map(([u, t]) => `${u === x ? 'begin' : u.type ? 'start' : nameOf.get(u)}:\n${t}`).join('\n\n').replace(/‹[^›]*›/g, (n) => { let i = ids.get(n); if (i === undefined) ids.set(n, i = ids.size); return `‹${i}›`; });
    let d = same.get(all); if (!d) same.set(all, d = hash(all)); return { text: all, digest: d };
  };
}
