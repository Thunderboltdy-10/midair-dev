// Runs small pieces of code in the real language and says what happened: the value, every variable afterwards, and what was called in which order.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Fn, Kind, Later, Machine, odd } from './core.js';

const here = path.join(path.dirname(fileURLToPath(import.meta.url)), 'labs');
export class Lab {
  /** `keep`: a file that remembers every experiment, so that none is ever run twice with the same lab. */
  constructor(lang, keep) { this.lang = lang; this.memo = new Map(); if (keep) { const [cmd, args] = lang.run; this.stamp = createHash('sha1').update(cmd + args.map((a) => (fs.existsSync(path.join(here, a)) ? fs.readFileSync(path.join(here, a)) : a)).join()).digest('hex'); this.keep = keep; try { const o = JSON.parse(fs.readFileSync(keep, 'utf8')); if (o.stamp === this.stamp) this.memo = new Map(o.memo); } catch { /* nothing kept yet */ } } this.ran = 0; this.took = 0; this.queue = []; }
  save() { if (this.keep) fs.writeFileSync(this.keep, JSON.stringify({ stamp: this.stamp, memo: [...this.memo].map(([k, { vague, ...v }]) => [k, v]) })); }
  /** Answers come one line at a time. When a piece hangs or crashes the language, the rest carries on without it. */
  one(list) { return new Promise((res, rej) => {
    const [cmd, args] = this.lang.run, c = spawn(cmd, args, { cwd: here, env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, PYTHONIOENCODING: 'utf8', ...this.lang.env } }), out = []; let o = '', e = '', t; const alive = (ms) => { clearTimeout(t); t = setTimeout(() => c.kill(), ms); }; alive(15000);
    c.stdout.setEncoding('utf8').on('data', (d) => { const l = (o + d).split('\n'); o = l.pop(); for (const x of l) if (x.trim()) out.push(JSON.parse(x)); alive(2000); }); c.stderr.on('data', (d) => (e += d)); c.on('error', rej); c.on('close', () => { clearTimeout(t); if (e && !out.length) this.bad = e.slice(0, 400); res(out); }); c.stdin.on('error', () => {}); c.stdin.end(JSON.stringify(list));
  }); }
  async some(list) { const out = []; while (out.length < list.length) { out.push(...await this.one(list.slice(out.length))); if (out.length < list.length) { if (process.env.LAB) console.error('stopped at', list[out.length], this.bad ?? ''); out.push({ err: 'crash' }); } } return out; }
  /** Everything asked for at about the same time goes to the language in one go: starting it is what takes time. */
  run(list) { return new Promise((res, rej) => { this.queue.push({ list, res, rej }); clearTimeout(this.due); this.due = setTimeout(async () => { const q = this.queue; this.queue = []; try { await this.now(q.flatMap((x) => x.list)); for (const x of q) x.res(x.list.map((c) => this.memo.get(c))); } catch (e) { for (const x of q) x.rej(e); } }, 30); }); }
  async now(list) { const fresh = [...new Set(list)].filter((c) => !this.memo.has(c)); if (fresh.length) { const t = performance.now(), parts = []; for (let i = 0; i < fresh.length; i += 1500) parts.push(fresh.slice(i, i + 1500)); const got = []; for (let i = 0; i < parts.length; i += 3) got.push(...(await Promise.all(parts.slice(i, i + 3).map((x) => this.some(x)))).flat()); fresh.forEach((c, i) => this.memo.set(c, got[i])); this.ran += fresh.length; this.took += performance.now() - t; } return list.map((c) => this.memo.get(c)); }
}
/** The same starting point as every lab, for the core language. */
export function world(log) {
  const num = (x) => (typeof x === 'number' ? x : odd('not a number')), fn = (f) => new Fn(f), par = (params, f) => Object.assign(fn(f), { params });
  const C = new Kind('C', null, new Map([['constructor', par(['x'], ([x], me) => { me.v = x ?? null; return null; })], ['w', par(['x'], ([x], me) => num(me.v) + num(x))]]), []);
  const X = new Kind('X', null, new Map([['constructor', par(['w'], ([w], me) => { me.why = w; return null; })]]), []), h = new Machine().make(new Kind('H', null, new Map([['w', par(['x'], ([x], me) => num(me.k) + num(x))]]), []), []); Object.assign(h, { k: 4, m: 8 });
  let left = 3; return { X, h, e: Object.assign(fn(() => { log.push(['e']); return 7; }), { params: [] }), cm: fn(([x]) => (log.push(['cm', x ?? null]), Object.defineProperty({ x: x ?? null }, 'held', { value: x ?? null }))), co: fn(([x]) => new Later(x ?? null)), tick: fn(() => { log.push(['tick']); return --left > 0; }), a: 6, b: 3, c: 4, d: 2.5, i: 1, s: 'hey', t: 'no', j: -7, l: [5, 9, 2], m: [7, 1], o: { k: 4, m: 8 }, u: { k: 1, z: 5 }, y: true, n: false, z: null, r: [{ k: 3 }, { k: 7 }], v: [[5, 9], [2, 7]], A: [[4, 0], [6, 6], [1, 8]], C, p: fn(([i, x]) => { log.push([i, x]); return x ?? null; }), f: Object.assign(fn(([x]) => { log.push(['f', x]); return num(x) + 1; }), { params: ['x'] }), g: Object.assign(fn(([x, w]) => num(x) * 10 + num(w)), { params: ['x', 'w'] }) };
}
