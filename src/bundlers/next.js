// Next. Only what runs in the browser is updated: the server is new with every release anyway.
// Next itself builds the site. midair hands it the browser's files through a loader (see
// next-config.js), and the update travels in the public folder of the same site.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import ts from 'typescript';
import { build } from 'esbuild';
import { openProject, links } from '../ts/adapter.js';

const slash = (f) => f.replaceAll('\\', '/');
export const is = (dir) => fs.readdirSync(dir).some((f) => /^next\.config\.[cm]?[jt]s$/.test(f));
/** How imports stay as they are written, and where the page finds updates. */
export const keep = true, updates = '/_midair', releases = 'public/_midair', framework = 'next';
const says = (sf, what) => sf.statements.some((s) => ts.isExpressionStatement(s) && ts.isStringLiteral(s.expression) && s.expression.text === what);

/** Everything that is reached from a file that says "use client". */
export async function read(dir, c) {
  const { program, options } = openProject(path.join(dir, c.tsconfig)), root = slash(path.resolve(dir)) + '/', id = (f) => slash(f.fileName);
  const own = program.getSourceFiles().filter((f) => !f.isDeclarationFile && id(f).startsWith(root) && !/\/(node_modules|\.next|\.midair)\//.test(id(f)));
  const start = own.filter((f) => says(f, 'use client') || /^(src\/)?(pages\/(?!api\/)|instrumentation-client\.)/.test(id(f).slice(root.length))), seen = new Set(start), out = [];
  for (const f of seen) {
    const l = links(f, program, options), next = [...l.out].filter((g) => g && own.includes(g) && !says(g, 'use server')); for (const g of next) seen.add(g);
    const names = ts.preProcessFile(f.text, true, true).importedFiles.map((x) => x.fileName); if (/x$/.test(f.fileName)) names.push('react/jsx-runtime');
    out.push({ id: id(f), code: f.text, start: start.includes(f), imports: names.map((n) => [n, n]), later: [...l.out].filter((g) => g && !l.now.has(g)).map(id) });
  }
  return out;
}

/** Let Next build the site from these files, or pack one update by itself. */
export async function pack(dir, files, { entry, give = null, news = [] } = {}) {
  const at = path.join(dir, '.midair', 'files');
  if (!give) {
    fs.rmSync(at, { recursive: true, force: true });
    if (news.length) files = { ...files, 'midair.news.js': `${news.map((s, i) => `import * as n${i} from ${JSON.stringify('../..' + s)};`).join('\n')}\nexport const news='midair:news',list=[${news.map((s, i) => `n${i}`)}];\n`, 'midair.gen.js': `${files['midair.gen.js']}export const news=()=>import('./midair.news.js');\n` };
    for (const [f, t] of Object.entries(files)) if (typeof t === 'string') { const to = path.join(at, f); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, t); }
    const r = spawnSync(process.execPath, [createRequire(path.join(dir, 'package.json')).resolve('next/dist/bin/next'), 'build'], { cwd: dir, encoding: 'utf8', env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' } });
    if (r.status) throw new Error(`next build failed:\n${(r.stdout + r.stderr).slice(-4000)}`);
    return [];
  }
  const r = await build({ entryPoints: [entry], bundle: true, write: false, format: 'esm', minify: true, target: 'es2022', absWorkingDir: dir, logLevel: 'silent', define: { 'process.env.NODE_ENV': '"production"' }, plugins: [{ name: 'midair', setup(b) {
    b.onResolve({ filter: /.*/ }, (a) => (give.has(a.path) ? { path: a.path, namespace: 'give' } : a.kind === 'entry-point' || a.path === './update.js' ? { path: path.posix.basename(a.path), namespace: 'own' } : a.path.startsWith('/') ? { path: path.join(dir, a.path) } : undefined));
    b.onLoad({ filter: /.*/, namespace: 'give' }, (a) => ({ contents: `module.exports=globalThis[Symbol.for('midair.runtime.1')].packages.get(${JSON.stringify(a.path)})` }));
    b.onLoad({ filter: /.*/, namespace: 'own' }, (a) => ({ contents: files[a.path], resolveDir: dir }));
  } }] });
  return [{ file: 'update.js', data: r.outputFiles[0].text, start: true }];
}
/** New styles and pictures: only Next knows what they are called in the end. The open page loads that one piece of the new site with the loader it already has. */
export function assets(dir, news) {
  const at = path.join(dir, '.next/static/chunks'), all = fs.readdirSync(at).filter((f) => f.endsWith('.js')).map((f) => fs.readFileSync(path.join(at, f), 'utf8')), id = all.map((t) => t.match(/(\d+),\s*\w+\s*=>\s*\{(?:(?!\d+,\s*\w+\s*=>).)*?midair:news/s)?.[1]).find(Boolean);
  const l = id && all.map((t) => t.match(new RegExp(`Promise\\.all\\((\\[[^\\]]*\\])\\.map\\([^)]*\\)\\)\\)?\\.then\\(\\(\\)=>\\w+\\(${id}\\)`))?.[1]).find(Boolean);
  if (!l) throw new Error('midair: could not find the new styles and pictures in what Next built');
  return `const T=${KEY}.turbo;await Promise.all(${l}.map((f)=>T.load('/_next/'+f)));const N=T.require(${id}).list;${news.map((s, i) => `w[${JSON.stringify(s)}]=N[${i}];`).join('')}\n`;
}
const KEY = "globalThis[Symbol.for('midair.runtime.1')]";
/** What the page has to be told once it runs the new version. */
export const site = (dir) => ({ next: process.env.NEXT_DEPLOYMENT_ID || process.env.VERCEL_DEPLOYMENT_ID || fs.readFileSync(path.join(dir, '.next/BUILD_ID'), 'utf8') });
