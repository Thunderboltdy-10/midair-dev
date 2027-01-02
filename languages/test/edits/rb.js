// What the edits of ../cases.js are in this language.
export const FILE = 'shop.rb';
const LONG = [ [ '"#{@n}:#{@price}"', '"no. #{@n} for #{@price}"' ], [ '  def text\n', '  def long\n    "order " + text\n  end\n\n  def text\n' ], [ 'def sale(who)', 'def label(o)\n  o.long.upcase\nend\n\ndef sale(who)' ], [ 'last: order.text', 'last: label(order), currency: CURRENCY' ], [ 'PRICE = 5', 'PRICE = 5\nCURRENCY = "EUR"' ] ];
export const EDITS = {
  'nothing': [],
  'a comment': [ [ 'def sale(who)', '# sells\ndef sale(who)' ] ],
  'another text': [ [ '"#{@n}:#{@price}"', '"no. #{@n} for #{@price}"' ] ],
  'one thing more in the answer': [ [ 'token: TOKEN,', 'token: TOKEN, currency: "EUR",' ] ],
  'the mean price in the answer': [ [ 'token: TOKEN,', 'token: TOKEN, mean: STATE[:total] / STATE[:n].to_f,' ] ],
  'a function more': [ [ 'def sale(who)', 'def label(o)\n  o.text.upcase\nend\n\ndef sale(who)' ], [ 'order.text', 'label(order)' ] ],
  'a method more': [ [ '  def text\n', '  def long\n    "order " + text\n  end\n\n  def text\n' ], [ 'order.text', 'order.long' ] ],
  'another way to answer': [ [ '200 OK\\r\\n', '200 OK\\r\\nContent-Type: application/json\\r\\n' ] ],
  'another number of copies of a text': [ [ 'last: order.text', 'last: order.text + order.text' ] ],
  'a local name': [ [ 'result = sale(', 'found = sale(' ], [ 'JSON.generate(result)', 'JSON.generate(found)' ] ],
  'a constant more': [ [ 'PRICE = 5', 'PRICE = 5\nCURRENCY = "EUR"' ], [ 'token: TOKEN,', 'token: TOKEN, currency: CURRENCY,' ] ],
  'a longer wait': [ [ 'sleep 0.4', 'sleep 0.5' ] ],
  'a local variable more': [ [ '    ORDERS << order', '    latest = order\n    ORDERS << latest' ] ],
  'another price': [ [ 'PRICE = 5', 'PRICE = 6' ] ],
  'another discount': [ [ 'n > 3', 'n > 2' ] ],
  'something else is counted': [ [ 'STATE[:n] += 1', 'STATE[:n] += 2' ] ],
  'the order of two steps': [ [ '    STATE[:n] += 1\n    price = PRICE - discount(STATE[:n])', '    price = PRICE - discount(STATE[:n])\n    STATE[:n] += 1' ] ],
  'only sometimes': [ [ 'ORDERS << order', 'ORDERS << order if price > 4' ] ],
  'something more is kept': [ [ '    @price = price', '    @price = price\n    @paid = false' ] ],
  'something else in a field': [ [ '@price = price', '@price = price.to_s' ] ],
  'a field with another name': [ [ '@price = price', '@cost = price' ], [ '#{@price}', '#{@cost}' ], [ 'attr_reader :n, :price', 'attr_reader :n, :cost' ] ],
  'a list that has missed something': [ [ 'ORDERS = []', 'ORDERS = []\nLAST = []' ], [ '    ORDERS << order', '    ORDERS << order\n    LAST << order.n' ] ],
  'others are counted': [ [ 'SEEN[who] = SEEN.fetch(who, 0) + 1', 'SEEN[who.downcase] = SEEN.fetch(who.downcase, 0) + 1' ], [ 'mine: SEEN[who]', 'mine: SEEN[who.downcase]' ] ],
  'something else is passed on': [ [ 'Order.new(STATE[:n], price)', 'Order.new(STATE[:n], PRICE)' ] ],
  'the two are passed on the other way round': [ [ 'Order.new(STATE[:n], price)', 'Order.new(price, STATE[:n])' ] ],
  'in front of others instead of after them': [ [ 'ORDERS << order', 'ORDERS.unshift(order)' ] ],
  'something runs at the start': [ [ 'if $0', 'puts "hello"\nif $0' ] ],
  'what it listens to': [ [ '"127.0.0.1"', '"0.0.0.0"' ] ],
  'what nobody can follow': [ [ 'def sale(who)\n', 'def sale(who)\n  eval("STATE[:n] = 7")\n' ] ],
};
/** Three updates of a server, one after the other. */
export const UPDATES = [
  LONG,
  LONG.map(([a, b]) => [a, b.replace('"order " + text', '"sale " + text + "!"')]),
  [ [ 'sleep 0.4', 'sleep 0.41' ] ],
];
