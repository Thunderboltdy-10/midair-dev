// ---- What the processor itself can tell a program without anybody else knowing. Chance is the one thing of that kind that programs live by, so the
// processor is made to look like one that has no chance to give. Whoever wants some then asks the system, where midair hears it.
#[cfg(target_arch = "aarch64")] #[no_mangle] pub unsafe extern "C" fn getauxval(k: c_ulong) -> c_ulong { let r = real!(getauxval(c_ulong) -> c_ulong)(k); if k == 26 && world().is_some() { r & !(1 << 16) } else { r } }
#[cfg(all(target_arch = "x86_64", target_env = "gnu"))] use trap::{plain, wishes, no_chance};
#[cfg(all(target_arch = "x86_64", target_env = "gnu"))] mod trap {
    //! On this processor a program asks `cpuid` what there is. The system can have that end in a signal, and here it is answered. The signal is shared
    //! with the program: what it wants done with it is kept, and done for everything else that ends so.
    use super::*; use std::arch::asm;
    /// Lets this thread ask the processor directly, or not. Not every processor can keep it from that.
    unsafe fn open(on: bool) -> bool { let r: isize; asm!("syscall", inlateout("rax") SYS_arch_prctl as isize => r, in("rdi") 0x1012, in("rsi") on as usize, lateout("rcx") _, lateout("r11") _, options(nostack)); r == 0 }
    static ON: AtomicU32 = AtomicU32::new(0); static LOCK: AtomicU32 = AtomicU32::new(0); 
    /// What the program wants done, the way the system itself writes it down.
    #[repr(C)] #[derive(Clone, Copy)] struct Wants { to: usize, flags: u64, back: u64, mask: u64 } static mut WANTS: Wants = Wants { to: 0, flags: 0, back: 0, mask: 0 };
    include!("length.rs");
    /// Not every processor can be made to keep still about what it can do. There, the places in the program where it is asked for chance itself are
    /// made to end in the same signal: they are looked for in every part that comes in, and read from the start of their function, so that nothing
    /// is taken for one that only looks like it.
    pub unsafe fn no_chance() { if ON.load(SeqCst) != 2 { return; } static ADDS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0); static SEEN: [AtomicU64; 1024] = [const { AtomicU64::new(0) }; 1024];
        unsafe extern "C" fn one(i: *mut dl_phdr_info, _: size_t, _: *mut c_void) -> c_int { let i = &*i; if i.dlpi_adds == ADDS.load(SeqCst) { return 1; } let l = std::slice::from_raw_parts(i.dlpi_phdr, i.dlpi_phnum as usize); let table = l.iter().find(|p| p.p_type == PT_GNU_EH_FRAME).map_or(0, |p| i.dlpi_addr + p.p_vaddr); let me = l.as_ptr() as u64; let Some(free) = SEEN.iter().find(|x| { let x = x.load(SeqCst); x == 0 || x == me }) else { return 0 }; if free.swap(me, SeqCst) != 0 { return 0; }
            let h = table as *const u8; let told = table != 0 && *h == 1 && *h.add(2) == 3 && *h.add(3) == 0x3b; let past = if !told { 0 } else { match *h.add(1) & 15 { 0 | 4 | 12 => 8, 2 | 10 => 2, _ => 4 } }; let n = if told { (h.add(4 + past) as *const u32).read_unaligned() as usize } else { 0 }; let row = |k: usize| (table as i64 + (h.add(8 + past + 8 * k) as *const i32).read_unaligned() as i64) as u64;
            for p in l.iter().filter(|p| p.p_type == PT_LOAD && p.p_flags & PF_X != 0) { let (from, size) = (i.dlpi_addr + p.p_vaddr, p.p_memsz as usize); let b = std::slice::from_raw_parts(from as *const u8, size); let mut k = 0;
                while k + 3 <= size { let at = memchr(b[k..].as_ptr() as _, 0xc7, size - k - 1) as usize; if at == 0 { break; } k = at - from as usize + 1; if k < 2 || b[k - 2] != 0x0f || b[k] < 0xf0 { continue; } let here = from + k as u64 - 2;
                    let end = k + 1;
                    // Whether whoever reads from `c` on comes to it, as an instruction of its own.
                    let comes = |mut c: usize| { while c < end { let m = length(&b[c..])?; if c + m == end { return Some(b[c..end - 3].iter().all(|x| *x == 0x66 || x & 0xf0 == 0x40)); } c += m; } Some(false) };
                    let (mut a, mut z) = (0, n); while a < z { let m = (a + z) / 2; if row(m) <= here { a = m + 1; } else { z = m; } }
                    // Where nothing says where functions start, all who start a little before it have to come to it: they fall into step after a few instructions.
                    let yes = if a > 0 { let c = row(a - 1).wrapping_sub(from) as usize; c < end && comes(c) == Some(true) } else { let (mut all, mut some) = (0, 0); for c in end.saturating_sub(99)..end.saturating_sub(35) { if let Some(y) = comes(c) { all += 1; some += y as u32; } } all > 40 && some == all };
                    if yes { let page = here & !4095; if mprotect(page as _, 4096, PROT_READ | PROT_WRITE | PROT_EXEC) == 0 { (*(here as *const std::sync::atomic::AtomicU8)).store(0xf4, SeqCst); mprotect(page as _, 4096, PROT_READ | PROT_EXEC); } } } } 0 }
        unsafe extern "C" fn count(i: *mut dl_phdr_info, _: size_t, _: *mut c_void) -> c_int { ADDS.store((*i).dlpi_adds, SeqCst); 1 } if dl_iterate_phdr(Some(one), std::ptr::null_mut()) == 0 { dl_iterate_phdr(Some(count), std::ptr::null_mut()); } }
    /// Whether it stopped at one of those, and then the chance that it asked for.
    unsafe fn asked(r: &mut [greg_t; 23]) -> bool { let at = r[REG_RIP as usize] as *const u8; let (mut k, mut short, mut rex) = (0, false, 0); loop { match *at.add(k) { 0x66 => short = true, b if b & 0xf0 == 0x40 => rex = b, 0xf4 => break, _ => return false } k += 1; if k > 4 { return false; } } let m = *at.add(k + 2); if *at.add(k + 1) != 0xc7 || m < 0xf0 { return false; }
        const WHERE: [c_int; 16] = [REG_RAX, REG_RCX, REG_RDX, REG_RBX, REG_RSP, REG_RBP, REG_RSI, REG_RDI, REG_R8, REG_R9, REG_R10, REG_R11, REG_R12, REG_R13, REG_R14, REG_R15]; let to = &mut r[WHERE[(m & 7 | (rex & 1) << 3) as usize] as usize]; let mut b = [0u8; 8]; chance(&mut b, at as usize); let v = i64::from_ne_bytes(b); *to = if rex & 8 != 0 { v } else if short { *to & !0xffff | v & 0xffff } else { v & 0xffff_ffff };
        r[REG_EFL as usize] = r[REG_EFL as usize] & !0x8d5 | 1; r[REG_RIP as usize] += k as i64 + 3; true }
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
        if (*i).si_code == 128 && ON.load(SeqCst) == 2 && asked(r) { return; }
        let k = WANTS; let w = up(&k); if w.sa_sigaction == SIG_DFL || w.sa_sigaction == SIG_IGN { let mut d: sigaction = std::mem::zeroed(); d.sa_sigaction = w.sa_sigaction; act()(s, &d, std::ptr::null_mut()); if (*i).si_code <= 0 { real!(raise(c_int) -> c_int)(s); } return; }
        if w.sa_flags & SA_RESETHAND != 0 { WANTS.to = SIG_DFL; }
        let mask = real!(pthread_sigmask(c_int, *const sigset_t, *mut sigset_t) -> c_int); mask(SIG_BLOCK, &w.sa_mask, std::ptr::null_mut()); if w.sa_flags & SA_NODEFER != 0 { let mut m: sigset_t = std::mem::zeroed(); sigaddset(&mut m, s); mask(SIG_UNBLOCK, &m, std::ptr::null_mut()); }
        if w.sa_flags & SA_SIGINFO != 0 { std::mem::transmute::<usize, extern "C" fn(c_int, *mut siginfo_t, *mut c_void)>(w.sa_sigaction)(s, i, c) } else { std::mem::transmute::<usize, extern "C" fn(c_int)>(w.sa_sigaction)(s) }
    } }
    /// Asks the system itself about the signal, and tells midair where the program's wish is kept.
    unsafe fn ask(new: usize, old: *mut Wants) { let _r: isize; asm!("syscall", inlateout("rax") SYS_rt_sigaction as isize => _r, in("rdi") SIGSEGV as usize, in("rsi") new, in("rdx") old, in("r10") 8, in("r8") if new != 0 { MARK } else { 0 }, in("r9") &raw const WANTS, lateout("rcx") _, lateout("r11") _, options(nostack)); }
    pub unsafe fn wishes() { let mut k = Wants { to: 0, flags: 0, back: 0, mask: 0 }; ask(0, &mut k); ask(&k as *const _ as usize, std::ptr::null_mut()); }
    pub unsafe fn plain() { let mut was: sigaction = std::mem::zeroed(); act()(SIGSEGV, std::ptr::null(), &mut was); WANTS = down(&was); if ours(SA_ONSTACK) == 0 { if env(c"MIDAIR_OPEN").is_none() && open(false) { if env(c"MIDAIR_RAW").is_none() { ON.store(1, SeqCst); } else { wishes(); } } else { ON.store(2, SeqCst); no_chance(); } } }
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
