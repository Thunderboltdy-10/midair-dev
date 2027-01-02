// Starts a program for Node that is installed, such as a server, and puts new releases in while it runs.
//
//     node server.js midair.json
//
// The file says where things are: { dir, first, url, every, channel }. `dir` belongs to this installation alone, `first` came with the installer, `url` is where releases are.
import fs from 'node:fs'; import path from 'node:path'; import vm from 'node:vm'; import { fileURLToPath, pathToFileURL } from 'node:url';
import { alone } from '../alone.js'; import { Core } from '../core.js'; import { Store } from '../store.js'; import { Updater } from '../updater.js'; import { examineElsewhere } from './examine-elsewhere.js';
const file = path.resolve(process.argv[2]), config = JSON.parse(fs.readFileSync(file, 'utf8')), at = (x) => path.resolve(path.dirname(file), x), dir = at(config.dir), first = at(config.first), here = fileURLToPath(new URL('.', import.meta.url));
const wasm = fs.readFileSync(fs.existsSync(here + 'midair.wasm') ? here + 'midair.wasm' : here + '../../core/out/midair.wasm'), core = new Core(new WebAssembly.Module(wasm)), store = new Store(core, dir, first), every = config.every ?? 36e5;
const note = (what) => { const f = path.join(dir, 'log'); try { if (fs.existsSync(f) && fs.statSync(f).size > 1e5) fs.renameSync(f, f + '.old'); fs.appendFileSync(f, JSON.stringify({ at: Date.now(), ...what }) + '\n'); } catch { /* it goes on without */ } }; // results and names of parts, and nothing of what anybody does
const running = store.start(), updater = new Updater({ core, store, dir, root: fs.readFileSync(path.join(first, 'root.json')), url: config.url, channel: config.channel ?? 'stable', platform: `${process.platform}-${process.arch}`, fetch, examine: examineElsewhere(here + 'examine-worker.js', wasm) });
const program = alone({ core, running, role: 'server', every, rest: 20, note, turn: setImmediate, find: (r) => updater.check(r), decide: (r) => store.decide(r.build), done: (r) => { store.secure(); store.clean([r.build]); }, missed: (r) => store.later(r.build),
  load: async (p) => { new vm.Script(store.get(p).toString('utf8'), { filename: `midair-${p.digest.slice(0, 12)}.js` }).runInThisContext(); } });
// A module has to be a file, and is found where the libraries of the program are.
const code = store.get(running.files.find((f) => f.role === 'server' && f.name.endsWith('.js'))), main = path.join(dir, 'program.mjs'); fs.writeFileSync(main, code); process.argv.splice(1, 2, main);
await import(pathToFileURL(main).href); program.start();
