# Starts itself again when it is asked to, as servers with a reloader of their own do. What it counted is gone then.
import os, signal, subprocess, sys, threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
if len(sys.argv) == 1:
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0)); times = 0
    while (code := subprocess.run([sys.executable, 'app.py', str(times)]).returncode) == 3: times += 1
    sys.exit(code)
VERSION = 'ONE'; n = 0
class H(BaseHTTPRequestHandler):
    def do_GET(s):
        global n; n += 1; b = f'{VERSION} {sys.argv[1]} {n}'.encode(); s.send_response(200); s.send_header('content-length', str(len(b))); s.end_headers(); s.wfile.write(b); s.wfile.flush()
        if s.path == '/again': threading.Timer(.05, lambda: os._exit(3)).start()
    def log_message(s, *_): pass
class Server(ThreadingHTTPServer):
    def server_bind(s): s.socket.setsockopt(1 if sys.platform != 'darwin' else 0xffff, 2 if sys.platform != 'darwin' else 4, 1); s.socket.bind(s.server_address); s.server_name, s.server_port = s.server_address
Server(('127.0.0.1', int(os.environ['PORT'])), H).serve_forever()
