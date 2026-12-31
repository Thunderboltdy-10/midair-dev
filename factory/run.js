// Runs a program with an interpreter that has doors in it (factory/live.js makes them), and lets it know when one of its files is saved.
//   node factory/run.js <interpreter> [arguments …] <program>
import { spawn } from 'node:child_process';
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync, statSync, watch, writeFileSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';

const words = { done: o => o.changed ? `updated, ${o.changed} function${o.changed > 1 ? 's' : ''} changed` : 'nothing that runs has changed', waits: () => 'waiting for a function that is still running', cannot: o => `needs a restart: ${o.why || 'a function uses other variables from around it than before'}`, stays: () => 'fine by itself, but it goes together with the other files, so nothing was changed', broken: () => 'does not load; the program goes on as it was' };
/** Starts a program. `say` is told everything that happens to it. */
export function run(bin, args, { say = () => {}, ...more } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'midair-')), door = join(dir, 'door'), log = join(dir, 'log'); writeFileSync(door, Buffer.alloc(4096), { mode: 0o600 }); writeFileSync(log, '', { mode: 0o600 });
  const fd = openSync(door, 'r+'), saved = () => { clearTimeout(wait); wait = setTimeout(() => writeSync(fd, Buffer.from([1]), 0, 1, 0), 15); }, child = spawn(bin, args, { stdio: 'inherit', ...more, env: { ...process.env, ...more.env, MIDAIR: dir } }), files = new Map(), dirs = new Map(); let at = 0, wait; // a file that is being written is not finished yet: wait until it has been quiet for a moment
  // Editors often write a new file and put it in the place of the old one, so it is the folder that is watched.
  const look = () => { const b = readFileSync(log), end = b.lastIndexOf(10) + 1; for (const l of b.subarray(at, end).toString().split('\n')) if (l) { const o = JSON.parse(l); say(o); if (o.runs) { const f = resolve(more.cwd || '.', o.runs), d = dirname(f); files.set(f, 1); if (!dirs.has(d)) try { dirs.set(d, watch(d, (_, n) => { if (!n || files.has(join(d, n.toString()))) saved(); }).on('error', () => dirs.delete(d))); } catch (e) { /* What ran from there is gone already, so nobody can change it any more. */ if (e.code !== 'ENOENT') throw e; } } } at = Math.max(at, end); };
  const w = watch(log, look), t = setInterval(look, 200); // the system does not promise to tell about every write
  child.on('exit', () => { clearInterval(t); clearTimeout(wait); w.close(); look(); for (const x of dirs.values()) x.close(); closeSync(fd); rmSync(dir, { recursive: true }); }); return child;
}
if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) { const [bin, ...args] = process.argv.slice(2); const c = run(bin, args, { say: o => { if (o.is) console.error(`midair: ${basename(o.file)}: ${words[o.is](o)}${o.start && o.is === 'done' ? '; its first lines have changed too, those only run at the start' : ''}`); } }); c.on('exit', (n, s) => process.exit(s ? 1 : n)); }
