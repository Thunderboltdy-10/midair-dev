// From what a translator of some language writes to the form that the core takes (core/Midair/Program.lean). Nothing here knows a language.
//
// A translator gives { roles, fns, vars, asks, known }, where steps are lists such as ['get', d, o, 'name'] with the names of functions, variables and fields
// as texts. What the library of a language does comes from a few kinds, which are the same everywhere (`kinds`): a list of Python and one of Java are
// both something that things are put into and taken out of.
import { createHash } from 'node:crypto';

const OPS = { const: 'rt', move: 'rr', work: 'rt*', make: 'rt', func: 'rf*', held: 'rn', get: 'rrt', put: 'rtr', take: 'rrr', fill: 'rrr', read: 'rv', write: 'vr', call: 'rf+', send: 'rrt+', apply: 'rr+', ask: 'rt+', branch: 'rl', jump: 'l', ret: 'r', fail: 'r', wait: '', mix: 'rt*', nth: 'rrrt' }, NUM = Object.fromEntries(Object.keys(OPS).map((k, i) => [k, i]));

/** What something in a library does to what it is called on (`0`) and with. Steps of a function with that many parameters. */
export const kinds = {
  /** Something new, with everything in it that it is given. */
  new: (n, t) => [['make', n, t], ['read', n + 1, t], ['put', n, '^', n + 1], ...range(n).flatMap((i) => [['work', n + 2, t], ['fill', n, n + 2, i]]), ['ret', n]],
  /** Something new with what was in those that it is given, such as a copy or a part. */
  copy: (n, t) => [['make', n, t], ['read', n + 1, t], ['put', n, '^', n + 1], ['work', n + 2, t, ...range(n)], ...range(n).flatMap((i) => [['take', n + 3, i, n + 2], ['fill', n, n + 2, n + 3]]), ['ret', n]],
  /** Gives back something that is in it. */
  look: (n, t) => [['work', n, t, ...range(n).slice(1)], ['take', n + 1, 0, n], ['ret', n + 1]],
  /** Something is put into it or taken out, and perhaps given back. */
  change: (n, t) => [['work', n, t, ...range(n).slice(1)], ['take', n + 1, 0, n], ...(n > 1 ? range(n).slice(1) : [n]).map((i) => ['fill', 0, n, i]), ['ret', n + 1]],
  /** Something is taken out, and perhaps given back. What says which one is not put into it. */
  drop: (n, t) => [['work', n, t, ...range(n).slice(1)], ['take', n + 1, 0, n], ['fill', 0, n, n], ['ret', n + 1]],
  /** Something is put into it, at a place that has nothing to do with what it is. */
  add: (n, t) => [['work', n, t, ...range(n).slice(1, -1)], ['fill', 0, n, n - 1], ['ret', n]],
  /** The same, and gives back the thing itself, to go on with. */
  chain: (n, t) => [...kinds.change(n, t).slice(0, -1), ['ret', 0]],
  /** Everything in others is put into it. */
  join: (n, t) => [['work', n, t, ...range(n).slice(1)], ...range(n).slice(1).flatMap((i) => [['take', n + 1, i, n], ['fill', 0, n, n + 1]]), ['ret', n]],
  /** Calls what it is given last with everything that is in it, where that is, and the thing itself, and puts what comes back into something new. */
  each: (n, t) => [['make', n, t], ['read', n + 1, t], ['put', n, '^', n + 1], ['work', n + 2, t], ['branch', n + 2, 9], ['take', n + 3, 0, n + 2], ['apply', n + 4, n - 1, n + 3, n + 2, 0], ['fill', n, n + 2, n + 4], ['fill', n, n + 2, n + 3], ['ret', n]],
  /** Puts what is in it in an order, which the function that it is given last says. */
  order: (n, t) => [['work', n, t], ['take', n + 1, 0, n], ['apply', n + 2, n - 1, n + 1, n + 1], ['fill', 0, n + 2, n + 1], ['ret', n]],
  /** Calls what it is given last with each name and what it stands for. */
  both: (n, t) => [['work', n, t], ['take', n + 1, 0, n], ['work', n, 'name', n + 1], ['apply', n + 2, n - 1, n, n + 1], ['fill', 0, n, n + 2], ['ret', n]],
  /** Calls what it is given last with pairs of each name and what it stands for, and puts what comes back into something new. */
  duo: (n, t, [, pair], own) => [['work', n, t], ['take', n + 1, 0, n], ['make', n + 2, pair], ['read', n + 3, pair], ['put', n + 2, '^', n + 3], ['fill', n + 2, n, n + 1], ['apply', n + 4, n - 1, n + 2], ['make', n + 5, own], ['read', n + 3, own], ['put', n + 5, '^', n + 3], ...[n + 1, n + 2, n + 4].map((x) => ['fill', n + 5, n, x]), ['ret', n + 5]],
  /** Begins with what it is given first, and goes on with what the function that it is given last makes of this and of everything that is in it. */
  fold: (n, t) => [['work', n, t], ['take', n + 1, 0, n], ['move', n + 2, n > 2 ? 1 : n + 1], ['branch', n, 6], ['apply', n + 2, n - 1, n + 2, n + 1], ['jump', 3], ['ret', n + 2]],
  /** Something new with lists of what is in it, as the function that it is given last says. */
  groups: (n, t, [list, , map], own, to = map) => [['work', n, t], ['take', n + 1, 0, n], ['make', n + 2, list], ['read', n + 3, list], ['put', n + 2, '^', n + 3], ['fill', n + 2, n, n + 1], ['apply', n + 4, n - 1, n + 1], ['make', n + 5, to], ['read', n + 3, to], ['put', n + 5, '^', n + 3], ['fill', n + 5, n + 4, n + 2], ['ret', n + 5]],
  /** The same, when there are two. */
  parts: (n, t, kin) => kinds.groups(n, t, kin, t, kin[1]),
  /** Something new with what was in it, and with what it is given besides. */
  more: (n, t, _, own) => [['make', n, own], ['read', n + 1, own], ['put', n, '^', n + 1], ['work', n + 2, t], ['take', n + 3, 0, n + 2], ['fill', n, n + 2, n + 3], ...range(n).slice(1).map((i) => ['fill', n, n + 2, i]), ['ret', n]],
  /** Something new with what is in those that are in those that it is given. */
  flat: (n, t, _, own) => [['make', n, own], ['read', n + 1, own], ['put', n, '^', n + 1], ['work', n + 2, t, ...range(n)], ...range(n).flatMap((i) => [['take', n + 3, i, n + 2], ['fill', n, n + 2, n + 3], ['take', n + 4, n + 3, n + 2], ['fill', n, n + 2, n + 4]]), ['ret', n]],
  /** Puts in what it is given, or what the function that it is given last makes of this and of what is there. */
  merge: (n, t) => [['work', n, t, 1], ['take', n + 1, 0, n], ['move', n + 2, 2], ['branch', n + 1, 5], ['apply', n + 2, n - 1, n + 1, 2], ['fill', 0, n, n + 2], ['ret', n + 2]],
  /** Gives back what is there, or what the function that it is given last makes. */
  or: (n, t) => [['work', n, t, ...range(n).slice(1, -1)], ['take', n + 1, 0, n], ['branch', n + 1, 4], ['apply', n + 1, n - 1], ['ret', n + 1]],
  /** Gives back the thing itself, or what the function that it is given last makes. */
  else: (n, t) => [['work', n, t], ['take', n + 1, 0, n], ['branch', n + 1, 5], ['apply', n + 2, n - 1], ['ret', n + 2], ['ret', 0]],
  /** Gives back what is there, or puts in what the function that it is given makes. */
  make: (n, t) => [['work', n, t, 1], ['take', n + 1, 0, n], ['branch', n + 1, 6], ['apply', n + 2, n - 1, 1, n + 1], ['fill', 0, n, n + 2], ['ret', n + 2], ['ret', n + 1]],
  /** Gives back something that is in it, or else what it is given last. */
  pick: (n, t) => [['work', n, t, ...range(n).slice(1)], ['take', n + 1, 0, n], ['branch', n + 1, 4], ['move', n + 1, n - 1], ['ret', n + 1]],
  /** Gives back what is there, or puts in what it is given last. */
  put: (n, t) => [['work', n, t, 1], ['take', n + 1, 0, n], ['branch', n + 1, 5], ['fill', 0, n, n - 1], ['move', n + 1, n - 1], ['ret', n + 1]],
  /** Something new with the names that are in it, without what they stand for. */
  keys: (n, t, [list]) => [['work', n, t], ['take', n + 1, 0, n], ['work', n, 'name', n + 1], ['make', n + 2, list], ['read', n + 3, list], ['put', n + 2, '^', n + 3], ['fill', n + 2, n, n], ['ret', n + 2]],
  /** Something new with pairs of what is in those that it is given. */
  pairs: (n, t, [list, pair]) => [['make', n, list], ['read', n + 1, list], ['put', n, '^', n + 1], ['work', n + 2, t], ['make', n + 3, pair], ['read', n + 1, pair], ['put', n + 3, '^', n + 1], ...range(n).flatMap((i) => [['take', n + 4, i, n + 2], ['fill', n + 3, n + 2, n + 4]]), ['fill', n, n + 2, n + 3], ['ret', n]],
  /** Something new that always has something in it, which the function that it is given makes. */
  filled: (n, t) => [['make', n, t], ['read', n + 1, t], ['put', n, '^', n + 1], ['work', n + 2, t], ['apply', n + 3, 0], ['fill', n, n + 2, n + 3], ['ret', n]],
  /** Something that was made from a text, as deep as it likes. */
  data: (n, t, _, own) => [['work', n + 2, 'from', ...range(n)], ['make', n, own], ['read', n + 1, own], ['put', n, '^', n + 1], ['fill', n, n + 2, n + 2], ['fill', n, n + 2, n], ['ret', n]],
  /** How much is in it. */
  length: (n, t) => [['work', n, t], ['take', n + 1, 0, n], ['work', n, t, n + 1], ['ret', n]],
  /** How much is in a list, or in something that may be one. Whatever else has a name in it does not matter. */
  count: (n, t) => [['work', n, t], ['get', n + 1, 0, '[#'], ['work', n, t, n + 1], ['ret', n]],
  /** Everything that it is given is put into it. */
  adds: (n, t) => [['work', n, t], ...range(n).slice(1).map((i) => ['fill', 0, n, i]), ['ret', n]],
  /** Something is put into it and taken out, which is given back in something new. */
  cut: (n, t, _, own) => [...kinds.change(n, t).slice(0, -1), ['make', n + 2, own], ['read', n + 3, own], ['put', n + 2, '^', n + 3], ['fill', n + 2, n, n + 1], ['ret', n + 2]],
  /** Something new with those that it is given, or what is in them. */
  concat: (n, t, _, own) => [['make', n, own], ['read', n + 1, own], ['put', n, '^', n + 1], ['work', n + 2, t], ...range(n).flatMap((i) => [['take', n + 3, i, n + 2], ['fill', n, n + 2, n + 3], ...(i ? [['fill', n, n + 2, i]] : [])]), ['ret', n]],
  /** Something that depends on everything in it. */
  deep: (n, t) => [['work', n, t, ...range(n)], ['ret', n]],
  /** Gives back the one of which the function that it is given last says so. */
  find: (n, t) => [['work', n, t], ['take', n + 1, 0, n], ['apply', n + 2, n - 1, n + 1, n, 0], ['branch', n + 2, 6], ['jump', 0], ['ret', n], ['ret', n + 1]],
  /** Calls the function with everything that is in it, and puts what is in those that come back into something new. */
  every: (n, t, _, own) => [['make', n, own], ['read', n + 1, own], ['put', n, '^', n + 1], ['work', n + 2, t], ['branch', n + 2, 6], ['jump', 11], ['take', n + 3, 0, n + 2], ['apply', n + 4, n - 1, n + 3, n + 2, 0], ['take', n + 5, n + 4, n + 2], ['fill', n, n + 2, n + 5], ['fill', n, n + 2, n + 4], ['ret', n]],
  /** Goes on with what the function that it is given first makes of what it had and of everything that is in it. */
  reduce: (n, t) => [['work', n, t], ['take', n + 1, 0, n], ['move', n + 2, n > 2 ? 2 : n + 1], ['branch', n, 5], ['ret', n + 2], ['take', n + 1, 0, n], ['apply', n + 2, 1, n + 2, n + 1, n, 0], ['jump', 3]],
  /** Something new with the names that are in it, which can be anything. */
  names: (n, t, [list]) => [['work', n, t], ['take', n + 1, 0, n], ['make', n + 2, list], ['read', n + 3, list], ['put', n + 2, '^', n + 3], ['fill', n + 2, n, n + 1], ['ret', n + 2]],
  /** One name that is in it, and what it stands for. */
  duple: (n, t, [, pair]) => [['work', n, t], ['take', n + 1, 0, n], ['make', n + 2, pair], ['read', n + 3, pair], ['put', n + 2, '^', n + 3], ['fill', n + 2, n, n + 1], ['ret', n + 2]],
  /** Everything in others is put into the first, which is given back. */
  assign: (n, t) => [...kinds.join(n, t).slice(0, -1), ['ret', 0]],
  /** Something that is there later: what it is given, or what that is later. */
  later: (n, t, _, own) => [['make', n, own], ['read', n + 1, own], ['put', n, '^', n + 1], ['get', n + 2, 0, 'value'], ['branch', n + 2, 6], ['move', n + 2, 0], ['put', n, 'value', n + 2], ['get', n + 3, 0, 'error'], ['put', n, 'error', n + 3], ['ret', n]],
  failed: (n, t, _, own) => [['make', n, own], ['read', n + 1, own], ['put', n, '^', n + 1], ['put', n, 'error', 0], ['ret', n]],
  /** What it is now that it is there. */
  now: (n) => [['get', n, 0, 'value'], ['branch', n, 3], ['move', n, 0], ['get', n + 1, 0, 'error'], ['branch', n + 1, 6], ['ret', n], ['fail', n + 1]],
  /** When it is there, goes on with what the function makes of it, and if it has failed, with what the second one makes of that. */
  then: (n, t, _, own) => [['wait'], ['get', n, 0, 'value'], ['branch', n, 4], ['move', n, 0], ['make', n + 1, own], ['read', n + 2, own], ['put', n + 1, '^', n + 2], ['get', n + 3, 0, 'error'], ['branch', n + 3, 15], ['apply', n + 4, 1, n], ['get', n + 5, n + 4, 'value'], ['branch', n + 5, 13], ['move', n + 5, n + 4], ['put', n + 1, 'value', n + 5], ['ret', n + 1],
    ...(n > 2 ? [['apply', n + 4, 2, n + 3], ['get', n + 5, n + 4, 'value'], ['branch', n + 5, 19], ['move', n + 5, n + 4], ['put', n + 1, 'value', n + 5]] : [['put', n + 1, 'error', n + 3]]), ['ret', n + 1]],
  catch: (n, t, _, own) => [['wait'], ['get', n + 3, 0, 'error'], ['branch', n + 3, 4], ['ret', 0], ['make', n + 1, own], ['read', n + 2, own], ['put', n + 1, '^', n + 2], ['apply', n + 4, 1, n + 3], ['get', n + 5, n + 4, 'value'], ['branch', n + 5, 11], ['move', n + 5, n + 4], ['put', n + 1, 'value', n + 5], ['ret', n + 1]],
  finally: (n) => [['wait'], ['apply', n, 1], ['ret', 0]],
  /** When all of them are there. */
  all: (n, t, [list], own) => [['wait'], ['make', n, own], ['read', n + 1, own], ['put', n, '^', n + 1], ['make', n + 2, list], ['read', n + 1, list], ['put', n + 2, '^', n + 1], ['work', n + 3, t], ['take', n + 4, 0, n + 3], ['get', n + 5, n + 4, 'value'], ['branch', n + 5, 12], ['move', n + 5, n + 4], ['fill', n + 2, n + 3, n + 5], ['get', n + 5, n + 4, 'error'], ['put', n, 'error', n + 5], ['put', n, 'value', n + 2], ['ret', n]],
  /** Gives back the same. */
  same: (n) => [['ret', 0]],
};
const range = (n) => Array.from({ length: n }, (_, i) => i);

/** @param {{roles?: string[], fns: any[], vars?: any[], asks?: Record<string, any>, classes?: Record<string, Record<string, string>>, entry?: string[], parts?: any[]}} p one process, or `parts` with one for each. A step in one of them can name a variable of another: `role:name`. */
export function link(p, { app, build }) {
  const texts = [], at = new Map(), text = (t) => { t = String(t); let i = at.get(t); if (i === undefined) { i = texts.length; texts.push(t); at.set(t, i); } return i; }; text('');
  const parts = (p.parts ?? [p]).map(whole), roles = parts.map((x) => x.role), list = [], vs = [], asks = []; let fs = 0, gs = 0; for (const x of parts) { x.fs = fs; x.gs = gs; fs += x.fns.length; gs += x.vars.length; }
  const missing = (what, n) => { throw new Error(`midair: no ${what} ${n}`); };
  for (const [r, x] of parts.entries()) {
    const far = (n) => { const o = parts.find((y) => n.startsWith(y.role + ':')), i = o?.varAt.get(n.slice(o.role.length + 1)); return i === undefined ? missing('variable', n) : o.gs + i; };
    const v = (n) => x.varAt.has(n) ? x.gs + x.varAt.get(n) : far(n), f = (n) => x.fnAt.has(n) ? x.fs + x.fnAt.get(n) : missing('function', n);
    const step = (s) => { const form = OPS[s[0]]; if (form === undefined) missing('step', s[0]); const out = [NUM[s[0]]]; let k = 1; for (const c of form) { if (c === '*') while (k < s.length) out.push(s[k++]); else if (c === '+') while (k < s.length) { const a = s[k++]; out.push(Array.isArray(a) ? [text(a[0]), a[1]] : a); } else { const x = s[k++]; out.push(c === 't' ? text(x) : c === 'f' ? f(x) : c === 'v' ? v(x) : x); } } return out; };
    for (const y of x.fns) list.push([text(y.name), r, y.params, (y.root ? 1 : 0) + (y.start ? 2 : 0) + (y.this ? 4 : 0) + (y.endless ? 8 : 0) + (y.quiet ? 16 : 0) + (y.typed ? 32 : 0), (y.names ?? []).map(text), y.code.map(step), y.tries ?? []]);
    for (const [n, a] of Object.entries(x.asks)) asks.push([text(n), (a.looks ? 1 : 0) + (a.calm ? 2 : 0) + (a.plain ? 4 : 0) + (a.timer ? 8 : 0) + (a.there ? 16 : 0) + (a.later ? 32 : 0) + (a.shown ? 64 : 0), (a.reads ?? []).map(text), (a.writes ?? []).map(text), r]);
    for (const y of x.vars) vs.push([text(y.name), r, text(y.form ?? '')]);
  }
  return [1, app, build, roles, texts, list, vs, asks];
}
/** One process, with everything from the library that it uses. */
function whole(p) {
  const fns = [...p.fns], vars = [...p.vars ?? []], fnAt = new Map(fns.map((f, i) => [f.name, i])), varAt = new Map(vars.map((v, i) => [v.name, i]));
  const made = new Set(['new', 'copy', 'each']), kin = (own) => p.kin?.[own] ?? ['list', p.classes?.pair ? 'pair' : 'list', 'map'];
  // With `#` after the kind, what is gone through is a list, of which only the numbered places count.
  const nth = (s) => s[0] === 'take' ? ['nth', ...s.slice(1), '[#'] : s, like = (kind, ...l) => { const k = kind.replace('#', ''); if (!kinds[k]) throw new Error('midair: no kind ' + k); const c = kinds[k](...l); return k === kind ? c : c.map(nth); };
  const lib = (kind, name, n) => { const id = `${name}/${kind}/${n}`; if (!fnAt.has(id)) { fnAt.set(id, fns.length); fns.push({ name: id, quiet: true, params: n, code: like(kind, n, made.has(kind.replace('#', '')) ? name.split('.')[0] : name, kin(name.split('.')[0]), name.split('.')[0]) }); } return id; };
  const said = new Set(fns.flatMap((x) => x.code.filter((s) => s[0] === 'send').map((s) => s[3])));
  // Classes of the library: what can be called on something that it made. Each is an object that is there from the beginning.
  for (const [name, methods] of Object.entries(p.classes ?? {})) { vars.push({ name }); varAt.set(name, vars.length - 1); const code = [['make', 0, 'class']]; if (methods['(items)']) code.push(['put', 0, '(items)', 0]); for (const [m, what] of Object.entries(methods)) { if (!said.has(m) || m === '(items)') continue; const [kind, n = 1] = what.split('/'); code.push(['func', 1, lib(p.numbered?.includes(name) ? kind + '#' : kind, `${name}.${m}`, +n)], ['put', 0, m, 1]); } code.push(['write', name, 0], ['ret', 0]); fnAt.set(name + '/start', fns.length); fns.push({ name: name + '/start', params: 0, start: true, quiet: true, code }); }
  for (let i = 0; i < fns.length; i++) fns[i] = { ...fns[i], code: fns[i].code.map((s) => s[0] === 'lib' ? ['call', s[1], lib(s[2], s[3], s.length - 4), ...s.slice(4)] : s) };
  return { role: p.role ?? p.roles?.[0] ?? 'server', fns, vars, fnAt, varAt, asks: p.asks ?? {} };
}
