import com.sun.net.httpserver.HttpServer
import java.io.File
import java.net.InetSocketAddress
import java.util.UUID
import java.util.concurrent.Executors
val name = "ONE"; val price = 5
var n = 0; var total = 0; val token = UUID.randomUUID().toString(); val lock = Any()
fun sale(): String = synchronized(lock) {
    n++; total += price; val f = File("sales.txt"); f.appendText("$price\n"); val sold = f.readLines().map { it.toInt() }.sum()
    """{"name":"$name","n":$n,"total":$total,"sold":$sold,"token":"$token","luck":${Math.random()}}"""
}
fun main() {
    val s = HttpServer.create(InetSocketAddress(System.getenv("PORT").toInt()), 0); s.executor = Executors.newCachedThreadPool()
    s.createContext("/") { x -> val b = sale().toByteArray(); if (x.requestURI.path == "/slow") Thread.sleep(400); x.sendResponseHeaders(200, b.size.toLong()); x.responseBody.write(b); x.close() }; s.start()
}
