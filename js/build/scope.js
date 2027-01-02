// Reads built JavaScript and finds out which name means which variable, and which function holds which variables of the ones around it.
import { parse } from 'acorn';

export class Var {
  constructor(name, unit, kind, scope) { Object.assign(this, { name, unit, kind, scope, inner: false, decl: null }); } // inner: a function inside the one it belongs to uses it
}
/** A piece of code that runs as one: a function, or everything at the top of a file. */
export class Unit {
  constructor(node, up) { Object.assign(this, { node, up, name: null, kids: [], vars: [], holds: new Set(), async: !!node.async, generator: !!node.generator, arrow: node.type === 'ArrowFunctionExpression', args: false, self: false, fixed: null }); }
  get top() { return !this.up; }
}
const isFn = (n) => n.type === 'FunctionDeclaration' || n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression';
const skip = new Set(['type', 'start', 'end', 'loc', 'range', 'raw', 'unit', 'scope', 'ref', 'parent', 'sourceType']);
/** The nodes inside a node, in the order of the text. */
const kids = new WeakMap();
export const inside = (n) => { let l = kids.get(n); if (l) return l; l = []; for (const k in n) { if (skip.has(k)) continue; const v = n[k]; if (Array.isArray(v)) { for (const x of v) if (x && typeof x.type === 'string') l.push(x); } else if (v && typeof v.type === 'string') l.push(v); } kids.set(n, l); return l; };

/** The name of a field where it is written there, and otherwise null. */
export const key = (n) => n.computed ? (n.property.type === 'Literal' ? String(n.property.value) : null) : n.property.name ?? n.property.value;
/** Names in a pattern such as `{ a, b: [c] }`. */
export function* names(p) {
  if (!p) return; if (p.type === 'Identifier') yield p; else if (p.type === 'ObjectPattern') for (const x of p.properties) yield* names(x.type === 'RestElement' ? x.argument : x.value);
  else if (p.type === 'ArrayPattern') for (const x of p.elements) yield* names(x); else if (p.type === 'AssignmentPattern') yield* names(p.left); else if (p.type === 'RestElement') yield* names(p.argument);
}

export function read(text, file = 'app.js') {
  const tokens = []; const ast = parse(text, { ecmaVersion: 'latest', sourceType: 'module', allowReturnOutsideFunction: true, allowHashBang: true, onToken: tokens });
  const up = [ast]; for (let n; (n = up.pop());) for (const x of inside(n)) { x.parent = n; up.push(x); }
  const top = new Unit(ast, null), units = [top], globals = new Set(), dynamic = [];
  const scope = (up, unit, fn) => ({ up, unit, fn, has: new Map() });
  const put = (s, name, kind, decl) => { let v = s.has.get(name); if (!v) { v = new Var(name, s.unit, kind, s); v.decl = decl; s.has.set(name, v); s.unit.vars.push(v); } return v; };
  const fnScope = (s) => { while (!s.fn) s = s.up; return s; };
  // First everything that is declared, so that a name can be used above the place where it is declared.
  const declare = (n, s) => {
    if (!n) return;
    if (n.type === 'VariableDeclaration') for (const d of n.declarations) for (const id of names(d.id)) put(n.kind === 'var' ? fnScope(s) : s, id.name, n.kind, d);
    else if (n.type === 'FunctionDeclaration' && n.id) put(s, n.id.name, 'function', n); else if (n.type === 'ClassDeclaration' && n.id) put(s, n.id.name, 'class', n);
    else if (n.type === 'ImportDeclaration') for (const x of n.specifiers) put(s, x.local.name, 'import', x); else if (n.type.startsWith('Export') && n.declaration && n.declaration.type !== 'Identifier') declare(n.declaration, s);
  };
  const vars = (n, s) => { if (isFn(n) || n.type.startsWith('Class')) return; if (n.type === 'VariableDeclaration' && n.kind === 'var') declare(n, s); for (const x of inside(n)) vars(x, s); };
  const use = (id, s, unit) => {
    for (let t = s; t; t = t.up) { const v = t.has.get(id.name); if (v) { id.ref = v; if (v.unit !== unit) { v.inner = true; for (let u = unit; u !== v.unit; u = u.up) u.holds.add(v); } return; } }
    if (id.name === 'arguments' && !unit.top) { let u = unit; while (u.arrow && u.up) u = u.up; u.args = true; if (u !== unit) unit.fixed ??= 'uses the arguments of the function around it'; return; } globals.add(id.name);
  };
  const body = (list, s, unit) => { for (const x of list) declare(x, s); for (const x of list) walk(x, s, unit); };
  const pattern = (p, s, unit) => { if (!p) return; if (p.type === 'Identifier') use(p, s, unit); else if (p.type === 'AssignmentPattern') { pattern(p.left, s, unit); walk(p.right, s, unit); } else if (p.type === 'ObjectPattern') for (const x of p.properties) { if (x.type === 'RestElement') pattern(x.argument, s, unit); else { if (x.computed) walk(x.key, s, unit); pattern(x.value, s, unit); } } else if (p.type === 'ArrayPattern') for (const x of p.elements) pattern(x, s, unit); else if (p.type === 'RestElement') pattern(p.argument, s, unit); else walk(p, s, unit); };
  const fn = (n, s, up) => {
    const u = new Unit(n, up); n.unit = u; up.kids.push(u); units.push(u); let o = s;
    if (n.type === 'FunctionExpression' && n.id) { o = scope(s, u, false); put(o, n.id.name, 'self', n); n.id.ref = o.has.get(n.id.name); }
    const t = scope(o, u, true); u.params = n.params.map((p) => [...names(p)].map((id) => put(t, id.name, 'param', n))); for (const p of n.params) pattern(p, t, u);
    if (n.body.type === 'BlockStatement') { vars(n.body, t); body(n.body.body, t, u); } else walk(n.body, t, u);
  };
  const walk = (n, s, unit) => {
    if (!n) return; n.scope = s;
    switch (n.type) {
      case 'Identifier': return use(n, s, unit);
      case 'FunctionDeclaration': if (n.id) use(n.id, s, unit); return fn(n, s, unit);
      case 'FunctionExpression': case 'ArrowFunctionExpression': return fn(n, s, unit);
      case 'ClassDeclaration': case 'ClassExpression': { let t = s; if (n.id) { if (n.type === 'ClassExpression') { t = scope(s, unit, false); put(t, n.id.name, 'class', n); } use(n.id, t, unit); } walk(n.superClass, s, unit); for (const m of n.body.body) { if (m.computed) walk(m.key, t, unit); if (m.type === 'StaticBlock') { unit.fixed ??= 'a static block'; body(m.body, scope(t, unit, true), unit); } else if (m.value) { if (m.type === 'PropertyDefinition') m.field = true; walk(m.value, t, unit); } } return; }
      case 'BlockStatement': return body(n.body, scope(s, unit, false), unit);
      case 'Program': return body(n.body, s, unit);
      case 'ForStatement': case 'ForInStatement': case 'ForOfStatement': { const t = scope(s, unit, false); declare(n.init ?? n.left, t); if (n.type === 'ForOfStatement' && n.await) unit.fixed ??= 'for await'; for (const k of ['init', 'left', 'test', 'update', 'right', 'body']) if (n[k]) { if (k === 'left' && n.left.type !== 'VariableDeclaration') pattern(n.left, t, unit); else walk(n[k], t, unit); } return; }
      case 'SwitchStatement': { walk(n.discriminant, s, unit); const t = scope(s, unit, false); for (const c of n.cases) for (const x of c.consequent) declare(x, t); for (const c of n.cases) { walk(c.test, t, unit); for (const x of c.consequent) walk(x, t, unit); } return; }
      case 'CatchClause': { const t = scope(s, unit, false); for (const id of names(n.param)) put(t, id.name, 'catch', n); if (n.param) pattern(n.param, t, unit); return walk(n.body, t, unit); }
      case 'VariableDeclaration': for (const d of n.declarations) { pattern(d.id, s, unit); walk(d.init, s, unit); } return;
      case 'AssignmentExpression': pattern(n.left, s, unit); return walk(n.right, s, unit);
      case 'MemberExpression': walk(n.object, s, unit); if (n.computed || n.property.type === 'PrivateIdentifier') walk(n.property, s, unit); return;
      case 'Property': case 'MethodDefinition': if (n.computed) walk(n.key, s, unit); return walk(n.value, s, unit);
      case 'LabeledStatement': return walk(n.body, s, unit); case 'BreakStatement': case 'ContinueStatement': return;
      case 'ImportDeclaration': return;
      case 'ExportNamedDeclaration': if (n.declaration) walk(n.declaration, s, unit); else if (!n.source) for (const x of n.specifiers) use(x.local, s, unit); return;
      case 'ExportDefaultDeclaration': return walk(n.declaration, s, unit);
      case 'ThisExpression': { let u = unit; while (u.arrow && u.up) { u.self = true; u = u.up; } return; }
      case 'Super': case 'MetaProperty': if (n.type === 'Super' || n.meta.name === 'new') unit.fixed ??= n.type === 'Super' ? 'super' : 'new.target'; return;
      case 'WithStatement': dynamic.push(n); break;
      case 'CallExpression': if (n.callee.type === 'Identifier' && /^(eval|Function)$/.test(n.callee.name)) dynamic.push(n); break; case 'NewExpression': if (n.callee.type === 'Identifier' && n.callee.name === 'Function') dynamic.push(n); break;
      case 'YieldExpression': break; case 'PrivateIdentifier': unit.fixed ??= 'a private name'; return; case 'AwaitExpression': if (unit.top) unit.fixed = 'waits at the top'; break;
    }
    for (const x of inside(n)) walk(x, s, unit);
  };
  const s = scope(null, top, true); vars(ast, s); walk(ast, s, top); top.scope = s;
  for (const u of units) if (u.generator) u.fixed ??= 'a generator';
  return { text, file, tokens, ast, top, units, globals, dynamic: dynamic.length > 0 };
}
