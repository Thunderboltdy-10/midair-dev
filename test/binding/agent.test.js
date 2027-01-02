// What an agent does with what arrives at a bad moment.
import test from 'node:test'; import assert from 'node:assert/strict'; import { Agent } from '../../js/agent.js'; import { loadCore } from '../../js/load-node.js'; import { connectPorts } from '../../js/ports.js';
const pair = () => {
  const core = loadCore(), host = (me) => ({ me, version: '00', patient: false, tell() {}, load: async () => {}, hold() { throw new Error('nothing should hold'); } }), a = new Agent(core.another(), host(0)), b = new Agent(core.another(), host(1));
  a.channel('b', 1, (m) => b.arrive('a', m)); b.channel('a', 0, (m) => a.arrive('b', m)); return { a, b };
}, soon = () => new Promise((r) => setTimeout(r));
test('what arrives before anybody listens is not lost, and keeps its order', async () => {
  const { a, b } = pair(), heard = []; b.start(); const to = a.connect('b'); to.postMessage(1); to.postMessage(2); assert.deepEqual(heard, []);
  b.connect('a').addEventListener('message', (e) => heard.push(e.data)); to.postMessage(3); b.started(); await soon(); to.postMessage(4); assert.deepEqual(heard, [1, 2, 3, 4]);
});
test('a program that never listens does not keep the sender waiting for ever', async () => {
  const { a, b } = pair(); let over = 0; const at = a.arrive.bind(a); a.arrive = (r, m) => { if (m[0] === 1) over++; at(r, m); };
  b.start(); a.connect('b').postMessage(1); await soon(); assert.equal(over, 0); b.started(); await soon(); assert.equal(over, 1); a.connect('b').postMessage(2); assert.equal(over, 2);
});

const line = () => { const l = { heard: null, over: null, shut: false }; return Object.assign(l, { post() {}, on(f) { l.heard = f; }, closed(f) { l.over = f; }, close() { l.shut = true; } }); };
test('a process that died before there was a line to it is mourned at once', async () => {
  const ports = connectPorts(), gone = []; ports.use({ gone: (k) => gone.push(k), arrive() { throw new Error('too late'); }, channel() { throw new Error('too late'); }, parted() {} });
  ports.mourn(7); await soon(); assert.deepEqual(gone, [7]);
  const late = line(); ports.add('background', 7, late); assert.equal(late.shut, true); assert.equal(late.heard, null); // nothing may come from it any more, also if its line was on its way
});
test('a process that there is a line to is mourned when the line is closed, and not before', async () => {
  const ports = connectPorts(), gone = []; ports.use({ gone: (k) => gone.push(k), arrive() {}, channel() {}, parted() {} }); const l = line(); ports.add('background', 7, l);
  ports.mourn(7); await soon(); assert.deepEqual(gone, []); l.over(); await soon(); assert.deepEqual(gone, [7]); ports.mourn(7); await soon(); assert.deepEqual(gone, [7, 7]);
});

/** An agent with an update that has been closed for, and what it told. */
const closing = async (host) => {
  const told = [], a = new Agent(loadCore().another(), { me: 0, version: '00', patient: true, tell: (r) => told.push(r), load: async () => a.ready('01', () => () => {}), ...host }), order = (what) => a.order([1, '01', ['x'], [0], [], what]); return { a, told, order };
};
test('where nothing can be held, requests wait in their order and everything else ends the update', async () => {
  const { a, told, order } = await closing({}), did = [], x = a.slot('x'), y = a.slot('y'); order(0); await soon(); const j = a.begin(x); order(1); // something that waits is still going on
  a.j = null; a.gate(x, () => did.push('first')); a.gate(x, () => { did.push('second'); queueMicrotask(() => did.push('after the second')); }); a.gate(y, () => did.push('third')); assert.deepEqual(did, []);
  const k = a.begin(x); assert.notEqual(k, null); assert.ok(told.some((r) => r.flat(3).includes(1)), JSON.stringify(told)); assert.deepEqual(did, []); void j; a.j = null;
  for (let i = 0; i < 5; i++) await soon(); assert.deepEqual(did, ['first', 'second', 'after the second', 'third']);
});
test('where an order can be held for, nothing is given up', async () => {
  let held = 0; const { a, order } = await closing({ hold: () => { held++; return [1, '01', ['x'], [0], [], 6]; } }); order(0); await soon(); order(1); assert.notEqual(a.begin(a.slot('x')), null); assert.equal(held, 1);
});
