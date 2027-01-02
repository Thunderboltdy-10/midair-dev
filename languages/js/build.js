// From a built file for Node to what is released: the program for the core, the code that is installed, and the small pieces that turn one version into the next.
import fs from 'node:fs'; import path from 'node:path';
import { link } from '../link.js'; import { program } from './program.js'; import { loadCore } from '../../js/load-node.js'; import { images } from '../../js/build/image.js'; import { pure } from '../../js/build/map.js';
/** What is made by the library of the language. It is the same in every version. */
const OWN = /^(array|map|set|object|promise|error|data)\b/;

/** @param {string} file the built file, with everything in it that is not a library of its own @param {string} app */
export function build(file, app, role = 'server') {
  const text = fs.readFileSync(file, 'utf8'), name = path.basename(file), p = program({ text, file: name, role }), core = loadCore(), [, raw] = core.ask(10, link(p, { app, build: '' })), roots = new Set(raw[5].filter((x) => x[2] === 0 && x[4] & 1).map((x) => x[0])), { prog } = p, { top } = prog;
  // What js/build/image.js has to know of a program.
  const nameOf = new Map([[top, role + ':']]), vars = new Map([...p.names].map(([v, n]) => [v, `${role}:${n}`])), units = []; let odd = 0; top.role = role;
  for (const u of prog.units) { if (u === top) continue; u.role = role; u.prog = prog; const f = p.units.get(u), n = f ? `${role}:${f.id}()` : `${role}:?${odd++}`; nameOf.set(u, n); units.push({ unit: u, name: n, root: roots.has(n) }); }
  for (const u of prog.units) for (const v of u.vars) { if (v.scope === top.scope) { v.outer = true; if (!vars.has(v)) vars.set(v, `${role}:${v.name}`); } } // what is imported is no variable
  for (const s of prog.ast.body) nameOf.set(s, `${role}:${s.start}`); nameLocals(prog, vars, nameOf, role);
  const info = { roles: [{ role, prog }], nameOf, vars, inline: new Map(), libraries: new Map(), shows: new Set(), units }, image = images({ info, raw }, role), code = image.image(), known = (t) => new Set([...t.matchAll(/^(?:\$m\.define\(\{|) *get ("[^"]+")\(\)/gm)].map((m) => JSON.parse(m[1])));
  const step = (plan, old) => {
    const was = known(old.files.find((f) => f.role === role).bytes().toString()), names = new Set(old.names), runs = [], more = [], cells = plan.cells.filter((n) => n.startsWith(role + ':')).map((n) => n.slice(role.length + 1)), cannot = (n, why) => { throw new Error(`${n} ${why}`); };
    for (const s of prog.ast.body) {
      if (s.type === 'ClassDeclaration' && was.has(s.id.name)) names.add(`${role}:${s.id.name}@class`);
      if (s.type === 'ImportDeclaration' && s.specifiers.some((x) => !was.has(x.local.name))) { if (!/^node:/.test(s.source.value)) cannot(s.source.value, 'is not loaded yet'); runs.push(nameOf.get(s)); }
      if (s.type === 'VariableDeclaration') { const fresh = s.declarations.filter((d) => d.id.type !== 'Identifier' || !was.has(d.id.name)); if (!fresh.length) continue; for (const d of fresh) if (d.id.type !== 'Identifier' || !pure(d.init)) cannot(text.slice(d.id.start, d.id.end), 'is not a plain value'); if (fresh.length < s.declarations.length) cannot(fresh[0].id.name, 'is next to others that are there already'); runs.push(nameOf.get(s)); }
    }
    for (const n of plan.runs) if (n.startsWith(role + ':') && !OWN.test(n.slice(role.length + 1))) cannot(n, 'would have to run');
    for (const n of cells) {
      if (OWN.test(n) || p.names && [...p.names.values()].includes(n) || n.includes('.{')) continue; const m = n.match(/^\(program\)\/(class )?([^>/]+)>[^.]*\.(.+)$/); if (!n.startsWith('(program)/')) continue; // something that running code makes
      const s = m && prog.ast.body.find((s) => s.type === 'ClassDeclaration' && s.id.name === m[2]), fresh = (v) => v && !was.has(v); if (s && fresh(m[2]) || !s && m && fresh(n.match(/>([^.]+)\./)?.[1])) continue; if (!s) cannot(n, 'cannot be put in place');
      const k = m[3].match(/^(?:(get|set) )?\[?(.+)$/), x = s.body.body.find((x) => x.type === 'MethodDefinition' && !x.computed && !!x.static === !!m[1] && (x.key.name ?? x.key.value) === k[2] && (k[1] ? x.kind === k[1] : x.kind === 'method')); if (!x || x.value.unit.fixed) cannot(n, 'cannot be put in place'); if (!more.includes(x)) more.push(x);
    }
    return [{ role, bytes: image.patch(plan.swaps, runs, names, more) }];
  };
  return { raw, files: [{ role, name: name.replace(/\.[cm]?js$/, '') + '.js', bytes: code }], step };
}
/** Names for variables inside of functions, which a new version of a function asks the running one for. */
function nameLocals(prog, vars, nameOf, role) { for (const u of prog.units) { const seen = new Map(), at = u.up ? nameOf.get(u).slice(role.length + 1).replace(/\(\)$/, '') : ''; for (const v of u.vars) { if (vars.has(v)) continue; const k = (seen.get(v.name) ?? 0) + 1; seen.set(v.name, k); vars.set(v, `${role}:${at}.${v.name}${k > 1 ? '#' + k : ''}`); } } }
