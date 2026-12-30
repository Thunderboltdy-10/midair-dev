// Two random programs exchange random data through random versions. Whatever the versions,
// both sides must always show what a pair that was never updated would show.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pair, at } from './wire-kit.js';

export const randomWire = (seed, rounds = 3) => test(`random programs of random versions understand each other (seed ${seed})`, async () => {
  let s = seed * 7919; const rnd = (n) => ((s = (s * 1103515245 + 12345) & 0x7fffffff) >>> 8) % n, any = (l) => l[rnd(l.length)];
  let asked = 0, checked = 0; const bad = [];
  for (let r = 0; r < rounds; r++) {
    const style = { nest: rnd(3), wrap: rnd(3), send: rnd(3), get: rnd(4) };
    const make = (v, side) => {
      const num = (x) => (v.k === 1 ? x : `Math.round(${x} * ${v.k})`), eur = (x) => (v.k === 1 ? x : `(${x} / ${v.k})`), hot = (x) => (v.f ? `(${x} * 1.8 + 32)` : x), cold = (x) => (v.f ? `((${x} - 32) / 1.8)` : x);
      const [on, off] = v.up ? ['ON', 'OFF'] : ['on', 'off'], nm = v.title ? 'title' : 'name';
      const fields = `${nm}: string; price: number; heat: number; mode: string`;
      const types = [`export interface Item { ${fields} }`, `export interface Item { ${fields}; parts?: Item[] }`, `export interface Seller { fee: number }\nexport interface Item { ${fields}; seller?: Seller }`][style.nest];
      const more = [``, `, parts: e > 5 ? [] : [mk(n + 'p', e + 5, t, b)]`, `, seller: { fee: ${num('e')} }`][style.nest], showMore = [`''`, `(i.parts ?? []).map(line).join('')`, `(i.seller ? ' fee ' + ${eur('i.seller.fee')}.toFixed(2) : '')`][style.nest];
      const msg = ['Item[]', '{ list: Item[]; at: string }', 'Record<string, Item>'][style.wrap], pack = ['items', `{ list: items, at: 'x' }`, `Object.fromEntries(items.map((i, n) => ['k' + n, i]))`][style.wrap], open = ['m', 'm.list', 'Object.values(m)'][style.wrap];
      const send = [`export const out = () => JSON.stringify(${pack});`, `const enc = (x: unknown) => JSON.stringify(x);\nexport const out = () => { const p: ${msg} = ${pack}; return enc(p); };`, `export const out = () => { const p: ${msg} = ${pack}; return Response.json(p).text(); };`][style.send];
      const get = [`const m = JSON.parse(t) as ${msg};`, `const m: ${msg} = JSON.parse(t);`, `const m = await load<${msg}>(t);`, `const raw = JSON.parse(t); const m = raw as ${msg};`][style.get];
      return `${types}\nlet items: Item[] = [];\nasync function load<R>(t: string): Promise<R> { return (await new Response(t).json()) as R; }\nconst mk = (n: string, e: number, t: number, b: boolean): Item => ({ ${nm}: n, price: ${num('e')}, heat: ${hot('t')}, mode: b ? '${on}' : '${off}'${more} });\nexport const add = (n: string, e: number, t: number, b: boolean) => { items.push(mk(n, e, t, b)); };\n${send}\nexport const got = async (t: string) => { ${get} items = [...${open}]; };\nconst line = (i: Item): string => i.${nm} + ' €' + ${eur('i.price')}.toFixed(2) + ' ' + ${cold('i.heat')}.toFixed(1) + '° ' + (i.mode === '${on}' ? 'yes' : 'no') + ${showMore};\nexport const show = () => items.map(line).join('; ');\nexport const side = '${side}';\n`;
    };
    const vs = [{ k: any([1, 100]), f: rnd(2), up: rnd(2), title: rnd(2) }];
    while (vs.length < 4) { const v = { ...vs.at(-1) }; const c = rnd(5); if (c === 0) v.f ^= 1; else if (c === 1) v.up ^= 1; else if (c === 2) v.title ^= 1; else v.k = any([1, 100, 1000, 10000].filter((x) => x !== v.k)); vs.push(v); }
    const p = pair({ server: make(vs[0], 'server'), app: make(vs[0], 'app') }), has = { server: 1, app: 1 };
    try {
      p.server.release(); p.app.release();
      const go = (side, i) => { const a = vs[i - 1], b = vs[i], sw = a.title !== b.title, [x, y] = a.title ? ['title', 'name'] : ['name', 'title']; return p[side].release({ 'src/main.ts': make(b, side) }, sw ? `export default { shapes: { 'src/main.ts#Item': { up: (o: any) => ({ ${y}: o.${x} }), down: (o: any) => ({ ${x}: o.${y} }) } } };` : undefined); };
      try {
        const first = any(['server', 'app']), other = first === 'server' ? 'app' : 'server';
        for (let i = 1; i < vs.length; i++) { go(first, i); has[first]++; if (rnd(3)) while (has[other] < has[first]) { go(other, has[other]); has[other]++; } }
      } catch (e) { if (!e.plan) throw e; asked++; if (process.env.WHY) console.log('# asked', e.message.slice(0, 900), vs); }
      const people = Array.from({ length: 3 }, (_, i) => [`n${i}`, rnd(900) / 100 + 0.25, rnd(40), !!rnd(2)]);
      // A message goes back and forth between programs of any version.
      for (let j = 0; j < 4; j++) {
        const hops = Array.from({ length: 4 }, (_, i) => { const side = i % 2 ? 'app' : 'server'; return [side, 1 + rnd(has[side])]; }); let text = null, want = null;
        for (const [side, v] of hops) {
          const [seen, out] = await at(p[side], v, `${text === null ? people.map((x) => `app.add(...${JSON.stringify(x)});`).join('') : `await app.got(${JSON.stringify(text)});`} say(app.show()); say(await app.out());`);
          want ??= seen; checked++; if (seen !== want) { bad.push(`${JSON.stringify(hops)} at ${side} ${v}\n${want}\n${seen}\n${text}\n${JSON.stringify(vs)}`); break; } text = out;
        }
      }
    } finally { p.done(); }
  }
  console.log(`# seed ${seed}: ${checked} messages, ${asked} of ${rounds} asked`);
  assert.deepEqual(bad, []); assert.ok(checked > 0);
});
