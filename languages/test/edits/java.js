// What the edits of ../cases.js are in this language.
export const FILE = 'Shop.java';
export const EDITS = {
  'nothing': [],
  'a comment': [ [ '  static synchronized String sale', '  /* sells */ static synchronized String sale' ] ],
  'another text': [ [ 'return n + ":" + price', 'return "no. " + n + " for " + price' ] ],
  'one thing more in the answer': [ [ '\\"last\\":', '\\"currency\\":\\"EUR\\",\\"last\\":' ] ],
  'the mean price in the answer': [ [ '"\\",\\"last\\":', '"\\",\\"mean\\":" + (double) total / n + ",\\"last\\":' ] ],
  'a function more': [ [ '  static synchronized', '  static String label(Order o) { return o.text().toUpperCase(); }\n  static synchronized' ], [ 'order.text()', 'label(order)' ] ],
  'a method more': [ [ '    String text()', '    String full() { return "order " + text(); }\n    String text()' ], [ 'order.text()', 'order.full()' ] ],
  'another way to answer': [ [ '    x.sendResponseHeaders', '    x.getResponseHeaders().add("Content-Type", "application/json");\n    x.sendResponseHeaders' ] ],
  'another number of copies of a text': [ [ 'order.text()', 'order.text() + order.text()' ] ],
  'a local name': [ [ 'byte[] b = ', 'byte[] out = ' ], [ '200, b.length', '200, out.length' ], [ 'write(b)', 'write(out)' ] ],
  'a constant more': [ [ 'static int price = 5;', 'static int price = 5; static String currency = "EUR";' ], [ '"\\",\\"last\\":', '"\\",\\"currency\\":\\"" + currency + "\\",\\"last\\":' ] ],
  'a longer wait': [ [ 'sleep(400)', 'sleep(500)' ] ],
  'a local variable more': [ [ '    orders.add(order);', '    Order latest = order;\n    orders.add(latest);' ] ],
  'another price': [ [ 'price = 5', 'price = 6' ] ],
  'another discount': [ [ 'n > 3', 'n > 2' ] ],
  'something else is counted': [ [ 'n += 1;', 'n += 2;' ] ],
  'the order of two steps': [ [ '    n += 1;\n    int p = price - discount(n);', '    int p = price - discount(n);\n    n += 1;' ] ],
  'only sometimes': [ [ 'orders.add(order);', 'if (p > 4) orders.add(order);' ] ],
  'something more is kept': [ [ 'final int n; final int price;', 'final int n; final int price; boolean paid;' ], [ 'this.price = price;', 'this.price = price; this.paid = true;' ] ],
  'something else in a field': [ [ 'this.price = price;', 'this.price = price + 1;' ] ],
  'a field with another name': [ [ 'final int price;', 'final int cost;' ], [ 'this.price = price', 'this.cost = price' ], [ '":" + price', '":" + cost' ] ],
  'a list that has missed something': [ [ '  static class Order', '  static final List<Integer> last = new ArrayList<>();\n  static class Order' ], [ 'orders.add(order);', 'orders.add(order); last.add(order.n);' ] ],
  'others are counted': [ [ 'seen.put(who, seen.getOrDefault(who, 0)', 'seen.put(who.toLowerCase(), seen.getOrDefault(who, 0)' ] ],
  'something else is passed on': [ [ 'new Order(n, p)', 'new Order(n, price)' ] ],
  'the two are passed on the other way round': [ [ 'new Order(n, p)', 'new Order(p, n)' ] ],
  'in front of others instead of after them': [ [ 'orders.add(order)', 'orders.add(0, order)' ] ],
  'something runs at the start': [ [ '    s.start();', '    System.out.println("hello");\n    s.start();' ] ],
  'what it listens to': [ [ '"127.0.0.1"', '"0.0.0.0"' ] ],
  'what nobody can follow': [ [ '    n += 1;', '    try { Shop.class.getDeclaredField("n").setInt(null, 7); } catch (Exception e) { }\n    n += 1;' ] ],
};
/** Three updates of a server, one after the other. */
export const UPDATES = [
  [ [ 'return n + ":" + price', 'return "no. " + n + " for " + price' ], [ '    String text()', '    String full() { return "order " + text(); }\n    String text()' ], [ '  static synchronized', '  static String label(Order o) { return o.full().toUpperCase(); }\n  static synchronized' ], [ 'order.text() + "\\"', 'label(order) + "\\",\\"currency\\":\\"" + currency + "\\"' ], [ 'static int price = 5;', 'static int price = 5; static String currency = "EUR";' ] ],
  [ [ 'return n + ":" + price', 'return "no. " + n + " for " + price' ], [ '    String text()', '    String full() { return "order " + text(); }\n    String text()' ], [ '  static synchronized', '  static String label(Order o) { return o.full().toUpperCase(); }\n  static synchronized' ], [ 'order.text() + "\\"', 'label(order) + "\\",\\"currency\\":\\"" + currency + "\\"' ], [ 'static int price = 5;', 'static int price = 5; static String currency = "EUR";' ], [ 'return "order " + text(); }', 'return kind() + " " + text(); }\n    private String kind() { return "sale"; }' ], [ 'return o.full().toUpperCase(); }', 'return shout(o.full()); }\n  private static String shout(String s) { return s.toUpperCase() + mark; }' ], [ 'static String currency = "EUR";', `static String currency = "EUR"; private static char mark = '!';` ] ],
  [ [ 'sleep(400)', 'sleep(410)' ] ],
];
