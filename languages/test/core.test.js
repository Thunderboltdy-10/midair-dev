// The shared analysis by itself, with programs in the form that every language is brought into.
import test from 'node:test'; import assert from 'node:assert/strict'; import { link } from '../link.js'; import { loadCore } from '../../js/load-node.js';
export const core = loadCore(), map = (p, build) => core.map(core.ask(10, link(p, { app: 'shop', build }))[1]);
export const verdict = (a, b) => { const r = core.plan(map(a, 'A'), map(b, 'B')); return r.reasons ? r.reasons.map((x) => `${x.why} ${x.part}`) : []; };
/** A small server: a request sells something, and tells what has been sold. */
const shop = ({ add = 'price', say = ['work', 3, 'text', 1], price = '5', extra = [], before = [] } = {}) => ({
  vars: [{ name: 'total' }, { name: 'price' }, ...extra], asks: { answer: { looks: true, calm: true, writes: ['answer'] }, listen: { calm: true } },
  fns: [{ name: 'start', start: true, params: 0, code: [['const', 0, '0'], ['write', 'total', 0], ['const', 0, price], ['write', 'price', 0], ['func', 1, 'sale'], ['ask', 2, 'listen', 1], ['ret', 2]] },
    { name: 'sale', params: 1, code: [...before, ['read', 1, 'total'], ['read', 2, add], ['work', 1, '+', 1, 2], ['write', 'total', 1], say, ['ask', 4, 'answer', 0, 3], ['ret', 4]] }] });
test('the same program', () => assert.deepEqual(verdict(shop(), shop()), []));
test('another text in the answer', () => assert.deepEqual(verdict(shop(), shop({ say: ['work', 3, 'html', 1] })), []));
test('something else is added', () => assert.notDeepEqual(verdict(shop(), shop({ add: 'total' })), []));
test('another price at the start', () => assert.notDeepEqual(verdict(shop(), shop({ price: '6' })), []));
test('a variable more', () => { const b = shop({ extra: [{ name: 'seen' }] }); b.fns[0].code.unshift(['const', 0, '0'], ['write', 'seen', 0]); assert.deepEqual(verdict(shop(), b), []); });
test('a variable more that has missed something', () => { const b = shop({ extra: [{ name: 'seen' }], before: [['read', 5, 'seen'], ['work', 5, '+1', 5], ['write', 'seen', 5]] }); b.fns[0].code.unshift(['const', 0, '0'], ['write', 'seen', 0]); assert.notDeepEqual(verdict(shop(), b), []); });
test('only sometimes', () => { const b = shop(); b.fns[1].code.splice(0, 0, ['branch', 0, 5]); assert.notDeepEqual(verdict(shop(), b), []); });
test('read before instead of after', () => { const a = shop(), b = shop(), t = { name: 'last' }; for (const [x, i] of [[a, 0], [b, 4]]) { x.vars.push(t); x.fns[0].code.unshift(['const', 0, '0'], ['write', 'last', 0]); x.fns[1].code.splice(i, 0, ['read', 7, 'total'], ['write', 'last', 7]); } assert.notDeepEqual(verdict(a, b), []); });
const guarded = (more, end) => { const p = shop(), c = [['ask', 5, 'listen'], ['branch', 5, 4], ...end, ...more, ...p.fns[0].code.map((s) => s)]; p.fns[0].code = c; if (more.length) { p.vars.push({ name: 'tax' }); p.fns[1].code.splice(4, 1, ['read', 6, 'tax'], ['work', 3, 'text', 1, 6]); } return p; };
test('a variable more, in a program that stops at once if something is missing', () => { const stop = [['const', 6, 'no'], ['fail', 6]], more = [['const', 7, '2'], ['write', 'tax', 7]]; assert.deepEqual(verdict(guarded([], stop), guarded(more, stop)), []); });
test('a variable more, in a program that may never get there', () => { const on = [['const', 6, 'no'], ['jump', 2]], more = [['const', 7, '2'], ['write', 'tax', 7]]; assert.notDeepEqual(verdict(guarded([], on), guarded(more, on)), []); });
test('another check at the start', () => { const a = [['const', 6, 'no'], ['fail', 6]], b = guarded([], a); b.fns[0].code.splice(1, 0, ['work', 5, 'not', 5]); b.fns[0].code[2][2] = 5; assert.notDeepEqual(verdict(guarded([], a), b), []); });
test('something that the program knows is also told', () => { const p = (more) => { const p = shop(); p.fns.push({ name: 'sum', params: 0, code: [['read', 0, 'total'], ['ret', 0]] }); p.fns[1].code = [['call', 1, 'sum'], ['read', 2, 'price'], ['work', 1, '+', 1, 2], ['write', 'total', 1], ...more ? [['call', 5, 'sum']] : [['const', 5, '']], ['work', 3, 'text', 1, 5], ['ask', 4, 'answer', 0, 3], ['ret', 4]]; return p; }; assert.deepEqual(verdict(p(false), p(true)), []); });
