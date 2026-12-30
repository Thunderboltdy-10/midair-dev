// Replays the real history of a project: every commit becomes a live update of a running copy of the one before,
// and the project's own tests say whether the updated copy is as good as a fresh start.
//   node replay.mjs <project from projects.mjs> [commits] [skip]
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync, spawn } from 'node:child_process'; import { fileURLToPath, pathToFileURL } from 'node:url'; import { createHash } from 'node:crypto';
import ts from 'typescript'; import { prepare, publish } from '../../src/release.js'; import projects from './projects.mjs';
const here = path.dirname(fileURLToPath(import.meta.url)), OSS = process.env.OSS; const [nm, max = 20, skip = 0] = process.argv.slice(2), P = { src: 'src', tests: [], dir: '.', lib: ['ES2023', 'DOM', 'DOM.Iterable'], ...projects[nm] };
const repo = path.join(OSS, P.repo ?? nm), root = path.join(repo, P.dir), mr = path.join(root, '.mr'), posix = (f) => f.replaceAll('\\', '/'), rel = (f) => posix(path.relative(root, f)); const RUN = !process.env.STATIC, STRADDLE = !process.env.NOSTRADDLE;
const git = (...a) => execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8', maxBuffer: 1e9, stdio: ['ignore', 'pipe', 'pipe'] });
const srcs = [P.src].flat(), isTest = (f) => /(^|\/)(__tests__|__mocks__|__benchmarks__|tests?|spec)\/|[.-](test|spec|bench|test-d|spec-d)\.[cm]?[jt]sx?$/.test(f) || (P.not ?? []).some((x) => f.includes(x));
const full = srcs.map((s) => path.posix.join(P.dir, s)); const log = git('log', '--first-parent', '--format=%H', '--', ...full).trim().split('\n');
const commits = []; for (const c of log) { if (commits.length > +max + +skip) break; const f = git('diff-tree', '-r', '--name-only', '--no-commit-id', '-m', '--first-parent', c, '--', ...full).trim().split('\n'); if (f.some((x) => /\.[cm]?[jt]sx?$/.test(x) && !isTest(x) && !/\.d\.ts$/.test(x)) || c === log.at(-1)) commits.push(c); }
const list = commits.slice(+skip, +skip + +max + 1).reverse();
const options = { target: 'ES2023', module: 'ESNext', moduleResolution: 'Bundler', strict: true, skipLibCheck: true, noEmit: true, lib: P.lib, jsx: 'react-jsx', allowImportingTsExtensions: true, esModuleInterop: true, resolveJsonModule: true, types: P.types ?? ['node'], paths: P.paths, ...P.options };
fs.rmSync(mr, { recursive: true, force: true }); fs.mkdirSync(mr, { recursive: true }); fs.writeFileSync(path.join(mr, 'package.json'), '{"type":"module"}');
const excl = ['**/__tests__/**', '**/*.test.*', '**/*.spec.*', '**/*.bench.*', '**/*.test-d.*', '**/test/**', '**/tests/**', '**/node_modules/**', ...(P.not ?? []).map((x) => `**/${x.replace(/^\/|\/$/g, '')}${/\/$/.test(x) ? '/**' : ''}`)], cfgFile = path.join(root, 'tsconfig.midair-replay.json');
const c = { app: nm, dir: root, tsconfig: 'tsconfig.midair-replay.json', out: '.mr/none', releases: '.mr/releases', decisions: '.mr/decisions', host: 'node', keyFile: '.mr/none.key', questions: true, ...P.config };
const shim = pathToFileURL(path.join(here, 'shim.mjs')).href, FRAME = /^(vitest|@jest\/globals|node:test|mocha|jest|bun:test)$/;
const write = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); }; const js = (f) => f.replace(/\.[cm]?[jt]sx?$/, '.js'); const q = JSON.stringify;

const TESTFN = new Set(['it', 'test', 'specify']);
const points = (ctx) => (sf) => { const F = ctx.factory; let ok = false; const base = (e) => { while (ts.isPropertyAccessExpression(e) || ts.isCallExpression(e)) e = e.expression; return ts.isIdentifier(e) ? e.text : ''; };
  const go = (n) => { n = ts.visitEachChild(n, go, ctx); if (!ts.isCallExpression(n) || !TESTFN.has(base(n.expression))) return n;
    return F.updateCallExpression(n, n.expression, n.typeArguments, n.arguments.map((a) => { if (!(ts.isArrowFunction(a) || ts.isFunctionExpression(a)) || !ts.isBlock(a.body) || a.asteriskToken) return a; ok = true;
      const pt = () => F.createExpressionStatement(F.createAwaitExpression(F.createCallExpression(F.createIdentifier('__pt'), undefined, []))), body = F.createBlock(a.body.statements.flatMap((s, i) => (i ? [pt(), s] : [s])), true), mods = a.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword) ? a.modifiers : [F.createModifier(ts.SyntaxKind.AsyncKeyword)];
      return ts.isArrowFunction(a) ? F.updateArrowFunction(a, mods, a.typeParameters, a.parameters, undefined, a.equalsGreaterThanToken, body) : F.updateFunctionExpression(a, mods, undefined, a.name, a.typeParameters, a.parameters, undefined, body); })); };
  return ts.visitNode(sf, go); };

/** Everything the runs need from one commit: plain output, tests, and stand-ins that lead to the right copy of each file. */
function lay(i) {
  const at = path.join(mr, String(i)), cfg = ts.parseJsonConfigFileContent({ compilerOptions: options, include: [...srcs, ...P.tests], exclude: ['**/node_modules/**'] }, ts.sys, root), program = ts.createProgram(cfg.fileNames, { ...cfg.options, noEmit: false, allowImportingTsExtensions: false, rewriteRelativeImportExtensions: false, outDir: path.join(at, 'x'), rootDir: root, declaration: false, sourceMap: false }), checker = program.getTypeChecker();
  const inside = new Map(program.getSourceFiles().filter((f) => !f.isDeclarationFile && !f.fileName.endsWith('.json') && !/node_modules/.test(f.fileName) && posix(f.fileName).startsWith(posix(root))).map((f) => [f, rel(f.fileName)])), src = new Set([...inside].filter(([, r]) => srcs.some((s) => r === s || r.startsWith(s + '/')) && !isTest(r)).map(([f]) => f)), notes = { json: new Set() };
  const respell = (text, sf) => { const me = inside.get(sf), t = ts.createSourceFile('x.js', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS), ed = []; let mocks = false;
    const fix = (l) => { const s = l.text; if (FRAME.test(s)) return ed.push([l, shim]); if (/^node:/.test(s)) return; const r = ts.resolveModuleName(s, sf.fileName, program.getCompilerOptions(), ts.sys).resolvedModule; if (!r) return; const f = program.getSourceFile(r.resolvedFileName); let to = f && inside.has(f) ? js(inside.get(f)) : null; if (!to && /\.json$/.test(r.resolvedFileName)) { to = rel(r.resolvedFileName) + '.js'; notes.json.add(r.resolvedFileName); } if (!to) return; const p = path.posix.relative(path.posix.dirname(me), to); ed.push([l, p.startsWith('.') ? p : './' + p]); };
    const go = (n) => { if ((ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) && n.moduleSpecifier) fix(n.moduleSpecifier); else if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword && n.arguments[0] && ts.isStringLiteralLike(n.arguments[0])) fix(n.arguments[0]); else if (ts.isCallExpression(n) && /^(vi|jest)\.(mock|doMock|unmock|importActual|requireActual|resetModules)$|^require$/.test(n.expression.getText?.(t) ?? '')) mocks = true; ts.forEachChild(n, go); }; go(t);
    let o = text; for (const [l, s] of ed.sort((a, b) => b[0].getStart() - a[0].getStart())) o = o.slice(0, l.getStart()) + q(s) + o.slice(l.end); return { text: o.replace(/ (with|assert) \{ type: ['"]json['"] \}/g, ''), mocks }; };
  const emit = (sf, before) => { let t = ''; program.emit(sf, (f, x) => { if (/\.[cm]?jsx?$/.test(f)) t = x; }, undefined, false, before ? { before: [before] } : undefined); return respell(t, sf); };
  const tests = [];
  for (const [sf, id] of inside) if (src.has(sf)) write(path.join(at, 'orig', js(id)), emit(sf).text); else { const { text, mocks } = emit(sf); for (const k of ['orig', 'b', 'l', 'p']) write(path.join(at, k, js(id)), text); if (/(^|\/)[^/]*[.-](test|spec)\.[cm]?[jt]sx?$/.test(id) || P.isTest?.(id)) if (!mocks && !(P.skip ?? []).some((s) => id.includes(s))) { const fake = /useFakeTimers|FakeTimers|spyOn\(global/.test(text); if (!fake) write(path.join(at, 'p', js(id)), emit(sf, points).text); tests.push({ id, js: js(id), fake }); } }
  for (const f of notes.json) for (const k of ['orig', 'b', 'l', 'p', 'dist']) write(path.join(at, k, rel(f) + '.js'), `export default ${fs.readFileSync(f, 'utf8')}`);
  for (const sf of src) {
    const id = inside.get(sf), sym = checker.getSymbolAtLocation(sf), ex = sym ? checker.getExportsOfModule(sym) : []; const up = posix(path.relative(path.dirname(path.join(at, 'b', id)), path.join(at, 'dist', js(id))));
    const b = `export * from ${q(up)};${ex.some((e) => e.name === 'default') ? `export {default} from ${q(up)};` : ''}`; for (const k of ['b', 'p']) write(path.join(at, k, js(id)), b);
    const im = new Map(), L = []; let odd = 0; const mod = (f) => { if (!im.has(f)) im.set(f, `$m${im.size}`); return im.get(f); }, ns = [];
    const way = (es, m) => { if (m.text[0] !== '.') return m.text; const p = path.posix.relative(path.posix.dirname(id), path.posix.join(path.posix.dirname(inside.get(es.getSourceFile()) ?? id), js(m.text))); return p[0] === '.' ? p : './' + p; }; // as seen from here
    for (const e of ex) { if (checker.getTypeOnlyAliasDeclaration?.(e)) continue; let s = e.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(e) : e; const d = s.valueDeclaration ?? s.declarations?.[0]; const as = e.name === 'default' ? 'default' : /^[\w$]+$/.test(e.name) ? e.name : q(e.name);
      if (!d) { const es = e.declarations?.[0], m = es && ts.isExportSpecifier(es) && es.parent.parent.moduleSpecifier; if (m && !es.isTypeOnly && !es.parent.parent.isTypeOnly) L.push(`export {${(es.propertyName ?? es.name).text} as ${as}} from ${q(way(es, m))};`); else odd++; continue; }
      if (!(s.flags & ts.SymbolFlags.Value) || (s.flags & ts.SymbolFlags.ConstEnum) || inside.has(d.getSourceFile()) && ts.getCombinedModifierFlags(d) & ts.ModifierFlags.Ambient) continue; const f = d.getSourceFile();
      if (ts.isSourceFile(d)) { if (inside.has(f)) { const p = path.posix.relative(path.posix.dirname(id), js(inside.get(f))); L.push(`export * as ${as} from ${q(p.startsWith('.') ? p : './' + p)};`); } continue; }
      if (!inside.has(f)) { const es = e.declarations?.[0], m = es && ts.isExportSpecifier(es) && es.parent.parent.moduleSpecifier; if (m) L.push(`export {${(es.propertyName ?? es.name).text} as ${as}} from ${q(way(es, m))};`); else odd++; continue; }
      const own = ts.isExportAssignment(d) || !d.name ? '$default' : d.name.text; ns.push([as, `${mod(inside.get(f))}.${own}`]); }
    write(path.join(at, 'l', js(id)), `import {$r} from 'midair/runtime';\n${[...im].map(([f, v]) => `const ${v}=$r.mod(${q(f)}).view;`).join('')}\n${ns.map(([a, x], i) => (a === 'default' ? `export default ${x};` : `const $x${i}=${x};export {$x${i} as ${a}};`)).join('\n')}\n${L.join('\n')}`);
  }
  return { at, tests, pre: c.entry.map((e) => path.join(at, 'dist', js(e))), src: src.size, lines: [...src].reduce((n, f) => n + f.getLineStarts().length, 0) };
}
let seq = 0; const kids = new Set(); process.on('exit', () => { for (const k of kids) k.kill(); });
const child = (steps, from, extra = {}) => new Promise((res) => { const id = seq++, f = path.join(mr, `job${id}.json`), pre = from?.pre ?? [], out = path.join(mr, `out${id}.json`); fs.writeFileSync(f, q({ steps, out, pre, budget: 35000, done: !!P.done, setup: P.setup ? [pathToFileURL(path.join(mr, 'setup.mjs')).href] : [], runtime: pathToFileURL(path.join(here, '../../src/runtime/core.js')).href, ...extra }));
  const p = spawn(process.execPath, ['--max-old-space-size=2048', path.join(here, 'runner.mjs'), f], { cwd: root, env: { ...process.env, MIDAIR_OFF: '1', NODE_ENV: 'test', ...P.env }, stdio: ['ignore', 'ignore', 'pipe'] }); kids.add(p); let e = ''; p.stderr.on('data', (d) => { if (e.length < 4000) e += d; }); const t = setTimeout(() => { p.kill(); e += '\nKILLED'; }, 100000);
  p.on('exit', (code) => { clearTimeout(t); kids.delete(p); let r = null; try { r = JSON.parse(fs.readFileSync(out, 'utf8')); } catch {} fs.rmSync(f, { force: true }); fs.rmSync(out, { force: true }); res({ steps: [], ...r, code, stderr: code || !r ? e.slice(0, 1500) : undefined }); }); });
const step = (r, tag) => r.steps.find((s) => s.tag === tag) ?? { tests: {}, errors: {} };
const pick = (s) => parseInt(createHash('sha1').update(s).digest('hex').slice(0, 8), 16);
if (P.setup) fs.writeFileSync(path.join(mr, 'setup.mjs'), P.setup);

const results = path.join(OSS, 'results'); fs.mkdirSync(results, { recursive: true }); const file = path.join(results, `${nm}${process.env.TAG ?? ''}.jsonl`); fs.writeFileSync(file, '');
const sum = { commits: 0, live: 0, asked: 0, blocked: 0, crashed: 0, failedLanding: 0, wrong: 0, straddled: 0, straddleWrong: 0, compared: 0 }; let was = null; const t0 = Date.now();
for (const [i, sha] of list.entries()) {
  if (Date.now() - t0 > +(process.env.LIMIT ?? 540) * 1000) { sum.cut = list.length - i; break; }
  git('checkout', '-f', '-q', sha); P.make?.(root); const rec = { sha: sha.slice(0, 9), what: git('log', '-1', '--format=%s', sha).trim().slice(0, 90) };
  const fileList = ts.parseJsonConfigFileContent({ compilerOptions: options, include: srcs, exclude: excl }, ts.sys, root).fileNames.filter((f) => !isTest(rel(f)) && !/\.d\.[cm]?ts$/.test(f)).map(rel);
  fs.writeFileSync(cfgFile, q({ compilerOptions: options, files: [...fileList, ...(P.ambient ? ['.mr/ambient.d.ts'] : [])] })); if (P.ambient) fs.writeFileSync(path.join(mr, 'ambient.d.ts'), P.ambient);
  c.entry = [P.entry ?? []].flat().filter((e) => fileList.includes(e)); if (!c.entry.length) c.entry = [fileList.find((f) => /index\.tsx?$/.test(f)) ?? fileList[0]];
  let r = null; const T = []; const mark = (s) => T.push([s, performance.now()]);
  try { mark('start'); r = prepare(c, `1.0.${i}`, { check: false, tell: mark }); mark('end'); } catch (e) { rec.crash = String(e.stack).split('\n').slice(0, 6).join('\n'); }
  if (T.length) rec.ms = Object.fromEntries(T.slice(0, -1).map(([s, t], j) => [s, Math.round(T[j + 1][1] - t)]));
  if (r?.plan) { const p = r.plan; Object.assign(rec, { live: p.live, asks: p.questions.map((x) => `${x.kind} ${x.id}: ${String(x.ask ?? x.why).slice(0, 260)}`), blocks: p.blockers.map((b) => `${b.unit}: ${b.why}`), notes: p.notes.length, steps: p.steps.map((s) => `${s.op}/${s.wait}`).join(' '), units: p.steps.reduce((n, s) => n + s.units.length, 0), size: r.update?.length }); }
  if (r) try { publish(c, r); } catch (e) { rec.crash = 'publish: ' + e.stack.slice(0, 500); }
  let now = null;
  if (r && RUN) { now = lay(i); for (const f in r.files) write(path.join(now.at, 'dist', f), r.files[f]); if (r.update) write(path.join(now.at, 'update.mjs'), r.update); rec.lines = now.lines; rec.files = now.src; }
  if (now && was && r.update) {
    const T1 = (k, l = now) => l.tests.map((t) => ({ id: t.id, file: path.join(l.at, k, t.js) })), up = path.join(now.at, 'update.mjs');
    const [o, a, l] = await Promise.all([child([{ tag: 'n1', run: T1('orig') }]), child([{ tag: 'n1', run: T1('b') }, { tag: 'n1b', run: T1('b') }], now), child([{ tag: 'n', run: T1('b', was), budget: 12000 }, { tag: 'up', update: up }, { tag: 'n1', run: T1('l') }], was)]);
    const O = step(o, 'n1'), A = step(a, 'n1'), A2 = step(a, 'n1b'), L = step(l, 'n1'), U = step(l, 'up').update; rec.update = U ?? { error: `no result: ${l.stderr}` };
    const same = (x, y) => JSON.stringify(x?.trace) === JSON.stringify(y?.trace), good = Object.keys(A.tests).filter((t) => A.tests[t].ok && (A2.tests[t]?.ok ?? A2.cut)); rec.tests = Object.keys(A.tests).length; rec.good = good.length; rec.plain = Object.values(O.tests).filter((x) => x.ok).length;
    rec.compile = [...Object.keys(O.tests).filter((t) => O.tests[t].ok && A.tests[t] && !A.tests[t].ok).map((t) => ({ t, ...A.tests[t] })), ...Object.keys(A.errors).filter((f) => !O.errors[f]).map((f) => ({ t: f, err: A.errors[f] }))].slice(0, 12); if (!Object.keys(A.tests).length) rec.dead = { o: O.errors, a: A.errors, oe: o.stderr, ae: a.stderr };
    if (U && !U.error) { let bad = good.filter((t) => L.tests[t] && (!L.tests[t].ok || A2.tests[t] && !same(L.tests[t], A2.tests[t]) && same(A.tests[t], A2.tests[t]))); rec.compared = good.filter((t) => L.tests[t]).length; const err = Object.keys(L.errors).filter((f) => !A.errors[f]);
      if (bad.length) { const k = await child([{ tag: 'n1', run: T1('b') }], now); bad = bad.filter((t) => step(k, 'n1').tests[t]?.ok); }
      rec.wrong = bad.map((t) => ({ t, ...L.tests[t], trace: L.tests[t].trace?.join('|').slice(0, 300), want: L.tests[t].ok ? A2.tests[t].trace.join('|').slice(0, 300) : undefined })).slice(0, 25); rec.wrongCount = bad.length; rec.loadErrors = err.map((f) => f + ': ' + L.errors[f]).slice(0, 4); rec.loose = l.loose; }
    if (STRADDLE && !P.nostraddle) {
      const T2 = was.tests.filter((t) => !t.fake).map((t) => ({ id: t.id, file: path.join(was.at, 'p', t.js) })), T3 = was.tests.filter((t) => !t.fake && fs.existsSync(path.join(was.at, 'p', t.js)));
      // the old tests on the new code: stand-ins of the old tests, pointed at the new build
      const mix = path.join(now.at, 'm'); fs.cpSync(path.join(was.at, 'p'), mix, { recursive: true }); fs.cpSync(path.join(now.at, 'b'), mix, { recursive: true, filter: (f) => { const r2 = posix(path.relative(path.join(now.at, 'b'), f)); return !r2 || !fs.statSync(f).isFile() || !was.tests.some((t) => t.js === r2); } });
      const [x, y] = await Promise.all([child([{ tag: 's', run: T2 }], was), child([{ tag: 's', run: T3.map((t) => ({ id: t.id, file: path.join(mix, t.js) })) }], now)]); const X = step(x, 's').tests, Y = step(y, 's').tests;
      const cand = Object.keys(X).filter((t) => X[t].ok && Y[t]?.ok && X[t].points > 0).sort((g, h) => pick(sha + g) - pick(sha + h)).slice(0, +(process.env.NSTRADDLE ?? 250)); rec.straddled = cand.length;
      if (cand.length) { const plan = cand.map((k) => { const n = k.indexOf('::'), id = k.slice(0, n); return { id, test: k.slice(n + 2), file: path.join(was.at, 'p', was.tests.find((t) => t.id === id).js), pause: 1 + pick('at' + sha + k) % X[k].points }; });
        const z = await child([{ tag: 's', straddle: plan, update: up }], was), Z = step(z, 's'); if (Z.update?.error) rec.straddleUpdate = Z.update.error; if (!z.steps.length) rec.straddleDead = z.stderr; let bad = cand.filter((t) => Z.tests[t] && (!Z.tests[t].ok || JSON.stringify(Z.tests[t].trace) !== JSON.stringify(X[t].trace) && JSON.stringify(Z.tests[t].trace) !== JSON.stringify(Y[t].trace)));
        if (bad.length) { const k = step(await child([{ tag: 's', straddle: plan }], was), 's').tests; bad = bad.filter((t) => k[t]?.ok); } rec.straddleWrong = bad.map((t) => ({ t, ...Z.tests[t] })).slice(0, 25); rec.straddleWrongCount = bad.length; }
    }
  }
  if (r?.plan || rec.crash) { sum.commits++; if (rec.crash) sum.crashed++; else if (rec.live) sum.live++; if (rec.blocks?.length) sum.blocked++; else if (rec.asks?.length) sum.asked++; if (rec.update?.error || rec.straddleUpdate) sum.failedLanding++; if (rec.wrongCount || rec.loadErrors?.length) sum.wrong++; if (rec.straddleWrongCount) sum.straddleWrong++; sum.compared += rec.compared ?? 0; sum.straddled += rec.straddled ?? 0; if (rec.compile?.length) sum.compile = (sum.compile ?? 0) + 1; }
  fs.appendFileSync(file, JSON.stringify(rec) + '\n'); if (was && !process.env.KEEP) fs.rmSync(was.at, { recursive: true, force: true, maxRetries: 5 }); was = now;
}
console.log(nm, JSON.stringify(sum), Math.round((Date.now() - t0) / 1000) + ' s');
