// The narrow bridge between the page and the process that decides. It never changes, and can do nothing but this.
const { contextBridge, ipcRenderer } = require('electron');
let last = 0, heard = null; const early = [], take = (n, m) => { if (n <= last) return; last = n; if (heard) heard(m); else early.push(m); };
ipcRenderer.on('midair', (_, n, m) => take(n, m));
ipcRenderer.on('midair-port', (e, [role, to]) => window.postMessage(['midair-port', role, to], location.origin, e.ports));
contextBridge.exposeInMainWorld('midairBridge', { hello: () => ipcRenderer.invoke('midair-hello'), linked: () => ipcRenderer.send('midair-linked'), tell: (m) => ipcRenderer.send('midair', m), on: (f) => { heard = f; for (const m of early.splice(0)) f(m); }, wait: () => { const [n, m] = ipcRenderer.sendSync('midair-wait', last); last = n; return m; } });
