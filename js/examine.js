// The part of a check that takes long in a large application: is the plan right for the two maps? It needs nothing but their bytes, so it can be done anywhere.
import { Packed, unpack } from './core.js';
/** @param {import('./core.js').Core} core @param {{map: Uint8Array, from: Uint8Array | null, plan: Uint8Array | null}} given `from` and `plan` only if there is a way. */
export function examine(core, { map, from, plan }) {
  const [, app, build] = unpack(map, 3); return { app, build, reasons: plan ? core.check(new Packed(from), new Packed(map), new Packed(plan)) : [] };
}
