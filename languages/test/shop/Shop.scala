import com.sun.net.httpserver.{HttpExchange, HttpServer}
import java.net.InetSocketAddress
import java.util.UUID
import java.util.concurrent.Executors
import scala.collection.mutable

class Order(val n: Int, val price: Int) {
  def text: String = s"$n:$price"
}

object Shop {
  val NAME = "ONE"
  var price = 5
  val token: String = UUID.randomUUID().toString
  var n = 0
  var total = 0
  val orders = mutable.ArrayBuffer[Order]()
  val seen = mutable.HashMap[String, Int]()

  def discount(n: Int): Int = if (n > 3) 1 else 0

  def sale(who: String): String = synchronized {
    n += 1
    val p = price - discount(n)
    total += p
    val order = new Order(n, p)
    orders += order
    seen(who) = seen.getOrElse(who, 0) + 1
    s"""{"name":"$NAME","n":$n,"total":$total,"token":"$token","last":"${order.text}","mine":${seen(who)}}"""
  }

  def handle(x: HttpExchange): Unit = {
    val b = sale(Option(x.getRequestHeaders.getFirst("X-Who")).getOrElse("nobody")).getBytes
    if (x.getRequestURI.getPath == "/slow") Thread.sleep(400)
    x.sendResponseHeaders(200, b.length)
    x.getResponseBody.write(b)
    x.close()
  }

  def main(args: Array[String]): Unit = {
    val s = HttpServer.create(new InetSocketAddress("127.0.0.1", sys.env("PORT").toInt), 0)
    s.setExecutor(Executors.newCachedThreadPool())
    s.createContext("/", x => handle(x))
    s.start()
  }
}
