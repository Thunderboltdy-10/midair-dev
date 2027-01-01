// A program whose processes share memory under a name and under a number, as databases do. It does not start if there is some already, since then it seems to
// run already. Every version has its own, also while two of them are there, and nothing is left behind.
import { away } from './away.js'; import { spawn, spawnSync } from 'node:child_process'; import net from 'node:net'; import { mkdtempSync, writeFileSync, existsSync, readdirSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { dirname, join } from 'node:path'; import { fileURLToPath } from 'node:url'; import assert from 'node:assert';
const here = dirname(fileURLToPath(import.meta.url)), midair = join(here, '../../rust/target/release/midair'), wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
if (process.platform === 'win32' || spawnSync('python3', ['-c', 'import _posixshmem']).status !== 0) { console.log('shared: there is no such memory here, or no python'); process.exit(0); }
const shop = (name) => `import _posixshmem, ctypes, mmap, os, socket, struct, sys
def memory(how):
    f = _posixshmem.shm_open(f'/shop{port}', os.O_RDWR | how, mode=0o600); how and os.ftruncate(f, 64); return mmap.mmap(f, 64)
c = ctypes.CDLL(None, use_errno=True); c.shmat.restype = ctypes.c_void_p; c.shmat.argtypes = [ctypes.c_int, ctypes.c_void_p, ctypes.c_int]; port = int(os.environ['PORT']); key = 0x5a000000 + port
if len(sys.argv) > 1:
    m = memory(0); i = c.shmget(key, 64, 0); assert i >= 0; n = ctypes.cast(c.shmat(i, None, 0), ctypes.POINTER(ctypes.c_int64)); n[0] += 1; m[:8] = struct.pack('q', struct.unpack('q', m[:8])[0] + int(sys.argv[1])); os._exit(0)
old = os.path.exists('pid') and open('pid').read(); m = memory(os.O_CREAT | os.O_EXCL); i = c.shmget(key, 64, 0o1000 | 0o2000 | 0o600)
if i < 0: sys.exit(f'it runs already: {os.strerror(ctypes.get_errno())}')
n = ctypes.cast(c.shmat(i, None, 0), ctypes.POINTER(ctypes.c_int64)); s = socket.socket(); s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1); s.bind(('127.0.0.1', port)); s.listen(9); k = 0
while True:
    p, _ = s.accept()
    if not p.recv(99): p.close(); continue
    k += 1; os.spawnv(os.P_WAIT, sys.executable, [sys.executable, 'shop.py', str(k)]); p.send(f'${name}: {n[0]} sold for {struct.unpack("q", m[:8])[0]}'.encode()); p.close()
`;
const before = existsSync('/dev/shm') ? readdirSync('/dev/shm') : []; let bad = 0; const spare = net.createServer(); const PORT = await new Promise((ok) => spare.listen(0, '127.0.0.1', () => ok(spare.address().port))); await new Promise((ok) => spare.close(ok)); const dir = mkdtempSync(join(tmpdir(), 'shared-')); writeFileSync(join(dir, 'shop.py'), shop('ONE')); let said = ''; const p = spawn(midair, ['python3', 'shop.py'], { cwd: dir, env: { ...process.env, PORT } }); for (const s of [p.stdout, p.stderr]) s.on('data', (d) => said += d);
const ask = () => new Promise((ok, no) => { const c = net.connect(PORT, '127.0.0.1', () => c.write('hi')); let b = ''; c.on('data', (d) => b += d); c.on('end', () => ok(b)); c.on('error', no); setTimeout(() => no(new Error('no answer')), 15000).unref(); });
try {
  for (let i = 0; ; i++) try { await new Promise((ok, no) => { const c = net.connect(PORT, '127.0.0.1', () => { c.destroy(); ok(); }); c.on('error', no); }); break; } catch (e) { if (i > 200) throw e; await wait(50); }
  let k = 0; const took = [], look = async (name) => { k++; assert.equal(await ask(), `${name}: ${k} sold for ${k * (k + 1) / 2}`); }; for (let i = 0; i < 3; i++) await look('ONE');
  for (const name of ['TWO', 'THREE', 'FOUR']) { const from = said.length, at = Date.now(); writeFileSync(join(dir, 'shop.py'), shop(name)); while (!/updated in|did not work/.test(said.slice(from))) { if (Date.now() - at > 30000) throw new Error('nothing happened'); await wait(5); } assert(!/did not work/.test(said.slice(from)), 'it did not work'); took.push(Date.now() - at); for (let i = 0; i < 3; i++) await look(name); }
  p.kill(); await new Promise((ok) => p.exitCode !== null || p.signalCode ? ok() : p.on('exit', ok)); await wait(200); if (existsSync('/dev/shm')) assert.deepEqual(readdirSync('/dev/shm').filter((f) => f.startsWith('midair.') && !before.includes(f) || f === `shop${PORT}`), [], 'something was left behind');
  console.log(`shared: 3 new versions, each with memory of its own, and every one counted right; ${took.join(', ')} ms after the changes`);
} catch (e) { bad = 1; console.log(`shared: ${e.message}\n${said.trim().split('\n').slice(-(process.env.LINES_SHOWN || 12)).join('\n')}`); } finally { p.kill(); await new Promise((ok) => p.exitCode !== null || p.signalCode ? ok() : p.on('exit', ok)); await away(dir); }
process.exit(bad);
