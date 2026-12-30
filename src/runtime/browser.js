// Browser host. Same job as node.js: find, check, apply. The page's next load gets the new
// build from the web server as usual, so there is nothing to store.
import { $r, live } from './core.js';
export { $r, live } from './core.js';
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const signedText = (r) => JSON.stringify(['midair-1', r.app, r.from, r.to, r.live, r.file, r.hash, r.build ?? null, r.buildHash ?? null]);
const packages = $r.packages; for (const n of ['midair', 'midair/runtime']) packages.set(n, { $r, live, default: live });
/** Bundled apps: hand over packages updates may use, e.g. provide({ react: React }). */
export function provide(list) { for (const k in list) packages.set(k, list[k]); }
async function signed(r, key) {
  const b = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const k = await crypto.subtle.importKey('spki', b(key), { name: 'Ed25519' }, false, ['verify']);
  return crypto.subtle.verify({ name: 'Ed25519' }, k, b(r.sig ?? ''), new TextEncoder().encode(signedText(r)));
}
let checking = null;
export function check() { return checking ??= look().finally(() => { checking = null; }); }
async function look() {
  const cfg = $r.config, base = new URL(cfg.updates.endsWith('/') ? cfg.updates : cfg.updates + '/', location.href);
  const ix = await (await fetch(new URL('index.json', base), { cache: 'no-cache' })).json();
  for (;;) {
    const r = ix.releases.find((x) => x.from === $r.version); if (!r) return;
    if (r.app !== cfg.app) throw new Error('midair: update is for another app');
    if (cfg.publicKey && !(await signed(r, cfg.publicKey))) throw new Error(`midair: ${r.to} is not signed by this app's author; ignored`);
    if (!r.live) { $r.emit('restart-required', { from: $r.version, to: ix.latest }); return; }
    const body = await (await fetch(new URL(r.file, base))).arrayBuffer();
    if (hex(await crypto.subtle.digest('SHA-256', body)) !== r.hash) throw new Error(`midair: ${r.file} is damaged; ignored`);
    const url = URL.createObjectURL(new Blob([body], { type: 'text/javascript' }));
    try { const m = await import(/* @vite-ignore */ /* webpackIgnore: true */ /* turbopackIgnore: true */ url); await $r.apply(m, { imp: async (s) => (m.packed ? m.imp(s) : packages.get(s) ?? import(/* @vite-ignore */ /* webpackIgnore: true */ /* turbopackIgnore: true */ s)) }); } finally { URL.revokeObjectURL(url); }
  }
}
export function boot(cfg, url) {
  if ($r.config) return; $r.config = cfg; $r.version = cfg.version; $r.order.push(cfg.version);
  if (url && new URL('.', url).pathname.endsWith(`/${cfg.version}/`)) $r.home = (v) => new URL(`../${v}/`, url); // every version keeps its own folder
  if (globalThis.dispatchEvent && globalThis.CustomEvent) $r.on((detail) => { if (detail.type !== 'drained') dispatchEvent(new CustomEvent('midair', { detail })); }); // for code that does not import anything of ours
  if (!cfg.updates) return;
  const tick = async () => { try { await check(); } catch (e) { $r.emit('error', { error: e }); } setTimeout(tick, cfg.pollMs * (0.9 + Math.random() * 0.2)); };
  setTimeout(tick, Math.min(1000, cfg.pollMs));
  $r.on((e) => { if (e.type === 'update-required' && e.side === 'new') check().catch((error) => $r.emit('error', { error })); });
}
