// ---- The number of the program. Each life is a process with a number of its own, but the program is one program, and has one number from its first
// moment on: that of midair, which stands for it and hands on what is sent there. So a number that was written down or told somebody stays right, and
// chance that is made from it stays the same.

/// The number that the program has, and the one that its first process really has. Nothing if this life has no first process that midair started itself.
fn numbers() -> Option<(c_int, c_int)> { let w = world()?; let (a, b) = (w.told.load(Relaxed), w.main.load(Relaxed)); if a == 0 || b == 0 { None } else { Some((a as _, b as _)) } }
/// What the program is told where the system says `p`, and what the system is told where the program says `p`. A whole group goes by its number below zero.
fn tell(p: c_int) -> c_int { match numbers() { Some((t, m)) if p == m => t, Some((t, m)) if p == -m => -t, _ => p } }
fn mean(p: c_int) -> c_int { match numbers() { Some((t, m)) if p == t => m, Some((t, m)) if p == -t => -m, _ => p } }
unsafe fn first() { if let Some(w) = world() { let t = w.told.load(SeqCst); if t != 0 && real!(getppid() -> pid_t)() as u32 == t { w.main.store(real!(getpid() -> pid_t)() as u32, SeqCst); } } }
macro_rules! numbered { ($($(#[$m:meta])* $n:ident($($a:ident: $t:ty $(=> $by:ident)?),*) -> $r:ty $(: $back:ident)?;)*) => { $($(#[$m])* #[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn $n($($a: $t),*) -> $r { let r = real!($n($($t),*) -> $r)($(numbered!(@ $a $($by)?)),*); $(let r = $back(r);)? r })* }; (@ $a:ident) => { $a }; (@ $a:ident $by:ident) => { $by($a) } }
numbered! {
    getpid() -> pid_t: tell; getpgrp() -> pid_t: tell; getpgid(p: pid_t => mean) -> pid_t: tell; getsid(p: pid_t => mean) -> pid_t: tell; setsid() -> pid_t: tell; setpgid(p: pid_t => mean, g: pid_t => mean) -> c_int;
    kill(p: pid_t => mean, s: c_int) -> c_int; killpg(p: pid_t => mean, s: c_int) -> c_int; tcgetpgrp(f: c_int) -> pid_t: tell; tcsetpgrp(f: c_int, p: pid_t => mean) -> c_int; tcgetsid(f: c_int) -> pid_t: tell;
}
/// Who started it: whoever started midair.
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn getppid() -> pid_t { let p = real!(getppid() -> pid_t)(); match world() { Some(w) if numbers().is_some_and(|n| n.0 == p) => w.over.load(Relaxed) as _, _ => tell(p) } }
#[cfg(target_os = "linux")] numbered! {
    gettid() -> pid_t: tell; tgkill(p: pid_t => mean, t: pid_t => mean, s: c_int) -> c_int; sigqueue(p: pid_t => mean, s: c_int, v: sigval) -> c_int; pidfd_open(p: pid_t => mean, f: c_uint) -> c_int;
    sched_setaffinity(p: pid_t => mean, n: size_t, m: *const cpu_set_t) -> c_int; sched_getaffinity(p: pid_t => mean, n: size_t, m: *mut cpu_set_t) -> c_int; sched_setscheduler(p: pid_t => mean, k: c_int, q: *const sched_param) -> c_int; sched_getscheduler(p: pid_t => mean) -> c_int;
    sched_setparam(p: pid_t => mean, q: *const sched_param) -> c_int; sched_getparam(p: pid_t => mean, q: *mut sched_param) -> c_int; sched_rr_get_interval(p: pid_t => mean, t: *mut timespec) -> c_int;
    prlimit(p: pid_t => mean, k: c_int, n: *const rlimit, o: *mut rlimit) -> c_int; prlimit64(p: pid_t => mean, k: c_int, n: *const rlimit64, o: *mut rlimit64) -> c_int;
    process_vm_readv(p: pid_t => mean, a: *const iovec, n: c_ulong, b: *const iovec, m: c_ulong, f: c_ulong) -> ssize_t; process_vm_writev(p: pid_t => mean, a: *const iovec, n: c_ulong, b: *const iovec, m: c_ulong, f: c_ulong) -> ssize_t;
}
/// Whose rights somebody asks for or gives up stands in front of them. For itself it may as well say nothing there, and nobody may say anybody else.
#[cfg(target_os = "linux")] unsafe fn whose(h: *mut [u32; 2]) { if let (false, Some((t, m))) = (h.is_null(), numbers()) { if (*h)[1] == t as u32 { (*h)[1] = if real!(getpid() -> pid_t)() == m { 0 } else { m as u32 }; } } }
#[cfg(target_os = "linux")] #[no_mangle] pub unsafe extern "C" fn capget(h: *mut [u32; 2], d: *mut c_void) -> c_int { whose(h); real!(capget(*mut [u32; 2], *mut c_void) -> c_int)(h, d) }
#[cfg(target_os = "linux")] #[no_mangle] pub unsafe extern "C" fn capset(h: *mut [u32; 2], d: *const c_void) -> c_int { whose(h); real!(capset(*mut [u32; 2], *const c_void) -> c_int)(h, d) }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn getpriority(k: c_int, p: id_t) -> c_int { real!(getpriority(c_int, id_t) -> c_int)(k as _, mean(p as _) as _) }
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn setpriority(k: c_int, p: id_t, v: c_int) -> c_int { real!(setpriority(c_int, id_t, c_int) -> c_int)(k as _, mean(p as _) as _, v) }
/// The same for whoever asks the system without its library's own words for it.
#[cfg(target_os = "linux")] unsafe fn numbered(n: c_long, a: &mut [c_long; 6]) -> bool {
    match n { SYS_getpid | SYS_gettid => return true, SYS_capget | SYS_capset => whose(a[0] as _), SYS_kill | SYS_tkill | SYS_getpgid | SYS_getsid | SYS_pidfd_open | SYS_sched_setaffinity | SYS_sched_getaffinity | SYS_sched_setscheduler | SYS_sched_getscheduler | SYS_sched_setparam | SYS_sched_getparam | SYS_sched_setattr | SYS_sched_getattr | SYS_prlimit64 | SYS_process_vm_readv | SYS_process_vm_writev | SYS_rt_sigqueueinfo | SYS_get_robust_list | SYS_move_pages | SYS_migrate_pages => a[0] = mean(a[0] as _) as _, SYS_tgkill | SYS_rt_tgsigqueueinfo | SYS_kcmp => { a[0] = mean(a[0] as _) as _; a[1] = mean(a[1] as _) as _; } SYS_perf_event_open | SYS_ioprio_set | SYS_ioprio_get | SYS_setpriority | SYS_getpriority => a[1] = mean(a[1] as _) as _, _ => {} }
    matches!(n, SYS_getpgid | SYS_getsid)
}
/// What the system keeps about processes and threads, by their number.
#[cfg(target_os = "linux")] unsafe fn by_number(p: P8) -> Option<std::ffi::CString> { let s = std::ffi::CStr::from_ptr(p).to_bytes().strip_prefix(b"/proc/")?; let (t, m) = numbers()?; let (t, m) = (t.to_string(), m.to_string()); if !s.split(|c| *c == b'/').any(|x| x == t.as_bytes()) { return None; } let mut o = b"/proc".to_vec(); for x in s.split(|c| *c == b'/') { o.push(b'/'); o.extend_from_slice(if x == t.as_bytes() { m.as_bytes() } else { x }); } std::ffi::CString::new(o).ok() }
/// Who is at the other end of a connection within this computer, and who somebody says to be there. The system does not let anybody say something else.
#[cfg(target_os = "linux")] unsafe fn letters(g: *const msghdr, by: fn(c_int) -> c_int) { if g.is_null() || (*g).msg_control.is_null() || numbers().is_none() { return; } let mut h = CMSG_FIRSTHDR(g); while !h.is_null() { if (*h).cmsg_level == SOL_SOCKET && (*h).cmsg_type == SCM_CREDENTIALS && (*h).cmsg_len as usize >= CMSG_LEN(4) as usize { let p = CMSG_DATA(h) as *mut c_int; p.write_unaligned(by(p.read_unaligned())); } h = CMSG_NXTHDR(g, h); } }
#[cfg(target_os = "linux")] #[no_mangle] pub unsafe extern "C" fn recvmsg(s: c_int, m: *mut msghdr, f: c_int) -> ssize_t { hand(); let r = real!(recvmsg(c_int, *mut msghdr, c_int) -> ssize_t)(s, m, f); if r >= 0 { letters(m, tell); } r }
#[cfg(target_os = "linux")] #[no_mangle] pub unsafe extern "C" fn sendmsg(s: c_int, m: *const msghdr, f: c_int) -> ssize_t { hand(); letters(m, mean); let r = real!(sendmsg(c_int, *const msghdr, c_int) -> ssize_t)(s, m, f); letters(m, tell); r }
#[cfg(target_os = "linux")] #[no_mangle] pub unsafe extern "C" fn getsockopt(s: c_int, l: c_int, o: c_int, v: *mut c_void, n: *mut socklen_t) -> c_int { let r = real!(getsockopt(c_int, c_int, c_int, *mut c_void, *mut socklen_t) -> c_int)(s, l, o, v, n); if r == 0 && l == SOL_SOCKET && o == SO_PEERCRED && *n >= 4 { *(v as *mut c_int) = tell(*(v as *const c_int)); } r }
