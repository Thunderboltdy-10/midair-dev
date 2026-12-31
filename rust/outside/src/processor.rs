// ---- What the processor itself can tell a program without anybody else knowing. Chance is the one thing of that kind that programs live by, so the
// processor is made to look like one that has no chance to give. Whoever wants some then asks the system, where midair hears it.
#[cfg(target_arch = "aarch64")] #[no_mangle] pub unsafe extern "C" fn getauxval(k: c_ulong) -> c_ulong { let r = real!(getauxval(c_ulong) -> c_ulong)(k); if k == 26 && world().is_some() { r & !(1 << 16) } else { r } }
#[cfg(all(target_arch = "x86_64", target_env = "gnu"))] use trap::{plain, wishes};
#[cfg(all(target_arch = "x86_64", target_env = "gnu"))] mod trap {
    //! On this processor a program asks `cpuid` what there is. The system can have that end in a signal, and here it is answered. The signal is shared
    //! with the program: what it wants done with it is kept, and done for everything else that ends so.
    use super::*; use std::arch::asm;
    /// Lets this thread ask the processor directly, or not. Not every processor can keep it from that.
    unsafe fn open(on: bool) -> bool { let r: isize; asm!("syscall", inlateout("rax") SYS_arch_prctl as isize => r, in("rdi") 0x1012, in("rsi") on as usize, lateout("rcx") _, lateout("r11") _, options(nostack)); r == 0 }
    static ON: AtomicU32 = AtomicU32::new(0); static LOCK: AtomicU32 = AtomicU32::new(0); 
    /// What the program wants done, the way the system itself writes it down.
    #[repr(C)] #[derive(Clone, Copy)] struct Wants { to: usize, flags: u64, back: u64, mask: u64 } static mut WANTS: Wants = Wants { to: 0, flags: 0, back: 0, mask: 0 };
    unsafe fn down(a: &sigaction) -> Wants { Wants { to: a.sa_sigaction, flags: a.sa_flags as u32 as u64, back: 0, mask: *(&a.sa_mask as *const _ as *const u64) } }
    unsafe fn up(w: &Wants) -> sigaction { let mut a: sigaction = std::mem::zeroed(); a.sa_sigaction = w.to; a.sa_flags = w.flags as c_int & !0x0400_0000; *(&mut a.sa_mask as *mut _ as *mut u64) = w.mask; a }
    type Act = unsafe extern "C" fn(c_int, *const sigaction, *mut sigaction) -> c_int;
    unsafe fn act() -> Act { real!(sigaction(c_int, *const sigaction, *mut sigaction) -> c_int) }
    unsafe fn ours(flags: c_int) -> c_int { let mut a: sigaction = std::mem::zeroed(); a.sa_sigaction = on as extern "C" fn(c_int, *mut siginfo_t, *mut c_void) as usize; a.sa_flags = SA_SIGINFO | flags & (SA_ONSTACK | SA_RESTART); act()(SIGSEGV, &a, std::ptr::null_mut()) }
    extern "C" fn on(s: c_int, i: *mut siginfo_t, c: *mut c_void) { unsafe {
        let r = &mut (*(c as *mut ucontext_t)).uc_mcontext.gregs; let at = r[REG_RIP as usize] as *const u8;
        if (*i).si_code == 128 && std::ptr::read_unaligned(at as *const u16) == 0xa20f {
            let (a, k) = (r[REG_RAX as usize] as u32, r[REG_RCX as usize] as u32); open(true); let mut x = std::arch::x86_64::__cpuid_count(a, k); open(false); if a == 1 { x.ecx &= !(1 << 30); } if a == 7 && k == 0 { x.ebx &= !(1 << 18); }
            for (n, v) in [(REG_RAX, x.eax), (REG_RBX, x.ebx), (REG_RCX, x.ecx), (REG_RDX, x.edx)] { r[n as usize] = v as i64; } r[REG_RIP as usize] += 2; return;
        }
        let k = WANTS; let w = up(&k); if w.sa_sigaction == SIG_DFL || w.sa_sigaction == SIG_IGN { let mut d: sigaction = std::mem::zeroed(); d.sa_sigaction = w.sa_sigaction; act()(s, &d, std::ptr::null_mut()); if (*i).si_code <= 0 { real!(raise(c_int) -> c_int)(s); } return; }
        if w.sa_flags & SA_RESETHAND != 0 { WANTS.to = SIG_DFL; }
        let mask = real!(pthread_sigmask(c_int, *const sigset_t, *mut sigset_t) -> c_int); mask(SIG_BLOCK, &w.sa_mask, std::ptr::null_mut()); if w.sa_flags & SA_NODEFER != 0 { let mut m: sigset_t = std::mem::zeroed(); sigaddset(&mut m, s); mask(SIG_UNBLOCK, &m, std::ptr::null_mut()); }
        if w.sa_flags & SA_SIGINFO != 0 { std::mem::transmute::<usize, extern "C" fn(c_int, *mut siginfo_t, *mut c_void)>(w.sa_sigaction)(s, i, c) } else { std::mem::transmute::<usize, extern "C" fn(c_int)>(w.sa_sigaction)(s) }
    } }
    /// Asks the system itself about the signal, and tells midair where the program's wish is kept.
    unsafe fn ask(new: usize, old: *mut Wants) { let _r: isize; asm!("syscall", inlateout("rax") SYS_rt_sigaction as isize => _r, in("rdi") SIGSEGV as usize, in("rsi") new, in("rdx") old, in("r10") 8, in("r8") if new != 0 { MARK } else { 0 }, in("r9") &raw const WANTS, lateout("rcx") _, lateout("r11") _, options(nostack)); }
    pub unsafe fn wishes() { let mut k = Wants { to: 0, flags: 0, back: 0, mask: 0 }; ask(0, &mut k); ask(&k as *const _ as usize, std::ptr::null_mut()); }
    pub unsafe fn plain() { let mut was: sigaction = std::mem::zeroed(); act()(SIGSEGV, std::ptr::null(), &mut was); WANTS = down(&was); if ours(SA_ONSTACK) == 0 { if open(false) { if env(c"MIDAIR_RAW").is_none() { ON.store(1, SeqCst); } else { wishes(); } } else { act()(SIGSEGV, &was, std::ptr::null_mut()); } } }
    fn held(s: c_int) -> bool { s == SIGSEGV && ON.load(Relaxed) != 0 }
    #[no_mangle] pub unsafe extern "C" fn sigaction(s: c_int, n: *const sigaction, o: *mut sigaction) -> c_int {
        if !held(s) { return act()(s, n, o); } while LOCK.swap(1, Acquire) != 0 { std::hint::spin_loop(); } let was = { let k = WANTS; up(&k) }; if !n.is_null() { WANTS = down(&*n); ours((*n).sa_flags); } LOCK.store(0, Release); if !o.is_null() { *o = was; } 0
    }
    #[no_mangle] pub unsafe extern "C" fn __sigaction(s: c_int, n: *const sigaction, o: *mut sigaction) -> c_int { sigaction(s, n, o) }
    unsafe fn simple(s: c_int, h: sighandler_t, flags: c_int) -> sighandler_t { let mut a: sigaction = std::mem::zeroed(); a.sa_sigaction = h; a.sa_flags = flags; if flags & SA_NODEFER == 0 { sigaddset(&mut a.sa_mask, s); } let mut o: sigaction = std::mem::zeroed(); sigaction(s, &a, &mut o); o.sa_sigaction }
    #[no_mangle] pub unsafe extern "C" fn signal(s: c_int, h: sighandler_t) -> sighandler_t { if held(s) { simple(s, h, SA_RESTART) } else { real!(signal(c_int, sighandler_t) -> sighandler_t)(s, h) } }
    #[no_mangle] pub unsafe extern "C" fn bsd_signal(s: c_int, h: sighandler_t) -> sighandler_t { signal(s, h) }
    #[no_mangle] pub unsafe extern "C" fn __sysv_signal(s: c_int, h: sighandler_t) -> sighandler_t { if held(s) { simple(s, h, SA_RESETHAND | SA_NODEFER) } else { real!(__sysv_signal(c_int, sighandler_t) -> sighandler_t)(s, h) } }
    #[no_mangle] pub unsafe extern "C" fn sysv_signal(s: c_int, h: sighandler_t) -> sighandler_t { __sysv_signal(s, h) }
    // While a thread will not hear this signal, the question would end the program. So it always hears it.
    unsafe fn but(n: *const sigset_t, how: c_int, m: &mut sigset_t) -> *const sigset_t { if n.is_null() || how == SIG_UNBLOCK || ON.load(Relaxed) == 0 { return n; } *m = *n; sigdelset(m, SIGSEGV); m }
    #[no_mangle] pub unsafe extern "C" fn pthread_sigmask(how: c_int, n: *const sigset_t, o: *mut sigset_t) -> c_int { let mut m = std::mem::zeroed(); real!(pthread_sigmask(c_int, *const sigset_t, *mut sigset_t) -> c_int)(how, but(n, how, &mut m), o) }
    #[no_mangle] pub unsafe extern "C" fn sigprocmask(how: c_int, n: *const sigset_t, o: *mut sigset_t) -> c_int { let mut m = std::mem::zeroed(); real!(sigprocmask(c_int, *const sigset_t, *mut sigset_t) -> c_int)(how, but(n, how, &mut m), o) }
}
