import json, os, threading, time, uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

NAME = "ONE"
PRICE = 5
token = str(uuid.uuid4())
lock = threading.Lock()
state = {"n": 0, "total": 0}
orders = []
seen = {}


class Order:
    def __init__(self, n, price):
        self.n = n
        self.price = price

    def text(self):
        return f"{self.n}:{self.price}"


def discount(n):
    return 1 if n > 3 else 0


def sale(who):
    with lock:
        state["n"] += 1
        price = PRICE - discount(state["n"])
        state["total"] += price
        order = Order(state["n"], price)
        orders.append(order)
        seen[who] = seen.get(who, 0) + 1
        return {"name": NAME, "n": state["n"], "total": state["total"], "token": token, "last": order.text(), "mine": seen[who]}


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        answer = sale(self.headers.get("X-Who", "nobody"))
        if self.path == "/slow":
            time.sleep(0.4)
        body = json.dumps(answer).encode()
        self.send_response(200)
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *a):
        pass


if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", int(os.environ["PORT"])), Handler).serve_forever()
