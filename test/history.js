// What would have become of every change that a real program ever had? Goes through the history of a program whose page loads plain scripts.
//   node test/history.js <folder of its repository> [page] [--why]
import { execFileSync } from 'node:child_process';
import { programs } from '../languages/js/program.js'; import { link } from '../languages/link.js';
import { loadCore } from '../js/load-node.js';

const [repo, page = 'index.html'] = process.argv.slice(2).filter((a) => a !== '--why'), why = process.argv.includes('--why'), core = loadCore();
const git = (...a) => execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8', maxBuffer: 1e9, stdio: ['ignore', 'pipe', 'ignore'] });
const dir = page.includes('/') ? page.slice(0, page.lastIndexOf('/') + 1) : '';

const at = (commit) => {
  const html = git('show', `${commit}:${page}`).replace(/<!--[\s\S]*?-->/g, '');
  const files = [...html.matchAll(/<script[^>]*src=["']([^"']+)["']/g)].map((m) => m[1]).filter((s) => !/^(https?:)?\/\//.test(s));
  const text = files.map((s) => git('show', `${commit}:${dir}${s}`)).join('\n;\n'), raw = core.ask(10, link(programs([{ role: 'window', text, html }]), { app: 'history', build: commit }))[1];
  return { text, map: core.map(raw) };
};
};

const sum = { 'the same code': 0, live: 0, 'next start': 0, 'could not be read': 0 }; let last = null;
for (const c of git('log', '--reverse', '--first-parent', '--format=%h', '--', '*.js', page).trim().split('\n')) {
  const about = git('log', '-1', '--format=%h %s', c).trim().slice(0, 90); let now;
  try { now = at(c); } catch { sum['could not be read']++; continue; }
  if (last) {
    const r = last.text === now.text ? null : core.plan(last.map, now.map), k = !r ? 'the same code' : r.plan ? 'live' : 'next start'; sum[k]++;
    if (r) {
      console.log(`${k.padEnd(10)}  ${about}`);
      if (why && r.reasons) { const l = new Map(); for (const q of r.reasons) { if (!l.has(q.text)) l.set(q.text, []); l.get(q.text).push(q.part); } for (const [t, p] of l) console.log(`      ${t}: ${[...new Set(p)].slice(0, 4).join(', ')}${p.length > 4 ? `, … (${p.length})` : ''}`); }
    }
  }
  last = now;
}
console.log(sum);
