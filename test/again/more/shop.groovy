import com.sun.net.httpserver.*
import java.util.concurrent.Executors
class Till { static name = 'ONE', price = 5; static int n, total; static token = UUID.randomUUID().toString()
  static synchronized String sale() { n++; total += price; def f = new File('sales.txt'); f << "$price\n"; def sold = f.readLines().collect { it as int }.sum(); """{"name":"$name","n":$n,"total":$total,"sold":$sold,"token":"$token","luck":0}""" } }
def s = HttpServer.create(new InetSocketAddress(System.getenv('PORT') as int), 0); s.executor = Executors.newCachedThreadPool()
s.createContext('/', { x -> def b = Till.sale().bytes; if (x.requestURI.path == '/slow') sleep 400; x.sendResponseHeaders(200, b.length); x.responseBody.write(b); x.close() } as HttpHandler); s.start()
