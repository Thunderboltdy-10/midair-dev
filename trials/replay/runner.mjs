// Runs inside its own process: tests of one version, then a live update, then tests of the next.
import fs from 'node:fs'; import { pathToFileURL } from 'node:url';
import { collect, listed, once, finish, state, globals } from './shim.mjs';
const job = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')), out = { steps: [] }; const wait = globalThis.setTimeout, t00 = performance.now();
process.on('unhandledRejection', () => {}); process.on('uncaughtException', (e) => { (out.loose ??= []).length < 5 && out.loose.push(String(e?.stack ?? e).slice(0, 600)); });
const save = () => fs.writeFileSync(job.out, JSON.stringify(out)); const exit = process.exit.bind(process); process.exit = (c) => { throw new Error('process.exit ' + c); };
globals();
for (const f of job.setup ?? []) await import(f);
for (const f of job.pre ?? []) try { await import(pathToFileURL(f).href); } catch (e) { out.pre = String(e?.stack ?? e).slice(0, 900); }
let nth = 0; const url = (f) => `${pathToFileURL(f).href}?i=${nth++}`;
const load = async (f) => { const root = collect(); try { await import(url(f)); return { root, tests: await listed(root) }; } catch (e) { return { root, tests: [], error: String(e?.stack ?? e).slice(0, 900) }; } };
globalThis.__pt = async () => { const r = state.test; if (r && ++r.points === r.pause) { r.paused(); await r.resume; state.test = r; } };
const slim = (r) => ({ ok: r.ok, ...(r.err ? { err: r.err, stack: r.stack } : {}), ...(r.trace.length ? { trace: r.trace } : {}), ...(r.points ? { points: r.points } : {}), ...(r.at ? { at: r.at } : {}) });
const update = async (file) => {
  const { $r } = await import(job.runtime), m = await import(pathToFileURL(file).href), t = performance.now(); let end; const said = [], off = $r.on((e) => { if (e.type === 'waiting') said.push(e.units.slice(0, 6)); });
  try { const r = await Promise.race([$r.apply(m), new Promise((_, no) => { end = wait(() => no(new Error('did not land in 20 s; waiting for ' + JSON.stringify(said.at(-1) ?? null))), 20000); })]); return { ms: performance.now() - t, switchMs: Math.max(0, ...r.steps.map((s) => s.switchMs)), waitedMs: Math.max(0, ...r.steps.map((s) => s.waitedMs)), steps: r.steps.length }; } catch (e) { return { error: String(e?.stack ?? e).slice(0, 1200) }; } finally { clearTimeout(end); off(); }
};
for (const s of job.steps) {
  const r = { tag: s.tag, tests: {}, errors: {} }; out.steps.push(r); const t0 = performance.now();
  if (s.run) for (const f of s.run) {
    const { root, tests, error } = await load(f.file); if (error) r.errors[f.id] = error;
    for (const t of tests) { if (performance.now() - t0 > (s.budget ?? job.budget)) { r.cut = true; break; } r.tests[`${f.id}::${t.id}`] = slim(await once(t, { ms: job.ms ?? 4000, done: job.done }).run()); } await finish(root);
  }
  if (s.straddle) {
    const open = []; state.point = true;
    for (const x of s.straddle) {
      const { tests } = await load(x.file), t = tests.find((y) => y.id === x.test); if (!t) continue;
      const rec = once(t, { ms: 60000, done: job.done }); rec.pause = rec.at = x.pause; let go; rec.resume = new Promise((y) => { go = y; }); const paused = new Promise((y) => { rec.paused = y; }), end = rec.run();
      await Promise.race([paused, end, new Promise((y) => wait(y, 3000))]); open.push({ x, rec, go, end });
    }
    if (s.update) r.update = await update(s.update);
    for (const o of open) { state.test = o.rec; o.go(); await Promise.race([o.end, new Promise((y) => wait(y, 5000))]); if (!o.rec.err && !o.rec.ok) o.rec.err = 'never finished'; r.tests[`${o.x.id}::${o.x.test}`] = slim(o.rec); }
    state.point = null;
  } else if (s.update) r.update = await update(s.update);
  r.ms = performance.now() - t0; save(); if (r.update?.error && !s.straddle) break;
}
save(); exit(0);
