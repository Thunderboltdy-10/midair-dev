// A program that, like many servers, locks itself into a directory at its start and gives up its rights there. From then on it does not get to most of the
// computer, and midair's own files least of all. Still every version has its files, its clock and its calls, and whose the files are stays as it was.
import { away } from './away.js'; import { spawn } from 'node:child_process'; import net from 'node:net'; import { mkdtempSync, readFileSync, writeFileSync, statSync, readdirSync, chmodSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { dirname, join } from 'node:path'; import { fileURLToPath } from 'node:url'; import assert from 'node:assert';
if (process.platform !== 'linux' || process.getuid() !== 0) { console.log('locked: only whoever may do anything can lock itself in'); process.exit(0); }
const here = dirname(fileURLToPath(import.meta.url)), midair = join(here, '../../rust/target/release/midair'), wait = (ms) => new Promise((ok) => setTimeout(ok, ms)), open = (s) => new Promise((ok) => s.listen(0, '127.0.0.1', () => ok(s.address().port)));
let heard = []; const bank = net.createServer((s) => { s.on('error', () => {}); s.on('data', (d) => { heard.push(String(d)); s.write(`ok ${heard.length}`); }); });
const shop = (how) => `import os, socket, encodings.idna
NAME = 'ONE'; n = 0; old = open('kept.txt').read()
if 'locked' in '${how}': os.chroot('room'); os.chdir('/')
if 'poor' in '${how}': os.setgroups([]); os.setgid(65534); os.setuid(65534)
s = socket.socket(); s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1); s.bind(('127.0.0.1', int(os.environ['PORT']))); s.listen(9); at = '/' if 'locked' in '${how}' else 'room/'
while True:
    c, _ = s.accept(); c.recv(999); n += 1
    with open(at + 'sales.txt', 'a') as f: f.write(f'{n}\\n')
    with open(at + 'was.txt') as f: was = f.read()
    with open(at + 'was.txt', 'w') as f: f.write(f'{NAME} {n}')
    try: open(at + 'nothing.txt'); there = True
    except FileNotFoundError: there = False
    b = socket.create_connection(('127.0.0.1', int(os.environ['BANK']))); b.send(f'sale {n}'.encode()); said = b.recv(99).decode(); b.close()
    c.send(f'{NAME} {n}, {len(open(at + "sales.txt").read().split())} written, before: {was}, bank: {said}, {there}, {old}'.encode()); c.close()
`;
let bad = 0; for (const how of ['locked', 'poor', 'locked and poor', 'handed over', 'handed over twice']) {
  const spare = net.createServer(), PORT = await open(spare); await new Promise((ok) => spare.close(ok)); heard = []; const dir = mkdtempSync(join(tmpdir(), 'locked-')); chmodSync(dir, 0o755); let said = '';
  const { mkdirSync, chownSync } = await import('node:fs'); mkdirSync(join(dir, 'room')); writeFileSync(join(dir, 'room/was.txt'), 'nothing'); writeFileSync(join(dir, 'kept.txt'), 'kept'); if (/poor|handed/.test(how)) for (const f of ['room', 'room/was.txt']) chownSync(join(dir, f), 65534, 65534); writeFileSync(join(dir, 'shop.py'), shop(how));
  const /* Some give up their rights first and only then start the program itself. */ p = spawn(midair, [...how.includes('handed') ? ['setpriv', '--reuid', '65534', '--regid', '65534', '--clear-groups'] : [], ...how.includes('twice') ? ['sh', '-c', 'python3 shop.py; exit $?'] : ['python3', 'shop.py']], { cwd: dir, env: { ...process.env, PORT, BANK: bank.listening ? bank.address().port : await open(bank) }, stdio: ['pipe', 'pipe', 'pipe'] }); for (const s of [p.stdout, p.stderr]) s.on('data', (d) => said += d);
  const ask = () => new Promise((ok, no) => { const c = net.connect(PORT, '127.0.0.1', () => c.write('hi')); let b = ''; c.on('data', (d) => b += d); c.on('end', () => ok(b)); c.on('error', no); setTimeout(() => no(new Error('no answer')), 8000).unref(); });
  try {
    for (let i = 0; ; i++) try { await new Promise((ok, no) => { const c = net.connect(PORT, '127.0.0.1', () => { c.destroy(); ok(); }); c.on('error', no); }); break; } catch (e) { if (i > 100) throw e; await wait(50); }
    await wait(300); const first = +/ONE (\d+)/.exec(await ask())?.[1]; let n = first, last = 'ONE'; const names = ['TWO', 'THREE', 'FOUR'], took = []; const look = async (name) => { n++; const r = await ask(), want = `${name} ${n}, ${n} written, before: ${name} ${n - 1}, bank: ok ${n}, False, kept`; assert.equal(r, want); assert.equal(heard.length, n, 'the bank heard of something twice, or not at all'); };
    for (let i = 0; i < 4; i++) await look('ONE');
    for (const name of names) { const k = said.length, at = Date.now(); writeFileSync(join(dir, 'shop.py'), shop(how).replace("'ONE'", `'${name}'`)); while (!/updated in|did not work/.test(said.slice(k))) { if (Date.now() - at > 15000) throw new Error('nothing happened'); await wait(5); } assert(!/did not work/.test(said.slice(k)), 'it did not work'); took.push(Date.now() - at); for (let i = 0; i < 3; i++) await look(name); last = name; }
    for (const f of ['sales.txt', 'was.txt']) assert.equal(statSync(join(dir, 'room', f)).uid, /poor|handed/.test(how) ? 65534 : 0, `${f} belongs to somebody else now`); assert.equal(readFileSync(join(dir, 'room/was.txt'), 'utf8'), `${last} ${n}`);
    p.kill(); await new Promise((ok) => p.exitCode !== null || p.signalCode ? ok() : p.on('exit', ok)); await wait(200); assert.deepEqual(readdirSync(join(dir, 'room')).sort(), ['sales.txt', 'was.txt'], 'something was left behind');
    console.log(`${how}: ${names.length} new versions had all of their files and calls; ${took.join(', ')} ms after the changes`);
  } catch (e) { bad = 1; console.log(`${how}: ${e.message}\n${said.trim().split('\n').slice(-(process.env.LINES_SHOWN || 12)).join('\n')}`); } finally { p.kill(); await new Promise((ok) => p.exitCode !== null || p.signalCode ? ok() : p.on('exit', ok)); await away(dir); }
} bank.close(); process.exit(bad);
