//! What a Mac does in another way: how one function takes the place of another, and the ways to ask for the time, to wait and to get chance that no
//! other system has.
use super::*;
pub static READY: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
extern "C" { pub fn msgget(k: key_t, f: c_int) -> c_int; }
pub unsafe extern "C" fn open3(p: P8, f: c_int, m: c_int) -> c_int { libc::open(p, f, m) }
pub unsafe extern "C" fn openat3(d: c_int, p: P8, f: c_int, m: c_int) -> c_int { libc::openat(d, p, f, m) }
unsafe extern "C" fn open_v(p: P8, f: c_int, mut a: ...) -> c_int { let m = if f & O_CREAT != 0 { a.next_arg::<c_int>() } else { 0 }; once::open(p, f, m) }
unsafe extern "C" fn shm_open_v(p: P8, f: c_int, mut a: ...) -> c_int { let m = if f & O_CREAT != 0 { a.next_arg::<c_int>() } else { 0 }; crate::shm_open(p, f, m) }
unsafe extern "C" fn sem_open_v(p: P8, f: c_int, mut a: ...) -> *mut sem_t { let (m, v) = if f & O_CREAT != 0 { (a.next_arg::<c_int>(), a.next_arg::<c_uint>()) } else { (0, 0) }; crate::sem_open(p, f, m, v) }
unsafe extern "C" fn openat_v(d: c_int, p: P8, f: c_int, mut a: ...) -> c_int { let m = if f & O_CREAT != 0 { a.next_arg::<c_int>() } else { 0 }; once::openat(d, p, f, m) }

// ---- Clocks. The system's own libraries use them for one another, so what those are told stays the real time: the program is told the other one at the end.
static OWN: [(AtomicU64, AtomicU64); 64] = [const { (AtomicU64::new(0), AtomicU64::new(0)) }; 64]; static BASE: (AtomicU32, AtomicU32) = (AtomicU32::new(1), AtomicU32::new(1));
pub unsafe fn ready() { extern "C" { fn _dyld_get_image_name(i: u32) -> P8; } #[allow(deprecated)] { let mut b: mach_timebase_info = std::mem::zeroed(); mach_timebase_info(&mut b); BASE.0.store(b.numer.max(1), SeqCst); BASE.1.store(b.denom.max(1), SeqCst); }
    let mut k = 0; #[allow(deprecated)] for i in 0.._dyld_image_count() { let n = _dyld_get_image_name(i); if n.is_null() || k >= OWN.len() { continue; } let n = std::ffi::CStr::from_ptr(n).to_bytes(); if !n.starts_with(b"/usr/lib/system/") && !n.starts_with(b"/usr/lib/libSystem") { continue; }
        let h = _dyld_get_image_header(i) as *const mach_header_64; let mut c = h.add(1) as *const load_command; for _ in 0..(*h).ncmds { if (*c).cmd == LC_SEGMENT_64 { let s = &*(c as *const segment_command_64); if std::ffi::CStr::from_ptr(s.segname.as_ptr()).to_bytes() == b"__TEXT" { OWN[k].0.store(h as u64, SeqCst); OWN[k].1.store(h as u64 + s.vmsize, SeqCst); k += 1; break; } } c = (c as *const u8).add((*c).cmdsize as usize) as _; } }
    let mut k: libc::pthread_key_t = 0; libc::pthread_key_create(&mut k, None); LOOKS.store(k as u64, SeqCst); READY.store(true, SeqCst);
}
/// The program's own file is one of those that it was made from.
pub unsafe fn itself() { let mut b = [0u8; 4100]; let n = libc::proc_pidpath(libc::getpid(), b[1..].as_mut_ptr() as _, 4096); if n > 0 { b[0] = b'r'; note(&mut b, n as usize + 1); } }
fn system(by: u64) -> bool { for (a, b) in &OWN { let a = a.load(Relaxed); if a == 0 { return false; } if by >= a && by < b.load(Relaxed) { return true; } } false }
fn ticks(n: i64) -> i64 { (n as i128 * BASE.1.load(Relaxed) as i128 / BASE.0.load(Relaxed) as i128) as i64 }
fn unticks(n: i64) -> i64 { (n as i128 * BASE.0.load(Relaxed) as i128 / BASE.1.load(Relaxed) as i128) as i64 }
/// What one of the system's counters says to whoever asks: never less than before, also while the clock of a life goes back to what it was told at its start.
fn on(which: usize, real: u64, by: u64) -> u64 { if system(by) || world().is_none() { return real; } never_back(which, real as i64 - ticks(lag(by)), real as i64) as u64 }
fn lag(by: u64) -> i64 { if system(by) { 0 } else { world().map_or(0, |w| w.lag.load(Acquire)) } }
extern "C" { fn uuid_generate_random(o: *mut u8); fn mach_continuous_time() -> u64; fn mach_approximate_time() -> u64; fn mach_continuous_approximate_time() -> u64; fn clock_gettime_nsec_np(c: clockid_t) -> u64; fn mach_wait_until(t: u64) -> c_int; pub fn mkostemps(t: *mut c_char, k: c_int, f: c_int) -> c_int; pub fn mkostemp(t: *mut c_char, f: c_int) -> c_int; }
/// Hands on who asks.
macro_rules! by { ($($n:ident $arm:literal $intel:literal $f:ident;)*) => { $(#[unsafe(naked)] unsafe extern "C" fn $n() { #[cfg(target_arch = "aarch64")] std::arch::naked_asm!(concat!("mov ", $arm, ", x30"), "b {f}", f = sym $f); #[cfg(target_arch = "x86_64")] std::arch::naked_asm!(concat!("mov ", $intel, ", [rsp]"), "jmp {f}", f = sym $f); })* } }
by! { absolute_ "x0" "rdi" absolute; continuous_ "x0" "rdi" continuous; approximate_ "x0" "rdi" approximate; continuous_approximate_ "x0" "rdi" continuous_approximate; nsec_ "x1" "rsi" nsec; gettime_ "x2" "rdx" gettime; timeofday_ "x2" "rdx" timeofday; }
#[allow(deprecated)] unsafe extern "C" fn absolute(by: u64) -> u64 { on(16, mach_absolute_time(), by) }
unsafe extern "C" fn continuous(by: u64) -> u64 { on(17, mach_continuous_time(), by) }
unsafe extern "C" fn approximate(by: u64) -> u64 { on(18, mach_approximate_time(), by) }
unsafe extern "C" fn continuous_approximate(by: u64) -> u64 { on(19, mach_continuous_approximate_time(), by) }
unsafe extern "C" fn nsec(c: clockid_t, by: u64) -> u64 { let n = clock_gettime_nsec_np(c); if n == 0 || !counts(c) || system(by) { return n; } let Some(w) = world() else { return n }; let n = n as i64 - w.lag.load(Acquire); (if is_day(c) { day(w, n) } else { never_back(c as usize, n, n + w.lag.load(Acquire)) }) as u64 }
unsafe extern "C" fn gettime(c: clockid_t, t: *mut timespec, by: u64) -> c_int { if system(by) { libc::clock_gettime(c, t) } else { super::clock_gettime(c, t) } }
unsafe extern "C" fn timeofday(t: *mut timeval, z: *mut c_void, by: u64) -> c_int { if system(by) { libc::gettimeofday(t, z) } else { super::gettimeofday(t, z) } }

// ---- Waiting
unsafe extern "C" fn relative(c: *mut pthread_cond_t, m: *mut pthread_mutex_t, t: *const timespec) -> c_int { match again() { Some(w) => { let t = spec(now(CLOCK_REALTIME).saturating_add(nanos(t))); hark(w, c, CLOCK_REALTIME, &t, |t| libc::pthread_cond_timedwait(c, m, t)) } _ => libc::pthread_cond_timedwait_relative_np(c, m, t) } }
#[allow(deprecated)] unsafe extern "C" fn wait_until(t: u64) -> c_int { stay(match again() { Some(w) => { let left = unticks(t as i64 - (mach_absolute_time() as i64 - ticks(w.lag.load(Acquire)))); sleep_until(w, now(CLOCK_REALTIME) + left); 0 } _ => mach_wait_until(t) }) }
/// What is to be watched is said once, however many turns the waiting takes.
unsafe fn turns(t: *const timespec, mut f: impl FnMut(bool, *const timespec) -> c_int) -> c_int { let r = match again() { Some(w) if !t.is_null() && nanos(t) > 0 => { let mut first = true; wait(w, now(CLOCK_REALTIME).saturating_add(nanos(t)), |k| { let t = spec(k); let r = f(first, &t); first = false; some(r) }).unwrap_or(0) } _ => f(true, t) }; if t.is_null() || nanos(t) > 0 { stay(r) } else { r } }
unsafe extern "C" fn kevent_(q: c_int, c: *const kevent, n: c_int, e: *mut kevent, m: c_int, t: *const timespec) -> c_int { if m == 0 { return libc::kevent(q, c, n, e, m, t); } turns(t, |first, t| libc::kevent(q, c, if first { n } else { 0 }, e, m, t)) }
unsafe extern "C" fn kevent64_(q: c_int, c: *const kevent64_s, n: c_int, e: *mut kevent64_s, m: c_int, f: c_uint, t: *const timespec) -> c_int { if m == 0 { return libc::kevent64(q, c, n, e, m, f, t); } turns(t, |first, t| libc::kevent64(q, c, if first { n } else { 0 }, e, m, f, t)) }
unsafe extern "C" fn pselect_(n: c_int, r: *mut fd_set, w: *mut fd_set, e: *mut fd_set, t: *const timespec, s: *const sigset_t) -> c_int { if again().is_some() && !t.is_null() && s.is_null() { let mut v = timeval { tv_sec: (*t).tv_sec, tv_usec: ((*t).tv_nsec / 1000) as _ }; return super::select(n, r, w, e, &mut v); } stay(libc::pselect(n, r, w, e, t, s)) }

// ---- Names
/// A place of each thread's own that needs no memory to be made: whoever gives out memory asks the system for things, and comes by here.
static LOOKS: AtomicU64 = AtomicU64::new(0);
/// Whether the system is finding out about a name for this thread. What its library does for that is between the two of them, as on every other system, where its inner
/// calls do not come by here at all: it asks a service that lives now, waits for it in real time, and tells it numbers that nobody else may have used.
pub fn looks() -> bool { unsafe { !libc::pthread_getspecific(LOOKS.load(Relaxed) as _).is_null() } }
pub fn looking<R>(f: impl FnOnce() -> R) -> R { if !READY.load(Relaxed) || looks() { return f(); } let k = LOOKS.load(Relaxed) as libc::pthread_key_t; unsafe { libc::pthread_setspecific(k, 1 as _); let r = f(); libc::pthread_setspecific(k, std::ptr::null()); r } }
extern "C" { fn getipnodebyname(n: P8, a: c_int, f: c_int, e: *mut c_int) -> *mut hostent; fn getipnodebyaddr(a: *const c_void, n: size_t, f: c_int, e: *mut c_int) -> *mut hostent; fn gethostbyname(n: P8) -> *mut hostent; fn gethostbyname2(n: P8, f: c_int) -> *mut hostent; fn gethostbyaddr(a: *const c_void, n: socklen_t, f: c_int) -> *mut hostent; }
unsafe extern "C" fn nodebyname(n: P8, a: c_int, f: c_int, e: *mut c_int) -> *mut hostent { looking(|| getipnodebyname(n, a, f, e)) }
unsafe extern "C" fn nodebyaddr(a: *const c_void, n: size_t, f: c_int, e: *mut c_int) -> *mut hostent { looking(|| getipnodebyaddr(a, n, f, e)) }

// ---- Chance
unsafe extern "C" fn common(p: *mut c_void, n: size_t) -> CCRNGStatus { if world().is_none() { return libc::CCRandomGenerateBytes(p, n); } if n > 0 { chance(std::slice::from_raw_parts_mut(p as *mut u8, n), 0); } 0 }

/// The same under the name that the system's own parts call it by.
unsafe extern "C" fn copied(_: *const c_void, p: *mut c_void, n: size_t) -> c_int { common(p, n) as c_int }
extern "C" { fn CCRandomCopyBytes(r: *const c_void, p: *mut c_void, n: size_t) -> c_int; }
/// A name that is made up by chance.
unsafe extern "C" fn uuid(o: *mut u8) { if world().is_none() { return uuid_generate_random(o); } let b = std::slice::from_raw_parts_mut(o, 16); chance(b, 0); b[6] = b[6] & 15 | 64; b[8] = b[8] & 63 | 128; }

// ---- Files. The system's libraries use one another by the same doors that midair stands in, and midair's part uses them too. Whatever is asked for while
// something is being answered here goes straight through: it was seen already.
thread_local! { static BUSY: std::cell::Cell<bool> = const { std::cell::Cell::new(false) }; }
struct Busy; impl Drop for Busy { fn drop(&mut self) { BUSY.set(false); } }
fn enter() -> Option<Busy> { if !READY.load(Relaxed) || BUSY.replace(true) { None } else { Some(Busy) } }
macro_rules! once { ($($n:ident($($a:ident: $t:ty),*) $(-> $r:ty)?;)*) => { mod once { use super::*; $(pub unsafe extern "C" fn $n($($a: $t),*) $(-> $r)? { match enter() { Some(_b) => crate::$n($($a),*), None => from::$n($($a),*) } })* } } }
mod from { pub use libc::*; pub use super::{mkostemp, mkostemps, open3 as open, openat3 as openat}; }
once! {
    open(p: P8, f: c_int, m: c_int) -> c_int; openat(d: c_int, p: P8, f: c_int, m: c_int) -> c_int; creat(p: P8, m: mode_t) -> c_int; fopen(p: P8, m: P8) -> *mut FILE;
    stat(p: P8, b: *mut stat) -> c_int; lstat(p: P8, b: *mut stat) -> c_int; fstatat(d: c_int, p: P8, b: *mut stat, f: c_int) -> c_int; access(p: P8, m: c_int) -> c_int; faccessat(d: c_int, p: P8, m: c_int, f: c_int) -> c_int;
    unlink(p: P8) -> c_int; unlinkat(d: c_int, p: P8, f: c_int) -> c_int; rmdir(p: P8) -> c_int; remove(p: P8) -> c_int; chown(p: P8, u: uid_t, g: gid_t) -> c_int; lchown(p: P8, u: uid_t, g: gid_t) -> c_int; truncate(p: P8, n: off_t) -> c_int; chmod(p: P8, m: mode_t) -> c_int; fchmodat(d: c_int, p: P8, m: mode_t, f: c_int) -> c_int; utimensat(d: c_int, p: P8, t: *const timespec, f: c_int) -> c_int;
    chdir(p: P8) -> c_int; rename(a: P8, b: P8) -> c_int; renameat(d: c_int, a: P8, e: c_int, b: P8) -> c_int; link(a: P8, b: P8) -> c_int; linkat(d: c_int, a: P8, e: c_int, b: P8, f: c_int) -> c_int; symlink(a: P8, b: P8) -> c_int; symlinkat(a: P8, d: c_int, b: P8) -> c_int; mkdir(p: P8, m: mode_t) -> c_int; mkdirat(d: c_int, p: P8, m: mode_t) -> c_int;
    realpath(p: P8, o: *mut c_char) -> *mut c_char; getcwd(o: *mut c_char, n: size_t) -> *mut c_char; readlink(p: P8, o: *mut c_char, n: size_t) -> ssize_t; readlinkat(d: c_int, p: P8, o: *mut c_char, n: size_t) -> ssize_t;
    mkstemp(t: *mut c_char) -> c_int; mkstemps(t: *mut c_char, k: c_int) -> c_int; mkostemp(t: *mut c_char, f: c_int) -> c_int; mkostemps(t: *mut c_char, k: c_int, f: c_int) -> c_int; mkdtemp(t: *mut c_char) -> *mut c_char;
    opendir(p: P8) -> *mut DIR; fdopendir(f: c_int) -> *mut DIR; closedir(d: *mut DIR) -> c_int; readdir(d: *mut DIR) -> *mut dirent;
}
unsafe extern "C" fn close_(f: c_int) -> c_int { match enter() { Some(_b) => super::close(f), None => libc::close(f) } }

// ---- What the system's library starts by itself never comes by here, so these two do it themselves.
unsafe fn shell(c: P8, out: Option<(c_int, c_int, c_int)>) -> Result<pid_t, c_int> { let a = [c"sh".as_ptr(), c"-c".as_ptr(), c, std::ptr::null()]; let mut t: posix_spawnattr_t = std::ptr::null_mut(); posix_spawnattr_init(&mut t); let (mut m, mut d) = (0, 0); sigemptyset(&mut m); sigemptyset(&mut d); if out.is_none() { sigaddset(&mut d, SIGINT); sigaddset(&mut d, SIGQUIT); posix_spawnattr_setsigdefault(&mut t, &d); posix_spawnattr_setsigmask(&mut t, &OLD.get()); posix_spawnattr_setflags(&mut t, (POSIX_SPAWN_SETSIGDEF | POSIX_SPAWN_SETSIGMASK) as _); }
    let mut f: posix_spawn_file_actions_t = std::ptr::null_mut(); posix_spawn_file_actions_init(&mut f); if let Some((mine, theirs, as_)) = out { posix_spawn_file_actions_addclose(&mut f, mine); if theirs != as_ { posix_spawn_file_actions_adddup2(&mut f, theirs, as_); posix_spawn_file_actions_addclose(&mut f, theirs); } for (_, p, _) in OPEN.lock().unwrap().iter() { posix_spawn_file_actions_addclose(&mut f, *p); } } let mut p = 0; let r = crate::posix_spawn(&mut p, c"/bin/sh".as_ptr(), &f as *const _ as _, &t as *const _ as _, a.as_ptr(), crate::environ); posix_spawn_file_actions_destroy(&mut f); posix_spawnattr_destroy(&mut t); if r == 0 { Ok(p) } else { Err(r) } }
thread_local! { static OLD: std::cell::Cell<sigset_t> = const { std::cell::Cell::new(0) }; }
unsafe extern "C" fn system_(c: P8) -> c_int { if c.is_null() || !READY.load(Relaxed) || crate::world().is_none() { return libc::system(c); } let mut quiet: sigaction = std::mem::zeroed(); quiet.sa_sigaction = SIG_IGN; let (mut i, mut q): (sigaction, sigaction) = std::mem::zeroed(); let (mut m, mut o) = (0, 0); sigemptyset(&mut m); sigaddset(&mut m, SIGCHLD); libc::sigaction(SIGINT, &quiet, &mut i); libc::sigaction(SIGQUIT, &quiet, &mut q); pthread_sigmask(SIG_BLOCK, &m, &mut o); OLD.set(o); let mut r = -1; let mut e = 0;
    match shell(c, None) { Ok(p) => while waitpid(p, &mut r, 0) < 0 { if *__error() != EINTR { r = -1; e = *__error(); break; } }, Err(EAGAIN | ENOMEM) => e = EAGAIN, Err(_) => r = 127 << 8 } libc::sigaction(SIGINT, &i, std::ptr::null_mut()); libc::sigaction(SIGQUIT, &q, std::ptr::null_mut()); pthread_sigmask(SIG_SETMASK, &o, std::ptr::null_mut()); if e != 0 { *__error() = e; } r }
/// What was opened that way: the file, its number, and who is at its other end.
static OPEN: std::sync::Mutex<Vec<(usize, c_int, pid_t)>> = std::sync::Mutex::new(vec![]);
unsafe extern "C" fn popen_(c: P8, m: P8) -> *mut FILE { let k = std::ffi::CStr::from_ptr(m).to_bytes(); if !READY.load(Relaxed) || crate::world().is_none() || k.contains(&b'+') || !matches!(k.first(), Some(b'r' | b'w')) { return libc::popen(c, m); } let read = k[0] == b'r'; let mut p = [0; 2]; if pipe(p.as_mut_ptr()) < 0 { return std::ptr::null_mut(); } let (mine, theirs) = if read { (p[0], p[1]) } else { (p[1], p[0]) }; fcntl(mine, F_SETFD, FD_CLOEXEC); let r = shell(c, Some((mine, theirs, read as c_int))); libc::close(theirs); match r { Err(e) => { libc::close(mine); *__error() = e; std::ptr::null_mut() } Ok(p) => { let f = fdopen(mine, if read { c"r".as_ptr() } else { c"w".as_ptr() }); OPEN.lock().unwrap().push((f as usize, mine, p)); f } } }
unsafe extern "C" fn pclose_(f: *mut FILE) -> c_int { let x = { let mut l = OPEN.lock().unwrap(); l.iter().position(|x| x.0 == f as usize).map(|i| l.swap_remove(i)) }; let Some((_, _, p)) = x else { return libc::pclose(f) }; fclose(f); let mut r = 0; while waitpid(p, &mut r, 0) < 0 { if *__error() != EINTR { return -1; } } r }

// ---- What takes the place of what. Some have a second name for a kind that nobody can break off.
#[repr(C)] struct Swap(*const c_void, *const c_void); unsafe impl Sync for Swap {}
macro_rules! swap { ($($new:path = $old:path $(, $more:literal)*;)*) => { $(const _: () = { #[used] #[link_section = "__DATA,__interpose"] static T: Swap = Swap($new as *const c_void, $old as *const c_void); $({ extern "C" { #[link_name = $more] fn old(); } #[used] #[link_section = "__DATA,__interpose"] static T: Swap = Swap($new as *const c_void, old as *const c_void); })* };)* } }
#[allow(deprecated)] mod table { use super::*; swap! {
    shm_open_v = libc::shm_open; sem_open_v = libc::sem_open; crate::shm_unlink = libc::shm_unlink; crate::sem_unlink = libc::sem_unlink; crate::shmget = libc::shmget; crate::semget = libc::semget; crate::msgget = super::msgget;
    open_v = libc::open, "open$NOCANCEL"; openat_v = libc::openat, "openat$NOCANCEL"; once::creat = libc::creat; close_ = libc::close, "close$NOCANCEL"; crate::read = libc::read, "read$NOCANCEL"; crate::readv = libc::readv, "readv$NOCANCEL"; once::fopen = libc::fopen;
    once::stat = libc::stat; crate::fstat = libc::fstat; once::lstat = libc::lstat; once::fstatat = libc::fstatat; once::access = libc::access; once::faccessat = libc::faccessat; once::unlink = libc::unlink; once::unlinkat = libc::unlinkat; once::rmdir = libc::rmdir; once::remove = libc::remove;
    once::chown = libc::chown; once::lchown = libc::lchown; once::truncate = libc::truncate; once::chmod = libc::chmod; once::fchmodat = libc::fchmodat; once::utimensat = libc::utimensat; once::chdir = libc::chdir; crate::fchdir = libc::fchdir;
    once::rename = libc::rename; once::renameat = libc::renameat; once::link = libc::link; once::linkat = libc::linkat; once::symlink = libc::symlink; once::symlinkat = libc::symlinkat; once::mkdir = libc::mkdir; once::mkdirat = libc::mkdirat;
    once::realpath = libc::realpath; once::getcwd = libc::getcwd; once::readlink = libc::readlink; once::readlinkat = libc::readlinkat; once::mkstemp = libc::mkstemp; once::mkstemps = libc::mkstemps; once::mkostemp = mkostemp; once::mkostemps = mkostemps; once::mkdtemp = libc::mkdtemp;
    once::opendir = libc::opendir; once::fdopendir = libc::fdopendir; once::closedir = libc::closedir; crate::rewinddir = libc::rewinddir; once::readdir = libc::readdir;
    crate::execve = libc::execve; crate::execv = libc::execv; crate::execvp = libc::execvp; crate::posix_spawn = libc::posix_spawn; crate::posix_spawnp = libc::posix_spawnp; system_ = libc::system; popen_ = libc::popen; pclose_ = libc::pclose;
    crate::bind = libc::bind; crate::listen = libc::listen; crate::accept = libc::accept, "accept$NOCANCEL"; crate::connect = libc::connect, "connect$NOCANCEL"; crate::getsockname = libc::getsockname; crate::getpeername = libc::getpeername;
    crate::pthread_create = libc::pthread_create; crate::getentropy = libc::getentropy; crate::arc4random = libc::arc4random; crate::arc4random_buf = libc::arc4random_buf; crate::arc4random_uniform = libc::arc4random_uniform; common = libc::CCRandomGenerateBytes; copied = CCRandomCopyBytes; uuid = uuid_generate_random, "uuid_generate";
    absolute_ = libc::mach_absolute_time; continuous_ = mach_continuous_time; approximate_ = mach_approximate_time; continuous_approximate_ = mach_continuous_approximate_time; nsec_ = clock_gettime_nsec_np; gettime_ = libc::clock_gettime; timeofday_ = libc::gettimeofday; crate::time = libc::time;
    crate::nanosleep = libc::nanosleep, "nanosleep$NOCANCEL"; crate::usleep = libc::usleep, "usleep$NOCANCEL"; crate::sleep = libc::sleep, "sleep$NOCANCEL"; crate::alarm = libc::alarm; crate::setitimer = crate::timers::setitimer; crate::getitimer = crate::timers::getitimer; crate::poll = libc::poll, "poll$NOCANCEL"; crate::select = libc::select, "select$DARWIN_EXTSN", "select$DARWIN_EXTSN$NOCANCEL"; pselect_ = libc::pselect, "pselect$DARWIN_EXTSN", "pselect$DARWIN_EXTSN$NOCANCEL";
    crate::pthread_cond_signal = libc::pthread_cond_signal; crate::pthread_cond_broadcast = libc::pthread_cond_broadcast; crate::pthread_cond_timedwait = libc::pthread_cond_timedwait, "pthread_cond_timedwait$NOCANCEL"; relative = libc::pthread_cond_timedwait_relative_np; kevent_ = libc::kevent; kevent64_ = libc::kevent64; wait_until = mach_wait_until;
    crate::names::getaddrinfo = libc::getaddrinfo; crate::names::getnameinfo = libc::getnameinfo; crate::names::gethostbyname_ = gethostbyname; crate::names::gethostbyname2_ = gethostbyname2; crate::names::gethostbyaddr_ = gethostbyaddr; nodebyname = getipnodebyname; nodebyaddr = getipnodebyaddr;
    crate::getpid = libc::getpid; crate::getppid = libc::getppid; crate::getpgrp = libc::getpgrp; crate::getpgid = libc::getpgid; crate::getsid = libc::getsid; crate::setsid = libc::setsid; crate::setpgid = libc::setpgid; crate::kill = libc::kill; crate::killpg = libc::killpg; crate::tcgetpgrp = libc::tcgetpgrp; crate::tcsetpgrp = libc::tcsetpgrp; crate::getpriority = libc::getpriority; crate::setpriority = libc::setpriority;
    crate::door::action = libc::sigaction; crate::door::signal = libc::signal; crate::door::threadmask = libc::pthread_sigmask; crate::door::mask = libc::sigprocmask;
} }
