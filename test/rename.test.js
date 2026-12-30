// A renamed variable keeps its live value, or the release asks. Nothing is lost silently.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { project, scenario } from './kit.js';
import { prepare } from '../src/python.js';

const A = `const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));\nlet total = 0;\nexport function pay(p: number) { total += p; }\nexport async function slow(p: number) { const was = total; await wait(60); total = was + p; }\nexport function show() { return '€' + total; }\n`;
const B = `let totalCents = 0;\nexport function pay(p: number) { totalCents += p * 100; }\nexport function show() { return '€' + totalCents / 100; }\n`;
const asks = (a, b, dec) => { const p = project({ 'src/main.ts': a }); try { p.release(); return p.release({ 'src/main.ts': b }, dec, { allowDead: true, dry: true }).plan; } finally { p.done(); } };

test('a renamed variable is asked about, not dropped', () => {
  const r = asks(A, B); assert.equal(r.live, false);
  assert.match(r.questions[0].ask, /totalCents seems to take the place of .*total, whose live value would be lost/);
  assert.equal(asks(A, B, `export default { state: { 'src/main.ts#totalCents': 'new' } }`).live, true);
  assert.match(JSON.stringify(asks(A, B, `export default { state: { 'src/main.ts#totalCents': { from: 'src/main.ts#nope' } } }`).blockers), /no such variable/);
});
test('ordinary new variables are not questioned', () => {
  const r = asks(A, A + `let calls = 0;\nexport function count() { return ++calls; }\n`); assert.equal(r.live, true, JSON.stringify(r.questions));
});
test('the value is carried over, after waiting for a removed function that was using it', async () => {
  const out = await scenario(A, B, async ({ app, update, say }) => { app.pay(5); const s = app.slow(2.5); await update(); await s; say(app.show()); app.pay(1); say(app.show()); },
    `export default { state: { 'src/main.ts#totalCents': { from: 'src/main.ts#total', up: (live: number) => Math.round(live * 100) } } }`);
  assert.deepEqual([...out], ['€7.5', '€8.5']);
});
test('a change of meaning waits for a removed function that still holds an old value', async () => {
  const v = (up, down, extra) => `const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));\nexport interface Item { price: number }\nconst items: Item[] = [];\nexport function add(p: number) { items.push({ price: ${up} }); }\nexport function show() { return items.map((i) => '€' + ${down}).join(); }\n${extra}`;
  const out = await scenario(v('p', 'i.price', `export async function raise(p: number) { const i = items[0]; const was = i.price; await wait(60); i.price = was + p; }\n`), v('p * 100', 'i.price / 100', `export const later = () => wait(1);\n`),
    async ({ app, update, say }) => { app.add(5); const r = app.raise(2); await update(); await r; app.add(1); say(app.show()); });
  assert.deepEqual([...out], ['€7,€1']);
});
test('a renamed list keeps its contents, and can move to another file', async () => {
  const p = project({ 'src/main.ts': `const list: number[] = [];\nexport function add(n: number) { list.push(n); }\nexport function show() { return list.join(); }\n`, 'src/keep.ts': `export const name = 'keep';\n` });
  try {
    p.release(); p.release({ 'src/main.ts': `import { values } from './keep.ts';\nexport function add(n: number) { values.push(n); }\nexport function show() { return values.join('-'); }\n`, 'src/keep.ts': `export const name = 'keep';\nexport const values: number[] = [];\n` }, `export default { state: { 'src/keep.ts#values': { from: 'src/main.ts#list' } } }`);
    assert.deepEqual([...await p.run(async ({ app, update, say }) => { await import(new URL('./dist/src/keep.js', import.meta.url).href); app.add(1); app.add(2); await update(); app.add(3); say(app.show()); })], ['1-2-3']);
  } finally { p.done(); }
});
test('Python: a renamed variable is asked about, and can be carried over', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'midair-pr-')), s = path.join(d, 's'), run = path.join(d, 'run'), lib = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../python');
  try {
    fs.mkdirSync(s); fs.mkdirSync(run); const put = (t) => fs.writeFileSync(path.join(s, 'app.py'), t);
    const a = `import time\ntotal = 0\ndef pay(p):\n    global total\n    total += p\ndef slow(p):\n    global total\n    was = total\n    time.sleep(0.3)\n    total = was + p\ndef show(): return f"€{total}"\n`;
    put(a); fs.writeFileSync(path.join(run, 'app.py'), a); const { map } = prepare(s, '1', null), dec = path.join(d, 'dec.py');
    put(`total_cents = 0\ndef pay(p):\n    global total_cents\n    total_cents += p * 100\ndef show(): return f"€{total_cents / 100}"\n`);
    const q = prepare(s, '2', map, {}); assert.equal(q.plan.live, false); assert.match(q.plan.questions[0].ask, /total_cents seems to take the place of app#total,/);
    fs.writeFileSync(dec, `state = {'app#total_cents': {'from': 'app#total', 'up': lambda x: x * 100}}\n`);
    const r = prepare(s, '2', map, { decisionsFile: dec }); assert.equal(r.plan.live, true, JSON.stringify([r.plan.questions, r.plan.blockers])); fs.writeFileSync(path.join(d, 'u.json'), JSON.stringify(r.update));
    fs.writeFileSync(path.join(run, 'drive.py'), `import threading, time, midair\nmidair.live('1')\nimport app\napp.pay(5)\nt = threading.Thread(target=app.slow, args=(2.5,)); t.start(); time.sleep(0.05)\nmidair.apply(r'${path.join(d, 'u.json')}')\nt.join(); app.pay(1)\nprint(app.total_cents)\n`);
    const o = spawnSync(process.env.PYTHON ?? 'python', ['drive.py'], { cwd: run, encoding: 'utf8', env: { ...process.env, PYTHONPATH: lib } }); assert.equal(o.stdout.trim(), '850.0', o.stderr);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});
