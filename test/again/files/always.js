// A program writes files when it starts and looks at one of them a thousand times a second. However often it is updated, that file is always there.
//   node always.js
import { away } from '../away.js'; import { spawn } from 'node:child_process'; import { mkdtempSync, writeFileSync } from 'node:fs'; import { join } from 'node:path'; import { tmpdir } from 'node:os'; import http from 'node:http'; import net from 'node:net';
const midair = process.env.MIDAIR ?? join(import.meta.dirname, '../../../rust/target/release/midair'); const wait = (n) => new Promise((r) => setTimeout(r, n)); const dir = mkdtempSync(join(tmpdir(), 'again-')); let bad = 0;
const free = () => new Promise((r) => { const s = net.createServer().listen(0, () => { const { port } = s.address(); s.close(() => r(port)); }); }); const port = await free();
const shop = (name) => `const fs = require('fs'), path = require('path'), http = require('http'), here = (f) => path.join(__dirname, 'data', f); fs.mkdirSync(here(''), { recursive: true }); for (let i = 0; i < 300; i++) fs.writeFileSync(here('f' + i), '${name} ' + i);
let looked = 0, gone = []; setInterval(() => { looked++; for (const f of ['f0', 'f150', 'f299']) try { fs.statSync(here(f)); if (!fs.readFileSync(here(f), 'utf8').startsWith('${name}')) gone.push(f + ' is not its own'); } catch (e) { gone.push(e.message); } }, 1);
http.createServer((q, a) => a.end('${name} ' + gone.length + ' times gone, ' + (gone[0] ?? 'never'))).listen(${port}, '127.0.0.1');`;
writeFileSync(join(dir, 'shop.js'), shop('V0')); let said = ''; const p = spawn(midair, [process.execPath, 'shop.js'], { cwd: dir, env: { ...process.env, MIDAIR_VERBOSE: 1 } }); for (const s of [p.stdout, p.stderr]) s.on('data', (d) => said += d);
const ask = () => new Promise((ok, no) => { const r = http.get({ port, host: '127.0.0.1', agent: false, timeout: 5000 }, (s) => { let b = ''; s.on('data', (d) => b += d); s.on('end', () => ok(b)); }); r.on('timeout', () => r.destroy(new Error('no answer'))); r.on('error', no); });
const took = []; try {
  for (let i = 0; ; i++) { try { await ask(); break; } catch (e) { if (i > 400) throw e; await wait(20); } }
  for (let n = 1; n <= 8; n++) { const was = said.split('updated in').length, at = Date.now(); writeFileSync(join(dir, 'shop.js'), shop('V' + n)); for (let i = 0; said.split('updated in').length === was; i++) { if (/did not work/.test(said) || Date.now() - at > 60000) throw new Error('nothing happened'); await wait(10); } took.push(Date.now() - at); await wait(50); const r = await ask(); if (r !== `V${n} 0 times gone, never`) throw new Error('it says ' + r); }
  console.log('always: 8 new versions, and none of them ever missed a file; ' + took.join(', ') + ' ms after the changes');
} catch (e) { bad = 1; console.log(e.message, said.slice(process.env.MIDAIR_LOUD ? -9000 : -1500)); } if (p.exitCode === null) { p.kill(); await new Promise((r) => p.on('exit', r)); } away(dir); process.exit(bad);
