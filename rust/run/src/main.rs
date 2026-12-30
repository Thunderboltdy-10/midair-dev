//! Runs any program, in any language, and lets it take on new versions of itself without losing anything.
//!
//! Midair stands between the program and whoever talks to it, and keeps what came in. When one of the files that the program was made from
//! changes, the program is started once more, out of sight, and lives through all of it again: the same input in the same order, by the
//! same clock, with chance falling the same way. So it ends up as if the new version had been running all along. Then it takes the place of
//! the old one, between one moment and the next, and whoever is connected stays connected. Nothing in here knows any language.
#[cfg(target_os = "linux")] mod raw;
mod sys;
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::io::{Read, Write};
use std::net::{Shutdown, SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicI64, AtomicU32, AtomicU64, Ordering::*};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::time::{Duration, Instant};

include!("../../outside/src/world.rs");

/// Something that came from outside, and when. Often it comes because of something that the program said: whoever got an answer asks the next
/// thing. So it also says who got an answer since the event before, and when the last piece of it went out.
struct Event { at: i64, what: What, heard: Vec<u64>, until: i64 }
#[derive(Clone)] enum What { Open { conn: u64, port: u16, from: Peer }, Data { conn: u64, bytes: Arc<[u8]> }, End { conn: u64 }, Typed { bytes: Arc<[u8]> }, Done }

/// One run of the program, from its start on.
struct Life { id: u32, dir: PathBuf, world: &'static World, pid: u32, stdin: Option<Arc<std::process::ChildStdin>>, ended: Option<i32>, /** What it asked for, what it has, whether somebody listens there. */ ports: Vec<Port>, whos: HashMap<String, u64>, /** Where the files are that it wrote out of sight, and whether it really wrote them. */ apart: HashMap<PathBuf, (PathBuf, bool)>, auto: usize, links: HashMap<u64, Link>, /** How many calls it made to each place, how many events it got, and whether anybody came to it yet. */ calls: HashMap<String, usize>, at: usize, met: bool, said: Vec<u8> }
#[derive(Clone)] struct Port { public: u16, private: SocketAddr, open: bool }
/// A connection as one life has it: what it said since something last came in, and whether it has hung up.
struct Link { to: Arc<TcpStream>, since: Vec<u8>, over: bool, /** For a call to the outside: what became of it so far. */ call: Option<Replay> }
/// A connection as the one at the other end has it: what was handed over since something last came from there, what is on its way, and whether
/// somebody is bringing it now.
struct Conn { to: Arc<TcpStream>, told: Vec<u8>, out: Vec<u8>, busy: bool, ends: bool, over: bool, /** If only one life has it so far, which is still out of sight. */ only: Option<u32> }

/// A call that the program made to the outside: where to, what came of it, and all that was said, in order.
#[derive(Default)] struct Call { to: String, failed: i32, said: Vec<Said> }
/// What the program said, or what it got: after how many events, and when.
#[derive(Clone)] enum Said { Out(Vec<u8>), In(Arc<[u8]>, usize, i64), End(usize, i64) }
/// How far a life has come in a call that was made before. It hears what the old one heard, whenever it has said what the old one said.
struct Replay { at: usize, /** Whether it said something else, or the same in another order. */ other: bool, /** Whether it asked for what nobody ever asked. */ cut: bool, now: Vec<Said> }
/// What is remembered of an answer to compare it with another one.
const LONG: usize = 1 << 22;
#[derive(Default)] struct Hub { log: Vec<Event>, size: usize, /** Who was told something since the last event, and when that was. */ heard: Vec<u64>, until: i64, lives: BTreeMap<u32, Life>, front: u32, conns: HashMap<u64, Conn>, calls: BTreeMap<u64, Call>, next: u64, doors: HashMap<u16, (TcpListener, Arc<AtomicU32>)>, auto: Vec<u16>, /** What the program wrote itself. */ own: HashSet<PathBuf>, /** What files were like before the program wrote them for the first time; nothing if they were not there. */ before: HashMap<PathBuf, Before> }

struct Before { kept: Option<PathBuf>, dir: bool, /** Which process wrote it. */ by: u32 }

struct Midair { hub: Mutex<Hub>, news: Condvar, args: Vec<String>, dir: PathBuf, outside: PathBuf, seed: [u8; 32], began: i64, verbose: bool }
/// Set once whoever runs midair wants the program to end.
static STOP: AtomicU32 = AtomicU32::new(0);
static ME: std::sync::OnceLock<Midair> = std::sync::OnceLock::new();
fn me() -> &'static Midair { ME.get().unwrap() }
fn hub() -> MutexGuard<'static, Hub> { me().hub.lock().unwrap_or_else(|e| e.into_inner()) }
fn say(s: &str) { eprintln!("\x1b[2mmidair: {s}\x1b[0m"); }

/// Starts the program: the first time for all to see, and later out of sight.
fn begin(hidden: bool) -> std::io::Result<u32> {
    static N: AtomicU32 = AtomicU32::new(1); let m = me(); let id = N.fetch_add(1, SeqCst); let dir = m.dir.join(format!("{id:08}")); std::fs::create_dir(&dir)?; let world = sys::world(&dir)?; world.seed.put(m.seed); if hidden { world.lag.store(sys::now() - m.began, SeqCst); world.again.store(1, SeqCst); if !hub().before.is_empty() { world.kept.store(1, SeqCst); } }
    let mut c = Command::new(&m.args[0]); c.args(&m.args[1..]).env("MIDAIR_LIFE", &dir).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()); let mut h = hub(); let mut child = sys::begin(&mut c, &m.outside)?;
    let (o, e, i) = (child.stdout.take().unwrap(), child.stderr.take().unwrap(), child.stdin.take().unwrap()); if !hidden { h.front = id; } h.lives.insert(id, Life { id, dir, world, pid: child.id(), stdin: Some(Arc::new(i)), ended: None, ports: vec![], whos: HashMap::new(), apart: HashMap::new(), auto: 0, links: HashMap::new(), calls: HashMap::new(), at: 0, met: !hidden, said: vec![] }); drop(h);
    let a = std::thread::spawn(move || hear(id, o, false)); let b = std::thread::spawn(move || hear(id, e, true)); std::thread::spawn(move || watch_over(id, child, a, b)); Ok(id)
}
/// What a life prints. Only the one in front is heard; of the other ones, the last of it is kept in case something goes wrong.
fn hear(id: u32, mut from: impl Read, err: bool) { let mut b = vec![0u8; 1 << 16]; while let Ok(n) = from.read(&mut b) { if n == 0 { break; } let mut h = hub(); let front = h.front == id; if !front { if let Some(l) = h.lives.get_mut(&id) { l.said.extend_from_slice(&b[..n]); let k = l.said.len().saturating_sub(1 << 14); l.said.drain(..k); } continue; } drop(h); if err { let _ = std::io::stderr().write_all(&b[..n]); } else { let mut o = std::io::stdout(); let _ = o.write_all(&b[..n]); let _ = o.flush(); } } }
fn watch_over(id: u32, mut child: Child, a: std::thread::JoinHandle<()>, b: std::thread::JoinHandle<()>) {
    sys::ended(&child); let code = child.wait().map_or(1, sys::code); let _ = (a.join(), b.join()); let mut h = hub(); let front = h.front == id; let served = h.lives.get(&id).is_some_and(|l| !l.ports.is_empty()); if let Some(l) = h.lives.get_mut(&id) { l.ended = Some(code); } me().news.notify_all(); drop(h);
    if front { if code == 0 || !served || STOP.load(SeqCst) != 0 { finish(code); } say(&format!("the program ended with {code}. As soon as one of its files changes, it goes on from where it was")); }
}
fn finish(code: i32) -> ! { let h = hub(); for l in h.lives.values() { if l.ended.is_none() { sys::kill_all(l.pid); } drop_files(l); } let _ = std::fs::remove_dir_all(&me().dir); std::process::exit(code) }

fn life_dir(id: u32) -> PathBuf { me().dir.join(format!("{id:08}")) }
/// Answers what processes ask, over a socket next to their directories.
fn answer(s: std::os::unix::net::UnixStream) { let Some((line, extra)) = sys::hear(&s) else { return }; let mut w = line.splitn(3, ' '); let (Some(id), Some(pid), Some(what)) = (w.next().and_then(|x| x.parse().ok()), w.next().and_then(|x| x.parse().ok()), w.next()) else { return };
    #[cfg(target_os = "linux")] if let ("raw", Some(f)) = (what, extra) { let world = hub().lives.get(&id).map(|l| l.world); if let Some(w) = world { raw::serve(id, w, f); let _ = (&s).write_all(b"0\n"); } return; } #[cfg(not(target_os = "linux"))] let _ = extra;
    let _ = (&s).write_all(format!("{}\n", asked(id, pid, what).unwrap_or_default()).as_bytes()); }
fn asked(id: u32, pid: u32, line: &str) -> Option<String> { let w: Vec<&str> = line.split_whitespace().collect(); if w.is_empty() { return None; } let mut h = hub();
    match (w[0], &w[1..]) {
        ("who", [k]) => h.lives.get_mut(&id).map(|l| { let n = l.whos.entry(k.to_string()).or_insert(0); *n += 1; n.to_string() }),
        ("bind", [f, a, port, private, only, both]) => { let mut addr = [0u8; 16]; for (i, b) in addr.iter_mut().enumerate() { *b = u8::from_str_radix(a.get(i * 2..i * 2 + 2).unwrap_or("0"), 16).unwrap_or(0); } let p = Peer { family: f.parse().unwrap_or(4), port: port.parse().unwrap_or(0), addr }; Some(bind(&mut h, id, p, private.parse().unwrap_or(0), *only == "1", *both != "0").to_string()) }
        ("listen", [p]) => { let p: u16 = p.parse().unwrap_or(0); let front = h.front == id; let mut public = None; if let Some(l) = h.lives.get_mut(&id) { for x in &mut l.ports { if x.private.port() == p { x.open = true; public = Some(x.public); } } } if let Some(p) = public.filter(|_| front) { open(&mut h, p); } me().news.notify_all(); Some("0".into()) }
        #[cfg(target_os = "linux")] ("alone", _) => { drop(h); return Some((raw::alone(Path::new(line.splitn(2, ' ').nth(1).unwrap_or(""))) as u8).to_string()); }
        ("mine", _) => Some((h.own.contains(Path::new(line.splitn(2, ' ').nth(1).unwrap_or(""))) as u8).to_string()),
        ("call", [wait, ..]) => { let to = line.splitn(3, ' ').nth(2).unwrap_or("").to_string(); let wait = *wait == "1"; drop(h); return Some(call(id, to, wait)); }
        ("file", [how, ..]) => { let p = PathBuf::from(line.splitn(3, ' ').nth(2).unwrap_or("")); Some(place(&mut h, id, how, p, pid)) }
        _ => None,
    }
}
/// Where a file is for this life of the program. The one in front has the real ones, and midair keeps what they were like before.
/// The others have their own, which begin as the real ones were back then.
fn place(h: &mut Hub, id: u32, how: &str, p: PathBuf, by: u32) -> String {
    static N: AtomicU32 = AtomicU32::new(0); if p.starts_with(&me().dir) { return "=".into(); } if how != "r" { h.own.insert(p.clone()); } let front = h.front == id;
    if front { if how != "r" && !h.before.contains_key(&p) { let m = std::fs::metadata(&p).ok(); if m.as_ref().is_some_and(|m| m.is_dir()) { return "=".into(); } let kept = if m.is_some_and(|m| m.is_file()) { let k = me().dir.join(format!("before-{}", N.fetch_add(1, SeqCst))); std::fs::copy(&p, &k).ok().map(|_| k) } else { None }; h.before.insert(p, Before { kept, dir: how == "d", by }); } return "=".into(); }
    let Some(l) = h.lives.get_mut(&id) else { return "=".into() }; if let Some(a) = l.apart.get_mut(&p) { if how == "w" { a.1 = true; } return if a.0.as_os_str().is_empty() { "=".into() } else { a.0.to_string_lossy().into_owned() }; }
    let was = h.before.get(&p); if how == "r" && was.is_none() { return "=".into(); }
    if how == "d" { let known = was.is_some_and(|b| b.dir && b.kept.is_none()) && p.is_dir(); if known { l.apart.insert(p, (PathBuf::new(), false)); return "!".into(); } return "=".into(); }
    let name = p.file_name().map_or("file".into(), |n| n.to_string_lossy().into_owned()); let to = format!(".{name}.midair-{id}-{}", N.fetch_add(1, SeqCst)); let at = p.parent().unwrap_or(Path::new("/")); let to = if sys::same_disk(at, &me().dir) { me().dir.join(to) } else { at.join(to) }; match was { Some(Before { kept: Some(k), .. }) => { let _ = std::fs::copy(k, &to); } Some(_) => {} None => if p.is_file() { let _ = std::fs::copy(&p, &to); } }
    l.world.kept.store(1, SeqCst); l.apart.insert(p, (to.clone(), how == "w")); to.to_string_lossy().into_owned()
}
/// What the new one wrote takes the place of what the old one wrote. What it did not write stays as it is.
fn settle_files(l: &mut Life) { for (p, (a, wrote)) in l.apart.drain() { if a.as_os_str().is_empty() { continue; } if !wrote { let _ = std::fs::remove_file(&a); } else if a.exists() { let _ = std::fs::rename(&a, &p); } else { let _ = std::fs::remove_file(&p); } } l.world.kept.store(0, SeqCst); }
fn drop_files(l: &Life) { for (a, _) in l.apart.values() { if !a.as_os_str().is_empty() { let _ = std::fs::remove_file(a); } } }
/// The program calls somebody outside. Midair makes the call for it and writes down what is said. A life that is out of sight does not reach
/// anybody: what the program said once must not be said twice. It gets to hear what came of the same call back then.
fn call(id: u32, to: String, wait: bool) -> String {
    let mut h = hub(); let front = h.front == id; let Some(l) = h.lives.get_mut(&id) else { return libc::ECONNREFUSED.to_string() }; let nth = l.calls.entry(to.clone()).or_insert(0); *nth += 1; let nth = *nth; let met = l.met;
    let was = if front { None } else { h.calls.iter().filter(|(c, k)| k.to == to && h.conns.get(c).is_none_or(|c| c.only.is_none())).nth(nth - 1).map(|(c, k)| (*c, k.failed)) };
    if let Some((_, e)) = was.filter(|w| w.1 != 0) { return e.to_string(); }
    if was.is_none() && !front && met { return libc::ECONNREFUSED.to_string(); }
    let (door, way) = match sys::door(&to, &me().dir) { Ok(d) => d, Err(e) => return e.raw_os_error().unwrap_or(libc::ECONNREFUSED).to_string() }; if let (Some(p), Ok(w)) = (sys::peer_of(&to), way.parse::<u16>()) { h.lives[&id].world.peers[w as usize].put(p); }
    if let Some((conn, _)) = was { drop(h); std::thread::spawn(move || if let Ok(s) = sys::come(door) { linked(id, conn, s, Some(Replay { at: 0, other: false, cut: false, now: vec![] })); }); return format!("0 {way}"); }
    h.next += 1; let conn = h.next; h.calls.insert(conn, Call { to: to.clone(), ..Default::default() }); drop(h);
    let (tell, told) = std::sync::mpsc::channel(); std::thread::spawn(move || { let r = sys::reach(&to); let e = r.as_ref().err().map(|e| e.raw_os_error().unwrap_or(libc::ECONNREFUSED)); let mut h = hub(); if let Some(e) = e { if let Some(c) = h.calls.get_mut(&conn) { c.failed = e; } }
        if let Ok(s) = &r { h.conns.insert(conn, Conn { to: s.clone(), told: vec![], out: vec![], busy: false, ends: false, over: false, only: (!front).then_some(id) }); } drop(h); let early = tell.send(e).is_ok(); if early && e.is_some() { return; }
        let Ok(a) = sys::come(door) else { return }; match r { Ok(s) => { linked(id, conn, a, None); come_in(conn, s); } Err(_) => sys::reset(&a) } });
    match if wait { told.recv().ok() } else { told.recv_timeout(Duration::from_millis(50)).ok() } { Some(Some(e)) => e.to_string(), _ => format!("0 {way}") }
}
fn linked(id: u32, conn: u64, s: Arc<TcpStream>, call: Option<Replay>) { if let Some(l) = hub().lives.get_mut(&id) { l.links.insert(conn, Link { to: s.clone(), since: vec![], over: false, call }); } std::thread::spawn(move || go_out(id, conn, s)); }
/// Whether what a program says now is what it said back then, except for a detail.
fn alike(a: &[u8], b: &[u8]) -> bool { let n = a.len().min(b.len()); let from = a.iter().zip(b).take_while(|(x, y)| x == y).count(); let to = a.iter().rev().zip(b.iter().rev()).take(n - from).take_while(|(x, y)| x == y).count(); (from + to) * 2 >= a.len().max(b.len()) }
/// Lets a life hear what the old one heard by now in its calls, as far as it has said its part. True if it got to hear something. If not: when it
/// will, if it is only a matter of time.
fn hear_calls(h: &mut Hub, id: u32, clock: i64) -> Result<(), Option<i64>> {
    let Hub { lives, calls, .. } = h; let Some(l) = lives.get_mut(&id) else { return Err(None) }; let (mut any, mut next, at) = (false, None::<i64>, l.at);
    for (c, k) in &mut l.links { if k.call.is_none() { continue; } hear_out(k); let (Some(r), Some(old)) = (&mut k.call, calls.get(c)) else { continue }; loop { match old.said.get(r.at) {
        _ if r.cut => break,
        Some(Said::In(b, i, t)) => { if *i > at { break; } if *t > clock { next = Some(next.map_or(*t, |n| n.min(*t))); break; } if (&*k.to).write_all(b).is_err() { r.cut = true; } r.now.push(Said::In(b.clone(), *i, *t)); r.at += 1; any = true; }
        Some(Said::End(i, t)) => { if *i > at { break; } if *t > clock { next = Some(next.map_or(*t, |n| n.min(*t))); break; } let _ = k.to.shutdown(Shutdown::Write); r.now.push(Said::End(*i, *t)); r.at += 1; any = true; }
        Some(Said::Out(b)) if !k.since.is_empty() => {
            // The same as back then; or something that was said later back then, so that what comes before it is not said any more; or the same but for a detail.
            let n = if k.since.starts_with(b) { b.len() } else if let Some(j) = old.said[r.at..].iter().position(|s| matches!(s, Said::Out(b) if k.since.starts_with(b))) { r.at += j; r.other = true; continue } else if alike(&k.since, b) { r.other = true; k.since.len() } else { r.cut = true; sys::reset(&k.to); any = true; break };
            r.now.push(Said::Out(k.since.drain(..n).collect())); r.at += 1; }
        _ => break,
    } } }
    if any { Ok(()) } else { Err(next) }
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
fn open(h: &mut Hub, port: u16) { let Some((l, on)) = h.doors.get(&port) else { return }; if on.swap(1, SeqCst) != 0 { return; } let Ok(l) = l.try_clone() else { return }; std::thread::spawn(move || while let Ok((s, a)) = l.accept() { let _ = s.set_nodelay(true); let s = Arc::new(s); let mut h = hub(); h.next += 1; let conn = h.next; h.conns.insert(conn, Conn { to: s.clone(), told: vec![], out: vec![], busy: false, ends: false, over: false, only: None }); note(&mut h, What::Open { conn, port, from: sys::peer(&a) }); let front = h.front; drop(h); give(front, &What::Open { conn, port, from: sys::peer(&a) }); std::thread::spawn(move || come_in(conn, s)); }); }

fn note(h: &mut Hub, what: What) { if !matches!(what, What::Done) && !h.log.iter().any(|e| !matches!(e.what, What::Done)) { if let Some(l) = h.lives.get(&h.front) { let l = sys::tree(l.pid); h.before.retain(|_, b| b.dir || l.contains(&b.by)); } } if let What::Data { bytes, .. } | What::Typed { bytes } = &what { h.size += bytes.len(); } let (heard, until) = (std::mem::take(&mut h.heard), h.until); h.log.push(Event { at: sys::now(), what, heard, until }); me().news.notify_all(); }
/// Everything that somebody sends goes into the log first, and then to the life in front.
fn come_in(conn: u64, s: Arc<TcpStream>) { let mut b = vec![0u8; 1 << 16]; loop {
    let n = (&*s).read(&mut b).unwrap_or(0); let what = if n == 0 { What::End { conn } } else { What::Data { conn, bytes: b[..n].into() } }; let mut h = hub(); let only = h.conns.get(&conn).and_then(|c| c.only); let i = only.and_then(|l| h.lives.get(&l)).map_or(h.log.len(), |l| l.at); if let Some(c) = h.calls.get_mut(&conn) { c.said.push(match &what { What::Data { bytes, .. } => Said::In(bytes.clone(), i, sys::now()), _ => Said::End(i, sys::now()) }); h.size += n; } else { note(&mut h, what.clone()); } if let Some(c) = h.conns.get_mut(&conn) { c.told = vec![]; if n == 0 { c.over = true; } } let to = only.unwrap_or(h.front); drop(h); give(to, &what); if n == 0 { return; } } }
/// Gives one life something that came from outside.
fn give(id: u32, what: &What) -> bool {
    let mut h = hub(); let Some(l) = h.lives.get_mut(&id) else { return false }; match what {
        What::Open { conn, port, from } => { let conn = *conn; let Some(p) = l.ports.iter().filter(|p| p.public == *port && p.open).nth(conn as usize % l.ports.iter().filter(|p| p.public == *port && p.open).count().max(1)).cloned() else { return false }; let (w, from) = (l.world, *from); let s = match sys::dial(&p.private, |me| w.peers[me as usize].put(from)) { Ok(s) => Arc::new(s), Err(_) => { if h.front == id { hang_up(&mut h, conn); } return false } }; l.links.insert(conn, Link { to: s.clone(), since: vec![], over: false, call: None }); drop(h); std::thread::spawn(move || go_out(id, conn, s)); true }
        What::Data { conn, bytes } => { let front = h.front == id || h.conns.get(conn).is_some_and(|c| c.only == Some(id)); let Some(l) = h.lives.get_mut(&id) else { return false }; let Some(k) = l.links.get_mut(conn) else { return false }; if !front { /* What it said to what came before is no answer to this. */ hear_out(k); } k.since.clear(); let to = k.to.clone(); drop(h); (&*to).write_all(bytes).is_ok() }
        What::End { conn } => { let Some(k) = l.links.get(conn) else { return false }; let _ = k.to.shutdown(Shutdown::Write); true }
        What::Typed { bytes } => { let Some(i) = l.stdin.clone() else { return false }; drop(h); (&*i).write_all(bytes).is_ok() }
        What::Done => { l.stdin = None; true }
    }
}
fn hang_up(h: &mut Hub, conn: u64) { if let Some(c) = h.conns.get_mut(&conn) { c.ends = true; } bring(h, conn); }
/// Sends what is on its way to somebody, one after the other, without anybody else having to wait for it.
fn bring(h: &mut Hub, conn: u64) { let Some(c) = h.conns.get_mut(&conn) else { return }; if c.busy { return; } if c.out.is_empty() { if c.ends { let _ = c.to.shutdown(Shutdown::Write); if c.over { h.conns.remove(&conn); } } return; } c.busy = true; std::thread::spawn(move || { let mut h = hub(); loop { let Some(c) = h.conns.get_mut(&conn) else { return }; let b = std::mem::take(&mut c.out); if b.is_empty() { c.busy = false; bring(&mut h, conn); return; } let to = c.to.clone(); drop(h); let _ = (&*to).write_all(&b); h = hub(); } }); }
/// What a life says to somebody. Only the one in front is heard. Whatever it says is taken from it while nothing else happens, so that at any
/// moment it is known who said what.
fn go_out(id: u32, conn: u64, s: Arc<TcpStream>) { let mut b = vec![0u8; 1 << 16]; loop {
    sys::wait_for(&s); let mut h = hub(); let front = h.front == id || h.conns.get(&conn).is_some_and(|c| c.only == Some(id)); if front && h.conns.get(&conn).is_some_and(|c| c.busy || !c.out.is_empty()) { drop(h); std::thread::sleep(Duration::from_micros(200)); continue; }
    let Some(k) = h.lives.get_mut(&id).and_then(|l| l.links.get_mut(&conn)) else { return }; let Some(n) = sys::take(&s, &mut b) else { continue }; if n == 0 { k.over = true; if front { hang_up(&mut h, conn); } return; } if !front { k.since.extend_from_slice(&b[..n]); continue; }
    let Some(c) = h.conns.get_mut(&conn) else { continue }; let first = c.told.is_empty(); if c.told.len() < LONG { c.told.extend_from_slice(&b[..n]); } c.busy = true; let to = c.to.clone(); if let Some(c) = h.calls.get_mut(&conn) { said(&mut c.said, &b[..n]); } else { if first { h.heard.push(conn); } h.until = sys::now(); } drop(h); let _ = (&*to).write_all(&b[..n]); let mut h = hub(); if let Some(c) = h.conns.get_mut(&conn) { c.busy = false; } bring(&mut h, conn); } }
fn said(l: &mut Vec<Said>, b: &[u8]) { if let Some(Said::Out(o)) = l.last_mut() { o.extend_from_slice(b); } else { l.push(Said::Out(b.to_vec())); } }
/// Everything that a life has said until this moment.
fn hear_out(k: &mut Link) { let mut b = [0u8; 1 << 14]; while let Some(n) = if k.over { None } else { sys::take(&k.to, &mut b) } { if n == 0 { k.over = true; } k.since.extend_from_slice(&b[..n]); } }
fn drain(l: &mut Life) { l.links.values_mut().for_each(hear_out); }

/// Lets a life go on until everything in it waits for something from outside, or for a time after `until`. Its clock skips the waiting.
fn settle(id: u32, until: i64, stop: &dyn Fn() -> bool) -> Result<(), String> {
    let (world, pid) = { let h = hub(); let Some(l) = h.lives.get(&id) else { return Err("it is gone".into()) }; (l.world, l.pid) }; let (mut late, mut ghost): (Option<Instant>, Option<Instant>) = (None, None); loop {
        if stop() { return Err(String::new()); } { let h = hub(); if let Some(c) = h.lives.get(&id).and_then(|l| l.ended) { return Err(format!("it ended with {c}")); } }
        if !sys::quiet(pid, world) { if !sys::nobody_asks(pid, world) { ghost = None; } else if ghost.get_or_insert_with(Instant::now).elapsed() > Duration::from_secs(1) { world.asking.store(0, SeqCst); } std::thread::sleep(Duration::from_micros(50)); continue; } ghost = None;
        let lag = world.lag.load(SeqCst); let now = sys::now() - lag; let waits: Vec<i64> = world.waits.iter().map(|w| w.end.load(SeqCst)).filter(|w| *w != 0).collect();
        // Whoever has waited long enough gets the time to notice. Somebody who was stopped while waiting never will.
        if waits.iter().any(|w| *w <= now) { let t = *late.get_or_insert_with(Instant::now); if t.elapsed() < Duration::from_millis(20) { std::thread::sleep(Duration::from_micros(100)); continue; } } else { late = None; }
        let heard = hear_calls(&mut hub(), id, now); let Err(call) = heard else { continue }; let next = waits.iter().copied().chain(call).filter(|w| *w > now).min().unwrap_or(i64::MAX); let to = next.min(until); if to > now { world.lag.store((sys::now() - to).max(0), SeqCst); } if next > until { return Ok(()); }
    }
}
/// Starts the new version and lets it live through everything. If it gets to where the old one is, it takes its place.
fn again(stop: &dyn Fn() -> bool) -> Result<String, String> {
    let t = Instant::now(); let id = begin(true).map_err(|e| e.to_string())?; let fail = |e: String| { let mut h = hub(); let own: Vec<u64> = h.conns.iter().filter(|c| c.1.only == Some(id)).map(|c| *c.0).collect(); for c in own { if let Some(c) = h.conns.remove(&c) { let _ = c.to.shutdown(Shutdown::Both); } h.calls.remove(&c); } if let Some(l) = h.lives.remove(&id) { sys::kill_all(l.pid); drop_files(&l); let said = String::from_utf8_lossy(&l.said).trim().to_string(); sys::forget(l.world); let _ = std::fs::remove_dir_all(l.dir); if !e.is_empty() && !said.is_empty() { return format!("{e}\n{said}"); } } e };
    let world = hub().lives[&id].world; let clock = || sys::now() - world.lag.load(SeqCst); let mut i = 0; let mut ready = Duration::ZERO; let (mut was, mut then) = (0, 0); loop {
        let (next, heard, until) = { let h = hub(); match h.log.get(i) { Some(e) => (Some((e.at, e.what.clone())), e.heard.clone(), e.until), None => (None, h.heard.clone(), h.until) } }; let at = next.as_ref().map_or_else(sys::now, |n| n.0);
        // It gets as much time as the old one took to say what it said, and then whoever got an answer from the old one has to have one from it too.
        settle(id, at.max(if i > 0 && until > was { then + until - was } else { 0 }), stop).map_err(fail)?; let from = clock();
        loop { { let mut h = hub(); let Some(l) = h.lives.get_mut(&id) else { return Err(fail("it is gone".into())) }; if heard.iter().all(|c| l.links.get_mut(c).is_none_or(|k| { hear_out(k); k.over || !k.since.is_empty() })) { break; } } let Some(t) = world.waits.iter().map(|w| w.end.load(SeqCst)).filter(|w| *w > clock()).min().filter(|t| *t < from + 10_000_000_000) else { break }; settle(id, t, stop).map_err(fail)?; }
        let Some((at, what)) = next else { if take_over(id, i) { break; } continue };
        if let What::Open { port, .. } = &what { let from = Instant::now(); while !hub().lives.get(&id).is_some_and(|l| l.ports.iter().any(|p| p.public == *port && p.open)) { if from.elapsed() > Duration::from_secs(10) { return Err(fail(format!("nobody is at port {port} any more"))); } settle(id, clock(), stop).map_err(fail)?; std::thread::sleep(Duration::from_millis(1)); } } if ready.is_zero() && matches!(what, What::Open { .. }) { ready = t.elapsed(); }
        (was, then) = (at, clock()); if let Some(l) = hub().lives.get_mut(&id) { l.at = i + 1; l.met |= !matches!(what, What::Done); } give(id, &what); i += 1;
    }
    Ok(format!("{:.0} ms: {:.0} ms to start, {:.0} ms for {i} things that came in", t.elapsed().as_secs_f64() * 1e3, ready.as_secs_f64() * 1e3, (t.elapsed() - ready).as_secs_f64() * 1e3))
}
/// The moment between two moments: nothing comes in or goes out, both lives wait, and from now on the new one is the program.
fn take_over(id: u32, i: usize) -> bool {
    let from = Instant::now(); let mut h = hub(); loop { if h.log.len() > i { return false; } let old = h.lives.get(&h.front).filter(|l| l.ended.is_none()).map(|l| (l.pid, l.world)); let Some(new) = h.lives.get(&id) else { return true }; let new = sys::quiet(new.pid, new.world); if new && (old.is_none_or(|(p, w)| sys::quiet(p, w)) || from.elapsed() > Duration::from_secs(5)) { break; } if from.elapsed() > Duration::from_secs(5) { return false; } h = me().news.wait_timeout(h, Duration::from_micros(200)).unwrap_or_else(|e| e.into_inner()).0; }
    let was = h.front; let mut old = h.lives.remove(&was); if let Some(l) = &old { if l.ended.is_none() { sys::kill_all(l.pid); } } h.front = id; let h_: &mut Hub = &mut h; let new = h_.lives.get_mut(&id).unwrap(); let mut out = vec![];
    // What the old one said is said. What the new one says to the same goes on from there, if it says the same up to there. If it does not,
    // whoever has an answer keeps it, and whoever still waits for one gets the new one.
    if let Some(l) = &mut old { drain(l); for (c, k) in &mut l.links { let since = std::mem::take(&mut k.since); if let Some(x) = h_.conns.get_mut(c) { x.told.extend_from_slice(&since); x.out.extend_from_slice(&since); if !since.is_empty() { if let Some(c) = h_.calls.get_mut(c) { said(&mut c.said, &since); } } } out.push(*c); } }
    drain(new); for (c, k) in new.links.iter_mut().filter(|k| k.1.call.is_none()) { let since = std::mem::take(&mut k.since); if let Some(x) = h_.conns.get_mut(c) { if x.only.is_some() { continue; } if let Some(rest) = since.strip_prefix(&x.told[..]) { x.told.extend_from_slice(rest); x.out.extend_from_slice(rest); } x.ends |= k.over; } out.push(*c); }
    // The calls that the old one is in go on with the new one, if it is at the same place in them. If not, it has to call again: what is locked with
    // a key goes on only for whoever said exactly the same.
    h_.calls.retain(|c, k| { let Some(l) = new.links.get_mut(c) else { if k.failed == 0 && h_.conns.get(c).is_none_or(|x| x.only.is_none()) { if let Some(x) = h_.conns.remove(c) { let _ = x.to.shutdown(Shutdown::Both); } return false; } return true };
        let Some(mut r) = l.call.take() else { return true }; let locked = k.said.iter().any(|s| matches!(s, Said::Out(b) if b.starts_with(&[0x16, 3]) || b.starts_with(b"SSH-"))); let ends = k.said[r.at.min(k.said.len())..].iter().all(|s| matches!(s, Said::In(..) | Said::End(..))); let good = !r.cut && !(locked && (r.other || !ends)); r.now.extend(k.said[r.at.min(k.said.len())..].iter().filter(|s| !matches!(s, Said::Out(_))).cloned());
        if good { for s in &k.said[r.at.min(k.said.len())..] { if let Said::In(b, ..) = s { let _ = (&*l.to).write_all(b); } } if let Some(x) = h_.conns.get_mut(c) { let rest = std::mem::take(&mut l.since); if !rest.is_empty() { said(&mut r.now, &rest); x.out.extend(rest); } x.ends |= l.over; out.push(*c); } else { let _ = l.to.shutdown(Shutdown::Both); } }
        else { sys::reset(&l.to); if let Some(x) = h_.conns.remove(c) { let _ = x.to.shutdown(Shutdown::Both); } } k.said = r.now; true });
    for x in h_.conns.values_mut() { x.only = None; }
    settle_files(new); new.world.again.store(0, SeqCst); new.world.lag.store(0, SeqCst); new.said = vec![]; let ports: Vec<u16> = new.ports.iter().filter(|p| p.open).map(|p| p.public).collect(); for c in out { bring(&mut h, c); } for p in ports { open(&mut h, p); } drop(h);
    if let Some(l) = old { sys::forget(l.world); let _ = std::fs::remove_dir_all(l.dir); } true
}

/// What a file or a directory was like: how long and since when, or what is in it.
#[derive(PartialEq, Clone)] enum Stamp { File(u64, std::time::SystemTime), Dir(BTreeSet<std::ffi::OsString>) }
fn stamp(p: &Path) -> Option<Stamp> { let m = std::fs::metadata(p).ok()?; Some(if m.is_dir() { Stamp::Dir(std::fs::read_dir(p).ok()?.flatten().map(|e| e.file_name()).collect()) } else { Stamp::File(m.len(), m.modified().unwrap_or(std::time::UNIX_EPOCH)) }) }
/// The files that the program was made from, as far as it is known by now, and the ones that it writes itself: those say nothing about it.
#[derive(Default)] struct Watch { read: HashMap<u32, usize>, seen: HashMap<PathBuf, Option<Stamp>> }
impl Watch {
    fn learn(&mut self) { let mut h = hub(); let l: Vec<(u32, PathBuf)> = h.lives.values().map(|l| (l.id, l.dir.join("files"))).collect(); self.read.retain(|k, _| l.iter().any(|x| x.0 == *k)); let mut read = vec![]; for (id, f) in l { let at = self.read.entry(id).or_insert(0); let Ok(b) = std::fs::read(&f) else { continue }; let Some(end) = b.iter().rposition(|c| *c == b'\n').filter(|e| *e >= *at) else { continue };
        for l in b[*at..end].split(|c| *c == b'\n').filter(|l| l.len() > 1) { let p = PathBuf::from(unsafe { std::ffi::OsStr::from_encoded_bytes_unchecked(&l[1..]) }); if l[0] == b'w' { h.own.insert(p); } else { read.push(p); } } *at = end + 1; } self.seen.retain(|p, _| !h.own.contains(p)); read.retain(|p| !h.own.contains(p) && !p.starts_with(&me().dir)); drop(h); for p in read { self.seen.entry(p).or_insert_with_key(|p| stamp(p)); } }
    /// What somebody else changed since the last time.
    fn changed(&mut self) -> Vec<PathBuf> { self.learn(); let mut l = vec![]; for (p, s) in &mut self.seen { let n = stamp(p); if n == *s || n.is_none() { continue; } match (&*s, &n) { (Some(Stamp::Dir(a)), Some(Stamp::Dir(b))) => l.extend(a.symmetric_difference(b).filter(|n| !n.to_string_lossy().contains(".midair-")).map(|n| p.join(n)).filter(|q| !hub().own.contains(q))), _ => l.push(p.clone()) } *s = n; } if me().verbose && !l.is_empty() { say(&format!("changed: {l:?}")); } l }
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect(); #[cfg(target_os = "linux")] if args.first().is_some_and(|a| a == "--raw") { raw::enter(); } if args.is_empty() { eprintln!("midair <program> [arguments]    runs a program, and updates it while it runs whenever its files change"); std::process::exit(2); }
    let own = std::env::current_exe().ok().and_then(|p| p.parent().map(|p| p.to_path_buf())).unwrap_or_default(); let outside = std::env::var_os("MIDAIR_OUTSIDE").map_or(own.join(if cfg!(target_os = "macos") { "libmidair_outside.dylib" } else { "libmidair_outside.so" }), PathBuf::from); let seed = sys::secret(); let dir = std::env::temp_dir().join(format!("midair-{}-{:02x}{:02x}{:02x}{:02x}", std::process::id(), seed[28], seed[29], seed[30], seed[31]));
    { use std::os::unix::fs::DirBuilderExt; std::fs::DirBuilder::new().mode(0o700).create(&dir).expect("a directory for midair"); let _ = std::os::unix::fs::symlink(std::env::current_exe().unwrap_or_default(), dir.join("midair")); } let l = std::os::unix::net::UnixListener::bind(dir.join("hub")).expect("a socket for midair"); let mut key = seed; key[28..].copy_from_slice(&seed[..4]);
    ME.set(Midair { hub: Mutex::new(Hub::default()), news: Condvar::new(), args, dir, outside, seed: key, began: sys::now(), verbose: std::env::var_os("MIDAIR_VERBOSE").is_some() }).ok(); std::thread::spawn(move || for s in l.incoming().flatten() { std::thread::spawn(move || answer(s)); });
    sys::signals(|s| { if sys::ends(s) { STOP.store(1, SeqCst); } let h = hub(); if let Some(l) = h.lives.get(&h.front) { if l.ended.is_none() { sys::signal_to(l.pid, s); return; } } drop(h); if sys::ends(s) { finish(128 + s); } });
    if let Err(e) = begin(false) { say(&format!("{}: {e}", me().args[0])); let _ = std::fs::remove_dir_all(&me().dir); std::process::exit(127); }
    std::thread::spawn(|| { let mut b = vec![0u8; 1 << 16]; let mut i = std::io::stdin(); loop { let n = i.read(&mut b).unwrap_or(0); let what = if n == 0 { What::Done } else { What::Typed { bytes: b[..n].into() } }; let mut h = hub(); note(&mut h, what.clone()); let f = h.front; drop(h); give(f, &what); if n == 0 { return; } } });
    let mut w = Watch::default(); loop {
        std::thread::sleep(Duration::from_millis(20)); let mut l = w.changed(); if l.is_empty() { continue; }
        // More of it may still be on its way.
        loop { std::thread::sleep(Duration::from_millis(20)); let m = w.changed(); if m.is_empty() { break; } l.extend(m); }
        let mut tries = 0; loop {
            tries += 1; let mut n: Vec<String> = l.iter().filter_map(|p| Some(p.file_name()?.to_string_lossy().into_owned())).collect(); n.sort(); n.dedup(); let k = n.len(); let what = if k > 3 { format!("{} and {} more", n[..2].join(", "), k - 2) } else { n.join(", ") };
            let look = std::cell::RefCell::new((&mut w, vec![], Instant::now())); let r = again(&|| { let mut s = look.borrow_mut(); /* Files that never come to rest must not keep it from ever getting there. */ if tries < 4 && s.1.is_empty() && s.2.elapsed() > Duration::from_millis(50) { let m = s.0.changed(); s.1.extend(m); s.2 = Instant::now(); } !s.1.is_empty() });
            let more = look.into_inner().1; match r { Ok(s) => say(&format!("{what}: updated in {s}")), Err(_) if !more.is_empty() => {} Err(e) => say(&format!("{what}: the program goes on as it was. The new version did not work: {e}")) }
            // What changed meanwhile makes another version.
            if more.is_empty() { break; } l.extend(more);
        }
    }
}
