// Node host: finds updates, checks them, applies them, and makes sure the next start
// uses the new version too.
import fs from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { $r } from './core.js';
import { checkRelease, sha256 } from '../core/update.js';

export { $r, live } from './core.js';
/** Atomic write. Windows refuses a rename while another program is reading the target, so try again. */
function write(f, d) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const t = `${f}.${process.pid}.tmp`; fs.writeFileSync(t, d);
  for (let i = 0; ; i++) {
    try { fs.renameSync(t, f); return; } catch (e) {
      if (i >= 20 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) { fs.rmSync(t, { force: true }); throw e; }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1);
    }
  }
}

async function get(base, file, tag) {
  if (/^https?:/.test(base)) {
    const r = await fetch(new URL(file, base.endsWith('/') ? base : base + '/'), { headers: tag?.v ? { 'if-none-match': tag.v } : {}, signal: AbortSignal.timeout(30000) });
    if (r.status === 304) return null;
    if (!r.ok) throw new Error(`${file}: HTTP ${r.status}`);
    if (tag) tag.v = r.headers.get('etag');
    return Buffer.from(await r.arrayBuffer());
  }
  const root = base.startsWith('file:') ? fileURLToPath(base) : base, f = path.join(root, file);
  if (tag) { const s = await fs.promises.stat(f).catch(() => null); if (!s) return null; const v = `${s.mtimeMs}:${s.size}`; if (v === tag.v) return null; const b = await fs.promises.readFile(f); tag.v = v; return b; }
  return fs.promises.readFile(f);
}

export class Host {
  constructor(cfg, url) {
    this.cfg = cfg; this.tag = {}; this.index = null; this.failed = new Map(); this.checking = null;
    this.dist = path.dirname(fileURLToPath(url));
    // <project>/dist or <project>/.midair/versions/<v>
    const m = this.dist.match(/^(.*)[\\/]\.midair[\\/]versions[\\/][^\\/]+$/);
    this.home = path.join(m ? m[1] : path.resolve(this.dist, path.relative(cfg.out ?? 'dist', '.') || '..'), '.midair');
    this.base = cfg.updates && !/^(https?|file):/.test(cfg.updates) ? path.resolve(path.dirname(this.home), cfg.updates) : cfg.updates;
  }
  start() {
    if (!this.base) return;
    const tick = async () => { try { await this.check(); } catch (e) { $r.emit('error', { error: e }); } this.timer = setTimeout(tick, this.cfg.pollMs * (0.9 + Math.random() * 0.2)); this.timer.unref(); };
    this.timer = setTimeout(tick, Math.min(1000, this.cfg.pollMs)); this.timer.unref();
  }
  stop() { clearTimeout(this.timer); }
  /** Look for updates and apply every one we are missing, in order. */
  check(opts) { return this.checking ??= this.#check(opts).finally(() => { this.checking = null; }); }
  async #check(opts = {}) {
    const raw = await get(this.base, 'index.json', this.tag);
    if (raw) this.index = JSON.parse(raw);
    if (!this.index || this.index.latest === $r.version) return [];
    const done = [];
    for (;;) {
      const r = this.index.releases.find((x) => x.from === $r.version);
      if (!r || (this.failed.get(r.to) ?? 0) >= 3) break;
      if (r.app !== this.cfg.app) throw new Error(`midair: update is for app '${r.app}'`);
      if (this.cfg.publicKey && !checkRelease(r, this.cfg.publicKey)) throw new Error(`midair: ${r.to} is not signed by this app's author; ignored`);
      if (!r.live) {
        await this.stage(this.#best());
        if (this.told !== r.to) { this.told = r.to; $r.emit('restart-required', { from: $r.version, to: this.index.latest }); }
        break;
      }
      const body = await get(this.base, r.file);
      if (sha256(body) !== r.hash) throw new Error(`midair: ${r.file} is damaged; ignored`);
      const file = path.join(this.home, 'updates', `${r.hash.slice(0, 16)}.mjs`);
      if (!fs.existsSync(file) || sha256(fs.readFileSync(file)) !== r.hash) write(file, body);
      const mod = await import(pathToFileURL(file).href);
      if (mod.files) await this.stage(r, false); // new code starts a file of its own build, such as a worker
      try { done.push(await $r.apply(mod, { ...this.cfg.apply, ...opts })); }
      catch (e) { if (!e.fleet) this.failed.set(r.to, (this.failed.get(r.to) ?? 0) + 1); throw e; }
      await this.stage(r);
    }
    return done;
  }
  #best() { const r = this.index.releases.find((x) => x.to === this.index.latest); if (this.cfg.publicKey && !checkRelease(r, this.cfg.publicKey)) throw new Error(`midair: ${r.to} is not signed by this app's author; ignored`); return r; }
  /** Put the full build on disk so the next start is already up to date. */
  async stage(r, use = true) {
    const dir = path.join(this.home, 'versions', r.to), done = path.join(dir, '.complete');
    if (!fs.existsSync(done)) {
      const z = await get(this.base, r.build);
      if (sha256(z) !== r.buildHash) throw new Error(`midair: ${r.build} is damaged; ignored`);
      const { files } = JSON.parse(gunzipSync(z));
      // Several programs may share this folder: build privately, then move into place in one go.
      const tmp = `${dir}.${process.pid}.tmp`;
      for (const [f, t] of Object.entries(files)) { const p = path.resolve(tmp, f); if (!p.startsWith(tmp + path.sep)) throw new Error('midair: bad path in build'); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t); }
      if (!files['package.json']) fs.writeFileSync(path.join(tmp, 'package.json'), '{"type":"module"}');
      fs.writeFileSync(path.join(tmp, '.complete'), r.buildHash);
      try { fs.renameSync(tmp, dir); } catch (e) { fs.rmSync(tmp, { recursive: true, force: true }); if (!fs.existsSync(done)) throw e; }
    }
    if (use) write(path.join(this.home, 'current.json'), JSON.stringify({ version: r.to, dir: path.relative(this.home, dir), base: shipped(path.join(path.dirname(this.home), this.cfg.out ?? 'dist')) }));
  }
}

export let host = null;
export function boot(cfg, url) {
  if ($r.config) return;
  $r.config = cfg; $r.version = cfg.version;
  host = new Host(cfg, url); $r.home = (v) => pathToFileURL(path.join(host.home, 'versions', v) + path.sep);
  if (process.env.MIDAIR_OFF !== '1') { host.start(); $r.on((e) => { if (e.type === 'update-required' && e.side === 'new' && host.base) host.check().catch((error) => $r.emit('error', { error })); }); } // someone knows more than we do: do not wait for the next look
  if (cfg.fleet) import('../fleet/client.js').then((m) => m.join(host, cfg.fleet));
  if (process.env.MIDAIR_REHEARSAL && process.send) import('../rehearse-child.js');
}
const shipped = (dist) => { try { return JSON.parse(fs.readFileSync(path.join(dist, 'midair.version.json'), 'utf8')).version; } catch { return null; } };
/** Where to start from: the newest version this machine has fully received. If a different
 *  build has been deployed by hand since then, that one wins. */
export function current(project, out = 'dist') {
  try {
    const h = path.join(project, '.midair'), c = JSON.parse(fs.readFileSync(path.join(h, 'current.json'), 'utf8')), d = path.join(h, c.dir);
    if (fs.existsSync(path.join(d, '.complete')) && c.base === shipped(path.join(project, out))) return d;
  } catch {}
  return null;
}
