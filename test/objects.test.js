// Objects, constants and enums that code of the old version made, met by code of the new one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scenario } from './kit.js';

// name, old program, new program, what go() returns before (twice) and after, or the question that is asked instead
const CASES = [
  ["an object made by a function gets the functions it would have now",
    `export function make(){ let n=0; return { inc(){ return ++n; } }; }
export const c = make();
export function go(){ return c.inc(); }`,
    `export function make(){ let n=0; return { inc(){ return ++n; }, reset(){ n=0; return 'reset'; } }; }
export const c = make();
export function go(){ return c.reset(); }`,
    [1,2,"reset"]],
  ["the same through an interface",
    `interface C { inc(): number }
export function make(): C { let n=0; return { inc(){ return ++n; } }; }
export const c = make();
export function go(){ return c.inc(); }`,
    `interface C { inc(): number; reset(): string }
export function make(): C { let n=0; return { inc(){ return ++n; }, reset(){ n=0; return 'reset'; } }; }
export const c = make();
export function go(){ return c.reset(); }`,
    [1,2,"reset"]],
  ["a type with a name lost one of its values",
    `type Mode='on'|'off'|'auto';
export interface L { mode: Mode }
export const l: L = { mode: 'auto' };
export function go(){ return l.mode === 'auto' ? 1 : 2; }`,
    `type Mode='on'|'off';
export interface L { mode: Mode }
export const l: L = { mode: 'on' };
export function go(){ switch (l.mode) { case 'on': return 1; case 'off': return 2; } }`,
    /'mode'/],
  ["members of an enum have other numbers",
    `enum Color { Red, Green }
export interface L { c: Color }
export function mk(): L { return { c: Color.Red }; }
export const l = mk();
export function go(){ return l.c === Color.Red ? 'red' : 'green'; }`,
    `enum Color { Blue, Red, Green }
export interface L { c: Color }
export function mk(): L { return { c: Color.Red }; }
export const l = mk();
export function go(){ return l.c === Color.Red ? 'red' : l.c === Color.Blue ? 'blue' : 'green'; }`,
    ["red","red","red"]],
  ["a renamed field keeps its value",
    `export class A { count = 0; inc(){ this.count++; return this.count; } }
export const a = new A();
export function go(){ return a.inc(); }`,
    `export class A { total = 0; inc(){ this.total++; return this.total; } }
export const a = new A();
export function go(){ return a.inc(); }`,
    [1,2,3]],
  ["a field that became an accessor with another name is asked about",
    `export class A { on_ = false; flags = 0; set(){ this.on_ = true; return this.on_; } }
export const a = new A();
export function go(){ return a.set(); }`,
    `export class A { flags = 0; get on(){ return (this.flags & 1) !== 0; } set on(v: boolean){ this.flags = v ? this.flags|1 : this.flags & ~1; } set(){ return this.on; } }
export const a = new A();
export function go(){ return a.set(); }`,
    /'on' .* take the place of 'on_'/],
  ["a constant that others hold on to stays the same object",
    `export const DARK = { bg: 1 }; export const LIGHT = { bg: 2 };
export const cur = { t: DARK };
export function go(){ return cur.t === DARK ? 'dark' : 'light'; }`,
    `export const DARK = { bg: 9 }; export const LIGHT = { bg: 2 };
export const cur = { t: DARK };
export function go(){ return (cur.t === DARK ? 'dark' : 'light') + cur.t.bg; }`,
    ["dark","dark","dark9"]],
  ["a list that a helper adds to is data, not a constant",
    `const reg: string[] = [];
function put(l: string[], x: string){ l.push(x); return l.length; }
export function go(){ return put(reg, 'a'); }`,
    `const reg: string[] = ['seed'];
function put(l: string[], x: string){ l.push(x); return l.length; }
export function go(){ return put(reg, 'a'); }`,
    /reg is created differently/],
  ["a table of functions",
    `export const api = { hi(){ return 'v1'; } };
export function go(){ return api.hi(); }`,
    `export const api = { hi(){ return 'v2'; }, bye(){ return 'bye'; } };
export function go(){ return api.hi() + api.bye(); }`,
    ["v1","v1","v2bye"]],
  ["a constant worked out from another one",
    `const A = 1; const B = A * 2;
export function go(){ return B; }`,
    `const A = 5; const B = A * 2;
export function go(){ return B; }`,
    [2,2,10]],
  ["a constant that became a variable",
    `let hits = 0;
const limit = 3;
export function go(){ return limit + hits++; }`,
    `let hits = 0;
let limit = 3;
export function go(){ limit++; return limit + hits++; }`,
    [3,4,6]],
  ["a variable that became a constant",
    `let limit = 3;
export function go(){ limit++; return limit; }`,
    `const limit = 3;
export function go(){ return limit; }`,
    [4,5,3]],
  ["a constant set",
    `const codes = new Set([1, 2]);
export function go(){ return codes.has(3); }`,
    `const codes = new Set([1, 2, 3]);
export function go(){ return codes.has(3); }`,
    [false,false,true]],
  ["a field that became an accessor hands its value over",
    `export class A { total = 0; add(){ this.total += 2; return this.total; } }
export const a = new A();
export function go(){ return a.add(); }`,
    `export class A { cents = 0; get total(){ return this.cents / 100; } set total(v: number){ this.cents = v * 100; } add(){ this.total += 2; return this.cents; } }
export const a = new A();
export function go(){ return a.add(); }`,
    [2,4,600]],
  ["a renamed field of a record",
    `interface P { nm: string; hits: number }
const ps: P[] = [];
export function add(nm: string){ ps.push({ nm, hits: 0 }); }
export function hit(p: P){ p.hits++; return p.hits; }
export function go(){ if (!ps.length) add('x'); return hit(ps[0]!); }`,
    `interface P { nm: string; visits: number }
const ps: P[] = [];
export function add(nm: string){ ps.push({ nm, visits: 0 }); }
export function hit(p: P){ p.visits++; return p.visits; }
export function go(){ if (!ps.length) add('x'); return hit(ps[0]!); }`,
    [1,2,3]],
  ["an interface is answered for by the class that fills it in",
    `interface Q { put(x: number): void }
class L implements Q { l: number[] = []; put(x: number){ this.l.push(x); } }
const q: Q = new L();
export function go(){ q.put(1); return 1; }`,
    `interface Q { put(x: number): void; size: () => number }
class L implements Q { l: number[] = []; put(x: number){ this.l.push(x); } size(){ return this.l.length; } }
const q: Q = new L();
export function go(){ q.put(1); return q.size(); }`,
    [1,1,3]],
  ["what every new object starts with",
    `interface T { n: number }
const ts: T[] = [];
export function go(){ ts.push({ n: 1 }); return ts.length; }`,
    `interface T { n: number; tags: string[] }
const ts: T[] = [];
export function go(){ ts.push({ n: 1, tags: [] }); return ts.map((t) => t.tags.length).join(); }`,
    [1,2,"0,0,0"]],
  ["a list of objects with something put in front",
    `const R = [{ p: '/a', h(){ return 'a1'; } }];
export const kept = { r: R[0]! };
export function go(){ return R.map((r) => r.h()).join() + kept.r.h(); }`,
    `const R = [{ p: '/0', h(){ return 'zero'; } }, { p: '/a', h(){ return 'a2'; } }];
export const kept = { r: R[0]! };
export function go(){ return R.map((r) => r.h()).join() + kept.r.h(); }`,
    ["a1a1","a1a1","zero,a2a2"]],
  ["a new accessor and a new plain value",
    `export function make(){ const l: number[] = []; return { add(x: number){ l.push(x); return l.length; } }; }
const c = make();
export function go(){ return c.add(4); }`,
    `export function make(){ const l: number[] = []; return { add(x: number){ l.push(x); return l.length; }, get size(){ return l.length; }, kind: 'list' }; }
const c = make();
export function go(){ return c.kind + c.size; }`,
    [1,2,"list2"]],
  ["a variable no function kept is asked for",
    `export function make(name: string){ let n = 0; return { inc(){ return ++n; } }; }
const c = make('bob');
export function go(){ return c.inc(); }`,
    `export function make(name: string){ let n = 0; return { inc(){ return ++n; }, who(){ return name; } }; }
const c = make('bob');
export function go(){ return c.who(); }`,
    /'who' \(it needs 'name'/],
  ["functions put on a prototype",
    `export function B(this: any){ this.n = 1; }
B.prototype.a = function(this: any){ return this.n; };
const b = new (B as any)();
export function go(){ return b.a(); }`,
    `export function B(this: any){ this.n = 1; }
B.prototype.a = function(this: any){ return this.n + 10; };
B.prototype.z = function(this: any){ return 'z' + this.a(); };
const b = new (B as any)();
export function go(){ return b.z(); }`,
    [1,1,"z11"]],
  ["Object.assign on a function",
    `export function show(){ return 1; }
export function go(){ return show(); }`,
    `export function show(){ return 1; }
Object.assign(show, { label: 'L' });
export function go(){ return (show as any).label; }`,
    [1,1,"L"]],
  ["'use client'",
    `'use strict';
export function go(){ return 1; }`,
    `'use client';
export function go(){ return 2; }`,
    [1,1,2]],
  ["a new timer is asked about",
    `export function go(){ return 1; }`,
    `setInterval(() => {}, 1e6);
export function go(){ return 2; }`,
    /setInterval/],
  ["objects inside objects",
    `export function make(){ const m = new Map<string, number>(); const api = { set(k: string){ m.set(k, 1); return m.size; }, sub: { count(){ return m.size; } } }; return api; }
const c = make();
export function go(){ return c.set('a' + c.sub.count()); }`,
    `export function make(){ const m = new Map<string, number>(); const api = { set(k: string){ m.set(k, 1); return m.size; }, sub: { count(){ return m.size; }, keys(){ return [...m.keys()].join(); } } }; return api; }
const c = make();
export function go(){ return c.sub.keys(); }`,
    [1,2,"a0,a1"]],
  ["two kinds of objects behind one interface",
    `interface S { get(): number }
function one(): S { let a = 1; return { get(){ return a++; } }; }
function two(): S { let b = 50; return { get(){ return b++; } }; }
const l: S[] = [one(), two()];
export function go(){ return l.map((x) => x.get()).join(); }`,
    `interface S { get(): number; peek(): number }
function one(): S { let a = 1; return { get(){ return a++; }, peek(){ return a; } }; }
function two(): S { let b = 50; return { get(){ return b++; }, peek(){ return -b; } }; }
const l: S[] = [one(), two()];
export function go(){ return l.map((x) => x.peek()).join(); }`,
    ["1,50","2,51","3,-52"]],
  ["an arrow function that uses this",
    `class K { constructor(private n: number){} h(){ return { up: () => ++this.n }; } }
const x = new K(3).h();
export function go(){ return x.up(); }`,
    `class K { constructor(private n: number){} h(){ return { up: () => ++this.n, down: () => --this.n }; } }
const x = new K(3).h();
export function go(){ return x.down(); }`,
    [4,5,4]],
  ["a removed member of an enum is asked about",
    `enum S { A, B, C }
export interface L { s: S }
const l: L = { s: S.B };
export function set(){ l.s = S.B; }
export function go(){ set(); return l.s; }`,
    `enum S { A, C }
export interface L { s: S }
const l: L = { s: S.C };
export function set(){ l.s = S.C; }
export function go(){ return l.s; }`,
    /may still hold S.B/],
  ["a variable that holds a member of an enum",
    `enum S { A, B }
let cur: S = S.A;
export function next(){ cur = S.B; }
export function go(){ next(); return S[cur]; }`,
    `enum S { Z, A, B }
let cur: S = S.A;
export function next(){ cur = S.B; }
export function go(){ return S[cur]; }`,
    ["B","B","B"]],
  ["a list without a type got one, and holds something else",
    `class H { l: any[] = []; add(x: number){ this.l.push({ v: x }); return this.l[0].v; } }
const h = new H();
export function go(){ return h.add(7); }`,
    `class H { l: number[] = []; add(x: number){ this.l.push(x); return this.l[0]; } }
const h = new H();
export function go(){ return h.add(7); }`,
    /'l'/],
  ["a field that moved to a base class",
    `class A { a = 1; }
class B extends A { n = 0; up(){ return ++this.n; } }
const b = new B();
export function go(){ return b.up(); }`,
    `class A { a = 1; n = 0; }
class B extends A { up(){ return ++this.n + 10; } }
const b = new B();
export function go(){ return b.up(); }`,
    [1,2,13]],
  ["a method that became a field is refused",
    `class A { hi(){ return 'v1'; } }
const a = new A();
export function go(){ return a.hi(); }`,
    `class A { hi = () => 'v2'; }
const a = new A();
export function go(){ return a.hi(); }`,
    /changed from method to closure/],
  ["and the other way round",
    `class A { n = 1; hi = () => 'v1'; }
const a = new A();
export function go(){ return a.hi(); }`,
    `class A { n = 1; hi(){ return 'v2' + this.n; } }
const a = new A();
export function go(){ return a.hi(); }`,
    /changed from closure to method/],
  ["fields and methods that became private all at once",
    `class Q { private _n = 0; private _l: number[] = []; private _max: number; constructor(m: number){ this._max = m; } add(x: number){ this._l.push(x); this._n += x; return this._sum(); } private _sum(){ return this._n + this._l.length + this._max; } }
const q = new Q(100);
export function go(){ return q.add(1); }`,
    `class Q { #n = 0; #l: number[] = []; #max: number; constructor(m: number){ this.#max = m; } add(x: number){ this.#l.push(x); this.#n += x; return this.#sum(); } #sum(){ return this.#n + this.#l.length + this.#max; } }
const q = new Q(100);
export function go(){ return q.add(1); }`,
    [102,104,106]],
  ["a function that is reached through data takes something else now",
    `type H = (a: string, n: number) => string;
const first: H = (a, n) => a + n;
const table: readonly [H] = [first];
function mk(){ const t = table; return { run: (a: string) => t[0](a, 1) }; }
const o = mk();
export function go(){ return o.run('x'); }`,
    `type H = (tag: string, a: string, n: number) => string;
const first: H = (tag, a, n) => tag + a + n;
const table: readonly [H] = [first];
function mk(){ const t = table; return { run: (a: string) => t[0]('t', a, 1) }; }
const o = mk();
export function go(){ return o.run('x'); }`,
    ["x1","x1","tx1"]],
  ["the same, but whoever calls it has to stay on the old code",
    `type H = (a: string, n: number) => string;
const first: H = (a, n) => a + n;
const table: readonly [H] = [first];
function mk(n: number){ const t = table; return { run: (a: string) => t[0](a, n) }; }
const o = mk(2);
export function go(){ return o.run('x'); }`,
    `type H = (tag: string, a: string, n: number) => string;
const first: H = (tag, a, n) => tag + a + n;
const table: readonly [H] = [first];
function mk(n: number){ const t = table; let tag = 'q'; tag += n; return { run: (a: string) => t[0](tag, a, n) }; }
const o = mk(2);
export function go(){ return o.run('x'); }`,
    /depend on src.main.ts#first/],
  ["a member called toString",
    `interface T { a: number }
const l: T[] = [];
function mk(a: number): T { return { a }; }
l.push(mk(1));
export function go(){ return l[0]!.a; }`,
    `interface T { a: number; toString(): string }
const l: T[] = [];
function mk(a: number): T { return { a, toString(){ return 'T' + a; } }; }
l.push(mk(1));
export function go(){ return String(l[0]!); }`,
    /'toString'/],
];
const drive = async ({ app, update, say }) => { say(app.go()); say(app.go()); await update(); say(app.go()); };
test('old objects meet new code', { concurrency: 3 }, async (t) => {
  await Promise.all(CASES.map(([name, a, b, want]) => t.test(name, async () => {
    if (want instanceof RegExp) await assert.rejects(scenario(a, b, drive), (e) => { assert.match(e.message, /^not live/); assert.match(e.message.replaceAll('\\"', '"'), want); return true; });
    else { const o = await scenario(a, b, drive); assert.deepEqual([...o], want); assert.equal(o.err, ''); }
  })));
});
