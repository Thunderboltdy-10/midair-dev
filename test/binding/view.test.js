// A program that shows things with React. Each edit changes one place, and it is known whether an update may go in while the program runs: it may when
// everything that React and the program keep would be the same, and it may not as soon as one kept thing would be another.
import test from 'node:test'; import assert from 'node:assert/strict'; import esbuild from 'esbuild';
import { describe } from '../../js/build/map.js'; import { react } from '../../js/libraries/react.js'; import { loadCore } from '../../js/load-node.js';
const core = loadCore(), libraries = new Map(Object.entries(react));
const source = `
import { useState, useReducer, useMemo, useRef, useEffect, useCallback, useContext, createContext, memo, Fragment } from 'react'; import { createRoot } from 'react-dom/client';
const Theme = createContext('light');
const order = (a, b) => a.price - b.price;
function reduce(s, a) { switch (a.type) { case 'add': return { ...s, sum: s.sum + a.price }; case 'clear': return { ...s, sum: 0 }; } return s; }
function Label({ text, strong }) { return <span className={strong ? 'strong' : ''}>{'• ' + text}</span>; }
function Box({ title, children }) { const [open, setOpen] = useState(true); return <section><h2 onClick={() => setOpen(!open)}>{title + ':'}</h2>{open ? <div className="body">{children}</div> : null}</section>; }
const Row = memo(function Row({ item, cents, onPick }) { const [n, setN] = useState(0); const theme = useContext(Theme); return <li className={theme}><Label text="Item" strong={n > 2} />{item.name + ' ' + (cents / 100).toFixed(2)}<button onClick={() => { setN(n + 1); onPick(item.price); }}>Take</button></li>; });
function App() {
  const [items, setItems] = useState([{ name: 'Tea', price: 3 }, { name: 'Cup', price: 8 }]), [name, setName] = useState(''), [count, setCount] = useState(0);
  const [cart, send] = useReducer(reduce, { sum: 0 }), sorted = useMemo(() => [...items].sort(order), [items]), last = useRef(0);
  const pick = useCallback((price) => { send({ type: 'add', price }); setCount((c) => c + 1); last.current = price; console.log('taken'); }, []);
  useEffect(() => { document.title = count + ' taken'; }, [count]);
  const head = <header><h1>The shop</h1><p>{count + ' things'}</p></header>;
  const add = () => { setItems([...items, { name, price: name.length }]); setName(''); };
  return <Theme.Provider value="dark"><main id="shop">{head}
    <input value={name} placeholder="Name" onChange={(e) => setName(e.target.value)} /><button onClick={add} disabled={!name}>Add</button>
    <Box title="Things"><ul>{sorted.map((x) => <Row key={x.name} item={x} cents={x.price * 100} onPick={pick} />)}</ul></Box>
    {count > 0 && <Box title="Cart"><p>Sum: {cart.sum * 2}</p><button onClick={() => send({ type: 'clear' })}>Empty</button></Box>}
    <footer>{last.current > 5 ? 'Expensive' : 'Cheap'}</footer></main></Theme.Provider>;
}
createRoot(document.getElementById('root')).render(<App />);
`;
const build = async (text, name) => core.map(describe([{ role: 'window', text: (await esbuild.build({ stdin: { contents: text, loader: 'jsx' }, bundle: true, external: [...libraries.keys()], format: 'esm', write: false, jsx: 'automatic', target: 'es2022' })).outputFiles[0].text }], { app: 'shop', build: name, libraries }).raw);
const base = build(source, 'A');
const LIVE = {
  'a text': ['The shop', 'Our shop'], 'a text in a part': ['>Take<', '>Buy<'], 'a text that is put together': ["' things'", "' pieces'"], 'a class': ['className="body"', 'className="body wide"'], 'a class that is worked out': ["strong ? 'strong'", "strong ? 'heavy'"],
  'a hint': ['placeholder="Name"', 'placeholder="What is it?"'], 'a text for a part that only shows it': ['text="Item"', 'text="Thing"'], 'a title for a part that adds something to it': ['title="Things"', 'title="All things"'], 'what is added to it': ["title + ':'", "title + ' –'"],
  'what an effect shows': ["count + ' taken'", "'Taken: ' + count"], 'what is written to the console': ["'taken'", "'picked'"], 'how a number is shown': ['toFixed(2)', 'toFixed(1)'], 'a sum that is only shown': ['cart.sum * 2', 'cart.sum * 3'],
  'another plain piece at the end': ['<footer>', '<hr /><footer>'], 'another plain piece in a piece': ['<h1>The shop</h1>', '<h1>The shop</h1><small>new</small>'], 'a plain piece of another kind': ['<h1>The shop</h1>', '<h3>The shop</h3>'], 'a plain piece is gone': ['<p>Sum: {cart.sum * 2}</p>', '{null}'],
  'when a button can be used': ['disabled={!name}', 'disabled={name.length < 2}'], 'when something is only shown': ['last.current > 5', 'last.current > 6'], 'another button': ['>Add</button>', '>Add</button><button onClick={() => console.log(1)}>Help</button>', 'moves what comes after it'],
};
const NOT = {
  'where a number begins': ['setN] = useState(0)', 'setN] = useState(1)'], 'where a text begins': ["setName] = useState('')", "setName] = useState('x')"], 'what a list begins with': ["name: 'Tea', price: 3", "name: 'Tea', price: 300"],
  'how much is counted': ['setN(n + 1)', 'setN(n + 2)'], 'how much is counted, by a function': ['(c) => c + 1', '(c) => c + 2'], 'what a reducer does': ['s.sum + a.price', 's.sum + a.price * 100'], 'what it begins with': ['{ sum: 0 }), sorted', '{ sum: 5 }), sorted'], 'what is sent to it': ["type: 'add', price }", "type: 'add', price: price * 100 }"],
  'the unit that a part is given': ['cents={x.price * 100}', 'cents={x.price * 1000}'], 'the unit that a part is given, and what it makes of it': [['cents={x.price * 100}', 'cents={x.price}'], ['(cents / 100)', '(cents)']], 'the order of a list that is remembered': ['a.price - b.price', 'b.price - a.price'],
  'what is remembered': ['[...items].sort(order)', '[...items]'], 'what a place holds': ['useRef(0)', 'useRef(10)'], 'what is put there': ['last.current = price;', 'last.current = price * 2;'], 'when it is remembered again': ['[items])', '[items, name])'],
  'one more thing that is kept': ["const theme = useContext(Theme);", "const theme = useContext(Theme); const [x] = useState(1);"], 'the order of what is kept': ["[name, setName] = useState(''), [count, setCount] = useState(0)", "[count, setCount] = useState(0), [name, setName] = useState('')"],
  'the surroundings of a part': ['value="dark"', 'value="blue"'], 'what the surroundings are without one': ["createContext('light')", "createContext('dark')"],
  'the key of a row': ['key={x.name}', 'key={x.price}'], 'a piece before something that keeps': ['<main id="shop">{head}', '<main id="shop"><hr />{head}'], 'a field in another piece': ['<input value={name} placeholder="Name" onChange={(e) => setName(e.target.value)} />', '<div><input value={name} placeholder="Name" onChange={(e) => setName(e.target.value)} /></div>'],
  'what is around a part': [['<div className="body">{children}</div>', '<article className="body">{children}</article>']], 'when a part is there': ['count > 0 &&', 'count > 1 &&'], 'when a part shows what is in it': ['open ? <div', '!open ? <div'], 'a field shows something else than what was written': ['value={name}', 'value={name.trim()}'],
  'another kind of field': ['<input value={name}', '<textarea value={name}'], 'a field is gone': ['<input value={name} placeholder="Name" onChange={(e) => setName(e.target.value)} />', '{null}'], 'another part in the same place': ['<Box title="Things">', '<Other title="Things">', 1], 'what is taken out of an event': ['setName(e.target.value)', 'setName(e.target.name)'],
  'what an effect keeps': ["document.title = count + ' taken';", "document.title = count + ' taken'; setName('x');"], 'when an effect runs again': ['}, [count]);', '}, []);'], 'a part that is not remembered any more': ['memo(function Row', '((f) => f)(function Row'],
  'a piece that is made by hand': ['{head}', '{{ ...head }}'], 'what a button does to what is kept': ["send({ type: 'clear' })", "send({ type: 'add', price: 1 })"], 'another button before something that keeps': ['>Add</button>', '>Add</button><button onClick={() => console.log(1)}>Help</button>'],
};
delete LIVE['another button']; // it comes before a part that keeps something, so it is in the other list
const plan = async ([a, b, more]) => { let t = source; for (const [x, y] of Array.isArray(a) ? [a, b].filter(Array.isArray) : [[a, b]]) { assert.ok(t.includes(x), x); t = t.replace(x, () => y); } if (more === 1) t = t.replace('</ul></Box>', '</ul></Other>').replace('function App()', 'function Other({ title, children }) { const [open] = useState(true); return <section><h2>{title}</h2>{open ? <div className="body">{children}</div> : null}</section>; }\nfunction App()'); return core.plan(await base, await build(t, 'B')); };
for (const [name, e] of Object.entries(LIVE)) test(`goes in: ${name}`, async () => { const r = await plan(e); assert.equal(r.reasons, undefined, JSON.stringify(r.reasons?.slice(0, 5))); });
for (const [name, e] of Object.entries(NOT)) test(`has to wait: ${name}`, async () => { const r = await plan(e); assert.ok(r.reasons, 'IT WAS ACCEPTED'); });
