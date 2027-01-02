// A page that is open in a real browser gets signed releases while somebody writes on it. BROWSERS=chromium,firefox,webkit
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import http from 'node:http'; import os from 'node:os'; import path from 'node:path'; import { createRequire } from 'node:module';
import { build } from '../../examples/board/build.js'; import { build as todo } from '../../examples/todo/build.js'; import { createKeys, release } from '../../js/publish.js'; import { packWeb } from '../../js/web/pack.js';
const playwright = createRequire(import.meta.url)('playwright'), TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript; charset=utf-8', '.wasm': 'application/wasm' }, CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'", wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const until = async (what, f, ms = 20000) => { for (const end = Date.now() + ms; ;) { const r = await f(); if (r) return r; if (Date.now() > end) throw new Error('never: ' + what); await wait(25); } };
const WORDS = [['` by ${note.who}`', '` ${note.who}, ${when(note.at)}`'], ['function title', "function when(t: number) { return new Date(t).toISOString().slice(0, 4); }\nfunction title"], ['Board (${n})', 'Notes: ${n}']], STATUS = [...WORDS, ['Open for ${since} s.', 'Here for ${since} seconds.']];

/** The server of the page: files, a list that everybody has, and a line to each page. */
async function site(dir) {
  const notes = [], lines = new Set(), counts = { lines: 0, posts: 0, open: 0 }, s = http.createServer((q, a) => {
    const name = decodeURIComponent(new URL(q.url, 'http://x').pathname).slice(1) || 'index.html';
    if (name === 'events') { counts.lines++; a.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' }); a.write('\n'); lines.add(a); q.on('close', () => lines.delete(a)); return; }
    if (name === 'favicon.ico') { a.writeHead(204); return a.end(); }
    if (q.method === 'POST') { counts.open++; a.on('close', () => counts.open--); let b = ''; q.on('data', (x) => { b += x; }); q.on('end', () => { counts.posts++; const n = { ...JSON.parse(b), id: notes.length, at: Date.now() }; notes.push(n); for (const l of lines) l.write(`data: ${JSON.stringify(n)}\n\n`); setTimeout(() => a.end('{}'), 30); }); return; }
    const f = path.join(dir, name); if (!f.startsWith(dir) || !fs.existsSync(f)) { a.writeHead(404); return a.end(); } a.writeHead(200, { 'content-type': TYPES[path.extname(f)] ?? 'application/octet-stream', 'content-security-policy': CSP, 'cache-control': 'no-store' }); a.end(fs.readFileSync(f));
  }); await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); return { notes, counts, url: `http://localhost:${s.address().port}/`, close: () => { s.close(); s.closeAllConnections(); } };
}
/** An open page, and a way to make releases of it. */
async function open(t, name, app, build) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'midair-')), p = (...x) => path.join(root, ...x); t.after(() => fs.rmSync(root, { recursive: true, force: true })); createKeys(p('keys'));
  const make = async (changes, spoil = () => {}) => { const r = release({ repo: p('repo'), work: p('work'), keys: p('keys'), app, ...await build(changes) }); await packWeb({ repo: p('repo'), record: r.record, out: p('site'), every: 150 }); spoil(r); return r.report.at(-1); };
  await make([]); const web = await site(p('site')); t.after(() => web.close()); const browser = await playwright[name].launch(); t.after(() => browser.close()); const page = await browser.newPage(), errors = []; page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(web.url); const at = () => page.evaluate(() => midair.sequence).catch(() => 0), results = () => page.evaluate(() => midair.results); const is = (n) => until('version ' + n, async () => await at() === n, 30000).catch(async (e) => { throw new Error(e.message + JSON.stringify(await results().catch(String)) + errors); }); await is(1);
  return { p, make, web, page, errors, at, results, is, title: () => page.title() };
}
const BROWSERS = (process.env.BROWSERS ?? 'chromium').split(',');
for (const name of BROWSERS) test('board, ' + name, { timeout: 120000 }, async (t) => {
  const { p, make, web, page, errors, at, results, is, title } = await open(t, name, 'board', build);
  // It knows that it is the same page, with the same line to the server, by what is only there once.
  await page.evaluate(() => { globalThis.mark = {}; document.querySelector('input').mark = mark; }); await page.focus('input'); const wrote = [];
  let on = true; const person = (async () => { for (let n = 1; on; n++) { await page.keyboard.type(`note ${n}`, { delay: 8 }); await page.keyboard.press('Enter'); wrote.push(`note ${n}`); await wait(60); } })();
  await until('some notes', () => wrote.length > 5); const first = await make(WORDS); assert.ok(first.waits, JSON.stringify(first)); await is(2); const n = wrote.length;
  await until('more notes', () => wrote.length > n + 5); on = false; await person; await until('all are there', async () => await title() === `Notes: ${wrote.length}`); { const n = (t) => Number(t.slice(5)); assert.deepEqual(web.notes.map((x) => x.text).sort((a, b) => n(a) - n(b)), wrote); } // the page does not wait for one answer before it sends the next, so they can overtake each other
  const lines = await page.locator('li').allTextContents(), year = new Date().toISOString().slice(0, 4); assert.equal(lines.length, wrote.length); assert.match(lines[0], / by \w{4}$/); assert.match(lines.at(-1), new RegExp(`\\w{4}, ${year}$`)); assert.equal(web.counts.lines, 1); assert.equal(web.counts.posts, wrote.length);
  // Somebody has written half a word, and looks away.
  await page.keyboard.type('half'); const second = await make(STATUS); assert.ok(second.waits, JSON.stringify(second)); await is(3); await until('it says so by itself', async () => /Here for \d+ seconds\.$/.test(await page.textContent('#here')));
  await page.keyboard.type(' a note'); await page.keyboard.press('Enter'); wrote.push('half a note'); await until('the whole of it', async () => await title() === `Notes: ${wrote.length}`); assert.equal(web.notes.at(-1).text, 'half a note'); await until('all are counted', async () => (await page.textContent('#here')).startsWith(`${wrote.length} notes, ${wrote.length} of them from you`));
  // What is not what was signed does not run, and neither does what would change the meaning of what the page knows.
  const spoilt = []; const third = await make([...STATUS, ['Notes: ${n}', 'Spoilt: ${n}']], () => { for (const f of fs.readdirSync(p('site/.midair/release/objects'))) if (f.endsWith('.js')) { const g = p('site/.midair/release/objects', f), b = fs.readFileSync(g); if (b.includes('Spoilt: ')) { spoilt.push([g, b]); fs.writeFileSync(g, Buffer.concat([b, Buffer.from('\n')])); } } }); assert.ok(third.waits); assert.ok(spoilt.length);
  await until('it is not taken', async () => (await results()).some((r) => r.result === 'trouble')); assert.equal(await at(), 3); for (const [f, b] of spoilt) fs.writeFileSync(f, b); await until('it is taken when it is whole', async () => await at() === 4, 90000); errors.length = 0;
  const other = await make([['count.sent++', 'count.sent += 2']]); assert.ok(other.reasons); await until('it waits', async () => (await results()).at(-1).result === 'for the next start'); await page.keyboard.type('last'); await page.keyboard.press('Enter'); await until('the last one', async () => await title() === `Spoilt: ${wrote.length + 1}`);
  assert.ok(await page.evaluate(() => document.querySelector('input').mark === mark && document.activeElement === document.querySelector('input'))); assert.equal(web.counts.lines, 1); assert.deepEqual(errors, []);
  await until('nothing is on its way', () => web.counts.open === 0); await wait(100); await page.reload(); await is(5); assert.deepEqual(errors.filter((e) => !/\.midair\/.* due to access control checks/.test(e)), []); // WebKit says this when a page goes away while it is asking for something
  t.diagnostic(`${wrote.length + 1} notes, ${web.counts.posts} sent, one line to the server for all versions`);
});

// What others have written, with React (https://github.com/tastejs/todomvc, examples/react). TODO is a folder with it, with its libraries installed.
const WORDY = [['reducer.js', 'export const todoReducer', "export const summary = (l) => `${l.length} things: ${l.map((t) => t.title).join(', ')}`;\n\nexport const todoReducer"], ['app.jsx', 'import { todoReducer }', 'import { summary, todoReducer }'], ['app.jsx', "${todos.map((t) => (t.completed ? '+' : '-') + t.title).join(' ')}", '${summary(todos)}'], ['header.jsx', '<h1>todos</h1>', '<h1>tasks</h1>']];
for (const name of BROWSERS) test('todo, with React, ' + name, { timeout: 120000, skip: !process.env.TODO }, async (t) => {
  const { make, page, errors, is, title } = await open(t, name, 'todo', (c) => todo(process.env.TODO, c)); await page.focus('.new-todo'); await page.evaluate(() => { document.querySelector('.new-todo').mark = globalThis.mark = {}; }); const wrote = []; let on = true;
  const person = (async () => { for (let n = 1; on; n++) { await page.keyboard.type(`thing${n}`, { delay: 8 }); await page.keyboard.press('Enter'); wrote.push(`thing${n}`); await wait(40); } })(); await until('some things', () => wrote.length > 4); const first = await make(WORDY); assert.ok(first.waits, JSON.stringify(first)); await is(2); const n = wrote.length; await until('more', () => wrote.length > n + 4); on = false; await person;
  await until('all of them, in the new way', async () => await title() === `Todo · ${wrote.length} things: ${wrote.join(', ')}`); assert.equal(await page.textContent('h1'), 'tasks'); assert.equal(await page.locator('.todo-list li').count(), wrote.length);
  await page.keyboard.type('half'); const second = await make([...WORDY, ['footer.jsx', '</ul>', '</ul><small>second</small>']]); assert.ok(second.waits, JSON.stringify(second)); await is(3); await until('something more on the page', async () => await page.locator('small').count() === 1); assert.equal(await page.inputValue('.new-todo'), 'half'); await page.keyboard.type(' done'); await page.keyboard.press('Enter'); wrote.push('half done');
  await until('the word that was begun', async () => await title() === `Todo · ${wrote.length} things: ${wrote.join(', ')}`); assert.ok(await page.evaluate(() => document.querySelector('.new-todo').mark === mark)); assert.deepEqual(errors, []); t.diagnostic(`${wrote.length} things`);
});
