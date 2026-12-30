// A real Chrome, driven without any library.
import fs from 'node:fs'; import { spawn } from 'node:child_process';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function browser(dir) {
  const c = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--disable-gpu', '--no-first-run', '--remote-debugging-port=0', `--user-data-dir=${dir}/profile`, 'about:blank'], { stdio: 'ignore' });
  const pf = dir + '/profile/DevToolsActivePort'; while (!fs.existsSync(pf) || !fs.readFileSync(pf, 'utf8').includes('\n')) await sleep(50);
  const port = fs.readFileSync(pf, 'utf8').split('\n')[0];
  return { close: () => c.kill(), async page(url) {
    const tab = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json(), ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
    let id = 0; const wait = new Map(), errs = [], loads = []; ws.onmessage = (m) => { m = JSON.parse(m.data); if (m.id) wait.get(m.id)(m); else if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text); else if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) errs.push(m.params.args.map((a) => a.value ?? a.description).join(' ')); else if (m.method === 'Network.responseReceived' && m.params.type === 'Document') loads.push(m.params.response.url); };
    const cdp = (method, params = {}) => new Promise((r) => { wait.set(++id, r); ws.send(JSON.stringify({ id, method, params })); }), ev = async (e) => { const r = await cdp('Runtime.evaluate', { expression: `(async()=>{const $=(i)=>document.getElementById(i);${e}})()`, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails.exception?.description)); return r.result.result.value; };
    const until = async (e, s = 20) => { for (let i = 0; i < s * 20; i++) { if (await ev(`return !!(${e})`).catch(() => false)) return; await sleep(50); } throw new Error(`never: ${e}\n${await ev('return document.body.innerText+JSON.stringify(window.says)')}\n${errs}`); };
    await cdp('Runtime.enable'); await cdp('Network.enable'); await cdp('Page.enable'); await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `window.says=[];addEventListener('midair',(e)=>{says.push(e.detail.type+' '+(e.detail.to??'')+(e.detail.error?.stack??''))})` }); await cdp('Page.navigate', { url });
    return { ev, until, errs, loads, close: () => cdp('Page.close') };
  } };
}
