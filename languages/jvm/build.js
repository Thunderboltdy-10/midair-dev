// From classes to what is released: the program for the core, the image that is installed, and whether the virtual machine can do what a plan says.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { link } from '../link.js'; import { loadCore } from '../../js/load-node.js'; import { program } from './program.js'; import { unzip } from './classfile.js'; import { zip } from './zip.js';
const cut = (n) => n.replace(/^server:/, '');
/** What the compiler or a build tool wrote, as names and bytes. The first place counts. */
const files = (places) => { const all = new Map(), add = (n, b) => { if (!all.has(n) && !/^META-INF\/(.*\.(SF|RSA|DSA)|MANIFEST\.MF)$/.test(n)) all.set(n, b); }; for (const p of places) if (fs.statSync(p).isDirectory()) { for (const f of fs.readdirSync(p, { recursive: true }).sort()) if (fs.statSync(path.join(p, f)).isFile()) add(f.split(path.sep).join('/'), fs.readFileSync(path.join(p, f))); } else for (const [n, f] of unzip(fs.readFileSync(p))) add(n, f()); return [...all].sort(([a], [b]) => a < b ? -1 : 1); };

/** @param {{app: string, main: string, classes: string[], with?: string[], host: string}} o `classes` are directories or archives with the program, `with` those of others that it needs, `host` is midair.jar */
export function build({ app, main, classes, with: others = [], host }) {
  const p = program({ app: classes, with: others, main }), core = loadCore(), raw = core.ask(10, link(p, { app, build: '' }))[1], roots = raw[5].filter((x) => x[2] === 0 && x[4] & 1).map((x) => cut(x[0])), { at, via, names, values } = p.places, gates = {};
  for (const r of roots) { const n = r.replace(/\(\)$/, ''); for (const f of at[n] ? [n] : via[n] ?? []) if (at[f]) (gates[at[f]] ??= []).push(r); }
  const about = JSON.stringify({ main, names, gates, values, roots }), jar = zip(files([...classes, ...others]));
  const step = (plan, old) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'midair-')); try {
      const put = (n, b) => { const f = path.join(dir, n); fs.writeFileSync(f, b); return f; }, was = (n) => old.files.find((f) => f.name === n).bytes(), r = execFileSync(process.env.JAVA ?? 'java', ['-cp', host, 'midair.Check', put('a.json', was('program.json')), put('a.jar', was('program.jar')), put('b.json', about), put('b.jar', jar), put('w.json', JSON.stringify(plan.waits.filter((n) => n.startsWith('server:')).map(cut)))], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
      if (r !== 'ok') throw new Error(r); return [];
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  };
  return { raw, files: [{ role: 'server', name: 'program.json', bytes: about }, { role: 'server', name: 'program.jar', bytes: jar }], step };
}
/** Makes midair.jar, which starts a program: java -jar midair.jar midair.json */
export function host(to) {
  const src = fileURLToPath(new URL('host', import.meta.url)), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'midair-'));
  try { execFileSync(process.env.JAVAC ?? 'javac', ['-nowarn', '--release', '17', '-d', dir, ...fs.readdirSync(path.join(src, 'midair')).map((f) => path.join(src, 'midair', f))], { stdio: ['ignore', 'ignore', 'pipe'] });
    fs.writeFileSync(to, zip([['META-INF/MANIFEST.MF', Buffer.from('Manifest-Version: 1.0\r\nMain-Class: midair.Main\r\nLauncher-Agent-Class: midair.Main\r\nCan-Redefine-Classes: true\r\n\r\n')], ...files([dir])])); return to; } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
