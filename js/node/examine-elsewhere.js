import { Worker } from 'node:worker_threads';
/** @param {string} file the worker @param {Uint8Array} wasm the core */
export const examineElsewhere = (file, wasm) => (given) => new Promise((ok, no) => { const w = new Worker(file, { workerData: { wasm, given } }); w.once('message', ok); w.once('error', no); w.once('exit', () => no(new Error('midair: the release could not be examined'))); });
