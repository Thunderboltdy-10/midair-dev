// The whole way with real code: two versions are built, the update is made from both, and it goes into the running application while somebody uses it.
import test from 'node:test'; import assert from 'node:assert/strict'; import { open, source, edit } from './live.js';
const B = edit(source, ['window', 'Saved ${n} times', '${n} saves so far'], ['background', '`saved ${title} ${text.length}\\n`', '`stored ${title}, ${text.length} letters\\n`']);

test('the window and the background change together between two saves, and everything stays', async () => {
  const app = await open(source); try {
    app.type('hello'); app.save(); await app.until(() => app.shown() === 'Saved 1 times'); app.node('#count').fire('click'); assert.equal(app.shown(), '1 clicks');
    assert.equal(app.offer(B, 'B'), null); await app.until(() => app.results.includes('complete'));
    app.type(' you'); app.save(); await app.until(() => app.shown() === '2 saves so far'); app.node('#count').fire('click'); assert.equal(app.shown(), '2 clicks');
    await app.until(() => app.told.length === 2); assert.deepEqual(app.told, ['saved Untitled 5', 'stored Untitled, 9 letters']); assert.equal(app.connections, 1); assert.equal(app.disk, 'B'); assert.deepEqual(app.errors, []); assert.deepEqual([...app.side.window.strange, ...app.side.background.strange], []);
    await app.until(() => ['window', 'background'].every((r) => app.side[r].stand()[2] === 0), 'work that ends');
  } finally { app.close(); }
});
test('an update can need something of the system that was not there before', async () => {
  const C = { ...B, background: "import os, { EOL } from 'node:os';\nimport * as util from 'node:util';\n" + B.background.replace('letters\\n`', 'letters, ${typeof os.cpus} ${EOL.length} ${typeof util.inspect}\\n`') }, app = await open(source); try {
    assert.equal(app.offer(C, 'C'), null); await app.until(() => app.results.includes('complete')); app.type('hi'); app.save(); await app.until(() => app.told.length === 1); assert.match(app.told[0], /^stored Untitled, 2 letters, function \d function$/);
  } finally { app.close(); }
});
test('a save that is under way ends as it began, and typing goes on', async () => {
  const app = await open(source); try {
    let go; app.slow = new Promise((r) => { go = r; }); app.type('abc'); app.save(); app.offer(B, 'B'); await new Promise((r) => setTimeout(r, 100));
    assert.equal(app.coord.version, 'A'); app.type('d'); assert.equal(app.shown(), 'Saving'); go(); app.slow = null; await app.until(() => app.shown() === 'Saved 1 times');
    await app.until(() => app.results.includes('complete')); app.save(); await app.until(() => app.shown() === '2 saves so far' && app.told.length === 2); assert.deepEqual(app.told, ['saved Untitled 3', 'stored Untitled, 4 letters']);
  } finally { app.close(); }
});
test('many saves while many versions come, each save in one version and written once', async () => {
  const app = await open(source); try {
    let n = 0, stop = false; const busy = (async () => { while (!stop) { app.type('x'); app.save(); n++; await new Promise((r) => setTimeout(r, n % 7)); } })();
    for (let v = 1; v <= 12; v++) { const t = edit(source, ['window', 'Saved ${n} times', `v${v} says \${n}`], ['background', '`saved ${title} ${text.length}\\n`', `\`v${v} \${title} \${text.length}\\n\``]); assert.equal(app.offer(t, 'V' + v), null); await app.until(() => app.results.filter((r) => r === 'complete').length === v, 'version ' + v); }
    stop = true; await busy; app.save(); n++; await app.until(() => app.told.length === n); await app.until(() => app.shown().startsWith('v12')); assert.equal(app.side.background.g.count, n); assert.equal(app.connections, 1); assert.deepEqual(app.errors, []);
    const seen = app.told.map((l) => l.startsWith('v') ? +l.slice(1, l.indexOf(' ')) : 0); assert.deepEqual(seen, [...seen].sort((a, b) => a - b), 'an older version wrote after a newer one'); assert.ok(new Set(seen).size > 6, 'saves were made in many versions');
  } finally { app.close(); }
});
