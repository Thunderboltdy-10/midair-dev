// Single values on their way to and from the places that keep them: a query parameter, a column
// of a row, a number in a text file. Each such spot is a "door". The facts treat a door like a
// stored value, so a change of meaning reaches it, and the code there is wrapped to convert.
import ts from 'typescript';
import { bare, isFn } from './store.js';

const K = ts.SyntaxKind;
const wrapper = (e) => ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isSatisfiesExpression(e) || ts.isNonNullExpression(e) || ts.isTypeAssertionExpression(e) || ts.isAwaitExpression(e);
const NUM = /^(Number|parseFloat|parseInt|BigInt|Number\.parse(Float|Int))$/;
const LIST = /^(json|text|split|trim\w*|slice|toString|at|find|findLast|filter|sort|toSorted|reverse|toReversed|concat|flat|values|pop|shift|toArray|replace\w*|match)$/;

export class Doors {
  constructor(flow, store, wire) {
    Object.assign(this, { flow, store, wire, ad: flow.ad, c: flow.c, in: new Map(), out: new Map(), text: [], blind: [], ids: new Map(), cache: new Map(), conv: new Map() });
    store.each((n) => { if (ts.isCallExpression(n) || ts.isTaggedTemplateExpression(n)) this.#leaving(n); });
    store.each((n) => this.#arriving(n));
  }
  #id(s) { const n = (this.ids.get(s) ?? 0) + 1; this.ids.set(s, n); return n > 1 ? `${s}#${n}` : s; }
  #outer(n) { while (wrapper(n.parent)) n = n.parent; return n; }
  #kind(n) { return this.flow.kind(this.flow.type(this.#outer(n))); }

  // ---- arriving -------------------------------------------------------------------------------

  /** The place a value was read from a moment ago, if nothing kept it in between. */
  near(e, depth = 0) {
    e = bare(e); if (!e || depth > 14) return null; if (depth === 0) this.env = []; if (this.env.length) return this.#near(e, (x) => this.near(x, depth + 1)); if (this.cache.has(e)) return this.cache.get(e);
    this.cache.set(e, null); const r = this.#near(e, (x) => this.near(x, depth + 1)); this.cache.set(e, r); return r;
  }
  #near(e, go) {
    if (ts.isTaggedTemplateExpression(e)) return this.store.of(e);
    if (ts.isCallExpression(e)) {
      const f = this.store.callee(e); if (f) { const r = this.store.returns(f); if (r.length !== 1) return null; if (this.env.some((x) => x.f === f) || this.env.length > 5) return go(r[0]); this.env.push({ f, call: e }); try { return go(r[0]); } finally { this.env.pop(); } }
      const nm = this.store.name(e), x = bare(e.expression); if (nm === 'JSON.parse' || this.store.binary(e) === 'deserialize' || /^(Object\.values|Array\.from|Promise\.resolve|String)$/.test(nm)) return e.arguments[0] ? go(e.arguments[0]) : null;
      return this.store.of(e) ?? (ts.isPropertyAccessExpression(x) && LIST.test(x.name.text) ? go(x.expression) : null);
    }
    if (ts.isPropertyAccessExpression(e)) { const d = this.c.getSymbolAtLocation(e.name)?.valueDeclaration; return go(e.expression) ?? (d ? this.store.place(d) : null); }
    if (ts.isElementAccessExpression(e)) return go(e.expression);
    if (ts.isBinaryExpression(e) && [K.QuestionQuestionToken, K.BarBarToken].includes(e.operatorToken.kind)) return go(e.left);
    if (!ts.isIdentifier(e) || !this.ad.isRef(e)) return null;
    let d = this.flow.decl(this.ad.sym(e)); if (!d || this.flow.set.has(d) || !ts.isParameter(d) && this.flow.loc(d)) return null;
    while (ts.isBindingElement(d)) d = d.parent.parent;
    if (ts.isVariableDeclaration(d)) { const h = this.ad.home(this.ad.real(this.ad.sym(e))); if (h?.module) return null; return ts.isForOfStatement(d.parent.parent) ? go(d.parent.parent.expression) : d.initializer ? go(d.initializer) : null; }
    if (!ts.isParameter(d)) return null;
    const f = d.parent, p = f.parent; if (ts.isNewExpression(p) && p.arguments?.includes(f) && !this.store.callee(p)) return this.store.of(p); // new Worker('jobs', async (job) => …)
    if (ts.isCallExpression(p) && p.arguments[0] === f && !this.store.callee(p)) { const x = bare(p.expression); return this.store.of(p) ?? (ts.isPropertyAccessExpression(x) && /^(map|forEach|filter|find|some|every|flatMap|then|reduce)$/.test(x.name.text) && f.parameters.indexOf(d) === (x.name.text === 'reduce' ? 1 : 0) ? go(x.expression) : null); }
    if (ts.isCallExpression(p) && p.arguments.includes(f)) return f.parameters.indexOf(d) > 0 || f.parameters.length === 1 ? this.store.of(p) : null; // (err, rows) => …
    const j = this.env.findLastIndex((x) => x.f === f), one = j >= 0 && this.env[j].call.arguments; if (one && one[f.parameters.indexOf(d)] && !one.some(ts.isSpreadElement)) { const was = this.env; this.env = was.slice(0, j); try { return go(one[f.parameters.indexOf(d)]); } finally { this.env = was; } }
    if (this.flow.valued.has(f) || f.modifiers?.some((m) => m.kind === K.ExportKeyword)) return null;
    const l = this.store.calls(f), i = f.parameters.indexOf(d); if (!l.length) return null; const s = new Set(l.map((c) => (c.arguments?.[i] ? go(c.arguments[i]) : null))); return s.size === 1 ? [...s][0] : null;
  }
  #arriving(n) {
    if (!ts.isExpression(n) || wrapper(n) || ts.isIdentifier(n) && !this.ad.isRef(n)) return;
    const p = n.parent, x = this.#outer(n).parent; if ((ts.isPropertyAccessExpression(x) || ts.isCallExpression(x)) && bare(x.expression) === n && !(this.#kind(n) === 'n') || ts.isPropertyAccessExpression(p) && p.name === n || ts.isBinaryExpression(p) && p.left === n && p.operatorToken.kind === K.EqualsToken) return;
    for (let y = p; y && !ts.isStatement(y) && !isFn(y); y = y.parent) if (this.in.has(y)) return; // a part of one that is a door already
    const call = ts.isCallExpression(n), num = call && NUM.test(this.store.name(n)) || ts.isPrefixUnaryExpression(n) && n.operator === K.PlusToken; let k = this.#kind(n), m = null;
    if (!k && !num && (ts.isPropertyAccessExpression(n) || ts.isElementAccessExpression(n)) && this.flow.type(n).flags & ts.TypeFlags.Any) { const t = this.c.getContextualType(this.#outer(n)); k = t && this.flow.kind(t); } // `price: job.data.price`, where only the price says what it is
    if (num) m = this.near(call ? n.arguments[0] : n.operand);
    else {
      if (!k || !(call || ts.isPropertyAccessExpression(n) || ts.isElementAccessExpression(n) || ts.isIdentifier(n))) return;
      if (call && !this.store.of(n) && !/^(at|pop|shift|find)$/.test(this.store.name(n).split('.').pop())) return;
      const s = ts.isIdentifier(n) ? null : this.flow.propSym(n), d = s && this.flow.decl(s), l = d && this.flow.loc(d); if (l?.at?.shape || l?.box) return; // whole objects are brought up to date by themselves
      if (ts.isIdentifier(n)) { const v = this.flow.decl(this.ad.sym(n)); if (!v || !ts.isBindingElement(v) && !ts.isParameter(v) && !(ts.isVariableDeclaration(v) && ts.isForOfStatement(v.parent.parent))) return; const b = ts.isBindingElement(v) && this.flow.bound(v), q = b && this.flow.loc(this.flow.decl(b)); if (q?.at?.shape) return; }
      if (k === 's' && (x.kind === K.ExpressionStatement || ts.isCallExpression(x) && (NUM.test(this.store.name(x)) || /^JSON\.parse$/.test(this.store.name(x))))) return;
      m = this.near(n); if (m && ts.isPropertyAccessExpression(n) && n.name.text === 'length' && this.store.std(this.flow.propSym(n)?.declarations?.[0])) return; // of a list or a text
    }
    if (!m) return; this.in.set(n, { id: this.#id(`${this.flow.where(n)}<${m}: ${this.flow.stable(n)}`), m, type: k ?? 'n' });
  }

  // ---- leaving ----------------------------------------------------------------------------------

  #leaving(n) {
    const m = this.store.of(n); if (!m) return; const by = ts.isCallExpression(n) ? this.store.name(n).split('.').pop() : 'text', at = this.flow.where(n);
    const args = ts.isCallExpression(n) ? [...n.arguments] : ts.isTemplateExpression(n.template) ? n.template.templateSpans.map((x) => x.expression) : [];
    if (/^(readFile|readFileSync|getItem|removeItem|open|openSync|unlink\w*|exists\w*|mkdir\w*|stat\w*|readdir\w*)$/.test(by)) return;
    this.words = null; const sql = ts.isTaggedTemplateExpression(n) ? n.template : args.find((a) => ts.isStringLiteralLike(bare(a)) || ts.isTemplateExpression(bare(a))), words = sql && bare(sql);
    if (words) { const t = ts.isTemplateExpression(words) ? [words.head.text, ...words.templateSpans.map((x) => x.literal.text)].join('?') : words.text; if (/\b(select|insert|update|delete|where|values|create|alter|drop|pragma)\b/i.test(t)) this.words = words; if (this.words) this.text.push({ id: this.#id(`${at}: ${by}`), m, t: t.replace(/\s+/g, ' ').trim() }); }
    args.forEach((a, i) => { const x = ts.isSpreadElement(a) ? a.expression : a; if (isFn(bare(x)) && this.store.services.has(m)) return this.store.returns(bare(x)).forEach((r, j) => this.#leaves(r, m, `${at}>${m}: ${by}(${i})=${j}`, 1)); // app.get('/items', () => items)
      if (isFn(bare(x)) || m === 'node:fs' && i === 0 || m === 'browser storage' && i === 0) return; this.#leaves(x, m, `${at}>${m}: ${by}(${i})`, 0); });
  }
  /** The arguments a helper puts into its text, if it does nothing else with them. Null if there is more to it. */
  #through(call, f, depth = 0) {
    const out = [], look = (e, s) => {
      const x = bare(e), n = x && !ts.isObjectLiteralExpression(x) && ts.isCallExpression(x) ? this.store.name(x) : ''; if (!x) return false; if (this.#constant(x)) return true;
      if (/^(String|JSON\.stringify)$/.test(n) && x.arguments[0]) return look(x.arguments[0], s);
      if (n) { const g = this.store.callee(x), l = g && depth < 5 ? this.#through(x, g, depth + 1) : null; return !!l && l.every(([y, t]) => look(y, s + t)); }
      if (ts.isTemplateExpression(x)) return x.templateSpans.every((y, i) => look(y.expression, `${s}$${i}`));
      if (ts.isBinaryExpression(x) && x.operatorToken.kind === K.PlusToken) return look(x.left, s + 'l') && look(x.right, s + 'r');
      if (ts.isArrayLiteralExpression(x)) return x.elements.every((y, i) => look(ts.isSpreadElement(y) ? y.expression : y, `${s}[${i}]`));
      if (ts.isObjectLiteralExpression(x)) return x.properties.every((p) => (ts.isPropertyAssignment(p) ? look(p.initializer, `${s}.${p.name.getText()}`) : ts.isShorthandPropertyAssignment(p) && look(p.name, `${s}.${p.name.text}`)));
      const d = ts.isIdentifier(x) && this.flow.target(x); if (!d || !ts.isParameter(d) || d.parent !== f || d.dotDotDotToken || d.initializer || !this.#once(d)) return false;
      const a = call.arguments[f.parameters.indexOf(d)]; if (!a || call.arguments.some(ts.isSpreadElement)) return !a; out.push([a, s]); return true;
    };
    const r = this.store.returns(f); return r.length === 1 && look(r[0], '') ? out : null;
  }
  #constant(x) { return ts.isStringLiteralLike(x) || ts.isNumericLiteral(x) || [K.NullKeyword, K.TrueKeyword, K.FalseKeyword].includes(x.kind); }
  /** Stored values an expression is made of. Null if the code does not say. */
  #made(e, out = new Set(), depth = 0) {
    let ok = depth < 12; const v = (n) => {
      if (!ok || ts.isTypeNode(n)) return; if (this.wire.describe(this.flow.type(n)) && (ts.isIdentifier(n) || ts.isPropertyAccessExpression(n)) && !ts.isPropertyAccessExpression(n.parent)) { ok = false; return; }
      const s = ts.isPropertyAccessExpression(n) || ts.isElementAccessExpression(n) ? this.flow.propSym(n) : null, l = s && this.flow.loc(this.flow.decl(s)); if (l) { out.add(l.id); return; }
      if (ts.isIdentifier(n) && this.ad.isRef(n)) { const d = this.flow.target(n), m = d && this.flow.loc(d); if (m) { out.add(m.id); if (ts.isVariableDeclaration(d) && d.initializer) ok &&= !!this.#made(d.initializer, out, depth + 1); return; } if (d && ts.isParameter(d) && this.flow.kind(this.flow.type(n)) && !isFn(d.parent.parent) && !ts.isCallExpression(d.parent.parent)) { ok = false; return; } if (d && ts.isVariableDeclaration(d) && d.initializer) ok &&= !!this.#made(d.initializer, out, depth + 1); }
      ts.forEachChild(n, v);
    }; v(e); return ok ? out : null;
  }
  #once(d) { const s = d.name && ts.isIdentifier(d.name) && this.c.getSymbolAtLocation(d.name); return !!s && this.store.uses(s).length === 1 && !this.flow.set.has(d); }
  #leaves(e, m, id, depth) {
    const x = bare(e), go = (y, s = '') => this.#leaves(y, m, id + s, depth + 1); if (!x || depth > 12 || x.kind === K.NullKeyword) return;
    const k = this.flow.kind(this.flow.type(x)), put = (type, list) => { if (!this.out.has(x)) this.out.set(x, { id: this.#id(id), m, type, ...(list ? { list: 1 } : {}) }); };
    if (ts.isConditionalExpression(x)) { go(x.whenTrue, '?'); return go(x.whenFalse, ':'); }
    if (ts.isBinaryExpression(x) && [K.QuestionQuestionToken, K.BarBarToken].includes(x.operatorToken.kind) && k !== 'b') { go(x.left); return go(x.right, '|'); }
    if (k === 'n' || k === 'b') return put(k); if (ts.isStringLiteralLike(x) && (depth > 0 && !/[\].]\w*$|\]$/.test(id) || x === this.words)) return; // glue
    if (ts.isTemplateExpression(x)) return x.templateSpans.forEach((s, i) => go(s.expression, `$${i}`));
    if (ts.isBinaryExpression(x) && k === 's') { go(x.left, 'l'); return go(x.right, 'r'); }
    if (ts.isArrayLiteralExpression(x)) return x.elements.forEach((y, i) => go(ts.isSpreadElement(y) ? y.expression : y, `[${i}]`));
    if (ts.isObjectLiteralExpression(x)) return x.properties.forEach((p) => { const v = ts.isPropertyAssignment(p) ? p.initializer : ts.isShorthandPropertyAssignment(p) ? p.name : null; if (v && !this.wire.describe(this.flow.type(v))) go(v, `.${p.name.getText()}`); });
    if (ts.isCallExpression(x)) {
      const nm = this.store.name(x), last = nm.split('.').pop(), y = bare(x.expression), me = ts.isPropertyAccessExpression(y) ? y.expression : null, f = this.store.callee(x);
      if (f) { const l = this.store.calls(f).length > 1 && k === 's' ? this.#through(x, f) : null; if (l) return l.forEach(([y, s]) => { if (!this.wire.describe(this.flow.type(y))) go(y, s); }); if (this.store.calls(f).length === 1) return this.store.returns(f).forEach((r, i) => go(r, `=${i}`)); if (k !== 's') return;
        for (const a of x.arguments) { const of = this.#constant(bare(a)) ? new Set() : this.#made(a); if (!of || of.size) this.blind.push({ id: this.#id(id), m, unit: this.flow.where(x), what: x.getText().replace(/\s+/g, ' ').slice(0, 40), ...(of ? { of: [...of].sort() } : {}) }); }
        return put('s'); }
      if (nm === 'String' || nm === 'JSON.stringify' || this.store.binary(x) === 'serialize') return x.arguments[0] && !this.wire.describe(this.flow.type(x.arguments[0])) ? go(x.arguments[0]) : undefined;
      if (me && /^(toFixed|toString|toLocaleString|join|filter|slice|sort|toSorted|flat|trim|concat)$/.test(last)) return go(me);
      if (me && /^(map|flatMap)$/.test(last) && x.arguments[0] && isFn(x.arguments[0])) return this.store.returns(x.arguments[0]).forEach((r, i) => go(r, `*${i}`));
      return;
    }
    if (ts.isIdentifier(x)) { const d = this.flow.target(x); if (d && ts.isVariableDeclaration(d) && d.initializer && !(k === 's' && this.flow.loc(d)) && this.#once(d)) return go(d.initializer); }
    // `put(text)`, where put saves what it is given: look at what the callers give.
    if (ts.isIdentifier(x)) { const d = this.flow.target(x); if (d && ts.isParameter(d) && !d.dotDotDotToken && !d.initializer && this.#once(d)) { const f = d.parent, i = f.parameters.indexOf(d), l = this.store.calls(f), open = this.flow.valued.has(f) || !l.length, given = l.filter((c) => c.arguments?.length > i || c.arguments?.some(ts.isSpreadElement)); if (!open && given.every((c) => !c.arguments.slice(0, i + 1).some(ts.isSpreadElement))) return given.forEach((c, j) => this.#leaves(c.arguments[i], m, `${id}@${this.flow.where(c)}${j ? `(${j})` : ''}`, depth + 1)); } }
    if (k === 's') return put('s'); const i = this.flow.inner(this.flow.type(x)), t = i && this.flow.kind(i); if (t) return put(t, true);
    const loose = (y) => !!y && !!(y.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.TypeParameter)); if (loose(this.flow.type(x)) || loose(i)) this.blind.push({ id: this.#id(id), m, unit: this.flow.where(x), what: x.getText().replace(/\s+/g, ' ').slice(0, 40) });
  }

  // ---- the result ------------------------------------------------------------------------------

  map() { const o = {}; for (const [n, x] of [...this.in].map((y) => [...y, 'in']).concat([...this.out].map((y) => [...y, 'out'])).map(([n, x, way]) => [n, { ...x, way }])) o[x.id] = { m: x.m, way: x.way, unit: this.flow.where(n) }; return { doors: o, text: this.text, ...(this.blind.length ? { blind: this.blind } : {}) }; }
  /** How the code at each door converts: old form to new for what arrives, back again for what leaves. */
  settle(convs) { this.conv = new Map(); for (const [l, way] of [[this.in, 0], [this.out, 1]]) for (const [n, x] of l) if (convs[x.id]) this.conv.set(n, { g: convs[x.id], way }); }
  wrap(n, text) { const { g, way } = this.conv.get(n); return g.map ? `$r.wire.code(${text},${JSON.stringify(way ? g.map.map(([a, b]) => [b, a]) : g.map)})` : `$r.wire.num(${text},${g.k},${g.c},${way ? 2 : g.round ? 1 : 0})`; }
}
