// A set of things that each have a number, `i`. Sets of them are put together all the time, and that is what this is fast at.
const count = (x) => { x -= x >>> 1 & 0x55555555; x = (x & 0x33333333) + (x >>> 2 & 0x33333333); return Math.imul(x + (x >>> 4) & 0x0f0f0f0f, 0x01010101) >>> 24; };
export class Bits {
  /** @param {any[]} all everything that has a number, in order @param {Iterable<any>} [from] */
  constructor(all, from) { this.pool = all; this.w = from instanceof Bits ? from.w.slice() : new Uint32Array(4); this.lasting = false; this.sup = null; if (from && !(from instanceof Bits)) for (const x of from) this.add(x); }
  has(x) { return (this.w[x.i >>> 5] & 1 << (x.i & 31)) !== 0; }
  #room(n) { if (n > this.w.length) { const w = new Uint32Array(Math.max(n, this.w.length * 2)); w.set(this.w); this.w = w; } }
  add(x) { this.#room((x.i >>> 5) + 1); this.w[x.i >>> 5] |= 1 << (x.i & 31); return this; }
  /** Adds all of another set, and says whether anything was new. */
  join(o) { const b = o.w; let n = b.length; while (n && !b[n - 1]) n--; this.#room(n); const a = this.w; let more = 0; for (let k = 0; k < n; k++) { more |= b[k] & ~a[k]; a[k] |= b[k]; } return more !== 0; }
  /** What is in this one and not in the other. */
  without(o) { const r = new Bits(this.pool, this); for (let k = Math.min(r.w.length, o.w.length); k--;) r.w[k] &= ~o.w[k]; return r; }
  get size() { let n = 0; for (const x of this.w) if (x) n += count(x); return n; }
  get empty() { for (const x of this.w) if (x) return false; return true; }
  /** In the order of the numbers. What is added meanwhile may or may not be seen. */
  *[Symbol.iterator]() { for (let k = 0; k < this.w.length; k++) for (let x = this.w[k]; x; x &= x - 1) yield this.pool[(k << 5) + 31 - Math.clz32(x & -x)]; }
  forEach(f) { for (const x of this) f(x); }
  values() { return this[Symbol.iterator](); }
}
