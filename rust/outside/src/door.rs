//! On a Mac no function can take the place of one that a program carries inside itself, because nobody asks for it by name there. The processor can stop
//! at a few places, though, without a change to the program: whoever comes to one is given midair's answer and goes on behind it.
use super::*; use std::sync::atomic::AtomicUsize;
const MOST: usize = if cfg!(target_arch = "x86_64") { 4 } else { 6 };
static AT: [(AtomicU64, AtomicUsize); MOST] = [const { (AtomicU64::new(0), AtomicUsize::new(0)) }; MOST]; static WANTS: [AtomicU64; 3] = [const { AtomicU64::new(0) }; 3];
/// The names, and which of what they are asked is where to put it and how much.
const NAMES: [(&std::ffi::CStr, usize); 4] = [(c"RAND_bytes", 0), (c"RAND_priv_bytes", 0), (c"RAND_bytes_ex", 1), (c"RAND_priv_bytes_ex", 1)];
type Hook = unsafe extern "C" fn(c_uint, pthread_t, *mut c_void, size_t); static BEFORE: AtomicUsize = AtomicUsize::new(0);
extern "C" { fn thread_set_state(t: mach_port_t, flavor: c_int, s: *const u32, n: c_uint) -> c_int; fn pthread_introspection_hook_install(h: Hook) -> Option<Hook>; fn _dyld_register_func_for_add_image(f: extern "C" fn(*const mach_header, isize)); fn mach_port_deallocate(t: mach_port_t, p: mach_port_t) -> c_int; }

/// Has a thread stop at the places.
unsafe fn stop(t: mach_port_t) { #[cfg(target_arch = "aarch64")] { let mut s = [0u64; 65]; for (i, a) in AT.iter().enumerate() { let a = a.0.load(SeqCst); if a != 0 { s[i] = a; s[16 + i] = 0x1e5; } } thread_set_state(t, 15, s.as_ptr() as _, 130); }
    #[cfg(target_arch = "x86_64")] { let mut s = [0u64; 8]; for (i, a) in AT.iter().enumerate() { let a = a.0.load(SeqCst); if a != 0 { s[i] = a; s[7] |= 1 << (2 * i); } } thread_set_state(t, 11, s.as_ptr() as _, 16); } }
pub unsafe fn me() { if AT[0].0.load(SeqCst) != 0 { stop(pthread_mach_thread_np(pthread_self())); } }
unsafe extern "C" fn born(e: c_uint, t: pthread_t, a: *mut c_void, n: size_t) { if e == 2 { me(); } let b = BEFORE.load(SeqCst); if b != 0 { std::mem::transmute::<usize, Hook>(b)(e, t, a, n); } }
#[allow(deprecated)] unsafe fn all() { let mut l = std::ptr::null_mut(); let mut n = 0; if task_threads(mach_task_self(), &mut l, &mut n) != 0 { return; } for i in 0..n as usize { let t = *l.add(i); stop(t); mach_port_deallocate(mach_task_self(), t); } vm_deallocate(mach_task_self(), l as _, n as usize * 4); }

/// A part of the program has come in: whether it holds one of the names.
extern "C" fn came(h: *const mach_header, _: isize) { unsafe { let mut d: Dl_info = std::mem::zeroed(); if dladdr(h as _, &mut d) == 0 || d.dli_fname.is_null() { return; } let p = std::ffi::CStr::from_ptr(d.dli_fname).to_bytes(); if p.starts_with(b"/usr/lib/") || p.starts_with(b"/System/") || p.ends_with(b"libmidair_outside.dylib") || p.ends_with(b"libmidair_door.dylib") { return; }
    let own = dlopen(d.dli_fname, RTLD_NOLOAD | RTLD_LAZY | RTLD_FIRST); let mut new = false;
    for (name, skip) in NAMES { let mut a = std::ptr::null_mut(); for from in [own, RTLD_MAIN_ONLY] { if !from.is_null() { a = dlsym(from, name.as_ptr()); if !a.is_null() { break; } } } let a = a as u64; if a == 0 || AT.iter().any(|x| x.0.load(SeqCst) == a) { continue; }
        if let Some(x) = AT.iter().find(|x| x.0.load(SeqCst) == 0) { x.1.store(skip, SeqCst); x.0.store(a, SeqCst); new = true; } }
    if !own.is_null() { dlclose(own); } if new { if WANTS[2].swap(1, SeqCst) == 0 { ours(); let b = pthread_introspection_hook_install(born); BEFORE.store(b.map_or(0, |b| b as usize), SeqCst); } all(); } } }
pub unsafe fn watch() { _dyld_register_func_for_add_image(came); }

unsafe fn ours() { let mut a: sigaction = std::mem::zeroed(); a.sa_sigaction = on as extern "C" fn(c_int, *mut siginfo_t, *mut c_void) as usize; a.sa_flags = SA_SIGINFO | SA_ONSTACK | SA_RESTART; let mut o: sigaction = std::mem::zeroed(); libc::sigaction(SIGTRAP, &a, &mut o); WANTS[0].store(o.sa_sigaction as u64, SeqCst); WANTS[1].store(o.sa_flags as u32 as u64, SeqCst); }
extern "C" fn on(s: c_int, i: *mut siginfo_t, c: *mut c_void) { unsafe {
    let r = &mut (*(*(c as *mut ucontext_t)).uc_mcontext).__ss;
    #[cfg(target_arch = "aarch64")] let (at, asked) = (r.__pc, [r.__x[0], r.__x[1], r.__x[2]]); #[cfg(target_arch = "x86_64")] let (at, asked) = (r.__rip, [r.__rdi, r.__rsi, r.__rdx]);
    if let Some(x) = AT.iter().find(|x| x.0.load(SeqCst) == at) { let k = x.1.load(SeqCst); let n = if k == 0 { (asked[k + 1] as i32).max(0) as usize } else { asked[k + 1] as usize }; if n > 0 { chance(std::slice::from_raw_parts_mut(asked[k] as *mut u8, n), 0); }
        #[cfg(target_arch = "aarch64")] { r.__x[0] = 1; r.__pc = r.__lr; } #[cfg(target_arch = "x86_64")] { r.__rax = 1; r.__rip = *(r.__rsp as *const u64); r.__rsp += 8; } return; }
    let (to, flags) = (WANTS[0].load(SeqCst) as usize, WANTS[1].load(SeqCst) as c_int); if to == SIG_IGN { return; } if to == SIG_DFL { libc::signal(s, SIG_DFL); raise(s); return; }
    if flags & SA_SIGINFO != 0 { std::mem::transmute::<usize, extern "C" fn(c_int, *mut siginfo_t, *mut c_void)>(to)(s, i, c) } else { std::mem::transmute::<usize, extern "C" fn(c_int)>(to)(s) }
} }
fn held(s: c_int) -> bool { s == SIGTRAP && WANTS[2].load(SeqCst) != 0 }
pub unsafe extern "C" fn action(s: c_int, n: *const sigaction, o: *mut sigaction) -> c_int { if !held(s) { return libc::sigaction(s, n, o); } if !o.is_null() { *o = std::mem::zeroed(); (*o).sa_sigaction = WANTS[0].load(SeqCst) as usize; (*o).sa_flags = WANTS[1].load(SeqCst) as c_int; } if !n.is_null() { WANTS[0].store((*n).sa_sigaction as u64, SeqCst); WANTS[1].store((*n).sa_flags as u32 as u64, SeqCst); } 0 }
pub unsafe extern "C" fn signal(s: c_int, h: sighandler_t) -> sighandler_t { if !held(s) { return libc::signal(s, h); } WANTS[1].store(0, SeqCst); WANTS[0].swap(h as u64, SeqCst) as sighandler_t }
unsafe fn but(n: *const sigset_t, how: c_int, m: &mut sigset_t) -> *const sigset_t { if n.is_null() || how == SIG_UNBLOCK || !held(SIGTRAP) { return n; } *m = *n; sigdelset(m, SIGTRAP); m }
pub unsafe extern "C" fn threadmask(how: c_int, n: *const sigset_t, o: *mut sigset_t) -> c_int { let mut m = std::mem::zeroed(); libc::pthread_sigmask(how, but(n, how, &mut m), o) }
pub unsafe extern "C" fn mask(how: c_int, n: *const sigset_t, o: *mut sigset_t) -> c_int { let mut m = std::mem::zeroed(); libc::sigprocmask(how, but(n, how, &mut m), o) }
