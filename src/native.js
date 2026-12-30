// Releases of compiled programs. The compilers do the reading: what a build does with its numbers comes from their own
// simple form of the program (lang/mir.js, lang/ir.js), and what changed in memory and code from the finished files (rust/release).
//
//   keep(exe, folder)             puts a build aside, with everything a later release has to know about it
//   release(old, now, folder)     writes the update that turns a running `old` into `now`; `fine` names values
//                                 that mean what they meant, although it looks otherwise: ['App.total']
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { meanings } from './core/meaning.js';
import { factsOfMir } from './lang/mir.js';
import { casts, evidence, program as read_ir } from './lang/ir.js';

const here = path.dirname(fileURLToPath(import.meta.url)), exe = process.platform === 'win32' ? '.exe' : '';
export const tool = (n = 'midair-release') => process.env.MIDAIR_RUST ? path.join(process.env.MIDAIR_RUST, n + exe) : path.join(here, `../rust/target/release/${n}${exe}`);
/** What the compilers wrote down next to what they made: Rust's in one folder, the others' beside each piece of the program. If a piece is newer, it was made without that. */
const notes = (program) => {
  const time = (f) => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } }, dir = path.join(path.dirname(program), 'midair'), mir = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.mir')).sort().map((f) => path.join(dir, f)) : [];
  const r = spawnSync(tool(), ['--pieces', program], { encoding: 'utf8', maxBuffer: 1 << 28 }); if (r.status !== 0) throw new Error((r.stderr || String(r.error)).trim());
  const ir = [...new Set(r.stdout.split('\n').filter(Boolean))].map((f) => [f, path.join(path.dirname(f), 'midair', `${path.basename(f)}.ll`)]).filter(([f, x]) => { const t = time(x); return t > 0 && t >= time(f); }).map((x) => x[1]); return { mir, ir };
};
export function keep(program, folder) {
  fs.mkdirSync(folder, { recursive: true }); const name = path.basename(program, exe), out = path.join(folder, path.basename(program)); fs.copyFileSync(program, out); fs.copyFileSync(path.join(path.dirname(program), `${name}.pdb`), path.join(folder, `${name}.pdb`));
  const to = path.join(folder, `${name}.casts`), at = notes(program); fs.rmSync(to, { force: true });
  if (at.ir.length) fs.writeFileSync(to, evidence(casts(read_ir(at.ir.map((f) => fs.readFileSync(f, 'utf8'))))));
  fs.writeFileSync(path.join(folder, 'facts.json'), JSON.stringify(at.mir.length ? factsOfMir(at.mir.map((f) => ({ id: path.basename(f, '.mir'), text: fs.readFileSync(f, 'utf8') }))) : null)); return out;
}
const read = (program) => { try { return JSON.parse(fs.readFileSync(path.join(path.dirname(program), 'facts.json'), 'utf8')); } catch { return null; } };
/** What means something else now. Memory of a Rust program cannot be gone through, so it is not converted: what exists keeps its old code. */
export function changed(a, b, fine = []) {
  if (!a || !b) return { types: [], says: ['this build was put aside without what the compiler says about it, so changes of meaning cannot be seen'], blind: [] };
  const same = new Set(Object.keys(b.facts).filter((id) => a.facts[id] && JSON.stringify(a.facts[id]) === JSON.stringify(b.facts[id]))), r = meanings(a.facts, b.facts, {}), says = [], types = new Set();
  const own = (id) => (id.includes('::') ? id.split('::').at(-1).split(/[.:]/)[0] : id.split('.')[0]);
  for (const [id, how] of [...Object.entries(r.convert), ...r.ask.map((q) => [q.id, null])]) { if (same.has(id) || fine.includes(id)) continue; if (b.facts[id]?.transient) continue; types.add(own(id)); says.push(how ? `${id} means something else now (${how.map ? 'other words' : `×${how.k ?? 1}${how.c ? ` + ${how.c}` : ''}`})` : `${id} may mean something else now`); }
  const before = new Set(a.all), blind = Object.entries(b.blind).flatMap(([at, l]) => Object.entries(l).filter(([h]) => before.has(at) && !a.blind[at]?.[h]).map(([h, say]) => ({ id: `${at}?${h}`, at, say })));
  // Something new happens to a number, and what it does is not understood: what exists keeps its old code, so nothing has to be asked.
  for (const x of blind) for (const [, id] of x.say.matchAll(/"loc":"([^"]+)"/g)) if (b.facts[id] && a.facts[id] && !b.facts[id].transient && !fine.includes(id) && !types.has(own(id))) { types.add(own(id)); says.push(`${id} is used in a way that is not understood (${x.at}), so what exists keeps its old code`); }
  return { types: [...types], says, blind };
}
export function release(old, now, folder, { all = false, fine = [] } = {}) {
  const c = changed(read(old), read(now), fine), r = spawnSync(tool(), [old, now, folder, ...(c.types.length ? [`--meaning=${c.types}`] : []), ...(all ? ['--all'] : [])], { encoding: 'utf8', maxBuffer: 1 << 28 }); if (r.status !== 0) throw new Error((r.stderr || String(r.error)).trim());
  return { said: r.stdout, ...c };
}
