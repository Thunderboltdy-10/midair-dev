// Brings no library of its own system along, and starts itself once more, as some do. Then it makes a folder that nobody else knows, puts the program in
// there and runs it, as `go run` does. Whoever it starts gets names for its files that nobody else has.
#define _GNU_SOURCE
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/wait.h>
#include <unistd.h>
static int ended(pid_t p) { int s; return waitpid(p, &s, 0) == p && WIFEXITED(s) ? WEXITSTATUS(s) : 99; }
int main(int n, char **a) {
  if (n > 1 && !strcmp(a[1], "names")) { char t[3][32]; for (int i = 0; i < 3; i++) { strcpy(t[i], "/tmp/through-XXXXXX"); int f = mkstemp(t[i]); if (f < 0) return 4; close(f); } sleep(1); for (int i = 0; i < 3; i++) unlink(t[i]); return 0; }
  if (n < 2) { execl("/proc/self/exe", a[0], "again", NULL); return 5; }
  pid_t p[3]; for (int i = 0; i < 3; i++) if (!(p[i] = fork())) { execl("./names", "./names", "names", NULL); perror("./names"); _exit(6); }
  for (int i = 0; i < 3; i++) { int e = ended(p[i]); if (e) { fprintf(stderr, "no name for a file: %d\n", e); return e; } }
  char d[] = "/tmp/through-XXXXXX", c[200]; if (!mkdtemp(d)) return 7; snprintf(c, sizeof c, "cp app %s/app", d); if (system(c)) return 8; snprintf(c, sizeof c, "%s/app", d);
  // As soon as it runs, nobody finds it there any more.
  int f[2]; if (pipe2(f, O_CLOEXEC)) return 10; pid_t q = fork(); if (!q) { execl(c, c, NULL); _exit(9); } close(f[1]); char x; if (read(f[0], &x, 1)) return 11; unlink(c); rmdir(d); return ended(q);
}
