// What the edits of ../cases.js are in this language.
export const FILE = 'shop.py';
export const EDITS = {
  'nothing': [],
  'a comment': [ [ 'def sale(who):', '# sells\ndef sale(who):' ] ],
  'another text': [ [ '{self.n}:{self.price}', 'no. {self.n} for {self.price}' ] ],
  'one thing more in the answer': [ [ '"token": token,', '"token": token, "currency": "EUR",' ] ],
  'the mean price in the answer': [ [ '"token": token,', '"token": token, "mean": state["total"] / state["n"],' ] ],
  'a function more': [ [ 'def sale(who):', 'def label(o):\n    return o.text().upper()\n\n\ndef sale(who):' ], [ 'order.text()', 'label(order)' ] ],
  'a method more': [ [ '    def text(self):', '    def long(self):\n        return "order " + self.text()\n\n    def text(self):' ], [ 'order.text()', 'order.long()' ] ],
  'another way to answer': [ [ 'self.send_response(200)', 'self.send_response(200)\n        self.send_header("Content-Type", "application/json")' ] ],
  'another number of copies of a text': [ [ '"last": order.text()', '"last": order.text() + order.text()' ] ],
  'a local name': [ [ 'answer = sale(', 'result = sale(' ], [ 'json.dumps(answer)', 'json.dumps(result)' ] ],
  'a constant more': [ [ 'PRICE = 5', 'PRICE = 5\nCURRENCY = "EUR"' ], [ '"token": token,', '"token": token, "currency": CURRENCY,' ] ],
  'a longer wait': [ [ 'time.sleep(0.4)', 'time.sleep(0.5)' ] ],
  'a local variable more': [ [ '        orders.append(order)', '        latest = order\n        orders.append(latest)' ] ],
  'another price': [ [ 'PRICE = 5', 'PRICE = 6' ] ],
  'another discount': [ [ 'n > 3', 'n > 2' ] ],
  'something else is counted': [ [ 'state["n"] += 1', 'state["n"] += 2' ] ],
  'the order of two steps': [ [ '        state["n"] += 1\n        price = PRICE - discount(state["n"])', '        price = PRICE - discount(state["n"])\n        state["n"] += 1' ] ],
  'only sometimes': [ [ '        orders.append(order)', '        if price > 4:\n            orders.append(order)' ] ],
  'something more is kept': [ [ '        self.price = price', '        self.price = price\n        self.paid = False' ] ],
  'something else in a field': [ [ 'self.price = price', 'self.price = str(price)' ] ],
  'a field with another name': [ [ 'self.price = price', 'self.cost = price' ], [ '{self.price}', '{self.cost}' ] ],
  'a list that has missed something': [ [ 'orders = []', 'orders = []\nlast = []' ], [ '        orders.append(order)', '        orders.append(order)\n        last.append(order.n)' ] ],
  'others are counted': [ [ 'seen[who] = seen.get(who, 0) + 1', 'seen[who.lower()] = seen.get(who.lower(), 0) + 1' ], [ '"mine": seen[who]', '"mine": seen[who.lower()]' ] ],
  'something else is passed on': [ [ 'Order(state["n"], price)', 'Order(state["n"], PRICE)' ] ],
  'the two are passed on the other way round': [ [ 'Order(state["n"], price)', 'Order(price, state["n"])' ] ],
  'in front of others instead of after them': [ [ 'orders.append(order)', 'orders.insert(0, order)' ] ],
  'something runs at the start': [ [ 'if __name__', 'print("hello")\nif __name__' ] ],
  'what it listens to': [ [ '"127.0.0.1"', '"0.0.0.0"' ] ],
  'what nobody can follow': [ [ 'def sale(who):', `def sale(who):\n    exec("state['n'] = 7")` ] ],
};
/** Three updates of a server, one after the other. */
export const UPDATES = [
  [ [ '{self.n}:{self.price}', 'no. {self.n} for {self.price}' ], [ '    def text(self):', '    def long(self):\n        return "order " + self.text()\n\n    def text(self):' ], [ 'def sale(who):', 'def label(o):\n    return o.long().upper()\n\n\ndef sale(who):' ], [ '"last": order.text()', '"last": label(order), "currency": CURRENCY' ], [ 'PRICE = 5', 'PRICE = 5\nCURRENCY = "EUR"' ] ],
  [ [ '{self.n}:{self.price}', 'no. {self.n} for {self.price}' ], [ '    def text(self):', '    def long(self):\n        return "order " + self.text()\n\n    def text(self):' ], [ 'def sale(who):', 'def label(o):\n    return o.long().upper()\n\n\ndef sale(who):' ], [ '"last": order.text()', '"last": label(order), "currency": CURRENCY' ], [ 'PRICE = 5', 'PRICE = 5\nCURRENCY = "EUR"' ], [ 'return "order " + self.text()', 'return f"{self.kind()} {self.text()}"\n\n    def kind(self):\n        return "sale"' ], [ 'return o.long().upper()', 'return shout(o.long())\n\n\ndef shout(s):\n    return s.upper() + MARK' ], [ 'CURRENCY = "EUR"', 'CURRENCY = "EUR"\nMARK = "!"' ] ],
  [ [ 'time.sleep(0.4)', 'time.sleep(0.41)' ] ],
];
