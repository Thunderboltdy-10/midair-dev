#include <arpa/inet.h>
#include <errno.h>
#include <poll.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/time.h>
#include <unistd.h>
#ifdef __linux__
#include <sys/timerfd.h>
#endif
static const char *name = "ONE"; static volatile sig_atomic_t alarms; static void on(int s) { alarms++; }
int main(void) {
  signal(SIGALRM, on); int s = socket(AF_INET, SOCK_STREAM, 0), o = 1, c, n; setsockopt(s, SOL_SOCKET, SO_REUSEADDR, &o, sizeof o); struct sockaddr_in a = {.sin_family = AF_INET, .sin_port = htons(atoi(getenv("PORT")))}; if (bind(s, (void *)&a, sizeof a) || listen(s, 9)) return 1;
  uint64_t rings = 0, ticks = 0, k; char q[4096], b[256], r[512];
#ifdef __linux__
  int t = timerfd_create(CLOCK_MONOTONIC, TFD_NONBLOCK), every = timerfd_create(CLOCK_MONOTONIC, TFD_NONBLOCK); timerfd_settime(every, 0, &(struct itimerspec){{0, 50000000}, {0, 50000000}}, 0);
#endif
  while ((c = accept(s, 0, 0)) >= 0 || errno == EINTR) while (c >= 0 && ((n = read(c, q, sizeof q - 1)) > 0 || n < 0 && errno == EINTR)) if (n > 0) {
    q[n] = 0; int ms = 0; long left = 0;
#ifdef __linux__
    if (sscanf(q, "GET /ring/%d", &ms) == 1) { struct itimerspec v; timerfd_settime(t, 0, &(struct itimerspec){{0, 0}, {ms / 1000, ms % 1000 * 1000000}}, 0); timerfd_gettime(t, &v); left = v.it_value.tv_sec * 1000 + v.it_value.tv_nsec / 1000000; struct pollfd p = {t, POLLIN}; while (poll(&p, 1, -1) < 0); if (read(t, &k, 8) == 8) rings += k; }
#endif
    if (sscanf(q, "GET /alarm/%d", &ms) == 1) { int was = alarms; sigset_t none, all, old; sigemptyset(&none); sigemptyset(&all); sigaddset(&all, SIGALRM); sigprocmask(SIG_BLOCK, &all, &old); struct itimerval v = {{0, 0}, {ms / 1000, ms % 1000 * 1000}}; setitimer(ITIMER_REAL, &v, 0); getitimer(ITIMER_REAL, &v); left = v.it_value.tv_sec * 1000 + v.it_value.tv_usec / 1000; while (alarms == was) sigsuspend(&none); sigprocmask(SIG_SETMASK, &old, 0); }
#ifdef __linux__
    if (read(every, &k, 8) == 8) ticks += k;
#endif
    n = snprintf(b, sizeof b, "{\"name\":\"%s\",\"rings\":%d,\"alarms\":%d,\"ticks\":%d,\"left\":%ld}", name, (int)rings, (int)alarms, (int)ticks, left); n = snprintf(r, sizeof r, "HTTP/1.1 200 OK\r\ncontent-length: %d\r\n\r\n%s", n, b); if (write(c, r, n) < 0) break;
  }
}
