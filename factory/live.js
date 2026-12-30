// Builds an interpreter with doors in it and shows that they do what they should: the language's own tests end as they do without them,
// also while their files are loaded again and again, and a running program takes on hundreds of new versions without losing anything.
//   node factory/live.js [name …]      after node factory/build.js
import { exec, execFile, spawnSync } from 'node:child_process';
import { existsSync, globSync, mkdtempSync, openSync, readFileSync, readSync, closeSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { run } from './run.js';

const here = import.meta.dirname, work = process.env.MIDAIR_WORK || join(here, 'work'), out = join(here, '../rust/target/release'), cc = process.env.MIDAIR_CC || 'clang-18';
process.env.MIDAIR_BRIDGE ??= join(work, 'bridge');
const all = JSON.parse(readFileSync(join(here, 'languages.json'), 'utf8')), names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(all).filter(n => all[n].live);
const sh = (cmd, cwd, env) => { const r = spawnSync('sh', ['-c', cmd], { cwd, env: { ...process.env, ...env }, encoding: 'utf8', maxBuffer: 1 << 28 }); if (r.status) throw new Error(`${cmd}\n${(r.stdout + r.stderr).slice(-3000)}`); return r.stdout; };
async function many(l, n, f) { const o = []; let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < l.length) { const k = i++; o[k] = await f(l[k]); } })); return o; }
const plain = (bin, args, cwd) => new Promise(done => execFile(bin, args, { cwd, timeout: 300_000, maxBuffer: 1 << 28 }, (e, out, err) => done({ code: e ? e.code ?? e.signal : 0, out, err })));
const go = (cmd, cwd) => new Promise((done, no) => exec(cmd, { cwd, maxBuffer: 1 << 28 }, (e, out, err) => e ? no(new Error(`${cmd}\n${(out + err).slice(-3000)}`)) : done(out)));
const starts = (f, magic) => { const b = Buffer.alloc(magic.length), h = openSync(f, 'r'); readSync(h, b, 0, b.length, 0); closeSync(h); return b.toString('latin1') === magic; };
/** What else the program was put together with: libraries, and whatever was not in LLVM form. */
const rest = real => { const [cwd, ...l] = readFileSync(real + '.link', 'utf8').trimEnd().split('\n'); return l.flatMap((a, i) => l[i - 1] === '-o' ? [] : /^-(l|L|pthread|rdynamic)/.test(a) || /^-Wl,(-E|--export-dynamic|-rpath)/.test(a) ? [a] : /\.o$/.test(a) && !starts(resolve(cwd, a), 'BC\xC0\xDE') ? [resolve(cwd, a)] : []).map(x => `'${x}'`).join(' '); };
/** Runs a program while `edit` changes it every now and then. */
const live = (bin, args, cwd, every, edit) => new Promise(done => { const said = []; let out = '', err = '', n = 0; const c = run(bin, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], say: o => said.push(o) }); c.stdout.on('data', d => out += d); c.stderr.on('data', d => err += d); const t = setInterval(() => edit(++n), every), stop = setTimeout(() => c.kill('SIGKILL'), 300_000); c.on('exit', () => { clearInterval(t); clearTimeout(stop); }); c.on('close', (code, sig) => done({ code: code ?? sig, out, err, said, n })); });

let bad = 0; for (const name of names) try {
  const e = all[name], dir = join(work, name), l = e.live, real = join(dir, e.program), cwd = join(dir, e.in), bin = join(dirname(real), name + '.doors'), t0 = Date.now(), took = () => `${Math.round((Date.now() - t0) / 1000)} s`;
  sh(`'${out}/midair-read' doors '${name}.ll' '${bin}.ll' ${[...(e.with || []), existsSync(join(here, l.show)) ? join(here, l.show) : l.show].map(x => `'${x}'`).join(' ')} > '${bin}.txt'`.replace(`'${name}.ll'`, `'${join(dir, name)}.ll'`), cwd, { MIDAIR_AS: real });
  if (statSync(bin + '.ll').size < 4e7) sh(`${cc} -O2 -Wno-override-module -c '${bin}.ll' -o '${bin}.0.o'`, dir);
  else { const n = cpus().length; sh(`opt-18 -passes=strip '${bin}.ll' -o '${bin}.bc' && llvm-split-18 -j${n} '${bin}.bc' -o '${bin}.part'`, dir); await Promise.all(Array.from({ length: n }, (_, i) => go(`${cc} -O2 -Wno-override-module -x ir -c '${bin}.part${i}' -o '${bin}.${i}.o'`, dir))); }
  sh(`${cc} -fuse-ld=lld '${bin}'.[0-9]*.o ${rest(real)} '${out}/libmidair_inside.a' -o '${bin}' -rdynamic -lm -ldl -lpthread`, dir); console.log(`${name}: built with doors (${took()})`);
  // Its own tests, as they are, and once more while their files keep being saved with an empty line more or less.
  const args = [...(l['tests with'] || e['check with'] || e.with || [])], files = (l.tests || e.check).flatMap(p => globSync(p, { cwd }).sort()); let versions = 0;
  const no = (await many(files, cpus().length, async f => {
    const a = await plain(real, [...args, f], cwd), b = await plain(bin, [...args, f], cwd); if (a.code !== b.code) return `${f}: ended with ${b.code}, not ${a.code}\n${b.err.slice(-500)}`;
    const text = readFileSync(join(cwd, f), 'utf8'), g = join(cwd, f); try { const c = await live(bin, [...args, f], cwd, 15, n => { writeFileSync(g + '.new', text + '\n'.repeat(n % 2)); renameSync(g + '.new', g); }); versions += c.said.filter(o => o.is === 'done').length; if (a.code !== c.code) { const but = l['may differ']?.[f]; if (but) { console.log(`${name}: ${f} ended with ${c.code}, not ${a.code}, while it was loaded again and again: it ${but}`); return; } return `${f}: ended with ${c.code}, not ${a.code}, while it was loaded again and again\n${c.err.slice(-500)}`; } } finally { writeFileSync(g, text); }
  })).filter(Boolean); console.log(`${name}: ${files.length - no.length} of ${files.length} of its own test programs end the same way with doors; while they ran, their files were loaded again ${versions} times (${took()})`); if (no.length) throw new Error(no.join('\n'));
  // A program that checks its own numbers, while everything in it that says 1000 becomes 1001, 1002, …
  const src = globSync(`live/${name}.*`, { cwd: here })[0], text = readFileSync(join(here, src), 'utf8');
  for (const way of l.ways) { const d = mkdtempSync(join(tmpdir(), 'midair-live-')), f = join(d, 'app' + extname(src)); writeFileSync(f, text); const r = await live(bin, [...(e.with || []), f, ...(way ? [way] : [])], d, 25, n => { writeFileSync(f + '.new', text.replaceAll('1000', String(1000 + n))); renameSync(f + '.new', f); }); rmSync(d, { recursive: true });
    const seen = +(/^ok (\d+) versions/m.exec(r.out)?.[1] || 0), us = r.said.filter(o => o.is === 'done').map(o => o.us).sort((a, b) => a - b); if (r.code || seen < 50) throw new Error(`${way} ended with ${r.code} after ${seen} of ${r.n} versions\n${r.out.slice(-300)}${r.err.slice(-900)}\n${JSON.stringify(r.said.slice(-2))}`);
    console.log(`${name}: ${way ? way + ': ' : ''}a running program took on ${seen} of ${r.n} versions and lost nothing; the program stood still for ${(us[us.length >> 1] / 1000).toFixed(1)} ms each time (${took()})`); }
} catch (e) { bad = 1; console.error(`${name}: ${e.message}`); }
process.exit(bad);
