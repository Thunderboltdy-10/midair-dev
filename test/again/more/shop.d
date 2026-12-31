import std.algorithm, std.conv, std.file, std.format, std.process, std.socket, std.string, core.thread, core.sync.mutex, std.stdio;
immutable name = "ONE"; immutable price = 5; __gshared int n, total; __gshared string token; __gshared Mutex lock;
string sale() { synchronized (lock) {
    n++; total += price; append("sales.txt", price.to!string ~ "\n"); auto sold = readText("sales.txt").splitLines.map!(to!int).sum;
    return format(`{"name":"%s","n":%d,"total":%d,"sold":%d,"token":"%s","luck":0}`, name, n, total, sold, token); } }
void serve(Socket s) { string held; char[4096] b; for (;;) {
    auto end = held.indexOf("\r\n\r\n"); if (end < 0) { auto k = s.receive(b); if (k <= 0) { s.close(); return; } held ~= b[0 .. k]; continue; }
    auto q = held[0 .. end]; held = held[end + 4 .. $]; auto r = sale(); if (q.startsWith("GET /slow")) Thread.sleep(400.msecs); s.send(format("HTTP/1.1 200 OK\r\ncontent-length: %d\r\n\r\n%s", r.length, r)); } }
void main() {
    lock = new Mutex; token = format("%(%02x%)", cast(ubyte[]) File("/dev/urandom", "rb").rawRead(new ubyte[16])); auto l = new TcpSocket; l.setOption(SocketOptionLevel.SOCKET, SocketOption.REUSEADDR, 1); l.bind(new InternetAddress(environment["PORT"].to!ushort)); l.listen(64);
    for (;;) { auto s = l.accept(); void go(Socket s) { new Thread(() => serve(s)).start(); } go(s); } }
