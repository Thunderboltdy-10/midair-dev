// Writes TypeScript types down as data, see core/types.js.
import ts from 'typescript';
const F = ts.TypeFlags, WORDS = [[F.Any, 'any'], [F.Unknown, 'unknown'], [F.String, 'string'], [F.Number, 'number'], [F.Boolean, 'boolean'], [F.BigInt, 'bigint'], [F.ESSymbolLike, 'symbol'], [F.Void, 'void'], [F.Undefined, 'undefined'], [F.Null, 'null'], [F.Never, 'never'], [F.NonPrimitive, 'object']];
const DEEP = 5;

/** Keys that are symbols carry a number that is different each time. */
export const keyName = (p) => (p.name.startsWith('__@') ? p.name.replace(/@\d+$/, '') : p.name);

export class Speller {
  constructor(ad) { this.ad = ad; this.c = ad.checker; this.memo = Array.from({ length: DEEP + 1 }, () => new Map()); this.on = new Map(); this.cut = Infinity; this.spent = 0; }
  text(t) { return { x: this.c.typeToString(t, undefined, ts.TypeFormatFlags.NoTruncation).slice(0, 400) }; }
  of(t, d = 0) {
    if (d > DEEP) return this.text(t);
    let r = this.memo[d].get(t); if (r !== undefined) return r;
    if (this.on.has(t)) { this.cut = Math.min(this.cut, this.on.get(t)); return this.text(t); }
    // What is written for a type inside itself depends on where one came in, so only the outermost answer is kept.
    const at = this.on.size, had = this.cut; this.cut = Infinity; this.on.set(t, at); r = this.#of(t, d); this.on.delete(t); if (this.cut >= at || this.spent++ > 2e4) this.memo[d].set(t, r); this.cut = Math.min(had, this.cut < at ? this.cut : Infinity); return r;
  }
  #sort(l) { const m = new Map(l.map((x) => [JSON.stringify(x), x])); return [...m.keys()].sort().map((k) => m.get(k)); }
  #enum(s) { const d = s?.declarations?.find(ts.isEnumDeclaration), m = d && this.ad.modOf.get(d.getSourceFile()); return d ? (m ? `${m.id}#${d.name.text}` : `lib:${d.name.text}`) : null; }
  #member(t) { const d = t.symbol?.valueDeclaration; return d && ts.isEnumMember(d) ? { e: this.#enum(this.c.getSymbolAtLocation(d.parent.name)), k: d.name.getText().replace(/^['"]|['"]$/g, ''), v: t.value ?? this.c.getConstantValue(d) ?? null } : null; }
  #of(t, d) {
    if (t.flags & F.EnumLike && !(t.flags & F.Union)) { const m = this.#member(t); return m ? { e: m.e, v: { [m.k]: m.v } } : 'number'; }
    for (const [f, w] of WORDS) if (t.flags & f) return w;
    if (t.flags & (F.StringLiteral | F.NumberLiteral)) return { l: t.value };
    if (t.flags & F.BooleanLiteral) return { l: t.intrinsicName === 'true' };
    if (t.flags & F.Union) {
      const enums = new Map(), rest = []; for (const x of t.types) { const m = x.flags & F.EnumLike && this.#member(x); if (m) enums.set(m.e, { ...enums.get(m.e), [m.k]: m.v }); else rest.push(this.of(x, d)); }
      let l = this.#sort([...rest.flatMap((x) => x.u ?? [x]), ...[...enums].map(([e, v]) => ({ e, v }))]);
      if (l.some((x) => x.l === true) && l.some((x) => x.l === false)) l = this.#sort([...l.filter((x) => typeof x.l !== 'boolean'), 'boolean']);
      return l.length === 1 ? l[0] : { u: l };
    }
    if (t.flags & F.Intersection && !t.aliasSymbol) return { n: this.#sort(t.types.map((x) => this.of(x, d + 1))) };
    if (t.flags & F.TypeParameter) return t.isThisType ? { p: 'this' } : { p: t.symbol?.name ?? 'T' };
    if (!(t.flags & (F.Object | F.Intersection))) return this.text(t);
    if (this.c.isTupleType(t)) return { t: this.c.getTypeArguments(t).map((x) => this.of(x, d + 1)) };
    if (this.c.isArrayType(t)) return { a: this.of(this.c.getTypeArguments(t)[0], d + 1) };
    // A name, if it has one that means something.
    for (const [s, args] of [[t.aliasSymbol, t.aliasTypeArguments], [t.symbol, (t.objectFlags & ts.ObjectFlags.Reference) ? this.c.getTypeArguments(t) : []]]) for (const x of s?.declarations ?? []) {
      const k = this.ad.shapeKey(x), named = ts.isInterfaceDeclaration(x) || ts.isClassLike(x) && !!x.name; if (ts.isTypeAliasDeclaration(x) && !ts.isTypeLiteralNode(x.type)) continue;
      if (ts.isClassLike(x) && !(t.objectFlags & (ts.ObjectFlags.ClassOrInterface | ts.ObjectFlags.Reference))) break; // the class itself, not something it made
      if (k || named) { const m = this.ad.modOf.get(x.getSourceFile()), g = (args ?? []).filter((a) => !a.isThisType).map((a) => this.of(a, d + 1)), n = s.declarations.reduce((c, y) => c + (y.typeParameters?.length ? 1 : 0), 0); return { r: k ?? (m ? `${m.id}#${x.name.text}` : `lib:${x.name.text}`), ...(n && g.length ? { g } : {}) }; }
    }
    if (t.flags & F.Intersection) return { n: this.#sort(t.types.map((x) => this.of(x, d + 1))) };
    const call = this.c.getSignaturesOfType(t, ts.SignatureKind.Call), props = this.c.getPropertiesOfType(t);
    if (call.length === 1 && !props.length) return this.call(call[0], d);
    if (call.length || this.c.getSignaturesOfType(t, ts.SignatureKind.Construct).length || props.length > 60) return this.text(t);
    const i = t.getStringIndexType() ?? t.getNumberIndexType(), o = {};
    for (const p of [...props].sort((x, y) => (keyName(x) < keyName(y) ? -1 : 1))) o[keyName(p)] = p.flags & ts.SymbolFlags.Optional ? [this.of(this.c.getTypeOfSymbol(p), d + 1), 1] : [this.of(this.c.getTypeOfSymbol(p), d + 1)];
    return { o, ...(i ? { i: this.of(i, d + 1) } : {}) };
  }
  call(s, d = 0) {
    const ps = s.parameters.map((p) => {
      const x = p.valueDeclaration, rest = !!(x && ts.isParameter(x) && x.dotDotDotToken); let t = this.c.getTypeOfSymbol(p); if (rest && this.c.isArrayType(t)) t = this.c.getTypeArguments(t)[0];
      const opt = !!(x && ts.isParameter(x) && (x.questionToken || x.initializer)); return [this.of(t, d + 1), ...(opt || rest ? [opt ? 1 : 0] : []), ...(rest ? [1] : [])];
    });
    return { f: ps, y: this.of(s.getReturnType(), d + 1) };
  }
}
