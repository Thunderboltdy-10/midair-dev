//! Runs any program, in any language, and lets it take on new versions of itself without losing anything.
//!
//! Midair stands between the program and whoever talks to it, and keeps what came in. When one of the files that the program was made from
//! changes, the program is started once more, out of sight, and lives through all of it again: the same input in the same order, by the
//! same clock, with chance falling the same way. So it ends up as if the new version had been running all along. Then it takes the place of
//! the old one, between one moment and the next, and whoever is connected stays connected. Nothing in here knows any language.
mod sys;
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::io::{Read, Write};
use std::net::{Shutdown, SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicI64, AtomicU32, AtomicU64, AtomicUsize, Ordering::*};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::time::{Duration, Instant};

pub const SLOTS: usize = 1024; pub const PORTS: usize = 256;
/// What midair and all processes of one life of a program share. The same as in `outside`.
#[repr(C)] pub struct World { pub lag: AtomicI64, pub again: AtomicU32, _a: u32, pub seed: Cell<[u8; 32]>, pub waits: [AtomicI64; SLOTS], pub ports: [AtomicU64; PORTS], pub homes: [Cell<Peer>; PORTS], pub peers: [Cell<Peer>; 65536] }
/// A place that only midair writes to, and only before the program is told to look there.
#[repr(transparent)] pub struct Cell<T>(std::cell::UnsafeCell<T>);
unsafe impl<T: Copy + Send> Sync for Cell<T> {}
impl<T: Copy> Cell<T> { fn put(&self, v: T) { unsafe { std::ptr::write_volatile(self.0.get(), v); } } }
#[repr(C)] #[derive(Clone, Copy, Debug, PartialEq)] pub struct Peer { pub family: u16, pub port: u16, pub addr: [u8; 16] }

/// Something that came from outside, and when.
struct Event { at: i64, what: What }
#[derive(Clone)] enum What { Open { conn: u64, port: u16, from: Peer }, Data { conn: u64, bytes: Arc<[u8]> }, End { conn: u64 }, Typed { bytes: Arc<[u8]> }, Done }

/// One run of the program, from its start on.
struct Life { id: u32, dir: PathBuf, world: &'static World, pid: u32, stdin: Option<Arc<std::process::ChildStdin>>, ended: Option<i32>, /** What it asked for, what it has, whether somebody listens there. */ ports: Vec<Port>, whos: HashMap<String, u64>, auto: usize, links: HashMap<u64, Link>, said: Vec<u8> }
#[derive(Clone)] struct Port { public: u16, private: SocketAddr, open: bool }
/// A connection as one life has it: what it said since something last came in, and whether it has hung up.
struct Link { to: Arc<TcpStream>, since: Vec<u8>, over: bool }
/// A connection as the one at the other end has it: whether something was handed over since something last came from there.
struct Conn { to: Arc<TcpStream>, told: bool, over: bool }
#[derive(Default)] struct Hub { log: Vec<Event>, size: usize, lives: BTreeMap<u32, Life>, front: u32, conns: HashMap<u64, Conn>, next: u64, doors: HashMap<u16, (TcpListener, Arc<AtomicU32>)>, auto: Vec<u16>, writing: Arc<AtomicUsize> }

struct Midair { hub: Mutex<Hub>, news: Condvar, args: Vec<String>, dir: PathBuf, outside: PathBuf, seed: [u8; 32], began: i64, verbose: bool }
/// Set once whoever runs midair wants the program to end.
static STOP: AtomicU32 = AtomicU32::new(0);
static ME: std::sync::OnceLock<Midair> = std::sync::OnceLock::new();
fn me() -> &'static Midair { ME.get().unwrap() }
fn hub() -> MutexGuard<'static, Hub> { me().hub.lock().unwrap_or_else(|e| e.into_inner()) }
fn say(s: &str) { eprintln!("\x1b[2mmidair: {s}\x1b[0m"); }

/// Starts the program: the first time for all to see, and later out of sight.
fn begin(hidden: bool) -> std::io::Result<u32> {
    static N: AtomicU32 = AtomicU32::new(1); let m = me(); let id = N.fetch_add(1, SeqCst); let dir = m.dir.join(id.to_string()); std::fs::create_dir(&dir)?; let world = sys::world(&dir)?; world.seed.put(m.seed); if hidden { world.lag.store(sys::now() - m.began, SeqCst); world.again.store(1, SeqCst); }
    let mut c = Command::new(&m.args[0]); c.args(&m.args[1..]).env("MIDAIR_LIFE", &dir).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()); let mut h = hub(); let mut child = sys::begin(&mut c, &m.outside)?;
    let (o, e, i) = (child.stdout.take().unwrap(), child.stderr.take().unwrap(), child.stdin.take().unwrap()); if !hidden { h.front = id; } h.lives.insert(id, Life { id, dir, world, pid: child.id(), stdin: Some(Arc::new(i)), ended: None, ports: vec![], whos: HashMap::new(), auto: 0, links: HashMap::new(), said: vec![] }); drop(h);
    let a = std::thread::spawn(move || hear(id, o, false)); let b = std::thread::spawn(move || hear(id, e, true)); std::thread::spawn(move || watch_over(id, child, a, b)); Ok(id)
}
/// What a life prints. Only the one in front is heard; of the other ones, the last of it is kept in case something goes wrong.
fn hear(id: u32, mut from: impl Read, err: bool) { let mut b = vec![0u8; 1 << 16]; while let Ok(n) = from.read(&mut b) { if n == 0 { break; } let mut h = hub(); let front = h.front == id; if !front { if let Some(l) = h.lives.get_mut(&id) { l.said.extend_from_slice(&b[..n]); let k = l.said.len().saturating_sub(1 << 14); l.said.drain(..k); } continue; } drop(h); if err { let _ = std::io::stderr().write_all(&b[..n]); } else { let mut o = std::io::stdout(); let _ = o.write_all(&b[..n]); let _ = o.flush(); } } }
fn watch_over(id: u32, mut child: Child, a: std::thread::JoinHandle<()>, b: std::thread::JoinHandle<()>) {
    let code = child.wait().map_or(1, sys::code); let _ = (a.join(), b.join()); let mut h = hub(); let front = h.front == id; let served = h.lives.get(&id).is_some_and(|l| !l.ports.is_empty()); if let Some(l) = h.lives.get_mut(&id) { l.ended = Some(code); } me().news.notify_all(); drop(h);
    if front { if code == 0 || !served || STOP.load(SeqCst) != 0 { finish(code); } say(&format!("the program ended with {code}. As soon as one of its files changes, it goes on from where it was")); }
}
fn finish(code: i32) -> ! { let h = hub(); for l in h.lives.values() { if l.ended.is_none() { sys::kill_all(l.pid); } } let _ = std::fs::remove_dir_all(&me().dir); std::process::exit(code) }

/// Answers what processes ask, over a socket next to their directories.
fn answer(s: std::os::unix::net::UnixStream) {
    let mut line = String::new(); let mut r = std::io::BufReader::new(&s); if std::io::BufRead::read_line(&mut r, &mut line).is_err() { return; } let w: Vec<&str> = line.split_whitespace().collect(); if w.len() < 3 { return; } let Ok(id) = w[0].parse::<u32>() else { return }; let mut h = hub();
    let said = match (w[2], &w[3..]) {
        ("who", [k]) => h.lives.get_mut(&id).map(|l| { let n = l.whos.entry(k.to_string()).or_insert(0); *n += 1; n.to_string() }),
        ("bind", [f, a, port, private, only, both]) => { let mut addr = [0u8; 16]; for (i, b) in addr.iter_mut().enumerate() { *b = u8::from_str_radix(a.get(i * 2..i * 2 + 2).unwrap_or("0"), 16).unwrap_or(0); } let p = Peer { family: f.parse().unwrap_or(4), port: port.parse().unwrap_or(0), addr }; Some(bind(&mut h, id, p, private.parse().unwrap_or(0), *only == "1", *both != "0").to_string()) }
        ("listen", [p]) => { let p: u16 = p.parse().unwrap_or(0); let front = h.front == id; let mut public = None; if let Some(l) = h.lives.get_mut(&id) { for x in &mut l.ports { if x.private.port() == p { x.open = true; public = Some(x.public); } } } if let Some(p) = public.filter(|_| front) { open(&mut h, p); } me().news.notify_all(); Some("0".into()) }
        _ => None,
    }; drop(h); let _ = (&s).write_all(format!("{}\n", said.unwrap_or_default()).as_bytes());
}
/// A program wants a port. Midair takes it, if nobody else has it, and the program gets one of its own.
fn bind(h: &mut Hub, id: u32, mut p: Peer, private: u16, only: bool, both: bool) -> i32 {
    let near = SocketAddr::new(if p.family == 4 { std::net::Ipv4Addr::LOCALHOST.into() } else { std::net::Ipv6Addr::LOCALHOST.into() }, private);
    let Some(l) = h.lives.get_mut(&id) else { return libc::EACCES }; let any = p.port == 0; if any { p.port = h.auto.get(l.auto).copied().unwrap_or(0); l.auto += 1; }
    l.ports.retain(|x| x.public != p.port || p.port == 0 || !sys::free(&x.private)); if !both && l.ports.iter().any(|x| x.public == p.port && x.private.is_ipv4() == near.is_ipv4()) { return libc::EADDRINUSE; }
    if p.port == 0 || !h.doors.contains_key(&p.port) { match sys::hold(&sys::addr(&p), only) { Ok(t) => { p.port = t.local_addr().map_or(p.port, |a| a.port()); if any { h.auto.push(p.port); } h.doors.insert(p.port, (t, Arc::new(AtomicU32::new(0)))); } Err(e) => return e.raw_os_error().unwrap_or(libc::EACCES) } }
    let l = h.lives.get_mut(&id).unwrap(); l.ports.push(Port { public: p.port, private: near, open: false }); if let Some(i) = l.world.ports.iter().position(|x| { let v = x.load(SeqCst); v == 0 || !l.ports.iter().any(|q| q.private.port() as u64 == v >> 16) }) { l.world.homes[i].put(p); l.world.ports[i].store((private as u64) << 16 | p.port as u64, SeqCst); } 0
}
/// Begins to let people in at a port.
fn open(h: &mut Hub, port: u16) { let Some((l, on)) = h.doors.get(&port) else { return }; if on.swap(1, SeqCst) != 0 { return; } let Ok(l) = l.try_clone() else { return }; std::thread::spawn(move || while let Ok((s, a)) = l.accept() { let _ = s.set_nodelay(true); let s = Arc::new(s); let mut h = hub(); h.next += 1; let conn = h.next; h.conns.insert(conn, Conn { to: s.clone(), told: false, over: false }); note(&mut h, What::Open { conn, port, from: sys::peer(&a) }); let front = h.front; drop(h); give(front, &What::Open { conn, port, from: sys::peer(&a) }); std::thread::spawn(move || come_in(conn, s)); }); }

fn note(h: &mut Hub, what: What) { if let What::Data { bytes, .. } | What::Typed { bytes } = &what { h.size += bytes.len(); } h.log.push(Event { at: sys::now(), what }); me().news.notify_all(); }
/// Everything that somebody sends goes into the log first, and then to the life in front.
fn come_in(conn: u64, s: Arc<TcpStream>) { let mut b = vec![0u8; 1 << 16]; loop {
    let n = (&*s).read(&mut b).unwrap_or(0); let what = if n == 0 { What::End { conn } } else { What::Data { conn, bytes: b[..n].into() } }; let mut h = hub(); note(&mut h, what.clone()); if let Some(c) = h.conns.get_mut(&conn) { c.told = false; if n == 0 { c.over = true; } } let front = h.front; let w = h.writing.clone(); w.fetch_add(1, SeqCst); drop(h); give(front, &what); w.fetch_sub(1, SeqCst); if n == 0 { return; } } }
/// Gives one life something that came from outside.
fn give(id: u32, what: &What) -> bool {
    let mut h = hub(); let Some(l) = h.lives.get_mut(&id) else { return false }; match what {
        What::Open { conn, port, from } => { let conn = *conn; let Some(p) = l.ports.iter().filter(|p| p.public == *port && p.open).nth(conn as usize % l.ports.iter().filter(|p| p.public == *port && p.open).count().max(1)).cloned() else { return false }; let (w, from) = (l.world, *from); let s = match sys::dial(&p.private, |me| w.peers[me as usize].put(from)) { Ok(s) => Arc::new(s), Err(_) => { if h.front == id { hang_up(&mut h, conn); } return false } }; l.links.insert(conn, Link { to: s.clone(), since: vec![], over: false }); drop(h); std::thread::spawn(move || go_out(id, conn, s)); true }
        What::Data { conn, bytes } => { let Some(k) = l.links.get_mut(conn) else { return false }; k.since.clear(); let to = k.to.clone(); drop(h); (&*to).write_all(bytes).is_ok() }
        What::End { conn } => { let Some(k) = l.links.get(conn) else { return false }; let _ = k.to.shutdown(Shutdown::Write); true }
        What::Typed { bytes } => { let Some(i) = l.stdin.clone() else { return false }; drop(h); (&*i).write_all(bytes).is_ok() }
        What::Done => { l.stdin = None; true }
    }
}
fn hang_up(h: &mut Hub, conn: u64) { if let Some(c) = h.conns.get(&conn) { let _ = c.to.shutdown(Shutdown::Write); if c.over { h.conns.remove(&conn); } } }
/// What a life says to somebody. Only the one in front is heard.
fn go_out(id: u32, conn: u64, s: Arc<TcpStream>) { let mut b = vec![0u8; 1 << 16]; loop {
    let n = (&*s).read(&mut b).unwrap_or(0); let mut h = hub(); let front = h.front == id; let Some(l) = h.lives.get_mut(&id) else { return }; let Some(k) = l.links.get_mut(&conn) else { return };
    if n == 0 { k.over = true; if front { hang_up(&mut h, conn); } return; } if !front { k.since.extend_from_slice(&b[..n]); continue; } let Some(c) = h.conns.get_mut(&conn) else { continue }; c.told = true; let to = c.to.clone(); let w = h.writing.clone(); w.fetch_add(1, SeqCst); drop(h); let _ = (&*to).write_all(&b[..n]); w.fetch_sub(1, SeqCst); } }

/// Lets a life go on until everything in it waits for something from outside, or for a time after `until`. Its clock skips the waiting.
fn settle(id: u32, until: i64, stop: &dyn Fn() -> bool) -> Result<(), String> {
    let (world, pid) = { let h = hub(); let Some(l) = h.lives.get(&id) else { return Err("it is gone".into()) }; (l.world, l.pid) }; let mut late: Option<Instant> = None; loop {
        if stop() { return Err(String::new()); } { let h = hub(); if let Some(c) = h.lives.get(&id).and_then(|l| l.ended) { return Err(format!("it ended with {c}")); } }
        if !sys::quiet(pid) { std::thread::sleep(Duration::from_micros(50)); continue; }
        let lag = world.lag.load(SeqCst); let now = sys::now() - lag; let waits: Vec<i64> = world.waits.iter().map(|w| w.load(SeqCst)).filter(|w| *w != 0).collect();
        // Whoever has waited long enough gets the time to notice. Somebody who was stopped while waiting never will.
        if waits.iter().any(|w| *w <= now) { let t = *late.get_or_insert_with(Instant::now); if t.elapsed() < Duration::from_millis(20) { std::thread::sleep(Duration::from_micros(100)); continue; } } else { late = None; }
        let next = waits.iter().copied().filter(|w| *w > now).min().unwrap_or(i64::MAX); let to = next.min(until); if to > now { world.lag.store((sys::now() - to).max(0), SeqCst); } if next > until { return Ok(()); }
    }
}
/// Starts the new version and lets it live through everything. If it gets to where the old one is, it takes its place.
fn again(stop: &dyn Fn() -> bool) -> Result<String, String> {
    let t = Instant::now(); let id = begin(true).map_err(|e| e.to_string())?; let fail = |e: String| { let mut h = hub(); if let Some(l) = h.lives.remove(&id) { sys::kill_all(l.pid); let said = String::from_utf8_lossy(&l.said).trim().to_string(); sys::forget(l.world); let _ = std::fs::remove_dir_all(l.dir); if !e.is_empty() && !said.is_empty() { return format!("{e}\n{said}"); } } e };
    let mut i = 0; let mut ready = Duration::ZERO; loop {
        let next = { let h = hub(); h.log.get(i).map(|e| (e.at, e.what.clone())) }; let Some((at, what)) = next else { settle(id, sys::now(), stop).map_err(fail)?; if take_over(id, i) { break; } continue }; settle(id, at, stop).map_err(fail)?;
        if let What::Open { port, .. } = &what { let from = Instant::now(); while !hub().lives.get(&id).is_some_and(|l| l.ports.iter().any(|p| p.public == *port && p.open)) { if from.elapsed() > Duration::from_secs(10) { return Err(fail(format!("nobody is at port {port} any more"))); } settle(id, at, stop).map_err(fail)?; std::thread::sleep(Duration::from_millis(1)); } } if i == 0 { ready = t.elapsed(); }
        give(id, &what); i += 1;
    }
    Ok(format!("{:.0} ms: {:.0} ms to start, {:.0} ms for {i} things that came in", t.elapsed().as_secs_f64() * 1e3, ready.as_secs_f64() * 1e3, (t.elapsed() - ready).as_secs_f64() * 1e3))
}
/// The moment between two moments: nothing comes in or goes out, both lives wait, and from now on the new one is the program.
fn take_over(id: u32, i: usize) -> bool {
    let from = Instant::now(); let mut h = hub(); loop { if h.log.len() > i { return false; } let old = h.lives.get(&h.front).filter(|l| l.ended.is_none()).map(|l| l.pid); if from.elapsed() > Duration::from_secs(5) || h.writing.load(SeqCst) == 0 && old.is_none_or(sys::quiet) && h.lives.get(&id).is_some_and(|l| sys::quiet(l.pid)) { break; } let w = me().news.wait_timeout(h, Duration::from_micros(200)).unwrap_or_else(|e| e.into_inner()); h = w.0; }
    let was = h.front; let old = h.lives.remove(&was); h.front = id; let h_ = &mut *h; let new = h_.lives.get_mut(&id).unwrap(); let mut over = vec![];
    // Whoever still waits for an answer gets it from the new one. Whoever has one already does not get a second.
    for (c, k) in &mut new.links { if let Some(x) = h_.conns.get_mut(c) { if !x.told && !k.since.is_empty() { let _ = (&*x.to).write_all(&k.since); x.told = true; } k.since = vec![]; if k.over { over.push(*c); } } }
    new.world.again.store(0, SeqCst); new.world.lag.store(0, SeqCst); new.said = vec![]; let ports: HashSet<u16> = new.ports.iter().filter(|p| p.open).map(|p| p.public).collect(); for c in over { hang_up(&mut h, c); } for p in ports { open(&mut h, p); } drop(h);
    if let Some(l) = old { if l.ended.is_none() { sys::kill_all(l.pid); } sys::forget(l.world); let _ = std::fs::remove_dir_all(l.dir); } true
}

/// What a file or a directory was like: how long and since when, or what is in it.
#[derive(PartialEq, Clone)] enum Stamp { File(u64, std::time::SystemTime), Dir(BTreeSet<std::ffi::OsString>) }
fn stamp(p: &Path) -> Option<Stamp> { let m = std::fs::metadata(p).ok()?; Some(if m.is_dir() { Stamp::Dir(std::fs::read_dir(p).ok()?.flatten().map(|e| e.file_name()).collect()) } else { Stamp::File(m.len(), m.modified().unwrap_or(std::time::UNIX_EPOCH)) }) }
/// The files that the program was made from, as far as it is known by now, and the ones that it writes itself: those say nothing about it.
#[derive(Default)] struct Watch { read: HashMap<u32, usize>, own: HashSet<PathBuf>, seen: HashMap<PathBuf, Option<Stamp>> }
impl Watch {
    fn learn(&mut self) { let l: Vec<(u32, PathBuf)> = hub().lives.values().map(|l| (l.id, l.dir.join("files"))).collect(); self.read.retain(|k, _| l.iter().any(|x| x.0 == *k)); for (id, f) in l { let at = self.read.entry(id).or_insert(0); let Ok(b) = std::fs::read(&f) else { continue }; let Some(end) = b.iter().rposition(|c| *c == b'\n').filter(|e| *e >= *at) else { continue };
        for l in b[*at..end].split(|c| *c == b'\n').filter(|l| l.len() > 1) { let p = PathBuf::from(unsafe { std::ffi::OsStr::from_encoded_bytes_unchecked(&l[1..]) }); if l[0] == b'w' { self.seen.remove(&p); self.own.insert(p); } else if !self.own.contains(&p) && !p.starts_with(&me().dir) && !self.seen.contains_key(&p) { let s = stamp(&p); self.seen.insert(p, s); } } *at = end + 1; } }
    /// What somebody else changed since the last time.
    fn changed(&mut self) -> Vec<PathBuf> { self.learn(); let mut l = vec![]; for (p, s) in &mut self.seen { let n = stamp(p); if n == *s || n.is_none() { continue; } match (&*s, &n) { (Some(Stamp::Dir(a)), Some(Stamp::Dir(b))) => l.extend(a.symmetric_difference(b).map(|n| p.join(n)).filter(|q| !self.own.contains(q))), _ => l.push(p.clone()) } *s = n; } if me().verbose && !l.is_empty() { say(&format!("changed: {l:?}")); } l }
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect(); if args.is_empty() { eprintln!("midair <program> [arguments]    runs a program, and updates it while it runs whenever its files change"); std::process::exit(2); }
    let own = std::env::current_exe().ok().and_then(|p| p.parent().map(|p| p.to_path_buf())).unwrap_or_default(); let outside = std::env::var_os("MIDAIR_OUTSIDE").map_or(own.join(if cfg!(target_os = "macos") { "libmidair_outside.dylib" } else { "libmidair_outside.so" }), PathBuf::from); let seed = sys::secret(); let dir = std::env::temp_dir().join(format!("midair-{}-{:02x}{:02x}{:02x}{:02x}", std::process::id(), seed[28], seed[29], seed[30], seed[31]));
    { use std::os::unix::fs::DirBuilderExt; std::fs::DirBuilder::new().mode(0o700).create(&dir).expect("a directory for midair"); } let l = std::os::unix::net::UnixListener::bind(dir.join("hub")).expect("a socket for midair"); let mut key = seed; key[28..].copy_from_slice(&seed[..4]);
    ME.set(Midair { hub: Mutex::new(Hub::default()), news: Condvar::new(), args, dir, outside, seed: key, began: sys::now(), verbose: std::env::var_os("MIDAIR_VERBOSE").is_some() }).ok(); std::thread::spawn(move || for s in l.incoming().flatten() { std::thread::spawn(move || answer(s)); });
    sys::signals(|s| { if sys::ends(s) { STOP.store(1, SeqCst); } let h = hub(); if let Some(l) = h.lives.get(&h.front) { if l.ended.is_none() { sys::signal_to(l.pid, s); return; } } drop(h); if sys::ends(s) { finish(128 + s); } });
    if let Err(e) = begin(false) { say(&format!("{}: {e}", me().args[0])); let _ = std::fs::remove_dir_all(&me().dir); std::process::exit(127); }
    std::thread::spawn(|| { let mut b = vec![0u8; 1 << 16]; let mut i = std::io::stdin(); loop { let n = i.read(&mut b).unwrap_or(0); let what = if n == 0 { What::Done } else { What::Typed { bytes: b[..n].into() } }; let mut h = hub(); note(&mut h, what.clone()); let f = h.front; drop(h); give(f, &what); if n == 0 { return; } } });
    let mut w = Watch::default(); loop {
        std::thread::sleep(Duration::from_millis(20)); let mut l = w.changed(); if l.is_empty() { continue; }
        // More of it may still be on its way.
        loop { std::thread::sleep(Duration::from_millis(20)); let m = w.changed(); if m.is_empty() { break; } l.extend(m); }
        loop {
            let mut n: Vec<String> = l.iter().filter_map(|p| Some(p.file_name()?.to_string_lossy().into_owned())).collect(); n.sort(); n.dedup(); let k = n.len(); let what = if k > 3 { format!("{} and {} more", n[..2].join(", "), k - 2) } else { n.join(", ") };
            let look = std::cell::RefCell::new((&mut w, vec![], Instant::now())); let r = again(&|| { let mut s = look.borrow_mut(); if s.1.is_empty() && s.2.elapsed() > Duration::from_millis(50) { let m = s.0.changed(); s.1.extend(m); s.2 = Instant::now(); } !s.1.is_empty() });
            let more = look.into_inner().1; match r { Ok(s) => say(&format!("{what}: updated in {s}")), Err(_) if !more.is_empty() => {} Err(e) => say(&format!("{what}: the program goes on as it was. The new version did not work: {e}")) }
            // What changed meanwhile makes another version.
            if more.is_empty() { break; } l.extend(more);
        }
    }
}
