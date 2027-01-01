// What a program shows by way of a library such as React. What is only shown is not kept, so it may change. What stays from one time to the next is decided
// by which pieces are shown, in which order and with which keys: that is the shape, and it has to stay the same.
import { inside } from './scope.js'; import { key, propKey } from './flow.js';
const bare = (n) => { while (n && (n.type === 'ParenthesizedExpression' || n.type === 'ChainExpression')) n = n.expression; return n; };
/** What something on the page does not only show: it gives it back, or begins anew with it. */
const FEEDS = /^(value|checked|selected|default[A-Z]\w*|key|ref|type|dangerouslySetInnerHTML|contentEditable|multiple|min|max|step|maxLength|pattern|open|src|srcDoc|is|form|popover|data|action|suppress\w*)$/;
/** What keeps something by itself: a text that is being written, a place in a film. */
const STATEFUL = /^(input|textarea|select|option|optgroup|video|audio|iframe|canvas|details|dialog|object|embed|webview|form|fieldset|script|style|link|template|slot|svg|math)$/;
const TEXT = /^(toFixed|toString|join|toLocaleString|toLocaleDateString|toLocaleTimeString|toPrecision|padStart|padEnd|trim|toUpperCase|toLowerCase|repeat)$/;

/** @param {{role: string, prog: any}[]} roles @param {any} F what the flow analysis found @param {Map<string, Record<string, string>>} libraries what each name of each library does */
export function view(roles, F, libraries) {
  const nodes = new Set(), calls = [], parts = new Set(), W = F.world, refs = new Map();
  const named = (n) => { n = bare(n); if (n?.type === 'Identifier' && n.ref?.kind === 'import') { const d = n.ref.decl, l = libraries.get(d.parent.source.value); return l ? d.type === 'ImportSpecifier' ? { l, name: d.imported.name ?? d.imported.value } : { l, name: null } : null; }
    if (n?.type === 'MemberExpression') { const o = named(n.object); return o && o.name === null ? { l: o.l, name: key(n) } : null; } return null; };
  const kindOf = (n) => { const x = named(n); return x && x.name !== null ? x.l[x.name] ?? 'strange' : null; };
  /** What a call of the library does, or null for any other call. */
  const kind = (n) => n.type === 'CallExpression' ? kindOf(n.callee) : null;
  const shows = (n) => kind(n)?.startsWith('shows') ?? false;
  const typeOf = (n) => bare(n.arguments[0]), host = (n) => { const t = typeOf(n); return t?.type === 'Literal' || kindOf(t) === 'view'; };
  const rest = (n) => kind(n) === 'shows rest' ? n.arguments.slice(2) : [], propsOf = (n) => { const p = bare(n.arguments[1]); return p?.type === 'ObjectExpression' ? p : null; };
  const fns = (n) => [...F.pts.get(n) ?? []].filter((o) => o.kind === 'fn').map((o) => o.unit), strange = (n) => { const o = [...F.pts.get(n) ?? []]; return !o.length || o.some((x) => x.kind !== 'fn' && (x !== W || !wrapped(n))); };
  const wrapped = (n) => { n = bare(n); const d = n?.type === 'Identifier' && n.ref?.decl; return d?.type === 'VariableDeclarator' && d.init && kind(bare(d.init)) === 'part'; };
  const insideOf = (n) => { n = bare(n); if (n?.type === 'Identifier' && wrapped(n)) return insideOf(n.ref.decl.init); return n && kind(n) === 'part' ? insideOf(n.arguments[0]) : n ? fns(n) : []; };
  if (libraries.size) for (const { prog } of roles) { const all = [prog.ast]; for (let n; (n = all.pop());) {
    if (n.type === 'Identifier' && n.ref) { let l = refs.get(n.ref); if (!l) refs.set(n.ref, l = []); l.push(n); }
    if (n.type === 'ClassDeclaration' || n.type === 'ClassExpression') { if (n.superClass && named(n.superClass)) prog.dynamic = true; }
    // A name of the library can be called, or be the kind of something that is shown. With everything else nobody knows what becomes of it.
    if ((n.type === 'Identifier' || n.type === 'MemberExpression') && n.parent.type !== 'ImportSpecifier' && kindOf(n)) { const p = n.parent, k = kindOf(n); if (k === 'strange' || !(p.type === 'CallExpression' && (p.callee === n ? k !== 'view' && k !== 'piece' : p.arguments[0] === n && shows(p)))) prog.dynamic = true; }
    else if (n.type === 'Identifier' && named(n) && !(n.parent.type === 'MemberExpression' && n.parent.object === n) && !n.parent.type.startsWith('Import')) prog.dynamic = true;
    if (n.type === 'CallExpression') { const k = kind(n); if (k?.startsWith('shows')) { calls.push(n); if (n.arguments.some((a) => a.type === 'SpreadElement')) prog.dynamic = true; if (!host(n)) for (const u of insideOf(typeOf(n))) parts.add(u); } else if (k === 'part') for (const u of insideOf(n)) parts.add(u); }
    for (const x of inside(n)) all.push(x); } }
  // The objects that only carry something to the library.
  const list = (n) => { n = bare(n); if (n?.type === 'ArrayExpression') { nodes.add(n); n.elements.forEach(list); } };
  for (const n of calls) { const p = propsOf(n); if (p) { nodes.add(p); for (const x of p.properties) if (x.type === 'Property') { const k = propKey(x); if (k === 'children') list(x.value); else if (host(n) && k === 'style' && bare(x.value).type === 'ObjectExpression') nodes.add(bare(x.value)); } } rest(n).forEach(list); }
  // What a part reads of what it is given: by name, or in a way that may be anything.
  const given = new Map(), readers = new Map(); let any = false; const reader = (k, n) => { let l = readers.get(k); if (!l) readers.set(k, l = []); l.push(n); };
  for (const u of parts) { const p = u.node.params[0]; if (!p) continue; if (u.args) any = true; const q = p.type === 'AssignmentPattern' ? p.left : p;
    if (q.type === 'ObjectPattern') for (const x of q.properties) { const k = x.type === 'RestElement' ? null : propKey(x), v = x.type === 'RestElement' ? x.argument : x.value.type === 'AssignmentPattern' ? x.value.left : x.value; if (k === null) any = true; else if (v.type !== 'Identifier') reader(k, null); else { given.set(v.ref, k); for (const r of refs.get(v.ref) ?? []) if (r !== v) reader(k, r); reader(k, undefined); } }
    else if (q.type === 'Identifier') { given.set(q.ref, null); for (const r of refs.get(q.ref) ?? []) { if (r === q) continue; const m = r.parent; if (m.type === 'MemberExpression' && m.object === r && key(m) !== null && !(m.parent.type === 'AssignmentExpression' && m.parent.left === m)) reader(key(m), m); else any = true; } } else any = true; }
  const isGiven = (v) => given.has(v);
  /** Does the analysis only see that a part reads what it was given? */
  const ofPart = (r) => r.from?.type === 'Given' && r.from.i === 0 && parts.has(r.from.unit) || r.node && bare(r.node.object)?.type === 'Identifier' && given.get(bare(r.node.object).ref) === null && isGiven(bare(r.node.object).ref);
  /** Does the program look into pieces of view that it has made? Then nothing is only shown. */
  const opened = F.reads.some((r) => r.f === 'props' && r.objs.has(W)); if (opened) nodes.clear();
  const V = { kind, shows, nodes, parts, ofPart, opened, used: calls.length > 0 };

  /** @param {{made: any, asked: Set<string>, stores: Map<any, any[]>, isCell: any, inline: Map<any, any>, entries: Map<any, any[]>, nameOf: any, hash: any}} o */
  V.shapes = ({ made, asked, stores, isCell, inline, entries, nameOf, hash }) => {
    const feeds = (role, k) => FEEDS.test(k) || asked.has(`${role}:.${k}`) || asked.has(role + ':attribute') || k === 'className' && asked.has(role + ':class') || /^data-/.test(k) && asked.has(role + ':.dataset') || k === 'style' && asked.has(role + ':property');
    // Which of them are only shown, wherever they are read? All of them, until one is found that is not.
    const only = new Map([...readers.keys()].map((k) => [k, !any]));
    const shown = (n, role) => { // is this only part of a text, or of something that is shown?
      if (n === undefined) return true; if (n === null) return false; const p = n.parent;
      switch (p.type) {
        case 'ParenthesizedExpression': case 'ChainExpression': case 'TemplateLiteral': return shown(p, role); case 'BinaryExpression': return p.operator === '+' && shown(p, role);
        case 'ConditionalExpression': return p.test !== n && shown(p, role); case 'LogicalExpression': return p.right === n && shown(p, role);
        case 'MemberExpression': return p.object === n && TEXT.test(key(p) ?? '') && p.parent.type === 'CallExpression' && p.parent.callee === p && shown(p.parent, role);
        case 'ArrayExpression': { if (!nodes.has(p)) return false; let a = p; while (a.parent.type === 'ArrayExpression' || a.parent.type === 'ParenthesizedExpression') a = a.parent; return shown(a, role); }
        case 'CallExpression': return shows(p) && p.arguments.indexOf(n) >= 2 && rest(p).includes(n) && (host(p) ? !asked.has(role + ':tree') : only.get('children') ?? true);
        case 'Property': { const o = p.parent; if (p.value !== n || !nodes.has(o)) return false; if (!shows(o.parent)) return !feeds(role, 'style'); const k = propKey(p); if (k === null) return false; if (host(o.parent)) return k === 'children' ? !asked.has(role + ':tree') : !feeds(role, k); return !strange(typeOf(o.parent)) && !any && (only.get(k) ?? true); }
        default: return false;
      }
    };
    const roleOf = (n) => { while (n.parent) n = n.parent; return roles.find((r) => r.prog.ast === n).role; };
    for (let more = true; more;) { more = false; for (const [k, l] of readers) if (only.get(k) && l.some((n) => !shown(n, n && roleOf(n)))) { only.set(k, false); more = true; } }
    const busy = new Set(), drawn = new Set(parts), short = (s) => s.length > 400 ? '#' + hash(s) : s;
    const plain = (n) => n.type === 'Literal' || n.type === 'TemplateLiteral' || n.type === 'BinaryExpression' || n.type === 'UnaryExpression' || F.pts.has(n) && !F.pts.get(n).size || n.type === 'MemberExpression' && key(n) === 'length' || n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && TEXT.test(key(n.callee) ?? '') || n.type === 'CallExpression' && n.callee.type === 'Identifier' && !n.callee.ref && /^(String|Number)$/.test(n.callee.name);
    const call = (u) => { drawn.add(u); return [...F.rets.get(u) ?? []].map((e) => shape(e, u)); };
    /** Is there nothing in a part that stays from one time to the next? */
    const stillMemo = new Map(), still = (u) => { if (stillMemo.has(u)) return stillMemo.get(u); stillMemo.set(u, false); let r = !u.fixed; const l = [u.node.body]; for (let n; r && (n = l.pop());) { if (n.type === 'CallExpression' && (kind(n) === 'keeps' || kind(n) === 'holds' || /^use[A-Z]/.test(n.callee.name ?? n.callee.property?.name ?? ''))) r = false; l.push(...inside(n)); } r &&= call(u).every((x) => x === ''); stillMemo.set(u, r); return r; };
    /** Several things next to each other. Where each one stands decides which one it is the next time. */
    const row = (l, unit) => l.map((x, i) => { if (x?.type === 'SpreadElement') return '...' + made(x.argument, unit); const s = shape(x, unit); return s && `${i}:${s}`; }).filter(Boolean).join();
    /** The shape is empty for texts, and for pieces that keep nothing and have nothing in them that does. */
    const shape = (n, unit) => {
      n = bare(n); if (!n) return ''; if (plain(n)) return asked.has(roleOf(n) + ':tree') ? made(n, unit) : ''; if (busy.has(n)) return '~'; busy.add(n); let r; const s = (x) => shape(x, unit);
      switch (n.type) {
        case 'ConditionalExpression': { const a = s(n.consequent), b = s(n.alternate); r = a || b ? `(${made(n.test, unit)}?${a}:${b})` : ''; break; }
        case 'LogicalExpression': { const a = n.operator === '&&' ? '' : s(n.left), b = s(n.right); r = a || b ? `(${made(n.left, unit)}${n.operator}${b})` : ''; break; }
        case 'ArrayExpression': r = row(n.elements, unit); r &&= `[${r}]`; break;
        case 'Identifier': { const v = n.ref, l = v && !isCell(v) && !inline.has(v) && !isGiven(v) ? [...new Map((stores.get(v) ?? []).map((x) => [x.expr, x])).values()] : []; r = l.length === 1 && l[0].how === '=' && l[0].expr.start !== undefined ? shape(l[0].expr, l[0].unit ?? unit) : made(n, unit); break; }
        case 'CallExpression': {
          if (shows(n)) { r = piece(n, unit); break; } const to = [...new Set(entries.get(n) ?? [])], in1 = to.flatMap(call);
          if (to.length && in1.every((x) => x === '') && (F.pts.get(n.callee)?.size ? ![...F.pts.get(n.callee)].some((o) => o === W) || key(n.callee) === 'map' : key(n.callee) === 'map')) { r = ''; break; }
          r = `${made(n.callee, unit)}{${to.map((u) => nameOf.get(u)).sort().join()}}(${n.arguments.map((a) => a.type === 'SpreadElement' ? '...' + made(a.argument, unit) : a.unit ? `{${nameOf.get(a.unit)}}` : made(a, unit)).join()})`; break; }
        default: r = made(n, unit);
      }
      busy.delete(n); return short(r);
    };
    const piece = (n, unit) => {
      const h = host(n), t = typeOf(n), role = roleOf(n), p = propsOf(n), out = [], odd = !h && strange(t), tag = h && t.type === 'Literal' ? String(t.value) : null, lasts = tag !== null && (STATEFUL.test(tag) || tag.includes('-')), to = h ? [] : insideOf(t);
      if (!h && !odd && to.length && to.every(still)) return ''; let kids = '', own = '';
      if (p) for (const x of p.properties) {
        if (x.type === 'SpreadElement') { out.push('...' + made(x.argument, unit)); continue; } const k = propKey(x), v = bare(x.value); if (k === null) { out.push(made(x.value, unit)); continue; } if (k === 'key') { own = made(v, unit); continue; }
        if (h) { if (k === 'children') kids = v.type === 'ArrayExpression' ? row(v.elements, unit) : row([v], unit); else if (!(v.unit && k !== 'ref') && (lasts ? feeds(role, k) : feeds(role, k) && !/^(type|src|value|min|max|step|form|data|action|pattern)$/.test(k) || asked.has(`${role}:.${k}`))) out.push(`${k}=${made(v, unit)}`); }
        else if (odd || any || k === 'ref') out.push(`${k}=${made(v, unit)}`); else if (readers.has(k)) out.push(only.get(k) ? `${k}=${v.type === 'ArrayExpression' ? row(v.elements, unit) : row([v], unit)}` : `${k}=${made(v, unit)}`);
      } else if (n.arguments[1]) { const s = made(n.arguments[1], unit); if (s !== 'null') out.push(s); }
      if (kind(n) === 'shows' && n.arguments[2]) own = made(n.arguments[2], unit); if (rest(n).length) kids = row(rest(n), unit);
      return h && !lasts && !kids && !out.length ? '' : `<${made(t, unit)} ${own} ${out.sort().join(' ')}>${kids}`;
    };
    V.shape = shape; V.drawn = drawn;
    // Functions that a part calls to make some of what it shows belong to it.
    for (let n = -1; n !== drawn.size;) { n = drawn.size; for (const u of [...drawn]) call(u); }
  };
  return V;
}
