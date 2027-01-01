//! The part of Midair that every language on a server or a desktop shares, as a library with a small C interface. See README.md.
pub mod core; pub mod engine; pub mod release; pub mod update; pub mod val;
mod jni;
use engine::{Config, Engine};
use std::{ptr, slice, sync::{Arc, OnceLock}, time::Duration};
static ENGINE: OnceLock<Arc<Engine>> = OnceLock::new();

/// Opens the installation of this process, from a description in JSON, and gives back the version that starts.
pub fn open(json: &[u8]) -> Result<String, String> {
    let v: serde_json::Value = serde_json::from_slice(json).map_err(|e| e.to_string())?; let t = |k: &str| v[k].as_str().map(String::from).ok_or(format!("{k} is missing")); let ms = |k: &str, d| Duration::from_millis(v[k].as_u64().unwrap_or(d));
    let os = match std::env::consts::OS { "macos" => "darwin", "windows" => "win32", x => x }; let arch = match std::env::consts::ARCH { "x86_64" => "x64", "aarch64" => "arm64", x => x };
    let mut made = None; let e = Engine::open(Config { dir: t("dir")?.into(), first: t("first")?.into(), url: t("url")?, channel: t("channel").unwrap_or("stable".into()), role: t("role").unwrap_or("server".into()), platform: format!("{os}-{arch}"), every: ms("every", 3_600_000), patience: ms("patience", 2000) })?;
    ENGINE.get_or_init(|| { made = Some(()); e.clone() }); if made.is_none() { e.close(); return Err("it is open already".into()) } Ok(e.version())
}
pub fn engine() -> Option<&'static Arc<Engine>> { ENGINE.get() }

/// What is given back: a mark that is 1 if it went well, four bytes that say how long it is (lowest first), and the bytes. It is freed with `midair_free`. Nothing is a null pointer.
fn out(ok: bool, b: &[u8]) -> *mut u8 { let mut v = Vec::with_capacity(b.len() + 5); v.push(ok as u8); v.extend((b.len() as u32).to_le_bytes()); v.extend(b); Box::into_raw(v.into_boxed_slice()) as *mut u8 }
fn answer<T: AsRef<[u8]>>(r: Result<T, String>) -> *mut u8 { match r { Ok(b) => out(true, b.as_ref()), Err(e) => out(false, e.as_bytes()) } }
/// # Safety
/// `p` points to `n` bytes.
unsafe fn given<'a>(p: *const u8, n: usize) -> &'a [u8] { if n == 0 { &[] } else { unsafe { slice::from_raw_parts(p, n) } } }
/// # Safety
/// `p` points to `n` bytes. The same holds for all that take a text.
#[unsafe(no_mangle)] pub unsafe extern "C" fn midair_open(p: *const u8, n: usize) -> *mut u8 { answer(open(unsafe { given(p, n) })) }
/// # Safety
/// See `midair_open`.
#[unsafe(no_mangle)] pub unsafe extern "C" fn midair_read(next: i32, p: *const u8, n: usize) -> *mut u8 { let name = String::from_utf8_lossy(unsafe { given(p, n) }); answer(engine().ok_or("it is not open".into()).and_then(|e| e.read(next != 0, &name))) }
/// # Safety
/// See `midair_open`.
#[unsafe(no_mangle)] pub unsafe extern "C" fn midair_begin(p: *const u8, n: usize) -> i64 { let name = String::from_utf8_lossy(unsafe { given(p, n) }); engine().map_or(-1, |e| e.begin(&name)) }
#[unsafe(no_mangle)] pub extern "C" fn midair_more(job: i64) { if let Some(e) = engine() { e.more(job) } }
#[unsafe(no_mangle)] pub extern "C" fn midair_less(job: i64) { if let Some(e) = engine() { e.less(job) } }
#[unsafe(no_mangle)] pub extern "C" fn midair_next() -> *mut u8 { match engine().and_then(|e| e.next()) { Some(s) => out(true, s.as_bytes()), None => ptr::null_mut() } }
/// # Safety
/// See `midair_open`.
#[unsafe(no_mangle)] pub unsafe extern "C" fn midair_did(attempt: u64, deed: u64, ok: i32, p: *const u8, n: usize) { let why = String::from_utf8_lossy(unsafe { given(p, n) }); if let Some(e) = engine() { e.did(attempt, deed, ok != 0, &why) } }
#[unsafe(no_mangle)] pub extern "C" fn midair_close() { if let Some(e) = engine() { e.close() } }
/// # Safety
/// `p` came from here, and is freed once.
#[unsafe(no_mangle)] pub unsafe extern "C" fn midair_free(p: *mut u8) { if !p.is_null() { unsafe { let n = u32::from_le_bytes([*p.add(1), *p.add(2), *p.add(3), *p.add(4)]) as usize + 5; drop(Box::from_raw(ptr::slice_from_raw_parts_mut(p, n))) } } }
