//! A busy multi-threaded program has its machine code replaced while it runs.
use midair_native::*;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering::*};
use std::time::{Duration, Instant};

// Two functions that must agree: `pack` writes a layout only the matching `unpack` understands.
#[no_mangle] #[inline(never)] pub extern "C" fn pack(x: u64) -> u64 { std::hint::black_box(x).wrapping_mul(3).wrapping_add(1) }
#[no_mangle] #[inline(never)] pub extern "C" fn unpack(x: u64) -> u64 { (std::hint::black_box(x).wrapping_sub(1)) / 3 }
#[no_mangle] #[inline(never)] pub extern "C" fn round_trip(x: u64) -> u64 { let p = pack(x); for _ in 0..20 { std::hint::spin_loop() } unpack(p) }
#[no_mangle] #[inline(never)] pub extern "C" fn label(x: u64) -> u64 { std::hint::black_box(x) + 100 }

const NEW: &str = r#"
#[no_mangle] #[inline(never)] pub extern "C" fn pack(x: u64) -> u64 { std::hint::black_box(x) ^ 0xABCD_EF01_2345_6789 }
#[no_mangle] #[inline(never)] pub extern "C" fn unpack(x: u64) -> u64 { std::hint::black_box(x) ^ 0xABCD_EF01_2345_6789 }
#[no_mangle] #[inline(never)] pub extern "C" fn round_trip(x: u64) -> u64 { let p = pack(x); for _ in 0..20 { std::hint::spin_loop() } unpack(p) }
#[no_mangle] #[inline(never)] pub extern "C" fn label(x: u64) -> u64 { std::hint::black_box(x) + 200 }
"#;

fn dll() -> std::path::PathBuf {
    let d = std::env::temp_dir().join(format!("midair-native-{}", std::process::id()));
    std::fs::create_dir_all(&d).unwrap();
    std::fs::write(d.join("new.rs"), NEW).unwrap();
    let o = std::process::Command::new("rustc").args(["--crate-type=cdylib", "-O", "-o"]).arg(d.join("new.dll")).arg(d.join("new.rs")).output().unwrap();
    assert!(o.status.success(), "{}", String::from_utf8_lossy(&o.stderr));
    d.join("new.dll")
}

#[test]
fn replaces_machine_code_under_load() {
    static STOP: AtomicBool = AtomicBool::new(false);
    static BAD: AtomicU64 = AtomicU64::new(0);
    static CALLS: AtomicU64 = AtomicU64::new(0);
    static WORST: AtomicU64 = AtomicU64::new(0);
    let path = dll();
    let ts: Vec<_> = (0..8u64).map(|i| std::thread::spawn(move || {
        let mut x = i; let mut n = 0u64; let mut last = Instant::now();
        while !STOP.load(Relaxed) {
            x = x.wrapping_mul(6364136223846793005).wrapping_add(1) & 0xFFFF_FFFF;
            if round_trip(x) != x { BAD.fetch_add(1, Relaxed); }
            n += 1;
            // Real programs do something between calls; that is where a switch fits.
            if n % 64 == 0 { let t = Instant::now(); WORST.fetch_max((t - last).as_micros() as u64, Relaxed); last = t; let v: Vec<u64> = (0..64).collect(); std::hint::black_box(&v); }
        }
        CALLS.fetch_add(n, Relaxed);
    })).collect();
    std::thread::sleep(Duration::from_millis(300));
    let before = WORST.swap(0, Relaxed);
    let f = label as extern "C" fn(u64) -> u64; // a pointer taken before the update
    assert_eq!(std::hint::black_box(f)(1), 101);
    let code = NewCode::load(&path).unwrap();
    let mut step = Step::new();
    for (n, p) in [("pack", pack as *const ()), ("unpack", unpack as *const ()), ("round_trip", round_trip as *const ()), ("label", label as *const ())] {
        unsafe { step.function(n, p, code.find(n).unwrap()).unwrap(); }
    }
    let r = step.switch(Duration::from_secs(20)).unwrap();
    assert_eq!(std::hint::black_box(f)(1), 201);
    std::thread::sleep(Duration::from_millis(300));
    let after = WORST.load(Relaxed);
    let back = unsafe { step.undo(Duration::from_secs(20)) }.unwrap();
    assert_eq!(std::hint::black_box(f)(1), 101);
    std::thread::sleep(Duration::from_millis(100));
    STOP.store(true, Relaxed);
    for t in ts { t.join().unwrap(); }
    println!("calls {} bad {} | {r:?} | undo {back:?} | longest stall before {before}us, across the switch {after}us", CALLS.load(Relaxed), BAD.load(Relaxed));
    assert_eq!(BAD.load(Relaxed), 0);
}

#[test]
fn waits_for_a_function_that_is_still_running() {
    #[inline(never)] extern "C" fn slow(ms: u64) -> u64 { std::thread::sleep(Duration::from_millis(ms)); std::hint::black_box(ms) + 1 }
    #[inline(never)] extern "C" fn slow2(ms: u64) -> u64 { std::hint::black_box(ms) + 2 }
    let t = std::thread::spawn(|| std::hint::black_box(slow as extern "C" fn(u64) -> u64)(150));
    std::thread::sleep(Duration::from_millis(30));
    let mut s = Step::new();
    unsafe { s.function("slow", slow as *const (), slow2 as *const u8).unwrap(); }
    let r = s.switch(Duration::from_secs(5)).unwrap();
    assert!(r.waited > Duration::from_millis(60), "{r:?}");
    assert_eq!(t.join().unwrap(), 151); // finished on the old code
    assert_eq!(std::hint::black_box(slow as extern "C" fn(u64) -> u64)(150), 152);
}
