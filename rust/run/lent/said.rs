/// What midair tells the code that it lends to a program: where the life is, who this process is, and where the system's own clock goes on.
#[repr(C)] #[derive(Clone, Copy)] pub struct Lent { pub ready: u64, pub world: u64, pub own: u64, pub old: u64, pub who: u64, pub asked: u64, pub clock: u64, pub dir: [u8; 1024] }
pub const NOTHING: Lent = Lent { ready: 0, world: 0, own: 0, old: 0, who: 0, asked: 0, clock: 0, dir: [0; 1024] };
