#include <iostream>
#include <vector>
#include <unistd.h>
struct Shop { std::vector<long> sold; __attribute__((noinline)) long price(long n){ return n*2; } virtual __attribute__((noinline)) void show(long n){ sold.push_back(price(n)); long t=0; for(auto x:sold)t+=x; std::cout<<"v1 "<<n<<" total "<<t<<std::endl; } };
int main(){ Shop*s=new Shop; for(long n=1;;n++){ s->show(n); usleep(100000); } }
