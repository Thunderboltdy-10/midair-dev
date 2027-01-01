import { execFileSync } from 'node:child_process';
export const sh = (c, ...a) => execFileSync(c, a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const until = async (what, f, ms = 15000) => { for (const end = Date.now() + ms;;) { let v; try { v = await f(); } catch {} if (v) return v; if (Date.now() > end) throw new Error('never: ' + what); await sleep(20); } };
