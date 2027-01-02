// From the instructions that Ruby's own compiler makes (read.rb) to the form of languages/link.js. Whatever the syntax is, this is what runs: about sixty plain instructions on a stack.
// Nothing is decided here. What cannot be followed is `lost`, and what the library does is in library.json.
import fs from 'node:fs';
const LIB = JSON.parse(fs.readFileSync(new URL('library.json', import.meta.url), 'utf8')), set = (k) => new Set(LIB[k]), PLAIN = set('plain'), TEXTS = set('texts'), PARTS = set('parts'), WALKED = set('walked'), AROUND = set('around'), FAILS = set('fails');
const base = (k) => k.match(/^(.+?)(\/\d+)?(&)?$/)[1];
// What every text can do, a text that can be changed does as well.
const shared = new Set(Object.entries(LIB.classes).filter(([c]) => c !== 'text').flatMap(([, l]) => Object.keys(l).map(base))); for (const n of LIB.plain) LIB.classes.text[n] ??= TEXTS.has(n) ? 'says/4' : 'deep/4';
/** The names in the tables that say more than the name of the method: how many things it is given, and whether a block. */
const WAYS = new Map(); for (const l of Object.values(LIB.classes)) for (const k of Object.keys(l)) if (k !== '(items)') { const b = base(k); if (!WAYS.has(b)) WAYS.set(b, new Map()); WAYS.get(b).set(k, Math.min(WAYS.get(b).get(k) ?? 99, +(l[k] === 1 ? 1 : l[k].split('/')[1] ?? 1))); }
/** What a library asks of something under a name that is the same in every language. */
const SAME = { '<=>': 'compareTo/1', '==': 'equals/1', to_s: 'toString/0', hash: 'hashCode/0' };
const MANY = 6, CMP = new Set(['<', '>', '<=', '>=', 'between?', 'clamp']), HOOKS = /^(method_missing|respond_to_missing\?|const_missing|inherited|included|extended|prepended|method_added|singleton_method_added|coerce|allocate)$/, BAD = /^(Error|.*(Error|Exception)|Interrupt|StopIteration|SystemExit|SignalException|UncaughtThrowError)$/;
const lit = (v) => v === null || v === undefined ? 'nil' : typeof v === 'object' ? 's' in v ? ':' + v.s : 'c' in v ? 'class ' + v.c : 'o' in v ? v.o : 'r' in v ? `${v.r[0] === null ? '' : lit(v.r[0])}${v.r[2] ? '...' : '..'}${v.r[1] === null ? '' : lit(v.r[1])}` : JSON.stringify(v) : JSON.stringify(v);
const inlined = (i) => i.type === 'rescue' || i.type === 'ensure', SPLAT = 1, BLOCK = 2, FCALL = 4, KWARG = 32, KWSPLAT = 64, ZSUPER = 512;
const size = (i) => i.locals.length, local = (i, x) => size(i) + 2 - x;

/** @param {{name: string, file: string, code: any}[]} files what read.rb says of each file, and the one that is started comes first */
export function program(files, main = files[0].name) {
  const p = new Program(files, main); for (const f of files) p.file(f);
  return { roles: ['server'], fns: p.fns, vars: [...p.vars].map((name) => ({ name })), asks: p.asks, classes: LIB.classes, places: { at: p.at, via: p.via, blocks: p.blocks, kinds: p.kinds } };
}

class Program {
  constructor(files, main) {
    Object.assign(this, { fns: [], vars: new Set(['(main)']), asks: {}, names: new Map(), at: {}, via: {}, blocks: {}, kinds: {}, main, methods: new Map(), classes: new Map(), constants: new Set(), named: new Set(), given: new Set(), catches: false, tops: new Map(), files: new Map(files.map((f) => [f.name, f])), done: new Set(), defaults: false, asked_: new Set() });
    for (const [k, v] of Object.entries(LIB.asks)) this.asks[k] = v; for (const n of [...PLAIN, ...Object.values(SAME)]) this.asks[n] = { looks: 1, calm: 1, plain: 1 };
    for (const f of files) this.look(f.code, null, []);
    // Somebody who asks for what a thread comes to waits for it, and otherwise it is on its own.
    if (this.asked_.has('value')) for (const n of ['new', 'start', 'fork']) this.asks['Thread.' + n] = { calm: 1 };
    this.loose = [...this.tops.keys()].filter((n) => this.methods.get(n).length > 1); this.kwOwn = new Set([...this.methods].filter(([, l]) => l.some((m) => m.iseq?.args.keyword || m.iseq?.args.kwrest !== undefined || m.fields)).map(([n]) => n));
  }
  /** What there is, before anything is followed: classes, methods, constants, and what is shared with the blocks inside. */
  look(i, parent, nest) {
    i.parent = parent; i.nest = nest; i.cap = new Set(); i.sets = new Set(); const label = new Map(), code = i.code; code.forEach((x, k) => { if (typeof x === 'string') label.set(x, k); }); i.label = label;
    const method = (name, cls, more) => { if (!this.methods.has(name)) this.methods.set(name, []); this.methods.get(name).push({ cls, ...more }); };
    for (const t of i.tries) { if (t[1] && inlined(t[1])) { this.catches = true; this.look(t[1], i, nest); } }
    code.forEach((x, k) => {
      if (typeof x === 'string') return; const [op, a, b, c] = x;
      if (/^(getlocal|setlocal|getblockparam|getblockparamproxy|setblockparam)$/.test(op)) { let f = i, out = false; for (let n = b; n--;) { out ||= !inlined(f); f = f.parent; } const n = local(f, a); if (out) f.cap.add(n); if (op.startsWith('set')) f.sets.add(n); }
      else if (op === 'throw') { const s = a & 0xff; let f = i; if (s === 1) { while (f.parent && !(f.type === 'method' || f.lambda || f.type === 'class' || f.type === 'top')) f = f.parent; f.returns = true; } else if (s === 2) { while (inlined(f) && !f.parent.tries.some((t) => t[0] === 'break' && !t[1])) f = f.parent; if (f.type === 'block') { f.breaks = true; if (f.lambda) f.returns = true; } } }
      else if (op === 'definemethod') { this.look(b, null, nest); const cls = i.type === 'class' ? i.cls : null; method(a.s, cls, { iseq: b }); if (!cls) this.tops.set(a.s, b); }
      else if (op === 'definesmethod') { this.look(b, null, nest); method(a.s, i.cls ?? null, { iseq: b, single: true }); }
      else if (op === 'defineclass') {
        if ((c & 7) === 1) { b.cls = i.cls; b.single = true; this.look(b, null, nest); return; } const path = [...nest.length ? [nest[0]] : [], a.s].join('::'); b.cls = path; const had = this.classes.get(path); if (!had) this.classes.set(path, { path, module: (c & 7) === 2, sup: null, mixes: [], fields: null, nest }); this.constants.add(path); this.look(b, null, [path, ...nest]);
        if (c & 16) { const l = []; for (let j = k - 1; j >= 0 && l.length < 9; j--) { if (typeof code[j] === 'string') continue; if (code[j][0] === 'getconstant') l.unshift(code[j][1].s); else if (!/^(putobject|putnil)$/.test(code[j][0])) break; else if (code[j][0] === 'putobject' && code[j][1] === true) break; } this.classes.get(path).up = l; }
      } else if (op === 'setconstant') this.constants.add([...nest.length ? [nest[0]] : [], a.s].join('::'));
      else if (op === 'send' || op === 'invokesuper') { this.asked_.add(a.m);
        for (const n of a.k ?? []) this.named.add(n); if (b) { b.lambda = a.m === 'lambda' || a.m === 'core#lambda'; this.look(b, i, nest); this.given.add(a.m || '(super)'); } if (a.f & BLOCK) this.given.add(a.m || '(super)'); if (a.f & SPLAT && a.m === 'send') this.given.add('*');
        const said = []; for (let j = k - 1, n = a.n; n > 0 && j >= 0; j--) { if (typeof code[j] === 'string') continue; if (code[j][0] !== 'putobject') break; said.unshift(code[j][1]); n--; } const names = said.filter((s) => s && typeof s === 'object' && 's' in s).map((s) => s.s);
        if (/^attr(_reader|_accessor)?$/.test(a.m)) for (const n of names) method(n, i.cls, { attr: n }); if (/^attr_(writer|accessor)$/.test(a.m)) for (const n of names) method(n + '=', i.cls, { attr: n });
        if ((a.m === 'alias_method' || a.m === 'core#set_method_alias') && names.length === 2) method(names[0], i.cls ?? null, { alias: names[1] }); if (/^define(_singleton)?_method$/.test(a.m) && names.length === 1) { method(names[0], i.cls ?? null, { iseq: b }); if (b) b.lambda = true; }
        if (/^(include|extend)$/.test(a.m) && i.cls) this.classes.get(i.cls)?.mixes.push(a.m);
        // Something with fields and nothing else. Its name is the constant that it is put into.
        if ((a.m === 'new' || a.m === 'define') && names.length === said.length - (a.k ? said.length - names.length : 0) && names.length) { let j = k - 1, n = a.n; while (n > 0) { if (typeof code[j] !== 'string') n--; j--; } while (typeof code[j] === 'string') j--; if (code[j]?.[0] === 'getconstant' && (code[j][1].s === 'Struct' && a.m === 'new' || code[j][1].s === 'Data' && a.m === 'define')) { x.fields = names; x.fixed = code[j][1].s === 'Data'; let m = k + 1; while (m < code.length && !/^(setconstant|defineclass)$/.test(code[m][0])) m++; const own = code[m]?.[0] === 'setconstant' ? code[m][1].s : code[m]?.[0] === 'defineclass' ? '(' + code[m][1].s + ')' : '(fields)', path = [...nest.length ? [nest[0]] : [], own].join('::');
          x.path = path; this.classes.set(path, { path, module: false, sup: null, mixes: [], fields: names, nest }); this.constants.add(path); for (const f of names) { method(f, path, { attr: f }); if (!x.fixed) method(f + '=', path, { attr: f }); } method('initialize', path, { fields: names }); for (const n of ['to_h', 'to_a', 'deconstruct', 'deconstruct_keys', ...x.fixed ? ['with'] : []]) method(n, path, { attr: n }); if (b) { b.cls = path; b.type = 'class'; b.parent = null; this.look(b, null, nest); } } }
      }
    });
    if (i.type === 'block' && !parent) throw new Error('midair: a block without a place');
  }
  name(n) { const k = (this.names.get(n) ?? 0) + 1; this.names.set(n, k); return k > 1 ? `${n}+${k}` : n; }
  /** The constant that is meant by this name there, if the program has one. */
  find(n, nest) { for (const s of nest) if (this.constants.has(`${s}::${n}`)) return `${s}::${n}`; if (this.constants.has(n)) return n; for (const s of nest) for (const u of this.ups(s)) if (this.constants.has(`${u}::${n}`)) return `${u}::${n}`; return null; }
  sup(path) { const c = this.classes.get(path); if (!c?.up?.length) return c?.sup ?? null; let at = this.find(c.up[0], c.nest); for (const n of c.up.slice(1)) at = at && this.constants.has(`${at}::${n}`) ? `${at}::${n}` : null; return at ?? '?' + c.up.join('::'); }
  ups(path) { const l = []; for (let n = path; n && !l.includes(n); n = this.sup(n)) l.push(n); return l; }
  /** The method that something of this class has under this name. */
  def(path, name) { for (const u of this.ups(path)) { const m = (this.methods.get(name) ?? []).find((x) => x.cls === u && !x.single); if (m) return m; } return null; }
  file(f) { if (this.done.has(f.name)) return; this.done.add(f.name); const fn = new Fn(this, { title: `(${f.name})`, iseq: f.code, start: true, file: f.name }); fn.start(); }
  /** The names that a method is found by. */
  keys(n) { return [...new Set([n, ...WAYS.get(n)?.keys() ?? [], ...SAME[n] ? [SAME[n]] : []])]; }
}

/** One function. What is on the stack has a register for each place there, and so has each variable. Those that a block inside uses as well are in boxes. */
class Fn {
  constructor(prog, { title, iseq, parent = null, start = false, file, own = !parent, cls = null, single = false, lambda = false }) {
    Object.assign(this, { p: prog, title, iseq, parent, isStart: start, file: file ?? parent?.file, own, cls, single, lambda, code: [], tries: [], n: 0, holds: [], regs: new Map(), marks: new Map(), names: [] }); this.id = prog.name(title); if (iseq) { iseq.fn = this; if (!start) prog.at[this.id] = [this.file, ...iseq.at]; }
  }
  reg() { return this.n++; }
  do(...s) { this.code.push(s); return this.code.length - 1; }
  give(op, ...a) { const r = this.reg(); this.do(op, r, ...a); return r; }
  const(v) { return this.give('const', v); }
  here(...at) { for (const i of at) this.code[i][this.code[i].length - 1] = this.code.length; }
  lost(what) { const a = this.const(what), r = this.reg(); this.do('put', r, '?', a); return r; }
  made(kind, what = kind) { const d = this.give('make', what); this.do('put', d, '^', this.give('read', kind)); return d; }
  list(l) { const d = this.made('list'); l.forEach((r, i) => this.do('fill', d, this.const(`${i}`), r)); return d; }
  /** A new text. It can be changed, and so it is a thing by itself. */
  text(r) { return this.give('mix', 'text', this.made('text'), r); }
  says(r) { return this.text(this.give('work', 'what it says', r)); }
  when(c, then, other) { const b = this.do('branch', c, 0); other?.(); const j = this.do('jump', 0); this.here(b); then(); this.here(j); }
  /** Something outside is asked. What it gives back can be one of those of which the library says what can be done with them. */
  ask(key, l) { const r = this.give('ask', key, ...l), is = LIB.asks[key]?.is; return is ? this.made(is) : r; }

  // -- what belongs to whom
  /** What a block holds on to: a variable of a function around it, who it is called on, the block that was given, or where somebody goes back to. */
  hold(key) { let i = this.holds.findIndex((h) => h.key === key.key); if (i < 0) { i = this.holds.length; this.holds.push(key); } return this.give('held', i); }
  take(key) { return key.fn === this ? key.get(this) : this.hold(key); }
  self() { let f = this; while (!f.own) f = f.parent; return { key: 'self', fn: f, get: (x) => x.me }; }
  block() { let f = this; while (f.parent && (!f.own || f.iseq.type !== 'method')) f = f.parent; return { key: '&', fn: f, get: (x) => x.blk ?? x.const('nil') }; }
  back(f, kind) { return { key: `${f.id} ${kind}`, fn: f, get: (x) => x.mark(kind) }; }
  mark(kind) { return this.marks.get(kind); }
  boxed(i, n) { const v = i.locals[n]; return i.cap.has(n) && !(i.params?.has(n) && !i.sets.has(n)) ? '[' + v : null; }
  /** Where a variable is: a register of this function, or a box. */
  variable(i, n) { const key = { key: `${i.fn.id} ${n}`, fn: i.fn, get: (f) => f.regs.get(key.key) }; return [key, this.boxed(i, n)]; }
  load(i, n) { const [key, box] = this.variable(i, n); if (box) return this.give('get', this.take(key), 'value'); if (key.fn === this && !this.regs.has(key.key)) this.regs.set(key.key, this.reg()); return this.take(key); }
  store(i, n, r) { const [key, box] = this.variable(i, n); if (box) this.do('put', this.take(key), 'value', r); else { if (!this.regs.has(key.key) || i.params?.has(n) && this.regs.get(key.key) < this.names.length) this.regs.set(key.key, this.regs.get(key.key) ?? this.reg()); this.do('move', this.regs.get(key.key), r); } }
  /** The variables of this piece of code that are shared get a box. */
  boxes(i) { for (let n = 0; n < size(i); n++) if (this.boxed(i, n)) { const k = `${i.fn.id} ${n}`, was = this.regs.get(k), b = this.give('make', i.locals[n]); this.regs.set(k, b); if (was !== undefined) this.do('put', b, 'value', was); } }

  // -- whole functions
  start() {
    this.do('const', this.me = this.reg(), 'nil'); if (this.file === this.p.main) { const m = this.give('make', '(main)'); this.do('write', '(main)', m); if (this.p.loose.length) this.do('put', m, '^', this.object()); } this.me = this.give('read', '(main)'); this.cref = null; this.marked();
    this.boxes(this.iseq); const r = new Run(this, this.iseq, { self: this.me }); r.whole((x) => this.do('ret', x)); this.finish(0);
  }
  object() { if (!this.p.vars.has('Object')) { this.p.vars.add('Object'); const o = this.give('make', 'Object'); this.do('write', 'Object', o); } return this.give('read', 'Object'); }
  /** Where a block can go back to has a name, so that whoever is on the way there can let it pass. */
  marked() { for (const k of ['returns']) if (this.iseq[k]) { const m = this.give('make', '(back)'); this.marks.set(k, m); } }
  function() {
    const i = this.iseq, a = i.args, names = this.names, lead = a.lead_num ?? 0, opts = a.opt ? a.opt.length - 1 : 0, post = a.post_num ?? 0, block = !this.own || i.type === 'block', rest = a.rest_start, key = a.keyword ?? [], of = (n) => `${i.fn.id} ${n}`; i.params = new Set();
    if (this.own) { names.push('self'); this.me = 0; } const first = names.length, fixed = lead + opts, some = rest !== undefined || post ? MANY + post : 0, many = Math.max(fixed + some, block && fixed === 0 ? 0 : 0); for (let n = 0; n < many; n++) names.push(`${n + 1}`);
    const kws = key.map((k) => Array.isArray(k) ? k[0].s : k.s), at = key.length ? i.locals.findIndex((x, n) => n >= fixed + (rest !== undefined ? 1 : 0) + post && x === kws[0]) : 0; names.push(...kws); const more = a.kwrest !== undefined ? [...this.p.named].filter((n) => !kws.includes(n)).sort() : []; names.push(...more, '&'); this.n = names.length; this.blk = this.n - 1; this.marked();
    const set = (n, r) => { i.params.add(n); this.regs.set(of(n), r); }; let given = (n) => first + n;
    if (block && !this.lambda && (fixed + post > 1 || fixed + post === 1 && (rest !== undefined || !a.ambiguous_param0))) {
      // Who is given one list, and has names for more than one thing, gets what is in the list.
      const l = Array.from({ length: many }, (_, n) => this.give('move', first + n)), c = many > 1 ? this.give('work', 'is there', first + 1) : this.const('false'), b = this.do('branch', c, 0); l.forEach((r, n) => { const x = this.give('take', first, this.const(`${n}`)); this.do('move', r, n ? x : this.give('mix', 'first', this.give('lacks', first, 'list'), x)); }); this.here(b); given = (n) => l[n];
    }
    for (let n = 0; n < lead; n++) set(n, given(n)); for (let n = 0; n < opts; n++) { const r = this.reg(); this.do('move', r, given(lead + n)); set(lead + n, r); }
    if (rest !== undefined) { const l = this.made('list'); for (let n = fixed; n < many; n++) this.do('fill', l, this.const(`${n - fixed}`), given(n)); set(rest, l); }
    for (let n = 0; n < post; n++) set(a.post_start + n, this.give('mix', 'one of the last', ...Array.from({ length: many - lead - n }, (_, j) => given(lead + n + j))));
    key.forEach((k, n) => { const r = this.reg(); this.do('move', r, names.indexOf(kws[n])); if (Array.isArray(k) && k.length > 1) { const c = this.give('work', 'is missing', r); this.when(c, () => this.do('move', r, this.value(k[1]))); } set(at + n, r); });
    if (a.kwrest !== undefined) { const m = this.made('map'); for (const n of more) this.do('put', m, `[:${n}]`, names.indexOf(n)); set(a.kwrest, m); } if (a.block_start !== undefined) set(a.block_start, this.blk);
    const entries = opts ? a.opt.map((l) => l.s ?? l) : null, run = new Run(this, i, { self: this.own ? 0 : null, cls: this.cls, single: this.single }); this.boxes(i);
    if (entries) { entries.slice(0, -1).forEach((l, n) => { const c = this.give('work', 'is missing', given(lead + n)); run.fix.push([this.do('branch', c, 0), l]); }); run.fix.push([this.do('jump', 0), entries.at(-1)]); for (const l of entries) run.state.set(l, []); }
    run.whole((x) => this.do('ret', x)); this.finish(names.length);
  }
  finish(params) { this.p.fns.push({ name: this.id, params, start: this.isStart, this: this.names[0] === 'self', names: [...this.names, ...this.holds.map((h) => h.key.split(' ').at(-1))], code: [...this.code, ['ret', this.reg()]], tries: this.tries }); }
  /** A function inside this one, and what it holds on to. */
  inner(iseq, what, o = {}) {
    const f = new Fn(this.p, { title: what.startsWith('=') ? what.slice(1) : `${this.title}.~${what}`, iseq, parent: this, own: false, lambda: !!iseq.lambda, ...o }); f.function(); const d = this.reg(); this.do('func', d, f.id, ...f.holds.map((h) => this.take(h))); if (iseq.type === 'block') this.p.blocks[f.id] = what; return d;
  }
  /** A function that has no place in the source. */
  small(title, names, body, via) { const f = new Fn(this.p, { title }); f.names = names; f.n = names.length; f.me = 0; f.blk = names.indexOf('&'); const r = body(f); if (r !== undefined) f.do('ret', r); f.finish(names.length); this.p.via[f.id] = via ?? []; const d = this.reg(); this.do('func', d, f.id); return d; }
  value(v) {
    if (v && typeof v === 'object') { if (Array.isArray(v)) return this.list(v.map((x) => this.value(x))); if ('h' in v) { const m = this.made('map'); for (const [k, x] of v.h) this.keep(m, k, this.value(x)); return m; } if ('r' in v) { const l = this.made('list'); this.do('fill', l, this.const('each'), this.const(lit(v))); return l; } if ('c' in v) return this.const('the ' + v.c); }
    return this.const(lit(v));
  }
  keep(m, k, r) { if (typeof k === 'string' || k && typeof k === 'object' && 's' in k) this.do('put', m, `[${lit(k)}]`, r); else this.do('fill', m, this.const(lit(k)), r); }

  // -- calls
  /** Calls something that may be a function, or something of the program that can be called. */
  apply(f, l, named = []) { const r = this.give('apply', f, ...l, ...named); if (this.p.methods.has('call')) { const o = this.give('work', 'can be called', f), b = this.do('branch', o, 0), j = this.do('jump', 0); this.here(b); this.do('send', r, f, 'call', ...l, ...named); this.here(j); } return r; }
  /** What classes of the program say themselves of something that is otherwise only worked out. */
  asked(r, names, o, x) { for (const n of names) if (this.p.methods.has(n)) { const c = this.give('work', 'says itself', o); this.when(c, () => { const d = this.give('send', o, n, ...x === undefined ? [] : [x]); this.do('move', r, this.give('mix', 'or', r, d)); }); } return r; }
  among(names, o, x) { if (!names.some((n) => this.p.methods.has(n))) return []; const y = this.give('take', o, this.const('any')), r = this.give('work', names[0], y); return [this.asked(r, names, y, x ?? y)]; }
  fails(what, ...l) { if (this.p.catches) this.do('work', this.reg(), '!' + what, ...l); }
  error(c, msg) { const o = this.made('error', 'error'); this.do('put', o, 'class', this.const(c)); this.do('put', o, 'message', msg ?? this.const(c)); return o; }
  /** What is kept under a name that is written there, or that is worked out. */
  fetch(o, a, k) { const r = a && a.lit !== undefined && (typeof a.lit === 'string' || a.lit && typeof a.lit === 'object' && 's' in a.lit) ? this.give('get', o, `[${lit(a.lit)}]`) : this.give('take', o, k); if (this.p.defaults) { const f = this.give('get', o, '.default'); this.when(this.give('work', 'is missing', r, f), () => this.do('move', r, this.give('apply', f, o, k))); } return this.p.methods.has('[]') ? this.asked(r, ['[]'], o, k) : r; }
}

/** A piece of code of the compiler inside a function: the function itself, what is done when something fails, or the inside of a class. */
class Run {
  constructor(fn, iseq, { self, cls = null, single = false, catchers = [] }) { Object.assign(this, { fn, iseq, me: self, cls, single, catchers, state: new Map(), fix: [], at: new Map(), slots: [], lines: [], rooms: new Map() }); iseq.fn = fn; }
  slot(n) { return this.slots[n] ??= this.fn.reg(); }
  self() { return this.me ?? this.fn.take(this.fn.self()); }
  /** All of it, and then whatever somebody does when something in it fails. */
  whole(leave) { this.emit(leave, []); this.close(); }
  close() { const f = this.fn; f.pending ??= []; f.pending.push(() => this.caught()); if (f.closing) return; f.closing = true; while (f.pending.length) f.pending.shift()(); f.closing = false; const end = f.code.length; for (const r of f.runs ?? []) { for (const [j, l] of r.fix) f.code[j][f.code[j].length - 1] = r.at.get(l) ?? end; } }
  emit(leave, st) {
    const f = this.fn, code = this.iseq.code; (f.runs ??= []).push(this); this.leave = leave; const fresh = new Map(); for (const t of this.iseq.tries) if (/^(rescue|ensure|break|next)$/.test(t[0])) fresh.set(t[4], t[5] + 1); else fresh.set(t[4], t[5]); this.st = st;
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    for (let k = 0; k < code.length; k++) { const x = code[k];
      if (typeof x === 'string') { const was = this.state.get(x); if (this.st) { if (was) { this.st.forEach((e, j) => { if (!same(e, was[j])) this.st[j] = {}; }); } } else if (was) this.st = was.map((e) => e); else if (fresh.has(x)) this.st = Array.from({ length: fresh.get(x) }, () => ({})); this.at.set(x, f.code.length); if (this.st) this.state.set(x, this.st.slice()); this.lines[k] = f.code.length; continue; }
      this.lines[k] = f.code.length; if (this.st) this.step(x, k);
    }
    this.lines[code.length] = f.code.length;
  }
  push(a = {}) { this.st.push(a); return this.slot(this.st.length - 1); }
  put(r, a) { this.fn.do('move', this.push(a), r); }
  pop() { const a = this.st.pop(); return [this.slot(this.st.length), a ?? {}]; }
  top(n = 0) { return [this.slot(this.st.length - 1 - n), this.st[this.st.length - 1 - n] ?? {}]; }
  /** Goes on somewhere else. What is known of the things on the stack is only what is known on every way there. */
  reach(l) { const was = this.state.get(l); if (!was) this.state.set(l, this.st.slice()); else this.st.forEach((e, j) => { if (JSON.stringify(e) !== JSON.stringify(was[j])) was[j] = {}; }); }
  jump(l) { this.reach(l); this.fix.push([this.fn.do('jump', 0), l]); this.st = null; }
  branch(c, l) { this.reach(l); this.fix.push([this.fn.do('branch', c, 0), l]); }

  // -- what happens when something fails
  /** Who gets what fails at one of these steps, in the order in which they are asked. */
  covers(k) { const l = this.iseq.label; return this.iseq.tries.filter((t) => l.get(t[2]) <= k && k < l.get(t[3])); }
  caught() {
    const f = this.fn, lines = this.lines, n = this.iseq.code.length; let from = 0, id = null, was = null; const over = (k) => { if (was?.length && lines[from] < lines[k]) { const [to, r] = this.room(was); f.tries.push([lines[from], lines[k], to, r]); } };
    for (let k = 0; k <= n; k++) { const l = k < n ? this.list(this.covers(k)) : [], i = k < n ? l.map((c) => c.id).join() : null; if (i !== id) { if (id !== null) over(k); from = k; id = i; was = l; } }
  }
  list(l) { return [...l.filter((t) => t[1] && inlined(t[1]) || t[0] === 'break' && t[1] && this.broken(t)).map((t) => ({ id: `${this.uid ??= (this.fn.runs.indexOf(this))}:${this.iseq.tries.indexOf(t)}`, run: this, t })), ...this.catchers, ...this.fn.iseq === this.iseq && this.fn.marks.size ? [{ id: 'back', run: this }] : []]; }
  /** Does the block that was given here go on behind the call? */
  broken(t) { return this.iseq.out?.get(t[1].at.join()); }
  room(l) {
    const f = this.fn, id = l.map((c) => c.id).join(), rooms = f.rooms ??= new Map(); if (rooms.has(id)) return rooms.get(id); const e = f.reg(), out = [f.code.length, e]; rooms.set(id, out);
    for (const c of l) {
      if (!c.t) { for (const m of f.marks.values()) { const b = f.do('branch', f.give('work', 'is', e, m), 0), j = f.do('jump', 0); f.here(b); f.do('ret', f.give('get', m, 'value')); f.here(j); } continue; }
      const { run, t } = c; if (t[0] === 'break') { const m = run.broken(t), b = f.do('branch', f.give('work', 'is', e, m), 0), j = f.do('jump', 0); f.here(b); run.land(t, f.give('get', m, 'value')); f.here(j); continue; }
      const i = t[1], later = run.iseq.tries.filter((u) => u !== t && run.iseq.label.get(u[2]) < run.iseq.label.get(t[4]) && run.iseq.label.get(t[4]) <= run.iseq.label.get(u[3])), again = new Run(f, i, { self: run.me, cls: run.cls, single: run.single, catchers: run.list(later) }); again.owner = [run, t]; f.regs.set(`${f.id} ${0}`, f.regs.get(`${f.id} ${0}`)); again.error = e; again.emit((x) => run.land(t, x), []); again.close(); return out;
    }
    f.do('fail', e); return out;
  }
  /** Goes on where this says, with what came out. */
  land(t, r) { if (r !== undefined) this.fn.do('move', this.slot(t[5]), r); this.fix.push([this.fn.do('jump', 0), t[4]]); }
  throw(s, r) {
    const f = this.fn; s &= 0xff; if (s === 0) { f.do('fail', r); return; }
    if (s !== 1) { const names = { 2: 'break', 3: 'next', 4: 'retry', 5: 'redo' }; for (let run = this; run.owner; run = run.owner[0]) { const [o, t] = run.owner, l = o.iseq.label, at = l.get(t[4]), hit = o.iseq.tries.filter((u) => u !== t && l.get(u[2]) < at && at <= l.get(u[3])), k = hit.findIndex((u) => u[0] === names[s] && !u[1]); if (k >= 0) { if (hit.slice(0, k).some((u) => u[0] === 'ensure')) f.lost(`${names[s]} through something that is always done`); o.land(hit[k], s === 4 || s === 5 ? undefined : r); return; } } if (s > 3) { f.lost(names[s]); return; } }
    if (s === 3) { f.do('ret', r); return; }
    let i = this.iseq; while (inlined(i)) i = i.parent; if (s === 2 && !f.lambda) { const key = { key: `${f.id} breaks`, fn: f.parent, get: (x) => x.marks_?.get(i) }; if (!f.parent) { f.lost('break'); return; } const m = f.take({ ...key, get: () => i.mark }); f.do('put', m, 'value', r); f.do('fail', m); return; }
    let g = f; while (g.parent && !g.lambda && g.iseq.type !== 'method') g = g.parent; if (!g.marks.has('returns')) { f.do('ret', r); return; } const m = f.take(f.back(g, 'returns')); f.do('put', m, 'value', r); f.do('fail', m);
  }

  // -- one instruction
  step(x, k) {
    const f = this.fn, [op, a, b, c] = x, i = this.iseq, give = (...s) => f.give(...s), climb = (n) => { let y = i; while (n--) y = y.parent; return y; }, lexical = () => i.nestOf ?? this.nest();
    switch (op) {
      case 'nop': break; case 'pop': this.pop(); break; case 'adjuststack': for (let n = a; n--;) this.pop(); break;
      case 'putnil': f.do('const', this.push({ lit: null }), 'nil'); break; case 'putself': this.put(this.self(), { self: true }); break; case 'putspecialobject': f.do('const', this.push(a === 1 ? { core: true } : { cbase: true }), 'here'); break;
      case 'putobject': this.put(f.value(a), { lit: a }); break; case 'duparray': case 'duphash': this.put(f.value(a)); break; case 'putstring': case 'putchilledstring': this.put(f.text(f.const(lit(a))), { lit: a }); break;
      case 'dup': { const [r, e] = this.top(); this.put(r, e); break; } case 'dupn': { const l = Array.from({ length: a }, (_, n) => this.top(a - 1 - n)); for (const [r, e] of l) this.put(r, e); break; }
      case 'swap': { const [x1, e1] = this.top(), t = give('move', x1), [x2, e2] = this.top(1); f.do('move', x1, x2); f.do('move', x2, t); const n = this.st.length; this.st[n - 1] = e2; this.st[n - 2] = e1; break; }
      case 'topn': { const [r, e] = this.top(a); this.put(r, e); break; } case 'setn': { const [r, e] = this.top(), n = this.st.length; f.do('move', this.slot(n - 1 - a), r); this.st[n - 1 - a] = e; break; }
      case 'getlocal': { const y = climb(b), n = local(y, a); if (inlined(y)) { this.put(this.errorOf(y)); break; } this.put(f.load(y, n)); break; } case 'setlocal': { const y = climb(b); f.store(y, local(y, a), this.pop()[0]); break; }
      case 'getblockparam': case 'getblockparamproxy': this.put(f.take(f.block())); break; case 'setblockparam': { this.pop(); f.lost('another block'); break; }
      case 'getinstancevariable': this.put(give('get', this.self(), a.s)); break; case 'setinstancevariable': f.do('put', this.self(), a.s, this.pop()[0]); break;
      case 'getclassvariable': case 'setclassvariable': { const c_ = this.nest()[0] ?? '', u = f.p.ups(c_).reverse().find((y) => f.p.vars.has(y + a.s)) ?? c_, v = u + a.s; if (op[0] === 's') { f.p.vars.add(v); f.do('write', v, this.pop()[0]); } else { f.p.vars.add(v); this.put(give('read', v)); } break; }
      case 'getglobal': if (/^\$(0|PROGRAM_NAME|,|;|\/|\\|VERBOSE|DEBUG|LOAD_PATH|LOADED_FEATURES|:|")$/.test(a.s)) this.put(f.const(a.s)); else if (LIB.asks[a.s]) this.put(f.ask(a.s, [])); else if (a.s === '$!') this.put(this.error ?? f.const('nil')); else { f.p.vars.add(a.s); this.put(give('read', a.s)); } break;
      case 'setglobal': { const [r] = this.pop(); f.p.vars.add(a.s); if (LIB.asks[a.s]) f.lost(a.s); f.do('write', a.s, r); break; }
      case 'getconstant': { this.pop(); const [, e] = this.pop(); this.constant(a.s, e); break; }
      case 'setconstant': { this.pop(); const [r] = this.pop(), v = [...this.nest().length ? [this.nest()[0]] : [], a.s].join('::'); f.p.vars.add(v); f.do('write', v, r); break; }
      case 'getspecial': this.put(give('work', 'what was found', ...f.match !== undefined ? [f.match] : [f.parent ? f.lost('what was found elsewhere') : f.const('nil')])); break; case 'setspecial': this.pop(); break;
      case 'newarray': { const l = []; for (let n = a; n--;) l.unshift(this.pop()[0]); this.put(f.list(l)); break; } case 'newarraykwsplat': f.lost(op); for (let n = a; n--;) this.pop(); this.put(f.made('list')); break;
      case 'newhash': { const l = []; for (let n = a; n--;) l.unshift(this.pop()); const m = f.made('map'); for (let n = 0; n < l.length; n += 2) { const [kr, ke] = l[n], [v] = l[n + 1]; if (typeof ke.lit === 'string' || ke.lit && typeof ke.lit === 'object' && 's' in ke.lit) f.do('put', m, `[${lit(ke.lit)}]`, v); else { f.do('fill', m, kr, v); if (ke.lit === undefined) f.do('fill', m, kr, kr); } } this.put(m); break; }
      case 'newrange': { const [y] = this.pop(), [z] = this.pop(), l = f.made('list'); f.do('fill', l, f.const('each'), give('work', 'from to', z, y)); this.put(l); break; }
      case 'concatarray': case 'concattoarray': { const [y] = this.pop(), [z] = this.pop(); this.put(give('lib', 'copy', 'list.+', z, y)); break; } case 'splatarray': { const [y] = this.pop(); this.put(give('lib', 'concat', 'list.*', f.made('list'), y)); break; } case 'pushtoarray': { const l = []; for (let n = a; n--;) l.unshift(this.pop()[0]); const [o] = this.top(); for (const y of l) f.do('fill', o, f.const('next'), y); break; }
      case 'expandarray': { const [y] = this.pop(), l = []; if (b & 2) { const rest = b & 1 ? give('lib', 'copy', 'list.rest', y) : null; for (let n = 0; n < a; n++) l.push(give('take', y, f.const(`-${a - n}`))); for (const r of l.reverse()) this.put(r); if (rest !== null) this.put(rest); break; } const y_ = [...Array(a).keys()].map((n) => give('take', y, f.const(`${n}`))); if (b & 1) this.put(give('lib', 'copy', 'list.rest', y)); for (const r of y_.reverse()) this.put(r); break; }
      case 'splatkw': break;
      case 'objtostring': { const [r, e] = this.pop(); this.put(f.asked(give('work', 'says', r), ['to_s'], r), e.lit === undefined ? {} : { lit: e.lit }); break; } case 'anytostring': { const [r] = this.pop(); this.pop(); this.put(r); break; }
      case 'concatstrings': { const l = []; for (let n = a; n--;) l.unshift(this.pop()); this.put(f.text(give('work', 'text', ...l.map(([r]) => r)))); break; } case 'toregexp': { const l = []; for (let n = b; n--;) l.unshift(this.pop()[0]); this.put(give('work', 'pattern', ...l)); break; } case 'intern': { const [r] = this.pop(); this.put(give('work', 'intern', r)); break; }
      case 'jump': this.jump(a); break; case 'branchif': this.branch(this.pop()[0], a); break; case 'branchunless': { const [r] = this.pop(); this.branch(give('work', '!', r), a); break; } case 'branchnil': { const [r] = this.pop(); this.branch(give('work', 'is missing', r), a); break; }
      case 'leave': this.leave(this.pop()[0]); this.st = null; break; case 'throw': { const [r] = this.pop(); this.throw(a, r); this.st = null; break; }
      case 'defined': { const [r] = this.pop(); this.put(give('work', `defined ${lit(b)}`, r)); break; } case 'definedivar': this.put(give('work', 'is there', give('get', this.self(), a.s))); break; case 'checktype': { const [r] = this.pop(); this.put(give('work', `is of type ${a}`, r)); break; }
      case 'checkkeyword': { const y = i, n = a + 0; const at = local(y, a), kws = (y.args.keyword ?? []), first = at - kws.length, v = f.names.indexOf(Array.isArray(kws[b]) ? kws[b][0].s : kws[b].s); this.put(give('work', 'is there', v)); void first; void n; break; }
      case 'checkmatch': { const [p, e] = this.pop(), [v] = this.pop(); this.put(this.match(p, e, v, a & 4)); break; }
      case 'once': f.lost('once'); this.put(f.const('once')); break;
      case 'definemethod': this.define(a.s, b); break; case 'definesmethod': { const [, e] = this.pop(); if (!e.self && e.v !== this.cls || !this.cls) { f.lost('a method of one thing'); break; } this.define(a.s, b, true); break; }
      case 'defineclass': this.class(a.s, b, c); break;
      case 'invokeblock': { const { l, named } = this.args(a, '(block)'); const blk = f.take(f.block()); let m = f; while (m.parent && m.iseq.type !== 'method') m = m.parent; const r = f.p.given.has(this.methodOf()) || f.p.given.has('*') ? f.apply(blk, l, named) : f.const('nobody gives a block'); this.put(r); break; }
      case 'invokesuper': { const blk = this.blockOf(a, b, 'super'), { l, named } = this.args(a, this.methodOf()); this.pop(); this.put(this.super(l, named, blk)); break; }
      case 'send': this.send(a, b, x, k); break;
      default: throw new Error(`midair: no instruction ${op}`);
    }
  }
  methodOf() { let i = this.iseq; while (i.parent && i.type !== 'method') i = i.parent; return i.name; }
  nest() { let i = this.iseq; return i.nest; }
  errorOf(y) { let r = this; while (r && r.iseq !== y) r = r.owner?.[0]; return r?.error ?? this.fn.lost('an error elsewhere'); }
  constant(n, e) {
    const f = this.fn, own = e.v ? f.p.constants.has(`${e.v}::${n}`) ? `${e.v}::${n}` : null : e.c ? null : f.p.find(n, this.nest()); if (own) { f.p.vars.add(own); this.put(f.give('read', own), { v: own }); return; }
    const c = e.c ? `${e.c}::${n}` : n; this.put(LIB.asks[c] ? f.ask(c, []) : LIB.constants[c] && false ? f.give('read', LIB.constants[c]) : f.const('the ' + c), { c });
  }
  /** Whether this fits a pattern of `when` or `rescue`. */
  match(p, e, v, many) { const f = this.fn; if (e.c || e.v && f.p.classes.has(e.v)) return f.give('test', `is a ${e.c ?? e.v}`, v, ...e.v ? [p] : []); f.match = f.give('work', many ? 'is one of' : '===', p, v); return f.asked(f.match, ['===', '=='], p, v); }

  // -- methods and classes
  define(name, iseq, single = this.single) {
    const f = this.fn, cls = this.cls; if (!f.isStart) { f.lost('a method that is made later'); return; } if (HOOKS.test(name)) f.lost('the method ' + name); const title = cls ? `${cls}.${single ? 'self.' : ''}${name}` : name, g = new Fn(f.p, { title, iseq, cls, single, file: f.file }); iseq.nest = this.nest(); g.function(); f.p.kinds[g.id] = 'method'; const d = f.give('func', g.id);
    if (!cls) { f.p.top ??= {}; f.p.top[name] = g.id; if (f.p.loose.includes(name)) { const o = f.object(); for (const n of f.p.keys(name)) f.do('put', o, n, d); } return; }
    const [C, P] = this.objects(); for (const n of f.p.keys(name)) { if (single || this.both) f.do('put', C, n, d); if (!single) f.do('put', P, n, d); }
  }
  objects() { return [this.C, this.P]; }
  class(name, iseq, flags) {
    const f = this.fn, [, e] = this.pop(), [, base_] = this.pop(), kind = flags & 7; if (!f.isStart) { f.lost('a class that is made later'); this.put(f.const('nil')); return; }
    if (kind === 1) { const r = new Run(f, iseq, { self: this.C, cls: this.cls, single: true }); Object.assign(r, { C: this.C, P: this.P }); if (!this.cls || !base_.self) { f.lost('a class of one thing'); this.put(f.const('nil')); return; } iseq.nest = this.nest(); f.boxes(iseq); r.emit((x) => this.put(x), []); r.ended(this); return; }
    const path = iseq.cls, c = f.p.classes.get(path); f.p.vars.add(path); if (!this.nest().length && (LIB.constants[name] || /^(Object|Kernel|Integer|Float|Numeric|Symbol|NilClass|Comparable|Enumerable|Proc|Range|Time|Module|Class)$/.test(name)) && !c.up) f.lost(`another ${name}`);
    let C, P; if (!c.made) { c.made = true; [C, P] = this.thing(path, c.module); const up = f.p.sup(path); c.extra = up?.startsWith('?') ? up.slice(1) : null;
      if (up && !c.extra) { const u = f.give('read', up); f.do('put', C, '^', u); f.do('put', P, '^', f.give('get', u, '.things')); } else if (c.extra) { if (BAD.test(c.extra.split('::').at(-1))) f.do('put', P, '^', f.give('read', 'error')); else if (LIB.constants[c.extra]) f.do('put', P, '^', f.give('read', LIB.constants[c.extra])); else if (e.v === undefined && !/^(Object|BasicObject)$/.test(c.extra)) f.lost('a class above ' + path); } else if (f.p.loose.length) f.do('put', P, '^', f.object()); if (!c.module) this.new(path, C);
    } else { C = f.give('read', path); P = f.give('get', C, '.things'); }
    const r = new Run(f, iseq, { self: C, cls: path }); Object.assign(r, { C, P }); f.boxes(iseq); r.emit((x) => this.put(x), []); r.ended(this);
  }
  /** The inside of a class is done where it is written. */
  ended() { this.fn.pending ??= []; this.fn.pending.push(() => this.caught()); }
  thing(path, module) { const f = this.fn, C = f.give('make', `${module ? 'module' : 'class'} ${path}`); f.do('write', path, C); const P = f.give('make', `things of ${path}`); f.do('put', C, '.things', P); f.do('put', P, 'class', C); return [C, P]; }
  /** What happens when something new of this class is made. */
  new(path, C) {
    const f = this.fn, p = f.p, m = p.def(path, 'initialize'), bad = p.ups(path).some((u) => BAD.test(p.classes.get(u)?.extra?.split('::').at(-1) ?? '')); let names;
    if (m?.fields) names = ['self', ...m.fields.map((_, n) => `${n + 1}`), ...m.fields, '&']; else if (m?.iseq) { const g = new Fn({ ...p, name: (n) => n, at: {}, fns: [], __proto__: Program.prototype }, { title: 'x', iseq: null }), a = m.iseq.args, fixed = (a.lead_num ?? 0) + (a.opt ? a.opt.length - 1 : 0); void g; const some = a.rest_start !== undefined || a.post_num ? MANY + (a.post_num ?? 0) : 0, kws = (a.keyword ?? []).map((k) => Array.isArray(k) ? k[0].s : k.s); names = ['self', ...Array.from({ length: fixed + some }, (_, n) => `${n + 1}`), ...kws, ...a.kwrest !== undefined ? [...p.named].filter((n) => !kws.includes(n)).sort() : [], '&']; } else names = bad ? ['self', '1', '&'] : ['self', '&'];
    const d = f.small(`${path}.new`, names, (g) => { const o = g.give('make', path.split('::').at(-1)); g.do('put', o, '^', g.give('get', 0, '.things')); if (bad) { g.do('put', o, 'class', g.const(path)); g.do('put', o, 'message', names.includes('1') ? 1 : g.const(path)); } if (m) g.do('send', g.reg(), o, 'initialize', ...names.slice(1).map((n, j) => /^\d+$/.test(n) ? j + 1 : [n, j + 1])); return o; }, [`${m?.cls ?? path}.initialize`]); f.do('put', C, 'new', d);
  }
  /** Something with fields and nothing else. */
  fields(x) {
    const f = this.fn, { path, fields, fixed } = x; f.p.vars.add(path); const c = f.p.classes.get(path); c.made = true; const [C, P] = this.thing(path, false), put = (n, names, body) => { const d = f.small(`${path}.${n}`, names, body, [`${path} fields`]); for (const k of f.p.keys(n)) f.do('put', P, k, d); };
    put('initialize', ['self', ...fields.map((_, n) => `${n + 1}`), ...fields, '&'], (g) => { fields.forEach((n, j) => g.do('put', 0, '@' + n, g.give('mix', 'or', j + 1, fields.length + j + 1))); return g.const('nil'); });
    for (const n of fields) { put(n, ['self', '&'], (g) => g.give('get', 0, '@' + n)); if (!fixed) put(n + '=', ['self', '1', '&'], (g) => { g.do('put', 0, '@' + n, 1); return 1; }); }
    const map = (g) => { const m = g.made('map'); for (const n of fields) g.do('put', m, `[:${n}]`, g.give('get', 0, '@' + n)); return m; }; put('to_h', ['self', '&'], map); put('deconstruct_keys', ['self', '1', '&'], map); for (const n of ['to_a', 'deconstruct']) put(n, ['self', '&'], (g) => g.list(fields.map((y) => g.give('get', 0, '@' + y)))); if (fixed) put('with', ['self', ...fields, '&'], (g) => { const o = g.give('make', path); g.do('put', o, '^', g.give('get', 0, '^')); fields.forEach((n, j) => g.do('put', o, '@' + n, g.give('mix', 'or', j + 1, g.give('get', 0, '@' + n)))); return o; });
    this.new(path, C); return [C, P];
  }
  super(l, named, blk) {
    const f = this.fn, p = f.p; let g = f; while (g.parent && g.iseq.type !== 'method') g = g.parent; const name = g.iseq.name, cls = g.cls, me = this.self(); if (!cls) return f.lost('super'); const c = p.classes.get(cls); if (c.module || c.mixes.length) { f.lost('super'); return f.const('nil'); }
    const up = p.sup(cls), m = !g.single && up && !up.startsWith('?') ? p.def(up, name) : null; if (m || g.single && up && !up.startsWith('?')) { const C = f.give('read', up), h = f.give('get', g.single ? C : f.give('get', C, '.things'), name); return f.give('apply', h, ['self', me], ...l, ...named, ...blk === null ? [] : [['&', blk]]); }
    if (name === 'initialize') { if (p.ups(cls).some((u) => BAD.test(p.classes.get(u)?.extra?.split('::').at(-1) ?? '')) && l.length) f.do('put', me, 'message', l[0]); return f.const('nil'); }
    if (/^(to_s|inspect|hash|==|eql\?|respond_to\?|freeze)$/.test(name)) return f.give('work', 'super ' + name, me, ...l); return f.lost('super ' + name);
  }

  // -- calls
  /** What a call is given: one after the other, by name, and what is in a list that is spread out. */
  args(a, name) {
    const f = this.fn, kn = a.k?.length ?? 0, n = a.n, all = []; for (let j = n; j--;) all.unshift(this.pop()); let l = all, named = [], dict = null; this.anns = all.map(([, e]) => e);
    if (kn) { named = a.k.map((k, j) => [k, all[n - kn + j][0]]); l = all.slice(0, n - kn); } else if (a.f & KWSPLAT && n) { dict = all[n - 1][0]; l = all.slice(0, n - 1); }
    l = l.map(([r]) => r); if (a.f & SPLAT && l.length) { const s = l.pop(); this.spread = s; for (let j = 0; j < MANY; j++) l.push(f.give('take', s, f.const(`${j}`))); } else this.spread = null;
    const own = f.p.kwOwn.has(name === 'new' ? 'initialize' : name) || name === 'new' && this.recvFields; if (dict !== null) { if (own) named = [...new Set((f.p.methods.get(name === 'new' ? 'initialize' : name) ?? []).flatMap((m) => m.fields ?? (m.iseq?.args.keyword ?? []).map((k) => Array.isArray(k) ? k[0].s : k.s).concat(m.iseq?.args.kwrest !== undefined ? [...f.p.named] : [])))].map((k) => [k, f.give('get', dict, `[:${k}]`)]); else l.push(dict); }
    else if (named.length && !own) { const m = f.made('map'); for (const [k, r] of named) f.do('put', m, `[:${k}]`, r); l.push(m); named = []; } return { l, named, all };
  }
  /** The block of a call, as a function: what is written there, `&name`, or something that was given. */
  blockOf(a, iseq, what) {
    const f = this.fn; if (iseq) { if (iseq.breaks && !iseq.lambda) { iseq.mark = f.give('make', '(back)'); (this.iseq.out ??= new Map()).set(iseq.at.join(), iseq.mark); } if (/^(instance_eval|instance_exec|class_eval|module_eval|class_exec)$/.test(what)) return f.inner(iseq, what, { own: true }); return f.inner(iseq, what); }
    if (!(a.f & BLOCK)) return null; const [r, e] = this.pop(); if (e.lit === null) return null; if (e.lit && typeof e.lit === 'object' && 's' in e.lit) { const n = e.lit.s; return f.small(`${f.title}.~&${n}`, ['1', '2', '&'], (g) => { const run = new Run(g, { code: [], tries: [], locals: [], label: new Map(), nest: this.nest(), type: 'block', name: '' }, { self: 0 }); run.st = []; return run.call(n, 0, [1], [], null, {}, {}); }); } return r;
  }
  send(a, iseq, x, k) {
    const f = this.fn, name = a.m, what = iseq ? name.replace('core#', '') : name; if (x.path) { for (let n = a.n; n--;) this.pop(); this.pop(); const [C, P] = this.fields(x); if (iseq) { const r = new Run(f, iseq, { self: C, cls: x.path }); iseq.nest = this.nest(); Object.assign(r, { C, P }); f.boxes(iseq); r.emit(() => {}, []); r.ended(); } this.put(C, { v: x.path }); return; }
    const pre = this.st.length - a.n - (a.f & BLOCK ? 1 : 0) - 1, recv = this.st[pre] ?? {}; if (name === 'define_method' || name === 'define_singleton_method') { const e = this.st[pre + 1]; if (iseq && e?.lit?.s && this.C && f.isStart) { for (let n = a.n; n--;) this.pop(); this.pop(); const single = name !== 'define_method' || this.single, d = f.inner(iseq, `=${this.cls}.${single ? 'self.' : ''}${e.lit.s}`, { own: true, cls: this.cls, single, lambda: true }); for (const n of f.p.keys(e.lit.s)) f.do('put', single ? this.C : this.P, n, d); this.put(f.const('nil')); return; } f.lost(name); }
    const blk = this.blockOf(a, iseq, what), { l, named, all } = this.args(a, name), anns = this.anns, spread = this.spread, [r, e] = this.pop(); void k;
    if (e.core) { this.put(this.core(name, l, anns, blk, r)); return; }
    if (this.cls && a.f & FCALL && this.C && e.self && this.directive(name, l, anns, blk)) return;
    this.put(this.call(name, r, l, named, blk, e, { fcall: !!(a.f & FCALL), anns, spread, all }), this.known(name, e));
  }
  known(name, e) { return name === 'freeze' && e.lit !== undefined ? e : {}; }
  core(name, l, anns, blk, r) {
    const f = this.fn; if (name === 'core#lambda' || name === 'lambda') return blk; if (name === 'core#set_method_alias') { this.alias(l.at(-2), anns.at(-2), anns.at(-1)); return f.const('nil'); } if (name === 'core#hash_merge_kwd' || name === 'core#hash_merge_ptr') { const [m, ...o] = l; if (name.endsWith('ptr')) { for (let j = 0; j < o.length; j += 2) f.keep_(m, anns[j + 1], o[j], o[j + 1]); return m; } return f.give('lib', 'copy', 'map.**', m, ...o); }
    if (name === 'core#raise') { f.do('fail', f.error('error', l[1])); return f.const('nil'); } f.lost(name); return f.const('nil') ?? r;
  }
  alias(_, to, from) { const f = this.fn; if (!to?.lit?.s || !from?.lit?.s || !this.P) { f.lost('another name for a method'); return; } const o = this.single ? this.C : this.P, d = f.give('get', o, from.lit.s); if (!f.p.def(this.cls, from.lit.s)) f.lost(`another name for ${from.lit.s}`); for (const n of f.p.keys(to.lit.s)) f.do('put', o, n, d); }
  /** What a class says about itself. */
  directive(name, l, anns, blk) {
    const f = this.fn, [C, P] = [this.C, this.P], put = (r) => { this.put(r ?? f.const('nil')); return true; }, names = anns.map((e) => e.lit?.s), o = this.single ? C : P; void blk;
    if (/^attr(_reader|_writer|_accessor)?$/.test(name) && names.every(Boolean)) { for (const n of names) { const t = `${this.cls}.${this.single ? 'self.' : ''}`; if (!/writer/.test(name)) { const d = f.small(t + n, ['self', '&'], (g) => g.give('get', 0, '@' + n), [`${t}${n} attr`]); for (const k of f.p.keys(n)) f.do('put', o, k, d); } if (/writer|accessor/.test(name)) f.do('put', o, n + '=', f.small(`${t}${n}=`, ['self', '1', '&'], (g) => { g.do('put', 0, '@' + n, 1); return 1; }, [`${t}${n}= attr`])); } return put(); }
    if (/^(private|public|protected|private_constant|private_class_method|public_class_method|module_function)$/.test(name)) { if (name === 'module_function') { if (!l.length) this.both = true; else for (const n of names) for (const k of f.p.keys(n)) f.do('put', C, k, f.give('get', P, n)); } return put(); }
    if (/^(include|extend)$/.test(name)) { l.forEach((r, j) => { const e = anns[j]; if (e.self) f.do('put', C, '^', P); else if (e.v) f.do('put', name === 'extend' ? C : o, '^', f.give('get', r, '.things')); else if (!/^(Comparable|Enumerable|MonitorMixin|Singleton|Kernel)$/.test(e.c)) f.lost(`what ${e.c} adds`); else if (e.c === 'Singleton') f.do('put', C, 'instance', f.give('get', C, 'new')); }); return put(); }
    if (name === 'alias_method') { this.alias(null, anns[0], anns[1]); return put(); } return false;
  }
  /** What somebody of the program says themselves when it is gone through: everything that is given to the block of their `each`. */
  walked(r) { const f = this.fn; if (!f.p.methods.has('each')) return r; const l = f.made('list'), g = f.small(`${f.title}.~each`, ['1', '&'], (g_) => { g_.holds.push({ key: 'list' }); g_.do('fill', g_.give('held', 0), g_.const('next'), 0); return g_.const('nil'); }); f.code.at(-1).push(l); f.do('send', f.reg(), r, 'each&', ['&', g]); return f.give('mix', 'of', r, l); }
  call(name, r, l, named, blk, e = {}, o = {}) {
    const f = this.fn, p = f.p, own = p.methods.has(name), give = (...s) => f.give(...s), B = blk === null ? [] : [blk], N = blk === null ? [] : [['&', blk]], all = [...l, ...named.map(([, x]) => x)], anns = o.anns ?? [], word = (j) => anns[j]?.lit?.s ?? (typeof anns[j]?.lit === 'string' ? anns[j].lit : undefined);
    // One of the whole program, and no other has its name.
    if (o.fcall && p.tops.has(name) && p.methods.get(name).length === 1) { const to = p.top?.[name]; if (to) return give('call', to, ['self', r], ...l, ...named, ...N); return give('call', name, ['self', r], ...l, ...named, ...N); }
    if (o.fcall && !own) { const k = this.kernel(name, r, l, blk, anns, all, o, word); if (k !== undefined) return k; }
    if (e.c) { const k = this.outside(e.c, name, l, blk, B, N, all); if (k !== undefined) return k; }
    if (/^(__send__|send|public_send)$/.test(name) && !own) { const n = word(0); if (n === undefined) { f.lost('a method by name'); return f.const('nil'); } return this.call(n, r, l.slice(1), named, blk, e, { ...o, fcall: name !== 'public_send', anns: anns.slice(1) }); }
    if (!own) { const k = this.every(name, r, l, blk, anns, word, e); if (k !== undefined) return k; }
    const k = this.operator(name, r, l, e, anns, own); if (k !== undefined) return k;
    if (/^(call|\(\)|yield)$/.test(name) || name === '===' && l.length && !own) return f.apply(r, l, [...named, ...N]);
    if (name === 'message' && !own) return give('mix', 'says', give('get', r, 'message'), f.text(give('work', 'message', r)));
    const ways = WAYS.get(name), key = (blk === null ? [`${name}/${l.length}`, name] : [`${name}/${l.length}&`, `${name}&`]).find((w) => ways?.has(w)), id = key ?? name, plain = PLAIN.has(name);
    if (!own && !key && WALKED.has(name) && (blk !== null || !plain)) return this.each(name, r, l, blk);
    if (!own && plain && !(key && shared.has(name)) && blk === null) { if (FAILS.has(name)) f.fails(name, r, ...all); const w = give('work', name, r, ...all); return PARTS.has(name) ? this.parts(w) : TEXTS.has(name) ? f.text(w) : w; }
    if (AROUND.has(name) && !own) { f.do('ask', f.reg(), name, r, ...l); const v = blk === null ? f.const('nil') : f.apply(blk, [r]); f.do('ask', f.reg(), name, r); return v; }
    if (key && !own && ways.get(key) < 1 + l.length + B.length) f.lost(`${name} with more`);
    if (key && FAILS.has(name) && !(name === 'fetch' && (l.length > 1 || blk !== null))) f.fails(name, r, ...l);
    const by = key && !own ? /^(include\?|member\?|index|find_index|rindex|delete|count|key|value\?|has_value\?)$/.test(name) && l.length ? f.among(['=='], r, l[0]) : [] : [], from = key ? this.walked(r) : r;
    if (own && plain) p.asks[id] = { looks: 1, calm: 1, plain: 1 }; if (plain && key) p.asks[key] = { looks: 1, calm: 1, plain: 1 };
    const d = give('send', from, id, ...own ? l : this.said(name, l), ...by, ...named, ...N); return TEXTS.has(name) && !key && !own ? f.says(d) : d;
  }
  parts(w) { const f = this.fn, l = f.made('list'); f.do('fill', l, f.const('each'), f.text(w)); return l; }
  /** Something that is worked out for the block, one after the other: the lines of a text, or the numbers up to one. */
  each(name, r, l, blk) {
    const f = this.fn, x = f.give('work', name, r, ...l, ...name.startsWith('each_') ? [f.give('send', r, '(next)')] : []); if (blk === null) return this.parts(x); const back = /^(g?sub!?|scan)$/.test(name), n = f.give('const', 'nothing yet'), top = f.code.length, item = f.text(x), c = f.give('work', 'more', x), b = f.do('branch', c, 0), j = f.do('jump', 0); f.here(b); f.match = item; const v = f.apply(blk, [item]); if (back) f.do('work', n, 'and', n, v); f.do('jump', top); f.here(j); if (name.endsWith('!')) f.do('send', f.reg(), r, name, n); return back && !name.endsWith('!') ? f.text(f.give('work', name, r, n)) : r;
  }
  /** What is there without anybody: `puts`, `raise`, `loop`. */
  kernel(name, r, l, blk, anns, all, o, word) {
    const f = this.fn, give = (...s) => f.give(...s), said = (n, l) => this.said(n, l);
    switch (name) {
      case 'raise': case 'fail': { let x; const e = anns[0] ?? {}; if (!l.length) x = this.iseqError() ?? f.error('RuntimeError'); else if (e.v && f.p.classes.has(e.v)) { const c = l[0]; x = give('send', c, 'new', ...l.slice(1, 2)); } else if (e.c) x = f.error(e.c, l[1]); else x = give('mix', 'raise', l[0], f.error('RuntimeError', l[0])); f.do('fail', x); this.dead = true; return f.const('nil'); }
      case 'loop': { if (blk === null) { f.lost('loop'); return f.const('nil'); } const top = f.code.length; f.apply(blk, []); const c = give('work', 'it goes on', blk); f.do('branch', c, top); return f.const('nil'); }
      case 'lambda': case 'proc': return blk ?? f.lost(name); case 'block_given?': return give('work', 'is there', f.take(f.block())); case 'binding': case 'eval': case 'instance_eval': case 'instance_exec': case 'class_eval': case 'catch': case 'throw': case 'fork': case 'exec': case 'system': case '`': case 'autoload': case 'load': case 'set_trace_func': case 'trace_var': case 'callcc': case 'spawn': { f.lost(name); return f.const('nil'); }
      case 'require': { const n = word(0); if (n === undefined) f.lost('a file by name'); return f.const('true'); } case 'require_relative': { const n = word(0)?.split('/').at(-1).replace(/\.rb$/, ''); if (!f.p.files.has(n)) { f.lost('a file that is not there'); return f.const('true'); } if (!f.isStart || f !== f.p.now) { /* it is read once, and that is at the beginning */ } const g = f.p.files.get(n); if (!f.p.done.has(n)) f.p.file(g); return f.const('true'); }
      case '__method__': return f.const(this.methodOf()); case '__dir__': return f.const('here'); case 'caller': return give('work', 'caller'); case 'private': case 'public': case 'include': if (!this.cls) { if (name === 'include') f.lost('include'); return f.const('nil'); } break;
      case 'method': { const n = word(0); if (n === undefined) { f.lost('a method by name'); return f.const('nil'); } return this.asFunction(r, n, true); } default:
    }
    const c = LIB.calls[name]; if (c) return this.make(c, name, l, blk, all); const key = LIB.asks['Kernel.' + name] ? 'Kernel.' + name : name; if (LIB.asks[key] && !f.p.asks[name]?.plain) { const d = f.ask(key, [...said(name, all), ...blk === null ? [] : [blk]]); return TEXTS.has(name) ? f.says(d) : d; } return undefined;
  }
  /** What is shown to somebody is what it says of itself. */
  said(name, l) { const f = this.fn; return /^(puts|print|p|pp|warn|printf|write)$/.test(name) ? l.map((x) => f.asked(f.give('work', 'says', x), [/^pp?$/.test(name) ? 'inspect' : 'to_s'], x)) : l; }
  iseqError() { let r = this; while (r) { if (r.error !== undefined) return r.error; r = r.owner?.[0]; } return null; }
  /** A method that is given away is a function that remembers whom it belongs to. */
  asFunction(r, n, fcall) { const f = this.fn, nest = this.nest(), d = f.small(`${f.title}.~${n}`, ['1', '2', '3', '&'], (g) => { g.holds.push({ key: 'self' }); const me = g.give('held', 0), run = new Run(g, { code: [], tries: [], locals: [], label: new Map(), nest, type: 'block', name: '' }, { self: me }); run.st = []; return run.call(n, me, [0], [], null, {}, { fcall }); }); f.code.at(-1).push(r); return d; }
  make(c, name, l, blk, all) {
    const f = this.fn; let [kind, own = 'list'] = c.split(' '); if (kind[0] === '!') { kind = kind.slice(1); f.fails(name, ...all); } if (kind === 'work') { const w = f.give('work', name, ...all.map((x) => /^(String|format|sprintf|JSON\..*)$/.test(name) ? f.asked(f.give('mix', 'says', x), ['to_s', 'to_json'].filter((m) => m !== 'to_json' || name.startsWith('JSON')), x) : x), ...blk === null ? [] : [blk]); return TEXTS.has(name) ? f.text(w) : w; }
    if (kind === 'new' && own === 'object') return f.give('make', 'object'); if (name === 'Hash.new' && blk !== null) { f.p.defaults = true; const m = f.made('map'); f.do('put', m, '.default', blk); return m; } if (name === 'Set.new' && !l.length) return f.made('set'); return f.give('lib', kind, kind === 'data' || kind === 'flat' || /^(new|copy|filled)$/.test(kind) ? own : `${own}.${name}`, ...l, ...blk === null ? [] : [blk]);
  }
  /** Something of a library that is called by the name of its class. */
  outside(c, name, l, blk, B, N, all) {
    const f = this.fn, id = `${c}.${name}`, last = c.split('::').at(-1); if (BAD.test(last) && (name === 'new' || name === 'exception')) return f.error(c, l[0]); if (/^(===|==|name|to_s|inspect|!=|hash)$/.test(name)) return name === '===' ? f.give('test', `is a ${c}`, l[0]) : f.give('work', id, ...l);
    const k = LIB.calls[blk === null ? id : id + '&'] ?? LIB.calls[id]; if (k) return this.make(k, id, l, blk, all); if (AROUND.has(id) || LIB.asks[id] && blk !== null && !/^(Thread|Signal|Timer)/.test(id)) { const o = f.ask(id, all); if (blk === null) return o; const v = f.apply(blk, [o]); if (id === 'File.open') f.do('send', f.reg(), o, 'close'); return v; }
    if (c === 'Kernel') return this.kernel(name, f.const('nil'), l, blk, this.anns ?? [], all, {}, () => undefined); const d = f.ask(id, [...all, ...B]); return TEXTS.has(id) ? f.says(d) : d;
  }
  /** What everything can do. */
  every(name, r, l, blk, anns, word, e) {
    const f = this.fn, give = (...s) => f.give(...s);
    switch (name) {
      case 'nil?': return give('work', 'is missing', r); case 'tap': f.apply(blk, [r]); return r; case 'then': case 'yield_self': return f.apply(blk, [r]); case 'itself': case 'freeze': case 'to_proc': return r; case 'is_a?': case 'kind_of?': case 'instance_of?': return give('test', `is a ${anns[0]?.c ?? anns[0]?.v ?? 'class'}`, r, ...anns[0]?.v ? [l[0]] : []);
      case 'respond_to?': return give('test', `can ${word(0)}`, r); case 'equal?': return give('test', 'is', r, l[0]); case 'object_id': case '__id__': return give('test', 'number', r); case 'class': if (e.self || true) return give('mix', 'class', give('get', r, 'class'), give('test', 'class', r)); break;
      case 'instance_variable_get': case 'instance_variable_set': { const n = word(0); if (!n) { f.lost(name); return f.const('nil'); } if (l.length > 1) { f.do('put', r, n, l[1]); return l[1]; } return give('get', r, n); }
      case 'method': { const n = word(0); if (n) return this.asFunction(r, n, true); f.lost(name); return f.const('nil'); } case 'instance_eval': case 'instance_exec': if (blk !== null) return give('apply', blk, ['self', r], ...l); f.lost(name); return f.const('nil');
      case 'extend': case 'define_singleton_method': case 'singleton_class': case 'class_eval': case 'module_eval': case 'class_exec': case 'const_get': case 'const_set': case 'remove_method': case 'undef_method': case 'remove_const': case 'instance_method': case 'alias_method': case 'define_method': case 'class_variable_set': case 'class_variable_get': case 'remove_instance_variable': case 'public_method': case 'curry': f.lost(name); return f.const('nil');
      case 'join': if (!l.length && e.c === undefined) { /* of a thread as well as of a list */ } break; default:
    } return undefined;
  }
  /** What is written between two things, or around one. */
  operator(name, r, l, e, anns, own) {
    const f = this.fn, give = (...s) => f.give(...s), x = l[0], number = (a) => typeof a?.lit === 'number';
    if (name === '!' && !own) return give('work', '!', r); if (/^(==|!=|eql\?|=~|!~|<=>|<|>|<=|>=|===)$/.test(name) && l.length === 1) {
      if (name === '===' && (e.v && f.p.classes.has(e.v))) return give('test', `is a ${e.v}`, x, r); if (name === '===' && f.p.methods.has('call')) return undefined; if (name === '===' && e.lit === undefined) { const d = give('work', '===', r, x); f.match = d; this.fn.do('move', d, give('mix', 'or', d, f.apply(r, [x]))); return f.asked(d, ['===', '=='], r, x); }
      const d = give('work', name, r, x); if (/~|===/.test(name)) f.match = d; const names = name === '!=' ? ['!=', '=='] : CMP.has(name) ? [name, '<=>'] : name === '<=>' ? ['<=>'] : name === '===' ? ['===', '=='] : [name]; return f.asked(d, names, r, x); }
    if (/^(\+|-|\*|\/|%|\*\*|&|\||\^|-@|~|>>)$/.test(name) && l.length <= 1) { if (/^[/%]$|^\*\*$/.test(name) && !(number(anns[0]) && anns[0].lit !== 0)) f.fails('by nothing', x); const d = give(/^[+\-*&|]$/.test(name) ? 'mix' : 'work', name, r, ...l); if (name === '%') return f.asked(f.text(d), ['%'], r, x); return f.asked(d, [name], r, x); }
    if (name === '[]' && l.length === 1 && !(anns[0]?.lit?.r)) return f.fetch(r, anns[0], x); if (name === '[]') { if (l.length === 1) l.push(f.const('of')); if (l.length !== 2) { f.lost('[]'); return f.const('nil'); } f.p.asks['[]/2'] = { looks: 1, calm: 1, plain: 1 }; return f.asked(give('send', r, '[]/2', ...l), ['[]'], r, x); }
    if (name === '[]=') { const v = l.at(-1); if (l.length > 2) { f.do('lib', f.reg(), 'join', 'list.[]=', r, v, l[0], l[1]); return v; } if (own) f.do('send', f.reg(), r, '[]=', x, v); const a = anns[0]; if (typeof a?.lit === 'string' || a?.lit && typeof a.lit === 'object' && 's' in a.lit) f.do('put', r, `[${lit(a.lit)}]`, v); else { f.do('fill', r, x, v); if (a?.lit === undefined) f.do('fill', r, x, x); } return v; }
    if (name === '<<' && number(e) && number(anns[0])) return give('work', '<<', r, x); return undefined;
  }
}
Fn.prototype.keep_ = function (m, a, k, r) { if (typeof a?.lit === 'string' || a?.lit && typeof a.lit === 'object' && 's' in a.lit) this.do('put', m, `[${lit(a.lit)}]`, r); else { this.do('fill', m, k, r); this.do('fill', m, k, k); } };
