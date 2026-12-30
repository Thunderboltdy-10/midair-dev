// Random programs that save data in random ways, released several times with random changes of unit.
// Whatever any version writes, every version has to show as the same real thing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { project } from './kit.js';

function rng(seed) { let s = seed * 2654435761 >>> 0; const r = () => { s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9 >>> 0; s ^= s >>> 13; return (s >>> 0) / 4294967296; }; return { r, int: (n) => Math.floor(r() * n), pick: (l) => l[Math.floor(r() * l.length)], yes: (p = 0.5) => r() < p }; }
const NAMES = ['price', 'weight', 'length', 'height', 'delay', 'cost'];
/** The unit of each number, and the spelling of the code, change from release to release. */
function make(R) {
  const nums = NAMES.sort(() => R.r() - 0.5).slice(0, 1 + R.int(3)).map((n) => ({ n, u: `(${n[0]})`, round: true })), code = R.yes(0.6), T = R.pick(['Item', 'Order', 'Entry']);
  const kind = R.pick(['json', 'lines', 'csv', 'binary', 'db', 'db', 'dbrow', 'local', 'state']), rel = [{ k: nums.map(() => 1), code: 0, style: 0 }];
  for (let i = 0; i < 2 + R.int(2); i++) { const p = rel.at(-1), any = nums.map(() => R.yes(0.6)); if (!any.some(Boolean)) any[R.int(any.length)] = true; rel.push({ k: p.k.map((k, j) => (any[j] ? R.pick([1, 100, 1000, 60, 10].filter((x) => x !== k)) : k)), code: code && R.yes(0.4) ? 1 - p.code : p.code, style: R.yes(0.3) ? 1 - p.style : p.style }); }
  const helper = R.yes(), split = R.yes(), dbl = R.yes(0.4);
  const src = ({ k, code: c, style }) => {
    const up = (j, x) => (k[j] === 1 ? x : `Math.round(${x} * ${k[j]})`), down = (j, x) => (k[j] === 1 ? x : `(${x} / ${k[j]})`), [a, b] = c ? ['OPEN', 'DONE'] : ['open', 'done'], f = nums.map((x) => x.n), v = style ? 'row' : 'x';
    const fields = [...f, ...(code ? ['state'] : [])], cols = ['id', ...fields], type = `interface ${T} { id: string; ${f.map((x) => `${x}: number; `).join('')}${code ? 'state: string; ' : ''}}\n`;
    const show = (l) => `${l}.map((${v}) => ${v}.id + ${nums.map((x, j) => `' ' + ${down(j, `${v}.${x.n}`)} + ' ${x.u}'`).join(' + ')}${code ? ` + (${v}.state === '${b}' ? ' finished' : ' waiting')` : ''}).join('; ')`;
    let s = type + `const list: ${T}[] = [];\nexport const add = (id: string, ${f.map((x) => `${x}: number`).join(', ')}, fin: boolean) => { list.push({ id, ${f.map((x, j) => `${x}: ${up(j, x)}`).join(', ')}${code ? `, state: fin ? '${b}' : '${a}'` : ''} }); };\nexport const show = () => ${show('list')};\nexport const clear = () => { list.length = 0; };\n`;
    const json = helper ? ['pack(list)', (t) => `unpack<${T}[]>(${t})`] : ['JSON.stringify(list)', (t) => `(JSON.parse(${t}) as ${T}[])`], help = helper ? `const pack = (x: unknown) => JSON.stringify(x);\nconst unpack = <V>(t: string): V => JSON.parse(t);\n` : '';
    const write = split ? ['const put = (t: string) => fs.writeFileSync(\'d\', t);\nconst get = () => fs.readFileSync(\'d\', \'utf8\');\n', (t) => `put(${t})`, 'get()'] : ['', (t) => `fs.writeFileSync('d', ${t})`, `fs.readFileSync('d', 'utf8')`];
    const table = `import { DatabaseSync } from 'node:sqlite';\nconst db = new DatabaseSync('x.db', { timeout: 8000 });\ndb.exec('CREATE TABLE IF NOT EXISTS t (${cols.join(', ')})');\n`, marks = cols.map(() => '?').join(', ');
    if (kind === 'json') s = `import fs from 'node:fs';\n` + s + help + write[0] + `export const save = () => ${write[1](json[0])};\nexport const load = () => { list.push(...${json[1](write[2])}); };\n`;
    if (kind === 'lines') s = `import fs from 'node:fs';\n` + s + help + write[0] + `export const save = () => ${write[1](helper ? `list.map((${v}) => pack(${v})).join('\\n')` : `list.map((${v}) => JSON.stringify(${v})).join('\\n')`)};\nexport const load = () => { for (const l of ${write[2]}.split('\\n')) list.push(${helper ? `unpack<${T}>(l)` : `JSON.parse(l) as ${T}`}); };\n`;
    if (kind === 'local') s += help + `export const save = () => localStorage.setItem('d', ${json[0]});\nexport const load = () => { list.push(...${json[1](`localStorage.getItem('d') ?? '[]'`)}); };\n`;
    if (kind === 'binary') s = `import fs from 'node:fs';\nimport v8 from 'node:v8';\n` + s + `export const save = () => fs.writeFileSync('d', v8.serialize(list));\nexport const load = () => { const l = v8.deserialize(fs.readFileSync('d')) as ${T}[]; list.push(...l); };\n`;
    if (kind === 'csv') s = `import fs from 'node:fs';\n` + s + write[0] + `export const save = () => ${write[1](`list.map((${v}) => ${style ? '`' + cols.map((c) => `\${${v}.${c}}`).join(';') + '`' : `[${cols.map((c) => `${v}.${c}`).join(', ')}].join(';')`}).join('\\n')`)};\nexport const load = () => { for (const l of ${write[2]}.split('\\n')) { const c = l.split(';'); list.push({ id: c[0]!, ${f.map((x, j) => `${x}: Number(c[${j + 1}])`).join(', ')}${code ? `, state: c[${f.length + 1}]!` : ''} }); } };\n`;
    if (kind === 'db') s = table + s + `export const save = () => { db.exec('DELETE FROM t'); for (const ${v} of list) db.prepare('INSERT INTO t VALUES (${marks})').run(${cols.map((c) => `${v}.${c}`).join(', ')}); };\nexport const load = () => { list.push(...(db.prepare('SELECT * FROM t').all() as unknown as ${T}[])); };\n`;
    if (kind === 'dbrow') s = table + s + `export const save = () => { db.exec('DELETE FROM t'); const st = db.prepare('INSERT INTO t VALUES (${cols.map((c) => '$' + c).join(', ')})'); for (const { ${cols.join(', ')} } of list) st.run({ ${cols.map((c) => `$${c}: ${c}`).join(', ')} }); };\nexport const load = () => { for (const r of db.prepare('SELECT * FROM t').all() as unknown as { ${cols.map((c) => `${c}: ${c === 'id' || c === 'state' ? 'string' : 'number'}`).join('; ')} }[]) list.push({ ${cols.map((c) => `${c}: r.${c}`).join(', ')} }); };\n`;
    if (kind === 'state') s = `import fs from 'node:fs';\n` + type + `interface Saved { list: ${T}[]; last: ${T} | null }\nlet state: Saved = { list: [], last: null };\nexport const add = (id: string, ${f.map((x) => `${x}: number`).join(', ')}, fin: boolean) => { const one: ${T} = { id, ${f.map((x, j) => `${x}: ${up(j, x)}`).join(', ')}${code ? `, state: fin ? '${b}' : '${a}'` : ''} }; state.list.push(one); state.last = one; };\nexport const show = () => ${show('state.list')};\nexport const clear = () => { state = { list: [], last: null }; };\n` + help + `export const save = () => fs.writeFileSync('d', ${helper ? 'pack(state)' : 'JSON.stringify(state)'});\nexport const load = () => { state = ${helper ? `unpack<Saved>(fs.readFileSync('d', 'utf8'))` : `JSON.parse(fs.readFileSync('d', 'utf8')) as Saved`}; };\n`;
    if (dbl) s += `export const heavy = () => ${kind === 'state' ? 'state.list' : 'list'}.filter((${v}) => ${down(0, `${v}.${f[0]}`)} > 2).length;\n`;
    return s;
  };
  const real = (items) => items.map((x) => `${x[0]} ${nums.map((n, j) => `${x[1][j]} ${n.u}`).join(' ')}${code ? (x[2] ? ' finished' : ' waiting') : ''}`).join('; ');
  return { src, rel, nums, kind, T, real, info: JSON.stringify({ kind, helper, split, code, rel }) };
}

export function randomSaved(seed, count) {
  test(`random programs that save data, seed ${seed}`, { timeout: 280000 }, async () => {
    const R = rng(seed); let reads = 0, asked = 0;
    for (let i = 0; i < count; i++) {
      const g = make(R), p = project({ 'src/main.ts': g.src(g.rel[0]) }, {}), opts = { args: ['--experimental-webstorage', '--localstorage-file=./ls.db'], timeout: 60000 }, n = g.rel.length;
      const items = [...Array(1 + R.int(3))].map((_, j) => ['i' + j, g.nums.map(() => 1 + R.int(40)), R.yes()]), put = items.map((x) => `app.add(${JSON.stringify(x[0])}, ${x[1].join(', ')}, ${x[2]});`).join(' '), want = g.real(items);
      try {
        p.release(); let bad = null;
        for (let v = 2; v <= n; v++) {
          const src = g.src(g.rel[v - 1]);
          try { p.release({ 'src/main.ts': src }, undefined, { as: v }); }
          catch (e) { const q = e.plan?.questions ?? []; if (!q.length || !q.every((x) => x.kind === 'saved') || e.plan.blockers.length) { bad = e; break; } p.release({}, `export default { saved: { ${q.map((x) => `${JSON.stringify(x.id)}: 'kept'`).join(', ')} } };`, { as: v }); }
        }
        if (bad) { if (!bad.plan) throw new Error(`${bad.message}\n${g.info}`); asked++; if (process.env.WHY) console.log(`# asked: ${bad.message.slice(0, 600)}\n#   ${g.info}`); continue; }
        const go = (v, body) => p.run(`async ({ app, update, say }) => { for (let v = 2; v <= ${v}; v++) await update(v); ${body} }`, opts);
        for (let w = 1; w <= n; w++) {
          await go(w, `${put} app.save();`);
          const one = (r) => go(r + 1, `app.load(); say(app.show());`), all = [...Array(n).keys()], seen = [];
          if (/^db|local/.test(g.kind)) for (const r of all) seen.push(await one(r)); // one program at a time: this is not a test of sqlite's locks
          else for (const x of await Promise.allSettled(all.map(one))) { if (x.reason) throw x.reason; seen.push(x.value); }
          seen.forEach(([x], r) => { reads++; assert.equal(x, want, `written by ${w}, read by ${r + 1}\n${g.info}`); });
          const r = 1 + R.int(n); await go(r, `app.load(); app.save();`); reads++; assert.equal((await go(w, `app.load(); say(app.show());`))[0], want, `written by ${w}, written again by ${r}\n${g.info}`);
        }
        const l = await p.run(`async ({ app, update, say }) => { ${put} app.save(); for (let v = 2; v <= ${n}; v++) { await update(v); say(app.show()); app.clear(); app.load(); say(app.show()); app.save(); } }`, opts); for (const x of l) { reads++; assert.equal(x, want, `while running\n${g.info}`); }
      } finally { p.done(); }
    }
    console.log(`# seed ${seed}: ${reads} reads, ${asked} of ${count} asked`);
  });
}
