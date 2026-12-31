// What a name stands for is said by somebody outside, who may need long for it and say something else each time. The new version is told what the old one was told back then, at once, and later it asks for itself.
import { away } from './away.js'; import { spawn, execFileSync } from 'node:child_process'; import fs from 'node:fs'; import http from 'node:http'; import net from 'node:net'; import os from 'node:os'; import path from 'node:path'; import dgram from 'node:dgram';
const midair = path.join(import.meta.dirname, '../../rust/target/release/midair'), wait = (n) => new Promise((r) => setTimeout(r, n)), free = () => new Promise((r) => { const s = net.createServer().listen(0, () => { const { port } = s.address(); s.close(() => r(port)); }); });
// Stands for the system: each answer takes a while, counts on and is written down.
const slow = `#define _GNU_SOURCE
#include <dlfcn.h>
#include <netdb.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>
#include <arpa/inet.h>
#include <stdlib.h>
static int next(const char *w) { usleep(150000); int s = socket(AF_INET, SOCK_DGRAM, 0), n = 0; struct sockaddr_in t = { AF_INET, htons(atoi(getenv("COUNTS"))) }; t.sin_addr.s_addr = htonl(0x7f000001); connect(s, (void *)&t, sizeof t); send(s, w, 1, 0); recv(s, &n, 4, 0); close(s); return n; }
int getaddrinfo(const char *n, const char *s, const struct addrinfo *h, struct addrinfo **o) { int (*f)() = dlsym(RTLD_NEXT, "getaddrinfo"); if (!n || strncmp(n, "store", 5) && strcmp(n, "old")) return f(n, s, h, o); int k = next("a"); if (!strcmp(n, "store.gone")) return EAI_NONAME; char a[40]; snprintf(a, 40, "10.0.0.%d", k); struct addrinfo g = *h; g.ai_flags &= ~AI_CANONNAME; int r = f(a, s, &g, o); if (!r && h->ai_flags & AI_CANONNAME) (*o)->ai_canonname = strdup("shop.example"); return r; }
int getnameinfo(const struct sockaddr *a, socklen_t n, char *h, socklen_t hl, char *s, socklen_t sl, int k) { int (*f)() = dlsym(RTLD_NEXT, "getnameinfo"); if (k & NI_NUMERICHOST) return f(a, n, h, hl, s, sl, k); snprintf(h, hl, "host%d", next("n")); if (s && sl) snprintf(s, sl, "http"); return 0; }
static char *none[1]; static int host(int k, struct hostent *h, char *b, size_t l, struct hostent **o, int *e) { static struct in_addr a; if (l < 2000) return 34; a.s_addr = htonl(0x0a000100 + k); char **p = (char **)b; p[0] = (char *)&a; p[1] = 0; snprintf(b + 64, 40, "old%d", k); h->h_name = b + 64; h->h_aliases = none; h->h_addrtype = AF_INET; h->h_length = 4; h->h_addr_list = p; *o = h; *e = 0; return 0; }
int gethostbyname_r(const char *n, struct hostent *h, char *b, size_t l, struct hostent **o, int *e) { return host(next("h"), h, b, l, o, e); }
int gethostbyaddr_r(const void *a, socklen_t n, int f, struct hostent *h, char *b, size_t l, struct hostent **o, int *e) { return host(next("r"), h, b, l, o, e); }`;
const app = `import http.server, os, socket
NAME = 'ONE'; did = []
def ask():
    try: socket.getaddrinfo('store.gone', 80)
    except socket.gaierror as e: gone = e.errno
    i = socket.getaddrinfo('store.example', 5432, type=socket.SOCK_STREAM, flags=socket.AI_CANONNAME)
    did.append(repr((gone, i, socket.getnameinfo(('10.1.2.3', 80), 0), socket.gethostbyname_ex('old'), socket.gethostbyaddr('10.9.9.9'))))
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(s):
        if s.path == '/ask': ask()
        b = (NAME + ' ' + ' '.join(did)).encode(); s.send_response(200); s.send_header('content-length', str(len(b))); s.end_headers(); s.wfile.write(b)
    def log_message(s, *_): pass
ask(); http.server.HTTPServer.server_bind = lambda s: s.socket.bind(s.server_address); http.server.HTTPServer(('127.0.0.1', int(os.environ['PORT'])), H).serve_forever()`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'names-')), port = await free(), file = path.join(dir, 'app.py'), lib = path.join(dir, 'slow.so'); fs.writeFileSync(file, app); fs.writeFileSync(path.join(dir, 'slow.c'), slow); execFileSync('cc', ['-shared', '-fPIC', '-w', '-o', lib, path.join(dir, 'slow.c'), '-ldl']); let said = ''; let asked = 0; const counts = dgram.createSocket('udp4', (_, r) => { const b = Buffer.alloc(4); b.writeInt32LE(++asked); counts.send(b, r.port); }); await new Promise((r) => counts.bind(0, '127.0.0.1', r));
const p = spawn(midair, ['python3', 'app.py'], { cwd: dir, env: { ...process.env, PORT: port, LD_PRELOAD: lib, COUNTS: counts.address().port } }); for (const s of [p.stdout, p.stderr]) s.on('data', (d) => said += d);
const get = (at) => new Promise((r, no) => http.get({ port, host: '127.0.0.1', path: at, agent: false }, (s) => { let b = ''; s.on('data', (d) => b += d); s.on('end', () => r(b)); }).on('error', no)); let bad = 0;
try {
  for (let i = 0; ; i++) try { await get('/'); break; } catch (e) { if (i > 800) throw e; await wait(5); }
  await get('/ask'); const was = await get('/ask'), n = asked; if (n !== 18) throw new Error(`the names were asked for ${n} times and not 18`); const change = async (a, b) => { const k = said.length; fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(a, b)); for (let i = 0; !/updated in/.test(said.slice(k)); i++) { if (i > 4000 || /did not work/.test(said.slice(k))) throw new Error('it was not updated'); await wait(5); } };
  await change("'ONE'", "'TWO'"); let now = await get('/'); if (now !== was.replace('ONE', 'TWO')) throw new Error(`it says\n  ${now}\n  instead of\n  ${was}`); if (asked !== n) throw new Error('somebody outside was asked again');
  const then = await get('/ask'); if (asked !== n + 6 || !then.startsWith(now)) throw new Error('the new version does not ask for itself'); await change("'TWO'", "'THREE'"); now = await get('/'); if (now !== then.replace('TWO', 'THREE') || asked !== n + 6) throw new Error(`it says\n  ${now}\n  instead of\n  ${then}`);
  console.log(`names: each version was told what the names stood for back then, and nobody outside was asked twice; ${[...said.matchAll(/updated in (\d+)/g)].map((m) => m[1]).join(' and ')} ms instead of 2700 for the names alone`);
} catch (e) { bad = 1; console.log(`names: ${e.message}\n${said.slice(-900)}`); } finally { p.kill(); await new Promise((r) => p.exitCode !== null || p.signalCode ? r() : p.on('exit', r)); await away(dir); } process.exit(bad);
