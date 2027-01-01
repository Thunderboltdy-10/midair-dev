// A version that does not work comes in between, as when only a part of the files is there yet. It made up nothing, neither the key nor anybody's name. The one
// after it has to have the same key and the same people as the first one all the same.
//   node gap.js
import { away } from './away.js'; import { spawn } from 'node:child_process'; import { mkdtempSync, writeFileSync } from 'node:fs'; import { join } from 'node:path'; import { tmpdir } from 'node:os'; import http from 'node:http'; import net from 'node:net';
const midair = process.env.MIDAIR ?? join(import.meta.dirname, '../../rust/target/release/midair'); const wait = (n) => new Promise((r) => setTimeout(r, n)); const dir = mkdtempSync(join(tmpdir(), 'again-')); let bad = 0;
const port = await new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
const serve = (body) => `import http.server, os, hmac, hashlib
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
${body.split('\n').map((l) => '        ' + l).join('\n')}
http.server.HTTPServer.allow_reuse_address = True; s = http.server.HTTPServer(('127.0.0.1', ${port}), H); print('here', flush=True); s.serve_forever()
`;
const good = (word) => 'key = None; people = {}\n' + serve(`global key; key = key or os.urandom(32); new = None; n, _, by = (self.headers.get('cookie') or '').partition('.')
def signed(n): h = hmac.new(key, n.encode(), hashlib.sha256).hexdigest(); return '.'.join(h[i:i + 3] for i in range(0, 24, 3))
if self.path == '/in': n = os.urandom(8).hex(); people[n] = 0; new = n + '.' + signed(n); said = 'welcome'
elif n in people and by == signed(n): people[n] += 1; said = '${word} ' + str(people[n])
else: said = 'who are you?'
self.send_response(200); new and self.send_header('set-cookie', new); self.send_header('content-length', str(len(said))); self.end_headers(); self.wfile.write(said.encode())`);
const broken = serve("self.send_response(500); self.send_header('content-length', '2'); self.end_headers(); self.wfile.write(b'no')");
const ask = (at, cookie) => new Promise((ok, no) => http.get({ port, host: '127.0.0.1', path: at, agent: false, headers: cookie ? { cookie } : {} }, (s) => { let b = ''; s.on('data', (d) => b += d); s.on('end', () => ok([b, s.headers['set-cookie']?.[0]])); }).on('error', no));
writeFileSync(join(dir, 'main.py'), good('times')); let said = ''; const p = spawn(midair, [process.platform === 'win32' ? 'python' : 'python3', 'main.py'], { cwd: dir }); for (const s of [p.stdout, p.stderr]) s.on('data', (d) => said += d);
const put = async (t) => { const from = said.length; writeFileSync(join(dir, 'main.py'), t); for (let i = 0; !/updated in/.test(said.slice(from)); i++) { if (i > 3000) throw new Error('no update: ' + said); await wait(10); } }; const is = (a, b) => { if (a !== b) throw new Error(`${a} instead of ${b}\n${said}`); };
try { while (!said.includes('here')) await wait(5); const [, a] = await ask('/in'), [, b] = await ask('/in'); is((await ask('/', a))[0], 'times 1');
  for (const word of ['mal', 'fois']) { await put(broken); is((await ask('/', b))[0], 'no'); await put(good(word)); const n = word === 'mal' ? 2 : 3; is((await ask('/', a))[0], `${word} ${n}`); /* What came to the one that did not work has come. */ is((await ask('/', b))[0], `${word} ${2 * n - 2}`); }
  console.log('gap: whoever was in is still in after a version that did not work'); } catch (e) { bad = 1; console.log(e.message); }
p.kill(); await new Promise((r) => p.on('exit', r)); away(dir); process.exit(bad);
