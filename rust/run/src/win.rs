//! What every system has, but Windows calls something else.
use crate::{Peer, World};
use std::collections::{HashMap, HashSet};
use std::ffi::c_void;
use std::io;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr, TcpListener, TcpStream};
use std::os::windows::io::{AsRawHandle, AsRawSocket, FromRawHandle, FromRawSocket};
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, ExitStatus};
use std::sync::atomic::Ordering::SeqCst;

type H = *mut c_void;
include!("../../outside/src/inject.rs"); include!("address.rs");
#[link(name = "kernel32")] extern "system" {
    fn GetSystemTimePreciseAsFileTime(t: *mut i64); fn CreateFileMappingW(f: H, a: H, g: u32, hi: u32, lo: u32, n: *const u16) -> H; fn MapViewOfFile(m: H, a: u32, hi: u32, lo: u32, n: usize) -> H; fn UnmapViewOfFile(p: *const c_void) -> i32; fn CreateNamedPipeW(n: *const u16, o: u32, m: u32, k: u32, a: u32, b: u32, t: u32, s: H) -> H; fn ConnectNamedPipe(p: H, o: H) -> i32; fn FlushFileBuffers(p: H) -> i32;
    fn CreateJobObjectW(a: H, n: *const u16) -> H; fn AssignProcessToJobObject(j: H, p: H) -> i32; fn SetInformationJobObject(j: H, c: u32, i: *const c_void, n: u32) -> i32; fn QueryInformationJobObject(j: H, c: u32, i: H, n: u32, r: *mut u32) -> i32; fn TerminateJobObject(j: H, c: u32) -> i32; fn SetConsoleCtrlHandler(f: extern "system" fn(u32) -> i32, on: i32) -> i32; fn GetCurrentProcessId() -> u32; fn GetVolumePathNameW(p: *const u16, b: *mut u16, n: u32) -> i32;
}
#[link(name = "bcryptprimitives", kind = "raw-dylib")] extern "system" { fn ProcessPrng(p: *mut u8, n: usize) -> i32; }
#[link(name = "ntdll", kind = "raw-dylib")] extern "system" { fn NtResumeProcess(p: H) -> i32; fn NtQuerySystemInformation(c: u32, b: *mut c_void, n: u32, r: *mut u32) -> i32; fn NtSetTimerResolution(n: u32, on: u8, was: *mut u32) -> i32; }
#[link(name = "ws2_32")] extern "system" { fn WSASocketW(f: i32, t: i32, p: i32, i: H, g: u32, o: u32) -> usize; fn bind(s: usize, a: *const u8, n: i32) -> i32; fn listen(s: usize, n: i32) -> i32; fn connect(s: usize, a: *const u8, n: i32) -> i32; fn setsockopt(s: usize, l: i32, o: i32, v: *const u8, n: i32) -> i32; fn select(n: i32, r: *mut c_void, w: *mut c_void, e: *mut c_void, t: *const [i32; 2]) -> i32; fn recv(s: usize, b: *mut u8, n: i32, f: i32) -> i32; }

pub const REFUSED: i32 = 10061; pub const DENIED: i32 = 10013; pub const IN_USE: i32 = 10048; pub const OUTSIDE: &str = "midair_outside.dll";
pub fn now() -> i64 { let mut t = 0; unsafe { GetSystemTimePreciseAsFileTime(&mut t) }; (t - 116_444_736_000_000_000) * 100 }
pub fn secret() -> [u8; 32] { let mut b = [0u8; 32]; unsafe { ProcessPrng(b.as_mut_ptr(), 32) }; b }
/// The piece of memory that midair shares with one life of a program. It is there until nobody in midair looks at it any more.
pub struct Ground(*const World, [*const c_void; 2]); unsafe impl Send for Ground {} unsafe impl Sync for Ground {}
impl std::ops::Deref for Ground { type Target = World; fn deref(&self) -> &World { unsafe { &*self.0 } } }
impl Drop for Ground { fn drop(&mut self) { unsafe { UnmapViewOfFile(self.0 as _); for b in self.1 { if !b.is_null() { UnmapViewOfFile(b); } } } } }
pub type Shared = std::sync::Arc<Ground>;
fn map(p: &Path, n: usize) -> io::Result<*const c_void> { let f = std::fs::OpenOptions::new().read(true).write(true).create_new(true).open(p)?; f.set_len(n as u64)?; unsafe { let m = CreateFileMappingW(f.as_raw_handle(), std::ptr::null_mut(), 4, 0, 0, std::ptr::null()); if m.is_null() { return Err(io::Error::last_os_error()); } let p = MapViewOfFile(m, 6, 0, 0, n); let e = io::Error::last_os_error(); CloseHandle(m); if p.is_null() { Err(e) } else { Ok(p) } } }
pub fn world(dir: &Path, old: Option<&Path>) -> io::Result<Shared> { if let Some(o) = old { let _ = std::fs::hard_link(o.join("asked"), dir.join("before")); } let w = map(&dir.join("world"), std::mem::size_of::<World>())?; Ok(std::sync::Arc::new(Ground(w as _, [map(&dir.join("asked"), std::mem::size_of::<crate::Book>()).unwrap_or(std::ptr::null()), std::ptr::null()]))) }

/// Everything that one life started is in one place, so that all of it can be found and ended, also if midair itself is gone all of a sudden.
static JOBS: std::sync::Mutex<Vec<(u32, usize)>> = std::sync::Mutex::new(vec![]);
fn job(root: u32) -> Option<H> { JOBS.lock().unwrap().iter().find(|j| j.0 == root).map(|j| j.1 as H) }
/// Which file a program's name stands for.
pub fn find(name: &std::ffi::OsStr) -> Option<PathBuf> { let n = Path::new(name); let kinds = [".exe", ".com", ".cmd", ".bat"]; let with = |p: PathBuf| -> Option<PathBuf> { if p.extension().is_some() && p.is_file() { return Some(p); } kinds.iter().map(|k| { let mut q = p.clone().into_os_string(); q.push(k); PathBuf::from(q) }).find(|q| q.is_file()) }; if n.components().count() > 1 { return with(n.into()); } std::env::split_paths(&std::env::var_os("PATH")?).find_map(|d| with(d.join(n))) }
pub fn begin(c: &mut Command, outside: &Path) -> io::Result<Child> { if let Some(p) = find(c.get_program()) { let mut d = Command::new(p); d.args(c.get_args()).stdin(std::process::Stdio::piped()).stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::piped()); for (k, v) in c.get_envs() { if let Some(v) = v { d.env(k, v); } } *c = d; }
    let child = c.creation_flags(4).spawn()?; let h = child.as_raw_handle(); unsafe { let j = CreateJobObjectW(std::ptr::null_mut(), std::ptr::null()); let mut i = [0u64; 18]; i[2] = 0x2000; SetInformationJobObject(j, 9, i.as_ptr() as _, 144); AssignProcessToJobObject(j, h); JOBS.lock().unwrap().push((child.id(), j as usize)); if !inject(h, &wide(outside.as_os_str())) { crate::say("midair cannot get into this program"); } NtResumeProcess(h); } Ok(child) }
pub fn code(s: ExitStatus) -> i32 { s.code().unwrap_or(1) }
pub fn over() -> u32 { unsafe { GetCurrentProcessId() } }
pub fn same_disk(a: &Path, b: &Path) -> bool { let d = |p: &Path| { let mut b = [0u16; 300]; let p = std::path::absolute(p).ok()?; (unsafe { GetVolumePathNameW(wide(p.as_os_str()).as_ptr(), b.as_mut_ptr(), 300) } != 0).then_some(b) }; d(a).is_some() && d(a) == d(b) }
pub fn path_bytes(p: &Path) -> std::borrow::Cow<'_, [u8]> { p.to_string_lossy().replace('\\', "/").to_lowercase().into_bytes().into() }
pub fn for_all(d: &Path) -> bool { static T: std::sync::OnceLock<PathBuf> = std::sync::OnceLock::new(); d == T.get_or_init(|| { let t = std::env::temp_dir(); PathBuf::from(t.to_string_lossy().trim_end_matches('\\')) }) }
pub fn link(to: &Path, at: &Path) -> io::Result<()> { if to.is_dir() { std::os::windows::fs::symlink_dir(to, at) } else { std::os::windows::fs::symlink_file(to, at) } }
pub fn private_dir(d: &Path) -> io::Result<()> { std::fs::create_dir(d) }

/// Where the program's processes reach midair.
pub struct Voice(std::fs::File); impl io::Write for &Voice { fn write(&mut self, b: &[u8]) -> io::Result<usize> { (&self.0).write(b) } fn flush(&mut self) -> io::Result<()> { Ok(()) } }
/// Whoever hangs up first takes along what has not been read yet.
impl Drop for Voice { fn drop(&mut self) { unsafe { FlushFileBuffers(self.0.as_raw_handle()); } } }
pub struct Ear(Vec<u16>);
impl Ear { pub fn new(dir: &Path) -> io::Result<Ear> { Ok(Ear(wide(format!(r"\\.\pipe\{}", dir.file_name().unwrap_or_default().to_string_lossy()).as_ref()))) }
    pub fn each(self, f: fn(Voice)) { let n = std::sync::Arc::new(self.0); let one = move |n: std::sync::Arc<Vec<u16>>| loop { let p = unsafe { CreateNamedPipeW(n.as_ptr(), 3, 0, 255, 1 << 16, 1 << 16, 0, std::ptr::null_mut()) }; if p as isize == -1 { std::thread::sleep(std::time::Duration::from_millis(5)); continue; } unsafe { ConnectNamedPipe(p, std::ptr::null_mut()); } let v = Voice(unsafe { std::fs::File::from_raw_handle(p) }); std::thread::spawn(move || f(v)); }; for _ in 0..7 { let n = n.clone(); std::thread::spawn(move || one(n)); } one(n) } }
pub fn hear(s: &Voice) -> Option<(String, Option<()>)> { let mut o = vec![]; loop { let mut b = [0u8; 4096]; let n = io::Read::read(&mut &s.0, &mut b).ok()?; if n == 0 { return None; } o.extend_from_slice(&b[..n]); if o.last() == Some(&b'\n') { o.pop(); return Some((String::from_utf8(o).ok()?, None)); } } }

fn raw(a: &SocketAddr) -> ([u8; 28], i32) { let mut b = [0u8; 28]; b[2..4].copy_from_slice(&a.port().to_be_bytes()); match a { SocketAddr::V4(x) => { b[0] = 2; b[4..8].copy_from_slice(&x.ip().octets()); (b, 16) } SocketAddr::V6(x) => { b[0] = 23; b[8..24].copy_from_slice(&x.ip().octets()); (b, 28) } } }
fn open(a: &SocketAddr) -> io::Result<TcpListener> { let _ = std::net::UdpSocket::bind("127.0.0.1:0"); let s = unsafe { WSASocketW(if a.is_ipv4() { 2 } else { 23 }, 1, 6, std::ptr::null_mut(), 0, 0x81) }; if s as isize == -1 { return Err(io::Error::last_os_error()); } Ok(unsafe { TcpListener::from_raw_socket(s as _) }) }
fn set(s: usize, l: i32, o: i32, v: i32) { unsafe { setsockopt(s, l, o, &v as *const _ as _, 4); } }
/// Takes a port for a program.
pub fn hold(a: &SocketAddr, only: bool) -> io::Result<TcpListener> { let l = open(a)?; let s = l.as_raw_socket() as usize; set(s, 0xffff, !4, 1); if a.is_ipv6() { set(s, 41, 27, only as _); } let (b, n) = raw(a); if unsafe { bind(s, b.as_ptr(), n) } != 0 || unsafe { listen(s, 1024) } != 0 { return Err(io::Error::last_os_error()); } Ok(l) }
/// Whether nobody has this port.
pub fn free(a: &SocketAddr) -> bool { let Ok(l) = open(a) else { return false }; let s = l.as_raw_socket() as usize; set(s, 0xffff, !4, 1); let (b, n) = raw(a); unsafe { bind(s, b.as_ptr(), n) == 0 } }
/// Has short naps end when they should.
pub fn naps() { let mut o = 0; unsafe { NtSetTimerResolution(5000, 1, &mut o); } }
/// Connects to a program. `from` is told the port this comes from before the program can see it.
pub fn dial(to: &SocketAddr, from: impl FnOnce(u16)) -> io::Result<TcpStream> { let l = open(to)?; let s = l.as_raw_socket() as usize; let near = if to.is_ipv4() { SocketAddr::new(Ipv4Addr::LOCALHOST.into(), 0) } else { SocketAddr::new(Ipv6Addr::LOCALHOST.into(), 0) }; let (b, n) = raw(&near); if unsafe { bind(s, b.as_ptr(), n) } != 0 { return Err(io::Error::last_os_error()); } from(l.local_addr()?.port()); let (b, n) = raw(to); if unsafe { connect(s, b.as_ptr(), n) } != 0 { return Err(io::Error::last_os_error()); } std::mem::forget(l); let t = unsafe { TcpStream::from_raw_socket(s as _) }; t.set_nodelay(true)?; Ok(t) }
fn ready(s: usize, t: Option<[i32; 2]>) -> bool { let mut r = [0u64; 65]; r[0] = 1; r[1] = s as u64; unsafe { select(0, r.as_mut_ptr() as _, std::ptr::null_mut(), std::ptr::null_mut(), t.as_ref().map_or(std::ptr::null(), |t| t)) != 0 } }
pub fn wait_for(s: &TcpStream) { ready(s.as_raw_socket() as usize, None); }
/// Reads what is there now. Nothing if there is nothing yet; none at all if the other side is done.
pub fn take(s: &TcpStream, b: &mut [u8]) -> Option<usize> { let s = s.as_raw_socket() as usize; if !ready(s, Some([0, 0])) { return None; } let n = unsafe { recv(s, b.as_mut_ptr(), b.len() as i32, 0) }; Some(n.max(0) as usize) }
pub fn door(to: &str, _: &Path) -> io::Result<(TcpListener, String)> { let near: SocketAddr = if to.starts_with('4') { (Ipv4Addr::LOCALHOST, 0).into() } else { (Ipv6Addr::LOCALHOST, 0).into() }; let l = TcpListener::bind(near)?; let p = l.local_addr()?.port(); Ok((l, p.to_string())) }
pub fn come(door: TcpListener) -> io::Result<std::sync::Arc<TcpStream>> { if !ready(door.as_raw_socket() as usize, Some([10, 0])) { return Err(io::ErrorKind::TimedOut.into()); } let (s, _) = door.accept()?; let _ = s.set_nodelay(true); Ok(std::sync::Arc::new(s)) }
pub fn reach(to: &str) -> io::Result<std::sync::Arc<TcpStream>> { let s = TcpStream::connect(addr(&peer_of(to).ok_or(io::ErrorKind::InvalidInput)?))?; let _ = s.set_nodelay(true); Ok(std::sync::Arc::new(s)) }
pub fn reset(s: &TcpStream) { let l = [1u16, 0]; unsafe { setsockopt(s.as_raw_socket() as usize, 0xffff, 0x80, l.as_ptr() as _, 4); } let _ = s.shutdown(std::net::Shutdown::Both); }

pub fn tree(root: u32) -> Vec<u32> { let mut b = [0u64; 1025]; if job(root).is_some_and(|j| unsafe { QueryInformationJobObject(j, 3, b.as_mut_ptr() as _, 8200, std::ptr::null_mut()) } != 0) { let n = (b[0] >> 32) as usize; return b[1..].iter().take(n).map(|x| *x as u32).collect(); } vec![root] }
pub fn guard(_: &Path) {}
pub fn guarded(_: u32, _: bool) {}
pub fn ended(_: &Child) {}
pub fn clear(dir: &Path) { for d in String::from_utf8_lossy(&std::fs::read(dir.join("elsewhere")).unwrap_or_default()).split('\n').filter(|d| !d.is_empty()) { if Path::new(d).file_name().is_some_and(|n| n.to_string_lossy().starts_with(".midair-")) { let _ = std::fs::remove_dir_all(d); } } for _ in 0..50 { if std::fs::remove_dir_all(dir).is_ok() || !dir.exists() { break; } std::thread::sleep(std::time::Duration::from_millis(10)); } }
pub fn kill_all(root: u32) { if let Some(j) = job(root) { unsafe { TerminateJobObject(j, 137); } /* What they had open is theirs until they are gone. */ for _ in 0..2000 { if tree(root).is_empty() { break; } std::thread::sleep(std::time::Duration::from_millis(1)); } } }
/// Whoever sits in front of the program and wants it to end reaches it directly.
pub fn signal_one(_: u32, _: i32) {} pub fn signal_to(_: u32, _: i32) {}
pub fn signals(f: fn(i32, bool)) { static F: std::sync::OnceLock<fn(i32, bool)> = std::sync::OnceLock::new(); F.set(f).ok(); extern "system" fn on(k: u32) -> i32 { F.get().unwrap()(if k == 0 { 2 } else { 15 }, true); if k > 1 { std::thread::sleep(std::time::Duration::from_secs(4)); } 1 } unsafe { SetConsoleCtrlHandler(on, 1); } }
pub fn ends(s: i32) -> bool { matches!(s, 2 | 15) }

/// What each thread of a life does: whether it waits, and how often it ran so far, or which of its waits for a time it is in.
#[derive(Clone, Copy, PartialEq, Debug)] enum At { Work(u32), Run(u32), Wait(u64) }
fn look(root: u32, w: &World) -> Option<Vec<(u32, At)>> { thread_local! { static B: std::cell::RefCell<Vec<u64>> = std::cell::RefCell::new(vec![0; 1 << 16]); } let pids: HashSet<u32> = tree(root).into_iter().collect(); let waits: HashMap<u32, u64> = w.waits.iter().enumerate().filter(|(_, w)| w.end.load(SeqCst) != 0).map(|(i, w)| (w.who.load(SeqCst), (i as u64) << 32 | w.nth.load(SeqCst) as u64)).collect();
    B.with_borrow_mut(|b| { loop { let mut n = 0; let r = unsafe { NtQuerySystemInformation(5, b.as_mut_ptr() as _, (b.len() * 8) as u32, &mut n) }; if r == 0 { break; } if r != 0xC000_0004u32 as i32 { return None; } let k = b.len() * 2; b.resize(k, 0); } let b: &[u8] = unsafe { std::slice::from_raw_parts(b.as_ptr() as _, b.len() * 8) }; let n = |i: usize| u32::from_le_bytes(b[i..i + 4].try_into().unwrap()); let (mut at, mut o) = (0, vec![]);
        loop { if pids.contains(&n(at + 80)) { for k in 0..n(at + 4) as usize { let t = at + 256 + 80 * k; let (id, ran, state, why) = (n(t + 48), n(t + 64), n(t + 68), n(t + 72)); o.push((id, if let Some(k) = waits.get(&id) { At::Wait(*k) } else if state != 5 || matches!(why, 1 | 2 | 8 | 9 | 17) { At::Work(why) } else { At::Run(ran) })); } } if n(at) == 0 { break; } at += n(at) as usize; } Some(o) }) }
pub fn quiet(root: u32, w: &World) -> bool { rest(root, w) == Some(0) }
/// Looks twice, as elsewhere: whoever waits both times and has not run in between waited all along.
pub fn rest(root: u32, w: &World) -> Option<u32> { let a = look(root, w)?; if a.iter().any(|x| matches!(x.1, At::Work(_))) { return None; } let asked = w.asking.load(SeqCst); let b = look(root, w)?; (a == b).then_some(asked) }
#[derive(Default)] pub struct Hands;
pub fn nearly(_: u32, _: &World, _: &mut Hands, _: usize) -> bool { false }
pub fn busy(root: u32, w: &World) -> String { let l = look(root, w).unwrap_or_default(); let k: Vec<String> = l.iter().filter(|x| matches!(x.1, At::Work(_))).map(|x| format!("{x:?}")).collect(); format!("{} of its {} threads: {}; {} ask midair", k.len(), l.len(), k.join(", "), w.asking.load(SeqCst)) }
#[derive(Default)] pub struct Eyes;
impl Eyes { pub fn open(&mut self, _: &Path) -> bool { false } pub fn news(&mut self) -> Option<Vec<(PathBuf, std::ffi::OsString, bool)>> { Some(vec![]) } pub fn rest(&self, t: std::time::Duration) { std::thread::sleep(t); } }
