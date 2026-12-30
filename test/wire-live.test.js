// Shared data while programs switch, join late, race each other, or refuse.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { project } from './kit.js';
import { pair, at } from './wire-kit.js';

const bin = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/cli.js');
const cli = (p, ...a) => { const r = spawnSync(process.execPath, [bin, ...a], { cwd: p.dir, encoding: 'utf8' }); return { code: r.status, out: r.stdout + r.stderr }; };
const id = (x) => x, U = (x) => `Math.round(${x} * 100)`, D = (x) => `(${x} / 100)`;
const shop = (up, down) => `import http from 'node:http';
export interface Item { n: number; price: number }
const items: Item[] = [];
const nap = () => new Promise((r) => setTimeout(r, Math.random() * 8));
async function body(req: http.IncomingMessage): Promise<any> { let s = ''; for await (const d of req) { s += d; await nap(); } return JSON.parse(s); }
const reply = async (res: http.ServerResponse, x: unknown) => { await nap(); res.end(JSON.stringify(x)); };
export const server = http.createServer(async (req, res) => {
  if (req.method === 'POST') { const m = await body(req); await nap(); const i = m.item as Item; items.push(i); return reply(res, i); }
  const list = items.slice(-5); await nap(); return reply(res, { list });
});
export const euros = () => items.map((i) => i.n + ' €' + ${down('i.price')});
export const seed = (n: number, e: number) => { items.push({ n, price: ${up('e')} }); };\n`;
const app = (up, down) => `export interface Item { n: number; price: number }
const seen: Item[] = [];
const nap = () => new Promise((r) => setTimeout(r, Math.random() * 8));
async function call<R>(url: string, data?: unknown): Promise<R> { const r = await fetch(url, data ? { method: 'POST', body: JSON.stringify(data) } : {}); await nap(); return (await r.json()) as R; }
export async function order(url: string, n: number, e: number) { const item: Item = { n, price: ${up('e')} }; await nap(); const i = await call<Item>(url, { item }); await nap(); seen.push(i); return '€' + ${down('i.price')}; }
export async function look(url: string) { const m = await call<{ list: Item[] }>(url); await nap(); return m.list.map((i) => i.n + ' €' + ${down('i.price')}); }
export const euros = () => seen.map((i) => i.n + ' €' + ${down('i.price')});\n`;

for (const first of ['server', 'app']) test(`both sides switch while messages are on their way (${first} first)`, async () => {
  const p = pair({ server: shop(id, id), app: app(id, id) }), second = first === 'server' ? 'app' : 'server', code = { server: shop, app };
  try {
    for (const a of ['server', 'app']) p[a].release(); for (const a of [first, second]) { const r = p[a].release({ 'src/main.ts': code[a](U, D) }); assert.ok(r.update); }
    // Both programs run at once; the app tells the server when to switch.
    const url = path.join(path.dirname(p.file), 'url'), flag = path.join(path.dirname(p.file), 'go'), F = JSON.stringify;
    const wait = `const { default: fs } = await import('node:fs'); const until = async (f) => { while (!fs.existsSync(f)) await sleep(5); };`;
    const srv = p.server.run(`async ({ app, update, say, sleep }) => { ${wait} await new Promise((r) => app.server.listen(0, '127.0.0.1', r)); fs.writeFileSync(${F(url + '.tmp')}, 'http://127.0.0.1:' + app.server.address().port); fs.renameSync(${F(url + '.tmp')}, ${F(url)}); await until(${F(flag + '-server')}); const u = await update(undefined, { quietMs: 300 }); fs.writeFileSync(${F(flag + '-server-done')}, ''); await until(${F(flag + '-end')}); say(app.euros()); say(u.steps.map((s) => s.wait)); }`);
    const [bad, done, kept, mix] = await p.app.run(`async ({ app, update, say, sleep }) => { ${wait} await until(${F(url)}); const u = fs.readFileSync(${F(url)}, 'utf8'); let n = 0, stop = false, version = 1; const bad = [], mix = { 1: 0, 2: 0 }, price = (n) => (n % 997) / 4 + 0.25, ok = (t) => { const [m, y] = t.split(' €'); return +y === price(+m); };
      const work = async () => { while (!stop) { const k = n++, e = price(k), v = version, x = await app.order(u, k, e); mix[v]++; if (x !== '€' + e) bad.push(['order', k, e, x]); for (const t of await app.look(u)) if (!ok(t)) bad.push(['look', t]); } };
      const all = Array.from({ length: 24 }, work), go = { server: async () => { fs.writeFileSync(${F(flag + '-server')}, ''); await until(${F(flag + '-server-done')}); }, app: async () => { await update(undefined, { quietMs: 300 }); version = 2; } };
      await sleep(400); await go.${first}(); await sleep(400); await go.${second}(); await sleep(400); stop = true; await Promise.all(all); say(bad.slice(0, 5)); say(n); say(app.euros().every(ok)); say(mix); fs.writeFileSync(${F(flag + '-end')}, ''); }`);
    const [stored] = await srv; assert.deepEqual(bad, []); assert.ok(done > 200, String(done)); assert.ok(kept); assert.ok(mix[2] > 20); assert.equal(stored.length, done);
    for (const t of stored) { const [n, e] = t.split(' €'); assert.equal(+e, (n % 997) / 4 + 0.25); }
  } finally { p.done(); }
});

const tiny = (up, down) => `export interface Item { price: number }\nlet items: Item[] = [];\nexport const add = (e: number) => { items.push({ price: ${up('e')} }); };\nexport const out = () => JSON.stringify(items);\nexport const got = (t: string) => { items = JSON.parse(t) as Item[]; };\nexport const show = () => items.map((i) => '€' + ${down('i.price')}).join();\n`;
const K = (k) => [(x) => `Math.round(${x} * ${k})`, (x) => `(${x} / ${k})`];

test('a program that is already running can join', async () => {
  const p = pair({ server: tiny(id, id), app: tiny(id, id) }), cfg = JSON.parse(fs.readFileSync(path.join(p.app.dir, 'midair.json'), 'utf8'));
  try {
    p.app.put('midair.json', JSON.stringify({ ...cfg, contract: undefined })); p.app.release(); p.server.release(); p.server.release({ 'src/main.ts': tiny(U, D) });
    p.app.put('midair.json', JSON.stringify(cfg)); const r = p.app.release(); assert.ok(r.update); assert.equal(p.history().programs.app.n, 1); // its code still thinks in euros
    p.app.release({ 'src/main.ts': tiny(U, D) }); assert.equal(p.history().programs.app.n, 2);
    const [m] = await at(p.server, 2, `app.add(4.5); say(app.out());`);
    assert.deepEqual([...await p.app.run(`async ({ app, update, say }) => { app.got(${JSON.stringify(m)}); say(app.show()); await update(); app.got(${JSON.stringify(m)}); say(app.show()); await update(); say(app.show()); app.got(${JSON.stringify(m)}); say(app.show()); say(app.out()); }`)], ['€4.5', '€4.5', '€4.5', '€4.5', '[{"price":4.5}]']);
  } finally { p.done(); }
});

test('the command line: what changed, what blocks, and dropping old programs', async () => {
  const p = pair({ server: tiny(id, id), app: tiny(id, id) }, { questions: false });
  try {
    for (const a of ['server', 'app']) assert.equal(cli(p[a], 'release', '1.0.0').code, 0);
    p.server.put('src/main.ts', tiny(U, D)); const r = cli(p.server, 'release', '2.0.0'); assert.equal(r.code, 0, r.out); assert.match(r.out, /shared data: shop:1 -> shop:2/); assert.match(r.out, /Item: price \(multiply by 100\)\. Programs that are not updated keep getting the old form/);
    const no = cli(p.server, 'contract', 'drop', '2'); assert.equal(no.code, 1); assert.match(no.out, /app 1\.0\.0 is still at shop:1/);
    p.app.put('src/main.ts', tiny(U, D)); assert.match(cli(p.app, 'release', '2.0.0').out, /follows other programs/); assert.equal(cli(p.app, 'contract', 'drop', '2').code, 0);
    const c = cli(p.app, 'contract').out; assert.match(c, /server 2\.0\.0 is at 2; sends Item; receives Item/); assert.match(c, /old form no longer sent/);
    assert.equal(cli(p.server, 'release', '3.0.0').code, 0); assert.equal(p.history().n, 2);
    // A changed total that only half fits stays unpublished, even with questions off: a restart would not help the other side.
    p.server.put('src/main.ts', tiny(...K(1000)) + `export const sum = () => '€' + items.reduce((s, i) => s + i.price, 0) / 100;\n`); p.server.put('src/main.ts', tiny((x) => x, D)); const h = cli(p.server, 'release', '4.0.0'); assert.equal(h.code, 2, h.out); assert.match(h.out, /a restart does not change that/); assert.equal(p.history().n, 2);
  } finally { p.done(); }
});

test('two programs cannot use the same number', async () => {
  const { prepare, publish } = await import('../src/release.js'), p = pair({ server: tiny(id, id), app: tiny(id, id) });
  try {
    p.server.release(); p.app.release(); p.app.put('src/main.ts', tiny(...K(1000))); const r = prepare(p.app.cfg(), '2.0.0');
    p.server.release({ 'src/main.ts': tiny(U, D) }); assert.throws(() => publish(p.app.cfg(), r), /Another program added shop:2 in the meantime/); assert.equal(p.history().n, 2);
    assert.throws(() => p.app.release(), /follows only part of it|already at shop:2/);
  } finally { p.done(); }
});

test('without a contract nothing changes, and lists made by Object.fromEntries are converted before they leave', async () => {
  const src = (up, down) => tiny(up, down) + `export const map = () => JSON.stringify(Object.fromEntries(items.map((i, n) => ['k' + n, i])));\n`, p = project({ 'src/main.ts': src(id, id) }, { contract: false });
  try { const r = p.release(); assert.equal(r.map.contract, undefined); assert.ok(!Object.values(r.files).some((t) => t.includes('$r.wire'))); p.release({ 'src/main.ts': src(U, D) }); const o = await p.run(`async ({ app, update, say }) => { app.add(4.5); await update(); say(app.map()); say(JSON.parse.midair ?? false); }`); assert.deepEqual([...o], ['{"k0":{"price":450}}', false]); } finally { p.done(); }
});
