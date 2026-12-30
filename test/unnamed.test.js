// Data whose type was never given a name is looked after like any other.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scenario, project } from './kit.js';

// name, old program, new program, what go() returns before (twice) and after, or the question that is asked instead
const CASES = [
  ["a new empty field in objects a function returns",
    `function mk(n: number){ return { n }; }
const l = [mk(1)];
export function go(){ return l[0]!.n; }`,
    `function mk(n: number){ return { n, tags: [] as string[] }; }
const l = [mk(1)];
export function go(){ return l[0]!.tags.length; }`,
    [1,1,0]],
  ["a new field that starts with something",
    `function mk(n: number){ return { n }; }
const l = [mk(1)];
export function go(){ return l[0]!.n; }`,
    `function mk(n: number){ return { n, tags: ['x'] }; }
const l = [mk(1)];
export function go(){ return l[0]!.tags.length; }`,
    /'tags'/],
  ["a field with another name",
    `function mk(n: number){ return { n, hits: 0 }; }
const l = [mk(1)];
export function go(){ return ++l[0]!.hits; }`,
    `function mk(n: number){ return { n, seen: 0 }; }
const l = [mk(1)];
export function go(){ return ++l[0]!.seen; }`,
    [1,2,3]],
  ["objects that are gone right away need no answer",
    `function mk(n: number){ return { n }; }
export function go(){ return mk(1).n; }`,
    `function mk(n: number){ return { n, tags: ['x'] }; }
export function go(){ return mk(1).tags.length; }`,
    [1,1,1]],
  ["the one object made at the top of a file",
    `const cfg = { hits: 0 };
export function go(){ return ++cfg.hits; }`,
    `const cfg = { hits: 0, top: 5 };
export function go(){ return ++cfg.hits + cfg.top; }`,
    [1,2,8]],
  ["a type written inside Map<…>",
    `const m = new Map<string, { n: number }>();
export function go(){ m.set('a', { n: 1 }); return m.get('a')!.n; }`,
    `const m = new Map<string, { n: number; w: string }>();
export function add(){ m.set('b', { n: 1, w: 'w' }); }
export function go(){ return m.get('a')!.w.length; }`,
    /'w'/],
  ["a type written inside a class",
    `class A { items: { n: number }[] = []; add(){ this.items.push({ n: 1 }); return this; } go(){ return this.items[0]!.n; } }
const a = new A().add();
export function go(){ return a.go(); }`,
    `class A { items: { n: number; tags: string[] }[] = []; add(){ this.items.push({ n: 1, tags: [] }); return this; } go(){ return this.items[0]!.tags.length; } }
const a = new A().add();
export function go(){ return a.go(); }`,
    [1,1,0]],
  ["an object only a closure knows",
    `function box(){ const s = { a: 1 }; return () => s.a; }
const f = box();
export function go(){ return f(); }`,
    `function box(){ const s = { a: 1, seen: false }; return () => String(s.seen); }
const f = box();
export function go(){ return f(); }`,
    [1,1,"false"]],
  ["copied with ...",
    `function mk(n: number){ return { n }; }
const l = [mk(1)];
export function go(){ return l[0]!.n; }`,
    `function mk(n: number){ return { n, x: false }; }
const l = [mk(1)];
export function go(){ const c = { ...l[0]!, y: 1 }; return String(c.x) + c.y; }`,
    [1,1,"false1"]],
  ["a variable that holds something else now",
    `let cur: string | null = null;
export function go(){ cur ??= 'a'; return cur; }`,
    `let cur: number | null = null;
export function go(){ cur ??= 1; return cur + 1; }`,
    /holds something else now/],
  ["euros to cents, one constant",
    `function mk(p: number){ return { price: p }; }
const l = [mk(5)];
export function go(){ return l[0]!.price * 100; }`,
    `function mk(p: number){ return { price: p * 100 }; }
const l = [mk(5)];
export function go(){ return l[0]!.price; }`,
    [500,500,500]],
  ["euros to cents, any amount",
    `function mk(p: number){ return { price: p }; }
const l = [mk(5)];
export function add(n: number){ l.push(mk(n)); }
export function go(){ return l[0]!.price * 100; }`,
    `function mk(p: number){ return { price: p * 100 }; }
const l = [mk(5)];
export function add(n: number){ l.push(mk(n)); }
export function go(){ return l[0]!.price; }`,
    [500,500,500]],
  ["the same with a type that has a name",
    `interface It { price: number }
function mk(p: number): It{ return { price: p }; }
const l: It[] = [mk(5)];
export function go(){ return l[0]!.price * 100; }`,
    `interface It { price: number }
function mk(p: number): It{ return { price: p * 100 }; }
const l: It[] = [mk(5)];
export function go(){ return l[0]!.price; }`,
    [500,500,500]],
];
const drive = async ({ app, update, say }) => { say(app.go()); say(app.go()); await update(); say(app.go()); };
test('data without a type name', { concurrency: 3 }, async (t) => {
  await Promise.all(CASES.map(([name, a, b, want]) => t.test(name, async () => {
    if (want instanceof RegExp) await assert.rejects(scenario(a, b, drive), (e) => { assert.match(e.message, /^not live/); assert.match(e.message, want); return true; });
    else { const o = await scenario(a, b, drive); assert.deepEqual([...o], want); assert.equal(o.err, ''); }
  })));
});

test('a nested type without a name changes from euros to cents', async () => {
  const code = (w, r) => `const l: { a: { price: number } }[] = []; export const add = (p: number) => { l.push({ a: { price: p${w} } }); }; export const s = () => l.map((x) => '€' + x.a.price${r}).join();`;
  const o = await scenario(code('', ''), code(' * 100', ' / 100'), async ({ app, update, say }) => { app.add(5); app.add(7); say(app.s()); await update(); app.add(9); say(app.s()); say(app.s()); });
  assert.deepEqual([...o], ['€5,€7', '€5,€7,€9', '€5,€7,€9']);
});

test('says so when something is stored under a name that is worked out differently now', () => {
  const code = (k) => `const notes = new Map<string, string>(); function key(n: number) { return '${k}' + n; }\nexport const put = (n: number, t: string) => { notes.set(key(n), t); }; export const get = (n: number) => notes.get(key(n));`;
  const p = project({ 'src/main.ts': code('a') });
  try { p.release(); const r = p.release({ 'src/main.ts': code('b') }); assert.ok(r.plan.notes.some((x) => /notes: looked up by what src\/main\.ts#key returns/.test(x)), r.plan.notes.join('\n')); const q = p.release({ 'src/main.ts': code('b').replace('get = (n', 'get2 = (n') + 'export const get = (n: number) => notes.get(key(n));' }); assert.ok(!q.plan.notes.some((x) => /looked up/.test(x))); } finally { p.done(); }
});
