// Many random releases on one busy program. Every call carries the version of the signature
// it was written for, and every function throws if that is not its own: any mix of old and
// new code inside a linked group is caught at once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { project } from './kit.js';

const rng = (s) => () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9 | 0) >>> 0) / 2 ** 32;
export const run = (seed) => test(`25 random releases, seed ${seed}`, async (t) => {
  const r = rng(seed * 7919), N = 9, pick = (n) => Math.floor(r() * n);
  const sig = Array(N + 1).fill(1), stamp = Array(N).fill(1); let fields = 1, extra = 0, inner = 1, ctor = 1;
  const kind = Array.from({ length: N }, () => pick(4)); kind[0] = 0; kind[3] = 0; // a program that never waits would starve its own event loop, updated or not
  const call = (i) => (i >= N ? `0` : `${kind[i] === 0 ? 'await ' : ''}${kind[i] === 2 ? 'svc.m' + i : 'f' + i}('s${sig[i]}')`);
  const body = (i) => `if (t !== 's${sig[i]}') throw new Error('mixed f${i} ' + t + ' in s${sig[i]}');`;
  // kinds: 0 async function, 1 function, 2 method, 3 arrow. Sync ones may only call sync ones.
  const next = (i, sync) => { for (let k = i + 1; k < N; k++) if (!sync || kind[k] !== 0) return k; return N; };
  const src = () => {
    let s = `const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));\nexport interface Rec { id: number;${Array.from({ length: fields }, (_, k) => ` a${k}: number;`).join('')} }\nexport const recs: Rec[] = [];\nlet runs = 0;\n`;
    const m = [];
    for (let i = 0; i < N; i++) {
      const a = next(i, false), b = next(i, true);
      if (kind[i] === 0) s += `async function f${i}(t: 's${sig[i]}'): Promise<number> { ${body(i)} const x = ${call(a)}; await wait(${1 + (i % 3) * 4}); const y = ${call(a)}; return x + y + ${stamp[i]}; }\n`;
      else if (kind[i] === 1) s += `function f${i}(t: 's${sig[i]}'): number { ${body(i)} return ${call(b)} + ${stamp[i]}; }\n`;
      else if (kind[i] === 3) s += `const f${i} = (t: 's${sig[i]}'): number => { ${body(i)} return ${call(b)} + ${stamp[i]}; };\n`;
      else m.push(`m${i}(t: 's${sig[i]}'): number { ${body(i)} return ${call(b)} + ${stamp[i]}; }`);
    }
    s += `class Svc { made = ${ctor}; ${m.join(' ')} tag() { return this.made + ${ctor}; } }\nconst svc = new Svc();\n`;
    s += `export function open() { let n = 0;${Array.from({ length: extra }, (_, k) => ` let e${k} = ${k};`).join('')} return { step: async () => { n++;${Array.from({ length: extra }, (_, k) => ` e${k}++;`).join('')} const at = n; await wait(3); return at * 1000 + ${inner} + (${extra ? `e${extra - 1} - n * 0` : 0}) * 0; }, n: () => n }; }\n`;
    s += `export async function work(id: number) { runs++; const v = ${call(0)}; const rec: Rec = { id,${Array.from({ length: fields }, (_, k) => ` a${k}: ${k},`).join('')} }; recs.push(rec); if (recs.length > 5000) recs.splice(0, 2500); return v; }\n`;
    s += `export function audit() { let bad = 0; for (const x of recs) { ${Array.from({ length: fields }, (_, k) => `if (x.a${k} !== ${k}) bad++;`).join(' ')} } return [bad, runs, svc.tag()]; }\n`;
    return s;
  };
  const p = project({ 'src/main.ts': src() });
  try {
    p.release(); const waits = {};
    for (let k = 0; k < 24; k++) {
      let dec = null;
      for (let c = 1 + pick(4); c > 0; c--) { const w = pick(8), i = pick(N); if (w < 3) stamp[i]++; else if (w < 5) sig[i]++; else if (w === 5) { if (!dec) { dec = `export default { shapes: { 'src/main.ts#Rec': { up: () => ({ a${fields}: ${fields} }) } } };`; fields++; } } else if (w === 6) extra++; else { inner++; ctor++; } }
      stamp[pick(N)]++;
      const q = p.release({ 'src/main.ts': src() }, dec, { check: k % 8 === 0 }); for (const s of q.plan.steps) waits[s.wait] = (waits[s.wait] ?? 0) + 1;
    }
    const out = await p.run(`async ({ app, update, say, sleep, $r }) => {
      let stop = false, done = 0, order = 0; const bad = new Set(), held = [app.open(), app.open()];
      const ws = Array.from({ length: 20 }, async (_, i) => { while (!stop) { try { await app.work(i); done++; } catch (e) { bad.add(e.message); await sleep(1); } } });
      ws.push(...held.map(async (h) => { let last = 0; while (!stop) { const v = Math.floor(await h.step() / 1000); if (v !== last + 1) order++; last = v; } }));
      const sw = [];
      for (let v = 2; v <= 25; v++) { await sleep(15 + (v * 13) % 40); const r = await update(v); sw.push(...r.steps.map((s) => s.switchMs)); }
      await sleep(100); stop = true; await Promise.all(ws);
      say({ bad: [...bad], done, order, audit: app.audit(), old: $r.old, epochs: $r.epochs.length, slowest: Math.max(...sw), version: $r.version });
    }`);
    t.diagnostic(JSON.stringify({ ...out[0], waits }));
    assert.deepEqual(out[0].bad, []); assert.equal(out[0].order, 0); assert.equal(out[0].audit[0], 0); assert.equal(out[0].old, 0); assert.equal(out[0].version, '25.0.0'); assert.ok(waits.overlap > 0);
  } finally { p.done(); }
});
