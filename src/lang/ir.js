// Reads LLVM IR, the simple form clang (and everything else built on LLVM) makes of a program before it is made faster.
// Its instructions say what is done, and its debug information says what the author called things and which types they have.
//
//   program(files)   reads the IR of all parts of a program: [text, …]
//   casts(program)   where it makes something out of a pointer that does not say what it leads to, or hides something behind one
//
// Every value is followed back to where it comes from. What the types there say it is, is compared with what it is used as.

import { createHash } from 'node:crypto';

/** Did this come with the compiler or the system? It knows nothing of the program, so what it does with plain bytes is not about its types. */
const SYSTEM = /[\\/]vc[\\/]tools[\\/]msvc[\\/]|[\\/]windows kits[\\/]|[\\/]lib[\\/]clang[\\/]/i;
/** Gives memory back, whatever was in it. */
const FREES = /^(?:\?\?3@|\?\?_V@|free$|_aligned_free$)/;
const NAME = '(?:"[^"]*"|[-\\w$.]+)', bare = (s) => (s[1] === '"' ? s.slice(2, -1) : s.slice(1));

const CALLEE = new RegExp(`(?:[%@]${NAME})\\(`), GLOBAL = new RegExp(`^(@${NAME}) = (.*)$`), HEAD = new RegExp(`(@${NAME})\\(`);

/** Cuts at the commas that are in no bracket and no quotes. */
export function cut(s) { const out = []; let depth = 0, from = 0, quoted = false; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); if (c === 34) quoted = !quoted; else if (quoted) continue; else if (c === 40 || c === 91 || c === 123 || c === 60) depth++; else if (c === 41 || c === 93 || c === 125 || c === 62) depth--; else if (c === 44 && depth === 0) { out.push(s.slice(from, i).trim()); from = i + 1; } } const last = s.slice(from).trim(); if (last) out.push(last); return out; }
/** Where the bracket that opens at `i` closes. */
function close(s, i) { let depth = 0, quoted = false; for (; i < s.length; i++) { const c = s.charCodeAt(i); if (c === 34) quoted = !quoted; else if (quoted) continue; else if (c === 40 || c === 91 || c === 123 || c === 60) depth++; else if ((c === 41 || c === 93 || c === 125 || c === 62) && --depth === 0) return i; } return s.length; }
/** The type at the start of a text, and the rest. */
function typed(s) { let e; const c = s[0]; if (c === '{' || c === '[' || c === '<') e = close(s, 0) + 1; else if (c === '%') e = s[1] === '"' ? s.indexOf('"', 2) + 1 : s.search(/[\s,)]|$/); else e = s.search(/[\s,)]|$/); return [s.slice(0, e), s.slice(e).trim()]; }
/** An operand is a type, then what is promised about it, then the value: `ptr noundef nonnull align 8 %4`. */
const PROMISE = /^(?:noundef|nonnull|signext|zeroext|noext|inreg|returned|noalias|nocapture|captures|readonly|writeonly|readnone|writable|immarg|dead_on_unwind|dead_on_return|align|dereferenceable(?:_or_null)?|sret|byval|byref|inalloca|preallocated|allocalign|allocptr|nofree|nest|range|initializes|elementtype|swiftself|swifterror|swiftasync|nofpclass|inbounds|nuw|nusw|nsw)(?![-\w$.])/;
function operand(s) { let [type, v] = typed(s), m, sret = false; while ((m = PROMISE.exec(v))) { if (m[0] === 'sret') sret = true; let e = m[0].length; if (v[e] === '(') e = close(v, e) + 1; else if (m[0] === 'align') e = v.search(/\d(?=\s|$)/) + 1; v = v.slice(e).trim(); } return { type, v, sret }; }

/** One file. Its debug information is only read where somebody asks for it. */
class Module {
  constructor(text) {
    this.meta = []; this.made = []; this.structs = new Map(); this.globals = new Map(); this.funcs = new Map(); this.attrs = []; this.laid = new Map(); this.named = null; let on = null;
    for (const l of text.split(/\r?\n/)) {
      const c = l.charCodeAt(0);
      if (on) { if (c === 125) on = null; else if (l) on.body.push(l); }
      else if (c === 33) { const e = l.indexOf(' = '); const n = +l.slice(1, e); if (n === n) this.meta[n] = l.slice(e + 3); }
      else if (c === 37) { const e = l.indexOf(' = type '); this.structs.set(l.slice(0, e), l.slice(e + 8)); }
      else if (c === 64) { const m = GLOBAL.exec(l); if (m) this.globals.set(bare(m[1]), { m: this, text: m[2], constant: /^[^"]*?\bconstant\b/.test(m[2]), dbg: +(/!dbg !(\d+)/.exec(m[2])?.[1] ?? -1) }); }
      else if (c === 100 && (l.startsWith('define ') || l.startsWith('declare '))) {
        const m = HEAD.exec(l); if (!m) continue; const at = m.index + m[0].length - 1, e = close(l, at), rest = l.slice(e + 1), head = l.slice(0, m.index);
        const f = { m: this, name: bare(m[1]), defined: c === 100 && l[2] === 'f', own: / (?:internal|private) /.test(head), head, params: cut(l.slice(at + 1, e)).filter((p) => p !== '...').map(operand), attrs: +(/#(\d+)/.exec(rest)?.[1] ?? -1), dbg: +(/!dbg !(\d+)/.exec(rest)?.[1] ?? -1), body: [] };
        f.params.forEach((p, i) => { if (!p.v.startsWith('%')) p.v = `%${i}`; }); this.funcs.set(f.name, f); if (f.defined) on = f;
      } else if (c === 97 && l.startsWith('attributes #')) { const m = /^attributes #(\d+) = \{(.*)\}/.exec(l); this.attrs[+m[1]] = m[2]; }
    }
  }
  /** One record of the debug information: `{ is: 'DILocalVariable', name, type: 12, … }`, or a list. */
  di(n) {
    if (n === undefined || n < 0 || this.meta[n] === undefined) return null; let d = this.made[n]; if (d !== undefined) return d; const s = this.meta[n].replace(/^distinct /, '');
    if (s[1] === '{') { d = cut(s.slice(2, -1)).map((x) => (/^!\d+$/.test(x) ? +x.slice(1) : null)); this.made[n] = d; return d; }
    const o = s.indexOf('('); d = { m: this, n, is: s.slice(1, o) }; for (const p of cut(s.slice(o + 1, -1))) { const i = p.indexOf(': '), v = p.slice(i + 2); d[p.slice(0, i)] = /^!\d+$/.test(v) ? +v.slice(1) : v[0] === '"' ? v.slice(1, -1).replace(/\\(\\|[0-9A-F]{2})/g, (_, h) => (h === '\\' ? h : String.fromCharCode(parseInt(h, 16)))) : /^-?\d+$/.test(v) ? +v : v; }
    this.made[n] = d; return d;
  }
  /** How many bytes a type of LLVM's own takes, and on what it has to be aligned. */
  lay(t) {
    let r = this.laid.get(t); if (r) return r; let m; const list = (l, packed) => { let at = 0, al = 1; const parts = []; for (const x of l) { const p = this.lay(x), a = packed ? 1 : p.align; at = Math.ceil(at / a) * a; parts.push([at, x]); at += p.size; al = Math.max(al, a); } return { size: Math.ceil(at / al) * al, align: al, parts }; };
    if (t[0] === '%') { const s = this.structs.get(t); r = !s || s === 'opaque' ? { size: 0, align: 1 } : this.lay(s); }
    else if (t.startsWith('<{')) r = list(cut(t.slice(2, -2)), true); else if (t[0] === '{') r = list(cut(t.slice(1, -1)), false);
    else if ((m = /^[[<](\d+) x (.*)[\]>]$/s.exec(t))) { const e = this.lay(m[2]); r = { size: e.size * +m[1], align: t[0] === '<' ? e.size * +m[1] : e.align, each: m[2] }; }
    else if ((m = /^i(\d+)$/.exec(t))) { const n = 2 ** Math.ceil(Math.log2(Math.max(8, +m[1]))) / 8; r = { size: n, align: Math.min(n, 16) }; } else { const n = { ptr: 8, double: 8, float: 4, half: 2, x86_fp80: 16, fp128: 16 }[t] ?? 0; r = { size: n, align: n || 1 }; }
    this.laid.set(t, r); return r;
  }
  /** All classes by their name without what is in brackets. */
  classes(name) { if (!this.named) { this.named = new Map(); this.meta.forEach((s, n) => { if (!s.includes('!DICompositeType(tag: DW_TAG_') || /tag: DW_TAG_(?:array|enum)/.test(s)) return; const d = this.di(n), k = last(d.name); if (!this.named.has(k)) this.named.set(k, []); this.named.get(k).push(d); }); } return this.named.get(name) ?? []; }
}
/** `std::vector<int>::_Guard` is a `_Guard`; what has no name is only that. */
const last = (n = '') => { let depth = 0, from = 0, e = n.length; for (let i = 0; i < n.length; i++) { const c = n[i]; if (c === '<') { if (depth++ === 0 && i > from) e = i; } else if (c === '>') depth--; else if (depth === 0 && c === ':' && n[i + 1] === ':') { from = i + 2; e = n.length; i++; } } const s = n.slice(from, e); return !s || s[0] === '<' || s === 'anon' ? '' : s; };
const plainName = (s) => last(s.replace(/^%"?/, '').replace(/"$/, '').replace(/^(?:struct|class|union)\./, '').replace(/\.\d+$/, ''));

// ---- What types say

const SAME = new Set(['DW_TAG_typedef', 'DW_TAG_const_type', 'DW_TAG_volatile_type', 'DW_TAG_restrict_type', 'DW_TAG_member', 'DW_TAG_atomic_type']), POINTS = new Set(['DW_TAG_pointer_type', 'DW_TAG_reference_type', 'DW_TAG_rvalue_reference_type']);
export const to = (t) => t?.m.di(t.baseType);
/** A type without what only its author sees in it. */
export const real = (t) => { while (t && SAME.has(t.tag)) t = to(t); return t ?? null; };
const points = (t) => !!t && POINTS.has(t.tag), isClass = (t) => t?.is === 'DICompositeType' && t.tag !== 'DW_TAG_array_type' && t.tag !== 'DW_TAG_enumeration_type', calls = (t) => t?.is === 'DISubroutineType';
const sizeOf = (t) => { t = real(t); return !t ? 0 : t.size ? t.size / 8 : 0; };
/** What a type is called, the same in every file. */
export const key = (t) => { t = real(t); if (!t) return 'void'; if (t.key) return t.key; t.key = '…'; let k; if (points(t)) k = `*${key(to(t))}`; else if (t.tag === 'DW_TAG_array_type') k = `[${key(to(t))}]`; else if (calls(t)) k = `(${(t.m.di(t.types) ?? []).map((x) => key(t.m.di(x ?? -1)))})`; else if (t.is === 'DICompositeType') k = t.identifier ?? `name:${t.name ?? ''}`; else k = `${t.encoding ?? t.tag ?? t.is}${t.size ?? ''}`; return (t.key = k); };
/** Everything that starts at a place in a type, from the outside in. Anywhere in it if nobody knows where. */
function at(t, off, out = [], depth = 0) {
  t = real(t); if (!t || depth > 24) return out; const any = off !== off, size = sizeOf(t); if (!any && size > 0 && (off < 0 || off >= size)) off = ((off % size) + size) % size; if (any || off === 0) { if (out.includes(t)) return out; out.push(t); }
  if (t.tag === 'DW_TAG_array_type') at(to(t), any ? off : off % (sizeOf(to(t)) || 1), out, depth + 1);
  else if (isClass(t)) for (const e of t.m.di(t.elements) ?? []) { const m = t.m.di(e ?? -1); if (m?.is !== 'DIDerivedType' || (m.tag !== 'DW_TAG_member' && m.tag !== 'DW_TAG_inheritance') || String(m.flags).includes('StaticMember')) continue; const from = (m.offset ?? 0) / 8, n = sizeOf(to(m)); if (any) at(to(m), off, out, depth + 1); else if (off >= from && (off < from + n || off === from)) { if (String(m.name).startsWith('_vptr$') && off === from) out.push({ table: t }); else at(to(m), off - from, out, depth + 1); } }
  return out;
}
/** What a function takes and gives. */
const sig = (t) => { const l = t?.m.di(t.types) ?? []; return { back: t?.m.di(l[0] ?? -1), args: l.slice(1).map((x) => t.m.di(x ?? -1)) }; };
/** Every class a function's type names, or that is right behind its pointers. */
const mentions = (t) => { const { back, args } = sig(t); return [back, ...args].map((x) => { x = real(x); while (points(x)) x = real(to(x)); return x; }).filter(isClass); };

export function program(texts) {
  const mods = texts.map((t) => new Module(t)), says = new Map(), funcs = new Map();
  for (const m of mods) { m.meta.forEach((s, n) => { const l = /^(?:distinct )?!DISubprogram\(.*?linkageName: "((?:[^"\\]|\\.)*)"/.exec(s); if (l && (!says.has(l[1]) || s[0] === 'd')) says.set(l[1], [m, n]); }); for (const f of m.funcs.values()) if (f.defined) { f.id = f.own ? `${f.name}\n${mods.indexOf(m)}` : f.name; if (!funcs.has(f.id)) funcs.set(f.id, f); } }
  /** The function a name means in a file. */
  const find = (m, name) => { const f = m.funcs.get(name); return f?.defined ? funcs.get(f.id) : funcs.get(name) ?? f ?? null; };
  /** What the author wrote down about it. */
  const about = (m, name) => { const f = find(m, name); if (f && f.dbg >= 0) return f.m.di(f.dbg); const s = says.get(name); return s ? s[0].di(s[1]) : null; };
  return { mods, funcs, find, about };
}

// ---- Where things come from

const RAW = { raw: true }, FRESH = { fresh: true };
/** Follows the values of one function. `p` is the number of the argument something came in as. */
function follow(prog, f, sums) {
  const { m } = f, own = m.di(f.dbg), s = sig(m.di(own?.type)), user = !SYSTEM.test(m.di(own?.file)?.filename ?? ''), vals = new Map(), vars = new Map(), out = { digs: new Set(), hides: new Set(), ups: new Map(), refs: new Set(), star: false, back: new Map(), kept: new Set(), passes: [], lost: false, pairs: [], /** What new memory becomes in here, and whether some of it goes where no type says what it is. */ made: new Set(), away: false };
  const id = (o) => (o.c ? `${o.c.m === m ? '' : '^'}${o.c.n}:${o.off}:${o.p ?? ''}` : o.raw ? `raw${o.p ?? ''}` : o.fresh ? 'fresh' : o.f ? `@${o.f}` : `t${o.t.n}:${o.i}:${o.v ? 1 : 0}`); let more = true;
  const add = (map, l) => { for (const o of l) { const k = id(o); if (!map.has(k)) { map.set(k, o); more = true; } } };
  const dig = (t) => { t = real(t); if (isClass(t)) out.digs.add(key(t)); }, hide = (o) => { if (o.c) for (const t of at(o.c, o.off)) if (isClass(t)) { out.hides.add(key(t)); break; } if (o.f) for (const t of mentions(m.di(prog.about(m, o.f)?.type) && prog.about(m, o.f).m.di(prog.about(m, o.f).type))) out.hides.add(key(t)); if (o.p !== undefined) out.kept.add(o.p); if (o.fresh) out.away = true; }, make = (t) => { t = real(t); if (isClass(t)) out.made.add(key(t)); };
  /** The arguments, in the order the author wrote them; where a result is put is not one of them. */
  const lined = (list, sg, method) => { let k = 0; return list.map((a) => (a.sret ? { sret: true, t: sg.back } : { t: sg.args[k++] ?? null })); };
  const pointer = (t, more = {}) => { t = real(t); if (!points(t)) return isClass(t) ? [{ c: t, off: 0, ...more }] : t?.size >= 64 ? [{ ...RAW, ...more }] : []; const x = real(to(t)); return [x ? { c: x, off: 0, ...more } : { ...RAW, ...more }]; };
  lined(f.params, s).forEach((a, i) => { const t = real(a.t), v = new Map(); add(v, f.params[i].type !== 'ptr' ? (a.t ? (isClass(t) ? [] : pointer(t, { p: i })) : f.params[i].type === 'i64' ? [{ ...RAW, p: i }] : []) : !own || !a.t ? [{ ...RAW, p: i }] : a.sret ? [{ c: real(a.t) ?? undefined, off: 0, ...(real(a.t) ? {} : RAW) }] : pointer(a.t, { p: i })); vals.set(f.params[i].v, v); });

  /** A value is used as something: does what it comes from say the same? */
  function use(l, t, kept, ctor) {
    t = real(t); if (!t) { if (kept) for (const o of l) hide(o); return; }
    if (!points(t)) { if (!isClass(t)) for (const o of l) if (o.c || o.f || o.fresh) hide(o); else if (o.raw && o.p !== undefined && kept) out.kept.add(o.p); return; }
    const x = real(to(t)); if (!x) { if (kept) for (const o of l) hide(o); return; }
    for (const o of l) {
      if (o.fresh) { if (isClass(x)) make(x); else out.away = true; continue; } if (o.t) continue;
      if (calls(x)) { const d = o.f && prog.about(m, o.f), y = o.f ? (d ? d.m.di(d.type) : null) : o.c; if (y && calls(y) && (key(y) === key(x) || alike(y, x))) continue; for (const c of mentions(x)) dig(c); if (y && calls(y)) for (const c of mentions(y)) { dig(c); out.hides.add(key(c)); } else if (o.c) hide(o); continue; }
      if (o.f) { hide(o); continue; }
      if (o.raw) { if (ctor) { if (isClass(x)) out.hides.add(key(x)); if (o.p !== undefined) out.kept.add(o.p); } else if (isClass(x)) dig(x); else if (user) out.star = true; continue; }
      const l = at(o.c, o.off), k = key(x), found = l.find((y) => !y.table && key(y) === k); if (found) { const top = l.find(isClass); if (top && isClass(x) && top !== found) out.ups.set(`${key(top)}\t${k}`, true); continue; }
      if (ctor) { if (isClass(x)) out.hides.add(key(x)); } else if (isClass(x)) { dig(x); hide(o); } else { const top = l.find(isClass); other(l, x); if (top) hide(o); else if (user && !(x.is === 'DIBasicType' && l.some((y) => y.is === 'DIBasicType' && y.size === x.size))) out.star = true; }
    }
  }
  /** A place for one kind of pointer is used as a place for something else: what is put there comes out as what it says, and the other way round. */
  const other = (l, x) => { for (const y of l) if (points(y) && !(x && key(y) === key(x))) { let t = y; while (points(t)) t = real(to(t)); if (isClass(t)) { out.digs.add(key(t)); out.hides.add(key(t)); } } };
  /** A method's own object may be written as its class or as a class with the same functions. */
  const alike = (a, b) => { const [x, y] = [sig(a), sig(b)]; return x.args.length === y.args.length && [x.back, ...x.args].every((t, i) => key(t) === key([y.back, ...y.args][i])); };
  const value = (v) => {
    if (v[0] === '%') { const a = vars.get(v); if (a) return [{ a }]; return [...(vals.get(v)?.values() ?? [])]; }
    if (v[0] === '@') { const n = bare(v); if (m.funcs.has(n)) return [{ f: n }]; const g = m.globals.get(n); if (!g) return [RAW]; const d = m.di(g.dbg), t = real(m.di(m.di(d?.var)?.type)); return t ? [{ c: t, off: 0 }] : g.constant || /^(?:external )?[^=]*%(?:rtti|eh)\./.test(g.text) ? [FRESH] : [RAW]; }
    if (/^getelementptr/.test(v)) { const o = v.indexOf('('); return gep(cut(v.slice(o + 1, close(v, o)))); }
    if (/^(?:ptrtoint|inttoptr|addrspacecast|trunc|bitcast)/.test(v)) { const o = v.indexOf('('); return value(operand(v.slice(o + 1, close(v, o)).replace(/ to \w+$/, '')).v); }
    if (/^(?:add|sub)/.test(v)) { const o = v.indexOf('('); return cut(v.slice(o + 1, close(v, o))).flatMap((x) => value(operand(x).v)); } return [];
  };
  const put = (o) => (o.a ? (o.a.t ? { c: o.a.t, off: 0 } : o.a.c ? { c: o.a.c, off: 0 } : null) : o);
  /** A step from a pointer to something in what it leads to. */
  function gep(parts) {
    const type = parts[0], base = operand(parts[1]), idx = parts.slice(2).map((x) => { const v = operand(x).v; return /^-?\d+$/.test(v) ? +v : null; }), lay = m.lay(type); let off = (idx[0] ?? 0) * lay.size, t = type, loose = idx[0] === null && lay.size === 1;
    for (const i of idx.slice(1)) { const l = m.lay(t[0] === '%' ? m.structs.get(t) ?? t : t); if (l.parts) { off += l.parts[i ?? 0][0]; t = l.parts[i ?? 0][1]; } else { off += (i ?? 0) * m.lay(l.each ?? 'i8').size; t = l.each ?? 'i8'; } }
    const struct = type[0] === '%'; return value(base.v).flatMap((o0) => { let o = put(o0); if (!o) return struct ? known(type).map((c) => ({ c, off })) : idx.length === 1 && idx[0] === 0 ? [o0] : [RAW]; if (o.fresh && struct) { const l = known(type); l.forEach(make); if (!l.length) out.made.add(bareKey(type)); } if (o.fresh || o.f) return [struct ? { ...FRESH } : o]; if (o.t) return [{ ...o, i: idx[0] ?? 0 }];
      if (o.raw) { if (!struct) return [o]; const l = known(type); l.forEach(dig); if (!l.length && user) out.digs.add(bareKey(type)); return l.length ? l.map((c) => ({ c, off })) : [o]; }
      if (!struct) { const c = real(o.c); return [{ ...o, off: loose && isClass(c) ? NaN : o.off + off }]; }
      const name = plainName(type), l = at(o.c, o.off).filter((c) => isClass(c) && last(c.name) === name && (!lay.size || !sizeOf(c) || sizeOf(c) === lay.size || c.tag === 'DW_TAG_union_type')); if (l.length) { if (l.length === 1) out.pairs.push([type, key(l[0])]); return l.slice(0, 1).map((c) => ({ c, off, p: undefined })); }
      const k = known(type); k.forEach(dig); hide(o); return k.length ? k.map((c) => ({ c, off })) : [RAW]; });
  }
  /** The debug information leaves out a type that no variable has. LLVM's own name for it and how it lies in memory are left. */
  const bareKey = (type) => `name:${type.replace(/^%"?(?:struct|class|union)\.|^%"?|"$/g, '')}`;
  const known = (type) => { const n = m.lay(type).size; return m.classes(plainName(type)).filter((c) => sizeOf(c) === n && !String(c.flags).includes('FwdDecl')); };
  const load = (type, p) => value(p).flatMap((o) => {
    if (o.a) { const { a } = o; if (a.t && points(a.t)) { const x = real(to(a.t)); if (x) return [{ c: x, off: 0 }]; } if (a.t && (isClass(a.t) || a.t.tag === 'DW_TAG_array_type')) return inner(type, { c: a.t, off: 0 }); return [...a.has.values(), ...(a.open ? [RAW] : [])]; } return inner(type, o); });
  const inner = (type, o) => {
    if (o.t) return [{ ...o, v: true }]; if (o.fresh || o.f) return []; const word = type === 'ptr' || type === 'i64'; if (o.raw) { if (user) out.star = true; return word ? [RAW] : []; }
    const l = at(o.c, o.off); const tab = l.find((x) => x.table); if (tab && type === 'ptr') return [{ t: tab.table, i: 0 }]; if (word) { const q = l.filter(points); if (q.length) return q.map((x) => { const y = real(to(x)); return y ? { c: y, off: 0 } : RAW; }); if (l.length === 1 && calls(l[0])) return [o]; if (l.some((x) => x.is === 'DIBasicType' || x.tag === 'DW_TAG_enumeration_type' || x.tag === 'DW_TAG_ptr_to_member_type')) { if (user && type === 'ptr') out.star = true; return [RAW]; } return [RAW]; }
    if (user && l.length && l.every((x) => x.is === 'DIBasicType') && m.lay(type).size > sizeOf(l[0])) out.star = true; return []; };
  function store(type, v, p) {
    const l = value(v).map((o) => put(o)).filter(Boolean); for (const o of value(p)) {
      if (o.a) { const { a } = o; if (a.t && points(a.t) && real(to(a.t))) use(l, a.t, false); else if (a.t && isClass(a.t)) place(type, l, { c: a.t, off: 0 }); else add(a.has, l); continue; } place(type, l, o); } }
  function place(type, l, o) {
    if (!l.length) { if (o.raw && user) out.star = true; return; } if (o.raw || o.fresh || o.t || o.f) { for (const x of l) hide(x); return; } const q = at(o.c, o.off).filter((x) => points(x)); if (type === 'ptr' && q.length) { const ok = q.find((x) => l.every((v) => v.c && at(v.c, v.off).some((y) => !y.table && key(y) === key(to(x))))) ?? q[0]; use(l, ok, true); } else for (const x of l) if (x.c || x.f || x.fresh || x.p !== undefined) hide(x); }
  /** What a call to `name` gives, given what it was handed. */
  function call(res, text) {
    const at0 = text.search(CALLEE); if (/\basm\b/.test(text.slice(0, at0 < 0 ? undefined : at0))) { out.lost = true; return; } if (at0 < 0) return; const o = text.indexOf('(', text[at0 + 1] === '"' ? text.indexOf('"', at0 + 2) : at0), e = close(text, o), callee = text.slice(at0, o), args = cut(text.slice(o + 1, e)).map(operand), rest = text.slice(e + 1), [type] = typed(text.slice(0, at0).replace(/^(?:(?:tail|musttail|notail|noalias|noundef|nonnull|zeroext|signext|inreg|dso_local|fastcc|coldcc|ccc|cc \d+|align \d+|range\([^)]*\)|dereferenceable(?:_or_null)?\(\d+\))\s+)*/, ''));
    let d = null, g = null, name = callee[0] === '@' ? bare(callee) : null, sg = null;
    if (name?.startsWith('llvm.')) { if (/^llvm\.mem(?:cpy|move)/.test(name)) { const [a, b] = args.slice(0, 2).map((x) => value(x.v).map((y) => ({ y, o: put(y) }))); for (const { o: x, y: x0 } of a) for (const { o: y, y: y0 } of b) copy(x, y, args[2].v, x0, y0); } else if (name.startsWith('llvm.memset')) { for (const x of value(args[0].v)) { const q = put(x); if (user && (!q || q.raw) && !x.a) out.star = true; } } return; }
    if (name !== null) { d = prog.about(m, name); g = prog.find(m, name); sg = d ? sig(d.m.di(d.type)) : null; }
    else { const v = value(callee)[0]; if (v?.t && v.v) { d = method(v.t, v.i); sg = d ? sig(d.m.di(d.type)) : null; } else if (v?.c && calls(real(v.c))) sg = sig(real(v.c)); }
    const list = sg ? lined(args, sg) : args.map(() => ({ t: null, unknown: true })), scope = d ? d.m.di(d.scope) : null, ctor = !!scope && isClass(scope) && last(d.name) === last(scope.name) && !!last(d.name);
    args.forEach((a, i) => { if (a.type !== 'ptr' && a.type !== 'i64') return; const l0 = value(a.v), l = l0.map((x) => put(x) ?? (x.a.open = true, null)).filter(Boolean); if (list[i].sret) return; for (const x of l0) if (x.a && !x.a.t) x.a.open = true; if (name !== null && FREES.test(name)) return;
      const t = real(list[i].t), nothing = list[i].unknown || !t || (points(t) && !real(to(t))); if (!nothing) { use(l, t, false, ctor && i === 0); return; } if (g?.defined && name !== null) { for (const x of l) if (x.c || x.f || x.fresh || x.p !== undefined) out.passes.push([g.id, i, x]); } else for (const x of l) hide(x); });
    if (!res || (type !== 'ptr' && type !== 'i64')) return; const back = sg ? real(sg.back) : null, x = points(back) ? real(to(back)) : null, attrs = `${rest.match(/#\d+/g)?.map((a) => m.attrs[+a.slice(1)] ?? '').join(' ')} ${g ? m.attrs[m.funcs.get(name)?.attrs] ?? '' : ''}`; let r;
    if (ctor) r = value(args[0].v).map(put).filter(Boolean); else if (x) r = [{ c: x, off: 0 }]; else if (/\ballocsize\b/.test(attrs) || /\bnoalias\b/.test(text.slice(0, at0))) r = [FRESH];
    else if (g?.defined) { r = []; for (const b of sums(g).back.values()) { if (b.p !== undefined && args[b.p]) r.push(...value(args[b.p].v).map(put).filter(Boolean)); else if (b.fresh) r.push(FRESH); else r.push(RAW); } } else r = type === 'ptr' || !sg ? [RAW] : back && !points(back) ? [RAW] : []; set(res, r);
  }
  function copy(x, y, n, x0, y0) { if (!x || !y) { const [a, o] = !x ? [x0.a, y] : [y0.a, x]; if (!o) { if (!x && !y) add(x0.a.has, y0.a.has.values()); return; } if (a && !x) add(a.has, inner('ptr', o)); else if (a) for (const v of a.has.values()) place('ptr', [v], o); return; }
    if (x.fresh || y.fresh || x.f || y.f || x.t || y.t) return; const cls = (o) => (o.c ? at(o.c, o.off).filter((t) => !t.table) : []), a = cls(x), b = cls(y); if (a.some((t) => b.some((u) => key(t) === key(u) || (t.tag === 'DW_TAG_array_type' && key(to(t)) === key(u)) || (u.tag === 'DW_TAG_array_type' && key(to(u)) === key(t))))) return;
    const [p, q] = [a.find(isClass), b.find(isClass)]; other(a, null); other(b, null); if (p) dig(p); if (q) out.hides.add(key(q)); if (x.p !== undefined && q) out.kept.add(x.p); if (y.p !== undefined && p === undefined) out.kept.add(y.p); if (!p && !q && user && /^\d+$/.test(n)) out.star = true; }
  const method = (t, i) => { for (const e of t.m.di(t.elements) ?? []) { const d = t.m.di(e ?? -1); if (d?.is === 'DISubprogram' && d.virtualIndex === i && String(d.flags + d.spFlags).includes('irtual')) return d; } for (const e of t.m.di(t.elements) ?? []) { const d = t.m.di(e ?? -1); if (d?.tag === 'DW_TAG_inheritance' && !d.offset) { const r = method(real(to(d)), i); if (r) return r; } } return null; };
  const set = (res, l) => { let v = vals.get(res); if (!v) vals.set(res, v = new Map()); add(v, l.map((o) => put(o)).filter(Boolean)); };

  // What there is, once. Then what goes where, until nothing new turns up.
  const steps = []; for (const l0 of f.body) {
    let l = l0.trim(); if (l.startsWith('#dbg_declare(')) { const p = cut(l.slice(13, close(l, 12))), d = m.di(+p[1].slice(1)), v = operand(p[0]).v, a = vars.get(v); if (p[2] === '!DIExpression()' && a) { const t = real(m.di(d.type)); a.t = t; } continue; } if (l[0] === '#' || l[0] === ';' || /^[-\w."$]+:/.test(l)) continue;
    const e = l.startsWith('%') ? l.indexOf(' = ') : -1, res = e > 0 ? l.slice(0, e) : null; if (e > 0) l = l.slice(e + 3); for (const r of l.matchAll(/@("[^"]*"|[-\w$.]+)/g)) out.refs.add(bare(r[0])); l = l.replace(/(?:, ![\w.]+ ![\d]+)+$/, ''); const [op] = /^\w+/.exec(l) ?? ['']; if (op === 'alloca') { const type = typed(l.slice(7).replace(/^inalloca /, ''))[0].replace(/,$/, ''); const c = type[0] === '%' ? known(type) : []; vars.set(res, { type, t: null, c: c.length === 1 ? c[0] : null, has: new Map() }); continue; } steps.push([res, op, l]); }
  for (let round = 0; more && round < 12; round++) { more = false; for (const [res, op, l] of steps) switch (op) {
    case 'load': { const p = cut(l.slice(5).replace(/^(?:atomic |volatile )+/, '')); set(res, load(p[0], operand(p[1]).v)); break; } case 'store': { const p = cut(l.slice(6).replace(/^(?:atomic |volatile )+/, '')), v = operand(p[0]); store(v.type, v.v, operand(p[1]).v); break; }
    case 'getelementptr': set(res, gep(cut(l.slice(14).replace(/^(?:inbounds |nuw |nusw |inrange\([^)]*\) )+/, '')))); break;
    case 'call': case 'tail': case 'musttail': case 'notail': case 'invoke': call(res, l.replace(/^(?:tail |musttail |notail )?(?:call|invoke) /, '')); break;
    case 'inttoptr': case 'ptrtoint': case 'bitcast': case 'addrspacecast': case 'freeze': { const o = operand(l.slice(op.length + 1).replace(/ to [^ ]+$/, '')), v = value(o.v); set(res, op === 'inttoptr' && !v.length && !/^\d/.test(o.v) ? [RAW] : v); break; }
    case 'phi': set(res, [...l.matchAll(/\[ (.*?), %[^\]]*\]/g)].flatMap((x) => value(x[1]))); break; case 'select': { const p = cut(l.slice(7)); set(res, [...value(operand(p[1]).v), ...value(operand(p[2]).v)]); break; }
    case 'add': case 'sub': case 'and': case 'or': case 'xor': { const p = cut(l.slice(op.length).replace(/^(?: nuw| nsw| disjoint)+/, '').trim()), [a, b] = [value(operand(p[0]).v), value(p[1])], led = (v) => v.some((o) => o.c || o.a || o.f || o.fresh); if (op === 'sub' && led(a) && led(b)) break; const v = led(a) ? a : led(b) ? b : [...a, ...b]; set(res, v.map(put).filter(Boolean).map((o) => (o.c ? { ...o, off: NaN } : o))); break; }
    case 'extractvalue': case 'insertvalue': set(res, cut(l.slice(op.length + 1)).slice(0, op === 'insertvalue' ? 2 : 1).flatMap((x) => value(operand(x).v))); break;
    case 'cmpxchg': case 'atomicrmw': { const p = cut(l.slice(op.length + 1).replace(/^(?:weak |volatile )+/, '').replace(/^(?:xchg|add|sub|and|or|xor|nand|u?max|u?min|u\w+) /, '')), v = operand(p.at(-1).replace(/ (?:seq_cst|acq_rel|acquire|release|monotonic).*$/, '')), ptr = operand(p[0]).v; store(v.type, v.v, ptr); set(res, load(v.type, ptr)); break; }
    case 'catchpad': { const x = /ptr (%[^\],]+)\]/.exec(l)?.[1], a = x && vars.get(x); if (a?.t) dig(points(a.t) ? to(a.t) : a.t); break; }
    case 'ret': { if (l === 'ret void') break; const o = operand(l.slice(4)), v = value(o.v).map((x) => put(x)).filter(Boolean); if (o.type !== 'ptr' && o.type !== 'i64') break; add(out.back, v.map((x) => (x.p !== undefined && x.off !== x.off ? { ...x, p: undefined } : x))); const t = real(s.back); if (points(t) && real(to(t))) use(v, t, false); else if (t || !own) for (const x of v) if (x.p === undefined) hide(x); break; }
    case 'callbr': case 'va_arg': out.lost = true; break; default: } }
  if (own === null && !/^(?:_GLOBAL__|\?\?__[EF])/.test(f.name)) out.quiet = true; return out;
}

/** A file, written as the debug information of the finished program does. */
const place = (f) => `${/^(?:[a-z]:|[\\/])/i.test(f.filename) ? f.filename : `${f.directory}\\${f.filename}`}|${/CSK_(\w)(\w+)/.exec(f.checksumkind)?.slice(1).map((x, i) => (i ? x.toLowerCase() : x)).join('') ?? 'None'}([${(f.checksum?.match(/../g) ?? []).map((x) => parseInt(x, 16).toString(16)).join(', ')}])`;

/** For every function: what it makes out of pointers that do not say it (`digs`), what it hides behind such ones or behind
 *  something more general (`hides`, `ups`), whether it reads plain bytes from somewhere (`star`), and whom it calls or names. */
export function casts(prog) {
  const done = new Map(), now = new Set(), sums = (f) => { let r = done.get(f.id); if (r) return r; if (now.has(f.id)) return { back: new Map(), kept: new Set(), passes: [] }; now.add(f.id); r = follow(prog, f, sums); now.delete(f.id); done.set(f.id, r); return r; }; for (const f of prog.funcs.values()) sums(f);
  // What is handed to a function as nothing in particular is only hidden if that function, or whom it hands it to, keeps it.
  const known = new Map(), keeps = (id, i) => { const k = `${id} ${i}`; let r = known.get(k); if (r !== undefined) return r; known.set(k, false); const d = done.get(id); r = !d || d.kept.has(i) || d.passes.some(([g, j, o]) => o.p === i && keeps(g, j)); known.set(k, r); return r; };
  // One of LLVM's types is one of the program's. If it seems to be two, one of them is not what it is said to be.
  const pairs = new Map(), wrong = new Set(); for (const [id, r] of done) for (const [a, b] of r.pairs) { const mod = prog.mods.indexOf(prog.funcs.get(id).m); for (const [x, y] of [[`${mod} ${a}`, b], [`${mod} = ${b}`, a]]) { const h = pairs.get(x); if (h === undefined) pairs.set(x, y); else if (h !== y) wrong.add(x); } }
  for (const [id, r] of done) { const mod = prog.mods.indexOf(prog.funcs.get(id).m); for (const [a, b] of r.pairs) if (wrong.has(`${mod} ${a}`) || wrong.has(`${mod} = ${b}`)) r.digs.add(b); for (const [g, i, o] of r.passes) if (o.fresh && keeps(g, i)) r.away = true; else if (o.c && keeps(g, i)) { const t = at(o.c, o.off).find(isClass); if (t) r.hides.add(key(t)); } }
  for (const r of done.values()) if (r.away || r.made.size > 1) for (const t of r.made) r.hides.add(t);
  const l = []; for (const [id, r] of done) { const f = prog.funcs.get(id), d = f.m.di(f.dbg), file = d && f.m.di(d.file), refs = new Set(), go = (m, n) => { const g = m.funcs.get(n); if (g) { const h = prog.find(m, n); refs.add(h?.id ?? n); return; } const v = m.globals.get(n); if (!v || !v.constant || v.on) return; v.on = true; for (const x of v.text.matchAll(/@("[^"]*"|[-\w$.]+)/g)) go(m, bare(x[0])); v.on = false; }; for (const n of r.refs) go(f.m, n);
    l.push({ id, name: f.name, own: f.own, file: file ? place(file) : '', line: d ? d.scopeLine ?? d.line ?? 0 : 0, digs: [...r.digs], hides: [...r.hides], ups: [...r.ups.keys()].map((x) => x.split('\t')), star: r.star, lost: r.lost, refs: [...refs] }); }
  return Object.assign(l, { shapes: shapes(prog, new Set(l.flatMap((f) => [...f.digs, ...f.hides, ...f.ups.flat()]))) });
}
/** How these types lie in memory, as this compiler sees it: the finished program does not know a type that is only seen behind casts. */
function shapes(prog, want) {
  const out = new Map(), shape = (t, d = 0) => { t = real(t); if (!t) return 'void'; if (points(t) || calls(t) || d > 24) return key(t); if (t.tag === 'DW_TAG_array_type') return `[${t.size} ${shape(to(t), d + 1)}]`; if (!isClass(t)) return `${key(t)}${t.elements === undefined ? '' : (t.m.di(t.elements) ?? []).map((e) => t.m.di(e ?? -1)).map((e) => `${e?.name}=${e?.value}`)}`;
    return `{${t.size} ${(t.m.di(t.elements) ?? []).map((e) => t.m.di(e ?? -1)).map((e) => (!e || String(e.flags).includes('StaticMember') ? '' : e.is === 'DIDerivedType' && (e.tag === 'DW_TAG_member' || e.tag === 'DW_TAG_inheritance') ? `${e.name ?? ''}@${e.offset ?? 0}+${e.size ?? 0}:${shape(to(e), d + 1)}` : e.is === 'DISubprogram' && e.virtualIndex !== undefined && e.virtualIndex < 1 << 30 ? `${e.name}()${e.virtualIndex}` : '')).filter(Boolean)}}`; };
  const print = (s) => createHash('sha256').update(s.replace(/\?A0x[0-9A-F]{8}|(?<=<lambda_)\d+/g, '')).digest('hex').slice(0, 16);
  for (const m of prog.mods) for (const [n, s] of m.structs) { const k = `name:${n.replace(/^%"?(?:struct|class|union)\.|^%"?|"$/g, '')}`; if (want.has(k) && !out.has(k)) out.set(k, print(s)); }
  for (const m of prog.mods) m.meta.forEach((x, n) => { if (!x.includes('!DICompositeType(tag: DW_TAG_') || x.includes('DIFlagFwdDecl')) return; const i = x.indexOf(', identifier: "'), own = i < 0 ? null : x.slice(i + 15, x.indexOf('"', i + 15)); if (own !== null && !own.includes('\\') && !want.has(own)) return; const t = m.di(n), k = key(t); if (want.has(k) && !out.has(k)) out.set(k, print(shape(t))); });
  return out;
}
/** The same as text, for whoever compares two builds. Files are written with a print of their content, so that nobody takes this for something it does not belong to. */
export function evidence(list) {
  const types = new Map(), num = (t) => { let n = types.get(t); if (n === undefined) types.set(t, n = types.size); return n; }, at = new Map(list.map((f, i) => [f.id, i])), l = (x) => x.join(' ');
  const rows = list.map((f) => ['f', f.name, f.own ? 1 : 0, f.file, f.line, (f.star ? '*' : '') + (f.lost ? '?' : ''), l(f.digs.map(num)), l(f.hides.map(num)), l(f.ups.map(([a, b]) => `${num(a)}>${num(b)}`)), l(f.refs.map((r) => at.get(r)).filter((r) => r !== undefined))].join('\t')); return [...[...types.keys()].map((t) => `t\t${t}\t${list.shapes.get(t) ?? ''}`), ...rows].join('\n');
}
