//! Everybody who is connected is heard by a few who take turns, however many are connected. There is one more of them whenever all have to wait for somebody
//! who takes long to listen, so nobody ever waits for anybody else.
use crate::sys;
use std::{cell::RefCell, collections::HashMap, io::Write, net::TcpStream, sync::{atomic::{AtomicU64, AtomicUsize, Ordering::SeqCst}, Arc, Mutex, OnceLock}};

/// What is done when there is something to hear from somebody. It says whether that goes on.
type Hear = Box<dyn FnMut(&TcpStream, &mut [u8]) -> bool + Send>;
struct Desk { bell: sys::Bell, all: Mutex<HashMap<u64, (Arc<TcpStream>, Hear)>>, next: AtomicU64, /** How many do not wait for anybody outside. */ free: AtomicUsize }
/// How many there are as long as nobody is slow.
const FEW: usize = 4; /** How much is heard at a time. */ pub const MUCH: usize = 1 << 17;
thread_local! { static ROOM: RefCell<Vec<u8>> = const { RefCell::new(vec![]) }; }
fn desk() -> &'static Desk { static D: OnceLock<Desk> = OnceLock::new(); D.get_or_init(|| Desk { bell: sys::Bell::new().expect("the system does not tell who says something"), all: Mutex::default(), next: AtomicU64::new(1), free: AtomicUsize::new(0) }) }
pub fn attend(s: Arc<TcpStream>, f: impl FnMut(&TcpStream, &mut [u8]) -> bool + Send + 'static) {
    let d = desk(); let n = d.next.fetch_add(1, SeqCst); if n == 1 { for _ in 0..FEW { more(); } } d.all.lock().unwrap().insert(n, (s.clone(), Box::new(f))); d.bell.add(&s, n);
}
fn more() {
    let d = desk(); d.free.fetch_add(1, SeqCst); let r = std::thread::Builder::new().spawn(move || { ROOM.with(|b| b.borrow_mut().resize(MUCH, 0)); loop {
        let n = d.bell.next(); let x = d.all.lock().unwrap().remove(&n);
        if let Some((s, mut f)) = x { if ROOM.with(|b| f(&s, &mut b.borrow_mut())) { d.all.lock().unwrap().insert(n, (s.clone(), f)); d.bell.again(&s, n); } else { d.bell.gone(&s); } }
        if d.free.fetch_sub(1, SeqCst) > FEW { return; } d.free.fetch_add(1, SeqCst);
    } }); /* If the system has no room for one more, those that are there have to do. */ if r.is_err() { d.free.fetch_sub(1, SeqCst); }
}
/// Something that may have to wait for somebody outside.
pub fn slow<T>(f: impl FnOnce() -> T) -> T {
    /* Whoever is none of them keeps nobody waiting. */ if ROOM.with(|b| b.try_borrow_mut().is_ok_and(|b| b.is_empty())) { return f(); }
    let d = desk(); if d.free.fetch_sub(1, SeqCst) == 1 { more(); } let r = f(); d.free.fetch_add(1, SeqCst); r
}
/// Says something to somebody, and only waits if there is no room for it.
pub fn say(mut to: &TcpStream, b: &[u8]) { let n = sys::put(to, b); if n < b.len() { slow(|| { let _ = to.write_all(&b[n..]); }); } }
