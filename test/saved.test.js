// Data that is saved outlives the version that wrote it. Every version has to read what any other wrote.
import test from 'node:test';
import assert from 'node:assert/strict';
import { project } from './kit.js';
import { writeBuild } from '../src/release.js';

const FS = `import fs from 'node:fs';\n`, DB = `import { DatabaseSync } from 'node:sqlite';\nconst db = new DatabaseSync('x.db');\ndb.exec('CREATE TABLE IF NOT EXISTS items (name TEXT, price REAL)');\n`;
const ITEM = `interface Item { name: string; price: number }\nconst items: Item[] = [];\nexport const add = (n: string, e: number) => { items.push({ name: n, price: UP(e) }); };\nexport const show = () => items.map((i) => i.name + ' €' + DOWN(i.price)).join();\nexport const clear = () => { items.length = 0; };\n`;
const BEST = `let best = 0;\nexport const add = (n: string, e: number) => { best = UP(e); };\nexport const show = () => 'x €' + DOWN(best);\nexport const clear = () => { best = 0; };\n`;
const WAYS = {
  'a JSON file': [FS + ITEM + `export const save = () => fs.writeFileSync('d', JSON.stringify(items));\nexport const load = () => { items.push(...(JSON.parse(fs.readFileSync('d', 'utf8')) as Item[])); };\n`],
  'JSON lines, through helpers': [FS + ITEM + `const line = (x: unknown) => JSON.stringify(x) + '\\n';\nconst parse = <V>(t: string): V => JSON.parse(t);\nconst text = () => fs.readFileSync('d', 'utf8');\nexport const save = () => { fs.writeFileSync('d', ''); for (const i of items) fs.appendFileSync('d', line(i)); };\nexport const load = () => { for (const l of text().trim().split('\\n')) items.push(parse<Item>(l)); };\n`],
  'one number in a file': [FS + BEST + `export const save = () => fs.writeFileSync('d', String(best));\nexport const load = () => { best = Number(fs.readFileSync('d', 'utf8')); };\n`],
  'a number in localStorage': [BEST + `export const save = () => localStorage.setItem('best', \`\${best}\`);\nexport const load = () => { best = parseFloat(localStorage.getItem('best') ?? '0'); };\n`],
  'lines of text': [FS + ITEM + `export const save = () => { const rows = items.map((i) => i.name + ';' + i.price); fs.writeFileSync('d', rows.join('\\n')); };\nexport const load = () => { for (const l of fs.readFileSync('d', 'utf8').split('\\n')) { const [name, p] = l.split(';'); items.push({ name, price: Number(p) }); } };\n`],
  'a binary file': [FS + `import v8 from 'node:v8';\n` + ITEM + `export const save = () => fs.writeFileSync('d', v8.serialize(items));\nexport const load = () => { items.push(...(v8.deserialize(fs.readFileSync('d')) as Item[])); };\n`],
  'a database': [DB + ITEM + `export const save = () => { db.exec('DELETE FROM items'); const st = db.prepare('INSERT INTO items VALUES (?, ?)'); for (const { name, price } of items) st.run(name, price); };\nexport const load = () => { items.push(...(db.prepare('SELECT * FROM items').all() as unknown as Item[])); };\n`, 'Item in node:sqlite'],
  'a database, row by row': [DB + ITEM + `interface Row { name: string; price: number }\nexport const save = () => { db.exec('DELETE FROM items'); for (const i of items) db.prepare('INSERT INTO items VALUES ($n, $p)').run({ $n: i.name, $p: i.price }); };\nexport const load = () => { for (const r of db.prepare('SELECT * FROM items').all() as unknown as { name: string; price: number }[]) items.push({ name: r.name, price: r.price }); };\n`, 'Item in node:sqlite'],
  'a database and nothing in memory': [DB + `interface Item { name: string; price: number }\nlet wait: [string, number] | null = null;\nexport const add = (n: string, e: number) => { wait = [n, e]; };\nexport const save = () => { db.exec('DELETE FROM items'); if (wait) put(wait[0], wait[1]); };\nconst put = (n: string, e: number) => { db.prepare('INSERT INTO items VALUES (?, ?)').run(n, UP(e)); };\nlet seen = '';\nexport const load = () => { seen = (db.prepare('SELECT * FROM items').all() as unknown as Item[]).map((i) => i.name + ' €' + DOWN(i.price)).join(); };\nexport const show = () => seen;\nexport const clear = () => { seen = ''; };\n`, 'Item in node:sqlite'],
  'a sum and a filter': [DB + ITEM + `export const save = () => { db.exec('DELETE FROM items'); for (const i of items) db.prepare('INSERT INTO items VALUES (?, ?)').run(i.name, i.price); };\nlet t = '';\nexport const load = () => { const { sum } = db.prepare('SELECT SUM(price) AS sum FROM items WHERE price > ?').get(UP2(1)) as { sum: number }; t = 'x €' + DOWN(sum); };\nexport const seen = () => t;\n`, 'Item in node:sqlite'],
};
const K = [null, [1, (x) => x, (x) => x], [100, (x) => `Math.round(${x} * 100)`, (x) => `(${x} / 100)`], [1000, (x) => `Math.round(${x} * 1000)`, (x) => `(${x} / 1000)`]];
const at = (s, v) => s.replace(/UP2\((\d)\)/g, (_, x) => String(x * K[v][0])).replace(/UP\(([\w.]+)\)/g, (_, x) => K[v][1](x)).replace(/DOWN\(([\w.]+)\)/g, (_, x) => K[v][2](x));
const opts = { args: ['--experimental-webstorage', '--localstorage-file=./ls.db'], timeout: 60000 };

for (const [name, [src, ask]] of Object.entries(WAYS)) test(`${name}: every version reads what every other saved`, { concurrency: false }, async () => {
  const p = project({ 'src/main.ts': at(src, 1) }), go = (v, body) => p.run(`async ({ app, update, say }) => { for (let v = 2; v <= ${v}; v++) await update(v); const show = app.seen ?? app.show; ${body} }`, opts);
  try {
    p.release(); let last;
    if (ask) assert.throws(() => p.release({ 'src/main.ts': at(src, 2) }, undefined, { as: 2 }), (e) => { const q = e.plan.questions; assert.deepEqual([q.map((x) => [x.kind, x.id]), e.plan.blockers], [[['saved', ask]], []], e.message); return true; });
    for (const v of [2, 3]) last = p.release({ 'src/main.ts': at(src, v) }, ask && v === 2 ? `export default { saved: { ${JSON.stringify(ask)}: 'kept' } };` : undefined, { as: v }); // asked once, not again
    const x = name.includes('number in') || name.startsWith('a sum') ? 'x' : 'tea', all = `${x} €4.55`;
    for (const w of [1, 2, 3]) { // written by one version, read by all three, and written back by each
      for (const r of [1, 2, 3]) {
        await go(w, `app.add('tea', 4.55); app.save();`);
        const [a, b] = await go(r, `app.load(); say(show()); ${/nothing|sum/.test(name) ? '' : 'app.save();'} app.clear(); app.load(); say(show());`); assert.deepEqual([a, b], [all, all], `written by ${w}, read by ${r}`);
        assert.equal((await go(w, `app.load(); say(show());`))[0], all, `written by ${w}, changed by ${r}`);
      }
    }
    assert.deepEqual([...await p.run(`async ({ app, update, say }) => { const show = app.seen ?? app.show; app.add('tea', 4.55); app.save(); for (const v of [2, 3]) { await update(v); app.clear(); app.load(); say(show()); ${/nothing|sum/.test(name) ? '' : 'app.save();'} } }`, opts)], [all, all], 'while running');
    writeBuild(p.cfg(), last.files); assert.deepEqual([...await p.run(`async ({ app, say }) => { const show = app.seen ?? app.show; app.load(); say(show()); app.add('tea', 4.55); app.save(); }`, opts)], [all], 'after a restart');
  } finally { p.done(); }
});
