// A program with the real React in it, and a page to show things in. It is updated while a text is half written and things are open.
import test from 'node:test'; import assert from 'node:assert/strict'; import esbuild from 'esbuild'; import { JSDOM } from 'jsdom';
import { builds } from '../../languages/js/build.js'; import { library } from '../../js/build/library.js'; import { react, again } from '../../js/libraries/react.js'; import { loadCore } from '../../js/load-node.js'; import { readPlan } from '../../js/core.js'; import { Coordinator } from '../../js/coordinator.js';
const core = loadCore(), lib = await library({ names: react, again, from: '.' }), ROLE = 'window';
const agentText = (await esbuild.build({ stdin: { contents: "import { Agent } from './js/agent.js'; globalThis.Agent = Agent;", resolveDir: process.cwd() }, bundle: true, write: false, format: 'iife' })).outputFiles[0].text;
const source = `
import { useState, useEffect, memo } from 'react'; import { createRoot } from 'react-dom/client';
const Row = memo(function Row({ text, onDone }) { const [stars, setStars] = useState(0); return <li><b>{text + ' ' + '*'.repeat(stars)}</b><button onClick={() => setStars(stars + 1)}>Star</button><button onClick={onDone}>Done</button></li>; });
function App() {
  const [items, setItems] = useState([]), [text, setText] = useState(''), [open, setOpen] = useState(false);
  useEffect(() => { document.title = items.length + ' left'; }, [items]);
  const add = (e) => { e.preventDefault(); setItems([...items, text]); setText(''); };
  return <main><h1>{items.length} things to do</h1><form onSubmit={add}><input value={text} onChange={(e) => setText(e.target.value)} /></form>
    <ul>{items.map((x) => <Row key={x} text={x} onDone={() => setItems(items.filter((y) => y !== x))} />)}</ul>{open ? <textarea /> : null}<button id="more" onClick={() => setOpen(!open)}>More</button></main>;
}
createRoot(document.getElementById('root')).render(<App />);
`;
const build = async (text, name) => { const js = (await esbuild.build({ stdin: { contents: text, loader: 'jsx' }, bundle: true, plugins: [lib.plugin], format: 'esm', write: false, jsx: 'automatic', target: 'es2022' })).outputFiles[0].text, b = builds({ app: 'todo', files: [{ role: ROLE, name: 'window.js', text: js, html: '<div id="root"></div>' }], libraries: lib.libraries }), { raw } = b; raw[2] = name; return { name, b, map: core.map(raw), names: new Set(raw[5].map((x) => x[0])), code: b.files[0].bytes }; };
const fromMemory = { name: 'memory', setup(b) { b.onResolve({ filter: /\.js$/ }, (a) => ({ path: a.path.split('/').at(-1), namespace: 'memory' })); b.onLoad({ filter: /.*/, namespace: 'memory' }, (a) => ({ contents: lib.files.find((f) => f.name === 'lib/' + a.path).bytes })); } };

async function open(text) {
  const a = await build(text, 'A'), code = (await esbuild.build({ stdin: { contents: a.code }, bundle: true, plugins: [fromMemory], format: 'iife', write: false })).outputFiles[0].text, errors = [], results = [], patches = new Map(); let running = a, disk;
  const dom = new JSDOM('<div id="root"></div>', { runScripts: 'outside-only', pretendToBeVisual: true }), w = dom.window; w.reportError = (e) => errors.push(e); w.console.error = (...e) => errors.push(e); Object.assign(w, { queueMicrotask, TextEncoder, TextDecoder }); w.eval(agentText);
  const coord = new Coordinator(core.another(), { version: 'A', patience: 300, send: (_, order) => setImmediate(() => agent.order(order)), store: async (v) => { disk = v; return true; }, look: async () => disk, admit: () => {}, result: (r) => results.push(r.result) });
  const agent = new w.Agent(core.another(), { me: 0, version: 'A', patient: false, tell: (r) => setImmediate(() => coord.report(0, r)), load: async (t) => { w.eval(patches.get(t)); }, hold: () => { throw new Error('has to wait'); }, trouble: (t) => errors.push(t) }); agent.install(); w[Symbol.for('midair')] = agent; coord.join(0); w.eval(code);
  const $ = (q) => w.document.querySelector(q), until = async (what, f) => { for (const end = Date.now() + 4000; !f();) { if (Date.now() > end) throw new Error('never: ' + what + ' ' + JSON.stringify({ results, html: $('#root').innerHTML, errors: errors.map(String) })); await new Promise((r) => setTimeout(r, 2)); } };
  const type = (x) => { const i = $('input'); Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype, 'value').set.call(i, i.value + x); i.dispatchEvent(new w.Event('input', { bubbles: true })); };
  await until('the first view', () => $('h1'));
  return { $, w, until, type, errors, agent, click: (e) => e.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true })), send: () => $('form').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true })),
    offer: async (t, name) => { const b = await build(t, name), r = core.plan(running.map, b.map); if (r.reasons) return r.reasons; const p = readPlan(r.plan); patches.set(name, b.b.step(p, { names: running.names, files: [{ role: ROLE, bytes: () => running.code }] })[0].bytes); running = b; coord.offer(name, p.waits); const n = results.length; await until('the update', () => results.slice(n).includes('complete')); return null; }, close: () => { coord.stop(); w.close(); } };
}

test('everything stays where it is, and the new words are there at once', async () => {
  const app = await open(source), { $, until } = app; try {
    app.type('tea'); app.send(); await until('a row', () => $('li')); app.click($('li button')); await until('a star', () => $('b').textContent === 'tea *'); app.click($('#more')); await until('a field', () => $('textarea')); $('textarea').value = 'half a'; app.type('sug');
    const was = [$('input'), $('li'), $('textarea'), $('#more')], i = $('input'); i.focus(); i.setSelectionRange(1, 2);
    const B = source.replace('things to do', 'tasks left').replace('>Star<', ' title="More"><>Like</><').replace("'*'.repeat(stars)", "'♥'.repeat(stars)").replace("' left'", "' tasks'").replace('<main>', '<main className="new">');
    assert.equal(await app.offer(B, 'B'), null); await until('the new words, and nobody has touched anything', () => $('h1').textContent === '1 tasks left' && $('li button').textContent === 'Like' && $('main').className === 'new');
    assert.deepEqual([$('input'), $('li'), $('textarea'), $('#more')].map((x, n) => x === was[n]), [true, true, true, true], 'something was made anew'); assert.equal(i.value, 'sug'); assert.equal($('textarea').value, 'half a'); assert.equal(app.w.document.activeElement, i); assert.deepEqual([i.selectionStart, i.selectionEnd], [1, 2]);
    app.type('ar'); app.send(); await until('two rows', () => app.w.document.querySelectorAll('li').length === 2); assert.equal($('b').textContent, 'tea ♥'); app.click($('li button')); await until('two hearts', () => $('b').textContent === 'tea ♥♥'); await until('the title', () => app.w.document.title === '2 tasks');
    assert.deepEqual(app.errors, []); assert.deepEqual([...app.agent.strange], []);
  } finally { app.close(); }
});
test('a part is shown anew although nothing above it has changed', async () => {
  const text = source.replace('createRoot(document.getElementById(\'root\')).render(<App />);', "function Frame({ children }) { const [n] = useState(0); return <section>{children}</section>; }\nconst Plain = memo(function Plain() { return <p>first words</p>; });\nconst inside = <Frame><App /><Plain /></Frame>;\nfunction Top() { return inside; }\ncreateRoot(document.getElementById('root')).render(<Top />);"); assert.notEqual(text, source);
  const app = await open(text), { $, until } = app; try { app.type('tea'); assert.equal(await app.offer(text.replace('first words', 'other words').replace('things to do', 'tasks left'), 'B'), null); await until('the new words', () => $('p').textContent === 'other words' && $('h1').textContent === '0 tasks left'); assert.equal($('input').value, 'tea'); assert.deepEqual(app.errors, []); } finally { app.close(); }
});
test('twenty versions in a row, with something written in each', async () => {
  const app = await open(source), { $, until } = app; try {
    for (let v = 1; v <= 20; v++) { assert.equal(await app.offer(source.replace('things to do', 'in version ' + v), 'V' + v), null); app.type('x' + v); app.send(); await until('a row', () => $('h1').textContent === `${v} in version ${v}`); } assert.deepEqual(app.errors, []);
  } finally { app.close(); }
});
test('another place to begin is refused, and nothing happens', async () => { const app = await open(source); try { assert.ok(Array.isArray(await app.offer(source.replace('setStars] = useState(0)', 'setStars] = useState(1)'), 'B'))); } finally { app.close(); } });
