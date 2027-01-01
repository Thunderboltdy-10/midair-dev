// What both runs need: a developer who makes releases, a computer where the application is installed, and a server in between.
import fs from 'node:fs'; import path from 'node:path'; import https from 'node:https'; import assert from 'node:assert/strict';
import { createKeys, release } from '../../js/publish.js'; import { packApp } from '../../js/electron/pack.js'; import { sh, sleep, until } from './help.js';
export const PORT = 47443;
/** @param {{work: string, electron: string, name: string, title: string, main: string, build: (changes?: any[]) => Promise<any>}} o */
export async function world({ work, electron, name, title, main, build }) {
  const on = (await import(`./on/${process.platform}.js`)).default, p = (...x) => path.resolve(work, ...x), step = (s) => console.log(`${(performance.now() / 1000).toFixed(1).padStart(6)} s  ${s}`);
  // The developer: keys that stay here, a first release, an installer.
  fs.rmSync(work, { recursive: true, force: true }); createKeys(p('keys')); const make = async (changes) => release({ repo: p('repo'), work: p('work'), keys: p('keys'), app: name, platforms: [`${process.platform}-${process.arch}`], ...await build(changes) });
  const first = await make(), entry = p('main.js'); fs.writeFileSync(entry, fs.readFileSync(main, 'utf8').replace('RELEASES', `'https://localhost:${PORT}'`).replace('EVERY', '800').replace('../../js/', path.relative(p(), 'js').replaceAll('\\', '/') + '/'));
  await packApp({ main: entry, repo: p('repo'), record: first.record, name, title, version: '1.0.0', out: p('app') }); const inside = [p('app'), p('repo')].flatMap((d) => fs.readdirSync(d, { recursive: true }).map((f) => path.join(d, f))).filter((f) => fs.statSync(f).isFile()); assert.ok(!inside.some((f) => fs.readFileSync(f).includes('BEGIN PRIVATE KEY')), 'a private key went out');
  // The user.
  const file = on.install({ app: p('app'), electron, name, title, version: '1.0.0', out: p('package') }); step(`installed: ${path.basename(file)}, ${Math.round(fs.statSync(file).size / 1e6)} MB, ${on.account}`);
  sh('openssl', 'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-keyout', p('tls.key'), '-out', p('tls.crt'), '-days', '2', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost', '-addext', 'keyUsage=critical,digitalSignature,keyCertSign'); on.trust(p('tls.crt'));
  const server = https.createServer({ key: fs.readFileSync(p('tls.key')), cert: fs.readFileSync(p('tls.crt')) }, (q, r) => { const f = path.join(p('repo'), path.normalize(q.url)); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) return r.writeHead(404).end(); r.end(fs.readFileSync(f)); });
  const log = () => { try { return fs.readFileSync(path.join(on.data, 'midair/log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)); } catch { return []; } }, out = fs.openSync(p('out.txt'), 'a'), start = async (at) => { await on.start(out); await sleep(600); await on.focus(at); await sleep(100); };
  return { on, p, step, make, server, log, start,
    /** Runs the story, and shows all there is to see if it goes wrong. */
    async tell(story, about = () => '') {
      try { await story(); console.log(JSON.stringify(log().map(({ at: _, ...l }) => l))); }
      catch (e) { console.log(e); try { await on.shot(p('failed.png')); } catch {} console.log(about(), await Promise.resolve().then(() => on.title()).catch(String)); console.log(JSON.stringify(log().slice(-30))); try { if (on.about) console.log(on.about()); } catch {} console.log(fs.readFileSync(p('out.txt'), 'utf8').split('\n').filter((l) => !l.includes('dbus')).slice(-20).join('\n')); process.exitCode = 1; }
      finally { on.end(); await sleep(300); process.exit(); }
    },
    async offline() { server.close(); server.closeAllConnections(); }, until };
}
/** Nothing special was asked of the system, and the page is in its sandbox. */
export function ordinary(on, l) { assert.ok(l.length > 2); assert.ok(!l.some((y) => /--no-sandbox|--remote-debugging|--inspect/.test(y)), 'a special option'); assert.ok(on.sandboxed(l), 'the window is not in its sandbox'); }
export function same(on, before) { const after = on.processes(); for (const l of before) assert.ok(after.includes(l), 'a process is gone: ' + l); }
