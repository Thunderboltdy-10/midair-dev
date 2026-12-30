// Finds where data crosses the edge of the program: messages that arrive and become a known
// type, and known types that are turned into messages. The runtime half is runtime/wire.js.
import ts from 'typescript';
import { Store } from './store.js';

const K = ts.SyntaxKind, F = ts.TypeFlags;
const wrapper = (e) => ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isSatisfiesExpression(e) || ts.isNonNullExpression(e) || ts.isTypeAssertionExpression(e);
const unwrap = (e) => { while (e && wrapper(e)) e = e.expression; return e; };
const isFn = (n) => ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) || ts.isMethodDeclaration(n) || ts.isConstructorDeclaration(n) || ts.isAccessor(n);
const LOOSE = F.Any | F.Unknown, OPEN = LOOSE | F.Instantiable;
const SENDS = /^(json|send)$/, QUIET = /^(console\.|structuredClone$)/;

export class Wire {
  /** @param told answers about places nobody can judge from the code: { 'queue.add': 'sent' } */
  constructor(ad, { told = {}, own = false, stores = [], services = [] } = {}) {
    Object.assign(this, { ad, c: ad.checker, told, own, store: new Store(ad, stores, { own, services, told }) });
    this.at = {}; // type -> place -> { in, out, row }. '' is another program
    this.take = new Map(); this.give = new Map(); this.tell = new Map(); // node -> description
    this.names = {}; this.sends = new Set(); this.gets = new Set(); this.fields = {}; this.doubts = new Map(); this.bare = { sent: new Set(), got: new Set() };
    this.relays = new Set(); this.sites = new Map(); this.seen = new Map(); this.said = new Map(); this.held = new Map(); this.raws = new Map(); this.opens = new Map();
    const each = (kind, f) => { for (const m of ad.mods) for (const n of ad.nodes(m)[kind]) f(n); };
    each('calls', (n) => { const f = this.callee(n), l = f && this.sites.get(f); if (l) l.push(n); else if (f) this.sites.set(f, [n]); });
    each('calls', (n) => this.#leaving(n));
    for (const p of this.relays) this.#relay(p); // grows while it runs
    each('expr', (n) => { this.blind ||= this.#hides(n); });
    each('expr', (n) => this.#arriving(n));
    each('all', (n) => this.#raw(n));
    each('calls', (n) => { if (ts.isCallExpression(n) && !this.callee(n) && /(^JSON\.parse|\.json)$/.test(this.name(n)) && this.#loose(this.type(n)) && (!own || this.#origin(n).m && !this.store.services.has(this.#origin(n).m))) this.#trail(n, new Set()); });
    this.#close();
  }
  type(n) { return this.c.getTypeAtLocation(n); }
  sig(n) { return this.c.getResolvedSignature(n)?.declaration; }
  mine(d) { return !!d && this.ad.modOf.has(d.getSourceFile()); }
  callee(n) { const d = this.sig(n); return d && isFn(d) && d.body && this.mine(d) ? d : null; }
  lib(n) { const d = this.sig(n); return !d || this.ad.program.isSourceFileDefaultLibrary(d.getSourceFile()); }
  unit(n) { for (let x = n.parent; x; x = x.parent) { const k = this.ad.fns.get(x)?.key; if (k) return k; } return this.ad.modOf.get(n.getSourceFile()).id; }
  name(call) { const e = unwrap(call.expression); return ts.isPropertyAccessExpression(e) ? `${ts.isIdentifier(unwrap(e.expression)) ? unwrap(e.expression).text : '…'}.${e.name.text}` : e.getText().slice(0, 40); }
  doubt(id, x) { if (this.told[id] === undefined && !this.doubts.has(id)) this.doubts.set(id, { id, ...x }); }

  // ---- descriptions ----------------------------------------------------------------------

  #known(id) { const nm = id.replace(/^.*#/, ''); if ((this.names[nm] ??= id) !== id) this.doubt(`type ${nm}`, { kind: 'twins', names: [nm], where: [this.names[nm], id] }); return nm; }
  /** Where shared types sit inside a type that travels as JSON. Null if there are none. */
  describe(t, depth = 0, at) {
    if (!t || depth > 8) return null; const m = this.said.get(t) ?? this.said.set(t, new Map()).get(t), k = `${depth} ${at ?? ''}`;
    if (!m.has(k)) m.set(k, this.#describe(t, depth, at)); return m.get(k);
  }
  /** Only names can be shared with other programs, or found again next year. `make{}` means something in one version of one program. */
  #named(t) { return [...new Set([this.ad.typeShape(t), ...this.ad.bears(t)])].filter((k) => k && !/[{]}(~\d+)?$/.test(k)); }
  /** Is there a shared type anywhere in it? */
  holds(t) {
    if (this.held.has(t)) return this.held.get(t); let list = [t], r = false; const seen = new Set(list), c = this.c;
    for (let d = 0; d <= 8 && list.length && !r; d++) { const next = []; for (const x of list) {
      const add = (l) => l.forEach((y) => { if (y && !seen.has(y)) { seen.add(y); next.push(y); } }); if (x.isUnion()) { add(x.types); continue; } if (!(x.flags & (F.Object | F.Intersection))) continue;
      if (x.symbol?.name === 'Promise' || c.isTupleType(x) || c.isArrayType(x)) { add(c.getTypeArguments(x)); continue; }
      if (this.#named(x).length) { r = true; break; } if (this.ad.foreign(x)) continue;
      add([...x.getProperties().filter((p) => !(p.valueDeclaration && ts.isMethodDeclaration(p.valueDeclaration))).map((p) => c.getTypeOfSymbol(p)), x.getStringIndexType()]);
    } list = next; }
    this.held.set(t, r); return r;
  }
  #describe(t, depth, at) {
    if (t.isUnion()) return this.#union(t, depth, at);
    if (!(t.flags & (F.Object | F.Intersection))) return null;
    const c = this.c;
    if (t.symbol?.name === 'Promise') return this.describe(c.getTypeArguments(t)[0], depth, at);
    if (c.isTupleType(t)) { const f = {}; c.getTypeArguments(t).forEach((x, i) => { const d = this.describe(x, depth + 1, at); if (d) f[i] = d; }); return Object.keys(f).length ? { f } : null; }
    if (c.isArrayType(t)) { const d = this.describe(c.getTypeArguments(t)[0], depth + 1, at); return d && { a: d }; }
    const ids = this.#named(t);
    if (ids.length) return { s: ids.map((k) => this.#known(k)) };
    if (this.ad.foreign(t)) return null;
    const f = {};
    for (const p of t.getProperties()) { if (p.valueDeclaration && ts.isMethodDeclaration(p.valueDeclaration)) continue; const d = this.describe(c.getTypeOfSymbol(p), depth + 1, at); if (d) f[p.name] = d; }
    if (Object.keys(f).length) return { f };
    const i = this.describe(t.getStringIndexType(), depth + 1, at); return i && { i };
  }
  #union(t, depth, at) {
    const l = t.types.map((x) => [x, this.describe(x, depth, at)]).filter((x) => x[1]); if (!l.length) return null;
    const objs = t.types.filter((x) => x.flags & (F.Object | F.Intersection)), all = new Set(l.map((x) => JSON.stringify(x[1]))); if (all.size === 1 && objs.length === l.length) return l[0][1];
    const lists = objs.filter((x) => this.c.isArrayType(x)), single = objs.filter((x) => !this.c.isArrayType(x));
    if (lists.length && single.length) { const a = lists.map((x) => this.describe(x, depth, at)).find(Boolean), r = this.describe(single[0], depth, at); if (lists.length === 1 && single.length === 1) return { ...(r ?? {}), ...(a ?? {}) }; }
    // { kind: 'item', … } | { kind: 'user', … }: the field that tells them apart
    const lit = (x, p) => { const s = x.getProperty(p), y = s && this.c.getTypeOfSymbol(s), u = y && (y.isUnion() ? y.types : [y]); return u?.every((z) => z.flags & (F.StringLiteral | F.NumberLiteral)) ? u.map((z) => String(z.value)) : null; };
    for (const p of objs[0]?.getProperties() ?? []) {
      const v = {}; let ok = true; for (const x of objs) { const k = lit(x, p.name); if (!k || k.some((y) => y in v)) { ok = false; break; } for (const y of k) v[y] = this.describe(x, depth, at); }
      if (ok) { for (const k in v) if (!v[k]) delete v[k]; return { x: p.name, v }; }
    }
    const names = [...new Set(l.flatMap((x) => this.#in(x[1])))]; this.doubt(`one of ${names.sort().join(' | ')}`, { kind: 'union', names, at }); return l[0][1];
  }
  #in(d, out = []) { if (d) { out.push(...(d.s ?? [])); for (const x of [d.a, d.i, ...Object.values(d.f ?? {}), ...Object.values(d.v ?? {})]) this.#in(x, out); } return out; }
  /** Plain fields of types without a name: there is nothing to hang a history on. */
  #nameless(t, out, depth = 0) {
    if (!t || depth > 5) return; if (t.isUnion()) return t.types.forEach((x) => this.#nameless(x, out, depth + 1));
    if (!(t.flags & F.Object)) return; if (this.c.isArrayType(t) || t.symbol?.name === 'Promise') return this.#nameless(this.c.getTypeArguments(t)[0], out, depth + 1);
    if (this.#named(t).length || this.ad.foreign(t)) return;
    for (const p of t.getProperties()) { const d = p.valueDeclaration ?? p.declarations?.[0]; if (d && this.mine(d)) { out.add(d); this.#nameless(this.c.getTypeOfSymbol(p), out, depth + 1); } }
  }
  /** Where data comes from: a place that keeps it, or '' for everything else. */
  #origin(n) { const l = this.store.from(n), m = this.store.settle(l); return { m: m === '?' || m === 'mixed' ? m : m ?? '', row: l.some((x) => x.row && x.m === m) }; }
  /** The place, or '' if it is not saved. Null, with a question, if the code does not say. */
  #sure(m, n, what, d) {
    if (m !== '?' && m !== 'mixed') return m; if (!this.own) return '';
    const id = `${this.unit(n)}: ${what}`, says = this.told[id]; if (says !== undefined) return says === 'sent' ? '' : says;
    this.doubt(id, { kind: 'where', mixed: m === 'mixed', names: this.#in(d) }); return null;
  }
  /** Shared data that goes to a stranger. */
  #whom(f, d) {
    const names = this.#in(d); if (this.own || !names.length) return; const m = this.store.whom(f); if (!m || m === '?' || m === 'mixed') return;
    if (this.store.stranger(m)) this.doubt(m, { kind: 'stranger', names });
  }
  #note(d, m, how, row) { for (const k of this.#in(d)) { const x = (this.at[k] ??= {})[m] ??= {}; x[how] = 1; if (row) x.row = 1; } }
  #mark(map, n, t, side, { sure = true, ...extra } = {}) {
    const d = this.describe(t, 0, this.unit(n));
    if (side === 'got') {
      if (!d) { const l = new Set(); this.#nameless(t, l); if (!l.size) return false; }
      const o = this.#origin(n), m = d ? this.#sure(o.m, n, n.getText().replace(/\s+/g, ' ').slice(0, 40), d) : o.m; if (m === null || this.own && !m) return !!d; if (d && !m) this.#whom(() => this.store.from(n), d);
      if (d) this.#note(d, m, 'in', o.row); if (m) extra.m = m; if (o.row) { extra.row = 1; delete extra.shallow; sure = true; }
    }
    if (d && !sure) { if (!map.has(n)) map.set(n, { d, ...extra }); return true; } if (side) this.#nameless(t, this.bare[side]); if (!d) return false;
    for (const k of this.#in(d)) this[side === 'got' ? 'gets' : 'sends'].add(k); if (!map.has(n)) map.set(n, { d, ...extra }); return true;
  }

  // ---- leaving ---------------------------------------------------------------------------

  #leaving(n) {
    if (!ts.isCallExpression(n) || this.callee(n) || !n.arguments.length) return;
    const nm = this.name(n), last = nm.split('.').pop(), bin = this.store.binary(n) === 'serialize', json = bin || nm === 'JSON.stringify', kept = this.store.of(n);
    if (kept) { for (const a of n.arguments) if (!isFn(a)) this.#out(ts.isSpreadElement(a) ? a.expression : a, nm, kept, 1); else if (this.store.services.has(kept)) for (const r of this.#returns(a)) if (this.describe(this.type(r))) this.#out(r, nm, kept, 1); return; }
    if (json || nm === 'Response.json') {
      const to = json ? this.store.settle(this.store.to(n)) : null; if (to === 'mixed' && this.#split(n, nm, bin)) return;
      const m = this.#sure(to ?? '', n, nm, this.describe(this.type(n.arguments[0])) ?? this.#given(n.arguments[0])); if (m === null || this.own && !m) return; if (json && !m) this.#whom(() => this.store.to(n), this.describe(this.type(n.arguments[0])));
      if (json && n.arguments[1] && n.arguments[1].kind !== K.NullKeyword && !(ts.isIdentifier(n.arguments[1]) && n.arguments[1].text === 'undefined')) this.doubt(`${this.unit(n)}: ${nm}`, { kind: 'replacer', names: this.#in(this.describe(this.type(n.arguments[0]))) });
      return this.#out(n.arguments[0], nm, m, bin || this.store.services.has(m) ? 1 : undefined); // strangers do not know our labels
    }
    if (QUIET.test(nm) || this.lib(n)) return;
    const s = this.c.getResolvedSignature(n), file = s?.declaration?.getSourceFile().fileName ?? ''; if (/\/node_modules\/(@types\/)?react(-dom)?\//.test(file)) return;
    const node = /\/node_modules\/@types\/node\//.test(file); if (node && last !== 'send') return; // Node itself keeps objects, or takes text; process.send does not
    n.arguments.forEach((a, i) => {
      const p = s?.parameters[Math.min(i, s.parameters.length - 1)], pd = p?.valueDeclaration, says = this.told[nm] ?? this.told[last];
      if (isFn(a)) { // app.get('/items', async () => items)
        if (this.own) return; const r = this.c.getSignatureFromDeclaration(a)?.getReturnType(), want = this.c.getContextualType(a)?.getCallSignatures()[0]?.getReturnType(), names = this.#in(this.describe(r)); if (!names.length || !want || !this.#open(want)) return;
        if (says === 'sent') { for (const e of this.#returns(a)) this.#out(e, nm); } else if (says !== 'kept') this.doubt(nm, { kind: 'maybe', names, unit: this.unit(n) }); return;
      }
      if (this.own) { const names = this.#in(this.describe(this.type(a))); if (names.length && says !== 'kept') for (const k of names) (this.hands ??= {})[k] = [...new Set([...(this.hands[k] ?? []), nm])]; return; }
      if (!pd?.type) return; let t = this.c.getTypeFromTypeNode(pd.type); if (pd.dotDotDotToken && this.c.isArrayType(t)) t = this.c.getTypeArguments(t)[0]; if (!this.#open(t)) return;
      if (SENDS.test(last) && !node && says !== 'kept' || says === 'sent') return this.#out(a, nm);
      const names = this.#in(this.describe(this.type(a))); if (names.length && says !== 'kept') this.doubt(nm, { kind: 'maybe', names, unit: this.unit(n) });
    });
  }
  /** Is this function only ever called, never handed around? */
  #called(f) { const nm = f.name ?? (ts.isVariableDeclaration(f.parent) ? f.parent.name : null), s = nm && ts.isIdentifier(nm) && this.c.getSymbolAtLocation(nm); return !s || this.refs(this.ad.real(s)).every((r) => { let x = r; while (wrapper(x.parent)) x = x.parent; return ts.isCallExpression(x.parent) && x.parent.expression === x; }); }
  /** `const pack = (x) => JSON.stringify(x)`, for texts that go to several places: convert at each caller, who knows which. */
  #split(n, nm, bin, depth = 0, only = null) {
    let f = n.parent; while (f && !isFn(f)) f = f.parent; const l = (f && this.sites.get(f)) ?? []; if (depth > 5 || !l.length || !this.store.only(n, f) || !this.#called(f)) return false;
    const ps = new Set(), look = (a) => {
      const x = unwrap(a); if (ts.isSpreadElement(x) || ts.isSpreadAssignment(x)) return look(x.expression);
      if (ts.isObjectLiteralExpression(x)) return x.properties.every((p) => (ts.isPropertyAssignment(p) ? look(p.initializer) : ts.isShorthandPropertyAssignment(p) ? look(p.name) : ts.isSpreadAssignment(p) && look(p))); if (ts.isArrayLiteralExpression(x)) return x.elements.every(look);
      const d = ts.isIdentifier(x) ? this.ad.real(this.ad.sym(x))?.valueDeclaration : null;
      if (d && ts.isParameter(d) && d.parent === f && !d.dotDotDotToken) { ps.add(d); return this.refs(this.ad.real(this.ad.sym(x))).every((r) => r.getStart() >= n.getStart() && r.end <= n.end); }
      return !this.describe(this.type(x)) && !this.#open(this.type(x));
    };
    if (!(only ?? [n.arguments[0]]).every(look) || !ps.size) return false;
    for (const c of l) {
      const args = [...ps].map((p) => c.arguments?.[f.parameters.indexOf(p)]).filter(Boolean), to = this.store.settle(this.store.to(c)); if (to === 'mixed' && this.#split(c, nm, bin, depth + 1, args)) continue;
      const names = [...new Set(args.flatMap((a) => this.#in(this.describe(this.type(a)) ?? this.#given(a))))], d = names.length ? { s: names } : null, m = this.#sure(to ?? '', c, this.name(c), d); if (m === null || this.own && !m) continue; if (!m) this.#whom(() => this.store.to(c), d);
      for (const a of args) this.#out(a, nm, m, bin || this.store.services.has(m) ? 1 : undefined);
    }
    return true;
  }
  /** What callers hand in where the function itself says `unknown`. */
  #given(a, seen = new Set()) {
    const x = unwrap(a), d = ts.isIdentifier(x) ? this.ad.real(this.ad.sym(x))?.valueDeclaration : null; if (!d || !ts.isParameter(d) || !isFn(d.parent) || seen.has(d)) return null; seen.add(d);
    const i = d.parent.parameters.indexOf(d), names = (this.sites.get(d.parent) ?? []).flatMap((c) => { const y = c.arguments?.[i]; return y && !ts.isSpreadElement(y) ? this.#in(this.describe(this.type(y)) ?? this.#given(y, seen)) : []; }); return names.length ? { s: [...new Set(names)] } : null;
  }
  #open(t, depth = 0) { if (!t || depth > 3) return false; if (t.flags & (OPEN | F.NonPrimitive)) return true; if (t.isUnionOrIntersection()) return t.types.some((x) => this.#open(x, depth + 1)); return !!t.symbol && ['Promise', 'PromiseLike'].includes(t.symbol.name) && this.#open(this.c.getTypeArguments(t)[0], depth + 1); }
  #returns(f) { if (!ts.isBlock(f.body)) return [f.body]; const out = [], v = (n) => { if (isFn(n) || ts.isClassLike(n)) return; if (ts.isReturnStatement(n) && n.expression) out.push(n.expression); ts.forEachChild(n, v); }; v(f.body); return out; }
  /** This expression becomes a message. Parts whose type is not known here are looked up when it runs. */
  #out(e, by, m = '', row) {
    this.dest = m; this.hit = new Set(); const d = this.#sketch(e, by, 0); this.#nameless(this.type(e), this.bare.sent);
    if (!d) return; this.#note(d, m, 'out', row); for (const k of this.#in(d)) this.sends.add(k); if (!this.give.has(e)) this.give.set(e, { d, ...(m ? { m } : {}), ...(row ? { row } : {}) }); this.#goes([[m, row]]);
  }
  /** What the parameters just met are for. */
  #goes(places) { for (const p of this.hit) { const g = (this.goal ??= new Map()).get(p) ?? this.goal.set(p, new Map()).get(p); for (const [m, row] of places) if (!g.has(m)) { g.set(m, row); this.relays.delete(p); this.relays.add(p); } } }
  #sketch(e, by, depth) {
    const x = unwrap(e), t = this.type(x), given = this.describe(this.type(e), 0, this.unit(e)); if (given && !(t.flags & OPEN)) { const inner = ts.isObjectLiteralExpression(x) && given.f ? this.#literal(x, by, depth) : null; return inner ? { f: { ...given.f, ...inner.f } } : given; }
    if (given) return given;
    if (ts.isAwaitExpression(x)) return this.#sketch(x.expression, by, depth);
    if (ts.isObjectLiteralExpression(x)) return this.#literal(x, by, depth);
    if (!this.#open(t) && !this.#vague(x)) return null;
    if (ts.isConditionalExpression(x)) return this.#sketch(x.whenTrue, by, depth) ?? this.#sketch(x.whenFalse, by, depth);
    if (ts.isIdentifier(x) && depth < 6) {
      const s = this.ad.real(this.ad.sym(x)), d = s?.valueDeclaration;
      if (d && this.mine(d)) {
        if (ts.isParameter(d) && isFn(d.parent) && !d.dotDotDotToken) { this.relays.add(d); this.hit.add(d); return { r: 1 }; }
        if (ts.isVariableDeclaration(d) && d.initializer) return this.#sketch(d.initializer, by, depth + 1);
      }
    }
    if (x.kind !== K.NullKeyword && !ts.isLiteralExpression(x) && !this.store.services.has(this.dest)) this.doubt(`${this.unit(e)}: ${by}`, { kind: 'untyped' });
    return null;
  }
  /** Declared as unknown, even if a check nearby narrowed it to `{}`. */
  #vague(x) { if (!ts.isIdentifier(x)) return false; const s = this.ad.real(this.ad.sym(x)), d = s?.valueDeclaration; return !!d && this.mine(d) && this.#open(this.c.getTypeOfSymbol(s)); }
  #literal(x, by, depth) {
    const f = {}; for (const p of x.properties) { const v = ts.isPropertyAssignment(p) ? p.initializer : ts.isShorthandPropertyAssignment(p) ? p.name : null; if (!v || ts.isPropertyAssignment(p) && ts.isComputedPropertyName(p.name)) continue; const d = this.#sketch(v, by, depth + 1); if (d) f[p.name.text ?? p.name.getText()] = d; }
    return Object.keys(f).length ? { f } : null;
  }
  /** A function that sends whatever it is given: note at each caller what that is. */
  #relay(p) {
    const f = p.parent, i = f.parameters.indexOf(p);
    for (const c of this.sites.get(f) ?? []) {
      const a = c.arguments?.[i]; if (!a || ts.isSpreadElement(a)) continue;
      const to = [...this.goal?.get(p) ?? [['', undefined]]]; this.dest = to[0][0]; this.hit = new Set(); const d = this.#sketch(a, this.unit(p), 0); this.#goes(to); this.#nameless(this.type(a), this.bare.sent); if (!d || d.r) continue;
      for (const [m, row] of to) { if (!this.own && !m) this.#whom(() => this.store.to(a), d); this.#note(d, m, 'out', row); } for (const k of this.#in(d)) this.sends.add(k); this.tell.set(a, { d });
    }
  }

  // ---- arriving --------------------------------------------------------------------------

  /** Is some part of `s` of unknown type where `t` knows it is a shared one? */
  #gap(s, t, depth = 0) {
    if (!s || !t || s === t || depth > 4) return false; if (s.flags & LOOSE) return !(t.flags & OPEN) && this.holds(t);
    s = this.c.getNonNullableType(s); t = this.c.getNonNullableType(t); const arg = (x) => (this.c.isArrayType(x) || x.symbol?.name === 'Promise' ? this.c.getTypeArguments(x)[0] : null), a = arg(s), b = arg(t);
    if (a || b) return !!a && !!b && this.#gap(a, b, depth + 1); if (!(s.flags & F.Object) || !(t.flags & (F.Object | F.Intersection)) || this.ad.foreign(s)) return false;
    return t.getProperties().some((p) => { const q = s.getProperty(p.name); return q && this.#gap(this.c.getTypeOfSymbol(q), this.c.getTypeOfSymbol(p), depth + 1); });
  }
  /** Is any part of it, as deep as a gap is looked for, of unknown type? */
  #open2(s) {
    let r = this.opens.get(s); if (r !== undefined) return r; r = false; let list = [s]; const seen = new Set(list);
    for (let depth = 0; depth <= 4 && list.length && !r; depth++) { const next = []; for (const y of list) {
      if (y.flags & LOOSE) { r = true; break; } const x = this.c.getNonNullableType(y), one = this.c.isArrayType(x) || x.symbol?.name === 'Promise'; if (!one && (!(x.flags & F.Object) || this.ad.foreign(x))) continue;
      for (const z of one ? this.c.getTypeArguments(x).slice(0, 1) : x.getProperties().map((p) => this.c.getTypeOfSymbol(p))) if (z && !seen.has(z)) { seen.add(z); next.push(z); }
    } list = next; }
    this.opens.set(s, r); return r;
  }
  /** `return JSON.parse(text)` in `load<T>(): T`: from here on only the caller knows what it is. */
  #hides(n) {
    if (ts.isAsExpression(n) || ts.isTypeAssertionExpression(n)) return this.#loose(this.type(n.expression)) && this.#generic(this.type(n));
    if (!ts.isExpression(n) || wrapper(n) || ts.isIdentifier(n) && !this.ad.isRef(n) || !this.#loose(this.type(n))) return false; const t = this.c.getContextualType(n); return !!t && this.#generic(t);
  }
  #loose(t) { return !!(t.flags & LOOSE) || t.symbol?.name === 'Promise' && !!this.c.getTypeArguments(t)[0] && !!(this.c.getTypeArguments(t)[0].flags & LOOSE); }
  /** Something declared with a type parameter. `sure` if nothing handed in could have been the source. */
  #filled(n, d) {
    if (!d || this.mine(d) && !this.blind || !this.mine(d) && (this.ad.program.isSourceFileDefaultLibrary(d.getSourceFile()) && !this.store.place(d) || /\/node_modules\/(@types\/)?react(-dom)?\//.test(d.getSourceFile().fileName))) return;
    const call = ts.isCallExpression(n), r = call ? this.c.getSignatureFromDeclaration(d)?.getReturnType() : this.c.getTypeAtLocation(d); if (!r || !this.#generic(r)) return !call && !this.mine(d) ? this.#mark(this.take, n, this.type(n), 'got', { shallow: 1 }) : undefined;
    this.#mark(this.take, n, this.type(n), 'got', { shallow: 1, sure: !call || !d.parameters.some((p) => this.#generic(this.c.getTypeAtLocation(p))) });
  }
  #arriving(n) {
    if (ts.isAsExpression(n) || ts.isTypeAssertionExpression(n)) { if (this.#gap(this.type(n.expression), this.type(n))) this.#in2(n.expression, this.type(n)); return; }
    if (!ts.isExpression(n) || wrapper(n) || ts.isIdentifier(n) && !this.ad.isRef(n)) return;
    const p = n.parent; if (ts.isBinaryExpression(p) && p.left === n && p.operatorToken.kind >= K.FirstAssignment && p.operatorToken.kind <= K.LastAssignment || ts.isExpressionStatement(p) || ts.isCallExpression(p) && p.expression === n || ts.isTypeOfExpression(p)) return;
    const s = this.type(n); if (!(s.flags & (LOOSE | F.Object | F.Intersection | F.Union | F.Instantiable)) && !ts.isIdentifier(n) && !ts.isCallExpression(n) && !ts.isPropertyAccessExpression(n)) return;
    const t = this.#open2(s) ? this.c.getContextualType(n) : null;
    if (t && this.#gap(s, t)) return this.#in2(n, t);
    // Known here only because of a check: `if (isItem(x)) x.price`
    if (ts.isIdentifier(n) && !(s.flags & OPEN)) { const y = this.ad.real(this.ad.sym(n)), d = y?.valueDeclaration; if (d && this.mine(d) && !ts.isBindingElement(d) && this.c.getTypeOfSymbol(y).flags & LOOSE) this.#mark(this.take, n, s, 'got'); return; }
    // api<Item[]>('/items'), res.data: a library or a generic function says what it is
    if (ts.isPropertyAccessExpression(n)) return this.#filled(n, this.c.getSymbolAtLocation(n.name)?.valueDeclaration);
    if (ts.isCallExpression(n)) this.#filled(n, this.sig(n));
  }
  #generic(t, depth = 0) { if (!t || depth > 4) return false; if (t.flags & F.TypeParameter) return true; if (t.isUnionOrIntersection()) return t.types.some((x) => this.#generic(x, depth + 1)); if (!(t.flags & F.Object)) return !!(t.flags & (F.Conditional | F.IndexedAccess)); if (t.objectFlags & ts.ObjectFlags.Reference && this.c.getTypeArguments(t).some((x) => this.#generic(x, depth + 1))) return true; return (t.aliasTypeArguments ?? []).some((x) => this.#generic(x, depth + 1)) || !!(t.objectFlags & ts.ObjectFlags.Anonymous) && !this.ad.foreign(t) && t.getProperties().some((p) => this.#generic(this.c.getTypeOfSymbol(p), depth + 1)); }
  /** Converting has to happen on what arrived itself, not on something copied from it. */
  #in2(n, t) {
    const e = unwrap(n), prop = (k) => { const s = this.c.getNonNullableType(t).getProperty?.(k); return s && this.c.getTypeOfSymbol(s); };
    if (ts.isObjectLiteralExpression(e)) { for (const p of e.properties) { if (ts.isSpreadAssignment(p)) { if (this.type(p.expression).flags & LOOSE) this.#in2(p.expression, t); } else { const v = ts.isPropertyAssignment(p) ? p.initializer : ts.isShorthandPropertyAssignment(p) ? p.name : null, x = v && prop(p.name.getText()); if (x && this.#gap(this.type(v), x)) this.#in2(v, x); } } return; }
    if (ts.isConditionalExpression(e)) { this.#in2(e.whenTrue, t); this.#in2(e.whenFalse, t); return; }
    if (ts.isBinaryExpression(e) && [K.BarBarToken, K.QuestionQuestionToken].includes(e.operatorToken.kind)) { this.#in2(e.left, t); this.#in2(e.right, t); return; }
    if (ts.isCallExpression(e) && this.name(e) === 'Object.assign') { for (const a of e.arguments) if (this.type(a).flags & LOOSE) this.#in2(a, t); return; }
    if (e.kind === K.NullKeyword || ts.isLiteralExpression(e)) return;
    this.#mark(this.take, e, t, 'got');
  }
  /** `body.price`, where nobody said what body is. */
  #raw(n) {
    const f = ts.isPropertyAccessExpression(n) ? n.name.text : ts.isElementAccessExpression(n) && ts.isStringLiteralLike(n.argumentExpression) ? n.argumentExpression.text : null;
    if (this.own && !(ts.isBindingElement(n) ? 1 : f !== null && this.type(n.expression).flags & F.Any && this.#origin(n.expression).m.length > 1)) return;
    const id = `${this.unit(n)}: ${f ?? (ts.isBindingElement(n) ? (n.propertyName ?? n.name).getText() : '')}`; this.raws.set(id, [...(this.raws.get(id) ?? []), n]);
    if (f !== null && this.type(n.expression).flags & F.Any) this.doubt(`${this.unit(n)}: ${f}`, { kind: 'raw', field: f });
    if (ts.isBindingElement(n) && ts.isObjectBindingPattern(n.parent) && !n.dotDotDotToken) { const nm = (n.propertyName ?? n.name).getText(), v = n.parent.parent; if (ts.isVariableDeclaration(v) && !v.type && v.initializer && this.type(v.initializer).flags & F.Any && (!this.own || this.#origin(v.initializer).m.length > 1)) this.doubt(`${this.unit(n)}: ${nm}`, { kind: 'raw', field: nm }); }
  }

  /** Follow what arrived until somebody says what it is. Where the trail is lost, nothing would convert it. */
  #trail(n, seen) {
    if (seen.has(n) || seen.size > 400) return; seen.add(n); if (this.take.has(n)) return;
    const p = n.parent, on = (x) => this.#trail(x, seen), lost = (by) => this.doubt(`${this.unit(n)}: ${by}`, { kind: 'lost' });
    const uses = (d) => { const s = this.c.getSymbolAtLocation(d.name); for (const x of this.refs(s)) on(x); };
    if (wrapper(p) || ts.isAwaitExpression(p)) return on(p);
    if ((ts.isVariableDeclaration(p) || ts.isParameter(p)) && p.initializer === n) { if (ts.isIdentifier(p.name) && this.c.getTypeOfSymbol(this.c.getSymbolAtLocation(p.name)).flags & LOOSE) uses(p); return; }
    if ((ts.isPropertyAccessExpression(p) || ts.isElementAccessExpression(p)) && p.expression === n) {
      if (ts.isPropertyAccessExpression(p) && ts.isCallExpression(p.parent) && p.parent.expression === p) { // response.json().then((x) => …)
        const f = p.parent.arguments[0]; if (/^(then|map|forEach|filter|find|flatMap)$/.test(p.name.text) && f && isFn(f) && f.parameters[0] && ts.isIdentifier(f.parameters[0].name) && this.type(f.parameters[0]).flags & LOOSE) uses(f.parameters[0]); return on(p.parent);
      }
      return this.#loose(this.type(p)) ? on(p) : undefined;
    }
    if (ts.isReturnStatement(p) || ts.isArrowFunction(p) && p.body === n) { let f = p; while (f && !isFn(f)) f = f.parent; if (!f) return; for (const c of this.sites.get(f) ?? []) if (this.#loose(this.type(c))) on(c); if (ts.isCallExpression(f.parent) && this.#loose(this.type(f.parent))) on(f.parent); return; }
    if (ts.isCallExpression(p) && p.arguments.includes(n)) {
      const f = this.callee(p); if (f) { const q = f.parameters[p.arguments.indexOf(n)]; if (q && ts.isIdentifier(q.name) && this.c.getTypeOfSymbol(this.c.getSymbolAtLocation(q.name)).flags & LOOSE) uses(q); return; }
      const nm = this.name(p); return /^(console\.|Array\.isArray|Object\.(keys|assign)|JSON\.stringify|String|Number|Boolean|assert)/.test(nm) || /^(json|send)$/.test(nm.split('.').pop()) ? undefined : lost(nm);
    }
    if (ts.isConditionalExpression(p) && p.condition !== n || ts.isBinaryExpression(p) && [K.BarBarToken, K.QuestionQuestionToken].includes(p.operatorToken.kind)) return on(p);
    if (ts.isBinaryExpression(p) && p.operatorToken.kind === K.EqualsToken && p.right === n && this.type(p.left).flags & LOOSE) return ts.isIdentifier(p.left) ? this.refs(this.c.getSymbolAtLocation(p.left)).forEach(on) : lost(p.left.getText().slice(0, 40));
  }
  /** Every place a variable is used. */
  refs(s) {
    return this.ad.everyUse(s);
  }

  // ---- the result ------------------------------------------------------------------------

  /** Types inside shared types are shared too. */
  #close() {
    const todo = [...this.sends].map((k) => [k, 'sends']).concat([...this.gets].map((k) => [k, 'gets'])), done = new Set();
    while (todo.length) {
      const [nm, side] = todo.pop(), key = nm + side; if (done.has(key)) continue; done.add(key); this[side].add(nm);
      const node = this.ad.shapeNodes.get(this.names[nm]); if (!node) continue;
      const f = {}, t = this.c.getTypeAtLocation(node);
      for (const p of t.getProperties()) { if (p.valueDeclaration && (ts.isMethodDeclaration(p.valueDeclaration) || ts.isMethodSignature(p.valueDeclaration))) continue; const ty = this.c.getTypeOfSymbol(p), d = this.describe(ty, 0, nm); this.#nameless(ty, this.bare[side === 'sends' ? 'sent' : 'got']); if (d) { f[p.name] = d; for (const k of this.#in(d)) { todo.push([k, side]); const how = side === 'sends' ? 'out' : 'in'; for (const m in this.at[nm] ?? {}) if (this.at[nm][m][how] && !this.at[k]?.[m]?.[how]) { const x = (this.at[k] ??= {})[m] ??= {}; x[how] = 1; if (this.at[nm][m].row) x.row = 1; done.delete(k + side); } } } }
      this.fields[nm] = f;
    }
  }
  /** What this program exchanges, for the program map. */
  map(flow) {
    const types = {}; for (const k of [...new Set([...this.sends, ...this.gets])].sort()) types[k] = { id: this.names[k], ...(this.sends.has(k) ? { sends: 1 } : {}), ...(this.gets.has(k) ? { gets: 1 } : {}), ...(Object.keys(this.fields[k] ?? {}).length ? { f: this.fields[k] } : {}), at: this.at[k] ?? {} };
    const door = (d) => { const x = ts.isPropertyAssignment(d) ? unwrap(d.initializer) : ts.isShorthandPropertyAssignment(d) ? d.name : null; return !!x && !!flow.doors?.out.has(x); };
    const ids = (s) => [...new Set([...s].filter((d) => !door(d)).map((d) => flow.loc(d)?.id).filter(Boolean))].sort();
    const seen = (n) => { for (let x = n; x && ts.isExpression(x); x = x.parent) if (flow.doors?.in.has(x)) return true; return false; }; // it is converted already
    return { types, sent: ids(this.bare.sent), got: ids(this.bare.got), doubts: [...this.doubts.values()].filter((x) => x.kind !== 'raw' || !this.raws.get(x.id)?.every(seen)), ...(this.hands ? { hands: this.hands } : {}), ...(this.store.services.size ? { services: [...this.store.services].sort() } : {}) };
  }
  /** Is this `JSON.parse` one that may read what the program saved? */
  reads(n) {
    if (!this.own || !ts.isPropertyAccessExpression(n) || n.name.text !== 'parse' || !ts.isIdentifier(n.expression) || n.expression.text !== 'JSON' || this.ad.home(this.ad.real(this.ad.sym(n.expression)))) return false;
    const p = n.parent; return !(ts.isCallExpression(p) && p.expression === n && p.arguments[0] && this.store.settle(this.store.from(p.arguments[0])) === null);
  }
  /** Changes when a function has to be compiled again because of what it exchanges. */
  hash(node) { if (!this.list) { this.list = []; for (const [w, m] of [['take', this.take], ['give', this.give], ['tell', this.tell]]) for (const [n, x] of m) this.list.push([n, w, x]); } const l = this.list.filter(([n]) => { for (let x = n; x; x = x.parent) if (x === node) return true; return false; }); return l.length ? JSON.stringify(l.map(([, w, x]) => [w, x])) : ''; }
  /** Shared types this piece of code receives or sends. */
  touch(node) { this.hash(node); const got = new Set(), sent = new Set(); for (const [n, w, x] of this.list) { let i = n; while (i && i !== node) i = i.parent; if (i) for (const k of this.#in(x.d)) (w === 'take' ? got : sent).add(this.names[k]); } return { got, sent }; }
  /** Wrap the text of a node with what has to happen to it. */
  wrap(kind, n, text) { const x = this[kind].get(n); return x ? `$r.wire.${kind}(${text},${JSON.stringify(JSON.stringify(x.d))}${x.shallow ? ',true' : x.m ? kind === 'take' ? ',false' : '' : ''}${x.m ? `,${JSON.stringify(x.m)}${x.row ? ',true' : ''}` : ''})` : text; }
}
