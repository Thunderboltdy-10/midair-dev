import path from 'node:path'; import { bundlers, given } from './midair/src/bundlers/index.js'; import { prepare } from './midair/src/release.js';
const dir = path.resolve(process.argv[2]), c = { app: 'x', tsconfig: 'tsconfig.json', out: 'dist', releases: 'none', decisions: 'midair', host: 'browser', keyFile: 'k', questions: true, contract: false, dir }, g = given(dir, await bundlers.next.read(dir, c), bundlers.next);
console.log(prepare({ ...c, entry: g.starts, given: g }, '1.0.0', { check: false }).files[process.argv[3]]);
