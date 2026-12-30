// Vite, and with it every framework that ships a Vite plugin. Vite and the framework's own
// plugin say which files there are and what they compile to; Vite packs what midair made of them.
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';

const load = async (dir) => import(pathToFileURL(createRequire(path.join(dir, 'package.json')).resolve('vite')).href);
const slash = (f) => f.replaceAll('\\', '/');
export const is = (dir) => /"vite"\s*:/.test(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')) || fs.readdirSync(dir).some((f) => /^vite\.config\.[cm]?[jt]s$/.test(f));

/** What the bundler knows: { modules: [{ id, code, imports: [[as written, id]], start }] } */
export async function read(dir) {
  const vite = await load(dir), modules = new Map();
  await vite.build({ root: dir, logLevel: 'error', build: { write: false, minify: false }, plugins: [{
    name: 'midair:read', enforce: 'post',
    async moduleParsed(m) {
      if (m.id.startsWith('\0') || m.code === null) return;
      const imports = []; modules.set(slash(m.id), { id: slash(m.id), code: m.code, imports, start: m.isEntry, later: m.dynamicallyImportedIds.map(slash) });
      for (const s of new Set([...m.code.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*(["'])((?:(?!\1).)+)\1/g)].map((x) => x[2]))) { const r = await this.resolve(s, m.id); if (r) imports.push([s, slash(r.id)]); }
    },
  }] });
  return [...modules.values()];
}

/** Pack files that exist only in memory. `at`: the folder they pretend to be in; what they do not contain is looked up from the project. */
export async function pack(dir, files, { entry, give = null } = {}) {
  const vite = await load(dir), root = slash(dir), at = `${root}/.midair/`;
  const own = (f) => at + f, has = (id) => id.startsWith(at) && id.slice(at.length) in files;
  const r = await vite.build({ root: dir, logLevel: 'error', build: { write: false, ...(give ? { rollupOptions: { input: own(entry), preserveEntrySignatures: 'strict', output: { format: 'es', codeSplitting: false } }, modulePreload: false } : {}) }, plugins: [{
    name: 'midair:pack', enforce: 'pre',
    async resolveId(s, from) {
      if (s === '$midair') return own('midair.gen.js'); if (give?.has(s)) return `\0give:${s}`;
      if (has(slash(s))) return slash(s);
      const base = from && slash(from).startsWith(at) ? slash(from).slice(at.length) : null;
      if (base === null) { const f = s.startsWith('/') ? s.slice(1) : from && slash(path.relative(dir, path.resolve(path.dirname(from), s))), x = f && files.at?.get(f); return x ? own(x) : null; }
      if (/^\.\.?\//.test(s)) { const f = path.posix.join(path.posix.dirname(base), s); return f in files ? own(f) : this.resolve(path.join(dir, f), undefined, { skipSelf: true }); }
      return this.resolve(s.startsWith('/') ? path.join(dir, s) : s, path.join(dir, 'index.html'), { skipSelf: true });
    },
    load(id) { if (id.startsWith('\0give:')) return `module.exports = globalThis[Symbol.for('midair.runtime.1')].packages.get(${JSON.stringify(id.slice(6))});`; if (has(id)) return { code: files[id.slice(at.length)], moduleSideEffects: true }; },
  }] });
  return (Array.isArray(r) ? r[0] : r).output.map((x) => ({ file: x.fileName, data: x.type === 'chunk' ? x.code : x.source, start: !!x.isEntry }));
}
