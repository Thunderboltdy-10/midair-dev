// A page that stays open: a list that several people write on, and a line to the server over which everything arrives.
interface Note { id: number; who: string; text: string; at: number }

const form = document.querySelector('form')!, input = form.querySelector('input')!, list = document.querySelector('ul')!, here = document.querySelector('#here')!;
const me = crypto.randomUUID().slice(0, 4);
const notes: Note[] = [];
const count = { sent: 0, seen: 0, typed: 0 };
let since = 0;

function title(n: number) { return `Board (${n})`; }
function line(note: Note) {
  const item = document.createElement('li'), more = document.createElement('small');
  item.textContent = note.text;
  more.textContent = ` by ${note.who}`;
  item.append(more);
  return item;
}
function status() { return `${count.seen} notes, ${count.sent} of them from you. Open for ${since} s.`; }
function show() { here.textContent = status(); document.title = title(notes.length); }

async function send(text: string) {
  const answer = await fetch('/notes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ who: me, text }) });
  if (answer.ok) count.sent++;
  show();
}
form.addEventListener('submit', (e) => { e.preventDefault(); const text = input.value.trim(); input.value = ''; if (text) send(text); });
input.addEventListener('input', () => { count.typed++; });

const events = new EventSource('/events');
events.addEventListener('message', (e) => {
  const note: Note = JSON.parse(e.data);
  notes.push(note);
  count.seen++;
  list.append(line(note));
  show();
});
setInterval(() => { since++; show(); }, 1000);
show();
