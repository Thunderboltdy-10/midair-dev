// A desktop app with a window: signed updates arrive over the net while somebody types in it. The window stays, and so does everything in it.
// Nothing that goes into the app is written down anywhere. Needs Electron: ELECTRON=<its program>, and playwright to press the keys.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { project } from './kit.js';
import { newKeys } from '../src/core/update.js';
const electron = process.env.ELECTRON; let play = null; try { play = createRequire(import.meta.url)('playwright')._electron; } catch { try { play = createRequire(path.join(process.env.NODE_PATH ?? '/', 'x'))('playwright')._electron; } catch { /* then it is skipped */ } }
const skip = !electron ? 'ELECTRON does not say where Electron is' : !play && 'no playwright';

const types = `declare module 'electron' { export const app: any, BrowserWindow: any, ipcMain: any; }`;
/** The program behind the window: it keeps what was saved, and counts how often. */
const behind = (n) => `import { app, BrowserWindow, ipcMain } from 'electron';
interface Saved { text: string${n > 1 ? '; pinned: boolean' : ''} }
const all: Saved[] = []; let saves = 0;
function save(text: string): string { saves++; all.push({ text${n > 1 ? ', pinned: false' : ''} }); return title(); }
function title(): string { return ${n > 1 ? "`Notes 2: ${all.length} saved, ${all.filter((x) => x.pinned === false).length} not pinned`" : '`Notes: ${all.length} saved`'}; }
ipcMain.handle('save', (_: unknown, text: string) => save(text));
ipcMain.handle('title', () => title());
app.whenReady().then(() => { const w = new BrowserWindow({ width: 800, height: 600, webPreferences: { nodeIntegration: false, contextIsolation: true, preload: process.env.PRELOAD } }); w.loadURL(process.env.PAGE!); });
app.on('window-all-closed', () => app.quit());
`;
/** What is in the window. */
const page = (n) => `interface Note { text: string; at: number${n > 1 ? '; stars: number' : ''} }
const notes: Note[] = []; const q = (id: string) => document.getElementById(id)!; const box = q('box') as HTMLTextAreaElement;
function add(text: string) { notes.push({ text, at: notes.length${n > 1 ? ', stars: 0' : ''} }); }
function line(x: Note): string { return ${n > 1 ? "`${x.at + 1}. ${x.text} (${x.stars} stars)`" : 'x.text'}; }
function count(): string { return ${n > 1 ? "`${box.value.length} letters, ${box.value.split(/\\s+/).filter(Boolean).length} words`" : '`${box.value.length} letters`'}; }
function show() { q('list').textContent = notes.slice(-3).map(line).join('\\n'); q('count').textContent = count(); }
box.addEventListener('input', () => show());
q('add').addEventListener('click', () => { add('by hand'); show(); });
export function fill(n: number) { for (let i = 0; i < n; i++) add('note ' + i); show(); }
export const many = () => notes${n > 1 ? '.filter((x) => x.stars === 0)' : ''}.length;
show();
`;

/** Opens the app, uses it `much`, updates both halves of it while somebody types, and says what became of it. */
async function use(much) {
  const k = newKeys(), signed = { publicKey: k.publicKey, pollMs: 100 }; let server, app;
  const w = project({ 'src/main.ts': page(1) }, { ...signed, host: 'browser', app: 'page' }), cors = (r, t) => { r.setHeader('content-type', t); };
  server = http.createServer((a, r) => { const u = new URL(a.url, 'http://x'); if (u.pathname === '/') { cors(r, 'text/html'); return r.end(`<title>Notes</title><textarea id=box rows=6 cols=60></textarea><p id=count></p><button id=add>Add</button><pre id=list></pre><script type=module>import * as m from '/dist/1.0.0/src/main.js'; import {live} from '/dist/1.0.0/midair/index.js'; window.m=m; window.born=performance.timeOrigin; window.heard=[]; live.on((e)=>heard.push({type:e.type,ms:e.steps?.map((s)=>s.switchMs),error:e.error&&String(e.error.stack),at:performance.now()})); window.version=()=>live.version;</script>`); }
    const f = path.join(u.pathname.startsWith('/behind/') ? b.dir : w.dir, u.pathname.replace('/behind/', '/')); if (!fs.existsSync(f) || u.pathname.includes('key')) { r.statusCode = 404; return r.end(); } cors(r, f.endsWith('.json') ? 'application/json' : 'text/javascript'); r.end(fs.readFileSync(f)); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); const at = `http://127.0.0.1:${server.address().port}`;
  const b = project({ 'src/main.ts': behind(1), 'src/electron.d.ts': types }, { ...signed, app: 'behind', updates: `${at}/behind/releases` }); w.put('midair.json', JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(w.dir, 'midair.json'))), updates: '/releases' }));
  try {
    for (const p of [w, b]) { p.put('midair.key', k.privateKey); p.release(); } b.put('package.json', '{"type":"module","main":"dist/src/main.js","name":"notes"}'); b.put('preload.cjs', "const {contextBridge,ipcRenderer}=require('electron'); contextBridge.exposeInMainWorld('behind',{save:(t)=>ipcRenderer.invoke('save',t),title:()=>ipcRenderer.invoke('title')});");
    const errors = []; app = await play.launch({ executablePath: electron, args: [b.dir, '--no-sandbox', `--user-data-dir=${path.join(b.dir, 'profile')}`], env: { ...process.env, PAGE: at, PRELOAD: path.join(b.dir, 'preload.cjs') } }); app.process().stderr.on('data', (d) => errors.push(String(d)));
    const win = await app.firstWindow(); await win.waitForFunction(() => window.m); const who = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((x) => [x.id, x.webContents.getOSProcessId(), process.pid, x.isDestroyed()]));
    const was = await who(), born = await win.evaluate(() => window.born); await win.evaluate((n) => m.fill(n), much); await win.evaluate(async (n) => { for (let i = 0; i < n; i++) await behind.save('one two'); }, Math.min(much, 5000)); const before = [await win.evaluate(() => behind.title()), await win.textContent('#list')];
    // In its first moments a window hears no keys yet, with or without midair.
    for (let i = 0; i < 400 && !await win.inputValue('#box'); i++) { await win.press('#box', 'x'); await new Promise((r) => setTimeout(r, 50)); } await win.fill('#box', '');
    // Somebody types all the time, and in the middle of it both halves get a new version.
    const text = 'The quick brown fox jumps over the lazy dog and goes on for a good while. '.repeat(4); let typing = true; const typed = win.type('#box', text, { delay: 15 }).then(() => { typing = false; }); typed.catch(() => {});
    await new Promise((r) => setTimeout(r, 300)); w.release({ 'src/main.ts': page(2) }); b.release({ 'src/main.ts': behind(2) }); await win.waitForFunction(() => version() === '2.0.0', null, { timeout: 20000, polling: 20 }); let title; for (let i = 0; i < 400; i++) { title = await win.evaluate(() => behind.title()); if (title.startsWith('Notes 2')) break; await new Promise((r) => setTimeout(r, 20)); } const during = typing; await typed;
    await win.evaluate(() => document.getElementById('add').click()); await win.evaluate(() => behind.save('three new words')); const after = { title: await win.evaluate(() => behind.title()), list: await win.textContent('#list'), count: await win.textContent('#count'), text: await win.inputValue('#box'), ...await win.evaluate(() => { const t = performance.now(), many = m.many(); return { many, touch: performance.now() - t }; }) };
    const heard = await win.evaluate(() => heard); return { was, now: await who(), same: born === await win.evaluate(() => window.born), before, after, during, text, heard, errors };
  } finally { await app?.close().catch(() => {}); server.close(); server.closeAllConnections(); await new Promise((r) => setTimeout(r, 300)); for (const p of [w, b]) try { p.done(); } catch { /* it may still be held for a moment */ } }
}

for (const much of [3, 200000]) test(`a desktop app becomes the new version while somebody types in it, after ${much} things in it`, { skip, timeout: 120000 }, async (t) => {
  const r = await use(much), saved = Math.min(much, 5000); t.diagnostic(JSON.stringify({ 'switched in, ms': r.heard.find((e) => e.type === 'updated')?.ms, 'all old notes as new ones, ms': +r.after.touch.toFixed(1), during: r.during, before: r.before[0], after: r.after.title }));
  assert.deepEqual(r.heard.filter((e) => e.error), []); assert.ok(r.during, 'both halves were new before the typing was over'); assert.deepEqual(r.now, r.was, 'the same window, in the same processes'); assert.ok(r.same, 'the page was never loaded again');
  assert.equal(r.after.text, r.text, 'every key that was pressed is there'); assert.equal(r.after.many, much + 1);
  assert.equal(r.before[0], `Notes: ${saved} saved`); assert.equal(r.after.title, `Notes 2: ${saved + 1} saved, ${saved + 1} not pinned`); assert.equal(r.after.count, `${r.text.length} letters, ${r.text.split(/\s+/).filter(Boolean).length} words`);
  assert.equal(r.after.list, [`${much - 1}. note ${much - 2} (0 stars)`, `${much}. note ${much - 1} (0 stars)`, `${much + 1}. by hand (0 stars)`].join('\n'));
});
