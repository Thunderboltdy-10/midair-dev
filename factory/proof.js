// Proves for a whole interpreter that the map of what its steps can do misses nothing: `midair-read cert` writes down every function, the
// map and why it is right, and the check from proofs/Map.lean, which Lean has proven to be right for every interpreter, says yes or no.
// Then one thing at a time is taken out of maps that are right, and the check has to say no to each of them.
//   node factory/proof.js [name … | check]      after node factory/build.js, with Lean 4.24 (MIDAIR_LEAN: where its programs are)
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const here = import.meta.dirname, work = process.env.MIDAIR_WORK || join(here, 'work'), out = join(here, '../rust/target/release'), lean = process.env.MIDAIR_LEAN || '', all = JSON.parse(readFileSync(join(here, 'languages.json'), 'utf8')), names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(all);
const sh = (bin, args, cwd) => { const r = spawnSync(bin, args, { cwd, encoding: 'utf8', maxBuffer: 1 << 28 }); if (r.error) throw r.error; return { code: r.status, out: r.stdout + r.stderr }; }, must = (...a) => { const r = sh(...a); if (r.code) throw new Error(r.out.slice(-3000)); return r.out; };

mkdirSync(work, { recursive: true }); const check = join(work, 'mapcheck'), said = must(join(lean, 'lean'), ['-c', check + '.c', 'Map.lean'], join(here, '../proofs')); if (said.includes('sorryAx') || ['complete', 'always_mapped'].some(t => !said.includes(`'Midair.Map.${t}' depends on axioms: [propext, Classical.choice, Quot.sound]`))) throw new Error(`the proof is not whole\n${said}`); must(join(lean, 'leanc'), ['-O3', '-o', check, check + '.c'], work);

/** Where a line says what the map knows, by what it is: the place of the count, and where each one begins. */
function parts(l) {
  let i = 0; const n = () => l[i++], some = f => { for (let k = n(); k > 0; k--) f(); }, phis = () => some(() => { n(); some(() => { n(); n(); }); }), list = () => some(n);
  n(); some(() => { phis(); some(() => { const k = n(); if (k === 0) { n(); n(); list(); } else if (k === 4) { n(); n(); list(); } else { n(); n(); n(); } }); list(); list(); }); phis(); some(() => { const k = n(); if (k === 0) n(); else if (k === 1) { n(); list(); } else { n(); n(); } });
  const parts = [], part = (what, f) => { const at = i, from = []; some(() => { from.push(i); f(); }); from.push(i); parts.push({ what, at, from }); };
  part('something that can happen', () => { const k = n(); n(); n(); if (k === 2) list(); else n(); }); part('what decides where it goes on', () => { n(); list(); }); part('what a name stands for', () => { n(); n(); n(); n(); }); part('a state it can go on in', () => { n(); list(); }); return parts;
}
if (names[0] === 'check') process.exit(0); // only the check itself was wanted
let bad = 0; for (const name of names) try {
  const ll = join(work, name, name + '.ll'), cert = join(work, name, name + '.map'); if (!existsSync(ll)) throw new Error('not built yet'); const t0 = Date.now(), wrote = must(join(out, 'midair-read'), ['cert', ll, cert]).trim(); if (!wrote.includes(' 0 left out')) throw new Error(wrote);
  const r = sh(check, [cert]); if (r.code) throw new Error(r.out.slice(-3000)); console.log(`${name}: ${wrote}\n${name}: ${r.out.trim().replace(/^.*?: /, '')}; proven in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  const lines = readFileSync(cert, 'utf8').trimEnd().split('\n'), broken = [], kinds = {}; let k = 0; for (let i = 0; i < lines.length; i += Math.max(1, Math.floor(lines.length / 400))) { const l = lines[i].trim().split(' ').map(Number); for (const c of parts(l)) { const n = c.from.length - 1; if (!n) continue; const x = k++ % n; broken.push([...l.slice(0, c.at), n - 1, ...l.slice(c.at + 1, c.from[x]), ...l.slice(c.from[x + 1])].join(' ')); kinds[c.what] = (kinds[c.what] || 0) + 1; } }
  writeFileSync(cert + '.broken', broken.join('\n') + '\n'); const b = sh(check, [cert + '.broken']), no = (b.out.match(/: no$/gm) || []).length; if (no !== broken.length || !no) throw new Error(`${broken.length} maps with something missing, and the check only said no to ${no}`); console.log(`${name}: ${no} maps with one thing missing, and the check said no to every one: ${Object.entries(kinds).map(([a, n]) => `${n} without ${a}`).join(', ')}`);
} catch (e) { bad = 1; console.error(`${name}: ${e.message}`); }
process.exit(bad);
