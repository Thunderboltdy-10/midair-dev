import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { writeNotice } from '../src/agents.js';

const bin = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/cli.js');
const within = (f) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'midair-ag-')); try { f(d, path.join(d, 'AGENTS.md')); } finally { fs.rmSync(d, { recursive: true, force: true }); } };

test('the notice is added once and leaves the rest of AGENTS.md alone', () => within((d, f) => {
  fs.writeFileSync(f, '# Mine\r\n\r\nKeep this.\r\n');
  assert.equal(writeNotice(d), 'updated'); const one = fs.readFileSync(f, 'utf8');
  assert.ok(one.startsWith('# Mine\r\n\r\nKeep this.\r\n')); assert.doesNotMatch(one, /[^\r]\n/);
  assert.equal(writeNotice(d), 'unchanged'); assert.equal(fs.readFileSync(f, 'utf8'), one);
  fs.writeFileSync(f, one.replace('New meaning, new name', 'old wording') + 'After.\r\n');
  assert.equal(writeNotice(d), 'updated'); assert.equal(fs.readFileSync(f, 'utf8'), one + 'After.\r\n');
}));
test('a notice without its end is reported, not overwritten', () => within((d, f) => {
  fs.writeFileSync(f, '<!-- BEGIN:midair-agent-rules -->\nmy own text\n'); assert.throws(() => writeNotice(d), /without its end/); assert.match(fs.readFileSync(f, 'utf8'), /my own text/);
}));
test('init writes it, and running init again keeps the config and the key', () => within((d, f) => {
  const init = () => spawnSync(process.execPath, [bin, 'init'], { cwd: d, encoding: 'utf8' }), read = () => ['midair.json', 'midair.key'].map((x) => fs.readFileSync(path.join(d, x), 'utf8'));
  assert.equal(init().status, 0); assert.match(fs.readFileSync(f, 'utf8'), /updated while it runs/); const was = read();
  fs.rmSync(f); const r = init(); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /already set up.*created/); assert.deepEqual(read(), was); assert.ok(fs.existsSync(f));
}));
test('Python projects get Python advice', () => within((d, f) => { writeNotice(d, { python: true }); const t = fs.readFileSync(f, 'utf8'); assert.match(t, /price_cents/); assert.doesNotMatch(t, /interface User/); }));
