// The line between a Node process and the one that decides. A thread of its own holds it, so that the process can wait for the next order without
// letting anything else happen. That takes a moment, between the decision and the release, and only if something begins right then that the update changes.
import { Worker, MessageChannel, receiveMessageOnPort } from 'node:worker_threads';
/** @returns {{send(m: any): void, on(f: (m: any) => void): void, wait(): any}} */
export function control(address, token, workerFile) {
  const flag = new Int32Array(new SharedArrayBuffer(4)), { port1, port2 } = new MessageChannel(), worker = new Worker(workerFile, { workerData: { address, token, flag, port: port2 }, transferList: [port2] }); worker.unref();
  let heard = () => {}; port1.on('message', (m) => heard(m));
  return { send: (m) => port1.postMessage(m), on: (f) => { heard = f; }, wait() { for (;;) { const n = Atomics.load(flag, 0), m = receiveMessageOnPort(port1); if (m) return m.message; Atomics.wait(flag, 0, n); } } };
}
