// Two programs that share a contract, released separately and run in every combination.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { project } from './kit.js';

export function pair(files, extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'midair-c-')), file = path.join(dir, 'shop.contract.json'), out = {};
  for (const app in files) out[app] = project({ 'src/main.ts': files[app] }, { app, contract: file, ...extra });
  // A release that is refused does not use up a number.
  for (const app in files) { const go = out[app].release; let n = 0; out[app].release = (ch, dec, o) => { const r = go.call(out[app], ch, dec, { ...o, as: n + 1 }); n++; return r; }; }
  return { ...out, file, history: () => JSON.parse(fs.readFileSync(file, 'utf8')), done() { for (const app in files) out[app].done(); fs.rmSync(dir, { recursive: true, force: true }); } };
}
/** Start a program at release `from`, take it live to `to`, and answer lines sent to it. */
export const at = (p, version, body) => p.run(`async ({ app, update, say, live, $r, sleep }) => { for (let v = 2; v <= ${version}; v++) await update(v); ${body} }`);
