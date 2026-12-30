// What does being updatable cost? Same source, compiled plainly and by midair, then after an update.
import fs from 'node:fs'; import path from 'node:path'; import ts from 'typescript'; import { spawnSync } from 'node:child_process'; import { pathToFileURL } from 'node:url';
import { project } from '../test/kit.js';
const src = (v) => `
function mix(a: number, b: number) { return (a * 31 + b + ${v}) | 0; }
export function calls(n: number) { let x = 1; for (let i = 0; i < n; i++) x = mix(x, i); return x; }
class P { constructor(public x: number, public y: number) {} add(o: P) { return new P(this.x + o.x, this.y + o.y + ${v - v}); } }
export function objects(n: number) { let p = new P(0, 0); const q = new P(1, 2); for (let i = 0; i < n; i++) p = p.add(q); return p.x; }
function acc() { let t = 0; return (k: number) => { t += k + ${v - v}; return t; }; }
export function closures(n: number) { let s = 0; for (let i = 0; i < n; i++) { const f = acc(); f(i); s = (s + f(1)) | 0; } return s; }
export const held = acc();
export function heldCalls(n: number) { let s = 0; for (let i = 0; i < n; i++) s = held(1); return s; }
export function arrays(n: number) { let s = 0; const a = Array.from({ length: 100 }, (_, i) => i); for (let i = 0; i < n; i++) s = (s + a.map((x) => x * 2).filter((x) => x % 3 === 0).reduce((p, c) => p + c, 0)) | 0; return s; }
async function step(i: number) { await null; return i + ${v - v}; }
export async function asyncs(n: number) { let s = 0; for (let i = 0; i < n; i++) s = (s + await step(i)) | 0; return s; }
`;
const p = project({ 'src/main.ts': src(1) }); p.release(); p.release({ 'src/main.ts': src(2) });
fs.writeFileSync(path.join(p.dir, 'plain.mjs'), ts.transpileModule(src(1), { compilerOptions: { target: 10, module: 99, useDefineForClassFields: true } }).outputText);
const drv = path.join(p.dir, 'b.mjs');
fs.writeFileSync(drv, `const [mode, name] = process.argv.slice(2); const N = { calls: 3e7, objects: 1e7, closures: 3e6, heldCalls: 3e7, arrays: 1e5, asyncs: 5e5 }[name];
const m = await import(mode === 'plain' ? './plain.mjs' : './dist/src/main.js');
if (mode === 'updated') { const { $r } = await import('midair/runtime'); await $r.apply(await import('./releases/updates/1.0.0--2.0.0.mjs')); }
await m[name](N / 5); const r = []; for (let i = 0; i < 9; i++) { const t = performance.now(); await m[name](N); r.push((performance.now() - t) / N * 1e6); } r.sort((a, b) => a - b); console.log(r[4].toFixed(2)); process.exit(0);`);
console.log('ns per operation'.padEnd(18), 'plain'.padStart(9), 'midair'.padStart(9), 'updated'.padStart(9));
for (const n of ['calls', 'objects', 'closures', 'heldCalls', 'arrays', 'asyncs']) console.log(n.padEnd(18), ...['plain', 'midair', 'updated'].map((m) => { const r = spawnSync(process.execPath, [drv, m, n], { cwd: p.dir, env: { ...process.env, MIDAIR_OFF: '1' }, encoding: 'utf8' }); return (r.stdout.trim() || r.stderr.slice(0, 200)).padStart(9); }));
p.done();
