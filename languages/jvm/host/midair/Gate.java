package midair;

import java.nio.charset.StandardCharsets;
import java.util.concurrent.ConcurrentHashMap;

/** What is called from outside passes here when it begins and when it is over. What it calls itself belongs to it. */
public final class Gate {
  private static final ThreadLocal<long[]> MINE = new ThreadLocal<>();
  private static final ConcurrentHashMap<String, byte[][]> NAMES = new ConcurrentHashMap<>();
  private static byte[][] split(String names) { String[] l = names.split("\n"); byte[][] r = new byte[l.length][]; for (int i = 0; i < l.length; i++) r[i] = ("server:" + l[i]).getBytes(StandardCharsets.UTF_8); return r; }

  public static long begin(String names) {
    if (MINE.get() != null) return 0;
    byte[][] n = NAMES.computeIfAbsent(names, Gate::split); long[] jobs = new long[n.length];
    MINE.set(jobs); for (int i = 0; i < n.length; i++) jobs[i] = Engine.begin(n[i]); return 1;
  }
  public static void end(long mine) { if (mine == 0) return; long[] jobs = MINE.get(); MINE.remove(); for (long j : jobs) Engine.less(j); }
}
