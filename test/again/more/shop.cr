require "http/server"
require "random/secure"
name = "ONE"
price = 5
n = 0
total = 0
token = Random::Secure.hex(16)
s = HTTP::Server.new do |c|
  n += 1
  total += price
  File.open("sales.txt", "a") { |f| f.puts price }
  sold = File.read_lines("sales.txt").sum(&.to_i)
  b = %({"name":"#{name}","n":#{n},"total":#{total},"sold":#{sold},"token":"#{token}","luck":#{rand}})
  sleep 0.4.seconds if c.request.path == "/slow"
  c.response.content_length = b.bytesize
  c.response.print b
end
s.bind_tcp "0.0.0.0", ENV["PORT"].to_i
s.listen
