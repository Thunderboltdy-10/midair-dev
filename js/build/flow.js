// Finds out, for a whole application at once, which functions can be called from where, which objects can be where, and what is handed to
// the world outside. It only ever errs by finding too much: an object can be everywhere it might be. Nothing is run.
import { inside, names } from './scope.js';

/** A set that is kept from one round to the next. When one grows, another round is needed. */
const lasting = () => Object.assign(new Set(), { lasting: true });
/** Something that exists while the program runs: a function, an object made at one place in the code, or the far end of a connection. */
export class Obj {
  constructor(kind, role, o = {}) { Object.assign(this, { kind, role, fields: new Map(), all: lasting(), out: false, live: false, node: null, unit: null, cls: null, blind: false }, o); }
  field(f) { let s = this.fields.get(f); if (!s) this.fields.set(f, s = lasting()); return s; }
}
/** Functions of the language and the system that look at what they get and keep none of it. */
const PURE = new Set(['JSON', 'Math', 'Number', 'String', 'Boolean', 'parseInt', 'parseFloat', 'isNaN', 'isFinite', 'BigInt', 'Symbol', 'Date', 'console', 'performance', 'encodeURIComponent', 'decodeURIComponent', 'encodeURI', 'decodeURI', 'Intl', 'structuredClone', 'Error', 'TypeError', 'RangeError', 'RegExp', 'TextEncoder', 'TextDecoder', 'URL', 'crypto', 'btoa', 'atob']);
/** They make something that holds what they are given, or give back a part of it. */
const HOLD = new Set(['Object', 'Array', 'Map', 'Set', 'WeakMap', 'WeakSet', 'Promise', 'Reflect']);
/** Those of a list or a text that call what they are given at once, and not later. */
export const AT_ONCE = new Set(['map', 'filter', 'forEach', 'reduce', 'reduceRight', 'some', 'every', 'find', 'findIndex', 'findLast', 'findLastIndex', 'flatMap', 'sort', 'toSorted', 'replace', 'replaceAll']);
/** What lists, maps, sets, texts and numbers can do, and what comes back: a part of what is in it, the thing itself, a new list, or nothing that refers to anything. */
const BUILT_IN = Object.assign(Object.create(null), ...Object.entries({
  part: 'get pop shift find findLast at reduce reduceRight next', self: 'set add fill reverse sort copyWithin',
  list: 'map filter slice splice concat flat flatMap entries keys values toSorted toReversed toSpliced with split match matchAll',
  plain: 'push unshift includes indexOf lastIndexOf has delete clear join forEach some every findIndex findLastIndex toString toLocaleString valueOf trim trimStart trimEnd toUpperCase toLowerCase padStart padEnd repeat charAt charCodeAt codePointAt startsWith endsWith replace replaceAll substring substr search normalize localeCompare toFixed toPrecision test exec getTime toISOString hasOwnProperty isPrototypeOf propertyIsEnumerable',
}).map(([k, l]) => Object.fromEntries(l.split(' ').map((x) => [x, k]))));
const LATER = new Set(['then', 'catch', 'finally']);
const key = (n) => n.computed ? (n.property.type === 'Literal' ? String(n.property.value) : null) : n.property.name ?? n.property.value;
const propKey = (p) => p.computed ? (p.key.type === 'Literal' ? String(p.key.value) : null) : p.key.type === 'Identifier' ? p.key.name : p.key.type === 'PrivateIdentifier' ? '#' + p.key.name : String(p.key.value);

/** @param {{role: string, prog: ReturnType<import('./scope.js').read>}[]} roles */
export function flow(roles) {
  const world = new Obj('world'), held = new Map(), ret = new Map(), self = new Map(), made = new Map(); let changed = false, last = false;
  const of = (m, k) => { let s = m.get(k); if (!s) m.set(k, s = lasting()); return s; };
  const add = (to, from) => { let more = false; for (const x of from) if (!to.has(x)) { to.add(x); more = true; } if (more && to.lasting) changed = true; return to; };
  const make = (k, f) => { let o = made.get(k); if (!o) { made.set(k, o = f()); changed = true; } return o; };
  // What the last round writes down, when nothing changes any more.
  const calls = [], stores = [], hands = [], sends = [], reads = [], news = [], args = new Map(), settled = new Map(), rets = new Map(), pts = new Map();
  let role;
  /** What is in a field of anything that is outside, whoever put it there. */
  const outside = new Map();
  /** It gets to where nobody can follow it. */
  const fresh = [], escape = (vals) => { for (const o of vals) { if (o === world || o.out) continue; o.out = true; changed = true; fresh.push(o); } };
  const leave = (o) => {
    for (const [f, s] of o.fields) { escape(s); add(of(outside, f), s); } escape(o.all); if (o.kind === 'resolver') add(o.promise.all, [world]);
    if (o.kind === 'fn') { for (const p of o.unit.params ?? []) for (const v of p) add(of(held, v), [world]); if (!o.unit.arrow) add(of(self, o.unit), [world]); escape(of(ret, o.unit)); }
    if (o.cls) for (let c = o.cls; c; c = c.up) for (const m of c.methods.values()) for (const f of m) if (!f.out) { f.out = f.blind = true; changed = true; fresh.push(f); }
  };
  const gone = new Set(), spreadOut = () => { for (const o of fresh.splice(0)) gone.add(o); for (const o of gone) leave(o); for (let o; (o = fresh.pop());) if (!gone.has(o)) { gone.add(o); leave(o); } };
  const everything = () => made.values();
  const load = (o, f) => {
    if (o === world) { const s = new Set([world]); if (f !== null) for (const y of outside.get(f) ?? []) s.add(y); return s; }
    const s = new Set(o.all); if (f === null) { for (const v of o.fields.values()) for (const x of v) s.add(x); } else { for (const x of o.fields.get(f) ?? []) s.add(x); if (o.out) for (const x of outside.get(f) ?? []) s.add(x); }
    for (let c = o.cls; c; c = c.up) { if (f === null) for (const m of c.methods.values()) for (const x of m) s.add(x); else for (const x of c.methods.get(f) ?? []) s.add(x); } return s;
  };
  const save = (objs, f, vals, expr, unit, how = '=') => {
    for (const o of objs) { if (o === world) { escape(vals); if (f !== null) add(of(outside, f), vals); } else { add(f === null ? o.all : o.field(f), vals); if (o.out) escape(vals); } }
    if (last) stores.push({ objs, f, vals, expr, unit, how });
  };
  const bind = (p, vals, unit, expr) => { // what a pattern takes out of a value
    if (!p) return;
    if (p.type === 'Identifier') { if (p.ref) { add(of(held, p.ref), vals); if (last) stores.push({ v: p.ref, vals, expr, unit, how: '=' }); } else escape(vals); }
    else if (p.type === 'AssignmentPattern') bind(p.left, add(new Set(vals), ev(p.right, unit)), unit, expr && { type: 'Either', a: expr, b: p.right });
    else if (p.type === 'ObjectPattern') for (const x of p.properties) { if (x.type === 'RestElement') { const o = make(x, () => new Obj('obj', role, { node: x, unit })); for (const v of vals) { if (v === world) add(o.all, [world]); else { add(o.all, v.all); for (const [f, s] of v.fields) add(o.field(f), s); } } if (vals.has(world)) add(o.all, [world]); bind(x.argument, new Set([o]), unit, expr); continue; } if (x.computed) ev(x.key, unit); const k = propKey(x), got = new Set(); for (const o of vals) for (const y of load(o, k)) got.add(y); if (last) reads.push({ objs: vals, f: k, unit }); bind(x.value, got, unit, expr && { type: 'Part', of: expr, objs: vals, f: k, unit }); }
    else if (p.type === 'ArrayPattern') for (const [i, x] of p.elements.entries()) { const got = new Set(); for (const o of vals) for (const y of load(o, null)) got.add(y); if (last && x) reads.push({ objs: vals, f: null, unit }); bind(x?.type === 'RestElement' ? x.argument : x, x?.type === 'RestElement' ? vals : got, unit, expr && { type: 'Part', of: expr, objs: vals, f: null, i, unit }); }
    else if (p.type === 'MemberExpression') save(ev(p.object, unit), (p.computed && ev(p.property, unit), key(p)), vals, expr, unit);
  };
  const enter = (f, objs, list, unit, n) => { // a function of the program is called
    const u = f.unit; if (!u.arrow) add(of(self, u), objs); const ps = u.node.params;
    for (const [i, p] of ps.entries()) { if (p.type === 'RestElement') { const o = make(p, () => new Obj('obj', f.role, { node: p, unit: u })); for (const a of list.slice(i)) add(o.all, a.vals); bind(p.argument, new Set([o]), u, null); } else { const a = list[i]; bind(p, a?.vals ?? new Set(), u, { type: 'Given', unit: u, i }); } }
    if (last) { for (const [i, a] of list.entries()) for (const v of u.params[i] ?? []) { let l = args.get(v); if (!l) args.set(v, l = []); l.push({ expr: a.expr, unit }); } calls.push({ from: unit, to: u, n, list }); }
    if (u.async) { const o = make('promise' + unitId(u), () => new Obj('promise', f.role, { unit: u, node: u.node })); add(o.all, of(ret, u)); return new Set([o]); } return of(ret, u);
  };
  const ids = new Map(), unitId = (u) => { let i = ids.get(u); if (i === undefined) ids.set(u, i = ids.size); return i; };
  const call = (callee, objs, list, unit, n) => {
    const out = new Set();
    for (const f of callee) {
      if (f === world) { out.add(world); for (const a of list) { escape(a.vals); if (last && [...a.vals].some((x) => x.kind === 'fn')) hands.push({ expr: a.expr, unit, call: n }); } }
      else if (f.kind === 'fn') add(out, enter(f, objs, list, unit, n)); else if (f.kind === 'class') add(out, create(f, list, unit, n)); else if (f.kind === 'resolver') { for (const a of list) if (f.fails) escape(a.vals); else for (const x of a.vals) add(f.promise.all, x.kind === 'promise' ? x.all : [x]); if (last && !f.fails) for (const a of list.slice(0, 1)) { let l = settled.get(f.promise); if (!l) settled.set(f.promise, l = []); l.push({ expr: a.expr, unit, n }); } }
    }
    return out;
  };
  const create = (c, list, unit, n) => { const o = make(n, () => new Obj('obj', role, { node: n, unit, cls: c })); for (let k = c; k; k = k.up) for (const f of k.methods.get('constructor') ?? []) enter(f, new Set([o]), list, unit, n); for (let k = c; k; k = k.up) for (const p of k.props) save(new Set([o]), p.f, p.vals, p.expr, unit); return new Set([o]); };
  const fnOf = (n, unit) => make(n, () => new Obj('fn', role, { node: n, unit: n.unit, up: unit }));
  const classOf = (n, unit) => { const c = make(n, () => new Obj('class', role, { node: n, unit, methods: new Map(), props: [] })); c.up = n.superClass ? [...ev(n.superClass, unit)].find((x) => x.kind === 'class') ?? null : null; if (n.superClass && !c.up && !c.out) { c.out = true; changed = true; }
    c.props = []; for (const m of n.body.body) { if (m.type === 'StaticBlock') { for (const x of m.body) ev(x, unit); continue; } const f = propKey(m); if (m.type === 'MethodDefinition') { const fn = fnOf(m.value, unit); ev(m.value, unit); if (m.static) add(c.field(f), [fn]); else add(m.kind === 'get' || m.kind === 'set' ? of(c.methods, `${m.kind} ${f}`) : of(c.methods, f ?? '*'), [fn]); } else { const v = m.value ? ev(m.value, unit) : new Set(); if (m.static) add(c.field(f), v); else c.props.push({ f, vals: v, expr: m.value ?? { type: 'Nothing' } }); } } return c; };
  const accessor = (objs, f, kind, list, unit, n) => { const out = new Set(); for (const o of objs) for (let c = o.cls; c; c = c.up) for (const [k, s] of c.methods) if (f === null ? k.startsWith(kind + ' ') : k === `${kind} ${f}`) for (const x of s) add(out, enter(x, new Set([o]), list, unit, n)); return out; };
  const globalName = (n) => n.type === 'Identifier' && !n.ref ? n.name : n.type === 'MemberExpression' && globalName(n.object) === 'globalThis' ? key(n) : null;
  const seen = new Set();

  function ev(n, unit) { if (!n) return new Set(); const r = ev1(n, unit) ?? new Set(); if (last) pts.set(n, r); return r; }
  function ev1(n, unit) {
    switch (n.type) {
      case 'Identifier': return n.ref ? of(held, n.ref) : n.name === 'undefined' || n.name === 'NaN' || n.name === 'Infinity' ? new Set() : new Set([world]);
      case 'Literal': return n.regex ? new Set([world]) : new Set();
      case 'ThisExpression': { let u = unit; while (u.arrow && u.up) u = u.up; return of(self, u); }
      case 'FunctionDeclaration': case 'FunctionExpression': case 'ArrowFunctionExpression': { const f = fnOf(n, unit), u = n.unit; if (n.id?.ref) add(of(held, n.id.ref), [f]); if (!seen.has(u)) { seen.add(u); if (n.body.type === 'BlockStatement') for (const x of n.body.body) ev(x, u); else { const v = ev(n.body, u); add(of(ret, u), v); if (last) of(rets, u).add(n.body); } for (const p of n.params) if (p.type === 'AssignmentPattern') bind(p, new Set(), u, { type: 'Nothing' }); } return new Set([f]); }
      case 'ClassDeclaration': case 'ClassExpression': { const c = classOf(n, unit); if (n.id?.ref) add(of(held, n.id.ref), [c]); return new Set([c]); }
      case 'VariableDeclaration': for (const d of n.declarations) { const v = d.init ? ev(d.init, unit) : new Set(); if (d.init) bind(d.id, v, unit, d.init); else if (last && d.id.type === 'Identifier' && !n.each) stores.push({ v: d.id.ref, vals: v, expr: { type: 'Nothing' }, unit, how: '=' }); } return;
      case 'ForInStatement': case 'ForOfStatement': { const v = ev(n.right, unit), got = new Set(); if (n.type === 'ForOfStatement') for (const o of v) for (const x of load(o, null)) got.add(x); if (last) reads.push({ objs: v, f: null, unit, whole: n.type === 'ForInStatement' }); const t = n.left.type === 'VariableDeclaration' ? (n.left.each = true, n.left.declarations[0].id) : n.left; bind(t, got, unit, { type: 'Part', of: n.right, objs: v, f: null, i: n.type, unit }); ev(n.body, unit); return; }
      case 'ReturnStatement': if (n.argument) { add(of(ret, unit), ev(n.argument, unit)); if (last) of(rets, unit).add(n.argument); } return;
      case 'AssignmentExpression': { const v = new Set(ev(n.right, unit)); if (n.operator !== '=') { add(v, ev(n.left, unit)); const how = { type: 'Op', op: n.operator, a: n.left, b: n.right }; if (n.left.type === 'Identifier') bind(n.left, v, unit, how); else save(ev(n.left.object, unit), key(n.left), v, how, unit); } else { bind(n.left, v, unit, n.right); if (n.left.type === 'MemberExpression') accessor(ev(n.left.object, unit), key(n.left), 'set', [{ vals: v, expr: n.right }], unit, n); } return v; }
      case 'UpdateExpression': { const how = { type: 'Op', op: n.operator, a: n.argument, b: null }; if (n.argument.type === 'Identifier') { ev(n.argument, unit); bind(n.argument, new Set(), unit, how); } else { ev(n.argument, unit); save(ev(n.argument.object, unit), key(n.argument), new Set(), how, unit); } return; }
      case 'MemberExpression': { const o = ev(n.object, unit); if (n.computed) ev(n.property, unit); const f = key(n), out = new Set(); for (const x of o) for (const y of load(x, f)) out.add(y); add(out, accessor(o, f, 'get', [], unit, n)); if (last) reads.push({ objs: o, f, unit }); return out; }
      case 'ObjectExpression': { const o = make(n, () => new Obj('obj', role, { node: n, unit })), self1 = new Set([o]); for (const p of n.properties) { if (p.type === 'SpreadElement') { const v = ev(p.argument, unit); for (const x of v) if (x === world) add(o.all, [world]); else { add(o.all, x.all); for (const [f, s] of x.fields) add(o.field(f), s); } if (last) { reads.push({ objs: v, f: null, unit, whole: true }); stores.push({ objs: self1, f: null, vals: v, expr: { type: 'Spread', of: p.argument }, unit, how: '...', copy: true }); } continue; } if (p.computed) ev(p.key, unit); const v = ev(p.value, unit); if (p.kind !== 'init') { for (const x of v) if (!x.blind) { x.blind = true; changed = true; } add(o.all, v); } save(self1, propKey(p), v, p.value, unit, 'init'); } return self1; }
      case 'ArrayExpression': { const o = make(n, () => new Obj('obj', role, { node: n, unit, list: true })), self1 = new Set([o]); for (const x of n.elements) if (x) { if (x.type === 'SpreadElement') { const v = ev(x.argument, unit), got = new Set(); for (const y of v) for (const z of load(y, null)) got.add(z); add(o.all, got); if (last) stores.push({ objs: self1, f: null, vals: got, expr: { type: 'Spread', of: x.argument }, unit, how: '...', copy: true }); } else save(self1, null, ev(x, unit), x, unit, 'init'); } return self1; }
      case 'AwaitExpression': { const out = new Set(); for (const o of ev(n.argument, unit)) { if (o.kind === 'promise') for (const x of o.all) out.add(x); else out.add(o); } return out; }
      case 'ConditionalExpression': ev(n.test, unit); return add(new Set(ev(n.consequent, unit)), ev(n.alternate, unit));
      case 'LogicalExpression': return add(new Set(ev(n.left, unit)), ev(n.right, unit));
      case 'SequenceExpression': { let v; for (const x of n.expressions) v = ev(x, unit); return v; }
      case 'ChainExpression': case 'ParenthesizedExpression': return ev(n.expression, unit);
      case 'TaggedTemplateExpression': { const f = ev(n.tag, unit); ev(n.quasi, unit); return call(f, new Set(), n.quasi.expressions.map((x) => ({ vals: ev(x, unit), expr: x })), unit, n); }
      case 'ThrowStatement': escape(ev(n.argument, unit)); return;
      case 'CatchClause': for (const id of names(n.param)) if (id.ref) add(of(held, id.ref), [world]); ev(n.body, unit); return;
      case 'ImportDeclaration': for (const x of n.specifiers) for (const v of unit.vars) if (v.decl === x) add(of(held, v), [world]); return;
      case 'ImportExpression': ev(n.source, unit); return new Set([world]);
      case 'ExportNamedDeclaration': ev(n.declaration, unit); return; case 'ExportDefaultDeclaration': ev(n.declaration, unit); return;
      case 'LabeledStatement': ev(n.body, unit); return; case 'BreakStatement': case 'ContinueStatement': case 'MetaProperty': return n.type === 'MetaProperty' ? new Set([world]) : undefined;
      case 'YieldExpression': ev(n.argument, unit); return new Set([world]); case 'Super': return new Set([world]);
      case 'NewExpression': case 'CallExpression': return application(n, unit);
    }
    for (const x of inside(n)) ev(x, unit);
  }
  function application(n, unit) {
    const c = n.callee.type === 'ChainExpression' ? n.callee.expression : n.callee, list = n.arguments.map((a) => a.type === 'SpreadElement' ? { spread: true, expr: a.argument, vals: (() => { const s = new Set(); for (const o of ev(a.argument, unit)) for (const x of load(o, null)) s.add(x); return s; })() } : { expr: a, vals: ev(a, unit) });
    const given = () => { const s = new Set(); for (const a of list) add(s, a.vals); return s; };
    const atOnce = (fns, vals, extra = null) => { const out = new Set(); for (const f of fns) if (f.kind === 'fn') add(out, enter(f, new Set(), [0, 1, 2, 3].map((i) => ({ vals, expr: extra ?? { type: 'Each', of: n.callee.object ?? n, i, unit } })), unit, n)); else if (f === world) out.add(world); return out; };
    const g = globalName(c) ?? (c.type === 'MemberExpression' ? globalName(c.object) : null);
    // The other processes of the application: `midair.connect('role')` gives the end of a connection.
    if (g === 'midair' && c.type === 'MemberExpression') { const to = n.arguments[0]?.type === 'Literal' ? n.arguments[0].value : null; if (key(c) === 'connect') return new Set([make(`port ${role} ${to}`, () => new Obj('port', role, { to }))]); return new Set([world]); }
    if (c.type === 'Identifier' && !c.ref || c.type === 'MemberExpression' && globalName(c.object)) {
      if (c.type === 'MemberExpression') ev(c, unit);
      if (PURE.has(g)) { if (last) for (const a of list) reads.push({ objs: a.vals, f: null, unit, whole: true }); for (const a of list) atOnce(a.vals, new Set([world])); if (n.type === 'NewExpression' || g !== 'structuredClone') return new Set(n.type === 'NewExpression' || ['console', 'performance', 'Intl', 'crypto', 'JSON'].includes(g) ? [world] : []); return given(); }
      if (g === 'Promise' && n.type === 'NewExpression') { // what it is settled with later is what it gives
        const o = make(n, () => new Obj('promise', role, { node: n, unit })), r = [false, true].map((fails) => make(`resolver ${fails} ${n.start} ${role}`, () => new Obj('resolver', role, { promise: o, fails })));
        for (const a of list) for (const f of a.vals) { if (f.kind === 'fn') enter(f, new Set(), r.map((x) => ({ vals: new Set([x]), expr: { type: 'Resolver', of: n } })), unit, n); else if (f === world) { escape(r); add(o.all, [world]); } } return new Set([o]);
      }
      if (HOLD.has(g)) { const o = make(n, () => new Obj(g === 'Promise' ? 'promise' : 'obj', role, { node: n, unit, list: true })), v = given(), inner = new Set(v); for (const x of v) for (const y of load(x, null)) inner.add(y); const back = atOnce([...v].filter((x) => x.kind === 'fn'), inner); add(o.all, inner); add(o.all, back); if (last) { for (const a of list) { reads.push({ objs: a.vals, f: null, unit, whole: true }); stores.push({ objs: new Set([o]), f: null, vals: a.vals, expr: a.expr, unit, how: g }); } } if (c.property && /^(assign|defineProperty|defineProperties|setPrototypeOf|set)$/.test(key(c)) && list[0]) save(list[0].vals, null, v, { type: 'Spread', of: n }, unit, '...'); return add(new Set([o]), v); }
    }
    const callee = ev(c, unit); if (n.type === 'NewExpression') { const out = call(callee, new Set(), list, unit, n); for (const f of callee) if (f.kind === 'fn') out.add(world); return out; }
    if (c.type !== 'MemberExpression') return call(callee, new Set(), list, unit, n);
    const objs = ev(c.object, unit), f = key(c), out = new Set();
    for (const o of objs) {
      if (o.kind === 'port') {
        if (f === 'postMessage') { for (const r of roles) if (r.role === o.to) { const e = make(`message ${role} ${o.to}`, () => new Obj('obj', o.to, { event: true })); add(e.field('data'), list[0]?.vals ?? []); } if (last) sends.push({ unit, to: o.to, expr: n.arguments[0], from: role }); }
        else if (f === 'addEventListener') for (const a of list) add(o.field('onmessage'), [...a.vals].filter((x) => x.kind === 'fn')); continue;
      }
      if (LATER.has(f) && (o === world || o.kind === 'promise')) {
        const p = make(n, () => new Obj('promise', role, { node: n, unit })), got = o === world ? new Set([world]) : o.all; add(p.all, got);
        for (const [i, a] of list.entries()) for (const r of atOnce(a.vals, f === 'finally' ? new Set() : f === 'catch' || i === 1 ? new Set([world]) : got, { type: 'Part', of: c.object, objs: new Set([o]), f: null, unit })) { if (r.kind === 'promise') add(p.all, r.all); else add(p.all, [r]); } out.add(p); if (last && list.length) n.later = true; continue;
      }
      const own = load(o, f); let known = false;
      if (o === world) { if (AT_ONCE.has(f) && list.length) { add(out, [world]); for (const a of list) { const fns = [...a.vals].filter((x) => x.kind === 'fn'); if (fns.length) { add(out, atOnce(fns, new Set([world]))); if (last) hands.push({ expr: a.expr, unit, call: n, near: c, at: f }); } else escape(a.vals); } } else add(out, call(own, new Set([o]), list, unit, n)); continue; }
      for (const m of own) if (m.kind === 'fn' || m.kind === 'class' || m.kind === 'resolver' || m === world) known = true;
      if (known) { add(out, call(own, new Set([o]), list, unit, n)); if (f === null ? !o.list : o.cls || o.fields.get(f)?.size) continue; }
      if (o.kind === 'fn' && (f === 'call' || f === 'apply' || f === 'bind')) {
        if (f === 'call' || f === 'bind' && list.length < 2) add(out, call([o], list[0]?.vals ?? new Set(), f === 'call' ? list.slice(1) : [], unit, n)); else { o.out = o.out || (changed = true); escape(given()); out.add(world); } if (f === 'bind') out.add(o); continue;
      }
      // Something that every list, map or text can do. It can only concern what is in it, what it is given, and what that gives back. Nothing else can be meant: an
      // object that has no such thing cannot be the one that is called here.
      const gives = BUILT_IN[f]; if (!gives && f !== null) continue;
      const v = given(), fns = [...v].filter((x) => x.kind === 'fn'), back = atOnce(fns, add(new Set([...o.all, o]), v));
      if (gives === 'self' || /^(push|unshift|splice)$/.test(f)) { if (list.length) for (const a of list) save(new Set([o]), null, a.vals, a.expr, unit, f); else if (last) stores.push({ objs: new Set([o]), f: null, vals: new Set(), expr: { type: 'Nothing' }, unit, how: f }); }
      if (/^(pop|shift|sort|reverse|splice|delete|clear|copyWithin)$/.test(f) && last) stores.push({ objs: new Set([o]), f: null, vals: new Set(), expr: { type: 'Nothing' }, unit, how: f });
      if (last) reads.push({ objs: new Set([o]), f: null, unit });
      if (gives === 'self') out.add(o); if (gives !== 'plain') { add(out, o.all); if (/^reduce/.test(f) || gives === 'list') add(out, back); if (/^reduce/.test(f)) add(out, v); }
      if (gives === 'list' || f === null) { const d = make(n, () => new Obj('obj', role, { node: n, unit, list: true })); add(d.all, o.all); add(d.all, back); for (const x of back) add(d.all, x.all ?? []); add(d.all, v); out.add(d); }
    }
    if (!objs.size && list.length) for (const a of list) { const fns = [...a.vals].filter((x) => x.kind === 'fn'); if (fns.length) { add(out, atOnce(fns, new Set())); if (!AT_ONCE.has(f) && last) hands.push({ expr: a.expr, unit, call: n }); if (!AT_ONCE.has(f)) escape(fns); } }
    return out;
  }
  for (const a of roles) for (const b of roles) if (a !== b) make(`message ${a.role} ${b.role}`, () => new Obj('obj', b.role, { event: true }));
  const round = () => { seen.clear(); for (const r of roles) { role = r.role; for (const x of r.prog.ast.body) ev(x, r.prog.top);
    for (const o of everything()) if (o.kind === 'port' && o.role === role) { const e = made.get(`message ${o.to} ${role}`); for (const f of [...(o.fields.get('onmessage') ?? [])]) if (f.kind === 'fn') { enter(f, new Set([o]), [{ vals: new Set([e ?? world]), expr: { type: 'Message', from: o.to, to: role } }], null, null); } } } spreadOut(); };
  for (let i = 0; ; i++) { changed = false; round(); if (!changed) break; if (i > 200) throw new Error('midair: the program could not be followed to its end'); }
  last = true; changed = false; round(); if (changed) { last = true; for (const l of [calls, stores, hands, sends, reads]) l.length = 0; args.clear(); settled.clear(); round(); }
  return { world, held, ret, self, objs: [...made.values()], calls, stores, hands, sends, reads, args, settled, rets, pts };
}
export { key, propKey, globalName };
function globalName(n) { return n.type === 'Identifier' && !n.ref ? n.name : null; }
