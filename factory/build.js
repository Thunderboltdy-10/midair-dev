// The factory: takes each language in languages.json, builds its own source with its own build files, and lets midair find out how it
// works from that and from the language's own tests. What comes out is a pack. An entry says where a language is and how it is built,
// never how it works.   node factory/build.js [name …]
import { execFile, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, globSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { cpus } from 'node:os';
import { basename, extname, join, resolve } from 'node:path';

const here = import.meta.dirname, work = process.env.MIDAIR_WORK || join(here, 'work'), read = join(here, '../rust/target/release/midair-read');
process.env.MIDAIR_BRIDGE ??= join(work, 'bridge');
const all = JSON.parse(readFileSync(join(here, 'languages.json'), 'utf8')), names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(all);
const env = { ...process.env, FACTORY: here, MIDAIR_CC: process.env.MIDAIR_CC || 'clang-18', MIDAIR_CXX: process.env.MIDAIR_CXX || 'clang++-18', PATH: join(here, 'bin') + ':' + process.env.PATH, CC: 'cc', CXX: 'c++', AR: 'llvm-ar-18', RANLIB: 'llvm-ranlib-18' };
const run = (cmd, cwd) => { const r = spawnSync('sh', ['-c', cmd], { cwd, env, encoding: 'utf8', maxBuffer: 1 << 28 }); if (r.status) throw new Error(`${cmd}\n${(r.stdout + r.stderr).slice(-3000)}`); return r.stdout; };
const start = (args, cwd, as) => new Promise(done => execFile(read, args, { cwd, env: { ...process.env, MIDAIR_AS: as }, timeout: 300_000, maxBuffer: 1 << 28 }, (e, out, err) => done({ ok: !e, out, err, why: !e ? '' : e.killed ? 'took too long' : e.signal || `ended with ${e.code}` })));
async function many(l, n, f) { const out = []; let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < l.length) { const k = i++; out[k] = await f(l[k], k); } })); return out; }

let bad = 0;
for (const name of names) try {
  const e = all[name], dir = join(work, name), t0 = Date.now(), took = () => `${Math.round((Date.now() - t0) / 1000)} s`; mkdirSync(dir, { recursive: true });
  for (const [url, sum] of Object.entries(e.from)) {
    const f = join(dir, basename(url) + '.src'); if (!existsSync(f)) run(`curl -sSfL --retry 3 -o '${f}' '${url}'`, dir);
    const got = createHash('sha256').update(readFileSync(f)).digest('hex'); if (got !== sum) { rmSync(f); throw new Error(`${url} is not what it was: ${got}`); } run(`tar xf '${f}'`, dir);
  }
  const bin = join(dir, e.program), ll = join(dir, name + '.ll'); if (!existsSync(ll)) { run(e.build, dir); run(`llvm-dis-18 '${bin}.0.0.preopt.bc' -o '${ll}'`, dir); }
  const size = run(`'${read}' count '${ll}'`, dir).trim(); console.log(`${name}: built (${took()}), ${size}`); if (e.only === 'proof') continue; // so far only its map is proven
  const cwd = join(dir, e.in), files = e.learn.flatMap(p => globSync(p, { cwd }).sort());
  const why = [], facts = (await many(files, cpus().length, async (f, i) => { const o = join(dir, `facts.${i}.json`); rmSync(o, { force: true }); const r = await start(['learn', ll, o, ...(e.with || []), f], cwd, bin); if (!r.ok && !existsSync(o)) why.push(`${f}: ${r.why} ${r.err.slice(-400)}`); return existsSync(o) ? { from: f, ...JSON.parse(readFileSync(o, 'utf8')) } : null; })).filter(Boolean);
  if (!facts.length) throw new Error('none of its programs taught anything\n' + why.slice(0, 3).join('\n'));
  // Programs teach different amounts. The way that most calls went through is the one; what any of them found counts.
  const by = new Map(); for (const f of facts) by.set(String(f.fields), (by.get(String(f.fields)) || 0) + f.calls); const way = [...by].sort((a, b) => b[1] - a[1])[0][0], same = facts.filter(f => String(f.fields) === way), join_ = k => [...new Set(same.flatMap(f => f[k]))].sort();
  const pack = { language: name, source: e.from, instructions: same[0].instructions, kinds: Math.max(...same.map(f => f.kinds)), way: same[0].fields.toReversed(), field: same[0].field, calls: same.reduce((n, f) => n + f.calls, 0), programs: facts.length, agree: same.length, start: join_('start'), again: join_('again'), can: join_('can'), unknown: join_('unknown') };
  writeFileSync(join(here, 'packs', name + '.json'), JSON.stringify(pack, null, 1) + '\n'); console.log(`${name}: ${pack.calls} calls in ${facts.length} programs, ${same.length} agree: ${pack.way.map(o => '+' + o).join(' -> ')} (${pack.field}); ${pack.again.length} places read it again during a call, ${pack.can.length} could (${took()})`);
  // What every instruction means was worked out from the interpreter alone. Here it is held against what happens when real programs run.
  const held = (await many(files, cpus().length, async f => { const r = await start(['check', ll, ...(e.with || []), f], cwd, bin), m = /^midair (\{.*\})$/m.exec(r.err); return m && { f, out: r.out, ...JSON.parse(m[1]) }; })).filter(Boolean), wrong = held.filter(h => h.wrong);
  if (!held.length || wrong.length) throw new Error('what its instructions mean does not hold: ' + wrong.map(h => `${h.f}: ${h.out.slice(-600)}`).join('\n')); pack.meaning = { kinds: held[0].all, 'without a rule': held[0].odd, 'a function keeps a place it is given': held[0].kept, ran: new Set(held.flatMap(h => h.ran)).size, instructions: held.reduce((n, h) => n + h.instructions, 0), 'slots used through a pointer': held.reduce((n, h) => n + h.stray, 0) };
  writeFileSync(join(here, 'packs', name + '.json'), JSON.stringify(pack, null, 1) + '\n'); console.log(`${name}: what ${pack.meaning.kinds} kinds of instructions mean was worked out${held[0].odd.length ? `, ${held[0].odd.length} with a step that has no rule` : ''}; ${pack.meaning.instructions} instructions of ${pack.meaning.ran} kinds were run, and all went on just as they should, with slots used by something else ${pack.meaning['slots used through a pointer']} times (${took()})`);
  const t = globSync(`try/${name}.*`, { cwd: here })[0]; if (!t) continue;
  // The language's own tests, once by the real program and once by midair's rules: they have to end the same way.
  if (e.check) { const l = e.check.flatMap(p => globSync(p, { cwd }).sort()), res = await many(l, cpus().length, async f => { const real = await new Promise(done => execFile(bin, [...(e['check with'] || e.with || []), f], { cwd, timeout: 60_000, maxBuffer: 1 << 28 }, (x, out) => done({ code: x ? x.code : 0, out }))); const ours = await new Promise(done => execFile(read, ['run', ll, ...(e['check with'] || e.with || []), f], { cwd, env: { ...process.env, MIDAIR_AS: bin }, timeout: 120_000, maxBuffer: 1 << 28 }, (x, out, err) => done({ code: x ? x.code : 0, out, err }))); return { f, ok: real.code === ours.code, same: real.out === ours.out, err: ours.err }; });
    const no = res.filter(r => !r.ok); console.log(`${name}: ${res.length - no.length} of ${res.length} of its own test programs end the same way by the rules, ${res.filter(r => r.same).length} print the very same (${took()})`); if (no.length) throw new Error(no.map(r => `${r.f}: ${r.err.slice(-300)}`).join('\n')); }
  const o = join(dir, 'facts.json'); writeFileSync(o, same[0].raw); const r = await start(['swap', ll, o, String(e.swap), ...(e.with || []), resolve(here, t)], cwd, bin);
  const said = r.out.trim().split('\n').filter(l => /^(old|NEW) /.test(l)).slice(-7).join('; '), want = [2, 4, 6].map((v, i) => `old ${v} call ${i + 1}`).concat('NEW 3 call 101', [4, 5, 6].map(i => `NEW ${i * 3} call ${i}`)).join('; ');
  if (said !== want) throw new Error(`swapping while it runs: ${said || r.err.slice(-600)}`); console.log(`${name}: a function that a running program holds was replaced, and its counter went on (${took()})`);
} catch (e) { bad = 1; console.error(`${name}: ${e.message}`); }
process.exit(bad);
