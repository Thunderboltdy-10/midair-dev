// TodoMVC with React, as others have written it (https://github.com/tastejs/todomvc, examples/react), made into a desktop application. Its code is not here:
// `dir` is a folder with it, with its libraries installed. Two things differ. The style sheets are one file, and the title of the window says what is in the
// list, so that it can be seen from outside what the application has.
import esbuild from 'esbuild'; import fs from 'node:fs'; import path from 'node:path';
import { library } from '../../js/build/library.js'; import { react, again } from '../../js/libraries/react.js'; import { router } from '../../js/libraries/react-router.js';
const TITLE = ['app.jsx', 'return (', "document.title = `Todo · ${todos.map((t) => (t.completed ? '+' : '-') + t.title).join(' ')}`;\n    return ("];
/** @param {[string, string, string][]} changes what is different from the files there: file, old text, new text */
export async function build(dir, changes = []) {
  dir = path.resolve(dir);
  const lib = await library({ names: { ...react, ...router }, again, from: dir });
  const change = { name: 'change', setup(b) { b.onLoad({ filter: /[\\/]src[\\/].*\.jsx?$/ }, ({ path: p }) => { let s = fs.readFileSync(p, 'utf8'); for (const [f, x, y] of [TITLE, ...changes]) if (path.basename(p) === f) { if (!s.includes(x)) throw new Error('not there: ' + x); s = s.replace(x, () => y); } return { contents: s, loader: 'jsx' }; }); } };
  const out = (await esbuild.build({ entryPoints: [path.join(dir, 'src/index.js')], bundle: true, format: 'esm', jsx: 'automatic', target: 'es2022', outdir: path.join(dir, 'out'), write: false, plugins: [lib.plugin, change], absWorkingDir: dir, define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'error' })).outputFiles, one = (end) => out.find((f) => f.path.endsWith(end));
  const page = fs.readFileSync(path.join(dir, 'public/index.html'), 'utf8').replace(/\s*<script src=".\/base.js"><\/script>/, '').replace('</head>', '<link rel="stylesheet" href="style.css">\n</head>').replace('</body>', '<script type="module" src="window.js"></script>\n</body>');
  return { code: [{ role: 'window', name: 'window.js', text: one('.js').text }], library: lib, assets: [{ role: 'window', name: 'index.html', bytes: Buffer.from(page) }, { role: 'window', name: 'style.css', bytes: Buffer.from(one('.css').contents) }] };
}
