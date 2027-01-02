// Libraries that show things again and again, such as React. What one of them does is written down as a small program (`model` in js/libraries), which is brought into the same form as everything
// else. Each place where the library is used gets a copy of its own of what is used there, so that two states have nothing to do with each other. Nothing here knows which library it is.
//
// A model is JavaScript. `own` is what this place keeps, and names that begin with `$` are steps of the form itself. What is shown is an object with `$whole`, which shows it once more and gives back what
// of it stays: nothing at all for texts and for pieces that keep nothing and have nothing in them that does.
import { inside, read } from '../../js/build/scope.js';

/** What something in the page does not only show: it gives it back, or begins anew with it. */
const FEEDS = /^(value|checked|selected|default[A-Z]\w*|type|contentEditable|multiple|min|max|step|maxLength|pattern|open|src|srcDoc|is|form|popover|data|action|suppress\w*)$/, ALWAYS = /^(contentEditable|is|popover|suppress\w*)$/;
/** What keeps something by itself: a text that is being written, a place in a film. */
const STATEFUL = /^(input|textarea|select|option|optgroup|video|audio|iframe|canvas|details|dialog|object|embed|webview|form|fieldset|script|style|link|template|slot|svg|math)$|-/;
/** What is written in one of these is what it gives back. */
const FIELD = /^(textarea|select|option|optgroup|output)$/, FIELDS = /['"`](textarea|select|option|output)['"`]/;
const HOOK = /^use([A-Z]|$)/, isFn = (n) => /Function/.test(n.type);

/** What only happens where something is shown by a library. */
export const asks = {
  'an event': { looks: 1, calm: 1 }, 'what a copy shows': { looks: 1, calm: 1 }, 'show text': { looks: 1, calm: 1, shown: 1, writes: ['text'] }, 'show tree': { looks: 1, calm: 1, writes: ['tree'] }, 'show attribute': { looks: 1, calm: 1, writes: ['attributes'] }, 'show anything': { looks: 1, calm: 1, writes: ['attributes', 'classes', 'styles', 'value', 'text', 'tree', 'put'] },
  'show in a field': { looks: 1, calm: 1, writes: ['value', 'put', 'text', 'tree'] },
  'show it again': { calm: 1, later: 1, writes: ['what is shown'] },
};
const models = new Map();
/** The functions of a model, by name. */
function model(text) { let m = models.get(text); if (!m) { const prog = read(text, 'model.js'); models.set(text, m = { text, fns: new Map(prog.ast.body.map((s) => s.declaration ?? s).filter(isFn).map((f) => [f.id.name, f])) }); } return m; }
const body = (u) => { const l = [u.node.body], out = []; for (let n; (n = l.pop());) { if (n.unit && n.unit !== u) continue; out.push(n); l.push(...inside(n)); } return out.sort((a, b) => a.start - b.start); };

/** What `Program` has to find out before anything is translated. @param {Map<string, {names: Record<string, string>, model: string}>} libraries */
export function survey(prog, libraries, dotted) {
  const find = (d) => { if (d) for (const [file, l] of libraries) if (d.startsWith(file + '.')) { const name = d.slice(file.length + 1); return Object.hasOwn(l.names, name) ? { l, name, word: l.names[name] } : null; } return null; };
  const hooks = new Map(), shows = new Set(), units = prog.units.filter((u) => !u.top), calls = new Map(units.map((u) => [u, body(u).filter((n) => n.type === 'CallExpression')]));
  const callee = (n) => n.callee.type === 'Identifier' ? n.callee.name : n.callee.type === 'MemberExpression' && !n.callee.computed ? n.callee.property.name : '', hook = (n) => { const x = find(dotted(n.callee)); return x ? HOOK.test(x.name) : HOOK.test(callee(n)); };
  const target = (n) => { const d = n.callee.ref?.decl; return d && isFn(d) ? d.unit : d?.type === 'VariableDeclarator' && d.init && isFn(d.init) ? d.init.unit : null; };
  const has = new Set(units.filter((u) => calls.get(u).some(hook))); for (let more = true; more;) { more = false; for (const u of units) if (!has.has(u) && calls.get(u).some((n) => has.has(target(n)))) { has.add(u); more = true; } }
  for (const u of has) hooks.set(u, calls.get(u).filter((n) => hook(n) || has.has(target(n))).map((n) => callee(n)));
  const called = (u) => { const n = u.node, p = n.parent; return n.id?.name ?? (p.type === 'VariableDeclarator' ? p.id.name : p.key?.name) ?? ''; };
  for (const u of units) if (!u.async && !u.generator && (has.has(u) || /^[A-Z]/.test(called(u)) || calls.get(u).some((n) => find(dotted(n.callee))?.word.startsWith('element')))) shows.add(u);
  return { find, hooks, shows, library: [...libraries.values()][0], keeps: (u) => has.has(u) && !HOOK.test(called(u)) };
}

/** @param {any} Fn the class whose functions these become */
export const parts = (Fn) => ({
  /** A call of something that a model describes. The first one in a program brings what is the same for all of them. */
  modelled({ l, name, word }, n) {
    if (n.arguments.some((a) => a.type === 'SpreadElement')) return this.lost(n); if (word.startsWith('element')) return this.element(l, n, word === 'element rest');
    return this.copy(l, word, n.arguments.map((a) => this.expr(a)), name);
  },
  prefix() { return this.outer ? this.title + '.' : ''; },
  /** Calls a copy of a function of the model, which nobody else calls. */
  copy(l, name, args, label = name) { return this.give('call', this.version(l, name, label), ...args); },
  /** The same function as something that can be handed on. */
  handed(x) { return this.give('func', this.version(x.l, x.word, x.name)); },
  version(l, name, label) {
    const p = this.p, m = model(l.model), node = m.fns.get(name), was = p.copying; if (!node) throw new Error(`midair: no ${name} in the model`);
    const same = was?.ids.get(node); if (same) return same; const id = p.name(`${this.prefix()}~${label}`), keep = [p.text, p.units], at = p.fns.length, f = new Fn(p, this, id, node.unit, { name: id });
    p.text = m.text; p.units = new Map(); p.copying = { l, m, own: id, ids: new Map([...was?.ids ?? [], [node, id]]) }; f.function(); this.outside_(at); [p.text, p.units] = keep; p.copying = was; return id;
  },
  outside_(at) { for (const f of this.p.fns.slice(at)) f.foreign = f.typed = true; },
  own() { const n = this.p.copying.own; if (!this.p.more.includes(n)) this.p.more.push(n); return n; },
  /** The steps of the form that a model can write down. */
  step(k, n) {
    const a = n.arguments, e = (x) => this.expr(x); switch (k) {
      case '$tie': { const vals = a[2].elements.map(e), kids = a[3]?.properties.map((x) => [x.key.name, e(x.value)]) ?? []; return this.give('tie', a[0].value, a[1].value, ...vals, ...kids); }
      case '$work': return this.give('work', a[0].value, ...a.slice(1).map(e)); case '$mix': return this.either(...a.map(e)); case '$things': return this.give('nth', e(a[0]), e(a[1]), '[@'); case '$all': return this.give('nth', e(a[0]), e(a[1]), '[#');
      case '$leaf': this.leaf(e(a[0]), e(a[1])); return this.const('undefined'); case '$function': return this.give('sift', e(a[0]), 1); case '$other': return this.give('sift', e(a[0]), 0);
      case '$copied': this.copied(e(a[0])); return this.const('undefined');
      case '$like': { const o = this.give('make', 'object'); this.do('put', o, '^', e(a[0])); this.spread(o, e(a[0])); return o; } case '$ask': return this.give('ask', a[0].value, ...a.slice(1).map(e)); case '$any': return this.give('take', e(a[0]), this.const('any')); case '$event': return this.give('ask', 'an event'); case '$later': return this.give('ask', 'show it again', e(a[0])); case '$wait': this.do('wait'); return this.const('undefined'); default: return this.lost(n);
    }
  },
  /** Something that is shown: what it is, what it is given, and its key. */
  element(l, n, rest) {
    const [t, p, ...more] = n.arguments, x = this.p.view.find(this.dotted(t)), tag = t.type === 'Literal' ? String(t.value) : x?.word === 'group' ? '' : x?.word.startsWith('group ') ? x.word.slice(6) : null, type = tag === null ? this.expr(t) : this.const(tag);
    const plain = !p || p.type === 'Literal' ? [] : p.type === 'ObjectExpression' && p.properties.every((x) => x.type === 'Property' && x.kind === 'init' && !x.computed) ? p.properties : null, name = (x) => String(x.key.name ?? x.key.value);
    const o = this.made('object'); let kids = false;
    for (const x of plain ?? []) { const k = name(x); kids ||= k === 'children'; this.put(o, k, k === 'children' && x.value.type === 'ArrayExpression' ? this.row(l, x.value.elements) : this.expr(x.value)); } if (!plain) this.spread(o, this.expr(p));
    if (rest && more.length) { kids = true; this.put(o, 'children', more.length === 1 ? this.expr(more[0]) : this.row(l, more)); }
    const key = !rest ? more[0] ? this.expr(more[0]) : this.const('undefined') : this.give('get', o, '[key'), names = plain && [...new Set([...plain.map(name), ...kids ? ['children'] : []])];
    if (tag === null) return this.copy(l, 'element', [type, o, key], `<${this.p.text.slice(t.start, t.end).slice(0, 40)}>`);
    const e = this.give('make', 'element'), d = this.reg(); for (const [k, v] of [['type', type], ['key', key], ['props', o]]) this.put(e, k, v);
    this.do('func', d, this.host(l, tag, names), o, key); this.do('put', e, '(whole)', d); this.copied(e); return e;
  },
  /** Somebody may make a copy of a piece by hand. What goes along is this, and nobody knows what comes of it when it is shown. */
  copied(e) { const m = this.give('make', 'copied'); this.do('put', m, '(whole)', this.give('ask', 'what a copy shows')); this.do('put', e, '[0', m); },
  /** A list of pieces that is written down as one. Each of them has its place in it. */
  row(l, list) {
    const a = this.made('array'); if (list.some((x) => !x || x.type === 'SpreadElement')) return this.eArrayExpression({ type: 'ArrayExpression', elements: list }); const all = list.map((x) => this.expr(x)); all.forEach((r, i) => this.do('put', a, '[' + i, r));
    const p = this.p, at = p.fns.length, id = p.name(`${this.prefix()}~list`), f = new Fn(p, this, id, { arrow: false, top: false, vars: [], up: this.unit }, { name: id }); f.n = 2; const kids = all.map((_, i) => [String(i), f.copy(l, 'inside', [f.give('held', i), 1])]);
    f.do('ret', f.give('tie', 'list', 0, ...kids)); p.fns.push({ name: id, params: 2, this: true, names: ['this', 'field', ...all.map((_, i) => String(i))], code: f.code, tries: f.tries }); this.outside_(at); const d = this.reg(); this.do('func', d, id, ...all); this.do('put', a, '(whole)', d); return a;
  },
  /** A text or a number that is shown, or a list with some. Whoever shows a field looks there for what is in it. */
  leaf(c, field) { const has = this.p.hasFields ??= FIELDS.test(this.p.prog.text); if (has) this.do('put', field, '(shown)', this.give('test', 'what it says', c, this.give('nth', c, this.const('each'), '[#'))); },
  /** A piece of the page itself. */
  host(l, tag, names) {
    const p = this.p, at = p.fns.length, id = p.name(`${this.prefix()}~<${tag}>`), f = new Fn(p, this, id, { arrow: false, top: false, vars: [], up: this.unit }, { name: id }); f.n = 2; const o = f.give('held', 0), key = f.give('held', 1), el = f.give('ask', 'createElement'), vals = [key], kids = [], lasts = STATEFUL.test(tag); let stays = lasts ? 1 : 0;
    const ask = (k, e, v) => { const x = f.give('work', 'as the page has it', v ?? e); return v === undefined ? f.give('ask', k, x) : f.give('ask', k, e, x); }; // what the page is given for this becomes a text, and nothing in it is called
    if (!names) { stays = 1; const x = f.give('take', o, f.const('any')); vals.push(x); ask('show anything', x); f.copy(l, 'happens', [x]); f.copy(l, 'attach', [f.give('get', o, '[ref'), el]); }
    for (const k of names ?? []) {
      if (k === 'children' || k === 'key') continue; const v = f.give('get', o, '[' + k);
      if (/^on[A-Z]/.test(k)) { f.copy(l, 'happens', [v], k); continue; } if (k === 'ref') { stays = 1; vals.push(v); f.copy(l, 'attach', [v, el]); continue; }
      if (k === 'dangerouslySetInnerHTML') { stays = 1; const h = f.give('get', v, '[__html'); vals.push(h); ask('change innerHTML', el, h); continue; }
      if (ALWAYS.test(k)) stays = 1; if (lasts && FEEDS.test(k) || ALWAYS.test(k)) vals.push(v); ask(k === 'className' ? 'change className' : k === 'style' ? 'change cssText' : /^(value|checked|selected|default[A-Z]\w*)$/.test(k) ? 'change value' : lasts && FEEDS.test(k) ? 'change type' : 'show attribute', el, v);
    }
    if (!names || names.includes('children')) { const c = f.give('get', o, '[children'); const own = !names || FIELD.test(tag), field = own ? f.give('make', 'field') : 1; ask('show text', c); ask('show tree', c); kids.push(['in', f.copy(l, 'inside', [c, field])]); if (own) ask('show in a field', c, f.give('get', field, '(shown)')); }
    f.do('ret', f.give('tie', `<${tag}>`, stays, ...vals, ...kids)); p.fns.push({ name: id, params: 2, this: true, names: ['this', 'field', 'props', 'key'], code: f.code, tries: f.tries }); this.outside_(at); return id;
  },
});
