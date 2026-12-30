// The same random shop written in euros and in cents. Both print exactly the same, so an
// update in the middle must never change what is printed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { project } from './kit.js';

export const randomUnits = (seed, rounds = 6) => test(`random programs change units without anyone noticing (seed ${seed})`, async () => {
  let s = seed * 7919; const rnd = (n) => ((s = (s * 1103515245 + 12345) & 0x7fffffff) >>> 8) % n, any = (l) => l[rnd(l.length)];
  const K = 100, bad = []; let auto = 0, asked = 0;
  for (let r = 0; r < rounds; r++) {
    const fmtStyle = rnd(3), store = rnd(4), feats = Array.from({ length: 8 }, () => rnd(4)), wrap = rnd(2);
    const make = (cents) => {
      const P = (x) => (cents ? (wrap ? `toMinor(${x})` : `Math.round(${x} * ${K})`) : x), R = (x) => (cents ? `(${x} / ${K})` : x);
      const F = (x) => (fmtStyle === 0 ? `fmt(${x})` : fmtStyle === 1 ? '`€${' + R(x) + '.toFixed(2)}`' : `'€' + ${R(x)}.toFixed(2)`);
      const L = (n) => (cents ? n * K : n);
      const box = [`const all: Item[] = [];`, `const all = new Map<string, Item>();`, `const all: Record<string, Item> = {};`, `class Store { list: Item[] = []; }\nconst all = new Store();`][store];
      const put = ['all.push(x);', 'all.set(x.name, x);', 'all[x.name] = x;', 'all.list.push(x);'][store], list = ['all', '[...all.values()]', 'Object.values(all)', 'all.list'][store];
      const f = [
        [`export const f0 = () => ${list}.map((i) => ${F('i.price')}).join(' ');`, `export function f0() { const o: string[] = []; for (const { price } of ${list}) o.push(${F('price')}); return o.join(' '); }`, `export const f0 = () => ${list}.map(({ price: p, name }) => name + ${F('p')}).join(' ');`, `export function f0() { let o = ''; for (const i of ${list}) { const p = i['price']; o += ${F('p')}; } return o; }`],
        [`let sum = 0; const f1a = (x: Item) => { sum += x.price * x.qty; }; export const f1 = () => ${F('sum')};`, `const f1a = (_: Item) => {}; export const f1 = () => ${F(`${list}.reduce((s, i) => s + i.price * i.qty, 0)`)};`, `const f1a = (_: Item) => {}; export function f1() { let t = 0; for (const i of ${list}) t += i.price; return ${F('t')}; }`, `const seen: number[] = []; const f1a = (x: Item) => { seen.push(x.price); }; export const f1 = () => seen.map((p) => ${F('p')}).join(' ');`],
        [`export const f2 = () => ${list}.filter((i) => i.price > ${L(20)}).length;`, `const LIMIT = ${L(20)}; export const f2 = () => ${list}.some((i) => i.price >= LIMIT);`, `export const f2 = () => [...${list}].sort((a, b) => a.price - b.price).map((i) => i.name).join();`, `export const f2 = () => ${F(`Math.max(0, ...${list}.map((i) => i.price))`)};`],
        [`const top = new Map<string, number>(); const f3a = (x: Item) => { top.set(x.name, Math.max(top.get(x.name) ?? 0, x.price)); }; export const f3 = () => [...top].map(([k, p]) => k + ${F('p')}).join();`, `const f3a = (_: Item) => {}; const mk = (b: number) => { let left = b; return { use: (p: number) => { left -= p; }, show: () => ${F('left')} }; }; const purse = mk(${P('500')}); export const f3 = () => { for (const i of ${list}) purse.use(i.price); return purse.show(); };`, `const tot = { a: 0, n: 0 }; const f3a = (x: Item) => { tot.a += x.price; tot.n++; }; export const f3 = () => ${F('tot.a')} + tot.n;`, `const f3a = (_: Item) => {}; export const f3 = () => 'none';`],
        [`export const f4 = (e: number) => { for (const i of ${list}) i.price += ${P('e')}; };`, `export const f4 = (e: number) => { const i = ${list}[0]; if (i) i.price = ${P('e')}; };`, `export const f4 = (_: number) => { for (const i of ${list}) i.price *= 2; };`, `export const f4 = (_: number) => {};`],
        [`export const f5 = () => { const c = ${list}.map((i) => ({ ...i, name: i.name + 'c' })); return c.map((i) => ${F('i.price')}).join(); };`, `export const f5 = () => { const c = structuredClone(${list}); return c.map((i) => ${F('i.price')}).join(); };`, `export const f5 = () => { const c = JSON.parse(JSON.stringify(${list})) as Item[]; return c.map((i) => ${F('i.price')}).join(); };`, `export const f5 = () => { const c = ${list}.map((i) => Object.assign({}, i)); return c.map((i) => ${F('i.price')}).join(); };`],
      ].map((l, i) => l[feats[i]]).join('\n');
      const body = [`const x: Item = { name, price: ${P('eur')}, qty }`, `const price = ${P('eur')}; const x: Item = { name, price, qty }`, `const x = make(name, ${P('eur')}, qty)`, `const x = { name, qty } as Item; x.price = ${P('eur')}`][feats[6] === 3 ? 0 : feats[6]];
      return `export interface Item { name: string; price: number; qty: number }\n${box}\nconst fmt = (p: number) => '€' + ${R('p')}.toFixed(2);\n${cents && wrap ? `const toMinor = (e: number) => Math.round(e * ${K});\n` : ''}function make(name: string, price: number, qty: number): Item { return { name, price, qty }; }\nexport function add(name: string, eur: number, qty: number) { ${body}; ${put} f1a(x); ${/f3a/.test(f) ? 'f3a(x);' : ''} }\nexport const small = () => add('s', ${2}, 1); export { fmt };\n${f}\nexport const show = () => JSON.stringify([f0(), f1(), f2(), f3(), f5()]);`;
    };
    const back = rnd(3) === 0, p = project({ 'src/main.ts': make(back) });
    try {
      p.release(); let u;
      try { u = p.release({ 'src/main.ts': make(!back) }, `export default { state: { 'src/main.ts#purse': 'keep' } };`); } catch (e) { if (!e.plan) throw e; asked++; if (process.env.DUMP) { const { writeFileSync: w } = await import('node:fs'); w(`${process.env.DUMP}/${seed}-${r}a.ts`, make(back)); w(`${process.env.DUMP}/${seed}-${r}b.ts`, make(!back)); console.log(`# asked ${seed}-${r}:`, JSON.stringify([e.plan.questions.map((q) => q.ask), e.plan.blockers]).slice(0, 700)); } continue; }
      auto++; if (!u.plan.meaning.length) bad.push('nothing converted:\n' + make(back));
      const drive = `async ({ app, update, say }) => { let s = ${seed * 31 + r + 1}; const rnd = (n) => ((s = (s * 48271) % 2147483647) % n); const out = [], ops = 40, at = 5 + rnd(30); for (let i = 0; i < ops; i++) { if (i === at && UPDATE) await update(); const k = rnd(6); if (k < 3) app.add('n' + rnd(6), 1 + rnd(4000) / 100, 1 + rnd(3)); else if (k === 3) app.f4(1 + rnd(9)); else if (k === 4) app.small(); else out.push(app.show()); } out.push(app.show()); say(out); }`;
      const [x, y] = await Promise.all(['true', 'false'].map((w) => p.run({ toString: () => drive.replace('UPDATE', w) })));
      if (JSON.stringify([...x]) !== JSON.stringify([...y])) { const i = x[0].findIndex((v, j) => v !== y[0][j]); bad.push(`${x[0][i]}\n${y[0][i]}\n${make(back)}`); }
    } finally { p.done(); }
  }
  console.log(`# seed ${seed}: ${auto} converted on their own, ${asked} asked`);
  assert.deepEqual(bad, []); assert.ok(auto > 0);
});
