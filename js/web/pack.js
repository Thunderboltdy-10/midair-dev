// Puts a page together that is updated while it is open: plain files for any web server. It is called for each release. What is already there is not taken
// away, because pages that are open still ask for it.
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import esbuild from 'esbuild';
import { readRecord, sha } from '../release.js';
const here = path.dirname(fileURLToPath(import.meta.url)), TO = '.midair';

/**
 * @param {{repo: string, record: Uint8Array, out: string, url?: string, channel?: string, every?: number}} o `repo` and `record` come from js/publish.js. `url` is where releases will be, for those who look
 *   from the page; without it, they are put next to it. `every` is how often an open page looks, in milliseconds.
 */
export async function packWeb({ repo, record, out, url, channel = 'stable', every = 3e5 }) {
  const r = readRecord(record), put = (name, b) => { const f = path.join(out, name); fs.mkdirSync(path.dirname(f), { recursive: true }); const tmp = `${f}.${process.pid}.part`; fs.writeFileSync(tmp, b); fs.renameSync(tmp, f); return name; }, own = (b, end) => put(`${TO}/${sha(b)}${end}`, b), object = (f) => fs.readFileSync(path.join(repo, 'objects', f.digest));
  const made = async (file) => own((await esbuild.build({ entryPoints: [path.join(here, file)], bundle: true, format: 'esm', target: ['chrome113', 'firefox118', 'safari17'], minify: true, legalComments: 'none', write: false, logLevel: 'error', plugins: [{ name: 'sha', setup(b) { b.onResolve({ filter: /\/sha\.js$/ }, () => ({ path: path.join(here, 'sha.js') })); } }] })).outputFiles[0].contents, '.js');
  const [page, work] = await Promise.all([made('page.js'), made('work.js')]), core = own(fs.readFileSync(path.join(here, '../../core/out/midair.wasm')), '.wasm'), files = r.files.filter((f) => f.role === 'window'), code = files.find((f) => f.name.endsWith('.js'));
  // First what has a name that says what is in it, then what points there.
  const to = `${TO}/release`; for (const f of [...r.files, r.map, ...r.steps.flatMap((s) => [s.plan, ...s.patches])]) put(`${to}/objects/${f.digest}`, object(f)); for (const s of r.steps) for (const p of s.patches) if (p.role === 'window') put(`${to}/objects/${p.digest}.js`, object(p));
  const main = own(object(code), '.js'), up = '../'.repeat(code.name.split('/').length - 1) || './', near = (x) => up + x; for (const f of files) if (f !== code) put(f.name, object(f));
  const config = { record: Buffer.from(record).toString('base64'), root: fs.readFileSync(path.join(repo, 'metadata/1.root.json'), 'utf8'), url: url ?? near(to), core: near(core), work: near(work), code: near(main), channel, every };
  put(code.name, `import { start } from '${near(page)}';\nawait start({ base: import.meta.url, ...${JSON.stringify(config).replaceAll('<', '\\u003c')} });\n`);
  put(`${to}/metadata/roots`, String(Math.max(...fs.readdirSync(path.join(repo, 'metadata')).map((f) => parseInt(f.match(/^(\d+)\.root\.json$/)?.[1] ?? '1')))));
  for (const d of ['targets', 'metadata']) for (const f of fs.readdirSync(path.join(repo, d)).sort((a, b) => (a === 'timestamp.json') - (b === 'timestamp.json'))) put(`${to}/${d}/${f}`, fs.readFileSync(path.join(repo, d, f))); return out;
}
