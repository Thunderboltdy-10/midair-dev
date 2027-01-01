import net from 'node:net'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import crypto from 'node:crypto'; import { lines } from './lines.js';
/** Where the processes of this application, and nobody else, can reach the one that decides. */
export async function controlServer() {
  const wanted = new Map(), dir = process.platform === 'win32' ? null : fs.mkdtempSync(path.join(os.tmpdir(), 'midair-')), address = dir ? path.join(dir, 'c') : '\\\\.\\pipe\\midair-' + crypto.randomBytes(16).toString('hex');
  const server = net.createServer((s) => { s.on('error', () => {}); let on = null; lines(s, (m) => { if (on) return on(m); const w = typeof m === 'string' ? wanted.get(m) : null; if (!w) return s.destroy(); wanted.delete(m); on = w((x) => s.write(JSON.stringify(x) + '\n')); }); });
  await new Promise((ok, no) => server.listen(address, ok).on('error', no)); server.unref();
  return { address, /** A word that lets one process in, once. `f` gets the way to send to it, and gives back what hears it. */ expect(f) { const t = crypto.randomBytes(32).toString('hex'); wanted.set(t, f); return t; }, close() { server.close(); if (dir) fs.rmSync(dir, { recursive: true, force: true }); } };
}
