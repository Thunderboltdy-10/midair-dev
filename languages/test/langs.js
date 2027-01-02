// What a test has to know of each language: how its source becomes a release, and how the installed program is started.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { execFile, execFileSync } from 'node:child_process'; import { promisify } from 'node:util'; import { link } from '../link.js'; import { loadCore } from '../../js/load-node.js'; import { program as programJs } from '../js/program.js'; import { program as programJvm } from '../jvm/program.js'; import { program as programRb } from '../ruby/program.js'; import { fileURLToPath } from 'node:url'; import { build as js } from '../js/build.js'; import { build as python } from '../python/build.js'; import { build as jvm, host } from '../jvm/build.js';
const here = fileURLToPath(new URL('.', import.meta.url)), ENGINE = process.env.MIDAIR_ENGINE ?? path.join(here, '../../engine/target/release', { win32: 'midair.dll', darwin: 'libmidair.dylib' }[process.platform] ?? 'libmidair.so');
let made; const java = () => { if (!made) { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'midair-')); process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true })); made = host(path.join(dir, 'midair.jar')); } return made; };
for (const k of ['JAVA_TOOL_OPTIONS', '_JAVA_OPTIONS', 'JDK_JAVA_OPTIONS']) delete process.env[k]; // they make it say something
/** Compilers that do not come with the machine are fetched by tools.js. Without them, these languages are left out. */
const TOOLS = process.env.MIDAIR_TOOLS ?? fileURLToPath(new URL('../../.midair/tools', import.meta.url)), tool = (f) => path.join(TOOLS, f), jars = (...l) => l.map(tool).join(path.delimiter), clean = (file, dir, run) => { fs.mkdirSync(dir + '/out', { recursive: true }); run(dir + '/out'); return [dir + '/out']; }, quiet = { stdio: ['ignore', 'ignore', 'pipe'] };
const KOTLIN = ['kotlin-compiler-embeddable-2.0.21.jar', 'kotlin-stdlib-2.0.21.jar', 'kotlin-reflect-1.6.10.jar', 'trove4j-1.0.20200330.jar', 'kotlinx-coroutines-core-jvm-1.6.4.jar', 'annotations-13.0.jar'];
const SCALA = ['scala-compiler-2.13.15.jar', 'scala-library-2.13.15.jar', 'scala-reflect-2.13.15.jar'];
/** What each compiler for the Java virtual machine writes, and what has to come with it. The rest is the same for all of them. */
export const JVM = {
  java: { main: 'Shop', with: [], compile: (file, dir) => clean(file, dir, (out) => execFileSync('javac', ['-d', out, ...[].concat(file)], quiet)) },
  kt: { needs: KOTLIN, main: 'ShopKt', with: [tool(KOTLIN[1])], compile: (file, dir) => clean(file, dir, (out) => execFileSync('java', ['-cp', jars(...KOTLIN), 'org.jetbrains.kotlin.cli.jvm.K2JVMCompiler', '-no-stdlib', '-no-reflect', '-nowarn', '-cp', tool(KOTLIN[1]), '-d', out, ...[].concat(file)], quiet)) },
  scala: { needs: SCALA, main: 'Shop', with: [tool(SCALA[1])], compile: (file, dir) => clean(file, dir, (out) => execFileSync('java', ['-cp', jars(...SCALA), 'scala.tools.nsc.Main', '-cp', tool(SCALA[1]), '-d', out, ...[].concat(file)], quiet)) },
};
for (const [k, l] of Object.entries(JVM)) if (l.needs?.some((f) => !fs.existsSync(tool(f)))) delete JVM[k];
export const LANGS = {
  ...Object.fromEntries(Object.entries(JVM).map(([k, l]) => [k, { build: (file, dir) => jvm({ app: 'shop', main: l.main, classes: l.compile(file, dir), with: l.with, host: java() }), start: (config) => ['java', ['-jar', java(), config], { MIDAIR_ENGINE: ENGINE }] }])),
  js: { build: (file) => js(file, 'shop'), start: (config) => [process.execPath, [path.join(here, '../../js/node/server.js'), config], {}] },
  py: { build: (file) => python([file], 'shop'), start: (config) => [process.env.PYTHON ?? 'python3', ['-m', 'midair', config], { PYTHONPATH: path.join(here, '../python'), MIDAIR_ENGINE: ENGINE }] },
};
/** Ruby is left out where there is none. */
const RUBY = (() => { const ruby = process.env.RUBY ?? 'ruby'; try { execFileSync(ruby, ['-e', 'exit RUBY_VERSION >= "3.3"']); return ruby; } catch { return null; } })();
/** From the source to what the core makes a map of. */
const raw = (p, build) => loadCore().ask(10, link(p, { app: 'shop', build }))[1];
export const raws = {
  js: (dir, file, build) => raw(programJs({ text: fs.readFileSync(file, 'utf8') }), build),
  py: async (dir, file, build) => raw(JSON.parse((await promisify(execFile)(process.env.PYTHON ?? 'python3', [here + '../python/program.py', file], { maxBuffer: 1e9 })).stdout), build),
  ...RUBY ? { rb: async (dir, file, build) => raw(programRb(JSON.parse((await promisify(execFile)(RUBY, [here + '../ruby/read.rb', file], { maxBuffer: 1e9 })).stdout)), build) } : {},
  ...Object.fromEntries(Object.entries(JVM).map(([k, l]) => [k, async (dir, file, build, app = l.compile(file, dir), main = l.main) => raw(programJvm({ app, with: l.with, main }), build)])),
};
