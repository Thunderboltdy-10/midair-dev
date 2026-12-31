// Where a program's things lie, and what else could differ from one life to the next.
#include <windows.h>
#include <stdio.h>
#include <stdlib.h>
#include <intrin.h>
static void show(void) { int x; char *k[200]; for (int i = 0; i < 200; i++) k[i] = malloc(40); void *big = malloc(3000000), *h = HeapCreate(0, 0, 0); LARGE_INTEGER q; QueryPerformanceCounter(&q); void *v = VirtualAlloc(0, 65536, 0x3000, 4);
  printf("pid %lu tid %lu stack %p first %p", GetCurrentProcessId(), GetCurrentThreadId(), &x, k[0]); unsigned long long s = 0; for (int i = 0; i < 200; i++) s = s * 31 + (k[i] - k[0]); printf(" order %llx big %p heap %p own %p other %p teb %p self %p handle %p", s, big, GetProcessHeap(), h, v, (void *)NtCurrentTeb(), (void *)show, CreateEventA(0, 0, 0, 0)); printf(" qpc %lld tick %lu\n", q.QuadPart, GetTickCount()); fflush(stdout); }
static DWORD WINAPI other(void *p) { show(); return 0; }
static void heap(void) { static PROCESS_HEAP_ENTRY all[20000]; static char text[20000][25]; int n = 0; PROCESS_HEAP_ENTRY e = { 0 }; HANDLE h = GetProcessHeap(); while (n < 20000 && HeapWalk(h, &e)) all[n++] = e;
  for (int i = 0; i < n; i++) if (all[i].wFlags & PROCESS_HEAP_ENTRY_BUSY) { unsigned char *d = all[i].lpData; int k = all[i].cbData < 48 ? all[i].cbData : 48, o = 0; for (int j = 0; j < k && o < 24; j++) if (d[j] > 32 && d[j] < 127) text[i][o++] = d[j]; }
  for (int i = 0; i < n; i++) printf("heap %05llx %lu %x %s\n", (unsigned long long)((char *)all[i].lpData - (char *)h), all[i].cbData, all[i].wFlags, text[i]); fflush(stdout); }
int main(void) { if (getenv("WHERE_HEAP")) heap(); FILE *f = fopen("price.txt", "r"); int p = 0; if (f) { fscanf(f, "%d", &p); fclose(f); } printf("version %d\n", p); show(); HANDLE t = CreateThread(0, 0, other, 0, 0, 0); WaitForSingleObject(t, INFINITE); Sleep(1000); show(); Sleep(8000); printf("end\n"); return 0; }
