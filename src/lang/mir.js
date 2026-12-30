// The facts of a Rust program, read from what the compiler itself makes of it.
//
// rustc can print a program in its own small language (`--emit=mir`): macros, patterns, loops, `?` and
// closures are gone, every value has a type, and some fifteen kinds of line are left. So nothing about Rust's
// syntax has to be known or learned here. Library functions have no body in there, but Rust promises
// something about them: a function that works for any `T` cannot make a `T` up. Whatever comes out of
// `Vec<i64>::pop` was put into such a place before, so the types alone say where values go.
const HOLE = { hole: 1 }, NUM = /^(?:[iu](?:8|16|32|64|128|size)|f(?:16|32|64|128))$/, op = (o, a, t) => ({ op: o, a, ...(t ? { t } : {}) });
/** Splits at a sign, but not inside brackets or texts. */
export function split(s, sep = ',') {
  const out = []; let d = 0, from = 0, q = false;
  for (let i = 0; i < s.length; i++) { const c = s[i]; if (q) { if (c === '\\') i++; else if (c === '"') q = false; continue; } if (c === '"') { q = true; continue; } if ('([{<'.includes(c)) d++; else if (')]}'.includes(c) || c === '>' && s[i - 1] !== '-' && s[i - 1] !== '=') d--; else if (!d && s.startsWith(sep, i)) { out.push(s.slice(from, i).trim()); from = i + sep.length; i += sep.length - 1; } }
  const last = s.slice(from).trim(); if (last || out.length) out.push(last); return out.filter((x) => x);
}
const close = (s, i) => { let d = 0, q = false; for (; i < s.length; i++) { const c = s[i]; if (q) { if (c === '\\') i++; else if (c === '"') q = false; continue; } if (c === '"') q = true; else if ('([{<'.includes(c)) d++; else if (')]}'.includes(c) || c === '>' && s[i - 1] !== '-' && s[i - 1] !== '=') { if (!--d) return i; } } return s.length; };
/** A type without what does not matter here: references, boxes, lifetimes and where its name comes from. */
const types = new Map();
export function type(t) {
  t = t.trim(); let r = types.get(t); if (r) return r; let s = t.replace(/^for<[^>]*>\s*/, ''), m;
  while ((m = s.match(/^(?:&(?:'\w+\s+)?(?:mut\s+)?|\*(?:const|mut)\s+)/))) s = s.slice(m[0].length); s = s.trim();
  if (s.startsWith('{closure@') || s.startsWith('{async ') || s.startsWith('{coroutine')) r = { name: s, args: [], closure: true };
  else if (s[0] === '(') { const a = split(s.slice(1, -1)); r = { name: '()', args: a.map(type) }; }
  else if (s[0] === '[') { const a = split(s.slice(1, -1), ';'); r = { name: '[]', args: [type(a[0])] }; }
  else if (/^(?:dyn |impl |unsafe |extern |fn\b|\{)/.test(s)) r = { name: s.replace(/'\w+/g, "'_"), args: [], open: true };
  else { const i = s.indexOf('<'), path = i < 0 ? s : s.slice(0, i), a = i < 0 ? [] : split(s.slice(i + 1, close(s, i))).filter((x) => !/^'/.test(x)); const name = path.replace(/::$/, ''), last = name.split('::').at(-1); r = last === 'Box' || last === 'Pin' || last === 'ManuallyDrop' || last === 'MaybeUninit' ? type(a[0] ?? '()') : { name: last, full: name, args: a.map(type), ...(/<'/.test(s) ? { life: true } : {}) }; }
  r.num = NUM.test(r.name); r.kind = r.num ? 'n' : r.name === 'bool' ? 'b' : r.name === 'str' || r.name === 'String' ? 's' : null; types.set(t, r); return r;
}
const whole = (t) => t.num && t.name[0] !== 'f';
const text = (t) => (t.args.length ? `${t.name}<${t.args.map(text)}>` : t.name);
const long = (t) => (t.name === '()' ? `(${t.args.map(long)})` : t.name === '[]' ? `[${long(t.args[0])}]` : `${t.full ?? t.name}${t.args.length ? `<${t.args.map(long)}>` : ''}`);
const STD = new Set('Vec VecDeque HashMap HashSet BTreeMap BTreeSet BinaryHeap LinkedList Option Result Rc Arc Weak Cell RefCell Ref RefMut Mutex MutexGuard RwLock RwLockReadGuard RwLockWriteGuard OnceCell OnceLock LazyLock LocalKey Cow Range RangeInclusive Iter IterMut IntoIter Entry OccupiedEntry VacantEntry ControlFlow Poll'.split(' '));

const BIN = { Add: '+', Sub: '-', Mul: '*', Div: '/', Rem: '%', AddWithOverflow: '+', SubWithOverflow: '-', MulWithOverflow: '*', AddUnchecked: '+', SubUnchecked: '-', MulUnchecked: '*', Eq: '==', Ne: '!=', Lt: '<', Le: '<=', Gt: '>', Ge: '>=', Offset: null, Cmp: 'call:order' };
/** Plain arithmetic that has a name. Everything else that takes numbers and has no body is only known by its name. */
const NAMED = { round: ['round'], floor: ['floor'], ceil: ['ceil'], trunc: ['trunc'], abs: ['abs'], unsigned_abs: ['abs'], min: ['min'], max: ['max'], powi: ['**'], powf: ['**'], pow: ['**'], neg: ['neg'], add: ['+'], sub: ['-'], mul: ['*'], div: ['/'], rem: ['%'], wrapping_add: ['+'], wrapping_sub: ['-'], wrapping_mul: ['*'], saturating_add: ['+'], saturating_sub: ['-'], saturating_mul: ['*'], checked_add: ['+'], checked_sub: ['-'], checked_mul: ['*'], checked_div: ['/'], div_euclid: ['floor/'], rem_euclid: ['%'], abs_diff: ['abs-'], midpoint: ['mid'], eq: ['=='], ne: ['!='], lt: ['<'], le: ['<='], gt: ['>'], ge: ['>='], partial_cmp: ['call:order'], cmp: ['call:order'], total_cmp: ['call:order'], is_positive: ['>0'], is_negative: ['<0'] };
const SAME = /^(?:from|into|try_from|try_into|clone|copied|cloned|to_owned|deref|deref_mut|borrow|borrow_mut|as_ref|as_mut|unwrap|expect|default_?|identity|black_box|must_use|copy_from_slice|clone_from|clone_into|as_deref|branch|from_residual|from_output|into_iter|iter|iter_mut|into_future|poll|get|to_vec|read|write|replace|take|swap)$/;
const ASSIGN = { add_assign: '+', sub_assign: '-', mul_assign: '*', div_assign: '/', rem_assign: '%' }, FMT = /Argument::<[^>]*>::new_(\w+)::<|Argument::new_(\w+)::</;

class Node {
  constructor(f, t) { this.up = null; this.f = f; this.t = t; this.kids = new Map(); this.writes = []; this.reads = []; this.outside = false; this.name = null; this.temp = true; }
  get root() { let r = this; while (r.up) r = r.up; if (this.up && this.up !== r) this.up = r; return r; }
}

/** Reads the printed text into functions with their blocks. */
export function parse(src, unit = '') {
  const fns = [], lines = src.split(/\r?\n/), consts = new Map(); let f = null, b = null;
  for (let i = 0; i < lines.length; i++) { const l = lines[i], s = l.trim();
    if (!f) { let m; if (/^(?:fn|const|static|promoted)\b/.test(l) && l.endsWith('{')) {
      if (l.startsWith('fn ')) { let h = l.slice(3); const at = head(h); if (!at) continue; f = { unit, path: at.path, params: at.params, locals: new Map([[0, at.back], ...at.params.map((p, k) => [k + 1, p])]), names: new Map(), blocks: [], ret: at.back }; }
      else if ((m = l.match(/^(?:const|static(?: mut)?|promoted)\s+(.+)$/))) { const eq = l.lastIndexOf('= {'), colon = top(l, eq); f = { unit, path: l.slice(l.indexOf(' ') + 1, colon).replace(/^mut /, '').trim(), params: [], const: true, ret: l.slice(colon + 1, eq).trim(), locals: new Map(), names: new Map(), blocks: [] }; f.locals.set(0, f.ret); }
      } continue; }
    if (l === '}') { if (f.const) consts.set(f.path, f); fns.push(f); f = b = null; continue; }
    if (!s || s === '}' || s.startsWith('scope ')) continue; let m;
    if ((m = s.match(/^let (?:mut )?_(\d+): (.*);$/))) { f.locals.set(+m[1], m[2]); continue; }
    if ((m = s.match(/^debug (.+?) => _(\d+);/))) { f.names.set(+m[2], m[1]); continue; }
    if ((m = s.match(/^bb\d+(?: \((\w+)\))?: \{$/))) { b = m[1] === 'cleanup' ? null : []; if (b) f.blocks.push(b); continue; }
    if (b && !/^(?:Storage|FakeRead|nop|Retag|Coverage|PlaceMention|AscribeUserType|BackwardIncompatible)/.test(s)) b.push(s); }
  return fns;
}
const top = (l, end) => { let d = 0; for (let i = 0; i < end; i++) { const c = l[i]; if ('([{<'.includes(c)) d++; else if (')]}'.includes(c) || c === '>' && l[i - 1] !== '-') d--; else if (!d && c === ':' && l[i + 1] === ' ' && l[i - 1] !== ':') return i; } return end; };
const head = (h) => { let i = 0; for (;;) { i = h.indexOf('(', i); if (i < 0) return null; if (/^\((?:_1: |\) )/.test(h.slice(i, i + 5)) ) break; i++; } const e = close(h, i), params = split(h.slice(i + 1, e)).map((p) => p.replace(/^_\d+: /, '')); return { path: h.slice(0, i), params, back: h.slice(e + 1).replace(/^ -> /, '').replace(/ \{$/, '').trim() || '()' }; };
const last = (p) => { const l = split(p.replace(/::</g, '<'), '::').map((x) => x.replace(/<.*$/s, '')); return l.at(-1) || l.at(-2) || p; };

/** Texts in what `format!` makes: its pieces, with a gap where a value goes. */
function pieces(raw) {
  const bytes = []; for (let i = 0; i < raw.length; i++) { if (raw[i] !== '\\') { bytes.push(...Buffer.from(raw[i])); continue; } const c = raw[++i]; if (c === 'x') { bytes.push(parseInt(raw.slice(i + 1, i + 3), 16)); i += 2; } else bytes.push({ n: 10, r: 13, t: 9, 0: 0 }[c] ?? c.charCodeAt(0)); }
  const out = []; let i = 0; while (i < bytes.length && bytes[i]) { const b = bytes[i++]; if (b < 0x80) { out.push(Buffer.from(bytes.slice(i, i + b)).toString()); i += b; } else if (b === 0x80) { const n = bytes[i] | bytes[i + 1] << 8; i += 2; out.push(Buffer.from(bytes.slice(i, i + n)).toString()); i += n; } else { if (b & 1) i += 4; if (b & 2) i += 2; if (b & 4) i += 2; if (b & 8) i += 2; out.push(null); } } return out;
}

export class Mir {
  constructor(files) {
    this.fns = files.flatMap((f) => parse(f.text, f.id)); this.shared = new Map(); this.by = new Map(); this.closures = new Map(); this.blind = {}; this.calls = new Map(); this.lost = new Map();
    for (const f of this.fns) { f.last = last(f.path); f.nodes = new Map(); f.label = this.label(f); if (f.const) continue; const l = this.by.get(f.last); if (l) l.push(f); else this.by.set(f.last, [f]); if (/closure#\d+\}$/.test(f.path)) { const t = type(f.params[0] ?? '()'); if (t.closure) this.closures.set(t.name, f); } }
    this.consts = new Map(this.fns.filter((f) => f.const).map((f) => [f.path.replace(/<impl at [^>]*>/g, '<impl>'), f])); this.fields = new Map();
  }
  /** What a function is called wherever it stands in its file. */
  label(f) { const own = f.path.match(/<impl at [^>]*>/) ? type(f.params[0] ?? f.ret) : null, p = f.path.replace(/<impl at [^>]*>/g, () => { const s = own?.kind || !own || own.closure ? type(f.ret) : own; return text(s.closure ? type('()') : s).replace(/@[^}]*/, ''); }); return `${f.unit}::${p}`.replace(/\{closure@[^}]*\}/g, '{closure}'); }

  // ---- places
  one(a, b) { a = a.root; b = b.root; if (a === b || a.shared && b.shared || a.t?.open !== b.t?.open && (a.shared || b.shared)) return a; if (!a.t || !b.t || a.t.kind !== b.t.kind) { if (a.t && b.t && (a.t.kind || b.t.kind)) return a; } if (a.shared && !b.shared) [a, b] = [a, b]; else if (b.shared) [a, b] = [b, a]; b.up = a; a.writes.push(...b.writes); a.reads.push(...b.reads); a.outside ||= b.outside; a.temp &&= b.temp; a.name ??= b.name; a.t ??= b.t; a.items ??= b.items; a.shown ??= b.shown; a.bytes ??= b.bytes; for (const [k, n] of b.kids) { const o = a.kids.get(k); if (o) this.one(o, n); else a.kids.set(k, n); } return a; }
  /** Things of a type of the program's own are all alike; a list or an option is what is in it. */
  own(t) { return !t.kind && !t.closure && !t.open && !/^(?:std|core|alloc)::/.test(t.full ?? '') && !(t.life && /^(?:Arguments?|Formatter)$/.test(t.name)) && t.name !== '()' && t.name !== '[]' && !t.args.length; }
  node(t, f) { if (this.own(t)) { const k = t.full.includes('::') && !/^(?:crate|self)::/.test(t.full) ? t.name : t.name; let n = this.shared.get(k); if (!n) { this.shared.set(k, n = new Node(null, t)); n.shared = true; n.temp = false; n.name = k; } return n; } return new Node(f, t); }
  kid(n, k, t) { n = n.root; k = String(k); let c = n.kids.get(k); if (!c) { c = this.node(t, n.f); if (!c.shared) { c.temp = n.temp; if (n.name) c.name = `${n.name}.${k}`; } n.kids.set(k, c); } return c.root; }
  local(f, i) { let n = f.nodes.get(i); if (!n) { n = this.node(type(f.locals.get(i) ?? '()'), f); f.nodes.set(i, n); if (!n.shared) n.name ??= f.const && !i ? f.label : null; if (f.const && !i && !/promoted/.test(f.path) && !n.shared) n.temp = false; } return n.root; }
  /** `((*_1).2: i64)` */
  place(s, f) {
    s = s.trim(); let m; if ((m = s.match(/^_(\d+)$/))) return this.local(f, +m[1]);
    if (s[0] === '(' && close(s, 0) === s.length - 1) { const x = s.slice(1, -1).trim(); if (x[0] === '*') return this.place(x.slice(1), f); const c = top(x, x.length); if (c < x.length) { const p = x.slice(0, c), t = type(x.slice(c + 2)), d = p.lastIndexOf('.'); return this.field(this.place(p.slice(0, d), f), p.slice(d + 1), t); } const as = x.match(/^(.*) as (?:variant#)?(\w+)$/s); if (as) { const n = this.place(as[1], f); n.variant = as[2]; return Object.assign(Object.create(null), { of: n, variant: as[2] }); } return this.place(x, f); }
    if (s.endsWith(']')) { let d = 0, i = s.length - 1; for (; i >= 0; i--) { if (s[i] === ']') d++; else if (s[i] === '[' && !--d) break; } const n = this.real(this.place(s.slice(0, i), f)); const x = s.slice(i + 1, -1); if (/^_\d+$/.test(x)) this.sink('key', f, { e: this.get(this.place(x, f)) }); if (/:/.test(x)) return n; return this.kid(n, 0, n.t?.args[0] ?? type('()')); }
    if (s[0] === '*') return this.place(s.slice(1), f); const st = s.match(/^\{?(?:const )?(.*)$/)[1]; return this.fixed(st, f);
  }
  real(p) { return p.of ? p.of.root : p.root; }
  field(p, k, t) {
    const n = this.real(p), v = p.variant, g = n.t?.args ?? []; if (n.t?.name === '()' && !n.t.closure) return this.kid(n, k, t); if (n.t?.closure) return this.kid(n, k, t);
    if (!this.own(n.t ?? type('()')) && STD.has(n.t?.name) || n.t?.full?.startsWith('std::')) { const w = text(t), i = v === 'Err' || v === 'Break' && n.t.name === 'ControlFlow' ? g.findIndex((x, j) => j === (v === 'Err' ? 1 : 0)) : v === 'Continue' ? 1 : g.findIndex((x) => text(x) === w); if (i >= 0 && g[i]) return this.kid(n, i, t); }
    return this.kid(n, `${v ? v + '.' : ''}${k}`, t);
  }
  fixed(name, f) { const k = name.replace(/<impl at [^>]*>/g, '<impl>'); let c = this.consts.get(k); if (!c) { const l = split(k.replace(/::</g, '<'), '::'); for (const [p, x] of this.consts) { const q = split(p, '::'); if (q.at(-1) === l.at(-1) && (q.length < 2 || l.length < 2 || /promoted/.test(q.at(-1)) ? this.near(q, l, f, x) : true)) { c = x; break; } } } if (c) return this.local(c, 0); return null; }
  near(q, l, f, x) { return !/promoted/.test(q.at(-1)) || x.path.replace(/::promoted.*$/, '') === f.path; }

  // ---- values
  get(n) { n = this.real(n); return { loc: n }; }
  constant(s, f) {
    s = s.trim(); let m; if ((m = s.match(/^(-?[\d.]+(?:[eE][+-]?\d+)?)_?(?:[iuf]\d+|[iu]size)?$/))) return { e: { n: Number(m[1]) }, t: 'n' }; if (s === 'true' || s === 'false') return { e: { n: s === 'true' ? 1 : 0 }, t: 'b' };
    if ((m = s.match(/^b?"((?:[^"\\]|\\.)*)"$/s))) return { e: { s: m[1] }, t: 's', bytes: s[0] === 'b' ? m[1] : undefined }; if ((m = s.match(/^(?:std::|core::)?([iuf]\w+)(?:::<impl \w+>)?::(MIN|MAX|EPSILON|INFINITY|NAN|NEG_INFINITY|BITS)$/))) return { e: { in: `${m[1]}.${m[2]}`, t: 'n' }, t: 'n' };
    if (s.startsWith('ZeroSized: ')) return { node: this.node(type(s.slice(11)), f) }; const n = this.fixed(s, f); if (n) return { node: n, e: n.t?.kind ? { loc: n } : undefined, t: n.t?.kind }; return { said: s };
  }
  value(s, f) { s = s.trim().replace(/^no_retag /, ''); if (/^(?:copy|move) /.test(s)) { const n = this.real(this.place(s.slice(5), f)); return { node: n, t: n.t?.kind, e: n.t?.kind ? { loc: n } : undefined }; } if (s.startsWith('const ')) return this.constant(s.slice(6), f); const n = /^_\d+$/.test(s) ? this.local(f, +s.slice(1)) : null; return n ? { node: n, t: n.t?.kind, e: n.t?.kind ? { loc: n } : undefined } : { said: s }; }
  put(n, v, f) { n = this.real(n); if (!n) return; if (v.bytes !== undefined) n.bytes = v.bytes; if (n.t?.kind) { if (v.e) n.writes.push({ e: v.e, at: f.label }); else if (v.out) { n.outside = true; } else if (v.node && !v.node.root.t?.kind) n.writes.push({ e: { in: `a part of ${v.node.root.t?.name}` }, at: f.label }); return; } if (v.node && !v.node.root.t?.kind) this.one(n, v.node); }
  sink(o, f, ...vs) { const a = vs.filter((v) => v?.e).map((v) => v.e); if (!a.length) return; const e = o === null ? a[0] : op(o, a); this.sinks.push({ e, at: f.label, soft: a.length === 1 && a[0].loc && o !== 'if' }); }
  whole(int, e) { return int && !('n' in e && Number.isInteger(e.n)) ? op('trunc', [e]) : e; }

  /** Every number or text a value holds that is not in a type of the program's own. */
  slots(n, t = n.root.t, d = 0, out = []) { n = n.root; if (!t || d > 5) return out; if (t.kind) { out.push(n); return out; } if (this.own(t)) return out; if (t.closure || t.open) return out; const it = this.adapter(t); if (it) { if (it.fn) { const r = this.local(it.fn, 0); this.slots(r, r.t, d + 1, out); } else this.slots(this.kid(n, 'item', it.t), it.t, d + 1, out); return out; } t.args.forEach((a, i) => { if (!a.closure) this.slots(this.kid(n, i, a), a, d + 1, out); }); return out; }
  /** A chain of iterators gives what its last closure gives, or else what went in. */
  adapter(t) { if (!/^(?:Map|MapWhile|FilterMap|FlatMap|Scan|FromFn|Successors|RepeatWith|Unfold)$/.test(t.name)) return null; const c = t.args.find((a) => a.closure), fn = c && this.closures.get(c.name); return fn ? { fn } : null; }

  // ---- code
  run() {
    this.sinks = []; this.hung = new Map(); for (const f of this.fns) for (const b of f.blocks) for (const s of b) try { this.line(s, f); } catch (e) { if (!(e instanceof TypeError || e instanceof RangeError)) throw e; if (process.env.MIR) console.error(f.path, s, e.stack.split('\n').slice(0, 3).join(' ')); this.dim('a line that cannot be read', f, [], s.replace(/_\d+/g, '_').slice(0, 80)); }
    // Shown somewhere, but it could not be told in which text.
    for (const [v, f] of this.hung) this.sink('text', f, v);
  }
  line(s, f) {
    let m; if ((m = s.match(/^switchInt\((.*?)\) -> /))) return this.sink('if', f, this.value(m[1], f)); if (/^(?:goto|return|unreachable|resume|drop\(|assert\(|falseEdge|falseUnwind|discriminant\(|yield|coroutine_drop|unwind|terminate)/.test(s)) return;
    const eq = this.equals(s); if (eq < 0) { if (/\) -> (?:unwind|\[)/.test(s)) this.call(null, s, f); return; } const to = this.place(s.slice(0, eq), f), r = s.slice(eq + 3).replace(/;$/, ''); if (/ -> (?:\[return: |unwind |bb\d)/.test(r) && !/^(?:copy|move|const) /.test(r)) return this.call(to, r, f);
    this.put(to, this.made(r, f, this.real(to)), f);
  }
  equals(s) { let d = 0; for (let i = 0; i < s.length; i++) { const c = s[i]; if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) d--; else if (!d && s.startsWith(' = ', i)) return i; } return -1; }
  made(r, f, to) {
    let m; if ((m = r.match(/^&(?:raw )?(?:mut |const |fake shallow |fake )?(.*)$/s))) { const n = this.real(this.place(m[1], f)); return { node: n, t: n.t?.kind, e: n.t?.kind ? { loc: n } : undefined, ref: true }; }
    if (/^(?:copy|move|const|no_retag) /.test(r)) { const as = this.cast(r); if (!as) return this.value(r, f); const v = this.value(as[0], f), t = type(as[1]); if (v.t && t.kind) return { ...v, t: t.kind, e: t.num && v.t === 'n' && /^[iu]/.test(t.name) && /FloatToInt/.test(as[2]) ? op('trunc', [v.e]) : v.e }; return v; }
    if ((m = r.match(/^(\w+)\((.*)\)$/s)) && m[1] in BIN) { const [a, b] = split(m[2]).map((x) => this.value(x, f)), o = BIN[m[1]]; if (!o) return a; if (!a.e || !b.e) return {}; const int = !/^f/.test(this.kindOf(split(m[2]), f)); let e = op(o, [a.e, b.e]); if (o === '/') e = this.whole(int, e); if (/^[=!<>]/.test(o)) { if (!/::MIN$/.test(r.slice(0, -1))) this.sink(o, f, a, b); return { e, t: 'b' }; } if (/WithOverflow/.test(m[1]) && to) { this.put(this.kid(to, '0', type(this.kindOf(split(m[2]), f))), { e }, f); return {}; } return { e, t: 'n' }; }
    if ((m = r.match(/^(Neg|Not)\((.*)\)$/s))) { const v = this.value(m[2], f); return v.e ? { e: op(m[1] === 'Neg' ? '-' : '!', [v.e]), t: v.t } : {}; }
    if ((m = r.match(/^(BitAnd|BitOr|BitXor|Shl|Shr|ShlUnchecked|ShrUnchecked)\((.*)\)$/s))) { const v = split(m[2]).map((x) => this.value(x, f)); if (v.every((x) => x.e)) { if (v[0].t === 'n') this.dim(m[1], f, v, m[1]); return { e: op(`call:${m[1]}`, v.map((x) => x.e), v[0].t), t: v[0].t }; } return {}; }
    if (/^(?:discriminant|Len|PtrMetadata|SizeOf|AlignOf|CopyForDeref|UnaryOp|deref_copy)\b/.test(r)) { m = r.match(/^\w+ ?\(?(.*?)\)?$/s); if (/^(?:CopyForDeref|deref_copy)/.test(r)) return this.value('copy ' + m[1], f); return { e: { in: 'a size' , t: 'n' }, t: 'n', size: true }; }
    if (r[0] === '(' || r[0] === '[') { const l = r[0] === '[' && /;[^,]*\]$/.test(r) ? [split(r.slice(1, -1), ';')[0]] : split(r.slice(1, -1)), items = l.map((x) => { const v = this.value(x, f); return { ...v, shown: v.node?.root.shown }; }); l.forEach((x, i) => { const t = to?.t?.args[r[0] === '[' ? 0 : i]; if (t && to) this.put(this.kid(to, r[0] === '[' ? 0 : String(i), t), this.value(x, f), f); }); if (to) to.items = items; return {}; }
    // A thing being made: `Item { name: move _8, price: copy _4 }`, `Option::<i64>::Some(copy _4)`
    if ((m = r.match(/^(.*?) \{ (.*) \}$/s)) && to) { const list = split(m[2]), variant = to.t && last(m[1]) !== to.t.name && !to.t.closure ? last(m[1]) : null; list.forEach((x, i) => { const c = top(x, x.length), key = x.slice(0, c), v = this.value(x.slice(c + 2), f), n = this.field(variant ? { of: to, variant } : to, String(i), v.node?.root.t ?? type(v.t === 'n' ? this.kindOf([x.slice(c + 2)], f) : v.t === 'b' ? 'bool' : v.t === 's' ? 'str' : '()')); if (n) { n.root.key ??= key; if (!to.t?.closure) this.fields.set(`${to.name}.${variant ? variant + '.' : ''}${i}`, `${to.name}.${key}`); this.put(n, v, f); } }); return {}; }
    if ((m = r.match(/^(.*)\((.*)\)$/s)) && to && !/ as /.test(m[1])) { const variant = last(m[1]); split(m[2]).forEach((x, i) => { const v = this.value(x, f), t = v.node?.root.t ?? type(v.t === 'n' ? this.kindOf([x], f) : v.t === 'b' ? 'bool' : v.t === 's' ? 'str' : '()'); this.put(this.field({ of: to, variant: variant === to.t?.name ? undefined : variant }, String(i), t), v, f); }); return {}; }
    return {};
  }
  cast(r) { let d = 0; const p = r.lastIndexOf(' ('); if (p < 0 || !/\)$/.test(r)) return null; for (let i = 0; i < p; i++) { const c = r[i]; if ('([{<'.includes(c)) d++; else if (')]}'.includes(c) || c === '>' && r[i - 1] !== '-') d--; else if (!d && r.startsWith(' as ', i)) return [r.slice(0, i), r.slice(i + 4, p), r.slice(p + 2, -1)]; } return null; }
  kindOf(l, f) { for (const x of l) { const m = x.match(/(?:_|\d)([iuf](?:8|16|32|64|128|size))$/); if (/^const /.test(x) && m) return m[1]; if (/^(?:copy|move) /.test(x)) { const n = this.real(this.place(x.slice(5), f)); if (n.t?.num) return n.t.name; } } return 'i64'; }
  dim(what, f, vs, more = '') { const a = vs.filter((v) => v?.e).map((v) => v.e); this.dims.push({ what, more, at: f.label, a }); }

  call(to, r, f) {
    const end = this.args(r); if (!end) return; const name = r.slice(0, end[0]), list = split(r.slice(end[0] + 1, end[1])), a = list.map((x) => this.value(x, f)), fn = last(name); let m;
    if (/^(?:copy|move) /.test(name)) { for (const v of a) this.away('call:a function value', v, f); if (to) to.root && this.fromOutside(to, f); return; }
    if ((m = name.match(FMT))) { const n = to && this.real(to); if (n) n.shown = a[0]; if (a[0]?.e) this.hung.set(a[0], f); else for (const s of a[0]?.node ? this.slots(a[0].node) : []) this.sink('text', f, { e: { loc: s } }); return; }
    if (/\bArguments(?:<[^>]*>>)?::(?:<[^>]*>::)?(?:new|from_str|new_v1|new_const|new_v1_formatted)/.test(name)) return this.format(a, list, f);
    // Closures of this program run with what the function they are given to has in hand.
    const bodies = this.bodies(name, fn, a, f); if (bodies.length) { for (const x of bodies) { const b = this.forTypes(x, a, list, to && this.real(to), f); b.params.forEach((_, i) => { if (a[i]) this.put(this.local(b, i + 1), a[i], f); }); if (to) { const n = this.real(to), back = this.local(b, 0); if (n.t?.kind) n.writes.push({ e: { loc: back }, at: f.label }); else this.one(n, back); } b.called = true; } return; }
    const cs = a.map((v) => v.node?.root.t).filter((t) => t?.closure).map((t) => this.closures.get(t.name)).filter(Boolean), data = a.filter((v) => v.node && !v.node.root.t?.closure || v.e), out = to && this.real(to), gen = this.generic(name), nums = a.filter((v) => v.e && v.t === 'n');
    if (ASSIGN[fn] && a.length === 2 && a[0].e && a[1].e) { a[0].node && this.put(a[0].node, { e: this.whole(ASSIGN[fn] === '/' && !/^f/.test(a[0].node.root.t.name), op(ASSIGN[fn], [a[0].e, a[1].e])) }, f); return; }
    if (out?.t && a.length && a.every((v) => v.e && v.t === 'n') && NAMED[fn]) { const x = a.map((v) => v.e), int = !/^f/.test(this.kindOf(list, f)), [k] = NAMED[fn], e = k === 'neg' ? op('-', x) : k === 'floor/' ? op('floor', [op('/', x)]) : k === 'abs-' ? op('abs', [op('-', x)]) : k === 'mid' ? op('/', [op('+', x), { n: 2 }]) : k === '>0' || k === '<0' ? op(k[0], [x[0], { n: 0 }]) : k === '/' ? this.whole(int, op('/', x)) : op(k, x); if (/^[=!<>]/.test(e.op) || k === 'call:order') { this.sink(e.op, f, ...a, ...(x.length < 2 ? [{ e: { n: 0 } }] : [])); if (out.t.kind) out.writes.push({ e, at: f.label }); return; } for (const s of out.t.kind ? [out] : this.slots(out)) if (s.root.t.kind === 'n') s.root.writes.push({ e, at: f.label }); return; }
    if (fn === 'default' && out) { for (const s of this.slots(out)) if (s.root.t?.kind === 'n') s.root.writes.push({ e: { n: 0 }, at: f.label }); return; }
    if (fn === 'sum' && out?.t?.kind) { for (const v of data) for (const s of this.slots(v.node)) if (s.root.t.kind === out.t.kind) out.writes.push({ e: op('+', [{ loc: out }, { loc: s.root }]), at: f.label }); out.writes.push({ e: { n: 0 }, at: f.label }); return; }
    if (fn === 'to_string' && a.length === 1 && a[0].e) { this.sink('text', f, a[0]); if (out) this.put(out, { e: op('text', [a[0].e]), t: 's' }, f); return; }
    if (!a.length && !out?.t?.kind && /^(?:new|with_capacity|empty|const_new)$/.test(fn)) return;
    if (cs.length || gen.length || SAME.test(fn) || !nums.length) return this.through(fn, a, cs, out, gen, f, name);
    this.strange(name, fn, a, out, f);
  }
  /** Nothing is known but its name: numbers that go in are shown to it, and what comes out is its own. */
  strange(name, fn, a, out, f) { const said = `call:${this.short(name)}`, e = a.map((v) => v.e).filter(Boolean); for (const v of a) this.away(said, v, f); if (a.some((v) => v.t === 'n' && !('n' in v.e))) this.dim(said, f, a, this.short(name)); if (out) for (const s of out.t?.kind ? [out] : this.slots(out)) s.root.writes.push({ e: e.length ? op(said, e, s.root.t.kind === 'n' ? 'n' : undefined) : { in: said }, at: f.label }); }
  short(n) { return n.replace(/::<[^()]*?>(?=::|$)/g, '').replace(/<impl at [^>]*>/g, '').replace(/\{closure@[^}]*\}/g, '{closure}').replace(/'\w+/g, "'_"); }
  away(what, v, f) { if (v.e) return this.sink(what, f, v); if (v.node && !v.node.root.t?.closure) for (const s of this.slots(v.node)) { this.sink(what, f, { e: { loc: s.root } }); s.root.outside ||= false; } }
  fromOutside(to, f) { const n = this.real(to); for (const s of n.t?.kind ? [n] : this.slots(n)) s.root.outside = true; void f; }
  generic(name) { const out = []; const go = (t) => { if (t.num || t.kind) out.push(t.name); t.args.forEach(go); }; for (const m of name.matchAll(/</g)) { const e = close(name, m.index); for (const x of split(name.slice(m.index + 1, e)).flatMap((y) => split(y, ' as '))) if (!/^'/.test(x)) go(type(x)); } return [...new Set(out)]; }
  /** A library function that works for any type hands values on. Which ones is a matter of their types. */
  through(fn, a, cs, out, gen, f, name) {
    const have = a.filter((v) => (v.node && !v.node.root.t?.closure) || v.e), into = out ? (out.t?.kind ? [out] : this.slots(out)) : [], from = have.flatMap((v) => (v.e ? [v] : this.slots(v.node).map((s) => ({ e: { loc: s.root }, node: s.root, t: s.root.t.kind, held: true })))), alike = (x, y) => x.t === y.t?.kind && (x.t !== 'n' || !x.node || x.node.root.t.name === y.t.name || !x.held && SAME.test(fn));
    const send = (v, s) => { s = s.root; if (v.node?.root === s) return; if (v.held && !s.temp0 && s.t.kind === v.t && (out && into.includes(s) && !out.t?.kind || v.lent)) this.one(s, v.node); else s.writes.push({ e: v.e, at: f.label }); };
    // What goes into the closures, and what comes back out of them.
    const back = []; for (const c of cs) { const r = this.local(c, 0); for (const s of r.t?.kind ? [r] : this.slots(r)) back.push({ e: { loc: s.root }, node: s.root, t: s.root.t.kind, held: true }); c.called = true;
      c.params.forEach((_, i) => { if (!i) return; const p = this.local(c, i + 1); for (const s of p.t?.kind ? [p] : this.slots(p)) for (const v of from) if (alike(v, s)) s.root.writes.push({ e: v.e, at: f.label }); }); if (/^(?:fold|try_fold|reduce|scan|rfold|fetch_update|update|accumulate|successors)$/.test(fn)) { const p = this.local(c, 2); for (const s of p.t?.kind ? [p] : this.slots(p)) for (const v of back) if (alike(v, s)) s.root.writes.push({ e: v.e, at: f.label }); } }
    const keyed = /^(?:sort|max_by|min_by|binary_search|group|is_sorted|dedup|partition_point|retain|filter$|any|all|position|find$|take_while|skip_while|for_each|inspect)/.test(fn), made = back.filter((v) => !keyed || v.t !== 'n'); for (const s of into) { const mine = made.filter((v) => alike(v, s)); const l = mine.length && !/^(?:unwrap_or|map_or|or_else|or_insert|and_modify|entry|get_or)/.test(fn) ? mine : [...mine, ...from.filter((v) => alike(v, s))]; for (const v of l) send(v, s); if (!l.length) { const nums = a.filter((v) => v.e); if (s.root.t.kind === 'n' && !from.length) s.root.writes.push({ e: { in: `call:${this.short(name)}`, t: 'n' }, at: f.label }); else s.root.writes.push({ e: op(`call:${fn}`, nums.map((v) => v.e), s.root.t.kind === 'n' ? 'n' : undefined), at: f.label }); if (from.some((v) => v.t === 'n')) { this.dim(`call:${fn}`, f, from.slice(0, 4), this.short(name)); for (const v of from) this.sink(`call:${fn}`, f, v); } } }
    if (keyed) for (const v of back) this.sink(`call:${fn}`, f, v);
    // What is given to something that can be changed stays in there: `list.push(x)`.
    const lent = a[0]?.node && !a[0].e ? this.slots(a[0].node).filter((s) => s.root.t.kind) : []; if (lent.length && a.length > 1) { const kept = new Set(); for (const v of [...from.filter((x) => !lent.some((s) => s.root === x.node?.root)), ...(/^(?:or_insert|and_modify|resize_with|get_or|extend|insert_with|fill_with|retain)/.test(fn) ? back : [])]) for (const s of lent) if (alike(v, s) && !/^(?:get|index|contains|remove|binary_search|eq|cmp|partial_cmp|starts_with|position|nth|skip|take|step_by|swap|truncate|with_capacity|reserve|split_at|chunks|windows)/.test(fn)) { kept.add(v); s.root.writes.push({ e: v.e, at: f.label }); } }
    if (!into.length && !lent.length && !cs.length) for (const v of from) this.sink(`call:${fn}`, f, v);
  }
  /** Rust is strict about types, so where a function is given something else than it says, what it says is a parameter: it is read again for that type. */
  forTypes(b, a, list, out, f) {
    if (!b.params.length) return b; const sub = new Map(), go = (p, t) => { if (!t) return; if (p.name === t.name) { if (p.args.length === t.args.length) p.args.forEach((x, i) => go(x, t.args[i])); return; } if (!p.args.length && !p.kind && !p.closure && (p.open ? p.name.startsWith('impl ') : p.full === p.name) && !sub.has(p.name)) sub.set(p.name, long(t)); };
    b.params.forEach((p, i) => { const v = a[i]; if (v) go(type(p), v.node?.root.t ?? (v.t === 'n' ? type(this.kindOf([list[i]], f)) : v.t ? type(v.t === 's' ? 'str' : 'bool') : null)); }); if (out) go(type(b.ret), out.t); for (const [k, v] of sub) if (type(v).open && !type(v).closure || v.length > 300) sub.delete(k); if (!sub.size) return b;
    const key = [...sub].map(([k, v]) => `${k}=${v}`).join(), had = (b.made ??= new Map()).get(key); if (had) return had; if (b.made.size > 200) return b;
    const turn = (s) => s.split(/("(?:[^"\\]|\\.)*")/).map((x, i) => { if (i % 2) return x; for (const [k, v] of sub) x = /^\w+$/.test(k) ? x.replace(new RegExp(`(?<![\\w:#.])${k}(?![\\w])`, 'g'), () => v) : x.split(k).join(v); return x; }).join('');
    const n = { ...b, params: b.params.map(turn), ret: turn(b.ret), locals: new Map([...b.locals].map(([i, t]) => [i, turn(t)])), blocks: b.blocks.map((l) => l.map(turn)), nodes: new Map(), label: `${b.label}<${[...sub.values()].map((v) => text(type(v)).replace(/@[^}]*/, ''))}>`, made: b.made }; b.made.set(key, n); this.fns.push(n); return n;
  }
  bodies(name, fn, a, f) {
    let m; if ((m = name.match(/^<(\{closure@.*?\}) as (?:std::ops::)?Fn/s)) || fn === 'call' || fn === 'call_mut' || fn === 'call_once') { const c = this.closures.get(type(m?.[1] ?? '()').name); if (c) { const t = a[1]?.node?.root; if (t) c.params.slice(1).forEach((_, i) => { const k = t.kids.get(String(i)); if (k) this.put(this.local(c, i + 2), k.root.t?.kind ? { e: { loc: k.root } } : { node: k.root }, f); }); return [Object.assign(Object.create(c), { params: [] })]; } }
    const l = this.by.get(fn); if (!l) return []; const parts = split(name.replace(/::</g, '<'), '::'), who = parts.length > 1 ? parts.at(-2) : null, owner = who && /^<.* as /s.test(who) ? type(split(who.slice(1, -1), ' as ')[0]) : who ? type(who.replace(/^<(.*)>$/s, '$1')) : null, trait = who && /^<.* as /s.test(who) ? type(split(who.slice(1, -1), ' as ')[1]).name : null;
    if (/^(?:std|core|alloc)::/.test(name) || trait && /^(?:Iterator|Into|From|Clone|Deref|Default|Index|ToString|Fn|FnMut|FnOnce)$/.test(trait) && (owner?.kind || STD.has(owner?.name))) return [];
    const same = l.filter((x) => x.params.length === a.length && !/closure#/.test(x.path)); if (!owner) return same.filter((x) => !/<impl at/.test(x.path)); const hit = same.filter((x) => { if (!/<impl at/.test(x.path)) { const p = split(x.path, '::'); return p.at(-2) === owner.name || !owner.name || trait && p.at(-2) === trait; } const s = [x.params[0], x.ret, ...x.params.slice(1)].filter(Boolean).map(type); return s.some((t) => t.name === owner.name) || owner.open || !this.shared.has(owner.name) && !STD.has(owner.name) && !owner.kind && /^[A-Z]\w?$/.test(owner.name); }); return hit.length ? hit : owner.open || trait && !owner.kind && !STD.has(owner.name) ? same : [];
  }
  args(r) { const e = r.lastIndexOf(') -> '); if (e < 0) return null; let d = 0; for (let i = e; i >= 0; i--) { const c = r[i]; if (')]}'.includes(c)) d++; else if ('([{'.includes(c) && !--d) return [i, e]; } return null; }
  format(a, list, f) {
    const by = (v) => v?.node?.root, args = a.map(by).find((n) => n?.items && n.items.some((x) => x.shown)), shown = (args?.items ?? []).map((x) => x.shown ?? {}), raw = a.map((v) => v.bytes ?? by(v)?.bytes).find((x) => x !== undefined), strs = a.map(by).find((n) => n?.items && n.items.length && n.items.every((x) => x.t === 's' && x.e?.s !== undefined)), ps = raw !== undefined ? pieces(raw) : null; for (const x of shown) this.hung.delete(x); const out = []; if (ps) { let k = 0; for (const p of ps) out.push(p === null ? shown[k++]?.e : { s: p }); } else { const s = strs?.items.map((x) => x.e) ?? []; for (let i = 0; i < Math.max(s.length, shown.length); i++) { if (s[i]) out.push(s[i]); if (shown[i]) out.push(shown[i].e); } } const e = out.filter(Boolean); if (e.some((x) => !('s' in x))) this.sinks.push({ e: op('text', e), at: f.label }); void list;
  }

  // ---- the result
  facts() {
    this.dims = []; this.run(); const all = new Set(), add = (n) => { n = n.root; if (all.has(n)) return; all.add(n); for (const k of n.kids.values()) add(k); }; for (const n of this.shared.values()) add(n); for (const f of this.fns) for (const n of f.nodes.values()) add(n);
    for (const f of this.fns) if (!f.const) f.params.forEach((_, i) => { const n = this.local(f, i + 1); if (n.t?.kind && !n.writes.length && !n.shared) n.writes.push({ e: { in: `${f.label}(${i})`, t: n.t.kind, ...(whole(n.t) ? { whole: 1 } : {}) }, at: f.label, open: 1 }); });
    // Values that only pass through are replaced by what went into them.
    const from = new Map(), size = (e) => (e.a ? 1 + e.a.reduce((s, x) => s + size(x), 0) : 1), plain = (e) => (e.loc ? { loc: this.id(e.loc.root) } : e.a ? { ...e, a: e.a.map(plain) } : e), key = (e) => JSON.stringify(plain(e));
    const uniq = (l) => [...new Map(l.map((w) => [`${key(w.e)} ${w.at}`, w])).values()]; for (const n of all) { n.writes = uniq(n.writes.filter((w) => w.e.loc?.root !== n)); } for (const n of all) if (n.temp && n.t?.kind && n.writes.length && !n.outside && (n.writes.length === 1 || n.writes.every((w) => key(w.e) === key(n.writes[0].e)))) from.set(n, n.writes[0].e);
    const memo = new Map(), full = (e, busy = new Set()) => { if (e.loc) { const n = e.loc.root; if (!from.has(n) || busy.has(n)) return { loc: n }; const k = memo.get(n); if (k) return k; busy.add(n); let r = full(from.get(n), busy); busy.delete(n); if (size(r) > 60) r = { loc: n }; if (!busy.size) memo.set(n, r); return r; } return e.a ? { ...e, a: e.a.map((x) => full(x, busy)) } : e; };
    // What several values pass through stands for each of them.
    const each = (e, d = 0) => { const x = full(e), l = new Set(); const go = (y) => { if (y.loc) l.add(y.loc.root); y.a?.forEach(go); }; go(x); if (d > 3) return [x]; for (const n of l) if (n.temp && n.t?.kind && n.writes.length > 1 && n.writes.length <= 6 && !n.outside) { const cut = (y, v) => (y.loc ? (y.loc.root === n ? v : y) : y.a ? { ...y, a: y.a.map((z) => cut(z, v)) } : y); const ways = n.writes.map((w) => this.beside(w.e, n)).filter(Boolean), real = ways.filter((e) => !('n' in e)); return (real.length ? real : ways).flatMap((e) => each(cut(x, e), d + 1)).slice(0, 12); } return [x]; };
    const reads = new Map(); for (const s of this.sinks) for (const e of each(s.e)) { const l = new Set(), go = (x) => { if (x.loc) l.add(x.loc.root); x.a?.forEach(go); }; go(e); for (const n of l) { const cut = (x) => (x.loc ? (x.loc.root === n ? HOLE : x) : x.a ? { ...x, a: x.a.map(cut) } : x); const r = { e: cut(e), at: s.at, ...(s.soft && e.a?.length === 1 && e.a[0].loc ? { soft: 1 } : {}) }; const q = reads.get(n); if (q) q.push(r); else reads.set(n, [r]); } }
    // A number that is used but never seen to come from anywhere: something on its way was not understood.
    for (const [n, l] of reads) if (n.temp && n.t.kind === 'n' && !n.outside && !n.writes.length) for (const x of l) if (!x.soft) this.dims.push({ what: 'a number from somewhere', more: '', at: x.at, a: [x.e] });
    const out = {}, ir = (e) => (e.loc ? { loc: this.id(e.loc.root), ...(e.loc.root.t?.kind ? { t: e.loc.root.t.kind } : {}) } : e.a ? { ...e, a: e.a.map(ir) } : e), once = (l) => [...new Map(l.map((x) => [JSON.stringify(x), x])).values()];
    for (const n of all) { if (!n.t?.kind || from.has(n)) continue; const w = n.writes, r = reads.get(n) ?? []; if (!w.length && !r.length || n.temp && !r.length) continue; const id = this.id(n); if (out[id]) continue; out[id] = { type: n.t.kind, at: null, ...(whole(n.t) ? { whole: 1 } : {}), ...(n.temp ? { transient: true } : {}), via: [], ...(n.outside ? { outside: 'a function that is not known' } : {}), writes: once(w.flatMap((x) => each(x.e).map((e) => ({ e: ir(e), at: x.at, ...(x.open ? { open: 1 } : {}) })))), reads: once(r.map((x) => ({ ...x, e: ir(x.e) }))) }; }
    const blind = {}; for (const d of this.dims) { const say = `${d.more || d.what}(${d.a.map((e) => JSON.stringify(ir(full(e)))).join(', ')})`; let h = 7; for (const c of say) h = Math.imul(h ^ c.charCodeAt(0), 16777619); (blind[d.at] ??= {})[(h >>> 0).toString(36)] = say.slice(0, 600); }
    return { facts: out, blind, fields: Object.fromEntries(this.fields), all: [...new Set(this.fns.filter((f) => !f.const).map((f) => f.label))] };
  }
  /** `sum = sum + x`: what adds up measures the same as what is added. */
  beside(e, n) { if (!this.has(e, n)) return e; if ((e.op === '+' || e.op === '-' || e.op === 'min' || e.op === 'max') && e.a.length === 2) { const i = e.a.findIndex((x) => x.loc?.root === n); if (i >= 0 && !this.has(e.a[1 - i], n)) return e.a[1 - i]; } return null; }
  has(e, n) { return e.loc ? e.loc.root === n : e.a?.some((x) => this.has(x, n)) ?? false; }
  id(n) { if (n.id) return n.id; if (n.name) { return (n.id = this.fields.get(n.name) ?? n.name.replace(/^([\w]+\.(?:\w+\.)?\d+)(?=\.)/, (k) => this.fields.get(k) ?? k)); } if (n.f) { for (const [i, x] of n.f.nodes) if (x.root === n) return (n.id = `${n.f.label}:${n.f.names.get(i) ?? '_' + i}`); return (n.id = `${n.f.label}:part of ${this.at(n)}`); } return (n.id = '?'); }
  /** The way to a part from the variable it is in, worked out once for a whole function. */
  at(n) { let w = n.f.ways; if (!w) { w = n.f.ways = new Map(); const go = [...n.f.nodes].map(([i, x]) => [x.root, n.f.names.get(i) ?? `_${i}`, 0]); for (let i = 0; i < go.length; i++) { const [x, p, d] = go[i]; if (w.has(x)) continue; w.set(x, p); if (d < 7) for (const [k, y] of x.kids) go.push([y.root, `${p}.${k}`, d + 1]); } } return w.get(n) ?? 'something'; }
}
export const factsOfMir = (files) => new Mir(files).facts();
