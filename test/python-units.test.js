// The same question for Python: did a stored value change its meaning?
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prepare } from '../src/python.js';

const plan = (a, b, dec) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'midair-pu-')), s = path.join(d, 's'); fs.mkdirSync(s); try { fs.writeFileSync(path.join(s, 'app.py'), a); const { map } = prepare(s, '1', null); fs.writeFileSync(path.join(s, 'app.py'), b); if (dec) fs.writeFileSync(path.join(d, 'd.py'), dec); return prepare(s, '2', JSON.parse(JSON.stringify(map)), { decisionsFile: path.join(d, 'd.py') }).plan; } finally { fs.rmSync(d, { recursive: true, force: true }); } };
const shop = (P, R) => `class Item:\n    def __init__(self, name, price):\n        self.name = name\n        self.price = ${P('price')}\nitems = []\ntotal = 0\ndef add(name, price):\n    global total\n    items.append(Item(name, price))\n    total += items[-1].price\ndef show(): return ', '.join(f"{i.name} €{${R('i.price')}:.2f}" for i in items)\ndef all_(): return '€' + str(${R('total')})\ndef dearest(): return f"€{${R('max(i.price for i in items)')}}"\n`;
const EUR = shop((x) => x, (x) => x), CENT = shop((x) => `round(${x} * 100)`, (x) => `${x} / 100`);
const dicts = (P, R) => `carts = {}\ndef add(k, price): carts[k] = {'name': k, 'price': ${P('price')}}\ndef show(k): return f"€{${R("carts[k]['price']")}}"\n`;
const CASES = [
  ['attributes, totals and helpers', EUR, CENT, 'converts'], ['one reader forgotten', EUR, CENT.replace('str(total / 100)', 'str(total)'), /change its meaning/],
  ['dictionaries', dicts((x) => x, (x) => x), dicts((x) => `${x} * 100`, (x) => `${x} / 100`), 'converts'],
  ['only the writer', EUR, shop((x) => `${x} * 100`, (x) => x), /different scale/], ['a fix in the reader', EUR, shop((x) => x, (x) => `${x} / 100`), null], ['ordinary changes', EUR, EUR.replace("', '", "'; '") + 'def count(): return len(items)\n', null],
];
for (const [name, a, b, want] of CASES) test('Python meaning: ' + name, () => {
  const r = plan(a, b), said = JSON.stringify([r.blockers, r.questions.map((q) => q.ask)]);
  if (want === 'converts') { assert.equal(r.live, true, said); assert.ok(r.meaning.length); } else if (want) { assert.equal(r.live, false); assert.match(said, want); } else assert.equal(r.live, true, said);
});
test("Python meaning: the author can say it is the same", () => { const r = plan(EUR, shop((x) => `${x} * 100`, (x) => x), `meaning = {'app#Item.price': 'same'}\n`); assert.equal(r.live, true, JSON.stringify([r.questions, r.blockers])); });
