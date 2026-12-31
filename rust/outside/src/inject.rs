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
    let n = library.len() * 2; let at = VirtualAllocEx(p, std::ptr::null_mut(), n, 0x3000, 4); if at.is_null() { return false; } let load = GetProcAddress(GetModuleHandleW(wide("kernel32.dll".as_ref()).as_ptr()), c"LoadLibraryW".as_ptr() as _);
    let mut done = false; if WriteProcessMemory(p, at, library.as_ptr() as _, n, std::ptr::null_mut()) != 0 { let t = CreateRemoteThread(p, std::ptr::null_mut(), 0, load, at, 0, std::ptr::null_mut()); if !t.is_null() { WaitForSingleObject(t, 30_000); let mut c = 0; GetExitCodeThread(t, &mut c); done = c != 0; CloseHandle(t); } } VirtualFreeEx(p, at, 0, 0x8000); done
}
