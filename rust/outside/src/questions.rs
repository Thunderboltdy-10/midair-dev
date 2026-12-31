// ---- What the program may ask without midair. Midair itself and its part in the program are both built from this very file.

/// When a question goes to midair: always, if it has something in this place, if it waits, but not forever, or if it has this number in this place.
#[derive(Clone, Copy)] enum If { Always, Some(u32), Long(u32), #[allow(dead_code)] Is(u32, u32) }
fn questions(hidden: bool) -> Vec<(c_long, If)> {
    use If::*; let mut l = vec![(SYS_bind, Always), (SYS_listen, Always), (SYS_connect, Always), (SYS_getsockname, Always), (SYS_getpeername, Always), (SYS_accept, Always), (SYS_accept4, Always), (SYS_getrandom, Always), (SYS_openat, Always), (SYS_inotify_init1, Always), (SYS_io_uring_setup, Always), (SYS_inotify_add_watch, Always), (SYS_inotify_rm_watch, Always), (SYS_execve, Always), (SYS_unlinkat, Always), (SYS_renameat2, Always), (SYS_linkat, Always), (SYS_mkdirat, Always), (SYS_truncate, Always), (SYS_symlinkat, Always), (SYS_fchmodat, Always), (SYS_utimensat, Always)];
    #[cfg(any(target_arch = "x86_64", target_arch = "aarch64"))] l.push((SYS_renameat, Always)); #[cfg(target_arch = "x86_64")] l.extend([(SYS_open, Always), (SYS_inotify_init, Always), (SYS_unlink, Always), (SYS_rename, Always), (SYS_link, Always), (SYS_mkdir, Always), (SYS_rmdir, Always), (SYS_symlink, Always), (SYS_chmod, Always), (SYS_rt_sigaction, Is(0, SIGSEGV as u32))]);
    if hidden { l.extend([(SYS_clock_gettime, Always), (SYS_gettimeofday, Always), (SYS_nanosleep, Always), (SYS_clock_nanosleep, Always), (SYS_futex, Some(3)), (SYS_epoll_pwait, Long(3)), (SYS_epoll_pwait2, Some(3)), (SYS_ppoll, Some(2)), (SYS_newfstatat, Always), (SYS_statx, Always), (SYS_faccessat, Always), (SYS_faccessat2, Always), (SYS_getdents64, Always), (SYS_readlinkat, Always), (SYS_getcwd, Always), (SYS_chdir, Always)]);
        #[cfg(target_arch = "x86_64")] l.extend([(SYS_time, Always), (SYS_epoll_wait, Long(3)), (SYS_poll, Long(2)), (SYS_stat, Always), (SYS_lstat, Always), (SYS_access, Always), (SYS_readlink, Always)]); } l
}
#[cfg(target_arch = "x86_64")] const ARCH: u32 = 0xc000_003e; #[cfg(target_arch = "aarch64")] const ARCH: u32 = 0xc000_00b7; #[cfg(target_arch = "riscv64")] const ARCH: u32 = 0xc000_00f3;
/// `library`: where the code lies whose questions midair answers in the program itself, if there is any. Only what is asked from elsewhere comes to midair then,
/// and which program is to be started.
fn filter(hidden: bool, library: &[(u64, u64)]) -> Vec<sock_filter> {
    let s = |code: u32, k: u32| sock_filter { code: code as u16, jt: 0, jf: 0, k }; let j = |code: u32, k: u32, jt: u8, jf: u8| sock_filter { code: (BPF_JMP | code | BPF_K) as u16, jt, jf, k }; let load = |at: u32| s(BPF_LD | BPF_W | BPF_ABS, at); let (yes, no) = (s(BPF_RET | BPF_K, 0x7fc0_0000), s(BPF_RET | BPF_K, 0x7fff_0000));
    let mut p = vec![load(4), j(BPF_JEQ, ARCH, 1, 0), no];
    if !library.is_empty() { p.extend([load(0), j(BPF_JEQ, SYS_execve as u32, 0, 1), yes, load(48), j(BPF_JEQ, crate::MARK as u32, 0, 1), yes]); for (from, to) in library { p.extend([load(12), j(BPF_JEQ, (from >> 32) as u32, 0, 4), load(8), j(BPF_JGE, *from as u32, 0, 2), j(BPF_JGT, (*to - 1) as u32, 1, 0), no]); } }
    p.push(load(0)); for (nr, when) in questions(hidden) { match when { If::Always => p.extend([j(BPF_JEQ, nr as u32, 0, 1), yes]), If::Some(i) => p.extend([j(BPF_JEQ, nr as u32, 0, 6), load(16 + 8 * i), j(BPF_JEQ, 0, 0, 2), load(20 + 8 * i), j(BPF_JEQ, 0, 1, 0), yes, no]), If::Long(i) => p.extend([j(BPF_JEQ, nr as u32, 0, 5), load(16 + 8 * i), j(BPF_JEQ, 0, 2, 0), j(BPF_JGE, 1 << 31, 1, 0), yes, no]), If::Is(i, v) => p.extend([j(BPF_JEQ, nr as u32, 0, 4), load(16 + 8 * i), j(BPF_JEQ, v, 0, 1), yes, no]) } } p.push(no); p
}
