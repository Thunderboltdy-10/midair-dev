// The first thing that runs in a window. It sets up the part that lives next to the code, and then starts the code of the version that is installed.
import { Agent } from '../agent.js'; import { Core } from '../core.js'; import { connectPorts } from '../ports.js';
const bridge = window.midairBridge, from = (d) => `/.midair/${d}.js`;
const [{ me, version, code }, wasm] = await Promise.all([bridge.hello(), fetch('/.midair/core.wasm').then((r) => r.arrayBuffer()).then((b) => WebAssembly.compile(b))]);
const ports = connectPorts(), agent = new Agent(new Core(wasm), { me, version, patient: false, tell: (r) => bridge.tell(['report', r]), trouble: (t) => bridge.tell(['trouble', t]), load: async (t) => { const d = await new Promise((ok) => { asked.set(t, ok); bridge.tell(['patch', t]); }); await import(from(d)); }, hold: () => { for (;;) { const m = bridge.wait(); if (m[0] === 'order') return m[1]; hear(m); } }, mourn: (k) => ports.mourn(k) }).install(), asked = new Map();
ports.use(agent); const hear = (m) => { if (m[0] === 'order') agent.order(m[1]); else if (m[0] === 'patch') { asked.get(m[1])?.(m[2]); asked.delete(m[1]); } };
addEventListener('message', (e) => { if (e.source !== window || e.origin !== location.origin || e.data?.[0] !== 'midair-port') return; e.stopImmediatePropagation(); const p = e.ports[0]; ports.add(e.data[1], e.data[2], { post: (m) => p.postMessage(m), on: (f) => { p.onmessage = (x) => f(x.data); }, closed: (f) => p.addEventListener('close', f), close: () => p.close() }); }, true);
bridge.on(hear); bridge.linked(); await import(from(code));
