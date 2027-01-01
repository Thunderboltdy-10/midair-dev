import com.sun.net.httpserver.HttpExchange
import com.sun.net.httpserver.HttpServer
import java.net.InetSocketAddress
import java.util.UUID
import java.util.concurrent.Executors

const val NAME = "ONE"
var price = 5
val token = UUID.randomUUID().toString()
val lock = Any()
var n = 0
var total = 0
val orders = mutableListOf<Order>()
val seen = HashMap<String, Int>()

class Order(val n: Int, val price: Int) {
  fun text() = "$n:$price"
}

fun discount(n: Int) = if (n > 3) 1 else 0

fun sale(who: String): String = synchronized(lock) {
  n += 1
  val p = price - discount(n)
  total += p
  val order = Order(n, p)
  orders.add(order)
  seen[who] = (seen[who] ?: 0) + 1
  """{"name":"$NAME","n":$n,"total":$total,"token":"$token","last":"${order.text()}","mine":${seen[who]}}"""
}

fun handle(x: HttpExchange) {
  val b = sale(x.requestHeaders.getFirst("X-Who") ?: "nobody").toByteArray()
  if (x.requestURI.path == "/slow") Thread.sleep(400)
  x.sendResponseHeaders(200, b.size.toLong())
  x.responseBody.write(b)
  x.close()
}

fun main() {
  val s = HttpServer.create(InetSocketAddress("127.0.0.1", System.getenv("PORT").toInt()), 0)
  s.executor = Executors.newCachedThreadPool()
  s.createContext("/") { handle(it) }
  s.start()
}
