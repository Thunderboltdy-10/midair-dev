//! What every system has, but calls something else. Everything that midair needs from a system is in here.
use crate::{Peer, World};
use std::sync::atomic::Ordering::SeqCst;
use libc::*;
use std::collections::{HashMap, HashSet};
use std::io;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr, TcpListener, TcpStream};
use std::os::fd::{AsRawFd, FromRawFd};
use std::os::unix::process::{CommandExt, ExitStatusExt};
use std::path::PathBuf;
use std::path::Path;
pub use std::process::Child; use std::process::{Command, ExitStatus};

pub fn now() -> i64 { let mut t: timespec = unsafe { std::mem::zeroed() }; unsafe { clock_gettime(CLOCK_REALTIME, &mut t) }; t.tv_sec * 1_000_000_000 + t.tv_nsec }
/// Something that nobody can guess.
pub fn secret() -> [u8; 32] { let mut b = [0u8; 32]; assert_eq!(unsafe { getentropy(b.as_mut_ptr() as _, 32) }, 0, "no chance on this system"); b }
/// The piece of memory that midair shares with one life of a program. It is there until nobody in midair looks at it any more.
pub struct Ground(*const World, crate::Books); unsafe impl Send for Ground {} unsafe impl Sync for Ground {}
impl std::ops::Deref for Ground { type Target = World; fn deref(&self) -> &World { unsafe { &*self.0 } } }
impl Ground { #[allow(dead_code)] pub fn books(&self) -> crate::Books { self.1 } }
impl Drop for Ground { fn drop(&mut self) { unsafe { munmap(self.0 as _, std::mem::size_of::<World>()); for b in [self.1.own, self.1.old] { if !b.is_null() { munmap(b as _, std::mem::size_of::<crate::Book>()); } } } } }
fn book(p: &Path, new: bool) -> *const crate::Book { let n = std::mem::size_of::<crate::Book>(); let Ok(f) = std::fs::OpenOptions::new().read(true).write(new).create_new(new).open(p) else { return std::ptr::null() }; if new && f.set_len(n as u64).is_err() { return std::ptr::null(); } let p = unsafe { mmap(std::ptr::null_mut(), n, if new { PROT_READ | PROT_WRITE } else { PROT_READ }, MAP_SHARED, f.as_raw_fd(), 0) }; if p == MAP_FAILED { std::ptr::null() } else { p as _ } }
pub type Shared = std::sync::Arc<Ground>;
/// `old`: where the life before is, if there is one.
pub fn world(dir: &Path, old: Option<&Path>) -> io::Result<Shared> { if let Some(o) = old { let _ = std::fs::hard_link(o.join("asked"), dir.join("before")); } let f = std::fs::OpenOptions::new().read(true).write(true).create_new(true).open(dir.join("world"))?; let n = std::mem::size_of::<World>(); f.set_len(n as u64)?; let p = unsafe { mmap(std::ptr::null_mut(), n, PROT_READ | PROT_WRITE, MAP_SHARED, f.as_raw_fd(), 0) }; if p == MAP_FAILED { return Err(io::Error::last_os_error()); } Ok(std::sync::Arc::new(Ground(p as *const World, crate::Books { own: book(&dir.join("asked"), true), old: book(&dir.join("before"), false) }))) }
#[cfg(target_os = "macos")] const LET_IN: &str = "DYLD_INSERT_LIBRARIES"; #[cfg(not(target_os = "macos"))] const LET_IN: &str = "LD_PRELOAD";
/// Whether a program is the system's own on a Mac: nothing can be put in between there.
#[cfg(target_os = "macos")] fn closed(p: &Path) -> bool { let p = std::fs::canonicalize(p).unwrap_or(p.into()); ["/bin/", "/sbin/", "/usr/bin/", "/usr/sbin/", "/usr/libexec/", "/System/"].iter().any(|d| p.starts_with(d)) }
/// A Mac lets nothing into its own programs, and into nothing that they start. But anybody may have a copy of one of them, and a copy is a program like
/// any other. It is made once, and made again when the system brings another version. What says that it is for the kind of processor that only the
/// system's own programs may ask for (arm64e) is told that it is for the usual one: the code is the same.
#[cfg(target_os = "macos")] pub fn opened(p: &Path) -> Option<std::path::PathBuf> { use std::os::unix::fs::{MetadataExt, PermissionsExt}; let p = std::fs::canonicalize(p).ok()?; if !closed(&p) { return None; } let m = std::fs::metadata(&p).ok()?; if !m.is_file() || m.mode() & 0o6000 != 0 { return None; }
    static ONE: std::sync::Mutex<()> = std::sync::Mutex::new(()); let _one = ONE.lock().unwrap_or_else(|e| e.into_inner());
    let home = std::env::var_os("HOME").map(|h| Path::new(&h).join("Library/Caches")).filter(|d| d.is_dir()).unwrap_or_else(std::env::temp_dir).join("midair/opened"); let mut h = 0xcbf29ce484222325u64; for c in format!("{} {} {} {}", p.display(), m.len(), m.mtime(), m.ino()).bytes() { h = (h ^ c as u64).wrapping_mul(0x100000001b3); } let d = home.join(format!("{h:016x}")); let to = d.join(p.file_name()?); if to.is_file() { return Some(to); }
    let b = std::fs::read(&p).ok()?; let mut b = ours(&b)?.to_vec(); if cfg!(target_arch = "aarch64") { b[8..12].fill(0); } std::fs::create_dir_all(&home).ok()?; let _ = std::fs::set_permissions(&home, std::fs::Permissions::from_mode(0o700)); let new = home.join(format!("{h:016x}.{}", std::process::id())); std::fs::create_dir_all(&new).ok()?; let f = new.join(p.file_name()?);
    let made = std::fs::write(&f, b).is_ok() && std::fs::set_permissions(&f, std::fs::Permissions::from_mode(0o755)).is_ok() && Command::new("/usr/bin/codesign").args(["-f", "-s", "-"]).arg(&f).env_remove(LET_IN).output().is_ok_and(|o| o.status.success()); let made = made && std::fs::rename(&new, &d).is_ok(); if !made { let _ = std::fs::remove_dir_all(&new); } to.is_file().then_some(to) }
/// The part of a program that is for this kind of processor.
#[cfg(target_os = "macos")] fn ours(b: &[u8]) -> Option<&[u8]> { let kind = if cfg!(target_arch = "aarch64") { 0x0100_000cu32 } else { 0x0100_0007 }; let n = |i: usize| Some(u32::from_be_bytes(b.get(i..i + 4)?.try_into().ok()?)); if n(0)? == 0xcafe_babe { for i in 0..n(4)?.min(16) as usize { let at = 8 + 20 * i; if n(at)? == kind { return b.get(n(at + 8)? as usize..)?.get(..n(at + 12)? as usize); } } return None; } (n(0)? == 0xcffa_edfe && n(4)?.swap_bytes() == kind).then_some(b) }
/// What really has to be started for a file, if it is not the file itself: a script goes to what it is written for, and that may be one of the system's.
#[cfg(target_os = "macos")] pub fn led(p: &Path) -> Option<Vec<std::ffi::OsString>> { use std::os::unix::ffi::OsStrExt; let (mut p, mut words) = (p.to_owned(), vec![]); for _ in 0..4 { if let Some(q) = opened(&p) { words.splice(..0, [q.into(), p.into_os_string()]); return Some(words); }
        let mut b = [0u8; 512]; let n = std::fs::File::open(&p).and_then(|mut f| io::Read::read(&mut f, &mut b)).ok()?; if !b.starts_with(b"#!") { return None; } let l = b[2..n].split(|c| *c == b'\n').next()?.trim_ascii(); let mut w = l.splitn(2, |c| *c == b' ' || *c == b'\t').map(|x| x.trim_ascii()); let to = std::ffi::OsStr::from_bytes(w.next()?); let more = w.next().filter(|x| !x.is_empty()).map(|x| std::ffi::OsStr::from_bytes(x).to_owned()); words.splice(..0, more.into_iter().chain([p.into_os_string()])); p = to.into(); } None }
/// The same for a program that midair starts itself: which file that is, if it is another one.
#[cfg(target_os = "macos")] fn through(c: &mut Command) -> Option<std::ffi::OsString> { let l = led(&find(c.get_program())?)?; let name = if l.len() == 2 { c.get_program().to_owned() } else { l[1].clone() }; let mut d = Command::new(name); d.args(&l[2..]).args(c.get_args()).stdin(std::process::Stdio::piped()).stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::piped()); for (k, v) in c.get_envs() { if let Some(v) = v { d.env(k, v); } } if let Some(x) = c.get_current_dir() { d.current_dir(x); } *c = d; Some(l[0].clone()) }
/// Only the system's own way of starting something can say that memory is to be in the same places every time.
#[cfg(target_os = "macos")] fn steady(c: &mut Command, file: Option<std::ffi::OsString>) { use std::os::unix::ffi::OsStrExt; use std::ffi::{CString, OsString}; let s = |x: &std::ffi::OsStr| CString::new(x.as_bytes()).unwrap_or_default();
    let mut env: std::collections::BTreeMap<OsString, OsString> = std::env::vars_os().collect(); for (k, v) in c.get_envs() { match v { Some(v) => { env.insert(k.into(), v.into()); } None => { env.remove(k); } } } let args: Vec<CString> = std::iter::once(c.get_program()).chain(c.get_args()).map(s).collect(); let env: Vec<CString> = env.iter().map(|(k, v)| s(&[k.as_os_str(), v.as_os_str()].join(std::ffi::OsStr::new("=")))).collect();
    let file = s(&file.unwrap_or_else(|| c.get_program().to_owned())); let (a, e): (Vec<usize>, Vec<usize>) = (args.iter().map(|x| x.as_ptr() as usize).chain([0]).collect(), env.iter().map(|x| x.as_ptr() as usize).chain([0]).collect());
    unsafe { c.pre_exec(move || { let _ = (&args, &env, &file); let mut t: posix_spawnattr_t = std::ptr::null_mut(); let mut p = 0; posix_spawnattr_init(&mut t); posix_spawnattr_setflags(&mut t, 0x40 | 0x100); posix_spawnp(&mut p, file.as_ptr(), std::ptr::null(), &t, a.as_ptr() as _, e.as_ptr() as _); Ok(()) }); } }
/// Which file a program's name stands for.
pub fn find(name: &std::ffi::OsStr) -> Option<std::path::PathBuf> { if std::os::unix::ffi::OsStrExt::as_bytes(name).contains(&b'/') { return Some(name.into()); } std::env::split_paths(&std::env::var_os("PATH")?).map(|d| d.join(name)).find(|p| std::fs::metadata(p).is_ok_and(|m| m.is_file() && std::os::unix::fs::PermissionsExt::mode(&m.permissions()) & 0o111 != 0)) }
/// Every life of it finds its memory at the same places, because some programs draw their luck from there.
/// midair has a few files open for each connection, and is to manage as many of them as the program alone. What the program itself may open stays as it was.
static FILES: std::sync::OnceLock<rlimit> = std::sync::OnceLock::new();
pub fn many_files() { unsafe { let mut l: rlimit = std::mem::zeroed(); if getrlimit(RLIMIT_NOFILE, &mut l) != 0 { return; } let _ = FILES.set(l); let (was, most) = (l.rlim_cur, l.rlim_max); for n in [most, 1 << 20, 1 << 16, 10240] { if n > was && n <= most { l.rlim_cur = n; if setrlimit(RLIMIT_NOFILE, &l) == 0 { return; } } } } }
/// Has a program start with `outside` between it and the system, in a group of its own.
pub fn begin(c: &mut Command, outside: &Path, _: &Path) -> io::Result<Child> { #[cfg(target_os = "linux")] if let Some(p) = find(c.get_program()).filter(|p| crate::raw::alone(p)) { let mut d = Command::new(std::env::current_exe()?); d.arg("--raw").arg(p).arg(c.get_program()).args(c.get_args()); for (k, v) in c.get_envs() { if let Some(v) = v { d.env(k, v); } } d.stdin(std::process::Stdio::piped()).stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::piped()); *c = d; } let mut l = outside.as_os_str().to_owned(); if let Some(x) = std::env::var_os(LET_IN).filter(|x| !x.is_empty()) { l.push(":"); l.push(x); } #[cfg(target_os = "macos")] let file = through(c); c.env(LET_IN, l).process_group(0); let few = FILES.get().copied(); unsafe { c.pre_exec(move || { if let Some(l) = &few { setrlimit(RLIMIT_NOFILE, l); } Ok(()) }); } #[cfg(target_os = "macos")] steady(c, file); #[cfg(target_os = "linux")] unsafe { c.pre_exec(|| { let p = personality(0xffff_ffff); if p >= 0 { personality(p as c_ulong | ADDR_NO_RANDOMIZE as c_ulong); } Ok(()) }); } c.spawn() }
pub fn code(s: ExitStatus) -> i32 { s.code().unwrap_or_else(|| 128 + s.signal().unwrap_or(0)) }

include!("address.rs");
/// Whether a file can get from one directory to the other without being copied, so that whoever has it open still has it.
pub fn same_disk(a: &Path, b: &Path) -> bool { use std::os::unix::fs::MetadataExt; let d = |p: &Path| std::fs::metadata(p).ok().map(|m| m.dev()); d(a).is_some() && d(a) == d(b) }
pub fn raw(a: &SocketAddr) -> (sockaddr_storage, socklen_t) { let mut s: sockaddr_storage = unsafe { std::mem::zeroed() }; let n = match a { SocketAddr::V4(x) => { let t = unsafe { &mut *(&mut s as *mut _ as *mut sockaddr_in) }; t.sin_family = AF_INET as _; t.sin_port = x.port().to_be(); t.sin_addr.s_addr = u32::from_ne_bytes(x.ip().octets()); std::mem::size_of::<sockaddr_in>() } SocketAddr::V6(x) => { let t = unsafe { &mut *(&mut s as *mut _ as *mut sockaddr_in6) }; t.sin6_family = AF_INET6 as _; t.sin6_port = x.port().to_be(); t.sin6_addr.s6_addr = x.ip().octets(); std::mem::size_of::<sockaddr_in6>() } }; (s, n as _) }
fn open(a: &SocketAddr) -> io::Result<c_int> { let s = unsafe { socket(if a.is_ipv4() { AF_INET } else { AF_INET6 }, SOCK_STREAM, 0) }; if s < 0 { return Err(io::Error::last_os_error()); } unsafe { fcntl(s, F_SETFD, FD_CLOEXEC); } Ok(s) }
fn set(s: c_int, l: c_int, o: c_int, v: c_int) { unsafe { setsockopt(s, l, o, &v as *const _ as _, 4); } }
/// Takes a port for a program.
pub fn hold(a: &SocketAddr, only: bool) -> io::Result<TcpListener> { let s = open(a)?; let l = unsafe { TcpListener::from_raw_fd(s) }; set(s, SOL_SOCKET, SO_REUSEADDR, 1); if a.is_ipv6() { set(s, IPPROTO_IPV6, IPV6_V6ONLY, only as _); } let (b, n) = raw(a); if unsafe { bind(s, &b as *const _ as _, n) } != 0 || unsafe { listen(s, 1024) } != 0 { return Err(io::Error::last_os_error()); } Ok(l) }
/// Whether nobody has this port.
/// Has short naps of this thread end when they should: otherwise the system gathers them, and makes them twice as long.
pub fn pause(d: std::time::Duration) { std::thread::sleep(d); }
pub fn naps() { #[cfg(target_os = "linux")] unsafe { prctl(PR_SET_TIMERSLACK, 1 as c_ulong, 0, 0, 0); } }
pub fn free(a: &SocketAddr) -> bool { /* Connections that are over may still be on record there for a while. */ let Ok(s) = open(a) else { return false }; set(s, SOL_SOCKET, SO_REUSEADDR, 1); let (b, n) = raw(a); let r = unsafe { bind(s, &b as *const _ as _, n) } == 0; unsafe { close(s); } r }
/// Tells on which of many connections there is something to read.
pub struct Lines(std::os::fd::OwnedFd);
#[cfg(target_os = "linux")] impl Lines {
    pub fn new() -> Option<Lines> { let f = unsafe { epoll_create1(EPOLL_CLOEXEC) }; (f >= 0).then(|| Lines(unsafe { std::os::fd::OwnedFd::from_raw_fd(f) })) }
    pub fn add(&self, s: &TcpStream, id: u64) { let mut e = epoll_event { events: (EPOLLIN | EPOLLRDHUP) as u32, u64: id }; unsafe { epoll_ctl(self.0.as_raw_fd(), EPOLL_CTL_ADD, s.as_raw_fd(), &mut e); } }
    pub fn gone(&self, s: &TcpStream) { unsafe { epoll_ctl(self.0.as_raw_fd(), EPOLL_CTL_DEL, s.as_raw_fd(), std::ptr::null_mut()); } }
    pub fn ready(&self) -> Vec<u64> { let mut o = vec![]; let mut n = 64; loop { let mut l = vec![epoll_event { events: 0, u64: 0 }; n]; let k = unsafe { epoll_wait(self.0.as_raw_fd(), l.as_mut_ptr(), n as c_int, 0) }.max(0) as usize; if k == n { n *= 8; continue; } o.extend(l[..k].iter().map(|e| e.u64)); return o; } }
}
#[cfg(target_os = "macos")] impl Lines {
    pub fn new() -> Option<Lines> { let f = unsafe { kqueue() }; (f >= 0).then(|| unsafe { fcntl(f, F_SETFD, FD_CLOEXEC); Lines(std::os::fd::OwnedFd::from_raw_fd(f)) }) }
    fn tell(&self, s: &TcpStream, flags: u16, id: u64) { let e = kevent { ident: s.as_raw_fd() as _, filter: EVFILT_READ, flags, fflags: 0, data: 0, udata: id as _ }; unsafe { kevent(self.0.as_raw_fd(), &e, 1, std::ptr::null_mut(), 0, std::ptr::null()); } }
    pub fn add(&self, s: &TcpStream, id: u64) { self.tell(s, EV_ADD, id); } pub fn gone(&self, s: &TcpStream) { self.tell(s, EV_DELETE, 0); }
    pub fn ready(&self) -> Vec<u64> { let none = timespec { tv_sec: 0, tv_nsec: 0 }; let mut n = 64; loop { let mut l: Vec<kevent> = vec![unsafe { std::mem::zeroed() }; n]; let k = unsafe { kevent(self.0.as_raw_fd(), std::ptr::null(), 0, l.as_mut_ptr(), n as c_int, &none) }.max(0) as usize; if k == n { n *= 8; continue; } return l[..k].iter().map(|e| e.udata as u64).collect(); } }
}
/// Rings once for whoever there is something to hear from, and not again until it is asked to.
pub struct Bell(std::os::fd::OwnedFd);
#[cfg(target_os = "linux")] impl Bell {
    pub fn new() -> Option<Bell> { Lines::new().map(|l| Bell(l.0)) }
    fn tell(&self, s: &TcpStream, what: c_int, id: u64) { let mut e = epoll_event { events: (EPOLLIN | EPOLLRDHUP | EPOLLONESHOT) as u32, u64: id }; unsafe { epoll_ctl(self.0.as_raw_fd(), what, s.as_raw_fd(), &mut e); } }
    pub fn add(&self, s: &TcpStream, id: u64) { self.tell(s, EPOLL_CTL_ADD, id); } pub fn again(&self, s: &TcpStream, id: u64) { self.tell(s, EPOLL_CTL_MOD, id); } pub fn gone(&self, s: &TcpStream) { self.tell(s, EPOLL_CTL_DEL, 0); }
    pub fn next(&self) -> u64 { let mut e = epoll_event { events: 0, u64: 0 }; while unsafe { epoll_wait(self.0.as_raw_fd(), &mut e, 1, -1) } != 1 {} e.u64 }
}
#[cfg(target_os = "macos")] impl Bell {
    pub fn new() -> Option<Bell> { Lines::new().map(|l| Bell(l.0)) }
    fn tell(&self, s: &TcpStream, flags: u16, id: u64) { let e = kevent { ident: s.as_raw_fd() as _, filter: EVFILT_READ, flags, fflags: 0, data: 0, udata: id as _ }; unsafe { kevent(self.0.as_raw_fd(), &e, 1, std::ptr::null_mut(), 0, std::ptr::null()); } }
    pub fn add(&self, s: &TcpStream, id: u64) { self.tell(s, EV_ADD | EV_DISPATCH, id); } pub fn again(&self, s: &TcpStream, id: u64) { self.tell(s, EV_ENABLE | EV_DISPATCH, id); } pub fn gone(&self, s: &TcpStream) { self.tell(s, EV_DELETE, 0); }
    pub fn next(&self) -> u64 { let mut e: kevent = unsafe { std::mem::zeroed() }; while unsafe { kevent(self.0.as_raw_fd(), std::ptr::null(), 0, &mut e, 1, std::ptr::null()) } != 1 {} e.udata as u64 }
}
/// The end of no connection at all.
pub fn nobody() -> TcpStream { let s = unsafe { socket(AF_UNIX, SOCK_STREAM, 0) }; unsafe { fcntl(s, F_SETFD, FD_CLOEXEC); TcpStream::from_raw_fd(s) } }
/// Keeps a port from being given to anybody by chance, as long as this is there.
#[cfg(target_os = "linux")] pub fn keep(a: &SocketAddr) -> Option<std::os::fd::OwnedFd> { if a.port() == 0 { return None; } let s = open(a).ok()?; let (b, n) = raw(a); unsafe { bind(s, &b as *const _ as _, n); Some(std::os::fd::OwnedFd::from_raw_fd(s)) } }
/// Connects to a program. `from` is told the port this comes from before the program can see it.
pub fn dial(to: &SocketAddr, from: impl Fn(u16)) -> io::Result<std::sync::Arc<TcpStream>> {
    static HELD: std::sync::Mutex<std::collections::BTreeMap<u16, std::sync::Weak<TcpStream>>> = std::sync::Mutex::new(std::collections::BTreeMap::new()); static NEXT: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0); let ip: std::net::IpAddr = if to.is_ipv4() { Ipv4Addr::LOCALHOST.into() } else { Ipv6Addr::LOCALHOST.into() };
    let one = |port: u16| -> io::Result<std::sync::Arc<TcpStream>> { let s = open(to)?; let t = unsafe { TcpStream::from_raw_fd(s) }; if port != 0 { set(s, SOL_SOCKET, SO_REUSEADDR, 1); } let (b, n) = raw(&SocketAddr::new(ip, port)); if unsafe { bind(s, &b as *const _ as _, n) } != 0 { return Err(io::Error::last_os_error()); } let port = t.local_addr()?.port(); from(port); set(s, SOL_SOCKET, SO_REUSEADDR, 1); let (b, n) = raw(to); if unsafe { connect(s, &b as *const _ as _, n) } != 0 { return Err(io::Error::last_os_error()); } t.set_nodelay(true)?; let t = std::sync::Arc::new(t); HELD.lock().unwrap().insert(port, std::sync::Arc::downgrade(&t)); Ok(t) };
    let taken = |e: &io::Error| matches!(e.raw_os_error(), Some(EADDRINUSE | EADDRNOTAVAIL)); /* To find the last ones, or that there is none left, takes long. */ static NONE: std::sync::atomic::AtomicI64 = std::sync::atomic::AtomicI64::new(0); let at = now(); if at > NONE.load(SeqCst) { let r = one(0); let none = r.as_ref().is_err_and(taken); if none || now() - at > 500_000 { NONE.store(now() + 10_000_000_000, SeqCst); } if !none { return r; } }
    // The system gives nobody a port on which a connection was a minute ago. After a second it can be used again though, if it is asked for and nobody has it now.
    for _ in 0..20_000 { let p = 32768 + (NEXT.fetch_add(7919, SeqCst) % 28232) as u16; if HELD.lock().unwrap().get(&p).is_some_and(|t| t.strong_count() > 0) { continue; } match one(p) { Err(e) if taken(&e) => {} r => return r } } Err(io::Error::from_raw_os_error(EADDRNOTAVAIL))
}

/// Why something could not be done, as this system says it.
pub const REFUSED: i32 = ECONNREFUSED; pub const DENIED: i32 = EACCES; pub const IN_USE: i32 = EADDRINUSE;
/// Where the program's processes reach midair.
pub type Voice = std::os::unix::net::UnixStream; pub struct Ear(std::os::unix::net::UnixListener, Option<std::os::unix::net::UnixListener>);
impl Ear { pub fn new(dir: &Path) -> io::Result<Ear> { let at = dir.join("hub"); /* And once more without a path, for programs that lock themselves into a directory or give up their rights: they do not get to the path any more. */ #[cfg(target_os = "linux")] let far = { let n = at.as_os_str().as_encoded_bytes(); <std::os::unix::net::SocketAddr as std::os::linux::net::SocketAddrExt>::from_abstract_name(&n[..n.len().min(100)]).and_then(|a| std::os::unix::net::UnixListener::bind_addr(&a)).ok() }; #[cfg(not(target_os = "linux"))] let far = None; std::os::unix::net::UnixListener::bind(&at).map(|l| Ear(l, far)) } pub fn each(self, f: fn(Voice)) { if let Some(l) = self.1 { more(std::sync::Arc::new((l, std::sync::atomic::AtomicUsize::new(1))), f); } more(std::sync::Arc::new((self.0, std::sync::atomic::AtomicUsize::new(1))), f); } }
/// Some always listen: there are more of them when many ask at the same time, or when an answer takes long.
fn more(e: std::sync::Arc<(std::os::unix::net::UnixListener, std::sync::atomic::AtomicUsize)>, f: fn(Voice)) { std::thread::spawn(move || { loop { let Ok((s, _)) = e.0.accept() else { std::thread::sleep(std::time::Duration::from_millis(1)); continue }; if e.1.fetch_sub(1, SeqCst) == 1 { e.1.fetch_add(1, SeqCst); more(e.clone(), f); } if known(&s) { f(s); } if e.1.fetch_add(1, SeqCst) >= 16 { e.1.fetch_sub(1, SeqCst); return; } } }); }
/// Who asks: which process, and on whose behalf.
#[cfg(target_os = "linux")] fn asker(s: &Voice) -> Option<(u32, u32)> { let mut c = ucred { pid: 0, uid: 0, gid: 0 }; let mut n = std::mem::size_of::<ucred>() as socklen_t; (unsafe { getsockopt(s.as_raw_fd(), SOL_SOCKET, SO_PEERCRED, &mut c as *mut _ as _, &mut n) } == 0).then_some((c.pid as u32, c.uid)) }
/// On whose behalf, if that is somebody else than whoever runs midair.
#[cfg(target_os = "linux")] pub fn stranger(s: &Voice) -> Option<u32> { asker(s).map(|a| a.1).filter(|u| *u != unsafe { geteuid() }) } #[cfg(not(target_os = "linux"))] pub fn stranger(_: &Voice) -> Option<u32> { None }
/// Only whoever runs midair and what it has started itself may ask it anything: an address without a path can be reached by everybody on this computer.
#[cfg(target_os = "linux")] fn known(s: &Voice) -> bool { if stranger(s).is_none() { return asker(s).is_some(); } let (me, mut p) = (std::process::id(), asker(s).map_or(0, |a| a.0)); for _ in 0..200 { if p == me { return true; } if p < 2 { return false; } let Some(q) = parent(p) else { return false }; p = q; } false } #[cfg(not(target_os = "linux"))] fn known(_: &Voice) -> bool { true }
/// Makes something belong to whoever has to work with it, as far as midair may.
pub fn give_to(p: &Path, who: u32) { if unsafe { geteuid() } == 0 { let _ = std::os::unix::fs::lchown(p, Some(who), None); } }
/// What takes the place of something belongs to the same people.
pub fn same_owner(a: &std::fs::Metadata, b: &Path) { use std::os::unix::fs::MetadataExt; if unsafe { geteuid() } == 0 && (a.uid(), a.gid()) != (0, 0) { let _ = std::os::unix::fs::lchown(b, Some(a.uid()), Some(a.gid())); } }
/// The one way in which a path is written.
pub fn path(p: std::path::PathBuf) -> std::path::PathBuf { p }
/// The files that what midair and the program say goes to, if it goes to files.
pub fn said_to() -> Vec<std::path::PathBuf> { (1..3).filter_map(|f| { #[cfg(target_os = "macos")] let p = { let mut b = [0u8; 1024]; if unsafe { fcntl(f, F_GETPATH, b.as_mut_ptr()) } < 0 { return None; } std::path::PathBuf::from(std::ffi::CStr::from_bytes_until_nul(&b).ok()?.to_str().ok()?) }; #[cfg(not(target_os = "macos"))] let p = std::fs::read_link(format!("/proc/self/fd/{f}")).ok()?; p.is_file().then_some(p) }).collect() }
/// A path as the program's processes name it.
pub fn path_bytes(p: &Path) -> std::borrow::Cow<'_, [u8]> { std::os::unix::ffi::OsStrExt::as_bytes(p.as_os_str()).into() }
/// Whether everybody may put something into this directory, and nobody may take away what others have put there.
pub fn for_all(d: &Path) -> bool { use std::os::unix::fs::PermissionsExt; std::fs::metadata(d).is_ok_and(|m| m.permissions().mode() & 0o1002 == 0o1002) }
/// Whether a process is still there, and not just its end that nobody has asked about yet.
#[cfg(target_os = "linux")] pub fn there(p: u32) -> bool { std::fs::read_to_string(format!("/proc/{p}/stat")).is_ok_and(|s| !s[s.rfind(')').unwrap_or(0)..].starts_with(") Z")) } #[cfg(not(target_os = "linux"))] pub fn there(p: u32) -> bool { unsafe { kill(p as _, 0) == 0 || *__error() == EPERM } }
/// Who started midair.
pub fn over() -> u32 { std::os::unix::process::parent_id() }
pub fn link(to: &Path, at: &Path) -> io::Result<()> { std::os::unix::fs::symlink(to, at) }
pub fn private_dir(d: &Path) -> io::Result<()> { use std::os::unix::fs::DirBuilderExt; std::fs::DirBuilder::new().mode(0o700).create(d) }
/// The name of midair's part in a program.
pub const OUTSIDE: &str = if cfg!(target_os = "macos") { "libmidair_outside.dylib" } else { "libmidair_outside.so" };

/// Sends as much as goes without waiting, and says how much that was. Whoever is not there any more needs nothing.
pub fn put(s: &TcpStream, b: &[u8]) -> usize { let n = unsafe { send(s.as_raw_fd(), b.as_ptr() as _, b.len(), MSG_DONTWAIT) }; if n >= 0 { return n as usize; } match io::Error::last_os_error().kind() { io::ErrorKind::WouldBlock | io::ErrorKind::Interrupted => 0, _ => b.len() } }
/// Reads what is there now. Nothing if there is nothing yet; none at all if the other side is done.
pub fn take(s: &TcpStream, b: &mut [u8]) -> Option<usize> { let n = unsafe { recv(s.as_raw_fd(), b.as_mut_ptr() as _, b.len(), MSG_DONTWAIT) }; if n >= 0 { return Some(n as usize); } match io::Error::last_os_error().kind() { io::ErrorKind::WouldBlock | io::ErrorKind::Interrupted => None, _ => Some(0) } }

#[cfg(target_os = "linux")] pub fn option(s: c_int, l: c_int, o: c_int) -> c_int { let (mut v, mut n) = (0, 4); unsafe { getsockopt(s, l, o, &mut v as *mut c_int as _, &mut n) }; v }
/// Has a connection carry everything at once.
#[cfg(target_os = "linux")] pub fn prompt(s: c_int) { set(s, IPPROTO_TCP, TCP_NODELAY, 1); }
#[cfg(target_os = "linux")] pub fn unraw(b: &[u8; 128]) -> Option<Peer> { let f = u16::from_ne_bytes([b[0], b[1]]) as c_int; let mut addr = [0; 16]; if f == AF_INET { addr[..4].copy_from_slice(&b[4..8]); } else if f == AF_INET6 { addr.copy_from_slice(&b[8..24]); } else { return None; } Some(Peer { family: if f == AF_INET { 4 } else { 6 }, port: u16::from_be_bytes([b[2], b[3]]), addr }) }
#[cfg(target_os = "linux")] fn name_by(f: unsafe extern "C" fn(c_int, *mut sockaddr, *mut socklen_t) -> c_int, s: c_int) -> Option<Peer> { let mut b = [0u8; 128]; let mut n = 128; if unsafe { f(s, b.as_mut_ptr() as _, &mut n) } != 0 { return None; } unraw(&b).map(|q| if q.family == 6 && q.addr[..12] == [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 255] { let mut addr = [0; 16]; addr[..4].copy_from_slice(&q.addr[12..]); Peer { family: 4, port: q.port, addr } } else { q }) }
#[cfg(target_os = "linux")] pub fn name(s: c_int) -> Option<Peer> { name_by(getsockname, s) }
#[cfg(target_os = "linux")] pub fn other(s: c_int) -> Option<Peer> { name_by(getpeername, s) }
/// A question from a process, and a file if one came with it.
pub fn hear(s: &std::os::unix::net::UnixStream) -> Option<(String, Option<std::os::fd::OwnedFd>)> { let (mut o, mut f) = (vec![], None); loop { let mut b = [0u8; 4096]; let mut c = [0u64; 8]; let mut v = iovec { iov_base: b.as_mut_ptr() as _, iov_len: b.len() }; let mut m: msghdr = unsafe { std::mem::zeroed() }; m.msg_iov = &mut v; m.msg_iovlen = 1; m.msg_control = c.as_mut_ptr() as _; m.msg_controllen = 64;
    let n = unsafe { recvmsg(s.as_raw_fd(), &mut m, 0) }; if n < 0 && io::Error::last_os_error().kind() == io::ErrorKind::Interrupted { continue; } if n <= 0 { return None; } unsafe { let h = CMSG_FIRSTHDR(&m); if !h.is_null() && (*h).cmsg_level == SOL_SOCKET && (*h).cmsg_type == SCM_RIGHTS { let x = std::ptr::read_unaligned(CMSG_DATA(h) as *const c_int); fcntl(x, F_SETFD, FD_CLOEXEC); f = Some(std::os::fd::OwnedFd::from_raw_fd(x)); } } o.extend_from_slice(&b[..n as usize]); if o.last() == Some(&b'\n') { o.pop(); return Some((String::from_utf8(o).ok()?, f)); } } }
#[cfg(target_os = "linux")] pub fn tell(s: &std::os::unix::net::UnixStream, t: &str, f: c_int) { let mut c = [0u64; 8]; let mut v = iovec { iov_base: t.as_ptr() as _, iov_len: t.len() }; unsafe { let mut m: msghdr = std::mem::zeroed(); m.msg_iov = &mut v; m.msg_iovlen = 1; m.msg_control = c.as_mut_ptr() as _; m.msg_controllen = CMSG_SPACE(4) as _; let h = CMSG_FIRSTHDR(&m); (*h).cmsg_level = SOL_SOCKET; (*h).cmsg_type = SCM_RIGHTS; (*h).cmsg_len = CMSG_LEN(4) as _; std::ptr::write_unaligned(CMSG_DATA(h) as *mut c_int, f); sendmsg(s.as_raw_fd(), &m, 0); } }
/// What a process shares with midair, from its side.
#[cfg(target_os = "linux")] pub fn peek(dir: &Path) -> Option<Ground> { look(&std::fs::File::open(dir.join("world")).ok()?) }
#[cfg(target_os = "linux")] pub fn look(f: &std::fs::File) -> Option<Ground> { let p = unsafe { mmap(std::ptr::null_mut(), std::mem::size_of::<World>(), PROT_READ, MAP_SHARED, f.as_raw_fd(), 0) }; (p != MAP_FAILED).then(|| Ground(p as *const World, crate::Books { own: std::ptr::null(), old: std::ptr::null() })) }
/// Waits until a process has ended.
pub fn ended(c: &Child) { #[cfg(target_os = "linux")] unsafe { let f = syscall(SYS_pidfd_open, c.id(), 0) as c_int; if f >= 0 { let mut p = pollfd { fd: f, events: POLLIN, revents: 0 }; while poll(&mut p, 1, -1) < 0 {} close(f); } } #[cfg(not(target_os = "linux"))] let _ = c; }

/// A place where the program comes to for one call, of the same kind as the place that it wanted to call; and what it is called.
pub fn door(to: &str, dir: &Path) -> io::Result<(std::os::fd::OwnedFd, String)> {
    if to.starts_with("u ") { static N: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0); let p = dir.join(format!("call-{}", N.fetch_add(1, SeqCst))); let l = std::os::unix::net::UnixListener::bind(&p)?; return Ok((l.into(), p.to_string_lossy().into_owned())); }
    let ip: std::net::IpAddr = if to.starts_with('4') { Ipv4Addr::LOCALHOST.into() } else { Ipv6Addr::LOCALHOST.into() }; let mut l = Err(io::Error::from(io::ErrorKind::AddrInUse)); crate::port(std::process::id(), |p| { l = TcpListener::bind((ip, p)); l.is_ok() }); let l = l?; let p = l.local_addr()?.port(); Ok((l.into(), p.to_string()))
}
/// Waits for the program to come to that place.
pub fn come(door: std::os::fd::OwnedFd) -> io::Result<std::sync::Arc<TcpStream>> { let mut p = pollfd { fd: door.as_raw_fd(), events: POLLIN, revents: 0 }; if unsafe { poll(&mut p, 1, 10_000) } <= 0 { return Err(io::ErrorKind::TimedOut.into()); } let s = unsafe { accept(door.as_raw_fd(), std::ptr::null_mut(), std::ptr::null_mut()) }; if s < 0 { return Err(io::Error::last_os_error()); } unsafe { fcntl(s, F_SETFD, FD_CLOEXEC); } let s = unsafe { TcpStream::from_raw_fd(s) }; let _ = s.set_nodelay(true); Ok(std::sync::Arc::new(s)) }
/// Makes a call.
pub fn reach(to: &str) -> io::Result<std::sync::Arc<TcpStream>> { Ok(std::sync::Arc::new(if let Some(p) = to.strip_prefix("u ") { let f: std::os::fd::OwnedFd = std::os::unix::net::UnixStream::connect(p)?.into(); f.into() } else { let s = TcpStream::connect(addr(&peer_of(to).ok_or(io::ErrorKind::InvalidInput)?))?; let _ = s.set_nodelay(true); s })) }
/// Ends a connection the way it ends when the line is cut.
pub fn reset(s: &TcpStream) { let l = linger { l_onoff: 1, l_linger: 0 }; unsafe { setsockopt(s.as_raw_fd(), SOL_SOCKET, SO_LINGER, &l as *const _ as _, std::mem::size_of::<linger>() as _); } let _ = s.shutdown(std::net::Shutdown::Both); }

/// All processes that came from this one, itself included.
pub fn tree(root: u32) -> Vec<u32> { let mut l = vec![root]; let mut i = 0; while i < l.len() { kids(l[i], &mut l); i += 1; } l }
#[cfg(target_os = "linux")] fn kids(p: u32, l: &mut Vec<u32>) { let Ok(d) = std::fs::read_dir(format!("/proc/{p}/task")) else { return }; for t in d.flatten() { if let Ok(s) = std::fs::read_to_string(t.path().join("children")) { l.extend(s.split_whitespace().filter_map(|x| x.parse::<u32>().ok())); } } }
#[cfg(target_os = "macos")] fn kids(p: u32, l: &mut Vec<u32>) { extern "C" { fn proc_listchildpids(p: i32, b: *mut i32, n: i32) -> i32; } let mut b = [0i32; 256]; let n = unsafe { proc_listchildpids(p as i32, b.as_mut_ptr(), 1024) }; l.extend(b[..n.clamp(0, 256) as usize].iter().map(|x| *x as u32)); }
/// Someone who stays when midair itself is taken away without a word, and then ends what it had started. It hears of every program that begins or is over.
static GUARD: std::sync::atomic::AtomicI32 = std::sync::atomic::AtomicI32::new(-1);
pub fn guard(dir: &Path) { unsafe {
    let mut p = [0; 2]; if pipe(p.as_mut_ptr()) != 0 { return; } for f in p { fcntl(f, F_SETFD, FD_CLOEXEC); } let k = fork(); if k != 0 { close(p[0]); GUARD.store(p[1], SeqCst); return; }
    setpgid(0, 0); for f in [0, 1, 2, p[1]] { close(f); } for s in [SIGINT, SIGTERM, SIGHUP, SIGQUIT, SIGPIPE] { signal(s, SIG_IGN); } let mut l: Vec<i32> = vec![]; let mut b = [0u8; 4];
    loop { let n = read(p[0], b.as_mut_ptr() as _, 4); if n < 0 && io::Error::last_os_error().raw_os_error() == Some(EINTR) { continue; } if n != 4 { break; } let i = i32::from_ne_bytes(b); if i > 0 { l.push(i); } else { l.retain(|x| *x != -i); } }
    for i in &l { kill_all(*i as u32); } clear(dir); _exit(0);
} }
/// What programs need to be able to run with midair, where everybody gets to it: some give up their rights and only then start what they are there to start.
/// Nothing that the program has written is ever in there.
#[cfg(target_os = "linux")] pub fn shared(dir: &Path, outside: std::path::PathBuf) -> std::path::PathBuf { use std::os::unix::fs::PermissionsExt; if unsafe { geteuid() } != 0 { return outside; } let d = dir.with_file_name(format!("{}-open", dir.file_name().unwrap_or_default().to_string_lossy())); if private_dir(&d).is_err() { return outside; } let _ = std::fs::write(dir.join("elsewhere"), [d.as_os_str().as_encoded_bytes(), b"\n"].concat()); let all = || std::fs::Permissions::from_mode(0o755); let _ = std::fs::set_permissions(&d, all());
    let put = |a: &Path, n: &str| { let b = d.join(n); if !std::fs::metadata(a).is_ok_and(|m| m.permissions().mode() & 0o5 == 0o5) || std::fs::hard_link(a, &b).is_err() { std::fs::copy(a, &b)?; std::fs::set_permissions(&b, all())?; } io::Result::Ok(b) }; let _ = std::env::current_exe().and_then(|m| put(&m, "midair")); put(&outside, OUTSIDE).unwrap_or(outside) }
#[cfg(not(target_os = "linux"))] pub fn shared(_: &Path, outside: std::path::PathBuf) -> std::path::PathBuf { outside }
/// Takes away what a life that is over had shared between its processes.
pub fn forget(kind: &str, name: &str) { #[cfg(target_os = "macos")] extern "C" { fn msgget(k: key_t, f: c_int) -> c_int; fn msgctl(i: c_int, c: c_int, b: *mut c_void) -> c_int; } let k: key_t = name.parse().unwrap_or(0); let n = std::ffi::CString::new(name).unwrap_or_default(); unsafe { match kind { "m" => { let i = shmget(k, 0, 0); if k != 0 && i >= 0 { shmctl(i, IPC_RMID, std::ptr::null_mut()); } } "s" => { let i = semget(k, 0, 0); if k != 0 && i >= 0 { semctl(i, 0, IPC_RMID); } } "q" => { let i = msgget(k, 0); if k != 0 && i >= 0 { msgctl(i, IPC_RMID, std::ptr::null_mut()); } }
    "shm" => { shm_unlink(n.as_ptr()); } "sem" => { sem_unlink(n.as_ptr()); } #[cfg(target_os = "linux")] "mq" => { mq_unlink(n.as_ptr()); } _ => {} } } }
/// Takes away what midair had put somewhere.
pub fn clear(dir: &Path) { for l in std::fs::read_to_string(dir.join("keys")).unwrap_or_default().lines() { if let Some((k, n)) = l.split_once(' ') { forget(k, n); } } for d in std::fs::read(dir.join("elsewhere")).unwrap_or_default().split(|c| *c == b'\n').filter(|d| !d.is_empty()) { let d: &std::ffi::OsStr = std::os::unix::ffi::OsStrExt::from_bytes(d); if Path::new(d).file_name().is_some_and(|n| { let n = n.to_string_lossy(); n.starts_with(".midair-") || n.starts_with("midair-") }) { let _ = std::fs::remove_dir_all(d); } } let _ = std::fs::remove_dir_all(dir); }
pub fn guarded(pid: u32, on: bool) { let f = GUARD.load(SeqCst); if f >= 0 { let i = if on { pid as i32 } else { -(pid as i32) }; unsafe { write(f, i.to_ne_bytes().as_ptr() as _, 4); } } }
pub fn kill_all(root: u32) { let l = tree(root); unsafe { kill(-(root as i32), SIGKILL); for p in l { kill(p as i32, SIGKILL); } } }
#[cfg(target_os = "linux")] pub fn parent(p: u32) -> Option<u32> { let s = std::fs::read_to_string(format!("/proc/{p}/stat")).ok()?; s[s.rfind(')')? + 2..].split(' ').nth(1)?.parse().ok() }
pub fn signal_one(root: u32, s: i32) { unsafe { kill(root as i32, s); } }
pub fn signal_to(root: u32, s: i32) { unsafe { kill(-(root as i32), s); } }
/// Whether everything in this program waits for the world at one and the same moment. Its threads can only be looked at one after another, and
/// one may wake another in between. So they are looked at twice: whoever sleeps both times and has not run since slept all along, also at the
/// moment between the two looks, and that is the same moment for all of them. Whoever waits for a time looks at the clock now and then, which
/// is no work: it says which wait it is in, and it is the same one as long as nothing came. Whoever waits for midair does not wait for the world.
/// These matter elsewhere: here nobody is kept from writing, and what is sent has arrived.
pub fn listens(a: &SocketAddr) -> bool { !free(a) }
pub fn mapped(_: &str, _: &Path) {} pub fn loose(_: &Path) -> Option<PathBuf> { None } pub fn underway(_: &TcpStream) -> bool { false } pub fn show_clock(_: &World) {} pub fn own_clock(_: &World) {} pub fn hand(s: &TcpStream, b: &[u8]) -> bool { let n = unsafe { send(s.as_raw_fd(), b.as_ptr() as _, b.len(), MSG_DONTWAIT) }.max(0) as usize; n == b.len() || crate::desk::slow(|| io::Write::write_all(&mut &*s, &b[n..]).is_ok()) }
pub fn quiet(root: u32, w: &World) -> bool { rest(root, w) == Some(0) }
/// And this says how many still wait for midair, if everything waits: somebody who was ended in the middle of a question waits for no answer, but still counts.
pub fn rest(root: u32, w: &World) -> Option<u32> { still(root, w, &HashSet::new()) }
/// Whether the system still carries something from one program here to another. Under load it does that a little later, and meanwhile it can be seen
/// neither at the one who sent it nor at the one who waits for it.
#[cfg(target_os = "linux")] thread_local! { static SOFT: Page = Page::new("/proc/net/softnet_stat".into()); }
#[cfg(target_os = "linux")] fn on_its_way() -> bool { SOFT.with(|p| p.raw(&mut [0; 1024]).map(|s| if s.len() < 1024 { String::from_utf8_lossy(s).into_owned() } else { std::fs::read_to_string(&p.0).unwrap_or_default() })).is_some_and(|s| s.lines().any(|l| l.split(' ').nth(11).is_some_and(|n| n.bytes().any(|c| c != b'0')))) }
/// The threads of a program as they were found last. Whoever has not run since then has not started anybody either, so only those who have are looked at
/// closely: a program at rest is known at a glance, however many threads it has.
#[cfg(target_os = "linux")] #[derive(Default)] struct Sight { root: u32, /** Who was still at work the last time. Most likely it still is, so it is asked first. */ busy: u32, threads: std::collections::BTreeMap<u32, Thread>, sizes: HashMap<u32, u32> }
/// `at` is when it was looked at closely: how often it had run by then, or which wait it was in.
#[cfg(target_os = "linux")] struct Thread { of: u32, stat: Page, runs: Page, /** Where it is in the system. */ place: Page, began: Page, at: Option<At>, dead: Option<std::time::Instant> }
#[cfg(target_os = "linux")] impl Thread { /// Whether it has really stopped: the system waits until it has left its processor before it says what it asked for last. If the system does not tell, it is believed.
    fn stopped(&self, b: &mut [u8; 1024]) -> bool { self.place.raw(b).is_none_or(|s| !s.starts_with(b"running")) }
    /// Whether it may have started a process that is not known yet.
    fn started(&self, known: &HashMap<u32, u32>, b: &mut [u8; 1024]) -> bool { self.began.raw(b).is_none_or(|s| s.len() == 1024 || std::str::from_utf8(s).unwrap_or("?").split_whitespace().any(|c| c.parse().map_or(true, |c: u32| !known.contains_key(&c)))) } }
#[cfg(target_os = "linux")] #[derive(Clone, Copy, PartialEq)] enum At { Run(u64), Wait(u64) }
/// Something that the system tells about a thread. Asking again is much cheaper if it stays open.
#[cfg(target_os = "linux")] struct Page(PathBuf, Option<std::fs::File>);
#[cfg(target_os = "linux")] impl Page {
    fn new(p: PathBuf) -> Page { let f = std::fs::File::open(&p).ok(); Page(p, f) }
    fn raw<'a>(&self, b: &'a mut [u8; 1024]) -> Option<&'a [u8]> { use std::os::unix::fs::FileExt; let n = match &self.1 { Some(f) => f.read_at(b, 0).ok()?, None => std::io::Read::read(&mut std::fs::File::open(&self.0).ok()?, b).ok()? }; Some(&b[..n]) }
    fn read<'a>(&self, b: &'a mut [u8; 1024]) -> Option<&'a str> { std::str::from_utf8(self.raw(b).filter(|s| !s.is_empty())?).ok() }
}
#[cfg(target_os = "linux")] thread_local! { static SIGHT: std::cell::RefCell<HashMap<u32, Sight>> = std::cell::RefCell::default(); }
#[cfg(target_os = "linux")] impl Sight {
    /// Everybody, if nobody runs: who it is, whether it waits for a time, and what tells this moment of it from any other.
    fn look(&mut self, w: &World, but: &HashSet<u32>) -> Option<Vec<(u32, At)>> { loop {
        let known = waits(w); let mut l = Vec::with_capacity(self.threads.len()); let (mut stale, mut now, mut b): (HashSet<u32>, Vec<(u32, At)>, _) = (HashSet::new(), vec![], [0u8; 1024]); if self.sizes.is_empty() { stale.insert(self.root); }
        for (n, t) in &mut self.threads { let wait = known.get(n); let mut tries = 0; /* First how often it has run, and then whether it waits: if it runs in between, it has run more often the next time, and is looked at again. */ let mut ran = None; let state = loop { if wait.is_none() { ran = runs(t, &mut b); } let Some(s) = t.stat.read(&mut b) else { break b'?' }; let mut f = s[s.rfind(')')? + 2..].split(' '); let state = f.next()?.as_bytes()[0]; if f.nth(16)?.parse() != Ok(self.sizes[&t.of]) { stale.insert(t.of); } if !matches!(state, b'R' | b'D') || but.contains(n) { break state; } tries += 1; if wait.is_none() || tries > 9 { self.busy = *n; return None; } std::thread::yield_now(); };
            if state == b'?' { stale.insert(t.of); continue; } if matches!(state, b'Z' | b'X') { /* Whoever started it is about to hear of its end. */ if t.dead.get_or_insert_with(std::time::Instant::now).elapsed() < std::time::Duration::from_millis(1) { return None; } continue; } let at = match wait { Some(k) => At::Wait(*k), None => match ran { Some(n) => At::Run(n), None => { stale.insert(t.of); continue; } } }; if t.at != Some(at) { /* Before it is known what it has started, it has to have stopped indeed, and not run since. */ if wait.is_none() && !but.contains(n) && !(t.stopped(&mut b) && runs(t, &mut b).map(At::Run) == Some(at)) { return None; } /* New threads show in how many there are, and whoever is gone shows by itself. */ if t.started(&self.sizes, &mut b) { stale.insert(t.of); } now.push((*n, at)); } if !but.contains(n) { l.push((*n, at)); }
        }
        let new = !stale.is_empty() && self.list(stale, &now); for (n, at) in now { if let Some(t) = self.threads.get_mut(&n) { t.at = Some(at); } } if !new { return Some(l); }
    } }
    /// Whether the one who was at work the last time still is.
    fn at_work(&mut self, w: &World, but: &HashSet<u32>) -> bool { let n = self.busy; if n == 0 || but.contains(&n) { return false; } let yes = self.threads.get(&n).is_some_and(|t| t.stat.read(&mut [0; 1024]).is_some_and(|s| s.rfind(')').is_some_and(|i| matches!(s.as_bytes().get(i + 2), Some(b'R' | b'D'))))) && !waits(w).contains_key(&n); if !yes { self.busy = 0; } yes }
    /// How often everybody has run so far who does not wait for a time.
    fn ran(&self, w: &World) -> HashMap<u32, u64> { let known = waits(w); let mut b = [0u8; 1024]; self.threads.iter().filter(|(n, _)| !known.contains_key(n)).filter_map(|(n, t)| Some((*n, runs(t, &mut b)?))).collect() }
    /// Looks at some processes again, and says whether there is anybody new or somebody gone.
    fn list(&mut self, stale: HashSet<u32>, ran: &[(u32, At)]) -> bool { let ran: HashSet<u32> = ran.iter().map(|x| x.0).collect(); let mut new = false; let mut l: Vec<u32> = stale.into_iter().collect(); while let Some(p) = l.pop() {
        let Ok(d) = std::fs::read_dir(format!("/proc/{p}/task")) else { new = true; self.sizes.remove(&p); self.threads.retain(|_, t| t.of != p); continue }; let mut here = HashSet::new();
        for t in d.flatten() { let Some(n) = t.file_name().to_str().and_then(|n| n.parse().ok()) else { continue }; here.insert(n); let at = t.path(); let known = self.threads.contains_key(&n); if !known { new = true; self.threads.insert(n, Thread { of: p, stat: Page::new(at.join("stat")), runs: Page::new(at.join("schedstat")), place: Page::new(at.join("syscall")), began: Page::new(at.join("children")), at: None, dead: None }); }
            if !known || ran.contains(&n) { for c in std::fs::read_to_string(at.join("children")).unwrap_or_default().split_whitespace().filter_map(|x| x.parse().ok()) { if !self.sizes.contains_key(&c) { self.sizes.insert(c, 0); l.push(c); } } } }
        let k = self.threads.len(); self.threads.retain(|n, t| t.of != p || here.contains(n)); new |= self.threads.len() != k; self.sizes.insert(p, here.len() as u32);
    } new }
}
#[cfg(target_os = "linux")] fn waits(w: &World) -> HashMap<u32, u64> { w.waiting().iter().enumerate().filter(|(_, w)| w.end.load(SeqCst) != 0).map(|(i, w)| (w.who.load(SeqCst), (i as u64) << 32 | w.nth.load(SeqCst) as u64)).collect() }
/// If everything waits: how many of them for midair.
#[cfg(target_os = "linux")] fn still(root: u32, w: &World, but: &HashSet<u32>) -> Option<u32> { SIGHT.with_borrow_mut(|s| { if s.len() > 2 && !s.contains_key(&root) { s.clear(); } let s = s.entry(root).or_insert_with(|| Sight { root, ..Sight::default() });
    if s.at_work(w, but) { return None; } let same = |a: &[(u32, At)]| { let last = waits(w); a.iter().all(|x| if let At::Wait(k) = x.1 { last.get(&x.0) == Some(&k) } else { true }) };
    // Nobody had run since a moment at which nothing was on its way any more, until each was seen asleep: then nobody can have woken anybody in between, and
    // one look is enough.
    if but.is_empty() { let ran = s.ran(w); let asked = w.asking.load(SeqCst); if crate::raw::unheard(w) || on_its_way() { return None; } let a = s.look(w, but)?; if same(&a) && a.iter().all(|x| if let At::Run(k) = x.1 { ran.get(&x.0) == Some(&k) } else { true }) { return Some(asked); } }
    let a = s.look(w, but)?; let asked = w.asking.load(SeqCst); if crate::raw::unheard(w) || on_its_way() { return None; } let b = s.look(w, but)?; (a == b && same(&b)).then_some(asked) }) }
/// What the threads of a life had read and written when they were last found to do so, and when that was.
#[derive(Default)] pub struct Hands(HashMap<u32, (u64, usize)>);
/// Whether everybody waits who has to do with anybody else. Who goes on may only work something out for itself, and has not dealt with anything since
/// before the last thing came in: a compiler or a cleaner in the background. The one in front did not wait for those either.
#[cfg(target_os = "linux")] pub fn nearly(root: u32, w: &World, known: &mut Hands, now: usize) -> bool {
    if crate::raw::serves(w) { return false; } let mut but = HashSet::new(); for p in tree(root) { let Ok(d) = std::fs::read_dir(format!("/proc/{p}/task")) else { continue }; for t in d.flatten() {
        let Some(n) = t.file_name().to_str().and_then(|n| n.parse().ok()) else { continue }; let Ok(s) = std::fs::read_to_string(t.path().join("stat")) else { return false }; let runs = s.rfind(')').and_then(|i| s.as_bytes().get(i + 2)).is_none_or(|c| matches!(c, b'R' | b'D')); if !runs && known.0.contains_key(&n) { continue; }
        let Some(io) = std::fs::read_to_string(t.path().join("io")).ok().and_then(|s| { let mut l = s.lines().filter(|l| l.starts_with("sysc")).filter_map(|l| l.split(' ').nth(1)?.parse::<u64>().ok()); Some(l.next()? + l.next()?) }) else { return false };
        let k = known.0.entry(n).or_insert((io, now)); if k.0 != io { *k = (io, now); } if !runs { continue; } if k.1 == now || w.handed(n) { return false; } but.insert(n);
    } }
    !but.is_empty() && still(root, w, &but) == Some(0)
}
#[cfg(not(target_os = "linux"))] pub fn nearly(_: u32, _: &World, _: &mut Hands, _: usize) -> bool { false }
/// What keeps a program from coming to rest, for whoever runs it.
#[cfg(target_os = "linux")] pub fn busy(root: u32, w: &World) -> String { let mut l = vec![]; for p in tree(root) { let Ok(d) = std::fs::read_dir(format!("/proc/{p}/task")) else { continue }; for t in d.flatten() { let get = |n: &str| std::fs::read_to_string(t.path().join(n)).unwrap_or_default().trim().to_string(); let s = get("stat"); let state = s.rfind(')').and_then(|i| s.get(i + 2..i + 3)).unwrap_or("?").to_string(); let n = t.file_name().to_string_lossy().parse().unwrap_or(0); let waits = w.waiting().iter().find(|x| x.end.load(SeqCst) != 0 && x.who.load(SeqCst) == n).map(|x| x.end.load(SeqCst)); if state != "S" || waits.is_some() { l.push(format!("{} ({n}) {state}{}", get("comm"), waits.map_or(String::new(), |e| format!(" until {:.3} s from now", (e - now() + w.lag.load(SeqCst)) as f64 / 1e9)))); } } } let k = l.len(); l.truncate(6); format!("{k} of its threads: {}; {} ask midair{}", l.join(", "), w.asking.load(SeqCst), if crate::raw::unheard(w) { ", something is still to be heard" } else { "" }) }
#[cfg(not(target_os = "linux"))] pub fn busy(_: u32, w: &World) -> String { format!("{} of its threads ask midair", w.asking.load(SeqCst)) }
/// What a thread has run so far: for how long, and how many times. Neither is enough: it can say that it waits while it still runs, which it has not to
/// give up its processor for.
#[cfg(target_os = "linux")] fn runs(t: &Thread, b: &mut [u8; 1024]) -> Option<u64> { if let Some(s) = t.runs.read(b) { let n: Vec<u64> = s.split_whitespace().filter_map(|x| x.parse().ok()).collect(); return Some(crate::mix(*n.first()?, *n.get(2)?)); } let s = std::fs::read_to_string(t.runs.0.with_file_name("status")).ok()?; Some(s.lines().filter(|l| l.contains("ctxt_switches")).filter_map(|l| l.split_whitespace().nth(1)?.parse::<u64>().ok()).sum()) }
/// Every thread that waits: which one it is, and either how long it has worked in all or which wait it is in. Nothing if one is at work.
#[cfg(target_os = "macos")] fn threads(root: u32, w: &World) -> Option<Vec<(u64, bool, u64)>> {
    let known: HashMap<u32, u64> = w.waiting().iter().enumerate().filter(|(_, w)| w.end.load(SeqCst) != 0).map(|(i, w)| (w.who.load(SeqCst), (i as u64) << 32 | w.nth.load(SeqCst) as u64)).collect(); let mut l = vec![];
    for p in tree(root) { let mut ids = [0u64; 4096]; let n = unsafe { proc_pidinfo(p as i32, 28, 0, ids.as_mut_ptr() as _, std::mem::size_of_val(&ids) as i32) }; for id in &ids[..n.max(0) as usize / 8] { let wait = known.get(&(*id as u32)); let mut tries = 0; loop {
        let mut t: proc_threadinfo = unsafe { std::mem::zeroed() }; let k = std::mem::size_of::<proc_threadinfo>() as i32; if unsafe { proc_pidinfo(p as i32, 15, *id, &mut t as *mut _ as _, k) } != k { break; }
        if matches!(t.pth_run_state, 1 | 4) { tries += 1; if wait.is_none() || tries > 9 { return None; } std::thread::yield_now(); continue; } l.push(match wait { Some(k) => (*id, true, *k), None => (*id, false, t.pth_user_time + t.pth_system_time) }); break; } } } Some(l) }
#[cfg(target_os = "macos")] fn still(root: u32, w: &World, _: &HashSet<u32>) -> Option<u32> { let why = |i: usize| { WHY[i].fetch_add(1, SeqCst); None::<u32> }; let Some(a) = threads(root, w) else { return why(0) }; let asked = w.asking.load(SeqCst); let left = unread(root); std::thread::sleep(std::time::Duration::from_micros(50)); let Some(b) = threads(root, w) else { return why(1) }; if a != b { return why(2); }
    // What has come and has not been taken yet: whoever it is for is about to wake up. If nobody takes it for a while, nobody wants it now.
    thread_local! { static LEFT: std::cell::RefCell<HashMap<u32, (Vec<(u32, i32, u32)>, std::time::Instant)>> = std::cell::RefCell::default(); }
    if left.is_empty() { return Some(asked); } LEFT.with_borrow_mut(|l| { if l.len() > 4 { l.clear(); } let k = l.entry(root).or_insert_with(|| (vec![], std::time::Instant::now())); if k.0 != left { *k = (left, std::time::Instant::now()); } k.1.elapsed() > std::time::Duration::from_millis(100) }).then_some(asked).or_else(|| why(3)) }
/// Why a program was not at rest yet, for whoever wants to know what takes long: somebody was at work, somebody was so a moment later, somebody had been in between, something lay there that nobody had taken.
pub static WHY: [std::sync::atomic::AtomicU32; 4] = [const { std::sync::atomic::AtomicU32::new(0) }; 4];
/// What lies in the program's sockets and pipes, and who waits to be let in: which process, which file, how much.
#[cfg(target_os = "macos")] fn unread(root: u32) -> Vec<(u32, i32, u32)> { let mut l = vec![]; for p in tree(root) { let mut one = [0u64; 1]; if unsafe { proc_pidinfo(p as i32, 28, 0, one.as_mut_ptr() as _, 8) } <= 0 { /* It has ended, and whoever started it does not know yet. */ l.push((p, -1, 1)); continue; } let mut fds = [proc_fdinfo { proc_fd: 0, proc_fdtype: 0 }; 1024]; let n = unsafe { proc_pidinfo(p as i32, PROC_PIDLISTFDS, 0, fds.as_mut_ptr() as _, std::mem::size_of_val(&fds) as i32) }.max(0) as usize / std::mem::size_of::<proc_fdinfo>(); for f in &fds[..n.min(1024)] {
    // From <sys/proc_info.h>: a file's own part takes 24 bytes and what `stat` knows 136. Of a socket, 194 is how many wait to be let in, and 208 how much there is to read.
    let kind = match f.proc_fdtype as c_int { PROX_FDTYPE_SOCKET => 3, PROX_FDTYPE_PIPE => 6, _ => continue }; let mut b = [0u8; 1024]; let k = unsafe { proc_pidfdinfo(p as i32, f.proc_fd, kind, b.as_mut_ptr() as _, 1024) }; let at = |i: usize| u32::from_ne_bytes(b[i..i + 4].try_into().unwrap()); let left = if kind == 6 && k >= 184 { at(24 + 88) } else if kind == 3 && k >= 300 { at(SOCKET_READ) + u16::from_ne_bytes(b[SOCKET_WAIT..SOCKET_WAIT + 2].try_into().unwrap()) as u32 } else { 0 }; if left != 0 { l.push((p, f.proc_fd, left)); } } } l }
#[cfg(target_os = "macos")] const SOCKET_WAIT: usize = 194; #[cfg(target_os = "macos")] const SOCKET_READ: usize = 208;

/// Tells when something happens in a directory: which one it is, what the thing in it is called, and whether the directory itself is gone. Without an
/// answer anything may have happened.
#[cfg(target_os = "linux")] pub struct Eyes { f: c_int, dirs: std::collections::HashMap<c_int, std::path::PathBuf> }
#[cfg(target_os = "linux")] impl Default for Eyes { fn default() -> Eyes { Eyes { f: unsafe { inotify_init1(IN_NONBLOCK | IN_CLOEXEC) }, dirs: Default::default() } } }
#[cfg(target_os = "linux")] impl Eyes {
    pub fn open(&mut self, d: &Path) -> bool { let Ok(c) = std::ffi::CString::new(std::os::unix::ffi::OsStrExt::as_bytes(d.as_os_str())) else { return false }; let w = unsafe { inotify_add_watch(self.f, c.as_ptr(), IN_CREATE | IN_MODIFY | IN_ATTRIB | IN_MOVED_TO | IN_MOVED_FROM | IN_DELETE | IN_DELETE_SELF | IN_MOVE_SELF | IN_ONLYDIR) }; if w >= 0 { self.dirs.insert(w, d.to_path_buf()); } w >= 0 }
    pub fn news(&mut self) -> Option<Vec<(std::path::PathBuf, std::ffi::OsString, bool)>> { let mut o = vec![]; let mut last = None; let mut all = true; loop { let mut b = [0u64; 2048]; let n = unsafe { read(self.f, b.as_mut_ptr() as _, 16384) }; if n <= 0 { break; } let b = unsafe { std::slice::from_raw_parts(b.as_ptr() as *const u8, n as usize) }; let mut i = 0; while i + 16 <= b.len() { let num = |k: usize| u32::from_ne_bytes(b[i + k..i + k + 4].try_into().unwrap()); let (w, m, n) = (num(0) as c_int, num(4), num(12) as usize); let name: Vec<u8> = b[i + 16..i + 16 + n].iter().copied().take_while(|c| *c != 0).collect(); i += 16 + n; if m & IN_Q_OVERFLOW != 0 { all = false; } let gone = m & (IN_DELETE_SELF | IN_MOVE_SELF | IN_IGNORED) != 0; let Some(d) = self.dirs.get(&w).cloned() else { continue }; if gone { if m & IN_MOVE_SELF != 0 { unsafe { inotify_rm_watch(self.f, w); } } self.dirs.remove(&w); } let k = (w, name, gone); if last.as_ref() == Some(&k) { continue; } o.push((d, std::os::unix::ffi::OsStringExt::from_vec(k.1.clone()), gone)); last = Some(k); } } all.then_some(o) }
    pub fn rest(&self, t: std::time::Duration) { let mut p = pollfd { fd: self.f, events: POLLIN, revents: 0 }; unsafe { poll(&mut p, 1, t.as_millis() as c_int); } }
}
#[cfg(not(target_os = "linux"))] #[derive(Default)] pub struct Eyes;
#[cfg(not(target_os = "linux"))] impl Eyes { pub fn open(&mut self, _: &Path) -> bool { false } pub fn news(&mut self) -> Option<Vec<(std::path::PathBuf, std::ffi::OsString, bool)>> { Some(vec![]) } pub fn rest(&self, t: std::time::Duration) { std::thread::sleep(t); } }

#[cfg(target_os = "linux")] unsafe fn errno_is(e: i32) { *__errno_location() = e; }
#[cfg(target_os = "macos")] unsafe fn errno_is(e: i32) { *__error() = e; }
/// What the system says about a signal that some program sent.
const SENT: [i32; 2] = if cfg!(target_os = "macos") { [0x10001, 0x10002] } else { [0, -1] };
/// Hands on what whoever runs midair wants the program to do.
pub fn signals(f: fn(i32, bool)) { static F: std::sync::OnceLock<fn(i32, bool)> = std::sync::OnceLock::new(); static P: std::sync::atomic::AtomicI32 = std::sync::atomic::AtomicI32::new(-1); F.set(f).ok(); extern "C" fn on(s: i32, i: *mut siginfo_t, _: *mut c_void) { let b = [s as u8 | if SENT.contains(&unsafe { (*i).si_code }) { 0 } else { 128 }]; unsafe { let e = std::io::Error::last_os_error().raw_os_error(); write(P.load(std::sync::atomic::Ordering::Relaxed), b.as_ptr() as _, 1); errno_is(e.unwrap_or(0)); } } let mut p = [0; 2]; unsafe { pipe(p.as_mut_ptr()); fcntl(p[0], F_SETFD, FD_CLOEXEC); fcntl(p[1], F_SETFD, FD_CLOEXEC); P.store(p[1], std::sync::atomic::Ordering::Relaxed); for s in [SIGINT, SIGTERM, SIGHUP, SIGQUIT, SIGWINCH, SIGUSR1, SIGUSR2, SIGTTIN, SIGTTOU, SIGCONT, SIGALRM, SIGURG, SIGIO] { let mut a: sigaction = std::mem::zeroed(); a.sa_sigaction = on as *const () as _; a.sa_flags = SA_SIGINFO | SA_RESTART; sigaction(s, &a, std::ptr::null_mut()); } signal(SIGPIPE, SIG_IGN); } std::thread::spawn(move || loop { let mut b = [0u8]; if unsafe { read(p[0], b.as_mut_ptr() as _, 1) } == 1 { F.get().unwrap()((b[0] & 127) as i32, b[0] > 127); } }); }
/// Whether whoever asked for something is only asking to stop.
pub fn ends(s: i32) -> bool { matches!(s, SIGINT | SIGTERM | SIGHUP | SIGQUIT) }
/// What a program prints goes through one of these. `Left` tells how much of it has not been heard yet.
pub trait Pipe: AsRawFd {} impl<T: AsRawFd> Pipe for T {}
pub struct Left(Option<std::os::fd::OwnedFd>);
impl Left { pub fn gone() -> Left { Left(None) } pub fn new(p: &impl Pipe) -> Left { let f = unsafe { fcntl(p.as_raw_fd(), F_DUPFD_CLOEXEC, 0) }; Left((f >= 0).then(|| unsafe { std::os::fd::OwnedFd::from_raw_fd(f) })) } pub fn none(&self) -> bool { let mut n = 0 as c_int; self.0.as_ref().is_none_or(|f| unsafe { ioctl(f.as_raw_fd(), FIONREAD as _, &mut n) } != 0 || n == 0) } }
/// Waits until there is something, and only then takes the hub and what there is: nobody has the hub while something is heard but not dealt with.
pub fn hear_pipe<R: io::Read + Pipe>(p: &mut R, b: &mut [u8]) -> (io::Result<usize>, std::sync::MutexGuard<'static, crate::Hub>) { let mut f = pollfd { fd: p.as_raw_fd(), events: POLLIN, revents: 0 }; while unsafe { poll(&mut f, 1, -1) } <= 0 {} let h = crate::hub(); (p.read(b), h) }
