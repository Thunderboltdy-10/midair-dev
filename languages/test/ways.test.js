// One number is kept, and the new version counts it in another unit. That must never go into a running program, whatever way leads from the code to the number, in any language. Next to each way is the
// same program with nothing but another text, which should be possible. Where it is not, the map knows less than it could, and that is written down here.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { raws } from './langs.js'; import { loadCore } from '../../js/load-node.js';
const core = loadCore(), only = process.env.ONLY?.split(','), root = fs.mkdtempSync(path.join(os.tmpdir(), 'midair-')); process.on('exit', () => fs.rmSync(root, { recursive: true, force: true }));
for (const f of fs.readdirSync(new URL('ways/', import.meta.url)).sort()) {
  const lang = f.slice(0, -3), { WAYS, FILE, around, LESS = new Set() } = await import('./ways/' + f), build = raws[lang]; if (!build || only && !only.includes(lang)) continue;
  test(lang, { concurrency: 8 }, async (t) => { await Promise.all(Object.entries(WAYS).map(([name, way], i) => t.test(name, async (t) => {
    const made = async (kind, amount, unit, text) => { const dir = path.join(root, `${lang}${i}${kind}`); fs.mkdirSync(dir, { recursive: true }); const file = path.join(dir, FILE); fs.writeFileSync(file, around(way).replaceAll('AMOUNT', amount).replaceAll('UNIT', unit).replaceAll('TEXT', text)); return core.map(await build(dir, file, kind)); };
    const [a, other, said] = await Promise.all([made('a', '1', '1', 'Now'), made('b', '1000', '1000', 'Now'), made('c', '1', '1', 'So far')]);
    await t.test('another unit', () => assert.ok(core.plan(a, other).reasons, 'IT WAS ACCEPTED'));
    await t.test('another text', () => { const r = core.plan(a, said).reasons; if (LESS.has(name)) assert.ok(r, 'it goes in now, so it does not have to be written down any more'); else assert.equal(r, undefined, JSON.stringify(r?.slice(0, 4))); });
  }))); });
}
