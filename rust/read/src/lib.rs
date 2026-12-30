/// Does the same to every one of these, on all processors at once, and gives what came of it in the order they were in.
pub fn each<A: Sync, B: Send>(l: &[A], f: impl Fn(&A) -> B + Sync) -> Vec<B> {
    let (at, out) = (std::sync::atomic::AtomicUsize::new(0), std::sync::Mutex::new((0..l.len()).map(|_| None).collect::<Vec<Option<B>>>())); let n = std::thread::available_parallelism().map_or(1, |n| n.get()).min(l.len());
    std::thread::scope(|s| for _ in 0..n { std::thread::Builder::new().stack_size(1 << 28).spawn_scoped(s, || loop { let i = at.fetch_add(1, std::sync::atomic::Ordering::Relaxed); let Some(x) = l.get(i) else { return }; let r = f(x); out.lock().unwrap()[i] = Some(r); }).expect("no thread"); });
    out.into_inner().unwrap().into_iter().map(|x| x.unwrap()).collect()
}
/// Tables for numbers and short lists of them: quick, and nobody else chooses what goes in.
#[derive(Default, Clone, Copy)]
pub struct Fast(u64);
impl std::hash::Hasher for Fast { fn finish(&self) -> u64 { self.0 ^ (self.0 >> 29) } fn write(&mut self, b: &[u8]) { for c in b.chunks(8) { let mut x = [0; 8]; x[..c.len()].copy_from_slice(c); self.write_u64(u64::from_le_bytes(x)); } } fn write_u8(&mut self, n: u8) { self.write_u64(n as u64) } fn write_u32(&mut self, n: u32) { self.write_u64(n as u64) } fn write_usize(&mut self, n: usize) { self.write_u64(n as u64) } fn write_u64(&mut self, n: u64) { self.0 = (self.0.rotate_left(5) ^ n).wrapping_mul(0x517cc1b727220a95); } }
pub type Map<K, V> = std::collections::HashMap<K, V, std::hash::BuildHasherDefault<Fast>>;
pub type Set<K> = std::collections::HashSet<K, std::hash::BuildHasherDefault<Fast>>;
pub mod ir;
pub mod rules;
pub mod run;
pub mod bridge;
pub mod follow;
pub mod find;
pub mod doors;
pub mod rooms;
pub mod tell;
pub mod cert;
