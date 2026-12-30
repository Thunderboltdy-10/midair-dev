// Builds small C++ programs with Microsoft's compiler, each with the same few lines around it that talk to the test.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { keep, tool } from '../src/native.js';

const rust = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../rust');
const where = process.platform === 'win32' ? spawnSync(path.join(process.env['ProgramFiles(x86)'] ?? 'C:/Program Files (x86)', 'Microsoft Visual Studio/Installer/vswhere.exe'), ['-latest', '-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64', '-property', 'installationPath'], { encoding: 'utf8' }).stdout?.trim() : null;
/** What the compiler needs to find its own files. Asking takes two seconds, so all tests of an hour share the answer. */
const setup = () => { const kept = path.join(os.tmpdir(), 'midair-vcvars.json'); try { if (Date.now() - fs.statSync(kept).mtimeMs < 36e5) return JSON.parse(fs.readFileSync(kept, 'utf8')); } catch { /* the first time */ } const r = spawnSync('cmd', ['/d', '/s', '/c', `""${path.join(where, 'VC/Auxiliary/Build/vcvars64.bat')}" >nul && set"`], { encoding: 'utf8', windowsVerbatimArguments: true }), env = Object.fromEntries(r.stdout.split(/\r?\n/).filter((l) => /^(?:PATH|INCLUDE|LIB|LIBPATH)=/i.test(l)).map((l) => [l.slice(0, l.indexOf('=')).toUpperCase(), l.slice(l.indexOf('=') + 1)])); fs.writeFileSync(`${kept}.${process.pid}`, JSON.stringify(env)); fs.renameSync(`${kept}.${process.pid}`, kept); return env; };
/** The second compiler, which says what the first one does not: MIDAIR_CLANG, or the one of Visual Studio, or the one on the path. */
const clang = process.env.MIDAIR_CLANG ?? [where && path.join(where, 'VC/Tools/Llvm/x64/bin/clang-cl.exe')].find((f) => f && fs.existsSync(f)) ?? 'clang-cl';
export const able = !!where && [['cargo', '--version'], [clang, '--version']].every(([c, a]) => spawnSync(c, [a]).status === 0);
let env = null; if (able) { env = Object.fromEntries(Object.entries(process.env).filter(([k]) => k.toUpperCase() !== 'PATH')); Object.assign(env, setup(), { MIDAIR_CLANG: clang }); if (!process.env.MIDAIR_RUST) { const r = spawnSync('cargo', ['build', '--release'], { cwd: rust, encoding: 'utf8' }); if (r.status) throw new Error(r.stderr); } }
const lib = (n) => path.join(path.dirname(tool()), n);
const LEAN = `#include <cstdarg>\n#include <cstddef>\n#include <cstdint>\n#include <cstdio>\n#include <cstdlib>\n#include <cstring>\n#include <string>\n#include "midair.h"
`, HEAD = `#include <algorithm>\n#include <any>\n#include <atomic>\n#include <chrono>\n#include <cstdarg>\n#include <cstdio>\n#include <cstring>\n#include <functional>\n#include <map>\n#include <memory>\n#include <mutex>\n#include <stdexcept>\n#include <string>\n#include <thread>\n#include <vector>\n#include "midair.h"
`, TEXT = `static std::string text(const char* f, ...) { char b[4000]; va_list l; va_start(l, f); vsnprintf(b, sizeof b, f, l); va_end(l); return b; }\n`, HOST = `
__declspec(noinline) std::string ask(App& a, const std::string& l) { return a.answer(l); }
int main() { auto* app = new App(); static char line[4096], said[4096]; while (fgets(line, 4096, stdin)) { line[strcspn(line, "\\r\\n")] = 0; if (!strncmp(line, "update ", 7)) { int ok = midair_apply(line + 7, said, 4096); for (char* p = said; *p; p++) if (*p == '\\n') *p = ' '; printf("%s %s\\n", ok ? "ok" : "no", said); } else printf("%s\\n", ask(*app, line).c_str()); fflush(stdout); } return 0; }\n`;
let busy = 0; const line = []; const turn = async (f) => { if (busy >= 5) await new Promise((ok) => line.push(ok)); busy++; try { return await f(); } finally { busy--; line.shift()?.(); } };
const run = (cwd, exe, args) => turn(() => new Promise((ok, no) => { const p = spawn(exe, args, { cwd, env, windowsHide: true }); let s = ''; p.stdout.on('data', (d) => (s += d)); p.stderr.on('data', (d) => (s += d)); p.on('error', no); p.on('close', (c) => (c ? no(new Error(s)) : ok(s))); }));
export const FLAGS = ['/nologo', '/std:c++20', '/O2', '/Zi', '/EHsc', '/MD'];
/** `src` is the program, or its files by name; `flags` and `link` replace or add to what the compiler and the linker are told; `lean` leaves out most of the library. */
export const builder = (dir) => { let made = 0; return async (src) => {
  const n = ++made, { flags = FLAGS, link = [], lean = false, ...files } = typeof src === 'string' ? { 'main.cpp': src } : src, at = dir(`w${n}`), of = Object.keys(files); fs.mkdirSync(at, { recursive: true });
  for (const f of of) { fs.mkdirSync(path.dirname(path.join(at, f)), { recursive: true }); fs.writeFileSync(path.join(at, f), f === 'main.cpp' ? (lean ? LEAN : HEAD) + TEXT + files[f] + HOST : files[f]); } fs.copyFileSync(lib('midair_c.dll'), path.join(at, 'midair_c.dll'));
  await run(at, tool('midair-cc'), ['cl', ...flags, `/I${path.join(rust, 'c')}`, ...of.filter((f) => /\.(?:cpp|c)$/.test(f)), '/Fe:app.exe', '/link', '/DEBUG', '/PROFILE', ...link, lib('midair_c.dll.lib')]); const out = keep(path.join(at, 'app.exe'), dir(`k${n}`)); fs.copyFileSync(lib('midair_c.dll'), dir(`k${n}`, 'midair_c.dll')); return out; }; };
