using Sockets, Random
const name, price = "ONE", 5
n, total, token = 0, 0, bytes2hex(rand(RandomDevice(), UInt8, 16))
function sale()
    global n += 1; global total += price
    open(f -> println(f, price), "sales.txt", "a"); sold = sum(parse(Int, x) for x in eachline("sales.txt"))
    """{"name":"$name","n":$n,"total":$total,"sold":$sold,"token":"$token","luck":$(rand())}"""
end
function serve(s)
    while !eof(s)
        first = readline(s); while !isempty(readline(s)) end
        b = sale(); startswith(first, "GET /slow") && sleep(0.4); write(s, "HTTP/1.1 200 OK\r\ncontent-length: $(sizeof(b))\r\n\r\n$b")
    end
    close(s)
end
l = listen(ip"0.0.0.0", parse(Int, ENV["PORT"]))
while true; s = accept(l); @async try serve(s) catch end; end
