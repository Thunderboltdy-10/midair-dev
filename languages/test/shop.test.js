// The same edits in every language, and the same answers.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import { fileURLToPath } from 'node:url'; import os from 'node:os'; import path from 'node:path'; import { execFile } from 'node:child_process'; import { promisify } from 'node:util';
import { link } from '../link.js'; import { loadCore } from '../../js/load-node.js'; import { program } from '../jvm/program.js'; import { LIVE, NOT, SHOPS } from './cases.js'; import { JVM } from './langs.js'; import { describe } from '../../js/build/map.js';
const run = promisify(execFile), here = fileURLToPath(new URL('.', import.meta.url)), core = loadCore(), root = fs.mkdtempSync(path.join(os.tmpdir(), 'midair-')); process.on('exit', () => fs.rmSync(root, { recursive: true, force: true }));
/** From the source to what the core makes a map of. */
const raw = (p, build) => core.ask(10, link(p, { app: 'shop', build }))[1];
const BUILD = {
  js: (dir, file, build) => describe([{ role: 'background', text: fs.readFileSync(file, 'utf8') }], { app: 'shop', build }).raw,
  py: async (dir, file, build) => raw(JSON.parse((await run(process.env.PYTHON ?? 'python3', [here + '../python/program.py', file], { maxBuffer: 1e9 })).stdout), build),
  ...Object.fromEntries(Object.entries(JVM).map(([k, l]) => [k, async (dir, file, build) => raw(program({ app: l.compile(file, dir), with: l.with, main: l.main }), build)])),
};
let count = 0; const only = process.env.ONLY?.split(',');
for (const [lang, { EDITS, FILE }] of Object.entries(SHOPS)) { if (!BUILD[lang] || only && !only.includes(lang)) continue;
  const source = fs.readFileSync(here + 'shop/' + FILE, 'utf8');
  const map = async (edits, build) => { let t = source; for (const [a, b] of edits) { assert.equal(t.split(a).length, 2, `${a} is there ${t.split(a).length - 1} times`); t = t.replace(a, () => b); } const dir = path.join(root, `${++count}`); fs.mkdirSync(dir + '/out', { recursive: true }); const file = path.join(dir, FILE); fs.writeFileSync(file, t); return core.map(await BUILD[lang](dir, file, build)); };
  test(lang, { concurrency: 4 }, async (t) => { const first = await map([], 'A'); await Promise.all([...LIVE, ...NOT].map((name) => { const live = LIVE.includes(name); return t.test(`${live ? 'live' : 'not'}: ${name}`, async () => { const r = core.plan(first, await map(EDITS[name], 'B')).reasons?.map((x) => `${x.why} ${x.part}`) ?? []; live ? assert.deepEqual(r, []) : assert.notDeepEqual(r, []); }); })); });
}
