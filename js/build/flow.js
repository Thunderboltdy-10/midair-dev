// Finds out, for a whole application at once, which functions can be called from where, which objects can be where, and what is handed to
// the world outside. It only ever errs by finding too much: an object can be everywhere it might be. Nothing is run.
import { inside, names } from './scope.js'; import { Bits } from './bits.js';

/** A set that is kept from one round to the next. When one grows, another round is needed. */
let pool = []; const set = (from) => new Bits(pool, from), lasting = () => { const s = set(); s.lasting = true; return s; };
/** Something that exists while the program runs: a function, an object made at one place in the code, or the far end of a connection. */
export class Obj {
  constructor(kind, role, o = {}) { this.i = pool.push(this) - 1; Object.assign(this, { kind, role, fields: new Map(), all: lasting(), any: lasting(), out: false, live: false, node: null, unit: null, cls: null, blind: false }, o); this.all.sup = this.any; }
  field(f) { let s = this.fields.get(f); if (!s) { this.fields.set(f, s = lasting()); s.sup = this.any; } return s; }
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
/** The language itself calls functions with these names, without anybody writing a call. */
const IMPLICIT = new Set(['valueOf', 'toString', 'toLocaleString', 'toJSON', 'then', 'handleEvent']);
/** What changes a list, a map or a set. */
const CHANGES = /^(push|unshift|splice|pop|shift|sort|reverse|fill|set|add|delete|clear|copyWithin)$/;
const LATER = new Set(['then', 'catch', 'finally']);
const key = (n) => n.computed ? (n.property.type === 'Literal' ? String(n.property.value) : null) : n.property.name ?? n.property.value;
const propKey = (p) => p.computed ? (p.key.type === 'Literal' ? String(p.key.value) : null) : p.key.type === 'Identifier' ? p.key.name : p.key.type === 'PrivateIdentifier' ? '#' + p.key.name : String(p.key.value);

/** @param {{role: string, prog: ReturnType<import('./scope.js').read>}[]} roles */
export function flow(roles) {
  pool = [];
  const world = new Obj('world'), held = new Map(), ret = new Map(), self = new Map(), made = new Map(); let changed = false, last = false;
  const outs = set(), of = (m, k) => { let s = m.get(k); if (!s) m.set(k, s = lasting()); return s; };
  const add = (to, from) => { let more = false; if (from instanceof Bits && (to.has(world) || from.has(world))) from = from.without(outs);  if (from instanceof Bits) more = to.join(from); else for (const x of from) if (!to.has(x)) { to.add(x); more = true; } if (more && to.lasting) { changed = true; if (to.sup) add(to.sup, from instanceof Bits ? from : to); } return to; };
  const nodes = (u) => { let s = rets.get(u); if (!s) rets.set(u, s = new Set()); return s; };
  const make = (k, f) => { let o = made.get(k); if (!o) { made.set(k, o = f()); changed = true; } return o; };
  // What the last round writes down, when nothing changes any more.
  const calls = [], stores = [], hands = [], sends = [], reads = [], news = [], args = new Map(), settled = new Map(), throws = [], yields = new Map(), gens = new Map(), rets = new Map(), pts = new Map();
  let role, symbols = false;
  /** What is in a field of anything that is outside, whoever put it there. */
  const outside = new Map();
  /** It gets to where nobody can follow it. */
  const fresh = [], escape = (vals) => { for (const o of vals) { if (o === world || o.out) continue; o.out = true; outs.add(o); changed = true; fresh.push(o); } };
  const leave = (o) => {
    for (const [f, s] of o.fields) { escape(s); add(of(outside, f), s); } escape(o.all); if (o.kind === 'resolver') add(o.promise.all, [world]);
    if (o.kind === 'fn') { for (const p of o.unit.params ?? []) for (const v of p) add(of(held, v), [world]); if (!o.unit.arrow) add(of(self, o.unit), [world]); escape(of(ret, o.unit)); }
    if (o.cls) for (let c = o.cls; c; c = c.up) for (const m of c.methods.values()) for (const f of m) if (!f.out) { f.out = f.blind = true; outs.add(f); changed = true; fresh.push(f); }
    for (const m of o.access?.values() ?? []) escape(m); if (o.protos) escape(o.protos);
  };
  const gone = new Set(), spreadOut = () => { for (const o of fresh.splice(0)) gone.add(o); for (const o of gone) leave(o); for (let o; (o = fresh.pop());) if (!gone.has(o)) { gone.add(o); leave(o); } };
  const everything = () => made.values();
  const protos = (o) => o.protos ??= lasting();
  /** What `new` of this gives to everything it makes. It is only there when somebody asks for it. */
  const prototype = (o) => { const s = o.field('prototype'); if (o.kind === 'class' || !s.size) add(s, [make('prototype ' + o.i, () => new Obj('obj', o.role, { node: o.node, unit: o.up?.top !== undefined ? o.up : o.unit, cls: o.kind === 'class' ? o : null, proto: true }))]); };
  const load = (o, f, been) => {
    if (o === world) { const s = set([world]); if (f !== null) { add(s, outside.get(f) ?? []); add(s, outside.get(null) ?? []); } return s; }
    if (f === 'prototype' && (o.kind === 'fn' || o.kind === 'class')) prototype(o);
    const s = set(f === null ? o.any : o.all); if (f !== null) { add(s, o.fields.get(f) ?? []); if (o.out) { add(s, outside.get(f) ?? []); add(s, outside.get(null) ?? []); } }
    for (let c = o.cls; c; c = c.up) { if (f === null) for (const m of c.methods.values()) s.join(m); else add(s, c.methods.get(f) ?? []); }
    if (o.protos || o.kind === 'class' && o.up) { been ??= new Set(); been.add(o); for (const x of [...o.protos ?? [], ...o.kind === 'class' && o.up ? [o.up] : []]) if (!been.has(x)) s.join(load(x, f, been)); } return s;
  };
  /** Whatever is outside stands for everything of the program that got there, so that does not have to be looked at as well. */
  const few = (objs) => objs instanceof Bits && objs.has(world) ? objs.without(outs) : objs;
  const loadAll = (objs, f) => { const s = set(); for (const o of few(objs)) s.join(load(o, f)); return s; };
  /** Everything that comes out when somebody goes through these, one after the other. */
  const iterate = (v, unit, n) => {
    const got = set(); for (const o of few(v)) { got.join(load(o, null)); if (o === world || o.list) continue;
      const own = set(o.all); for (let c = o.cls; c; c = c.up) add(own, c.methods.get('*') ?? []); for (const x of o.protos ?? []) if (x !== world) add(own, x.all);
      for (const f of own) if (f.kind === 'fn') for (const r of enter(f, set([o]), [], unit, n)) { if (r.list) got.join(r.all); else if (r === world) got.add(world); else for (const g of load(r, 'next')) if (g.kind === 'fn') for (const x of enter(g, set([r]), [], unit, n)) for (const y of x.kind === 'promise' ? x.all : [x]) got.join(load(y, 'value')); } }
    return got;
  };
  /** Lists in lists, as deep as they go. */
  const deepen = (v) => { const out = set(v), l = [...few(out)]; for (let x; (x = l.pop());) if (x.list) { const more = x.all.without(out); out.join(more); l.push(...few(more)); } return out; };
  /** A name that is worked out may be one of those that the language looks for. */
  const implicit = (k, n, vals) => { if (k === null ? symbols && !['Literal', 'TemplateLiteral'].includes(n?.type) : IMPLICIT.has(k)) escape([...vals].filter((x) => x.kind === 'fn')); };
  const save = (objs, f, vals, expr, unit, how = '=', on = null) => {
    for (const o of few(objs)) { if (o === world) { escape(vals); add(of(outside, f), vals); } else { add(f === null ? o.all : o.field(f), vals); if (f === '__proto__') add(protos(o), vals); if (o.out) escape(vals); } } if (f !== null) implicit(f, null, vals);
    if (last) stores.push({ objs, f, vals, expr, unit, how, on });
  };
  const bind = (p, vals, unit, expr) => { // what a pattern takes out of a value
    if (!p) return;
    if (p.type === 'Identifier') { if (p.ref) { add(of(held, p.ref), vals); if (last) stores.push({ v: p.ref, vals, expr: expr ?? { type: 'Nothing' }, unit, how: '=' }); } else save(set([world]), p.name, vals, expr ?? { type: 'Nothing' }, unit); }
    else if (p.type === 'AssignmentPattern') bind(p.left, add(set(vals), ev(p.right, unit)), unit, expr && { type: 'Either', a: expr, b: p.right });
    else if (p.type === 'ObjectPattern') for (const x of p.properties) { if (x.type === 'RestElement') { const o = make(x, () => new Obj('obj', role, { node: x, unit })); for (const v of vals) { if (v === world) add(o.all, [world]); else { add(o.all, v.all); for (const [f, s] of v.fields) add(o.field(f), s); } } if (vals.has(world)) add(o.all, [world]); bind(x.argument, set([o]), unit, expr); continue; } if (x.computed) ev(x.key, unit); const k = propKey(x), got = set(); got.join(loadAll(vals, k)); add(got, accessor(vals, k, 'get', [], unit, x)); if (last) reads.push({ objs: vals, f: k, unit, from: expr }); bind(x.value, got, unit, expr && { type: 'Part', of: expr, objs: vals, f: k, unit }); }
    else if (p.type === 'ArrayPattern') { const got = iterate(vals, unit, p); for (const [i, x] of p.elements.entries()) { if (last && x) reads.push({ objs: vals, f: null, unit }); bind(x?.type === 'RestElement' ? x.argument : x, x?.type === 'RestElement' ? vals : got, unit, expr && { type: 'Part', of: expr, objs: vals, f: null, i, unit }); } }
    else if (p.type === 'MemberExpression') save(ev(p.object, unit), (p.computed && ev(p.property, unit), key(p)), vals, expr, unit, '=', p.object);
  };
  const enter = (f, objs, list, unit, n) => { // a function of the program is called
    const u = f.unit; if (!u.arrow) add(of(self, u), objs); const ps = u.node.params, was = here;
    for (const [i, p] of ps.entries()) { here = p; if (p.type === 'RestElement') { const o = make(p, () => new Obj('obj', f.role, { node: p, unit: u })); for (const a of list.slice(i)) { add(o.all, a.vals); if (last) stores.push({ objs: set([o]), f: null, vals: a.vals, expr: a.expr ?? { type: 'Nothing' }, unit: unit ?? u, how: 'rest' }); } bind(p.argument, set([o]), u, { type: 'Rest', unit: u, i, obj: o }); } else { const a = list.rest && i >= list.rest.from ? list.rest : list[i]; bind(p, a?.vals ?? set(), u, { type: 'Given', unit: u, i }); } } here = was;
    if (last) { for (const [i, a] of list.entries()) for (const v of u.params[i] ?? []) { let l = args.get(v); if (!l) args.set(v, l = []); l.push({ expr: a.expr, unit }); } calls.push({ from: unit, to: u, n, list }); }
    if (u.generator) { escape([f]); const o = generator(u, f.role); add(o.all, of(yields, u)); add(o.all, of(ret, u)); return set([o]); }
    if (u.async) { const o = make('promise' + unitId(u), () => new Obj('promise', f.role, { unit: u, node: u.node })); add(o.all, of(ret, u)); return set([o]); } return of(ret, u);
  };
  const ids = new Map(), unitId = (u) => { let i = ids.get(u); if (i === undefined) ids.set(u, i = ids.size); return i; };
  const generator = (u, role) => { const o = make('generator' + unitId(u), () => new Obj('obj', role, { unit: u, node: u.node, list: true })); gens.set(u, o); return o; };
  /** Arguments that are the contents of a list. */
  const spread = (a, unit, n) => { const l = []; if (a) { l.rest = { from: 0, vals: iterate(a.vals, unit, n), expr: { type: 'Spread', of: a.expr }, spread: true }; l.push(l.rest); } return l; };
  const call = (callee, objs, list, unit, n) => {
    const out = set(), open = callee.has?.(world); if (open) escape(objs);
    for (const f of last ? callee : few(callee)) {
      if (f === world) { out.add(world); for (const a of list) { escape(a.vals); if (last && [...a.vals].some((x) => x.kind === 'fn')) hands.push({ expr: a.expr, unit, call: n }); } }
      else if (f.kind === 'fn') {
        // Whoever calls something that may come from outside gives what it is called with to the outside. A function that is outside gets that from there.
        if (open && f.out && !f.unit.generator) { if (last) calls.push({ from: unit, to: f.unit, n, list }); } else add(out, enter(f, objs, list, unit, n)); }
      else if (f.kind === 'class') add(out, create(f, list, unit, n)); else if (f.kind === 'resolver') { if (last && f.fails) for (const a of list.slice(0, 1)) throws.push({ expr: a.expr, unit }); for (const a of list) if (f.fails) escape(a.vals); else for (const x of a.vals) add(f.promise.all, x.kind === 'promise' ? x.all : [x]); if (last && !f.fails) for (const a of list.slice(0, 1)) { let l = settled.get(f.promise); if (!l) settled.set(f.promise, l = []); l.push({ expr: a.expr, unit, n }); } }
    }
    return out;
  };
  const create = (c, list, unit, n) => { const o = make(n, () => new Obj('obj', role, { node: n, unit, cls: c })); for (let k = c; k; k = k.up) if (k.fields.has('prototype')) add(protos(o), k.field('prototype')); for (let k = c; k; k = k.up) for (const f of k.methods.get('constructor') ?? []) enter(f, set([o]), list, unit, n); for (let k = c; k; k = k.up) for (const p of k.props) save(set([o]), p.f, p.vals, p.expr, unit); return set([o]); };
  const fnOf = (n, unit) => make(n, () => new Obj('fn', role, { node: n, unit: n.unit, up: unit }));
  const classOf = (n, unit) => { const c = make(n, () => new Obj('class', role, { node: n, unit, methods: new Map(), props: [] })); c.up = n.superClass ? [...ev(n.superClass, unit)].find((x) => x.kind === 'class') ?? null : null; if (n.superClass && !c.up && !c.out) { c.out = true; outs.add(c); changed = true; }
    c.props = []; for (const m of n.body.body) { if (m.type === 'StaticBlock') { for (const x of m.body) ev(x, unit); continue; } const f = propKey(m); if (m.type === 'MethodDefinition') { const fn = fnOf(m.value, unit); ev(m.value, unit); implicit(f, m.key, [fn]); if (m.static) { if (m.kind === 'method') add(f === null ? c.all : c.field(f), [fn]); else add(of(c.access ??= new Map(), `${m.kind} ${f ?? '*'}`), [fn]); } else add(m.kind === 'get' || m.kind === 'set' ? of(c.methods, `${m.kind} ${f}`) : of(c.methods, f ?? '*'), [fn]); } else { const v = m.value ? ev(m.value, unit) : set(); if (m.static) add(c.field(f), v); else c.props.push({ f, vals: v, expr: m.value ?? { type: 'Nothing' } }); } } return c; };
  const accessor = (objs, f, kind, list, unit, n) => {
    const out = set(), fits = (k) => f === null ? k.startsWith(kind + ' ') : k === `${kind} ${f}` || k === kind + ' *'; for (const o of few(objs)) { const been = new Set(), look = (x) => { if (x === world || been.has(x)) return; been.add(x);
      for (const [k, s] of x.access ?? []) if (fits(k)) for (const g of s) add(out, enter(g, set([o]), list, unit, n)); for (let c = x.cls; c; c = c.up) for (const [k, s] of c.methods) if (fits(k)) for (const g of s) add(out, enter(g, set([o]), list, unit, n));
      for (const y of x.protos ?? []) look(y); if (x.kind === 'class' && x.up) look(x.up); }; look(o); } return out;
  };
  const globalName = (n) => n.type === 'Identifier' && !n.ref ? n.name : n.type === 'MemberExpression' && globalName(n.object) === 'globalThis' ? key(n) : null;
  const seen = new Set(); let here = null; // the place in the code that is looked at

  function ev(n, unit) { if (!n) return set(); const was = here; here = n; const r = ev1(n, unit) ?? set(); here = was; if (last) pts.set(n, few(r)); return r; }
  function ev1(n, unit) {
    switch (n.type) {
      case 'Identifier': return n.ref ? of(held, n.ref) : n.name === 'undefined' || n.name === 'NaN' || n.name === 'Infinity' ? set() : (last && reads.push({ objs: set([world]), f: n.name, unit }), load(world, n.name));
      case 'Literal': return n.regex ? set([world]) : set();
      case 'ThisExpression': { let u = unit; while (u.arrow && u.up) u = u.up; return of(self, u); }
      case 'FunctionDeclaration': case 'FunctionExpression': case 'ArrowFunctionExpression': { const f = fnOf(n, unit), u = n.unit; if (n.id?.ref) add(of(held, n.id.ref), [f]); if (!seen.has(u)) { seen.add(u); if (n.body.type === 'BlockStatement') for (const x of n.body.body) ev(x, u); else { const v = ev(n.body, u); add(of(ret, u), v); if (last) nodes(u).add(n.body); } for (const p of n.params) if (p.type === 'AssignmentPattern') { here = p; bind(p, set(), u, { type: 'Nothing' }); here = n; } } return set([f]); }
      case 'ClassDeclaration': case 'ClassExpression': { const c = classOf(n, unit); if (n.id?.ref) add(of(held, n.id.ref), [c]); return set([c]); }
      case 'VariableDeclaration': for (const d of n.declarations) { const v = d.init ? ev(d.init, unit) : set(); here = d; if (d.init) bind(d.id, v, unit, d.init); else if (last && d.id.type === 'Identifier' && !n.each) stores.push({ v: d.id.ref, vals: v, expr: { type: 'Nothing' }, unit, how: '=' }); } return;
      case 'ForInStatement': case 'ForOfStatement': { const v = ev(n.right, unit), got = set(); if (n.type === 'ForOfStatement') got.join(iterate(v, unit, n)); if (last) reads.push({ objs: v, f: null, unit, whole: n.type === 'ForInStatement' }); const t = n.left.type === 'VariableDeclaration' ? (n.left.each = true, n.left.declarations[0].id) : n.left; bind(t, got, unit, { type: 'Part', of: n.right, objs: v, f: null, i: n.type, unit }); ev(n.body, unit); return; }
      case 'ReturnStatement': if (n.argument) { add(of(ret, unit), ev(n.argument, unit)); if (last) nodes(unit).add(n.argument); } return;
      case 'AssignmentExpression': { const v = set(ev(n.right, unit)); if (n.operator !== '=') { add(v, ev(n.left, unit)); const how = { type: 'Op', op: n.operator, a: n.left, b: n.right }; if (n.left.type === 'Identifier') bind(n.left, v, unit, how); else save(ev(n.left.object, unit), key(n.left), v, how, unit, '=', n.left.object); } else { bind(n.left, v, unit, n.right); if (n.left.type === 'MemberExpression') accessor(ev(n.left.object, unit), key(n.left), 'set', [{ vals: v, expr: n.right }], unit, n); } return v; }
      case 'UpdateExpression': { const how = { type: 'Op', op: n.operator, a: n.argument, b: null }; if (n.argument.type === 'Identifier') { ev(n.argument, unit); bind(n.argument, set(), unit, how); } else { ev(n.argument, unit); save(ev(n.argument.object, unit), key(n.argument), set(), how, unit, '=', n.argument.object); } return; }
      case 'MemberExpression': { const o = ev(n.object, unit); if (n.computed) ev(n.property, unit); const f = key(n), out = set(); out.join(loadAll(o, f)); add(out, accessor(o, f, 'get', [], unit, n)); if (last) reads.push({ objs: o, f, unit, node: n }); return out; }
      case 'ObjectExpression': { const o = make(n, () => new Obj('obj', role, { node: n, unit })), self1 = set([o]); for (const p of n.properties) { if (p.type === 'SpreadElement') { const v = ev(p.argument, unit); for (const x of v) if (x === world) add(o.all, [world]); else { add(o.all, x.all); for (const [f, s] of x.fields) add(o.field(f), s); } add(o.all, accessor(v, null, 'get', [], unit, p)); if (last) { reads.push({ objs: v, f: null, unit, whole: true }); stores.push({ objs: self1, f: null, vals: v, expr: { type: 'Spread', of: p.argument }, unit, how: '...', copy: true }); } continue; } if (p.computed) ev(p.key, unit); const v = ev(p.value, unit); if (p.kind !== 'init') { for (const x of v) if (!x.blind) { x.blind = true; changed = true; } add(of(o.access ??= new Map(), `${p.kind} ${propKey(p) ?? '*'}`), v); continue; } if (p.computed) implicit(propKey(p), p.key, v); save(self1, propKey(p), v, p.value, unit, 'init'); } return self1; }
      case 'ArrayExpression': { const o = make(n, () => new Obj('obj', role, { node: n, unit, list: true })), self1 = set([o]); for (const x of n.elements) if (x) { if (x.type === 'SpreadElement') { const v = ev(x.argument, unit), got = iterate(v, unit, n); add(o.all, got); if (last) stores.push({ objs: self1, f: null, vals: got, expr: { type: 'Spread', of: x.argument }, unit, how: '...', copy: true }); } else save(self1, null, ev(x, unit), x, unit, 'init'); } return self1; }
      case 'AwaitExpression': { const out = set(); for (const o of ev(n.argument, unit)) { if (o.kind === 'promise') for (const x of o.all) out.add(x); else out.add(o); } return out; }
      case 'ConditionalExpression': ev(n.test, unit); return add(set(ev(n.consequent, unit)), ev(n.alternate, unit));
      case 'LogicalExpression': return add(set(ev(n.left, unit)), ev(n.right, unit));
      case 'SequenceExpression': { let v; for (const x of n.expressions) v = ev(x, unit); return v; }
      case 'ChainExpression': case 'ParenthesizedExpression': return ev(n.expression, unit);
      case 'TaggedTemplateExpression': { const f = ev(n.tag, unit); ev(n.quasi, unit); return call(f, n.tag.type === 'MemberExpression' ? ev(n.tag.object, unit) : set(), [{ vals: set(), expr: n.quasi }, ...n.quasi.expressions.map((x) => ({ vals: ev(x, unit), expr: x }))], unit, n); }
      case 'ThrowStatement': escape(ev(n.argument, unit)); if (last) throws.push({ expr: n.argument, unit }); return;
      case 'CatchClause': bind(n.param, set([world]), unit, { type: 'Caught' }); ev(n.body, unit); return;
      case 'ImportDeclaration': for (const x of n.specifiers) for (const v of unit.vars) if (v.decl === x) add(of(held, v), [world]); return;
      case 'ImportExpression': ev(n.source, unit); return set([world]);
      case 'ExportNamedDeclaration': ev(n.declaration, unit); return; case 'ExportDefaultDeclaration': ev(n.declaration, unit); return;
      case 'LabeledStatement': ev(n.body, unit); return; case 'BreakStatement': case 'ContinueStatement': case 'MetaProperty': return n.type === 'MetaProperty' ? set([world]) : undefined;
      case 'YieldExpression': { const v = ev(n.argument, unit), g = n.delegate ? iterate(v, unit, n) : v; add(of(yields, unit), g); if (last) stores.push({ objs: set([generator(unit, role)]), f: null, vals: g, expr: n.delegate ? { type: 'Spread', of: n.argument } : n.argument ?? { type: 'Nothing' }, unit, how: 'yield' }); return set([world]); } case 'Super': return set([world]);
      case 'NewExpression': case 'CallExpression': return application(n, unit);
    }
    for (const x of inside(n)) ev(x, unit);
  }
  const construct = (callee, list, unit, n) => {
    const open = callee.has(world), fns = [...few(callee)].filter((f) => f.kind === 'fn' && !f.unit.arrow && !(open && f.out)), out = call(set([...callee].filter((f) => !fns.includes(f))), set(), list, unit, n);
    const o = fns.length ? make(n, () => new Obj('obj', role, { node: n, unit })) : null; for (const f of fns) { prototype(f); add(protos(o), f.field('prototype')); out.add(o); for (const x of enter(f, set([o]), list, unit, n)) out.add(x); } return out;
  };
  function application(n, unit) {
    const c = n.callee.type === 'ChainExpression' ? n.callee.expression : n.callee, list = n.arguments.map((a) => a.type === 'SpreadElement' ? { spread: true, expr: a.argument, vals: iterate(ev(a.argument, unit), unit, n) } : { expr: a, vals: ev(a, unit) });
    const wide = list.findIndex((a) => a.spread); if (wide >= 0) { const vals = set(); for (const a of list.slice(wide)) vals.join(a.vals); list.rest = { from: wide, vals, expr: { type: 'All', of: list.slice(wide).map((a) => a.expr) } }; }
    const less = (l, k) => { const r = l.slice(k); if (l.rest) r.rest = { ...l.rest, from: Math.max(0, l.rest.from - k) }; return r; };
    const given = () => { const s = set(); for (const a of list) add(s, a.vals); return s; };
    const atOnce = (given, vals, extra = null) => { const out = set(), all = given instanceof Bits ? given : set(given), open = all.has(world), fns = last ? all : few(all); if (open) escape(vals); for (const f of fns) if (f.kind === 'fn') add(out, enter(f, set(), [0, 1, 2, 3].map((i) => ({ vals, expr: extra ?? { type: 'Each', of: n.callee.object ?? n, i, unit } })), unit, n)); else if (f === world) out.add(world); return out; };
    const g = globalName(c) ?? (c.type === 'MemberExpression' ? globalName(c.object) : null);
    // The other processes of the application: `midair.connect('role')` gives the end of a connection.
    if (g === 'midair' && c.type === 'MemberExpression') { const to = n.arguments[0]?.type === 'Literal' ? n.arguments[0].value : null; if (key(c) === 'connect') return set([make(`port ${role} ${to}`, () => new Obj('port', role, { to }))]); return set([world]); }
    if (c.type === 'Identifier' && !c.ref || c.type === 'MemberExpression' && globalName(c.object)) {
      if (c.type === 'MemberExpression') ev(c, unit);
      if (PURE.has(g)) { if (last) for (const a of list) reads.push({ objs: a.vals, f: null, unit, whole: true }); for (const a of list) atOnce(a.vals, set([world])); if (n.type === 'NewExpression' || g !== 'structuredClone') return set(n.type === 'NewExpression' || ['console', 'performance', 'Intl', 'crypto', 'JSON'].includes(g) ? [world] : []); return given(); }
      if (g === 'Promise' && n.type === 'NewExpression') { // what it is settled with later is what it gives
        const o = make(n, () => new Obj('promise', role, { node: n, unit })), r = [false, true].map((fails) => make(`resolver ${fails} ${n.start} ${role}`, () => new Obj('resolver', role, { promise: o, fails })));
        for (const a of list) for (const f of a.vals) { if (f.kind === 'fn') enter(f, set(), r.map((x) => ({ vals: set([x]), expr: { type: 'Resolver', of: n } })), unit, n); else if (f === world) { escape(r); add(o.all, [world]); } } return set([o]);
      }
      if (g === 'Atomics' && list[0]) { if (last) { reads.push({ objs: list[0].vals, f: null, unit }); if (key(c) !== 'load') for (const a of list.slice(1)) stores.push({ objs: list[0].vals, f: null, vals: a.vals, expr: { type: 'Spread', of: n }, unit, how: '=' }); } return set([world]); }
      if (g === 'Reflect' && c.property && key(c) === 'apply') return call(list[0]?.vals ?? set(), list[1]?.vals ?? set(), spread(list[2], unit, n), unit, n);
      if (g === 'Reflect' && c.property && key(c) === 'construct') return construct(list[0]?.vals ?? set(), spread(list[1], unit, n), unit, n);
      if (g === 'Reflect' && c.property && /^(get|set)$/.test(key(c)) && list[0]) { const out = accessor(list[0].vals, null, key(c), key(c) === 'set' ? [list[2] ?? { vals: set(), expr: { type: 'Nothing' } }] : [], unit, n); if (key(c) === 'get') { for (const o of list[0].vals) out.join(load(o, null)); if (last) reads.push({ objs: list[0].vals, f: null, unit, whole: true }); return out; } }
      if (HOLD.has(g)) { const o = make(n, () => new Obj(g === 'Promise' ? 'promise' : 'obj', role, { node: n, unit, list: true })), v = given(), inner = set(v); inner.join(iterate(v, unit, n)); inner.join(accessor(v, null, 'get', [], unit, n)); for (const x of [...inner]) inner.join(load(x, null)); const back = atOnce([...v].filter((x) => x.kind === 'fn'), inner); add(o.all, inner); add(o.all, back); if (last) { for (const a of list) { reads.push({ objs: a.vals, f: null, unit, whole: true }); stores.push({ objs: set([o]), f: null, vals: a.vals, expr: a.expr, unit, how: g }); } } if (c.property && /^(assign|defineProperty|defineProperties|setPrototypeOf|set)$/.test(key(c)) && list[0]) {
          save(list[0].vals, null, v, { type: 'Spread', of: n }, unit, '...'); if (key(c) === 'setPrototypeOf' && list[1]) for (const x of list[0].vals) if (x !== world) add(protos(x), list[1].vals);
          // A description of a field may have functions in it, which are called when the field is read or filled.
          if (/^define/.test(key(c))) { const l = list.at(-1).vals, all = set(l); for (const x of l) all.join(load(x, null)); for (const x of all) if (x !== world) for (const k of ['get', 'set']) { const s = load(x, k); add(s, x.methods?.get?.(k) ?? []); escape([...s].filter((y) => y.kind === 'fn')); for (const y of list[0].vals) if (y !== world) for (const g of s) if (g.kind === 'fn') add(of(y.access ??= new Map(), k + ' *'), [g]); } }
        }
        if (c.property && key(c) === 'create' && list[0]) add(protos(o), list[0].vals); return add(set([o]), v); }
    }
    const callee = ev(c, unit); if (n.type === 'NewExpression') return construct(callee, list, unit, n);
    if (c.type !== 'MemberExpression') return call(callee, set(), list, unit, n);
    const objs = ev(c.object, unit), f = key(c), out = set();
    for (const o of few(objs)) {
      if (o.kind === 'port') {
        if (f === 'postMessage') { for (const r of roles) if (r.role === o.to) { const e = make(`message ${role} ${o.to}`, () => new Obj('obj', o.to, { event: true })); add(e.field('data'), list[0]?.vals ?? []); } if (last) sends.push({ unit, to: o.to, expr: n.arguments[0], from: role }); }
        else if (f === 'addEventListener') for (const a of list) add(o.field('onmessage'), [...a.vals].filter((x) => x.kind === 'fn')); continue;
      }
      if (LATER.has(f) && (o === world || o.kind === 'promise')) {
        const p = make(n, () => new Obj('promise', role, { node: n, unit })), got = o === world ? set([world]) : o.all; add(p.all, got);
        for (const [i, a] of list.entries()) for (const r of atOnce(a.vals, f === 'finally' ? set() : f === 'catch' || i === 1 ? set([world]) : got, f === 'catch' || i === 1 ? { type: 'Caught' } : { type: 'Part', of: c.object, objs: set([o]), f: null, unit })) { if (r.kind === 'promise') add(p.all, r.all); else add(p.all, [r]); } out.add(p); if (last && list.length) n.later = true; continue;
      }
      const own = load(o, f); let known = false;
      if (o === world) { if (CHANGES.test(f ?? '') && f !== 'add') for (const a of list.length ? list : [{ vals: set(), expr: { type: 'Nothing' } }]) if (last) stores.push({ objs: set([world]), f: null, vals: a.vals, expr: a.expr, unit, how: f }); if (AT_ONCE.has(f) && list.length) { add(out, [world]); for (const a of list) { const fns = [...a.vals].filter((x) => x.kind === 'fn'); if (fns.length) { add(out, atOnce(fns, set([world]))); if (last) hands.push({ expr: a.expr, unit, call: n, near: c, at: f }); } else escape(a.vals); } } else add(out, call(own, set([o]), list, unit, n)); continue; }
      for (const m of own) if (m.kind === 'fn' || m.kind === 'class' || m.kind === 'resolver' || m === world) known = true;
      if (known) { add(out, call(own, set([o]), list, unit, n)); if (f === null ? !o.list : o.cls || o.fields.get(f)?.size) continue; }
      if (o.kind === 'fn' && (f === 'call' || f === 'apply' || f === 'bind')) {
        if (f === 'call' || f === 'bind' && list.length < 2) add(out, call(set([o]), list[0]?.vals ?? set(), f === 'call' ? less(list, 1) : [], unit, n)); else if (f === 'apply') add(out, call(set([o]), list[0]?.vals ?? set(), spread(list[1], unit, n), unit, n)); else { call(set([o]), list[0]?.vals ?? set(), less(list, 1), unit, n); escape([o]); escape(given()); out.add(world); } if (f === 'bind') out.add(o); continue;
      }
      if (f === 'next' && !known) { // one thing after the other
        const d = make(n, () => new Obj('obj', role, { node: n, unit })); add(d.field('value'), o.all); out.add(d); escape(given()); if (last) { reads.push({ objs: set([o]), f: null, unit }); stores.push({ objs: set([d]), f: 'value', vals: o.all, expr: { type: 'Part', of: c.object, objs: set([o]), f: null, unit }, unit, how: '=' }); for (const a of list) stores.push({ objs: set([o]), f: 'sent', vals: a.vals, expr: a.expr, unit, how: 'next' }); } continue;
      }
      // Something that every list, map or text can do. It can only concern what is in it, what it is given, and what that gives back. Nothing else can be meant: an
      // object that has no such thing cannot be the one that is called here.
      const gives = BUILT_IN[f]; if (!gives && f !== null) continue;
      const v = given(), fns = [...v].filter((x) => x.kind === 'fn'), back = atOnce(fns, add(set([...o.all, o]), v));
      if (gives === 'self' || /^(push|unshift|splice)$/.test(f)) { if (list.length) for (const a of list) save(set([o]), null, a.vals, a.expr, unit, f); else if (last) stores.push({ objs: set([o]), f: null, vals: set(), expr: { type: 'Nothing' }, unit, how: f }); }
      if (/^(pop|shift|sort|reverse|splice|delete|clear|copyWithin)$/.test(f) && last) stores.push({ objs: set([o]), f: null, vals: set(), expr: { type: 'Nothing' }, unit, how: f });
      if (last) reads.push({ objs: set([o]), f: null, unit });
      if (gives === 'self') out.add(o); if (gives !== 'plain') { add(out, o.all); if (/^reduce/.test(f) || gives === 'list') add(out, back); if (/^reduce/.test(f)) add(out, v); }
      if (gives === 'list' || f === null) { const d = make(n, () => new Obj('obj', role, { node: n, unit, list: true })); add(d.all, o.all); add(d.all, back); for (const x of back) add(d.all, x.all ?? []); add(d.all, v); if (/^(concat|flat|flatMap)$/.test(f)) add(d.all, deepen(d.all)); out.add(d); }
    }
    if (!objs.size && list.length) for (const a of list) { const fns = [...a.vals].filter((x) => x.kind === 'fn'); if (fns.length) { add(out, atOnce(fns, set())); if (!AT_ONCE.has(f) && last) hands.push({ expr: a.expr, unit, call: n }); if (!AT_ONCE.has(f)) escape(fns); } }
    return out;
  }
  for (const a of roles) for (const b of roles) if (a !== b) make(`message ${a.role} ${b.role}`, () => new Obj('obj', b.role, { event: true }));
  const round = () => { seen.clear(); for (const r of roles) { role = r.role; symbols = r.prog.globals.has('Symbol'); for (const x of r.prog.ast.body) ev(x, r.prog.top);
    for (const o of everything()) if (o.kind === 'port' && o.role === role) { const e = made.get(`message ${o.to} ${role}`); for (const f of [...(o.fields.get('onmessage') ?? [])]) if (f.kind === 'fn') { enter(f, set([o]), [{ vals: set([e ?? world]), expr: { type: 'Message', from: o.to, to: role } }], null, null); } } } spreadOut(); };
  for (let i = 0; ; i++) { changed = false; round(); if (!changed) break; if (i > 200) throw new Error('midair: the program could not be followed to its end'); }
  const tidy = (l, f) => { const push = l.push.bind(l); l.push = (x) => { x.at = here; if (x[f]) x[f] = few(x[f]); return push(x); }; }; tidy(stores, 'objs'); tidy(reads, 'objs');
  last = true; changed = false; round(); if (changed) { last = true; for (const l of [calls, stores, hands, sends, reads, throws]) l.length = 0; args.clear(); settled.clear(); round(); }
  return { world, held, ret, self, objs: [...made.values()], calls, stores, hands, sends, reads, args, settled, rets, pts, throws, gens, outside };
}
export { key, propKey, globalName };
function globalName(n) { return n.type === 'Identifier' && !n.ref ? n.name : null; }
