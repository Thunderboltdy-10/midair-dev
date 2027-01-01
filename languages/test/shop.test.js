// The same edits in every language, and the same answers.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import { fileURLToPath } from 'node:url'; import os from 'node:os'; import path from 'node:path'; import { execFile } from 'node:child_process'; import { promisify } from 'node:util';
import { link } from '../link.js'; import { loadCore } from '../../js/load-node.js'; import { program } from '../jvm/program.js'; import { CASES, SHOP } from './cases.js'; import { JVM } from './langs.js';
const run = promisify(execFile), here = fileURLToPath(new URL('.', import.meta.url)), core = loadCore(), root = fs.mkdtempSync(path.join(os.tmpdir(), 'midair-')); process.on('exit', () => fs.rmSync(root, { recursive: true, force: true }));
/** From the source to the neutral form. */
const BUILD = {
  py: async (dir, file) => JSON.parse((await run(process.env.PYTHON ?? 'python3', [here + '../python/program.py', file], { maxBuffer: 1e9 })).stdout),
  ...Object.fromEntries(Object.entries(JVM).map(([k, l]) => [k, async (dir, file) => program({ app: l.compile(file, dir), with: l.with, main: l.main })])),
};
let count = 0; const only = process.env.ONLY?.split(',');
for (const lang of Object.keys(SHOP)) { if (!BUILD[lang] || only && !only.includes(lang)) continue;
  const source = fs.readFileSync(here + 'shop/' + SHOP[lang], 'utf8');
  const map = async (edits, build) => { let t = source; for (const [a, b] of edits) { assert.equal(t.split(a).length, 2, `${a} is there ${t.split(a).length - 1} times`); t = t.replace(a, () => b); } const dir = path.join(root, `${++count}`); fs.mkdirSync(dir + '/out', { recursive: true }); const file = path.join(dir, SHOP[lang]); fs.writeFileSync(file, t); return core.map(core.ask(10, link(await BUILD[lang](dir, file), { app: 'shop', build }))[1]); };
  test(lang, { concurrency: 4 }, async (t) => { const first = await map([], 'A'); await Promise.all(CASES.filter(([, , e]) => e[lang]).map(([live, name, e]) => t.test(`${live ? 'live' : 'not'}: ${name}`, async () => { const r = core.plan(first, await map(e[lang], 'B')).reasons?.map((x) => `${x.why} ${x.part}`) ?? []; live ? assert.deepEqual(r, []) : assert.notDeepEqual(r, []); }))); });
}
