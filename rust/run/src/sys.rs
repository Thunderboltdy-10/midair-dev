//! What every system has, but calls something else. Everything that midair needs from a system is in here.
use crate::{Peer, World};
use libc::*;
use std::io;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr, TcpListener, TcpStream};
use std::os::fd::{AsRawFd, FromRawFd};
use std::os::unix::process::{CommandExt, ExitStatusExt};
use std::path::Path;
use std::process::{Child, Command, ExitStatus};

pub fn now() -> i64 { let mut t: timespec = unsafe { std::mem::zeroed() }; unsafe { clock_gettime(CLOCK_REALTIME, &mut t) }; t.tv_sec * 1_000_000_000 + t.tv_nsec }
/// Something that nobody can guess.
pub fn secret() -> [u8; 32] { let mut b = [0u8; 32]; assert_eq!(unsafe { getentropy(b.as_mut_ptr() as _, 32) }, 0, "no chance on this system"); b }
/// The piece of memory that midair shares with one life of a program.
pub fn world(dir: &Path) -> io::Result<&'static World> { let f = std::fs::OpenOptions::new().read(true).write(true).create_new(true).open(dir.join("world"))?; let n = std::mem::size_of::<World>(); f.set_len(n as u64)?; let p = unsafe { mmap(std::ptr::null_mut(), n, PROT_READ | PROT_WRITE, MAP_SHARED, f.as_raw_fd(), 0) }; if p == MAP_FAILED { return Err(io::Error::last_os_error()); } Ok(unsafe { &*(p as *const World) }) }
pub fn forget(w: &'static World) { unsafe { munmap(w as *const _ as _, std::mem::size_of::<World>()); } }
#[cfg(target_os = "macos")] const LET_IN: &str = "DYLD_INSERT_LIBRARIES"; #[cfg(not(target_os = "macos"))] const LET_IN: &str = "LD_PRELOAD";
/// Has a program start with `outside` between it and the system, in a group of its own.
pub fn begin(c: &mut Command, outside: &Path) -> io::Result<Child> { let mut l = outside.as_os_str().to_owned(); if let Some(x) = std::env::var_os(LET_IN).filter(|x| !x.is_empty()) { l.push(":"); l.push(x); } c.env(LET_IN, l).process_group(0).spawn() }
pub fn code(s: ExitStatus) -> i32 { s.code().unwrap_or_else(|| 128 + s.signal().unwrap_or(0)) }

pub fn addr(p: &Peer) -> SocketAddr { SocketAddr::new(if p.family == 4 { IpAddr::V4(Ipv4Addr::new(p.addr[0], p.addr[1], p.addr[2], p.addr[3])) } else { IpAddr::V6(Ipv6Addr::from(p.addr)) }, p.port) }
pub fn peer(a: &SocketAddr) -> Peer { let mut addr = [0; 16]; match a.ip() { IpAddr::V4(x) => addr[..4].copy_from_slice(&x.octets()), IpAddr::V6(x) => addr = x.octets() } Peer { family: if a.is_ipv4() { 4 } else { 6 }, port: a.port(), addr } }
fn raw(a: &SocketAddr) -> (sockaddr_storage, socklen_t) { let mut s: sockaddr_storage = unsafe { std::mem::zeroed() }; let n = match a { SocketAddr::V4(x) => { let t = unsafe { &mut *(&mut s as *mut _ as *mut sockaddr_in) }; t.sin_family = AF_INET as _; t.sin_port = x.port().to_be(); t.sin_addr.s_addr = u32::from_ne_bytes(x.ip().octets()); std::mem::size_of::<sockaddr_in>() } SocketAddr::V6(x) => { let t = unsafe { &mut *(&mut s as *mut _ as *mut sockaddr_in6) }; t.sin6_family = AF_INET6 as _; t.sin6_port = x.port().to_be(); t.sin6_addr.s6_addr = x.ip().octets(); std::mem::size_of::<sockaddr_in6>() } }; (s, n as _) }
fn open(a: &SocketAddr) -> io::Result<c_int> { let s = unsafe { socket(if a.is_ipv4() { AF_INET } else { AF_INET6 }, SOCK_STREAM, 0) }; if s < 0 { return Err(io::Error::last_os_error()); } unsafe { fcntl(s, F_SETFD, FD_CLOEXEC); } Ok(s) }
fn option(s: c_int, l: c_int, o: c_int, v: c_int) { unsafe { setsockopt(s, l, o, &v as *const _ as _, 4); } }
/// Takes a port for a program.
pub fn hold(a: &SocketAddr, only: bool) -> io::Result<TcpListener> { let s = open(a)?; let l = unsafe { TcpListener::from_raw_fd(s) }; option(s, SOL_SOCKET, SO_REUSEADDR, 1); if a.is_ipv6() { option(s, IPPROTO_IPV6, IPV6_V6ONLY, only as _); } let (b, n) = raw(a); if unsafe { bind(s, &b as *const _ as _, n) } != 0 || unsafe { listen(s, 1024) } != 0 { return Err(io::Error::last_os_error()); } Ok(l) }
/// Whether nobody has this port.
pub fn free(a: &SocketAddr) -> bool { let Ok(s) = open(a) else { return false }; let (b, n) = raw(a); let r = unsafe { bind(s, &b as *const _ as _, n) } == 0; unsafe { close(s); } r }
/// Connects to a program. `from` is told the port this comes from before the program can see it.
pub fn dial(to: &SocketAddr, from: impl FnOnce(u16)) -> io::Result<TcpStream> { let s = open(to)?; let t = unsafe { TcpStream::from_raw_fd(s) }; let near = if to.is_ipv4() { SocketAddr::new(Ipv4Addr::LOCALHOST.into(), 0) } else { SocketAddr::new(Ipv6Addr::LOCALHOST.into(), 0) }; let (b, n) = raw(&near); if unsafe { bind(s, &b as *const _ as _, n) } != 0 { return Err(io::Error::last_os_error()); } from(t.local_addr()?.port()); let (b, n) = raw(to); if unsafe { connect(s, &b as *const _ as _, n) } != 0 { return Err(io::Error::last_os_error()); } t.set_nodelay(true)?; Ok(t) }

/// All processes that came from this one, itself included.
pub fn tree(root: u32) -> Vec<u32> { let mut l = vec![root]; let mut i = 0; while i < l.len() { kids(l[i], &mut l); i += 1; } l }
#[cfg(target_os = "linux")] fn kids(p: u32, l: &mut Vec<u32>) { let Ok(d) = std::fs::read_dir(format!("/proc/{p}/task")) else { return }; for t in d.flatten() { if let Ok(s) = std::fs::read_to_string(t.path().join("children")) { l.extend(s.split_whitespace().filter_map(|x| x.parse::<u32>().ok())); } } }
#[cfg(target_os = "macos")] fn kids(p: u32, l: &mut Vec<u32>) { extern "C" { fn proc_listchildpids(p: i32, b: *mut i32, n: i32) -> i32; } let mut b = [0i32; 256]; let n = unsafe { proc_listchildpids(p as i32, b.as_mut_ptr(), 1024) }; l.extend(b[..n.clamp(0, 256) as usize].iter().map(|x| *x as u32)); }
pub fn kill_all(root: u32) { let l = tree(root); unsafe { kill(-(root as i32), SIGKILL); for p in l { kill(p as i32, SIGKILL); } } }
pub fn signal_to(root: u32, s: i32) { unsafe { kill(-(root as i32), s); } }
/// Whether nothing in this program is doing anything: everything in it waits. The second number tells whether something did since the last time.
#[cfg(target_os = "linux")] pub fn quiet(root: u32) -> bool { for p in tree(root) { let Ok(d) = std::fs::read_dir(format!("/proc/{p}/task")) else { continue }; for t in d.flatten() { if let Ok(s) = std::fs::read_to_string(t.path().join("stat")) { if let Some(i) = s.rfind(')') { if matches!(s.as_bytes().get(i + 2), Some(b'R' | b'D')) { return false; } } } } } true }
#[cfg(target_os = "macos")] pub fn quiet(root: u32) -> bool { extern "C" { fn proc_pidinfo(p: i32, f: i32, a: u64, b: *mut u8, n: i32) -> i32; } tree(root).iter().all(|p| { let mut b = [0u8; 96]; let n = unsafe { proc_pidinfo(*p as i32, 4, 0, b.as_mut_ptr(), 96) }; n < 96 || i32::from_ne_bytes(b[88..92].try_into().unwrap()) == 0 }) }

/// Hands on what whoever runs midair wants the program to do.
pub fn signals(f: fn(i32)) { static F: std::sync::OnceLock<fn(i32)> = std::sync::OnceLock::new(); static P: std::sync::atomic::AtomicI32 = std::sync::atomic::AtomicI32::new(-1); F.set(f).ok(); extern "C" fn on(s: i32) { let b = [s as u8]; unsafe { write(P.load(std::sync::atomic::Ordering::Relaxed), b.as_ptr() as _, 1); } } let mut p = [0; 2]; unsafe { pipe(p.as_mut_ptr()); fcntl(p[0], F_SETFD, FD_CLOEXEC); fcntl(p[1], F_SETFD, FD_CLOEXEC); P.store(p[1], std::sync::atomic::Ordering::Relaxed); for s in [SIGINT, SIGTERM, SIGHUP, SIGQUIT, SIGWINCH, SIGUSR1, SIGUSR2] { signal(s, on as *const () as _); } signal(SIGPIPE, SIG_IGN); } std::thread::spawn(move || loop { let mut b = [0u8]; if unsafe { read(p[0], b.as_mut_ptr() as _, 1) } == 1 { F.get().unwrap()(b[0] as i32); } }); }
/// Whether whoever asked for something is only asking to stop.
pub fn ends(s: i32) -> bool { matches!(s, SIGINT | SIGTERM | SIGHUP | SIGQUIT) }
