import test from 'node:test';
import assert from 'node:assert/strict';
import { project } from './kit.js';

test('several releases in a row, closures and data from every one of them', async () => {
  const v = (n, f, body) => `export interface T { a: number${f} }\nexport function make() { let x = 1; ${n > 2 ? 'let y = 50;' : ''} const t: T = { a: 1${n > 1 ? ', b: 2' : ''}${n > 2 ? ", c: 'c'" : ''} }; return { go() { ${body} }, t }; }`;
  const p = project({ 'src/main.ts': v(1, '', 'return [x++, t.a];') });
  try {
    p.release();
    p.release({ 'src/main.ts': v(2, '; b: number', 'return [x++, t.a, t.b];') }, `export default { shapes: { 'src/main.ts#T': { up: () => ({ b: 20 }) } } };`);
    p.release({ 'src/main.ts': v(3, '; b: number; c: string', 'x++; y++; return [x, y, t.a, t.b, t.c];') }, `export default { shapes: { 'src/main.ts#T': { up: () => ({ c: 'cc' }) } } };`);
    const out = await p.run(async ({ app, update, say, live }) => { const a = app.make(); a.go(); await update(); const b = app.make(); say([a.go(), b.go()]); await update(); say([a.go(), b.go(), app.make().go()]); say(live.version); });
    assert.deepEqual(out[0], [[2, 1, 20], [1, 1, 2]]);
    assert.deepEqual(out[1], [[4, 51, 1, 20, 'cc'], [3, 51, 1, 2, 'cc'], [2, 51, 1, 2, 'c']]);
    assert.equal(out[2], '3.0.0');
  } finally { p.done(); }
});

test('code-only updates can be undone', async () => {
  const p = project({ 'src/main.ts': `export function f() { return 1; }\nexport class C { m() { return 1; } }` });
  try {
    p.release(); p.release({ 'src/main.ts': `export function f() { return 2; }\nexport class C { m() { return 2; } }` }); p.release({ 'src/main.ts': `export function f() { return 3; }\nexport class C { m() { return 3; } }` });
    const out = await p.run(async ({ app, update, say, live }) => { const c = new app.C(); await update(); await update(); say([app.f(), c.m()]); live.rollback(); say([app.f(), c.m(), live.version]); await update(3); say([app.f(), c.m()]); });
    assert.deepEqual([...out], [[3, 3], [2, 2, '2.0.0'], [3, 3]]);
  } finally { p.done(); }
});
