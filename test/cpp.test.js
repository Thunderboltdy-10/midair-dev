// A running C++ program takes updates: every version is built with Microsoft's compiler, the first one is started and
// the others are brought into it while it runs. It is told what to do through its input and says what it knows.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { folder, kit, start } from './native-kit.js';
import { able, builder, FLAGS } from './cpp-kit.js';

const skip = !able && 'needs the C++ build tools on Windows, clang (MIDAIR_CLANG says where) and cargo', dir = folder('midair-cpp-'), build = builder(dir), { release, live } = kit(dir, build);
const answer = (body, more = '') => `struct App { ${more} std::string answer(const std::string& l) { ${body} } };`;

describe('c++', { concurrency: 5 }, () => {
test('new code works with the variables, thread variables, statics and objects that are there', { skip }, async () => {
  const v = (n, area) => `static int calls = 0; int total = 100; thread_local int depth = 0; static std::vector<std::string> seen; namespace { __declspec(noinline) int hidden(int x) { static int kept = 5; return kept += x; } }
struct Shape { virtual ~Shape() {} virtual double area() const = 0; virtual std::string name() const { return "shape"; } }; struct Square : Shape { double a; Square(double a) : a(a) {} double area() const override { return ${area}; } std::string name() const override { return "square"; } }; struct Circle : Shape { double r; Circle(double r) : r(r) {} double area() const override { return r * r * 3; } };
struct App { std::vector<std::unique_ptr<Shape>> shapes; std::map<std::string, int> names; double sum = 0; App() { shapes.push_back(std::make_unique<Square>(2.0)); shapes.push_back(std::make_unique<Circle>(1.0)); }
  std::string answer(const std::string&) { int n = calls++; ++total; ++depth; for (auto& s : shapes) { sum += s->area(); names[s->name()]++; } seen.push_back(std::to_string(n)); std::string all; for (auto& s : seen) all += "-" + s; return text("v${n} %d %d %d %g %d %d %s", n, total, depth, sum, names["square"], hidden(${n}), all.c_str()); } };`;
  const { out } = await live([v(1, 'a * a'), v(2, 'a * a + 36'), v(3, '1'), v(4, 'a')], 'x');
  assert.deepEqual(out.flat(), ['v1 0 101 1 7 1 6 -0', 'v2 1 102 2 50 2 8 -0-1', 'v3 2 103 3 54 3 11 -0-1-2', 'v4 3 104 4 59 4 15 -0-1-2-3']);
});
test('what an update adds is kept by the next ones', { skip }, async () => {
  const v = (n, more, body) => `static int a = 100; ${more} ${answer(`return text("v${n} %d %d %d", ++n, a++, ${body});`, 'int n = 0;')}`, b = 'static int b = 500;';
  const { out } = await live([v(1, '', '0'), v(2, b, 'b++'), v(3, `static int pad[9] = {3, 3, 3, 3, 3}; ${b}`, 'b++ * 10 + pad[4]++'), v(4, b, 'b++')], 'x', 'x');
  assert.deepEqual(out.flat(), ['v1 1 100 0', 'v1 2 101 0', 'v2 3 102 500', 'v2 4 103 501', 'v3 5 104 5023', 'v3 6 105 5034', 'v4 7 106 504', 'v4 8 107 505']);
});
test('lambdas and functions in a std::function that move stay who they are', { skip }, async () => {
  const v = (n, first, more) => `struct App { std::vector<std::function<int(int)>> calls; App() { fill(); } __declspec(noinline) void fill() { int k = 7; ${first} calls.push_back([k](int x) { return x * 100 + k ${more}; }); }
  std::string answer(const std::string&) { std::string s = "v${n}"; for (auto& c : calls) s += " " + std::to_string(c(3)); return s; } };`;
  const { out } = await live([v(1, '', ''), v(2, 'calls.push_back([k](int x) { return x + k + (int)calls_of("zed").size(); });', '+ 1')].map((s) => `static std::string calls_of(const char* s) { return s; } ${s}`), 'x');
  assert.deepEqual(out.flat(), ['v1 307', 'v2 308']);
});
test('old things keep the old code when their shape changes, new ones get the new code', { skip }, async () => {
  const v = (field, init, show) => `struct Job { virtual ~Job() {} virtual std::string step() = 0; }; struct Count : Job { int at = 0; ${field} std::string step() override { ++at; ${show} } };
__declspec(noinline) std::unique_ptr<Job> make() { auto c = std::make_unique<Count>(); ${init} return c; } struct App { std::vector<std::unique_ptr<Job>> jobs; std::string answer(const std::string& l) { if (l == "add") jobs.push_back(make()); std::string s; for (auto& j : jobs) s += (s.empty() ? "" : " ") + j->step(); return s; } };`;
  const { out, said } = await live([v('', '', 'return text("a%d", at);'), v('std::string name;', 'c->name = "newnew";', 'return text("b%d%s", at, name.c_str());')], 'add', 'x');
  assert.deepEqual(out, [['a1', 'a2'], ['a3 b1newnew', 'a4 b2newnew']]); assert.match(said[0], /Count/);
});
test('a change that cannot reach what already exists is reported, and the program goes on', { skip }, async () => {
  const v = (n, field) => answer(`++n; return text("v${n} %d", n);`, `int n = 0; ${field}`);
  const { out, said } = await live([v(1, ''), v(2, 'std::string name = "x";')], 'x', 'x');
  assert.deepEqual(out, [['v1 1', 'v1 2'], ['v1 3', 'v1 4']]); assert.match(said[0], /wait for something new[^]*another shape or meaning: App/);
});
test('exceptions pass through new and old code and clean up on their way', { skip }, async () => {
  const v = (n) => `static int drops = 0; struct G { ~G() { drops += ${n}; } }; struct Odd : std::runtime_error { int code; Odd(int c) : std::runtime_error("odd ${n}"), code(c) {} };
__declspec(noinline) int inner(const std::string& l) { G g; if (l == "bad") throw std::runtime_error("no ${n}"); if (l == "odd") throw Odd(${n}); if (l == "seven") throw 7; return (int)l.size(); }
__declspec(noinline) int kept(const std::string& l) { G g; return inner(l) + 1; }
__declspec(noinline) int again(const std::string& l) { try { return kept(l); } catch (int) { throw; } catch (Odd& o) { o.code += 1; throw; } }
${answer(`int r = -1; std::string e; try { G g; r = again(l); } catch (Odd& o) { e = text("%s:%d", o.what(), o.code); } catch (std::exception& x) { e = x.what(); std::exception_ptr p = std::make_exception_ptr(Odd(3)); try { std::rethrow_exception(p); } catch (std::exception& y) { e += y.what(); } } catch (...) { e = "other"; } return text("v${n} %d %s %d", r, e.c_str(), drops);`)}`;
  const { out } = await live([v(1), v(10), v(100)], 'bad', 'odd', 'seven', 'fine');
  assert.deepEqual(out, [['v1 -1 no 1odd 1 3', 'v1 -1 odd 1:2 6', 'v1 -1 other 9', 'v1 5  12'], ['v10 -1 no 10odd 10 42', 'v10 -1 odd 10:11 72', 'v10 -1 other 102', 'v10 5  132'], ['v100 -1 no 100odd 100 432', 'v100 -1 odd 100:101 732', 'v100 -1 other 1032', 'v100 5  1332']]);
});
test('busy threads lose nothing while updates come in', { skip }, async () => {
  const v = (n) => `static std::atomic<long> done{0}; static std::atomic<bool> stop{false}; struct All { std::mutex m; std::map<int, std::vector<std::string>> of; }; __declspec(noinline) void work(All& a, int me, int i) { std::string s = text("%d-%d-v${n}", me, i); std::lock_guard<std::mutex> g(a.m); a.of[i % 97].push_back(s); ++done; }
struct App { All a; std::vector<std::thread> t; App() { for (int me = 0; me < 8; me++) t.emplace_back([this, me] { for (int i = 0; !stop; i++) { work(a, me, i); if (i % 64 == 63) std::this_thread::sleep_for(std::chrono::microseconds(300)); } }); }
  std::string answer(const std::string& l) { if (l != "end") { std::this_thread::sleep_for(std::chrono::milliseconds(30)); return "on"; } stop = true; for (auto& x : t) x.join(); std::map<int, std::vector<int>> by; long sum = 0; int mine = 0; for (auto& [k, l] : a.of) for (auto& s : l) { int me, i, v; sscanf(s.c_str(), "%d-%d-v%d", &me, &i, &v); by[me].push_back(i); sum++; mine += v == ${n}; } bool good = true; for (auto& [k, l] : by) { std::sort(l.begin(), l.end()); for (size_t i = 0; i < l.size(); i++) good &= l[i] == (int)i; } return text("%d %d %d", good, sum == done, mine > 0); } };`;
  const files = await Promise.all([1, 2, 3, 4, 5, 6].map((n) => build(v(n)))), app = start(files[0]);
  try { for (let i = 1; i < files.length; i++) { assert.equal(await app.ask('x'), 'on'); const r = release(files[i - 1], files[i]); assert.match(await app.ask(`update ${r.to}`), /^ok/, r.said); } assert.equal(await app.ask('x'), 'on'); assert.equal(await app.ask('end'), '1 1 1'); } finally { await app.end(); }
});
test('things with the same name in several files are not mixed up', { skip }, async () => {
  const one = (f, k, add) => `#include <string>\nstatic int n = ${k}; namespace { int m = ${k}0; struct S { ${f === 'a' ? 'int x;' : 'std::string s; int x;'} int get(); }; __declspec(noinline) int S::get() { return x + ${add}; } __declspec(noinline) int next() { static int own = ${k}00; return ++own; } } static __declspec(noinline) int step(int by) { return n += by; } int ${f}() { S s; s.x = step(${add}); return s.get() * 1000000 + ++m * 1000 + next(); }`;
  const v = (n, a, b) => ({ 'main.cpp': `int a(); int b(); ${answer(`return text("v${n} %d %d", a(), b());`)}`, 'a.cpp': one('a', 1, a), 'b.cpp': one('b', 2, b) });
  const { out } = await live([v(1, 1, 1), v(2, 1, 2), v(3, 3, 2)], 'x');
  assert.deepEqual(out.flat(), ['v1 3011101 4021201', 'v2 4012102 7022202', 'v3 9013103 9023203']);
});
test('functions the linker kept only once are told apart when one of them changes', { skip }, async () => {
  const v = (n, two) => ({ 'main.cpp': `__declspec(noinline) int one(int x) { return x * 7 + 1; } __declspec(noinline) int two(int x) { return ${two}; } __declspec(noinline) int three(int x) { return x * 7 + 1; } ${answer(`return text("v${n} %d %d %d", one((int)l.size()), two((int)l.size()), three((int)l.size()));`)}`, link: ['/OPT:REF,ICF'] });
  const { out } = await live([v(1, 'x * 7 + 1'), v(2, 'x * 7 + 1 + (x << 9)'), v(3, 'x * 7 + 1')], 'x'); assert.deepEqual(out.flat(), ['v1 8 8 8', 'v2 8 520 8', 'v3 8 8 8']);
});
test('templates, inline functions and overloads', { skip }, async () => {
  const v = (n, k) => `template <class T> __declspec(noinline) T more(T x) { static T kept{}; kept = kept + x; return kept + (T)${k}; } __declspec(noinline) int same(int x) { return x + ${k}; } __declspec(noinline) double same(double x) { return x * 2; } __declspec(noinline) std::string same(const std::string& s) { return s + "${k}"; }
inline int small(int x) { return x * ${k}; } struct P { int v; P operator+(const P& o) const { return P(v + o.v); } explicit P(int x = 0) : v(x) {} }; ${answer(`return text("v${n} %d %g %d %d %g %s %d", more(1), more(0.5), more(P(2)).v, same(1), same(1.5), same(l).c_str(), small(3));`)}`;
  const { out } = await live([v(1, 1), v(2, 10), v(3, 100)], 'x'); assert.deepEqual(out.flat(), ['v1 2 1.5 3 2 3 x1 3', 'v2 12 11 14 11 3 x10 30', 'v3 103 101.5 106 101 3 x100 300']);
});
test('vectors and maps whose items have another size', { skip }, async () => {
  const v = (n, field, init, show) => `struct Turn { ${field} int at; std::string name; }; struct Book { std::map<std::string, Turn> turns; std::vector<Turn> list; }; __declspec(noinline) Turn turn(int at) { Turn t{}; ${init} t.at = at; t.name = std::string(at % 5 + 1, 'n'); return t; } __declspec(noinline) void fill(Book& b, int k) { for (int i = 0; i < k; i++) { b.turns[text("k%02d", i)] = turn(i); b.list.push_back(turn(i)); } }
__declspec(noinline) std::string told(const Book& b) { std::string l; for (auto& [k, i] : b.turns) l = ${show}; for (auto& i : b.list) l += i.at == 39 ? ${show} : std::string(); return text("%d:%d:", (int)b.turns.size(), (int)b.list.size()) + l; } __declspec(noinline) int lose(std::unique_ptr<Book> b) { int n = (int)b->turns.size(); b.reset(); return n; } __declspec(noinline) int version(const std::string& l) { return (int)l.size() * 3 + ${n} - 3; }
struct App { std::unique_ptr<Book> b = std::make_unique<Book>(); int n = 0; std::string answer(const std::string& l) { if (l == "f") fill(*b, 40); if (l == "d") { auto x = std::move(b); b = std::make_unique<Book>(); n += lose(std::move(x)); } return text("v%d %s %d", version("x"), told(*b).c_str(), n); } };`;
  const { out } = await live([v(1, '', '', 'text("a%02d%d", i.at, (int)i.name.size())'), v(2, 'std::string more[3];', 'for (int j = 0; j < 3; j++) t.more[j] = std::string(20 + j, 109);', 'text("b%02d%d%s", i.at, (int)i.name.size(), i.more[2].c_str())')], 'f', 'x', 'd', 'f');
  assert.deepEqual(out[0], ['v1 40:40:a395a395 0', 'v1 40:40:a395a395 0', 'v1 0:0: 40', 'v1 40:40:a395a395 40']); for (const l of out[1]) assert.match(l, /^v[12] (40:\d+:([ab]395m*)+|0:0:) \d+$/); assert.equal(out[1].at(-1).split(' ')[2], '80');
});
test('what is hidden behind void*, std::any and in a global list still has its old shape', { skip }, async () => {
  const v = (n, field, init, show) => `struct Item { ${field} int at; }; struct Log { ${field} int at; }; struct Rec { ${field} int at; }; static std::vector<Log> all; static std::map<std::string, void*> bag; static std::any any; typedef std::string (*Say)(void*); static std::vector<std::pair<Say, void*>> says;
template <class T> __declspec(noinline) T* get(const char* k) { auto i = bag.find(k); return i == bag.end() ? nullptr : (T*)i->second; } __declspec(noinline) std::string say(void* p) { Item& i = *(Item*)p; return ${show}; }
__declspec(noinline) void note(int at) { Log i{}; ${init} i.at = at; all.push_back(i); } __declspec(noinline) std::string told() { std::string s; for (auto& i : all) s += ${show} + ","; return s; } __declspec(noinline) std::string seen() { Item* p = get<Item>("item"); if (!p) return "none"; Item& i = *p; return ${show}; } __declspec(noinline) void keep(int at) { Item* p = new Item{}; Item& i = *p; ${init} i.at = at; bag["item"] = p; says.push_back({say, p}); } __declspec(noinline) void put(int at) { Rec i{}; ${init} i.at = at; any = i; } __declspec(noinline) std::string got() { if (auto* p = std::any_cast<Rec>(&any)) { Rec& i = *p; return ${show}; } return "-"; }
${answer(`if (int n = atoi(l.c_str())) { keep(n); note(n); put(n); } std::string s; for (auto& [f, p] : says) s += f(p) + ","; return text("v%d ", ${n}) + seen() + " [" + told() + "] [" + s + "] " + got();`)}`;
  const { out } = await live([v(1, '', '', 'text("a%d", i.at)'), v(2, 'std::string name;', 'i.name = "xxx";', 'text("b%d%s", i.at, i.name.c_str())')], '5', 'x', '6');
  assert.deepEqual(out[0], ['v1 a5 [a5,] [a5,] a5', 'v1 a5 [a5,] [a5,] a5', 'v1 a6 [a5,a6,] [a5,a6,] a6']); for (const l of out[1]) assert.match(l, /^v[12] [ab]\d(xxx)? \[(a\dx*,)+\] \[(([ab])\d(xxx)?,)+\] [ab]\d(xxx)?$/); assert.equal(out[1][1].slice(2), out[1][0].slice(2));
});
test('dynamic_cast, typeid and virtual functions across versions', { skip }, async () => {
  const v = (n, more, k) => `struct A { virtual ~A() {} virtual int f() { return 1; } }; struct Side { virtual int g() { return 5; } int s = 9; }; ${more} struct B : A, Side { int x = 3; int f() override { return x * ${k}; } int g() override { return x + s + ${k}; } }; __declspec(noinline) A* make() { return new B(); } __declspec(noinline) std::string look(A* a) { auto* b = dynamic_cast<B*>(a); auto* s = dynamic_cast<Side*>(a); return text("%d%d%d,%d,%d", b != nullptr, s != nullptr, typeid(*a) == typeid(B), a->f(), s ? s->g() : 0); }
struct App { std::vector<A*> l; std::string answer(const std::string& q) { if (q == "add") l.push_back(make()); std::string s = "v${n}"; for (auto* a : l) s += " " + look(a); return s; } };`;
  const { out } = await live([v(1, '', 10), v(2, 'struct C : A { int f() override { return 4; } }; A* extra = new C();', 100)], 'add'); assert.deepEqual(out.flat(), ['v1 111,30,22', 'v2 111,300,112 111,300,112']);
});
test('a new variable that has to be filled first is not used empty', { skip }, async () => {
  const v = (n, more, body) => `${more} ${answer(`return text("v${n} %d", ${body});`)}`;
  const { out } = await live([v(1, '', '1'), v(2, 'static std::map<std::string, int> known = {{"x", 7}, {"y", 8}};', 'known.at(l)')], 'x'); assert.deepEqual(out[0], ['v1 1']); assert.match(out[1][0], /^(v1 1|v2 7)$/);
});
test('a program that was optimised as a whole is refused', { skip }, async () => {
  const v = (n) => ({ 'main.cpp': answer(`return text("v${n}");`), flags: [...FLAGS, '/GL'], link: ['/LTCG'] }), files = await Promise.all([build(v(1)), build(v(2))]);
  assert.throws(() => release(files[0], files[1]), /\/GL/);
});
});
