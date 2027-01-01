#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [cmd, ...rest] = process.argv.slice(2);
const flag = (n) => { const i = rest.indexOf('--' + n); if (i < 0) return undefined; const v = rest[i + 1]; return v === undefined || v.startsWith('--') ? true : v; };
const args = rest.filter((x, i) => !x.startsWith('--') && !(rest[i - 1]?.startsWith('--') && !['--rehearse', '--first', '--dry'].includes(rest[i - 1])));
const dir = process.cwd(), say = console.log;
const short = (l) => l.slice(0, 4).map((x) => x.replace(/^.*#/, '')).join(', ') + (l.length > 4 ? ` and ${l.length - 4} more` : '');
const WAIT = { none: 'any time', overlap: 'old calls finish on the old code', quiet: 'waits for a moment when none of these are running' };

let tell; // describes one change of shared data
function show(plan, ask = true) {
  say(`\n${plan.from} -> ${plan.to}`);
  plan.steps.forEach((s, i) => { if (s.units.length || s.shapes.length) say(`  ${i + 1}. ${{ add: 'add', switch: s.units.length + s.shapes.length > 1 ? 'switch together' : 'switch', run: 'run once', retire: 'retire' }[s.op].padEnd(15)} ${short([...s.units, ...s.shapes.map((x) => x + ' (data)')])}${s.op === 'switch' ? `  [${WAIT[s.wait]}]` : ''}`); });
  if (!plan.steps.length) say('  nothing changed');
  for (const m of plan.meaning ?? []) say(`  ${m.keep ? 'keeps' : 'converts'} stored values: ${m.id.replace(/^.*#/, '')} (${m.how})`);
  for (const [what, how] of Object.entries(plan.kept ?? {})) {
    const m = what.replace(/^.* in /, ''), away = plan.services?.includes(m);
    if (!plan.questions.some((q) => ['saved', 'service'].includes(q.kind) && q.id.replace(/^.* in /, '') === m)) say(`  ${away ? `${m === 'requests' ? 'programs that call this one keep' : `${m} keeps`} the old form` : 'saved data keeps its old form'}, and is converted on the way in and out: ${away ? what.slice(0, -m.length - 4) : what} (${how})`);
  }
  if (plan.contract && !plan.contract.own && plan.contract.n !== plan.contract.from) {
    const k = plan.contract, l = Object.entries(k.add);
    say(`  shared data: ${k.name}:${k.from} -> ${k.name}:${k.n}${l.length ? '' : ' (follows other programs)'}`);
    for (const [nm, e] of l) say(`    ${nm}: ${tell(e)}. ${e.unwritable ? 'Programs that are not updated are told to update first' : 'Programs that are not updated keep getting the old form'}`);
  }
  for (const n of plan.notes) say(`  note: ${n}`);
  for (const b of plan.blockers) say(`  cannot be done live: ${b.unit}: ${b.why}`);
  for (const q of plan.questions) say(`  ${ask ? 'needs an answer' : 'not sure'}: ${q.ask}`);
}
/** Questions are off: what cannot safely go live waits until each program next starts. */
const later = (dry) => say(`\n${dry ? 'This would not go live' : 'Not going live'}: running programs keep the version they have until they next start. Questions are off in midair.json.`);

/** The file the program starts with: what a web page loads, or the usual names. */
function findEntry(pkg) {
  const is = (f) => fs.existsSync(f) && fs.statSync(f).isFile();
  for (const html of ['index.html', 'app/index.html', 'src/index.html', 'public/index.html']) if (is(html)) {
    for (const [, src] of fs.readFileSync(html, 'utf8').matchAll(/<script\b[^>]*\bsrc=["']?([^"'\s>]+\.[cm]?tsx?)\b/gi)) {
      const f = [src.replace(/^\.?\//, ''), path.posix.join(path.posix.dirname(html), src)].find(is); if (f) return { web: html, entry: path.posix.normalize(f) };
    }
  }
  const said = [pkg.main, ...Object.values(pkg.scripts ?? {}).flatMap((s) => s.match(/[\w./-]+\.[cm]?[jt]sx?\b/g) ?? [])].filter((f) => f && /\.[cm]?[jt]sx?$/.test(f) && !/test|spec|config/.test(f)).map((f) => path.posix.normalize(f));
  const names = ['main', 'index', 'server', 'app'];
  return { entry: [...['src/', '', 'app/', 'server/'].flatMap((d) => names.flatMap((n) => [`${d}${n}.ts`, `${d}${n}.tsx`])), ...said, ...['src/', '', 'app/', 'server/'].flatMap((d) => names.flatMap((n) => [`${d}${n}.js`, `${d}${n}.mjs`]))].find(is) };
}
const run = {
  async init() {
    const { newKeys } = await import('./core/update.js');
    const { writeNotice } = await import('./agents.js');
    if (fs.existsSync('midair.json')) { const was = writeNotice(dir, { python: JSON.parse(fs.readFileSync('midair.json', 'utf8')).language === 'python' }); return say(`This project is already set up, so midair.json and the key stay as they are. Notice for coding agents in AGENTS.md: ${was}.`); }
    const pkg = fs.existsSync('package.json') ? JSON.parse(fs.readFileSync('package.json', 'utf8')) : {}, k = newKeys();
    const { web, entry } = findEntry(pkg);
    fs.writeFileSync('midair.json', JSON.stringify({ app: pkg.name ?? path.basename(dir), entry: entry ?? '', ...(web ? { host: 'browser', updates: '/releases' } : { updates: 'releases' }), questions: true, publicKey: k.publicKey }, null, 2) + '\n');
    fs.writeFileSync('midair.key', k.privateKey, { mode: 0o600 });
    const gi = fs.existsSync('.gitignore') ? fs.readFileSync('.gitignore', 'utf8') : '';
    const add = ['midair.key', '.midair/', 'dist/'].filter((x) => !gi.split(/\r?\n/).includes(x));
    if (add.length) fs.writeFileSync('.gitignore', gi + (gi && !gi.endsWith('\n') ? '\n' : '') + add.join('\n') + '\n');
    const notice = writeNotice(dir);
    say(`Created midair.json and midair.key (keep the key secret and backed up: programs only accept updates signed with it).\nAGENTS.md ${notice}: a short notice for coding agents.\n${entry ? `Entry file: ${entry}${web ? ` (a web page: ${web})` : ''}` : "I could not find the file your program starts with. Put it in midair.json as 'entry'."}\nKeep the releases folder (commit it, or store it where you build): the next release is compared with it.\nNext: midair release 1.0.0${web ? `, then let ${web} load /dist/start.js instead of /${entry}, and serve the folders dist and releases` : ''}`);
  },
  async plan() { return run.release(true); },
  async contract() {
    const { config, contract, drop } = await import('./release.js'), { say: tell } = await import('./core/contract.js'), c = config(dir), n = Number(args[1]);
    if (args[0] === 'drop') { const w = drop(c, n); return say(`Programs older than ${w.contract}:${n} will be told to update first. This starts with the next release of each program.`); }
    const k = contract(c); if (!k) return say('Switched off: midair.json says "contract": false. Saved data is not converted.');
    if (k.own) say(`Changes to the data this program saves (${c.releases}/data.json). To share data with other programs, add "contract": "../shop.contract.json" to midair.json in each of them, with the same file.`);
    say(`${k.was.contract}:${k.was.n}${k.own && !k.was.history.length ? ', nothing has changed yet' : ''}`); if (!k.own) for (const [a, p] of Object.entries(k.was.programs)) say(`  ${a} ${p.release} is at ${p.n}; sends ${p.sends.join(', ') || 'nothing'}; receives ${p.gets.join(', ') || 'nothing'}`);
    for (const e of k.was.history) for (const [nm, x] of Object.entries(e.changes)) say(`  ${e.n}. ${e.release}: ${nm}: ${tell(x)}${x.unwritable ? ' (old form no longer sent)' : ''}`);
  },
  async release(dry = flag('dry') === true) {
    const { config, prepare, publish, writeBuild, template, index } = await import('./release.js');
    const c = config(dir), last = index(c).latest; tell = (await import('./core/contract.js')).say;
    const version = args[0] ?? (last ? last.replace(/\d+(?=\D*$)/, (n) => +n + 1) : '1.0.0');
    if (!/^[\w.+-]+$/.test(version)) throw new Error(`'${version}' cannot be used as a version`);
    if (index(c).releases.some((r) => r.to === version)) throw new Error(`${version} was already released`);
    if (c.language === 'python') return python(c, version, last, dry);
    const t0 = Date.now(), r = prepare(c, version, { tell: (what) => { if (process.stderr.isTTY || Date.now() - t0 > 3000) console.error(`  ${((Date.now() - t0) / 1000).toFixed(0).padStart(3)} s  ${what}`); } });
    if (r.leftOut) say(`${r.count} files; left out ${r.leftOut} that only tests use, or nothing loads`);
    if (!r.plan) { if (dry) return say('First release: nothing to compare with.'); writeBuild(c, r.files); publish(c, r); return say(`Released ${version}. ${c.host === 'browser' ? `The page has to load /${c.out}/start.js; the server has to serve ${c.out} and ${c.releases}` : 'Start it with: midair run'}`); }
    show(r.plan, c.questions);
    if (r.plan.hold && !c.questions) { say(`\nNot released. Other programs still use this data the old way, and a restart does not change that. Settle it in ${path.relative(dir, r.decisionsFile)}, or give the new value a new name.`); process.exitCode = 2; return; }
    if (!c.questions && !r.plan.live) later(dry);
    else if (r.plan.questions.length && !fs.existsSync(r.decisionsFile)) {
      fs.mkdirSync(path.dirname(r.decisionsFile), { recursive: true }); fs.writeFileSync(r.decisionsFile, template(r.plan));
      say(`\nI wrote ${path.relative(dir, r.decisionsFile)} with the questions above. Fill it in and run this again.`); process.exitCode = 2; return;
    }
    else if (r.plan.questions.length) { say(`\nSome questions are still open in ${path.relative(dir, r.decisionsFile)}. Not released.`); process.exitCode = 2; return; }
    else if (r.plan.hold) { say('\nNot released. Other programs still use this data the old way, and a restart does not change that.'); process.exitCode = 2; return; }
    else if (r.plan.blockers.length && !flag('restart')) { say('\nNot released. Change the code, or use --restart to publish it as an update that needs a restart.'); process.exitCode = 2; return; }
    if (dry) return;
    if (r.update && (c.rehearse || flag('rehearse'))) {
      const { rehearse } = await import('./rehearse.js'); const rep = await rehearse(c, r);
      say(`\nRehearsed on a running ${r.from}: ${rep.steps.length} steps, longest switch ${Math.max(0, ...rep.steps.map((s) => s.switchMs))} ms.`);
    }
    writeBuild(c, r.files); const e = publish(c, r);
    say(`\nReleased ${version}${e.live ? ` (${(r.update.length / 1024).toFixed(1)} KB). Running programs will update themselves.` : '. Running programs will use it when they next start.'}`);
  },
  async build() { const { config, prepare, writeBuild, index } = await import('./release.js'); const c = config(dir); const r = prepare(c, index(c).latest ?? '0.0.0'); writeBuild(c, r.files); say(`Built ${Object.keys(r.files).length} files into ${c.out}. This is a local build; use 'midair release' to publish.`); },
  async run() {
    const { config } = await import('./release.js'), { current } = await import('./runtime/node.js');
    const c = config(dir), entry = (args[0] ?? [c.entry].flat()[0]).replace(/\.[cm]?[jt]sx?$/, '.js'), from = current(dir, c.out) ?? path.join(dir, c.out), f = path.join(from, entry);
    if (!fs.existsSync(f)) throw new Error(`${path.relative(dir, f)} does not exist. Run 'midair release' first.`);
    process.argv = [process.argv[0], f, ...args.slice(1)]; await import(pathToFileURL(f).href);
  },
  async serve() {
    const { config } = await import('./release.js'), { serve } = await import('./fleet/server.js'); const c = config(dir);
    const host = flag('host') ?? '127.0.0.1', token = process.env.MIDAIR_FLEET_TOKEN;
    if (host !== '127.0.0.1' && !c.publicKey) throw new Error('Refusing to serve unsigned updates to other machines. Run midair init to get a key.');
    const s = await serve({ dir: path.join(dir, c.releases), port: Number(flag('port') ?? 7420), host, token, log: say });
    say(`Serving releases on ${s.url}${token ? '' : ' (fleet switching is open to anyone who can reach this address; set MIDAIR_FLEET_TOKEN)'}`);
  },
  async help() { say(`midair: update running programs without stopping them

  midair init                 set up this project (config, signing key, notice in AGENTS.md)
  midair plan [version]       show what a release would do, without releasing
  midair release [version]    build, plan and publish
      --rehearse              first try it on a running copy of the last release
      --restart               publish even if it cannot be applied live
  midair run [entry]          start the newest version this machine has
  midair serve [--port n]     serve releases over HTTP and coordinate fleets
  midair contract             data shared with other programs, and its history
      drop <n>                stop supporting programs older than entry n
  midair build                local build only`); },
};
async function python(c, version, last, dry) {
  const py = await import('./python.js'), { writeAtomic, index } = await import('./release.js'), { sha256, signRelease } = await import('./core/update.js');
  const rel = (...p) => path.join(dir, c.releases, ...p), prev = last ? JSON.parse(fs.readFileSync(rel('maps', `${last}.json`), 'utf8')) : null;
  const r = py.prepare(path.join(dir, c.source ?? '.'), version, prev, { decisionsFile: path.join(dir, c.decisions, `${version}.py`), main: c.main });
  if (r.plan) { show(r.plan, c.questions); if (!r.plan.live && !c.questions) later(dry); else if (!r.plan.live && !(flag('restart') && !r.plan.questions.length)) { say(`\nNot released. Answers go in ${c.decisions}/${version}.py (see docs/typescript.md).`); process.exitCode = 2; return; } }
  if (dry) return;
  const ix = index(c), e = { app: c.app, from: last, to: version, live: !!r.update, file: null, hash: null };
  if (r.update) { const t = JSON.stringify(r.update); e.file = `updates/${last}--${version}.json`; e.hash = sha256(t); writeAtomic(rel(e.file), t); }
  writeAtomic(rel('maps', `${version}.json`), JSON.stringify(r.map));
  if (c.publicKey) e.sig = signRelease(e, process.env.MIDAIR_KEY ?? fs.readFileSync(path.join(dir, c.keyFile), 'utf8'));
  ix.releases.push(e); ix.latest = version; writeAtomic(rel('index.json'), JSON.stringify(ix, null, 1));
  say(`\nReleased ${version}.`);
}
try { await (run[cmd] ?? run.help)(); } catch (e) { console.error(`midair: ${e.message}`); if (process.env.DEBUG) console.error(e.stack); process.exit(1); }
