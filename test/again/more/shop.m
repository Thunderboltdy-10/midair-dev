#import <objc/objc.h>
#import <objc/runtime.h>
#include <arpa/inet.h>
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <unistd.h>
static const char *name = "ONE"; static const int price = 5; static char token[33]; static pthread_mutex_t m = PTHREAD_MUTEX_INITIALIZER;
__attribute__((objc_root_class)) @interface Shop { Class isa; int n, total; } + (id)make; - (int)sale:(char *)to; @end
@implementation Shop + (id)make { return class_createInstance(self, 0); }
- (int)sale:(char *)to { pthread_mutex_lock(&m); n++; total += price; FILE *f = fopen("sales.txt", "a"); fprintf(f, "%d\n", price); fclose(f); int x, sold = 0; f = fopen("sales.txt", "r"); while (fscanf(f, "%d", &x) == 1) sold += x; fclose(f); int k = sprintf(to, "{\"name\":\"%s\",\"n\":%d,\"total\":%d,\"sold\":%d,\"token\":\"%s\",\"luck\":0}", name, n, total, sold, token); pthread_mutex_unlock(&m); return k; } @end
static Shop *shop;
static void *serve(void *p) { int s = (int)(long)p; char q[4096], b[512], r[700]; for (ssize_t k; (k = recv(s, q, sizeof q, 0)) > 0;) { int n = [shop sale:b]; if (!strncmp(q, "GET /slow", 9)) usleep(400000); n = sprintf(r, "HTTP/1.1 200 OK\r\ncontent-length: %d\r\n\r\n%s", n, b); send(s, r, n, MSG_NOSIGNAL); } close(s); return 0; }
int main(void) { unsigned char x[16]; FILE *f = fopen("/dev/urandom", "r"); if (fread(x, 1, 16, f) != 16) return 1; fclose(f); for (int i = 0; i < 16; i++) sprintf(token + 2 * i, "%02x", x[i]); shop = [Shop make]; int l = socket(AF_INET, SOCK_STREAM, 0), one = 1; setsockopt(l, SOL_SOCKET, SO_REUSEADDR, &one, 4); struct sockaddr_in a = {.sin_family = AF_INET, .sin_port = htons(atoi(getenv("PORT")))}; bind(l, (void *)&a, sizeof a); listen(l, 64); for (;;) { int s = accept(l, 0, 0); pthread_t t; pthread_create(&t, 0, serve, (void *)(long)s); pthread_detach(t); } }
