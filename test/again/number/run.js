// A program has one number as long as it runs, whichever version is in front, and that number can be used for everything it is good for. What it was told
// by signals is something that came in like everything else: a new version lives through it as well.
//   node test/again/number/run.js [language…]
import { execSync, spawn } from 'node:child_process'; import { cpSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import net from 'node:net';
const here = import.meta.dirname, midair = process.env.MIDAIR ?? join(here, '../../../rust/target/release/midair'), wait = (ms) => new Promise((ok) => setTimeout(ok, ms)), free = () => new Promise((ok) => { const s = net.createServer().listen(0, () => { const { port } = s.address(); s.close(() => ok(port)); }); });
const apps = { python: ['app.py', 'python3 app.py'], node: ['app.js', 'node app.js'], go: ['app.go', './app', 'go build -o app.new app.go'], alone: ['app.go', './app', 'CGO_ENABLED=0 go build -o app.new app.go'] };
let bad = 0; for (const name of process.argv.length > 2 ? process.argv.slice(2) : Object.keys(apps)) {
  const [file, run, build] = apps[name], dir = mkdtempSync(join(tmpdir(), 'number-')), port = await free(), make = () => { if (build) { execSync(build, { cwd: dir }); renameSync(join(dir, 'app.new'), join(dir, 'app')); } }; cpSync(join(here, file), join(dir, file)); make(); let said = '';
  const p = spawn(midair, run.split(' '), { cwd: dir, env: { ...process.env, PORT: port }, stdio: ['pipe', 'pipe', 'pipe'] }); for (const s of [p.stdout, p.stderr]) s.on('data', (d) => said += d); const get = async (path = '/') => (await fetch(`http://127.0.0.1:${port}${path}`)).json();
  try {
    for (let i = 0; ; i++) { try { await get(); break; } catch { if (i > 200) throw new Error('it never opened'); await wait(50); } }
    let hups = 0; const check = async (n, path) => { const r = await get(path); for (const [k, v] of Object.entries({ name: n, hups, pid: p.pid, over: process.pid, ...(r.group ? { group: p.pid } : {}), ...(r.me === null ? {} : { me: run }) })) if (r[k] !== v) throw new Error(`${k} is ${r[k]}, not ${v}`); }, call = async () => { process.kill(p.pid, 'SIGHUP'); hups++; await wait(60); };
    await check('ONE'); await call(); await check('ONE'); hups++; await check('ONE', '/self'); await call();
    for (let k = 1; k < 4; k++) { const at = said.length; writeFileSync(join(dir, file), readFileSync(join(dir, file), 'utf8').replace(/ONE|N\d/, `N${k}`)); make(); for (let i = 0; !/updated in/.test(said.slice(at)); i++) { if (i > 1000) throw new Error('nothing happened'); await wait(10); } await check(`N${k}`); await call(); await check(`N${k}`); hups++; await check(`N${k}`, '/self'); }
    console.log(`${name}: one number, and ${hups} signals that every version knows of`);
  } catch (e) { bad = 1; console.log(`${name}: ${e.message}\n${said.trim().split('\n').slice(-6).join('\n')}`); } finally { p.kill(); await new Promise((ok) => p.exitCode !== null || p.signalCode ? ok() : p.on('exit', ok)); rmSync(dir, { recursive: true, force: true }); }
} process.exit(bad);
