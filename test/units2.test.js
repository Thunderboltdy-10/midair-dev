// Changes of meaning: unfinished work, later releases, answers, and what has to be refused.
import test from 'node:test';
import assert from 'node:assert/strict';
import { project } from './kit.js';

const SRC = (put, get, x = '') => `export interface Item { name: string; price: number }\nconst items: Item[] = []; const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
export const add = (name: string, p: number) => { items.push({ name, price: ${put('p')} }); }; const fmt = (p: number) => ${get('p')};
export const show = () => items.map((i) => fmt(i.price)).join(' ');\n${x}`;
const E1 = (x) => SRC((p) => p, (p) => `'€' + ${p}`, x), C1 = (x) => SRC((p) => `${p} * 100`, (p) => `'€' + ${p} / 100`, x);
const plan = (v1, v2, decisions) => { const p = project({ 'src/main.ts': v1 }); try { p.release(); return p.release({ 'src/main.ts': v2 }, decisions, { allowDead: true, dry: true }).plan; } finally { p.done(); } };
const refuse = (name, v1, v2, re, decisions) => test('refuses: ' + name, () => { const r = plan(v1, v2, decisions); assert.equal(r.live, false); assert.match(JSON.stringify([r.blockers, r.questions.map((q) => q.ask)]), re); });

test('work that holds an old value in a local variable finishes before the switch', async () => {
  const x = `export async function pay(i: number) { const p = items[i]!.price; await wait(60); return fmt(p); }\nexport async function twice(i: number) { const s = await pay(i); await wait(10); return s + s; }`;
  const p = project({ 'src/main.ts': E1(x) });
  try {
    p.release(); p.release({ 'src/main.ts': C1(x) });
    const out = await p.run(async ({ app, update, say, sleep }) => { app.add('a', 5); const a = app.pay(0), b = app.twice(0); await sleep(5); const u = update(); const c = app.pay(0); const r = await u; say([await a, await b, await c, await app.pay(0), await app.twice(0), app.show()]); say(r.steps.map((s) => s.wait)); });
    assert.deepEqual(out[0], ['€5', '€5€5', '€5', '€5', '€5€5', '€5']); assert.deepEqual(out[1], ['quiet']);
  } finally { p.done(); }
});

test('under constant load, no request ever sees a wrong price', async () => {
  const x = `export async function order(p: number) { const it: Item = { name: 'x', price: ${'PUT'} }; items.push(it); await wait(1); const a = fmt(it.price); await wait(1); const last = items[items.length - 1]!; await wait(1); return [a, fmt(last.price), fmt(items[0]!.price)]; }`;
  const p = project({ 'src/main.ts': E1(x.replace('PUT', 'p')) });
  try {
    p.release(); p.release({ 'src/main.ts': C1(x.replace('PUT', 'p * 100')) });
    p.release({ 'src/main.ts': C1(x.replace('PUT', 'p * 100')) + `\nexport const extra = 1;` }); p.release({ 'src/main.ts': E1(x.replace('PUT', 'p')) + `\nexport const extra = 1;` });
    const out = await p.run(async ({ app, update, say, sleep }) => {
      let on = true, n = 0; const bad = []; app.add('first', 7);
      const work = async () => { while (on) { const r = await app.order(7); n++; if (r.some((s) => s !== '€7')) bad.push(r); } };
      const all = Array.from({ length: 20 }, work); for (let i = 0; i < 3; i++) { await sleep(150); await update(); } await sleep(150); on = false; await Promise.all(all); say([n > 20, bad.length, bad.slice(0, 3), new Set(app.show().split(' ')).size]);
    });
    assert.deepEqual(out[0], [true, 0, [], 1]);
  } finally { p.done(); }
});

test('later releases: untouched old values, a second change, and back again', async () => {
  const p = project({ 'src/main.ts': E1() });
  try {
    p.release(); p.release({ 'src/main.ts': C1() });
    p.release({ 'src/main.ts': C1(`export const load = (s: string) => { items.push(...(JSON.parse(s) as Item[])); };\nexport const sum = () => fmt(items.reduce((s, i) => s + i.price, 0));`) });
    p.release({ 'src/main.ts': SRC((q) => `${q} * 1000`, (q) => `'€' + ${q} / 1000`, `export const load = (s: string) => { items.push(...(JSON.parse(s) as Item[])); };\nexport const sum = () => fmt(items.reduce((s, i) => s + i.price, 0));`) });
    p.release({ 'src/main.ts': E1(`export const sum = () => fmt(items.reduce((s, i) => s + i.price, 0));`) });
    const out = await p.run(async ({ app, $r, update, say }) => {
      const V = () => $r.mod('src/main.ts').view;
      app.add('a', 1); await update(2); app.add('b', 2); await update(3); app.add('c', 3); V().load('[{"name":"j","price":400}]'); say([app.show(), V().sum()]);
      app.add('d', 5); await update(4); app.add('e', 6); V().load('[{"name":"k","price":7000}]'); say([app.show(), V().sum()]);
      await update(5); app.add('f', 8); say([app.show(), V().sum()]);
    });
    assert.deepEqual([...out], [['€1 €2 €3 €4', '€10'], ['€1 €2 €3 €4 €5 €6 €7', '€28'], ['€1 €2 €3 €4 €5 €6 €7 €8', '€36']]);
  } finally { p.done(); }
});

test('the author decides when the code cannot', async () => {
  const v1 = `export interface T { at: number }\nconst l: T[] = []; let last = 0; export const add = (a: number) => { l.push({ at: a }); last = l[l.length - 1]!.at; }; export const show = () => l.map((x) => x.at + ' s').join() + '|' + last + ' s';`;
  const v2 = `export interface T { at: number }\nconst l: T[] = []; let last = 0; export const add = (a: number) => { l.push({ at: clock(a) }); last = l[l.length - 1]!.at; }; function clock(a: number) { let n = 0; for (let i = 0; i < 60; i++) n += a; return n; } export const show = () => l.map((x) => x.at / 60 + ' s').join() + '|' + last / 60 + ' s';`;
  const r = plan(v1, v2); assert.ok(r.questions.length >= 1 && r.questions.every((q) => q.kind === 'meaning'), JSON.stringify(r.questions));
  const p = project({ 'src/main.ts': v1 });
  try {
    p.release(); const x = p.release({ 'src/main.ts': v2 }, `export default { meaning: { 'src/main.ts#T.at': (old: number) => old * 60 } };`);
    assert.deepEqual(x.plan.meaning.map((m) => m.id.replace(/^.*#/, '')).sort(), ['T.at', 'last']);
    const out = await p.run(async ({ app, update, say }) => { app.add(5); await update(); app.add(2); say(app.show()); }); assert.equal(out[0], '5 s,2 s|2 s');
  } finally { p.done(); }
  const s = plan(v1, v2, `export default { meaning: { 'src/main.ts#T.at': 'same', 'src/main.ts#last': 'same' } };`); assert.equal(s.live, true, JSON.stringify([s.questions, s.blockers])); assert.equal(s.meaning.length, 0);
});

const W = `const log = (s: string) => s;\n`;
refuse('only the writer changed scale', E1(), SRC((p) => `${p} * 100`, (p) => `'€' + ${p}`), /different scale/);
refuse('one reader was forgotten', E1('export const sum = () => "€" + items.reduce((s, i) => s + i.price, 0);'), C1('export const sum = () => "€" + items.reduce((s, i) => s + i.price, 0);'), /Item\.price change its meaning/);
refuse('a value from the network', `export const show = async (u: string) => { const r = (await (await fetch(u)).json()) as { price: number }; return r; };\nexport interface P { price: number }\nlet p: P = { price: 0 }; export const load = async (u: string) => { p = await (await fetch(u)).json(); }; export const s = () => '€' + p.price;`, `export const show = async (u: string) => { const r = (await (await fetch(u)).json()) as { price: number }; return r; };\nexport interface P { price: number }\nlet p: P = { price: 0 }; export const load = async (u: string) => { p = await (await fetch(u)).json(); }; export const s = () => '€' + p.price / 100;`, /outside the program|nothing changes on that side/);
refuse('a loop that never ends holds the value', E1('export async function loop() { while (true) { const p = items[0]?.price ?? 0; await wait(5); fmt(p); } }'), C1('export async function loop() { while (true) { const p = items[0]?.price ?? 0; await wait(5); fmt(p); } }'), /loop that never ends/);
refuse('objects are frozen', E1('export const hold = () => Object.freeze(items[0]!);'), C1('export const hold = () => Object.freeze(items[0]!);'), /freezes Item/);
refuse('objects of unknown age', E1('declare const cache: { get(k: string): any };\nexport const old = () => { const i: Item = cache.get("x"); items.push(i); };'), C1('declare const cache: { get(k: string): any };\nexport const old = () => { const i: Item = cache.get("x"); items.push(i); };'), /before or after the update/);
refuse('one list kept in two places', `let a: number[] = [], b: number[] = []; export const add = (p: number) => { a.push(p); b = a; }; export const s = () => a.map((x) => '€' + x).join() + b.map((x) => '€' + x).join();`, `let a: number[] = [], b: number[] = []; export const add = (p: number) => { a.push(p * 100); b = a; }; export const s = () => a.map((x) => '€' + x / 100).join() + b.map((x) => '€' + x / 100).join();`, /more than one place|change its meaning/);
refuse('promises that are still on their way', `const m = new Map<string, Promise<number>>(); export const add = (k: string, p: number) => { m.set(k, Promise.resolve(p)); }; export const s = async (k: string) => '€' + (await m.get(k)!);`, `const m = new Map<string, Promise<number>>(); export const add = (k: string, p: number) => { m.set(k, Promise.resolve(p * 100)); }; export const s = async (k: string) => '€' + (await m.get(k)!) / 100;`, /on their way|change its meaning/);
refuse('a flag whose condition was turned round', `let hot = false; export const set = (t: number) => { if (t > 30) hot = true; else hot = false; }; export const s = () => (hot ? 'hot' : 'cold');`, `let hot = false; export const set = (t: number) => { if (t <= 30) hot = true; else hot = false; }; export const s = () => (!hot ? 'hot' : 'cold');`, /traded places/);

test('giving the value a new name always works', async () => {
  const p = project({ 'src/main.ts': E1('export const hold = () => Object.freeze({ ...items[0]! });') });
  try {
    p.release(); p.release({ 'src/main.ts': E1('export const hold = () => 1;').replaceAll('price', 'cents').replace('cents: p ', 'cents: p * 100 ').replace("'€' + p", "'€' + p / 100") }, `export default { shapes: { 'src/main.ts#Item': { up: (o: { price: number }) => ({ cents: o.price * 100 }) } } };`);
    const out = await p.run(async ({ app, update, say }) => { app.add('a', 5); await update(); app.add('b', 6); say(app.show()); }); assert.equal(out[0], '€5 €6');
  } finally { p.done(); }
});

test('functions that only receive objects and never look at them', async () => {
  const s = (u, d) => `interface Item { name: string; price: number }\nconst items: Item[] = [];\nexport const add = (n: string, e: number) => { items.push({ name: n, price: ${u} }); };\nexport const show = () => items.map((i) => i.name + ' €' + ${d}).join();\nexport const a = async (r: Response) => { items.push(...((await r.json()) as Item[])); };\nexport const b = async (r: Response) => { const l: Item[] = await r.json(); items.push(...l); };\nexport const c = async (r: Response) => { items.push(...(JSON.parse(await r.text()) as Item[])); };\nexport const d = async (r: Response) => { const l: Item[] = JSON.parse(await r.text()); for (const i of l) items.push(i); };\n`;
  for (const contract of [undefined, false]) {
    const p = project({ 'src/main.ts': s('e', 'i.price') }, { contract });
    try { p.release(); p.release({ 'src/main.ts': s('Math.round(e * 100)', '(i.price / 100)') }, contract === false ? undefined : `export default { services: { 'the web': 'new' } };`); assert.equal((await p.run(`async ({ app, update, say }) => { app.add('x', 7); await update(2); for (const k of 'abcd') await app[k](new Response('[{"name":"' + k + '","price":700}]')); say(app.show()); }`))[0], 'x €7,a €7,b €7,c €7,d €7'); } finally { p.done(); }
  }
});
