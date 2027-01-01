// The same as ../sha.js for a page, where the system only gives an answer later (FIPS 180-4). It is for records, which are small.
const K = [], H = []; for (let n = 2; K.length < 64; n++) { let prime = true; for (let d = 2; d * d <= n; d++) if (n % d === 0) prime = false; if (!prime) continue; const part = (x) => (x - Math.floor(x)) * 2 ** 32 | 0; if (H.length < 8) H.push(part(n ** (1 / 2))); K.push(part(n ** (1 / 3))); }
const turn = (x, n) => x >>> n | x << 32 - n;
/** @param {Uint8Array} b */
export function sha(b) {
  const n = b.length, m = new Uint8Array((n + 72 >> 6) << 6), v = new DataView(m.buffer), h = H.slice(), w = new Int32Array(64); m.set(b); m[n] = 128; v.setUint32(m.length - 8, Math.floor(n / 2 ** 29)); v.setUint32(m.length - 4, n << 3);
  for (let at = 0; at < m.length; at += 64) {
    for (let i = 0; i < 64; i++) w[i] = i < 16 ? v.getInt32(at + 4 * i) : w[i - 16] + (turn(w[i - 15], 7) ^ turn(w[i - 15], 18) ^ w[i - 15] >>> 3) + w[i - 7] + (turn(w[i - 2], 17) ^ turn(w[i - 2], 19) ^ w[i - 2] >>> 10);
    let [a, b, c, d, e, f, g, k] = h;
    for (let i = 0; i < 64; i++) { const x = k + (turn(e, 6) ^ turn(e, 11) ^ turn(e, 25)) + (e & f ^ ~e & g) + K[i] + w[i] | 0, y = (turn(a, 2) ^ turn(a, 13) ^ turn(a, 22)) + (a & b ^ a & c ^ b & c) | 0; k = g; g = f; f = e; e = d + x | 0; d = c; c = b; b = a; a = x + y | 0; }
    [a, b, c, d, e, f, g, k].forEach((x, i) => { h[i] = h[i] + x | 0; });
  }
  return h.map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('');
}
