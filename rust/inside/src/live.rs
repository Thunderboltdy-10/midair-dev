use crate::heap::theirs;
use std::collections::{HashMap, HashSet};
use std::ffi::{c_char, CStr, CString};
use std::sync::atomic::{AtomicU32, Ordering::*};

extern "C" {
    static midair_facts: c_char; static midair_args: [*mut usize; 8]; static midair_state: usize; fn midair_again(); fn midair_after(holder: usize, value: usize);
    fn open(p: *const c_char, f: i32, ...) -> i32; fn close(f: i32) -> i32; fn read(f: i32, p: *mut u8, n: usize) -> isize; fn write(f: i32, p: *const u8, n: usize) -> isize; fn lseek(f: i32, o: i64, w: i32) -> i64; fn memfd_create(n: *const c_char, f: u32) -> i32; fn fdopen(f: i32, m: *const c_char) -> usize; fn getenv(n: *const c_char) -> *const c_char;
    fn mmap(a: *mut u8, n: usize, p: i32, f: i32, fd: i32, o: i64) -> *mut u8; fn clock_gettime(c: i32, t: *mut [i64; 2]) -> i32; fn process_vm_readv(pid: i32, l: *const usize, n: u64, r: *const usize, m: u64, f: u64) -> isize; fn getpid() -> i32;
}
/// Tells the interpreter's code to come in here. The first bit is set from outside, when a file was saved.
#[repr(C, align(4096))] pub struct Door(u32, [u32; 1023]);
#[no_mangle] pub static mut midair_flag: Door = Door(0, [0; 1023]);
const SAVED: u32 = 1; const WATCH: u32 = 256;

/// What the factory found out about this interpreter.
#[derive(Default)] struct Facts { holder: usize, way: Vec<usize>, start: usize, holders: Vec<(usize, usize, u64)>, codes: Vec<(usize, usize, u64)>, at: Vec<usize>, up: Vec<usize>, down: Vec<usize>, makes: Vec<usize>, needs: Vec<(usize, usize)>, /** What the interpreter notes down for itself at the start of its things. */ head: Vec<(usize, usize)>, /** Where pointers to such things are, in what the code points to: which field of the code, how far apart, and where in each. */ things: Vec<(usize, usize, usize)>, /** Fields of the interpreter's own lists: how big the structure is, and where in it. */ links: Vec<(usize, usize)>, /** How a call leads to the function that it runs. */ runs: Vec<usize>, /** How far behind the start of what the system hands out a thing begins; how big the code is as a structure; its pointers that are the same in all code. */ front: usize, size: usize, kin: Vec<usize>, /** Whether the interpreter does nothing about it when one thing is put into another. Then the insides of two pieces of code can change places. */ still: bool }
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
#[derive(Default, Debug)] struct Outcome { loaded: bool, changed: usize, holders: usize, waits: usize, unknown: usize, cannot: Vec<String>, top: bool }
struct Midair { facts: Facts, files: Vec<File>, opening: Option<(String, Vec<u8>)>, entered: u32, fresh: HashSet<usize>, task: Option<Task>, out: Outcome, give: Option<(CString, Vec<u8>)>, empty: Vec<u8>, /** The fields that say what a function of this code has to be given, as they are in an empty program. */ bare: Vec<(usize, Vec<u8>)>, /** Code that is about to be made into a function, and what was in those fields. */ ready: Option<(usize, Vec<(usize, Vec<u8>)>)>, /** Pieces that `files` speaks about. */ known: HashSet<usize>, /** Pieces whose insides are now those of another one, and pieces that are only still there for that. */ body: HashMap<usize, usize>, over: HashSet<usize>, slot: usize, log: i32, again: u64, tries: u32, since: u64 }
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
/// All of a file, if it is an ordinary one of a sensible size.
fn whole(path: &str) -> Option<Vec<u8>> { let p = CString::new(path).ok()?; unsafe { let f = open(p.as_ptr(), 0x80800, 0u32); if f < 0 { return None; } let n = lseek(f, 0, 2); let mut b = vec![0u8; if (0..1 << 24).contains(&n) { n as usize } else { 0 }]; lseek(f, 0, 0); let mut k = 0; while k < b.len() { let r = read(f, b[k..].as_mut_ptr(), b.len() - k); if r <= 0 { break; } k += r as usize; } close(f); b.truncate(k); (n >= 0 && n < 1 << 24).then_some(b) } }

impl Midair {
    fn new() -> Midair {
        let mut f = Facts::default(); let s = unsafe { CStr::from_ptr(&raw const midair_facts) }.to_str().unwrap(); let nums = |s: &str| -> Vec<usize> { s.split(',').filter_map(|x| x.parse().ok()).collect() }; let three = |s: &str| -> Vec<(usize, usize, u64)> { s.split(',').filter_map(|x| { let mut i = x.split(':'); Some((i.next()?.parse::<i64>().ok()? as usize, i.next()?.parse().ok()?, i.next().and_then(|x| x.parse().ok()).unwrap_or(0))) }).collect() }; let two = |s: &str| three(s).into_iter().map(|x| (x.0, x.1)).collect::<Vec<_>>();
        for l in s.lines() { let (k, v) = l.split_once(' ').unwrap_or((l, "")); match k { "holder" => f.holder = v.parse().unwrap(), "way" => f.way = nums(v), "start" => f.start = v.parse().unwrap(), "holders" => f.holders = three(v), "codes" => f.codes = three(v), "at" => f.at = nums(v), "up" => f.up = nums(v), "down" => f.down = nums(v), "makes" => f.makes = nums(v), "needs" => f.needs = two(v), "head" => f.head = two(v), "links" => f.links = two(v), "runs" => f.runs = nums(v), "front" => f.front = v.parse().unwrap(), "size" => f.size = v.parse().unwrap(), "kin" => f.kin = nums(v), "still" => f.still = v == "1", "things" => f.things = three(v).into_iter().map(|x| (x.0, x.1, x.2 as usize)).collect(), _ => {} } }
        let mut log = -1; let dir = unsafe { getenv(c"MIDAIR".as_ptr()) }; if !dir.is_null() { let d = unsafe { CStr::from_ptr(dir) }.to_string_lossy().into_owned(); let c = |s: &str| CString::new(format!("{d}/{s}")).unwrap(); unsafe {
            log = open(c("log").as_ptr(), 0x441 | 0x80000, 0o600u32); // write, create, append, and not for programs this one starts
            let fd = open(c("door").as_ptr(), 2 | 0x80000, 0u32); if fd >= 0 { let was = door().load(SeqCst); mmap(&raw mut midair_flag as *mut u8, 4096, 3, 0x11, fd, 0); door().fetch_or(was, SeqCst); close(fd); } } }
        Midair { facts: f, files: vec![], opening: None, entered: 0, fresh: HashSet::new(), task: None, out: Outcome::default(), give: None, empty: vec![], bare: vec![], ready: None, known: HashSet::new(), body: HashMap::new(), over: HashSet::new(), slot: 0, log, again: 0, tries: 0, since: 0 }
    }
    fn say(&self, s: &str) { let s = format!("{s}\n"); unsafe { write(self.log, s.as_ptr(), s.len()); } }
    fn is(&self, p: usize, kind: &[(usize, usize, u64)]) -> bool { !kind.is_empty() && self.piece(p).is_some_and(|(a, n)| a == p && kind.iter().all(|(o, s, _)| (*o as isize) < 0 && (-(*o as isize)) as usize <= self.facts.front || o.wrapping_add(*s) <= n && *o < n) && theirs().at(p).is_some_and(|x| kind.iter().all(|(o, s, v)| p.wrapping_add(*o) >= x.0 && field(p.wrapping_add(*o), *s) == *v))) }
    /// Whether this is code, of the same kind as `like`.
    fn code(&self, p: usize, like: usize) -> bool { self.is(p, &self.facts.codes) && self.piece(p).is_some_and(|x| x.1 >= self.facts.size) && self.facts.kin.iter().all(|o| w(p + o) == w(like + o)) }
    /// The thing that an address is inside of: where it starts and its size.
    fn piece(&self, q: usize) -> Option<(usize, usize)> { theirs().at(q).map(|(a, n)| if q >= a + self.facts.front { (a + self.facts.front, n - self.facts.front) } else { (a, n) }) }
    fn new_(&self, q: usize) -> bool { theirs().at(q).is_some_and(|x| self.fresh.contains(&x.0)) }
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
                if new && field != 0 { for o in (0..n / 8).map(|i| i * 8).filter(|o| k != 1 || self.facts.needs.iter().any(|x| x == &(*o, 8))) { let v = w(p + o); let q = bare(v); let Some(x) = cuts.iter().find(|c| c.0 == q).copied().or_else(|| self.piece(q).filter(|x| x.0 == q)) else { continue };
                    if self.code(q, root) { if self.new_(q) && q != at { inner.push(Inner { bit: k - 1, off: o, code: q }); } continue; }
                    // The next in one of the interpreter's own lists, which leads back to here.
                    if k != 1 && heads(o) && self.facts.head.iter().any(|h| (0..h.1 / 8).any(|i| h.0 + i * 8 != o && h.0 + i * 8 + 8 <= x.1 && w(q + h.0 + i * 8) == p)) { continue; }
                    let i = order.iter().position(|y| y.0 == q).unwrap_or_else(|| { order.push(x); from.push(if k == 1 { o } else if self.facts.things.iter().any(|t| t.0 == field && o % t.1 == t.2) { 0 } else { usize::MAX - 1 }); order.len() - 1 }); to.push((o, i)); } }
                own.push(Bit { at: p, bytes: bytes(p, if new { n } else { n.min(4096) }).to_vec(), to }); if order.len() > 100_000 { break; } }
            for i in inner.iter().rev() { todo.push((i.code, l.len())); } l.push(Code { at, own, inner, up }); }
        for c in &mut l { for i in &mut c.inner { i.code = of[&i.code]; } } l
    }
    /// Whether two pieces say the same. A pointer says what it points to. `field` is the field of the code that led here.
    fn same(&self, a: &Code, i: usize, b: &Code, j: usize, field: usize, thing: bool, deep: u32) -> bool {
        let (x, y) = (&a.own[i], &b.own[j]); if x.at != 0 && x.at == y.at { return true; } if x.bytes.len() != y.bytes.len() || deep > 12 { return false; } let hole = |c: &Code, bit: usize, o: usize| c.inner.iter().any(|n| n.bit == bit && n.off == o);
        (0..x.bytes.len() / 8).map(|k| k * 8).all(|o| { let (p, q) = (&x.bytes[o..o + 8], &y.bytes[o..o + 8]); if p == q || !thing && hole(a, i, o) && hole(b, j, o) { return true; } if thing { return (o..o + 8).all(|k| x.bytes[k] == y.bytes[k] || self.facts.head.iter().any(|h| k >= h.0 && k < h.0 + h.1)); }
            let to = |b: &Bit| b.to.iter().find(|t| t.0 == o).map(|t| t.1); let t = self.facts.things.iter().any(|t| t.0 == field && o % t.1 == t.2); p[6..] == q[6..] && matches!((to(x), to(y)), (Some(m), Some(n)) if self.same(a, m, b, n, field, t, deep + 1)) })
    }
    /// Whether two functions do the same: everything that running them needs is the same. The functions inside them are looked at on their own.
    fn alike(&self, a: &Code, b: &Code) -> bool { a.inner.len() == b.inner.len() && self.facts.needs.iter().all(|(o, n)| self.agree(a, b, *o, *n)) }
    fn agree(&self, a: &Code, b: &Code, o: usize, n: usize) -> bool { let (x, y) = (&a.own[0], &b.own[0]); let to = |b: &Bit| b.to.iter().find(|t| t.0 == o).map(|t| t.1); match (to(x), to(y)) { (Some(i), Some(j)) => self.same(a, i, b, j, o, false, 0), (None, None) => x.bytes[o..o + n] == y.bytes[o..o + n], _ => false } }
    fn deep(&self, a: &Tree, i: usize, b: &Tree, j: usize) -> bool { self.alike(&a[i], &b[j]) && a[i].inner.iter().zip(&b[j].inner).all(|(p, q)| self.deep(a, p.code, b, q.code)) }
    /// Which function of the new version each old one has become. The same ones are matched first, then the ones that are most alike, always in the order in which they are written down.
    fn pair(&self, a: &Tree, b: &Tree) -> Vec<Option<usize>> {
        let mut to = vec![None; a.len()]; to[0] = Some(0); let mut todo = vec![(0, 0)]; while let Some((i, j)) = todo.pop() {
            let (x, y): (Vec<usize>, Vec<usize>) = (a[i].inner.iter().map(|n| n.code).collect(), b[j].inner.iter().map(|n| n.code).collect()); let (n, m) = (x.len(), y.len());
            let near = |p: usize, q: usize| -> u32 { let (s, t) = (self.steps_of(&a[p]), self.steps_of(&b[q])); let k = s.iter().zip(t).take_while(|x| x.0 == x.1).count() + s.iter().rev().zip(t.iter().rev()).take_while(|x| x.0 == x.1).count(); 1 + (k * 900 / s.len().max(t.len()).max(1)).min(900) as u32 };
            let score: Vec<Vec<u32>> = x.iter().map(|p| y.iter().map(|q| if self.deep(a, *p, b, *q) { 1_000_000 } else { near(*p, *q) }).collect()).collect(); let mut best = vec![vec![0u32; m + 1]; n + 1];
            for p in (0..n).rev() { for q in (0..m).rev() { best[p][q] = (score[p][q] + best[p + 1][q + 1]).max(best[p + 1][q]).max(best[p][q + 1]); } }
            let (mut p, mut q) = (0, 0); while p < n && q < m { if best[p][q] == score[p][q] + best[p + 1][q + 1] { if to[x[p]].is_none() { to[x[p]] = Some(y[q]); todo.push((x[p], y[q])); } p += 1; q += 1; } else if best[p][q] == best[p + 1][q] { p += 1; } else { q += 1; } } } to
    }
    /// Where the instructions of a function are now.
    fn span(&self, c: &Code) -> (usize, usize) { match self.facts.way.last().and_then(|o| c.own[0].to.iter().find(|t| t.0 == *o)) { Some(t) => (c.own[t.1].at, c.own[t.1].bytes.len()), None => (c.at + self.facts.start, c.own[0].bytes.len() - self.facts.start.min(c.own[0].bytes.len())) } }
    fn steps_of<'a>(&self, c: &'a Code) -> &'a [u8] { match self.facts.way.last().and_then(|o| c.own[0].to.iter().find(|t| t.0 == *o)) { Some(t) => &c.own[t.1].bytes, None => &c.own[0].bytes[self.facts.start.min(c.own[0].bytes.len())..] } }

    /// Whether this call runs that code. The room for a call is used again and again, and what was there before may still be seen in it.
    fn runs(&self, call: usize, i: usize, codes: &[(usize, usize, (usize, usize))]) -> bool { if self.facts.runs.is_empty() { return true; } let mut p = call; for o in &self.facts.runs { match theirs().at(p + o) { Some((a, n)) if p + o + 8 <= a + n => p = w(p + o), _ => return false } } theirs().at(p + self.facts.holder).is_some() && codes.iter().any(|c| c.0 == i && c.1 == w(p + self.facts.holder)) }
    /// Which of these functions are in the middle of something: a call that runs or was paused keeps where it is, and that is inside the code.
    /// What only used to be a call is told apart by this: nothing leads to it any more.
    fn busy(&self, codes: &[(usize, usize, (usize, usize))]) -> HashSet<usize> {
        let f = &self.facts; let mut spans: Vec<(usize, usize, usize)> = codes.iter().map(|(i, _, (p, n))| (*p, p + n, *i)).collect(); spans.sort(); let (lo, hi) = (spans.first().map_or(0, |s| s.0), spans.iter().map(|s| s.1).max().unwrap_or(0));
        let hit = |v: usize| -> Option<usize> { if v < lo || v > hi { return None; } let k = spans.partition_point(|s| s.0 <= v); (k > 0 && v < spans[k - 1].1).then(|| spans[k - 1].2) }; let own: HashSet<usize> = if f.way.is_empty() { HashSet::new() } else { codes.iter().flat_map(|c| (0..f.size / 8).map(|i| c.1 + i * 8)).collect() };
        let mut out = HashSet::new(); let mut calls: HashMap<usize, usize> = HashMap::new(); let mut size = 0;
        theirs().each(&mut |p, n| for a in (p..p + n - 7).step_by(8) { let v = w(a); if v >= lo && v <= hi { if let Some(i) = hit(v) { if own.contains(&a) { continue; } match f.at.first() { Some(o) if a >= p + o && !f.up.is_empty() => { if !self.runs(a - o, i, codes) { continue; } calls.insert(a - o, i); if a - o == p { size = n; } } _ => if out.insert(i) { why(|| format!("{i} is busy: {p:x} of {n} says so at {}", a - p)); } } } } });
        if f.up.is_empty() { extern "C" { static __libc_stack_end: usize; } let here = 0usize; let mut a = &here as *const usize as usize & !7; while a < unsafe { __libc_stack_end } { if let Some(i) = hit(w(a)) { if out.insert(i) { why(|| format!("{i} is busy: the stack says so")); } } a += 8; } }
        if calls.is_empty() { return out; }
        // From everything that points to a call, other than the calls themselves, up to who called it, and so on.
        let (up, down) = (f.up[0], f.down.first().copied().unwrap_or(usize::MAX)); let mut seen: HashSet<usize> = HashSet::new(); let looks = |c: usize| calls.contains_key(&c) || theirs().at(c).is_some_and(|(p, n)| p == c && n == size);
        theirs().each(&mut |p, n| { let call = n == size && looks(p); for a in (p..p + n - 7).step_by(8) { let mut c = w(a); if !theirs().has(c) || !looks(c) { continue; } if call && (a - p == up || a - p == down) || down != usize::MAX && w(c + up) == a.wrapping_sub(down) { continue; } if calls.contains_key(&c) { why(|| format!("a call of {} at {c:x} is known to {p:x} of {n} at {}", calls[&c], a - p)); } while looks(c) && seen.insert(c) { c = w(c + up); } } });
        for (c, i) in calls { if seen.contains(&c) { out.insert(i); } } out
    }

    /// The new version of a file has just been loaded, and none of it has run. Puts it in the place of the old one, if that can be done now.
    fn update(&mut self, file: usize, only: Option<usize>, new: Tree, text: Vec<u8>, commit: bool) {
        let mut out = Outcome { loaded: true, ..Default::default() }; let mut rest = std::mem::take(&mut self.files[file].trees); let at = only.unwrap_or(0); let trees: Vec<Tree> = match only { Some(t) => vec![rest.remove(t)], None => std::mem::take(&mut rest) }; let mut back = |me: &mut Self, l: Vec<Tree>| { for (i, t) in l.into_iter().enumerate() { rest.insert(at + i, t); } me.files[file].trees = std::mem::take(&mut rest); }; let mut plans = vec![];
        let this = &*self; let live: Vec<(usize, usize, (usize, usize))> = trees.iter().enumerate().flat_map(|(t, l)| l.iter().enumerate().filter(|c| c.1.at != 0).map(move |(i, c)| (t << 32 | i, c.at, this.span(c)))).collect(); let busy = self.busy(&live); for (t, old) in trees.iter().enumerate() { let to = self.pair(old, &new); for (i, c) in old.iter().enumerate() { let d: Vec<usize> = to[i].map_or(vec![], |j| self.facts.needs.iter().filter(|(o, n)| !self.agree(c, &new[j], *o, *n)).map(|x| x.0).collect()); why(|| format!("{i} at {:x} is {:?}, differs at {d:?}, inner {} {:?}, busy {}", c.at, to[i], c.inner.len(), to[i].map(|j| new[j].inner.len()), busy.contains(&(t << 32 | i)))); } }
        for (t, old) in trees.iter().enumerate() {
            let to = self.pair(old, &new); let mut put = vec![false; old.len()]; out.top |= !self.alike(&old[0], &new[0]); let mut keep: Vec<(usize, usize, usize)> = vec![];
            for i in 1..old.len() { let Some(j) = to[i] else { continue }; if old[i].at == 0 { continue; } let (a, b) = (&old[i], &new[j]); let changed = !self.alike(a, b); if busy.contains(&(t << 32 | i)) { if changed { out.waits += 1; } continue; } put[i] = true; if changed { out.changed += 1; } }
            // A function that is made from code takes along what the code says it should. What is there already has to be what the new version would have taken.
            for i in 1..old.len() { let Some(j) = to[i].filter(|_| put[i]) else { continue }; let (a, b) = (&old[i], &new[j]); for o in &self.facts.makes { let n = self.facts.needs.iter().find(|x| x.0 == *o).map_or(8, |x| x.1); if self.agree(a, b, *o, n) { continue; }
                let find = |c: &Code| c.own[0].to.iter().find(|t| t.0 == *o).map(|t| t.1); let same = match (find(a), find(b)) { (Some(p), Some(q)) => { let (x, y) = (&a.own[p], &b.own[q]); x.bytes.len() == y.bytes.len() && x.to.len() == y.to.len() && x.to.iter().zip(&y.to).all(|(m, n)| m.0 == n.0 && (x.bytes[m.0..m.0 + 8] == y.bytes[n.0..n.0 + 8] || self.same(a, m.1, b, n.1, *o, true, 0))) } _ => false };
                // It takes the same things, and only finds them somewhere else: as long as the function around it is the old one, they are where they were.
                if same { if !put[old[i].up] { let (p, q) = (find(a).unwrap(), find(b).unwrap()); for k in (0..a.own[p].bytes.len()).step_by(8) { if !a.own[p].to.iter().any(|t| t.0 == k) { keep.push((b.own[q].at + k, a.own[p].at + k, j)); } } } } else { out.cannot.push(format!("a function uses other variables from around it than before")); } } }
            plans.push((to, put, keep));
        }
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
        } else {
            // Everything in memory that points to code that goes: functions that somebody holds, functions around it, and the interpreter's own lists.
            let mut to: HashMap<usize, (usize, usize)> = HashMap::new(); let mut slots: HashMap<usize, usize> = HashMap::new(); let mut last: Vec<(usize, usize, usize)> = vec![];
            for (old, (pairs, put, _)) in trees.iter().zip(&plans) { for (i, c) in old.iter().enumerate() { if put[i] { to.insert(c.at, (new[pairs[i].unwrap()].at, i)); } if c.at != 0 { for n in &c.inner { slots.insert(c.slot(n), c.at); } }
                // A function that is in the middle of something stays, also for a new version of the function around it.
                if c.at != 0 && i > 0 && !put[i] && put[c.up] { if let (Some(j), Some(u)) = (pairs[i], pairs[c.up]) { if let Some(n) = new[u].inner.iter().find(|n| n.code == j) { last.push((new[u].slot(n), new[u].at, c.at)); } } } } }
            let (lo, hi) = (to.keys().min().copied().unwrap_or(0), to.keys().max().copied().unwrap_or(0)); let mut found = vec![]; let mut odd = vec![];
            if !to.is_empty() { theirs().each(&mut |p, n| for a in (p..p + n - 7).step_by(8) { let v = w(a); if v < lo || v > hi { continue; } let Some((c, _)) = to.get(&v) else { continue }; if a == p + self.facts.holder && self.is(p, &self.facts.holders) { found.push((a, p, *c)); } else if let Some(h) = slots.get(&a) { if !to.contains_key(h) { found.push((a, *h, *c)); } } else if !self.listed(p, n, a) { odd.push((a - p, field(p + 8, 1))); } }); }
            out.unknown = odd.len(); if !odd.is_empty() { why(|| format!("points to code that goes: {odd:?}")); }
            if !commit || out.waits > 0 || out.unknown > 0 || !out.cannot.is_empty() { back(self, trees); self.out = out; return; }
            for (_, _, keep) in &plans { for (at, from, _) in keep { unsafe { *(*at as *mut usize) = w(*from); } } } out.holders = found.len(); last.extend(found); for (at, holder, code) in last { unsafe { *(at as *mut usize) = code; midair_after(holder, code); } }
        }
        // From here on, this is the version that is there: what was put in has the insides of the new one, everything else is as it was.
        let trees: Vec<Tree> = trees.iter().zip(&plans).map(|(old, (to, put, _))| { let mut l: Tree = vec![]; let mut todo = vec![(Some(0), Some(0), 0, 0)]; while let Some((i, j, up, k)) = todo.pop() { let me = l.len(); if me > 0 { let u: &mut Code = &mut l[up]; u.inner[k].code = me; }
            let stays = i.filter(|i: &usize| !put[*i]); let mut c = match (stays, j) { (Some(i), _) => old[i].clone(), (None, Some(j)) => { let mut c = new[j].clone(); if let (Some(i), true) = (i, self.facts.still) { c.at = old[i].at; c.own[0].at = c.at; } c } _ => unreachable!() }; c.up = up;
            for (k, n) in c.inner.iter().enumerate().rev() { todo.push(match stays { Some(_) => (Some(n.code), to[n.code], me, k), None => (i.and_then(|i| old[i].inner.iter().find(|m| to[m.code] == Some(n.code))).map(|m| m.code), Some(n.code), me, k) }); } l.push(c); } l }).collect(); trees.iter().for_each(|t| self.mind(t));
        back(self, trees); if only.is_none_or(|t| t + 1 == self.files[file].trees.len()) { self.files[file].text = text; } self.out = out;
    }
    /// Whether this place is part of a list that the interpreter keeps for itself.
    fn listed(&self, p: usize, n: usize, a: usize) -> bool { let o = a.wrapping_sub(self.piece(a).map_or(p, |x| x.0)); self.facts.links.iter().any(|l| l.1 == o && n + 16 > l.0) }

    /// Lets the interpreter load a file once more, the way it loaded its program.
    fn load(&mut self, path: &str, text: Vec<u8>, task: Task) {
        let name = CString::new(path).unwrap(); let was = w(self.slot); let kept = self.opening.take(); self.give = Some((name.clone(), text)); self.task = Some(task); self.out = Outcome::default(); self.note(true);
        unsafe { *(self.slot as *mut usize) = name.as_ptr() as usize; midair_again(); *(self.slot as *mut usize) = was; } self.note(false); self.ready = None; self.give = None; self.task = None; self.opening = kept;
    }
    /// A safe moment: the interpreter is about to call something that could load files itself.
    fn rest(&mut self) {
        let t = now(); if t < self.again { return; } if self.since == 0 { self.since = t; } let main = self.files.first().map(|f| f.path.clone()); let Some(main) = main.filter(|_| self.slot != 0) else { return }; door().fetch_and(!SAVED, SeqCst);
        let list: Vec<(usize, Vec<u8>)> = self.files.iter().enumerate().filter_map(|(i, f)| whole(&f.path).filter(|t| !f.text.eq(t) && f.bad.as_ref() != Some(t)).map(|t| (i, t))).collect(); if list.is_empty() { self.since = 0; self.tries = 0; return; }
        if self.empty.is_empty() { self.load(&main, vec![], Task::Empty); if self.empty.is_empty() { self.say("{\"error\":\"an empty program could not be loaded\"}"); return; } }
        let list: Vec<(usize, Vec<u8>)> = list; let jobs: Vec<(usize, Option<usize>, Vec<u8>)> = list.iter().flat_map(|(i, t)| if self.facts.still { (0..self.files[*i].trees.len()).map(|k| (*i, Some(k), t.clone())).collect() } else { vec![(*i, None, t.clone())] }).collect(); let one = jobs.len() == 1; let mut all = vec![]; for round in 0..2 { all.clear(); for (i, tree, t) in &jobs { let path = self.files[*i].path.clone(); self.load(&path, t.clone(), Task::Update { file: *i, tree: *tree, text: t.clone(), commit: round == 1 || one }); let o = std::mem::take(&mut self.out); if !o.loaded { self.files[*i].bad = Some(t.clone()); } all.push((path, o)); } if one || all.iter().any(|(_, o)| !o.loaded || o.waits > 0 || o.unknown > 0 || !o.cannot.is_empty()) { break; } }
        let took = now() - t; let waits = all.iter().any(|(_, o)| o.waits > 0 || o.unknown > 0); if waits && all.iter().all(|(_, o)| o.loaded && o.cannot.is_empty()) { self.tries += 1; self.again = now() + (took * 20).clamp(2_000_000, 500_000_000); door().fetch_or(SAVED, SeqCst); if self.tries != 1 { return; } }
        for (path, o) in &all { let why = if !o.loaded { "broken" } else if !o.cannot.is_empty() { "cannot" } else if waits { "waits" } else { "done" }; self.say(&format!("{{\"file\":{path:?},\"is\":\"{why}\",\"changed\":{},\"held\":{},\"busy\":{},\"start\":{},\"us\":{},\"waited\":{}}}", o.changed, o.holders, o.waits, o.top, took / 1000, (t - self.since) / 1_000_000)); }
        for (path, o) in &all { if !o.cannot.is_empty() { let i = self.files.iter().position(|f| f.path == *path).unwrap(); self.files[i].bad = list.iter().find(|x| x.0 == i).map(|x| x.1.clone()); } } if !waits { self.since = 0; self.tries = 0; }
    }
    /// The numbers in code that say what a function that is made from it has to be given.
    fn takes(&self) -> Vec<(usize, usize)> { self.facts.needs.iter().filter(|x| x.1 < 8 && self.facts.makes.contains(&x.0)).copied().collect() }
    /// The code of a file is finished, and nothing has been done with it yet. What was loaded for midair is dealt with here. What is left
    /// of it goes on as an empty program: it is given nothing, and does nothing.
    fn ready(&mut self, code: usize) {
        if !self.new_(code) || self.ready.is_some() { return; } let Some(Task::Update { file, tree, text, commit }) = &mut self.task else { return }; let (file, tree, text, commit) = (*file, *tree, std::mem::take(text), *commit); let new = self.look(code); self.update(file, tree, new, text, commit);
        let was = self.takes().into_iter().map(|(o, n)| (o, bytes(code + o, n).to_vec())).collect(); for (o, b) in &self.bare { put(code + o, b); } self.ready = Some((code, was));
    }
    /// Code is about to run that a function points to from `at`. Is it what has just been loaded?
    fn enter(&mut self, code: usize) {
        if !self.new_(code) { self.entered += 1; if self.entered > 1000 && self.task.is_none() { self.opening = None; self.note(false); } return; }
        if self.task.is_some() { if self.ready.is_none() { self.ready(code); } if let Some((c, l)) = self.ready.take() { if c == code { for (o, b) in l { put(c + o, &b); } } } let (p, n) = self.steps(code); if let Some(Task::Empty) = self.task { self.empty = bytes(p, n).to_vec(); self.bare = self.takes().into_iter().map(|(o, n)| (o, bytes(code + o, n).to_vec())).collect(); } else { let k = self.empty.len().min(n); unsafe { std::ptr::copy_nonoverlapping(self.empty.as_ptr(), p as *mut u8, k); } } self.task = None; self.note(false); return; }
        if let Some((path, text)) = self.opening.take() { let tree = self.look(code); self.mind(&tree); if self.files.iter().all(|f| f.path != path) { let s = format!("{{\"runs\":{path:?},\"functions\":{}}}", tree.len()); self.say(&s); }
            match self.files.iter_mut().find(|f| f.path == path) { Some(f) if f.text == text => f.trees.push(tree), Some(_) => {} None => self.files.push(File { path, text, trees: vec![tree], bad: None }) } } self.note(false);
    }
    /// From now on it matters when one of these is given back.
    fn mind(&mut self, t: &Tree) { for c in t { for p in c.own.iter().map(|b| b.at).chain([c.at]) { if let Some((a, _)) = theirs().at(p) { if self.known.insert(a) { theirs().watch(a); } } } } theirs().gave = Some(|p| me().gone(p)); }
    /// The interpreter gave this back. If it was code, nothing can point to it any more. If its room still holds the insides of other code, it stays.
    fn gone(&mut self, p: usize) -> bool {
        let front = self.facts.front; if !self.known.contains(&p) { return false; } let mut stays = false;
        if self.facts.still { let b = self.body.remove(&p); stays = self.body.values().any(|b| *b == p); if let Some(b) = b { if !self.body.values().any(|x| *x == b) { if self.over.remove(&b) { unsafe { theirs().give(b); } } else if let Some((a, n)) = theirs().at(b).filter(|x| x.1 > front + self.facts.size) { let k = front + self.facts.size; unsafe { std::ptr::write_bytes((a + k) as *mut u8, 0, n - k); } } } } }
        let is = |q: usize| !stays && q != 0 && theirs().at(q).is_some_and(|x| x.0 == p); for f in &mut self.files { for t in &mut f.trees { for c in t.iter_mut() { if c.at != 0 && c.at - front == p { c.at = 0; } for b in &mut c.own { if is(b.at) { b.at = 0; } } } } f.trees.retain(|t| t.iter().any(|c| c.at != 0)); }
        if stays { self.over.insert(p); } else { self.known.remove(&p); } stays
    }
    /// The program opens a file. If midair is loading one, it gets what midair wants it to see.
    fn opens(&mut self, path: *const c_char, reads: bool) -> Option<i32> {
        if self.log < 0 || path.is_null() { return None; } let p = unsafe { CStr::from_ptr(path) }; if let Some((name, text)) = &self.give { if name.as_c_str() == p { unsafe { let f = memfd_create(c"midair".as_ptr(), 1); let mut k = 0; while k < text.len() { let n = write(f, text[k..].as_ptr(), text.len() - k); if n <= 0 { break; } k += n as usize; } lseek(f, 0, 0); return Some(f); } } return None; }
        if self.task.is_some() || !reads { return None; } let p = p.to_string_lossy().into_owned(); if self.slot == 0 { unsafe { for g in midair_args.iter().take_while(|g| !g.is_null()) { let v = **g; if says(v).as_ref() == Some(&p) { self.slot = *g as usize; } else if safe(v).and_then(says).as_ref() == Some(&p) { self.slot = v; } if self.slot != 0 { break; } } } if self.slot == 0 { return None; } }
        if let Some(t) = whole(&p) { self.opening = Some((p, t)); self.note(true); } None
    }
}
#[no_mangle] pub extern "C" fn midair_load() { me(); }
#[no_mangle] pub extern "C" fn midair_enter(_: usize, code: usize) -> usize { let m = me(); if door().load(Relaxed) & WATCH != 0 { m.enter(code); } code }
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
