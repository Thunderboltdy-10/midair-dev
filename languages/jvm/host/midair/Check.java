package midair;

import java.nio.file.*;
import java.util.*;

/** For the developer: can a program of the old version, with everything loaded, become the new one? Files: what is known of the old one and its archive, the same of the new one, and what has to wait. */
public final class Check {
  public static void main(String[] a) throws Exception {
    Program p = new Program(new Image(Files.readAllBytes(Path.of(a[0])), Files.readAllBytes(Path.of(a[1])))); Image to = new Image(Files.readAllBytes(Path.of(a[2])), Files.readAllBytes(Path.of(a[3])));
    Set<String> waits = new HashSet<>(); for (Object w : (List<?>) Json.read(Files.readString(Path.of(a[4])))) waits.add((String) w); Map<String, byte[]> all = new HashMap<>();
    try { for (String f : new TreeSet<>(p.image.files.keySet())) if (f.endsWith(".class") && !f.startsWith("META-INF/") && !f.endsWith("module-info.class")) { String n = f.substring(0, f.length() - 6); all.put(n, p.first(n)); } Program.Step t = p.step(to, waits); all.putAll(t.define); all.putAll(t.replace); Main.examine(Check.class.getClassLoader(), all); System.out.print("ok"); } catch (Cannot e) { System.out.print(e.getMessage()); }
  }
}
