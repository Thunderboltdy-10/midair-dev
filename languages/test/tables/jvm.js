// What the tables of the Java virtual machine say, and what the classes of Java and Scala do when they are really called (Probe.java).
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { calls, kindOf } from '../../link.js'; import { rule } from '../../jvm/program.js'; import { says, gaps } from './check.js'; import { JVM } from '../langs.js';
const table = (f) => JSON.parse(fs.readFileSync(new URL(`../../jvm/libraries/${f}.json`, import.meta.url), 'utf8')), KIN = ['list', 'pair', 'map', 'one'], dots = (n) => n.replaceAll('/', '.');
/** Classes that a table only names all at once. */
const MORE = { scala: ['mutable/ArrayBuffer', 'mutable/ListBuffer', 'mutable/HashSet', 'mutable/LinkedHashSet', 'mutable/TreeSet', 'mutable/Queue', 'mutable/Stack', 'mutable/ArrayDeque', 'mutable/PriorityQueue', 'immutable/List', 'immutable/Vector', 'immutable/Set', 'immutable/TreeSet', 'immutable/Queue', 'immutable/LazyList', 'immutable/Seq', 'Iterator'].map((n) => 'scala/collection/' + n).concat('scala/Option', 'scala/Some', 'scala/Tuple2') };
/** Here the reader asks for the text of what is given (program.js). */
const SAID = /^(append|println|print|valueOf|toString|join|write|insert)$/;

/** @returns {{key: string, kind: string, gaps: string[]}[]} everything that was called, and what the table leaves out about it */
export function jvm(dir, lang = 'java') {
  const lib = table(lang), faces = [...new Set([...table('java').faces, ...lib.faces ?? []])].map((f) => dots(f).replace('*', '')), face = (c) => faces.some((f) => f.endsWith('.') || f.endsWith('Function') ? c.startsWith(f) : c === f), lines = [], of = new Map(), all = (f) => ({ ...lib.classes[lib.classes[f]['(as)']], ...lib.classes[f] });
  const family = rule(lib.families ?? {}); for (const [c, f] of Object.entries({ ...lib.families ?? {}, ...Object.fromEntries((MORE[lang] ?? []).map((c) => [c, family(c)])), ...(lib.classes?.error ? { 'java/lang/Throwable': 'error' } : {}) })) { if (!f || c.endsWith('*') || c.endsWith('$')) continue; const names = Object.keys(all(f)).filter((k) => k[0] !== '('); of.set(dots(c) + ' on', { f, methods: all(f) }); lines.push([dots(c), 'on', names.join(' ')]); }
  const makes = new Map(); for (const [k, v] of Object.entries(lib.makes)) { const i = k.lastIndexOf('.'), c = dots(k.slice(0, i)), m = k.slice(i + 1).replace(/\/\d$/, ''); if (m.includes('*') || m === 'MODULE$' || c.endsWith('$')) continue; if (!makes.has(c)) makes.set(c, {}); makes.get(c)[m] = v; }
  for (const [c, l] of makes) { of.set(c + ' of', { makes: l }); lines.push([c, 'of', Object.keys(l).join(' ')]); }
  const out = path.join(dir, 'probe'); fs.mkdirSync(out, { recursive: true }); execFileSync('javac', ['-nowarn', '-Xlint:none', '-d', out, fileURLToPath(new URL('Probe.java', import.meta.url))], { stdio: ['ignore', 'ignore', 'pipe'] });
  const got = execFileSync('java', ['-cp', [out, ...JVM[lang === 'kotlin' ? 'kt' : lang].with].join(path.delimiter), 'Probe'], { input: lines.map((l) => l.join('\t')).join('\n') + '\n', maxBuffer: 1e9, stdio: ['pipe', 'pipe', 'ignore'] }).toString().trim().split('\n').map((l) => JSON.parse(l)), done = [], none = [];
  for (const r of got) {
    if (r.none) { none.push(r); continue; } const t = of.get(`${r.from} ${r.sig.includes(' static ') && !r.key.includes('/') ? 'of' : 'on'}`); let kind, n = r.n, own, name;
    if (t.makes) { let what; [kind, what] = (lib.makes[`${r.from.replaceAll('.', '/')}.${r.key}/${n}`] ?? lib.makes[`${r.from.replaceAll('.', '/')}.${r.key}`]).split(' '); own = what; name = /^(new|copy|flat|same)$/.test(kind) ? what : `${what}.${r.key}`; } else { [kind, n] = kindOf(t.methods, false, t.methods[r.key]); own = t.f; name = `${t.f}.${r.key}`; }
    if (kind === 'asks') continue; if ((t.makes || !calls(kind, n)) && r.sig.replace(/.*\(|\).*/g, '').split(',').some(face)) kind = 'any'; done.push({ key: `${r.from}.${r.key}`, sig: r.sig, kind: `${kind}/${n}`, was: r, gaps: n !== r.n ? [`takes ${r.n} things`] : gaps(says(kind, n, name, lib.kin?.[own] ?? KIN, own), r, { spoken: /^(text|error)$/.test(own) || SAID.test(r.key), kept: !!t.methods?.['(ranked)'] && (n < 2 || /^(redo|weed|each|both)/.test(kind)) }) });
  }
  return { done, none };
}
