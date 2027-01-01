# Is told of many files with long names at once, and takes it in small pieces, as programs with little room do. What it takes has to be whole events, every one of them once.
import ctypes, http.server, os, select, struct
c = ctypes.CDLL(None, use_errno=True); os.makedirs('w', exist_ok=True); f = c.inotify_init1(os.O_NONBLOCK); c.inotify_add_watch(f, b'w', 0x1c0); n = 0; LONG = '-' + 'y' * 180
def heard(want):
    got = []
    while len(got) < want and select.select([f], [], [], 3)[0]:
        b = os.read(f, 300); i = 0
        while i < len(b): _, _, _, k = struct.unpack_from('iIII', b, i); got.append(b[i + 16:i + 16 + k].rstrip(b'\0').decode()); i += 16 + k
        if i != len(b): got.append('half an event')
    return got
def round():
    global n
    n += 1; names = [f'{n}-{i}-' + 'x' * (i * 7 % 60) for i in range(40)]
    for x in names: open('w/' + x, 'w').close()
    # A move is two events at once, and with such names they do not fit together into what is read here.
    for x in names: os.rename('w/' + x, 'w/' + x + LONG)
    names += [y for x in names for y in (x, x + LONG)]; got = heard(len(names))
    for x in os.listdir('w'): os.remove('w/' + x)
    return f'{len(got)} heard, ' + ('all of them right' if got == names else f'wrong: {got}')
first = round()
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self): out = f'ONE {first}; {n} {round()}'.encode(); self.send_response(200); self.send_header('content-length', str(len(out))); self.end_headers(); self.wfile.write(out)
http.server.ThreadingHTTPServer(('127.0.0.1', int(os.environ['PORT'])), H).serve_forever()
