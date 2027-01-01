// The editor as a user has it: installed, opened as usual, with the sandbox on, and typed into through the keyboard of the system. Everything that counts is
// seen from outside: by the server that hears of every save, in the title of the window, in the processes of the system, in the file that was saved.
//   node test/desktop/installed.js <folder to work in> <folder of Electron>
import fs from 'node:fs'; import path from 'node:path'; import net from 'node:net'; import { fileURLToPath } from 'node:url'; import { once } from 'node:events'; import assert from 'node:assert/strict';
import { build } from '../../examples/editor/build.js'; import { sh, sleep, until } from './help.js'; import { ordinary, PORT, same, world } from './world.js';

await main();
async function main() {
  const [,, work, electron] = process.argv, posix = process.platform !== 'win32';
  const COUNT = ['background.ts', 'count += 1;', 'count += 2;'], WORDS = [['window.ts', "return saves === 1 ? 'Saved once' : `Saved ${saves} times`;", "const n = text.value.split(/\\s+/).filter(Boolean).length; return `${n} words, saved ${saves} times`;"], ['background.ts', 'length: text.length', 'length: text.length, words: text.split(/\\s+/).filter(Boolean).length']];
  const { on, p, step, make, server, log, start, tell, offline } = await world({ work, electron, name: 'midair-notes', title: 'Notes', main: fileURLToPath(new URL('../../examples/editor/main.js', import.meta.url)), build }), notes = path.join(on.data, 'notes'); fs.mkdirSync(notes, { recursive: true });
  const heard = []; let links = 0; const journal = net.createServer((s) => { links++; let rest = ''; s.on('data', (b) => { const l = (rest + b).split('\n'); rest = l.pop(); heard.push(...l.map((y) => JSON.parse(y))); }); s.on('error', () => {}); }).listen(0, '127.0.0.1'); await once(journal, 'listening'); fs.writeFileSync(path.join(notes, 'journal.json'), JSON.stringify({ host: '127.0.0.1', port: journal.address().port })); on.own(on.data);
  const title = (end) => until(`the title "Untitled · ${end}"`, async () => (await on.title()).endsWith(' · ' + end)), saved = (n) => until(`save ${n}`, () => heard.length === n), last = () => heard.at(-1);
  await tell(async () => {
    await on.desktop(); await start(); step('open'); await until('the connection', () => links === 1);
    // The background dies, as by a mistake in it or for want of memory. It comes back by itself, the window stays, and updates still go in later.
    const back = (l) => l.find((y) => y.includes('NodeService'))?.trim().split(/\s+/)[0], dead = back(on.processes()); assert.ok(dead, 'there is no background'); process.kill(+dead, 'SIGKILL'); await until('a new background', () => links === 2 && back(on.processes()) !== dead); step('the background was killed, and is there again');
    const before = on.processes(); ordinary(on, before);
    let typed = 'one two three', saves = 1; await on.type(typed); await on.key(on.save); await saved(1); assert.deepEqual(last(), { n: 1, title: 'Untitled', length: 13 }); await title('Saved once'); step('works in its sandbox, with no release server at all');

    // A release that is right, but would make a number that is kept mean something else.
    server.listen(PORT, 'localhost'); const unsafe = await make([COUNT]); assert.equal(unsafe.report[0].reasons[0].why, 4); await until('the refusal', () => log().some((l) => l.result === 'for the next start')); await on.type(' x'); typed += ' x'; await on.key(on.save); saves++; await saved(saves); assert.equal(last().n, 2); await title('Saved 2 times'); step('a release that cannot follow changes nothing');

    // Somebody types all the time and saves now and then. One save takes very long, and the release comes in the middle of it.
    const note = path.join(notes, 'note.txt'); let pipe = null; if (posix) { fs.rmSync(note); sh('mkfifo', '-m', '666', note); }
    let stop = false, word = 100; const person = async () => { while (!stop) { const w = ` w${++word}`; await on.type(w); typed += w; if (pipe === 'held') continue; await on.key(on.save); saves++; } }; if (posix) { pipe = 'held'; await on.key(on.save); saves++; await title('Saving'); } const typing = person();
    const release2 = await make(WORDS); assert.ok(release2.report.find((r) => r.from === 1).waits, JSON.stringify(release2.report)); step('released');
    if (posix) { await until('it gives up for now', () => log().filter((l) => l.result === 'deferred').length >= 2, 30000); assert.equal(heard.length, saves - 1); assert.ok(!log().some((l) => l.result === 'active')); step('a save that takes long: nothing is changed, and typing goes on'); const read = fs.promises.readFile(note, 'utf8'); await saved(saves); assert.ok(!('words' in last()), 'the save ended in another version than it began'); await read; fs.rmSync(note); pipe = null; }
    await until('the update', () => log().some((l) => l.result === 'complete'), 40000); step('updated while somebody types and saves'); const count = saves; await until('saves after it', () => saves > count + 3, 30000); stop = true; await typing; await saved(saves);
    const at = heard.findIndex((h) => 'words' in h); assert.ok(at > 0 && heard.slice(at).every((h) => h.words) && heard.slice(0, at).every((h) => !('words' in h)), 'old and new saves are mixed'); assert.deepEqual(heard.map((h) => h.n), heard.map((_, i) => i + 1), 'a save was lost or done twice'); if (last().length !== typed.length) { const there = fs.readFileSync(note, 'utf8'), gone = typed.split(' ').filter((w) => !there.includes(w)); assert.fail(`a key was lost: ${last().length} of ${typed.length}, without ${gone.join()} of ${typed.split(' ').length} words, in ${JSON.stringify(there)}`); } await title(`${typed.split(' ').length} words, saved ${saves} times`);
    assert.equal(links, 2, 'the connection was made again'); same(on, before); step(`${saves} saves, ${at} before and ${saves - at} after. Every key is there, and the same processes and connection`); await on.shot(p('after.png'));
    await on.key(on.undo); await on.key(on.save); await saved(++saves); assert.ok(last().length < typed.length, 'nothing could be undone'); step('undo still works'); assert.equal(fs.readFileSync(note, 'utf8').length, last().length + 'Untitled\n\n\n'.length); on.intact?.();

    await on.close(); await until('it is closed', () => on.processes().length === 0); await offline(); step('closed'); await start(); await until('the connection', () => links === 3); await on.type('a b c'); await on.key(on.save); await saved(++saves); assert.deepEqual(last(), { n: 1, title: 'Untitled', length: 5, words: 3 }); await title('3 words, saved 1 times'); step('opened again without a network: the new version'); await on.shot(p('again.png'));
  }, () => heard.slice(-5));
}
