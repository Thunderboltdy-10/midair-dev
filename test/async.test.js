import test from 'node:test';
import assert from 'node:assert/strict';
import { project, scenario, SPLIT } from './kit.js';

test('plain data is converted when used, and whole values before they leave', async () => {
  const out = await scenario(
    `export interface User { id: number; name: string }\nexport const users: User[] = [];\nexport function add(name: string) { users.push({ id: users.length, name }); }\nexport function hi(u: User) { return u.name; }\nexport function dump() { return JSON.stringify(users); }\nexport function first({ name }: User) { return name; }`,
    `export interface User { id: number; first: string; last: string }\nexport const users: User[] = [];\nexport function add(name: string) { const [first, last] = name.split(' '); users.push({ id: users.length, first, last }); }\nexport function hi(u: User) { return u.last + ', ' + u.first; }\nexport function dump() { return JSON.stringify(users); }\nexport function first({ first }: User) { return first; }`,
    async ({ app, update, say }) => { app.add('Ann Lee'); app.add('Bo Ray'); app.add('Cy Fox'); await update(); app.add('Di Kay'); say([app.hi(app.users[0]), app.first(app.users[1]), app.hi(app.users[3])]); say(JSON.parse(app.dump())); }, SPLIT);
  assert.deepEqual(out[0], ['Lee, Ann', 'Bo', 'Kay, Di']);
  assert.deepEqual(out[1].map((u) => Object.keys(u).sort().join()), Array(4).fill('first,id,last'));
});

test('without a two-way conversion the switch waits for old work', async () => {
  const oneWay = SPLIT.replace(/, down\(.*?\}; \}/, '');
  const v1 = `const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));\nexport interface User { name: string }\nexport const u: User = { name: 'Ann Lee' };\nexport async function slow() { await (globalThis as any).gate; await wait(1); return u.name; }\nexport function unrelated() { return 1; }`;
  const v2 = v1.replace('name: string }', 'first: string; last: string }').replace("{ name: 'Ann Lee' }", "{ first: 'Ann', last: 'Lee' }").replace('return u.name', 'return u.last').replace('return 1', 'return 2');
  const out = await scenario(v1, v2, async ({ app, update, say, sleep }) => { let open; globalThis.gate = new Promise((r) => { open = r; }); let done = false; const old = app.slow(); const p = update().then((r) => { done = true; return r; }); while (app.unrelated() !== 2) await sleep(5); say(app.unrelated()); await sleep(100); const waits = !done; open(); await p; say(await old); say(await app.slow()); say(waits); },
    oneWay.replace('export default {', `export default { state: { 'src/main.ts#u': 'keep' },`));
  assert.deepEqual([...out], [2, 'Ann Lee', 'Lee', true]);
});


test('functions that call each other and are never all idle: the update arrives, and the program goes on', async () => {
  const src = (u, d) => `interface Item { name: string; price: number }\nconst items: Item[] = [];\nexport const add = (n: string, e: number) => { items.push({ name: n, price: ${u} }); };\nconst nap = () => new Promise((ok) => setTimeout(ok, 1));\nconst one = async (i: Item) => { await nap(); return i.name + ${d}; };\nexport const all = async () => { const out: string[] = []; for (const i of [...items]) out.push(await one(i)); return out.join(); };\n`;
  const p = project({ 'src/main.ts': src('e', 'i.price') });
  try {
    p.release(); p.release({ 'src/main.ts': src('Math.round(e * 100)', '(i.price / 100)') });
    for (const n of [1, 3]) { // nothing but the calls themselves keeps this program alive
      const l = await p.run(`async ({ app, update, say }) => { for (const k of 'abcdef') app.add(k, 7); let on = true, bad = 0, done = 0; const busy = [${'0,'.repeat(n)}].map(async () => { while (on) { if (await app.all() !== 'a7,b7,c7,d7,e7,f7') bad++; done++; } }); await update(2); on = false; await Promise.all(busy); say([bad, done > 0, await app.all()]); }`);
      assert.deepEqual(l[0], [0, true, 'a7,b7,c7,d7,e7,f7']);
    }
  } finally { p.done(); }
});
