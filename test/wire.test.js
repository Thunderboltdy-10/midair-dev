// Programs that are not updated at the same moment keep understanding each other.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pair, at } from './wire-kit.js';

const T = `export interface Item { name: string; price: number }\n`;
// The app receives items and orders new ones; both sides think in the same unit.
const server = (up, down) => `${T}const items: Item[] = [];
export function seed(euros: number) { items.push({ name: 'tea', price: ${up('euros')} }); }
export const list = (): string => JSON.stringify({ items });
export function add(text: string) { const m = JSON.parse(text) as { item: Item }; items.push(m.item); }
export const show = () => items.map((i) => i.name + ' €' + ${down('i.price')}).join(', ');\n`;
const app = (up, down) => `${T}let items: Item[] = [];
export function got(text: string) { items = (JSON.parse(text) as { items: Item[] }).items; }
export const order = (name: string, euros: number): string => JSON.stringify({ item: { name, price: ${up('euros')} } as Item });
export const show = () => items.map((i) => i.name + ' €' + ${down('i.price')}).join(', ');\n`;
const id = (x) => x, U = (x) => `Math.round(${x} * 100)`, D = (x) => `(${x} / 100)`;

test('euros become cents on one side first: every pair of versions agrees', async () => {
  for (const first of ['server', 'app']) {
    const p = pair({ server: server(id, id), app: app(id, id) });
    try {
      p.server.release(); p.app.release(); assert.equal(p.history().n, 1);
      p[first].release({ 'src/main.ts': (first === 'server' ? server : app)(U, D) });
      const h = p.history(); assert.equal(h.n, 2); assert.equal(h.history[0].changes.Item.f.price.k, 100);
      const other = first === 'server' ? 'app' : 'server';
      p[other].release({ 'src/main.ts': (other === 'server' ? server : app)(U, D) }); assert.equal(p.history().n, 2); assert.equal(p.history().programs[other].n, 2);
      for (const s of [1, 2]) for (const a of [1, 2]) {
        const [[order]] = [await at(p.app, a, `say(app.order('jam', 4.5));`)];
        const [lst, shown] = await at(p.server, s, `app.seed(3); app.add(${JSON.stringify(order)}); say(app.list()); say(app.show());`);
        assert.equal(shown, 'tea €3, jam €4.5', `server ${s}, app ${a}`);
        const [seen] = await at(p.app, a, `app.got(${JSON.stringify(lst)}); say(app.show());`); assert.equal(seen, 'tea €3, jam €4.5', `server ${s}, app ${a}`);
      }
    } finally { p.done(); }
  }
});

const refused = (f, re) => assert.throws(f, (e) => { assert.match(e.message, re); return true; });
const plain = (up = id, down = id) => `${T}const items: Item[] = [];\nexport const add = (t: string) => { items.push(JSON.parse(t) as Item); };\nexport const out = () => JSON.stringify(items);\nexport const seed = (p: number) => { items.push({ name: 'x', price: ${up('p')} }); };\nexport const show = () => items.map((i) => '€' + ${down('i.price')}).join();\n`;

test('every usual way of sending and receiving is recognised', async () => {
  const lib = `declare global { var bus: { handler: ((m: string) => void) | null } }
interface Res { end(t: string): void }
const reply = (res: Res, body: unknown) => res.end(JSON.stringify({ ok: true, body }));
async function api<R>(text: string, sent?: unknown): Promise<R> { if (sent) JSON.stringify(sent); return (await new Response(text).json()) as R; }
class Store<V> { value?: V; load(t: string) { this.value = JSON.parse(t); return this; } }
const post = (body?: unknown) => (body ? { method: 'POST', body: JSON.stringify(body) } : { body: '' });
const wrapped = <V>(t: string): { data: V } => ({ data: JSON.parse(t) });
const read = async (text: string): Promise<any> => JSON.parse(text);
const isItem = (x: unknown): x is Item => typeof x === 'object' && x !== null && 'price' in x;\n`;
  const src = (up, down) => `${T}${lib}interface Box { kind: 'box'; items: Item[] } interface Note { kind: 'note'; text: string }
type Msg = Box | Note;
interface Special extends Item { extra: string }
const fmt = (i: Item) => '€' + ${down('i.price')};
export const mk = (e: number): Item => ({ name: 'n', price: ${up('e')} });
export const sends = {
  text: (e: number) => JSON.stringify(mk(e)),
  response: (e: number) => Response.json(mk(e)).text(),
  relay: (e: number) => new Promise<string>((r) => reply({ end: r }, mk(e))),
  record: (e: number) => { const m: Record<string, Item> = { a: mk(e) }; return JSON.stringify(m); },
  union: (e: number) => { const m: Msg = { kind: 'box', items: [mk(e)] }; return JSON.stringify(m); },
  heir: (e: number) => { const s: Special = { ...mk(e), extra: 'q' }; return JSON.stringify(s); },
  maybe: (e: number) => post(mk(e)).body,
  untyped: (e: number) => { const out: any = { deep: [mk(e)] }; return JSON.stringify(out); },
};
export const gets: Record<string, (t: string) => string | Promise<string>> = {
  text: (t) => fmt(JSON.parse(t) as Item),
  response: async (t) => fmt(await api<Item>(t, { also: mk(1) })),
  maybe: (t) => { const w = wrapped<Item>(t), s = new Store<Item>().load(t); return fmt(w.data) + fmt(s.value!); },
  relay: async (t) => { const m = await read(t); return fmt(m.body as Item); },
  record: (t) => { const m: Record<string, Item> = JSON.parse(t); return Object.values(m).map(fmt).join(); },
  union: (t) => { const m = JSON.parse(t) as Msg; return m.kind === 'box' ? m.items.map(fmt).join() : m.text; },
  heir: (t) => { const s: Special = { ...JSON.parse(t), extra: 'z' }; return fmt(s) + s.extra; },
  untyped: (t) => { const m: unknown = JSON.parse(t).deep[0]; return isItem(m) ? fmt(m) + fmt(m) : 'no'; },
};\n`;
  const p = pair({ a: src(id, id) });
  try {
    p.a.release(); p.a.release({ 'src/main.ts': src(U, D) });
    const want = { text: '€4.5', response: '€4.5', relay: '€4.5', record: '€4.5', union: '€4.5', heir: '€4.5z', maybe: '€4.5€4.5', untyped: '€4.5€4.5' };
    const out = await Promise.all([1, 2].map((v) => at(p.a, v, `const o = {}; for (const k in app.sends) o[k] = await app.sends[k](4.5); say(o);`)));
    assert.equal(out[1][0].relay, '{"ok":true,"body":{"name":"n","price":4.5}}');
    for (const from of out) for (const v of [1, 2]) { const [r] = await at(p.a, v, `const m = ${JSON.stringify(from[0])}, o = {}; for (const k in m) o[k] = await app.gets[k](m[k]); say(o);`); assert.deepEqual(r, want); }
  } finally { p.done(); }
});

test('a renamed field: the second program needs no second answer', async () => {
  const one = `export interface User { name: string }\nlet u: User = { name: '' };\nexport const set = (n: string) => { u = { name: n }; };\nexport const out = () => JSON.stringify(u);\nexport const got = (t: string) => { u = JSON.parse(t) as User; };\nexport const show = () => u.name;\n`;
  const two = `export interface User { first: string; last: string }\nlet u: User = { first: '', last: '' };\nexport const set = (n: string) => { const [first, last] = n.split(' '); u = { first, last }; };\nexport const out = () => JSON.stringify(u);\nexport const got = (t: string) => { u = JSON.parse(t) as User; };\nexport const show = () => u.first + ' ' + u.last;\n`;
  const dec = `const cut = (s: string) => s.split(' ');\nexport default { state: { 'src/main.ts#u': 'keep' }, shapes: { 'src/main.ts#User': { up(old: { name: string }) { const [first, last] = cut(old.name); return { first, last }; }, down(now: { first: string; last: string }) { return { name: now.first + ' ' + now.last }; } } } };`;
  const p = pair({ server: one, app: one });
  try {
    p.server.release(); p.app.release(); p.server.release({ 'src/main.ts': two }, dec); assert.equal(p.history().n, 2);
    p.app.release({ 'src/main.ts': two }, `export default { state: { 'src/main.ts#u': 'keep' } };`); assert.equal(p.history().n, 2);
    for (const s of [1, 2]) for (const a of [1, 2]) { const [m] = await at(p.server, s, `app.set('Ada Byron'); say(app.out());`); assert.equal(m, '{"name":"Ada Byron"}'); const [r, back] = await at(p.app, a, `app.got(${JSON.stringify(m)}); say(app.show()); say(app.out());`); assert.equal(r, 'Ada Byron'); assert.equal((await at(p.server, s, `app.got(${JSON.stringify(back)}); say(app.show());`))[0], 'Ada Byron'); }
  } finally { p.done(); }
});

test('no way back: it asks, and after "drop" old programs are told to update, never shown a wrong value', async () => {
  const one = `export interface Post { score: number }\nlet p: Post = { score: 0 };\nexport const click = () => { p.score = p.score + 1; };\nexport const out = () => JSON.stringify(p);\nexport const got = (t: string) => { p = JSON.parse(t) as Post; };\nexport const show = () => p.score + ' clicks';\n`;
  const two = `export interface Post { score: number }\nlet p: Post = { score: 0 };\nexport const click = () => { p.score = Math.random() * 10; };\nexport const out = () => JSON.stringify(p);\nexport const got = (t: string) => { p = JSON.parse(t) as Post; };\nexport const show = () => p.score + ' /10';\n`;
  const p = pair({ server: one, app: one }), m = `meaning: { 'src/main.ts#Post.score': (n: number) => Math.min(10, n * n) }`;
  try {
    p.server.release(); p.app.release();
    refused(() => p.server.release({ 'src/main.ts': two }), /change its meaning/);
    refused(() => p.server.release({}, `export default { ${m} };`), /have not been updated yet still expect Post the old way/);
    p.server.release({}, `export default { ${m}, contract: { Post: 'drop' } };`);
    const [old] = await at(p.app, 1, `app.click(); app.click(); say(app.out());`);
    const [seen, sent] = await at(p.server, 2, `app.got(${JSON.stringify(old)}); say(app.show()); say(app.out());`); assert.equal(seen, '4 /10'); assert.equal(sent, '{"midair":"shop:2","data":{"score":4}}');
    const [err, ev] = await at(p.app, 1, `let ev = null; $r.on((e) => { if (e.type === 'update-required') ev = e.side; }); let err = 'none'; try { app.got(${JSON.stringify(sent)}); } catch (e) { err = [e.code, e.message, app.show()]; } say(err); say(ev);`);
    assert.equal(err[0], 'MIDAIR_UPDATE'); assert.match(err[1], /written as shop:2, and this program knows shop:1/); assert.equal(err[2], '0 clicks'); assert.equal(ev, 'new');
  } finally { p.done(); }
});

test('several changes later, and out of order', async () => {
  const src = (n) => { const [k, c] = [[1, 0], [100, 0], [1000, 0], [1000, 0]][n - 1], st = n >= 4 ? ['OPEN', 'DONE'] : ['open', 'done']; return `export interface Job { cost: number; state: string }\nconst jobs: Job[] = [];\nexport const add = (e: number) => { jobs.push({ cost: ${k === 1 ? 'e' : `Math.round(e * ${k})`}, state: '${st[0]}' }); };\nexport const finish = () => { for (const j of jobs) j.state = '${st[1]}'; };\nexport const out = () => JSON.stringify(jobs);\nexport const got = (t: string) => { jobs.splice(0, jobs.length, ...(JSON.parse(t) as Job[])); };\nexport const show = () => jobs.map((j) => '€' + ${k === 1 ? 'j.cost' : `(j.cost / ${k})`} + (j.state === '${st[1]}' ? ' done' : ' open')).join();\n`; };
  const p = pair({ server: src(1), app: src(1) });
  try {
    p.server.release(); p.app.release(); for (const n of [2, 3, 4]) p.server.release({ 'src/main.ts': src(n) }); assert.equal(p.history().n, 4);
    p.app.release({ 'src/main.ts': src(1) + 'export const extra = 1;\n' }); assert.equal(p.history().programs.app.n, 1); // changed, but not this
    p.app.release({ 'src/main.ts': src(2) }); assert.equal(p.history().programs.app.n, 2);
    refused(() => p.app.release({ 'src/main.ts': src(2).replaceAll("'open'", "'waiting'").replaceAll(' open', ' waiting').replace(/\* 100\b/, '* 500').replace(/\/ 100\b/, '/ 500') }), /other programs are already at shop:4|other programs moved on/);
    p.app.release({ 'src/main.ts': src(4) }); assert.equal(p.history().n, 4); assert.equal(p.history().programs.app.n, 4);
    for (const s of [1, 2, 3, 4]) { const [m] = await at(p.server, s, `app.add(2.5); app.finish(); app.add(3); say(app.out());`); for (const a of [1, 2, 3, 4]) { const [r, b] = await at(p.app, a, `app.got(${JSON.stringify(m)}); say(app.show()); say(app.out());`); assert.equal(r, '€2.5 done,€3 open', `${s} to ${a}`); assert.equal((await at(p.server, s, `app.got(${JSON.stringify(b)}); say(app.show());`))[0], r); } }
  } finally { p.done(); }
});

test('what cannot be followed is asked about, and answers are remembered', () => {
  const cases = [
    [`export const peek = (t: string) => '€' + JSON.parse(t).price;`, /reads 'price' from data without a type/, `'src/main.ts#peek: price': 'ok'`],
    [`export const leak = (x: any) => { const y = globalThis.structuredClone(x); return JSON.stringify(y); };`, /sends data without a type/, `'src/main.ts#leak: JSON.stringify': 'ok'`],
    [`import { queue } from '../lib/queue.js'; export const tell = () => queue.add('item', items[0]);`, /hands Item to queue\.add/, `'queue.add': 'kept'`],
    [`import { schema } from '../lib/queue.js'; export const check = (t: string) => { const m = JSON.parse(t); const i: Item = schema.parse(m); return i; };`, /schema\.parse is handed data from a message before anyone says what it is/, `'src/main.ts#check: schema.parse': 'ok' }, outside: { 'schema.parse': 'new'`],
  ];
  for (const [line, re, ok] of cases) {
    const p = pair({ a: plain() + line });
    p.a.put('lib/queue.d.ts', 'export declare const queue: { add(name: string, data: unknown): void }; export declare const schema: { parse(x: unknown): any };');
    try { p.a.release(); refused(() => p.a.release({ 'src/main.ts': plain(U, D) + line }), re); p.a.release({}, `export default { wire: { ${ok} } };`); p.a.release({ 'src/main.ts': plain((x) => `Math.round(${x} * 1000)`, (x) => `(${x} / 1000)`) + line }, /outside/.test(ok) ? `export default { outside: { 'schema.parse': 'new' } };` : undefined); assert.equal(p.history().n, 3); } finally { p.done(); }
  }
  const total = (up, down) => plain(up, down) + `export const sum = () => JSON.stringify({ total: items.reduce((s, i) => s + i.price, 0) });\n`, p = pair({ a: total(id, id) });
  try { p.a.release(); refused(() => p.a.release({ 'src/main.ts': total(U, D) }), /total is sent in src\/main\.ts#sum and changed its meaning \(multiply by 100\), but its type has no name/); } finally { p.done(); }
});

test('a value handed on under another name keeps its unit', async () => {
  const src = (up, down) => `interface Order { price: number; qty: number }\ninterface Line { cost: number }\nconst lines: Line[] = [];\nexport const make = (e: number) => { const o: Order = { price: ${up('e')}, qty: 2 }; return JSON.stringify(o); };\nexport const order = (t: string) => { const o = JSON.parse(t) as Order; lines.push({ cost: o.price }); };\nexport const show = () => lines.map((l) => '€' + ${down('l.cost')}).join();\n`;
  const server = (up, down) => src(up, down).replace(/export const make.*\n/, `export const seed = (e: number) => { lines.push({ cost: ${up('e')} }); };\n`);
  const p = pair({ server: server(id, id), app: src(id, id) });
  try {
    p.server.release(); p.app.release(); p.server.release({ 'src/main.ts': server(U, D) }); assert.equal(p.history().history[0].changes.Order.f.price.k, 100); p.app.release({ 'src/main.ts': src(U, D) }); assert.equal(p.history().n, 2);
    for (const a of [1, 2]) for (const s of [1, 2]) { const [m] = await at(p.app, a, `say(app.make(7.5));`); assert.equal((await at(p.server, s, `app.order(${JSON.stringify(m)}); say(app.show());`))[0], '€7.5'); }
  } finally { p.done(); }
});

test('an object of its own, put into a message, is not converted', async () => {
  const src = (up, down) => `${T}export const mix = (t: string) => { const m = JSON.parse(t); const own: Item = { name: 'own', price: ${up('2')} }; m.push(own); return (m as Item[]).map((i) => i.name + ${down('i.price')}).join(); };
export const part = (t: string) => { const m = JSON.parse(t); const own: Item = { name: 'own', price: ${up('2')} }; m.items.push(own); const first = m.items[0] as Item; return [first, ...(m.items as Item[])].map((i) => i.name + ${down('i.price')}).join(); };
export const out = () => JSON.stringify({ name: 'x', price: ${up('1')} } as Item);\n`;
  const p = pair({ a: src(id, id) });
  try {
    p.a.release(); p.a.release({ 'src/main.ts': src(U, D) });
    for (const v of [1, 2]) assert.deepEqual([...await at(p.a, v, `const l = '[{"name":"a","price":3}]'; say(app.mix(l)); say(app.part('{"items":' + l + '}'));`)], ['a3,own2', 'a3,a3,own2'], `release ${v}`);
  } finally { p.done(); }
});
