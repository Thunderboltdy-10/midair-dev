// Where a program lets people in: two kinds of addresses at one port, and a new version that is there for more or for fewer people than the one before.
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import http from 'node:http'; import net from 'node:net'; import os from 'node:os'; import path from 'node:path';
const midair = path.join(import.meta.dirname, '../../rust/target/release/midair'), wait = (n) => new Promise((r) => setTimeout(r, n)), dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'doors-'))); let bad = 0;
const out = Object.values(os.networkInterfaces()).flat().find((a) => a.family === 'IPv4' && !a.internal)?.address, six = Object.values(os.networkInterfaces()).flat().some((a) => a.address === '::1');
const free = () => new Promise((r) => { const s = net.createServer().listen(0, () => { const { port } = s.address(); s.close(() => r(port)); }); });
const ask = (host, port) => new Promise((ok) => { const q = http.get({ host, port, agent: false, timeout: 3000 }, (r) => { let b = ''; r.on('data', (d) => b += d); r.on('end', () => ok(b)); }); q.on('timeout', () => q.destroy()); q.on('error', () => ok('nobody')); });
const app = (v, hosts) => `const http = require('http'); let n = 0; for (const o of ${JSON.stringify(hosts)}) http.createServer((q, r) => r.end('${v} ' + ++n)).listen({ port: +process.env.PORT, ...o });\n`;
const all = { host: '0.0.0.0' }, here = { host: '127.0.0.1' }, long = { host: '::', ipv6Only: true }, both = { host: '::' };
// For each version: where it listens, and who is let in then: this computer by either kind of address, and others.
const ways = { 'for more': [[[here], 'yes', 'no', 'no'], [[all], 'yes', 'no', 'yes'], [[long, all], 'yes', 'yes', 'yes']], 'for fewer': [[[both], 'yes', 'yes', 'yes'], [[all], 'yes', 'no', 'yes'], [[here], 'yes', 'no', 'no']], 'for both kinds': [[[long, all], 'yes', 'yes', 'yes'], [[long, all], 'yes', 'yes', 'yes'], [[both], 'yes', 'yes', 'yes'], [[long], 'no', 'yes', 'no']] };
// Some computers have no longer addresses.
for (const [name, l] of Object.entries(ways)) { const versions = six ? l : l.filter((v) => v[1] === 'yes').map(([h, ...w]) => [[h.some((x) => x.host !== '::') ? h.find((x) => x.host !== '::') : all], ...w]);
  const file = path.join(dir, 'app.cjs'), port = await free(); let said = '', n = 0; fs.writeFileSync(file, app(0, versions[0][0])); const p = spawn(midair, [process.execPath, file], { cwd: dir, env: { ...process.env, PORT: port } }); for (const s of [p.stdout, p.stderr]) s.on('data', (d) => said += d);
  try {
    for (const [v, [hosts, ...who]] of versions.entries()) {
      if (v) { const had = said.length; fs.writeFileSync(file, app(v, hosts)); for (let i = 0; !/updated in/.test(said.slice(had)); i++) { if (i > 4000 || /did not work/.test(said.slice(had))) throw new Error(`version ${v} never came`); await wait(5); } } else { const h = who[0] === 'yes' ? '127.0.0.1' : '::1'; for (let i = 0; ; i++) { if (i > 400) throw new Error('it never opened'); const g = await ask(h, port); if (g !== 'nobody') { n++; break; } await wait(25); } }
      for (const [i, h] of ['127.0.0.1', '::1', out].entries()) { if (!h || h === '::1' && !six) continue; const g = await ask(h, port), w = who[i] === 'yes' ? `${v} ${++n}` : 'nobody'; if (g !== w) throw new Error(`version ${v}, at ${JSON.stringify(hosts)}, asked through ${i === 2 ? 'the network' : h}: ${g} instead of ${w}`); }
    }
    console.log(`${name}: ${versions.length} versions let in who they are for, and nobody else`);
  } catch (e) { bad++; console.log(`${name}: ${e.message}\n${said.slice(-1500)}`); } finally { p.kill('SIGKILL'); await wait(300); }
}
fs.rmSync(dir, { recursive: true, force: true, maxRetries: 9 }); process.exit(bad ? 1 : 0);
