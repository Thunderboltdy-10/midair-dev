// How files refer to each other: every way TypeScript allows has to work in the build and in an update.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { project } from './kit.js';

const loose = { ts: { module: 'ESNext', moduleResolution: 'Bundler', baseUrl: '.', paths: { '@/*': ['./src/*'], shop: ['./src/shop/index.ts'] } } };
test('paths without an extension, folders, aliases and types without the word type', async () => {
  const p = project({
    'src/main.ts': `import { Cart, add, type Line } from './cart';
import total, { Rounding } from '@/sums';
import { currency } from 'shop';
import * as shop from './shop';
export * from './cart';
export { Cart, total, Rounding };
export { currency as unit } from './shop';
export const show = (c: Cart) => total(c) + ' ' + currency + ' ' + Object.keys(shop).sort().join();
export const line = (): Line => ({ price: 1 });
export const later = async () => (await import('./later')).word() + (await import('@/later')).word();
`,
    'src/cart.ts': `import { Line } from './types'; import { Rounding } from './types/kinds';\nexport { Line }; export interface Cart { lines: Line[] }\nexport function add(c: Cart, l: Line, r?: Rounding) { c.lines.push(l); return c; }\n`,
    'src/types/index.ts': `export interface Line { price: number }\n`, 'src/types/kinds.ts': `export type Rounding = 'up' | 'down';\n`,
    'src/sums.ts': `import { Cart } from '@/cart'; import { Rounding } from './types/kinds'; export { Rounding };\nexport default function total(c: Cart) { return c.lines.reduce((n, l) => n + l.price, 0); }\n`,
    'src/shop/index.ts': `export const currency = 'EUR';\nexport * from './name';\n`, 'src/shop/name.ts': `export const name = 'corner';\n`, 'src/later.ts': `export const word = () => 'later';\n`,
  }, loose);
  try {
    p.release();
    const r = p.release({ 'src/main.ts': fs.readFileSync(path.join(p.dir, 'src/main.ts'), 'utf8').replace(`+ ' ' + currency`, `+ '/' + currency`) + `export const deep = async () => (await import('@/later')).word() + shop.name;\n` });
    const [a, b] = await p.run(async ({ app, update, $r, say }) => {
      const c = app.add({ lines: [] }, app.line()); say([app.show(c), app.unit, await app.later()]);
      await update(); say([app.show(c), await $r.mod('src/main.ts').view.deep()]);
    });
    assert.deepEqual(a, ['1 EUR currency,name', 'EUR', 'laterlater']); assert.deepEqual(b, ['1/EUR currency,name', 'latercorner']);
  } finally { p.done(); }
});

test('names that a file only passes on from a package reach new code', async () => {
  const p = project({
    'src/main.ts': `import { join, EOL } from './tools.ts'; import * as tools from './tools.ts';\nexport const f = (a: string) => join(a, 'x') + EOL.length;\nexport const n = () => Object.keys(tools).includes('basename');\n`,
    'src/tools.ts': `export { posix as paths } from 'node:path'; import { posix } from 'node:path'; const { join } = posix; export { join };\nexport { EOL } from 'node:os'; export * from './more.ts';\n`,
    'src/more.ts': `export { basename, extname as ending } from 'node:path'; import * as os from 'node:os'; export { os };\n`,
  });
  try {
    p.release();
    p.release({ 'src/main.ts': `import { join, EOL, paths, basename, ending as end, os } from './tools.ts'; import * as tools from './tools.ts';\nexport const f = (a: string) => [join(a, 'y'), EOL.length > 0, paths.sep, basename('/q/r.ts'), end('r.ts'), os.EOL === EOL, tools.ending('z.js'), tools.os.EOL === EOL].join();\nexport const n = () => Object.keys(tools).includes('basename');\n` });
    const [x] = await p.run(async ({ app, update, say }) => { await update(); say([app.f('a'), app.n()]); });
    assert.deepEqual(x, ['a/y,true,/,r.ts,.ts,true,.js,true', true]);
  } finally { p.done(); }
});

test('code without semicolons', async () => {
  const p = project({ 'src/main.ts': `let log: string[] = []\nexport const mark = (x: object, s: string) => { log.push(s) }\nexport const all = () => log\nexport const make = () => {\n  const a = Object.create(null)\n  return a\n}\n` });
  try {
    p.release();
    p.release({ 'src/main.ts': `let log: string[] = []\nexport const mark = (x: object, s: string) => { log.push(s) }\nexport const all = () => log\nexport const make = () => {\n  const a = Object.create(null)\n  mark(a, 'one')\n  if (a) mark(a, 'two')\n  else mark(a, 'no')\n  switch (1 as number) { case 1:\n    const b = Object\n    mark(b, 'three')\n  }\n  return a\n}\n` });
    const [x] = await p.run(async ({ app, update, say }) => { await update(); app.make(); say(app.all()); });
    assert.deepEqual(x, ['one', 'two', 'three']);
  } finally { p.done(); }
});

test('JSON files are part of the program, and change like code', async () => {
  const p = project({
    'package.json': '{"type":"module","version":"1.0.0"}', 'src/words.json': '{"hi":"hello","list":[1,2]}',
    'src/main.ts': `import pkg from '../package.json' with { type: 'json' }; import words, { hi } from './words.json';\nexport const version = () => pkg.version;\nexport const greet = () => words.hi + hi + words.list.length;\nexport const count = { n: 0 };\nexport const hit = () => ++count.n;\n`,
  }, { ts: { module: 'ESNext', moduleResolution: 'Bundler' } });
  try {
    p.release();
    const r = p.release({ 'package.json': '{"type":"module","version":"1.1.0"}', 'src/words.json': '{"hi":"hola","list":[1,2,3],"bye":"adios"}' });
    const [a, b] = await p.run(async ({ app, update, say }) => { app.hit(); say([app.version(), app.greet()]); await update(); say([app.version(), app.greet(), app.hit()]); });
    assert.deepEqual(a, ['1.0.0', 'hellohello2']); assert.deepEqual(b, ['1.1.0', 'holahola3', 2]);
  } finally { p.done(); }
});

test('a default export that is plain data changes with the code that uses it', async () => {
  const p = project({ 'src/config.ts': `export default { retries: 1, hosts: ['a'] };\n`, 'src/main.ts': `import config from './config.ts';\nexport const f = () => config.retries + config.hosts.join();\n` });
  try {
    p.release(); p.release({ 'src/config.ts': `export default { retries: 3, hosts: ['a', 'b'] };\n` });
    assert.deepEqual([...await p.run(async ({ app, update, say }) => { say(app.f()); await update(); say(app.f()); })], ['1a', '3a,b']);
  } finally { p.done(); }
});

test('plain JavaScript beside the TypeScript goes along, and stays one copy', async () => {
  const files = { 'src/gen/parser.js': `import { n } from './n.js';\nlet used = 0;\nexport function parse(s) { return s + n + ++used; }\n`, 'src/gen/n.js': `export const n = 7;\n`, 'src/gen/parser.d.ts': `export function parse(s: string): string;\n` };
  const p = project({ ...files, 'src/main.ts': `import { parse } from './gen/parser.js';\nexport const f = (s: string) => parse(s);\n` });
  try {
    p.release();
    p.release({ 'src/main.ts': `import { parse } from './gen/parser.js'; import { extra } from './gen/extra.js';\nexport const f = (s: string) => parse(s + '!') + extra;\n`, 'src/gen/extra.js': `export const extra = '+';\n`, 'src/gen/extra.d.ts': `export const extra: string;\n` });
    assert.deepEqual([...await p.run(async ({ app, host, live, say }) => { say(app.f('a')); await host.check(); say(app.f('a')); say(live.version); })], ['a71', 'a!72+', '2.0.0']);
    const r = p.release({ 'src/gen/n.js': `export const n = 8;\n` }, undefined, { allowDead: true });
    assert.equal(r.plan.live, false); assert.match(r.plan.blockers[0].why, /plain JavaScript/);
  } finally { p.done(); }
});

test('an optional part that cannot start here does not hold up the update', async () => {
  const extra = (a, b) => `import { shout } from 'not-installed';\nexport const N = ${a};\nlet hits = 0;\nexport function extra() { hits += N; return shout(hits)${b}; }`;
  const main = (v) => `export const word = () => '${v}';\nexport const more = async () => { try { return (await import('./extra.ts')).extra(); } catch { return 'no extra'; } };`;
  const p = project({ 'src/main.ts': main('one'), 'src/extra.ts': extra(1, ''), 'src/types.d.ts': `declare module 'not-installed' { export function shout(n: number): string }` });
  try {
    p.release(); const r = p.release({ 'src/main.ts': main('two'), 'src/extra.ts': extra(2, ` + '!'`) }); assert.ok(r.plan.live);
    const drive = async ({ app, update, say }) => { say(app.word()); if (process.env.EARLY) say(await app.more()); await update(); say(app.word()); say(await app.more()); };
    assert.deepEqual([...await p.run(drive)], ['one', 'two', 'no extra']); assert.deepEqual([...await p.run(drive, { env: { EARLY: '1' } })], ['one', 'no extra', 'two', 'no extra']);
  } finally { p.done(); }
});
