import test from 'node:test';
import assert from 'node:assert/strict';
import { project, scenario, SPLIT } from './kit.js';

test('replaces a function everywhere, including references taken earlier', async () => {
  const [a, b, same] = await scenario(
    `export function greet(n: string) { return 'Hello ' + n; }\nexport const held = [greet];`,
    `function shout(s: string) { return s.toUpperCase(); }\nexport function greet(n: string, mark = '!') { return shout('Hi ' + n) + mark; }\nexport const held = [greet];`,
    async ({ app, update, say }) => { const g = app.greet; say(app.held[0]('a')); await update(); say(app.held[0]('a')); say(g === app.greet && g === app.held[0]); });
  assert.deepEqual([a, b, same], ['Hello a', 'HI A!', true]);
});

test('live closures keep their variables and gain new ones', async () => {
  const out = await scenario(
    `export function counter(step: number) { let n = 0; const log: number[] = []; return { next() { n += step; log.push(n); return n; }, log: () => log.length }; }`,
    `const fmt = (n: number) => '#' + n;\nexport function counter(step: number) { let n = 0; const log: number[] = []; let calls = 100; function bump() { calls++; return calls; } return { next() { n += step * 10; log.push(n); return n + bump(); }, log: () => fmt(log.length) as unknown as number }; }`,
    async ({ app, update, say }) => { const c = app.counter(2), d = app.counter(3); c.next(); c.next(); d.next(); await update(); say([c.next(), c.next(), c.log(), d.next(), app.counter(1).next()]); },
    `export default { meaning: { 'src/main.ts#counter:body:0.n': 'same' } };`);
  assert.deepEqual(out[0], [24 + 101, 44 + 102, '#4', 33 + 101, 10 + 101]);
});

