// What the developer of this page would have anyway: a bundler.
import esbuild from 'esbuild'; import fs from 'node:fs'; import { fileURLToPath } from 'node:url';
const here = (f) => fileURLToPath(new URL(f, import.meta.url));
/** @param {[string, string][]} changes what is different from board.ts */
export async function build(changes = []) {
  let s = fs.readFileSync(here('board.ts'), 'utf8'); for (const [a, b] of changes) { if (!s.includes(a)) throw new Error('not there: ' + a); s = s.replace(a, () => b); }
  const { code } = await esbuild.transform(s, { loader: 'ts', target: 'es2022' });
  return { code: [{ role: 'window', name: 'board.js', text: code }], assets: ['index.html', 'style.css'].map((name) => ({ role: 'window', name, bytes: fs.readFileSync(here(name)) })) };
}
