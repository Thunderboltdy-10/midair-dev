// Puts midair's part into a program that has not begun yet. Midair itself does this for what it starts, and its part in a program for all that this one starts.
#[link(name = "kernel32")] extern "system" {
    fn VirtualAllocEx(p: H, a: *mut c_void, n: usize, t: u32, g: u32) -> *mut c_void; fn WriteProcessMemory(p: H, a: *mut c_void, b: *const c_void, n: usize, w: *mut usize) -> i32; fn CreateRemoteThread(p: H, s: *mut c_void, n: usize, f: *const c_void, a: *mut c_void, g: u32, i: *mut u32) -> H;
    fn GetExitCodeThread(t: H, c: *mut u32) -> i32; fn GetProcAddress(m: H, n: *const u8) -> *const c_void; fn GetModuleHandleW(n: *const u16) -> H; fn VirtualFreeEx(p: H, a: *mut c_void, n: usize, t: u32) -> i32; fn IsWow64Process2(p: H, a: *mut u16, b: *mut u16) -> i32; fn GetCurrentProcess() -> H;
    fn WaitForSingleObject(h: H, t: u32) -> u32; fn CloseHandle(h: H) -> i32; #[allow(dead_code)] fn OpenProcess(a: u32, i: i32, p: u32) -> H;
}
fn wide(s: &std::ffi::OsStr) -> Vec<u16> { std::os::windows::ffi::OsStrExt::encode_wide(s).chain([0]).collect() }
/// `p` stands still, and nothing in it has run yet. The first thing that runs in it is this.
unsafe fn inject(p: H, library: &[u16], secret: u32) -> bool {
    let kind = |p: H| { let (mut a, mut b) = (0u16, 0u16); IsWow64Process2(p, &mut a, &mut b); (a, b) }; if kind(p) != kind(GetCurrentProcess()) { return false; }
    one_by_one(p); calm(p, secret); let n = library.len() * 2; let at = VirtualAllocEx(p, std::ptr::null_mut(), n, 0x3000, 4); if at.is_null() { return false; } let load = GetProcAddress(GetModuleHandleW(wide("kernel32.dll".as_ref()).as_ptr()), c"LoadLibraryW".as_ptr() as _);
    let mut done = false; if WriteProcessMemory(p, at, library.as_ptr() as _, n, std::ptr::null_mut()) != 0 { let t = CreateRemoteThread(p, std::ptr::null_mut(), 0, load, at, 0, std::ptr::null_mut()); if !t.is_null() { WaitForSingleObject(t, 30_000); let mut c = 0; GetExitCodeThread(t, &mut c); done = c != 0; CloseHandle(t); } } VirtualFreeEx(p, at, 0, 0x8000); done
}
/// The system's own part in every program lays things out in memory by chance, which it asks the processor for. Where things lie goes into other chance, and
/// whoever lives through something again needs the same. So there the answer is always nothing, before anything runs. That part lies in the same place for
/// all programs.
/// Where the system keeps what it tells a program about itself.
unsafe fn about(p: H) -> Option<usize> { #[link(name = "ntdll", kind = "raw-dylib")] extern "system" { fn NtQueryInformationProcess(p: H, c: u32, b: *mut c_void, n: u32, r: *mut u32) -> i32; } let mut b = [0usize; 6]; (NtQueryInformationProcess(p, 0, b.as_mut_ptr() as _, 48, std::ptr::null_mut()) >= 0).then_some(b[1]) }
unsafe fn read(p: H, at: usize) -> usize { let (mut v, mut n) = (0usize, 0); ReadProcessMemory(p, at as _, &mut v as *mut _ as _, 8, &mut n); v }
/// The system puts the parts of a program in place with several threads, so that no two beginnings are alike. One will do.
unsafe fn one_by_one(p: H) { let Some(at) = about(p).map(|a| read(p, a + 0x20)).filter(|a| *a != 0) else { return }; if (read(p, at) as u32) < 0x410 { return; } WriteProcessMemory(p, (at + 0x40c) as _, &1u32 as *const _ as _, 4, std::ptr::null_mut()); }
/// Whether the system has something to look after in a program.
#[allow(dead_code)] unsafe fn looked_at(p: H) -> bool { about(p).is_some_and(|a| read(p, a + 0x2d8) != 0) }
#[link(name = "kernel32")] extern "system" { fn VirtualProtectEx(p: H, a: *mut c_void, n: usize, g: u32, o: *mut u32) -> i32; fn ReadProcessMemory(p: H, a: *const c_void, b: *mut c_void, n: usize, r: *mut usize) -> i32; }
#[cfg(target_arch = "x86_64")] unsafe fn calm(p: H, secret: u32) { known(p, secret);
    static AT: std::sync::OnceLock<Vec<(usize, Vec<u8>)>> = std::sync::OnceLock::new(); for (a, new) in AT.get_or_init(|| chances(GetModuleHandleW(wide("ntdll.dll".as_ref()).as_ptr()) as usize)) { let mut was = 0; let a = *a as *mut c_void; if VirtualProtectEx(p, a, new.len(), 0x40, &mut was) != 0 { WriteProcessMemory(p, a, new.as_ptr() as _, new.len(), std::ptr::null_mut()); VirtualProtectEx(p, a, new.len(), was, &mut was); } } }
/// The other chance is a number that the system gives every program. Here it is one of this run.
#[cfg(target_arch = "x86_64")] unsafe fn known(p: H, secret: u32) { let f = GetProcAddress(GetModuleHandleW(wide("ntdll.dll".as_ref()).as_ptr()), c"NtQueryInformationProcess".as_ptr() as _) as usize; if f == 0 { return; } let mut code = [0u8; 8]; let mut n = 0; ReadProcessMemory(p, f as _, code.as_mut_ptr() as _, 8, &mut n); if code[..4] != [0x4c, 0x8b, 0xd1, 0xb8] { return; }
    let mut room = std::ptr::null_mut(); let mut a = f & !0xffff; for _ in 0..0x6000 { a -= 0x10000; room = VirtualAllocEx(p, a as _, 4096, 0x3000, 0x40); if !room.is_null() { break; } } if room.is_null() { return; }
    // If it is asked for that number, that is the answer; for everything else it goes on as it did.
    let mut c: Vec<u8> = vec![0x4c, 0x8b, 0xd1, 0x83, 0xfa, 0x24, 0x75, 26, 0x4d, 0x85, 0xc0, 0x74, 21, 0x41, 0xc7, 0x00]; c.extend(secret.to_le_bytes()); c.extend([0x48, 0x8b, 0x44, 0x24, 0x28, 0x48, 0x85, 0xc0, 0x74, 6, 0xc7, 0, 4, 0, 0, 0]); c.extend([0x31, 0xc0, 0xc3]); let more = c.len(); c[7] = (more - 8) as u8; c[12] = (more - 13) as u8; c.extend(&code[3..8]); c.extend([0xff, 0x25, 0, 0, 0, 0]); c.extend((f + 8).to_le_bytes());
    WriteProcessMemory(p, room, c.as_ptr() as _, c.len(), std::ptr::null_mut()); let mut new = [0x90u8; 8]; new[0] = 0xe9; new[1..5].copy_from_slice(&((room as i64 - (f as i64 + 5)) as i32).to_le_bytes()); let mut was = 0; if VirtualProtectEx(p, f as _, 8, 0x40, &mut was) != 0 { WriteProcessMemory(p, f as _, new.as_ptr() as _, 8, std::ptr::null_mut()); VirtualProtectEx(p, f as _, 8, was, &mut was); } }
/// Where the processor is asked for chance, and what to have there instead: nothing in the same place, and that it worked.
#[cfg(target_arch = "x86_64")] unsafe fn chances(at: usize) -> Vec<(usize, Vec<u8>)> { let n = |k: usize| *((at + k) as *const u32) as usize; let head = n(0x3c); let (table, size) = (n(head + 24 + 112 + 24), n(head + 24 + 112 + 28)); let mut o = vec![];
    let given = GetProcAddress(at as H, c"LdrSystemDllInitBlock".as_ptr() as _) as usize;
    for k in 0..size / 12 { let (from, to) = (n(table + 12 * k), n(table + 12 * k + 4)); let b = std::slice::from_raw_parts((at + from) as *const u8, to - from); 
        // The system also hands every program a number of chance, among other things that it is told at its beginning: whatever is mixed in from there is that.
        let told = |i: usize| -> Option<usize> { let c = b.get(i..i + 6)?; if c[0] != 0x33 || c[1] & 0xc7 != 5 { return None; } let t = (at + from + i + 6).wrapping_add_signed(i32::from_le_bytes(c[2..6].try_into().unwrap()) as isize); (given != 0 && t >= given && t < given + 0x200).then_some(t) };
        if !b.windows(3).any(|w| w[..2] == [0x0f, 0xc7] && w[2] >= 0xf0) && !(0..b.len()).any(|i| told(i).is_some()) { continue; } let mut i = 0; while i < b.len() { let Some(l) = length(&b[i..]) else { break }; let c = &b[i..i + l]; if let Some(t) = told(i).or(if l > 6 { told(i + 1) } else { None }) { o.push((t, vec![0; 4])); } if l >= 3 && c[l - 3..l - 1] == [0x0f, 0xc7] && c[l - 1] >= 0xf0 { let r = c[l - 1] & 7; let far = l > 3 && c[l - 4] & 0xf1 == 0x41; let mut new = vec![0x90; l]; if far { new[l - 4] = 0x45; } new[l - 3] = 0x31; new[l - 2] = 0xc0 | r << 3 | r; new[l - 1] = 0xf9; o.push((at + from + i, new)); } i += l; } } if std::env::var_os("MIDAIR_HIDDEN").is_some() { eprintln!("the processor is asked for chance in {} places: {:x?}", o.len(), o.iter().map(|x| x.0 - at).collect::<Vec<_>>()); } o }
#[cfg(not(target_arch = "x86_64"))] unsafe fn calm(_: H, _: u32) {}
/// A number of this run that no program can tell anything from.
fn secret_of(seed: &[u8; 32]) -> u32 { let b = block(seed, 0, [0x6d69_6461, 0x6972, 0]); u32::from_le_bytes(b[..4].try_into().unwrap()) | 1 }
