// What a library does, from what its own language publishes about it: the signature of a function says what it is given, what it calls, and what comes back. This is the same for every language. Only who
// writes the signatures down in this short form is not. No table uses it yet (docs/languages.md, "Where tables will come from").
//
//   map     (list(E),{E:U})list(U)          .            a plain value, such as a number
//   push    (!list(E),E*)0                  E            something of which the function knows nothing, so that it can only come from where the same name is
//   fetch   (list(E),.,T)E|T                list(E)      something of this class of the library with this in it
//   sort_by (list(E),{E:.})list(E)          {A,B:R}      a function: what it is given, and what it gives back
//                                           0, 1         the thing itself that was given in this place
//                                           ?            anything; ! in front of something that is changed; * after what can come many times
//
// A name such as E is what makes this more than a guess: who knows nothing of a thing cannot make one. Whatever a signature leaves open is taken to happen: what is given can be put into everything that
// is changed and could hold it, functions are called as often as somebody likes, and every answer depends on everything.

/** @param {string} s */
export function parse(s) {
  let i = 0; const eat = (c) => { if (s[i] !== c) throw new Error(`midair: no signature ${s} at ${i}`); i++; }, list = (end) => { const l = []; while (s[i] !== end) { l.push(type()); if (s[i] === ',') i++; else if (s[i] !== end) throw new Error(`midair: no signature ${s} at ${i}`); } i++; return l; };
  const one = () => {
    if (s[i] === '!') { i++; return { ...one(), changes: true }; } if (s[i] === '.') { i++; return { plain: true }; } if (s[i] === '?') { i++; return { name: '?' }; }
    if (s[i] === '{') { i++; const given = list(':'); const back = type(); eat('}'); return { given, back }; }
    const m = /^[A-Za-z_0-9]+/.exec(s.slice(i)); if (!m) throw new Error(`midair: no signature ${s} at ${i}`); i += m[0].length; if (/^\d+$/.test(m[0])) return { at: +m[0] }; if (s[i] === '(') { i++; return { of: m[0], has: list(')') }; } return { name: m[0] };
  };
  const type = () => { const l = [one()]; while (s[i] === '|') { i++; l.push(one()); } const t = l.length > 1 ? { any: l } : l[0]; if (s[i] === '*') { i++; return { ...t, many: true }; } return t; };
  eat('('); const params = list(')'), back = type(); if (i < s.length) throw new Error(`midair: no signature ${s} at ${i}`); return { params, back };
}

/** The steps of it, for a function with n parameters. What it is called with besides is what comes many times. @param {string} text @param {number} n @param {string} t */
export function steps(text, n, t) {
  const { params, back } = parse(text), code = [], vars = new Map(), fns = []; let top = n; const reg = () => top++, put = (...s) => code.push(s), at = (i) => params[i] ?? (params.at(-1)?.many ? params.at(-1) : null);
  const names = new Set(), all = (x) => { if (!x) return; if (x.name) names.add(x.name); for (const y of [...x.has ?? [], ...x.given ?? [], ...x.any ?? [], x.back]) all(y); }; params.forEach(all); all(back);
  const seen = reg(); put('work', seen, t, ...Array.from({ length: n }, (_, i) => i)); for (const v of names) { const r = reg(); vars.set(v, r); put('const', r, 'nothing'); }
  const add = (v, r) => put('mix', vars.get(v), t, vars.get(v), r);
  /** What comes in with something: who has which name, and which functions there are. */
  const into = (x, r, deep = 0) => {
    if (x.name) { add(x.name, r); if (x.name === '?' && deep === 0) fns.push([r, null]); } else if (x.any) for (const y of x.any) into(y, r, deep); else if (x.given) fns.push([r, x]);
    else if (x.of && x.has.length) { const y = reg(); put('take', y, r, seen); for (const z of x.has) into(z, y, deep + 1); }
  };
  /** Something like that, of what there is. */
  const make = (x) => {
    if (x.plain || x.given) { const r = reg(); put('work', r, t, seen); return r; } if (x.at !== undefined) return x.at; if (x.name) { if (x.name !== '?') return vars.get(x.name); const r = reg(); put('mix', r, t, seen, ...Array.from({ length: n }, (_, i) => i), ...vars.values()); return r; }
    if (x.any) { const l = x.any.map(make), r = reg(); put('mix', r, t, ...l); return r; } const o = reg(), c = reg(); put('make', o, x.of); put('read', c, x.of); put('put', o, '^', c); for (const y of x.has) { const r = make(y); put('fill', o, seen, r); } return o;
  };
  const again = code.length; for (let i = 0; i < n; i++) if (at(i)) into(at(i), i);
  // What everything in it says of itself: whether it is the same as another one, what comes first, and its text.
  for (const r of vars.values()) for (const [m, ...a] of [['equals/1', r], ['compareTo/1', r], ['hashCode/0'], ['toString/0']]) { const d = reg(); put('send', d, r, m, ...a); put('work', seen, t, seen, d); }
  for (const [f, x] of fns) { const d = reg(); if (x) { put('apply', d, f, ...x.given.map(make)); into(x.back, d, 1); } else { const r = make({ name: '?' }); put('apply', d, f, r, r, r); add('?', d); } put('work', seen, t, seen, d); }
  for (let i = 0; i < n; i++) for (const x of at(i)?.any ?? [at(i)]) if (x?.changes) { if (x.of && x.has.length) for (const y of x.has) put('fill', i, seen, make(y)); else put('fill', i, seen, seen); }
  const more = reg(); put('test', more, 'more', seen); put('branch', more, again); put('ret', make(back)); return code;
}
