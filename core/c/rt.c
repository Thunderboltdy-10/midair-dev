// What the code that Lean makes needs from below: memory, numbers, lists and calls of functions that are values. It takes the place of Lean's
// own runtime, which is large and wants an operating system. One thread, no input, no output, no clock. It works on any system and inside
// WebAssembly. Whatever it cannot do right, it stops at: a number of 2^64 or more, no memory left, a part of a list that is not there.
// Counting references, the layout of objects and all small numbers are Lean's own (lean.h).
#include <lean/lean.h>

#ifdef __wasm__
#define OUT __attribute__((visibility("default")))
LEAN_NORETURN static void stop(void) { __builtin_trap(); }
extern unsigned char __heap_base;
static uintptr_t at, end;
static void *chunk(size_t n) {
  if (!at) { at = ((uintptr_t)&__heap_base + 15) & ~(uintptr_t)15; end = __builtin_wasm_memory_size(0) * 65536; }
  if (at + n > end) { size_t pages = (at + n - end + 65535) / 65536; if (pages < 16) pages = 16; if (__builtin_wasm_memory_grow(0, pages) == (size_t)-1) stop(); end += pages * 65536; }
  void *r = (void *)at; at += n; return r;
}
void *memcpy(void *d, const void *s, size_t n) { char *a = d; const char *b = s; while (n--) *a++ = *b++; return d; }
void *memset(void *d, int c, size_t n) { char *a = d; while (n--) *a++ = (char)c; return d; }
#else
#include <stdlib.h>
#include <string.h>
#if defined(_WIN32)
#define OUT __declspec(dllexport)
#else
#define OUT __attribute__((visibility("default")))
#endif
LEAN_NORETURN static void stop(void) { abort(); }
static char *at, *end;
static void *chunk(size_t n) {
  if (n > (size_t)(end - at)) { size_t k = n > (1u << 20) ? n : 1u << 20; at = malloc(k); if (!at) stop(); end = at + k; }
  void *r = at; at += n; return r;
}
#endif

/* Memory. Each block says how large it is. Blocks that are free wait in a list for their size. */
typedef struct block { size_t size; struct block *next; } block;
#define HEAD ((sizeof(block) + 15) & ~(size_t)15)
static block *spare[64 + 48];
static unsigned kind(size_t *n) {
  if (*n <= 512) { *n = (*n + 7) & ~(size_t)7; return (unsigned)(*n / 8 - 1); }
  unsigned k = 64; size_t s = 1024; while (s < *n) { if (s > SIZE_MAX / 4) stop(); s *= 2; k++; } *n = s; return k;
}
static void *take(size_t n) {
  if (n == 0) n = 8;
  unsigned k = kind(&n); block *b = spare[k];
  if (b) spare[k] = b->next; else { if (n > SIZE_MAX / 2) stop(); b = chunk((HEAD + n + 15) & ~(size_t)15); b->size = n; }
  return (char *)b + HEAD;
}
static block *head(void *p) { return (block *)((char *)p - HEAD); }
static void give(void *p) { block *b = head(p); size_t n = b->size; unsigned k = kind(&n); b->next = spare[k]; spare[k] = b; }

void *lean_alloc_small(unsigned sz, unsigned slot) { (void)slot; return take(sz); }
void lean_free_small(void *p) { give(p); }
unsigned lean_small_mem_size(void *p) { return (unsigned)head(p)->size; }
lean_object *lean_alloc_object(size_t sz) { return take(sz); }
void lean_free_object(lean_object *o) { give(o); }
void lean_internal_panic_unreachable(void) { stop(); }
void lean_internal_panic_out_of_memory(void) { stop(); }
void lean_internal_panic_rc_overflow(void) { stop(); }

/* The last reference to an object is gone, and with it those that it holds. In a loop, since a list can be as long as it likes. */
static lean_object **parts(lean_object *o, size_t *n) {
  if (lean_is_ctor(o)) { *n = lean_ctor_num_objs(o); return lean_ctor_obj_cptr(o); }
  if (lean_is_closure(o)) { *n = lean_closure_num_fixed(o); return lean_closure_arg_cptr(o); }
  if (lean_is_array(o)) { *n = lean_array_size(o); return lean_array_cptr(o); }
  if (!(lean_is_sarray(o) || lean_is_string(o) || lean_is_mpz(o))) stop();
  *n = 0; return 0;
}
void lean_dec_ref_cold(lean_object *o) {
  if (o->m_rc != 1) stop();
  block *todo = head(o); todo->next = 0;
  while (todo) {
    lean_object *x = (lean_object *)((char *)todo + HEAD); todo = todo->next;
    size_t n; lean_object **p = parts(x, &n);
    for (size_t i = 0; i < n; i++) { lean_object *c = p[i]; if (lean_is_scalar(c)) continue; if (c->m_rc > 1) c->m_rc--; else if (c->m_rc == 1) { head(c)->next = todo; todo = head(c); } }
    give(x);
  }
}
/* Constants stay for good. */
void lean_mark_persistent(lean_object *o) {
  if (lean_is_scalar(o) || o->m_rc == 0) return;
  block *todo = head(o); todo->next = 0; o->m_rc = 0;
  while (todo) {
    lean_object *x = (lean_object *)((char *)todo + HEAD); todo = todo->next;
    size_t n; lean_object **p = parts(x, &n);
    for (size_t i = 0; i < n; i++) { lean_object *c = p[i]; if (!lean_is_scalar(c) && c->m_rc != 0) { c->m_rc = 0; head(c)->next = todo; todo = head(c); } }
  }
}

/* Numbers that do not fit beside a tag. Up to 2^64, which is more than anything here counts to. */
typedef struct { lean_object h; uint64_t v; } big;
static uint64_t val(lean_object *a) { return lean_is_scalar(a) ? lean_unbox(a) : lean_is_mpz(a) ? ((big *)a)->v : (stop(), 0); }
static lean_object *nat(uint64_t v) {
  if (v <= LEAN_MAX_SMALL_NAT) return lean_box((size_t)v);
  big *b = take(sizeof(big)); lean_set_st_header(&b->h, LeanMPZ, 0); b->v = v; return &b->h;
}
lean_object *lean_big_usize_to_nat(size_t n) { return nat(n); }
lean_object *lean_big_uint64_to_nat(uint64_t n) { return nat(n); }
lean_object *lean_nat_big_add(lean_object *a, lean_object *b) { uint64_t r; if (__builtin_add_overflow(val(a), val(b), &r)) stop(); return nat(r); }
lean_object *lean_nat_big_succ(lean_object *a) { uint64_t r; if (__builtin_add_overflow(val(a), 1, &r)) stop(); return nat(r); }
lean_object *lean_nat_big_sub(lean_object *a, lean_object *b) { uint64_t x = val(a), y = val(b); return nat(x > y ? x - y : 0); }
static uint64_t times(uint64_t x, uint64_t y) {
  if (x < y) { uint64_t t = x; x = y; y = t; } if (y >> 32) stop();
  uint64_t low = (x & 0xffffffff) * y, high = (x >> 32) * y + (low >> 32); if (high >> 32) stop(); return high << 32 | (low & 0xffffffff);
}
lean_object *lean_nat_big_mul(lean_object *a, lean_object *b) { return nat(times(val(a), val(b))); }
lean_object *lean_nat_overflow_mul(size_t a, size_t b) { return nat(times(a, b)); }
lean_object *lean_nat_big_div(lean_object *a, lean_object *b) { uint64_t y = val(b); return nat(y ? val(a) / y : 0); }
lean_object *lean_nat_big_mod(lean_object *a, lean_object *b) { uint64_t y = val(b); return nat(y ? val(a) % y : val(a)); }
bool lean_nat_big_eq(lean_object *a, lean_object *b) { return val(a) == val(b); }
bool lean_nat_big_le(lean_object *a, lean_object *b) { return val(a) <= val(b); }
bool lean_nat_big_lt(lean_object *a, lean_object *b) { return val(a) < val(b); }
lean_object *lean_nat_big_shiftr(lean_object *a, lean_object *b) { uint64_t n = val(b); return nat(n > 63 ? 0 : val(a) >> n); }
lean_object *lean_cstr_to_nat(const char *s) { uint64_t r = 0; for (; *s; s++) { r = times(r, 10); if (__builtin_add_overflow(r, (uint64_t)(*s - '0'), &r)) stop(); } return nat(r); }
uint8_t lean_uint8_of_big_nat(lean_object *a) { return (uint8_t)val(a); }
uint32_t lean_uint32_of_big_nat(lean_object *a) { return (uint32_t)val(a); }
uint64_t lean_uint64_of_big_nat(lean_object *a) { return val(a); }
/* Only decides where something is put in a table, not what anything means. */
uint64_t lean_uint64_mix_hash(uint64_t a, uint64_t b) { a ^= b + 0x9e3779b97f4a7c15u + (a << 6) + (a >> 2); return a * 0xff51afd7ed558ccdu; }

/* Lists with places. */
lean_object *lean_array_get_panic(lean_object *d) { (void)d; stop(); }
lean_object *lean_array_set_panic(lean_object *a, lean_object *v) { (void)a; (void)v; stop(); }
lean_object *lean_copy_expand_array(lean_object *a, bool expand) {
  size_t n = lean_array_size(a), cap = lean_array_capacity(a); if (expand) cap = (cap + 1) * 2; if (cap < n) cap = n;
  lean_object *r = lean_alloc_array(n, cap), **to = lean_array_cptr(r), **from = lean_array_cptr(a);
  for (size_t i = 0; i < n; i++) to[i] = from[i];
  if (lean_is_exclusive(a)) lean_free_object(a); else { for (size_t i = 0; i < n; i++) lean_inc(to[i]); lean_dec(a); }
  return r;
}
lean_object *lean_array_push(lean_object *a, lean_object *v) {
  if (!lean_is_exclusive(a)) a = lean_copy_expand_array(a, lean_array_capacity(a) < 2 * lean_array_size(a) + 1);
  if (lean_array_size(a) == lean_array_capacity(a)) a = lean_copy_expand_array(a, true);
  size_t n = lean_array_size(a); lean_array_cptr(a)[n] = v; lean_array_set_size(a, n + 1); return a;
}
lean_object *lean_mk_array(lean_object *n, lean_object *v) {
  size_t k = (size_t)val(n); if (k != val(n)) stop(); lean_object *r = lean_alloc_array(k, k); for (size_t i = 0; i < k; i++) lean_array_cptr(r)[i] = v;
  if (k == 0) lean_dec(v); else lean_inc_n(v, k - 1); return r;
}
static lean_object *cons(lean_object *x, lean_object *l) { lean_object *c = lean_alloc_ctor(1, 2, 0); lean_ctor_set(c, 0, x); lean_ctor_set(c, 1, l); return c; }
lean_object *lean_array_to_list(lean_object *a) { lean_object *r = lean_box(0); for (size_t i = lean_array_size(a); i-- > 0;) { lean_object *x = lean_array_cptr(a)[i]; lean_inc(x); r = cons(x, r); } lean_dec(a); return r; }
lean_object *lean_array_mk(lean_object *l) { size_t n = 0; for (lean_object *c = l; !lean_is_scalar(c); c = lean_ctor_get(c, 1)) n++; lean_object *r = lean_alloc_array(n, n); size_t i = 0; for (lean_object *c = l; !lean_is_scalar(c); c = lean_ctor_get(c, 1)) { lean_object *x = lean_ctor_get(c, 0); lean_inc(x); lean_array_cptr(r)[i++] = x; } lean_dec(l); return r; }

/* Texts are only used for what is said when something is wrong. */
lean_object *lean_mk_string_unchecked(const char *s, size_t n, size_t len) { lean_object *o = lean_alloc_string(n + 1, n + 1, len); char *p = (char *)lean_string_cstr(o); for (size_t i = 0; i < n; i++) p[i] = s[i]; p[n] = 0; return o; }
lean_object *lean_string_to_utf8(lean_object *s) { size_t n = lean_string_size(s) - 1; lean_object *r = lean_alloc_sarray(1, n, n); for (size_t i = 0; i < n; i++) lean_sarray_cptr(r)[i] = (uint8_t)lean_string_cstr(s)[i]; return r; }

/* Calling a function that is a value, with fewer, as many, or more things than it takes. */
typedef lean_object *O;
static O run(void *f, unsigned n, O *a) {
  switch (n) {
  case 1: return ((O(*)(O))f)(a[0]);
  case 2: return ((O(*)(O, O))f)(a[0], a[1]);
  case 3: return ((O(*)(O, O, O))f)(a[0], a[1], a[2]);
  case 4: return ((O(*)(O, O, O, O))f)(a[0], a[1], a[2], a[3]);
  case 5: return ((O(*)(O, O, O, O, O))f)(a[0], a[1], a[2], a[3], a[4]);
  case 6: return ((O(*)(O, O, O, O, O, O))f)(a[0], a[1], a[2], a[3], a[4], a[5]);
  case 7: return ((O(*)(O, O, O, O, O, O, O))f)(a[0], a[1], a[2], a[3], a[4], a[5], a[6]);
  case 8: return ((O(*)(O, O, O, O, O, O, O, O))f)(a[0], a[1], a[2], a[3], a[4], a[5], a[6], a[7]);
  case 9: return ((O(*)(O, O, O, O, O, O, O, O, O))f)(a[0], a[1], a[2], a[3], a[4], a[5], a[6], a[7], a[8]);
  case 10: return ((O(*)(O, O, O, O, O, O, O, O, O, O))f)(a[0], a[1], a[2], a[3], a[4], a[5], a[6], a[7], a[8], a[9]);
  case 11: return ((O(*)(O, O, O, O, O, O, O, O, O, O, O))f)(a[0], a[1], a[2], a[3], a[4], a[5], a[6], a[7], a[8], a[9], a[10]);
  case 12: return ((O(*)(O, O, O, O, O, O, O, O, O, O, O, O))f)(a[0], a[1], a[2], a[3], a[4], a[5], a[6], a[7], a[8], a[9], a[10], a[11]);
  default: stop();
  }
}
static O apply(O f, unsigned n, O *args) {
  unsigned arity = lean_closure_arity(f), has = lean_closure_num_fixed(f); O *own = lean_closure_arg_cptr(f);
  if (has + n < arity) {
    O r = lean_alloc_closure(lean_closure_fun(f), arity, has + n);
    for (unsigned i = 0; i < has; i++) { lean_inc(own[i]); lean_closure_set(r, i, own[i]); } for (unsigned i = 0; i < n; i++) lean_closure_set(r, has + i, args[i]);
    lean_dec(f); return r;
  }
  O a[16]; if (arity > 12) stop(); unsigned used = arity - has;
  for (unsigned i = 0; i < has; i++) { lean_inc(own[i]); a[i] = own[i]; } for (unsigned i = 0; i < used; i++) a[has + i] = args[i];
  void *code = lean_closure_fun(f); lean_dec(f); O r = run(code, arity, a);
  return used == n ? r : apply(r, n - used, args + used);
}
O lean_apply_1(O f, O a) { return apply(f, 1, (O[]){a}); }
O lean_apply_2(O f, O a, O b) { return apply(f, 2, (O[]){a, b}); }
O lean_apply_3(O f, O a, O b, O c) { return apply(f, 3, (O[]){a, b, c}); }
O lean_apply_4(O f, O a, O b, O c, O d) { return apply(f, 4, (O[]){a, b, c, d}); }
O lean_apply_5(O f, O a, O b, O c, O d, O e) { return apply(f, 5, (O[]){a, b, c, d, e}); }

/* The door. A host puts its question at `midair_room(n)`, asks, and finds the answer at what it gets back: four bytes that say how long it is, the lowest first, and then the answer. It stays there until the next question. */
void midair_constants(void); O midair_new(O unit); O midair_call(O core, uint32_t op, O bytes);
static O core; static uint8_t *room, *said;
OUT uint8_t *midair_room(uint32_t n) { if (room) give(room); room = take(n); return room; }
OUT uint8_t *midair_ask(uint32_t op, uint32_t n) {
  if (!core) { midair_constants(); core = midair_new(lean_box(0)); }
  O l = lean_box(0); for (uint32_t i = n; i-- > 0;) l = cons(lean_box(room[i]), l);
  O r = midair_call(core, op, l); core = lean_ctor_get(r, 0); lean_inc(core); O b = lean_ctor_get(r, 1);
  size_t len = 0; for (O c = b; !lean_is_scalar(c); c = lean_ctor_get(c, 1)) len++; if (len > UINT32_MAX - 4) stop();
  if (said) give(said); said = take(len + 4); for (int i = 0; i < 4; i++) said[i] = (uint8_t)(len >> (8 * i));
  size_t i = 4; for (O c = b; !lean_is_scalar(c); c = lean_ctor_get(c, 1)) said[i++] = (uint8_t)lean_unbox(lean_ctor_get(c, 0));
  lean_dec(r); return said;
}
