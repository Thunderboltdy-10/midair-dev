#ifdef _WIN32
#include <winsock2.h>
static int start = [] { WSADATA w; return WSAStartup(0x202, &w); }();
#else
#include <arpa/inet.h>
#include <sys/socket.h>
#endif
#include <csignal>
#include <fstream>
#include <mutex>
#include <random>
#include <string>
#include <thread>
#include <unistd.h>
#ifdef _WIN32
#define close closesocket
#define MSG_NOSIGNAL 0
#endif
using namespace std; const string name = "ONE"; const int price = 5; int n, total; string token; mutex m;
string sale() { lock_guard<mutex> g(m); n++; total += price; ofstream("sales.txt", ios::app) << price << "\n"; int sold = 0, x; ifstream f("sales.txt"); while (f >> x) sold += x;
  return "{\"name\":\"" + name + "\",\"n\":" + to_string(n) + ",\"total\":" + to_string(total) + ",\"sold\":" + to_string(sold) + ",\"token\":\"" + token + "\",\"luck\":0}"; }
void serve(int s) { string held; char b[4096]; for (;;) { size_t end; while ((end = held.find("\r\n\r\n")) == string::npos) { ssize_t k = recv(s, b, sizeof b, 0); if (k <= 0) { close(s); return; } held.append(b, k); }
    string q = held.substr(0, end), r = sale(); held.erase(0, end + 4); if (!q.compare(0, 9, "GET /slow")) this_thread::sleep_for(chrono::milliseconds(400)); r = "HTTP/1.1 200 OK\r\ncontent-length: " + to_string(r.size()) + "\r\n\r\n" + r; send(s, r.data(), r.size(), MSG_NOSIGNAL); } }
int main() { random_device d; for (int i = 0; i < 4; i++) token += to_string(d()); int l = socket(AF_INET, SOCK_STREAM, 0), one = 1; setsockopt(l, SOL_SOCKET, SO_REUSEADDR, (char *)&one, 4); sockaddr_in a{}; a.sin_family = AF_INET; a.sin_port = htons(stoi(getenv("PORT"))); ::bind(l, (sockaddr *)&a, sizeof a); listen(l, 64); for (;;) thread(serve, accept(l, 0, 0)).detach(); }
