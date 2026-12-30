import http from 'node:http'; import net from 'node:net';
const name = 'ONE', price = 5, receipts = [], bank = new http.Agent({ keepAlive: true, maxSockets: 1 }); let news = '';
const charge = (amount) => new Promise((ok, no) => { const q = http.request({ port: process.env.BANK, method: 'POST', path: '/charge', agent: bank }, (r) => { let b = ''; r.on('data', (d) => b += d); r.on('end', () => ok(JSON.parse(b).receipt)); }); q.on('error', no); q.end(JSON.stringify({ amount })); });
net.connect(process.env.NEWS).on('data', (d) => news += d).on('error', () => {});
http.createServer(async (q, r) => { try { receipts.push(await charge(price)); r.end(JSON.stringify({ name, receipts, news })); } catch (e) { r.end(JSON.stringify({ name, error: e.message })); } }).listen(+process.env.PORT);
