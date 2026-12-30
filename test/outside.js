// Stand-ins for the outside world: small packages with the shape of the real ones, and a network that answers.
import fs from 'node:fs';
import path from 'node:path';

const LIB = {
  stripe: [`export default class Stripe { constructor(key: string); charges: { create(p: { amount: number; ref: string }): Promise<{ id: string; amount: number }>; send(o: object): Promise<void> } }\n`, `export default class Stripe { charges = { create: async (p) => { globalThis.sent.push(p); return { id: p.ref, amount: p.amount }; }, send: async (o) => { globalThis.sent.push(structuredClone(o)); } } }\n`],
  express: [`export interface Request { body: any; query: Record<string, string> }\nexport interface Response { json(o: any): void }\nexport interface App { post(p: string, f: (q: Request, r: Response) => unknown): void; get(p: string, f: (q: Request, r: Response) => unknown): void }\nexport default function express(): App;\n`, `const on = globalThis.routes = {};\nexport default () => ({ post(p, f) { on[p] = f; }, get(p, f) { on[p] = f; } });\n`],
  axios: [`export interface AxiosResponse<T> { data: T; status: number }\nexport interface Axios { get<T = any>(u: string): Promise<AxiosResponse<T>>; post<T = any>(u: string, d?: any): Promise<AxiosResponse<T>>; create(o: { baseURL: string }): Axios }\ndeclare const axios: Axios;\nexport default axios;\n`, `const make = (b) => ({ create: (o) => make(o.baseURL), async post(u, d) { const r = await fetch(b + u, { method: 'POST', body: JSON.stringify(d) }); return { data: await r.json(), status: 200 }; }, async get(u) { return { data: await (await fetch(b + u)).json(), status: 200 }; } });\nexport default make('');\n`],
};
export function withLibs(p) {
  for (const n in LIB) { const d = `lib/node_modules/${n}`; p.put(`${d}/package.json`, JSON.stringify({ name: n, version: '1.0.0', type: 'module', main: 'index.js', types: 'index.d.ts' })); p.put(`${d}/index.d.ts`, LIB[n][0]); p.put(`${d}/index.js`, LIB[n][1]); fs.symlinkSync(path.join(p.dir, d), path.join(p.dir, 'node_modules', n), 'junction'); }
  return p;
}
// What the outside world is in these tests. It notes everything it gets, and answers with prices in euros.
export const OUT = `globalThis.sent = []; globalThis.fetch = async (u, o) => { sent.push(String(u) + (o?.body ? ' ' + o.body : '')); return new Response(/items/.test(u) ? '[{"id":"b","price":4.55}]' : '{"id":"c","total":4.55,"price":4.55}'); }; const hit = (r, body, query = {}) => new Promise((ok) => routes[r]({ body, query }, { json: ok }));`;
