package midair;

import java.io.*;
import java.util.*;
import java.util.zip.*;

/** One version of a program as it is installed: its classes and other files, and what the map calls them. Each class is brought into a form that leaves room for later versions. */
final class Image {
  static final int PRIVATE = 2, STATIC = 8, NATIVE = 0x100, INTERFACE = 0x200, ABSTRACT = 0x400;
  static final Set<String> SPECIAL = Set.of("writeObject", "readObject", "readObjectNoData", "writeReplace", "readResolve");
  final String main; final Map<String, byte[]> files = new HashMap<>(); final Map<String, Object> names, gates, values; final Set<String> roots;
  private final Map<String, ClassFile> plain = new HashMap<>(), ready = new HashMap<>();

  @SuppressWarnings("unchecked") Image(byte[] about, byte[] jar) {
    Map<String, Object> m = (Map<String, Object>) Json.read(new String(about, java.nio.charset.StandardCharsets.UTF_8)); main = (String) m.get("main"); names = (Map<String, Object>) m.get("names"); gates = (Map<String, Object>) m.get("gates"); values = (Map<String, Object>) m.get("values"); roots = new HashSet<>((List<String>) (List<?>) m.get("roots"));
    try (ZipInputStream z = new ZipInputStream(new ByteArrayInputStream(jar))) { for (ZipEntry e; (e = z.getNextEntry()) != null; ) if (!e.isDirectory()) files.putIfAbsent(e.getName(), z.readAllBytes()); } catch (IOException e) { throw new UncheckedIOException(e); }
  }
  boolean has(String c) { return files.containsKey(c + ".class"); }
  /** As the compiler made it. */
  synchronized ClassFile plain(String c) { return plain.computeIfAbsent(c, k -> has(k) ? new ClassFile(files.get(k + ".class")) : null); }

  private static ClassFile machine(String c) { try (InputStream in = ClassLoader.getSystemResourceAsStream(c + ".class")) { return in == null ? null : new ClassFile(in.readAllBytes()); } catch (IOException e) { throw new UncheckedIOException(e); } }
  private static final Map<String, Optional<ClassFile>> MACHINE = new java.util.concurrent.ConcurrentHashMap<>();
  /** Any class that this one may be built on, also one of the virtual machine. */
  ClassFile any(String c) { ClassFile f = plain(c); return f != null ? f : MACHINE.computeIfAbsent(c, k -> Optional.ofNullable(machine(k))).orElse(null); }
  static ClassFile.Member find(List<ClassFile.Member> l, String name, String desc) { for (ClassFile.Member m : l) if (m.name.equals(name) && m.desc.equals(desc)) return m; return null; }

  /** In which class this is written, looking upwards from here, and what it is. */
  Object[] where(String owner, String name, String desc, boolean field) {
    ClassFile c = any(owner); if (c == null) return null; ClassFile.Member m = find(field ? c.fields : c.methods, name, desc); if (m != null) return new Object[] {c, m};
    if (field) for (String f : c.faces) { Object[] r = where(f, name, desc, true); if (r != null) return r; } if (c.up != null) { Object[] r = where(c.up, name, desc, field); if (r != null) return r; }
    if (!field) for (String f : c.faces) { Object[] r = where(f, name, desc, false); if (r != null) return r; } return null;
  }
  /** Is something with this name known above this class, so that what was private would take its place? */
  private boolean above(ClassFile c, String name, String desc) { List<String> l = new ArrayList<>(c.faces); if (c.up != null) l.add(c.up); for (String u : l) if (where(u, name, desc, false) != null) return true; return false; }

  /** What a method is called in this form: the body of a function without a name after the place where it is written, and a private one by itself if somebody else has the name too. */
  String nameOf(ClassFile c, ClassFile.Member m) {
    @SuppressWarnings("unchecked") Map<String, Object> mine = (Map<String, Object>) names.get(c.name); Object n = mine == null ? null : mine.get(m.key()); if (n != null) return (String) n;
    if ((m.access & PRIVATE) == 0 || (m.access & NATIVE) != 0 || m.name.charAt(0) == '<' || SPECIAL.contains(m.name) || !has(c.name)) return m.name;
    return (c.access & INTERFACE) != 0 || (m.access & STATIC) == 0 && (above(c, m.name, m.desc) || below(c, m)) ? m.name + "~" + c.name.replace('/', '~') : m.name;
  }
  private Map<String, List<String>> under;
  private synchronized boolean below(ClassFile c, ClassFile.Member m) {
    if (under == null) { Map<String, List<String>> u = new HashMap<>(); for (String f : files.keySet()) if (f.endsWith(".class") && !f.startsWith("META-INF/") && !f.endsWith("module-info.class")) { ClassFile k = plain(f.substring(0, f.length() - 6)); if (k != null && k.up != null) u.computeIfAbsent(k.up, x -> new ArrayList<>()).add(k.name); } under = u; }
    for (String s : under.getOrDefault(c.name, List.of())) { ClassFile k = plain(s); ClassFile.Member o = find(k.methods, m.name, m.desc); if (o != null && (o.access & STATIC) == 0 || below(k, m)) return true; } return false;
  }

  /** In the form that is loaded. Nothing of it depends on which versions ran before. */
  synchronized ClassFile ready(String n) {
    ClassFile c = ready.get(n); if (c != null || !has(n)) return c; c = new ClassFile(files.get(n + ".class")); ClassFile was = plain(n); boolean face = (c.access & INTERFACE) != 0;
    // Names of methods, in everything that refers to one.
    for (int i = 1, end = c.pool.size(); i < end; i++) { byte[] b = c.pool.get(i); if (b == null || b[0] != 10 && b[0] != 11) continue; ClassFile.Ref r = c.ref(i); if (r.name.charAt(0) == '<' || r.owner.charAt(0) == '[' || !has(r.owner)) continue; Object[] w = where(r.owner, r.name, r.desc, false); if (w == null) continue; String to = nameOf((ClassFile) w[0], (ClassFile.Member) w[1]); if (!to.equals(r.name)) { r.name = to; c.pool.set(i, c.pool.get(c.refTo(r)).clone()); } }
    for (int i = 0; i < c.methods.size(); i++) c.methods.get(i).name = nameOf(was, was.methods.get(i));
    // What belongs together in the source may use what is private. Here the package does that, because nobody can join such a group later.
    c.attrs.removeIf(a -> a.name.equals("NestHost") || a.name.equals("NestMembers"));
    for (ClassFile.Member m : c.methods) if ((m.access & PRIVATE) != 0 && !SPECIAL.contains(m.name) && (m.access & NATIVE) == 0) m.access = m.access & ~PRIVATE | (face ? 1 : 0);
    for (ClassFile.Member m : c.fields) if (!m.name.equals("serialVersionUID") && !m.name.equals("serialPersistentFields")) m.access &= ~PRIVATE;
    for (ClassFile.Member m : List.copyOf(c.methods)) { ClassFile.Member o = was.methods.get(c.methods.indexOf(m)); Object g = gates.get(n.replace('/', '.') + "." + o.key()); if (g != null && o.name.charAt(0) != '<' && (o.access & (ABSTRACT | NATIVE)) == 0) c.methods.add(gate(c, m, String.join("\n", ((List<?>) g).stream().map(Object::toString).toList()), face)); }
    ready.put(n, c); return c;
  }
  /** Puts a small method in front of one that is called from outside, which says when it begins and when it is over. The other one gets another name. */
  private static ClassFile.Member gate(ClassFile c, ClassFile.Member m, String names, boolean face) {
    ClassFile.Member g = new ClassFile.Member(); g.access = m.access & ~0x20; g.name = m.name; g.desc = m.desc; for (ClassFile.Attr a : m.attrs) if (!a.name.equals("Code")) g.attrs.add(a);
    m.attrs.removeIf(a -> !a.name.equals("Code")); m.name = m.name + "~gate"; m.access = m.access & (STATIC | 0x20) | (face ? 1 : 0) | 0x1000; boolean fixed = (m.access & STATIC) != 0;
    try {
      ByteArrayOutputStream o = new ByteArrayOutputStream(), f = new ByteArrayOutputStream(); DataOutputStream d = new DataOutputStream(o), t = new DataOutputStream(f); String gate = "midair/Gate"; int at = 0, locals = 0;
      o.write(19); d.writeShort(c.string(names)); o.write(184); d.writeShort(c.refTo(new ClassFile.Ref(10, gate, "begin", "(Ljava/lang/String;)J"))); int after = 8; List<String> ts = types(g.desc); String back = ts.remove(ts.size() - 1); if (!fixed) ts.add(0, "L" + c.name + ";"); int size = 0; for (String x : ts) size += x.equals("J") || x.equals("D") ? 2 : 1;
      o.write(196); o.write(55); d.writeShort(size); at = 10; // the number goes behind what was given
      for (String x : ts) { o.write(196); o.write(load(x)); d.writeShort(locals); locals += x.equals("J") || x.equals("D") ? 2 : 1; }
      o.write(fixed ? 184 : 183); d.writeShort(c.refTo(new ClassFile.Ref(face ? 11 : 10, c.name, m.name, m.desc))); int over = o.size(), end = c.refTo(new ClassFile.Ref(10, gate, "end", "(J)V"));
      o.write(196); o.write(22); d.writeShort(size); o.write(184); d.writeShort(end); o.write(back.equals("V") ? 177 : load(back) + 151); int hand = o.size(); o.write(196); o.write(22); d.writeShort(size); o.write(184); d.writeShort(end); o.write(191);
      t.writeShort(1); t.write(255); t.writeShort(hand); t.writeShort(ts.size() + 1); for (String x : ts) switch (x.charAt(0)) { case 'F' -> t.write(2); case 'D' -> t.write(3); case 'J' -> t.write(4); case 'L', '[' -> { t.write(7); t.writeShort(c.type(x.charAt(0) == 'L' ? x.substring(1, x.length() - 1) : x)); } default -> t.write(1); } t.write(4); t.writeShort(1); t.write(7); t.writeShort(c.type("java/lang/Throwable"));
      ByteArrayOutputStream a = new ByteArrayOutputStream(); DataOutputStream w = new DataOutputStream(a); w.writeShort(Math.max(size + 2, 4) + 2); w.writeShort(size + 2); w.writeInt(o.size()); w.write(o.toByteArray()); w.writeShort(1); w.writeShort(at); w.writeShort(over); w.writeShort(hand); w.writeShort(0); w.writeShort(1); w.writeShort(c.utf("StackMapTable")); w.writeInt(f.size()); w.write(f.toByteArray());
      if (after != 8) throw new IOException(); g.attrs.add(new ClassFile.Attr("Code", a.toByteArray())); return g;
    } catch (IOException e) { throw new UncheckedIOException(e); }
  }
  private static int load(String t) { return switch (t.charAt(0)) { case 'J' -> 22; case 'F' -> 23; case 'D' -> 24; case 'L', '[' -> 25; default -> 21; }; }
  /** What a method takes, and what it gives back at the end. */
  static List<String> types(String d) { List<String> l = new ArrayList<>(); for (int i = 1; i < d.length(); i++) { if (d.charAt(i) == ')') continue; int s = i; while (d.charAt(i) == '[') i++; if (d.charAt(i) == 'L') i = d.indexOf(';', i); l.add(d.substring(s, i + 1)); } return l; }
}
