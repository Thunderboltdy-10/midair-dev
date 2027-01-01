import com.sun.net.httpserver.*;
import java.net.InetSocketAddress;
import java.util.*;
import java.util.concurrent.*;

public class Shop {
  static final String NAME = "ONE";
  static int price = 5;
  static final String token = UUID.randomUUID().toString();
  static int n = 0, total = 0;
  static final List<Order> orders = new ArrayList<>();
  static final Map<String, Integer> seen = new HashMap<>();

  static class Order {
    final int n; final int price;
    Order(int n, int price) { this.n = n; this.price = price; }
    String text() { return n + ":" + price; }
  }

  static int discount(int n) { return n > 3 ? 1 : 0; }

  static synchronized String sale(String who) {
    n += 1;
    int p = price - discount(n);
    total += p;
    Order order = new Order(n, p);
    orders.add(order);
    seen.put(who, seen.getOrDefault(who, 0) + 1);
    return "{\"name\":\"" + NAME + "\",\"n\":" + n + ",\"total\":" + total + ",\"token\":\"" + token + "\",\"last\":\"" + order.text() + "\",\"mine\":" + seen.get(who) + "}";
  }

  static void handle(HttpExchange x) throws java.io.IOException {
    String who = x.getRequestHeaders().getFirst("X-Who");
    byte[] b = sale(who == null ? "nobody" : who).getBytes();
    if (x.getRequestURI().getPath().equals("/slow")) try { Thread.sleep(400); } catch (InterruptedException e) { }
    x.sendResponseHeaders(200, b.length);
    x.getResponseBody().write(b);
    x.close();
  }

  public static void main(String[] args) throws Exception {
    HttpServer s = HttpServer.create(new InetSocketAddress("127.0.0.1", Integer.parseInt(System.getenv("PORT"))), 0);
    s.setExecutor(Executors.newCachedThreadPool());
    s.createContext("/", Shop::handle);
    s.start();
  }
}
