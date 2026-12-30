// C and C++ let a program hide what a pointer leads to in many ways. Each test hides something in one of them, lets it
// change its shape, and looks at what was hidden before. Seeing it right with old code or new code is fine, anything else is not.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { folder, kit } from './native-kit.js';
import { able, builder } from './cpp-kit.js';

const skip = !able && 'needs the C++ build tools on Windows, clang (MIDAIR_CLANG says where) and cargo', dir = folder('midair-hid-'), build = builder(dir), { live } = kit(dir, build);
/** `put` hides an item that has the number `at`, and `got` finds it again and gives `SHOW(i)`. */
const hides = (name, body, include = '') => test(`${name}: what is hidden there still has its old shape`, { skip }, async () => {
  const v = (n, field, init, show) => ({ lean: true, 'main.cpp': `${include}\nstruct Item { ${field} int at; }; #define NEW new Item{ ${init} at }\n#define MAKE Item{ ${init} at }\n#define SHOW(i) ${show}\n${body(n)}\nstruct App { int n = 0; __declspec(noinline) std::string answer(const std::string& l) { if (int at = atoi(l.c_str())) { put(at); n++; } return "v${n} " + (n ? got() : "none"); } };`.replaceAll('; #define', ';\n#define') });
  const { out } = await live([v(1, '', '', 'text("a%d", (i).at)'), v(2, 'long long more[3];', '{ 71, 72, 73 },', 'text("b%d:%d", (i).at, (int)(i).more[1])')], 'x', '5');
  assert.deepEqual(out[0], ['v1 none', 'v1 a5']); assert.match(out[1][0], /^v[12] a5$/); assert.match(out[1][1], /^v[12] (a5|b5:72)$/);
});
const N = '__declspec(noinline)';

describe('what hides a type', { concurrency: 5 }, () => {
hides('a number', () => `static uintptr_t kept; ${N} void put(int at) { kept = (uintptr_t)NEW; } ${N} std::string got() { return SHOW(*(Item*)kept); }`);
hides('a class it is made from', () => `struct Base { int kind = 1; }; struct Sub : Base { Item i; }; static Base* kept; ${N} void put(int at) { auto* s = new Sub(); s->i = MAKE; kept = s; } ${N} std::string got() { return SHOW(static_cast<Sub*>(kept)->i); }`);
hides('a part of it that others hold', () => `struct Node { Node* next; }; struct Sub { Item i; Node link; }; static Node* head; ${N} void put(int at) { auto* s = new Sub{ MAKE, { head } }; head = &s->link; } ${N} std::string got() { return SHOW(((Sub*)((char*)head - offsetof(Sub, link)))->i); }`);
hides('bytes it is copied into', () => `static char kept[64]; ${N} void put(int at) { Item i = MAKE; memcpy(kept, &i, sizeof i); } ${N} std::string got() { Item i; memcpy(&i, kept, sizeof i); return SHOW(i); }`);
hides('memory that is handed out in pieces', () => `static unsigned char* pool; static int used; ${N} void put(int at) { if (!pool) pool = (unsigned char*)malloc(4096); new (pool + sizeof(Item) * used++) Item(MAKE); } ${N} std::string got() { return SHOW(((Item*)pool)[used - 1]); }`, '#include <new>');
hides('a union', () => `union Any { void* p; Item* i; long long n; }; static Any kept; ${N} void put(int at) { kept.i = NEW; } ${N} std::string got() { return SHOW(*kept.i); }`);
hides('a union of the thing itself, behind a pointer', () => `struct Tag { int kind; union { Item i; double d; } u; }; static void* kept; ${N} void put(int at) { auto* t = new Tag(); t->u.i = MAKE; kept = t; } ${N} std::string got() { return SHOW(((Tag*)kept)->u.i); }`);
hides('a function that is called as something else', () => `typedef std::string (*Say)(void*); ${N} std::string say(Item* p) { return SHOW(*p); } static Say how; static void* kept; ${N} void put(int at) { how = (Say)say; kept = NEW; } ${N} std::string got() { return how(kept); }`);
hides('a member that is only known by where it is', () => `static int Item::* kept = &Item::at; static Item* mine; ${N} void put(int at) { mine = NEW; } ${N} std::string got() { Item i = *mine; return i.*kept == i.at ? SHOW(i) : "wrong"; }`);
hides('a pointer that forgot its type but not how to delete it', () => `static std::shared_ptr<void> kept; ${N} void put(int at) { kept = std::shared_ptr<Item>(NEW); } ${N} std::string got() { return SHOW(*std::static_pointer_cast<Item>(kept)); }`, '#include <memory>');
hides('a function that hands it out as nothing in particular', () => `static void* kept; ${N} void* current() { return kept; } ${N} void put(int at) { kept = NEW; } ${N} std::string got() { return SHOW(*(Item*)current()); }`);
hides('a place that is filled in', () => `static void* kept; ${N} bool find(void** to) { *to = kept; return kept != nullptr; } ${N} void put(int at) { kept = NEW; } ${N} std::string got() { Item* i = nullptr; return find((void**)&i) ? SHOW(*i) : "none"; }`);
hides('a list of bytes', () => `static std::vector<char> kept; ${N} void put(int at) { kept.resize(sizeof(Item)); *(Item*)kept.data() = MAKE; } ${N} std::string got() { return SHOW(*(Item*)&kept[0]); }`, '#include <vector>');
hides('a lambda that holds it as nothing in particular', () => `static std::function<std::string()> kept; ${N} void put(int at) { void* p = NEW; kept = [p] { return SHOW(*(Item*)p); }; } ${N} std::string got() { return kept(); }`, '#include <functional>');
hides('a lambda that holds the thing itself', () => `static std::function<std::string()> kept; ${N} void put(int at) { Item i = MAKE; kept = [i] { return SHOW(i); }; } ${N} std::string got() { return kept(); }`, '#include <functional>');
hides('any number of arguments', () => `static void* kept; ${N} std::string say(int n, ...) { va_list l; va_start(l, n); Item* i = va_arg(l, Item*); va_end(l); return SHOW(*i); } ${N} void put(int at) { kept = NEW; } ${N} std::string got() { return say(1, kept); }`);
hides('a pointer that is copied as bytes', () => `static char kept[8]; ${N} void put(int at) { Item* p = NEW; memcpy(kept, &p, 8); } ${N} std::string got() { Item* p; memcpy(&p, kept, 8); return SHOW(*p); }`);
hides('a place in it that is counted by hand', (n) => `static char* kept; ${N} void put(int at) { kept = (char*)NEW; } ${N} std::string got() { return text("a%d", *(int*)(kept + ${n === 1 ? 0 : 24})); }`);
hides('a pointer to a pointer', () => `static void** kept; ${N} void put(int at) { kept = new void*[2]; kept[1] = NEW; } ${N} std::string got() { return SHOW(**(Item**)(kept + 1)); }`);
hides('a class that only its functions know', () => `struct Face { virtual std::string say() = 0; }; struct Sub : Face { Item i; Sub(int at) : i(MAKE) {} ${N} std::string say() override { return SHOW(i); } }; static Face* kept; ${N} void put(int at) { kept = new Sub(at); } ${N} std::string got() { return kept->say(); }`);
hides('a list that is sorted by a function for anything', () => `static Item* kept[4]; static int n; ${N} int less(const void* a, const void* b) { return (*(Item**)a)->at - (*(Item**)b)->at; } ${N} void put(int at) { kept[n++] = NEW; qsort(kept, n, sizeof(Item*), less); } ${N} std::string got() { return SHOW(*kept[n - 1]); }`);
hides('a name for a type that is another one now', (n) => `struct Item2 { ${n === 1 ? 'int at;' : 'long long more[3]; int at;'} }; struct Other { long long more[3]; int at; }; ${n === 1 ? 'typedef Item2 Real; static Other spare;' : 'typedef Other Real;'} static void* kept; ${N} void put(int at) { auto* r = new Real(); r->at = at; kept = r; } ${N} std::string got() { return text("a%d", ((Real*)kept)->at); }`);
hides('a type that is in both versions, but was not in there', (n) => `struct A { int at; }; struct B { long long more[3]; int at; }; static A a; static B b; ${n === 1 ? 'typedef A Real;' : 'typedef B Real;'} static void* kept; ${N} void put(int at) { auto* r = new Real(); r->at = at; kept = r; a.at++; b.at++; } ${N} std::string got() { return text("a%d", ((Real*)kept)->at); }`);
});
