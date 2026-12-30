// Everything the shared follower (src/lang) wants to know about a TypeScript program: the program without its types,
// and what the type checker says about each place in that text. How it is written down is told in src/lang/types.js.
import ts from 'typescript';
import { SourceMap } from 'node:module';

const F = ts.TypeFlags, ANY = F.Any | F.Unknown;
const isFn = (n) => ts.isFunctionLike(n) && !!n.body, bare = (e) => { while (ts.isParenthesizedExpression(e)) e = e.expression; return e; };
const cast = (p) => ts.isParenthesizedExpression(p) || ts.isAsExpression(p) || ts.isSatisfiesExpression(p) || ts.isNonNullExpression(p) || ts.isTypeAssertionExpression(p);

/** A file as the JavaScript the compiler makes of it, and which part of it came from which part of the file. */
function lower(sf, name, options) {
  const o = ts.transpileModule(sf.text, { fileName: name, compilerOptions: { ...options, sourceMap: true } }), text = o.outputText.replace(/\/\/# sourceMappingURL.*\s*$/, ''), map = new SourceMap(JSON.parse(o.sourceMapText));
  const out = ts.createSourceFile('x.js', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JSX), lines = out.getLineStarts(), first = new Map();
  const at = (p) => { const l = out.getLineAndCharacterOfPosition(p), e = map.findEntry(l.line, l.character); return e?.originalLine === undefined || e.generatedLine !== l.line || e.generatedColumn !== l.character ? -1 : sf.getPositionOfLineAndCharacter(e.originalLine, e.originalColumn); };
  const put = (n) => { const k = n.getStart(sf) + ':' + n.end, l = first.get(k); if (l) l.push(n); else first.set(k, [n]); ts.forEachChild(n, put); }; put(sf);
  return { text, out, lines, from: (n) => { const l = first.get(at(n.getStart(out)) + ':' + at(n.end)); return l ? l.find((x) => x.kind === n.kind) ?? l[0] : null; } };
}

export class TypeTable {
  constructor(flow) { this.flow = flow; this.ad = flow.ad; this.c = flow.c; this.kinds = []; this.ids = new Map(); }
  add(x) { this.kinds.push(x); return this.kinds.length - 1; }
  /** A type as the shared follower wants it; null if there is nothing to say about it. */
  type(t) {
    if (!t) return null; if (this.ids.has(t)) return this.ids.get(t); const c = this.c, set = (i) => { this.ids.set(t, i); return i; };
    if (t.flags & ANY) return set(this.add({ any: 1 }));
    const k = this.flow.kind(t); if (k) { const en = this.flow.enumOf(t); return set(this.add({ k, ...(en ? { enum: en } : {}) })); }
    const n = c.getNonNullableType(t); if (n !== t) return set(this.type(n));
    if (t.isUnion()) { const l = t.types.map((x) => this.type(x)), s = [...new Set(l.flatMap((i) => (i === null ? [] : this.kinds[i].s ?? [])))]; if (s.length) return set(this.add({ s })); const i = l.find((x) => x !== null && !this.kinds[x].any && !this.kinds[x].k); return set(i ?? null); }
    if (!(t.flags & (F.Object | F.Intersection))) { if (t.flags & F.TypeParameter) { const b = c.getBaseConstraintOfType(t); return set(b && b !== t ? this.type(b) : null); } return set(null); }
    const x = {}, args = () => c.getTypeArguments(t), nm = t.symbol?.name, i = this.add(x); set(i);
    if (c.isTupleType(t)) { x.tuple = args().map((y) => this.type(y)); return i; } if (c.isArrayType(t) || /^(Readonly)?Set$/.test(nm)) { x.of = this.type(args()[0]); return i; }
    if (/^(Readonly)?Map$/.test(nm)) { x.map = this.type(args()[1]); return i; } if (nm === 'Promise') { x.p = this.type(args()[0]); return i; }
    if (c.getSignaturesOfType(t, ts.SignatureKind.Call).length) return i;
    const own = this.ad.typeShape(t), all = own && this.ad.shapeNodes.has(own) ? [own] : [...this.ad.bears(t)].filter((y) => this.ad.shapeNodes.has(y)); if (all.length) { x.s = all; return i; }
    if (this.ad.foreign(t)) return i; const ix = t.getStringIndexType(), ps = t.getProperties(); if (ix && !ps.length) { x.map = this.type(ix); return i; }
    if (ps.length && ps.length < 60) x.f = Object.fromEntries(ps.map((p) => [p.name, this.type(c.getTypeOfSymbol(p))])); return i;
  }
  fixed(o, is) { const i = this.type(this.flow.type(o)), T = { ...(i === null ? {} : this.kinds[i]), k: typeof is === 'string' ? 's' : 'n', is }, key = JSON.stringify(T); if (!this.ids.has(key)) this.ids.set(key, this.add(T)); return this.ids.get(key); }
  shapes() {
    const out = {}; for (const [id, n] of this.ad.shapeNodes) {
      const t = this.c.getTypeAtLocation(ts.isTypeLiteralNode(n) || ts.isObjectLiteralExpression(n) ? n : n.name ?? n), fs = out[id] = {}, own = ts.isClassLike(n) ? this.c.getDeclaredTypeOfSymbol(this.c.getSymbolAtLocation(n.name) ?? n.symbol) : t;
      for (const p of own.getProperties()) { if (p.flags & (ts.SymbolFlags.Method | ts.SymbolFlags.Accessor)) continue; const by = this.ad.propShape(p); fs[ts.isPrivateIdentifier(p.valueDeclaration?.name ?? n) ? p.valueDeclaration.name.text : p.name] = [by && this.ad.shapeNodes.has(by) ? by : id, this.type(this.c.getTypeOfSymbol(p))]; }
    } return out;
  }
  /** What a value is taken for at a place: what it is said to be, or what is expected there if nothing is known about it. */
  meant(n) {
    let x = n; while (cast(x.parent) && x.parent.expression === x) x = x.parent; const t = this.flow.type(x), lit = ts.isObjectLiteralExpression(n) || ts.isArrayLiteralExpression(n) || ts.isNewExpression(n) || ts.isJsxAttributes(n);
    if (!lit && !(t.flags & ANY)) return t; const want = ts.isExpression(x) || ts.isJsxAttributes(x) ? this.c.getContextualType(x) : null; if (!want || want.flags & (ANY | F.TypeParameter)) return t;
    if (t.flags & ANY) return want; const i = this.type(want), k = i === null ? null : this.kinds[i]; return k && (k.s || k.of !== undefined || k.map !== undefined || k.tuple) ? want : t;
  }
  /** Objects that something outside the program made. */
  source(n) {
    if (!ts.isCallExpression(n) && !ts.isIdentifier(n) && !ts.isPropertyAccessExpression(n) && !ts.isAwaitExpression(n)) return null; const s = this.flow.type(n);
    if (ts.isCallExpression(n)) { const a = n.arguments[0] && bare(n.arguments[0]); if (this.flow.callName(n) === 'JSON.parse' && a && ts.isCallExpression(a) && this.flow.callName(a) === 'JSON.stringify') return null; } // a copy
    if (s.flags & ANY) return ts.isCallExpression(n) ? this.flow.callName(n) : 'data without a type'; if (!ts.isCallExpression(n) || this.flow.callee(n) || this.flow.builtin(n)) return null;
    const has = (t) => this.ad.descShapes(this.ad.describe(t)).length, e = n.expression; return has(s) && !n.arguments.some((a) => has(this.flow.type(a))) && !(ts.isPropertyAccessExpression(e) && has(this.flow.type(e.expression))) ? this.flow.callName(n) : null;
  }
  file(m, options) {
    const { text, out, from } = lower(m.sf, m.file, options), r = { at: [], fns: [], vars: [], classes: [], calls: [], made: [], from: [], doors: [] }, doors = this.flow.doors, back = this.back.get(m.id) ?? new Map(); this.back.set(m.id, back);
    const span = (n) => [n.getStart(out), n.end];
    const v = (n) => {
      if (ts.isExpressionStatement(n) && from(n)?.kind === ts.SyntaxKind.EnumDeclaration) { r.made.push(span(n)); return; } ts.forEachChild(n, v); if (!(ts.isExpression(n) || ts.isIdentifier(n) || isFn(n) || ts.isBindingName(n) || ts.isClassLike(n))) return; const o = from(n); if (!o) return; const [a, b] = span(n);
      if (isFn(n) && ts.isFunctionLike(o)) { const k = this.ad.fns.get(o)?.key; if (k) for (const x of new Set([n.body, bare(n.body)])) r.fns.push([...span(x), k]); }
      if (ts.isClassLike(n)) { const k = this.ad.shapeKey(o); if (k && this.ad.shapeNodes.has(k)) r.classes.push([b, k]); return; }
      if (ts.isPropertyAccessExpression(n.parent) && n.parent.name === n || ts.isPropertyAssignment(n.parent) && n.parent.name === n) return;
      const p = o.parent, decl = ts.isIdentifier(o) && p.name === o && (ts.isVariableDeclaration(p) || ts.isParameter(p) || ts.isBindingElement(p));
      if (decl) { const l = this.flow.home(p); if (l && !(l.state && ts.isVariableDeclaration(p) && this.ad.isValue(p))) r.vars.push([a, { id: l.state ?? `${l.scope}.${l.name}`, at: l, T: this.type(this.flow.type(o)) }]); }
      if (!ts.isExpression(o) && !ts.isBindingName(o) && !ts.isJsxAttributes(o)) return; back.set(a + ':' + b, o); let inner = o; while (cast(inner)) inner = inner.expression; // `load() as Item` is the call as far as the text without types goes
      if (ts.isCallExpression(inner)) { const f = this.flow.callee(inner), k = f && this.ad.fns.get(f)?.key; if (k) r.calls.push([a, b, k]); }
      const en = ts.isPropertyAccessExpression(o) || ts.isElementAccessExpression(o) ? this.c.getSymbolAtLocation(ts.isPropertyAccessExpression(o) ? o.name : o.argumentExpression) : null, is = en?.flags & ts.SymbolFlags.EnumMember ? this.c.getConstantValue(en.valueDeclaration) : undefined, t = is === undefined ? this.type(this.meant(o)) : this.fixed(o, is); if (t !== null) r.at.push([a, b, t]);
      const s = t !== null && !this.kinds[t].k && this.source(inner); if (s) r.from.push([a, b, s]);
      for (const [way, l] of [['in', doors?.in], ['out', doors?.out]]) for (let y = o; l && y; y = cast(y.parent) && y.parent.expression === y ? y.parent : null) { const d = l.get(y); if (d) { r.doors.push([a, b, { id: d.id, way, type: d.type, m: d.m, ...(d.list ? { list: 1 } : {}) }]); break; } }
    };
    v(out); return { text, table: r };
  }
  /** The texts to follow, and the table that goes with them. Plain JavaScript stays as it is. */
  all(mods, options, plain) {
    this.back = new Map(); const files = {}, texts = []; for (const m of mods) if (plain.has(m.id)) texts.push({ id: m.id, text: /\.[cm]?js$/.test(m.file) ? m.sf.text.replace(/^#!.*/, '') : ts.transpileModule(m.sf.text, { fileName: m.file, compilerOptions: options }).outputText }); else { const { text, table } = this.file(m, options); texts.push({ id: m.id, text }); files[m.id] = table; }
    const shapes = this.shapes(); return { texts, types: { kinds: this.kinds, shapes, files } };
  }
}
