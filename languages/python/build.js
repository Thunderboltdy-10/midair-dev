// From Python source to what is released: the program for the core, the image that is installed, and whether Python can do what a plan says.
import fs from 'node:fs'; import { fileURLToPath } from 'node:url'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
import { link } from '../link.js'; import { loadCore } from '../../js/load-node.js';
const here = fileURLToPath(new URL('.', import.meta.url)), run = (file, args, input) => JSON.parse(execFileSync(process.env.PYTHON ?? 'python3', [path.join(here, file), ...args], { input, encoding: 'utf8', maxBuffer: 1 << 30 })), cut = (n) => n.replace(/^server:/, '');

/** @param {string[]} files the source, and the one that is started comes first @param {string} app */
export function build(files, app) {
  const p = run('program.py', files), core = loadCore(), raw = core.ask(10, link(p, { app, build: '' }))[1], roots = raw[5].filter((x) => x[2] === 0 && x[4] & 1).map((x) => cut(x[0])), { at, via } = p.places, gates = {};
  for (const r of roots) { const n = r.replace(/\(\)$/, ''); for (const f of at[n] ? [n] : via[n] ?? []) (gates[f] ??= []).push(r); }
  const name = (f) => path.basename(f, '.py'), image = { main: name(files[0]), modules: Object.fromEntries(files.map((f) => [name(f), fs.readFileSync(f, 'utf8')])), at, gates, roots };
  const step = (plan, old) => { const was = JSON.parse(old.files.find((f) => f.name === 'program.json').bytes().toString()), all = (l) => l.filter((n) => n.startsWith('server:')).map(cut), r = run('midair/change.py', [], JSON.stringify([was, image, { swaps: all(plan.swaps), runs: all(plan.runs), cells: all(plan.cells) }, all(plan.waits)])); if (r.cannot) throw new Error(r.cannot); return []; };
  return { raw, files: [{ role: 'server', name: 'program.json', bytes: JSON.stringify(image) }], step };
}
