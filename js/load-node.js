import fs from 'node:fs';
import { Core } from './core.js';
/** The core as it is shipped. */
export const loadCore = () => new Core(new WebAssembly.Module(fs.readFileSync(new URL('../core/out/midair.wasm', import.meta.url))));
