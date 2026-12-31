#include <netinet/in.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
/* A program that has the system's own programs do part of its work: they write a line for every visit, and count the lines. */
int main(void) {
  int s = socket(AF_INET, SOCK_STREAM, 0), one = 1, n = 0; setsockopt(s, SOL_SOCKET, SO_REUSEADDR, &one, sizeof one);
  struct sockaddr_in a = {0}; a.sin_family = AF_INET; a.sin_addr.s_addr = htonl(INADDR_LOOPBACK); a.sin_port = htons(atoi(getenv("PORT"))); if (bind(s, (void *)&a, sizeof a) || listen(s, 9)) return 1;
  for (;;) {
    int c = accept(s, 0, 0); char b[4096], l[64] = "", o[256]; if (c < 0) continue; if (read(c, b, sizeof b) <= 0) { close(c); continue; }
    int e = system("echo visit >> visits.txt; exit 3"); FILE *w = popen("cat >> piped.txt", "w"); fputs("piped\n", w); pclose(w);
    FILE *f = popen("wc -l < visits.txt | tr -d ' '", "r"); fgets(l, sizeof l, f); l[strcspn(l, "\n")] = 0; int r = pclose(f);
    int k = snprintf(o, sizeof o, "ONE %d %s %d %d", ++n, l, e >> 8, r); dprintf(c, "HTTP/1.1 200 OK\r\nconnection: close\r\ncontent-length: %d\r\n\r\n%s", k, o); close(c);
  }
}
