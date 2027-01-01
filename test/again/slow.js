// The new version needs much longer to start than the old one did, so its clock is ahead of all that came in soon after the start. What was rung between two of those
// things has to be rung between them all the same.
import { away } from './away.js'; import { spawn } from 'node:child_process'; import fs from 'node:fs'; import http from 'node:http'; import net from 'node:net'; import os from 'node:os'; import path from 'node:path';
const midair = path.join(import.meta.dirname, '../../rust/target/release/midair'), wait = (n) => new Promise((r) => setTimeout(r, n)), free = () => new Promise((r) => { const s = net.createServer().listen(0, () => { const { port } = s.address(); s.close(() => r(port)); }); });
const app = `const LONG = 0, NAME = 'ONE'; const t = Date.now(); while (Date.now() - t < LONG); const did = []; require('http').createServer((q, r) => { did.push(q.url); if (q.url === '/set') setTimeout(() => did.push('rang'), 40); if (q.url === '/tick') { const i = setInterval(() => did.push('tick'), 100); setTimeout(() => clearInterval(i), 260); } r.end(NAME + ' ' + did.join()); }).listen(process.env.PORT, '127.0.0.1');`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slow-')), port = await free(), file = path.join(dir, 'app.js'); fs.writeFileSync(file, app); let said = '';
const p = spawn(midair, ['node', 'app.js'], { cwd: dir, env: { ...process.env, PORT: port } }); for (const s of [p.stdout, p.stderr]) s.on('data', (d) => said += d);
const get = (at) => new Promise((r, no) => http.get({ port, host: '127.0.0.1', path: at, agent: false }, (s) => { let b = ''; s.on('data', (d) => b += d); s.on('end', () => r(b)); }).on('error', no)); let bad = 0;
try {
  for (let i = 0; ; i++) try { await get('/'); break; } catch (e) { if (i > 400) throw e; await wait(5); }
  for (let i = 0; i < 4; i++) { await get('/set'); await wait(80); await get('/get'); await get('/tick'); await wait(340); await get('/get'); } const was = await get('/end');
  await wait(600); fs.writeFileSync(file, app.replace('LONG = 0', 'LONG = 700').replace("'ONE'", "'TWO'")); for (let i = 0; !/updated in/.test(said); i++) { if (i > 4000 || /did not work/.test(said)) throw new Error('it was not updated'); await wait(5); }
  const now = await get('/end'), want = was.replace('ONE', 'TWO') + ',/end'; if (now !== want) throw new Error(`it says\n  ${now}\n  instead of\n  ${want}`); console.log(`slow: all that rang did so between the same two things, though the new version started 700 ms later; ${/updated in (\d+)/.exec(said)[1]} ms`);
} catch (e) { bad = 1; console.log(`slow: ${e.message}\n${said.slice(-900)}`); } finally { p.kill(); await new Promise((r) => p.exitCode !== null || p.signalCode ? r() : p.on('exit', r)); await away(dir); } process.exit(bad);
