import com.sun.net.httpserver._
import java.net.InetSocketAddress
import java.nio.file._
import java.util.concurrent.Executors
object Shop {
  val name = "ONE"; val price = 5; var n = 0; var total = 0; val token = java.util.UUID.randomUUID.toString
  def sale(): String = synchronized {
    n += 1; total += price; val p = Paths.get("sales.txt"); Files.write(p, s"$price\n".getBytes, StandardOpenOption.CREATE, StandardOpenOption.APPEND)
    val sold = new String(Files.readAllBytes(p)).split("\n").map(_.toInt).sum; s"""{"name":"$name","n":$n,"total":$total,"sold":$sold,"token":"$token","luck":${math.random}}"""
  }
  def main(a: Array[String]): Unit = {
    val s = HttpServer.create(new InetSocketAddress(System.getenv("PORT").toInt), 0); s.setExecutor(Executors.newCachedThreadPool())
    s.createContext("/", new HttpHandler { def handle(x: HttpExchange): Unit = { val b = sale().getBytes; if (x.getRequestURI.getPath == "/slow") Thread.sleep(400); x.sendResponseHeaders(200, b.length); x.getResponseBody.write(b); x.close() } }); s.start()
  }
}
