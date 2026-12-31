//! Runs any program, in any language, and lets it take on new versions of itself without losing anything.
//!
//! Midair stands between the program and whoever talks to it, and keeps what came in. When one of the files that the program was made from
//! changes, the program is started once more, out of sight, and lives through all of it again: the same input in the same order, by the
//! same clock, with chance falling the same way. So it ends up as if the new version had been running all along. Then it takes the place of
//! the old one, between one moment and the next, and whoever is connected stays connected. Nothing in here knows any language.
#[cfg(target_os = "linux")] mod raw;
#[cfg(target_os = "linux")] mod ears;
#[cfg(unix)] mod bells;
#[cfg(windows)] mod bells { pub fn due(_: u32) -> bool { false } pub fn gone(_: u32) {} pub fn jumped(_: u32) {} pub fn in_front(_: u32) {} }
mod journal;
mod names;
#[cfg(unix)] mod sys;
#[cfg(windows)] #[path = "win.rs"] mod sys;
use names::{Names, Piece, Turn};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::io::{Read, Write};
use std::net::{Shutdown, SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio}; use sys::Child;
use std::sync::atomic::{AtomicI64, AtomicU32, AtomicU64, Ordering::*};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::time::{Duration, Instant};

include!("../../outside/src/world.rs"); include!("../../outside/src/room.rs");

/// Something that came from outside, and when. Often it comes because of something that the program said: whoever got an answer asks the next
/// thing. So it also says who got an answer since the event before, and when the last piece of it went out.
struct Event { at: i64, what: What, heard: Vec<u64>, until: i64 }
#[derive(Clone)] enum What { Open { conn: u64, port: u16, from: Peer }, Data { conn: u64, bytes: Arc<[u8]> }, End { conn: u64 }, Typed { bytes: Arc<[u8]> }, Done, /** A signal, and whether all of the program got it, as from a terminal, or only its first process. */ Signal { s: i32, all: bool } }

/// One run of the program, from its start on.
struct Life { id: u32, dir: PathBuf, world: sys::Shared, pid: u32, stdin: Option<Arc<std::process::ChildStdin>>, ended: Option<i32>, /** What it asked for, what it has, whether somebody listens there. */ ports: Vec<Port>, whos: HashMap<u64, u64>, /** Where the files are that it wrote out of sight, and whether it really wrote them. */ apart: HashMap<PathBuf, (PathBuf, bool)>, auto: usize, links: HashMap<u64, Link>, /** How many calls it made to each place, how many events it got, and whether anybody came to it yet. */ calls: HashMap<String, usize>, taken: HashSet<u64>, asked: BTreeSet<String>, at: usize, met: bool, said: Vec<u8>, /** What it has printed and nobody has heard yet. */ prints: [sys::Left; 2], /** The names that it made up, what became of the old one's names, and what came in with other names than in the log. */ names: Names, turn: Turn, /** What in its calls the old one had called otherwise. */ called: Turn, /** Where it has its names from. */ origin: names::Origin, gave: HashMap<usize, Arc<[u8]>>, /** What it asked outside that nobody had ever asked, by where, and which answers it got out of turn. */ new: BTreeMap<String, usize>, lent: HashSet<(u64, usize)> }
#[derive(Clone)] struct Port { public: u16, private: SocketAddr, open: bool, /** Where the program itself wanted to be, and whether for the longer addresses alone. */ at: Peer, only: bool }
/// Where midair takes people in for the program: at a port there may be several, such as one for each kind of address. `on`: 1 lets people in, 2 is to end, 3 has ended.
struct Door { at: Peer, only: bool, ear: TcpListener, on: Arc<AtomicU32> }
impl Door {
    /// Whether everybody who would come to `p` comes here.
    fn covers(&self, p: &Peer, only: bool) -> bool { let any = |p: &Peer| p.addr == [0; 16]; self.at.family == p.family && (self.at.addr == p.addr && self.only == only || any(&self.at) && !any(p)) || self.at.family == 6 && any(&self.at) && !self.only && p.family == 4 }
    /// Whether the system would not have both.
    fn meets(&self, p: &Peer, only: bool) -> bool { self.at.family == p.family || !self.only && !only && (self.at.addr == [0; 16] || p.addr == [0; 16]) }
}
/// Takes a port at one address.
fn door(p: &Peer, only: bool) -> std::io::Result<Door> { let ear = sys::hold(&sys::addr(p), only)?; let mut at = *p; if at.port == 0 { at.port = ear.local_addr()?.port(); } Ok(Door { at, only, ear, on: Arc::new(AtomicU32::new(0)) }) }
/// A new version may want to be somewhere else at the same port, such as for this computer alone and not for everybody.
fn move_doors(h: &mut Hub, id: u32) { let Some(l) = h.lives.get(&id) else { return }; let mut ports: BTreeMap<u16, Vec<(Peer, bool)>> = BTreeMap::new(); for p in l.ports.iter().filter(|p| p.at.port != 0) { ports.entry(p.public).or_default().push((p.at, p.only)); } for (port, want) in ports { let Some(d) = h.doors.get_mut(&port) else { continue };
    let (stay, old): (Vec<Door>, Vec<Door>) = std::mem::take(d).into_iter().partition(|d| want.contains(&(d.at, d.only))); *d = stay; if old.is_empty() { continue; }
    // Whoever lets people in at the old place is woken, to see that this is over.
    for o in &old { let mut at = sys::addr(&o.at); if at.ip().is_unspecified() { at.set_ip(if at.is_ipv4() { std::net::Ipv4Addr::LOCALHOST.into() } else { std::net::Ipv6Addr::LOCALHOST.into() }); } if o.on.swap(2, SeqCst) == 1 { let _ = TcpStream::connect_timeout(&at, Duration::from_millis(500)); let t = Instant::now(); while o.on.load(SeqCst) != 3 && t.elapsed() < Duration::from_millis(500) { std::thread::sleep(Duration::from_micros(100)); } } }
    let missing: Vec<(Peer, bool)> = want.into_iter().filter(|(p, o)| !d.iter().any(|d| d.covers(p, *o))).collect(); let was: Vec<(Peer, bool)> = old.iter().map(|d| (d.at, d.only)).collect(); drop(old); let mut new = vec![]; for (p, only) in missing { match door(&p, only) { Ok(n) => new.push(n), Err(e) => say(&format!("port {port} cannot be moved to {}: {e}", sys::addr(&p))) } }
    if new.is_empty() && d.is_empty() { new.extend(was.iter().filter_map(|(a, o)| door(a, *o).ok())); } d.extend(new); } }
/// A connection as one life has it: what it said since something last came in, and whether it has hung up.
struct Link { to: Arc<TcpStream>, since: Vec<u8>, over: bool, /** How many things came in from there. */ nth: u32, /** For a call to the outside: what became of it so far. */ call: Option<Replay> }
/// A connection as the one at the other end has it: what was handed over since something last came from there, what is on its way, and whether
/// somebody is bringing it now.
struct Conn { to: Arc<TcpStream>, told: Told, nth: u32, out: Vec<u8>, busy: bool, ends: bool, over: bool, /** If only one life has it so far, which is still out of sight. */ only: Option<u32> }

/// What somebody was told since something last came from there: the beginning of it, and of a long answer how much more it was, and its sum.
#[derive(Default)] struct Told { head: Vec<u8>, more: usize, sum: u128 }
impl Told {
    fn sum(from: u128, b: &[u8]) -> u128 { b.iter().fold(from, |s, c| (s ^ *c as u128).wrapping_mul(0x1000000000000000000013b)) }
    fn add(&mut self, b: &[u8]) { let (a, b) = b.split_at(b.len().min(LONG - self.head.len())); self.head.extend_from_slice(a); self.more += b.len(); self.sum = Told::sum(self.sum, b); }
    /// What comes after that in an answer that begins the same.
    fn rest<'a>(&self, b: &'a [u8]) -> Option<&'a [u8]> { let (a, b) = b.strip_prefix(&self.head[..])?.split_at_checked(self.more)?; (Told::sum(0, a) == self.sum).then_some(b) }
}

/// A call that the program made to the outside: where to, what came of it, and all that was said, in order.
#[derive(Default)] struct Call { to: String, failed: i32, said: Vec<Said>, /** If nobody is at the other end: whose it is, who hears only what others were told there. */ told: Option<u32>, /** Whether it was made before anything had come in, and after how many things. */ early: bool, at: usize, /** Whether this is only what an older version was told and the one in front never asked for. A later one may ask for it again. */ was: bool }
/// What the program said, or what it got: after how many events, and when.
#[derive(Clone)] enum Said { /** What was said, and after how many things had come in; what came back and when; that it was over. */ Out(Vec<u8>, usize), In(Arc<[u8]>, usize, i64), End(usize, i64) }
/// How far a life has come in a call that was made before. It hears what the old one heard, whenever it has said what the old one said.
struct Replay { /** The how manieth call to that place it is. */ nth: usize, at: usize, /** Whether it said something else, or the same in another order. */ other: bool, /** Whether it asked for what nobody ever asked. */ cut: bool, /** Whether it was told what somebody else was told, and who. */ lent: bool, whose: BTreeSet<u64>, /** What it asked and was told from what only older versions had asked. */ ghosts: Vec<Vec<u8>>, now: Vec<Said> }
/// What is remembered of an answer to compare it with another one.
const LONG: usize = 1 << 22;
#[derive(Default)] struct Hub { log: Vec<Event>, /** What names stood for whenever somebody asked, and from how many things that came in on. */ stood: HashMap<String, Vec<(usize, String)>>, size: usize, /** Who was told something since the last event, and when that was. */ heard: Vec<u64>, until: i64, lives: BTreeMap<u32, Life>, front: u32, conns: HashMap<u64, Conn>, calls: BTreeMap<u64, Call>, /** What a new version asks at its start: from the how manieth call to a place on it is really asked, and where the next try has to begin with that. */ fresh: HashMap<String, usize>, anew: Option<(String, usize)>, /** Calls that went on with the connection of another one, and those that nobody has any more. */ same: HashMap<u64, u64>, gone: HashSet<u64>, next: u64, doors: HashMap<u16, Vec<Door>>, auto: Vec<u16>, /** What the program wrote itself. */ own: HashSet<PathBuf>, /** What midair itself has just put somewhere. */ moved: Vec<PathBuf>, /** What files were like before the program wrote them for the first time; nothing if they were not there. */ before: HashMap<PathBuf, Before>, /** Names that came from outside, those that the one in front made up, and what it calls those that older ones had made up. */ given: HashSet<Box<[u8]>>, names: Names, turn: Turn, taken: names::Taken, /** Who wants to be told about files. */ #[cfg(target_os = "linux")] ears: HashMap<u64, ears::Ear> }

struct Before { kept: Option<PathBuf>, dir: bool, /** Whether it was made by a process that had already ended when somebody came for the first time: then it is as good as if it had always been there, and only making it once more has to work. */ old: bool, /** Which process wrote it. */ by: u32 }

struct Midair { hub: Mutex<Hub>, news: Condvar, args: Vec<String>, dir: PathBuf, outside: PathBuf, seed: [u8; 32], began: i64, verbose: bool, /** Whether two runs are to be compared: then who a process is does not depend on where it runs. */ same: bool }
/// Set once whoever runs midair wants the program to end.
static STOP: AtomicU32 = AtomicU32::new(0);
/// When the very first life began.
static FIRST: std::sync::OnceLock<i64> = std::sync::OnceLock::new();
static ME: std::sync::OnceLock<Midair> = std::sync::OnceLock::new();
fn me() -> &'static Midair { ME.get().unwrap() }
fn hub() -> MutexGuard<'static, Hub> { me().hub.lock().unwrap_or_else(|e| e.into_inner()) }
/// Whether anybody still reads it is no concern of the program.
fn say(s: &str) { let _ = writeln!(std::io::stderr(), "\x1b[2mmidair: {s}\x1b[0m"); }

/// Starts the program: the first time for all to see, and later out of sight.
fn begin(hidden: bool) -> std::io::Result<u32> {
    static N: AtomicU32 = AtomicU32::new(1); let m = me(); let id = N.fetch_add(1, SeqCst); let dir = m.dir.join(format!("{id:08}")); std::fs::create_dir(&dir)?; let old = { let h = hub(); h.lives.get(&h.front).filter(|_| hidden).map(|l| l.dir.clone()) }; let world = sys::world(&dir, old.as_deref())?; world.seed.put(m.seed); world.told.store(std::process::id(), SeqCst); world.over.store(sys::over(), SeqCst); world.salt.store(if std::env::var_os("MIDAIR_CHANCE").is_some() { 0 } else { id as u64 }, SeqCst); if hidden { world.lag.store(sys::now() - m.began, SeqCst); world.again.store(1, SeqCst); for p in hub().before.keys() { world.mark(&path_bytes(p)); } }
    let mut c = Command::new(&m.args[0]); c.args(&m.args[1..]).env("MIDAIR_LIFE", &dir).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()); let mut h = hub(); let mut child = sys::begin(&mut c, &m.outside, &dir)?; sys::guarded(child.id(), true);
    let (o, e, i) = (child.stdout.take().unwrap(), child.stderr.take().unwrap(), child.stdin.take().unwrap()); if !hidden { h.front = id; } journal::begin(id); let left = [sys::Left::new(&o), sys::Left::new(&e)]; h.lives.insert(id, Life { id, dir, world, pid: child.id(), stdin: Some(Arc::new(i)), ended: None, ports: vec![], whos: HashMap::new(), apart: HashMap::new(), auto: 0, links: HashMap::new(), calls: HashMap::new(), taken: HashSet::new(), asked: BTreeSet::new(), at: 0, met: !hidden, said: vec![], prints: left, names: Names::default(), turn: Turn::new(), called: Turn::new(), origin: names::Origin::default(), gave: HashMap::new(), new: BTreeMap::new(), lent: HashSet::new() }); drop(h);
    let a = std::thread::spawn(move || hear(id, o, false)); let b = std::thread::spawn(move || hear(id, e, true)); std::thread::spawn(move || watch_over(id, child, a, b)); Ok(id)
}
/// What a life prints. Only the one in front is heard; of the other ones, the last of it is kept in case something goes wrong.
/// Whoever has the hub and finds nothing left there knows that all of it was heard, and for whom.
fn hear(id: u32, mut from: impl Read + sys::Pipe, err: bool) { let mut b = vec![0u8; 1 << 16]; loop { let (r, mut h) = sys::hear_pipe(&mut from, &mut b); let Ok(n) = r else { break }; if n == 0 { break; } let front = h.front == id; if !front { if std::env::var_os("MIDAIR_HIDDEN").is_some() { let _ = write!(std::io::stderr(), "hidden: {}", String::from_utf8_lossy(&b[..n])); } if let Some(l) = h.lives.get_mut(&id) { l.said.extend_from_slice(&b[..n]); let k = l.said.len().saturating_sub(1 << 14); l.said.drain(..k); } continue; } drop(h); let r = if err { std::io::stderr().write_all(&b[..n]) } else { let mut o = std::io::stdout(); o.write_all(&b[..n]).and_then(|_| o.flush()) };
    // Nobody reads it any more. The program is to find that out just as it would without midair.
    if r.is_err() { if let Some(l) = hub().lives.get_mut(&id) { l.prints[err as usize] = sys::Left::gone(); } break; } } }
fn watch_over(id: u32, mut child: Child, a: std::thread::JoinHandle<()>, b: std::thread::JoinHandle<()>) {
    sys::ended(&child); sys::guarded(child.id(), false); let code = child.wait().map_or(1, sys::code); let pid = child.id();
    // Others that it started may live on, and still have something to say. Who wants the program to end means them too.
    let mut told = None; while !(a.is_finished() && b.is_finished()) { let s = STOP.load(SeqCst); if s != 0 { let at = *told.get_or_insert_with(|| { sys::signal_to(pid, s as i32); Instant::now() }); if at.elapsed() > Duration::from_secs(5) { break; } } std::thread::sleep(Duration::from_millis(3)); }
    let mut h = hub(); let front = h.front == id; let served = h.lives.get(&id).is_some_and(|l| !l.ports.is_empty()); if let Some(l) = h.lives.get_mut(&id) { l.ended = Some(code); } me().news.notify_all(); drop(h);
    if front { if code == 0 || !served || STOP.load(SeqCst) != 0 { finish(code); } say(&format!("the program ended with {code}. As soon as one of its files changes, it goes on from where it was")); }
}
fn finish(code: i32) -> ! { for t in LATE.lock().unwrap().drain(..) { say(&t); } let h = hub(); for l in h.lives.values() { if l.ended.is_none() { sys::kill_all(l.pid); } drop_files(l); } sys::clear(&me().dir); std::process::exit(code) }

use sys::path_bytes;
#[cfg(target_os = "linux")] fn life_dir(id: u32) -> PathBuf { me().dir.join(format!("{id:08}")) }
/// Answers what processes ask, over a socket next to their directories.
fn answer(s: sys::Voice) { let Some((line, extra)) = sys::hear(&s) else { return }; let mut w = line.splitn(3, ' '); let (Some(id), Some(pid), Some(what)) = (w.next().and_then(|x| x.parse().ok()), w.next().and_then(|x| x.parse().ok()), w.next()) else { return };
    #[cfg(target_os = "linux")] match (what, extra) {
        ("raw", Some(f)) => { let world = hub().lives.get(&id).map(|l| l.world.clone()); if let Some(w) = world { if w.main.load(SeqCst) == 0 && sys::parent(pid) == Some(std::process::id()) { w.main.store(pid, SeqCst); } raw::serve(id, w, f, None, &[]); let _ = (&s).write_all(b"0\n"); } return; }
        (x, Some(f)) if x == "own" || x.starts_with("own ") => { let lent: Vec<u64> = x[3..].split_whitespace().filter_map(|x| x.parse().ok()).collect(); let world = hub().lives.get(&id).map(|l| l.world.clone()); if let Some(w) = world { raw::serve(id, w, f, Some(pid), &lent); let _ = (&s).write_all(b"0\n"); } return; }
        (w, Some(f)) if w.starts_with("timer ") => { let world = hub().lives.get(&id).map(|l| l.world.clone()); let n: Vec<i64> = w[6..].split(' ').filter_map(|x| x.parse().ok()).collect(); if let (Some(w), &[by, first, every]) = (world, &n[..]) { let f = bells::What::File(f); let (a, b) = if first < 0 { bells::left(pid, &w, &f) } else { bells::set(id, pid, &w, f, first, every, by != 0) }; let _ = (&s).write_all(format!("{a} {b}\n").as_bytes()); } return; }
        (w, _) if w.starts_with("real ") => { let f = ears::real(&mut hub(), w[5..].parse().unwrap_or(0)); match f { Some(f) => sys::tell(&s, "1\n", std::os::fd::AsRawFd::as_raw_fd(&f)), None => { let _ = (&s).write_all(b"0\n"); } } return; }
        ("ear", Some(f)) => { let r = ears::open(id, f).is_some(); let _ = (&s).write_all(if r { b"1\n" } else { b"0\n" }); return; } _ => {}
    } #[cfg(not(target_os = "linux"))] let _ = extra;
    let a = asked(id, pid, what).unwrap_or_default(); loud(|| format!("{id}: {pid} asks: {what}: {a}")); let _ = (&s).write_all(format!("{a}\n").as_bytes()); }
fn asked(id: u32, pid: u32, line: &str) -> Option<String> { let w: Vec<&str> = line.split_whitespace().collect(); if w.is_empty() { return None; } let mut h = hub();
    match (w[0], &w[1..]) {
        #[cfg(unix)] ("alarm", [first, every]) => { let w = h.lives.get(&id)?.world.clone(); drop(h); let (first, every) = (first.parse().ok()?, every.parse().ok()?); if w.again.load(SeqCst) == 0 && first >= 0 { bells::off(pid); return None; } let (a, b) = if first < 0 { bells::left(pid, &w, &bells::What::Alarm) } else { bells::set(id, pid, &w, bells::What::Alarm, first, every, false) }; Some(format!("{a} {b}")) }
        ("who", [k]) => h.lives.get_mut(&id).map(|l| { let k = if me().same { 0 } else { k.parse().unwrap_or(0) }; let n = l.whos.entry(k).or_insert(0); *n += 1; mix(k, *n).to_string() }),
        ("bind", [f, a, port, private, only, both]) => { let mut addr = [0u8; 16]; for (i, b) in addr.iter_mut().enumerate() { *b = u8::from_str_radix(a.get(i * 2..i * 2 + 2).unwrap_or("0"), 16).unwrap_or(0); } let p = Peer { family: f.parse().unwrap_or(4), port: port.parse().unwrap_or(0), addr }; Some(bind(&mut h, id, p, private.parse().unwrap_or(0), *only == "1", *both != "0").to_string()) }
        ("listen", [p]) => { let p: u16 = p.parse().unwrap_or(0); let front = h.front == id; let mut public = None; if let Some(l) = h.lives.get_mut(&id) { for x in &mut l.ports { if x.private.port() == p { x.open = true; public = Some(x.public); } } } if let Some(p) = public.filter(|_| front) { open(&mut h, p); } me().news.notify_all(); Some("0".into()) }
        #[cfg(target_os = "linux")] ("room", _) => Some(raw::room_for()),
        #[cfg(target_os = "linux")] ("own", _) => { drop(h); return Some((std::fs::read_link(format!("/proc/{pid}/exe")).is_ok_and(|p| raw::own(&p)) as u8).to_string()); }
        #[cfg(target_os = "linux")] ("alone", _) => { drop(h); return Some((raw::alone(Path::new(line.splitn(2, ' ').nth(1).unwrap_or(""))) as u8).to_string()); }
        #[cfg(target_os = "macos")] ("led", _) => { use std::os::unix::ffi::OsStrExt; drop(h); return Some(sys::led(Path::new(line.splitn(2, ' ').nth(1).unwrap_or(""))).unwrap_or_default().iter().map(|w| String::from_utf8_lossy(w.as_bytes())).collect::<Vec<_>>().join("\u{1}")); }
        #[cfg(target_os = "linux")] ("hear", [ino, mask, ..]) => { let p = PathBuf::from(line.splitn(4, ' ').nth(3).unwrap_or("")); Some(ears::watch(&mut h, ino.parse().ok()?, mask.parse().ok()?, p).to_string()) }
        #[cfg(target_os = "linux")] ("polled", [ino]) => { ears::polled(&mut h, ino.parse().ok()?); Some("0".into()) }
        #[cfg(target_os = "linux")] ("told", _) => { ears::all(&mut h, id); Some("0".into()) }
        #[cfg(target_os = "linux")] ("unhear", [ino, n]) => Some(ears::unwatch(&mut h, ino.parse().ok()?, n.parse().ok()?).to_string()),
        // The one in front has really asked. Whoever lives through it again gets what was said at that time.
        ("named", [k]) => { let at = if h.front == id { None } else { h.lives.get(&id).map(|l| l.at) }; Some(at.and_then(|at| { let l = h.stood.get(*k)?; l.iter().rev().find(|x| x.0 <= at).or(l.first()).map(|x| x.1.clone()) }).unwrap_or("=".into())) }
        ("name", [k, v]) => { let front = h.front == id; let at = if front { h.log.len() } else { h.lives.get(&id)?.at }; let l = h.stood.entry(k.to_string()).or_default(); if l.is_empty() || front && l.last().is_some_and(|x| x.1 != *v) { l.push((at, v.to_string())); } Some(String::new()) }
        ("list", _) => Some(listed(&h, id, &sys::path(line.splitn(2, ' ').nth(1).unwrap_or("").into()))),
        ("loose", _) => { let d = h.lives.get(&id).map(|l| l.dir.clone()); drop(h); if let Some(d) = d { sys::mapped(line.splitn(2, ' ').nth(1).unwrap_or(""), &d); } Some(String::new()) }
        ("back", _) => { let p = sys::path(line.splitn(2, ' ').nth(1).unwrap_or("").into()); sys::loose(&p).or_else(|| back(&h, id, &p)) }.map(|p| p.to_string_lossy().into_owned()),
        ("mine", _) => { let p = sys::path(line.splitn(2, ' ').nth(1).unwrap_or("").into()); Some((h.own.contains(&p) || inside(&h, id, &p) && seen(&h, id, &p).is_some_and(|q| std::fs::symlink_metadata(q).is_ok())) as u8).map(|x| x.to_string()) }
        ("call", [wait, ..]) => { let to = line.splitn(3, ' ').nth(2).unwrap_or("").to_string(); let wait = *wait == "1"; drop(h); return Some(call(id, to, wait)); }
        ("file", [how, ..]) => { let p = sys::path(line.splitn(3, ' ').nth(2).unwrap_or("").into()); let r = place(&mut h, id, how, p, pid); #[cfg(target_os = "linux")] if !how.starts_with('r') && h.front != id { ears::moved(&mut h, id); } Some(r) }
        _ => None,
    }
}
/// Where a file is for this life of the program. The one in front has the real ones, and midair keeps what they were like before. The others have
/// their own, which begin as the real ones were back then. `how` is what becomes of it: r it is read, w written, d made as a directory, m moved
/// away, x removed as a directory.
fn place(h: &mut Hub, id: u32, how: &str, p: PathBuf, by: u32) -> String {
    if p.starts_with(&me().dir) { return "=".into(); } let how = how.as_bytes()[0]; if how != b'r' { h.own.insert(p.clone()); }
    if h.front == id { if how != b'r' && !h.before.contains_key(&p) && !matches!(origin(h, &p), Origin::Nowhere) { let m = std::fs::symlink_metadata(&p).ok(); let is_dir = m.as_ref().is_some_and(|m| m.is_dir()); if is_dir && !matches!(how, b'm' | b'x') { return "=".into(); } let kept = m.and_then(|_| { let k = spare("before"); copy_all(&p, &k).ok().map(|_| k) }); for l in h.lives.values().filter(|l| l.id != id) { l.world.mark(&path_bytes(&p)); } h.before.insert(p, Before { kept, dir: how == b'd', old: false, by }); } return "=".into(); }
    let Some(l) = h.lives.get_mut(&id) else { return "=".into() }; let text = |p: &Path| p.to_string_lossy().into_owned();
    if let Some(a) = l.apart.get_mut(&p) { if how != b'r' { a.1 = true; } else if let (false, Some(n), Some(t)) = (a.0.as_os_str().is_empty(), p.to_str(), a.0.to_str()) { l.world.give_room(n.as_bytes(), t.as_bytes()); } return if a.0.as_os_str().is_empty() { "=".into() } else { text(&a.0) }; }
    let now = seen(h, id, &p); if how == b'r' { match &now { None => return text(&me().dir.join("nowhere/x")), Some(n) if *n == p => return "=".into(), Some(n) if n.is_dir() || inside(h, id, &p) => { if inside(h, id, &p) { room(h, id, &p); } return text(n) }, _ => {} } }
    if inside(h, id, &p) { room(h, id, &p); return now.map_or("=".into(), |n| text(&n)); } let up = p.parent().unwrap_or(Path::new("/")).to_path_buf(); if !seen(h, id, &up).is_some_and(|u| u.is_dir()) { return text(&me().dir.join("nowhere/x")); }
    let is_dir = now.as_ref().is_some_and(|n| n.is_dir()); if how == b'd' { if h.before.get(&p).is_some_and(|b| b.old && b.kept.is_none()) && is_dir { h.lives.get_mut(&id).unwrap().apart.insert(p, (PathBuf::new(), false)); return "!".into(); } if now.is_some() { return "=".into(); } }
    if is_dir && how == b'w' { return now.map_or("=".into(), |n| if n == p { "=".into() } else { text(&n) }); } if is_dir && how == b'x' && now.as_ref().and_then(|n| std::fs::read_dir(n).ok()).is_some_and(|mut d| d.next().is_some()) { return "=".into(); }
    let to = aside(&p, id); if let Some(n) = &now { let _ = copy_all(n, &to); /* That midair made it is nothing to be told about. */ #[cfg(target_os = "linux")] ears::all(h, id); if is_dir { let under: Vec<PathBuf> = h.lives[&id].apart.keys().filter(|k| k.starts_with(&p)).cloned().collect(); let l = h.lives.get_mut(&id).unwrap(); for k in under { let (a, _) = l.apart.remove(&k).unwrap(); if let Some(k) = k.to_str() { l.world.end_room(k.as_bytes()); } if a.as_os_str().is_empty() { continue; } let t = to.join(k.strip_prefix(&p).unwrap()); remove_all(&t); if a.exists() { let _ = move_all(&a, &t); } } } }
    let l = h.lives.get_mut(&id).unwrap(); l.world.mark(&path_bytes(&p)); l.apart.insert(p, (to.clone(), how != b'r')); text(&to)
}
fn spare(n: &str) -> PathBuf { static N: AtomicU32 = AtomicU32::new(0); me().dir.join(format!("{n}-{}", N.fetch_add(1, SeqCst))) }
/// A free name for something that is to take the place of another file later: where moving it there is a single step.
fn aside(p: &Path, id: u32) -> PathBuf { let to = spare(&format!(".{}.midair-{id}", p.file_name().map_or("file".into(), |n| n.to_string_lossy()))); let at = p.ancestors().skip(1).find(|a| a.is_dir()).unwrap_or(Path::new("/")); if sys::same_disk(at, &me().dir) { return to; }
    let mut l = ELSEWHERE.lock().unwrap(); if let Some(d) = l.iter().find(|d| sys::same_disk(at, d)) { return d.join(to.file_name().unwrap()); }
    // As far up as midair may write, where hardly anybody looks. It is gone when midair is.
    let n = format!(".{}", me().dir.file_name().unwrap().to_string_lossy()); let mut up: Vec<&Path> = at.ancestors().take_while(|a| sys::same_disk(a, at)).collect(); up.reverse(); for a in up { let d = a.join(&n); if std::fs::create_dir(&d).is_ok() { if let Ok(mut f) = std::fs::OpenOptions::new().append(true).create(true).open(me().dir.join("elsewhere")) { let _ = f.write_all(&[&path_bytes(&d)[..], b"\n"].concat()); } l.push(d.clone()); return d.join(to.file_name().unwrap()); } } at.join(to.file_name().unwrap())
}
static ELSEWHERE: Mutex<Vec<PathBuf>> = Mutex::new(vec![]);
/// Where midair has what belongs to lives that are out of sight.
fn shadows() -> Vec<PathBuf> { std::iter::once(me().dir.clone()).chain(ELSEWHERE.lock().unwrap().iter().cloned()).collect() }
/// What was there before the program did anything to it.
enum Origin { Real, Nowhere, Kept(PathBuf) }
fn origin(h: &Hub, p: &Path) -> Origin { for a in p.ancestors() { if let Some(b) = h.before.get(a) { if b.old { continue; } return match &b.kept { None => Origin::Nowhere, Some(k) => Origin::Kept(if a == p { k.clone() } else { k.join(p.strip_prefix(a).unwrap()) }) }; } } Origin::Real }
/// Whether something lies in a directory that a life made for itself.
fn inside(h: &Hub, id: u32, p: &Path) -> bool { h.lives.get(&id).is_some_and(|l| !l.apart.is_empty() && p.ancestors().skip(1).any(|a| l.apart.contains_key(a) && !l.apart[a].0.as_os_str().is_empty())) }
/// Where a file is for a life right now, if it is there at all.
fn room(h: &Hub, id: u32, p: &Path) { if let Some(l) = h.lives.get(&id) { if let Some((n, t)) = p.ancestors().skip(1).find_map(|a| l.apart.get(a).filter(|x| !x.0.as_os_str().is_empty()).map(|x| (a, &x.0))) { if let (Some(n), Some(t)) = (n.to_str(), t.to_str()) { l.world.give_room(n.as_bytes(), t.as_bytes()); } } } }
fn seen(h: &Hub, id: u32, p: &Path) -> Option<PathBuf> { if let Some(l) = h.lives.get(&id) { if !l.apart.is_empty() { for a in p.ancestors() { if let Some((t, _)) = l.apart.get(a).filter(|x| !x.0.as_os_str().is_empty()) { let t = if a == p { t.clone() } else { t.join(p.strip_prefix(a).unwrap()) }; return if a != p || std::fs::symlink_metadata(&t).is_ok() { Some(t) } else { None }; } } } } let q = match origin(h, p) { Origin::Real => p.to_path_buf(), Origin::Nowhere => return None, Origin::Kept(k) => k }; std::fs::symlink_metadata(&q).ok().map(|_| q) }
/// What a life sees differently from what lies in a directory: names that are not to be shown, and names that are, with what they are.
fn listed(h: &Hub, id: u32, d: &Path) -> String { if h.front == id || inside(h, id, &d.join("x")) { return String::new(); } let l = &h.lives[&id]; let mut names: BTreeSet<&PathBuf> = h.before.keys().filter(|p| p.parent() == Some(d)).collect(); names.extend(l.apart.keys().filter(|p| p.parent() == Some(d))); names.into_iter().filter_map(|p| { let n = p.file_name()?.to_str()?; Some(format!("{}{n}", match seen(h, id, p).and_then(|q| std::fs::symlink_metadata(q).ok()) { None => '-', Some(m) if m.is_dir() => 'd', Some(m) if m.is_symlink() => 'l', _ => 'f' })) }).collect::<Vec<_>>().join("/") }
/// The name that something goes by which midair has put elsewhere.
fn back(h: &Hub, id: u32, q: &Path) -> Option<PathBuf> { let l = h.lives.get(&id)?; for a in q.ancestors() { let p = l.apart.iter().find(|(_, x)| x.0 == a).map(|x| x.0).or_else(|| h.before.iter().find(|(_, b)| b.kept.as_deref() == Some(a)).map(|x| x.0)); if let Some(p) = p { return Some(if a == q { p.clone() } else { p.join(q.strip_prefix(a).unwrap()) }); } } None }
fn copy_all(a: &Path, b: &Path) -> std::io::Result<()> { let m = std::fs::symlink_metadata(a)?; if m.is_symlink() { sys::link(&std::fs::read_link(a)?, b) } else if m.is_dir() { std::fs::create_dir(b)?; for e in std::fs::read_dir(a)?.flatten() { let _ = copy_all(&e.path(), &b.join(e.file_name())); } std::fs::set_permissions(b, m.permissions()) } else if m.is_file() { std::fs::copy(a, b).map(|_| ()) } else { Err(std::io::ErrorKind::Unsupported.into()) } }
fn remove_all(p: &Path) { if std::fs::symlink_metadata(p).is_ok_and(|m| m.is_dir()) { let _ = std::fs::remove_dir_all(p); } else { let _ = std::fs::remove_file(p); } }
fn move_all(a: &Path, b: &Path) -> std::io::Result<()> { std::fs::rename(a, b).or_else(|_| copy_all(a, b).map(|_| remove_all(a))) }
/// Of what the old one had in a directory, only what it did not write itself goes on to be there.
fn carry_over(h: &Hub, old: &Path, new: &Path, name: &Path) { for e in std::fs::read_dir(old).into_iter().flatten().flatten() { let (o, n, p) = (e.path(), new.join(e.file_name()), name.join(e.file_name())); if o.is_dir() && !o.is_symlink() { if n.is_dir() { carry_over(h, &o, &n, &p); } else if !h.own.contains(&p) { let _ = move_all(&o, &n); } } else if !h.own.contains(&p) && std::fs::symlink_metadata(&n).is_err() { let _ = move_all(&o, &n); } } }
/// What the new one has takes the place of what the old one had: what it wrote, what it left as it was before the program started, and what it never
/// made. Things that only the old one wrote are not thrown away: they go to where whoever runs the program can still find them.
fn settle_files(h: &mut Hub, id: u32) {
    /* What it wrote in directories of its own it only wrote down. */ for l in std::fs::read(h.lives[&id].dir.join("files")).unwrap_or_default().split(|c| *c == b'\n').filter(|l| l.len() > 1 && l[0] == b'w') { h.own.insert(sys::path(unsafe { std::ffi::OsStr::from_encoded_bytes_unchecked(&l[1..]) }.into())); }
    let l = &h.lives[&id]; let mut all: Vec<_> = l.apart.iter().map(|(p, a)| (p.clone(), a.clone())).collect(); all.sort(); let (world, by) = (l.world.clone(), l.pid);
    let mut lost: Vec<PathBuf> = h.before.iter().filter(|(p, b)| !b.old && !p.ancestors().any(|a| l.apart.contains_key(a))).map(|(p, _)| p.clone()).collect(); lost.sort();
    h.moved = lost.iter().cloned().chain(all.iter().map(|x| x.0.clone())).collect(); for p in lost { let now = std::fs::symlink_metadata(&p).ok(); let kept = h.before[&p].kept.clone(); let same = match (&now, &kept) { (None, None) => true, (Some(_), Some(k)) => alike_files(&p, k), _ => false }; if same { continue; }
        if now.as_ref().is_some_and(|m| m.is_dir()) && kept.is_none() { let empty = |d: &Path| std::fs::read_dir(d).is_ok_and(|mut d| d.next().is_none()); if empty(&p) { let _ = std::fs::remove_dir(&p); continue; } } if now.is_some() { left(&p); } if let Some(k) = kept { if let Some(d) = p.parent() { let _ = std::fs::create_dir_all(d); } let _ = copy_all(&k, &p); } }
    for (p, (a, wrote)) in all { if a.as_os_str().is_empty() { continue; } if !wrote { remove_all(&a); continue; } let was = std::fs::symlink_metadata(&p).ok();
        if !h.before.contains_key(&p) && !matches!(origin(h, &p), Origin::Nowhere) { let kept = was.as_ref().and_then(|_| { let k = spare("before"); copy_all(&p, &k).ok().map(|_| k) }); h.before.insert(p.clone(), Before { kept, dir: a.is_dir(), old: false, by }); }
        let here = std::fs::symlink_metadata(&a).is_ok(); if was.as_ref().is_some_and(|m| m.is_dir()) { let old = aside(&p, id); let _ = std::fs::rename(&p, &old); if here { let _ = move_all(&a, &p); } if p.is_dir() { carry_over(h, &old, &p, &p); } remove_all(&old); } else if here { if let Some(d) = p.parent() { let _ = std::fs::create_dir_all(d); } let _ = move_all(&a, &p); } else { remove_all(&p); } }
    h.lives.get_mut(&id).unwrap().apart.clear(); world.kept.store(0, SeqCst);
}
fn alike_files(a: &Path, b: &Path) -> bool { let (Ok(m), Ok(n)) = (std::fs::symlink_metadata(a), std::fs::symlink_metadata(b)) else { return false }; if m.is_file() && n.is_file() { return m.len() == n.len() && std::fs::read(a).ok() == std::fs::read(b).ok(); } if m.is_dir() && n.is_dir() { let names = |d: &Path| -> BTreeSet<_> { std::fs::read_dir(d).into_iter().flatten().flatten().map(|e| e.file_name()).collect() }; let l = names(a); return l == names(b) && l.iter().all(|x| alike_files(&a.join(x), &b.join(x))); } m.is_symlink() && n.is_symlink() && std::fs::read_link(a).ok() == std::fs::read_link(b).ok() }
/// Puts something aside that the program does not have any more, and says where.
fn left(p: &Path) { let d = std::env::temp_dir().join(format!("midair-left-{}", std::process::id())); if std::fs::create_dir_all(&d).is_err() { return; } let n = p.file_name().map_or("file".into(), |n| n.to_string_lossy().into_owned()); let to = (0..).map(|i| d.join(if i == 0 { n.clone() } else { format!("{n}.{i}") })).find(|t| std::fs::symlink_metadata(t).is_err()).unwrap(); if move_all(p, &to).is_ok() { say(&format!("only the old version had {}. It is now {}", p.display(), to.display())); } }
fn drop_files(l: &Life) { for (a, _) in l.apart.values() { if !a.as_os_str().is_empty() { remove_all(a); } } }
/// The program calls somebody outside. Midair makes the call for it and writes down what is said. A life that is out of sight does not reach
/// anybody: what the program said once must not be said twice. It gets to hear what came of the same call back then.
fn call(id: u32, to: String, wait: bool) -> String {
    let mut h = hub(); let front = h.front == id; let Some(l) = h.lives.get_mut(&id) else { return sys::REFUSED.to_string() }; let nth = l.calls.entry(to.clone()).or_insert(0); *nth += 1; let nth = *nth; let met = l.met;
    let at = if front { h.log.len() } else { h.lives[&id].at }; let early = if front { h.log.iter().all(|e| matches!(e.what, What::Done)) } else { !met };
    // What it asks at its start goes with what the old one asked at its start. What is new there is asked now, and is really asked: nobody has done it yet, such as
    // what a new version does to a database before it can use it. What it asks because of something that came in was asked back then.
    let anew = h.fresh.get(&to).is_some_and(|k| nth >= *k); let was = if front || early && anew { None } else { let taken = &h.lives[&id].taken; let free = || h.calls.iter().filter(|(c, k)| k.to == to && k.told.is_none() && !k.was && !taken.contains(c) && h.conns.get(c).is_none_or(|c| c.only.is_none())); /* One that it made only later has its answers only then. */ let w = free().find(|(_, k)| k.early == early && k.at <= at).or_else(|| free().find(|(_, k)| !early && !anew && k.at <= at)).map(|(c, k)| (*c, k.failed)); if let Some((c, _)) = w { h.lives.get_mut(&id).unwrap().taken.insert(c); } w };
    if let Some((_, e)) = was.filter(|w| w.1 != 0) { return e.to_string(); }
    // Who has asked something new had to be hung up on, and calls again. What others were told there it can be told as well.
    let known = h.calls.values().any(|k| k.to == to && k.told.is_none() && k.failed == 0); let mut was = was; if was.is_none() && !front && met { if !known { if let Some(l) = h.lives.get_mut(&id) { *l.new.entry(to).or_default() += 1; } return sys::REFUSED.to_string(); } h.next += 1; let c = h.next; h.calls.insert(c, Call { to: to.clone(), told: Some(id), ..Default::default() }); was = Some((c, 0)); }
    let (door, way) = match sys::door(&to, &me().dir) { Ok(d) => d, Err(e) => return e.raw_os_error().unwrap_or(sys::REFUSED).to_string() }; if let (Some(p), Ok(w)) = (sys::peer_of(&to), way.parse::<u16>()) { h.lives[&id].world.peers[w as usize].put(p); }
    if let Some((conn, _)) = was { drop(h); std::thread::spawn(move || if let Ok(s) = sys::come(door) { linked(id, conn, s, Some(Replay { nth, at: 0, other: false, cut: false, lent: false, whose: BTreeSet::new(), ghosts: vec![], now: vec![] })); }); return format!("0 {way}"); }
    h.next += 1; let conn = h.next; h.calls.insert(conn, Call { to: to.clone(), early, at, ..Default::default() }); if !front { if let Some(l) = h.lives.get_mut(&id) { l.asked.insert(to.clone()); } } drop(h);
    let (tell, told) = std::sync::mpsc::channel(); std::thread::spawn(move || { let r = sys::reach(&to); let e = r.as_ref().err().map(|e| e.raw_os_error().unwrap_or(sys::REFUSED)); let mut h = hub(); if let Some(e) = e { if let Some(c) = h.calls.get_mut(&conn) { c.failed = e; } }
        if let Ok(s) = &r { h.conns.insert(conn, Conn { to: s.clone(), told: Told::default(), nth: 0, out: vec![], busy: false, ends: false, over: false, only: (!front).then_some(id) }); } drop(h); let early = tell.send(e).is_ok(); if early && e.is_some() { return; }
        let Ok(a) = sys::come(door) else { return }; match r { Ok(s) => { linked(id, conn, a, None); come_in(conn, s); } Err(_) => sys::reset(&a) } });
    match if wait { told.recv().ok() } else { told.recv_timeout(Duration::from_millis(50)).ok() } { Some(Some(e)) => e.to_string(), _ => format!("0 {way}") }
}
fn linked(id: u32, conn: u64, s: Arc<TcpStream>, call: Option<Replay>) { if let Some(l) = hub().lives.get_mut(&id) { l.links.insert(conn, Link { to: s.clone(), since: vec![], over: false, nth: 0, call }); } std::thread::spawn(move || go_out(id, conn, s)); }
/// Whether a life that is out of sight is really connected with somebody outside there: only as long as nothing has come in for it.
fn asks(h: &Hub, id: u32, conn: u64) -> bool { h.conns.get(&conn).is_some_and(|c| c.only == Some(id)) && h.lives.get(&id).and_then(|l| l.links.get(&conn)).is_some_and(|k| k.call.is_none()) }
/// Whether somebody outside owes a life an answer to what it asked at its start.
fn owed(h: &mut Hub, id: u32) -> bool { let Some(l) = h.lives.get(&id) else { return false }; l.links.iter().any(|(c, k)| !k.over && asks(h, id, *c) && h.calls.get(c).is_some_and(|k| matches!(k.said.last(), Some(Said::Out(..))))) }
/// The start of a life is over. From now on it lives through what has been, and what it asks because of that was asked back then.
fn past(h: &mut Hub, id: u32) { let Hub { lives, conns, calls, .. } = h; let Some(l) = lives.get_mut(&id) else { return }; l.met = true; for (c, k) in &mut l.links { if k.call.is_none() && conns.get(c).is_some_and(|c| c.only == Some(id)) { if let Some(o) = calls.get(c) { k.call = Some(Replay { nth: 0, at: o.said.len(), other: false, cut: false, lent: false, whose: BTreeSet::new(), ghosts: vec![], now: o.said.clone() }); } } } }
/// Whether what a program says now is what it said back then, except for a detail, and how much of it is the same. Whoever makes up names makes up others, so
/// that alone does not make it something else; but among several the one with the same names is the right one.
fn same(a: &[u8], b: &[u8]) -> Option<usize> { let n = likeness(a, b); (n >= 500 || likeness(&names::plain(a), &names::plain(b)) >= 500).then_some(n + 1) }
/// How much of one text is in another, in thousandths: how it begins and ends, or which words are in it.
fn likeness(a: &[u8], b: &[u8]) -> usize {
    let n = a.len().min(b.len()); let from = a.iter().zip(b).take_while(|(x, y)| x == y).count(); let to = a.iter().rev().zip(b.iter().rev()).take(n - from).take_while(|(x, y)| x == y).count(); let ends = (from + to) * 1000 / a.len().max(b.len()).max(1);
    fn words(b: &[u8]) -> impl Iterator<Item = &[u8]> { b.split(|c| !c.is_ascii_alphanumeric()).filter(|w| !w.is_empty()) } let (mut there, mut all, mut same) = (HashMap::<&[u8], usize>::new(), 0, 0); for w in words(a) { *there.entry(w).or_default() += 1; all += w.len(); } for w in words(b) { all += w.len(); if let Some(n) = there.get_mut(w).filter(|n| **n > 0) { *n -= 1; same += 2 * w.len(); } } ends.max(same * 1000 / all.max(1))
}
/// Lets a life hear what the old one heard by now in its calls, as far as it has said its part. If it got to hear something: when the old one
/// heard that. If not: when it will, if it is only a matter of time.
fn hear_calls(h: &mut Hub, id: u32, clock: i64, rest: bool) -> Result<i64, Option<i64>> {
    let f = h.front; let from = h.lives.get_mut(&f).map(|l| std::mem::take(&mut l.origin)).unwrap_or_default(); let r = hear_from(h, id, clock, rest, &from); if let Some(l) = h.lives.get_mut(&f) { l.origin = from; } r
}
fn hear_from(h: &mut Hub, id: u32, clock: i64, rest: bool, made: &names::Origin) -> Result<i64, Option<i64>> {
    let Hub { lives, calls, log, anew, .. } = h; let Some(l) = lives.get_mut(&id) else { return Err(None) }; let (mut any, mut next, at, met) = (None::<i64>, None::<i64>, l.at, l.met); let hear = |to: &TcpStream, b: &Arc<[u8]>, t: &Turn, o: &mut names::Origin| -> (bool, Arc<[u8]>) { let b = match names::called(b, t) { std::borrow::Cow::Owned(o) => o.into(), _ => b.clone() }; o.told(&b, at); ((&*to).write_all(&b).is_ok(), b) }; let start = if met { usize::MAX } else { log.iter().take_while(|e| matches!(e.what, What::Done)).count() };
    for (c, k) in &mut l.links { if k.call.is_none() { continue; } hear_out(id, *c, k); let (Some(r), Some(old)) = (&mut k.call, calls.get(c)) else { continue }; loop { match old.said.get(r.at) {
        _ if r.cut => break,
        Some(Said::In(b, i, t)) => { if *i > at { break; } if *t > clock { next = Some(next.map_or(*t, |n| n.min(*t))); break; } let (good, b) = hear(&k.to, b, &l.turn, &mut l.origin); r.cut |= !good; r.now.push(Said::In(b, (*i).max(at), *t)); r.at += 1; any = any.max(Some(*t)); }
        Some(Said::End(i, t)) => { if *i > at { break; } if *t > clock { next = Some(next.map_or(*t, |n| n.min(*t))); break; } let _ = k.to.shutdown(Shutdown::Write); r.now.push(Said::End(*i, *t)); r.at += 1; any = any.max(Some(*t)); }
        Some(Said::Out(b, i)) if (*i <= at || matches!(old.said.get(r.at + 1), Some(Said::In(_, i, _)) if *i <= at)) && names::called(&k.since, &l.called).starts_with(b) => { l.lent.insert((*c, r.at)); { let b: Vec<u8> = k.since.drain(..b.len()).collect(); l.origin.said(&b, at); r.now.push(Said::Out(b, at)); } r.at += 1; }
        // It says something else, or it has not said all of it yet.
        _ if k.since.is_empty() || !rest => break,
        o => { let since = names::called(&k.since, &l.called).into_owned(); /* In the names from then. */
            // What is said a little later leaves out what was said before it. What was asked before gets the answer from then. What differs in a detail is the same.
            if let Some(j) = later(&old.said[r.at.min(old.said.len())..], &since, at) { r.at += j; r.other = true; continue; }
            let (lent, here) = (answered(calls, &old.to, &since, at, start, &l.lent), o.and_then(|o| if let Said::Out(b, _) = o { same(&since, b) } else { None }).unwrap_or(0)); let detail = here > 0;
            if let Some((from, n)) = lent.filter(|(.., turn)| !detail || *turn).map(|x| (x.0, x.1)) { let from_ = &calls[&from].said; let Said::Out(b, _) = &from_[n] else { break }; if from != *c { loud(|| format!("{id}: call {c}, after {at}, at {} of {}, asks {:?} and hears what call {from} heard at {n}; there the old one {:?}", r.at, old.said.len(), String::from_utf8_lossy(&k.since[..k.since.len().min(200)]), o.map(|s| match s { Said::Out(b, i) => format!("asked {:?} after {i}", String::from_utf8_lossy(&b[..b.len().min(200)])), Said::In(_, i, t) => format!("was told something after {i} at {t}"), Said::End(i, _) => format!("was hung up on after {i}") }))); } let what; { let b: Vec<u8> = k.since.drain(..b.len()).collect(); l.origin.said(&b, at); what = b.clone(); r.now.push(Said::Out(b, at)); } for s in &from_[n + 1..] { let Said::In(b, i, t) = s else { break }; let (_, b) = hear(&k.to, b, &l.turn, &mut l.origin); r.now.push(Said::In(b, (*i).max(at), *t)); } if from == *c && n >= r.at { r.at = n + 1 + from_[n + 1..].iter().take_while(|s| matches!(s, Said::In(..))).count(); } l.lent.insert((from, n)); told_by(r, &mut l.lent, calls, *c, from, what, here > 0); any = any.max(Some(0)); continue; }
            // Somebody else asked more like this at about the same time, and nobody has got that answer yet.
            if met { if let Some((from, n)) = nearly(calls, &old.to, &since, at, &l.lent, if l.lent.contains(&(*c, r.at)) { 0 } else { here }) { if let Said::Out(b, i) = &calls[&from].said[n] { names::pair((b, made, *i), (&since, &l.origin), &mut l.turn, &mut l.called); } l.origin.said(&k.since, at); let what = std::mem::take(&mut k.since); r.now.push(Said::Out(what.clone(), at)); for s in &calls[&from].said[n + 1..] { let Said::In(b, i, t) = s else { break }; let (_, b) = hear(&k.to, b, &l.turn, &mut l.origin); r.now.push(Said::In(b, (*i).max(at), *t)); } if from == *c && n >= r.at { r.at = n + 1 + calls[&from].said[n + 1..].iter().take_while(|s| matches!(s, Said::In(..))).count(); } l.lent.insert((from, n)); told_by(r, &mut l.lent, calls, *c, from, what, here > 0); any = any.max(Some(0)); continue; } }
            if !met { *anew = Some((old.to.clone(), r.nth)); return Err(None); }
            loud(|| format!("{id}: call {c} ({}), after {at}, asks {}: {:?} where the old one {}", if old.told.is_some() { "new" } else { "old" }, if detail { "about the same" } else { "something new" }, String::from_utf8_lossy(&k.since[..k.since.len().min(1500)]), match o { Some(Said::Out(b, _)) => format!("asked {:?}", String::from_utf8_lossy(&b[..b.len().min(1500)])), Some(Said::In(_, i, _)) => format!("was told something after {i}"), Some(Said::End(i, _)) => format!("was hung up on after {i}"), None => "said nothing more".into() }));
            r.other = true; if detail { l.lent.insert((*c, r.at)); if let Some(Said::Out(b, i)) = o { names::pair((b, made, *i), (&since, &l.origin), &mut l.turn, &mut l.called); } l.origin.said(&k.since, at); r.now.push(Said::Out(std::mem::take(&mut k.since), at)); r.at += 1; } else { r.cut = true; sys::reset(&k.to); any = any.max(Some(0)); *l.new.entry(old.to.clone()).or_default() += 1; } }
    } } }
    any.ok_or(next)
}
/// After how many other things this is said, by the time that `at` things have come in.
fn later(l: &[Said], b: &[u8], at: usize) -> Option<usize> { for (i, s) in l.iter().enumerate() { match s { Said::Out(o, _) if b.starts_with(o) => return matches!(l.get(i + 1), Some(Said::In(_, i, _)) if *i <= at).then_some(i), Said::In(_, i, _) | Said::End(i, _) if *i > at => return None, _ => {} } } None }
/// Where somebody has asked the same in the same place and got an answer: best while the same number of things had come in, or else shortly before, or
/// else soon after. Also whether it was the first.
fn answered(calls: &BTreeMap<u64, Call>, to: &str, b: &[u8], at: usize, until: usize, lent: &HashSet<(u64, usize)>) -> Option<(u64, usize, bool)> {
    calls.iter().filter(|(_, k)| k.to == to && k.told.is_none()).flat_map(|(c, k)| k.said.windows(2).enumerate().filter_map(|(n, w)| match w { [Said::Out(o, i), Said::In(_, till, _)] if *till <= until && b.starts_with(o) => Some(((*i > at, i.abs_diff(at), usize::MAX - o.len(), lent.contains(&(*c, n))), (*c, n, *i == at))), _ => None })).min_by_key(|x| x.0).map(|x| x.1)
}
/// It was told what somebody else was told. If that was only ever asked by older versions, which put it in other words, it is still in the same call as the
/// one in front, who has asked about the same there: that is done with as well.
fn told_by(r: &mut Replay, lent: &mut HashSet<(u64, usize)>, calls: &BTreeMap<u64, Call>, c: u64, from: u64, what: Vec<u8>, here: bool) {
    r.other = true; let old = &calls[&c]; if from != c && calls[&from].was { if old.told.is_some() { r.lent = true; r.ghosts.push(what); return; } if here && lent.insert((c, r.at)) { r.at += 1 + old.said[r.at + 1..].iter().take_while(|s| matches!(s, Said::In(..))).count(); return; } }
    r.lent |= from != c || old.told.is_some(); r.whose.insert(from);
}
/// The same with the names that the new version uses.
fn anew(s: &Said, t: &Turn) -> Said { match s { Said::Out(b, i) => Said::Out(names::called(b, t).into_owned(), *i), Said::In(b, i, at) => Said::In(match names::called(b, t) { std::borrow::Cow::Owned(o) => o.into(), _ => b.clone() }, *i, *at), s => s.clone() } }
/// What the old one asked in a call and got an answer to, and the new one did not ask there.
fn unasked(k: &Call, now: &[Said], t: &Turn) -> Option<Call> {
    if k.told.is_some() { return None; } let asks: HashSet<&[u8]> = now.iter().filter_map(|s| if let Said::Out(b, _) = s { Some(&b[..]) } else { None }).collect(); let mut said = vec![]; let mut on = false;
    for (i, s) in k.said.iter().enumerate() { match s { Said::Out(b, _) => { on = matches!(k.said.get(i + 1), Some(Said::In(..))) && !asks.contains(&*names::called(b, t)); if on { said.push(s.clone()); } } Said::In(..) if on => said.push(s.clone()), _ => {} } }
    (!said.is_empty()).then(|| Call { to: k.to.clone(), said, was: true, at: k.at, ..Default::default() })
}
/// Where somebody has asked nearly the same after about as many things had come in, and got an answer that nobody else has been given yet: what is most
/// like it, if that is more like it than what is asked in the same place.
fn nearly(calls: &BTreeMap<u64, Call>, to: &str, b: &[u8], at: usize, lent: &HashSet<(u64, usize)>, here: usize) -> Option<(u64, usize)> {
    calls.iter().filter(|(_, k)| k.to == to && k.told.is_none()).flat_map(|(c, k)| k.said.windows(2).enumerate().filter_map(|(n, w)| match w { [Said::Out(o, i), Said::In(..)] if i.abs_diff(at) <= 8 && !lent.contains(&(*c, n)) => Some((same(b, o)?, std::cmp::Reverse(i.abs_diff(at)), (*c, n))), _ => None })).filter(|x| x.0 > here).max().map(|x| x.2)
}
/// A program wants a port. Midair takes it, if nobody else has it, and the program gets one of its own.
fn bind(h: &mut Hub, id: u32, mut p: Peer, private: u16, only: bool, both: bool) -> i32 {
    let near = SocketAddr::new(if p.family == 4 { std::net::Ipv4Addr::LOCALHOST.into() } else { std::net::Ipv6Addr::LOCALHOST.into() }, private);
    let Some(l) = h.lives.get_mut(&id) else { return sys::DENIED }; let any = p.port == 0; if any { p.port = h.auto.get(l.auto).copied().unwrap_or(0); l.auto += 1; }
    l.ports.retain(|x| x.public != p.port || p.port == 0 || !sys::free(&x.private)); if !both && l.ports.iter().any(|x| x.public == p.port && x.private.is_ipv4() == near.is_ipv4()) { return sys::IN_USE; }
    let wants = p; if !h.doors.get(&p.port).is_some_and(|d| d.iter().any(|d| d.covers(&p, only))) { let meets = h.doors.get(&p.port).is_some_and(|d| d.iter().any(|d| d.meets(&p, only))); match door(&p, only) { Ok(d) => { p.port = d.at.port; if any { h.auto.push(p.port); } h.doors.entry(p.port).or_default().push(d); } /* It has this port, but somewhere else, which counts from when it is in front. */ Err(_) if meets => {} Err(e) => return e.raw_os_error().unwrap_or(sys::DENIED) } }
    let l = h.lives.get_mut(&id).unwrap(); l.ports.push(Port { public: p.port, private: near, open: false, at: wants, only }); if let Some(i) = l.world.ports.iter().position(|x| { let v = x.load(SeqCst); v == 0 || !l.ports.iter().any(|q| q.private.port() as u64 == v >> 16) }) { l.world.homes[i].put(p); l.world.ports[i].store((private as u64) << 16 | p.port as u64, SeqCst); } 0
}
/// Where a life listens behind one of its ports. What is left of an earlier process of it does not count.
fn at_home(l: &Life, port: u16) -> Vec<Port> { l.ports.iter().filter(|p| p.public == port && p.open && sys::listens(&p.private)).cloned().collect() }
/// Begins to let people in at a port.
fn open(h: &mut Hub, port: u16) { for d in h.doors.get(&port).into_iter().flatten() { if d.on.compare_exchange(0, 1, SeqCst, SeqCst).is_err() { continue; } let (Ok(l), on) = (d.ear.try_clone(), d.on.clone()) else { continue }; std::thread::spawn(move || { while let Ok((s, a)) = l.accept() { if on.load(SeqCst) == 2 { break; } let _ = s.set_nodelay(true); let s = Arc::new(s); let mut h = hub(); /* While the program starts itself again, nobody is there. Whoever comes then has not been there, for any version. */ if h.lives.get(&h.front).is_none_or(|l| at_home(l, port).is_empty()) { drop(h); sys::reset(&s); continue; } h.next += 1; let conn = h.next; h.conns.insert(conn, Conn { to: s.clone(), told: Told::default(), nth: 0, out: vec![], busy: false, ends: false, over: false, only: None }); let what = What::Open { conn, port, from: sys::peer(&a) }; let front = h.front; journal::came(&what, &[]); note(&mut h, what.clone()); journal::give(front, &what, &[]); drop(h); give(front, &what, None); std::thread::spawn(move || come_in(conn, s)); } drop(l); on.store(3, SeqCst); }); } }

fn note(h: &mut Hub, what: What) { if !matches!(what, What::Done) && !h.log.iter().any(|e| !matches!(e.what, What::Done)) { if let Some(l) = h.lives.get(&h.front) { let l = sys::tree(l.pid); h.before.retain(|_, b| { let here = l.contains(&b.by); b.old |= !here; here || b.dir && b.kept.is_none() }); } } if let What::Data { bytes, .. } | What::Typed { bytes } = &what { h.size += bytes.len(); } let (heard, until) = (std::mem::take(&mut h.heard), h.until); read_names(h, &heard); if let What::Data { conn, bytes } = &what { h.names.came(bytes, &mut h.given); let (f, n) = (h.front, h.log.len()); if let Some(l) = h.lives.get_mut(&f) { l.origin.told(bytes, n); } if let Some(c) = h.conns.get_mut(conn) { c.nth += 1; } } h.log.push(Event { at: sys::now(), what, heard, until }); if let Some(l) = h.lives.get(&h.front) { l.world.turn.store(h.log.len() as u64, SeqCst); } me().news.notify_all(); }
/// Reads the names in what the one in front said since the last event.
fn read_names(h: &mut Hub, heard: &[u64]) { let Hub { conns, names, given, turn, taken, lives, front, log, .. } = h; for c in heard { if let Some(k) = conns.get(c) { if let Some(l) = lives.get_mut(front) { l.origin.said(&k.told.head, log.len()); } names.read(*c, k.nth, &k.told.head, given, |w| { /* Now it is a name of its own again. */ if !turn.is_empty() && !taken.other(w) { turn.remove(w); } }); } } }
/// The same for a life that is out of sight, and how it calls what the old one had named.
fn turn_names(h: &mut Hub, id: u32, heard: &[u64]) { let f = h.front; let from = h.lives.get_mut(&f).map(|l| std::mem::take(&mut l.origin)).unwrap_or_default(); let Hub { lives, names, given, .. } = h; if let Some(l) = lives.get_mut(&id) { for c in heard { if let Some(k) = l.links.get(c) { let b = &k.since[..k.since.len().min(LONG)]; l.origin.said(b, l.at); l.names.read(*c, k.nth, b, given, |_| {}); names.turn(&l.names, *c, k.nth, &mut l.turn, (&from, &l.origin)); } } } if let Some(l) = h.lives.get_mut(&f) { l.origin = from; } }
/// Everything that somebody sends goes into the log first, and then to the life in front.
fn come_in(conn: u64, s: Arc<TcpStream>) { let mut b = vec![0u8; 1 << 16]; let mut held = vec![]; loop { let n = (&*s).read(&mut b).unwrap_or(0); held.extend_from_slice(&b[..n]); if !held.is_empty() { if !came_in(conn, What::Data { conn, bytes: held[..].into() }, n > 0) { continue; } held.clear(); } if n == 0 { came_in(conn, What::End { conn }, false); return; } } }
/// Takes something in, unless more of it has to be there first.
fn came_in(conn: u64, mut what: What, more: bool) -> bool {
    let mut h = hub(); if h.gone.contains(&conn) { return true; } if h.calls.contains_key(&conn) { let only = h.conns.get(&conn).and_then(|c| c.only); let (i, now) = only.and_then(|l| h.lives.get(&l)).map_or((h.log.len(), sys::now()), |l| (l.at, /* Its own time counts, or else the next version would have to wait for this until long after. */ sys::now() - l.world.lag.load(SeqCst))); if only.is_none() && !h.taken.none() { if let What::Data { bytes, .. } = &mut what { let mut b = bytes.to_vec(); h.taken.inward(&mut b); *bytes = b.into(); } } let c = h.calls.get_mut(&conn).unwrap(); let n = if let What::Data { bytes, .. } = &what { c.said.push(Said::In(bytes.clone(), i, now)); let f = only.unwrap_or(h.front); if let Some(l) = h.lives.get_mut(&f) { l.origin.told(bytes, i); } bytes.len() } else { c.said.push(Said::End(i, now)); 0 }; h.size += n; if let Some(c) = h.conns.get_mut(&conn) { c.told = Told::default(); c.over |= matches!(what, What::End { .. }); } let to = only.unwrap_or(h.front); /* It hears that when its clock gets there. */ if only.is_some_and(|l| !asks(&h, l, conn)) { return true; } drop(h); give(to, &what, None); return true; }
    let mut as_is = None; if let What::Data { bytes, .. } = &mut what { if !h.turn.is_empty() {
        // A request says how long it is before it says what it is. To change a name in it, all of it has to be there.
        if more && bytes.len() < LONG && names::missing(bytes) > 0 && !bytes.windows(12).any(|w| w.eq_ignore_ascii_case(b"100-continue")) { return false; } if let Some((t, how)) = names::turned(bytes, &h.turn, &|_| vec![], true) { as_is = Some((What::Data { conn, bytes: std::mem::replace(bytes, t) }, how)); } } }
    if let What::Data { bytes, .. } = &what { h.taken.came(bytes); }
    // What the one in front has said by now belongs to what came before.
    hear_front(&mut h, conn); match &as_is { Some((w, how)) => journal::came(w, how), None => journal::came(&what, &[]) } note(&mut h, what.clone()); let front = h.front; journal::give(front, &what, &[]);
    if let Some(c) = h.conns.get_mut(&conn) { if matches!(what, What::End { .. }) { c.over = true; } else { c.told = Told::default(); } } drop(h); give(front, &what, None); true
}
/// What the one in front says, as it is said outside.
fn outward<'a>(h: &mut Hub, b: &'a [u8]) -> std::borrow::Cow<'a, [u8]> { if h.taken.none() { return b.into(); } let mut o = b.to_vec(); for (a, w) in h.taken.outward(&mut o) { h.turn.insert(a, w); } o.into() }
/// Everything that the one in front has said to somebody until this moment goes on its way.
fn hear_front(h: &mut Hub, conn: u64) { let id = h.front; let Some(k) = h.lives.get_mut(&id).and_then(|l| l.links.get_mut(&conn)) else { return }; hear_out(id, conn, k); let b = std::mem::take(&mut k.since); if b.is_empty() { return; } let o = outward(h, &b); if let Some(c) = h.conns.get_mut(&conn) { c.told.add(&b); c.out.extend_from_slice(&o); } if !h.heard.contains(&conn) { h.heard.push(conn); } h.until = sys::now(); bring(h, conn); }
/// Takes in something that comes from whoever runs the program, and not over a connection.
fn came_by_itself(mut h: MutexGuard<Hub>, what: What) { let f = h.front; journal::came(&what, &[]); note(&mut h, what.clone()); journal::give(f, &what, &[]); drop(h); give(f, &what, None); }
/// Gives one life something that came from outside. One that is out of sight may use other names in it: then `how` says what it was and what is changed.
fn loud(f: impl FnOnce() -> String) { let Some(how) = std::env::var_os("MIDAIR_LOUD") else { return }; let t = format!("{:.1} ms: {}", (sys::now() - FIRST.get().copied().unwrap_or(0)) as f64 / 1e6, f()); /* What only goes wrong when nothing holds it up is told at the end. */ if how == "late" { LATE.lock().unwrap().push(t); } else { say(&t); } }
static LATE: Mutex<Vec<String>> = Mutex::new(vec![]);
fn give(id: u32, what: &What, how: Option<(&What, &[Piece])>) -> bool {
    let mut h = hub(); let note = |h: &mut Hub| if let Some((w, how)) = how { if let (What::Data { conn, .. }, Some(l)) = (w, h.lives.get_mut(&id)) { if let Some(k) = l.links.get_mut(conn) { /* What it said to what came before is no answer to this. */ hear_out(id, *conn, k); } } journal::give(id, w, how); }; note(&mut h); let Some(l) = h.lives.get_mut(&id) else { return false }; match what {
        What::Open { conn, port, from } => { let conn = *conn; let mut there = at_home(l, *port); /* Whoever comes with one kind of address goes to where that kind is let in, if there is such a place. */ let short = from.family == 4 || from.addr[..12] == [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xff, 0xff]; if there.iter().any(|p| p.private.is_ipv4() == short) { there.retain(|p| p.private.is_ipv4() == short); } let Some(p) = there.get(conn as usize % there.len().max(1)).cloned() else { if h.front == id { hang_up(&mut h, conn); } return false }; let (w, from) = (l.world.clone(), *from); let s = match sys::dial(&p.private, |me| w.peers[me as usize].put(from)) { Ok(s) => { loud(|| format!("{id}: {conn} goes to {}, the {}th of {}", p.private, conn as usize % there.len(), there.len())); Arc::new(s) } Err(e) => { loud(|| format!("{id}: {conn} does not get to {} of {}: {e}", p.private, there.len())); if h.front == id { hang_up(&mut h, conn); } return false } }; l.links.insert(conn, Link { to: s.clone(), since: vec![], over: false, nth: 0, call: None }); drop(h); std::thread::spawn(move || go_out(id, conn, s)); true }
        What::Data { conn, bytes } => { loud(|| format!("{id}: {conn} is told {} bytes: {}", bytes.len(), String::from_utf8_lossy(&bytes[..bytes.len().min(20)]))); l.origin.told(bytes, l.at); let Some(k) = l.links.get_mut(conn) else { return false }; k.since.clear(); k.nth += 1; let to = k.to.clone(); drop(h); sys::hand(&to, bytes) }
        What::End { conn } => { let Some(k) = l.links.get(conn) else { return false }; let _ = k.to.shutdown(Shutdown::Write); true }
        What::Typed { bytes } => { let Some(i) = l.stdin.clone() else { return false }; drop(h); (&*i).write_all(bytes).is_ok() }
        What::Done => { l.stdin = None; true }
        What::Signal { s, all } => { if l.ended.is_none() { if *all { sys::signal_to(l.pid, *s); } else { sys::signal_one(l.pid, *s); } } true }
    }
}
fn hang_up(h: &mut Hub, conn: u64) { if let Some(c) = h.conns.get_mut(&conn) { c.ends = true; } bring(h, conn); }
/// Sends what is on its way to somebody, one after the other, without anybody else having to wait for it.
fn bring(h: &mut Hub, conn: u64) { let Some(c) = h.conns.get_mut(&conn) else { return }; if c.busy { return; } if c.out.is_empty() { if c.ends { let _ = c.to.shutdown(Shutdown::Write); if c.over { h.conns.remove(&conn); } } return; } c.busy = true; std::thread::spawn(move || { let mut h = hub(); loop { let Some(c) = h.conns.get_mut(&conn) else { return }; let b = std::mem::take(&mut c.out); if b.is_empty() { c.busy = false; bring(&mut h, conn); return; } let to = c.to.clone(); journal::told(conn, &b); drop(h); let _ = (&*to).write_all(&b); h = hub(); } }); }
/// What a life says to somebody. Only the one in front is heard. Whatever it says is taken from it while nothing else happens, so that at any
/// moment it is known who said what.
fn go_out(id: u32, conn: u64, s: Arc<TcpStream>) { let mut b = vec![0u8; 1 << 16]; loop {
    sys::wait_for(&s); let mut h = hub(); let conn = h.same.get(&conn).copied().unwrap_or(conn); let front = h.front == id || asks(&h, id, conn); if front && h.conns.get(&conn).is_some_and(|c| c.busy || !c.out.is_empty()) { drop(h); std::thread::sleep(Duration::from_micros(200)); continue; }
    let Some(k) = h.lives.get_mut(&id).and_then(|l| l.links.get_mut(&conn)) else { return }; let Some(n) = sys::take(&s, &mut b) else { continue }; if n == 0 { k.over = true; if front { hang_up(&mut h, conn); } return; } journal::said(id, conn, &b[..n]); if !front { k.since.extend_from_slice(&b[..n]); continue; }
    let Some(c) = h.conns.get_mut(&conn) else { continue }; c.told.add(&b[..n]); journal::told(conn, &b[..n]); c.busy = true; let to = c.to.clone(); let at = if h.front == id { h.log.len() } else { h.lives.get(&id).map_or(0, |l| l.at) }; if let Some(c) = h.calls.get_mut(&conn) { said(&mut c.said, &b[..n], at); if let Some(l) = h.lives.get_mut(&id) { l.origin.said(&b[..n], at); } } else { if !h.heard.contains(&conn) { h.heard.push(conn); } h.until = sys::now(); } let o = outward(&mut h, &b[..n]); drop(h); let _ = (&*to).write_all(&o); let mut h = hub(); if let Some(c) = h.conns.get_mut(&conn) { c.busy = false; } bring(&mut h, conn); } }
fn said(l: &mut Vec<Said>, b: &[u8], at: usize) { if let Some(Said::Out(o, _)) = l.last_mut() { o.extend_from_slice(b); } else { l.push(Said::Out(b.to_vec(), at)); } }
/// Everything that a life has said until this moment.
fn hear_out(id: u32, conn: u64, k: &mut Link) { let mut b = [0u8; 1 << 14]; while let Some(n) = if k.over { None } else { sys::take(&k.to, &mut b) } { if n == 0 { k.over = true; } journal::said(id, conn, &b[..n]); k.since.extend_from_slice(&b[..n]); if k.since.len() > 1 << 30 { break; } } }
fn drain(l: &mut Life) { let id = l.id; l.links.iter_mut().for_each(|(c, k)| hear_out(id, *c, k)); }

/// Whether something that a life was given has not reached it yet. To be asked before looking whether it is at rest: it may arrive in between.
fn on_the_way(h: &Hub, id: u32) -> bool { cfg!(windows) && h.lives.get(&id).is_some_and(|l| l.links.values().any(|k| !k.over && sys::underway(&k.to))) }
/// Lets a life go on until everything in it waits for something from outside, or for a time after `until`, or until it is at rest and `enough` says so.
/// Its clock skips the waiting.
fn settle(id: u32, until: i64, stop: &dyn Fn() -> bool, enough: &dyn Fn() -> bool, near: Option<(&mut sys::Hands, usize, &[u64])>) -> Result<(), String> { settle_by(id, until, true, stop, enough, near) }
/// The same, but unless `all` the clock goes on only as long as somebody waits for a time until then.
fn settle_by(id: u32, until: i64, all: bool, stop: &dyn Fn() -> bool, enough: &dyn Fn() -> bool, mut near: Option<(&mut sys::Hands, usize, &[u64])>) -> Result<(), String> {
    let (world, pid) = { let h = hub(); let Some(l) = h.lives.get(&id) else { return Err("it is gone".into()) }; (l.world.clone(), l.pid) }; let (mut late, mut ghost): (Option<Instant>, Option<Instant>) = (None, None); let mut said = Instant::now(); let mut from = Instant::now(); let mut loudly = from; loop {
        if said.elapsed() > Duration::from_secs(5) { said = Instant::now(); say(&format!("the new version is still catching up. Not at rest: {}", sys::busy(pid, &world))); }
        if stop() { return Err(String::new()); } { let h = hub(); if h.anew.is_some() { return Err(String::new()); } if let Some(c) = h.lives.get(&id).and_then(|l| l.ended) { return Err(format!("it ended with {c}")); } }
        sys::show_clock(&world); if bells::due(id) { from = Instant::now(); continue; } let coming = on_the_way(&hub(), id); let rest = sys::rest(pid, &world); let quiet = rest == Some(0); if loudly.elapsed() > Duration::from_millis(100) { loudly = Instant::now(); loud(|| format!("{id}: not on for a while: {rest:?}, on the way: {coming}, {}", sys::busy(pid, &world))); } if quiet && coming { sys::pause(Duration::from_micros(50)); continue; }
        // The next thing may come if the old one had not more time either, has not said more, and nobody is at work who has to do with it.
        let nearly = !quiet && sys::now() - world.lag.load(SeqCst) >= until && near.as_mut().is_some_and(|(k, i, heard)| { let mut h = hub(); let Hub { lives, names, .. } = &mut *h; lives.get_mut(&id).is_some_and(|l| heard.iter().all(|c| l.links.get_mut(c).is_none_or(|x| { hear_out(id, *c, x); x.over || x.since.len().min(LONG) >= names.long(*c, x.nth).max(1) }))) && { drop(h); sys::nearly(pid, &world, k, *i) } });
        // Whoever has asked somebody outside the same as back then gets the answer at once, whatever else is still going on, as long as nobody waits for a time before that.
        if !quiet && !nearly { let now = sys::now() - world.lag.load(SeqCst); let first = world.waits.iter().map(|w| w.end.load(SeqCst)).filter(|w| *w != 0).min().unwrap_or(until).min(until).max(now); let heard = { let mut h = hub(); if h.lives.get(&id).is_some_and(|l| l.links.values().any(|k| k.call.is_some())) { hear_calls(&mut h, id, first, false) } else { Err(None) } }; if let Ok(t) = heard { if t > now { world.lag.store((sys::now() - t).max(0), SeqCst); } from = Instant::now(); ghost = None; continue; } }
        if !quiet && !nearly { if rest.is_none_or(|n| n == 0) { ghost = None; } else if ghost.get_or_insert_with(Instant::now).elapsed() > Duration::from_secs(1) { world.asking.store(0, SeqCst); } /* Looking takes the program's time too, so the longer it takes the less often. */ sys::pause((from.elapsed() / 32).clamp(Duration::from_micros(50), Duration::from_millis(8))); continue; } ghost = None; #[cfg(target_os = "linux")] if ears::all(&mut hub(), id) { continue; } if enough() { return Ok(()); }
        let lag = world.lag.load(SeqCst); let now = sys::now() - lag; let mut waits: Vec<(usize, u32, i64)> = world.waits.iter().enumerate().map(|(i, w)| (i, w.nth.load(SeqCst), w.end.load(SeqCst))).filter(|w| w.2 != 0).collect();
        // Whoever has waited long enough gets the time to notice. Somebody who was stopped while waiting never will, and is not waited for a second time.
        static GONE: Mutex<BTreeSet<(u32, usize, u32)>> = Mutex::new(BTreeSet::new()); if waits.iter().any(|w| w.2 <= now) { let mut gone = GONE.lock().unwrap(); waits.retain(|w| w.2 > now || !gone.contains(&(id, w.0, w.1))); let over = |w: &&(usize, u32, i64)| w.2 <= now; if waits.iter().any(|w| w.2 <= now) { let t = *late.get_or_insert_with(Instant::now); if t.elapsed() < Duration::from_millis(200) { drop(gone); sys::pause(Duration::from_micros(100)); continue; } if me().verbose { say(&format!("did not notice that its time is over: {:?} of {}", waits.iter().filter(over).map(|w| (world.waits[w.0].who.load(SeqCst), (w.2 - now) / 1_000_000)).collect::<Vec<_>>(), sys::busy(pid, &world))); } gone.retain(|g| g.0 == id); gone.extend(waits.iter().filter(over).map(|w| (id, w.0, w.1))); } } late = None; let waits: Vec<i64> = waits.into_iter().map(|w| w.2).collect();
        let heard = hear_calls(&mut hub(), id, now, true); let Err(call) = heard else { continue }; let next = waits.iter().copied().chain(call).filter(|w| *w > now).min().unwrap_or(i64::MAX); if !all && next > until { return Ok(()); } let to = next.min(until); if to > now { loud(|| format!("{id}: the clock goes on by {} us, until {} us, at rest: {}", (to - now) / 1000, (until - now) / 1000, sys::busy(pid, &world))); let woken: Vec<(usize, u32)> = world.waits.iter().enumerate().filter(|(_, w)| { let e = w.end.load(SeqCst); e != 0 && e <= to }).map(|(i, w)| (i, w.nth.load(SeqCst))).collect(); world.lag.store((sys::now() - to).max(0), SeqCst); sys::show_clock(&world); bells::jumped(id); from = Instant::now();
            // Whoever is woken by this mostly has little to do and waits again. Looking at that alone is much cheaper than looking at everybody.
            while from.elapsed() < Duration::from_micros(200) && woken.iter().any(|(i, n)| { let w = &world.waits[*i]; w.end.load(SeqCst) == 0 || w.nth.load(SeqCst) == *n }) { std::hint::spin_loop(); } } if next > until { return Ok(()); }
    }
}
/// Starts the new version and lets it live through everything. If it gets to where the old one is, it takes its place.
fn again(stop: &dyn Fn() -> bool) -> Result<String, String> {
    hub().fresh.clear(); loop { hub().anew = None; let r = once_more(stop); /* Not while the hub is held: to know that, it may need it itself. */ let go = r.is_err() && !stop(); let mut h = hub(); let Some((to, n)) = h.anew.take().filter(|_| go) else { return r }; loud(|| format!("it asks {to} for something new at its start, in its {n}th call there"));
        // It begins again, and that is really asked. Each time that is so for more, so it comes to an end.
        if h.fresh.get(&to).is_some_and(|k| *k <= n) { return r; } h.fresh.insert(to, n); }
}
fn once_more(stop: &dyn Fn() -> bool) -> Result<String, String> {
    let took = |at: i64| Duration::from_nanos((at - FIRST.get().copied().unwrap_or(at)).clamp(0, 60_000_000_000) as u64);
    sys::naps(); let t = Instant::now(); let id = begin(true).map_err(|e| e.to_string())?; let fail = |e: String| { let mut h = hub(); let own: Vec<u64> = h.conns.iter().filter(|c| c.1.only == Some(id)).map(|c| *c.0).collect(); for c in own { if let Some(c) = h.conns.remove(&c) { let _ = c.to.shutdown(Shutdown::Both); } h.calls.remove(&c); } h.calls.retain(|_, k| k.told != Some(id)); #[cfg(target_os = "linux")] ears::gone(&mut h, id); bells::gone(id); if let Some(l) = h.lives.remove(&id) { sys::kill_all(l.pid); drop_files(&l); let said = String::from_utf8_lossy(&l.said).trim().to_string(); let _ = std::fs::remove_dir_all(l.dir); if !e.is_empty() && !said.is_empty() { return format!("{e}\n{said}"); } } e };
    let world = hub().lives[&id].world.clone(); let clock = || sys::now() - world.lag.load(SeqCst); let mut i = 0; let mut ready = Duration::ZERO; let (mut was, mut then) = (0, 0); let mut hands = sys::Hands::default(); let mut dumb = HashSet::new(); let no = || false; loop {
        let (next, heard, until) = { let h = hub(); match h.log.get(i) { Some(e) => (Some((e.at, e.what.clone())), e.heard.clone(), e.until), None => (None, h.heard.clone(), h.until) } }; let at = next.as_ref().map_or_else(sys::now, |n| n.0);
        // It gets as much time as the old one took to say what it said, and then whoever got an answer from the old one has to have one from it too.
        settle(id, at.max(if i > 0 && until > was { then + until - was } else { 0 }), stop, &no, Some((&mut hands, i, &heard))).map_err(fail)?; let from = clock();
        let none = || -> Vec<u64> { let mut h = hub(); let Some(l) = h.lives.get_mut(&id) else { return vec![] }; heard.iter().copied().filter(|c| l.links.get_mut(c).is_some_and(|k| { hear_out(id, *c, k); !k.over && k.since.is_empty() })).collect() };
        if !none().is_empty() { settle(id, from + 10_000_000_000, stop, &|| none().is_empty(), None).map_err(fail)?; }
        // It is at rest and says nothing: it may have to be woken yet, but only once for each.
        let asked = Instant::now(); loop { let l = none(); if l.iter().all(|c| dumb.contains(c)) { break; } if asked.elapsed() > Duration::from_millis(100) { if me().verbose { let h = hub(); let l0 = &h.lives[&id]; say(&format!("thing {i} of {}: no answer to {l:?}, given {:?}, at rest: {}", h.log.len(), h.log[..i].iter().map(|e| match &e.what { What::Data { conn, bytes } => format!("{conn}:{}", bytes.len()), What::Open { conn, .. } => format!("open {conn}"), _ => "-".into() }).collect::<Vec<_>>(), sys::busy(l0.pid, &l0.world))); } dumb.extend(l); break; } sys::pause(Duration::from_micros(200)); /* It may have got what came only now, and wait for a time since. */ let now = clock(); let first = world.waits.iter().map(|w| w.end.load(SeqCst)).filter(|w| *w > now && *w < from + 20_000_000_000).min(); settle(id, first.unwrap_or(now), stop, &|| none().is_empty(), None).map_err(fail)?; }
        // If it needed longer than the old one, its clock is ahead of what is to come. Whoever waits for less than what lay between the two things back then is woken between them all the same.
        if i > 0 && then > was { let due = (then + at - was).min(sys::now()); if due > clock() { settle_by(id, due, false, stop, &no, None).map_err(fail)?; } }
        turn_names(&mut hub(), id, &heard); let Some((at, what)) = next else { if take_over(id, i, &dumb) { break; } continue };
        if let What::Open { port, .. } = &what { let from = Instant::now(); while hub().lives.get(&id).is_none_or(|l| at_home(l, *port).is_empty()) { /* The first one may have needed long until somebody could come, so this one may, too. */ if from.elapsed() > Duration::from_secs(10) + took(at) { return Err(fail(format!("nobody is at port {port} any more"))); } settle(id, clock(), stop, &no, None).map_err(fail)?; std::thread::sleep(Duration::from_millis(1)); } } if ready.is_zero() && matches!(what, What::Open { .. }) { ready = t.elapsed(); }
        let mut other = None; if let What::Data { conn, bytes } = &what { let mut h = hub(); let more = |n: usize| { let mut o = vec![]; for e in &h.log[i + 1..] { if o.len() >= n { break; } if let What::Data { conn: c, bytes } = &e.what { if c == conn { o.extend_from_slice(bytes); } } } o }; if let Some((t, how)) = h.lives.get(&id).and_then(|l| names::turned(bytes, &l.turn, &more, false)) { other = Some((What::Data { conn: *conn, bytes: t.clone() }, how)); if let Some(l) = h.lives.get_mut(&id) { l.gave.insert(i, t); } } }
        if !matches!(what, What::Done) && hub().lives.get(&id).is_some_and(|l| !l.met) { /* Nothing comes in before it has the answers to what it asked at its start. */ let from = Instant::now(); while from.elapsed() < Duration::from_secs(10) && owed(&mut hub(), id) { sys::pause(Duration::from_micros(200)); settle(id, clock(), stop, &no, None).map_err(fail)?; } past(&mut hub(), id); }
        (was, then) = (at, clock()); if let Some(l) = hub().lives.get_mut(&id) { l.at = i + 1; l.world.turn.store(i as u64 + 1, SeqCst); } match &other { Some((w, how)) => give(id, w, Some((&what, how))), None => give(id, &what, Some((&what, &[]))) }; i += 1;
    }
    let new: Vec<String> = hub().lives.get_mut(&id).map_or(BTreeMap::new(), |l| std::mem::take(&mut l.new)).into_iter().map(|(to, n)| format!("\nIt asked {} for something that the old version never asked, {n} time{}. It got no answer to that: only from now on does it reach anybody there", name(&to), if n == 1 { "" } else { "s" })).collect();
    let asked = hub().lives.get_mut(&id).map_or(BTreeSet::new(), |l| std::mem::take(&mut l.asked)); let new: Vec<String> = asked.iter().map(|to| format!("\nAt its start it asked {} for something new, and that was really asked", name(to))).chain(new).collect();
    Ok(format!("{:.0} ms: {:.0} ms to start, {:.0} ms for {i} things that came in{}", t.elapsed().as_secs_f64() * 1e3, ready.as_secs_f64() * 1e3, (t.elapsed() - ready).as_secs_f64() * 1e3, new.concat()))
}
fn name(to: &str) -> String { sys::peer_of(to).map_or(to.to_string(), |p| sys::addr(&p).to_string()) }
/// Whoever asked something new at its start has made a call of its own for that, but everything since then the old one had asked in another call, and whoever is at
/// the other end of that one knows of all of it. So the new one goes on there, and does not have to call again.
fn carry_on(h: &mut Hub, id: u32) {
    let Hub { lives, conns, calls, same: moved, gone, .. } = h; let Some(l) = lives.get_mut(&id) else { return }; let all: Vec<(u64, u64)> = l.links.iter().filter_map(|(c, k)| k.call.as_ref().filter(|r| r.lent && !r.cut && !k.over && r.whose.len() == 1).and_then(|r| Some((*c, *r.whose.first()?)))).collect();
    for (c, f) in all {
        if f == c || l.links.contains_key(&f) || conns.get(&f).is_none_or(|x| x.over || x.ends || x.only.is_some()) { continue; } let Some(k) = calls.get(&f).filter(|k| !k.was && k.told.is_none() && !matches!(k.said.last(), None | Some(Said::Out(..) | Said::End(..)))) else { continue }; let Some(r) = l.links[&c].call.as_ref() else { continue };
        let first = (0..k.said.len()).find(|n| l.lent.contains(&(f, *n))).unwrap_or(0); let mut ghosts: Vec<&[u8]> = r.ghosts.iter().map(|g| &g[..]).collect(); let all = k.said.iter().enumerate().all(|(n, s)| match s { Said::Out(b, _) => !locks(b) && (l.lent.contains(&(f, n)) || r.now.iter().any(|s| matches!(s, Said::Out(o, _) if *names::called(o, &l.called) == b[..])) || n < first && r.now.iter().any(|s| matches!(s, Said::Out(o, _) if same(o, b).is_some())) || ghosts.iter().position(|g| same(g, b).is_some()).map(|i| ghosts.remove(i)).is_some()), _ => true }); if !all || !ghosts.is_empty() { continue; }
        let (n, mut link) = (k.said.len(), l.links.remove(&c).unwrap()); if let Some(r) = &mut link.call { r.at = n; r.lent = false; } l.links.insert(f, link); if let Some(x) = conns.remove(&c) { let _ = x.to.shutdown(Shutdown::Both); } calls.remove(&c); gone.insert(c); moved.insert(c, f);
    }
}
/// Whether this is the beginning of something that is locked with a key: it goes on only for whoever said exactly the same.
fn locks(b: &[u8]) -> bool { b.starts_with(&[0x16, 3]) || b.starts_with(b"SSH-") }
/// The moment between two moments: nothing comes in or goes out, both lives wait, and from now on the new one is the program.
fn take_over(id: u32, i: usize, dumb: &HashSet<u64>) -> bool {
    let from = Instant::now(); let mut loudly = from; let mut h = hub(); loop { if h.log.len() > i { return false; } let old = h.lives.get(&h.front).filter(|l| l.ended.is_none()).map(|l| (l.pid, l.world.clone())); let Some(new) = h.lives.get(&id) else { return true }; let heard = |l: &Life| l.prints.iter().all(|p| p.none()); let new = heard(new) && !on_the_way(&h, id) && sys::quiet(new.pid, &new.world); let new = new && h.lives.get(&h.front).is_none_or(heard); if new && (old.as_ref().is_none_or(|(p, w)| sys::quiet(*p, w)) || from.elapsed() > Duration::from_secs(5)) { break; } if loudly.elapsed() > Duration::from_millis(200) { loudly = Instant::now(); loud(|| format!("{id} waits to take over, itself at rest: {new}, and the one before: {:?}", old.as_ref().map(|(p, w)| sys::busy(*p, w)))); } if from.elapsed() > Duration::from_secs(5) { return false; } h = me().news.wait_timeout(h, Duration::from_micros(200)).unwrap_or_else(|e| e.into_inner()).0; }
    // Whoever has an answer from the old one must not get one to the same from the new one later on, and take it for the answer to the next thing.
    let was = h.front; let to: Vec<u64> = h.lives.get(&was).map_or(vec![], |l| l.links.keys().copied().collect()); for c in to { if !h.calls.contains_key(&c) { hear_front(&mut h, c); } }
    { let Hub { lives, conns, calls, heard, .. } = &mut *h; if let Some(new) = lives.get_mut(&id) { drain(new); let late: Vec<u64> = conns.iter().filter(|(c, x)| x.only.is_none() && !x.told.head.is_empty() && !dumb.contains(c) && !calls.contains_key(c) && new.links.get(c).is_some_and(|k| k.since.is_empty() && !k.over)).map(|(c, _)| *c).collect(); if !late.is_empty() { for c in late { if !heard.contains(&c) { heard.push(c); } } return false; } } }
    let heard = h.heard.clone(); turn_names(&mut h, id, &heard);
    let mut old = h.lives.remove(&was); if let Some(l) = &old { if l.ended.is_none() { sys::kill_all(l.pid); } } h.front = id; let h_: &mut Hub = &mut h; let new = h_.lives.get_mut(&id).unwrap(); let mut out = vec![];
    // What the old one said is said. What the new one says to the same goes on from there, if it says the same up to there. If it does not,
    // whoever has an answer keeps it, and whoever still waits for one gets the new one.
    if let Some(l) = &mut old { drain(l); for (c, k) in &mut l.links { let since = std::mem::take(&mut k.since); if let Some(x) = h_.conns.get_mut(c) { x.told.add(&since); { let mut o = since.clone(); for (a, w) in h_.taken.outward(&mut o) { h_.turn.insert(a, w); } x.out.extend_from_slice(&o); } if !since.is_empty() { if let Some(c) = h_.calls.get_mut(c) { said(&mut c.said, &since, i); } } } out.push(*c); } }
    drain(new); let had = old.as_mut().map(|l| std::mem::take(&mut l.origin)).unwrap_or_default(); h_.taken.turn(&had, &new.origin, &new.turn, &new.called); journal::turn(id); for (c, k) in new.links.iter_mut().filter(|k| k.1.call.is_none()) { let since = std::mem::take(&mut k.since); if let Some(x) = h_.conns.get_mut(c) { if x.only.is_some() { continue; } if let Some(rest) = x.told.rest(&since) { x.told.add(rest); let mut o = rest.to_vec(); for (a, w) in h_.taken.outward(&mut o) { new.turn.insert(a, w); } x.out.extend(o); } x.ends |= k.over; } out.push(*c); }
    // Whoever the new one did not let in is not in any more.
    for (c, x) in h_.conns.iter_mut() { if x.only.is_none() && !new.links.contains_key(c) && !h_.calls.contains_key(c) { x.ends = true; out.push(*c); } }
    carry_on(h_, id); let new = h_.lives.get_mut(&id).unwrap();
    // The calls that the old one is in go on with the new one, if it is at the same place in them. If not, it has to call again: what is locked with
    // a key goes on only for whoever said exactly the same.
    let mut kept = vec![]; h_.calls.retain(|c, k| { if k.was { return true; } let Some(l) = new.links.get_mut(c) else { if k.failed == 0 { kept.extend(unasked(k, &[], &new.turn)); } if k.failed == 0 && h_.conns.get(c).is_none_or(|x| x.only.is_none()) { if let Some(x) = h_.conns.remove(c) { let _ = x.to.shutdown(Shutdown::Both); } return false; } return true };
        let Some(mut r) = l.call.take() else { return true }; let locked = k.said.iter().any(|s| matches!(s, Said::Out(b, _) if locks(b))); let ends = k.said[r.at.min(k.said.len())..].iter().all(|s| matches!(s, Said::In(..) | Said::End(..))); let good = !r.cut && !r.lent && k.told.is_none() && !(locked && (r.other || !ends)); r.now.extend(k.said[r.at.min(k.said.len())..].iter().filter(|s| !matches!(s, Said::Out(..))).map(|s| anew(s, &new.turn)));
        if good { for s in &k.said[r.at.min(k.said.len())..] { if let Said::In(b, ..) = s { let _ = (&*l.to).write_all(&names::called(b, &new.turn)); } } /* If the old one was already done with it, or whoever is at the other end, nobody is there any more: the new one has to know that. */ if let Some(x) = h_.conns.get_mut(c).filter(|x| l.over || !x.over && !x.ends) { let rest = std::mem::take(&mut l.since); if !rest.is_empty() { said(&mut r.now, &rest, i); let mut rest = rest; for (a, w) in h_.taken.outward(&mut rest) { new.turn.insert(a, w); } x.out.extend(rest); } x.ends |= l.over; out.push(*c); } else { let _ = l.to.shutdown(Shutdown::Both); } }
        else { loud(|| format!("{id}: call {c} to {} has to be made again: cut {}, told by {:?}, nobody there {:?}, locked {locked}, something else {}", k.to, r.cut, r.whose, k.told, r.other)); sys::reset(&l.to); if let Some(x) = h_.conns.remove(c) { let _ = x.to.shutdown(Shutdown::Both); } } kept.extend(unasked(k, &r.now, &new.turn)); k.said = r.now; true }); h_.calls.retain(|_, k| k.told.is_none()); if !kept.is_empty() { let there: HashSet<(&str, &[u8], usize)> = h_.calls.values().flat_map(|k| k.said.windows(2).filter_map(move |w| match w { [Said::Out(b, _), Said::In(_, i, _)] => Some((&k.to[..], &b[..], *i)), _ => None })).collect(); let kept: Vec<Call> = kept.into_iter().filter(|k| !k.said.windows(2).all(|w| match w { [Said::Out(b, _), Said::In(_, i, _)] => there.contains(&(&k.to[..], &b[..], *i)), _ => true })).collect(); for k in kept { h_.next += 1; h_.calls.insert(h_.next, k); } } if !new.turn.is_empty() { for k in h_.calls.values_mut().filter(|k| k.was) { for s in &mut k.said { *s = anew(s, &new.turn); } } }
    loud(|| format!("{id} goes on with {}", new.links.iter().map(|(c, k)| format!("{c}{}{}{}", if k.over { " over" } else { "" }, if h_.calls.contains_key(c) { " a call" } else { "" }, h_.conns.get(c).map_or(" to nobody".into(), |x| format!(" to {}{}{}", x.to.peer_addr().map_or("?".into(), |a| a.to_string()), if x.ends { " ends" } else { "" }, if x.over { " over" } else { "" })))).collect::<Vec<_>>().join(", ")));
    for x in h_.conns.values_mut() { x.only = None; }
    // From now on everything is called what the new one calls it, also what is in the log.
    for (i, b) in new.gave.drain() { if let What::Data { bytes, .. } = &mut h_.log[i].what { *bytes = b; } } let t = std::mem::take(&mut new.turn); for v in h_.turn.values_mut() { if let Some(n) = t.get(v) { *v = n.clone(); } } for (k, v) in t { h_.turn.entry(k).or_insert(v); } h_.taken.mixed(&h_.turn); h_.names = std::mem::take(&mut new.names);
    #[cfg(target_os = "linux")] { ears::all(&mut h, id); ears::gone(&mut h, was); } settle_files(&mut h, id); #[cfg(target_os = "linux")] ears::settled(&mut h, id); let new = h.lives.get_mut(&id).unwrap(); new.world.again.store(0, SeqCst); new.world.lag.store(0, SeqCst); sys::own_clock(&new.world); bells::gone(was); bells::in_front(id); #[cfg(target_os = "linux")] raw::caught_up(&new.world); new.said = vec![]; let ports: Vec<u16> = new.ports.iter().filter(|p| p.open).map(|p| p.public).collect(); for c in out { bring(&mut h, c); } move_doors(&mut h, id); for p in ports { open(&mut h, p); } drop(h);
    if let Some(l) = old { let _ = std::fs::remove_dir_all(l.dir); } true
}

/// What a file or a directory was like: how long and since when, or what is in it.
#[derive(PartialEq, Clone)] enum Stamp { File(u64, std::time::SystemTime), Dir(BTreeSet<std::ffi::OsString>) }
/// What a file was like when the program opened it, if that was written down with its name.
fn was_like(l: &[u8]) -> (&[u8], Option<Stamp>) { let Some(i) = l.iter().rposition(|c| *c == b'\t') else { return (l, None) }; let w: Vec<u64> = std::str::from_utf8(&l[i + 1..]).unwrap_or("").split(' ').filter_map(|x| x.parse().ok()).collect(); if let [n, s, ns] = w[..] { (&l[..i], Some(Stamp::File(n, std::time::UNIX_EPOCH + Duration::new(s, ns as u32)))) } else { (l, None) } }
/// Whether this is what the same file was like some time before.
fn older(a: &Stamp, b: &Option<Stamp>) -> bool { matches!((a, b), (Stamp::File(_, t), Some(Stamp::File(_, u))) if t < u) }
fn stamp(p: &Path) -> Option<Stamp> { let m = std::fs::metadata(p).ok()?; Some(if m.is_dir() { Stamp::Dir(std::fs::read_dir(p).ok()?.flatten().map(|e| e.file_name()).collect()) } else { Stamp::File(m.len(), m.modified().unwrap_or(std::time::UNIX_EPOCH)) }) }
/// The files that the program was made from, as far as it is known by now, and the ones that it writes itself: those say nothing about it. What it
/// only looked at counts too, and what it looked for in vain: once that is there, the program would be another one.
/// Where everybody puts what they need for a while, what is there says nothing about a program, unless it is where the program itself is.
fn foreign(p: &Path) -> bool {
    let Some(d) = p.ancestors().filter(|a| sys::for_all(a)).last() else { return false }; let part = |q: &Path| q.strip_prefix(d).ok().and_then(|r| r.components().next().map(|c| c.as_os_str().to_owned()));
    static HOME: std::sync::OnceLock<Option<PathBuf>> = std::sync::OnceLock::new(); let home = HOME.get_or_init(|| std::env::current_dir().ok()); part(p).is_none_or(|x| home.as_deref().and_then(part) != Some(x))
}
#[derive(Default)] struct Watch { read: HashMap<u32, u64>, seen: HashMap<PathBuf, Option<Stamp>>, /** Which paths are to be looked at again when something happens in a directory. */ by: HashMap<PathBuf, HashSet<PathBuf>>, eyes: sys::Eyes, /** Where the system cannot tell. */ blind: HashSet<PathBuf>, /** What was another thing by the time it was heard of here. */ early: Vec<PathBuf>, /** What was only looked at so far, so that nobody has said yet what it was like then. */ guess: HashSet<PathBuf> }
impl Watch {
    fn learn(&mut self) {
        let mut h = hub(); let l: Vec<(u32, PathBuf)> = h.lives.values().map(|l| (l.id, l.dir.join("files"))).collect(); self.read.retain(|k, _| l.iter().any(|x| x.0 == *k)); let mut read = vec![]; let mut own = false;
        for (id, f) in l { let at = self.read.entry(id).or_insert(0); let Ok(mut f) = std::fs::File::open(&f) else { continue }; let size = f.metadata().map_or(0, |m| m.len()); if size <= *at { continue; } let mut b = vec![0u8; (size - *at) as usize]; let n = std::io::Seek::seek(&mut f, std::io::SeekFrom::Start(*at)).and_then(|_| f.read(&mut b)).unwrap_or(0); let Some(end) = b[..n].iter().rposition(|c| *c == b'\n') else { continue };
            for l in b[..end].split(|c| *c == b'\n').filter(|l| l.len() > 1) { let (l, like) = was_like(l); let p = sys::path(unsafe { std::ffi::OsStr::from_encoded_bytes_unchecked(&l[1..]) }.into()); if l[0] == b'w' { own |= h.own.insert(p); } else if l[0] == b'r' || !p.is_dir() { read.push((p, like)); } } *at += end as u64 + 1; }
        if own { self.seen.retain(|p, _| !h.own.contains(p)); } read.retain(|(p, _)| !h.own.contains(p) && !p.starts_with(&me().dir) && !(foreign(p) && p.is_dir())); drop(h); for (p, like) in read {
            // Somebody may have changed it after it was looked at, before anybody heard of that here. Who then opened it knows better what it was like.
            if let Some(s) = self.seen.get_mut(&p) { if let Some(like) = like { if self.guess.remove(&p) && older(&like, s) { *s = Some(like); self.early.push(p); } } continue; }
            if like.is_none() { self.guess.insert(p.clone()); } self.keep(&p); let s = stamp(&p); if like.is_some() && s != like { self.early.push(p.clone()); } self.seen.insert(p, like.or(s)); }
    }
    /// Has the system tell when something becomes of a path.
    fn keep(&mut self, p: &Path) { let d = if p.is_dir() { p } else { p.ancestors().skip(1).find(|a| a.is_dir()).unwrap_or(Path::new("/")) }; if let Some(l) = self.by.get_mut(d) { l.insert(p.to_path_buf()); } else if self.eyes.open(d) { self.by.insert(d.to_path_buf(), [p.to_path_buf()].into()); } else { self.blind.insert(p.to_path_buf()); } }
    /// What somebody else changed since the last time.
    fn changed(&mut self) -> Vec<PathBuf> {
        self.learn(); let moved = std::mem::take(&mut hub().moved); let mut look: HashSet<PathBuf> = self.blind.iter().cloned().collect(); look.extend(self.early.drain(..)); let news = self.eyes.news(); if news.is_none() { look.extend(self.seen.keys().cloned()); }
        for (d, name, gone) in news.into_iter().flatten() { let Some(l) = self.by.get(&d) else { continue }; let q = d.join(&name); let some: Vec<PathBuf> = if gone { self.by.remove(&d).unwrap().into_iter().collect() } else if l.contains(&q) && !q.is_dir() { let mut v = vec![q]; if l.contains(&d) { v.push(d.clone()); } v } else { l.iter().filter(|p| **p == d || p.starts_with(&q)).cloned().collect() };
            for p in some { if gone || !p.exists() || self.seen.get(&p).is_some_and(|s| s.is_none()) { if let Some(l) = self.by.get_mut(&d) { l.remove(&p); } self.keep(&p); } look.insert(p); } }
        if !moved.is_empty() { for (p, s) in &mut self.seen { if moved.iter().any(|m| p.starts_with(m)) { let n = stamp(p); if n.is_some() { *s = n; } } } }
        let mut l = vec![]; for p in look { let Some(s) = self.seen.get_mut(&p) else { continue }; let n = stamp(&p); if n == *s || n.is_none() { continue; } match (&*s, &n) { (Some(Stamp::Dir(a)), Some(Stamp::Dir(b))) => l.extend(a.symmetric_difference(b).filter(|n| !n.to_string_lossy().contains(".midair-")).map(|n| p.join(n)).filter(|q| !hub().own.contains(q))), _ if hub().own.contains(&p) => {} _ => l.push(p.clone()) } *s = n; } if me().verbose && !l.is_empty() { say(&format!("changed: {l:?}")); } l
    }
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect(); #[cfg(target_os = "linux")] if args.first().is_some_and(|a| a == "--raw") { raw::enter(); } #[cfg(windows)] if args.first().is_some_and(|a| a == "--into") { std::process::exit(sys::into(&args[1..])); } if args.is_empty() { eprintln!("midair <program> [arguments]    runs a program, and updates it while it runs whenever its files change"); std::process::exit(2); }
    let own = std::env::current_exe().ok().and_then(|p| p.parent().map(|p| p.to_path_buf())).unwrap_or_default(); let outside = std::env::var_os("MIDAIR_OUTSIDE").map_or(if cfg!(target_os = "macos") { Some(own.join("libmidair_door.dylib")).filter(|p| p.exists()).unwrap_or(own.join(sys::OUTSIDE)) } else { own.join(sys::OUTSIDE) }, PathBuf::from); let seed = sys::secret(); let dir = std::env::temp_dir().join(format!("midair-{}-{:02x}{:02x}{:02x}{:02x}", std::process::id(), seed[28], seed[29], seed[30], seed[31]));
    sys::private_dir(&dir).expect("a directory for midair"); let dir = if cfg!(windows) { sys::path(dir) } else { dir }; #[cfg(unix)] let _ = sys::link(&std::env::current_exe().unwrap_or_default(), &dir.join("midair")); sys::guard(&dir); let l = sys::Ear::new(&dir).expect("a socket for midair"); let mut key = seed; key[28..].copy_from_slice(&seed[..4]); if let Some(c) = std::env::var_os("MIDAIR_CHANCE") { /* The same chance every time, to compare two runs. */ key = [0; 32]; for (i, b) in c.as_encoded_bytes().iter().enumerate() { key[i % 32] = key[i % 32].wrapping_mul(31) ^ b; } }
    ME.set(Midair { hub: Mutex::new(Hub::default()), news: Condvar::new(), args, dir, outside, seed: key, began: sys::now(), verbose: std::env::var_os("MIDAIR_VERBOSE").is_some(), same: std::env::var_os("MIDAIR_CHANCE").is_some() }).ok(); std::thread::spawn(move || l.each(answer));
    sys::signals(|s, all| { if sys::ends(s) { STOP.store(s as u32, SeqCst); } let h = hub(); if h.lives.get(&h.front).is_some_and(|l| l.ended.is_none()) { came_by_itself(h, What::Signal { s, all }); return; } drop(h); if sys::ends(s) { finish(128 + s); } });
    FIRST.set(sys::now()).ok(); if let Err(e) = begin(false) { say(&format!("{}: {e}", me().args[0])); let _ = std::fs::remove_dir_all(&me().dir); std::process::exit(127); }
    std::thread::spawn(|| { let mut b = vec![0u8; 1 << 16]; let mut i = std::io::stdin(); loop { let n = i.read(&mut b).unwrap_or(0); let what = if n == 0 { What::Done } else { What::Typed { bytes: b[..n].into() } }; came_by_itself(hub(), what); if n == 0 { return; } } });
    let mut w = Watch::default(); loop {
        w.eyes.rest(Duration::from_millis(20)); let mut l = w.changed(); if l.is_empty() { continue; }
        // More of it may still be on its way.
        loop { std::thread::sleep(Duration::from_millis(20)); let m = w.changed(); if m.is_empty() { break; } l.extend(m); }
        let mut tries = 0; loop {
            tries += 1; let mut n: Vec<String> = l.iter().filter_map(|p| Some(p.file_name()?.to_string_lossy().into_owned())).collect(); n.sort(); n.dedup(); let k = n.len(); let what = if k > 3 { format!("{} and {} more", n[..2].join(", "), k - 2) } else { n.join(", ") };
            let look = std::cell::RefCell::new((&mut w, vec![], Instant::now())); let r = again(&|| { let mut s = look.borrow_mut(); /* Files that never come to rest must not keep it from ever getting there. */ if tries < 4 && s.1.is_empty() && s.2.elapsed() > Duration::from_millis(50) { let m = s.0.changed(); s.1.extend(m); s.2 = Instant::now(); } !s.1.is_empty() });
            let mut more = look.into_inner().1; /* It may not have worked because only a part of the change was there. */ let from = Instant::now(); while r.is_err() && more.is_empty() && from.elapsed() < Duration::from_millis(500) { std::thread::sleep(Duration::from_millis(20)); more.extend(w.changed()); } match r { Ok(s) => { say(&format!("{what}: updated in {s}")); if std::env::var_os("MIDAIR_HIDDEN").is_some() { let h = hub(); if let Some(l) = h.lives.get(&h.front) { say(&format!("chance:\n  {}", l.world.books().all())); } } } Err(_) if !more.is_empty() => {} Err(e) => say(&format!("{what}: the program goes on as it was. The new version did not work: {e}")) }
            // What changed meanwhile makes another version.
            if more.is_empty() { break; } l.extend(more);
        }
    }
}
