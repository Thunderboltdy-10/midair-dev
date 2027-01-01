// The shared core from JavaScript: its one way to write things down, and its one door. Every decision is made on the other side of that door.
const enc = new TextEncoder(), dec = new TextDecoder('utf-8', { fatal: true });

/** Something that is already written down. */
export class Packed { constructor(bytes) { this.bytes = bytes; } }
/** Numbers, texts (or bytes) and lists, as the core writes them (core/Midair/Data.lean). */
export function pack(v) {
  if (v instanceof Packed) return v.bytes;
  let out = new Uint8Array(1024), i = 0; const room = (n) => { if (i + n > out.length) { const more = new Uint8Array(Math.max(out.length * 2, i + n)); more.set(out.subarray(0, i)); out = more; } };
  const nat = (n) => { if (!Number.isSafeInteger(n) || n < 0) throw new RangeError('midair: not a number that can be written: ' + n); room(9); while (n >= 128) { out[i++] = n % 128 + 128; n = Math.floor(n / 128); } out[i++] = n; };
  const one = (x) => { room(2); if (typeof x === 'number') { out[i++] = 2; nat(x); } else if (typeof x === 'boolean') { out[i++] = 2; out[i++] = +x; } else if (Array.isArray(x)) { out[i++] = 0; for (const y of x) one(y); room(1); out[i++] = 1; }
    else if (x instanceof Packed) { room(x.bytes.length); out.set(x.bytes, i); i += x.bytes.length; } else { const b = typeof x === 'string' ? enc.encode(x) : x; if (!(b instanceof Uint8Array)) throw new TypeError('midair: cannot write ' + typeof x); out[i++] = 3; nat(b.length); room(b.length); out.set(b, i); i += b.length; } };
  one(v); return out.slice(0, i);
}
/** Reads what `pack` writes, and refuses everything else. Texts come back as strings, or as bytes where they are not text. With `first`, only that many things of the list that it is. */
export function unpack(b, first = 0) {
  let i = 0; const bad = () => { throw new Error('midair: cannot be read'); }, next = () => i < b.length ? b[i++] : bad();
  const nat = () => { let n = 0, k = 1; for (;;) { const c = next(); if (c < 128) { if (!c && k > 1) bad(); n += c * k; if (!Number.isSafeInteger(n)) bad(); return n; } n += (c - 128) * k; k *= 128; } };
  const open = [[]];
  while (i < b.length) { const t = next();
    if (first && open.length === 2 && open[1].length === first) return open[1]; if (t === 0) open.push([]); else if (t === 1) { if (open.length < 2) bad(); const l = open.pop(); open.at(-1).push(l); } else if (t === 2) open.at(-1).push(nat());
    else if (t === 3) { const n = nat(); if (i + n > b.length) bad(); const s = b.slice(i, i += n); let x; try { x = dec.decode(s); } catch { x = s; } open.at(-1).push(x); } else bad(); }
  return open.length === 1 && open[0].length === 1 ? open[0][0] : bad();
}

export const ORDER = ['stage', 'close', 'arm', 'switch', 'release', 'retire', 'abort'];
export const DEED = ['stage', 'convert', 'switch', 'retire', 'drop'];
export const REPORT = ['staged', 'drained', 'armed', 'switched', 'released', 'retired'];
export const PHASE = ['idle', 'staging', 'closing', 'arming', 'storing', 'unsure', 'switching', 'releasing', 'retiring'];
export const WHY = [, 'the plan leaves something out', 'the plan does not fit', 'kept in another form', 'means something else now', 'has missed what happened before', 'its work cannot be counted', 'known to others or filled in hidden ways', 'the start of the program changed', 'would need a variable that is not there', 'another application or other processes'];

/** One copy of the core. It holds at most one participant and one coordinator, and nothing else. */
export class Core {
  #x; #module;
  /** @param {WebAssembly.Module} module */
  constructor(module) { this.#module = module; this.#x = new WebAssembly.Instance(module, {}).exports; }
  another() { return new Core(this.#module); }
  /** How much memory it has. It never gives any back, so this shows whether it needs more and more. */
  get size() { return this.#x.memory.buffer.byteLength; }
  ask(op, v) {
    const b = pack(v), x = this.#x, at = x.midair_room(b.length) >>> 0; new Uint8Array(x.memory.buffer, at, b.length).set(b);
    const r = x.midair_ask(op, b.length) >>> 0, m = new DataView(x.memory.buffer), out = unpack(new Uint8Array(x.memory.buffer, r + 4, m.getUint32(r, true)));
    if (Array.isArray(out) && out[0] === 255) throw new Error(`midair: the core does not understand the ${out[1]}`); return out;
  }
  /** What a build tool found, as the map that is signed. */
  map(raw) { const r = this.ask(0, raw); if (!r[0]) throw new Error('midair: the map is not right at ' + r[1]); return r[1]; }
  /** @returns {{plan?: any, reasons?: {why: number, text: string, part: string}[]}} */
  plan(a, b) { const r = this.ask(1, [a, b]); return r[0] ? { plan: r[1] } : { reasons: why(r[1]) }; }
  check(a, b, plan) { const r = this.ask(2, [a, b, plan]); return r[0] ? [] : why(r[1]); }
  stand() { return this.ask(7, 0); }
}
const why = (l) => l.map(([w, part]) => ({ why: w, text: WHY[w], part }));
/** What a plan says is to be done. */
export const readPlan = (p) => ({ from: p[1], to: p[2], waits: p[6], swaps: p[7], runs: p[8], cells: p[9] });
