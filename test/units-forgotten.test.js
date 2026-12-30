// Somebody changes the unit but forgets one place. That may never go through unnoticed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Adapter, openProject } from '../src/ts/adapter.js';
import { plan } from '../src/core/planner.js';
import { project } from './kit.js';

const PARTS = [
  [(P, R) => `export const list = () => items.map((i) => '€' + ${R('i.price')}).join();`], [(P, R) => `export function sum() { let t = 0; for (const { price } of items) t += price; return '€' + ${R('t')}; }`],
  [(P, R) => `const show = (p: number) => \`€\${${R('p')}}\`; export const each = () => items.map((i) => show(i.price));`], [(P, R, L) => `export const dear = () => items.filter((i) => i.price > ${L(50)}).length;`],
  [(P) => `export const gift = () => { items.push({ name: 'gift', price: ${P('voucher()')} }); }; const voucher = () => Number(process.argv[3]);`], [(P) => `export const raise = (e: number) => { for (const i of items) i.price += ${P('e')}; };`],
  [(P, R) => `let best = 0; export const keep = () => { for (const i of items) best = Math.max(best, i.price); return '€' + ${R('best')}; };`], [(P, R) => `export const till = () => { let left = ${P('Number(process.argv[2])')}; return { buy: (i: Item) => { left -= i.price; return '€' + ${R('left')}; } }; };`],
];
const src = (cents, skip) => { let n = 0; const on = () => cents && n++ !== skip, P = (x) => (on() ? `Math.round(${x} * 100)` : x), R = (x) => (on() ? `(${x} / 100)` : x), L = (x) => (on() ? x * 100 : x);
  const text = `export interface Item { name: string; price: number }\nconst items: Item[] = [];\nexport const add = (name: string, eur: number) => { items.push({ name, price: ${P('eur')} }); };\n${PARTS.map(([f]) => f(P, R, L)).join('\n')}`; return { text, n }; };
const total = src(true, -1).n;

test(`one forgotten place out of ${total} is always noticed`, () => {
  const p = project({ 'src/main.ts': src(false).text }), map = (t, prev) => { p.put('src/main.ts', t); return new Adapter(openProject(p.dir + '/tsconfig.json'), prev, 'x').map(); };
  try {
    const a = JSON.parse(JSON.stringify(map(src(false).text, null))), ok = plan(a, map(src(true, -1).text, a));
    assert.equal(ok.live, true, JSON.stringify([ok.questions, ok.blockers])); assert.equal(ok.meaning.length, 3);
    const missed = [];
    for (let k = 0; k < total; k++) { const r = plan(a, map(src(true, k).text, a)); if (r.live) missed.push(k); }
    assert.deepEqual(missed, []);
    // The other way round: starting from cents, going back to euros.
    const c = JSON.parse(JSON.stringify(map(src(true, -1).text, null)));
    for (let k = 0; k < total; k++) { const half = JSON.parse(JSON.stringify(map(src(true, k).text, null))); if (plan(half, map(src(false).text, half)).live) missed.push('back ' + k); }
    assert.equal(plan(c, map(src(false).text, c)).live, true); assert.deepEqual(missed, []);
  } finally { p.done(); }
});
