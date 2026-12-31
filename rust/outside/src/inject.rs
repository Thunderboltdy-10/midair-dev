// Puts midair's part into a program that has not begun yet. Midair itself does this for what it starts, and its part in a program for all that this one starts.
#[link(name = "kernel32")] extern "system" {
    fn VirtualAllocEx(p: H, a: *mut c_void, n: usize, t: u32, g: u32) -> *mut c_void; fn WriteProcessMemory(p: H, a: *mut c_void, b: *const c_void, n: usize, w: *mut usize) -> i32; fn CreateRemoteThread(p: H, s: *mut c_void, n: usize, f: *const c_void, a: *mut c_void, g: u32, i: *mut u32) -> H;
    fn GetExitCodeThread(t: H, c: *mut u32) -> i32; fn GetProcAddress(m: H, n: *const u8) -> *const c_void; fn GetModuleHandleW(n: *const u16) -> H; fn VirtualFreeEx(p: H, a: *mut c_void, n: usize, t: u32) -> i32; fn IsWow64Process2(p: H, a: *mut u16, b: *mut u16) -> i32; fn GetCurrentProcess() -> H;
    fn WaitForSingleObject(h: H, t: u32) -> u32; fn CloseHandle(h: H) -> i32;
}
fn wide(s: &std::ffi::OsStr) -> Vec<u16> { std::os::windows::ffi::OsStrExt::encode_wide(s).chain([0]).collect() }
/// `p` stands still, and nothing in it has run yet. The first thing that runs in it is this.
unsafe fn inject(p: H, library: &[u16]) -> bool {
    let kind = |p: H| { let (mut a, mut b) = (0u16, 0u16); IsWow64Process2(p, &mut a, &mut b); (a, b) }; if kind(p) != kind(GetCurrentProcess()) { return false; }
    calm(p); let n = library.len() * 2; let at = VirtualAllocEx(p, std::ptr::null_mut(), n, 0x3000, 4); if at.is_null() { return false; } let load = GetProcAddress(GetModuleHandleW(wide("kernel32.dll".as_ref()).as_ptr()), c"LoadLibraryW".as_ptr() as _);
    let mut done = false; if WriteProcessMemory(p, at, library.as_ptr() as _, n, std::ptr::null_mut()) != 0 { let t = CreateRemoteThread(p, std::ptr::null_mut(), 0, load, at, 0, std::ptr::null_mut()); if !t.is_null() { WaitForSingleObject(t, 30_000); let mut c = 0; GetExitCodeThread(t, &mut c); done = c != 0; CloseHandle(t); } } VirtualFreeEx(p, at, 0, 0x8000); done
}
/// The system's own part in every program lays things out in memory by chance, which it takes from the processor's clock. Where things lie goes into other
/// chance, and whoever lives through something again needs the same. So that clock stands still there, before anything runs. The function that tells the
/// time with it is another matter. The part lies in the same place for all programs.
#[cfg(target_arch = "x86_64")] unsafe fn calm(p: H) { #[link(name = "kernel32")] extern "system" { fn VirtualProtectEx(p: H, a: *mut c_void, n: usize, g: u32, o: *mut u32) -> i32; }
    static AT: std::sync::OnceLock<Vec<usize>> = std::sync::OnceLock::new(); for a in AT.get_or_init(|| clocks(GetModuleHandleW(wide("ntdll.dll".as_ref()).as_ptr()) as usize)) { let mut was = 0; let a = *a as *mut c_void; if VirtualProtectEx(p, a, 2, 0x40, &mut was) != 0 { WriteProcessMemory(p, a, [0x31u8, 0xc0].as_ptr() as _, 2, std::ptr::null_mut()); VirtualProtectEx(p, a, 2, was, &mut was); } } }
#[cfg(target_arch = "x86_64")] unsafe fn clocks(at: usize) -> Vec<usize> { let n = |k: usize| *((at + k) as *const u32) as usize; let head = n(0x3c); let (table, size) = (n(head + 24 + 112 + 24), n(head + 24 + 112 + 28)); let time = GetProcAddress(at as H, c"RtlQueryPerformanceCounter".as_ptr() as _) as usize - at; let mut o = vec![];
    for k in 0..size / 12 { let (from, to) = (n(table + 12 * k), n(table + 12 * k + 4)); if (from..to).contains(&time) { continue; } let b = std::slice::from_raw_parts((at + from) as *const u8, to - from); if !b.windows(2).any(|w| w == [0x0f, 0x31]) { continue; } let mut i = 0; while i < b.len() { let Some(l) = length(&b[i..]) else { break }; if l == 2 && b[i..i + 2] == [0x0f, 0x31] { o.push(at + from + i); } i += l; } } if std::env::var_os("MIDAIR_HIDDEN").is_some() { eprintln!("the processor's clock is asked for in {} places: {:x?}", o.len(), o.iter().map(|x| x - at).collect::<Vec<_>>()); } o }
#[cfg(not(target_arch = "x86_64"))] unsafe fn calm(_: H) {}
