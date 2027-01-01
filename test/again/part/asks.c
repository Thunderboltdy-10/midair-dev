// A part that somebody else's program takes in. It asks the system with instructions of its own, past the system's library.
#include <stddef.h>
static long ask(long n, long a, long b, long c, long d, long e, long f) {
#if defined(__x86_64__)
  register long r10 __asm__("r10") = d, r8 __asm__("r8") = e, r9 __asm__("r9") = f; long r; __asm__ volatile("syscall" : "=a"(r) : "a"(n), "D"(a), "S"(b), "d"(c), "r"(r10), "r"(r8), "r"(r9) : "rcx", "r11", "memory"); return r;
#elif defined(__aarch64__)
  register long x8 __asm__("x8") = n, x0 __asm__("x0") = a, x1 __asm__("x1") = b, x2 __asm__("x2") = c, x3 __asm__("x3") = d, x4 __asm__("x4") = e, x5 __asm__("x5") = f; __asm__ volatile("svc 0" : "+r"(x0) : "r"(x8), "r"(x1), "r"(x2), "r"(x3), "r"(x4), "r"(x5) : "memory"); return x0;
#endif
}
#if defined(__x86_64__)
enum { OPEN = 257, MOVE = 316, READ = 0, WRITE = 1, CLOSE = 3, CHANCE = 318, MORE = 02000 };
#else
enum { OPEN = 56, MOVE = 276, READ = 63, WRITE = 64, CLOSE = 57, CHANCE = 278, MORE = 02000 };
#endif
/// Adds to a file.
int add(const char *to, const char *b, size_t n) { long f = ask(OPEN, -100, (long)to, 1 | 0100 | MORE, 0644, 0, 0); if (f < 0) return f; long r = ask(WRITE, f, (long)b, n, 0, 0, 0); ask(CLOSE, f, 0, 0, 0, 0, 0); return r; }
/// Writes a file under another name first.
int put(const char *by, const char *to, const char *b, size_t n) { long f = ask(OPEN, -100, (long)by, 1 | 0100 | 01000, 0644, 0, 0); if (f < 0) return f; ask(WRITE, f, (long)b, n, 0, 0, 0); ask(CLOSE, f, 0, 0, 0, 0, 0); return ask(MOVE, -100, (long)by, -100, (long)to, 0, 0); }
int get(const char *from, char *b, size_t n) { long f = ask(OPEN, -100, (long)from, 0, 0, 0, 0); if (f < 0) return f; long r = ask(READ, f, (long)b, n, 0, 0, 0); ask(CLOSE, f, 0, 0, 0, 0, 0); return r; }
int chance(char *b, size_t n) { return ask(CHANCE, (long)b, n, 0, 0, 0, 0); }
