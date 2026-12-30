import test from 'node:test';
import assert from 'node:assert/strict';
import { project, SPLIT } from './kit.js';

test('old and new code can share, read and write the same object during a switch', async () => {
  const src = (n) => `const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
export interface User { id: number; ${n === 1 ? 'name: string' : 'first: string; last: string'} }
export const users: User[] = [];
export function add(id: number, a: string, b: string) { const u: User = { id, ${n === 1 ? "name: a + ' ' + b" : 'first: a, last: b'} }; users.push(u); return u; }
export function read(u: User) { return ${n === 1 ? 'u.name' : "u.last + ', ' + u.first"}; }
export async function old(u: () => User, to: string) { await wait(40); const before = ${n === 1 ? 'u().name' : 'u().first'}; ${n === 1 ? 'u().name = to' : 'u().first = to'}; await wait(40); return [before, ${n === 1 ? 'u().name' : 'u().first'}]; }
export function dump() { return JSON.stringify(users); }`;
  const p = project({ 'src/main.ts': src(1) });
  try {
    p.release(); p.release({ 'src/main.ts': src(2) }, SPLIT);
    const out = await p.run(async ({ app, update, say, $r }) => {
      app.add(0, 'Ann', 'Lee'); app.add(1, 'Bo', 'Ray');
      const a = app.old(() => app.users[0], 'Cy Fox'), b = app.old(() => app.users[2], 'Di Kay'); // the second object is made by new code
      const r = await update(); app.add(2, 'Ed', 'Orr');
      say([r.steps.at(-1).wait, $r.old]);
      say([app.read(app.users[0]), app.read(app.users[0]), app.read(app.users[2]), app.dump()]); // converted while old work is unfinished, then read again
      say(await Promise.all([a, b])); say($r.old);
      say([app.read(app.users[0]), app.read(app.users[1]), app.read(app.users[2]), JSON.parse(app.dump()).map((u) => Object.keys(u).sort().join())]);
    });
    assert.deepEqual(out[0], ['overlap', 2]);
    assert.deepEqual(out[1].slice(0, 3), ['Lee, Ann', 'Lee, Ann', 'Orr, Ed']);
    assert.deepEqual(out[2], [['Ann Lee', 'Cy Fox'], ['Ed Orr', 'Di Kay']]);
    assert.equal(out[3], 0);
    assert.deepEqual(out[4], ['Fox, Cy', 'Ray, Bo', 'Kay, Di', Array(3).fill('first,id,last')]);
  } finally { p.done(); }
});
