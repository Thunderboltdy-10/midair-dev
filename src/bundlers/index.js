// A bundler knows two things that the source alone does not say: which files there are once a
// framework's compiler has run, and where every import leads. Each bundler is one file here with
//   is(dir)                 is this project built with it?
//   read(dir)               its files, compiled: [{ id, code, imports: [[as written, id]], start }]
//   pack(dir, files, how)   turn midair's version of those files into what is served
//   keep                    imports stay as written, because the files keep their places
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import * as vite from './vite.js';
import * as next from './next.js';
import { of } from '../frameworks/index.js';
import { prepare, writeAtomic } from '../release.js';

const slash = (f) => f.replaceAll('\\', '/');
export const bundlers = { next, vite };
export const which = (dir) => Object.keys(bundlers).find((k) => bundlers[k].is(dir)) ?? null;

const jsx = (n) => ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n) || ts.isJsxFragment(n) || !!ts.forEachChild(n, (x) => jsx(x) || undefined);
const CODE = /\.[cm]?[jt]sx?$/;
/** Did a framework rewrite this file? Then what it wrote is the program. Otherwise the source is, because it still has its types. */
const rewritten = (id, code) => {
  if (!CODE.test(id)) return true;
  const names = (t) => new Set([...t.matchAll(/\bfrom\s*["']([^"'./][^"']*)["']/g)].map((x) => x[1])), had = names(fs.readFileSync(id, 'utf8'));
  if (/x$/.test(id) && !/\/jsx-(dev-)?runtime["']/.test(code) && jsx(ts.createSourceFile(id, fs.readFileSync(id, 'utf8'), 99, false))) return true; // its elements became something of the framework's own
  return [...names(code)].some((n) => !had.has(n) && !/\/jsx-(dev-)?runtime$|^@(oxc-project\/runtime|babel\/runtime|swc\/helpers)\/|^tslib$/.test(n)); // helpers of the bundler itself
};

/** What the adapter needs to know about a project that a bundler builds. `later`: files loaded with import(). */
export function given(dir, modules, b = {}) {
  const root = slash(dir), inside = modules.filter((m) => m.id.startsWith(root + '/') && !m.id.includes('/node_modules/') && !/\.html$/.test(m.id) && !/\.(css|scss|sass|less|styl|svg|png|jpe?g|gif|webp|avif|woff2?|json|wasm|txt|md)(\?|$)/.test(m.id));
  const place = new Map(), texts = new Map();
  for (const m of inside) {
    const [file, query] = m.id.split('?'), f = !query && (b.keep || !rewritten(m.id, m.code)) ? m.id : `${file.replace(/\.(\w+)$/, CODE.test(file) ? '' : '_$1')}${query ? '.' + (new URLSearchParams(query).get('type') ?? 'part') : ''}.js`;
    place.set(m.id, f); if (f !== m.id) texts.set(f, m.code);
  }
  const to = new Map(inside.map((m) => [place.get(m.id), new Map(m.imports.map(([s, id]) => [s, place.get(id)]))]));
  const back = new Map([...place].filter(([id, f]) => id !== f).map(([id, f]) => [f, id])), said = new Map();
  const uses = new Map(inside.map((m) => [place.get(m.id), of(m.imports.map((x) => x[0]))]).filter((x) => x[1]));
  const page = modules.filter((m) => m.start), starts = page.flatMap((m) => (place.has(m.id) ? [m.id] : m.imports.map((x) => x[1]).filter((id) => place.has(id))));
  const main = 'midair.gen.js', name = (m) => m.file.replace(CODE, '.js'), up = (f) => path.posix.relative(path.posix.dirname(f), main).replace(/^(?!\.)/, './');
  const roots = new Set([...starts, ...inside.flatMap((m) => m.later ?? []).filter((id) => place.has(id))].map((id) => path.posix.relative(root, place.get(id))));
  return { keep: !!b.keep, roots, name, main, boot: '$midair', start: (boot, ways) => `${boot}\n$r.opens({at:${JSON.stringify(ways.at)},packages:${JSON.stringify(ways.packages)},roots:{${Object.entries(ways.roots).map(([id, f]) => `${JSON.stringify(id)}:()=>import(${JSON.stringify(b.keep ? `../../${f.file}` : './' + name(f))})`)}}});\nexport {$r};\n`, uses, wrote: (f) => { const id = back.get(f); if (id === undefined) return undefined; let t = said.get(id); if (!t) said.set(id, t = new Set(fs.readFileSync(id.split('?')[0], 'utf8').match(/[\w$]+/g))); return (name) => t.has(name); }, files: [...place.values()], texts, starts: [...new Set(starts)].map((id) => path.posix.relative(root, place.get(id))), packages: new Set(modules.filter((m) => place.has(m.id)).flatMap((m) => m.imports).filter(([s]) => !/^[./]|^[A-Za-z]:/.test(s)).map((x) => x[0])),
    /** Where the built page finds midair's version of a file. */
    at: new Map(inside.map((m) => [path.posix.relative(root, m.id), path.posix.relative(root, place.get(m.id)).replace(CODE, '.js')])),
    of: (name, from) => { const f = to.get(slash(from))?.get(name); return f ? { resolvedFileName: f, extension: f.match(/\.[cm]?[jt]sx?$/)[0], isExternalLibraryImport: false } : undefined; } };
}

const own = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const KEY = "globalThis[Symbol.for('midair.runtime.1')]";

/** `prepare` for a project that a bundler builds. */
export async function release(c, version, how = {}) {
  const b = bundlers[c.bundler ?? which(c.dir)], g = given(c.dir, await b.read(c.dir, c), b), used = [...new Set([...g.uses.values(), ...(b.framework ? [b.framework] : [])])];
  const r = prepare({ ...c, host: 'browser', entry: g.starts, given: g }, version, how), files = { ...r.files, at: g.at };
  for (const f of ['core', ...used]) files[`midair/frameworks/page/${f}.js`] = own(`frameworks/page/${f}.js`);
  files[g.main] = `import {$r} from './midair/runtime/core.js';\n${used.length ? `import {use} from './midair/frameworks/page/core.js';\n${used.map((n) => `import ${n} from './midair/frameworks/page/${n}.js';use(${JSON.stringify(n)},${n});`).join('\n')}\n` : ''}${files[g.main]}`;
  const wants = r.update ? Object.entries(r.wants).map(([s, names]) => [s, [...names].filter((n) => !r.had?.[s]?.whole && !r.had?.[s]?.names.includes(n))]).filter((x) => x[1].length) : [];
  const news = b.assets ? wants.map((x) => x[0]).filter((s) => /^[/.]/.test(s)) : [];
  r.out = await b.pack(c.dir, files, { news }); const site = b.site?.(c.dir);
  if (r.update) { // the update brings what the page does not have yet: new packages, new pictures
    const lines = [], had = new Set(); let i = 0;
    for (const [s, l] of wants) { if (news.includes(s)) continue; if (l.includes('*')) lines.push([s, `import * as w${i} from ${JSON.stringify(s)};`, `w${i++}`]); else { const v = l.map((n) => [n, `w${i++}`]); lines.push([s, `import {${v.map(([n, x]) => `${n} as ${x}`)}} from ${JSON.stringify(s)};`, `{${v.map(([n, x]) => `${JSON.stringify(n)}:${x}`)}}`]); } }
    for (const s in r.had ?? {}) if (r.had[s].whole) had.add(s);
    files['update.js'] = r.update;
    files['midair.update.js'] = `import u,* as all from './update.js';\n${lines.map((x) => x[1]).join('\n')}\nconst w={${lines.map(([s, , v]) => `${JSON.stringify(s)}:${v}`)}},P=${KEY}.packages;\n${news.length ? b.assets(c.dir, news) : ''}\nexport const {release,level,reversible,externals,needs,parts,renewed,modules,fresh,links}=all,site=${JSON.stringify(site ?? null)};\nexport const packed=true,imp=async(s)=>{const p=P.get(s);if(!(s in w)){if(!p)throw new Error('midair: '+s+' is not in this page');return p;}return p?Object.create(w[s],Object.getOwnPropertyDescriptors(p)):w[s];};\nexport default u;\n`;
    r.update = (await b.pack(c.dir, files, { entry: 'midair.update.js', give: had })).find((x) => x.start).data;
  }
  return r;
}
/** What the web server serves. Files of older versions stay: pages that are open may still ask for them. */
export function write(c, r) { for (const x of r.out) writeAtomic(path.resolve(c.dir, c.out, x.file), x.data); }
