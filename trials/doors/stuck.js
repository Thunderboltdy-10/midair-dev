// what the engine says when a changed function is in the middle of running, and when a class gets a new field
const { Session } = require('node:inspector'), fs = require('fs'); const s = new Session(); s.connect(); const ids = {}; s.on('Debugger.scriptParsed', (m) => { ids[m.params.url] = m.params.scriptId; });
const post = (m, p) => { let r; s.post(m, p, (x, y) => { r = x ? { error: x.message } : y; }); return r; };
fs.writeFileSync(__dirname + '/m.js', `class A { x = 1; say() { return 'v1 ' + Object.keys(this); } }\nlet wait; async function long() { const t = 'kept'; await new Promise((r) => { wait = r; }); return 'v1 ' + t; }\nmodule.exports = { a: new A(), A, long, go: () => wait(), run(f) { const r = f(); return 'v1 ' + r; } };`);
const m = require('./m.js'); const p = m.long(); post('Debugger.enable'); const id = Object.entries(ids).find(([u]) => u.endsWith('/m.js'))[1]; let src = post('Debugger.getScriptSource', { scriptId: id }).scriptSource;
const set = (f) => { const n = f(src), r = post('Debugger.setScriptSource', { scriptId: id, scriptSource: n }); if (r.status === 'Ok') src = n; return JSON.stringify(r).slice(0, 200); };
console.log('new field:', set((t) => t.replace('x = 1;', 'x = 1; y = 2;').replace("say() { return 'v1", "say() { return 'v2")), m.a.say(), '| new one:', new m.A().say());
console.log('function that waits in the middle:', set((t) => t.replace("return 'v1 ' + t", "return 'v2 ' + t")));
console.log('function that is running:', m.run(() => set((t) => t.replace("return 'v1 ' + r", "return 'v2 ' + r"))));
m.go(); p.then((x) => { console.log(x); console.log('once it is over:', set((t) => t.replace("return 'v1 ' + t", "return 'v2 ' + t"))); process.exit(); });
