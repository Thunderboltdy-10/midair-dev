import test from 'node:test';
import assert from 'node:assert/strict';
import { project } from './kit.js';

test('React: state survives an update; a component with different hooks starts fresh', async () => {
  const v = (n) => `import { useState${n > 1 ? ', useRef' : ''} } from 'react';
import { live } from 'midair/react';
import { createRoot } from 'react-dom/client';
function Counter({ by }: { by: number }) { const [n, set] = useState(0); return <button id="c" onClick={() => set(n + by * ${n})}>{${n > 1 ? "'now '" : "''"} + n}</button>; }
function Note() { const [t] = useState('note${n}'); ${n > 1 ? 'const r = useRef(5); return <i id="n">{t + r.current}</i>;' : 'return <i id="n">{t}</i>;'} }
function App() { return <div><Counter by={1} /><Note />${n > 1 ? '<b id="new">new</b>' : ''}</div>; }
export const start = (el: Element) => createRoot(el).render(live(() => <App />));`;
  const p = project({ 'src/main.tsx': v(1), 'src/midair-react.d.ts': `declare module 'midair/react' { export function live(f: () => unknown): any; }` }, { entry: 'src/main.tsx', ts: { jsxImportSource: 'midair/react' } });
  try {
    p.release({}, null, { check: false }); const r = p.release({ 'src/main.tsx': v(2) }, null, { check: false }); assert.ok(r.plan.live);
    const out = await p.run(`async ({ update, say, sleep }) => {
      const { JSDOM } = await import('jsdom'); const d = new JSDOM('<div id=r></div>'); globalThis.window = d.window; globalThis.document = d.window.document;
      const app2 = app; const $ = (i) => document.getElementById(i), until = async (f) => { for (let i = 0; i < 3000 && !f(); i++) await sleep(10); }; app2.start($('r')); await until(() => $('c'));
      const click = async () => { const was = $('c').textContent; $('c').dispatchEvent(new d.window.MouseEvent('click', { bubbles: true })); await until(() => $('c').textContent !== was); };
      await click(); await click(); const el = $('c'); say([el.textContent, $('n').textContent]);
      await update(); await until(() => $('new') && $('n').textContent !== 'note1'); say([$('c').textContent, $('c') === el, $('n').textContent, !!$('new')]); await click(); say($('c').textContent);
    }`);
    assert.deepEqual([...out], [['2', 'note1'], ['now 2', true, 'note25', true], 'now 4']);
    assert.doesNotMatch(out.err, /hook/i);
  } finally { p.done(); }
});
