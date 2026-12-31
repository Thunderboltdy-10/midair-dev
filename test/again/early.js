// A file changes right after the program has read it, before midair had time to look at it itself. The program had only asked whether it is there first, as many do.
//   node early.js
import { away } from './away.js'; import { spawn } from 'node:child_process'; import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs'; import { join } from 'node:path'; import { tmpdir } from 'node:os';
const midair = process.env.MIDAIR ?? join(import.meta.dirname, '../../rust/target/release/midair'); const wait = (n) => new Promise((r) => setTimeout(r, n)); const dir = mkdtempSync(join(tmpdir(), 'again-')); let bad = 0;
writeFileSync(join(dir, 'word.txt'), 'ONE'); writeFileSync(join(dir, 'main.js'), `const fs = require('fs'); setTimeout(() => { if (fs.existsSync('word.txt')) console.log('it says ' + fs.readFileSync('word.txt')); }, 500); setInterval(() => {}, 1000);`);
let said = ''; const p = spawn(midair, [process.execPath, 'main.js'], { cwd: dir }); for (const s of [p.stdout, p.stderr]) s.on('data', (d) => said += d);
try { await wait(400); process.kill(p.pid, 'SIGSTOP'); await wait(500); writeFileSync(join(dir, 'word.txt'), 'TWO!'); await wait(50); process.kill(p.pid, 'SIGCONT'); for (let i = 0; !/updated in/.test(said); i++) { if (i > 500) throw new Error('nobody noticed: ' + said); await wait(10); } console.log('early: noticed what was changed right after it was read'); } catch (e) { bad = 1; console.log(e.message); }
p.kill(); await new Promise((r) => p.on('exit', r)); away(dir); process.exit(bad);
