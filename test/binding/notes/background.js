import fs from 'node:fs/promises';
import net from 'node:net';
const window = midair.connect('window');
const log = net.connect(Number(process.env.NOTES_PORT), '127.0.0.1');
let count = 0;
function line(title, text) { return `saved ${title} ${text.length}\n`; }
const actions = {
  async save({ title, text }) {
    await fs.writeFile(process.env.NOTES_FILE, text);
    count += 1;
    log.write(line(title, text));
    return { count };
  },
};
async function handle(message) {
  try { window.postMessage({ id: message.id, body: await actions[message.kind](message.body) }); }
  catch (e) { window.postMessage({ id: message.id, error: String(e.message) }); }
}
window.addEventListener('message', (e) => { handle(e.data); });
