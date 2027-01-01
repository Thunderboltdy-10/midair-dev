// How long a Mac really takes for very short waits, and for telling about a program's threads: midair's speed there depends on that.
//   cc -o naps naps.c && ./naps
#include <libproc.h>
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/event.h>
#include <time.h>
#include <unistd.h>
#include <mach/mach.h>
#include <mach/mach_time.h>
#include <mach/thread_policy.h>
static double now(void) { return clock_gettime_nsec_np(CLOCK_UPTIME_RAW) / 1e3; }
static int by(const void *a, const void *b) { double x = *(double *)a - *(double *)b; return x < 0 ? -1 : x > 0; }
static void tell(const char *what, double *t, int n) { qsort(t, n, sizeof *t, by); printf("%-44s half within %6.1f us, nine in ten within %7.1f, the longest %8.1f\n", what, t[n / 2], t[n * 9 / 10], t[n - 1]); }
static void *idle(void *x) { for (;;) sleep(100); return x; }
#define MANY 1000
#define TIME(what, ...) do { static double t[MANY]; for (int i = 0; i < MANY; i++) { double a = now(); __VA_ARGS__; t[i] = now() - a; } tell(what, t, MANY); } while (0)
static void all(const char *how) {
  printf("%s\n", how); int q = kqueue(); struct kevent e; struct timespec s = {0, 12000}, l = {0, 40000};
  TIME("nanosleep for 12 us", nanosleep(&s, 0)); TIME("nanosleep for 40 us", nanosleep(&l, 0)); TIME("kevent for 12 us", kevent(q, 0, 0, &e, 1, &s)); TIME("kevent for 40 us", kevent(q, 0, 0, &e, 1, &l)); TIME("mach_wait_until in 12 us", mach_wait_until(mach_absolute_time() + 12000)); TIME("kevent for nothing", struct timespec z = {0, 0}; kevent(q, 0, 0, &e, 1, &z));
}
int main(void) {
  pthread_t t[11]; for (int i = 0; i < 11; i++) pthread_create(&t[i], 0, idle, 0);
  all("as it is"); uint64_t ids[64]; struct proc_threadinfo f; struct proc_taskinfo k; int kids[256];
  TIME("which threads there are", proc_pidinfo(getpid(), 28, 0, ids, sizeof ids)); int n = proc_pidinfo(getpid(), 28, 0, ids, sizeof ids) / 8; printf("%d threads\n", n); TIME("what one thread does", proc_pidinfo(getpid(), 15, ids[1], &f, sizeof f)); TIME("what the whole program does", proc_pidinfo(getpid(), PROC_PIDTASKINFO, 0, &k, sizeof k)); TIME("whom it has started", proc_listchildpids(getpid(), kids, sizeof kids));
  // A thread that has to be on time may say so.
  mach_timebase_info_data_t b; mach_timebase_info(&b); double u = 1e3 * b.denom / b.numer; struct thread_time_constraint_policy p = {.period = 0, .computation = 50 * u, .constraint = 100 * u, .preemptible = 1}; printf("%d\n", thread_policy_set(mach_thread_self(), THREAD_TIME_CONSTRAINT_POLICY, (thread_policy_t)&p, THREAD_TIME_CONSTRAINT_POLICY_COUNT)); all("as one that has to be on time"); return 0;
}
