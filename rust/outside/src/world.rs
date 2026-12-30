// What midair and all processes of one life of a program share: a piece of memory. Both sides are built from this very file.
pub const SLOTS: usize = 1024; pub const PORTS: usize = 256;
#[repr(C)] pub struct World {
    /** How far the program's clock is behind the real one, in nanoseconds. */ pub lag: AtomicI64,
    /** Whether it is living through something again. */ pub again: AtomicU32,
    /** Whether some files are not where they seem to be. */ pub kept: AtomicU32,
    /** How many threads wait for midair, and not for the world. */ pub asking: AtomicU32, _a: u32,
    /** What chance is made from. */ pub seed: Cell<[u8; 32]>,
    pub waits: [Wait; SLOTS],
    /** The ports that the program asked for: which one it really has, which one it thinks it has. */ pub ports: [AtomicU64; PORTS], pub homes: [Cell<Peer>; PORTS],
    /** Who really is at the other end of a connection that comes from this port. */ pub peers: [Cell<Peer>; 65536],
}
/// A thread that waits: until when by the program's clock, which thread it is, and how many waits there were in this place.
#[repr(C)] pub struct Wait { pub end: AtomicI64, pub who: AtomicU32, pub nth: AtomicU32 }
#[repr(C)] #[derive(Clone, Copy, Debug, PartialEq)] pub struct Peer { pub family: u16, pub port: u16, pub addr: [u8; 16] }
/// A place that only midair writes to, and only before the program is told to look there.
#[repr(transparent)] pub struct Cell<T>(std::cell::UnsafeCell<T>);
unsafe impl<T: Copy + Send> Sync for Cell<T> {}
#[allow(dead_code)] impl<T: Copy> Cell<T> { pub fn put(&self, v: T) { unsafe { std::ptr::write_volatile(self.0.get(), v); } } pub fn get(&self) -> T { unsafe { std::ptr::read_volatile(self.0.get()) } } }

// ---- Chance

/// ChaCha20.
pub fn block(key: &[u8; 32], count: u32, nonce: [u32; 3]) -> [u8; 64] {
    let mut s = [0x61707865, 0x3320646e, 0x79622d32, 0x6b206574, 0, 0, 0, 0, 0, 0, 0, 0, count, nonce[0], nonce[1], nonce[2]]; for i in 0..8 { s[4 + i] = u32::from_le_bytes(key[i * 4..i * 4 + 4].try_into().unwrap()); } let mut x = s;
    fn q(x: &mut [u32; 16], a: usize, b: usize, c: usize, d: usize) { x[a] = x[a].wrapping_add(x[b]); x[d] = (x[d] ^ x[a]).rotate_left(16); x[c] = x[c].wrapping_add(x[d]); x[b] = (x[b] ^ x[c]).rotate_left(12); x[a] = x[a].wrapping_add(x[b]); x[d] = (x[d] ^ x[a]).rotate_left(8); x[c] = x[c].wrapping_add(x[d]); x[b] = (x[b] ^ x[c]).rotate_left(7); }
    for _ in 0..10 { q(&mut x, 0, 4, 8, 12); q(&mut x, 1, 5, 9, 13); q(&mut x, 2, 6, 10, 14); q(&mut x, 3, 7, 11, 15); q(&mut x, 0, 5, 10, 15); q(&mut x, 1, 6, 11, 12); q(&mut x, 2, 7, 8, 13); q(&mut x, 3, 4, 9, 14); }
    let mut o = [0u8; 64]; for i in 0..16 { o[i * 4..i * 4 + 4].copy_from_slice(&x[i].wrapping_add(s[i]).to_le_bytes()); } o
}
pub fn mix(a: u64, b: u64) -> u64 { let x = (a ^ b.wrapping_mul(0x9E3779B97F4A7C15)).wrapping_mul(0xBF58476D1CE4E5B9); x ^ x >> 31 }
