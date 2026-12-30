import test from 'node:test';
import assert from 'node:assert/strict';
import { project, scenario, SPLIT } from './kit.js';

test('endless loops move to new code at each turn', async () => {
  const v = (x) => `const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));\nexport const out: string[] = [];\nfunction handle(${x === 1 ? '' : "p = 'b'"}) { out.push(${x === 1 ? "'a'" : 'p'}); }\nexport async function loop() { while (true) { await wait(5); handle(); } }\nasync function* src() { for (;;) { await wait(5); yield 1; } }\nexport async function loop2() { for await (const x of src()) { out.push('${x}' + x); } }`;
  const out = await scenario(v(1), v(2), async ({ app, update, say, sleep, $r }) => { app.loop(); await sleep(40); await update(); for (let i = 0; i < 200 && (app.out.at(-1) !== 'b' || $r.old); i++) await sleep(20); say([app.out[0], app.out.at(-1)]); say($r.old); });
  assert.deepEqual(out[0], ['a', 'b']); assert.equal(out[1], 0);
});

test('constants, enums, state, new files, new top-level code', async () => {
  const p = project({ 'src/main.ts': `import { rate } from './rate.ts';\nconst VAT = 0.2;\nenum Mode { A = 'a', B = 'b' }\nlet count = 0;\nexport function price(n: number) { count++; return n + n * VAT + rate(); }\nexport function mode() { return Mode.A as string; }\nexport function calls() { return count; }`, 'src/rate.ts': `export function rate() { return 1; }` });
  try {
    p.release();
    p.release({ 'src/main.ts': `import { rate } from './rate.ts';\nimport { extra, bump } from './extra.ts';\nimport path from 'node:path';\nconst VAT = 0.5;\nenum Mode { A = 'z', B = 'b' }\nlet count = 0;\nconst seen = new Map<number, number>();\nexport function price(n: number) { count++; bump(); seen.set(n, extra); return n + n * VAT + rate(); }\nexport function mode() { return Mode.A as string + path.basename('/x/y'); }\nexport function calls() { return count * 100 + seen.size; }\nglobalThis.console.error('started');`, 'src/rate.ts': `import { extra } from './extra.ts';\nexport function rate() { return extra; }`, 'src/extra.ts': `export let extra = 5;\nexport function bump() { extra++; }` },
      `export default { effects: { ${JSON.stringify('')}: 'run' } };`, { dry: true, allowDead: true });
    const q = p.release({}, null, { dry: true, allowDead: true }).plan.questions; assert.equal(q.length, 1);
    p.release({}, `export default { effects: { ${JSON.stringify(q[0].id)}: 'run' } };`);
    const out = await p.run(async ({ app, update, say }) => { say(app.price(10)); say(app.mode()); await update(); say(app.price(10)); say(app.price(10)); say(app.mode()); say(app.calls()); });
    assert.deepEqual([...out], [13, 'a', 21, 22, 'zy', 301]); assert.match(out.err, /started/);
  } finally { p.done(); }
});

