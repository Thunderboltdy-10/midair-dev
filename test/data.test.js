import test from 'node:test';
import assert from 'node:assert/strict';
import { project, scenario, SPLIT } from './kit.js';

test('classes: methods, constructor, new fields, private fields, identity', async () => {
  const out = await scenario(
    `let made = 0;\nexport class Base { id = ++made; hi() { return 'base'; } }\nexport class User extends Base { #hits = 0; constructor(public name: string) { super(); } hit() { return ++this.#hits; } hi() { return super.hi() + ':' + this.name; } onClick = () => this.name; }\nexport const total = () => made;`,
    `let made = 0;\nexport class Base { id = ++made; hi() { return 'BASE'; } }\nexport class User extends Base { #hits = 0; #log: string[] = []; tags = new Set<string>(); constructor(public name: string, public age = 7) { super(); } hit() { this.#log.push('h'); return ++this.#hits * 10 + this.#log.length; } hi() { return super.hi() + '/' + this.name + this.age + this.tags.size; } onClick = () => this.name + '!'; static make() { return new User('made'); } get upper() { return this.name.toUpperCase(); } }\nexport const total = () => made;`,
    async ({ app, update, say }) => {
      const { User, Base } = app, u = new User('ann'); u.hit(); const click = u.onClick, hi = u.hi;
      await update();
      const v = new User('bob');
      say([u.hit(), u.hit(), u.hi(), click(), u.upper, hi.call(u)]);
      say([v.hit(), v.hi(), v instanceof User, v instanceof Base, v.constructor === User, app.total(), User.make().name]);
      say(JSON.parse(JSON.stringify(u)));
    });
  assert.deepEqual(out[0], [21, 32, 'BASE/ann70', 'ann!', 'ANN', 'BASE/ann70']);
  assert.deepEqual(out[1], [11, 'BASE/bob70', true, true, true, 2, 'made']);
  assert.deepEqual(out[2], { id: 1, name: 'ann', age: 7, tags: {} });
});

test('unfinished async work finishes on the old code; new work starts on the new', async () => {
  const out = await scenario(
    `const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));\nexport function tax(n: number) { return n * 2; }\nexport async function order(n: number) { const a = tax(n); await wait(40); try { await Promise.reject(new Error('x')); } catch { } const b = tax(n); await wait(5); return [a, b, tax(n)]; }`,
    `const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));\nexport function tax(n: number, country: string) { return country + n * 3; }\nexport async function order(n: number) { const a = tax(n, 'es'); await wait(40); const b = tax(n, 'fr'); return [a, b]; }`,
    async ({ app, update, say, $r }) => { const old = app.order(1); const r = await update(); const fresh = app.order(1); say(app.tax(1, 'x')); say([await old, await fresh]); say([r.steps.map((s) => s.wait), $r.old, $r.ep]); });
  assert.equal(out[0], 'x3');
  assert.deepEqual(out[1], [[2, 2, 2], ['es3', 'fr3']]);
  assert.deepEqual(out[2], [['overlap'], 0, null]);
});

