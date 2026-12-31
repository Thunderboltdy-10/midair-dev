// Where a program's things lie, and what else could differ from one life to the next.
#include <windows.h>
#include <stdio.h>
#include <stdlib.h>
#include <intrin.h>
static void show(void) { int x; char *k[200]; for (int i = 0; i < 200; i++) k[i] = malloc(40); void *big = malloc(3000000), *h = HeapCreate(0, 0, 0); LARGE_INTEGER q; QueryPerformanceCounter(&q); void *v = VirtualAlloc(0, 65536, 0x3000, 4);
  printf("pid %lu tid %lu stack %p first %p", GetCurrentProcessId(), GetCurrentThreadId(), &x, k[0]); unsigned long long s = 0; for (int i = 0; i < 200; i++) s = s * 31 + (k[i] - k[0]); printf(" order %llx big %p heap %p own %p other %p teb %p self %p handle %p", s, big, GetProcessHeap(), h, v, (void *)NtCurrentTeb(), (void *)show, CreateEventA(0, 0, 0, 0)); printf(" qpc %lld tick %lu\n", q.QuadPart, GetTickCount()); fflush(stdout); }
static DWORD WINAPI other(void *p) { show(); return 0; }
int main(void) { FILE *f = fopen("price.txt", "r"); int p = 0; if (f) { fscanf(f, "%d", &p); fclose(f); } printf("version %d\n", p); show(); HANDLE t = CreateThread(0, 0, other, 0, 0, 0); WaitForSingleObject(t, INFINITE); Sleep(1000); show(); Sleep(8000); printf("end\n"); return 0; }
