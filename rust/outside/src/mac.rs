//! What a Mac does in another way: how one function takes the place of another, and the ways to ask for the time, to wait and to get chance that no
//! other system has.
use super::*;
pub static READY: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
pub unsafe extern "C" fn open3(p: P8, f: c_int, m: c_int) -> c_int { libc::open(p, f, m) }
pub unsafe extern "C" fn openat3(d: c_int, p: P8, f: c_int, m: c_int) -> c_int { libc::openat(d, p, f, m) }
unsafe extern "C" fn open_v(p: P8, f: c_int, mut a: ...) -> c_int { let m = if f & O_CREAT != 0 { a.next_arg::<c_int>() } else { 0 }; super::open(p, f, m) }
unsafe extern "C" fn openat_v(d: c_int, p: P8, f: c_int, mut a: ...) -> c_int { let m = if f & O_CREAT != 0 { a.next_arg::<c_int>() } else { 0 }; super::openat(d, p, f, m) }

// ---- Clocks. The system's own libraries use them for one another, so what those are told stays the real time: the program is told the other one at the end.
static OWN: [(AtomicU64, AtomicU64); 64] = [const { (AtomicU64::new(0), AtomicU64::new(0)) }; 64]; static BASE: (AtomicU32, AtomicU32) = (AtomicU32::new(1), AtomicU32::new(1));
pub unsafe fn ready() { extern "C" { fn _dyld_get_image_name(i: u32) -> P8; } #[allow(deprecated)] { let mut b: mach_timebase_info = std::mem::zeroed(); mach_timebase_info(&mut b); BASE.0.store(b.numer.max(1), SeqCst); BASE.1.store(b.denom.max(1), SeqCst); }
    let mut k = 0; #[allow(deprecated)] for i in 0.._dyld_image_count() { let n = _dyld_get_image_name(i); if n.is_null() || k >= OWN.len() { continue; } let n = std::ffi::CStr::from_ptr(n).to_bytes(); if !n.starts_with(b"/usr/lib/system/") && !n.starts_with(b"/usr/lib/libSystem") { continue; }
        let h = _dyld_get_image_header(i) as *const mach_header_64; let mut c = h.add(1) as *const load_command; for _ in 0..(*h).ncmds { if (*c).cmd == LC_SEGMENT_64 { let s = &*(c as *const segment_command_64); if std::ffi::CStr::from_ptr(s.segname.as_ptr()).to_bytes() == b"__TEXT" { OWN[k].0.store(h as u64, SeqCst); OWN[k].1.store(h as u64 + s.vmsize, SeqCst); k += 1; break; } } c = (c as *const u8).add((*c).cmdsize as usize) as _; } }
    READY.store(true, SeqCst);
}
fn system(by: u64) -> bool { for (a, b) in &OWN { let a = a.load(Relaxed); if a == 0 { return false; } if by >= a && by < b.load(Relaxed) { return true; } } false }
fn ticks(n: i64) -> i64 { (n as i128 * BASE.1.load(Relaxed) as i128 / BASE.0.load(Relaxed) as i128) as i64 }
fn unticks(n: i64) -> i64 { (n as i128 * BASE.0.load(Relaxed) as i128 / BASE.1.load(Relaxed) as i128) as i64 }
fn lag(by: u64) -> i64 { if system(by) { 0 } else { world().map_or(0, |w| w.lag.load(Acquire)) } }
extern "C" { fn mach_continuous_time() -> u64; fn mach_approximate_time() -> u64; fn mach_continuous_approximate_time() -> u64; fn clock_gettime_nsec_np(c: clockid_t) -> u64; fn mach_wait_until(t: u64) -> c_int; fn mkostemps(t: *mut c_char, k: c_int, f: c_int) -> c_int; fn mkostemp(t: *mut c_char, f: c_int) -> c_int; }
/// Hands on who asks.
macro_rules! by { ($($n:ident $arm:literal $intel:literal $f:ident;)*) => { $(#[unsafe(naked)] unsafe extern "C" fn $n() { #[cfg(target_arch = "aarch64")] std::arch::naked_asm!(concat!("mov ", $arm, ", x30"), "b {f}", f = sym $f); #[cfg(target_arch = "x86_64")] std::arch::naked_asm!(concat!("mov ", $intel, ", [rsp]"), "jmp {f}", f = sym $f); })* } }
by! { absolute_ "x0" "rdi" absolute; continuous_ "x0" "rdi" continuous; approximate_ "x0" "rdi" approximate; continuous_approximate_ "x0" "rdi" continuous_approximate; nsec_ "x1" "rsi" nsec; gettime_ "x2" "rdx" gettime; timeofday_ "x2" "rdx" timeofday; }
#[allow(deprecated)] unsafe extern "C" fn absolute(by: u64) -> u64 { mach_absolute_time() - ticks(lag(by)) as u64 }
unsafe extern "C" fn continuous(by: u64) -> u64 { mach_continuous_time() - ticks(lag(by)) as u64 }
unsafe extern "C" fn approximate(by: u64) -> u64 { mach_approximate_time() - ticks(lag(by)) as u64 }
unsafe extern "C" fn continuous_approximate(by: u64) -> u64 { mach_continuous_approximate_time() - ticks(lag(by)) as u64 }
unsafe extern "C" fn nsec(c: clockid_t, by: u64) -> u64 { let n = clock_gettime_nsec_np(c); if n == 0 || !counts(c) || system(by) { return n; } let Some(w) = world() else { return n }; let n = n as i64 - w.lag.load(Acquire); (if is_day(c) { day(w, n) } else { n }) as u64 }
unsafe extern "C" fn gettime(c: clockid_t, t: *mut timespec, by: u64) -> c_int { if system(by) { libc::clock_gettime(c, t) } else { super::clock_gettime(c, t) } }
unsafe extern "C" fn timeofday(t: *mut timeval, z: *mut c_void, by: u64) -> c_int { if system(by) { libc::gettimeofday(t, z) } else { super::gettimeofday(t, z) } }

// ---- Waiting
unsafe extern "C" fn relative(c: *mut pthread_cond_t, m: *mut pthread_mutex_t, t: *const timespec) -> c_int { match again() { Some(w) => { let t = spec(now(CLOCK_REALTIME).saturating_add(nanos(t))); hark(w, c, CLOCK_REALTIME, &t, |t| libc::pthread_cond_timedwait(c, m, t)) } _ => libc::pthread_cond_timedwait_relative_np(c, m, t) } }
#[allow(deprecated)] unsafe extern "C" fn wait_until(t: u64) -> c_int { match again() { Some(w) => { let left = unticks(t as i64 - (mach_absolute_time() as i64 - ticks(w.lag.load(Acquire)))); sleep_until(w, now(CLOCK_REALTIME) + left); 0 } _ => mach_wait_until(t) } }
/// What is to be watched is said once, however many turns the waiting takes.
unsafe fn turns(t: *const timespec, mut f: impl FnMut(bool, *const timespec) -> c_int) -> c_int { match again() { Some(w) if !t.is_null() && nanos(t) > 0 => { let mut first = true; wait(w, now(CLOCK_REALTIME).saturating_add(nanos(t)), |k| { let t = spec(k); let r = f(first, &t); first = false; some(r) }).unwrap_or(0) } _ => f(true, t) } }
unsafe extern "C" fn kevent_(q: c_int, c: *const kevent, n: c_int, e: *mut kevent, m: c_int, t: *const timespec) -> c_int { if m == 0 { return libc::kevent(q, c, n, e, m, t); } turns(t, |first, t| libc::kevent(q, c, if first { n } else { 0 }, e, m, t)) }
unsafe extern "C" fn kevent64_(q: c_int, c: *const kevent64_s, n: c_int, e: *mut kevent64_s, m: c_int, f: c_uint, t: *const timespec) -> c_int { if m == 0 { return libc::kevent64(q, c, n, e, m, f, t); } turns(t, |first, t| libc::kevent64(q, c, if first { n } else { 0 }, e, m, f, t)) }
unsafe extern "C" fn pselect_(n: c_int, r: *mut fd_set, w: *mut fd_set, e: *mut fd_set, t: *const timespec, s: *const sigset_t) -> c_int { if again().is_some() && !t.is_null() && s.is_null() { let mut v = timeval { tv_sec: (*t).tv_sec, tv_usec: ((*t).tv_nsec / 1000) as _ }; return super::select(n, r, w, e, &mut v); } libc::pselect(n, r, w, e, t, s) }

// ---- Chance
unsafe extern "C" fn common(p: *mut c_void, n: size_t) -> CCRNGStatus { if world().is_none() { return libc::CCRandomGenerateBytes(p, n); } if n > 0 { chance(std::slice::from_raw_parts_mut(p as *mut u8, n)); } 0 }

// ---- What takes the place of what. Some have a second name for a kind that nobody can break off.
#[repr(C)] struct Swap(*const c_void, *const c_void); unsafe impl Sync for Swap {}
macro_rules! swap { ($($new:path = $old:path $(, $more:literal)*;)*) => { $(const _: () = { #[used] #[link_section = "__DATA,__interpose"] static T: Swap = Swap($new as *const c_void, $old as *const c_void); $({ extern "C" { #[link_name = $more] fn old(); } #[used] #[link_section = "__DATA,__interpose"] static T: Swap = Swap($new as *const c_void, old as *const c_void); })* };)* } }
#[allow(deprecated)] mod table { use super::*; swap! {
    open_v = libc::open, "open$NOCANCEL"; openat_v = libc::openat, "openat$NOCANCEL"; crate::creat = libc::creat; crate::close = libc::close, "close$NOCANCEL"; crate::fopen = libc::fopen;
    crate::stat = libc::stat; crate::lstat = libc::lstat; crate::fstatat = libc::fstatat; crate::access = libc::access; crate::faccessat = libc::faccessat; crate::unlink = libc::unlink; crate::unlinkat = libc::unlinkat; crate::rmdir = libc::rmdir; crate::remove = libc::remove;
    crate::chown = libc::chown; crate::lchown = libc::lchown; crate::truncate = libc::truncate; crate::chmod = libc::chmod; crate::fchmodat = libc::fchmodat; crate::utimensat = libc::utimensat; crate::chdir = libc::chdir; crate::fchdir = libc::fchdir;
    crate::rename = libc::rename; crate::renameat = libc::renameat; crate::link = libc::link; crate::linkat = libc::linkat; crate::symlink = libc::symlink; crate::symlinkat = libc::symlinkat; crate::mkdir = libc::mkdir; crate::mkdirat = libc::mkdirat;
    crate::realpath = libc::realpath; crate::getcwd = libc::getcwd; crate::readlink = libc::readlink; crate::readlinkat = libc::readlinkat; crate::mkstemp = libc::mkstemp; crate::mkstemps = libc::mkstemps; crate::mkostemp = mkostemp; crate::mkostemps = mkostemps; crate::mkdtemp = libc::mkdtemp;
    crate::opendir = libc::opendir; crate::fdopendir = libc::fdopendir; crate::closedir = libc::closedir; crate::rewinddir = libc::rewinddir; crate::readdir = libc::readdir;
    crate::execve = libc::execve; crate::execv = libc::execv; crate::execvp = libc::execvp; crate::posix_spawn = libc::posix_spawn; crate::posix_spawnp = libc::posix_spawnp;
    crate::bind = libc::bind; crate::listen = libc::listen; crate::accept = libc::accept, "accept$NOCANCEL"; crate::connect = libc::connect, "connect$NOCANCEL"; crate::getsockname = libc::getsockname; crate::getpeername = libc::getpeername;
    crate::pthread_create = libc::pthread_create; crate::getentropy = libc::getentropy; crate::arc4random = libc::arc4random; crate::arc4random_buf = libc::arc4random_buf; crate::arc4random_uniform = libc::arc4random_uniform; common = libc::CCRandomGenerateBytes;
    absolute_ = libc::mach_absolute_time; continuous_ = mach_continuous_time; approximate_ = mach_approximate_time; continuous_approximate_ = mach_continuous_approximate_time; nsec_ = clock_gettime_nsec_np; gettime_ = libc::clock_gettime; timeofday_ = libc::gettimeofday; crate::time = libc::time;
    crate::nanosleep = libc::nanosleep, "nanosleep$NOCANCEL"; crate::usleep = libc::usleep, "usleep$NOCANCEL"; crate::sleep = libc::sleep, "sleep$NOCANCEL"; crate::poll = libc::poll, "poll$NOCANCEL"; crate::select = libc::select; pselect_ = libc::pselect;
    crate::pthread_cond_signal = libc::pthread_cond_signal; crate::pthread_cond_broadcast = libc::pthread_cond_broadcast; crate::pthread_cond_timedwait = libc::pthread_cond_timedwait, "pthread_cond_timedwait$NOCANCEL"; relative = libc::pthread_cond_timedwait_relative_np; kevent_ = libc::kevent; kevent64_ = libc::kevent64; wait_until = mach_wait_until;
} }
