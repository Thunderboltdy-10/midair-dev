// Whether functions that never end can be updated without going wrong: a language's own tests, over and over in one main loop, while
// variables that nobody uses come and go in it. Every such version has to do exactly the same, so whatever goes wrong is midair's fault.
//   node factory/shake.js <name> [seed]      after node factory/live.js <name>
import { execFile } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { run } from './run.js';

const here = import.meta.dirname, work = process.env.MIDAIR_WORK || join(here, 'work'), [name, first = '1'] = process.argv.slice(2), e = JSON.parse(readFileSync(join(here, 'languages.json'), 'utf8'))[name], l = e.live.shake;
const dir = join(work, name), bin = join(dirname(join(dir, e.program)), name + '.doors'), sum = { made: 0, over: 0 }, why = {};
async function shake(f, seed) {
  const rnd = n => (seed = (seed * 1103515245 + 12345) & 0x7fffffff, (seed >> 8) % n), cwd = mkdtempSync(join(tmpdir(), 'midair-shake-')); cpSync(join(dir, e.in), cwd, { recursive: true }); const g = join(cwd, f);
  const own = readFileSync(g, 'latin1').replace(/^#.*/, ''), make = (at, seconds) => { const x = (l.loop[0] + own + '\n' + l.loop[1].replace('#', seconds)).split('\n'); for (const i of at) x[i] = l.spare.replaceAll('#', i) + x[i]; return Buffer.from(x.join('\n'), 'latin1'); };
  // Only what makes no difference to the ordinary interpreter may come and go: a line can also be inside of a text.
  const well = at => new Promise(done => { const h = join(cwd, `try${++tries}`); writeFileSync(h, make(at, 0)); execFile(join(dir, e.program), [h], { cwd, timeout: 60_000, maxBuffer: 1 << 28 }, (err, out) => done(!err && out.includes('all rounds'))); }); let tries = 0;
  const only = async at => !at.length || await well(at) ? at : at.length === 1 ? [] : [...await only(at.slice(0, at.length >> 1)), ...await only(at.slice(at.length >> 1))];
  const n = own.split('\n').length, some = [...new Set(Array.from({ length: 120 }, () => 1 + rnd(n - 1)))], good = await only(some);
  const versions = Array.from({ length: 40 }, () => make(good.filter(() => rnd(6) === 0), 6)); let out = '', at = 0, made = 0, over = 0; writeFileSync(g, make([], 6));
  const code = await new Promise(done => { const c = run(bin, [f], { cwd, stdio: ['ignore', 'pipe', 'pipe'], say: o => { if (o.is === 'done') made++; over += o.turned || 0; if (o.says) { const s = o.says.replace(/\b[a-z]\d+/g, 'one'); why[s] = (why[s] || 0) + 1; } } }); c.stdout.on('data', d => out += d); c.stderr.on('data', d => out += d);
    const t = setInterval(() => { writeFileSync(g + '.new', versions[at++ % 40]); renameSync(g + '.new', g); }, 40), k = setTimeout(() => c.kill('SIGKILL'), 90_000); c.on('close', (n, s) => { clearInterval(t); clearTimeout(k); done(n ?? s); }); });
  rmSync(cwd, { recursive: true }); sum.made += made; sum.over += over; console.log(`  ${f}: ${good.length} places, ${made} versions, ${over} times the main loop itself went on in new code`); return code === 0 && out.includes('all rounds') ? null : `${f} ended with ${code}\n${out.slice(-600)}`;
}
const bad = (await Promise.all(l.tests.map((f, i) => shake(f, +first + i)))).filter(Boolean);
console.log(`${name}: ${l.tests.length - bad.length} of ${l.tests.length} main loops went on without a mistake; ${sum.made} versions were taken on, ${sum.over} times by the main loop itself`); for (const [s, n] of Object.entries(why).sort((a, b) => b[1] - a[1])) console.log(`  not at that moment, ${n} times: ${s}`);
if (bad.length || !sum.over) { console.error(bad.join('\n') || 'no main loop was ever updated'); process.exit(1); }
