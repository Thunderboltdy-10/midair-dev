// Looks for a release, and gets everything that it needs and that the core accepts. It only prepares. When to switch is not its business.
import fs from 'node:fs'; import path from 'node:path';
import { Updater as Tuf, BaseFetcher } from 'tuf-js'; import { DownloadHTTPError } from 'tuf-js/dist/error.js';
import { check } from './check.js'; import { examine } from './examine.js';
class Fetcher extends BaseFetcher { constructor(get) { super(); this.get = get; } async fetch(url) { const r = await this.get(url, { redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(20000) }); if (!r.ok || !r.body) throw new DownloadHTTPError('midair: ' + url.slice(url.lastIndexOf('/') + 1), r.status); return r.body; } }

export class Updater {
  #o;
  /** @param {{core: import('./core.js').Core, store: import('./store.js').Store, dir: string, root: Uint8Array, url: string, channel: string, platform: string, fetch: typeof fetch, examine?: (given: any) => Promise<any>}} o `examine` does the long part somewhere else, so that nobody has to wait for it. */
  constructor(o) { this.#o = o; const d = this.meta = path.join(o.dir, 'metadata'); fs.mkdirSync(d, { recursive: true, mode: 0o700 }); if (!fs.existsSync(path.join(d, 'root.json'))) fs.writeFileSync(path.join(d, 'root.json'), o.root); }
  async #newest() {
    const { url, dir, fetch } = this.#o, t = new Tuf({ metadataDir: this.meta, metadataBaseUrl: url + '/metadata', targetDir: path.join(dir, 'metadata'), targetBaseUrl: url + '/targets', fetcher: new Fetcher(fetch), config: { fetchRetry: false, targetsMaxLength: 1e6 } });
    await t.refresh(); const info = await t.getTargetInfo('release'); if (!info || info.length > 1e6) throw new Error('midair: there is no release'); return fs.readFileSync(await t.downloadTarget(info, path.join(this.meta, 'release')));
  }
  async #get(f) { const { store, url, fetch } = this.#o; if (!store.has(f)) { if (f.size > 1 << 28) throw new Error('midair: too large'); store.put(f, await new Fetcher(fetch).downloadBytes(`${url}/objects/${f.digest}`, f.size)); } return store.get(f); }
  /** @param {ReturnType<typeof import('./release.js').readRecord>} running @returns what can be offered to the coordinator, or why there is nothing. */
  async check(running) { const { core, store, channel, platform } = this.#o; return check(running, { core, channel, platform, bytes: await this.#newest(), get: (f) => this.#get(f), all: true, keep: (b) => store.keep(b), examine: this.#o.examine ?? (async (x) => examine(core, x)) }); }
}
