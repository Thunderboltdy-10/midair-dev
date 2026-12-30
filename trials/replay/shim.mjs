// Stands in for vitest, jest, mocha and node:test, so that the tests of one version and of the next can
// run in the same process. Only what tests need; every way of running uses it, so its gaps cancel out.
import { expect as base } from 'expect';
import { ModuleMocker } from 'jest-mock';
import FakeTimers from '@sinonjs/fake-timers';
import { format } from 'pretty-format';

const real = { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout, setImmediate: globalThis.setImmediate };
export const state = { root: null, at: null, test: null, only: false, point: null };
export function collect() { state.root = state.at = { name: '', kids: [], be: [], ae: [], ba: [], aa: [], up: null }; state.only = false; return state.root; }

// ---- expect
class Unsupported extends Error {}
const trace = (x) => state.test?.trace.push(x);
const show = (x) => { try { return format(x, { maxDepth: 6 }); } catch { return '?'; } };
base.extend({
  toBeTypeOf(x, t) { return { pass: typeof x === t, message: () => `typeof ${show(x)} is not ${t}` }; },
  toSatisfy(x, f) { return { pass: !!f(x), message: () => `does not satisfy: ${show(x)}` }; },
  toBeOneOf(x, l) { return { pass: [...l].some((y) => this.equals(x, y)), message: () => `${show(x)} is not one of ${show(l)}` }; },
  toHaveBeenCalledOnce(f) { return { pass: f.mock.calls.length === 1, message: () => `called ${f.mock.calls.length} times` }; },
  toHaveBeenCalledExactlyOnceWith(f, ...a) { return { pass: f.mock.calls.length === 1 && this.equals(f.mock.calls[0], a), message: () => `called with ${show(f.mock.calls)}` }; },
  toHaveResolved(f) { return { pass: f.mock.results.length > 0, message: () => 'never resolved' }; },
  toMatchSnapshot(x) { trace(show(x)); return { pass: true, message: () => '' }; },
  toMatchInlineSnapshot(x) { trace(show(x)); return { pass: true, message: () => '' }; },
  toMatchFileSnapshot(x) { trace(show(x)); return { pass: true, message: () => '' }; },
  toThrowErrorMatchingInlineSnapshot(x) { let e; if (typeof x === 'function') { try { x(); } catch (y) { e = y; } } else e = x; trace(String(e?.message)); return { pass: !!e, message: () => 'did not throw' }; },
  toThrowErrorMatchingSnapshot(x) { let e; if (typeof x === 'function') { try { x(); } catch (y) { e = y; } } else e = x; trace(String(e?.message)); return { pass: !!e, message: () => 'did not throw' }; },
});
export const expect = new Proxy(base, {
  get(t, k) {
    if (k === 'soft') return t;
    if (k === 'poll') return (f, o = {}) => new Proxy({}, { get: (_, m) => async (...a) => { const end = Date.now() + (o.timeout ?? 1000); for (;;) { try { return t(await f())[m](...a); } catch (e) { if (Date.now() > end) throw e; await new Promise((r) => real.setTimeout(r, 20)); } } } });
    if (k === 'unreachable') return (m) => { throw new Error(m ?? 'unreachable'); };
    if (k === 'fail') return (m) => { throw new Error(m ?? 'fail'); };
    if (k === 'addSnapshotSerializer') return () => {};
    if (k === 'addEqualityTesters') return (x) => t.addEqualityTesters?.(x);
    return Reflect.get(t, k);
  },
});

// ---- describe / it
const table = (rows) => rows.map((r) => (Array.isArray(r) ? r : [r]));
const tagged = (s, v) => { const keys = s.join('\0').split('\n')[0] ? s[0].split('|').map((x) => x.trim()).filter(Boolean) : []; const head = s[0].trim().split('|').map((x) => x.trim()).filter(Boolean); const k = keys.length ? keys : head, out = []; for (let i = 0; i < v.length; i += k.length) out.push([Object.fromEntries(k.map((n, j) => [n, v[i + j]]))]); return out; };
const name = (n, a, i) => { let j = 0; return String(typeof n === 'function' ? n.name : n).replace(/%[sdifjop#%]/g, (m) => (m === '%#' ? i : m === '%%' ? '%' : m === '%s' ? String(a[j++]) : show(a[j++]))).replace(/\$([\w.]+)/g, (m, p) => { const x = p.split('.').reduce((o, k) => o?.[k], a[0]); return x === undefined ? m : show(x); }); };
function suite(how = {}) {
  const f = (n, a, b) => { const fn = typeof a === 'function' ? a : b; if (!fn) return; const d = { name: name(n, []), kids: [], be: [], ae: [], ba: [], aa: [], up: state.at, ...how }; if (how.only) state.only = true; state.at.kids.push(d); const was = state.at; state.at = d; try { const p = fn(); if (p?.then) d.wait = p; } finally { state.at = was; } };
  return more(f, suite, how);
}
function test(how = {}) {
  const f = (n, a, b) => { const fn = typeof a === 'function' ? a : typeof b === 'function' ? b : null; if (how.only) state.only = true; state.at.kids.push({ name: name(n, []), fn, up: state.at, test: true, retry: 0, ...how }); };
  f.extend = (fx) => Object.assign(test({ ...how, fx: { ...how.fx, ...fx } }), { describe: suite(), beforeEach, afterEach, expect });
  return more(f, test, how);
}
function more(f, make, how) {
  const lazy = (k, g) => Object.defineProperty(f, k, { get: g, configurable: true });
  lazy('only', () => make({ ...how, only: true })); lazy('skip', () => make({ ...how, skip: true })); lazy('todo', () => make({ ...how, skip: true })); lazy('fails', () => make({ ...how, fails: true })); lazy('failing', () => make({ ...how, fails: true }));
  for (const k of ['concurrent', 'sequential', 'shuffle']) lazy(k, () => f);
  f.skipIf = (c) => (c ? make({ ...how, skip: true }) : f); f.runIf = (c) => (c ? f : make({ ...how, skip: true }));
  f.each = (rows, ...v) => (n, a, b) => { const l = rows?.raw ? tagged(rows, v) : table([...rows]), fn = typeof a === 'function' ? a : b; l.forEach((r, i) => f(name(n, r, i), () => fn(...r))); };
  f.for = (rows) => (n, a, b) => { const fn = typeof a === 'function' ? a : b; [...rows].forEach((r, i) => f(name(n, [r].flat(), i), (c) => fn(r, c))); };
  return f;
}
export const describe = suite(), it = test(), bench = () => {}; bench.skip = bench;
export { it as test, describe as suite, describe as context, it as specify };
const hook = (k) => (a, b) => { const f = typeof a === 'function' ? a : b; if (f) state.at[k].push(f); };
export const beforeEach = hook('be'), afterEach = hook('ae'), beforeAll = hook('ba'), afterAll = hook('aa'), before = beforeAll, after = afterAll, setup = beforeEach, teardown = afterEach;
export const onTestFinished = (f) => state.test?.after.push(f), onTestFailed = () => {};
const never = new Proxy(function () {}, { get: (t, k) => (k === 'then' ? undefined : never), apply: () => never });
export const expectTypeOf = () => never, assertType = () => {};
export const inject = () => undefined;

// ---- vi / jest
const mocker = new ModuleMocker(globalThis); let clock = null; const stubs = [];
const plain = (k) => (...a) => { const n = clock[k](...a); return vi; };
export const vi = {
  fn: (f) => { const m = mocker.fn(f); m.mockResolvedValue ??= (v) => m.mockImplementation(async () => v); return m; }, spyOn: (o, k, acc) => mocker.spyOn(o, k, acc), isMockFunction: (f) => mocker.isMockFunction(f), mocked: (x) => x, hoisted: (f) => f(),
  clearAllMocks: () => (mocker.clearAllMocks(), vi), resetAllMocks: () => (mocker.resetAllMocks(), vi), restoreAllMocks: () => (mocker.restoreAllMocks(), vi),
  useFakeTimers: (o = {}) => { clock?.uninstall(); const no = o.toFake ? { toFake: o.toFake } : { toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'clearImmediate', 'Date', ...(o.doNotFake ? [] : [])] }; clock = FakeTimers.install({ now: o.now ?? Date.now(), ...no, shouldAdvanceTime: !!o.shouldAdvanceTime, loopLimit: 10000 }); return vi; },
  useRealTimers: () => { clock?.uninstall(); clock = null; return vi; }, isFakeTimers: () => !!clock,
  advanceTimersByTime: plain('tick'), advanceTimersByTimeAsync: async (n) => { await clock.tickAsync(n); return vi; }, runAllTimers: plain('runAll'), runAllTimersAsync: async () => { await clock.runAllAsync(); return vi; },
  runOnlyPendingTimers: plain('runToLast'), runOnlyPendingTimersAsync: async () => { await clock.runToLastAsync(); return vi; }, advanceTimersToNextTimer: plain('next'), advanceTimersToNextTimerAsync: async () => { await clock.nextAsync(); return vi; }, runAllTicks: () => { clock?.runMicrotasks?.(); return vi; },
  getTimerCount: () => clock?.countTimers() ?? 0, clearAllTimers: () => { clock?.reset(); return vi; }, setSystemTime: (t) => { if (!clock) vi.useFakeTimers({ toFake: ['Date'] }); clock.setSystemTime(t); return vi; }, getRealSystemTime: () => Date.now(), getMockedSystemTime: () => (clock ? new Date() : null),
  stubGlobal: (k, v) => { stubs.push([k, Object.getOwnPropertyDescriptor(globalThis, k)]); Object.defineProperty(globalThis, k, { value: v, writable: true, configurable: true, enumerable: true }); return vi; },
  unstubAllGlobals: () => { for (const [k, d] of stubs.splice(0).reverse()) d ? Object.defineProperty(globalThis, k, d) : delete globalThis[k]; return vi; },
  stubEnv: (k, v) => { process.env[k] = v; return vi; }, unstubAllEnvs: () => vi, setConfig: () => {}, resetConfig: () => {}, setTimeout: () => vi, resetModules: () => { throw new Unsupported('resetModules'); },
  waitFor: async (f, o = {}) => { const end = performance.now() + (o.timeout ?? (typeof o === 'number' ? o : 1000)); for (;;) { try { const x = f(); return await x; } catch (e) { if (performance.now() > end) throw e; if (clock) await clock.tickAsync(o.interval ?? 50); await new Promise((r) => real.setTimeout(r, 5)); } } },
  waitUntil: async (f, o = {}) => { const end = performance.now() + (o.timeout ?? 1000); for (;;) { const x = await f(); if (x) return x; if (performance.now() > end) throw new Error('waitUntil timed out'); if (clock) await clock.tickAsync(o.interval ?? 50); await new Promise((r) => real.setTimeout(r, 5)); } },
};
for (const k of ['mock', 'doMock', 'unmock', 'doUnmock', 'importActual', 'importMock', 'requireActual', 'dynamicImportSettled', 'unstable_mockModule']) vi[k] = () => { throw new Unsupported(k); };
export { vi as jest, vi as vitest, vi as mock };
export default Object.assign((...a) => it(...a), it, { test: it, it, describe, before, after, beforeEach, afterEach });
export function globals() { Object.assign(globalThis, { describe, it, test: it, suite: describe, context: describe, specify: it, expect, beforeEach, afterEach, beforeAll, afterAll, before, after, vi, jest: vi }); }

// ---- running
const flat = (d, path, out, skip, only) => { for (const k of d.kids) { const p = path ? `${path} > ${k.name}` : k.name, s = skip || k.skip, o = only || k.only; if (k.test) out.push({ ...k, id: p, d, skip: s || !k.fn, only: o }); else flat(k, p, out, s, o); } return out; };
const waitAll = async (d) => { if (d.wait) await d.wait; for (const k of d.kids) if (k.kids) await waitAll(k); };
export async function listed(root) { await waitAll(root); const seen = new Map(), l = flat(root, '', [], false, false); for (const t of l) { const n = seen.get(t.id) ?? 0; seen.set(t.id, n + 1); if (n) t.id += ` #${n}`; } return l.filter((t) => !t.skip && (!state.only || t.only)); }
const chain = (d) => { const l = []; for (let x = d; x; x = x.up) l.unshift(x); return l; };
const within = (p, ms, what) => { let t; return Promise.race([p, new Promise((_, r) => { t = real.setTimeout(() => r(new Error(`${what} timed out after ${ms} ms`)), ms); })]).finally(() => real.clearTimeout(t)); };
const call = (f, ctx, doneStyle) => (doneStyle && f.length > 0 ? new Promise((res, rej) => { const done = (e) => (e ? rej(e) : res()); done.fail = rej; Promise.resolve(f.call(ctx, done)).catch(rej); }) : Promise.resolve(f.call(ctx, ctx)));
export function once(t, { ms = 5000, done = false } = {}) {
  const rec = { id: t.id, ok: false, trace: [], after: [], points: 0 };
  const ctx = { timeout() { return ctx; }, slow() { return ctx; }, retries() { return ctx; }, skip() { throw Object.assign(new Error('skipped'), { skipped: true }); }, expect, task: { name: t.name, id: t.id, meta: {} }, onTestFinished: (f) => rec.after.push(f), onTestFailed() {}, signal: new AbortController().signal, test: { title: t.name, fullTitle: () => t.id }, name: t.name, mock: vi, assert: undefined, diagnostic() {} };
  const go = async () => {
    const ds = chain(t.d), late = [];
    try {
      for (const d of ds) { if (!d.begun) { d.begun = true; for (const f of d.ba) { const x = await call(f, ctx, done); if (typeof x === 'function') d.aa.push(x); } } }
      for (const d of ds) for (const f of d.be) { const x = await call(f, ctx, done); if (typeof x === 'function') late.push(x); }
      for (const k in t.fx ?? {}) { const f = t.fx[k]; if (typeof f === 'function') { await new Promise((res, rej) => { let end; const p = f(ctx, async (v) => { ctx[k] = v; res(); await new Promise((r) => { end = r; late.push(async () => { r(); await p; }); }); }); p.catch(rej); }); } else ctx[k] = Array.isArray(f) && typeof f[1] === 'object' && f[1]?.auto ? f[0] : f; }
      base.setState?.({ assertionCalls: 0, expectedAssertionsNumber: null, isExpectingAssertions: false, suppressedErrors: [], currentTestName: t.id });
      await call(t.fn, ctx, done);
      if (!state.point) for (const { error } of base.extractExpectedAssertionsErrors?.() ?? []) throw error;
      rec.ok = !t.fails; if (t.fails) rec.err = 'was expected to fail';
    } catch (e) { if (e?.skipped) rec.skipped = true; rec.ok = !!t.fails || !!e?.skipped; if (!rec.ok) { rec.err = String(e?.message ?? e).replace(/\x1b\[[0-9;]*m/g, '').slice(0, 1200); rec.stack = String(e?.stack ?? '').split('\n').filter((l) => /^\s+at .*(\.mr|midair)/.test(l)).slice(0, 8).join('\n'); } }
    finally {
      for (const f of [...late, ...rec.after].reverse()) try { await f(ctx); } catch {}
      for (const d of [...ds].reverse()) for (const f of [...d.ae].reverse()) try { await call(f, ctx, done); } catch (e) { rec.cleanup = String(e?.message ?? e).slice(0, 200); }
    }
  };
  rec.run = () => { state.test = rec; return within(go(), ms, 'test').catch((e) => { rec.ok = !!t.fails; rec.err ??= e.message; rec.late = true; }).then(() => { state.test = null; return rec; }); };
  return rec;
}
export async function finish(root) { for (const f of root.aa.splice(0)) try { await within(Promise.resolve(f({})), 3000, 'afterAll'); } catch {} for (const k of root.kids) if (k.kids && k.begun) await finish(k); }
