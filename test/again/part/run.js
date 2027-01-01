// A program in Python takes in a part that asks the system by itself, while several of its threads run already. What that part writes, reads and draws is heard all the same:
// each version has files and chance of its own until it takes over, and nothing is written twice. Only for Linux: elsewhere everybody asks by way of the system's library.
import { away } from '../away.js'; import { spawn, execFileSync } from 'node:child_process'; import fs from 'node:fs'; import net from 'node:net'; import os from 'node:os'; import path from 'node:path';
if (process.platform !== 'linux') process.exit(0); const midair = path.join(import.meta.dirname, '../../../rust/target/release/midair'), wait = (n) => new Promise((r) => setTimeout(r, n)), port = await new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
const text = `import ctypes, http.server, os, threading, time
def idle():
    while True: time.sleep(0.05)
for _ in range(3): threading.Thread(target=idle, daemon=True).start()
time.sleep(0.1); part = ctypes.CDLL(os.path.abspath('asks.so')); n = 0
def get(f): b = ctypes.create_string_buffer(4096); k = part.get(f, b, 4096); return b.raw[:k].decode() if k >= 0 else 'nothing'
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        global n
        n += 1; b = ctypes.create_string_buffer(4); part.chance(b, 4); line = f'{n}:{b.raw.hex()} '.encode(); part.add(b'all.txt', line, len(line)); now = f'{n}'.encode(); part.put(b'now.new', b'now.txt', now, len(now))
        out = f"ONE {n} now {get(b'now.txt')} all {get(b'all.txt')}".encode(); self.send_response(200); self.send_header('content-length', str(len(out))); self.end_headers(); self.wfile.write(out)
http.server.ThreadingHTTPServer(('127.0.0.1', ${port}), H).serve_forever()
`; const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'part-')); execFileSync('cc', ['-O2', '-shared', '-fPIC', '-o', path.join(dir, 'asks.so'), path.join(import.meta.dirname, 'asks.c')]); fs.writeFileSync(path.join(dir, 'app.py'), text);
let said = '', bad = 0; const p = spawn(midair, ['python3', 'app.py'], { cwd: dir }); for (const s of [p.stdout, p.stderr]) s.on('data', (d) => said += d); const ask = async () => (await fetch(`http://127.0.0.1:${port}/`, { headers: { connection: 'close' } })).text(); const is = (a, b) => { if (a !== b) throw new Error(`${a}\n  instead of\n${b}`); };
try {
  for (let i = 0; ; i++) { if (i > 200) throw new Error('it never opened'); if (await new Promise((r) => net.connect(port, '127.0.0.1', function () { this.destroy(); r(true); }).on('error', () => r(false)))) break; await wait(25); } let all = '', n = 0;
  const more = async (word) => { for (let i = 0; i < 3; i++) { n++; const g = await ask(), k = g.slice(g.lastIndexOf(`${n}:`)); if (!/^\d+:[\da-f]{8} $/.test(k) || all.includes(k.split(':')[1])) throw new Error('that is not new: ' + g); all += k; is(g, `${word} ${n} now ${n} all ${all}`); } }; await more('ONE');
  for (const word of ['TWO', 'THREE']) { await wait(300); if (/midair/.test(said.replace(/[^\n]*updated in[^\n]*\n/g, ''))) throw new Error('something changed though nobody changed anything'); const from = said.length; fs.writeFileSync(path.join(dir, 'app.py'), text.replace('ONE', word)); for (let i = 0; !/updated in/.test(said.slice(from)); i++) { if (i > 3000 || /did not work/.test(said)) throw new Error('it was not updated'); await wait(5); } is(fs.readFileSync(path.join(dir, 'all.txt'), 'utf8'), all); await more(word); }
  is(said.match(/updated in/g).length, 2); console.log(`part: what it asks by itself is heard as well, and each of the ${n} lines is there once`);
} catch (e) { bad = 1; console.log(`part: ${e.message}\n${said.slice(-1500)}`); } finally { p.kill(); await new Promise((r) => p.exitCode !== null || p.signalCode ? r() : p.on('exit', r)); await away(dir); } process.exit(bad);
