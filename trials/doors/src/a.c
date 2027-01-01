#include <stdio.h>
#include <unistd.h>
static long total; __attribute__((noinline)) long price(long n){ return n*2; } __attribute__((noinline)) void show(long n){ total+=price(n); printf("v1 %ld total %ld\n",n,total); fflush(stdout); }
int main(){ for(long n=1;;n++){ show(n); usleep(100000); } }
