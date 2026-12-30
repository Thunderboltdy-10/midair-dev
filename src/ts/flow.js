// What the TypeScript checker knows about a program: which declaration a name means, what kind of value it holds, where it lives.
// How values move is found by the shared follower (src/lang/follow.js); only one question about that is answered here, because it is
// about swapping: can new objects always be told apart from old ones at run time?
import ts from 'typescript';
import { createHash } from 'node:crypto';
import { Doors } from './doors.js';

const K = ts.SyntaxKind, F = ts.TypeFlags;
const hash = (s) => createHash('sha256').update(s).digest('hex').slice(0, 12);
const wrapper = (e) => ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isSatisfiesExpression(e) || ts.isNonNullExpression(e) || ts.isTypeAssertionExpression(e) || ts.isAwaitExpression(e);
const unwrap = (e) => { while (e && wrapper(e)) e = e.expression; return e; };
const isFn = (n) => ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) || ts.isMethodDeclaration(n) || ts.isConstructorDeclaration(n) || ts.isAccessor(n);
const isAssign = (k) => k >= K.FirstAssignment && k <= K.LastAssignment;

export class Flow {
  constructor(ad) {
    this.ad = ad; this.c = ad.checker; this.byDecl = new Map(); this.byId = new Map(); this.uses = new Map(); this.valued = new Set(); this.set = new Set(); this.memo = {};
    for (const m of ad.mods) this.#index(m.sf);
    if (ad.wire) this.doors = new Doors(this, ad.wire.store, ad.wire); // values that are saved one by one
  }

  // ---- looking things up -------------------------------------------------------------

  /** The same questions are asked about the same code again and again. */
  #once(what, n, f) { const m = (this.memo[what] ??= new Map()); let r = m.get(n); if (r === undefined) m.set(n, r = f() ?? null); return r; }
  type(n) { return this.#once('type', n, () => this.c.getTypeAtLocation(n)); }
  decl(s) { s = this.ad.real(s); const d = s?.valueDeclaration ?? s?.declarations?.[0]; return d && this.ad.modOf.has(d.getSourceFile()) ? d : null; }
  kind(t) {
    if (!t) return null; t = this.c.getNonNullableType(t);
    const l = t.isUnion() ? t.types : [t]; if (!l.length) return null;
    const k = (f) => l.every((x) => x.flags & f);
    return k(F.NumberLike | F.BigIntLike) ? 'n' : k(F.StringLike) ? 's' : k(F.BooleanLike) ? 'b' : null;
  }
  /** What a list, map, set or record holds. Values on their way (promises) count as lists of one. */
  /** The enum these values belong to, if they all do. */
  enumOf(t) { t = t && this.c.getNonNullableType(t); if (!t || !(t.flags & (F.EnumLike | F.Union))) return null; const l = t.isUnion() ? t.types : [t]; if (!l.every((x) => x.flags & F.EnumLike)) return null; const y = this.ad.spell.of(t); return y.v ? y.e : null; }
  inner(t) { const i = this.inside(t); return i && this.#promise(i) ? this.c.getTypeArguments(i)[0] : i; }
  #promise(t) { return !!t && !!(t.flags & F.Object) && t.symbol?.name === 'Promise'; }
  inside(t) {
    if (!t) return null; if (this.#promise(t)) return t; t = this.c.getNonNullableType(t); if (!(t.flags & F.Object)) return null;
    if (this.c.isTupleType(t)) return null;
    if (this.c.isArrayType(t)) return this.c.getTypeArguments(t)[0];
    const nm = t.symbol?.name; if (/^(Readonly)?Set$/.test(nm)) return this.c.getTypeArguments(t)[0]; if (/^(Readonly)?Map$/.test(nm)) return this.c.getTypeArguments(t)[1];
    return t.getProperties().length ? null : t.getStringIndexType() ?? null;
  }
  propSym(n) {
    if (ts.isPropertyAccessExpression(n)) return this.c.getSymbolAtLocation(n.name);
    if (ts.isElementAccessExpression(n) && ts.isStringLiteralLike(n.argumentExpression)) return this.type(n.expression).getProperty(n.argumentExpression.text);
    return null;
  }
  /** The property a `const { price: x } = item` pattern takes its value from. */
  bound(b) { return ts.isObjectBindingPattern(b.parent) && !b.dotDotDotToken ? this.type(b.parent).getProperty((b.propertyName ?? b.name).getText()) : null; }
  target(n) { // the declaration an identifier or property stands for
    return this.#once('target', n, () => { if (ts.isIdentifier(n)) return this.ad.isRef(n) ? this.decl(this.ad.sym(n)) : null; const s = this.propSym(n); return s ? this.decl(s) : null; });
  }
  fnOf(n) { return this.#once('fnOf', n, () => this.#fnOf(n)); }
  #fnOf(n) { for (let x = n.parent; x; x = x.parent) if (isFn(x)) return x; return null; }
  where(n) { const f = this.fnOf(n); let x = f; while (x && !this.ad.fns.get(x)?.key) x = this.fnOf(x); return x ? this.ad.fns.get(x).key : this.ad.modOf.get(n.getSourceFile()).id; }
  /** The project function a call goes to. */
  callee(call) { return this.#once('callee', call, () => this.#callee(call)); }
  #callee(call) {
    const d = this.c.getResolvedSignature(call)?.declaration;
    if (d && isFn(d) && d.body && this.ad.modOf.has(d.getSourceFile())) return d;
    return null;
  }
  callName(call) { return this.#once('name', call, () => this.#callName(call)); }
  #callName(call) {
    const e = unwrap(call.expression), s = this.c.getSymbolAtLocation(ts.isPropertyAccessExpression(e) ? e.name : e);
    if (ts.isPropertyAccessExpression(e)) { const o = unwrap(e.expression); return ts.isIdentifier(o) && !this.decl(this.ad.sym(o)) ? `${o.text}.${e.name.text}` : e.name.text; }
    return s?.name ?? e.getText().slice(0, 40);
  }

  // ---- every use of every name ----------------------------------------------------------

  #index(sf) {
    const put = (m, k, v) => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]); };
    const v = (n) => {
      if (ts.isTypeNode(n) && !ts.isExpressionWithTypeArguments(n) || ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n)) return;
      if (ts.isIdentifier(n) && this.ad.isRef(n)) { const d = this.decl(this.ad.sym(n)); if (d) { put(this.uses, d, n); this.#mutation(n, d); if (this.#asValue(n)) this.valued.add(this.#fnDecl(d) ?? d); } }
      if (ts.isPropertyAccessExpression(n) || ts.isElementAccessExpression(n)) { const s = this.propSym(n), d = s && this.decl(s); if (d) { put(this.uses, d, n); this.#mutation(n, d); if (this.#asValue(n)) this.valued.add(this.#fnDecl(d) ?? d); } }
      if (ts.isBindingElement(n)) { const s = this.bound(n), d = s && this.decl(s); if (d) put(this.uses, d, n); }
      ts.forEachChild(n, v);
    };
    v(sf);
  }
  #asValue(n) { let x = n; while (wrapper(x.parent)) x = x.parent; const p = x.parent; return !((ts.isCallExpression(p) || ts.isNewExpression(p)) && p.expression === x || ts.isExportAssignment(p)); }
  #fnDecl(d) { if (isFn(d)) return d; if ((ts.isVariableDeclaration(d) || ts.isPropertyDeclaration(d) || ts.isPropertyAssignment(d)) && d.initializer) { const f = unwrap(d.initializer); if (isFn(f)) return f; } return null; }
  #mutation(n, d) {
    let x = n; while (wrapper(x.parent)) x = x.parent; const p = x.parent;
    if (ts.isBinaryExpression(p) && p.left === x && isAssign(p.operatorToken.kind) || (ts.isPrefixUnaryExpression(p) || ts.isPostfixUnaryExpression(p)) && [K.PlusPlusToken, K.MinusMinusToken].includes(p.operator)) this.set.add(d);
    if ((ts.isForOfStatement(p) || ts.isForInStatement(p)) && p.initializer === x) this.set.add(d);
  }

  builtin(call) { const d = this.c.getResolvedSignature(call)?.declaration; return !!d && this.ad.program.isSourceFileDefaultLibrary(d.getSourceFile()); }

  // ---- places where values live -----------------------------------------------------------

  /** The place behind a declaration, or null when it is a constant or just a name for something else. */
  loc(d) {
    if (!d) return null; if (this.byDecl.has(d)) return this.byDecl.get(d);
    this.byDecl.set(d, null); const l = this.#place(d); if (!l) return null;
    const had = this.byId.get(l.id); if (had) { this.byDecl.set(d, had); return had; }
    this.byDecl.set(d, l); this.byId.set(l.id, l); return l;
  }
  #place(d) {
    const nm = d.name && !ts.isObjectBindingPattern(d.name) && !ts.isArrayBindingPattern(d.name) ? d.name.getText() : null; if (!nm) return null;
    const mod = this.ad.modOf.get(d.getSourceFile()), t = this.type(d);
    let type = this.kind(t), box = false; if (!type) { type = this.kind(this.inner(t)); box = true; } if (!type) return null;
    const mk = (id, at) => ({ id: box ? id + '[]' : id, type, box, at: at && { ...at, ...(box ? { box: 1 } : {}) }, decl: d }), named = (h) => mk(h.state ?? `${h.scope}.${h.name}`, h);
    if (ts.isPropertySignature(d) || ts.isPropertyDeclaration(d) || ts.isPropertyAssignment(d) || ts.isShorthandPropertyAssignment(d) || ts.isParameter(d) && ts.isParameterPropertyDeclaration(d, d.parent)) {
      if (ts.isPropertyDeclaration(d) && d.modifiers?.some((m) => m.kind === K.StaticKeyword)) return mk(`${mod.id}#${d.parent.name?.text}.static ${nm}`, null);
      const key = this.ad.shapeKey(ts.isParameter(d) ? d.parent.parent : d.parent); return key && this.ad.shapeNodes.has(key) ? mk(`${key}.${nm}`, { shape: key, field: nm }) : null;
    }
    const h = this.home(d), once = !this.set.has(d);
    if (ts.isBindingElement(d) && once && (!h || this.bound(d)) || ts.isVariableDeclaration(d) && (h?.state && this.ad.isValue(d) || d.initializer && isFn(unwrap(d.initializer)))) return null;
    return ts.isBindingElement(d) || ts.isParameter(d) || ts.isVariableDeclaration(d) ? h ? named(h) : once ? null : mk(`${this.where(d)}~${nm}`, null) : null;
  }
  /** Module variables and variables that inner functions keep alive outlast the code that made them. */
  home(d) {
    const n = d.name && ts.isIdentifier(d.name) ? d.name : null; if (!n) return null;
    const s = this.c.getSymbolAtLocation(n), h = s && this.ad.home(s); if (!h) return null;
    if (h.module) return { state: `${h.module.id}#${n.text}` };
    const sc = this.ad.scopes.get(h.scope); return sc?.names.has(n.text) && sc.names.get(n.text).decl === d ? { scope: sc.id, name: n.text } : null;
  }
  /** Everything a function can give back. */
  #returns(f) { return this.#once('returns', f, () => this.#returned(f)); }
  #returned(f) {
    if (!f.body) return []; if (!ts.isBlock(f.body)) return [f.body];
    const out = [], v = (n) => { if (isFn(n) || ts.isClassLike(n)) return; if (ts.isReturnStatement(n) && n.expression) out.push(n.expression); ts.forEachChild(n, v); }; v(f.body); return out;
  }

  /** Source text with names of local variables taken out, so renaming them changes nothing. */
  stable(n) { return this.#once('stable', n, () => this.#stable(n)); }
  #stable(n) {
    const src = n.getSourceFile().text; let s = '', pos = n.getStart(), i = 0; const seen = new Map();
    const v = (x) => { if (ts.isIdentifier(x) && this.ad.isRef(x)) { const h = this.ad.home(this.ad.real(this.ad.sym(x))); if (h?.scope) { if (!seen.has(x.text)) seen.set(x.text, `$${i++}`); s += src.slice(pos, x.getStart()) + seen.get(x.text); pos = x.end; return; } } ts.forEachChild(x, v); };
    v(n); s = (s + src.slice(pos, n.end)).replace(/\s+/g, ' '); return s.length > 80 ? hash(s) : s;
  }

  // ---- old or new? ------------------------------------------------------------------------------

  /** Follow every way an object of these shapes can come into being. New ones have to be recognisable. */
  certify(keys, answers) {
    const fresh = new Map(), stamp = new Map(), problems = [], told = new Set();
    const need = (t) => [...new Set(this.ad.descShapes(this.ad.describe(this.ad.awaited(t))))].filter((k) => keys.has(k));
    const bad = (n, why) => { const u = this.where(n), id = u + why; if (!told.has(id)) { told.add(id); problems.push({ unit: u, why }); } };
    const short = (n) => { const s = n.getText().replace(/\s+/g, ' '); return s.length > 50 ? s.slice(0, 47) + '…' : s; }, name = (l) => l.map((k) => k.replace(/^.*#/, '')).join(', ');
    const HELP = 'Some fields changed their meaning, and nothing in the value says which meaning it has. Give the field a new name';
    const trace = (e, t, depth = 0, top = e) => {
      while (e && wrapper(e)) { if (this.ad.wire?.take.has(e)) return; e = e.expression; } // `take` marks what arrives
      const want = need(t), s = this.type(e), any = !!(s.flags & (F.Any | F.Unknown)), have = any ? [] : need(s), miss = want.filter((k) => !have.includes(k)); if (!miss.length) return;
      const fail = () => bad(e, `\`${short(e)}\` is used as ${name(miss)}, but midair cannot tell whether it was made before or after the update. ${HELP}, or say what it is under 'outside'`);
      if (depth > 12) return fail();
      if (this.ad.wire?.take.has(e) && !ts.isCallExpression(e)) return;
      if (e.kind === K.NullKeyword || ts.isIdentifier(e) && e.text === 'undefined') return;
      if (ts.isObjectLiteralExpression(e)) {
        const to = this.c.getNonNullableType(t), k = [...this.ad.bears(to)].filter((x) => miss.includes(x)); if (k.length) stamp.set(e, new Set([...(stamp.get(e) ?? []), ...k]));
        for (const p of e.properties) { const pt = p.name && !ts.isComputedPropertyName(p.name) && to.getProperty?.(p.name.getText()); const x = ts.isPropertyAssignment(p) ? p.initializer : ts.isShorthandPropertyAssignment(p) ? p.name : null; if (x && (pt || to.getStringIndexType())) trace(x, pt ? this.c.getTypeOfSymbol(pt) : to.getStringIndexType(), depth + 1); } return;
      }
      if (ts.isArrayLiteralExpression(e)) { const i = this.inside(this.c.getNonNullableType(t)); if (i) for (const x of e.elements) ts.isSpreadElement(x) ? trace(x.expression, t, depth + 1) : trace(x, i, depth + 1); return; }
      if (ts.isConditionalExpression(e)) { trace(e.whenTrue, t, depth + 1); trace(e.whenFalse, t, depth + 1); return; }
      if (ts.isBinaryExpression(e)) { trace(e.left, t, depth + 1); trace(e.right, t, depth + 1); return; }
      if (ts.isNewExpression(e) && !e.arguments?.length) return;
      if (ts.isIdentifier(e)) { const d = this.target(e); if (d && ts.isVariableDeclaration(d) && d.initializer && !this.set.has(d) && !this.home(d)) return trace(d.initializer, t, depth + 1); return fail(); }
      if (ts.isCallExpression(e)) {
        const f = this.callee(e); if (f) { for (const r of this.#returns(f)) trace(r, t, depth + 1); return; }
        if (this.ad.wire?.take.get(e)?.row) { fresh.set(e, t); return; }
        const nm = this.callName(e), says = answers[nm] ?? answers[nm.split('.').pop()]; if (says === 'kept') return;
        if (says === 'new' || nm === 'JSON.parse' || nm.split('.').pop() === 'json') { fresh.set(e, t); return; }
        if (nm === 'Array.from' && e.arguments[1] && isFn(e.arguments[1])) { const i = this.inside(this.c.getNonNullableType(t)); for (const r of this.#returns(e.arguments[1])) if (i) trace(r, i, depth + 1); return; }
        if (ts.isPropertyAccessExpression(e.expression) && e.expression.name.text === 'map' && e.arguments[0] && isFn(e.arguments[0]) && this.builtin(e)) { const i = this.inside(this.c.getNonNullableType(t)); for (const r of this.#returns(e.arguments[0])) if (i) trace(r, i, depth + 1); return; }
      }
      fail();
    };
    const v = (n) => {
      if (ts.isTypeNode(n) && !ts.isExpressionWithTypeArguments(n) || ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n)) return;
      if (ts.isAsExpression(n) || ts.isTypeAssertionExpression(n)) trace(n.expression, this.type(n));
      if (ts.isJsxOpeningLikeElement(n)) { const t = this.c.getContextualType(n.attributes), k = t ? [...this.ad.bears(t)].filter((x) => keys.has(x)) : []; if (k.length) bad(n, `<${n.tagName.getText()}> takes ${name(k)} as its props, and React copies those. ${HELP}, or pass the object as one prop`); }
      if (ts.isObjectLiteralExpression(n) && ts.isBinaryExpression(n.parent) && n.parent.left === n && need(this.type(n.parent.right)).length) bad(n, `\`${short(n.parent)}\` takes a value apart in a way midair cannot follow. Use const { … } = instead`);
      if (ts.isCallExpression(n) && !this.callee(n)) {
        const nm = this.callName(n), r = need(this.type(n)), e = n.expression, says = answers[nm] ?? answers[nm.split('.').pop()];
        if (nm === 'structuredClone' && r.length) fresh.set(n, this.type(n));
        else if (/^(Object\.)?(freeze|seal|preventExtensions)$/.test(nm) && r.length) bad(n, `it freezes ${name(r)}, so existing ones cannot be converted. ${HELP}`);
        else if (this.ad.wire?.take.get(n)?.row) fresh.set(n, this.type(n));
        else if (r.length && !this.builtin(n)) {
          const file = this.c.getResolvedSignature(n)?.declaration?.getSourceFile().fileName ?? '';
          if (says === 'new') fresh.set(n, this.type(n)); else if (says !== 'kept' && !/\/node_modules\/(@types\/)?react\//.test(file)) bad(n, `\`${short(n)}\` returns ${name(r)} from outside this project, and midair cannot tell whether they were made before or after the update. ${HELP}, or put outside: { ${JSON.stringify(nm)}: 'new' } (or 'kept') in the decisions file`);
        }
        if (ts.isPropertyAccessExpression(e) && ts.isObjectLiteralExpression(n)) return;
      }
      if (ts.isExpression(n) && !wrapper(n) && !ts.isObjectLiteralExpression(n) && !ts.isArrayLiteralExpression(n) || ts.isAwaitExpression(n)) {
        const p = n.parent, skip = ts.isPropertyAccessExpression(p) && p.expression === n || ts.isCallExpression(p) && p.expression === n || wrapper(p) || ts.isIdentifier(n) && !this.ad.isRef(n) || ts.isBinaryExpression(p) && p.left === n || ts.isExpressionStatement(p);
        if (!skip) { const t = this.c.getContextualType(n); if (t && need(t).length) trace(n, t); }
      } else if (ts.isObjectLiteralExpression(n) || ts.isArrayLiteralExpression(n)) { if (!wrapper(n.parent) || true) { const t = this.c.getContextualType(n); if (t && !(ts.isObjectLiteralExpression(n.parent) || ts.isArrayLiteralExpression(n.parent)) && need(t).length) trace(n, t); } }
      ts.forEachChild(n, v);
    };
    for (const m of this.ad.mods) v(m.sf);
    return { fresh, stamp, problems };
  }
}
