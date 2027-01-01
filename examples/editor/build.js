// The build of the editor: an ordinary bundler, and what it writes goes to midair.
import esbuild from 'esbuild'; import fs from 'node:fs'; import { fileURLToPath } from 'node:url';
const at = (x) => fileURLToPath(new URL(x, import.meta.url));
/** @param {[string, string, string][]} changes what is different from the files here: file, old text, new text */
export async function build(changes = []) {
  const change = { name: 'change', setup(b) { b.onLoad({ filter: /\.ts$/ }, ({ path: p }) => { let s = fs.readFileSync(p, 'utf8'); for (const [f, x, y] of changes) if (p.endsWith('/' + f) || p.endsWith('\\' + f)) { if (!s.includes(x)) throw new Error('not there: ' + x); s = s.replace(x, () => y); } return { contents: s, loader: 'ts' }; }); } };
  const one = async (role, platform) => ({ role, name: role + '.js', text: (await esbuild.build({ entryPoints: [at(role + '.ts')], bundle: true, format: 'esm', platform, target: 'es2022', write: false, plugins: [change], logLevel: 'error' })).outputFiles[0].text });
  return { code: [await one('window', 'browser'), await one('background', 'node')], assets: ['index.html', 'style.css'].map((name) => ({ role: 'window', name, bytes: fs.readFileSync(at(name)) })) };
}
