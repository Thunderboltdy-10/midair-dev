import com.sun.net.httpserver.*; import java.net.*; import java.nio.file.*; import java.util.*; import java.util.concurrent.*;
public class Shop {
  static String name = "ONE", token = UUID.randomUUID().toString(); static int price = 5, n = 0, total = 0;
  public static void main(String[] a) throws Exception {
    HttpServer s = HttpServer.create(new InetSocketAddress(Integer.parseInt(System.getenv("PORT"))), 0); s.setExecutor(Executors.newCachedThreadPool());
    s.createContext("/", x -> { String b; synchronized (Shop.class) { n++; total += price; Path p = Path.of("sales.txt"); Files.writeString(p, price + "\n", StandardOpenOption.CREATE, StandardOpenOption.APPEND); int sold = 0; for (String l : Files.readAllLines(p)) sold += Integer.parseInt(l);
      b = "{\"name\":\"" + name + "\",\"n\":" + n + ",\"total\":" + total + ",\"sold\":" + sold + ",\"token\":\"" + token + "\",\"luck\":" + Math.random() + "}"; }
      if (x.getRequestURI().getPath().equals("/slow")) try { Thread.sleep(400); } catch (InterruptedException e) {} x.sendResponseHeaders(200, b.length()); x.getResponseBody().write(b.getBytes()); x.close(); });
    s.start();
  }
}
