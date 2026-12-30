// Build and release: turns two versions of a project into an update file.
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { gzipSync, gunzipSync } from 'node:zlib';
import { Adapter, openProject, typeErrors } from './ts/adapter.js';
import { plan as makePlan } from './core/planner.js';
import { sha256, signRelease } from './core/update.js';
import { describe } from './core/meaning.js';
import { said } from './core/doors.js';
import { blank, read as readContract, follow, inherited, compile, say } from './core/contract.js';

const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
export function config(dir) {
  const f = path.join(dir, 'midair.json');
  if (!fs.existsSync(f)) throw new Error(`No midair.json in ${dir}. Run 'midair init' first.`);
  const c = { tsconfig: 'tsconfig.json', entry: 'src/main.ts', out: 'dist', releases: 'releases', decisions: 'midair', host: 'node', keyFile: 'midair.key', questions: true, ...read(f), dir };
  if (c.contract && c.language === 'python') throw new Error("midair.json: 'contract' works for TypeScript only so far");
  if (c.stores !== undefined && !(Array.isArray(c.stores) && c.stores.every((x) => typeof x === 'string'))) throw new Error("midair.json: 'stores' must be a list of package names");
  if (c.services !== undefined && !(Array.isArray(c.services) && c.services.every((x) => typeof x === 'string'))) throw new Error("midair.json: 'services' must be a list of names: addresses such as 'api.pay.com', or packages");
  if (typeof c.questions !== 'boolean') throw new Error(`midair.json: 'questions' must be true or false, not ${JSON.stringify(c.questions)}`);
  return c;
}
const at = (c, ...p) => path.resolve(c.dir, ...p);
export const index = (c) => { const f = at(c, c.releases, 'index.json'); return fs.existsSync(f) ? read(f) : { midair: 1, app: c.app, latest: null, releases: [] }; };

/** What was known about the program at a release. */
export function mapOf(c, version) { const f = at(c, c.releases, 'maps', `${version}.json`); return fs.existsSync(f) ? read(f) : JSON.parse(gunzipSync(fs.readFileSync(f + '.gz'))); }

/** Write a file so that nobody can ever read half of it. */
export function writeAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const t = `${file}.${process.pid}.tmp`; fs.writeFileSync(t, data); fs.renameSync(t, file);
}

function loadDecisions(c, version) {
  const f = at(c, c.decisions, `${version}.ts`);
  if (!fs.existsSync(f)) return { value: {}, text: '', file: f };
  const src = fs.readFileSync(f, 'utf8');
  if (/['"]TODO['"]/.test(src) && !c.questions) return { value: {}, text: '', file: f }; // unanswered, and nobody is being asked
  if (/['"]TODO['"]/.test(src)) throw new Error(`${path.relative(c.dir, f)} still has a TODO in it. Not released.`);
  const prog = ts.createProgram([f], { noEmit: true, strict: true, target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext, skipLibCheck: true, types: [] });
  const errs = ts.getPreEmitDiagnostics(prog).filter((d) => ![2304, 2552].includes(d.code)).map((d) => `${path.basename(f)}:${d.file ? d.file.getLineAndCharacterOfPosition(d.start).line + 1 : '?'} ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`);
  if (errs.length) throw new Error(`The decisions file has errors:\n  ${errs.join('\n  ')}`);
  const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext } }).outputText;
  if (/^\s*import\s/m.test(js)) throw new Error(`${path.basename(f)}: a decisions file travels inside the update, so it cannot import anything`);
  const text = js.replace(/export\s+default/, 'return');
  return { value: new Function(text)(), text, file: f };
}

/** A starting point for answering the planner's questions, with real types filled in. */
export function template(plan) {
  const T = (f) => `{ ${Object.entries(f).map(([k, v]) => `${k}${v.optional ? '?' : ''}: ${v.type}`).join('; ')} }`;
  const by = (k) => plan.questions.filter((x) => x.kind === k); const out = [];
  if (by('shape').length) out.push(`  shapes: {\n${by('shape').map((s) => {
    const pick = Object.fromEntries(s.need.map((f) => [f, s.to[f]]));
    const back = Object.fromEntries(s.removed.map((f) => [f, s.from[f]]));
    return `    // ${s.ask}\n    ${JSON.stringify(s.id)}: {\n      up(old: ${T(s.from)}): ${T(pick)} {\n        throw new Error('TODO');\n      },\n${s.removed.length ? `      // Optional. Lets unfinished old work and new work share the same values, so nothing waits.\n      // down(now: ${T(s.to)}): ${T(back)} { },\n` : ''}    },`;
  }).join('\n')}\n  },`);
  if (by('state').length) out.push(`  state: {\n${by('state').map((s) => `    // ${s.ask}\n    ${JSON.stringify(s.id)}: ${s.from ? `'TODO', // 'new', or { from: ${JSON.stringify(s.from)}, up: (live: ${s.type}) => live }` : "'keep', // or (live) => newValue"}`).join('\n')}\n  },`);
  if (by('meaning').length) out.push(`  meaning: {\n${by('meaning').map((s) => `    // ${s.ask}\n${s.guess ? `    // From the code it looks like: ${s.type === 'boolean' ? '!old' : describe(s.guess)}\n` : ''}    ${JSON.stringify(s.id)}: 'TODO', // 'same', 'new' if it now means something unrelated, or (old: ${s.type}) => ${s.guess ? (s.guess.k === -1 && s.type === 'boolean' ? '!old' : `old * ${s.guess.k}${s.guess.c ? ` + ${s.guess.c}` : ''}`) : '...'}`).join('\n')}\n  },`);
  const F = (f) => `{ ${Object.entries(f).map(([k, v]) => `${k}${v?.optional ? '?' : ''}: ${v?.type ?? 'unknown'}`).join('; ')} }`;
  if (by('contract').length) out.push(`  contract: {\n${by('contract').map((s) => `    // ${s.ask}\n    ${JSON.stringify(s.id)}: 'TODO', // ${s.own ? '' : "'drop', or "}{ ${s.up ? `up: (old: ${F(s.fields.old)}): ${F(s.now)} => …, ` : ''}${s.down ? `down: (now: ${F(s.fields.now)}): ${F(s.old)} => … ` : ''}}`).join('\n')}\n  },`);
  if (by('saved').length) out.push(`  saved: {\n${by('saved').map((s) => `    // ${s.ask}\n    ${JSON.stringify(s.id)}: 'TODO', // 'kept' or 'new'`).join('\n')}\n  },`);
  if (by('service').length) out.push(`  services: {\n${by('service').map((s) => `    // ${s.ask}\n    ${JSON.stringify(s.id)}: 'TODO', // 'kept' or 'new'`).join('\n')}\n  },`);
  if (by('wire').length) out.push(`  wire: {\n${by('wire').map((s) => `    // ${s.ask}\n    ${JSON.stringify(s.id)}: 'TODO', // ${s.options}`).join('\n')}\n  },`);
  if (by('effect').length) out.push(`  effects: {\n${by('effect').map((s) => `    // ${s.ask}\n    ${JSON.stringify(s.id)}: ${s.gone ? "'skip'" : "'TODO'"},`).join('\n')}\n  },`);
  return `// How programs running ${plan.from} become ${plan.to}.\nexport default {\n${out.join('\n')}\n};\n`;
}

/** Web pages get the runtime with every build: no import map, nothing to install on the server. */
const OWN = { midair: 'midair/index.js', 'midair/runtime': 'midair/runtime/core.js', 'midair/browser': 'midair/runtime/browser.js' };
const ownFiles = () => Object.fromEntries(['index.js', 'runtime/core.js', 'runtime/wire.js', 'runtime/browser.js'].map((f) => [`midair/${f}`, fs.readFileSync(new URL(f, import.meta.url), 'utf8')]));
const bootText = (c, version) => {
  const cfg = JSON.stringify({ app: c.app, version, updates: c.updates ?? null, publicKey: c.publicKey ?? null, pollMs: c.pollMs ?? 30000, fleet: c.fleet ?? null, out: c.out });
  return `import {boot} from '${c.host === 'browser' ? './' + OWN['midair/browser'] : `midair/${c.host}`}';\nboot(${cfg},import.meta.url);`;
};

/** Installed versions of the packages this project depends on. */
function packages(c) {
  const f = at(c, 'package.json'), out = {}; if (!fs.existsSync(f)) return out;
  for (const n of Object.keys(read(f).dependencies ?? {})) { const p = at(c, 'node_modules', n, 'package.json'); out[n] = fs.existsSync(p) ? read(p).version : 'missing'; }
  delete out.midair; return out;
}

/**
 * The history of the data this program saves and sends. Its own by default, next to its releases;
 * shared with other programs with "contract": "../shop.contract.json" in midair.json.
 */
export function contract(c) {
  if (c.contract === false || c.language === 'python') return null;
  const mine = at(c, c.releases, 'data.json'), had = fs.existsSync(mine) ? readContract(fs.readFileSync(mine, 'utf8'), `${c.releases}/data.json`) : null;
  if (c.contract === undefined) return { file: mine, own: true, was: had ?? blank(String(c.app).replace(/^@.*\//, '').replace(/[^\w.-]/g, '-') || 'app') };
  if (typeof c.contract !== 'string') throw new Error("midair.json: 'contract' must be the path of a file that the programs share, or false");
  const file = at(c, c.contract), name = path.basename(file).replace(/(\.contract)?\.json$/, '');
  if (!/^[\w.-]+$/.test(name)) throw new Error(`'${name}' cannot be used as the name of a contract`);
  const was = fs.existsSync(file) ? readContract(fs.readFileSync(file, 'utf8'), c.contract) : blank(name);
  if (had?.history.length && !was.programs[c.app]) { // from now on its own history is everybody's
    if (was.history.length || Object.keys(was.programs).length) throw new Error(`${c.app} has already changed the data it saves (${c.releases}/data.json), so it has to be the first to use ${c.contract}. Take the other programs out, release ${c.app}, then add them again`);
    Object.assign(was, { n: had.n, history: had.history, names: [had.contract, ...(had.names ?? [])] });
  }
  return { file, was };
}
const spell = (l) => l.map((e) => `${e.release} changed ${Object.entries(e.changes).map(([nm, x]) => `${nm}: ${say(x)}`).join('; ')}`).join('. ');
function linkTo(c, k, prev, map, told) {
  const w = k.was, link = { name: w.contract, own: !!k.own, history: w.history, told, others: { sends: {} }, ...follow(prev, map, w) }, T = map.contract.types;
  for (const p in w.programs) if (p !== c.app) for (const nm of w.programs[p].sends) link.others.sends[nm] = p;
  link.users = Object.fromEntries(Object.entries(w.programs).filter(([p]) => p !== c.app));
  link.what = spell(w.history.filter((e) => e.n > link.n)); link.owner = (id) => { const nm = Object.keys(T).find((n) => id.startsWith(T[n].id + '.')); return [nm, id.slice(T[nm].id.length + 1).replace(/\[\]$/, '')]; };
  return link;
}
/** Add this release to the shared history. Goes first, so that a number is never used twice. */
function record(c, r) {
  const k = contract(c); if (!k) return; const lock = k.file + '.lock';
  fs.mkdirSync(path.dirname(k.file), { recursive: true });
  try { fs.mkdirSync(lock); } catch { throw new Error(`${path.basename(k.file)} is being changed by another release. Try again; if none is running, delete ${path.basename(lock)}`); }
  try {
    const now = contract(c).was; if (now.n !== r.shared.was) throw new Error(`Another program added ${now.contract}:${now.n} in the meantime. Run this again`);
    const { types, n } = r.map.contract, of = (s) => Object.keys(types).filter((x) => types[x][s]);
    if (r.shared.entry) { now.history.push(r.shared.entry); now.n = r.shared.entry.n; }
    now.programs[c.app] = { release: r.version, n, sends: of('sends'), gets: of('gets') };
    writeAtomic(k.file, JSON.stringify(now, null, 1) + '\n');
  } finally { fs.rmdirSync(lock); }
}
/** Stop making the old forms up to entry `n`: programs older than that have to update first. */
export function drop(c, n) {
  const k = contract(c); if (!k) throw new Error("'contract' is switched off in midair.json"); const w = k.was; if (!(n >= 2 && n <= w.n)) throw new Error(`${w.contract} has entries 2 to ${w.n}`);
  const late = Object.entries(w.programs).filter(([, p]) => p.n < n); if (late.length) throw new Error(`${late.map(([a, p]) => `${a} ${p.release} is still at ${w.contract}:${p.n}`).join(', ')}. Release it first`);
  for (const e of w.history) if (e.n <= n) for (const nm in e.changes) e.changes[nm].unwritable = true; writeAtomic(k.file, JSON.stringify(w, null, 1) + '\n'); return w;
}

/** Did the previous release already keep `nm` in place `m`, as far as could be seen? */
const known = (prev, nm, m) => !!prev && (!prev.contract?.types || !Object.values(prev.contract.types).every((t) => t.at) || !!prev.contract.types[nm]?.at[m] || prev.contract.doubts.some((x) => (x.kind === 'where' || x.kind === 'stranger' && x.id === m) && x.names.includes(nm)));

/** Files that did not change since the last release do not have to be written again. Losing this costs only time. */
const memory = (c) => { const d = at(c, 'node_modules'); return fs.existsSync(d) ? path.join(d, '.cache/midair', `${sha256(at(c, c.tsconfig)).slice(0, 12)}.json`) : null; };
function recall(c) { try { return read(memory(c)); } catch { return {}; } }
function remember(c, m, was) { const f = memory(c); if (!f || !m.size || [...m.keys()].every((k) => k in was) && Object.keys(was).length === m.size) return; try { writeAtomic(f, JSON.stringify(Object.fromEntries(m))); } catch { /* another release is writing it, or the folder is read-only */ } }

/** Everything a release needs, without writing anything. */
export function prepare(c, version, { check = true, tell = () => {} } = {}) {
  const boot = {}, web = c.host === 'browser', starts = [c.entry].flat();
  tell('reading and checking types');
  const project = Object.assign(openProject(at(c, c.tsconfig), c.given), { entry: starts, only: web });
  if (check) { const e = typeErrors(project.program); if (e.length) throw new Error(`TypeScript errors:\n  ${e.slice(0, 10).join('\n  ')}`); }
  const ix = index(c), from = ix.latest;
  const prev = from ? mapOf(c, from) : null;
  const dec = loadDecisions(c, version), k = contract(c); if (dec.value.services) dec.value.saved = { ...dec.value.saved, ...dec.value.services };
  const told = { ...prev?.contract?.told, ...dec.value.wire };
  const saved = { ...prev?.contract?.saved, ...Object.fromEntries(Object.entries(dec.value.saved ?? {}).filter(([, x]) => x === 'kept')) }; for (const m in told) if (told[m] === 'service') saved[m] ??= 'kept';
  const inside = new Set(project.program.getSourceFiles().map((f) => path.relative(c.dir, f.fileName).replaceAll('\\', '/')));
  for (const f of starts) if (!inside.has(f)) throw new Error(`midair.json: 'entry' is ${f}, but ${fs.existsSync(at(c, f)) ? `${c.tsconfig} does not include that file` : 'there is no such file'}`);
  tell('following values through the code');
  const a = new Adapter(project, prev, version, dec.value, k && { told, own: k.own, stores: c.stores, services: c.services }), map = a.map(); a.before = recall(c); a.written = new Map();
  const link = k && Object.assign(linkTo(c, k, prev, map, told), { saved, fresh: (nm, m) => !!prev && !known(prev, nm, m) }), more = link ? inherited(link) : '';
  if (more) { // answers that came with a change made by another program
    dec.text = `const $a=(()=>{${dec.text}\n})()??{},$b=(()=>{${more}})();return {...$a,meaning:{...$b.meaning,...$a.meaning},shapes:{...$b.shapes,...$a.shapes}};`;
    dec.value = new Function(dec.text)(); a.decisions = dec.value;
  }
  if (prev) tell(`comparing with ${from}`);
  const plan = prev ? makePlan(prev, map, dec.value, { overlap: true, ...(link ? { contract: link } : {}) }) : null;
  let entry = null;
  if (plan?.doors) { a.flow.doors.settle(plan.doors); for (const id in plan.doors) if (plan.doors[id]) map.contract.doors[id].conv = plan.doors[id]; }
  if (link) {
    const n = plan?.contract.n ?? k.was.n, add = plan?.contract.add ?? {};
    if (Object.keys(add).length) { const fns = Object.values(add).some((x) => x.up || x.down || Object.values(x.f ?? {}).some((f) => f.up)); entry = { n, release: `${c.app} ${version}`, changes: add, ...(fns ? { code: dec.text } : {}) }; }
    // From which entry on does each place have the form it should? A new place starts with today's.
    const base = {}; for (const nm in map.contract.types) for (const m in map.contract.types[nm].at) if (m) { const x = plan?.contract.base[m]?.[nm] ?? (said(dec.value.saved, nm, m) === 'new' ? n : undefined) ?? prev?.contract?.base?.[m]?.[nm] ?? (known(prev, nm, m) ? 1 : n); if (x > 1) (base[m] ??= {})[nm] = x; }
    const code = compile({ ...k.was, own: k.own }, n, [...k.was.history, ...(entry ? [entry] : [])], map.contract.types, base);
    Object.assign(map.contract, { n, told, saved, base, code: sha256(code).slice(0, 16) }); boot.contract = code;
    if (plan && map.contract.code !== prev.contract?.code) { plan.contract.code = code; if (!plan.steps.some((s) => s.op !== 'retire')) plan.steps.unshift({ op: 'switch', id: 'contract', units: [], shapes: [], wait: 'none' }); }
  }
  const deps = packages(c); let update = null;
  if (plan) {
    if ((prev.runtime ?? 1) !== map.runtime) plan.blockers.push({ unit: 'midair itself', why: `${from} was released with another version of midair, and that part of a program cannot be replaced while it runs` });
    for (const n in deps) {
      const was = prev.deps?.[n];
      if (was && was !== deps[n]) plan.blockers.push({ unit: `package ${n}`, why: `went from ${was} to ${deps[n]}; code inside packages is not replaced live` });
      if (prev.deps && !was) plan.notes.push(`package ${n} is new: it has to be installed on each machine before the update arrives`);
    }
    for (const f in prev.carried ?? {}) if (map.carried?.[f] && map.carried[f] !== prev.carried[f]) plan.blockers.push({ unit: f, why: `it changed, but it is plain JavaScript that midair only copies. Add "allowJs": true and the file to ${c.tsconfig} to update it live` });
    plan.live = !plan.blockers.length && !plan.questions.length;
    a.settle(plan);
    for (const x of a.certify()) plan.blockers.push(x);
    plan.live &&= !plan.blockers.length;
    if (plan.live) update = a.update(plan, dec.text);
    else a.pending = {}; // every program restarts into this version, so no old values survive it
  }
  tell('writing the build');
  const files = { ...a.build(bootText(c, version) + (boot.contract ? `\n$r.wire.use(${boot.contract});` : ''), web && OWN), ...(web ? ownFiles() : {}), 'midair.version.json': JSON.stringify({ version }) };
  remember(c, a.written, a.before);
  return { count: a.files.length, leftOut: a.leftOut, version, from, had: prev?.packs, wants: a.wants ?? {}, map: { ...map, pending: a.pending, deps, ...(a.packs ? { packs: a.packs } : {}) }, plan, update, files, decisionsFile: dec.file, shared: k && { was: k.was.n, entry, name: k.was.contract } };
}

/** A page that is still open loads the rest of its files later, so on the web every version keeps a folder of its own. */
export function writeBuild(c, files) {
  const v = c.host === 'browser' ? JSON.parse(files['midair.version.json']).version : '';
  for (const [f, t] of Object.entries(files)) writeAtomic(at(c, c.out, v, f), t);
  if (v) for (const [i, e] of [c.entry].flat().entries()) writeAtomic(at(c, c.out, i ? `start-${path.basename(e).replace(/\.[^.]+$/, '')}.js` : 'start.js'), `import './${v}/${e.replace(/\.[cm]?[jt]sx?$/, '.js')}';\n`);
}

export function publish(c, r) {
  const ix = index(c), rel = (...p) => at(c, c.releases, ...p);
  if (r.plan?.hold) throw new Error('This release changes data that other programs still use the old way, so it cannot be published yet');
  if (r.shared) record(c, r);
  const build = gzipSync(JSON.stringify({ midair: 1, version: r.version, files: r.files }), { level: 9 });
  writeAtomic(rel('builds', `${r.version}.json.gz`), build);
  writeAtomic(rel('maps', `${r.version}.json.gz`), gzipSync(JSON.stringify(r.map), { level: 6 }));
  const entry = { app: c.app, from: r.from, to: r.version, live: !!r.update, file: null, hash: null, build: `builds/${r.version}.json.gz`, buildHash: sha256(build) };
  if (r.update) { entry.file = `updates/${r.from}--${r.version}.mjs`; entry.hash = sha256(r.update); writeAtomic(rel(entry.file), r.update); }
  const key = process.env.MIDAIR_KEY ?? (fs.existsSync(at(c, c.keyFile)) ? fs.readFileSync(at(c, c.keyFile), 'utf8') : null);
  if (c.publicKey && !key) throw new Error(`No signing key. Put it in ${c.keyFile} or MIDAIR_KEY.`);
  if (key) entry.sig = signRelease(entry, key);
  if (r.plan) writeAtomic(rel('plans', `${r.version}.json`), JSON.stringify(r.plan, null, 1));
  ix.releases.push(entry); ix.latest = r.version;
  writeAtomic(rel('index.json'), JSON.stringify(ix, null, 1)); // last, so readers never see a release that is not there yet
  return entry;
}
