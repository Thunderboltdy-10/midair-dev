// Wren is made to live inside other programs and comes without one of its own. This is the smallest there is.
#include <stdio.h>
#include <stdlib.h>
#include "wren.h"
static void say(WrenVM* v, const char* t) { fputs(t, stdout); }
static void err(WrenVM* v, WrenErrorType t, const char* m, int l, const char* s) { fprintf(stderr, "[%s:%d] %s\n", m ? m : "", l, s); }
int main(int n, char** a) {
  FILE* f = fopen(a[1], "rb"); if (!f) return 2; fseek(f, 0, SEEK_END); long z = ftell(f); rewind(f); char* s = malloc(z + 1); s[fread(s, 1, z, f)] = 0;
  WrenConfiguration c; wrenInitConfiguration(&c); c.writeFn = say; c.errorFn = err; WrenVM* v = wrenNewVM(&c); int r = wrenInterpret(v, "main", s); fflush(stdout); return r;
}
