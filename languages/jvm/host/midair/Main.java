package midair;

import java.io.*;
import java.lang.instrument.*;
import java.lang.reflect.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;

/** Runs a program for the Java virtual machine that is updated while it runs: java -jar midair.jar [midair.json] */
public final class Main {
  private static Instrumentation machine;
  /** The virtual machine calls this before `main`, because the archive asks for it. */
  public static void agentmain(String a, Instrumentation i) { machine = i; }

  static final class Loader extends ClassLoader {
    final Program program; Loader(Program p) { super(Main.class.getClassLoader()); program = p; }
    @Override protected synchronized Class<?> loadClass(String n, boolean link) throws ClassNotFoundException { synchronized (this) { Class<?> c = findLoadedClass(n); if (c == null && program.image.has(n.replace('.', '/'))) c = findClass(n); if (c == null) return super.loadClass(n, link); if (link) resolveClass(c); return c; } }
    @Override protected synchronized Class<?> findClass(String n) throws ClassNotFoundException { String k = n.replace('.', '/'); if (!program.image.has(k)) throw new ClassNotFoundException(n); byte[] b = program.first(k); return put(n, b); }
    Class<?> put(String n, byte[] b) { int i = n.lastIndexOf('.'); if (i > 0 && getDefinedPackage(n.substring(0, i)) == null) definePackage(n.substring(0, i), null, null, null, null, null, null, null); return defineClass(n, b, 0, b.length, Main.class.getProtectionDomain()); }
    Class<?> get(String n) { return findLoadedClass(n); }
    @Override protected URL findResource(String n) {
      byte[] b = program.image.files.get(n); if (b == null) return null;
      try { return new URL("midair", null, -1, "/" + n, new URLStreamHandler() { @Override protected URLConnection openConnection(URL u) { return new URLConnection(u) { @Override public void connect() {} @Override public InputStream getInputStream() { return new ByteArrayInputStream(b); } @Override public long getContentLengthLong() { return b.length; } }; } }); } catch (MalformedURLException e) { return null; }
    }
    @Override protected Enumeration<URL> findResources(String n) { URL u = findResource(n); return Collections.enumeration(u == null ? List.of() : List.of(u)); }
  }

  /** The virtual machine looks at new code only when it is put in place, and then there is no way back. So it looks at it here first, in a place of its own. */
  static void examine(ClassLoader up, Map<String, byte[]> all) {
    ClassLoader l = new ClassLoader(up) { @Override protected Class<?> loadClass(String n, boolean link) throws ClassNotFoundException { synchronized (getClassLoadingLock(n)) { Class<?> c = findLoadedClass(n); byte[] b = all.get(n.replace('.', '/')); if (c == null && b != null) c = defineClass(n, b, 0, b.length); return c != null ? c : super.loadClass(n, link); } } };
    for (String n : all.keySet()) try { l.loadClass(n.replace('/', '.')).getDeclaredMethods(); } catch (NoClassDefFoundError | ClassNotFoundException e) { /* something that the program does without */ } catch (LinkageError e) { throw new Cannot(n + " would not be taken: " + e.getMessage()); }
  }
  static Object value(String desc, Map<?, ?> v) throws ReflectiveOperationException {
    String s = (String) v.get("value"); if (s == null) return null; return switch (desc.charAt(0)) { case 'I' -> Integer.valueOf(s); case 'J' -> Long.valueOf(s); case 'S' -> Short.valueOf(s); case 'B' -> Byte.valueOf(s); case 'Z' -> s.equals("1"); case 'C' -> (char) Integer.parseInt(s); case 'F' -> Float.valueOf(s); case 'D' -> Double.valueOf(s); default -> v.get("new") != null ? Class.forName(s).getConstructor().newInstance() : s; };
  }

  private final Program program; private final Loader loader; private Program.Step next; private String ready;
  private Main(Program p) { program = p; loader = new Loader(p); }

  private void load(Map<?, ?> d) throws Exception {
    if (d.get("version").equals(ready)) return; ready = null; Image to = new Image(Engine.take(Engine.read(true, "program.json".getBytes())), Engine.take(Engine.read(true, "program.jar".getBytes())));
    Set<String> waits = new HashSet<>(); for (Object w : (List<?>) d.get("waits")) waits.add((String) w); prepare(to, waits); ready = (String) d.get("version");
  }
  private void prepare(Image to, Set<String> waits) throws Exception {
    synchronized (loader) {
      Program.Step t = program.step(to, waits); Map<String, byte[]> all = new HashMap<>(t.define); all.putAll(t.replace); examine(loader, all);
      // These are only found by what is replaced, so nothing of the program sees them yet.
      for (var e : t.define.entrySet()) if (loader.get(e.getKey().replace('/', '.')) == null) loader.put(e.getKey().replace('/', '.'), e.getValue()); else throw new Cannot(e.getKey() + " is there already");
      for (Object[] v : t.values.values()) { Field f = loader.get(((String) v[0]).replace('/', '.')).getDeclaredField((String) v[1]); f.setAccessible(true); f.set(null, value((String) v[2], (Map<?, ?>) v[3])); } next = t;
    }
  }
  private void change() throws Exception {
    synchronized (loader) {
      // Something may have been loaded since. It has to change with the others.
      if (next.count != program.count) prepare(next.image, Set.of());
      List<ClassDefinition> l = new ArrayList<>(); for (var e : next.replace.entrySet()) l.add(new ClassDefinition(loader.get(e.getKey().replace('/', '.')), e.getValue())); if (!l.isEmpty()) machine.redefineClasses(l.toArray(new ClassDefinition[0])); program.done(next); next = null; ready = null;
    }
  }
  private void deeds() {
    for (byte[] b; (b = Engine.next()) != null; ) {
      Map<?, ?> d = (Map<?, ?>) Json.read(new String(Engine.take(b), StandardCharsets.UTF_8)); boolean ok = true; String why = "";
      try { switch ((String) d.get("do")) { case "load" -> load(d); case "convert" -> ok = next != null; case "switch" -> change(); default -> { } } } catch (Throwable e) { ok = false; why = e.toString(); }
      Engine.did(((Double) d.get("attempt")).longValue(), ((Double) d.get("deed")).longValue(), ok, why.getBytes(StandardCharsets.UTF_8));
    }
  }
  private static String quote(String s) { StringBuilder b = new StringBuilder("\""); for (char c : s.toCharArray()) { if (c == '"' || c == '\\') b.append('\\'); if (c < ' ') b.append(String.format("\\u%04x", (int) c)); else b.append(c); } return b.append('"').toString(); }

  public static void main(String[] args) throws Throwable {
    Path file = Path.of(args.length > 0 ? args[0] : "midair.json").toAbsolutePath(); Map<?, ?> m = (Map<?, ?>) Json.read(Files.readString(file)); StringBuilder j = new StringBuilder("{");
    for (var e : m.entrySet()) { Object v = e.getValue(); if (e.getKey().equals("dir") || e.getKey().equals("first")) v = file.getParent().resolve((String) v).toString(); j.append(j.length() > 1 ? "," : "").append(quote((String) e.getKey())).append(':').append(v instanceof Double n ? String.valueOf(n.longValue()) : quote(String.valueOf(v))); }
    String engine = System.getenv("MIDAIR_ENGINE"); if (engine == null) engine = Path.of(Main.class.getProtectionDomain().getCodeSource().getLocation().toURI()).resolveSibling(System.mapLibraryName("midair")).toString(); System.load(engine);
    Engine.take(Engine.open(j.append('}').toString().getBytes(StandardCharsets.UTF_8))); Main host = new Main(new Program(new Image(Engine.take(Engine.read(false, "program.json".getBytes())), Engine.take(Engine.read(false, "program.jar".getBytes())))));
    Thread t = new Thread(host::deeds, "midair"); t.setDaemon(true); t.start(); Thread.currentThread().setContextClassLoader(host.loader);
    Method main = host.loader.loadClass(host.program.image.main).getMethod("main", String[].class); main.setAccessible(true); try { main.invoke(null, (Object) (args.length > 1 ? Arrays.copyOfRange(args, 1, args.length) : new String[0])); } catch (InvocationTargetException e) { throw e.getCause(); }
  }
}
