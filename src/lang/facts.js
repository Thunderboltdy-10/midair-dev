// The facts of a program in any learned language (follow.js), worked out by a helper that runs next to the release:
// a release stays simple and synchronous, and a program that is too much to follow cannot take it down.
//
//   factsOf('javascript', [{ id, text }], { links: { id: { './b.js': 'b.js' } }, types, cache: dir })  →  { facts, heap, blind, paths, copies, sites, unknown, gaveUp }
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MessageChannel, Worker, isMainThread, parentPort, receiveMessageOnPort, workerData } from 'node:worker_threads';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const me = fileURLToPath(import.meta.url), here = path.dirname(me), stamps = new Map();
const stamp = (lang) => { if (!stamps.has(lang)) { const h = createHash('sha256'); for (const f of ['core.js', 'follow.js', 'types.js', 'read.js', 'facts.js', 'languages.js', `known/${lang}.json`]) h.update(fs.readFileSync(path.join(here, f))); stamps.set(lang, h.update(process.version).digest('hex')); } return createHash('sha256').update(stamps.get(lang)); };
/** What is found out about built-in functions holds for every project on this machine. */
const own = () => { const d = path.join(process.env.LOCALAPPDATA ?? process.env.XDG_CACHE_HOME ?? path.join(os.homedir(), '.cache'), 'midair'); fs.mkdirSync(d, { recursive: true }); return d; };
let helper = null;
/** Asks the helper and waits. It stays for the next question: starting it is what takes time. */
function ask(input) {
  if (!helper) { const { port1, port2 } = new MessageChannel(), bell = new Int32Array(new SharedArrayBuffer(4)), w = new Worker(me, { workerData: { midairFacts: 'watch', port: port2, bell }, transferList: [port2], execArgv: [] }); w.unref(); port1.unref(); helper = { port: port1, bell }; }
  const { port, bell } = helper; Atomics.store(bell, 0, 0); port.postMessage(input); Atomics.wait(bell, 0, 0); return receiveMessageOnPort(port).message;
}
export function factsOf(language, files, { links = {}, types = null, cache = null } = {}) {
  const input = JSON.stringify({ language, files, links, types, met: path.join(own(), 'met.json') }), key = stamp(language).update(input).digest('hex').slice(0, 24), kept = cache && path.join(cache, `facts-${language}.json`);
  if (cache) { fs.mkdirSync(cache, { recursive: true }); try { const was = JSON.parse(fs.readFileSync(kept, 'utf8')); if (was.key === key) return was.out; } catch { /* the first time */ } }
  const r = ask(input); if (r.bad) throw new Error(`could not follow the ${language} code: ${r.bad}`);
  const out = JSON.parse(r.out); if (cache) fs.writeFileSync(kept, JSON.stringify({ key, out })); return out;
}

async function answer(input) {
  const { language } = await import('./read.js'), { Follow } = await import('./follow.js'), { language: name, files, links, types, met } = JSON.parse(input);
  const R = await language(name); R.missing = new Map(); await R.grow(files.map((f) => f.text), met); const list = files.map((f) => ({ id: f.id, text: f.text, term: R.read(f.text), know: R.know, numbers: R.numbers(f.text) })); await R.meet(list.map((f) => f.term), { cache: met }); await R.wraps(list, met);
  const F = new Follow(list, { find: (from, at) => links[at]?.[from] ?? null, types }), facts = F.facts();
  return JSON.stringify({ facts, heap: F.heap, blind: F.blind, paths: F.paths, copies: Object.fromEntries(F.copies), sites: F.sites, unknown: [...R.missing].map(([k, m]) => ({ what: k.split(/[ (]/)[0], n: m.n, text: m.text })), gaveUp: F.full });
}
if (!isMainThread && workerData?.midairFacts) {
  const { midairFacts: role, port, bell } = workerData, short = (e) => ({ bad: String(e.stack ?? e).split('\n').slice(0, 6).join('\n') });
  if (role === 'work') parentPort.on('message', async (input) => { let r; try { r = { out: await answer(input) }; } catch (e) { r = short(e); } parentPort.postMessage(r); });
  else { // whoever asked stands still, so somebody else has to notice when the work fails for good, such as for want of memory
    let w = null, busy = false; const done = (r) => { if (!busy) return; busy = false; port.postMessage(r); Atomics.store(bell, 0, 1); Atomics.notify(bell, 0); };
    const start = () => { w = new Worker(me, { workerData: { midairFacts: 'work' }, resourceLimits: { maxOldGenerationSizeMb: 4096 }, execArgv: [] }); w.on('message', done); w.on('error', (e) => { w = null; done(short(e)); }); w.on('exit', (c) => { w = null; done({ bad: `the helper stopped (${c})` }); }); };
    port.on('message', (input) => { busy = true; if (!w) start(); w.postMessage(input); });
  }
}
