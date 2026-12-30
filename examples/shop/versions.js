// Five releases of one small shop server, each harder to apply live than the last.
const server = (body, top = '') => `import http from 'node:http';
${body}
const server = http.createServer(async (req, res) => {
  try { const out = await route(req.url ?? '/', req); res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(out)); }
  catch (e) { res.statusCode = 500; res.end(JSON.stringify({ error: String(e) })); }
});
server.listen(Number(process.env.PORT ?? 0), '127.0.0.1');
export const port = () => (server.address() as { port: number }).port;
export const stop = () => server.close();
${top}`;
const pause = `const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));`;
export const versions = [
  // 1: the start. Orders live only in memory.
  { code: server(`${pause}
export interface Order { id: number; customer: string; cents: number }
export class Cart { private lines: number[] = []; constructor(public owner: string) {} add(c: number) { this.lines.push(c); return this.total(); } total() { return this.lines.reduce((a, b) => a + b, 0); } }
const orders: Order[] = [];
const carts = new Map<string, Cart>();
let hits = 0;
function counter() { let n = 0; return { next: () => ++n }; }
const ids = counter();
function price(cents: number) { return cents; }
async function place(customer: string, cents: number) { const id = ids.next(); await pause(3); const o: Order = { id, customer, cents: price(cents) }; orders.push(o); await pause(2); return { v: 1, id: o.id, name: o.customer }; }
async function route(url: string, req: http.IncomingMessage): Promise<unknown> {
  hits++;
  const u = new URL(url, 'http://x'), who = u.searchParams.get('who') ?? 'Ann Lee';
  if (u.pathname === '/order') return place(who, 100);
  if (u.pathname === '/cart') { let c = carts.get(who); if (!c) carts.set(who, c = new Cart(who)); return { v: 1, total: c.add(10) }; }
  if (u.pathname === '/get') { const o = orders[Number(u.searchParams.get('i')) % orders.length]; return { v: 1, id: o.id, name: o.customer }; }
  return { v: 1, hits, orders: orders.length, ids: new Set(orders.map((o) => o.id)).size };
}`) },
];
const step = (from, edits, decisions) => { let code = versions[from].code; for (const [a, b] of edits) { if (!code.includes(a)) throw new Error('missing: ' + a); code = code.replaceAll(a, b); } versions.push({ code, decisions }); };
// 2: code only.
step(0, [['v: 1', 'v: 2'], ['return cents; }', 'return Math.round(cents * TAX); }'], ['let hits = 0;', 'let hits = 0;\nconst TAX = 1.21;']]);
// 3: new data on every order and cart, and a new variable inside a running closure.
step(1, [['v: 2', 'v: 3'], ['cents: number }', 'cents: number; status: string }'], ['cents: price(cents) }', "cents: price(cents), status: 'new' }"],
  ['private lines: number[] = [];', 'private lines: number[] = []; #opened = 0; views = 0;'], ['this.lines.push(c);', 'this.lines.push(c); this.views++; this.#opened++;'],
  ['let n = 0; return { next: () => ++n };', 'let n = 0; let handed = 0; return { next: () => { handed++; return ++n; } };'],
  ['name: o.customer }; }\n  return', 'name: o.customer, status: o.status }; }\n  return']],
`export default { shapes: { 'src/main.ts#Order': { up: () => ({ status: 'old' }) } } };`);
// 4: a field splits in two while requests using the old one are part-way through.
step(2, [['v: 3', 'v: 4'], ['customer: string;', 'first: string; last: string;'], ['{ id, customer, cents: price(cents)', "{ id, first: customer.split(' ')[0], last: customer.split(' ')[1], cents: price(cents)"], ['name: o.customer', "name: o.first + ' ' + o.last"]],
`export default { shapes: { 'src/main.ts#Order': {
  up(old: { customer: string }) { const [first, last] = old.customer.split(' '); return { first, last }; },
  down(now: { first: string; last: string }) { return { customer: now.first + ' ' + now.last }; },
} } };`);
// 5: a type changes and nothing can translate back, so this group has to find a quiet moment.
step(3, [['v: 4', 'v: 5'], ['cents: number;', 'cents: { amount: number; currency: string };'], ['cents: price(cents)', "cents: { amount: price(cents), currency: 'EUR' }"], ['status: o.status', 'status: o.status, currency: o.cents.currency'], ['function price(cents: number)', 'function price(cents: number, _region = 1)']],
`export default { shapes: { 'src/main.ts#Order': { up(old: { cents: number }) { return { cents: { amount: old.cents, currency: 'EUR' } }; } } } };`);
