// Edits to one small shop, written in several languages, and whether each can go in while the shop is open. Every language has to agree.
import fs from 'node:fs';
/** What each language has for them: its file, the edits by name, and three updates in a row. */
export const SHOPS = Object.fromEntries(await Promise.all(fs.readdirSync(new URL('edits/', import.meta.url)).sort().map(async (f) => [f.slice(0, -3), await import('./edits/' + f)])));
export const LIVE = [
  'nothing',
  'a comment',
  'another text',
  'one thing more in the answer',
  'the mean price in the answer',
  'a function more',
  'a method more',
  'another way to answer',
  'another number of copies of a text',
  'a local name',
  'a constant more',
  'a longer wait',
  'a local variable more'
];
export const NOT = [
  'another price',
  'another discount',
  'something else is counted',
  'the order of two steps',
  'only sometimes',
  'something more is kept',
  'something else in a field',
  'a field with another name',
  'a list that has missed something',
  'others are counted',
  'something else is passed on',
  'the two are passed on the other way round',
  'in front of others instead of after them',
  'something runs at the start',
  'what it listens to',
  'what nobody can follow'
];
for (const [l, s] of Object.entries(SHOPS)) for (const n of [...LIVE, ...NOT]) if (!s.EDITS[n]) throw new Error(`${l} has no edit for "${n}"`);
