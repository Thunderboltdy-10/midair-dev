// JavaScript, in the form that every language is brought into (core/Midair/Program.lean).
//
// It reads the built file of one process and runs nothing. What it cannot follow it says with a step `lost`, and then nothing that could be reached from there is
// changed while the application runs. What belongs to the language and to Node is written down in library.json, as data.
import fs from 'node:fs';
import { inside, names, read } from '../../js/build/scope.js'; import * as PAGE from './page.js'; import { bundled, isShort, model as BUNDLED } from './bundled.js'; import { asks as VIEW, parts, survey } from './parts.js';
/** What belongs to the language can change what it is given, and what such things have in them. It sees nothing of a page, a file or a connection. */
const MEMORY = { reads: ['memory'], writes: ['memory'] };
const NODE = JSON.parse(fs.readFileSync(new URL('library.json', import.meta.url), 'utf8')), LANGUAGE = new Set(NODE.language); for (const k of NODE.memory) NODE.asks[k] ??= MEMORY;
/** What browsers and Node have by themselves. Whatever else a program puts there is a variable of its own. */
const NAMES = new Set(JSON.parse(fs.readFileSync(new URL('names.json', import.meta.url), 'utf8'))), AROUND = /^(globalThis|window|self)$/, ours = (k) => !NAMES.has(k) && !/^(on|moz|webkit)/.test(k);
const there = (l, get) => Object.fromEntries(Object.entries(l).map(([k, t]) => [(get ? 'look at ' : 'change ') + k, { looks: 1, calm: 1, there: 1, [get ? 'reads' : 'writes']: t.filter((x) => x !== '*') }]));
/** What is known where this runs: the language, and what Node does or what a page does. */
const about = (page, text, html) => { const filled = page && (html === undefined || PAGE.filled.test(html + text) && !PAGE.watched(text, html)), put = (l) => filled ? Object.fromEntries(Object.entries(l).map(([k, a]) => [k, PAGE.withPut(a)])) : l; const gets = page ? put({ ...PAGE.gets, ...PAGE.pieces.some((k) => text.includes(k)) ? PAGE.pieceGets : {}, ...PAGE.loose.test(text) ? PAGE.looseGets : {}, 'document.title': ['title'] }) : {}, sets = page ? { ...PAGE.sets, ...PAGE.loose.test(text) ? PAGE.looseSets : {} } : {}; const asks = page ? put({ ...NODE.asks, ...PAGE.asks, ...PAGE.stirred.test(text) ? PAGE.stirs : {}, ...there(gets, true), ...there(sets, false), ...Object.fromEntries(PAGE.shown.map((k) => ['change ' + k, { looks: 1, calm: 1, there: 1, shown: 1, writes: PAGE.sets[k] }])), empty: { looks: 1, calm: 1, there: 1, writes: ['tree'] }, ...Object.fromEntries(PAGE.texts.map((k) => ['[' + k, { looks: 1, calm: 1, plain: 1, there: 1 }])) }) : NODE.asks; return { lib: { ...NODE, asks }, names: new Set([...Object.values(CLASSES).flatMap((c) => Object.keys(c)), ...Object.keys(asks), ...NODE.plain]), gets, sets }; };
let LIB = NODE, KNOWN, GETS, SETS;
const CLASSES = { ...LIB.classes, data: Object.assign({}, ...LIB.data.map((c) => LIB.classes[c]), { '(items)': undefined }) }, LISTS = new Set(LIB.lists);
/** How many things a function can be given where that is not written. */
const MANY = 6;
/** What the language calls by itself when something is made into a text or a number. */
const SAYS = ['toString', 'valueOf', 'toJSON', 'Symbol.toPrimitive', 'Symbol.iterator', 'Symbol.hasInstance'];
const isFn = (n) => /Function/.test(n.type), isClass = (n) => /^Class(Decl|Expr)/.test(n.type);
const named = (k) => k.type === 'PrivateIdentifier' ? '#' + k.name : k.type === 'Identifier' ? k.name : String(k.value);
/** The name of a field where it is written there, and otherwise null. */
const key = (n) => n.type === 'MemberExpression' ? (n.computed ? fixed(n.property) : named(n.property)) : n.computed ? fixed(n.key) : named(n.key);
const fixed = (n) => n.type === 'Literal' && !n.regex ? String(n.value) : n.type === 'TemplateLiteral' && !n.expressions.length ? n.quasis[0].value.cooked : n.type === 'MemberExpression' && !n.computed && n.object.type === 'Identifier' && !n.object.ref && n.object.name === 'Symbol' ? 'Symbol.' + n.property.name : null;

/** Which process somebody asks for a way to, where it is written there. */
const way = (n) => { const c = n.type === 'CallExpression' && n.callee, to = c && c.type === 'MemberExpression' && !c.computed && c.property.name === 'connect' && c.object.type === 'Identifier' && !c.object.ref && c.object.name === 'midair' && n.arguments[0]; return to && to.type === 'Literal' && typeof to.value === 'string' ? to.value : null; };

class Program {
  fns = []; vars = new Map(); names = new Set(); asks = { ...LIB.asks }; units = new Map(); fields = new Map();
  /** @param {{role: string, heard: Set<string>}} about `heard` are the processes that have a way to this one */
  constructor(text, file, { role, heard, libraries = new Map() }) {
    this.role = role; this.heard = heard; this.ports = new Set();
    this.more = []; this.keeps = []; this.copying = null; if (libraries.size) Object.assign(this.asks, VIEW, ...[...libraries.values()].map((l) => l.asks ?? {}));
    for (const n of LIB.plain) this.asks[n] = { looks: 1, calm: 1, ...this.asks[n], plain: 1 };
    this.prog = read(text, file); this.text = text; const all = [this.prog.ast], top = this.prog.top; this.bundled = bundled(this.prog); const puts = (n) => n.type === 'VariableDeclarator' && this.bundled.has(n.id.ref) && !isShort(this.bundled.get(n.id.ref)), bundler = (n) => n.type === 'CallExpression' ? this.bundled.get(n.callee.ref) : undefined;
    this.says = new Set(); this.mine = new Set(); this.gets = new Set(); this.sets = new Set(); this.symbols = new Set(); this.news = new Set(); this.changed = new Set();
    for (let n; (n = all.pop());) {
      if (puts(n)) continue; for (const x of inside(n)) all.push(x);
      if (bundler(n) === '__export' && n.arguments[1].type === 'ObjectExpression') for (const x of n.arguments[1].properties) this.gets.add(key(x)); // each of them is asked for when somebody looks at it
      if (bundler(n) === '__publicField' && fixed(n.arguments[1]) !== null) this.mine.add(fixed(n.arguments[1]));
      if (n.type === 'MethodDefinition' || n.type === 'PropertyDefinition' || n.type === 'Property' && n.parent.type === 'ObjectExpression') { const k = key(n); if (k === null) continue; if (SAYS.includes(k)) this.says.add(k); this.mine.add(k); if (n.kind === 'get') this.gets.add(k); if (n.kind === 'set') this.sets.add(k); }
      if (SAYS.includes(fixed(n))) { const k = fixed(n); if (!(n.parent.computed && (n.parent.key === n || n.parent.property === n))) { this.symbols.add(k); this.says.add(k); } }
      if (n.type === 'MemberExpression') { const k = key(n), p = n.parent; if (k !== null && p.type === 'AssignmentExpression' && p.left === n) this.mine.add(k); if (k === 'prototype' && n.object.ref) this.news.add(n.object.ref); }
      if (n.type === 'NewExpression' && n.callee.ref) this.news.add(n.callee.ref);
      for (const x of n.type === 'AssignmentExpression' ? names(n.left) : n.type === 'UpdateExpression' ? [n.argument] : /^For(In|Of)/.test(n.type) && n.left.type !== 'VariableDeclaration' ? names(n.left) : []) if (x.ref) this.changed.add(x.ref);
      if (way(n) !== null) this.ports.add(way(n));
      if (n.type === 'PropertyDefinition' && n.value) for (const l = [n.value]; l.length;) { const x = l.pop(); if (x.ref) x.ref.inner = true; l.push(...inside(x)); } // it runs in the constructor
    }
    this.around(text);
    for (const v of top.vars) if (v.scope === top.scope && v.kind !== 'import') this.vars.set(v, this.varName(v.name));
    const all_ = new Fn(this, null, '(program)', top); this.view = libraries.size ? survey(this.prog, libraries, (n) => all_.dotted(n)) : null; all_.whole();
  }
  /** What the program puts into the page or the process itself, as in `window.app = app`. It is known where that is never in anybody's hand without the name of what is asked of it. */
  around(text) {
    this.globals = new Set(); const all = [this.prog.ast]; if (/\b(defaultView|frames)\b/.test(text)) return; const put = (k) => { if (ours(k)) this.globals.add(k); };
    for (let n; (n = all.pop());) {
      all.push(...inside(n)); const p = n.parent, last = (k) => p.type === 'AssignmentExpression' && p.left === n && put(k);
      if (n.type === 'Identifier' && !n.ref && !(p.type === 'MemberExpression' && p.property === n && !p.computed) && !(/^(Property|MethodDefinition|PropertyDefinition)$/.test(p.type) && p.key === n && !p.computed)) { if (/^(top|parent|opener)$/.test(n.name) || AROUND.test(n.name) && !(p.type === 'MemberExpression' && !p.computed && !/^(globalThis|window|self|top|parent|opener)$/.test(p.property.name)) && !(p.type === 'UnaryExpression' && p.operator === 'typeof')) { this.globals.clear(); return; } }
      if (n.type === 'MemberExpression' && !n.computed && n.object.type === 'Identifier' && !n.object.ref && AROUND.test(n.object.name)) last(n.property.name);
    }
  }
  /** The variable that this is, where it is one of those. */
  ours(n) { const k = n.type === 'Identifier' ? !n.ref && n.name : n.type === 'MemberExpression' && !n.computed && n.object.type === 'Identifier' && !n.object.ref && AROUND.test(n.object.name) && n.property.name; if (!k || !this.globals.has(k)) return null; const v = 'window.' + k; if (!this.more.includes(v)) this.more.push(v); return v; }
  varName(n) { let k = n, i = 1; while ([...this.vars.values()].includes(k)) k = `${n}#${++i}`; return k; }
  /** Is this function only called, and given to those who do not wait for it? */
  only(v) { const all = [this.prog.ast]; for (let n; (n = all.pop());) { if (n.ref === v && n !== v.decl.id && n.parent.type !== 'CallExpression') return false; if (n.ref === v && n.parent.type === 'CallExpression' && n.parent.callee !== n && !LIB.late.some((l) => l.split('.').pop() === (n.parent.callee.name ?? n.parent.callee.property?.name))) return false; all.push(...inside(n)); } return true; }
  name(n) { let k = n, i = 1; while (this.names.has(k)) k = `${n}+${++i}`; this.names.add(k); return k; }
  /** What the functions of the language itself are made of. They are the same in every program. */
  own(name, fn) { if (!this.names.has(name)) { this.names.add(name); this.fns.push({ name, params: 0, ...fn }); } return name; }
}

class Fn {
  code = []; tries = []; n = 0; regs = new Map(); holds = []; ends = []; cleanups = []; chains = [];
  constructor(p, outer, title, unit, { name = p.name(title) } = {}) { Object.assign(this, { p, outer, title, unit, id: name }); }

  // ---- Steps --------------------------------------------------------------------------------------------------------------------------------
  reg() { return this.n++; }
  do(...s) { this.code.push(s); return this.code.length - 1; }
  give(op, ...a) { const r = this.reg(); this.do(op, r, ...a); return r; }
  const(v) { return this.give('const', typeof v === 'string' ? JSON.stringify(v) : String(v)); }
  here(...at) { for (const i of at) { const s = this.code[i]; s[s.length - 1] = this.code.length; } }
  /** What is not followed is there as it is written, so that it is noticed when it changes. */
  lost(n) { const a = this.const(n ? this.p.text.slice(n.start, n.end) : 'lost'), r = this.reg(); this.do('put', r, '?', a); return r; }
  /** Does something only if `c` is so, or only if it is not. */
  when(c, f) { const at = this.do('branch', c, 0), end = this.do('jump', 0); this.here(at); f(); this.here(end); }
  unless(c, f) { const at = this.do('branch', c, 0); f(); this.here(at); }
  lib(kind, name, ...a) { return this.give('lib', kind, name, ...a); }
  made(c, name = c) { const d = this.give('make', name); this.do('put', d, '^', this.give('read', c)); return d; }
  work(text, ...args) {
    const r = this.give('work', text, ...args);
    for (const m of this.p.says) for (const a of args) this.unless(r, () => this.do('send', r, a, m)); return r;
  }

  // ---- Variables ----------------------------------------------------------------------------------------------------------------------------
  top(v) { return this.p.vars.get(v); }
  /** What a function inside this one holds on to. `this` has no variable. */
  held(v) { let i = this.holds.indexOf(v); if (i < 0) i = this.holds.push(v) - 1; return this.give('held', i); }
  box(v) { if (v.unit !== this.unit) return this.held(v); let b = this.regs.get(v); if (b === undefined) this.regs.set(v, b = this.reg()); return b; }
  declare(v) { if (v.inner && !this.top(v)) this.do('make', this.box(v), v.name); }
  load(v) { const t = this.top(v); if (t) return this.give('read', t); if (v.unit !== this.unit || v.inner) return this.give('get', this.box(v), 'value'); return this.box(v); }
  store(v, r) { const t = this.top(v); if (t) this.do('write', t, r); else if (v.unit !== this.unit || v.inner) this.do('put', this.box(v), 'value', r); else this.do('move', this.box(v), r); }
  get hasThis() { return this.unit.arrow ? this.outer.hasThis : !this.unit.top; }
  me() { return !this.hasThis ? this.const('undefined') : this.unit.arrow ? this.held('this') : 0; }

  // ---- Functions and classes ----------------------------------------------------------------------------------------------------------------
  /** What a function is called: after what it is put into, or what it is given to. */
  hint(n) {
    if (n.id) return n.id.name; const p = n.parent; if (!p) return '';
    switch (p.type) {
      case 'VariableDeclarator': return p.id.name ?? ''; case 'AssignmentExpression': case 'AssignmentPattern': return this.p.text.slice(p.left.start, p.left.end).slice(0, 60);
      case 'Property': case 'MethodDefinition': case 'PropertyDefinition': { const k = key(p) ?? '[]', c = p.parent.type === 'ClassBody' ? p.parent.parent : p.parent, h = this.hint(c); return `${h && h + '.'}${p.kind === 'get' || p.kind === 'set' ? p.kind + ' ' : ''}${k}`; }
      case 'CallExpression': case 'NewExpression': return `~${p.callee.type === 'Identifier' ? p.callee.name : p.callee.type === 'MemberExpression' ? key(p.callee) ?? '' : ''}`;
      case 'ReturnStatement': return '~return'; default: return '~';
    }
  }
  fn(n) {
    const u = n.unit; let id = this.p.units.get(u); // the end of a `try` can be there more than once
    if (!id) { const f = new Fn(this.p, this, (this.outer ? this.title + '.' : '') + this.hint(n), u); this.p.units.set(u, id = f); f.function(); }
    const r = this.reg(); this.do('func', r, id.id, ...id.holds.map((v) => v === 'this' ? this.me() : this.box(v)));
    if (!u.arrow && n.type !== 'MethodDefinition' && (n.id && this.p.news.has(n.id.ref) || n.parent.type === 'VariableDeclarator' && this.p.news.has(n.parent.id.ref))) { const o = this.made('object', 'prototype'); this.put(o, 'constructor', r); this.put(r, 'prototype', o); }
    return r;
  }
  function() {
    const u = this.unit, n = u.node, ps = n.params, names = ['this', ...ps.map((p, i) => p.type === 'Identifier' ? p.name : String(i))]; if (ps.at(-1)?.type === 'RestElement') names.push(...range(MANY - 1).map((i) => 'more ' + i)); const all = u.args && !u.arrow; if (all) while (names.length <= MANY) names.push('more ' + names.length); this.n = names.length;
    if (u.generator) this.lost(n); const a = this.code.length; if (all) { this.given = this.made('array', 'arguments'); for (let k = 1; k < names.length; k++) this.do('fill', this.given, this.const(k - 1), k); }
    for (const v of u.vars) if (v.kind === 'param' || v.kind === 'var') this.declare(v);
    for (const v of u.vars) if (v.kind === 'self' && this.says(v)) { this.declare(v); this.store(v, this.lost(n)); }
    for (const [i, p] of ps.entries()) { if (p.type === 'RestElement') { const l = this.made('array'); for (let k = i + 1; k < names.length; k++) this.do('fill', l, this.const(k - i), k); this.assign(p.argument, l); } else if (p.type === 'Identifier' && !p.ref.inner) this.regs.set(p.ref, i + 1); else this.assign(p, i + 1); }
    const f = this.p.fields.get(u); if (f?.alone) this.fields(f.list);
    if (this.p.view?.hooks.has(u)) { this.p.keeps.push([this.id, this.p.view.hooks.get(u)]); if (this.p.view.keeps(u)) this.stays = this.copy(this.p.view.library, 'keeper', []); }
    if (n.body.type === 'BlockStatement') this.block(n.body.body); else this.ret(this.expr(n.body));
    this.finish(names, a);
  }
  /** Is it named anywhere in this function? */
  says(v) { const l = [this.unit.node.body, ...this.unit.node.params]; for (let n; (n = l.pop());) { if (n.ref === v) return true; l.push(...inside(n)); } return false; }
  ret(r) { if (this.stays !== undefined) r = this.either(r, this.stays); if (this.unit.async) r = this.lib('later', 'promise.later', r); for (const c of [...this.cleanups].reverse()) c(); this.do('ret', r); }
  finish(names, a) {
    this.ret(this.const('undefined'));
    if (this.unit.async) { const e = this.reg(); this.tries.push([a, this.code.length, this.code.length, e]); this.do('ret', this.lib('failed', 'promise.failed', e)); }
    this.p.fns.push({ name: this.id, params: names.length, this: true, names: [...names, ...this.holds.map((v) => v === 'this' ? 'this ' : v.name)], code: this.code, tries: this.tries });
  }
  whole() {
    const { ast } = this.p.prog; for (const to of this.p.ports) this.port(to); for (const v of this.unit.vars) if (!this.top(v) && v.kind === 'var') this.declare(v);
    this.block(ast.body); this.do('ret', this.const('undefined'));
    this.p.fns.push({ name: this.id, params: 0, start: true, code: this.code, tries: this.tries });
  }
  /**
   * The way to another process of the application. What is sent is a copy, and whoever listens there is called with it after a while. That belongs to what the sender does, as it does
   * while the application runs (js/agent.js). Whoever listens can also be called at any other time, because nobody knows what else happens before it arrives.
   */
  port(to) {
    const from = this.p.role, there = this.p.heard.has(to), o = this.made('object', 'port'), ears = this.made('array', 'listeners'), none = ['const', 9, 'undefined'], own = (k, names, code) => this.put(o, k, this.give('func', this.p.own(`port.${k} ${to}`, { params: names.length, this: true, names, code }), ears));
    const on = this.p.heard.on, call = (f) => [['apply', 8, f, 6]]; this.p.asks['a message'] = { calm: 1, later: 1, writes: ['messages'] };
    own('postMessage', ['this', 'message', 'given', 'ears'], [none, ['wait'], ...there ? [['move', 4, 1], ['make', 6, 'message'], ['put', 6, '[data', 4], ['read', 5, `${to}:port ${from}`], ...on ? [['get', 7, 5, '[onmessage'], ['branch', 7, 9], ['jump', 10], ...call(7)] : [], ['get', 7, 5, 'listeners'], ['work', 10, 'each', 7], ['branch', 10, on ? 14 : 10], ['ret', 9], ['nth', 8, 7, 10, '[#'], ...call(8), ['jump', on ? 11 : 7]] : [['ask', 8, 'post', 1]], ['ret', 9]]);
    // Who listens there is called, and nothing that is no function.
    this.p.fns.at(-1).typed = true;
    if (there) this.p.fns.at(-1).tries = on ? [[9, 10, 10, 11], [15, 16, 11, 11]] : [[11, 12, 7, 11]];
    own('addEventListener', ['this', 'name', 'listener', 'ears'], [none, ['held', 3, 0], ['work', 4, 'next', 3], ['fill', 3, 4, 2], ['ask', 5, 'a message', 1, 2], ['ret', 9]]);
    own('removeEventListener', ['this', 'name', 'listener', 'ears'], [none, ['held', 3, 0], ['work', 4, 'next', 3], ['fill', 3, 4, 2], ['ask', 5, 'a message', 1, 2], ['ret', 9]]);
    this.do('put', o, 'listeners', ears); this.do('write', 'port ' + to, o);
  }
  class(n) {
    const c = this.give('make', 'class ' + (n.id?.name ?? this.hint(n))), name = n.id?.name ?? this.hint(n), p = this.give('make', name), base = n.superClass;
    this.put(c, 'prototype', p); let known = null;
    if (base) { known = base.type === 'Identifier' && !base.ref ? LIB.news[base.name] : null; if (known === 'error') this.do('put', p, '^', this.give('read', 'error')); else if (known) this.lost(n); else { const b = this.expr(base); this.do('put', p, '^', this.get(b, 'prototype')); this.do('put', c, '^', b); } }
    else this.do('put', p, '^', this.give('read', 'object'));
    if (n.type === 'ClassExpression' && n.id) { this.declare(n.id.ref); this.store(n.id.ref, c); } else if (n.id) this.store(n.id.ref, c);
    const ctor = n.body.body.find((m) => m.kind === 'constructor'), fields = n.body.body.filter((m) => m.type === 'PropertyDefinition' && !m.static);
    for (const m of n.body.body) {
      if (m.type === 'StaticBlock') { const x = m.body.length === 1 && m.body[0].type === 'ExpressionStatement' && m.body[0].expression; if (x && x.type === 'CallExpression' && this.p.bundled.get(x.callee.ref) === '__name' && x.arguments[0].type === 'ThisExpression') this.put(c, 'name', this.expr(x.arguments[1])); else this.lost(m); continue; } const k = key(m); if (k === null && m.type !== 'MethodDefinition') { this.lost(m); continue; }
      if (m.type === 'PropertyDefinition') { if (m.static) this.put(c, k, m.value ? this.expr(m.value) : this.const('undefined')); continue; }
      if (m === ctor && fields.length) this.p.fields.set(m.value.unit, { list: fields, alone: !base });
      const f = this.fn(m.value), to = m.static ? c : p; if (k === null) { this.fill(to, this.expr(m.key), f); continue; } if (m.kind === 'get' || m.kind === 'set') this.do('put', to, `${m.kind} ${k}`, f); else this.put(to, k, f);
    }
    if (fields.length && !ctor) { // what fills the fields where no constructor is written
      const u = { up: this.unit, arrow: false, top: false, vars: [], node: n }, f = new Fn(this.p, this, `${this.outer ? this.title + '.' : ''}${name}.constructor`, u); f.n = MANY + 1; if (base) f.up(n, range(MANY).map((i) => i + 1)); f.fields(fields); f.do('ret', 0);
      this.p.fns.push({ name: f.id, params: MANY + 1, this: true, names: ['this', ...range(MANY).map(String), ...f.holds.map((v) => v.name ?? 'this ')], code: f.code, tries: f.tries }); const r = this.reg(); this.do('func', r, f.id, ...f.holds.map((v) => v === 'this' ? this.me() : this.box(v))); this.put(p, 'constructor', r);
    } else if (!ctor && !base) this.put(p, 'constructor', this.give('func', this.p.own('(constructor)', { params: 1, this: true, names: ['this'], code: [['ret', 0]] })));
    return c;
  }
  fields(l) { const o = this.me(); for (const m of l) { const k = key(m); if (k === null) { this.lost(m); continue; } this.put(o, k, m.value ? this.expr(m.value) : this.const('undefined')); } }
  /** The constructor of the class that is behind the one that `n` is in. */
  up(n, args) {
    while (!isClass(n)) n = n.parent; const b = n.superClass; if (b.type === 'Identifier' && !b.ref) { if (LIB.news[b.name] !== 'error') this.lost(n); this.put(this.me(), 'message', args[0] ?? this.const('undefined')); return; }
    const f = this.get(this.get(this.expr(b), 'prototype'), 'constructor'); this.give('apply', f, ['this', this.me()], ...args);
  }

  // ---- What is in objects -------------------------------------------------------------------------------------------------------------------
  /** Names that something of the language has as well are there twice: for those who call it, and for those who go through everything. */
  put(o, k, v) { if (this.p.copying && k[0] === '$') { this.do('put', o, `(${k.slice(1)})`, v); return; } this.do('put', o, '[' + k, v); if (KNOWN.has(k) || SAYS.includes(k) || k === 'constructor') this.do('put', o, k, v); }
  get(o, k) { if (this.p.copying) return this.give('get', o, k[0] === '$' ? `(${k.slice(1)})` : '[' + k); const r = this.give('get', o, '[' + k); if (this.p.gets.has(k)) this.unless(r, () => this.do('send', r, o, 'get ' + k)); return Object.hasOwn(GETS, k) ? this.say(r, this.give('ask', 'look at ' + k, o), GETS[k].includes('*')) : r; }
  /** What something outside says by itself is added to what the program put there. `any`: it depends on everything that was ever put anywhere. */
  say(r, x, any) { return any ? this.give('mix', 'says', r, x, this.give('take', x, this.const('any'))) : this.either(r, x); }
  /** One of several, and nobody knows which. */
  either(r, ...l) { const d = this.reg(); this.do('move', d, r); for (const x of l) this.when(this.give('test', 'or', x), () => this.do('move', d, x)); return d; }
  drop(o, k, v, d) {
    if (this.p.copying) { this.put(o, k, v); return; }
    if (d === 'document.title' && SETS.title) { this.give('ask', 'change document.title', o, this.give('work', 'text', v)); return; } // the title of the window, and not one of something that came from elsewhere. Who looks at it asks for it
    if (typeof k === 'string') { if (this.p.sets.has(k)) this.give('send', o, 'set ' + k, v); if (k === 'length') this.give('lib', 'change', 'array.length', o, v); this.put(o, k, v); if (Object.hasOwn(SETS, k)) { this.give('ask', 'change ' + k, o, v); if (PAGE.empties.includes(k)) this.give('ask', 'empty', o); } } else this.fill(o, k, v); }
  /** The name is worked out, and can be one that the language itself calls. */
  fill(o, k, v) { this.do('fill', o, k, v); for (const s of this.p.symbols) this.do('put', o, s, v); }
  fetch(o, k) { if (typeof k !== 'string') return this.give('take', o, k); if (k !== 'length' && k !== 'size') return this.get(o, k); const l = () => this.lib(k === 'size' ? 'length' : 'count', 'length', o); if (!this.p.mine.has(k)) return l(); const r = this.get(o, k); this.unless(r, () => this.do('move', r, l())); return r; }
  /** Everything in one is put into another. What is only worked out when somebody looks is worked out then. */
  spread(to, from) { this.give('lib', 'join', 'object.spread', to, from); for (const k of this.p.gets) this.put(to, k, this.get(from, k)); }
  keyOf(n) { return key(n) ?? this.expr(n.type === 'MemberExpression' ? n.property : n.key); }
  /** Puts something where a name, a field or a pattern says. */
  assign(t, v) {
    const g = this.p.ours(t); if (g) { this.do('write', g, v); return; }
    switch (t.type) {
      case 'Identifier': if (this.p.copying && !t.ref && t.name === 'own') this.do('write', this.own(), v); else if (t.ref) this.store(t.ref, v); else this.put(this.outside('globalThis'), t.name, v); break;
      case 'MemberExpression': { const o = this.expr(t.object); this.drop(o, this.keyOf(t), v, this.dotted(t)); break; }
      case 'AssignmentPattern': { const r = this.reg(); this.do('move', r, v); this.when(this.give('work', 'is missing', v), () => this.do('move', r, this.expr(t.right))); this.assign(t.left, r); break; }
      case 'ArrayPattern': for (const [i, x] of t.elements.entries()) { if (!x) continue; if (x.type === 'RestElement') this.assign(x.argument, this.lib('copy#', 'array.rest', v, this.const(i))); else this.assign(x, this.give('get', v, '[' + i)); } break;
      case 'ObjectPattern': for (const x of t.properties) { if (x.type === 'RestElement') this.assign(x.argument, this.lib('copy', 'object.rest', v)); else this.assign(x.value, this.fetch(v, this.keyOf(x))); } break;
      default: this.lost(t);
    }
  }

  // ---- Statements ---------------------------------------------------------------------------------------------------------------------------
  block(l) { for (const s of l) if (s.type === 'FunctionDeclaration') { this.declare(s.id.ref); } for (const s of l) if (s.type === 'FunctionDeclaration') this.store(s.id.ref, this.fn(s)); for (const s of l) this.stat(s); }
  stat(s, label = null) { const f = this['s' + s.type]; if (f) f.call(this, s, label); else this.lost(s); }
  sFunctionDeclaration() {} sEmptyStatement() {} sImportDeclaration() {} sDebuggerStatement() {}
  sExportNamedDeclaration(s) { if (s.declaration) { if (isFn(s.declaration)) this.block([s.declaration]); else this.stat(s.declaration); } }
  sExportDefaultDeclaration(s) { if (isFn(s.declaration) && s.declaration.id) this.block([s.declaration]); else if (isClass(s.declaration) && s.declaration.id) this.class(s.declaration); else this.expr(s.declaration); }
  sExpressionStatement(s) { this.expr(s.expression); }
  sBlockStatement(s) { this.block(s.body); }
  sVariableDeclaration(s) { for (const d of s.declarations) { if (s.kind !== 'var') for (const v of this.in(d.id)) this.declare(v); const b = this.p.bundled.get(d.id.ref); if (b && !isShort(b)) { this.assign(d.id, this.const('the ' + b)); continue; } if (d.init || s.kind !== 'var') this.assign(d.id, d.init ? this.expr(d.init) : this.const('undefined')); } }
  in(p) { const l = [], look = (n) => { if (n.type === 'Identifier') { if (n.ref) l.push(n.ref); } else if (n.type === 'Property') look(n.value); else if (n.type === 'AssignmentPattern') look(n.left); else if (/Pattern|RestElement/.test(n.type)) for (const x of inside(n)) look(x); }; look(p); return l; }
  sClassDeclaration(s) { this.declare(s.id.ref); this.class(s); }
  sReturnStatement(s) { this.ret(s.argument ? this.expr(s.argument) : this.const('undefined')); }
  sThrowStatement(s) { this.do('fail', this.expr(s.argument)); }
  sIfStatement(s) { const at = this.do('branch', this.expr(s.test), 0); if (s.alternate) this.stat(s.alternate); const end = this.do('jump', 0); this.here(at); this.stat(s.consequent); this.here(end); }
  sLabeledStatement(s) { if (/^(For|While|Do|Switch)/.test(s.body.type)) return this.stat(s.body, s.label.name); const e = this.open(s.label.name, null, true); this.stat(s.body); this.shut(e); }
  open(label, again, plain = false) { const e = { label, again, plain, out: [], on: [], depth: this.cleanups.length }; this.ends.push(e); return e; }
  shut(e) { this.ends.pop(); this.here(...e.out); }
  loop(s, label, { test, step, first }) {
    const top = this.code.length, e = this.open(label, true); if (test) { const at = this.do('branch', this.expr(test), 0); e.out.push(this.do('jump', 0)); this.here(at); } first?.(e); this.stat(s.body); this.here(...e.on); step?.(); this.do('jump', top); this.shut(e);
  }
  sWhileStatement(s, l) { this.loop(s, l, { test: s.test }); }
  sDoWhileStatement(s, l) { const e = this.open(l, true), top = this.code.length; this.stat(s.body); this.here(...e.on); this.do('branch', this.expr(s.test), top); this.shut(e); }
  sForStatement(s, l) { if (s.init) { if (s.init.type === 'VariableDeclaration') this.stat(s.init); else this.expr(s.init); } this.loop(s, l, { test: s.test, step: s.update && (() => this.expr(s.update)) }); }
  sForOfStatement(s, l) { const r = this.expr(s.right); if (s.await) this.lost(s); this.through(s, l, r); }
  sForInStatement(s, l) { this.through(s, l, this.lib('keys', 'array.in', this.expr(s.right))); }
  through(s, l, r) { this.loop(s, l, { first: (e) => { const x = this.give('send', r, '(next)'); const at = this.do('branch', this.give('work', 'is there', x), 0); e.out.push(this.do('jump', 0)); this.here(at); if (s.left.type === 'VariableDeclaration') { const d = s.left.declarations[0].id; if (s.left.kind !== 'var') for (const v of this.in(d)) this.declare(v); this.assign(d, x); } else this.assign(s.left, x); } }); }
  sSwitchStatement(s, l) {
    const v = this.expr(s.discriminant), e = this.open(l, null), at = s.cases.map((c) => c.test ? this.do('branch', this.give('work', '===', v, this.expr(c.test)), 0) : null), rest = this.do('jump', 0); let other = null;
    for (const [i, c] of s.cases.entries()) { if (at[i] === null) { this.here(rest); other = true; } else this.here(at[i]); this.block(c.consequent); } if (!other) this.here(rest); this.shut(e);
  }
  leave(k) { for (const c of this.cleanups.slice(k).reverse()) c(); }
  sBreakStatement(s) { const e = this.ends.findLast((e) => s.label ? e.label === s.label.name : !e.plain); this.leave(e.depth); e.out.push(this.do('jump', 0)); }
  sContinueStatement(s) { const e = this.ends.findLast((e) => e.again && (!s.label || e.label === s.label.name)); this.leave(e.depth); e.on.push(this.do('jump', 0)); }
  /** What has to be done at the end, however it ends. */
  guarded(body, clean) {
    const a = this.code.length, now = () => { const l = this.cleanups; this.cleanups = l.slice(0, l.indexOf(now)); clean(); this.cleanups = l; }; this.cleanups.push(now); body(); this.cleanups.pop(); const b = this.code.length; clean(); const end = this.do('jump', 0), e = this.reg(); this.tries.push([a, b, this.code.length, e]); clean(); this.do('fail', e); this.here(end);
  }
  sTryStatement(s) { if (s.finalizer) this.guarded(() => this.attempt(s), () => this.stat(s.finalizer)); else this.attempt(s); }
  attempt(s) {
    if (!s.handler) return this.stat(s.block); const a = this.code.length; this.stat(s.block); const b = this.code.length, end = this.do('jump', 0), e = this.reg(); this.tries.push([a, b, this.code.length, e]);
    if (s.handler.param) { for (const v of this.in(s.handler.param)) this.declare(v); this.assign(s.handler.param, e); } this.stat(s.handler.body); this.here(end);
  }

  // ---- What is worked out -------------------------------------------------------------------------------------------------------------------
  /** `http.createServer`, if `http` comes from elsewhere, and names that come with the language. */
  dotted(n) {
    if (this.p.globals.size) for (let x = n; x.type === 'MemberExpression' || x.type === 'Identifier'; x = x.object ?? {}) if (this.p.ours(x)) return null;
    const path = []; while (n.type === 'MemberExpression' && !n.computed && n.property.type === 'Identifier') { path.unshift(n.property.name); n = n.object; } if (n.type === 'MetaProperty') return ['import.meta', ...path].join('.'); if (n.type !== 'Identifier') return null;
    if (!n.ref && LIB.missing.includes(n.name)) return null; if (!n.ref) return [...n.name === 'globalThis' || n.name === 'window' ? path.length && (LIB.asks[path.join('.')] || LIB.calls[path.join('.')]) ? [] : [n.name] : [n.name], ...path].join('.'); if (n.ref.kind !== 'import') return null;
    const d = n.ref.decl, from = d.parent.source.value.replace(/^node:/, ''); return [from, ...d.type === 'ImportSpecifier' ? [d.imported.name ?? d.imported.value] : [], ...path].join('.').replace(/^(process|console|buffer|timers|perf_hooks)\.(?=(process|console|Buffer|set|clear|performance))/, '');
  }
  /** Something of another module or of the system. */
  outside(d) {
    const x = this.p.view?.find(d); if (x && !/^(element|group)\b/.test(x.word)) return this.handed(x); if (d === 'window' || d === 'self') d = 'globalThis'; if (LIB.values.includes(d)) return this.const(d); if (LIB.asks[d]) return this.give('ask', d); if (LIB.calls[d] || LIB.news[d]) return this.itself(d);
    this.p.asks['the ' + d] = { looks: 1, calm: 1 }; return this.give('ask', 'the ' + d); }
  /** A function of the language that is not called here, but given to somebody: `list.filter(Boolean)`. */
  itself(d) { const k = LIB.calls[d]; return k === 'work' || k === 'kind' ? this.give('func', this.p.own(`(${d})`, { params: 4, this: true, quiet: true, names: ['this', '0', '1', '2'], code: [['work', 4, d, 1, 2, 3], ['ret', 4]] })) : this.const('the ' + d); }
  /** What comes after the time is given to the function, and does not only say when. */
  ask(d, args, from = []) {
    if (!LIB.asks[d] && LANGUAGE.has(d.replace(/^new /, '').split('.')[0])) this.p.asks[d] = MEMORY;
    for (const a of LIB.late.includes(d) ? from : []) { const f = isFn(a) ? a : a.ref?.kind === 'function' && this.p.only(a.ref) ? a.ref.decl : null; if (f) f.unit.late = true; }
    if (LIB.asks[d]?.timer && args.length > 2) { this.p.asks[d + ' with'] = { ...LIB.asks[d], timer: 0 }; d += ' with'; } return this.give('ask', d, ...args); }
  expr(n) { const f = this['e' + n.type]; return f ? f.call(this, n) : this.lost(n); }
  eLiteral(n) { return n.regex ? this.const(`/${n.regex.pattern}/${n.regex.flags}`) : this.const(n.value); }
  eIdentifier(n) { const g = this.p.ours(n); if (g) return this.give('read', g); if (n.name === 'arguments' && !n.ref && !this.unit.top) return this.given ?? this.lost(n); if (this.p.copying && !n.ref && n.name === 'own') return this.give('read', this.own()); if (n.ref) return n.ref.kind !== 'import' ? this.load(n.ref) : this.outside(this.dotted(n)); const d = n.name; if (LIB.missing.includes(d)) return this.const('undefined'); return LIB.values.includes(d) || LIB.asks[d] || LIB.calls[d] || LIB.news[d] || /^(globalThis|window|self)$/.test(d) ? this.outside(d) : this.get(this.outside('globalThis'), d); }
  eThisExpression() { return this.me(); }
  eTemplateLiteral(n) { return this.work('text ' + JSON.stringify(n.quasis.map((q) => q.value.cooked)), ...n.expressions.map((x) => this.expr(x))); }
  eMetaProperty() { return this.const('import.meta'); }
  eFunctionExpression(n) { return this.fn(n); } eArrowFunctionExpression(n) { return this.fn(n); } eClassExpression(n) { return this.class(n); }
  eParenthesizedExpression(n) { return this.expr(n.expression); }
  eSequenceExpression(n) { let r; for (const x of n.expressions) r = this.expr(x); return r; }
  eArrayExpression(n) { const d = this.made('array'); for (const [i, x] of n.elements.entries()) { if (!x) continue; if (x.type === 'SpreadElement') this.give('lib', 'join', 'array.spread', d, this.expr(x.argument)); else if (n.elements.slice(0, i).some((y) => y?.type === 'SpreadElement')) this.do('fill', d, this.const('next'), this.expr(x)); else this.do('put', d, '[' + i, this.expr(x)); } return d; }
  eObjectExpression(n) {
    const d = this.made('object'); for (const x of n.properties) { if (x.type === 'SpreadElement') { this.spread(d, this.expr(x.argument)); continue; } const k = this.keyOf(x);
      if (k === '__proto__') this.do('put', d, '^', this.expr(x.value)); else if (x.kind !== 'init') { const f = this.fn(x.value); if (typeof k === 'string') this.do('put', d, `${x.kind} ${k}`, f); else this.lost(x); } else { const v = this.expr(x.value); if (typeof k === 'string') this.put(d, k, v); else this.fill(d, k, v); } } return d;
  }
  eUnaryExpression(n) {
    if (n.operator === 'delete' && n.argument.type === 'MemberExpression') { const o = this.expr(n.argument.object); this.drop(o, this.keyOf(n.argument), this.const('deleted')); return this.const(true); }
    if (n.operator === 'typeof' && n.argument.type === 'Identifier' && !n.argument.ref) return this.outside(n.argument.name); const a = this.expr(n.argument); return n.operator === 'void' ? this.const('undefined') : n.operator === 'typeof' || n.operator === '!' ? this.give('work', n.operator, a) : this.work(n.operator, a);
  }
  eBinaryExpression(n) {
    if (n.operator === 'instanceof') { const a = this.expr(n.left), d = this.dotted(n.right); return this.give('work', 'is a', this.give('get', a, '^'), d ? this.const(d) : this.give('get', this.expr(n.right), '[prototype')); }
    if (n.operator === 'in') { if (n.left.type === 'PrivateIdentifier') return this.lost(n); const k = key({ computed: true, key: n.left }) ?? this.expr(n.left), o = this.expr(n.right); return this.give('work', 'is there', typeof k === 'string' ? this.get(o, k) : this.give('take', o, k)); }
    const a = this.expr(n.left), b = this.expr(n.right); return /^[!=]==$/.test(n.operator) ? this.same(n.operator, a, b) : this.work(n.operator, a, b);
  }
  /** Whether two are the same has nothing to do with what is in them. */
  same(op, a, b) { return this.give('work', op, a, b); }
  eUpdateExpression(n) { if (this.p.ours(n.argument)) n = { ...n, argument: { type: 'Identifier', name: n.argument.name ?? n.argument.property.name } }; const op = n.operator === '++' ? '+' : '-', one = () => this.const(1); if (n.argument.type === 'Identifier') { const was = this.give('work', '+', this.expr(n.argument)), now = this.give('work', op, was, one()); this.assign(n.argument, now); return n.prefix ? now : was; } const o = this.expr(n.argument.object), k = this.keyOf(n.argument), was = this.give('work', '+', this.fetch(o, k)), now = this.give('work', op, was, one()); this.drop(o, k, now); return n.prefix ? now : was; }
  eAssignmentExpression(n) {
    const g = this.p.ours(n.left); if (g) n = { ...n, left: n.left.type === 'Identifier' ? n.left : { type: 'Identifier', name: n.left.property.name } };
    const op = n.operator.slice(0, -1), t = n.left; if (!op && t.type !== 'MemberExpression') { const r = this.expr(n.right); this.assign(t, r); return r; } let o, k; if (t.type === 'MemberExpression') { o = this.expr(t.object); k = this.keyOf(t); } const put = (v) => o === undefined ? this.assign(t, v) : this.drop(o, k, v, this.dotted(t));
    if (!op) { const r = this.expr(n.right); put(r); return r; } const was = o === undefined ? this.expr(t) : this.fetch(o, k);
    if (/^(\|\||&&|\?\?)$/.test(op)) { const d = this.reg(); this.do('move', d, was); const more = () => { const v = this.expr(n.right); put(v); this.do('move', d, v); }; this[op === '&&' ? 'when' : 'unless'](op === '??' ? this.give('work', 'is there', d) : d, more); return d; }
    const r = this.work(op, was, this.expr(n.right)); put(r); return r;
  }
  eLogicalExpression(n) { const d = this.reg(); this.do('move', d, this.expr(n.left)); this[n.operator === '&&' ? 'when' : 'unless'](n.operator === '??' ? this.give('work', 'is there', d) : d, () => this.do('move', d, this.expr(n.right))); return d; }
  eConditionalExpression(n) { const d = this.reg(), at = this.do('branch', this.expr(n.test), 0); this.do('move', d, this.expr(n.alternate)); const end = this.do('jump', 0); this.here(at); this.do('move', d, this.expr(n.consequent)); this.here(end); return d; }
  eTaggedTemplateExpression(n) { const c = n.tag, o = c.type === 'MemberExpression' ? this.expr(c.object) : this.const('undefined'), f = c.type === 'MemberExpression' ? this.fetch(o, this.keyOf(c)) : this.expr(c), l = this.made('array'); this.do('fill', l, this.const('texts'), this.const(JSON.stringify(n.quasi.quasis.map((q) => q.value.raw)))); return this.give('apply', f, ['this', o], l, ...n.quasi.expressions.map((x) => this.expr(x))); }
  eAwaitExpression(n) { const r = this.expr(n.argument); this.do('wait'); if (this.p.mine.has('then')) this.give('send', r, 'then', this.settle(this.made('promise'), 'value'), this.settle(this.made('promise'), 'error')); return this.lib('now', 'promise.now', r); }
  eChainExpression(n) { const d = this.reg(), out = []; this.chains.push(out); this.do('move', d, this.expr(n.expression)); this.chains.pop(); const end = this.do('jump', 0); this.here(...out); this.do('move', d, this.const('undefined')); this.here(end); return d; }
  there(r) { const at = this.do('branch', this.give('work', 'is there', r), 0); this.chains.at(-1).push(this.do('jump', 0)); this.here(at); }
  eMemberExpression(n) {
    const g = this.p.ours(n); if (g) return this.give('read', g);
    const d = this.dotted(n); if (d !== null && (LIB.values.includes(d) || LIB.asks[d] || LIB.calls[d])) return LIB.calls[d] ? this.itself(d) : this.outside(d);
    if (n.object.type === 'Super') return this.get(this.behind(n), key(n) ?? '?'); const o = this.expr(n.object); if (n.optional) this.there(o); if (d === 'document.title' && GETS[d]) return this.give('ask', 'look at ' + d, o); const r = key(n) === 'target' && n.parent.type === 'MemberExpression' && n.parent.object === n ? this.give('get', o, '[target') : this.fetch(o, this.keyOf(n)); /* something in the page, and not the name of a window that a link has */ return PAGE.written.test(key(n) ?? '') && PAGE.target.test(n.object.property?.name ?? '') ? this.give('work', 'what it says', r) : r;
  }
  /** Where the class behind the one that `n` is in has its methods. */
  behind(n) { while (n && !isClass(n)) n = n.parent; if (!n?.superClass || n.superClass.type === 'Identifier' && !n.superClass.ref) return this.lost(n); return this.get(this.expr(n.superClass), 'prototype'); }

  args(l) { // what comes after something that is spread out can be at any place
    const out = []; for (const a of l) { if (a.type !== 'SpreadElement') { out.push(this.expr(a)); continue; } const r = this.expr(a.argument), x = this.give('nth', r, this.const('spread'), '[#'); while (out.length < MANY) out.push(x); if (l.at(-1) !== a) this.lost(l.at(-1)); break; } return out;
  }
  /** A function from outside gets what may be a function. */
  eNewExpression(n) {
    const c = n.callee, d = this.dotted(c), a = this.args(n.arguments); if (d !== null) {
      if (d === 'Date') return a.length ? this.work('new Date', ...a) : this.ask('new Date', []); if (d === 'Function') return this.lost(n);
      if (d === 'Promise') { const p = this.made('promise'); this.give('apply', a[0], this.settle(p, 'value'), this.settle(p, 'error')); return p; }
      const k = LIB.news[d]; if (!k) return this.ask('new ' + d, a); if (k === 'work') return this.work('new ' + d, ...a); if (k === 'error') { const e = this.made('error', d); this.put(e, 'message', a[0] ?? this.const('')); if (a[1] !== undefined) this.spread(e, a[1]); return e; }
      const [kind, cls] = k.split(' '); if (!a.length) return this.made(cls); if (d === 'Object') return this.give('mix', d, a[0], this.made(cls)); if (d === 'Map' || d === 'WeakMap') { const m = this.made(cls); this.give('lib', 'join', cls + '.new', m, this.lib('flat#', 'array.pairs', a[0])); return m; } return this.lib(kind, `${cls}.new`, ...a);
    }
    const f = this.expr(c), o = this.give('make', c.type === 'Identifier' ? c.name : 'new'); this.do('put', o, '^', this.get(f, 'prototype')); this.give('send', o, 'constructor', ...a); return o;
  }
  settle(p, what) { return this.give('func', this.p.own(`(${what})`, { params: 2, this: true, names: ['this', what, 'promise'], code: what === 'value' ? [['held', 2, 0], ['get', 3, 1, 'value'], ['branch', 3, 4], ['move', 3, 1], ['put', 2, 'value', 3], ['get', 3, 1, 'error'], ['put', 2, 'error', 3], ['ret', 0]] : [['held', 2, 0], ['put', 2, 'error', 1], ['ret', 0]] }), p); }
  eCallExpression(n) {
    if (n.callee.type === 'MemberExpression' && /^(then|catch|finally)$/.test(key(n.callee))) n.later = true; // who begins this is waited for
    const c = n.callee, d = this.dotted(c); if (c.type === 'Super') { this.up(n, this.args(n.arguments)); const f = this.p.fields.get(this.unit); if (f) this.fields(f.list); return this.const('undefined'); }
    if (c.type === 'Identifier' && !c.ref && LIB.missing.includes(c.name)) { this.args(n.arguments); this.do('fail', this.const('undefined')); return this.const('undefined'); }
    const b = !this.p.copying && c.ref && this.p.bundled.get(c.ref); if (b && !isShort(b)) return this.bundler(b, n);
    if (this.p.copying && c.type === 'Identifier') { if (!c.ref && c.name[0] === '$') return this.step(c.name, n); if (c.ref?.kind === 'function' && this.p.copying.m.fns.get(c.name) === c.ref.decl) return this.copy(this.p.copying.l, c.name, n.arguments.map((a) => this.expr(a))); }
    if (d !== null) { const x = this.p.view?.find(d); return x ? this.modelled(x, n) : this.known(d, n); }
    if (c.type === 'MemberExpression' && !this.p.ours(c)) {
      if (c.object.type === 'Super') return this.give('apply', this.get(this.behind(n), key(c) ?? '?'), ['this', this.me()], ...this.args(n.arguments));
      const o = this.expr(c.object); if (c.optional) this.there(o); let k = this.keyOf(c);
      if (k === 'call' && !this.p.mine.has(k)) { const m = this.built(c.object); if (m && n.arguments.length && n.arguments.every((x) => x.type !== 'SpreadElement')) { const [t, ...a] = this.args(n.arguments); return this.send(t, m, a, n.arguments.slice(1)); } const [t, ...a] = this.args(n.arguments); return this.give('apply', o, ['this', t ?? this.const('undefined')], ...a); }
      if (k === 'apply' && !this.p.mine.has(k)) { const [t, l] = this.args(n.arguments), x = this.give('take', l ?? this.const('nothing'), this.const('spread')); return this.give('apply', o, ['this', t ?? this.const('undefined')], ...range(MANY).map(() => x)); }
      if (k === 'bind' && !this.p.mine.has(k)) return this.bind(o, this.args(n.arguments));
      if (typeof k !== 'string' || !KNOWN.has(k) && !LIB.classes.array[k]) { const f = this.fetch(o, k); if (n.optional) this.there(f); return this.give('apply', f, ['this', o], ...this.args(n.arguments)); }
      if (n.optional) this.there(this.get(o, k)); const a = this.args(n.arguments); return this.send(o, k, a, n.arguments);
    }
    const f = this.expr(c); if (n.optional) this.there(f); return this.give('apply', f, ...this.args(n.arguments));
  }
  /** What a bundler has put into the program. */
  bundler(b, n) {
    const a = n.arguments; if (a.some((x) => x.type === 'SpreadElement')) return this.lost(n);
    if (b === '__export') { const o = this.expr(a[0]); if (a[1].type !== 'ObjectExpression' || a[1].properties.some((x) => x.type !== 'Property' || key(x) === null)) return this.lost(n); for (const x of a[1].properties) this.do('put', o, 'get ' + key(x), this.expr(x.value)); return o; }
    if (b === '__name') { const o = this.expr(a[0]); this.put(o, 'name', this.expr(a[1])); return o; }
    if (b === '__publicField' || b === '__defNormalProp') { const o = this.expr(a[0]), k = fixed(a[1]); if (k === null) return this.lost(n); const v = this.expr(a[2]); this.put(o, k, v); return v; }
    return b === '__copyProps' ? this.lost(n) : this.copy({ model: BUNDLED }, b, a.map((x) => this.expr(x)));
  }
  /** What the language itself does with such a thing, where somebody asks for it by name: `{}.hasOwnProperty`, `Array.prototype.slice`. */
  built(n) {
    if (n.ref?.decl?.type === 'VariableDeclarator' && n.ref.decl.id.ref === n.ref && !this.p.changed.has(n.ref)) n = n.ref.decl.init; if (n?.type !== 'MemberExpression') return null; const k = key(n), o = n.object, d = this.dotted(o);
    const of = o.type === 'ObjectExpression' && !o.properties.length ? 'object' : o.type === 'ArrayExpression' && !o.elements.length ? 'array' : { 'Object.prototype': 'object', 'Array.prototype': 'array' }[d]; return of && k !== null && !this.p.mine.has(k) && LIB.classes[of][k] ? k : null;
  }
  send(o, k, a, from) {
    const m = CLASSES.data[k + ':' + a.length] || CLASSES.promise[k + ':' + a.length] ? `${k}:${a.length}` : k, many = [CLASSES.data[m], CLASSES.set[m]].find((x) => /\/9$/.test(x ?? '')); if (many && a.length > 8) return this.lost(from[0]);
    const most = Math.max(0, ...Object.values(CLASSES).map((c) => Number(c[m]?.split?.('/')[1] ?? 0))); if (most && a.length >= most && !this.p.mine.has(k)) return this.lost(from[0].parent); // such as what `this` is to be in what `map` calls
   
    const func = /^replace(All)?$/.test(k) && from[1] && !/^(Literal|TemplateLiteral)$/.test(from[1].type), r = func ? this.ask('replace(f)', [o, ...a]) : this.give('send', o, m, ...a); if (m !== k) this.p.asks[m] ??= this.p.asks[k] ?? { looks: 1, calm: 1, plain: 1 };
    if (LIB.asks[k]?.any) return this.say(r, r, true); if (LISTS.has(k)) { const l = this.made('array'); this.do('put', l, '[0', r); this.unless(r, () => this.do('move', r, l)); } return r;
  }
  bind(f, [t, ...a]) {
    const n = a.length, name = this.p.own(`(bound ${n})`, { params: MANY + 1, this: true, names: ['this', ...range(MANY).map(String), 'function', 'self', ...a.map((_, i) => 'given ' + i)], code: [...range(n + 2).map((i) => ['held', MANY + 1 + i, i]), ['apply', MANY * 3, MANY + 1, ['this', MANY + 2], ...range(n).map((i) => MANY + 3 + i), ...range(MANY).map((i) => i + 1)], ['ret', MANY * 3]] }); return this.give('func', name, f, t ?? this.const('undefined'), ...a);
  }
  known(d, n) {
    if (way(n) !== null) return this.give('read', 'port ' + way(n));
    if (/^(eval|Function|require|import|Object\.(defineProperty|defineProperties|setPrototypeOf)|Reflect\..*|Proxy)$/.test(d)) return this.lost(n); const a = this.args(n.arguments), kind = LIB.calls[d];
    if (d === 'Object.create') { const o = this.give('make', 'object'); this.do('put', o, '^', a[0]); if (a[1] !== undefined) this.lost(n); return o; }
    if (d === 'JSON.parse' && a[1] !== undefined) { const r = this.lib('data', 'data.parse', a[0]); this.do('fill', r, this.const('next'), this.give('apply', a[1], ['this', r], this.give('work', 'name', r), this.give('take', r, this.const('next')))); return r; }
    if (d === 'JSON.stringify' && a[1] !== undefined && !/^(Literal|ArrayExpression)$/.test(n.arguments[1].type)) { const x = this.give('take', a[0], this.const('next')); a[1] = this.give('apply', a[1], ['this', a[0]], this.give('work', 'name', x), x); }
    if (/^(JSON\.stringify|structuredClone)$/.test(d)) { for (const k of this.p.gets) a.push(this.get(a[0], k)); a.push(this.give('take', a[0], this.const('all'))); }
    if (d === 'Object.assign') { for (const x of a.slice(1)) this.spread(a[0], x); return a[0]; }
    if (d === 'Array.from' && n.arguments[0]?.type !== 'ArrayExpression' && a.length) { const l = this.made('array', 'as many'), k = this.get(a[0], 'length'); this.when(k, () => this.do('fill', l, this.const('next'), this.give('work', 'as many', k))); a[0] = this.either(a[0], l); } // `{ length: 3 }` is as good as a list
    if (d === 'Array.from' && a[1] !== undefined) return this.lib('each#', 'array.from', a[0], a[1]);
    if (kind === 'work') return this.work(d, ...a); if (kind === 'kind') return this.give('work', d, ...a); if (kind) { const [k, c] = kind.split(' '); if (!a.length) return this.made(c); return this.lib(k, `${c}.${d.split('.').pop()}`, ...a); }
    const last = d.slice(d.lastIndexOf('.') + 1); if (!LIB.asks[d] && n.callee.type === 'MemberExpression' && LIB.asks[last] && !/^(http|https|net|fs|crypto|process|os|path|child_process|worker_threads|Object|Array|Symbol|Math)\b/.test(d)) return this.send(this.expr(n.callee.object), last, a, n.arguments);
    return this.ask(d, a, n.arguments);
  }
}
Object.assign(Fn.prototype, parts(Fn));
const range = (n) => Array.from({ length: n }, (_, i) => i);

/** @param {{text: string, file?: string, role?: string, html?: string}} f the built file of one process. `html` is what the page begins with. */
export function program({ text, file = 'app.js', role = 'server', html, libraries }, heard = new Set()) {
  ({ lib: LIB, names: KNOWN, gets: GETS, sets: SETS } = about(role === 'window', text, html)); const p = new Program(text, file, { role, heard, libraries }); for (const f of p.fns) f.strict = true; // what is called and is no function fails, and nothing else happens
  return { role, keeps: p.keeps, shows: p.view?.shows ?? new Set(), libraries: libraries ?? new Map(), fields: role === 'window' && PAGE.watched(text, html), ports: p.ports, fns: p.fns, vars: [...p.vars.values(), ...[...p.ports].map((to) => 'port ' + to), ...p.more].map((name) => ({ name })), asks: p.asks, classes: CLASSES, numbered: ['array', 'set', 'map', 'data'], kin: { map: ['array', 'array', 'map'], set: ['array', 'array', 'map'], array: ['array', 'array', 'object'], object: ['array', 'array', 'object'], data: ['array', 'array', 'object'], promise: ['array', 'array', 'object'] }, prog: p.prog, units: p.units, names: p.vars };
}
/** All processes of an application, which send each other messages. @param {Parameters<typeof program>[0][]} files */
export function programs(files) {
  const ports = new Map(files.map((f) => [f.role, program(f).ports])), on = files.some((f) => /onmessage/.test(f.text));
  return { parts: files.map((f) => program(f, Object.assign(new Set(files.map((x) => x.role).filter((r) => ports.get(r).has(f.role) && ports.get(f.role).has(r))), { on }))) };
}
