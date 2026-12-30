// What the tests of compiled languages share: a program that is started, told what to do through its input, and
// updated while it runs.
import { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { release as releases } from '../src/native.js';

export const folder = (name) => { const root = fs.mkdtempSync(path.join(os.tmpdir(), name)); after(() => process.env.MIDAIR_KEEP ?? fs.rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })); return (...n) => path.join(root, ...n); };
export const start = (file) => {
  const p = spawn(file, { stdio: 'pipe' }); let buf = '', err = '', wait = []; p.stderr.on('data', (d) => (err += d)); p.stdout.on('data', (d) => { buf += d; for (let i; (i = buf.indexOf('\n')) >= 0; ) { wait.shift()?.[0](buf.slice(0, i).trim()); buf = buf.slice(i + 1); } }); p.on('exit', (c) => { for (const w of wait) w[1](new Error(`ended with ${c > 255 ? `0x${c.toString(16)}` : c}: ${err}`)); wait = []; });
  return { ask: (l) => new Promise((ok, no) => { if (p.exitCode !== null) return no(new Error(`ended with ${p.exitCode}: ${err}`)); wait.push([ok, no]); p.stdin.write(`${l}\n`); }), end: () => new Promise((ok) => { if (p.exitCode !== null || p.signalCode) return ok(); p.on('close', ok); p.kill(); }), /** Lets it close by itself, with everything it does on its way out. */ close: () => new Promise((ok) => { if (p.exitCode !== null) return ok(p.exitCode); p.on('close', (c) => ok(c)); p.stdin.end(); }), err: () => err };
};
export const kit = (dir, build) => {
  let made = 0; const release = (a, b, how = {}) => { const to = dir(`u${++made}`), r = releases(a, b, to, { all: true, ...how }); if (process.env.MIDAIR_WHY) console.log(r); return { to, ...r, said: [...r.says, r.said].join('\n') }; };
  /** Starts the first version and brings in the rest one by one, asking the same questions in each. */
  const live = async (versions, ...asks) => { const files = await Promise.all(versions.map((v) => build(v))), app = start(files[0]), out = [], said = []; try { for (let i = 0; i < files.length; i++) { if (i) { const r = release(files[i - 1], files[i]); said.push(r.said); assert.match(await app.ask(`update ${r.to}`), /^ok/, r.said); } const l = []; for (const a of asks) l.push(await app.ask(a)); out.push(l); if (process.env.MIDAIR_WHY) console.log(l); } assert.equal(await app.close(), 0, app.err()); return { out, said, err: app.err() }; } finally { await app.end(); } };
  return { release, live };
};
