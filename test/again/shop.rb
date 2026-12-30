require 'socket'; require 'json'; require 'securerandom'
$name = 'ONE'; $price = 5; $token = SecureRandom.uuid; $n = 0; $total = 0
server = TCPServer.new('0.0.0.0', ENV['PORT'].to_i)
loop do
  Thread.new(server.accept) do |c|
    while (line = c.gets)
      path = line.split[1]; nil until c.gets == "\r\n"
      $n += 1; $total += $price; n = $n; total = $total; File.write('sales.txt', "#{$price}\n", mode: 'a'); sold = File.readlines('sales.txt').sum(&:to_i)
      sleep 0.4 if path == '/slow'
      b = { name: $name, n: n, total: total, sold: sold, token: $token, luck: rand }.to_json
      c.write "HTTP/1.1 200 OK\r\ncontent-length: #{b.size}\r\n\r\n#{b}"
    end
  end
end
