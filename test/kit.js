// Runs real projects through real releases, each in its own process.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { config, prepare, publish, writeBuild } from '../src/release.js';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export function project(files = {}, extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'midair-'));
  const put = (f, t) => { const p = path.join(dir, f); if (t === null) return fs.rmSync(p); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t); };
  put('package.json', '{"type":"module"}');
  put('midair.json', JSON.stringify({ app: 'test', updates: 'releases', pollMs: 1e9, ...extra }));
  put('tsconfig.json', JSON.stringify({ compilerOptions: { target: 'ES2023', module: 'NodeNext', strict: true, skipLibCheck: true, jsx: 'react-jsx', types: ['node'], allowImportingTsExtensions: true, noEmit: true, lib: ['ES2023', 'DOM'], ...extra.ts }, include: ['src'] }));
  fs.mkdirSync(path.join(dir, 'node_modules'));
  for (const m of fs.readdirSync(path.join(pkg, 'node_modules'))) if (!m.startsWith('.')) fs.symlinkSync(path.join(pkg, 'node_modules', m), path.join(dir, 'node_modules', m), 'junction');
  fs.symlinkSync(pkg, path.join(dir, 'node_modules', 'midair'), 'junction');
  for (const f in files) put(f, files[f]);
  let n = 0;
  return {
    dir, put, cfg: () => config(dir),
    release(changes = {}, decisions, opts = {}) {
      for (const f in changes) put(f, changes[f]);
      if (opts.as) n = opts.as - 1; const v = `${++n}.0.0`;
      if (decisions) put(`midair/${v}.ts`, decisions);
      const c = config(dir), r = prepare(c, v, opts);
      if (n === 1) writeBuild(c, r.files);
      if (r.plan && !r.plan.live && !opts.allowDead) throw Object.assign(new Error('not live: ' + JSON.stringify([r.plan.questions.map((q) => q.ask), r.plan.blockers])), { plan: r.plan });
      if (!opts.dry) publish(c, r); else n--;
      return r;
    },
    /** Run a driver inside the program. It gets { app, update, live, $r, say, sleep }. */
    run(driver, { timeout = 150000, args = [], env = {} } = {}) {
      const f = path.join(dir, `drive-${Math.random().toString(36).slice(2)}.mjs`);
      fs.writeFileSync(f, `import { $r, live, host } from 'midair/node';
const say = (x) => process.stdout.write('@' + JSON.stringify(x) + '\\n'), sleep = (ms) => new Promise(r => setTimeout(r, ms));
const app = await import(${JSON.stringify(pathToFileURL(path.join(dir, 'dist/src/main.js')).href)});
let upTo = 1; const update = async (n = upTo + 1, o) => { const all = host.index; const { default: fs } = await import('node:fs'); const ix = JSON.parse(fs.readFileSync(${JSON.stringify(path.join(dir, 'releases/index.json'))})); const r = ix.releases.find(x => x.to === n + '.0.0'); upTo = n; return $r.apply(await import(new URL('releases/' + r.file, ${JSON.stringify(pathToFileURL(dir + '/').href)})), o); };
if (process.env.FAIL_PREPARE) $r.gen = () => { throw new Error('cannot prepare'); };
await (${driver.toString()})({ app, update, live, $r, say, sleep, host });
await globalThis[Symbol.for('undici.globalDispatcher.1')]?.destroy?.(); await sleep(50); // Node on Windows can crash if it exits while a connection closes
process.exit(0);`);
      return new Promise((res, rej) => {
        const c = spawn(process.execPath, ['--enable-source-maps', ...args, f], { cwd: dir, env: { ...process.env, MIDAIR_OFF: '1', ...env } }); let o = '', e = ''; const t0 = Date.now(), heard = []; // when it said something, to tell slow from stuck
        const t = setTimeout(() => { c.kill(); rej(new Error(`timed out; said something after ${heard.join(', ') || 'nothing'} ms\n` + o + e)); }, timeout);
        c.stdout.on('data', (d) => { heard.push(Date.now() - t0); o += d; }); c.stderr.on('data', (d) => (e += d));
        c.on('close', (code) => { clearTimeout(t); if (code) return rej(new Error(`exit ${code}\n${o}${e}`)); const s = o.split('\n').filter((l) => l[0] === '@').map((l) => JSON.parse(l.slice(1))); res(Object.assign(s, { err: e })); });
      });
    },
    done() { if (process.env.KEEP) return console.log(dir); for (const m of fs.readdirSync(path.join(dir, 'node_modules'), { withFileTypes: true })) if (m.isSymbolicLink()) fs.unlinkSync(path.join(dir, 'node_modules', m.name)); try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch (e) { if (!['EPERM', 'EBUSY'].includes(e.code)) throw e; console.warn(`left behind, Windows still holds it: ${dir}`); } },
  };
}

export async function scenario(v1, v2, driver, decisions, opts) {
  const p = project({ 'src/main.ts': v1 }, opts);
  try { p.release(); const r = p.release({ 'src/main.ts': v2 }, decisions); const out = await p.run(driver, opts); return Object.assign(out, { plan: r.plan }); } finally { p.done(); }
}

export const SPLIT = `export default { shapes: { 'src/main.ts#User': { up(old: { name: string }) { const [first, last] = old.name.split(' '); return { first, last }; }, down(now: { first: string; last: string }) { return { name: now.first + ' ' + now.last }; } } } };`;
