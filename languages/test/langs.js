// What a test has to know of each language: how its source becomes a release, and how the installed program is started.
import path from 'node:path'; import { fileURLToPath } from 'node:url'; import { build as python } from '../python/build.js';
const here = fileURLToPath(new URL('.', import.meta.url)), ENGINE = process.env.MIDAIR_ENGINE ?? path.join(here, '../../engine/target/release', { win32: 'midair.dll', darwin: 'libmidair.dylib' }[process.platform] ?? 'libmidair.so');
export const LANGS = {
  py: { build: (file) => python([file], 'shop'), start: (config) => [process.env.PYTHON ?? 'python3', ['-m', 'midair', config], { PYTHONPATH: path.join(here, '../python'), MIDAIR_ENGINE: ENGINE }] },
  java: {},
};
