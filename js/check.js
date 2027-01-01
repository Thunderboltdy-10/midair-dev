// What happens between "there may be something new" and "this can be offered". It is the same wherever a program runs; how things are fetched and kept is given.
import { unpack, readPlan } from './core.js'; import { LOADER, needs, readRecord } from './release.js';
const WHY = [, 'another application', 'another channel', 'older than what runs', 'the number of this version with other contents', 'needs a newer installer', 'not for this system'];
/**
 * @param {ReturnType<typeof readRecord>} running
 * @param {{core: import('./core.js').Core, channel: string, platform: string, bytes: Uint8Array, get(f: {digest: string, size: number}): Promise<Uint8Array>, all: boolean, keep?(bytes: Uint8Array): void, examine(given: any): Promise<any>}} o
 *   `bytes` is the newest record, and its signature has been looked at. `get` gives back only bytes that were looked at. With `all`, everything that the next start needs is fetched too.
 * @returns what can be offered to the coordinator, or why there is nothing.
 */
export async function check(running, { core, channel, platform, bytes, get, all, keep, examine }) {
  const r = readRecord(bytes), [n, why] = core.ask(8, [[running.app, channel, platform, LOADER, running.build, running.sequence], r.value]);
  if (n === 1) return { result: 'same' }; if (n === 3) return { result: 'rejected', why: WHY[why] };
  const step = n === 2 ? undefined : r.steps.find((s) => s.base === running.build); if (!step && !all) return { result: 'no way', record: r };
  if (all) for (const f of needs(r, running.build)) await get(f); const plan = step ? await get(step.plan) : null;
  const { app, build, reasons } = await examine({ map: await get(r.map), from: step ? await get(running.map) : null, plan }); if (build !== r.build || app !== r.app) return { result: 'rejected', why: 'the map is of another build' }; keep?.(bytes);
  if (!step) return { result: 'no way', record: r }; if (reasons.length) return { result: 'rejected', why: reasons[0].text + ': ' + reasons[0].part, reasons };
  return { result: 'ready', record: r, waits: readPlan(unpack(plan)).waits, patches: step.patches };
}
