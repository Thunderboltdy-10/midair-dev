// The compiled core, driven through many orders of events. SEEDS=<number> tries more orders. Each case has a name from docs/plan/verification.md. `node --test "test/core/*.test.js"`
import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from './world.js';
import { PHASE } from '../../js/core.js';
const N = +(process.env.SEEDS ?? 120);
/** Runs one case for many seeds. What goes wrong is told with its seed and what happened. */
function each(o, look = () => {}, runs = N) { const seen = { updated: 0, deferred: 0, waited: 0, runs }; for (let seed = 1; seed <= runs; seed++) { const w = new World(seed, o); try { w.run(); assert.deepEqual(w.wrong(), []); look(w); if (w.disk === 'B') seen.updated++; if (w.results.some((r) => r[0] === 0)) seen.deferred++; seen.waited += w.waited; } catch (e) { e.message = `seed ${seed}: ${e.message}\n${w.log.join('\n')}`; throw e; } } return seen; }

test('C1 one decision, and every save sees one version, in every order', (t) => { const s = each({ offers: 2 }, (w) => { assert.equal(w.store.length, 4); assert.equal(w.typed, 6); w.calm(); assert.deepEqual(w.wrong(), []); assert.equal(w.disk, 'B'); }); t.diagnostic(JSON.stringify(s)); assert.ok(s.updated > N / 20, 'some take it at once'); });
test('C1 a host that can make others wait takes it the first time', (t) => { const s = each({ patient: true }, (w) => assert.equal(w.disk, 'B')); t.diagnostic(JSON.stringify(s)); assert.ok(s.waited > 0); });
test('C4 orders and answers that come twice and late change nothing', (t) => { const s = each({ twice: true, offers: 3 }, (w) => { w.calm(); assert.deepEqual(w.wrong(), []); assert.equal(w.disk, 'B'); }); t.diagnostic(JSON.stringify(s)); });
test('C4 a process that is replaced in the middle does not take part as if it had been there', (t) => { const s = each({ offers: 2, patient: true, also: [(w) => w.join('helper'), (w) => { const h = w.of('helper'); if (h) w.lose(h); w.join('helper'); }] }, (w) => { w.calm(); assert.deepEqual(w.wrong(), []); assert.equal(w.disk, 'B'); for (const p of w.procs.values()) if (!p.dead) assert.equal(p.code, 'B'); }); t.diagnostic(JSON.stringify(s)); });
test('C5 time runs out or something cannot be made ready: the old version goes on, and a later try works', (t) => { const s = each({ late: true, offers: 3 }, (w) => { w.calm(); assert.deepEqual(w.wrong(), []); assert.equal(w.disk, 'B'); }); t.diagnostic(JSON.stringify(s)); for (const fail of ['stage', 'convert']) each({ fail, offers: 2 }, (w) => { w.calm(); assert.deepEqual(w.wrong(), []); assert.equal(w.disk, 'B'); }); });
test('C6 the disk refuses, or nobody knows whether it was written', (t) => { const s = each({ disk: true, offers: 2, patient: true }, (w) => { assert.equal(w.state().version, w.disk); w.calm(); assert.deepEqual(w.wrong(), []); assert.equal(w.disk, 'B'); }); t.diagnostic(JSON.stringify(s)); });
for (const role of ['behind', 'window']) test(`C7 the ${role === 'window' ? 'window' : 'program behind it'} is lost in every phase, and another one starts with what the disk says`, (t) => {
  const when = {}; for (const phase of PHASE.slice(0, 9)) { if (phase === 'unsure') continue; each({ patient: true, saves: 8, each: (w) => { if (w.lost || w.state().phase !== phase || !w.results.length && phase === 'idle' && w.roll(6)) return; w.lost = true; when[phase] = (when[phase] ?? 0) + 1; w.lose(w.of(role)); w.join(role); } }, (w) => { w.calm(); assert.deepEqual(w.wrong(), []); assert.equal(w.disk, 'B'); }, Math.ceil(N / 4)); }
  t.diagnostic(JSON.stringify(when)); assert.equal(Object.keys(when).length, 8);
});
test('a switch that fails after the decision is never called a success', () => { let stuck = 0; for (let seed = 1; seed <= N; seed++) { const w = new World(seed, { fail: 'switch', patient: true }).run(); if (w.results.some((r) => r[0] === 3)) { stuck++; assert.ok(!w.results.some((r) => r[0] === 1 || r[0] === 2)); assert.equal(w.state().phase, 'switching'); assert.equal(w.disk, 'B'); w.o.fail = null; w.decide([7]); w.calm(); assert.equal(w.state().phase, 'idle'); assert.deepEqual(w.wrong(), []); } } assert.ok(stuck > 0); });

// The fixture has to notice when a host does not do what the core says.
const broken = {
  'begins although it was told to wait': (p, e, ask) => { if (e[1] === 9e9) return e[0] === 4 ? [[4, [[p.id, 9e9], 'x', [p.id, 9e9], 0]]] : []; const r = ask(); return r.some((x) => x[0] === 3) ? [[2, 9e9]] : r; },
  'does not say that it sends something': (p, e, ask) => { if (e[0] === 4) return [[4, [[p.id, e[1]], 'x', [p.id, e[1]], 0]]]; return e[0] === 5 ? [] : ask(); },
};
for (const name in broken) test(`the test sees it when a host ${name}`, () => { let bad = 0; for (let seed = 1; seed <= N && !bad; seed++) { const w = new World(seed, { patient: true, saves: 12, deaf: broken[name] }); try { w.run(); if (w.wrong().length) bad++; } catch { /* it lost count, which is not what is looked for */ } } assert.ok(bad, 'nothing was noticed'); });
