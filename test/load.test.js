// A real HTTP server, busy the whole time, taken through four live updates.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { project } from './kit.js';
import { versions } from '../examples/shop/versions.js';

test('five releases under constant traffic: no failed requests, no lost data', async (t) => {
  const p = project({ 'src/main.ts': versions[0].code });
  try {
    const plans = versions.map((v) => p.release({ 'src/main.ts': v.code }, v.decisions).plan);
    const out = await p.run(`async ({ app, update, say, sleep, $r }) => {
      const http = (await import('node:http')).default, agent = new http.Agent({ keepAlive: true, maxSockets: 64 });
      await sleep(100); const url = 'http://127.0.0.1:' + app.port();
      let sent = 0, ok = 0, bad = [], orders = 0, sum = 0, stop = false; const by = {}, times = [];
      const get = (path) => new Promise((res) => { sent++; const t = performance.now(); http.get(url + path, { agent }, (r) => { let b = ''; r.on('data', (d) => b += d); r.on('end', () => { times.push([performance.now(), performance.now() - t]); let j; try { j = JSON.parse(b); } catch {} if (r.statusCode === 200 && j && !JSON.stringify(j).includes('undefined')) { ok++; by[j.v] = (by[j.v] ?? 0) + 1; } else bad.push(path + ' ' + r.statusCode + ' ' + b); res(j); }); }).on('error', (e) => { bad.push(String(e)); res(null); }); });
      let gap = 0, last = performance.now(); const beat = () => { const n = performance.now(); gap = Math.max(gap, n - last); last = n; setImmediate(beat); }; beat();
      await get('/order');
      orders++;
      const worker = async (i) => { for (let k = 0; !stop; k++) { const who = 'P' + i + ' Q' + i; const m = k % 3; if (m === 0) { const j = await get('/order?who=' + encodeURIComponent(who)); orders++; if (j?.name !== who) bad.push('wrong name ' + JSON.stringify(j)); } else if (m === 1) { const j = await get('/cart?who=' + encodeURIComponent(who)); if (j?.total !== 10 * (Math.floor(k / 3) + 1)) bad.push('cart lost lines ' + JSON.stringify(j)); } else { const j = await get('/get?i=' + (k * 7 + i)); if (!/^(P\\d+ Q\\d+|Ann Lee)$/.test(j?.name)) bad.push('bad read ' + JSON.stringify(j)); } } };
      const ws = Array.from({ length: 48 }, (_, i) => worker(i));
      await sleep(700); const base = gap; const reps = [];
      for (let v = 2; v <= 5; v++) { gap = 0; const r = await update(v); await sleep(500); reps.push({ v, gap: +gap.toFixed(1), steps: r.steps.map((s) => s.wait + ' waited ' + s.waitedMs + 'ms, switched in ' + s.switchMs + 'ms') }); }
      stop = true; await Promise.all(ws);
      const end = await get('/'); 
      say({ sent, ok, bad: bad.slice(0, 5), nbad: bad.length, by, base: +base.toFixed(1), reps, end, orders, old: $r.old });
    }`, { timeout: 60000 });
    const r = out[0]; t.diagnostic(JSON.stringify(r));
    assert.equal(r.nbad, 0, r.bad.join('\n')); assert.equal(r.ok, r.sent);
    assert.equal(r.end.orders, r.orders); assert.equal(r.end.ids, r.orders); assert.equal(r.end.v, 5); assert.equal(r.old, 0);
    assert.deepEqual(Object.keys(r.by), ['1', '2', '3', '4', '5']);
    assert.equal(plans[4].steps.at(-1).wait, 'quiet');
    void http;
  } finally { p.done(); }
});
