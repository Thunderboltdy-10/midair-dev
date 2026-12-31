// Programs that are started through the system's own programs, and that have the system's programs work for them. A Mac lets nobody into those.
import { spawn, execFileSync } from 'node:child_process'; import fs from 'node:fs'; import http from 'node:http'; import net from 'node:net'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url)), midair = path.join(here, '../../../rust/target/release/midair'), wait = (n) => new Promise((r) => setTimeout(r, n));
const ways = { sh: ['sh', '-c', 'echo starts; exec ./app'], script: ['./run.sh'], env: ['/usr/bin/env', 'KIND=x', './app'], make: ['make', '-s', 'run'], child: ['/bin/sh', '-c', './app; echo ended'] }; let bad = 0;
const free = () => new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
const ask = (port) => new Promise((ok, no) => http.get({ port, host: '127.0.0.1', agent: false, timeout: 20000 }, (r) => { let b = ''; r.on('data', (d) => b += d); r.on('end', () => ok(b)); }).on('error', no));
for (const [name, [c, ...a]] of Object.entries(ways)) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'through-'))), source = fs.readFileSync(path.join(here, 'app.c'), 'utf8'); const build = (t) => { fs.writeFileSync(path.join(dir, 'app.c'), t); execFileSync('cc', ['-o', 'app.new', 'app.c'], { cwd: dir }); fs.renameSync(path.join(dir, 'app.new'), path.join(dir, 'app')); };
  build(source); fs.writeFileSync(path.join(dir, 'run.sh'), '#!/bin/sh\nif [ -t 0 ]; then echo typed; fi\n./app "$@"\n', { mode: 0o755 }); fs.writeFileSync(path.join(dir, 'Makefile'), 'run:\n\t./app\n');
  const port = await free(); let said = '', ended; const p = spawn(midair, [c, ...a], { cwd: dir, env: { ...process.env, PORT: port } }); for (const s of [p.stdout, p.stderr]) s.on('data', (d) => said += d); p.on('exit', (c) => ended = c ?? 'a signal');
  try {
    for (let i = 0; ; i++) { if (ended !== undefined || i > 600) throw new Error(`it never opened (${ended})`); if (await ask(port).then((x) => x === 'ONE 1 1 3 0' || Promise.reject(new Error(`the first answer is ${x}`)), (e) => e.code ? false : Promise.reject(e))) break; await wait(25); }
    for (let i = 2; i < 5; i++) { const g = await ask(port), w = `ONE ${i} ${i} 3 0`; if (g !== w) throw new Error(`${g} instead of ${w}`); } build(source.replace('ONE', 'TWO')); const from = Date.now(); while (!/updated in|did not work/.test(said)) { if (Date.now() - from > 20000) throw new Error('nothing happened'); await wait(5); }
    for (let i = 5; i < 8; i++) { const g = await ask(port), w = `TWO ${i} ${i} 3 0`; if (g !== w) throw new Error(`${g} instead of ${w}`); } for (const f of ['visits.txt', 'piped.txt']) { const n = fs.readFileSync(path.join(dir, f), 'utf8').split('\n').length - 1; if (n !== 7) throw new Error(`${f} has ${n} lines instead of 7`); }
    console.log(`${name}: updated, and what the system's programs did for it was done once`);
  } catch (e) { bad++; console.log(`${name}: ${e.message}\n${said.slice(-1200)}`); } finally { if (ended === undefined) { p.kill('SIGTERM'); for (let i = 0; i < 100 && ended === undefined; i++) await wait(100); if (ended === undefined) { bad++; console.log(`${name}: it does not end`); p.kill('SIGKILL'); } } fs.rmSync(dir, { recursive: true, force: true }); }
}
process.exit(bad ? 1 : 0);
