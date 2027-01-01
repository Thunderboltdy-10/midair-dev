// A second application, which others have written, with React: installed, and used through the keyboard of the system while new versions come. What it has is
// seen in the title of its window, and nothing else tells us about it.
//   node test/desktop/todo.js <folder to work in> <folder of Electron> <folder of TodoMVC for React, with its libraries>
import { fileURLToPath } from 'node:url'; import assert from 'node:assert/strict';
import { build } from '../../examples/todo/build.js'; import { sleep, until } from './help.js'; import { ordinary, PORT, same, world } from './world.js';
const [,, work, electron, dir] = process.argv, AT = [380, 190];
// What the new versions do differently: how the list is put into the title, by a function that was not there before, and words and pieces of the page.
const LAST = ['reducer.js', 'export const todoReducer', "export const summary = (l) => `${l.length} things: ${l.map((t) => t.title).join(', ')}`;\n\nexport const todoReducer"], USE = [['app.jsx', 'import { todoReducer }', 'import { summary, todoReducer }'], ['app.jsx', "${todos.map((t) => (t.completed ? '+' : '-') + t.title).join(' ')}", '${summary(todos)}']];
const WORDS = [['header.jsx', '<h1>todos</h1>', '<h1>tasks</h1>'], ['header.jsx', 'What needs to be done?', 'What is next?']], FIRST = [LAST, ...USE, ...WORDS], SECOND = [[LAST[0], LAST[1], LAST[2].replace("', '", "' / '")], ...USE, ...WORDS, ['footer.jsx', '</ul>', '</ul><small>second</small>']];
const { on, p, step, make, server, log, start, tell, offline } = await world({ work, electron, name: 'midair-todo', title: 'Todo', main: fileURLToPath(new URL('../../examples/todo/main.js', import.meta.url)), build: (c) => build(dir, c) });
const items = [], shown = (sep) => `Todo · ${sep === ' ' ? items.map((t) => '-' + t).join(sep) : `${items.length} things: ${items.join(sep)}`}`, title = (what, sep, ms) => until(what, async () => (await on.title()) === shown(sep), ms), add = async (t) => { await on.type(t + '\n'); items.push(t); }, count = (r) => log().filter((l) => l.result === r).length;
await tell(async () => {
  await on.desktop(); await start(AT); await on.shot(p('open.png')); await add('milk'); await add('bread'); await title('two things', ' '); const before = on.processes(); ordinary(on, before); step('open, in its sandbox, with two things in the list');

  // A list that begins differently would leave what is open without a beginning.
  server.listen(PORT, 'localhost'); const unsafe = await make([['item.jsx', 'useState(false)', 'useState(true)']]); assert.ok(unsafe.report[0].reasons); await until('the refusal', () => count('for the next start') === 1); await add('eggs'); await title('three things', ' '); step('a release that cannot follow changes nothing');

  let stop = false; const person = (async () => { for (let n = 1; !stop; n++) { await on.type(`thing${n}`); await on.type('\n'); items.push(`thing${n}`); await sleep(40); } })();
  const first = await make(FIRST); assert.ok(first.report.find((r) => r.from === 1).waits, JSON.stringify(first.report)); await until('the update', () => count('complete') === 1, 40000); const n = items.length; await until('more after it', () => items.length > n + 3, 30000); stop = true; await person;
  await title('everything that was written, in the new way', ', '); step(`updated while somebody types. ${items.length} things, ${n} of them before the end of the update, and none is lost or there twice`);

  // Half a word is written, and nobody touches anything.
  await on.type('half'); await on.shot(p('half.png')); const second = await make(SECOND); assert.ok(second.report.find((r) => r.from === 3).waits, JSON.stringify(second.report)); await until('the second update', () => count('complete') === 2, 40000); await title('the new version, although nobody has touched anything', ' / '); await on.type(' done\n'); items.push('half done'); await title('the word that was begun before', ' / ');
  same(on, before); await on.shot(p('after.png')); step('updated again with half a word written, and the word goes on'); on.intact?.();

  await on.close(); await until('it is closed', () => on.processes().length === 0); await offline(); step('closed'); await start(AT); items.length = 0; await add('new'); await add('list'); await title('the new version without a network', ' / '); await on.shot(p('again.png')); step('opened again without a network: the new version');
}, () => JSON.stringify(items));
