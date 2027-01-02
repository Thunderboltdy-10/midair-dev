// Writes down what the flow analysis found, in the form that the core reads: every part of the application, what it can reach, and what fills each cell.
import { createHash } from 'node:crypto'; import { isBuiltin } from 'node:module';
import { inside, names, read } from './scope.js';
import { flow, key, propKey, AT_ONCE } from './flow.js'; import { view } from './view.js'; import { slicer, flat } from './slice.js'; import { PLATFORM, FIELDS, METHODS } from './platform.js';

const hash = (s) => createHash('sha256').update(s).digest('hex').slice(0, 32);
const ROOT = 1, UNKNOWN = 2, HIDDEN = 4, UNCOUNTED = 8, LATE = 16;
/** A wait that ends by itself. What is handed to one of these is called once and then forgotten. */
const ONCE = new Set(['setTimeout', 'setImmediate', 'queueMicrotask', 'requestAnimationFrame', 'requestIdleCallback', 'nextTick']);
/** These call a function that they are given, now or later. */
const TAKES = new Set([...AT_ONCE, ...ONCE, 'call', 'apply', 'construct', 'addEventListener', 'on', 'once', 'then', 'catch', 'finally', 'setInterval', 'from', 'fromAsync', 'groupBy', 'addListener', 'onExit']);
/** What may lead to the document, and what the one who is asked may be when something happens. */
const LEADS = /^(ownerDocument|document|contentDocument|parentNode|getRootNode|startContainer|endContainer|commonAncestorContainer|anchorNode|focusNode|baseNode|extentNode|offsetNode|composedPath)$/, AIMS = /^(target|currentTarget|srcElement|relatedTarget|originalTarget)$/;
/** What a page or a system keeps for a program through its methods: who changes it, and who can see that. Plain properties need no such list. */
const KEPT = { class: [/^(add|remove|toggle|replace)$/, /^contains$/], attribute: [/^(setAttribute|removeAttribute|toggleAttribute)$/, /^(getAttribute|hasAttribute|getAttributeNames)$/], item: [/^(setItem|removeItem)$/, /^getItem$/], property: [/^(setProperty|removeProperty)$/, /^getPropertyValue$/],
  tree: [/^(append|prepend|before|after|appendChild|insertBefore|replaceChildren|replaceWith|replaceChild|removeChild|insertAdjacentHTML|insertAdjacentElement|insertAdjacentText|remove)$/, /^(querySelectorAll|getElementsByClassName|getElementsByTagName|closest|matches|contains|indexOf)$/] };
/** What the program tells itself by way of the system. Whoever hears it is another beginning. */
const TELLS = /^(postMessage|dispatchEvent|emit|pushState|replaceState)$/;
/** Ways to look at the same bytes: what is put in by one can be read by another. */
const BYTES = /^(get|set)(Big)?(Ui|I)nt\d+$|^(get|set)Float\d+$/;
const TREE = /^(children|childNodes|firstChild|lastChild|firstElementChild|lastElementChild|nextSibling|previousSibling|nextElementSibling|previousElementSibling|parentNode|parentElement|childElementCount|innerHTML|outerHTML|textContent|innerText)$/, TREE_SET = /^(innerHTML|outerHTML|textContent|innerText)$/;

/** Things of the language that look at nothing but what they are given, and methods that only look at the text, the number or the event that has them. */
const ALONE = /^(Math|JSON|String|Number|Boolean|Array|Object|Date|Symbol|BigInt|Error|TypeError|RangeError|RegExp|Intl|Map|Set|WeakMap|WeakSet|parseInt|parseFloat|isNaN|isFinite|performance|crypto|console|encodeURIComponent|decodeURIComponent|encodeURI|decodeURI|structuredClone|URL|URLSearchParams|setTimeout|setInterval|clearTimeout|clearInterval|requestAnimationFrame|cancelAnimationFrame|queueMicrotask)$/;
const CALM = /^(toLowerCase|toUpperCase|trim|trimStart|trimEnd|split|charAt|charCodeAt|codePointAt|padStart|padEnd|startsWith|endsWith|toFixed|substr|substring|repeat|localeCompare|normalize|createElement|createElementNS|createTextNode|createDocumentFragment|preventDefault|stopPropagation|stopImmediatePropagation|addEventListener|removeEventListener)$/;
/** What every text, number, list or map of the language can do. It only goes wrong when something else is there than the program thinks. */
const PLAIN = new Set([Array, String, Number, Map, Set, Date, RegExp].flatMap((c) => Object.getOwnPropertyNames(c.prototype)));
const literal = (n) => n && (n.type === 'Literal' && !n.regex || n.type === 'UnaryExpression' && ['-', '+', '!', 'void'].includes(n.operator) && literal(n.argument) || n.type === 'TemplateLiteral' && !n.expressions.length);
/** Makes something, and can neither notice nor change anything else. */
export const pure = (n) => !n || literal(n) || n.type === 'ArrowFunctionExpression' || n.type === 'FunctionExpression' || n.type === 'ArrayExpression' && n.elements.every(pure) || n.type === 'ObjectExpression' && n.properties.every((p) => p.type === 'Property' && !p.computed && pure(p.value))
  || n.type === 'Literal' || n.type === 'NewExpression' && n.callee.type === 'Identifier' && !n.callee.ref && /^(Map|Set|WeakMap|WeakSet)$/.test(n.callee.name) && !n.arguments.length || n.type === 'NewExpression' && n.callee.type === 'MemberExpression' && n.callee.object.name === 'Intl' && !n.callee.object.ref && n.arguments.every(pure)
  || n.type === 'ClassExpression' && !n.superClass && n.body.body.every((m) => m.type !== 'StaticBlock' && !m.static && !m.computed);

/** @param {{role: string, text: string, file?: string}[]} files one built file for each process @param {{app: string, build: string, libraries?: Map<string, Record<string, string>>}} about `libraries` says for some imported files what each of their names does. */
export function describe(files, { app, build, libraries = new Map(), strange: others = [] }) {
  const roles = files.map((f) => ({ role: f.role, prog: read(f.text, f.file ?? f.role + '.js') })), F = flow(roles), W = F.world,
    strange = roles.flatMap(({ role, prog }) => { const l = [...prog.globals].filter((g) => !PLATFORM.has(g) && !F.outside.has(g)).concat(prog.ast.body.filter((n) => n.source && !(libraries.has(n.source.value) || role !== 'window' && isBuiltin(n.source.value))).map((n) => n.source.value)); if (l.length || role === 'window' && others.length) prog.dynamic = true; return [...l, ...role === 'window' ? others : []].map((x) => `${role}: ${x}`); }), // what nobody has described may keep anything
    V = view(roles, F, libraries);
  const progOf = new Map(), nameOf = new Map(), varName = new Map(), inline = new Map(), stmtOf = new Map(), units = [];
  const stores = new Map(), count = (m, k, v) => { let l = m.get(k); if (!l) m.set(k, l = []); l.push(v); };
  for (const s of F.stores) if (s.v) count(stores, s.v, s);

  // Names. They come from what the developer wrote, never from a place in the text or the order of things.
  const numeric = (f) => f === null || /^\d+$/.test(f);
  const src = (n) => progOf.get(n).text.slice(n.start, n.end);
  const label = (n) => n.type === 'Identifier' ? n.name : n.type === 'MemberExpression' && !n.computed ? `${label(n.object)}.${n.property.name}` : n.type === 'ThisExpression' ? 'this' : n.type === 'CallExpression' ? `${label(n.callee)}(${n.arguments.map((a) => a.type === 'Literal' ? a.raw : '').join()})` : '';
  const hint = (n) => { if (n.id) return n.id.name; const p = n.parent; if (!p) return '';
    if (p.type === 'VariableDeclarator' && p.init === n && p.id.type === 'Identifier') return p.id.name; if (p.type === 'AssignmentExpression') return label(p.left); if (p.type === 'AssignmentPattern') return label(p.left);
    if (p.type === 'Property') return (p.kind === 'init' ? '' : p.kind + ' ') + (p.computed ? '[]' : String(p.key.name ?? p.key.value)) + (p.parent.type === 'ObjectExpression' && hint(p.parent) ? '@' + hint(p.parent) : '');
    if (p.type === 'MethodDefinition' || p.type === 'PropertyDefinition') return `${hint(p.parent.parent)}.${p.static ? 'static ' : ''}${p.kind === 'get' || p.kind === 'set' ? p.kind + ' ' : ''}${p.computed ? '[]' : p.key.name ?? p.key.value}`;
    if (p.type === 'CallExpression' || p.type === 'NewExpression') { const i = p.arguments.indexOf(n); const to = /^(VariableDeclarator|AssignmentExpression)$/.test(p.parent?.type) ? hint(p) : ''; return i < 0 ? `${to && to + '='}()` : `${to && to + '='}${label(p.callee)}(${p.arguments.slice(0, i).map((a) => a.type === 'Literal' ? a.raw : label(a)).join()})#${i}`; }
    return p.type === 'ReturnStatement' ? 'return' : p.type === 'AwaitExpression' || p.type === 'ConditionalExpression' || p.type === 'LogicalExpression' ? hint(p) : ''; };
  for (const { role, prog } of roles) { const all = [prog.ast]; for (let n; (n = all.pop());) { progOf.set(n, prog); for (const x of inside(n)) all.push(x); } nameOf.set(prog.top, role + ':'); prog.top.role = role; for (const u of prog.units) { u.role = role; u.prog = prog; if (!u.top) units.push(u); } }

  /** The text of a piece of code with the full names of everything it refers to, and without the functions inside it, which are parts of their own. */
  const text = (n, unit, deep = false) => {
    const prog = progOf.get(n), put = new Map();
    const look = (x) => { if (x !== n && x.unit && !deep) { put.set(x.start, [x.end, `{fn ${nameOf.get(x.unit) ?? hint(x)}}`]); return; } if (x.type === 'Identifier' && x.ref) { const s = x.ref, k = inline.has(s) ? `(${text(inline.get(s), unit)})` : s.unit !== unit || s.unit.top ? '$' + varName.get(s) : null; if (k) { const p = x.parent; put.set(x.start, [x.end, p?.type === 'Property' && p.shorthand ? `${x.name}: ${k}` : k]); } } for (const y of inside(x)) look(y); };
    look(n); const out = []; let line = null, i = first(prog.tokens, n.start);
    for (; i < prog.tokens.length && prog.tokens[i].start < n.end;) { const t = prog.tokens[i], p = put.get(t.start); if (line !== null && prog.text.slice(line, t.start).includes('\n')) out.push('\n'); if (p && p[0] > t.start) { out.push(p[1]); line = p[0]; while (i < prog.tokens.length && prog.tokens[i].start < p[0]) i++; } else { out.push(prog.text.slice(t.start, t.end)); line = t.end; i++; } } return out.join(' ');
  };
  const first = (t, at) => { let lo = 0, hi = t.length; while (lo < hi) { const m = lo + hi >> 1; if (t[m].start < at) lo = m + 1; else hi = m; } return lo; };
  /** Is this filled before anybody can look at it? A `var` is there before it has a value. */
  const sureVar = (v, d) => { const body = d.parent.parent; if (body !== v.unit.node && body !== v.unit.node.body) return false; const l = [v.unit.node]; for (let n; (n = l.pop());) { if (n.type === 'Identifier' && n.ref === v && n.start < d.start) return false; l.push(...inside(n)); } return true; };
  // A variable that never changes and begins with a plain value is that value.
  for (const { prog } of roles) for (const u of prog.units) { for (const v of u.vars) { const d = v.decl; if ((v.kind === 'const' || (v.kind === 'let' || v.kind === 'var') && (stores.get(v) ?? []).length === 1) && d?.type === 'VariableDeclarator' && d.id.type === 'Identifier' && literal(d.init) && (v.kind !== 'var' || sureVar(v, d))) inline.set(v, d.init); v.outer = v.scope === prog.top.scope; } }
  const nameUnit = (u) => [nameOf.get(u.up) + (u.up.top ? '' : '/'), hint(u.node)];
  const nameVars = (u) => { const seen = new Map(), at = nameOf.get(u); for (const v of u.vars) { const k = (seen.get(v.name) ?? 0) + 1; seen.set(v.name, k); varName.set(v, `${at}${u.top ? '' : '.'}${v.name}${k > 1 ? '#' + k : ''}`); } };
  const nameKids = (u) => { nameVars(u); const by = new Map(); for (const k of u.kids) { const [b, h] = nameUnit(k); count(by, b + h, k); }
    for (const [n, l] of by) { if (l.length === 1 && !n.endsWith('/') && !n.endsWith(':')) { nameOf.set(l[0], n); continue; } const same = new Map(), has = l.map((k) => [...k.vars.filter((v) => v.kind !== 'param' && v.kind !== 'self').map((v) => v.name)]); for (const [i, k] of l.entries()) { const only = has[i].find((x) => !has.some((h, j) => j !== i && h.includes(x))), own = only ? `${n}~with ${only}` : `${n}~${hash(text(k.node, k, true)).slice(0, 10)}`, c = (same.get(own) ?? 0) + 1; same.set(own, c); nameOf.set(k, own + (c > 1 ? '+' + c : '')); } }
    for (const k of u.kids) nameKids(k); };
  for (const { prog } of roles) nameKids(prog.top);
  const siteName = new Map(); { const by = new Map(); for (const o of F.objs) if (o.kind !== 'fn' && o.kind !== 'port') { const u = o.unit; count(by, (u ? nameOf.get(u) : o.role + ':') + '{' + (o.event ? 'message' : o.kind === 'resolver' ? 'resolver' : o.cls ? 'new ' + hint(o.cls.node) : o.node ? hint(o.node) : '') + '}', o); } for (const [n, l] of by) for (const o of l) siteName.set(o, l.length === 1 ? n : `${n}~${o.node ? hash(text(o.node, o.unit ?? null, true)).slice(0, 10) + (l.filter((x) => x !== o && x.node && src(x.node) === src(o.node)).length ? '+' + l.indexOf(o) : '') : l.indexOf(o)}`); }
  for (const o of F.objs) if (o.kind === 'fn') siteName.set(o, nameOf.get(o.unit) + '{}');
  const unitObj = new Map(); for (const o of F.objs) if (o.kind === 'fn') unitObj.set(o.unit, o);

  // What is still there when nothing is going on: what the variables of the program lead to, and what is held outside.
  const lasting = new Set(), todo = []; const keep = (x) => { if (x !== W && !lasting.has(x)) { lasting.add(x); todo.push(x); } };
  for (const { prog } of roles) for (const v of prog.top.vars) if (v.outer || v.inner) keep(v); for (const o of F.objs) if (o.out || o.kind === 'port') keep(o);
  const isVar = (x) => x.scope !== undefined && x.unit !== undefined && !x.kind?.startsWith?.('obj') && x.fields === undefined;
  for (let x; (x = todo.pop());) { if (isVar(x)) for (const o of F.held.get(x) ?? []) keep(o); else { for (const s of x.fields.values()) s.forEach(keep); if (x.kind !== 'promise') x.all.forEach(keep); if (x.cls) for (let c = x.cls; c; c = c.up) for (const m of c.methods.values()) m.forEach(keep); if (x.methods) for (const m of x.methods.values()) m.forEach(keep); for (const m of x.access?.values() ?? []) m.forEach(keep); x.protos?.forEach(keep); if (x.kind === 'fn') { for (const v of x.unit.holds) keep(v); if (x.unit.arrow && x.unit.self) for (const o of F.self.get(outerThis(x.unit)) ?? []) keep(o); } } }
  function outerThis(u) { while (u.arrow && u.up) u = u.up; return u; }
  /** Does this variable keep something between one piece of work and the next? */
  const changed = (v) => (stores.get(v) ?? []).length > 0, isCell = (v) => lasting.has(v) && !inline.has(v) && !(['function', 'class', 'self'].includes(v.kind) && !changed(v));
  const fieldCell = (o, f) => `${siteName.get(o)}.${f ?? '*'}`, hasCells = (o) => lasting.has(o) && !V.nodes.has(o.node) && (o.kind !== 'fn' || [...o.fields.keys()].some((f) => f !== 'prototype')) && o.kind !== 'port' && o.kind !== 'resolver' && o.kind !== 'promise';

  // Which code can be begun from which.
  const next = new Map(), entries = new Map(); const ownerOf = (unit, n) => unit && !unit.top ? unit : n ? statement(n) : null;
  function statement(n) { while (n && n.parent && n.parent.type !== 'Program') n = n.parent; return n; }
  const link = (from, to, n) => { if (!from || !to) return; let s = next.get(from); if (!s) next.set(from, s = new Set()); s.add(to); if (n) count(entries, n, to); };
  const lists = new Map(); for (const c of F.calls) if (c.from) { link(ownerOf(c.from, c.n), c.to, c.n); if (c.n) count(lists, c.n, c); }
  const handlers = new Map(); for (const o of F.objs) if (o.kind === 'port') handlers.set(`${o.to}>${o.role}`, [...(o.fields.get('onmessage') ?? [])].filter((x) => x.kind === 'fn').map((x) => x.unit));
  for (const s of F.sends) for (const h of handlers.get(`${s.from}>${s.to}`) ?? []) link(ownerOf(s.unit, s.expr), h, s.expr.parent);
  const reach = (x) => { const seen = new Set([x]), l = [x]; for (let y; (y = l.pop());) for (const z of next.get(y) ?? []) if (!seen.has(z)) { seen.add(z); l.push(z); } return seen; };
  const isRoot = (u) => !!unitObj.get(u)?.out;

  // What the program itself puts into a page or a system, and what it asks back later.
  const begun = new Set(); for (const u of units) if (isRoot(u) || [...handlers.values()].some((l) => l.includes(u))) for (const x of reach(u)) begun.add(x);
  // Somebody may read a field by a name that is worked out, or all that a thing has of its own. Of the fields that things of a page have from the beginning
  // only those can be meant that the program names somewhere.
  const put = new Set(), named = new Map(roles.map(({ role, prog }) => { const s = new Set(), all = [prog.ast]; for (let n; (n = all.pop());) { for (const x of inside(n)) all.push(x); if (n.type === 'Literal' && typeof n.value === 'string') s.add(n.value); else if (n.type === 'TemplateLiteral') n.quasis.forEach((q) => s.add(q.value.cooked)); else if ((n.type === 'Property' && n.parent.type === 'ObjectExpression' || n.type === 'MethodDefinition' || n.type === 'PropertyDefinition') && !n.computed) s.add(String(n.key.name ?? n.key.value)); else if (n.type === 'AssignmentExpression' && n.left.type === 'MemberExpression' && !n.left.computed) put.add(n.left.property.name); } return [role, s]; }));
  // The document is an object of its own, and everybody has it under that name. What is put into one of its fields is not put into a field of the program with
  // the same name. But it has to be sure that nobody has the document under another name as well.
  const isDoc = (n) => n?.type === 'Identifier' && !n.ref && n.name === 'document', alias = new Map(roles.map(({ role, prog }) => { let leads = false, hears = false, aims = false; const all = [prog.ast];
    for (let n; (n = all.pop());) { for (const x of inside(n)) all.push(x); if (isDoc(n) && !(n.parent.type === 'MemberExpression' && n.parent.object === n)) leads ||= !(n.parent.type === 'UnaryExpression' && n.parent.operator === 'typeof'); if (n.type === 'ThisExpression') aims = true;
      const k = n.type === 'MemberExpression' ? key(n) : n.type === 'Property' ? propKey(n) : undefined; if (k === undefined) continue; if (k === null ? [...named.get(role)].some((x) => LEADS.test(x)) : LEADS.test(k)) leads = true; if (k !== null && AIMS.test(k)) aims = true; if (k === 'addEventListener' || /^on[a-z]/.test(k)) { const o = n.object; if (!o || o.type === 'Identifier' && !o.ref) hears = true; } }
    return [role, leads || hears && aims || prog.globals.has('addEventListener') && aims]; }));
  const reached = (r, f, at) => asked.has(`${r}:${at}any`) && (!FIELDS.has(f) || asked.has(`${r}:${at}some`) && named.get(r).has(f));
  const asked = new Set(), unitAt = new Map();
  for (const r of F.reads) if (r.objs.has(W) && begun.has(r.unit) && !V.ofPart(r)) { if (numeric(r.f)) asked.add(`${r.unit.role}:.*`); const doc = isDoc(r.node?.object), to = [...doc ? [] : [''], ...doc || alias.get(r.unit.role) ? ['document.'] : []]; if (r.f === null) { const c = r.node?.parent; if (r.whole || r.node && !(c.type === 'CallExpression' && c.callee === r.node)) for (const t of to) { asked.add(`${r.unit.role}:${t}any`); if (r.node) asked.add(`${r.unit.role}:${t}some`); } continue; } if (doc || alias.get(r.unit.role)) asked.add(`${r.unit.role}:document.${r.f}`); if (!doc) asked.add(`${r.unit.role}:.${r.f}`); if (r.f === 'className') asked.add(r.unit.role + ':class'); if (TREE.test(r.f)) asked.add(r.unit.role + ':tree'); }
  const methods = (u, f) => { const l = [u.top ? null : u.node.body]; for (let n; (n = l.pop());) { if (n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && (F.pts.get(n.callee.object)?.has(W))) f(key(n.callee), n); for (const x of inside(n)) if (!x.unit) l.push(x); } };
  for (const u of units) if (begun.has(u)) methods(u, (m, n) => { if (m === null) return; for (const k in KEPT) if (KEPT[k][1].test(m)) asked.add(`${u.role}:${k}`); if (BYTES.test(m) && m[0] === 'g') asked.add(`${u.role}:.*`); if (/^(querySelector|querySelectorAll|closest|matches)$/.test(m)) { const a = n.arguments[0]; if (a?.type !== 'Literal' || !/^#[\w-]+$/.test(a.value)) for (const k of ['class', 'attribute', 'tree']) asked.add(`${u.role}:${k}`); } if (/^getElementsByClassName$/.test(m)) asked.add(u.role + ':class'); });

  // ---- What a value is made from ------------------------------------------------------------------------------------------------------
  // While a text is made, `sink` collects what the value depends on at that moment: cells, variables, `<role|field` for something outside, and `!` for
  // anything else that could be different a moment later.
  let sink = new Set(); const noted = (f) => { const was = sink; sink = new Set(); const t = f(), r = sink; sink = was; return [t, r]; }, also = (l) => { for (const x of l) sink.add(x); };
  const fieldOf = new Map(), fieldRef = (o, f) => { const k = `${hasCells(o) ? '' : '~'}${siteName.get(o)}`, n = `${k}.${f ?? '*'}`; if (!fieldOf.has(n)) fieldOf.set(n, [k, f ?? '*']); return n; };
  const ours = F.objs.filter((o) => o.out && hasCells(o)), outsideRef = (role, f) => { sink.add(`<${role}|${f ?? '*'}`); for (const x of ours) if (f === null || x.fields.has(f)) sink.add(fieldRef(x, f)); };
  /** Everything that a function, and what it calls, may look at. */
  const lookMemo = new Map(), lookedAt = (u) => { let l = lookMemo.get(u); if (l) return l; lookMemo.set(u, l = new Set(['!'])); for (const x of reach(u)) { l.add(`<${x.role ?? u.role}|*`); const all = [x.type ? x : x.node]; for (let n; (n = all.pop());) { if (n.type === 'Identifier' && n.ref && isCell(n.ref)) l.add(varName.get(n.ref)); for (const o of F.pts.get(n) ?? []) if (o !== W && (o.fields || o.all) && o.kind !== 'port') l.add(fieldRef(o, null)); for (const y of inside(n)) if (y === n || !y.unit) all.push(y); } } return l; };
  const deepMemo = new Map(), deep = (u) => { also(lookedAt(u)); let d = deepMemo.get(u); if (!d) { const l = [...reach(u)].map((x) => x.type ? text(x, x) : `${nameOf.get(x)}=${text(x.node, x)}`).sort(); deepMemo.set(u, d = hash(l.join('\n\n'))); } return d; };
  let busy = new Map(), low = Infinity, memo = new Map(), thrown = null;
  /** Everything that the program may throw, or let a promise fail with. Whoever catches something may get any of it. */
  const caught = () => {
    if (thrown === null) { thrown = ['itself', []]; const was = [busy, low, memo]; busy = new Map(); low = Infinity; memo = new Map();
      const [t, l] = noted(() => '#' + hash([...new Set(F.throws.map((t) => made(t.expr, t.unit)))].sort().join('\n'))); [busy, low, memo] = was; thrown = [t, l]; }
    also(thrown[1]); return thrown[0];
  };
  const made = (n, unit) => { // what is in an expression, as a text that is the same only where the same is meant
    if (!n) return 'nothing'; const had = memo.get(n); if (had) { also(had[1]); return had[0]; } if (busy.has(n)) { low = Math.min(low, busy.get(n)); return '~' + (busy.size - busy.get(n)); }
    const was = low, at = busy.size; low = Infinity; busy.set(n, at); let [r, l] = noted(() => made1(n, unit)); busy.delete(n); if (r.length > 400) r = '#' + hash(r); also(l); if (low >= at) { memo.set(n, [r, l]); low = was; } else low = Math.min(low, was); return r;
  };
  const different = (v) => [...new Map((stores.get(v) ?? []).map((s) => [s.expr.type === 'Given' ? s.expr.i : s.expr, s])).values()];
  const plainParam = (v) => v.unit.node.params?.findIndex((p) => p.type === 'Identifier' && p.ref === v) ?? -1;
  /** Is this a variable whose value depends on when it was filled? Then that is a step of its own. Otherwise it stands for what it was filled with. */
  const toldMemo = new Map(), told = (v) => {
    if (isCell(v) || inline.has(v) || ['function', 'class', 'self', 'import'].includes(v.kind)) return false; let t = toldMemo.get(v); if (t !== undefined) return t; toldMemo.set(v, true); const l = different(v);
    if (v.kind === 'param' && v.unit.node.params?.some((p) => [...names(p)].some((x) => x.ref === v))) t = plainParam(v) < 0 || l.some((s) => s.expr.type !== 'Given');
    else t = v.kind === 'var' || l.length !== 1 || l[0].how !== '=' || /^For(In|Of)/.test(l[0].at?.type ?? '') || l[0].expr.type === 'Caught' || noted(() => made(l[0].expr, l[0].unit ?? v.unit))[1].size > 0;
    toldMemo.set(v, t); return t;
  };
  const tellName = (v) => `‹${varName.get(v) ?? nameOf.get(v.unit) + '.' + v.name}›`;
  const local = (v, unit) => { // a variable that is gone when the work is done
    if (inline.has(v)) return made(inline.get(v), v.unit); if (v.kind === 'function' || v.kind === 'class' || v.kind === 'self') return `{${varName.get(v)}}`; if (isCell(v)) { sink.add(varName.get(v)); return '$' + varName.get(v); }
    if (v.kind === 'import') return `import ${varName.get(v)}`; if (told(v)) { sink.add(tellName(v)); return tellName(v); } if (v.kind === 'param') return `${nameOf.get(v.unit)}(${plainParam(v)})`; const [s] = different(v); return made(s.expr, s.unit ?? v.unit);
  };
  const content = (o, f, seen = new Set()) => { // what is in an object, or in one of its fields
    if (o === W) return 'outside'; if (o.kind === 'fn') return f !== null && o.fields.has(f) && hasCells(o) ? (sink.add(fieldRef(o, f)), `$${fieldCell(o, f)}`) : `{${nameOf.get(o.unit)}}`; if (o.kind === 'port' || o.kind === 'resolver' || o.kind === 'class') return o.kind;
    const l = []; for (const [k, s] of gets(o)) if (f === null ? k.startsWith('get ') : k === 'get ' + f || k === 'get *') for (const g of s) { sink.add('%'); l.push(deep(g.unit)); } const got = l.length ? `get:${l.sort().join()}` : '';
    if (o.event) { const l = F.sends.filter((s) => s.to === o.role); return l.map((s) => made(s.expr, s.unit)).sort().join('|'); } if (o.kind === 'promise') { sink.add('!'); return settledAs(o) + got; }
    sink.add(fieldRef(o, f)); return `$${fieldRef(o, f)}${got}`;
  };
  /** What is called when a field of this is read or filled. */
  const gets = (o, been = new Set()) => { if (o === W || been.has(o)) return []; been.add(o); const l = [...o.access ?? []]; for (let c = o.cls; c; c = c.up) l.push(...c.methods); for (const x of o.protos ?? []) l.push(...gets(x, been)); if (o.kind === 'class' && o.up) l.push(...gets(o.up, been)); return l; };
  const settledAs = (o) => { sink.add('!'); return settledAs1(o); }, settledAs1 = (o) => (F.settled.get(o) ?? []).map((s) => made(s.expr, s.unit)).concat(o.unit && o.node === o.unit.node ? (sink.add('~ret:' + nameOf.get(o.unit)), ['>' + nameOf.get(o.unit)]) : []).sort().join('|') || siteName.get(o);
  const byObj = new Map(); for (const s of F.stores) if (!s.v) for (const o of s.objs) if (o !== W) count(byObj, o, s);
  const whole = (n, unit) => { const l = [...F.pts.get(n) ?? []].filter((o) => o !== W); return l.length ? `${made(n, unit)}<${l.map((o) => content(o, null)).sort().join(';')}>` : made(n, unit); };
  /** What a function is called with, or what is put somewhere: which object it is. What is in an object is looked at where it is used. */
  const given = (n, unit) => n.type === 'SpreadElement' ? '...' + whole(n.argument, unit) : [...F.pts.get(n) ?? []].some((o) => o.kind === 'promise') ? whole(n, unit) : path(n, unit);
  /** What somebody else is given, who may look into it. */
  const handed = (n, unit) => [...F.pts.get(n) ?? []].some((o) => o !== W && o.kind !== 'fn') && n.type !== 'SpreadElement' ? `${given(n, unit)}=${whole(n, unit)}` : given(n, unit);
  const fnsIn = (n) => [...F.pts.get(n.callee) ?? []].every((o) => o === W) ? n.arguments.slice(V.kind(n) === 'part' ? 1 : 0).flatMap((a) => [...F.pts.get(a) ?? []]).filter((o) => o.kind === 'fn').map((o) => o.unit) : [];
  /** What the functions among these give back. Whoever gets such a function may keep that. */
  const back = (n) => [...F.pts.get(n) ?? []].filter((o) => o.kind === 'fn' && F.rets.get(o.unit)?.size).map((o) => '#' + deep(o.unit)).sort().join('');
  /** What does a call depend on, apart from what it is given? */
  const asks = (n, unit) => { sink.add('!'); let c = n.callee; while (c.type === 'ChainExpression' || c.type === 'ParenthesizedExpression') c = c.expression; const p = F.pts.get(c), own = (entries.get(n) ?? []).length; let root = c; while (root.type === 'MemberExpression') root = root.object; if (c.type === 'MemberExpression' ? !F.pts.get(c.object)?.has(W) : own && !p?.has(W)) return; if (root.type === 'Identifier' && !root.ref && ALONE.test(root.name) || c.type === 'MemberExpression' && CALM.test(key(c) ?? '')) return; outsideRef(unit.role, null); };
  /** What a call gives back: what the function of the program has put there last. */
  const quick = (u) => !u.generator && !V.drawn?.has(u), gives = (n) => [...new Set(entries.get(n) ?? [])].map((u) => { if (!quick(u)) return '#' + deep(u); if (F.rets.get(u)?.size) sink.add('~ret:' + nameOf.get(u)); return n.type === 'NewExpression' && !F.rets.get(u)?.size ? '' : '>' + nameOf.get(u); }).sort().join('');
  const objAt = new Map(); for (const o of F.objs) if (o.node && o.kind !== 'fn' && !objAt.has(o.node)) objAt.set(o.node, o);
  /** Which object it is, and not what is in it. */
  const pathBusy = new Set(), known = (n) => { const s = F.pts.get(n); return s?.size && !s.has(W); };
  const path = (n, unit) => {
    if (!known(n)) return made(n, unit); if (pathBusy.has(n)) return '~'; pathBusy.add(n); let r; const m = (x) => path(x, unit), m1 = (x) => known(x) ? m(x) : made(x, unit);
    switch (n.type) {
      case 'Identifier': { const v = n.ref, l = v && !isCell(v) && !inline.has(v) && !told(v) ? different(v) : []; r = l.length === 1 && l[0].how === '=' && l[0].expr.start !== undefined ? path(l[0].expr, l[0].unit ?? v.unit) : made(n, unit); break; }
      case 'ObjectExpression': case 'ArrayExpression': r = `{${siteName.get(objAt.get(n))}}`; break;
      case 'MemberExpression': r = `${m(n.object)}.${key(n) ?? `[${made(n.property, unit)}]`}`; for (const o of F.pts.get(n.object) ?? []) content(o, key(n)); if (F.pts.get(n.object)?.has(W)) outsideRef(unit.role, key(n)); break; case 'AwaitExpression': r = `await ${m(n.argument)}`; break; case 'ChainExpression': case 'ParenthesizedExpression': r = m(n.expression); break;
      case 'CallExpression': case 'NewExpression': { const own = [...F.pts.get(n)].filter((o) => o.node === n && o.kind === 'promise' && F.settled.has(o)); asks(n, unit); r = `${n.type[0]}${known(n.callee) && n.callee.type === 'MemberExpression' ? m1(n.callee.object) + '.' + (key(n.callee) ?? `[${made(n.callee.property, unit)}]`) : m1(n.callee)}(${n.arguments.map((a) => m1(a.type === 'SpreadElement' ? a.argument : a)).join()})${own.length ? own.map((o) => F.settled.get(o).map((s) => path(s.expr, s.unit)).sort().join('|')).join() : gives(n)}`; break; }
      default: r = made(n, unit);
    }
    pathBusy.delete(n); return r.length > 400 ? '#' + hash(r) : r;
  };
  function made1(n, unit) {
    const m = (x) => made(x, unit); if (V.shows(n)) return V.shape(n, unit);
    switch (n.type) {
      case 'Nothing': return 'nothing'; case 'Caught': return 'caught' + caught(); case 'All': return `all(${n.of.map((x) => whole(x, unit)).join()})`; case 'Rest': return `${nameOf.get(n.unit)}(...${n.i})`; case 'YieldExpression': { const o = F.gens.get(unit); return o ? `yield<${content(o, 'sent')}>` : 'yield'; } case 'Given': return `${nameOf.get(n.unit)}(${n.i})`; case 'Part': { if (n.objs.has(W)) outsideRef(unit.role, n.f); const l = [...n.objs].filter((o) => o !== W).map((o) => content(o, n.f)); return `${known(n.of) ? path(n.of, unit) : m(n.of)}.${n.f ?? '*' + (n.i ?? '')}${l.length ? `<${l.sort().join(';')}>` : ''}`; }
      case 'Each': sink.add('!'); return `each${n.i} of ${whole(n.of, n.unit)}`; case 'Op': return `(${m(n.a)}${n.op}${n.b ? m(n.b) : ''})`; case 'Either': return `(${m(n.a)}??=${m(n.b)})`; case 'Spread': return `...${whole(n.of, unit)}`; case 'Resolver': return 'resolver'; case 'Message': return 'message';
      case 'Literal': return n.raw; case 'Identifier': { if (n.ref) return local(n.ref, unit); if (F.outside.has(n.name) || FIELDS.has(n.name) || !PLATFORM.has(n.name) && !/^(undefined|NaN|Infinity)$/.test(n.name)) outsideRef(unit.role, n.name); return n.name; } case 'ThisExpression': { const u = outerThis(unit); return u.top ? 'this' : `this(${nameOf.get(u)})`; }
      case 'FunctionExpression': case 'ArrowFunctionExpression': case 'FunctionDeclaration': return `{${nameOf.get(n.unit)}}`; case 'ClassExpression': return `{class ${hash(text(n, unit, true))}}`;
      case 'ObjectExpression': case 'ArrayExpression': { const o = objAt.get(n); return o && hasCells(o) ? `{${siteName.get(o)}}` : `[${(n.properties ?? n.elements).map((p) => !p ? '' : p.type === 'SpreadElement' ? '...' + whole(p.argument, unit) : p.type === 'Property' ? `${p.computed ? m(p.key) : p.key.name ?? p.key.value}:${m(p.value)}` : m(p)).join()}]`; }
      case 'MemberExpression': { const l = [...F.pts.get(n.object) ?? []].filter((o) => o !== W), f = key(n); if (F.pts.get(n.object)?.has(W)) outsideRef(unit.role, f); return `${known(n.object) ? path(n.object, unit) : m(n.object)}.${f ?? `[${m(n.property)}]`}${l.length ? `<${l.map((o) => content(o, f)).sort().join(';')}>` : ''}`; }
      case 'AwaitExpression': { sink.add('!'); const l = [...F.pts.get(n.argument) ?? []].filter((o) => o.kind === 'promise'); return `await ${l.length ? l.map(settledAs).sort().join('|') : m(n.argument)}`; }
      case 'CallExpression': case 'NewExpression': { asks(n, unit); const sure = new Set(entries.get(n) ?? []), to = V.kind(n) === 'holds' ? [] : fnsIn(n).filter((u) => !sure.has(u) || !quick(u)); if (to.length) sink.add('%'); return `${n.type[0]}${m(n.callee)}${gives(n)}${to.length ? '#' + hash(to.map(deep).sort().join()) : ''}(${n.arguments.map((a) => whole(a.type === 'SpreadElement' ? a.argument : a, unit)).join()})${n.callee.type === 'MemberExpression' && [...F.pts.get(n.callee.object) ?? []].some((o) => o !== W) ? `<${[...F.pts.get(n.callee.object)].filter((o) => o !== W).map((o) => content(o, null)).sort().join(';')}>` : ''}`; }
      case 'AssignmentExpression': return n.operator === '=' ? m(n.right) : `(${m(n.left)}${n.operator}${m(n.right)})`;
      case 'ChainExpression': case 'ParenthesizedExpression': return m(n.expression); case 'ConditionalExpression': return `(${m(n.test)}?${m(n.consequent)}:${m(n.alternate)})`;
      case 'BinaryExpression': case 'LogicalExpression': return `(${n.left.type === 'PrivateIdentifier' ? n.left.name : m(n.left)} ${n.operator} ${m(n.right)})`; case 'UnaryExpression': case 'UpdateExpression': return `(${n.operator}${m(n.argument)})`;
      case 'TemplateLiteral': return '`' + n.quasis.map((q, i) => q.value.raw + (n.expressions[i] ? '${' + m(n.expressions[i]) + '}' : '')).join('') + '`';
      case 'SequenceExpression': return m(n.expressions.at(-1)); case 'TaggedTemplateExpression': asks({ ...n, callee: n.tag }, unit); return `T${m(n.tag)}${gives(n)}\`${n.quasi.quasis.map((q) => q.value.raw).join('$')}\`(${n.quasi.expressions.map((a) => whole(a, unit)).join()})`;
      default: for (const o of inside(n)) m(o); sink.add('!'); return text(n, unit, true);
    }
  }

  // ---- What a piece of code does to what is kept, step by step, and nothing else about it ------------------------------------------------
  const sets = (how) => /=$|^(\+\+|--|init|next)$/.test(how), cells = new Map(), cellsOf = (s) => { const out = []; if (s.v) { if (isCell(s.v)) out.push(varName.get(s.v)); } else for (const o of s.objs) { if (o === W) { const r = s.unit.role, doc = isDoc(s.on); for (const k of [s.f === null && sets(s.how) ? r + ':[]' : null, s.f !== null && !doc && reached(r, s.f, '') ? r + ':any' : null, s.f !== null && (doc || alias.get(r)) && reached(r, s.f, 'document.') ? r + ':document.any' : null, s.f === null || doc ? null : `${r}:.${s.f}`, s.f !== null && (doc || alias.get(r)) ? `${r}:document.${s.f}` : null, s.f === 'title' ? r + ':tree' : null, s.f === 'className' ? r + ':class' : null, TREE_SET.test(s.f) ? r + ':tree' : null]) if (k && (asked.has(k) || k === r + ':[]')) out.push(k); if (numeric(s.f) && !/^(add|delete|clear|pop|shift)$/.test(s.how) && asked.has(`${r}:.*`)) out.push(`${r}:.*`); if (!doc) for (const x of ours) if (s.f === null ? sets(s.how) || x.list : x.fields.has(s.f)) out.push(fieldCell(x, s.f)); } else if (hasCells(o)) { out.push(fieldCell(o, s.f)); fieldRef(o, s.f); } } return [...new Set(out)]; };
  for (const s of F.stores) { const c = s.how === 'init' && !s.v && [...s.objs].every((o) => !hasCells(o)) ? [] : cellsOf(s); if (c.length) s.cells = c; }
  const handAt = new Map(); for (const h of F.hands) { const c = h.call.callee, f = c.type === 'MemberExpression' ? key(c) : c.name; if (V.shows(h.call) || V.kind(h.call) === 'part' || h.at || ONCE.has(f) && F.pts.get(c)?.has(W) && h.call.arguments.length <= (/^set/.test(f) ? 2 : 1)) continue; for (const o of F.pts.get(h.expr) ?? []) if (o.kind === 'fn') count(handAt, h.call, o.unit); }
  /** What a method of the system changes that the program looks at later. */
  const puts = (role, m) => m === null ? [] : [...Object.keys(KEPT).filter((k) => KEPT[k][0].test(m) && asked.has(`${role}:${k}`)), ...TELLS.test(m) ? ['message'] : [], ...BYTES.test(m) && m[0] === 's' && asked.has(`${role}:.*`) ? ['.*'] : []].map((k) => `${role}:${k}`);
  /** Has the program given away a function, or something that may be one, under this name? */
  const anyName = [...F.outside.get(null) ?? []].some((o) => o === W || o.kind === 'fn'), isNamed = (f) => !METHODS.has(f) && !FIELDS.has(f) && !PLATFORM.has(f) || put.has(f) || [...named.values()].some((s) => s.has(f)); // under a name that is worked out, it may be any, but one that the page has from the beginning only if the program writes it somewhere
  const givenAway = (f) => [...F.outside.get(f) ?? []].some((o) => o === W || o.kind === 'fn') || anyName && isNamed(f);
  /** Under which names may a function of the program be found outside? Somebody may also have taken it from one name to another. */
  const given1 = new Set([...F.outside].filter(([, l]) => [...l].some((o) => o.kind === 'fn')).map(([f]) => f));
  const oursBy = (e, been = new Set()) => { // may this be a function of the program that was given away before?
    if (!e || been.has(e) || !F.pts.get(e)?.has(W)) return false; been.add(e); switch (e.type) {
      case 'MemberExpression': return key(e) === null ? given1.size > 0 : given1.has(key(e)) || given1.has(null) && isNamed(key(e)); case 'Identifier': return e.ref ? (stores.get(e.ref) ?? []).some((s) => s.expr.start !== undefined && oursBy(s.expr, been)) : given1.has(e.name) || given1.has(null) && isNamed(e.name);
      case 'ConditionalExpression': return oursBy(e.consequent, been) || oursBy(e.alternate, been); case 'LogicalExpression': return oursBy(e.left, been) || oursBy(e.right, been); case 'AssignmentExpression': return oursBy(e.right, been); case 'SequenceExpression': return oursBy(e.expressions.at(-1), been); case 'ParenthesizedExpression': case 'ChainExpression': return oursBy(e.expression, been); case 'CallExpression': return e.callee.type === 'MemberExpression' && oursBy(e.callee.object, been); default: return false; } };
  for (let n = -1; n !== given1.size;) { n = given1.size; for (const s of F.stores) if (!s.v && s.objs.has(W) && s.expr.start !== undefined && oursBy(s.expr)) given1.add(s.f); }
  /** Is something called here that came from outside? It may lead to any function of the program that was ever given away. */
  const fromOutside = (c) => { if (!F.pts.get(c)?.has(W)) return false; return c.type === 'Identifier' ? !!c.ref && c.ref.kind !== 'import' : c.type === 'MemberExpression' ? key(c) === null || givenAway(key(c)) : !['ImportExpression', 'Super', 'ThisExpression'].includes(c.type); };
  const unknown = (n) => {
    if (n.type === 'TaggedTemplateExpression') return fromOutside(n.tag); if (V.kind(n) || n.type !== 'CallExpression' && n.type !== 'NewExpression') return false; const c = n.callee, m = c.type === 'MemberExpression' ? key(c) : c.name; if (fromOutside(c)) return true;
    const l = n.arguments.map((a) => a.type === 'SpreadElement' ? a.argument : a); if (/^(call|apply|bind)$/.test(m) && c.type === 'MemberExpression') l.push(c.object);
    return l.some((a) => oursBy(a) || TAKES.has(m) && a.type === 'Identifier' && fromOutside(a)); };
  const own = new Map(); // owner -> cells it fills
  const fill = (owner, c) => { let s = own.get(owner); if (!s) own.set(owner, s = new Set()); s.add(c); };
  const findOwner = (s) => { if (!s.unit.top) return s.unit; if (s.at && progOf.has(s.at)) return statement(s.at); const e = s.expr.start !== undefined ? s.expr : s.expr.of ?? s.expr.a; return statement(e); };
  for (const s of F.stores) if (s.cells) { const o = findOwner(s); if (o) for (const c of s.cells) fill(o, c); }
  for (const u of units) methods(u, (m) => { for (const k of puts(u.role, m)) fill(u, k); });
  for (const u of units) { const l = [u.node.body]; for (let n; (n = l.pop());) { if (unknown(n)) fill(u, `${u.role}:called`); if (/^(keeps|holds)$/.test(V.kind(n) ?? '')) fill(u, `${u.role}:kept`); for (const x of inside(n)) if (!x.unit) l.push(x); } }
  for (const [call, l] of handAt) { let u = call; while (u && !u.unit && u.type !== 'Program') u = u.parent; const o = u.unit ?? statement(call); for (const t of l) fill(o, nameOf.get(t) + '@outside'); }
  V.shapes({ made, asked, stores, isCell, inline, entries, nameOf, hash }); for (const u of V.drawn) fill(u, `${u.role}:shape`);
  // The variables and the objects that are gone when the work is done. They are no cells, but what is in them decides what comes into a cell.
  for (const s of F.stores) { s.puts = [...s.cells ?? []]; if (s.v) { if (told(s.v)) s.puts.push(tellName(s.v)); } else for (const o of s.objs) if (o !== W && !hasCells(o) && !['fn', 'port', 'resolver', 'class', 'promise'].includes(o.kind) && !o.event) s.puts.push(fieldRef(o, s.f)); }
  const at = new Map(); for (const s of F.stores) if (s.puts.length) count(at, s.unit, s);
  /** The steps of one function, in order. Everything that decides whether a step is taken is part of it. */
  const steps = (owner) => {
    const unit = owner.type ? roles.find((r) => r.prog === progOf.get(owner)).prog.top : owner, root = owner.type ? owner : owner.node, mine = new Map(), role = unit.role; let out = []; const params = new Set(root.params ?? []);
    for (const s of at.get(unit) ?? []) if (!unit.top || findOwner(s) === owner) count(mine, s.at, s);
    const say = (f, o = {}) => { const [t, r] = noted(f), s = { t, w: [], r, ...o }; if (r.has('%')) s.all ??= 'others'; out.push(s); return s; }, list = (f) => { const was = out; out = []; f(); const l = out; out = was; return l; };
    const box = (f, of, o = {}) => { if (!of.some(([, l]) => l.length)) return; const [t, r] = noted(f); out.push({ t, r, of, ...o }); };
    /** Where something is put: which object, and which place in it. */
    const where = (n) => { if (!n) return ''; switch (n.type) {
      case 'AssignmentExpression': case 'UpdateExpression': case 'UnaryExpression': { const l = n.left ?? n.argument; return l.type === 'MemberExpression' ? `${path(l.object, unit)}.${key(l) ?? `[${made(l.property, unit)}]`}` : l.type === 'Identifier' ? '' : text(l, unit); }
      case 'CallExpression': case 'NewExpression': if (V.kind(n)) return ''; return `${n.callee.type === 'MemberExpression' ? `${path(n.callee.object, unit)}.${key(n.callee) ?? `[${made(n.callee.property, unit)}]`}` : made(n.callee, unit)}(${n.arguments.map((a) => handed(a, unit)).join()})`;
      case 'ForInStatement': case 'ForOfStatement': return n.type; default: return ''; } };
    const put = (n) => { const l = mine.get(n); if (!l) return; mine.delete(n); const seen = new Set(); for (const s of l) for (const c of s.puts) { const o = say(() => `${c} ${s.how} ${where(n)} ${s.expr.type === 'Given' ? `given ${s.expr.i}` : s.expr.start !== undefined && known(s.expr) && !s.copy ? given(s.expr, unit) : made(s.expr, unit)}`, { w: [c] }); if (seen.has(o.t)) out.pop(); seen.add(o.t); } };
    const goes = (n) => {
      const by = new Map(); for (const c of lists.get(n) ?? []) count(by, c.to, c); const c = n.callee ?? n.tag, sure = by.size === 1 && c?.type === 'Identifier';
      for (const [t, l] of by) say(() => `go ${nameOf.get(t)}(${[...new Set(l.map((c) => c.list.map((a) => a.spread ? '...' + made(a.expr, unit) : !a.expr ? '' : a.expr.start === undefined ? made(a.expr, unit) : given(a.expr, unit)).join()))].join('|')})${sure || !c ? '' : ' by ' + (c.type === 'MemberExpression' ? `${path(c.object, unit)}.${key(c) ?? `[${made(c.property, unit)}]`}` : made(c, unit))}`, { go: t, ...t.async || t.generator || n.later ? { all: 'others', later: true } : {} });
    };
    const sent = (n) => { const l = new Set(); for (const s of sendsAt.get(n) ?? []) for (const h of handlers.get(`${s.from}>${s.to}`) ?? []) if (!l.has(h)) { l.add(h); say(() => `go ${nameOf.get(h)} with ${given(s.expr, unit)}`, { go: h, later: true }); } };
    const walk = (n) => {
      if (!n) return; if (n !== root && n.unit) { put(n); return; } const all = (l) => { for (const x of l) walk(x); }, sub = (...l) => list(() => all(l));
      switch (n.type) {
        case 'IfStatement': case 'ConditionalExpression': walk(n.test); box(() => `if ${made(n.test, unit)}`, [['', sub(n.consequent)], ['else', sub(n.alternate)]]); break;
        case 'LogicalExpression': walk(n.left); box(() => `if ${n.operator} ${made(n.left, unit)}`, [['', sub(n.right)]]); break;
        case 'AssignmentExpression': if (/^(&&|\|\||\?\?)=$/.test(n.operator)) { walk(n.left); box(() => `if ${n.operator} ${made(n.left, unit)}`, [['', list(() => { walk(n.right); goes(n); put(n); })]]); return; } all(inside(n)); break;
        case 'WhileStatement': case 'DoWhileStatement': case 'ForStatement': walk(n.init); box(() => `${n.type} ${n.test ? made(n.test, unit) : ''}`, [['test', sub(n.test)], ['do', sub(n.body)], ['then', sub(n.update)]], { loop: true }); break;
        case 'ForInStatement': case 'ForOfStatement': walk(n.right); goes(n); box(() => `${n.type}${n.await ? ' await' : ''} ${whole(n.right, unit)}`, [['', list(() => { if (n.await) out.push({ t: 'await', w: [], r: new Set(), all: 'await' }); put(n); walk(n.body); })]], { loop: true }); return;
        case 'SwitchStatement': walk(n.discriminant); box(() => `switch ${made(n.discriminant, unit)} ${n.cases.map((c) => c.test ? made(c.test, unit) : 'default').join()}`, n.cases.map((c, i) => [`case ${i}`, sub(c.test, ...c.consequent)]), { loop: true }); break;
        case 'TryStatement': box(() => `try ${n.handler ? hash(tries(n.block, unit).join()) : ''}`, [['', sub(n.block)], ['catch', n.handler ? list(() => { put(n.handler); walk(n.handler.body); }) : []], ['finally', sub(n.finalizer)]], { loop: true }); break;
        case 'LabeledStatement': box(() => `${n.label.name}:`, [['', sub(n.body)]], { loop: true }); break;
        case 'ReturnStatement': walk(n.argument); if (n.argument) gave(n.argument); out.push({ t: 'return', w: [], r: new Set(), exit: true }); break;
        case 'ThrowStatement': walk(n.argument); say(() => `throw ${made(n.argument, unit)}`, { all: 'throw', exit: true }); break;
        case 'BreakStatement': case 'ContinueStatement': out.push({ t: n.type + (n.label?.name ?? ''), w: [], r: new Set(), exit: true }); break;
        case 'AwaitExpression': walk(n.argument); say(() => `await ${n.argument.type === 'CallExpression' ? made(n.argument.callee, unit) : made(n.argument, unit)}`, { all: 'await' }); break; case 'YieldExpression': all(inside(n)); put(n); say(() => `yield ${n.argument ? made(n.argument, unit) : ''}`, { all: 'yield' }); break;
        case 'CallExpression': case 'NewExpression': { all(inside(n)); const k = V.kind(n), of = () => n.arguments.map((a) => whole(a.type === 'SpreadElement' ? a.argument : a, unit) + back(a)).join(); if (k === 'keeps') say(() => `${role}:kept ${made(n, unit)}`, { w: [role + ':kept'] }); else if (k === 'holds') say(() => `${role}:kept ${made(n.callee, unit)}(${n.arguments.map((a) => handed(a, unit)).join()})`, { w: [role + ':kept'] }); if (unknown(n)) say(() => `${role}:called ${made(n.callee, unit)}(${of()})`, { w: [role + ':called'], all: 'others' });
          for (const t of handAt.get(n) ?? []) say(() => `hand ${nameOf.get(t)} ${made(n.callee, unit)}(${n.arguments.map((a) => made(a, unit)).join()})`, { w: [nameOf.get(t) + '@outside'], all: 'others' });
          if (n.callee.type === 'MemberExpression' && F.pts.get(n.callee.object)?.has(W)) for (const k of puts(role, key(n.callee))) say(() => `${k} ${made(n.callee, unit)}(${n.arguments.map((a) => whole(a.type === 'SpreadElement' ? a.argument : a, unit)).join()})`, { w: [k], ...k.endsWith(':message') ? { all: 'others' } : {} }); break; }
        case 'TaggedTemplateExpression': all(inside(n)); if (unknown(n)) say(() => `${role}:called ${made(n.tag, unit)}\`${n.quasi.expressions.map((a) => whole(a, unit) + back(a)).join()}`, { w: [role + ':called'], all: 'others' }); break;
        default: all(inside(n));
      }
      if (n.type === 'NewExpression') { put(n); goes(n); } else { goes(n); put(n); } sent(n);
    };
    const shape = `${role}:shape`, gave = (e) => { if (V.drawn.has(unit)) say(() => `return ${V.shape(e, unit)}`, { w: [shape] }); else say(() => `gives ${known(e) ? whole(e, unit) + path(e, unit) : made(e, unit)}`, { w: ['~ret:' + nameOf.get(unit)] }); };
    for (const p of params) { walk(p); put(p); for (const x of names(p)) if (x.ref && told(x.ref)) say(() => { const i = root.params.indexOf(p); outsideRef(role, null); return `${tellName(x.ref)} is ${text(p, unit)} of ${nameOf.get(unit)}(${i})`; }, { w: [tellName(x.ref)] }); }
    if (!owner.type) { if (root.body.type === 'BlockStatement') walk(root.body); else { walk(root.body); gave(root.body); } } else walk(root);
    for (const l of mine.values()) for (const s of l) for (const c of s.puts) say(() => `${c} ${s.how} ${made(s.expr, unit)} in ${hash(text(root, unit))}`, { w: [c] }); return out;
  };
  const safe = (c) => { const m = c.type === 'MemberExpression' ? key(c) : c.name; let o = c; while (o.type === 'MemberExpression') o = o.object; return c.type === 'MemberExpression' && (CALM.test(m ?? '') || PLAIN.has(m)) || o.type === 'Identifier' && !o.ref && ALONE.test(o.name) && !/^(JSON|URL|decodeURI|decodeURIComponent|BigInt|RegExp|structuredClone)$/.test(o.name); };
  /** What may go wrong in what is tried: whatever it asks of somebody else, and deeper inside, whom it asks. */
  const calls1 = (n, unit, f) => { const l = [n]; for (let x; (x = l.pop());) { if (x.type === 'CallExpression' || x.type === 'NewExpression' || x.type === 'AwaitExpression') f(x, unit); for (const y of inside(x)) if (!y.unit) l.push(y); } };
  const deepTries = (u, seen) => { if (seen.has(u)) return []; seen.add(u); const out = []; calls1(u.node.body, u, (x) => { if (x.type === 'AwaitExpression') return; const to = entries.get(x); if (to) { for (const t of new Set(to)) out.push(...deepTries(t, seen)); } else if (!V.kind(x) && !safe(x.callee)) out.push(noted(() => made(x.callee, u))[0]); }); return out; };
  const tries = (n, unit) => { const out = []; calls1(n, unit, (x) => { if (x.type === 'AwaitExpression') { out.push('await'); return; } if (V.kind(x) || safe(x.callee)) return; const to = entries.get(x); if (to) { for (const t of new Set(to)) out.push(...deepTries(t, new Set())); return; } out.push(`${made(x.callee, unit)}(${x.arguments.map((a) => handed(a, unit)).join()})`); }); return out; };
  const sendsAt = new Map(); for (const s of F.sends) count(sendsAt, s.expr.parent, s);
  const stepsMemo = new Map(), stepsOf = (x) => { let s = stepsMemo.get(x); if (s === undefined) stepsMemo.set(x, s = steps(x)); return s; };
  const stepsHash = new Map(), stepsAs = (y) => { let h = stepsHash.get(y); if (!h) stepsHash.set(y, h = hash(`${y.type ? 'start' : nameOf.get(y)}:\n${flat(stepsOf(y))}`)); return h; };
  const effect = (x) => hash([...reach(x)].map(stepsAs).sort().join());
  const SYSTEM = new RegExp(`^([^:]+):(?:(?:document)?\\.([^.]*)|(?:document\\.)?any|\\[\\]|${[...Object.keys(KEPT), 'called', 'message', 'kept', 'shape'].join('|')})$`);
  const slice = slicer({ stepsOf, reach, nameOf, fieldOf, hash, system: (n) => { const m = SYSTEM.exec(n); return m ? [m[1], m[2] ?? null] : null; }, apart: (f, g) => f !== g && g !== '*' && !(FIELDS.has(f) && FIELDS.has(g)) });

  // ---- The parts ------------------------------------------------------------------------------------------------------------------------
  const parts = new Map(), index = Object.fromEntries(roles.map((r, i) => [r.role, i])); const info = { stepsOf: (x) => flat(stepsOf(x)), effectOf: effect, sliceOf: slice, units: [], vars: varName, inline, nameOf, isCell, lasting, late: [], roles, flow: F, siteName, libraries, strange, shows: V.parts };
  const part = (name, role, kind, o) => { const p = { name, role: index[role], kind, digest: '', marks: 0, uses: new Set(), first: null, writes: [], holds: [], ...o }; parts.set(name, p); return p; };
  const cell = (name, role, firstValue = null) => parts.get(name) ?? part(name, role, 1, { digest: 'value', first: firstValue });
  const owners = [...units], starts = [];
  for (const { role, prog } of roles) {
    const order = [], seen = new Map();
    for (const n of prog.ast.body) {
      if (n.type === 'ImportDeclaration' && role === 'window' && libraries.has(n.source.value)) continue; // all of them are always there
      if (n.type === 'ClassDeclaration') part(`${role}:${n.id.name}@class`, role, 2, { digest: hash(text(n, prog.top)), marks: HIDDEN });
      if (n.type === 'FunctionDeclaration' || n.type === 'ClassDeclaration' && pure({ ...n, type: 'ClassExpression' }) || n.type === 'EmptyStatement' || /^Export(Named|All)Declaration$/.test(n.type) && !n.declaration) continue;
      if (n.type === 'VariableDeclaration' && n.declarations.every((d) => d.id.type === 'Identifier' && inline.has(d.id.ref))) continue;
      const late = n.type === 'VariableDeclaration' && n.declarations.every((d) => d.id.type === 'Identifier' && pure(d.init)) || n.type === 'ImportDeclaration' && role !== 'window' && n.source.value.startsWith('node:'), h = hash(text(n, prog.top)), k = (seen.get(h) ?? 0) + 1; seen.set(h, k);
      const name = `${role}:start ${h}${k > 1 ? '+' + k : ''}`; nameOf.set(n, name); part(name, role, 3, { digest: h, marks: late ? LATE : 0 }); starts.push(n); owners.push(n); if (late) info.late.push({ name, role, node: n }); else order.push(h);
    }
    part(`${role}:order`, role, 2, { digest: hash(order.join() + (role === 'window' && libraries.size ? '\n' + [...libraries.keys()].sort().join() : '')), marks: HIDDEN });
  }
  for (const u of units) { const o = unitObj.get(u), loose = u.async && starts.some((s) => reach(s).has(u)), p = part(nameOf.get(u), u.role, 0, { digest: hash(text(u.node, u)), marks: (o?.out || loose ? ROOT : 0) | (u.prog.dynamic ? UNKNOWN | HIDDEN : 0) | (u.generator && u.async || u.fixed === 'for await' ? UNCOUNTED : 0) });
    if (u.fixed || o?.blind) { const c = `${p.name}@fixed`; part(c, u.role, 2, { digest: p.digest, marks: HIDDEN }); p.uses.add(c); } info.units.push({ unit: u, name: p.name, root: !!(p.marks & ROOT) }); }
  for (const u of units) if (lasting.has(unitObj.get(u))) for (const v of u.holds) if (!v.outer && isCell(v)) { cell(varName.get(v), v.unit.role); parts.get(nameOf.get(u)).holds.push(varName.get(v)); }
  // What each cell begins with.
  for (const { role, prog } of roles) for (const v of prog.top.vars) if (isCell(v)) { const d = v.decl, f = d?.type === 'VariableDeclarator' && d.id.type === 'Identifier' ? d.init ? pure(d.init) ? text(d.init, prog.top) : null : 'undefined' : v.kind === 'import' ? `import ${d.type} ${d.imported?.name ?? ''} ${d.parent.source.value}` : v.kind === 'function' ? `{${varName.get(v)}}` : null; cell(varName.get(v), role, f); }
  for (const o of F.objs) if (hasCells(o) && o.node) for (const s of byObj.get(o) ?? []) if (s.cells) for (const c of s.cells) if (c.startsWith(siteName.get(o) + '.')) { const only = s.how === 'init' && literal(s.expr) ? s.expr.raw ?? text(s.expr, s.unit) : null; if (!parts.has(c)) cell(c, o.role, only); else if (s.how === 'init' && only !== null && parts.get(c).first === null) parts.get(c).first = only; }
  // Who fills it, from which beginning.
  for (const x of owners) { const begins = x.type ? true : parts.get(nameOf.get(x)).marks & ROOT; if (!begins) continue; const fills = new Set(); for (const y of reach(x)) for (const c of own.get(y) ?? []) fills.add(c); if (!fills.size) continue; let e = null; for (const c of fills) { const late = x.type && parts.get(nameOf.get(x)).marks & LATE; if (late && parts.get(c)?.first) continue; const role = c.slice(0, c.indexOf(':')); cell(c, role).writes.push([nameOf.get(x), slice(x, c)?.digest ?? (e ??= effect(x))]); } }
  // What each piece of code can reach.
  for (const x of owners) { const p = parts.get(nameOf.get(x)); for (const y of next.get(x) ?? []) p.uses.add(nameOf.get(y)); for (const c of own.get(x) ?? []) if (parts.has(c)) p.uses.add(c);
    const look = (n) => { if (n.type === 'Identifier' && n.ref && isCell(n.ref) && parts.has(varName.get(n.ref))) p.uses.add(varName.get(n.ref)); if (n.type === 'MemberExpression') for (const o of F.pts.get(n.object) ?? []) { if (o === W) { const k = `${p.name.slice(0, p.name.indexOf(':'))}:.${key(n)}`; if (parts.has(k)) p.uses.add(k); } else if (hasCells(o)) for (const f of [key(n), null]) if (parts.has(fieldCell(o, f))) p.uses.add(fieldCell(o, f)); } for (const y of inside(n)) if (!y.unit) look(y); }; look(x.type ? x : x.node.body); for (const q of x.type ? [] : x.node.params) look(q); }
  for (const f of files) for (const [name, digest] of Object.entries(f.assets ?? {})) part(`${f.role}:file ${name}`, f.role, 2, { digest, marks: HIDDEN });
  const place = new Map([...parts.keys()].map((n, i) => [n, i])), placeOf = (n) => { const i = place.get(n); if (i === undefined) throw new Error('midair: there is no part ' + n); return i; }, texts = new Map(), textAt = (t) => { let i = texts.get(t); if (i === undefined) texts.set(t, i = texts.size); return i; };
  const list = [...parts.values()].map((p) => [p.name, p.role, p.kind, p.digest, p.marks, [...p.uses].map(placeOf), p.first === null ? [] : [p.first], p.writes.flatMap(([who, what]) => [placeOf(who), textAt(what)]), [...new Set(p.holds)].map(placeOf)]), raw = [2, app, build, roles.map((r) => r.role), [...texts.keys()], list];
  return { raw, parts, info };
}
