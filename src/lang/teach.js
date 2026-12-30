// Teaches midair a language, or more of one, from programs written in it: every way of writing something that occurs in them is tried in the real language.
//
//   node src/lang/teach.js javascript folder/ file.js …
//
// What is found is kept in known/<language>.json, on top of what was there. Nobody has to say what anything means;
// the programs only show how things are written. AGAIN=1 forgets what functions do first. KEEP=file remembers every experiment for the next time. Say WHY=<part of a construct> to see why one was not understood.
import fs from 'node:fs';
import path from 'node:path';
import { keep, language, Reader } from './read.js';
import { LANGUAGES } from './languages.js';
import { grammar } from './syntax.js';
import { Lab } from './lab.js';
import { Learner } from './learn.js';
import { forms } from './builtins.js';

const [name, ...from] = process.argv.slice(2), lang = LANGUAGES[name], known = new URL(`./known/${name}.json`, import.meta.url), t0 = performance.now(), took = () => `${Math.round((performance.now() - t0) / 1000)} s`;
if (!lang || !from.length) { console.error(`node teach.js <${Object.keys(LANGUAGES).join('|')}> <files and folders with programs>`); process.exit(2); }
// Functions that hardly occur are left to the projects that use them.
const files = [], go = (p) => { if (fs.statSync(p).isDirectory()) { for (const x of fs.readdirSync(p)) go(path.join(p, x)); } else if (lang.files.includes(path.extname(p)) && !/\.min\./.test(p) && fs.statSync(p).size < 3e5) files.push(p); }; from.forEach(go);
const texts = files.map((f) => fs.readFileSync(f, 'utf8')), had = fs.existsSync(known), R = had ? await language(name) : new Reader(name, lang, await grammar(lang.grammar), { rules: {}, constructs: {}, members: {}, fixed: {}, forms: {}, builtins: {}, tried: [] }), K = R.know, M = new Map();
for (const t of texts) R.syntax.constructs(t, M);
const lab = new Lab(lang, process.env.KEEP), T = new Learner({ ...lang, rules: { ...K.rules } }, R.syntax, lab, K.constructs); T.items = new Map(Object.entries(K.members)); T.fixed = new Map(Object.entries(K.fixed));
if (process.env.AGAIN) K.builtins = {}; // functions met before are looked into once more
if (process.env.ONLY) T.only = new Set([...M.keys()].filter((k) => process.env.ONLY.split('||').some((w) => k.includes(w))));
console.log(`${files.length} files, ${M.size} ways of writing something, ${Object.keys(K.constructs).length + Object.keys(K.members).length} known already`);
await T.all(M, { say: (s) => console.log('  ' + s.slice(0, 300)) }); Object.assign(K, { rules: T.lang.rules, constructs: Object.fromEntries(T.known), members: Object.fromEntries(T.items), fixed: Object.fromEntries(T.fixed), forms: { ...forms(T), ...K.forms } }); console.log(`constructs: ${took()}, ${lab.ran} programs run`);
if (process.env.ONLY) { for (const [k, r] of T.notes) if (T.only.has(k) && r?.fail) console.log('✗', k, r.fail.slice(0, 300)); }
if (!process.env.ONLY) { const terms = texts.map((t) => R.read(t)); for (let i = 0; i < 4 && (await R.meet(terms, { max: 1e9, min: 3 })); i++) console.log(`functions: ${Object.keys(K.builtins).length}, ${took()}`); }
lab.save(); if (!process.env.DRY) keep(name, T, K.builtins, K.forms); const no = [...M.values()].filter((c) => !R.meaning({ key: c.key.slice(2), apart: c.apart }, c.role)); console.log(`${no.length} not understood:`); for (const c of no.sort((a, b) => b.n - a.n).slice(0, 40)) console.log(`  ${c.n}× ${c.key.slice(0, 140)}   ${JSON.stringify(c.best[0]?.text.slice(0, 60))} ${T.notes.get(c.key)?.fail?.slice(0, 160) ?? ''}`);
process.exit(0);
