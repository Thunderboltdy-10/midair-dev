//! Replaces functions inside a running native program by rewriting machine code in memory.
//!
//! A switch works like this:
//!   1. The new code is loaded beside the old (a DLL). Nothing uses it yet.
//!   2. Threads are stopped one by one and their stacks walked. A thread that is inside a
//!      function being replaced (or about to return into one) is let run a moment longer.
//!   3. If they are not all outside within a couple of milliseconds, everyone is let go and we
//!      try again shortly, so a lock held by a stopped thread cannot cause a deadlock.
//!   4. The first 14 bytes of each old function become `jmp [new address]`.
//!   5. Threads are let go. All functions of the step changed in the same instant.
//!
//! Windows x64 only for now. The protocol and planner are shared with the other adapters.
#![cfg(all(windows, target_arch = "x86_64"))]
#![allow(non_snake_case, non_camel_case_types, clippy::upper_case_acronyms)]

use std::ffi::{c_char, c_void, CString};
use std::sync::atomic::{AtomicPtr, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

type HANDLE = *mut c_void;
type BOOL = i32;

/// Only the registers unwinding needs are named; the rest is kept as raw bytes at the documented offsets.
#[repr(C, align(16))]
struct CONTEXT { bytes: [u8; 1232] }
impl CONTEXT {
    fn new(flags: u32) -> Self { let mut c = CONTEXT { bytes: [0; 1232] }; c.bytes[0x30..0x34].copy_from_slice(&flags.to_ne_bytes()); c }
    fn get(&self, at: usize) -> u64 { u64::from_ne_bytes(self.bytes[at..at + 8].try_into().unwrap()) }
    fn set(&mut self, at: usize, v: u64) { self.bytes[at..at + 8].copy_from_slice(&v.to_ne_bytes()) }
}
const RSP: usize = 0x98;
const RIP: usize = 0xF8;
const CONTEXT_FULL: u32 = 0x10000B;

#[link(name = "kernel32")]
extern "system" {
    fn LoadLibraryW(name: *const u16) -> HANDLE;
    fn GetProcAddress(m: HANDLE, name: *const c_char) -> *mut c_void;
    fn VirtualProtect(at: *mut c_void, len: usize, new: u32, old: *mut u32) -> BOOL;
    fn FlushInstructionCache(p: HANDLE, at: *const c_void, len: usize) -> BOOL;
    fn GetCurrentProcess() -> HANDLE;
    fn GetCurrentThreadId() -> u32;
    fn SuspendThread(t: HANDLE) -> u32;
    fn ResumeThread(t: HANDLE) -> u32;
    fn GetThreadContext(t: HANDLE, c: *mut CONTEXT) -> BOOL;
    fn GetThreadId(t: HANDLE) -> u32;
    fn CloseHandle(h: HANDLE) -> BOOL;
    fn GetLastError() -> u32;
    fn RtlLookupFunctionEntry(pc: u64, base: *mut u64, table: *mut c_void) -> *mut [u32; 3];
    fn RtlVirtualUnwind(kind: u32, base: u64, pc: u64, f: *mut [u32; 3], c: *mut CONTEXT, data: *mut *mut c_void, frame: *mut u64, ptrs: *mut c_void) -> *mut c_void;
    fn GetCurrentThreadStackLimits(low: *mut usize, high: *mut usize);
}

#[link(name = "ntdll")]
extern "system" {
    fn NtGetNextThread(p: HANDLE, t: HANDLE, access: u32, attr: u32, flags: u32, out: *mut HANDLE) -> i32;
}

const JUMP: usize = 14;
static LOCK: Mutex<()> = Mutex::new(());

#[derive(Debug)]
pub enum Error { Load(u32), Missing(String), TooSmall(String), Protect(u32), Busy(Duration) }
impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Load(e) => write!(f, "could not load the new code (error {e})"),
            Error::Missing(n) => write!(f, "the new code has no function '{n}'"),
            Error::TooSmall(n) => write!(f, "'{n}' is too small to redirect (needs {JUMP} bytes); mark it with patchable!"),
            Error::Protect(e) => write!(f, "could not make the code writable (error {e})"),
            Error::Busy(d) => write!(f, "old code was still running after {d:?}"),
        }
    }
}
impl std::error::Error for Error {}

/// New code, loaded but not used yet. Never unloaded: old calls may return into it at any time.
pub struct NewCode(HANDLE);
unsafe impl Send for NewCode {}
impl NewCode {
    pub fn load(path: &std::path::Path) -> Result<Self, Error> {
        use std::os::windows::ffi::OsStrExt;
        let w: Vec<u16> = path.as_os_str().encode_wide().chain([0]).collect();
        let h = unsafe { LoadLibraryW(w.as_ptr()) };
        if h.is_null() { Err(Error::Load(unsafe { GetLastError() })) } else { Ok(NewCode(h)) }
    }
    pub fn find(&self, name: &str) -> Result<*const u8, Error> {
        let c = CString::new(name).map_err(|_| Error::Missing(name.into()))?;
        let p = unsafe { GetProcAddress(self.0, c.as_ptr()) };
        if p.is_null() { Err(Error::Missing(name.into())) } else { Ok(p as *const u8) }
    }
}

/// Start and end of the function containing `pc`, from the unwind tables every x64 program carries.
fn bounds(pc: u64) -> Option<(u64, u64)> {
    let mut base = 0;
    let f = unsafe { RtlLookupFunctionEntry(pc, &mut base, std::ptr::null_mut()) };
    if f.is_null() { return None }
    let f = unsafe { *f };
    Some((base + f[0] as u64, base + f[1] as u64))
}
/// Builds without optimisation reach functions through a `jmp`; patch the real thing.
fn real(mut p: *const u8) -> *const u8 {
    unsafe { while *p == 0xE9 { p = p.offset(5 + (p.add(1) as *const i32).read_unaligned() as isize) } }
    p
}

struct Site { name: String, old: *mut u8, new: *const u8, start: u64, end: u64, saved: [u8; JUMP] }

/// Functions that must change in the same instant.
#[derive(Default)]
pub struct Step { sites: Vec<Site>, swaps: Vec<Box<dyn FnMut() + Send>> }
unsafe impl Send for Step {}

#[derive(Debug, Clone, Copy)]
pub struct Report { pub waited: Duration, pub stopped: Duration, pub tries: u32, pub threads: usize }

impl Step {
    pub fn new() -> Self { Self::default() }
    /// Redirect `old` to `new`.
    ///
    /// # Safety
    /// Both must be functions with the same calling convention and compatible signatures,
    /// and `old` must not have been inlined into its callers (`#[inline(never)]`).
    pub unsafe fn function(&mut self, name: &str, old: *const (), new: *const u8) -> Result<&mut Self, Error> {
        let old = real(old as *const u8) as *mut u8;
        let (start, end) = bounds(old as u64).unwrap_or((old as u64, old as u64 + leaf_len(old) as u64));
        if ((end - old as u64) as usize) < JUMP { return Err(Error::TooSmall(name.into())) }
        let mut saved = [0; JUMP];
        std::ptr::copy_nonoverlapping(old, saved.as_mut_ptr(), JUMP);
        self.sites.push(Site { name: name.into(), old, new, start, end, saved });
        Ok(self)
    }
    /// Something else to change in the same instant, such as swapping a [`Live`] value.
    /// It runs while other threads are stopped, so it must not allocate or take locks.
    pub fn also(&mut self, f: impl FnMut() + Send + 'static) -> &mut Self { self.swaps.push(Box::new(f)); self }

    /// Make the switch, waiting for a moment when no thread is inside the old code.
    pub fn switch(&mut self, patience: Duration) -> Result<Report, Error> {
        let _one = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let me = unsafe { GetCurrentThreadId() };
        let t0 = Instant::now();
        // Writable first, so the part with everyone stopped is only copying bytes.
        let mut prot = Vec::with_capacity(self.sites.len());
        for s in &self.sites {
            let mut old = 0;
            if unsafe { VirtualProtect(s.old as _, JUMP, 0x40, &mut old) } == 0 {
                let e = unsafe { GetLastError() };
                self.protect(&prot);
                return Err(Error::Protect(e));
            }
            prot.push(old);
        }
        let mut tries = 0u32;
        let mut state: Vec<bool> = Vec::with_capacity(4096);
        let out = loop {
            tries += 1;
            // Everything that allocates happens before anyone is stopped: a stopped thread may hold the heap lock.
            let mut open: Vec<HANDLE> = Vec::with_capacity(256);
            each_thread(me, |h| { open.push(h); true });
            let mut held: Vec<HANDLE> = Vec::with_capacity(open.len());
            state.reserve(open.len());
            let t1 = Instant::now();
            // Threads outside the old code stay stopped; the others are let run for a moment and
            // looked at again. The budget is the longest anyone can be held, and also what saves us
            // when a stopped thread owns a lock that a running one needs: let go, try again.
            let budget = Duration::from_micros(1000u64 << (tries / 4).min(4));
            let mut left = open.len();
            state.clear(); state.resize(open.len(), false);
            while left > 0 && t1.elapsed() < budget {
                for (i, &h) in open.iter().enumerate() {
                    if state[i] { continue }
                    if unsafe { SuspendThread(h) } == u32::MAX { state[i] = true; left -= 1; continue }
                    if self.inside(h) { unsafe { ResumeThread(h); } } else { state[i] = true; left -= 1; held.push(h); }
                }
                for _ in 0..50 { std::hint::spin_loop() }
            }
            // A thread born after the list was made has not been looked at.
            let mut now = 0;
            if left == 0 { each_thread(me, |_| { now += 1; false }); }
            let clear = left == 0 && now == open.len();
            if clear {
                for s in &self.sites { unsafe { write_jump(s.old, s.new) } }
                for f in &mut self.swaps { f() }
            }
            for &h in &held { unsafe { ResumeThread(h); } }
            let stopped = t1.elapsed();
            for &h in &open { unsafe { CloseHandle(h); } }
            if clear {
                for s in &self.sites { unsafe { FlushInstructionCache(GetCurrentProcess(), s.old as _, JUMP); } }
                break Ok(Report { waited: t1 - t0, stopped, tries, threads: held.len() });
            }
            if t0.elapsed() > patience { break Err(Error::Busy(t0.elapsed())) }
            std::thread::sleep(Duration::from_micros(200 + (tries as u64 * 37) % 800));
        };
        self.protect(&prot);
        out
    }

    /// Put the original instructions back.
    ///
    /// # Safety
    /// Data converted by this step is not converted back.
    pub unsafe fn undo(self, patience: Duration) -> Result<Report, Error> {
        let mut back = Step::new();
        let bytes: Vec<(usize, [u8; JUMP])> = self.sites.iter().map(|s| (s.old as usize, s.saved)).collect();
        let mut prot = Vec::new();
        for s in &self.sites { let mut o = 0; if VirtualProtect(s.old as _, JUMP, 0x40, &mut o) == 0 { return Err(Error::Protect(GetLastError())) } prot.push(o) }
        // A thread may be between the two halves of the jump; stop it only when it is not.
        back.sites = Vec::new();
        for s in &self.sites { back.swaps.push(Box::new({ let (a, b) = bytes[self.sites.iter().position(|x| x.old == s.old).unwrap()]; move || std::ptr::copy_nonoverlapping(b.as_ptr(), a as *mut u8, JUMP) })) }
        let r = back.switch(patience);
        for (s, p) in self.sites.iter().zip(&prot) { let mut o = 0; VirtualProtect(s.old as _, JUMP, *p, &mut o); FlushInstructionCache(GetCurrentProcess(), s.old as _, JUMP); }
        r
    }
    fn protect(&self, prot: &[u32]) { for (s, p) in self.sites.iter().zip(prot) { let mut o = 0; unsafe { VirtualProtect(s.old as _, JUMP, *p, &mut o); } } }

    /// Is this stopped thread inside, or going to return into, any function we are replacing?
    fn inside(&self, t: HANDLE) -> bool {
        let mut c = CONTEXT::new(CONTEXT_FULL);
        if unsafe { GetThreadContext(t, &mut c) } == 0 { return true }
        for _ in 0..512 {
            let pc = c.get(RIP);
            if pc == 0 { return false }
            if self.sites.iter().any(|s| pc >= s.start && pc < s.end && pc != s.old as u64) { return true }
            let mut base = 0;
            let f = unsafe { RtlLookupFunctionEntry(pc, &mut base, std::ptr::null_mut()) };
            let sp = c.get(RSP);
            if f.is_null() {
                // A leaf function: the return address is on top of the stack.
                if sp == 0 || sp % 8 != 0 { return true }
                let ret = unsafe { (sp as *const u64).read_volatile() };
                c.set(RIP, ret); c.set(RSP, sp + 8);
            } else {
                let (mut data, mut frame) = (std::ptr::null_mut(), 0);
                unsafe { RtlVirtualUnwind(0, base, pc, f, &mut c, &mut data, &mut frame, std::ptr::null_mut()) };
                if c.get(RSP) <= sp { return true }
            }
        }
        true // too deep to be sure
    }
    pub fn names(&self) -> impl Iterator<Item = &str> { self.sites.iter().map(|s| s.name.as_str()) }
}

/// Functions without unwind data are leaves; they end at the padding after `ret`.
unsafe fn leaf_len(p: *const u8) -> usize { let mut n = 0; while n < JUMP && !(*p.add(n) == 0xCC && n > 0) { n += 1 } n }

unsafe fn write_jump(at: *mut u8, to: *const u8) {
    let mut b = [0u8; JUMP];
    b[0] = 0xFF; b[1] = 0x25; // jmp qword ptr [rip+0], followed by the address
    b[6..14].copy_from_slice(&(to as u64).to_le_bytes());
    std::ptr::copy_nonoverlapping(b.as_ptr(), at, JUMP);
}

/// Visit every other thread of this program. Does not allocate, so it is safe while threads are
/// stopped. `keep` returns true to keep the handle open.
fn each_thread(me: u32, mut keep: impl FnMut(HANDLE) -> bool) {
    let (mut prev, mut kept) = (std::ptr::null_mut(), true);
    loop {
        let mut next = std::ptr::null_mut();
        let r = unsafe { NtGetNextThread(GetCurrentProcess(), prev, 0x0002 | 0x0008 | 0x0040, 0, 0, &mut next) };
        if !kept { unsafe { CloseHandle(prev); } }
        if r < 0 { return }
        kept = unsafe { GetThreadId(next) } != me && keep(next);
        prev = next;
    }
}

/// Program data that can change layout in an update. Reading costs one pointer load.
pub struct Live<T>(AtomicPtr<T>);
impl<T: Send + Sync + 'static> Live<T> {
    pub fn new(v: T) -> Self { Live(AtomicPtr::new(Box::into_raw(Box::new(v)))) }
    pub fn get(&self) -> &T { unsafe { &*self.0.load(Ordering::Acquire) } }
    /// Raw slot, to hand to new code that knows the new layout.
    pub fn slot(&self) -> *mut c_void { &self.0 as *const _ as *mut c_void }
}

/// Load a DLL of new code and switch the named functions together.
///
/// # Safety
/// Same rules as [`Step::function`].
pub unsafe fn replace(dll: &std::path::Path, list: &[(&str, *const ())], patience: Duration) -> Result<Report, Error> {
    let code = NewCode::load(dll)?;
    let mut s = Step::new();
    for (n, old) in list { s.function(n, *old, code.find(n)?)?; }
    s.switch(patience)
}

#[doc(hidden)]
pub fn stack_limits() -> (usize, usize) { let (mut a, mut b) = (0, 0); unsafe { GetCurrentThreadStackLimits(&mut a, &mut b) }; (a, b) }
