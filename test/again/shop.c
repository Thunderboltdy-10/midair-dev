#ifdef _WIN32
#define _CRT_RAND_S
#include <winsock2.h>
#else
#include <arpa/inet.h>
#endif
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>
#ifdef _WIN32
#define read(s, b, n) recv(s, b, n, 0)
#define write(s, b, n) send(s, b, n, 0)
#define close closesocket
#endif
static const char *name = "ONE"; static int price = 5, n, total; static unsigned long token; static pthread_mutex_t m = PTHREAD_MUTEX_INITIALIZER;
static void *serve(void *p) {
  int c = (int)(size_t)p; char q[4096], b[512], r[1024];
  while (read(c, q, sizeof q) > 0) {
    pthread_mutex_lock(&m); n++; total += price; FILE *f = fopen("sales.txt", "a"); fprintf(f, "%d\n", price); fclose(f); int x, sold = 0; f = fopen("sales.txt", "r"); while (fscanf(f, "%d", &x) == 1) sold += x; fclose(f);
    int k = snprintf(b, sizeof b, "{\"name\":\"%s\",\"n\":%d,\"total\":%d,\"sold\":%d,\"token\":\"%lx\",\"luck\":%d}", name, n, total, sold, token, rand()); pthread_mutex_unlock(&m);
    if (!strncmp(q, "GET /slow", 9)) nanosleep(&(struct timespec){0, 400000000}, 0);
    k = snprintf(r, sizeof r, "HTTP/1.1 200 OK\r\ncontent-length: %d\r\n\r\n%s", k, b); if (write(c, r, k) < 0) break;
  }
  close(c); return 0;
}
int main(void) {
#ifdef _WIN32
  WSADATA w; unsigned r; if (WSAStartup(0x202, &w) || rand_s(&r)) return 1; token = r;
#else
  FILE *f = fopen("/dev/urandom", "r"); if (!f || fread(&token, sizeof token, 1, f) != 1) return 1; fclose(f);
#endif
  srand(time(0));
  int s = socket(AF_INET, SOCK_STREAM, 0), o = 1; setsockopt(s, SOL_SOCKET, SO_REUSEADDR, (void *)&o, sizeof o); struct sockaddr_in a = {.sin_family = AF_INET, .sin_port = htons(atoi(getenv("PORT")))}; if (bind(s, (void *)&a, sizeof a) || listen(s, 99)) return perror("listen"), 1;
  for (;;) { pthread_t t; pthread_create(&t, 0, serve, (void *)(size_t)accept(s, 0, 0)); pthread_detach(t); }
}
