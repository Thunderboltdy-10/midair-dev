//! Updates a running program without a restart. One line in `main` is all it takes:
//!
//! ```no_run
//! midair::start("updates");
//! ```
//!
//! From then on, an update that is put into that folder (`midair-release` makes them) goes live while the
//! program runs: calls that are under way finish on the old code, everything after that runs the new code.
//! All memory stays where it is. See `apply` for how.
#![cfg_attr(not(all(windows, target_arch = "x86_64")), allow(dead_code))]
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::Duration;

#[cfg(all(windows, target_arch = "x86_64"))]
mod win;

static VERSION: AtomicU32 = AtomicU32::new(0);
/// How many updates this process has taken.
pub fn version() -> u32 { VERSION.load(Ordering::Acquire) }

#[derive(Debug)]
pub struct Report {
    /// How many functions have a new version now.
    pub functions: usize,
    pub prepared: Duration,
    /// How long the program stood still.
    pub paused: Duration,
    /// Functions of the old version that are still in the middle of a call. They finish as they are; a loop that never
    /// ends stays old until it calls something that is not built into it.
    pub running: Vec<String>,
}

/// Watches a folder for updates, in a thread of its own. Updates are called `1`, `2`, … and each one builds on the one before.
pub fn start(folder: impl Into<PathBuf>) {
    let folder = folder.into();
    let _ = std::thread::Builder::new().name("midair".into()).spawn(move || loop {
        let n = version() + 1;
        let next = folder.join(n.to_string());
        if next.join("update.bin").exists() {
            match apply(&next) {
                Ok(r) => { let _ = std::fs::write(next.join("done"), format!("{} functions, prepared in {:?}, stopped for {:?}\n{}", r.functions, r.prepared, r.paused, r.running.iter().map(|f| format!("still running: {f}\n")).collect::<String>())); }
                Err(e) => { let _ = std::fs::write(next.join("failed"), e); std::thread::sleep(Duration::from_secs(5)); }
            }
        }
        std::thread::sleep(Duration::from_millis(200));
    });
}

/// Brings one update into this process. Nothing changes if it fails.
pub fn apply(update: &Path) -> Result<Report, String> {
    #[cfg(all(windows, target_arch = "x86_64"))]
    { let r = win::apply(update)?; VERSION.fetch_add(1, Ordering::AcqRel); Ok(r) }
    #[cfg(not(all(windows, target_arch = "x86_64")))]
    { let _ = update; Err("midair cannot update compiled programs on this system yet".into()) }
}
