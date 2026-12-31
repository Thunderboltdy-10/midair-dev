// The system shows every program its clock in one page of memory at 0x7ffe0000, and some read it there and ask nobody. A life that lives through something
// again has a clock of its own, so it gets a page of its own. What reads the system's page is found in the program's code, and one byte of each such place
// changes. Midair and its part in the program are both built from this very file.
#[repr(C)] struct Ticks { page: [AtomicU64; 512], /** Which bytes were changed, in which process. */ count: AtomicU32, places: [(AtomicU32, AtomicU64); 510] }
const SHOWN: usize = 0x7ffe_0000;
impl Ticks {
    /// Everything on the page that is not a clock.
    unsafe fn fill(&self) { for (i, p) in self.page.iter().enumerate() { if !matches!(i, 1..=3 | 100) { p.store(((SHOWN + i * 8) as *const u64).read_volatile(), Relaxed); } } self.show(0); }
    /// Puts the clocks where they are for whoever is `lag` nanoseconds behind.
    unsafe fn show(&self, lag: i64) {
        let at = self.page.as_ptr() as usize; let put = |o: usize, v: u64| { ((at + o + 8) as *mut u32).write_volatile((v >> 32) as u32); ((at + o) as *mut u64).write_unaligned(v); }; let get = |o: usize| ((SHOWN + o) as *const u64).read_unaligned();
        put(0x08, get(0x08).saturating_sub((lag / 100) as u64)); put(0x14, get(0x14).wrapping_sub((lag / 100) as u64)); let each = (((SHOWN + 4) as *const u32).read_volatile() as u64).max(1); put(0x320, get(0x320).saturating_sub((((lag.max(0) / 1_000_000) as u128) << 24) as u64 / each));
    }
}
