// Reads class files, as in chapter 4 of the Java Virtual Machine Specification. Only what is needed to follow a program.
import zlib from 'node:zlib'; import fs from 'node:fs'; import path from 'node:path';

const utf = (b) => { let s = ''; for (let i = 0; i < b.length;) { const c = b[i]; if (c < 128) { s += String.fromCharCode(c); i++; } else if ((c & 0xe0) === 0xc0) { s += String.fromCharCode((c & 31) << 6 | b[i + 1] & 63); i += 2; } else { s += String.fromCharCode((c & 15) << 12 | (b[i + 1] & 63) << 6 | b[i + 2] & 63); i += 3; } } return s; };
// How long each instruction is, by what follows its number: b one byte, s two bytes, c and d a constant by one or two bytes, l a place, v a variable.
const FORM = {}; const many = (from, to, f) => { for (let i = from; i <= to; i++) FORM[i] = f; }; many(0, 201, ''); FORM[16] = 'b'; FORM[17] = 's'; FORM[18] = 'c'; FORM[19] = FORM[20] = 'd'; many(21, 25, 'v'); many(54, 58, 'v'); FORM[132] = 'vb'; many(153, 168, 'l'); FORM[169] = 'v'; many(178, 184, 'd'); FORM[185] = 'dB0'; FORM[186] = 'd00'; FORM[187] = 'd'; FORM[188] = 'B'; FORM[189] = 'd'; FORM[192] = FORM[193] = 'd'; FORM[197] = 'dB'; FORM[198] = FORM[199] = 'l'; FORM[200] = FORM[201] = 'L';

export function readClass(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength); let at = 0; const u1 = () => v.getUint8(at++), u2 = () => { const x = v.getUint16(at); at += 2; return x; }, u4 = () => { const x = v.getUint32(at); at += 4; return x; };
  if (u4() !== 0xcafebabe) throw new Error('midair: not a class file'); const version = [u2(), u2()][1], pool = [null];
  for (let n = u2(), i = 1; i < n; i++) { const t = u1(); let x;
    if (t === 1) { const k = u2(); x = utf(b.subarray(at, at += k)); } else if (t === 3) { x = { int: v.getInt32(at) }; at += 4; } else if (t === 4) { x = { float: v.getFloat32(at) }; at += 4; } else if (t === 5) { x = { long: v.getBigInt64(at) }; at += 8; } else if (t === 6) { x = { double: v.getFloat64(at) }; at += 8; }
    else if (t === 7 || t === 8 || t === 16 || t === 19 || t === 20) x = { t, a: u2() }; else if (t === 15) x = { t, kind: u1(), a: u2() }; else x = { t, a: u2(), b: u2() };
    pool.push(x); if (t === 5 || t === 6) { pool.push(null); i++; } }
  /** A constant with everything that it refers to. */
  const get = (i) => { const c = pool[i]; if (c === null || typeof c !== 'object' || c.t === undefined) return c; switch (c.t) { case 7: return { class: pool[c.a] }; case 8: return { string: pool[c.a] }; case 16: return { type: pool[c.a] }; case 12: return { name: pool[c.a], desc: pool[c.b] }; case 9: case 10: case 11: return { owner: pool[pool[c.a].a], ...get(c.b), face: c.t === 11 }; case 15: return { handle: c.kind, ...get(c.a) }; case 17: case 18: return { boot: c.a, ...get(c.b), dynamic: c.t === 17 }; default: return { class: pool[c.a] }; } };
  const access = u2(), name = pool[pool[u2()].a], s = u2(), up = s ? pool[pool[s].a] : null, faces = Array.from({ length: u2() }, () => pool[pool[u2()].a]);
  const attributes = () => { const o = {}; for (let n = u2(); n--;) { const k = pool[u2()], l = u4(); o[k] = [at, l]; at += l; } return o; }, jump = (a, f) => { if (!a) return null; const was = at; at = a[0]; const r = f(a[1]); at = was; return r; };
  const members = () => Array.from({ length: u2() }, () => { const m = { access: u2(), name: pool[u2()], desc: pool[u2()] }, a = attributes(); m.constant = jump(a.ConstantValue, () => get(u2())); m.code = a.Code ? () => jump(a.Code, code) : null; return m; });
  const code = () => { const stack = u2(), locals = u2(), len = u4(), from = at, ins = [];
    while (at < from + len) { const pc = at - from, op = u1(), i = { pc, op, a: [] }; let f = FORM[op];
      if (op === 196) { i.op = u1(); i.a.push(u2()); if (i.op === 132) { i.a.push(v.getInt16(at)); at += 2; } ins.push(i); continue; }
      if (op === 170 || op === 171) { while ((at - from) % 4) at++; const other = pc + v.getInt32(at); at += 4; i.cases = []; if (op === 170) { const lo = v.getInt32(at), hi = v.getInt32(at + 4); at += 8; for (let k = lo; k <= hi; k++) { i.cases.push([k, pc + v.getInt32(at)]); at += 4; } } else for (let n = u4(); n--;) { i.cases.push([v.getInt32(at), pc + v.getInt32(at + 4)]); at += 8; } i.other = other; ins.push(i); continue; }
      if (f === undefined) throw new Error('midair: unknown instruction ' + op);
      for (const c of f) { if (c === 'b') { i.a.push(v.getInt8(at)); at++; } else if (c === 'B' || c === 'v') i.a.push(u1()); else if (c === '0') at++; else if (c === 's') { i.a.push(v.getInt16(at)); at += 2; } else if (c === 'c') i.a.push(get(u1())); else if (c === 'd') i.a.push(get(u2())); else if (c === 'l') { i.a.push(pc + v.getInt16(at)); at += 2; } else if (c === 'L') { i.a.push(pc + v.getInt32(at)); at += 4; } }
      ins.push(i); }
    const tries = Array.from({ length: u2() }, () => { const t = { from: u2(), to: u2(), at: u2() }, k = u2(); t.type = k ? pool[pool[k].a] : null; return t; }); return { stack, locals, ins, tries, len }; };
  const fields = members(), methods = members(), a = attributes();
  const boots = jump(a.BootstrapMethods, () => Array.from({ length: u2() }, () => ({ handle: get(u2()), args: Array.from({ length: u2() }, () => get(u2())) }))) ?? [], outer = jump(a.EnclosingMethod, () => { const c = pool[pool[u2()].a], m = u2(); return { class: c, ...m ? get(m) : {} }; });
  return { version, access, name, up, faces, fields, methods, boots, outer, source: jump(a.SourceFile, () => pool[u2()]) };
}

/** What is in an archive: each name, and a way to its bytes. */
export function unzip(z) {
  let e = z.length - 22; while (z.readUInt32LE(e) !== 0x06054b50) e--; const all = new Map();
  for (let n = z.readUInt16LE(e + 10), i = z.readUInt32LE(e + 16); n--;) {
    const nl = z.readUInt16LE(i + 28), name = z.toString('utf8', i + 46, i + 46 + nl), how = z.readUInt16LE(i + 10), size = z.readUInt32LE(i + 20), at = z.readUInt32LE(i + 42); i += 46 + nl + z.readUInt16LE(i + 30) + z.readUInt16LE(i + 32);
    if (!name.endsWith('/')) all.set(name, () => { const s = at + 30 + z.readUInt16LE(at + 26) + z.readUInt16LE(at + 28), d = z.subarray(s, s + size); return how ? zlib.inflateRawSync(d) : d; });
  }
  return all;
}
/** Classes by name, from directories and archives. Nothing is read before it is asked for. */
export function classpath(places) {
  const cut = (l) => l.filter((f) => f.endsWith('.class')).map((f) => f.slice(0, -6).replaceAll('\\', '/')), open = places.map((p) => {
    if (!fs.statSync(p).isDirectory()) { const z = unzip(fs.readFileSync(p)); return { get: (n) => z.get(n + '.class')?.() ?? null, names: () => cut([...z.keys()]) }; }
    return { get: (n) => { const f = path.join(p, n + '.class'); return fs.existsSync(f) ? fs.readFileSync(f) : null; }, names: () => cut(fs.readdirSync(p, { recursive: true })) };
  });
  return { get: (n) => { for (const o of open) { const b = o.get(n); if (b) return b; } return null; }, names: (i) => open[i].names() };
}
