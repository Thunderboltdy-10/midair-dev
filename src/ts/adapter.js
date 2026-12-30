// The TypeScript adapter: reads a project into a program map, compiles it so it can be
// updated later, and compiles update files.
import ts from 'typescript';
import path from 'node:path';
import fs from 'node:fs';
import { LEVEL } from '../runtime/core.js';
import { createHash } from 'node:crypto';
import { Flow } from './flow.js';
import { TypeTable } from './types.js';
import { Side } from './side.js';
import { Wire } from './wire.js';
import { Speller, keyName } from './spell.js';
import { factsOf } from '../lang/facts.js';
import { frameworks } from '../frameworks/index.js';
import { isTree, maybe } from '../core/types.js';

const K = ts.SyntaxKind;
const hash = (s) => createHash('sha256').update(s).digest('hex').slice(0, 16);
const q = JSON.stringify;
const CODE = { f: [], y: 'unknown' }; // a function that is part of the program
const has = (n, k) => !!n.modifiers?.some((m) => m.kind === k);
const isFnLike = (n) => ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) || ts.isMethodDeclaration(n) || ts.isConstructorDeclaration(n) || ts.isAccessor(n);
const SYNC_CALLBACKS = new Set(['map', 'filter', 'forEach', 'reduce', 'reduceRight', 'some', 'every', 'find', 'findIndex', 'findLast', 'findLastIndex', 'sort', 'toSorted', 'flatMap', 'from', 'replace', 'replaceAll', 'groupBy', 'parse', 'stringify']);
// Built-in types whose methods of those names call back before they return.
const SYNC_TYPES = /^(Readonly)?(Array|Map|Set)(Constructor)?$|^(String|ObjectConstructor|JSON|Headers|FormData|URLSearchParams|NodeListOf|DOMTokenList|\w+Array(Constructor)?)$/;
const MUTATORS = new Set(['push', 'pop', 'shift', 'unshift', 'splice', 'sort', 'reverse', 'fill', 'set', 'add', 'delete', 'clear', 'copyWithin']);
const PURE_NEW = new Set(['Map', 'Set', 'WeakMap', 'WeakSet', 'Array', 'Object', 'RegExp', 'URLSearchParams']);
const unwrap = (e) => { while (e && (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isSatisfiesExpression(e) || ts.isNonNullExpression(e) || ts.isTypeAssertionExpression(e))) e = e.expression; return e; };

const libs = new Map();
/** `given`: what a bundler said about the project: files that only exist once a framework's own compiler has written them, and where imports lead. */
export function openProject(configFile, given) {
  const root = path.dirname(path.resolve(configFile));
  const cfg = ts.getParsedCommandLineOfConfigFile(configFile, { noEmit: true }, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: (d) => { throw new Error(ts.flattenDiagnosticMessageText(d.messageText, '\n')); } });
  if (given) Object.assign(cfg.options, { allowJs: true, checkJs: false, given });
  const options = { ...cfg.options, noEmit: true }, host = ts.createCompilerHost(options, true), load = host.getSourceFile;
  host.getSourceFile = (f, o, ...r) => { // library types do not change between releases
    if (!/\.d\.[cm]?ts$/.test(f)) return load(f, o, ...r);
    const k = f + JSON.stringify(o); if (!libs.has(k)) libs.set(k, load(f, o, ...r)); return libs.get(k);
  };
  // A JSON file is code that happens to be written in another way: a change to it travels like any other change.
  if (!options.composite) { options.resolveJsonModule ??= true; const seen = ts.createModuleResolutionCache(root, (x) => x, options); host.resolveModuleNameLiterals = (l, file, redirect, o, sf) => l.map((x) => ({ resolvedModule: given?.of(x.text, file) ?? asCode(ts.resolveModuleName(x.text, file, o, host, seen, redirect, ts.getModeForUsageLocation(sf, x, o)).resolvedModule, root) })); }
  const has = host.fileExists.bind(host), text = host.readFile.bind(host), json = (f) => f.endsWith('.json.ts') && !has(f) && has(f.slice(0, -3)); host.fileExists = (f) => given?.texts.has(f) || has(f) || json(f); host.readFile = (f) => given?.texts.get(f) ?? (json(f) ? jsonCode(text(f.slice(0, -3))) : text(f));
  const program = ts.createProgram(given ? [...given.files, ...cfg.fileNames.filter((f) => f.endsWith('.d.ts'))] : cfg.fileNames, options, host);
  return { root, program, options: cfg.options };
}
const asCode = (r, root) => (r?.extension === '.json' && !/[\\/]node_modules[\\/]/.test(r.resolvedFileName) && !path.relative(root, r.resolvedFileName).startsWith('..') ? { resolvedFileName: r.resolvedFileName + '.ts', extension: '.ts', isExternalLibraryImport: false } : r);
function jsonCode(text) {
  let o; try { o = JSON.parse(text); } catch { return `export default ${text};`; }
  const names = o && typeof o === 'object' && !Array.isArray(o) && text.length < 1e5 ? Object.keys(o).filter((k) => /^[A-Za-z_$][\w$]*$/.test(k) && ts.identifierToKeywordKind(ts.factory.createIdentifier(k)) === undefined) : [];
  return `export default ${text};\n${names.map((k) => `export const ${k} = ${JSON.stringify(o[k])};\n`).join('')}`;
}
const caches = new WeakMap(), resolve = (name, from, options) => { const g = options.given?.of(name, from); if (g) return g; let c = caches.get(options); if (!c) caches.set(options, c = ts.createModuleResolutionCache(ts.sys.getCurrentDirectory(), (x) => x, options)); return asCode(ts.resolveModuleName(name, from, options, ts.sys, c).resolvedModule, options.configFilePath ? path.dirname(options.configFilePath) : ts.sys.getCurrentDirectory()); };
/** How a package or picture is named in the file that uses it. */
const given1 = (a, st, to) => (a.options.given.keep ? st.moduleSpecifier.text : to.pkg);
/** Files another file names: imports, `import()` and `new URL('./x.ts', import.meta.url)`. `null` in the list: a name only known while the program runs. */
export function links(sf, program, options) {
  const checker = program.getTypeChecker(), out = new Set(), started = new Set(), now = new Set(); // `now`: those that are loaded together with it
  const to = (name, out) => { const r = resolve(name, sf.fileName, options), f = r && program.getSourceFile(r.resolvedFileName); if (f) out.add(f); };
  const any = (e) => { const t = checker.getTypeAtLocation(e), all = t.isUnion() ? t.types : [t]; if (all.every((x) => x.isStringLiteral())) all.forEach((x) => to(x.value, out)); else out.add(null); };
  const go = (n) => {
    if ((ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) && n.moduleSpecifier) { to(n.moduleSpecifier.text, out); if (!n.importClause?.isTypeOnly && !n.isTypeOnly) to(n.moduleSpecifier.text, now); return; }
    if (ts.isImportTypeNode(n) && ts.isLiteralTypeNode(n.argument)) to(n.argument.literal.text, out);
    if (ts.isCallExpression(n) && n.expression.kind === K.ImportKeyword && n.arguments[0]) any(n.arguments[0]);
    const u = metaUrl(n); if (u) to(u, started);
    ts.forEachChild(n, go);
  };
  go(sf); return { out, started, now };
}
/** The file in `new URL('./worker.ts', import.meta.url)`. */
const metaUrl = (n) => ts.isNewExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'URL' && n.arguments?.length === 2 && ts.isStringLiteralLike(n.arguments[0]) && /^\.\.?\//.test(n.arguments[0].text)
  && ts.isPropertyAccessExpression(n.arguments[1]) && n.arguments[1].name.text === 'url' && ts.isMetaProperty(n.arguments[1].expression) ? n.arguments[0].text : null;
/** The files that belong to the program. Tests, and what only tests use, never travel to a running copy. */
function belonging(files, { program, root, options, entry, only }) {
  const id = (f) => path.relative(root, f.fileName).replaceAll('\\', '/'), start = files.filter((f) => entry.includes(id(f)));
  const all = new Map(files.map((f) => [f, links(f, program, options)])), next = new Map([...all].map(([f, l]) => [f, new Set([...l.out, ...l.started])])), blind = [];
  const reach = (from) => { const seen = new Set(from), todo = [...from]; for (const f of todo) for (const g of next.get(f)) if (g === null) blind.push(id(f)); else if (next.has(g) && !seen.has(g)) { seen.add(g); todo.push(g); } return seen; };
  const test = (f) => /(^|\/)(__tests__|__mocks__)\/|[.-](test|spec)\.[cm]?[jt]sx?$/.test(id(f)) || f.statements.some((s) => ts.isImportDeclaration(s) && /^(node:test|vitest|@jest\/globals|@playwright\/test)$/.test(s.moduleSpecifier.text));
  const used = new Set([...next].flatMap(([f, s]) => [...s].filter((g) => g !== f)));
  let keep = reach(only ? start : [...start, ...files.filter((f) => !used.has(f) && !test(f))]);
  if (!only || blind.length) { const t = reach(files.filter((f) => test(f) && !keep.has(f))); keep = new Set(files.filter((f) => keep.has(f) || !t.has(f))); }
  // A worker is a program of its own: it shares files with this one, but not everything that runs here runs there.
  const parts = [], own = [...start, ...files.filter((f) => keep.has(f) && !used.has(f))], begun = [...new Set([...all].flatMap(([f, l]) => (keep.has(f) ? [...l.started] : [])))].filter((f) => files.includes(f));
  if (begun.length) for (const l of [own, ...begun.map((f) => [f])]) { const seen = new Set(l), todo = [...l]; for (const f of todo) for (const g of all.get(f).out) if (g && all.has(g) && !seen.has(g)) { seen.add(g); todo.push(g); } parts.push({ starts: l.map(id), files: [...seen].map(id) }); }
  return { files: files.filter((f) => keep.has(f) || !ts.isExternalModule(f)), parts };
}
/** 'app/render/**' or 'app/ui/*.ts' */
const glob = (g) => { const r = new RegExp('^' + g.split('**').map((x) => x.split('*').map((y) => y.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*')).join('.*') + '$'); return (f) => r.test(f); };
export function typeErrors(program) {
  return ts.getPreEmitDiagnostics(program).filter((d) => d.category === ts.DiagnosticCategory.Error)
    .map((d) => (d.file ? `${path.basename(d.file.fileName)}:${d.file.getLineAndCharacterOfPosition(d.start).line + 1} ` : '') + ts.flattenDiagnosticMessageText(d.messageText, ' '));
}

/** TypeScript works most answers out again each time. Many parts of midair ask the same ones. */
function remembering(checker) {
  const c = Object.create(checker), none = Symbol();
  for (const k of ['getTypeAtLocation', 'getSymbolAtLocation', 'getContextualType', 'getResolvedSignature', 'getShorthandAssignmentValueSymbol', 'getAliasedSymbol', 'getTypeOfSymbol', 'getNonNullableType']) {
    const m = new Map(), f = checker[k]; c[k] = (n, more) => { if (n === undefined || more !== undefined) return f(n, more); let r = m.get(n); if (r === undefined) m.set(n, r = f(n) ?? none); return r === none ? undefined : r; };
  }
  return c;
}

export class Adapter {
  constructor({ program, root, options, entry, only }, prev, version, decisions = {}, contract = null) {
    Object.assign(this, { program, root, options, prev, version, decisions });
    this.checker = remembering(program.getTypeChecker());
    this.printer = ts.createPrinter({ removeComments: true });
    this.files = program.getSourceFiles().filter((f) => !f.isDeclarationFile && !program.isSourceFileFromExternalLibrary(f) && !path.relative(root, f.fileName).startsWith('..') && !f.fileName.endsWith('.json'));
    if (entry) { const all = this.files; const r = belonging(all, { program, root, options, entry, only }); this.files = r.files; this.parts = r.parts; this.leftOut = all.length - this.files.length; }
    // A renewed file counts as a new one: it is loaded next to the old one, which keeps running until the program lets go of it.
    this.places = { ...prev?.places }; // the same file keeps its number, so what did not change is written the same
    this.renewed = { ...prev?.renewed }; const again = (decisions.renew ?? []).map((g) => ({ g, is: glob(g) })), had = new Set(Object.keys(prev?.modules ?? {}));
    this.mods = this.files.map((sf, i) => {
      const file = path.relative(root, sf.fileName).replaceAll('\\', '/'), hit = again.filter((x) => x.is(file)); for (const x of hit) x.used = true;
      if (hit.length && had.has(this.renewed[file] ? `${file}@${this.renewed[file]}` : file)) this.renewed[file] = version;
      return { sf, i: this.places[file] ??= Object.keys(this.places).length, file, id: this.renewed[file] ? `${file}@${this.renewed[file]}` : file };
    });
    for (const x of again) if (!x.used) throw new Error(`'renew' names ${x.g}, but no file of the program fits`);
    this.modOf = new Map(this.mods.map((m) => [m.sf, m]));
    this.modules = {};
    this.fns = new Map();      // function node -> info
    this.scopes = new Map();   // scope node -> info
    this.classes = new Map();  // plain top-level class node -> info
    this.units = {}; this.shapes = {}; this.shapeNodes = new Map(); this.unitNodes = new Map();
    this.privates = new Map(); this.warnings = []; this.carried = new Map(); this.passing = new Map(); this.kept1 = new Set(); // constants that others may hold on to
    this.made = new Map(); this.by = new Map(); this.lits = new Map(); this.flown = new Map(); this.spell = new Speller(this); this.plain = new Map(); this.enums = new Map();
    this.ids = { ...prev?.ids }; this.next = prev?.next ?? 0;
    this.pending = structuredClone(prev?.pending ?? {});
    for (const m of this.mods) for (const st of m.sf.statements) if ((ts.isImportDeclaration(st) && !st.importClause?.isTypeOnly || ts.isExportDeclaration(st) && !st.isTypeOnly) && st.moduleSpecifier) this.locate(st.moduleSpecifier.text, m.sf);
    for (const m of this.mods) this.#scan(m);
    for (const m of this.mods) this.#captures(m);
    for (const m of this.mods) this.#name(m);
    for (const m of this.mods) this.#makers(m);
    this.#unnamed();
    for (const [n, x] of this.made) this.#madeShape(n, x);
    for (const [n, x] of this.plain) this.#plainShape(n, x);
    for (const m of this.mods) for (const st of m.sf.statements) if (ts.isInterfaceDeclaration(st) || ts.isTypeAliasDeclaration(st) || this.classes.has(st)) this.#shape(m, st);
    if (contract) this.wire = new Wire(this, contract); // data that is saved, or exchanged with other programs
    for (const m of this.mods) this.#collect(m);
    this.#portability();
    this.flow = new Flow(this); this.#follow();
    this.side = new Side(this); for (const id in this.facts) { const r = this.side.facts(id); if (r) this.facts[id].again = r; }
  }
  text(n) { return this.#text(n); }
  /**
   * What the program stores and does with it is found by following its meaning (src/lang): the compiler takes the types out,
   * and the type checker says what each place holds. Plain JavaScript has no types; there the data itself shows where it lives.
   */
  #follow() {
    const plain = new Set(this.mods.filter((m) => /\.[cm]?jsx?$/.test(m.file)).map((m) => m.id)), modules = path.join(this.root, 'node_modules'), options = { ...this.options, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext, sourceMap: false, inlineSourceMap: false, declaration: false, composite: false, verbatimModuleSyntax: false }, links = {};
    this.table = new TypeTable(this.flow); const { texts, types } = this.table.all(this.mods, options, plain);
    for (const m of this.mods) { const l = links[m.id] = {}; for (const st of m.sf.statements) if ((ts.isImportDeclaration(st) || ts.isExportDeclaration(st)) && st.moduleSpecifier) { const to = this.locate(st.moduleSpecifier.text, m.sf).m; if (to) l[st.moduleSpecifier.text] = to.id; } }
    const { facts, heap, blind: dark, paths, sites, unknown, gaveUp } = factsOf('javascript', texts, { links, types, cache: fs.existsSync(modules) ? path.join(modules, '.cache/midair') : null }); this.unknown = unknown; this.sites = sites;
    if (gaveUp.length) this.warnings.push(`${gaveUp.slice(0, 3).join(', ')}: too much to follow in full, so midair asks when numbers there change`);
    // Where plain code is concerned, the program map says what a variable is called at run time.
    const local = new Map(); for (const s of this.scopes.values()) if (plain.has(s.mod?.id ?? s.id.slice(0, s.id.indexOf('#')))) for (const n of s.names.keys()) { const k = `${s.id.replace(/:\w+:\d+$/, '')}~${n}`; local.set(k, local.has(k) ? null : { scope: s.id, name: n }); }
    const near = (f) => { if (this.units[f]) return [f]; let u = f; while (u.length > 0 && !this.units[u]) { const i = Math.max(u.lastIndexOf('/'), u.lastIndexOf('.', u.length)); if (i <= u.indexOf('#')) return []; u = u.slice(0, i); } return [u, ...Object.keys(this.units).filter((x) => x.startsWith(u + '/'))]; };
    const waits = new Set([...this.fns.values()].filter((f) => f.live && f.async && f.awaits).map((f) => f.key)); // only these can be holding a value when the switch happens
    this.facts = facts; for (const f of Object.values(facts)) f.via = [...new Set(f.via.flatMap(near))].filter((u) => waits.has(u));
    const priv = new Set(this.privates.values()), blind = new Set(Object.values(heap.steps).flat().filter(([k]) => k[0] === '#' && !priv.has(k.slice(1))).map(([, to]) => to)); for (const c of blind) for (const [, to] of heap.steps[c] ?? []) blind.add(to); for (const id in facts) if (blind.has(facts[id].at?.cell)) facts[id].at = null; // private to a class that midair does not open
    if (!plain.size) return; const at = (p) => plain.has(p.split('#')[0]) || [...plain].some((m) => p.startsWith(m + '/')); this.dark = Object.fromEntries(Object.entries(dark).filter(([p]) => at(p))); this.paths = paths.filter(at); this.heap = heap; this.locals = Object.fromEntries([...local].filter(([k, x]) => x && heap.roots[k]));
  }

  /** Every node that is not a type, in order, and the kinds that are looked for most. Walking the tree is slow, and many parts need to. */
  nodes(m) {
    if (m.nodes) return m.nodes; const l = m.nodes = { all: [], refs: [], calls: [], props: [], expr: [] };
    const v = (n) => {
      if (ts.isTypeNode(n) && !ts.isExpressionWithTypeArguments(n) || ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n)) return; l.all.push(n);
      if (n.kind === K.Identifier) { if (this.isRef(n)) { l.refs.push(n); l.expr.push(n); } } else if (ts.isExpression(n)) { l.expr.push(n); if (n.kind === K.CallExpression || n.kind === K.NewExpression) l.calls.push(n); else if (n.kind === K.PropertyAccessExpression) l.props.push(n); }
      ts.forEachChild(n, v);
    }; v(m.sf); return l;
  }
  // ---- symbols ----------------------------------------------------------------

  sym(id) {
    const p = id.parent;
    let s = ts.isShorthandPropertyAssignment(p) && p.name === id ? this.checker.getShorthandAssignmentValueSymbol(p) : this.checker.getSymbolAtLocation(id);
    return s;
  }
  real(s) { return s && s.flags & ts.SymbolFlags.Alias ? this.checker.getAliasedSymbol(s) : s; }
  /** Is this identifier a use of a variable (not a name, label, or type)? */
  isRef(n) {
    if (!ts.isIdentifier(n)) return false;
    const p = n.parent;
    if (ts.isPropertyAccessExpression(p)) return p.expression === n;
    if (ts.isQualifiedName(p) || ts.isPropertyAssignment(p) && p.name === n) return false;
    if (ts.isShorthandPropertyAssignment(p)) return p.name === n || p.objectAssignmentInitializer === n;
    if (ts.isBindingElement(p)) return p.initializer === n;
    if ((ts.isVariableDeclaration(p) || ts.isParameter(p) || ts.isPropertyDeclaration(p) || ts.isEnumMember(p))) return p.initializer === n;
    if (isFnLike(p) && p.name === n) return false;
    if (ts.isClassLike(p) || ts.isEnumDeclaration(p) || ts.isModuleDeclaration(p) || ts.isLabeledStatement(p) || ts.isBreakOrContinueStatement(p) || ts.isMetaProperty(p)) return false;
    if (ts.isImportSpecifier(p) || ts.isImportClause(p) || ts.isNamespaceImport(p) || ts.isExportSpecifier(p) || ts.isNamespaceExport?.(p)) return false;
    if (ts.isJsxAttribute(p) || ts.isJsxNamespacedName?.(p)) return false;
    if ((ts.isJsxOpeningLikeElement(p) || ts.isJsxClosingElement(p)) && p.tagName === n) return !/^[a-z]/.test(n.text);
    return true;
  }
  /** Where a variable lives: {scope: node} | {module} | null for globals and built-ins. */
  home(s) {
    const d = s?.valueDeclaration ?? s?.declarations?.[0];
    if (!d || !this.modOf.has(d.getSourceFile())) return null;
    if (ts.isExportAssignment(d)) return { module: this.modOf.get(d.getSourceFile()), decl: d, kind: 'c' };
    let n = d;
    while (ts.isBindingElement(n) || ts.isObjectBindingPattern(n) || ts.isArrayBindingPattern(n)) n = n.parent;
    if (ts.isParameter(n)) return { scope: n.parent, decl: d, kind: 'v' };
    if (ts.isFunctionExpression(n) || ts.isClassExpression(n)) return { scope: n, decl: d, kind: 'c', self: true };
    let kind = 'c', isVar = false;
    if (ts.isVariableDeclaration(n)) {
      if (ts.isCatchClause(n.parent)) return { scope: n.parent.block, decl: d, kind: 'v' };
      const l = n.parent; kind = l.flags & ts.NodeFlags.Const ? 'c' : 'v'; isVar = !(l.flags & ts.NodeFlags.BlockScoped);
      if (!isVar && (ts.isForStatement(l.parent) || ts.isForInStatement(l.parent) || ts.isForOfStatement(l.parent))) return { scope: l.parent, decl: d, kind };
    } else if (!ts.isFunctionDeclaration(n) && !ts.isClassDeclaration(n) && !ts.isEnumDeclaration(n) && !ts.isModuleDeclaration(n)) return null;
    let c = n.parent;
    while (c && !ts.isSourceFile(c) && !isFnLike(c) && !(!isVar && (ts.isBlock(c) && !isFnLike(c.parent) || ts.isCaseBlock(c) || ts.isModuleBlock(c)))) c = c.parent;
    return ts.isSourceFile(c) ? { module: this.modOf.get(c), decl: d, kind } : { scope: c, decl: d, kind };
  }

  // ---- pass 1: which functions can be replaced while running --------------------

  #scan(m) {
    const visit = (n, fn, inert) => {
      if (ts.isTypeNode(n) || ts.isInterfaceDeclaration(n)) return;
      if (ts.isClassLike(n)) {
        const plain = ts.isClassDeclaration(n) && ts.isSourceFile(n.parent) && !has(n, K.DeclareKeyword);
        if (plain) this.classes.set(n, { node: n, mod: m, name: n.name?.text ?? '$default' });
        else inert = true;
      }
      if (ts.isModuleDeclaration(n) || ts.isDecorator(n) || ts.isClassStaticBlockDeclaration(n)) inert = true;
      if (isFnLike(n) && n.body) {
        const info = { node: n, mod: m, parent: fn, live: !inert && this.#replaceable(n), free: new Map(), refs: new Set(), shapes: {}, awaits: false, endless: false, async: has(n, K.AsyncKeyword), gen: !!n.asteriskToken };
        this.fns.set(n, info);
        for (const p of n.parameters) visit(p, info, true);
        visit(n.body, info, inert);
        return;
      }
      if (fn && (ts.isAwaitExpression(n) || ts.isForOfStatement(n) && n.awaitModifier)) fn.awaits = true;
      ts.forEachChild(n, (c) => visit(c, fn, inert));
    };
    visit(m.sf, null, false);
  }
  /** A switch happens between tasks. Can this function still be waiting to be called by then? */
  #brief(n, async) {
    if (has(n, K.AsyncKeyword) && !async || n.asteriskToken) return false;
    if (ts.isArrowFunction(n) || ts.isFunctionExpression(n)) {
      let x = n; while (ts.isParenthesizedExpression(x.parent)) x = x.parent; const p = x.parent;
      if (ts.isCallExpression(p) || ts.isNewExpression(p)) return p.expression === x ? x === n : this.#consumed(x);
      if (!ts.isVariableDeclaration(p) || p.initializer !== x || !ts.isIdentifier(p.name) || !(p.parent.flags & ts.NodeFlags.Const)) return false;
      return this.#passing(p.name, p);
    }
    return ts.isFunctionDeclaration(n) && !!n.name && this.#passing(n.name, n);
  }
  /** A local function that is only ever called, never kept. */
  #passing(name, d) {
    const own = ts.findAncestor(d.parent, isFnLike); if (!own || has(own, K.AsyncKeyword) || own.asteriskToken) return false;
    const s = this.checker.getSymbolAtLocation(name); if (!s || s.declarations.length > 1) return false; if (this.passing.has(s)) return this.passing.get(s);
    this.passing.set(s, true); const ok = this.everyUse(s).every((u) => this.#onlyCalled(u, own)); this.passing.set(s, ok); return ok;
  }
  /** Is this use of a function a call, in code that runs while `own` does? */
  #onlyCalled(u, own) {
    for (let f = ts.findAncestor(u.parent, isFnLike); f && f !== own; f = ts.findAncestor(f.parent, isFnLike)) if (!this.#brief(f)) return false;
    let x = u; while (ts.isParenthesizedExpression(x.parent) || ts.isNonNullExpression(x.parent)) x = x.parent; const p = x.parent;
    if (ts.isTypeOfExpression(p) || ts.isIfStatement(p) || ts.isPrefixUnaryExpression(p)) return true;
    return ts.isCallExpression(p) && (p.expression === x || this.#consumed(x)) || ts.isNewExpression(p) && p.expression !== x && this.#consumed(x);
  }
  /** An argument that is used up before the call returns. */
  #consumed(x) {
    const p = x.parent, i = p.arguments?.indexOf(x) ?? -1; if (i < 0 || p.arguments.some((a) => ts.isSpreadElement(a) || this.#mentions(a, (y) => ts.isAwaitExpression(y) || ts.isYieldExpression(y)))) return false;
    if (ts.isIdentifier(p.expression) && (ts.isNewExpression(p) ? p.expression.text === 'Promise' : p.expression.text === 'queueMicrotask')) return !this.modOf.has(this.sym(p.expression)?.valueDeclaration?.getSourceFile());
    if (ts.isNewExpression(p)) return false;
    if (ts.isPropertyAccessExpression(p.expression) && SYNC_CALLBACKS.has(p.expression.name.text)) {
      const t = this.checker.getTypeAtLocation(p.expression.expression); if (this.checker.isArrayType(t) || this.checker.isTupleType(t)) return true;
      const d = this.checker.getSymbolAtLocation(p.expression.name)?.valueDeclaration; return !!d && !this.modOf.has(d.getSourceFile()) && ts.isInterfaceDeclaration(d.parent) && SYNC_TYPES.test(d.parent.name.text);
    }
    const f = this.#callee1(p.expression); if (!f || has(f, K.AsyncKeyword) || f.asteriskToken) return false;
    const q = f.parameters[i + (f.parameters[0]?.name.getText() === 'this' ? 1 : 0)]; if (!q || q.dotDotDotToken || !ts.isIdentifier(q.name) || this.#mentions(f.body, (y) => ts.isIdentifier(y) && y.text === 'arguments')) return false;
    if (this.passing.has(q)) return this.passing.get(q);
    this.passing.set(q, true); const ok = this.everyUse(this.checker.getSymbolAtLocation(q.name)).every((u) => this.#onlyCalled(u, f)); this.passing.set(q, ok); return ok;
  }
  /** The project function a call certainly leads to. */
  #callee1(e) {
    e = unwrap(e); if (!ts.isIdentifier(e)) return null; const d = this.real(this.sym(e))?.valueDeclaration; if (!d || !this.modOf.has(d.getSourceFile())) return null;
    if (ts.isFunctionDeclaration(d)) return d.body ? d : d.parent.statements?.find((x) => ts.isFunctionDeclaration(x) && x.body && x.name?.text === d.name?.text) ?? null;
    if (!ts.isVariableDeclaration(d) || !(d.parent.flags & ts.NodeFlags.Const) || !d.initializer) return null; const f = unwrap(d.initializer); return ts.isArrowFunction(f) || ts.isFunctionExpression(f) ? f : null;
  }
  #replaceable(n) {
    // Functions that are gone before the call that made them returns need no slot of their own.
    if (this.#brief(n)) return false;
    if ((ts.isArrowFunction(n) || ts.isFunctionExpression(n)) && ts.isParenthesizedExpression(n.parent) && ts.isCallExpression(n.parent.parent) && n.parent.parent.expression === n.parent) return false;
    if (ts.isObjectLiteralExpression(n.parent) && this.#mentions(n.body, (x) => x.kind === K.SuperKeyword)) return false;
    if (ts.isArrowFunction(n) && this.#mentions(n.body, (x) => x.kind === K.SuperKeyword || ts.isMetaProperty(x) && x.keywordToken === K.NewKeyword || ts.isIdentifier(x) && x.text === 'arguments' && this.isRef(x))) return false;
    return true;
  }
  /** Search a function body without entering nested regular functions. */
  #mentions(n, test) {
    let hit = false;
    const v = (x) => { if (hit) return; if (test(x)) { hit = true; return; } if (isFnLike(x) && !ts.isArrowFunction(x) || ts.isClassLike(x)) return; ts.forEachChild(x, v); };
    v(n); return hit;
  }

  // ---- pass 2: which variables each function shares --------------------------------

  #path(n, top) { const r = []; for (let x = n.parent; x && x !== top; x = x.parent) if (this.fns.has(x)) r.push(this.fns.get(x)); return r; }
  #captures(m) {
    const each = (f) => this.nodes(m).refs.forEach(f);
    // First rule out functions whose variables live where no accessor can be placed.
    each((n) => {
      const h = this.home(this.real(this.sym(n)));
      if (!h?.scope || h.self) return;
      const S = h.scope;
      let bad = ts.isCaseBlock(S) || ts.isModuleBlock(S);
      if (!bad && (ts.isForStatement(S) || ts.isForOfStatement(S) || ts.isForInStatement(S))) { let x = n; while (x.parent !== S) x = x.parent; bad = x !== S.statement; }
      if (!bad && isFnLike(S)) { let x = n; while (x.parent !== S) x = x.parent; bad = x !== S.body; }
      if (bad) for (const f of this.#path(n, S)) f.live = false;
    });
    each((n) => {
      const s = this.sym(n), h = this.home(this.real(s));
      if (!h?.scope || h.self) return;
      for (const f of this.#path(n, h.scope)) if (f.live) {
        f.free.set(n.text, h);
        let sc = this.scopes.get(h.scope);
        if (!sc) this.scopes.set(h.scope, sc = { node: h.scope, mod: m, names: new Map() });
        sc.names.set(n.text, h);
      }
    });
    // Every function that contains replaceable ones gets a scope, so later versions can add variables to it.
    for (const f of this.fns.values()) if (f.mod === m && f.live) {
      let p = f.node.parent; while (p && !isFnLike(p)) { if (ts.isPropertyDeclaration(p)) p = null; else p = p.parent; }
      const o = p && this.fns.get(p);
      if (o && o.live && !this.scopes.has(p)) this.scopes.set(p, { node: p, mod: m, names: new Map() });
    }
  }
  /** Nearest scope accessor visible where `n` is written. */
  scopeAt(n) {
    let prev = n;
    for (let x = n.parent; x; prev = x, x = x.parent) {
      if (ts.isPropertyDeclaration(x)) return null;
      const s = this.scopes.get(x);
      if (!s) continue;
      if (isFnLike(x) && prev !== x.body) continue;
      if ((ts.isForStatement(x) || ts.isForInStatement(x) || ts.isForOfStatement(x)) && prev !== x.statement) continue;
      return s;
    }
    return null;
  }

  // ---- pass 3: names that stay the same from version to version ---------------------

  #local(n) {
    const p = n.parent;
    if (ts.isConstructorDeclaration(n)) return 'constructor';
    if (ts.isAccessor(n)) return (n.kind === K.GetAccessor ? 'get ' : 'set ') + n.name.getText();
    if (n.name) return n.name.getText();
    if (ts.isVariableDeclaration(p) || ts.isPropertyAssignment(p) || ts.isPropertyDeclaration(p)) return p.name.getText();
    if (ts.isBinaryExpression(p) && p.operatorToken.kind === K.EqualsToken) return p.left.getText().replace(/\s+/g, '');
    if (ts.isCallExpression(p) || ts.isNewExpression(p)) {
      const lit = p.arguments?.find((a) => ts.isStringLiteralLike(a));
      return `${p.expression.getText().replace(/\s+/g, '').slice(0, 60)}(${lit ? lit.text : ''})@${p.arguments?.indexOf(n) ?? 0}`;
    }
    if (ts.isReturnStatement(p) || ts.isArrowFunction(p)) return 'return';
    if (ts.isExportAssignment(p) || ts.isFunctionDeclaration(n)) return '$default';
    if (ts.isJsxExpression(p) && ts.isJsxAttribute(p.parent)) return '<' + p.parent.parent.parent.tagName.getText() + ' ' + p.parent.name.getText() + '>';
    return '~';
  }
  #name(m) {
    const seen = new Set(), loose = [];
    for (const f of this.fns.values()) {
      if (f.mod !== m) continue;
      const cls = ts.isClassLike(f.node.parent) ? f.node.parent : ts.isPropertyDeclaration(f.node.parent) ? f.node.parent.parent : null;
      const st = f.node.parent && (has(f.node, K.StaticKeyword) || ts.isPropertyDeclaration(f.node.parent) && has(f.node.parent, K.StaticKeyword)) ? 'static ' : '';
      let k = (cls ? `${cls.name?.text ?? '$default'}.${st}` : '') + this.#local(f.node);
      k = f.parent ? `${f.parent.key}/${k}` : `${m.id}#${k}`;
      let u = k; for (let i = 1; seen.has(u); i++) u = `${k}~${i}`;
      seen.add(u); f.key = u;
      if (f.live && !(u in this.ids) && /[~@]/.test(u)) loose.push(f);
    }
    // An anonymous function that moved but did not change keeps its identity.
    if (this.prev) {
      const free = Object.entries(this.prev.units).filter(([id, x]) => x.module === m.id && x.kind === 'closure' && !seen.has(id));
      for (const f of loose) {
        const h = this.#code(f.node), i = free.findIndex(([id, x]) => x.text === hash(h) && id.slice(0, id.lastIndexOf('/')) === f.key.slice(0, f.key.lastIndexOf('/')));
        if (i >= 0) { f.key = free[i][0]; free.splice(i, 1); }
      }
    }
    for (const f of this.fns.values()) if (f.mod === m && f.live) f.n = this.ids[f.key] ??= this.next++;
    for (const [n, c] of this.classes) if (c.mod === m) {
      const k = `${m.id}#${c.name}.constructor`;
      c.ctor = n.members.find((x) => ts.isConstructorDeclaration(x) && x.body);
      c.key = k; c.n = this.ids[k] ??= this.next++;
      c.derived = !!n.heritageClauses?.some((h) => h.token === K.ExtendsKeyword);
      for (const x of n.members) if (x.name && ts.isPrivateIdentifier(x.name)) this.privates.set(this.checker.getSymbolAtLocation(x.name), `${m.id}#${c.name}${x.name.text}`);
    }
    const count = {};
    for (const s of this.scopes.values()) if (s.mod === m) {
      const o = isFnLike(s.node) ? this.fns.get(s.node) : this.#path(s.node, null)[0];
      const kind = isFnLike(s.node) ? 'body' : K[s.node.kind];
      const k = `${o?.key ?? m.id}:${kind}`;
      s.id = `${k}:${count[k] = (count[k] ?? -1) + 1}`;
    }
    let i = 0; for (const s of this.scopes.values()) if (s.mod === m) s.v = `$s${i++}`;
  }

  /** A function as text. `private` and the like mean nothing at run time. */
  #code(n) { return this.#text(n).replace(/^((public|private|protected|override) )+/, ''); }
  #text(n) { return this.printer.printNode(ts.EmitHint.Unspecified, n, n.getSourceFile()); }
  /** Source text with replaceable functions cut out: what is left runs once and cannot be redone. */
  #skeleton(n) {
    const r = ts.transform(n, [(c) => { const v = (x) => { const f = this.fns.get(x); if (x !== n && ts.isTypeNode(x) && !ts.isExpressionWithTypeArguments(x)) return undefined; if (ts.isAsExpression(x) || ts.isSatisfiesExpression(x) || ts.isNonNullExpression(x)) return ts.visitNode(x.expression, v); return f?.live && x !== n ? ts.factory.createIdentifier('fn' + f.n) : ts.isStringLiteral(x) ? ts.factory.createStringLiteral(x.text) : ts.visitEachChild(x, v, c); }; return (x) => ts.visitNode(x, v); }]);
    return this.printer.printNode(ts.EmitHint.Unspecified, r.transformed[0], n.getSourceFile());
  }

  /** Objects written down with functions inside: `return { add() {…}, get size() {…} }`. They have no named type, but they live on like any other. */
  #makers(m) {
    const seen = new Set();
    for (const n of this.nodes(m).all) {
      if (!ts.isObjectLiteralExpression(n)) continue; const fn = Object.create(null); // a method may be called toString
      for (const p of n.properties) { const f = p.name && !ts.isComputedPropertyName(p.name) && this.fns.get(ts.isPropertyAssignment(p) ? unwrap(p.initializer) : p); if (f?.live) fn[this.#key(p.name) + (ts.isGetAccessor(p) ? ' get' : ts.isSetAccessor(p) ? ' set' : '')] = f; }
      if (!Object.keys(fn).length) continue;
      let o = ts.findAncestor(n.parent, isFnLike), x = n; while (o && !this.fns.get(o)?.live) o = ts.findAncestor(o.parent, isFnLike);
      while (ts.isParenthesizedExpression(x.parent) || ts.isAsExpression(x.parent) || ts.isSatisfiesExpression(x.parent)) x = x.parent;
      const k = `${o ? this.fns.get(o).key : m.id + '#'}{${this.#local(x)}}`; let u = k; for (let i = 1; seen.has(u); i++) u = `${k}~${i}`; seen.add(u);
      this.made.set(n, { key: u, fn, m });
    }
  }
  /**
   * Data whose type was never given a name: `return { id, tags: [] }`, `new Map<string, { hits: number }>()`. Only what the
   * program can hold on to counts, seen from its variables and classes; everything else is gone before it could be old.
   */
  #unnamed() {
    const found = new Set(), seen = new Set(), F = ts.TypeFlags;
    const hold = (t, d = 0) => {
      if (!t || d > 8 || seen.has(t)) return; seen.add(t);
      if (t.isUnionOrIntersection()) { for (const u of t.types) hold(u, d); return; } if (!(t.flags & F.Object)) return;
      if (t.objectFlags & ts.ObjectFlags.Reference) for (const a of this.checker.getTypeArguments(t)) hold(a, d + 1); for (const a of t.aliasTypeArguments ?? []) hold(a, d + 1);
      if (this.foreign(t) || this.checker.isTupleType(t)) return;
      for (const x of t.symbol?.declarations ?? []) if (this.modOf.has(x.getSourceFile()) && (ts.isObjectLiteralExpression(x) ? !this.made.has(x) && !x.properties.some((p) => isFnLike(p) || ts.isPropertyAssignment(p) && isFnLike(unwrap(p.initializer))) : ts.isTypeLiteralNode(x) && !ts.isTypeAliasDeclaration(x.parent))) found.add(x);
      for (const p of t.getProperties()) hold(this.checker.getTypeOfSymbol(p), d + 1);
      hold(t.getStringIndexType(), d + 1); hold(t.getNumberIndexType(), d + 1);
    };
    for (const m of this.mods) for (const st of m.sf.statements) if (ts.isVariableStatement(st) && !has(st, K.DeclareKeyword)) for (const d of st.declarationList.declarations) if (!this.fns.get(unwrap(d.initializer)) && !this.isValue(d)) hold(this.checker.getTypeAtLocation(d.name));
    for (const s of this.scopes.values()) for (const h of s.names.values()) if (h.decl) hold(this.checker.getTypeAtLocation(h.decl));
    for (const m of this.mods) for (const n of this.nodes(m).all) if (ts.isPropertyDeclaration(n) || ts.isParameter(n) && ts.isParameterPropertyDeclaration(n, n.parent)) hold(this.checker.getTypeAtLocation(n));
    const names = new Set(), at = (n) => { const l = []; for (let x = n.parent; x && !ts.isSourceFile(x); x = x.parent) { const f = this.fns.get(x); if (f?.key && f.live) { l.unshift(f.key); return l.join('.'); } if (x.name && !ts.isImportClause(x) && (ts.isIdentifier(x.name) || ts.isPrivateIdentifier(x.name) || ts.isStringLiteralLike(x.name))) l.unshift(x.name.text); } return `${this.modOf.get(n.getSourceFile()).id}#${l.join('.')}`; };
    for (const n of [...found].sort((a, b) => this.modOf.get(a.getSourceFile()).i - this.modOf.get(b.getSourceFile()).i || a.pos - b.pos)) {
      const k = `${at(n)}{}`; let u = k; for (let i = 1; names.has(u); i++) u = `${k}~${i}`; names.add(u);
      this.plain.set(n, { key: u, m: this.modOf.get(n.getSourceFile()) }); this.shapeNodes.set(u, n);
    }
  }
  #plainShape(n, { key, m }) {
    const fields = {}; for (const p of this.checker.getTypeAtLocation(n).getProperties()) if (!p.name.startsWith('__@')) fields[p.name] = { ...this.#field(this.checker.getTypeOfSymbol(p), n), ...(p.flags & ts.SymbolFlags.Optional ? { optional: true } : {}) };
    this.shapes[key] = { kind: 'record', module: m.id, fields };
  }
  #key(n) { return ts.isStringLiteralLike(n) || ts.isNumericLiteral(n) ? n.text : n.getText(); }
  #madeShape(n, { key, fn, m }) {
    const fields = {};
    for (const p of n.properties) {
      if (!p.name || ts.isComputedPropertyName(p.name)) continue; const k = this.#key(p.name);
      if (fn[k] || fn[k + ' get'] || fn[k + ' set']) { fields[k] = { type: 'function', is: CODE }; continue; }
      const s = this.checker.getSymbolAtLocation(p.name), t = s && this.checker.getTypeOfSymbol(s); if (t) fields[k] = this.#field(t, n);
    }
    this.shapeNodes.set(key, n); this.shapes[key] = { kind: 'made', module: m.id, fields, fn: Object.fromEntries(Object.entries(fn).map(([k, f]) => [k, f.key])) };
  }
  #field(t, at) {
    const type = this.checker.typeToString(t, at, ts.TypeFormatFlags.NoTruncation), is = this.spell.of(t);
    return { type, ...(is !== type || !isTree(type) ? { is } : {}), ...(maybe(is) && !(is === 'any' || is === 'unknown') ? { optional: true } : {}) };
  }

  // ---- pass 4: the program map -------------------------------------------------------

  shapeKey(d) {
    if (!d) return null; { const x = this.plain.get(d); if (x) return x.key; } if (ts.isObjectLiteralExpression(d)) return this.made.get(d)?.key ?? null;
    if (ts.isTypeLiteralNode(d) && ts.isTypeAliasDeclaration(d.parent)) d = d.parent;
    if (!(ts.isInterfaceDeclaration(d) || ts.isTypeAliasDeclaration(d) || ts.isClassDeclaration(d)) || !d.name) return null;
    const m = this.modOf.get(d.getSourceFile());
    return m && ts.isSourceFile(d.parent) ? `${m.id}#${d.name.text}` : null;
  }
  /** Which named shape declares this property? */
  propShape(s) {
    const d = s?.valueDeclaration ?? s?.declarations?.[0]; if (!d || !d.parent) return null; // Readonly<Item> and friends only keep the latter
    return this.shapeKey(ts.isParameter(d) ? d.parent.parent : d.parent);
  }
  typeShape(t) {
    for (const u of t.isUnion() ? t.types : [t]) for (const s of [u.symbol, u.aliasSymbol]) for (const d of s?.declarations ?? []) { const k = this.shapeKey(d); if (k && (this.shapeNodes.has(k) || this.shapeKeys?.has(k))) return k; }
    return null;
  }
  /** Every shape an object of this type may be, or shares fields with: unions, base types, Readonly<Item>, Pick<Item, …>. */
  bears(t) {
    this.bearing ??= new Map(); if (this.bearing.has(t)) return this.bearing.get(t);
    const out = new Set(); this.bearing.set(t, out);
    if (t.isUnionOrIntersection()) for (const u of t.types) for (const k of this.bears(u)) out.add(k);
    else if (t.flags & ts.TypeFlags.Object) { const k = this.typeShape(t); if (k) out.add(k); if (!t.symbol?.declarations?.some((d) => !this.modOf.has(d.getSourceFile())) || t.aliasSymbol) for (const p of t.getProperties()) { const x = this.propShape(p); if (x && this.shapeNodes.has(x)) out.add(x); } }
    return out;
  }
  /** A class or interface of a library. What `{ [k: string]: T }` in a library's signature stands for is ours. */
  foreign(t) { return !!t.symbol?.declarations?.some((d) => (ts.isInterfaceDeclaration(d) || ts.isClassLike(d)) && !this.modOf.has(d.getSourceFile())); }
  /** Where shapes sit inside a type: used when a whole value leaves typed code. */
  describe(t, depth = 0, seen = new Set()) {
    if (depth > 5 || !t) return null;
    if (t.isUnion()) { for (const u of t.types) { const d = this.describe(u, depth, seen); if (d) return d; } return null; }
    const both = !!(t.flags & ts.TypeFlags.Intersection); if (!both && !(t.flags & ts.TypeFlags.Object)) return null;
    const c = this.checker, out = {};
    if (c.isTupleType(t)) { c.getTypeArguments(t).forEach((x, i) => { const d = this.describe(x, depth + 1, seen); if (d) (out.f ??= {})[i] = d; }); return out.f ? out : null; }
    if (['Set', 'ReadonlySet'].includes(t.symbol?.name)) { const d = this.describe(c.getTypeArguments(t)[0], depth + 1, seen); return d ? { a: d } : null; }
    if (c.isArrayType(t)) { const e = c.getTypeArguments(t)[0]; const d = e && this.describe(e, depth + 1, seen); return d ? { a: d } : null; }
    if (['Map', 'ReadonlyMap'].includes(t.symbol?.name)) { const d = this.describe(c.getTypeArguments(t)[1], depth + 1, seen); return d ? { m: d } : null; }
    const k = this.typeShape(t), all = [...new Set([...(k ? [k] : []), ...[...this.bears(t)].filter((x) => both || this.wide || this.pending[x]?.mark)])];
    if (all.length) { if (all.every((x) => seen.has(x))) return { s: all }; seen = new Set([...seen, ...all]); out.s = all; }
    else if (this.foreign(t)) return null;
    for (const p of t.getProperties()) {
      if (!p.valueDeclaration || ts.isMethodDeclaration(p.valueDeclaration)) continue;
      const d = this.describe(c.getTypeOfSymbol(p), depth + 1, seen);
      if (d) (out.f ??= {})[p.name] = d;
    }
    const ix = t.getStringIndexType(); if (ix) { const d = this.describe(ix, depth + 1, seen); if (d) out.i = d; }
    return out.s || out.f || out.i ? out : null;
  }
  descShapes(d, out = []) { if (!d) return out; if (d.s) out.push(...d.s); for (const x of [d.a, d.m, d.i, ...Object.values(d.f ?? {})]) if (x) this.descShapes(x, out); return out; }
  /** Is this expression handed over whole, to something that will look at every field? */
  leaves(n) {
    const p = n.parent;
    if (ts.isSpreadAssignment(p) || ts.isForInStatement(p) && p.expression === n) return true;
    if (!ts.isCallExpression(p) || p.expression === n) return false;
    const i = p.arguments.indexOf(n); if (i < 0) return false;
    const f = p.expression, name = ts.isIdentifier(f) ? f.text : ts.isPropertyAccessExpression(f) && ts.isIdentifier(f.expression) ? `${f.expression.text}.${f.name.text}` : ''; // the whole text can be very long
    if (/^(Object\.(assign|entries|values|keys|fromEntries)|structuredClone)$/.test(name)) return true;
    const s = this.checker.getResolvedSignature(p), d = s?.declaration;
    if (!d || this.modOf.has(d.getSourceFile())) return false;
    if (this.wide !== false && !this.program.isSourceFileDefaultLibrary(d.getSourceFile()) && Object.values(this.pending).some((x) => x.mark)) return true; // a library may look at any field
    const ps = s.parameters[Math.min(i, s.parameters.length - 1)]; if (!ps?.valueDeclaration) return false;
    const pt = ps.valueDeclaration.type; if (!pt) return true;
    let t = this.checker.getTypeFromTypeNode(pt);
    if (ps.valueDeclaration.dotDotDotToken && this.checker.isArrayType(t)) t = this.checker.getTypeArguments(t)[0];
    return !!(t.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.NonPrimitive));
  }

  pure(e) {
    e = unwrap(e);
    if (!e) return true;
    if (ts.isLiteralExpression(e) || [K.TrueKeyword, K.FalseKeyword, K.NullKeyword].includes(e.kind)) return true;
    if (ts.isTemplateExpression(e)) return e.templateSpans.every((s) => this.pure(s.expression));
    if (ts.isPrefixUnaryExpression(e)) return e.operator !== K.PlusPlusToken && e.operator !== K.MinusMinusToken && this.pure(e.operand);
    if (ts.isBinaryExpression(e)) return !(e.operatorToken.kind >= K.FirstAssignment && e.operatorToken.kind <= K.LastAssignment) && this.pure(e.left) && this.pure(e.right);
    if (ts.isConditionalExpression(e)) return this.pure(e.condition) && this.pure(e.whenTrue) && this.pure(e.whenFalse);
    if (ts.isArrayLiteralExpression(e)) return e.elements.every((x) => !ts.isSpreadElement(x) && this.pure(x));
    if (ts.isObjectLiteralExpression(e)) return e.properties.every((p) => ts.isPropertyAssignment(p) && !ts.isComputedPropertyName(p.name) && this.pure(p.initializer));
    if (ts.isNewExpression(e)) return ts.isIdentifier(e.expression) && PURE_NEW.has(e.expression.text) && (e.arguments ?? []).every((a) => this.pure(a));
    if (ts.isIdentifier(e)) { if (e.text === 'undefined') return true; const h = this.home(this.real(this.sym(e))); return !!h?.module && h.kind === 'c' && ts.isVariableDeclaration(h.decl) && this.isValue(h.decl); }
    return false;
  }
  /** Can this be worked out again at any time, with the same result and without doing anything else? Functions and names count as themselves. */
  settled(e) {
    e = unwrap(e); if (!e || this.pure(e)) return true;
    if (isFnLike(e)) return !!this.fns.get(e)?.live;
    if (ts.isArrayLiteralExpression(e)) return e.elements.every((x) => this.settled(ts.isSpreadElement(x) ? x.expression : x));
    if (ts.isObjectLiteralExpression(e)) return e.properties.every((p) => ts.isSpreadAssignment(p) ? this.settled(p.expression) : ts.isShorthandPropertyAssignment(p) ? this.settled(p.name) : ts.isPropertyAssignment(p) ? (!ts.isComputedPropertyName(p.name) || this.settled(p.name.expression)) && this.settled(p.initializer) : !ts.isComputedPropertyName(p.name) && this.settled(p));
    if (ts.isPropertyAccessExpression(e)) return this.settled(e.expression) && !ts.isPrivateIdentifier(e.name) && !this.changed().props.has(this.checker.getSymbolAtLocation(e.name)) && !(this.checker.getSymbolAtLocation(e.name)?.valueDeclaration && ts.isAccessor(this.checker.getSymbolAtLocation(e.name).valueDeclaration));
    if (ts.isNewExpression(e)) return ts.isIdentifier(e.expression) && /^(Set|Map|RegExp|Date|URL)$/.test(e.expression.text) && !this.home(this.real(this.sym(e.expression))) && (e.arguments?.length ?? 0) > 0 && e.arguments.every((a) => this.settled(a));
    if (ts.isCallExpression(e)) return /^(Object\.freeze|Symbol\.for)$/.test(e.expression.getText()) && e.arguments.every((a) => this.settled(a));
    if (ts.isIdentifier(e)) {
      const y = this.real(this.sym(e)), d = y?.valueDeclaration; if (!d) return false; if (!this.modOf.has(d.getSourceFile())) return !!ts.findAncestor(this.sym(e)?.declarations?.[0], ts.isImportDeclaration);
      if (ts.isFunctionDeclaration(d) || ts.isClassDeclaration(d) || ts.isEnumDeclaration(d)) return ts.isSourceFile(d.parent); const h = this.home(y); return !!h?.module && h.kind === 'c' && ts.isVariableDeclaration(d) && (this.isValue(d) || !!this.fns.get(unwrap(d.initializer))?.live);
    }
    return false;
  }
  /** A constant that is really part of the code (`const TAX = 0.2`), not live data. */
  isValue(d) {
    if (d.$value !== undefined) return d.$value;
    d.$value = false; if (ts.isIdentifier(d.name) && d.initializer && this.#wrote(d) && !this.fns.get(unwrap(d.initializer))) return d.$value = true;
    if (!ts.isIdentifier(d.name) || !d.initializer || !(d.parent.flags & ts.NodeFlags.Const) || this.fns.get(unwrap(d.initializer))) return false;
    return d.$value = this.#constant(d.initializer, this.checker.getSymbolAtLocation(d.name), d.name);
  }
  /** `export default { … }` and JSON files: part of the code in the same way. */
  isDefaultValue(st) {
    if (st.$value !== undefined) return st.$value; st.$value = false; if (ts.isIdentifier(unwrap(st.expression))) return false;
    return st.$value = this.#constant(st.expression, st.symbol, null);
  }
  #constant(init, sym, name) {
    const e = unwrap(init); if (!this.settled(e)) return false;
    if (ts.isNewExpression(e) && (PURE_NEW.has(e.expression.text) && e.expression.text !== 'RegExp') && !e.arguments?.length) return false; // an empty one is there to be filled
    if (!(this.checker.getTypeAtLocation(e).flags & ts.TypeFlags.Object)) return true;
    const u = { out: false, changed: false }; for (const n of this.everyUse(sym)) if (n !== name) this.#use(n, u, 0); if (u.changed) return false;
    if (u.out || ts.isObjectLiteralExpression(e) && this.#mentionsThis(e)) { if (this.#touched(this.checker.getTypeAtLocation(e)) || name && this.#touched(this.checker.getTypeAtLocation(name))) return false; }
    if (u.out) this.kept1.add(init); return true;
  }
  #mentionsThis(n) { return n.kind === K.ThisKeyword || !!ts.forEachChild(n, (x) => (!ts.isTypeNode(x) && this.#mentionsThis(x)) || undefined); }
  /** What the program changes anywhere: fields that are assigned to, and kinds of lists that are added to. */
  changed() {
    if (this.changes) return this.changes; const c = this.changes = { props: new Set(), lists: new Set() }, list = (n) => c.lists.add(this.#listKey(this.checker.getTypeAtLocation(n)));
    for (const m of this.mods) for (const n of this.nodes(m).expr) {
      if (ts.isPropertyAccessExpression(n)) { if (this.#isWrite(n) || ts.isDeleteExpression(n.parent)) { const y = this.checker.getSymbolAtLocation(n.name); if (y) c.props.add(y); } else if (MUTATORS.has(n.name.text) && ts.isCallExpression(n.parent) && n.parent.expression === n) list(n.expression); }
      else if (ts.isElementAccessExpression(n) && (this.#isWrite(n) || ts.isDeleteExpression(n.parent))) { list(n.expression); for (const p of this.checker.getNonNullableType(this.checker.getTypeAtLocation(n.expression)).getProperties?.() ?? []) c.props.add(p); }
      else if (ts.isCallExpression(n) && /^Object\.(assign|defineProperty|defineProperties|setPrototypeOf)$/.test(n.expression.getText()) && n.arguments[0]) for (const p of this.checker.getTypeAtLocation(n.arguments[0]).getProperties()) c.props.add(p);
    }
    return c;
  }
  #listKey(t) { t = this.checker.getNonNullableType(t); const x = this.checker.isArrayType(t) || this.checker.isTupleType(t) ? 'list' : t.symbol?.name ?? '?', a = this.checker.isArrayType(t) ? this.checker.getTypeArguments(t)[0] : null; return x + (a ? JSON.stringify((this.lister ??= new Speller({ modOf: this.modOf, shapeKey: (d) => (this.plain.has(d) ? null : this.shapeKey(d)), checker: this.checker })).of(this.checker.getBaseTypeOfLiteralType(a))) : ''); }
  /** Could anything of this type have been changed somewhere? */
  #touched(t, d = 0) {
    if (d > 4 || !(t.flags & (ts.TypeFlags.Object | ts.TypeFlags.UnionOrIntersection))) return false; const c = this.changed(); if (t.isUnionOrIntersection()) return t.types.some((x) => this.#touched(x, d));
    if (this.checker.isArrayType(t) || this.checker.isTupleType(t) || /^(Map|Set|Date|URL)$/.test(t.symbol?.name)) return c.lists.has(this.#listKey(t)) || (this.checker.getTypeArguments(t) ?? []).some((x) => this.#touched(x, d + 1));
    if (this.checker.getSignaturesOfType(t, ts.SignatureKind.Call).length || this.foreign(t)) return false;
    return t.getProperties().some((p) => c.props.has(p) || this.#touched(this.checker.getTypeOfSymbol(p), d + 1));
  }
  #holds(t, d = 0) { return t.isUnionOrIntersection() ? t.types.some((x) => this.#holds(x, d)) : !!(t.flags & (ts.TypeFlags.Object | ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.TypeParameter | ts.TypeFlags.NonPrimitive)); }
  /** What happens to a constant at one place: is it changed, or does somebody else get hold of it? */
  #use(n, u, deep) {
    let x = n; if (u.changed) return; if (deep > 6) { u.out = true; return; }
    while ((ts.isPropertyAccessExpression(x.parent) || ts.isElementAccessExpression(x.parent)) && x.parent.expression === x || ts.isNonNullExpression(x.parent) || ts.isParenthesizedExpression(x.parent) || ts.isAsExpression(x.parent) || ts.isSatisfiesExpression(x.parent)) x = x.parent;
    const p = x.parent, t = this.checker.getTypeAtLocation(x), out = () => { if (this.#holds(t)) u.out = true; };
    if (this.#isWrite(x) || ts.isDeleteExpression(p)) { if (x !== n || !ts.isVariableDeclaration(p)) u.changed = true; return; }
    if (ts.isExportSpecifier(p) || ts.isExportAssignment(p) && ts.isIdentifier(x)) return;
    if (ts.isCallExpression(p) && p.expression === x) {
      if (ts.isPropertyAccessExpression(x)) { if (MUTATORS.has(x.name.text) && !this.modOf.has(this.checker.getSymbolAtLocation(x.name)?.valueDeclaration?.getSourceFile())) { u.changed = true; return; } if (this.#holds(this.checker.getTypeAtLocation(p)) && !/^(has|includes|indexOf|some|every|join|test|exec|keys|toString|map|forEach|reduce)$/.test(x.name.text)) { const o = this.checker.getTypeAtLocation(x.expression), a = this.checker.isArrayType(o) ? this.checker.getTypeArguments(o)[0] : null; if (!a || this.#holds(a)) u.out = true; } }
      return;
    }
    if ((ts.isCallExpression(p) || ts.isNewExpression(p)) && p.arguments?.includes(x)) {
      if (!this.#holds(t)) return; const text = p.expression.getText(); if (/^(JSON\.stringify|Object\.(keys|entries|values|hasOwn|isFrozen|freeze)|console\.\w+|String|Number|Boolean|Array\.(isArray|from)|structuredClone|Set|Map|Math\.\w+)$/.test(text) && !this.home(this.real(this.sym(unwrap(ts.isPropertyAccessExpression(p.expression) ? p.expression.expression : p.expression))))) { if (/values|entries|Array\.from|^Set|^Map|freeze/.test(text) && this.#deepHolds(t)) u.out = true; return; }
      const f = this.#callee1(p.expression), i = p.arguments.indexOf(x), q = f?.parameters[i + (f.parameters[0]?.name.getText() === 'this' ? 1 : 0)];
      if (!q || q.dotDotDotToken || p.arguments.slice(0, i).some((a) => ts.isSpreadElement(a)) || this.#mentions(f.body, (y) => ts.isIdentifier(y) && y.text === 'arguments')) { u.out = true; return; }
      if (ts.isIdentifier(q.name)) return this.#uses(this.checker.getSymbolAtLocation(q.name), u, deep, q.name); if (this.#deepHolds(t)) u.out = true; return;
    }
    if (ts.isVariableDeclaration(p) && p.initializer === x) { if (!this.#holds(t)) return; if (ts.isIdentifier(p.name)) return this.#uses(this.checker.getSymbolAtLocation(p.name), u, deep, p.name); if (this.#deepHolds(t)) u.out = true; return; }
    if (ts.isForOfStatement(p) && p.expression === x || ts.isSpreadElement(p) || ts.isSpreadAssignment(p)) { if (this.#deepHolds(t)) u.out = true; return; }
    if (ts.isBinaryExpression(p) && [K.EqualsEqualsEqualsToken, K.ExclamationEqualsEqualsToken, K.EqualsEqualsToken, K.ExclamationEqualsToken].includes(p.operatorToken.kind)) { const o = this.checker.getTypeAtLocation(p.left === x ? p.right : p.left); if (this.#holds(o)) out(); return; }
    if (ts.isBinaryExpression(p) && p.operatorToken.kind === K.InKeyword || ts.isTypeOfExpression(p) || ts.isPrefixUnaryExpression(p) || ts.isIfStatement(p) || ts.isTemplateSpan(p) || ts.isExpressionStatement(p) || ts.isForInStatement(p) || ts.isConditionalExpression(p) && p.condition === x || ts.isTypeQueryNode?.(p)) return;
    out();
  }
  #uses(s, u, deep, name) { const seen = u.seen ??= new Set(); if (!s || seen.has(s)) return; seen.add(s); for (const y of this.everyUse(s)) if (y !== name) this.#use(y, u, deep + 1); }
  /** Does it hold other objects, or only plain values? */
  #deepHolds(t) { t = this.checker.getNonNullableType(t); if (t.isUnionOrIntersection()) return t.types.some((x) => this.#deepHolds(x)); if (!(t.flags & ts.TypeFlags.Object)) return this.#holds(t); if (t.objectFlags & ts.ObjectFlags.Reference && this.checker.getTypeArguments(t).length) return this.checker.getTypeArguments(t).some((x) => this.#holds(x)); return t.getProperties().some((p) => this.#holds(this.checker.getTypeOfSymbol(p))); }
  /** Every place where a variable is used, in the whole program. */
  everyUse(s) {
    if (!this.mentioned) { const all = this.mentioned = new Map(); for (const m of this.mods) for (const n of this.nodes(m).refs) { const x = this.real(this.sym(n)), l = x && all.get(x); if (l) l.push(n); else if (x) all.set(x, [n]); } }
    return this.mentioned.get(s) ?? [];
  }
  /** Is this name given a new value here? */
  #isWrite(n) {
    let x = n; const op = (k) => k >= K.FirstAssignment && k <= K.LastAssignment;
    for (;;) {
      const p = x.parent;
      if (ts.isParenthesizedExpression(p) || ts.isNonNullExpression(p) || ts.isArrayLiteralExpression(p) || ts.isObjectLiteralExpression(p) || ts.isSpreadElement(p) || ts.isSpreadAssignment(p) || ts.isShorthandPropertyAssignment(p) || ts.isPropertyAssignment(p) && p.initializer === x || ts.isBinaryExpression(p) && p.left === x && p.operatorToken.kind === K.EqualsToken && !ts.isExpressionStatement(p.parent) && (ts.isArrayLiteralExpression(p.parent) || ts.isPropertyAssignment(p.parent))) { x = p; continue; }
      if (ts.isBinaryExpression(p)) return p.left === x && op(p.operatorToken.kind);
      return ts.isPostfixUnaryExpression(p) || ts.isPrefixUnaryExpression(p) && [K.PlusPlusToken, K.MinusMinusToken].includes(p.operator) || (ts.isForOfStatement(p) || ts.isForInStatement(p)) && p.initializer === x;
    }
  }
  /** Is this place run by the call that made `scope`, and not by a function made in it that can still be called? */
  #ownBody(n, scope) { for (let x = n.parent; x && x !== scope; x = x.parent) if (this.fns.get(x)?.live) return false; return true; }
  unitOf(s) {
    s = this.real(s); const d = s?.valueDeclaration;
    if (!d || !this.modOf.has(d.getSourceFile())) return null;
    if (this.classes.has(d)) return this.classes.get(d).key;
    if (this.fns.has(d)) return this.fns.get(d).live ? this.fns.get(d).key : null;
    if ((ts.isVariableDeclaration(d) || ts.isPropertyDeclaration(d)) && d.initializer) { const f = this.fns.get(unwrap(d.initializer)); if (f?.live) return f.key; }
    const h = this.home(s);
    return h?.module ? `${h.module.id}#${ts.isExportAssignment(d) ? '$default' : s.name}` : null;
  }
  #untyped(t, depth = 0) { return !!(t.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) || depth < 3 && (t.symbol?.name === 'Promise' || this.checker.isArrayType(t)) && this.checker.getTypeArguments(t).some((x) => this.#untyped(x, depth + 1)); }
  #refs(root) {
    const uses = new Set(), shapes = {}, makes = new Set(), calls = new Set(), wide = (n, t) => { this.wide = true; for (const k of this.descShapes(this.describe(t))) makes.add(k); this.wide = undefined; };
    const add = (k, f) => { const l = shapes[k] ??= []; if (!l.includes(f)) l.push(f); };
    const v = (n) => {
      if (ts.isTypeNode(n)) return;
      if (this.isRef(n)) { const u = this.unitOf(this.sym(n)); if (u) uses.add(u); }
      if (ts.isPropertyAccessExpression(n)) {
        const s = this.checker.getSymbolAtLocation(n.name), u = this.unitOf(s); if (u) uses.add(u);
        const k = this.propShape(s); if (k) add(k, n.name.text);
      }
      if (ts.isElementAccessExpression(n)) {
        const t = this.checker.getTypeAtLocation(n.expression), lit = ts.isStringLiteralLike(n.argumentExpression) ? n.argumentExpression.text : null;
        const k = lit !== null ? this.propShape(t.getProperty(lit)) : this.typeShape(this.checker.getNonNullableType(t)); if (k) add(k, lit ?? '*');
      }
      if (ts.isBindingElement(n) && ts.isObjectBindingPattern(n.parent)) {
        const t = this.checker.getTypeAtLocation(n.parent), nm = (n.propertyName ?? n.name).getText(), k = this.propShape(t.getProperty(nm));
        if (n.dotDotDotToken) { const w = this.typeShape(t); if (w) add(w, '*'); } else if (k) add(k, nm);
      }
      if (ts.isObjectLiteralExpression(n)) { for (const x of [this.checker.getContextualType(n), this.checker.getTypeAtLocation(n)]) if (x) for (const y of this.bears(x)) makes.add(y); }
      if (ts.isNewExpression(n)) for (const y of this.bears(this.checker.getTypeAtLocation(n))) makes.add(y);
      if (ts.isAsExpression(n) || ts.isTypeAssertionExpression(n) || ts.isCallExpression(n)) wide(n, this.checker.getTypeAtLocation(n));
      if (ts.isObjectLiteralExpression(n)) { const t = this.checker.getContextualType(n), k = t && this.typeShape(t); if (k) add(k, '*new'), n.properties.forEach((p) => p.name && add(k, p.name.getText())); }
      if (ts.isNewExpression(n)) { const k = this.typeShape(this.checker.getTypeAtLocation(n)); if (k) add(k, '*new'); }
      if (ts.isExpression(n) && !ts.isObjectLiteralExpression(n) && this.#untyped(this.checker.getTypeAtLocation(n))) { const t = this.checker.getContextualType(n); if (t) wide(n, t); } // const l: Item[] = await r.json()
      this.#flow(n); if (ts.isCallExpression(n)) { const t = this.#indirect(n); if (t) calls.add(t); }
      if (ts.isExpression(n) && this.leaves(n)) for (const k of this.descShapes(this.describe(this.checker.getTypeAtLocation(n)))) add(k, '*');
      ts.forEachChild(n, v);
    };
    v(root);
    if (this.wire) { const w = this.wire.touch(root); for (const k of w.got) { makes.add(k); this.#from(k, '?'); } for (const k of w.sent) add(k, '*'); }
    return { uses: [...uses].sort(), shapes, ...(calls.size ? { calls: [...calls].sort().map((x) => JSON.parse(x)) } : {}), ...(makes.size ? { makes: [...makes].sort() } : {}) };
  }
  /** What a call expects if only the running program knows which function it reaches: `listeners[i](event)`, `store.get(key)` through an interface. */
  #indirect(n) {
    if (n.expression.kind === K.SuperKeyword || n.expression.kind === K.ImportKeyword) return null; const d = this.checker.getResolvedSignature(n)?.declaration; if (!d || d.body || !this.modOf.has(d.getSourceFile()) || ts.isJSDocSignature(d)) return null;
    this.expects ??= new Map(); let t = this.expects.get(d); if (t === undefined) { const s = this.checker.getSignatureFromDeclaration(d); this.expects.set(d, t = s ? JSON.stringify(this.spell.call(s)) : null); } return t;
  }
  /** Functions that are handed over somewhere, and not only called by name. */
  #handed() {
    for (const m of this.mods) for (const n of this.nodes(m).refs) {
      let x = n; while (ts.isParenthesizedExpression(x.parent) || ts.isAsExpression(x.parent) || ts.isNonNullExpression(x.parent) || ts.isSatisfiesExpression(x.parent)) x = x.parent; if ((ts.isCallExpression(x.parent) || ts.isNewExpression(x.parent)) && x.parent.expression === x || ts.isExportSpecifier(x.parent) || ts.isExportAssignment(x.parent)) continue;
      const d = this.real(this.sym(n))?.valueDeclaration, f = d && (this.fns.get(d) ?? this.fns.get(unwrap(d.initializer))), u = f && this.units[f.key]; if (u?.kind === 'function') u.handed = true;
    }
  }
  #from(k, x) { let l = this.by.get(k); if (!l) this.by.set(k, l = new Set()); l.add(x); }
  /** Where do the objects of each named type come from? If only classes ever fill in an interface, the classes answer for it. */
  #flow(n) {
    if (ts.isObjectLiteralExpression(n)) {
      const x = this.made.get(n), l = new Set([this.checker.getContextualType(n), this.checker.getTypeAtLocation(n)].flatMap((t) => (t ? [...this.bears(t)] : [])));
      const copies = n.properties.filter(ts.isSpreadAssignment).map((p) => this.checker.getTypeAtLocation(p.expression)); // `{ ...item, done: true }` is made from an item, which has what it has
      for (const k of l) if (k !== x?.key && !copies.some((t) => this.typeShape(t) === k)) { this.#from(k, x ? 'o:' + x.key : 'lit'); if (!x) { const a = this.lits.get(k); if (a) a.add(n); else this.lits.set(k, new Set([n])); } }
      return;
    }
    const call = ts.isCallExpression(n); if (!(call || ts.isIdentifier(n) && this.isRef(n) || ts.isPropertyAccessExpression(n) || ts.isElementAccessExpression(n) || ts.isNewExpression(n) || ts.isAwaitExpression(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) || ts.isClassExpression(n) || n.kind === K.ThisKeyword)) return;
    const own = this.checker.getTypeAtLocation(n); if (call) this.#brings(n, own);
    const want = this.checker.getContextualType(n); if (!want || want === own || want.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) return;
    this.#pass(own, want);
  }
  #pass(own, want, deep = 0) {
    if (own === want || deep > 3) return; let d = this.flown.get(own); if (!d) this.flown.set(own, d = new Set()); if (d.has(want)) return; d.add(want);
    const w = this.#shapesIn(want), o = w.size ? this.#shapesIn(own) : null; let src = null;
    for (const k of w) if (!o.has(k)) for (const x of src ??= this.#origins(own)) if (x !== 'r:' + k) this.#from(k, x);
    if (!(own.flags & ts.TypeFlags.Object)) return; // a function or a class that is handed over will make or take them later
    for (const t of want.isUnion() ? want.types : [want]) if (t.flags & ts.TypeFlags.Object && !this.checker.isArrayType(t)) for (const k of [ts.SignatureKind.Call, ts.SignatureKind.Construct]) {
      const y = this.checker.getSignaturesOfType(t, k)[0], x = y && this.checker.getSignaturesOfType(own, k)[0]; if (!x) continue;
      this.#pass(x.getReturnType(), y.getReturnType(), deep + 1); y.parameters.forEach((p, i) => { if (x.parameters[i]) this.#pass(this.checker.getTypeOfSymbol(p), this.checker.getTypeOfSymbol(x.parameters[i]), deep + 1); });
    }
  }
  /** A package hands over objects of our type that nobody here made: `client.get<Item>(…)`. */
  #brings(n, own) {
    const d = this.checker.getResolvedSignature(n)?.declaration; if (!d || this.modOf.has(d.getSourceFile()) || !d.typeParameters?.length) return;
    if (!(ts.isIdentifier(n.expression) && n.expression.text === 'structuredClone') && !d.typeParameters.some((p) => !d.parameters.some((x) => x.type && new RegExp(`\\b${p.name.text}\\b`).test(x.type.getText())))) return;
    for (const k of this.#shapesIn(own)) this.#from(k, '?');
  }
  #shapesIn(t) { if (t.flags & ts.TypeFlags.TypeParameter) t = this.checker.getBaseConstraintOfType(t) ?? t; this.inside ??= new Map(); let s = this.inside.get(t); if (!s) this.inside.set(t, s = new Set([...this.descShapes(this.describe(t)), ...this.bears(t)])); return s; }
  #origins(t, d = 0, out = new Set()) {
    const F = ts.TypeFlags; if (d > 4 || t.flags & (F.Any | F.Unknown)) return out.add('?');
    if (t.isUnionOrIntersection()) { for (const u of t.types) this.#origins(u, d, out); return out; }
    if (t.flags & F.TypeParameter) { const c = this.checker.getBaseConstraintOfType(t); return c && c !== t ? this.#origins(c, d + 1, out) : out; }
    if (!(t.flags & F.Object)) return out;
    const x = t.symbol?.declarations?.[0], k = this.typeShape(t); if (x && ts.isObjectLiteralExpression(x)) return out.add(this.made.has(x) ? 'o:' + this.made.get(x).key : 'lit');
    if (k) return out.add((this.shapes[k]?.kind === 'class' ? 'c:' : 'r:') + k);
    if (t.objectFlags & ts.ObjectFlags.Reference && (!x || !this.modOf.has(x.getSourceFile()))) { const l = this.checker.getTypeArguments(t); if (l.length) { for (const a of l) if (!a.isThisType) this.#origins(a, d + 1, out); return out; } }
    const b = this.bears(t); if (b.size) { for (const y of b) out.add('r:' + y); return out; } return out.add('?');
  }
  #sig(n) {
    const s = this.checker.getSignatureFromDeclaration(n); if (!s) return null;
    const str = (t) => this.spell.of(t);
    return { params: n.parameters.filter((p) => p.name.getText() !== 'this').map((p) => ({ type: str(this.checker.getTypeAtLocation(p)), optional: !!(p.questionToken || p.initializer || p.dotDotDotToken), rest: !!p.dotDotDotToken })), returns: str(s.getReturnType()) };
  }
  /** React hooks a component calls, in order. React matches state to hooks by position. */
  #hooks(f) {
    if (!/\.[jt]sx$/.test(f.mod.id) && !this.options.given) return {};
    const h = []; const v = (n) => { if (isFnLike(n)) return; ts.forEachChild(n, v); if (ts.isCallExpression(n)) { const t = n.expression.getText().replace(/^React\./, ''); if (/^use[A-Z]/.test(t)) h.push(t); } };
    ts.forEachChild(f.node.body, v);
    return h.length ? { hooks: h.join() } : {};
  }
  /** The same, with those of the program's own hooks filled in: one more inside `useThing()` moves everything after it. */
  #allHooks(U, id, seen = new Set()) { const u = U[id]; if (!u || seen.has(id)) return ''; seen.add(id); return (u.hooks ?? '') + (u.uses ?? []).filter((x) => /[#.]use[A-Z]\w*$/.test(x)).map((x) => `(${this.#allHooks(U, x, seen)})`).join(''); }
  /** The top-level name a component goes by: `function A`, `const A = () =>` or `const A = memo(…)`. Only through that name can it become another one. */
  #part(n) {
    if (!this.options.given || !n || frameworks[this.options.given.uses.get(n.getSourceFile().fileName)]?.in !== 'component' || !this.fns.get(n)?.live || !this.#component(n)) return null;
    let x = n; while (ts.isParenthesizedExpression(x.parent) || ts.isCallExpression(x.parent)) x = x.parent; const d = ts.isFunctionDeclaration(n) ? n : x.parent;
    return ts.isFunctionDeclaration(d) ? (ts.isSourceFile(d.parent) ? { d, name: d.name?.text ?? '$default' } : null) : ts.isVariableDeclaration(d) && ts.isIdentifier(d.name) && ts.isVariableStatement(d.parent.parent) && ts.isSourceFile(d.parent.parent.parent) ? { d, name: d.name.text } : null;
  }
  /** Which functions inside this one can be replaced by themselves. */
  #slots(n) { const l = []; const v = (x) => { const f = x !== n && this.fns.get(x); if (f?.live) l.push(f.key); ts.forEachChild(x, v); }; v(n); return l.length ? '|' + l : ''; }
  #unit(id, node, u) { this.units[id] = u; this.unitNodes.set(id, node); }

  #collect(m) {
    this.modules[m.id] = 1;
    const fnUnit = (f, kind, extra = {}) => {
      const r = this.#refs(f.node), text = this.#code(f.node);
      const old = this.prev?.units[f.key];
      this.#unit(f.key, f.node, { n: f.n, module: m.id, kind, hash: hash(text + r.uses + (this.wire?.hash(f.node) ?? '') + this.#slots(f.node)), text: hash(text), sig: this.#sig(f.node), ...r, ...extra, ...this.#hooks(f), ...(f.free.size ? { vars: [...f.free].map(([nm, h]) => `${this.scopes.get(h.scope).id}.${nm}`) } : {}), ...(f.async && f.awaits && this.#mentions(f.node.body, (x) => this.endless(x)) ? { endless: true } : {}) });
      if (f.async && f.awaits && old && old.hash !== this.units[f.key].hash && this.#mentions(f.node.body, (x) => this.endless(x))) this.warnings.push(`${f.key}: its endless loop changed. A loop that is already running keeps its old body and calls new code from it; move the body into a function to update it too`);
    };
    for (const f of this.fns.values()) {
      if (f.mod !== m || !f.live) continue;
      const p = f.node.parent;
      if (ts.isConstructorDeclaration(f.node)) continue;
      const top = !f.parent && (ts.isFunctionDeclaration(f.node) && ts.isSourceFile(p) || ts.isExportAssignment(p) || ts.isVariableDeclaration(p) && p.initializer === f.node && ts.isIdentifier(p.name) && p.parent.flags & ts.NodeFlags.Const && ts.isSourceFile(p.parent.parent.parent));
      if (top) fnUnit(f, 'function', { name: ts.isExportAssignment(p) ? '$default' : (f.node.name ?? p.name)?.text ?? '$default' });
      else if (this.classes.has(p)) fnUnit(f, 'method', { cls: this.classes.get(p).key });
      else { const chain = [], once = f.async && !f.gen && this.#brief(f.node, true); for (let s = this.scopeAt(f.node); s; s = this.scopeAt(s.node)) chain.push(s.id); fnUnit(f, 'closure', { chain, ...(once ? { once } : {}) }); }
    }
    for (const [n, c] of this.classes) {
      if (c.mod !== m) continue;
      const fields = n.members.filter((x) => ts.isPropertyDeclaration(x) && !has(x, K.StaticKeyword));
      const ext = n.heritageClauses?.find((h) => h.token === K.ExtendsKeyword)?.types[0].expression.getText() ?? '';
      const old = this.prev?.units[c.key];
      const parts = [...fields, ...(c.ctor ? [c.ctor] : [])];
      const r = { uses: [], shapes: {}, makes: [this.shapeKey(n)] };
      for (const x of parts) { const y = this.#refs(x); r.uses.push(...y.uses.filter((u) => !r.uses.includes(u))); r.makes = [...new Set([...r.makes, ...(y.makes ?? [])])]; for (const k in y.shapes) r.shapes[k] = [...new Set([...(r.shapes[k] ?? []), ...y.shapes[k]])]; }
      const sig = c.ctor ? { ...this.#sig(c.ctor), returns: c.name } : { params: [], returns: c.name };
      this.#unit(c.key, n, { n: c.n, module: m.id, kind: 'constructor', name: c.name, hash: hash(parts.map((x) => this.#skeleton(x)).join('\n') + this.#decorated(n) + r.uses + (this.wire ? parts.map((x) => this.wire.hash(x)).join('') : '')), sig, ext, ...(old && old.ext !== ext ? { fixed: 'its base class changed' } : {}), ...r });
      if (old && old.ext !== ext) this.units[c.key].hash += ext;
      if (old && this.#decorated(n) && old.hash !== this.units[c.key].hash) this.units[c.key].fixed ??= 'its fields, constructor or decorators changed, and decorators run only when a class is made';
      for (const x of n.members) {
        if (ts.isPropertyDeclaration(x) && has(x, K.StaticKeyword) && !this.fns.get(unwrap(x.initializer))?.live) this.#unit(`${m.id}#${c.name}.static ${x.name.getText()}`, x, { module: m.id, kind: 'state', hash: hash(this.#skeleton(x)), pure: this.pure(x.initializer), mutable: !has(x, K.ReadonlyKeyword), cls: c.key, ...this.#refs(x) });
        if (ts.isClassStaticBlockDeclaration(x)) this.#effect(m, x);
      }
    }
    for (const st of m.sf.statements) {
      if (ts.isImportDeclaration(st) || ts.isExportDeclaration(st) || ts.isFunctionDeclaration(st) || this.classes.has(st) || st.kind === K.EmptyStatement || has(st, K.DeclareKeyword)) continue;
      if (ts.isInterfaceDeclaration(st) || ts.isTypeAliasDeclaration(st)) continue;
      if (ts.isEnumDeclaration(st)) { if (!this.enums.has(`${m.id}#${st.name.text}`)) this.enums.set(`${m.id}#${st.name.text}`, st); this.#unit(`${m.id}#${st.name.text}`, st, { module: m.id, kind: 'value', name: st.name.text, hash: hash(this.#text(st)), uses: [] }); continue; }
      if (ts.isModuleDeclaration(st) || ts.isClassDeclaration(st)) { this.#unit(`${m.id}#${st.name?.text}`, st, { module: m.id, kind: 'opaque', hash: hash(this.#text(st)), fixed: ts.isClassDeclaration(st) ? 'decorated classes cannot be replaced live' : 'namespaces cannot be replaced live', uses: [] }); continue; }
      if (ts.isExportAssignment(st)) { if (!this.fns.get(unwrap(st.expression))?.live) this.#unit(`${m.id}#$default`, st, { module: m.id, kind: this.isDefaultValue(st) ? 'value' : 'state', name: '$default', hash: hash(this.#skeleton(st)), pure: this.pure(st.expression), mutable: false, ...(this.isDefaultValue(st) && this.kept1.has(st.expression) ? { shared: true } : {}), ...this.#refs(st) }); continue; }
      if (ts.isVariableStatement(st)) {
        for (const d of st.declarationList.declarations) {
          const f = this.fns.get(unwrap(d.initializer));
          if (f?.live && this.units[f.key]?.kind === 'function') continue;
          const val = this.isValue(d), con = !!(st.declarationList.flags & ts.NodeFlags.Const);
          const u = { module: m.id, kind: val ? 'value' : 'state', hash: hash(this.#skeleton(d)), pure: this.pure(d.initializer), mutable: !con, ...(val && this.kept1.has(d.initializer) ? { shared: true } : {}), ...this.#refs(d) };
          for (const [nm, nmNode] of this.#names(d.name)) this.#unit(`${m.id}#${nm}`, d, { ...u, name: nm, ...(val ? {} : { ...this.#field(this.checker.getTypeAtLocation(nmNode), d), ...this.#starts(d) }) });
        }
        continue;
      }
      this.#effect(m, st);
    }
    for (const id in this.units) { const u = this.units[id]; if (u.shapes) for (const k in u.shapes) u.shapes[k] = u.shapes[k].filter((x) => x !== '*new'); }
  }
  /** What each field of `const config = { hits: 0, top: 5 }` starts with: a field that is only added does not make it another object. */
  #starts(d) {
    const e = unwrap(d.initializer); if (!e || !this.plain.has(e) || !ts.isIdentifier(d.name) || !e.properties.every((p) => ts.isPropertyAssignment(p) && !ts.isComputedPropertyName(p.name))) return {};
    return { starts: Object.fromEntries(e.properties.map((p) => [this.#key(p.name), hash(this.#skeleton(p.initializer))])) };
  }
  /** Top-level code that only fills in something of this program, the same each time: `Box.prototype.open = function …`, `Object.assign(show, { label })`. */
  #fills(st) {
    if (!ts.isExpressionStatement(st)) return false; const e = unwrap(st.expression), mine = (t) => {
      let x = unwrap(t); while (ts.isPropertyAccessExpression(x) || ts.isElementAccessExpression(x) && this.settled(x.argumentExpression)) x = unwrap(x.expression); if (!ts.isIdentifier(x)) return false;
      const h = this.home(this.real(this.sym(x))), d = h?.decl; return !!h?.module && (ts.isFunctionDeclaration(d) || ts.isClassDeclaration(d) || h.kind === 'c' && ts.isVariableDeclaration(d));
    };
    if (ts.isBinaryExpression(e)) return e.operatorToken.kind === K.EqualsToken && !ts.isIdentifier(unwrap(e.left)) && mine(e.left) && this.settled(e.right);
    if (!ts.isCallExpression(e) || !e.arguments.length) return false; let f = unwrap(e.expression);
    if (ts.isIdentifier(f)) { const d = this.real(this.sym(f))?.valueDeclaration; if (d && ts.isVariableDeclaration(d) && d.parent.flags & ts.NodeFlags.Const && d.initializer) f = unwrap(d.initializer); }
    return /^Object\.(assign|defineProperty|defineProperties|freeze)$/.test(f.getText()) && mine(e.arguments[0]) && e.arguments.slice(1).every((a) => this.settled(a));
  }
  #effect(m, st) {
    if (ts.isImportEqualsDeclaration(st) || ts.isExpressionStatement(st) && ts.isStringLiteral(st.expression)) return; // 'use client'
    const h = hash(this.#skeleton(st)); let id = `${m.id}!${h}`; for (let i = 1; this.units[id]; i++) id = `${m.id}!${h}~${i}`;
    this.#unit(id, st, { module: m.id, kind: 'effect', hash: h, text: st.getText().replace(/\s+/g, ' ').slice(0, 90), awaits: this.#awaits(st), ...(this.#wrote(st) ? { auto: 'run' } : {}), ...(this.#fills(st) ? { fills: true } : {}), ...this.#refs(st) });
  }
  /** Did a framework's compiler add this? Then nobody keeps anything in it, and the new one simply takes its place. */
  #wrote(n) {
    const src = this.options.given?.wrote(n.getSourceFile().fileName); if (src === undefined) return false;
    if (ts.isVariableDeclaration(n) && !ts.isIdentifier(n.name)) return this.#names(n.name).every((x) => !src(x[0]));
    const id = ts.isVariableDeclaration(n) ? n.name : (() => { let x = n.expression; while (x && !ts.isIdentifier(x)) x = x.expression; return x; })(); return !!id && !src(id.text);
  }
  /** `await` that belongs to the file itself, not to a function in it. */
  #awaits(n) { if (isFnLike(n)) return false; if (ts.isAwaitExpression(n) || ts.isForOfStatement(n) && n.awaitModifier) return true; return !!ts.forEachChild(n, (x) => this.#awaits(x) || undefined); }
  #names(n, out = []) { if (ts.isIdentifier(n)) out.push([n.text, n]); else for (const e of n.elements) if (!ts.isOmittedExpression(e)) this.#names(e.name, out); return out; }
  #shape(m, d) {
    const key = this.shapeKey(d); if (!key || ts.isTypeAliasDeclaration(d) && !ts.isTypeLiteralNode(d.type)) return;
    this.shapeNodes.set(key, d);
    const fields = {}, members = ts.isTypeAliasDeclaration(d) ? d.type.members : d.members;
    const put = (x, init) => {
      const t = this.checker.getTypeAtLocation(x), nm = x.name.getText();
      fields[nm] = { ...(/\.[cm]?jsx?$/.test(m.file) && !ts.getJSDocType(x) ? { type: 'any' } : this.#field(t, d)), ...(x.questionToken ? { optional: true } : {}), ...(init ? { default: init.getText() } : {}) };
    };
    for (const x of members) {
      if (has(x, K.StaticKeyword)) continue;
      if (ts.isPropertySignature(x) || ts.isPropertyDeclaration(x) || ts.isMethodSignature(x) && !Object.hasOwn(fields, x.name.getText())) put(x, x.initializer);
      if (ts.isConstructorDeclaration(x)) for (const p of x.parameters) if (ts.isParameterPropertyDeclaration(p, x)) put(p, p.initializer && this.pure(p.initializer) ? p.initializer : null);
    }
    const all = this.checker.getSymbolAtLocation(d.name), also = all ? this.checker.getPropertiesOfType(this.checker.getDeclaredTypeOfSymbol(all)).map(keyName).filter((nm) => !Object.hasOwn(fields, nm) && !nm.startsWith('__#')) : [];
    const mine = new Set(members.map((x) => x.name && x.name.getText())), base = also.filter((nm) => !mine.has(nm));
    const sets = ts.isClassDeclaration(d) ? members.filter((x) => ts.isSetAccessor(x) && !has(x, K.StaticKeyword)).map((x) => x.name.getText()) : [];
    this.shapes[key] = { kind: ts.isClassDeclaration(d) ? 'class' : 'record', module: m.id, fields, ...(also.length ? { also } : {}), ...(sets.length ? { sets } : {}), ...(base.length ? { base } : {}) };
  }

  /** Can the new version of a nested function take over from copies that are already running? */
  #portability() {
    this.extras = [];
    const prev = this.prev; this.avail = {};
    for (const s of this.scopes.values()) this.avail[s.id] = Object.fromEntries([...s.names].map(([n, h]) => [n, h.kind]));
    if (!prev) return;
    const extra = new Map();
    const check = (f, depth = 0) => {
      if (depth > 8) return 'it is nested too deeply';
      const old = prev.units[f.key];
      const chain = old?.chain ?? (() => { const c = []; for (let s = this.scopeAt(f.node); s; s = this.scopeAt(s.node)) c.push(s.id); return c; })();
      for (const [name, h] of f.free) {
        const sid = this.scopes.get(h.scope).id;
        const at = chain.find((c) => prev.scopes[c]?.[name]);
        if (at) { if (prev.scopes[at][name] === 'c' && h.kind === 'v') return `'${name}' was a constant in running copies`; continue; }
        if (extra.has(sid + ' ' + name)) continue;
        if (!chain.includes(sid)) return `it needs '${name}', from a block that running copies do not have`;
        const d = h.decl, fi = this.fns.get(ts.isFunctionDeclaration(d) ? d : unwrap(d.initializer));
        const given = this.decisions.vars?.[`${sid.split(':')[0]}.${name}`];
        const late = !given && this.everyUse(this.real(this.sym(ts.isIdentifier(d.name) ? d.name : d))).some((u) => this.#isWrite(u) && this.#ownBody(u, h.scope));
        if (late) return `it needs '${name}', which running copies never kept`;
        if (given) { extra.set(sid + ' ' + name, { sid, name, given: `${sid.split(':')[0]}.${name}`, mod: f.mod }); continue; }
        if (fi?.live && !fi.gen) { extra.set(sid + ' ' + name, { sid, name, fn: fi, mod: f.mod }); const bad = check(fi, depth + 1); if (bad) { extra.delete(sid + ' ' + name); return bad; } continue; }
        if (ts.isVariableDeclaration(d) && ts.isIdentifier(d.name) && (d.initializer ? this.pure(d.initializer) : ts.isVariableStatement(d.parent.parent))) { extra.set(sid + ' ' + name, { sid, name, init: d.initializer, mod: f.mod }); continue; }
        return `it needs '${name}', which running copies never kept`;
      }
      return null;
    };
    for (const f of this.fns.values()) {
      const u = this.units[f.key], o = prev.units[f.key];
      if (!f.live || u?.kind !== 'closure' || !o || o.kind !== 'closure') continue;
      const bad = check(f); if (bad) u.stuck = bad;
    }
    // Objects made by a call that is long over still get the functions they would have now.
    for (const [node, { key, fn }] of this.made) {
      const s = this.shapes[key], o = prev.shapes[key]; if (!o?.fn) continue; const same = Object.keys(fn).filter((k) => o.fn[k] === s.fn[k] && prev.units[s.fn[k]]?.chain?.[0] === this.units[s.fn[k]].chain?.[0]);
      const known = (l) => l.slice(0, 4).map((k) => { const [f, how = 'value'] = k.split(' '); return [f, how, this.fns.get(this.unitNodes.get(s.fn[k])).n]; }), arrows = same.filter((k) => ts.isArrowFunction(fn[k].node)); // an arrow function also knows the `this` of that call
      s.known = known(same); s.selves = known(arrows); const lexical = (f) => ts.isArrowFunction(f.node) && this.#mentions(f.node.body, (x) => x.kind === K.ThisKeyword);
      for (const f in s.fields) {
        if (o.fields[f]) continue; const l = Object.keys(fn).filter((k) => k.split(' ')[0] === f);
        if (l.length) { const bad = same.length ? l.map((k) => (lexical(fn[k]) && !arrows.length ? "it needs 'this' of the call that made the object" : check(fn[k]))).find(Boolean) : 'nothing is left of the object by which it could be recognised'; if (bad) s.fields[f].lack = bad; else s.fields[f].default = f; continue; }
        const p = node.properties.find((x) => x.name && !ts.isComputedPropertyName(x.name) && this.#key(x.name) === f); if (ts.isPropertyAssignment(p) && this.pure(p.initializer)) s.fields[f].default = p.initializer.getText();
      }
    }
    this.extras = [...extra.values()];
    for (const sid in this.avail) {
      const o = prev.scopes[sid]; if (!o) continue;
      const mine = this.avail[sid], add = new Set(this.extras.filter((x) => x.sid === sid).map((x) => x.name));
      for (const n in mine) if (!o[n] && !add.has(n)) delete mine[n]; else if (o[n] === 'c') mine[n] = 'c';
    }
  }

  /** Fields that only got another name: with the old name put back, code that used them reads exactly as before. */
  #renames() {
    const out = {}; if (!this.prev) return out;
    for (const S in this.shapes) {
      const o = this.prev.shapes[S], n = this.shapes[S]; if (!o) continue;
      const gone = Object.keys(o.fields).filter((f) => !n.fields[f] && !n.also?.includes(f)), late = new Set((n.sets ?? []).filter((f) => !o.sets?.includes(f) && !o.fields[f])), come = [...Object.keys(n.fields).filter((f) => !o.fields[f] && !o.also?.includes(f)), ...late]; if (!gone.length || !come.length || gone.length > 60) continue;
      const used = (m, f) => Object.keys(m.units).filter((u) => m.units[u].shapes?.[S]?.includes(f)), mine = Object.fromEntries(come.map((f) => [f, used(this, f)])), bare = (f) => f.replace(/[_#$]/g, '').toLowerCase(), type = (x) => JSON.stringify(x.is ?? x.type);
      const cls = `${S}.constructor`, names = (m) => Object.keys(m.units).filter((u) => m.units[u].cls === cls).map((u) => u.slice(S.length + 1)), was = names(this.prev), now = names(this), also = was.filter((g) => !now.includes(g)).map((g) => [g, now.find((f) => !was.includes(f) && bare(f) === bare(g))]).filter((x) => x[1]); // methods that were renamed along with them
      const now1 = (u) => { const x = also.find(([g]) => u === `${S}.${g}`); return x ? `${S}.${x[1]}` : u; }, before = new Map(Object.keys(this.prev.units).map((u) => [now1(u), u]));
      const pairs = gone.map((g) => { const was = used(this.prev, g).map(now1).filter((u) => this.units[u]); return [g, was, come.filter((f) => (late.has(f) || type(n.fields[f]) === type(o.fields[g])) && was.some((u) => mine[f].includes(u))).sort((x, y) => (bare(y) === bare(g)) - (bare(x) === bare(g)))]; }).filter((x) => x[2].length).sort((x, y) => (bare(y[0]) === bare(y[2][0])) - (bare(x[0]) === bare(x[2][0])));
      const put = (t, l) => l.reduce((s, [g, f]) => s.replace(new RegExp(`(?<![\\w$#])${f.replace(/[$]/g, '\\$&')}(?![\\w$])`, 'g'), () => g), t), texts = new Map(), text = (u) => { let t = texts.get(u); if (t === undefined) texts.set(u, t = this.#code(this.unitNodes.get(u))); return t; };
      const proven = (l) => { const ok = new Set(); for (const u of new Set(l.flatMap(([g]) => pairs.find((p) => p[0] === g)[1]))) if (this.units[u].text !== undefined && hash(put(text(u), [...l, ...also])) === this.prev.units[before.get(u)]?.text) for (const [g, f] of l) if (mine[f].includes(u)) ok.add(g); return ok; };
      let best = [], tries = 0; const tryAll = (i, l) => { if (best.length === pairs.length || tries > 30) return; if (i === pairs.length) { tries++; const ok = proven(l); if (ok.size > best.length) best = l.filter((x) => ok.has(x[0])); return; } let hit = false; for (const f of pairs[i][2]) if (!l.some((x) => x[1] === f)) { hit = true; tryAll(i + 1, [...l, [pairs[i][0], f]]); } if (!hit) tryAll(i + 1, l); };
      if (pairs.length) tryAll(0, []);
      for (const [g, , fs] of pairs) if (!best.some((y) => y[0] === g)) { const f = fs.find((x) => !best.some((y) => y[1] === x) && proven([...best, [g, x]]).has(g)); if (f) best.push([g, f]); }
      const sure = { __proto__: null, ...Object.fromEntries(best.map(([g, f]) => [f, g])) }, maybe1 = { __proto__: null }; for (const [g, , fs] of pairs) if (!best.some((x) => x[0] === g)) { const f = fs.find((x) => !(x in sure) && !(x in maybe1)); if (f) maybe1[f] = g; }
      if (Object.keys(sure).length || Object.keys(maybe1).length) out[S] = { sure, maybe: maybe1 };
    }
    return out;
  }
  /** What the map says about where the objects of a type come from, and what every one of them is given at the start. */
  #sources() {
    this.given = new Map();
    for (const [k, l] of this.by) { const s = this.shapes[k]; if (!s || s.kind === 'class') continue; s.by = [...l].sort(); }
    for (const [k, l] of this.lits) {
      const s = this.shapes[k]; if (!s || s.kind !== 'record') continue; const g = {}, nodes = {};
      for (const f in s.fields) { let t = null; for (const n of l) { const p = n.properties.find((x) => x.name && !ts.isComputedPropertyName(x.name) && this.#key(x.name) === f), e = p && ts.isPropertyAssignment(p) && this.pure(p.initializer) ? this.#text(unwrap(p.initializer)) : null; if (e === null || t !== null && t !== e) { t = null; break; } t = e; nodes[f] = unwrap(p.initializer); } if (t !== null) g[f] = t; }
      if (l.size === 1 && this.plain.has([...l][0]) && !ts.findAncestor([...l][0].parent, (x) => isFnLike(x) || ts.isIterationStatement(x, false))) s.one = true; // there is only one, and it was made here
      if (Object.keys(g).length) { s.gives = g; this.given.set(k, nodes); }
    }
  }
  /** Things that are looked up by what a function of the program returns: `this.comments[this.fen()]`, `seen.has(keyOf(x))`. */
  #keyed() {
    const out = {}, by = (e, d = 0) => { e = unwrap(e); if (ts.isIdentifier(e) && d < 2) { const x = this.real(this.sym(e))?.valueDeclaration; return x && ts.isVariableDeclaration(x) && x.parent.flags & ts.NodeFlags.Const && x.initializer ? by(x.initializer, d + 1) : null; } if (!ts.isCallExpression(e)) return null; const x = this.checker.getResolvedSignature(e)?.declaration, k = x && this.fns.get(x)?.key; return k && this.units[k] ? k : null; };
    for (const m of this.mods) for (const n of [...this.nodes(m).calls, ...this.nodes(m).expr.filter(ts.isElementAccessExpression)]) {
      const f = ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && /^(get|set|has|add|delete)$/.test(n.expression.name.text) && n.arguments[0] ? [n.expression.expression, n.arguments[0]] : ts.isElementAccessExpression(n) ? [n.expression, n.argumentExpression] : null; if (!f) continue; const k = by(f[1]); if (!k) continue;
      const c = unwrap(f[0]), s = this.checker.getSymbolAtLocation(ts.isPropertyAccessExpression(c) ? c.name : c), S = ts.isPropertyAccessExpression(c) ? this.propShape(s) : null, h = ts.isIdentifier(c) ? this.home(this.real(s)) : null, at = S && this.shapes[S]?.kind === 'class' ? `${S}.${c.name.text}` : h?.module && this.units[`${h.module.id}#${c.text}`]?.kind === 'state' ? `${h.module.id}#${c.text}` : null;
      if (at && !(out[k] ??= []).includes(at)) out[k].push(at);
    }
    return out;
  }
  map() {
    this.#sources(); this.#handed(); const me = this, renames = this.#renames(), enums = Object.fromEntries([...this.enums].map(([k, d]) => [k, Object.fromEntries(d.members.map((x) => [this.#key(x.name), this.checker.getConstantValue(x) ?? null]))])); const keyed = this.#keyed(); return { midair: 1, ...(Object.keys(renames).length ? { renames } : {}), enums, ...(Object.keys(keyed).length ? { keyed } : {}), language: 'typescript', version: this.version, runtime: LEVEL, places: this.places, get hidden() { return Object.fromEntries(me.privNames ?? []); }, modules: this.modules, renewed: this.renewed, units: this.units, shapes: this.shapes, facts: this.facts, ...(this.heap ? { heap: this.heap, locals: this.locals, blind: this.dark, paths: this.paths } : {}), scopes: this.avail, ids: this.ids, next: this.next, pending: this.pending, warnings: this.warnings, ...(this.carried.size ? { carried: Object.fromEntries([...this.carried].map(([f, t]) => [f, hash(t)])) } : {}), ...(this.wire ? { contract: { ...this.wire.map(this.flow), ...this.flow.doors.map() } } : {}) };
  }

  // ---- writing code ---------------------------------------------------------------

  endless(n) {
    if (ts.isForOfStatement(n)) return !!n.awaitModifier;
    if (ts.isWhileStatement(n)) return n.expression.kind === K.TrueKeyword || n.expression.getText() === '1';
    return ts.isForStatement(n) && !n.condition;
  }
  /** Text of a node with every rule applied. `c` says where the text is going. */
  out(n, c) {
    const r = this.#rule(n, c) ?? this.raw(n, c);
    // Without semicolons, a call that now starts with a bracket would become part of the line before it.
    return ts.isExpressionStatement(n) && /^[([`+\-/]/.test(r) && (ts.isBlock(n.parent) || ts.isSourceFile(n.parent) || ts.isCaseOrDefaultClause(n.parent) || ts.isModuleBlock(n.parent)) ? ';' + r : r;
  }
  raw(n, c) {
    const src = n.getSourceFile().text; let s = '', pos = n.getStart();
    ts.forEachChild(n, (x) => { const a = x.getStart(); if (a < pos) return; s += src.slice(pos, a) + this.out(x, c); pos = x.end; });
    return s + src.slice(pos, n.end);
  }
  #inside(n, root) { for (let x = n; x; x = x.parent) if (x === root) return true; return false; }
  /** How a variable is reached from inside an update file. */
  name(n, c) {
    const s0 = this.sym(n); if (!s0) return null;
    const s = this.real(s0);
    if (s0.flags & ts.SymbolFlags.Alias) {
      const d = s0.declarations?.[0];
      const imp = d && ts.findAncestor(d, ts.isImportDeclaration);
      const target = s?.declarations?.[0] && this.modOf.get(s.declarations[0].getSourceFile());
      if (target && !ts.isNamespaceImport(d) && !ts.isSourceFile(s.declarations[0])) return this.modName(target, this.#declName(s), c);
      if (!imp && !target) { const o = this.#origin(s0); return o && this.#ext(o, c, n); }
      if (target) { // `import * as stats`, handed on as a whole
        return `({${this.checker.getExportsOfModule(s).map((e) => [e, this.real(e)]).filter(([, x]) => this.#exists(x)).map(([e, x]) => { const m = x.valueDeclaration && this.modOf.get(x.valueDeclaration.getSourceFile()), o = m ? null : this.#origin(e); return m ? `get ${q(e.name)}(){return ${this.modName(m, this.#declName(x), c)}}` : o ? `get ${q(e.name)}(){return ${this.#ext(o, c, n)}}` : null; }).filter(Boolean).join(',')}})`;
      }
      const o = this.#origin(s0); return o && this.#ext(o, c, n);
    }
    const h = this.home(s); if (!h) return null;
    if (h.module) return this.modName(h.module, this.#declName(s), c);
    if (h.self || !c.root || this.#inside(h.scope, c.root)) return null;
    return `$v.${n.text}`;
  }
  #ext(o, c, n) { const spec = o.file ? 'here:' + o.file : o.pkg; (((this.wants ??= {})[spec]) ??= new Set()).add(o.name); const by = this.modOf.get(n.getSourceFile())?.id; if (by && c.needs) (c.needs[spec] ??= new Set()).add(by); let x = c.ext.get(spec); if (!x) c.ext.set(spec, x = `$x[${q(spec)}]`); return o.name === '*' ? x : /^[\w$]+$/.test(o.name) ? `${x}.${o.name}` : `${x}[${q(o.name)}]`; }
  /** Does this name exist while the program runs? Unknown names count: a package without types. */
  #exists(s) { return !s || s.flags === 0 || !s.declarations || !!(s.flags & ts.SymbolFlags.Value); }
  /** The file or package a specifier leads to. */
  locate(spec, sf) {
    const r = resolve(spec, sf.fileName, this.options), m = r && this.modOf.get(this.program.getSourceFile(r.resolvedFileName)); if (m) return { m };
    if (this.options.given && !m && /^[./]/.test(spec)) return { pkg: '/' + path.relative(this.root, spec[0] === '/' ? path.join(this.root, spec) : path.resolve(path.dirname(sf.fileName), spec)).replaceAll('\\', '/') };
    if (!r || r.isExternalLibraryImport || /[\\/]node_modules[\\/]/.test(r.resolvedFileName)) { const f = !r && /^\.\.?\//.test(spec) && path.resolve(path.dirname(sf.fileName), spec); if (!f || !fs.existsSync(f)) return { pkg: spec }; return this.#carry(f) ?? { pkg: spec }; }
    return this.#carry(r.resolvedFileName.replace(/\.d\.([cm]?)ts$/, '.$1js')) ?? { pkg: spec };
  }
  /** Plain JavaScript next to the TypeScript, for example written by another tool. It is not read, so it goes along as it is. */
  #carry(f) {
    const file = path.relative(this.root, f).replaceAll('\\', '/'); if (file.startsWith('..') || !/\.[cm]?js$/.test(f) || !fs.existsSync(f)) return null;
    if (!this.carried.has(file)) { const text = fs.readFileSync(f, 'utf8'); this.carried.set(file, text); for (const x of ts.preProcessFile(text, true, true).importedFiles) if (/^\.\.?\//.test(x.fileName)) this.#carry(path.resolve(path.dirname(f), x.fileName)); }
    return { file };
  }
  /** Follow a name through files that only pass it on, to the package that has it. */
  #origin(s, seen = new Set()) {
    for (; s && !seen.has(s);) {
      seen.add(s); const d = s.declarations?.[0]; if (!d) return null; const by = ts.findAncestor(d, (x) => ts.isImportDeclaration(x) || ts.isExportDeclaration(x) || ts.isImportEqualsDeclaration(x));
      if (by && ts.isImportEqualsDeclaration(by)) { if (!ts.isExternalModuleReference(by.moduleReference)) return null; const to = this.locate(by.moduleReference.expression.text, by.getSourceFile()); return to.m ? null : { ...to, name: 'default' }; }
      if (!by) return null; if (!by.moduleSpecifier) { s = this.checker.getExportSpecifierLocalTargetSymbol(d); continue; }
      const name = ts.isNamespaceImport(d) || ts.isNamespaceExport(d) ? '*' : ts.isImportClause(d) ? 'default' : (d.propertyName ?? d.name).text, to = this.locate(by.moduleSpecifier.text, by.getSourceFile()); if (!to.m) return { ...to, name };
      const found = this.#within(to.m, name, seen); if (!found || found.pkg || found.file) return found; s = found;
    }
    return null;
  }
  #within(m, name, seen) {
    const own = m.sf.symbol?.exports?.get(name); if (own) return own;
    for (const st of m.sf.statements) if (ts.isExportDeclaration(st) && !st.exportClause && st.moduleSpecifier) { const to = this.locate(st.moduleSpecifier.text, m.sf); if (!to.m) { const t = this.checker.getSymbolAtLocation(st.moduleSpecifier); if (!t || this.checker.getExportsOfModule(t).some((e) => e.name === name)) return { ...to, name }; } else if (!seen.has(to.m)) { seen.add(to.m); const r = this.#within(to.m, name, seen); if (r) return r; } }
    return null;
  }
  /** How an import or export is written in the build: the exact file, and only what exists at run time. */
  #link(st, m, own) {
    const spec = st.moduleSpecifier, imp = ts.isImportDeclaration(st), clause = imp ? st.importClause : st.exportClause; if (clause?.isTypeOnly || st.isTypeOnly) return '';
    let to = null, attrs = st.attributes?.getText() ?? '';
    if (spec && this.options.given?.keep) to = spec.text;
    else if (spec) { const t = own?.[spec.text]; to = this.locate(spec.text, m.sf); const f = t ?? (to.m ? this.jsName(to.m.file) : to.file); if (f) { to = path.posix.relative(path.posix.dirname(m.file), f).replace(/^(?!\.)/, './'); attrs = ''; } else to = to.pkg ?? spec.text; }
    const keep = (e) => !e.isTypeOnly && this.#exists(this.real(!imp && !spec ? this.checker.getExportSpecifierLocalTargetSymbol(e) : this.checker.getSymbolAtLocation(e.name))), named = (l) => l.filter(keep).map((e) => (e.propertyName ? `${e.propertyName.getText()} as ` : '') + e.name.getText()), end = spec ? ` from ${q(to)}${attrs && ' ' + attrs};` : ';';
    if (!clause) return imp ? `import ${q(to)}${attrs && ' ' + attrs};` : `export *${end}`;
    if (!imp) { if (ts.isNamespaceExport(clause)) return `export * as ${clause.name.getText()}${end}`; const l = named(clause.elements); return l.length ? `export {${l.join(', ')}}${end}` : spec && this.options.verbatimModuleSyntax ? `import ${q(to)};` : ''; }
    const parts = []; if (clause.name && this.#exists(this.real(this.checker.getSymbolAtLocation(clause.name)))) parts.push(clause.name.text);
    const b = clause.namedBindings; if (b && ts.isNamespaceImport(b)) parts.push(`* as ${b.name.text}`); else if (b) { const l = named(b.elements); if (l.length) parts.push(`{ ${l.join(', ')} }`); }
    return parts.length ? `import ${parts.join(', ')}${end}` : this.options.verbatimModuleSyntax ? `import ${q(to)};` : '';
  }
  #declName(s) { const d = s.valueDeclaration ?? s.declarations[0]; if (ts.isExportAssignment(d)) return '$default'; return d.name && ts.isIdentifier(d.name) ? d.name.text : s.name === 'default' ? '$default' : s.name; }
  modName(m, name, c) { if (c.local.has(`${m.id}#${name}`)) return `$c${m.i}_${name}`; c.mods.add(m); return `$m${m.i}.${name}`; }
  priv(key, c) { let i = this.privNames ??= new Map(Object.entries(this.prev?.hidden ?? {})); if (!i.has(key)) i.set(key, `$P${i.size}`); c.priv.add(key); return i.get(key); }
  g(m, c) { if (!c.pay) return '$g'; c.gens.add(m); return `$g${m.i}`; }

  #rule(n, c) {
    const sub = c.sub?.get(n); if (sub !== undefined) return typeof sub === 'string' ? sub : sub(c);
    if (this.wire) { const w = this.#wired(n, c); if (w !== undefined) return w; if (this.flow.doors.conv.has(n) && !(c.door ??= new Set()).has(n)) { c.door.add(n); let t = this.out(n, c); c.door.delete(n); const short = ts.isShorthandPropertyAssignment(n.parent) && n.parent.name === n; if (short && t.startsWith(`${n.text}: `)) t = t.slice(n.text.length + 2); t = this.flow.doors.wrap(n, t); return short ? `${n.text}: ${t}` : t; } }
    if (this.wire?.reads(n)) return '$r.wire.parse';
    if (this.options.given && c.begun !== n && ts.isVariableDeclaration(n.parent)) { const k = this.#begins(n); if (k) return `$r.begin(${k},()=>${this.out(n, { ...c, begun: n })})`; if (n.parent.initializer === n && this.#held(unwrap(n)) && c.begun !== n) return this.#hold(unwrap(n), this.out(n, { ...c, begun: n })); }
    if (ts.isTypeNode(n) && !ts.isExpressionWithTypeArguments(n)) return n.getText();
    // An update holds code from .ts and .tsx files, so it is written in what both understand.
    if (ts.isTypeAssertionExpression(n)) return `(${this.out(n.expression, c)} as ${n.type.getText()})`;
    if (ts.isTypeParameterDeclaration(n)) return n.getText() + (ts.isArrowFunction(n.parent) && n.parent.typeParameters.length === 1 && !n.parent.typeParameters.hasTrailingComma ? ',' : '');
    if (ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n)) return c.pay ? '' : n.getText();
    const f = this.fns.get(n);
    if (f && !c.plain && !(ts.isClassLike(n.parent) && !this.classes.has(n.parent))) return this.fn(f, c);
    if (this.classes.has(n)) return this.cls(n, c);
    if (this.options.given && !c.pay && ts.isVariableDeclarationList(n) && n.flags & ts.NodeFlags.Const && ts.isSourceFile(n.parent.parent) && n.declarations.some((d) => [...this.fns.values()].some((f) => f.mod.sf === n.getSourceFile() && this.#part(f.node)?.d === d))) return this.raw(n, c).replace(/^(\s*)const\b/, '$1let');
    if (ts.isPrivateIdentifier(n)) {
      const k = this.privates.get(this.checker.getSymbolAtLocation(n));
      if (k) return this.priv(k, c);
    }
    if (ts.isPropertyAccessExpression(n)) {
      const k = ts.isPrivateIdentifier(n.name) && this.privates.get(this.checker.getSymbolAtLocation(n.name));
      const obj = this.#object(n, c), dot = n.questionDotToken ? '?.' : '';
      if (k) return `${obj}${dot}[${this.priv(k, c)}]`;
      if (c.pay && ts.isIdentifier(n.expression)) { // ns.member, where ns is a project file
        const s = this.sym(n.expression), d = s?.declarations?.[0];
        if (d && ts.isNamespaceImport(d)) { const t = this.real(this.checker.getSymbolAtLocation(n.name)), m = t?.declarations?.[0] && this.modOf.get(t.declarations[0].getSourceFile()); if (m) { const x = this.modName(m, this.#declName(t), c); return this.#callee(n) ? `(0,${x})` : x; } }
      }
      if (obj !== null) return `${obj}${dot || (this.#wrapped(n, c) && n.flags & ts.NodeFlags.OptionalChain ? '?.' : '.')}${n.name.text}`;
    }
    if (c.pay && ts.isIdentifier(n) && this.isRef(n)) {
      const x = this.name(n, c); if (x === null) return this.#whole(n, c, n.text);
      if (ts.isShorthandPropertyAssignment(n.parent) && n.parent.name === n) return `${n.text}: ${x}`;
      return this.#whole(n, c, this.#callee(n) ? `(0,${x})` : x);
    }
    if (c.pay && this.freshAt?.has(n) && !c.old?.has(n)) { (c.old ??= new Set()).add(n); const t = this.out(n, c); c.old.delete(n); return `$r.fresh(${t},${this.#desc(this.freshAt.get(n), c)})`; }
    if (c.pay && ts.isExpression(n) && !c.skip?.has(n)) { const w = this.#whole(n, c, null); if (w) return w; }
    if (c.pay && ts.isObjectLiteralExpression(n)) {
      const t = this.checker.getContextualType(n), k = t && this.typeShape(t), all = new Set(k && c.pending[k]?.down ? [k] : []);
      for (const x of [t, this.checker.getTypeAtLocation(n)]) if (x) for (const y of this.bears(x)) if (c.pending[y]?.mark) all.add(y);
      for (const y of this.stampAt?.get(n) ?? []) all.add(y);
      if (all.size) return [...all].reduce((s, y) => `$r.K(${s},${this.U(y, c)})`, this.raw(n, c));
    }
    if (c.pay && ts.isElementAccessExpression(n)) { const k = this.#indexed(n, c); if (k) return `$r.up(${this.out(n.expression, c)},${this.U(k, c)})${n.questionDotToken ? '?.' : ''}[${this.out(n.argumentExpression, c)}]`; }
    if (ts.isVariableDeclaration(n) && c.pay && (ts.isObjectBindingPattern(n.name) || ts.isArrayBindingPattern(n.name)) && n.initializer) { const w = this.#pattern(n.name, this.out(n.initializer, c), c); return `${this.out(n.name, c)} = ${w}`; }
    if (ts.isCallExpression(n) && n.expression.kind === K.ImportKeyword && c.pay && ts.isStringLiteralLike(n.arguments[0])) {
      const t = this.checker.getSymbolAtLocation(n.arguments[0])?.valueDeclaration, m = t && this.modOf.get(t);
      if (m) return `$r.open(${q(m.id)})`;
    }
    if (ts.isCallExpression(n) && n.expression.kind === K.ImportKeyword && !c.pay && n.arguments[0] && ts.isStringLiteralLike(n.arguments[0])) {
      const m = this.modOf.get(n.getSourceFile()), to = this.locate(n.arguments[0].text, m.sf), f = to.m ? this.jsName(to.m.file) : to.file; if (f) return `import(${q(path.posix.relative(path.posix.dirname(m.file), f).replace(/^(?!\.)/, './'))})`;
    }
    if (ts.isCallExpression(n) && n.expression.kind === K.ImportKeyword && c.pay) return `$r.load1(${this.out(n.arguments[0], c)},${q(this.modOf.get(n.getSourceFile()).file)})`;
    if (ts.isNewExpression(n)) { // a worker's file: always the one that belongs to the version running now
      const u = metaUrl(n), r = u && resolve(u, n.getSourceFile().fileName, this.options), m = r && this.modOf.get(this.program.getSourceFile(r.resolvedFileName));
      if (m) return `$r.at(${q(this.jsName(m.file))}${c.pay ? '' : `,new URL(${q(this.jsName(u))},import.meta.url)`})`;
    }
    if (ts.isMetaProperty(n) && n.keywordToken === K.ImportKeyword && c.pay) { const m = this.modOf.get(n.getSourceFile()); return `$r.meta(${q(m.id)},${q(this.jsName(m.file))})`; }

    // Async work remembers which version it belongs to.
    if (c.fn) {
      if (ts.isAwaitExpression(n)) return `$r.R(await $r.L(${this.out(n.expression, c)},$z,$z=1),$c)`;
      if (ts.isYieldExpression(n) && !n.asteriskToken) return `$r.R(yield $r.L(${n.expression ? this.out(n.expression, c) : 'undefined'},$z,$z=1),$c)`;
      if (ts.isTryStatement(n)) return `try${this.block(n.tryBlock, c)}${n.catchClause ? `catch${n.catchClause.variableDeclaration ? `(${this.out(n.catchClause.variableDeclaration, c)})` : ''}${this.block(n.catchClause.block, c, '$z&&$r.R(0,$c);')}` : ''}${n.finallyBlock ? `finally${this.block(n.finallyBlock, c, '$z&&$r.R(0,$c);')}` : ''}`;
    }
    const endless = c.fn && this.endless(n) && (n.awaitModifier || this.#mentions(n.statement, (x) => ts.isAwaitExpression(x)));
    const again = endless ? `${n.awaitModifier ? '$r.R(0,' : ''}$c=$r.P($c,${c.fn.slot})${n.awaitModifier ? ')' : ''};` : '';
    if (ts.isForStatement(n) || ts.isForOfStatement(n) || ts.isForInStatement(n) || again) {
      const s = this.scopes.get(n);
      if (s || again) {
        const src = n.getSourceFile().text; let head = '', pos = n.getStart();
        ts.forEachChild(n, (x) => { if (x === n.statement) return; head += src.slice(pos, x.getStart()) + (n.awaitModifier && x === n.expression ? `$r.A(${this.out(x, c)},()=>{const o=$z;$z=1;return o})` : this.#loop(n, x, c)); pos = x.end; });
        head += src.slice(pos, n.statement.getStart());
        const pre = again + (s ? this.accessor(s, c) : '');
        const body = ts.isBlock(n.statement) ? this.block(n.statement, c, pre) : `{${pre}${this.out(n.statement, c)}}`;
        return n.awaitModifier && !ts.isLabeledStatement(n.parent) ? `{${head}${body}$z&&$r.R(0,$c);}` : head + body;
      }
    }
    if (c.pay && ts.isExpression(n) && ts.isForOfStatement(n.parent) && n.parent.expression === n && !c.eachDone?.has(n)) { (c.eachDone ??= new Set()).add(n); const t = this.#loop(n.parent, n, c); c.eachDone.delete(n); return t; }
    if (ts.isBlock(n)) return this.block(n, c);
    return undefined;
  }
  /** Messages: what arrives is brought up to date first, what leaves is turned back last. */
  #wired(n, c) {
    const done = c.wired ??= new Map(), at = done.get(n) ?? 0, w = this.wire; if (at > 2) return undefined;
    const has = [w.give.has(n) || w.tell.has(n), c.pay && this.freshAt?.has(n) && w.take.has(n), w.take.has(n)], i = has.findIndex((x, j) => x && j >= at); if (i < 0) return undefined;
    done.set(n, i + 1); let t = this.out(n, c); done.set(n, at);
    const short = ts.isShorthandPropertyAssignment(n.parent) && n.parent.name === n; if (short && t.startsWith(`${n.text}: `)) t = t.slice(n.text.length + 2);
    if (i === 0) t = w.wrap('tell', n, w.wrap('give', n, t));
    else if (i === 1) { (c.old ??= new Set()).add(n); t = `$r.fresh(${t},${this.#desc(this.freshAt.get(n), c)})`; }
    else t = w.wrap('take', n, t);
    return short ? `${n.text}: ${t}` : t;
  }
  #callee(n) { const p = n.parent; return ts.isCallExpression(p) && p.expression === n || ts.isTaggedTemplateExpression(p) && p.tag === n; }
  U(k, c) { c.shapes.add(k); return `$u${[...c.shapes].indexOf(k)}`; }
  #wrapped(n, c) {
    if (!c.pay || n.expression.kind === K.SuperKeyword) return null;
    const k = this.propShape(this.checker.getSymbolAtLocation(n.name));
    if (!k || !c.pending[k]?.fields.includes(n.name.text)) return null;
    if (c.pending[k].mark) return k;
    return this.typeShape(this.checker.getNonNullableType(this.checker.getTypeAtLocation(n.expression))) ? k : null;
  }
  #object(n, c) {
    const k = this.#wrapped(n, c), o = this.out(n.expression, c);
    return k ? `$r.up(${o},${this.U(k, c)})` : o;
  }
  #indexed(n, c) {
    const t = this.checker.getNonNullableType(this.checker.getTypeAtLocation(n.expression)), a = n.argumentExpression;
    if (ts.isStringLiteralLike(a)) { const k = this.propShape(t.getProperty(a.text)); return k && c.pending[k]?.fields.includes(a.text) ? k : null; }
    return [...this.bears(t)].find((k) => c.pending[k]) ?? null;
  }
  /** Does this pattern pick out a field that may still need converting? */
  #picks(p, c) {
    if (ts.isArrayBindingPattern(p)) return p.elements.some((e) => !ts.isOmittedExpression(e) && !ts.isIdentifier(e.name) && this.#picks(e.name, c));
    const t = this.checker.getTypeAtLocation(p);
    return p.elements.some((e) => { if (e.dotDotDotToken) return [...this.bears(t)].some((k) => c.pending[k]); const nm = (e.propertyName ?? e.name).getText(), k = this.propShape(t.getProperty(nm)); return !!(k && c.pending[k]?.fields.includes(nm)) || !ts.isIdentifier(e.name) && this.#picks(e.name, c); });
  }
  #pattern(p, text, c) {
    if (!this.#picks(p, c)) return text; const d = this.#desc(this.checker.getTypeAtLocation(p), c); return d === '{}' ? text : `$r.deep(${text},${d})`;
  }
  /** `for (const { price } of items)` */
  #loop(loop, x, c) {
    const t = this.out(x, c); if (!c.pay || !ts.isForOfStatement(loop) || loop.awaitModifier || x !== loop.expression || !ts.isVariableDeclarationList(loop.initializer)) return t;
    const p = loop.initializer.declarations[0].name; if (ts.isIdentifier(p) || !this.#picks(p, c)) return t;
    return `$r.each(${t},${this.#desc(this.checker.getTypeAtLocation(p), c)})`;
  }
  #desc(t, c) {
    const w = (d) => { const o = [], s = (d.s ?? []).filter((k) => c.pending[k]); if (s.length) o.push(`s:[${s.map((k) => this.U(k, c))}]`); for (const k of ['a', 'm', 'i']) if (d[k]) o.push(`${k}:${w(d[k])}`); if (d.f) o.push(`f:{${Object.entries(d.f).map(([k, v]) => `${q(k)}:${w(v)}`)}}`); return `{${o}}`; };
    const d = this.describe(this.awaited(t)); return d ? w(d) : '{}';
  }
  awaited(t) { return this.checker.getAwaitedType?.(t) ?? t; }
  #whole(n, c, text) {
    if (!this.leaves(n)) return text;
    const d = this.describe(this.checker.getTypeAtLocation(n)); if (!this.descShapes(d).some((k) => c.pending[k])) return text;
    if (text === null) { (c.skip ??= new Set()).add(n); text = this.out(n, c); c.skip.delete(n); }
    return `$r.deep(${text},${this.#desc(this.checker.getTypeAtLocation(n), c)})`;
  }

  block(b, c, pre = '') {
    const s = !isFnLike(b.parent) && this.scopes.get(b);
    const src = b.getSourceFile().text; let out = '{' + pre + (s ? this.accessor(s, c) : ''), pos = b.getStart() + 1;
    for (const st of b.statements) { out += src.slice(pos, st.getStart()) + this.out(st, c); pos = st.end; }
    return out + src.slice(pos, b.end);
  }
  parentScope(n, c) { const p = this.scopeAt(n); if (!p) return 'null'; return c.root && !this.#inside(p.node, c.root) ? '$sp' : p.v; }
  accessor(s, c) {
    const g = this.g(s.mod, c), names = [...s.names], id = `s${this.scopeIx(s)}`;
    (c.meta[s.mod.i] ??= {})[id] = { id: s.id, names: names.map((x) => x[0]) };
    return `const ${s.v}=(k,w,v)=>{switch(k){${names.map(([n, h], i) => `case ${i}:${h.kind === 'v' ? `if(w)${n}=v;` : ''}return ${n};`).join('')}case -1:return ${this.parentScope(s.node, c)};case -2:return ${g}.${id};}};`;
  }
  scopeIx(s) { return s.v.slice(2); }

  /** A function, with its slot check and bookkeeping. */
  fn(f, c, how = {}) {
    const n = f.node, arrow = ts.isArrowFunction(n), ctor = ts.isConstructorDeclaration(n), asFn = how.asFunction;
    const live = f.live && !ctor, g = live && this.g(f.mod, c), slot = `${g}.f${f.n}`, early = this.options.given && !c.pay && ts.isFunctionDeclaration(n) && ts.isSourceFile(n.parent) ? `${g}?.f${f.n}` : slot; // hoisted: may be called before its file has begun
    const track = live && f.async && f.awaits;
    if (live) { const d = c.slots[f.mod.i] ??= {}; if (!how.noStub) d['f' + f.n] = 'undefined'; if (track) d['a' + f.n] = '0'; }
    const inner = { ...c, fn: track ? { ...f, slot } : null };
    // Parameters. Defaults and patterns move into the body so the slot check comes first.
    const ps = [], pro = []; let rest = null;
    if (ctor) ps.push(...n.parameters.map((p) => this.raw(p, c)));
    else n.parameters.forEach((p, i) => {
      if (p.name.getText() === 'this') return;
      if (p.dotDotDotToken) { if (ts.isIdentifier(p.name)) rest = p.name.text; else { rest = `$p${i}`; pro.push(`let ${this.out(p.name, c)}=${rest};`); } ps.push(`...${rest}`); return; }
      if (ts.isIdentifier(p.name) && !p.initializer) { ps.push(p.name.text); return; }
      ps.push(`$p${i}${p.initializer ? '=undefined' : ''}`);
      let v = p.initializer ? `$p${i}===undefined?(${this.out(p.initializer, c)}):$p${i}` : `$p${i}`;
      if (!ts.isIdentifier(p.name) && c.pay) v = this.#pattern(p.name, v, c);
      pro.push(`let ${this.out(p.name, c)}=${v};`);
    });
    let stub = '';
    if (live && !how.noStub) {
      const plain = ps.map((p) => p.replace('=undefined', ''));
      if (arrow && !asFn && !rest) ps.push('...$a');
      const call = arrow && !asFn ? `$f.call(${['this', ...plain, ...(rest ? [] : ['...$a'])].join(',')})` : '$f.apply(this,arguments)';
      const gate = track ? `if(${slot}.gate!==undefined&&$r.ep===null)await ${slot}.gate;` : '';
      const scope = this.units[f.key]?.kind === 'closure' ? this.parentScope(n, c) : 'null';
      stub = `if(${early}!==undefined){${gate}const $f=$r.pick(${slot},${scope});if($f!==null)return ${f.gen ? 'yield* ' : ''}${call};}`;
    }
    if (live && c.pay) stub += this.#kept(f, c, ps, rest);
    const see = this.#sees(f), s = this.scopes.get(n), acc = s ? this.accessor(s, c) : '';
    let body;
    if (ts.isBlock(n.body)) body = this.block(n.body, inner, acc); else body = `{${acc}return (${this.out(n.body, inner)});}`;
    if (see) body = `{${see}${body.slice(1)}`;
    if (track) body = `{${stub}${pro.join('')}let $c=$r.I(),$z=0;${g}.a${f.n}++;try${body}finally{${g}.a${f.n}--;$r.O($c,$z);}}`;
    else body = `{${stub}${pro.join('')}${(how.pre ?? '')}${body.slice(1)}`;
    const a = f.async ? 'async ' : '';
    if (arrow && !asFn) return `${a}(${ps.join(',')})=>${body}`;
    if (how.member) return `${how.member}(${ps.join(',')})${body}`;
    const inObj = ts.isObjectLiteralExpression(n.parent) && !asFn;
    if (inObj) return `${ts.isGetAccessor(n) ? 'get ' : ts.isSetAccessor(n) ? 'set ' : a}${f.gen ? '*' : ''}${this.out(n.name, c)}(${ps.join(',')})${body}`;
    const nm = n.name && ts.isIdentifier(n.name) && !ts.isMethodDeclaration(n) && !ts.isAccessor(n) ? n.name.text : '';
    const mods = ts.isFunctionDeclaration(n) && !c.expr && !asFn ? (has(n, K.ExportKeyword) ? 'export ' : '') + (has(n, K.DefaultKeyword) ? 'default ' : '') : '';
    return `${mods}${a}function${f.gen ? '*' : ''} ${nm || (mods.includes('default') ? '$default' : '')}(${ps.join(',')})${body}`;
  }

  /** A framework draws again what it drew with a function that changed. So it has to know which ones it used. */
  #sees(f) {
    const name = this.options.given?.uses.get(f.mod.sf.fileName); if (!name || !f.live || f.async || f.gen || ts.isConstructorDeclaration(f.node)) return '';
    if (!frameworks[name].in) return ''; return frameworks[name].in === 'any' || this.#component(f.node) ? `$r.see.${name}?.${ts.isArrowFunction(f.node) ? '()' : 'call(this)'};` : '';
  }
  /** Some frameworks run a component once and never again. Theirs are wrapped, so that a changed one can start afresh in its place. */
  #held(n) { if (!n) return false; if (n.$held !== undefined) return n.$held; const u = this.options.given && this.units[this.fns.get(n)?.key]; return n.$held = !!u && u.kind === 'function' && !!frameworks[this.options.given.uses.get(n.getSourceFile().fileName)]?.once && this.#component(n); }
  #hold(n, text) { return `$r.hold.${this.options.given.uses.get(n.getSourceFile().fileName)}(${text})`; }
  /** `const [count, set] = createSignal(0)`: what a component starts with, and hands on when it starts afresh. A value made from its own variables, or from functions, is worked out again instead. */
  #begins(e) {
    const d = e.parent; if (!ts.isVariableDeclaration(d) || d.initializer !== e || !ts.isCallExpression(e)) return null;
    const n = ts.findAncestor(d, isFnLike); if (!this.#held(n) || this.#wrote(d) || ts.isIdentifier(d.name) && /^(\$\$|_\$)/.test(d.name.text)) return null;
    let x = e.expression; while (ts.isPropertyAccessExpression(x)) x = x.expression; if (!ts.isIdentifier(x) || !this.sym(x) || !this.#origin(this.sym(x))?.pkg) return null;
    const own = (y) => isFnLike(y) || ts.isIdentifier(y) && this.isRef(y) && (() => { const s = this.sym(y), z = s?.valueDeclaration; return !!z && (z.pos >= n.pos && z.end <= n.end) || this.checker.getSignaturesOfType(this.checker.getTypeAtLocation(y), 0).length > 0; })() || !!ts.forEachChild(y, (z) => own(z) || undefined);
    return e.arguments.some(own) ? null : q(`${d.name.getText()}=${this.#code(e)}`);
  }
  /** A function the framework calls to draw with. One that is also called by hand is not: it is part of whatever calls it. */
  #component(n) {
    if (ts.isMethodDeclaration(n) || ts.isAccessor(n)) return false;
    let x = n; while (ts.isParenthesizedExpression(x.parent) || ts.isCallExpression(x.parent) && x.parent.arguments[0] === x) x = x.parent;
    const d = ts.isFunctionDeclaration(n) ? n : ts.isVariableDeclaration(x.parent) ? x.parent : null, name = d?.name ?? n.name; if (!d) return ts.isExportAssignment(x.parent);
    if (!name || has(d, K.DefaultKeyword)) return true; if (!/^[A-Z]/.test(name.text ?? '')) return false;
    return !!frameworks[this.options.given.uses.get(n.getSourceFile().fileName)]?.once || !this.everyUse(this.real(this.sym(name))).some((u) => ts.isCallExpression(u.parent) && u.parent.expression === u);
  }

  /** Objects that were kept as they are go to the version of this function that understands them. */
  #kept(f, c, ps, rest) {
    for (const k in c.pending) {
      const u = c.pending[k].keep?.units[f.key]; if (!u) continue;
      const n = f.node, x = this.units[f.key], names = ps.map((p) => p.replace('=undefined', '')).filter((p) => p !== '...$a'); let shell;
      if (x.kind === 'function') shell = this.modName(f.mod, x.name, c);
      else { const nm = ts.isStringLiteral(n.name) ? n.name.getText() : ts.isPrivateIdentifier(n.name) ? this.priv(this.privates.get(this.checker.getSymbolAtLocation(n.name)), c) : q(n.name.getText()); shell = `Object.getOwnPropertyDescriptor(${this.modName(f.mod, this.classes.get(n.parent).name, c)}${has(n, K.StaticKeyword) ? '' : '.prototype'},${nm}).${ts.isGetAccessor(n) ? 'get' : 'value'}`; }
      return `{const $k=$r.kept(${u.arg === 'this' ? 'this' : names[u.arg]},${this.U(k, c)});if($k!==null)return $r.before($k,${shell},${x.kind === 'method' ? 'this' : 'undefined'},[${names}]);}`;
    }
    return '';
  }

  /** Decorators run once, when the class is made. An update never repeats them: what they wrapped calls the new code by itself. */
  #marks(n, c) { return ts.canHaveDecorators(n) ? (ts.getDecorators(n) ?? []).map((d) => `@${this.out(d.expression, c)}\n`).join('') : ''; }
  #decorated(n) { return n.$deco ??= [n, ...n.members].map((x) => (ts.canHaveDecorators(x) ? (ts.getDecorators(x) ?? []).map((d) => `${x === n ? '' : x.name?.getText()}${d.getText()}`).join() : '')).filter(Boolean).join('\n'); }
  memberName(x, c) { return ts.isPrivateIdentifier(x.name) ? `[${this.priv(this.privates.get(this.checker.getSymbolAtLocation(x.name)), c)}]` : this.out(x.name, c); }
  /** A top-level class. `only` limits it to the members an update replaces. */
  cls(n, c, only) {
    const k = this.classes.get(n), g = this.g(k.mod, c), out = [];
    const define = this.options.useDefineForClassFields ?? (this.options.target ?? 0) >= ts.ScriptTarget.ES2022;
    const fields = n.members.filter((x) => ts.isPropertyDeclaration(x) && !has(x, K.StaticKeyword) && !has(x, K.DeclareKeyword) && !has(x, K.AbstractKeyword));
    const wantCtor = !only || only.ctor;
    // Base-class initialisers run before the constructor body. If they do real work, move
    // them after the slot check so a replaced constructor does not run them twice.
    const lift = !k.derived && !only && fields.some((x) => x.initializer && !this.pure(x.initializer) && !this.fns.has(unwrap(x.initializer)));
    const lifted = lift ? fields.filter((x) => x.initializer).map((x) => { const nm = this.memberName(x, c); return `this${nm.startsWith('[') ? nm : /^["'\d]/.test(nm) ? `[${nm}]` : '.' + nm}=${this.out(x.initializer, c)};`; }).join('') : '';
    const cg = `${g}.f${k.n}`; let stub = '';
    if (!only) { (c.slots[k.mod.i] ??= {})['f' + k.n] = 'undefined'; stub = `if(${cg}!==undefined){const $f=$r.pick(${cg},null);if($f!==null)return Reflect.construct($f,arguments,new.target);}`; }
    for (const x of n.members) {
      const st = has(x, K.StaticKeyword) ? 'static ' : '';
      if (ts.isPropertyDeclaration(x)) {
        if (has(x, K.DeclareKeyword) || has(x, K.AbstractKeyword)) continue;
        if (only && (st || !wantCtor)) continue;
        const force = only?.force?.includes(x.name.getText());
        const init = x.initializer && !(lift && !st) ? ` = ${this.out(x.initializer, c)}` : '';
        if (init || define || force || this.#marks(x, c)) out.push(`${only ? '' : this.#marks(x, c)}${st}${this.memberName(x, c)}${init};`);
      } else if (ts.isConstructorDeclaration(x)) {
        if (x.body && wantCtor) out.push(this.fn(this.fns.get(x), c, { member: 'constructor', pre: stub + lifted }));
      } else if (ts.isMethodDeclaration(x) || ts.isAccessor(x)) {
        const f = this.fns.get(x); if (!f || only && !only.members.has(f.key)) continue;
        const acc = ts.isGetAccessor(x) ? 'get ' : ts.isSetAccessor(x) ? 'set ' : '';
        out.push((only ? '' : this.#marks(x, c)) + this.fn(f, c, { member: `${st}${acc}${f.async ? 'async ' : ''}${f.gen ? '*' : ''}${this.memberName(x, c)}`, noStub: !!only && only.members.get(f.key) === 'replace' }));
      } else if (ts.isClassStaticBlockDeclaration(x)) { if (!only) out.push(this.out(x, c)); }
    }
    if (!k.ctor && wantCtor && !only) out.push(k.derived ? `constructor(...$a){${stub}super(...$a);}` : `constructor(){${stub}${lifted}}`);
    { const k = this.shapeKey(n); if (c.pay && wantCtor && c.pending[k]?.mark) { const u = this.U(k, c); out.unshift(`[${u}.mark]=${u}.level;`); } }
    if (only?.force) for (const nm of only.force) if (!fields.some((x) => x.name.getText() === nm) && define === false) out.push(`${nm};`);
    const h = n.heritageClauses?.find((x) => x.token === K.ExtendsKeyword);
    const mods = c.expr ? '' : (has(n, K.ExportKeyword) ? 'export ' : '') + (has(n, K.DefaultKeyword) ? 'default ' : '');
    const marks = only ? '' : this.#marks(n, c), text = `${marks}${mods}class ${n.name?.text ?? '$default'}${h ? ` extends ${this.out(h.types[0].expression, c)}` : ''}{${out.join('\n')}}`;
    return c.expr && !only && this.#decorated(n) ? `(()=>{${text}\nreturn ${n.name?.text ?? '$default'};})()` : text;
  }

  strip(text, file) {
    const o = this.options, to = { target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext, jsx: o.jsx, jsxImportSource: o.jsxImportSource, jsxFactory: o.jsxFactory, useDefineForClassFields: o.useDefineForClassFields ?? (o.target ?? 0) >= ts.ScriptTarget.ES2022, experimentalDecorators: o.experimentalDecorators, rewriteRelativeImportExtensions: true, removeComments: false };
    const key = hash([ts.version, path.extname(file), JSON.stringify(to), text].join('\n')), had = this.written?.get(key) ?? this.before?.[key]; if (had !== undefined) { this.written?.set(key, had); return had; }
    const r = ts.transpileModule(text, { fileName: file, reportDiagnostics: true, compilerOptions: to });
    const bad = r.diagnostics?.filter((d) => d.category === 1 && d.code < 2000);
    if (bad?.length) throw new Error(`midair: could not compile ${file}: ${ts.flattenDiagnosticMessageText(bad[0].messageText, ' ')}\n${text.slice(Math.max(0, bad[0].start - 200), bad[0].start + 200)}`);
    this.written?.set(key, r.outputText); return r.outputText;
  }
  #ctx(pay) { return { pay, slots: [], meta: [], gens: new Set(), mods: new Set(), ext: new Map(), needs: {}, priv: new Set(), local: new Set(), shapes: new Set(), pending: this.pending }; }
  jsName(id) { return id.replace(/\.[cm]?[jt]sx?$/, '.js'); }

  /** The normal build. Returns { path: text }. */
  build(boot, own) {
    const files = {}, c = this.#ctx(false), given = this.options.given;
    for (const m of this.mods) {
      c.priv = new Set();
      const sf = m.sf; let body = '', pos = 0;
      for (const st of sf.statements) {
        body += sf.text.slice(pos, st.getStart()); pos = st.end;
        if (ts.isImportDeclaration(st) || ts.isExportDeclaration(st)) { body += this.#link(st, m, own); continue; }
        if (ts.isImportEqualsDeclaration(st) && ts.isExternalModuleReference(st.moduleReference)) { if (!st.isTypeOnly && this.#exists(this.real(this.checker.getSymbolAtLocation(st.name)))) { const to = this.locate(st.moduleReference.expression.text, m.sf); if (!to.m) body += `import ${st.name.text} from ${q(to.file ? path.posix.relative(path.posix.dirname(m.file), to.file).replace(/^(?!\.)/, './') : to.pkg)};`; else body += this.out(st, c); } continue; }
        if (ts.isExportAssignment(st) && !st.isExportEquals) body += `const $default = ${this.out(st.expression, c)};export {$default as default};`;
        else body += this.out(st, c);
        if (ts.isFunctionDeclaration(st) && this.#held(st)) { const nm = st.name?.text ?? '$default'; body += `\n${nm}=${this.#hold(st, nm)};`; }
      }
      const con = [], vars = [], parts = new Set([...this.fns.values()].filter((f) => f.mod === m).map((f) => this.#part(f.node)?.d).filter(Boolean));
      const add = (nm, k) => (k ? con.push(`get ${nm}(){return ${nm}}`) : vars.push(`${nm}:[()=>${nm},$n=>{${nm}=$n}]`));
      for (const st of sf.statements) {
        if (has(st, K.DeclareKeyword)) continue;
        if (ts.isVariableStatement(st)) for (const d of st.declarationList.declarations) for (const [nm] of this.#names(d.name)) add(nm, st.declarationList.flags & ts.NodeFlags.Const && !parts.has(d));
        else if ((ts.isFunctionDeclaration(st) && st.body || ts.isClassDeclaration(st)) ) add(st.name?.text ?? '$default', !parts.has(st));
        else if (ts.isEnumDeclaration(st) && !has(st, K.ConstKeyword)) add(st.name.text, 1);
        else if (ts.isExportAssignment(st)) add('$default', 1);
      }
      if (given) { // packed by a bundler: every file brings its own part, so that a page only loads what it needs
        const slots = [`rel:${q(this.version)}`, ...Object.entries(c.slots[m.i] ?? {}).map(([k, v]) => `${k}:${v}`), ...Object.entries(c.meta[m.i] ?? {}).map(([k, v]) => `${k}:${q(v)}`)], gives = this.#gives(m);
        const text = `import {$r} from ${q(given.boot)};${[...c.priv].map((k) => `const ${this.privNames.get(k)}=$r.sym(${q(k)});`).join('')}${gives.head}var $g=$r.gen(${q(m.id)},{${slots}});${gives.text}\n${body}\n$r.load(${q(m.id)},{${con}},{${vars}});$g.meta=()=>import.meta;\n`;
        files[given.name(m)] = this.strip(`${body.match(/^\s*(['"])use client\1;?/)?.[0] ?? ''}${text}`, m.file); continue;
      }
      const js = this.jsName(m.file), up = path.posix.relative(path.posix.dirname(js), 'midair.gen.js');
      const imp = `import {$r,g${m.i} as $g${[...c.priv].map((k) => ',' + this.privNames.get(k)).join('')}} from ${q(up.startsWith('.') ? up : './' + up)};`;
      const lead = body.match(/^#!.*\n/)?.[0] ?? '';
      const text = `${lead}${imp}${body.slice(lead.length)}\n$r.load(${q(m.id)},{${con}},{${vars}});$g.meta=()=>import.meta;\n`;
      files[js] = this.strip(text, m.file);
    }
    if (given) { files[given.main] = given.start(boot, this.#ways()); return files; }
    const lit = (m) => `{${[...Object.entries(c.slots[m.i] ?? {}).map(([k, v]) => `${k}:${v}`), ...Object.entries(c.meta[m.i] ?? {}).map(([k, v]) => `${k}:${q(v)}`), `open:()=>import(${q('./' + this.jsName(m.file))})`]}}`;
    for (const [f, text] of this.carried) files[f] = text;
    files['midair.gen.js'] = `import {$r} from '${own ? './' + own['midair/runtime'] : 'midair/runtime'}';\n${boot}\n${this.carried.size ? `$r.carry(${q([...this.carried.keys()])},import.meta.url);\n` : ''}export {$r};\n` +
      [...(this.privNames ?? [])].map(([k, v]) => `export const ${v}=$r.sym(${q(k)});\n`).join('') +
      this.mods.map((m) => `export const g${m.i}=$r.gen(${q(m.id)},${lit(m)});\n`).join('');
    return files;
  }

  /** What a file has from packages, for updates that need it as well. A whole package only if that is small. */
  #gives(m) {
    let head = '', text = ''; const had = new Map(), P = this.packs ??= {};
    for (const st of m.sf.statements) {
      if (!ts.isImportDeclaration(st) || !st.moduleSpecifier || st.importClause?.isTypeOnly || !st.importClause) continue; const to = this.locate(st.moduleSpecifier.text, m.sf); if (to.m || to.file) continue;
      const k = to.pkg, p = P[k] ??= { by: m.id, names: [] }; if (p.whole === undefined) { const s = this.checker.getSymbolAtLocation(st.moduleSpecifier); p.whole = /^\//.test(k) || !s || this.checker.getExportsOfModule(s).length <= 200; }
      if (p.whole) { if (!had.has(k)) { had.set(k, 1); const v = `$w${had.size}`; head += `import * as ${v} from ${q(given1(this, st, to))};`; text += `$r.give(${q(k)},${v});`; } continue; }
      const c = st.importClause, l = [...(c.name ? [['default', c.name]] : []), ...(c.namedBindings && ts.isNamedImports(c.namedBindings) ? c.namedBindings.elements.filter((e) => !e.isTypeOnly).map((e) => [(e.propertyName ?? e.name).text, e.name]) : [])].filter(([, n]) => this.#exists(this.real(this.checker.getSymbolAtLocation(n))));
      p.names.push(...l.map((x) => x[0]).filter((x) => !p.names.includes(x))); if (l.length) text += `$r.give(${q(k)},{${l.map(([x, n]) => `get ${q(x)}(){return ${n.text}}`)}},1);`;
    }
    return { head, text };
  }
  /** Which files the new code of a file reaches into. */
  #links(need) { const out = {}; for (const id of need) { const u = this.units[id]; for (const x of u.uses ?? []) { const to = this.units[x]?.module; if (to && to !== u.module && !(out[u.module] ??= []).includes(to)) out[u.module].push(to); } } return out; }
  /** How to load a file that a page has not needed yet: through the file that the program itself would load it with. */
  #ways() {
    const given = this.options.given, ids = new Map(this.mods.map((m) => [m.file, m])), at = {}, roots = {};
    for (const r of [...given.roots].map((f) => ids.get(f)).filter(Boolean)) { roots[r.id] = r; const seen = new Set([r.sf]), todo = [r.sf]; for (const f of todo) { const m = this.modOf.get(f); at[m.id] ??= r.id; for (const g of links(f, this.program, this.options).now) if (this.modOf.has(g) && !seen.has(g)) { seen.add(g); todo.push(g); } } }
    return { at, roots, packages: Object.fromEntries(Object.entries(this.packs ?? {}).map(([k, p]) => [k, p.by])) };
  }

  /** Remember which fields may still need converting in long-running programs. */
  settle(plan) {
    for (const [k, d] of Object.entries(plan.shapes)) {
      if (d.trivial) continue;
      const p = this.pending[k] ??= { fields: [], down: false };
      const M = Object.entries(d.meaning ?? {});
      p.fields = [...new Set([...p.fields, ...d.added, ...d.changed, ...M.filter(([, x]) => !x.keep).map(([f]) => f)])]; p.down ||= d.twoWay; if (d.meaning) p.mark = true;
      for (const [f, x] of M) if (x.keep) p.keep = { field: f, since: plan.to, units: x.keep.units, same: x.keep.same }; else if (x.again) (p.again ??= {})[f] = { since: plan.to, values: Object.fromEntries(x.again.values.map((v) => [v, this.units[v].hash])) };
    }
  }

  /** The update file: JavaScript that swaps the changed parts of a running program. */
  update(plan, decisionsText) {
    const c = this.#ctx(true); c.expr = true;
    const prev = this.prev;
    // Files that belong to some of the programs only (a page and its workers).
    const idOf = new Map(this.mods.map((m) => [m.file, m.id])), parts = (this.parts ?? []).map((p) => ({ starts: p.starts.map((f) => idOf.get(f)), files: new Set(p.files.map((f) => idOf.get(f))) }));
    const never = new Set(this.mods.filter((m) => !prev.modules[m.id]).map((m) => m.id).filter((id) => { const l = parts.filter((p) => p.files.has(id)); return l.length && l.every((p) => p.starts.every((s) => !prev.modules[s] && !Object.keys(prev.modules).some((o) => o.replace(/@.*/, '') === s.replace(/@.*/, '')))); }));
    const only = (id, code) => { const l = parts.filter((p) => p.files.has(id)); return !l.length || l.length === parts.length ? code : code.replace(/^\((undo)?\)=>\{/, (x) => `${x}if(!$r.runs(${q(l.flatMap((p) => p.starts))}))return;`); };
    const need = new Set(plan.steps.filter((s) => s.op !== 'retire').flatMap((s) => [...s.units, ...(s.effects ?? [])]).filter((id) => !never.has(this.units[id].module)));
    for (const id of need) if (this.units[id].kind === 'value') c.local.add(id);
    const rel = q(plan.to), mod = (id) => this.mods.find((m) => m.id === this.units[id].module);
    const values = [], steps = [], other = new Map(); // components that call other hooks than before cannot take over what the old ones hold
    if (this.options.given) for (const f of this.fns.values()) { const k = f.key, p = this.#part(f.node); if (p && prev.units[k] && this.units[k] && !never.has(this.units[k].module) && this.#allHooks(prev.units, k) !== this.#allHooks(this.units, k)) other.set(k, { f, ...p }); }
    const renewed = (id) => { for (const k of other.keys()) if (id === k || id.startsWith(k + '/')) return true; return false; };
    const ordered = [...this.unitNodes.keys()].filter((id) => need.has(id));
    const morph = (id) => prev.units[id]?.kind === 'value' && (this.units[id].shared || prev.units[id].shared); // somebody may be holding the old one
    for (const id of ordered) if (this.units[id].kind === 'value') {
      const n = this.unitNodes.get(id), nm = `$c${mod(id).i}_${this.units[id].name}`;
      if (ts.isEnumDeclaration(n)) values.push(`const ${nm}=(()=>{enum ${n.name.text} ${n.getText().slice(n.getText().indexOf('{'))};return ${n.name.text}})();`);
      else values.push(`${morph(id) ? 'let' : 'const'} ${nm}=${this.out(ts.isExportAssignment(n) ? n.expression : n.initializer, c)};`);
    }
    const names = new Map(); // class -> shell variable
    // The number for shared data goes up in the same instant as the code that understands it.
    const turn = plan.steps.filter((s) => s.op !== 'retire'), carrier = plan.contract?.code ? turn.find((s) => plan.contract.n !== plan.contract.from && s.shapes.some((k) => plan.contract.shapes.includes('shape:' + k))) ?? turn[0] : null;
    for (const s of plan.steps) {
      if (s.op === 'retire') continue;
      const pre = [], fns = [], set = [], defs = [], first = [], last = [], scopes = [], recasts = [], shapes = [], run = [];
      if (s === carrier) first.push(`(undo)=>{$r.wire.use(${plan.contract.code},${s.wait === 'quiet'},undo);}`);
      const here = new Set([...s.units, ...(s.effects ?? [])]), touched = new Map();
      for (const id of ordered) {
        if (!here.has(id) || other.size && renewed(id)) continue;
        const u = this.units[id], n = this.unitNodes.get(id), m = mod(id), f = this.fns.get(n), old = prev.units[id];
        const c1 = { ...c, root: null };
        if (u.kind === 'value' && morph(id)) { c.mods.add(m); first.push(`(undo)=>{const o=$m${m.i}.${u.name};$m${m.i}.${u.name}=$c${m.i}_${u.name}=$r.morph(o,$c${m.i}_${u.name},undo);undo.push(()=>{$m${m.i}.${u.name}=o});}`); }
        else if (u.kind === 'value') set.push(`[${q(m.id)},${q(u.name)},$c${m.i}_${u.name}]`);
        else if (u.kind === 'function') {
          let t = this.fn(f, c1, { noStub: !!old }); if (!old && this.#held(f.node)) t = this.#hold(f.node, t);
          if (old && /^[A-Z]/.test(u.name) && (old.hooks ?? '') !== (u.hooks ?? '')) { c.mods.add(m); last.push(`()=>{($r.remounts??=[]).push(()=>$m${m.i}.${u.name});}`); }
          if (old) fns.push(`{id:${u.n},mod:${q(m.id)},fn:${t}}`); else set.push(`[${q(m.id)},${q(u.name)},${t}]`);
        } else if (u.kind === 'constructor' || u.kind === 'method') {
          const key = u.kind === 'constructor' ? id : u.cls, node = u.kind === 'constructor' ? n : n.parent;
          if (!touched.has(key)) touched.set(key, { node, ctor: false, members: new Map(), m });
          const t = touched.get(key);
          if (u.kind === 'constructor') t.ctor = true; else t.members.set(id, old ? 'replace' : 'add');
        } else if (u.kind === 'closure') {
          if (!old || u.stuck) continue;
          fns.push(`{id:${u.n},mod:${q(m.id)},make:${this.detached(f, c)}}`);
        } else if (u.kind === 'state') {
          if (u.cls) { const k = [...this.classes.values()].find((x) => x.key === u.cls); if (!need.has(u.cls) || prev.units[u.cls]) last.push(`()=>{${this.modName(m, k.name, c)}[${q(n.name.getText())}]=${n.initializer ? this.out(n.initializer, c1) : 'undefined'};}`); continue; }
          if (old && old.kind !== 'value') { last.push(`(undo)=>{const o=$m${m.i}.${u.name};$m${m.i}.${u.name}=$D.state[${q(id)}](o);undo.push(()=>{$m${m.i}.${u.name}=o});}`); c.mods.add(m); continue; }
          if (ts.isExportAssignment(n)) { last.push(`()=>{$m${m.i}.$default=${this.out(n.expression, c1)};}`); c.mods.add(m); continue; }
          if (plan.carry[id]) { const o = prev.units[plan.carry[id]], p = this.mods.find((x) => x.id === o.module); c.mods.add(m); c.mods.add(p); last.push(`()=>{$m${m.i}.${u.name}=($D.state[${q(id)}].up??((x)=>x))($m${p.i}.${o.name});}`); continue; }
          if (n.$done === plan.to) continue; n.$done = plan.to; c.mods.add(m);
          const all = this.#names(n.name).map((x) => x[0]);
          last.push(only(m.id, ts.isIdentifier(n.name) ? `()=>{$m${m.i}.${u.name}=${n.initializer ? this.out(n.initializer, c1) : 'undefined'};}` : `()=>{const ${this.out(n.name, c1)}=${this.out(n.initializer, c1)};${all.map((x) => `$m${m.i}.${x}=${x};`).join('')}}`));
        } else if (u.kind === 'effect') { if (u.awaits) throw new Error(`${id}: top-level await in a new file`); (prev.modules[u.module] && !u.fills ? run : last).push(only(m.id, `()=>{${this.out(n, c1)}}`)); }
        else if (u.kind === 'opaque') throw new Error(`${id}: ${u.fixed}`);
      }
      for (const [key, t] of touched) {
        const isNew = !prev.units[key], name = this.classes.get(t.node).name, v = `$k${names.size}`; names.set(key + s.id, v);
        const c1 = { ...c, root: null };
        if (isNew) { pre.push(`const ${v}=$m${t.m.i}.${name}=${this.cls(t.node, c1)};`); c.mods.add(t.m); continue; }
        const sh = plan.shapes[key.replace(/\.constructor$/, '')];
        pre.push(`const ${v}=${this.cls(t.node, c1, { ctor: t.ctor, members: t.members, force: sh?.added })};`);
        const target = this.modName(t.m, name, c);
        if (t.ctor) fns.push(`{id:${this.units[key].n},mod:${q(t.m.id)},fn:${v}}`);
        for (const [mid, how] of t.members) {
          const n = this.unitNodes.get(mid), st = has(n, K.StaticKeyword);
          const nm = ts.isPrivateIdentifier(n.name) ? this.priv(this.privates.get(this.checker.getSymbolAtLocation(n.name)), c) : ts.isComputedPropertyName(n.name) ? this.out(n.name.expression, c1) : ts.isStringLiteral(n.name) ? n.name.getText() : q(n.name.getText());
          const from = st ? v : `${v}.prototype`;
          if (how === 'add') defs.push(`[()=>${target}${st ? '' : '.prototype'},${from},${nm}]`);
          else fns.push(`{id:${this.units[mid].n},mod:${q(t.m.id)},fn:Object.getOwnPropertyDescriptor(${from},${nm}).${ts.isGetAccessor(n) ? 'get' : ts.isSetAccessor(n) ? 'set' : 'value'}}`);
        }
      }
      for (const k of s.shapes) if (!plan.shapes[k].trivial) shapes.push(this.conversion(k, plan.shapes[k], c));
      if (s.units.some((id) => this.units[id].kind === 'closure')) for (const x of this.extras) {
        const init = x.given ? `($sp)=>$D.vars[${q(x.given)}]($r.view($sp))` : x.fn ? this.detached(x.fn, c) : `()=>(${x.init ? this.out(x.init, { ...c, root: null }) : 'undefined'})`;
        scopes.push(`{scope:${q(x.sid)},name:${q(x.name)},init:${init}}`);
      }
      if (s.meaning) {
        const F = (x) => (x.given ? `$r.only($D.meaning[${q(x.id)}])` : x.map ? `$r.codes(${q(x.map)})` : `$r.scale(${x.k},${x.c},${!!x.round})`);
        const names = (id) => { const m = mod(id); c.mods.add(m); return `$m${m.i}.${this.units[id].name}`; };
        for (const x of new Set(Object.values(plan.states).flat())) if (x.graph) last.push(`(undo)=>{const f=${F(x)};${x.self.map((id) => `{const o=${names(id)};${names(id)}=f(o);undo.push(()=>{${names(id)}=o});}`).join('')}${x.roots.length ? `$r.through([${x.roots.map(([id, n]) => `[${names(id)},${n}]`)}],${q(x.graph)},f,undo);` : ''}}`);
        for (const [id, list] of Object.entries(plan.states)) for (const x of list) {
          if (x.graph) continue;
          const m = mod(id), at = `$m${m.i}.${this.units[id].name}`; c.mods.add(m);
          last.push(x.path || x.box ? `(undo)=>{$r.within(${at},${q(x.path ?? null)},${!!x.box},${F(x)},undo);}` : `(undo)=>{const o=${at};${at}=${F(x)}(o);undo.push(()=>{${at}=o});}`);
        }
        for (const x of Object.values(plan.vars).flat()) recasts.push(`{scope:${q(x.scope)},name:${q(x.name)},path:${q(x.path ?? null)},box:${!!x.box},${x.graph ? `graph:${q(x.graph)},node:${x.node},` : ''}fixed:${!!x.fixed},f:${F(x)}}`);
      }
      const fnIds = [...s.units.map((u) => this.units[u].n), ...(s.gone ?? []).map((u) => prev.units[u].n)].filter((x) => x !== undefined && s.op === 'switch');
      steps.push(`{rel:${rel},id:${q(s.id)},op:${q(s.op)},wait:${q(s.wait)},linked:${s.wait === 'overlap' || s.wait === 'quiet'},units:${q(s.units)},fns:${q(fnIds)},make(){${pre.join('')}return {first:[${first}],set:[${set}],defs:[${defs}],scopes:[${scopes}],recasts:[${recasts}],shapes:[${shapes}],fns:[${fns}],last:[${last}],run:[${run}]};}}`);
    }
    if (this.options.given) { // a component that runs once shows what it used at that moment: start it again if any of that changed
      const dirty = new Set([...need].filter((id) => prev.units[id])), inner = new Map(); for (const id in this.units) for (let i = id.indexOf('/'); i > 0; i = id.indexOf('/', i + 1)) { const k = id.slice(0, i); if (this.units[k]) (inner.get(k) ?? inner.set(k, []).get(k)).push(id); }
      const held = new Set([...this.fns.values()].filter((f) => this.#held(f.node)).map((f) => f.key)), last = [];
      for (const k of held) if (prev.units[k] && !never.has(this.units[k].module)) {
        const seen = new Set([k]), todo = [k]; let hit = false;
        for (const id of todo) { if (dirty.has(id)) { hit = true; break; } for (const x of [...(inner.get(id) ?? []), ...(this.units[id]?.uses ?? [])]) if (!seen.has(x) && !held.has(x)) { seen.add(x); todo.push(x); } }
        if (hit) { const m = mod(k); c.mods.add(m); last.push(`()=>{($r.remounts??=[]).push(()=>$m${m.i}.${this.units[k].name});}`); }
      }
      for (const { f, d, name } of other.values()) { c.mods.add(f.mod); const at = `$m${f.mod.i}.${name}`, c1 = { ...c, root: null }; last.push(`(undo)=>{if(!$r.mod(${q(f.mod.id)}).loaded)return;const o=${at};${at}=${ts.isFunctionDeclaration(d) ? this.fn(f, c1) : this.out(d.initializer, c1)};undo.push(()=>{${at}=o});}`); }
      if (last.length) steps.push(`{rel:${rel},id:"again",op:"switch",wait:"none",linked:false,units:[],fns:[],make(){return {last:[${last}]};}}`);
    }
    const mods = [...new Set([...c.mods, ...c.gens])];
    const newFiles = this.mods.filter((m) => !prev.modules[m.id] && !never.has(m.id));
    const head = [
      decisionsText ? `const $D=(()=>{${decisionsText}})();` : 'const $D={};',
      ...[...c.gens].map((m) => `const $g${m.i}=$r.gen(${q(m.id)},{rel:${rel},${[...Object.entries(c.slots[m.i] ?? {}).map(([k, v]) => `${k}:${v}`), ...Object.entries(c.meta[m.i] ?? {}).map(([k, v]) => `${k}:${q(v)}`)]}});`),
      ...newFiles.map((m) => `$r.mod(${q(m.id)}).loaded=true;${m.id === m.file ? '' : `$r.alias.set(${q(m.file)},${q(m.id)});`}`),
      ...mods.map((m) => `const $m${m.i}=$r.mod(${q(m.id)}).view;`),
      ...[...c.priv].map((k) => `const ${this.privNames.get(k)}=$r.sym(${q(k)});`),
      ...[...c.shapes].map((k, i) => `const $u${i}=$r.U(${q(k)});`),
    ].join('\n');
    const text = `export const release=${q({ from: plan.from, to: plan.to })};\nexport const imp=(s)=>import(s);\n${[...this.carried.keys()].some((f) => !prev.carried?.[f]) || this.files.some((f) => /new\s+URL\([^)]*import\.meta\.url/.test(f.text)) ? 'export const files=true;\n' : ''}export const level=${LEVEL};\nexport const reversible=${plan.reversible};\nexport const externals=${q([...c.ext.keys()])};\nexport const needs=${q(Object.fromEntries(Object.entries(c.needs).map(([k, v]) => [k, [...v]])))};\n${parts.length ? `export const parts=${q(parts.map((p) => ({ starts: p.starts, files: [...p.files] })))};\n` : ''}${this.options.given ? `export const fresh=${q(newFiles.map((m) => m.id))};\nexport const links=${q(this.#links(need))};\n` : ''}export const renewed=${q(newFiles.filter((m) => m.id !== m.file).map((m) => m.file))};\nexport const modules=${q([...new Set(ordered.map((id) => this.units[id].module))])};\nexport default ($r,$x)=>{\n${head}\n${values.join('\n')}\nreturn [${steps.join(',\n')}];\n};\n`;
    return this.strip(text, 'update.tsx');
  }
  /** Can every object with a changed meaning be told apart, old from new? Returns what stands in the way. */
  certify() {
    const keys = Object.keys(this.pending).filter((k) => this.pending[k].mark && this.shapeNodes.has(k)); if (!keys.length) return [];
    const r = this.flow.certify(new Set(keys), this.decisions.outside ?? {}); this.freshAt = r.fresh; this.stampAt = r.stamp; return r.problems;
  }
  detached(f, c) {
    const scoped = !!this.scopeAt(f.node), c1 = { ...c, root: f.node, fn: null };
    return `(${scoped ? '$sp' : ''})=>{${scoped ? 'const $v=$r.view($sp);' : ''}return ${this.fn(f, c1, { asFunction: true, noStub: !!this.prev.units[f.key] })};}`;
  }
  conversion(key, d, c) {
    const [mid, name] = key.split('#'), m = this.mods.find((x) => x.id === mid), s = this.shapes[key], node = this.shapeNodes.get(key);
    const k = (f) => f.startsWith('#') ? this.priv(`${mid}#${name}${f}`, c) : q(f.replace(/^['"]|['"]$/g, ''));
    const dec = this.decisions.shapes?.[key];
    const tests = [];
    if (d.from?.length || d.auto.length && s.kind === 'record') { // an object of a type that other code fills in
      const fill = d.auto.filter((f) => s.gives?.[f]).map((f) => `[${k(f)}]:()=>(${this.out(this.given.get(key)[f], { ...c, root: null })})`);
      if (!dec?.up && !d.removed.length && !d.changed.length && !d.meaning) return `{key:${q(key)},mod:${q(mid)},added:[${d.added.map(k)}],removed:[],isOld:(o)=>${d.auto.map((f) => `!(${k(f)} in o)`).join('||') || 'false'},up(o){return $r.fill(o,[${(d.from ?? []).map((x) => this.U(x, c))}],{${fill}});}}`;
    }
    if (s.kind === 'made' && d.auto.length && !dec?.up && !d.changed.length && !d.meaning) {
      const x = this.made.get(node), P = q(s.known), lex = (f) => ts.isArrowFunction(f.node) && this.#mentions(f.node.body, (y) => y.kind === K.ThisKeyword), data = [], grow = [];
      for (const f of d.auto) {
        const l = Object.keys(x.fn).filter((y) => y.split(' ')[0] === f); for (const y of l) grow.push(`[${q(f)},${q(y.split(' ')[1] ?? 'value')},(${this.detached(x.fn[y], c)})($sp)${lex(x.fn[y]) ? `.bind($r.self(o,${q(s.selves)}))` : ''}]`);
        if (!l.length) data.push(`${q(f)}:${this.out(node.properties.find((y) => y.name && this.#key(y.name) === f).initializer, { ...c, root: null })}`);
      }
      return `{key:${q(key)},mod:${q(mid)},added:[${d.added.map(k)}],removed:[],isOld:(o)=>!Object.hasOwn(o,${q(d.auto[0])})${s.known.length ? `&&$r.from(o,${P})!==undefined` : ''},up(o){const $sp=$r.from(o,${P})??null;$r.grow(o,[${grow}]);return {${data}};}}`;
    }
    const every = Object.entries(d.meaning ?? {}), M = every.filter(([, x]) => !x.keep), marks = M.length > 0, again = M.filter(([, x]) => x.again), nums = (l) => l.map((u) => this.units[u].n);
    const kept = every.filter(([, x]) => x.keep).map(([, x]) => `{key:${q(key)},mod:${q(mid)},added:[],removed:[],keep:true,ids:[${nums(Object.keys(x.keep.units))}]}`);
    if (kept.length && !d.added.length) return kept.join();
    const must = d.added.filter((f) => !s.fields[f].optional || d.auto.includes(f));
    if (marks) {} else if (dec?.when) tests.push(`$D.shapes[${q(key)}].when(o)`);
    else {
      if (d.removed.length) tests.push(...d.removed.map((f) => `Object.hasOwn(o,${k(f)})`));
      else if (must.length) tests.push(...must.slice(0, 1).map((f) => `!Object.hasOwn(o,${k(f)})`));
      for (const f of d.changed) {
        const t = this.prev.shapes[key].fields[f].type.replace(/^["'].*/, 'string').replace(/^-?\d.*/, 'number').replace(/^(true|false)$/, 'boolean');
        const now = s.fields[f].type;
        if (!/^(string|number|boolean|bigint)$/.test(t) || now.split('|').some((x) => x.trim() === t || (t === 'string' && /^["']/.test(x.trim())))) throw new Error(`${key}.${f} changed type in a way that cannot be recognised at run time. Add a 'when(value)' test to its decision that returns true for old values.`);
        tests.push(`typeof o[${k(f)}]===${q(t)}`);
      }
    }
    const inits = d.auto.map((f) => {
      const mem = ts.isClassDeclaration(node) && (node.members.find((x) => ts.isPropertyDeclaration(x) && x.name.getText() === f) ?? node.members.find(ts.isConstructorDeclaration)?.parameters.find((p) => p.name.getText() === f));
      return `[${k(f)}]:${this.out(mem.initializer, { ...c, root: null })}`;
    });
    const D = `$D.shapes[${q(key)}]`, ren = Object.entries(d.renamed ?? {}), late = ren.filter(([f]) => !s.fields[f]), moved = ren.filter(([f]) => s.fields[f]).map(([f, g]) => `...(Object.hasOwn(o,${k(g)})?{[${k(f)}]:o[${k(g)}]}:{}),`).join('');
    return `{key:${q(key)},mod:${q(mid)},added:[${d.added.map(k)}],removed:[${d.removed.map(k)}],isOld:(o)=>${tests.join('||') || 'false'},${again.length ? `ids:[${nums([...new Set(again.flatMap(([, x]) => x.again.fns))])}],` : ''}up(o){${again.length ? 'const $n=' : 'return '}{${inits.length ? `...(function(){return {${inits}}}).call(o),` : ''}${moved}${dec?.up ? `...${D}.up(o),` : ''}${marks ? `...$r.part(o,[${M.filter(([, x]) => !x.again).map(([f, x]) => `[${k(f)},${!!x.box},${x.given ? `$r.only($D.meaning[${q(x.id)}])` : x.map ? `$r.codes(${q(x.map)})` : `$r.scale(${x.k},${x.c},${!!x.round})`}]`)}])` : ''}};${again.length ? `return $r.again(this,o,$n,($o)=>{${again.map(([f, x]) => `$n[${k(f)}]=${this.side.code(x.id, c)};`).join('')}});` : ''}},${marks ? 'marks:true,' : ''}${late.length ? `late(o){const l=[${late.map(([f, g]) => `[${k(f)},o[${k(g)}],Object.hasOwn(o,${k(g)})]`)}];return ()=>{for(const [f,v,on] of l)if(on)o[f]=v;};},` : ''}${dec?.down && d.twoWay ? `down:(o)=>${D}.down(o),` : d.twoWay && ren.length ? `down:(o)=>({${ren.map(([f, g]) => `[${k(g)}]:o[${k(f)}]`)}}),` : ''}${s.kind === 'class' ? `cls:()=>${this.modName(m, name, c)}` : ''}}${kept.map((x) => ',' + x).join('')}`;
  }
}
