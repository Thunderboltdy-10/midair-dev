//! The new version is put into the memory of the process next to the old one. Its variables are bound to the
//! ones that are already there, and then the first bytes of every changed function become a jump to its new version.
use crate::Report;
use std::cell::UnsafeCell;
use std::ffi::c_void;
use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Instant;

type Ptr = *mut c_void;
#[link(name = "kernel32")]
extern "system" {
    fn GetModuleHandleW(name: *const u16) -> Ptr;
    fn VirtualAlloc(at: *const c_void, size: usize, kind: u32, protect: u32) -> Ptr;
    fn VirtualFree(at: Ptr, size: usize, kind: u32) -> i32;
    fn VirtualProtect(at: *const c_void, size: usize, protect: u32, old: *mut u32) -> i32;
    fn VirtualQuery(at: *const c_void, info: *mut Region, size: usize) -> usize;
    fn LoadLibraryA(name: *const u8) -> Ptr;
    fn GetProcAddress(lib: Ptr, name: *const u8) -> Ptr;
    fn RtlAddFunctionTable(table: *const c_void, count: u32, base: u64) -> u8;
    fn FlushInstructionCache(process: Ptr, at: *const c_void, size: usize) -> i32;
    fn GetCurrentProcess() -> Ptr;
    fn GetCurrentProcessId() -> u32;
    fn GetCurrentThreadId() -> u32;
    fn CreateToolhelp32Snapshot(what: u32, process: u32) -> Ptr;
    fn Thread32First(snap: Ptr, e: *mut ThreadEntry) -> i32;
    fn Thread32Next(snap: Ptr, e: *mut ThreadEntry) -> i32;
    fn OpenThread(access: u32, inherit: i32, id: u32) -> Ptr;
    fn SuspendThread(t: Ptr) -> u32;
    fn ResumeThread(t: Ptr) -> u32;
    fn GetThreadContext(t: Ptr, c: *mut Context) -> i32;
    fn CloseHandle(h: Ptr) -> i32;
    fn Sleep(ms: u32);
    fn K32EnumProcessModules(process: Ptr, list: *mut usize, size: u32, needed: *mut u32) -> i32;
    fn RtlVirtualUnwind(kind: u32, base: u64, ip: u64, entry: *const c_void, c: *mut Context, data: *mut Ptr, frame: *mut u64, more: Ptr) -> Ptr;
}
#[repr(C)] struct Region { base: usize, alloc: usize, alloc_protect: u32, partition: u16, size: usize, state: u32, protect: u32, kind: u32 }
#[repr(C)] struct ThreadEntry { size: u32, usage: u32, id: u32, owner: u32, base: i32, delta: i32, flags: u32 }
#[repr(C, align(16))] struct Context { head: [u64; 6], flags: u32, mxcsr: u32, segs: [u16; 6], eflags: u32, dr: [u64; 6], regs: [u64; 16], rip: u64, rest: [u8; 976] }

const JUMP: u8 = 1; const BACK: u8 = 2; const REL: u8 = 3; const ABS: u8 = 4; const TLS: u8 = 5; const PLACE: u8 = 6; const THREAD: u8 = 7; const ID: u8 = 8;

/// What later updates have to know about the version that runs now: where its variables and functions really are.
struct Now { base: usize, size: usize, stamp: u32, places: Vec<(u32, u32, usize)>, threads: Vec<(u32, u32, u32)>, backs: std::collections::HashMap<u32, usize>, ids: std::collections::HashMap<u64, u64>, low: usize, high: usize }
impl Now {
    fn place(&self, at: u32) -> usize { let i = self.places.partition_point(|p| p.0 <= at); if i > 0 { let p = self.places[i - 1]; if at - p.0 < p.1.max(1) { return p.2 + (at - p.0) as usize; } } self.base + at as usize }
    fn thread(&self, at: u32) -> Option<u32> { if self.threads.is_empty() { return Some(at); } let i = self.threads.partition_point(|p| p.0 <= at); if i == 0 { return None; } let p = self.threads[i - 1]; (at - p.0 < p.1.max(1)).then(|| p.2 + at - p.0) }
}
static NOW: std::sync::Mutex<Option<Now>> = std::sync::Mutex::new(None);

/// One entry of an update: what to do, and two or three places, counted from the start of an image.
#[derive(Clone, Copy)]
struct Step { what: u8, a: u32, b: u32, c: u32 }

unsafe fn rd<T: Copy>(at: usize) -> T { std::ptr::read_unaligned(at as *const T) }
unsafe fn wr<T>(at: usize, v: T) { std::ptr::write_unaligned(at as *mut T, v) }

struct Image { base: usize }
impl Image {
    unsafe fn dir(&self, n: usize) -> (usize, usize) { let nt = self.base + rd::<u32>(self.base + 0x3c) as usize; let d = nt + 24 + 112 + n * 8; (rd::<u32>(d) as usize, rd::<u32>(d + 4) as usize) }
    unsafe fn size(&self) -> usize { rd::<u32>(self.base + rd::<u32>(self.base + 0x3c) as usize + 24 + 56) as usize }
    unsafe fn stamp(&self) -> u32 { rd::<u32>(self.base + rd::<u32>(self.base + 0x3c) as usize + 8) }
}

/// Everything that is reserved up front, so that nothing is asked of the system while other threads stand still:
/// one of them might be holding the very lock that would be needed.
struct Threads(UnsafeCell<[Ptr; 4096]>);
unsafe impl Sync for Threads {}
static HELD: Threads = Threads(UnsafeCell::new([std::ptr::null_mut(); 4096]));

/// A free place in reach of a 32 bit distance from everything in `lo..hi`.
unsafe fn near(size: usize, lo: usize, hi: usize) -> Option<usize> {
    let reach = 0x7000_0000usize; let top = lo + reach; let mut at = hi.saturating_sub(reach).max(0x10000) & !0xffff;
    let mut best: Option<usize> = None;
    while at + size < top {
        let mut r: Region = std::mem::zeroed(); if VirtualQuery(at as _, &mut r, std::mem::size_of::<Region>()) == 0 { break; }
        let end = r.base + r.size;
        if r.state == 0x10000 { let from = (at.max(r.base) + 0xffff) & !0xffff; if from + size <= end.min(top) { let d = |x: usize| x.abs_diff(lo); if best.map_or(true, |b| d(from) < d(b)) { best = Some(from); } let last = (end.min(top) - size) & !0xffff; if last > from && best.map_or(true, |b| d(last) < d(b)) { best = Some(last); } } }
        at = (end + 0xffff) & !0xffff;
    }
    best
}

/// The images that came in with updates: where each starts and ends.
static IMAGES: [(AtomicUsize, AtomicUsize); 4096] = [const { (AtomicUsize::new(0), AtomicUsize::new(0)) }; 4096];
static SYSTEM: AtomicUsize = AtomicUsize::new(0);
/// Whoever throws an exception has to say which program file its description lies in, and asks the system for that.
/// The system only knows the files it loaded itself, so everybody who asks is sent through here.
unsafe extern "system" fn which(at: Ptr, base: *mut usize) -> usize {
    let system: unsafe extern "system" fn(Ptr, *mut usize) -> usize = std::mem::transmute(SYSTEM.load(Ordering::Acquire)); let r = system(at, base); if r != 0 { return r; } let at = at as usize;
    for (a, e) in &IMAGES { let a = a.load(Ordering::Acquire); if a == 0 { break; } if at >= a && at < e.load(Ordering::Relaxed) { if !base.is_null() { *base = a; } return a; } } 0
}
/// Every loaded file has a table with the system functions it calls; the entry for this one is replaced.
unsafe fn ask_us(own: usize) {
    let mut list = [0usize; 1024]; let mut need = 0; K32EnumProcessModules(GetCurrentProcess(), list.as_mut_ptr(), 8192, &mut need); let me = which as *const () as usize;
    if SYSTEM.load(Ordering::Acquire) == 0 { let f = GetProcAddress(LoadLibraryA(c"ntdll.dll".as_ptr() as _), c"RtlPcToFileHeader".as_ptr() as _) as usize; if f == 0 { return; } SYSTEM.store(f, Ordering::Release); }
    for base in list.iter().copied().take(need as usize / 8).chain([own]) { let (at, len) = Image { base }.dir(1); if len == 0 { continue; } let mut d = base + at;
        while rd::<u32>(d + 12) != 0 { let names = rd::<u32>(d) as usize; if names != 0 { for i in 0.. { let x: u64 = rd(base + names + i * 8); if x == 0 { break; } if x >> 63 == 1 { continue; }
            if std::ffi::CStr::from_ptr((base + x as usize + 2) as _).to_bytes() != b"RtlPcToFileHeader" { continue; } let slot = base + rd::<u32>(d + 16) as usize + i * 8; if rd::<usize>(slot) == me { continue; }
            let mut was = 0; if VirtualProtect(slot as _, 8, 0x04, &mut was) != 0 { (*(slot as *const AtomicUsize)).store(me, Ordering::Release); VirtualProtect(slot as _, 8, was, &mut was); } } } d += 20; } }
}

/// Puts a program file into memory the way the system does when it starts one, but as a guest of this process.
unsafe fn map(file: &[u8], low: usize, high: usize) -> Result<Image, String> {
    let pe = u32::from_le_bytes(file[0x3c..0x40].try_into().unwrap()) as usize; let g32 = |o: usize| u32::from_le_bytes(file[o..o + 4].try_into().unwrap()) as usize; let g16 = |o: usize| u16::from_le_bytes(file[o..o + 2].try_into().unwrap()) as usize;
    let size = g32(pe + 24 + 56); let heads = g32(pe + 24 + 60); let wanted = u64::from_le_bytes(file[pe + 24 + 24..pe + 24 + 32].try_into().unwrap()) as usize;
    let mut base = 0; for _ in 0..8 { let at = near(size, low, high).ok_or("no room near the program")?; base = VirtualAlloc(at as _, size, 0x3000, 0x04) as usize; if base != 0 { break; } }
    if base == 0 { return Err("the system gave no memory for the new version".into()); }
    let undo = |m: String| { VirtualFree(base as _, 0, 0x8000); m };
    std::ptr::copy_nonoverlapping(file.as_ptr(), base as *mut u8, heads);
    let n = g16(pe + 6); let first = pe + 24 + g16(pe + 20); let secs: Vec<_> = (0..n).map(|i| { let s = first + i * 40; (g32(s + 8), g32(s + 12), g32(s + 16), g32(s + 20), g32(s + 36)) }).collect();
    for &(vs, va, rs, ro, _) in &secs { std::ptr::copy_nonoverlapping(file[ro..].as_ptr(), (base + va) as *mut u8, rs.min(vs)); }
    let im = Image { base }; let by = base.wrapping_sub(wanted) as u64;
    let (at, len) = im.dir(5); if len == 0 && by != 0 { return Err(undo("the new version was built without relocations".into())); }
    let mut p = base + at; while p < base + at + len { let page = base + rd::<u32>(p) as usize; let sz = rd::<u32>(p + 4) as usize; if sz == 0 { break; } for i in 0..(sz - 8) / 2 { let e = rd::<u16>(p + 8 + i * 2); if e >> 12 == 10 { let q = page + (e & 0xfff) as usize; wr(q, rd::<u64>(q).wrapping_add(by)); } } p += sz; }
    let (at, len) = im.dir(1); if len > 0 { let mut d = base + at; while rd::<u32>(d + 12) != 0 {
        let name = (base + rd::<u32>(d + 12) as usize) as *const u8; let lib = LoadLibraryA(name); if lib.is_null() { return Err(undo(format!("{} is missing", std::ffi::CStr::from_ptr(name as _).to_string_lossy()))); }
        let look = match rd::<u32>(d) { 0 => rd::<u32>(d + 16), x => x } as usize; let slots = rd::<u32>(d + 16) as usize;
        for i in 0.. { let x: u64 = rd(base + look + i * 8); if x == 0 { break; } let f = if x >> 63 == 1 { GetProcAddress(lib, (x & 0xffff) as *const u8) } else { GetProcAddress(lib, (base + x as usize + 2) as *const u8) }; if f.is_null() { return Err(undo("a function of the system is missing".into())); } wr(base + slots + i * 8, f as u64); }
        d += 20; } }
    for &(vs, va, _, _, flags) in &secs { let (x, w) = (flags & 0x2000_0000 != 0, flags & 0x8000_0000 != 0); let mut was = 0; VirtualProtect((base + va) as _, vs.max(1), if x { 0x40 } else if w { 0x04 } else { 0x04 }, &mut was); }
    let (at, len) = im.dir(3); if len > 0 { RtlAddFunctionTable((base + at) as _, (len / 12) as u32, base as u64); }
    Ok(im)
}

pub fn apply(update: &Path) -> Result<Report, String> { unsafe {
    let read = |f: &str| std::fs::read(update.join(f)).map_err(|e| format!("{f}: {e}")); let plan = read("update.bin")?; if plan.len() < 16 || &plan[..4] != b"MID1" { return Err("not an update".into()); }
    let mut state = NOW.lock().map_err(|_| "an earlier update broke off")?;
    let now = state.take().unwrap_or_else(|| { let main = Image { base: GetModuleHandleW(std::ptr::null()) as usize }; Now { base: main.base, size: main.size(), stamp: main.stamp(), places: vec![], threads: vec![], backs: Default::default(), ids: Default::default(), low: main.base, high: main.base + main.size() } });
    match bring(update, &plan, &now) { Ok((r, next)) => { *state = Some(next); Ok(r) } Err(e) => { *state = Some(now); Err(e) } }
} }

unsafe fn bring(update: &Path, plan: &[u8], now: &Now) -> Result<(Report, Now), String> {
    let t0 = Instant::now(); let g = |o: usize| u32::from_le_bytes(plan[o..o + 4].try_into().unwrap());
    if g(4) != now.stamp { return Err("this update is for another version of the program".into()); }
    let end = 16 + g(12) as usize * 13; let mut names = std::str::from_utf8(&plan[end..]).unwrap_or("").lines(); let mut old: Vec<(usize, usize, String)> = vec![];
    let steps: Vec<Step> = plan[16..end].chunks_exact(13).map(|s| { let g = |o: usize| u32::from_le_bytes(s[o..o + 4].try_into().unwrap()); Step { what: s[0], a: g(1), b: g(5), c: g(9) } }).collect();
    let file = std::fs::read(update.join("new.bin")).map_err(|e| format!("new.bin: {e}"))?;
    let new = map(&file, now.low, now.high)?; let (o, n) = (now.base, new.base); let mut next = Now { base: n, size: new.size(), stamp: new.stamp(), places: vec![], threads: vec![], backs: Default::default(), ids: Default::default(), low: now.low.min(n), high: now.high.max(n + new.size()) }; let mut was = 0;
    if VirtualProtect(n as _, new.size(), 0x40, &mut was) == 0 { /* parts have their own protection already */ }
    let rel = |from: usize, to: usize| -> Result<i32, String> { i32::try_from(to as i64 - from as i64).map_err(|_| "the new version landed too far away".to_string()) };
    ask_us(n); let Some(free) = IMAGES.iter().find(|i| i.0.load(Ordering::Relaxed) == 0) else { return Err("too many updates, the program has to be started again".into()) }; free.1.store(n + new.size(), Ordering::Relaxed); free.0.store(n, Ordering::Release);
    let mut jumps: Vec<(usize, [u8; 5])> = vec![];
    for s in &steps { let (a, b, c) = (s.a as usize, s.b as usize, s.c as usize); match s.what {
        JUMP => { let d = rel(o + a + 5, n + b)?.to_le_bytes(); jumps.push((o + a, [0xe9, d[0], d[1], d[2], d[3]]));
            // The same function may still live in the version before: whoever calls it there has to end up here too.
            if let Some(first) = now.backs.get(&s.a) { let d = rel(first + 5, n + b)?.to_le_bytes(); jumps.push((*first, [0xe9, d[0], d[1], d[2], d[3]])); }
            old.push((o + a, c, names.next().unwrap_or("").to_string())); }
        BACK => { let to = now.backs.get(&s.b).copied().unwrap_or(o + b); wr(n + a, 0xe9u8); wr(n + a + 1, rel(n + a + 5, to)?); next.backs.insert(s.a, to); }
        // The place is always named by its start: code may count from just outside of it, where something else lies.
        REL => wr(n + a, i32::try_from(now.place(s.b) as i64 - n as i64 - s.c as i32 as i64).map_err(|_| "the new version landed too far away")?),
        ABS => wr(n + a, (now.place(s.b) as u64).wrapping_add_signed(s.c as i32 as i64)),
        TLS => wr(n + a, now.thread(s.b).ok_or("a thread's own variable is missing")?.wrapping_add(s.c)),
        PLACE => next.places.push((s.a, s.c, now.place(s.b))),
        THREAD => if let Some(t) = now.thread(s.b) { next.threads.push((s.a, s.c, t)) },
        // The number of a type: the one that what is already there goes by.
        ID => { let was = s.b as u64 | (s.c as u64) << 32; let live = now.ids.get(&was).copied().unwrap_or(was); next.ids.insert(rd::<u64>(n + a), live); wr(n + a, live); }
        x => return Err(format!("unknown step {x}")),
    } }
    next.places.sort_unstable(); next.threads.sort_unstable(); FlushInstructionCache(GetCurrentProcess(), n as _, new.size());
    // Pages with functions that change can be written before anybody has to stand still.
    let mut pages: Vec<usize> = jumps.iter().flat_map(|(at, _)| [at & !0xfff, (at + 4) & !0xfff]).collect(); pages.sort_unstable(); pages.dedup(); for p in &pages { if VirtualProtect(*p as _, 0x1000, 0x40, &mut was) == 0 { return Err("the program's code cannot be changed".into()); }
        // The first write to a page makes the system fetch and copy it. That happens here, and not while everybody waits.
        (*(*p as *const std::sync::atomic::AtomicU8)).fetch_or(0, std::sync::atomic::Ordering::Relaxed); }
    jumps.sort_unstable_by_key(|j| j.0); let prepared = t0.elapsed(); let held = &mut *HELD.0.get(); let (pid, me) = (GetCurrentProcessId(), GetCurrentThreadId()); let mut paused = std::time::Duration::ZERO; let mut done = false; let mut ctx: Box<Context> = Box::new(std::mem::zeroed());
    for _ in 0..200 {
        let snap = CreateToolhelp32Snapshot(4, 0); let mut count = 0; let mut e: ThreadEntry = std::mem::zeroed(); e.size = 28; let mut more = Thread32First(snap, &mut e); while more != 0 { if e.owner == pid && e.id != me && count < held.len() { let h = OpenThread(0x1a, 0, e.id); if !h.is_null() { held[count] = h; count += 1; } } more = Thread32Next(snap, &mut e); } CloseHandle(snap);
        let t = Instant::now(); let mut free = true;
        // From here to the resume nothing may ask for memory or a lock.
        for h in &held[..count] { SuspendThread(*h); }
        for h in &held[..count] { ctx.flags = 0x10_0001; if GetThreadContext(*h, &mut *ctx) != 0 { let ip = ctx.rip as usize; let i = jumps.partition_point(|j| j.0 < ip); if i > 0 && ip < jumps[i - 1].0 + 5 && ip != jumps[i - 1].0 { free = false; break; } } }
        if free { for (at, b) in &jumps { std::ptr::copy_nonoverlapping(b.as_ptr(), *at as *mut u8, 5); } done = true; }
        for h in &held[..count] { ResumeThread(*h); }
        paused = t.elapsed(); for h in &held[..count] { CloseHandle(*h); }
        if done { break; } Sleep(1);
    }
    FlushInstructionCache(GetCurrentProcess(), o as _, now.size); if !done { return Err("some thread was always just entering a function that changes".into()); }
    old.sort_unstable_by_key(|x| x.0); let running = running(&old, pid, me);
    Ok((Report { functions: old.len(), prepared, paused, running }, next))
}

/// Which of the replaced functions are still being run: a call that was under way finishes on the old code.
/// Threads are looked at one by one. Nothing in here takes a lock, as the thread that stands still might hold it.
unsafe fn running(old: &[(usize, usize, String)], pid: u32, me: u32) -> Vec<String> {
    let mut found = vec![false; old.len()]; let mut c: Box<Context> = Box::new(std::mem::zeroed());
    let snap = CreateToolhelp32Snapshot(4, 0); let mut e: ThreadEntry = std::mem::zeroed(); e.size = 28; let mut more = Thread32First(snap, &mut e); let mut ids = Vec::with_capacity(256); while more != 0 { if e.owner == pid && e.id != me { ids.push(e.id); } more = Thread32Next(snap, &mut e); } CloseHandle(snap);
    let mut see = |ip: usize| { let i = old.partition_point(|x| x.0 < ip); if i > 0 && ip < old[i - 1].0 + old[i - 1].1 { found[i - 1] = true; } };
    for id in ids { let h = OpenThread(0x1a, 0, id); if h.is_null() { continue; } SuspendThread(h); c.flags = 0x10_000b; if GetThreadContext(h, &mut *c) != 0 { walk(&mut c, &mut see); } ResumeThread(h); CloseHandle(h); }
    // This thread itself: whoever asked for the update may be old too.
    RtlCaptureContext(&mut *c); walk(&mut c, &mut see);
    old.iter().zip(found).filter(|(_, f)| *f).map(|(o, _)| o.2.clone()).collect()
}
#[link(name = "kernel32")]
extern "system" { fn RtlCaptureContext(c: *mut Context); }
unsafe fn walk(c: &mut Context, see: &mut dyn FnMut(usize)) {
    for _ in 0..4096 { let ip = c.rip as usize; if ip == 0 { return; } see(ip);
        let mut r: Region = std::mem::zeroed(); if VirtualQuery(ip as _, &mut r, std::mem::size_of::<Region>()) == 0 || r.state != 0x1000 || r.alloc == 0 || rd::<u16>(r.alloc) != 0x5a4d { return; } let im = Image { base: r.alloc }; let (at, len) = im.dir(3); let (at, n) = (im.base + at, len / 12); let off = (ip - im.base) as u32;
        let (mut lo, mut hi) = (0, n); while lo < hi { let m = (lo + hi) / 2; if rd::<u32>(at + m * 12) <= off { lo = m + 1; } else { hi = m; } }
        let entry = if lo > 0 && off < rd::<u32>(at + (lo - 1) * 12 + 4) { at + (lo - 1) * 12 } else { 0 };
        let sp = c.regs[4]; if entry == 0 { c.rip = rd::<u64>(sp as usize); c.regs[4] = sp + 8; } else { let (mut d, mut f) = (std::ptr::null_mut(), 0u64); RtlVirtualUnwind(0, im.base as u64, ip as u64, entry as _, c, &mut d, &mut f, std::ptr::null_mut()); }
        if c.regs[4] <= sp { return; } }
}
