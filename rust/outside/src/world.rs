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
