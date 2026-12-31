// Runs a program with and without midair, asks it a few things and shows all that it says: node ask.mjs <command…>
import { spawn } from 'node:child_process'; import path from 'node:path'; const midair = path.join(import.meta.dirname, '../../../rust/target/release/midair'); const wait = (n) => new Promise((r) => setTimeout(r, n));
for (const [name, c] of [['without', process.argv.slice(2)], ['with', [midair, ...process.argv.slice(2)]]]) {
  const p = spawn(c[0], c.slice(1), { env: { ...process.env, PORT: 5566 } }); let said = ''; for (const s of [p.stdout, p.stderr]) s.on('data', (d) => said += d); p.on('exit', (c, s) => said += `\nended with ${c} ${s} (${(c >>> 0).toString(16)})\n`);
  await wait(4000); for (let i = 0; i < 3; i++) { const g = await fetch('http://127.0.0.1:5566/', { signal: AbortSignal.timeout(4000) }).then((r) => r.text(), (e) => `${e.message}: ${e.cause?.message}`); said += `\nanswer: ${g}\n`; }
  await wait(1500); p.kill(); await wait(1000); console.log(`== ${name}\n${said}`);
}
