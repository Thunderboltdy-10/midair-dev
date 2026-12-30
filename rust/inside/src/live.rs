use crate::book::{Book, Ins, Text};
use crate::carry;
use crate::heap::theirs;
use std::collections::{HashMap, HashSet};
use std::ffi::{c_char, CStr, CString};
use std::sync::atomic::{AtomicU32, Ordering::*};

extern "C" {
    static midair_facts: c_char; static midair_args: [*mut usize; 8]; static midair_state: usize; static mut midair_name: usize; fn midair_again(); fn midair_after(holder: usize, value: usize); fn midair_set(holder: usize, value: usize); static __data_start: u8; static _end: u8; 
    fn open(p: *const c_char, f: i32, ...) -> i32; fn close(f: i32) -> i32; fn read(f: i32, p: *mut u8, n: usize) -> isize; fn write(f: i32, p: *const u8, n: usize) -> isize; fn lseek(f: i32, o: i64, w: i32) -> i64; fn memfd_create(n: *const c_char, f: u32) -> i32; fn fdopen(f: i32, m: *const c_char) -> usize; fn getenv(n: *const c_char) -> *const c_char;
    fn mmap(a: *mut u8, n: usize, p: i32, f: i32, fd: i32, o: i64) -> *mut u8; fn clock_gettime(c: i32, t: *mut [i64; 2]) -> i32; fn process_vm_readv(pid: i32, l: *const usize, n: u64, r: *const usize, m: u64, f: u64) -> isize; fn getpid() -> i32;
}
/// Tells the interpreter's code to come in here. The first bit is set from outside, when a file was saved.
#[repr(C, align(4096))] pub struct Door(u32, [u32; 1023]);
#[no_mangle] pub static mut midair_flag: Door = Door(0, [0; 1023]);
const SAVED: u32 = 1; const WATCH: u32 = 256; const TURN: u32 = 512;
/// So many slots more than it asks for are made for every call of a function that does something over and over, or of a file itself, so
/// that a newer version of it can use more than the one that is running.
const MORE: u64 = 24;

/// What the factory found out about this interpreter.
/// Where the system's stack of this thread begins.
fn bottom() -> usize {
    extern "C" { fn pthread_self() -> usize; fn pthread_getattr_np(t: usize, a: *mut u64) -> i32; fn pthread_attr_getstack(a: *const u64, at: *mut usize, n: *mut usize) -> i32; fn pthread_attr_destroy(a: *mut u64) -> i32; }
    thread_local! { static END: usize = unsafe { let mut a = [0u64; 16]; let (mut at, mut n) = (0, 0); if pthread_getattr_np(pthread_self(), a.as_mut_ptr()) == 0 { pthread_attr_getstack(a.as_ptr(), &mut at, &mut n); pthread_attr_destroy(a.as_mut_ptr()); } at + n } } END.with(|e| *e)
}
#[derive(Default)] struct Facts { /** What the instructions mean. */ book: Option<Book>, /** The field of the code that says how many slots a call needs. */ room: Option<(usize, usize)>, holder: usize, way: Vec<usize>, start: usize, holders: Vec<(usize, usize, u64)>, codes: Vec<(usize, usize, u64)>, at: Vec<usize>, up: Vec<usize>, down: Vec<usize>, makes: Vec<usize>, needs: Vec<(usize, usize)>, /** What the interpreter notes down for itself at the start of its things. */ head: Vec<(usize, usize)>, /** Where pointers to such things are, in what the code points to: which field of the code, how far apart, and where in each. */ things: Vec<(usize, usize, usize)>, /** Fields of the interpreter's own lists: how big the structure is, and where in it. */ links: Vec<(usize, usize)>, /** How a call leads to the function that it runs. */ runs: Vec<usize>, /** How far behind the start of what the system hands out a thing begins; how big the code is as a structure; its pointers that are the same in all code. */ front: usize, size: usize, kin: Vec<usize>, /** Where the slots of a call begin, from what it says about its function. */ base: Vec<Option<i64>>, /** Whether the interpreter does nothing about it when one thing is put into another. Then the insides of two pieces of code can change places. */ still: bool, /** The interpreter has a way of its own to give a function other code. Whatever still leads to old code then keeps it. */ set: bool, /** The field of code that says how many variables from around it a function was given. */ counts: Option<(usize, usize)>, /** Where the names of those are: the field that leads to them, how far in, and the field that says how many names there are up to the last of them. */ names: Option<(usize, usize, isize)>, /** Fields that lead to things that all begin the same way, and that lead to more of those. */ deep: Vec<usize>, /** `front` and `kin` for functions. */ hfront: usize, hkin: Vec<usize>, /** If what says a file's name is a thing: how far into it the text is, and which field of the code leads to it. */ name: Option<(usize, usize)> }
/// A piece of the interpreter's memory as it was: where, its bytes, and which other pieces it points to. What a piece of code keeps behind
/// itself counts as pieces of their own.
#[derive(Clone)] struct Bit { at: usize, bytes: Vec<u8>, to: Vec<(usize, usize)> }
/// One function's code. `at` is 0 once the interpreter has thrown it away. The first piece is the code itself.
#[derive(Clone)] struct Code { at: usize, own: Vec<Bit>, inner: Vec<Inner>, up: usize }
/// A function inside another one, and the place that holds it: in which piece, how far from its start.
#[derive(Clone, Copy)] struct Inner { bit: usize, off: usize, code: usize }
impl Code { fn slot(&self, n: &Inner) -> usize { self.own[n.bit].at + n.off } }
/// An address without what an interpreter keeps in its spare bits.
fn bare(v: usize) -> usize { v & (1 << 48) - 1 }
type Tree = Vec<Code>;
/// A file that the program runs: what it said when it was loaded, and the code that came of it, once for each time.
struct File { path: String, text: Vec<u8>, trees: Vec<Tree>, bad: Option<Vec<u8>> }
/// What midair is loading a file for. What comes of it is never run.
enum Task { Empty, Update { file: usize, tree: Option<usize>, text: Vec<u8>, commit: bool } }
#[derive(Default, Debug)] struct Outcome { /** Calls that go on in the new code. */ turned: usize, /** Why something has to wait. */ says: Option<String>, loaded: bool, changed: usize, holders: usize, waits: usize, unknown: usize, cannot: Vec<String>, top: bool }
/// Waiting for the moment between two rounds of whatever the program does over and over.
struct Round { since: u64, /** Where the instructions of all functions are. */ spans: Vec<(usize, usize)>, /** The calls that were running, the outermost first; none if they are only seen on the stack. */ calls: Vec<usize>, /** Where each running function was the last time, and how deep the system's own stack was. */ last: Vec<(usize, usize)>, deep: usize, /** The outermost place that anything started over at. */ best: isize }
/// A call that goes on in new code as soon as it has done what it is doing. For each way it can go on: where that is in the old code, the state
/// there in the new one, and which slot has to hold what was in which.
struct Turn { call: usize, from: Vec<(usize, usize)>, ways: Vec<(u64, Vec<(usize, u64)>, Vec<(carry_::Slot, carry_::Slot)>)>, room: Option<(usize, u64)> }
use crate::book as carry_;
struct Midair { /** Calls that are on their way to new code, and the code that has to stay until they are there; what of it the interpreter gave back already. */ turns: Vec<Turn>, pins: HashSet<usize>, left: Vec<usize>, /** How much room a call has that was begun with other code than it has now. */ rooms: HashMap<usize, (usize, u64)>, /** For how many more slots than it asked for code says to make room. */ extra: HashMap<usize, u64>, /** Where running functions have to be for an update to work out: the instructions of each, and the places in them. */ aim: Vec<(usize, (usize, usize), Vec<u64>)>, /** What midair wrote over in code that is used after all. */ mend: Option<(usize, Vec<u8>)>, facts: Facts, round: Option<Round>, /** Where the program started over when the last update was made. */ best: Option<isize>, /** What is in the fields `kin` and `hkin`. */ kin: Vec<usize>, hkin: Vec<usize>, /** Whether `slot` holds a thing that says the name, not the name itself. */ thing: bool, files: Vec<File>, opening: Option<(String, Vec<u8>)>, entered: u32, fresh: HashSet<usize>, task: Option<Task>, out: Outcome, give: Option<(CString, Vec<u8>)>, empty: Vec<u8>, /** The fields that say what a function of this code has to be given, as they are in an empty program. */ bare: Vec<(usize, Vec<u8>)>, /** Code that is about to be made into a function, and what was in those fields. */ ready: Option<(usize, Vec<(usize, Vec<u8>)>)>, /** Pieces that `files` speaks about. */ known: HashSet<usize>, /** Pieces whose insides are now those of another one, and pieces that are only still there for that. */ body: HashMap<usize, usize>, over: HashSet<usize>, slot: usize, log: i32, again: u64, tries: u32, since: u64 }
static mut ME: Option<Midair> = None;
#[allow(static_mut_refs)] fn me() -> &'static mut Midair { unsafe { if ME.is_none() { ME = Some(Midair::new()); } ME.as_mut().unwrap() } }
fn w(p: usize) -> usize { unsafe { *(p as *const usize) } }
fn field(p: usize, n: usize) -> u64 { let mut b = [0u8; 8]; unsafe { std::ptr::copy_nonoverlapping(p as *const u8, b.as_mut_ptr(), n); } u64::from_le_bytes(b) }
fn bytes(p: usize, n: usize) -> &'static [u8] { unsafe { std::slice::from_raw_parts(p as *const u8, n) } }
fn put(p: usize, b: &[u8]) { unsafe { std::ptr::copy_nonoverlapping(b.as_ptr(), p as *mut u8, b.len()); } }
fn now() -> u64 { let mut t = [0; 2]; unsafe { clock_gettime(1, &mut t); } t[0] as u64 * 1_000_000_000 + t[1] as u64 }
fn safe(p: usize) -> Option<usize> { let mut v = 0usize; let l = [&mut v as *mut usize as usize, 8, p, 8]; (unsafe { process_vm_readv(getpid(), l.as_ptr(), 1, l[2..].as_ptr(), 1, 0) } == 8).then_some(v) }
fn says(p: usize) -> Option<String> { let mut s = vec![]; for i in 0..512 { for b in safe(p + i * 8)?.to_le_bytes() { if b == 0 { return String::from_utf8(s).ok(); } s.push(b); } } None }
fn door() -> &'static AtomicU32 { unsafe { &*(&raw const midair_flag as *const AtomicU32) } }
/// Says what midair is thinking, if `MIDAIR_WHY` is set.
fn why(s: impl FnOnce() -> String) { static ON: std::sync::OnceLock<bool> = std::sync::OnceLock::new(); if *ON.get_or_init(|| unsafe { !getenv(c"MIDAIR_WHY".as_ptr()).is_null() }) { eprintln!("midair: {}", s()); } }
/// Instructions in the words of the book.
fn shown(l: &[Ins]) -> String { let s = |x: &carry_::Slot| format!("{}{}", (b'a' + x.0) as char, x.1); l.iter().enumerate().fold(String::from("\n"), |o, (i, x)| o + &format!("{i:4} [{}] {:02x?} reads {} fills {}{}{} -> {:?}\n", x.kind, x.says, x.reads.iter().map(|r| format!("{}{}", s(&r.0), if r.1 { "" } else { "?" })).collect::<Vec<_>>().join(" "), x.fills.iter().map(|r| format!("{}{}", s(&r.0), ["?", "~", ""][r.1 as usize])).collect::<Vec<_>>().join(" "), x.runs.iter().map(|r| format!(" {}{}{}{}", if r.0 { "w" } else { "r" }, s(&r.1), match r.2 { 1 => "^", -1 => "v", _ => "|" }, if r.3 { "*" } else { "" })).collect::<String>(), x.pins.iter().map(|p| format!(" !{}", s(&p.0))).collect::<String>(), x.next.iter().enumerate().map(|(j, n)| format!("{}{}", n.1, x.also.iter().filter(|a| a.0 == j).map(|a| format!(" with {}", s(&a.1))).collect::<String>())).collect::<Vec<_>>())) }
/// All of a file, if it is an ordinary one of a sensible size.
fn whole(path: &str) -> Option<Vec<u8>> { let p = CString::new(path).ok()?; unsafe { let f = open(p.as_ptr(), 0x80800, 0u32); if f < 0 { return None; } let n = lseek(f, 0, 2); let mut b = vec![0u8; if (0..1 << 24).contains(&n) { n as usize } else { 0 }]; lseek(f, 0, 0); let mut k = 0; while k < b.len() { let r = read(f, b[k..].as_mut_ptr(), b.len() - k); if r <= 0 { break; } k += r as usize; } close(f); b.truncate(k); (n >= 0 && n < 1 << 24).then_some(b) } }

impl Midair {
    fn new() -> Midair {
        let mut f = Facts::default(); let s = unsafe { CStr::from_ptr(&raw const midair_facts) }.to_str().unwrap(); let nums = |s: &str| -> Vec<usize> { s.split(',').filter_map(|x| x.parse().ok()).collect() }; let three = |s: &str| -> Vec<(usize, usize, u64)> { s.split(',').filter_map(|x| { let mut i = x.split(':'); Some((i.next()?.parse::<i64>().ok()? as usize, i.next()?.parse().ok()?, i.next().and_then(|x| x.parse().ok()).unwrap_or(0))) }).collect() }; let two = |s: &str| three(s).into_iter().map(|x| (x.0, x.1)).collect::<Vec<_>>();
        for l in s.lines() { let (k, v) = l.split_once(' ').unwrap_or((l, "")); match k { "holder" => f.holder = v.parse().unwrap(), "way" => f.way = nums(v), "start" => f.start = v.parse().unwrap(), "holders" => f.holders = three(v), "codes" => f.codes = three(v), "at" => f.at = nums(v), "up" => f.up = nums(v), "down" => f.down = nums(v), "makes" => f.makes = nums(v), "needs" => f.needs = two(v), "head" => f.head = two(v), "links" => f.links = two(v), "runs" => f.runs = nums(v), "front" => f.front = v.parse().unwrap(), "size" => f.size = v.parse().unwrap(), "kin" => f.kin = nums(v), "still" => f.still = v == "1", "set" => f.set = v == "1", "counts" => f.counts = two(v).first().copied(), "room" => f.room = two(v).first().copied(), "base" => f.base = v.split(',').map(|x| x.parse().ok()).collect(), "names" => f.names = Some(v.split(':').filter_map(|x| x.parse::<i64>().ok()).collect::<Vec<_>>()).filter(|l| l.len() == 3).map(|l| (l[0] as usize, l[1] as usize, l[2] as isize)), "deep" => f.deep = nums(v), "hfront" => f.hfront = v.parse().unwrap(), "hkin" => f.hkin = nums(v), "name" => f.name = Some(v.split(':').filter_map(|x| x.parse::<i64>().ok()).collect::<Vec<_>>()).filter(|l| l.len() == 3 && l[2] >= 0).map(|l| (l[1] as usize, l[2] as usize)), "things" => f.things = three(v).into_iter().map(|x| (x.0, x.1, x.2 as usize)).collect(), _ => {} } }
        f.book = Book::parse(&s.lines().filter_map(|l| l.split_once(' ')).collect::<Vec<_>>());
        let mut log = -1; let dir = unsafe { getenv(c"MIDAIR".as_ptr()) }; if !dir.is_null() { let d = unsafe { CStr::from_ptr(dir) }.to_string_lossy().into_owned(); let c = |s: &str| CString::new(format!("{d}/{s}")).unwrap(); unsafe {
            log = open(c("log").as_ptr(), 0x441 | 0x80000, 0o600u32); // write, create, append, and not for programs this one starts
            let fd = open(c("door").as_ptr(), 2 | 0x80000, 0u32); if fd >= 0 { let was = door().load(SeqCst); mmap(&raw mut midair_flag as *mut u8, 4096, 3, 0x11, fd, 0); door().fetch_or(was, SeqCst); close(fd); } } }
        Midair { turns: vec![], pins: HashSet::new(), left: vec![], rooms: HashMap::new(), extra: HashMap::new(), aim: vec![], mend: None, facts: f, round: None, best: None, kin: vec![], hkin: vec![], thing: false, files: vec![], opening: None, entered: 0, fresh: HashSet::new(), task: None, out: Outcome::default(), give: None, empty: vec![], bare: vec![], ready: None, known: HashSet::new(), body: HashMap::new(), over: HashSet::new(), slot: 0, log, again: 0, tries: 0, since: 0 }
    }
    fn say(&self, s: &str) { let s = format!("{s}\n"); unsafe { write(self.log, s.as_ptr(), s.len()); } }
    fn is(&self, p: usize, kind: &[(usize, usize, u64)], front: usize) -> bool { theirs().at(p).is_some_and(|(a, n)| p == a + front && kind.iter().all(|(o, s, v)| p.wrapping_add(*o) >= a && p.wrapping_add(*o) + s <= a + n && field(p.wrapping_add(*o), *s) == *v)) }
    /// Whether this is code, of the same kind as `like`.
    fn code(&self, p: usize, like: usize) -> bool { let f = &self.facts; !(f.codes.is_empty() && f.kin.is_empty()) && self.is(p, &f.codes, f.front) && self.piece(p).is_some_and(|x| x.1 >= f.size) && f.kin.iter().all(|o| w(p + o) == w(like + o)) }
    /// Whether this is a function.
    fn holds(&self, p: usize) -> bool { let f = &self.facts; !(f.holders.is_empty() && f.hkin.is_empty()) && self.is(p, &f.holders, f.hfront) && theirs().at(p).is_some_and(|(a, n)| f.hkin.iter().chain([&f.holder]).all(|o| p + o + 8 <= a + n)) && f.hkin.iter().zip(&self.hkin).all(|(o, v)| w(p + o) == *v) }
    /// The thing that begins here, if one does.
    fn begins(&self, q: usize) -> Option<(usize, usize)> { theirs().at(q).filter(|(a, _)| q == a + self.facts.front || self.facts.set && (q == a + self.facts.hfront || q == *a)).map(|(a, n)| (q, a + n - q)) }
    /// The thing that an address is inside of: where it starts and its size.
    fn piece(&self, q: usize) -> Option<(usize, usize)> { theirs().at(q).map(|(a, n)| if q >= a + self.facts.front { (a + self.facts.front, n - self.facts.front) } else { (a, n) }) }
    fn new_(&self, q: usize) -> bool { theirs().at(q).is_some_and(|x| self.fresh.contains(&x.0) || /* the interpreter had this put by, and used it again: something old cannot lead to something new */ self.facts.set && (x.0..x.0 + x.1.min(1 << 16) - 7).step_by(8).any(|a| theirs().at(w(a)).is_some_and(|y| self.fresh.contains(&y.0)))) }
    /// Notes every new piece of memory from now on, or stops to.
    fn note(&mut self, on: bool) { self.fresh.clear(); self.entered = 0; theirs().took = if on { Some(|p| { me().fresh.insert(p); }) } else { None }; if on { door().fetch_or(WATCH, SeqCst); } else { door().fetch_and(!WATCH, SeqCst); } }
    /// The instructions themselves: where they are and how much room they take.
    fn steps(&self, code: usize) -> (usize, usize) { let mut p = code; for o in self.facts.way.iter().rev() { p = w(p + o); } if self.facts.way.is_empty() { p += self.facts.start; } match self.cuts(code).iter().find(|c| c.0 == p) { Some(c) => *c, None => { let (a, n) = self.piece(p).unwrap_or((p, 0)); (p, a + n - p) } } }
    /// What code keeps in the same piece of memory as itself: the parts it points to, and first the code as such.
    fn cuts(&self, code: usize) -> Vec<(usize, usize)> { let Some((a, n)) = self.piece(code) else { return vec![] }; let k = self.facts.size; if a != code || n < k || k == 0 { return vec![(a, n)]; } let mut l: Vec<usize> = (0..k / 8).map(|i| w(code + i * 8)).filter(|q| *q >= code + k && *q < code + n).collect(); l.sort(); l.dedup(); if l.is_empty() { return vec![(a, n)]; } l.insert(0, code); (0..l.len()).map(|i| (l[i], l.get(i + 1).copied().unwrap_or(code + n) - l[i])).collect() }
    /// What a function's code is made of: everything that was put into memory while it was loaded and that running it can get to.
    fn look(&self, root: usize) -> Tree {
        let mut l: Tree = vec![]; let mut todo = vec![(root, 0)]; let mut of = HashMap::new(); let heads = |o: usize| self.facts.head.iter().any(|h| o >= h.0 && o < h.0 + h.1);
        while let Some((at, up)) = todo.pop() {
            if of.contains_key(&at) { continue; } of.insert(at, l.len()); let cuts = self.cuts(at); let mut inner = vec![]; let mut order: Vec<(usize, usize)> = vec![cuts[0]]; let mut from = vec![usize::MAX]; /* which field of the code led to each; 0 for things that stand on their own */ let mut own: Vec<Bit> = vec![]; let mut k = 0;
            while k < order.len() { let (p, n) = order[k]; let field = from[k]; k += 1; let mut to = vec![]; let new = self.new_(p);
                if new && field != 0 { for o in (0..n / 8).map(|i| i * 8).filter(|o| k != 1 || self.facts.needs.iter().any(|x| x == &(*o, 8))) { let v = w(p + o); let q = bare(v); let Some(x) = cuts.iter().find(|c| c.0 == q).copied().or_else(|| self.begins(q)) else { continue };
                    if self.code(q, root) { if self.new_(q) && q != at { inner.push(Inner { bit: k - 1, off: o, code: q }); } continue; }
                    // The next in one of the interpreter's own lists, which leads back to here.
                    if k != 1 && heads(o) && self.facts.head.iter().any(|h| (0..h.1 / 8).any(|i| h.0 + i * 8 != o && h.0 + i * 8 + 8 <= x.1 && w(q + h.0 + i * 8) == p)) { continue; }
                    let i = order.iter().position(|y| y.0 == q).unwrap_or_else(|| { order.push(x); from.push(if k == 1 { o } else if !self.facts.deep.contains(&field) && self.facts.things.iter().any(|t| t.0 == field && o % t.1 == t.2) { 0 } else { usize::MAX - 1 }); order.len() - 1 }); to.push((o, i)); } }
                own.push(Bit { at: p, bytes: bytes(p, if new { n } else { n.min(4096) }).to_vec(), to }); if order.len() > 100_000 { break; } }
            for i in inner.iter().rev() { todo.push((i.code, l.len())); } l.push(Code { at, own, inner, up }); }
        for c in &mut l { for i in &mut c.inner { i.code = of[&i.code]; } } l
    }
    /// Whether two pieces say the same. A pointer says what it points to. `field` is the field of the code that led here.
    fn same(&self, a: &Code, i: usize, b: &Code, j: usize, field: usize, thing: bool, deep: u32) -> bool {
        let (x, y) = (&a.own[i], &b.own[j]); if x.at != 0 && x.at == y.at { return true; } let all = self.facts.deep.contains(&field); let k = x.bytes.len().min(y.bytes.len()); if deep > 12 || x.bytes.len() != y.bytes.len() && (!all || x.bytes[k..].iter().chain(&y.bytes[k..]).any(|b| *b != 0)) { return false; } let hole = |c: &Code, bit: usize, o: usize| c.inner.iter().any(|n| n.bit == bit && n.off == o);
        (0..k / 8).map(|k| k * 8).all(|o| { let (p, q) = (&x.bytes[o..o + 8], &y.bytes[o..o + 8]); if p == q || !thing && hole(a, i, o) && hole(b, j, o) { return true; } if thing || all && self.facts.head.iter().any(|h| o + 8 > h.0 && o < h.0 + h.1) { return (o..o + 8).all(|k| x.bytes[k] == y.bytes[k] || self.facts.head.iter().any(|h| k >= h.0 && k < h.0 + h.1)); }
            let to = |b: &Bit| b.to.iter().find(|t| t.0 == o).map(|t| t.1); let t = !all && self.facts.things.iter().any(|t| t.0 == field && o % t.1 == t.2); p[6..] == q[6..] && matches!((to(x), to(y)), (Some(m), Some(n)) if self.same(a, m, b, n, field, t, deep + 1)) })
    }
    /// Whether two functions do the same: everything that running them needs is the same. The functions inside them are looked at on their own.
    fn alike(&self, a: &Code, b: &Code) -> bool { a.inner.len() == b.inner.len() && self.facts.needs.iter().all(|(o, n)| self.agree(a, b, *o, *n)) }
    fn agree(&self, a: &Code, b: &Code, o: usize, n: usize) -> bool { let (x, y) = (&a.own[0], &b.own[0]); let to = |b: &Bit| b.to.iter().find(|t| t.0 == o).map(|t| t.1); match (to(x), to(y)) { (Some(i), Some(j)) => self.same(a, i, b, j, o, false, 0), (None, None) => x.bytes[o..o + n] == y.bytes[o..o + n], _ => false } }
    fn deep(&self, a: &Tree, i: usize, b: &Tree, j: usize) -> bool { self.alike(&a[i], &b[j]) && a[i].inner.iter().zip(&b[j].inner).all(|(p, q)| self.deep(a, p.code, b, q.code)) }
    /// Which function of the new version each old one has become. The same ones are matched first, then the ones that are most alike, always in the order in which they are written down.
    /// Where there are as many as before, and being alike says something else than the place they are at, nothing is guessed: what was made of the old one keeps its code.
    fn pair(&self, a: &Tree, b: &Tree) -> Vec<Option<usize>> {
        let mut to = vec![None; a.len()]; to[0] = Some(0); let mut todo = vec![(0, 0)]; while let Some((i, j)) = todo.pop() {
            let (x, y): (Vec<usize>, Vec<usize>) = (a[i].inner.iter().map(|n| n.code).collect(), b[j].inner.iter().map(|n| n.code).collect()); let (n, m) = (x.len(), y.len());
            let near = |p: usize, q: usize| -> u32 { let (s, t) = (self.steps_of(&a[p]), self.steps_of(&b[q])); let k = s.iter().zip(t).take_while(|x| x.0 == x.1).count() + s.iter().rev().zip(t.iter().rev()).take_while(|x| x.0 == x.1).count(); 1 + (k * 900 / s.len().max(t.len()).max(1)).min(900) as u32 };
            let score: Vec<Vec<u32>> = x.iter().map(|p| y.iter().map(|q| if self.deep(a, *p, b, *q) { 1_000_000 } else { near(*p, *q) }).collect()).collect(); let mut best = vec![vec![0u32; m + 1]; n + 1];
            for p in (0..n).rev() { for q in (0..m).rev() { best[p][q] = (score[p][q] + best[p + 1][q + 1]).max(best[p + 1][q]).max(best[p][q + 1]); } }
            let (mut p, mut q) = (0, 0); while p < n && q < m { if best[p][q] == score[p][q] + best[p + 1][q + 1] { if to[x[p]].is_none() && (n != m || p == q || score[p][q] == 1_000_000) { to[x[p]] = Some(y[q]); todo.push((x[p], y[q])); } p += 1; q += 1; } else if best[p][q] == best[p + 1][q] { p += 1; } else { q += 1; } } } to
    }
    /// Where the instructions of a function are now.
    fn span(&self, c: &Code) -> (usize, usize) { match self.facts.way.last().and_then(|o| c.own[0].to.iter().find(|t| t.0 == *o)) { Some(t) => (c.own[t.1].at, c.own[t.1].bytes.len()), None => (c.at + self.facts.start, c.own[0].bytes.len() - self.facts.start.min(c.own[0].bytes.len())) } }
    fn steps_of<'a>(&self, c: &'a Code) -> &'a [u8] { match self.facts.way.last().and_then(|o| c.own[0].to.iter().find(|t| t.0 == *o)) { Some(t) => &c.own[t.1].bytes, None => &c.own[0].bytes[self.facts.start.min(c.own[0].bytes.len())..] } }

    /// Whether this call runs that code. The room for a call is used again and again, and what was there before may still be seen in it.
    fn runs(&self, call: usize, i: usize, codes: &[(usize, usize, (usize, usize))]) -> bool { if self.facts.runs.is_empty() { return true; } let mut p = call; for o in &self.facts.runs { match theirs().at(p + o) { Some((a, n)) if p + o + 8 <= a + n => p = w(p + o), _ => return false } } theirs().at(p + self.facts.holder).is_some() && codes.iter().any(|c| c.0 == i && c.1 == w(p + self.facts.holder)) }
    /// Which of these functions are in the middle of something: a call that runs or was paused keeps where it is, and that is inside the code.
    /// What only used to be a call is told apart by this: nothing leads to it any more.
    /// And the calls themselves, if the interpreter's way to keep them is known.
    fn running(&self, codes: &[(usize, usize, (usize, usize))]) -> (HashSet<usize>, Vec<(usize, usize)>) {
        let f = &self.facts; let mut spans: Vec<(usize, usize, usize)> = codes.iter().map(|(i, _, (p, n))| (*p, p + n, *i)).collect(); spans.sort(); let (lo, hi) = (spans.first().map_or(0, |s| s.0), spans.iter().map(|s| s.1).max().unwrap_or(0));
        let hit = |v: usize| -> Option<usize> { if v < lo || v > hi { return None; } let k = spans.partition_point(|s| s.0 <= v); (k > 0 && v < spans[k - 1].1).then(|| spans[k - 1].2) }; let own: HashSet<usize> = if f.way.is_empty() { HashSet::new() } else { codes.iter().flat_map(|c| (0..f.size / 8).map(|i| c.1 + i * 8)).collect() };
        let mut out = HashSet::new(); let mut calls: HashMap<usize, usize> = HashMap::new(); let mut size = 0;
        theirs().each(&mut |p, n| for a in (p..p + n - 7).step_by(8) { let v = w(a); if v >= lo && v <= hi { if let Some(i) = hit(v) { if own.contains(&a) { continue; } match f.at.first() { Some(o) if a >= p + o && !f.up.is_empty() => { if !self.runs(a - o, i, codes) { continue; } calls.insert(a - o, i); if a - o == p { size = n; } } _ => if out.insert(i) { why(|| format!("{i} is busy: {p:x} of {n} says so at {}", a - p)); } } } } });
        if f.up.is_empty() { let here = 0usize; let mut a = &here as *const usize as usize & !7; while a < bottom() { if let Some(i) = hit(w(a)) { if out.insert(i) { why(|| format!("{i} is busy: the stack says so")); } } a += 8; } }
        if calls.is_empty() { return (out, vec![]); } if calls.keys().any(|c| theirs().at(*c).is_none_or(|x| x.0 != *c)) { let l = self.inside(&calls, &mut out); return (out, l); }
        // From everything that points to a call, other than the calls themselves, up to who called it, and so on.
        let (up, down) = (f.up[0], f.down.first().copied().unwrap_or(usize::MAX)); let mut seen: HashSet<usize> = HashSet::new(); let looks = |c: usize| calls.contains_key(&c) || theirs().at(c).is_some_and(|(p, n)| p == c && n == size);
        theirs().each(&mut |p, n| { let call = n == size && looks(p); for a in (p..p + n - 7).step_by(8) { let mut c = w(a); if !theirs().has(c) || !looks(c) { continue; } if call && (a - p == up || a - p == down) || down != usize::MAX && w(c + up) == a.wrapping_sub(down) { continue; } if calls.contains_key(&c) { why(|| format!("a call of {} at {c:x} is known to {p:x} of {n} at {}", calls[&c], a - p)); } while looks(c) && seen.insert(c) { c = w(c + up); } } });
        let mut l = vec![]; for (c, i) in calls { if seen.contains(&c) { out.insert(i); l.push((c, i)); } } (out, l)
    }

    /// The variables from around it that a function uses, by name.
    fn names(&self, c: &Code) -> Option<Vec<usize>> { let ((o, s), (f, a, k)) = (self.facts.counts?, self.facts.names?); let b = &c.own[0].bytes; let int = |o: usize, s: usize| b[o..o + s].iter().rev().fold(0usize, |n, x| n << 8 | *x as usize); let n = int(o, s); if n == 0 { return Some(vec![]); } let l = &c.own[c.own[0].to.iter().find(|t| t.0 == f)?.1].bytes; let from = a + (if k < 0 { n } else { int(k as usize, 4) }).checked_sub(n)? * 8; (0..n).map(|i| l.get(from + i * 8..from + i * 8 + 8).map(|b| usize::from_le_bytes(b.try_into().unwrap()))).collect() }
    /// Whether what a function was given is what its new version would have been given: the same names, and each means the variable of the same function.
    fn takes_same(&self, old: &Tree, i: usize, new: &Tree, j: usize, to: &[Option<usize>]) -> bool {
        let (Some(x), Some(y)) = (self.names(&old[i]), self.names(&new[j])) else { return to[old[i].up] == Some(new[j].up) && self.alike(&old[old[i].up], &new[new[j].up]) }; if x != y { return false; }
        x.iter().all(|v| { let (mut a, mut b) = (old[i].up, new[j].up); loop { if to[a] != Some(b) { return false; } let (Some(p), Some(q)) = (self.names(&old[a]), self.names(&new[b])) else { return false }; match (p.contains(v), q.contains(v)) { (false, false) => return true, (true, true) if a != 0 && b != 0 => { a = old[a].up; b = new[b].up; } _ => return false } } })
    }
    /// Whether a call is kept at this place, of any function at all: it leads to a function, and keeps a place in code.
    fn call(&self, c: usize) -> bool { let f = &self.facts; let Some((a, n)) = theirs().at(c) else { return false }; let far = f.at[0].max(f.up[0]).max(f.runs.first().map_or(0, |x| *x)); if c + far + 8 > a + n || !theirs().has(w(c + f.at[0])) { return false; } let mut p = c; for o in &f.runs { p = w(p + o); if !theirs().has(p) { return false; } } self.holds(p) && theirs().at(w(c + f.at[0])).is_some_and(|(a, _)| f.kin.iter().zip(&self.kin).all(|(o, v)| w(a + f.front + o) == *v)) }
    /// The same for calls that are kept one behind the other in a big piece, or as a part of something else.
    fn inside(&self, calls: &HashMap<usize, usize>, out: &mut HashSet<usize>) -> Vec<(usize, usize)> {
        let up = self.facts.up[0]; let mut seen: HashSet<usize> = HashSet::new(); let here = 0usize; let here = &here as *const usize as usize & !7; let end = bottom();
        let mut look = |from: usize, to: usize, heap: bool| for a in (from..to.saturating_sub(7)).step_by(8) { let v = w(a); if v % 8 != 0 || !theirs().has(v) || theirs().at(v).is_none_or(|x| x.0 == v) || !self.call(v) || heap && a >= up + from && self.call(a - up) { continue; }
            let mut c = v; let mut n = 0; while c != 0 && n < 1 << 20 { n += 1; if theirs().has(c) { if !seen.insert(c) { break; } c = w(c + up); } else if c >= here && c + up + 8 <= end { c = w(c + up); } else { match safe(c + up) { Some(x) => c = x, None => break } } } };
        theirs().each(&mut |p, n| look(p, p + n, true)); let (d, e) = (&raw const __data_start as usize, &raw const _end as usize); look((d + 7) & !7, e, false); look(here, end, false);
        // One that nobody called and that still says what it runs is paused.
        for (c, i) in calls { if seen.contains(c) || w(c + up) == 0 { why(|| format!("{i} is busy: its call at {c:x} is {}", if seen.contains(c) { "running" } else { "paused" })); out.insert(*i); } } calls.iter().filter(|(c, _)| seen.contains(c) && w(**c + up) != 0).map(|x| (*x.0, *x.1)).collect()
    }

    /// The new version of a file has just been loaded, and none of it has run. Puts it in the place of the old one, if that can be done now.
    fn update(&mut self, file: usize, only: Option<usize>, new: Tree, text: Vec<u8>, commit: bool) {
        let mut out = Outcome { loaded: true, ..Default::default() }; let mut rest = std::mem::take(&mut self.files[file].trees); let at = only.unwrap_or(0); let trees: Vec<Tree> = match only { Some(t) => vec![rest.remove(t)], None => std::mem::take(&mut rest) }; let mut back = |me: &mut Self, l: Vec<Tree>| { for (i, t) in l.into_iter().enumerate() { rest.insert(at + i, t); } me.files[file].trees = std::mem::take(&mut rest); }; let mut plans = vec![]; let mut turns: Vec<Turn> = vec![];
        let this = &*self; let live: Vec<(usize, usize, (usize, usize))> = trees.iter().enumerate().flat_map(|(t, l)| l.iter().enumerate().filter(|c| c.1.at != 0).map(move |(i, c)| (t << 32 | i, c.at, this.span(c)))).collect(); let (busy, calls) = self.running(&live); for (t, old) in trees.iter().enumerate() { let to = self.pair(old, &new); for (i, c) in old.iter().enumerate() { let d: Vec<usize> = to[i].map_or(vec![], |j| self.facts.needs.iter().filter(|(o, n)| !self.agree(c, &new[j], *o, *n)).map(|x| x.0).collect()); why(|| format!("{i} at {:x} is {:?}, differs at {d:?}, inner {} {:?}, busy {}", c.at, to[i], c.inner.len(), to[i].map(|j| new[j].inner.len()), busy.contains(&(t << 32 | i)))); } }
        for (t, old) in trees.iter().enumerate() {
            let to = self.pair(old, &new); let mut put = vec![false; old.len()]; out.top |= !self.alike(&old[0], &new[0]); let mut keep: Vec<(usize, usize, usize)> = vec![];
            if out.top && busy.contains(&(t << 32)) && old[0].at != 0 { match self.turn(old, 0, &new, 0, &to, &calls.iter().filter(|c| c.1 == t << 32).map(|c| c.0).collect::<Vec<_>>()) { Ok((mut l, past)) => { turns.append(&mut l); put[0] = true; out.changed += 1; out.top = past; } Err((e, c, l)) => { why(|| format!("the file itself cannot go on in its new code now: {e}")); out.says.get_or_insert(e); if !l.is_empty() { self.aim.push((c, self.span(&old[0]), l)); out.waits += 1; } } } }
            for i in 1..old.len() { let Some(j) = to[i] else { continue }; if old[i].at == 0 { continue; } let (a, b) = (&old[i], &new[j]); let changed = !self.alike(a, b); if busy.contains(&(t << 32 | i)) { if !changed { continue; } match self.turn(old, i, &new, j, &to, &calls.iter().filter(|c| c.1 == t << 32 | i).map(|c| c.0).collect::<Vec<_>>()) { Ok((mut l, _)) => turns.append(&mut l), Err((e, c, l)) => { why(|| format!("{i} cannot go on in its new code now: {e}")); out.says.get_or_insert(e); if c != 0 { self.aim.push((c, self.span(&old[i]), l)); } out.waits += 1; continue; } } } put[i] = true; if changed { out.changed += 1; } }
            // A function that is made from code takes along what the code says it should. What is there already has to be what the new version would have taken.
            for i in 1..old.len() { let Some(j) = to[i].filter(|_| put[i] || put[old[i].up] && old[i].at != 0) else { continue }; let (a, b) = (&old[i], &new[j]);
                if self.facts.set { if !put[i] { continue; } if let Some((o, n)) = self.facts.counts { let (x, y) = (&a.own[0].bytes[o..o + n], &b.own[0].bytes[o..o + n]); if x != y || !self.takes_same(old, i, &new, j, &to) { out.cannot.push("a function uses other variables from around it than before".into()); } } continue; }
                for o in &self.facts.makes { let n = self.facts.needs.iter().find(|x| x.0 == *o).map_or(8, |x| x.1); if self.agree(a, b, *o, n) { continue; }
                let find = |c: &Code| c.own[0].to.iter().find(|t| t.0 == *o).map(|t| t.1); let same = match (find(a), find(b)) { (Some(p), Some(q)) => { let (x, y) = (&a.own[p], &b.own[q]); x.bytes.len() == y.bytes.len() && x.to.len() == y.to.len() && x.to.iter().zip(&y.to).all(|(m, n)| m.0 == n.0 && (x.bytes[m.0..m.0 + 8] == y.bytes[n.0..n.0 + 8] || self.same(a, m.1, b, n.1, *o, true, 0))) } _ => false };
                // It takes the same things, and only finds them somewhere else: as long as the function around it is the old one, they are where they were.
                if same { if put[i] != put[old[i].up] { let (p, q) = (find(a).unwrap(), find(b).unwrap()); for k in (0..a.own[p].bytes.len()).step_by(8) { if !a.own[p].to.iter().any(|t| t.0 == k) { let (x, y) = (a.own[p].at + k, b.own[q].at + k); keep.push(if put[i] { (y, x, j) } else { (x, y, i) }); } } } } else { out.cannot.push(format!("a function uses other variables from around it than before")); } } }
            plans.push((to, put, keep));
        }
        let kept: Vec<(usize, usize)> = plans.iter().flat_map(|p| &p.2).map(|k| (k.0, w(k.1))).collect();
        if self.facts.still {
            // Nobody else may know the new code yet, except for the interpreter's own lists.
            let mine: HashSet<usize> = new.iter().map(|c| c.at).collect(); let slots: HashSet<usize> = new.iter().flat_map(|c| c.inner.iter().map(|n| c.slot(n))).collect(); let (lo, hi) = (*mine.iter().min().unwrap(), *mine.iter().max().unwrap()); let mut odd = vec![];
            theirs().each(&mut |p, n| for a in (p..p + n - 7).step_by(8) { let v = bare(w(a)); if v < lo || v > hi || v == new[0].at || !mine.contains(&v) || slots.contains(&a) || self.listed(p, n, a) { continue; } odd.push((a - p, n)); }); out.unknown = odd.len(); if !odd.is_empty() { why(|| format!("points to new code: {odd:?}")); }
            if !commit || out.waits > 0 || out.unknown > 0 || !out.cannot.is_empty() { back(self, trees); self.out = out; return; }
            let swap = |a: usize, b: usize, n: usize| unsafe { std::ptr::swap_nonoverlapping(a as *mut u8, b as *mut u8, n) }; let old = &trees[0]; let (to, put, _) = &plans[0]; let size = self.facts.size; let front = self.facts.front; let mut last = vec![];
            for i in (0..old.len()).filter(|i| put[*i]) { let (p, n) = (old[i].at, new[to[i].unwrap()].at); for o in 0..size { if !self.facts.head.iter().any(|h| o >= h.0 && o < h.0 + h.1) { swap(p + o, n + o, 1); } } let (x, y) = (p - front, n - front); let (bx, by) = (self.body.remove(&x).unwrap_or(x), self.body.remove(&y).unwrap_or(y)); if by != x { self.body.insert(x, by); } if bx != y { self.body.insert(y, bx); } out.holders += 1;
                // The functions inside stay who they are.
                let (a, b) = (&old[i], &new[to[i].unwrap()]); for m in &a.inner { if let Some(q) = to[m.code].and_then(|j| b.inner.iter().find(|q| q.code == j)) { last.push((if m.bit == 0 { n + m.off } else { a.slot(m) }, if q.bit == 0 { p + q.off } else { b.slot(q) })); } } }
            for (a, b) in last { swap(a, b, 8); }
        } else if self.facts.set {
            // Functions that somebody holds get the new code, by the interpreter's own doing. Where code that stays leads to code that goes,
            // the two change places, so that the interpreter goes on knowing how often each is used.
            let (old, (to, put, _)) = (&trees[0], &plans[0]); let goes: HashMap<usize, usize> = (1..old.len()).filter(|i| put[*i]).map(|i| (old[i].at, new[to[i].unwrap()].at)).collect(); let (lo, hi) = (goes.keys().min().copied().unwrap_or(0), goes.keys().max().copied().unwrap_or(0)); let mut found = vec![];
            theirs().each(&mut |p, n| { let h = p + self.facts.hfront; let a = h + self.facts.holder; if a + 8 > p + n { return; } let v = w(a); if v < lo || v > hi || v == 0 { return; } if let Some(c) = goes.get(&v) { if self.holds(h) { found.push((h, *c)); } } });
            if !commit || out.waits > 0 || !out.cannot.is_empty() { back(self, trees); self.out = out; return; } let mut turn = vec![];
            for (u, c) in old.iter().enumerate().filter(|x| x.1.at != 0) { for m in &c.inner { let i = m.code; let Some(q) = to[u].zip(to[i]).and_then(|(v, j)| new[v].inner.iter().find(|q| q.code == j).map(|q| new[v].slot(q))) else { continue }; if put[u] != put[i] && old[i].at != 0 { turn.push((c.slot(m), q)); } } }
            for (a, b) in turn { unsafe { std::ptr::swap(a as *mut usize, b as *mut usize); } } out.holders = found.len(); for (h, c) in found { unsafe { midair_set(h, c); } if w(h + self.facts.holder) != c { self.say("{\"error\":\"a function would not take its new code\"}"); } }
        } else {
            // Everything in memory that points to code that goes: functions that somebody holds, functions around it, and the interpreter's own lists.
            let mut to: HashMap<usize, (usize, usize)> = HashMap::new(); let mut slots: HashMap<usize, usize> = HashMap::new(); let mut last: Vec<(usize, usize, usize)> = vec![];
            for (old, (pairs, put, _)) in trees.iter().zip(&plans) { for (i, c) in old.iter().enumerate() { if put[i] { to.insert(c.at, (new[pairs[i].unwrap()].at, i)); } if c.at != 0 { for n in &c.inner { slots.insert(c.slot(n), c.at); } }
                // A function that is in the middle of something stays, also for a new version of the function around it.
                if c.at != 0 && i > 0 && !put[i] && put[c.up] { if let (Some(j), Some(u)) = (pairs[i], pairs[c.up]) { if let Some(n) = new[u].inner.iter().find(|n| n.code == j) { last.push((new[u].slot(n), new[u].at, c.at)); } } } } }
            let (lo, hi) = (to.keys().min().copied().unwrap_or(0), to.keys().max().copied().unwrap_or(0)); let mut found = vec![]; let mut odd = vec![];
            if !to.is_empty() { theirs().each(&mut |p, n| for a in (p..p + n - 7).step_by(8) { let v = w(a); if v < lo || v > hi { continue; } let Some((c, _)) = to.get(&v) else { continue }; if a == p + self.facts.holder && self.holds(p) { found.push((a, p, *c)); } else if let Some(h) = slots.get(&a) { if !to.contains_key(h) { found.push((a, *h, *c)); } } else if !self.listed(p, n, a) { odd.push((a - p, field(p + 8, 1))); } }); }
            out.unknown = odd.len(); if !odd.is_empty() { why(|| format!("points to code that goes: {odd:?}")); }
            if !commit || out.waits > 0 || out.unknown > 0 || !out.cannot.is_empty() { back(self, trees); self.out = out; return; }
            for (_, _, keep) in &plans { for (at, from, _) in keep { unsafe { *(*at as *mut usize) = w(*from); } } } out.holders = found.len(); last.extend(found); for (at, holder, code) in last { unsafe { *(at as *mut usize) = code; midair_after(holder, code); } }
            if plans.iter().any(|p| p.1[0]) { self.mend = Some((self.span(&new[0]).0, self.steps_of(&new[0]).to_vec())); }
            out.turned = turns.len(); self.go(turns, &trees);
        }
        // From here on, this is the version that is there: what was put in has the insides of the new one, everything else is as it was.
        let mut trees: Vec<Tree> = trees.iter().zip(&plans).map(|(old, (to, put, _))| { let mut l: Tree = vec![]; let mut todo = vec![(Some(0), Some(0), 0, 0)]; while let Some((i, j, up, k)) = todo.pop() { let me = l.len(); if me > 0 { let u: &mut Code = &mut l[up]; u.inner[k].code = me; }
            let stays = i.filter(|i: &usize| !put[*i]); let mut c = match (stays, j) { (Some(i), _) => old[i].clone(), (None, Some(j)) => { let mut c = new[j].clone(); if let (Some(i), true) = (i, self.facts.still) { c.at = old[i].at; c.own[0].at = c.at; } c } _ => unreachable!() }; c.up = up;
            for (k, n) in c.inner.iter().enumerate().rev() { todo.push(match stays { Some(_) => (Some(n.code), to[n.code], me, k), None => (i.and_then(|i| old[i].inner.iter().find(|m| to[m.code] == Some(n.code))).map(|m| m.code), Some(n.code), me, k) }); } l.push(c); } l }).collect(); for c in trees.iter_mut().flatten() { for b in &mut c.own { for (a, v) in &kept { if b.at != 0 && *a >= b.at && a + 8 <= b.at + b.bytes.len() { b.bytes[a - b.at..a - b.at + 8].copy_from_slice(&v.to_le_bytes()); } } } } trees.iter().for_each(|t| self.mind(t));
        back(self, trees); if only.is_none_or(|t| t + 1 == self.files[file].trees.len()) { self.files[file].text = text; } self.out = out;
    }
    /// Whether two things that code keeps are the same: the field that leads there, how far in. `to`: which function has become which.
    fn one(&self, a: &Code, b: &Code, to: &[Option<usize>], x: (u64, i64), y: (u64, i64)) -> bool {
        if x.0 != y.0 { return false; } let f = x.0 as usize; let find = |c: &Code| c.own[0].to.iter().find(|t| t.0 == f).map(|t| t.1); let (Some(i), Some(j)) = (find(a), find(b)) else { return false }; let (Ok(p), Ok(q)) = (usize::try_from(x.1), usize::try_from(y.1)) else { return false }; let (v, w) = (&a.own[i], &b.own[j]); if p + 8 > v.bytes.len() || q + 8 > w.bytes.len() { return false; }
        let hole = |c: &Code, bit: usize, o: usize| c.inner.iter().find(|n| n.bit == bit && n.off == o).map(|n| n.code); match (hole(a, i, p), hole(b, j, q)) { (Some(m), Some(n)) => return to[m] == Some(n), (None, None) => {} _ => return false } if v.bytes[p..p + 8] == w.bytes[q..q + 8] { return true; }
        let at = |b: &Bit, o: usize| b.to.iter().find(|t| t.0 == o).map(|t| t.1); let t = self.facts.things.iter().any(|t| t.0 == f && p % t.1 == t.2); matches!((at(v, p), at(w, q)), (Some(m), Some(n)) if self.same(a, m, b, n, f, t, 1))
    }
    fn extra(&self, c: &Code) -> u64 { self.extra.get(&c.at).copied().unwrap_or(0) }
    /// Makes room for more slots than the code asks for, before it is called for the first time.
    fn wide(&mut self, t: &mut Tree) {
        let (Some((o, n)), Some(k)) = (self.facts.room, &self.facts.book) else { return }; let max = if n >= 8 { u64::MAX >> 1 } else { (1 << (8 * n)) - 1 }; let most = max - max / 8; let mut l = vec![];
        for (i, c) in t.iter().enumerate() { let v = field(c.at + o, n); let more = MORE.min(most.saturating_sub(v)); if more == 0 || i > 0 && !self.words(k, c).is_ok_and(|l| l.iter().enumerate().any(|(i, x)| x.next.iter().any(|n| n.1 <= i))) { self.extra.remove(&c.at); continue; } l.push((i, v, more)); }
        for (i, v, more) in l { let b = &(v + more).to_le_bytes()[..n]; let c = &mut t[i]; put(c.at + o, b); c.own[0].bytes[o..o + n].copy_from_slice(b); self.extra.insert(c.at, more); }
    }
    /// The instructions of some code, and what each of them means.
    fn words(&self, k: &Book, c: &Code) -> Result<Vec<Ins>, String> {
        k.read(Text { at: self.span(c).0 as u64, is: self.steps_of(c), more: Some(&|p, n| { let a = match p { Ok((f, o)) => (w(c.at + f as usize) as i64 + o) as usize, Err(a) => a as usize }; let (b, m) = theirs().at(a)?; (a + n <= b + m).then(|| (field(a, n), b + m - a - n)) }) })
    }
    /// How calls that are in the middle of a function go on in its new version, if they can right now. Also: whether something was changed that only happens at the start.
    fn turn(&self, old: &Tree, i: usize, new: &Tree, j: usize, to: &[Option<usize>], calls: &[usize]) -> Result<(Vec<Turn>, bool), (String, usize, Vec<u64>)> {
        let no = |s: &str| (s.to_string(), 0, vec![]); let f = &self.facts; let k = f.book.as_ref().ok_or_else(|| no("what its instructions mean is not known"))?; if calls.is_empty() || f.at.is_empty() { return Err(no("where it is right now is not known")); } let (a, b) = (&old[i], &new[j]); let (x, y) = (self.span(a), self.span(b));
        let _ = y; let (l, m): (Vec<Ins>, Vec<Ins>) = (self.words(k, a).map_err(|e| no(&e))?, self.words(k, b).map_err(|e| no(&e))?); let line = carry::align(&l, &m, &|p, q| self.one(a, b, to, p, q)); let mut out = vec![]; let mut late = false;
        for &call in calls { let at = (w(call + f.at[0]) as i64 - k.saved.2) as u64; let p = l.iter().position(|x| x.state[k.pc] == at).ok_or_else(|| no("it is somewhere that nothing leads to"))?; let (q, ways) = { let pinned = |s: carry_::Slot, o: u8, n: u8| f.runs.first().zip(f.base.get(s.0 as usize).copied().flatten()).is_none_or(|(r, b)| field((w(call + r) as i64 + b + s.1 as i64 * k.frames[s.0 as usize].1) as usize + o as usize, n as usize) != 0);
            let mine = std::cell::OnceCell::new(); let held = |s: carry_::Slot| { let l: &HashSet<usize> = mine.get_or_init(|| { let Some((r, Some(b))) = f.runs.first().zip(f.base.first().copied()) else { return HashSet::new() }; let (lo, hi) = ((w(call + r) as i64 + b) as usize, (w(call + r) as i64 + b + 4096 * k.frames[0].1) as usize); let mut l = HashSet::new(); theirs().each(&mut |p, n| for a in (p..p + n - 7).step_by(8) { let v = w(a); if v >= lo && v < hi { l.insert(v); } }); l }); match f.runs.first().zip(f.base.get(s.0 as usize).copied().flatten()) { Some((r, b)) if s.0 == 0 => l.contains(&((w(call + r) as i64 + b + s.1 as i64 * k.frames[0].1) as usize)), _ => true } }; let seen = carry::Seen { pinned: &pinned, held: &held }; match carry::carry(&l, &m, &line, p, &seen) { Ok(x) => x, Err(e) => { let end = now() + 30_000_000; let l2 = carry::places(&l, &m, &line, p, &seen, &mut || now() < end); why(|| format!("it could be taken over at {} of {} places", l2.len(), l.len())); why(|| format!("old: it is at {p}{}new:{}{}", shown(&l), shown(&m), (0..l.len()).filter(|i| !l[*i].next.is_empty()).fold(String::new(), |o, i| match carry::carry(&l, &m, &line, i, &seen) { Ok(_) => o, Err(e) => o + &format!("place {i}: {e}\n") }))); return Err((e, call, l2.into_iter().map(|i| l[i].state[k.pc]).collect())); } } }; late |= carry::past(&m, &line, q);
            // Its room was made when it was called.
            let had = match f.room { Some((o, n)) => { let was = field(a.at + o, n); let v = self.rooms.get(&call).filter(|r| r.0 == a.at).map_or(was, |r| was.min(r.1)); if field(b.at + o, n) - self.extra(b) > v { return Err(no("it needs more room than it has")); } Some((b.at, v)) } None => { for i in 0..k.frames.len() as u8 { if carry::room(&m, i) > carry::room(&l, i) { return Err(no("it needs more room than it has")); } } None } };
            let set = |i: usize| -> Vec<(usize, u64)> { k.known.iter().chain([&k.pc]).map(|c| (*c, m[i].state[*c])).collect() }; let ways: Vec<_> = ways.into_iter().map(|w| (l[w.from].state[k.pc], set(w.to), w.slots.into_iter().filter(|s| s.0 != s.1).collect::<Vec<_>>())).collect();
            if ways.iter().any(|w| !w.2.is_empty()) { why(|| format!("slots change places: {:?}", ways.iter().map(|w| &w.2).collect::<Vec<_>>())); }
            out.push(Turn { call, from: vec![x], ways: std::iter::once((at, vec![(k.pc, m[q].state[k.pc])], vec![])).chain(ways).collect(), room: had }); }
        Ok((out, late))
    }
    /// The new code is in place. Calls that were in the middle of the old one go on in it from their next instruction on.
    fn go(&mut self, l: Vec<Turn>, trees: &[Tree]) {
        if l.is_empty() { return; } for t in trees { for c in t { for b in &c.own { if let Some((a, _)) = theirs().at(b.at) { self.pins.insert(a); theirs().watch(a); } } } } theirs().gave = Some(|p| me().gone(p)); let (at, more) = (self.facts.at[0], self.facts.book.as_ref().unwrap().saved.2);
        for mut t in l { let now = t.ways.remove(0); unsafe { *((t.call + at) as *mut usize) = (now.1[0].1 as i64 + more) as usize; } if let Some(r) = t.room { self.rooms.insert(t.call, r); }
            // It may not even have got to the version before this one.
            match self.turns.iter_mut().find(|x| x.call == t.call) { Some(o) => { o.from.extend(&t.from); let pc = self.facts.book.as_ref().unwrap().pc; o.ways = std::mem::take(&mut o.ways).into_iter().filter_map(|(p, st, s)| { let here = st.iter().find(|x| x.0 == pc)?.1; let n = t.ways.iter().find(|w| w.0 == here)?; let was = |x: carry_::Slot| s.iter().find(|m| m.0 == x).map_or(x, |m| m.1); let mut l: Vec<_> = n.2.iter().map(|(a, b)| (*a, was(*b))).collect(); l.extend(s.iter().filter(|m| !n.2.iter().any(|x| x.0 == m.0)).copied()); Some((p, n.1.clone(), l)) }).collect(); } None => self.turns.push(t) } }
        door().fetch_or(TURN, SeqCst);
    }
    /// A call is about to go on. If it is one of those that get new code, it goes on there. Says whether the state is another one now.
    fn turned(&mut self, st: *mut u64) -> bool {
        let Some(k) = &self.facts.book else { return false }; let get = |i: usize| unsafe { *st.add(i) }; let call = (get(k.saved.0) as i64 + k.saved.1) as usize - self.facts.at[0]; let Some(i) = self.turns.iter().position(|t| t.call == call) else { return false }; let pc = get(k.pc);
        let t = &self.turns[i]; let old = t.ways.iter().find(|w| w.0 == pc); let way = old.or_else(|| t.ways.iter().find(|w| w.1.iter().any(|x| x.0 == k.pc && x.1 == pc))); let mut done = false;
        if let Some((_, state, slots)) = way { let place = |s: carry_::Slot| { let (r, n) = k.frames[s.0 as usize]; (get(r) as i64 + s.1 as i64 * n) as usize }; let l: Vec<(usize, Vec<u8>)> = slots.iter().map(|(a, b)| (place(*a), bytes(place(*b), k.frames[b.0 as usize].1 as usize).to_vec())).collect(); if !l.is_empty() { // Variables that functions inside it use are pointed to.
                let to: HashMap<usize, usize> = slots.iter().map(|(a, b)| (place(*b), place(*a))).collect(); let (lo, hi) = (*to.keys().min().unwrap(), *to.keys().max().unwrap()); let mut l = vec![]; theirs().each(&mut |p, n| for a in (p..p + n - 7).step_by(8) { let v = w(a); if v >= lo && v <= hi { if let Some(n) = to.get(&v) { l.push((a, *n)); } } }); why(|| format!("{} pointers to slots go along", l.len())); for (a, v) in l { unsafe { *(a as *mut usize) = v; } } }
            for (a, b) in l { put(a, &b); } if old.is_some() { for (c, v) in state { unsafe { *st.add(*c) = *v; } } done = true; } why(|| format!("a call at {call:x} goes on in its new code")); }
        else if t.from.iter().any(|(p, n)| (pc as usize).wrapping_sub(*p) < *n + 16) { self.say("{\"error\":\"a running function did not go on where it should\"}"); }
        self.turns.remove(i); if self.turns.is_empty() { door().fetch_and(!TURN, SeqCst); self.pins.clear(); for p in std::mem::take(&mut self.left) { unsafe { theirs().give(p); } } } done
    }
    /// Whether this place is part of a list that the interpreter keeps for itself.
    fn listed(&self, p: usize, n: usize, a: usize) -> bool { let o = a.wrapping_sub(self.piece(a).map_or(p, |x| x.0)); self.facts.links.iter().any(|l| l.1 == o && n + 16 > l.0) }

    /// Lets the interpreter load a file once more, the way it loaded its program.
    fn load(&mut self, path: &str, text: Vec<u8>, task: Task) {
        let name = CString::new(path).unwrap(); let was = w(self.slot); /* what says the name of another file is what its own code says it with */ let by = if !self.thing { name.as_ptr() as usize } else if says(was + self.facts.name.unwrap().0).as_deref() == Some(path) { was } else { match self.files.iter().filter(|f| f.path == path).flat_map(|f| &f.trees).flatten().find(|c| c.at != 0) { Some(c) => w(c.at + self.facts.name.unwrap().1), None => return } }; let kept = self.opening.take(); self.give = Some((name.clone(), text)); self.task = Some(task); self.out = Outcome::default(); self.note(true);
        unsafe { midair_name = by; *(self.slot as *mut usize) = by; midair_again(); *(self.slot as *mut usize) = was; } if let Some((p, b)) = self.mend.take() { put(p, &b); } self.note(false); self.ready = None; self.give = None; self.task = None; self.opening = kept;
    }
    /// Where every running function is right now, the outermost first.
    fn now(&self, r: &Round) -> Vec<(usize, usize)> {
        let is = |v: usize| { let k = r.spans.partition_point(|s| s.0 <= v); k > 0 && v < r.spans[k - 1].1 }; if !self.facts.up.is_empty() { return r.calls.iter().map(|c| (*c, w(c + self.facts.at[0]))).filter(|x| is(x.1)).collect(); }
        let here = 0usize; let mut l = vec![]; let mut a = bottom() & !7; let end = &here as *const usize as usize; while a > end { let v = w(a); if is(v) { l.push((a, v)); } a -= 8; } l
    }
    /// Whether the program is between two rounds. A function that was further on the last time has started over; where nothing at all has
    /// moved, the same step is being done again. What counts is the outermost place where that happens.
    fn between(&mut self, t: u64, deep: usize) -> bool {
        let Some(mut r) = self.round.take() else {
            let codes: Vec<(usize, usize, (usize, usize))> = self.files.iter().flat_map(|f| &f.trees).flatten().filter(|c| c.at != 0).map(|c| (0, c.at, self.span(c))).collect(); let mut spans: Vec<(usize, usize)> = codes.iter().map(|c| (c.2 .0, c.2 .0 + c.2 .1)).collect(); spans.sort();
            let mut calls: Vec<usize> = if self.facts.up.is_empty() { vec![] } else { self.running(&codes).1.into_iter().map(|x| x.0).collect() }; let far = |c: &usize| { let mut c = *c; let mut n = 0; while c != 0 && n < 1 << 20 { match safe(c + self.facts.up[0]) { Some(x) => c = x, None => break } n += 1; } n }; calls.sort_by_cached_key(far);
            let mut r = Round { since: t, spans, calls, last: vec![], deep, best: self.best.unwrap_or(isize::MIN) }; r.last = self.now(&r); let none = r.last.is_empty(); why(|| format!("waits for the next round; {} functions are running", r.last.len())); self.round = Some(r); return none };
        let now = self.now(&r); let index = |i: usize| if self.facts.up.is_empty() { now[i].0 as isize } else { -(i as isize) }; let first = (0..now.len().min(r.last.len())).find(|i| now[*i] != r.last[*i]);
        let at = match first { Some(i) if now[i].0 == r.last[i].0 && now[i].1 < r.last[i].1 && { let k = r.spans.partition_point(|s| s.0 <= now[i].1); r.last[i].1 < r.spans[k - 1].1 } => Some(index(i)), None if now.len() == r.last.len() && deep == r.deep => Some(if self.facts.up.is_empty() { deep as isize } else { -(now.len() as isize) }), _ => None };
        if let Some(a) = at { r.best = r.best.max(a); } let go = at.is_some_and(|a| a >= r.best && (self.best.is_some() || t > r.since + 40_000_000)); let late = t > r.since + 1_000_000_000; self.best = if late { None } else if go { Some(r.best) } else { self.best }; let go = go || late; why(|| format!("between: {at:?} best {} go {go}: {:x?} after {:x?}", r.best, now, r.last)); r.last = now; r.deep = deep; self.round = Some(r); go
    }
    /// Whether every running function that an update has to wait for is now somewhere where it can go on in its new code.
    fn aimed(&self) -> bool { self.aim.iter().all(|(c, s, l)| { let v = w(c + self.facts.at[0]); v.wrapping_sub(s.0) > s.1 || l.contains(&((v as i64 - self.facts.book.as_ref().unwrap().saved.2) as u64)) }) }
    /// A safe moment: the interpreter is about to call something that could load files itself.
    fn rest(&mut self) {
        let t = now(); if t < self.again { return; } let here = 0usize; let deep = &here as *const usize as usize; let main = self.files.first().map(|f| f.path.clone()); let Some(main) = main.filter(|_| self.slot != 0) else { return }; if !self.aim.is_empty() && self.round.is_none() { if !self.aimed() { return; } } else if self.round.is_some() && !self.between(t, deep) { return; }
        if self.since == 0 { self.since = t; } door().fetch_and(!SAVED, SeqCst); let list: Vec<(usize, Vec<u8>)> = self.files.iter().enumerate().filter_map(|(i, f)| whole(&f.path).filter(|t| !f.text.eq(t) && f.bad.as_ref() != Some(t)).map(|t| (i, t))).collect(); if list.is_empty() { self.aim.clear(); self.since = 0; self.tries = 0; self.round = None; return; }
        if self.aim.is_empty() && self.round.is_none() && !self.between(t, deep) { door().fetch_or(SAVED, SeqCst); return; } self.round = None; self.aim.clear();
        if self.empty.is_empty() { self.load(&main, vec![], Task::Empty); if self.empty.is_empty() { self.say("{\"error\":\"an empty program could not be loaded\"}"); return; } }
        // The versions of a file are known by their place in the list from here on. Loading one can make the program give another one back: none is taken out before the next time.
        for f in &mut self.files { f.trees.retain(|t| t.iter().any(|c| c.at != 0)); } let held = self.files.iter().any(|f| f.bad.is_some() && whole(&f.path) == f.bad); let list: Vec<(usize, Vec<u8>)> = list; let jobs: Vec<(usize, Option<usize>, Vec<u8>)> = list.iter().flat_map(|(i, t)| if self.facts.still || self.facts.set { (0..self.files[*i].trees.len()).map(|k| (*i, Some(k), t.clone())).collect() } else { vec![(*i, None, t.clone())] }).collect(); let one = jobs.len() == 1 && !held; let mut all = vec![]; for round in 0..2 { all.clear(); for (i, tree, t) in &jobs { let path = self.files[*i].path.clone(); self.load(&path, t.clone(), Task::Update { file: *i, tree: *tree, text: t.clone(), commit: round == 1 || one }); let o = std::mem::take(&mut self.out); if !o.loaded { self.files[*i].bad = Some(t.clone()); } all.push((path, o)); } if one || held || all.iter().any(|(_, o)| !o.loaded || o.waits > 0 || o.unknown > 0 || !o.cannot.is_empty()) { break; } }
        let took = now() - t; let waits = all.iter().any(|(_, o)| o.waits > 0 || o.unknown > 0); if waits && all.iter().all(|(_, o)| o.loaded && o.cannot.is_empty()) { self.tries += 1; self.again = now() + (took * 20).clamp(2_000_000, 500_000_000); door().fetch_or(SAVED, SeqCst); if self.tries != 1 { return; } }
        let stuck = held || all.iter().any(|(_, o)| !o.loaded || !o.cannot.is_empty()); for (path, o) in &all { let why = if !o.loaded { "broken" } else if !o.cannot.is_empty() { "cannot" } else if waits { "waits" } else if stuck { "stays" } else { "done" }; self.say(&format!("{{\"file\":{path:?},\"is\":\"{why}\",\"changed\":{},\"held\":{},\"busy\":{},\"turned\":{},\"says\":{:?},\"start\":{},\"us\":{},\"waited\":{}}}", o.changed, o.holders, o.waits, o.turned, o.says.as_deref().unwrap_or(""), o.top, took / 1000, (t - self.since) / 1_000_000)); }
        for (path, o) in &all { if !o.cannot.is_empty() { let i = self.files.iter().position(|f| f.path == *path).unwrap(); self.files[i].bad = list.iter().find(|x| x.0 == i).map(|x| x.1.clone()); } } if !waits { self.since = 0; self.tries = 0; }
    }
    /// The numbers in code that say what a function that is made from it has to be given.
    fn takes(&self) -> Vec<(usize, usize)> { self.facts.needs.iter().filter(|x| x.1 < 8 && self.facts.makes.contains(&x.0)).copied().collect() }
    /// The code of a file is finished, and nothing has been done with it yet. What was loaded for midair is dealt with here. What is left
    /// of it goes on as an empty program: it is given nothing, and does nothing.
    fn ready(&mut self, code: usize) {
        if !self.new_(code) || self.ready.is_some() { return; } let Some(Task::Update { file, tree, text, commit }) = &mut self.task else { return }; let (file, tree, text, commit) = (*file, *tree, std::mem::take(text), *commit); let mut new = self.look(code); self.wide(&mut new); self.update(file, tree, new, text, commit);
        let was = self.takes().into_iter().map(|(o, n)| (o, bytes(code + o, n).to_vec())).collect(); for (o, b) in &self.bare { put(code + o, b); } self.ready = Some((code, was));
    }
    /// Code is about to run that a function points to from `at`. Is it what has just been loaded?
    fn enter(&mut self, at: usize, code: usize) {
        if !self.new_(code) { self.entered += 1; if self.entered > 1000 && self.task.is_none() { self.opening = None; self.note(false); } return; }
        if self.task.is_some() { if self.ready.is_none() { self.ready(code); } if let Some((c, l)) = self.ready.take() { if c == code { for (o, b) in l { put(c + o, &b); } } } let (p, n) = self.steps(code); if let Some(Task::Empty) = self.task { self.empty = bytes(p, n).to_vec(); self.bare = self.takes().into_iter().map(|(o, n)| (o, bytes(code + o, n).to_vec())).collect(); } else { let k = self.empty.len().min(n); unsafe { std::ptr::copy_nonoverlapping(self.empty.as_ptr(), p as *mut u8, k); } } self.task = None; self.note(false); return; }
        if let Some((k, o)) = self.facts.name { if let (Some(_), Some(p)) = (&self.opening, says(w(code + o) + k)) { if self.opening.as_ref().unwrap().0 != p { match whole(&p) { Some(t) => self.opening = Some((p, t)), None => return } } } }
        if self.hkin.is_empty() { let h = at - self.facts.holder; self.hkin = self.facts.hkin.iter().map(|o| w(h + o)).collect(); self.kin = self.facts.kin.iter().map(|o| w(code + o)).collect(); }
        if let Some((path, text)) = self.opening.take() { let mut tree = self.look(code); self.wide(&mut tree); self.mind(&tree); if self.files.iter().all(|f| f.path != path) { let s = format!("{{\"runs\":{path:?},\"functions\":{}}}", tree.len()); self.say(&s); }
            match self.files.iter_mut().find(|f| f.path == path) { Some(f) if f.text == text => match f.trees.iter_mut().find(|t| t.iter().all(|c| c.at == 0)) { Some(t) => *t = tree, None => f.trees.push(tree) }, Some(_) => {} None => self.files.push(File { path, text, trees: vec![tree], bad: None }) } } self.note(false);
    }
    /// From now on it matters when one of these is given back.
    fn mind(&mut self, t: &Tree) { for c in t { for p in c.own.iter().map(|b| b.at).chain([c.at]) { if let Some((a, _)) = theirs().at(p) { if self.known.insert(a) { theirs().watch(a); } } } } theirs().gave = Some(|p| me().gone(p)); }
    /// The interpreter gave this back. If it was code, nothing can point to it any more. If its room still holds the insides of other code, it stays.
    fn gone(&mut self, p: usize) -> bool {
        let front = self.facts.front; if self.pins.contains(&p) { if !self.left.contains(&p) { self.left.push(p); } return true; } if !self.known.contains(&p) { return false; } let mut stays = false;
        if self.facts.still { let b = self.body.remove(&p); stays = self.body.values().any(|b| *b == p); if let Some(b) = b { if !self.body.values().any(|x| *x == b) { if self.over.remove(&b) { unsafe { theirs().give(b); } } else if let Some((a, n)) = theirs().at(b).filter(|x| x.1 > front + self.facts.size) { let k = front + self.facts.size; unsafe { std::ptr::write_bytes((a + k) as *mut u8, 0, n - k); } } } } }
        let is = |q: usize| !stays && q != 0 && theirs().at(q).is_some_and(|x| x.0 == p); for f in &mut self.files { for t in &mut f.trees { for c in t.iter_mut() { if c.at != 0 && c.at - front == p { c.at = 0; } for b in &mut c.own { if is(b.at) { b.at = 0; } } } } }
        if stays { self.over.insert(p); } else { self.known.remove(&p); } stays
    }
    /// The program opens a file. If midair is loading one, it gets what midair wants it to see.
    fn opens(&mut self, path: *const c_char, reads: bool) -> Option<i32> {
        if self.log < 0 || path.is_null() { return None; } let p = unsafe { CStr::from_ptr(path) }; if let Some((name, text)) = &self.give { if name.as_c_str() == p { unsafe { let f = memfd_create(c"midair".as_ptr(), 1); let mut k = 0; while k < text.len() { let n = write(f, text[k..].as_ptr(), text.len() - k); if n <= 0 { break; } k += n as usize; } lseek(f, 0, 0); return Some(f); } } return None; }
        if self.task.is_some() || !reads { return None; } let p = p.to_string_lossy().into_owned(); if self.slot == 0 { unsafe { for g in midair_args.iter().take_while(|g| !g.is_null()) { let v = **g; if says(v).as_ref() == Some(&p) { self.slot = *g as usize; } else if safe(v).and_then(says).as_ref() == Some(&p) { self.slot = v; } else if self.facts.name.is_some_and(|n| says(v + n.0).as_ref() == Some(&p)) { self.slot = *g as usize; self.thing = true; } if self.slot != 0 { break; } } } if self.slot == 0 { return None; } }
        if let Some(t) = whole(&p) { self.opening = Some((p, t)); self.note(true); } None
    }
}
#[no_mangle] pub extern "C" fn midair_load() { me(); }
#[no_mangle] pub extern "C" fn midair_enter(at: usize, code: usize) -> usize { let m = me(); if door().load(Relaxed) & WATCH != 0 { m.enter(at, code); } code }
#[no_mangle] pub extern "C" fn midair_ready(code: usize) { let m = me(); if door().load(Relaxed) & WATCH != 0 { m.ready(code); } }
#[no_mangle] pub extern "C" fn midair_pause(state: usize) { let m = me(); if door().load(Relaxed) & SAVED != 0 && m.give.is_none() && m.opening.is_none() && unsafe { state == midair_state } { m.rest(); } }
#[no_mangle] pub unsafe extern "C" fn midair_fopen(p: *const c_char, m: *const c_char) -> usize { extern "C" { fn fopen(p: *const c_char, m: *const c_char) -> usize; } match me().opens(p, *m as u8 == b'r') { Some(f) => fdopen(f, m), None => fopen(p, m) } }
#[no_mangle] pub unsafe extern "C" fn midair_fopen64(p: *const c_char, m: *const c_char) -> usize { midair_fopen(p, m) }
#[no_mangle] pub unsafe extern "C" fn midair_freopen(p: *const c_char, m: *const c_char, f: usize) -> usize { extern "C" { fn freopen(p: *const c_char, m: *const c_char, f: usize) -> usize; fn fclose(f: usize) -> i32; } match me().opens(p, *m as u8 == b'r') { Some(g) => { fclose(f); fdopen(g, m) } None => freopen(p, m, f) } }
#[no_mangle] pub unsafe extern "C" fn midair_freopen64(p: *const c_char, m: *const c_char, f: usize) -> usize { midair_freopen(p, m, f) }
#[no_mangle] pub unsafe extern "C" fn midair_open(p: *const c_char, f: i32, m: u32) -> i32 { match me().opens(p, f & 3 == 0) { Some(f) => f, None => open(p, f, m) } }
#[no_mangle] pub unsafe extern "C" fn midair_open64(p: *const c_char, f: i32, m: u32) -> i32 { midair_open(p, f, m) }
#[no_mangle] pub unsafe extern "C" fn midair_openat(d: i32, p: *const c_char, f: i32, m: u32) -> i32 { extern "C" { fn openat(d: i32, p: *const c_char, f: i32, m: u32) -> i32; } match me().opens(p, f & 3 == 0) { Some(f) => f, None => openat(d, p, f, m) } }
#[no_mangle] pub unsafe extern "C" fn midair_openat64(d: i32, p: *const c_char, f: i32, m: u32) -> i32 { midair_openat(d, p, f, m) }
#[no_mangle] pub extern "C" fn midair_turn(st: *mut u64) -> i32 { me().turned(st) as i32 }
