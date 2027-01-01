package midair;

import java.util.*;

/** Reads JSON: maps, lists, texts, numbers as Double, true, false and null. */
final class Json {
  private final String s; private int i;
  private Json(String s) { this.s = s; }
  static Object read(String s) { Json j = new Json(s); Object o = j.value(); j.space(); if (j.i != s.length()) throw j.bad(); return o; }
  private RuntimeException bad() { return new IllegalArgumentException("midair: JSON cannot be read at " + i); }
  private void space() { while (i < s.length() && s.charAt(i) <= ' ') i++; }
  private char peek() { space(); if (i >= s.length()) throw bad(); return s.charAt(i); }
  private boolean is(char c) { if (peek() != c) return false; i++; return true; }
  private Object value() {
    char c = peek();
    if (is('{')) { Map<String, Object> m = new LinkedHashMap<>(); if (is('}')) return m; do { if (peek() != '"') throw bad(); String k = (String) value(); if (!is(':')) throw bad(); m.put(k, value()); } while (is(',')); if (!is('}')) throw bad(); return m; }
    if (is('[')) { List<Object> l = new ArrayList<>(); if (is(']')) return l; do l.add(value()); while (is(',')); if (!is(']')) throw bad(); return l; }
    if (is('"')) {
      StringBuilder b = new StringBuilder();
      for (;;) { if (i >= s.length()) throw bad(); c = s.charAt(i++); if (c == '"') return b.toString(); if (c != '\\') { b.append(c); continue; } c = s.charAt(i++); int k = "bfnrt".indexOf(c); if (k >= 0) b.append("\b\f\n\r\t".charAt(k)); else if (c == 'u') { b.append((char) Integer.parseInt(s.substring(i, i + 4), 16)); i += 4; } else b.append(c); }
    }
    for (String w : new String[] {"true", "false", "null"}) if (s.startsWith(w, i)) { i += w.length(); return w.equals("null") ? null : (Object) w.equals("true"); }
    int from = i; while (i < s.length() && "+-.eE0123456789".indexOf(s.charAt(i)) >= 0) i++; if (from == i) throw bad(); return Double.valueOf(s.substring(from, i));
  }
}
