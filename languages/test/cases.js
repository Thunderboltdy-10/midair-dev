// Edits to one small shop, written in several languages, and whether each can go in while the shop is open. Every language has to agree.
const py = (...e) => ({ py: e }), t = (py, java) => ({ py, java });
export const SHOP = { py: 'shop.py', java: 'Shop.java' };
export const CASES = [
  [true, 'nothing', t([], [])],
  [true, 'a comment', t([['def sale(who):', '# sells\ndef sale(who):']], [['  static synchronized String sale', '  /* sells */ static synchronized String sale']])],
  [true, 'another text', t([['{self.n}:{self.price}', 'no. {self.n} for {self.price}']], [['return n + ":" + price', 'return "no. " + n + " for " + price']])],
  [true, 'one thing more in the answer', t([['"token": token,', '"token": token, "currency": "EUR",']], [['\\"last\\":', '\\"currency\\":\\"EUR\\",\\"last\\":']])],
  [true, 'the mean price in the answer', t([['"token": token,', '"token": token, "mean": state["total"] / state["n"],']], [['"\\",\\"last\\":', '"\\",\\"mean\\":" + (double) total / n + ",\\"last\\":']])],
  [true, 'a function more', t([['def sale(who):', 'def label(o):\n    return o.text().upper()\n\n\ndef sale(who):'], ['order.text()', 'label(order)']], [['  static synchronized', '  static String label(Order o) { return o.text().toUpperCase(); }\n  static synchronized'], ['order.text()', 'label(order)']])],
  [true, 'a method more', t([['    def text(self):', '    def long(self):\n        return "order " + self.text()\n\n    def text(self):'], ['order.text()', 'order.long()']], [['    String text()', '    String full() { return "order " + text(); }\n    String text()'], ['order.text()', 'order.full()']])],
  [true, 'another way to answer', t([['self.send_response(200)', 'self.send_response(200)\n        self.send_header("Content-Type", "application/json")']], [['    x.sendResponseHeaders', '    x.getResponseHeaders().add("Content-Type", "application/json");\n    x.sendResponseHeaders']])],
  [true, 'another number of copies of a text', t([['"last": order.text()', '"last": order.text() + order.text()']], [['order.text()', 'order.text() + order.text()']])],
  [true, 'a local name', t([['answer = sale(', 'result = sale('], ['json.dumps(answer)', 'json.dumps(result)']], [['byte[] b = ', 'byte[] out = '], ['200, b.length', '200, out.length'], ['write(b)', 'write(out)']])],
  [true, 'a constant more', t([['PRICE = 5', 'PRICE = 5\nCURRENCY = "EUR"'], ['"token": token,', '"token": token, "currency": CURRENCY,']], [['static int price = 5;', 'static int price = 5; static String currency = "EUR";'], ['"\\",\\"last\\":', '"\\",\\"currency\\":\\"" + currency + "\\",\\"last\\":']])],
  [true, 'a longer wait', t([['time.sleep(0.4)', 'time.sleep(0.5)']], [['sleep(400)', 'sleep(500)']])],
  [true, 'a local variable more', t([['        orders.append(order)', '        latest = order\n        orders.append(latest)']], [['    orders.add(order);', '    Order latest = order;\n    orders.add(latest);']])],
  [false, 'another price', t([['PRICE = 5', 'PRICE = 6']], [['price = 5', 'price = 6']])],
  [false, 'another discount', t([['n > 3', 'n > 2']], [['n > 3', 'n > 2']])],
  [false, 'something else is counted', t([['state["n"] += 1', 'state["n"] += 2']], [['n += 1;', 'n += 2;']])],
  [false, 'the order of two steps', t([['        state["n"] += 1\n        price = PRICE - discount(state["n"])', '        price = PRICE - discount(state["n"])\n        state["n"] += 1']], [['    n += 1;\n    int p = price - discount(n);', '    int p = price - discount(n);\n    n += 1;']])],
  [false, 'only sometimes', t([['        orders.append(order)', '        if price > 4:\n            orders.append(order)']], [['orders.add(order);', 'if (p > 4) orders.add(order);']])],
  [false, 'something more is kept', t([['        self.price = price', '        self.price = price\n        self.paid = False']], [['final int n; final int price;', 'final int n; final int price; boolean paid;'], ['this.price = price;', 'this.price = price; this.paid = true;']])],
  [false, 'something else in a field', t([['self.price = price', 'self.price = str(price)']], [['this.price = price;', 'this.price = price + 1;']])],
  [false, 'a field with another name', t([['self.price = price', 'self.cost = price'], ['{self.price}', '{self.cost}']], [['final int price;', 'final int cost;'], ['this.price = price', 'this.cost = price'], ['":" + price', '":" + cost']])],
  [false, 'a list that has missed something', t([['orders = []', 'orders = []\nlast = []'], ['        orders.append(order)', '        orders.append(order)\n        last.append(order.n)']], [['  static class Order', '  static final List<Integer> last = new ArrayList<>();\n  static class Order'], ['orders.add(order);', 'orders.add(order); last.add(order.n);']])],
  [false, 'others are counted', t([['seen[who] = seen.get(who, 0) + 1', 'seen[who.lower()] = seen.get(who.lower(), 0) + 1'], ['"mine": seen[who]', '"mine": seen[who.lower()]']], [['seen.put(who, seen.getOrDefault(who, 0)', 'seen.put(who.toLowerCase(), seen.getOrDefault(who, 0)']])],
  [false, 'something else is passed on', t([['Order(state["n"], price)', 'Order(state["n"], PRICE)']], [['new Order(n, p)', 'new Order(n, price)']])],
  [false, 'the two are passed on the other way round', t([['Order(state["n"], price)', 'Order(price, state["n"])']], [['new Order(n, p)', 'new Order(p, n)']])],
  [false, 'in front of others instead of after them', t([['orders.append(order)', 'orders.insert(0, order)']], [['orders.add(order)', 'orders.add(0, order)']])],
  [false, 'something runs at the start', t([['if __name__', 'print("hello")\nif __name__']], [['    s.start();', '    System.out.println("hello");\n    s.start();']])],
  [false, 'what it listens to', t([['"127.0.0.1"', '"0.0.0.0"']], [['"127.0.0.1"', '"0.0.0.0"']])],
  [false, 'what nobody can follow', t([['def sale(who):', 'def sale(who):\n    exec("state[\'n\'] = 7")']], [['    n += 1;', '    try { Shop.class.getDeclaredField("n").setInt(null, 7); } catch (Exception e) { }\n    n += 1;']])],
];
/** One larger change: another text, a method, a function and a constant more. Then what was new is changed itself, with more that is new. Each answer shows which version gave it. */
export const UPDATE = {
  py: [['{self.n}:{self.price}', 'no. {self.n} for {self.price}'], ['    def text(self):', '    def long(self):\n        return "order " + self.text()\n\n    def text(self):'], ['def sale(who):', 'def label(o):\n    return o.long().upper()\n\n\ndef sale(who):'], ['"last": order.text()', '"last": label(order), "currency": CURRENCY'], ['PRICE = 5', 'PRICE = 5\nCURRENCY = "EUR"']],
  java: [['return n + ":" + price', 'return "no. " + n + " for " + price'], ['    String text()', '    String full() { return "order " + text(); }\n    String text()'], ['  static synchronized', '  static String label(Order o) { return o.full().toUpperCase(); }\n  static synchronized'], ['order.text() + "\\"', 'label(order) + "\\",\\"currency\\":\\"" + currency + "\\"'], ['static int price = 5;', 'static int price = 5; static String currency = "EUR";']],
};
export const MORE = {
  py: [...UPDATE.py, ['return "order " + self.text()', 'return f"{self.kind()} {self.text()}"\n\n    def kind(self):\n        return "sale"'], ['return o.long().upper()', 'return shout(o.long())\n\n\ndef shout(s):\n    return s.upper() + MARK'], ['CURRENCY = "EUR"', 'CURRENCY = "EUR"\nMARK = "!"']],
  java: [...UPDATE.java, ['return "order " + text(); }', 'return kind() + " " + text(); }\n    private String kind() { return "sale"; }'], ['return o.full().toUpperCase(); }', 'return shout(o.full()); }\n  private static String shout(String s) { return s.toUpperCase() + mark; }'], ['static String currency = "EUR";', 'static String currency = "EUR"; private static char mark = \'!\';']],
};
/** Hardly anything, so that it is another build than the first. */
export const AGAIN = { py: [['time.sleep(0.4)', 'time.sleep(0.41)']], java: [['sleep(400)', 'sleep(410)']] };
