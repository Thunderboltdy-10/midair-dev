//! Programs that talk to the system directly, without the library that every other program goes through: Go's, and others that carry everything
//! they need in themselves. Nothing can be put between such a program and the system from the inside. So the system itself hands their questions
//! to midair: the few that matter are answered here, by the same rules as in `outside`, and all others never come this way.
#![allow(non_upper_case_globals)]
use crate::{asked, sys, Peer, World};
use libc::*;
use std::collections::HashMap;
use std::ffi::{CStr, CString};
use std::io::Write;
use std::os::fd::{AsRawFd, FromRawFd, OwnedFd, RawFd};
use std::os::unix::ffi::OsStrExt;
use std::os::unix::fs::FileExt;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering::*};
use std::sync::{Arc, Mutex};
use std::time::Duration;

// ---- What the program may ask without midair

#[repr(C)] #[derive(Clone, Copy)] struct Ask { id: u64, pid: u32, flags: u32, nr: i32, arch: u32, at: u64, args: [u64; 6] }
#[repr(C)] struct Say { id: u64, val: i64, error: i32, flags: u32 }
#[repr(C)] struct Give { id: u64, flags: u32, srcfd: u32, newfd: u32, newfd_flags: u32 }
const RECV: c_ulong = 0xc050_2100; const SEND: c_ulong = 0xc018_2101; const VALID: c_ulong = 0x4008_2102; const ADDFD: c_ulong = 0x4018_2103;
/// When a question goes to midair: always, if it has something in this place, or if it waits, but not forever.
#[derive(Clone, Copy)] enum If { Always, Some(u32), Long(u32) }
fn questions(hidden: bool) -> Vec<(c_long, If)> {
    use If::*; let mut l = vec![(SYS_bind, Always), (SYS_listen, Always), (SYS_connect, Always), (SYS_getsockname, Always), (SYS_getpeername, Always), (SYS_accept, Always), (SYS_accept4, Always), (SYS_getrandom, Always), (SYS_openat, Always), (SYS_execve, Always), (SYS_unlinkat, Always), (SYS_renameat2, Always), (SYS_mkdirat, Always), (SYS_truncate, Always)];
    #[cfg(any(target_arch = "x86_64", target_arch = "aarch64"))] l.push((SYS_renameat, Always)); #[cfg(target_arch = "x86_64")] l.extend([(SYS_open, Always), (SYS_unlink, Always), (SYS_rename, Always), (SYS_mkdir, Always)]);
    if hidden { l.extend([(SYS_clock_gettime, Always), (SYS_gettimeofday, Always), (SYS_nanosleep, Always), (SYS_clock_nanosleep, Always), (SYS_futex, Some(3)), (SYS_epoll_pwait, Long(3)), (SYS_epoll_pwait2, Some(3)), (SYS_ppoll, Some(2)), (SYS_newfstatat, Always), (SYS_statx, Always), (SYS_faccessat, Always), (SYS_faccessat2, Always)]);
        #[cfg(target_arch = "x86_64")] l.extend([(SYS_time, Always), (SYS_epoll_wait, Long(3)), (SYS_poll, Long(2)), (SYS_stat, Always), (SYS_lstat, Always), (SYS_access, Always)]); } l
}
#[cfg(target_arch = "x86_64")] const ARCH: u32 = 0xc000_003e; #[cfg(target_arch = "aarch64")] const ARCH: u32 = 0xc000_00b7; #[cfg(target_arch = "riscv64")] const ARCH: u32 = 0xc000_00f3;
fn filter(hidden: bool) -> Vec<sock_filter> {
    let s = |code: u32, k: u32| sock_filter { code: code as u16, jt: 0, jf: 0, k }; let j = |code: u32, k: u32, jt: u8, jf: u8| sock_filter { code: (BPF_JMP | code | BPF_K) as u16, jt, jf, k }; let load = |at: u32| s(BPF_LD | BPF_W | BPF_ABS, at); let (yes, no) = (s(BPF_RET | BPF_K, 0x7fc0_0000), s(BPF_RET | BPF_K, 0x7fff_0000));
    let mut p = vec![load(4), j(BPF_JEQ, ARCH, 1, 0), no, load(0)]; for (nr, when) in questions(hidden) { match when { If::Always => p.extend([j(BPF_JEQ, nr as u32, 0, 1), yes]), If::Some(i) => p.extend([j(BPF_JEQ, nr as u32, 0, 6), load(16 + 8 * i), j(BPF_JEQ, 0, 0, 2), load(20 + 8 * i), j(BPF_JEQ, 0, 1, 0), yes, no]), If::Long(i) => p.extend([j(BPF_JEQ, nr as u32, 0, 5), load(16 + 8 * i), j(BPF_JEQ, 0, 2, 0), j(BPF_JGE, 1 << 31, 1, 0), yes, no]) } } p.push(no); p
}
/// Whether a program talks to the system by itself: it has no loader that could put something in between, or it asks the system with its own instructions.
/// Those show in one thing that the system's rules make every such place do: right after the question it is checked whether the answer is an error, which
/// are the numbers from -4095 to -1. (Bytes that only look like such an instruction lie everywhere in large programs.)
pub fn alone(p: &Path) -> bool {
    static KNOWN: Mutex<Option<HashMap<(u64, u64, i64, i64), bool>>> = Mutex::new(None); let Ok(f) = std::fs::File::open(p) else { return false }; let Ok(m) = f.metadata() else { return false }; let k = { use std::os::unix::fs::MetadataExt; (m.dev(), m.ino(), m.mtime(), m.mtime_nsec()) }; if let Some(r) = KNOWN.lock().unwrap().get_or_insert_default().get(&k) { return *r; }
    let mut h = [0u8; 64]; if !m.is_file() || f.read_exact_at(&mut h, 0).is_err() || h[..5] != *b"\x7fELF\x02" { return false; } let all = unsafe { mmap(std::ptr::null_mut(), m.len() as usize, PROT_READ, MAP_PRIVATE, f.as_raw_fd(), 0) }; if all == MAP_FAILED { return false; } let b = unsafe { std::slice::from_raw_parts(all as *const u8, m.len() as usize) }; let num = |at: usize, n: usize| b.get(at..at + n).map_or(0, |x| x.iter().rev().fold(0, |s, c| s << 8 | *c as usize));
    let (mut loader, mut own) = (false, false); for i in 0..num(56, 2) { let at = num(32, 8).saturating_add(i * num(54, 2)); match num(at, 4) { 3 => loader = true, 1 if num(at + 4, 4) & 1 != 0 => { let from = num(at + 8, 8); own |= b.get(from..from.saturating_add(num(at + 32, 8))).is_some_and(asks); } _ => {} } }
    unsafe { munmap(all, m.len() as usize) }; let r = !loader || own; KNOWN.lock().unwrap().get_or_insert_default().insert(k, r); r
}
#[cfg(target_arch = "x86_64")] fn asks(b: &[u8]) -> bool { let mut at = 0; while at + 2 < b.len() { let p = unsafe { memmem(b[at..].as_ptr() as _, b.len() - at, [0x0fu8, 5].as_ptr() as _, 2) }; if p.is_null() { return false; } at = p as usize - b.as_ptr() as usize + 2; let near = &b[at..(at + 24).min(b.len())]; if near.windows(4).any(|w| matches!(w[0], 0 | 1) && w[1..] == [0xf0, 0xff, 0xff]) { return true; } } false }
#[cfg(target_arch = "aarch64")] fn asks(b: &[u8]) -> bool { b.chunks_exact(4).any(|c| *c == [1, 0, 0, 0xd4]) }
#[cfg(target_arch = "riscv64")] fn asks(b: &[u8]) -> bool { b.chunks_exact(2).collect::<Vec<_>>().windows(2).any(|c| *c[0] == [0x73, 0] && *c[1] == [0, 0]) }
/// Where the system would find a program with this name.
pub fn find(name: &std::ffi::OsStr) -> Option<PathBuf> { if name.as_bytes().contains(&b'/') { return Some(name.into()); } std::env::split_paths(&std::env::var_os("PATH")?).map(|d| d.join(name)).find(|p| std::fs::metadata(p).is_ok_and(|m| m.is_file() && std::os::unix::fs::PermissionsExt::mode(&m.permissions()) & 0o111 != 0)) }
/// A line to midair, which nothing in between takes for one of the program's own.
fn hub_of(d: &Path) -> Option<std::os::unix::net::UnixStream> { unsafe { let s = syscall(SYS_socket, AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0) as c_int; let mut a: sockaddr_un = std::mem::zeroed(); a.sun_family = AF_UNIX as _; for (x, y) in a.sun_path.iter_mut().zip(d.with_file_name("hub").as_os_str().as_bytes()) { *x = *y as _; } if s < 0 { return None; } let f = std::os::unix::net::UnixStream::from_raw_fd(s); (syscall(SYS_connect, s, &a, size_of::<sockaddr_un>()) == 0).then_some(f) } }
/// `midair --raw <file> <name> <arguments…>`: tells midair where to listen for this process, and then becomes that program.
pub fn enter() -> ! { unsafe {
    let a: Vec<CString> = std::env::args_os().skip(2).map(|a| CString::new(a.as_bytes()).unwrap()).collect(); std::env::remove_var("LD_PRELOAD"); let env: Vec<CString> = std::env::vars_os().map(|(k, v)| CString::new([k.as_bytes(), b"=", v.as_bytes()].concat()).unwrap()).collect(); let ptrs = |l: &[CString]| -> Vec<*const c_char> { l.iter().map(|x| x.as_ptr()).chain([std::ptr::null()]).collect() }; let (argv, envp) = (ptrs(&a[1..]), ptrs(&env));
    if let Some(d) = std::env::var_os("MIDAIR_LIFE") { let d = PathBuf::from(d); let hidden = sys::peek(&d).is_some_and(|w| w.again.load(SeqCst) != 0); if let (Some(s), Some(id)) = (hub_of(&d), d.file_name()) {
        let mut p = filter(hidden); let prog = sock_fprog { len: p.len() as u16, filter: p.as_mut_ptr() }; prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0); let mut f = syscall(SYS_seccomp, 1, 8 | 32, &prog); if f < 0 { f = syscall(SYS_seccomp, 1, 8, &prog); }
        if f >= 0 { sys::tell(&s, &format!("{} {} raw\n", id.to_string_lossy(), getpid()), f as c_int); close(f as c_int); let mut b = [0u8; 8]; let _ = std::io::Read::read(&mut &s, &mut b); } } }
    syscall(SYS_execve, a[0].as_ptr(), argv.as_ptr(), envp.as_ptr()); let _ = writeln!(std::io::stderr(), "midair: {}: {}", a[0].to_string_lossy(), std::io::Error::last_os_error()); std::process::exit(127)
} }

// ---- Answers

struct Line { life: u32, world: &'static World, f: OwnedFd, hidden: bool, people: Mutex<HashMap<u32, Arc<Proc>>>, waits: Mutex<Vec<Wait>> }
/// One process: its memory, a hold on it, who it is, and how often it asked for chance.
struct Proc { pid: u32, mem: std::fs::File, hold: OwnedFd, who: AtomicU64, asked: AtomicU64, forks: AtomicU64 }
/// Somebody who waits for a time, or for something to happen before it.
struct Wait { id: u64, end: i64, slot: Option<usize>, what: What }
/// (The files that somebody waits for are held on to until then.)
#[allow(dead_code)] enum What { Sleep, Events(OwnedFd, u64, usize), Word(Arc<Proc>, u64, u32), Files(Vec<Option<OwnedFd>>, Vec<pollfd>, Arc<Proc>, u64) }
enum Answer { Value(i64), Error(i32), AsUsual, Later }
static LINES: Mutex<Vec<(usize, RawFd)>> = Mutex::new(Vec::new());
/// Whether somebody has asked something that nobody has looked at yet.
pub fn unheard(w: &World) -> bool { let mut l: Vec<pollfd> = LINES.lock().unwrap().iter().filter(|x| x.0 == w as *const _ as usize).map(|x| pollfd { fd: x.1, events: POLLIN, revents: 0 }).collect(); !l.is_empty() && unsafe { poll(l.as_mut_ptr(), l.len() as _, 0) } > 0 && l.iter().any(|p| p.revents & POLLIN != 0) }

pub fn serve(life: u32, world: &'static World, f: OwnedFd) {
    let l = Arc::new(Line { life, world, hidden: world.again.load(SeqCst) != 0, people: Mutex::default(), waits: Mutex::default(), f }); let key = (world as *const _ as usize, l.f.as_raw_fd()); LINES.lock().unwrap().push(key); if l.hidden { let l = l.clone(); std::thread::spawn(move || keep_time(&l)); }
    std::thread::spawn(move || { loop {
        let mut p = pollfd { fd: l.f.as_raw_fd(), events: POLLIN, revents: 0 }; if unsafe { poll(&mut p, 1, -1) } < 0 { continue; } if p.revents & POLLIN == 0 { break; } world.asking.fetch_add(1, SeqCst); let mut a: Ask = unsafe { std::mem::zeroed() }; if unsafe { ioctl(l.f.as_raw_fd(), RECV, &mut a) } != 0 { world.asking.fetch_sub(1, SeqCst); continue; }
        // What may take a while must not keep the others waiting.
        if matches!(a.nr as c_long, SYS_connect | SYS_execve) { let l = l.clone(); std::thread::spawn(move || { hear(&l, &a); l.world.asking.fetch_sub(1, SeqCst); }); } else { hear(&l, &a); world.asking.fetch_sub(1, SeqCst); }
    } LINES.lock().unwrap().retain(|x| *x != key); });
}
fn hear(l: &Arc<Line>, a: &Ask) { let r = person(l, a.pid).and_then(|p| answer(l, a, &p)).unwrap_or(Answer::AsUsual); match r { Answer::Value(v) => say(l, a.id, v, 0, 0), Answer::Error(e) => say(l, a.id, 0, -e, 0), Answer::AsUsual => say(l, a.id, 0, 0, 1), Answer::Later => {} } }
fn say(l: &Line, id: u64, val: i64, error: i32, flags: u32) { unsafe { ioctl(l.f.as_raw_fd(), SEND, &Say { id, val, error, flags }); } }
/// Gives a process one of midair's files as its own, and says that this is the answer.
fn give(l: &Line, a: &Ask, f: RawFd, flags: c_int) -> Answer { let g = Give { id: a.id, flags: 2, srcfd: f as u32, newfd: 0, newfd_flags: (flags & O_CLOEXEC) as u32 }; if unsafe { ioctl(l.f.as_raw_fd(), ADDFD, &g) } >= 0 { Answer::Later } else { Answer::Error(EMFILE) } }
fn person(l: &Line, tid: u32) -> Option<Arc<Proc>> {
    if let Some(p) = l.people.lock().unwrap().get(&tid) { return Some(p.clone()); } let s = std::fs::read_to_string(format!("/proc/{tid}/status")).ok()?; let get = |k: &str| s.lines().find_map(|x| x.strip_prefix(k)).and_then(|x| x.trim().parse::<u32>().ok()); let pid = get("Tgid:")?; if pid != tid { let p = person(l, pid)?; l.people.lock().unwrap().insert(tid, p.clone()); return Some(p); }
    let hold = unsafe { syscall(SYS_pidfd_open, pid, 0) } as RawFd; if hold < 0 { return None; } let from = get("PPid:").and_then(|q| l.people.lock().unwrap().get(&q).cloned()); let who = from.map_or(1, |q| crate::mix(q.who.load(SeqCst), q.forks.fetch_add(1, SeqCst) + 1)); let mem = std::fs::OpenOptions::new().read(true).write(true).open(format!("/proc/{pid}/mem")).ok()?;
    let p = Arc::new(Proc { pid, mem, hold: unsafe { OwnedFd::from_raw_fd(hold) }, who: who.into(), asked: 0.into(), forks: 0.into() }); l.people.lock().unwrap().insert(pid, p.clone()); Some(p)
}
impl Proc {
    fn read<T: Copy>(&self, at: u64) -> Option<T> { let mut b = vec![0u8; size_of::<T>()]; self.mem.read_exact_at(&mut b, at).ok()?; Some(unsafe { std::ptr::read_unaligned(b.as_ptr() as *const T) }) }
    fn write<T>(&self, at: u64, v: &T) { let _ = self.mem.write_all_at(unsafe { std::slice::from_raw_parts(v as *const T as *const u8, size_of::<T>()) }, at); }
    fn text(&self, mut at: u64) -> Option<Vec<u8>> { let mut o = vec![]; while o.len() < 8192 { let mut b = vec![0u8; 256 - (at % 256) as usize]; self.mem.read_exact_at(&mut b, at).ok()?; if let Some(n) = b.iter().position(|c| *c == 0) { o.extend_from_slice(&b[..n]); return Some(o); } at += b.len() as u64; o.append(&mut b); } None }
    fn list(&self, mut at: u64) -> Vec<Vec<u8>> { let mut o = vec![]; while let Some(p) = self.read::<u64>(at).filter(|p| *p != 0) { let Some(t) = self.text(p) else { break }; o.push(t); at += 8; } o }
    /// One of its files, as midair's own.
    fn file(&self, f: u64) -> Option<OwnedFd> { let r = unsafe { syscall(SYS_pidfd_getfd, self.hold.as_raw_fd(), f as c_int, 0) } as RawFd; (r >= 0).then(|| unsafe { OwnedFd::from_raw_fd(r) }) }
    /// Where a path leads, without anything that only stands for something else, except for its last part.
    fn path(&self, d: u64, at: u64) -> Option<PathBuf> { let t = self.text(at)?; if t.is_empty() { return None; } let p = Path::new(std::ffi::OsStr::from_bytes(&t)); let full = if p.is_absolute() { p.to_path_buf() } else { std::fs::read_link(if d as i32 == AT_FDCWD { format!("/proc/{}/cwd", self.pid) } else { format!("/proc/{}/fd/{}", self.pid, d as i32) }).ok()?.join(p) }; let n = full.file_name()?.to_os_string(); let q = full.parent()?.canonicalize().ok()?.join(n); let s = q.to_str()?; if ["/proc/", "/sys/", "/dev/"].iter().any(|x| s.starts_with(x)) || s.contains('\n') { None } else { Some(q) } }
    fn chance(&self, w: &World, b: &mut [u8]) { let (who, n) = (self.who.load(SeqCst), self.asked.fetch_add(1, SeqCst)); for (i, c) in b.chunks_mut(64).enumerate() { let k = crate::block(&w.seed.get(), i as u32, [who as u32, (who >> 32) as u32 ^ (n >> 32) as u32, n as u32]); c.copy_from_slice(&k[..c.len()]); } }
}
fn note(l: &Line, how: char, p: &Path) { let f = crate::life_dir(l.life).join("files"); if let Ok(mut f) = std::fs::OpenOptions::new().append(true).create(true).open(f) { let _ = f.write_all(&[&[how as u8], p.as_os_str().as_bytes(), b"\n"].concat()); } }
/// Where a file really is for this life; nothing if it is where it seems to be.
fn place(l: &Line, p: &Proc, how: char, q: &Path) -> Option<CString> { let hidden = l.world.again.load(SeqCst) != 0; if how == 'r' && !(hidden && l.world.kept.load(SeqCst) != 0) { return None; } let a = asked(l.life, p.pid, &format!("file {how} {}", q.to_str()?))?; if a == "=" || a.is_empty() { None } else { CString::new(a).ok() } }
fn errno() -> i32 { std::io::Error::last_os_error().raw_os_error().unwrap_or(EIO) }
fn done(r: c_long) -> Answer { if r < 0 { Answer::Error(errno()) } else { Answer::Value(r as i64) } }
fn real(c: clockid_t) -> i64 { let mut t: timespec = unsafe { std::mem::zeroed() }; unsafe { clock_gettime(c, &mut t) }; t.tv_sec * 1_000_000_000 + t.tv_nsec }
fn spec(n: i64) -> timespec { timespec { tv_sec: n.div_euclid(1_000_000_000), tv_nsec: n.rem_euclid(1_000_000_000) } }
fn nanos(t: timespec) -> i64 { t.tv_sec * 1_000_000_000 + t.tv_nsec }

fn answer(l: &Arc<Line>, a: &Ask, p: &Arc<Proc>) -> Option<Answer> {
    use Answer::*; let w = l.world; let g = a.args; let now = |c| real(c) - w.lag.load(SeqCst); let hidden = w.again.load(SeqCst) != 0; let ask = |s: String| asked(l.life, p.pid, &s); let wait = |end: i64, what: What| { let slot = w.waits.iter().enumerate().skip(a.pid as usize * 7 % 512).find(|(_, s)| s.who.compare_exchange(0, a.pid, SeqCst, Relaxed).is_ok()).map(|(i, s)| { s.nth.fetch_add(1, SeqCst); s.end.store(end, SeqCst); i }); l.waits.lock().unwrap().push(Wait { id: a.id, end, slot, what }); Later };
    #[cfg(target_arch = "x86_64")] let (nr, g) = match a.nr as c_long { SYS_open => (SYS_openat, [AT_FDCWD as u64, g[0], g[1], g[2], 0, 0]), SYS_unlink => (SYS_unlinkat, [AT_FDCWD as u64, g[0], 0, 0, 0, 0]), SYS_rename => (SYS_renameat2, [AT_FDCWD as u64, g[0], AT_FDCWD as u64, g[1], 0, 0]), SYS_mkdir => (SYS_mkdirat, [AT_FDCWD as u64, g[0], g[1], 0, 0, 0]), SYS_stat => (SYS_newfstatat, [AT_FDCWD as u64, g[0], g[1], 0, 0, 0]), SYS_lstat => (SYS_newfstatat, [AT_FDCWD as u64, g[0], g[1], AT_SYMLINK_NOFOLLOW as u64, 0, 0]), SYS_access => (SYS_faccessat, [AT_FDCWD as u64, g[0], g[1], 0, 0, 0]), n => (n, g) }; #[cfg(not(target_arch = "x86_64"))] let nr = a.nr as c_long;
    #[cfg(any(target_arch = "x86_64", target_arch = "aarch64"))] let nr = if nr == SYS_renameat { SYS_renameat2 } else { nr };
    Some(match nr {
        SYS_clock_gettime => { let c = g[0] as clockid_t; if !hidden || !matches!(c, 0 | 1 | 4 | 5 | 6 | 7) { return None; } p.write(g[1], &spec(now(c))); Value(0) }
        SYS_gettimeofday => { if !hidden || g[1] != 0 { return None; } let n = now(CLOCK_REALTIME); p.write(g[0], &timeval { tv_sec: n / 1_000_000_000, tv_usec: n % 1_000_000_000 / 1000 }); Value(0) }
        #[cfg(target_arch = "x86_64")] SYS_time => { if !hidden { return None; } let n = now(CLOCK_REALTIME) / 1_000_000_000; if g[0] != 0 { p.write(g[0], &n); } Value(n) }
        SYS_getrandom => { let mut b = vec![0u8; (g[1] as usize).min(1 << 20)]; p.chance(w, &mut b); p.mem.write_all_at(&b, g[0]).ok()?; Value(b.len() as i64) }
        SYS_nanosleep => { if !hidden { return None; } let t = nanos(p.read(g[0])?); wait(now(CLOCK_REALTIME) + t, What::Sleep) }
        SYS_clock_nanosleep => { if !hidden { return None; } let t = nanos(p.read(g[2])?); let c = g[0] as clockid_t; wait(now(CLOCK_REALTIME) + if g[1] as c_int & TIMER_ABSTIME != 0 { t - now(c) } else { t }, What::Sleep) }
        SYS_futex => { let o = g[1] as c_int & 127; if !hidden || (o != FUTEX_WAIT && o != FUTEX_WAIT_BITSET) { return None; } if p.read::<u32>(g[0])? != g[2] as u32 { return Some(Error(EAGAIN)); } let t = nanos(p.read(g[3])?); let c = if g[1] as c_int & FUTEX_CLOCK_REALTIME != 0 { CLOCK_REALTIME } else { CLOCK_MONOTONIC }; wait(now(CLOCK_REALTIME) + if o == FUTEX_WAIT_BITSET { t - now(c) } else { t }, What::Word(p.clone(), g[0], g[2] as u32)) }
        n if n == SYS_epoll_pwait || n == SYS_epoll_pwait2 || cfg!(target_arch = "x86_64") && n == 232 => { if !hidden { return None; } let t = if n == SYS_epoll_pwait2 { nanos(p.read(g[3])?) } else { g[3] as i32 as i64 * 1_000_000 }; if t <= 0 { return None; } wait(now(CLOCK_REALTIME) + t, What::Events(p.file(g[0])?, g[1], (g[2] as usize).clamp(1, 1024))) }
        n if n == SYS_ppoll || cfg!(target_arch = "x86_64") && n == 7 => { if !hidden || g[1] > 4096 { return None; } let t = if n == SYS_ppoll { nanos(p.read(g[2])?) } else { g[2] as i32 as i64 * 1_000_000 }; if t <= 0 { return None; } let l: Vec<pollfd> = (0..g[1]).map(|i| p.read(g[0] + i * 8)).collect::<Option<_>>()?; let own: Vec<Option<OwnedFd>> = l.iter().map(|x| (x.fd >= 0).then(|| p.file(x.fd as u64)).flatten()).collect(); let l = l.iter().zip(&own).map(|(x, o)| pollfd { fd: o.as_ref().map_or(-1, |o| o.as_raw_fd()), ..*x }).collect(); wait(now(CLOCK_REALTIME) + t, What::Files(own, l, p.clone(), g[0])) }
        SYS_openat => { let q = match p.path(g[0], g[1]) { Some(q) => q, None => { if matches!(p.text(g[1]).as_deref(), Some(b"/dev/urandom" | b"/dev/random")) { let f = unsafe { OwnedFd::from_raw_fd(memfd_create(c"chance".as_ptr(), MFD_CLOEXEC)) }; let mut b = vec![0u8; 1 << 16]; p.chance(w, &mut b); std::fs::File::from(f.try_clone().ok()?).write_all_at(&b, 0).ok()?; return Some(give(l, a, f.as_raw_fd(), g[2] as c_int)); } return None } }; let f = g[2] as c_int; let how = if f & O_ACCMODE == O_RDONLY && f & (O_CREAT | O_TRUNC) == 0 { 'r' } else { 'w' };
            match place(l, p, how, &q) { None => { if how == 'w' || q.exists() { note(l, how, &q); } return None; } Some(q) => { let r = unsafe { open(q.as_ptr(), f | O_CLOEXEC, g[3] as c_uint) }; if r < 0 { return Some(Error(errno())); } let r = unsafe { OwnedFd::from_raw_fd(r) }; give(l, a, r.as_raw_fd(), f) } } }
        SYS_newfstatat | SYS_statx | SYS_faccessat | SYS_faccessat2 => { if p.read::<u8>(g[1])? == 0 { return None; } let q = place(l, p, 'r', &p.path(g[0], g[1])?)?; let mut b = [0u8; 512]; let (at, n, r) = unsafe { match nr { SYS_newfstatat => (g[2], size_of::<stat>(), syscall(nr, AT_FDCWD, q.as_ptr(), b.as_mut_ptr(), g[3])), SYS_statx => (g[4], 256, syscall(nr, AT_FDCWD, q.as_ptr(), g[2], g[3], b.as_mut_ptr())), _ => (0, 0, syscall(nr, AT_FDCWD, q.as_ptr(), g[2], g[3])) } }; if r == 0 && n > 0 { p.mem.write_all_at(&b[..n], at).ok()?; } done(r) }
        SYS_unlinkat => { let q = p.path(g[0], g[1])?; match place(l, p, 'w', &q) { Some(q) => done(unsafe { syscall(nr, AT_FDCWD, q.as_ptr(), g[2]) }), None => return None } }
        SYS_truncate => { let q = p.path(AT_FDCWD as u64, g[0])?; match place(l, p, 'w', &q) { Some(q) => done(unsafe { syscall(nr, q.as_ptr(), g[1]) }), None => return None } }
        SYS_mkdirat => { let q = p.path(g[0], g[1])?; match place(l, p, 'd', &q) { Some(x) if x.as_bytes() == b"!" => Value(0), _ => { note(l, 'w', &q); return None; } } }
        SYS_renameat2 => { let (x, y) = (p.path(g[0], g[1])?, p.path(g[2], g[3])?); match (place(l, p, 'w', &x), place(l, p, 'w', &y)) { (None, None) => { note(l, 'w', &y); return None; } (i, o) => { let (i, o) = (i.or_else(|| CString::new(x.as_os_str().as_bytes()).ok())?, o.or_else(|| CString::new(y.as_os_str().as_bytes()).ok())?); done(unsafe { syscall(nr, AT_FDCWD, i.as_ptr(), AT_FDCWD, o.as_ptr(), g[4]) }) } } }
        SYS_execve => { became(l, a, p, p.path(AT_FDCWD as u64, g[0]), p.list(g[1])); Later }
        SYS_bind | SYS_connect => { let f = p.file(g[0])?; let s = f.as_raw_fd(); let mut b = [0u8; 128]; let n = (g[2] as usize).min(128); p.mem.read_exact_at(&mut b[..n], g[1]).ok()?; if sys::option(s, SOL_SOCKET, SO_TYPE) != SOCK_STREAM { return None; } let to = |x: &std::net::SocketAddr| { let (y, n) = sys::raw(x); let r = unsafe { if nr == SYS_bind { bind(s, &y as *const _ as _, n) } else { connect(s, &y as *const _ as _, n) } }; if r == 0 || errno() == EINPROGRESS { sys::prompt(s); } r };
            if b[0] as c_int == AF_UNIX { let t = b[2..n].split(|c| *c == 0).next()?; if t.is_empty() { return None; } let t = CString::new(t).ok()?; let full = local(p, &t)?; let go = |q: &CStr| { let mut u: sockaddr_un = unsafe { std::mem::zeroed() }; u.sun_family = AF_UNIX as _; for (x, y) in u.sun_path.iter_mut().zip(q.to_bytes()) { *x = *y as _; } let n = size_of::<sockaddr_un>() as u32; done(unsafe { if nr == SYS_bind { bind(s, &u as *const _ as _, n) } else { connect(s, &u as *const _ as _, n) } } as c_long) };
                if nr == SYS_bind { return place(l, p, 'w', &full).map(|q| go(&q)); } if ask(format!("mine {}", full.display()))? == "1" { return place(l, p, 'r', &full).map(|q| go(&q)); } let wait = unsafe { fcntl(s, F_GETFL) } & O_NONBLOCK == 0; let r = ask(format!("call {} u {}", wait as u8, full.display()))?; return Some(match r.split_once(' ') { Some(("0", q)) => go(&CString::new(q).ok()?), _ => Error(r.parse().unwrap_or(ECONNREFUSED)) }); }
            let mut q = sys::unraw(&b)?; let six = b[0] as c_int == AF_INET6; let mut own = q; own.addr = [0; 16]; if q.family == 4 { own.addr[0] = 127; own.addr[3] = 1; } else { own.addr[15] = 1; } let hex: String = q.addr.iter().map(|b| format!("{b:02x}")).collect();
            if nr == SYS_bind { own.port = 0; if to(&sys::addr(&own)) != 0 { return None; } let private = sys::name(s)?.port; return Some(match ask(format!("bind {} {hex} {} {private} {} {}", q.family, q.port, (six && sys::option(s, IPPROTO_IPV6, IPV6_V6ONLY) != 0) as u8, sys::option(s, SOL_SOCKET, SO_REUSEPORT)))?.parse().unwrap_or(EACCES) { 0 => Value(0), e => Error(e) }); }
            if q.port == 0 { return None; } if six && q.addr[..12] == [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 255] { let mut x = [0; 16]; x[..4].copy_from_slice(&q.addr[12..]); q = Peer { family: 4, port: q.port, addr: x }; } let near = if q.family == 4 { q.addr[0] == 127 || q.addr[..4] == [0; 4] } else { q.addr[..15] == [0; 15] };
            let mine = w.ports.iter().map(|x| x.load(SeqCst)).find(|x| near && *x != 0 && *x as u16 == q.port).map(|x| (x >> 16) as u16); let port = match mine { Some(x) => x, None => { let wait = unsafe { fcntl(s, F_GETFL) } & O_NONBLOCK == 0; let r = ask(format!("call {} {} {hex} {}", wait as u8, q.family, q.port))?; match r.split_once(' ') { Some(("0", x)) => x.parse().ok()?, _ => return Some(Error(r.parse().unwrap_or(ECONNREFUSED))) } } };
            own = Peer { family: q.family, port, addr: [0; 16] }; if q.family == 4 { own.addr[0] = 127; own.addr[3] = 1; } else { own.addr[15] = 1; } let mut x = sys::addr(&own); if six { if let std::net::IpAddr::V4(v) = x.ip() { x.set_ip(v.to_ipv6_mapped().into()); } } done(to(&x) as c_long) }
        SYS_listen => { let f = p.file(g[0])?; let r = unsafe { listen(f.as_raw_fd(), g[1] as c_int) }; if r == 0 { if let Some(q) = sys::name(f.as_raw_fd()) { ask(format!("listen {}", q.port)); } } done(r as c_long) }
        SYS_getsockname | SYS_getpeername => { let f = p.file(g[0])?; let mut q = if nr == SYS_getsockname { sys::name(f.as_raw_fd()) } else { sys::other(f.as_raw_fd()) }?; if nr == SYS_getsockname { let i = w.ports.iter().position(|x| q.port != 0 && x.load(SeqCst) >> 16 == q.port as u64)?; q = w.homes[i].get(); } else { q = seen(w, q)?; } tell(p, g[1], g[2], &f, &q); Value(0) }
        SYS_accept | SYS_accept4 => { let f = p.file(g[0])?; if g[1] == 0 || unsafe { fcntl(f.as_raw_fd(), F_GETFL) } & O_NONBLOCK == 0 { return None; } let flags = if nr == SYS_accept4 { g[3] as c_int } else { 0 }; let r = unsafe { accept4(f.as_raw_fd(), std::ptr::null_mut(), std::ptr::null_mut(), flags | SOCK_CLOEXEC) }; if r < 0 { return Some(Error(errno())); } let r = unsafe { OwnedFd::from_raw_fd(r) }; if let Some(q) = sys::other(r.as_raw_fd()) { tell(p, g[1], g[2], &r, &seen(w, q).unwrap_or(q)); } give(l, a, r.as_raw_fd(), if flags & SOCK_CLOEXEC != 0 { O_CLOEXEC } else { 0 }) }
        _ => return None,
    })
}
fn local(p: &Proc, t: &CStr) -> Option<PathBuf> { let q = Path::new(std::ffi::OsStr::from_bytes(t.to_bytes())); let q = if q.is_absolute() { q.to_path_buf() } else { std::fs::read_link(format!("/proc/{}/cwd", p.pid)).ok()?.join(q) }; Some(q.parent()?.canonicalize().ok()?.join(q.file_name()?)) }
/// Who really is at the other end.
fn seen(w: &World, q: Peer) -> Option<Peer> { let near = q.addr[..4] == [127, 0, 0, 1] || q.addr[15] == 1; let r = w.peers[q.port as usize].get(); (near && r.family != 0).then_some(r) }
fn tell(p: &Proc, at: u64, len: u64, f: &OwnedFd, q: &Peer) { let mut x = sys::addr(q); if sys::option(f.as_raw_fd(), SOL_SOCKET, SO_DOMAIN) == AF_INET6 { if let std::net::IpAddr::V4(v) = x.ip() { x.set_ip(v.to_ipv6_mapped().into()); } } let (b, n) = sys::raw(&x); let room = p.read::<u32>(len).unwrap_or(0).min(n) as usize; let _ = p.mem.write_all_at(unsafe { std::slice::from_raw_parts(&b as *const _ as *const u8, room) }, at); p.write(len, &n); }

/// Watches over everybody who waits for a time.
fn keep_time(l: &Line) { loop {
    if l.waits.lock().unwrap().is_empty() { let mut p = pollfd { fd: l.f.as_raw_fd(), events: 0, revents: 0 }; if unsafe { poll(&mut p, 1, 0) } > 0 && p.revents & (POLLHUP | POLLERR | POLLNVAL) != 0 { return; } } std::thread::sleep(Duration::from_micros(100)); let now = real(CLOCK_REALTIME) - l.world.lag.load(SeqCst); let over = l.world.again.load(SeqCst) == 0; let mut waits = l.waits.lock().unwrap(); let mut i = 0;
    while i < waits.len() { let x = &mut waits[i]; let late = over || x.end <= now; let gone = unsafe { ioctl(l.f.as_raw_fd(), VALID, &x.id) } != 0; let r = if gone { Some((0, 0)) } else { match &mut x.what {
        What::Sleep => late.then_some((0, 0)),
        What::Word(p, at, v) => match p.read::<u32>(*at) { Some(n) if n == *v => late.then_some((0, -ETIMEDOUT)), _ => Some((0, 0)) },
        What::Events(f, at, max) => { let mut b: Vec<epoll_event> = vec![unsafe { std::mem::zeroed() }; *max]; let n = unsafe { epoll_wait(f.as_raw_fd(), b.as_mut_ptr(), *max as c_int, 0) }; if n > 0 { if let Some(p) = who_waits(l, x.slot) { let _ = p.mem.write_all_at(unsafe { std::slice::from_raw_parts(b.as_ptr() as *const u8, n as usize * size_of::<epoll_event>()) }, *at); } Some((n as i64, 0)) } else { late.then_some((0, 0)) } }
        What::Files(_, f, p, at) => { let n = unsafe { poll(f.as_mut_ptr(), f.len() as _, 0) }; if n > 0 || late { for (i, x) in f.iter().enumerate() { p.write(*at + i as u64 * 8 + 6, &x.revents); } Some((n.max(0) as i64, 0)) } else { None } }
    } }; match r { None => i += 1, Some((v, e)) => { let x = waits.swap_remove(i); l.world.asking.fetch_add(1, SeqCst); if let Some(s) = x.slot { l.world.waits[s].end.store(0, SeqCst); l.world.waits[s].who.store(0, SeqCst); } if !gone { say(l, x.id, v, e, 0); } l.world.asking.fetch_sub(1, SeqCst); } } }
} }
fn who_waits(l: &Line, slot: Option<usize>) -> Option<Arc<Proc>> { person(l, l.world.waits[slot?].who.load(SeqCst)) }

/// A process becomes another program. Before its first step, midair takes away the shortcuts to the clock and to chance that the system gives to
/// every program, so that it has to ask for them, and gives it its luck.
fn became(l: &Arc<Line>, a: &Ask, p: &Arc<Proc>, file: Option<PathBuf>, args: Vec<Vec<u8>>) { unsafe {
    let ok = file.as_ref().is_some_and(|f| CString::new(f.as_os_str().as_bytes()).is_ok_and(|f| access(f.as_ptr(), X_OK) == 0) && f.is_file()); if !ok { return say(l, a.id, 0, 0, 1); } note(l, 'r', file.as_ref().unwrap());
    let h = args.iter().fold(7, |h, a| a.iter().fold(crate::mix(h, 1), |h, b| crate::mix(h, *b as u64))); let nth = asked(l.life, p.pid, &format!("who {h}")).and_then(|n| n.parse().ok()).unwrap_or(0);
    let t = a.pid as pid_t; let none = std::ptr::null_mut::<c_void>(); let held = ptrace(PTRACE_SEIZE, t, none, PTRACE_O_TRACEEXEC as *mut c_void) == 0; say(l, a.id, 0, 0, 1); let from = std::time::Instant::now(); let mut stopped = false;
    while held && from.elapsed() < Duration::from_secs(2) { let mut s = 0; let r = waitpid(p.pid as pid_t, &mut s, __WALL | WNOHANG); if r > 0 { if WIFSTOPPED(s) && s >> 16 == PTRACE_EVENT_EXEC { stopped = true; break; } if WIFSTOPPED(s) { ptrace(PTRACE_CONT, r, none, WSTOPSIG(s) as usize as *mut c_void); continue; } break; } if r < 0 { break; } std::thread::sleep(Duration::from_micros(20)); }
    l.people.lock().unwrap().retain(|_, q| q.pid != p.pid); if let Some(q) = person(l, p.pid) { q.who.store(crate::mix(h, nth).max(1), SeqCst); if stopped { prepare(l, &q); } } if stopped { ptrace(PTRACE_DETACH, p.pid as pid_t, none, none); } else if held { ptrace(PTRACE_INTERRUPT, t, none, none); let mut s = 0; waitpid(t, &mut s, __WALL); ptrace(PTRACE_DETACH, t, none, none); }
} }
fn prepare(l: &Line, p: &Proc) {
    let Ok(v) = std::fs::read(format!("/proc/{}/auxv", p.pid)) else { return }; let get = |k: u64| v.chunks_exact(16).find(|c| c[..8] == k.to_le_bytes()).map(|c| u64::from_le_bytes(c[8..].try_into().unwrap())); if let Some(at) = get(25) { let mut b = [0u8; 16]; p.chance(l.world, &mut b); p.write(at, &b); }
    let Some(base) = get(33) else { return }; let mut b = vec![]; let mut page = [0u8; 4096]; while b.len() < 1 << 16 && p.mem.read_exact_at(&mut page, base + b.len() as u64).is_ok() { b.extend_from_slice(&page); }
    let mut names = vec!["getrandom\0"]; if l.hidden { names.extend(["clock_gettime\0", "gettimeofday\0", "time\0"]); } for front in ["__vdso_", "__kernel_"] { for n in &names { let k = [front.as_bytes(), n.as_bytes()].concat(); for i in b.windows(k.len()).enumerate().filter(|(_, w)| *w == k).map(|(i, _)| i) { p.write(base + (i + front.len()) as u64, &b'!'); } } }
}
