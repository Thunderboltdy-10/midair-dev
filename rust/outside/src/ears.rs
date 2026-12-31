// Programs that want to be told when a file changes. The one in front hears it from the system. A life that is out of sight hears it from midair,
// which knows what belongs to it, and gets the system's own ears in the same place as soon as it is the one in front.
struct Ear { f: c_int, ino: u64, polled: bool, at: Vec<(c_int, epoll_event)> }
static EARS: AtomicU32 = AtomicU32::new(0); static EAR: AtomicU32 = AtomicU32::new(0); struct Ears(std::cell::UnsafeCell<Vec<Ear>>); unsafe impl Sync for Ears {} static ALL_EARS: Ears = Ears(std::cell::UnsafeCell::new(Vec::new()));
unsafe fn ears<R>(f: impl FnOnce(&mut Vec<Ear>) -> R) -> R { while EAR.swap(1, Acquire) != 0 { std::hint::spin_loop(); } let r = f(&mut *ALL_EARS.0.get()); EAR.store(0, Release); r }
#[no_mangle] pub unsafe extern "C" fn inotify_init1(f: c_int) -> c_int {
    let real = real!(inotify_init1(c_int) -> c_int); let Some(w) = again() else { return real(f) }; let mut p = [0; 2]; if pipe2(p.as_mut_ptr(), O_DIRECT | O_CLOEXEC) != 0 { return -1; } if f & IN_CLOEXEC == 0 { fcntl(p[0], F_SETFD, 0); } if f & IN_NONBLOCK != 0 { fcntl(p[0], F_SETFL, O_NONBLOCK | O_DIRECT); }
    GIFT.set(p[1]); w.asking.fetch_add(1, SeqCst); let r = put("ear"); w.asking.fetch_sub(1, SeqCst); GIFT.set(-1); shut(p[1]); if r.as_deref() != Some("1") { shut(p[0]); return real(f); } let ino = number(p[0]).unwrap_or(0); ears(|l| l.push(Ear { f: p[0], ino, polled: false, at: vec![] })); EARS.fetch_add(1, SeqCst); p[0]
}
#[no_mangle] pub unsafe extern "C" fn inotify_init() -> c_int { inotify_init1(0) }
unsafe fn number(f: c_int) -> Option<u64> { let e = *errno(); let mut s: stat = std::mem::zeroed(); let r = fstat(f, &mut s) == 0 && s.st_mode & S_IFMT == S_IFIFO; *errno() = e; r.then_some(s.st_ino) }
unsafe fn ear(f: c_int) -> Option<u64> { if EARS.load(Relaxed) == 0 { return None; } number(f) }
#[no_mangle] pub unsafe extern "C" fn inotify_add_watch(f: c_int, p: P8, m: u32) -> c_int {
    let Some(i) = ear(f) else { return real!(inotify_add_watch(c_int, P8, u32) -> c_int)(f, p, m) }; let mut b = [0u8; 4200];
    let q = match canon(HERE, p, &mut b) { Some(n) => String::from_utf8_lossy(&b[..n]).into_owned(), None => { let r = really(p); if r.is_null() { return -1; } let s = std::ffi::CStr::from_ptr(r).to_string_lossy().into_owned(); let k = back(r); free(r as _); k.map_or(s, |k| k.to_string_lossy().into_owned()) } };
    match ask(&format!("hear {i} {m} {q}")).and_then(|r| r.parse::<c_int>().ok()) { Some(n) if n >= 0 => n, Some(n) => fail(-n), None => fail(EINVAL) }
}
#[no_mangle] pub unsafe extern "C" fn inotify_rm_watch(f: c_int, n: c_int) -> c_int { let Some(i) = ear(f) else { return real!(inotify_rm_watch(c_int, c_int) -> c_int)(f, n) }; match ask(&format!("unhear {i} {n}")).and_then(|r| r.parse::<c_int>().ok()) { Some(0) => 0, Some(n) => fail(-n), None => fail(EINVAL) } }
unsafe fn closed(f: c_int) { if ears(|l| { let n = l.len(); l.retain(|e| e.f != f); l.len() < n }) { EARS.fetch_sub(1, SeqCst); } }
/// The program looks whether there is something new for it, so it will notice when it gets its own ears.
unsafe fn watched(l: impl Iterator<Item = c_int>) { for f in l { let new = ears(|e| e.iter_mut().find(|e| e.f == f && !e.polled).map(|e| { e.polled = true; e.ino })); if let Some(i) = new { ask(&format!("polled {i}")); } } }
unsafe fn joined(e: c_int, o: c_int, f: c_int, v: *mut epoll_event) { ears(|l| if let Some(x) = l.iter_mut().find(|x| x.f == f) { if o != EPOLL_CTL_ADD { x.at.retain(|a| a.0 != e); } if o != EPOLL_CTL_DEL && !v.is_null() { x.at.push((e, *v)); } }); watched(std::iter::once(f)); }
/// Gives the program the system's own ears, if it is the one in front by now, and says what it is woken with for those.
unsafe fn swap() -> Option<Vec<u64>> {
    if again().is_some() { return None; } let no = *errno(); let l: Vec<(c_int, u64)> = ears(|l| l.iter().filter(|e| e.polled).map(|e| (e.f, e.ino)).collect()); let mut own = vec![]; let mut any = false;
    for (f, i) in l { GIFT.set(-1); let r = ask(&format!("real {i}")); let g = GIFT.replace(-1); if r.as_deref() != Some("1") || g < 0 { if g >= 0 { shut(g); } continue; }
        let Some(x) = ears(|l| l.iter().position(|e| e.f == f && e.ino == i).map(|k| l.remove(k))) else { shut(g); continue }; let ctl = real!(epoll_ctl(c_int, c_int, c_int, *mut epoll_event) -> c_int); let (a, b) = (fcntl(f, F_GETFL) & O_NONBLOCK, fcntl(f, F_GETFD) & FD_CLOEXEC); for (e, v) in &x.at { let mut v = *v; own.push(v.u64); ctl(*e, EPOLL_CTL_DEL, f, &mut v); }
        fcntl(g, F_SETFL, a); dup3(g, f, if b != 0 { O_CLOEXEC } else { 0 }); shut(g); for (e, v) in &x.at { let mut v = *v; ctl(*e, EPOLL_CTL_ADD, f, &mut v); } EARS.fetch_sub(1, SeqCst); any = true; }
    *errno() = no; any.then_some(own)
}
