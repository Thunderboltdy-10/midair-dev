// The planner. Knows nothing about any language: it reads two program maps
// (see PROTOCOL.md) and decides what changes, in what order, and what has to
// change in the same instant.

import { meanings, describe, probe, walk } from './meaning.js';
import { changes } from './contract.js';
import { doors } from './doors.js';
import { fits, isTree } from './types.js';
import { route, settle } from './heap.js';

/** Starting values that say no more than "nothing yet". Any other one could be wrong for an object that has been around for a while. */
const NOTHING_YET = /^(\[\]|\{\s*\}|false|0|''|""|``|null|undefined|new (Map|Set)(<.*>)?\(\))$/;
const isFn = (u) => u.kind === 'function' || u.kind === 'method' || u.kind === 'closure' || u.kind === 'constructor';

/** Is every member of union type `a` also in union type `b`? Types are opaque strings. */
export function typeFits(a, b, cx) {
  if (isTree(a) && isTree(b)) return fits(a, b, cx);
  if (a === b || b === 'any' || b === 'unknown' || a === 'any') return true;
  if (/[<({[]/.test(a + b)) return false; // do not try to split structured types
  const wide = new Set(b.split('|').map((s) => s.trim()));
  if (wide.has('boolean')) wide.add('true').add('false');
  return a.split('|').every((s) => wide.has(s.trim()));
}

/** Can code written against signature `a` keep calling signature `b`? */
export function sigFits(a, b, cx) {
  if (!a || !b) return true;
  if (!!a.async !== !!b.async) return false;
  for (let i = 0; i < b.params.length; i++) {
    const p = b.params[i], q = a.params[i];
    if (!q) { if (!p.optional) return false; continue; }
    if (q.optional && !p.optional) return false;
    if (!typeFits(q.type, p.type, cx)) return false;
  }
  if (a.params.length > b.params.length && !b.params.at(-1)?.rest) return false;
  return typeFits(b.returns, a.returns, cx && { ...cx, A: cx.B, B: cx.A });
}

const plainType = (f) => f.is ?? f.type;
/** @param {{A: object, B: object}} [cx] every shape of the old and the new program, to look names up */
export function diffShape(a, b, cx = {}) {
  const d = { added: [], removed: [], changed: [], open: [], enum: [] };
  for (const [f, t] of Object.entries(b.fields)) {
    const o = Object.hasOwn(a.fields, f) && a.fields[f];
    if (!o) { if (!a.base?.includes(f)) d.added.push(f); } // it came with a base type before
    else {
      const c = { ...cx, code: true, any: false }, x = plainType(o), y = plainType(t);
      if (!typeFits(x, y, c) && !(c.vague && o.type === t.type) || (o.optional && !t.optional && !(isTree(y) && fits('undefined', y)))) d.changed.push(f); else if (c.any) d.open.push(f); if (c.enum) d.enum.push(f); // it used to be 'any'
    }
  }
  for (const f of Object.keys(a.fields)) if (!Object.hasOwn(b.fields, f) && !b.base?.includes(f)) d.removed.push(f);
  return d;
}

/**
 * @param {object} a old program map
 * @param {object} b new program map
 * @param {object} decisions answers from the release author
 * @param {{overlap?: boolean, contract?: object}} can what the language adapter supports, and the history shared with other programs
 */
export function plan(a, b, decisions = {}, can = { overlap: true }) {
  const kinds = new Set(['value', 'state']), questions = [], blockers = [], notes = [], cx = { A: a.shapes, B: b.shapes };
  const added = [], removed = [], changed = new Set();
  const why = new Map(); // unit -> reason it must be re-emitted
  const mark = (id, r) => { changed.add(id); if (!why.has(id)) why.set(id, r); };

  for (const id in b.units) if (!a.units[id]) added.push(id);
  for (const id in a.units) if (!b.units[id]) removed.push(id);
  for (const id in b.units) {
    const x = a.units[id], y = b.units[id];
    if (!x || x.hash === y.hash && x.kind === y.kind) continue;
    if (x.kind !== y.kind && kinds.has(x.kind) && kinds.has(y.kind)) continue; // seen to below
    if (x.kind !== y.kind) { blockers.push({ unit: id, why: `changed from ${x.kind} to ${y.kind}` }); continue; }
    if (y.kind === 'state' && x.starts && y.starts && Object.keys(y.starts).every((f) => !(f in x.starts) || x.starts[f] === y.starts[f])) continue; // it only has more fields now, or fewer
    if (y.fixed) { blockers.push({ unit: id, why: y.fixed }); continue; }
    if (y.kind === 'state') {
      if (y.pure && y.mutable) { notes.push(`${id}: starting value changed; running programs keep their current value`); continue; }
      const d = decisions.state?.[id];
      if (d === undefined) { questions.push({ kind: 'state', id, ask: `${id} is created differently now. Keep the live value ('keep') or convert it with a function?`, type: y.type }); continue; }
      if (d === 'keep') continue;
    }
    if (y.kind === 'effect') continue; // effects are matched by content below
    mark(id, 'code changed');
  }

  // A variable that became a constant, or the other way round: every function reaches it in a new way.
  const turned = Object.keys(b.units).filter((id) => a.units[id] && a.units[id].kind !== b.units[id].kind && kinds.has(a.units[id].kind) && kinds.has(b.units[id].kind));
  for (const id of turned) if (a.units[id].hash !== b.units[id].hash || b.units[id].kind === 'value') mark(id, b.units[id].kind === 'value' ? 'is a constant now' : 'was a constant');
  // A constant that is worked out from another one.
  for (let more = true; more;) { more = false; for (const id in b.units) if (b.units[id].kind === 'value' && a.units[id] && !changed.has(id)) { const v = b.units[id].uses?.find((x) => changed.has(x) && b.units[x]?.kind === 'value'); if (v) { mark(id, `uses changed value ${v}`); more = true; } } }
  // Members of an enum that have another number or text now, and those that are gone.
  const enums = {}; for (const k in b.enums ?? {}) { const o = a.enums?.[k], n = b.enums[k]; if (o && Object.keys(o).some((m) => n[m] !== o[m])) enums[k] = { map: Object.entries(o).filter(([m]) => m in n).map(([m, v]) => [v, n[m]]), gone: Object.keys(o).filter((m) => !(m in n)) }; }
  cx.enums = enums; const coded = Object.keys(b.facts ?? {}).filter((id) => enums[b.facts[id].enum] && a.facts?.[id]?.enum === b.facts[id].enum);
  // A live value that is of another type now. What has a name, or fields, is looked at below.
  for (const id in b.units) { const x = a.units[id], y = b.units[id]; if (y.kind !== 'state' || x?.kind !== 'state' || !x.type || !y.type || decisions.state?.[id] !== undefined || questions.some((q) => q.id === id)) continue; const c = { ...cx, code: true }; if (!typeFits(x.is ?? x.type, y.is ?? y.type, c) && !(c.vague && x.type === y.type) || c.enum && !coded.includes(id) && !coded.includes(`${id}[]`)) questions.push({ kind: 'state', id, ask: `${id} holds something else now: ${x.type === y.type ? `what ${y.type} stands for changed` : `${x.type} became ${y.type}`}. Keep the live value ('keep') or convert it with a function?`, type: y.type }); }
  // Where the objects of a type come from, following types that are filled in by other types.
  const sources = (m, key, out = new Set(), seen = new Set()) => { if (seen.has(key)) return out; seen.add(key); for (const x of m.shapes[key]?.by ?? []) if (x.startsWith('r:')) { if (m.shapes[x.slice(2)]?.kind === 'record') sources(m, x.slice(2), out, seen); } else out.add(x); return out; };
  // Data shapes.
  const shapes = {};
  // Files that are loaded afresh: what they made before stays with its own code, and nothing is converted.
  const file = (id) => id.replace(/@[^#!@/]*(?=[#!]|$)/, ''), fresh = new Set(Object.keys(b.modules ?? {}).filter((m) => !a.modules?.[m] && Object.keys(a.modules ?? {}).some((o) => file(o) === file(m)))), left = new Set(Object.keys(a.modules ?? {}).filter((m) => !b.modules?.[m] && [...fresh].some((o) => file(o) === file(m)))), wasAt = Object.fromEntries(Object.keys(a.shapes).map((k) => [file(k), k]));
  for (const key in b.shapes) {
    if (!a.shapes[key]) continue;
    const d = diffShape(a.shapes[key], b.shapes[key], cx), ren = b.renames?.[key] ?? { sure: {}, maybe: {} };
    for (const f of d.enum) if (!coded.includes(`${key}.${f}`) && !coded.includes(`${key}.${f}[]`)) d.changed.push(f);
    if (b.shapes[key].kind === 'made') d.removed = d.removed.filter((f) => Object.values({ ...ren.sure, ...ren.maybe }).includes(f)); // a function that nothing calls any more is in nobody's way
    for (const f of d.open) if (Object.keys(b.units).some((u) => a.units[u] && (a.units[u].text ?? a.units[u].hash) !== (b.units[u].text ?? b.units[u].hash) && b.units[u].shapes?.[key]?.includes(f))) d.changed.push(f);
    if (!d.added.length && !d.removed.length && !d.changed.length) continue;
    const dec = decisions.shapes?.[key];
    const need = [...d.changed];
    const auto = [];
    // The value goes along with the new name. If it is not certain that it is one and the same, the author says so.
    const renamed = { __proto__: null, ...(dec?.up ? {} : ren.sure) }, sets = b.shapes[key].sets ?? [];
    if (!dec?.up) for (const f of d.removed) if (b.shapes[key].also?.includes(f) && sets.includes(f)) renamed[f] = f; // a field that became a pair of accessors
    for (const f in renamed) if (!b.shapes[key].fields[f] && !sets.includes(f)) delete renamed[f];
    if (!dec?.up) for (const [f, g] of Object.entries(ren.maybe)) if (d.removed.includes(g)) questions.push({ kind: 'shape', id: key, need: [f], removed: [g], from: a.shapes[key].fields, to: b.shapes[key].fields, ask: `'${f}' of ${key} seems to take the place of '${g}', whose value would be lost. Say how to get it from an old one, or return {} to start afresh` });
    for (const f of d.added) {
      const t = b.shapes[key].fields[f]; if (f in renamed) continue;
      if (t.default !== undefined) auto.push(f);
      else if (!t.optional) need.push(f);
    }
    // A type that others fill in: whoever does so answers for it.
    if (need.length && !dec?.up && b.shapes[key].kind === 'record' && a.shapes[key].kind === 'record') {
      const src = sources(a, key); if (!src.size && ![a, b].some((m) => Object.values(m.units).some((u) => u.shapes?.[key] || u.makes?.includes(key)))) { need.length = 0; d.changed = []; } // nothing at run time is of this type
      const gives = { __proto__: null, ...b.shapes[key].gives }, from = new Set();
      const done = (f) => !d.changed.includes(f) && src.size > 0 && [...src].every((x) => { const S = x.slice(2), n = b.shapes[S]; if (x === 'lit') return b.shapes[key].one ? f in gives : NOTHING_YET.test(gives[f] ?? ''); if (x === '?' || !n || !(n.fields[f] || n.also?.includes(f))) return false; if (x[0] === 'o') from.add(S); return true; })
        || d.changed.includes(f) && src.size > 0 && [...src].every((x) => x[0] === 'c' && b.shapes[x.slice(2)]);
      const ok = need.filter(done); need.splice(0, need.length, ...need.filter((f) => !ok.includes(f))); d.changed = d.changed.filter((f) => !ok.includes(f));
      const mine = ok.filter((f) => d.added.includes(f) && (src.has('lit') || [...src].some((x) => x[0] === 'o' && !a.shapes[x.slice(2)]?.fields[f]))); auto.push(...mine); if (from.size) d.from = [...from].sort();
      if (mine.length && src.has('lit')) notes.push(`${key}: existing objects get ${mine.map((f) => `${f} = ${gives[f]}`).join(', ')}, which is what every new one starts with`);
    }
    if (need.length && !dec?.up) {
      questions.push({ kind: 'shape', id: key, need, removed: d.removed, from: a.shapes[key].fields, to: b.shapes[key].fields,
        ask: `How do existing ${key} values${/[{]}(~\d+)?$/.test(key) ? ' (objects whose type has no name)' : ''} get ${need.map((f) => `'${f}'${b.shapes[key].fields[f]?.lack ? ` (${b.shapes[key].fields[f].lack})` : ''}`).join(', ')}?${d.removed.length ? ` (they lose ${d.removed.map((f) => `'${f}'`).join(', ')})` : ''}${need.some((f) => !/^(string|number|boolean|str|int|float|bool)( \| (null|undefined|None))*$/.test(b.shapes[key].fields[f]?.type ?? 'string')) && !need.every((f) => b.shapes[key].gives?.[f]) ? " If only new code can make them (they hold a graphics card, a device), list the file under 'renew' instead." : ''}${need.filter((f) => b.shapes[key].gives?.[f]).map((f) => ` Every new one starts with ${f} = ${b.shapes[key].gives[f]}.`).join('')}` });
    }
    const additive = !d.removed.length && !d.changed.length;
    shapes[key] = { ...d, auto, need, additive, twoWay: (!!dec?.down || !dec?.up && Object.keys(renamed).length > 0 && Object.entries(renamed).every(([f, g]) => f !== g && b.shapes[key].fields[f]) && d.removed.every((g) => Object.values(renamed).includes(g))) && !d.changed.length, ...(Object.keys(renamed).length ? { renamed } : {}), trivial: additive && !need.length && !auto.length };
  }

  // Values that keep their type but change their meaning (euros to cents).
  if (a.facts && b.facts) settle(a.facts, b.facts);
  const meaning = [], states = {}, vars = {}, told = decisions.meaning ?? {}, holds = new Set();
  // Shared data: what other programs already changed is known, and needs no guessing.
  const link = can.contract, linked = Object.fromEntries(Object.entries(link?.fields ?? {}).filter(([id, g]) => !g.fn && a.facts?.[id] && b.facts?.[id])), shared = new Set(Object.values(b.contract?.types ?? {}).map((t) => t.id));
  const free = link ? [...Object.values(b.contract.types).filter((t) => t.gets).flatMap((t) => Object.keys(b.facts).filter((id) => b.facts[id].at?.shape === t.id)), ...b.contract.got] : [];
  const typeOf = Object.fromEntries(Object.entries(b.contract?.types ?? {}).map(([nm, t]) => [t.id, t])), kept = (id) => { const t = typeOf[b.facts[id].at?.shape]; return !!t && Object.entries(t.at).some(([m, x]) => m && x.in) && !(t.at['']?.in) && b.facts[id].outside; };
  // Names of renewed files carry a version. For comparing what the code does that is only a name.
  const plain = (m) => { const l = [...fresh, ...left]; return l.length ? JSON.parse(JSON.stringify(m.facts).replace(new RegExp(`(${[...new Set(l.map(file))].map((x) => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('|')})@[\\w.+-]+(?=[#!~:"<=/@])`, 'g'), '$1')) : m.facts; }, mine = (id) => fresh.size > 0 && !b.facts[id];
  const found = meanings(plain(a), plain(b), { free, kept: (id) => !mine(id) && kept(id), skip: (id) => mine(id) || coded.includes(id) || told[id] === 'same' || told[id] === 'new', given: { ...linked, ...Object.fromEntries(Object.entries(told).filter(([, f]) => typeof f === 'function').map(([id, f]) => [id, probe(f)])) } });
  for (const id in told) if (!id.includes('?') && (!b.facts?.[id] || !a.facts?.[id])) blockers.push({ unit: id, why: "'meaning' has an answer for it, but there is no such value" });
  // No formula links old and new. Work the value out again, or leave old objects to the old code.
  const apart = {}, unsure = new Set(found.ask.map((x) => x.id)), live2 = Object.fromEntries(Object.entries(told).filter(([, v]) => v === 'new'));
  const unlinked = (id) => {
    const f = b.facts[id], S = f.at?.shape, fld = f.at?.field, d = shapes[S], no = (why) => ({ why }), short = (l) => l.slice(0, 3).join(', ') + (l.length > 3 ? ` and ${l.length - 3} more` : '');
    if (can.convert === false) return no(`${b.language} objects do not say which meaning they have`);
    if (!S || f.at.box || !a.shapes[S]?.fields[fld]) return no('it is not a field of a named type');
    const into = Object.keys(b.facts).filter((o) => o !== id && [...(a.facts[o]?.writes ?? []), ...b.facts[o].writes].some((w) => { let hit = false; walk(w.e, (e) => { hit ||= e.loc === id; }); return hit; })), sums = new Set(); for (const r of [...(a.facts[id]?.reads ?? []), ...f.reads]) walk(r.e ?? r, (e) => { if (e.in?.startsWith('times at ')) sums.add(e.in.slice(9)); }); into.push(...sums); // added up on the way to somewhere else
    if (into.length) return no(`${short(into)} is worked out from it`);
    if (a.pending?.[S]?.keep) return no(`${S} still has objects from before ${a.pending[S].keep.since} that were left as they were`);
    const g = f.again;
    if (g && g.needs.every((n) => a.shapes[S].fields[n] && !d?.changed.includes(n) && !unsure.has(`${S}.${n}`) && !unsure.has(`${S}.${n}[]`) && !(`${S}.${n}` in live2))) return { again: g };
    if (d && (d.removed.length || d.changed.length || Object.keys(found.convert).some((o) => b.facts[o].at?.shape === S) || Object.keys(told).some((o) => o !== id && b.facts[o]?.at?.shape === S && told[o] !== 'same')) || !d && Object.keys(found.convert).some((o) => b.facts[o].at?.shape === S)) return no(`other fields of ${S} change as well`);
    if (shared.has(S)) return no(`other programs use ${S} as well`);
    // Every piece of code that reads it must handle one object by itself, before and now.
    const units = {}, same = {}, mixes = [];
    for (const u in b.units) {
      const y = b.units[u], x = a.units[u], l = y.loose?.[S]; if (l?.includes(fld) || l?.includes('*')) { if (isFn(y) || x?.hash !== y.hash) mixes.push(u); continue; }
      const arg = y.solo?.[S]?.[fld]; if (arg === undefined) continue;
      if (x?.solo?.[S]?.[fld] !== arg || JSON.stringify(x.sig) !== JSON.stringify(y.sig)) { mixes.push(u); continue; }
      if (x.hash === y.hash) { same[u] = y.hash; continue; }
      const dep = ancient(x, { [S]: 1 }); if (dep) return no(`the old ${u} relies on ${dep}, which changes as well`);
      units[u] = { arg, sig: x.sig, shapes: x.shapes, uses: Object.fromEntries((x.uses ?? []).map((t) => [t, { kind: a.units[t]?.kind, hash: a.units[t]?.hash, sig: a.units[t]?.sig }])) };
    }
    if (mixes.length) return no(`old and new values could get mixed in ${short(mixes)}`);
    return { keep: { units, same } };
  };
  /** Old code that stays in use, surrounded by new code: what would it trip over? */
  const ancient = (x, skip = {}, was = (t) => a.units[t]) => {
    for (const k in x.shapes ?? {}) { const d = shapes[k]; if (d && !d.trivial && !(skip[k] && !d.removed.length && !d.changed.length) && (x.shapes[k].includes('*') || x.shapes[k].some((f) => d.removed.includes(f) || d.changed.includes(f) || d.added.includes(f) || d.meaning?.[f]))) return k; if (Object.keys(moved).some((o) => b.facts[o]?.at?.shape === k && x.shapes[k].includes(b.facts[o].at.field)) && !skip[k]) return k; }
    for (const t of Array.isArray(x.uses) ? x.uses : Object.keys(x.uses ?? {})) { const o = was(t), n = b.units[t]; if (!n || !o) return t; if (isFn(n) ? !sigFits(o.sig, n.sig, cx) : n.kind === 'value' ? o.hash !== n.hash : Object.keys(moved).some((m) => b.facts[m]?.at?.state === t)) return t; }
    return null;
  };
  for (const id of coded) if (!(id in told) && !b.facts[id].transient) { const E = b.facts[id].enum, x = enums[E]; if (x.gone.length) questions.push({ kind: 'meaning', id, type: b.facts[id].type === 's' ? 'string' : 'number', ask: `${id} may still hold ${x.gone.map((m) => `${E.replace(/^.*#/, '')}.${m}`).join(', ')}, which no longer exists. Give a function that turns an old value into a new one` }); else if (x.map.some(([p, n]) => p !== n)) found.convert[id] = { map: x.map }; }
  const moved = { ...found.convert }; for (const id in linked) if (!b.facts[id].transient) moved[id] = { ...linked[id] }; for (const id in told) if (typeof told[id] === 'function' && b.facts?.[id]) moved[id] = { given: true };
  for (const x of [...found.ask]) if (!x.guess && !x.outside && !(x.id in told)) { const r = unlinked(x.id); if (r.why) x.stuck = r.why; else apart[x.id] = r; }
  for (const id in live2) if (b.facts?.[id] && a.facts?.[id]) { const r = unlinked(id); if (r.why) blockers.push({ unit: id, why: `it has an unrelated new meaning, but running programs still hold old values, and ${r.why}. Give the new value a new name` }); else apart[id] = r; }
  for (const id in apart) { moved[id] = apart[id]; if (apart[id].keep) notes.push(`${id}: existing objects keep their old value and stay with the old ${Object.keys(apart[id].keep.units).join(', ') || 'code'}. Fixes in the new code do not reach them`); }
  // Objects left with old code by an earlier release may still be around.
  for (const S in a.pending ?? {}) {
    const { keep: k, again } = a.pending[S], say = (unit, why, since) => blockers.push({ unit, why: `${why}. Running programs may still hold ${S} objects from before ${since}, so this needs a restart` });
    for (const f in again ?? {}) for (const v in again[f].values) if (b.units[v]?.hash !== again[f].values[v]) say(v, `${S}.${f} is worked out with it, and it changed`, again[f].since);
    if (!k || !b.shapes[S]) continue; const id = `${S}.${k.field}`, d = shapes[S];
    if (!b.facts[id] || d?.removed.includes(k.field) || d?.changed.includes(k.field) || moved[id] || unsure.has(id)) { say(id, 'it changed again', k.since); continue; }
    for (const u in b.units) {
      const y = b.units[u], l = y.loose?.[S], arg = y.solo?.[S]?.[k.field];
      if ((l?.includes(k.field) || l?.includes('*')) && (isFn(y) || a.units[u]?.hash !== y.hash)) say(u, `it uses ${id} of more than one object, or hands it on`, k.since);
      else if (arg !== undefined && !(k.same[u] === y.hash || k.units[u]?.arg === arg && JSON.stringify(k.units[u].sig) === JSON.stringify(y.sig))) say(u, `it uses ${id}, but has no version that understands the old value`, k.since);
    }
    for (const u in k.units) { const dep = ancient(k.units[u], { [S]: 1 }, (t) => k.units[u].uses[t]); if (dep) say(u, `its old version is still in use and relies on ${dep}, which changed`, k.since); }
  }
  // Numbers that go where midair cannot follow them: nothing is known about what they do there, so when they change only the author can tell.
  if (a.blind && b.blind) for (const fn of b.paths) { if (!a.paths.includes(fn)) continue; const x = a.blind[fn] ?? {}, y = b.blind[fn] ?? {}, now = Object.keys(y).filter((k) => !(k in x)), was = Object.keys(x).filter((k) => !(k in y)); if (!now.length && !was.length) continue; const id = `${fn}?${[...now, ...was].map((k) => k.slice(0, 3)).sort().join('').slice(0, 18)}`; if (told[id] === 'same') continue;
    questions.push({ kind: 'meaning', id, type: 'number', ask: `Do numbers that are already stored still mean the same? In ${fn}, midair cannot follow ${now.length ? `\`${y[now[0]]}\`` : `what was \`${x[was[0]]}\``}, and it changed. Say 'same' if they do. If they do not, give the new value a new name` }); }
  for (const x of found.ask) if (!apart[x.id]) questions.push({ kind: 'meaning', ...x, ...(shared.has(b.facts[x.id].at?.shape) ? { hold: true } : {}), type: { n: 'number', s: 'string', b: 'boolean' }[b.facts[x.id].type],
    ask: `Did ${x.id} change its meaning? ${x.why[0].toUpperCase()}${x.why.slice(1)}${x.example ? ` (${x.example})` : ''}. ${x.guess && x.odd?.length ? `${describe(x.guess)[0].toUpperCase()}${describe(x.guess).slice(1)} fits everything except: ${x.odd.slice(0, 4).join(', ')}. ` : ''}${can.convert === false ? "If it did not, answer 'same'. If it did, give the new value a new name." : "Say 'same', or give a function that turns an old value into a new one."}${x.stuck && can.convert !== false ? ` (It could not be settled without you: ${x.stuck}.)` : ''}` });
  notes.push(...found.notes.filter((x) => !(/will get converted values too$/.test(x) && [...shared].some((S) => x.startsWith(S + '.')))));
  for (const id in moved) {
    if (can.convert === false) { blockers.push({ unit: id, why: `its meaning changed (${describe(moved[id])}), and ${b.language} objects do not say which meaning they have. ${id.startsWith('[') ? 'Use a new key, and let the code accept both' : 'Give the new value a new name'}` }); continue; }
    const x = moved[id], f = b.facts[id], how = x.again ? 'worked out again by the new code' : x.keep ? 'old objects stay with the old code' : x.given ? 'with your function' : describe(x);
    if (!f.at) { blockers.push({ unit: id, why: `its meaning changed (${how}), but midair cannot find every stored copy of it${f.shared ? ', because the same list is kept in more than one place' : f.promised ? ', because some are still on their way' : ''}. Give the new value a new name instead` }); continue; }
    meaning.push({ id, how, ...x });
    const step = { id, ...f.at, ...x }, was = f.at.cell && a.facts[id].at;
    if (f.at.cell) { // no named type: every variable that leads there in the running version
      const local = was?.local, r = was?.cell ? route(a.heap, was.cell, (n) => (local ? n === local : !!b.units[n])) : null, one = r && local ? a.locals?.[local] : null; delete step.cell; delete step.local;
      if (!r || !r.roots.length && !r.self.length || local && !one) { blockers.push({ unit: id, why: `its meaning changed (${how}), but midair cannot find every stored copy of it. Give the new value a new name instead` }); meaning.pop(); continue; }
      if (local) { Object.assign(step, one, r.self.length ? {} : { graph: r.graph, node: r.roots[0][1] }); step.fixed = b.scopes?.[one.scope]?.[one.name] === 'c'; (vars[`${one.scope}.${one.name}`] ??= []).push(step); continue; }
      Object.assign(step, r); for (const n of new Set([...r.self, ...r.roots.map(([m]) => m)])) (states[n] ??= []).push(step); continue;
    }
    if (f.at.shape) { const d = shapes[f.at.shape] ??= { added: [], removed: [], changed: [], auto: [], need: [] }; (d.meaning ??= {})[f.at.field] = step; Object.assign(d, { additive: false, twoWay: false, trivial: false }); }
    else if (f.at.state) (states[f.at.state] ??= []).push(step);
    else { step.fixed = b.scopes?.[f.at.scope]?.[f.at.name] === 'c'; vars[`${f.at.scope}.${f.at.name}`] = [...(vars[`${f.at.scope}.${f.at.name}`] ?? []), step]; }
  }

  // What it means for programs that are not updated at the same moment.
  let contract = null; const wired = [];
  if (link) {
    for (const [id, x] of Object.entries(b.contract.doors ?? {})) for (const l of x.way === 'out' ? new Set(b.facts[id]?.writes.map((w) => w.e.loc)) : Object.keys(b.facts).filter((m) => b.facts[m].writes.some((w) => w.e.loc === id))) { const t = typeOf[b.facts[l]?.at?.shape]; if (t?.at[x.m]) t.at[x.m].one = 1; }
    link.changed = new Set([...Object.keys(moved).map((id) => b.facts[id]?.at?.shape), ...Object.keys(shapes).filter((k) => !shapes[k].additive || shapes[k].need.length)].filter(Boolean).map((k) => k.replace(/^.*#/, '')));
    link.moved = found.moved; const c = changes(a, b, { link, moved, shapes, dec: decisions, meaning: told, unsure: [] });
    questions.push(...c.questions); blockers.push(...c.blockers); notes.push(...c.notes); const n = link.n + (Object.keys(c.add).length ? 1 : 0);
    contract = { name: link.name, ...(link.own ? { own: true } : {}), from: link.from, n, add: c.add, base: c.base, followed: link.n > link.from, shapes: wired };
    for (const id of [...Object.keys(c.add).map((nm) => b.contract.types[nm].id), ...Object.keys(link.shapes), ...Object.keys(link.fields).map((x) => b.facts[x]?.at?.shape)]) if (shapes[id]) wired.push('shape:' + id);
  }

  // Single values that are saved, or read from where they were saved.
  let ways = null;
  if (link && b.contract?.doors) {
    const lost = new Set(Object.keys(moved).filter((id) => moved[id].again || moved[id].keep || moved[id].given && !probe(told[id]))); found.fields = {}; for (const id in moved) { const at = b.facts[id]?.at; if (at?.shape) (found.fields[at.shape.replace(/^.*#/, '')] ??= []).push(at.field); }
    ways = doors(a, b, { found, lost, dec: decisions, saved: link.saved }); const had = new Set(questions.map((q) => q.id));
    questions.push(...ways.questions.filter((q) => !had.has(q.id))); blockers.push(...ways.blockers);
    for (const u of ways.units) { let id = u; while (!b.units[id] && id.includes('/')) id = id.slice(0, id.lastIndexOf('/')); if (b.units[id] && a.units[id] && isFn(b.units[id])) { mark(id, 'converts what it saves or reads'); holds.add(id); } }
  }

  // A variable that was renamed: its live value has to come along, or be given up knowingly.
  const carry = {}, isVar = (u) => u?.kind === 'state' && !u.cls, usedBy = (m, t) => Object.keys(m.units).filter((id) => isFn(m.units[id]) && m.units[id].uses?.includes(t)), lost = removed.filter((id) => isVar(a.units[id]) && usedBy(a, id).length);
  for (const [n, d] of Object.entries(decisions.state ?? {})) if (d?.from !== undefined && !added.includes(n)) blockers.push({ unit: n, why: "'state' says where it comes from, but it is not a new variable" });
  for (const n of added) {
    const u = b.units[n], d = decisions.state?.[n]; if (!isVar(u) || !a.modules?.[u.module]) continue;
    if (d?.from !== undefined) { if (isVar(a.units[d.from]) && b.modules?.[a.units[d.from].module]) carry[n] = d.from; else blockers.push({ unit: n, why: `it is meant to come from ${d.from}, but there is no such variable in the running version` }); }
  }
  for (const n of added) {
    const u = b.units[n]; if (!isVar(u) || !a.modules?.[u.module] || decisions.state?.[n] !== undefined) continue;
    const by = new Set(usedBy(b, n)), near = lost.filter((o) => !Object.values(carry).includes(o)).map((o) => [o, usedBy(a, o).filter((x) => by.has(x)).length + (a.units[o].type === u.type && u.type !== undefined ? 0.5 : 0)]).filter((x) => x[1] >= 1).sort((x, y) => y[1] - x[1]);
    if (near.length) { const from = near[0][0]; lost.splice(lost.indexOf(from), 1); questions.push({ kind: 'state', id: n, from, type: a.units[from].type, to: u.type, ask: `${n} seems to take the place of ${from}, whose live value would be lost. Carry it over, or say 'new' to start afresh?` }); }
  }
  for (const n in carry) for (const [m, t] of [[a, carry[n]], [b, n]]) for (const id of usedBy(m, t)) if (m === b && a.units[id] && !changed.has(id)) mark(id, `uses ${n}`);

  // Units whose text is the same but whose meaning is not.
  const touches = (u, key) => {
    const f = u.shapes?.[key], d = shapes[key];
    if (d?.meaning && u.makes?.includes(key)) return true; // even if it never looks at a field
    if (!f || !d || d.trivial) return false;
    if (d.meaning && f.some((x) => d.meaning[x])) return true;
    return f.includes('*') || f.some((x) => d.added.includes(x) || d.removed.includes(x) || d.changed.includes(x));
  };
  for (const id in b.units) {
    const u = b.units[id];
    if (!a.units[id] || changed.has(id) || !isFn(u)) continue;
    const key = Object.keys(shapes).find((k) => touches(u, k));
    if (key) mark(id, `uses changed data ${key}`);
    else {
      const v = u.uses?.find((x) => changed.has(x) && b.units[x]?.kind === 'value') ?? u.uses?.find((x) => turned.includes(x));
      if (v) mark(id, `uses changed value ${v}`);
    }
    if (changed.has(id) && u.fixed) blockers.push({ unit: id, why: u.fixed });
  }

  if (meaning.length) {
    const owners = new Set(Object.values(vars).flat().map((x) => x.scope.replace(/:\w+:\d+$/, ''))), via = new Set(found.via);
    for (const m of [a, b]) for (const id in m.units) {
      const u = m.units[id]; if (!isFn(u)) continue;
      const hit = u.uses?.some((x) => states[x]) || u.vars?.some((x) => vars[x]) || owners.has(id) || via.has(id) || Object.keys(shapes).some((k) => shapes[k].meaning && touches(u, k));
      if (!hit) continue; holds.add(id);
      if (b.units[id] && a.units[id] && !changed.has(id)) mark(id, 'handles values that changed their meaning');
      if (a.units[id]?.endless && m === a) blockers.push({ unit: id, why: 'it has a loop that never ends and handles values that changed their meaning, so there is never a safe moment to switch. Move the body of the loop into a function of its own' });
    }
  }

  // New files. Nothing that runs can call them yet, so they go in first, complete, in the order a fresh start would load them.
  // Only a file whose starting values are worked out by code that is replaced in this release has to wait for that code.
  const starts = new Map(); for (const id of added) { const u = b.units[id]; if (a.modules && !a.modules[u.module] && ['state', 'effect'].includes(u.kind)) (starts.get(u.module) ?? starts.set(u.module, []).get(u.module)).push(id); }
  const isNew = (id) => !!a.modules && !a.modules[b.units[id]?.module], needs = new Map(), lateOf = new Map();
  for (const [m, l] of starts) {
    const seen = new Set(l), todo = [...l], on = { units: new Set(), mods: new Set() };
    for (const id of todo) for (const t of [...(b.units[id].uses ?? []), ...(b.units[id].kind === 'constructor' ? Object.keys(b.units).filter((x) => b.units[x].cls === id) : [])]) {
      if (!b.units[t] || seen.has(t)) continue; seen.add(t);
      if (isNew(t)) { if (b.units[t].module !== m && starts.has(b.units[t].module) && b.units[t].kind === 'state') on.mods.add(b.units[t].module); todo.push(t); } else if (changed.has(t) || !a.units[t]) on.units.add(t); else if (isFn(b.units[t])) todo.push(t);
    }
    needs.set(m, on); if (on.units.size) lateOf.set(m, true);
  }
  for (let more = true; more;) { more = false; for (const [m, on] of needs) if (!lateOf.has(m) && [...on.mods].some((x) => lateOf.has(x))) { lateOf.set(m, true); more = true; } }
  const first = added.filter((id) => isNew(id) && !(['state', 'effect'].includes(b.units[id].kind) && lateOf.has(b.units[id].module))), firstSet = new Set(first);

  // Calls through data: `blocks[21](store, atom)`. If what such a call expects changed the way a function changed, that function is what it reaches.
  const other = Object.keys(b.units).filter((t) => changed.has(t) && a.units[t]?.sig && isFn(b.units[t]) && (b.units[t].handed || a.units[t].handed || b.units[t].kind !== 'function') && !sigFits(a.units[t].sig, b.units[t].sig, cx)).map((t) => [t, { f: a.units[t].sig.params.map((p) => [p.type, ...(p.optional || p.rest ? [p.optional ? 1 : 0] : []), ...(p.rest ? [1] : [])]), y: a.units[t].sig.returns ?? 'any' }]);
  if (other.length) { const was = { A: a.shapes, B: a.shapes }; a = { ...a, units: { ...a.units } };
    for (const id in a.units) { const x = a.units[id], y = b.units[id]; if (!x.calls || y && !changed.has(id)) continue; const still = new Set((y && !y.stuck ? y.calls ?? [] : []).map((t) => JSON.stringify(t))), l = x.calls.filter((t) => !still.has(JSON.stringify(t))), to = l.length ? other.filter(([t, f]) => t !== id && l.some((w) => fits(f, w, { ...was }))).map((t) => t[0]) : []; if (to.length) a.units[id] = { ...x, uses: [...new Set([...(x.uses ?? []), ...to])] }; } }

  // Link everything that may not be seen half-changed.
  const root = new Map();
  const find = (x) => { while (root.get(x) !== x) { root.set(x, root.get(root.get(x))); x = root.get(x); } return x; };
  const live = new Set([...changed, ...added].filter((id) => !firstSet.has(id)));
  for (const x of [...live, ...Object.keys(shapes).map((k) => 'shape:' + k), ...(meaning.length ? ['meaning:'] : [])]) root.set(x, x);
  const join = (x, y) => { if (root.has(x) && root.has(y)) root.set(find(x), find(y)); };
  for (const [m, on] of needs) if (lateOf.has(m)) { const [x, ...l] = starts.get(m); for (const y of l) join(x, y); for (const y of on.units) join(x, y); for (const o of on.mods) if (lateOf.has(o)) join(x, starts.get(o)[0]); }
  const strict = new Set(); // nodes that make their group care about old work
  const all = new Set([...Object.keys(a.units), ...Object.keys(b.units)]);
  for (const id of all) {
    const x = a.units[id], y = b.units[id];
    const uses = new Set([...(x?.uses ?? []), ...(y?.uses ?? [])]);
    for (const t of uses) {
      const o = a.units[t], n = b.units[t];
      if (o && n && changed.has(t) && isFn(n) && !sigFits(o.sig, n.sig, cx)) { if (changed.has(id)) join(id, t); strict.add(t); }
      if (n && changed.has(t) && n.kind === 'value') { join(id, t); if (o && (n.shared || o.shared)) strict.add(t); }
      // State created by this release: created in the same instant as whatever reads or feeds it.
      if (n && !o && (n.kind === 'state' || n.kind === 'value')) join(id, t);
      if (y && !x && (y.kind === 'state' || y.kind === 'effect') && changed.has(t)) join(id, t);
    }
    for (const key in shapes) {
      if ((x && touches(x, key)) || (y && touches(y, key))) { join(id, 'shape:' + key); }
      if (!shapes[key].additive) strict.add('shape:' + key);
    }
  }
  // A change of meaning has no half-way: everything that handles the values goes in one step.
  if (meaning.length) { strict.add('meaning:'); for (const id of changed) if (holds.has(id) || isFn(b.units[id]) && !a.units[id]?.endless) join(id, 'meaning:'); for (const k in shapes) if (shapes[k].meaning) join('shape:' + k, 'meaning:'); }
  for (const x of wired) join(wired[0], x); if (meaning.length && wired.length) join(wired[0], 'meaning:'); // one number for all shared data
  // The live value moves at one instant, when nobody is halfway through using it.
  const moving = new Set();
  for (const n in carry) for (const id of [...usedBy(a, carry[n]), ...usedBy(b, n)]) { join(id, n); moving.add(id); }
  // Functions this release removes can still be running. Those that handle what changes are waited for too.
  const gone = removed.filter((id) => isFn(a.units[id])).map((id) => [id, [...Object.keys(shapes).filter((k) => !shapes[k].additive && touches(a.units[id], k)).map((k) => 'shape:' + k), ...(holds.has(id) ? ['meaning:'] : []), ...Object.keys(carry).filter((n) => a.units[id].uses?.includes(carry[n]))]]).filter((x) => x[1].length);
  for (const id of new Set([...moving, ...gone.map((x) => x[0])])) if (a.units[id]?.endless && !blockers.some((x) => x.unit === id)) blockers.push({ unit: id, why: 'it has a loop that never ends and handles values that change in this release, so there is never a safe moment to switch. Move the body of the loop into a function of its own' });
  // New functions are harmless until something calls them, so they go in early
  // unless they were pulled in with new state.
  const groups = new Map();
  for (const x of root.keys()) {
    const r = find(x);
    if (!groups.has(r)) groups.set(r, { units: [], shapes: [], strict: false, gone: [] });
    const g = groups.get(r);
    if (x === 'meaning:') g.meaning = true; else if (x.startsWith('shape:')) g.shapes.push(x.slice(6)); else g.units.push(x);
    if (strict.has(x)) g.strict = true;
    if (carry[x]) g.strict = g.carry = true;
  }
  for (const [id, by] of gone) for (const x of by) if (root.has(x)) { const g = groups.get(find(x)); if (!g.gone.includes(id)) g.gone.push(id); }

  // Old closures that cannot be moved forward keep running old code. That is fine
  // unless they depend on something that no longer exists.
  const carried = new Set();
  if (fresh.size) for (const id in b.units) {
    const u = b.units[id]; if (fresh.has(u.module) || !a.modules?.[u.module] || !changed.has(id) && a.units[id]) continue;
    for (const k in u.shapes ?? {}) if (fresh.has(k.split('#')[0])) { const o = a.shapes[wasAt[file(k)]], n = b.shapes[k], bad = o && n && u.shapes[k].filter((f) => n.fields[f] && !n.fields[f].optional && o.fields[f]?.type !== n.fields[f].type); if (bad?.length) blockers.push({ unit: id, why: `it uses ${bad.map((f) => `'${f}'`).join(', ')} of ${file(k)}, which objects from before the update do not have. List its file under 'renew' as well` }); }
  }
  if (left.size) for (const id in a.units) {
    const x = a.units[id]; if (!left.has(x.module) || !isFn(x)) continue;
    const k = Object.keys(shapes).find((s) => !shapes[s].additive && !shapes[s].twoWay && touches(x, s)), call = x.uses?.find((t) => a.units[t] && !left.has(a.units[t].module) && (!b.units[t] ? isFn(a.units[t]) && false : changed.has(t) && isFn(b.units[t]) && !sigFits(a.units[t].sig, b.units[t].sig, cx)));
    if (k || call) blockers.push({ unit: id, why: `it is renewed, so the old one keeps running for a while, but it depends on ${k ?? call}, which changed. List that file under 'renew' as well, or give a two-way conversion` });
  }
  for (const id in a.units) {
    const x = a.units[id], y = b.units[id];
    if (x.kind !== 'closure') continue;
    const stuck = !y || y.stuck;
    if (!stuck || (y && !changed.has(id)) || left.has(x.module)) continue;
    carried.add(id);
    const badShape = Object.keys(shapes).find((k) => !shapes[k].additive && !shapes[k].twoWay && touches(x, k));
    const badVar = x.vars?.find((v) => vars[v]) ?? x.uses?.find((u) => states[u]);
    const badCall = x.uses?.find((t) => a.units[t] && b.units[t] && changed.has(t) && !sigFits(a.units[t].sig, b.units[t].sig, cx));
    if (x.once && !badVar && (badShape || badCall)) { for (const k of [...Object.keys(shapes).filter((s) => !shapes[s].additive && !shapes[s].twoWay && touches(x, s)).map((s) => 'shape:' + s), ...(badCall ? [badCall] : [])]) if (root.has(k)) { const g = groups.get(find(k)); if (!g.gone.includes(id)) g.gone.push(id); } continue; } // it is run where it is written, so there is no copy to be called later: only one that is running, and that is waited for
    if ((badShape || badCall || badVar) && !decisions.allow?.includes(id)) {
      blockers.push({ unit: id, why: `${y ? y.stuck : 'it was removed'}, so running copies stay on the old code, but they depend on ${badShape ?? badCall ?? badVar}, which changed. Give a two-way conversion, or list it under 'allow' if no copy can still be running.` });
    } else if (y) notes.push(`${id}: running copies stay on the old code (${y.stuck}); new ones use the new code`);
  }

  // One-off work at the top level of a file.
  const effects = [];
  const count = (m) => { const c = new Map(); for (const id in m.units) if (m.units[id].kind === 'effect') c.set(id, m.units[id]); return c; };
  const ea = count(a), eb = count(b);
  const filled = []; // it only fills in what belongs to the program: the same as code
  for (const [id, u] of eb) {
    if (ea.has(id) || !a.modules?.[u.module]) continue;
    if (u.fills && decisions.effects?.[id] === undefined) { filled.push(id); continue; }
    const d = decisions.effects?.[id] ?? u.auto;
    if (d === undefined) questions.push({ kind: 'effect', id, text: u.text, ask: `New top-level code: \`${u.text}\`. 'run' it once in running programs, or 'skip' it until they next start?` });
    else if (d === 'run') effects.push(id);
  }
  for (const [id, u] of ea) {
    if (eb.has(id) || !b.modules?.[u.module]) continue;
    if (u.fills) { notes.push(`${id}: \`${u.text}\` is gone, but what it set stays in place until the next start`); continue; }
    if (decisions.effects?.[id] === undefined && !u.auto) questions.push({ kind: 'effect', id, text: u.text, gone: true, ask: `Top-level code was removed: \`${u.text}\`. It already ran in live programs; 'skip' if leaving its result in place is fine.` });
  }

  const steps = [];
  const early = [...first], begins = (l) => l.filter((x) => b.units[x].kind === 'effect' && isNew(x)), rest = (l) => l.filter((x) => b.units[x].kind !== 'effect'), withFx = (l) => (begins(l).length ? { effects: begins(l) } : {});
  let i = 0;
  for (const g of groups.values()) {
    g.units.sort(); g.shapes.sort();
    const onlyNew = !g.meaning && !g.carry && g.units.every((u) => !a.units[u]) && !g.shapes.length;
    if (onlyNew) { early.push(...g.units); continue; }
    if (!g.meaning && !g.units.length && g.shapes.every((s) => shapes[s].trivial)) continue;
    let wait = 'none';
    if (g.strict) wait = can.overlap && !g.meaning && !g.carry && g.shapes.every((s) => shapes[s].additive || shapes[s].twoWay) ? 'overlap' : 'quiet';
    steps.push({ op: 'switch', id: `s${++i}`, units: rest(g.units), ...withFx(g.units), shapes: g.shapes, wait, ...(g.meaning ? { meaning: true } : {}), ...(wait === 'quiet' && g.gone.length ? { gone: g.gone.sort() } : {}) });
  }
  for (const id of filled) { // in the same instant as the code it belongs to
    let s = steps.find((x) => x.op === 'switch' && b.units[id].uses?.some((u) => x.units.includes(u))) ?? steps.find((x) => x.op === 'switch' && x.wait !== 'quiet') ?? steps.find((x) => x.op === 'switch');
    if (!s) steps.push(s = { op: 'switch', id: `s${++i}`, units: [], shapes: [], wait: 'none' }); (s.effects ??= []).push(id);
  }
  // What was stored under a name that is worked out differently now may not be found again.
  for (const [f, at] of Object.entries(b.keyed ?? {})) { const l = at.filter((x) => a.keyed?.[f]?.includes(x)); if (l.length && a.units[f] && (a.units[f].text ?? a.units[f].hash) !== (b.units[f].text ?? b.units[f].hash)) notes.push(`${l.join(' and ')}: looked up by what ${f} returns, and that function changed. If it returns something else for the same input now, what was stored before is not found any more`); }
  for (const u of b.warnings ?? []) notes.push(u);
  if (early.length) steps.unshift({ op: 'add', id: 's0', units: rest(early), ...withFx(early), shapes: [], wait: 'none' });
  if (effects.length) steps.push({ op: 'run', id: 'effects', units: effects, shapes: [], wait: 'none' });
  if (removed.length) steps.push({ op: 'retire', id: 'retire', units: removed.filter((x) => a.units[x].kind !== 'effect'), shapes: [], wait: 'none' });

  return {
    midair: 1, language: b.language, from: a.version, to: b.version,
    live: blockers.length === 0 && questions.length === 0,
    ...(ways ? { doors: ways.convs, kept: ways.kept, services: b.contract?.services ?? [] } : {}),
    ...(contract ? { contract, hold: [...questions, ...blockers].some((x) => x.hold) } : {}),
    steps, shapes, meaning, states, vars, carry, questions, blockers, notes, why: Object.fromEntries(why),
    reversible: Object.values(shapes).every((s) => s.trivial) && !meaning.length && !Object.keys(carry).length && !(contract && contract.n !== contract.from),
  };
}
