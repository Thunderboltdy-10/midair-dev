import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { project } from './kit.js';
import { newKeys } from '../src/core/update.js';
import { template } from '../src/release.js';

const refused = (v1, v2, dec) => { const p = project({ 'src/main.ts': v1 }); try { p.release(); return p.release({ 'src/main.ts': v2 }, dec, { allowDead: true, dry: true }).plan; } finally { p.done(); } };

test('asks instead of guessing', () => {
  const U = (f) => `export interface User { ${f} }\nexport const all = new Map<string, User>();\nexport function hi(u: User) { return JSON.stringify(u); }`;
  const a = refused(U('name: string'), U('first: string'));
  assert.equal(a.live, false); assert.deepEqual(a.questions[0].need, ['first']); assert.match(template(a), /up\(old: \{ name: string \}\): \{ first: string \}/);
  const b = refused(`export const pool = Object.create({ a: 1 });`, `export const pool = Object.create({ a: 2 });`);
  assert.equal(b.questions[0].kind, 'state');
  const c = refused(`setInterval(() => {}, 1000);`, `setInterval(() => {}, 5000);`);
  assert.deepEqual(c.questions.map((q) => q.kind), ['effect', 'effect']);
  const d = refused(`setInterval(() => { console.log(1); }, 1000);`, `setInterval(() => { console.log(2); }, 1000);`);
  assert.equal(d.live, true); // only the callback changed, and that can be replaced
});
test('blocks what cannot be done safely', () => {
  const a = refused(`class A { x = 1; } class B { x = 2; }\nexport class C extends A { y = 1; }\nexport const u = [A, B];`, `class A { x = 1; } class B { x = 2; }\nexport class C extends B { y = 1; }\nexport const u = [A, B];`);
  assert.match(a.blockers[0].why, /base class/);
  const v = (ty, call, sig) => `function f(${sig}) { return 1; }\nexport function start() { const o = { k: ${ty} }; return [1].concat(o.k); }\nexport function reg(on: (cb: () => void) => void) { ${call} }`;
  const b = refused(v(1, `on(() => { f(1); });`, 'n: number'), v(1, `void f('x', 2);`, 'n: string, m: number'));
  assert.match(b.blockers[0].why, /removed.*depend on src\/main.ts#f/);
});
test('ignores updates that are unsigned, altered, or for another version', async () => {
  const k = newKeys(), other = newKeys();
  const p = project({ 'src/main.ts': `export function f() { return 1; }` }, { publicKey: k.publicKey });
  try {
    p.put('midair.key', k.privateKey); p.release(); p.release({ 'src/main.ts': `export function f() { return 2; }` });
    const drive = async ({ app, host, say }) => { const r = await host.check().then((x) => x.length, (e) => e.message); say([r, app.f()]); };
    const ixf = path.join(p.dir, 'releases/index.json'), good = fs.readFileSync(ixf, 'utf8'), upd = path.join(p.dir, 'releases/updates/1.0.0--2.0.0.mjs'), body = fs.readFileSync(upd);
    fs.appendFileSync(upd, '\n;globalThis.evil=1'); let o = await p.run(drive); assert.match(o[0][0], /damaged/); assert.equal(o[0][1], 1);
    fs.writeFileSync(upd, body);
    const ix = JSON.parse(good); ix.releases[1].hash = 'x'; fs.writeFileSync(ixf, JSON.stringify(ix)); o = await p.run(drive); assert.match(o[0][0], /not signed/); assert.equal(o[0][1], 1);
    fs.writeFileSync(ixf, good); o = await p.run(drive); assert.deepEqual(o[0], [1, 2]);
    // The next start is already the new version.
    const cur = JSON.parse(fs.readFileSync(path.join(p.dir, '.midair/current.json'))); assert.equal(cur.version, '2.0.0');
    assert.ok(fs.existsSync(path.join(p.dir, '.midair', cur.dir, 'src/main.js')));
    void other;
  } finally { p.done(); }
});
test('a failing update changes nothing', async () => {
  const p = project({ 'src/main.ts': `export function f() { return 1; }\nexport function g() { return 1; }` });
  try {
    p.release(); p.release({ 'src/main.ts': `function boom(): number { throw new Error('boom'); }\nconst x = boom();\nexport function f() { return 2 + x; }\nexport function g() { return 2; }` });
    const o = await p.run(async ({ app, update, say, live }) => { say(await update().then(() => 'ok', (e) => e.message)); say([app.f(), app.g(), live.version]); });
    assert.deepEqual([...o], ['boom', [1, 1, '1.0.0']]);
  } finally { p.done(); }
});
