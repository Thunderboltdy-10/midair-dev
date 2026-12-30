// Serves releases, and lets a group of programs switch together.
//
// Every member prepares the update and reports ready. Only when all of them are ready does
// the server say "go". If one cannot, nobody switches.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createHash, timingSafeEqual } from 'node:crypto';

export function serve({ dir, port = 0, host = '127.0.0.1', token = null, memberTimeoutMs = 15000, log = () => {} }) {
  const root = path.resolve(dir), members = new Map(), rounds = new Map();
  const ok = (req) => { if (!token) return true; const a = createHash('sha256').update(req.headers.authorization ?? '').digest(), b = createHash('sha256').update(`Bearer ${token}`).digest(); return timingSafeEqual(a, b); };
  const alive = (fleet) => [...members.values()].filter((m) => m.fleet === fleet && Date.now() - m.seen < memberTimeoutMs);
  const settle = (r) => {
    if (r.verdict) return;
    if (r.failed.size) r.verdict = 'abort';
    else if (alive(r.fleet).filter((m) => r.expected.has(m.id)).every((m) => r.ready.has(m.id)) && r.ready.size > 0 && Date.now() >= r.notBefore) r.verdict = 'go';
    if (r.verdict) { log(`${r.fleet} ${r.to}: ${r.verdict} (${r.ready.size} ready${r.failed.size ? ', failed: ' + [...r.failed].join('; ') : ''})`); for (const f of r.waiting.splice(0)) f(); }
  };
  const beat = setInterval(() => { for (const r of rounds.values()) settle(r); }, 200); beat.unref();
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const send = (code, body, type = 'application/json', head = {}) => { res.writeHead(code, { 'content-type': type, 'access-control-allow-origin': '*', ...head }); res.end(body); };
    try {
      if (req.method === 'GET' && url.pathname === '/fleet') return ok(req) ? send(200, JSON.stringify({ members: [...members.values()], rounds: [...rounds.values()].map((r) => ({ fleet: r.fleet, to: r.to, ready: [...r.ready], failed: [...r.failed], verdict: r.verdict })) })) : send(401, '{}');
      if (req.method === 'GET') {
        const f = path.resolve(root, '.' + decodeURIComponent(url.pathname));
        const rel = path.relative(root, f);
        if (rel.startsWith('..') || path.isAbsolute(rel) || !/^(index\.json|updates[\\/][^\\/]+\.(mjs|json)|builds[\\/][^\\/]+\.json\.gz)$/.test(rel) || !fs.existsSync(f)) return send(404, '{}');
        const b = await fs.promises.readFile(f), tag = `"${createHash('sha256').update(b).digest('hex').slice(0, 20)}"`;
        if (req.headers['if-none-match'] === tag) return send(304);
        return send(200, b, f.endsWith('.json') ? 'application/json' : f.endsWith('.gz') ? 'application/octet-stream' : 'text/javascript', { etag: tag, 'cache-control': 'no-cache' });
      }
      if (req.method !== 'POST' || !ok(req)) return send(req.method === 'POST' ? 401 : 405, '{}');
      let raw = ''; for await (const d of req) { raw += d; if (raw.length > 65536) return send(413, '{}'); }
      const m = JSON.parse(raw);
      if (typeof m.id !== 'string' || typeof m.fleet !== 'string') return send(400, '{}');
      if (url.pathname === '/fleet/leave') { members.delete(m.id); for (const r of rounds.values()) settle(r); return send(200, '{}'); }
      members.set(m.id, { id: m.id, fleet: m.fleet, app: m.app, version: m.version, seen: Date.now() });
      if (url.pathname === '/fleet/beat') return send(200, '{}');
      if (url.pathname === '/fleet/ready') {
        const k = `${m.fleet} ${m.to}`; let r = rounds.get(k);
        // A new round expects everyone who is still on an older version. After an abort, latecomers to
        // that round are told 'abort' too; only a member that already took part can open another.
        if (!r || r.verdict === 'abort' && r.asked.has(m.id)) rounds.set(k, r = { fleet: m.fleet, to: m.to, expected: new Set(alive(m.fleet).filter((x) => x.version !== m.to).map((x) => x.id)), ready: new Set(), failed: new Set(), waiting: [], asked: new Set(), verdict: null, notBefore: Date.now() + 100 });
        r.expected.add(m.id); r.asked.add(m.id);
        if (m.error) r.failed.add(`${m.id}: ${String(m.error).slice(0, 200)}`); else r.ready.add(m.id);
        settle(r);
        if (!r.verdict) await new Promise((f) => { r.waiting.push(f); setTimeout(f, 20000).unref(); });
        const seen = members.get(m.id); if (seen) seen.seen = Date.now();
        return send(200, JSON.stringify({ verdict: r.verdict }));
      }
      send(404, '{}');
    } catch (e) { send(400, JSON.stringify({ error: String(e.message ?? e) })); }
  });
  return new Promise((r) => server.listen(port, host, () => r({ port: server.address().port, url: `http://${host}:${server.address().port}`, rounds, members, close: () => { clearInterval(beat); server.close(); server.closeAllConnections(); } })));
}
