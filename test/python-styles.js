// One small shop, written in the many ways Python is written. «W:x» is stored, «R:x» is used.
export const STYLES = {
  'a dataclass': `from dataclasses import dataclass\n@dataclass\nclass Item:\n    name: str\n    price: float\nitems = []\ndef add(n, p): items.append(Item(n, «W:p»))\ndef show(): return [f"{i.name}: €{«R:i.price»}" for i in items]\n`,
  'a dataclass with names': `from dataclasses import dataclass\n@dataclass\nclass Item:\n    name: str\n    price: float\nitems = {}\ndef add(n, p): items[n] = Item(name=n, price=«W:p»)\ndef show(n): return "€%.2f" % («R:items[n].price»)\n`,
  'a class with common method names': `class Cart:\n    def __init__(self): self.lines = {}\n    def add(self, k, price): self.lines[k] = {'price': price, 'n': 1}\n    def get(self, k): return self.lines[k]['price']\ncart = Cart()\ndef put(k, euros): cart.add(k, «W:euros»)\ndef show(k): return '€' + str(«R:cart.get(k)»)\n`,
  'dict.get': `orders = {}\ndef add(k, p): orders[k] = dict(name=k); orders[k]['price'] = «W:p»\ndef show(k):\n    o = orders.get(k)\n    return '€{}'.format(«R:o.get('price')»)\n`,
  'a running total': `total = 0\ndef pay(p):\n    global total\n    total += «W:p»\ndef show(): return f"€{«R:total»}"\n`,
  'a closure': `def counter():\n    total = 0\n    def pay(p):\n        nonlocal total\n        total += «W:p»\n        return f"€{«R:total»}"\n    return pay\npay = counter()\n`,
  'a property': `class Item:\n    def __init__(self, p): self._price = «W:p»\n    @property\n    def price(self): return self._price\nitems = []\ndef add(p): items.append(Item(p))\ndef show(): return '€' + str(«R:items[0].price»)\n`,
  'async': `import asyncio\nitems = {}\nasync def add(k, p):\n    await asyncio.sleep(0)\n    items[k] = {'price': «W:p»}\nasync def show(k):\n    i = items[k]\n    await asyncio.sleep(0)\n    return f"€{«R:i['price']»}"\n`,
  'two files': { 'model.py': `class Item:\n    def __init__(self, price): self.price = price\nitems = []\n`, 'app.py': `import model\nfrom model import Item\ndef add(p): model.items.append(Item(«W:p»))\ndef show(): return f"€{sum(«R:i.price» for i in model.items)}"\n` },
  'plain lists': `prices = []\ndef add(p): prices.append(«W:p»)\ndef show(): return f"€{«R:sum(prices)»} of €{«R:max(prices)»}"\n`,
  'seconds to milliseconds': `import time\nseen = {}\ndef hit(k): seen[k] = {'at': «W:time.time()»}\ndef ago(k): return f"{int(time.time() - «R:seen[k]['at']»)} s"\n`,
  'an unknown function': `import json\nimport feed\nitems = []\ndef load(): items.append({'price': «W:feed.price()»})\ndef show(): return f"€{«R:items[0]['price']»}"\n`,
  'a limit': `class Item:\n    def __init__(self, p): self.price = «W:p»\nitems = []\ndef add(p): items.append(Item(p))\ndef dear(): return [i for i in items if «R:i.price» > 50]\ndef show(): return f"€{«R:items[0].price»}"\n`,
};
/** A version of it: what is stored becomes W(x), what is used becomes R(x). */
export const at = (t, W, R) => (typeof t === 'string' ? t.replace(/«W:(.*?)»/g, (_, x) => W(x)).replace(/«R:(.*?)»/g, (_, x) => R(x)) : Object.fromEntries(Object.entries(t).map(([f, x]) => [f, at(x, W, R)])));
