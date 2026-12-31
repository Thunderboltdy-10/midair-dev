import http from 'node:http'; import { appendFileSync, readFileSync } from 'node:fs'; import { randomUUID } from 'node:crypto';
type Sale = { name: string; n: number; total: number; sold: number; token: string; luck: number };
const name: string = 'ONE', price: number = 5, token: string = randomUUID(); let n = 0, total = 0;
function sale(): Sale { n++; total += price; appendFileSync('sales.txt', `${price}\n`); const sold = readFileSync('sales.txt', 'utf8').trim().split('\n').reduce((a, b) => a + Number(b), 0); return { name, n, total, sold, token, luck: Math.random() }; }
http.createServer((q, r) => { const b = JSON.stringify(sale()); setTimeout(() => r.end(b), q.url === '/slow' ? 400 : 0); }).listen(Number(process.env.PORT));
