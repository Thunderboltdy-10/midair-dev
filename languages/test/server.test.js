// A server that is installed, gets a signed update while requests are on their way, and starts as the new version the next time. The same in every language.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import { fileURLToPath } from 'node:url'; import http from 'node:http'; import net from 'node:net'; import os from 'node:os'; import path from 'node:path'; import { spawn } from 'node:child_process';
import { createKeys, releaseOf, bundle } from '../../js/publish.js'; import { AGAIN, MORE, UPDATE, SHOP } from './cases.js'; import { LANGS } from './langs.js';
const here = fileURLToPath(new URL('.', import.meta.url)), root = fs.mkdtempSync(path.join(os.tmpdir(), 'midair-')), only = process.env.ONLY?.split(','), wait = (ms) => new Promise((ok) => setTimeout(ok, ms)); process.on('exit', () => fs.rmSync(root, { recursive: true, force: true }));
const freePort = () => new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
const until = async (what, f, ms = 30000) => { const end = Date.now() + ms; for (;;) { const r = await f(); if (r) return r; if (Date.now() > end) throw new Error('never: ' + what); await wait(30); } };

for (const lang of Object.keys(SHOP)) { const L = LANGS[lang]; if (!L || only && !only.includes(lang)) continue;
  test(lang, { timeout: 240000 }, async (t) => {
    const d = path.join(root, lang), p = (...x) => path.join(d, ...x); let n = 0;
    createKeys(p('keys')); const make = async (edits) => { const dir = p('src' + n++); fs.mkdirSync(dir, { recursive: true }); let s = fs.readFileSync(here + 'shop/' + SHOP[lang], 'utf8'); for (const [a, b] of edits) { assert.equal(s.split(a).length, 2, a); s = s.replace(a, () => b); } const f = path.join(dir, SHOP[lang]); fs.writeFileSync(f, s); return releaseOf({ repo: p('repo'), work: p('work'), keys: p('keys'), app: 'shop', ...await L.build(f, dir) }); };
    const first = await make([]); bundle(p('repo'), first.record, p('keys'), p('first')); fs.cpSync(p('repo'), p('shot0'), { recursive: true });
    // Everything is made before, so that this process has nothing to do but ask.
    for (const [k, edits] of [UPDATE[lang], MORE[lang], AGAIN[lang]].entries()) { const r = await make(edits); assert.deepEqual(r.report.slice(-1).map((x) => x.reasons), [undefined], JSON.stringify(r.report)); fs.cpSync(p('repo'), p('shot' + (k + 1)), { recursive: true }); } let shown = 0;
    const web = http.createServer((q, a) => { const f = p('shot' + shown, decodeURIComponent(q.url)); if (!fs.existsSync(f)) { a.statusCode = 404; return a.end(); } a.end(fs.readFileSync(f)); }); await new Promise((ok) => web.listen(0, '127.0.0.1', ok)); t.after(() => web.close());
    fs.writeFileSync(p('midair.json'), JSON.stringify({ dir: 'data', first: 'first', url: `http://127.0.0.1:${web.address().port}`, every: 200 })); const port = await freePort(), agent = new http.Agent({ keepAlive: true }); let child, err = '';
    const start = async () => { const [c, a, env] = L.start(p('midair.json'), d); child = spawn(c, a, { cwd: d, env: { ...process.env, PORT: port, ...env }, stdio: ['ignore', 'inherit', 'pipe'] }); child.stderr.on('data', (b) => { err += b; }); await until('open', () => get('/', 'door').catch(() => null), 60000); }; t.after(() => { on = false; child?.kill('SIGKILL'); });
    const get = (url, who) => new Promise((ok, no) => { http.get({ port, host: '127.0.0.1', path: url, agent, headers: { 'X-Who': who } }, (r) => { let s = ''; r.on('data', (b) => { s += b; }); r.on('end', () => { try { ok(JSON.parse(s)); } catch (e) { no(new Error(r.statusCode + ' ' + s + err)); } }); }).on('error', no); });
    const log = () => fs.readFileSync(p('data', 'log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    await start(); const pid = child.pid, { token } = await get('/', 'door'), all = []; let on = true;
    const busy = (who, url, pause) => (async () => { try { while (on) { const from = performance.now(), r = await get(url, who); all.push({ who, url, took: performance.now() - from, ...r }); await wait(pause); } } catch (e) { if (on) throw e; } })();
    const work = [busy('a', '/', 1), busy('b', '/', 2), busy('c', '/slow', 1), busy('d', '/slow', 130)]; await wait(600);
    // Three updates, one after the other, in the same process. The last one takes back what the others brought.
    const versions = [[/^\d+:\d+$/, false], [/^ORDER NO\. \d+ FOR \d+$/, true], [/^SALE NO\. \d+ FOR \d+!$/, true], [/^\d+:\d+$/, false]];
    for (const k of [0, 1, 2]) {
      shown = k + 1;
      await until('update ' + (k + 1), () => log().filter((l) => l.result === 'complete').length > k).catch((e) => { throw new Error(e.message + JSON.stringify(log().slice(-9)) + err); }); await wait(600);
    }
    on = false; await Promise.all(work); all.sort((a, b) => a.n - b.n); let v = 0; const counts = [0, 0, 0, 0], fits = (r, v) => versions[v][0].test(r.last) && 'currency' in r === versions[v][1];
    for (const r of all) { while (!fits(r, v)) assert.ok(++v < 4, JSON.stringify([r, counts])); counts[v]++; } // each answer is from one version, and none after a new one is old
    const slow = Math.max(...all.filter((r) => r.url === '/').map((r) => r.took)); assert.equal(child.exitCode, null); assert.equal(child.pid, pid); assert.ok(counts.every((n) => n > 10), `${counts}: ${JSON.stringify(log())}`);
    assert.ok(all.every((r) => r.token === token)); assert.deepEqual(all.map((r) => r.n), all.map((_, i) => i + all[0].n)); // the same process, with what it knew, and everything was counted once
    for (const w of 'abcd') { const l = all.filter((r) => r.who === w).map((r) => r.mine); assert.deepEqual(l, l.map((_, i) => i + 1)); } // nobody was forgotten
    t.diagnostic(`${all.length} requests, by version ${counts}. The longest of the short ones took ${slow.toFixed(0)} ms.`);
    web.close(); web.closeAllConnections(); child.kill('SIGKILL'); await new Promise((ok) => child.once('exit', ok)); await start(); assert.equal(log().findLast((l) => l.result === 'started').sequence, 4); assert.notEqual((await get('/', 'door')).token, token); child.kill('SIGKILL'); assert.equal(err, '');
  });
}
