//! The memory the interpreter lives in. It hands out memory like the system does, and can also say what there is: every piece that is in
//! use, where it starts and how big it is. That is what makes it possible to find everything that points to a piece of code, not just some.
use std::sync::atomic::{AtomicBool, Ordering::*};
extern "C" { fn mmap(a: *mut u8, n: usize, p: i32, f: i32, fd: i32, o: i64) -> *mut u8; fn madvise(a: *mut u8, n: usize, k: i32) -> i32; static __libc_single_threaded: u8; }
const PAGE: usize = 1 << 16; const ALL: usize = 1 << 38; const SIZES: usize = 100;
/// One page: how big its pieces are, how many there are, which are in use. A big piece has pages of its own.
#[repr(C)] struct Page { size: u32, pages: u32, magic: u32, top: u32, watched: u32, pad: [u32; 3], used: [u64; 64] }
#[repr(C)] pub struct Heap { base: usize, info: usize, next: usize, end: usize, free: [usize; SIZES], cur: [usize; SIZES], gone: [(u32, u32); 512], lock: AtomicBool, /** Called when a piece that is watched is given back. Says whether it has to stay for now. */ pub gave: Option<fn(usize) -> bool>, /** Called for each new piece. */ pub took: Option<fn(usize)> }
fn class(n: usize) -> usize { if n <= 1024 { (n.max(1) + 15) / 16 - 1 } else { let b = usize::BITS as usize - 1 - (n - 1).leading_zeros() as usize; 64 + (b - 10) * 4 + ((n - 1 >> (b - 2)) & 3) } }
fn size(c: usize) -> usize { if c < 64 { (c + 1) * 16 } else { let b = (c - 64) / 4 + 10; (1 << b) + ((c - 64) % 4 + 1 << (b - 2)) } }
const BIG: usize = 32768;
struct Hold<'a>(&'a AtomicBool, bool); impl Drop for Hold<'_> { fn drop(&mut self) { if self.1 { self.0.store(false, Release); } } }
impl Heap {
    pub const fn new() -> Heap { Heap { base: 0, info: 0, next: 0, end: 0, free: [0; SIZES], cur: [0; SIZES], gone: [(0, 0); 512], lock: AtomicBool::new(false), gave: None, took: None } }
    #[inline] fn hold(&self) -> Hold<'static> { let l: &'static AtomicBool = unsafe { &*(&self.lock as *const _) }; if unsafe { __libc_single_threaded } != 0 { return Hold(l, false); } while l.compare_exchange_weak(false, true, Acquire, Relaxed).is_err() { std::hint::spin_loop(); } Hold(l, true) }
    #[cold] unsafe fn start(&mut self) { let a = mmap(std::ptr::null_mut(), ALL + PAGE, 3, 0x4022, -1, 0) as usize; self.base = (a + PAGE - 1) & !(PAGE - 1); self.info = mmap(std::ptr::null_mut(), ALL / PAGE * std::mem::size_of::<Page>(), 3, 0x4022, -1, 0) as usize; self.next = self.base; self.end = self.base + ALL; }
    #[inline] fn page(&self, p: usize) -> &'static mut Page { unsafe { &mut *((self.info + (p - self.base) / PAGE * std::mem::size_of::<Page>()) as *mut Page) } }
    #[inline] pub fn has(&self, p: usize) -> bool { p >= self.base && p < self.next }
    unsafe fn pages(&mut self, n: usize) -> usize { let a = self.next; self.next += n * PAGE; if self.next > self.end { return 0; } a }
    /// While midair watches, every piece gets a little more room than asked for: an address just behind the last thing in it is still inside of it.
    #[inline] pub unsafe fn get(&mut self, mut n: usize) -> usize {
        if self.took.is_some() { n += 8; } if n > BIG { return self.big(n); } let _h = self.hold(); let c = class(n); let p = self.free[c];
        let p = if p != 0 { self.free[c] = *(p as *const usize); p } else { let q = self.cur[c]; if q != 0 { let g = self.page(q); let s = g.size as usize; let p = q + g.top as usize * s; g.top += 1; if (g.top as usize + 1) * s > PAGE { self.cur[c] = 0; } p } else { match self.more(c) { 0 => return 0, p => p } } };
        let g = self.page(p); let i = ((p & PAGE - 1) as u64 * g.magic as u64 >> 32) as usize; g.used[i / 64] |= 1 << (i % 64); let s = g.size as usize; let e = (p + s - 16) as *mut [u64; 2]; if n < s { if n + 16 >= s { let k = s - n; std::ptr::write_bytes((p + n) as *mut u8, 0, k); } else { *e = [0, 0]; std::ptr::write_bytes((p + n) as *mut u8, 0, s - n - 16); } }  if self.took.is_some() { std::ptr::write_bytes(p as *mut u8, 0, s); } if let Some(f) = self.took { f(p); } p
    }
    #[cold] unsafe fn more(&mut self, c: usize) -> usize { if self.base == 0 { self.start(); } let q = self.pages(1); if q == 0 { return 0; } let s = size(c); let g = self.page(q); g.size = s as u32; g.pages = 1; g.magic = ((1u64 << 32) / s as u64 + 1) as u32; g.top = 1; if 2 * s <= PAGE { self.cur[c] = q; } q }
    #[cold] unsafe fn big(&mut self, n: usize) -> usize { let _h = self.hold(); if self.base == 0 { self.start(); } let k = (n + PAGE - 1) / PAGE; let p = match self.gone.iter().enumerate().filter(|x| x.1 .1 as usize >= k).min_by_key(|x| x.1 .1) { Some((i, &(at, m))) => { self.gone[i] = if m as usize > k { (at + k as u32, m - k as u32) } else { (0, 0) }; self.base + at as usize * PAGE } None => match self.pages(k) { 0 => return 0, p => p } }; let g = self.page(p); g.size = 0; g.pages = k as u32; g.used[0] = 1; g.top = 0; *(g.pad.as_mut_ptr() as *mut u64) = n as u64; std::ptr::write_bytes((p + n) as *mut u8, 0, k * PAGE - n); if let Some(f) = self.took { f(p); } p }
    /// What was in a piece goes with it. Otherwise something old could be seen in it later on, and taken for something that is still going on.
    #[inline] pub unsafe fn give(&mut self, p: usize) {
        if p == 0 { return; } let g = self.page(p); if g.watched != 0 { if let Some(f) = self.gave { if f(p) { return; } } } let _h = self.hold();
        if g.size == 0 { g.used[0] = 0; let k = g.pages as usize; madvise(p as *mut u8, k * PAGE, 4); let mut at = ((p - self.base) / PAGE) as u32; let mut n = k as u32; for x in &mut self.gone { if x.1 != 0 && x.0 + x.1 == at { at = x.0; n += x.1; *x = (0, 0); } else if x.1 != 0 && at + n == x.0 { n += x.1; *x = (0, 0); } } if let Some(x) = self.gone.iter_mut().find(|x| x.1 == 0) { *x = (at, n); } return; }
        let i = ((p & PAGE - 1) as u64 * g.magic as u64 >> 32) as usize; g.used[i / 64] &= !(1 << (i % 64)); let c = class(g.size as usize); std::ptr::write_bytes(p as *mut u8, 0, g.size as usize); *(p as *mut usize) = self.free[c]; self.free[c] = p;
    }
    /// How much can be kept in a piece.
    #[inline] pub fn size(&self, p: usize) -> usize { let g = self.page(p); if g.size == 0 { unsafe { *(g.pad.as_ptr() as *const u64) as usize } } else { g.size as usize } }
    pub unsafe fn resize(&mut self, p: usize, mut n: usize) -> usize { if p == 0 { return self.get(n); } let asked = n; if self.took.is_some() { n += 8; } let s = self.size(p); let g = self.page(p); if n <= s && (g.size != 0 && n * 2 > s || n == s) || g.size == 0 && n > BIG && (n + PAGE - 1) / PAGE == g.pages as usize { let room = if g.size == 0 { g.pages as usize * PAGE } else { s }; if g.size == 0 { *(g.pad.as_mut_ptr() as *mut u64) = n as u64; } std::ptr::write_bytes((p + n) as *mut u8, 0, room - n); if self.took.is_some() { std::ptr::write_bytes((p + asked) as *mut u8, 0, n - asked); } return p; } let q = self.get(asked); if q != 0 { std::ptr::copy_nonoverlapping(p as *const u8, q as *mut u8, s.min(n)); self.give(p); } q }
    pub unsafe fn aligned(&mut self, a: usize, n: usize) -> usize { if a <= 16 { self.get(n) } else if n.max(a).next_power_of_two() <= BIG { self.get(n.max(a).next_power_of_two()) } else if a <= PAGE { self.get(n.max(BIG + 1)) } else { 0 } }
    /// The piece in use that an address is inside of: where it starts and its size.
    pub fn at(&self, p: usize) -> Option<(usize, usize)> { if !self.has(p) { return None; } let mut q = p & !(PAGE - 1); let mut g = self.page(q); if g.pages == 0 { for _ in 0..1 << 16 { if q == self.base { return None; } q -= PAGE; g = self.page(q); if g.pages != 0 { break; } } if g.size != 0 || p >= q + g.pages as usize * PAGE { return None; } } if g.size == 0 { return (g.used[0] == 1).then(|| (q, self.size(q))); } let i = ((p & PAGE - 1) as u64 * g.magic as u64 >> 32) as usize; (g.used[i / 64] >> (i % 64) & 1 == 1).then_some((q + i * g.size as usize, g.size as usize)) }
    pub fn watch(&self, p: usize) { self.page(p).watched = 1; }
    /// Everything that is in use, one piece after the other.
    pub fn each(&self, f: &mut dyn FnMut(usize, usize)) { let mut q = self.base; while q < self.next { let g = self.page(q); let n = g.pages.max(1) as usize; if g.size == 0 { if g.used[0] == 1 { f(q, self.size(q)); } } else { let s = g.size as usize; for (k, w) in g.used.iter().enumerate() { let mut w = *w; while w != 0 { let i = k * 64 + w.trailing_zeros() as usize; w &= w - 1; f(q + i * s, s); } } } q += n * PAGE; } }
}
/// One for the interpreter, and one for midair itself, so that what midair notes down is never taken for something of the program.
pub static mut THEIRS: Heap = Heap::new();
static mut OURS: Heap = Heap::new();
#[allow(static_mut_refs)] pub fn theirs() -> &'static mut Heap { unsafe { &mut THEIRS } }
pub struct Ours; #[allow(static_mut_refs)] unsafe impl std::alloc::GlobalAlloc for Ours { unsafe fn alloc(&self, l: std::alloc::Layout) -> *mut u8 { OURS.aligned(l.align(), l.size()) as *mut u8 } unsafe fn dealloc(&self, p: *mut u8, _: std::alloc::Layout) { OURS.give(p as usize) } }
#[global_allocator] static A: Ours = Ours;

#[no_mangle] pub unsafe extern "C" fn malloc(n: usize) -> *mut u8 { theirs().get(n) as *mut u8 }
#[no_mangle] pub unsafe extern "C" fn free(p: *mut u8) { theirs().give(p as usize) }
#[no_mangle] pub unsafe extern "C" fn calloc(a: usize, b: usize) -> *mut u8 { let Some(n) = a.checked_mul(b) else { return std::ptr::null_mut() }; let p = theirs().get(n); if p != 0 { std::ptr::write_bytes(p as *mut u8, 0, n); } p as *mut u8 }
#[no_mangle] pub unsafe extern "C" fn realloc(p: *mut u8, n: usize) -> *mut u8 { theirs().resize(p as usize, n) as *mut u8 }
#[no_mangle] pub unsafe extern "C" fn reallocarray(p: *mut u8, a: usize, b: usize) -> *mut u8 { match a.checked_mul(b) { Some(n) => realloc(p, n), None => std::ptr::null_mut() } }
#[no_mangle] pub unsafe extern "C" fn aligned_alloc(a: usize, n: usize) -> *mut u8 { theirs().aligned(a, n) as *mut u8 }
#[no_mangle] pub unsafe extern "C" fn memalign(a: usize, n: usize) -> *mut u8 { aligned_alloc(a, n) }
#[no_mangle] pub unsafe extern "C" fn valloc(n: usize) -> *mut u8 { aligned_alloc(4096, n) }
#[no_mangle] pub unsafe extern "C" fn posix_memalign(o: *mut *mut u8, a: usize, n: usize) -> i32 { let p = aligned_alloc(a, n); if p.is_null() { return 12; } *o = p; 0 }
#[no_mangle] pub unsafe extern "C" fn malloc_usable_size(p: *const u8) -> usize { if p.is_null() { 0 } else { theirs().size(p as usize) } }
/// Interpreters also ask the system for big pieces directly, and keep their calls in there.
#[no_mangle] pub unsafe extern "C" fn midair_mmap(a: *mut u8, n: usize, p: i32, f: i32, fd: i32, o: i64) -> *mut u8 { if a.is_null() && p == 3 && f & 0x3f == 0x22 && n > BIG / 4 { let q = theirs().big(n); if q != 0 { return q as *mut u8; } } mmap(a, n, p, f, fd, o) }
#[no_mangle] pub unsafe extern "C" fn midair_mmap64(a: *mut u8, n: usize, p: i32, f: i32, fd: i32, o: i64) -> *mut u8 { midair_mmap(a, n, p, f, fd, o) }
#[no_mangle] pub unsafe extern "C" fn midair_munmap(p: *mut u8, n: usize) -> i32 { extern "C" { fn munmap(p: *mut u8, n: usize) -> i32; } if theirs().has(p as usize) { theirs().give(p as usize); 0 } else { munmap(p, n) } }
