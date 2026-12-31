// Timers that belong to the system, and not to whoever waits: files that can be read when it is time, and the alarm. A new version lives through all of
// them again in much less time, and one that runs while the version changes rings when it would have.
//   node test/again/rings/run.js
import { execSync, spawn } from 'node:child_process'; import { cpSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import http from 'node:http'; import net from 'node:net';
const here = import.meta.dirname, midair = process.env.MIDAIR ?? join(here, '../../../rust/target/release/midair'), wait = (ms) => new Promise((ok) => setTimeout(ok, ms)), free = () => new Promise((ok) => { const s = net.createServer().listen(0, () => { const { port } = s.address(); s.close(() => ok(port)); }); }), linux = process.platform === 'linux';
const ways = { c: 'cc -O1 -w -o app.new app.c', ...(linux ? { alone: 'cc -O1 -w -static -o app.new app.c' } : {}) }; let bad = 0;
for (const [name, build] of Object.entries(ways)) {
  const dir = mkdtempSync(join(tmpdir(), 'rings-')), port = await free(), make = () => { execSync(build, { cwd: dir }); renameSync(join(dir, 'app.new'), join(dir, 'app')); }; cpSync(join(here, 'app.c'), join(dir, 'app.c')); make(); let said = ''; const p = spawn(midair, ['./app'], { cwd: dir, env: { ...process.env, PORT: port }, stdio: ['pipe', 'pipe', 'pipe'] }); for (const s of [p.stdout, p.stderr]) s.on('data', (d) => said += d);
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 }), get = (path) => new Promise((ok, no) => http.get({ port, path, agent }, (r) => { let b = ''; r.on('data', (d) => b += d); r.on('end', () => ok(JSON.parse(b))); }).on('error', no));
  try {
    for (let i = 0; ; i++) try { await get('/'); break; } catch (e) { if (i > 200) throw new Error('it never opened'); await wait(50); }
    let rings = 0, alarms = 0, ticks = 0, from = Date.now(); const check = (r, n, ms) => { const about = linux ? (Date.now() - from) / 50 : 0; if (r.name !== n || r.rings !== rings || r.alarms !== alarms || r.ticks < ticks || Math.abs(r.ticks - about) > 6 || ms && Math.abs(r.left - ms) > 20) throw new Error(`${JSON.stringify(r)}, not ${JSON.stringify({ name: n, rings, alarms, ticks: about, left: ms })}`); ticks = r.ticks; };
    const both = async (n) => { if (linux) { rings++; check(await get('/ring/200'), n, 200); } alarms++; check(await get('/alarm/200'), n, 200); };
    for (let i = 0; i < 4; i++) await both('ONE');
    for (const [k, what] of (linux ? ['ring', 'alarm'] : ['alarm']).entries()) {
      const at = said.length, start = Date.now(), long = get(`/${what}/1500`); await wait(50); writeFileSync(join(dir, 'app.c'), readFileSync(join(dir, 'app.c'), 'utf8').replace(/"(ONE|N\d)"/, `"N${k}"`)); make(); while (!/updated in|did not work/.test(said.slice(at))) { if (Date.now() - start > 20000) throw new Error('nothing happened'); await wait(5); } const took = Date.now() - start; if (what === 'ring') rings++; else alarms++;
      const r = await long, all = Date.now() - start; check(r, `N${k}`, 1500); if (took > 1400 || Math.abs(all - 1500) > 100) throw new Error(`the answer came after ${all} ms, not 1500, and the new version after ${took}`); await both(`N${k}`);
    }
    console.log(`${name}: ${rings + alarms} rang when they had to, whichever version was in front${linux ? `, and ${ticks} that nobody waited for` : ''}`);
  } catch (e) { bad = 1; console.log(`${name}: ${e.message}\n${said.trim().split('\n').slice(-6).join('\n')}`); } finally { p.kill(); await new Promise((ok) => p.exitCode !== null || p.signalCode ? ok() : p.on('exit', ok)); agent.destroy(); rmSync(dir, { recursive: true, force: true, maxRetries: 9 }); }
} process.exit(bad);
