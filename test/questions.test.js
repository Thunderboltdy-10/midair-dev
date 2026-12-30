// "questions": false in midair.json: never ask, never guess, let unsure releases wait for a start.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { project } from './kit.js';

const bin = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/cli.js');
const cli = (dir, ...a) => { const r = spawnSync(process.execPath, [bin, ...a], { cwd: dir, encoding: 'utf8' }); return { code: r.status, out: r.stdout + r.stderr }; };
const last = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'releases/index.json'), 'utf8')).releases.at(-1);
const shop = (up, down) => `export interface Item { price: number }\nconst items: Item[] = [];\nexport function add(p: number) { items.push({ price: ${up} }); }\nexport function show() { return items.map((i) => '€' + ${down}).join(); }\nexport function all() { return '€' + items.reduce((s, i) => s + i.price, 0); }\n`;
const A = shop('p', 'i.price'), UNSURE = shop('p * 100', 'i.price / 100'); // all() was forgotten

test('questions are on unless turned off', () => {
  const p = project({ 'src/main.ts': A });
  try {
    assert.equal(cli(p.dir, 'release', '1.0.0').code, 0); p.put('src/main.ts', UNSURE);
    const r = cli(p.dir, 'release', '1.1.0'); assert.equal(r.code, 2, r.out); assert.match(r.out, /needs an answer/); assert.equal(last(p.dir).to, '1.0.0');
  } finally { p.done(); }
});
test('questions off: an unsure release is published without going live, a sure one goes live', () => {
  const p = project({ 'src/main.ts': A }, { questions: false });
  try {
    assert.equal(cli(p.dir, 'release', '1.0.0').code, 0); p.put('src/main.ts', UNSURE);
    assert.match(cli(p.dir, 'plan').out, /would not go live/); assert.equal(last(p.dir).to, '1.0.0');
    const r = cli(p.dir, 'release', '1.1.0'); assert.equal(r.code, 0, r.out); assert.match(r.out, /not sure: Did .*price change its meaning/); assert.match(r.out, /when they next start/);
    assert.deepEqual([last(p.dir).to, last(p.dir).live], ['1.1.0', false]); assert.equal(fs.existsSync(path.join(p.dir, 'midair/1.1.0.ts')), false);
    p.put('src/main.ts', UNSURE + `export function count() { return items.length; }\n`);
    const s = cli(p.dir, 'release', '1.2.0'); assert.equal(s.code, 0, s.out); assert.equal(last(p.dir).live, true);
  } finally { p.done(); }
});
test('questions off: an unanswered file from before does not block, and a wrong setting is reported', () => {
  const p = project({ 'src/main.ts': A }, { questions: false });
  try {
    cli(p.dir, 'release', '1.0.0'); p.put('src/main.ts', UNSURE); p.put('midair/1.1.0.ts', `export default { meaning: { 'src/main.ts#Item.price': 'TODO' } };\n`);
    const r = cli(p.dir, 'release', '1.1.0'); assert.equal(r.code, 0, r.out); assert.equal(last(p.dir).live, false);
    p.put('midair.json', JSON.stringify({ app: 'test', updates: 'releases', questions: 'no' })); assert.match(cli(p.dir, 'plan').out, /'questions' must be true or false/);
  } finally { p.done(); }
});
test('questions off, Python', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'midair-pq-')), put = (f, t) => fs.writeFileSync(path.join(d, f), t), py = (up, down) => `items = []\nclass Item:\n    def __init__(self, p): self.price = ${up}\ndef add(p): items.append(Item(p))\ndef show(): return f"€{${down}}"\n`;
  try {
    put('midair.json', JSON.stringify({ app: 't', language: 'python', source: 'src', questions: false })); fs.mkdirSync(path.join(d, 'src')); put('src/app.py', py('p', 'items[0].price'));
    assert.equal(cli(d, 'release', '1.0.0').code, 0); put('src/app.py', py('p * 100', 'items[0].price'));
    const r = cli(d, 'release', '1.1.0'); assert.equal(r.code, 0, r.out); assert.deepEqual([last(d).to, last(d).live], ['1.1.0', false]);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});
