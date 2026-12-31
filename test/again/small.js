// A program that starts one small program after another, and prints something at the end. A new version has to be through with all of that before it takes
// over: if it is taken for ready too early, what it prints at the end comes out once more.
import { spawn } from 'node:child_process'; import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join, resolve } from 'node:path';
const midair = resolve(import.meta.dirname, '../../rust/target/release/midair'), wait = (n) => new Promise((r) => setTimeout(r, n)); let bad = 0;
for (const [name, one] of [['short', 'true_ () { /bin/sh -c :; }; true_'], ['asleep', 'sleep 0.001']]) {
  const dir = mkdtempSync(join(tmpdir(), 'small-')); writeFileSync(join(dir, 'what.txt'), '0'); writeFileSync(join(dir, 'run.sh'), `n=0; while [ $n -lt 150 ]; do ${one}; n=$((n+1)); done; echo "through $(cat what.txt)"; sleep 1000 & wait\n`);
  let out = '', err = ''; const p = spawn(midair, ['sh', 'run.sh'], { cwd: dir, env: { ...process.env, MIDAIR_VERBOSE: 1 }, stdio: ['pipe', 'pipe', 'pipe'] }); p.stdout.on('data', (d) => out += d); p.stderr.on('data', (d) => err += d);
  const till = async (what, f) => { for (const from = Date.now(); !f();) { if (Date.now() - from > 60000) throw new Error(`${what}: ${out}${err.slice(-800)}`); await wait(2); } };
  try { await till('it never got through', () => out.includes('through 0')); const n = 8; for (let i = 1; i <= n; i++) { await wait(100); writeFileSync(join(dir, 'what.txt'), String(i)); await till(`update ${i} never came`, () => (err.match(/updated in/g) ?? []).length >= i); await wait(30); if (out !== 'through 0\n') throw new Error(`after update ${i} it had printed ${JSON.stringify(out)}`); } console.log(`${name}: ${n} new versions took over, each of them after it had started all of 150 small programs`); }
  catch (e) { bad++; console.log(`${name}: ${e.message}`); } finally { p.kill(); await new Promise((ok) => p.exitCode !== null || p.signalCode ? ok() : p.on('exit', ok)); rmSync(dir, { recursive: true, force: true, maxRetries: 9 }); }
}
process.exit(bad ? 1 : 0);
