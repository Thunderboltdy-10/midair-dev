import net from 'node:net'; import { workerData } from 'node:worker_threads'; import { lines } from './lines.js';
const { address, token, flag, port } = workerData, s = net.connect(address);
s.write(JSON.stringify(token) + '\n'); port.on('message', (m) => s.write(JSON.stringify(m) + '\n'));
lines(s, (m) => { port.postMessage(m); Atomics.add(flag, 0, 1); Atomics.notify(flag, 0); }); s.on('close', () => process.exit(0)); s.on('error', () => {});
