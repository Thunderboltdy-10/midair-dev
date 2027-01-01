// Puts a library into files of its own, which are the same in every version of the application and never change while it runs.
import path from 'node:path'; import { createRequire } from 'node:module'; import esbuild from 'esbuild';
const fileOf = (name) => `lib/${name.replaceAll('/', '-')}.js`;

/** @param {{names: Record<string, Record<string, string>>, again?: Record<string, Record<string, string>>, from: string}} o `names` says what each name does, as in js/libraries. `from` is a folder of the application, where the library is installed. */
export async function library({ names, again = {}, from }) {
  const at = path.resolve(from), out = path.join(at, 'out'), require = createRequire(path.join(at, 'x.js')), all = Object.keys(names); // nothing is written to `out`
  const entry = (p) => {
    const own = again[p] ?? {}, keys = Object.keys(require(p)).filter((k) => /^[A-Za-z_$][\w$]*$/.test(k) && k !== 'default' && !k.startsWith('__'));
    return `import * as N from ${JSON.stringify(p)}; const M = N.default ?? N;\n${own[''] ?? ''}\n${keys.map((k, i) => `const $${i} = ${own[k] ?? `M[${JSON.stringify(k)}]`}; export { $${i} as ${k} };`).join('\n')}\nexport default { ...M, ${keys.map((k, i) => own[k] ? `${k}: $${i}` : '').filter(Boolean).join()} };\n`;
  };
  const r = await esbuild.build({
    entryPoints: Object.fromEntries(all.map((p) => [fileOf(p).slice(0, -3), 'midair:' + p])), bundle: true, splitting: true, format: 'esm', outdir: out, write: false, minify: true, target: 'es2022', legalComments: 'none', chunkNames: 'lib/part-[hash]', define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'error',
    plugins: [{ name: 'midair', setup(b) { b.onResolve({ filter: /^midair:/ }, (a) => ({ path: a.path.slice(7), namespace: 'midair' })); b.onLoad({ filter: /.*/, namespace: 'midair' }, (a) => ({ contents: entry(a.path), resolveDir: at })); } }],
  });
  return {
    /** To be handed out next to the code. */
    files: r.outputFiles.map((f) => ({ name: path.relative(out, f.path).split(path.sep).join('/'), bytes: Buffer.from(f.contents) })).sort((a, b) => a.name < b.name ? -1 : 1),
    /** What the build has to know. */
    libraries: new Map(all.map((p) => ['/' + fileOf(p), names[p]])),
    /** For the bundler of the application. */
    plugin: { name: 'midair-library', setup(b) { b.onResolve({ filter: /.*/ }, (a) => all.includes(a.path) ? { path: '/' + fileOf(a.path), external: true } : undefined); } },
  };
}
