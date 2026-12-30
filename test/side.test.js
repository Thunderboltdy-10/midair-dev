// A value gets a meaning that no formula links to the old one. Old and new live side by side.
import test from 'node:test';
import assert from 'node:assert/strict';
import { project, scenario } from './kit.js';

const f = 'src/main.ts', id = `${f}#Item.score`;
const look = (a, b, dec) => { const p = project({ [f]: a }); try { p.release(); return p.release({ [f]: b }, dec, { allowDead: true, dry: true }).plan; } finally { p.done(); } };
const head = `export interface Item { name: string; stars: number[]; clicks: number; score: number }\nexport const items: Item[] = [];\n`;
const CLICKS = `${head}export function add(name: string, clicks: number, stars: number[]) { items.push({ name, stars, clicks, score: clicks + 1 }); }\nexport function show(i: Item) { return i.name + ' ' + i.score + ' clicks'; }\nexport function all() { return items.map((i) => show(i)).join(', '); }\nexport function best() { return Math.max(...items.map((i) => i.score)); }\n`;
// The new score can be worked out from the stars every item already has.
const RATED = `${head}function mean(l: number[]) { let s = 0; for (const x of l) s += x; return l.length ? s / l.length : 0; }\nexport function add(name: string, clicks: number, stars: number[]) { items.push({ name, stars, clicks, score: mean(stars) * 2 }); }\nexport function show(i: Item) { return i.name + ' ' + i.score.toFixed(1) + '/10'; }\nexport function all() { return items.map((i) => show(i)).join(', '); }\nexport function best() { return Math.max(...items.map((i) => i.score)); }\n`;
// The new score comes from outside the item, so old items cannot have one.
const NOBEST = CLICKS.replace(/export function best.*\n/, '');
const given = (read, more = '') => `${head}export function add(name: string, clicks: number, stars: number[], quality = 7.3) { items.push({ name, stars, clicks, score: quality }); }\nexport function show(i: Item) { return i.name + ' ' + ${read}; }\nexport function all() { return items.map((i) => show(i)).join(', '); }\n${more}`;
const GIVEN = given(`i.score.toFixed(1) + '/10'`);

test('the new value is worked out again for existing objects, so even totals are right', async () => {
  const out = await scenario(CLICKS, RATED, async ({ app, update, say }) => { app.add('a', 5, [3, 5]); app.add('b', 1, [1]); say(app.all()); await update(); app.add('c', 0, [5]); say(app.best()); say(app.all()); });
  assert.deepEqual([...out], ['a 6 clicks, b 2 clicks', 10, 'a 8.0/10, b 2.0/10, c 10.0/10']);
  assert.equal(out.plan.questions.length, 0); assert.match(out.plan.meaning[0].how, /worked out again/);
});
test('without a way to work it out, old objects stay with the old code', async () => {
  const out = await scenario(NOBEST, GIVEN, async ({ app, update, say }) => { app.add('a', 5, []); await update(); app.add('b', 0, [], 9); say(app.all()); say(app.show({ ...app.items[1], score: 9 }) === app.show(app.items[1])); });
  assert.equal(out[0], 'a 6 clicks, b 9.0/10'); assert.match(out.plan.meaning[0].how, /stay with the old code/); assert.match(out.plan.notes.join(), /Fixes in the new code do not reach them/);
});
test('kept objects survive later releases, also when their code changes again', async () => {
  const p = project({ [f]: NOBEST });
  try {
    p.release(); p.release({ [f]: GIVEN }); p.release({ [f]: GIVEN.replace("'/10'", "' of 10'") }); p.release({ [f]: GIVEN.replace("'/10'", "' out of 10'").replace('name: string; stars', "name: string; note?: string; stars") });
    const out = await p.run(async ({ app, update, say }) => { app.add('a', 5, []); await update(2); app.add('b', 0, [], 9); await update(3); say(app.all()); await update(4); say(app.all()); });
    assert.deepEqual([...out], ['a 6 clicks, b 9.0 of 10', 'a 6 clicks, b 9.0 out of 10']);
  } finally { p.done(); }
});
test('classes: methods and getters, old and new objects', async () => {
  const v = (init, text) => `export class Item { score: number; constructor(public name: string, n: number) { this.score = ${init}; } get tag() { return this.score + '${text}'; } show() { return this.name + ': ' + this.score + '${text}'; } }\nexport const items: Item[] = [];\nexport function add(name: string, n: number) { items.push(new Item(name, n)); }\nexport function all() { return items.map((i) => i.show() + i.tag).join(); }\n`;
  const out = await scenario(v('n + 1', ' clicks'), v('Math.sqrt(n)', '/10'), async ({ app, update, say }) => { app.add('a', 5); await update(); app.add('b', 4); say(app.all()); });
  assert.deepEqual([...out], ['a: 6 clicks6 clicks,b: 2/102/10']);
});
test('places that could mix old and new are found, and the release waits', () => {
  for (const [what, more] of Object.entries({
    total: `export function total() { return items.reduce((s, i) => s + i.score, 0); }\n`,
    sorting: `export function top() { return [...items].sort((a, b) => b.score - a.score)[0].name; }\n`,
    'handing it on': `export function raw(i: Item) { return i.score; }\n`,
    'a limit from a caller': `export function hot(i: Item, limit: number) { return i.score > limit; }\n`,
    'a write from a caller': `export function set(i: Item, to: number) { i.score = to; }\n`,
    'two objects': `export function same(i: Item, j: Item) { return i.score === j.score; }\n`,
    'another variable': `let best = 0;\nexport function note(i: Item) { best = i.score; return best > 3; }\n`,
    'the whole object': `export function json(i: Item) { return JSON.stringify(i); }\n`,
    'a helper': `function fmt(n: number) { return n + '!'; }\nexport function shout(i: Item) { return fmt(i.score); }\n`,
  })) {
    const r = look(NOBEST + more, GIVEN + more); assert.equal(r.live, false, what); assert.match(r.questions.map((q) => q.ask).join(), /mixed in|worked out from it/, what);
  }
});
test('a value is only worked out again if that is certain to be right', () => {
  const v = (score, more = '') => CLICKS.replace('score: clicks + 1', `score: ${score}`).replace("' clicks'", "'/10'") + `export const sum = () => items.reduce((s, i) => s + i.score, 0);\n` + more, bad = (b, why) => assert.equal(look(CLICKS + `export const sum = () => items.reduce((s, i) => s + i.score, 0);\n`, b).live, false, why);
  bad(v('Math.random() * stars.length'), 'random'); bad(v('stars.length * Date.now()'), 'time');
  bad(v('rate(stars)', `let n = 0;\nfunction rate(l: number[]) { return l.length + n++; }\n`), 'changes something');
  bad(v('stars.length * 2 % 11', `export function more(i: Item) { i.stars.push(1); }\n`), 'stars change afterwards without a new score');
});
test("the author can say it is unrelated with 'new', and hears why when that is not possible", () => {
  const cents = [CLICKS, CLICKS.replace('score: clicks + 1', 'score: (clicks + 1) * 100').replace("i.score + ' clicks'", "i.score / 100 + ' clicks'")], dec = `export default { meaning: { '${id}': 'new' } }`;
  assert.match(look(...cents, dec).meaning[0].how, /worked out again|stay with/);
  const sum = `export const sum = () => items.reduce((s, i) => s + i.score, 0);\n`; const r = look(NOBEST + sum, GIVEN + sum, dec); assert.equal(r.live, false); assert.match(r.blockers[0].why, /sum is worked out from it/);
});
test('a later release that would trip over kept objects needs a restart', () => {
  const p = project({ [f]: NOBEST });
  try {
    p.release(); p.release({ [f]: GIVEN });
    const r = p.release({ [f]: GIVEN + `export const sum = () => items.reduce((s, i) => s + i.score, 0);\n` }, null, { allowDead: true, dry: true }).plan; assert.equal(r.live, false); assert.match(JSON.stringify(r.blockers), /from before 2\.0\.0, so this needs a restart/);
    assert.equal(p.release({ [f]: GIVEN + `export const count = () => items.length;\n` }, null, { dry: true }).plan.live, true);
  } finally { p.done(); }
});

for (const [how, B] of [['worked out again', RATED], ['kept', GIVEN]]) test(`under load, no object is ever shown the wrong way: ${how}`, async () => {
  const busy = `export async function slow(name: string, n: number, s: number[]) { await new Promise((r) => setTimeout(r, n)); add(name, n, s); const i = items[items.length - 1]; const was = show(i); await new Promise((r) => setTimeout(r, 1)); return [was, show(i)]; }\n`;
  const A = how === 'kept' ? NOBEST : CLICKS, out = await scenario(A + busy, B + busy, async ({ app, update, say }) => {
    let stop = false, n = 0, bad = 0, seen = { old: 0, both: 0 };
    const right = (i, t) => { const m = i.stars.reduce((s, x) => s + x, 0) / i.stars.length * 2; return t === `${i.name} ${i.clicks + 1} clicks` ? 'old' : t === `${i.name} ${m.toFixed(1)}/10` ? 'rated' : t === `${i.name} 7.3/10` ? 'given' : 'bad'; };
    const work = async (w) => { while (!stop) { const k = n++; await app.slow('i' + k, k % 4, [1 + k % 5, 1 + (k * 7 + w) % 5]); for (let j = 0; j < 20; j++) { const i = app.items[Math.floor(Math.random() * app.items.length)]; if (right(i, app.show(i)) === 'bad') bad++; } } };
    const all = Array.from({ length: 20 }, (_, w) => work(w)); while (app.items.length < 200) await new Promise((r) => setTimeout(r, 20)); const before = app.items.length;
    await update(); const after = app.items.length; await new Promise((r) => setTimeout(r, 500)); stop = true; await Promise.all(all);
    say([bad, before >= 200, app.items.length > after, [...new Set(app.items.slice(0, before).map((i) => right(i, app.show(i))))], [...new Set(app.items.slice(after).map((i) => right(i, app.show(i))))]]);
  });
  assert.deepEqual(out[0], [0, true, true, [how === 'kept' ? 'old' : 'rated'], [how === 'kept' ? 'given' : 'rated']]);
});
