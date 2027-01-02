// From a built file for Node to what is released: the program for the core, the code that is installed, and the small pieces that turn one version into the next.
import fs from 'node:fs'; import path from 'node:path';
import { link } from '../link.js'; import { programs } from './program.js'; import { loadCore } from '../../js/load-node.js'; import { images } from '../../js/build/image.js';
/** What is made by the library of the language. It is the same in every version. */
const OWN = /(^|\.~)(array|map|set|object|promise|error|data)\./;

const literal = (n) => n && (n.type === 'Literal' && !n.regex || n.type === 'UnaryExpression' && ['-', '+', '!', 'void'].includes(n.operator) && literal(n.argument) || n.type === 'TemplateLiteral' && !n.expressions.length);
/** Makes something, and can neither notice nor change anything else. */
const pure = (n) => !n || literal(n) || n.type === 'ArrowFunctionExpression' || n.type === 'FunctionExpression' || n.type === 'ArrayExpression' && n.elements.every(pure) || n.type === 'ObjectExpression' && n.properties.every((p) => p.type === 'Property' && !p.computed && pure(p.value))
  || n.type === 'Literal' || n.type === 'NewExpression' && n.callee.type === 'Identifier' && !n.callee.ref && /^(Map|Set|WeakMap|WeakSet)$/.test(n.callee.name) && !n.arguments.length || n.type === 'NewExpression' && n.callee.type === 'MemberExpression' && n.callee.object.name === 'Intl' && !n.callee.object.ref && n.arguments.every(pure)
  || n.type === 'ClassExpression' && !n.superClass && n.body.body.every((m) => m.type !== 'StaticBlock' && !m.static && !m.computed);

/** @param {string} file the built file of a server, with everything in it that is not a library of its own @param {string} app */
export function build(file, app, role = 'server') { const name = path.basename(file).replace(/\.[cm]?js$/, '') + '.js'; return builds({ app, files: [{ role, name, text: fs.readFileSync(file, 'utf8') }] }); }

/**
 * All processes of an application.
 * @param {{app: string, files: {role: string, name: string, text: string, html?: string}[], assets?: {role: string, name: string, digest: string}[], others?: string[], libraries?: Map<string, {names: Record<string, string>, model: string}>}} o `libraries` are those that a window uses and that are described, each by the name of its file. `assets` are files that are only there, and never
 *   change while the application runs. `others` are scripts next to them, of which nobody knows what they do.
 */
export function builds({ app, files, assets = [], others = [], libraries }) {
  files = files.map((f) => f.role === 'window' && libraries ? { ...f, libraries } : f); const all = programs(files), core = loadCore(), [, raw, entered] = core.ask(10, link(all, { app, build: '' }));
  for (const [i, p] of all.parts.entries()) if (p.role === 'window') raw[5].push([p.role + ':fields', i, 2, p.fields ? 'watched' : 'any', 4, [], [], [], []]);
  // What a library keeps for a function is found again by its order, so a function that is there already has to ask for the same things in the same order.
  for (const [i, p] of all.parts.entries()) for (const [id, l] of p.keeps) raw[5].push([`${p.role}:${id}() keeps`, i, 2, l.join(), 4, [], [], [], []]);
  for (const a of assets) raw[5].push([`${a.role}:file ${a.name}`, raw[3].map(String).indexOf(a.role), 2, a.digest, 4, [], [], [], []]); for (const n of others) raw[5].push([`${files[0].role}:script ${n}`, 0, 0, 'script', 7, [], [], [], []]);
  const made = all.parts.map((p, i) => process_(p, files[i], raw, entered, files.length > 1));
  return { raw, files: made.map((m, i) => ({ role: files[i].role, name: files[i].name, bytes: m.code })), step: (plan, old) => made.map((m, i) => ({ role: files[i].role, bytes: m.step(plan, old) })) };
}
function process_(p, { role, name: file, text }, raw, entered, several) {
  const roots = new Set([...raw[5].filter((x) => x[2] === 0 && x[4] & 1).map((x) => x[0]), ...entered]), { prog } = p, { top } = prog;
  // What js/build/image.js has to know of a program.
  const nameOf = new Map([[top, role + ':']]), vars = new Map([...p.names].map(([v, n]) => [v, `${role}:${n}`])), units = []; let odd = 0; top.role = role;
  for (const u of prog.units) { if (u === top) continue; u.role = role; u.prog = prog; const f = p.units.get(u), n = f ? `${role}:${f.id}()` : `${role}:?${odd++}`; nameOf.set(u, n); units.push({ unit: u, name: n, root: roots.has(n) }); }
  for (const u of prog.units) for (const v of u.vars) { if (v.scope === top.scope) { v.outer = true; if (!vars.has(v)) vars.set(v, `${role}:${v.name}`); } } // what is imported is no variable
  for (const s of prog.ast.body) nameOf.set(s, `${role}:${s.start}`); nameLocals(prog, vars, nameOf, role);
  const info = { roles: [{ role, prog }], nameOf, vars, inline: new Map(), libraries: p.libraries, shows: p.shows, units, fields: p.fields }, image = images({ info, raw }, role), code = image.image(), known = (t) => new Set([...t.matchAll(/^(?:\$m\.define\(\{|) *get ("[^"]+")\(\)/gm)].map((m) => JSON.parse(m[1])));
  const step = (plan, old) => {
    const names = new Set(old.names), runs = [], more = [], before = old.files.find((f) => f.role === role).bytes().toString(), cells = plan.cells.filter((n) => n.startsWith(role + ':')).map((n) => n.slice(role.length + 1)), cannot = (n, why) => { throw new Error(`${n} ${why}`); }, was = known(before);
    for (const [id, l] of p.keeps) { const n = `${role}:${id}()`; if (l.length && names.has(n) && !names.has(n + ' keeps')) cannot(n, 'keeps something now, and did not before'); }
    // Where several processes wait for each other, somebody may have called what was there before everything was shown again. Then it only has what the old one holds on to.
    if (several) for (const { unit, name: n } of units) if (entered.includes(n) && plan.swaps.includes(n) && names.has(n)) { const has = handed(before, n); for (const v of unit.holds) if (!v.outer && !has.has(vars.get(v).slice(role.length + 1))) cannot(n, `needs ${v.name}, which the old one does not have`); }
    for (const s of prog.ast.body) {
      if (s.type === 'ClassDeclaration' && was.has(s.id.name)) names.add(`${role}:${s.id.name}@class`);
      if (s.type === 'ImportDeclaration' && s.specifiers.some((x) => !was.has(x.local.name))) { if (p.libraries.has(s.source.value)) continue; if (!/^node:/.test(s.source.value)) cannot(s.source.value, 'is not loaded yet'); runs.push(nameOf.get(s)); }
      if (s.type === 'VariableDeclaration') { const fresh = s.declarations.filter((d) => d.id.type !== 'Identifier' || !was.has(d.id.name)); if (!fresh.length) continue; for (const d of fresh) if (d.id.type !== 'Identifier' || !pure(d.init)) cannot(text.slice(d.id.start, d.id.end), 'is not a plain value'); if (fresh.length < s.declarations.length) cannot(fresh[0].id.name, 'is next to others that are there already'); runs.push(nameOf.get(s)); }
    }
    for (const n of plan.runs) if (n.startsWith(role + ':') && !OWN.test(n.slice(role.length + 1))) cannot(n, 'would have to run');
    for (const n of cells) {
      if (OWN.test(n) || p.names && [...p.names.values()].includes(n) || n.includes('.{')) continue; const m = n.match(/^\(program\)\/(class )?([^>/]+)>[^.]*\.(.+)$/); if (!n.startsWith('(program)/')) continue; // something that running code makes
      const s = m && prog.ast.body.find((s) => s.type === 'ClassDeclaration' && s.id.name === m[2]), fresh = (v) => v && !was.has(v); if (s && fresh(m[2]) || !s && m && fresh(n.match(/>([^.]+)\./)?.[1])) continue; if (!s) cannot(n, 'cannot be put in place');
      const k = m[3].match(/^(?:(get|set) )?\[?(.+)$/), x = s.body.body.find((x) => x.type === 'MethodDefinition' && !x.computed && !!x.static === !!m[1] && (x.key.name ?? x.key.value) === k[2] && (k[1] ? x.kind === k[1] : x.kind === 'method')); if (!x || x.value.unit.fixed) cannot(n, 'cannot be put in place'); if (!more.includes(x)) more.push(x);
    }
    return image.patch(plan.swaps, runs, names, more);
  };
  return { code, step };
}
/** The variables that a function of a built program hands on to its new version. */
function handed(text, name) { const s = text.match(new RegExp(`^const (\\$\\d+) = \\$m\\.slot\\(${JSON.stringify(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\);$`, 'm'))?.[1], at = s ? text.indexOf(`return ${s}.f.call(this, `) : -1; return new Set(at < 0 ? [] : [...text.slice(at, text.indexOf(').apply(this', at)).matchAll(/get ("[^"]+")\(\)/g)].map((m) => JSON.parse(m[1]))); }
/** Names for variables inside of functions, which a new version of a function asks the running one for. */
function nameLocals(prog, vars, nameOf, role) { for (const u of prog.units) { const seen = new Map(), at = u.up ? nameOf.get(u).slice(role.length + 1).replace(/\(\)$/, '') : ''; for (const v of u.vars) { if (vars.has(v)) continue; const k = (seen.get(v.name) ?? 0) + 1; seen.set(v.name, k); vars.set(v, `${role}:${at}.${v.name}${k > 1 ? '#' + k : ''}`); } } }
