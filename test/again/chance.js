// Many people are given something made by chance at the same moment, and who of them got what depends on which thread was faster. After an update everybody
// has to find exactly what they were given: numbers made by threads that share the work, by a thread for everybody, and names that nobody can tell the chance
// in them from.
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import http from 'node:http'; import os from 'node:os'; import path from 'node:path';
const midair = process.env.MIDAIR ?? path.join(import.meta.dirname, '../../rust/target/release/midair'), wait = (n) => new Promise((r) => setTimeout(r, n));
const node = (name) => `const c = require('crypto'), had = new Map(), V = 1; require('http').createServer((q, r) => { const k = q.url.split('?')[1];
  if (q.url === '/all') return r.end(V + ' ' + [...had].map((x) => x.join(':')).join(' ')); if (q.url.startsWith('/one')) return r.end(V + ' ' + k + ':' + had.get(k));
  if (k % 300 === 0) for (let i = 0; i < 6; i++) c.pbkdf2('a', 'b', 20000 + i * 9000, 32, 'sha256', () => {});
  c.randomBytes(16, (e, b) => { const t = ${name}; had.set(k, t); r.end(t); }); }).listen(+process.env.PORT, '127.0.0.1');`;
const APPS = { 'hexadecimal digits': ['app.js', [process.execPath, 'app.js'], node("b.toString('hex')")],
  'letters of its own': ['app.js', [process.execPath, 'app.js'], node("[...b].map((x) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'[x % 62]).join('')")],
  'a thread for everybody': ['app.py', [process.platform === 'win32' ? 'python' : 'python3', 'app.py'], `import http.server, os, secrets, time
V = 1; had = {}
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(s):
        p, _, k = s.path.partition('?')
        if p == '/all': b = f'{V} ' + ' '.join(f'{k}:{v}' for k, v in had.items())
        elif p == '/one': b = f'{V} {k}:{had[k]}'
        else: time.sleep((int(k) * 7919 % 13) / 1000); b = had[k] = secrets.token_hex(16); time.sleep((int(k) * 104729 % 7) / 1000)
        b = b.encode(); s.send_response(200); s.send_header('content-length', str(len(b))); s.end_headers(); s.wfile.write(b)
    def log_message(*a): pass
class S(http.server.ThreadingHTTPServer): request_queue_size = 512
S(('127.0.0.1', int(os.environ['PORT'])), H).serve_forever()
`] };
const MANY = +(process.argv[2] ?? 40); let bad = 0; for (const [what, [file, cmd, text]] of Object.entries(APPS)) {
  const N = file === 'app.py' ? 1000 : 3000, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chance-')); fs.writeFileSync(path.join(dir, file), text); const port = await new Promise((r) => { const s = http.createServer().listen(0, '127.0.0.1', () => { const n = s.address().port; s.close(() => r(n)); }); });
  /* After many visits this computer may have no port left to come from, for a moment. */ const get = (u, n = 100) => once(u).catch((e) => n && ['EADDRINUSE', 'EADDRNOTAVAIL', 'ENOBUFS'].includes(e.code) ? wait(200).then(() => get(u, n - 1)) : Promise.reject(e)), once = (u) => new Promise((ok, no) => http.get({ port, host: '127.0.0.1', path: u, agent: false }, (r) => { let b = ''; r.on('data', (d) => b += d); r.on('end', () => ok(b)); }).on('error', no));
  const p = spawn(midair, cmd, { cwd: dir, env: { ...process.env, PORT: port } }); let said = ''; for (const s of [p.stdout, p.stderr]) s.on('data', (d) => said += d);
  try { for (let i = 0; ; i++) { try { await get('/all'); break; } catch (e) { if (i > 400) throw e; await wait(50); } }
    const told = new Map(); let n = 0; await Promise.all(Array.from({ length: MANY }, async () => { while (n < N) { const k = ++n; told.set(String(k), await get('/?' + k)); } })); fs.writeFileSync(path.join(dir, file), text.replace('V = 1', 'V = 2'));
    let all; for (let i = 0; i < 1200; i++) { all = await get('/all'); if (all[0] === '2') break; await wait(50); } if (all[0] !== '2') throw new Error('it stayed the old one');
    const now = new Map(all.split(' ').slice(1).map((x) => x.split(':'))), other = [...told].filter(([k, v]) => now.get(k) !== v); for (const k of [1, 7, N >> 1, N]) { const t = (await get('/one?' + k)).split(':')[1]; if (t !== told.get(String(k))) other.push([k, told.get(String(k)), t]); }
    if (other.length) { bad++; console.log(`${what}: ${other.length} of ${N} are not what was given: ${JSON.stringify(other.slice(0, 4).map(([k, v]) => `${k} had ${v} and has ${now.get(k)}; now that is ${[...now].filter((x) => x[1] === v).map((x) => x[0]).join() || 'nobody'}'s`))}\n${said.slice(-300)}`); } else console.log(`${what}: all ${N} are what was given`);
  } catch (e) { bad++; console.log(`${what}: ${e.message}\n${said.slice(-1500)}`); } finally { p.kill(); await new Promise((r) => p.exitCode !== null || p.signalCode ? r() : p.on('exit', r)); await wait(200); try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 9, retryDelay: 200 }); } catch { /* Somebody still has it open. */ } }
}
process.exit(bad ? 1 : 0);
