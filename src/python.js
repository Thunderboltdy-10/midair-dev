// Python projects: the analysis runs in Python, the planning is the same planner.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { plan as makePlan } from './core/planner.js';
import { factsOf } from './lang/facts.js';

const lib = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../python');
const run = (args, cwd) => {
  const r = spawnSync(process.env.PYTHON ?? 'python', args, { cwd, encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, PYTHONPATH: lib, PYTHONIOENCODING: 'utf8' } });
  if (r.status !== 0) throw new Error(r.stderr || String(r.error)); return r.stdout;
};
export const analyze = (dir, version) => JSON.parse(run(['-m', 'midair.analyze', dir, version]));
/** What the decisions file answers, as data the planner understands. */
function decisions(file) {
  if (!file || !fs.existsSync(file)) return { value: {}, text: null };
  const text = fs.readFileSync(file, 'utf8');
  const names = JSON.parse(run(['-c', `import json,sys\nns={}\nexec(open(sys.argv[1],encoding='utf8').read(),ns)\ng=lambda k:ns.get(k,{})\nprint(json.dumps({'shapes':{k:{f:True for f in v if f!='down'} for k,v in g('shapes').items()},'state':{k:v if isinstance(v,str) else {'from':v.get('from')} if isinstance(v,dict) else True for k,v in g('state').items()},'effects':g('effects'),'meaning':{k:v if isinstance(v,str) else 'new name' for k,v in g('meaning').items()},'allow':ns.get('allow',[])}))`, file]));
  return { value: names, text };
}
const file = (dir, m) => { const b = path.join(dir, ...m.split('.')); return fs.existsSync(b + '.py') ? b + '.py' : path.join(b, '__init__.py'); };
/** What the program stores, and what it does with it: found by running the meaning of its code (src/lang). */
function follow(dir, map) {
  const ids = Object.keys(map.modules), known = new Set(ids), links = {};
  for (const id of ids) { const up = fs.existsSync(path.join(dir, ...id.split('.'), '__init__.py')) ? id.split('.') : id.split('.').slice(0, -1); links[id] = Object.fromEntries([...known].flatMap((k) => { const l = [[k, k]], p = k.split('.'); for (let d = 0; d <= up.length; d++) { const base = up.slice(0, up.length - d); if (base.every((x, i) => p[i] === x)) l.push(['.'.repeat(d + 1) + p.slice(base.length).join('.'), k]); } return l; })); }
  const { facts, heap, blind, paths, copies } = factsOf('python', ids.map((id) => ({ id, text: fs.readFileSync(file(dir, id), 'utf8') })), { links });
  const near = (f) => { let u = f; while (!map.units[u]) { const i = Math.max(u.lastIndexOf('/'), u.lastIndexOf('.')); if (i <= u.indexOf('#')) return []; u = u.slice(0, i); } return [u]; };
  for (const id in facts) facts[id].via = [...new Set(facts[id].via.flatMap(near))]; Object.assign(map, { facts, heap, blind, paths, copies });
}
export function prepare(dir, version, prev, { decisionsFile, main } = {}) {
  const map = analyze(dir, version); follow(dir, map); if (!prev) return { map, plan: null, update: null };
  const d = decisions(decisionsFile);
  for (const [id, u] of Object.entries(map.units)) if (u.kind === 'class' && !prev.units[id]) delete u.fixed;
  const plan = makePlan(prev, map, d.value, { overlap: true });
  for (const s of Object.values(plan.shapes)) if (s.changed.length) plan.blockers.push({ unit: 'data', why: `${s.changed.join(', ')} changed type; Python objects do not say which version they are. Use a new attribute name.` });
  plan.live = !plan.blockers.length && !plan.questions.length;
  if (!plan.live) return { map, plan, update: null };
  const mods = new Set(plan.steps.filter((s) => s.op !== 'retire').flatMap((s) => [...s.units.map((u) => map.units[u].module), ...s.shapes.map((k) => map.shapes[k].module)]));
  const shapes = Object.fromEntries(Object.entries(plan.shapes).map(([k, s]) => [k, { ...s, defaults: Object.fromEntries(s.auto.map((f) => [f, map.shapes[k].fields[f].default])) }]));
  const used = new Set(plan.steps.flatMap((s) => s.units));
  // A name that was imported stands for its own copy of a value, so that copy is converted too.
  const copies = Object.entries({ ...prev.copies, ...map.copies }), also = (l) => { for (let n = -1; n !== l.length;) { n = l.length; for (const [as, of] of copies) if (l.includes(of) && !l.includes(as)) l.push(as); } return l.map((x) => { const i = x.indexOf('#'); return [x.slice(0, i), x.slice(i + 1)]; }); };
  const meaning = [...new Map(Object.values(plan.states).flat().map((x) => [x.id, x])).values()].map(({ id, k, c, round, map: m, given, self = [], roots = [], graph = {} }) => ({ id, k, c, round, map: m, given, self: also([...self]), roots: roots.flatMap(([r, n]) => also([r]).map((x) => [...x, n])), graph }));
  return { map, plan, update: { midair: 1, language: 'python', meaning, from: plan.from, to: plan.to, reversible: plan.reversible, main, steps: plan.steps.map((s) => (s.gone ? { ...s, gone: s.gone.map((u) => ({ module: prev.units[u].module, name: prev.units[u].name, cls: prev.units[u].cls })) } : s)), carry: Object.fromEntries(Object.entries(plan.carry).map(([n, o]) => [n, { module: prev.units[o].module, name: prev.units[o].name }])), shapes, new: [...mods].filter((m) => !prev.modules[m]), files: Object.fromEntries([...mods].map((m) => [m, fs.readFileSync(file(dir, m), 'utf8')])), units: Object.fromEntries(Object.entries(map.units).filter(([k]) => used.has(k)).map(([k, u]) => [k, { module: u.module, kind: u.kind, name: u.name, cls: u.cls, hash: u.hash, decorated: u.decorated }])), decisions: d.text } };
}
