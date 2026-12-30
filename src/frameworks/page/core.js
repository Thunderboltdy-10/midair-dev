// In the page. midair has already put new code into the functions a framework holds; what is
// left is to have it draw again. Each framework's file here exports some of:
//   see()        called whenever the framework draws with one of our functions
//   again()      everything drawn that way is out of date
//   hold(run)    for components that run only once: returns [what the framework gets, how to start
//                it afresh]. It calls run(place(parent, props), args), and hands the place on to
//                the components inside it through the framework's own context.
import { $r } from '../../runtime/core.js';
const all = [], held = new Map(); let now = null;
$r.see = {}; $r.hold = {};
export function use(name, f) {
  if (f.see) $r.see[name] = f.see; all.push(f);
  if (f.hold) $r.hold[name] = (c) => {
    const places = new Set(), [w, fresh] = f.hold(run, (up, props) => { const p = { c, up, props, vars: new Map(), kids: new Set(), late: !!up && now !== up, old: up?.old ? match(up.old, c, props) : null }; up?.kids.add(p); places.add(p); return p; }, (p) => { places.delete(p); p.up?.kids.delete(p); });
    held.set(w, () => { for (const p of places) p.old ??= remember(p); fresh(); }); return w;
  };
}
// A component that starts afresh begins with what it had, and so do the components in it.
function run(p, args) {
  const up = now, old = p.old; now = p; p.vars = new Map();
  try { return p.c(...args); } finally { now = up; if (old) setTimeout(() => { if (p.old === old) p.old = null; }); }
}
const values = (o) => { try { return o && typeof o === 'object' ? Object.fromEntries(Object.keys(o).map((k) => [k, o[k]])) : {}; } catch { return {}; } };
const remember = (p) => ({ c: p.c, vars: p.vars, late: p.late, props: values(p.props), kids: [...p.kids].map(remember) });
/** Which of the old components was this one? The one that was given the same; or by order, as long as nothing was put in between later. */
function match(old, c, props) {
  const l = old.kids.filter((k) => k.c === c && !k.taken), is = values(props), n = Object.keys(is), same = n.length ? l.filter((k) => n.every((x) => typeof is[x] === 'function' || k.props[x] === is[x])) : [];
  const k = same.length === 1 ? same[0] : l.some((x) => x.late) && l.length > 1 ? null : same[0] ?? l[0]; if (k) k.taken = true; return k ?? null;
}
$r.begin = (k, make) => {
  if (now === null) return make();
  const v = now.old?.vars.has(k) ? now.old.vars.get(k) : make();
  if (!(typeof Node === 'function' && v instanceof Node)) now.vars.set(k, v); // a piece of the page belongs to the old one
  return v;
};
let done = 0;
$r.on((e) => {
  if (e.type !== 'updated') return;
  for (const f of new Set(($r.remounts ?? []).slice(done).map((g) => g()))) held.get(f)?.(); done = $r.remounts?.length ?? 0;
  for (const f of all) f.again?.(e);
});
