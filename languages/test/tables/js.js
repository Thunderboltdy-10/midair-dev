// What the table of JavaScript says, and what JavaScript really does (probe.mjs). Promises have tests of their own, because what they do comes later.
import fs from 'node:fs'; import { execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import { kindOf } from '../../link.js'; import { compare } from './check.js';
const LIB = JSON.parse(fs.readFileSync(new URL('../../js/library.json', import.meta.url), 'utf8')), KIN = ['array', 'array', 'object'], LISTS = new Set(['array', 'set', 'map']);
/** What the reader itself writes down where one more function is given, and what that is the same as. */
const OWN = { 'Array.from': 'each#', 'JSON.parse': 'any', 'JSON.stringify': 'any', Object: 'either' };
export function js() {
  const lines = Object.entries(LIB.classes).filter(([c]) => !/^(promise|error)$/.test(c)).flatMap(([c, l]) => Object.entries(l).filter(([k]) => k !== '(items)').map(([k, what]) => [c, k, Math.min(3, +what.split('/')[1] - 1)]))
    .concat(Object.entries(LIB.calls).filter(([, v]) => !v.endsWith('promise')).map(([k]) => ['', k, 2]), Object.keys(LIB.news).filter((k) => !/^(Weak|Error|.*Error|URL|RegExp|Intl)/.test(k)).map((k) => ['new', k, 1]));
  const got = execFileSync(process.execPath, [fileURLToPath(new URL('probe.mjs', import.meta.url))], { input: lines.map((l) => JSON.stringify(l)).join('\n'), maxBuffer: 1e9 }).toString().trim().split('\n').map((l) => JSON.parse(l));
  const table = (r) => LIB.classes[r.from][`${r.key}:${r.n - 1}`] ?? LIB.classes[r.from][r.key];
  return compare(got.filter((r) => !/:\d/.test(r.key)), (r) => { if (r.from && r.from !== 'new') { const [kind, n] = kindOf(LIB.classes[r.from], LISTS.has(r.from), table(r)); return { kind, n, own: r.from, name: `${r.from}.${r.key}` }; } const [kind, own = 'array'] = (r.from ? LIB.news : LIB.calls)[r.key].split(' '); if ((r.n > 1 || r.key === 'Object') && OWN[r.key]) return { kind: OWN[r.key], n: r.n, own, name: `${own}.${r.key}` }; return { kind, n: r.n, own, name: `${own}.${r.key}` }; }, KIN);
}
