require "json"
require "securerandom"
require "socket"

NAME = "ONE"
PRICE = 5
TOKEN = SecureRandom.uuid
LOCK = Mutex.new
STATE = { n: 0, total: 0 }
ORDERS = []
SEEN = {}

class Order
  attr_reader :n, :price

  def initialize(n, price)
    @n = n
    @price = price
  end

  def text
    "#{@n}:#{@price}"
  end
end

def discount(n)
  n > 3 ? 1 : 0
end

def sale(who)
  LOCK.synchronize do
    STATE[:n] += 1
    price = PRICE - discount(STATE[:n])
    STATE[:total] += price
    order = Order.new(STATE[:n], price)
    ORDERS << order
    SEEN[who] = SEEN.fetch(who, 0) + 1
    { name: NAME, n: STATE[:n], total: STATE[:total], token: TOKEN, last: order.text, mine: SEEN[who] }
  end
end

def serve(client)
  path = client.gets.split(" ")[1]
  who = "nobody"
  while (header = client.gets) && header != "\r\n"
    name, value = header.split(": ", 2)
    who = value.strip if name.downcase == "x-who"
  end
  answer(client, path, who)
ensure
  client.close
end

def answer(client, path, who)
  result = sale(who)
  sleep 0.4 if path == "/slow"
  body = JSON.generate(result)
  client.write("HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n#{body}")
end

if $0 == __FILE__
  server = TCPServer.new("127.0.0.1", ENV["PORT"].to_i)
  loop { Thread.new(server.accept) { |client| serve(client) } }
end
