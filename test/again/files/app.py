import http.server, json, os, shutil, tempfile
version = 'ONE'; D = os.path.abspath('data'); os.makedirs(D, exist_ok=True); n = 0
def text(p):
    with open(p) as f: return f.read()
def write(p, s, how='w'):
    with open(p, how) as f: f.write(s)
def tree(d): return sorted(({e.name: tree(e.path)} if e.is_dir(follow_symlinks=False) else e.name + ':' + text(e.path) for e in os.scandir(d)), key=json.dumps)
def first(): write(D + '/a.txt', version); write('kept.txt', version, 'a')
def second(): os.makedirs(D + '/one/two'); write(D + '/one/two/x', version + str(n))
def third(): os.rename(D + '/one', D + '/' + version.lower() + "1")
def fourth():
    t = tempfile.mkdtemp(); write(t + '/f', version); shutil.move(t + '/f', D + '/moved'); shutil.rmtree(t); return os.path.exists(t)
def fifth(): write('there/new', version); os.rename('there', 'gone'); return os.path.exists('there')
def sixth(): os.remove('gone/old'); os.symlink('a.txt', D + '/link'); return os.path.realpath(D + '/link')[-10:]
def seventh():
    os.mkdir('w'); os.chdir('w'); write('inner', version); r = os.path.basename(os.getcwd()); os.chdir('..'); return r
def eighth(): shutil.rmtree('w'); os.mkdir('w'); write('w/again', version)
steps = [first, second, third, fourth, fifth, sixth, seventh, eighth]
class H(http.server.BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    def log_message(self, *a): pass
    def do_GET(self):
        global n; n += 1
        try: r = steps[(n - 1) % len(steps)]()
        except OSError as e: r = repr(e)
        b = json.dumps({'version': version, 'n': n, 'r': r, 'all': [x for x in tree('.') if not (isinstance(x, str) and x.startswith(('app', 'out')))]}, separators=(',', ':')).encode()
        self.send_response(200); self.send_header('content-length', str(len(b))); self.end_headers(); self.wfile.write(b)
http.server.ThreadingHTTPServer(('', int(os.environ['PORT'])), H).serve_forever()
