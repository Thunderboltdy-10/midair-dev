// What a test has to know of each language: how its source becomes a release, and how the installed program is started.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import { build as python } from '../python/build.js'; import { build as jvm, host } from '../jvm/build.js';
const here = fileURLToPath(new URL('.', import.meta.url)), ENGINE = process.env.MIDAIR_ENGINE ?? path.join(here, '../../engine/target/release', { win32: 'midair.dll', darwin: 'libmidair.dylib' }[process.platform] ?? 'libmidair.so');
let made; const java = () => { if (!made) { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'midair-')); process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true })); made = host(path.join(dir, 'midair.jar')); } return made; };
for (const k of ['JAVA_TOOL_OPTIONS', '_JAVA_OPTIONS', 'JDK_JAVA_OPTIONS']) delete process.env[k]; // they make it say something
export const LANGS = {
  py: { build: (file) => python([file], 'shop'), start: (config) => [process.env.PYTHON ?? 'python3', ['-m', 'midair', config], { PYTHONPATH: path.join(here, '../python'), MIDAIR_ENGINE: ENGINE }] },
  java: { build: (file, dir) => { execFileSync('javac', ['-d', dir + '/out', file], { stdio: ['ignore', 'ignore', 'pipe'] }); return jvm({ app: 'shop', main: 'Shop', classes: [dir + '/out'], host: java() }); }, start: (config) => ['java', ['-jar', java(), config], { MIDAIR_ENGINE: ENGINE }] },
};
