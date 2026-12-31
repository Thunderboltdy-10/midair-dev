import http.server, json, os, random, socketserver, time, uuid
name, price, token, n, total = 'ONE', 5, str(uuid.uuid4()), 0, 0
class Shop(http.server.BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    def do_GET(self):
        global n, total; n += 1; total += price
        with open('sales.txt', 'a') as f: f.write(f'{price}\n')
        sold = sum(int(l) for l in open('sales.txt'))
        if self.path == '/slow': time.sleep(.4)
        b = json.dumps(dict(name=name, n=n, total=total, sold=sold, token=token, luck=random.random())).encode()
        self.send_response(200); self.send_header('content-length', str(len(b))); self.end_headers(); self.wfile.write(b)
    def log_message(self, *a): pass
class Server(http.server.ThreadingHTTPServer):
    # The usual one looks up its own name first, which takes some systems very long.
    def server_bind(self): socketserver.TCPServer.server_bind(self); self.server_name, self.server_port = 'shop', self.server_address[1]
Server(('', int(os.environ['PORT'])), Shop).serve_forever()
