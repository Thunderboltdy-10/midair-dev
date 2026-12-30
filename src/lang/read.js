// Turns a program into terms of the core language, using what was learned about its language (learn.js).
//
// Nothing here knows any language. A construct that was never learned becomes ['unknown', what, …parts]:
// its parts are still understood, and whatever touches it is treated as something midair cannot follow.
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { grammar } from './syntax.js';
import { LANGUAGES } from './languages.js';
import { fill, Learner } from './learn.js';
import { Builtins, called } from './builtins.js';
import { Lab } from './lab.js';

/** What was tried in vain is tried again when midair has learned to learn more. */
const hash = (...l) => createHash('sha1').update(l.map((f) => fs.readFileSync(new URL(f, import.meta.url))).join()).digest('hex').slice(0, 10), skill = hash('learn.js', 'core.js'), knack = hash('builtins.js', 'core.js');
const here = (n) => new URL(`./known/${n}.json`, import.meta.url), ready = new Map();
/** Everything learned about a language, ready to use. */
export function language(name) { if (!ready.has(name)) ready.set(name, (async () => { const lang = LANGUAGES[name], know = JSON.parse(fs.readFileSync(here(name), 'utf8')); return new Reader(name, lang, await grammar(lang.grammar), know); })()); return ready.get(name); }
/** Keeps what a learner found out. Meanings only ever come from here, so they can be read, checked and compared. */
export function keep(name, learner, builtins = {}, forms = {}) {
  const flat = (m) => Object.fromEntries([...m].sort(([a], [b]) => (a < b ? -1 : 1))), fixed = {}; for (const [k, v] of learner.fixed ?? []) fixed[k] = v;
  const tried = [...learner.found.values()].filter((c) => !learner.known.has(c.key) && !learner.items.has(c.key)).flatMap(places).sort();
  const lines = (o) => `{\n${Object.entries(o).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n')}\n  }`;
  fs.writeFileSync(here(name), `{\n  "rules": ${JSON.stringify(learner.lang.rules ?? {})},\n  "constructs": ${lines(flat(learner.known))},\n  "members": ${lines(flat(learner.items))},\n  "fixed": ${lines(fixed)},\n  "skill": "${skill}",
  "tried": ${JSON.stringify(tried)},\n  "forms": ${lines(forms)},\n  "builtins": ${lines(builtins)}\n}\n`);
}

/** Several programs may be finding things out at the same time: what one adds never undoes what another one did. */
function stash(cache, name, more) {
  if (!cache) return; const mix = (a, b) => (Array.isArray(b) ? [...new Set([...(a ?? []), ...b])] : b && typeof b === 'object' ? { ...a, ...Object.fromEntries(Object.entries(b).map(([k, v]) => [k, a && Array.isArray(v) === Array.isArray(a[k]) && v && typeof v === 'object' && !Array.isArray(v) ? mix(a[k], v) : k === 'tried' ? mix(a?.[k], v) : v])) } : b);
  let all = {}; try { all = JSON.parse(fs.readFileSync(cache, 'utf8')); } catch { /* first time */ } all[name] = mix(all[name], more); const t = `${cache}.${process.pid}`; fs.writeFileSync(t, JSON.stringify(all)); for (let i = 0; ; i++) try { fs.renameSync(t, cache); return; } catch (e) { if (i > 40) throw e; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5); } // held open by somebody else for a moment
}
const word = (t) => { try { return JSON.parse(t); } catch { /* not written the common way */ } if (t[0] === '\\') try { return JSON.parse(`"${t}"`); } catch { return undefined; } const m = t.match(/^\w{0,2}(['"`])([^]*)\1$/); if (m) return m[2].replace(/\\(.)/g, (_, c) => ({ n: '\n', t: '\t', r: '\r' })[c] ?? c); const n = Number(t.replace(/_/g, '')); return t.trim() && !Number.isNaN(n) ? n : undefined; };
/** Where a construct was met: what cannot be made out in one place may well be clear in another. */
const places = (c) => (c.homes.size ? [...c.homes].map((h) => `${c.key} @ ${h}`) : [c.key]);
/** The parts of a construct one after the other, those of its lists included. */
const loose = (l) => l.flatMap((x) => (Array.isArray(x) && Array.isArray(x[0]) ? x : [x])).filter((x) => Array.isArray(x) && x.length);
export class Reader {
  constructor(name, lang, syntax, know) { this.name = name; this.lang = lang; this.syntax = syntax; this.know = know; this.missing = new Map(); this.dark = new Set(); }
  /** The meaning of one construct, if it is known. */
  meaning(c, role) { const K = this.know, k = `${role}:${c.key}`; return K.constructs[k] ?? K.members[k] ?? (role === 'p' ? K.constructs['e' + k.slice(1)] : undefined) ?? (c.apart && c.apart !== k ? K.constructs[c.apart] ?? K.members[c.apart] : undefined); }
  /** Learns the ways of writing things that these programs use and that were never met before. */
  async grow(texts, cache, max = 60) {
    const K = this.know, name = this.name + ' syntax'; let had = { constructs: {}, members: {}, fixed: {}, tried: [] }; try { had = { ...had, ...JSON.parse(fs.readFileSync(cache, 'utf8'))[name] }; } catch { /* first time */ } if (had.skill !== skill) had.tried = []; had.skill = skill; const vain = K.skill === skill ? K.tried ?? [] : [];
    for (const k of ['constructs', 'members', 'fixed']) for (const n in had[k]) K[k][n] ??= had[k][n];
    const M = new Map(); for (const t of texts) this.syntax.constructs(t, M); const tried = new Set([...had.tried, ...vain]), fresh = [...M.values()].filter((c) => c.best.length && !this.meaning({ key: c.key.slice(2), apart: c.apart }, c.role) && places(c).some((k) => !tried.has(k))).sort((a, b) => b.n - a.n).slice(0, max); if (!fresh.length) return 0;
    const lab = new Lab(this.lang), T = new Learner({ ...this.lang, rules: { ...K.rules } }, this.syntax, lab, K.constructs); T.items = new Map(Object.entries(K.members)); T.only = new Set(fresh.map((c) => c.key)); await T.all(M);
    for (const [k, v] of T.known) if (!(k in K.constructs)) K.constructs[k] = had.constructs[k] = v; for (const [k, v] of T.items) if (!(k in K.members)) K.members[k] = had.members[k] = v; for (const [k, v] of T.fixed) if (!(k in K.fixed)) K.fixed[k] = had.fixed[k] = v; had.tried.push(...fresh.flatMap(places));
    stash(cache, name, had); return fresh.length;
  }
  /** Learns the built-in functions these programs use that were never met before. `cache` keeps them for next time. */
  async meet(terms, { cache, max = 400, min = 1 } = {}) {
    const K = this.know; let had = {}; if (cache) try { had = JSON.parse(fs.readFileSync(cache, 'utf8'))[`${this.name} ${knack}`] ?? {}; } catch { /* first time */ } for (const n in had) K.builtins[n] ??= had[n];
    const texts = new Map(), met = called(terms, texts), want = [...met].map(([n, m]) => [n, new Map([...m].filter(([k]) => !(n in K.builtins) || !(k in K.builtins[n]) && k < 10))]).filter(([, m]) => [...m.values()].reduce((x, y) => x + y, 0) >= min); if (!want.length) return 0;
    const lang = { ...this.lang, rules: K.rules }, found = await new Builtins({ lang }, K.forms, K.builtins).learn(new Map(want), undefined, max, texts, [...met.keys()]), fresh = {}; for (const [n, m] of want) { fresh[n] = { ...had[n], ...Object.fromEntries([...m.keys()].map((k) => [k, {}])), ...found[n] }; K.builtins[n] = { ...K.builtins[n], ...fresh[n] }; }
    if (cache) stash(cache, `${this.name} ${knack}`, fresh); return want.length;
  }
  /** What the language's own wrappers (`@property`, `@dataclass`) and base classes do to what they are given: each is tried on small things. `files`: [{ text, term }]. */
  async wraps(files, cache) {
    const W = this.lang.wraps, K = this.know; if (!W) return; K.wraps ??= {}; let had = {}; try { had = JSON.parse(fs.readFileSync(cache, 'utf8'))[this.name + ' wraps'] ?? {}; } catch { /* first time */ } Object.assign(K.wraps, had); const want = new Map();
    for (const { text, term } of files) { const from = new Map(), imports = (t) => { if (!Array.isArray(t)) return; if (t[0] === 'import') for (const l of t[1]) from.set(l.as, l); t.forEach(imports); }; imports(term);
      const root = (t) => (t[0] === 'var' ? t[1] : t[0] === 'get' ? root(t[1]) : null), full = (t) => { if (t[0] === 'var') { const l = from.get(t[1]); return l ? (l.name === '*' ? l.as : `${l.from}.${l.name}`) : t[1]; } return t[0] === 'get' && root(t) ? `${full(t[1])}.${t[2]}` : null; };
      const go = (t) => { if (!Array.isArray(t)) return; if (t[0] === 'deco') for (const x of t[1]) { const f = x[0] === 'item' ? x[1] : x, d = f[0] === 'call' ? f[1] : f, n = full(d); if (!n || !f.to) continue; const rest = f === d ? '' : text.slice(d.to, f.to), k = n + rest, l = from.get(root(d)); if (!(k in K.wraps)) want.set(k, { use: l ? W.use(l) : '', on: [text.slice(f.from, f.to), ...(rest ? [`${text.slice(d.from, d.to)}(f)`] : [])] }); } t.forEach(go); }; go(term); }
    if (!want.size) return; const jobs = [...want].flatMap(([k, w]) => w.on.flatMap((d) => Object.entries(W.tries).map(([how, [code, ok]]) => ({ k, how, ok, code: `${w.use}\n${code(d)}` })))), got = await new Lab(this.lang).run(jobs.map((j) => j.code)), out = {}; for (const k of want.keys()) out[k] = null; jobs.forEach((j, i) => { if (!out[j.k] && !got[i].err && JSON.stringify(got[i].env.q0) === JSON.stringify(j.ok)) out[j.k] = j.how.replace(/\d$/, ''); });
    Object.assign(K.wraps, out); stash(cache, this.name + ' wraps', out);
  }
  /** A program as one term. */
  read(text) { this.dark = new Set(); return Object.assign(this.node('s', this.syntax.parse(text)), { dark: this.dark }); }
  /** Where every number stands in a program's text, understood or not. */
  numbers(text) { const out = [], c = this.syntax.parse(text).walk(); for (;;) { if (!c.gotoFirstChild()) { const t = c.nodeText; if (/^[\d.]/.test(t) && t.length < 40 && typeof this.value(t) === 'number') out.push([c.startIndex, c.endIndex]); while (!c.gotoNextSibling()) if (!c.gotoParent()) return out; } } }
  miss(key, text) { const m = this.missing.get(key) ?? { n: 0, text: text.slice(0, 60) }; m.n++; this.missing.set(key, m); }
  node(role, node, host) {
    if (node.isMissing || node.type === 'ERROR') return this.mark(['unknown', 'broken'], node); const link = role === 's' && this.lang.modules?.(node, (r, n) => this.node(r, n)); if (link) return this.mark(link, node);
    let c = this.syntax.cut(node), key = `${role}:${c.key}`, live = role === 'e' && this.syntax.live(c), K = this.know; let t = (live ? K.constructs[key + '+'] : null) ?? K.constructs[key];
    if (role === 'i' || !t) t = (host && K.members[`${host}|${key}`]) ?? K.members[key] ?? t;
    if (!t && role === 'p') t = K.constructs['e' + key.slice(1)] ?? K.members['i' + key.slice(1)];
    if (!t) { const d = this.syntax.cut(node, true), k = `${role}:${d.key}`; t = k === key ? null : K.constructs[k] ?? (role === 'p' ? K.members['i' + k.slice(1)] : K.members[k]); if (t) { c = d; key = k; } } if (!t && role === 'n') return node.text;
    const parts = () => c.holes.map((h) => (h.r === 'L' ? h.items.flatMap((x) => [...Array(x.skip ?? 0).fill(['nop']), this.item(x, key)]) : h.r === 't' ? null : h.r === 'n' ? h.node.text : this.node(h.r, h.node, key)));
    if (t?.[0] === '=') return this.mark(['lit', this.value(node.text)], node);
    if (!t) { this.miss(key, node.text); for (const h of c.holes) if (h.r === 'n') this.dark.add(h.node.text); return this.mark(['unknown', node.type, ...loose(parts())], node); }
    if (t[0] === 'nop' && t.length === 1) return this.mark(['nop', ...loose(parts())], node); const r = fill(t, parts()); return this.mark(role === 'p' && (r[0] === 'item' || r[0] === 'param' && !r[2]) ? r[1] : r, node);
  }
  item(x, host) { return this.node(x.r === 'n' || x.r === 't' ? 'i' : x.r, x.node, host); }
  value(text) { return text in this.know.fixed ? this.know.fixed[text] : word(text) ?? { raw: text }; }
  mark(t, node) { if (Array.isArray(t) && t.from === undefined) { t.from = node.startIndex; t.to = node.endIndex; } return t; }
}
