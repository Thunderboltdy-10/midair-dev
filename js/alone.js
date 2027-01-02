// A program that is one process and decides for itself: an open page, or a server. What runs, what decides and what looks for releases are all in it.
import { Agent } from './agent.js'; import { Coordinator } from './coordinator.js';
/**
 * @param {{core: import('./core.js').Core, running: ReturnType<typeof import('./release.js').readRecord>, role: string, turn(f: () => void): void, load(patch: {digest: string, size: number}): Promise<void>, decide?(record: any): void, done?(record: any): void, note(what: any): void, every: number,
 *   find(running: any): Promise<any>, missed?(record: any): void}} o
 *   `turn` runs something in a turn of its own, in which nothing else happens. `load` runs code that was looked at. `decide` writes down that this is the version from now on.
 */
export function alone(o) {
  let running = o.running, next = null, soon = false, last = 0, busy = false, refused = 0, timer; const { core, note } = o, todo = [];
  // Everything that one says to the other is done in one go, in a turn of its own. So nothing else can happen between the old version and the new one.
  const later = (f) => { todo.push(f); if (!soon) { soon = true; o.turn(() => { soon = false; while (todo.length) todo.shift()(); }); } };
  const coord = new Coordinator(core.another(), { version: running.build, send: (_, order) => later(() => agent.order(order)), look: async () => running.build, admit() {},
    store: () => ({ then: (ok) => later(() => { let done = false; try { o.decide?.(next.record); done = true; } catch (e) { note({ result: 'not written', why: String(e.message) }); } ok(done); }) }),
    result: ({ result, more }) => { note({ result, sequence: next?.record.sequence, more }); if (result === 'active' && next) running = next.record; if (result === 'complete') { next = null; o.done?.(running); } } });
  const agent = new Agent(core.another(), { me: 0, version: running.build, patient: false, tell: (r) => later(() => coord.report(0, r)), trouble: (why) => note({ result: 'trouble', why: String(why).slice(0, 300) }), load: (v) => { const p = next?.record.build === v && next.patches.find((p) => p.role === o.role); return p ? o.load(p) : Promise.reject(new Error('midair: there is no such version')); }, hold: () => { throw new Error('midair: this cannot wait'); } }).install(); coord.join(0);
  const look = async () => {
    if (busy || next) return; busy = true; last = Date.now();
    try { const r = await o.find(running); if (r.result === 'ready') { next = r; note({ result: 'prepared', sequence: r.record.sequence }); later(() => coord.offer(r.record.build, r.waits)); } else if (r.result === 'no way') { if (refused !== r.record.sequence) note({ result: 'for the next start', sequence: refused = r.record.sequence }); o.missed?.(r.record); } else if (r.result === 'rejected') note(r); } catch (e) { note({ result: 'no answer', why: String(e.message).slice(0, 200) }); } finally { busy = false; }
  };
  const round = () => { timer = setTimeout(() => { look().finally(round); }, o.every * (0.75 + Math.random() / 2)); timer.unref?.(); };
  return { get running() { return running; }, start() { note({ result: 'started', sequence: running.sequence }); round(); }, /** Looks now, if that was not done for a while. */ wake() { if (Date.now() - last > o.every) look(); } };
}
