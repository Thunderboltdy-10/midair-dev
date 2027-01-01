import fs from 'node:fs'; import path from 'node:path'; import { spawn } from 'node:child_process'; import { sh, until } from '../help.js'; import { nsis } from '../../../js/electron/pack.js'; import { lines } from '../../../js/node/lines.js';
// One process that does what hands do. Keys go through the system, to whatever window is in front.
const HANDS = `Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type 'using System; using System.Text; using System.Runtime.InteropServices; public class W { [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n); [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out R r); [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y); [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, uint d, UIntPtr i); public struct R { public int l, t, r, b; } }'
function Win { (Get-Process NAME -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1).MainWindowHandle }
while ($null -ne ($l = [Console]::In.ReadLine())) { $m = ConvertFrom-Json $l; $r = ''; try { switch ($m.do) {
  'type' { foreach ($c in $m.x.ToCharArray()) { [System.Windows.Forms.SendKeys]::SendWait($c); Start-Sleep -Milliseconds 12 } }
  'key' { [System.Windows.Forms.SendKeys]::SendWait($m.x) }
  'title' { $s = New-Object System.Text.StringBuilder 500; $h = Win; if ($h) { [void][W]::GetWindowText($h, $s, 500) }; $r = $s.ToString() }
  'focus' { $h = Win; [void][W]::SetForegroundWindow($h); $q = New-Object W+R; [void][W]::GetWindowRect($h, [ref]$q); [void][W]::SetCursorPos($q.l + 300, $q.t + 250); [W]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero); [W]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero) }
  'shot' { $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i = New-Object System.Drawing.Bitmap $b.Width, $b.Height; [System.Drawing.Graphics]::FromImage($i).CopyFromScreen(0, 0, 0, 0, $i.Size); $i.Save($m.x) }
} } catch { $r = 'ERROR ' + $_ }; [Console]::Out.WriteLine((ConvertTo-Json -Compress @{ n = $m.n; r = [string]$r })) }`;
let hands, n = 0; const open = new Map(), ask = (what, arg) => new Promise((ok, no) => { open.set(++n, (r) => r.startsWith('ERROR') ? no(new Error(r)) : ok(r)); hands.stdin.write(JSON.stringify({ n, do: what, x: arg }) + '\n'); }), ps = (c) => sh('powershell', '-NoProfile', '-Command', c);
export default {
  data: path.join(process.env.APPDATA ?? '', 'Notes'), account: 'the account of the build machine, an installation for this user only',
  install(o) { const f = nsis({ ...o, out: o.out + '.exe' }); fs.rmSync(this.data, { recursive: true, force: true }); sh(f, '/S'); this.name = o.name; this.exe = path.join(process.env.LOCALAPPDATA, 'Programs', o.name, o.name + '.exe'); if (!fs.existsSync(this.exe)) throw new Error('it was not installed'); return f; },
  trust(crt) { sh('certutil', '-addstore', 'Root', crt); }, own() {},
  async desktop() { hands = spawn('powershell', ['-NoProfile', '-Command', HANDS.replaceAll('NAME', this.name)], { stdio: ['pipe', 'pipe', 'inherit'] }); lines(hands.stdout, (m) => { open.get(m.n)?.(m.r); open.delete(m.n); }); await ask('title'); },
  async start(out) { spawn(this.exe, [], { stdio: ['ignore', out, out], detached: true }).unref(); await until('a window', async () => (await ask('title')).includes('Notes'), 30000); }, focus: () => ask('focus'), title: () => ask('title'), type: (s) => ask('type', s), key: (k) => ask('key', k), close: () => ask('key', '%{F4}'), undo: '^z', save: '^s',
  processes() { return ps(`Get-CimInstance Win32_Process -Filter "Name='${this.name}.exe'" | ForEach-Object { "$($_.ProcessId) $($_.CreationDate.Ticks) $($_.CommandLine)" }`).split(/\r?\n/).filter(Boolean).sort(); },
  sandboxed: (l) => l.some((y) => y.includes('--type=renderer')) && !l.some((y) => /no-sandbox/.test(y.replace(/--service-sandbox-type=\S+/, ''))), shot: (f) => ask('shot', f), end() { try { sh('taskkill', '/F', '/IM', this.name + '.exe'); } catch {} hands?.kill(); },
};
