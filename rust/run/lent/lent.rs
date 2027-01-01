// What midair lends to a program that asks the system by itself: a piece of code that lies in its memory and tells it its chance and its time, so that it
// does not have to go over to midair each time. It knows nothing but the system: no library, and nothing that has to be started first.
#![no_std] #![allow(dead_code, unused_imports, deprecated)] #![deny(improper_ctypes_definitions)]
extern crate core as std;
use std::{arch::asm, cell::UnsafeCell, prelude::rust_2021::*, sync::atomic::{Ordering::*, *}};
include!("../../outside/src/world.rs"); include!("said.rs");
#[panic_handler] fn never(_: &std::panic::PanicInfo) -> ! { loop { std::hint::spin_loop(); } }
// The compiler may want these for what it makes of the rest. They must not become a call of themselves.
#[no_mangle] unsafe extern "C" fn memcpy(to: *mut u8, from: *const u8, n: usize) -> *mut u8 { for i in 0..n { to.add(i).write_volatile(*from.add(i)); } to }
#[no_mangle] unsafe extern "C" fn memset(to: *mut u8, v: i32, n: usize) -> *mut u8 { for i in 0..n { to.add(i).write_volatile(v as u8); } to }
#[cfg_attr(target_arch = "aarch64", repr(C, align(65536)))] #[cfg_attr(not(target_arch = "aarch64"), repr(C, align(4096)))] struct Here(UnsafeCell<Lent>); unsafe impl Sync for Here {}
/// Midair fills this in. In a child that a process splits off there is nothing here: it asks midair, which knows that it is somebody else.
#[no_mangle] static midair_lent: Here = Here(UnsafeCell::new(NOTHING));
#[inline(always)] fn here() -> &'static Lent { unsafe { &*(&raw const midair_lent as *const Lent) } }

#[cfg(target_arch = "x86_64")] #[inline(always)] unsafe fn ask(n: usize, a: [usize; 6]) -> isize { let r; asm!("syscall", inlateout("rax") n => r, in("rdi") a[0], in("rsi") a[1], in("rdx") a[2], in("r10") a[3], in("r8") a[4], in("r9") a[5], lateout("rcx") _, lateout("r11") _); r }
#[cfg(target_arch = "aarch64")] #[inline(always)] unsafe fn ask(n: usize, a: [usize; 6]) -> isize { let r; asm!("svc #0", in("x8") n, inlateout("x0") a[0] => r, in("x1") a[1], in("x2") a[2], in("x3") a[3], in("x4") a[4], in("x5") a[5]); r }
#[cfg(target_arch = "riscv64")] #[inline(always)] unsafe fn ask(n: usize, a: [usize; 6]) -> isize { let r; asm!("ecall", in("a7") n, inlateout("a0") a[0] => r, in("a1") a[1], in("a2") a[2], in("a3") a[3], in("a4") a[4], in("a5") a[5]); r }
#[cfg(target_arch = "x86_64")] mod nr { pub const RANDOM: usize = 318; pub const OPEN: usize = 257; pub const OPEN2: usize = 437; pub const MAP: usize = 9; pub const CLOSE: usize = 3; pub const GUARD: usize = 10; pub const ADVISE: usize = 28; pub const CLOCK: usize = 228; }
#[cfg(not(target_arch = "x86_64"))] mod nr { pub const RANDOM: usize = 278; pub const OPEN: usize = 56; pub const OPEN2: usize = 437; pub const MAP: usize = 222; pub const CLOSE: usize = 57; pub const GUARD: usize = 226; pub const ADVISE: usize = 233; pub const CLOCK: usize = 113; }

/// Runs once, before the program's first step, and then stops for midair.
#[no_mangle] unsafe extern "C" fn midair_begin(base: usize, from: usize, to: usize) -> ! {
    let l = &mut *(&raw const midair_lent as *mut Lent);
    let open = |d: isize, name: *const u8, how: usize| -> isize { let h = [how as u64 | 0o2000000, 0, 0]; let r = ask(nr::OPEN2, [d as usize, name as usize, h.as_ptr() as usize, 24, 0, 0]); if r == -38 { ask(nr::OPEN, [d as usize, name as usize, h[0] as usize, 0, 0, 0]) } else { r } };
    let dir = open(-100, l.dir.as_ptr(), 0o10000000); let map = |name: &[u8], n: usize, write: bool| -> usize { let f = open(dir, name.as_ptr(), if write { 2 } else { 0 }); if f < 0 { return 0; } let r = ask(nr::MAP, [0, n, if write { 3 } else { 1 }, 1, f as usize, 0]); ask(nr::CLOSE, [f as usize, 0, 0, 0, 0, 0]); if (-4095..0).contains(&r) { 0 } else { r as usize } };
    let (world, own, old) = (map(b"world\0", size_of::<World>(), true), map(b"asked\0", size_of::<Book>(), true), map(b"before\0", size_of::<Book>(), false)); ask(nr::CLOSE, [dir as usize, 0, 0, 0, 0, 0]);
    // What is only for this process is wiped in a child, and lies in pieces of memory of its own.
    if world != 0 && own != 0 && ask(nr::GUARD, [base + from, to - from, 3, 0, 0, 0]) == 0 && ask(nr::ADVISE, [&raw const midair_lent as usize, size_of::<Here>(), 18, 0, 0, 0]) == 0 { l.world = world as u64; l.own = own as u64; l.old = old as u64; l.ready = 1; }
    #[cfg(target_arch = "x86_64")] asm!("int3"); #[cfg(target_arch = "aarch64")] asm!("brk #0"); #[cfg(target_arch = "riscv64")] asm!("ebreak"); loop {}
}
/// Chance, in the shape in which the system itself offers it. It needs nothing of what a caller has to keep for the system's own.
#[no_mangle] unsafe extern "C" fn midair_getrandom(to: *mut u8, n: usize, how: u32, state: *mut u32, size: usize) -> isize {
    if size == usize::MAX { if n != 0 || !to.is_null() || how != 0 || state.is_null() { return -22; } for i in 0..16 { state.add(i).write(match i { 0 => 64, 1 => 3, 2 => 0x22, _ => 0 }); } return 0; }
    let l = here(); if l.ready == 0 || n > 1 << 16 { return ask(nr::RANDOM, [to as usize, n, how as usize, 0, 0, 0]); } if n == 0 { return 0; }
    let w = &*(l.world as *const World); Books { own: l.own as _, old: l.old as _ }.chance(w, l.who, 1, (&*(&raw const l.asked as *const AtomicU64)).fetch_add(1, SeqCst), 0, 0, std::slice::from_raw_parts_mut(to, n)); n as isize
}
/// The clock of a program that lives through something again: the real one, less how far the program is behind.
#[no_mangle] unsafe extern "C" fn midair_clock(c: u32, t: *mut i64) -> i32 {
    let l = here(); if l.ready == 0 || l.clock == 0 { return ask(nr::CLOCK, [c as usize, t as usize, 0, 0, 0, 0]) as i32; } let r = std::mem::transmute::<usize, unsafe extern "C" fn(u32, *mut i64) -> i32>(l.clock as usize)(c, t); if r != 0 || !matches!(c, 0 | 1 | 4 | 5 | 6 | 7) { return r; }
    let n = *t * 1_000_000_000 + *t.add(1) - (*(l.world as *const World)).lag.load(SeqCst); *t = n.div_euclid(1_000_000_000); *t.add(1) = n.rem_euclid(1_000_000_000); 0
}
