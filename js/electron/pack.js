// Puts an application together for Electron: the fixed part, the first version, and what is trusted. And makes a package for Debian and its relatives out of it.
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import { execFileSync } from 'node:child_process';
import esbuild from 'esbuild'; import { bundle } from '../publish.js';
const here = path.dirname(fileURLToPath(import.meta.url)), at = (x) => path.join(here, x);

/** @param {{main: string, repo: string, record: Uint8Array, name: string, title: string, version: string, out: string}} o `main` is the entry of the application, which calls `midair()`. */
export async function packApp(o) {
  fs.rmSync(o.out, { recursive: true, force: true }); fs.mkdirSync(o.out, { recursive: true }); const common = { bundle: true, platform: 'node', format: 'esm', target: 'node22', minify: true, legalComments: 'none', logLevel: 'error', external: ['electron'], banner: { js: "import { createRequire as $r } from 'node:module'; const require = $r(import.meta.url);" } };
  await Promise.all([esbuild.build({ ...common, entryPoints: [o.main], outfile: path.join(o.out, 'main.js') }), esbuild.build({ ...common, entryPoints: [at('background.js')], outfile: path.join(o.out, 'background.js') }), esbuild.build({ ...common, entryPoints: [at('../node/control-worker.js')], outfile: path.join(o.out, 'control-worker.js') }),
    esbuild.build({ entryPoints: [at('page.js')], outfile: path.join(o.out, 'page.js'), bundle: true, format: 'esm', target: 'chrome120', minify: true, external: ['/.midair/*'], logLevel: 'error' })]);
  fs.copyFileSync(at('preload.cjs'), path.join(o.out, 'preload.cjs')); fs.copyFileSync(at('../../core/out/midair.wasm'), path.join(o.out, 'midair.wasm')); fs.writeFileSync(path.join(o.out, 'package.json'), JSON.stringify({ name: o.name, productName: o.title, version: o.version, type: 'module', main: 'main.js' })); bundle(o.repo, o.record, null, path.join(o.out, 'first')); return o.out;
}
/** @param {{app: string, electron: string, name: string, title: string, version: string, out: string, arch?: string, maintainer?: string}} o `electron` is the folder with the unpacked Electron. */
export function debian(o) {
  const root = o.out + '.tree', lib = path.join(root, 'usr/lib', o.name); fs.rmSync(root, { recursive: true, force: true }); fs.cpSync(o.electron, lib, { recursive: true }); fs.renameSync(path.join(lib, 'electron'), path.join(lib, o.name)); fs.rmSync(path.join(lib, 'resources/default_app.asar'), { force: true }); fs.cpSync(o.app, path.join(lib, 'resources/app'), { recursive: true });
  const put = (f, text, mode = 0o644) => { const p = path.join(root, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text, { mode }); };
  put(`usr/share/applications/${o.name}.desktop`, `[Desktop Entry]\nType=Application\nName=${o.title}\nExec=/usr/bin/${o.name}\nCategories=Utility;\n`); fs.mkdirSync(path.join(root, 'usr/bin'), { recursive: true }); fs.symlinkSync(`../lib/${o.name}/${o.name}`, path.join(root, 'usr/bin', o.name));
  put('DEBIAN/control', `Package: ${o.name}\nVersion: ${o.version}\nArchitecture: ${o.arch ?? 'amd64'}\nMaintainer: ${o.maintainer ?? 'The publisher <publisher@example.com>'}\nDepends: libgtk-3-0t64 | libgtk-3-0, libnss3, libxss1, libasound2t64 | libasound2\nDescription: ${o.title}\n`);
  for (const d of fs.readdirSync(root, { recursive: true, withFileTypes: true })) { const f = path.join(d.parentPath, d.name); if (d.isSymbolicLink()) continue; fs.chmodSync(f, d.isDirectory() || fs.statSync(f).mode & 0o100 ? 0o755 : 0o644); } fs.chmodSync(path.join(lib, 'chrome-sandbox'), 0o4755);
  execFileSync('dpkg-deb', ['--build', '--root-owner-group', '-Zgzip', '-z1', root, o.out]); fs.rmSync(root, { recursive: true }); return o.out;
}
