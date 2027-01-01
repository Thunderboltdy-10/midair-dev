import http from 'node:http';
import { randomUUID } from 'node:crypto';

const NAME = 'ONE';
let price = 5;
const token = randomUUID();
let n = 0;
let total = 0;
const orders = [];
const seen = new Map();

class Order {
  constructor(n, price) { this.n = n; this.price = price; }
  text() { return `${this.n}:${this.price}`; }
}

function discount(n) { return n > 3 ? 1 : 0; }

function sale(who) {
  n += 1;
  const p = price - discount(n);
  total += p;
  const order = new Order(n, p);
  orders.push(order);
  seen.set(who, (seen.get(who) ?? 0) + 1);
  return JSON.stringify({ name: NAME, n, total, token, last: order.text(), mine: seen.get(who) });
}

const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function handle(q, a) {
  const b = Buffer.from(sale(q.headers['x-who'] ?? 'nobody'));
  if (q.url === '/slow') await pause(400);
  a.writeHead(200, { 'content-length': b.length });
  a.end(b);
}

http.createServer((q, a) => { handle(q, a); }).listen(Number(process.env.PORT), '127.0.0.1');
