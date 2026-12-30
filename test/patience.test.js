// A program that is never idle, on a computer so busy that the first short hold is not enough.
import test from 'node:test';
import assert from 'node:assert/strict';
import { project } from './kit.js';
const main = (f, k) => `export interface Box { ${f}: number }\nexport const box: Box = { ${f}: ${k} };\nexport let runs = 0;\nconst later = () => new Promise<void>((ok) => setTimeout(ok, 330));\nexport async function work() { const was = box.${f}; await later(); box.${f} = was; runs++; return box.${f} / ${k}; }\n`;
test('a step whose first hold was too short does not wait the full time again', async () => {
  const p = project({ 'src/main.ts': main('w', 1) });
  try {
    p.release(); p.release({ 'src/main.ts': main('wide', 10) }, "export default { shapes: { 'src/main.ts#Box': { up: (o: { w: number }) => ({ wide: o.w * 10 }) } }, state: { 'src/main.ts#box': 'keep' } };");
    const [ms, out, runs] = (await p.run(async ({ app, update, say, sleep }) => {
      let on = true; const seen = new Set(), busy = [0, 1, 2, 3].map(async (i) => { await sleep(i * 80); while (on) seen.add(await app.work()); });
      await sleep(400); const t = Date.now(), r = await update(); const ms = Date.now() - t; await sleep(500); on = false; await Promise.all(busy); say([ms, [...seen], app.runs]);
    }))[0];
    assert.deepEqual(out, [1]); assert.ok(runs > 10); assert.ok(ms < 8500, `took ${ms} ms`); console.log(`# took ${ms} ms`);
  } finally { p.done(); }
});
