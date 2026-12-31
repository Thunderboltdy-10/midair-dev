#ifdef _WIN32
#include <winsock2.h>
#else
#include <netinet/in.h>
#endif
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#ifdef _WIN32
#define SAY "echo visit>>visits.txt& exit 3"
#define PIPE "sort >> piped.txt"
#define COUNT "find /c /v \"\" < visits.txt"
#define CODE(e) (e)
#define read(s, b, n) recv(s, b, n, 0)
#define close closesocket
#else
#define SAY "echo visit >> visits.txt; exit 3"
#define PIPE "cat >> piped.txt"
#define COUNT "wc -l < visits.txt | tr -d ' '"
#define CODE(e) ((e) >> 8)
#endif
/* A program that has the system's own programs do part of its work: they write a line for every visit, and count the lines. */
int main(void) {
#ifdef _WIN32
  WSADATA d; WSAStartup(0x202, &d);
#endif
  int s = socket(AF_INET, SOCK_STREAM, 0), one = 1, n = 0; setsockopt(s, SOL_SOCKET, SO_REUSEADDR, (void *)&one, sizeof one);
  struct sockaddr_in a = {0}; a.sin_family = AF_INET; a.sin_addr.s_addr = htonl(INADDR_LOOPBACK); a.sin_port = htons(atoi(getenv("PORT"))); if (bind(s, (void *)&a, sizeof a) || listen(s, 9)) return 1;
  for (;;) {
    int c = accept(s, 0, 0); char b[4096], l[64] = "", o[256]; if (c < 0) continue; if (read(c, b, sizeof b) <= 0) { close(c); continue; }
    int e = system(SAY); FILE *w = popen(PIPE, "w"); fputs("piped\n", w); pclose(w);
    FILE *f = popen(COUNT, "r"); fgets(l, sizeof l, f); l[strcspn(l, "\n")] = 0; int r = pclose(f);
    char h[512]; int k = snprintf(o, sizeof o, "ONE %d %s %d %d", ++n, l, CODE(e), r); k = snprintf(h, sizeof h, "HTTP/1.1 200 OK\r\nconnection: close\r\ncontent-length: %d\r\n\r\n%s", k, o); send(c, h, k, 0); close(c);
  }
}
