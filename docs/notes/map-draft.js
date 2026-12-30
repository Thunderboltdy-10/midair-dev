// Builds the program map (PROTOCOL.md) of any learned language: its units, what each of them mentions, its signatures,
// and the data its classes hold. It works on the same terms the follower does, so nothing in here knows a language.
//
// A file is worked out on its own first (`piece`), which is only done again when its text changes. What it mentions
// can only be tied to the other files once all of them are known (`mapOf`).
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const hash = (s) => createHash('sha256').update(s).digest('hex').slice(0, 16), S = (x) => typeof x === 'string', L = Array.isArray;
const word = (x) => (S(x) ? x : x?.[0] === 'var' ? x[1] : x?.[0] === 'item' ? word(x[1]) : null), PURE = new Set(['lit', 'op', 'text', 'item']);
/** A calculation with nothing but written-down values in it. A list can be changed later, so it is not one. */
const pure = (t) => L(t) && PURE.has(t[0]) && t.slice(1).every((x) => (L(x) ? (L(x[0]) ? x.every(pure) : !x.length || pure(x)) : true));
const NAMES = { number: 'number', string: 'text', boolean: 'truth' };

/** Everything a piece of code mentions: names, `a.b` paths, members of things, and texts that could be the name of one. */
function sees(...terms) {
  const names = new Set(), paths = new Set(), parts = new Set(), way = (x) => (x[0] === 'var' ? x[1] : x[0] === 'get' && S(x[2]) && L(x[1]) ? ((w) => w && `${w}.${x[2]}`)(way(x[1])) : null);
  const go = (x) => {
    if (!L(x)) return; if (x.names) x.names.forEach((n) => names.add(n));
    switch (x[0]) {
      case 'var': case 'same': names.add(x[1]); break; case 'lit': if (S(x[1]) && x[1].length < 80) parts.add(x[1]); return;
      case 'get': case 'opt': { if (S(x[2])) parts.add(x[2]); const w = way(x); if (w) paths.add(w); break; } case 'entry': case 'field': case 'method': if (S(x[1])) parts.add(x[1]); break;
    } for (let i = 0; i < x.length; i++) go(x[i]);
  }; terms.forEach(go); return { names: [...names], paths: [...paths], parts: [...parts] };
}

export class Pieces {
  /** `R`: the reader of the language (read.js). */
  constructor(R) { this.R = R; this.know = R.know; this.lang = R.lang; }
  /** Code without its layout and comments, and with the same texts and brackets written the same way. `leave`: parts that are looked at on their own. */
  print(node, leave) {
    const out = [], plain = /^(['"])([^'"\\\n]*)\1$/;
    const go = (n) => {
      if (n.isExtra || leave?.has(`${n.startIndex}:${n.endIndex}`)) return; const kids = n.children; const t = n.text;
      if (!kids.length) return void (/^[,;]$/.test(t) || !t.trim() || out.push(plain.test(t) ? JSON.stringify(t.slice(1, -1)) : t));
      if (n.isNamed) { const m = t.length < 200 && plain.exec(t); if (m) return void out.push(JSON.stringify(m[2])); if (/^parenthesized_/.test(n.type) && n.namedChildCount === 1) return go(n.namedChildren[0]); if (this.said(n)) return; } // documentation is not behaviour
      out.push(`(${n.type}`); let gap = 0; for (const c of kids) { if (!c.isNamed && c.text === ',') { if (gap++) out.push(','); } else gap = 0; go(c); } out.push(')');
    }; go(node); return out.join(' ');
  }
  /** A statement that is nothing but a text. One that starts with `use` is an instruction to the language. */
  said(n) { const c = n.namedChildren[0]; return n.namedChildCount === 1 && /statement/.test(n.type) && n.childCount < 3 && /(^|_)string$/.test(c.type) && !c.namedChildren.some((x) => /interpolation|substitution/.test(x.type)) && !/^['"]use /.test(c.text); }
  sig(t) {
    const params = []; let named = false, rest = false; const [ps, flags] = t[0] === 'fn' || t[0] === 'def' || t[0] === 'method' ? [t[2], t[4]] : [[], {}];
    for (const p of ps) {
      const x = p[0] === 'item' ? p[1] : p; if (/^(rest|spread)$/.test(x[0]) || x.rest) { rest = named = true; continue; } if (x[0] === 'nop' || x[0] === 'only') { named ||= x[0] === 'only'; continue; }
      const type = p.type ?? x.type ?? x[1]?.type ?? 'any', n = x[0] === 'param' ? word(x[1]) : word(x); params.push({ type: named && n ? `kw ${n}: ${type}` : type, optional: x[0] === 'param' && !!x[2] });
    }
    if (rest) params.push({ type: 'any', optional: true, rest: true }); return { params, returns: t.type ?? 'any', async: !!flags?.async };
  }
  /** What an object starts with: the members its class declares with a type, and those its constructor gives it. */
  fields(members, text) {
    const out = {}, add = (n, type, v) => { if (n in out) return; const d = v?.from === undefined || !this.simple(v) ? null : text.slice(v.from, v.to); out[n] = { type: type ?? (v?.[0] === 'lit' ? this.kind(v[1]) : 'any'), ...(d === null ? {} : { default: d }) }; };
    for (const m of members) if (m.is === 'field') add(m.name, m.type, m.value); const c = members.find((m) => m.is === 'fn' && m.name === (this.know.rules?.ctor ?? 'constructor')); if (!c) return out;
    const me = word(c.fn[2][0]?.[0] === 'param' ? c.fn[2][0][1] : c.fn[2][0]), mine = (x) => x?.[0] === 'get' && S(x[2]) && (x[1][0] === 'self' || m1 && word(x[1]) === me), m1 = members.selfish;
    const set = (p, v, type) => { if (mine(p)) add(p[2], type ?? p.type, v); else if (p?.[0] === 'list') p[1].forEach((q) => set(q[0] === 'item' ? q[1] : q, null)); }, go = (x) => { if (!L(x)) return; if (x[0] === 'set' || x[0] === 'let' || x[0] === 'put') set(x[1], x[2], x.type); x.forEach(go); }; go(c.fn[3]); return out;
  }
  /** A value that can be made anew for every object by writing it down again. */
  simple(v) { return pure(v) || /^(list|map)$/.test(v[0]) && !v[1]?.length || v[0] === 'call' && !v[2]?.length && ['list', 'map'].includes(Object.values(this.know.builtins?.[word(v[1])]?.[0] ?? {})[0]?.[0]); }
  kind(x) { return x === null ? 'nothing' : this.know.kinds?.[Number.isInteger(x) || typeof x !== 'number' ? typeof x : 'broken'] ?? NAMES[typeof x] ?? 'any'; }

  /** Everything about one file that does not depend on the others. */
  piece({ id, text, term, root }) {
    const top = {}, imports = {}, units = {}, shapes = {}, count = {}, at = (t) => { let n = root.descendantForIndex(t.from, Math.max(t.from, t.to - 1)); while (n.parent && n.parent.startIndex >= t.from && n.parent.endIndex <= t.to && n.parent.type !== root.type) n = n.parent; return n; };
    const code = (t, leave) => this.print(at(t), leave), uid = (n) => `${id}#${n}`, unit = (k, kind, name, h, t, more) => { units[k] = { u: { module: id, kind, name, hash: h, ...more }, see: t }; };
    const only = (x) => (x[0] === 'do' && x[1].length === 1 ? only(x[1][0]) : x), fnOf = (x) => (x[0] === 'def' || x[0] === 'fn' || x[0] === 'method' ? x : null), wrap = (x) => (x[0] === 'deco' ? { inner: only(x[2]), by: x[1] } : { inner: x, by: [] });
    // A wrapper the language brings along, and that only says how a function is called, leaves the function itself as it was.
    const odd = (by, name) => by.some((d) => { const f = d[0] === 'item' ? d[1] : d, n = f[0] === 'var' ? f[1] : null; return !(n && /^(getter|static|class)$/.test(this.know.wraps?.[n]) || f[0] === 'get' && word(f[1]) === name); });
    const cls = (n, x, whole, by) => {
      const members = []; members.selfish = x[0] === 'classdo'; const add = (y0) => {
        const y = only(y0), { inner, by } = wrap(y), f = fnOf(inner); if (f) members.push({ is: 'fn', name: word(f[1]), fn: f, at: y0, by, set: f[4]?.setter }); else if (inner[0] === 'field') members.push(fnOf(inner[2] ?? []) ? { is: 'fn', name: inner[1], fn: inner[2], at: y0, by } : { is: 'field', name: inner[1], value: inner[2], type: inner.type, at: y0 });
        else if (y.type && word(y[1])) members.push({ is: 'field', name: word(y[1]), value: y[2], type: y.type, at: y0 });
      }; (x[0] === 'classdo' ? (x[3][0] === 'do' ? x[3][1] : [x[3]]) : x[3]).forEach(add);
      shapes[uid(n)] = { kind: 'class', module: id, fields: this.fields(members, text) }; const leave = new Set(members.map(({ at: t }) => { const k = at(t); return `${k.startIndex}:${k.endIndex}`; })), rest = [x[2], ...by, ...(x[0] === 'classdo' && x[3][0] === 'do' ? x[3][1].filter((y) => !members.some((m) => m.at === y)) : [])];
      unit(`${uid(n)}.__class__`, 'class', n, hash(code(whole, leave)), sees(...rest), { fixed: "a class's bases, decorators or class-level values changed" }); top[n] = members.some((m) => m.name === (this.know.rules?.ctor ?? 'constructor')) ? [`${uid(n)}.__class__`, `${uid(n)}.${this.know.rules?.ctor ?? 'constructor'}`] : [`${uid(n)}.__class__`];
      for (const m of members) if (m.is === 'fn') { let k = `${uid(n)}.${m.name}`; while (k in units) k += "'"; unit(k, 'method', m.name, hash(code(m.at)), sees(m.fn, ...m.by), { cls: n, sig: this.sig(m.fn), ...(odd(m.by, m.name) ? { decorated: true } : {}) }); } // the same name twice: a pair that reads and stores
    };
    const statement = (x0) => {
      const whole = x0, { inner, by } = wrap(only(x0[0] === 'export' ? x0[1] : x0)), x = only(inner), n = word(x[1]); if (x[0] === 'nop' && x.length === 1 || x[0] === 'lit') return;
      if (x[0] === 'import') { for (const l of x[1]) imports[l.as] = [l.from, l.name]; return; } if (x[0] === 'class' || x[0] === 'classdo') return cls(n, x, whole, by);
      const f = x[0] === 'def' ? x : /^(let|set)$/.test(x[0]) && n && x[2]?.[0] === 'fn' ? x[2] : null; if (f) { top[n] = [uid(n)]; return unit(uid(n), 'function', n, hash(code(whole)), sees(f, ...by), { sig: this.sig(f), ...(by.length ? { decorated: true } : {}) }); }
      if (/^(let|set)$/.test(x[0]) && !this.reaches(x[1])) { const l = names(x[1]), fixed = pure(x[2]), is = fixed && l.every((n) => n === n.toUpperCase()) ? 'value' : 'state'; for (const n of l) { if (top[n]) continue; top[n] = [uid(n)]; unit(uid(n), is, n, hash(code(whole)), sees(x), { pure: fixed, mutable: true }); } if (l.length) return; }
      if (x[0] === 'when' && this.lang.main && JSON.stringify(x[1]) === JSON.stringify(this.lang.main)) return; // only runs when the file itself is started
      const h = hash(code(whole)), i = count[h] = (count[h] ?? 0) + 1, k = `${id}!${h}~${i}`; if (x[0] === 'unknown') for (const n of x.names ?? []) top[n] ??= [k]; unit(k, 'effect', undefined, h, sees(x), { text: text.slice(whole.from, whole.to).split('\n')[0].slice(0, 90) });
    }; const body = term[0] === 'block' ? term[1] : term; (body[0] === 'do' ? body[1] : [body]).forEach(statement); return { id, top, imports, units, shapes };
  }
  /** Does this store into something that is already there? */
  reaches(p) { return L(p) && (/^(get|at|at1)$/.test(p[0]) || p[0] === 'list' && p[1].some((q) => this.reaches(q[0] === 'item' ? q[1] : q))); }
}
const names = (p) => { const w = word(p); return w ? [w] : L(p) ? p.slice(1).flatMap((x) => (L(x) ? (L(x[0]) ? x.flatMap(names) : names(x)) : [])) : []; };

/** Ties the files together. `find(from, id)` says which file an import means. */
export function mapOf(pieces, find) {
  const by = new Map(pieces.map((p) => [p.id, p])), owners = new Map(), methods = new Map(), units = {}, shapes = {}, put = (m, k, v) => { let s = m.get(k); if (!s) m.set(k, s = []); s.push(v); };
  for (const p of pieces) { for (const [k, s] of Object.entries(p.shapes)) { shapes[k] = s; for (const f in s.fields) put(owners, f, k); } for (const [k, { u }] of Object.entries(p.units)) if (u.kind === 'method') put(methods, u.name, k); }
  for (const p of pieces) {
    const own = Object.fromEntries(Object.entries(p.imports).map(([as, [from, name]]) => { const m = find(from, p.id), sub = name !== '*' && find(`${from}.${name}`, p.id); return [as, name === '*' ? { mod: m } : by.get(m)?.top[name] ? { units: by.get(m).top[name] } : { mod: sub }]; }));
    for (const [k, { u, see }] of Object.entries(p.units)) {
      const uses = new Set(), touch = new Map(); for (const n of see.names) for (const x of p.top[n] ?? own[n]?.units ?? []) uses.add(x);
      for (const w of see.paths) { const [a, ...l] = w.split('.'); if (own[a]?.mod) for (const x of by.get(own[a].mod)?.top[l[0]] ?? []) uses.add(x); else if (own[a] && !own[a].units) { /* `import a.b` is used as `a.b.name` */ const from = p.imports[a][0]; for (let i = l.length - 1; i > 0; i--) { const m = by.get(find([from, ...l.slice(0, i)].join('.'), p.id)); if (m) { for (const x of m.top[l[i]] ?? []) uses.add(x); break; } } } }
      // Without types, any object with a member of that name might be meant.
      for (const n of see.parts) { for (const s of owners.get(n) ?? []) put(touch, s, n); for (const x of methods.get(n) ?? []) uses.add(x); } if (whole(see, p.whole)) for (const l of owners.values()) for (const s of l) put(touch, s, '*');
      uses.delete(k); const l = [...uses].sort(); units[k] = { ...u, ...(u.kind === 'function' || u.kind === 'method' ? { hash: hash(u.hash + l) } : {}), uses: l, shapes: Object.fromEntries([...touch].map(([s, f]) => [s, [...new Set(f)].sort()])) };
    }
  } return { modules: Object.fromEntries(pieces.map((p) => [p.id, 1])), units, shapes };
}
const whole = (see, l) => l?.some((n) => see.names.includes(n) || see.parts.includes(n));

/** The files of a project, named by where they are: `shop/items.py` is `shop.items`, and a file that stands for its folder has the name of the folder. */
export function filesOf(dir, lang) {
  const out = [], go = (d, l) => { for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) { if (/^\.|^(__pycache__|node_modules|releases)$/.test(e.name)) continue; const p = path.join(d, e.name), x = path.extname(e.name); if (e.isDirectory()) go(p, [...l, e.name]); else if (lang.files.includes(x)) { const n = e.name.slice(0, -x.length), here = n === lang.index && l.length; out.push({ id: (here ? l : [...l, n]).join('.'), file: p, folder: !!here }); } } }; go(dir, []); return out;
}
/** Which file an import means: a path from here (`./a`, `../a`, `.a`), or a name from the top. */
export function finder(files) {
  const all = new Map(files.map((f) => [f.id, f])); return (from, at) => {
    if (!S(from)) return null; const up = all.get(at)?.folder ? at.split('.') : at.split('.').slice(0, -1); let m = from.match(/^\.\.?\//); if (m) { const l = [...up]; for (const x of from.replace(/\.\w+$/, '').split('/')) if (x === '..') l.pop(); else if (x !== '.') l.push(x); const k = l.join('.'); return all.has(k) ? k : null; }
    m = from.match(/^(\.+)(.*)$/); const k = m ? [...up.slice(0, up.length - m[1].length + 1), ...(m[2] ? [m[2]] : [])].join('.') : from.replace(/\//g, '.'); return all.has(k) ? k : null;
  };
}
