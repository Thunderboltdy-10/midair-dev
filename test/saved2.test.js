// Saved data: what has to be asked, what the answers do, and what must be left alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { project } from './kit.js';

const FS = `import fs from 'node:fs';\n`, DB = `import { DatabaseSync } from 'node:sqlite';\nconst db = new DatabaseSync('x.db');\ndb.exec('CREATE TABLE IF NOT EXISTS items (name TEXT, price REAL)');\n`, IN = 'Item in node:sqlite';
const U = [null, [(x) => x, (x) => x], [(x) => `Math.round(${x} * 100)`, (x) => `(${x} / 100)`], [(x) => `Math.round(${x} * 1000)`, (x) => `(${x} / 1000)`]];
const base = (v) => `interface Item { name: string; price: number }\nconst items: Item[] = [];\nexport const add = (n: string, e: number) => { items.push({ name: n, price: ${U[v][0]('e')} }); };\nexport const show = () => items.map((i) => i.name + ' €' + ${U[v][1]('i.price')}).join();\n`;
const SAVE = `export const save = () => { for (const i of items) db.prepare('INSERT INTO items VALUES (?, ?)').run(i.name, i.price); };\n`, LOAD = `export const load = () => { items.push(...(db.prepare('SELECT * FROM items').all() as unknown as Item[])); };\n`;
const RAW = `export const raw = () => JSON.stringify(db.prepare('SELECT * FROM items').all());\n`;
const db = (v, more = '', save = SAVE, load = LOAD) => DB + base(v) + save + load + RAW + more;
const kept = `export default { saved: { '${IN}': 'kept' } };`, now = `export default { saved: { '${IN}': 'new' } };`;
const go = (p, v, body) => p.run(`async ({ app, update, say, $r }) => { for (let v = 2; v <= ${v}; v++) await update(v); ${body} }`);
const held = (f, re) => assert.throws(f, (e) => { assert.match(e.message, re); return true; });
const M = (t) => ({ 'src/main.ts': t });

test("'new': rows that the author converted are not converted again", async () => {
  const p = project(M(db(1)));
  try {
    p.release(); p.release(M(db(2)), now); p.release(M(db(3)), kept);
    assert.equal((await go(p, 2, `app.add('a', 3); app.save(); say(app.raw());`))[0], '[{"name":"a","price":300}]');
    const l = await go(p, 3, `app.load(); say(app.show()); app.save(); say(app.raw());`); assert.equal(l[0], 'a €3'); assert.match(l[1], /300.*300/); // 'kept' from the second form on
  } finally { p.done(); }
});

test('code that converts by itself is left alone, now and later', async () => {
  const save = SAVE.replace('i.price)', 'i.price / 100)'), load = `export const load = () => { for (const r of db.prepare('SELECT * FROM items').all() as unknown as { name: string; price: number }[]) items.push({ name: r.name, price: Math.round(r.price * 100) }); };\n`, first = load.replace('Math.round(r.price * 100)', 'r.price');
  const p = project(M(db(1, '', SAVE, first)));
  try {
    p.release(); p.release(M(db(2, '', save, load))); // no question: the code does it all
    held(() => p.release(M(db(3, '', save, load))), /Item in node:sqlite|Item changed its meaning/); p.release(M(db(3, '', save, load)), kept, { as: 3 }); // cents become a thousandth, that code still thinks in cents
    for (const w of [1, 2, 3]) { await go(p, w, `app.add('a', 4.5); app.save();`); }
    for (const r of [1, 2, 3]) { const l = await go(p, r, `app.load(); say(app.show()); say(app.raw());`); assert.equal(l[0], 'a €4.5,a €4.5,a €4.5', `release ${r}`); assert.equal(l[1].match(/4\.5/g).length, 3); }
  } finally { p.done(); }
});

test('new code for saved values: the same form as the rest, or a question', async () => {
  const p = project(M(db(1))), copy = `export const copy = () => { for (const i of items) db.prepare('INSERT INTO items VALUES (?, ?)').run(i.name + '2', i.price); };\n`, half = copy.replace('copy', 'half').replace('i.price)', 'i.price / 2)');
  try {
    p.release(); p.release(M(db(2)), kept); p.release(M(db(2, copy)));
    assert.equal((await go(p, 3, `app.add('a', 3); $r.mod('src/main.ts').view.copy(); say(app.raw());`))[0], '[{"name":"a2","price":3}]');
    held(() => p.release(M(db(2, copy + half))), /half is new and works with Item in node:sqlite/);
    p.release({}, `export default { saved: { 'src/main.ts#half>node:sqlite: run(1)': 'kept' } };`, { as: 4 });
    assert.match((await go(p, 4, `app.add('b', 3); $r.mod('src/main.ts').view.half(); say(app.raw());`))[0], /"b2","price":1.5/);
    // The same function under another name keeps converting.
    p.release(M(db(2, copy.replace('copy', 'duplicate') + half)), undefined, { as: 5 }); assert.match((await go(p, 5, `app.add('c', 3); $r.mod('src/main.ts').view.duplicate(); say(app.raw());`))[0], /"c2","price":3\b/);
  } finally { p.done(); }
});

test('amounts inside a query are asked about when that query changes', () => {
  const q = (n) => `export const big = () => db.prepare('SELECT * FROM items WHERE price > ${n}').all().length;\n`, p = project(M(db(1, q(10))));
  try {
    p.release(); held(() => p.release(M(db(2, q(1000))), kept), /query in src\/main\.ts#big .*price/); p.release(M(db(2, q(10))), kept, { as: 2 }); // left as it was: fine
    held(() => p.release(M(db(2, q(20)))), /query in src\/main\.ts#big/); p.release({}, `export default { wire: { 'src/main.ts#big: prepare': 'ok' } };`, { as: 3 });
  } finally { p.done(); }
});

test('no formula: saved values cannot be converted on the way', () => {
  const s = (one) => DB.replace('price REAL', 'score REAL') + `interface Post { name: string; score: number }\nconst posts: Post[] = [];\nexport const click = (p: Post) => { p.score = ${one ? 'p.score + 1' : 'Math.random() * 10'}; };\nexport const show = (p: Post) => p.score + '${one ? ' clicks' : ' /10'}';\nexport const save = () => { for (const p of posts) db.prepare('INSERT INTO items VALUES (?, ?)').run(p.name, p.score); };\n`;
  const p = project(M(s(true))), m = `meaning: { 'src/main.ts#Post.score': (n: number) => Math.min(10, n * n) }`;
  try { p.release(); held(() => p.release(M(s(false)), `export default { ${m} };`), /no formula|There is no formula to convert it/); held(() => p.release({}, `export default { ${m}, saved: { 'Post in node:sqlite': 'kept' } };`, { as: 2 }), /cannot be converted on the way/); p.release({}, `export default { ${m}, saved: { 'Post in node:sqlite': 'new' } };`, { as: 2 }); } finally { p.done(); }
});

test('codes, yes and no, and offsets', async () => {
  const s = (v) => { const [o, d] = v === 1 ? ['open', 'done'] : ['OPEN', 'DONE'], up = v === 1 ? 'f' : '(f - 32) * 5 / 9', down = v === 1 ? 'j.temp' : 'j.temp * 9 / 5 + 32'; return `import { DatabaseSync } from 'node:sqlite';\nconst db = new DatabaseSync('x.db');\ndb.exec('CREATE TABLE IF NOT EXISTS jobs (state TEXT, temp REAL)');\ninterface Job { state: string; temp: number }\nconst jobs: Job[] = [];\nexport const add = (f: number) => { jobs.push({ state: '${o}', temp: ${up} }); };\nexport const finish = () => { for (const j of jobs) j.state = '${d}'; };\nexport const show = () => jobs.map((j) => (j.state === '${d}' ? 'done' : 'open') + Math.round(${down}) + '°F').join();\nexport const save = () => { for (const j of jobs) db.prepare('INSERT INTO jobs VALUES (?, ?)').run(j.state, j.temp); };\nexport const load = () => { jobs.push(...(db.prepare('SELECT * FROM jobs').all() as unknown as Job[])); };\nexport const raw = () => JSON.stringify(db.prepare('SELECT * FROM jobs').all());\n`; };
  const p = project(M(s(1)));
  try {
    p.release(); held(() => p.release(M(s(2))), /Job/); p.release({}, `export default { saved: { 'Job in node:sqlite': 'kept' } };`, { as: 2 });
    await go(p, 1, `app.add(50); app.save(); app.finish(); app.save();`); const l = await go(p, 2, `app.load(); say(app.show()); app.add(212); app.save(); say(app.raw());`);
    assert.equal(l[0], 'open50°F,done50°F'); assert.equal(l[1], JSON.stringify([['open', 50], ['done', 50], ['open', 50], ['done', 50], ['open', 212]].map(([state, temp]) => ({ state, temp }))));
  } finally { p.done(); }
});

test('files: fields that were split, without a way back', async () => {
  const s = (v) => FS + (v === 1 ? `interface User { name: string }\nlet u: User[] = [];\nexport const set = (n: string) => { u = [{ name: n }]; };\nexport const show = () => u.map((x) => x.name).join();\n` : `interface User { first: string; last: string }\nlet u: User[] = [];\nexport const set = (n: string) => { const [first, last] = n.split(' '); u = [{ first, last }]; };\nexport const show = () => u.map((x) => x.first + '+' + x.last).join();\n`) + `export const save = () => fs.writeFileSync('u.json', JSON.stringify(u));\nexport const load = () => { u = JSON.parse(fs.readFileSync('u.json', 'utf8')) as User[]; };\n`;
  const p = project(M(s(1))), up = `up(old: { name: string }) { const [first, last] = old.name.split(' '); return { first, last }; }`;
  try {
    p.release(); p.release(M(s(2)), `export default { shapes: { 'src/main.ts#User': { ${up} } } };`);
    await go(p, 1, `app.set('Ada Byron'); app.save();`); assert.deepEqual([...await go(p, 2, `app.load(); say(app.show()); app.save(); app.set('x y'); app.load(); say(app.show());`)], ['Ada+Byron', 'Ada+Byron']);
    assert.equal(fs.readFileSync(path.join(p.dir, 'u.json'), 'utf8'), '{"midair":"test:2","data":[{"first":"Ada","last":"Byron"}]}'); // says what it is, because there is no old form
    assert.equal((await go(p, 1, `try { app.load(); say('read'); } catch (e) { say(e.code); }`))[0], 'MIDAIR_UPDATE');
  } finally { p.done(); }
});

test('settings the program only reads: it asks whether the file changed as well', async () => {
  const s = (v) => FS + `interface Config { wait: number }\nconst read = () => JSON.parse(fs.readFileSync('config.json', 'utf8')) as Config;\nexport const show = () => 'waits ' + ${v === 1 ? 'read().wait * 1000' : 'read().wait'} + ' ms';\n`;
  for (const [says, file, sees] of [['kept', 5, 'waits 5000 ms'], ['new', 5000, 'waits 5000 ms']]) {
    const p = project({ ...M(s(1)), 'config.json': `{"wait":${file}}` });
    try { p.release(); held(() => p.release(M(s(2))), /Config changed, and it is read from node:fs/); p.release({}, `export default { saved: { 'Config in node:fs': '${says}' } };`, { as: 2 }); assert.equal((await go(p, 2, `say(app.show());`))[0], sees); } finally { p.done(); }
  }
});

test('messages are asked about; when the other side changes as well, they are left alone', async () => {
  const s = (v) => base(v) + `export const send = async () => (await new Response(JSON.stringify(items)).text());\nexport const post = () => fetch('http://127.0.0.1:1/', { method: 'POST', body: JSON.stringify({ items }) }).catch(() => 0);\nexport const got = async (r: Response) => { items.push(...((await r.json()) as Item[])); };\n`;
  const p = project(M(s(1)));
  try { p.release(); assert.throws(() => p.release(M(s(2))), (e) => { assert.deepEqual(e.plan.questions.map((q) => `${q.kind} ${q.id}`).sort(), ['service 127.0.0.1:1', 'service requests', 'service the web']); return true; }); p.release({}, `export default { services: { '127.0.0.1:1': 'new', requests: 'new', 'the web': 'new' } };`, { as: 2 }); assert.deepEqual([...await go(p, 2, `app.add('a', 3); say(await app.send()); await app.got(new Response('[{"name":"b","price":700}]')); say(app.show());`)], ['[{"name":"a","price":300}]', 'a €3,b €7']); } finally { p.done(); }
});

test('questions off: nothing goes live that is not sure, and "contract": false switches it off', () => {
  const p = project(M(db(1)), { questions: false }), q = project(M(FS + base(1) + `export const save = () => fs.writeFileSync('d', JSON.stringify(items));\n`), { contract: false });
  try {
    p.release(); const r = p.release(M(db(2)), undefined, { allowDead: true }); assert.equal(r.plan.live, false); assert.ok(!r.plan.hold); assert.equal(r.map.contract.base['node:sqlite'].Item, 2);
    q.release(); const s = q.release(M(FS + base(2) + `export const save = () => fs.writeFileSync('d', JSON.stringify(items));\n`)); assert.equal(s.map.contract, undefined);
  } finally { p.done(); q.done(); }
});

test('a program that has saved data can start sharing its history', async () => {
  const s = (v, x = '') => FS + base(v) + `export const save = () => fs.writeFileSync('d', JSON.stringify(items));\nexport const load = () => { items.push(...(JSON.parse(fs.readFileSync('d', 'utf8')) as Item[])); };\n` + x, p = project(M(s(1))), cfg = () => JSON.parse(fs.readFileSync(path.join(p.dir, 'midair.json'), 'utf8'));
  try {
    p.release(); p.release(M(s(2))); p.put('midair.json', JSON.stringify({ ...cfg(), contract: 'shop.contract.json' })); p.release(M(s(2, 'export const x = 1;\n'))); p.release(M(s(3)));
    const h = JSON.parse(fs.readFileSync(path.join(p.dir, 'shop.contract.json'), 'utf8')); assert.equal(h.n, 3); assert.deepEqual(h.names, ['test']);
    await go(p, 1, `app.add('a', 4.5); app.save();`); for (const v of [2, 3, 4]) assert.equal((await go(p, v, `app.load(); say(app.show()); app.save();`))[0], 'a €4.5');
  } finally { p.done(); }
});

test('values that cannot be followed are asked about, never saved or read in silence', () => {
  const load = (v, how) => `export const load = () => { for (const r of db.prepare('SELECT * FROM items').all() as any[]) items.push({ name: r.name, price: ${how(v)} }); };\n`;
  const cases = {
    'a helper that takes anything, handed around as a value': [(v) => `const run = (sql: string, v: unknown[]) => { db.prepare(sql).run(...(v as any[])); };\nconst how: { put: (sql: string, v: unknown[]) => void } = { put: run };\nexport const save = () => { for (const i of items) how.put('INSERT INTO items VALUES (?, ?)', [i.name, i.price]); };\n`, /cannot see what is in it/],
    'a method of a class': [(v) => `class Store { put(...v: any[]) { db.prepare('INSERT INTO items VALUES (?, ?)').run(...v); } }\nexport const store: { put(...v: any[]): void } = new Store();\nexport const save = () => { for (const i of items) store.put(i.name, i.price); };\n`, /cannot see what is in it/],
    'arithmetic on something without a type': [(v) => load(v, (v) => (v === 1 ? 'r.price * 1' : 'Math.round(r.price * 1)')), /Item|price/],
  };
  for (const [name, [src, re]] of Object.entries(cases)) { const p = project(M(db(1, '', src(1), ''))); try { p.release(); held(() => p.release(M(db(2, '', src(2), '')), `export default { meaning: { 'src/main.ts#Item.price': (old: number) => old * 100 } };`), re); } catch (e) { throw new Error(`${name}: ${e.message}`); } finally { p.done(); } }
});

test('a history of its own costs nothing for messages that have nothing to do with saved data', async () => {
  const web = `export const web = () => (JSON.parse(process.env.SOME_ITEMS!) as Item[]).length;\n`, src = (v) => FS + base(v) + web + `export const save = () => fs.writeFileSync('d', JSON.stringify(items));\nexport const load = () => { items.push(...(JSON.parse(fs.readFileSync('d', 'utf8')) as Item[])); };\nexport const each = () => { items.push(...fs.readFileSync('l', 'utf8').split('\\n').map((x) => JSON.parse(x) as Item)); };\n`, p = project(M(src(1)));
  try {
    p.release(); p.release(M(src(2))); p.put('d', '[{"name":"a","price":4.55}]'); p.put('l', '{"name":"b","price":7}\n{"name":"c","price":8}');
    const l = await go(p, 2, `const was = $r.wire.arrived; let n = 0; $r.wire.arrived = function (...a) { n++; return was.apply(this, a); }; process.env.SOME_ITEMS = '[{"name":"x","price":1}]'; say(app.web()); say(n); say(/native/.test(Function.prototype.toString.call(JSON.parse))); app.load(); app.each(); say(app.show());`);
    assert.deepEqual([...l], [1, 0, true, 'a €4.55,b €7,c €8']);
  } finally { p.done(); }
});
