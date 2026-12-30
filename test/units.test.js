// Values that keep their type but change their meaning, in running programs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { project, scenario } from './kit.js';

const shop = (put, get, limit, extra = '') => `export interface Item { name: string; price: number; qty: number }
const items: Item[] = []; let spent = 0; const byName = new Map<string, number>();
${extra}
export function add(name: string, price: number, qty = 1) { items.push({ name, price: ${put('price')}, qty }); byName.set(name, ${put('price')}); }
function sum(l: Item[]) { let t = 0; for (const i of l) t += i.price * i.qty; return t; }
export function pay() { spent += sum(items); return ${get('spent')}; }
export const list = () => items.map((i) => i.name + ' ' + ${get('i.price')}).join(', ');
export const dear = () => items.filter((i) => i.price > ${limit}).map((i) => i.name);
export const total = () => ${get('items.reduce((s, { price, qty }) => s + price * qty, 0)')};
export const look = (n: string) => ${get('byName.get(n) ?? 0')};
export const copy = (n: number) => { items.push({ ...items[n], name: 'copy' }, structuredClone(items[n]), JSON.parse(JSON.stringify(items[n])) as Item); };
export const raw = () => JSON.parse(JSON.stringify(items.map((i) => i.price)));`;
const EUR = shop((x) => x, (x) => '`€${(' + x + ').toFixed(2)}`', 50);
const CENT = shop((x) => `Math.round(${x} * 100)`, (x) => `euro(${x})`, 5000, `const euro = (c: number) => '€' + (c / 100).toFixed(2);`);

test('euros become cents: stored values follow, new ones are never converted twice', async () => {
  const out = await scenario(EUR, CENT, async ({ app, update, say }) => {
    app.add('tea', 19.99, 2); app.add('pot', 80); app.pay();
    const before = [app.list(), app.dear(), app.total(), app.look('tea')];
    await update();
    say([before, [app.list(), app.dear(), app.total(), app.look('tea')]]);
    app.add('mug', 7.5); app.copy(0); app.copy(2);
    say([app.list(), app.raw(), app.pay(), app.look('mug')]);
  });
  assert.deepEqual(out[0][1], out[0][0]);
  assert.deepEqual(out[0][0], ['tea €19.99, pot €80.00', ['pot'], '€119.98', '€19.99']);
  assert.deepEqual(out[1][1], [1999, 8000, 750, 1999, 1999, 1999, 750, 750, 750]);
  assert.equal(out[1][2], '€' + ((119.98 + 119.98 + 7.5 + 3 * 39.98 + 3 * 7.5)).toFixed(2));
  assert.equal(out[1][3], '€7.50');
  assert.deepEqual(out.plan.meaning.map((m) => [m.id.replace(/^.*#/, ''), m.how]).sort(), [['Item.price', 'multiply by 100'], ['byName[]', 'multiply by 100'], ['spent', 'multiply by 100']]);
});

const same = (name, v1, v2, driver, want, extra = {}) => test(name, async () => { const out = await scenario(v1, v2, driver, extra.decisions, extra); if (extra.moved) assert.deepEqual(out.plan.meaning.map((m) => m.id.replace(/^.*[#.]/, '')).sort(), extra.moved); assert.deepEqual([...out], want); });

same('constants at call sites, module variables and nested state objects',
  `const shop = { till: { cash: 0 }, open: true }; let best = 0; const seen: number[] = [];\nfunction take(eur: number) { shop.till.cash += eur; if (eur > best) best = eur; seen.push(eur); }\nexport const tea = () => take(1.25); export const cake = () => take(4.5);\nexport const till = () => shop.till.cash + ' EUR'; export const top = () => best + ' EUR'; export const all = () => seen.map((x) => x + ' EUR').join();`,
  `const shop = { till: { cash: 0 }, open: true }; let best = 0; const seen: number[] = [];\nfunction take(cents: number) { shop.till.cash += cents; if (cents > best) best = cents; seen.push(cents); }\nexport const tea = () => take(125); export const cake = () => take(450);\nexport const till = () => shop.till.cash / 100 + ' EUR'; export const top = () => best / 100 + ' EUR'; export const all = () => seen.map((x) => x / 100 + ' EUR').join();`,
  async ({ app, update, say }) => { app.tea(); app.cake(); await update(); say([app.till(), app.top(), app.all()]); app.tea(); say([app.till(), app.top(), app.all()]); },
  [['5.75 EUR', '4.5 EUR', '1.25 EUR,4.5 EUR'], ['7 EUR', '4.5 EUR', '1.25 EUR,4.5 EUR,1.25 EUR']], { moved: ['best', 'cash', 'seen[]'] });

same('variables kept alive by closures, made before and after',
  `export function timer(sec: number) { let left = sec; const start = sec; return { tick: () => { left -= 1; return left + 's of ' + start + 's'; }, more: (s: number) => { left += s; } }; }`,
  `export function timer(sec: number) { let left = sec * 1000; const start = sec * 1000; return { tick: () => { left -= 1000; return left / 1000 + 's of ' + start / 1000 + 's'; }, more: (s: number) => { left += s * 1000; } }; }`,
  async ({ app, update, say }) => { const a = app.timer(10), b = app.timer(5); a.tick(); await update(); const c = app.timer(3); say([a.tick(), b.tick(), c.tick()]); b.more(2); say([a.tick(), b.tick(), c.tick()]); },
  [['8s of 10s', '4s of 5s', '2s of 3s'], ['7s of 10s', '5s of 5s', '1s of 3s']]);

same('classes: private fields, constructor properties, subclasses',
  `export class Account { #cash = 0; constructor(public limit: number, readonly owner = 'x') {} put(e: number) { this.#cash += e; } get text() { return '€' + this.#cash + '/€' + this.limit; } }\nexport class Vip extends Account { bonus = 0; gift(e: number) { this.bonus = e; this.put(e); } all() { return this.text + ' +€' + this.bonus; } }`,
  `export class Account { #cash = 0; readonly limit: number; constructor(limit: number, readonly owner = 'x') { this.limit = limit * 100; } put(e: number) { this.#cash += e * 100; } get text() { return '€' + this.#cash / 100 + '/€' + this.limit / 100; } }\nexport class Vip extends Account { bonus = 0; gift(e: number) { this.bonus = e * 100; this.put(e); } all() { return this.text + ' +€' + this.bonus / 100; } }`,
  async ({ app, update, say }) => { const a = new app.Account(50), v = new app.Vip(9); a.put(2.5); v.gift(3); await update(); const n = new app.Vip(7); n.gift(1); a.put(1); say([a.text, v.all(), n.all(), JSON.parse(JSON.stringify(v))]); },
  [['€3.5/€50', '€3/€9 +€3', '€1/€7 +€1', { limit: 900, owner: 'x', bonus: 300 }]]);

same('a fix in the code that reads changes nothing that is stored',
  `const log: { ms: number }[] = []; export const put = (ms: number) => { log.push({ ms }); }; export const show = () => log.map((x) => x.ms + ' s').join();`,
  `const log: { ms: number }[] = []; export const put = (ms: number) => { log.push({ ms }); }; export const show = () => log.map((x) => x.ms / 1000 + ' s').join();`,
  async ({ app, update, say }) => { app.put(5000); await update(); say(app.show()); }, ['5 s'], { moved: [] });

same('a flag turned round',
  `export interface Door { name: string; open: boolean }\nconst doors: Door[] = []; export const add = (name: string) => { doors.push({ name, open: true }); }; export const shut = (i: number) => { doors[i]!.open = false; }; export const show = () => doors.map((d) => (d.open ? 'open' : 'shut')).join();`,
  `export interface Door { name: string; open: boolean }\nconst doors: Door[] = []; export const add = (name: string) => { doors.push({ name, open: false }); }; export const shut = (i: number) => { doors[i]!.open = true; }; export const show = () => doors.map((d) => (!d.open ? 'open' : 'shut')).join();`,
  async ({ app, update, say }) => { app.add('a'); app.add('b'); app.shut(1); await update(); say(app.show()); app.add('c'); app.shut(0); say(app.show()); }, ['open,shut', 'shut,shut,open'], { moved: ['open'] });

same('codes that were renamed',
  `export interface Job { state: string; prio: number }\nconst jobs: Job[] = []; export const add = () => { jobs.push({ state: 'new', prio: 1 }); }; export const run = (i: number) => { jobs[i]!.state = 'busy'; }; export const rush = (i: number) => { jobs[i]!.prio = 2; }; export const show = () => jobs.map((j) => (j.state === 'new' ? 'waiting' : j.state === 'busy' ? 'running' : '?') + (j.prio === 2 ? '!' : '')).join();`,
  `export interface Job { state: string; prio: number }\nconst jobs: Job[] = []; export const add = () => { jobs.push({ state: 'queued', prio: 10 }); }; export const run = (i: number) => { jobs[i]!.state = 'active'; }; export const rush = (i: number) => { jobs[i]!.prio = 99; }; export const show = () => jobs.map((j) => (j.state === 'queued' ? 'waiting' : j.state === 'active' ? 'running' : '?') + (j.prio === 99 ? '!' : '')).join();`,
  async ({ app, update, say }) => { app.add(); app.add(); app.run(1); app.rush(0); await update(); say(app.show()); app.add(); app.run(0); say(app.show()); }, ['waiting!,running', 'running!,running,waiting'], { moved: ['prio', 'state'] });

const FORMS = (put, get, x = '') => `export interface Item { name: string; price: number }\nexport interface Big extends Item { size: number }\nconst map = new Map<string, Item>(); const bigs: Big[] = [];\nexport function add(n: string, p: number) { map.set(n, { name: n, price: ${put('p')} }); bigs.push({ name: n, price: ${put('p')}, size: 1 }); }
const show = (p: number) => ${get('p')}; const ro = (i: Readonly<Item>) => show(i.price); const pick = ({ price }: Pick<Item, 'price'>) => show(price);
export function all() { const out: string[] = []; for (const { price } of map.values()) out.push(show(price)); for (const [, { price: q }] of map) out.push(show(q)); for (const [, v] of map) out.push(show(v['price'])); return out.join(' '); }
export const more = () => [...map.values()].map((i) => ro(i) + pick(i) + ro({ ...i, name: 'z' })).join(' '); export const entries = () => [...map].map(([, { price }]) => show(price)).join(' ');
export const big = () => bigs.map((b) => { const { size, ...rest } = b; const both: Item & { tag: string } = { ...b, tag: 't' }; return ro(rest) + ro(both) + ro(b) + pick({ price: ${put('2')} }); }).join(' ');
export const make = (p: number): Item => { const o = { name: 'q', price: ${put('p')} }; return o; }; export const made = (p: number) => ro(make(p)); export const any = (o: Item, k: keyof Item) => (k === 'price' ? show(Number(o[k])) : o[k]); export const get = (n: string) => any(map.get(n)!, 'price');${x}`;
test('every way to reach a field, each one being the first to touch the old objects', async () => {
  const p = project({ 'src/main.ts': FORMS((x) => x, (x) => `'€' + ${x}`) });
  try {
    p.release(); p.release({ 'src/main.ts': FORMS((x) => `${x} * 100`, (x) => `'€' + ${x} / 100`) });
    const out = await p.run(async ({ app, update, say }) => {
      const forms = ['entries', 'all', 'more', 'big'], f = () => [...forms.map((k) => app[k]()), app.made(4), app.get('a')]; app.add('a', 1.5); const x = f();
      if (process.env.FIRST !== 'none') await update(); const first = app[process.env.FIRST]?.(process.env.FIRST === 'get' ? 'a' : 4); say([first ?? null, f()]); app.add('b', 3); say(f()); say(x);
    }, { env: { FIRST: 'none' } }), want = out[1];
    for (const FIRST of ['entries', 'all', 'more', 'big', 'get', 'made']) {
      const r = await p.run(async ({ app, update, say }) => {
        const forms = ['entries', 'all', 'more', 'big'], f = () => [...forms.map((k) => app[k]()), app.made(4), app.get('a')]; app.add('a', 1.5); const x = f(); await update();
        app[process.env.FIRST](process.env.FIRST === 'get' ? 'a' : 4); say(JSON.stringify(f()) === JSON.stringify(x)); app.add('b', 3); say(f());
      }, { env: { FIRST } });
      assert.deepEqual([...r], [true, want], FIRST);
    }
  } finally { p.done(); }
});
