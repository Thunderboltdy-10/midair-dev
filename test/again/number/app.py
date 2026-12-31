import http.server, os, signal, threading, json
name, hups = 'ONE', 0
def hup(*a):
    global hups; hups += 1
if hasattr(signal, 'SIGHUP'): signal.signal(signal.SIGHUP, hup)
class App(http.server.BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    def do_GET(self):
        if self.path == '/self': os.kill(os.getpid(), signal.SIGHUP)
        me = open(f'/proc/{os.getpid()}/cmdline').read().replace('\0', ' ').strip() if os.path.exists('/proc') else None
        b = json.dumps(dict(name=name, hups=hups, pid=os.getpid(), over=os.getppid(), group=os.getpgid(0) if hasattr(os, 'getpgid') else 0, me=me)).encode()
        self.send_response(200); self.send_header('content-length', str(len(b))); self.end_headers(); self.wfile.write(b)
    def log_message(self, *a): pass
http.server.HTTPServer(('', int(os.environ['PORT'])), App).serve_forever()
