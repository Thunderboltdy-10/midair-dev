import http.client, http.server, json, os, socket, threading
name, price, receipts, news = 'ONE', 5, [], ''
bank = http.client.HTTPConnection('127.0.0.1', int(os.environ['BANK'])); lock = threading.Lock()
def listen():
    global news
    s = socket.create_connection(('127.0.0.1', int(os.environ['NEWS'])))
    while b := s.recv(99): news += b.decode()
threading.Thread(target=listen, daemon=True).start()
class Till(http.server.BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    def do_GET(self):
        with lock: bank.request('POST', '/charge', json.dumps({'amount': price})); receipts.append(json.loads(bank.getresponse().read())['receipt'])
        b = json.dumps(dict(name=name, receipts=receipts, news=news)).encode(); self.send_response(200); self.send_header('content-length', str(len(b))); self.end_headers(); self.wfile.write(b)
    def log_message(self, *a): pass
http.server.ThreadingHTTPServer(('', int(os.environ['PORT'])), Till).serve_forever()
