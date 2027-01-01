package midair;

import java.util.*;

/**
 * The classes that are loaded in this process, and how a later version fits into them. A virtual machine replaces the code of methods, but a class keeps the
 * methods and fields that it was loaded with. What is new in a class that is loaded goes into another one next to it, as a method that gets the
 * object as its first value, and everything that refers to it is told so. No code changes its length by that.
 */
final class Program {
  /** What a loaded class can never lose or get: each method and field with its marks, and for one that stands next to another class, what it was there. */
  static final class Shape { final String of; final int access; final String up; final List<String> faces; final Map<String, Integer> methods = new LinkedHashMap<>(), fields = new LinkedHashMap<>(); byte[] last;
    Shape(String of, ClassFile c, byte[] last) { this.of = of; access = c.access; up = c.up; faces = c.faces; this.last = last; } }
  /** One step to another version: what is to be defined, what is to be replaced, and how everything is then. */
  static final class Step { Image image; final Map<String, byte[]> define = new LinkedHashMap<>(), replace = new LinkedHashMap<>(); final Map<String, Object[]> values = new LinkedHashMap<>(); Map<String, String> homes; final Map<String, Shape> beside = new LinkedHashMap<>(); int count; }

  Image image; final Map<String, Shape> loaded = new LinkedHashMap<>(); private Map<String, String> homes = new HashMap<>(); int count = 0; private int steps = 0;
  Program(Image image) { this.image = image; }

  private static String full(ClassFile.Member m, String c) { return (m.access & Image.STATIC) != 0 ? m.desc : "(L" + c + ";" + m.desc.substring(1); }
  private static Object[] where(Image i, String owner, String name, String desc, boolean field) {
    ClassFile c = i.has(owner) ? i.ready(owner) : i.any(owner); if (c == null) return null; ClassFile.Member m = Image.find(field ? c.fields : c.methods, name, desc); if (m != null) return new Object[] {c, m};
    List<String> l = new ArrayList<>(); if (field) l.addAll(c.faces); if (c.up != null) l.add(c.up); if (!field) l.addAll(c.faces); for (String u : l) { Object[] r = where(i, u, name, desc, field); if (r != null) return r; } return null;
  }
  private static String home(String c) { int i = c.lastIndexOf('/'); return i < 0 ? "" : c.substring(0, i); }
  private static boolean under(Image i, String c, String top) { if (c == null) return false; if (c.equals(top)) return true; ClassFile k = i.any(c); if (k == null) return false; if (under(i, k.up, top)) return true; for (String f : k.faces) if (under(i, f, top)) return true; return false; }

  /** Tells this class where things are in this process. `moved` are methods of it that now stand next to their class `of`. */
  private ClassFile tell(Image i, ClassFile c, Map<String, String> homes, String of) {
    Set<Integer> fixed = new HashSet<>(); Map<Integer, Object[]> refs = new HashMap<>();
    for (int k = 1, end = c.pool.size(); k < end; k++) {
      byte[] b = c.pool.get(k); if (b == null || b[0] < 9 || b[0] > 11) continue; ClassFile.Ref r = c.ref(k); if (r.owner.charAt(0) == '[') continue; boolean field = b[0] == 9; Object[] w = where(i, r.owner, r.name, r.desc, field); if (w == null) continue;
      ClassFile d = (ClassFile) w[0]; ClassFile.Member m = (ClassFile.Member) w[1]; refs.put(k, w); String to = homes.get(d.name + "." + m.key()); if (to == null || !loaded.containsKey(d.name)) continue;
      if (!field) { fixed.add(k); r.tag = 10; r.desc = full(m, d.name); } r.owner = to; c.pool.set(k, c.pool.get(c.refTo(r)).clone());
    }
    for (int k = 1, end = c.pool.size(); k < end; k++) { byte[] b = c.pool.get(k); if (b != null && b[0] == 15 && fixed.contains(ClassFile.u2(b, 2))) { b = b.clone(); b[1] = 6; c.pool.set(k, b); } }
    for (ClassFile.Member m : c.methods) { ClassFile.Attr code = m.attr("Code"); if (code == null) continue; code.data = code.data.clone(); ClassFile.walk(code.data, (b, at, op) -> {
      if (op < 178 || op > 185) return; int k = ClassFile.u2(b, at + 1); Object[] w = refs.get(k);
      if (op >= 182 && fixed.contains(k)) { b[at] = (byte) 184; if (op == 185) b[at + 3] = b[at + 4] = 0; return; } if (of == null || w == null) return;
      ClassFile d = (ClassFile) w[0]; ClassFile.Member x = (ClassFile.Member) w[1]; if ((x.access & 4) != 0 && !home(d.name).equals(home(of))) throw new Cannot(of + "." + m.name + " is new and uses something that only its class may use");
      if (op == 183 && x.name.charAt(0) != '<') { if (!d.name.equals(of) || (d.access & Image.INTERFACE) != 0) throw new Cannot(of + "." + m.name + " is new and calls what is above its class"); b[at] = (byte) 182; } }); }
    return c;
  }
  private static ClassFile copy(ClassFile c) { return new ClassFile(c.bytes()); }
  private static ClassFile.Member stub(ClassFile c, String key, int access, boolean field) {
    ClassFile.Member m = new ClassFile.Member(); m.access = access; int i = field ? key.indexOf(' ') : key.indexOf('('); m.name = key.substring(0, i); m.desc = key.substring(field ? i + 1 : i); if (field || (access & (Image.ABSTRACT | Image.NATIVE)) != 0) return m;
    int size = (access & Image.STATIC) != 0 ? 0 : 1; List<String> ts = Image.types(m.desc); for (String t : ts.subList(0, ts.size() - 1)) size += t.equals("J") || t.equals("D") ? 2 : 1;
    byte[] b = {0, 1, (byte) (size >> 8), (byte) size, 0, 0, 0, 2, 1, (byte) 191, 0, 0, 0, 0}; c.utf("Code"); m.attrs.add(new ClassFile.Attr("Code", b)); return m;
  }
  /** This class as the virtual machine will take it in place of the one that is loaded. */
  private byte[] fit(Image i, String n, Shape s, Map<String, String> homes) {
    ClassFile now = i.ready(s.of == null ? n : s.of); if (now == null) return s.last; ClassFile c = copy(now); boolean beside = s.of != null; if (beside) { c.name = n; c.up = "java/lang/Object"; c.faces = List.of(); c.access = s.access; c.attrs.removeIf(a -> !a.name.equals("BootstrapMethods") && !a.name.equals("SourceFile")); }
    List<ClassFile.Member> methods = new ArrayList<>(), fields = new ArrayList<>();
    for (var e : s.methods.entrySet()) { ClassFile.Member m = c.methods.stream().filter(x -> x.key().equals(e.getKey())).findFirst().orElse(null); if (m == null) m = stub(c, e.getKey(), e.getValue(), false); else if (!beside && m.access != e.getValue()) throw new Cannot(n + "." + m.name + " is open to others than before"); methods.add(m); }
    for (var e : s.fields.entrySet()) { ClassFile.Member m = c.fields.stream().filter(x -> (x.name + " " + x.desc).equals(e.getKey())).findFirst().orElse(null); if (m == null) m = stub(c, e.getKey(), e.getValue(), true); else if (!beside && m.access != e.getValue()) throw new Cannot(n + "." + m.name + " is open to others than before"); fields.add(m); }
    c.methods = methods; c.fields = fields; tell(i, c, homes, s.of);
    if (beside) { for (ClassFile.Member m : methods) { m.desc = full(m, s.of); m.access = Image.STATIC | 0x1000; m.attrs.removeIf(a -> !a.name.equals("Code")); } for (ClassFile.Member m : fields) { m.access = Image.STATIC | 0x1000; m.attrs.clear(); } } return c.bytes();
  }

  /** Something is loaded for the first time, as it is in the version that runs. */
  byte[] first(String n) {
    ClassFile c = tell(image, copy(image.ready(n)), homes, null); byte[] b = c.bytes(); Shape s = new Shape(null, c, b); for (ClassFile.Member m : c.methods) s.methods.put(m.key(), m.access); for (ClassFile.Member m : c.fields) s.fields.put(m.name + " " + m.desc, m.access); loaded.put(n, s); count++; return b;
  }

  /** What would have to be done to become this version. Nothing is changed by asking. */
  Step step(Image to, Set<String> waits) {
    Step t = new Step(); t.image = to; t.homes = new HashMap<>(homes); t.count = count; int number = ++steps; // not used again, also if this comes to nothing
    for (Image i : List.of(image, to)) { Set<String> able = new HashSet<>(); for (Object l : i.gates.values()) for (Object r : (List<?>) l) able.add((String) r); for (String w : waits) if (i.roots.contains(w) && !able.contains(w)) throw new Cannot("nobody can be made to wait before " + w); }
    for (var e : List.copyOf(loaded.entrySet())) {
      String n = e.getKey(); Shape s = e.getValue(); if (s.of != null) continue; ClassFile c = to.ready(n); if (c == null) continue; if ((c.access | 32) != (s.access | 32) || !Objects.equals(c.up, s.up) || !c.faces.equals(s.faces)) throw new Cannot(n + " is built on something else now"); Shape more = new Shape(n, c, null); boolean any = false;
      for (ClassFile.Member m : c.methods) {
        if (s.methods.containsKey(m.key()) || m.name.equals("<clinit>") || t.homes.containsKey(n + "." + m.key())) continue; if (m.name.equals("<init>")) throw new Cannot(n + " can be made in another way"); if ((m.access & (Image.ABSTRACT | Image.NATIVE)) != 0) throw new Cannot(n + "." + m.name + " has no code");
        if ((m.access & Image.STATIC) == 0) { List<String> up = new ArrayList<>(c.faces); if (c.up != null) up.add(c.up); for (String u : up) if (where(to, u, m.name, m.desc, false) != null) throw new Cannot(n + "." + m.name + " takes the place of another one");
          for (String f : to.files.keySet()) { if (!f.endsWith(".class") || f.startsWith("META-INF/") || f.equals(n + ".class") || f.endsWith("module-info.class")) continue; String k = f.substring(0, f.length() - 6); if (Image.find(to.ready(k).methods, m.name, m.desc) != null && under(to, k, n)) throw new Cannot(k + "." + m.name + " takes the place of one that is new"); } }
        more.methods.put(m.key(), m.access); t.homes.put(n + "." + m.key(), n + "~" + number); any = true;
      }
      for (ClassFile.Member m : c.fields) { String k = m.name + " " + m.desc; if (s.fields.containsKey(k) || t.homes.containsKey(n + "." + m.key())) continue; if ((m.access & Image.STATIC) == 0) throw new Cannot(n + "." + m.name + " is not in the objects that there are"); Object v = to.values.get(n.replace('/', '.') + "." + m.name); if (v == null) throw new Cannot(n + "." + m.name + " is not a plain value"); more.fields.put(k, m.access); t.homes.put(n + "." + m.key(), n + "~" + number); t.values.put(n + "~" + number + "." + m.name, new Object[] {n + "~" + number, m.name, m.desc, v}); any = true; }
      if (any) t.beside.put(n + "~" + number, more);
    }
    Map<String, Shape> all = new LinkedHashMap<>(); for (var e : t.beside.entrySet()) { Shape s = e.getValue(), k = new Shape(s.of, blank(), null); k.methods.putAll(s.methods); k.fields.putAll(s.fields); all.put(e.getKey(), k); }
    t.beside.clear(); t.beside.putAll(all); for (var e : all.entrySet()) t.define.put(e.getKey(), e.getValue().last = fit(to, e.getKey(), e.getValue(), t.homes));
    for (var e : loaded.entrySet()) { byte[] b = fit(to, e.getKey(), e.getValue(), t.homes); if (!Arrays.equals(b, e.getValue().last)) t.replace.put(e.getKey(), b); } return t;
  }
  private static ClassFile blank; private static ClassFile blank() { if (blank == null) { blank = new ClassFile(MachineObject.BYTES); blank.access = 0x1021; blank.up = "java/lang/Object"; blank.faces = List.of(); } return blank; }
  private static final class MachineObject { static final byte[] BYTES; static { try (var in = ClassLoader.getSystemResourceAsStream("java/lang/Object.class")) { BYTES = in.readAllBytes(); } catch (java.io.IOException e) { throw new java.io.UncheckedIOException(e); } } }

  void done(Step t) { image = t.image; homes = t.homes; loaded.putAll(t.beside); for (var e : t.replace.entrySet()) loaded.get(e.getKey()).last = e.getValue(); }
}
