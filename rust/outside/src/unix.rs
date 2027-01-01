// The part for systems that go by Unix's ways.
use libc::*;
use std::sync::atomic::{AtomicI64, AtomicPtr, AtomicU32, AtomicU64, Ordering::*};

include!("world.rs"); include!("room.rs");

/// What is in here must not show in the program: not even in where the program's own things are in its memory, since some draw their luck from
/// that. So this has a store of its own. Pieces are given out in sizes of powers of two, and a piece that is given back waits for the next one.
struct Store; const ROOM: usize = 1 << 22; #[repr(align(64))] struct Room(std::cell::UnsafeCell<[u8; ROOM]>); unsafe impl Sync for Room {} static HERE_: Room = Room(std::cell::UnsafeCell::new([0; ROOM]));
static USED: AtomicU64 = AtomicU64::new(0); static BACK: [AtomicU64; 24] = [const { AtomicU64::new(0) }; 24]; static TAKEN: AtomicU32 = AtomicU32::new(0);
unsafe impl std::alloc::GlobalAlloc for Store {
    unsafe fn alloc(&self, l: std::alloc::Layout) -> *mut u8 { let k = l.size().max(l.align()).max(16).next_power_of_two().trailing_zeros() as usize; if k >= 24 { return std::alloc::System.alloc(l); } let room = HERE_.0.get() as *mut u8;
        locked(|| { let b = BACK[k].load(Relaxed); if b != 0 { let p = room.add(b as usize - 1); BACK[k].store(*(p as *const u64), Relaxed); return p; } let n = 1u64 << k; let at = (USED.load(Relaxed) + n - 1) & !(n - 1); if at + n > ROOM as u64 { return std::ptr::null_mut(); } USED.store(at + n, Relaxed); room.add(at as usize) }).or_else_null(|| std::alloc::System.alloc(l)) }
    unsafe fn dealloc(&self, p: *mut u8, l: std::alloc::Layout) { let room = HERE_.0.get() as usize; let at = (p as usize).wrapping_sub(room); if at >= ROOM { return std::alloc::System.dealloc(p, l); } let k = l.size().max(l.align()).max(16).next_power_of_two().trailing_zeros() as usize; locked(|| { *(p as *mut u64) = BACK[k].load(Relaxed); BACK[k].store(at as u64 + 1, Relaxed); }) }
}
trait OrElse { fn or_else_null(self, f: impl FnOnce() -> *mut u8) -> *mut u8; } impl OrElse for *mut u8 { fn or_else_null(self, f: impl FnOnce() -> *mut u8) -> *mut u8 { if self.is_null() { f() } else { self } } }
fn locked<R>(f: impl FnOnce() -> R) -> R { while TAKEN.swap(1, Acquire) != 0 { std::hint::spin_loop(); } let r = f(); TAKEN.store(0, Release); r }
#[global_allocator] static STORE: Store = Store;

/// The system's own function with this name.
#[cfg(not(target_os = "macos"))] macro_rules! real { ($n:ident($($a:ty),*) -> $r:ty) => {{ static P: AtomicPtr<c_void> = AtomicPtr::new(std::ptr::null_mut()); #[cfg(target_os = "linux")] #[used] #[link_section = "midair_real"] static E: Real = Real(concat!(stringify!($n), "\0").as_ptr() as _, &P); let mut p = P.load(Relaxed); if p.is_null() { p = next(concat!(stringify!($n), "\0").as_ptr() as _); P.store(p, Relaxed); } std::mem::transmute::<*mut c_void, unsafe extern "C" fn($($a),*) -> $r>(p) }}; }
/// On a Mac a library that takes the place of something still reaches it by its name.
#[cfg(target_os = "macos")] macro_rules! real { (open($($a:ty),*) -> $r:ty) => { mac::open3 as unsafe extern "C" fn($($a),*) -> $r }; (openat($($a:ty),*) -> $r:ty) => { mac::openat3 as unsafe extern "C" fn($($a),*) -> $r }; ($n:ident($($a:ty),*) -> $r:ty) => { std::mem::transmute::<*const c_void, unsafe extern "C" fn($($a),*) -> $r>(libc::$n as *const c_void) }; }
/// Everything that is looked up with `real` stands in one place of this library, so that all of it can be looked up before the program begins. Later it
/// could be too late: whoever loads a library holds a lock that looking up needs as well, and may be waiting for this very thread.
#[repr(C)] #[allow(dead_code)] struct Real(P8, &'static AtomicPtr<c_void>); unsafe impl Sync for Real {}
#[cfg(target_os = "linux")] unsafe fn look_up() { extern "C" { #[link_name = "__start_midair_real"] static FROM: Real; #[link_name = "__stop_midair_real"] static TO: Real; } let (from, end) = (&raw const FROM, &raw const TO); let n = end.offset_from(from) as usize; let all = std::slice::from_raw_parts(from, n);
    // Many stand there several times. Each name is looked for once: `same` says which of them it is the same as.
    const MOST: usize = 2048; let mut same = [0u16; MOST]; let mut first = [0u16; 4096]; #[cfg(target_pointer_width = "64")] let l = libraries(); for (k, r) in all.iter().enumerate() { if k >= MOST { if r.1.load(Relaxed).is_null() { r.1.store(next(r.0), Relaxed); } continue; } let name = std::ffi::CStr::from_ptr(r.0).to_bytes(); let h = name.iter().fold(5381u32, |h, c| h.wrapping_mul(33).wrapping_add(*c as u32));
        let mut at = h as usize % 4096; let twin = loop { let f = first[at]; if f == 0 { first[at] = k as u16 + 1; break None; } if std::ffi::CStr::from_ptr(all[f as usize - 1].0).to_bytes() == name { break Some(f as usize - 1); } at = (at + 1) % 4096; }; same[k] = twin.unwrap_or(k) as u16; if !r.1.load(Relaxed).is_null() { continue; }
        let p = match twin { Some(t) => all[t].1.load(Relaxed), None => { #[cfg(target_pointer_width = "64")] { l.find(name, h).unwrap_or_else(|| next(r.0)) } #[cfg(not(target_pointer_width = "64"))] { next(r.0) } } }; r.1.store(p, Relaxed); } }
/// What the program was started with, after midair's own part and in the order in which the system looks through it. To look through it here takes a small
/// part of the time that asking the system for one name after another takes, and every little program that the program starts has to do it.
#[cfg(all(target_os = "linux", target_pointer_width = "64"))] struct Libraries { own: usize, n: usize, l: [Library; 512], whole: bool, seen: bool }
#[cfg(all(target_os = "linux", target_pointer_width = "64"))] #[derive(Clone, Copy)] struct Library { base: usize, names: usize, syms: usize, hash: usize, kinds: usize }
#[cfg(all(target_os = "linux", target_pointer_width = "64"))] unsafe fn libraries() -> Libraries { unsafe extern "C" fn one(i: *mut dl_phdr_info, _: size_t, b: *mut c_void) -> c_int { let b = &mut *(b as *mut Libraries); let base = (*i).dlpi_addr as usize; let l = std::slice::from_raw_parts((*i).dlpi_phdr as *const Elf64_Phdr, (*i).dlpi_phnum as usize); if !b.seen { b.seen = l.iter().any(|p| p.p_type == PT_LOAD && (base + p.p_vaddr as usize..base + (p.p_vaddr + p.p_memsz) as usize).contains(&b.own)); return 0; }
        if !(*i).dlpi_name.is_null() && std::ffi::CStr::from_ptr((*i).dlpi_name).to_bytes().starts_with(b"linux-") { return 0; } let Some(d) = l.iter().find(|p| p.p_type == PT_DYNAMIC) else { return 0 }; let mut d = (base + d.p_vaddr as usize) as *const [usize; 2]; let at = |v: usize| if v < base { base + v } else { v }; let mut x = Library { base, names: 0, syms: 0, hash: 0, kinds: 0 }; while (*d)[0] != 0 { let v = (*d)[1]; match (*d)[0] { 5 => x.names = at(v), 6 => x.syms = at(v), 0x6fff_fef5 => x.hash = at(v), 0x6fff_fff0 => x.kinds = at(v), _ => {} } d = d.add(1); }
        if b.n == 512 || x.hash == 0 || x.names == 0 || x.syms == 0 { b.whole = false; return 1; } b.l[b.n] = x; b.n += 1; 0 }
    let mut b = Libraries { own: look_up as *const () as usize, n: 0, l: [Library { base: 0, names: 0, syms: 0, hash: 0, kinds: 0 }; 512], whole: true, seen: false }; dl_iterate_phdr(Some(one), &mut b as *mut _ as _); b }
#[cfg(all(target_os = "linux", target_pointer_width = "64"))] impl Libraries {
    /// The first one that has it, as the system says it. Nothing if that is not plain to see, and then the system has to be asked.
    unsafe fn find(&self, name: &[u8], h: u32) -> Option<*mut c_void> { if !self.seen { return None; } for x in &self.l[..self.n] { let [buckets, from, words, shift] = *(x.hash as *const [u32; 4]); let bloom = (x.hash + 16) as *const u64; if buckets == 0 || words == 0 { continue; } let w = *bloom.add((h / 64 % words) as usize); if w >> (h % 64) & (w >> ((h >> shift) % 64)) & 1 == 0 { continue; } let b = bloom.add(words as usize) as *const u32; let mut k = *b.add((h % buckets) as usize); if k < from { continue; } let chain = b.add(buckets as usize);
        let mut old = false; loop { let c = *chain.add((k - from) as usize); if c | 1 == h | 1 { let s = &*((x.syms + k as usize * 24) as *const Elf64_Sym); let n = (x.names + s.st_name as usize) as P8; if s.st_shndx != 0 && s.st_value != 0 && strncmp(n, name.as_ptr() as _, name.len()) == 0 && *n.add(name.len()) == 0 { if s.st_info & 15 != 2 { return None; } /* One of an older kind is only for whoever asks for that. */ if x.kinds != 0 && *((x.kinds + k as usize * 2) as *const u16) & 0x8000 != 0 { old = true; } else { return Some((x.base + s.st_value as usize) as _); } } } if c & 1 != 0 { break; } k += 1; } if old { return None; } } self.whole.then_some(std::ptr::null_mut()) }
}
/// Some systems have an old and a new kind of the same function, and give the old one to whoever does not say which.
unsafe fn next(n: P8) -> *mut c_void { #[cfg(all(target_os = "linux", target_env = "gnu", target_arch = "x86_64"))] { extern "C" { fn dlvsym(h: *mut c_void, n: P8, v: P8) -> *mut c_void; } if std::ffi::CStr::from_ptr(n).to_bytes().starts_with(b"pthread_cond_") { let p = dlvsym(RTLD_NEXT, n, c"GLIBC_2.3.2".as_ptr()); if !p.is_null() { return p; } } } dlsym(RTLD_NEXT, n) }
type P8 = *const c_char;
#[cfg(target_os = "linux")] unsafe fn errno() -> *mut c_int { __errno_location() }
#[cfg(target_os = "macos")] unsafe fn errno() -> *mut c_int { __error() }
unsafe fn fail(e: c_int) -> c_int { *errno() = e; -1 }

static WORLD: AtomicPtr<World> = AtomicPtr::new(std::ptr::null_mut()); static OFF: AtomicU32 = AtomicU32::new(0);
fn env(n: &std::ffi::CStr) -> Option<&'static std::ffi::CStr> { let p = unsafe { getenv(n.as_ptr()) }; (!p.is_null()).then(|| unsafe { std::ffi::CStr::from_ptr(p) }) }
fn join(d: &[u8], n: &[u8]) -> [u8; 1024] { let mut b = [0u8; 1024]; let k = d.len().min(1000); b[..k].copy_from_slice(&d[..k]); b[k..k + n.len()].copy_from_slice(n); b }
static OWN: AtomicPtr<Book> = AtomicPtr::new(std::ptr::null_mut()); static OLD: AtomicPtr<Book> = AtomicPtr::new(std::ptr::null_mut()); fn books() -> Books { Books { own: OWN.load(Relaxed), old: OLD.load(Relaxed) } }
unsafe fn book(d: &std::ffi::CStr, n: &[u8], how: c_int) -> *mut Book { let f = real!(open(P8, c_int, c_int) -> c_int)(join(d.to_bytes(), n).as_ptr() as _, if how & PROT_WRITE != 0 { O_RDWR } else { O_RDONLY } | O_CLOEXEC, 0); if f < 0 { return std::ptr::null_mut(); } let p = mmap(std::ptr::null_mut(), std::mem::size_of::<Book>(), how, MAP_SHARED, f, 0); shut(f); if p == MAP_FAILED { std::ptr::null_mut() } else { p as _ } }
/// The world, or nothing if midair did not start this program.
fn world() -> Option<&'static World> { #[cfg(target_os = "macos")] if !mac::READY.load(Relaxed) || mac::looks() { return None; }
    let p = WORLD.load(Acquire); if !p.is_null() { return Some(unsafe { &*p }); } if OFF.load(Relaxed) == 1 { return None; } if env(c"MIDAIR_RAW").is_some() { OFF.store(1, Relaxed); return None; }
    unsafe { let e = *errno(); let p = env(c"MIDAIR_LIFE").and_then(|d| { let f = real!(open(P8, c_int, c_int) -> c_int)(join(d.to_bytes(), b"/world").as_ptr() as _, O_RDWR | O_CLOEXEC, 0); if f < 0 { return None; } let p = mmap(std::ptr::null_mut(), std::mem::size_of::<World>(), PROT_READ | PROT_WRITE, MAP_SHARED, f, 0); shut(f); OWN.store(book(d, b"/asked", PROT_READ | PROT_WRITE), SeqCst); OLD.store(book(d, b"/before", PROT_READ), SeqCst); (p != MAP_FAILED).then_some(p as *mut World) }); *errno() = e; match p { Some(p) => { WORLD.store(p, Release); Some(&*p) } None => { OFF.store(1, Relaxed); None } } }
}
/// The world, while the program is living through something again.
#[inline] fn again() -> Option<&'static World> { world().filter(|w| w.again.load(Acquire) != 0) }

/// For what midair itself opened.
unsafe fn shut(f: c_int) { real!(close(c_int) -> c_int)(f); }
/// Asks midair something, and waits for the answer.
fn ask(what: &str) -> Option<String> { let w = world()?; w.asking.fetch_add(1, SeqCst); let r = put(what); w.asking.fetch_sub(1, SeqCst); r }
std::thread_local! { /** Something open that goes along with the next question. */ static GIFT: std::cell::Cell<c_int> = const { std::cell::Cell::new(-1) }; }
fn put(what: &str) -> Option<String> { unsafe {
    let e = *errno(); let r = env(c"MIDAIR_LIFE").and_then(|d| { let d = d.to_bytes(); let at = d.iter().rposition(|c| *c == b'/')?; let p = join(&d[..at], b"/hub"); let mut a: sockaddr_un = std::mem::zeroed(); a.sun_family = AF_UNIX as _; for (x, y) in a.sun_path.iter_mut().zip(p.iter().take(100)) { *x = *y as _; }
        let s = socket(AF_UNIX, SOCK_STREAM, 0); if s < 0 { return None; } fcntl(s, F_SETFD, FD_CLOEXEC); let r = (|| { if real!(connect(c_int, *const sockaddr, socklen_t) -> c_int)(s, &a as *const _ as _, std::mem::size_of::<sockaddr_un>() as _) != 0 { return None; } let m = format!("{} {} {what}\n", String::from_utf8_lossy(&d[at + 1..]), real!(getpid() -> pid_t)()); let mut k = 0; if GIFT.get() >= 0 { let mut c = [0u64; 8]; let mut v = iovec { iov_base: m.as_ptr() as _, iov_len: m.len() }; let mut g: msghdr = std::mem::zeroed(); g.msg_iov = &mut v; g.msg_iovlen = 1; g.msg_control = c.as_mut_ptr() as _; g.msg_controllen = CMSG_SPACE(4) as _; let h = CMSG_FIRSTHDR(&g); (*h).cmsg_level = SOL_SOCKET; (*h).cmsg_type = SCM_RIGHTS; (*h).cmsg_len = CMSG_LEN(4) as _; std::ptr::write_unaligned(CMSG_DATA(h) as *mut c_int, GIFT.get()); if sendmsg(s, &g, NOSIGNAL) != m.len() as _ { return None; } k = m.len(); } while k < m.len() { let n = send(s, m[k..].as_ptr() as _, m.len() - k, NOSIGNAL); if n <= 0 { return None; } k += n as usize; }
            let mut o = vec![]; let mut b = [0u8; 512]; loop { let mut c = [0u64; 8]; let mut v = iovec { iov_base: b.as_mut_ptr() as _, iov_len: 512 }; let mut g: msghdr = std::mem::zeroed(); g.msg_iov = &mut v; g.msg_iovlen = 1; g.msg_control = c.as_mut_ptr() as _; g.msg_controllen = 64; let n = recvmsg(s, &mut g, 0); if n > 0 { let h = CMSG_FIRSTHDR(&g); if !h.is_null() && (*h).cmsg_type == SCM_RIGHTS { GIFT.set(std::ptr::read_unaligned(CMSG_DATA(h) as *const c_int)); } } if n < 0 && *errno() == EINTR { continue; } if n <= 0 { break; } o.extend_from_slice(&b[..n as usize]); if o.ends_with(b"\n") { o.pop(); return String::from_utf8(o).ok(); } } None })(); shut(s); r }); *errno() = e; r } }
#[cfg(target_os = "linux")] const NOSIGNAL: c_int = MSG_NOSIGNAL;
#[cfg(target_os = "macos")] const NOSIGNAL: c_int = 0;

// ---- Clocks

const SEC: i64 = 1_000_000_000;
/// Set if the program also asks the system past everybody. The system's shortcut to the clock belongs to those questions then, as long as it lives through something again.
static OWN_WAYS: AtomicU32 = AtomicU32::new(0);
unsafe fn clock(c: clockid_t, t: *mut timespec) -> c_int { #[cfg(target_os = "linux")] if OWN_WAYS.load(Relaxed) != 0 && again().is_some() { return real!(syscall(c_long, c_long, c_long, c_long, c_long, c_long, c_long) -> c_long)(SYS_clock_gettime, c as c_long, t as c_long, 0, 0, 0, 0) as c_int; } real!(clock_gettime(clockid_t, *mut timespec) -> c_int)(c, t) }
unsafe fn real_now(c: clockid_t) -> i64 { let mut t: timespec = std::mem::zeroed(); clock(c, &mut t); t.tv_sec as i64 * SEC + t.tv_nsec as i64 }
/// What the program's clock says. Clocks that count the work of a processor are left alone.
unsafe fn now(c: clockid_t) -> i64 { real_now(c) - world().map_or(0, |w| w.lag.load(Acquire)) }
#[cfg(target_os = "linux")] fn counts(c: clockid_t) -> bool { matches!(c, CLOCK_REALTIME | CLOCK_MONOTONIC | CLOCK_MONOTONIC_RAW | CLOCK_REALTIME_COARSE | CLOCK_MONOTONIC_COARSE | CLOCK_BOOTTIME) }
#[cfg(target_os = "macos")] fn counts(c: clockid_t) -> bool { c == CLOCK_REALTIME || c == CLOCK_MONOTONIC || c == 4 || c == 5 || c == 8 || c == 9 }
#[cfg(target_os = "linux")] fn is_day(c: clockid_t) -> bool { matches!(c, CLOCK_REALTIME | CLOCK_REALTIME_COARSE) }
#[cfg(target_os = "macos")] fn is_day(c: clockid_t) -> bool { c == CLOCK_REALTIME }
/// The time of day as the program is told it. Whoever asks for it all the time does not make anything of every answer.
unsafe fn day(w: &World, n: i64) -> i64 { thread_local! { static T: std::cell::Cell<(u64, u64, i64)> = const { std::cell::Cell::new((0, 0, 0)) }; } let turn = w.turn.load(SeqCst); let (was, k, last) = T.get(); let k = if was == turn { k } else { 0 }; let n = if counts_much(k) { let me = THREAD.get().0; books().clock(w, CLOCK, who(), me, k, turn, n) } else { n }.max(if (last - n).abs() < 2 * SEC { last } else { 0 }); T.set((turn, k + 1, n)); n }
fn spec(n: i64) -> timespec { timespec { tv_sec: n.div_euclid(SEC) as _, tv_nsec: n.rem_euclid(SEC) as _ } }
unsafe fn nanos(t: *const timespec) -> i64 { ((*t).tv_sec as i64).saturating_mul(SEC).saturating_add((*t).tv_nsec as i64) }
/// The time that only ever goes on. What a program makes chance from at its start is often that as well, so there it is told the same again.
unsafe fn steady(w: &World, mut n: i64) -> i64 { let real = n + w.lag.load(SeqCst); thread_local! { static T: std::cell::Cell<u64> = const { std::cell::Cell::new(0) }; } let k = T.get(); if w.turn.load(SeqCst) == 0 { T.set(k + 1); if counts_much(k) { n = books().clock(w, STEADY, who(), THREAD.get().0, k, 0, n); } } never_back(CLOCK_MONOTONIC as usize, n, real) }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn clock_gettime(c: clockid_t, t: *mut timespec) -> c_int { let r = clock(c, t); if r == 0 && counts(c) { if let Some(w) = world() { let n = nanos(t) - w.lag.load(Acquire); *t = spec(if is_day(c) { day(w, n) } else if cfg!(target_os = "linux") && c == CLOCK_MONOTONIC { steady(w, n) } else { never_back(c as usize, n, n + w.lag.load(Acquire)) }); } } r }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn gettimeofday(t: *mut timeval, z: *mut c_void) -> c_int { if !z.is_null() { return real!(gettimeofday(*mut timeval, *mut c_void) -> c_int)(t, z); } if !t.is_null() { let n = now(CLOCK_REALTIME); let n = world().map_or(n, |w| day(w, n)); (*t).tv_sec = (n / SEC) as _; (*t).tv_usec = (n % SEC / 1000) as _; } 0 }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn time(t: *mut time_t) -> time_t { let n = now(CLOCK_REALTIME); let n = (world().map_or(n, |w| day(w, n)) / SEC) as time_t; if !t.is_null() { *t = n; } n }

// ---- Waiting

/// Waits until `end` by the program's clock, a little at a time, since that clock may jump. `turn` waits for that long and says what came, if anything did.
#[allow(unused_assignments)] unsafe fn wait<R>(w: &World, end: i64, mut turn: impl FnMut(i64) -> Option<R>) -> Option<R> {
    let me = gettid_(); let first = (me as usize * 7) % SLOTS; let mut slot = None; for i in 0..SLOTS { let s = &w.waits[(first + i) % SLOTS]; if s.who.compare_exchange(0, me as u32, SeqCst, Relaxed).is_ok() { s.nth.fetch_add(1, SeqCst); s.end.store(end, SeqCst); slot = Some(s); break; } }
    // The clock jumps to whoever's time comes first, so only that one has to look often.
    let first = || w.waits.iter().all(|x| { let e = x.end.load(Relaxed); e == 0 || e >= end }); let mut slack = 0; let r = loop { let left = end - now(CLOCK_REALTIME); if left <= 0 { break turn(0); } let again = w.again.load(Acquire) != 0; #[cfg(target_os = "linux")] if again && slack == 0 { slack = prctl(PR_GET_TIMERSLACK, 0, 0, 0, 0).max(1); prctl(PR_SET_TIMERSLACK, 1 as c_ulong, 0, 0, 0); } if let Some(r) = turn(if again { left.min(if first() { 40_000 } else { 300_000 }) } else { left }) { break Some(r); } };
    #[cfg(target_os = "linux")] if slack != 0 { let e = *errno(); prctl(PR_SET_TIMERSLACK, slack as c_ulong, 0, 0, 0); *errno() = e; } #[cfg(not(target_os = "linux"))] let _ = &mut slack;
    if let Some(s) = slot { let e = *errno(); s.end.store(0, SeqCst); s.who.store(0, SeqCst); *errno() = e; } r
}
#[cfg(target_os = "linux")] unsafe fn gettid_() -> i64 { real!(syscall(c_long, c_long, c_long, c_long, c_long, c_long, c_long) -> c_long)(SYS_gettid, 0, 0, 0, 0, 0, 0) as i64 }
#[cfg(target_os = "macos")] unsafe fn gettid_() -> i64 { let mut n = 0u64; pthread_threadid_np(0 as _, &mut n); n as u32 as i64 }
unsafe fn doze(n: i64) { let t = spec(n); real!(nanosleep(*const timespec, *mut timespec) -> c_int)(&t, std::ptr::null_mut()); }
unsafe fn sleep_until(w: &World, end: i64) { wait::<()>(w, end, |n| { if n > 0 { doze(n); } None }); }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn nanosleep(a: *const timespec, b: *mut timespec) -> c_int { match again() { Some(w) if !a.is_null() => { sleep_until(w, now(CLOCK_REALTIME) + nanos(a)); 0 } _ => real!(nanosleep(*const timespec, *mut timespec) -> c_int)(a, b) } }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn usleep(n: useconds_t) -> c_int { match again() { Some(w) => { sleep_until(w, now(CLOCK_REALTIME) + n as i64 * 1000); 0 } _ => real!(usleep(useconds_t) -> c_int)(n) } }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn sleep(n: c_uint) -> c_uint { match again() { Some(w) => { sleep_until(w, now(CLOCK_REALTIME) + n as i64 * SEC); 0 } _ => real!(sleep(c_uint) -> c_uint)(n) } }
#[cfg(target_os = "linux")] #[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn clock_nanosleep(c: clockid_t, f: c_int, a: *const timespec, b: *mut timespec) -> c_int { match again() { Some(w) if counts(c) => { let left = if f & TIMER_ABSTIME != 0 { nanos(a) - now(c) } else { nanos(a) }; sleep_until(w, now(CLOCK_REALTIME) + left); 0 } _ => real!(clock_nanosleep(clockid_t, c_int, *const timespec, *mut timespec) -> c_int)(c, f, a, b) } }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn poll(p: *mut pollfd, n: nfds_t, ms: c_int) -> c_int { hand(); #[cfg(target_os = "linux")] if EARS.load(Relaxed) != 0 { watched((0..n as usize).map(|i| (*p.add(i)).fd)); let t = spec(ms.max(0) as i64 * 1_000_000); return ppoll(p, n, if ms < 0 { std::ptr::null() } else { &t }, std::ptr::null()); } let f = real!(poll(*mut pollfd, nfds_t, c_int) -> c_int); match again() { Some(w) if ms > 0 => wait(w, now(CLOCK_REALTIME) + ms as i64 * 1_000_000, |t| some(poll_for(p, n, t))).unwrap_or(0), _ => f(p, n, ms) } }
fn some(r: c_int) -> Option<c_int> { (r != 0).then_some(r) }
#[cfg(target_os = "linux")] unsafe fn poll_for(p: *mut pollfd, n: nfds_t, t: i64) -> c_int { let t = spec(t); real!(ppoll(*mut pollfd, nfds_t, *const timespec, *const sigset_t) -> c_int)(p, n, &t, std::ptr::null()) }
#[cfg(target_os = "macos")] unsafe fn poll_for(p: *mut pollfd, n: nfds_t, t: i64) -> c_int { if t > 0 { let r = real!(poll(*mut pollfd, nfds_t, c_int) -> c_int)(p, n, 0); if r != 0 { return r; } doze(t); } real!(poll(*mut pollfd, nfds_t, c_int) -> c_int)(p, n, 0) }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn select(n: c_int, r: *mut fd_set, w_: *mut fd_set, e: *mut fd_set, t: *mut timeval) -> c_int { hand();
    let f = real!(select(c_int, *mut fd_set, *mut fd_set, *mut fd_set, *mut timeval) -> c_int); #[cfg(target_os = "linux")] if EARS.load(Relaxed) != 0 { if again().is_some() { if !r.is_null() { watched((0..n).filter(|i| FD_ISSET(*i, r))); } } else { let keep = |p: *mut fd_set| (!p.is_null()).then(|| *p); let was = [keep(r), keep(w_), keep(e)]; let time = (!t.is_null()).then(|| *t); let x = f(n, r, w_, e, t); if swap().is_none() { return x; } for (p, o) in [r, w_, e].into_iter().zip(&was) { if let Some(o) = o { *p = *o; } } if let Some(o) = time { *t = o; } } } let Some(w) = again() else { return f(n, r, w_, e, t) }; if t.is_null() || (*t).tv_sec == 0 && (*t).tv_usec == 0 { return f(n, r, w_, e, t); }
    let keep = |p: *mut fd_set| (!p.is_null()).then(|| *p); let was = [keep(r), keep(w_), keep(e)]; let end = now(CLOCK_REALTIME) + (*t).tv_sec as i64 * SEC + (*t).tv_usec as i64 * 1000;
    let x = wait(w, end, |k| { for (p, o) in [r, w_, e].into_iter().zip(&was) { if let Some(o) = o { *p = *o; } } let mut t = timeval { tv_sec: (k / SEC) as _, tv_usec: (k % SEC / 1000) as _ }; some(f(n, r, w_, e, &mut t)) }).unwrap_or(0); let left = (end - now(CLOCK_REALTIME)).max(0); (*t).tv_sec = (left / SEC) as _; (*t).tv_usec = (left % SEC / 1000) as _; x
}
/// Which clock a time is meant by, if whoever says it cannot be asked: the one it is nearer to.
unsafe fn clock_of(t: i64) -> clockid_t { if (t - now(CLOCK_REALTIME)).abs() < (t - now(CLOCK_MONOTONIC)).abs() { CLOCK_REALTIME } else { CLOCK_MONOTONIC } }
/// A call reaches only who waits at that moment. Whoever waits a little at a time may just be between two turns, so every call leaves a mark. Being
/// woken for nothing is something that everybody who waits for a call has to expect.
fn calls<T>(w: &World, c: *mut T) -> &AtomicU32 { &w.calls[c as usize >> 3 & 511] }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn pthread_cond_signal(c: *mut pthread_cond_t) -> c_int { if let Some(w) = world() { calls(w, c).fetch_add(1, SeqCst); } real!(pthread_cond_signal(*mut pthread_cond_t) -> c_int)(c) }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn pthread_cond_broadcast(c: *mut pthread_cond_t) -> c_int { if let Some(w) = world() { calls(w, c).fetch_add(1, SeqCst); } real!(pthread_cond_broadcast(*mut pthread_cond_t) -> c_int)(c) }
/// Waits until a time, by a clock, for a call.
unsafe fn hark<T>(w: &World, p: *mut T, c: clockid_t, t: *const timespec, f: impl Fn(&timespec) -> c_int) -> c_int { let n = calls(w, p); let was = n.load(SeqCst); until(w, c, t, |t| { let r = f(t); if r == ETIMEDOUT && n.load(SeqCst) != was { 0 } else { r } }) }
/// Waits for something that takes a time to wait until, by a clock.
unsafe fn until(w: &World, c: clockid_t, t: *const timespec, f: impl Fn(&timespec) -> c_int) -> c_int { let end = now(CLOCK_REALTIME) + nanos(t) - now(c); wait(w, end, |k| { let r = f(&spec(real_now(c) + k)); (r != ETIMEDOUT).then_some(r) }).unwrap_or(ETIMEDOUT) }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn pthread_cond_timedwait(c: *mut pthread_cond_t, m: *mut pthread_mutex_t, t: *const timespec) -> c_int { let f = real!(pthread_cond_timedwait(*mut pthread_cond_t, *mut pthread_mutex_t, *const timespec) -> c_int); match again() { Some(w) => hark(w, c, clock_of(nanos(t)), t, |t| f(c, m, t)), _ => f(c, m, t) } }

// ---- What the system rings at a time

/// Whether midair may hold an alarm for this process.
static RINGS: AtomicU32 = AtomicU32::new(0);
fn told_two(s: Option<String>) -> Option<(i64, i64)> { let s = s?; let (a, b) = s.split_once(' ')?; Some((a.parse().ok()?, b.parse().ok()?)) }
/// Sets the alarm with midair, if this life is out of sight: how long the last one had to go, and how often it was to ring.
fn alarm_in(first: i64, every: i64) -> Option<(i64, i64)> { if again().is_none() { if first >= 0 && RINGS.swap(0, SeqCst) != 0 { ask("alarm 0 0"); } return None; } if first >= 0 { RINGS.store(1, SeqCst); } Some(told_two(ask(&format!("alarm {first} {every}"))).unwrap_or((0, 0))) }
fn val(n: i64) -> timeval { timeval { tv_sec: (n / SEC) as _, tv_usec: (n % SEC / 1000) as _ } }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn alarm(n: c_uint) -> c_uint { match alarm_in(n as i64 * SEC, 0) { Some((a, _)) => ((a + SEC - 1) / SEC) as c_uint, None => real!(alarm(c_uint) -> c_uint)(n) } }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn setitimer(k: c_int, v: *const [timeval; 2], o: *mut [timeval; 2]) -> c_int { if k == 0 && !v.is_null() { let n = |t: timeval| t.tv_sec as i64 * SEC + t.tv_usec as i64 * 1000; if let Some((a, b)) = alarm_in(n((*v)[1]), n((*v)[0])) { if !o.is_null() { *o = [val(b), val(a)]; } return 0; } } real_setitimer()(k, v as _, o as _) }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn getitimer(k: c_int, o: *mut [timeval; 2]) -> c_int { if k == 0 { if let Some((a, b)) = alarm_in(-1, 0) { *o = [val(b), val(a)]; return 0; } } real_getitimer()(k, o as _) }
#[cfg(target_os = "linux")] unsafe fn real_setitimer() -> unsafe extern "C" fn(c_int, P8, P8) -> c_int { real!(setitimer(c_int, P8, P8) -> c_int) } #[cfg(target_os = "linux")] unsafe fn real_getitimer() -> unsafe extern "C" fn(c_int, P8) -> c_int { real!(getitimer(c_int, P8) -> c_int) }
#[cfg(target_os = "macos")] mod timers { use super::*; extern "C" { pub fn setitimer(k: c_int, v: P8, o: P8) -> c_int; pub fn getitimer(k: c_int, o: P8) -> c_int; } } #[cfg(target_os = "macos")] unsafe fn real_setitimer() -> unsafe extern "C" fn(c_int, P8, P8) -> c_int { timers::setitimer } #[cfg(target_os = "macos")] unsafe fn real_getitimer() -> unsafe extern "C" fn(c_int, P8) -> c_int { timers::getitimer }

#[cfg(target_os = "linux")] mod linux { use super::*;
    unsafe fn timer_in(f: c_int, by: c_int, first: i64, every: i64) -> Option<(i64, i64)> { let w = again()?; let e = *errno(); w.asking.fetch_add(1, SeqCst); GIFT.set(f); let r = put(&format!("timer {by} {first} {every}")); GIFT.set(-1); w.asking.fetch_sub(1, SeqCst); *errno() = e; told_two(r) }
    #[no_mangle] pub unsafe extern "C" fn timerfd_settime(f: c_int, g: c_int, v: *const [timespec; 2], o: *mut [timespec; 2]) -> c_int { let r = real!(timerfd_settime(c_int, c_int, *const [timespec; 2], *mut [timespec; 2]) -> c_int); if again().is_none() || v.is_null() { return r(f, g, v, o); } /* Whether it is one at all, the system says. */ let none = [spec(0), spec(0)]; if r(f, 0, &none, std::ptr::null_mut()) != 0 { return -1; } match timer_in(f, g & 1, nanos(&(*v)[1]), nanos(&(*v)[0])) { Some((a, b)) => { if !o.is_null() { *o = [spec(b), spec(a)]; } 0 } None => r(f, g, v, o) } }
    #[no_mangle] pub unsafe extern "C" fn timerfd_gettime(f: c_int, o: *mut [timespec; 2]) -> c_int { let r = real!(timerfd_gettime(c_int, *mut [timespec; 2]) -> c_int)(f, o); if r == 0 { if let Some((a, b)) = timer_in(f, 0, -1, 0) { *o = [spec(b), spec(a)]; } } r }
    #[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn ppoll(p: *mut pollfd, n: nfds_t, t: *const timespec, s: *const sigset_t) -> c_int { hand(); let f = real!(ppoll(*mut pollfd, nfds_t, *const timespec, *const sigset_t) -> c_int); if EARS.load(Relaxed) != 0 { watched((0..n as usize).map(|i| (*p.add(i)).fd)); } let r = match again() { Some(w) if !t.is_null() && nanos(t) > 0 => wait(w, now(CLOCK_REALTIME) + nanos(t), |k| { let t = spec(k); some(f(p, n, &t, s)) }).unwrap_or(0), _ => f(p, n, t, s) }; if EARS.load(Relaxed) != 0 && swap().is_some() { return ppoll(p, n, t, s); } r }
    #[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn pselect(n: c_int, r: *mut fd_set, w: *mut fd_set, e: *mut fd_set, t: *const timespec, s: *const sigset_t) -> c_int { if again().is_some() && !t.is_null() && s.is_null() { let mut v = timeval { tv_sec: (*t).tv_sec, tv_usec: (*t).tv_nsec / 1000 }; return super::select(n, r, w, e, &mut v); } real!(pselect(c_int, *mut fd_set, *mut fd_set, *mut fd_set, *const timespec, *const sigset_t) -> c_int)(n, r, w, e, t, s) }
    unsafe fn epoll(e: c_int, v: *mut epoll_event, n: c_int, t: Option<i64>, s: *const sigset_t) -> c_int { let f = real!(epoll_pwait2(c_int, *mut epoll_event, c_int, *const timespec, *const sigset_t) -> c_int); let one = |k: Option<i64>| match k { Some(k) => { let t = spec(k); f(e, v, n, &t, s) } None => f(e, v, n, std::ptr::null(), s) }; match (again(), t) { (Some(w), Some(t)) if t > 0 => wait(w, now(CLOCK_REALTIME) + t, |k| some(one(Some(k)))).unwrap_or(0), _ => one(t) } }
    /// If the program just got its own ears back, what it was woken for may be only that.
    unsafe fn after(r: c_int, v: *mut epoll_event, more: impl FnOnce() -> c_int) -> c_int { if EARS.load(Relaxed) == 0 { return r; } let Some(own) = swap() else { return r }; let mut k = 0; for i in 0..r.max(0) as usize { let x = *v.add(i); if !own.contains(&{ x.u64 }) { *v.add(k) = x; k += 1; } } if k > 0 { k as c_int } else { more() } }
    #[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn epoll_ctl(e: c_int, o: c_int, f: c_int, v: *mut epoll_event) -> c_int { let r = real!(epoll_ctl(c_int, c_int, c_int, *mut epoll_event) -> c_int)(e, o, f, v); if r == 0 && EARS.load(Relaxed) != 0 { joined(e, o, f, v); } r }
    fn ms(t: c_int) -> Option<i64> { (t >= 0).then_some(t as i64 * 1_000_000) }
    #[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn epoll_wait(e: c_int, v: *mut epoll_event, n: c_int, t: c_int) -> c_int { hand(); if again().is_none() { let r = real!(epoll_wait(c_int, *mut epoll_event, c_int, c_int) -> c_int)(e, v, n, t); return after(r, v, || epoll_wait(e, v, n, t)); } after(epoll(e, v, n, ms(t), std::ptr::null()), v, || epoll_wait(e, v, n, t)) }
    #[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn epoll_pwait(e: c_int, v: *mut epoll_event, n: c_int, t: c_int, s: *const sigset_t) -> c_int { hand(); if again().is_none() { let r = real!(epoll_pwait(c_int, *mut epoll_event, c_int, c_int, *const sigset_t) -> c_int)(e, v, n, t, s); return after(r, v, || epoll_pwait(e, v, n, t, s)); } after(epoll(e, v, n, ms(t), s), v, || epoll_pwait(e, v, n, t, s)) }
    #[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn epoll_pwait2(e: c_int, v: *mut epoll_event, n: c_int, t: *const timespec, s: *const sigset_t) -> c_int { hand(); after(epoll(e, v, n, (!t.is_null()).then(|| nanos(t)), s), v, || epoll_pwait2(e, v, n, t, s)) }
    #[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn pthread_cond_clockwait(c: *mut pthread_cond_t, m: *mut pthread_mutex_t, k: clockid_t, t: *const timespec) -> c_int { let f = real!(pthread_cond_clockwait(*mut pthread_cond_t, *mut pthread_mutex_t, clockid_t, *const timespec) -> c_int); match again() { Some(w) => hark(w, c, k, t, |t| f(c, m, k, t)), _ => f(c, m, k, t) } }
    #[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn sem_timedwait(s: *mut sem_t, t: *const timespec) -> c_int { let f = real!(sem_timedwait(*mut sem_t, *const timespec) -> c_int); match again() { Some(w) => { let r = until(w, CLOCK_REALTIME, t, |t| if f(s, t) == 0 { 0 } else { *errno() }); if r == 0 { 0 } else { fail(r) } } _ => f(s, t) } }
    #[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn sem_clockwait(s: *mut sem_t, k: clockid_t, t: *const timespec) -> c_int { let f = real!(sem_clockwait(*mut sem_t, clockid_t, *const timespec) -> c_int); match again() { Some(w) => { let r = until(w, k, t, |t| if f(s, k, t) == 0 { 0 } else { *errno() }); if r == 0 { 0 } else { fail(r) } } _ => f(s, k, t) } }
    /// Programs that ask the system without its library's own words for it.
    #[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn syscall(n: c_long, a: c_long, b: c_long, c: c_long, d: c_long, e: c_long, g: c_long) -> c_long {
        let f = real!(syscall(c_long, c_long, c_long, c_long, c_long, c_long, c_long) -> c_long);
        if n == SYS_getppid { return getppid() as c_long; } let mut l = [a, b, c, d, e, g]; if world().is_some() && numbered(n, &mut l) { return tell(f(n, l[0], l[1], l[2], l[3], l[4], l[5]) as c_int) as c_long; } let [a, b, c, d, e, g] = l;
        match n {
            // This way of asking goes past everybody. Not every system has it, so whoever uses it can do without.
            SYS_io_uring_setup if world().is_some() => fail(ENOSYS) as c_long,
            SYS_getrandom if world().is_some() => chance(std::slice::from_raw_parts_mut(a as *mut u8, b as usize), 0) as c_long,
            SYS_clock_gettime => super::clock_gettime(a as _, b as _) as c_long, SYS_statx => super::statx(a as _, b as _, c as _, d as _, e as _) as c_long, SYS_openat => super::openat64(a as _, b as _, c as _, d as _) as c_long,
            SYS_futex if d != 0 => { let o = b as c_int & 127; let abs = o == FUTEX_WAIT_BITSET; if o != FUTEX_WAIT && !abs { return f(n, a, b, c, d, e, g); } let Some(w) = again() else { return f(n, a, b, c, d, e, g) }; let t = d as *const timespec; let k = if b as c_int & FUTEX_CLOCK_REALTIME != 0 { CLOCK_REALTIME } else { CLOCK_MONOTONIC }; let end = now(CLOCK_REALTIME) + if abs { nanos(t) - now(k) } else { nanos(t) };
                wait(w, end, |x| { let t = spec(if abs { real_now(k) + x } else { x }); let r = f(n, a, b, c, &t as *const _ as c_long, e, g); (r == 0 || *errno() != ETIMEDOUT).then_some(r) }).unwrap_or_else(|| fail(ETIMEDOUT) as c_long) }
            _ => f(n, a, b, c, d, e, g),
        }
    }
}

// ---- Chance

/// Falls the way it fell the last time. Nobody else can know how, since the seed is a secret of this run.
unsafe fn chance(b: &mut [u8], by: usize) -> ssize_t { let Some(w) = world() else { return 0 }; let (me, _, n) = THREAD.get(); let me = if me == 0 { mix(5, STRAY.fetch_add(1, SeqCst)) | 1 } else { me }; THREAD.set((me, THREAD.get().1, n + 1)); books().chance(w, who(), me, n, (by & 4095) as u32, b); b.len() as ssize_t }
/// Hands on where it was called from, after what it was called with. Within a page that is the same in every process, wherever the system puts the program's code.
#[cfg(target_arch = "x86_64")] macro_rules! intel { (0) => { "rdi" }; (1) => { "rsi" }; (2) => { "rdx" }; (3) => { "rcx" }; (4) => { "r8" }; }
macro_rules! asks { ($($(#[$c:meta])* $n:ident $k:tt ($($a:ident: $t:ty),*) $by:ident -> $r:ty $b:block)*) => { $(
    $(#[$c])* #[cfg(any(target_arch = "x86_64", target_arch = "aarch64", target_arch = "riscv64"))] #[cfg_attr(not(target_os = "macos"), no_mangle)] #[unsafe(naked)] pub unsafe extern "C" fn $n($($a: $t),*) -> $r {
        #[cfg(target_arch = "x86_64")] std::arch::naked_asm!(concat!("mov ", intel!($k), ", [rsp]"), "jmp {f}", f = sym $n::f);
        #[cfg(target_arch = "aarch64")] std::arch::naked_asm!(concat!("mov x", $k, ", x30"), "b {f}", f = sym $n::f);
        #[cfg(target_arch = "riscv64")] std::arch::naked_asm!(concat!("mv a", $k, ", ra"), "tail {f}", f = sym $n::f);
    }
    $(#[$c])* mod $n { use super::*; pub unsafe extern "C" fn f($($a: $t,)* $by: usize) -> $r $b }
    $(#[$c])* #[cfg(not(any(target_arch = "x86_64", target_arch = "aarch64", target_arch = "riscv64")))] #[no_mangle] pub unsafe extern "C" fn $n($($a: $t),*) -> $r { $n::f($($a,)* 0) }
)* }; }
// Which thread this is: which one of those that the same thread began. Then how many it began itself, and how many times it asked for chance.
thread_local! { static THREAD: std::cell::Cell<(u64, u64, u64)> = const { std::cell::Cell::new((0, 0, 0)) }; }
static STRAY: AtomicU64 = AtomicU64::new(0);
type Start = extern "C" fn(*mut c_void) -> *mut c_void;
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn pthread_create(t: *mut pthread_t, a: *const pthread_attr_t, f: Start, p: *mut c_void) -> c_int {
    struct Born(Start, *mut c_void, u64); extern "C" fn born(p: *mut c_void) -> *mut c_void { let b = *unsafe { Box::from_raw(p as *mut Born) }; THREAD.set((b.2, 0, 0)); b.0(b.1) }
    let real = real!(pthread_create(*mut pthread_t, *const pthread_attr_t, Start, *mut c_void) -> c_int); if world().is_none() { return real(t, a, f, p); } let (me, kids, n) = THREAD.get(); THREAD.set((me, kids + 1, n)); let b = Box::into_raw(Box::new(Born(f, p, mix(me, kids + 1) | 1))); let r = real(t, a, born, b as _); if r != 0 { drop(Box::from_raw(b)); } r
}
static WHO: AtomicU64 = AtomicU64::new(0); static FORKS: AtomicU64 = AtomicU64::new(0);
/// Which process of the program this is: what it was started as and which one of those, and for a copy of a process, which copy.
fn who() -> u64 { let w = WHO.load(SeqCst); if w != 0 { return w; } /* Two programs that are to have the same chance are called with other ports and other places. */ let like = unsafe { env(c"MIDAIR_CHANCE") }.is_some(); let h = std::env::args_os().fold(7, |h, a| a.as_encoded_bytes().iter().filter(|b| !like || !b.is_ascii_digit()).fold(mix(h, 1), |h, b| mix(h, *b as u64))); let k = h; let w = world().and_then(|w| w.one_more(k)).map(|n| mix(k, n)).or_else(|| ask(&format!("who {h}")).and_then(|s| s.parse().ok())).unwrap_or(h).max(1); WHO.store(w, SeqCst); w }
unsafe extern "C" fn forking() { if WHO.load(SeqCst) == 0 && world().is_some() { who(); } FORKS.fetch_add(1, SeqCst); }
unsafe extern "C" fn forked() { HAND.set(false); TAKEN.store(0, SeqCst); let w = WHO.load(SeqCst); if w != 0 { WHO.store(mix(w, FORKS.load(SeqCst)).max(1), SeqCst); } #[cfg(target_os = "macos")] door::me(); }
asks! {
    getentropy 2 (p: *mut c_void, n: size_t) by -> c_int { if world().is_none() { return real!(getentropy(*mut c_void, size_t) -> c_int)(p, n); } if n > 256 { return fail(EIO); } chance(std::slice::from_raw_parts_mut(p as *mut u8, n), by); 0 }
    #[cfg(target_os = "linux")] getrandom 3 (p: *mut c_void, n: size_t, f: c_uint) by -> ssize_t { if world().is_none() { return real!(getrandom(*mut c_void, size_t, c_uint) -> ssize_t)(p, n, f); } chance(std::slice::from_raw_parts_mut(p as *mut u8, n), by) }
    arc4random_buf 2 (p: *mut c_void, n: size_t) by -> () { if n > 0 { for b in std::slice::from_raw_parts_mut(p as *mut u8, n).chunks_mut(256) { getentropy::f(b.as_mut_ptr() as _, b.len(), by); } } }
    arc4random 0 () by -> u32 { let mut b = [0u8; 4]; getentropy::f(b.as_mut_ptr() as _, 4, by); u32::from_ne_bytes(b) }
    arc4random_uniform 1 (n: u32) by -> u32 { if n < 2 { return 0; } let low = n.wrapping_neg() % n; loop { let x = arc4random::f(by); if x >= low { return x % n; } } }
    #[cfg(not(target_os = "macos"))] RAND_bytes 2 (p: *mut u8, n: c_int) by -> c_int { if world().is_none() || n < 0 { return real!(RAND_bytes(*mut u8, c_int) -> c_int)(p, n); } chance(std::slice::from_raw_parts_mut(p, n as usize), by); 1 }
    #[cfg(not(target_os = "macos"))] RAND_priv_bytes 2 (p: *mut u8, n: c_int) by -> c_int { if world().is_none() || n < 0 { return real!(RAND_priv_bytes(*mut u8, c_int) -> c_int)(p, n); } chance(std::slice::from_raw_parts_mut(p, n as usize), by); 1 }
    #[cfg(not(target_os = "macos"))] RAND_bytes_ex 4 (c: *mut c_void, p: *mut u8, n: size_t, s: c_uint) by -> c_int { if world().is_none() { return real!(RAND_bytes_ex(*mut c_void, *mut u8, size_t, c_uint) -> c_int)(c, p, n, s); } chance(std::slice::from_raw_parts_mut(p, n), by); 1 }
    #[cfg(not(target_os = "macos"))] RAND_priv_bytes_ex 4 (c: *mut c_void, p: *mut u8, n: size_t, s: c_uint) by -> c_int { if world().is_none() { return real!(RAND_priv_bytes_ex(*mut c_void, *mut u8, size_t, c_uint) -> c_int)(c, p, n, s); } chance(std::slice::from_raw_parts_mut(p, n), by); 1 }
}
// The library that most programs of all kinds have their secrets from keeps some chance in store for every thread. Which thread asks can change.
unsafe fn is_chance(p: P8) -> bool { !p.is_null() && matches!(std::ffi::CStr::from_ptr(p).to_bytes(), b"/dev/urandom" | b"/dev/random") && world().is_some() }
/// A file full of chance.
unsafe fn dice(f: c_int) -> c_int { let mut b = vec![0u8; 1 << 16]; chance(&mut b, 0); let t = tmpfile_(); if t < 0 { return t; } let mut k = 0; while k < b.len() { let n = write(t, b[k..].as_ptr() as _, b.len() - k); if n <= 0 { break; } k += n as usize; } lseek(t, 0, SEEK_SET); if f & O_CLOEXEC != 0 { fcntl(t, F_SETFD, FD_CLOEXEC); } if t < 1024 { DICE[t as usize / 64].fetch_or(1 << (t % 64), SeqCst); } t }
/// Which files stand for the system's source of chance. Some programs make sure that it is a device, and end if it is not.
static DICE: [AtomicU64; 16] = [const { AtomicU64::new(0) }; 16];
fn a_die(f: c_int) -> bool { (0..1024).contains(&f) && DICE[f as usize / 64].load(Relaxed) >> (f % 64) & 1 != 0 }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn fstat(f: c_int, b: *mut stat) -> c_int { let r = real!(fstat(c_int, *mut stat) -> c_int)(f, b); if r == 0 && a_die(f) { (*b).st_mode = (*b).st_mode & !S_IFMT | S_IFCHR; } r }
#[cfg(target_os = "linux")] #[no_mangle] pub unsafe extern "C" fn fstat64(f: c_int, b: *mut stat64) -> c_int { let r = real!(fstat64(c_int, *mut stat64) -> c_int)(f, b); if r == 0 && a_die(f) { (*b).st_mode = (*b).st_mode & !S_IFMT | S_IFCHR; } r }
#[cfg(target_os = "linux")] unsafe fn tmpfile_() -> c_int { memfd_create(c"chance".as_ptr(), 0) }
#[cfg(target_os = "macos")] unsafe fn tmpfile_() -> c_int { let mut n = *b"/tmp/midair-XXXXXX\0"; let f = mkstemp(n.as_mut_ptr() as _); unlink(n.as_ptr() as _); f }

// ---- Files

/// Tells midair which file was read: when it changes, there is a new version of the program. What the program itself writes says nothing.
/// (Opening a directory says nothing yet: many programs only do that to have it written to the disk. Going through it does.)
unsafe fn read_from(f: c_int, flags: c_int) { if f < 0 || world().is_none() { return; } let e = *errno(); let mut s: stat = std::mem::zeroed(); if flags != LIST && fstat(f, &mut s) == 0 && s.st_mode & S_IFMT == S_IFDIR { return; }
    // The same file as it was the last time. If it were called something else now, something about it would have changed, unless it has several names.
    if flags != LIST && s.st_mode & S_IFMT == S_IFREG && s.st_nlink == 1 { static DONE: [AtomicU64; 8192] = [const { AtomicU64::new(0) }; 8192]; let h = [s.st_ino as u64, s.st_size as u64, s.st_mtime as u64, s.st_mtime_nsec as u64, s.st_ctime as u64, s.st_ctime_nsec as u64, flags as u32 as u64].iter().fold(s.st_dev as u64, |h, x| mix(h, *x)) | 1; if DONE[(h >> 13) as usize % 8192].swap(h, Relaxed) == h { *errno() = e; return; } }
    let mut b = [0u8; 4100]; let n = where_is(f, &mut b[1..]); if n > 0 && b[1] == b'/' && ![&b"/proc/"[..], b"/sys/", b"/dev/"].iter().any(|p| b[1..].starts_with(p)) { let read = flags == LIST || flags & O_ACCMODE == O_RDONLY; b[0] = if read { b'r' } else { b'w' };
    // What it was like goes along, so that a change is never missed, however early it comes.
    let mut n = n + 1; if read && flags != LIST { let mut m = String::new(); let _ = std::fmt::Write::write_fmt(&mut m, format_args!("\t{} {} {}", s.st_size.max(0), s.st_mtime.max(0), s.st_mtime_nsec)); let m = m.as_bytes(); if n + m.len() < 4099 { b[n..n + m.len()].copy_from_slice(m); n += m.len(); } } note(&mut b, n); } *errno() = e; }
/// A file that the program looked at, or looked for in vain.
unsafe fn looked(d: c_int, p: P8, r: c_int) {
    if world().is_none() || p.is_null() || *p == 0 { return; } let e = *errno(); if r != 0 && e != ENOENT && e != ENOTDIR { return; } let s = std::ffi::CStr::from_ptr(p).to_bytes(); static DONE: [AtomicU64; 8192] = [const { AtomicU64::new(0) }; 8192]; /* Where the program is matters only for what is named from there. */ let from = if *p == b'/' as c_char { (0, 0) } else { (d as u32 as u64, WHERE.load(Relaxed) as u64) }; let h = s.iter().fold(mix(from.0, from.1 * 2 + (r != 0) as u64), |h, c| (h ^ *c as u64).wrapping_mul(0x100000001b3)) | 1; if DONE[(h >> 13) as usize % 8192].swap(h, Relaxed) == h { return; }
    let mut b = [0u8; 4200]; if let Some(n) = canon(d, p, &mut b).or_else(|| (s[0] == b'/' && s.len() < 4000).then(|| { b[..s.len()].copy_from_slice(s); s.len() })) { let mut o = [0u8; 4202]; o[0] = b'l'; o[1..=n].copy_from_slice(&b[..n]); if ![&b"/proc/"[..], b"/sys/", b"/dev/"].iter().any(|p| b.starts_with(p)) && !b[..n].contains(&b'\n') { note(&mut o, n + 1); } } *errno() = e;
}
/// How often the program went to another directory.
static WHERE: AtomicU32 = AtomicU32::new(0);
const LIST: c_int = -1;
unsafe fn note(b: &mut [u8], n: usize) {
    let Some(w) = world() else { return }; let h = b[..n].iter().fold(11, |h, c| mix(h, *c as u64)) | 1; let s = &w.said[(h >> 8) as usize % 8192]; if s.load(Relaxed) == h { return; }
    let Some(d) = env(c"MIDAIR_LIFE") else { return }; let f = real!(open(P8, c_int, c_int) -> c_int)(join(d.to_bytes(), b"/files").as_ptr() as _, O_WRONLY | O_APPEND | O_CREAT | O_CLOEXEC, 0o600); if f >= 0 { b[n] = b'\n'; write(f, b.as_ptr() as _, n + 1); shut(f); s.store(h, Relaxed); }
}
#[cfg(target_os = "linux")] unsafe fn where_is(f: c_int, b: &mut [u8]) -> usize { let mut p = *b"/proc/self/fd/\0\0\0\0\0\0\0\0\0\0\0\0"; let mut n = f; let mut d = [0u8; 10]; let mut k = 0; loop { d[k] = b'0' + (n % 10) as u8; n /= 10; k += 1; if n == 0 { break; } } for i in 0..k { p[14 + i] = d[k - 1 - i]; } real!(readlinkat(c_int, P8, *mut c_char, size_t) -> ssize_t)(HERE, p.as_ptr() as _, b.as_mut_ptr() as _, 4095).max(0) as usize }
#[cfg(target_os = "macos")] unsafe fn where_is(f: c_int, b: &mut [u8]) -> usize { if fcntl(f, F_GETPATH, b.as_mut_ptr()) != 0 { return 0; } b.iter().position(|c| *c == 0).unwrap_or(0) }

const HERE: c_int = AT_FDCWD;
fn up(s: &[u8]) -> bool { s.split(|c| *c == b'/').any(|x| x == b".." || x == b".") }
/// Takes the steps back up out of a path, unless they lead back over a link to somewhere else.
unsafe fn tidy(b: &mut [u8; 4200], n: usize) -> usize { let t = b[..n].to_vec(); let mut o: Vec<u8> = vec![]; for x in t.split(|c| *c == b'/').filter(|x| !x.is_empty() && *x != b".") { if x == b".." && !o.ends_with(b"/..") { let c = std::ffi::CString::new(if o.is_empty() { b"/".to_vec() } else { o.clone() }).unwrap(); let mut s: stat = std::mem::zeroed(); if real!(lstat(P8, *mut stat) -> c_int)(c.as_ptr(), &mut s) != 0 || s.st_mode & S_IFMT != S_IFLNK { let k = o.iter().rposition(|c| *c == b'/').unwrap_or(0); o.truncate(k); continue; } } o.push(b'/'); o.extend_from_slice(x); } if o.is_empty() { o.push(b'/'); } *b = [0; 4200]; b[..o.len()].copy_from_slice(&o); o.len() }
/// Where a path leads, without anything that only stands for something else, except for its last part.
unsafe fn canon(d: c_int, p: P8, out: &mut [u8; 4200]) -> Option<usize> {
    let s = std::ffi::CStr::from_ptr(p).to_bytes(); let s = { let mut k = s.len(); while k > 1 && s[k - 1] == b'/' { k -= 1; } &s[..k] }; if s.is_empty() || s.len() > 3000 { return None; } let mut full = [0u8; 4200]; let mut n = 0;
    if s[0] != b'/' { if d == HERE { if real!(getcwd(*mut c_char, size_t) -> *mut c_char)(full.as_mut_ptr() as _, 1100).is_null() { return None; } n = full.iter().position(|c| *c == 0)?; } else { n = where_is(d, &mut full); } if n == 0 { return None; } full[n] = b'/'; n += 1; } full[n..n + s.len()].copy_from_slice(s); n += s.len(); full[n] = 0; if hidden() { if s[0] != b'/' { if let Some(q) = std::ffi::CString::new(&full[..n - s.len() - 1]).ok().and_then(|c| back(c.as_ptr())) { let t = [q.as_bytes(), b"/", s].concat(); if t.len() < 4100 { full = [0; 4200]; n = t.len(); full[..n].copy_from_slice(&t); } } } if up(s) { n = tidy(&mut full, n); } }
    let cut = full[..n].iter().rposition(|c| *c == b'/')?; let last = &full[cut + 1..n]; if last == b"." || last == b".." || last.is_empty() { return None; } let mut dir = [0u8; 4200]; dir[..cut].copy_from_slice(&full[..cut]); if cut == 0 { dir[0] = b'/'; }
    let known = hidden(); if known { if let Some(k) = Way::find(&dir[..cut], out) { if k + last.len() + 2 >= 4096 { return None; } let k = if k > 1 { out[k] = b'/'; k + 1 } else { k }; out[k..k + last.len()].copy_from_slice(last); out[k + last.len()] = 0; return Some(k + last.len()); } } let stamp = Way::stamp(); let mut r = really(dir.as_ptr() as _); if r.is_none() && hidden() { if let Some(q) = place(HERE, dir.as_ptr() as _, 'r') { r = really(q.as_ptr()); } } let r = r?; let q = back(r.as_ptr()); let q = q.as_ref().unwrap_or(&r).to_bytes(); let k = q.len(); if known { Way::keep(&dir[..cut], q, stamp); } let ok = k + last.len() + 2 < 4096; if ok { out[..k].copy_from_slice(q); let k = if k > 1 { out[k] = b'/'; k + 1 } else { k }; out[k..k + last.len()].copy_from_slice(last); out[k + last.len()] = 0; } ok.then_some(if k > 1 { k + 1 } else { k } + last.len())
}
/// Where directories really are, for a program that lives through something again and asks for that with every file. That is forgotten as soon as anything
/// is moved or comes in, and soon after in any case.
struct Way { busy: AtomicU32, text: std::cell::UnsafeCell<([u64; 2], [u16; 2], [u8; 476])> } unsafe impl Sync for Way {} static WAYS: [Way; 1024] = [const { Way { busy: AtomicU32::new(0), text: std::cell::UnsafeCell::new(([0; 2], [0; 2], [0; 476])) } }; 1024];
thread_local! { /** Whether this thread has just moved something, or is about to. */ static MOVES: std::cell::Cell<bool> = const { std::cell::Cell::new(false) }; }
impl Way {
    unsafe fn stamp() -> u64 { let Some(w) = world() else { return 0 }; if MOVES.replace(false) { w.moved.fetch_add(1, SeqCst); } let mut t: timespec = std::mem::zeroed(); real!(clock_gettime(clockid_t, *mut timespec) -> c_int)(#[cfg(target_os = "linux")] CLOCK_MONOTONIC_COARSE, #[cfg(not(target_os = "linux"))] CLOCK_MONOTONIC, &mut t); mix(mix(w.turn.load(SeqCst), w.moved.load(SeqCst) as u64), (t.tv_sec as u64) << 4 | t.tv_nsec as u64 >> 26) | 1 }
    fn of(d: &[u8]) -> (u64, &'static Way) { let h = d.iter().fold(17, |h: u64, c| (h ^ *c as u64).wrapping_mul(0x100000001b3)); (h, &WAYS[(h >> 20) as usize % 1024]) }
    unsafe fn find(d: &[u8], out: &mut [u8]) -> Option<usize> { let (h, w) = Way::of(d); let now = Way::stamp(); if w.busy.compare_exchange(0, 1, SeqCst, SeqCst).is_err() { return None; } let ([a, t], [n, m], b) = &*w.text.get(); let (n, m) = (*n as usize, *m as usize); let r = (*a == h && *t == now && b[..n] == *d).then(|| { out[..m].copy_from_slice(&b[n..n + m]); m }); w.busy.store(0, SeqCst); r }
    unsafe fn keep(d: &[u8], q: &[u8], stamp: u64) { let (h, w) = Way::of(d); let (n, m) = (d.len(), q.len()); if n + m > 476 || w.busy.compare_exchange(0, 1, SeqCst, SeqCst).is_err() { return; } let (a, l, b) = &mut *w.text.get(); *a = [h, stamp]; *l = [n as u16, m as u16]; b[..n].copy_from_slice(d); b[n..n + m].copy_from_slice(q); w.busy.store(0, SeqCst); }
}
/// What a path really is. The system knows that of whatever is open, which takes far less than following every step of it.
unsafe fn really(p: P8) -> Option<std::ffi::CString> { let mut b = [0u8; 4200]; #[cfg(target_os = "linux")] { let f = real!(open(P8, c_int, c_int) -> c_int)(p, O_PATH | O_CLOEXEC, 0); if f < 0 { return None; } let n = where_is(f, &mut b); shut(f); if n > 0 && b[0] == b'/' && !b[..n].ends_with(b" (deleted)") { return std::ffi::CString::new(&b[..n]).ok(); } }
    // The program's own memory is never used here: it may be what asks, while it is still being set up.
    let r = real!(realpath(P8, *mut c_char) -> *mut c_char)(p, b.as_mut_ptr() as _); if r.is_null() { None } else { Some(std::ffi::CStr::from_ptr(r).to_owned()) } }
/// Whether the program lives through something again and has files of its own.
fn hidden() -> bool { again().is_some_and(|w| w.kept.load(Acquire) != 0) }
/// The name that the program knows something by which midair has put elsewhere.
unsafe fn back(p: P8) -> Option<std::ffi::CString> { if !hidden() { return None; } let s = std::ffi::CStr::from_ptr(p).to_bytes(); if !s.windows(7).any(|w| w == b"midair-") || s.contains(&b'\n') { return None; } if let Some(q) = again().and_then(|w| w.room(s, true, true)) { return std::ffi::CString::new(q).ok(); } let e = *errno(); let a = ask(&format!("back {}", std::str::from_utf8(s).ok()?)); *errno() = e; a.filter(|a| !a.is_empty()).and_then(|a| std::ffi::CString::new(a).ok()) }
/// Where a file really is. While the program lives through something again, what it writes stays apart from what is there, and what it wrote
/// back then is as it was before. While it runs as usual, midair only keeps what a file was like before it is written for the first time.
unsafe fn place(d: c_int, p: P8, how: char) -> Option<std::ffi::CString> {
    let w = world()?; if how != 'r' { w.moved.fetch_add(1, SeqCst); MOVES.set(true); } if p.is_null() { return None; } #[cfg(target_os = "linux")] if *p == b'/' as c_char && *p.add(1) == b'p' as c_char && *p.add(2) == b'r' as c_char { if let Some(q) = by_number(p) { return Some(q); } } let hidden = w.again.load(Acquire) != 0; if how == 'r' && !(hidden && w.kept.load(Acquire) != 0) { return None; } let e = *errno();
    let r = (|| { let mut b = [0u8; 4200]; let n = canon(d, p, &mut b)?; let s = &b[..n]; if [&b"/proc/"[..], b"/sys/", b"/dev/"].iter().any(|p| s.starts_with(p)) || s.contains(&b'\n') { return None; }
        if !hidden { static DONE: [AtomicU64; 1024] = [const { AtomicU64::new(0) }; 1024]; let h = s.iter().fold(13, |h, c| mix(h, *c as u64)) | 1; if DONE[(h >> 8) as usize % 1024].swap(h, Relaxed) == h { return None; } }
        if how == 'r' && !w.marked(s, false) { return if *p != b'/' as c_char && up(std::ffi::CStr::from_ptr(p).to_bytes()) { std::ffi::CString::new(s).ok() } else { None }; }
        if how == 'r' || hidden && w.ears.load(Relaxed) == 0 { if let Some(q) = w.room(s, false, matches!(how, 'r' | 'w')) { if how != 'r' { let mut b = [0u8; 4202]; b[0] = b'w'; b[1..=n].copy_from_slice(s); note(&mut b, n + 1); } return std::ffi::CString::new(q).ok(); } }
        let a = ask(&format!("file {how} {}", std::str::from_utf8(s).ok()?))?; if a == "=" && hidden && *p != b'/' as c_char && up(std::ffi::CStr::from_ptr(p).to_bytes()) { return std::ffi::CString::new(s).ok(); } (!a.is_empty() && a != "=").then(|| std::ffi::CString::new(a).unwrap()) })(); *errno() = e; r
}
fn or(p: P8, q: &Option<std::ffi::CString>) -> P8 { q.as_ref().map_or(p, |q| q.as_ptr()) }
fn way(f: c_int) -> char { if f & O_ACCMODE == O_RDONLY && f & (O_CREAT | O_TRUNC) == 0 { 'r' } else { 'w' } }
macro_rules! opens { ($($n:ident),*) => { $(#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn $n(p: P8, f: c_int, m: c_int) -> c_int { if is_chance(p) { return dice(f); } let q = place(HERE, p, way(f)); let r = real!($n(P8, c_int, c_int) -> c_int)(or(p, &q), f, m); if r < 0 { looked(HERE, p, r); } else if q.is_none() { read_from(r, f); } r })* } }
macro_rules! openats { ($($n:ident),*) => { $(#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn $n(d: c_int, p: P8, f: c_int, m: c_int) -> c_int { if is_chance(p) { return dice(f); } let q = place(d, p, way(f)); let r = real!($n(c_int, P8, c_int, c_int) -> c_int)(d, or(p, &q), f, m); if r < 0 { looked(d, p, r); } else if q.is_none() { read_from(r, f); } r })* } }
macro_rules! fopens { ($($n:ident),*) => { $(#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn $n(p: P8, m: P8) -> *mut FILE { if is_chance(p) { return fdopen(dice(O_CLOEXEC), m); } let k = std::ffi::CStr::from_ptr(m).to_bytes(); let read = k.first() == Some(&b'r') && !k.contains(&b'+'); let q = place(HERE, p, if read { 'r' } else { 'w' }); let r = real!($n(P8, P8) -> *mut FILE)(or(p, &q), m); if r.is_null() { looked(HERE, p, -1); } else if q.is_none() { read_from(fileno(r), if read { O_RDONLY } else { O_RDWR }); } r })* } }
opens!(open); openats!(openat); fopens!(fopen);
#[cfg(target_os = "linux")] opens!(open64); #[cfg(target_os = "linux")] openats!(openat64); #[cfg(target_os = "linux")] fopens!(fopen64);
#[cfg(target_os = "linux")] #[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn __open_2(p: P8, f: c_int) -> c_int { open(p, f, 0) }
#[cfg(target_os = "linux")] #[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn __open64_2(p: P8, f: c_int) -> c_int { open64(p, f, 0) }
#[cfg(target_os = "linux")] #[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn __openat_2(d: c_int, p: P8, f: c_int) -> c_int { openat(d, p, f, 0) }
#[cfg(target_os = "linux")] #[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn __openat64_2(d: c_int, p: P8, f: c_int) -> c_int { openat64(d, p, f, 0) }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn creat(p: P8, m: mode_t) -> c_int { open(p, O_CREAT | O_WRONLY | O_TRUNC, m as _) }
thread_local! { static HAND: std::cell::Cell<bool> = const { std::cell::Cell::new(false) }; }
/// This thread deals with somebody else, so nothing goes on without it. The system counts by itself who reads and writes.
#[inline] fn hand() { #[cfg(target_os = "linux")] if !HAND.get() { if let Some(w) = again() { w.hand(unsafe { gettid_() } as u32); HAND.set(true); } } }
#[cfg(target_os = "linux")] macro_rules! hands { ($($n:ident($($a:ident: $t:ty),*) -> $r:ty;)*) => { $(#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn $n($($a: $t),*) -> $r { hand(); real!($n($($t),*) -> $r)($($a),*) })* } }
#[cfg(target_os = "linux")] hands! {
    recv(s: c_int, b: *mut c_void, n: size_t, f: c_int) -> ssize_t; recvfrom(s: c_int, b: *mut c_void, n: size_t, f: c_int, a: *mut sockaddr, l: *mut socklen_t) -> ssize_t; recvmmsg(s: c_int, m: *mut mmsghdr, n: c_uint, f: c_int, t: *mut timespec) -> c_int;
    send(s: c_int, b: *const c_void, n: size_t, f: c_int) -> ssize_t; sendto(s: c_int, b: *const c_void, n: size_t, f: c_int, a: *const sockaddr, l: socklen_t) -> ssize_t; sendmmsg(s: c_int, m: *mut mmsghdr, n: c_uint, f: c_int) -> c_int; sendfile(o: c_int, i: c_int, f: *mut off_t, n: size_t) -> ssize_t; splice(i: c_int, a: *mut loff_t, o: c_int, b: *mut loff_t, n: size_t, f: c_uint) -> ssize_t;
}
/// Whoever wants to hear of a change hears of it before the one who made it goes on, as with the system itself.
#[inline] unsafe fn told() { if again().is_some_and(|w| w.ears.load(Relaxed) != 0) { let e = *errno(); ask("told"); *errno() = e; } }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn close(f: c_int) -> c_int { #[cfg(target_os = "linux")] if EARS.load(Relaxed) != 0 { closed(f); } if a_die(f) { DICE[f as usize / 64].fetch_and(!(1 << (f % 64)), SeqCst); } let r = real!(close(c_int) -> c_int)(f); told(); r }
/// Functions that take a path: which argument it is, what they do with it, and what they take besides it.
macro_rules! paths { ($($how:literal $n:ident(p $(, $a:ident: $t:ty)*);)*) => { $(#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn $n(p: P8 $(, $a: $t)*) -> c_int { let q = place(HERE, p, $how); let r = real!($n(P8 $(, $t)*) -> c_int)(or(p, &q) $(, $a)*); told(); r })* } }
macro_rules! looks { ($($n:ident(p $(, $a:ident: $t:ty)*);)*) => { $(#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn $n(p: P8 $(, $a: $t)*) -> c_int { let q = place(HERE, p, 'r'); let r = real!($n(P8 $(, $t)*) -> c_int)(or(p, &q) $(, $a)*); looked(HERE, p, r); r })* } }
macro_rules! looks_at { ($($n:ident(d, p $(, $a:ident: $t:ty)*);)*) => { $(#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn $n(d: c_int, p: P8 $(, $a: $t)*) -> c_int { let q = if p.is_null() || *p == 0 { None } else { place(d, p, 'r') }; let r = real!($n(c_int, P8 $(, $t)*) -> c_int)(d, or(p, &q) $(, $a)*); looked(d, p, r); r })* } }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn chdir(p: P8) -> c_int { let q = place(HERE, p, 'r'); WHERE.fetch_add(1, Relaxed); real!(chdir(P8) -> c_int)(or(p, &q)) }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn fchdir(f: c_int) -> c_int { WHERE.fetch_add(1, Relaxed); real!(fchdir(c_int) -> c_int)(f) }
macro_rules! paths_at { ($($how:literal $n:ident(d, p $(, $a:ident: $t:ty)*);)*) => { $(#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn $n(d: c_int, p: P8 $(, $a: $t)*) -> c_int { let q = if p.is_null() || *p == 0 { None } else { place(d, p, $how) }; let r = real!($n(c_int, P8 $(, $t)*) -> c_int)(d, or(p, &q) $(, $a)*); told(); r })* } }
looks! { stat(p, b: *mut stat); lstat(p, b: *mut stat); access(p, m: c_int); }
paths! { 'w' unlink(p); 'w' chown(p, u: uid_t, g: gid_t); 'w' lchown(p, u: uid_t, g: gid_t); 'x' rmdir(p); 'w' truncate(p, n: off_t); 'w' chmod(p, m: mode_t); }
looks_at! { fstatat(d, p, b: *mut stat, f: c_int); faccessat(d, p, m: c_int, f: c_int); }
paths_at! { 'w' utimensat(d, p, t: *const timespec, f: c_int); 'w' fchmodat(d, p, m: mode_t, f: c_int); }
#[cfg(target_os = "linux")] looks! { stat64(p, b: *mut stat64); lstat64(p, b: *mut stat64); }
#[cfg(target_os = "linux")] paths! { 'w' truncate64(p, n: off64_t); }
#[cfg(target_os = "linux")] looks_at! { fstatat64(d, p, b: *mut stat64, f: c_int); statx(d, p, f: c_int, m: c_uint, b: *mut c_void); }
/// How programs that were made for older systems ask what a file is like.
#[cfg(all(target_os = "linux", target_env = "gnu"))] mod older { use super::*; #[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn __xstat(v: c_int, p: P8, b: *mut stat) -> c_int { let q = place(HERE, p, 'r'); let r = real!(__xstat(c_int, P8, *mut stat) -> c_int)(v, or(p, &q), b); looked(HERE, p, r); r } #[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn __lxstat(v: c_int, p: P8, b: *mut stat) -> c_int { let q = place(HERE, p, 'r'); real!(__lxstat(c_int, P8, *mut stat) -> c_int)(v, or(p, &q), b) } #[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn __xstat64(v: c_int, p: P8, b: *mut stat) -> c_int { let q = place(HERE, p, 'r'); let r = real!(__xstat64(c_int, P8, *mut stat) -> c_int)(v, or(p, &q), b); looked(HERE, p, r); r } #[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn __lxstat64(v: c_int, p: P8, b: *mut stat) -> c_int { let q = place(HERE, p, 'r'); real!(__lxstat64(c_int, P8, *mut stat) -> c_int)(v, or(p, &q), b) } }
/// A file that was written under another name first.
unsafe fn moved(p: P8) { if world().is_none() { return; } let e = *errno(); if let Some(r) = really(p) { let s = r.to_bytes(); if s.len() < 4096 { let mut b = [0u8; 4100]; b[0] = b'w'; b[1..=s.len()].copy_from_slice(s); note(&mut b, s.len() + 1); } } *errno() = e; }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn rename(a: P8, b: P8) -> c_int { renameat(HERE, a, HERE, b) }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn renameat(d: c_int, a: P8, e: c_int, b: P8) -> c_int { let (x, y) = (place(d, a, 'm'), place(e, b, 'm')); let r = real!(renameat(c_int, P8, c_int, P8) -> c_int)(d, or(a, &x), e, or(b, &y)); told(); if r == 0 && y.is_none() && (e == HERE || *b == b'/' as c_char) { moved(b); } r }
#[cfg(target_os = "linux")] #[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn renameat2(d: c_int, a: P8, e: c_int, b: P8, f: c_uint) -> c_int { let (x, y) = (place(d, a, 'm'), place(e, b, 'm')); let r = real!(renameat2(c_int, P8, c_int, P8, c_uint) -> c_int)(d, or(a, &x), e, or(b, &y), f); told(); if r == 0 && y.is_none() && (e == HERE || *b == b'/' as c_char) { moved(b); } r }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn linkat(d: c_int, a: P8, e: c_int, b: P8, f: c_int) -> c_int { let x = if *a == 0 || std::ffi::CStr::from_ptr(a).to_bytes().starts_with(b"/proc/self/fd/") { None } else { place(d, a, 'r') }; let y = place(e, b, 'w'); let r = real!(linkat(c_int, P8, c_int, P8, c_int) -> c_int)(d, or(a, &x), e, or(b, &y), f); if r == 0 && y.is_none() && (e == HERE || *b == b'/' as c_char) { moved(b); } r }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn link(a: P8, b: P8) -> c_int { let (x, y) = (place(HERE, a, 'r'), place(HERE, b, 'w')); let r = real!(link(P8, P8) -> c_int)(or(a, &x), or(b, &y)); if r == 0 && y.is_none() { moved(b); } r }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn mkdir(p: P8, m: mode_t) -> c_int { mkdirat(HERE, p, m) }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn mkdirat(d: c_int, p: P8, m: mode_t) -> c_int { let q = place(d, p, 'd'); if q.as_ref().is_some_and(|q| q.as_bytes() == b"!") { return 0; } let r = real!(mkdirat(c_int, P8, mode_t) -> c_int)(d, or(p, &q), m); if r == 0 && q.is_none() { moved(p); } r }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn unlinkat(d: c_int, p: P8, f: c_int) -> c_int { let q = place(d, p, if f & AT_REMOVEDIR != 0 { 'x' } else { 'w' }); real!(unlinkat(c_int, P8, c_int) -> c_int)(d, or(p, &q), f) }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn remove(p: P8) -> c_int { if unlink(p) == 0 { return 0; } if *errno() == EISDIR || *errno() == EPERM { rmdir(p) } else { -1 } }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn symlink(a: P8, b: P8) -> c_int { symlinkat(a, HERE, b) }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn symlinkat(a: P8, d: c_int, b: P8) -> c_int { let q = place(d, b, 'w'); real!(symlinkat(P8, c_int, P8) -> c_int)(a, d, or(b, &q)) }
/// Whoever asks where something is hears the name it goes by, not where midair has put it.
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn realpath(p: P8, o: *mut c_char) -> *mut c_char { let q = place(HERE, p, 'r'); let r = real!(realpath(P8, *mut c_char) -> *mut c_char)(or(p, &q), o); if r.is_null() && hidden() && q.is_none() && !p.is_null() { let mut b = [0u8; 4200]; if let Some(n) = canon(HERE, p, &mut b) { b[n] = 0; if let Some(q) = place(HERE, b.as_ptr() as _, 'r') { return named(real!(realpath(P8, *mut c_char) -> *mut c_char)(q.as_ptr(), o), o); } } } named(r, o) }
/// Puts the name in place of what was found, in the same room or in new one.
unsafe fn named(r: *mut c_char, o: *mut c_char) -> *mut c_char { if r.is_null() { return r; } let Some(b) = back(r) else { return r }; if o.is_null() { free(r as _); return strdup(b.as_ptr()); } strcpy(o, b.as_ptr()) }
#[cfg(target_os = "linux")] #[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn canonicalize_file_name(p: P8) -> *mut c_char { realpath(p, std::ptr::null_mut()) }
#[cfg(target_os = "linux")] #[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn __realpath_chk(p: P8, o: *mut c_char, _: size_t) -> *mut c_char { realpath(p, o) }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn getcwd(o: *mut c_char, n: size_t) -> *mut c_char { let r = real!(getcwd(*mut c_char, size_t) -> *mut c_char)(o, n); if r.is_null() { return r; } let Some(b) = back(r) else { return r }; if o.is_null() { free(r as _); return strdup(b.as_ptr()); } if b.as_bytes_with_nul().len() > n { *errno() = ERANGE; return std::ptr::null_mut(); } strcpy(o, b.as_ptr()) }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn readlinkat(d: c_int, p: P8, o: *mut c_char, n: size_t) -> ssize_t { let q = if p.is_null() || *p == 0 { None } else { place(d, p, 'r') }; let r = real!(readlinkat(c_int, P8, *mut c_char, size_t) -> ssize_t)(d, or(p, &q), o, n); if r <= 0 || !hidden() { return r; } let mut t = std::slice::from_raw_parts(o as *const u8, r as usize).to_vec(); t.push(0); let Some(b) = back(t.as_ptr() as _) else { return r }; let k = b.as_bytes().len().min(n); std::ptr::copy_nonoverlapping(b.as_ptr(), o, k); k as ssize_t }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn readlink(p: P8, o: *mut c_char, n: size_t) -> ssize_t { readlinkat(HERE, p, o, n) }
/// Names for new files are chance too, and the files themselves are the program's.
unsafe fn made(t: *mut c_char, tail: c_int, mut make: impl FnMut(P8) -> c_int) -> c_int { let n = strlen(t); let tail = tail.max(0) as usize; if n < 6 + tail || std::slice::from_raw_parts(t.add(n - tail - 6) as *const u8, 6) != b"XXXXXX" { return fail(EINVAL); } for _ in 0..1000 { let mut b = [0u8; 6]; chance(&mut b, 0); for (i, c) in b.iter().enumerate() { *t.add(n - tail - 6 + i) = b"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"[*c as usize % 62] as c_char; } let r = make(t); if r >= 0 || *errno() != EEXIST { return r; } } fail(EEXIST) }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn mkostemps(t: *mut c_char, k: c_int, f: c_int) -> c_int { made(t, k, |p| open(p, f & !O_ACCMODE | O_RDWR | O_CREAT | O_EXCL, 0o600)) }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn mkstemps(t: *mut c_char, k: c_int) -> c_int { mkostemps(t, k, 0) }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn mkostemp(t: *mut c_char, f: c_int) -> c_int { mkostemps(t, 0, f) }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn mkstemp(t: *mut c_char) -> c_int { mkostemps(t, 0, 0) }
#[cfg(target_os = "linux")] #[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn mkstemp64(t: *mut c_char) -> c_int { mkostemps(t, 0, 0) }
#[cfg(target_os = "linux")] #[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn mkostemp64(t: *mut c_char, f: c_int) -> c_int { mkostemps(t, 0, f) }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn mkdtemp(t: *mut c_char) -> *mut c_char { if made(t, 0, |p| mkdir(p, 0o700)) < 0 { std::ptr::null_mut() } else { t } }

/// Directories that a life sees differently from what lies in them: which names it does not get to see, and which ones come on top.
struct Seen { dir: usize, not: Vec<Vec<u8>>, more: Vec<(u8, Vec<u8>)>, at: usize, last: [u64; 40] }
static SEEN: std::sync::Mutex<Vec<Box<Seen>>> = std::sync::Mutex::new(Vec::new()); static ANY: AtomicU32 = AtomicU32::new(0);
unsafe fn look_through(d: *mut DIR, p: &[u8]) { if d.is_null() || !hidden() { return; } if !world().is_some_and(|w| w.marked(p, true) && w.room(&[p, b"/x"].concat(), false, false).is_none()) { return; } let e = *errno(); if let Some(a) = std::str::from_utf8(p).ok().and_then(|p| ask(&format!("list {p}"))).filter(|a| !a.is_empty()) { let mut s = Seen { dir: d as usize, not: vec![], more: vec![], at: 0, last: [0; 40] }; for x in a.split('/').map(|x| x.as_bytes()).filter(|x| x.len() > 1) { s.not.push(x[1..].to_vec()); if x[0] != b'-' { s.more.push((match x[0] { b'd' => DT_DIR, b'l' => DT_LNK, _ => DT_REG }, x[1..].to_vec())); } } SEEN.lock().unwrap().push(Box::new(s)); ANY.fetch_add(1, SeqCst); } *errno() = e; }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn opendir(p: P8) -> *mut DIR { let q = place(HERE, p, 'r'); let d = real!(opendir(P8) -> *mut DIR)(or(p, &q)); if d.is_null() { looked(HERE, p, -1); } else if q.is_none() { read_from(dirfd(d), LIST); } if !d.is_null() && hidden() { if let Some(r) = really(or(p, &q)) { let b = back(r.as_ptr()); look_through(d, b.as_ref().unwrap_or(&r).to_bytes()); } } d }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn fdopendir(f: c_int) -> *mut DIR { let d = real!(fdopendir(c_int) -> *mut DIR)(f); if !d.is_null() && !hidden() { read_from(f, LIST); } if !d.is_null() && hidden() { let mut b = [0u8; 4200]; let n = where_is(f, &mut b); b[n] = 0; let q = back(b.as_ptr() as _); look_through(d, q.as_ref().map_or(&b[..n], |q| q.to_bytes())); } d }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn closedir(d: *mut DIR) -> c_int { if ANY.load(Relaxed) != 0 { let mut l = SEEN.lock().unwrap(); if let Some(i) = l.iter().position(|s| s.dir == d as usize) { l.swap_remove(i); ANY.fetch_sub(1, SeqCst); } } real!(closedir(*mut DIR) -> c_int)(d) }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn rewinddir(d: *mut DIR) { if ANY.load(Relaxed) != 0 { if let Some(s) = SEEN.lock().unwrap().iter_mut().find(|s| s.dir == d as usize) { s.at = 0; } } real!(rewinddir(*mut DIR) -> ())(d) }
/// What midair puts next to a file is nobody else's business.
macro_rules! listing { ($($n:ident $sort:ident -> $t:ty),*) => { $(
    #[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn $n(d: *mut DIR) -> *mut $t { loop { let e = real!($n(*mut DIR) -> *mut $t)(d); if world().is_none() { return e; } if e.is_null() { if ANY.load(Relaxed) != 0 { if let Some(s) = SEEN.lock().unwrap().iter_mut().find(|s| s.dir == d as usize) { if let Some((k, n)) = s.more.get(s.at) { s.at += 1; s.last = [0; 40]; let e = s.last.as_mut_ptr() as *mut $t; (*e).d_ino = 1 + s.at as u64; (*e).d_reclen = 320; (*e).d_type = *k; for (i, c) in n.iter().take(255).enumerate() { (*e).d_name[i] = *c as c_char; } return e; } } } return e; }
        let n = std::ffi::CStr::from_ptr((*e).d_name.as_ptr()).to_bytes(); if n.windows(8).any(|w| w == b".midair-") { continue; } if ANY.load(Relaxed) != 0 && SEEN.lock().unwrap().iter().any(|s| s.dir == d as usize && s.not.iter().any(|x| x == n)) { continue; } return e; } }
    #[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn $sort(p: P8, o: *mut *mut *mut $t, f: Option<unsafe extern "C" fn(*const $t) -> c_int>, c: Option<unsafe extern "C" fn(*mut *const $t, *mut *const $t) -> c_int>) -> c_int { let d = opendir(p); if d.is_null() { return -1; } let mut l: Vec<*mut $t> = vec![]; loop { let e = $n(d); if e.is_null() { break; } if f.is_some_and(|f| f(e) == 0) { continue; } let k = (std::mem::offset_of!($t, d_name) + strlen((*e).d_name.as_ptr()) + 8) & !7; let m = malloc(k) as *mut $t; memcpy(m as _, e as _, k); l.push(m); } closedir(d); let r = malloc((l.len() * 8).max(8)) as *mut *mut $t; std::ptr::copy_nonoverlapping(l.as_ptr(), r, l.len()); if let Some(c) = c { qsort(r as _, l.len(), 8, Some(std::mem::transmute::<unsafe extern "C" fn(*mut *const $t, *mut *const $t) -> c_int, unsafe extern "C" fn(*const c_void, *const c_void) -> c_int>(c))); } *o = r; l.len() as c_int }
)* } }
listing!(readdir scandir -> dirent); #[cfg(target_os = "linux")] listing!(readdir64 scandir64 -> dirent64);
/// Programs that a program starts may be something that it made just now. And those that never go through here, because they carry everything they
/// need in themselves, are started by midair, so that the system hands it their questions.
type List = *const *const c_char;
/// What is known about a program file as it is now, or else what midair says about it.
#[cfg(target_os = "linux")] unsafe fn kind(p: P8, which: u64, say: impl FnOnce() -> Option<bool>) -> bool { let mut s: stat = std::mem::zeroed(); let r = real!(fstatat(c_int, P8, *mut stat, c_int) -> c_int)(HERE, p, &mut s, 0); let Some(w) = world().filter(|_| r == 0) else { return say() == Some(true) }; let h = [which, s.st_dev as u64, s.st_ino as u64, s.st_size as u64, s.st_mtime as u64, s.st_mtime_nsec as u64, s.st_ctime as u64, s.st_ctime_nsec as u64].iter().fold(29, |h, c| mix(h, *c)) & !3; let k = &w.kinds[(h >> 8) as usize % 512]; let v = k.load(Relaxed); if v & 2 != 0 && v & !3 == h { return v & 1 != 0; } let Some(r) = say() else { return false }; k.store(h | 2 | r as u64, Relaxed); r }
#[cfg(target_os = "linux")] unsafe fn alone(p: P8) -> bool { if world().is_none() || OWN_WAYS.load(Relaxed) != 0 { return false; } let e = *errno(); let r = kind(p, 1, || { let mut b = [0u8; 4200]; canon(HERE, p, &mut b).and_then(|n| ask(&format!("alone {}", std::str::from_utf8(&b[..n]).ok()?))).map(|a| a == "1") }); *errno() = e; r }
#[cfg(target_os = "macos")] unsafe fn alone(p: P8) -> bool { let e = *errno(); let r = led(p).is_some(); *errno() = e; r }
/// What has to be started instead, if a file is one of the system's own programs, which let nothing in, or is written for one.
#[cfg(target_os = "macos")] unsafe fn led(p: P8) -> Option<Vec<std::ffi::CString>> { world()?; let mut b = [0u8; 4200]; let n = canon(HERE, p, &mut b)?; let r = ask(&format!("led {}", std::str::from_utf8(&b[..n]).ok()?))?; if r.is_empty() { return None; } let mut l: Vec<_> = r.split('\u{1}').filter_map(|w| std::ffi::CString::new(w).ok()).collect(); if l.len() > 2 { *l.last_mut()? = std::ffi::CStr::from_ptr(p).to_owned(); } Some(l) }
#[cfg(target_os = "macos")] unsafe fn start<R>(p: P8, a: List, go: impl FnOnce(P8, List) -> R) -> R {
    if world().is_none() || p.is_null() || a.is_null() { return go(p, a); } let q = place(HERE, p, 'r'); let p = or(p, &q); let e = *errno(); let l = led(p); *errno() = e; let Some(l) = l else { return go(p, a) };
    let mut i = 0; let mut w: Vec<P8> = vec![]; if l.len() > 2 { w.extend(l[1..].iter().map(|x| x.as_ptr())); i = usize::from(!(*a).is_null()); } while !(*a.add(i)).is_null() { w.push(*a.add(i)); i += 1; } w.push(std::ptr::null()); go(l[0].as_ptr(), w.as_ptr())
}
/// The file to start and the words to start it with.
#[cfg(target_os = "linux")] unsafe fn start<R>(p: P8, a: List, go: impl FnOnce(P8, List) -> R) -> R {
    if world().is_none() || p.is_null() { return go(p, a); } let q = place(HERE, p, 'r'); let p = or(p, &q); let e = *errno(); let own = alone(p); *errno() = e; if !own || a.is_null() { return go(p, a); } let Some(me) = env(c"MIDAIR_LIFE").and_then(|d| { let d = d.to_bytes(); let k = d.iter().rposition(|c| *c == b'/')?; std::ffi::CString::new([&d[..k], b"/midair"].concat()).ok() }) else { return go(p, a) };
    let mut l = vec![c"midair".as_ptr(), c"--raw".as_ptr(), p]; let mut i = 0; while !(*a.add(i)).is_null() { l.push(*a.add(i)); i += 1; } if i == 0 { l.push(p); } l.push(std::ptr::null()); go(me.as_ptr(), l.as_ptr())
}
/// Where the system would find a program.
unsafe fn sought(p: P8) -> std::ffi::CString { let n = std::ffi::CStr::from_ptr(p); if !n.to_bytes().contains(&b'/') { if let Some(l) = env(c"PATH") { for d in l.to_bytes().split(|c| *c == b':') { if let Ok(f) = std::ffi::CString::new([if d.is_empty() { b"." } else { d }, b"/", n.to_bytes()].concat()) { if real!(access(P8, c_int) -> c_int)(f.as_ptr(), X_OK) == 0 { return f; } } } } } n.to_owned() }
extern "C" { static environ: List; }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn execve(p: P8, a: List, e: List) -> c_int { start(p, a, |p, a| real!(execve(P8, List, List) -> c_int)(p, a, e)) }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn execv(p: P8, a: List) -> c_int { execve(p, a, environ) }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn execvp(p: P8, a: List) -> c_int { let f = sought(p); if alone(f.as_ptr()) { return execve(f.as_ptr(), a, environ); } let q = if strchr(p, b'/' as c_int).is_null() { None } else { place(HERE, p, 'r') }; real!(execvp(P8, List) -> c_int)(or(p, &q), a) }
#[cfg(target_os = "linux")] #[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn execvpe(p: P8, a: List, e: List) -> c_int { let f = sought(p); if alone(f.as_ptr()) { return execve(f.as_ptr(), a, e); } let q = if strchr(p, b'/' as c_int).is_null() { None } else { place(HERE, p, 'r') }; real!(execvpe(P8, List, List) -> c_int)(or(p, &q), a, e) }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn posix_spawn(i: *mut pid_t, p: P8, f: *const c_void, t: *const c_void, a: List, e: List) -> c_int { start(p, a, |p, a| real!(posix_spawn(*mut pid_t, P8, *const c_void, *const c_void, List, List) -> c_int)(i, p, f, t, a, e)) }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn posix_spawnp(i: *mut pid_t, p: P8, f: *const c_void, t: *const c_void, a: List, e: List) -> c_int { let g = sought(p); if alone(g.as_ptr()) { return posix_spawn(i, g.as_ptr(), f, t, a, e); } let q = if strchr(p, b'/' as c_int).is_null() { None } else { place(HERE, p, 'r') }; real!(posix_spawnp(*mut pid_t, P8, *const c_void, *const c_void, List, List) -> c_int)(i, or(p, &q), f, t, a, e) }

// ---- Ports

/// Address and port of a socket address, if it is one that has those.
unsafe fn read_addr(a: *const sockaddr) -> Option<Peer> { if a.is_null() { return None; } match (*a).sa_family as c_int { AF_INET => { let s = &*(a as *const sockaddr_in); let mut b = [0u8; 16]; b[..4].copy_from_slice(&s.sin_addr.s_addr.to_ne_bytes()); Some(Peer { family: 4, port: u16::from_be(s.sin_port), addr: b }) } AF_INET6 => { let s = &*(a as *const sockaddr_in6); Some(Peer { family: 6, port: u16::from_be(s.sin6_port), addr: s.sin6_addr.s6_addr }) } _ => None } }
/// Writes one over another, and keeps the kind that the program expects.
unsafe fn write_addr(a: *mut sockaddr, p: &Peer) { match (*a).sa_family as c_int { AF_INET if p.family == 4 => { let s = &mut *(a as *mut sockaddr_in); s.sin_port = p.port.to_be(); s.sin_addr.s_addr = u32::from_ne_bytes(p.addr[..4].try_into().unwrap()); } AF_INET6 => { let s = &mut *(a as *mut sockaddr_in6); s.sin6_port = p.port.to_be(); s.sin6_addr.s6_addr = if p.family == 6 { p.addr } else { let mut b = [0u8; 16]; b[10] = 255; b[11] = 255; b[12..].copy_from_slice(&p.addr[..4]); b }; } _ => {} } }
fn own(w: &World, private: u16) -> Option<Peer> { w.ports.iter().position(|p| p.load(Acquire) >> 16 == private as u64).filter(|_| private != 0).map(|i| w.homes[i].get()) }
unsafe fn stream(s: c_int) -> bool { let mut t: c_int = 0; let mut n = 4; getsockopt(s, SOL_SOCKET, SO_TYPE, &mut t as *mut _ as _, &mut n) == 0 && t == SOCK_STREAM }
type Bind = unsafe extern "C" fn(c_int, *const sockaddr, socklen_t) -> c_int;
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn bind(s: c_int, a: *const sockaddr, n: socklen_t) -> c_int {
    let f: Bind = real!(bind(c_int, *const sockaddr, socklen_t) -> c_int); if world().is_some() { if let Some(u) = path_of(a, n).and_then(|p| place(HERE, p.as_ptr(), 'w')).and_then(|q| at_path(q.to_bytes())) { return f(s, &u as *const _ as _, std::mem::size_of::<sockaddr_un>() as _); } } let (Some(_), Some(p)) = (world(), read_addr(a)) else { return f(s, a, n) }; if !stream(s) { return f(s, a, n); }
    // Midair has the port that the program asks for; the program gets one that only midair knows.
    let hex: String = p.addr.iter().map(|b| format!("{b:02x}")).collect(); let mut only: c_int = 0; let mut k = 4; let mut both: c_int = 0; getsockopt(s, SOL_SOCKET, SO_REUSEPORT, &mut both as *mut _ as _, &mut k); k = 4; if p.family == 6 { getsockopt(s, IPPROTO_IPV6, IPV6_V6ONLY, &mut only as *mut _ as _, &mut k); }
    let mut b: sockaddr_storage = std::mem::zeroed(); std::ptr::copy_nonoverlapping(a as *const u8, &mut b as *mut _ as *mut u8, n as usize); let mut own = Peer { family: p.family, port: 0, addr: [0; 16] }; if p.family == 4 { own.addr[0] = 127; own.addr[3] = 1; } else { own.addr[15] = 1; } write_addr(&mut b as *mut _ as _, &own);
    let r = f(s, &b as *const _ as _, n); if r != 0 { return f(s, a, n); } let mut m = std::mem::size_of::<sockaddr_storage>() as socklen_t; real!(getsockname(c_int, *mut sockaddr, *mut socklen_t) -> c_int)(s, &mut b as *mut _ as _, &mut m); let private = read_addr(&b as *const _ as _).map_or(0, |p| p.port);
    match ask(&format!("bind {} {hex} {} {private} {only} {both}", p.family, p.port)).and_then(|s| s.parse::<c_int>().ok()) { Some(0) => { prompt(s); 0 } Some(e) => fail(e), None => fail(EADDRNOTAVAIL) }
}
/// Has a connection to midair, and all that come in here, carry everything at once. Otherwise the system holds back small pieces for a while,
/// and a program that has said something and sleeps would seem to have said nothing.
unsafe fn prompt(s: c_int) { let on: c_int = 1; setsockopt(s, IPPROTO_TCP, TCP_NODELAY, &on as *const _ as _, 4); }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn listen(s: c_int, n: c_int) -> c_int { let r = real!(listen(c_int, c_int) -> c_int)(s, n); if r == 0 && world().is_some() && stream(s) { let mut b: sockaddr_storage = std::mem::zeroed(); let mut m = std::mem::size_of::<sockaddr_storage>() as socklen_t; real!(getsockname(c_int, *mut sockaddr, *mut socklen_t) -> c_int)(s, &mut b as *mut _ as _, &mut m); if let Some(p) = read_addr(&b as *const _ as _) { ask(&format!("listen {}", p.port)); } } r }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn getsockname(s: c_int, a: *mut sockaddr, n: *mut socklen_t) -> c_int { let r = real!(getsockname(c_int, *mut sockaddr, *mut socklen_t) -> c_int)(s, a, n); if r == 0 { if let (Some(w), Some(p)) = (world(), read_addr(a)) { if let Some(h) = own(w, p.port) { write_addr(a, &h); } } } r }
/// Whoever is at the other end is not midair, but whoever is behind it.
unsafe fn behind(a: *mut sockaddr) { if let (Some(w), Some(p)) = (world(), read_addr(a)) { let q = w.peers[p.port as usize].get(); if q.family != 0 && (p.addr[..4] == [127, 0, 0, 1] || p.addr[15] == 1) { write_addr(a, &q); } } }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn getpeername(s: c_int, a: *mut sockaddr, n: *mut socklen_t) -> c_int { let r = real!(getpeername(c_int, *mut sockaddr, *mut socklen_t) -> c_int)(s, a, n); if r == 0 { behind(a); } r }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn accept(s: c_int, a: *mut sockaddr, n: *mut socklen_t) -> c_int { hand(); let r = real!(accept(c_int, *mut sockaddr, *mut socklen_t) -> c_int)(s, a, n); if r >= 0 { behind(a); } r }
#[cfg(target_os = "linux")] #[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn accept4(s: c_int, a: *mut sockaddr, n: *mut socklen_t, g: c_int) -> c_int { hand(); let r = real!(accept4(c_int, *mut sockaddr, *mut socklen_t, c_int) -> c_int)(s, a, n, g); if r >= 0 { behind(a); } r }
/// What a program sends to itself does not go through midair: living through it again, it will send it again.
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn connect(s: c_int, a: *const sockaddr, n: socklen_t) -> c_int { hand();
    let f: Bind = real!(connect(c_int, *const sockaddr, socklen_t) -> c_int); if world().is_some() { if let Some(r) = path_of(a, n).and_then(|p| connect_path(s, a, n, &p)) { return r; } } let (Some(w), Some(p)) = (world(), read_addr(a)) else { return f(s, a, n) }; let near = if p.family == 4 { p.addr[0] == 127 || p.addr[..4] == [0; 4] } else { p.addr[..15] == [0; 15] };
    if near { for x in &w.ports { let x = x.load(Acquire); if x != 0 && (x & 0xffff) as u16 == p.port { let mut b: sockaddr_storage = std::mem::zeroed(); std::ptr::copy_nonoverlapping(a as *const u8, &mut b as *mut _ as *mut u8, n as usize); write_addr(&mut b as *mut _ as _, &Peer { port: (x >> 16) as u16, ..p }); return f(s, &b as *const _ as _, n); } } } if p.port == 0 || !stream(s) { return f(s, a, n); }
    // Whoever calls again on the same line only wants to know how far it is.
    if on_a_line(s) { return f(s, a, n); }
    // Everybody else is called by midair, which writes down what is said. For the program it looks as if it had called itself.
    let hex: String = p.addr.iter().map(|b| format!("{b:02x}")).collect(); match called(s, &format!("{} {hex} {}", p.family, p.port)) { Err(e) => fail(e), Ok(way) => { let mut b: sockaddr_storage = std::mem::zeroed(); std::ptr::copy_nonoverlapping(a as *const u8, &mut b as *mut _ as *mut u8, n as usize); let mut near = Peer { family: p.family, port: way.parse().unwrap_or(0), addr: [0; 16] }; if p.family == 4 { near.addr[0] = 127; near.addr[3] = 1; } else { near.addr[15] = 1; } write_addr(&mut b as *mut _ as _, &near); let r = f(s, &b as *const _ as _, n); if r == 0 { prompt(s); } r } }
}
/// Whether somebody is at the other end already.
unsafe fn on_a_line(s: c_int) -> bool { let e = *errno(); let mut b: sockaddr_storage = std::mem::zeroed(); let mut n = std::mem::size_of::<sockaddr_storage>() as socklen_t; let r = real!(getpeername(c_int, *mut sockaddr, *mut socklen_t) -> c_int)(s, &mut b as *mut _ as _, &mut n) == 0; *errno() = e; r }
unsafe fn called(s: c_int, to: &str) -> Result<String, c_int> { let wait = fcntl(s, F_GETFL) & O_NONBLOCK == 0; let r = ask(&format!("call {} {to}", wait as u8)).ok_or(ECONNREFUSED)?; match r.split_once(' ') { Some(("0", way)) => Ok(way.to_string()), _ => Err(r.parse().unwrap_or(ECONNREFUSED)) } }
/// The same for places in the file system. Those that the program made itself are its own business.
unsafe fn path_of(a: *const sockaddr, n: socklen_t) -> Option<std::ffi::CString> { if a.is_null() || (*a).sa_family as c_int != AF_UNIX { return None; } let u = a as *const sockaddr_un; let at = (&(*u).sun_path as *const _ as usize) - a as usize; let b = std::slice::from_raw_parts((a as *const u8).add(at), (n as usize).saturating_sub(at)); let b = b.split(|c| *c == 0).next()?; if b.is_empty() || b.contains(&b'\n') { None } else { std::ffi::CString::new(b).ok() } }
unsafe fn at_path(p: &[u8]) -> Option<sockaddr_un> { let mut u: sockaddr_un = std::mem::zeroed(); u.sun_family = AF_UNIX as _; if p.len() >= u.sun_path.len() { return None; } for (x, y) in u.sun_path.iter_mut().zip(p) { *x = *y as _; } Some(u) }
/// Whether it is the system's own library that calls, and not the program: to find out about a name, it asks a service of the system. On other systems its
/// inner calls do not come by here at all. Such a service may be handed files along with the question, which only the system can do.
#[cfg(target_os = "macos")] unsafe fn system_asks() -> bool {
    let at = |p: *const c_void| { let mut i: Dl_info = std::mem::zeroed(); (dladdr(p, &mut i) != 0 && !i.dli_fname.is_null()).then_some(i) }; let Some(own) = at(system_asks as *const () as _) else { return false };
    let mut l = [std::ptr::null_mut::<c_void>(); 12]; let n = backtrace(l.as_mut_ptr(), 12).max(0) as usize; l[..n].iter().filter_map(|p| at(*p)).find(|i| i.dli_fbase != own.dli_fbase).is_some_and(|i| std::ffi::CStr::from_ptr(i.dli_fname).to_bytes().starts_with(b"/usr/lib/system/"))
}
unsafe fn connect_path(s: c_int, a: *const sockaddr, n: socklen_t, p: &std::ffi::CStr) -> Option<c_int> {
    let f: Bind = real!(connect(c_int, *const sockaddr, socklen_t) -> c_int); let go = |p: &[u8]| at_path(p).map(|u| f(s, &u as *const _ as _, std::mem::size_of::<sockaddr_un>() as _)); let b = p.to_bytes(); #[cfg(target_os = "macos")] if mac::looks() || system_asks() { return Some(f(s, a, n)); } if !stream(s) || on_a_line(s) || b.starts_with(b"/tmp/.X11") || env(c"XDG_RUNTIME_DIR").is_some_and(|d| b.starts_with(d.to_bytes())) { return Some(f(s, a, n)); }
    let mut c = [0u8; 4200]; let n = canon(HERE, p.as_ptr(), &mut c)?; let full = std::str::from_utf8(&c[..n]).ok()?; if ask(&format!("mine {full}"))? == "1" { let q = place(HERE, p.as_ptr(), 'r'); return go(q.as_ref().map_or(b, |q| q.to_bytes())); }
    Some(match called(s, &format!("u {full}")) { Err(e) => fail(e), Ok(way) => go(way.as_bytes())? })
}

#[cfg(all(target_os = "linux", target_env = "gnu", target_pointer_width = "64"))] include!("bound.rs");
#[cfg(any(target_env = "gnu", target_os = "macos"))] mod names;
#[cfg(target_os = "macos")] mod mac;
#[cfg(target_os = "macos")] mod door;
#[cfg(target_os = "linux")] include!("ears.rs");
#[cfg(target_os = "linux")] include!("processor.rs");
#[cfg(target_os = "linux")] include!("own.rs");
include!("number.rs");
unsafe extern "C" fn begin() { #[cfg(target_os = "macos")] mac::ready(); #[cfg(all(target_os = "linux", target_env = "gnu", target_pointer_width = "64"))] { real_dlsym(); REAL_DLOPEN.store(next(c"dlopen".as_ptr()), SeqCst); } #[cfg(target_os = "linux")] if env(c"MIDAIR_LIFE").is_some() { look_up(); #[cfg(all(target_arch = "x86_64", target_env = "gnu"))] plain(); } if world().is_none() { return; } first(); THREAD.set((1, 0, 0)); pthread_atfork(Some(forking), None, Some(forked)); #[cfg(target_os = "macos")] { mac::itself(); door::watch(); } #[cfg(target_os = "linux")] { let mut b = [0u8; 4100]; b[0] = b'r'; let n = readlink(c"/proc/self/exe".as_ptr(), b[1..].as_mut_ptr() as _, 4095); if n > 0 { note(&mut b, n as usize + 1); } own_ways(); } }
#[used] #[cfg_attr(target_os = "linux", link_section = ".init_array")] #[cfg_attr(target_os = "macos", link_section = "__DATA,__mod_init_func")] static BEGIN: unsafe extern "C" fn() = begin;
