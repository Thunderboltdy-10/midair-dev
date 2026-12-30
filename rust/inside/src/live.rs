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
const SAVED: u32 = 1; const WATCH: u32 = 2;

/// What the factory found out about this interpreter.
#[derive(Default)] struct Facts { holder: usize, way: Vec<usize>, start: usize, holders: Vec<(usize, usize, u64)>, codes: Vec<(usize, usize, u64)>, at: Vec<usize>, up: Vec<usize>, down: Vec<usize>, makes: Vec<usize>, needs: Vec<(usize, usize)>, /** What the interpreter notes down for itself at the start of its things. */ head: Vec<(usize, usize)>, /** Where pointers to such things are, in what the code points to: which field of the code, how far apart, and where in each. */ things: Vec<(usize, usize, usize)>, /** Fields of the interpreter's own lists: how big the structure is, and where in it. */ links: Vec<(usize, usize)>, /** How a call leads to the function that it runs. */ runs: Vec<usize> }
/// A piece of the interpreter's memory as it was: where, its bytes, and which other pieces it points to.
#[derive(Clone)] struct Bit { at: usize, bytes: Vec<u8>, to: Vec<(usize, usize)> }
/// One function's code. `at` is 0 once the interpreter has thrown it away. The first piece is the code itself.
#[derive(Clone)] struct Code { at: usize, own: Vec<Bit>, inner: Vec<Inner>, up: usize }
/// A function inside another one, and the place that holds it (0 if nothing does).
#[derive(Clone, Copy)] struct Inner { slot: usize, code: usize }
type Tree = Vec<Code>;
/// A file that the program runs: what it said when it was loaded, and the code that came of it, once for each time.
struct File { path: String, text: Vec<u8>, trees: Vec<Tree>, bad: Option<Vec<u8>> }
/// What midair is loading a file for. What comes of it is never run.
enum Task { Empty, Update { file: usize, text: Vec<u8>, commit: bool } }
#[derive(Default, Debug)] struct Outcome { loaded: bool, changed: usize, holders: usize, waits: usize, unknown: usize, cannot: Vec<String>, top: bool }
struct Midair { facts: Facts, files: Vec<File>, opening: Option<(String, Vec<u8>)>, entered: u32, fresh: HashSet<usize>, task: Option<Task>, out: Outcome, give: Option<(CString, Vec<u8>)>, empty: Vec<u8>, /** Pieces that `files` speaks about. */ known: HashSet<usize>, slot: usize, log: i32, again: u64, tries: u32, since: u64 }
static mut ME: Option<Midair> = None;
#[allow(static_mut_refs)] fn me() -> &'static mut Midair { unsafe { if ME.is_none() { ME = Some(Midair::new()); } ME.as_mut().unwrap() } }
fn w(p: usize) -> usize { unsafe { *(p as *const usize) } }
fn field(p: usize, n: usize) -> u64 { let mut b = [0u8; 8]; unsafe { std::ptr::copy_nonoverlapping(p as *const u8, b.as_mut_ptr(), n); } u64::from_le_bytes(b) }
fn bytes(p: usize, n: usize) -> &'static [u8] { unsafe { std::slice::from_raw_parts(p as *const u8, n) } }
fn now() -> u64 { let mut t = [0; 2]; unsafe { clock_gettime(1, &mut t); } t[0] as u64 * 1_000_000_000 + t[1] as u64 }
fn safe(p: usize) -> Option<usize> { let mut v = 0usize; let l = [&mut v as *mut usize as usize, 8, p, 8]; (unsafe { process_vm_readv(getpid(), l.as_ptr(), 1, l[2..].as_ptr(), 1, 0) } == 8).then_some(v) }
fn says(p: usize) -> Option<String> { let mut s = vec![]; for i in 0..512 { for b in safe(p + i * 8)?.to_le_bytes() { if b == 0 { return String::from_utf8(s).ok(); } s.push(b); } } None }
fn door() -> &'static AtomicU32 { unsafe { &*(&raw const midair_flag as *const AtomicU32) } }
/// All of a file, if it is an ordinary one of a sensible size.
fn whole(path: &str) -> Option<Vec<u8>> { let p = CString::new(path).ok()?; unsafe { let f = open(p.as_ptr(), 0x80800, 0u32); if f < 0 { return None; } let n = lseek(f, 0, 2); let mut b = vec![0u8; if (0..1 << 24).contains(&n) { n as usize } else { 0 }]; lseek(f, 0, 0); let mut k = 0; while k < b.len() { let r = read(f, b[k..].as_mut_ptr(), b.len() - k); if r <= 0 { break; } k += r as usize; } close(f); b.truncate(k); (n >= 0 && n < 1 << 24).then_some(b) } }

impl Midair {
    fn new() -> Midair {
        let mut f = Facts::default(); let s = unsafe { CStr::from_ptr(&raw const midair_facts) }.to_str().unwrap(); let nums = |s: &str| -> Vec<usize> { s.split(',').filter_map(|x| x.parse().ok()).collect() }; let three = |s: &str| -> Vec<(usize, usize, u64)> { s.split(',').filter_map(|x| { let mut i = x.split(':'); Some((i.next()?.parse().ok()?, i.next()?.parse().ok()?, i.next().and_then(|x| x.parse().ok()).unwrap_or(0))) }).collect() }; let two = |s: &str| three(s).into_iter().map(|x| (x.0, x.1)).collect::<Vec<_>>();
        for l in s.lines() { let (k, v) = l.split_once(' ').unwrap_or((l, "")); match k { "holder" => f.holder = v.parse().unwrap(), "way" => f.way = nums(v), "start" => f.start = v.parse().unwrap(), "holders" => f.holders = three(v), "codes" => f.codes = three(v), "at" => f.at = nums(v), "up" => f.up = nums(v), "down" => f.down = nums(v), "makes" => f.makes = nums(v), "needs" => f.needs = two(v), "head" => f.head = two(v), "links" => f.links = two(v), "runs" => f.runs = nums(v), "things" => f.things = three(v).into_iter().map(|x| (x.0, x.1, x.2 as usize)).collect(), _ => {} } }
        let mut log = -1; let dir = unsafe { getenv(c"MIDAIR".as_ptr()) }; if !dir.is_null() { let d = unsafe { CStr::from_ptr(dir) }.to_string_lossy().into_owned(); let c = |s: &str| CString::new(format!("{d}/{s}")).unwrap(); unsafe {
            log = open(c("log").as_ptr(), 0x441 | 0x80000, 0o600u32); // write, create, append, and not for programs this one starts
            let fd = open(c("door").as_ptr(), 2 | 0x80000, 0u32); if fd >= 0 { let was = door().load(SeqCst); mmap(&raw mut midair_flag as *mut u8, 4096, 3, 0x11, fd, 0); door().fetch_or(was, SeqCst); close(fd); } } }
        Midair { facts: f, files: vec![], opening: None, entered: 0, fresh: HashSet::new(), task: None, out: Outcome::default(), give: None, empty: vec![], known: HashSet::new(), slot: 0, log, again: 0, tries: 0, since: 0 }
    }
    fn say(&self, s: &str) { let s = format!("{s}\n"); unsafe { write(self.log, s.as_ptr(), s.len()); } }
    fn is(&self, p: usize, kind: &[(usize, usize, u64)]) -> bool { !kind.is_empty() && theirs().at(p).is_some_and(|(a, n)| a == p && kind.iter().all(|(o, s, v)| o + s <= n && field(p + o, *s) == *v)) }
    /// Notes every new piece of memory from now on, or stops to.
    fn note(&mut self, on: bool) { self.fresh.clear(); self.entered = 0; theirs().took = if on { Some(|p| { me().fresh.insert(p); }) } else { None }; if on { door().fetch_or(WATCH, SeqCst); } else { door().fetch_and(!WATCH, SeqCst); } }
    /// The instructions themselves: where they are and how much room they take.
    fn steps(&self, code: usize) -> (usize, usize) { let mut p = code; for o in self.facts.way.iter().rev() { p = w(p + o); } if self.facts.way.is_empty() { p += self.facts.start; } let (a, n) = theirs().at(p).unwrap_or((p, 0)); (p, a + n - p) }
    /// What a function's code is made of: everything that was put into memory while it was loaded and that running it can get to.
    fn look(&self, root: usize) -> Tree {
        let mut l: Tree = vec![]; let mut todo = vec![(root, 0)]; let mut of = HashMap::new(); while let Some((at, up)) = todo.pop() {
            if of.contains_key(&at) { continue; } of.insert(at, l.len()); let mut inner = vec![]; let mut order = vec![at]; let mut from = vec![usize::MAX]; /* which field of the code led to each; 0 for things that stand on their own */ let mut own: Vec<Bit> = vec![]; let mut k = 0;
            while k < order.len() { let p = order[k]; k += 1; let n = theirs().at(p).unwrap().1; let mut to = vec![]; let new = self.fresh.contains(&p); let field = from[k - 1];
                if new && field != 0 { for o in (0..n / 8).map(|i| i * 8).filter(|o| p != at || self.facts.needs.iter().any(|x| x == &(*o, 8))) { let q = w(p + o); if theirs().at(q).is_none_or(|x| x.0 != q) { continue; } if self.is(q, &self.facts.codes) { if self.fresh.contains(&q) && q != at { inner.push(Inner { slot: p + o, code: q }); } continue; } let i = order.iter().position(|x| *x == q).unwrap_or_else(|| { order.push(q); from.push(if p == at { o } else if self.facts.things.iter().any(|t| t.0 == field && o % t.1 == t.2) { 0 } else { usize::MAX - 1 }); order.len() - 1 }); to.push((o, i)); } }
                own.push(Bit { at: p, bytes: bytes(p, if new { n } else { n.min(4096) }).to_vec(), to }); if order.len() > 100_000 { break; } }
            for i in inner.iter().rev() { todo.push((i.code, l.len())); } l.push(Code { at, own, inner, up }); }
        for c in &mut l { for i in &mut c.inner { i.code = of[&i.code]; } } l
    }
    /// Whether two pieces say the same. A pointer says what it points to. `field` is the field of the code that led here.
    fn same(&self, a: &Code, i: usize, b: &Code, j: usize, field: usize, thing: bool) -> bool {
        let (x, y) = (&a.own[i], &b.own[j]); if x.at != 0 && x.at == y.at { return true; } if x.bytes.len() != y.bytes.len() { return false; } let hole = |c: &Code, at: usize| c.inner.iter().any(|n| n.slot == at);
        (0..x.bytes.len() / 8).map(|k| k * 8).all(|o| { let (p, q) = (&x.bytes[o..o + 8], &y.bytes[o..o + 8]); if p == q || !thing && hole(a, x.at + o) && hole(b, y.at + o) { return true; } if thing { return (o..o + 8).all(|k| x.bytes[k] == y.bytes[k] || self.facts.head.iter().any(|h| k >= h.0 && k < h.0 + h.1)); }
            let to = |b: &Bit| b.to.iter().find(|t| t.0 == o).map(|t| t.1); matches!((to(x), to(y)), (Some(m), Some(n)) if self.facts.things.iter().any(|t| t.0 == field && o % t.1 == t.2) && self.same(a, m, b, n, field, true)) })
    }
    /// Whether two functions do the same: everything that running them needs is the same. The functions inside them are looked at on their own.
    fn alike(&self, a: &Code, b: &Code) -> bool { a.inner.len() == b.inner.len() && self.facts.needs.iter().all(|(o, n)| self.agree(a, b, *o, *n)) }
    fn agree(&self, a: &Code, b: &Code, o: usize, n: usize) -> bool { let (x, y) = (&a.own[0], &b.own[0]); let to = |b: &Bit| b.to.iter().find(|t| t.0 == o).map(|t| t.1); match (to(x), to(y)) { (Some(i), Some(j)) => self.same(a, i, b, j, o, false), (None, None) => x.bytes[o..o + n] == y.bytes[o..o + n], _ => false } }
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
    fn steps_of<'a>(&self, c: &'a Code) -> &'a [u8] { match self.facts.way.last().and_then(|o| c.own[0].to.iter().find(|t| t.0 == *o)) { Some(t) => &c.own[t.1].bytes, None => &c.own[0].bytes[self.facts.start.min(c.own[0].bytes.len())..] } }

    /// Whether this call runs that code. The room for a call is used again and again, and what was there before may still be seen in it.
    fn runs(&self, call: usize, i: usize, codes: &[(usize, usize)]) -> bool { if self.facts.runs.is_empty() { return true; } let mut p = call; for o in &self.facts.runs { match theirs().at(p + o) { Some((a, n)) if p + o + 8 <= a + n => p = w(p + o), _ => return false } } theirs().at(p + self.facts.holder).is_some() && codes.iter().any(|c| c.0 == i && c.1 == w(p + self.facts.holder)) }
    /// Which of these functions are in the middle of something: a call that runs or was paused keeps where it is, and that is inside the code.
    /// What only used to be a call is told apart by this: nothing leads to it any more.
    fn busy(&self, codes: &[(usize, usize)]) -> HashSet<usize> {
        let f = &self.facts; let mut spans: Vec<(usize, usize, usize)> = codes.iter().map(|(i, at)| { let (p, n) = self.steps(*at); (p, p + n, *i) }).collect(); spans.sort(); let (lo, hi) = (spans.first().map_or(0, |s| s.0), spans.iter().map(|s| s.1).max().unwrap_or(0));
        let hit = |v: usize| -> Option<usize> { if v < lo || v > hi { return None; } let k = spans.partition_point(|s| s.0 <= v); (k > 0 && v < spans[k - 1].1).then(|| spans[k - 1].2) }; let own: HashSet<usize> = if f.way.is_empty() { HashSet::new() } else { codes.iter().map(|c| c.1 + f.way[f.way.len() - 1]).collect() };
        let mut out = HashSet::new(); let mut calls: HashMap<usize, usize> = HashMap::new(); let mut size = 0;
        theirs().each(&mut |p, n| for a in (p..p + n - 7).step_by(8) { let v = w(a); if v >= lo && v <= hi { if let Some(i) = hit(v) { if own.contains(&a) { continue; } match f.at.first() { Some(o) if a >= p + o && !f.up.is_empty() => { if !self.runs(a - o, i, codes) { continue; } calls.insert(a - o, i); if a - o == p { size = n; } } _ => { out.insert(i); } } } } });
        if f.up.is_empty() { extern "C" { static __libc_stack_end: usize; } let here = 0usize; let mut a = &here as *const usize as usize & !7; while a < unsafe { __libc_stack_end } { if let Some(i) = hit(w(a)) { out.insert(i); } a += 8; } }
        if calls.is_empty() { return out; }
        // From everything that points to a call, other than the calls themselves, up to who called it, and so on.
        let (up, down) = (f.up[0], f.down.first().copied().unwrap_or(usize::MAX)); let mut seen: HashSet<usize> = HashSet::new(); let looks = |c: usize| calls.contains_key(&c) || theirs().at(c).is_some_and(|(p, n)| p == c && n == size);
        theirs().each(&mut |p, n| { let call = n == size && looks(p); for a in (p..p + n - 7).step_by(8) { let mut c = w(a); if !theirs().has(c) || !looks(c) { continue; } if call && (a - p == up || a - p == down) || down != usize::MAX && w(c + up) == a.wrapping_sub(down) { continue; } while looks(c) && seen.insert(c) { c = w(c + up); } } });
        for (c, i) in calls { if seen.contains(&c) { out.insert(i); } } out
    }

    /// The new version of a file has just been loaded, and none of it has run. Puts it in the place of the old one, if that can be done now.
    fn update(&mut self, file: usize, new: Tree, text: Vec<u8>, commit: bool) {
        let mut out = Outcome { loaded: true, ..Default::default() }; let trees = std::mem::take(&mut self.files[file].trees); let mut plans = vec![];
        let live: Vec<(usize, usize)> = trees.iter().enumerate().flat_map(|(t, l)| l.iter().enumerate().filter(|c| c.1.at != 0).map(move |(i, c)| (t << 32 | i, c.at))).collect(); let busy = self.busy(&live); let why = unsafe { !getenv(c"MIDAIR_WHY".as_ptr()).is_null() }; if why { for (t, old) in trees.iter().enumerate() { let to = self.pair(old, &new); for (i, c) in old.iter().enumerate() { let d: Vec<usize> = to[i].map_or(vec![], |j| self.facts.needs.iter().filter(|(o, n)| !self.agree(c, &new[j], *o, *n)).map(|x| x.0).collect()); eprintln!("midair: {i} at {:x} is {:?}, differs at {d:?}, inner {} {:?}, busy {}", c.at, to[i], c.inner.len(), to[i].map(|j| new[j].inner.len()), busy.contains(&(t << 32 | i))); } } }
        for (t, old) in trees.iter().enumerate() {
            let to = self.pair(old, &new); let mut put = vec![false; old.len()]; out.top |= !self.alike(&old[0], &new[0]); let mut keep: Vec<(usize, usize, usize)> = vec![];
            for i in 1..old.len() { let Some(j) = to[i] else { continue }; if old[i].at == 0 { continue; } let (a, b) = (&old[i], &new[j]); let changed = !self.alike(a, b); if busy.contains(&(t << 32 | i)) { if changed { out.waits += 1; } continue; } put[i] = true; if changed { out.changed += 1; } }
            // A function that is made from code takes along what the code says it should. What is there already has to be what the new version would have taken.
            for i in 1..old.len() { let Some(j) = to[i].filter(|_| put[i]) else { continue }; let (a, b) = (&old[i], &new[j]); for o in &self.facts.makes { let n = self.facts.needs.iter().find(|x| x.0 == *o).map_or(8, |x| x.1); if self.agree(a, b, *o, n) { continue; }
                let find = |c: &Code| c.own[0].to.iter().find(|t| t.0 == *o).map(|t| t.1); let same = match (find(a), find(b)) { (Some(p), Some(q)) => { let (x, y) = (&a.own[p], &b.own[q]); x.bytes.len() == y.bytes.len() && x.to.len() == y.to.len() && x.to.iter().zip(&y.to).all(|(m, n)| m.0 == n.0 && (x.bytes[m.0..m.0 + 8] == y.bytes[n.0..n.0 + 8] || self.same(a, m.1, b, n.1, *o, true))) } _ => false };
                // It takes the same things, and only finds them somewhere else: as long as the function around it is the old one, they are where they were.
                if same { if !put[old[i].up] { let (p, q) = (find(a).unwrap(), find(b).unwrap()); for k in (0..a.own[p].bytes.len()).step_by(8) { if !a.own[p].to.iter().any(|t| t.0 == k) { keep.push((b.own[q].at + k, a.own[p].at + k, j)); } } } } else { out.cannot.push(format!("a function uses other variables from around it than before")); } } }
            plans.push((to, put, keep));
        }
        // Everything in memory that points to code that goes: functions that somebody holds, functions around it, and the interpreter's own lists.
        let mut to: HashMap<usize, (usize, usize)> = HashMap::new(); let mut slots: HashMap<usize, usize> = HashMap::new(); let mut last: Vec<(usize, usize, usize)> = vec![];
        for (old, (pairs, put, _)) in trees.iter().zip(&plans) { for (i, c) in old.iter().enumerate() { if put[i] { to.insert(c.at, (new[pairs[i].unwrap()].at, i)); } if c.at != 0 { for n in &c.inner { if n.slot != 0 { slots.insert(n.slot, c.at); } } }
            // A function that is in the middle of something stays, also for a new version of the function around it.
            if c.at != 0 && i > 0 && !put[i] && put[c.up] { if let (Some(j), Some(u)) = (pairs[i], pairs[c.up]) { if let Some(n) = new[u].inner.iter().find(|n| n.code == j) { last.push((n.slot, new[u].at, c.at)); } } } } }
        let (lo, hi) = (to.keys().min().copied().unwrap_or(0), to.keys().max().copied().unwrap_or(0)); let mut found = vec![]; let mut odd = vec![];
        if !to.is_empty() { theirs().each(&mut |p, n| for a in (p..p + n - 7).step_by(8) { let v = w(a); if v < lo || v > hi { continue; } let Some((n, _)) = to.get(&v) else { continue }; if a == p + self.facts.holder && self.is(p, &self.facts.holders) { found.push((a, p, *n)); } else if let Some(h) = slots.get(&a) { if !to.contains_key(h) { found.push((a, *h, *n)); } } else if self.facts.links.iter().any(|l| l.1 == a - p && n + 16 > l.0) { } else { odd.push((a - p, field(p + 8, 1))); } }); }
        out.unknown = odd.len(); if !odd.is_empty() && unsafe { !getenv(c"MIDAIR_WHY".as_ptr()).is_null() } { eprintln!("midair: points to code that goes: {odd:?}"); }
        if !commit || out.waits > 0 || out.unknown > 0 || !out.cannot.is_empty() { self.files[file].trees = trees; self.out = out; return; }
        for (_, _, keep) in &plans { for (at, from, _) in keep { unsafe { *(*at as *mut usize) = w(*from); } } } out.holders = found.len(); last.extend(found); for (at, holder, code) in last { unsafe { *(at as *mut usize) = code; midair_after(holder, code); } }
        // From here on, this is the version that is there.
        let mut trees: Vec<Tree> = trees.into_iter().zip(plans).map(|(old, (to, put, _))| { let mut l = new.clone(); let mut has = vec![false; l.len()]; for (i, c) in old.iter().enumerate() { let Some(j) = to[i] else { continue }; has[j] = true; if put[i] { continue; } l[j].at = c.at; for n in &mut l[j].inner { n.slot = c.inner.iter().find(|m| to[m.code] == Some(n.code)).map_or(0, |m| m.slot); } }
            // A new function is there only if the one around it is.
            for j in 1..l.len() { if !has[j] && !l[l[j].up].inner.iter().any(|n| n.code == j && n.slot != 0) { l[j].at = 0; } } l }).collect(); trees.iter_mut().for_each(|t| self.mind(t));
        self.files[file].trees = trees; self.files[file].text = text; self.out = out;
    }

    /// Lets the interpreter load a file once more, the way it loaded its program.
    fn load(&mut self, path: &str, text: Vec<u8>, task: Task) {
        let name = CString::new(path).unwrap(); let was = w(self.slot); let kept = self.opening.take(); self.give = Some((name.clone(), text)); self.task = Some(task); self.out = Outcome::default(); self.note(true);
        unsafe { *(self.slot as *mut usize) = name.as_ptr() as usize; midair_again(); *(self.slot as *mut usize) = was; } self.note(false); self.give = None; self.task = None; self.opening = kept;
    }
    /// A safe moment: the interpreter is about to call something that could load files itself.
    fn rest(&mut self) {
        let t = now(); if t < self.again { return; } if self.since == 0 { self.since = t; } let main = self.files.first().map(|f| f.path.clone()); let Some(main) = main.filter(|_| self.slot != 0) else { return }; door().fetch_and(!SAVED, SeqCst);
        let list: Vec<(usize, Vec<u8>)> = self.files.iter().enumerate().filter_map(|(i, f)| whole(&f.path).filter(|t| !f.text.eq(t) && f.bad.as_ref() != Some(t)).map(|t| (i, t))).collect(); if list.is_empty() { self.since = 0; self.tries = 0; return; }
        if self.empty.is_empty() { self.load(&main, vec![], Task::Empty); if self.empty.is_empty() { self.say("{\"error\":\"an empty program could not be loaded\"}"); return; } }
        let mut all = vec![]; for round in 0..2 { all.clear(); for (i, t) in &list { let path = self.files[*i].path.clone(); self.load(&path, t.clone(), Task::Update { file: *i, text: t.clone(), commit: round == 1 || list.len() == 1 }); let o = std::mem::take(&mut self.out); if !o.loaded { self.files[*i].bad = Some(t.clone()); } all.push((path, o)); } if list.len() == 1 || all.iter().any(|(_, o)| !o.loaded || o.waits > 0 || o.unknown > 0 || !o.cannot.is_empty()) { break; } }
        let took = now() - t; let waits = all.iter().any(|(_, o)| o.waits > 0 || o.unknown > 0); if waits && all.iter().all(|(_, o)| o.loaded && o.cannot.is_empty()) { self.tries += 1; self.again = now() + (took * 20).clamp(2_000_000, 500_000_000); door().fetch_or(SAVED, SeqCst); if self.tries != 1 { return; } }
        for (path, o) in &all { let why = if !o.loaded { "broken" } else if !o.cannot.is_empty() { "cannot" } else if waits { "waits" } else { "done" }; self.say(&format!("{{\"file\":{path:?},\"is\":\"{why}\",\"changed\":{},\"held\":{},\"busy\":{},\"start\":{},\"us\":{},\"waited\":{}}}", o.changed, o.holders, o.waits, o.top, took / 1000, (t - self.since) / 1_000_000)); }
        for (path, o) in &all { if !o.cannot.is_empty() { let i = self.files.iter().position(|f| f.path == *path).unwrap(); self.files[i].bad = list.iter().find(|x| x.0 == i).map(|x| x.1.clone()); } } if !waits { self.since = 0; self.tries = 0; }
    }
    /// Code is about to run that a function points to from `at`. Is it what has just been loaded?
    fn enter(&mut self, code: usize) {
        if theirs().at(code).is_none_or(|x| !self.fresh.contains(&x.0)) { self.entered += 1; if self.entered > 1000 && self.task.is_none() { self.opening = None; self.note(false); } return; }
        if let Some(task) = self.task.take() { let (p, n) = self.steps(code); match task { Task::Empty => self.empty = bytes(p, n).to_vec(), Task::Update { file, text, commit } => { let new = self.look(code); self.update(file, new, text, commit); let k = self.empty.len().min(n); unsafe { std::ptr::copy_nonoverlapping(self.empty.as_ptr(), p as *mut u8, k); } } } self.note(false); return; }
        if let Some((path, text)) = self.opening.take() { let tree = self.look(code); self.mind(&tree); if self.files.iter().all(|f| f.path != path) { let s = format!("{{\"runs\":{path:?},\"functions\":{}}}", tree.len()); self.say(&s); }
            match self.files.iter_mut().find(|f| f.path == path) { Some(f) if f.text == text => f.trees.push(tree), Some(_) => {} None => self.files.push(File { path, text, trees: vec![tree], bad: None }) } } self.note(false);
    }
    /// From now on it matters when one of these is given back.
    fn mind(&mut self, t: &Tree) { for c in t { for p in c.own.iter().map(|b| b.at).chain([c.at]) { if p != 0 && self.known.insert(p) { theirs().watch(p); } } } theirs().gave = Some(|p| me().gone(p)); }
    /// The interpreter gave this back. If it was code, nothing can point to it any more.
    fn gone(&mut self, p: usize) { if !self.known.remove(&p) { return; } for f in &mut self.files { for t in &mut f.trees { for c in t { for b in &mut c.own { if b.at == p { b.at = 0; } } } } } for f in &mut self.files { for t in &mut f.trees { for c in t.iter_mut().filter(|c| c.at == p) { c.at = 0; for n in &mut c.inner { n.slot = 0; } } } f.trees.retain(|t| t.iter().any(|c| c.at != 0)); } }
    /// The program opens a file. If midair is loading one, it gets what midair wants it to see.
    fn opens(&mut self, path: *const c_char, reads: bool) -> Option<i32> {
        if self.log < 0 || path.is_null() { return None; } let p = unsafe { CStr::from_ptr(path) }; if let Some((name, text)) = &self.give { if name.as_c_str() == p { unsafe { let f = memfd_create(c"midair".as_ptr(), 1); let mut k = 0; while k < text.len() { let n = write(f, text[k..].as_ptr(), text.len() - k); if n <= 0 { break; } k += n as usize; } lseek(f, 0, 0); return Some(f); } } return None; }
        if self.task.is_some() || !reads { return None; } let p = p.to_string_lossy().into_owned(); if self.slot == 0 { unsafe { for g in midair_args.iter().take_while(|g| !g.is_null()) { let v = **g; if says(v).as_ref() == Some(&p) { self.slot = *g as usize; } else if safe(v).and_then(says).as_ref() == Some(&p) { self.slot = v; } if self.slot != 0 { break; } } } if self.slot == 0 { return None; } }
        if let Some(t) = whole(&p) { self.opening = Some((p, t)); self.note(true); } None
    }
}
#[no_mangle] pub extern "C" fn midair_load() { me(); }
#[no_mangle] pub extern "C" fn midair_enter(_: usize, code: usize) -> usize { let m = me(); if door().load(Relaxed) & WATCH != 0 { m.enter(code); } code }
#[no_mangle] pub extern "C" fn midair_pause(state: usize) { let m = me(); if door().load(Relaxed) & SAVED != 0 && m.give.is_none() && m.opening.is_none() && unsafe { state == midair_state } { m.rest(); } }
#[no_mangle] pub unsafe extern "C" fn midair_fopen(p: *const c_char, m: *const c_char) -> usize { extern "C" { fn fopen(p: *const c_char, m: *const c_char) -> usize; } match me().opens(p, *m as u8 == b'r') { Some(f) => fdopen(f, m), None => fopen(p, m) } }
#[no_mangle] pub unsafe extern "C" fn midair_fopen64(p: *const c_char, m: *const c_char) -> usize { midair_fopen(p, m) }
#[no_mangle] pub unsafe extern "C" fn midair_freopen(p: *const c_char, m: *const c_char, f: usize) -> usize { extern "C" { fn freopen(p: *const c_char, m: *const c_char, f: usize) -> usize; fn fclose(f: usize) -> i32; } match me().opens(p, *m as u8 == b'r') { Some(g) => { fclose(f); fdopen(g, m) } None => freopen(p, m, f) } }
#[no_mangle] pub unsafe extern "C" fn midair_freopen64(p: *const c_char, m: *const c_char, f: usize) -> usize { midair_freopen(p, m, f) }
#[no_mangle] pub unsafe extern "C" fn midair_open(p: *const c_char, f: i32, m: u32) -> i32 { match me().opens(p, f & 3 == 0) { Some(f) => f, None => open(p, f, m) } }
#[no_mangle] pub unsafe extern "C" fn midair_open64(p: *const c_char, f: i32, m: u32) -> i32 { midair_open(p, f, m) }
#[no_mangle] pub unsafe extern "C" fn midair_openat(d: i32, p: *const c_char, f: i32, m: u32) -> i32 { extern "C" { fn openat(d: i32, p: *const c_char, f: i32, m: u32) -> i32; } match me().opens(p, f & 3 == 0) { Some(f) => f, None => openat(d, p, f, m) } }
#[no_mangle] pub unsafe extern "C" fn midair_openat64(d: i32, p: *const c_char, f: i32, m: u32) -> i32 { midair_openat(d, p, f, m) }
