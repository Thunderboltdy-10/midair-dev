//! What makes big programs quick to compare: work spread over the processor's cores, a fast print of any content,
//! and every name kept once, as a number. A big program has tens of millions of names, and most of them are the same few.
use std::hash::{BuildHasherDefault, Hasher};
use std::sync::atomic::{AtomicPtr, AtomicUsize, Ordering::*};
use std::sync::{Mutex, OnceLock};

const K: [u64; 4] = [0xa0761d6478bd642f, 0xe7037ed1a0b428db, 0x8ebc6af09c88c6e3, 0x589965cc75374cc3];
#[inline(always)] fn mix(a: u64, b: u64) -> u64 { let r = a as u128 * b as u128; r as u64 ^ (r >> 64) as u64 }
#[inline(always)] fn r8(b: &[u8], i: usize) -> u64 { u64::from_le_bytes(b[i..i + 8].try_into().unwrap()) }
#[inline(always)] fn r4(b: &[u8], i: usize) -> u64 { u32::from_le_bytes(b[i..i + 4].try_into().unwrap()) as u64 }
/// A print of some bytes (the wyhash construction): two contents with the same print are the same, for all that matters here.
pub fn print(b: &[u8], seed: u64) -> u64 {
    let n = b.len(); let mut s = seed ^ mix(seed ^ K[0], K[1]);
    let (x, y) = if n <= 16 { if n >= 4 { ((r4(b, 0) << 32) | r4(b, (n >> 3) << 2), (r4(b, n - 4) << 32) | r4(b, n - 4 - ((n >> 3) << 2))) } else if n > 0 { ((b[0] as u64) << 16 | (b[n >> 1] as u64) << 8 | b[n - 1] as u64, 0) } else { (0, 0) } } else {
        let mut i = 0; if n > 48 { let (mut p, mut q) = (s, s); while n - i > 48 { s = mix(r8(b, i) ^ K[1], r8(b, i + 8) ^ s); p = mix(r8(b, i + 16) ^ K[2], r8(b, i + 24) ^ p); q = mix(r8(b, i + 32) ^ K[3], r8(b, i + 40) ^ q); i += 48; } s ^= p ^ q; }
        while n - i > 16 { s = mix(r8(b, i) ^ K[1], r8(b, i + 8) ^ s); i += 16; } (r8(b, n - 16), r8(b, n - 8)) };
    let r = (x ^ K[1]) as u128 * (y ^ s) as u128; mix(r as u64 ^ K[0] ^ n as u64, (r >> 64) as u64 ^ K[1])
}
/// The same for things that are not bytes in a row.
#[derive(Default, Clone, Copy)] pub struct Print(u64);
impl Hasher for Print {
    fn finish(&self) -> u64 { mix(self.0 ^ K[2], K[3]) }
    fn write(&mut self, b: &[u8]) { self.0 = print(b, self.0); }
    #[inline] fn write_u8(&mut self, x: u8) { self.write_u64(x as u64) } #[inline] fn write_u16(&mut self, x: u16) { self.write_u64(x as u64) } #[inline] fn write_u32(&mut self, x: u32) { self.write_u64(x as u64) } #[inline] fn write_usize(&mut self, x: usize) { self.write_u64(x as u64) }
    #[inline] fn write_u64(&mut self, x: u64) { self.0 = mix(self.0 ^ x ^ K[0], self.0.rotate_left(23) ^ K[1]); }
}
pub type Map<A, B> = std::collections::HashMap<A, B, BuildHasherDefault<Print>>;
pub type Set<A> = std::collections::HashSet<A, BuildHasherDefault<Print>>;

/// How many things are done at once: half of what the machine has, so that whoever works on it does not notice.
pub fn hands() -> usize { static N: OnceLock<usize> = OnceLock::new(); *N.get_or_init(|| std::thread::available_parallelism().map_or(1, |n| n.get() / 2).max(1)) }
/// Works out many things at once. Whoever is done takes the next piece, so one slow piece holds nobody up.
pub fn spread<T: Send>(count: usize, f: impl Fn(usize) -> T + Sync) -> Vec<T> {
    let step = count.div_ceil(hands() * 16).max(if count > 1 << 14 { 256 } else { 1 }); pieces(count, step, |a, e| (a..e).map(&f).collect::<Vec<T>>()).into_iter().flatten().collect()
}
/// The same, for whoever wants a whole piece at a time. The answers come in order.
pub fn pieces<T: Send>(count: usize, step: usize, f: impl Fn(usize, usize) -> T + Sync) -> Vec<T> {
    let n = count.div_ceil(step.max(1)); if n <= 1 { return if count == 0 { vec![] } else { vec![f(0, count)] }; } let next = AtomicUsize::new(0);
    let mut l: Vec<(usize, T)> = std::thread::scope(|s| { let l: Vec<_> = (0..hands().min(n)).map(|_| s.spawn(|| { let mut out = vec![]; loop { let i = next.fetch_add(1, Relaxed); if i >= n { return out; } out.push((i, f(i * step, ((i + 1) * step).min(count)))); } })).collect(); l.into_iter().flat_map(|t| t.join().unwrap()).collect() });
    l.sort_unstable_by_key(|x| x.0); l.into_iter().map(|x| x.1).collect()
}

/// A name, as a number. The same name has the same number in both builds.
pub type Word = u32;
const SHARDS: usize = 256; const FIRST: usize = 10;
struct Shard { slots: Vec<(u32, u32)>, count: usize, room: &'static mut [u8] }
struct Words { shards: Vec<Mutex<Shard>>, lists: Vec<[AtomicPtr<&'static str>; 24]> }
fn words() -> &'static Words { static W: OnceLock<Words> = OnceLock::new(); W.get_or_init(|| Words { shards: (0..SHARDS).map(|_| Mutex::new(Shard { slots: vec![(u32::MAX, 0); 256], count: 0, room: &mut [] })).collect(), lists: (0..SHARDS).map(|_| std::array::from_fn(|_| AtomicPtr::new(std::ptr::null_mut()))).collect() }) }
/// Where the n-th name of a shard is: the lists double in size, and never move.
fn seat(n: usize) -> (usize, usize) { let k = (n >> FIRST) + 1; let l = usize::BITS as usize - 1 - k.leading_zeros() as usize; (l, n - (((1 << l) - 1) << FIRST)) }
pub fn text(w: Word) -> &'static str { let (s, n) = (w as usize % SHARDS, w as usize / SHARDS); let (l, i) = seat(n); unsafe { *words().lists[s][l].load(Acquire).add(i) } }
fn look(name: &str, add: bool) -> Option<Word> {
    let h = print(name.as_bytes(), 0); let s = h as usize % SHARDS; let tag = (h >> 32) as u32; let all = words(); let mut g = all.shards[s].lock().unwrap(); let m = g.slots.len() - 1; let mut i = (h >> 8) as usize & m;
    loop { let (n, t) = g.slots[i]; if n == u32::MAX { break; } if t == tag && text(n * SHARDS as u32 + s as u32) == name { return Some(n * SHARDS as u32 + s as u32); } i = (i + 1) & m; }
    if !add { return None; } let n = g.count; g.count += 1; if g.room.len() < name.len() { g.room = Box::leak(vec![0u8; name.len().max(1 << 14)].into_boxed_slice()); }
    let room = std::mem::take(&mut g.room); let (own, rest) = room.split_at_mut(name.len()); own.copy_from_slice(name.as_bytes()); g.room = rest; let own: &'static str = std::str::from_utf8(own).unwrap();
    let (l, at) = seat(n); let mut p = all.lists[s][l].load(Acquire); if p.is_null() { p = Box::leak(vec![""; 1 << (l + FIRST)].into_boxed_slice()).as_mut_ptr(); all.lists[s][l].store(p, Release); } unsafe { *p.add(at) = own; } g.slots[i] = (n as u32, tag);
    if g.count * 2 > g.slots.len() { let size = g.slots.len() * 2; let old = std::mem::replace(&mut g.slots, vec![(u32::MAX, 0); size]); for (n, t) in old { if n == u32::MAX { continue; } let h = print(text(n * SHARDS as u32 + s as u32).as_bytes(), 0); let mut i = (h >> 8) as usize & (size - 1); while g.slots[i].0 != u32::MAX { i = (i + 1) & (size - 1); } g.slots[i] = (n, t); } }
    Some(n as u32 * SHARDS as u32 + s as u32)
}
/// The number of a name, new or not.
pub fn word(name: &str) -> Word { look(name, true).unwrap() }
/// The number of a name, if anything is called that.
pub fn known(name: &str) -> Option<Word> { look(name, false) }
/// How many names there are, and how long they are together.
pub fn counted() -> (usize, usize) { let mut l = (0, 0); for s in 0..SHARDS { let n = words().shards[s].lock().unwrap().count; l.0 += n; l.1 += (0..n).map(|i| text((i * SHARDS + s) as u32).len()).sum::<usize>(); } l }

#[cfg(test)] mod tests {
    use super::*;
    #[test] fn names_keep_their_numbers() { let l: Vec<String> = (0..300_000).map(|i| format!("name {}", i % 100_000)).collect(); let a = spread(l.len(), |i| word(&l[i])); for (i, w) in a.iter().enumerate() { assert_eq!(text(*w), l[i]); assert_eq!(*w, a[i % 100_000]); } assert_eq!(known("name 7"), Some(a[7])); assert_eq!(known("no such name"), None); assert_eq!(word(""), word("")); }
    #[test] fn every_byte_counts() { for n in [1usize, 3, 4, 8, 15, 16, 17, 33, 48, 49, 97, 300] { let a = vec![7u8; n]; let h = print(&a, 1); assert_ne!(h, print(&a, 2)); for i in 0..n { let mut b = a.clone(); b[i] ^= 64; assert_ne!(h, print(&b, 1), "{n} {i}"); } } }
    #[test] fn pieces_come_in_order() { assert_eq!(spread(100_000, |i| i), (0..100_000).collect::<Vec<_>>()); assert_eq!(pieces(10, 3, |a, e| (a, e)), vec![(0, 3), (3, 6), (6, 9), (9, 10)]); }
}
