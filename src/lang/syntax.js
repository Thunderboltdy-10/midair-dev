// Takes code apart using a language's published grammar, without knowing the language.
//
// A grammar (tree-sitter: one exists for nearly every language) says which kinds of node there are and
// what may stand in each place. That is enough to cut any program into constructs with holes:
//   `for (const x of list) { go(x) }`   is   for_in_statement( for ( const [name] of [value] ) [body] )
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Language, Parser } from 'web-tree-sitter';

const need = createRequire(import.meta.url); let ready;
const VALUE = /(^|_)(expression|arg|primary|literal|simple_numeric|variable|nonlocal_variable)$/, ACT = /(statement|declaration)$/, SPOT = /^(?!regex).*(^|_)(pattern|lhs|declarator)$/, KIND = /(^|_)(type|type_specifier)$/;
const find = (pkg, file) => { if (!pkg) return fileURLToPath(new URL(`./grammars/${file}`, import.meta.url)); const root = path.dirname(need.resolve(`${pkg}/package.json`)); const f = path.join(root, file); if (fs.existsSync(f)) return f; throw new Error(`midair: ${pkg} has no ${file}`); };

/** `own`: the name of a grammar that comes with midair; otherwise the package it is in. */
export async function grammar({ own, package: pkg, wasm = `${own}.wasm`, types = `${own}.json` }) {
  await (ready ??= Parser.init()); const parser = new Parser(), language = await Language.load(find(pkg, wasm)); parser.setLanguage(language);
  return new Syntax(parser, JSON.parse(fs.readFileSync(find(pkg, types), 'utf8')));
}

export class Syntax {
  constructor(parser, list) {
    this.parser = parser; this.types = new Map(list.filter((t) => t.named).map((t) => [t.type, t])); this.memo = new Map();
    const sub = new Map(list.filter((t) => t.subtypes).map((t) => [t.type, t.subtypes.map((s) => s.type)])), all = (re) => { const out = new Set(); const go = (t) => { if (out.has(t)) return; out.add(t); (sub.get(t) ?? []).forEach(go); }; for (const t of sub.keys()) if (re.test(t)) go(t); return out; };
    this.values = all(VALUE); this.acts = all(ACT); this.spots = all(SPOT); this.kinds = all(KIND); for (const t of list) if (t.named && KIND.test(t.type)) this.kinds.add(t.type); for (const v of this.values) if (ACT.test(v) && !/expression/.test(v)) this.values.delete(v);
    // A block is whatever holds nothing but statements.
    for (const t of list) if (t.named && !t.subtypes && t.children?.multiple && !Object.keys(t.fields ?? {}).length && t.children.types.some((x) => this.acts.has(x.type)) && t.children.types.every((x) => !x.named || this.acts.has(x.type) || this.values.has(x.type) || /^(end|empty)/.test(x.type))) this.acts.add(t.type);
  }
  parse(text) { return this.parser.parse(text).rootNode; }
  slot(kind, field) { const t = this.types.get(kind); return (field ? t?.fields?.[field] : null) ?? t?.children ?? null; }
  /** What a place in a construct is for: a value, a place to store into, a name, a statement, a type. */
  role(kind, field, child) {
    const k = `${kind}.${field}.${child.type}.${child.childCount ? 1 : 0}`; let r = this.memo.get(k); if (r) return r; const s = this.slot(kind, field), T = (s?.types ?? []).filter((x) => x.named).map((x) => x.type), any = (set) => T.some((t) => set.has(t));
    const c = child.type, V = this.values.has(c), leaf = !child.childCount, wide = T.some((t) => this.types.get(t)?.subtypes) || T.filter((t) => this.values.has(t)).length > 3;
    if (this.kinds.has(c) && !(V && any(this.values) && !T.some((t) => KIND.test(t)))) r = 't'; else if (T.some((t) => SPOT.test(t)) && !T.some((t) => /^(_?expression|_arg|_primary)$/.test(t))) r = V || leaf ? 'p' : 'i';
    else if (V && wide) r = 'e'; else if (this.acts.has(c)) r = 's'; else if (V && T.length > 1 && (leaf || T.length > 2)) r = 'e'; else if (leaf) r = 'n'; else r = 'i';
    this.memo.set(k, r); return r;
  }
  /** One construct: its shape as text, and the nodes that fill its holes. */
  cut(node, apart = false) { // `apart`: a pattern inside a pattern is a hole of its own
    const holes = [], key = [], comma = (w) => w?.t !== undefined && w.t.trim() === ','; let last = null, skip = 0;
    const go = (n, d) => { const kids = n.children, W = [];
      for (let i = 0; i < kids.length; i++) { const c = kids[i]; if (c.isExtra || c.type === 'comment') continue; if (!c.isNamed) { W.push({ t: c.text, c, f: n.fieldNameForChild(i) }); continue; }
        if (!c.childCount && (i === 0 || i === kids.length - 1) && kids.length > 1 && /^(\w{0,3}["'`]+|[^\w\s]+)$/.test(c.text) && !/identifier|name/.test(c.type)) { W.push({ t: c.text.replace(/['`]/g, '"').replace(/"+/, '"'), c, f: null }); continue; } // the quotes around a text
        const f = n.fieldNameForChild(i); if (!c.childCount && /^[^\w\s"'`]+$/.test(c.text) && !this.values.has(c.type) && !/identifier|name|pattern|content|fragment/.test(c.type) && !this.slot(n.type, f)?.multiple) { W.push({ t: c.text, c, f }); continue; } // a sign with a name of its own
        W.push({ c, f, r: this.role(n.type, f, c), many: !!this.slot(n.type, f)?.multiple }); }
      for (let i = 0; i < W.length; i++) { const w = W[i]; if (w.t !== undefined) { if (comma(w) && /^[[({]$/.test(W[i - 1 - skip]?.t ?? '') && W.slice(i).some((x) => x.many)) skip++; /* `[, b]`: the first one is left out */ else if (w.t.trim()) key.push(w.t); continue; }
        if (w.many && (w.r !== 't')) { const items = [w]; let sep = null, j = i + 1; w.skip = skip; skip = 0; for (; j < W.length; j++) { const x = W[j]; if (x.t !== undefined) { if (comma(x) && comma(W[j + 1]) && W.slice(j).some((y) => y.many)) { skip++; continue; } if (/^[,;]$/.test(x.t.trim()) || !x.t.trim()) { if (W[j + 1]?.c && W[j + 1].t === undefined && W[j + 1].f === w.f) { sep ??= x.t; continue; } } break; } if (x.f !== w.f || !x.many) break; x.skip = skip; skip = 0; items.push(x); }
          const plain = items.length > 1 || !W.some((x, q) => x.t === undefined && x.many && (q < i || q >= j)); // `a < b < c` has its signs in between: those are separate holes
          if (plain) { while (W[j - 1]?.t !== undefined && j - 1 > i) j--; holes.push({ r: 'L', items: items.map((x) => ({ r: x.r, node: x.c, ...(x.skip ? { skip: x.skip } : {}) })), from: items[0].c.startIndex, to: items.at(-1).c.endIndex, sep }); key.push('[*]'); i = j - 1; continue; } }
        if (w.r === 'i' && w.c.childCount && d < 6 && !(apart && SPOT.test(w.c.type))) { key.push(w.c.type + '('); go(w.c, d + 1); key.push(')'); } else { const r = apart && w.r === 'i' && w.c.childCount ? 'p' : w.r; holes.push({ r, node: w.c, from: w.c.startIndex, to: w.c.endIndex }); key.push(r === 't' ? '<type>' : `[${r}]`); } } };
    if (!node.childCount && node.isNamed) { holes.push({ r: 'n', node, from: node.startIndex, to: node.endIndex }); key.push('[n]'); } else go(node, 0);
    return { kind: node.type, key: `${node.type}(${key.join(' ')})`, holes, node, last };
  }
  /** A text with values in it, `Hello ${name}`, is not the same thing as a plain one. */
  live(c) { return c.holes.some((h) => h.r === 'L' && !h.items.some((x) => /[esp]/.test(x.r)) && h.items.some((x) => this.cut(x.node).holes.some((y) => /[es]/.test(y.r))) && h.items.some((x) => !x.node.childCount)); }
  /** Every construct in a program, smallest example first. */
  constructs(text, into = new Map()) {
    const root = this.parse(text), seen = (role, node, inside) => { if (node.isMissing || node.type === 'ERROR') return; const c = this.cut(node), k = `${role}:${c.key}${role === 'e' && this.live(c) ? '+' : ''}`; c.role = role; c.inside = inside; let g = into.get(k); if (!g) into.set(k, g = { role, key: k, kind: node.type, n: 0, best: [], homes: new Set(), apart: `${role}:${this.cut(node, true).key}` }); g.n++; if (inside) g.homes.add(inside); if (c.holes[0]?.r === 'n' && c.holes.length > 1) { const t = c.holes[0].node.text; (g.names ??= new Map()).set(t, (g.names.get(t) ?? 0) + 1); }
      const size = node.endIndex - node.startIndex; if (!node.hasError && !c.holes.some((h) => h.items?.some((x) => x.skip)) && (g.best.length < 6 || size < g.best.at(-1).size)) { g.best.push({ text: node.text, size, holes: c.holes.map((h) => ({ ...h, node: undefined, from: h.from - node.startIndex, to: h.to - node.startIndex, text: h.node?.text, own: h.r === 'e' || h.r === 's' ? `${h.r}:${this.cut(h.node).key}` : undefined, gap: h.items?.length > 1 && !h.sep ? node.text.slice(h.items[0].node.endIndex - node.startIndex, h.items[1].node.startIndex - node.startIndex) : undefined, items: h.items?.map((x) => ({ r: x.r, text: x.node.text, key: x.r === 'e' || x.r === 's' || x.r === 'p' ? undefined : `i:${this.cut(x.node).key}`, own: x.r === 'e' || x.r === 's' ? `${x.r}:${this.cut(x.node).key}` : undefined })) })), col: node.startPosition.column, inside }); g.best.sort((x, y) => x.size - y.size); g.best.length = Math.min(6, g.best.length); }
      for (const h of c.holes) if (h.r === 'L') { for (const x of h.items) seen(x.r === 'n' || x.r === 't' ? 'i' : x.r === 'p' ? 'p' : x.r, x.node, k); } else if (h.r !== 't' && h.r !== 'n') seen(h.r, h.node, k); };
    seen('s', root, null); return into;
  }
}
