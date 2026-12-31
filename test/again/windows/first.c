#include <winsock2.h>
#include <windows.h>
#include <stdio.h>
#include <time.h>
int main(){ WSADATA w; WSAStartup(0x202,&w); SOCKET s=socket(2,1,0); struct sockaddr_in a={0}; a.sin_family=2; a.sin_port=htons(atoi(getenv("PORT"))); bind(s,(void*)&a,sizeof a); listen(s,5); int n=0; printf("up %d\n", (int)time(0)); fflush(stdout);
 for(;;){ SOCKET c=accept(s,0,0); char b[2000]; int k; while((k=recv(c,b,2000,0))>0){ n++; Sleep(100); FILE*f=fopen("price.txt","r"); int p=0; if(f){fscanf(f,"%d",&p); fclose(f);} char o[200],h[300]; int m=sprintf(o,"{\"n\":%d,\"p\":%d,\"t\":%d}",n,p,(int)GetTickCount()); int q=sprintf(h,"HTTP/1.1 200 OK\r\ncontent-length: %d\r\n\r\n%s",m,o); send(c,h,q,0);} closesocket(c);} }
