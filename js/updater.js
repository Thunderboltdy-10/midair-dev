// Looks for a release, and gets everything that it needs and that the core accepts. It only prepares. When to switch is not its business.
import fs from 'node:fs'; import path from 'node:path';
import { Updater as Tuf, BaseFetcher } from 'tuf-js'; import { DownloadHTTPError } from 'tuf-js/dist/error.js';
import { unpack, readPlan } from './core.js'; import { examine } from './examine.js'; import { LOADER, needs, readRecord } from './release.js';
const WHY = [, 'another application', 'another channel', 'older than what runs', 'the number of this version with other contents', 'needs a newer installer', 'not for this system'];
class Fetcher extends BaseFetcher { constructor(get) { super(); this.get = get; } async fetch(url) { const r = await this.get(url, { redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(20000) }); if (!r.ok || !r.body) throw new DownloadHTTPError('midair: ' + url.slice(url.lastIndexOf('/') + 1), r.status); return r.body; } }

export class Updater {
  #o;
  /** @param {{core: import('./core.js').Core, store: import('./store.js').Store, dir: string, root: Uint8Array, url: string, channel: string, platform: string, fetch: typeof fetch, examine?: (given: any) => Promise<any>}} o `examine` does the long part somewhere else, so that nobody has to wait for it. */
  constructor(o) { this.#o = o; const d = this.meta = path.join(o.dir, 'metadata'); fs.mkdirSync(d, { recursive: true, mode: 0o700 }); if (!fs.existsSync(path.join(d, 'root.json'))) fs.writeFileSync(path.join(d, 'root.json'), o.root); }
  async #newest() {
    const { url, dir, fetch } = this.#o, t = new Tuf({ metadataDir: this.meta, metadataBaseUrl: url + '/metadata', targetDir: path.join(dir, 'metadata'), targetBaseUrl: url + '/targets', fetcher: new Fetcher(fetch), config: { fetchRetry: false, targetsMaxLength: 1e6 } });
    await t.refresh(); const info = await t.getTargetInfo('release'); if (!info || info.length > 1e6) throw new Error('midair: there is no release'); return fs.readFileSync(await t.downloadTarget(info, path.join(this.meta, 'release')));
  }
  async #get(f) { const { store, url, fetch } = this.#o; if (store.has(f)) return; if (f.size > 1 << 28) throw new Error('midair: too large'); store.put(f, await new Fetcher(fetch).downloadBytes(`${url}/objects/${f.digest}`, f.size)); }
  /** @param {ReturnType<typeof readRecord>} running @returns what can be offered to the coordinator, or why there is nothing. */
  async check(running) {
    const { core, store, channel, platform } = this.#o, bytes = await this.#newest(), r = readRecord(bytes), [n, why] = core.ask(8, [[running.app, channel, platform, LOADER, running.build, running.sequence], r.value]);
    if (n === 1) return { result: 'same' }; if (n === 3) return { result: 'rejected', why: WHY[why] };
    for (const f of needs(r, running.build)) await this.#get(f); const step = n === 2 ? null : r.steps.find((s) => s.base === running.build), plan = step && store.get(step.plan);
    const { app, build, reasons } = await (this.#o.examine ?? ((x) => examine(core, x)))({ map: store.get(r.map), from: step && store.get(running.map), plan }); if (build !== r.build || app !== r.app) return { result: 'rejected', why: 'the map is of another build' }; store.keep(bytes);
    if (!step) return { result: 'no way', record: r }; if (reasons.length) return { result: 'rejected', why: reasons[0].text + ': ' + reasons[0].part, reasons };
    return { result: 'ready', record: r, waits: readPlan(unpack(plan)).waits, patches: step.patches };
  }
}
