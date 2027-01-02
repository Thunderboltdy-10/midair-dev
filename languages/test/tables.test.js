// What the tables in languages/ say about a library is held against the language itself: everything they name is called on real objects, and whatever then happens has to be in what the table says. A table that leaves something out would let an update in that should not go in.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { raws } from './langs.js';
/** What is known and not in the form: who gives the library something of its own that decides by chance, or that remembers what has been copied. */
const KNOWN = new Set(['java.util.Collections.shuffle', 'call.copy.deepcopy']), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'midair-tables-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
const jvm = (name) => async () => (await import('./tables/jvm.js')).jvm(dir, name), ALL = { js: [250, async () => (await import('./tables/js.js')).js()], py: [150, async () => (await import('./tables/python.js')).python()], java: [1500, jvm('java')], scala: [2000, jvm('scala')], kt: [1, jvm('kotlin')] };
for (const [lang, [least, run]] of Object.entries(ALL)) test(lang, { skip: lang !== 'js' && !raws[lang] && 'its compiler is not here' }, async () => {
  const { done } = await run(), bad = done.filter((d) => d.gaps.length && !KNOWN.has(d.key)).map((d) => `${d.key} [${d.kind}] ${d.gaps.join('; ')}`);
  assert.ok(done.length >= least, `only ${done.length} were called`); assert.deepEqual(bad, []);
});
