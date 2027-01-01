// The part for Windows. Every program there, whatever it is written in, asks the system through the same few doors: the functions of ntdll that go to the
// system itself, the clocks, the sources of chance, and the sockets. Midair stands right behind those doors.
use std::ffi::c_void;
use std::sync::atomic::{AtomicI64, AtomicPtr, AtomicU32, AtomicU64, AtomicUsize, Ordering::*};

type H = *mut c_void; type P = *mut c_void; type St = i32;
include!("world.rs"); include!("room.rs"); include!("inject.rs"); include!("length.rs"); include!("ticks.rs"); #[cfg(target_arch = "x86_64")] include!("draws.rs");

#[link(name = "kernel32")] extern "system" {
    fn GetEnvironmentVariableW(n: *const u16, b: *mut u16, k: u32) -> u32; fn ReadFile(f: H, b: P, n: u32, r: *mut u32, o: P) -> i32; fn WriteFile(f: H, b: *const c_void, n: u32, w: *mut u32, o: P) -> i32;
    fn CreateFileMappingW(f: H, a: P, g: u32, hi: u32, lo: u32, n: *const u16) -> H; fn GetLastError() -> u32; fn SetLastError(e: u32); fn VirtualAlloc(a: P, n: usize, t: u32, g: u32) -> P; fn VirtualProtect(a: P, n: usize, g: u32, o: *mut u32) -> i32;
    #[cfg_attr(target_arch = "x86_64", allow(dead_code))] fn FlushInstructionCache(p: H, a: P, n: usize) -> i32; fn GetModuleFileNameW(m: H, b: *mut u16, n: u32) -> u32; fn GetFinalPathNameByHandleW(f: H, b: *mut u16, n: u32, g: u32) -> u32; fn GetFileType(f: H) -> u32; fn GetWindowsDirectoryW(b: *mut u16, n: u32) -> u32; fn GetStdHandle(k: u32) -> H; fn ResumeThread(t: H) -> u32; fn FileTimeToSystemTime(f: *const u64, s: P) -> i32; fn SystemTimeToTzSpecificLocalTime(z: P, a: P, b: P) -> i32; fn GetFileInformationByHandle(f: H, b: P) -> i32; fn CreateThread(a: P, n: usize, f: unsafe extern "system" fn(P) -> u32, p: P, g: u32, i: *mut u32) -> H;
}
#[link(name = "ntdll", kind = "raw-dylib")] extern "system" { fn RtlGetSystemTimePrecise() -> i64; fn NtSetTimerResolution(n: u32, on: u8, was: *mut u32) -> St; fn LdrRegisterDllNotification(f: u32, c: unsafe extern "system" fn(u32, *const Loaded, P), x: P, k: *mut P) -> St; }
/// Opens something without the program's memory being used for it, as the system's own way of opening would: where the program's own things lie must not depend on
/// what midair does. `make` says whether it is made if it is not there. Null, with the reason, if that did not work.
unsafe fn open(p: &str, access: u32, make: bool, more: u32) -> Result<H, St> { #[link(name = "ntdll", kind = "raw-dylib")] extern "system" { fn NtCreateFile(h: *mut H, a: u32, o: *const Attributes, i: P, z: P, f: u32, s: u32, d: u32, c: u32, e: P, n: u32) -> St; }
    let p = p.strip_prefix(r"\\?\").unwrap_or(p); let mut n: Vec<u16> = if let Some(x) = p.strip_prefix(r"\\.\") { format!(r"\??\{x}") } else { format!(r"\??\{p}") }.encode_utf16().collect(); let mut t = Text { n: n.len() as u16 * 2, max: n.len() as u16 * 2, p: n.as_mut_ptr() }; let a = Attributes { n: 48, root: std::ptr::null_mut(), name: &mut t, flags: 0x40, safe: std::ptr::null_mut(), how: std::ptr::null_mut() }; let mut i = [0usize; 2]; let mut h = std::ptr::null_mut();
    let was = IN.replace(true); let r = NtCreateFile(&mut h, access | 0x10_0080, &a, i.as_mut_ptr() as _, std::ptr::null_mut(), 0x80, 7, if make { 3 } else { 1 }, 0x20 | more, std::ptr::null_mut(), 0); IN.set(was); if r < 0 { Err(r) } else { Ok(h) } }
/// Midair's part keeps its things apart from the program's.
struct Store;
const SIZES: [usize; 24] = [16, 32, 48, 64, 96, 128, 192, 256, 384, 512, 768, 1024, 1536, 2048, 3072, 4096, 6144, 8192, 12288, 16384, 24576, 32768, 49152, 65536];
static FREE: [std::sync::atomic::AtomicBool; 24] = [const { std::sync::atomic::AtomicBool::new(false) }; 24]; static mut FIRST: [*mut *mut u8; 24] = [std::ptr::null_mut(); 24]; static mut REST: [(usize, usize); 24] = [(0, 0); 24];
fn held<R>(k: usize, f: impl FnOnce() -> R) -> R { let mut n = 0u32; while FREE[k].swap(true, Acquire) { n += 1; if n > 100 { unsafe { let t = 0i64; NtDelayExecution(0, &t); } } std::hint::spin_loop(); } let r = f(); FREE[k].store(false, Release); r }
#[link(name = "ntdll", kind = "raw-dylib")] extern "system" { fn NtDelayExecution(a: u8, t: *const i64) -> St; fn NtAllocateVirtualMemory(p: H, a: *mut P, z: usize, n: *mut usize, t: u32, g: u32) -> St; fn NtFreeVirtualMemory(p: H, a: *mut P, n: *mut usize, t: u32) -> St; fn NtMapViewOfSection(s: H, p: H, a: *mut P, z: usize, c: usize, o: *mut i64, n: *mut usize, i: u32, t: u32, g: u32) -> St; }
unsafe fn pages(n: usize) -> *mut u8 { let (mut a, mut n) = (std::ptr::null_mut(), n); if NtAllocateVirtualMemory(-1isize as H, &mut a, 0, &mut n, 0x10_3000, 4) < 0 { return std::ptr::null_mut(); } a as *mut u8 }
#[allow(static_mut_refs)] unsafe impl std::alloc::GlobalAlloc for Store {
    unsafe fn alloc(&self, l: std::alloc::Layout) -> *mut u8 { let n = l.size().max(l.align()); let Some(k) = SIZES.iter().position(|s| *s >= n && s % l.align() == 0) else { return if l.align() > 65536 { std::ptr::null_mut() } else { pages(n) } }; held(k, || { let f = FIRST[k]; if !f.is_null() { FIRST[k] = *f as _; return f as *mut u8; } let (at, end) = REST[k]; let at = at.next_multiple_of(l.align().max(16)); if at != 0 && at + SIZES[k] <= end { REST[k].0 = at + SIZES[k]; return at as *mut u8; } let m = (SIZES[k] * 16).max(65536); let p = pages(m); if p.is_null() { return p; } REST[k] = (p as usize + SIZES[k], p as usize + m); p }) }
    unsafe fn dealloc(&self, p: *mut u8, l: std::alloc::Layout) { let n = l.size().max(l.align()); let Some(k) = SIZES.iter().position(|s| *s >= n && s % l.align() == 0) else { let (mut a, mut n) = (p as P, 0); NtFreeVirtualMemory(-1isize as H, &mut a, &mut n, 0x8000); return; }; held(k, || { *(p as *mut *mut u8) = FIRST[k] as _; FIRST[k] = p as _; }) }
}
#[global_allocator] static STORE: Store = Store;
#[repr(C)] struct Text { n: u16, max: u16, p: *mut u16 }
#[repr(C)] struct Loaded { flags: u32, full: *const Text, base: *const Text, at: H, size: u32 }
#[repr(C)] struct Attributes { n: u32, root: H, name: *mut Text, flags: u32, safe: P, how: P }
const SEC: i64 = 1_000_000_000; const TIMEOUT: St = 0x102; const EPOCH: i64 = 116_444_736_000_000_000;

// ---- The world

static WORLD: AtomicPtr<World> = AtomicPtr::new(std::ptr::null_mut()); static OWN: AtomicPtr<Book> = AtomicPtr::new(std::ptr::null_mut()); static OLD: AtomicPtr<Book> = AtomicPtr::new(std::ptr::null_mut());
static LIFE: std::sync::OnceLock<std::path::PathBuf> = std::sync::OnceLock::new();
fn books() -> Books { Books { own: OWN.load(Relaxed), old: OLD.load(Relaxed) } }
#[inline] fn world() -> Option<&'static World> { let p = WORLD.load(Acquire); (!p.is_null()).then(|| unsafe { &*p }) }
/// The world, while the program is living through something again.
#[inline] fn again() -> Option<&'static World> { world().filter(|w| w.again.load(Acquire) != 0) }
unsafe fn map(f: &std::path::Path, write: bool, n: usize) -> P { let Ok(h) = open(&f.to_string_lossy(), if write { 0xc000_0000 } else { 0x8000_0000 }, false, 0) else { return std::ptr::null_mut() }; let m = CreateFileMappingW(h, std::ptr::null_mut(), if write { 4 } else { 2 }, 0, 0, std::ptr::null()); CloseHandle(h); if m.is_null() { return m; } /* From above, where the system puts nothing by itself. */ let (mut p, mut n) = (std::ptr::null_mut(), n); let r = NtMapViewOfSection(m, -1isize as H, &mut p, 0, 0, std::ptr::null_mut(), &mut n, 2, 0x10_0000, if write { 4 } else { 2 }); CloseHandle(m); if r < 0 { std::ptr::null_mut() } else { p } }

std::thread_local! {
    /** Set while midair itself is at work in this thread. */ static IN: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /** Set while this thread waits for a time: what the system's library does for that is part of the same wait. */ static WAITS: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /** Which thread this is, how many it began itself, and how many times it asked for chance. */ static THREAD: std::cell::Cell<(u64, u64, u64)> = const { std::cell::Cell::new((0, 0, 0)) };
}
/// Runs something of midair's own: whatever it asks the system for is not the program's business.
/// Whoever is in here is not at rest, whatever the system says that it waits for.
unsafe fn works<R>(f: impl FnOnce() -> R) -> R { let Some(w) = again() else { return f() }; w.asking.fetch_add(1, SeqCst); let r = f(); w.asking.fetch_sub(1, SeqCst); r }
/// Whoever is in here may wait for somebody else, inside of the system: at the other end of a pipe, or in front of the screen.
unsafe fn outside<R>(f: impl FnOnce() -> R) -> R { let Some(w) = world().filter(|_| !ours()) else { return f() }; let me = tid(); let s = w.outside.iter().find(|s| s.compare_exchange(0, me, SeqCst, Relaxed).is_ok()); let r = f(); if let Some(s) = s { s.store(0, SeqCst); } r }
/// Whether something that is open lies on a disk.
unsafe fn on_disk(h: H) -> bool { #[link(name = "ntdll", kind = "raw-dylib")] extern "system" { fn NtQueryVolumeInformationFile(h: H, i: P, b: P, n: u32, c: u32) -> St; } let (mut i, mut b) = ([0usize; 2], [0u32; 2]); NtQueryVolumeInformationFile(h, i.as_mut_ptr() as P, b.as_mut_ptr() as P, 8, 4) >= 0 && matches!(b[0], 7 | 8 | 0x14) }
unsafe fn within<R>(f: impl FnOnce() -> R) -> R { if !lives() { return f(); } let e = GetLastError(); let was = inside(Some(true)); let r = f(); inside(Some(was)); SetLastError(e); r }
fn ours() -> bool { !lives() || inside(None) }
/// On its own, so that nobody looks before it is known that there is something.
#[inline(never)] fn inside(new: Option<bool>) -> bool { match new { Some(n) => IN.replace(n), None => IN.get() } }
/// Whether this thread has something of its own. One that ends has nothing any more, but the system still has it do this and that.
#[inline] fn lives() -> bool { let p: usize; #[cfg(target_arch = "x86_64")] unsafe { std::arch::asm!("mov {}, gs:[0x58]", out(reg) p, options(nostack, readonly, preserves_flags)); } #[cfg(target_arch = "aarch64")] unsafe { std::arch::asm!("ldr {}, [x18, #0x58]", out(reg) p, options(nostack, readonly, preserves_flags)); } p != 0 }
/// Asks midair something, and waits for the answer.
fn ask(what: &str) -> Option<String> { let w = world()?; w.asking.fetch_add(1, SeqCst); let r = unsafe { within(|| put(what)) }; w.asking.fetch_sub(1, SeqCst); r }
unsafe fn put(what: &str) -> Option<String> {
    let d = LIFE.get()?; let hub = format!(r"\\.\pipe\{}", d.parent()?.file_name()?.to_string_lossy()); let m = format!("{} {} {what}\n", d.file_name()?.to_string_lossy(), pid());
    let mut k = 0; let h = loop { match open(&hub, 0xc000_0000, false, 0) { Ok(h) => break h, Err(e) => { k += 1; /* There is none yet, or all are busy. */ if k > 5000 || !matches!(e as u32, 0xC000_0034 | 0xC000_00AC | 0xC000_00AE) { return None; } doze(200_000); } } };
    let mut n = 0; let mut o = vec![]; if WriteFile(h, m.as_ptr() as _, m.len() as u32, &mut n, std::ptr::null_mut()) != 0 { let mut b = [0u8; 1024]; while ReadFile(h, b.as_mut_ptr() as _, 1024, &mut n, std::ptr::null_mut()) != 0 && n > 0 { o.extend_from_slice(&b[..n as usize]); if o.last() == Some(&b'\n') { break; } } } CloseHandle(h); if o.pop() != Some(b'\n') { return None; } String::from_utf8(o).ok()
}

// ---- Taking the place of a function

/// Has everybody who calls the function at `at` come to `to` instead. What was there goes on to work from another place, which is what this gives back.
unsafe fn turn(at: *const c_void, to: *const c_void) -> *const c_void {
    // A place for what was there, near enough for a short jump, which goes less far on some processors than on others.
    const REACH: usize = if cfg!(target_arch = "aarch64") { 0x7f0_0000 } else { 0x7000_0000 }; static ROOMS: [[AtomicUsize; 2]; 32] = [const { [const { AtomicUsize::new(0) }; 2] }; 32]; let at = at as usize; let mut here = 0;
    for [room, used] in &ROOMS { let mut a = room.load(SeqCst); if a == 0 { for i in (1..REACH >> 16).flat_map(|i| [(at & !0xffff).wrapping_sub(i << 16), (at & !0xffff).wrapping_add(i << 16)]) { let p = VirtualAlloc(i as P, 0x10000, 0x3000, 0x40) as usize; if p != 0 { a = p; break; } } if a == 0 { return std::ptr::null(); } room.store(a, SeqCst); } if a.abs_diff(at) < REACH { let n = used.fetch_add(80, SeqCst); if n <= 0xff00 { here = a + n; break; } } } if here == 0 { return std::ptr::null(); }
    let code = std::slice::from_raw_parts(at as *const u8, 40);
    #[cfg(target_arch = "x86_64")] { let mut n = 0; let mut o = vec![]; while n < 5 { let Some((l, near)) = laid(&code[n..]) else { return std::ptr::null() }; let one = &code[n..n + l]; if matches!(one[0], 0x70..=0x7f | 0xe0..=0xe3 | 0xe8 | 0xe9 | 0xeb) || one[0] == 0x0f && one[1] & 0xf0 == 0x80 { return std::ptr::null(); }
            let k = o.len(); o.extend_from_slice(one); if let Some(i) = near { let d = i32::from_le_bytes(one[i..i + 4].try_into().unwrap()) as i64 + (at + n) as i64 - (here + k) as i64; let Ok(d) = i32::try_from(d) else { return std::ptr::null() }; o[k + i..k + i + 4].copy_from_slice(&d.to_le_bytes()); } n += l; }
        let far_jump = |t: usize| -> Vec<u8> { [&[0xff, 0x25, 0, 0, 0, 0][..], &t.to_le_bytes()].concat() }; o.extend(far_jump(at + n)); let door = here + 48; std::ptr::copy_nonoverlapping(o.as_ptr(), here as *mut u8, o.len().min(48)); let j = far_jump(to as usize); std::ptr::copy_nonoverlapping(j.as_ptr(), door as *mut u8, j.len());
        let mut new = [0x90u8; 8]; new.copy_from_slice(&code[..8]); new[0] = 0xe9; new[1..5].copy_from_slice(&((door as i64 - (at + 5) as i64) as i32).to_le_bytes()); let mut was = 0; if o.len() > 48 || VirtualProtect(at as P, 8, 0x40, &mut was) == 0 { return std::ptr::null(); } if at % 8 == 0 { (*(at as *const AtomicU64)).store(u64::from_le_bytes(new), SeqCst); } else { std::ptr::copy_nonoverlapping(new.as_ptr(), at as *mut u8, 5); } VirtualProtect(at as P, 8, was, &mut was); }
    #[cfg(target_arch = "aarch64")] { let i = u32::from_le_bytes(code[..4].try_into().unwrap()); let far_jump = |t: usize| -> [u32; 4] { [0x5800_0050, 0xd61f_0200, t as u32, (t >> 32) as u32] };
        // Whatever says where something is as seen from here says it differently from elsewhere: what is loaded lies behind, and who goes elsewhere goes there from behind.
        let away = |from: u32, bits: u32| ((((i >> from) << (32 - bits)) as i32) >> (32 - bits)) as isize; let (first, more): (u32, [u32; 4]) = if i & 0x1f00_0000 == 0x1000_0000 { let d = away(5, 19) << 2 | (i >> 29 & 3) as isize; let t = if i >> 31 == 1 { (at & !0xfff).wrapping_add_signed(d << 12) } else { at.wrapping_add_signed(d) }; (0x5800_0000 | 5 << 5 | i & 31, [t as u32, (t >> 32) as u32, 0, 0]) }
            else if i & 0x3b00_0000 == 0x1800_0000 { (i & !(0x7_ffff << 5) | 5 << 5, std::ptr::read_unaligned(at.wrapping_add_signed(away(5, 19) << 2) as *const [u32; 4])) }
            else if i & 0x7c00_0000 == 0x1400_0000 { return std::ptr::null(); }
            else if i & 0x7e00_0000 == 0x3400_0000 || i & 0xff00_0000 == 0x5400_0000 { (i & !(0x7_ffff << 5) | 5 << 5, far_jump(at.wrapping_add_signed(away(5, 19) << 2))) }
            else if i & 0x7e00_0000 == 0x3600_0000 { (i & !(0x3fff << 5) | 5 << 5, far_jump(at.wrapping_add_signed(away(5, 14) << 2))) }
            else { (i, [0; 4]) };
        let o = here as *mut u32; *o = first; for (k, w) in far_jump(at + 4).into_iter().chain(more).enumerate() { *o.add(1 + k) = w; } let door = here + 48; for (k, w) in far_jump(to as usize).into_iter().enumerate() { *(door as *mut u32).add(k) = w; }
        let d = door as i64 - at as i64; if d.abs() >= 1 << 27 { return std::ptr::null(); } let mut was = 0; if VirtualProtect(at as P, 4, 0x40, &mut was) == 0 { return std::ptr::null(); } (*(at as *const AtomicU32)).store(0x1400_0000 | (d >> 2) as u32 & 0x03ff_ffff, SeqCst); VirtualProtect(at as P, 4, was, &mut was); FlushInstructionCache(GetCurrentProcess(), here as P, 80); FlushInstructionCache(GetCurrentProcess(), at as P, 4); }
    here as *const c_void
}
/// Many functions only lead on to another one.
unsafe fn led(mut p: *const u8) -> *const u8 { for _ in 0..8 { let b = std::slice::from_raw_parts(p, 7); let d = |i: usize| i32::from_le_bytes(b[i..i + 4].try_into().unwrap()) as isize; if cfg!(target_arch = "aarch64") { let w = |i: usize| u32::from_le_bytes(std::slice::from_raw_parts(p.add(i * 4), 4).try_into().unwrap()); let i = w(0); if i >> 26 == 5 { p = p.offset((((i << 6) as i32) >> 4) as isize); continue; }
        // adrp x16; ldr x16, [x16, …]; br x16
        if i & 0x9f00_001f == 0x9000_0010 && w(1) & 0xffc0_03ff == 0xf940_0210 && w(2) == 0xd61f_0200 { let page = (p as isize & !0xfff) + ((((i >> 5 & 0x7ffff) << 2 | i >> 29 & 3) << 11) as i32 as isize >> 11 << 12); p = *((page + ((w(1) >> 10 & 0xfff) * 8) as isize) as *const *const u8); continue; }
        // adrp x16; add x16, x16, …; br x16
        if i & 0x9f00_001f == 0x9000_0010 && w(1) & 0xffc0_03ff == 0x9100_0210 && w(2) == 0xd61f_0200 { p = ((p as isize & !0xfff) + ((((i >> 5 & 0x7ffff) << 2 | i >> 29 & 3) << 11) as i32 as isize >> 11 << 12) + (w(1) >> 10 & 0xfff) as isize) as *const u8; continue; } return p; }
    p = match b { [0xe9, ..] => p.offset(5 + d(1)), [0xeb, ..] => p.offset(2 + b[1] as i8 as isize), [0xff, 0x25, ..] => *(p.offset(6 + d(2)) as *const *const u8), [0x48, 0xff, 0x25, ..] => *(p.offset(7 + d(3)) as *const *const u8), _ => return p }; } p }
static ASKED: [AtomicPtr<c_void>; 2] = [const { AtomicPtr::new(std::ptr::null_mut()) }; 2];
/// The functions whose place is taken: for each the module, its name, what comes instead, and where what was there is now.
struct Place { of: &'static str, name: &'static std::ffi::CStr, to: *const c_void, was: &'static AtomicPtr<c_void> } unsafe impl Sync for Place {}
macro_rules! places { ($($m:literal $n:ident($($a:ident: $t:ty),*) -> $r:ty $b:block)*) => {
    #[allow(non_snake_case)] mod was { use super::*; $(pub static $n: AtomicPtr<c_void> = AtomicPtr::new(std::ptr::null_mut());)* }
    #[allow(non_snake_case)] mod real { use super::*; $(#[allow(dead_code, clippy::too_many_arguments)] #[inline] pub unsafe fn $n($($a: $t),*) -> $r { std::mem::transmute::<*mut c_void, unsafe extern "system" fn($($t),*) -> $r>(super::was::$n.load(Relaxed))($($a),*) })* }
    #[allow(non_snake_case)] mod mine { use super::*; $(#[allow(clippy::too_many_arguments)] pub unsafe extern "system" fn $n($($a: $t),*) -> $r $b)* }
    static PLACES: &[Place] = &[Place { of: "kernelbase.dll", name: c"GetCurrentProcessId", to: process_asked as *const c_void, was: &ASKED[0] }, Place { of: "kernelbase.dll", name: c"GetCurrentThreadId", to: thread_asked as *const c_void, was: &ASKED[1] }, $(Place { of: $m, name: match std::ffi::CStr::from_bytes_with_nul(concat!(stringify!($n), "\0").as_bytes()) { Ok(s) => s, Err(_) => panic!() }, to: mine::$n as *const c_void, was: &was::$n }),*];
} }
/// Takes all places in a module that is there now.
unsafe fn take(module: &str, at: H) { let kernel = module.eq_ignore_ascii_case("kernel32.dll"); for p in PLACES.iter().filter(|p| p.of.eq_ignore_ascii_case(module) || kernel && p.of == "kernelbase.dll") { let f = GetProcAddress(at, p.name.as_ptr() as _) as *const u8; if f.is_null() { continue; } let f = led(f); if f == p.to as *const u8 { continue; }
    // Some are there twice, and then both are to lead here. Which of them does the work later does not matter.
    if !p.was.load(SeqCst).is_null() { if kernel { let b = turn_back(f); if b != Some(p.to) { turn(f as _, p.to); } } continue; } let w = turn_for(f as _, p); if w.is_null() && std::env::var_os("MIDAIR_DOUBT").is_some() { tell_all(&format!("midair could not take the place of {:?}: {:02x?}", p.name, std::slice::from_raw_parts(f, 16))); } } }
/// The library that most programs have their secrets from asks the system only once and goes on from there by itself. What it gives after that hangs on who asked it
/// before, and even on where its own things lie in memory, which is another place each time here. So it is heard where it is asked: whoever carries it inside itself says so.
unsafe fn carried(m: H) { let at = |n: &std::ffi::CStr| GetProcAddress(m, n.as_ptr() as _) as *const u8; if at(c"RAND_status").is_null() { return; } unsafe fn some(p: *mut u8, n: i32) -> i32 { if n < 0 { return 0; } many(p, n as usize) } unsafe fn many(p: *mut u8, n: usize) -> i32 { (n == 0 || chance(p, n) || within(|| real::ProcessPrng(p, n)) != 0) as i32 }
    unsafe extern "system" fn bytes(p: *mut u8, n: i32) -> i32 { some(p, n) } unsafe extern "system" fn secret(p: *mut u8, n: i32) -> i32 { some(p, n) } unsafe extern "system" fn bytes_ex(_: P, p: *mut u8, n: usize, _: u32) -> i32 { many(p, n) } unsafe extern "system" fn secret_ex(_: P, p: *mut u8, n: usize, _: u32) -> i32 { many(p, n) }
    for (n, to) in [(c"RAND_bytes", bytes as *const c_void), (c"RAND_priv_bytes", secret as *const c_void), (c"RAND_bytes_ex", bytes_ex as *const c_void), (c"RAND_priv_bytes_ex", secret_ex as *const c_void)] { let f = at(n); if !f.is_null() { turn(led(f) as _, to); } } }
/// Where somebody who was already here leads to.
unsafe fn turn_back(f: *const u8) -> Option<*const c_void> { if cfg!(target_arch = "x86_64") { let b = std::slice::from_raw_parts(f, 16); if b[..6] == [0xff, 0x25, 0, 0, 0, 0] { return Some(usize::from_le_bytes(b[6..14].try_into().unwrap()) as _); } } None }
/// Says something where everybody can see it.
/// Where that goes: what the program says of itself, or a file of this process in the directory `MIDAIR_TELL`.
fn told_to() -> usize { static TO: std::sync::OnceLock<Option<usize>> = std::sync::OnceLock::new(); TO.get_or_init(|| std::env::var_os("MIDAIR_TELL").and_then(|d| unsafe { open(&format!("{}\\{:08}", d.to_string_lossy(), pid()), 4, true, 0) }.ok()).map(|h| h as usize)).unwrap_or_else(|| unsafe { GetStdHandle(-12i32 as u32) } as usize) }
fn tell_all(m: &str) { let m = format!("{m}\n"); let mut n = 0; unsafe { WriteFile(told_to() as H, m.as_ptr() as _, m.len() as u32, &mut n, std::ptr::null_mut()); } }
unsafe fn turn_for(f: *const c_void, p: &Place) -> *const c_void { let w = turn(f, p.to); if !w.is_null() { p.was.store(w as _, SeqCst); } w }

// ---- Clocks

/// The real time, in nanoseconds since 1970.
unsafe fn real_now() -> i64 { (RtlGetSystemTimePrecise() - EPOCH) * 100 }
/// Has the page with the clocks say the same as the clock.
unsafe fn show(w: &World) { let t = TICKS.load(Acquire); if !t.is_null() && (*t).count.load(Relaxed) != 0 { (*t).show(w.lag.load(Acquire)); } }
fn lag() -> i64 { world().map_or(0, |w| w.lag.load(Acquire)) }
/// What the program's clock says.
unsafe fn now() -> i64 { real_now() - lag() }
std::thread_local! { static DRAWN: std::cell::Cell<(u64, u64)> = const { std::cell::Cell::new((0, 0)) }; }
/// What stands for the chance that this thread has just been given, for the first times that it asks for the time after that.
fn just_drawn() -> u64 { let (d, k) = DRAWN.get(); if d == 0 || k > 3 { return 0; } DRAWN.set((d, k + 1)); mix(d, k) | 1 }
/// The time of day as the program is told it. Whoever asks for it all the time does not make anything of every answer.
unsafe fn day() -> i64 { let n = now(); let Some(w) = world() else { return n }; if ours() { return n; } std::thread_local! { static T: std::cell::Cell<(u64, u64, i64, u64, i64)> = const { std::cell::Cell::new((0, 0, 0, 0, 0)) }; } if doubt() { within(|| { let t = T.get(); tell_all(&format!("clock: {n} the {}th in {}", t.1 + 1, t.0)); }); } let was = lag(); let n = T.with(|t| books().day(w, t, || (who(), me().0), n, just_drawn())); if lag() != was { show(w); } n }
/// The time that only ever goes on. What a program makes chance from at its start is often that as well, so there it is told the same again.
unsafe fn steady(p: *mut i64) { let Some(w) = world() else { return }; if ours() { return; } let r = since_start_rate() as i128; let mut n = (*p as i128 * SEC as i128 / r) as i64 - w.lag.load(Acquire); let real = n + w.lag.load(Acquire);
    std::thread_local! { static T: std::cell::Cell<u64> = const { std::cell::Cell::new(0) }; } let (k, turn) = (T.get(), w.turn.load(SeqCst)); if turn == 0 || early(k) != 0 { T.set(k + 1); if counts_much(k) || at_first(k) { let was = lag(); let t = books().clock(w, STEADY, who(), me().0, k, early(k), 0, turn, (n, n), 0); if turn == 0 { n = t; } if lag() != was { show(w); } } } n = never_back(0, n, real); *p = (n as i128 * r / SEC as i128) as i64; }
fn filetime(n: i64) -> i64 { n / 100 + EPOCH }
/// The system keeps the time since it was started on a page that everybody can read, in tenths of microseconds.
unsafe fn since_start(at: usize) -> i64 { let p = at as *const AtomicU32; loop { let hi = (*p.add(1)).load(Acquire); let lo = (*p).load(Acquire); if (*p.add(2)).load(Acquire) == hi { return (hi as i64) << 32 | lo as i64; } } }
unsafe fn ticks() -> i64 { since_start(0x7ffe_0008) - lag() / 100 }

// ---- Waiting

unsafe fn doze(n: i64) { let t = -(n / 100).max(1); real::NtDelayExecution(0, &t); }
/// Waits until `end` by the program's clock, a little at a time, since that clock may jump. `turn` waits for that long and says what came, if anything did.
unsafe fn wait<R>(w: &World, end: i64, mut turn: impl FnMut(i64) -> Option<R>) -> Option<R> {
    let me = tid(); let slot = w.place(me).map(|i| &w.waits[i]); if let Some(s) = slot { s.nth.fetch_add(1, SeqCst); s.end.store(end, SeqCst); }
    static FINE: AtomicU32 = AtomicU32::new(0); if FINE.swap(1, SeqCst) == 0 { let mut o = 0; NtSetTimerResolution(5000, 1, &mut o); }
    let was = WAITS.replace(true); let r = loop { let left = end - now(); if left <= 0 { break turn(0); } let again = w.again.load(Acquire) != 0; if let Some(r) = turn(if again { left.min(300_000) } else { left }) { break Some(r); } }; WAITS.set(was);
    show(w); if let Some(s) = slot { s.end.store(0, SeqCst); s.who.store(0, SeqCst); } r
}
/// Its own page with the clock, for whoever reads that one and asks nobody.
static TICKS: AtomicPtr<Ticks> = AtomicPtr::new(std::ptr::null_mut());
/// The two differ in one byte of their address, so whoever reads at that moment sees the one or the other.
unsafe fn own_page(f: &std::path::Path) { let Ok(h) = open(&f.to_string_lossy(), 0xc000_0000, false, 0) else { return }; let m = CreateFileMappingW(h, std::ptr::null_mut(), 4, 0, 0, std::ptr::null()); CloseHandle(h); if m.is_null() { return; } for k in (1..=0xffusize).rev().filter(|k| *k != 0xfe) { let (mut p, mut n) = ((0x7f00_0000 | k << 16) as P, 0); if NtMapViewOfSection(m, -1isize as H, &mut p, 0, 0, std::ptr::null_mut(), &mut n, 2, 0, 4) >= 0 { TICKS.store(p as _, SeqCst); break; } } CloseHandle(m); }
/// Finds where a part of the program reads the system's page: an instruction that takes the address of one of the clocks, or reads right there.
#[cfg(target_arch = "x86_64")] unsafe fn page_reads(m: H) {
    let t = TICKS.load(SeqCst); if t.is_null() || again().is_none() || systems(m as usize + 0x1000) { return; } let at = |o: usize| ((m as usize + o) as *const u32).read_unaligned(); let pe = at(0x3c) as usize; let (n, first) = (at(pe + 6) as u16 as usize, pe + 24 + at(pe + 20) as u16 as usize);
    for s in (0..n).map(|i| first + 40 * i).filter(|s| at(s + 36) & 0x2000_0000 != 0) { let b = std::slice::from_raw_parts((m as usize + at(s + 12) as usize) as *const u8, (at(s + 8).min(at(s + 16))) as usize); for i in pairs(b, 0xfe, 0x7f) {
        // `i` is where fe 7f stands, the upper half of the address.
        if i < 5 || !matches!(u16::from_le_bytes([b[i - 2], b[i - 1]]), 8..=0x1f | 0x320..=0x32b) { continue; } let (y, x) = (b[i - 4], b[i - 3]); if !(x & 0xf8 == 0xb8 || y == 0xc7 && x & 0xf8 == 0xc0 || y & 0xc7 == 4 && x == 0x25 || x & 0xfc == 0xa0) { continue; }
        let k = (*t).count.load(SeqCst) as usize; if k >= (*t).places.len() { return; } let p = &b[i] as *const u8 as *mut u8; let mut was = 0; if VirtualProtect(p as P, 1, 0x40, &mut was) == 0 { continue; } let k = (*t).count.fetch_add(1, SeqCst) as usize; if let Some(x) = (*t).places.get(k) { x.1.store(p as u64, SeqCst); x.0.store(pid(), SeqCst); (&*(p as *const std::sync::atomic::AtomicU8)).store((t as usize >> 16) as u8, SeqCst); } VirtualProtect(p as P, 1, was, &mut was); if doubt() { tell_all(&format!("reads the clock itself at {p:?}")); } } } (*t).show((*WORLD.load(SeqCst)).lag.load(SeqCst));
}
/// Where two bytes stand next to each other.
#[cfg(target_arch = "x86_64")] unsafe fn pairs(b: &[u8], one: u8, two: u8) -> impl Iterator<Item = usize> + '_ { use std::arch::x86_64::*; let ends = b.len().saturating_sub(17) / 16; (0..ends).flat_map(move |k| { let p = b.as_ptr().add(k * 16); let m = _mm_movemask_epi8(_mm_and_si128(_mm_cmpeq_epi8(_mm_loadu_si128(p as _), _mm_set1_epi8(one as i8)), _mm_cmpeq_epi8(_mm_loadu_si128(p.add(1) as _), _mm_set1_epi8(two as i8)))) as u32; (0..16).filter(move |i| m >> i & 1 != 0).map(move |i| k * 16 + i) }) }
#[cfg(not(target_arch = "x86_64"))] unsafe fn page_reads(_: H) {}
#[cfg(not(target_arch = "x86_64"))] unsafe fn no_chance(_: H) {}
/// Finds where a part of the program asks the processor itself for chance. What belongs to the system asks as well, but only midair's own doors lead there.
#[cfg(target_arch = "x86_64")] unsafe fn no_chance(m: H) {
    if world().is_none() || systems(m as usize + 0x1000) { return; } let at = |o: usize| ((m as usize + o) as *const u32).read_unaligned(); let pe = at(0x3c) as usize; let (n, first) = (at(pe + 6) as u16 as usize, pe + 24 + at(pe + 20) as u16 as usize);
    // The program says where each of its functions begins and ends, except for those that call nobody and keep nothing: they lie between the others.
    let (table, much) = if at(pe + 24) as u16 == 0x20b && at(pe + 132) > 3 { (at(pe + 160) as usize, at(pe + 164) as usize / 12) } else { (0, 0) }; let row = |k: usize| (at(table + 12 * k) as usize, at(table + 12 * k + 4) as usize);
    for s in (0..n).map(|i| first + 40 * i).filter(|s| at(s + 36) & 0x2000_0000 != 0) { let from = at(s + 12) as usize; let b = std::slice::from_raw_parts((m as usize + from) as *const u8, (at(s + 8).min(at(s + 16))) as usize); for i in pairs(b, 0x0f, 0xc7) { if b[i + 2] < 0xf0 { continue; }
        let here = from + i; let (mut a, mut z) = (0, much); while a < z { let m = (a + z) / 2; if row(m).0 <= here { a = m + 1; } else { z = m; } } let known = (a > 0).then(|| row(a - 1)).map(|(a, z)| if here < z { a } else { z }).filter(|c| *c >= from && (here - c) < 1 << 20).map(|c| c - from);
        if !draws(b, i, known) { continue; } static ONCE: AtomicU32 = AtomicU32::new(0); if ONCE.swap(1, SeqCst) == 0 { AddVectoredExceptionHandler(1, stopped); }
        let p = &b[i] as *const u8 as *mut u8; let mut was = 0; if VirtualProtect(p as P, 1, 0x40, &mut was) != 0 { (&*(p as *const std::sync::atomic::AtomicU8)).store(0xf4, SeqCst); VirtualProtect(p as P, 1, was, &mut was); if doubt() { tell_all(&format!("asks the processor for chance at {p:?}")); } } } }
}
/// Somebody stopped at one of those.
#[cfg(target_arch = "x86_64")] unsafe extern "system" fn stopped(x: *const *const Broken) -> i32 { let [e, c] = *(x as *const [*const u8; 2]); if (*(e as *const Broken)).code != 0xC000_0096 { return 0; } let at = c.add(0xf8) as *mut u64; let Some((to, size, n)) = drawn_to(*at as *const u8) else { return 0 };
    let (to, flags) = (c.add(0x78 + 8 * to) as *mut u64, c.add(0x44) as *mut u32); let mut b = [0u8; 8]; if !chance(b.as_mut_ptr(), 8) { let v: u64; std::arch::asm!("2: rdrand {}", "jnc 2b", out(reg) v); b = v.to_ne_bytes(); } *to = drawn_in(*to, u64::from_ne_bytes(b), size); *flags = *flags & !(FLAGS as u32) | 1; *at += n as u64; -1 }
/// Something that waits for a time or until something happens, as the system has it: less than nothing is from now on, more is a time of day.
unsafe fn until(t: *const i64, f: impl Fn(*const i64) -> St) -> St { if t.is_null() { return f(t); } let d = *t; let Some(w) = again() else { return f(t) }; if d == 0 || d == i64::MIN || ours() || WAITS.get() { return f(t); } let end = if d < 0 { now().saturating_add(d.saturating_neg().saturating_mul(100)) } else { (d - EPOCH).saturating_mul(100) }; wait(w, end, |k| { let t = -(k / 100); let r = f(&t); (r != TIMEOUT).then_some(r) }).unwrap_or(TIMEOUT) }

/// The program's timers, while its clock jumps: when each goes off next by that clock, how often after that, and how to have the system do it.
struct Timer { at: usize, end: i64, every: i64, set: Box<dyn Fn(i64) + Send> }
static TIMERS: std::sync::Mutex<Vec<Timer>> = std::sync::Mutex::new(vec![]); static NEWS: AtomicU32 = AtomicU32::new(0); static KEEPER: AtomicU32 = AtomicU32::new(0);
/// A timer is set. `set` sets the real one to some time from now.
unsafe fn timer(h: H, due: i64, every: i64, set: impl Fn(i64) -> St + Send + 'static) -> Option<St> {
    again()?; if ours() { return None; } let end = if due < 0 { now() - due * 100 } else { (due - EPOCH) * 100 }; let r = set(-(100 * 86_400 * SEC / 100)); if r < 0 { return Some(r); } within(|| { let mut l = TIMERS.lock().unwrap(); l.retain(|t| t.at != h as usize); l.push(Timer { at: h as usize, end, every, set: Box::new(move |t| { set(t); }) }); NEWS.fetch_add(1, SeqCst); if KEEPER.swap(1, SeqCst) == 0 { drop(l); let t = CreateThread(std::ptr::null_mut(), 1 << 16, keep, std::ptr::null_mut(), 0, std::ptr::null_mut()); if !t.is_null() { CloseHandle(t); } } }); Some(r)
}
unsafe fn no_timer(h: H) { if KEEPER.load(SeqCst) != 0 && !ours() { within(|| TIMERS.lock().unwrap().retain(|t| t.at != h as usize)); } }
/// Has the timers go off when the program's clock says so, and leaves them to the system once that clock is the real one.
unsafe extern "system" fn keep(_: P) -> u32 { IN.set(true); loop { let news = NEWS.load(SeqCst); let Some(w) = again() else { let mut l = TIMERS.lock().unwrap(); let n = now(); for t in l.drain(..) { (t.set)(-((t.end - n).max(100) / 100)); } KEEPER.store(0, SeqCst); return 0; };
    let next = TIMERS.lock().unwrap().iter().map(|t| t.end).min(); wait(w, next.unwrap_or(i64::MAX), |k| { if k > 0 { doze(k); } (NEWS.load(SeqCst) != news || again().is_none()).then_some(()) });
    let n = now(); let mut l = TIMERS.lock().unwrap(); for t in l.iter_mut().filter(|t| t.end <= n) { (t.set)(-1); t.end = if t.every > 0 { t.end + t.every * ((n - t.end) / t.every + 1) } else { i64::MAX }; } l.retain(|t| t.end != i64::MAX); } }

// ---- Who is who. Each life is a process with a number of its own, and its threads have numbers of their own. But the program is one program: it has the
// number of midair, which stands for it, and a thread has the same number in every life. So chance that is made from them stays the same as well.

/// The system keeps both numbers where every thread finds its own things.
#[cfg(target_arch = "x86_64")] fn mine_at(k: usize) -> u32 { let r: u64; unsafe { std::arch::asm!("mov {}, gs:[{}]", out(reg) r, in(reg) k, options(nostack, readonly, preserves_flags)); } r as u32 }
#[cfg(target_arch = "aarch64")] fn mine_at(k: usize) -> u32 { let r: u64; unsafe { std::arch::asm!("ldr {}, [x18, {}]", out(reg) r, in(reg) k, options(nostack, readonly, preserves_flags)); } r as u32 }
fn pid() -> u32 { mine_at(0x40) } fn tid() -> u32 { mine_at(0x48) }
#[link(name = "ntdll", kind = "raw-dylib")] extern "system" { #[link_name = "NtQueryInformationThread"] fn ask_thread(t: H, c: u32, b: P, n: u32, r: *mut u32) -> St; fn RtlPcToFileHeader(p: usize, b: *mut H) -> H; fn RtlCaptureStackBackTrace(k: u32, n: u32, a: *mut usize, h: P) -> u16; }
/// The system's own parts in a program go by the real numbers: they talk with the rest of the system about them. Those that a program has its language's
/// everyday things from only pass on what it asks. For each stretch of memory: where it is, and whether it is one of the system's.
static STRETCHES: [AtomicUsize; 4096] = [const { AtomicUsize::new(0) }; 4096];
unsafe fn systems(at: usize) -> bool { let k = at >> 16; let c = &STRETCHES[k % 4096]; let v = c.load(Relaxed); if v >> 1 == k { return v & 1 != 0; } let is = within(|| { let mut m = std::ptr::null_mut(); if RtlPcToFileHeader(at, &mut m).is_null() { return false; } let mut b = [0u16; 1024]; let n = GetModuleFileNameW(m, b.as_mut_ptr(), 1024) as usize; let p = String::from_utf16_lossy(&b[..n]).to_lowercase().replace('/', "\\"); static HOME: std::sync::OnceLock<String> = std::sync::OnceLock::new(); let home = HOME.get_or_init(|| { let mut b = [0u16; 300]; let n = GetWindowsDirectoryW(b.as_mut_ptr(), 300) as usize; String::from_utf16_lossy(&b[..n]).to_lowercase() + "\\" }); let name = p.rsplit('\\').next().unwrap_or(""); p.starts_with(home.as_str()) && !["ucrt", "msvc", "vcruntime"].iter().any(|x| name.starts_with(x)) }); c.store(k << 1 | is as usize, Relaxed); is }
/// Two functions that need to know who asks: that is where they go back to.
#[unsafe(naked)] unsafe extern "system" fn process_asked() { #[cfg(target_arch = "x86_64")] std::arch::naked_asm!("mov rcx, [rsp]", "jmp {}", sym process_for); #[cfg(target_arch = "aarch64")] std::arch::naked_asm!("mov x0, x30", "b {}", sym process_for); }
#[unsafe(naked)] unsafe extern "system" fn thread_asked() { #[cfg(target_arch = "x86_64")] std::arch::naked_asm!("mov rcx, [rsp]", "jmp {}", sym thread_for); #[cfg(target_arch = "aarch64")] std::arch::naked_asm!("mov x0, x30", "b {}", sym thread_for); }
unsafe extern "system" fn process_for(at: usize) -> u32 { if ours() || systems(at) { pid() } else { tell(pid()) } }
unsafe extern "system" fn thread_for(at: usize) -> u32 { if ours() || world().is_none() || systems(at) { tid() } else { number() } }
unsafe fn thread_of(t: H) -> u32 { let mut b = [0u64; 6]; if ask_thread(t, 0, b.as_mut_ptr() as P, 48, std::ptr::null_mut()) < 0 { 0 } else { b[3] as u32 } }
/// The threads of this process: their real number, and the one that they are told.
static THREADS: std::sync::RwLock<Vec<(u32, u32)>> = std::sync::RwLock::new(vec![]); std::thread_local! { static NUMBER: std::cell::Cell<u32> = const { std::cell::Cell::new(0) }; }
/// Gives a thread its number. Nobody else has one like it: those of the system are never as high.
// Threads of one program ask for memory side by side, so where things lie would depend on who asks first. Elsewhere every thread has a part of its own for what
// it asks; here all share the program's one heap. So whoever is not the first thread gets a heap of its own too, which goes by who the thread is. What was given out
// there may be given back by anybody, through the program's heap as always.
const HEAPS: usize = 256; const HEAP: usize = 1 << 30; const HEAPS_AT: usize = 0x3000_0000_0000; const TOO_BIG: usize = 0x7_0000;
static OF: [(AtomicU32, AtomicU32); 1024] = [const { (AtomicU32::new(0), AtomicU32::new(0)) }; 1024]; static LIVE: [AtomicU32; HEAPS] = [const { AtomicU32::new(0) }; HEAPS]; static AT: [AtomicUsize; HEAPS] = [const { AtomicUsize::new(0) }; HEAPS];
/// The program's own heap once this is in use, and its first thread.
static WHOLE: AtomicUsize = AtomicUsize::new(0); static FIRST_ONE: AtomicU32 = AtomicU32::new(0); /** Who brought midair in here. */ static BRINGER: AtomicU32 = AtomicU32::new(0); static HEAP_WAS: [AtomicPtr<c_void>; 7] = [const { AtomicPtr::new(std::ptr::null_mut()) }; 7];
/// Before a thread begins: which heap is its own.
fn settle(t: u32, who: u64) { if WHOLE.load(Relaxed) == 0 { return; } let _ = BRINGER.compare_exchange(t, 0, SeqCst, SeqCst); let from = (who >> 20) as usize % (HEAPS - 1); let k = (0..HEAPS - 1).map(|i| (from + i) % (HEAPS - 1)).find(|k| LIVE[*k].load(SeqCst) == 0).unwrap_or(from); let s = t as usize >> 2; for i in 0..16 { let o = &OF[(s + i) % 1024]; if o.0.compare_exchange(0, u32::MAX, SeqCst, SeqCst).is_ok() { LIVE[k].fetch_add(1, SeqCst); if AT[k].load(SeqCst) == 0 { unsafe { heap_made(k); } } o.1.store(k as u32, SeqCst); o.0.store(t, SeqCst); return; } } }
fn heap_of(t: u32) -> Option<&'static (AtomicU32, AtomicU32)> { let s = t as usize >> 2; (0..16).map(|i| &OF[(s + i) % 1024]).find(|o| o.0.load(Relaxed) == t) }
/// This thread ends.
fn leaves() { if let Some(o) = heap_of(tid()) { LIVE[o.1.load(SeqCst) as usize].fetch_sub(1, SeqCst); o.0.store(0, SeqCst); } }
#[link(name = "ntdll", kind = "raw-dylib")] extern "system" { fn RtlCreateHeap(g: u32, a: P, n: usize, c: usize, l: P, x: P) -> P; }
/// The heap at a place, which whoever starts the thread makes: that takes some memory of the program's as well.
#[cold] unsafe fn heap_made(k: usize) -> usize { match AT[k].compare_exchange(0, 1, SeqCst, SeqCst) { Ok(_) => { let (mut a, mut n) = ((HEAPS_AT + k * HEAP) as P, HEAP); let h = if NtAllocateVirtualMemory(-1isize as H, &mut a, 0, &mut n, 0x2000, 4) < 0 { std::ptr::null_mut() } else { RtlCreateHeap(0, a, 0, 0, std::ptr::null_mut(), std::ptr::null_mut()) }; let h = if h.is_null() { 2 } else { h as usize }; AT[k].store(h, SeqCst); if doubt() { within(|| tell_all(&format!("a heap of its own, {k}: {h:x} for {}", tid()))); } return h; } Err(h) => h } }
type Take = unsafe extern "system" fn(P, u32, usize) -> P; type Give = unsafe extern "system" fn(P, u32, P) -> usize; type Resize = unsafe extern "system" fn(P, u32, P, usize) -> P; type Tell = unsafe extern "system" fn(P, u32, P, P, P) -> u8; type Mark = unsafe extern "system" fn(P, u32, P, usize) -> u8;
macro_rules! heap_was { ($k:literal, $t:ty) => { std::mem::transmute::<P, $t>(HEAP_WAS[$k].load(Relaxed)) }; }
/// The heap that something is in.
#[inline] fn heap_in(h: P, p: P) -> P { let k = (p as usize).wrapping_sub(HEAPS_AT); if k < HEAPS * HEAP && h as usize == WHOLE.load(Relaxed) { AT[k / HEAP].load(Relaxed) as P } else { h } }
unsafe extern "system" fn heap_take(h: P, g: u32, n: usize) -> P { let was = heap_was!(0, Take); let t = tid(); if h as usize != WHOLE.load(Relaxed) || n > TOO_BIG { return was(h, g, n); } let first = FIRST_ONE.load(Relaxed); if t == first || t == BRINGER.load(Relaxed) || first == 0 && FIRST_ONE.compare_exchange(0, t, SeqCst, SeqCst).is_ok() { return was(h, g, n); }
    // Those that the system starts by itself share one.
    let k = heap_of(t).map_or(HEAPS - 1, |o| o.1.load(Relaxed) as usize); let o = AT[k].load(Acquire); if o <= 2 { return was(h, g, n); } let p = was(o as P, g & !4, n); if p.is_null() { was(h, g, n) } else { p } }
/// What somebody else gave back than whoever it belongs to: when that happens is a matter of who is faster, and what the owner gets next would depend on it. So
/// it stays aside until there is much of it. Each piece says where the next one is.
static ASIDE: [(AtomicPtr<c_void>, AtomicUsize); HEAPS + 1] = [const { (AtomicPtr::new(std::ptr::null_mut()), AtomicUsize::new(0)) }; HEAPS + 1]; const MUCH: usize = 1 << 21;
unsafe extern "system" fn heap_give(h: P, g: u32, p: P) -> usize { let was = heap_was!(1, Give); let whole = WHOLE.load(Relaxed); let o = heap_in(h, p); if h as usize != whole || p.is_null() { return was(o, g, p); } let k = (p as usize).wrapping_sub(HEAPS_AT) / HEAP; let k = k.min(HEAPS);
    let t = tid(); let first = FIRST_ONE.load(Relaxed); if t == first || first == 0 || t == BRINGER.load(Relaxed) { if k == HEAPS { return was(o, g, p); } } else if heap_of(t).map_or(HEAPS - 1, |o| o.1.load(Relaxed) as usize) == k { return was(o, g, p); }
    let n = heap_was!(3, Give)(o, 0, p); if n == usize::MAX || n < 8 || n > TOO_BIG { return was(o, g, p); } let a = &ASIDE[k]; let mut top = a.0.load(Relaxed); loop { *(p as *mut P) = top; match a.0.compare_exchange_weak(top, p, SeqCst, Relaxed) { Ok(_) => break, Err(x) => top = x } }
    if a.1.fetch_add(n + 16, SeqCst) > MUCH { a.1.store(0, SeqCst); let mut p = a.0.swap(std::ptr::null_mut(), SeqCst); while !p.is_null() { let next = *(p as *mut P); was(o, 0, p); p = next; } } 1 }
unsafe extern "system" fn heap_size(h: P, g: u32, p: P) -> usize { heap_was!(3, Give)(heap_in(h, p), g, p) }
unsafe extern "system" fn heap_right(h: P, g: u32, p: P) -> usize { heap_was!(4, Give)(heap_in(h, p), g, p) }
unsafe extern "system" fn heap_told(h: P, g: u32, p: P, v: P, f: P) -> u8 { heap_was!(5, Tell)(heap_in(h, p), g, p, v, f) }
unsafe extern "system" fn heap_mark(h: P, g: u32, p: P, v: usize) -> u8 { heap_was!(6, Mark)(heap_in(h, p), g, p, v) }
unsafe extern "system" fn heap_resize(h: P, g: u32, p: P, n: usize) -> P { let was = heap_was!(2, Resize); let o = heap_in(h, p); if o == h { return was(h, g, p, n); } if n <= TOO_BIG { let q = was(o, g & !4, p, n); if !q.is_null() { return q; } } /* It may have to stay where it is. */ if g & 0x10 != 0 { return std::ptr::null_mut(); }
    let old = heap_was!(3, Give)(o, 0, p); if old == usize::MAX { return std::ptr::null_mut(); } let q = heap_was!(0, Take)(h, g & 0xf0f & !4 | g & 8, n); if !q.is_null() { std::ptr::copy_nonoverlapping(p as *const u8, q as *mut u8, old.min(n)); heap_was!(1, Give)(o, 0, p); } q }
/// All of it or nothing: what one gives out the others have to know.
unsafe fn part_heaps() { let peb: usize; #[cfg(target_arch = "x86_64")] std::arch::asm!("mov {}, gs:[0x60]", out(reg) peb); #[cfg(target_arch = "aarch64")] std::arch::asm!("ldr {}, [x18, #0x60]", out(reg) peb); let whole = *((peb + 0x30) as *const usize); let m = GetModuleHandleW(wide("ntdll.dll".as_ref()).as_ptr());
    // Who gives out comes last, and only once all others are there.
    for (k, n, to) in [(1, c"RtlFreeHeap", heap_give as P), (2, c"RtlReAllocateHeap", heap_resize as P), (3, c"RtlSizeHeap", heap_size as P), (4, c"RtlValidateHeap", heap_right as P), (5, c"RtlGetUserInfoHeap", heap_told as P), (6, c"RtlSetUserValueHeap", heap_mark as P), (0, c"RtlAllocateHeap", heap_take as P)] { let f = GetProcAddress(m, n.as_ptr() as _) as *const u8; let w = if f.is_null() { std::ptr::null() } else { turn(f as _, to as _) }; if w.is_null() { if doubt() { tell_all(&format!("no way to {n:?}: {:02x?}", if f.is_null() { &[][..] } else { std::slice::from_raw_parts(f, 24) })); } return; } HEAP_WAS[k].store(w as _, SeqCst); } BRINGER.store(tid(), SeqCst); heap_made(HEAPS - 1); WHOLE.store(whole, SeqCst); }
fn enrol(real: u32, who: u64) -> u32 { let mut l = THREADS.write().unwrap(); l.retain(|t| t.0 != real); let mut n = 0x1000_0000 | (who >> 9) as u32 & 0x0fff_fffc; while l.iter().any(|t| t.1 == n) { n = 0x1000_0000 | (n + 4) & 0x0fff_ffff; } l.push((real, n)); n }
unsafe fn number() -> u32 { let n = NUMBER.get(); if n != 0 { return n; } let who = me().0; let t = tid(); let n = within(|| { let l = THREADS.read().unwrap(); let n = l.iter().find(|x| x.0 == t).map(|x| x.1); drop(l); n.unwrap_or_else(|| enrol(t, who)) }); NUMBER.set(n); n }
unsafe fn tell_thread(t: u32) -> u32 { if world().is_none() || ours() { return t; } within(|| THREADS.read().unwrap().iter().find(|x| x.0 == t).map_or(t, |x| x.1)) }
unsafe fn mean_thread(t: u32) -> u32 { if t < 0x1000_0000 || world().is_none() { return t; } within(|| THREADS.read().unwrap().iter().find(|x| x.1 == t).map_or(t, |x| x.0)) }
/// The number that the program has, and the one that its first process really has.
fn numbers() -> Option<(u32, u32)> { let w = world()?; let (a, b) = (w.told.load(Relaxed), w.main.load(Relaxed)); (a != 0 && b != 0).then_some((a, b)) }
fn tell(p: u32) -> u32 { match numbers() { Some((t, m)) if p == m => t, _ => p } }
fn mean(p: u32) -> u32 { match numbers() { Some((t, m)) if p == t => m, _ => p } }
/// Who started somebody: for the program itself that is whoever started midair.
fn over(p: u32) -> u32 { match (numbers(), world()) { (Some((t, _)), Some(w)) if p == t => w.over.load(Relaxed), _ => tell(p) } }

// ---- Chance

/// Which threads the program began, by which one of which thread's they are.
static BORN: std::sync::Mutex<Vec<(u32, u64)>> = std::sync::Mutex::new(vec![]); static STRAY: AtomicU64 = AtomicU64::new(0);
unsafe fn me() -> (u64, u64, u64) { let t = THREAD.get(); if t.0 != 0 { return t; } let id = tid(); let born = within(|| { let mut l = BORN.lock().unwrap(); l.iter().position(|x| x.0 == id).map(|i| l.swap_remove(i).1) }); let t = (born.unwrap_or_else(|| mix(5, STRAY.fetch_add(1, SeqCst)) | 1), t.1, t.2); THREAD.set(t); t }
/// Falls the way it fell the last time. Nobody else can know how, since the seed is a secret of this run.
unsafe fn chance(p: *mut u8, n: usize) -> bool { let Some(w) = world() else { return false }; if ours() || p.is_null() { if doubt() { within(|| tell_all(&format!("chance: {n} of midair's own from {}", callers()))); } return false; } let (me, kids, k) = me(); THREAD.set((me, kids, k + 1)); let who = who(); within(|| { let b = std::slice::from_raw_parts_mut(p, n); DRAWN.set((books().chance(w, who, me, k + 1, from_where(), early(k), b), 0)); if doubt() { tell_all(&format!("chance: {n} for {who:x}/{me:x}, the {}th: {:02x?} from {}", k + 1, &b[..n.min(4)], callers())); } }); true }
/// Where in the program's code midair was called from: the same place within a page in every process.
unsafe fn from_where() -> u32 { let own = std::ptr::null_mut(); let mut own = own; RtlPcToFileHeader(from_where as *const () as usize, &mut own); let mut a = [0usize; 12]; let n = RtlCaptureStackBackTrace(1, 12, a.as_mut_ptr(), std::ptr::null_mut()) as usize; a[..n].iter().find(|a| { let mut m = std::ptr::null_mut(); RtlPcToFileHeader(**a, &mut m); m != own }).map_or(0, |a| (a & 4095) as u32) }
fn callers() -> String { let mut a = [0usize; 24]; let n = unsafe { RtlCaptureStackBackTrace(1, 24, a.as_mut_ptr(), std::ptr::null_mut()) } as usize; a[..n].iter().map(|a| unsafe { let mut m = std::ptr::null_mut(); RtlPcToFileHeader(*a, &mut m); let mut b = [0u16; 512]; let k = GetModuleFileNameW(m, b.as_mut_ptr(), 512) as usize; format!("{}+{:x}", String::from_utf16_lossy(&b[..k]).rsplit('\\').next().unwrap_or(""), a - m as usize) }).collect::<Vec<_>>().join(" ") }
fn doubt() -> bool { static D: std::sync::OnceLock<bool> = std::sync::OnceLock::new(); *D.get_or_init(|| std::env::var_os("MIDAIR_HIDDEN").or_else(|| std::env::var_os("MIDAIR_TELL")).is_some()) }
static WHO: AtomicU64 = AtomicU64::new(0);
/// Which process of the program this is: what it was started as and which one of those.
fn who() -> u64 { let w = WHO.load(SeqCst); if w != 0 { return w; } let h = unsafe { within(|| { let like = std::env::var_os("MIDAIR_CHANCE").is_some(); std::env::args_os().fold(7, |h, a| a.as_encoded_bytes().iter().filter(|b| !like || !b.is_ascii_digit()).fold(mix(h, 1), |h, b| mix(h, *b as u64))) }) }; let w = ask(&format!("who {h}")).and_then(|s| s.parse().ok()).unwrap_or(h).max(1); WHO.store(w, SeqCst); w }

// ---- Files

/// Tells midair which file was read: when it changes, there is a new version of the program. What the program itself writes says nothing.
unsafe fn note(kind: u8, path: &str, like: Option<(u64, u64, u32)>) {
    static TO: AtomicPtr<c_void> = AtomicPtr::new(std::ptr::null_mut()); static DONE: [AtomicU64; 8192] = [const { AtomicU64::new(0) }; 8192]; if path.contains('\n') { return; } let h = path.bytes().fold(mix(kind as u64, like.map_or(0, |l| mix(l.0, l.1 ^ l.2 as u64))), |h, c| (h ^ c as u64).wrapping_mul(0x100000001b3)) | 1; if DONE[(h >> 13) as usize % 8192].swap(h, Relaxed) == h && kind != b'm' { return; }
    let mut f = TO.load(SeqCst); if f.is_null() { let Some(d) = LIFE.get() else { return }; let Ok(h) = open(&d.join("files").to_string_lossy(), 4, true, 0) else { return }; f = h; TO.store(f, SeqCst); }
    let mut m = format!("{}{path}", kind as char); if let Some((n, s, ns)) = like { m += &format!("\t{n} {s} {ns}"); } m.push('\n'); let mut n = 0; WriteFile(f, m.as_ptr() as _, m.len() as u32, &mut n, std::ptr::null_mut());
}
/// How a path is written here, if it leads to a disk.
fn plain(p: &str) -> Option<String> { let p = p.strip_prefix(r"\??\").or_else(|| p.strip_prefix(r"\\?\")).unwrap_or(p); let b = p.as_bytes(); if b.len() < 3 || b[1] != b':' || b[2] != b'\\' { return None; } let mut p = p.to_string(); p[..1].make_ascii_uppercase(); while p.len() > 3 && p.ends_with('\\') { p.pop(); } Some(p) }
/// The full name of an open file, asked for in a way that takes no memory from the program.
unsafe fn place_of(h: H) -> Option<String> {
    #[link(name = "ntdll", kind = "raw-dylib")] extern "system" { fn NtQueryObject(h: H, c: u32, b: P, n: u32, r: *mut u32) -> St; #[link_name = "NtQueryInformationFile"] fn ask_file(h: H, i: P, b: P, n: u32, c: u32) -> St; fn NtOpenSymbolicLinkObject(h: *mut H, a: u32, o: *const Attributes) -> St; fn NtQuerySymbolicLinkObject(h: H, t: *mut Text, r: *mut u32) -> St; }
    static DISKS: std::sync::OnceLock<Vec<(String, char)>> = std::sync::OnceLock::new();
    let disks = DISKS.get_or_init(|| ('A'..='Z').filter_map(|c| { let mut n: Vec<u16> = format!(r"\??\{c}:").encode_utf16().collect(); let mut t = Text { n: n.len() as u16 * 2, max: n.len() as u16 * 2, p: n.as_mut_ptr() }; let a = Attributes { n: 48, root: std::ptr::null_mut(), name: &mut t, flags: 0x40, safe: std::ptr::null_mut(), how: std::ptr::null_mut() }; let mut l = std::ptr::null_mut(); if NtOpenSymbolicLinkObject(&mut l, 1, &a) < 0 { return None; } let mut b = [0u16; 512]; let mut t = Text { n: 0, max: 1022, p: b.as_mut_ptr() }; let r = NtQuerySymbolicLinkObject(l, &mut t, std::ptr::null_mut()); CloseHandle(l); let d = String::from_utf16_lossy(&b[..t.n as usize / 2]); (r >= 0 && d.starts_with(r"\Device\")).then(|| (d + r"\", c)) }).collect());
    let mut b = [0u64; 520]; let mut n = 0; if NtQueryObject(h, 1, b.as_mut_ptr() as _, 4160, &mut n) < 0 { return None; } let t = &*(b.as_ptr() as *const Text); if t.p.is_null() { return None; } let whole = String::from_utf16_lossy(std::slice::from_raw_parts(t.p, t.n as usize / 2)); let c = disks.iter().find(|d| whole.starts_with(&d.0))?.1;
    // As it is written there, and not as it was asked for.
    let mut i = [0usize; 2]; if [48, 9].into_iter().all(|k| ask_file(h, i.as_mut_ptr() as _, b.as_mut_ptr() as _, 4160, k) < 0) { return None; } let w = b.as_ptr() as *const u32; let n = *w as usize / 2; Some(format!("{c}:{}", String::from_utf16_lossy(std::slice::from_raw_parts(w.add(1) as *const u16, n.min(2076))))) }
/// Whether this belongs to the system itself.
fn systems_own(p: &str) -> bool { static HOME: std::sync::OnceLock<String> = std::sync::OnceLock::new(); let h = HOME.get_or_init(|| { let mut b = [0u16; 300]; let n = unsafe { GetWindowsDirectoryW(b.as_mut_ptr(), 300) } as usize; String::from_utf16_lossy(&b[..n]).to_lowercase() + "\\" }); p.get(..h.len()).is_some_and(|a| a.eq_ignore_ascii_case(h)) }
unsafe fn path_of(h: H) -> Option<String> { let p = place_of(h).or_else(|| { let mut b = [0u16; 2048]; let n = GetFinalPathNameByHandleW(h, b.as_mut_ptr(), 2048, 0) as usize; if n == 0 || n >= 2048 { return None; } plain(&String::from_utf16_lossy(&b[..n])) })?; if world().is_some() && p.contains("\\midair-") { if let Some(q) = ask(&format!("back {p}")).filter(|q| !q.is_empty()) { return Some(q); } } Some(p) }
/// Where a file really is for this life of the program: midair knows. `how` says what becomes of it, as in midair itself. Says nothing if it is where it seems to be.
unsafe fn place(p: &str, how: char) -> Option<String> { let w = world()?; if how == 'r' && (w.again.load(Acquire) == 0 || w.kept.load(Acquire) == 0 || !p.contains('~') && !w.marked(p.replace('\\', "/").to_lowercase().as_bytes(), false)) { return None; } if p.contains('\n') { return None; } if how == 'r' || how == 'w' && w.again.load(Acquire) != 0 { if let Some(q) = w.room(p.as_bytes(), false, true) { if how == 'w' { note(b'w', p, None); } return String::from_utf8(q).ok(); } } ask(&format!("file {how} {p}")).filter(|q| q != "=") }
/// The name of something as the system is asked for it, with another path in it.
struct Asked { _name: Vec<u16>, _text: Box<Text>, a: Attributes }
unsafe fn elsewhere(o: *const Attributes, q: &str) -> Asked { let mut n: Vec<u16> = format!(r"\??\{q}").encode_utf16().collect(); let mut t = Box::new(Text { n: n.len() as u16 * 2, max: n.len() as u16 * 2, p: n.as_mut_ptr() }); let a = Attributes { n: (*o).n, root: std::ptr::null_mut(), name: &mut *t, flags: (*o).flags, safe: (*o).safe, how: (*o).how }; Asked { _name: n, _text: t, a } }
/// The same question about where the thing really is.
unsafe fn moved(o: *const Attributes, how: char) -> Option<(Asked, String)> { if ours() || world().is_none() || how == 'r' && again().is_none() { return None; } within(|| { let p = named(o)?; let q = place(&p, how)?; Some((if q == "!" { elsewhere(o, &p) } else { elsewhere(o, &q) }, q)) }) }
/// What becomes of a file that is opened like this.
fn becomes(access: u32, how: u32, options: u32) -> char { if options & 1 != 0 { return if how == 2 || how == 3 { 'd' } else if access & 0x1_0000 != 0 || options & 0x1000 != 0 { 'x' } else { 'r' }; } if access & (2 | 4 | 0x4000_0000 | 0x1000_0000 | 0x1_0000) != 0 || how != 1 || options & 0x1000 != 0 { 'w' } else { 'r' } }
/// Who only reads keeps nobody from giving the file another name or writing to it: elsewhere nobody can, and a new version has to be put in its place.
unsafe fn shared(s: u32, access: u32) -> u32 { if s == 0 || world().is_none() || ours() { s } else if access & (WRITES | 0x1_0000) == 0 && s & 1 != 0 { s | 6 } else { s | 4 } }
const WRITES: u32 = 2 | 4 | 0x4000_0000 | 0x1000_0000;
/// What the program goes through in directories in which this life sees something else than there is: for each what is not to be shown, and what is yet to come.
static LISTS: std::sync::Mutex<Vec<(usize, Vec<String>, Vec<(String, String)>)>> = std::sync::Mutex::new(vec![]); static LISTING: AtomicU32 = AtomicU32::new(0);
/// Where the name stands in what the system says about something in a directory, for each way of saying it.
fn name_at(kind: u32) -> Option<(usize, usize)> { Some(match kind { 1 => (60, 64), 2 => (60, 68), 3 => (60, 94), 12 => (8, 12), 37 => (60, 104), 38 => (60, 80), 60 => (60, 88), 63 => (60, 114), _ => return None }) }
type List = unsafe fn(H, H, P, P, P, P, u32, u32, u32, *const Text) -> St;
/// Goes on through a directory. Waiting for it at another time is something that hardly anybody does: then it stays as the system says.
unsafe fn list(f: List, h: H, e: H, a: P, c: P, i: P, b: P, n: u32, kind: u32, flags: u32, t: *const Text) -> St {
    if ours() || world().is_none() { return f(h, e, a, c, i, b, n, kind, flags, t); } let first = flags & 1 != 0 || LISTING.load(SeqCst) == 0 || !within(|| LISTS.lock().unwrap().iter().any(|l| l.0 == h as usize)); if first { within(|| if let Some(p) = path_of(h) { /* Who asks for one name wants to know of that one, and not what else is there. */ let one = if t.is_null() || (*t).p.is_null() { None } else { Some(String::from_utf16_lossy(std::slice::from_raw_parts((*t).p, (*t).n as usize / 2))).filter(|n| !n.is_empty() && !n.contains(['*', '?', '<', '>', '"'])) }; match one { Some(n) => note(b'l', &format!("{}\\{n}", p.trim_end_matches('\\')), None), None => note(b'r', &p, None) } }); }
    let Some(w) = again() else { return f(h, e, a, c, i, b, n, kind, flags, t) }; let Some((len, at)) = name_at(kind).filter(|_| e.is_null() && a.is_null() && w.kept.load(Acquire) != 0) else { return f(h, e, a, c, i, b, n, kind, flags, t) };
    if first { within(|| { let mut l = LISTS.lock().unwrap(); l.retain(|l| l.0 != h as usize); drop(l); let Some(p) = path_of(h) else { return }; let said = if w.marked(p.replace('\\', "/").to_lowercase().as_bytes(), true) { ask(&format!("list {p}")).unwrap_or_default() } else { String::new() }; let names: Vec<&str> = said.split('/').filter(|x| x.len() > 1).collect(); let like = if t.is_null() || (*t).p.is_null() { None } else { Some(String::from_utf16_lossy(std::slice::from_raw_parts((*t).p, (*t).n as usize / 2)).to_lowercase()) };
        let more = names.iter().filter(|x| !x.starts_with('-') && like.as_ref().is_none_or(|k| fits(k.as_bytes(), x[1..].to_lowercase().as_bytes()))).filter_map(|x| Some((x[1..].to_string(), place(&format!("{}\\{}", p.trim_end_matches('\\'), &x[1..]), 'r').unwrap_or_else(|| format!("{}\\{}", p.trim_end_matches('\\'), &x[1..]))))).collect(); LISTS.lock().unwrap().push((h as usize, names.iter().map(|x| x[1..].to_lowercase()).collect(), more)); LISTING.store(1, SeqCst); }); }
    let hide = within(|| LISTS.lock().unwrap().iter().find(|l| l.0 == h as usize).map(|l| l.1.clone())).unwrap_or_default(); let mut flags = flags; loop {
        let r = f(h, e, a, c, i, b, n, kind, flags, t); if r == 0x103 { return r; } flags &= !1;
        if r == 0 { if hide.is_empty() { return r; } /* What is not to be shown is taken out, and the rest moves up. */ let b = b as *mut u8; let read = |p: *mut u8| u32::from_le_bytes(*(p as *const [u8; 4])) as usize; let (mut from, mut to, mut last) = (0usize, 0usize, None::<usize>); loop { let p = b.add(from); let next = read(p); let k = read(p.add(len)); let name = String::from_utf16_lossy(&std::slice::from_raw_parts(p.add(at), k).chunks(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect::<Vec<_>>()).to_lowercase(); if !hide.contains(&name) { let size = if next != 0 { next } else { at + k }; if from != to { std::ptr::copy(p, b.add(to), size); } last = Some(to); to += (size + 7) & !7; std::ptr::write_unaligned(b.add(last.unwrap()) as *mut u32, (to - last.unwrap()) as u32); } if next == 0 { break; } from += next; } if let Some(l) = last { std::ptr::write_unaligned(b.add(l) as *mut u32, 0); return 0; } continue; }
        // The system has nothing more. What is only there for this life comes now, one after the other.
        let one = within(|| LISTS.lock().unwrap().iter_mut().find(|l| l.0 == h as usize).and_then(|l| l.2.pop())); let Some((name, q)) = one else { return r }; let r = within(|| { let (d, x) = q.rsplit_once('\\').unwrap(); let Ok(d) = open(&format!("{d}\\"), 1, false, 1) else { return -1 }; let mut x: Vec<u16> = x.encode_utf16().collect(); let t = Text { n: x.len() as u16 * 2, max: x.len() as u16 * 2, p: x.as_mut_ptr() }; let r = f(d, std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut(), i, b, n, kind, 3, &t); CloseHandle(d); r }); if r != 0 { continue; }
        let v: Vec<u16> = name.encode_utf16().collect(); if at + v.len() * 2 > n as usize { continue; } let b = b as *mut u8; std::ptr::write_unaligned(b as *mut u32, 0); std::ptr::write_unaligned(b.add(len) as *mut u32, v.len() as u32 * 2); std::ptr::copy_nonoverlapping(v.as_ptr() as *const u8, b.add(at), v.len() * 2); return 0; }
}
/// Whether a name is one that somebody asked for with `*` and `?` in it. The system writes them in some other ways too.
fn fits(k: &[u8], n: &[u8]) -> bool { match (k.first(), n.first()) { (None, None) => true, (Some(b'*' | b'<'), _) => fits(&k[1..], n) || !n.is_empty() && fits(k, &n[1..]), (Some(b'?' | b'>'), Some(_)) => fits(&k[1..], &n[1..]), (Some(b'?' | b'>'), None) => fits(&k[1..], n), (Some(b'"'), None) => fits(&k[1..], n), (Some(b'"'), Some(b'.')) => fits(&k[1..], &n[1..]), (Some(a), Some(b)) => a == b && fits(&k[1..], &n[1..]), _ => false } }
/// What a program asks for by name.
unsafe fn named(a: *const Attributes) -> Option<String> { if a.is_null() || (*a).name.is_null() { return None; } let t = &*(*a).name; let s = if t.p.is_null() { String::new() } else { String::from_utf16_lossy(std::slice::from_raw_parts(t.p, t.n as usize / 2)) }; if (*a).root.is_null() { plain(&s) } else { let d = path_of((*a).root)?; Some(if s.is_empty() { d } else { format!("{}\\{s}", d.trim_end_matches('\\')) }) } }
/// A file was opened, or was not there.
unsafe fn opened(h: *mut H, a: *const Attributes, access: u32, options: u32, new: bool, r: St) { if ours() || world().is_none() { return; } within(|| {
    let missing = r == 0xC000_0034u32 as i32 || r == 0xC000_003Au32 as i32; if r != 0 && !missing { return; } let Some(p) = named(a) else { return }; if missing { note(b'l', &p, None); return; }
    let write = access & (2 | 4 | 0x4000_0000 | 0x1000_0000 | 0x1_0000) != 0 || new || options & 0x1000 != 0; if write { if options & 1 == 0 { note(b'w', &p, None); } return; }
    let mut i = [0u32; 13]; if GetFileType(*h) != 1 || GetFileInformationByHandle(*h, i.as_mut_ptr() as _) == 0 { return; } let dir = i[0] & 0x10 != 0; if dir { note(b'l', &p, None); return; } if access & (1 | 0x20 | 0x8000_0000) == 0 { note(b'l', &p, None); return; }
    let t = (i[6] as i64) << 32 | i[5] as i64; let t = t - EPOCH; note(b'r', &p, Some(((i[8] as u64) << 32 | i[9] as u64, (t / 10_000_000) as u64, (t % 10_000_000 * 100) as u32)));
}); }

// ---- Ports

/// Address and port of a socket address, if it is one that has those.
unsafe fn read_addr(a: *const u8) -> Option<Peer> { if a.is_null() { return None; } let port = u16::from_be_bytes([*a.add(2), *a.add(3)]); let mut b = [0u8; 16]; match *(a as *const u16) { 2 => { std::ptr::copy_nonoverlapping(a.add(4), b.as_mut_ptr(), 4); Some(Peer { family: 4, port, addr: b }) } 23 => { std::ptr::copy_nonoverlapping(a.add(8), b.as_mut_ptr(), 16); Some(Peer { family: 6, port, addr: b }) } _ => None } }
/// Writes one over another, and keeps the kind that the program expects.
unsafe fn write_addr(a: *mut u8, p: &Peer) { let q = p.port.to_be_bytes(); match *(a as *const u16) { 2 if p.family == 4 => { *a.add(2) = q[0]; *a.add(3) = q[1]; std::ptr::copy_nonoverlapping(p.addr.as_ptr(), a.add(4), 4); } 23 => { *a.add(2) = q[0]; *a.add(3) = q[1]; let mut b = p.addr; if p.family == 4 { b = [0; 16]; b[10] = 255; b[11] = 255; b[12..].copy_from_slice(&p.addr[..4]); } std::ptr::copy_nonoverlapping(b.as_ptr(), a.add(8), 16); } _ => {} } }
unsafe fn copied(a: *const u8, n: i32) -> [u64; 16] { let mut b = [0u64; 16]; std::ptr::copy_nonoverlapping(a, b.as_mut_ptr() as *mut u8, (n as usize).min(128)); b }
#[link(name = "ws2_32")] extern "system" { fn WSAGetLastError() -> i32; fn getsockopt(s: usize, l: i32, o: i32, v: *mut u8, n: *mut i32) -> i32; fn setsockopt(s: usize, l: i32, o: i32, v: *const u8, n: i32) -> i32; fn WSASetLastError(e: i32); #[link_name = "WSASocketW"] fn new_socket(f: i32, t: i32, p: i32, i: P, g: u32, x: u32) -> usize; #[link_name = "closesocket"] fn end_socket(s: usize) -> i32; }
unsafe fn option(s: usize, l: i32, o: i32) -> i32 { let (mut v, mut n) = (0i32, 4); getsockopt(s, l, o, &mut v as *mut _ as _, &mut n); v }
unsafe fn stream(s: usize) -> bool { option(s, 0xffff, 0x1008) == 1 }
/// Whether somebody is at the other end already.
unsafe fn on_a_line(s: usize) -> bool { let e = WSAGetLastError(); let (mut b, mut n) = ([0u64; 16], 128); let r = real::getpeername(s, b.as_mut_ptr() as _, &mut n) == 0; WSASetLastError(e); r }
unsafe fn prompt(s: usize) { let on = 1i32; setsockopt(s, 6, 1, &on as *const _ as _, 4); }
unsafe fn lost(e: i32) -> i32 { WSASetLastError(e); -1 }
fn hex(p: &Peer) -> String { p.addr.iter().map(|b| format!("{b:02x}")).collect() }
fn home(family: u16, port: u16) -> Peer { let mut p = Peer { family, port, addr: [0; 16] }; if family == 4 { p.addr[0] = 127; p.addr[3] = 1; } else { p.addr[15] = 1; } p }
/// Whoever is at the other end is not midair, but whoever is behind it.
unsafe fn behind(a: *mut u8) { books().serve(); if let (Some(w), Some(p)) = (world(), read_addr(a)) { let q = w.peers[p.port as usize].get(); if q.family != 0 && (p.family == 4 && p.addr[0] == 127 || p.addr[15] == 1) { write_addr(a, &q); } } }
/// Where a call really goes. What a program sends to itself does not go through midair: living through it again, it will send it again. Everybody else is
/// called by midair, which writes down what is said.
unsafe fn way(s: usize, a: *const u8, n: i32, wait: bool) -> Result<Option<[u64; 16]>, i32> {
    if ours() { return Ok(None); } let (Some(w), Some(p)) = (world(), read_addr(a)) else { return Ok(None) }; let near = if p.family == 4 { p.addr[0] == 127 || p.addr[..4] == [0; 4] } else { p.addr[..15] == [0; 15] }; let mut b = copied(a, n); let at = b.as_mut_ptr() as *mut u8;
    if near { for x in &w.ports { let x = x.load(Acquire); if x != 0 && (x & 0xffff) as u16 == p.port { write_addr(at, &home(p.family, (x >> 16) as u16)); return Ok(Some(b)); } } } if p.port == 0 || !stream(s) || on_a_line(s) { return Ok(None); }
    let r = ask(&format!("call {} {} {} {}", wait as u8, p.family, hex(&p), p.port)).ok_or(10061)?; match r.split_once(' ') { Some(("0", way)) => { prompt(s); write_addr(at, &home(p.family, way.parse().unwrap_or(0))); Ok(Some(b)) } _ => Err(r.parse().unwrap_or(10061)) }
}
type Connect = unsafe extern "system" fn(usize, *const u8, i32, P, u32, P, P) -> i32; static CONNECT_EX: AtomicPtr<c_void> = AtomicPtr::new(std::ptr::null_mut());
/// Calls without waiting: this one a program has to ask for by hand.
unsafe extern "system" fn connect_ex(s: usize, a: *const u8, n: i32, b: P, k: u32, d: P, o: P) -> i32 { let f: Connect = std::mem::transmute(CONNECT_EX.load(SeqCst)); match way(s, a, n, false) { Ok(None) => f(s, a, n, b, k, d, o), Ok(Some(to)) => f(s, to.as_ptr() as _, n, b, k, d, o), Err(e) => { WSASetLastError(e); 0 } } }

places! {
    "ntdll.dll" NtDelayExecution(a: u8, t: *const i64) -> St { until(t, |t| { let r = real::NtDelayExecution(a, t); if r == 0 { TIMEOUT } else { r } }).min_time() }
    // Where the system runs programs of another processor, its libraries do not use each other's functions in the way that a program does.
    "ntdll.dll" RtlDelayExecution(a: u8, t: *const i64) -> St { until(t, |t| { let r = real::RtlDelayExecution(a, t); if r == 0 { TIMEOUT } else { r } }).min_time() }
    "win32u.dll" NtUserMsgWaitForMultipleObjectsEx(n: u32, h: *const H, t: u32, m: u32, f: u32) -> u32 { let d = -(t as i64 * 10_000); until(if t == u32::MAX { std::ptr::null() } else { &d }, |t| real::NtUserMsgWaitForMultipleObjectsEx(n, h, if t.is_null() { u32::MAX } else { ((-*t + 9_999) / 10_000) as u32 }, m, f) as St) as u32 }
    "ntdll.dll" NtWaitForSingleObject(h: H, a: u8, t: *const i64) -> St { until(t, |t| real::NtWaitForSingleObject(h, a, t)) }
    "ntdll.dll" NtWaitForMultipleObjects(n: u32, h: *const H, k: u32, a: u8, t: *const i64) -> St { until(t, |t| real::NtWaitForMultipleObjects(n, h, k, a, t)) }
    "ntdll.dll" NtWaitForAlertByThreadId(a: P, t: *const i64) -> St { until(t, |t| real::NtWaitForAlertByThreadId(a, t)) }
    "ntdll.dll" NtWaitForKeyedEvent(h: H, k: P, a: u8, t: *const i64) -> St { until(t, |t| real::NtWaitForKeyedEvent(h, k, a, t)) }
    "ntdll.dll" NtRemoveIoCompletion(h: H, k: P, v: P, s: P, t: *const i64) -> St { until(t, |t| real::NtRemoveIoCompletion(h, k, v, s, t)) }
    "ntdll.dll" NtRemoveIoCompletionEx(h: H, i: P, n: u32, r: P, t: *const i64, a: u8) -> St { until(t, |t| real::NtRemoveIoCompletionEx(h, i, n, r, t, a)) }
    "ntdll.dll" NtSetTimer(h: H, d: *const i64, f: P, x: P, r: u8, e: i32, p: *mut u8) -> St { if !d.is_null() && f.is_null() { let (a, b) = (h as usize, r); if let Some(s) = timer(h, *d, e as i64 * 1_000_000, move |t| { let mut p = 0; real::NtSetTimer(a as H, &t, std::ptr::null_mut(), std::ptr::null_mut(), b, 0, &mut p) }) { if !p.is_null() { *p = 0; } return s; } } real::NtSetTimer(h, d, f, x, r, e, p) }
    "ntdll.dll" NtSetTimerEx(h: H, c: u32, i: P, n: u32) -> St { /* When, what then, for whom, why, how often, how late it may be. */ if c == 0 && !i.is_null() && n >= 40 { let q = i as *const usize; let (due, f, why) = (*(i as *const i64), *q.add(1), *q.add(3)); let (every, slack) = (*(q.add(4) as *const u32), *(q.add(4) as *const u32).add(1)); if f == 0 && why == 0 { let a = h as usize; if let Some(s) = timer(h, due, every as i64 * 1_000_000, move |t| { let b = [t as usize, 0, 0, 0, (slack as usize) << 32, 0]; real::NtSetTimerEx(a as H, 0, b.as_ptr() as P, 48) }) { return s; } } } real::NtSetTimerEx(h, c, i, n) }
    "ntdll.dll" NtSetTimer2(h: H, d: *const i64, e: *const i64, p: P) -> St { if !d.is_null() { let a = h as usize; let more = if p.is_null() { None } else { Some(std::ptr::read(p as *const [u64; 2])) }; let every = if e.is_null() { 0 } else { *e * 100 }; if let Some(s) = timer(h, *d, every, move |t| { let mut m = more.unwrap_or([0; 2]); real::NtSetTimer2(a as H, &t, std::ptr::null(), if more.is_some() { m.as_mut_ptr() as P } else { std::ptr::null_mut() }) }) { return s; } } real::NtSetTimer2(h, d, e, p) }
    "ntdll.dll" NtCancelTimer(h: H, s: *mut u8) -> St { no_timer(h); real::NtCancelTimer(h, s) }
    "ntdll.dll" NtCancelTimer2(h: H, p: P) -> St { no_timer(h); real::NtCancelTimer2(h, p) }
    "ntdll.dll" NtCreateThreadEx(h: *mut H, a: u32, o: P, p: H, f: P, x: P, g: u32, z: usize, s: usize, m: usize, l: P) -> St { if world().is_none() || ours() || p as isize != -1 { return real::NtCreateThreadEx(h, a, o, p, f, x, g, z, s, m, l); } let r = real::NtCreateThreadEx(h, a | 0x0800 | 2, o, p, f, x, g | 1, z, s, m, l); if r >= 0 { let (who, kids, k) = me(); THREAD.set((who, kids + 1, k)); let t = *h; within(|| { let (n, w) = (thread_of(t), mix(who, kids + 1) | 1); settle(n, w); BORN.lock().unwrap().push((n, w)); let told = enrol(n, w); /* Whoever starts a thread may be told its number at once. */ if !l.is_null() { let k = (*(l as *const usize)).saturating_sub(8) / 32; for i in 0..k { let a = (l as *const usize).add(1 + 4 * i); if *a & 0xffff == 3 && *a.add(1) >= 16 { *(*a.add(2) as *mut usize).add(1) = told as usize; } } } if g & 1 == 0 { ResumeThread(t); } }); } r }
    "ntdll.dll" NtOpenProcess(h: *mut H, a: u32, o: P, c: *const [usize; 2]) -> St { if ours() || c.is_null() { return real::NtOpenProcess(h, a, o, c); } let c = [mean((*c)[0] as u32) as usize, mean_thread((*c)[1] as u32) as usize]; real::NtOpenProcess(h, a, o, &c) }
    "ntdll.dll" NtOpenThread(h: *mut H, a: u32, o: P, c: *const [usize; 2]) -> St { if ours() || c.is_null() { return real::NtOpenThread(h, a, o, c); } let c = [mean((*c)[0] as u32) as usize, mean_thread((*c)[1] as u32) as usize]; real::NtOpenThread(h, a, o, &c) }
    "kernelbase.dll" GetThreadId(t: H) -> u32 { tell_thread(real::GetThreadId(t)) }
    "kernelbase.dll" GetProcessId(p: H) -> u32 { tell(real::GetProcessId(p)) }
    "ntdll.dll" NtQueryInformationProcess(p: H, c: u32, b: P, n: u32, r: *mut u32) -> St { let s = real::NtQueryInformationProcess(p, c, b, n, r); if s >= 0 && c == 0 && n >= 48 && !ours() { let at = (b as *mut usize).add(if n >= 64 { 5 } else { 4 }); if *at as u32 != 0 { *at = tell(*at as u32) as usize; *at.add(1) = over(*at.add(1) as u32) as usize; } } s }
    "ntdll.dll" NtQuerySystemInformation(c: u32, b: P, n: u32, r: *mut u32) -> St { let s = real::NtQuerySystemInformation(c, b, n, r); if s < 0 || c != 5 || ours() || world().is_none() { return s; } let Some((told, main)) = numbers() else { return s }; let me = pid(); let mut p = b as *mut u8; loop { let at = p.add(80) as *mut usize; let id = *at as u32; if id == main || id == told { *at.add(1) = over(*at.add(1) as u32) as usize; *at = (if id == main { told } else { main }) as usize; } else { *at.add(1) = tell(*at.add(1) as u32) as usize; } for k in 0..*(p.add(4) as *const u32) as usize { let t = p.add(256 + 80 * k + 40) as *mut usize; *t = *at; if id == me { *t.add(1) = tell_thread(*t.add(1) as u32) as usize; } } let next = *(p as *const u32); if next == 0 { return s; } p = p.add(next as usize); } }
    "kernelbase.dll" GenerateConsoleCtrlEvent(e: u32, p: u32) -> i32 { real::GenerateConsoleCtrlEvent(e, mean(p)) }
    "kernelbase.dll" AttachConsole(p: u32) -> i32 { real::AttachConsole(mean(p)) }
    "user32.dll" GetWindowThreadProcessId(w: H, p: *mut u32) -> u32 { let t = real::GetWindowThreadProcessId(w, p); if !p.is_null() { *p = tell(*p); } tell_thread(t) }
    "user32.dll" PostThreadMessageW(t: u32, m: u32, a: usize, b: usize) -> i32 { real::PostThreadMessageW(mean_thread(t), m, a, b) }
    "user32.dll" PostThreadMessageA(t: u32, m: u32, a: usize, b: usize) -> i32 { real::PostThreadMessageA(mean_thread(t), m, a, b) }
    "user32.dll" SetWindowsHookExW(k: i32, f: P, m: H, t: u32) -> H { real::SetWindowsHookExW(k, f, m, mean_thread(t)) }
    "user32.dll" SetWindowsHookExA(k: i32, f: P, m: H, t: u32) -> H { real::SetWindowsHookExA(k, f, m, mean_thread(t)) }
    "user32.dll" AttachThreadInput(a: u32, b: u32, on: i32) -> i32 { real::AttachThreadInput(mean_thread(a), mean_thread(b), on) }
    "user32.dll" EnumThreadWindows(t: u32, f: P, x: P) -> i32 { real::EnumThreadWindows(mean_thread(t), f, x) }
    "user32.dll" GetGUIThreadInfo(t: u32, i: P) -> i32 { real::GetGUIThreadInfo(mean_thread(t), i) }
    "user32.dll" GetKeyboardLayout(t: u32) -> H { real::GetKeyboardLayout(mean_thread(t)) }
    "user32.dll" AllowSetForegroundWindow(p: u32) -> i32 { real::AllowSetForegroundWindow(mean(p)) }
    // Nobody may write to a part of a program while it is in use, so midair has to make room for the next version of it.
    "ntdll.dll" NtCreateSection(h: *mut H, a: u32, o: P, n: P, g: u32, k: u32, f: H) -> St { let r = real::NtCreateSection(h, a, o, n, g, k, f); if r >= 0 && !f.is_null() && !ours() && world().is_some() && matches!(g & 0xff, 2 | 8 | 0x10 | 0x20 | 0x80) { within(|| if let Some(p) = path_of(f) { if !systems_own(&p) { ask(&format!("loose {p}")); } }); } r }
    // Whoever waits for a disk works: nothing from outside is needed for it to go on.
    "ntdll.dll" NtReadFile(h: H, e: H, a: P, x: P, i: P, b: P, n: u32, o: P, k: P) -> St { let f = || real::NtReadFile(h, e, a, x, i, b, n, o, k); if again().is_some() && !ours() && on_disk(h) { works(f) } else { outside(f) } }
    "ntdll.dll" NtWriteFile(h: H, e: H, a: P, x: P, i: P, b: P, n: u32, o: P, k: P) -> St { let f = || real::NtWriteFile(h, e, a, x, i, b, n, o, k); if again().is_some() && !ours() && on_disk(h) { works(f) } else { outside(f) } }
    "ntdll.dll" NtFsControlFile(h: H, e: H, a: P, x: P, i: P, c: u32, b: P, n: u32, o: P, m: u32) -> St { outside(|| real::NtFsControlFile(h, e, a, x, i, c, b, n, o, m)) }
    "ntdll.dll" NtDeviceIoControlFile(h: H, e: H, a: P, x: P, i: P, c: u32, b: P, n: u32, o: P, m: u32) -> St { outside(|| real::NtDeviceIoControlFile(h, e, a, x, i, c, b, n, o, m)) }
    "ntdll.dll" NtLockFile(h: H, e: H, a: P, x: P, i: P, o: P, n: P, k: P, f: u8, l: u8) -> St { outside(|| real::NtLockFile(h, e, a, x, i, o, n, k, f, l)) }
    "ntdll.dll" NtTerminateProcess(h: H, s: St) -> St { if let Some(w) = again() { let p = if h.is_null() || h as isize == -1 { pid() } else { within(|| real::GetProcessId(h)) }; if p != 0 && !w.going.iter().any(|g| g.load(SeqCst) == p) { let _ = w.going.iter().any(|g| g.compare_exchange(0, p, SeqCst, SeqCst).is_ok()); } } real::NtTerminateProcess(h, s) }
    "ntdll.dll" NtCreateFile(h: *mut H, a: u32, o: *mut Attributes, i: P, z: P, f: u32, s: u32, d: u32, c: u32, e: P, n: u32) -> St { let how = becomes(a, d, c); let m = moved(o, if how == 'r' && a & WRITES != 0 { 'w' } else { how }); let s = shared(s, a); let r = match &m { Some((x, q)) => works(|| real::NtCreateFile(h, a, &x.a as *const _ as _, i, z, f, s, if q == "!" { 3 } else { d }, c, e, n)), None => works(|| real::NtCreateFile(h, a, o, i, z, f, s, d, c, e, n)) }; opened(h, o, a, c, d != 1, r); r }
    "ntdll.dll" NtOpenFile(h: *mut H, a: u32, o: *mut Attributes, i: P, s: u32, c: u32) -> St { let mut how = becomes(a, 1, c); if how == 'w' && a & WRITES == 0 && c & 1 == 0 && !ours() && world().is_some() && within(|| named(o).is_some_and(|p| std::path::Path::new(&place(&p, 'r').unwrap_or(p)).is_dir())) { how = 'm'; } let m = moved(o, how); let s = shared(s, a); let r = match &m { Some((x, _)) => real::NtOpenFile(h, a, &x.a as *const _ as _, i, s, c), None => real::NtOpenFile(h, a, o, i, s, c) }; opened(h, o, a, c, false, r); r }
    "ntdll.dll" NtDeleteFile(o: *mut Attributes) -> St { match moved(o, 'w') { Some((x, _)) => real::NtDeleteFile(&x.a as *const _ as _), None => real::NtDeleteFile(o) } }
    "ntdll.dll" NtSetInformationFile(h: H, i: P, b: P, n: u32, c: u32) -> St { if !matches!(c, 10 | 11 | 56 | 65 | 66 | 72) || ours() || world().is_none() || n < 20 { return real::NtSetInformationFile(h, i, b, n, c); } // It is to have another name, or one more.
        let q = b as *const u8; let to = within(|| { let k = u32::from_le_bytes(*(q.add(16) as *const [u8; 4])) as usize; let mut v: Vec<u16> = std::slice::from_raw_parts(q.add(20), k).chunks(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect(); let mut root = std::ptr::read_unaligned(q.add(8) as *const H); if root.is_null() && !v.contains(&(b'\\' as u16)) { /* Only the last part of the name is another one. */ let was = path_of(h)?; let d = was.rsplit_once('\\')?.0.to_string(); v = format!(r"\??\{d}\{}", String::from_utf16_lossy(&v)).encode_utf16().collect(); root = std::ptr::null_mut(); } let mut t = Text { n: v.len() as u16 * 2, max: v.len() as u16 * 2, p: v.as_mut_ptr() }; let a = Attributes { n: 48, root, name: &mut t, flags: 0, safe: std::ptr::null_mut(), how: std::ptr::null_mut() }; let p = named(&a)?; let q = place(&p, 'w'); /* With a directory comes all that is in it. */ note(if path_of(h).is_some_and(|w| std::fs::metadata(w).is_ok_and(|m| m.is_dir())) { b'm' } else { b'w' }, &p, None); q });
        let Some(to) = to else { return real::NtSetInformationFile(h, i, b, n, c) }; let v: Vec<u16> = format!(r"\??\{to}").encode_utf16().collect(); let mut m = vec![0u64; (24 + v.len() * 2) / 8 + 2]; let p = m.as_mut_ptr() as *mut u8; std::ptr::copy_nonoverlapping(q, p, 8); std::ptr::write_unaligned(p.add(16) as *mut u32, v.len() as u32 * 2); std::ptr::copy_nonoverlapping(v.as_ptr() as *const u8, p.add(20), v.len() * 2); real::NtSetInformationFile(h, i, p as P, 20 + v.len() as u32 * 2, c) }
    "ntdll.dll" NtQueryDirectoryFile(h: H, e: H, a: P, c: P, i: P, b: P, n: u32, k: u32, one: u8, t: *const Text, again_: u8) -> St { unsafe fn f(h: H, e: H, a: P, c: P, i: P, b: P, n: u32, k: u32, g: u32, t: *const Text) -> St { real::NtQueryDirectoryFile(h, e, a, c, i, b, n, k, (g >> 1 & 1) as u8, t, (g & 1) as u8) } list(f, h, e, a, c, i, b, n, k, (one != 0) as u32 * 2 | (again_ != 0) as u32, t) }
    "ntdll.dll" NtQueryDirectoryFileEx(h: H, e: H, a: P, c: P, i: P, b: P, n: u32, k: u32, g: u32, t: *const Text) -> St { list(real::NtQueryDirectoryFileEx, h, e, a, c, i, b, n, k, g, t) }
    "ntdll.dll" NtClose(h: H) -> St { if LISTING.load(Relaxed) != 0 && !ours() { within(|| LISTS.lock().unwrap().retain(|l| l.0 != h as usize)); } real::NtClose(h) }
    "kernelbase.dll" GetFinalPathNameByHandleW(h: H, b: *mut u16, n: u32, g: u32) -> u32 { let r = real::GetFinalPathNameByHandleW(h, b, n, g); if ours() || world().is_none() || g & 7 != 0 || r == 0 || r >= n { return r; } let was = String::from_utf16_lossy(std::slice::from_raw_parts(b, r as usize)); if !was.contains("midair-") { return r; } let Some(q) = plain(&was).and_then(|p| ask(&format!("back {p}"))).filter(|q| !q.is_empty()) else { return r }; let v: Vec<u16> = format!(r"\\?\{q}").encode_utf16().collect(); if v.len() >= n as usize { return v.len() as u32 + 1; } std::ptr::copy_nonoverlapping(v.as_ptr(), b, v.len()); *b.add(v.len()) = 0; v.len() as u32 }
    "ntdll.dll" NtQueryAttributesFile(o: *mut Attributes, b: P) -> St { let r = match moved(o, 'r') { Some((x, _)) => real::NtQueryAttributesFile(&x.a as *const _ as _, b), None => real::NtQueryAttributesFile(o, b) }; looked(o, r); r }
    "ntdll.dll" NtQueryFullAttributesFile(o: *mut Attributes, b: P) -> St { let r = match moved(o, 'r') { Some((x, _)) => real::NtQueryFullAttributesFile(&x.a as *const _ as _, b), None => real::NtQueryFullAttributesFile(o, b) }; looked(o, r); r }
    "ntdll.dll" NtQueryInformationByName(o: *mut Attributes, i: P, b: P, n: u32, c: u32) -> St { let r = match moved(o, 'r') { Some((x, _)) => real::NtQueryInformationByName(&x.a as *const _ as _, i, b, n, c), None => real::NtQueryInformationByName(o, i, b, n, c) }; looked(o, r); r }
    "ntdll.dll" RtlQueryPerformanceCounter(p: *mut i64) -> i32 { let r = real::RtlQueryPerformanceCounter(p); steady(p); r }
    "ntdll.dll" NtQueryPerformanceCounter(p: *mut i64, f: *mut i64) -> St { let r = real::NtQueryPerformanceCounter(p, f); if r >= 0 { steady(p); } r }
    "ntdll.dll" NtQuerySystemTime(p: *mut i64) -> St { *p = filetime(day()); 0 }
    "kernelbase.dll" GetSystemTimeAsFileTime(p: *mut i64) -> () { std::ptr::write_unaligned(p, filetime(day())); }
    "kernelbase.dll" GetSystemTimePreciseAsFileTime(p: *mut i64) -> () { std::ptr::write_unaligned(p, filetime(day())); }
    "kernelbase.dll" GetSystemTime(p: P) -> () { let t = filetime(day()) as u64; FileTimeToSystemTime(&t, p); }
    "kernelbase.dll" GetLocalTime(p: P) -> () { let t = filetime(day()) as u64; let mut u = [0u16; 8]; FileTimeToSystemTime(&t, u.as_mut_ptr() as _); SystemTimeToTzSpecificLocalTime(std::ptr::null_mut(), u.as_mut_ptr() as _, p); }
    "kernelbase.dll" GetTickCount() -> u32 { (ticks() / 10_000) as u32 }
    "kernelbase.dll" GetTickCount64() -> u64 { (ticks() / 10_000) as u64 }
    "kernelbase.dll" QueryInterruptTime(p: *mut i64) -> () { *p = ticks(); }
    "kernelbase.dll" QueryUnbiasedInterruptTime(p: *mut i64) -> i32 { *p = ticks() - *(0x7ffe_03b0 as *const i64); 1 }
    "winmm.dll" timeGetTime() -> u32 { (ticks() / 10_000) as u32 }
    "kernelbase.dll" CreateProcessInternalW(k: H, a: *const u16, c: *mut u16, s: P, t: P, i: i32, f: u32, e: P, d: *const u16, u: P, p: *mut [usize; 3], n: P) -> i32 { if world().is_none() || ours() { return real::CreateProcessInternalW(k, a, c, s, t, i, f, e, d, u, p, n); } works(|| { let r = real::CreateProcessInternalW(k, a, c, s, t, i, f | 4, e, d, u, p, n); if r != 0 { let [h, m, _] = *p; within(|| { let mut b = [0u16; 1024]; GetModuleFileNameW(ITSELF.load(SeqCst), b.as_mut_ptr(), 1024); inject(h as H, &b, world().map_or(0, |w| secret_of(&w.seed.get()))); if f & 4 == 0 { ResumeThread(m as H); } }); } r }) }
    "bcryptprimitives.dll" ProcessPrng(p: *mut u8, n: usize) -> i32 { if chance(p, n) { return 1; } real::ProcessPrng(p, n) }
    "bcrypt.dll" BCryptGenRandom(a: H, p: *mut u8, n: u32, f: u32) -> St { if chance(p, n as usize) { return 0; } real::BCryptGenRandom(a, p, n, f) }
    "cryptbase.dll" SystemFunction036(p: *mut u8, n: u32) -> u8 { if chance(p, n as usize) { return 1; } real::SystemFunction036(p, n) }
    "ws2_32.dll" bind(s: usize, a: *const u8, n: i32) -> i32 { if *(a as *const u16) == 1 && world().is_some() && !ours() { within(|| { let b = std::slice::from_raw_parts(a.add(2), (n as usize).saturating_sub(2)); let e = b.iter().position(|c| *c == 0).unwrap_or(b.len()); if e > 0 { if let Ok(p) = std::path::absolute(&*String::from_utf8_lossy(&b[..e])) { note(b'w', &p.to_string_lossy(), None); } } }); }
        let Some(p) = read_addr(a).filter(|_| world().is_some() && !ours()) else { return real::bind(s, a, n) }; if !stream(s) { return real::bind(s, a, n); }
        // Midair has the port that the program asks for; the program gets one that only midair knows.
        let only = if p.family == 6 { option(s, 41, 27) } else { 0 }; let mut b = copied(a, n); let at = b.as_mut_ptr() as *mut u8; /* Not the very one that it asks for. */ let keep = if p.port != 0 { let k = new_socket(if p.family == 4 { 2 } else { 23 }, 1, 6, std::ptr::null_mut(), 0, 0x81); real::bind(k, a, n); k } else { usize::MAX }; let got = port(tid(), |i| { write_addr(at, &home(p.family, i)); real::bind(s, at, n) == 0 }); if keep != usize::MAX { end_socket(keep); } if !got { return real::bind(s, a, n); } let mut m = 128; real::getsockname(s, at, &mut m); let private = read_addr(at).map_or(0, |p| p.port);
        match ask(&format!("bind {} {} {} {private} {only} 0", p.family, hex(&p), p.port)).and_then(|s| s.parse::<i32>().ok()) { Some(0) => { prompt(s); 0 } Some(e) => lost(e), None => lost(10049) } }
    "ws2_32.dll" listen(s: usize, n: i32) -> i32 { let r = real::listen(s, n); if r == 0 && world().is_some() && !ours() && stream(s) { let mut b = [0u64; 16]; let mut m = 128; real::getsockname(s, b.as_mut_ptr() as _, &mut m); if let Some(p) = read_addr(b.as_ptr() as _) { ask(&format!("listen {}", p.port)); } } r }
    "ws2_32.dll" getsockname(s: usize, a: *mut u8, n: *mut i32) -> i32 { let r = real::getsockname(s, a, n); if r == 0 { if let (Some(w), Some(p)) = (world(), read_addr(a)) { if p.port != 0 { if let Some(i) = w.ports.iter().position(|x| x.load(Acquire) >> 16 == p.port as u64) { write_addr(a, &w.homes[i].get()); } } } } r }
    "ws2_32.dll" getpeername(s: usize, a: *mut u8, n: *mut i32) -> i32 { let r = real::getpeername(s, a, n); if r == 0 { behind(a); } r }
    // Most let somebody in without waiting for it, and say so afterwards in this way.
    "ws2_32.dll" setsockopt(s: usize, l: i32, o: i32, v: *const u8, n: i32) -> i32 { let r = real::setsockopt(s, l, o, v, n); if r == 0 && l == 0xffff && o == 0x700b { books().serve(); } r }
    "ws2_32.dll" accept(s: usize, a: *mut u8, n: *mut i32) -> usize { let r = real::accept(s, a, n); if r as isize != -1 { behind(a); } r }
    "ws2_32.dll" WSAAccept(s: usize, a: *mut u8, n: *mut i32, f: P, x: usize) -> usize { let r = real::WSAAccept(s, a, n, f, x); if r as isize != -1 { behind(a); } r }
    "ws2_32.dll" connect(s: usize, a: *const u8, n: i32) -> i32 { match way(s, a, n, true) { Ok(None) => real::connect(s, a, n), Ok(Some(b)) => real::connect(s, b.as_ptr() as _, n), Err(e) => lost(e) } }
    "ws2_32.dll" WSAConnect(s: usize, a: *const u8, n: i32, c: P, d: P, q: P, g: P) -> i32 { match way(s, a, n, true) { Ok(None) => real::WSAConnect(s, a, n, c, d, q, g), Ok(Some(b)) => real::WSAConnect(s, b.as_ptr() as _, n, c, d, q, g), Err(e) => lost(e) } }
    "ws2_32.dll" WSAIoctl(s: usize, c: u32, i: P, n: u32, o: P, m: u32, k: P, v: P, f: P) -> i32 { let r = real::WSAIoctl(s, c, i, n, o, m, k, v, f); if r == 0 && c == 0xc800_0006 && n >= 16 && m >= 8 && !ours() && std::ptr::read_unaligned(i as *const [u32; 4]) == [0x25a2_07b9, 0x4660_ddf3, 0xe576_e98e, 0x3e06_748c] { let p = o as *mut *mut c_void; if *p != connect_ex as *mut c_void { CONNECT_EX.store(*p, SeqCst); *p = connect_ex as *mut c_void; } } r }
    "ws2_32.dll" select(n: i32, r: *mut [u64; 65], w: *mut [u64; 65], e: *mut [u64; 65], t: *const [i32; 2]) -> i32 { let Some(v) = again().filter(|_| !t.is_null() && *t != [0, 0] && !ours()) else { return real::select(n, r, w, e, t) }; let end = now() + (*t)[0] as i64 * SEC + (*t)[1] as i64 * 1000; let keep = |p: *mut [u64; 65]| (!p.is_null()).then(|| *p); let was = [keep(r), keep(w), keep(e)];
        wait(v, end, |k| { for (p, o) in [r, w, e].into_iter().zip(&was) { if let Some(o) = o { *p = *o; } } let t = [(k / SEC) as i32, (k % SEC / 1000) as i32]; let x = real::select(n, r, w, e, &t); (x != 0).then_some(x) }).unwrap_or(0) }
    "ws2_32.dll" WSAPoll(p: P, n: u32, t: i32) -> i32 { let Some(v) = again().filter(|_| t > 0 && !ours()) else { return real::WSAPoll(p, n, t) }; wait(v, now() + t as i64 * 1_000_000, |k| { let x = real::WSAPoll(p, n, (k / 1_000_000) as i32); if x == 0 && k > 0 && k < 1_000_000 { doze(k); } (x != 0).then_some(x) }).unwrap_or(0) }
}
trait Time { fn min_time(self) -> Self; } impl Time for St { /** Sleeping until the time is over is no failure. */ fn min_time(self) -> St { if self == TIMEOUT { 0 } else { self } } }
/// How often the finest clock ticks in a second.
fn since_start_rate() -> i64 { static R: AtomicI64 = AtomicI64::new(0); let r = R.load(Relaxed); if r != 0 { return r; } let (mut a, mut f) = (0, 0); unsafe { real::NtQueryPerformanceCounter(&mut a, &mut f); } R.store(f.max(1), Relaxed); f.max(1) }
/// The program only looked at a file, or looked for it in vain.
unsafe fn looked(a: *const Attributes, r: St) { if ours() || world().is_none() || r != 0 && r != 0xC000_0034u32 as i32 && r != 0xC000_003Au32 as i32 { return; } within(|| if let Some(p) = named(a) { note(b'l', &p, None); }); }

// ---- The beginning

static ITSELF: AtomicPtr<c_void> = AtomicPtr::new(std::ptr::null_mut());
unsafe extern "system" fn loaded(why: u32, m: *const Loaded, _: P) { if why == 1 && !PIECES_TO.load(SeqCst).is_null() { let t = &*(*m).base; piece_said(format!("module {:?} {}", (*m).at, String::from_utf16_lossy(std::slice::from_raw_parts(t.p, t.n as usize / 2)))); } if why == 2 { for s in &STRETCHES { s.store(0, Relaxed); } } if why != 1 || m.is_null() || (*m).base.is_null() { return; } let t = &*(*m).base; let n = String::from_utf16_lossy(std::slice::from_raw_parts(t.p, t.n as usize / 2)); within(|| { take(&n, (*m).at); page_reads((*m).at); no_chance((*m).at); carried((*m).at); }); }
/// Looking for who breaks: where that was.
#[link(name = "kernel32")] extern "system" { fn AddVectoredExceptionHandler(first: u32, f: unsafe extern "system" fn(*const *const Broken) -> i32) -> P; }
#[repr(C)] struct Broken { code: u32, flags: u32, more: P, at: usize, n: u32, about: [usize; 15] }
unsafe extern "system" fn broke(x: *const *const Broken) -> i32 { static N: AtomicU32 = AtomicU32::new(0); let e = &**x; if e.code == 0xC000_0005 && N.fetch_add(1, SeqCst) < 3 { /* It may be midair's own part that broke, so none of that is used here. */
    let say = |m: String| { let (mut i, m) = ([0usize; 2], m + "\n"); let h = told_to() as H; let f = was::NtWriteFile.load(SeqCst); if !f.is_null() { real::NtWriteFile(h, std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut(), i.as_mut_ptr() as P, m.as_ptr() as P, m.len() as u32, std::ptr::null_mut(), std::ptr::null_mut()); } };
    let mut m = std::ptr::null_mut(); RtlPcToFileHeader(e.at, &mut m); let mine = ITSELF.load(SeqCst); say(format!("broke in {} at {:x} ({:x} in {m:?}, midair is at {mine:?}), {:x?}", tid(), e.at, e.at.wrapping_sub(m as usize), &e.about[..2])); if m == mine { say(format!("broke midair_outside.dll+{:x}", e.at - m as usize)); } say(format!("broke by {}", callers())); } 0 }
/// Looking for what differs: every piece of memory that is asked for.
static PIECES: AtomicPtr<c_void> = AtomicPtr::new(std::ptr::null_mut());
static PIECES_TO: AtomicPtr<c_void> = AtomicPtr::new(std::ptr::null_mut());
fn piece_said(m: String) { let m = format!("{m}\n"); let mut n = 0; unsafe { WriteFile(PIECES_TO.load(SeqCst), m.as_ptr() as _, m.len() as u32, &mut n, std::ptr::null_mut()); } }
unsafe extern "system" fn piece(h: P, g: u32, n: usize) -> P { type F = unsafe extern "system" fn(P, u32, usize) -> P; static AT: AtomicU32 = AtomicU32::new(0); let there: usize; #[cfg(target_arch = "x86_64")] std::arch::asm!("mov {}, gs:[0x58]", out(reg) there); #[cfg(target_arch = "aarch64")] std::arch::asm!("ldr {}, [x18, #0x58]", out(reg) there); let r = std::mem::transmute::<P, F>(PIECES.load(SeqCst))(h, g, n);
    let me = tid(); /* A thread that only begins has nothing of its own yet. */ if there != 0 && AT.load(SeqCst) != me { while AT.compare_exchange(0, me, SeqCst, SeqCst).is_err() { std::hint::spin_loop(); } let was = IN.replace(true); let mut a = [0usize; 12]; let k = RtlCaptureStackBackTrace(1, 12, a.as_mut_ptr(), std::ptr::null_mut()) as usize; piece_said(format!("heap {n:x} {:x} {} {:x} {}", h as usize & 0xffff_ffff, was as u8, r as usize & 0xffff_ffff, a[..k].iter().map(|a| format!("{a:x}")).collect::<Vec<_>>().join(" "))); IN.set(was); AT.store(0, SeqCst); } r }
#[no_mangle] pub unsafe extern "system" fn DllMain(m: H, why: u32, _: P) -> i32 { if why == 3 { leaves(); } if why != 1 || !ITSELF.load(SeqCst).is_null() { return 1; } ITSELF.store(m, SeqCst); if let Some(to) = std::env::var_os("MIDAIR_HEAP") { if let Ok(h) = open(&format!("{}{:08}", to.to_string_lossy(), pid()), 4, true, 0) { PIECES_TO.store(h, SeqCst); let f = turn(GetProcAddress(GetModuleHandleW(wide("ntdll.dll".as_ref()).as_ptr()), c"RtlAllocateHeap".as_ptr() as _) as _, piece as _); PIECES.store(f as _, SeqCst); piece_said(format!("in {f:?} ours {m:?}")); } } let mut b = [0u16; 1024]; let n = GetEnvironmentVariableW(wide("MIDAIR_LIFE".as_ref()).as_ptr(), b.as_mut_ptr(), 1024) as usize; if n == 0 || n >= 1024 { return 1; } let d: std::path::PathBuf = <std::ffi::OsString as std::os::windows::ffi::OsStringExt>::from_wide(&b[..n]).into();
    let w = map(&d.join("world"), true, std::mem::size_of::<World>()); if w.is_null() { return 1; } OWN.store(map(&d.join("asked"), true, std::mem::size_of::<Book>()) as _, SeqCst); /* The first life has nothing before it, but does the same: who comes later is to find everything in the same place. */ OLD.store(map(&d.join("before"), false, std::mem::size_of::<Book>()) as _, SeqCst); own_page(&d.join("ticks")); LIFE.set(d).ok(); IN.set(true);
    for n in ["ntdll.dll", "kernelbase.dll", "kernel32.dll", "winmm.dll", "bcryptprimitives.dll", "bcrypt.dll", "cryptbase.dll", "ws2_32.dll", "win32u.dll", "user32.dll"] { let h = GetModuleHandleW(wide(n.as_ref()).as_ptr()); if !h.is_null() { take(n, h); } } let mut k = std::ptr::null_mut(); LdrRegisterDllNotification(0, loaded, std::ptr::null_mut(), &mut k); if doubt() { told_to(); AddVectoredExceptionHandler(1, broke); }
    // The first thread of the program is not the one that this runs in.
    part_heaps(); STRAY.store(1, SeqCst); let _ = (*(w as *const World)).main.compare_exchange(0, pid(), SeqCst, SeqCst); let n = GetModuleFileNameW(std::ptr::null_mut(), b.as_mut_ptr(), 1024) as usize; WORLD.store(w as _, SeqCst); page_reads(GetModuleHandleW(std::ptr::null()) as _); no_chance(GetModuleHandleW(std::ptr::null()) as _); carried(GetModuleHandleW(std::ptr::null()) as _); if let Some(p) = plain(&String::from_utf16_lossy(&b[..n])) { note(b'r', &p, None); } IN.set(false); 1 }
