// Holds the reader against LLVM's own tests: tens of thousands of programs with every kind of step, in every form, for every processor that
// LLVM knows. Each has to be read, get a map, and the map has to be proven. Then sizes and places of random data are compared with what
// LLVM works out itself, for many kinds of computer.
//   node factory/llvm.js [seed]      needs LLVM 18 (MIDAIR_LLVM: where its programs are) and proofs/Map.lean built by factory/proof.js
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const here = import.meta.dirname, dir = join(process.env.MIDAIR_WORK || join(here, 'work'), 'llvm'), bin = process.env.MIDAIR_LLVM || '/usr/lib/llvm-18/bin', reader = join(here, '../rust/target/release/midair-read'), V = '18.1.8';
mkdirSync(dir, { recursive: true }); const src = join(dir, `llvm-${V}.src`), forms = join(dir, 'forms');
if (!existsSync(src)) { const f = join(dir, 'src.tar.xz'); execFileSync('curl', ['-sSfL', '-o', f, `https://github.com/llvm/llvm-project/releases/download/llvmorg-${V}/llvm-${V}.src.tar.xz`]); const sum = execFileSync('sha256sum', [f], { encoding: 'utf8' }).split(' ')[0]; if (sum !== 'f68cf90f369bc7d0158ba70d860b0cb34dbc163d6ff0ebc6cfa5e515b9b2e28d') throw new Error(`not the LLVM that was expected: ${sum}`); execFileSync('tar', ['-xJf', f, '-C', dir, '--wildcards', '*/test/*.ll']); }
const run = (cmd, args, input) => new Promise(ok => { const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], timeout: 120000 }); let o = ''; p.stdout.on('data', d => o += d); p.stderr.on('data', d => o += d); p.on('close', (c, by) => ok({ code: c ?? -1, out: by ? `${o} ended by ${by}` : o })); p.on('error', e => ok({ code: -1, out: String(e) })); });
const each = async (l, f) => { let i = 0; await Promise.all(Array.from({ length: availableParallelism() }, async () => { while (i < l.length) await f(l[i++]); })); };

// LLVM reads each and writes it down again: that is the form that compilers give. What LLVM itself refuses is meant to be refused.
if (!existsSync(forms)) { const tmp = forms + '.new'; rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp); const l = readdirSync(src, { recursive: true }).filter(f => f.endsWith('.ll')); await each(l, async f => { const o = join(tmp, f.replaceAll('/', '_')); if ((await run(join(bin, 'opt'), ['-S', '-passes=', '-o', o, join(src, f)])).code) rmSync(o, { force: true }); }); execFileSync('mv', [tmp, forms]); }
const l = readdirSync(forms), bad = [], maps = join(dir, 'maps'); rmSync(maps, { force: true }); let n = 0;
// This one describes a structure of structures 26 deep, with 8 in each, to see whether a program ever ends. It would have more parts than there is memory.
const endless = l.filter(f => f.endsWith('_slow-ptrtoint.ll'));
await each(l.filter(f => !endless.includes(f)), async f => { const o = join(dir, `map.${n++ % 64}.${f.length}.${process.pid}.${n}`), r = await run(reader, ['cert', join(forms, f), o]); if (r.code || !r.out.includes(' 0 left out')) bad.push(`${f}: ${r.out.slice(0, 300)}`); else appendFileSync(maps, readFileSync(o)); rmSync(o, { force: true }); });
console.log(`llvm: ${l.length - endless.length - bad.length} of ${l.length - endless.length} of LLVM's test programs have a map`); for (const b of bad.slice(0, 20)) console.log('  ' + b);
const c = spawnSync(join(dir, '../mapcheck'), [maps], { encoding: 'utf8', maxBuffer: 1 << 28 }); console.log('llvm:' + c.stdout.trim().split('\n').at(-1).replace(/^.*?:/, ''));

let seed = +(process.argv[2] || 1); const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }, pick = a => a[Math.floor(rnd() * a.length)];
const one = ['i1', 'i8', 'i16', 'i24', 'i32', 'i48', 'i64', 'i96', 'i128', 'i256', 'half', 'bfloat', 'float', 'double', 'x86_fp80', 'fp128', 'ptr'], many = ['i1', 'i8', 'i16', 'i32', 'i64', 'float', 'double', 'ptr', 'half'];
const type = d => { const r = rnd(); if (!d || r < 0.6) return pick(one); if (r < 0.7) return `[${Math.floor(rnd() * 6)} x ${type(d - 1)}]`; if (r < 0.8) return `<${pick([1, 2, 3, 4, 5, 8, 16])} x ${pick(many)}>`; const f = Array.from({ length: Math.floor(rnd() * 6) }, () => type(d - 1)).join(', '); return r < 0.93 ? `{ ${f} }` : `<{ ${f} }>`; };
const lays = new Set(['']); for (const f of l) { const m = /^target datalayout = "(.*)"$/m.exec(readFileSync(join(forms, f), 'utf8')); if (m) lays.add(m[1]); }
let sizes = 0, wrong = []; await each([...lays], async lay => { const ts = Array.from({ length: 60 }, () => type(3)), f = join(dir, `sizes.${sizes}.${rnd()}.ll`), at = (k, t, w) => `define i64 @${k}() {\n  %a = getelementptr ${t}, ptr null, ${w}\n  %b = ptrtoint ptr %a to i64\n  ret i64 %b\n}\n`;
  writeFileSync(f, (lay && `target datalayout = "${lay}"\n`) + ts.map((t, i) => at('s' + i, t, 'i64 1') + at('a' + i, `{ i1, ${t} }`, 'i64 0, i32 1')).join('')); const said = await run(join(bin, 'opt'), ['-S', '-passes=instcombine', f]), ours = new Map((await run(reader, ['sizes', f])).out.trim().split('\n').map(x => x.split(' '))); rmSync(f);
  for (const m of said.out.matchAll(/define i64 @(\w+)\(\)[^\n]*\n  ret i64 (\S+)\n/g)) { sizes++; if (ours.get(m[1]) !== m[2]) wrong.push(`${lay} ${m[1]} ${ts[+m[1].slice(1)]}: ${m[2]}, not ${ours.get(m[1])}`); } });
console.log(`llvm: ${sizes - wrong.length} of ${sizes} sizes and places of data are what LLVM says, for ${lays.size} kinds of computer`); for (const w of wrong.slice(0, 10)) console.log('  ' + w);
process.exit(bad.length || c.status || wrong.length || !sizes ? 1 : 0);
