// Finds the newest release that the developer has signed, as The Update Framework says (https://theupdateframework.github.io/specification, 5.3 to 5.7), in
// what a browser brings along. Only the parts that are used: no delegations, and keys for Ed25519.
import { verifyAsync } from '@noble/ed25519';
const MAX = { root: 512e3, timestamp: 16e3, snapshot: 2e6, targets: 5e6 }, dec = new TextDecoder('utf-8', { fatal: true }), enc = new TextEncoder(), no = (why) => { throw new Error('midair: ' + why); };
const hex = (s) => typeof s === 'string' && /^([0-9a-f]{2})+$/.test(s) ? Uint8Array.from(s.match(/../g), (x) => parseInt(x, 16)) : no('this is no signature'), own = (o, k) => o !== null && typeof o === 'object' && Object.hasOwn(o, k) ? o[k] : undefined, whole = (n) => Number.isSafeInteger(n) && n > 0 ? n : no('this is no version');
/** The bytes that are signed: names in order, and nothing between them (OLPC Canonical JSON). */
export const canonical = (v) => v === null || typeof v === 'boolean' ? String(v) : typeof v === 'number' ? Number.isSafeInteger(v) ? String(v) : no('a number that cannot be signed') : typeof v === 'string' ? '"' + v.replace(/[\\"]/g, '\\$&') + '"' : Array.isArray(v) ? '[' + v.map(canonical).join() + ']' : '{' + Object.keys(v).sort().map((k) => canonical(k) + ':' + canonical(v[k])).join() + '}';
/** At most this much is read, however much there is. */
export async function read(url, max, get = fetch) { const r = await get(url, { redirect: 'error', cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(20000) }); if (r.status === 404 || r.status === 403) return null; if (!r.ok || !r.body) no('no answer'); const parts = [], from = r.body.getReader(); let n = 0; for (;;) { const { done, value } = await from.read(); if (done) break; if ((n += value.length) > max) { from.cancel(); no('too large'); } parts.push(value); } const all = new Uint8Array(n); let at = 0; for (const p of parts) { all.set(p, at); at += p.length; } return all; }
export const digestOf = async (b) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', b)), (x) => x.toString(16).padStart(2, '0')).join('');

/** Browsers that are a few years old do not know these keys, and then it is done here. */
export async function verify(key, sig, bytes, subtle = crypto.subtle) {
  let k; try { k = await subtle.importKey('raw', key, 'Ed25519', false, ['verify']); } catch (e) { if (e.name !== 'NotSupportedError') throw e; return verifyAsync(sig, bytes, key, { zip215: false }); }
  return subtle.verify('Ed25519', k, sig, bytes);
}
/** Is it signed by enough of those who may? */
async function signed(text, type, root) {
  const meta = JSON.parse(text), { signed: s, signatures } = meta, role = own(own(root, 'roles'), type); if (own(s, '_type') !== type || !/^1\./.test(s.spec_version) || !Array.isArray(signatures) || !role) no('this is not ' + type);
  const bytes = enc.encode(canonical(s)), good = new Set(), need = whole(role.threshold), seen = new Set();
  for (const { keyid, sig } of signatures) { const k = role.keyids.includes(keyid) ? own(root.keys, keyid) : undefined; if (!k || seen.has(keyid) || k.keytype !== 'ed25519' || k.scheme !== 'ed25519') continue; seen.add(keyid); const pub = k.keyval.public; if (sig && await verify(hex(pub), hex(sig), bytes)) good.add(pub); }
  if (good.size < need) no(type + ' is not signed'); whole(s.version); return s;
}
const fresh = (s, now) => { const t = Date.parse(s.expires); if (!(t > now)) no(s._type + ' is too old'); return s; };
/** What one part says about the next. */
const fits = async (bytes, m) => { if (m.length !== undefined && bytes.length > m.length) no('too large'); if (m.hashes && own(m.hashes, 'sha256') !== await digestOf(bytes)) no('something else than what was signed'); };

/**
 * @param {{root: string, url: string, seen: Record<string, any>, get?: typeof fetch, now?: number}} o `root` is what is trusted from the beginning. `seen` is what this was told the last time, so that
 *   nobody can go back. It is changed in place.
 * @returns {Promise<Uint8Array>} the record of the newest release
 */
export async function newest({ root: first, url, seen, get, now = Date.now() }) {
  const at = (name, max) => read(`${url}/metadata/${name}`, max, get), must = (b) => b ?? no('something is missing'); let root = JSON.parse(first).signed; root = await signed(first, 'root', root);
  // How many there are is not signed. Whoever lies about it could as well not hand them out. Asking for one that is not there would leave a complaint in the console of the browser each time.
  const hint = await at('roots', 20), last = hint ? parseInt(dec.decode(hint)) : Infinity;
  while (root.version < last) { const b = await at(`${root.version + 1}.root.json`, MAX.root); if (!b) break; const text = dec.decode(b), next = await signed(text, 'root', root); await signed(text, 'root', next); if (next.version !== root.version + 1) no('another root'); root = next; }
  fresh(root, now); if ((seen.root ?? 0) > root.version) no('an older root'); const keys = canonical([root.roles.timestamp, root.roles.snapshot]); if (seen.keys !== keys) { delete seen.timestamp; delete seen.snapshot; delete seen.targets; } seen.root = root.version; seen.keys = keys;
  const t = await signed(dec.decode(must(await at('timestamp.json', MAX.timestamp))), 'timestamp', root), sm = own(t.meta, 'snapshot.json'); if (t.version < (seen.timestamp ?? 0) || whole(sm?.version) < (seen.snapshot ?? 0)) no('an older release'); fresh(t, now); seen.timestamp = t.version;
  const sb = must(await at(`${sm.version}.snapshot.json`, sm.length ?? MAX.snapshot)); await fits(sb, sm); const s = await signed(dec.decode(sb), 'snapshot', root), tm = own(s.meta, 'targets.json'); if (s.version !== sm.version || whole(tm?.version) < (seen.targets ?? 0)) no('an older release'); fresh(s, now); seen.snapshot = s.version;
  const tb = must(await at(`${tm.version}.targets.json`, tm.length ?? MAX.targets)); await fits(tb, tm); const l = await signed(dec.decode(tb), 'targets', root); if (l.version !== tm.version) no('another list'); fresh(l, now); seen.targets = l.version;
  const f = own(l.targets, 'release'), digest = own(f?.hashes, 'sha256'); if (!f || !/^[0-9a-f]{64}$/.test(digest) || !(f.length <= 1e6)) no('there is no release'); const b = must(await read(`${url}/targets/${digest}.release`, f.length, get)); if (b.length !== f.length || await digestOf(b) !== digest) no('something else than what was signed'); return b;
}
