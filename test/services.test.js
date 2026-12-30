// Outside services did not change when this program did: what they get, and what they send, keeps its form.
import test from 'node:test';
import assert from 'node:assert/strict';
import { project } from './kit.js';
import { withLibs, OUT } from './outside.js';

const ITEM = `interface Item { id: string; price: number }\nconst items: Item[] = [];\nexport const add = (id: string, e: number) => { items.push({ id, price: UP(e) }); };\nexport const show = () => items.map((i) => i.id + ' €' + DOWN(i.price)).join();\n`;
const K = [null, [(x) => x, (x) => x], [(x) => `Math.round(${x} * 100)`, (x) => `(${x} / 100)`], [(x) => `Math.round(${x} * 1000)`, (x) => `(${x} / 1000)`]];
const at = (s, v) => s.replace(/UP\(([\w.]+)\)/g, (_, x) => K[v][0](x)).replace(/DOWN\(([\w.]+)\)/g, (_, x) => K[v][1](x));
const SDK = `import Stripe from 'stripe';\nconst s = new Stripe('k');\n`, WEB = `import express from 'express';\nconst app = express();\n`, AX = `import axios from 'axios';\nconst api = axios.create({ baseURL: 'https://api.pay.com' });\n`, one = `export const go = () => Promise.all(items.map(pay));\n`;
const HOST = 'api.pay.com';
const SEND = `await app.go(); say(sent);`;
const WAYS = {
  'fetch, a field': [ITEM + `const pay = (i: Item) => fetch('https://api.pay.com/charge', { method: 'POST', body: JSON.stringify({ ref: i.id, amount: i.price }) });\n` + one, HOST, SEND],
  'fetch, the whole object': [ITEM + `const pay = (i: Item) => fetch('https://api.pay.com/charge', { method: 'POST', body: JSON.stringify(i) });\n` + one, HOST, SEND],
  'fetch, in the address': [ITEM + "const API = 'https://api.pay.com';\nconst pay = (i: Item) => fetch(`${API}/charge?amount=${i.price}`);\n" + one, HOST, SEND],
  'fetch, through a helper': [ITEM + `const post = (p: string, b: unknown) => fetch('https://api.pay.com/' + p, { method: 'POST', body: JSON.stringify(b) });\nconst pay = async (i: Item) => { await post('charge', { amount: i.price }); await post('item', i); };\n` + one, HOST, SEND],
  'fetch, address in a setting': [ITEM + "const pay = (i: Item) => fetch(new URL('/charge', process.env.PAY_URL ?? 'https://x.y'), { method: 'POST', body: JSON.stringify({ item: i }) });\n" + one, 'PAY_URL', SEND],
  'an SDK': [SDK + ITEM + `const pay = async (i: Item) => { await s.charges.create({ ref: i.id, amount: i.price }); await s.charges.send(i); };\n` + one, 'stripe', SEND],
  'axios with a base address': [AX + ITEM + `const pay = async (i: Item) => { await api.post('/charge', i); await api.post('/charge', { amount: i.price }); };\n` + one, HOST, SEND],
  'an answer as a type': [ITEM + `export const load = async () => { const r = await fetch('https://api.pay.com/items'); items.push(...((await r.json()) as Item[])); };\n`, HOST, `await app.load(); say(app.show());`],
  'an answer, field by field': [ITEM + `export const load = async () => { const r = await fetch('https://api.pay.com/one'); const j = (await r.json()) as { id: string; total: number }; items.push({ id: j.id, price: j.total }); };\n`, HOST, `await app.load(); say(app.show());`],
  'an answer from axios': [AX + ITEM + `export const load = async () => { const { data } = await api.get<Item[]>('/items'); items.push(...data); items.push((await api.get<Item>('/one')).data); };\n`, HOST, `await app.load(); say(app.show());`],
  'an answer from an SDK': [SDK + ITEM + `export const load = async () => { const c = await s.charges.create({ ref: 'x', amount: 5 }); items.push({ id: c.id, price: c.amount }); };\n`, 'stripe', `await app.load(); say(app.show());`],
  'a webhook, whole': [WEB + ITEM + `app.post('/hook', (q, r) => { items.push(q.body as Item); r.json({ ok: true }); });\n`, 'requests', `await hit('/hook', { id: 'w', price: 4.55 }); say(app.show());`],
  'a webhook, field by field': [WEB + ITEM + `app.post('/hook', (q, r) => { const e = q.body as { id: string; amount: number }; items.push({ id: e.id, price: e.amount }); r.json({ ok: true }); });\n`, 'requests', `await hit('/hook', { id: 'w', amount: 4.55 }); say(app.show());`],
  'a filter in the address, and replies': [WEB + ITEM + `app.get('/items', (q, r) => { r.json(items.filter((i) => i.price > Number(q.query.min))); });\napp.get('/costs', (q, r) => { r.json(items.map((i) => ({ cost: i.price }))); });\n`, 'requests', `say(await hit('/items', null, { min: '2' })); say(await hit('/items', null, { min: '8' })); say(await hit('/costs'));`],
};
for (const [name, [src, who, body]] of Object.entries(WAYS)) test(`${name}: nobody outside notices`, async () => {
  const p = withLibs(project({ 'src/main.ts': at(src, 1) })), env = { PAY_URL: 'https://pay.example' };
  const go = (v, held) => p.run(`async ({ app, update, say, $r }) => { ${OUT} app.add('a', 4.55); app.add('z', 9); for (let v = 2; v <= ${v}; v++) await update(v); ${body} }`, { env });
  try {
    p.release();
    assert.throws(() => p.release({ 'src/main.ts': at(src, 2) }, undefined, { as: 2 }), (e) => { assert.deepEqual([e.plan?.questions.map((x) => [x.kind, x.id]), e.plan?.blockers], [[['service', who]], []], e.message); return true; });
    p.release({}, `export default { services: { ${JSON.stringify(who)}: 'kept' } };`, { as: 2 }); p.release({ 'src/main.ts': at(src, 3) }, undefined, { as: 3 }); // asked once
    const [a, b, c] = await Promise.all([1, 2, 3].map((v) => go(v))); assert.match(JSON.stringify(a), /4\.55|price":9/); assert.deepEqual([...b], [...a], 'version 2'); assert.deepEqual([...c], [...a], 'version 3');
  } finally { p.done(); }
});

const PAY = (n) => `const pay = (i: Item) => fetch('https://api.pay.com/charge', { method: 'POST', body: JSON.stringify({ cents: ${n} }) });\n` + one;
const held = (f, re) => assert.throws(f, (e) => { assert.match(e.message, re); return true; });
const M = (t) => ({ 'src/main.ts': t });

test('code that was adapted needs no question; code that was forgotten gets one', async () => {
  const p = project(M(at(ITEM, 1) + PAY('i.price * 100')));
  try {
    p.release(); held(() => p.release(M(at(ITEM, 2) + PAY('i.price * 100'))), /api\.pay\.com/); // would send 45500 instead of 455
    p.release(M(at(ITEM, 2) + PAY('i.price')), undefined, { as: 2 });
    const l = await p.run(`async ({ app, update, say }) => { ${OUT} app.add('a', 4.55); await app.go(); await update(2); app.add('b', 2); await app.go(); say(sent.map((x) => x.split(' ')[1])); }`); assert.deepEqual(l[0], ['{"cents":455}', '{"cents":455}', '{"cents":200}']);
  } finally { p.done(); }
});

test('a different calculation in what is sent is noticed even if nothing else changed', () => {
  const p = project(M(at(ITEM, 1) + PAY('i.price')));
  try { p.release(); held(() => p.release(M(at(ITEM, 1) + PAY('i.price * 100'))), /no longer sends api\.pay\.com the same.*500/); p.release({}, `export default { services: { "src/main.ts#pay>api.pay.com: fetch(1).body.cents": 'new' } };`, { as: 2 }); } finally { p.done(); }
});

test("'new': the other side changes at the same moment, and is kept in step from then on", async () => {
  const src = (v) => at(WAYS['fetch, the whole object'][0], v), p = project(M(src(1)));
  try {
    p.release(); p.release(M(src(2)), `export default { services: { 'api.pay.com': 'new' } };`); p.release(M(src(3)), `export default { services: { 'api.pay.com': 'kept' } };`);
    const go = (v) => p.run(`async ({ app, update, say }) => { ${OUT} app.add('a', 4.55); for (let v = 2; v <= ${v}; v++) await update(v); await app.go(); say(sent[0].match(/price":([\\d.]+)/)[1]); }`);
    assert.deepEqual((await Promise.all([1, 2, 3].map(go))).map((x) => x[0]), ['4.55', '455', '455']);
  } finally { p.done(); }
});

test('answers that arrive during or long after an update', async () => {
  const src = (v) => at(WEB + ITEM + `export const load = async () => { const r = await fetch('https://api.pay.com/items'); const l = (await r.json()) as Item[]; items.push(...l); };\nconst pay = (i: Item) => fetch('https://api.pay.com/charge', { method: 'POST', body: JSON.stringify({ data: i, back: '/hook' }) });\n${one}app.post('/hook', (q, r) => { const i = q.body as Item; items.push(i); r.json({ ok: true }); });\n`, v), p = withLibs(project(M(src(1))));
  try {
    p.release(); p.release(M(src(2)), `export default { services: { 'api.pay.com': 'kept', requests: 'kept' } };`); p.release(M(src(3)));
    const l = await p.run(`async ({ app, update, say, sleep }) => { ${OUT} const quick = fetch; let open; globalThis.fetch = async (...a) => { if (/items/.test(a[0])) await new Promise((ok) => { open = ok; }); return quick(...a); };
      app.add('a', 4.55); await app.go(); const echo = JSON.parse(sent[0].split(' ')[1]).data; const wait = app.load(); await sleep(20);
      const done = update(2); await sleep(20); open(); await wait; await done; say(app.show()); await update(3); await hit('/hook', echo); say(app.show()); }`);
    assert.deepEqual([...l], ['a €4.55,b €4.55', 'a €4.55,b €4.55,a €4.55']);
  } finally { p.done(); }
});

test('with a shared history: a stranger gets the old form without a label, the other program gets one', async () => {
  const src = (v) => at(ITEM + `const pay = (i: Item) => fetch('https://api.pay.com/charge', { method: 'POST', body: JSON.stringify(i) });\nconst tell = (i: Item) => fetch('http://localhost:3000/item', { method: 'POST', body: JSON.stringify(i) });\nexport const go = async () => { for (const i of items) { await pay(i); await tell(i); } };\nexport const load = async () => { items.push(...((await (await fetch('https://api.pay.com/items')).json()) as Item[])); };\n`, v);
  const p = project(M(src(1)), { contract: 'shop.contract.json' });
  try {
    p.release(); held(() => p.release(M(src(2))), /api\.pay\.com\. Is that one of the programs that release against shop/);
    p.release({}, `export default { wire: { 'api.pay.com': 'service' } };`, { as: 2 }); p.release(M(src(3)));
    const go = (v) => p.run(`async ({ app, update, say }) => { ${OUT} app.add('a', 4.55); for (let v = 2; v <= ${v}; v++) await update(v); await app.go(); say(sent); await app.load(); say(app.show()); }`);
    const [a, b, c] = await Promise.all([1, 2, 3].map(go)); assert.equal(a[1], 'a €4.55,b €4.55'); assert.deepEqual([...b], [...a]); assert.deepEqual([...c], [...a]);
  } finally { p.done(); }
});

test('one helper for a service, a file and the console: each caller gets its own form', async () => {
  const src = `import fs from 'node:fs';\n${ITEM}const pack = (x: unknown, deep = false) => JSON.stringify(x);\nconst wrap = (x: unknown) => pack({ v: 1, x });\nconst unpack = <T>(t: string): T => JSON.parse(t);\nconst read = (t: string) => JSON.parse(t);\n` +
    `export const go = async () => { for (const i of items) { await fetch('https://api.pay.com/a', { method: 'POST', body: pack(i) }); await fetch('https://api.pay.com/b', { method: 'POST', body: pack({ cost: i.price }) }); await fetch('https://api.pay.com/c', { method: 'POST', body: wrap([i]) }); } fs.writeFileSync('items', pack(items)); fs.writeFileSync('costs', wrap(items.map((i) => i.price))); };\n` +
    `export const log = () => pack(items.map((i) => DOWN(i.price))) + wrap(items.length);\n` +
    `export const load = async () => { items.push(...unpack<Item[]>(await (await fetch('https://api.pay.com/items')).text())); items.push(...unpack<Item[]>(fs.readFileSync('items', 'utf8'))); const o = read(await (await fetch('https://api.pay.com/one')).text()); items.push({ id: o.id, price: o.price }); const c = read(fs.readFileSync('costs', 'utf8')); items.push({ id: 'd', price: c.x[0] }); };\n`;
  const p = project(M(at(src, 1)));
  try {
    p.release(); assert.throws(() => p.release(M(at(src, 2)), undefined, { as: 2 }), (e) => { assert.deepEqual(e.plan?.questions.map((x) => [x.kind, x.id]), [['service', HOST]], e.message); return true; });
    p.release({}, `export default { services: { 'api.pay.com': 'kept' } };`, { as: 2 }); p.release(M(at(src, 3)), undefined, { as: 3 }); const seen = [];
    for (const v of [1, 2, 3]) seen.push([...(await p.run(`async ({ app, update, say }) => { ${OUT} const { default: fs } = await import('node:fs'); for (let v = 2; v <= ${v}; v++) await update(v); app.add('a', 4.55); app.add('z', 9); await app.go(); say(sent.splice(0)); say([fs.readFileSync('items', 'utf8'), fs.readFileSync('costs', 'utf8'), app.log()]); await app.load(); say(app.show()); }`))]);
    assert.match(seen[0][2], /^a €4.55,z €9,b €4.55,a €4.55,z €9,c €4.55,d €4.55$/); assert.deepEqual(seen[1], seen[0]); assert.deepEqual(seen[2], seen[0]);
  } finally { p.done(); }
});

test('a helper midair cannot see through gets a question, never a silent change', () => {
  const src = (h, x) => `${ITEM}${h}\nexport const go = async () => { for (const i of items) { await fetch('https://api.pay.com/a', { method: 'POST', body: pack(${x}) }); await fetch('https://api.mail.org/b', { method: 'POST', body: pack(${x}) }); } };\nexport const other = () => pack('none');\n`;
  const twice = 'const pack = (x: unknown) => { console.log(x); return JSON.stringify({ v: 1, x }); };', pick = "const pack = (x: unknown) => (x ? JSON.stringify(x) : '');";
  for (const [h, x, asks] of [[twice, 'i', true], [twice, 'i.price', true], [twice, '{ cost: i.price }', true], [twice, 'i.id', false], [pick, 'i', true], [pick, 'items.map((y) => y.price)', true], [pick, "'x'", false]]) {
    const p = project(M(at(src(h, x), 1)));
    try { p.release(); if (asks) held(() => p.release(M(at(src(h, x), 2))), /pay\.com|pack/); else p.release(M(at(src(h, x), 2))); } catch (e) { e.message = `${h} ${x}: ${e.message}`; throw e; } finally { p.done(); }
  }
});
