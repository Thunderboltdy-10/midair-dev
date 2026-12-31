// The same as the others, with the less usual ways to name a file. With -DOWN the program asks the system with instructions of its own.
#define _GNU_SOURCE
#include <arpa/inet.h>
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <unistd.h>
#ifdef OWN
static long own(long n, long a, long b, long c, long d, long e, long f) {
#ifdef __x86_64__
  register long r10 __asm__("r10") = d, r8 __asm__("r8") = e, r9 __asm__("r9") = f; __asm__ volatile("syscall" : "+a"(n) : "D"(a), "S"(b), "d"(c), "r"(r10), "r"(r8), "r"(r9) : "rcx", "r11", "memory"); a = n;
#else
  register long x8 __asm__("x8") = n, x0 __asm__("x0") = a, x1 __asm__("x1") = b, x2 __asm__("x2") = c, x3 __asm__("x3") = d, x4 __asm__("x4") = e, x5 __asm__("x5") = f; __asm__ volatile("svc 0" : "+r"(x0) : "r"(x8), "r"(x1), "r"(x2), "r"(x3), "r"(x4), "r"(x5) : "memory"); a = x0;
#endif
  if ((unsigned long)a > -4096ul) { errno = -a; return -1; } return a;
}
#define ASK(n, a, b, c, d, e) own(n, (long)(a), (long)(b), (long)(c), (long)(d), (long)(e), 77)
#define openat(a, b, c, d) ASK(SYS_openat, a, b, c, d, 0)
#define mkdirat(a, b, c) ASK(SYS_mkdirat, a, b, c, 0, 0)
#define renameat(a, b, c, d) ASK(SYS_renameat, a, b, c, d, 99)
#define renameat2(a, b, c, d, e) ASK(SYS_renameat2, a, b, c, d, e)
#define linkat(a, b, c, d, e) ASK(SYS_linkat, a, b, c, d, e)
#define unlinkat(a, b, c) ASK(SYS_unlinkat, a, b, c, 0, 0)
#define symlinkat(a, b, c) ASK(SYS_symlinkat, a, b, c, 0, 0)
#define readlinkat(a, b, c, d) ASK(SYS_readlinkat, a, b, c, d, 0)
#endif
static const char *version = "ONE"; static int n; enum { HERE = AT_FDCWD };
static int put(const char *p, const char *s, int how) { int f = openat(HERE, p, O_WRONLY | O_CREAT | O_CLOEXEC | how, 0644); if (f < 0) return -1; int r = write(f, s, strlen(s)) < 0; close(f); return r; }
static int order(const void *a, const void *b) { return strcmp(*(char **)a, *(char **)b); }
static void tree(const char *d, char *o) { DIR *x = opendir(d); struct dirent *e; char *l[64]; int k = 0; while ((e = readdir(x))) if (e->d_name[0] != '.' && strncmp(e->d_name, "app", 3)) l[k++] = strdup(e->d_name); closedir(x); qsort(l, k, sizeof *l, order);
  for (int i = 0; i < k; i++) { char p[600], b[200] = ""; snprintf(p, 600, "%s/%s", d, l[i]); struct stat s; if (stat(p, &s)) { strcat(o, l[i]); strcat(o, "? "); } else if (S_ISDIR(s.st_mode)) { strcat(strcat(o, l[i]), "("); tree(p, o); strcat(o, ") "); } else { int f = openat(HERE, p, O_RDONLY, 0); if (f >= 0 && read(f, b, 199) >= 0) close(f); strcat(strcat(strcat(strcat(o, l[i]), ":"), b), " "); } free(l[i]); } }
static int step(int k, char *said) { char b[200] = ""; int f, r; switch (k) {
  case 0: mkdirat(HERE, "data", 0755); put("kept.txt", version, O_APPEND); return put("data/a.txt", version, O_TRUNC);
  case 1: mkdirat(HERE, "data/one", 0755); snprintf(b, 200, "%s%d", version, n); return put("data/one/x", b, O_TRUNC);
  case 2: snprintf(b, 200, "data/%s1", version); return renameat(HERE, "data/one", HERE, b);
  case 3: f = openat(HERE, "data", O_TMPFILE | O_RDWR | O_CLOEXEC, 0644); if (f < 0 || write(f, version, 3) != 3) return -1; snprintf(b, 200, "/proc/self/fd/%d", f); r = linkat(HERE, b, HERE, "data/nameless", AT_SYMLINK_FOLLOW); close(f); return r;
  case 4: put("there/new", version, O_TRUNC); return renameat2(HERE, "there", HERE, "gone", RENAME_NOREPLACE);
  case 5: unlinkat(HERE, "gone/old", 0); symlinkat("a.txt", HERE, "data/link"); f = readlinkat(HERE, "data/link", b, 199); strcpy(said, f < 0 ? "none" : b); return f < 0 ? -1 : 0;
  case 6: linkat(HERE, "data/a.txt", HERE, "data/hard", 0); return put("data/hard", "+", O_APPEND);
  default: put("w", version, O_TRUNC); return renameat2(HERE, "w", HERE, "data/a.txt", RENAME_NOREPLACE); } }
int main(void) { int l = socket(AF_INET, SOCK_STREAM, 0), one = 1; setsockopt(l, SOL_SOCKET, SO_REUSEADDR, &one, 4); struct sockaddr_in a = {.sin_family = AF_INET, .sin_port = htons(atoi(getenv("PORT")))}; bind(l, (void *)&a, sizeof a); listen(l, 64);
  for (;;) { int s = accept(l, 0, 0); char q[4096]; if (recv(s, q, 4096, 0) > 0) { static char o[1 << 16], w[1 << 16]; char said[200] = ""; n++; errno = 0; int r = step((n - 1) % 8, said), e = r ? errno : 0; sprintf(o, "%s %d %d %s ", version, n, e, said); tree(".", o); int k = sprintf(w, "HTTP/1.1 200 OK\r\ncontent-length: %zu\r\nconnection: close\r\n\r\n%s", strlen(o), o); send(s, w, k, MSG_NOSIGNAL); } close(s); } }
