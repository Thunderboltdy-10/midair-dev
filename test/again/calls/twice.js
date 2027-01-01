// A program calls without waiting, and calls once more on the same line to find out whether anybody has answered, as the libraries of Perl do. That is one
// call and not two: after a while the program has two real lines, and each new version has to go on with both of them. Every version also asks now and then
// whether anybody is still there, and puts the place of something in its own memory into that, so that each of them asks in other words.
//   node twice.js
import { away } from '../away.js'; import { spawn, spawnSync } from 'node:child_process'; import { mkdtempSync, writeFileSync } from 'node:fs'; import { join } from 'node:path'; import { tmpdir } from 'node:os'; import net from 'node:net'; import http from 'node:http';
const midair = process.env.MIDAIR ?? join(import.meta.dirname, '../../../rust/target/release/midair'); const wait = (n) => new Promise((r) => setTimeout(r, n)); const dir = mkdtempSync(join(tmpdir(), 'again-')); const python = process.env.PYTHON ?? (process.platform === 'win32' ? 'python' : 'python3'); let bad = 0, called = 0, over = 0;
if (spawnSync(python, ['-c', '']).status !== 0) { console.log('twice: there is no python on this computer'); process.exit(0); }
const room = net.createServer((c) => { const me = ++called; let n = 0; c.on('error', () => {}); c.on('close', () => over++); c.on('data', (d) => { for (const l of String(d).trim().split('\n')) c.write(l.startsWith('PING') ? `PONG ${l.slice(5)}\n` : `${l} is ${++n} on ${me}\n`); }); }); await new Promise((r) => room.listen(0, '127.0.0.1', r));
const free = () => new Promise((r) => { const s = net.createServer().listen(0, () => { const { port } = s.address(); s.close(() => r(port)); }); }); const port = await free();
const shop = (name, at) => `
import socket, time, errno, os
from http.server import BaseHTTPRequestHandler, HTTPServer
to = ('127.0.0.1', ${room.address().port}); done = (errno.EISCONN, 0, 10056); on = (errno.EINPROGRESS, errno.EALREADY, errno.EWOULDBLOCK, 10035, 10037)
def line():
    s = socket.socket(); s.setblocking(False)
    for i in range(500):
        e = s.connect_ex(to)
        if i and e in done: break
        if e not in on + done: raise OSError(e, os.strerror(e))
        time.sleep(0.002)
    s.setblocking(True); return s
lines = [line()]
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        if self.path == '/more': lines.append(line())
        for l in lines: l.sendall(b'PING Connection::Irc=HASH(0x${at})->info->{real_host}\\n'); l.makefile('r').readline()
        out = []
        for l in lines: l.sendall(b'thing\\n'); out.append(l.makefile('r').readline().strip())
        b = ('${name}: ' + ', '.join(out)).encode(); self.send_response(200); self.send_header('content-length', str(len(b))); self.end_headers(); self.wfile.write(b)
# Otherwise it looks up what this computer is called, which takes over half a minute on some.
HTTPServer.server_bind = lambda s: s.socket.bind(s.server_address)
HTTPServer(('127.0.0.1', ${port}), H).serve_forever()
`;
writeFileSync(join(dir, 'shop.py'), shop('ONE', '555558e42d98')); let said = ''; const p = spawn(midair, [python, '-u', 'shop.py'], { cwd: dir, env: { ...process.env, MIDAIR_VERBOSE: 1 } }); for (const s of [p.stdout, p.stderr]) s.on('data', (d) => said += d);
const ask = (at = '/') => new Promise((ok, no) => { const r = http.get({ port, host: '127.0.0.1', path: at, agent: false, timeout: 5000 }, (s) => { let b = ''; s.on('data', (d) => b += d); s.on('end', () => ok(b)); }); r.on('timeout', () => r.destroy(new Error('no answer'))); r.on('error', no); });
const is = async (at, w) => { const r = await ask(at); if (r !== w) throw new Error(`it says "${r}" instead of "${w}"`); };
try {
  for (let i = 0; ; i++) { try { await is('/', 'ONE: thing is 1 on 1'); break; } catch (e) { if (i > 400 || /says/.test(e.message)) throw e; await wait(20); } } await is('/', 'ONE: thing is 2 on 1'); await is('/more', 'ONE: thing is 3 on 1, thing is 1 on 2'); let a = 3;
  for (const [name, at] of [['TWO', '555558e40020'], ['THREE', '555558e42758'], ['FOUR', '555558d2c810'], ['FIVE', '555558e42d98']]) { const was = said.split('updated in').length; writeFileSync(join(dir, 'shop.py'), shop(name, at)); for (let i = 0; said.split('updated in').length === was; i++) { if (i > 1000) throw new Error('nothing happened'); await wait(10); } for (let i = 0; i < 2; i++) { a++; await is('/', `${name}: thing is ${a} on 1, thing is ${a - 2} on 2`); } }
  if (called !== 2 || over) throw new Error(`the room was called ${called} times, and hung up on ${over} times`); console.log('twice: two calls in all, and four new versions went on with both');
} catch (e) { bad = 1; console.log(e.message, said); } if (p.exitCode === null) { p.kill(); await new Promise((r) => p.on('exit', r)); } room.close(); away(dir); process.exit(bad);
