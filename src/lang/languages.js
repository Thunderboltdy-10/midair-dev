// What midair has to be told about a language: where its grammar is, how to run it, and how to write five plain things.
// Everything else (what its signs, statements and built-in functions do) is found out by trying: see learn.js.
const indent = (c) => c.replace(/^/gm, '  ');
const bare = (n) => n.text.replace(/^['"]|['"]$/g, ''), named = (n, t) => n.namedChildren.filter((c) => c.type === t), field = (n, f) => n.childForFieldName(f);
/** How files take things from each other cannot be tried inside one small program, so it is written down: what is imported as what, and what is given away. */
const files = {
  python(n) {
    const link = (c, from) => { const as = field(c, 'alias'), x = as ? field(c, 'name') : c; return from === null ? { from: x.text, name: '*', as: as?.text ?? x.text.split('.')[0] } : { from, name: x.text, as: as?.text ?? x.text }; };
    if (n.type === 'import_statement') return ['import', n.namedChildren.map((c) => link(c, null))]; if (n.type === 'import_from_statement') { const m = field(n, 'module_name'); return ['import', n.namedChildren.filter((c) => c.id !== m.id && c.type !== 'wildcard_import').map((c) => link(c, m.text))]; }
  },
  javascript(n, term) {
    if (n.type === 'import_statement') { const from = bare(field(n, 'source')), out = []; for (const c of named(n, 'import_clause')[0]?.namedChildren ?? []) { if (c.type === 'identifier') out.push({ from, name: 'default', as: c.text }); else if (c.type === 'namespace_import') out.push({ from, name: '*', as: c.namedChildren[0].text }); else for (const s of named(c, 'import_specifier')) out.push({ from, name: field(s, 'name').text, as: (field(s, 'alias') ?? field(s, 'name')).text }); } return ['import', out]; }
    if (n.type !== 'export_statement') return; const d = field(n, 'declaration'), v = field(n, 'value'), names = []; if (v) return ['export', ['let', ['var', 'default'], term('e', v)], [['default', 'default']]];
    if (d) { const own = field(d, 'name'); if (own) names.push([/\bdefault\b/.test(n.text.slice(0, 16)) ? 'default' : own.text, own.text]); for (const x of named(d, 'variable_declarator')) { const p = field(x, 'name'); if (p.type === 'identifier') names.push([p.text, p.text]); } return ['export', term('s', d), names]; }
    const src = field(n, 'source'), l = named(n, 'export_clause').flatMap((c) => named(c, 'export_specifier')).map((s) => [(field(s, 'alias') ?? field(s, 'name')).text, field(s, 'name').text]); return src ? ['export', ['import', l.map(([as, name]) => ({ from: bare(src), name, as }))], l.map(([as]) => [as, as])] : ['export', ['nop'], l];
  },
};
export const LANGUAGES = {
  python: { files: ['.py'], modules: files.python, grammar: { own: 'python' }, run: [process.env.PYTHON ?? 'python', ['-I', '-S', 'python.py']],
    // Ways a wrapper can change what it wraps, as small programs: `d` is the wrapper as it was written.
    wraps: { use: (l) => (l.name === '*' ? `import ${l.from}${l.as === l.from.split('.')[0] ? '' : ` as ${l.as}`}` : `from ${l.from} import ${l.name} as ${l.as}`), tries: { fields: [(d) => `@${d}\nclass q1:\n  b: int\n  a: int\nq2 = q1(5, 6)\nq0 = [q2.b, q2.a]`, [5, 6]], getter: [(d) => `class q1:\n  @${d}\n  def k(self): return 4\nq0 = q1().k`, 4], static: [(d) => `class q1:\n  @${d}\n  def k(x): return x\nq0 = q1().k(5)`, 5], same: [(d) => `class q1:\n  @${d}\n  def k(self, x): return x\nq0 = q1().k(5)`, 5], same2: [(d) => `@${d}\nclass q1:\n  def __init__(self, x): self.v = x\nq0 = q1(5).v`, 5] } },
    value: (c) => `q0 = (${c})`, store: (c, v) => `${c} = ${v}`, inside: (c) => `def h_():\n${indent(c)}\nq0 = h_()`, later: (c) => `async def h_():\n${indent(c)}\n  return q0\nq0 = h_()`, within: (c) => `def h_():\n${indent(c)}\n  return q0\nq0 = h_()`, loop: (c) => `for q9 in l:\n  p(8, q9)\n${indent(c)}\n  p(7, q9)` },
  javascript: { modules: files.javascript, files: ['.js', '.mjs', '.cjs', '.jsx'], grammar: { own: 'javascript' }, run: [process.execPath, ['--permission', '--allow-fs-read=*', 'javascript.mjs']],
    make: (c, x) => `new ${c}(${x})`, value: (c) => `q0 = (${c})`, store: (c, v) => `(${c} = ${v});`, self: (c) => `q0 = ({ k: 4, w_() { return (${c}); } }).w_()`, inside: (c) => `q0 = (function () {\n${c}\n})()`, yields: true, within: (c) => `q0 = (function* () {\nlet q0;\n${c}\nyield q0;\n})()`, later: (c) => `q0 = (async function () {\nlet q0;\n${c}\nreturn q0;\n})()`, loop: (c) => `for (const q9 of l) {\n p(8, q9);\n${c}\n p(7, q9);\n}` },
};
