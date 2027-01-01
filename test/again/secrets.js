// The library for secrets that most programs carry inside themselves asks the system for chance once and goes on from there by itself, and mixes in where its own things lie in
// memory. A new version has them elsewhere and still has to greet whoever it talks to in secret with the same words: only then does the answer from back then fit.
//   node secrets.js
import { away } from './away.js'; import { spawn, spawnSync } from 'node:child_process'; import fs from 'node:fs'; import net from 'node:net'; import os from 'node:os'; import path from 'node:path';
const windows = process.platform === 'win32', midair = path.join(import.meta.dirname, '../../rust/target/release/midair' + (windows ? '.exe' : '')), wait = (n) => new Promise((r) => setTimeout(r, n)), free = () => new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
const programs = {
  'app.js': ['node', `const crypto = require('crypto'), http = require('http'), tls = require('tls'), { Duplex } = require('stream'); const more = []; for (let i = 0; i < 0; i++) more.push(Buffer.allocUnsafeSlow(100 + i * 7), crypto.createHash('sha256')); if (more.length) crypto.randomBytes(5);
const hello = () => new Promise((r) => { const d = new Duplex({ read() {}, write(b, _, f) { r(crypto.createHash('md5').update(b).digest('hex')); f(); } }); tls.connect({ socket: d, servername: 'example.org' }).on('error', () => {}); }); const did = [];
http.createServer(async (q, r) => { if (q.url === '/draw') did.push(crypto.randomBytes(8).toString('hex'), crypto.generateKeyPairSync('x25519').publicKey.export({ type: 'spki', format: 'der' }).toString('hex').slice(-16), await hello()); r.end('ONE ' + did.join()); }).listen(process.env.PORT, '127.0.0.1');`],
  'app.py': [windows ? 'python' : 'python3', `import hashlib, http.server, os, ssl
more = [(bytearray(700 + i * 7), ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT) if i % 50 == 0 else None) for i in range(0)]; did = []
if more: ssl.RAND_bytes(5)
def hello():
    i, o = ssl.MemoryBIO(), ssl.MemoryBIO(); s = ssl.create_default_context().wrap_bio(i, o, server_hostname='example.org')
    try: s.do_handshake()
    except ssl.SSLWantReadError: pass
    return hashlib.md5(o.read()).hexdigest()
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        if self.path == '/draw': did.extend([ssl.RAND_bytes(8).hex(), hello()])
        b = ('ONE ' + ','.join(did)).encode(); self.send_response(200); self.send_header('content-length', str(len(b))); self.end_headers(); self.wfile.write(b)
http.server.ThreadingHTTPServer(('127.0.0.1', int(os.environ['PORT'])), H).serve_forever()
`] }; let bad = 0;
for (const [name, [by, text]] of Object.entries(programs)) {
  if (spawnSync(by, ['--version']).status !== 0) { console.log(`secrets: no ${by} on this computer`); continue; } const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'secrets-')), port = await free(), file = path.join(dir, name); fs.writeFileSync(file, text); let said = '';
  const p = spawn(midair, [by, name], { cwd: dir, env: { ...process.env, PORT: port } }); for (const s of [p.stdout, p.stderr]) s.on('data', (d) => said += d); const get = async (at) => (await fetch(`http://127.0.0.1:${port}${at}`, { headers: { connection: 'close' } })).text();
  try {
    for (let i = 0; ; i++) try { await get('/'); break; } catch (e) { if (i > 400) throw e; await wait(50); } let was; for (let i = 0; i < 3; i++) was = await get('/draw'); const l = was.slice(4).split(','); if (l.length < 6 || new Set(l).size !== l.length) throw new Error('that is no chance: ' + was);
    for (const [word, n] of [['TWO', 300], ['THREE', 900]]) { await wait(600); const from = said.length; fs.writeFileSync(file, text.replace('ONE', word).replace('i < 0;', `i < ${n};`).replace('range(0)', `range(${n})`)); for (let i = 0; !/updated in/.test(said.slice(from)); i++) { if (i > 4000 || /did not work/.test(said)) throw new Error('it was not updated'); await wait(10); } const now = await get('/'); if (now !== was.replace('ONE', word)) throw new Error(`it says\n  ${now}\n  instead of\n  ${was}`); }
    console.log(`secrets: ${by} says the same words in secret in every version, wherever its own things lie`);
  } catch (e) { bad = 1; console.log(`secrets: ${by}: ${e.message}\n${said.slice(process.env.LOUD ? 0 : -900)}`); } finally { p.kill(); await new Promise((r) => p.exitCode !== null || p.signalCode ? r() : p.on('exit', r)); await away(dir); }
} process.exit(bad);
