// Writes the program that is shipped, and the small piece that turns one running version into the next. Every function asks in one place whether there
// is a newer version of itself. So nothing that holds on to a function has to know, and no object and no value has to move.
import { inside, key } from './scope.js';

/** Stands for a place that is in no function of the running program. */
const NONE = { none: true };
/** @param {{info: any, raw: any[]}} d what languages/js/build.js knows of a program */
export function images(d, role) {
  const { info } = d, { prog } = info.roles.find((r) => r.role === role), { text: src, top } = prog, slots = new Map(), at = info.nameOf, short = (v) => info.vars.get(v).slice(role.length + 1);
  const root = new Set(info.units.filter((u) => u.root).map((u) => u.unit)), str = JSON.stringify;
  const slot = (u) => { const n = at.get(u); let s = slots.get(n); if (!s) slots.set(n, s = '$' + slots.size); return s; };
  // `here` is the function whose new version is being written, or null for the whole program. Variables from outside of it are reached through what the running one gives.
  const mine = (v, here) => !here || (here === NONE ? v.unit !== top : within(v.unit, here));
  const within = (u, here) => { for (let x = u; x; x = x.up) if (x === here) return true; return false; };
  const name = (v, here) => info.inline.has(v) && here ? `(${src.slice(info.inline.get(v).start, info.inline.get(v).end)})` : mine(v, here) ? v.name : v.outer ? `$g[${str(short(v))}]` : `$e[${str(short(v))}]`;
  const kids = (n, here, from = n.start, to = n.end) => { let out = '', p = from; for (const x of [...inside(n)].sort((a, b) => a.start - b.start)) { if (x.start < p || x.end > to) continue; out += src.slice(p, x.start) + gen(x, here); p = x.end; } return out + src.slice(p, to); };
  function gen(n, here) {
    if (n.unit && n.unit !== top) return fn(n, here);
    switch (n.type) {
      case 'Identifier': return n.ref ? name(n.ref, here) : n.name === 'midair' ? '$m' : n.name;
      case 'Property': if (n.shorthand) { const v = gen(n.value, here); return v === src.slice(n.start, n.end) ? v : `${n.key.name}: ${v}`; } return n.method || n.kind !== 'init' ? method(n, here) : kids(n, here);
      case 'MethodDefinition': return method(n, here);
      case 'AwaitExpression': return `$m.on($t, await $m.off($t, ${gen(n.argument, here)}))`;
      case 'CatchClause': { const u = unitOf(n); if (!u?.async) break; return `catch ${n.param ? `(${gen(n.param, here)}) ` : ''}{ $m.up($t); ${kids(n.body, here, n.body.start + 1)}`; }
      case 'TryStatement': { const u = unitOf(n); if (!u?.async || !n.finalizer) break; return `try ${gen(n.block, here)} ${n.handler ? gen(n.handler, here) : ''} finally { $m.up($t); ${kids(n.finalizer, here, n.finalizer.start + 1)}`; }
      case 'CallExpression': { const c = n.callee; if (n.later && c.type === 'MemberExpression' && !n.optional && !c.optional) return `$m.then(${gen(c.object, here)}, ${str(key(c))}, [${n.arguments.map((a) => gen(a, here)).join(', ')}])`; if (here && c.type === 'Identifier' && c.ref && !mine(c.ref, here)) return `(0, ${gen(c, here)})${kids(n, here, c.end)}`; break; }
      case 'TaggedTemplateExpression': if (here && n.tag.type === 'Identifier' && n.tag.ref && !mine(n.tag.ref, here)) return `(0, ${gen(n.tag, here)})${gen(n.quasi, here)}`; break;
      case 'ClassDeclaration': if (here && n.id) return kids({ ...n, id: null }, here, n.start); break;
    }
    return kids(n, here);
  }
  const unitOf = (n) => { while (n && !n.unit) n = n.parent; return n && n.unit !== top ? n.unit : null; };
  const given = (u, here) => { const l = [...u.holds].filter((v) => !v.outer && !info.inline.has(v)); return l.length ? `{ ${l.map((v) => `get ${str(short(v))}() { return ${name(v, here)}; }${v.kind === 'const' || v.kind === 'class' || v.kind === 'self' ? '' : `, set ${str(short(v))}($v) { ${name(v, here)} = $v; }`}`).join(', ')} }` : 'null'; };
  /** A part that shows something says so each time, and is asked again when there is a new version. */
  const inner = (u, here) => { const b = u.node.body; return (info.shows.has(u) ? '$m.look(); ' : '') + (b.type === 'BlockStatement' ? kids(b, here, b.start + 1, b.end - 1) : `return (${gen(b, here)});`); };
  /** The parameters as they are written, for a function that is never replaced from inside, or as a list that can be handed on. */
  const plain = (u) => u.node.params.every((p) => p.type === 'Identifier');
  const parameters = (u, here) => { const ps = u.node.params; return ps.length ? kids({ ...u.node, body: null, id: null, params: ps }, here, ps[0].start, ps.at(-1).end) : ''; };
  const body = (u, here) => u.async ? `const $t = $m.in(${slot(u)}); try { ${inner(u, here)} } finally { $m.end($t); }` : inner(u, here);
  /** What stands between the brackets and braces of a function that can be replaced. */
  const wrapped = (u, here) => {
    if (u.fixed) return [parameters(u, here), root.has(u) && !u.generator ? `const $j = $m.begin(${slot(u)}); try { ${inner(u, here)} } finally { $m.done($j); }` : body(u, here)];
    if (root.has(u) && u.late && !u.fixed) { const [p, b] = inside_(u, here); return [p, `return $m.gate(${slot(u)}, ${u.async ? 'async ' : ''}() => { ${b} });`]; }
    return inside_(u, here);
  };
  const inside_ = (u, here) => {
    const s = slot(u), direct = !u.arrow && plain(u), lead = []; if (!direct) for (const p of u.node.params) { if (p.type === 'AssignmentPattern' || p.type === 'RestElement') break; lead.push('$' + lead.length + 'a'); }
    const params = direct ? parameters(u, here) : [...lead, '...$r'].join(', '), all = direct ? 'arguments' : lead.length ? `[${lead.join(', ')}, ...$r]` : '$r', own = direct || !u.node.params.length ? '' : `var [${parameters(u, here)}] = ${all}; `;
    const turn = `if (${s}.f) return ${s}.f.call(this, ${given(u, here)}).apply(this, ${all}); `;
    if (u.async) return [params, `const $t = $m.in(${s}); try { ${turn}${own}${inner(u, here)} } finally { $m.end($t); }`];
    return [params, root.has(u) ? `const $j = $m.begin(${s}); try { ${turn}${own}${inner(u, here)} } finally { $m.done($j); }` : `if ($m.j === null) $m.odd(${s}); ${turn}${own}${inner(u, here)}`];
  };
  const fn = (n, here) => { const u = n.unit, [p, b] = wrapped(u, here); return u.arrow ? `(${u.async ? 'async ' : ''}(${p}) => { ${b} })` : `${u.async ? 'async ' : ''}function${u.generator ? '*' : ''} ${n.id?.name ?? ''}(${p}) { ${b} }`; };
  const method = (n, here) => { const u = n.value.unit, [p, b] = wrapped(u, here), k = n.computed ? `[${gen(n.key, here)}]` : src.slice(n.key.start, n.key.end); return `${n.static ? 'static ' : ''}${u.async ? 'async ' : ''}${n.kind === 'get' || n.kind === 'set' ? n.kind + ' ' : ''}${u.generator ? '*' : ''}${k}(${p}) { ${b} }`; };
  const slotLines = () => [...slots].map(([n, s]) => `const ${s} = $m.slot(${str(n)});`).join('\n');

  /** The whole program, for a start from the beginning. */
  const image = () => {
    slots.clear(); const imports = prog.ast.body.filter((n) => n.type === 'ImportDeclaration'), rest = prog.ast.body.filter((n) => n.type !== 'ImportDeclaration');
    if (top.fixed) throw new Error(`midair: ${prog.file}: the program ${top.fixed}, which is not supported`);
    const code = rest.map((n) => gen(n, null)).join('\n'), vars = top.vars.filter((v) => v.outer && !info.inline.has(v));
    const libraries = role === 'window' ? [...info.libraries.keys()].sort() : [];
    return `${[...imports.map((n) => src.slice(n.start, n.end)), ...libraries.map((l, i) => `import * as $l${i} from ${str(l)};`)].join('\n')}\nconst $m = globalThis[Symbol.for('midair')], $g = $m.g;\n${libraries.map((l, i) => `$m.libraries.set(${str(l)}, $l${i});\n`).join('')}${slotLines()}\n$m.define({ ${vars.map((v) => `get ${str(short(v))}() { return ${v.name}; }${v.kind === 'const' || v.kind === 'import' || v.kind === 'class' ? '' : `, set ${str(short(v))}($v) { ${v.name} = $v; }`}`).join(',\n  ')} });\n${info.fields ? '$m.fields();\n' : ''}$m.start();\n${code}\n$m.started();\n`;
  };
  /** What turns a running version into this one. It is a script and not a module, because a module stays in memory for as long as the program runs: `swaps` and `runs` come from the plan, `old` has the names of every part of the version that runs, and `more` are methods that a class does not have yet. */
  const patch = (swaps, runs, old, more = []) => {
    slots.clear(); const put = [], news = [], want = new Set(swaps);
    for (const { unit: u, name: n } of info.units) { if (u.role !== role || !want.has(n)) continue;
      if (old.has(n)) { if (u.fixed) throw new Error(`midair: ${n} cannot be replaced`); const fnText = u.arrow ? `(${u.async ? 'async ' : ''}(${parameters(u, u)}) => { ${body(u, u)} })` : `${u.async ? 'async ' : ''}function ${u.node.id?.name ?? ''}(${parameters(u, u)}) { ${body(u, u)} }`; put.push(`${slot(u)}.f = function ($e) { return ${fnText}; };`); }
      else if (u.up === top && u.node.type === 'FunctionDeclaration') news.push(`$m.add(${str(short(u.node.id.ref))}, ${fn(u.node, u)});`); }
    if (role === 'window') for (const v of top.vars) if (v.kind === 'import' && info.libraries.has(v.decl.parent.source.value) && !old.has(info.vars.get(v))) { const d = v.decl, from = `$m.libraries.get(${str(d.parent.source.value)})`; news.push(`$m.add(${str(short(v))}, ${d.type === 'ImportNamespaceSpecifier' ? from : `${from}[${str(d.type === 'ImportDefaultSpecifier' ? 'default' : d.imported.name ?? d.imported.value)}]`});`); }
    for (const n of prog.ast.body) { if (n.type === 'ClassDeclaration' && !old.has(`${role}:${n.id.name}@class`)) news.push(`$m.add(${str(short(n.id.ref))}, ${gen(n, NONE)});`);
      if (!runs.includes(at.get(n))) continue; if (n.type === 'ImportDeclaration') { const from = `process.getBuiltinModule(${str(n.source.value)})`; for (const v of top.vars) if (n.specifiers.includes(v.decl)) { const d = v.decl, what = d.imported?.name ?? d.imported?.value ?? 'default'; news.push(`$m.add(${str(short(v))}, ${d.type === 'ImportNamespaceSpecifier' ? `{ __proto__: null, ...${from}, default: ${from} }` : what === 'default' ? from : `${from}[${str(what)}]`});`); } } else for (const x of n.declarations) news.push(`$m.add(${str(short(x.id.ref))}, ${x.init ? gen(x.init, NONE) : 'undefined'});`); }
    for (const m of more) { const c = m.parent.parent; news.push(`{ const c = class { ${method(m, NONE)} }; Object.defineProperty(${name(c.id.ref, NONE)}${m.static ? '' : '.prototype'}, ${str(m.key.name ?? String(m.key.value))}, { ...Object.getOwnPropertyDescriptor(c${m.static ? '' : '.prototype'}, ${str(m.key.name ?? String(m.key.value))}), configurable: true }); }`); }
    return `(() => { 'use strict';\nconst $m = globalThis[Symbol.for('midair')], $g = $m.g;\n${slotLines()}\n$m.ready(${str(d.raw[2])}, () => {\n${[...put, ...news].join('\n')}\n});\n})();\n`;
  };
  return { image, patch };
}
