// The first thing that runs in a page. It starts the code, looks for releases, and puts them in while the page stays open. Each open page is a program of its
// own: it has the version that it was opened with, and goes on from there.
import { alone } from '../alone.js'; import { check } from '../check.js'; import { Core } from '../core.js'; import { readRecord } from '../release.js'; import { digestOf, newest, read } from './trust.js';
const bytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)), signature = (digest) => 'sha256-' + btoa(String.fromCharCode(...digest.match(/../g).map((x) => parseInt(x, 16))));
/** The browser itself makes sure that it runs what was signed. */
const script = (src, digest) => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.integrity = signature(digest); s.crossOrigin = 'anonymous'; s.onload = () => ok(); s.onerror = () => no(new Error('midair: the code did not arrive')); document.head.append(s); s.remove(); });

/** @param {{record: string, root: string, url: string, core: string, work: string, code: string, channel: string, every: number}} o all files are named by where this page finds them */
export async function start(o) {
  const at = (x) => new URL(x, o.base).href, url = at(o.url), core = new Core(await WebAssembly.compile(await (await fetch(at(o.core))).arrayBuffer())), running = readRecord(bytes(o.record));
  const { port1, port2 } = new MessageChannel(), turns = []; port1.onmessage = () => turns.shift()();
  const told = [], note = (r) => { told.push(r); if (told.length > 50) told.shift(); dispatchEvent(new CustomEvent('midair', { detail: r })); }; // results, and nothing of what anybody does
  const get = async ({ digest, size }) => { const b = await read(`${url}/objects/${digest}`, size); if (!b || b.length !== size || await digestOf(b) !== digest) throw new Error('midair: what was downloaded is not what was signed'); return b; };
  const examine = (given) => new Promise((ok, no) => { const w = new Worker(at(o.work), { type: 'module' }); w.onmessage = (e) => { w.terminate(); ok(e.data); }; w.onerror = (e) => { w.terminate(); no(new Error(e.message ?? 'midair: the release could not be examined')); }; w.postMessage({ core: at(o.core), given }); });
  const key = 'midair:' + url, seen = (() => { try { return JSON.parse(localStorage.getItem(key)) ?? {}; } catch { return {}; } })(), keep = () => { try { localStorage.setItem(key, JSON.stringify(seen)); } catch { /* then it only knows what this page has seen */ } };
  const program = alone({ core, running, role: 'window', every: o.every, note, turn: (f) => { turns.push(f); port2.postMessage(0); }, load: (p) => script(`${url}/objects/${p.digest}.js`, p.digest),
    find: async (running) => { const bytes = await newest({ root: o.root, url, seen }); keep(); return check(running, { core, channel: o.channel, platform: 'web', bytes, get, all: false, examine }); } });
  globalThis.midair = Object.freeze({ get sequence() { return program.running.sequence; }, get results() { return [...told]; } });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) program.wake(); }); await import(at(o.code)); program.start();
}
