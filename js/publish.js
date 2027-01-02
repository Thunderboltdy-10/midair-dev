// For the developer: makes a release out of what the build tools of the application wrote, finds the way to it from every earlier release, and signs it.
// The result is a folder with plain files that any web server can hand out.
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
import { Key, Metadata, MetaFile, Root, Signature, Snapshot, TargetFile, Targets, Timestamp } from '@tufjs/models';
import { builds } from '../languages/js/build.js'; import { describe } from './build/map.js'; import { images } from './build/image.js'; import { loadCore } from './load-node.js'; import { pack, unpack, readPlan } from './core.js'; import { buildId, LOADER, readRecord, sha, write } from './release.js';
const ROLES = ['root', 'targets', 'snapshot', 'timestamp'], days = (n) => new Date(Math.floor(Date.now() / 1000) * 1000 + n * 864e5).toISOString().replace('.000', '');

/** New keys, one for each purpose. They never leave this folder. */
export function createKeys(dir) { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); for (const r of ROLES) fs.writeFileSync(path.join(dir, r + '.pem'), crypto.generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600, flag: 'wx' }); }
const keyOf = (dir, role) => { const secret = crypto.createPrivateKey(fs.readFileSync(path.join(dir, role + '.pem'))), raw = crypto.createPublicKey(secret).export({ type: 'spki', format: 'der' }).subarray(-32).toString('hex'), body = { keytype: 'ed25519', scheme: 'ed25519', keyval: { public: raw } }, id = sha(JSON.stringify({ keytype: 'ed25519', keyval: { public: raw }, scheme: 'ed25519' })); return { secret, key: new Key({ keyID: id, keyType: body.keytype, scheme: body.scheme, keyVal: body.keyval }), id }; };
const sign = (meta, k) => { meta.sign((data) => new Signature({ keyID: k.id, sig: crypto.sign(null, data, k.secret).toString('hex') })); return Buffer.from(JSON.stringify(meta.toJSON())); };

/** What an application trusts from its installation on. */
export function createRoot(keys, { expires = 3650 } = {}) { const root = new Root({ version: 1, specVersion: '1.0.31', expires: days(expires), consistentSnapshot: true }); for (const r of ROLES) root.addKey(keyOf(keys, r).key, r); return sign(new Metadata(root), keyOf(keys, 'root')); }

/** Signs the newest record. The short-lived parts are signed anew each time, also when there is nothing new. */
export function signRepository(repo, keys, record, { expires = {} } = {}) {
  const dir = path.join(repo, 'metadata'), last = (r) => { const n = fs.readdirSync(dir).map((f) => f.match(/^(\d+)\.(\w+)\.json$/)).filter((m) => m?.[2] === r).map((m) => +m[1]); return Math.max(0, ...n); };
  fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync(path.join(repo, 'targets'), { recursive: true }); if (!fs.existsSync(path.join(dir, '1.root.json'))) fs.writeFileSync(path.join(dir, '1.root.json'), createRoot(keys));
  const version = last('targets') + 1, old = path.join(dir, 'timestamp.json'), tv = fs.existsSync(old) ? JSON.parse(fs.readFileSync(old, 'utf8')).signed.version + 1 : 1, put = (name, b) => fs.writeFileSync(path.join(dir, name), b);
  const digest = sha(record); fs.writeFileSync(path.join(repo, 'targets', digest + '.release'), record);
  put(`${version}.targets.json`, sign(new Metadata(new Targets({ version, specVersion: '1.0.31', expires: days(expires.targets ?? 365), targets: { release: new TargetFile({ path: 'release', length: record.length, hashes: { sha256: digest } }) } })), keyOf(keys, 'targets')));
  put(`${version}.snapshot.json`, sign(new Metadata(new Snapshot({ version, specVersion: '1.0.31', expires: days(expires.snapshot ?? 30), meta: { 'targets.json': new MetaFile({ version }) } })), keyOf(keys, 'snapshot')));
  put('timestamp.json.new', sign(new Metadata(new Timestamp({ version: tv, specVersion: '1.0.31', expires: days(expires.timestamp ?? 7), snapshotMeta: new MetaFile({ version }) })), keyOf(keys, 'timestamp'))); fs.renameSync(path.join(dir, 'timestamp.json.new'), old); // last, because it is what everybody looks at first
}

/**
 * Makes a release of a build in any language, and finds the way to it from every earlier release.
 * @param {{repo: string, work: string, app: string, channel?: string, platforms?: string[], files: {role: string, name: string, bytes: Uint8Array | string}[], raw: any, step: (plan: ReturnType<typeof readPlan>, old: {files: {role: string, name: string, bytes(): Buffer}[], names: Set<string>}) => {role: string, bytes: Uint8Array | string}[], keys?: string, expires?: any}} o
 *   `work` is a folder of the developer that remembers what was released. `raw` is what was found in the program, for the core to make a map of. `step` gives what is needed to get here from
 *   another build besides the files, and throws if the language cannot do what the plan says.
 */
export function releaseOf(o) {
  const core = loadCore(), channel = o.channel ?? 'stable', objects = path.join(o.repo, 'objects'), put = (b) => { b = Buffer.from(b); const digest = sha(b), f = path.join(objects, digest); if (!fs.existsSync(f)) fs.writeFileSync(f, b); return { digest, size: b.length }; };
  fs.mkdirSync(objects, { recursive: true }); fs.mkdirSync(o.work, { recursive: true });
  const files = o.files.map((f) => ({ role: f.role, name: f.name, ...put(f.bytes) })), build = buildId(o.app, files.map((f) => [f.role, f.name, f.digest])); o.raw[2] = build;
  const map = core.map(o.raw), before = fs.readdirSync(o.work).filter((f) => /^\d+\.release$/.test(f)).map((f) => parseInt(f)).sort((a, b) => a - b), sequence = (before.at(-1) ?? 0) + 1, steps = [], report = [];
  for (const n of before) {
    const old = readRecord(fs.readFileSync(path.join(o.work, n + '.release'))); if (old.build === build || steps.some((s) => s.base === old.build)) continue; const oldMap = unpack(fs.readFileSync(path.join(objects, old.map.digest))), r = core.plan(oldMap, map);
    if (r.reasons) { report.push({ from: n, reasons: r.reasons }); continue; } const p = readPlan(r.plan), names = new Set(oldMap[5].map((x) => x[0]));
    try { const patches = o.step(p, { names, files: old.files.map((f) => ({ ...f, bytes: () => fs.readFileSync(path.join(objects, f.digest)) })) }); steps.push({ base: old.build, plan: put(pack(r.plan)), patches: patches.map((x) => ({ role: x.role, ...put(x.bytes) })) }); report.push({ from: n, waits: p.waits }); } catch (e) { report.push({ from: n, reasons: [{ why: 0, text: e.message, part: '' }] }); }
  }
  const record = write({ app: o.app, channel, sequence, build, loader: LOADER, platforms: o.platforms ?? [], files, map: put(pack(map)), steps }); readRecord(record);
  fs.writeFileSync(path.join(o.work, sequence + '.release'), record); if (o.keys) signRepository(o.repo, o.keys, record, { expires: o.expires }); return { sequence, build, record, report };
}
/**
 * The same for JavaScript.
 * @param {{repo: string, work: string, app: string, channel?: string, platforms?: string[], code: {role: string, name: string, text: string}[], assets?: {role: string, name: string, bytes: Uint8Array}[], library?: {files: {name: string, bytes: Uint8Array}[], libraries: Map<string, Record<string, string>>}, keys?: string, expires?: any}} o
 *   `code` has one file for each process. `library` is what js/build/library.js gives back.
 */
export function release(o) {
  if (!o.library) { // the same way as for every other language
    const assets = o.assets ?? [], html = (role) => assets.filter((a) => a.role === role && /\.html?$/.test(a.name)).map((a) => Buffer.from(a.bytes).toString()).join('\n');
    const b = builds({ app: o.app, files: o.code.map((c) => ({ ...c, html: html(c.role) })), assets: assets.map((a) => ({ role: a.role, name: a.name, digest: sha(a.bytes) })), others: assets.filter((a) => /\.[cm]?js$/.test(a.name)).map((a) => a.name) });
    return releaseOf({ ...o, raw: b.raw, files: [...b.files, ...assets.map(({ role, name, bytes }) => ({ role, name, bytes }))], step: b.step });
  }
  const assets = [...o.library?.files.map((f) => ({ role: 'window', ...f })) ?? [], ...o.assets ?? []], sources = o.code.map((c) => ({ role: c.role, text: c.text, file: c.name, assets: Object.fromEntries(assets.filter((a) => a.role === c.role).map((a) => [a.name, sha(a.bytes)])) }));
  const d = describe(sources, { app: o.app, build: '', libraries: o.library?.libraries, strange: (o.assets ?? []).filter((a) => /\.[cm]?js$/.test(a.name)).map((a) => a.name) }), make = Object.fromEntries(o.code.map((c) => [c.role, images(d, c.role)]));
  return releaseOf({ ...o, raw: d.raw, files: [...o.code.map((c) => ({ role: c.role, name: c.name, bytes: make[c.role].image() })), ...assets.map(({ role, name, bytes }) => ({ role, name, bytes }))], step: (p, { names }) => o.code.map((c) => ({ role: c.role, bytes: make[c.role].patch(p.swaps, p.runs, names) })) });
}
/** What goes into the installer: the record, everything it names, and what is trusted. */
export function bundle(repo, record, keys, to) { const r = readRecord(record); fs.mkdirSync(path.join(to, 'objects'), { recursive: true }); fs.writeFileSync(path.join(to, 'record'), record); for (const f of [...r.files, r.map]) fs.copyFileSync(path.join(repo, 'objects', f.digest), path.join(to, 'objects', f.digest)); fs.copyFileSync(path.join(repo, 'metadata', '1.root.json'), path.join(to, 'root.json')); void keys; }
