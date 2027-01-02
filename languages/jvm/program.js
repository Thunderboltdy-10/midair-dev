// A program for the Java virtual machine, in the form that every language is brought into (core/Midair/Program.lean). It starts from what every compiler
// for that machine puts out, so it does not matter which language that was. A class of a library that comes with the program is part of the program.
// What belongs to the machine itself is in libraries/, and so is what is known of libraries that are too intertwined to be followed.
import fs from 'node:fs'; import { createHash } from 'node:crypto'; import { fileURLToPath } from 'node:url'; import { readClass, classpath } from './classfile.js'; import { calls } from '../link.js';
const LIB = {}; for (const f of fs.readdirSync(new URL('libraries/', import.meta.url)).sort()) for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(new URL('libraries/' + f, import.meta.url), 'utf8')))) LIB[k] = Array.isArray(v) ? [...LIB[k] ?? [], ...v] : typeof v === 'object' ? { ...LIB[k], ...v } : v;
export const rule = (table) => { const exact = new Map(), long = []; for (const [k, v] of Array.isArray(table) ? table.map((k) => [k, true]) : Object.entries(table)) if (k.endsWith('*')) long.push([k.slice(0, -1), v]); else exact.set(k, v); long.sort((a, b) => b[0].length - a[0].length); return (n) => exact.get(n) ?? long.find(([k]) => n.startsWith(k))?.[1]; };
/** What a compiler puts in to be sure of something that the language has promised. Errors that nobody expects are not considered anywhere. */
const isSure = rule(LIB.sure), isValue = rule(LIB.values), about = rule(LIB.asks), makes = rule(LIB.makes), fails = (c) => /(Exception|Error|Throwable)$/.test(c), known_ = rule(LIB.families), family = (n) => known_(n) ?? (fails(n) && n.startsWith('java/') ? 'error' : undefined), isHidden = rule(LIB.hidden), isFace = rule(LIB.faces), isTame = rule(LIB.tame), isIdle = rule(LIB.idle), ALIAS = LIB.alias.map(([a, b]) => [new RegExp(a), b]), alias = (n) => ALIAS.reduce((n, [a, b]) => n.replace(a, b), n), STATIC = 8, ABSTRACT = 0x400, BRIDGE = 0x40;
/** The parameters of a descriptor, and what comes back. */
const types = (d) => { const out = []; let i = 1; const one = () => { const s = i; while (d[i] === '[') i++; if (d[i] === 'L') i = d.indexOf(';', i); i++; return d.slice(s, i); }; while (d[i] !== ')') out.push(one()); i++; return [out, one()]; };
const wide = (t) => t === 'J' || t === 'D', nameOf = (t) => t[0] === 'L' ? t.slice(1, -1) : t, OPEN = new Set(['java/lang/Enum', 'java/lang/Number', 'java/lang/CharSequence']), plainType = (t) => t.length === 1 || t[0] === 'L' && !OPEN.has(nameOf(t)) && isValue(nameOf(t)) === true;
/** A number or a text, in which nothing can be found and which nobody can call. Whoever it comes from, it is only that. */
const simple = (t) => t.length === 1 && t !== 'V' || /^Ljava\/lang\/(String|Integer|Long|Short|Byte|Double|Float|Boolean|Character);$/.test(t);
/** Only the machine can make one, so none of them is the program's. */
/** What can be a class of the program that the library goes through. */
const isWalked = (t) => /^L(java\/(lang\/Iterable|util\/(Abstract|Sequenced|Sorted|Navigable)?(Collection|List|Set|Queue|Deque|Iterator|Map))|scala\/collection\/((im)?mutable\/)?(Abstract|Sorted|Linear|Indexed)?(IterableOnce|Iterable|Iterator|Seq|Set|Buffer|Map));$/.test(t);
const bare = (t) => plainType(t) && (t.length === 1 || t.startsWith('Ljava/'));
const able = (f, key) => LIB.classes[f][key] ?? LIB.classes[LIB.classes[f]['(as)']]?.[key], calls_ = (kind, n) => calls(kind.split('/')[0], n);
/** Errors that the machine and its library find by themselves. What a method says that it can do has to do with the world outside. */
const expected = (t) => /(Exception|Error|Throwable)$/.test(t) && !/(IO|Interrupted|Execution|Timeout|SQL|FileNotFound|UnknownHost|Socket|Connect|ClassNotFound|NoSuchMethod|NoSuchField|CloneNotSupported|URISyntax|GeneralSecurity|NoSuchAlgorithm)Exception$/.test(t);
/** What only works something out, and always can. */
const steady = (t, args) => t.owner === 'java/lang/String' ? !/^(charAt|substring|subSequence|codePointAt|repeat|format|split|matches|replaceAll|replaceFirst)$/.test(t.name) : !/Exact$/.test(t.name) && args.every((a) => a.length === 1 || a === 'Ljava/lang/Object;');
const BARE = new Set(['new', 'copy', 'copy&', 'flat', 'same']);

/** @param {{app: string[], with?: string[], main?: string}} o directories and archives with the program, and those that it was built with */
export function program({ app, with: others = [], main }) {
  const files = classpath([...app, ...others]), classes = new Map(), fns = [], vars = new Map(), asks = {}, made = new Set(), todo = [], own = new Set(app.flatMap((_, i) => files.names(i)).filter((n) => !/(^|\/)(module|package)-info$/.test(n)));
  const cls = (n) => { if (!n || n[0] === '[') return null; let c = classes.get(n); if (c === undefined) { const b = own.has(n) || !isHidden(n) ? files.get(n) : null; c = b ? readClass(b) : null; classes.set(n, c); if (c) { c.mine = own.has(n); c.by = new Map(c.methods.map((m) => [m.name + m.desc, m])); c.names = new Map();
    // What the compiler calls the body of a function without a name depends on how many there are. It gets another name as soon as the place where it is written is known.
    c.bodies = new Set(c.boots.filter((b) => b.handle.owner === 'java/lang/invoke/LambdaMetafactory').map((b) => b.args[1]).filter((h) => h.owner === c.name && c.by.get(h.name + h.desc)?.access & 0x1000 || h.owner === c.name && /\$lambda\$\d/.test(h.name)).map((h) => h.name + h.desc)); } } return c; };
  /** Something in this class itself is used, so it is prepared when the program runs. */
  const use = (c) => { if (c && !c.used) { c.used = true; todo.push(c); for (const u of ups(c)) use(cls(u)); } return c; };
  /** There are objects of this class. Of a library, nothing else can be called on an object. */
  const live = (c) => { if (c && !c.live) { use(c).live = true; for (const u of ups(c)) live(cls(u)); } return c; };
  const ups = (c) => [c.up, ...c.faces].filter(Boolean);
  const lookup = (n, f) => { const c = cls(n); if (!c) return null; const r = f(c); if (r) return [c, r]; for (const u of ups(c)) { const r = lookup(u, f); if (r) return r; } return null; };
  const method = (n, m, d) => lookup(n, (c) => c.by.get(m + d)), field = (n, f, d) => lookup(n, (c) => c.fields.find((x) => x.name === f && x.desc === d));
  /** What it is, beyond this program. */
  const strange = (c) => [...new Set(ups(c).flatMap((u) => { const x = cls(u); return x ? strange(x) : isTame(u) ? [] : [u]; }))];
  const dotted = (n) => n.replaceAll('/', '.'), fname = (c, m, d) => `${dotted(c.name)}.${c.names.get(m + d) ?? m}${d}`, count = (d) => types(d)[0].length;
  /** Something of the machine that is asked, with what is known about it. Two things with one name are known as little as the one that is known least. */
  const know = (key, rule) => { const was = asks[key], a = rule && { looks: !rule.keeps, calm: !rule.fails, plain: !!rule.plain, mine: !!rule.mine, reads: rule.reads ?? [], writes: rule.writes ?? [] }; if (was === undefined) asks[key] = a ?? null; else if (was && a) asks[key] = { looks: was.looks && a.looks, calm: was.calm && a.calm, plain: was.plain && a.plain, mine: was.mine && a.mine, reads: [...new Set([...was.reads, ...a.reads])], writes: [...new Set([...was.writes, ...a.writes])] }; else asks[key] = null; return key; };
  for (const k of ['toString/0', 'hashCode/0', 'equals/1', 'compareTo/1', 'getClass/0', 'length/0']) know(k, { plain: 1 });
  /** Whatever has a method of the program is an object of the program, also where it comes back from elsewhere. */
  const mine = (key) => know(key, { plain: 1, mine: 1 }), mine_ = mine;
  const held = new Set(['toString()Ljava/lang/String;', 'hashCode()I', 'equals(Ljava/lang/Object;)Z']); let same = false;

  /** One method, as registers and steps. What is on the stack has a register for each place there. */
  const translate = (c, m, name, extra = {}) => {
    const body = m.code(), out = [], [ps] = types(m.desc), isStatic = m.access & STATIC, count = ps.length + (isStatic ? 0 : 1), L = count, S = L + body.locals, tmp = { n: S + body.stack + 2 }, at = new Map(), state = new Map(), fix = [];
    const fresh = () => tmp.n++, put = (...s) => { out.push(s); return out.length - 1; }, give = (op, ...a) => { const r = fresh(); put(op, r, ...a); return r; };
    let slot = 0; for (let i = 0; i < count; i++) { if (i >= count - ps.length && simple(ps[i - count + ps.length])) put('work', L + slot, 'plain', i); else put('move', L + slot, i); slot += i >= count - ps.length && wide(ps[i - count + ps.length]) ? 2 : 1; }
    for (const f of extra.before ?? []) put(...f.map((x) => typeof x === 'function' ? x(fresh) : x));
    /** The class that somebody wrote down here. */
    const named = (o) => { for (let j = out.length; j-- > floor;) { const s = out[j]; if (s[1] !== o || /^(put|fill|write)$/.test(s[0])) continue; if (s[0] === 'move') { o = s[2]; continue; } return s[0] === 'const' && s[2].startsWith('class ') ? s[2].slice(6) : null; } return null; };
    // What the machine itself can fail at matters where somebody in the program catches it.
    const sure = (o) => { for (let j = out.length; j-- > floor;) { const s = out[j]; if (/^(jump|branch|ret|fail)$/.test(s[0])) return false; if (s[1] !== o || /^(put|fill|write)$/.test(s[0])) continue; if (s[0] === 'move') { o = s[2]; continue; } if (s[2] === 'plain') { o = s[3]; continue; }
      return full.has(o) || s[0] === 'make' || s[0] === 'func' || s[0] === 'const' && s[2] !== 'null' || s[0] === 'work' && /^text/.test(s[2]) || s[0] === 'read' && s[2].endsWith('.MODULE$'); } return o === L && itself; }, there = (o) => { if (catches && !sure(o) && !asked(o)) put('test', fresh(), '!is there', o); }, inside = (o, j) => { if (catches) { there(o); put('work', fresh(), '!in it', give('get', o, '[length'), j); } };
    /** Where a register got what is in it before this step: the register that it comes from, and the step that wrote this one. */
    const origin = (o, j) => { while (j-- > floor) { const s = out[j]; if (s[1] !== o || /^(put|fill|write|jump|branch|ret|fail)$/.test(s[0])) continue; if (s[0] === 'move') o = s[2]; else if (s[2] === 'plain') o = s[3]; else return `${o} ${j}`; } return `${o} -`; };
    /** Whether it has just been found out that this is of that class. */
    const asked = (o, c) => { const me = origin(o, out.length); for (let j = out.length; j-- > floor;) { const s = out[j]; if (s[0] !== 'branch') continue; const t = out.findLastIndex((x, k) => k < j && x[0] === 'work' && x[1] === s[1]); if (t < floor || out[t][2] !== '== 0') continue;
      const at_ = origin(out[t][3], t), q = out[+at_.split(' ')[1]]; if (q?.[0] === 'work' && (c ? q[2] === `is a ${c}` : q[2].startsWith('is a ')) && origin(q[3], +at_.split(' ')[1]) === me) return true; } return false; };
    /** What somebody reads who turns this into a text. */
    const say = (r, t) => plainType(t) ? r : give('mix', 'says', r, give('send', r, 'toString/0'));
    // Where the steps that come one after the other begin, what is always there, and whether this is what it was called on.
    let floor = 0; const full = new Set(), itself = !(m.access & STATIC) && !body.ins.some((i) => i.op === 75 || i.op === 58 && i.a[0] === 0);
    const starts = new Set([0, ...body.ins.flatMap((i) => i.cases ? [i.other, ...i.cases.map((x) => x[1])] : i.op >= 153 && i.op <= 168 || i.op >= 198 && i.op <= 201 ? i.a : []), ...body.tries.map((t) => t.at)]);
    const reach = (pc, st) => { if (!state.has(pc)) state.set(pc, st.slice()); }; let st = []; state.set(0, st); for (const t of body.tries) if (!state.has(t.at)) state.set(t.at, [{ w: 1 }]);
    for (let k = 0; k < body.ins.length; k++) { const i = body.ins[k], a = i.a, op = i.op;
      if (starts.has(i.pc) || st === null) { if (state.has(i.pc)) st = state.get(i.pc).slice(); else if (st === null) { at.set(i.pc, out.length); continue; } }
      at.set(i.pc, out.length); if (starts.has(i.pc)) floor = out.length;
      const top = (n = 0) => S + st.length - 1 - n, pop = () => { st.pop(); return S + st.length; }, push = (w = 1, u) => { st.push({ w, u }); return S + st.length - 1; }, res = (t) => t === 'V' ? fresh() : push(wide(t) ? 2 : 1), jump = (pc) => { reach(pc, st); fix.push([put('jump', 0), pc]); }, branch = (r, pc) => { reach(pc, st); fix.push([put('branch', r, 0), pc]); };
      const constant = (x) => { if (x && typeof x === 'object') { if ('int' in x) return `${x.int}`; if ('long' in x) return `${x.long}L`; if ('float' in x) return `${x.float}f`; if ('double' in x) return `${x.double}d`; if ('string' in x) return JSON.stringify(x.string); if ('class' in x) return `class ${x.class}`; return JSON.stringify(x); } return String(x); };
      const work = (n, text, w = 1) => { const args = []; for (let j = 0; j < n; j++) args.unshift(pop()); const r = fresh(); put('work', r, text, ...args); put('move', push(w), r); }, load = (r, w) => put('move', push(w), r), swap = (order) => { const t = order.map((n) => [give('move', top(n)), st[st.length - 1 - n]]); return t; };
      if (op === 0) continue; else if (op === 1) put('const', push(), 'null'); else if (op <= 8) put('const', push(), `${op - 3}`); else if (op <= 10) put('const', push(2), `${op - 9}L`); else if (op <= 13) put('const', push(), `${op - 11}f`); else if (op <= 15) put('const', push(2), `${op - 14}d`); else if (op === 16 || op === 17) put('const', push(), `${a[0]}`); else if (op <= 20) { const x = a[0]; if (x?.handle !== undefined || x?.dynamic) put('const', push(), JSON.stringify(x)); else put('const', push(op === 20 ? 2 : 1), constant(x)); }
      else if (op <= 25) { load(L + a[0], op === 22 || op === 24 ? 2 : 1); st.at(-1).u = st.vars?.[a[0]]; } else if (op <= 45) { const t = (op - 26) >> 2; load(L + (op - 26) % 4, t === 1 || t === 3 ? 2 : 1); }
      else if (op <= 53) { const j = pop(), o = pop(), r = fresh(); inside(o, j); put('take', r, o, j); put('move', push(op === 47 || op === 49 ? 2 : 1), r); }
      else if (op <= 58) { put('move', L + a[0], pop()); } else if (op <= 78) put('move', L + (op - 59) % 4, pop());
      else if (op <= 86) { const v = pop(), j = pop(), o = pop(); inside(o, j); put('fill', o, j, v); }
      else if (op === 87) pop(); else if (op === 88) { if (st.at(-1).w === 2) pop(); else { pop(); pop(); } }
      else if (op >= 89 && op <= 95) { const w = (n) => st[st.length - 1 - n]?.w; let take, give_; // what is taken off, from below, and what is put back
        if (op === 89) [take, give_] = [1, [0, 0]]; else if (op === 90) [take, give_] = [2, [1, 0, 1]]; else if (op === 91) [take, give_] = w(1) === 2 ? [2, [1, 0, 1]] : [3, [2, 0, 1, 2]]; else if (op === 92) [take, give_] = w(0) === 2 ? [1, [0, 0]] : [2, [0, 1, 0, 1]]; else if (op === 93) [take, give_] = w(0) === 2 ? [2, [1, 0, 1]] : [3, [1, 2, 0, 1, 2]];
        else if (op === 94) [take, give_] = w(0) === 2 ? w(1) === 2 ? [2, [1, 0, 1]] : [3, [2, 0, 1, 2]] : w(2) === 2 ? [3, [1, 2, 0, 1, 2]] : [4, [2, 3, 0, 1, 2, 3]]; else [take, give_] = [2, [1, 0]];
        if (op === 89) { const was = st.at(-1); put('move', push(was.w, was.u), top(1)); } else { const t = swap(Array.from({ length: take }, (_, j) => take - 1 - j)); for (let j = 0; j < take; j++) pop(); for (const j of give_) put('move', push(t[j][1].w, t[j][1].u), t[j][0]); } }
      else if (op <= 115) { const t = 'ilfd'[(op - 96) % 4], n = ['+', '-', '*', '/', '%'][(op - 96) >> 2]; if (catches && (n === '/' || n === '%') && (t === 'i' || t === 'l')) put('work', fresh(), '!by nothing', top()); work(2, n + (t === 'i' ? '' : t), t === 'l' || t === 'd' ? 2 : 1); } else if (op <= 119) work(1, 'neg' + 'ilfd'[op - 116], op % 2 ? 2 : 1); else if (op <= 131) { const l = (op - 120) % 2; work(2, ['<<', '>>', '>>>', '&', '|', '^'][(op - 120) >> 1] + (l ? 'l' : ''), l ? 2 : 1); }
      else if (op === 132) { const r = fresh(), one = give('const', `${a[1]}`); put('work', r, '+', L + a[0], one); put('move', L + a[0], r); } else if (op <= 147) { const n = ['i2l', 'i2f', 'i2d', 'l2i', 'l2f', 'l2d', 'f2i', 'f2l', 'f2d', 'd2i', 'd2l', 'd2f', 'i2b', 'i2c', 'i2s'][op - 133]; work(1, n, /2[ld]$/.test(n) ? 2 : 1); } else if (op <= 152) work(2, ['lcmp', 'fcmpl', 'fcmpg', 'dcmpl', 'dcmpg'][op - 148]);
      else if (op <= 158) { const x = pop(); branch(give('work', ['== 0', '!= 0', '< 0', '>= 0', '> 0', '<= 0'][op - 153], x), a[0]); } else if (op <= 166) { const y = pop(), x = pop(); branch(give('work', ['==', '!=', '<', '>=', '>', '<=', 'is', 'is not'][op - 159], x, y), a[0]); } else if (op === 198 || op === 199) { const x = pop(); branch(give('work', op === 198 ? 'is null' : 'is not null', x), a[0]); }
      else if (op === 167 || op === 200) { jump(a[0]); st = null; continue; } else if (i.cases) { const x = pop(); for (const [n, pc] of i.cases) branch(give('work', `== ${n}`, x), pc); jump(i.other); st = null; continue; }
      else if (op >= 172 && op <= 177) { put('ret', op === 177 ? fresh() : pop()); st = null; continue; } else if (op === 191) { put('fail', pop()); st = null; continue; }
      else if (op === 178 || op === 179) { const f = field(a[0].owner, a[0].name, a[0].desc); if (f) { use(f[0]); const v = `${dotted(f[0].name)}.${a[0].name}`; if (op === 178) put('read', push(wide(a[0].desc) ? 2 : 1), v); else put('write', v, pop()); } else if (op === 178 && makes(`${a[0].owner}.${a[0].name}`)) { const [kind, what] = makes(`${a[0].owner}.${a[0].name}`).split(' '), r = fresh(); put('lib', r, kind, what); put('move', push(), r); } else if (op === 178 && isValue(a[0].owner) && !about(`${a[0].owner}.${a[0].name}`)) put('work', push(wide(a[0].desc) ? 2 : 1), `${a[0].owner}.${a[0].name}`); else if (op === 178) put('ask', push(wide(a[0].desc) ? 2 : 1), know(`${a[0].owner}.${a[0].name}`, about(`${a[0].owner}.${a[0].name}`) ?? (isValue(a[0].owner) || isHidden(a[0].owner) ? {} : undefined))); else put('ask', fresh(), know(`set ${a[0].owner}.${a[0].name}`), pop()); }
      else if (op === 180) { const o = pop(), r = fresh(); there(o); put('get', r, o, `.${a[0].name}`); put('move', push(wide(a[0].desc) ? 2 : 1), r); } else if (op === 181) { const v = pop(), o = pop(); there(o); put('put', o, `.${a[0].name}`, v); }
      else if (op === 187) { const n = a[0].class, x = live(cls(n)), d = push(1, `${i.pc}`); if (x) { put('make', d, x.name.split('/').at(-1)); put('put', d, '^', give('read', dotted(n))); } else if (family(n)) { put('make', d, family(n)); put('put', d, '^', give('read', family(n))); } else put('const', d, 'something new'); }
      else if (op === 188 || op === 189 || op === 197) { let n = op === 197 ? a[1] : 1; const w = []; while (n--) w.push(pop()); const r = fresh(); put('make', r, 'array'); put('put', r, '[length', w.at(-1)); put('move', push(), r); } else if (op === 190) { const o = pop(), r = fresh(); put('get', r, o, '[length'); put('move', push(), r); }
      else if (op === 192) { if (catches && !asked(top(), a[0].class)) put('work', fresh(), `!is a ${a[0].class}`, top()); if (simple(`L${a[0].class};`)) put('move', top(), give('work', 'plain', top())); continue; } else if (op === 193) work(1, `is a ${a[0].class}`); else if (op === 194 || op === 195) put('ask', fresh(), know('(lock)', {}), pop());
      else if (op >= 182 && op <= 186) { const t = a[0], [args, back] = types(t.desc), r = []; for (let j = args.length; j--;) r.unshift(pop()); const w = () => push(wide(back) ? 2 : 1), d = fresh(); let done = true;
        if (op === 186) { indy(c, c.boots[t.boot], t, r, args, d, give, put, fresh, name, say); }
        else if (op === 184 && back === 'V' && isSure(`${t.owner}.${t.name}`)) continue; else if (op === 184) { const f = makes(`${t.owner}.${t.name}`) && !own.has(t.owner) ? null : method(t.owner, t.name, t.desc); if (f?.[1].code) { need(f[0], f[1]); put('call', d, fname(f[0], t.name, t.desc), ...r); } else if (f) put('ask', d, know('native ' + fname(f[0], t.name, t.desc)), ...r); else outside(t, args, null, r, d, give, put, fresh, say, named); }
        else { const self = pop(); if (t.name !== '<init>') there(self);
          if (t.name === '<init>') { const f = method(t.owner, t.name, t.desc); if (f) { need(f[0], f[1]); put('call', d, fname(f[0], '<init>', t.desc), self, ...r); } else if (family(t.owner)) { if (r.length && LIB.classes[family(t.owner)]['(ranked)'] && nameOf(args.at(-1)) === 'java/util/Comparator') put('put', self, '.order', r.pop()); if (r.length) put('lib', fresh(), LIB.classes[family(t.owner)]['(ranked)'] ? 'join^' : family(t.owner) === 'list' || family(t.owner) === 'map' ? 'join' : 'change', `${family(t.owner)}.new`, self, ...r.map((x, j) => /^(text|error)$/.test(family(t.owner)) ? say(x, args[j]) : walked(x, args[j], give, put))); } else { const x = fresh(); if (t.owner === 'java/lang/Object' || t.owner === 'java/lang/Record' || t.owner === 'java/lang/Enum') continue; if (fails(t.owner)) put('work', x, `new ${t.owner}`, ...r); else if (isIdle(t.owner)) continue; else if (isValue(t.owner)) put('lib', x, 'any', `list.${t.owner}.new`, self, ...r); else put('ask', x, know(`${t.owner}.<init>`, about(`${t.owner}.<init>`) ?? (isValue(t.owner) ? {} : undefined)), ...r);
              // It is only now what it is, in every place where it was put before.
              for (let j = 0; j < st.length; j++) if (st[j].u !== undefined && st[j].u === lastNew(body, k, st)) put('move', S + j, x); } continue; }
          const f = method(t.owner, t.name, t.desc);
          if (op === 183) { if (f?.[1].code) { need(f[0], f[1]); put('call', d, fname(f[0], t.name, t.desc), self, ...r); } else put('ask', d, know(`${t.owner}.${t.name}`, about(`${t.owner}.${t.name}`)), self, ...r); }
          else if (f) { calls.add(t.name + t.desc); put('send', d, self, mine(`.${t.name}${t.desc}`), ...r); } else outside(t, args, self, r, d, give, put, fresh, say); }
        if (op !== 186 && (family(t.owner) === 'text' || t.owner.startsWith('java/lang/') && isValue(t.owner))) full.add(d);
        if (simple(back)) put('work', w(), 'plain', d); else if (back !== 'V') put('move', w(), d); }
      else throw new Error(`midair: instruction ${op} in ${name}`);
      const n = body.ins[k + 1]; if (n && starts.has(n.pc)) { if (state.has(n.pc)) { /* it has been seen with the same things on the stack */ } else state.set(n.pc, st.slice()); } }
    const end = out.length; put('ret', fresh()); const place = (pc) => at.get(pc) ?? end; for (const [j, pc] of fix) out[j][out[j].length - 1] = place(pc);
    // Each stretch of code with the handlers that it has, in their order. The first one that fits gets what was thrown.
    const cuts = [...new Set(body.tries.flatMap((t) => [t.from, t.to]))].sort((x, y) => x - y), tries = [], rooms = new Map();
    for (let j = 0; j + 1 < cuts.length; j++) { const l = body.tries.filter((t) => t.from <= cuts[j] && cuts[j + 1] <= t.to); if (!l.length || place(cuts[j]) === place(cuts[j + 1])) continue; const id = l.map((t) => `${t.at} ${t.type}`).join(); let room = rooms.get(id); if (!room) { room = [out.length, fresh()]; rooms.set(id, room); for (const t of l) { if (t.type) { const ok = give('work', `is a ${t.type}`, room[1]), b = put('branch', ok, 0), n = put('jump', 0); out[b][2] = out.length; put('move', S, room[1]); put('jump', place(t.at)); out[n][1] = out.length; } else { put('move', S, room[1]); put('jump', place(t.at)); break; } } put('fail', room[1]); } tries.push([place(cuts[j]), place(cuts[j + 1]), ...room]); }
    fns.push({ name, params: count, typed: true, code: out, tries, ...extra.fn });
  };
  /** The object that a constructor fills is the one that was made last and is not filled yet. */
  const lastNew = (body, k) => { let depth = 0; for (let j = k - 1; j >= 0; j--) { const i = body.ins[j]; if (i.op === 183 && i.a[0].name === '<init>') depth++; else if (i.op === 187) { if (!depth) return `${i.pc}`; depth--; } } };
  const calls = new Set(), via = {}, need = (c, m) => { use(c); const n = fname(c, m.name, m.desc); if (!made.has(n)) { made.add(n); todo.push([c, m, n]); } };

  /** A method of the machine, or of something that only it knows. */
  /** Whether there is a class like that at all. */
  const walks = [...app, ...others].some((_, i) => files.names(i).some((n) => (own.has(n) || !isHidden(n)) && !family(n) && cls(n) && strange(cls(n)).some((u) => isWalked(`L${u};`))));
  /** A library that is given something to go through asks it for everything that is in it, which can be code of ours. What comes back is what was given, or a list with what it got. */
  const walked = (x, t, give, put) => {
    if (!walks || !isWalked(t)) return x; const ask = (o, k) => give('send', o, know(k, { plain: true })), scala = t.startsWith('Lscala/'), map = !scala && /Map;$/.test(t), i = /Iterator;$/.test(t) ? x : ask(map ? ask(x, 'entrySet/0') : x, 'iterator/0'), l = give('make', map ? 'map' : 'list'); put('put', l, '^', give('read', scala ? 'seq' : map ? 'map' : 'list'));
    const k = give('work', 'each', ask(i, 'hasNext/0'), ...i === x ? [] : [ask(x, scala ? 'knownSize/0' : 'size/0')]); const e = ask(i, 'next/0'); for (const y of map ? [ask(e, 'getKey/0'), ask(e, 'getValue/0')] : [e]) put('fill', l, k, y); if (i !== x && !scala && !map) put('fill', l, k, give('take', ask(x, 'toArray/0'), k)); return give('mix', 'of', x, l);
  };
  const outside = (t, args, self, r, d, give, put, fresh, say, named) => {
    r = r.map((x, j) => args[j] ? walked(x, args[j], give, put) : x);
    // What a class of the program has from above belongs to the class above.
    if (cls(t.owner) && self !== null) { const c = cls(t.owner), l = [...strange(c), ...strangers(c)], n = `.${t.name}`; t = { ...t, owner: l.find((u) => family(u) || about(u + n)) ?? l.find((u) => isValue(u)) ?? l[0] ?? 'java/lang/Object' }; }
    if (wrap(t, args, self, r, d, give, put)) return;
    // What a trait of the library prepares in an object of ours is nothing if it only works something out.
    if (t.name === '$init$' && isValue(t.owner)) return;
    // Who gives a class to the machine can get objects of it that nobody has made here.
    if (args.includes('Ljava/lang/Class;') && /^java\/(lang\/Enum|util\/EnumSet)\.(valueOf|allOf)$/.test(`${t.owner}.${t.name}`)) {
      const e = named(r[0]), m = e && method(e, 'values', `()[L${e};`); if (!m) { put('ask', d, know(`${t.owner}.${t.name}`), ...r); return; }
      need(m[0], m[1]); const all = give('call', fname(m[0], 'values', m[1].desc)); if (t.name === 'allOf') { put('lib', d, 'copy', 'list', all); return; } if (catches) put('work', fresh(), '!in it', r[1]); put('take', d, all, r[1]); return; }
    if (family(t.owner) === 'error' && t.owner !== 'java/lang/Throwable') t = { ...t, owner: 'java/lang/Throwable' };
    const id = `${t.owner}.${t.name}`, key = `${alias(t.name)}/${r.length}`, known = about(id), make = makes(`${id}/${r.length}`) ?? makes(id), reaches = [...args, ...self === null || t.owner.endsWith('$') ? [] : [`L${t.owner};`]].some((a) => !/^\[*Ljava\/lang\/Object;$/.test(a) && !bare(a.replace(/^\[+/, '')) && !(a === 'Ljava/lang/Number;' && !faced.has('java/lang/Number'))), back = types(t.desc)[1], plainBack = back.replace(/^\[+/, '');
    if (t.owner[0] === '[' && t.name === 'clone') { put('lib', d, 'copy', 'array', self); return; }
    if (t.owner === 'java/lang/System' && t.name === 'arraycopy') { put('lib', d, 'join', 'array.copy', r[2], r[0]); return; }
    if (t.owner === 'java/lang/String' && t.name === 'format' || t.name === 'printf') r = [...r, give('send', give('take', r.at(-1), give('const', 'each')), 'toString/0')];
    // What a library gets by asking the thing itself for one after the other.
    if (make?.startsWith('asks ')) { const [, what, ask] = make.split(' '); calls.add(ask.slice(1)); put('lib', d, 'new', what, give('send', r.at(-1), mine(ask), give('const', '0'))); return; }
    if (make) { let [kind, what] = make.split(' '); if (reaches && args.some((a) => isFace(nameOf(a)))) kind = 'any'; put('lib', d, kind, BARE.has(kind) ? what : `${what}.${t.name}`, ...r); return; }
    if (/^(append|println|print|valueOf|toString|join|write|insert)$/.test(t.name)) r = r.map((x, j) => args[j] ? say(x, args[j]) : x);
    if (known === undefined && isValue(t.owner) && !(self !== null && isFace(t.owner))) { if (reaches || !plainType(plainBack) && plainBack !== 'V') return put('lib', d, 'any', `${family(plainBack) ?? family(nameOf(plainBack)) ?? 'list'}.${id}`, ...self === null ? r : [self, ...r]); put('work', d, (catches && !steady(t, args) ? '!' : '') + id, ...self === null ? r : [self, ...r]); return; }
    if (self === null) { put('ask', d, know(id, known), ...r); return; }
    const f = family(t.owner);
    // What nobody has written down about something that only holds other things can do anything with them.
    if (f === 'error' && known) { put('ask', d, know(id, known), self, ...r); return; }
    if (f && (!able(f, key) || args.some((a) => isFace(nameOf(a))) && !calls_(able(f, key), r.length + 1)) && !/^(toString|hashCode|equals|getClass|compareTo)\//.test(key)) { put('lib', d, 'any', `${f}.${t.name}`, self, ...r); return; }
    if (catches && f && !/^(append|contains|containsKey|containsValue|equals|getOrDefault|getOrElse|put|indexOf|lastIndexOf|addListener|forEach|foreach|map|filter)$/.test(t.name) && !(/^(map|dict)$/.test(f) && t.name === 'get') && r.length + /^(next|remove|pop|element|getFirst|getLast|orElseThrow|get)$/.test(t.name)) put('work', fresh(), '!' + key, self, ...r);
    if (f || t.owner === 'java/lang/Object' || t.owner === 'java/lang/Iterable' || t.owner === 'java/util/Iterator' || t.owner === 'java/util/Map$Entry' || faced.has(t.owner) || isFace(t.owner)) {
      know(key, f || t.owner.startsWith('java/util/') || t.owner === 'java/lang/Object' || t.owner === 'java/lang/Iterable' ? { plain: !!asks[key]?.plain || isValue(t.owner) } : known); put('send', d, self, key, ...r); if (same && r.length && f) { const h = give('send', r[0], 'hashCode/0'), e = give('send', r[0], 'equals/1', r[0]); put('fill', self, h, e); } return; }
    put('ask', d, know(id, known), self, ...r);
  };
  const faced = new Set(), strangers = (c) => ups(c).flatMap((u) => cls(u) ? strangers(cls(u)) : [u]);
  /** A function that is made of others. It can call each of them with what it is given, and with what another one gave. */
  const wrap = (t, args, self, r, d, give, put) => {
    const how = LIB.wraps[t.owner]?.split(' ') ?? (isFace(t.owner) ? LIB.wraps['*'].split(' ') : []), sam = LIB.sams.find(([k]) => new RegExp(k).test(t.owner)); if (!sam || !how.includes(t.name)) return false;
    const fs = [...self === null ? [] : [self], ...r.filter((_, j) => args[j][0] === 'L' && (isFace(nameOf(args[j]))))], [key, n] = [sam[1], +sam[1].split('/')[1]], k = n + fs.length, code = fs.map((_, i) => ['held', n + i, i]), out = [], ps = Array.from({ length: n }, (_, i) => i); let x = k + 1; const g = (o, ...a) => { code.push([o, ++x, ...a]); return x; };
    for (let i = 0; i < fs.length; i++) { const l = [g('apply', n + i, ...ps), ...n > 1 ? ps.map((p) => g('apply', n + i, p)) : []]; out.push(...l); for (let j = 0; j < fs.length; j++) if (i !== j) out.push(g('apply', n + j, l[0])); }
    if (n > 1) out.push(g('send', 0, 'compareTo/1', 1)); code.push(['mix', k, t.name, ...out, ...ps], ['ret', k]);
    const base = `(${t.owner.split('/').at(-1)}.${t.name})`, name = `${base}${(numbers.set(base, (numbers.get(base) ?? 0) + 1), numbers.get(base)) > 1 ? '+' + numbers.get(base) : ''}`; via[name] = []; fns.push({ name, params: n, typed: true, foreign: true, code }); put('make', d, `a ${t.owner.split('/').at(-1)}`); const f = give('func', name, ...fs); put('put', d, '()', f); put('put', d, key, f); return true;
  };

  /** What is put together when it runs first: texts, functions, and what a record can do. */
  const indy = (c, boot, t, r, args, d, give, put, fresh, name, say) => {
    const how = `${boot.handle.owner}.${boot.handle.name}`;
    if (how === 'java/lang/invoke/StringConcatFactory.makeConcatWithConstants') { r = r.map((x, j) => say(x, args[j])); put('work', d, `text ${boot.args[0].string}${boot.args.slice(1).map((x) => JSON.stringify(x)).join('')}`, ...r); return; }
    if (how === 'java/lang/invoke/StringConcatFactory.makeConcat') { r = r.map((x, j) => say(x, args[j])); put('work', d, 'text', ...r); return; }
    if (how.startsWith('java/lang/invoke/LambdaMetafactory.')) {
      const h = boot.args[1], face = nameOf(types(t.desc)[1]), n = count(boot.args[0].type), base = `${name.replace(/\(.*$/, '')}.~${t.name}`, mine = `${base}${(numbers.set(base, (numbers.get(base) ?? 0) + 1), numbers.get(base)) > 1 ? '+' + numbers.get(base) : ''}`, f = method(h.owner, h.name, h.desc);
      if (h.owner === c.name && c.bodies.has(h.name + h.desc) && !c.names.has(h.name + h.desc)) { const own = mine.slice(dotted(c.name).length + 1); c.names.set(h.name + h.desc, own.replace(/[.;[\/<>]/g, '')); }
      const to = via[mine] = [], all = [...r.map((_, i) => n + i), ...Array.from({ length: n }, (_, i) => i)], k = n + r.length, code = r.map((_, i) => ['held', n + i, i]), res = { at: k }, fr = () => ++res.at, p = (...s) => code.push(s), g = (o, ...a) => { const x = fr(); p(o, x, ...a); return x; };
      if (h.handle === 8) { const x = live(cls(h.owner)); if (x) { p('make', k, x.name.split('/').at(-1)); p('put', k, '^', g('read', dotted(h.owner))); need(f[0], f[1]); p('call', fr(), fname(f[0], '<init>', h.desc), k, ...all); } else if (family(h.owner)) { p('make', k, family(h.owner)); p('put', k, '^', g('read', family(h.owner))); if (all.length) p('lib', fr(), 'join', `${family(h.owner)}.new`, k, ...all); } else p('ask', k, know(`${h.owner}.<init>`, about(`${h.owner}.<init>`)), ...all); }
      else if (h.handle === 6) { if (f?.[1].code) { need(f[0], f[1]); to.push(fname(f[0], h.name, h.desc)); p('call', k, fname(f[0], h.name, h.desc), ...all); } else outside(h, types(h.desc)[0], null, all, k, g, p, fr, (x) => x); }
      else if (f) { if ((h.handle === 7 || c.names.has(h.name + h.desc) && h.owner === c.name) && f[1].code) { need(f[0], f[1]); to.push(fname(f[0], h.name, h.desc)); p('call', k, fname(f[0], h.name, h.desc), ...all); } else { to.push(`.${h.name}${h.desc}`); calls.add(h.name + h.desc); p('send', k, all[0], mine_(`.${h.name}${h.desc}`), ...all.slice(1)); } } else outside(h, types(h.desc)[0], all[0], all.slice(1), k, g, p, fr, (x) => x);
      p('ret', k); fns.push({ name: mine, params: n, typed: true, code }); put('make', d, `a ${face.split('/').at(-1)}`); const x = give('func', mine, ...r), fc = live(cls(face)); if (fc) put('put', d, '^', give('read', dotted(fc.name))); put('put', d, '()', x); const sam = method(face, t.name, boot.args[0].type); put('put', d, sam ? `.${t.name}${boot.args[0].type}` : `${alias(t.name)}/${n}`, x); if (!sam) faced.add(face); return; }
    if (how === 'java/lang/runtime/ObjectMethods.bootstrap') { const names = boot.args.slice(1).filter((x) => x?.handle).map((x) => x.name); put('work', d, `${t.name} of ${names.join()}`, ...r.slice(1), ...names.map((n) => give('get', r[0], `.${n}`))); return; }
    put('ask', d, know(how + ' ' + t.name), ...r);
  };
  const numbers = new Map();
  const catches = [...own].some((n) => cls(n)?.methods.some((m) => m.code && m.code().tries.some((t) => t.type && !own.has(t.type) && expected(t.type))));

  /** Nobody looks into these, so another version of them is another program. */
  const shut = createHash('sha256'); let some = false; for (let i = app.length; i < app.length + others.length; i++) for (const n of files.names(i).sort()) if (isHidden(n)) { some = true; shut.update(n).update(files.get(n)); } if (some) { vars.set('(libraries)', { name: '(libraries)' }); fns.push({ name: '(libraries)/start', params: 0, start: true, typed: true, code: [['const', 0, shut.digest('hex')], ['write', '(libraries)', 0], ['ret', 0]] }); }
  for (const n of own) use(cls(n)); same = [...classes.values()].some((c) => c?.mine && c.methods.some((m) => (m.name === 'hashCode' || m.name === 'equals' || m.name === 'compareTo') && m.code)); for (const c of classes.values()) if (c?.mine) for (const f of strange(c)) faced.add(f);
  const objects = [], wanted = (c, m) => c.mine || c.live && (calls.has(m.name + m.desc) || held.has(m.name + m.desc) || strange(c).length && !(m.access & 2));
  for (;;) { const x = todo.pop(); if (!x) { let more = false; for (const o of objects) for (const m of o.c.methods) if (!o.has.has(m) && m.code && !o.c.bodies.has(m.name + m.desc) && !(m.access & STATIC) && m.name[0] !== '<' && wanted(o.c, m)) { o.has.add(m); need(o.c, m); more = true; } if (!more && !todo.length) break; continue; }
    if (Array.isArray(x)) { const [c, m, n] = x; if (m.code) translate(c, m, n, m.name === 'main' && m.desc === '([Ljava/lang/String;)V' && (!main || main === dotted(c.name)) && c.mine ? { fn: { start: true } } : {}); continue; }
    const c = x; objects.push({ c, has: new Set() }); for (const f of c.fields) if (f.access & STATIC) vars.set(`${dotted(c.name)}.${f.name}`, { name: `${dotted(c.name)}.${f.name}`, form: f.desc });
    const init = c.by.get('<clinit>()V'), zero = c.fields.filter((f) => f.access & STATIC).map((f) => { const v = f.constant; const k = v ? 'int' in v ? `${v.int}` : 'long' in v ? `${v.long}L` : 'float' in v ? `${v.float}f` : 'double' in v ? `${v.double}d` : JSON.stringify(v.string) : f.desc.length === 1 ? ({ J: '0L', F: '0f', D: '0d' })[f.desc] ?? '0' : 'null'; return [k, `${dotted(c.name)}.${f.name}`]; });
    c.zero = zero; if (init) { made.add(fname(c, '<clinit>', '()V')); let r; translate(c, init, `${dotted(c.name)}.<clinit>`, { before: zero.flatMap(([k, v]) => [['const', (f) => r = f(), k], ['write', v, () => r]]), fn: { start: true } }); } else if (zero.length) fns.push({ name: `${dotted(c.name)}.<clinit>`, params: 0, start: true, typed: true, code: [...zero.flatMap(([k, v]) => [['const', 0, k], ['write', v, 0]]), ['ret', 0]] });
    if (c.mine) for (const m of c.methods) if (m.code && !c.bodies.has(m.name + m.desc) && m.name !== '<clinit>' && (m.access & STATIC || m.name === '<init>') && !(m.access & 0x1000 && m.name !== '<init>' && m.name !== 'main')) need(c, m); }
  for (const { c, has } of objects) { const o = `${dotted(c.name)}`, out = strange(c).length; vars.set(o, { name: o }); const code = [['make', 0, `class ${c.name.split('/').at(-1)}`], ['write', o, 0]]; if (!out) code.push(['put', 0, '(known)', 0]); for (const u of ups(c)) if (cls(u)?.used) code.push(['read', 1, dotted(u)], ['put', 0, '^', 1]); else if (LIB.classes[family(u)]?.['(above)']) code.push(['read', 1, family(u)], ['put', 0, '^', 1]);
    for (const m of has) { const k = fname(c, m.name, m.desc), key = `${m.name}/${count(m.desc)}`; code.push(['func', 1, k], ['put', 0, `.${m.name}${m.desc}`, 1]); if (out || held.has(m.name + m.desc) || m.name === 'compareTo') { code.push(['put', 0, key, 1]); if (out && !(m.access & BRIDGE)) code.push(['put', 0, '(self)', 1]); } }
    fns.push({ name: `${o}/class`, params: 0, start: true, typed: true, code: [...code, ['ret', 0]] }); }
  const inst = new Set(objects.flatMap(({ c }) => c.methods.filter((m) => !(m.access & STATIC)).map((m) => fname(c, m.name, m.desc))));
  // For the one who puts new code in place: what each method is called here, which ones are behind a function that was handed out, and what a variable is at the beginning.
  const places = { at: {}, via: {}, names: {}, values: {} };
  for (const c of classes.values()) if (c) { const b = c.by.get('<clinit>()V')?.code(), put = new Map(); for (const m of c.methods) if (made.has(fname(c, m.name, m.desc))) places.at[fname(c, m.name, m.desc)] = `${dotted(c.name)}.${m.name}${m.desc}`; if (c.names.size) places.names[c.name] = Object.fromEntries(c.names);
    for (const f of c.fields) if (f.access & STATIC) { const v = f.constant, one = v && (v.int ?? v.long ?? v.float ?? v.double ?? v.string); put.set(f.name, { value: v ? String(one) : f.desc.length === 1 ? '0' : null }); }
    b?.ins.forEach((i, k) => { if (i.op !== 179 || i.a[0].owner !== c.name) return; const p = b.ins[k - 1], q = b.ins[k - 3], x = p.a[0], one = p.op >= 2 && p.op <= 15 ? [-1, 0, 1, 2, 3, 4, 5, 0, 1, 0, 1, 2, 0, 1][p.op - 2] : p.op === 16 || p.op === 17 ? x : p.op >= 18 && p.op <= 20 && typeof x === 'object' ? x.int ?? x.long ?? x.float ?? x.double ?? x.string : undefined;
      const twice = b.ins.filter((j) => j.op === 179 && j.a[0].name === i.a[0].name).length > 1, straight = !twice && !b.ins.some((j) => j.op >= 153 && j.op <= 171 || j.op >= 198 && j.op <= 201);
      put.set(i.a[0].name, !straight ? null : p.op === 1 ? { value: null } : one !== undefined ? { value: String(one) } : p.op === 183 && p.a[0].name === '<init>' && p.a[0].desc === '()V' && q?.op === 187 && family(q.a[0].class) ? { new: true, value: dotted(q.a[0].class) } : null); });
    for (const [n, v] of put) if (v) places.values[`${dotted(c.name)}.${n}`] = v; }
  for (const [k, l] of Object.entries(via)) places.via[k] = l.flatMap((t) => t[0] === '.' ? [...inst].filter((n) => n.endsWith(t)) : [t]);
  return { typed: true, places, roles: ['server'], fns, vars: [...vars.values()], asks: Object.fromEntries(Object.entries(asks).filter(([, v]) => v)), classes: LIB.classes, kin: LIB.kin };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { const i = process.argv.indexOf('--with'), a = process.argv.slice(2); process.stdout.write(JSON.stringify(program({ app: i < 0 ? a : a.slice(0, i - 2), with: i < 0 ? [] : a.slice(i - 1) }))); }
