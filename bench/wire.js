// What does a contract cost per message? Lists of 200 items, sent and received.
import { pair, at } from '../test/wire-kit.js';
const src = (k) => `export interface Item { id: number; name: string; price: number; tags: string[] }
const list: Item[] = Array.from({ length: 200 }, (_, i) => ({ id: i, name: 'item ' + i, price: ${k === 1 ? 'i' : `i * ${k}`}, tags: ['a', 'b'] }));
export const reset = () => { list.length = 0; for (let i = 0; i < 200; i++) list.push({ id: i, name: 'item ' + i, price: ${k === 1 ? 'i' : `i * ${k}`}, tags: ['a', 'b'] }); };
export const send = () => JSON.stringify(list);
export const get = (t: string) => { const m = JSON.parse(t) as Item[]; return m.length; };
export const other = (t: string) => { const m = JSON.parse(t); return m.length; };
export const show = () => list.map((i) => '€' + ${k === 1 ? 'i.price' : `(i.price / ${k})`}).join();\n`;
const p = pair({ a: src(1) }); p.a.release(); p.a.release({ 'src/main.ts': src(100) });
const body = `const text = app.send(), us = async (f) => { for (let i = 0; i < 2000; i++) f(); const l = []; for (let r = 0; r < 9; r++) { const t = performance.now(); for (let i = 0; i < 1000; i++) f(); l.push(performance.now() - t); } return l.sort((a, b) => a - b)[4].toFixed(1); };
const s = $r.wire.top; const plain = [JSON.parse(text)]; say([await us(() => app.send()), await us(() => app.get(text)), await us(() => app.other(text))]); $r.wire.top = null; say([await us(() => app.send()), await us(() => app.get(text)), await us(() => app.other(text))]);`;
console.log('µs per message'.padEnd(34), 'send'.padStart(8), 'receive'.padStart(8), 'untyped'.padStart(8));
for (const [v, name] of [[1, 'contract, nothing changed yet'], [2, 'talking to an older program']]) { const [on, off] = await at(p.a, v, `app.reset(); ${body}`); if (v === 1) console.log('no contract'.padEnd(34), ...off.map((x) => x.padStart(8))); console.log(name.padEnd(34), ...on.map((x) => x.padStart(8))); }
p.done();
