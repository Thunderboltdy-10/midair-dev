//! What the system rings for a program at a time: files that can be read then, and the alarm. The system does it by its own clock. A life that is out of
//! sight has another one, which jumps, so midair rings for it. What has not rung yet when it becomes the one in front, the system or midair rings then.
use crate::{sys, World};
use std::sync::{atomic::Ordering::SeqCst, Mutex};
#[cfg(target_os = "linux")] use std::os::fd::{AsRawFd, OwnedFd};

pub enum What { #[cfg(target_os = "linux")] File(OwnedFd), Alarm }
struct Bell { life: u32, pid: u32, world: sys::Shared, what: What, end: i64, every: i64, slot: Option<usize>, /** It has rung, and nobody has come yet. */ rang: bool, /** How often it has by then. */ held: u64 }
static BELLS: Mutex<Vec<Bell>> = Mutex::new(vec![]);
/// Nobody who waits here is a thread.
const NOBODY: u32 = 1 << 31;

fn now(w: &World) -> i64 { sys::now() - w.lag.load(SeqCst) }
impl Bell {
    fn same(&self, pid: u32, what: &What) -> bool { match (&self.what, what) { (What::Alarm, What::Alarm) => self.pid == pid, #[cfg(target_os = "linux")] (What::File(a), What::File(b)) => { let me = std::process::id(); unsafe { libc::syscall(libc::SYS_kcmp, me, me, 0, a.as_raw_fd() as libc::c_ulong, b.as_raw_fd() as libc::c_ulong) == 0 } } #[cfg(target_os = "linux")] _ => false } }
    /// Has everybody who looks for the next time that something happens see this one.
    fn waits(&mut self) { let w = &self.world; if self.slot.is_none() { self.slot = w.waits.iter().enumerate().rev().find(|(i, s)| s.who.compare_exchange(0, NOBODY | *i as u32, SeqCst, SeqCst).is_ok()).map(|x| x.0); } if let Some(i) = self.slot { w.waits[i].nth.fetch_add(1, SeqCst); w.waits[i].end.store(self.end, SeqCst); } }
    fn rests(&mut self) { if let Some(i) = self.slot.take() { self.world.waits[i].end.store(0, SeqCst); self.world.waits[i].who.store(0, SeqCst); } }
    #[cfg(target_os = "linux")] fn ring(&self) { match &self.what { What::File(f) => unsafe { if libc::ioctl(f.as_raw_fd(), SET_TICKS, &self.held) != 0 { set_file(f, 1, 0) } }, What::Alarm => unsafe { libc::kill(self.pid as i32, libc::SIGALRM); } } }
    #[cfg(not(target_os = "linux"))] fn ring(&self) { unsafe { libc::kill(self.pid as i32, libc::SIGALRM); } }
    /// Rings as often as it should have by now.
    fn catch_up(&mut self, t: i64) { if self.end <= t { let k = if self.every == 0 { 1 } else { 1 + (t - self.end) / self.every }; self.held += k as u64; self.end += k * self.every; self.ring(); } }
    /// Whether what it rang for the last time is still there. The system does not say it twice either.
    fn unheard(&self) -> bool { match &self.what { #[cfg(target_os = "linux")] What::File(f) => { let mut p = libc::pollfd { fd: f.as_raw_fd(), events: libc::POLLIN, revents: 0 }; unsafe { libc::poll(&mut p, 1, 0) > 0 } } What::Alarm => false } }
}
/// Has the system say how often a file has rung, without waiting for it to do so.
#[cfg(target_os = "linux")] const SET_TICKS: libc::Ioctl = 0x4008_5400;
impl Drop for Bell { fn drop(&mut self) { self.rests(); } }
#[cfg(target_os = "linux")] unsafe fn set_file(f: &OwnedFd, first: i64, every: i64) { let t = |n: i64| libc::timespec { tv_sec: n / 1_000_000_000, tv_nsec: n % 1_000_000_000 }; let v = libc::itimerspec { it_interval: t(every), it_value: t(first) }; unsafe { libc::timerfd_settime(f.as_raw_fd(), 0, &v, std::ptr::null_mut()) }; }
/// By which clock such a file rings, and what that one says.
#[cfg(target_os = "linux")] fn clock_of(f: &OwnedFd) -> i64 { let s = std::fs::read_to_string(format!("/proc/self/fdinfo/{}", f.as_raw_fd())).unwrap_or_default(); let c = s.lines().find_map(|l| l.strip_prefix("clockid:")?.trim().parse().ok()).unwrap_or(libc::CLOCK_MONOTONIC); let mut t: libc::timespec = unsafe { std::mem::zeroed() }; unsafe { libc::clock_gettime(c, &mut t) }; t.tv_sec * 1_000_000_000 + t.tv_nsec }

/// Sets one, or takes it away if it is to ring after no time at all, and says how long the last one had to go and how often it was to ring. `by_clock`: the
/// time is one of the clock, and not from now on.
pub fn set(life: u32, pid: u32, world: &sys::Shared, what: What, first: i64, every: i64, by_clock: bool) -> (i64, i64) {
    #[cfg(target_os = "linux")] let first = match &what { What::File(f) if by_clock && first != 0 => (first - (clock_of(f) - world.lag.load(SeqCst))).max(1), _ => first }; #[cfg(not(target_os = "linux"))] let _ = by_clock;
    let mut l = BELLS.lock().unwrap(); let t = now(world); let was = l.iter().position(|b| b.same(pid, &what)).map(|i| l.swap_remove(i)); let old = was.as_ref().map_or((0, 0), |b| ((b.end - t).max(1), b.every)); drop(was);
    #[cfg(target_os = "linux")] if let What::File(f) = &what { unsafe { set_file(f, 0, 0) }; } if first != 0 { let mut b = Bell { life, pid, world: world.clone(), what, end: t + first, every, slot: None, rang: false, held: 0 }; b.waits(); l.push(b); } old
}
/// How long it is until it rings, and how often it does.
pub fn left(pid: u32, world: &sys::Shared, what: &What) -> (i64, i64) { BELLS.lock().unwrap().iter().find(|b| b.same(pid, what)).map_or((0, 0), |b| ((b.end - now(world)).max(1), b.every)) }
/// Rings what is due in a life. Says whether anything was.
pub fn due(life: u32) -> bool {
    let mut l = BELLS.lock().unwrap(); let mut any = false; let mut i = 0; while i < l.len() { let b = &mut l[i]; if b.life != life { i += 1; continue; } let t = now(&b.world);
        if b.rang { if b.unheard() { i += 1; continue; } (b.rang, b.held) = (false, 0); b.waits(); } if b.end > t { i += 1; continue; }
        b.held = 0; b.catch_up(t); any = true; if b.every == 0 { l.swap_remove(i); continue; } b.rang = b.unheard(); if b.rang { b.rests(); } else { b.waits(); } i += 1; } any
}
/// The clock of a life at rest has just jumped: what nobody has come for yet rang all the while.
pub fn jumped(life: u32) { for b in BELLS.lock().unwrap().iter_mut().filter(|b| b.life == life && b.rang) { if b.unheard() { let t = now(&b.world); b.catch_up(t); } } }
/// A life is not there any more.
pub fn gone(life: u32) { BELLS.lock().unwrap().retain(|b| b.life != life); }
/// A process sets its alarm with the system from now on.
pub fn off(pid: u32) { BELLS.lock().unwrap().retain(|b| b.pid != pid || !matches!(b.what, What::Alarm)); }
/// A life is the one in front from now on, and its clock is the system's.
pub fn in_front(life: u32) {
    let mut l = BELLS.lock().unwrap(); let t = sys::now(); let mut i = 0; while i < l.len() { let b = &mut l[i]; if b.life != life { i += 1; continue; } b.rests();
        #[cfg(target_os = "linux")] if let What::File(f) = &b.what { let held = if b.rang && b.unheard() { b.held } else { 0 }; let k = if b.end > t { 0 } else if b.every == 0 { 1 } else { 1 + (t - b.end) / b.every }; let next = b.end + k * b.every; unsafe { if next > t { set_file(f, next - t, b.every); } if held + k as u64 != 0 && libc::ioctl(f.as_raw_fd(), SET_TICKS, &(held + k as u64)) != 0 { set_file(f, 1, b.every); } } l.swap_remove(i); continue; } i += 1; }
    if l.iter().any(|b| b.life == life) { std::thread::spawn(move || loop { let mut next = 0; { let mut l = BELLS.lock().unwrap(); let t = sys::now(); l.retain_mut(|b| { if b.life != life { return true; } if b.end <= t { b.ring(); if b.every == 0 { return false; } b.end = t + b.every; } next = if next == 0 { b.end - t } else { next.min(b.end - t) }; true }); } if next == 0 { return; } std::thread::sleep(std::time::Duration::from_nanos((next as u64).min(20_000_000))); }); }
}
