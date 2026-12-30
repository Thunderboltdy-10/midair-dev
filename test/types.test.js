// Comparing types as data: may a value of the old type be used where the new type is wanted?
import test from 'node:test';
import assert from 'node:assert/strict';
import { fits } from '../src/core/types.js';

const fn = (ps, y) => ({ f: ps.map((p) => [p]), y }), U = (...u) => ({ u }), C = { r: 'a#C' };
const cx = () => ({ A: { 'a#C': { fields: { n: { type: 'number' } }, also: ['go'] } }, B: { 'a#C': { fields: { n: { type: 'number' } } }, 'a#I': { fields: { n: { type: 'number' }, go: { type: 'f', is: fn([], 'void') } } }, 'a#J': { fields: { m: { type: 'number' } } } } });
const yes = (a, b, x) => assert.equal(fits(a, b, { ...cx(), ...x }), true), no = (a, b, x) => assert.equal(fits(a, b, { ...cx(), ...x }), false);

test('wider is fine, narrower is not', () => {
  yes({ l: 'a' }, 'string'); no('string', { l: 'a' }); yes({ l: 'a' }, U({ l: 'a' }, { l: 'b' })); no(U({ l: 'a' }, { l: 'b' }), { l: 'a' });
  yes('number', U('number', 'undefined')); no(U('number', 'undefined'), 'number'); yes('boolean', U({ l: true }, { l: false })); yes('number', 'any'); yes('string', 'unknown'); no('unknown', 'string');
});
test('lists, maps and named things', () => {
  yes({ a: { l: 1 } }, { a: 'number' }); no({ a: 'number' }, { a: 'string' }); yes({ a: 'number' }, { r: 'lib:ReadonlyArray', g: ['number'] }); yes({ r: 'lib:Map', g: ['string', { l: 1 }] }, { r: 'lib:ReadonlyMap', g: ['string', 'number'] });
  no({ r: 'lib:Set', g: ['string'] }, { r: 'lib:Map', g: ['string', 'string'] }); yes({ t: ['number', { l: 2 }] }, { a: 'number' }); no({ t: ['number'] }, { t: ['number', 'number'] });
  yes(C, C); yes(C, { r: 'a#I' }); no(C, { r: 'a#J' }); yes({ o: { n: [{ l: 3 }] } }, C); no({ o: {} }, C); yes({ o: { n: ['number', 1] } }, { o: { n: ['number', 1] } }); no({ o: { n: ['number', 1] } }, C);
});
test('functions: what is passed now has to be understood by the old one, unless the old one is replaced as well', () => {
  yes(fn(['number'], 'string'), fn([{ l: 1 }], 'string')); no(fn([{ l: 1 }], 'string'), fn(['number'], 'string')); yes(fn([], 'void'), fn(['number'], 'void')); no(fn(['number', 'number'], 'void'), fn(['number'], 'void'));
  yes(fn([{ l: 1 }], 'string'), fn(['number'], 'number'), { code: true });
});
test('enums: the same name with the same value, or a known new number', () => {
  const e = (v) => ({ e: 'a#E', v }); yes(e({ A: 0 }), e({ A: 0, B: 1 })); no(e({ A: 0, B: 1 }), e({ A: 0 })); no(e({ A: 0 }), e({ B: 0, A: 1 })); const x = { ...cx(), enums: { 'a#E': {} } }; assert.equal(fits(e({ A: 0 }), e({ B: 0, A: 1 }), x), true); assert.equal(x.enum, true); yes(e({ A: 0 }), 'number'); no(e({ A: 'a' }), 'number');
});
test('a type that contains itself', () => { const s = { A: { 'a#N': { fields: { next: { type: '', is: U({ r: 'a#N' }, 'null') } } } }, B: { 'a#M': { fields: { next: { type: '', is: U({ r: 'a#M' }, 'null') } } } } }; assert.equal(fits({ r: 'a#N' }, { r: 'a#M' }, s), true); });
test('what was open before is reported', () => { const x = {}; assert.equal(fits({ a: 'any' }, { a: 'number' }, x), true); assert.equal(x.any, true); });
