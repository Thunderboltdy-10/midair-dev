// What keeps a file of a running program from being replaced: prints what midair moved, and what can be done with each file while it runs.
import { spawn, execSync } from 'node:child_process'; import { cpSync, mkdtempSync, openSync, closeSync, readdirSync, renameSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
const d = mkdtempSync(join(tmpdir(), 'locked-')); cpSync(new URL('../more/csharp', import.meta.url), d, { recursive: true }); execSync('dotnet build -v q -o out', { cwd: d });
const p = spawn(join(import.meta.dirname, '../../../rust/target/release/midair.exe'), ['./out/shop'], { cwd: d, env: { ...process.env, PORT: '8123', MIDAIR_VERBOSE: '1' }, stdio: ['pipe', 'inherit', 'inherit'] });
await new Promise(r => setTimeout(r, 5000));
for (const f of readdirSync(join(d, 'out'))) { const q = join(d, 'out', f), l = []; for (const [k, go] of [['write', () => closeSync(openSync(q, 'r+'))], ['rename', () => { renameSync(q, q + '.x'); renameSync(q + '.x', q); }]]) try { go(); l.push(k + ' yes'); } catch (e) { l.push(`${k} ${e.code}`); } console.log(f, l.join(', ')); }
try { console.log(execSync('dotnet build -v m -o out', { cwd: d }).toString().slice(-600)); } catch (e) { console.log('build failed', e.stdout.toString().slice(-600)); } p.kill(); process.exit(0);
