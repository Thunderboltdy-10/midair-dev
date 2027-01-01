// What the edits of ../cases.js are in this language.
export const FILE = 'Shop.scala';
export const EDITS = {
  'nothing': [],
  'a comment': [ [ 'def sale(', '/* sells */ def sale(' ] ],
  'another text': [ [ '"$n:$price"', '"no. $n for $price"' ] ],
  'one thing more in the answer': [ [ '"last":', '"currency":"EUR","last":' ] ],
  'the mean price in the answer': [ [ '"last":', '"mean":${total.toDouble / n},"last":' ] ],
  'a function more': [ [ '  def sale(', '  def label(o: Order): String = o.text.toUpperCase\n\n  def sale(' ], [ 'order.text', 'label(order)' ] ],
  'a method more': [ [ '  def text:', '  def full: String = "order " + text\n  def text:' ], [ 'order.text', 'order.full' ] ],
  'another way to answer': [ [ '    x.sendResponseHeaders', '    x.getResponseHeaders.add("Content-Type", "application/json")\n    x.sendResponseHeaders' ] ],
  'another number of copies of a text': [ [ '${order.text}', '${order.text}${order.text}' ] ],
  'a local name': [ [ 'val b = ', 'val out = ' ], [ '200, b.length', '200, out.length' ], [ 'write(b)', 'write(out)' ] ],
  'a constant more': [ [ 'var price = 5', 'var price = 5\n  val currency = "EUR"' ], [ '"last":', '"currency":"$currency","last":' ] ],
  'a longer wait': [ [ 'sleep(400)', 'sleep(500)' ] ],
  'a local variable more': [ [ '    orders += order', '    val latest = order\n    orders += latest' ] ],
  'another price': [ [ 'price = 5', 'price = 6' ] ],
  'another discount': [ [ 'n > 3', 'n > 2' ] ],
  'something else is counted': [ [ 'n += 1', 'n += 2' ] ],
  'the order of two steps': [ [ '    n += 1\n    val p = price - discount(n)', '    val p = price - discount(n)\n    n += 1' ] ],
  'only sometimes': [ [ 'orders += order', 'if (p > 4) orders += order' ] ],
  'something more is kept': [ [ 'class Order(val n: Int, val price: Int) {', 'class Order(val n: Int, val price: Int) {\n  var paid = true' ] ],
  'something else in a field': [ [ 'Order(val n: Int, val price: Int) {', 'Order(val n: Int, cost: Int) {\n  val price = cost + 1' ] ],
  'a field with another name': [ [ 'val price: Int) {', 'val cost: Int) {' ], [ '$n:$price', '$n:$cost' ] ],
  'a list that has missed something': [ [ '  val orders', '  val last = mutable.ArrayBuffer[Int]()\n  val orders' ], [ 'orders += order', 'orders += order; last += order.n' ] ],
  'others are counted': [ [ 'seen(who) = seen', 'seen(who.toLowerCase) = seen' ] ],
  'something else is passed on': [ [ 'Order(n, p)', 'Order(n, price)' ] ],
  'the two are passed on the other way round': [ [ 'Order(n, p)', 'Order(p, n)' ] ],
  'in front of others instead of after them': [ [ 'orders += order', 'orders.prepend(order)' ] ],
  'something runs at the start': [ [ '    s.start()', '    println("hello")\n    s.start()' ] ],
  'what it listens to': [ [ '"127.0.0.1"', '"0.0.0.0"' ] ],
  'what nobody can follow': [ [ '    n += 1', '    try classOf[Order].getDeclaredField("n").setInt(null, 7) catch { case _: Exception => }\n    n += 1' ] ],
};
/** Three updates of a server, one after the other. */
export const UPDATES = [
  [ [ '"$n:$price"', '"no. $n for $price"' ], [ '  def text:', '  def full: String = "order " + text\n  def text:' ], [ '  def sale(', '  def label(o: Order): String = o.full.toUpperCase\n\n  def sale(' ], [ '${order.text}"', '${label(order)}","currency":"$currency"' ], [ 'var price = 5', 'var price = 5\n  val currency = "EUR"' ] ],
  [ [ '"$n:$price"', '"no. $n for $price"' ], [ '  def text:', '  def full: String = "order " + text\n  def text:' ], [ '  def sale(', '  def label(o: Order): String = o.full.toUpperCase\n\n  def sale(' ], [ '${order.text}"', '${label(order)}","currency":"$currency"' ], [ 'var price = 5', 'var price = 5\n  val currency = "EUR"' ], [ 'def full: String = "order " + text', 'def full: String = kind + " " + text\n  private def kind = "sale"' ], [ '= o.full.toUpperCase', '= shout(o.full)\n\n  private def shout(s: String) = s.toUpperCase + mark' ], [ 'val currency = "EUR"', `val currency = "EUR"\n  private val mark = '!'` ] ],
  [ [ 'sleep(400)', 'sleep(410)' ] ],
];
