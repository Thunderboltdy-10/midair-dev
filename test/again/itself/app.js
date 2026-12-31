// Starts itself again when it is asked to, as servers with a reloader of their own do. What it counted is gone then.
const { spawn } = require('child_process'), http = require('http');
if (process.argv.length === 2) { process.on('SIGTERM', () => process.exit(0)); const go = (times) => spawn(process.execPath, [__filename, String(times)], { stdio: 'inherit' }).on('exit', (code) => code === 3 ? go(times + 1) : process.exit(code ?? 1)); go(0); }
else { const VERSION = 'ONE'; let n = 0; http.createServer((q, s) => { s.setHeader('connection', 'close'); s.end(`${VERSION} ${process.argv[2]} ${++n}`); if (q.url === '/again') setTimeout(() => process.exit(3), 50); }).listen(+process.env.PORT, '127.0.0.1'); }
