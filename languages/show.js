// What the analysis makes of a program, for people: node languages/show.js PROGRAM.json [who or what]
import fs from 'node:fs'; import { link } from './link.js'; import { loadCore } from '../js/load-node.js';
const p = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')), want = process.argv[3];
if (want === 'steps') for (const f of p.fns) { console.log(`${f.name} (${f.names ?? f.params})${f.start ? ' start' : ''}`); f.code.forEach((c, i) => console.log('  ', i, ...c.map((x) => typeof x === 'object' ? JSON.stringify(x) : x))); if (f.tries?.length) console.log('  ', f.tries); }
else { const core = loadCore(), v = link(p, { app: 'x', build: 'x' }), t = performance.now(), m = core.ask(10, v)[1];
  if (!want) { const KIND = ['code', 'cell', 'contract', 'start'], MARK = ['root', 'unknown', 'hidden', 'uncounted', 'late']; for (const [n, , k, , marks, , first, w] of m[5]) console.log(KIND[k], n, MARK.filter((_, i) => marks >> i & 1).join(), k === 1 ? `first ${first.length ? 'known' : '-'}, put in by ${[...new Set(w.filter((_, i) => i % 2 === 0))].map((i) => m[5][i][0]).join(', ') || 'nobody'}` : ''); console.log(Math.round(performance.now() - t), 'ms'); }
  else for (const [a, b, s] of core.ask(11, v)) if (a.includes(want) || b.includes(want)) console.log(`## ${a} -> ${b}\n${s}`); }
