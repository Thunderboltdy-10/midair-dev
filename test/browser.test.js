// The browser host in a real browser: a signed update arrives while the page is open.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { project } from './kit.js';
import { writeBuild } from '../src/release.js';
import { newKeys } from '../src/core/update.js';
const chrome = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((f) => f && fs.existsSync(f));

test('a page updates itself while open, keeping what the user typed', { skip: !chrome && 'no Chrome found', timeout: 120000 }, async () => {
  const k = newKeys(), v = (n) => `let clicks = 0;\nconst b = document.createElement('button'), i = document.createElement('input');\ndocument.body.append(b, i);\nfunction label() { return 'v${n}:' + clicks; }\nb.addEventListener('click', () => { clicks += ${n === 1 ? 1 : 10}; b.textContent = label(); });\nb.click(); i.value = 'typed';\nexport const look = () => [b.textContent, i.value];`;
  const p = project({ 'src/main.ts': v(1) }, { host: 'browser', updates: '/releases', publicKey: k.publicKey, pollMs: 100 });
  p.put('midair.key', k.privateKey); let c, server;
  try {
    p.release(); p.release({ 'src/main.ts': v(2) });
    const got = new Promise((res) => {
      server = http.createServer((q, r) => {
        const u = new URL(q.url, 'http://x');
        if (u.pathname === '/done') { r.end(); return res(JSON.parse(u.searchParams.get('r'))); }
        if (u.pathname === '/') { r.setHeader('content-type', 'text/html'); return r.end(`<body><script type=module>import {look} from '/dist/1.0.0/src/main.js'; import {live} from '/dist/1.0.0/midair/index.js'; const a=look(); let e=null; live.on((x)=>{ if(x.type==='error'||x.type==='failed') e=String(x.error); if(x.type==='updated'||e){ document.querySelector('button').click(); fetch('/done?r='+encodeURIComponent(JSON.stringify([a,look(),live.version,e]))); } });</script>`); }
        const f = path.join(p.dir, u.pathname); if (!fs.existsSync(f)) { r.statusCode = 404; return r.end(); }
        r.setHeader('content-type', f.endsWith('.json') ? 'application/json' : 'text/javascript'); r.end(fs.readFileSync(f));
      }).listen(0, '127.0.0.1');
    });
    await new Promise((r) => server.once('listening', r));
    c = spawn(chrome, ['--headless=new', '--disable-gpu', '--no-first-run', `--user-data-dir=${path.join(p.dir, 'profile')}`, `http://127.0.0.1:${server.address().port}/`], { stdio: 'ignore' });
    const r = await Promise.race([got, new Promise((_, j) => setTimeout(() => j(new Error('no answer from the page')), 25000))]);
    assert.deepEqual(r, [['v1:1', 'typed'], ['v2:11', 'typed'], '2.0.0', null]);
  } finally { if (c) { c.kill(); await new Promise((r) => { c.on('exit', r); setTimeout(r, 2000); }); } server?.close(); server?.closeAllConnections(); await new Promise((r) => setTimeout(r, 500)); try { p.done(); } catch { /* Chrome can hold its profile for a moment; it is in the temp folder */ } }
});

test('workers, files named only at run time, and tests next to the code', { skip: !chrome && 'no Chrome found', timeout: 120000 }, async () => {
  const main = (n) => `import live from 'midair';
export async function job() { const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }); const r = await new Promise<string>((ok, bad) => { w.onmessage = (e) => ok(e.data); w.onerror = (e) => bad(new Error(e.message ?? 'worker')); w.postMessage(1); }); w.terminate(); return r; }
export async function lazy() { const path = './part.ts'; return (await import(path)).part(); }
export async function look() { return [await job(), await lazy()${n === 2 ? ", (await import('./fresh.ts')).fresh()" : ''}, live.version]; }`;
  const files = (n) => ({ 'src/main.ts': main(n), 'src/worker.ts': `import { say } from './say.ts';\nonmessage = () => { postMessage(say()); };`, 'src/say.ts': `export const say = () => 'worker ${n}';`, 'src/part.ts': `export function part() { return 'part ${n}'; }`,
    'test/a.test.ts': `import test from 'node:test'; import { help } from './help.ts';\ntest('a ${n}', () => { help(${n}); });`, 'test/help.ts': `export const help = (n: number) => n + ${n};\nconsole.log('only for tests ${n}');` });
  const p = project(files(1), { host: 'browser', updates: '/releases', pollMs: 100 }); let c, server;
  try {
    p.release(); assert.ok(fs.existsSync(path.join(p.dir, 'dist/start.js'))); assert.ok(!fs.existsSync(path.join(p.dir, 'dist/1.0.0/test')));
    const got = new Promise((res) => {
      server = http.createServer((q, r) => {
        const u = new URL(q.url, 'http://x');
        if (u.pathname === '/done') { r.end(); return res(JSON.parse(u.searchParams.get('r'))); }
        if (u.pathname === '/next') { try { const x = p.release({ ...files(2), 'src/fresh.ts': "export const fresh = () => new URL(import.meta.url).pathname;" }); writeBuild(p.cfg(), x.files); r.end(JSON.stringify(x.plan.questions)); } catch (e) { r.end(String(e.stack)); } return; }
        if (u.pathname === '/') { r.setHeader('content-type', 'text/html'); return r.end(`<body><script type=module>import {job,look} from '/dist/1.0.0/src/main.js'; import {live} from '/dist/1.0.0/midair/index.js'; let a; const send=(x)=>fetch('/done?r='+encodeURIComponent(JSON.stringify(x))); live.on((x)=>{ if(x.type==='failed'||x.type==='error') send([String(x.error?.stack)]); if(x.type==='updated') look().then((b)=>send([a,b]),(e)=>send([String(e)])); }); a=await job(); const n=await (await fetch('/next')).text(); if(n!=='[]') send([n]);</script>`); }
        const f = path.join(p.dir, u.pathname); if (!fs.existsSync(f)) { r.statusCode = 404; return r.end(); }
        r.setHeader('content-type', f.endsWith('.json') ? 'application/json' : 'text/javascript'); r.end(fs.readFileSync(f));
      }).listen(0, '127.0.0.1');
    });
    await new Promise((r) => server.once('listening', r));
    c = spawn(chrome, ['--headless=new', '--disable-gpu', '--no-first-run', `--user-data-dir=${path.join(p.dir, 'profile')}`, `http://127.0.0.1:${server.address().port}/`], { stdio: 'ignore' });
    const r = await Promise.race([got, new Promise((_, j) => setTimeout(() => j(new Error('no answer from the page')), 30000))]);
    assert.deepEqual(r, ['worker 1', ['worker 2', 'part 2', '/dist/2.0.0/src/fresh.js', '2.0.0']]);
  } finally { if (c) { c.kill(); await new Promise((r) => { c.on('exit', r); setTimeout(r, 2000); }); } server?.close(); server?.closeAllConnections(); await new Promise((r) => setTimeout(r, 500)); try { p.done(); } catch { /* as above */ } }
});
