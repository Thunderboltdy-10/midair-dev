// What a developer actually does, from an empty folder, using only the command line.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { project } from './kit.js';
import { versions } from '../examples/shop/versions.js';
const cli = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/cli.js');

test('init, release, run, release again: the running server updates itself and restarts new', { timeout: 300000 }, async () => {
  const p = project({ 'src/main.ts': versions[0].code }); fs.rmSync(path.join(p.dir, 'midair.json')); let c;
  const cmd = (...a) => { const r = spawnSync(process.execPath, [cli, ...a], { cwd: p.dir, encoding: 'utf8' }); return { code: r.status, out: r.stdout + r.stderr }; };
  const start = async () => { const port = 20000 + Math.floor(Math.random() * 30000); c = spawn(process.execPath, [cli, 'run'], { cwd: p.dir, env: { ...process.env, PORT: port }, stdio: 'ignore' }); const get = async (u) => { assert.equal(c.exitCode, null, 'the server died'); return (await fetch(`http://127.0.0.1:${port}${u}`, { headers: { connection: 'close' } })).json(); }; for (let i = 0; ; i++) try { await get('/'); return get; } catch (e) { if (i > 80) throw e; await new Promise((r) => setTimeout(r, 50)); } };
  try {
    assert.match(cmd('init').out, /midair.key/);
    const j = JSON.parse(fs.readFileSync(path.join(p.dir, 'midair.json'))); p.put('midair.json', JSON.stringify({ ...j, pollMs: 200 }));
    assert.match(cmd('release', '1.0.0').out, /Released 1.0.0/);
    let get = await start(); await get('/order'); assert.equal((await get('/')).v, 1);
    p.put('src/main.ts', versions[1].code); let r = cmd('release', '--rehearse'); assert.equal(r.code, 0, r.out); assert.match(r.out, /Rehearsed on a running 1.0.0/); assert.match(r.out, /Released 1.0.1/);
    const until = async (v) => { for (let i = 0; i < 1000; i++) { if ((await get('/')).v === v) return; await new Promise((q) => setTimeout(q, 50)); } assert.fail(`never reached ${v}`); };
    await until(2);
    p.put('src/main.ts', versions[2].code); r = cmd('release', '2.0.0'); assert.equal(r.code, 2); assert.match(r.out, /needs an answer.*'status'/); assert.ok(fs.existsSync(path.join(p.dir, 'midair/2.0.0.ts')));
    r = cmd('release', '2.0.0'); assert.equal(r.code, 1); assert.match(r.out, /still has a TODO/);
    p.put('midair/2.0.0.ts', versions[2].decisions); r = cmd('release', '2.0.0', '--rehearse'); assert.equal(r.code, 0, r.out);
    await until(3); assert.equal((await get('/get?i=0')).name, 'Ann Lee'); assert.equal((await get('/')).orders, 1);
    c.kill(); await new Promise((q) => c.on('exit', q)); get = await start(); assert.equal((await get('/')).v, 3);
  } finally { if (c && c.exitCode === null) { c.kill(); await new Promise((q) => { c.on('exit', q); setTimeout(q, 1000); }); } p.done(); }
});
