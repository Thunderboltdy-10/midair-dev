// What the edits of ../cases.js are in this language.
export const FILE = 'Shop.kt';
export const EDITS = {
  'nothing': [],
  'a comment': [ [ 'fun sale(', '/* sells */ fun sale(' ] ],
  'another text': [ [ '"$n:$price"', '"no. $n for $price"' ] ],
  'one thing more in the answer': [ [ '"last":', '"currency":"EUR","last":' ] ],
  'the mean price in the answer': [ [ '"last":', '"mean":${total.toDouble() / n},"last":' ] ],
  'a function more': [ [ 'fun sale(', 'fun label(o: Order) = o.text().uppercase()\n\nfun sale(' ], [ 'order.text()', 'label(order)' ] ],
  'a method more': [ [ '  fun text()', '  fun full() = "order " + text()\n  fun text()' ], [ 'order.text()', 'order.full()' ] ],
  'another way to answer': [ [ '  x.sendResponseHeaders', '  x.responseHeaders.add("Content-Type", "application/json")\n  x.sendResponseHeaders' ] ],
  'another number of copies of a text': [ [ '${order.text()}', '${order.text()}${order.text()}' ] ],
  'a local name': [ [ 'val b = ', 'val out = ' ], [ '200, b.size', '200, out.size' ], [ 'write(b)', 'write(out)' ] ],
  'a constant more': [ [ 'var price = 5', 'var price = 5\nvar currency = "EUR"' ], [ '"last":', '"currency":"$currency","last":' ] ],
  'a longer wait': [ [ 'sleep(400)', 'sleep(500)' ] ],
  'a local variable more': [ [ '  orders.add(order)', '  val latest = order\n  orders.add(latest)' ] ],
  'another price': [ [ 'price = 5', 'price = 6' ] ],
  'another discount': [ [ 'n > 3', 'n > 2' ] ],
  'something else is counted': [ [ 'n += 1', 'n += 2' ] ],
  'the order of two steps': [ [ '  n += 1\n  val p = price - discount(n)', '  val p = price - discount(n)\n  n += 1' ] ],
  'only sometimes': [ [ 'orders.add(order)', 'if (p > 4) orders.add(order)' ] ],
  'something more is kept': [ [ 'class Order(val n: Int, val price: Int) {', 'class Order(val n: Int, val price: Int) {\n  var paid = true' ] ],
  'something else in a field': [ [ 'Order(val n: Int, val price: Int) {', 'Order(val n: Int, cost: Int) {\n  val price = cost + 1' ] ],
  'a field with another name': [ [ 'val price: Int) {', 'val cost: Int) {' ], [ '$n:$price', '$n:$cost' ] ],
  'a list that has missed something': [ [ 'class Order', 'val last = mutableListOf<Int>()\nclass Order' ], [ 'orders.add(order)', 'orders.add(order); last.add(order.n)' ] ],
  'others are counted': [ [ 'seen[who] = (seen[who] ?: 0)', 'seen[who.lowercase()] = (seen[who] ?: 0)' ] ],
  'something else is passed on': [ [ 'Order(n, p)', 'Order(n, price)' ] ],
  'the two are passed on the other way round': [ [ 'Order(n, p)', 'Order(p, n)' ] ],
  'in front of others instead of after them': [ [ 'orders.add(order)', 'orders.add(0, order)' ] ],
  'something runs at the start': [ [ '  s.start()', '  println("hello")\n  s.start()' ] ],
  'what it listens to': [ [ '"127.0.0.1"', '"0.0.0.0"' ] ],
  'what nobody can follow': [ [ '  n += 1', '  try { Order::class.java.getDeclaredField("n").setInt(null, 7) } catch (e: Exception) { }\n  n += 1' ] ],
};
/** Three updates of a server, one after the other. */
export const UPDATES = [
  [ [ '"$n:$price"', '"no. $n for $price"' ], [ '  fun text()', '  fun full() = "order " + text()\n  fun text()' ], [ 'fun sale(', 'fun label(o: Order) = o.full().uppercase()\n\nfun sale(' ], [ '${order.text()}"', '${label(order)}","currency":"$currency"' ], [ 'var price = 5', 'var price = 5\nvar currency = "EUR"' ] ],
  [ [ '"$n:$price"', '"no. $n for $price"' ], [ '  fun text()', '  fun full() = "order " + text()\n  fun text()' ], [ 'fun sale(', 'fun label(o: Order) = o.full().uppercase()\n\nfun sale(' ], [ '${order.text()}"', '${label(order)}","currency":"$currency"' ], [ 'var price = 5', 'var price = 5\nvar currency = "EUR"' ], [ 'fun full() = "order " + text()', 'fun full() = kind() + " " + text()\n  private fun kind() = "sale"' ], [ '= o.full().uppercase()', '= shout(o.full())\n\nprivate fun shout(s: String) = s.uppercase() + mark' ], [ 'var currency = "EUR"', `var currency = "EUR"\nprivate var mark = '!'` ] ],
  [ [ 'sleep(400)', 'sleep(410)' ] ],
];
