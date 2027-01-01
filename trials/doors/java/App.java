import java.util.*; public class App { final List<Long> sold=new ArrayList<>(); long price(long n){ return n*2; } void show(long n){ sold.add(price(n)); System.out.println("v1 "+n+" total "+sold.stream().mapToLong(x->x).sum()); }
 public static void main(String[] a) throws Exception { App s=new App(); for(long n=1;;n++){ s.show(n); Thread.sleep(50); } } }
