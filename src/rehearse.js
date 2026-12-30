// Dress rehearsal: start the previous release for real, update it live, see that it holds.
import fs from 'node:fs';
import path from 'node:path';
import { fork } from 'node:child_process';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';

export async function rehearse(c, r, { timeoutMs = 60000 } = {}) {
  const o = c.rehearse === true ? {} : c.rehearse ?? {};
  const dir = path.join(c.dir, '.midair', 'rehearsal'); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  const { files } = JSON.parse(gunzipSync(fs.readFileSync(path.join(c.dir, c.releases, 'builds', `${r.from}.json.gz`))));
  for (const [f, t] of Object.entries({ 'package.json': '{"type":"module"}', ...files })) { const p = path.join(dir, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t); }
  fs.writeFileSync(path.join(dir, 'update.mjs'), r.update);
  const child = fork(path.join(dir, [c.entry].flat()[0].replace(/\.[cm]?tsx?$/, '.js')), [], {
    cwd: c.dir, silent: true, env: { ...process.env, PORT: '0', ...o.env, MIDAIR_OFF: '1', MIDAIR_REHEARSAL: JSON.stringify({ update: pathToFileURL(path.join(dir, 'update.mjs')).href, check: o.check ? pathToFileURL(path.resolve(c.dir, o.check)).href : null, settleMs: o.settleMs ?? 500 }) } });
  let log = ''; child.stderr.on('data', (d) => (log += d)); child.stdout.on('data', (d) => (log += d));
  try {
    return await new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error('rehearsal timed out\n' + log.slice(-2000))), timeoutMs);
      child.on('message', (m) => { if (!m?.midair) return; clearTimeout(t); m.error ? rej(new Error(`rehearsal failed: ${m.error}\n${log.slice(-2000)}`)) : res(m.report); });
      child.on('exit', (code) => { clearTimeout(t); rej(new Error(`the program exited (${code}) during rehearsal\n${log.slice(-2000)}`)); });
    });
  } finally { child.removeAllListeners('exit'); child.kill(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); }
}
void fileURLToPath;
