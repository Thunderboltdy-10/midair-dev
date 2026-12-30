// Plain JavaScript, with no types at all: what is stored is found by following what the code does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { project } from './kit.js';

const JS = { ts: { allowJs: true } };
/** v1 runs, stores something, is updated to v2, and has to show the same amount. */
async function same(v1, v2, { add = 3, sees = '€3', then = '€4', next = 4, drive } = {}) {
  const p = project({ 'src/items.js': v1, 'src/main.ts': "export * from './items.js';" }, JS);
  try {
    p.release(); p.release({ 'src/items.js': v2 });
    const out = await p.run(drive ?? new Function('x', `return (async ({ app, update, say }) => { app.add(${JSON.stringify(add)}); say(app.show(0)); await update(); say(app.show(0)); app.add(${JSON.stringify(next)}); say(app.show(1)); })(x)`));
    assert.deepEqual([...out], [sees, sees, then]);
  } finally { p.done(); }
}
const cents = (t) => t.replace(/IN\((\w+)\)/g, 'Math.round($1 * 100)').replace(/OUT\(([^()]*(?:\([^()]*\))?[^()]*)\)/g, '($1) / 100'), plain = (t) => t.replace(/(IN|OUT)\(([^()]*(?:\([^()]*\))?[^()]*)\)/g, '$2');
const both = (t, o) => same(plain(t), cents(t), o);

test('objects in a list', () => both(`const items = [];\nexport function add(price) { items.push({ price: IN(price) }); }\nexport function show(i) { return '€' + OUT(items[i].price); }`));
test('a class', () => both(`export class Item { constructor(p) { this.price = IN(p); } show() { return '€' + OUT(this.price); } }\nconst all = [];\nexport const add = (p) => { all.push(new Item(p)); };\nexport const show = (i) => all[i].show();`));
test('a private field', () => both(`class Item { #price; constructor(p) { this.#price = IN(p); } show() { return '€' + OUT(this.#price); } }\nconst all = [];\nexport const add = (p) => { all.push(new Item(p)); };\nexport const show = (i) => all[i].show();`));
test('a class with a list of its own', () => both(`class Shop { constructor() { this.items = []; } add(p) { this.items.push({ price: IN(p) }); } show(i) { return '€' + OUT(this.items[i].price); } }\nconst s = new Shop();\nexport const add = (p) => s.add(p);\nexport const show = (i) => s.show(i);`));
test('a plain number', () => both(`let total = 0;\nexport function add(p) { total += IN(p); }\nexport function show() { return '€' + OUT(total); }`, { then: '€7' }));
test('a map', () => both(`const m = new Map(); let n = 0;\nexport function add(p) { m.set('k' + n++, IN(p)); }\nexport function show(i) { return '€' + OUT(m.get('k' + i)); }`));
test('through functions, two levels down', () => both(`const store = { byId: {}, n: 0 };\nfunction make(name, price) { return { name, price: IN(price) }; }\nexport function add(p) { store.byId['k' + store.n++] = make('a', p); }\nconst fmt = (x) => '€' + OUT(x);\nexport function show(i) { return fmt(store.byId['k' + i].price); }`));
test('one object, reached in two ways, is converted once', () => both(`const items = [], dear = []; let last = null;\nexport function add(price) { const it = { price: IN(price) }; items.push(it); dear.push(it); last = it; }\nexport function show(i) { return '€' + OUT(items[i].price); }\nexport const top = () => '€' + OUT(dear[0].price) + '€' + OUT(last.price);`));
test('a tree that points back at itself', () => both(`const root = { price: 0, kids: [], up: null }; root.up = root;\nexport function add(p) { root.kids.push({ price: IN(p), kids: [], up: root }); }\nconst text = (n) => '€' + OUT(n.price);\nexport function show(i) { return text(root.kids[i]); }\nexport const all = (n = root) => text(n) + n.kids.map((k) => all(k)).join();`));
test('a variable that a stored function holds on to', () => both(`function shop() { let total = 0; return { add(p) { total += IN(p); }, show() { return '€' + OUT(total); } }; }\nconst s = shop();\nexport const add = (p) => s.add(p);\nexport const show = () => s.show();`, { then: '€7' }));
test('a list that a stored function holds on to', () => both(`function shop() { const l = []; return { add(p) { l.push({ price: IN(p) }); }, show(i) { return '€' + OUT(l[i].price); } }; }\nconst s = shop();\nexport const add = (p) => s.add(p);\nexport const show = (i) => s.show(i);`));

const asked = (v1, v2) => { const p = project({ 'src/items.js': v1, 'src/main.ts': "export * from './items.js';" }, JS); try { p.release(); return p.release({ 'src/items.js': v2 }, null, { allowDead: true }).plan; } finally { p.done(); } };
const shop = (a, b) => `const items = [];\nexport function add(price) { items.push({ price${a} }); }\nexport function show() { return '${b}' + items[0].price; }`;
test('typed code that uses untyped data', async () => {
  const f = (a, b) => ({ 'src/items.js': `export const items = [];\nexport function add(price) { items.push({ price: ${a} }); }`, 'src/main.ts': `import { items, add } from './items.js';\nexport { add };\nexport const show = (i: number): string => '€' + ${b};` }), p = project(f('price', 'items[i].price'), JS);
  try { p.release(); p.release(f('price * 100', 'items[i].price / 100')); assert.deepEqual([...await p.run(async ({ app, update, say }) => { app.add(3); say(app.show(0)); await update(); say(app.show(0)); app.add(4); say(app.show(1)); })], ['€3', '€3', '€4']); } finally { p.done(); }
});
test('only shown differently: nothing to convert', () => { const p = asked(shop('', '€'), shop('', 'EUR ')); assert.equal(p.live, true); assert.deepEqual(p.meaning, []); });
test('only stored differently: only the author can know', () => { const p = asked(shop('', '€'), shop(': price * 1.2', '€')); assert.equal(p.live, false); assert.match(JSON.stringify(p.questions), /items\[\]\.price/); });
test('a copy that cannot be reached is never guessed at', () => {
  const t = `const items = [];\nexport function add(price) { const it = { price: IN(price) }; items.push(it); const copy = it.price; return () => '€' + OUT(copy); }\nexport function show() { return '€' + OUT(items[0].price); }`;
  const p = asked(plain(t), cents(t)); assert.equal(p.live, false); assert.match(JSON.stringify(p.blockers), /cannot find every stored copy/);
});
