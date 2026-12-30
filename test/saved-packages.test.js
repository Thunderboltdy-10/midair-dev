// Databases, caches and queues that come as packages. These are small stand-ins with the types
// that matter, so nothing has to be installed or started. They keep everything in one file.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { project } from './kit.js';

const FILE = `import fs from 'node:fs';\nconst all = () => { try { return JSON.parse(fs.readFileSync('store.json', 'utf8')); } catch { return {}; } }, put = (k, v) => fs.writeFileSync('store.json', JSON.stringify({ ...all(), [k]: v }));\n`;
const LIB = {
  pg: [`export interface QueryResult<R> { rows: R[]; rowCount: number | null }\nexport declare class Pool { constructor(o?: { max?: number }); query<R = any>(text: string, values?: any[]): Promise<QueryResult<R>>; connect(): Promise<PoolClient>; }\nexport interface PoolClient { query<R = any>(text: string, values?: any[]): Promise<QueryResult<R>>; release(): void }\n`,
    `export class Pool { async query(q, v) { if (/^delete/i.test(q)) { put('t', []); return { rows: [] }; } if (/^insert/i.test(q)) { put('t', [...all().t ?? [], { name: v[0], price: v[1] }]); return { rows: [] }; } const l = (all().t ?? []).filter((r) => !v || r.price > v[0]); return { rows: /sum/i.test(q) ? [{ sum: l.reduce((s, r) => s + r.price, 0) }] : l }; } async connect() { return { query: this.query, release() {} }; } }\n`],
  ioredis: [`export default class Redis { constructor(url?: string); get(key: string): Promise<string | null>; set(key: string, value: string | Buffer | number, mode?: 'EX', s?: number): Promise<'OK'>; hset(key: string, o: object): Promise<number>; hgetall(key: string): Promise<Record<string, string>>; rpush(key: string, ...v: (string | number)[]): Promise<number>; lrange(key: string, a: number, b: number): Promise<string[]>; del(key: string): Promise<number>; }\n`,
    `export default class Redis { async get(k) { return all()[k] ?? null; } async set(k, v) { put(k, String(v)); return 'OK'; } async hset(k, o) { put(k, Object.fromEntries(Object.entries(o).map(([a, b]) => [a, String(b)]))); return 1; } async hgetall(k) { return all()[k] ?? {}; } async rpush(k, ...v) { put(k, [...all()[k] ?? [], ...v.map(String)]); return 1; } async lrange(k) { return all()[k] ?? []; } async del(k) { put(k, undefined); return 1; } }\n`],
  bullmq: [`export interface Job<D = any> { id?: string; name: string; data: D }\nexport declare class Queue<D = any> { constructor(name: string); add(name: string, data: D, o?: { delay?: number }): Promise<Job<D>>; }\nexport declare class Worker<D = any, R = any> { constructor(name: string, run: (job: Job<D>) => Promise<R>); drain(): Promise<void>; }\n`,
    `export class Queue { constructor(n) { this.n = n; } async add(name, data) { put(this.n, [...all()[this.n] ?? [], { name, data }]); } }\nexport class Worker { constructor(n, run) { this.n = n; this.run = run; } async drain() { const l = all()[this.n] ?? []; for (const j of l) await this.run(j); } }\n`],
  mongodb: [`export type Doc<T> = T & { _id?: string };\nexport interface Cursor<T> { toArray(): Promise<T[]> }\nexport interface Collection<T> { insertOne(d: T): Promise<void>; insertMany(d: readonly T[]): Promise<void>; deleteMany(f: object): Promise<void>; find(f?: object): Cursor<Doc<T>> }\nexport interface Db { collection<T extends object>(n: string): Collection<T> }\nexport declare class MongoClient { constructor(u: string); db(n?: string): Db; }\n`,
    `const col = (n) => ({ async insertOne(d) { put(n, [...all()[n] ?? [], d]); }, async insertMany(l) { put(n, [...all()[n] ?? [], ...l]); }, async deleteMany() { put(n, []); }, find: () => ({ toArray: async () => all()[n] ?? [] }) });\nexport class MongoClient { db() { return { collection: col }; } }\n`],
};
function withLibs(p) {
  for (const n in LIB) { const d = path.join(p.dir, 'lib/node_modules', n), [types, code] = LIB[n]; p.put(`lib/node_modules/${n}/package.json`, JSON.stringify({ name: n, version: '1.0.0', type: 'module', main: 'index.js', types: 'index.d.ts' })); p.put(`lib/node_modules/${n}/index.d.ts`, types); p.put(`lib/node_modules/${n}/index.js`, FILE + code); fs.symlinkSync(d, path.join(p.dir, 'node_modules', n), 'junction'); }
  return p;
}
const ITEM = `interface Item { name: string; price: number }\nconst items: Item[] = [];\nexport const add = (n: string, e: number) => { items.push({ name: n, price: UP(e) }); };\nexport const show = () => items.map((i) => i.name + ' €' + DOWN(i.price)).join();\nexport const clear = () => { items.length = 0; };\n`;
const PG = `import { Pool } from 'pg';\nconst pool = new Pool({ max: 4 });\n`, RE = `import Redis from 'ioredis';\nconst redis = new Redis();\n`, BU = `import { Queue, Worker } from 'bullmq';\n`, MO = `import { MongoClient } from 'mongodb';\nconst db = new MongoClient('x').db();\n`;
const WAYS = {
  'pg, rows as objects': [PG + ITEM + `export const save = async () => { await pool.query('DELETE FROM items'); for (const i of items) await pool.query('INSERT INTO items VALUES ($1, $2)', [i.name, i.price]); };\nexport const load = async () => { const { rows } = await pool.query<Item>('SELECT * FROM items'); items.push(...rows); };\n`, 'Item in pg'],
  'pg, through a helper, untyped rows': [PG + ITEM + `async function q(text: string, values?: unknown[]) { const c = await pool.connect(); try { return (await c.query(text, values)).rows; } finally { c.release(); } }\nexport const save = async () => { await q('DELETE FROM items'); for (const { name, price } of items) await q('INSERT INTO items VALUES ($1, $2)', [name, price]); };\nexport const load = async () => { for (const r of await q('SELECT * FROM items')) items.push({ name: r.name, price: Number(r.price) }); };\n`, 'Item in pg'],
  'redis, JSON': [RE + ITEM + `export const save = async () => { await redis.set('items', JSON.stringify(items), 'EX', 60); };\nexport const load = async () => { const t = await redis.get('items'); if (t) items.push(...(JSON.parse(t) as Item[])); };\n`, 'Item in ioredis'],
  'redis, a list of JSON': [RE + ITEM + `export const save = async () => { await redis.del('l'); await redis.rpush('l', ...items.map((i) => JSON.stringify(i))); };\nexport const load = async () => { items.push(...(await redis.lrange('l', 0, -1)).map((t) => JSON.parse(t) as Item)); };\n`, 'Item in ioredis'],
  'redis, a hash': [RE + ITEM + `export const save = async () => { for (const i of items) await redis.hset('h', i); };\nexport const load = async () => { const h = await redis.hgetall('h'); items.push({ name: h.name!, price: Number(h.price) }); };\n`, 'Item in ioredis'],
  'redis, one number': [RE + ITEM + `export const save = async () => { await redis.set('n', items[0]!.price); };\nexport const load = async () => { items.push({ name: 'tea', price: parseFloat((await redis.get('n')) ?? '0') }); };\n`, 'Item in ioredis'],
  'a queue': [BU + ITEM + `const queue = new Queue<Item>('q');\nconst worker = new Worker<Item>('q', async (job) => { items.push(job.data); });\nexport const save = async () => { for (const i of items) await queue.add('item', i); };\nexport const load = () => worker.drain();\n`, 'Item in bullmq'],
  'a queue, fields in the message': [BU + ITEM + `const queue = new Queue('q');\nconst worker = new Worker('q', async ({ data }) => { items.push({ name: data.name, price: data.price }); });\nexport const save = async () => { for (const i of items) await queue.add('item', { name: i.name, price: i.price, at: 5 }); };\nexport const load = () => worker.drain();\n`, 'Item in bullmq'],
  'mongodb': [MO + ITEM + `const col = db.collection<Item>('items');\nexport const save = async () => { await col.deleteMany({}); await col.insertMany(items); };\nexport const load = async () => { items.push(...(await col.find({}).toArray())); };\n`, 'Item in mongodb'],
};
const K = [null, [(x) => x, (x) => x], [(x) => `Math.round(${x} * 100)`, (x) => `(${x} / 100)`], [(x) => `Math.round(${x} * 1000)`, (x) => `(${x} / 1000)`]];
const at = (s, v) => s.replace(/UP\(([\w.]+)\)/g, (_, x) => K[v][0](x)).replace(/DOWN\(([\w.]+)\)/g, (_, x) => K[v][1](x));

for (const [name, [src, ask]] of Object.entries(WAYS)) test(`${name}: every version reads what every other saved`, async () => {
  const p = withLibs(project({ 'src/main.ts': at(src, 1) })), go = (v, body) => p.run(`async ({ app, update, say }) => { for (let v = 2; v <= ${v}; v++) await update(v); ${body} }`);
  try {
    p.release();
    assert.throws(() => p.release({ 'src/main.ts': at(src, 2) }, undefined, { as: 2 }), (e) => { assert.deepEqual([e.plan?.questions.map((x) => [x.kind, x.id]), e.plan?.blockers], [[['saved', ask]], []], e.message); return true; });
    p.release({}, `export default { saved: { ${JSON.stringify(ask)}: 'kept' } };`, { as: 2 }); p.release({ 'src/main.ts': at(src, 3) }, undefined, { as: 3 });
    for (const w of [1, 2, 3]) {
      p.put('store.json', '{}'); await go(w, `app.add('tea', 4.55); await app.save();`);
      const seen = await Promise.all([1, 2, 3].map((r) => go(r, `await app.load(); say(app.show());`))); assert.deepEqual(seen.map((x) => x[0]), ['tea €4.55', 'tea €4.55', 'tea €4.55'], `written by ${w}`);
      assert.match(fs.readFileSync(path.join(p.dir, 'store.json'), 'utf8'), /\b4\.55\b/, 'kept in the first form');
    }
  } finally { p.done(); }
});
