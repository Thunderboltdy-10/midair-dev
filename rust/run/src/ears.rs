//! Programs that want to be told when a file changes. Midair listens for them, since only it knows which files belong to which life: a life hears
//! of its own files under the names that it knows, and never of what another one does or of what midair moves.
use crate::{back, hub, me, seen, Hub};
use libc::*;
use std::collections::{HashMap, VecDeque};
use std::os::fd::{AsRawFd, FromRawFd, OwnedFd};
use std::os::unix::ffi::OsStrExt;
use std::path::{Path, PathBuf};
use std::sync::{atomic::Ordering::SeqCst, Arc};

pub struct Ear { life: u32, out: Arc<OwnedFd>, eyes: Arc<OwnedFd>, /** Where it really looks, and what that is for the program. */ dirs: HashMap<c_int, (PathBuf, PathBuf)>, watches: Vec<(i32, PathBuf, u32)>, next: i32, /** Whether the program looks here from time to time, so that it can be given ears of its own later. */ polled: bool, /** What the program has not taken yet. */ late: VecDeque<Vec<u8>> }
const ALL: u32 = 0xfff; const SELF: u32 = IN_DELETE_SELF | IN_MOVE_SELF;

/// Begins to listen for a program; `out` is where it reads what is new. Such an ear is known by the number of that file.
pub fn open(life: u32, out: OwnedFd) -> Option<u64> {
    let f = out.as_raw_fd(); let ino = unsafe { let mut s: stat = std::mem::zeroed(); if fstat(f, &mut s) != 0 { return None; } fcntl(f, F_SETFL, fcntl(f, F_GETFL) | O_NONBLOCK); fcntl(f, F_SETPIPE_SZ, 1 << 20); s.st_ino }; let e = unsafe { inotify_init1(IN_NONBLOCK | IN_CLOEXEC) }; if e < 0 { return None; }
    let (out, eyes) = (Arc::new(out), Arc::new(unsafe { OwnedFd::from_raw_fd(e) })); hub().ears.insert(ino, Ear { life, out: out.clone(), eyes: eyes.clone(), dirs: HashMap::new(), watches: vec![], next: 0, polled: false, late: VecDeque::new() }); if let Some(l) = hub().lives.get(&life) { l.world.ears.fetch_add(1, SeqCst); }
    std::thread::spawn(move || loop { let full = match hub().ears.get(&ino) { Some(e) => !e.late.is_empty(), None => return }; let mut p = [pollfd { fd: eyes.as_raw_fd(), events: POLLIN, revents: 0 }, pollfd { fd: out.as_raw_fd(), events: if full { POLLOUT } else { 0 }, revents: 0 }]; unsafe { poll(p.as_mut_ptr(), 2, -1); } let mut h = hub(); if p[1].revents & (POLLERR | POLLNVAL) != 0 { h.ears.remove(&ino); return; } listen(&mut h, ino); });
    Some(ino)
}
/// Wants to be told about a path. Gives the number that stands for it, or what is wrong.
pub fn watch(h: &mut Hub, ino: u64, mask: u32, p: PathBuf) -> i32 {
    let Some(life) = h.ears.get(&ino).map(|e| e.life) else { return -EBADF }; let real = |h: &Hub, p: &Path| if h.front == life { Some(p.to_path_buf()).filter(|p| p.symlink_metadata().is_ok()) } else { seen(h, life, p) };
    let mut p = p; let Some(mut r) = real(h, &p) else { return -ENOENT }; if mask & IN_DONT_FOLLOW == 0 && r.is_symlink() { let Ok(q) = r.canonicalize() else { return -ENOENT }; p = back(h, life, &q).unwrap_or(q.clone()); r = q; } if mask & IN_ONLYDIR != 0 && !r.is_dir() { return -ENOTDIR; }
    let e = h.ears.get_mut(&ino).unwrap(); let n = if let Some(w) = e.watches.iter_mut().find(|w| w.1 == p) { w.2 = if mask & IN_MASK_ADD != 0 { w.2 | mask } else { mask }; w.0 } else { e.next += 1; e.watches.push((e.next, p, mask)); e.next }; attach(h, ino, Some(n)); n
}
pub fn unwatch(h: &mut Hub, ino: u64, n: i32) -> i32 { listen(h, ino); let Some(e) = h.ears.get_mut(&ino) else { return -EBADF }; if !e.watches.iter().any(|w| w.0 == n) { return -EINVAL; } e.watches.retain(|w| w.0 != n); send(e, vec![event(n, IN_IGNORED, 0, b"")]); 0 }
/// Looks at the places where the files of this life are now: at all of them, or at the one that has this number.
fn attach(h: &mut Hub, ino: u64, only: Option<i32>) {
    let Some(e) = h.ears.get(&ino) else { return }; let front = h.front == e.life; let mut l: Vec<(PathBuf, PathBuf, u32)> = vec![]; for (_, p, m) in e.watches.iter().filter(|w| only.is_none_or(|n| n == w.0)) { let r = if front { Some(p.clone()) } else { seen(h, e.life, p) }; let d = if r.is_some_and(|r| r.is_dir() && !r.is_symlink()) { p.as_path() } else { p.parent().unwrap_or(Path::new("/")) }; if let Some(r) = if front { Some(d.to_path_buf()) } else { seen(h, e.life, d) } { l.push((r, d.to_path_buf(), *m)); } }
    if !front && !l.is_empty() { let m = l.iter().fold(0, |m, l| m | l.2); for d in crate::shadows() { l.push((d.clone(), d, m)); } }
    let e = h.ears.get_mut(&ino).unwrap(); for (r, d, m) in l { let Ok(c) = std::ffi::CString::new(r.as_os_str().as_bytes()) else { continue }; let n = unsafe { inotify_add_watch(e.eyes.as_raw_fd(), c.as_ptr(), m & ALL | IN_CREATE | IN_DELETE | IN_MOVE | IN_ATTRIB | SELF | IN_MASK_ADD) }; if n >= 0 { e.dirs.insert(n, (r, d)); } }
}
/// After something became a directory of its own.
pub fn moved(h: &mut Hub, life: u32) { let l: Vec<u64> = h.ears.iter().filter(|e| e.1.life == life).map(|e| *e.0).collect(); for i in l { attach(h, i, None); } }
/// Hands on everything that a life has to hear of by now, and says whether there was anything.
pub fn all(h: &mut Hub, life: u32) -> bool { if h.ears.is_empty() { return false; } let l: Vec<u64> = h.ears.iter().filter(|e| e.1.life == life).map(|e| *e.0).collect(); let mut any = false; for i in l { any |= listen(h, i); } any }
/// From now on this life has the real files. What midair moved to get there is nothing that happened.
pub fn settled(h: &mut Hub, life: u32) { let l: Vec<u64> = h.ears.iter().filter(|e| e.1.life == life).map(|e| *e.0).collect(); for i in l { let e = h.ears.get_mut(&i).unwrap(); let f = e.eyes.as_raw_fd(); unsafe { for n in e.dirs.keys() { inotify_rm_watch(f, *n); } let mut b = [0u64; 512]; while read(f, b.as_mut_ptr() as _, 4096) > 0 {} } e.dirs.clear(); attach(h, i, None); let e = h.ears.get_mut(&i).unwrap(); if e.polled { send(e, vec![event(-1, IN_IGNORED, 0, b"")]); } } }
pub fn polled(h: &mut Hub, ino: u64) { if let Some(e) = h.ears.get_mut(&ino) { e.polled = true; } }
/// The system's own ears for a program that is in front now, with every number standing for what it stood for before. Not if there is still something to hear.
pub fn real(h: &mut Hub, ino: u64) -> Option<OwnedFd> {
    if listen(h, ino) { return None; } let e = h.ears.get(&ino)?; if h.front != e.life || !e.late.is_empty() { return None; } let f = unsafe { inotify_init1(IN_CLOEXEC | IN_NONBLOCK) }; if f < 0 { return None; } let f = unsafe { OwnedFd::from_raw_fd(f) }; let mut l = e.watches.clone(); l.sort_by_key(|w| w.0); let mut at = 1; let dir = std::ffi::CString::new(me().dir.as_os_str().as_bytes()).ok()?;
    // The system counts on from one, so the numbers that nobody uses any more are used up.
    for (n, p, m) in l { let c = std::ffi::CString::new(p.as_os_str().as_bytes()).ok()?; unsafe { while at < n { let k = inotify_add_watch(f.as_raw_fd(), dir.as_ptr(), IN_DELETE_SELF); if k != at { return None; } inotify_rm_watch(f.as_raw_fd(), k); at += 1; } if inotify_add_watch(f.as_raw_fd(), c.as_ptr(), m & !IN_MASK_CREATE & !IN_MASK_ADD) != n { return None; } } at = n + 1; }
    let mut b = [0u64; 512]; while unsafe { read(f.as_raw_fd(), b.as_mut_ptr() as _, 4096) } > 0 {} Some(f)
}
pub fn gone(h: &mut Hub, life: u32) { h.ears.retain(|_, e| e.life != life); }

fn shadow(r: &Path) -> bool { crate::shadows().iter().any(|d| d == r) }
fn event(n: i32, m: u32, cookie: u32, name: &[u8]) -> Vec<u8> { let k = if name.is_empty() { 0 } else { (name.len() + 16) & !15 }; let mut o = vec![]; for x in [n as u32, m, cookie, k as u32] { o.extend_from_slice(&x.to_ne_bytes()); } o.extend_from_slice(name); o.resize(16 + k, 0); o }
/// What comes at once is cut off where the program's room ends, and then the last event would be half of one. Everybody has room for as much as this: it is what the
/// longest event needs, and who has less gets nothing from the system itself.
fn send(e: &mut Ear, l: Vec<Vec<u8>>) { for x in l { if e.late.len() > 16384 { let full = event(-1, IN_Q_OVERFLOW, 0, b""); if e.late.back() != Some(&full) { e.late.push_back(full); } break; } e.late.push_back(x); } while let Some(x) = e.late.front() { let mut b = x.clone(); let mut n = 1; while let Some(y) = e.late.get(n).filter(|y| b.len() + y.len() <= 272) { b.extend_from_slice(y); n += 1; } if unsafe { write(e.out.as_raw_fd(), b.as_ptr() as _, b.len()) } < 0 { break; } e.late.drain(..n); } }
fn listen(h: &mut Hub, ino: u64) -> bool {
    let Some(e) = h.ears.get(&ino) else { return false }; let (life, f) = (e.life, e.eyes.clone()); let front = h.front == life; let mut o: Vec<Vec<u8>> = vec![];
    loop { let mut b = [0u64; 2048]; let n = unsafe { read(f.as_raw_fd(), b.as_mut_ptr() as _, 16384) }; if n <= 0 { break; } let b = unsafe { std::slice::from_raw_parts(b.as_ptr() as *const u8, n as usize) }; let mut i = 0; while i + 16 <= b.len() {
        let num = |k: usize| u32::from_ne_bytes(b[i + k..i + k + 4].try_into().unwrap()); let (w, m, cookie, k) = (num(0) as c_int, num(4), num(8), num(12) as usize); let name: Vec<u8> = b[i + 16..i + 16 + k].iter().copied().take_while(|c| *c != 0).collect(); i += 16 + k;
        if m & IN_Q_OVERFLOW != 0 { o.push(event(-1, m, 0, b"")); continue; } let Some((r, d)) = h.ears[&ino].dirs.get(&w).cloned() else { continue }; let name_ = std::ffi::OsStr::from_bytes(&name);
        if name.is_empty() { if m & (IN_IGNORED | SELF) != 0 { h.ears.get_mut(&ino).unwrap().dirs.remove(&w); } if shadow(&r) || !front && r == d && h.own.contains(&d) { continue; } let e = h.ears.get_mut(&ino).unwrap(); let mut over = vec![]; for (n, p, x) in &e.watches { if *p != d { continue; } if m & x & ALL != 0 { o.push(event(*n, m & (ALL | IN_ISDIR), cookie, b"")); } if m & IN_DELETE_SELF != 0 { o.push(event(*n, IN_IGNORED, 0, b"")); over.push(*n); } } e.watches.retain(|w| !over.contains(&w.0)); continue; }
        let q = if name.windows(8).any(|w| w == b".midair-") { if front { continue; } let Some(q) = back(h, life, &r.join(name_)) else { continue }; q } else if shadow(&r) { continue } else { let q = d.join(name_); if !front && r == d && (h.own.contains(&q) || h.lives.get(&life).is_some_and(|l| l.apart.contains_key(&q))) { continue; } q };
        let (Some(up), Some(short)) = (q.parent(), q.file_name()) else { continue }; let e = h.ears.get_mut(&ino).unwrap(); let mut over = vec![];
        for (n, p, x) in &e.watches { if p == up { if m & x & ALL != 0 { o.push(event(*n, m & (ALL | IN_ISDIR), cookie, short.as_bytes())); } } else if *p == q && m & IN_ISDIR == 0 {
            if m & (IN_DELETE | IN_MOVED_TO) != 0 { for s in [IN_ATTRIB, IN_DELETE_SELF] { if x & s != 0 { o.push(event(*n, s, 0, b"")); } } o.push(event(*n, IN_IGNORED, 0, b"")); over.push(*n); } else if m & IN_MOVED_FROM != 0 { if x & IN_MOVE_SELF != 0 { o.push(event(*n, IN_MOVE_SELF, 0, b"")); } } else if m & x & (ALL & !IN_CREATE) != 0 { o.push(event(*n, m & ALL, 0, b"")); }
        } else { continue; } if x & IN_ONESHOT != 0 && !over.contains(n) { o.push(event(*n, IN_IGNORED, 0, b"")); over.push(*n); } } e.watches.retain(|w| !over.contains(&w.0));
    } }
    let any = !o.is_empty(); if let Some(e) = h.ears.get_mut(&ino) { if any || !e.late.is_empty() { o.dedup(); send(e, o); } } any
}
