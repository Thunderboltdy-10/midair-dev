// The disk of one installation. Files are kept under their digest and looked at again each time they are used. Which version starts is written in two
// places in turn, so that the last decision is still there if the machine stops in the middle of the next.
import fs from 'node:fs'; import path from 'node:path';
import { pack, unpack } from './core.js'; import { readRecord, needs, sha } from './release.js';

/** What was decided cannot be read. Nobody guesses, and an older version is not started in silence. */
export class RecoveryNeeded extends Error {}

export class Store {
  #core; #dir; #first; #io;
  /** @param {import('./core.js').Core} core @param {string} dir belongs to this installation alone @param {string} first what came with the installer: `record` and `objects/`. Only read. */
  constructor(core, dir, first, io = fs) { this.#core = core; this.#dir = dir; this.#first = first; this.#io = io; for (const d of ['objects', 'builds']) fs.mkdirSync(path.join(dir, d), { recursive: true, mode: 0o700 }); }
  #whole(file, bytes) { // it is there completely, or not at all
    const io = this.#io, tmp = `${file}.${process.pid}.part`, fd = io.openSync(tmp, 'w', 0o600); try { io.writeSync(fd, bytes); io.fsyncSync(fd); } finally { io.closeSync(fd); } io.renameSync(tmp, file); this.#settle(path.dirname(file));
  }
  #settle(dir) { if (process.platform === 'win32') return; const fd = this.#io.openSync(dir, 'r'); try { this.#io.fsyncSync(fd); } finally { this.#io.closeSync(fd); } }
  has({ digest, size }) { try { this.get({ digest, size }); return true; } catch { return false; } }
  /** The bytes, after they were looked at. */
  get({ digest, size }) {
    for (const d of [path.join(this.#first, 'objects'), path.join(this.#dir, 'objects')]) { let b; try { const f = path.join(d, digest); if (fs.statSync(f).size !== size) continue; b = fs.readFileSync(f); } catch { continue; } if (sha(b) === digest) return b; }
    throw new Error('midair: a file is missing or was changed: ' + digest);
  }
  put({ digest, size }, bytes) { if (bytes.length !== size || sha(bytes) !== digest) throw new Error('midair: what was downloaded is not what was signed'); if (!this.has({ digest, size })) this.#whole(path.join(this.#dir, 'objects', digest), bytes); }
  keep(bytes) { const r = readRecord(bytes); for (const f of needs(r)) this.get(f); this.#whole(path.join(this.#dir, 'builds', r.build), bytes); return r; }
  get shipped() { return readRecord(fs.readFileSync(path.join(this.#first, 'record'))); }
  record(build) { const s = this.shipped; if (s.build === build) return s; const r = readRecord(fs.readFileSync(path.join(this.#dir, 'builds', build))); if (r.build !== build) throw new Error('midair: another build'); return r; }

  #slot(i) { try { const b = fs.readFileSync(path.join(this.#dir, 'decision' + i)), body = b.subarray(0, -32); if (b.length < 33 || sha(body) !== b.subarray(-32).toString('hex')) return [0, 0, '']; const [n, build] = unpack(body); return [1, n, build]; } catch { return [0, 0, '']; } }
  /** What was decided last, or null if this installation never decided anything. */
  decided() {
    const [place, d] = this.#core.ask(9, [this.#slot(0), this.#slot(1)]); if (d.length) return { place, count: d[0], build: d[1] };
    if ([0, 1].some((i) => fs.existsSync(path.join(this.#dir, 'decision' + i)) && fs.statSync(path.join(this.#dir, 'decision' + i)).size > 0) && fs.existsSync(path.join(this.#dir, 'began'))) throw new RecoveryNeeded('midair: what was decided cannot be read'); return null;
  }
  #writeSlot(i, count, build) { const io = this.#io, b = Buffer.from(pack([count, build])), fd = io.openSync(path.join(this.#dir, 'decision' + i), 'w', 0o600); try { io.writeSync(fd, Buffer.concat([b, Buffer.from(sha(b), 'hex')])); io.fsyncSync(fd); } finally { io.closeSync(fd); } this.#settle(this.#dir); }
  /** From here on this build is the one that starts. Everything it needs is there already. */
  decide(build) {
    const r = this.record(build); for (const f of needs(r)) this.get(f); const d = this.decided(), place = d?.place ?? 0, count = (d?.count ?? 0) + 1;
    this.#writeSlot(place, count, build); const now = this.decided(); if (now.build !== build) throw new Error('midair: the decision was not written'); if (!fs.existsSync(path.join(this.#dir, 'began'))) this.#whole(path.join(this.#dir, 'began'), Buffer.from('1')); return count;
  }
  /** Writes the last decision in the other place too. After that, one of them can be lost. */
  secure() { const d = this.decided(); if (d && [0, 1].some((i) => { const s = this.#slot(i); return !s[0] || s[1] !== d.count; })) this.#writeSlot(d.place, d.count, d.build); }
  /** There is no way to this one while the application runs. It is for the next time that somebody opens it. */
  later(build) { this.#whole(path.join(this.#dir, 'later'), Buffer.from(build)); }
  /** What starts now: what was decided, or what is newer and came with the installer or could not be reached while the application ran. */
  start() { const r = this.#chosen(), f = path.join(this.#dir, 'later'); let l = null; try { l = this.record(fs.readFileSync(f, 'utf8')); for (const x of needs(l)) this.get(x); } catch {} if (l && l.sequence > r.sequence) { this.decide(l.build); return l; } return r; }
  #chosen() { const s = this.shipped, d = this.decided(); if (!d) return s; const r = this.record(d.build); for (const f of needs(r)) this.get(f); return s.sequence > r.sequence ? s : r; }
  /** Deletes what none of these builds needs. */
  clean(builds) { const keep = new Set(), names = new Set(builds); for (const b of builds) try { for (const f of needs(this.record(b))) keep.add(f.digest); } catch {} for (const f of fs.readdirSync(path.join(this.#dir, 'objects'))) if (!keep.has(f)) fs.rmSync(path.join(this.#dir, 'objects', f)); for (const f of fs.readdirSync(path.join(this.#dir, 'builds'))) if (!names.has(f)) fs.rmSync(path.join(this.#dir, 'builds', f)); }
}
