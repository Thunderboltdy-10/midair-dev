// Does everything with files and directories that a program does, and says what it finds.
const fs = require('node:fs'), http = require('node:http'), path = require('node:path'), os = require('node:os');
const version = 'ONE'; const D = path.resolve('data'); fs.mkdirSync(D, { recursive: true }); let n = 0;
const list = (d) => fs.readdirSync(d, { withFileTypes: true }).map((e) => e.isDirectory() ? { [e.name]: list(path.join(d, e.name)) } : e.name + ':' + fs.readFileSync(path.join(d, e.name), 'utf8')).sort((a, b) => JSON.stringify(a) < JSON.stringify(b) ? -1 : 1);
const steps = [
  () => { fs.writeFileSync(D + '/a.txt', version); fs.appendFileSync('kept.txt', version); },
  () => { fs.mkdirSync(D + '/one/two', { recursive: true }); fs.writeFileSync(D + '/one/two/x', version + n); },
  () => { fs.renameSync(D + '/one', D + '/' + version.toLowerCase() + 1); },
  () => { const t = fs.mkdtempSync(path.join(os.tmpdir(), 'again-')); fs.writeFileSync(t + '/f', version); fs.renameSync(t + '/f', D + '/moved'); fs.rmSync(t, { recursive: true }); return fs.existsSync(t); },
  () => { fs.writeFileSync('there/new', version); fs.renameSync('there', 'gone'); return fs.existsSync('there'); },
  () => { fs.rmSync('gone/old'); fs.symlinkSync('a.txt', D + '/link'); return fs.realpathSync(D + '/link').slice(-10); },
  () => { fs.mkdirSync('w'); process.chdir('w'); fs.writeFileSync('inner', version); const r = path.basename(process.cwd()); process.chdir('..'); return r; },
  () => { fs.rmSync('w', { recursive: true }); fs.mkdirSync('w'); fs.writeFileSync('w/again', version); },
];
http.createServer((q, s) => { let r; try { r = steps[n++ % steps.length](); } catch (e) { r = e.code + ' ' + e.path; } const b = JSON.stringify({ version, n, r: r ?? null, all: list('.').filter((x) => !/^app|^out/.test(typeof x === 'string' ? x : '')) }); s.setHeader('content-length', Buffer.byteLength(b)); s.end(b); }).listen(+process.env.PORT);
