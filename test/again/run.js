// One small shop, in many languages. While it runs, prices go from euros to cents. Afterwards it has to be what it would have been had the new
// version run all along: every sale counted, every amount in cents, in memory and on disk, the same tokens, and nobody's connection lost.
//   node test/again/run.js [language…]
import { spawn, execSync } from 'node:child_process'; import { cpSync, mkdtempSync, readFileSync, writeFileSync, renameSync, rmSync, readdirSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { dirname, join } from 'node:path'; import net from 'node:net'; import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url)), midair = join(here, '../../rust/target/release/midair'), wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const shops = { node: ['shop.js', 'node shop.js'], python: ['shop.py', 'python3 shop.py'], ruby: ['shop.rb', 'ruby shop.rb'], php: ['shop.php', 'php shop.php'], perl: ['shop.pl', 'perl shop.pl'], java: ['Shop.java', 'java Shop.java'], c: ['shop.c', './shop', 'cc -O1 -pthread shop.c -o shop.new'], rust: ['shop.rs', './shop', 'rustc -O shop.rs -o shop.new'], go: ['shop.go', './shop', 'go build -o shop.new shop.go'] };
const has = (name) => { try { execSync(`${{ c: 'cc', rust: 'rustc', python: 'python3', java: 'javac' }[name] ?? name} ${name === 'go' ? 'version' : '--version'}`, { stdio: 'ignore' }); return true; } catch { return false; } };
const freePort = () => new Promise((ok) => { const s = net.createServer().listen(10000 + Math.random() * 20000 | 0, () => { const { port } = s.address(); s.close(() => ok(port)); }); });
/** One connection that stays open, and asks one thing after another. */
class Customer {
  constructor(port) { this.got = ''; this.s = net.connect(port, '127.0.0.1'); this.s.on('data', (d) => { this.got += d; this.look(); }); this.s.on('close', () => { this.closed = true; this.no?.(new Error('the connection was lost')); }); this.s.on('error', () => {}); }
  look() { const m = /content-length: (\d+)[^]*?\r\n\r\n/i.exec(this.got); if (!m) return; const end = m.index + m[0].length + +m[1]; if (this.got.length < end) return; const b = this.got.slice(m.index + m[0].length, end); this.got = this.got.slice(end); try { this.ok?.(JSON.parse(b)); } catch { this.no?.(new Error('no sense in ' + b)); } }
  ask(path = '/') { return new Promise((ok, no) => { this.ok = ok; this.no = no; this.s.write(`GET ${path} HTTP/1.1\r\nhost: shop\r\n\r\n`); setTimeout(() => no(new Error('no answer')), 15000).unref(); }); }
}
async function shop(name) {
  const [file, run, build] = shops[name], dir = mkdtempSync(join(tmpdir(), 'again-')), port = await freePort(), make = () => { if (build) { execSync(build, { cwd: dir, stdio: ['ignore', 'ignore', 'pipe'] }); renameSync(join(dir, 'shop.new'), join(dir, 'shop')); } };
  cpSync(join(here, file), join(dir, file)); make(); let said = ''; const p = spawn(midair, run.split(' '), { cwd: dir, env: { ...process.env, PORT: port }, stdio: ['pipe', 'pipe', 'pipe'] }); for (const s of [p.stdout, p.stderr]) s.on('data', (d) => said += d);
  try {
    for (let i = 0; !(await new Promise((ok) => { const s = net.connect(port, '127.0.0.1', () => { s.destroy(); ok(true); }); s.on('error', () => ok(false)); })); i++) { if (i > 400) throw new Error('it never opened'); await wait(50); }
    const a = new Customer(port), b = new Customer(port); let n = 0, r; const check = (r, name, price) => { const want = { name, n, total: n * price, sold: n * price }; for (const k in want) if (r[k] !== want[k]) throw new Error(`${k} is ${r[k]}, not ${want[k]}: ${JSON.stringify(r)}`); };
    for (let i = 0; i < 5; i++) { n++; r = await (i % 2 ? a : b).ask(); check(r, 'ONE', 5); } const token = r.token;
    n++; const slow = b.ask('/slow'); await wait(30); const from = Date.now(), text = readFileSync(join(dir, file), 'utf8'); writeFileSync(join(dir, file), text.replace('ONE', 'TWO').replace(/(price\D{1,20}?|"TWO", |'TWO', )5\b/, '$1500')); make(); const built = Date.now();
    while (!/updated in|did not work/.test(said)) { if (Date.now() - built > 20000) throw new Error('nothing happened: ' + said.slice(-1500)); await wait(5); } const took = Date.now() - built; const late = await slow; if (late.n !== n || late.token !== token) throw new Error('who was waiting got ' + JSON.stringify(late));
    for (let i = 0; i < 5; i++) { n++; r = await (i % 2 ? a : b).ask(); check(r, 'TWO', 500); if (r.token !== token) throw new Error(`the token changed from ${token} to ${r.token}`); } const c = new Customer(port); n++; check(await c.ask(), 'TWO', 500);
    const left = readdirSync(dir).filter((f) => f.includes('midair')); if (left.length) throw new Error('left behind: ' + left); console.log(`${name}: ${n} sales, the same as if it had always been the new version; ${took} ms after the change (${/updated in (.*)/.exec(said)?.[1].replace(/\x1b\[0m/, '')})`); return true;
  } catch (e) { console.log(`${name}: ${e.message}\n${said.trim().split('\n').slice(-12).join('\n')}`); return false; } finally { p.kill(); await new Promise((ok) => p.exitCode !== null || p.signalCode ? ok() : p.on('exit', ok)); rmSync(dir, { recursive: true, force: true }); }
}
let bad = 0; for (const name of process.argv.length > 2 ? process.argv.slice(2) : Object.keys(shops)) { if (!has(name)) { console.log(`${name}: is not on this computer`); continue; } if (!await shop(name)) bad++; } process.exit(bad ? 1 : 0);
