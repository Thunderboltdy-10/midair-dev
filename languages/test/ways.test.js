// One number is kept, and the new version counts it in another unit. That must never go into a running program, whatever way leads from the code to the number, in any language. Next to each way is the
// same program with nothing but another text, which should be possible. Where it is not, the map knows less than it could, and that is written down with the ways.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { JVM, raws } from './langs.js'; import { loadCore } from '../../js/load-node.js';
const core = loadCore(), only = process.env.ONLY?.split(','), root = fs.mkdtempSync(path.join(os.tmpdir(), 'midair-')); process.on('exit', () => fs.rmSync(root, { recursive: true, force: true }));
const KINDS = { a: ['1', '1', 'Now'], b: ['1000', '1000', 'Now'], c: ['1', '1', 'So far'] };
for (const f of fs.readdirSync(new URL('ways/', import.meta.url)).sort()) {
  const lang = f.slice(0, -3), { WAYS, FILE, MAIN, around, LESS = new Set() } = await import('./ways/' + f), build = raws[lang]; if (!build || only && !only.includes(lang)) continue;
  const file = (i, kind) => { const dir = path.join(root, lang, kind, `w${i}`); fs.mkdirSync(dir, { recursive: true }); return path.join(dir, FILE); };
  test(lang, { concurrency: 8 }, async (t) => {
    for (const [kind, [amount, unit, text]] of Object.entries(KINDS)) {
      for (const [i, way] of Object.values(WAYS).entries()) fs.writeFileSync(file(i, kind), around(way).replaceAll('AMOUNT', amount).replaceAll('UNIT', unit).replaceAll('TEXT', text).replaceAll('PACKAGE', `w${i}`));
      // A compiler that takes long to start is started once, for all of them.
      if (JVM[lang]) { const [out] = JVM[lang].compile(Object.keys(WAYS).map((_, i) => file(i, kind)), path.join(root, lang, kind)); for (const d of fs.readdirSync(out)) { fs.mkdirSync(path.join(root, lang, kind, d, 'out'), { recursive: true }); fs.renameSync(path.join(out, d), path.join(root, lang, kind, d, 'out', d)); } }
    }
    await Promise.all(Object.keys(WAYS).map((name, i) => t.test(name, async (t) => {
      const made = async (kind) => { const at = file(i, kind), dir = path.dirname(at); return core.map(await build(dir, at, kind, ...JVM[lang] ? [[dir + '/out'], `w${i}.${MAIN}`] : [])); }, [a, other, said] = await Promise.all(Object.keys(KINDS).map(made));
      await t.test('another unit', () => assert.ok(core.plan(a, other).reasons, 'IT WAS ACCEPTED'));
      await t.test('another text', () => { const r = core.plan(a, said).reasons; if (LESS.has(name)) assert.ok(r, 'it goes in now, so it does not have to be written down any more'); else assert.equal(r, undefined, JSON.stringify(r?.slice(0, 4))); });
    })));
  });
}
