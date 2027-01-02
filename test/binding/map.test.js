// Pairs of versions of a small application with two processes: which may follow while it runs, what has to wait, and why the others may not.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { builds } from '../../languages/js/build.js'; import { loadCore } from '../../js/load-node.js'; import { readPlan } from '../../js/core.js';
const core = loadCore(), dir = new URL('notes/', import.meta.url), A = Object.fromEntries(['window', 'background'].map((r) => [r, fs.readFileSync(new URL(r + '.js', dir), 'utf8')]));
const made = (t, build, app = 'notes') => { const { raw } = builds({ app, files: Object.keys(t).map((role) => ({ role, name: role + '.js', text: t[role], html: '<input id="title"><p></p>' })) }); raw[2] = build; return core.map(raw); }, map = (t, build) => made({ window: t.window, background: t.background }, build);
const a = map(A, 'A');
const change = (...edits) => { const t = { ...A }; for (const [role, from, to] of edits) { assert.ok(t[role].includes(from), from); t[role] = t[role].replace(from, () => to); } return core.plan(a, map(t, 'B')); };
const yes = (name, edits, waits) => test(name, () => { const r = change(...edits); assert.deepEqual(r.reasons, undefined); assert.deepEqual(readPlan(r.plan).waits, waits); });
const no = (name, edits, why) => test(name, () => { const r = change(...edits); assert.ok(r.reasons, 'it was accepted'); assert.ok(r.reasons.some((x) => x.why === why), JSON.stringify(r.reasons)); assert.ok(!r.reasons.some((x) => x.why <= 2), JSON.stringify(r.reasons)); });
const KEY = 'window:~addEventListener+3()', CLICK = 'window:counter.~return()', SAVE = 'background:~addEventListener()';

yes('nothing changed', [], []);
yes('what the window says after a save', [['window', 'Saved ${n} times', '${n} saves']], [KEY]);
yes('both processes at once', [['window', 'Saved ${n} times', '${n} saves'], ['background', '`saved ${title} ${text.length}\\n`', '`stored ${title}, ${text.length} letters\\n`']], [SAVE, KEY]);
yes('only the background', [['background', '${text.length}', '${text.trim().length}']], [SAVE, KEY]);
yes('a function that two beginnings use', [['window', 'status.textContent = text;', 'status.textContent = text.toUpperCase();']], [CLICK, KEY]);
yes('a new function that is called from an old one', [['window', 'function label(n) { return `Saved ${n} times`; }', 'function plural(n) { return n === 1 ? "once" : `${n} times`; }\nfunction label(n) { return "Saved " + plural(n); }']], [KEY]);
yes('a handler that is written in place', [['window', 'show(`${clicks} clicks`)', 'show(`${clicks} times`)']], [CLICK]);
yes('a number that is written in the code', [['window', 'let opened = 0;', 'let opened = 0;\nconst LIMIT = 3;'], ['window', 'w.length > 0', 'w.length > LIMIT']], []);
yes('a message that gets one more part', [['window', '{ title: note.title, text }', '{ title: note.title, text, at: Date.now() }'], ['background', '{ title, text })', '{ title, text, at })'], ['background', 'log.write(line(title, text));', 'log.write(line(title, text) + at);']], [SAVE, KEY]);
yes('something is worked out in what is tried', [['window', '{ return `Saved ${n} times`; }', '{ const l = editor.value.split(/\\s+/).filter(Boolean).length; return `${l} words, saved ${n} times`; }'], ['background', '${text.length}', '${text.split(/\\s+/).filter(Boolean).length}']], [SAVE, KEY]);
no('the unit of a number that is kept', [['background', 'count += 1;', 'count += 1000;'], ['window', 'label(note.saves)', 'label(note.saves / 1000)']], 4);
no('a check before something is kept', [['window', 'note.saves = answer.count;', 'if (answer.count > 1) note.saves = answer.count;']], 4);
no('a check far away from what is kept', [['background', 'async function handle(message) {', 'async function handle(message) {\n  if (!message.body.text) return;']], 4);
no('two steps in another order', [['background', 'await fs.writeFile(process.env.NOTES_FILE, text);\n    count += 1;', 'count += 1;\n    await fs.writeFile(process.env.NOTES_FILE, text);']], 4);
no('something is filled from one more place', [['window', 'note.dirty = true;', 'note.dirty = true; note.saves = 0;']], 4);
no('something is filled from one place less', [['window', 'note.dirty = false;', '']], 4);
no('something new that should know what happened before', [['window', 'let opened = 0;', 'let opened = 0;\nlet typed = 0;'], ['window', 'note.dirty = true;', 'note.dirty = true; typed++;'], ['window', 'label(note.saves)', 'label(note.saves) + typed']], 5);
no('another beginning value', [['window', "title: 'Untitled'", "title: 'New note'"]], 4);
no('one more listener', [['window', 'let opened = 0;', "let opened = 0;\nwindow.addEventListener('blur', () => show('away'));"]], 8);
no('a listener for something else', [['window', "addEventListener('input'", "addEventListener('change'"]], 8);
no('a listener that is not there any more', [['window', "document.querySelector('#count').addEventListener('click', counter());", '']], 8);
no('a held function that needs one more variable', [['window', 'let clicks = 0;', 'let clicks = 0; let since = Date.now();'], ['window', '`${clicks} clicks`', '`${clicks} clicks ${since}`']], 9);
no('what was written on the page is read back', [['window', "note.dirty = true;", "if (status.textContent === 'Saving') return; note.dirty = true;"]], 4);
no('code that is put together while it runs', [['window', 'show(text) {', 'show(text) { eval(text);']], 5);
test('a library that nobody has described may keep anything, so nothing goes in', () => {
  for (const [role, line] of [['window', "import { keep } from '/keep.js'; keep(1);\n"], ['window', 'jQuery(document);\n'], ['background', "import keep from 'keep'; keep(1);\n"]]) { const t = { ...A, [role]: line + A[role] }, b = { ...t, [role]: t[role].replace(...role === 'window' ? ['times', 'x'] : ['saved', 'stored']) }; assert.notEqual(t[role], b[role]); assert.ok(core.plan(map(t, 'A'), map(b, 'B')).reasons, line); }
});
test('the title of the page is not the title of something in a list', () => {
  const text = (way) => `const list = []; document.querySelector('#add').addEventListener('click', () => { list.push({ title: 'x', done: false }); document.title = ${way}; });`, one = (t, build) => made({ window: t }, build, 'x');
  assert.equal(core.plan(one(text("list.map((t) => t.title).join(' ')"), 'A'), one(text("list.length + ': ' + list.map((t) => t.title).join(', ')"), 'B')).reasons, undefined); assert.ok(core.plan(one(text("''"), 'A'), one(text("''").replace("title: 'x'", "title: 'y'"), 'B')).reasons);
});
