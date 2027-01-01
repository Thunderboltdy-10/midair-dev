// What a release is made of, for those who make one and for those who get one. Everything in it is found through its digest, and the one record that
// holds the digests is what is signed.
import { createHash } from 'node:crypto';
import { pack, unpack } from './core.js';
export const LOADER = 1;
export const sha = (b) => createHash('sha256').update(b).digest('hex');
/** A build is its files: which process each is for, what it is called, and what is in it. */
export const buildId = (app, files) => sha(pack([app, files.map(([role, name, digest]) => [role, name, digest])]));
const text = (x) => typeof x === 'string', num = (x) => typeof x === 'number', list = (f) => (x) => Array.isArray(x) && x.every(f), tuple = (...fs) => (x) => Array.isArray(x) && x.length === fs.length && fs.every((f, i) => f(x[i])), digest = (x) => text(x) && /^[0-9a-f]{64}$/.test(x);
const FORM = tuple((x) => x === 1, text, text, num, digest, num, list(text), list(digest), list(tuple(text, text, digest, num)), tuple(digest, num), list(tuple(digest, tuple(digest, num), list(tuple(text, digest, num)))));

export const write = (r) => pack([1, r.app, r.channel, r.sequence, r.build, r.loader, r.platforms, r.steps.map((s) => s.base), r.files.map((f) => [f.role, f.name, f.digest, f.size]), [r.map.digest, r.map.size], r.steps.map((s) => [s.base, [s.plan.digest, s.plan.size], s.patches.map((p) => [p.role, p.digest, p.size])])]);
/** Reads a record, and refuses everything that is not exactly one. */
export function readRecord(bytes) {
  const v = unpack(bytes); if (!FORM(v)) throw new Error('midair: this is not a release'); const at = ([digest, size]) => ({ digest, size });
  const r = { value: v, app: v[1], channel: v[2], sequence: v[3], build: v[4], loader: v[5], platforms: v[6], files: v[8].map(([role, name, digest, size]) => ({ role, name, digest, size })), map: at(v[9]), steps: v[10].map(([base, plan, patches]) => ({ base, plan: at(plan), patches: patches.map(([role, digest, size]) => ({ role, digest, size })) })) };
  if (r.build !== buildId(r.app, r.files.map((f) => [f.role, f.name, f.digest])) || v[7].join() !== r.steps.map((s) => s.base).join()) throw new Error('midair: the release does not fit its files');
  for (const f of r.files) if (!/^[\w-][\w.-]*(\/[\w-][\w.-]*)*$/.test(f.name)) throw new Error('midair: a file with a strange name'); return r;
}
/** What is needed to start it, and what is needed to get to it from a build. */
export const needs = (r, base) => { const s = r.steps.find((x) => x.base === base); return [...r.files, r.map, ...s ? [s.plan, ...s.patches] : []]; };
