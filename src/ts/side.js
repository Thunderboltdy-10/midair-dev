// Old and new values side by side, for a change of meaning that no formula links.
//
//   again   the new code can work the value out from what the object still holds:
//           `{ reviews, score: rate(reviews) }` gives every old object its new score.
//   solo    a function handles the value of one object by itself and only shows or tests it:
//           `show(item)` can go on treating old items the old way.
//   loose   a function reads the value in any other way (totals, sorting, handing it on). There
//           old and new could be mixed, so old values cannot simply be kept.
//
// Everything here says no when in doubt. The planner then asks, or the release waits for a restart.
import ts from 'typescript';

const K = ts.SyntaxKind;
const wrapper = (e) => ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isSatisfiesExpression(e) || ts.isNonNullExpression(e) || ts.isTypeAssertionExpression(e);
const unwrap = (e) => { while (e && wrapper(e)) e = e.expression; return e; };
const outer = (n) => { while (wrapper(n.parent)) n = n.parent; return n; };
const isAssign = (k) => k >= K.FirstAssignment && k <= K.LastAssignment;
const isStep = (n) => (ts.isPrefixUnaryExpression(n) || ts.isPostfixUnaryExpression(n)) && (n.operator === K.PlusPlusToken || n.operator === K.MinusMinusToken);
const isAccess = (n) => ts.isPropertyAccessExpression(n) || ts.isElementAccessExpression(n);
const MATHS = new Set([K.PlusToken, K.MinusToken, K.AsteriskToken, K.SlashToken, K.PercentToken, K.AsteriskAsteriskToken]);
const TESTS = new Set([K.LessThanToken, K.GreaterThanToken, K.LessThanEqualsToken, K.GreaterThanEqualsToken, K.EqualsEqualsToken, K.EqualsEqualsEqualsToken, K.ExclamationEqualsToken, K.ExclamationEqualsEqualsToken]);
const EITHER = new Set([K.BarBarToken, K.AmpersandAmpersandToken, K.QuestionQuestionToken]);
const GLOBAL = /^(Number|String|Boolean|BigInt|parseInt|parseFloat|isNaN|isFinite|Number\.(isInteger|isFinite|isNaN|parseInt|parseFloat)|Math\.(?!random$)\w+|Array\.isArray)$/;
const CALM = new Set('at charAt charCodeAt codePointAt concat endsWith entries every filter find findIndex findLast findLastIndex flat flatMap get has includes indexOf join keys lastIndexOf map padEnd padStart reduce reduceRight repeat replace replaceAll slice some split startsWith substring test toFixed toLowerCase toPrecision toReversed toSorted toString toUpperCase trim trimEnd trimStart values with'.split(' '));
const MUTATES = new Set('add clear copyWithin delete fill pop push reverse set shift sort splice unshift'.split(' '));
const FRESH = new Set(['Map', 'Set', 'Array']);
const LABEL = /[^\s\d.,:;+-]/;

export class Side {
  constructor(ad) {
    this.ad = ad; this.flow = ad.flow; this.c = ad.checker; this.known = new Map(); this.sites = new Map();
    this.owner = new Map(); for (const [id, n] of ad.unitNodes) if (!this.owner.has(n)) this.owner.set(n, id);
    for (const id in ad.sites) this.sites.set(id, ad.sites[id]?.map(([file, from, to]) => { const n = ad.table.back.get(file)?.get(`${from}:${to}`); return n && outer(n); }) ?? []);
    this.recipes = new Map();
    for (const id of this.sites.keys()) { const r = this.#again(id, ad.facts[id]); if (r) this.recipes.set(id, r); }
    this.#solo();
  }
  /** What the planner needs to know about a recipe. */
  facts(id) { const r = this.recipes.get(id); return r && { needs: [...r.needs].sort(), values: [...r.values].sort(), fns: [...r.fns].sort() }; }
  /** `$o.score = rate($o.reviews)`, for the update file. */
  code(id, c) { const r = this.recipes.get(id); return this.ad.out(r.e, { ...c, root: null, fn: null, plain: true, sub: r.sub }); }

  // ---- working a value out again ---------------------------------------------------------

  #field(n) { const s = isAccess(n) ? this.flow.propSym(n) : null; return s ? s.name : null; }
  #sameBase(n, base) { // is this expression the object the value is stored in?
    n = unwrap(n); if (!base) return false;
    return base === 'this' ? n.kind === K.ThisKeyword : ts.isIdentifier(n) && this.flow.target(n) === base;
  }
  #base(n) { n = unwrap(n); if (n.kind === K.ThisKeyword) return 'this'; const d = ts.isIdentifier(n) ? this.flow.target(n) : null; return d && !this.flow.set.has(d) && (ts.isParameter(d) || ts.isVariableDeclaration(d)) ? d : null; }
  #again(id, l) {
    const sites = this.sites.get(id), shape = l.at.shape, fields = this.ad.shapes[shape]?.fields;
    if (!sites.length || !fields || l.outside || sites.includes(undefined)) return null;
    let first = null, text = null;
    for (const e of sites) {
      const x = { shape, fields, sub: new Map(), needs: new Set(), values: new Set(), fns: new Set(), own: new Set(), env: new Map(), base: null }, p = e.parent;
      if (ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p)) this.#siblings(p.parent, p, x);
      else if (ts.isBinaryExpression(p)) { const left = unwrap(p.left); if (!isAccess(left)) return null; x.base = this.#base(left.expression); if (!x.base) return null; const f = this.flow.fnOf(e); if (f && ts.isConstructorDeclaration(f) && x.base === 'this') this.#given(f, x); }
      else if (ts.isPropertyDeclaration(p)) x.base = 'this';
      else return null;
      if (!this.#ok(e, x) || !x.needs.size) return null;
      const t = this.#norm(e, x.sub); if (text !== null && t !== text) return null;
      text = t; first ??= { e, ...x };
    }
    for (const g of first.needs) if (!this.#steady(shape, g, sites)) return null;
    return first;
  }
  /** `{ reviews: list, score: rate(list) }`: what is `list` in here is `reviews` on the object. */
  #siblings(lit, skip, x) {
    for (const q of lit.properties) {
      if (q === skip || !q.name || ts.isComputedPropertyName(q.name) || !(q.name.getText() in x.fields)) continue;
      const v = ts.isPropertyAssignment(q) ? unwrap(q.initializer) : ts.isShorthandPropertyAssignment(q) ? q.name : null;
      const d = v && ts.isIdentifier(v) ? this.flow.target(v) : null; if (d && !this.flow.set.has(d) && this.#localTo(d)) x.env.set(d, q.name.getText());
    }
  }
  /** The same for a constructor: `this.reviews = list`. */
  #given(ctor, x) {
    for (const p of ctor.parameters) if (ts.isParameterPropertyDeclaration(p, ctor) && ts.isIdentifier(p.name) && !this.flow.set.has(p)) x.env.set(p, p.name.text);
    for (const st of ctor.body.statements) {
      const b = ts.isExpressionStatement(st) && ts.isBinaryExpression(st.expression) && st.expression.operatorToken.kind === K.EqualsToken ? st.expression : null; if (!b || !ts.isPropertyAccessExpression(b.left) || b.left.expression.kind !== K.ThisKeyword || !(b.left.name.text in x.fields)) continue;
      const v = unwrap(b.right), d = ts.isIdentifier(v) ? this.flow.target(v) : null; if (d && !this.flow.set.has(d) && this.#localTo(d)) x.env.set(d, b.left.name.text);
    }
  }
  #localTo(d) { return !this.ad.home(this.c.getSymbolAtLocation(d.name))?.module; }
  /** Was the field this is worked out from left alone since? Or worked out again after every change? */
  #steady(shape, g, sites) {
    const node = this.ad.shapeNodes.get(shape), s = node.name ? this.c.getTypeAtLocation(node.name).getProperty(g) ?? this.c.getDeclaredTypeOfSymbol(this.c.getSymbolAtLocation(node.name)).getProperty(g) : this.c.getTypeAtLocation(node).getProperty(g), d = s && this.flow.decl(s); if (!d) return false;
    for (const u of this.flow.uses.get(d) ?? []) {
      if (!isAccess(u)) continue; const x = outer(u), p = x.parent; let hit = ts.isBinaryExpression(p) && p.left === x && isAssign(p.operatorToken.kind) || isStep(p) || ts.isDeleteExpression(p);
      if (isAccess(p) && p.expression === x) { const y = outer(p), q = y.parent; if (ts.isPropertyAccessExpression(p) && MUTATES.has(p.name.text) && ts.isCallExpression(q) && q.expression === y || ts.isBinaryExpression(q) && q.left === y && isAssign(q.operatorToken.kind) || isStep(q) || ts.isDeleteExpression(q)) hit = true; }
      if (!hit) continue;
      const f = this.flow.fnOf(u); if (f && ts.isConstructorDeclaration(f) && unwrap(u.expression).kind === K.ThisKeyword && !(isAccess(p) && p.expression === x)) continue;
      if (!f || !sites.some((e) => this.flow.fnOf(e) === f && e.pos > u.pos && ts.isBinaryExpression(e.parent) && isAccess(unwrap(e.parent.left)) && unwrap(e.parent.left).expression.getText() === u.expression.getText())) return false;
    }
    return true;
  }
  /** Only what the object holds, constants, and functions that change nothing. */
  #ok(n, x) {
    if (ts.isTypeNode(n)) return true;
    const all = (l) => l.every((y) => this.#ok(y, x));
    if (wrapper(n)) return this.#ok(n.expression, x);
    if (ts.isLiteralExpression(n) || [K.TrueKeyword, K.FalseKeyword, K.NullKeyword].includes(n.kind)) return true;
    if (ts.isTemplateExpression(n)) return all(n.templateSpans.map((s) => s.expression));
    if (ts.isPrefixUnaryExpression(n) || ts.isPostfixUnaryExpression(n)) return !isStep(n) && this.#ok(n.operand, x);
    if (ts.isTypeOfExpression(n)) return this.#ok(n.expression, x);
    if (ts.isBinaryExpression(n)) return !isAssign(n.operatorToken.kind) && n.operatorToken.kind !== K.CommaToken && all([n.left, n.right]);
    if (ts.isConditionalExpression(n)) return all([n.condition, n.whenTrue, n.whenFalse]);
    if (ts.isArrayLiteralExpression(n)) return all(n.elements.map((e) => (ts.isSpreadElement(e) ? e.expression : e)));
    if (ts.isNewExpression(n)) return ts.isIdentifier(n.expression) && FRESH.has(n.expression.text) && !this.flow.target(n.expression) && all([...(n.arguments ?? [])]);
    if (ts.isArrowFunction(n)) {
      if (n.modifiers?.length || ts.isBlock(n.body) || !n.parameters.every((p) => ts.isIdentifier(p.name) && !p.initializer)) return false;
      n.parameters.forEach((p) => x.own.add(p)); return this.#ok(n.body, x);
    }
    if (ts.isIdentifier(n)) {
      if (n.text === 'undefined' || n.text === 'Infinity' || n.text === 'NaN') return true;
      const d = this.flow.target(n); if (!d) return false; if (x.own.has(d)) return true;
      const g = x.env.get(d); if (g !== undefined) { x.needs.add(g); x.sub.set(n, `$o[${JSON.stringify(g)}]`); return true; }
      const v = this.#constant(d, n); if (v) { x.values.add(v); return true; }
      if (ts.isVariableDeclaration(d) && d.initializer && !this.flow.set.has(d) && this.#localTo(d)) { if (!this.#ok(d.initializer, x)) return false; x.sub.set(n, (c) => `(${this.ad.out(d.initializer, c)})`); (x.sub.at ??= new Map()).set(n, d.initializer); return true; }
      return false;
    }
    if (isAccess(n)) {
      if (n.name && ts.isPrivateIdentifier(n.name)) return false;
      const s = this.flow.propSym(n), d = s && this.flow.decl(s), g = this.#field(n);
      if (this.#sameBase(n.expression, x.base)) { if (!g || !(g in x.fields)) return false; x.needs.add(g); x.sub.set(n, `$o[${JSON.stringify(g)}]`); return true; }
      if (d && ts.isAccessor(d) || s && this.ad.propShape(s) === x.shape) return false;
      return this.#ok(n.expression, x) && (ts.isPropertyAccessExpression(n) || this.#ok(n.argumentExpression, x));
    }
    if (ts.isCallExpression(n)) return this.#call(n, x) && all([...n.arguments].map((a) => (ts.isSpreadElement(a) ? a.expression : a)));
    return false;
  }
  #call(n, x) {
    const f = this.flow.callee(n);
    if (f) { const k = this.ad.fns.get(f)?.key, u = this.ad.units[k]; if (!ts.isIdentifier(unwrap(n.expression)) || u?.kind !== 'function') return false; const r = this.pure(f); if (!r || r.shapes.has(x.shape)) return false; x.fns.add(k); r.fns.forEach((y) => x.fns.add(y)); r.values.forEach((y) => x.values.add(y)); return true; }
    if (GLOBAL.test(this.flow.callName(n)) && this.flow.builtin(n)) return true;
    const e = unwrap(n.expression); return ts.isPropertyAccessExpression(e) && CALM.has(e.name.text) && this.flow.builtin(n) && this.#ok(e.expression, x);
  }
  #constant(d, n) { if (!ts.isVariableDeclaration(d) || !this.ad.home(this.ad.real(this.ad.sym(n)))?.module || !this.ad.isValue(d)) return null; return this.ad.unitOf(this.ad.sym(n)); }
  #norm(n, sub) {
    if (sub.at?.has(n)) return `(${this.#norm(sub.at.get(n), sub)})`; if (sub.has(n)) return sub.get(n);
    if (wrapper(n)) return this.#norm(n.expression, sub);
    if (ts.isIdentifier(n) && this.ad.isRef(n)) { const u = this.ad.unitOf(this.ad.sym(n)); if (u) return u; }
    const src = n.getSourceFile().text; let s = '', pos = n.getStart();
    ts.forEachChild(n, (y) => { s += src.slice(pos, y.getStart()) + this.#norm(y, sub); pos = y.end; }); return (s + src.slice(pos, n.end)).replace(/\s+/g, ' ');
  }
  /** Does this function always give the same answer and change nothing? Then: what it relies on. */
  pure(f) {
    if (this.known.has(f)) return this.known.get(f);
    const r = { fns: new Set(), values: new Set(), shapes: new Set() }; this.known.set(f, r); // calling itself is fine
    const inside = (d) => { for (let y = d; y; y = y.parent) if (y === f) return true; return false; };
    const fresh = (n) => { n = unwrap(n); while (isAccess(n)) n = unwrap(n.expression); const d = ts.isIdentifier(n) ? this.flow.target(n) : null; if (!d || !inside(d) || !ts.isVariableDeclaration(d)) return false; const i = d.initializer && unwrap(d.initializer); return !!i && (ts.isArrayLiteralExpression(i) || ts.isObjectLiteralExpression(i) || ts.isNewExpression(i)); };
    const bad = (n) => {
      if (ts.isTypeNode(n)) return false;
      if (ts.isAwaitExpression(n) || ts.isYieldExpression(n) || ts.isThrowStatement(n) || ts.isDeleteExpression(n) || ts.isTaggedTemplateExpression(n) || ts.isClassLike(n) || n.kind === K.ThisKeyword || n.kind === K.SuperKeyword || ts.isPrivateIdentifier(n) || ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n)) return true;
      if (this.ad.endless(n)) return true;
      const t = ts.isBinaryExpression(n) && isAssign(n.operatorToken.kind) ? unwrap(n.left) : isStep(n) ? unwrap(n.operand) : null;
      if (t && !(ts.isIdentifier(t) ? this.flow.target(t) && inside(this.flow.target(t)) : isAccess(t) && fresh(t.expression))) return true;
      if (ts.isNewExpression(n) && !(ts.isIdentifier(n.expression) && FRESH.has(n.expression.text) && !this.flow.target(n.expression))) return true;
      if (ts.isCallExpression(n)) {
        const g = this.flow.callee(n), e = unwrap(n.expression);
        if (g) { const k = this.ad.fns.get(g)?.key; if (!ts.isIdentifier(e) || this.ad.units[k]?.kind !== 'function') return true; const s = this.pure(g); if (!s) return true; r.fns.add(k); for (const w of ['fns', 'values', 'shapes']) s[w].forEach((y) => r[w].add(y)); }
        else if (!this.flow.builtin(n)) return true;
        else if (!GLOBAL.test(this.flow.callName(n)) && !(ts.isPropertyAccessExpression(e) && (CALM.has(e.name.text) || MUTATES.has(e.name.text) && fresh(e.expression)))) return true;
        if (!g && ts.isIdentifier(e)) return [...n.arguments].some(bad); if (!g && ts.isPropertyAccessExpression(e) && GLOBAL.test(this.flow.callName(n))) return [...n.arguments].some(bad);
        if (g) return [...n.arguments].some(bad);
      }
      if (ts.isNewExpression(n)) return [...(n.arguments ?? [])].some(bad);
      if (isAccess(n)) { const s = this.flow.propSym(n), d = s && this.flow.decl(s), k = s && this.ad.propShape(s); if (d && ts.isAccessor(d)) return true; if (k) r.shapes.add(k); }
      if (ts.isBindingElement(n)) { const s = this.flow.bound(n), k = s && this.ad.propShape(s); if (k) r.shapes.add(k); }
      if (ts.isIdentifier(n) && this.ad.isRef(n) && !['undefined', 'Infinity', 'NaN'].includes(n.text)) { const d = this.flow.target(n); if (!d) return true; if (!inside(d)) { const v = this.#constant(d, n); if (!v) return true; r.values.add(v); } }
      return ts.forEachChild(n, (y) => bad(y) || undefined) ?? false;
    };
    const no = f.asteriskToken || f.modifiers?.some((m) => m.kind === K.AsyncKeyword) || !f.body || f.parameters.some((p) => bad(p)) || bad(f.body);
    if (no) { this.known.set(f, null); return null; } return r;
  }

  // ---- one object at a time --------------------------------------------------------------

  #unitOf(n) { for (let x = n; x; x = x.parent) if (this.owner.has(x)) return [this.owner.get(x), x]; return [null, null]; }
  #solo() {
    const seen = new Map(); // unit -> shape -> field -> arg | null
    const put = (id, k, f, arg) => { const u = seen.get(id) ?? seen.set(id, new Map()).get(id), s = u.get(k) ?? u.set(k, new Map()).get(k); s.set(f, s.has(f) && s.get(f) !== arg ? null : arg); };
    for (const [d, all] of this.flow.uses) {
      const l = this.flow.loc(d); if (!l?.at?.shape || l.box) continue;
      for (const n of all) {
        const [id, node] = this.#unitOf(n); if (!id) continue; const u = this.ad.units[id];
        if (u.kind === 'constructor' && isAccess(n) && unwrap(n.expression).kind === K.ThisKeyword) continue; // still being made
        put(id, l.at.shape, l.at.field, u.kind === 'function' || u.kind === 'method' ? this.#alone(n, node, l) : null);
      }
    }
    for (const [id, shapes] of seen) for (const [k, fields] of shapes) for (const [f, arg] of fields) {
      const u = this.ad.units[id];
      if (arg === null) ((u.loose ??= {})[k] ??= []).push(f);
      else { const s = (u.solo ??= {})[k] ??= {}; s[f] = arg; }
    }
    for (const u of Object.values(this.ad.units)) for (const k in u.shapes ?? {}) if (u.shapes[k].includes('*')) ((u.loose ??= {})[k] ??= []).push('*');
  }
  /** Which argument holds the object, if this use of its value stays between the two of them. */
  #alone(n, f, l) {
    f = ts.isVariableDeclaration(f) ? unwrap(f.initializer) : ts.isExportAssignment(f) ? unwrap(f.expression) : f;
    if (!f.parameters || f.asteriskToken || ts.isSetAccessor(f) || f.modifiers?.some((m) => m.kind === K.AsyncKeyword)) return null;
    for (let x = this.flow.fnOf(n); x !== f; x = this.flow.fnOf(x)) if (!x || !ts.isArrowFunction(x)) return null;
    let base = null, arg = null;
    if (ts.isBindingElement(n)) { const p = n.parent.parent; if (ts.isVariableDeclaration(p) && p.initializer) base = this.#base(p.initializer); else return null; } else base = this.#base(n.expression);
    const ps = f.parameters.filter((p) => p.name.getText() !== 'this');
    if (base === 'this') { if (!ts.isClassDeclaration(f.parent) || f.modifiers?.some((m) => m.kind === K.StaticKeyword)) return null; arg = 'this'; }
    else { arg = ps.indexOf(base); if (arg < 0 || base.initializer || base.dotDotDotToken || base.questionToken) return null; }
    // Another number comes from the caller, and callers are new: it may not mean what it used to.
    if (ps.some((p, i) => i !== arg && (p.dotDotDotToken || this.flow.kind(this.flow.type(p)) === 'n'))) return null;
    const x = { base, field: l.at.field };
    if (ts.isBindingElement(n)) return ts.isIdentifier(n.name) && !n.initializer && !this.flow.set.has(n) && (this.flow.uses.get(n) ?? []).every((u) => this.#ends(u, x)) ? arg : null;
    return this.#ends(n, x) ? arg : null;
  }
  /** Constants, and the other values of the same object. */
  #calm(e, x) {
    e = unwrap(e);
    if (ts.isLiteralExpression(e) || [K.TrueKeyword, K.FalseKeyword, K.NullKeyword].includes(e.kind) || ts.isIdentifier(e) && e.text === 'undefined') return true;
    if (isAccess(e)) return this.#sameBase(e.expression, x.base);
    if (ts.isIdentifier(e)) { const d = this.flow.target(e); return !!d && (!!this.#constant(d, e) || ts.isVariableDeclaration(d) && !!d.initializer && !this.flow.set.has(d) && this.#localTo(d) && this.#calm(d.initializer, x)); }
    if (ts.isPrefixUnaryExpression(e)) return !isStep(e) && this.#calm(e.operand, x);
    if (ts.isBinaryExpression(e)) return !isAssign(e.operatorToken.kind) && this.#calm(e.left, x) && this.#calm(e.right, x);
    if (ts.isTemplateExpression(e)) return e.templateSpans.every((s) => this.#calm(s.expression, x));
    if (ts.isCallExpression(e)) return GLOBAL.test(this.flow.callName(e)) && this.flow.builtin(e) && e.arguments.every((a) => this.#calm(a, x));
    return false;
  }
  /** Does the value end as something that explains itself: labelled text, or a yes or no? */
  #ends(n, x, depth = 0) {
    if (depth > 12) return false;
    for (let y = n; ;) {
      y = outer(y); const p = y.parent, labelled = (l) => l.some((s) => LABEL.test(s)), words = (e) => { const l = []; const v = (z) => { if (ts.isStringLiteralLike(z) || ts.isTemplateHead(z) || ts.isTemplateMiddleOrTemplateTail(z)) l.push(z.text); ts.forEachChild(z, v); }; v(e); return l; };
      if (ts.isTemplateSpan(p)) return labelled(words(p.parent));
      if (ts.isBinaryExpression(p)) {
        const k = p.operatorToken.kind, other = p.left === y ? p.right : p.left;
        if (k === K.PlusToken && this.flow.kind(this.flow.type(p)) === 's') { if (labelled(words(other))) return true; y = p; continue; }
        if (TESTS.has(k)) return this.#calm(other, x);
        if (MATHS.has(k) || EITHER.has(k)) { if (!this.#calm(other, x)) return false; y = p; continue; }
        if (isAssign(k)) return ts.isExpressionStatement(p.parent) && (p.left === y ? this.#calm(p.right, x) : isAccess(unwrap(p.left)) && this.#sameBase(unwrap(p.left).expression, x.base) && this.#field(unwrap(p.left)) === x.field);
        return false;
      }
      if (isStep(p)) return ts.isExpressionStatement(p.parent); if (ts.isPrefixUnaryExpression(p)) { if (p.operator === K.ExclamationToken) return true; y = p; continue; }
      if (ts.isConditionalExpression(p)) { if (p.condition === y) return true; y = p; continue; }
      if (ts.isIfStatement(p) || ts.isWhileStatement(p) || ts.isExpressionStatement(p) || ts.isSwitchStatement(p)) return true;
      if (ts.isCallExpression(p) && p.arguments.includes(y)) { const nm = this.flow.callName(p); if (/^console\./.test(nm)) return true; if (!GLOBAL.test(nm) || !this.flow.builtin(p) || ![...p.arguments].every((a) => a === y || this.#calm(a, x))) return false; if (this.flow.kind(this.flow.type(p)) === 'b') return true; y = p; continue; }
      if (ts.isPropertyAccessExpression(p) && p.expression === y) {
        const q = outer(p).parent; if (!ts.isCallExpression(q) || q.expression !== outer(p)) { if (p.name.text !== 'length') return false; y = p; continue; }
        if (!(CALM.has(p.name.text) || p.name.text === 'toLocaleString') || !this.flow.builtin(q) || !q.arguments.every((a) => this.#calm(a, x))) return false; if (this.flow.kind(this.flow.type(q)) === 'b') return true; y = q; continue;
      }
      if (ts.isVariableDeclaration(p) && ts.isIdentifier(p.name)) return !this.flow.set.has(p) && (this.flow.uses.get(p) ?? []).every((u) => this.#ends(u, x, depth + 1));
      return false; // returned, stored or handed on as it is
    }
  }
}
