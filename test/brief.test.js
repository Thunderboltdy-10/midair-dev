// Which functions can still be called after the call that made them has returned, and what newer code may assume about their variables.
import test from 'node:test';
import assert from 'node:assert/strict';
import { project } from './kit.js';

const each = `export function each<T>(l: T[], f: (x: T) => void) { if (typeof f !== 'function') return; for (const x of l) f(x); }\nexport const twice = (f: () => void) => { each([1, 2], () => f()); };\nconst kept: (() => void)[] = []; export function keep(f: () => void) { kept.push(f); } export const run = () => kept.forEach((f) => f());\n`;
test('a callback that cannot outlive the call never stands in the way', async () => {
  const p = project({ 'src/each.ts': each, 'src/main.ts': `import { each, twice } from './each.ts';\nexport interface Item { a: number }\nexport function sum(l: Item[]) { let n = 0; const add = (x: Item) => { n += x.a; }; each(l, add); twice(() => { each(l, (x) => { n += x.a; }); }); function more() { if (n < 0) more(); n++; } more(); return n; }\n` });
  try {
    const r = p.release(); assert.deepEqual(Object.values(r.map.units).filter((u) => u.kind === 'closure'), []);
    p.release({ 'src/main.ts': `import { each } from './each.ts';\nexport interface Item { a: number; b?: number }\nexport function sum(l: Item[]) { let n = 100; each(l, (x) => { n += x.a + (x.b ?? 0); }); return n; }\n` });
    assert.deepEqual([...await p.run(async ({ app, update, say }) => { say(app.sum([{ a: 1 }, { a: 2 }])); await update(); say(app.sum([{ a: 1 }, { a: 2, b: 5 }])); })], [10, 108]);
  } finally { p.done(); }
});

test('a callback that starts to be kept can be replaced from then on', async () => {
  const main = (n) => `import { each, keep, run } from './each.ts';\nexport const log: string[] = [];\nexport function go() { each([1], () => { log.push('${n}'); }); }\nexport const again = () => run();\n`;
  const p = project({ 'src/each.ts': each, 'src/main.ts': main('one') });
  try {
    p.release();
    const held = each.replace('for (const x of l) f(x);', 'for (const x of l) { f(x); keep(() => f(x)); }');
    p.release({ 'src/each.ts': held });
    p.release({ 'src/main.ts': main('two') });
    assert.deepEqual((await p.run(async ({ app, update, say }) => { app.go(); await update(2); app.go(); await update(3); app.again(); say(app.log); }))[0], ['one', 'one', 'two']);
  } finally { p.done(); }
});

test('a variable that the surrounding code fills in later is never taken for its first value', async () => {
  const p = project({ 'src/main.ts': `export function make(n: number) { let label: string; let on = 1; label = 'box' + n; on = on + n; if (label === '') throw 0; return { close: () => 'closed ' + n + (on > 0 ? '' : '!') }; }\n` });
  try {
    p.release();
    const r = p.release({ 'src/main.ts': `export function make(n: number) { let label: string; let on = 1; label = 'box' + n; on = on + n; if (label === '') throw 0; return { close: () => 'closed ' + label + n }; }\n` }, undefined, { allowDead: true });
    assert.ok(r.plan.live); assert.ok(r.plan.notes.some((x) => /label/.test(x)), JSON.stringify(r.plan.notes));
    assert.deepEqual([...await p.run(async ({ app, update, say }) => { const b = app.make(1); await update(); say([b.close(), app.make(2).close()]); })], [['closed 1', 'closed box22']]);
  } finally { p.done(); }
});
