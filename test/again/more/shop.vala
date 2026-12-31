const string NAME = "ONE"; const int price = 5;
int n; int total; string token;
string sale () { try { n++; total += price; var f = File.new_for_path ("sales.txt"); var o = f.append_to (FileCreateFlags.NONE); o.write (@"$price\n".data); o.close (); string all; FileUtils.get_contents ("sales.txt", out all); int sold = 0; foreach (var l in all.strip ().split ("\n")) sold += int.parse (l);
  return @"{\"name\":\"$NAME\",\"n\":$n,\"total\":$total,\"sold\":$sold,\"token\":\"$token\",\"luck\":0}"; } catch (Error e) { return e.message; } }
int main () {
  token = Uuid.string_random (); var s = new Soup.Server ("server-header", "shop"); s.add_handler (null, (s, m, path, q) => { var b = sale (); m.set_status (200, null); if (path == "/slow") { m.pause (); Timeout.add (400, () => { m.set_response ("text/plain", Soup.MemoryUse.COPY, b.data); m.unpause (); return false; }); } else m.set_response ("text/plain", Soup.MemoryUse.COPY, b.data); });
  try { s.listen_all (int.parse (Environment.get_variable ("PORT")), 0); } catch (Error e) { return 1; } new MainLoop ().run (); return 0; }
