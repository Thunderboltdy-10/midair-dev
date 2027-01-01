// What midair and all processes of one life of a program share: a piece of memory. Both sides are built from this very file.
pub const SLOTS: usize = 1024; pub const PORTS: usize = 256;
#[repr(C)] pub struct World {
    /** How far the program's clock is behind the real one, in nanoseconds. */ pub lag: AtomicI64,
    /** Whether it is living through something again. */ pub again: AtomicU32,
    /** Whether some files are not where they seem to be. */ pub kept: AtomicU32,
    /** Whether everybody has to ask midair where a file is, since that is about to change. */ pub shut: AtomicU32, /** Whether whoever waits goes on waiting, since somebody else is about to take over. */ pub hold: AtomicU32, /** How often something was moved, so that a path may lead somewhere else. */ pub moved: AtomicU32,
    /** How many threads wait for midair, and not for the world. */ pub asking: AtomicU32, /** How many want to be told when files change. */ pub ears: AtomicU32,
    /** How many things that came in it has got, and what sets its own chance apart from everybody else's. */ pub turn: AtomicU64, pub salt: AtomicU64, /** When the next thing came in back then, if one did. */ pub next: AtomicI64, /** After how many things the first one came in that had no answer yet back then, and after how many all of these had theirs: what the program does now, it did in between. */ pub since: AtomicU64, pub till: AtomicU64, /** How many things had come in a moment later: some programs answer first and do the work then. */ pub soon: AtomicU64,
    /** What chance is made from. */ pub seed: Cell<[u8; 32]>,
    pub waits: [Wait; SLOTS], /** How many of these places were ever used. */ pub high: AtomicU32,
    /** The ports that the program asked for: which one it really has, which one it thinks it has. */ pub ports: [AtomicU64; PORTS], pub homes: [Cell<Peer>; PORTS],
    /** Who really is at the other end of a connection that comes from this port. */ pub peers: [Cell<Peer>; 65536],
    /** Which paths may be somewhere else for this life: whoever finds nothing here does not have to ask. */ pub marks: [AtomicU64; MARKS],
    /** How often somebody was called who waits for a call, by where the call is waited for within a page: that is the same place for every process. */ pub calls: [AtomicU32; 512],
    /** The number that the program has as long as it runs, whichever process is in front, and the one of its first process now. */ pub told: AtomicU32, pub main: AtomicU32, /** Who started it. */ pub over: AtomicU32,
    /** Which threads deal with somebody else in ways that the system does not count. */ pub hands: [AtomicU64; 64],
    /** Which threads are asking for something that is neither on a disk nor the system's own, so that it may take as long as it likes. */ pub outside: [AtomicU32; 64],
    /** Which processes are about to end: they have stopped, and whoever waits for that does not know yet. */ pub going: [AtomicU32; 64],
    /** Directories that this life has for itself: whoever wants to read in one of them does not have to ask where it is. */ pub rooms: [Chamber; CHAMBERS],
    /** What midair has found out about program files, and what it has been told that this life has read: each small program that is started asks the same again. */ pub kinds: [AtomicU64; 512], pub said: [AtomicU64; 8192],
    /** How many processes were started in the same way so far. */ pub whos: [[AtomicU64; 2]; 1024],
}
/// One of these: its name, right after that where it really is, and how long both are. 1: it counts, 2: not any more, and never again.
#[repr(C)] pub struct Chamber { pub state: AtomicU32, pub name: AtomicU32, pub to: AtomicU32, pub text: Cell<[u8; 500]> } pub const CHAMBERS: usize = 256;
/// Tells midair where a process keeps what it wants done with a signal.
#[allow(dead_code)] pub const MARK: u64 = 0x6d69_6461_6972;
pub const MARKS: usize = 16384;
/// The marks of a path and of all that it lies in, and of a directory with such a thing in it.
fn marks(p: &[u8], mut f: impl FnMut(u64, bool)) { let mut h = 0xcbf29ce484222325u64; for (i, c) in p.iter().enumerate() { if *c == b'/' && i > 0 { f(mix(h, 1), false); } h = (h ^ *c as u64).wrapping_mul(0x100000001b3); } f(mix(h, 1), true); }
impl World {
    #[allow(dead_code)] pub fn mark(&self, p: &[u8]) { let set = |h: u64| { self.marks[(h >> 8) as usize % MARKS].fetch_or(1 << (h & 63), SeqCst); }; marks(p, |h, whole| if whole { set(h); }); let up = p.iter().rposition(|c| *c == b'/').unwrap_or(0).max(1); marks(&p[..up], |h, whole| if whole { set(mix(h, 2)); }); self.kept.store(1, SeqCst); }
    #[allow(dead_code)] pub fn hand(&self, t: u32) { self.hands[t as usize >> 6 & 63].fetch_or(1 << (t & 63), SeqCst); }
    #[allow(dead_code)] pub fn handed(&self, t: u32) -> bool { self.hands[t as usize >> 6 & 63].load(SeqCst) >> (t & 63) & 1 != 0 }
    /// One more that was started like this, and which one of them it is.
    #[allow(dead_code)] pub fn one_more(&self, k: u64) -> Option<u64> { let k = k.max(1); (0..8).find_map(|i| { let e = &self.whos[(k >> 5) as usize % 1024 ^ i]; let was = e[0].compare_exchange(0, k, SeqCst, SeqCst).unwrap_or_else(|w| w); (was == 0 || was == k).then(|| e[1].fetch_add(1, SeqCst) + 1) }) }
    #[allow(dead_code)] pub fn give_room(&self, name: &[u8], to: &[u8]) -> bool { if name.len() + to.len() > 500 { return false; } for r in &self.rooms { let s = r.state.load(Acquire); if s == 0 { let mut b = [0u8; 500]; b[..name.len()].copy_from_slice(name); b[name.len()..name.len() + to.len()].copy_from_slice(to); r.text.put(b); r.name.store(name.len() as u32, Relaxed); r.to.store(to.len() as u32, Relaxed); r.state.store(1, Release); return true; } if s == 1 && r.name.load(Relaxed) as usize == name.len() && r.text.get()[..name.len()] == *name { return false; } } false }
    #[allow(dead_code)] pub fn end_room(&self, name: &[u8]) { for r in &self.rooms { if r.state.load(Acquire) == 1 && r.name.load(Relaxed) as usize == name.len() && r.text.get()[..name.len()] == *name { r.state.store(2, SeqCst); } } }
    /// A place for somebody who waits. The first ones are used again and again, so that not all of them have to be looked at.
    #[allow(dead_code)] pub fn place(&self, who: u32) -> Option<usize> { for i in 0..SLOTS { let k = i / 32 * 32 + (who as usize + i) % 32; let s = &self.waits[k]; if s.who.load(Relaxed) == 0 && s.who.compare_exchange(0, who, SeqCst, Relaxed).is_ok() { let n = k as u32 / 32 * 32 + 32; if self.high.load(SeqCst) < n { self.high.fetch_max(n, SeqCst); } return Some(k); } } None }
    #[allow(dead_code)] pub fn waiting(&self) -> &[Wait] { &self.waits[..(self.high.load(SeqCst) as usize).min(SLOTS)] }
    pub fn marked(&self, p: &[u8], list: bool) -> bool { let is = |h: u64| self.marks[(h >> 8) as usize % MARKS].load(SeqCst) >> (h & 63) & 1 != 0; let mut r = false; marks(p, |h, whole| r |= is(h) || list && whole && is(mix(h, 2))); r }
}
/// A thread that waits: until when by the program's clock, which thread it is, and how many waits there were in this place.
#[repr(C)] pub struct Wait { pub end: AtomicI64, pub who: AtomicU32, pub nth: AtomicU32 }
#[repr(C)] #[derive(Clone, Copy, Debug, PartialEq)] pub struct Peer { pub family: u16, pub port: u16, pub addr: [u8; 16] }
/// A place that only midair writes to, and only before the program is told to look there.
#[repr(transparent)] pub struct Cell<T>(std::cell::UnsafeCell<T>);
unsafe impl<T: Copy + Send> Sync for Cell<T> {}
#[allow(dead_code)] impl<T: Copy> Cell<T> { pub fn put(&self, v: T) { unsafe { std::ptr::write_volatile(self.0.get(), v); } } pub fn get(&self) -> T { unsafe { std::ptr::read_volatile(self.0.get()) } } }

// ---- Ports

/// Tries to get a port of its own for somebody: any that the system gives, and if it has none left, since very many connections were there a moment ago, one of those
/// that it gives to nobody by itself. `get` says whether it worked.
#[allow(dead_code)] pub fn port(who: u32, mut get: impl FnMut(u16) -> bool) -> bool { get(0) || (0..4096u32).any(|i| get(10240 + (who.wrapping_mul(7919).wrapping_add(i * 31) % 22528) as u16)) }

// ---- Chance

/// ChaCha20.
pub fn block(key: &[u8; 32], count: u32, nonce: [u32; 3]) -> [u8; 64] {
    let mut s = [0x61707865, 0x3320646e, 0x79622d32, 0x6b206574, 0, 0, 0, 0, 0, 0, 0, 0, count, nonce[0], nonce[1], nonce[2]]; for i in 0..8 { s[4 + i] = u32::from_le_bytes(key[i * 4..i * 4 + 4].try_into().unwrap()); } let mut x = s;
    fn q(x: &mut [u32; 16], a: usize, b: usize, c: usize, d: usize) { x[a] = x[a].wrapping_add(x[b]); x[d] = (x[d] ^ x[a]).rotate_left(16); x[c] = x[c].wrapping_add(x[d]); x[b] = (x[b] ^ x[c]).rotate_left(12); x[a] = x[a].wrapping_add(x[b]); x[d] = (x[d] ^ x[a]).rotate_left(8); x[c] = x[c].wrapping_add(x[d]); x[b] = (x[b] ^ x[c]).rotate_left(7); }
    for _ in 0..10 { q(&mut x, 0, 4, 8, 12); q(&mut x, 1, 5, 9, 13); q(&mut x, 2, 6, 10, 14); q(&mut x, 3, 7, 11, 15); q(&mut x, 0, 5, 10, 15); q(&mut x, 1, 6, 11, 12); q(&mut x, 2, 7, 8, 13); q(&mut x, 3, 4, 9, 14); }
    let mut o = [0u8; 64]; for i in 0..16 { o[i * 4..i * 4 + 4].copy_from_slice(&x[i].wrapping_add(s[i]).to_le_bytes()); } o
}
pub fn mix(a: u64, b: u64) -> u64 { let x = (a ^ b.wrapping_mul(0x9E3779B97F4A7C15)).wrapping_mul(0xBF58476D1CE4E5B9); x ^ x >> 31 }

// ---- What a program was told that it could not have known

/// Chance and the time of day go into names, dates and secrets, so whoever lives through something again has to be told the same. But it need not ask in the
/// same way: its threads may share their work differently, and a new version may ask more than the old one. So it is written down who was told what, and
/// after how many things had come in. Whoever asks again gets what belongs to the same moment: what this thread got then, or else what nobody asked for yet.
/// Somebody may already have come while the program was still starting. Who lives through it again starts before anybody comes, so what a process is told until it
/// lets in the first one is also found by how many times that thread has asked.
pub const PAGES: usize = 1 << 20; pub const CHAINS: usize = 1 << 14;
#[repr(C)] pub struct Entry { /** 1 as soon as it is written, and above that the place in the program's code that asked, if that is known. */ pub ready: AtomicU32, pub kind: u32, pub turn: u64, pub who: u64, pub me: u64, pub nth: u64, pub a: u64, pub b: u64, /** What a thread asked for before its process let anybody in: how many times it had asked, from 1 on, and the one before in the same chain. */ pub early: u32, pub last: u32, /** How much of the list of the life before there was when this one asked. */ pub saw: u64 }
#[repr(C)] pub struct Book { pub count: AtomicU64, /** Where to look first in the book of the life before, and what was already taken out of it. */ pub from: AtomicU64, pub used: [AtomicU64; PAGES / 64], /** How many entries at the very end of the list are from lives before this one: what nobody has asked for again since. */ pub left: AtomicU64, /** Whether anybody was let in at all. */ pub serves: AtomicU64, /** Where each chain of what was asked early ends. */ pub chains: [AtomicU32; CHAINS], pub list: [std::cell::UnsafeCell<Entry>; PAGES] }
/// For how many things that come in what nobody has taken is still there as the last choice.
const LEFT: u64 = 64;
#[derive(Clone, Copy)] pub struct Books { pub own: *const Book, pub old: *const Book } unsafe impl Send for Books {} unsafe impl Sync for Books {}
pub const CLOCK: u32 = u32::MAX; pub const STEADY: u32 = u32::MAX - 1;
/// What the time that only ever goes on was last, for any thread of this process: whoever asks next never gets less. Systems have more than one such clock.
#[allow(dead_code)] struct Steady { at: AtomicI64, real: AtomicI64 } #[allow(dead_code)] static STEADIES: [Steady; 24] = [const { Steady { at: AtomicI64::new(0), real: AtomicI64::new(0) } }; 24];
/// Nor does it ever stand still, since programs find out how fast they are by doing twice as much until some time has passed: a few milliseconds without any
/// would become many seconds. Whoever was told something later goes on from there, at half the speed, until the clock has caught up. `real`: the real time.
#[allow(dead_code)] fn never_back(which: usize, n: i64, real: i64) -> i64 { let s = &STEADIES[which.min(23)]; let last = s.at.load(SeqCst); if n >= last { s.real.store(real, SeqCst); return n.max(s.at.fetch_max(n, SeqCst)); }
    let on = last + (real - s.real.swap(real, SeqCst)).max(0) / 2; on.max(s.at.fetch_max(on, SeqCst)) }
/// Whoever asks for the time all the time does not make anything of every answer: the first ones count, and then fewer and fewer.
#[allow(dead_code)] pub fn counts_much(k: u64) -> bool { k < 32 || k & ((1 << (59 - k.leading_zeros())) - 1) == 0 }
/// How much of the list this life has written.
impl Book { fn end(&self) -> usize { (self.count.load(SeqCst) as usize).min(PAGES - self.left.load(SeqCst) as usize) } }
#[allow(dead_code)] fn chain(kind: u32, who: u64, me: u64, early: u32) -> usize { (mix(mix(who, me), (kind as u64) << 32 | early as u64) >> 20) as usize % CHAINS }
#[allow(dead_code)] fn after(who: u64, drawn: u64) -> usize { (mix(who, drawn) >> 20) as usize % CHAINS }
/// Whether this process has let anybody in.
#[allow(dead_code)] static SERVES: AtomicU32 = AtomicU32::new(0);
/// Whether every answer counts: that of a program that starts may go into a secret that it keeps.
#[allow(dead_code)] fn at_first(n: u64) -> bool { n < 4096 && SERVES.load(Relaxed) == 0 }
/// How many times a thread has asked for something, as long as its process has not let anybody in, and 0 after that.
#[allow(dead_code)] fn early(n: u64) -> u32 { if SERVES.load(Relaxed) == 0 { n.min(u32::MAX as u64 - 1) as u32 + 1 } else { 0 } }
impl Books {
    /// Somebody is let in.
    #[allow(dead_code)] fn serve(&self) { if SERVES.load(Relaxed) == 0 { SERVES.store(1, SeqCst); if !self.own.is_null() { unsafe { &*self.own }.serves.store(1, SeqCst); } } }
    fn put(&self, kind: u32, turn: u64, who: u64, me: u64, nth: u64, a: u64, b: u64, site: u32, early: u32, saw: u64) { if self.own.is_null() { return; } let o = unsafe { &*self.own }; let end = PAGES - o.left.load(Relaxed) as usize; if o.count.load(Relaxed) >= end as u64 { return; } let i = o.count.fetch_add(1, SeqCst) as usize; if i >= end { return; } let e = o.list[i].get(); unsafe { (*e).kind = kind; (*e).turn = turn; (*e).who = who; (*e).me = me; (*e).nth = nth; (*e).a = a; (*e).b = b; (*e).early = early; (*e).saw = saw; if let Some(c) = if early != 0 { Some(chain(kind, who, me, early)) } else if kind == CLOCK && b != 0 { Some(after(who, b)) } else { None } { (*e).last = o.chains[c].swap(i as u32 + 1, SeqCst); } (*e).ready.store(1 | site << 1, Release); } }
    /// What the same thread got then when it had asked as many times, before its process let anybody in.
    fn find_early(&self, kind: u32, who: u64, me: u64, early: u32, fits: impl Fn(&Entry) -> bool) -> Option<(u64, u64, u64)> {
        if early == 0 { None } else { /* Where nobody is ever let in, nobody can come early either, and only what was asked before anything came in belongs to the start. */ let any = !self.old.is_null() && unsafe { &*self.old }.serves.load(SeqCst) != 0; self.chained(chain(kind, who, me, early), |e| e.kind == kind && e.who == who && e.me == me && e.early == early && (any || e.turn == 0) && fits(e)) }
    }
    fn chained(&self, c: usize, fits: impl Fn(&Entry) -> bool) -> Option<(u64, u64, u64)> {
        if self.old.is_null() || self.own.is_null() { return None; } let (old, own) = unsafe { (&*self.old, &*self.own) }; let mut i = old.chains[c].load(SeqCst) as usize;
        while i != 0 { let e = unsafe { &*old.list[i - 1].get() }; if e.ready.load(Acquire) == 0 { return None; } if fits(e) && own.used[(i - 1) / 64].fetch_or(1 << ((i - 1) % 64), SeqCst) >> ((i - 1) % 64) & 1 == 0 { return Some((e.a, e.b, e.me)); } i = e.last as usize; } None }
    /// What fits best of what nobody has taken yet: the smaller the rank, the better, and nothing is better than `perfect`.
    fn find<K: Ord>(&self, since: u64, till: u64, perfect: K, rank: impl Fn(&Entry) -> Option<K>) -> Option<(u64, u64, u64)> {
        if self.old.is_null() || self.own.is_null() { return None; } let (old, own) = unsafe { (&*self.old, &*self.own) }; let end = old.end();
        loop { let mut best: Option<(K, usize)> = None; let start = own.from.load(SeqCst) as usize; let mut early = true;
            // Whatever was taken already is passed over 64 at a time: a program may ask for chance a hundred thousand times.
            'all: for word in start / 64..end.div_ceil(64) { let mut free = !own.used[word].load(SeqCst); if early && free == 0 { own.from.fetch_max((word as u64 + 1) * 64, SeqCst); }
                while free != 0 { let i = word * 64 + free.trailing_zeros() as usize; free &= free - 1; if i < start { continue; } if i >= end { break 'all; } let e = unsafe { &*old.list[i].get() }; if e.ready.load(Acquire) == 0 { early = false; continue; } if e.turn + LEFT < since { if early { own.from.fetch_max(i as u64 + 1, SeqCst); } continue; } early = false; if e.turn > till + 2 { break 'all; } if let Some(k) = rank(e) { let done = k == perfect; if best.as_ref().is_none_or(|b| k < b.0) { best = Some((k, i)); } if done { break 'all; } } } }
            let (_, i) = best?; if own.used[i / 64].fetch_or(1 << (i % 64), SeqCst) >> (i % 64) & 1 == 0 { let e = unsafe { &*old.list[i].get() }; return Some((e.a, e.b, e.me)); } }
    }
    /// The same among what is from lives before the old one: it may not have asked for something because it did not work, or did something else for a while.
    fn find_left<K: Ord>(&self, turn: u64, rank: impl Fn(&Entry) -> Option<K>) -> Option<(u64, u64, u64)> {
        if self.old.is_null() || self.own.is_null() { return None; } let (old, own) = unsafe { (&*self.old, &*self.own) }; let at = |i: usize| unsafe { &*old.list[i].get() }; let (mut from, mut to) = (PAGES - old.left.load(SeqCst) as usize, PAGES); while from < to { let m = (from + to) / 2; if at(m).turn + 1 < turn { from = m + 1; } else { to = m; } }
        loop { let (_, i) = (from..PAGES).take_while(|i| at(*i).turn <= turn + 1).filter(|i| own.used[i / 64].load(SeqCst) >> (i % 64) & 1 == 0).filter_map(|i| Some((rank(at(i))?, i))).min()?; if own.used[i / 64].fetch_or(1 << (i % 64), SeqCst) >> (i % 64) & 1 == 0 { let e = at(i); return Some((e.a, e.b, e.me)); } }
    }
    /// Keeps for the lives to come what the old one had from chance and this one has not asked for: if they do again, they get it. It is called once, when this one takes over.
    #[allow(dead_code)] pub fn keep(&self) { if self.old.is_null() || self.own.is_null() { return; } let (old, own) = unsafe { (&*self.old, &*self.own) }; let (mut a, mut b, end) = (0, PAGES - old.left.load(SeqCst) as usize, old.end()); let at = |i: usize| unsafe { &*old.list[i].get() }; let good = |i: usize| own.used[i / 64].load(SeqCst) >> (i % 64) & 1 == 0 && at(i).kind < STEADY && at(i).ready.load(Acquire) != 0;
        let much = (0..end).chain(b..PAGES).filter(|i| good(*i)).count().min(PAGES / 4).min((PAGES - PAGES / 16).saturating_sub(own.end())); let mut to = PAGES - much; while to < PAGES { while a < end && !good(a) { a += 1; } while b < PAGES && !good(b) { b += 1; } let i = if a < end && (b >= PAGES || at(a).turn < at(b).turn) { a += 1; a - 1 } else if b < PAGES { b += 1; b - 1 } else { break };
            let (e, n) = (at(i), own.list[to].get()); unsafe { (*n).kind = e.kind; (*n).turn = e.turn; (*n).who = e.who; (*n).me = e.me; (*n).nth = e.nth; (*n).a = e.a; (*n).b = e.b; (*n).ready.store(e.ready.load(SeqCst), Release); } to += 1; } /* Something may have been asked for just now. */ for i in to..PAGES { unsafe { (*own.list[i].get()).turn = u64::MAX; } } own.left.store(much as u64, SeqCst); }
    /// How much the life before has written by now. What is only just being written is not there yet, and nor is what comes after that.
    fn there(&self) -> u64 { if self.old.is_null() { return 0; } let old = unsafe { &*self.old }; let n = old.end(); let mut k = n; for i in n.saturating_sub(64)..n { if unsafe { &*old.list[i].get() }.ready.load(Acquire) == 0 { k = i; break; } } k as u64 }
    /// All that the life before (0) or this one (1) got from chance, or every time of the day that it was told, and for each of it where in its list it is, from 1 on, or 0 if that is from an even earlier life. Nothing at all if it was too much to be written down.
    #[allow(dead_code)] pub fn whole(&self, which: usize, clock: bool, mut f: impl FnMut(&Entry, u64)) -> bool { let b = [self.old, self.own][which]; if b.is_null() { return false; } let b = unsafe { &*b }; let (end, left) = (b.end(), PAGES - b.left.load(SeqCst) as usize); if b.count.load(SeqCst) as usize >= left { return false; }
        for i in (0..end).chain(left..PAGES) { let e = unsafe { &*b.list[i].get() }; if e.ready.load(Acquire) != 0 && (if clock { e.kind == CLOCK } else { e.kind < STEADY }) && e.turn != u64::MAX { f(e, if i < end { i as u64 + 1 } else { 0 }); } } true }
    /// Whether anybody has asked from this place before. If the library that asks is another one now, nobody has.
    fn asked_from(&self, site: u32) -> bool { static SEEN: [AtomicU64; 64] = [const { AtomicU64::new(0) }; 64]; static TO: AtomicU64 = AtomicU64::new(0); if self.old.is_null() { return false; } let old = unsafe { &*self.old }; let end = old.count.load(SeqCst).min(PAGES as u64);
        for i in TO.load(SeqCst)..end { let s = unsafe { &*old.list[i as usize].get() }.ready.load(Acquire); if s == 0 { break; } SEEN[(s >> 7) as usize % 64].fetch_or(1 << (s >> 1 & 63), SeqCst); TO.fetch_max(i + 1, SeqCst); } SEEN[(site >> 6) as usize % 64].load(SeqCst) >> (site & 63) & 1 != 0 }
    /// Who got what chance, in both lives, to see for oneself.
    #[allow(dead_code)] pub fn all(&self, mut f: impl FnMut(usize, &Entry, u64)) { for (n, b) in [self.old, self.own].iter().enumerate() { if b.is_null() { continue; } let b = unsafe { &**b }; for i in (0..b.end()).chain(PAGES - b.left.load(SeqCst) as usize..PAGES) { let e = unsafe { &*b.list[i].get() }; if e.kind < STEADY { f(n, e, e.ready.load(SeqCst) as u64 >> 1); } } } }
    /// `site`: where in the program's code it is asked from, or 0. That is the same place for every thread and in every life, so nobody gets by mistake what was
    /// meant for something quite different, only because another thread was faster this time.
    pub fn chance(&self, w: &World, who: u64, me: u64, nth: u64, site: u32, early: u32, b: &mut [u8]) -> u64 {
        let saw = self.there(); let (turn, kind) = (w.turn.load(SeqCst), b.len().min(STEADY as usize - 1) as u32); let (since, till) = (w.since.load(SeqCst).min(turn), w.till.load(SeqCst).max(turn)); let soon = w.soon.load(SeqCst).max(till); let then = if w.again.load(SeqCst) != 0 {
            let fits = |e: &Entry| e.kind == kind && e.who == who && /* Where many share the work, somebody may have taken what was not meant for it, and what it left behind is still needed. */ e.turn + LEFT >= since && (e.turn <= till + 1 || e.turn <= soon && e.me == me && e.nth == nth); /* A thread that was only made for somebody is the same one again. Those that share all the work take what comes next, so there it is the order that counts. How many times a thread has asked says nothing: a version may well ask once more than the one before, and everything after that is still the same. */ let key = |e: &Entry| (e.turn < since || e.turn > till, nth < 32 && (e.me != me || e.nth >= 32)); let there = |e: &Entry| { let s = e.ready.load(Relaxed) >> 1; s == site || s == 0 || site == 0 };
            let near = |so: bool| self.find(since, soon, (false, false), |e| (fits(e) && there(e) && (so || e.turn == turn)).then(|| key(e)));
            (if turn == 0 && early != 0 { near(false).or_else(|| self.find_early(kind, who, me, early, |e| there(e))) } else { None }).or_else(|| near(true)).or_else(|| if self.asked_from(site) { None } else { self.find(since, soon, (false, false), |e| fits(e).then(|| key(e))) }).or_else(|| self.find_left(turn, |e| (fits(e) && there(e)).then(|| (e.turn != turn, e.me != me)))) } else { None };
        let (k, n) = then.map_or_else(|| (mix(mix(mix(mix(who, me), w.salt.load(SeqCst)), turn), kind as u64), nth), |x| (x.0, x.1)); self.put(kind, turn, who, me, nth, k, n, site, early, saw); let seed = w.seed.get();
        for (i, c) in b.chunks_mut(64).enumerate() { let k = block(&seed, i as u32, [k as u32, (k >> 32) as u32 ^ (n >> 32) as u32, n as u32]); c.copy_from_slice(&k[..c.len()]); } mix(k, n) | 1
    }
    /// The time of the day for a thread. `t`: after how many things it asked last, how many times since then, what it was told, how many times in all, and what the clock said then.
    #[allow(dead_code)] pub fn day(&self, w: &World, t: &core::cell::Cell<(u64, u64, i64, u64, i64)>, me: impl FnOnce() -> (u64, u64), n: i64, drawn: u64) -> i64 {
        let turn = w.turn.load(SeqCst); let (was, k, last, all, real) = t.get(); let k = if was == turn { k } else { 0 }; let least = if (last - n).abs() < 2_000_000_000 { last } else { 0 };
        // Whoever needs longer this time is still between the same two things. What is asked for now was there before the second one came, and must not seem to be newer
        // than what belongs to that. But for somebody who asks all the time and waits for it to go on it does,
        // and as fast as ever for whoever does nothing else. Whoever works in between is only slower this time, so for them it goes on slowly.
        let next = w.next.load(SeqCst); let now = if next != 0 && n > next && w.again.load(SeqCst) != 0 { if k < 32 { next } else { let e = (n - real.max(next)).max(0); least.max(next) + e.min(2_000) + (e - 2_000).max(0) / 8 } } else { n };
        let o = if counts_much(k) || at_first(all) || drawn != 0 { let (who, me) = me(); self.clock(w, CLOCK, who, me, k, early(all), drawn, turn, (n, now), least) } else { now.max(least) }; t.set((turn, k + 1, o, all + 1, n)); o
    }
    /// `nth`: how many times this thread asked for the time since the last thing came in. `drawn`: what stands for the chance that it has just been given, if it has: makers of secrets
    /// stir the time into what they got from chance, so the two belong together, however often somebody had asked for the time before that. `least`: what it must not go behind.
    /// `own`: what the clock of this life says, and `now`: what it is taken for.
    pub fn clock(&self, w: &World, kind: u32, who: u64, me: u64, nth: u64, early: u32, drawn: u64, turn: u64, (own, now): (i64, i64), least: i64) -> i64 {
        let soon = |e: &Entry| (e.a as i64).abs_diff(own) < 10_000_000_000;
        if drawn != 0 && early == 0 && w.again.load(SeqCst) != 0 { if let Some(x) = self.chained(after(who, drawn), |e| e.kind == kind && e.who == who && e.b == drawn && soon(e)) { self.put(kind, turn, who, me, nth, x.0, drawn, 0, 0, 0); return x.0 as i64; } }
        let near = |e: &Entry| (e.a as i64).abs_diff(now); let then = if w.again.load(SeqCst) != 0 { if turn == 0 { self.find_early(kind, who, me, early, |e| soon(e)) } else { None }.or_else(|| if !counts_much(nth) { None } else { /* The old one may still have been at this when the next thing came in, and then it was told the rest after that. */ let till = w.till.load(SeqCst).max(turn); let much = nth >= 32;
            self.find(turn, till, (false, false, 0), |e| (e.kind == kind && e.who == who && e.turn >= turn && if e.me == me { e.turn <= till && near(e) < 2_000_000_000 } else { e.turn == turn && near(e) < 50_000_000 }).then(|| (e.me != me, e.turn != turn, if e.me == me && !much { 0 } else { near(e) }))) }) } else { None };
        let t = then.map_or(now, |x| x.0 as i64).max(least); self.put(kind, turn, who, me, nth, t as u64, drawn, 0, early, 0);
        // Until the first thing comes in, the whole clock follows what this thread was told back then. Starting may take longer this time, and a program may well do something else because of that.
        if turn == 0 && then.is_some_and(|x| x.2 == me) && t != own { let _ = w.lag.fetch_update(SeqCst, SeqCst, |l| Some((l + own - t).max(0))); } t
    }
}
