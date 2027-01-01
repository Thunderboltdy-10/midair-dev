import std.stdio, core.thread; pragma(inline,false) long price(long n){ return n*2; } class Shop { long[] sold; pragma(inline,false) void show(long n){ sold~=price(n); long t=0; foreach(x;sold)t+=x; writeln("v1 ",n," total ",t); stdout.flush(); } }
void main(){ auto s=new Shop; for(long n=1;;n++){ s.show(n); Thread.sleep(100.msecs); } }
