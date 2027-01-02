// Two hundred updates, one after the other, into an application that is in use. Nothing may be left over from them: that is what makes weeks possible.
import test from 'node:test'; import assert from 'node:assert/strict'; import v8 from 'node:v8'; import vm from 'node:vm'; import { open, source, edit } from './live.js';
for (const f of ['--expose-gc', '--no-opt', '--no-maglev', '--no-sparkplug']) v8.setFlagsFromString(f); // what the engine itself keeps, such as faster code, is not what is measured
 const gc = vm.runInNewContext('gc');
test('two hundred updates leave nothing behind', async (t) => {
  const app = await open(source), N = 200, seen = []; try {
    const used = async () => { for (let i = 0; i < 4; i++) { gc({ type: 'major', execution: 'sync', flavor: 'last-resort' }); await new Promise((r) => setTimeout(r, 5)); } return process.memoryUsage().heapUsed; };
    for (let v = 1; v <= N; v++) {
      const text = edit(source, ['window', 'Saved ${n} times', `v${v} says \${n}`], ['background', '`saved ${title} ${text.length}\\n`', `\`v${v} \${title} \${text.length}\\n\``]);
      assert.equal(app.offer(text, 'V' + v), null); await app.until(() => app.results.filter((r) => r === 'complete').length === v, 'version ' + v);
      app.type('x'); app.save(); await app.until(() => app.shown() === `v${v} says ${v}`); app.forget();
      if (v % 20 === 0) seen.push({ v, heap: await used(), core: app.memory() });
    }
    t.diagnostic(seen.map((s) => `${s.v}: ${Math.round(s.heap / 1024)} KB, core ${s.core}`).join(' · '));
    await app.until(() => app.told.length === N); assert.equal(new Set(app.told).size, N); assert.equal(app.connections, 1); assert.deepEqual(app.errors, []);
    const [first, last] = [seen[0], seen.at(-1)]; assert.equal(last.core, first.core, 'the core needs more memory');
    // What an application only needs once is there after some forty updates. From then on what stays behind is there each time, so the lowest measure of an earlier stretch and that of a later one tell
    // it, each at the time when it was taken. A single measure can be 100 KB off.
    const low = (from, to) => seen.filter((s) => s.v >= from && s.v <= to).sort((a, b) => a.heap - b.heap)[0], early = low(40, N / 2), late = low(N / 2 + 20, N), each = Math.round((late.heap - early.heap) / (late.v - early.v)); assert.ok(each < 1024, `each update leaves ${each} bytes behind`);
  } finally { app.close(); }
});
