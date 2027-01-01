import type { FromBackground, Other, Save, Saved } from './messages';
const find = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const title = find<HTMLInputElement>('title'), text = find<HTMLTextAreaElement>('text'), status = find('status'), link = find('link');
const background: Other<Save, FromBackground> = midair.connect('background');

interface Waiting { done(m: Saved): void; failed(e: Error): void }
const waiting = new Map<number, Waiting>();
const note = { edits: 0, saves: 0 };
let last = 0;
let up = false;

function describe(saves: number): string { return saves === 1 ? 'Saved once' : `Saved ${saves} times`; }

function send(title: string, text: string): Promise<Saved> {
  const id = ++last;
  return new Promise((done, failed) => { waiting.set(id, { done, failed }); background.postMessage({ kind: 'save', id, title, text }); });
}
function show(message: string): void { status.textContent = message; document.title = `${title.value} · ${up ? '' : 'not connected, '}${message}`; }
async function save(): Promise<void> {
  show('Saving');
  try {
    const answer = await send(title.value, text.value);
    note.saves = answer.count;
    show(describe(answer.count));
  } catch (e) { show(`Not saved: ${(e as Error).message}`); }
}
background.addEventListener('message', ({ data }) => {
  if (data.kind === 'link') { up = data.up; link.textContent = data.up ? 'Connected' : 'Not connected'; return; }
  const w = waiting.get(data.id);
  waiting.delete(data.id);
  if (!w) return;
  if (data.kind === 'saved') w.done(data); else w.failed(new Error(data.why));
});
text.addEventListener('input', () => { note.edits++; });
find('save').addEventListener('click', save);
window.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); save(); } });
