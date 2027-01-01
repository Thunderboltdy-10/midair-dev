const back = midair.connect('background');
const editor = document.querySelector('#editor');
const status = document.querySelector('#status');
const note = { title: 'Untitled', saves: 0, dirty: false };
const waiting = new Map();
let last = 0;
let opened = 0;

function words(text) { return text.split(' ').filter((w) => w.length > 0).length; }
function label(n) { return `Saved ${n} times`; }
function show(text) { status.textContent = text; }

function request(kind, body) {
  const id = ++last;
  return new Promise((resolve, reject) => { waiting.set(id, { resolve, reject }); back.postMessage({ id, kind, body }); });
}
async function save() {
  const text = editor.value;
  show('Saving');
  try {
    const answer = await request('save', { title: note.title, text });
    note.saves = answer.count;
    note.dirty = false;
    show(label(note.saves));
  } catch (e) { show('Could not save'); }
}
function counter() {
  let clicks = 0;
  return () => { clicks += 1; show(`${clicks} clicks`); };
}
back.addEventListener('message', (e) => {
  const w = waiting.get(e.data.id); waiting.delete(e.data.id);
  if (e.data.error) w.reject(new Error(e.data.error)); else w.resolve(e.data.body);
});
editor.addEventListener('input', () => { note.dirty = true; });
window.addEventListener('keydown', (e) => { if (e.ctrlKey && e.key === 's') { e.preventDefault(); save(); } });
document.querySelector('#count').addEventListener('click', counter());
