// ---- Programs that ask the system with instructions of their own, but use its library as well

/// What the library asks is answered here, as ever. The system hands midair the few questions that matter if they come from anywhere else.
mod own { use super::*; #[allow(dead_code)] mod questions { use libc::*; #[allow(unused_imports)] use crate::*; include!("questions.rs"); pub(super) fn those(hidden: bool, told: u32, l: &[(u64, u64)]) -> Vec<sock_filter> { filter(hidden, told, l) } }
    pub unsafe fn ways() { if env(c"MIDAIR_RAW").is_some() || !kind(c"/proc/self/exe".as_ptr(), 2, || ask("own").filter(|a| !a.is_empty()).map(|a| a == "1")) { return; }
        extern "C" fn each(i: *mut dl_phdr_info, _: size_t, l: *mut c_void) -> c_int { unsafe { let (i, l) = (&*i, &mut *(l as *mut Vec<(u64, u64)>)); let n = if i.dlpi_name.is_null() { b"" } else { std::ffi::CStr::from_ptr(i.dlpi_name).to_bytes() }; let n = &n[n.iter().rposition(|c| *c == b'/').map_or(0, |i| i + 1)..]; let me = ways as *const () as u64;
            let all: Vec<(u64, u64)> = (0..i.dlpi_phnum as usize).map(|k| &*i.dlpi_phdr.add(k)).filter(|p| p.p_type == PT_LOAD && p.p_flags & PF_X != 0).map(|p| (i.dlpi_addr + p.p_vaddr, i.dlpi_addr + p.p_vaddr + p.p_memsz)).collect(); if [&b"libc.so"[..], b"libc-", b"ld-", b"libpthread", b"libresolv", b"librt."].iter().any(|x| n.starts_with(x)) || all.iter().any(|(a, b)| (*a..*b).contains(&me)) { l.extend(all); } } 0 }
        let mut l: Vec<(u64, u64)> = vec![]; dl_iterate_phdr(Some(each), &mut l as *mut _ as _); if l.is_empty() || l.iter().any(|(a, b)| a >> 32 != (b - 1) >> 32) { return; }
        let f = real!(syscall(c_long, c_long, c_long, c_long, c_long, c_long, c_long) -> c_long); let mut p = questions::those(again().is_some(), numbers().map_or(0, |n| n.0 as u32), &l); let prog = sock_fprog { len: p.len() as u16, filter: p.as_mut_ptr() }; prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0); let mut s = f(SYS_seccomp, 1, 8 | 32, &prog as *const _ as c_long, 0, 0, 0); if s < 0 { s = f(SYS_seccomp, 1, 8, &prog as *const _ as c_long, 0, 0, 0); } if s < 0 { return; }
        GIFT.set(s as c_int); ask("own"); GIFT.set(-1); shut(s as c_int); OWN_WAYS.store(1, SeqCst); setenv(c"MIDAIR_RAW".as_ptr(), c"1".as_ptr(), 1); #[cfg(all(target_arch = "x86_64", target_env = "gnu"))] wishes();
    }
} use own::ways as own_ways;
