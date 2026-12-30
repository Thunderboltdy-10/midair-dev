import fs from 'node:fs'; import path from 'node:path'; import { spawn } from 'node:child_process';
import { release, write } from './midair/src/bundlers/index.js'; import { publish } from './midair/src/release.js'; import { browser, sleep } from './page.mjs';
const dir = path.resolve('next1'), port = 4100 + process.pid % 800; for (const d of ['public', 'midair', '.midair']) fs.rmSync(path.join(dir, d), { recursive: true, force: true });
const src = {}; for (const d of ['app', 'components']) for (const f of fs.readdirSync(path.join(dir, d), { recursive: true })) { const p = path.join(dir, d, f); if (fs.statSync(p).isFile()) src[p] = fs.readFileSync(p, 'utf8'); }
fs.writeFileSync(path.join(dir, 'next.config.mjs'), `import { withMidair } from '../midair/src/bundlers/next-config.js';\nexport default withMidair({ turbopack: { root: ${JSON.stringify(dir)} } });\n`);
const cfg = { app: 'x', tsconfig: 'tsconfig.json', releases: 'public/_midair', updates: '/_midair', out: '.midair/out', decisions: 'midair', keyFile: 'k', questions: true, contract: false, pollMs: 300, dir };
const next = path.join(dir, 'node_modules/next/dist/bin/next'); let s, b, log = '';
const serve = async () => { if (s) { s.kill(); await sleep(300); } s = spawn(process.execPath, [next, 'start', '-p', port], { cwd: dir }); s.stdout.on('data', (d) => (log += d)); s.stderr.on('data', (d) => (log += d)); for (let i = 0; i < 200; i++) { try { await fetch(`http://127.0.0.1:${port}/`); return; } catch { await sleep(100); } } throw new Error('no server ' + log); };
const edit = (f, a, z) => { const p = path.join(dir, f), t = fs.readFileSync(p, 'utf8'); if (!t.includes(a)) throw new Error('not there: ' + a); fs.writeFileSync(p, t.replace(a, z)); };
const time = async (name, f) => { const t = Date.now(), r = await f(); console.log(name, Date.now() - t, 'ms'); return r; };
try {
  let r = await time('release 1', () => release(cfg, '1.0.0', { check: false })); publish(cfg, r); await serve();
  b = await browser(path.join(dir, '..', 'profiles', String(process.pid))); const p = await b.page(`http://127.0.0.1:${port}/`); await p.until(`$('c')&&Object.keys($('c')).some(k=>k.startsWith('__reactProps'))`);
  const look = () => p.ev(`return {h1:document.querySelector('h1').textContent,count:$('c')?.textContent,typed:$('i')?.value,focus:document.activeElement?.id,player:$('p').textContent,notes:$('n')?.textContent,version:says.at(-1),path:location.pathname,kept:window.kept}`);
  await p.ev(`window.kept='same page';$('c').click();await 0;$('p').click();$('i').focus();$('i').value='typed'`); await sleep(200); console.log('v1', JSON.stringify(await look()), p.errs.splice(0));
  edit('components/label.ts', 'Count is', 'Total:'); edit('components/counter.tsx', 'set(n + 1)', 'set(n + 10)'); edit('app/page.tsx', 'words one', 'words two'); edit('components/player.tsx', "'Playing'", "'On air'"); edit('components/notes.tsx', '>Add<', '>Add one<');
  r = await time('release 2', () => release(cfg, '2.0.0', { check: false })); if (!r.update) throw new Error(JSON.stringify([r.plan.questions.map((q) => q.ask), r.plan.blockers])); console.log('update', r.update.length, 'bytes'); if (process.argv.includes('-u')) console.log(r.update);
  publish(cfg, r); await serve(); await p.until(`says.some(x=>/updated 2|error|failed/.test(x))`); await sleep(700); console.log('v2', JSON.stringify(await look()), p.errs.splice(0));
  await p.ev(`$('c').click()`); await sleep(150); console.log('click', JSON.stringify(await look()), p.errs.splice(0));
  await p.ev(`$('notes').click()`); await p.until(`$('add')`); await p.ev(`$('add').click()`); await sleep(150); console.log('other page', JSON.stringify(await look()), await p.ev(`return $('add').textContent`), p.errs.splice(0));
  // Harder: new files, new hooks, a new package, new styles, a new page, a list whose rows keep state, and a component that throws nothing away.
  const put = (f, t) => { const p = path.join(dir, f); src[p] ??= null; fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t); };
  put('components/badge.tsx', `'use client';\nimport { useId } from 'react';\nimport { motto } from '@/components/motto';\nimport css from './badge.module.css';\nexport function Badge({ n }: { n: number }) { const id = useId(); return <em id="badge" data-id={id} className={css.red}>{motto(n)}</em>; }`);
  put('components/motto.ts', `export const motto = (n: number) => 'badge ' + n;`); put('components/badge.module.css', `.red { color: rgb(1, 2, 3); }`);
  put('app/fresh/page.tsx', `import { Badge } from '@/components/badge';\nexport default function Page() { return <main><h1>Fresh page</h1><Badge n={7} /></main>; }`);
  edit('components/notes.tsx', `import { useState } from 'react';`, `import { useState, useEffect, useRef } from 'react';\nimport { Badge } from '@/components/badge';`);
  edit('components/notes.tsx', `return <div>`, `const seen = useRef(0); useEffect(() => { seen.current++; document.title = 'notes ' + l.length; }, [l]); return <div><Badge n={l.length} />`);
  edit('components/player.tsx', `return <button`, `const [vol, setVol] = useState(5); return <button data-vol={vol} onDoubleClick={() => setVol(vol + 1)}`);
  edit('app/layout.tsx', `>Notes</Link>`, `>Notes</Link> <Link id="fresh" href="/fresh">Fresh</Link>`);
  r = await time('release 3', () => release(cfg, '3.0.0', { check: false })); if (!r.update) throw new Error(JSON.stringify([r.plan.questions.map((q) => q.ask), r.plan.blockers])); console.log('update', r.update.length, 'bytes');
  publish(cfg, r); await serve(); await p.until(`says.some(x=>/updated 3|error|failed/.test(x))`); await sleep(700); console.log('v3', JSON.stringify(await look()), JSON.stringify(await p.ev(`return [$('badge')?.outerHTML,$('badge')&&getComputedStyle($('badge')).color,document.title,$('fresh')?.href,$('p').dataset.vol]`)), p.errs.splice(0));
  await p.ev(`$('fresh')?.click()`); await p.until(`document.querySelector('h1').textContent==='Fresh page'`); console.log('new page', JSON.stringify(await look()), JSON.stringify(await p.ev(`return [$('badge')?.textContent,getComputedStyle($('badge')).color]`)), p.errs.splice(0));
  console.log('page loads', p.loads.length);
} catch (e) { console.log('FAILED', e.stack, log.slice(-1500)); } finally { b?.close(); s?.kill(); for (const f in src) if (src[f] === null) fs.rmSync(f); else fs.writeFileSync(f, src[f]); fs.rmSync(path.join(dir, 'app/fresh'), { recursive: true, force: true }); process.exit(0); }
