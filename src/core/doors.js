// Single values that are saved: query parameters, columns, numbers in text files. What is saved
// keeps the form it was first saved in. Each spot in the code that saves or reads such a value (a
// "door") therefore carries the way from the saved form to the one the code uses today.
import { describe, exact } from './meaning.js';

/** Only the program itself can change what is in these, so nobody has to be asked whether somebody did. */
export const OWN = new Set(['node:fs', 'browser storage', 'indexedDB']);
/** An answer for one kind of data in a place, or for the whole place. */
export const said = (l, what, m) => l?.[`${what} in ${m}`] ?? l?.[m];
/** How to ask about somebody outside, who did not change when this program did. */
export const stranger = (m, list, how, dir) => {
  const who = m === 'requests' ? 'The programs that send requests to this one' : m === 'own server' ? "The page's own server" : m === 'the web' ? 'An address the code does not show' : m;
  return `${who} ${dir === 'in' ? (m === 'requests' ? 'send' : 'sends') : dir === 'out' ? (m === 'requests' ? 'get' : 'gets') : m === 'requests' ? 'send and get' : 'sends and gets'} ${list.join(', ')}, which changed${how ? ` (${how})` : ''}. Say 'kept' if nothing changes on that side (midair converts what is sent and what comes back), or 'new' if it changes at the same moment as this program.`;
};
const none = (g) => !g || !g.map && Math.abs(g.k - 1) < 1e-12 && Math.abs(g.c) < 1e-12;
const then = (g, h) => (none(g) ? h : none(h) ? g : g.map && h.map ? { map: g.map.map(([a, b]) => [a, h.map.find(([x]) => x === b)?.[1] ?? b]) } : g.map || h.map ? undefined : { k: exact(g.k * h.k), c: exact(g.c * h.k + h.c), round: h.round });
const same = (g, h) => JSON.stringify(none(g) ? null : g) === JSON.stringify(none(h) ? null : h);
const locs = (e, l = []) => { if (e.loc) l.push(e.loc); e.a?.forEach((x) => locs(x, l)); return l; };

/**
 * @param found what meaning.js made of the two versions: `doors` that need converting, `odd` ones nobody can judge
 * @param lost  stored values that changed without a formula
 */
export function doors(a, b, { found, lost, dec, saved }) {
  const out = { convs: {}, questions: [], blockers: [], notes: [], units: new Set(), names: new Map(), kept: {} }, D = b.contract?.doors ?? {}, was = a.contract?.doors ?? {}, ids = Object.keys(D);
  const field = (id) => { const at = b.facts[id]?.at; return at?.shape ? at.shape.replace(/^.*#/, '') : id.replace(/\[\]$/, ''); };
  const into = new Map(); for (const id in b.facts) for (const w of b.facts[id].writes) if (D[w.e.loc]?.way === 'in' && !into.has(w.e.loc)) into.set(w.e.loc, id);
  const about = (id) => { if (D[id].way === 'in') return into.has(id) ? [into.get(id)] : []; return [...new Set((b.facts[id]?.writes ?? []).flatMap((w) => locs(w.e)))].filter((l) => !b.facts[l]?.transient || D[l]); };
  const plain = (id) => D[id].way === 'in' || (b.facts[id]?.writes ?? []).every((w) => w.e.loc);
  const label = (id) => { const l = about(id); return l.length === 1 ? `${field(l[0])} in ${D[id].m}` : id; };
  const labels = new Map(ids.map((id) => [id, label(id)]));
  // `run(euros * 100)` stores no field, but it goes where one with the same change is read from.
  const kin = new Map(); for (const id of ids) if (about(id).length && found.doors[id]) kin.set(labels.get(id), [D[id].m, found.doors[id]]);
  for (const nm in b.contract?.types ?? {}) for (const m in b.contract.types[nm].at) for (const f of found.fields?.[nm] ?? []) { const g = found.moved[`${b.contract.types[nm].id}.${f}`]; if (m && g) kin.set(`${nm} in ${m}`, [m, g]); }
  for (const id of ids) if (!about(id).length) { const g = found.doors[id], l = g ? [...kin].filter(([, [m, h]]) => m === D[id].m && same({ ...g, round: 0, guess: 0 }, { ...h, round: 0, guess: 0 })) : []; labels.set(id, l.length === 1 ? l[0][0] : id); }
  const writes = new Set(ids.filter((id) => D[id].way === 'out').map((id) => labels.get(id)));
  for (const nm in b.contract?.types ?? {}) for (const m in b.contract.types[nm].at) if (b.contract.types[nm].at[m].out) writes.add(`${nm} in ${m}`);
  const asked = new Set(), ask = (l, text) => { if (asked.has(l)) return; asked.add(l); out.questions.push({ kind: 'saved', id: l, ask: text }); };
  const away = new Set(b.contract?.services ?? []), fresh = (id) => dec.saved?.[labels.get(id)] ?? dec.saved?.[id] ?? dec.saved?.[D[id].m], says = (id) => fresh(id) ?? saved?.[labels.get(id)] ?? saved?.[id] ?? saved?.[D[id].m];
  const service = (id, how) => { const m = D[id].m, q = out.questions.find((x) => x.id === m), l = about(id), what = l.length ? l.map((x) => x.replace(/^.*#/, '')).join(', ') : `what ${D[id].unit.replace(/^.*#/, '')} handles`; asked.add(labels.get(id)); if (q) { if (!q.list.includes(what)) q.list.push(what); q.dir = q.dir === D[id].way ? q.dir : ''; q.how = q.how === how ? how : ''; } else out.questions.push({ kind: 'service', id: m, list: [what], how, dir: D[id].way }); };
  const word = (id) => labels.get(id).startsWith(id) ? `What ${D[id].unit.replace(/^.*#/, '')} ${D[id].way === 'in' ? 'reads from' : 'saves in'} ${D[id].m}` : labels.get(id).replace(/ in [^ ]+( [^ ]+)?$/, '');
  const KEPT = "Say 'kept' to leave what is saved as it is (midair converts it on the way in and out), or 'new' if you converted it yourself.";

  for (const id of ids) {
    const x = D[id], old = was[id], g = found.doors[id], P = old?.conv ?? null, r = says(id); let c = P; if (!a.facts[id]) continue;
    const gone = about(id).find((l) => lost.has(l));
    if (fresh(id) === 'new') c = null;
    else if (gone) { c = null; if (r === 'kept') out.blockers.push({ unit: id, why: `there is no formula for ${gone}, so what is saved in ${x.m} cannot be converted on the way` }); else if (away.has(x.m)) ask(x.m, `${gone} changed its meaning, and it goes to or comes from ${x.m}. There is no formula to convert it on the way. Change the code so that ${x.m} still gets what it knows and say 'new', or give the value a new name.`); else ask(labels.get(id), `${gone} changed its meaning, and it is also kept in ${x.m}. There is no formula to convert it on the way, so convert what is saved there yourself and say 'new', or give the value a new name.`); }
    else if (found.odd[id]) { c = null; const ql = away.has(x.m) ? id : labels.get(id); ask(ql, away.has(x.m) ? `${D[id].unit} no longer sends ${x.m} the same: ${found.odd[id].replace('was saved before', 'was sent before').replace('would be saved now', 'would be sent now')}. If that is a mistake, correct the code. Say 'new' if it is meant to be so, or 'kept' to have midair convert it back.` : `${word(id)} changed: ${found.odd[id]}. ${KEPT}`); if ((away.has(x.m) ? dec.saved?.[id] : r) === 'kept') { asked.delete(ql); out.questions = out.questions.filter((q) => q.id !== ql); if (found.guess[id]) c = then(P, found.guess[id]); else out.blockers.push({ unit: id, why: `it saves in ${x.m}, and midair cannot tell how to convert what it saves now back to the old form` }); } }
    else if (g) {
      if (r === 'kept' || OWN.has(x.m) && !g.guess && writes.has(labels.get(id))) c = then(P, g);
      else if (away.has(x.m)) { c = null; service(id, describe(g)); }
      else { c = null; ask(labels.get(id), `${word(id)} changed its meaning (${describe(g)})${g.guess ? ', judging by the code that uses it' : ''}, and it is kept in ${x.m}. ${KEPT}`); }
      if (c === undefined) { c = null; out.blockers.push({ unit: id, why: 'several changes of codes and scales cannot be combined' }); }
    }
    out.convs[id] = none(c) ? null : c;
  }
  // A new spot for something that is already saved elsewhere: the same place, so the same form.
  for (const id of ids) if (!a.facts[id]) {
    const key = (y) => JSON.stringify([D[y].m, labels.get(y), about(y)]), near = ids.filter((y) => y !== id && a.facts[y] && key(y) === key(id)), base = [...new Set(near.map((y) => JSON.stringify(out.convs[y] ?? null)))].map((x) => JSON.parse(x)), r = says(id); out.convs[id] = null;
    const touched = base.length ? base : ids.filter((y) => a.facts[y] && D[y].m === D[id].m && about(y).some((l) => about(id).includes(l))).map((y) => out.convs[y]);
    if (touched.every(none)) continue;
    if (base.length === 1 && plain(id) && r !== 'new') out.convs[id] = base[0];
    else if ((dec.saved?.[id] ?? saved?.[id]) === 'kept') out.convs[id] = touched.find((x) => !none(x));
    else if (r !== 'new') ask(id, `${D[id].unit} is new and works with ${labels.get(id)}, where values have an older form (${describe(touched.find((x) => !none(x)))} on the way in). Does this code expect today's form ('kept', midair converts it), or does it convert by itself ('new')?`);
  }
  for (const nm in b.contract?.types ?? {}) for (const m in b.contract.types[nm].at) if (m && said(dec.saved, nm, m) !== 'new') for (const f of found.fields?.[nm] ?? []) { const g = found.moved[`${b.contract.types[nm].id}.${f}`]; if (g && !none(g)) out.kept[`${nm}.${f} in ${m}`] = describe(g); }
  for (const id of ids) {
    const c = out.convs[id]; if (c && !same(c, was[id]?.conv)) { const l = about(id); out.kept[`${l.length === 1 ? l[0].replace(/^.*#/, '') : D[id].unit.replace(/^.*#/, '')} in ${D[id].m}`] ??= describe(c); } if (!same(c, was[id]?.conv)) out.units.add(D[id].unit);
    if (c) for (const l of about(id)) { const f = b.facts[l]?.at?.field ?? l.replace(/^.*[#~.]/, ''); out.names.set(D[id].m, (out.names.get(D[id].m) ?? new Set()).add(f)); }
  }
  // Values that are handed to a place without a word about what they are: nothing would convert them.
  const moved = [...new Set([...Object.keys(found.moved ?? {}), ...lost])].filter((l) => !D[l] && b.facts[l] && !b.facts[l].transient && b.facts[l].type !== 'b');
  if (moved.length) for (const { id, m, unit, what, of } of b.contract?.blind ?? []) if ((!of || of.some((x) => moved.includes(x))) && dec.wire?.[id] === undefined) { out.questions.push({ kind: 'wire', id, options: "'ok'", ask: `${unit} ${away.has(m) ? 'hands' : 'saves'} \`${what}\` ${away.has(m) ? 'to' : 'in'} ${m}, and midair cannot see what is in it, so it converts nothing there. ${moved.slice(0, 4).join(', ')} changed meaning. Say 'ok' if none of that goes through there, or give it a type.` }); }
  for (const { id, kind, field: f } of b.contract?.doubts ?? []) if (kind === 'raw' && dec.wire?.[id] === undefined && saved?.[id] === undefined) {
    const l = moved.find((x) => x.endsWith(`.${f}`)); if (l) out.questions.push({ kind: 'wire', id, options: "'ok'", ask: `${id.split(': ')[0]} reads '${f}' from saved data without a type. If that is ${l.replace(/^.*#/, '')}, which changed its meaning, it can have the old form: give the data its type. Say 'ok' if it is something else.` });
  }
  for (const q of out.questions) if (q.kind === 'service') q.ask = stranger(q.id, q.list, q.how, q.dir);
  // Amounts written into the query itself have to be in the saved form as well.
  const texts = new Map((a.contract?.text ?? []).map((x) => [x.id, x.t]));
  for (const nm in b.contract?.types ?? {}) for (const m in b.contract.types[nm].at) if (m && found.fields?.[nm]?.length && b.contract.types[nm].at[m].row && !away.has(m) && said(dec.saved, nm, m) !== 'new') out.names.set(m, new Set([...(out.names.get(m) ?? []), ...found.fields[nm]]));
  for (const { id, m, t } of b.contract?.text ?? []) {
    const hit = [...(out.names.get(m) ?? [])].filter((f) => new RegExp(`\\b${f.replace(/\W/g, '\\$&')}\\b`, 'i').test(t)); if (!hit.length || texts.get(id) === t || !/(^|[^\w$?:.])\d|'[^']*'/.test(t) || dec.wire?.[id] !== undefined) continue;
    out.questions.push({ kind: 'wire', id, options: "'ok'", ask: `The query in ${id.replace(/: \w+$/, '')} is new or changed, and works with ${hit.join(', ')}. ${m} keeps the older form, so numbers and codes written in the query itself have to be in that form. Say 'ok' if they are.` });
  }
  return out;
}
