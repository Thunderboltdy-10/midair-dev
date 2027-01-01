// The first thing that runs in a background process. It gets bytes that were looked at by the process that decides, and runs exactly these.
import vm from 'node:vm'; import { Agent } from '../agent.js'; import { Core } from '../core.js'; import { connectPorts } from '../ports.js'; import { control } from '../node/control.js';
const run = (text) => import('data:text/javascript;base64,' + Buffer.from(text).toString('base64')), script = (text) => new vm.Script(text, { importModuleDynamically: vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER }).runInThisContext();
process.parentPort.once('message', async ({ data: { me, version, address, token, worker, wasm, code } }) => {
  const line = control(address, token, worker), ports = connectPorts(), asked = new Map(), hear = (m) => { if (m[0] === 'order') agent.order(m[1]); else if (m[0] === 'patch') { asked.get(m[1])?.(m[2]); asked.delete(m[1]); } };
  const agent = new Agent(new Core(new WebAssembly.Module(wasm)), { me, version, patient: true, tell: (r) => line.send(['report', r]), trouble: (t) => line.send(['trouble', t]), load: async (t) => { script(await new Promise((ok) => { asked.set(t, ok); line.send(['patch', t]); })); }, hold: () => { for (;;) { const m = line.wait(); if (m[0] === 'order') return m[1]; hear(m); } }, mourn: (k) => ports.mourn(k) }).install();
  ports.use(agent); line.on(hear); process.parentPort.on('message', (e) => { const [role, to] = e.data, p = e.ports[0]; ports.add(role, to, { post: (m) => p.postMessage(m), on: (f) => { p.on('message', (x) => f(x.data)); p.start(); }, closed: (f) => p.on('close', f), close: () => p.close() }); });
  await run(code); line.send(['started']);
});
