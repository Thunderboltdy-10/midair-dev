import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import type { FromBackground, Other, Save } from './messages';
const window: Other<FromBackground, Save> = midair.connect('window');
const home = process.env.NOTES_HOME!;

/** Somebody who wants to know about every save. Where that is stands in a file, or there is nobody. */
let journal: net.Socket | null = null;
let count = 0;

function entry(n: number, title: string, text: string): string { return JSON.stringify({ n, title, length: text.length }); }

async function connect(): Promise<void> {
  const address = JSON.parse(await fs.readFile(path.join(home, 'journal.json'), 'utf8'));
  const socket = net.connect(address.port, address.host);
  socket.on('error', () => {});
  socket.on('connect', () => { journal = socket; window.postMessage({ kind: 'link', up: true }); });
  socket.on('close', () => { journal = null; window.postMessage({ kind: 'link', up: false }); });
}
async function write(m: Save): Promise<number> {
  await fs.writeFile(path.join(home, 'note.txt'), `${m.title}\n\n${m.text}\n`);
  count += 1;
  journal?.write(entry(count, m.title, m.text) + '\n');
  return count;
}
window.addEventListener('message', async ({ data }) => {
  try { window.postMessage({ kind: 'saved', id: data.id, count: await write(data) }); }
  catch (e) { window.postMessage({ kind: 'failed', id: data.id, why: (e as Error).message }); }
});
connect().catch(() => {});
