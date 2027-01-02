// What the table of Python says, and what Python really does (probe.py).
import fs from 'node:fs'; import { execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import { kindOf } from '../../link.js'; import { says, gaps, compare } from './check.js';
const LIB = JSON.parse(fs.readFileSync(new URL('../../python/library.json', import.meta.url), 'utf8')), KIN = ['list', 'list', 'map'];
/** Of these the reader says itself that one of the things comes back (pick in program.py). */
const MIX = { min: 'either', max: 'either', sum: 'flat' };
export function python() {
  const lines = Object.entries(LIB.classes).flatMap(([c, l]) => Object.entries(l).filter(([k]) => k !== '(items)').map(([k, what]) => [c, k, Math.min(3, +what.split('/')[1] - 1)])).concat(Object.keys(LIB.calls).filter((k) => !/^(asyncio|queue)/.test(k)).map((k) => ['', k, 2]));
  const got = execFileSync(process.env.PYTHON ?? 'python3', [fileURLToPath(new URL('probe.py', import.meta.url))], { input: lines.map((l) => l.join('\t')).join('\n'), maxBuffer: 1e9 }).toString().trim().split('\n').map((l) => JSON.parse(l));
  return compare(got, (r) => { if (r.from) { const [kind, n] = kindOf(LIB.classes[r.from], false, LIB.classes[r.from][r.key]); return { kind, n, own: r.from, name: `${r.from}.${r.key}` }; } const [kind, own = 'list'] = (MIX[r.key] && r.n === 1 ? 'look' : MIX[r.key] ?? LIB.calls[r.key]).split(' '); return { kind, n: r.n, own, name: `${own}.${r.key}` }; }, KIN);
}
