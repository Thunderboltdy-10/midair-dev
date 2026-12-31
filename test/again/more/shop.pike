string name = "ONE"; int price = 5;
int n, total; string token = String.string2hex(Stdio.File("/dev/urandom")->read(16));
string sale() { n++; total += price; Stdio.append_file("sales.txt", price + "\n"); int sold = `+(@(array(int)) (Stdio.read_file("sales.txt") / "\n" - ({ "" }))); return sprintf("{\"name\":\"%s\",\"n\":%d,\"total\":%d,\"sold\":%d,\"token\":\"%s\",\"luck\":0}", name, n, total, sold, token); }
void answer(Protocols.HTTP.Server.Request q, string b) { q->response_and_finish(([ "data": b, "type": "text/plain" ])); }
void ask(Protocols.HTTP.Server.Request q) { string b = sale(); if (q->not_query == "/slow") call_out(answer, 0.4, q, b); else answer(q, b); }
int main() { Protocols.HTTP.Server.Port(ask, (int) getenv("PORT")); return -1; }
