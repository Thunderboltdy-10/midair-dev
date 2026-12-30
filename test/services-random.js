// Random programs that talk to outside services in random ways, released several times with random changes of unit.
// The outside never changes. It has to get, and the program has to show, exactly what the first version would.
import test from 'node:test';
import assert from 'node:assert/strict';
import { project } from './kit.js';
import { withLibs } from './outside.js';

function rng(seed) { let s = seed * 2654435761 >>> 0; const r = () => { s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9 >>> 0; s ^= s >>> 13; return (s >>> 0) / 4294967296; }; return { r, int: (n) => Math.floor(r() * n), pick: (l) => l[Math.floor(r() * l.length)], yes: (p = 0.5) => r() < p }; }
const URLS = ['https://api.pay.com', 'https://api.post.org'];
function make(R) {
  const f = ['price', 'weight', 'length', 'delay', 'cost'].sort(() => R.r() - 0.5).slice(0, 1 + R.int(3)), code = R.yes(0.5), T = R.pick(['Item', 'Order', 'Entry']);
  const out = ['whole', 'fields', 'query', 'sdk', 'axios', 'reply', 'list'].sort(() => R.r() - 0.5).slice(0, 1 + R.int(3)), inn = R.pick(['answer', 'answer fields', 'axios', 'hook', 'hook fields']), helper = R.yes(), slow = R.yes(), rel = [{ k: f.map(() => 1), code: 0, style: 0 }];
  for (let i = 0; i < 2 + R.int(2); i++) { const p = rel.at(-1), any = f.map(() => R.yes(0.6)); if (!any.some(Boolean)) any[R.int(any.length)] = true; rel.push({ k: p.k.map((k, j) => (any[j] ? R.pick([1, 100, 1000, 60, 10].filter((x) => x !== k)) : k)), code: code && R.yes(0.4) ? 1 - p.code : p.code, style: R.yes(0.3) ? 1 - p.style : p.style }); }
  const lib = { sdk: out.includes('sdk'), axios: out.includes('axios') || inn === 'axios', web: out.includes('reply') || /hook/.test(inn) };
  const src = ({ k, code: c, style }) => {
    const up = (j, x) => (k[j] === 1 ? x : `Math.round(${x} * ${k[j]})`), down = (j, x) => (k[j] === 1 ? x : `(${x} / ${k[j]})`), [a, b] = c ? ['OPEN', 'DONE'] : ['open', 'done'], v = style ? 'row' : 'x', cols = ['id', ...f, ...(code ? ['state'] : [])];
    const json = helper ? 'pack' : 'JSON.stringify', post = (u, x) => `${slow ? 'await tick(); ' : ''}await fetch('${u}', { method: 'POST', body: ${json}(${x}) });`, picked = `{ ${cols.map((n) => `my_${n}: ${v}.${n}`).join(', ')} }`, raw = `{ ${cols.map((n) => `my_${n}: ${n === 'id' || n === 'state' ? 'string' : 'number'}`).join('; ')} }`, un = (q) => `{ ${cols.map((n) => `${n}: ${q}.my_${n}`).join(', ')} }`;
    let s = (lib.sdk ? `import Stripe from 'stripe';\nconst sdk = new Stripe('k');\n` : '') + (lib.axios ? `import axios from 'axios';\nconst api = axios.create({ baseURL: '${URLS[0]}' });\n` : '') + (lib.web ? `import express from 'express';\nconst app = express();\n` : '');
    s += `interface ${T} { id: string; ${f.map((n) => `${n}: number; `).join('')}${code ? 'state: string; ' : ''}}\nconst list: ${T}[] = [];\nconst pack = (x: unknown) => JSON.stringify(x);\nconst tick = () => new Promise((ok) => setTimeout(ok, 1));\n`;
    s += `export const add = (id: string, ${f.map((n) => `${n}: number`).join(', ')}, fin: boolean) => { list.push({ id, ${f.map((n, j) => `${n}: ${up(j, n)}`).join(', ')}${code ? `, state: fin ? '${b}' : '${a}'` : ''} }); };\nexport const show = () => list.map((${v}) => ${v}.id + ${f.map((n, j) => `' ' + ${down(j, `${v}.${n}`)}`).join(' + ')}${code ? ` + (${v}.state === '${b}' ? ' finished' : ' waiting')` : ''}).join('; ');\n`;
    const send = { whole: post(`${URLS[0]}/one`, v), fields: post(`${URLS[1]}/two`, picked), query: `await fetch(\`${URLS[1]}/three?${cols.map((n) => `${n}=\${${v}.${n}}`).join('&')}\`);`, sdk: `await sdk.charges.send(${v});`, axios: `await api.post('/four', ${v});` };
    const each = out.filter((x) => send[x]); s += `const send = async (${v}: ${T}) => { ${each.map((x) => send[x]).join(' ')} };\nexport const go = async () => { ${each.length ? `for (const one of [...list]) await send(one);` : ''}${out.includes('list') ? ` ${post(`${URLS[0]}/all`, '{ all: list }')}` : ''} };\n`;
    if (out.includes('reply')) s += `app.get('/list', (q, r) => { r.json(${style ? `list.map((${v}) => (${picked}))` : `list.map((${v}) => { return ${picked}; })`}); });\napp.get('/whole', (q, r) => { r.json(list); });\n`;
    s += { answer: `export const load = async () => { const r = await fetch('${URLS[0]}/items'); list.push(...((await r.json()) as ${T}[])); };\n`, 'answer fields': `export const load = async () => { const r = await fetch('${URLS[0]}/fields'); for (const j of (await r.json()) as ${raw}[]) list.push(${un('j')}); };\n`, axios: `export const load = async () => { const { data } = await api.get<${T}[]>('/items'); for (const one of data) list.push(one); };\n`, hook: `app.post('/hook', (q, r) => { list.push(q.body as ${T}); r.json({ ok: true }); });\n`, 'hook fields': `app.post('/hook', (q, r) => { const e = q.body as ${raw}; list.push(${un('e')}); r.json({ ok: true }); });\n` }[inn];
    return s;
  };
  return { src, rel, f, code, out, inn, cols: ['id', ...f, ...(code ? ['state'] : [])], info: JSON.stringify({ out, inn, helper, slow, code, rel }) };
}

export function randomServices(seed, count) {
  test(`random programs that talk to outside services, seed ${seed}`, { timeout: 280000 }, async () => {
    const R = rng(seed); let checks = 0, asked = 0;
    for (let i = 0; i < count; i++) {
      const g = make(R), p = withLibs(project({ 'src/main.ts': g.src(g.rel[0]) })), n = g.rel.length, thing = (id) => [id, ...g.f.map(() => 1 + R.int(40)), ...(g.code ? [R.pick(['open', 'done'])] : [])];
      const mine = [...Array(1 + R.int(3))].map((_, j) => thing('i' + j)), theirs = [...Array(4)].map((_, j) => thing('t' + j)), obj = (pre) => (t) => Object.fromEntries(t.map((x, j) => [pre + g.cols[j], x]));
      const world = `globalThis.sent = []; const later = () => new Promise((ok) => setTimeout(ok, Math.random() * 4)); globalThis.fetch = async (u, o) => { sent.push([String(u), o?.body ? JSON.parse(o.body) : 0]); await later(); return new Response(JSON.stringify(/items/.test(u) ? ${JSON.stringify(theirs.map(obj('')))} : /fields/.test(u) ? ${JSON.stringify(theirs.map(obj('my_')))} : {})); }; const hit = (r, body) => new Promise((ok) => routes[r]({ body, query: {} }, { json: (x) => ok(structuredClone(x)) }));`;
      const put = mine.map((t) => `app.add(${JSON.stringify(t[0])}, ${t.slice(1, 1 + g.f.length).join(', ')}, ${t.at(-1) === 'done'});`).join(' '), load = /hook/.test(g.inn) ? `for (const b of ${JSON.stringify(theirs.map(obj(g.inn === 'hook' ? '' : 'my_')))}) await hit('/hook', b);` : 'await app.load();';
      const look = `sent.length = 0; await app.go(); ${g.out.includes('reply') ? `sent.push(await hit('/list'), await hit('/whole'));` : ''} say([sent.splice(0), app.show()]);`;
      try {
        p.release(); let bad = null;
        for (let v = 2; v <= n; v++) {
          const src = { 'src/main.ts': g.src(g.rel[v - 1]) };
          try { p.release(src, undefined, { as: v }); }
          catch (e) { const q = e.plan?.questions ?? []; if (!q.length || !q.every((x) => x.kind === 'service') || e.plan.blockers.length) { bad = e; break; } p.release({}, `export default { services: { ${q.map((x) => `${JSON.stringify(x.id)}: 'kept'`).join(', ')} } };`, { as: v }); }
        }
        if (bad) { if (!bad.plan) throw new Error(`${bad.message}\n${g.info}`); asked++; if (process.env.WHY) console.log(`# asked: ${bad.message.slice(0, 700)}\n#   ${g.info}`); continue; }
        // Each version from the start, then one program that is updated between, and during, everything it does.
        const go = (v) => p.run(`async ({ app, update, say }) => { ${world} for (let v = 2; v <= ${v}; v++) await update(v); ${put} ${load} ${look} }`);
        const all = await Promise.allSettled([...Array(n).keys()].map((v) => go(v + 1))); for (const x of all) if (x.reason) throw new Error(`${x.reason.message}\n${g.info}`); const [[want], ...rest] = all.map((x) => x.value); rest.forEach(([x], v) => { checks++; assert.deepEqual(x, want, `version ${v + 2}\n${g.info}`); });
        const l = await p.run(`async ({ app, update, say }) => { ${world} ${put} ${load} ${look} for (let v = 2; v <= ${n}; v++) { let on = true; const busy = Promise.all([0, 1, 2].map(async () => { while (on) { await app.go(); await later(); } })); await update(v); await later(); on = false; await busy; const seen = new Set(sent.splice(0).map((x) => JSON.stringify(x))); say([...seen].sort()); ${look} } }`, { timeout: 90000 });
        const known = new Set(want[0].map((x) => JSON.stringify(x))); l.forEach((x, k) => { checks++; if (k % 2) for (const y of x) assert.ok(known.has(y), `while updating: ${y}\n${g.info}`); else assert.deepEqual(x, want, `while running\n${g.info}`); });
      } finally { p.done(); }
    }
    console.log(`# seed ${seed}: ${checks} comparisons, ${asked} of ${count} asked`);
  });
}
