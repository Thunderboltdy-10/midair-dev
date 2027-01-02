// What a table says that a method of a library does, and what it really did when it was called. Nothing here knows a language.
import { like } from '../../link.js';

/** Everything that can happen in the steps of a kind: what comes back, what is put where, what is called with what, and what it depends on. Things have names: `P1` is what is given second, `p1` what is in that, and `f1` what comes back from it. */
export function says(kind, n, name, kin, own) {
  const code = like(kind, n, name, kin, own), regs = new Map(), bags = new Map(), calls = new Map(), sent = new Set(), all = new Set(); let more = true;
  const at = (m, k, e = () => new Set()) => { if (!m.has(k)) m.set(k, e()); return m.get(k); }, add = (to, l) => { for (const x of l) if (!to.has(x)) { to.add(x); more = true; } };
  const bag = (o) => at(bags, o, () => ({ has: new Set(/^P/.test(o) ? ['p' + o.slice(1)] : /^f/.test(o) ? [o] : []), on: new Set(), of: new Set(), wrote: false })), reg = (r) => at(regs, r, () => ({ is: new Set(r < n ? ['P' + r] : []), on: new Set() })), ctl = new Set(), out = { is: new Set(), on: new Set() };
  const from = (d, ...l) => { for (const r of l) { add(reg(d).on, reg(r).on); add(reg(d).on, reg(r).is); } };
  while (more) { more = false; for (const [i, s] of code.entries()) { const [op, d, ...a] = s;
    if (op === 'move' || op === 'sift' || op === 'lacks') { add(reg(d).is, reg(a[0]).is); add(reg(d).on, reg(a[0]).on); }
    else if (op === 'make' || op === 'func') add(reg(d).is, ['N' + i]); else if (op === 'work' || op === 'mix' || op === 'test') { from(d, ...a.slice(1)); if (op === 'mix') for (const r of a.slice(1)) add(reg(d).is, reg(r).is); }
    else if (op === 'take' || op === 'nth' || op === 'get') { from(d, a[0]); if (op !== 'get') from(d, a[1]); for (const o of reg(a[0]).is) { if (op === 'get' && a[1] === '.of') { add(reg(d).is, bag(o).of); continue; } if (op === 'get' && a[1] === '.order') { add(reg(d).is, [`order of ${o}`]); continue; } add(reg(d).is, bag(o).has); add(reg(d).on, bag(o).on); add(reg(d).on, bag(o).has); } }
    else if (op === 'fill' || op === 'put') { const v = op === 'fill' ? a[1] : a[1]; for (const o of reg(d).is) { if (a[0] === '^') continue; bag(o).wrote = true; if (a[0] === '.of') { add(bag(o).of, reg(v).is); continue; } add(bag(o).has, reg(v).is); add(bag(o).on, reg(v).on); add(bag(o).on, reg(v).is); add(bag(o).on, ctl); if (op === 'fill') { add(bag(o).on, reg(a[0]).on); add(bag(o).on, reg(a[0]).is); } } }
    else if (op === 'apply') { const l = a.slice(1).flatMap((r) => [...reg(r).is]); for (const f of reg(a[0]).is) { add(at(calls, f), l); if (/^P/.test(f)) add(reg(d).is, ['f' + f.slice(1)]); } from(d, ...a); }
    else if (op === 'send') { sent.add(a[1]); from(d, a[0], ...a.slice(2)); add(reg(d).is, a.slice(2).length ? [] : []); } else if (op === 'branch') { add(ctl, reg(d).on); add(ctl, reg(d).is); } else if (op === 'ret') { add(out.is, reg(d).is); add(out.on, reg(d).on); } else if (op === 'fail') { add(ctl, reg(d).on); }
  } }
  const reach = (l) => { const s = new Set(), todo = [...l]; while (todo.length) { const x = todo.pop(); if (s.has(x)) continue; s.add(x); todo.push(...bag(x).has); } return s; }, back = reach(out.is), on = new Set([...out.on, ...ctl, ...[...back].flatMap((x) => [x, ...bag(x).on])]);
  return { itself: out.is, gives: back, on, sent, calls: (i) => reach(calls.get('P' + i) ?? []), calledWith: calls, put: (i) => reach(bag('P' + i).has), keeps: (i) => new Set([...bag('P' + i).on, ...reach(bag('P' + i).has)]), changes: (i) => bag('P' + i).wrote, inner: new Set([...out.is].flatMap((x) => /^[PNf]/.test(x) ? [...reach(bag(x).has)] : [])), views: new Set([...back].flatMap((x) => [x, ...bag(x).of])) };
}

/** Everything that really happened and that the table leaves out. Where the reader of a language asks for the text itself, it is `spoken`, and in what is kept in an order the things in it have been compared when they came in. */
export function gaps(said, was, { spoken = false, kept = false } = {}) {
  const l = [], same = (x, s) => s.has(x) || /^p/.test(x) && s.has('P' + x.slice(1)) || /^P/.test(x) && s.has('p' + x.slice(1)), out = (what, x) => l.push(`${what} ${x}`);
  for (const x of was.gives) if (!same(x, said.gives)) out('gives back', x);
  for (const x of was.itself) if (same(x, said.gives) && !same(x, said.itself)) out('gives back something that has', `${x} instead of it`);
  for (const x of was.inner) if (same(x, said.gives) && !same(x, said.inner)) out('gives back something with', x);
  for (const [i, s] of Object.entries(was.put)) for (const x of s) if (!same(x, said.put(i))) out(`puts into ${i}`, x);
  for (const i of was.changed) if (!said.changes(i)) out('changes', i);
  for (const [i, s] of Object.entries(was.calls)) for (const x of s) if (!same(x, said.calls(i))) out(`calls ${i} with`, x);
  for (const i of Object.keys(was.calls)) if (!said.calledWith.has('P' + i) && !said.calledWith.has('p' + i)) out('calls', i);
  for (const i of was.views) if (!said.views.has('P' + i)) out('what comes back still belongs to', i);
  for (const x of was.depends) if (!same(x, said.on)) out('the answer depends on', x);
  for (const x of was.keeps) { const [i, y] = x.split(':'); if (!same(y, said.keeps(i))) out(`what is in ${i} depends on`, y); }
  for (const x of was.asked) { const k = { toString: 'toString/0', compareTo: 'compareTo/1' }[x]; if (k && !said.sent.has(k) && !(x === 'toString' ? spoken : kept)) out('asks things for', x); }
  return l;
}

/** Everything that was called in a language in which nobody writes down what something is. What only works something out has nothing in it and gives back nothing that is somebody's. */
export function compare(got, find, kin) {
  const done = [], none = []; for (const r of got) {
    if (r.none) { none.push(r); continue; } let { kind, n, own, name } = find(r); const work = /^(work|kind|length)/.test(kind) && !kind.includes('/') && !r.from; if (kind.startsWith('length') && !r.from) kind = 'length';
    done.push({ key: `${r.from || 'call'}.${r.key}`, kind: `${kind}/${n}`, was: r, gaps: r.n > n ? [`takes ${r.n} things`] : gaps(work ? nothing : says(kind, n, name, kin, own), r, { spoken: true, kept: true }) });
  }
  return { done, none };
}
const nothing = { itself: new Set(), gives: new Set(), inner: new Set(), on: { has: () => true }, sent: new Set(), calls: () => new Set(), calledWith: new Map(), put: () => new Set(), keeps: () => new Set(), changes: () => false, views: new Set() };
