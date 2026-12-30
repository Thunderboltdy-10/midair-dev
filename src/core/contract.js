// The history that programs share (PROTOCOL.md, 6.1): what changed in the data they exchange,
// and how to get from one form to the next and back. Knows nothing about any language.
import { OWN, said, stranger } from './doors.js';
import { meanings, describe, probe, exact } from './meaning.js';

export const blank = (name) => ({ midair: 1, contract: name, n: 1, programs: {}, history: [] });
export function read(text, file) {
  let c; try { c = JSON.parse(text); } catch (e) { throw new Error(`${file} is not valid JSON: ${e.message}`); }
  if (c?.midair !== 1 || typeof c.contract !== 'string' || !Array.isArray(c.history) || c.n !== (c.history.at(-1)?.n ?? 1) || c.history.some((e, i) => e.n !== i + 2)) throw new Error(`${file} is not a contract, or its history is damaged. Restore it from version control: programs depend on it`);
  return c;
}
/** Two changes of scale after each other. */
const then = (g, h) => (!g ? h : !h ? g : g.map && h.map ? { map: g.map.map(([a, b]) => [a, h.map.find(([x]) => x === b)?.[1] ?? b]) } : g.map || h.map || g.fn || h.fn ? { fn: true } : { k: exact(g.k * h.k), c: exact(g.c * h.k + h.c), round: h.round });
const none = (g) => g && !g.map && !g.fn && Math.abs(g.k - 1) < 1e-12 && Math.abs(g.c) < 1e-12;
export const say = (e) => [...Object.entries(e.f ?? {}).map(([f, x]) => `${f} (${x.fn ? 'converted by a function' : describe(x)})`), ...(e.gone?.length || e.add?.length ? [`${[...(e.gone ?? []).map((x) => '-' + x), ...(e.add ?? []).map((x) => '+' + x)].join(' ')}`] : []), ...(e.changed?.length ? [`${e.changed.join(', ')} (another type)`] : [])].join(', ');

/** Which entries of the history does this release follow? Another program may have gone first. */
export function follow(a, b, file) {
  const from = a ? a.contract?.n ?? 1 : file.n, pend = file.history.filter((e) => e.n > from), C = b.contract;
  const out = { from, n: from, latest: file.n, fields: {}, shapes: {}, trouble: null }; if (!a || !pend.length) return out;
  const items = []; // [name, shape id, [entry]]
  for (const nm in C.types) { const id = C.types[nm].id, l = pend.filter((e) => e.changes[nm]); if (l.length && a.shapes[id] && b.shapes[id]) items.push([nm, id, l]); }
  const at = (m) => { const G = {}; for (const [nm, id, l] of items) for (const e of l) for (const [f, x] of Object.entries(e.changes[nm].f ?? {})) { const k = id + '.' + f + (x.box ? '[]' : ''); if (e.n <= m) G[k] = then(G[k], x); else G[k] ??= null; } for (const k in G) if (none(G[k])) G[k] = null; return G; };
  const renamed = new Set(items.flatMap(([nm, id, l]) => l.flatMap((e) => [...(e.changes[nm].gone ?? []), ...(e.changes[nm].add ?? [])].map((f) => `${id}.${f}`))));
  const wrong = (m) => {
    const bad = [], G = at(m), known = Object.fromEntries(Object.entries(G).filter(([, g]) => g && !g.fn)), t = meanings(a.facts, b.facts, { test: known, moved: renamed }), t0 = meanings(a.facts, b.facts, { test: {}, moved: renamed });
    for (const k in G) { const x = G[k]?.fn ? null : t[k]; if (x?.length) bad.push([k, x]); else if (G[k]?.fn && t0[k] && !t0[k].length) bad.push([k, []]); }
    for (const [nm, id, l] of items) { // which fields should be there by now?
      const has = {}; for (const e of l) { const c = e.changes[nm]; for (const f of c.gone ?? []) { has[f] ??= !!a.shapes[id].fields[f]; if (e.n <= m) has[f] = false; } for (const f of c.add ?? []) { has[f] ??= !!a.shapes[id].fields[f]; if (e.n <= m) has[f] = true; } }
      for (const f in has) if (!!b.shapes[id].fields[f] !== has[f]) { bad.push([`${id}.${f}`, []]); break; }
    }
    return bad;
  };
  const tries = [...pend.map((e) => e.n).reverse(), from]; let first = null;
  for (const m of tries) {
    const bad = wrong(m); first ??= bad; if (bad.length) continue;
    out.n = m; const G = at(m); for (const k in G) if (G[k]) out.fields[k] = G[k];
    for (const [nm, id, l] of items) { const on = l.filter((e) => e.n <= m && (e.changes[nm].up || e.changes[nm].gone?.length || e.changes[nm].add?.length || e.changes[nm].changed?.length)); if (on.length) out.shapes[id] = on.map((e) => [nm, e]); }
    return out;
  }
  out.trouble = first; return out;
}

/** Changes this release makes to shared data: entries to add, and what only the author can say. */
export function changes(a, b, { link, moved, shapes, dec, meaning, unsure }) {
  const out = { add: {}, base: {}, questions: [], blockers: [], notes: [] }, C = b.contract, away = new Set(C.services ?? []), others = link.others, next = link.n + 1;
  const hold = (unit, why, held = true) => out.blockers.push({ unit, why, ...(held ? { hold: true } : {}) });
  if (link.trouble) hold(`contract ${link.name}`, `other programs moved on to ${link.name}:${link.latest}, and this release follows only part of it. ${link.trouble.map(([k, l]) => `${k}${l.length ? ` does not fit in ${[...new Set(l)].slice(0, 3).join(', ')}` : ''}`).join('; ')}. ${link.what}`);
  for (const nm in C.types) {
    const t = C.types[nm], S = t.id, d = link.shapes[S] ? null : shapes[S], e = {}; if (!a.shapes[S]) continue; const says = dec.contract?.[nm], sent = !link.own && !!t.at['']; let asked = false;
    const mine = Object.keys(moved).filter((id) => !link.fields[id] && (b.facts[id]?.at?.shape === S || id.replace(/\[\]$/, '') === `${S}.${id.slice(S.length + 1).replace(/\[\]$/, '')}`)), names = mine.map((id) => id.slice(S.length + 1).replace(/\[\]$/, ''));
    const form = !!d && (d.removed.length > 0 || d.changed.length > 0 || d.need.length > 0), followed = link.history.some((h) => h.n > link.from && h.n <= link.n && h.changes[nm]); if (!mine.length && !form && !followed) continue;
    const ends = says === 'drop'; let up = true, down = true;
    // What is saved keeps its form. Only somebody who converted it by hand can know better.
    const keeps = {}, at = followed && !mine.length && !form ? link.n : next;
    for (const m in t.at) {
      if (!m) continue; const id = `${nm} in ${m}`, x = t.at[m], r = said(dec.saved, nm, m) ?? said(link.saved, nm, m);
      if (r === 'new') { (out.base[m] ??= {})[nm] = at; continue; } keeps[m] = x; if (r === 'kept' || link.fresh?.(nm, m)) continue;
      const out1 = x.out || x.one; if (OWN.has(m) && out1) continue;
      (out.base[m] ??= {})[nm] = at; asked = true;
      if (away.has(m)) { const q = out.questions.find((y) => y.id === m), dir = x.in && x.out ? '' : x.in ? 'in' : 'out', how = mine.length === 1 && moved[mine[0]].k !== undefined ? describe(moved[mine[0]]) : ''; if (q) { q.list.push(nm); if (q.dir !== dir) q.dir = ''; if (q.how !== how) q.how = ''; q.ask = stranger(m, q.list, q.how, q.dir); } else out.questions.push({ kind: 'service', id: m, list: [nm], how, dir, ask: stranger(m, [nm], how, dir) }); continue; }
      out.questions.push({ kind: 'saved', id, ask: `${nm} changed, and it is ${out1 ? 'also kept in' : 'read from'} ${m}. ${out1 ? 'What is already there has the old form.' : 'Does that still have the old form?'} Say 'kept' to leave it that way (midair converts it on the way in${out1 ? ' and out' : ''}), or 'new' if ${out1 ? 'you converted it yourself' : 'it changed as well'}.` });
    }
    if (!mine.length && !form) continue;
    if (sent && !t.sends && !others.sends[nm]) { hold(S, `it changed, and this program receives it, but no program in ${link.name} is known to send a type called ${nm}. Give it the same name on both sides, and release the sender with this contract first${C.doubts.some((x) => x.kind === 'untyped') ? `. This program sends data without a type (${C.doubts.filter((x) => x.kind === 'untyped').map((x) => x.id).slice(0, 3).join(', ')}): if that is ${nm}, give it its type` : ''}`); continue; }
    for (const id of mine) {
      const x = moved[id], f = id.slice(S.length + 1).replace(/\[\]$/, ''), box = id.endsWith('[]') ? { box: 1 } : {}, p = x.given ? probe(meaning[id]) : null;
      (e.f ??= {})[f] = x.map ? { map: x.map, ...box } : x.k !== undefined ? { k: x.k, c: x.c, round: !!x.round, ...box } : p ? { ...p, up: ['meaning', id], ...box } : { fn: true, ...(x.given ? { up: ['meaning', id] } : {}), ...box };
      if (x.again || x.keep) up = false; if (!x.map && x.k === undefined && !p) down = false;
    }
    if (form) { Object.assign(e, { gone: d.removed, add: d.added.filter((f) => d.need.includes(f)), ...(d.changed.length ? { changed: d.changed } : {}) }); if (d.need.length) dec.shapes?.[S]?.up ? e.up = ['shapes', S, 'up'] : up = false; if (d.removed.length || d.changed.length) dec.shapes?.[S]?.down ? e.down = ['shapes', S, 'down'] : down = false; }
    if (says?.up) { e.up = ['contract', nm, 'up']; up = true; } if (says?.down) { e.down = ['contract', nm, 'down']; down = true; }
    if (form && !up && !says) { for (const m in keeps) (out.base[m] ??= {})[nm] = next; continue; } // the question about the shape itself comes first
    // Rows in a database cannot say which form they have. Everything else can carry a label.
    const rows = Object.keys(keeps).filter((m) => keeps[m].row && keeps[m].out), held = sent || rows.length > 0, any = sent || Object.keys(keeps).length > 0;
    if (any && !ends && (!up || !down && held)) {
      const pick = (l, x) => Object.fromEntries([...names, ...l].map((f) => [f, x.shapes[S].fields[f]])), who = sent ? 'Programs that have not been updated yet' : Object.keys(keeps).every((m) => away.has(m)) ? `Others (${Object.keys(keeps).join(', ')})` : `Saved copies (${Object.keys(keeps).join(', ')})`;
      out.questions.push({ kind: 'contract', id: nm, ...(sent ? { hold: true } : { own: true }), up: !up, down: !down && held, old: pick([...(d?.removed ?? []), ...(d?.changed ?? [])], a), now: pick(d?.need ?? [], b), fields: { old: a.shapes[S].fields, now: b.shapes[S].fields }, ask: `${who} still ${!sent ? 'have' : t.sends ? 'expect' : 'send'} ${nm} the old way. ${!up && !down ? 'Give functions that convert it up and down' : !up ? 'Give a function that converts it up' : 'Give a function that converts it back down'}, or say ${sent ? "'drop' if they may be told to update first" : away.has(Object.keys(keeps)[0]) ? `services: { '${Object.keys(keeps)[0]}': 'new' } if the other side changes at the same moment` : `saved: { '${nm} in ${Object.keys(keeps)[0]}': 'new' } if you converted them yourself`}.` });
      for (const m in keeps) (out.base[m] ??= {})[nm] = next; continue;
    }
    if (ends || !down) { if (!up) e.unreadable = true; e.unwritable = !down || !up || undefined; }
    if (any && !e.unwritable && (e.down || e.up)) {
      const x = lossy(a.shapes[S].fields, b.shapes[S].fields, e, dec);
      if (x && !says?.lossy && !held) e.unwritable = true;
      else if (x && !says?.lossy) { hold(S, `turning ${nm} back into its old form and forth again loses ${x}, so ${sent ? 'an old program that sends back what it received would damage it' : away.has(rows[0]) ? `what ${rows[0]} sends back would be damaged` : `saving it in ${rows[0]} would damage it`}. Say ${sent ? `contract: { ${nm}: 'drop' }` : away.has(rows[0]) ? `services: { '${rows[0]}': 'new' } if it changes as well` : `saved: { '${nm} in ${rows[0]}': 'new' } after converting it yourself`}, or contract: { ${nm}: { up, down, lossy: true } } if that never happens`, sent); continue; }
    }
    if (C.hands?.[nm]) out.notes.push(`${nm} is handed to ${C.hands[nm].slice(0, 3).join(', ')}, which gets the new form. If that saves it, name the package under "stores" in midair.json; if it sends it to somebody outside, under "services"`);
    if (any || Object.keys(t.at).length) out.add[nm] = JSON.parse(JSON.stringify(e));
  }
  // Places nobody can judge from the code matter only once something they may carry has changed.
  const all = new Map(); for (const e of [...link.history.map((h) => h.changes), out.add]) for (const nm in e) { const s = all.get(nm) ?? new Set(); for (const f of [...Object.keys(e[nm].f ?? {}), ...(e[nm].gone ?? []), ...(e[nm].changed ?? [])]) s.add(f); all.set(nm, s); }
  const quiet = C.doubts.filter((x) => x.kind === 'where' && link.own).flatMap((x) => x.names.filter((n) => !all.has(n) && C.types[n] === undefined && link.changed.has(n)).map((n) => [n, x.id]));
  for (const n of new Set(quiet.map((x) => x[0]))) out.notes.push(`${n} changed, and the code does not show whether ${quiet.filter((x) => x[0] === n).slice(0, 3).map((x) => x[1]).join(', ')} is about saved data. If it is, say where it is kept, for example wire: { ${JSON.stringify(quiet.find((x) => x[0] === n)[1])}: 'node:fs' }`);
  const names = [...all.keys()].filter((nm) => Object.keys(b.shapes).some((k) => k.endsWith('#' + nm)));
  if (names.length) for (const x of C.doubts) {
    const hit = x.names?.filter((n) => all.has(n)) ?? [], q = (ask, ok = "'ok'") => out.questions.push({ kind: 'wire', id: x.id, hold: true, options: ok, ask });
    if (x.kind === 'where') { if (hit.length) q(x.mixed ? `${x.id} handles ${hit.join(', ')} both from saved data and from elsewhere, and saved data can have an old form. Use separate code for the two, or say 'sent' if it is never saved data.` : `${hit.join(', ')} changed, and the code does not show whether ${x.id} is about saved data. Say 'sent' if it is not, or where it is kept.`, `'sent', or ${[...new Set([...Object.values(C.types).flatMap((t) => Object.keys(t.at)).filter(Boolean), 'node:fs'])].map((m) => `'${m}'`).join(' or ')}`); }
    else if (x.kind === 'twins') { if (hit.length) hold(x.id, `two types with this name are saved or exchanged with other programs (${x.where.join(', ')}). Rename one`); }
    else if (x.kind === 'raw') { const nm = names.find((n) => all.get(n).has(x.field)); if (nm) q(`${x.id.split(': ')[0]} reads '${x.field}' from data without a type. If that is ${nm} from another program, it can have an old form: give the data its type. Say 'ok' if it is something else.`); }
    else if (x.kind === 'stranger') { if (hit.length) q(`${hit.join(', ')} goes to or comes from ${x.id}. Is that one of the programs that release against ${link.name} ('shared'), or somebody outside who knows nothing about it ('service')?`, "'shared' or 'service'"); }
    else if (x.kind === 'maybe') { if (hit.length) q(`${x.unit} hands ${hit.join(', ')} to ${x.id}. Does it go to another program ('sent') or stay in this one ('kept')?`, "'sent' or 'kept'"); }
    else if (x.kind === 'lost') q(`${x.id} is handed data from a message before anyone says what it is, and ${names.join(', ')} changed. Give the data its type first (\`JSON.parse(text) as ${names[0]}\`), or say 'ok' if it never holds ${names.length > 1 ? 'them' : 'one'}.`);
    else if (x.kind === 'untyped') q(`${x.id} sends data without a type, and ${names.join(', ')} changed. Give the data a type, or say 'ok' if it never holds ${names.length > 1 ? 'them' : 'one'}.`);
    else if (x.kind === 'union') { if (hit.length) q(`A message can be ${x.id}, and nothing in it says which. Add a field that tells them apart, or say 'ok' if it is always the first.`); }
    else if (x.kind === 'replacer') { if (hit.length) q(`${x.id} filters what it sends. Say 'ok' if the filter leaves the fields of ${hit.join(', ')} alone.`); }
  }
  for (const [list, how] of [[C.sent, 'sent'], [C.got, 'received']]) for (const id of list) { const x = link.moved[id]; if (!x || dec.wire?.[id] !== undefined || link.told[id] !== undefined) continue; out.questions.push({ kind: 'wire', id, hold: true, options: "'ok'", ask: `${id.replace(/^.*[~.]/, '')} is ${how} in ${id.replace(/~.*/, '')} and changed its meaning (${describe(x)}), but its type has no name, so programs that are not updated yet cannot be told. Give the message a named type, or say 'ok' if nobody else uses it.` }); }
  for (const id of unsure) { const nm = Object.keys(C.types).find((n) => id.startsWith(C.types[n].id + '.')); if (nm) for (const x of [id]) out.unsure = [...(out.unsure ?? []), x]; }
  if (Object.keys(out.add).length && link.n < link.latest && !link.trouble) hold(`contract ${link.name}`, `this release changes ${Object.keys(out.add).join(', ')}, but other programs are already at ${link.name}:${link.latest}. Follow that first: ${link.what}`);
  if (link.own) for (const x of [...out.questions, ...out.blockers]) delete x.hold; // nobody else is waiting: a restart is always possible
  return out;
}
/** Try an object with simple values: down and up again has to give the same thing. */
function lossy(old, now, e, dec) {
  const get = (p) => (p ? p.reduce((x, k) => x?.[k], dec) : null), o = {}; let i = 0;
  for (const f in now) { const t = now[f].type; i++; if (t === 'number') o[f] = 100 * i + 3; else if (t === 'string') o[f] = 'abcdefgh'[i % 8].repeat(3); else if (t === 'boolean') o[f] = i % 2 === 0; else if (/^(string|number)\[\]$/.test(t)) o[f] = t[0] === 's' ? ['x', 'yy'] : [1, 2]; }
  try {
    const low = { ...o }, up = get(e.up), down = get(e.down);
    for (const f in e.f) { const x = e.f[f]; if (x.up && f in low && !e.down) return null; if (x.k !== undefined && typeof low[f] === 'number') low[f] = (low[f] - x.c) / x.k; }
    const n = down?.({ ...o }); for (const f of e.add ?? []) delete low[f]; Object.assign(low, n);
    const back = { ...low }, m = up?.({ ...low }); for (const f in e.f) { const x = e.f[f]; if (x.up) back[f] = get(x.up)(low[f]); else if (x.k !== undefined && typeof low[f] === 'number') back[f] = low[f] * x.k + x.c; } for (const f of e.gone ?? []) if (!(f in now)) delete back[f]; Object.assign(back, m);
    const same = (x, y) => (typeof x === 'number' && typeof y === 'number' ? Math.abs(x - y) <= 1e-6 * Math.max(1, Math.abs(y)) : JSON.stringify(x) === JSON.stringify(y));
    const l = Object.keys(o).filter((f) => !same(back[f], o[f])); return l.length ? l.join(', ') : null;
  } catch { return null; }
}

/** The history as code for the program: only what concerns the types it exchanges. */
export function compile({ contract: name, names, own }, n, history, types, base = {}) {
  const q = JSON.stringify, steps = [], ref = (p, c) => `${c}${p.map((x) => `[${q(x)}]`).join('')}`; let code = '';
  for (const e of history) {
    if (e.n > n) break; const s = [];
    for (const nm in e.changes) { if (!types[nm]) continue; const x = e.changes[nm], F = Object.entries(x.f ?? {}).map(([f, g]) => `${q(f)}:{${[g.map ? `map:${q(g.map)}` : g.k !== undefined ? `k:${g.k},c:${g.c},round:${!!g.round}` : '', g.up ? `up:$r.only(${ref(g.up, `$H${e.n}`)})` : g.fn ? 'up:(x)=>x' : '', g.box ? 'box:1' : ''].filter(Boolean)}}`); s.push(`${q(nm)}:{f:{${F}}${x.up ? `,up:(o)=>${ref(x.up, `$H${e.n}`)}(o)` : ''}${x.down ? `,down:(o)=>${ref(x.down, `$H${e.n}`)}(o)` : ''}${x.gone?.length ? `,gone:${q(x.gone)}` : ''}${x.add?.length ? `,add:${q(x.add)}` : ''}${x.unreadable ? ',unreadable:1' : ''}${x.unwritable ? ',unwritable:1' : ''}}`); }
    if (!s.length) continue; if (e.code) code += `const $H${e.n}=(()=>{${e.code}\n})();`; steps.push(`{n:${e.n},s:{${s}}}`);
  }
  const shapes = Object.fromEntries(Object.entries(types).map(([k, t]) => [k, { key: t.id, ...(t.f ? { f: t.f } : {}) }]));
  return `(()=>{${code}return {name:${q(name)},${own ? 'own:true,' : ''}${names ? `names:${q([name, ...names])},` : ''}n:${n},shapes:${q(shapes)},base:${q(base)},steps:[${steps}]};})()`;
}
/** Answers other programs already gave, as a decisions object: following a change needs no second answer. */
export function inherited(link) {
  const q = JSON.stringify, fns = new Map(), body = [], use = (e) => { if (e.code && !fns.has(e.n)) { fns.set(e.n, 1); body.push(`const $H${e.n}=(()=>{${e.code}\n})();`); } return `$H${e.n}`; };
  const at = (p, e) => `${use(e)}${p.map((x) => `[${q(x)}]`).join('')}`, meaning = [], shapes = [];
  for (const id in link.fields) if (link.fields[id].fn) { const [nm, f] = link.owner(id), l = link.history.filter((e) => e.n > link.from && e.n <= link.n && e.changes[nm]?.f?.[f]); if (l.every((e) => { const x = e.changes[nm].f[f]; return x.up || x.k !== undefined || x.map; })) meaning.push(`${q(id)}:(v)=>[${l.map((e) => { const x = e.changes[nm].f[f]; return x.up ? `(x)=>${at(x.up, e)}(x)` : x.map ? `(x)=>new Map(${q(x.map)}).get(x)??x` : `(x)=>x*${x.k}+${x.c}`; })}].reduce((x,g)=>g(x),v)`); }
  for (const id in link.shapes) { const l = link.shapes[id].map(([nm, e]) => [e.changes[nm], e]), ups = l.filter(([x]) => x.up), downs = l.filter(([x]) => x.down), run = (fs) => `(o)=>{const v={...o},r={};for(const f of [${fs}]){const p=f(v);Object.assign(v,p);Object.assign(r,p);}return r;}`; shapes.push(`${q(id)}:{${[ups.length ? `up:${run(ups.map(([x, e]) => `(o)=>${at(x.up, e)}(o)`))}` : '', downs.length === l.length ? `down:${run(downs.reverse().map(([x, e]) => `(o)=>${at(x.down, e)}(o)`))}` : ''].filter(Boolean)}}`); }
  return meaning.length || shapes.length ? `${body.join('')}return {meaning:{${meaning}},shapes:{${shapes}}};` : '';
}
