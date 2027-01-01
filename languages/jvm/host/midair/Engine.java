package midair;

/** The engine that all languages share (engine/README.md). */
final class Engine {
  static native byte[] open(byte[] json);
  static native byte[] read(boolean next, byte[] name);
  static native long begin(byte[] name);
  static native void more(long job);
  static native void less(long job);
  static native byte[] next();
  static native void did(long attempt, long deed, boolean ok, byte[] why);

  /** What it gives back starts with 1 if it went well. */
  static byte[] take(byte[] b) { byte[] r = java.util.Arrays.copyOfRange(b, 1, b.length); if (b[0] != 1) throw new IllegalStateException("midair: " + new String(r, java.nio.charset.StandardCharsets.UTF_8)); return r; }
}
