// Examines one release in a thread of its own, and ends. Its memory goes with it.
import { parentPort, workerData } from 'node:worker_threads';
import { Core } from '../core.js'; import { examine } from '../examine.js';
parentPort.postMessage(examine(new Core(new WebAssembly.Module(workerData.wasm)), workerData.given));
