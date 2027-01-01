// What an agent does with what arrives at a bad moment.
import test from 'node:test'; import assert from 'node:assert/strict'; import { Agent } from '../../js/agent.js'; import { loadCore } from '../../js/load-node.js';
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
