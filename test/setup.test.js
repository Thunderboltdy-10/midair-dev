// What a developer meets first: setting up, a wrong entry file, and a program with an older midair inside.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { project } from './kit.js';

const bin = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/cli.js');
function init(files) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'midair-set-'));
  try {
    for (const f in files) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), files[f]); }
    const r = spawnSync(process.execPath, [bin, 'init'], { cwd: d, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr);
    return { out: r.stdout, ...JSON.parse(fs.readFileSync(path.join(d, 'midair.json'), 'utf8')) };
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
}
test('init finds the file the program starts with', () => {
  const page = init({ 'app/index.html': '<script type="module" src="/app/start.ts"></script>', 'app/start.ts': '', 'src/main.ts': '' });
  assert.equal(page.entry, 'app/start.ts'); assert.equal(page.host, 'browser'); assert.match(page.out, /\/dist\/start\.js instead of \/app\/start\.ts/);
  const server = init({ 'server/index.ts': '' }); assert.equal(server.entry, 'server/index.ts'); assert.equal(server.host, undefined);
  const named = init({ 'package.json': JSON.stringify({ name: 'x', scripts: { test: 'node tests/a.ts', start: 'node lib/run.ts' } }), 'lib/run.ts': '', 'tests/a.ts': '' }); assert.equal(named.entry, 'lib/run.ts');
  const none = init({}); assert.equal(none.entry, ''); assert.match(none.out, /could not find/);
});
test('an entry file that does not exist is refused', () => {
  const p = project({ 'src/main.ts': 'export function f() { return 1; }\n' });
  try { const f = path.join(p.dir, 'midair.json'), c = JSON.parse(fs.readFileSync(f, 'utf8')); fs.writeFileSync(f, JSON.stringify({ ...c, entry: 'src/nope.ts' })); assert.throws(() => p.release(), /there is no such file/); } finally { p.done?.(); }
});
test('a program with another midair inside: release says it needs a restart, and the program refuses too', async () => {
  const main = (n) => `export function f() { return ${n}; }\n`, p = project({ 'src/main.ts': main(1) });
  try {
    p.release(); const maps = path.join(p.dir, 'releases/maps'), f = path.join(maps, fs.readdirSync(maps)[0]), m = JSON.parse(zlib.gunzipSync(fs.readFileSync(f)));
    const was = m.runtime; assert.ok(was >= 2); m.runtime = was - 1; fs.writeFileSync(f, zlib.gzipSync(JSON.stringify(m)));
    assert.throws(() => p.release({ 'src/main.ts': main(2) }), /another version of midair/);
    const { $r } = await import('../src/runtime/core.js'); await assert.rejects($r.apply({ release: { from: $r.version, to: '9' }, level: was + 1, steps: [] }), /newer midair than the one inside/);
  } finally { p.done?.(); }
});
