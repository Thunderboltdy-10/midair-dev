// The fixed part of a desktop application. It shows the window, runs the background, hands out only files that were looked at, and lets the core decide when
// a new version takes the place of the one that runs. It contains nothing of the application, and no update changes it.
import { app, BrowserWindow, ipcMain, MessageChannelMain, net, protocol, utilityProcess } from 'electron';
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { Core } from '../core.js'; import { Coordinator } from '../coordinator.js'; import { Store, RecoveryNeeded } from '../store.js'; import { Updater } from '../updater.js'; import { controlServer } from '../node/control-server.js'; import { examineElsewhere } from '../node/examine-elsewhere.js';
const here = path.dirname(fileURLToPath(import.meta.url)), TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2' };
const CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

/** @param {{url: string, channel?: string, window?: any, every?: number, page?: string, env?: Record<string, string>}} o `url` is where releases are, `every` how often to look, in milliseconds. */
export function midair(o) {
  if (!app.requestSingleInstanceLock()) { app.quit(); return; }
  protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
  const dir = path.join(app.getPath('userData'), 'midair'), first = path.join(here, 'first'), wasm = fs.readFileSync(path.join(here, 'midair.wasm')), core = new Core(new WebAssembly.Module(wasm)), store = new Store(core, dir, first), platform = `${process.platform}-${process.arch}`;
  const note = (what) => { const f = path.join(dir, 'log'); try { if (fs.existsSync(f) && fs.statSync(f).size > 1e5) fs.renameSync(f, f + '.old'); fs.appendFileSync(f, JSON.stringify({ at: new Date().toISOString(), ...what }) + '\n'); } catch {} }; // results and names of parts, and nothing of what anybody does
  let running, coord, win = null, back = null, control, ids = 0, next = null; const members = new Map(), fileOf = (r, role) => r.files.find((f) => f.role === role && f.name.endsWith('.js')), patchOf = (version, role) => { if (next?.record.build !== version) return null; return next.patches.find((p) => p.role === role); };
  const member = (role, send) => { const m = { id: ids++, role, send, sent: [], number: 0, admit: null, wanting: null }; members.set(m.id, m); m.say = (x) => { m.sent.push([++m.number, x]); if (m.sent.length > 64) m.sent.shift(); if (m.wanting) { const w = m.wanting; m.wanting = null; w([m.number, x]); } m.send(m.number, x); }; return m; };
  const hears = (m, [what, x]) => { if (!members.has(m.id)) return; if (what === 'report') coord.report(m.id, x); else if (what === 'trouble') note({ result: 'trouble', role: m.role, why: String(x).slice(0, 300) }); else if (what === 'patch') { const p = patchOf(x, m.role); if (p) m.say(['patch', x, m.role === 'window' ? p.digest : store.get(p).toString('utf8')]); } };
  const join = (m) => new Promise((ok) => { m.admit = ok; coord.join(m.id); }), lose = (m) => { if (m && members.delete(m.id)) coord.leave(m.id); };
  const link = () => { if (!win?.member?.linked || !back?.member) return; const { port1, port2 } = new MessageChannelMain(), w = win.member, b = back.member; if (w.to === b.id) return; w.to = b.id; win.webContents.postMessage('midair-port', ['background', b.id], [port1]); back.postMessage(['window', w.id], [port2]); };
  const background = async () => { const file = fileOf(running, 'background'); if (!file) return; const child = back = utilityProcess.fork(path.join(here, 'background.js'), [], { serviceName: app.getName(), stdio: 'inherit', env: { ...process.env, ...o.env } }); let m;
    child.once('exit', (code) => { lose(m); if (back === child) { back = null; if (!app.quitting) { note({ result: 'background lost', code }); setTimeout(background, 500); } } });
    const token = control.expect((send) => { m.send = (_, x) => send(x); for (const [, x] of m.sent.splice(0)) send(x); return (x) => { if (x[0] === 'started') { child.member = m; link(); } else hears(m, x); }; });
    m = member('background', () => {}); const version = await join(m); child.postMessage({ me: m.id, version, address: control.address, token, worker: path.join(here, 'control-worker.js'), wasm, code: store.get(fileOf(store.record(version), 'background')).toString('utf8') }); };
  const serve = (request) => {
    const u = new URL(request.url), name = decodeURIComponent(u.pathname).slice(1) || (o.page ?? 'index.html'), say = (b, type) => new Response(b, { headers: { 'content-type': type, 'content-security-policy': CSP, 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' } });
    try { if (u.host !== 'main') throw 0; if (name === '.midair/core.wasm') return say(wasm, 'application/wasm'); if (name === '.midair/page.js') return say(fs.readFileSync(path.join(here, 'page.js')), TYPES['.js']);
      const d = name.match(/^\.midair\/([0-9a-f]{64})\.js$/)?.[1]; if (d) { const f = [fileOf(running, 'window'), ...next ? [patchOf(next.record.build, 'window'), fileOf(next.record, 'window')] : []].find((x) => x?.digest === d); if (f) return say(store.get(f), TYPES['.js']); throw 0; }
      const f = running.files.find((x) => x.role === 'window' && x.name === name); if (!f) throw 0; if (f === fileOf(running, 'window')) return say("import '/.midair/page.js';", TYPES['.js']); return say(store.get(f), TYPES[path.extname(name)] ?? 'application/octet-stream'); } catch { return new Response('', { status: 404 }); }
  };
  const open = () => {
    const w = win = new BrowserWindow({ ...o.window, webPreferences: { preload: path.join(here, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true } }); w.member = null;
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); w.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://main/')) e.preventDefault(); }); const gone = () => { lose(w.member); w.member = null; };
    w.webContents.on('render-process-gone', gone); w.webContents.on('did-start-navigation', (e) => { if (e.isMainFrame && !e.isSameDocument) gone(); }); w.once('closed', () => { gone(); if (win === w) win = null; }); w.loadURL('app://main/');
  };
  const mine = (e) => win && e.sender === win.webContents && e.senderFrame === win.webContents.mainFrame && e.senderFrame.url.startsWith('app://main/');
  ipcMain.handle('midair-hello', async (e) => { if (!mine(e)) throw new Error('no'); const w = win, m = w.member = member('window', (n, x) => w.webContents.send('midair', n, x)), version = await join(m); return { me: m.id, version, code: fileOf(store.record(version), 'window').digest }; });
  ipcMain.on('midair-linked', (e) => { if (mine(e) && win.member) { win.member.linked = true; link(); } }); ipcMain.on('midair', (e, x) => { if (mine(e) && win.member) hears(win.member, x); });
  ipcMain.on('midair-wait', (e, n) => { const m = win?.member; if (!mine(e) || !m) { e.returnValue = [n, ['order', []]]; return; } const x = m.sent.find(([k]) => k > n); if (x) e.returnValue = x; else m.wanting = (y) => { e.returnValue = y; }; });

  const look = async (updater) => {
    if (!next) try { const r = await updater.check(running); if (r.result === 'ready') { next = r; note({ result: 'prepared', sequence: r.record.sequence }); coord.offer(r.record.build, r.waits); } else if (r.result === 'no way') { if (r.record.sequence !== look.told) note({ result: 'for the next start', sequence: look.told = r.record.sequence }); store.later(r.record.build); } else if (r.result === 'rejected') note(r); } catch (e) { note({ result: 'no answer', why: String(e.message).slice(0, 200) }); }
    const t = o.every ?? 36e5; setTimeout(() => look(updater), t * (0.75 + Math.random() / 2)).unref?.();
  };
  app.on('before-quit', () => { app.quitting = true; }); app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } }); app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); }); app.on('will-quit', () => control?.close());
  app.whenReady().then(async () => {
    const updater = new Updater({ core, store, dir, root: fs.readFileSync(path.join(first, 'root.json')), url: o.url, channel: o.channel ?? 'stable', platform, fetch: net.fetch.bind(net), examine: examineElsewhere(path.join(here, 'examine-worker.js'), wasm) });
    try { running = store.start(); } catch (e) { note({ result: 'recovery needed', why: String(e.message) }); if (!(e instanceof RecoveryNeeded) && !/missing or was changed/.test(e.message)) throw e; const r = await updater.check(store.shipped).catch(() => null); if (!r?.record) { const { dialog } = await import('electron'); dialog.showErrorBox(app.getName(), 'The installed version is damaged and could not be repaired. Connect to the internet and open the application again, or install it once more.'); app.exit(1); return; } store.decide(r.record.build); store.secure(); running = r.record; }
    coord = new Coordinator(core.another(), { version: running.build, send: (to, order) => members.get(to)?.say(['order', order]), store: async (v) => { store.decide(v); return true; }, look: async () => (store.decided()?.build ?? store.shipped.build), admit: (who, version) => members.get(who)?.admit?.(version),
      result: ({ result, more }) => { note({ result, sequence: next?.record.sequence, more }); if (result === 'active' && next) running = next.record; if (result === 'complete') { next = null; store.secure(); store.clean([running.build]); } } });
    note({ result: 'started', sequence: running.sequence }); control = await controlServer(); protocol.handle('app', serve); background(); open(); app.on('activate', () => { if (!win) open(); }); setTimeout(() => look(updater), Math.min(3000, o.every ?? 3000));
  });
}
