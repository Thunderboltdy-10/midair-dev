// The language-neutral part: given what code does with a value, did the value change meaning?
import test from 'node:test';
import assert from 'node:assert/strict';
import { meanings, describe } from '../src/core/meaning.js';

const n = (x) => ({ n: x }), s = (x) => ({ s: x }), o = (op, ...a) => ({ op, a }), h = { hole: 1 }, P = { in: 'p' }, loc = (l) => ({ loc: l });
const T = (...a) => o('text', ...a), f = (writes, reads, x = {}) => ({ type: 'n', writes, reads, ...x });
const at = (e, a, g) => ({ e, at: a, ...(g ? { g } : {}) });
const CASES = [
  ['euros to cents', { p: f([P], [T(s('€'), h)]) }, { p: f([o('*', P, n(100))], [T(s('€'), o('/', h, n(100)))]) }, { p: 'multiply by 100' }],
  ['cents back to euros', { p: f([o('*', P, n(100))], [T(s('€'), o('/', h, n(100)))]) }, { p: f([P], [T(s('€'), h)]) }, { p: 'divide by 100' }],
  ['rounding and a threshold', { p: f([P], [T(s('€'), h), o('if', o('>', h, n(50)))]) }, { p: f([o('round', o('*', P, n(100)))], [T(s('€'), o('fixed', o('/', h, n(100)), n(2))), o('if', o('>', h, n(5000)))]) }, { p: 'multiply by 100' }],
  ['threshold forgotten', { p: f([P], [T(s('€'), h), o('if', o('>', h, n(50)))]) }, { p: f([o('*', P, n(100))], [T(s('€'), o('/', h, n(100))), o('if', o('>', h, n(50)))]) }, 'ask'],
  ['constants at the call sites', { p: f([at(n(19.99), 'a'), at(n(5), 'b')], [T(h)]) }, { p: f([at(n(1999), 'a'), at(n(500), 'b')], [T(o('/', h, n(100)))]) }, { p: 'multiply by 100' }],
  ['bug fix in the reader', { p: f([P], [T(s('€'), h)]) }, { p: f([P], [T(s('€'), o('/', h, n(100)))]) }, {}],
  ['same, but the value comes from the network', { p: f([P], [T(s('€'), h)]) }, { p: f([P], [T(s('€'), o('/', h, n(100)))], { outside: 'JSON.parse' }) }, 'ask'],
  ['only the writer changed scale', { p: f([P], [T(h)]) }, { p: f([o('*', P, n(100))], [T(h)]) }, 'ask'],
  ['only the writer changed formula', { p: f([P], [T(h)]) }, { p: f([o('+', P, { in: 'shipping' })], [T(h)]) }, {}],
  ['a default changed', { p: f([n(10)], [T(h)]) }, { p: f([n(20)], [T(h)]) }, {}],
  ['refactor, same maths', { p: f([o('*', P, n(2))], [T(o('/', h, n(2)))]) }, { p: f([o('+', P, P)], [T(o('*', h, n(0.5)))]) }, {}],
  ['one reader forgotten', { p: f([P], [T(s('€'), h), T(s('sum '), h)]) }, { p: f([o('*', P, n(100))], [T(s('€'), o('/', h, n(100))), T(s('sum '), h)]) }, 'ask'],
  ['running total follows', { p: f([P], []), t: f([n(0), o('+', loc('t'), loc('p'))], [T(h)]) }, { p: f([o('*', P, n(100))], []), t: f([n(0), o('+', loc('t'), loc('p'))], [T(o('/', h, n(100)))]) }, { p: 'multiply by 100', t: 'multiply by 100' }],
  ['through a local variable', { p: f([P], []), t: f([n(0), o('+', loc('t'), loc('p'))], [T(h)], { transient: 1 }) }, { p: f([o('*', P, n(100))], []), t: f([n(0), o('+', loc('t'), loc('p'))], [T(o('/', h, n(100)))], { transient: 1 }) }, { p: 'multiply by 100' }],
  ['celsius to fahrenheit', { p: f([P], [T(h), o('if', o('>', h, n(100)))]) }, { p: f([o('+', o('*', P, n(1.8)), n(32))], [T(o('/', o('-', h, n(32)), n(1.8))), o('if', o('>', h, n(212)))]) }, { p: 'multiply by 1.8, then add 32' }],
  ['flag flipped', { p: { type: 'b', writes: [at(n(1), 'on'), at(n(0), 'off')], reads: [at(o('if', h), 'r')] } }, { p: { type: 'b', writes: [at(n(0), 'on'), at(n(1), 'off')], reads: [at(o('if', o('!', h)), 'r')] } }, { p: 'swap yes and no' }],
  ['flag flipped by its condition', { p: { type: 'b', writes: [at(n(1), 'w', 'c')], reads: [at(o('if', h), 'r')] } }, { p: { type: 'b', writes: [at(n(1), 'w', '!c')], reads: [at(o('if', o('!', h)), 'r')] } }, 'ask'],
  ['flag read the wrong way round, fixed', { p: { type: 'b', writes: [at(n(1), 'w', 'c')], reads: [at(o('if', h), 'r')] } }, { p: { type: 'b', writes: [at(n(1), 'w', 'c')], reads: [at(o('if', o('!', h)), 'r')] } }, {}],
  ['really different', { p: f([P], [T(s('€'), h)]) }, { p: f([o('*', P, { in: 'q' })], [T(s('per kg'), h)]) }, 'ask'],
  ['number codes renumbered', { p: f([at(n(1), 'x'), at(n(3), 'y')], [o('if', o('==', h, n(1)))]) }, { p: f([at(n(2), 'x'), at(n(5), 'y')], [o('if', o('==', h, n(2)))]) }, { p: '1 becomes 2, 3 becomes 5' }],
  ['text codes renamed', { p: { type: 's', writes: [at(s('open'), 'x'), at(s('shut'), 'y')], reads: [o('if', o('==', h, s('open')))] } }, { p: { type: 's', writes: [at(s('live'), 'x'), at(s('shut'), 'y')], reads: [o('if', o('==', h, s('live')))] } }, { p: '"open" becomes "live"' }],
  ['codes changed on one side of the reader only', { p: f([at(n(1), 'x'), at(n(3), 'y')], [o('if', o('==', h, n(1)))]) }, { p: f([at(n(2), 'x'), at(n(5), 'y')], [o('if', o('==', h, n(5)))]) }, 'ask'],
  ['date text in another format', { p: { type: 's', writes: [o('call:iso', P)], reads: [o('call:parseIso', h)] } }, { p: { type: 's', writes: [o('call:local', P)], reads: [o('call:parseLocal', h)] } }, 'ask'],
  ['a counter takes bigger steps', { p: f([n(0), o('+', loc('p'), n(1))], [T(h)]) }, { p: f([n(0), o('+', loc('p'), n(10))], [T(h)]) }, {}],
  ['a default and a reader changed, unrelated', { p: f([n(3)], [at(T(o('+', h, n(1))), 'r')]) }, { p: f([n(5)], [at(T(o('+', h, n(3))), 'r')]) }, {}],
  ['new feature added', { p: f([P], [T(h)]) }, { p: f([P, n(7)], [T(h), o('prop', h)]) }, {}],
];
for (const [name, a, b, want] of CASES) test('meaning: ' + name, () => {
  const r = meanings(a, b), got = r.ask.length ? 'ask' : Object.fromEntries(Object.entries(r.convert).map(([k, v]) => [k, describe(v)]));
  assert.deepEqual(got, want, JSON.stringify(r));
});
