// The first thing that runs in a page. It starts the code, looks for releases, and puts them in while the page stays open. Each open page is a program of its
// own: it has the version that it was opened with, and goes on from there.
import { Agent } from '../agent.js'; import { check } from '../check.js'; import { Coordinator } from '../coordinator.js'; import { Core } from '../core.js'; import { readRecord } from '../release.js'; import { digestOf, newest, read } from './trust.js';
const bytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)), signature = (digest) => 'sha256-' + btoa(String.fromCharCode(...digest.match(/../g).map((x) => parseInt(x, 16))));
/** The browser itself makes sure that it runs what was signed. */
const script = (src, digest) => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.integrity = signature(digest); s.crossOrigin = 'anonymous'; s.onload = () => ok(); s.onerror = () => no(new Error('midair: the code did not arrive')); document.head.append(s); s.remove(); });

/** @param {{record: string, root: string, url: string, core: string, work: string, code: string, channel: string, every: number}} o all files are named by where this page finds them */
export async function start(o) {
  const at = (x) => new URL(x, o.base).href, url = at(o.url), core = new Core(await WebAssembly.compile(await (await fetch(at(o.core))).arrayBuffer())); let running = readRecord(bytes(o.record)), next = null;
  // Everything that one says to the other is done in one go, in a turn of its own. So nothing else can happen between the old version and the new one.
  const todo = [], { port1, port2 } = new MessageChannel(); let soon = false; port1.onmessage = () => { soon = false; while (todo.length) todo.shift()(); }; const later = (f) => { todo.push(f); if (!soon) { soon = true; port2.postMessage(0); } };
  const told = [], note = (r) => { told.push(r); if (told.length > 50) told.shift(); dispatchEvent(new CustomEvent('midair', { detail: r })); }; // results, and nothing of what anybody does
  const coord = new Coordinator(core.another(), { version: running.build, send: (_, order) => later(() => agent.order(order)), store: () => ({ then: (ok) => later(() => ok(true)) }), look: async () => running.build, admit() {},
    result: ({ result, more }) => { note({ result, sequence: next?.record.sequence, more }); if (result === 'active' && next) running = next.record; if (result === 'complete') next = null; } });
  const agent = new Agent(core.another(), { me: 0, version: running.build, patient: false, tell: (r) => later(() => coord.report(0, r)), trouble: (why) => note({ result: 'trouble', why }), load: (v) => { const p = next?.record.build === v && next.patches.find((p) => p.role === 'window'); return p ? script(`${url}/objects/${p.digest}.js`, p.digest) : Promise.reject(new Error('midair: there is no such version')); }, hold: () => { throw new Error('midair: this cannot wait'); } }).install(); coord.join(0);
  const get = async ({ digest, size }) => { const b = await read(`${url}/objects/${digest}`, size); if (!b || b.length !== size || await digestOf(b) !== digest) throw new Error('midair: what was downloaded is not what was signed'); return b; };
  const examine = (given) => new Promise((ok, no) => { const w = new Worker(at(o.work), { type: 'module' }); w.onmessage = (e) => { w.terminate(); ok(e.data); }; w.onerror = (e) => { w.terminate(); no(new Error(e.message ?? 'midair: the release could not be examined')); }; w.postMessage({ core: at(o.core), given }); });
  const key = 'midair:' + url, seen = (() => { try { return JSON.parse(localStorage.getItem(key)) ?? {}; } catch { return {}; } })(), keep = () => { try { localStorage.setItem(key, JSON.stringify(seen)); } catch { /* then it only knows what this page has seen */ } };
  let last = 0, busy = false, refused = 0; const look = async () => {
    if (busy || next) return; busy = true; last = Date.now();
    try { const bytes = await newest({ root: o.root, url, seen }); keep(); const r = await check(running, { core, channel: o.channel, platform: 'web', bytes, get, all: false, examine }); if (r.result === 'ready') { next = r; note({ result: 'prepared', sequence: r.record.sequence }); later(() => coord.offer(r.record.build, r.waits)); } else if (r.result === 'no way') { if (refused !== r.record.sequence) note({ result: 'for the next start', sequence: refused = r.record.sequence }); } else if (r.result === 'rejected') note(r); } catch (e) { note({ result: 'no answer', why: String(e.message).slice(0, 200) }); } finally { busy = false; }
  };
  globalThis.midair = Object.freeze({ get sequence() { return running.sequence; }, get results() { return [...told]; } });
  const round = () => setTimeout(() => { look().finally(round); }, o.every * (0.75 + Math.random() / 2)); document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - last > o.every) look(); });
  await import(at(o.code)); note({ result: 'started', sequence: running.sequence }); round();
}
