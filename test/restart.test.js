import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { project } from './kit.js';

test('an upgraded package needs a restart, and the new build is ready for it', async () => {
  const p = project({ 'src/main.ts': `export function f() { return 1; }` });
  const lib = (v) => { p.put('node_modules/tiny/package.json', JSON.stringify({ name: 'tiny', version: v })); p.put('package.json', '{"type":"module","dependencies":{"tiny":"*"}}'); };
  try {
    lib('1.0.0'); p.release(); lib('1.1.0');
    const r = p.release({ 'src/main.ts': `export function f() { return 2; }` }, null, { allowDead: true });
    assert.match(r.plan.blockers[0].why, /1.0.0 to 1.1.0/); assert.equal(r.update, null);
    const o = await p.run(async ({ app, host, live, say }) => { const seen = []; live.on((e) => seen.push(e.type)); await host.check(); await host.check(); say([app.f(), live.version, seen]); });
    assert.deepEqual(o[0], [1, '1.0.0', ['restart-required']]);
    assert.equal(JSON.parse(fs.readFileSync(path.join(p.dir, '.midair/current.json'))).version, '2.0.0');
  } finally { fs.rmSync(path.join(p.dir, 'node_modules/tiny'), { recursive: true }); p.done(); }
});
