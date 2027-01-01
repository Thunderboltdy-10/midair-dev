// What the edits of ../cases.js are in this language.
export const FILE = 'shop.js';
export const EDITS = {
  'nothing': [],
  'a comment': [['function sale(', '/* sells */ function sale(']],
  'another text': [['`${this.n}:${this.price}`', '`no. ${this.n} for ${this.price}`']],
  'one thing more in the answer': [['token, last', "token, currency: 'EUR', last"]],
  'the mean price in the answer': [['token, last', 'token, mean: total / n, last']],
  'a function more': [['function sale(', 'function label(o) { return o.text().toUpperCase(); }\n\nfunction sale('], ['order.text()', 'label(order)']],
  'a method more': [['  text()', "  full() { return 'order ' + this.text(); }\n  text()"], ['order.text()', 'order.full()']],
  'another way to answer': [["'content-length': b.length", "'content-length': b.length, 'content-type': 'application/json'"]],
  'another number of copies of a text': [['order.text()', 'order.text() + order.text()']],
  'a local name': [['const b = ', 'const out = '], ['length\': b.length', 'length\': out.length'], ['a.end(b)', 'a.end(out)']],
  'a constant more': [['let price = 5;', "let price = 5;\nconst currency = 'EUR';"], ['token, last', 'token, currency, last']],
  'a longer wait': [['pause(400)', 'pause(500)']],
  'a local variable more': [['  orders.push(order);', '  const latest = order;\n  orders.push(latest);']],
  'another price': [['price = 5', 'price = 6']],
  'another discount': [['n > 3', 'n > 2']],
  'something else is counted': [['n += 1', 'n += 2']],
  'the order of two steps': [['  n += 1;\n  const p = price - discount(n);', '  const p = price - discount(n);\n  n += 1;']],
  'only sometimes': [['orders.push(order)', 'if (p > 4) orders.push(order)']],
  'something more is kept': [['this.price = price; }', 'this.price = price; this.paid = true; }']],
  'something else in a field': [['this.price = price;', 'this.price = price + 1;']],
  'a field with another name': [['this.price = price;', 'this.cost = price;'], ['${this.price}', '${this.cost}']],
  'a list that has missed something': [['const orders = [];', 'const orders = [];\nconst last = [];'], ['orders.push(order);', 'orders.push(order); last.push(order.n);']],
  'others are counted': [['seen.set(who,', 'seen.set(who.toLowerCase(),']],
  'something else is passed on': [['new Order(n, p)', 'new Order(n, price)']],
  'the two are passed on the other way round': [['new Order(n, p)', 'new Order(p, n)']],
  'in front of others instead of after them': [['orders.push(order)', 'orders.unshift(order)']],
  'something runs at the start': [['http.createServer(', "console.log('hello');\nhttp.createServer("]],
  'what it listens to': [["'127.0.0.1'", "'0.0.0.0'"]],
  'what nobody can follow': [['  n += 1;', "  new Function('o', 'for (const x of o) x.n = 7')(orders);\n  n += 1;"]],
};
/** Three updates of a server, one after the other. */
const first = [['`${this.n}:${this.price}`', '`no. ${this.n} for ${this.price}`'], ['  text()', "  full() { return 'order ' + this.text(); }\n  text()"], ['function sale(', 'function label(o) { return o.full().toUpperCase(); }\n\nfunction sale('], ['order.text()', 'label(order)'], ['token, last', 'token, currency, last'], ['let price = 5;', "let price = 5;\nconst currency = 'EUR';"]];
export const UPDATES = [first, [...first, ["return 'order ' + this.text()", "return `${this.kind()} ${this.text()}`; }\n  kind() { return 'sale'"], ['return o.full().toUpperCase();', "return shout(o.full()); }\nfunction shout(s) { return s.toUpperCase() + mark;"], ["const currency = 'EUR';", "const currency = 'EUR';\nconst mark = '!';"]], [['pause(400)', 'pause(410)']]];
