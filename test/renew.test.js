// Parts that cannot be converted are made anew, next to the old ones.
import test from 'node:test';
import assert from 'node:assert/strict';
import { project } from './kit.js';

const main = `import { make } from './part.ts';
import { live as $l } from './live.ts';
export interface Part { draw(): string }
export let parts: Part[] = [make(1)];
export let clicks = 0;
export function click() { clicks++; }
export function show() { return parts.map((p) => p.draw()).join() + ':' + clicks; }
export function again() { return make(2).draw(); }
$l.on(() => { parts = [...parts, make(3)]; });
`;
const lives = `const l: (() => void)[] = []; export const live = { on(f: () => void) { l.push(f); } }; export function fire() { for (const f of l) f(); }`;
const part = (n) => (n === 1
  ? `let made = 0;\nclass Pipe { size: number; constructor(s: number) { this.size = s; } get() { return 'old' + this.size; } }\nfunction sign(p: Pipe) { return p.get() + '!'; }\nexport function make(s: number) { made++; const p = new Pipe(s); return { draw: () => sign(p) + made }; }`
  : `let made = 100;\nclass Pipe { size: number; layout: { wide: number }; constructor(s: number) { this.size = s; this.layout = { wide: s * 10 }; } get() { return 'new' + this.layout.wide; } }\nfunction sign(p: Pipe) { return p.get() + '?'; }\nexport function make(s: number) { made++; const p = new Pipe(s); return { draw: () => sign(p) + made }; }`);
const files = (n) => ({ 'src/main.ts': main, 'src/live.ts': lives, 'src/part.ts': part(n) });

test('renewed files: old objects keep their code, new ones are made by the new code, and unchanged code finds the new file', async () => {
  const p = project(files(1));
  try {
    p.release(); assert.throws(() => p.release({ 'src/part.ts': part(2) }, undefined, { as: 2 }), /get 'layout'/);
    const r = p.release({}, "export default { renew: ['src/part.ts'] };", { as: 2 }); assert.equal(r.plan.questions.length, 0);
    p.release({ 'src/part.ts': part(2).replace("'?'", "'#'") }, undefined, { as: 3 });
    const out = await p.run(async ({ app, update, say, $r }) => {
      app.click(); say(app.show()); await update(); app.click(); say(app.show()); say(app.again());
      const l = $r.mod('src/live.ts').view; l.fire(); say(app.show()); await update(); say(app.show()); say(app.again());
    });
    assert.deepEqual([...out], ['old1!1:1', 'old1!1:2', 'new20?101', 'old1!1,new30?102:2', 'old1!1,new30#102:2', 'new20#103']);
  } finally { p.done(); }
});
test('renewed files: old parts must not trip over what changed around them', () => {
  const p = project({ 'src/main.ts': `import { make } from './part.ts';\nexport interface Box { w: number }\nexport const box: Box = { w: 2 };\nexport const part = make(box);\nexport const show = () => part();`, 'src/part.ts': `import type { Box } from './main.ts';\nexport function make(b: Box) { return () => b.w * 2; }` });
  try {
    p.release();
    assert.throws(() => p.release({ 'src/main.ts': `import { make } from './part.ts';\nexport interface Box { width: number }\nexport const box: Box = { width: 2 };\nexport const part = make(box);\nexport const show = () => part();`, 'src/part.ts': `import type { Box } from './main.ts';\nexport function make(b: Box) { return () => b.width * 2; }` },
      "export default { renew: ['src/part.ts'], shapes: { 'src/main.ts#Box': { up: (o: { w: number }) => ({ width: o.w }) } }, state: { 'src/main.ts#box': 'keep', 'src/main.ts#part': 'keep' } };"), /it is renewed, so the old one keeps running for a while, but it depends on src\/main\.ts#Box/);
  } finally { p.done(); }
});
test('renew: a name that fits no file is refused', () => {
  const p = project(files(1));
  try { p.release(); assert.throws(() => p.release({ 'src/part.ts': part(2) }, "export default { renew: ['src/parts/**'] };"), /no file of the program fits/); } finally { p.done(); }
});
test('new files: starting values that need other new files, replaced code, and top-level work', async () => {
  const p = project({ 'src/main.ts': `export function rate() { return 1; }\nexport let hits = 0;\nexport function hit() { hits++; return hits; }\nexport function show() { return 'one'; }` });
  try {
    p.release();
    p.release({
      'src/main.ts': `import { list, KIND } from './list.ts';\nimport { late } from './late.ts';\nexport function rate() { return 2; }\nexport let hits = 0;\nexport function hit() { hits++; return hits; }\nexport function show() { return [KIND, ...list, late].join(); }`,
      'src/list.ts': `import { item, WIDE } from './item.ts';\nexport const KIND = 'k';\nexport const list: string[] = [item(1)];\nlist.push(item(WIDE));\n`,
      'src/item.ts': `export const WIDE = 5;\nconst sizes = new Map<number, string>();\nsizes.set(1, 'small');\nexport function item(n: number) { return sizes.get(n) ?? 'x' + n; }`,
      'src/late.ts': `import { rate } from './main.ts';\nimport { list } from './list.ts';\nconst twice = () => rate() * 2;\nexport const late = twice() + ':' + list.length;`,
    });
    const out = await p.run(async ({ app, update, say }) => { say(app.show()); const r = await update(); say(app.show()); });
    assert.deepEqual([...out], ['one', 'k,small,x5,4:2']);
  } finally { p.done(); }
});
