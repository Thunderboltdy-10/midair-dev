import fs from 'node:fs'; import path from 'node:path'; import { spawn, execFileSync } from 'node:child_process'; import { debian } from '../../../js/electron/pack.js'; import { sh, until } from '../help.js';
const USER = 'notes-user', DISPLAY = ':77', home = `/home/${USER}`, env = { ...process.env, DISPLAY }, x = (...a) => execFileSync('xdotool', a, { encoding: 'utf8', env }).trim(), later = (...a) => new Promise((ok, no) => spawn('xdotool', a, { env }).on('exit', (c) => c ? no(new Error('xdotool')) : ok())); let screen, desk, win;
/** Debian and its relatives: a package, an account without rights, a screen without glass. */
export default {
  get data() { return `${home}/.config/${this.title0}`; }, account: 'a standard user',
  install(o) { debian({ ...o, arch: process.arch === 'arm64' ? 'arm64' : 'amd64', out: o.out + '.deb' }); try { sh('userdel', '-r', USER); } catch {} sh('useradd', '-m', USER); sh('dpkg', '-i', o.out + '.deb'); this.name = o.name; this.title0 = o.title; return o.out + '.deb'; },
  trust(crt) { fs.copyFileSync(crt, `${home}/server.crt`); sh('su', '-', USER, '-c', 'mkdir -p .pki/nssdb && certutil -d sql:.pki/nssdb -N --empty-password && certutil -d sql:.pki/nssdb -A -t C,, -n server -i server.crt'); },
  own(dir) { sh('chown', '-R', USER, dir); sh('chown', USER, path.dirname(dir), path.dirname(path.dirname(dir))); },
  async desktop() { screen = spawn('Xvfb', [DISPLAY, '-screen', '0', '1000x700x24', '-nolisten', 'tcp', '-ac'], { stdio: 'ignore' }); await until('a screen', () => fs.existsSync(`/tmp/.X11-unix/X${DISPLAY.slice(1)}`)); desk = spawn('openbox', [], { stdio: 'ignore', env }); },
  async start(out) { spawn('su', ['-', USER, '-c', `unset XDG_CONFIG_HOME; DISPLAY=${DISPLAY} ${this.name}`], { stdio: ['ignore', out, out] }); win = await until('a window', () => x('search', '--onlyvisible', '--name', this.title0).split('\n').at(-1), 45000); },
  /** What its threads wait for, when it does not do what it should. */
  about: () => sh('ps', '-u', USER, '-L', '-o', 'pid=,tid=,stat=,wchan:24=,time=,etime=,comm=,args=').split('\n').map((l) => l.slice(0, 190)).join('\n') + '\n' + sh('uptime'),
  focus([dx, dy] = [300, 250]) { const [, px, py] = x('getwindowgeometry', win).match(/Position: (-?\d+),(-?\d+)/); x('mousemove', String(+px + dx), String(+py + dy), 'click', '1'); },
  title: () => x('getwindowname', win), type: (s) => later('type', '--delay', '15', s), key: (k) => later('key', k), close: () => later('key', 'alt+F4'), undo: 'ctrl+z', save: 'ctrl+s',
  processes() { return sh('ps', '-u', USER, '-o', 'pid=,lstart=,args=').split('\n').map((l) => l.trim()).filter((l) => l.includes(`/${this.name}/${this.name}`)).sort(); },
  sandboxed(l) { const page = l.find((y) => y.includes('--type=renderer')).split(/\s+/)[0]; return /Seccomp:\s+2/.test(fs.readFileSync(`/proc/${page}/status`, 'utf8')); },
  shot: (f) => execFileSync('import', ['-display', DISPLAY, '-window', 'root', f]), end() { try { sh('pkill', '-u', USER); } catch {} desk?.kill(); screen?.kill(); },
};
