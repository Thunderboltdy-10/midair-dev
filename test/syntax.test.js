// The compiled program must behave exactly like the original, and so must every
// function after it has been replaced by an identical-looking new version.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { project } from './kit.js';
import { pathToFileURL } from 'node:url';

const SRC = (T) => `
import { EventEmitter } from 'node:events';
import * as os from 'node:path';
const T = '${T}';
export type Opt = { a?: number; b?: { c: number }[] };
export function defaults(a: number, { b = a + 1, ...rest }: any = {}, [x, y = 2]: number[] = [9], ...more: number[]) { const get = () => [a, b, rest, x, y, more]; a++; return get().concat(T ? [] : []); }
export function loops() { const fs: (() => unknown)[] = []; for (let i = 0; i < 3; i++) fs.push(() => i++); for (const k of ['p', 'q']) { let z = k + '1'; fs.push(() => (z += k)); } for (const k in { u: 1, w: 2 }) fs.push(() => k); return [...fs.map((f) => f()), ...fs.map((f) => f()), T.length]; }
export function hoist() { return inner(3); function inner(n: number): number { return n <= 0 ? T.length : inner(n - 1) + 1; } }
export function* gen(n: number): Generator<number, string, number> { let got = 0; for (let i = 0; i < n; i++) got += (yield i + got) ?? 0; return 'end' + got + T.length; }
export async function* agen(n: number) { try { for (let i = 0; i < n; i++) { await null; const r = yield i; if (r) return r; } } finally { log.push('closed' + T.length); } }
export const log: string[] = [];
export function args(this: any) { const f = () => arguments.length; return [f(), this?.v, T.length]; }
export const arrow = (a: number, b = a * 2) => ({ a, b, t: T.length });
export const nested = (a: number) => (b: number) => (c: number) => a * 100 + b * 10 + c + T.length;
label: for (let i = 0; i < 2; i++) { for (;;) { log.push('l' + i); continue label; } }
export class Shape { static count = 0; static #secret = 5; #w = 1; protected h = 2; static peek() { return Shape.#secret; } constructor(w?: number) { Shape.count++; if (w) this.#w = w; } get area() { return this.#w * this.h + T.length; } set area(v) { this.#w = v / this.h; } static is(o: object) { return #w in o; } #priv(n: number) { return n + this.#w; } callPriv() { return this.#priv(1); } *[Symbol.iterator]() { yield this.#w; yield this.h; } async later() { await null; return this.#w; } swap(o: Shape) { [this.#w, o.#w] = [o.#w, this.#w]; } }
export class Sq extends Shape { side; constructor(n: number) { const twice = n * 2; super(twice); this.side = n; } override get area() { return super.area + 1000; } bound = () => this.side + T.length; }
export class Em extends EventEmitter { n = 0; constructor() { super(); this.on('x', (k: number) => { this.n += k; }); } }
export async function flow(n: number) { const out: unknown[] = []; for (const x of [1, 2, 3]) { if (x === 2) continue; out.push(await Promise.resolve(x)); } try { await Promise.reject(new Error('no')); } catch ({ message }: any) { out.push(message); } finally { out.push(await 'fin'); } for await (const v of agen(3)) { if (v === 1) break; out.push(v); } const o = { async m() { return await this.k; }, k: T.length }; out.push(await o.m()); out.push(await Promise.all([1, 2].map(async (q) => { await null; return q * n; }))); return out; }
export function assign() { let a = 1, b = 2; let o: any = {}; const f = () => { [a, b] = [b, a]; ({ a, z: o.z = 5 } = { a: a + 10 } as any); a ||= 3; b **= 2; return { a, b, o, T }; }; return f(); }
export function sw(x: number) { switch (x) { case 1: { const y = x; return (() => y)(); } case 2: let q = 5; return [1].map(() => q)[0]; default: return T.length; } }
export function tpl(s: string) { const tag = (p: TemplateStringsArray, ...v: unknown[]) => p.raw.join('|') + v.join(); return tag\`a\${s}\\n\${T.length}\` + \`it's  "\${s ? \`in\${s}\` : ''}"\`; }
export function closureInCatch() { try { throw { code: 7 }; } catch (e: any) { return (() => e.code + T.length); } }
export const obj = { v: 1, get g() { return this.v + T.length; }, set g(x) { this.v = x; }, m() { return () => this.v; }, async am() { return this.v; }, ['comp' + 'uted'](k: number) { return k + T.length; }, 'quoted-name': () => T.length };
export default function (n: number) { return n + T.length; }
export function ext() { return os.basename('/a/b') + T.length; }
export function opt(o?: Opt) { return [o?.b?.[0]?.c, o?.a ?? T.length]; }
export var legacy = function fact(n: number): number { return n < 2 ? T.length : n * fact(n - 1); };
export function early(this: unknown) { if (T) { function f() { return T.length; } return f(); } return 0; }
export function noArrow() { const self = { x: T.length, get: function () { return this.x; }, arrow: () => typeof undefinedThing }; return [self.get(), self.arrow()]; }
`;
const EXERCISE = async (a) => {
  const o = {}; const col = (g) => { const r = []; let s = g.next(); while (!s.done) { r.push(s.value); s = g.next(1); } r.push(s.value); return r; };
  o.defaults = [a.defaults(1), a.defaults(1, { b: 5, q: 1 }, [1], 7, 8), a.defaults.length];
  o.loops = a.loops(); o.hoist = a.hoist(); o.gen = col(a.gen(3)); o.args = a.args.call({ v: 3 }, 1, 2); o.arrow = [a.arrow(1), a.arrow(1, 5)]; o.nested = a.nested(1)(2)(3);
  const s = new a.Shape(4), q = new a.Sq(3); s.area = 20; o.cls = [a.Shape.count > 0, a.Shape.peek(), s.area, q.area, q.bound(), [...s], [...q], s.callPriv(), a.Shape.is(s), a.Shape.is({}), await s.later(), q instanceof a.Shape, Object.keys(q), JSON.stringify(q), q.constructor.name]; s.swap(q); o.swap = [s.area, q.area];
  const e = new a.Em(); e.emit('x', 4); e.emit('x', 5); o.em = e.n;
  o.flow = await a.flow(3); o.log = [...a.log].slice(0, 3); o.assign = a.assign(); o.sw = [a.sw(1), a.sw(2), a.sw(3)]; o.tpl = a.tpl('s'); o.cic = a.closureInCatch()();
  a.obj.g = 9; o.obj = [a.obj.g, a.obj.m()(), await a.obj.am(), a.obj.computed(1), a.obj['quoted-name']()]; o.def = a.default(1); o.ext = a.ext(); o.opt = [a.opt(), a.opt({ a: 1, b: [{ c: 3 }] })]; o.legacy = a.legacy(4); o.early = a.early(); o.na = a.noArrow();
  const it = a.agen(5); o.agen = [await it.next(), await it.next(0), await it.next('stop'), await it.next()];
  return JSON.parse(JSON.stringify(o));
};
test('compiled and updated code behaves like plain TypeScript', async () => {
  const p = project({ 'src/main.ts': SRC('one'), 'plain/v2.ts': SRC('three') });
  try {
    const plain = async (t) => { const f = path.join(p.dir, `plain-${t}.mjs`); fs.writeFileSync(f, ts.transpileModule(SRC(t), { compilerOptions: { target: 10, module: 99, useDefineForClassFields: true } }).outputText); return EXERCISE(await import(pathToFileURL(f).href)); };
    p.release({}, null, { check: false });
    const r = p.release({ 'src/main.ts': SRC('three') }, null, { check: false });
    // `flow` is exercised across the switch too: nothing may leak between versions.
    const out = await p.run(`async ({ app, update, say, $r }) => { const X = ${EXERCISE.toString()}; const c = app.closureInCatch(), n1 = app.nested(1), n2 = n1(2), sq = new app.Sq(3), g = app.gen(3); g.next(); say(await X(app)); const f = app.flow(2); await update(); say(await X(app)); say([c(), n1(2)(3), n2(3), sq.bound(), sq.area, g.next(1).value]); await f; say([$r.old, $r.ep, $r.now.n]); }`);
    assert.deepEqual(out[0], await plain('one'));
    // `log` is live data: entries written before the update must still be there.
    const want = await plain('three'); assert.equal(out[1].log[2], 'closed3'); delete out[1].log; delete want.log;
    assert.deepEqual(out[1], want);
    assert.deepEqual(out[2], [12, 128, 128, 8, 1017, 2]);
    assert.deepEqual(out[3], [0, null, 0]);
    assert.equal(r.plan.steps.some((s) => s.wait === 'quiet'), false);
  } finally { p.done(); }
});

test('old-style casts, small generic functions, and a whole file handed on as one value', async () => {
  const main = (n) => ({
    'src/main.ts': `import * as stats from './stats.js';\nimport { run } from './run.js';\nconst id = <T>(x: T) => x;\nexport const f = () => run(id(stats)) + ${n};\nexport async function g(x: unknown) { try { await (<{ go(): Promise<number> }>x).go(); } catch (e) { return (<Error>e).message + ${n}; } }\n`,
    'src/stats.ts': `let hidden = 0;\nexport const inc = () => ++hidden;\nexport default function zero() { return ${n}; }\nexport { join } from './run.js';\n`,
    'src/run.ts': `export const join = 'j';\nexport function run(s: { inc: () => number; default: () => number; join: string }) { return Object.keys(s).sort().join() + s.inc() + s.default() + s.join; }\n` });
  const p = project(main(1), {});
  try {
    p.release(); p.release(main(2));
    const l = await p.run(`async ({ app, update, say }) => { const x = { go() { throw new Error('no') } }; say(app.f()); say(await app.g(x)); await update(2); say(app.f()); say(await app.g(x)); }`);
    assert.deepEqual([...l], ['default,inc,join11j1', 'no1', 'default,inc,join22j2', 'no2']);
  } finally { p.done(); }
});

test('a new variable without a value in a function that is already running', async () => {
  const src = (more, body) => `export function make(list: number[]) {\n  let n = 0;${more}\n  const hits: (() => string)[] = [];\n  for (const x of list) hits.push(() => { ${body} });\n  return hits;\n}\n`;
  const p = project({ 'src/main.ts': src('', "n++; return 'a' + n;") });
  try {
    p.release(); p.release({ 'src/main.ts': src('\n  let last: number | undefined;', "n++; const was = last; last = n; return n + ' after ' + (was ?? 'none');") });
    assert.deepEqual([...(await p.run(`async ({ app, update, say }) => { const [f] = app.make([5]); say(f()); await update(2); say(f()); say(f()); say(app.make([5])[0]()); }`))], ['a1', '2 after none', '3 after 2', '1 after none']);
    const r = p.release({ 'src/main.ts': src('\n  let last: number | undefined;', "n++; last = n; return n + ' of ' + x;") }); assert.match(r.plan.notes.join(), /running copies stay on the old code \(it needs 'x'/); // the item of a loop is not known afterwards
  } finally { p.done(); }
});
