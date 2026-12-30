// Values a running Python program already holds change along with what they mean: the program is started,
// given something to remember, updated while it runs, and must say the same as before.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { prepare } from '../src/python.js';
import { STYLES, at } from './python-styles.js';

const lib = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../python'), id = (x) => x;
const HOST = `import sys, json, types, asyncio, re
sys.path[:0] = sys.argv[1:3]
sys.modules['feed'] = types.SimpleNamespace(price=lambda: 5)
import app, midair
use, show = open(sys.argv[3] + '/use', encoding='utf8').read().split('\\n---\\n')
run = lambda x: asyncio.run(x) if asyncio.iscoroutine(x) else x
def says(): return [float(x) for x in re.findall(r'-?\\d+\\.?\\d*', str(run(eval(show, app.__dict__))))]
def do():
    for l in use.split(';'): run(eval(l, app.__dict__))
do(); a = says()
midair.apply(json.load(open(sys.argv[3] + '/update.json', encoding='utf8')))
b = says(); do(); c = says()
print(json.dumps([a, b, c]))`;
const live = (a, b, use, show) => {
  const s = fs.mkdtempSync(path.join(os.tmpdir(), 'midair-pd-')), dir = (n) => path.join(s, n), put = (d, x) => { fs.mkdirSync(dir(d), { recursive: true }); for (const [f, t] of Object.entries(typeof x === 'string' ? { 'app.py': x } : x)) fs.writeFileSync(path.join(dir(d), f), t); };
  try {
    put('a', a); put('b', b); const { map } = prepare(dir('a'), '1', null), r = prepare(dir('b'), '2', JSON.parse(JSON.stringify(map)), {}); assert.ok(r.plan.live, JSON.stringify([r.plan.questions, r.plan.blockers]));
    fs.writeFileSync(dir('use'), `${use}\n---\n${show}`); fs.writeFileSync(dir('update.json'), JSON.stringify(r.update)); fs.writeFileSync(dir('host.py'), HOST);
    const p = spawnSync(process.env.PYTHON ?? 'python', [dir('host.py'), dir('a'), lib, s], { encoding: 'utf8' }); assert.equal(p.status, 0, p.stderr); return { said: JSON.parse(p.stdout), plan: r.plan };
  } finally { fs.rmSync(s, { recursive: true, force: true }); }
};
const near = (x, y, why) => { assert.equal(x.length, y.length, why); x.forEach((v, i) => assert.ok(Math.abs(v - y[i]) < 1e-6 * Math.max(1, Math.abs(v)), `${why}: ${JSON.stringify([x, y])}`)); };

const USE = {
  'a dataclass': ["add('a', 5);add('b', 7.25)", 'show()'], 'a dataclass with names': ["add('a', 5)", "show('a')"], 'a class with common method names': ["put('a', 5)", "show('a')"], 'dict.get': ["add('a', 5)", "show('a')"], 'a running total': ['pay(5);pay(7)', 'show()', 'adds'],
  'a property': ['add(5)', 'show()'], async: ["add('a', 5)", "show('a')"], 'two files': ['add(5);add(7)', 'show()', 'adds'], 'plain lists': ['add(5);add(7)', 'show()', 'adds'], 'seconds to milliseconds': ["hit('k')", "ago('k')"], 'an unknown function': ['load()', 'show()'], 'a limit': ['add(60);add(5)', "show() + ' ' + str(len(dear()))", 'adds'],
};
// The same shop with other ways to keep things.
const MORE = {
  'tuples in a list': [`rows = []\ndef add(n, p): rows.append((n, «W:p»))\ndef show(): return [f"€{«R:p»}" for n, p in rows]\n`, "add('a', 5);add('b', 7)", 'show()'],
  'a set': [`seen = set()\ndef add(p): seen.add(«W:p»)\ndef show(): return f"€{«R:max(seen)»}"\n`, 'add(5);add(7)', 'show()'],
  'slots': [`class Item:\n    __slots__ = ('price',)\n    def __init__(self, p): self.price = «W:p»\nitems = []\ndef add(p): items.append(Item(p))\ndef show(): return f"€{«R:items[0].price»}"\n`, 'add(5)', 'show()'],
  'one thing kept twice': [`items = []\nbest = {}\ndef add(p):\n    i = {'price': «W:p»}\n    items.append(i)\n    best['x'] = i\ndef show(): return f"€{«R:items[0]['price']»} €{«R:best['x']['price']»}"\n`, 'add(5)', 'show()'],
  'lists in dicts in objects': [`class Shop:\n    def __init__(self): self.by = {}\n    def add(self, k, p): self.by.setdefault(k, []).append({'price': «W:p»})\n    def show(self, k): return [f"€{«R:i['price']»}" for i in self.by[k]]\nshop = Shop()\ndef add(k, p): shop.add(k, p)\ndef show(k): return shop.show(k)\n`, "add('a', 5)", "show('a')", 'adds'],
};
for (const [name, t] of Object.entries({ ...STYLES, ...Object.fromEntries(Object.entries(MORE).map(([k, [x]]) => [k, x])) })) {
  const [use, show, adds] = USE[name] ?? MORE[name]?.slice(1) ?? []; if (!use) continue;
  test(`Python converts ${name}`, () => {
    const old = at(t, id, id), round = (x) => `round(${x} * 100)`, plain = (x) => `${x} * 100`, down = (x) => `${x} / 100`;
    for (const [how, a, b] of [['rounded', old, at(t, round, down)], ['plain', old, at(t, plain, down)], ['back again', at(t, plain, down), old]]) {
      const { said: [before, after, more], plan } = live(a, b, use, show); assert.ok(plan.meaning.length, how); near(after, before, `${how}, after the update`); if (!adds && more.length === before.length) near(more, before, `${how}, with new values`);
    }
  });
}
test('Python converts a value that another file imported by name', () => {
  const v = (w, r) => ({ 'store.py': `total = 5${w ? ' * 100' : ''}\ndef more(p):\n    global total\n    total += p${w ? ' * 100' : ''}\n`, 'app.py': `import store\nfrom store import total as first\ndef add(p): store.more(p)\ndef show(): return f"€{first${r ? ' / 100' : ''}} €{store.total${r ? ' / 100' : ''}}"\n` });
  const { said: [a, b] } = live(v(0, 0), v(1, 1), 'add(2)', 'show()'); near(b, a, 'after the update');
});
