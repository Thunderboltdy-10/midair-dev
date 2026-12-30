//! The plain C face of midair, for every language that can call C. What it does is in `../midair`.
use std::ffi::{c_char, CStr};

unsafe fn text<'a>(p: *const c_char) -> Option<&'a str> { if p.is_null() { None } else { CStr::from_ptr(p).to_str().ok() } }

/// See midair.h.
#[no_mangle] pub unsafe extern "C" fn midair_start(folder: *const c_char) -> i32 { match text(folder) { Some(f) => { midair::start(f); 1 } None => 0 } }
#[no_mangle] pub extern "C" fn midair_version() -> u32 { midair::version() }
#[no_mangle] pub unsafe extern "C" fn midair_apply(update: *const c_char, said: *mut c_char, room: usize) -> i32 {
    let r = match text(update) { Some(p) => midair::apply(std::path::Path::new(p)), None => Err("the folder's name is not UTF-8".into()) };
    let (ok, s) = match r { Ok(r) => (1, format!("{} functions, stopped for {} us{}", r.functions, r.paused.as_micros(), r.running.iter().map(|f| format!("\nstill running: {f}")).collect::<String>())), Err(e) => (0, e) };
    if !said.is_null() && room > 0 { let mut n = s.len().min(room - 1); while !s.is_char_boundary(n) { n -= 1; } std::ptr::copy_nonoverlapping(s.as_ptr(), said as *mut u8, n); *said.add(n) = 0; }
    ok
}
