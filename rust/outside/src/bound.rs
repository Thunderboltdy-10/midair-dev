// Some programs load libraries in such a way that these look for what they need in the system first, and only then at what the program was started
// with. They would get past midair. So whatever such a library was given from the system is changed to midair's own, where midair has the same thing.
// For everybody else loading stays as it is: the system looks at who asks, so midair must not come in between.
static REAL_DLOPEN: AtomicPtr<c_void> = AtomicPtr::new(std::ptr::null_mut());
#[no_mangle] #[unsafe(naked)] pub unsafe extern "C" fn dlopen(p: P8, f: c_int) -> *mut c_void {
    #[cfg(target_arch = "x86_64")] std::arch::naked_asm!("test esi, 8", "jnz 1f", "mov rax, [rip + {r}]", "test rax, rax", "jz 1f", "jmp rax", "1: jmp {b}", r = sym REAL_DLOPEN, b = sym rebind);
    #[cfg(target_arch = "aarch64")] std::arch::naked_asm!("tbnz w1, #3, 1f", "adrp x9, {r}", "ldr x9, [x9, :lo12:{r}]", "cbz x9, 1f", "br x9", "1: b {b}", r = sym REAL_DLOPEN, b = sym rebind);
    #[cfg(target_arch = "riscv64")] std::arch::naked_asm!("andi t0, a1, 8", "bnez t0, 1f", "lla t1, {r}", "ld t1, 0(t1)", "beqz t1, 1f", "jr t1", "1: tail {b}", r = sym REAL_DLOPEN, b = sym rebind);
}
unsafe extern "C" fn count(_: *mut dl_phdr_info, _: size_t, n: *mut c_void) -> c_int { *(n as *mut usize) += 1; 0 }
struct Bind_ { skip: usize, own: *mut c_void, from: usize, to: usize }
unsafe extern "C" fn rebind(p: P8, f: c_int) -> *mut c_void {
    let real = real!(dlopen(P8, c_int) -> *mut c_void); if f & RTLD_DEEPBIND == 0 || world().is_none() { return real(p, f); }
    let mut n = 0usize; dl_iterate_phdr(Some(count), &mut n as *mut _ as _); let r = real(p, f); if r.is_null() { return r; }
    let e = *errno(); let mut i: Dl_info = std::mem::zeroed(); if dladdr(rebind as *const () as _, &mut i) != 0 { let own = real(i.dli_fname, RTLD_NOW | RTLD_NOLOAD); if !own.is_null() { let from = i.dli_fbase as usize; let mut b = Bind_ { skip: n, own, from, to: from }; dl_iterate_phdr(Some(size), &mut b as *mut _ as _); dl_iterate_phdr(Some(change), &mut b as *mut _ as _); dlclose(own); } } *errno() = e; r
}
unsafe fn parts<'a>(i: *mut dl_phdr_info) -> &'a [Elf64_Phdr] { std::slice::from_raw_parts((*i).dlpi_phdr as *const Elf64_Phdr, (*i).dlpi_phnum as usize) }
unsafe extern "C" fn size(i: *mut dl_phdr_info, _: size_t, b: *mut c_void) -> c_int { let b = &mut *(b as *mut Bind_); if (*i).dlpi_addr as usize != b.from { return 0; } b.to = parts(i).iter().filter(|p| p.p_type == PT_LOAD).map(|p| b.from + (p.p_vaddr + p.p_memsz) as usize).max().unwrap_or(b.from); 1 }
#[cfg(target_arch = "x86_64")] const KINDS: [u32; 3] = [1, 6, 7]; #[cfg(target_arch = "aarch64")] const KINDS: [u32; 3] = [257, 1025, 1026]; #[cfg(target_arch = "riscv64")] const KINDS: [u32; 3] = [2, 2, 5];
unsafe extern "C" fn change(i: *mut dl_phdr_info, _: size_t, b: *mut c_void) -> c_int {
    let b = &mut *(b as *mut Bind_); if b.skip > 0 { b.skip -= 1; return 0; } let base = (*i).dlpi_addr as usize; if base == b.from { return 0; } let l = parts(i); let Some(d) = l.iter().find(|p| p.p_type == PT_DYNAMIC) else { return 0 }; let mut d = (base + d.p_vaddr as usize) as *const [usize; 2];
    let at = |v: usize| if v < base { base + v } else { v }; let (mut names, mut syms, mut a, mut an, mut j, mut jn) = (0, 0, 0, 0, 0, 0); while (*d)[0] != 0 { let v = (*d)[1]; match (*d)[0] { 5 => names = at(v), 6 => syms = at(v), 7 => a = at(v), 8 => an = v, 23 => j = at(v), 2 => jn = v, _ => {} } d = d.add(1); } if names == 0 || syms == 0 { return 0; }
    let shut = l.iter().find(|p| p.p_type == PT_GNU_RELRO).map(|p| { let page = sysconf(_SC_PAGESIZE) as usize; let f = (base + p.p_vaddr as usize) & !(page - 1); (f, ((base + (p.p_vaddr + p.p_memsz) as usize) & !(page - 1)).saturating_sub(f)) }).filter(|s| s.1 > 0); let mut open = false;
    for (t, n) in [(a, an), (j, jn)] { if t == 0 { continue; } for k in 0..n / 24 {
        let [to, what, more] = *((t + k * 24) as *const [usize; 3]); if !KINDS.contains(&(what as u32)) || more != 0 { continue; } let s = &*((syms + (what >> 32) * 24) as *const Elf64_Sym); if s.st_shndx != 0 { continue; } let own = dlsym(b.own, (names + s.st_name as usize) as P8) as usize; if own < b.from || own >= b.to { continue; }
        let to = base + to; if let Some((f, n)) = shut { if !open && to >= f && to < f + n { if mprotect(f as _, n, PROT_READ | PROT_WRITE) != 0 { continue; } open = true; } } *(to as *mut usize) = own;
    } }
    if let (true, Some((f, n))) = (open, shut) { mprotect(f as _, n, PROT_READ); } 0
}
