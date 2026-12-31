// Keeps its orders in a store outside. When it starts, it makes the store ready for itself.
const crypto = require('node:crypto'), http = require('node:http'), net = require('node:net'), name = 'ONE', steps = ['orders'], spare = 1;
const store = net.connect(process.env.STORE, '127.0.0.1'), waits = [], who = new Map(); let rest = ''; store.setNoDelay(true);
store.on('data', (d) => { rest += d; for (let i; (i = rest.indexOf('\n')) >= 0; rest = rest.slice(i + 1)) waits.shift()(JSON.parse(rest.slice(0, i))); });
const ask = (o) => new Promise((ok) => { waits.push(ok); store.write(JSON.stringify(o) + '\n'); });
(async () => {
  for (const step of steps) if (!(await ask({ op: 'has', step })).has) await ask({ op: 'step', step });
  http.createServer(async (q, r) => {
    const u = new URL(q.url, 'http://x'), say = (o) => r.end(JSON.stringify({ name, ...o }));
    if (u.pathname === '/in') { const key = crypto.randomBytes(30).toString('base64'); who.set(key, u.searchParams.get('who')); return say({ key }); }
    const me = who.get(q.headers.authorization); if (!me) { r.statusCode = 401; return say({}); }
    if (u.pathname === '/order') { const id = crypto.randomUUID(); for (let i = 0; i < spare; i++) crypto.randomUUID(); const { ok } = await ask({ op: 'put', id, by: me, what: u.searchParams.get('what'), written: name }); if (!ok) r.statusCode = 500; return say({ id, me }); }
    say({ me, ...await ask({ op: 'get', id: u.searchParams.get('id') }) });
  }).listen(process.env.PORT);
})();
