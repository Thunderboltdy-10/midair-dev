// The build takes it that a field of several lines gets its text only as `value`. The page sees to it while it runs that this is so.
import test from 'node:test'; import assert from 'node:assert/strict'; import { JSDOM } from 'jsdom'; import { Agent } from '../../js/agent.js';
const WAYS = { 'its text': (a) => { a.textContent = 'x'; }, 'something in it': (a, d) => a.append(d.createTextNode('x')), 'as a page': (a) => { a.innerHTML = 'x'; }, 'what it begins with': (a) => { a.defaultValue = 'x'; }, 'one thing for another': (a, d) => a.replaceChildren('x') };
test('whoever puts a text into a field in another way is seen', () => {
  const w = new JSDOM('<textarea></textarea><p></p>').window, was = globalThis.HTMLTextAreaElement; globalThis.HTMLTextAreaElement = w.HTMLTextAreaElement; try {
    const agent = Object.assign(Object.create(Agent.prototype), { strange: new Set() }), area = w.document.querySelector('textarea'), p = w.document.querySelector('p'); agent.fields();
    area.value = 'written'; assert.equal(area.value, 'written'); for (const f of Object.values(WAYS)) f(p, w.document); assert.deepEqual([...agent.strange], []);
    for (const [name, f] of Object.entries(WAYS)) { agent.strange.clear(); f(area, w.document); assert.equal(agent.strange.size, 1, name); assert.match(area.textContent, /x/, name); }
  } finally { globalThis.HTMLTextAreaElement = was; }
});
