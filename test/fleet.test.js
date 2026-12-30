import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { project } from './kit.js';
import { serve } from '../src/fleet/server.js';

const drive = `async ({ app, host, say, sleep, live }) => { await sleep(+(process.env.LATE ?? 0));
  // Only members that have joined can switch together, so wait for all three.
  for (let n = 0; n < 3;) { await sleep(50); n = (await (await fetch(new URL('/fleet', host.cfg.updates), { headers: { authorization: 'Bearer secret' } })).json()).members.length; }
  let ready = 0; live.on((e) => { if (e.type === 'ready') ready = Date.now(); }); const seen = []; const t = setInterval(() => { const f = app.f(); if (seen.at(-1)?.[0] !== f) seen.push([f, Date.now()]); }, 1); const r = await host.check().then(() => 'ok', (e) => e.message); await sleep(300); clearInterval(t); say([r, live.version, seen, ready]); }`;
async function fleet(breakOne) {
  const p = project({ 'src/main.ts': `export function f() { return 1; }` }); let s;
  try {
    s = await serve({ dir: path.join(p.dir, 'releases'), token: 'secret' });
    p.put('midair.json', JSON.stringify({ app: 'test', updates: s.url, pollMs: 1e9, fleet: { url: s.url, name: 'eu' } }));
    p.release(); p.release({ 'src/main.ts': `const bad = globalThis.process.env.BREAK === '1' ? (() => { throw new Error('no disk'); }) : () => 0;\nconst z = bad();\nexport function f() { return 2 + z; }` });
    const one = (env) => p.run(drive, { env: { MIDAIR_FLEET_TOKEN: 'secret', ...env } });
    return await Promise.all([one({}), one({}), one(breakOne ? { FAIL_PREPARE: '1' } : {})]);
  } finally { s?.close(); p.done(); }
}
test('a fleet switches together', async () => {
  const r = await fleet(false); const at = r.map((x) => x[0][2][1][1]);
  for (const x of r) assert.deepEqual(x[0].slice(0, 2), ['ok', '2.0.0']);
  // Nobody before the last one was ready, and then all of them. How close together depends on the computer.
  const ready = Math.max(...r.map((x) => x[0][3])); assert.ok(ready > 0 && Math.min(...at) >= ready, `switched ${ready - Math.min(...at)} ms before everyone was ready`);
  assert.ok(Math.max(...at) - Math.min(...at) < 5000, `spread ${Math.max(...at) - Math.min(...at)}ms`);
});
test('if one member cannot prepare, nobody switches', async () => {
  const r = await fleet(true);
  for (const x of r) { assert.equal(x[0][1], '1.0.0'); assert.equal(x[0][2].length, 1); }
});
