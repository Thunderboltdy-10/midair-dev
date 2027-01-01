package midair;

import java.io.*;
import java.util.*;

/** A class file that can be changed in few ways: another name for what it refers to, another set of methods and fields, and all code keeps its length. */
final class ClassFile {
  static final class Ref { int tag; String owner, name, desc; Ref(int tag, String owner, String name, String desc) { this.tag = tag; this.owner = owner; this.name = name; this.desc = desc; } }
  static final class Attr { String name; byte[] data; Attr(String name, byte[] data) { this.name = name; this.data = data; } }
  static final class Member { int access; String name, desc; List<Attr> attrs = new ArrayList<>(); String key() { return name + desc; } Attr attr(String n) { for (Attr a : attrs) if (a.name.equals(n)) return a; return null; } }

  /** One entry each: its tag, and its bytes without it. Long and double take two places. */
  final List<byte[]> pool = new ArrayList<>(); private final Map<String, Integer> made = new HashMap<>();
  int minor, major, access; String name, up; List<String> faces = new ArrayList<>(); List<Member> fields = new ArrayList<>(), methods = new ArrayList<>(); List<Attr> attrs = new ArrayList<>();

  static int u2(byte[] b, int i) { return (b[i] & 255) << 8 | b[i + 1] & 255; }
  static int s4(byte[] b, int i) { return u2(b, i) << 16 | u2(b, i + 2); }
  static void put2(byte[] b, int i, int v) { b[i] = (byte) (v >> 8); b[i + 1] = (byte) v; }

  ClassFile(byte[] bytes) {
    try (DataInputStream in = new DataInputStream(new ByteArrayInputStream(bytes))) {
      if (in.readInt() != 0xCAFEBABE) throw new IOException("not a class"); minor = in.readUnsignedShort(); major = in.readUnsignedShort(); int n = in.readUnsignedShort(); pool.add(null);
      while (pool.size() < n) { int t = in.readUnsignedByte(); byte[] b; if (t == 1) { int k = in.readUnsignedShort(); b = new byte[k + 3]; b[1] = (byte) (k >> 8); b[2] = (byte) k; in.readFully(b, 3, k); } else { int k = t == 5 || t == 6 ? 8 : t == 15 ? 3 : t == 7 || t == 8 || t == 16 || t == 19 || t == 20 ? 2 : 4; b = new byte[k + 1]; in.readFully(b, 1, k); } b[0] = (byte) t; pool.add(b); if (t == 5 || t == 6) pool.add(null); }
      access = in.readUnsignedShort(); name = classAt(in.readUnsignedShort()); int u = in.readUnsignedShort(); up = u == 0 ? null : classAt(u); for (int k = in.readUnsignedShort(); k > 0; k--) faces.add(classAt(in.readUnsignedShort()));
      for (List<Member> l : List.of(fields, methods)) for (int k = in.readUnsignedShort(); k > 0; k--) { Member m = new Member(); m.access = in.readUnsignedShort(); m.name = text(in.readUnsignedShort()); m.desc = text(in.readUnsignedShort()); attrs(in, m.attrs); l.add(m); } attrs(in, attrs);
    } catch (IOException e) { throw new UncheckedIOException(e); }
  }
  private void attrs(DataInputStream in, List<Attr> l) throws IOException { for (int k = in.readUnsignedShort(); k > 0; k--) { String n = text(in.readUnsignedShort()); byte[] d = new byte[in.readInt()]; in.readFully(d); l.add(new Attr(n, d)); } }

  String text(int i) { try { byte[] b = pool.get(i); return new DataInputStream(new ByteArrayInputStream(b, 1, b.length - 1)).readUTF(); } catch (IOException e) { throw new UncheckedIOException(e); } }
  String classAt(int i) { return text(u2(pool.get(i), 1)); }
  int tag(int i) { return pool.get(i)[0]; }
  Ref ref(int i) { byte[] b = pool.get(i), n = pool.get(u2(b, 3)); return new Ref(b[0], classAt(u2(b, 1)), text(u2(n, 1)), text(u2(n, 3))); }

  private int add(byte[] b) { String k = new String(b, java.nio.charset.StandardCharsets.ISO_8859_1); Integer at = made.get(k); if (at != null) return at; if (pool.size() > 65000) throw new Cannot("the class " + name + " is too large"); pool.add(b); made.put(k, pool.size() - 1); return pool.size() - 1; }
  private static byte[] entry(int t, int... v) { byte[] b = new byte[v.length * 2 + 1]; b[0] = (byte) t; for (int i = 0; i < v.length; i++) put2(b, i * 2 + 1, v[i]); return b; }
  int utf(String s) { try { ByteArrayOutputStream o = new ByteArrayOutputStream(); o.write(1); new DataOutputStream(o).writeUTF(s); return add(o.toByteArray()); } catch (IOException e) { throw new Cannot("a name of " + name + " is too long"); } }
  int type(String c) { return add(entry(7, utf(c))); }
  int string(String s) { return add(entry(8, utf(s))); }
  int refTo(Ref r) { return add(entry(r.tag, type(r.owner), add(entry(12, utf(r.name), utf(r.desc))))); }
  int handle(int kind, int ref) { byte[] b = {15, (byte) kind, (byte) (ref >> 8), (byte) ref}; return add(b); }

  byte[] bytes() {
    ByteArrayOutputStream o = new ByteArrayOutputStream(), body = new ByteArrayOutputStream(); DataOutputStream d = new DataOutputStream(body);
    try {
      d.writeShort(access); d.writeShort(type(name)); d.writeShort(up == null ? 0 : type(up)); d.writeShort(faces.size()); for (String f : faces) d.writeShort(type(f));
      for (List<Member> l : List.of(fields, methods)) { d.writeShort(l.size()); for (Member m : l) { d.writeShort(m.access); d.writeShort(utf(m.name)); d.writeShort(utf(m.desc)); attrs(d, m.attrs); } } attrs(d, attrs);
      DataOutputStream h = new DataOutputStream(o); h.writeInt(0xCAFEBABE); h.writeShort(minor); h.writeShort(major); h.writeShort(pool.size()); for (byte[] b : pool) if (b != null) h.write(b); h.write(body.toByteArray()); return o.toByteArray();
    } catch (IOException e) { throw new UncheckedIOException(e); }
  }
  private void attrs(DataOutputStream d, List<Attr> l) throws IOException { d.writeShort(l.size()); for (Attr a : l) { d.writeShort(utf(a.name)); d.writeInt(a.data.length); d.write(a.data); } }

  /** How long each instruction is, by its number. 0 is one that says so itself. */
  private static int length(byte[] c, int i) {
    int op = c[i] & 255;
    if (op == 170 || op == 171) { int at = i + 4 - (i - 8 & 3); return op == 170 ? at + 12 + (s4(c, at + 8) - s4(c, at + 4) + 1) * 4 - i : at + 8 + s4(c, at + 4) * 8 - i; }
    if (op == 196) return (c[i + 1] & 255) == 132 ? 6 : 4;
    if (op == 16 || op == 18 || op >= 21 && op <= 25 || op >= 54 && op <= 58 || op == 169 || op == 188) return 2;
    if (op == 17 || op == 19 || op == 20 || op == 132 || op >= 153 && op <= 168 || op >= 178 && op <= 184 || op == 187 || op == 189 || op == 192 || op == 193 || op == 198 || op == 199) return 3;
    if (op == 197) return 4; if (op == 185 || op == 186 || op == 200 || op == 201) return 5; return 1;
  }
  interface Visitor { void at(byte[] code, int i, int op); }
  /** Goes through the instructions. `code` is what is in the attribute, in which they begin after eight bytes. */
  static void walk(byte[] code, Visitor v) { int end = 8 + s4(code, 4); for (int i = 8; i < end; i += length(code, i)) v.at(code, i, code[i] & 255); }

  /** The bootstrap methods that the code of one method uses. */
  List<Integer> boots(byte[] code) { List<Integer> l = new ArrayList<>(); walk(code, (c, i, op) -> { if (op == 186) l.add(u2(pool.get(u2(c, i + 1)), 1)); }); return l; }
}

/** What the map allows, but this virtual machine in this process cannot do. */
final class Cannot extends RuntimeException { Cannot(String s) { super(s); } }
