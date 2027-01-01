//! What every system has, but Windows calls something else.
use crate::{block, Peer, World};
use std::collections::{HashMap, HashSet};
use std::ffi::c_void;
use std::io;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr, TcpListener, TcpStream};
use std::os::windows::io::{AsRawHandle, AsRawSocket, FromRawHandle, FromRawSocket, OwnedHandle};
use std::os::windows::{ffi::OsStringExt, process::ExitStatusExt};
use std::path::{Path, PathBuf};
use std::process::{ChildStderr, ChildStdin, ChildStdout, Command, ExitStatus};
use std::sync::atomic::Ordering::SeqCst;

type H = *mut c_void;
include!("../../outside/src/inject.rs"); include!("../../outside/src/ticks.rs"); use std::sync::atomic::{AtomicU32, AtomicU64, Ordering::Relaxed}; include!("address.rs"); #[allow(dead_code)] mod long { include!("../../outside/src/length.rs"); } use long::length;
#[link(name = "kernel32")] extern "system" {
    fn CreatePipe(r: *mut H, w: *mut H, a: H, n: u32) -> i32; fn SetHandleInformation(h: H, m: u32, f: u32) -> i32; fn InitializeProcThreadAttributeList(l: H, n: u32, f: u32, s: *mut usize) -> i32; fn UpdateProcThreadAttribute(l: H, f: u32, a: usize, v: *const c_void, n: usize, o: H, r: H) -> i32; fn GetExitCodeProcess(p: H, c: *mut u32) -> i32; fn FindFirstFileW(n: *const u16, d: *mut u32) -> H; fn FindClose(h: H) -> i32; fn TerminateProcess(p: H, c: u32) -> i32;
   
    fn GetSystemTimePreciseAsFileTime(t: *mut i64); fn CreateFileMappingW(f: H, a: H, g: u32, hi: u32, lo: u32, n: *const u16) -> H; fn MapViewOfFile(m: H, a: u32, hi: u32, lo: u32, n: usize) -> H; fn UnmapViewOfFile(p: *const c_void) -> i32; fn CreateNamedPipeW(n: *const u16, o: u32, m: u32, k: u32, a: u32, b: u32, t: u32, s: H) -> H; fn ConnectNamedPipe(p: H, o: H) -> i32; fn FlushFileBuffers(p: H) -> i32;
    fn CreateJobObjectW(a: H, n: *const u16) -> H; fn AssignProcessToJobObject(j: H, p: H) -> i32; fn SetInformationJobObject(j: H, c: u32, i: *const c_void, n: u32) -> i32; fn QueryInformationJobObject(j: H, c: u32, i: H, n: u32, r: *mut u32) -> i32; fn TerminateJobObject(j: H, c: u32) -> i32; fn SetConsoleCtrlHandler(f: extern "system" fn(u32) -> i32, on: i32) -> i32; fn GetCurrentProcessId() -> u32; fn GetVolumePathNameW(p: *const u16, b: *mut u16, n: u32) -> i32;
}
#[link(name = "bcryptprimitives", kind = "raw-dylib")] extern "system" { fn ProcessPrng(p: *mut u8, n: usize) -> i32; }
#[link(name = "ntdll", kind = "raw-dylib")] extern "system" { fn NtResumeProcess(p: H) -> i32; fn NtQuerySystemInformation(c: u32, b: *mut c_void, n: u32, r: *mut u32) -> i32; fn NtGetNextThread(p: H, t: H, a: u32, k: u32, f: u32, n: *mut H) -> i32; fn NtQueryInformationThread(t: H, c: u32, b: *mut c_void, n: u32, r: *mut u32) -> i32; fn NtSetTimerResolution(n: u32, on: u8, was: *mut u32) -> i32; }
#[link(name = "ws2_32")] extern "system" { fn WSASocketW(f: i32, t: i32, p: i32, i: H, g: u32, o: u32) -> usize; fn WSAIoctl(s: usize, k: u32, i: *const c_void, n: u32, o: *mut c_void, m: u32, got: *mut u32, w: *mut c_void, f: *mut c_void) -> i32; fn bind(s: usize, a: *const u8, n: i32) -> i32; fn listen(s: usize, n: i32) -> i32; fn connect(s: usize, a: *const u8, n: i32) -> i32; fn setsockopt(s: usize, l: i32, o: i32, v: *const u8, n: i32) -> i32; fn select(n: i32, r: *mut c_void, w: *mut c_void, e: *mut c_void, t: *const [i32; 2]) -> i32; fn recv(s: usize, b: *mut u8, n: i32, f: i32) -> i32; }

pub const REFUSED: i32 = 10061; pub const DENIED: i32 = 10013; pub const IN_USE: i32 = 10048; pub const OUTSIDE: &str = "midair_outside.dll";
pub fn now() -> i64 { let mut t = 0; unsafe { GetSystemTimePreciseAsFileTime(&mut t) }; (t - 116_444_736_000_000_000) * 100 }
pub fn secret() -> [u8; 32] { let mut b = [0u8; 32]; unsafe { ProcessPrng(b.as_mut_ptr(), 32) }; b }
/// The piece of memory that midair shares with one life of a program. It is there until nobody in midair looks at it any more.
pub struct Ground(*const World, /** What it got from chance, its clock, and what the one before got. */ [*const c_void; 3]); impl Ground { pub fn books(&self) -> crate::Books { crate::Books { own: self.1[0] as _, old: self.1[2] as _ } } fn ticks(&self) -> Option<&Ticks> { unsafe { (self.1[1] as *const Ticks).as_ref() } } } unsafe impl Send for Ground {} unsafe impl Sync for Ground {}
impl std::ops::Deref for Ground { type Target = World; fn deref(&self) -> &World { unsafe { &*self.0 } } }
impl Drop for Ground { fn drop(&mut self) { unsafe { UnmapViewOfFile(self.0 as _); for b in self.1 { if !b.is_null() { UnmapViewOfFile(b); } } } } }
pub type Shared = std::sync::Arc<Ground>;
fn map(p: &Path, n: usize, new: bool) -> io::Result<*const c_void> { let f = std::fs::OpenOptions::new().read(true).write(true).create_new(new).open(p)?; if new { f.set_len(n as u64)?; } unsafe { let m = CreateFileMappingW(f.as_raw_handle(), std::ptr::null_mut(), 4, 0, 0, std::ptr::null()); if m.is_null() { return Err(io::Error::last_os_error()); } let p = MapViewOfFile(m, 6, 0, 0, n); let e = io::Error::last_os_error(); CloseHandle(m); if p.is_null() { Err(e) } else { Ok(p) } } }
pub fn world(dir: &Path, old: Option<&Path>) -> io::Result<Shared> { if let Some(o) = old { let _ = std::fs::hard_link(o.join("asked"), dir.join("before")); } let w = map(&dir.join("world"), std::mem::size_of::<World>(), true)?; Ok(std::sync::Arc::new(Ground(w as _, [map(&dir.join("asked"), std::mem::size_of::<crate::Book>(), true).unwrap_or(std::ptr::null()), map(&dir.join("ticks"), 1 << 16, true).inspect(|t| unsafe { (*(*t as *const Ticks)).fill() }).unwrap_or(std::ptr::null()), old.and_then(|_| map(&dir.join("before"), std::mem::size_of::<crate::Book>(), false).ok()).unwrap_or(std::ptr::null())]))) }

/// Has whoever reads the clock past everybody see it as it is for this life.
pub fn show_clock(w: &Ground) { if let Some(t) = w.ticks() { if t.count.load(SeqCst) != 0 { unsafe { t.show(w.lag.load(SeqCst)); } } } }
/// From now on the system's clock is this life's, and it reads that one again.
pub fn own_clock(w: &Ground) { let Some(t) = w.ticks() else { return }; show_clock(w); for (p, at) in t.places.iter().take(t.count.load(SeqCst) as usize) { unsafe { let h = OpenProcess(0x28, 0, p.load(SeqCst)); if h.is_null() { continue; } WriteProcessMemory(h, at.load(SeqCst) as _, &0xfeu8 as *const u8 as _, 1, std::ptr::null_mut()); CloseHandle(h); } } }
/// Everything that one life started is in one place, so that all of it can be found and ended, also if midair itself is gone all of a sudden.
static JOBS: std::sync::Mutex<Vec<(u32, usize)>> = std::sync::Mutex::new(vec![]);
fn job(root: u32) -> Option<H> { JOBS.lock().unwrap().iter().find(|j| j.0 == root).map(|j| j.1 as H) }
/// Which file a program's name stands for.
pub fn find(name: &std::ffi::OsStr) -> Option<PathBuf> { let n = Path::new(name); let kinds = [".exe", ".com", ".cmd", ".bat"]; let with = |p: PathBuf| -> Option<PathBuf> { if p.extension().is_some() && p.is_file() { return Some(p); } kinds.iter().map(|k| { let mut q = p.clone().into_os_string(); q.push(k); PathBuf::from(q) }).find(|q| q.is_file()) }; if n.components().count() > 1 { return with(n.into()); } if let Some(p) = with(std::env::current_dir().ok()?.join(n)) { return Some(p); } std::env::split_paths(&std::env::var_os("PATH")?).find_map(|d| with(d.join(n))) }
/// The first process of a life.
pub struct Child { pub stdin: Option<ChildStdin>, pub stdout: Option<ChildStdout>, pub stderr: Option<ChildStderr>, process: OwnedHandle, id: u32 }
impl Child { pub fn id(&self) -> u32 { self.id } pub fn wait(&mut self) -> io::Result<ExitStatus> { let h = self.process.as_raw_handle(); let mut c = 0; unsafe { WaitForSingleObject(h, u32::MAX); GetExitCodeProcess(h, &mut c); } Ok(ExitStatus::from_raw(c)) } }
/// Writes a command the way that programs take it apart again.
fn line(program: &std::ffi::OsStr, args: &[&std::ffi::OsStr]) -> Vec<u16> { let mut o: Vec<u16> = vec![]; for (i, a) in std::iter::once(&program).chain(args).enumerate() { if i > 0 { o.push(32); } let w = wide(a); let w = &w[..w.len() - 1]; let q = i == 0 || w.is_empty() || w.iter().any(|c| matches!(c, 32 | 9)); if q { o.push(34); } let mut n = 0; for c in w { if *c == 92 { n += 1; } else { if *c == 34 { o.extend(std::iter::repeat_n(92, n + 1)); } n = 0; } o.push(*c); } if q { o.extend(std::iter::repeat_n(92, n)); o.push(34); } } o }
pub fn begin(c: &mut Command, outside: &Path, dir: &Path) -> io::Result<Child> {
    let p = find(c.get_program()).ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "program not found"))?; let args: Vec<&std::ffi::OsStr> = c.get_args().collect(); let mut l = line(p.as_os_str(), &args); let mut run = p.clone();
    // These are for the command line itself to read.
    if p.extension().is_some_and(|e| e.eq_ignore_ascii_case("cmd") || e.eq_ignore_ascii_case("bat")) { run = std::env::var_os("COMSPEC").map_or(PathBuf::from(r"C:\Windows\System32\cmd.exe"), PathBuf::from); let mut k: Vec<u16> = "cmd.exe /d /s /c \"".encode_utf16().collect(); k.append(&mut l); k.push(34); l = k; } l.push(0);
    let mut env: std::collections::BTreeMap<String, (std::ffi::OsString, std::ffi::OsString)> = std::env::vars_os().map(|(k, v)| (k.to_string_lossy().to_uppercase(), (k, v))).collect(); for (k, v) in c.get_envs() { let n = k.to_string_lossy().to_uppercase(); match v { Some(v) => { env.insert(n, (k.into(), v.into())); } None => { env.remove(&n); } } } let mut e: Vec<u16> = vec![]; for (_, (mut k, v)) in env { k.push("="); k.push(v); e.extend(wide(&k)); } e.push(0);
    unsafe { let pipe = |theirs: usize| -> io::Result<[H; 2]> { let mut h = [std::ptr::null_mut(); 2]; if CreatePipe(&mut h[0], &mut h[1], std::ptr::null_mut(), 1 << 16) == 0 || SetHandleInformation(h[theirs], 1, 1) == 0 { return Err(io::Error::last_os_error()); } Ok(h) }; let (i, o, r) = (pipe(0)?, pipe(1)?, pipe(1)?);
        // Where the program's things lie in memory is not left to chance: some make chance from it.
        let theirs = [i[0], o[1], r[1]]; let mut size = 0; InitializeProcThreadAttributeList(std::ptr::null_mut(), 2, 0, &mut size); let mut list = vec![0u64; size / 8 + 1]; let at = list.as_mut_ptr() as H; InitializeProcThreadAttributeList(at, 2, 0, &mut size); let steady = 2u64 << 16 | 2 << 20; UpdateProcThreadAttribute(at, 0, 0x20002, theirs.as_ptr() as _, 24, std::ptr::null_mut(), std::ptr::null_mut()); UpdateProcThreadAttribute(at, 0, 0x20007, &steady as *const _ as _, 8, std::ptr::null_mut(), std::ptr::null_mut());
        let mut s = [0u64; 14]; s[0] = 112; (s.as_mut_ptr() as *mut u8).add(60).cast::<u32>().write(0x100); for (k, h) in theirs.iter().enumerate() { s[10 + k] = *h as u64; } s[13] = at as u64; let mut n = [0usize; 3]; let l0 = l.clone(); let mut make = |n: &mut [usize; 3]| { l.copy_from_slice(&l0); CreateProcessW(wide(run.as_os_str()).as_ptr(), l.as_mut_ptr(), std::ptr::null_mut(), std::ptr::null_mut(), 1, 4 | 0x400 | 0x8_0000, e.as_ptr() as _, std::ptr::null(), s.as_ptr() as _, n.as_mut_ptr() as _) }; let mut ok = make(&mut n);
        // The first time that the system sees a program it has a part of its own look at it, from within. No other beginning is like that one, so it does not count.
        if ok != 0 && looked_at(n[0] as H) { TerminateProcess(n[0] as H, 0); CloseHandle(n[0] as H); CloseHandle(n[1] as H); ok = make(&mut n); } let wrong = io::Error::last_os_error(); for h in theirs { CloseHandle(h); } if ok == 0 { for h in [i[1], o[0], r[0]] { CloseHandle(h); } return Err(wrong); }
        let (h, id) = (n[0] as H, n[2] as u32); CloseHandle(n[1] as H); let own = |h: H| OwnedHandle::from_raw_handle(h); let j = CreateJobObjectW(std::ptr::null_mut(), std::ptr::null()); let mut k = [0u64; 18]; k[2] = 0x2000; SetInformationJobObject(j, 9, k.as_ptr() as _, 144); AssignProcessToJobObject(j, h); JOBS.lock().unwrap().push((id, j as usize)); if !inject(h, &wide(outside.as_os_str()), secret_of(&crate::me().seed)) { crate::say("midair cannot get into this program"); } loosen(&p, dir); NtResumeProcess(h);
        Ok(Child { stdin: Some(own(i[1]).into()), stdout: Some(own(o[0]).into()), stderr: Some(own(r[0]).into()), process: own(h), id }) } }
/// Nobody may write to a program that runs, or to a part of one, so a new version of it could not be put in its place. But it may be given another name: it goes
/// out of the way, and a copy takes its place.
fn loosen(p: &Path, dir: &Path) { static N: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0); let Ok(p) = std::path::absolute(p) else { return }; let p = path(p); if !std::env::current_dir().is_ok_and(|d| p.starts_with(path(d))) || !same_disk(&p, dir) || p.starts_with(dir) { return; } let mut b = [0u8; 2]; if std::fs::File::open(&p).and_then(|mut f| std::io::Read::read_exact(&mut f, &mut b)).is_err() || &b != b"MZ" { return; }
    let n = N.fetch_add(1, SeqCst); let (to, copy) = (dir.join(format!("loose-{n}")), dir.join(format!("copy-{n}"))); LOOSE.lock().unwrap().push((path(dir.into()).join(format!("loose-{n}")), p.clone())); let done = std::fs::copy(&p, &copy).and_then(|_| std::fs::rename(&p, &to)).and_then(|_| std::fs::rename(&copy, &p).inspect_err(|_| { let _ = std::fs::rename(&to, &p); })); if crate::me().verbose { crate::say(&format!("out of the way: {} as {n}: {done:?}", p.display())); } }
static LOOSE: std::sync::Mutex<Vec<(PathBuf, PathBuf)>> = std::sync::Mutex::new(vec![]);
/// A part of the program has just been taken into memory.
pub fn mapped(p: &str, dir: &Path) { loosen(Path::new(p), dir); }
/// What something that went out of the way is called.
pub fn loose(p: &Path) -> Option<PathBuf> { LOOSE.lock().unwrap().iter().find(|l| l.0 == p).map(|l| l.1.clone()) }
/// Whether somebody listens there. That the address is taken says little: it is as long as anything is left of an old connection.
pub fn listens(a: &SocketAddr) -> bool {
    #[link(name = "iphlpapi")] extern "system" { fn GetExtendedTcpTable(t: *mut c_void, n: *mut u32, order: i32, family: u32, class: u32, z: u32) -> u32; }
    let (family, row, at) = if a.is_ipv4() { (2, 6, 2) } else { (23, 14, 5) }; let mut n = 1u32 << 14; let mut b = vec![]; loop { b.resize(n as usize / 4 + 1, 0u32); match unsafe { GetExtendedTcpTable(b.as_mut_ptr() as _, &mut n, 0, family, 3, 0) } { 0 => break, 122 => n += 1 << 12, _ => return !free(a) } }
    b[1..].chunks_exact(row).take(b[0] as usize).any(|r| (r[at] as u16).swap_bytes() == a.port())
}
/// Whether something is still on its way to the other side.
pub fn underway(s: &TcpStream) -> bool { travels(s).is_some_and(|t| t.1 != 0) }
/// How much has left in all, and how much of it has not arrived.
fn travels(s: &TcpStream) -> Option<(u64, u64)> { let (mut i, mut n) = ([0u64; 32], 0u32); let v = 0u32; let r = unsafe { WSAIoctl(s.as_raw_socket() as usize, 0xd800_0027, &v as *const _ as _, 4, i.as_mut_ptr() as _, 256, &mut n, std::ptr::null_mut(), std::ptr::null_mut()) }; /* What was sent to somebody who is gone never arrives. */ (r == 0 && n >= 56 && matches!(i[0] as u32, 4..=9)).then_some((i[6], i[3] >> 32)) }
/// Sends something on its way, which here may begin a little later.
pub fn hand(s: &TcpStream, b: &[u8]) -> bool { use std::io::Write; let was = travels(s); if crate::desk::slow(|| (&*s).write_all(b)).is_err() { return false; } if let Some((was, _)) = was { let t = std::time::Instant::now(); while travels(s).is_some_and(|t| t.0 < was + b.len() as u64) && t.elapsed() < std::time::Duration::from_millis(5) { std::hint::spin_loop(); } } true }
pub fn code(s: ExitStatus) -> i32 { s.code().unwrap_or(1) }
pub fn over() -> u32 { #[link(name = "ntdll", kind = "raw-dylib")] extern "system" { fn NtQueryInformationProcess(p: H, c: u32, b: *mut c_void, n: u32, r: *mut u32) -> i32; } let mut b = [0usize; 6]; if unsafe { NtQueryInformationProcess(-1isize as H, 0, b.as_mut_ptr() as _, 48, std::ptr::null_mut()) } < 0 { return unsafe { GetCurrentProcessId() }; } b[5] as u32 }
pub fn stranger(_: &Voice) -> Option<u32> { None } pub fn give_to(_: &Path, _: u32) {} pub fn same_owner(_: &std::fs::Metadata, _: &Path) {}
pub fn there(p: u32) -> bool { unsafe { let h = OpenProcess(0x10_0000, 0, p); if h.is_null() { return false; } let r = WaitForSingleObject(h, 0) != 0; CloseHandle(h); r } }
pub fn forget(_: &str, _: &str) {}
pub fn shared(_: &Path, outside: PathBuf) -> PathBuf { outside }
pub fn same_disk(a: &Path, b: &Path) -> bool { let d = |p: &Path| { let mut b = [0u16; 300]; let p = std::path::absolute(p).ok()?; (unsafe { GetVolumePathNameW(wide(p.as_os_str()).as_ptr(), b.as_mut_ptr(), 300) } != 0).then_some(b) }; d(a).is_some() && d(a) == d(b) }
/// The one way in which a path is written: the same file can be called by a short name, in capitals or not.
pub fn path(p: PathBuf) -> PathBuf { static KNOWN: std::sync::Mutex<Option<HashMap<PathBuf, PathBuf>>> = std::sync::Mutex::new(None); let whole = |d: &Path| -> PathBuf { let mut k = KNOWN.lock().unwrap(); let k = k.get_or_insert_default(); if let Some(q) = k.get(d) { return q.clone(); } let mut o = PathBuf::new(); let mut all = true; for c in d.components() { let q = o.join(c); if matches!(c, std::path::Component::Normal(_)) { match name(&q) { Some(n) => o.push(n), None => { all = false; o = q; } } } else { o = q; } } if all { k.insert(d.into(), o.clone()); } o }; let (Some(d), Some(n)) = (p.parent(), p.file_name()) else { return p }; let q = whole(d).join(n); match name(&q) { Some(n) => q.with_file_name(n), None => q } }
/// What something is called in its directory.
fn name(p: &Path) -> Option<std::ffi::OsString> { let mut b = [0u32; 160]; unsafe { let h = FindFirstFileW(wide(p.as_os_str()).as_ptr(), b.as_mut_ptr()); if h as isize == -1 { return None; } FindClose(h); let n = std::slice::from_raw_parts((b.as_ptr() as *const u16).add(22), 260); Some(std::ffi::OsString::from_wide(&n[..n.iter().position(|c| *c == 0).unwrap_or(260)])) } }
/// The files that what midair and the program say goes to, if it goes to files.
pub fn said_to() -> Vec<PathBuf> { #[link(name = "kernel32")] extern "system" { fn GetFinalPathNameByHandleW(h: H, b: *mut u16, n: u32, f: u32) -> u32; fn GetStdHandle(n: u32) -> H; fn GetFileType(h: H) -> u32; }
    [-11i32, -12].into_iter().filter_map(|k| unsafe { let h = GetStdHandle(k as u32); if GetFileType(h) != 1 { return None; } let mut b = [0u16; 2048]; let n = GetFinalPathNameByHandleW(h, b.as_mut_ptr(), 2048, 0) as usize; if n == 0 || n >= 2048 { return None; } let p = String::from_utf16_lossy(&b[..n]); Some(path(PathBuf::from(p.strip_prefix(r"\\?\").unwrap_or(&p)))) }).collect() }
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
/// Goes into a program that is for the same processor as this midair, for a midair that is for another one.
pub fn into(a: &[String]) -> i32 { let (Some(Ok(p)), Some(Ok(secret))) = (a.first().map(|a| a.parse::<u32>()), a.get(1).map(|a| a.parse::<u32>())) else { return 2 }; let Ok(f) = std::env::current_exe() else { return 3 }; unsafe { let h = OpenProcess(0x1f_ffff, 0, p); if h.is_null() || kind(h) != kind(GetCurrentProcess()) { return 4; } !inject(h, &wide(f.with_file_name(OUTSIDE).as_os_str()), secret) as i32 } }
/// Waits a moment. The system here wakes nobody sooner than after half a millisecond, so anything shorter is not left to it.
pub fn pause(d: std::time::Duration) { if d.as_micros() >= 600 { return std::thread::sleep(d); } let t = std::time::Instant::now(); while t.elapsed() < d { std::thread::yield_now(); } }
pub fn naps() { let mut o = 0; unsafe { NtSetTimerResolution(5000, 1, &mut o); } }
/// Nobody tells this here yet, so each connection is listened to by itself.
pub struct Lines; impl Lines { pub fn new() -> Option<Lines> { None } pub fn add(&self, _: &TcpStream, _: u64) {} pub fn gone(&self, _: &TcpStream) {} pub fn ready(&self) -> Vec<u64> { vec![] } }
pub fn many_files() {}
pub fn nobody() -> TcpStream { unsafe { TcpStream::from_raw_socket(WSASocketW(2, 1, 6, std::ptr::null_mut(), 0, 0x81) as _) } }
/// Connects to a program. `from` is told the port this comes from before the program can see it.
pub fn dial(to: &SocketAddr, from: impl Fn(u16)) -> io::Result<std::sync::Arc<TcpStream>> {
    use std::sync::{atomic::{AtomicU32, Ordering::SeqCst}, Arc, Mutex, Weak}; static HELD: Mutex<std::collections::BTreeMap<u16, Weak<TcpStream>>> = Mutex::new(std::collections::BTreeMap::new()); static NEXT: AtomicU32 = AtomicU32::new(0);
    let one = |ip: std::net::IpAddr, port: u16| -> io::Result<Arc<TcpStream>> { let l = open(to)?; let s = l.as_raw_socket() as usize; let (b, n) = raw(&SocketAddr::new(ip, port)); if unsafe { bind(s, b.as_ptr(), n) } != 0 { return Err(io::Error::last_os_error()); } let port = l.local_addr()?.port(); from(port); let (b, n) = raw(to); if unsafe { connect(s, b.as_ptr(), n) } != 0 { return Err(io::Error::last_os_error()); } let t = Arc::new(unsafe { TcpStream::from_raw_socket(std::os::windows::io::IntoRawSocket::into_raw_socket(l)) }); at_once(&t); HELD.lock().unwrap().insert(port, Arc::downgrade(&t)); Ok(t) };
    let taken = |e: &io::Error| matches!(e.raw_os_error(), Some(10013 | 10048 | 10049 | 10055)); match one(if to.is_ipv4() { Ipv4Addr::LOCALHOST.into() } else { Ipv6Addr::LOCALHOST.into() }, 0) { Err(e) if taken(&e) => {} r => return r }
    // For minutes the system gives nobody a port on which a connection was. But this computer has many more addresses of its own, and each of them has all ports.
    for _ in 0..20_000 { let n = NEXT.fetch_add(1, SeqCst); let p = 10240 + (n.wrapping_mul(7919) % 55296) as u16; if HELD.lock().unwrap().get(&p).is_some_and(|t| t.strong_count() > 0) { continue; } match one(if to.is_ipv4() { Ipv4Addr::new(127, 0, 1, (n / 16384 % 254 + 1) as u8).into() } else { Ipv6Addr::LOCALHOST.into() }, p) { Err(e) if taken(&e) => {} r => return r } } Err(io::Error::from_raw_os_error(10055))
}
fn ready(s: usize, t: Option<[i32; 2]>) -> bool { let mut r = [0u64; 65]; r[0] = 1; r[1] = s as u64; unsafe { select(0, r.as_mut_ptr() as _, std::ptr::null_mut(), std::ptr::null_mut(), t.as_ref().map_or(std::ptr::null(), |t| t)) != 0 } }
/// Nothing can be sent here in a way that surely does not wait.
pub fn put(_: &TcpStream, _: &[u8]) -> usize { 0 }
#[link(name = "kernel32")] extern "system" { fn CreateIoCompletionPort(f: H, p: H, k: usize, n: u32) -> H; fn GetQueuedCompletionStatus(p: H, n: *mut u32, k: *mut usize, o: *mut *mut [u64; 4], t: u32) -> i32; fn PostQueuedCompletionStatus(p: H, n: u32, k: usize, o: *mut [u64; 4]) -> i32; }
#[link(name = "ws2_32")] extern "system" { fn WSARecv(s: usize, b: *const [usize; 2], n: u32, got: *mut u32, flags: *mut u32, o: *mut [u64; 4], f: H) -> i32; }
/// Rings once for whoever there is something to hear from, and not again until it is asked to.
pub struct Bell(H); unsafe impl Send for Bell {} unsafe impl Sync for Bell {}
impl Bell {
    pub fn new() -> Option<Bell> { let p = unsafe { CreateIoCompletionPort(-1isize as H, std::ptr::null_mut(), 0, 0) }; (!p.is_null()).then(|| Bell(p)) }
    pub fn add(&self, s: &TcpStream, id: u64) { unsafe { CreateIoCompletionPort(s.as_raw_socket() as usize as H, self.0, id as usize, 0); } self.again(s, id); }
    /// To ask for nothing at all is answered as soon as there is something, or nothing will come any more.
    pub fn again(&self, s: &TcpStream, id: u64) { let (o, mut flags) = (Box::into_raw(Box::new([0u64; 4])), 0u32); let none = [0usize; 2]; if unsafe { WSARecv(s.as_raw_socket() as usize, &none, 1, std::ptr::null_mut(), &mut flags, o, std::ptr::null_mut()) } != 0 && io::Error::last_os_error().raw_os_error() != Some(997) { unsafe { PostQueuedCompletionStatus(self.0, 0, id as usize, o); } } }
    pub fn gone(&self, _: &TcpStream) {}
    pub fn next(&self) -> u64 { loop { let (mut n, mut k, mut o) = (0u32, 0usize, std::ptr::null_mut()); unsafe { GetQueuedCompletionStatus(self.0, &mut n, &mut k, &mut o, u32::MAX); } if !o.is_null() { drop(unsafe { Box::from_raw(o) }); return k as u64; } } }
}
/// Reads what is there now. Nothing if there is nothing yet; none at all if the other side is done.
pub fn take(s: &TcpStream, b: &mut [u8]) -> Option<usize> { let s = s.as_raw_socket() as usize; if !ready(s, Some([0, 0])) { return None; } let n = unsafe { recv(s, b.as_mut_ptr(), b.len() as i32, 0) }; Some(n.max(0) as usize) }
pub fn door(to: &str, _: &Path) -> io::Result<(TcpListener, String)> { let near: SocketAddr = if to.starts_with('4') { (Ipv4Addr::LOCALHOST, 0).into() } else { (Ipv6Addr::LOCALHOST, 0).into() }; let l = TcpListener::bind(near)?; let p = l.local_addr()?.port(); Ok((l, p.to_string())) }
/// The system lets the other side wait for word that something has arrived, in case there is something to say to it as well. A life would have to wait for that, too.
fn at_once(s: &TcpStream) { let _ = s.set_nodelay(true); let (v, mut n) = (1u32, 0u32); unsafe { WSAIoctl(s.as_raw_socket() as usize, 0x9800_0017, &v as *const _ as _, 4, std::ptr::null_mut(), 0, &mut n, std::ptr::null_mut(), std::ptr::null_mut()); } }
pub fn come(door: TcpListener) -> io::Result<std::sync::Arc<TcpStream>> { if !ready(door.as_raw_socket() as usize, Some([10, 0])) { return Err(io::ErrorKind::TimedOut.into()); } let (s, _) = door.accept()?; at_once(&s); Ok(std::sync::Arc::new(s)) }
/// Whether somebody is there on this very computer. The system asks three times over two seconds even if it is told that nobody is, unless told not to: 0xfe.
fn near(to: &SocketAddr) -> io::Result<TcpStream> { let l = open(to)?; let s = l.as_raw_socket() as usize; let (v, mut n) = ([300u16, 0xfe], 0); let (b, k) = raw(to); unsafe { WSAIoctl(s, 0x9800_0011, v.as_ptr() as _, 4, std::ptr::null_mut(), 0, &mut n, std::ptr::null_mut(), std::ptr::null_mut()); if connect(s, b.as_ptr(), k) != 0 { return Err(io::Error::last_os_error()); } } Ok(unsafe { TcpStream::from_raw_socket(std::os::windows::io::IntoRawSocket::into_raw_socket(l)) }) }
pub fn reach(to: &str) -> io::Result<std::sync::Arc<TcpStream>> { let to = addr(&peer_of(to).ok_or(io::ErrorKind::InvalidInput)?); let s = if to.ip().is_loopback() { near(&to)? } else { TcpStream::connect(to)? }; at_once(&s); Ok(std::sync::Arc::new(s)) }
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
#[derive(Clone, Copy, PartialEq, Debug)] enum At { Work(u32), /** How often it ran, and what it waits for. */ Run(u32, u32), Wait(u64) }
/// Whoever waits inside of the system waits for the system: for a disk, or for a part of a program to be there. That it is something else can only be told by how long it takes.
fn stuck(id: u32, ran: u32) -> bool { thread_local! { static L: std::cell::RefCell<HashMap<u32, (u32, std::time::Instant)>> = std::cell::RefCell::default(); } L.with_borrow_mut(|l| { if l.len() > 4096 { l.clear(); } let t = std::time::Instant::now(); let e = l.entry(id).or_insert((ran, t)); if e.0 != ran { *e = (ran, t); } e.1.elapsed() > std::time::Duration::from_secs(2) }) }
/// What the system says of one thread: whether it runs, how often it has run and what it waits for.
fn state_of(w: &World, waits: &HashMap<u32, u64>, (id, ran, state, why): (u32, u32, u32, u32)) -> (u32, At) { (id, /* Whoever was woken and only waits for a processor is at work, even if its wait still stands there. */ if let (5, Some(k)) = (state, waits.get(&id)) { At::Wait(*k) } else if state != 5 || matches!(why, 1..=3 | 8..=10 | 17..=20 | 22..=36) || matches!(why, 0 | 7) && !w.outside.iter().any(|o| o.load(SeqCst) == id) && !stuck(id, ran) { At::Work(why) } else { At::Run(ran, why) }) }
/// The threads of these programs alone, one after the other, which is much less work for the system than telling of everybody. Nothing if it does not work
/// here, or if somebody waits who is not among them.
fn look_near(pids: &HashSet<u32>, w: &World, waits: &HashMap<u32, u64>) -> Option<Vec<(u32, At)>> { let mut o = vec![]; let mut seen = 0; for p in pids { unsafe { let h = OpenProcess(0x400, 0, *p); if h.is_null() { return None; } let mut t: H = std::ptr::null_mut(); let good = loop { let mut next = std::ptr::null_mut(); let r = NtGetNextThread(h, t, 0x40, 0, 0, &mut next); if !t.is_null() { CloseHandle(t); } if r == 0x8000_001Au32 as i32 { break true; } if r != 0 { break false; } t = next;
        let mut b = [0u64; 10]; if NtQueryInformationThread(t, 40, b.as_mut_ptr() as _, 80, std::ptr::null_mut()) != 0 { let mut c = 0u32; /* It may just have ended. */ if NtQueryInformationThread(t, 20, &mut c as *mut _ as _, 4, std::ptr::null_mut()) == 0 && c != 0 { continue; } CloseHandle(t); break false; } let b = std::slice::from_raw_parts(b.as_ptr() as *const u32, 20); if b[17] == 4 { continue; } if waits.contains_key(&b[12]) { seen += 1; } o.push(state_of(w, waits, (b[12], b[16], b[17], b[18]))); }; CloseHandle(h); if !good { return None; } } } (seen == waits.len()).then_some(o) }
fn look(root: u32, w: &World) -> Option<Vec<(u32, At)>> { thread_local! { static B: std::cell::RefCell<Vec<u64>> = std::cell::RefCell::new(vec![0; 1 << 16]); } let pids: HashSet<u32> = tree(root).into_iter().collect(); let waits: HashMap<u32, u64> = w.waiting().iter().enumerate().filter(|(_, w)| w.end.load(SeqCst) != 0).map(|(i, w)| (w.who.load(SeqCst), (i as u64) << 32 | w.nth.load(SeqCst) as u64)).collect();
    if let Some(o) = look_near(&pids, w, &waits) { return Some(o); }
    B.with_borrow_mut(|b| { loop { let mut n = 0; let r = unsafe { NtQuerySystemInformation(5, b.as_mut_ptr() as _, (b.len() * 8) as u32, &mut n) }; if r == 0 { break; } if r != 0xC000_0004u32 as i32 { return None; } let k = b.len() * 2; b.resize(k, 0); } let b: &[u8] = unsafe { std::slice::from_raw_parts(b.as_ptr() as _, b.len() * 8) }; let n = |i: usize| u32::from_le_bytes(b[i..i + 4].try_into().unwrap()); let (mut at, mut o, mut there) = (0, vec![], HashSet::new());
        loop { let ours = pids.contains(&n(at + 80)); for k in 0..n(at + 4) as usize { let t = at + 256 + 80 * k; let (id, ran, state, why) = (n(t + 48), n(t + 64), n(t + 68), n(t + 72)); if waits.contains_key(&id) { there.insert(id); } if ours { o.push(state_of(w, &waits, (id, ran, state, why))); } } if n(at) == 0 { break; } at += n(at) as usize; }
        // Whoever ended while waiting left its wait behind.
        for (who, k) in waits.iter().filter(|(who, _)| !there.contains(who)) { let s = &w.waits[(k >> 32) as usize]; if s.nth.load(SeqCst) == *k as u32 { s.end.store(0, SeqCst); let _ = s.who.compare_exchange(*who, 0, SeqCst, SeqCst); } } Some(o) }) }
pub fn quiet(root: u32, w: &World) -> bool { rest(root, w) == Some(0) }
/// Looks twice, as elsewhere: whoever waits both times and has not run in between waited all along.
pub fn rest(root: u32, w: &World) -> Option<u32> { for g in &w.going { let p = g.load(SeqCst); if p != 0 { unsafe { let h = OpenProcess(0x10_0000, 0, p); if h.is_null() || WaitForSingleObject(h, 0) == 0 { g.store(0, SeqCst); } if !h.is_null() { CloseHandle(h); } } return None; } } let a = look(root, w)?; if a.iter().any(|x| matches!(x.1, At::Work(_))) { return None; } let asked = w.asking.load(SeqCst); let b = look(root, w)?; (a == b && b.iter().all(|x| if let At::Wait(k) = x.1 { let s = &w.waits[(k >> 32) as usize]; s.end.load(SeqCst) != 0 && s.nth.load(SeqCst) == k as u32 } else { true })).then_some(asked) }
#[derive(Default)] pub struct Hands;
pub fn nearly(_: u32, _: &World, _: &mut Hands, _: usize) -> bool { false }
pub fn busy(root: u32, w: &World) -> String { let l = look(root, w).unwrap_or_default(); let k: Vec<String> = l.iter().map(|x| format!("{x:?}")).collect(); format!("{} of its {} threads: {}; {} ask midair", k.len(), l.len(), k.join(", "), w.asking.load(SeqCst)) }
#[derive(Default)] pub struct Eyes;
impl Eyes { pub fn open(&mut self, _: &Path) -> bool { false } pub fn news(&mut self) -> Option<Vec<(PathBuf, std::ffi::OsString, bool)>> { Some(vec![]) } pub fn rest(&self, t: std::time::Duration) { std::thread::sleep(t); } }
/// What a program prints goes through one of these. Nobody can look into one here while somebody else reads from it, so it is not known what is left in it.
pub trait Pipe {} impl<T> Pipe for T {} pub struct Left; impl Left { pub fn gone() -> Left { Left } pub fn new<T>(_: &T) -> Left { Left } pub fn none(&self) -> bool { true } }
pub fn hear_pipe<R: io::Read>(p: &mut R, b: &mut [u8]) -> (io::Result<usize>, std::sync::MutexGuard<'static, crate::Hub>) { let r = p.read(b); (r, crate::hub()) }
pub static WHY: [std::sync::atomic::AtomicU32; 4] = [const { std::sync::atomic::AtomicU32::new(0) }; 4];
