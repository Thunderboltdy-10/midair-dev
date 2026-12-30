//! Finds out what changed between two builds, and what of that can go live while old data is around.
//!
//! The rule everything follows from: a function may take over from its old version only if everything it can be
//! handed by code or memory that is already there still has the shape it expects. If not, the old version stays
//! for what already exists, and whoever calls it is treated as changed too, up to the first place where new things are made.
use crate::fast::*;
use crate::lang::{self, plain, raw as raw_name, Holds};
use crate::places::*;
use crate::read::*;
use std::collections::{BTreeMap, BTreeSet};
use std::hash::{Hash, Hasher};

fn hash<T: Hash + ?Sized>(x: &T) -> u64 { let mut h = Print::default(); x.hash(&mut h); h.finish() }

/// One piece of a program: a function, or data up to the next thing anybody points to.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug, PartialOrd, Ord)]
pub enum At { Func(usize), Data(u32), Thread(u32), Lost }

/// Things in groups that go by a number: `get(name)` gives all that are called that.
#[derive(Default)] pub struct Groups { keys: Vec<u32>, from: Vec<u32>, /** Where to look for a number, by its first bits. */ near: Vec<u32>, bits: u32, list: Vec<u32> }
impl Groups {
    fn new(l: Vec<(u32, u32)>) -> Self {
        let mut l = sort(l, |x| x.0); for g in l.chunk_by_mut(|a, b| a.0 == b.0) { if g.len() > 1 { g.sort_unstable(); } } l.dedup(); let (mut keys, mut from) = (Vec::with_capacity(l.len()), Vec::with_capacity(l.len() + 1)); for (i, x) in l.iter().enumerate() { if keys.last() != Some(&x.0) { keys.push(x.0); from.push(i as u32); } } from.push(l.len() as u32);
        let top = keys.last().copied().unwrap_or(0); let bits = (top / (keys.len() as u32 + 1) + 1).ilog2(); let mut near = vec![0u32; (top >> bits) as usize + 2]; let mut i = 0; for (k, n) in near.iter_mut().enumerate() { while i < keys.len() && ((keys[i] >> bits) as usize) < k { i += 1; } *n = i as u32; } Groups { keys, from, near, bits, list: l.into_iter().map(|x| x.1).collect() }
    }
    fn seat(&self, k: u32) -> Option<usize> { let i = (k >> self.bits) as usize; if i + 1 >= self.near.len() { return None; } let a = self.near[i] as usize; let l = &self.keys[a..self.near[i + 1] as usize]; let i = l.partition_point(|x| *x < k); (l.get(i) == Some(&k)).then_some(a + i) }
    pub fn get(&self, k: u32) -> &[u32] { self.seat(k).map_or(&[], |i| &self.list[self.from[i] as usize..self.from[i + 1] as usize]) }
}
pub struct Side<'a> {
    pub b: &'a Build, p: Places, names: Map<u32, Word>, threads: Map<u32, Word>,
    pub rename: &'a crate::names::Names, shapes: Vec<u64>, whole: Groups, /** For each set of packages which of several versions it means. */ tags: Vec<u64>, /** Places of functions that share their name with others. */ twins: Vec<bool>, exact: Vec<u64>, /** The type that is written out for each one that is only announced, or that is another one with something added. */ real: Vec<u32>, labels: Vec<u64>, inner: Vec<Span>, within: Vec<u32>, called: Vec<Word>, dyns: Map<u32, Vec<Word>>, gives: Map<Word, Vec<u32>>, /** Which functions are Rust's own. */ plain: Vec<bool>,
}

impl<'a> Side<'a> {
    pub fn new(b: &'a Build, rename: &'a crate::names::Names) -> Self {
        let mut names = Map::default(); for d in &b.data { names.entry(d.at).or_insert_with(|| rename.old(d.name)); }
        let threads = b.threads.iter().chain(b.data.iter()).map(|d| (d.at, rename.old(d.name))).collect(); let p = Places::new(b); crate::mark("    places");
        let whole = Groups::new(b.all_types().filter_map(|(i, t)| if let Type::Parts { name, whole: true, .. } = t { Some((*name, i)) } else { None }).collect());
        let real = fill(b.types.len(), 1 << 14, |x, y| { let whole = &whole; (x..y).map(move |i| { let mut t = b.first + i as u32; loop { match b.ty(t) { Type::Parts { name, whole: false, .. } => break b.exact.get(&t).copied().or_else(|| whole.get(name).first().copied()).unwrap_or(t), Type::Same(u) if u != t => t = u, _ => break t } } }) });
        // What a list holds is not in its layout, where it is only bytes somewhere, but in its name: `Vec<app::Item>`.
        type Found = (Vec<(u32, Vec<u32>)>, Vec<(u32, Vec<Word>)>);
        let l: Vec<Found> = pieces(b.types.len(), 1 << 13, |a, e| { let mut o: Found = Default::default(); for i in a..e { let Type::Parts { name, whole: true, .. } = b.types[i] else { continue }; let name = text(name); let t = b.first + i as u32;
            let l: Vec<Word> = lang::traits(name).into_iter().map(|x| word(&rename.to_old(x))).collect(); if !l.is_empty() { o.1.push((t, l)); }
            let mut v = vec![]; held(name, &whole, &mut v); if !v.is_empty() { o.0.push((t, v)); } } o });
        let mut inner = vec![Span::default(); b.types.len()]; let mut within = vec![]; let mut dyns = Map::default(); for (a, d) in l { for (t, v) in a { inner[(t - b.first) as usize] = Span { at: within.len() as u32, n: v.len() as u32 }; within.extend(v); } dyns.extend(d); }
        Side { b, p, names, threads, rename, shapes: vec![0; b.types.len()], whole, tags: vec![], twins: vec![], exact: vec![0; b.types.len()], real, labels: vec![0; b.types.len()], inner, within, called: vec![], dyns, gives: Map::default(), plain: spread(b.funcs.len(), |i| lang::plain_own(text(b.funcs[i].name))) }
    }
    /// What an address leads to, by its number.
    #[inline] pub fn find(&self, k: usize) -> At { match self.p.to[k] { LOST => At::Lost, i => self.thing(i as usize) } }
    fn thing(&self, i: usize) -> At { let h = self.p.heads.l.len(); if i < h { At::Func(self.p.who[i] as usize) } else if i < h + self.p.starts.l.len() { At::Data(self.p.starts.l[i - h]) } else { At::Thread(self.p.at(i)) } }
    /// How far into it.
    pub fn off(&self, k: usize) -> i64 { self.p.off(self.b, k) }
    /// Says which version of a package something belongs to, if a program has more than one of it.
    fn tag(&self, at: u32) -> u64 { self.p.marks.is(at).map_or(0, |i| self.tags[self.p.mark[i] as usize]) }
    fn set_tags(&mut self, many: &Set<String>) -> Set<u64> { self.tags = self.b.sets.iter().map(|l| { let l: Vec<&(String, String)> = l.iter().map(|i| &self.b.packs[*i as usize]).filter(|p| many.contains(&p.0)).collect(); if l.is_empty() { 0 } else { hash(&l) | 1 } }).collect(); let mut l = vec![false; self.tags.len()]; for k in &self.p.mark { l[*k as usize] = true; } self.tags.iter().zip(l).filter(|x| x.1 && *x.0 != 0).map(|x| *x.0).collect() }
    /// All functions with one of these names.
    fn called_so<'g>(&'g self, g: &'g Groups, k: &'g (u32, u64)) -> impl Iterator<Item = usize> + 'g { g.get(k.0).iter().map(|i| *i as usize).filter(|i| self.tag(self.b.funcs[*i].at) == k.1) }
    fn set_twins(&mut self, many: &Set<(u32, u64)>, g: &Groups) -> Vec<bool> { let (mut l, mut all) = (vec![false; self.p.heads.l.len()], vec![false; self.b.funcs.len()]); for i in many.iter().flat_map(|k| self.called_so(g, k)) { all[i] = true; l[self.p.heads.is(self.b.funcs[i].at).unwrap()] = true; } self.twins = l; all }
    pub fn end(&self, at: u32) -> u32 { let i = self.p.starts.last(at).map_or(0, |i| i + 1); self.p.starts.l.get(i).copied().unwrap_or(at) }
    pub fn name(&self, at: u32) -> Option<Word> { self.names.get(&at).copied() }
    pub fn thread(&self, at: u32) -> Option<Word> { self.threads.get(&at).copied() }
    /// The linker keeps functions with the same content only once, under all their names. The one both builds know stands for it.
    pub fn call_them(&mut self, both: &[bool]) { let s = &*self; let l = fill(s.p.who.len(), 1 << 13, |x, y| (x..y).map(|i| { let mut c = NONE; for f in &s.b.funcs[s.p.who[i] as usize..s.p.who.get(i + 1).map_or(s.b.funcs.len(), |k| *k as usize)] { if f.name == nameless() { continue; } let n = s.rename.old(f.name); if c == NONE || n != c && (!both[n as usize], text(n)) < (!both[c as usize], text(c)) { c = n; } } c })); self.called = l; }
    /// What each thing stands for, in words that mean the same in both builds. What has no name is only known by what is in it.
    /// Nameless things may point to each other in circles. Such a circle gets its value as a whole, so that it does not matter where one comes in.
    fn values(&self) -> Vec<u64> {
        let (b, p) = (self.b, &self.p); let h = p.heads.l.len(); let mut v: Vec<u64> = fill(p.count(), 1 << 14, |x, y| (x..y).map(|i| match self.thing(i) {
            At::Func(n) => if b.funcs[n].name == nameless() || self.twins[i] { 0 } else { hash(&(1u8, self.tag(b.funcs[n].at), self.called[i])).max(1) },
            At::Data(a) => if b.writable(a) || self.name(a).is_some_and(|n| text(n).starts_with("__imp_")) { hash(&(3u8, self.tag(a), self.name(a).unwrap_or(NONE))).max(1) } else { 0 }, At::Thread(a) => hash(&(2u8, self.tag(a), self.thread(a).unwrap_or(NONE))).max(1), At::Lost => 0 }));
        let of = |i: usize| -> (u64, &[u32]) { let (h, x, y) = if i < h { let n = p.short(b, i); let f = &b.funcs[n]; (p.funcs[n], f.at, f.at + f.len) } else { (p.data[i - h], p.starts.l[i - h], p.end(b, i - h)) }; (h, &p.to[b.which(x, y)]) };
        let round = |v: &[u64], i: usize| { let (x, l) = of(i); let x = fold(x, l, v); if i < h && self.twins[i] { hash(&(1u8, self.called[i], x)).max(1) } else { x } };
        // Most of them only point to things that already have a value.
        let mut left: Vec<u32> = (0..v.len()).filter(|i| v[*i] == 0).map(|i| i as u32).collect(); loop { let l = { let v = &v; pieces(left.len(), 1 << 12, |x, y| left[x..y].iter().map(|i| if of(*i as usize).1.iter().all(|k| *k == LOST || v[*k as usize] != 0) { round(v, *i as usize) } else { 0 }).collect::<Vec<u64>>()).concat() }; let had = left.len(); for (i, x) in left.iter().zip(&l) { v[*i as usize] = *x; } left.retain(|i| v[*i as usize] == 0); if left.len() > had / 2 || left.is_empty() { break; } }
        let n = if left.is_empty() { 0 } else { v.len() }; let (mut num, mut low, mut stack, mut count) = (vec![0u32; n], vec![0u32; n], vec![], 0);
        for root in left { let root = root as usize; if num[root] > 0 { continue; } count += 1; num[root] = count; low[root] = count; stack.push(root); let mut work = vec![(root, of(root).1, 0usize)];
            while let Some((x, l, i)) = work.last_mut() { let x = *x; if *i < l.len() { let k = l[*i] as usize; *i += 1; if k == LOST as usize || v[k] != 0 { continue; } if num[k] == 0 { count += 1; num[k] = count; low[k] = count; stack.push(k); work.push((k, of(k).1, 0)); } else { low[x] = low[x].min(num[k]); } continue; }
                let l = *l; work.pop(); if let Some((p, _, _)) = work.last() { low[*p] = low[*p].min(low[x]); } if low[x] != num[x] { continue; }
                if stack.last() == Some(&x) && !l.contains(&(x as u32)) { stack.pop(); v[x] = round(&v, x); continue; } let group = stack.split_off(stack.iter().rposition(|y| *y == x).unwrap());
                for _ in 0..5 { let new: Vec<u64> = group.iter().map(|y| round(&v, *y)).collect(); for (y, x) in group.iter().zip(new) { v[*y] = x; } } let mut all: Vec<u64> = group.iter().map(|y| v[*y]).collect(); all.sort_unstable(); for y in &group { v[*y] = hash(&(v[*y], &all)).max(1); } } } v
    }
    /// A print of everything in the functions that are asked for.
    fn func_hashes(&self, v: &[u64], want: impl Fn(usize) -> bool + Sync) -> Vec<u64> { let (b, p) = (self.b, &self.p); fill(b.funcs.len(), 1 << 11, |x, y| { let want = &want; (x..y).map(move |i| { let f = &b.funcs[i]; if want(i) { fold(p.funcs[i], &p.to[b.which(f.at, f.at + f.len)], v) } else { 0 } }) }) }

    fn inner_of(&self, i: u32) -> &[u32] { let s = self.inner[i as usize]; &self.within[s.at as usize..(s.at + s.n) as usize] }
    fn seat(&self, t: u32) -> Option<usize> { if t < 0x1000 { return None; } let i = (t.wrapping_sub(self.b.first)) as usize; (i < self.b.types.len()).then_some(i) }
    /// What a type is called, the same in both builds. For what has no name of its own it is made of the names in it.
    pub fn label(&mut self, t: u32) -> u64 { let Some(i) = self.seat(t) else { return hash(&(1u8, t)) }; if self.labels[i] != 0 { return self.labels[i]; } self.labels[i] = 5; let s = match self.b.ty(t) { Type::Parts { name, .. } => hash(&(2u8, self.rename.old(name))), Type::Pointer(u) => hash(&(3u8, self.label(u))), Type::Array(u, n) => hash(&(4u8, self.label(u), n)), Type::Same(u) => self.label(u), Type::Plain(s) => hash(&(1u8, s)), Type::Unknown => 6, Type::Call { args, back } => { let a: Vec<u64> = (args.at..args.at + args.n).map(|k| self.label(self.b.lists[k as usize])).collect(); let b = if back == 0 { 0 } else { self.label(back) }; hash(&(7u8, a, b)) } }; self.labels[i] = s; s }
    /// A type by its name and, where the compiler gives many the same one (`_::impl$0::deserialize::__Visitor`), by what it is made of.
    fn exact(&mut self, t: u32) -> u64 { let t = self.real(t); let Some(i) = self.seat(t) else { return hash(&(4u8, t)) }; if self.exact[i] != 0 { return self.exact[i]; } self.exact[i] = 3; let b = self.b; let e = match b.ty(t) { Type::Parts { name, parts, .. } => { let v: Vec<(u32, u64)> = if lang::unnamed(text(name)) { b.parts(parts).iter().map(|p| (p.name, if p.ty == 0 { 0 } else { self.exact(p.ty) })).collect() } else { vec![] }; hash(&(self.rename.old(name), v)) } Type::Pointer(u) => hash(&(1u8, self.exact(u))), Type::Array(u, n) => hash(&(2u8, self.exact(u), n)), Type::Same(u) => self.exact(u), Type::Call { args, back } => { let a: Vec<u64> = b.list(args).iter().map(|a| self.exact(*a)).collect(); let r = if back == 0 { 0 } else { self.exact(back) }; hash(&(3u8, a, r)) } Type::Plain(s) => hash(&(4u8, s)), Type::Unknown => 5 }; self.exact[i] = e; e }
    #[inline] pub fn real(&self, t: u32) -> u32 { self.seat(t).map_or(t, |i| self.real[i]) }
    /// How a type lies in memory, with everything it holds itself. What it points to is only named.
    pub fn shape(&mut self, t: u32) -> u64 { let t = self.real(t); let seat = self.seat(t); if let Some(i) = seat { if self.shapes[i] != 0 { return self.shapes[i]; } self.shapes[i] = 7; } let b = self.b; let s = match b.ty(t) {
        Type::Parts { size, parts, .. } => { let mut v = Vec::with_capacity(parts.n as usize); for p in b.parts(parts) { v.push((p.at, self.rename.old(p.name), if p.ty == 0 { 0 } else { self.shape(p.ty) })); } hash(&(size, v)) }
        Type::Array(u, n) => hash(&(1u8, self.shape(u), n)), Type::Call { args, back } => { let a: Vec<u64> = b.list(args).iter().map(|a| self.shape(*a)).collect(); let r = if back == 0 { 0 } else { self.shape(back) }; hash(&(2u8, a, r)) } _ => hash(&(3u8, self.label(t))) }; if let Some(i) = seat { self.shapes[i] = s; } s }
    /// The same once it has been asked for.
    fn shape_of(&self, t: u32) -> u64 { let t = self.real(t); match self.seat(t) { Some(i) => self.shapes[i], None => hash(&(3u8, hash(&(1u8, t)))) } }
    /// Every type that is written out, by its name, with all the shapes it has.
    pub fn all_shapes(&mut self) -> Vec<(Word, Vec<u64>)> { let mut l: Vec<(Word, u64)> = vec![]; for i in 0..self.b.types.len() { if let Type::Parts { name, whole: true, .. } = self.b.types[i] { l.push((self.rename.old(name), self.shape(self.b.first + i as u32))); } } l.sort_unstable(); l.dedup(); let mut out: Vec<(Word, Vec<u64>)> = vec![]; for (n, s) in l { match out.last_mut() { Some(x) if x.0 == n => x.1.push(s), _ => out.push((n, vec![s])) } } out }
}
const NONE: u32 = u32::MAX;
/// What is in a thing, with what everything it points to stands for.
fn fold(what: u64, l: &[u32], v: &[u64]) -> u64 { let mut h = Print::default(); h.write_u64(what); for k in l { if *k != LOST { h.write_u64(v[*k as usize]); } } h.finish().max(1) }

/// Sets of numbers, each kept once, however many use it. They are cut into blocks that are kept once too, because most sets
/// are nearly the same as another one.
#[derive(Default)]
pub struct Sets { list: Vec<Box<[u32]>>, id: Map<Box<[u32]>, u32>, or: Map<(u32, u32), u32>, and: Map<(u32, u32), u32>, blocks: Vec<Block>, at: Map<Block, u32>, some: Vec<u32> }
type Block = [u64; 8]; const WIDE: u32 = 512;
impl Sets {
    fn new() -> Self { let mut s = Sets::default(); s.block([0; 8]); s.keep(); s }
    fn block(&mut self, b: Block) -> u32 { let n = self.blocks.len() as u32; let l = &mut self.blocks; *self.at.entry(b).or_insert_with(|| { l.push(b); n }) }
    /// Keeps what lies in `some`.
    fn keep(&mut self) -> u32 { while self.some.last() == Some(&0) { self.some.pop(); } if let Some(i) = self.id.get(&self.some[..]) { return *i; } let i = self.list.len() as u32; self.list.push(self.some[..].into()); self.id.insert(self.some[..].into(), i); i }
    fn of(&mut self, l: impl IntoIterator<Item = u32>) -> u32 { let mut m: BTreeMap<u32, Block> = BTreeMap::new(); for x in l { m.entry(x / WIDE).or_default()[(x % WIDE / 64) as usize] |= 1 << (x % 64); } self.some.clear(); for (i, b) in m { self.some.resize(i as usize, 0); let k = self.block(b); self.some.push(k); } self.keep() }
    fn both(&mut self, a: u32, b: u32, or: bool) -> u32 { let n = [a, b].map(|x| self.list[x as usize].len()); self.some.clear(); for i in 0..if or { n[0].max(n[1]) } else { n[0].min(n[1]) } { let (x, y) = (self.list[a as usize].get(i).copied().unwrap_or(0), self.list[b as usize].get(i).copied().unwrap_or(0)); let k = if x == y { x } else if or && y == 0 { x } else if or && x == 0 { y } else if !or && (x == 0 || y == 0) { 0 } else { let (p, q) = (&self.blocks[x as usize], &self.blocks[y as usize]); let z: Block = std::array::from_fn(|j| if or { p[j] | q[j] } else { p[j] & q[j] }); if z == *p { x } else if z == *q { y } else { self.block(z) } }; self.some.push(k); } self.keep() }
    fn or(&mut self, a: u32, b: u32) -> u32 { if a == b || b == 0 { return a; } if a == 0 { return b; } let k = (a.min(b), a.max(b)); if let Some(i) = self.or.get(&k) { return *i; } let i = self.both(a, b, true); self.or.insert(k, i); i }
    fn and(&mut self, a: u32, b: u32) -> u32 { if a == b { return a; } if a == 0 || b == 0 { return 0; } let k = (a.min(b), a.max(b)); if let Some(i) = self.and.get(&k) { return *i; } let i = self.both(a, b, false); self.and.insert(k, i); i }
    fn each(&self, a: u32) -> impl Iterator<Item = usize> + '_ { self.list[a as usize].iter().enumerate().flat_map(move |(i, k)| self.blocks[*k as usize].iter().enumerate().flat_map(move |(j, w)| (0..64).filter(move |b| w >> b & 1 == 1).map(move |b| i * WIDE as usize + j * 64 + b))) }
    fn count(&self, a: u32) -> usize { self.list[a as usize].iter().map(|k| self.blocks[*k as usize].iter().map(|w| w.count_ones() as usize).sum::<usize>()).sum() }
    /// Do they have anything in common?
    fn meet(&self, a: u32, b: u32) -> bool { a != 0 && b != 0 && (a == b || self.list[a as usize].iter().zip(self.list[b as usize].iter()).any(|(x, y)| *x != 0 && *y != 0 && (x == y || self.blocks[*x as usize].iter().zip(&self.blocks[*y as usize]).any(|(x, y)| x & y != 0)))) }
    /// Takes over the sets of another collection. Says what they are called here.
    fn take(&mut self, o: Sets) -> Vec<u32> { let to: Vec<u32> = o.blocks.iter().map(|b| self.block(*b)).collect(); o.list.iter().map(|l| { self.some.clear(); self.some.extend(l.iter().map(|k| to[*k as usize])); self.keep() }).collect() }
    /// All of several sets together, for many such lists at once. Most lists occur many times.
    fn join(&mut self, l: &Lists) -> Vec<u32> { let mut seen: Map<u64, u32> = Map::default(); (0..l.from.len() - 1).map(|i| { let l = &l.list[l.from[i] as usize..l.from[i + 1] as usize]; if l.len() < 2 { return l.first().copied().unwrap_or(0); } let h = hash(l); if let Some(x) = seen.get(&h) { return *x; } let mut x = 0; for y in l { x = self.or(x, *y); } seen.insert(h, x); x }).collect() }
}
/// Many lists of numbers in one.
struct Lists { from: Vec<u32>, list: Vec<u32> }
impl Lists { fn new() -> Self { Lists { from: vec![0], list: vec![] } } fn put(&mut self, l: &mut Vec<u32>) { l.sort_unstable(); l.dedup(); self.list.extend(l.iter().filter(|x| **x != 0)); self.from.push(self.list.len() as u32); } fn all(l: Vec<Lists>) -> Self { let mut o = Lists::new(); for l in l { let n = o.list.len() as u32; o.list.extend(l.list); o.from.extend(l.from[1..].iter().map(|x| x + n)); } o } }

/// Which of the changed types can be reached from a type. `far` follows every pointer, near only what code follows without calling anything.
struct Reach<'s, 'a> { s: &'s Side<'a>, bad: &'s Map<u32, u32>, every: Option<u32>, marks: Option<&'s Map<u32, Vec<u32>>>, far: bool, /** One more than the set, once it is known. */ comp: Vec<u32>, low: Vec<(u32, u32)>, stack: Vec<u32>, n: u32 }
impl<'s, 'a> Reach<'s, 'a> {
    fn new(s: &'s Side<'a>, bad: &'s Map<u32, u32>, far: bool) -> Self { let n = s.b.types.len(); Reach { s, bad, every: None, marks: None, far, comp: vec![0; n], low: vec![(0, 0); n], stack: vec![], n: 0 } }
    fn next(&self, i: u32, v: &mut Vec<u32>) { let s = self.s; let mut add = |t: u32| v.extend(s.seat(s.real(t)).map(|i| i as u32)); match s.b.types[i as usize] {
        Type::Parts { name, parts, .. } => { if !self.far && lang::closed(text(name)) { return; } for p in s.b.parts(parts) { if p.ty != 0 { add(p.ty); } } if self.far { for t in s.inner_of(i) { add(*t); }
            // What is behind a trait is whatever its functions take or give.
            if !s.dyns.is_empty() { for d in s.dyns.get(&(s.b.first + i)).into_iter().flatten() { for t in s.gives.get(d).into_iter().flatten() { add(*t); } } } } }
        Type::Pointer(u) | Type::Array(u, _) | Type::Same(u) => add(u), Type::Call { args, back } => { for t in s.b.list(args) { add(*t); } if back != 0 { add(back); } } _ => {} } }
    fn get(&mut self, t: u32, sets: &mut Sets) -> u32 { let Some(i) = self.s.seat(self.s.real(t)) else { return 0 }; if self.comp[i] == 0 { self.visit(i as u32, sets); } self.comp[i] - 1 }
    /// Groups types that point to each other, without going deeper into the stack for every step.
    fn visit(&mut self, root: u32, sets: &mut Sets) { let mut kids: Vec<u32> = vec![]; let mut work: Vec<(u32, u32, u32)> = vec![]; self.enter(root, &mut work, &mut kids);
        while let Some((t, i, from)) = work.last_mut() { let t = *t; if (*i as usize) < kids.len() { let k = kids[*i as usize]; *i += 1; if self.comp[k as usize] != 0 { continue; } let a = self.low[k as usize].0; if a > 0 { let e = &mut self.low[t as usize].1; *e = (*e).min(a); } else { self.enter(k, &mut work, &mut kids); } continue; }
            let from = *from as usize; work.pop(); let (i, l) = self.low[t as usize]; if let Some((p, _, _)) = work.last() { let e = &mut self.low[*p as usize].1; *e = (*e).min(l); }
            kids.truncate(from); if i != l { continue; } let k = self.stack.iter().rposition(|x| *x == t).unwrap(); let group = self.stack.split_off(k); let mut set = 0; let mut some = vec![]; for g in &group { let id = self.s.b.first + g; if self.far && self.s.dyns.get(&id).is_some_and(|l| l.iter().any(|d| lang::anything(text(*d)))) { let all = self.all(sets); set = sets.or(set, all); }
                if let Some(b) = self.bad.get(&id) { let b = sets.of([*b]); set = sets.or(set, b); } for m in self.marks.and_then(|m| m.get(&id)).into_iter().flatten() { let b = sets.of([*m]); set = sets.or(set, b); } some.clear(); self.next(*g, &mut some); for k in &some { let c = self.comp[*k as usize]; if c > 1 { set = sets.or(set, c - 1); } } } for g in &group { self.comp[*g as usize] = set + 1; } } }
    /// `dyn Any` can hold anything and gives it back to whoever asks for it by name, so it reaches everything.
    fn all(&mut self, sets: &mut Sets) -> u32 { if let Some(a) = self.every { return a; } let a = sets.of(self.bad.values().copied()); self.every = Some(a); a }
    fn enter(&mut self, t: u32, work: &mut Vec<(u32, u32, u32)>, kids: &mut Vec<u32>) { self.n += 1; self.low[t as usize] = (self.n, self.n); self.stack.push(t); let from = kids.len() as u32; self.next(t, kids); work.push((t, from, from)); }
}

/// Pointers that do not say what they lead to. `NonNull<Head>` may lead to anything that has a `Head` in it, and `*mut ()` to
/// anything at all. Whoever makes something else out of them can get hold of things that no type tells about.
/// What Rust's own lists and boxes do inside is left out: what they hold is in their names.
#[derive(Clone, Copy, PartialEq)] enum Raw { Anything, Around(u32) }
#[derive(Clone)] struct Raws<'s, 'a> { s: &'s Side<'a>, id: Map<u32, u32>, marks: Map<u32, Vec<u32>>, open: Map<u32, bool>, around: Map<(u32, u8), u32>, leads: Map<u32, bool> }
impl<'s, 'a> Raws<'s, 'a> {
    fn new(s: &'s Side<'a>) -> Self { let mut r = Raws { s, id: Map::default(), marks: Map::default(), open: Map::default(), around: Map::default(), leads: Map::default() };
        let l: Vec<Vec<(u32, Vec<u32>)>> = pieces(s.b.types.len(), 1 << 13, |a, e| (a..e).filter_map(|i| { let Type::Parts { name, parts, whole: true, .. } = s.b.types[i] else { return None }; let name = text(name); if standard(name) && !raw_name(name) { return None; } let l: Vec<u32> = s.b.parts(parts).iter().map(|p| p.ty).chain(s.inner_of(i as u32).iter().copied()).filter_map(|p| if let Some(Raw::Around(u)) = r.kind(p) { Some(u) } else { None }).collect(); (!l.is_empty()).then(|| (s.b.first + i as u32, l)) }).collect());
        for (t, l) in l.into_iter().flatten() { let mut l: Vec<u32> = l.into_iter().map(|u| { let n = r.id.len() as u32; *r.id.entry(u).or_insert(n) }).collect(); l.sort_unstable(); l.dedup(); r.marks.insert(t, l); } r }
    fn kind(&self, t: u32) -> Option<Raw> { let s = self.s; let t = s.real(t); let to = |u: u32, any: bool| { let u = s.real(u); if matches!(u, 0x03 | 0x20) { return Some(Raw::Anything); } match s.b.ty(u) { Type::Parts { name, .. } => { let n = text(name); if lang::nothing(n) { Some(Raw::Anything) } else if any || !standard(n) { Some(Raw::Around(u)) } else { None } } _ => None } };
        if t < 0x1000 { return if t & 0x700 != 0 { to(t & 0xff, false) } else { None }; } match s.b.ty(t) { Type::Pointer(u) => to(u, false),
            Type::Parts { name, parts, .. } => match lang::holds(text(name)) { Some(Holds::Part) => s.b.parts(parts).iter().find_map(|p| match s.b.ty(s.real(p.ty)) { Type::Pointer(u) => to(u, true), _ if p.ty & 0x700 != 0 && p.ty < 0x1000 => to(p.ty & 0xff, true), _ => None }),
                Some(Holds::Unsaid) => Some(Raw::Anything), Some(Holds::Name) => s.seat(t).and_then(|i| s.inner_of(i as u32).first()).and_then(|u| to(*u, true)), None => None },
            _ => None } }
    /// Is it a pointer, or does it have one in itself?
    fn leads(&mut self, t: u32) -> bool { let t = self.s.real(t); if t < 0x1000 { return t & 0x700 != 0; } if let Some(b) = self.leads.get(&t) { return *b; } self.leads.insert(t, false); let s = self.s; let b = match s.b.ty(t) { Type::Pointer(_) => true, Type::Array(u, _) => self.leads(u), Type::Parts { parts, .. } => s.b.parts(parts).iter().any(|p| p.ty != 0 && self.leads(p.ty)), _ => false }; self.leads.insert(t, b); b }
    /// Can it be asked for anything? It is such a pointer, or has one in itself.
    fn open(&mut self, t: u32) -> bool { let mut t = self.s.real(t); if self.kind(t) == Some(Raw::Anything) { return true; } for _ in 0..4 { match self.s.b.ty(t) { Type::Pointer(u) => t = self.s.real(u), _ => break } } self.has(t) }
    fn has(&mut self, t: u32) -> bool { let t = self.s.real(t); if let Some(b) = self.open.get(&t) { return *b; } self.open.insert(t, false); let s = self.s; let b = match s.b.ty(t) {
        Type::Parts { name, parts, .. } => s.dyns.get(&t).into_iter().flatten().flat_map(|d| s.gives.get(d).into_iter().flatten()).any(|g| self.kind(*g) == Some(Raw::Anything)) || (!standard(text(name)) || raw_name(text(name))) && s.b.parts(parts).iter().any(|p| p.ty != 0 && (self.kind(p.ty) == Some(Raw::Anything) || self.has(p.ty))), _ => false }; self.open.insert(t, b); b }
    /// What it has in itself, or right behind its pointers, that such a pointer may be meant by.
    fn around(&mut self, t: u32, hops: u8, sets: &mut Sets) -> u32 { let t = self.s.real(t); if t < 0x1000 { return 0; } if let Some(x) = self.around.get(&(t, hops)) { return *x; } self.around.insert((t, hops), 0); let s = self.s; let mut set = 0; match s.b.ty(t) {
        Type::Pointer(u) => if hops > 0 { set = self.around(u, hops - 1, sets); }, Type::Array(u, _) => set = self.around(u, hops, sets),
        Type::Parts { parts, .. } => for p in s.b.parts(parts) { if p.ty == 0 { continue; } if let Some(i) = self.id.get(&s.real(p.ty)) { let x = sets.of([*i]); set = sets.or(set, x); } let x = self.around(p.ty, hops, sets); set = sets.or(set, x); }, _ => {} } self.around.insert((t, hops), set); set }
}

/// So many types are named as the reason. In a big program it can be thousands.
const MANY: usize = 8;
/// A name that is ordered by how it is written.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)] pub struct Name(Word);
impl PartialOrd for Name { fn partial_cmp(&self, o: &Self) -> Option<std::cmp::Ordering> { Some(self.cmp(o)) } } impl Ord for Name { fn cmp(&self, o: &Self) -> std::cmp::Ordering { if self.0 == o.0 { std::cmp::Ordering::Equal } else { text(self.0).cmp(text(o.0)) } } }
#[derive(Clone, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum Why { Shape(Name), More(usize), Signature, Closed, Short, Entry, NoTypes, Along, Variable(String), Thread(String), Shared }
impl std::fmt::Display for Why { fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result { match self { Why::Shape(t) => write!(f, "data that already exists has another shape or meaning: {}", plain(text(t.0))), Why::More(n) => write!(f, "and {n} more types"), Why::Signature => write!(f, "it takes or returns something else now"), Why::Closed => write!(f, "the compiler may have changed how it is called"), Why::Short => write!(f, "it is too short to redirect"), Why::Entry => write!(f, "it loops back to its own start"), Why::NoTypes => write!(f, "nothing is known about what it takes"), Why::Along => write!(f, "something it calls has to wait"), Why::Variable(v) => write!(f, "the variable {} has another shape or meaning, or cannot be found in the old version", plain(v)), Why::Thread(v) => write!(f, "the thread's own variable {} is new or has another shape", plain(v)), Why::Shared => write!(f, "the compiler merged it with another function") } } }

pub struct Outcome { pub pairs: Vec<(u32, u32)>, pub changed: Vec<bool>, pub jump: Vec<bool>, pub own: Vec<bool>, pub places: BTreeMap<u32, u32>, pub threads: BTreeMap<u32, u32>, pub shapes: Vec<Word>, pub fresh: usize, pub removed: usize, why: Map<usize, BTreeSet<Why>>, blame: Vec<u32>, fixed: Vec<u32>, reasons: Vec<Why>, held: Sets, sets: Sets }
impl Outcome {
    /// Why a pair does not take over.
    pub fn why(&self, p: usize) -> BTreeSet<Why> {
        let mut w = self.why.get(&p).cloned().unwrap_or_default(); let y = self.pairs[p].1 as usize; let (b, f) = (self.blame[y], self.fixed[y]); if !self.own[p] { if b != 0 || f != 0 { w.insert(Why::Along); } return w; }
        if b != 0 { let c = self.sets.count(b); w.extend((c > MANY).then(|| Why::More(c - MANY))); w.extend(self.sets.each(b).take(MANY).map(|t| Why::Shape(Name(self.shapes[t])))); } w.extend(self.held.each(f).map(|t| self.reasons[t].clone())); w
    }
}

/// `meaning`: names of types and variables whose content means something else now, although it lies in memory as before.
pub fn compare(o: &mut Side, n: &mut Side, meaning: &[String]) -> Outcome {
    let mark = crate::mark;
    // 1. Which function is which. The same name can stand for things from different versions of one package.
    let many = { let mut many: Set<String> = Set::default(); for b in [o.b, n.b] { let mut seen: Map<&String, &String> = Map::default(); for (k, h) in &b.packs { if *seen.entry(k).or_insert(h) != h { many.insert(k.clone()); } } } many }; let (otags, ntags) = (o.set_tags(&many), n.set_tags(&many)); let free = |a: u64, b: u64| (a == 0 || !ntags.contains(&a)) && (b == 0 || !otags.contains(&b));
    let group = |s: &Side| Groups::new(pieces(s.b.funcs.len(), 1 << 14, |x, y| (x..y).filter_map(|i| { let f = &s.b.funcs[i]; (f.name != nameless() && f.len > 0).then(|| (s.rename.old(f.name), i as u32)) }).collect::<Vec<_>>()).concat()); let (by, news) = (group(o), group(n));
    { let end = words_end(); let mut a = vec![false; end]; for f in &o.b.funcs { a[f.name as usize] = true; } let mut both = vec![false; end]; for f in &n.b.funcs { let w = n.rename.old(f.name) as usize; both[w] = a[w]; } o.call_them(&both); n.call_them(&both); } mark("  who is called what");
    // A name that stands for several things is no name: such things are known by what is in them, like the ones without any.
    let (mut oh, mut nh): (Vec<u64>, Vec<u64>) = (vec![], vec![]); let kind = |s: &mut Side| -> Vec<u64> { (0..s.b.funcs.len()).map(|i| s.exact(s.b.funcs[i].ty)).collect() }; let (ok, nk) = std::thread::scope(|t| { let a = t.spawn(|| kind(o)); let b = kind(n); (a.join().unwrap(), b) }); mark("  what they take"); let mut many: Set<(u32, u64)> = Set::default();
    // First everything that occurs more than once is looked at that way, to see which of them really are several things and not copies of one.
    for (s, g) in [(&*o, &by), (&*n, &news)] { let mut l = vec![]; for k in &g.keys { let all = g.get(*k); if all.len() < 2 { continue; } l.clear(); l.extend(all.iter().map(|i| s.tag(s.b.funcs[*i as usize].at))); l.sort_unstable(); for w in l.windows(2) { if w[0] == w[1] { many.insert((*k, w[0])); } } } }
    for last in [false, true] { let (a, b) = (o.set_twins(&many, &by), n.set_twins(&many, &news)); let of = |s: &Side, l: &[bool]| s.func_hashes(&s.values(), |i| last || l[i]); (oh, nh) = (of(o, &a), of(n, &b)); if last { break; }
        many = many.into_iter().filter(|key| [(&*o, &oh, &ok, &by), (&*n, &nh, &nk, &news)].iter().any(|(s, h, k, g)| { let mut l = s.called_so(g, key).map(|i| (h[i], k[i])); let x = l.next(); l.any(|y| Some(y) != x) })).collect(); }
    let (oh, nh) = (oh, nh); mark("  prints");
    let l: Vec<(Vec<(u32, u32)>, usize)> = pieces(news.keys.len(), 1 << 12, |from, to| { let mut pairs: Vec<(u32, u32)> = vec![]; let mut fresh = 0; for name in &news.keys[from..to] { let l = news.get(*name); let old = by.get(*name); if old.is_empty() { fresh += l.len(); continue; } let (ot, nt) = (|x: &u32| o.tag(o.b.funcs[*x as usize].at), |y: &u32| n.tag(n.b.funcs[*y as usize].at)); if let ([x], [y]) = (old, l) { if oh[*x as usize] == nh[*y as usize] && ot(x) == nt(y) { pairs.push((*x, *y)); continue; } } let mut left: Vec<u32> = l.to_vec(); let mut wait = vec![]; let (oh, nh, ok, nk) = (|x: u32| oh[x as usize], |y: u32| nh[y as usize], |x: u32| ok[x as usize], |y: u32| nk[y as usize]);
        for x in old { if let Some(k) = left.iter().position(|y| ot(x) == nt(y) && oh(*x) == nh(*y)) { pairs.push((*x, left.remove(k))); } else { wait.push(*x); } }
        // Of several with this name, only the ones that also take and give the same can be the same.
        if old.iter().any(|x| many.contains(&(*name, ot(x)))) || left.iter().any(|y| many.contains(&(*name, nt(y)))) { let (a, b) = (wait.clone(), left.clone()); for x in &a { let same = |x2: &&u32| ok(**x2) == ok(*x) && ot(x2) == ot(x); let l: Vec<u32> = b.iter().copied().filter(|y| nk(*y) == ok(*x) && nt(y) == ot(x)).collect(); if l.len() == 1 && a.iter().filter(same).count() == 1 && !old.iter().any(|z| z != x && ok(*z) == ok(*x) && oh(*z) != oh(*x)) { pairs.push((*x, l[0])); } } continue; }
        wait.retain(|x| match left.iter().position(|y| ot(x) == nt(y)) { Some(k) => { pairs.push((*x, left.remove(k))); false } None => match l.iter().find(|y| ot(x) == nt(y)) { Some(y) => { pairs.push((*x, *y)); false } None => true } });
        // What is left comes from a version of a package that only one of the builds has. It is the same thing if nothing else could be.
        wait.retain(|x| ot(x) == 0 || !ntags.contains(&ot(x))); left.retain(|y| nt(y) == 0 || !otags.contains(&nt(y))); let (a, b): (Set<u64>, Set<u64>) = (wait.iter().map(ot).collect(), left.iter().map(nt).collect()); if a.len() == 1 && b.len() == 1 { for x in wait { let k = left.iter().position(|y| oh(x) == nh(*y)).unwrap_or(0); let y = if left.len() > 1 { left.remove(k) } else { left[0] }; pairs.push((x, y)); } } } (pairs, fresh) });
    let fresh = l.iter().map(|x| x.1).sum(); let mut pairs = l.into_iter().map(|x| x.0).collect::<Vec<_>>().concat(); pairs.sort_unstable(); let removed = by.keys.iter().filter(|k| news.seat(**k).is_none()).map(|k| by.get(*k).len()).sum(); let count = pairs.len();
    let partner = { let mut l: Vec<(u32, u32)> = pairs.iter().enumerate().map(|(p, (_, y))| (*y, p as u32)).collect(); l.sort_unstable(); Table::new(n.b.funcs.len(), l) }; mark("  pairs");
    // 2. Which variable is which: by name, and by who uses it at the same spot of the same code.
    let mut places: BTreeMap<u32, u32> = BTreeMap::new(); let mut threads: BTreeMap<u32, u32> = BTreeMap::new(); let mut lost: Set<u32> = Set::default(); let mut todo: Vec<(u32, u32)> = vec![];
    { let one = |k: &[u32], l: &[u32]| -> Vec<(u32, u32)> { let mut v = vec![]; if k.is_empty() { return v; } for q in l { let t = n.tag(*q); let (a, b): (Vec<u32>, usize) = (k.iter().copied().filter(|p| o.tag(*p) == t).collect(), l.iter().filter(|q| n.tag(**q) == t).count()); if a.len() == 1 && b == 1 { v.push((a[0], *q)); } } if v.is_empty() && k.len() == 1 && l.len() == 1 && free(o.tag(k[0]), n.tag(l[0])) { v.push((k[0], l[0])); } v };
      let named = |s: &Side, l: &[Data], all: bool| Groups::new(l.iter().filter(|d| all || s.b.writable(d.at)).map(|d| (s.rename.old(d.name), d.at)).collect());
      let (m, c) = (named(o, &o.b.data, false), named(n, &n.b.data, false)); for name in &c.keys { for (p, q) in one(m.get(*name), c.get(*name)) { places.insert(q, p); todo.push((p, q)); } }
      let (m, c) = (named(o, &o.b.threads, true), named(n, &n.b.threads, true)); for name in &c.keys { for (p, q) in one(m.get(*name), c.get(*name)) { threads.insert(q, p); } } } todo.sort_unstable();
    let sure: Set<u32> = threads.keys().copied().collect(); let mut unsure: Set<u32> = Set::default();
    let mut seen: Set<(u32, u32)> = Set::default(); let empty = |s: &Side, i: usize| s.b.funcs[i].name == nameless();
    // What two pieces of code or data point to at the same spot. Most of it is nothing to remember, and that is found out first, side by side.
    type Some = std::ops::Range<usize>; let pick = |a: Some, b: Some, same: bool, out: &mut Vec<(u8, u32, u32)>| { if a.len() != b.len() { return; } for (x, y) in a.zip(b) { match (o.find(x), n.find(y)) { (At::Data(p), At::Data(q)) if same || o.off(x) == n.off(y) => out.push((0, p, q)), (At::Thread(p), At::Thread(q)) => out.push((1, p, q)), (At::Func(p), At::Func(q)) if empty(o, p) && empty(n, q) && o.off(x) == 0 && n.off(y) == 0 => out.push((2, o.b.funcs[p].at, n.b.funcs[q].at)), _ => {} } } };
    let mut meet = |l: &[(u8, u32, u32)], places: &mut BTreeMap<u32, u32>, threads: &mut BTreeMap<u32, u32>, lost: &mut Set<u32>, todo: &mut Vec<(u32, u32)>| for (k, p, q) in l { let (p, q) = (*p, *q); match k {
        0 => if seen.insert((p, q)) { if n.b.writable(q) && o.b.writable(p) { match places.get(&q) { None => { places.insert(q, p); } Some(k) if *k != p && n.name(q).is_none() => { lost.insert(q); } _ => {} } } todo.push((p, q)); },
        1 => if !sure.contains(&q) && *threads.entry(q).or_insert(p) != p { unsure.insert(q); }, _ => if seen.insert((p, q)) { todo.push((p, q)); } } };
    for l in pieces(count, 1 << 12, |a, e| { let mut out = vec![]; for (x, y) in &pairs[a..e] { if oh[*x as usize] == nh[*y as usize] { let (f, g) = (&o.b.funcs[*x as usize], &n.b.funcs[*y as usize]); pick(o.b.which(f.at, f.at + f.len), n.b.which(g.at, g.at + g.len), true, &mut out); } } let mut had: Set<(u8, u32, u32)> = Set::default(); out.retain(|x| had.insert(*x)); out }) { meet(&l, &mut places, &mut threads, &mut lost, &mut todo); }
    let span = |s: &Side, a: u32| if s.b.runs(a) { s.b.funcs.binary_search_by_key(&a, |f| f.at).map_or(a, |i| a + s.b.funcs[i].len) } else { s.end(a) }; let mut some = vec![];
    while let Some((p, q)) = todo.pop() { let (a, b) = (span(o, p), span(n, q)); if a - p != b - q { continue; } some.clear(); pick(o.b.which(p, a), n.b.which(q, b), false, &mut some); meet(&some, &mut places, &mut threads, &mut lost, &mut todo); }
    for l in &lost { places.remove(l); } for l in &unsure { threads.remove(l); } mark("  variables");
    // 3. Which types lie in memory differently.
    let (os, ns) = std::thread::scope(|t| { let a = t.spawn(|| o.all_shapes()); let b = n.all_shapes(); (a.join().unwrap(), b) }); let mut shapes: Vec<Word> = { let mut k = 0; ns.iter().filter(|(w, v)| { while k < os.len() && os[k].0 < *w { k += 1; } k < os.len() && os[k].0 == *w && os[k].1 != *v && !lang::only_said(text(*w)) }).map(|x| x.0).collect() };
    if !meaning.is_empty() { let had: Set<Word> = shapes.iter().copied().collect(); shapes.extend(ns.iter().map(|x| x.0).filter(|k| !had.contains(k) && !text(*k).contains('<') && meaning.contains(&last_part(text(*k))))); } shapes.sort_by_key(|w| text(*w)); drop((os, ns)); mark("  shapes");
    // What is behind `dyn` is changed too if its functions are other ones, or take something that changed.
    type Tables = Map<Word, (Word, Vec<Vec<(u64, u32)>>)>; let tables = |s: &Side| -> Tables { let mut m: Tables = Map::default(); for l in pieces(s.b.data.len(), 1 << 10, |a, e| s.b.data[a..e].iter().filter_map(|d| { let name = s.rename.old(d.name); let tr = word(lang::table(text(name))?);
        let (a, e) = (d.at, s.end(d.at)); let l: Vec<(u64, u32)> = s.b.which(a, e).filter(|k| s.b.fixes[*k].at != a /* how it is dropped is its own business */).filter_map(|k| match s.find(k) { At::Func(i) if s.off(k) == 0 => { let g = &s.b.funcs[i]; Some((hash(&(last_part(text(s.rename.old(g.name))), s.b.fixes[k].at - a)), g.ty)) } _ => None }).collect(); Some((name, tr, l)) }).collect::<Vec<_>>()) { for (name, tr, l) in l { m.entry(name).or_insert_with(|| (tr, vec![])).1.push(l); } } m };
    let (ot, nt) = (tables(o), tables(n)); let mut traits: Set<Word> = Set::default(); for (k, (tr, l)) in &nt { if let Some((_, m)) = ot.get(k) { let words = |l: &Vec<Vec<(u64, u32)>>| -> BTreeSet<Vec<u64>> { l.iter().map(|l| l.iter().map(|x| x.0).collect()).collect() }; if words(l) != words(m) { traits.insert(*tr); } } }
    for (tr, l) in nt.values() { let e = n.gives.entry(*tr).or_default(); for (_, ty) in l.iter().flatten() { if let Type::Call { args, back } = n.b.ty(*ty) { e.extend(n.b.list(args).iter().skip(1)); if back != 0 { e.push(back); } } } } for l in n.gives.values_mut() { l.sort_unstable(); l.dedup(); }
    let wholes: Vec<(u32, Word)> = n.b.all_types().filter_map(|(i, t)| if let Type::Parts { name, whole: true, .. } = t { Some((i, n.rename.old(*name))) } else { None }).collect(); let mut rounds = 0;
    let (bad, all) = loop { let mut l: Vec<Word> = traits.iter().copied().collect(); l.sort_by_key(|w| text(*w)); let all: Vec<Word> = shapes.iter().copied().chain(l.iter().map(|t| word(&lang::any_of(text(*t))))).collect(); let id: Map<Word, u32> = all.iter().enumerate().map(|(i, s)| (*s, i as u32)).collect();
        let bad: Map<u32, u32> = wholes.iter().filter_map(|(t, w)| id.get(w).map(|i| (*t, *i))).collect();
        rounds += 1; let mut more = false; if rounds < 6 { let mut r = Reach::new(n, &bad, true); let mut some = Sets::new(); for (tr, l) in nt.values() { if traits.contains(tr) { continue; } for (_, ty) in l.iter().flatten() { if let Type::Call { args, back } = n.b.ty(*ty) { if n.b.list(args).iter().skip(1).chain((back != 0).then_some(&back)).any(|t| r.get(*t, &mut some) != 0) { traits.insert(*tr); more = true; break; } } } } }
        if !more { break (bad, all); } }; let mut sets = Sets::new(); mark("  what reaches what changed");
    // 4. What each new function needs from what is already there.
    /* One file may say something else about a variable than another. */ let types_of = |l: &[Data]| Groups::new(l.iter().filter(|d| d.ty != 0).map(|d| (d.at, d.ty)).collect()); let (kinds, okinds, tk, otk) = (types_of(&n.b.data), types_of(&o.b.data), types_of(&n.b.threads), types_of(&o.b.threads)); for t in kinds.list.iter().chain(&tk.list) { n.shape(*t); } for t in okinds.list.iter().chain(&otk.list) { o.shape(*t); }
    let differ = |n: &Side, o: &Side, x: &[u32], y: &[u32]| -> bool { if let ([a], [b]) = (x, y) { return n.shape_of(*a) != o.shape_of(*b); } let all = |s: &Side, l: &[u32]| -> BTreeSet<u64> { l.iter().map(|t| s.shape_of(*t)).collect() }; all(n, x) != all(o, y) };
    let total = n.b.funcs.len(); let onames: Set<Word> = o.b.data.iter().map(|d| d.name).collect(); let means = |w: Word| !meaning.is_empty() && meaning.contains(&last_part(text(w)));
    type Needs = (Vec<(u32, u32)>, Vec<(u32, u32)>, Vec<(u32, Why)>); let (o1, n1) = (&*o, &*n); let l: Vec<Needs> = pieces(total, 1 << 11, |from, to| { let mut out: Needs = Default::default(); let mut todo: Vec<usize> = vec![]; let mut been: Set<u32> = Set::default(); let (mut globals, mut calls): (Vec<u32>, Vec<u32>) = Default::default(); let n = n1; let o = o1;
        for i in from..to { let f = &n.b.funcs[i]; been.clear(); globals.clear(); calls.clear(); todo.extend(n.b.which(f.at, f.at + f.len)); let mut fixed = |w: Why| out.2.push((i as u32, w)); while let Some(x) = todo.pop() { match n.find(x) {
            At::Func(j) => if j != i { calls.push(j as u32); },
            At::Thread(a) => { globals.extend(tk.get(a)); let name = || n.thread(a).map_or("without a name".to_string(), |w| text(w).to_string()); match threads.get(&a) { None => fixed(Why::Thread(name())), Some(p) => { let (x, y) = (tk.get(a), otk.get(*p)); if !x.is_empty() && !y.is_empty() && differ(n, o, x, y) { fixed(Why::Thread(name())); } } } }
            At::Data(a) => if n.b.writable(a) { globals.extend(kinds.get(a)); let name = n.name(a); let say = |w: Option<Word>| w.map_or(String::new(), |w| text(w).to_string()); match places.get(&a) { None => if !name.is_some_and(|x| !onames.contains(&x)) { fixed(Why::Variable(if name.is_some() { say(name) } else { format!("without a name at {a:x}") })); }, Some(_) if name.is_some_and(means) => fixed(Why::Variable(say(name))), Some(p) => { let (x, y) = (kinds.get(a), okinds.get(*p)); let other = if x.is_empty() || y.is_empty() { n.end(a) - a != o.end(*p) - p } else { differ(n, o, x, y) }; if other { fixed(Why::Variable(say(name))); } } } } else if been.insert(a) { let e = n.end(a); todo.extend(n.b.which(a, e)); },
            At::Lost => {} } } for (l, to) in [(&mut globals, &mut out.0), (&mut calls, &mut out.1)] { l.sort_unstable(); l.dedup(); to.extend(l.iter().map(|x| (i as u32, *x))); } } out });
    let mut fixed: Map<u32, BTreeSet<Why>> = Map::default(); let (mut g, mut c) = (vec![], vec![]); for (a, b, w) in l { g.extend(a); c.extend(b); for (i, w) in w { fixed.entry(i).or_default().insert(w); } } let globals = Table::new(total, g); let mut callers: Vec<(u32, u32)> = c.iter().map(|(i, j)| (*j, *i)).collect(); drop(c); callers.sort_unstable(); let callers = Table::new(total, callers); mark("  what they use");
    // Of some functions nothing is said, not even what they take. If such a one is new or other than before, nobody can tell what it does with
    // what it is given, and that goes for whoever calls it too.
    { let had: Set<u64> = o.b.funcs.iter().enumerate().filter(|(_, f)| f.name == nameless()).map(|(i, _)| oh[i]).collect(); for i in 0..total { let f = &n.b.funcs[i]; if f.len == 0 { fixed.entry(i as u32).or_default().insert(Why::NoTypes); } else if f.ty == 0 { let same = if f.name == nameless() { had.contains(&nh[i]) } else { partner.get(i).iter().any(|p| oh[pairs[*p as usize].0 as usize] == nh[i]) }; if !same { fixed.entry(i as u32).or_default().insert(Why::NoTypes); } } } }
    // Whatever a function gets hold of, it gets from what it has by following it, or from a function that takes it or gives it.
    // First what is true for each type, then for each kind of function, then for each function. What many need is worked out once.
    let casts = crate::casts::Casts::new(o.b, n.b); if !casts.missing.is_empty() { mark(&format!("  nothing is known about {} functions: {}", casts.missing.len(), casts.missing.iter().take(if std::env::var_os("MIDAIR_WHY").is_some() { 400 } else { 5 }).map(|w| plain(text(*w))).collect::<Vec<_>>().join(", "))); }
    let rank = callers.first(); let far_params: Vec<(u32, u32, u32)> = { let n = n1; let b = n.b; let args = |t: u32| if let Type::Call { args, .. } = b.ty(t) { b.list(args) } else { &[] }; let back = |t: u32| if let Type::Call { back, .. } = b.ty(t) { back } else { 0 }; let parts = |t: u32| args(t).iter().copied().chain(Some(back(t)).filter(|x| *x != 0)); let size = 0x1001 + b.types.len(); let seat = |t: u32| if t < 0x1000 { t as usize } else { (0x1000 + (t.wrapping_sub(b.first)) as usize).min(size - 1) };
      // What a function was made for is only in its name: the size of these types is in its code, even if the pointer it gets says nothing about them.
      let made = Lists::all(pieces(total, 1 << 11, |x, y| { let mut o = Lists::new(); let mut seen: Map<&str, Vec<u32>> = Map::default(); let mut l = vec![]; for f in &b.funcs[x..y] { l.clear(); if args(f.ty).iter().any(|t| *t >= 0x1000 || t & 0x700 != 0) { for g in groups(text(f.name)) { l.extend(seen.entry(g).or_insert_with(|| { let mut l = vec![]; held(g, &n.whole, &mut l); l }).iter()); } } o.put(&mut l); } o }));
      let used: Vec<u32> = { let mut has = vec![false; size]; let mut l = vec![]; for t in b.lists.iter().copied().chain(b.types.iter().filter_map(|t| if let Type::Call { back, .. } = t { Some(*back) } else { None })).chain(globals.list.iter().copied()).chain(made.list.iter().copied()).chain(casts.dug.iter().chain(&casts.hidden).copied()) { let i = seat(t); if !has[i] { has[i] = true; l.push(t); } } l };
      let reach = |bad: &Map<u32, u32>, marks: Option<&Map<u32, Vec<u32>>>, far: bool| -> (Vec<u32>, Sets) { let mut r = Reach::new(n, bad, far); r.marks = marks; let mut sets = Sets::new(); let mut l = vec![0u32; size]; for t in &used { l[seat(*t)] = r.get(*t, &mut sets); } (l, sets) };
      let none = Map::default(); let ((far, fs), (near, ns), (hidden, around, rs, open, leads, any)) = std::thread::scope(|s| { let x = s.spawn(|| reach(&bad, None, true)); let y = s.spawn(|| reach(&bad, None, false));
          let mut raws = Raws::new(n); let marks = raws.marks.clone(); let mut other = raws.clone(); let h = s.spawn(move || { let none = none; reach(&none, Some(&marks), true) }); let (used, seat) = (&used, &seat); let g = s.spawn(move || { let mut rs = Sets::new(); let mut around = vec![0u32; size]; for t in used { around[seat(*t)] = other.around(*t, 2, &mut rs); } (around, rs) });
          let (mut open, mut leads, mut any) = (vec![false; size], vec![false; size], vec![false; size]); for t in used { let i = seat(*t); open[i] = raws.open(*t); leads[i] = raws.leads(*t); any[i] = raws.kind(*t) == Some(Raw::Anything); }
          let ((around, mut rs), (mut hidden, hs)) = (g.join().unwrap(), h.join().unwrap()); let to = rs.take(hs); for x in &mut hidden { *x = to[*x as usize]; } (x.join().unwrap(), y.join().unwrap(), (hidden, around, rs, open, leads, any)) });
      let to = sets.take(fs); let far = |t: u32| to[far[seat(t)] as usize]; let to2 = sets.take(ns); let near = |t: u32| to2[near[seat(t)] as usize];
      // What it takes out of pointers that do not say it. Whatever one function hides, any that digs may get, and also the other way
      // round: who hides something new may hide it where old code takes it out again.
      let every = sets.of(bad.values().copied()); let e: Vec<u32> = if !casts.on || every == 0 { vec![0; total] } else { let mut some = |l: &[u32]| l.iter().fold(0, |x, t| sets.or(x, far(*t))); let (dug, hid) = (some(&casts.dug), some(&casts.hidden)); let dug = if casts.unsure { every } else { dug }; let same = |i: usize| partner.get(i).iter().any(|p| oh[pairs[*p as usize].0 as usize] == nh[i]);
          let l: Vec<(usize, u32, u32, bool)> = b.funcs.iter().enumerate().filter_map(|(i, f)| if casts.dark.contains(&f.at) && !same(i) { Some((i, every, 0, false)) } else { casts.get(f.at).map(|c| (i, some(&c.digs), some(&c.hides), c.any)) }).collect(); let mut e = vec![0; total]; for (i, d, h, any) in l { let h = sets.and(h, dug); let x = sets.or(d, h); e[i] = if any { sets.or(x, hid) } else { x }; } e };
      // Of a kind of function: what it takes or gives, and whatever that leads to if it can be asked for anything.
      let step = 1 << 13; let calls: Vec<u32> = b.all_types().filter(|(_, t)| matches!(t, Type::Call { .. })).map(|x| x.0).collect(); let l: Vec<(Lists, Lists)> = pieces(calls.len(), step, |x, y| { let mut o = (Lists::new(), Lists::new()); let mut l = vec![]; for t in &calls[x..y] { l.clear(); l.extend(parts(*t).map(near)); o.0.put(&mut l); l.clear(); if args(*t).iter().any(|u| open[seat(*u)]) { l.extend(parts(*t).map(far)); } o.1.put(&mut l); } o }); let (x, y): (Vec<Lists>, Vec<Lists>) = l.into_iter().unzip();
      let (mut taken, mut asked) = (vec![0u32; size], vec![0u32; size]); for (t, x) in calls.iter().zip(sets.join(&Lists::all(x))) { taken[seat(*t)] = x; } for (t, x) in calls.iter().zip(sets.join(&Lists::all(y))) { asked[seat(*t)] = x; }
      let l: Vec<(Lists, Lists)> = pieces(total, 1 << 11, |x, y| { let mut o = (Lists::new(), Lists::new()); let (mut a, mut m, mut sigs, mut own, mut raw, mut types): (Vec<u32>, Vec<u32>, Vec<u32>, Vec<u32>, Vec<u32>, Vec<u32>) = Default::default(); let mut asks: Map<(u32, u32), bool> = Map::default(); for i in x..y { let f = &b.funcs[i]; a.clear(); m.clear(); raw.clear(); let locals = b.list(f.locals);
          for t in parts(f.ty).chain(globals.get(i).iter().copied()) { a.push(far(t)); raw.push(hidden[seat(t)]); } a.push(e[i]); m.push(e[i]); m.extend(globals.get(i).iter().map(|t| near(*t))); m.extend(locals.iter().map(|t| near(*t))); let mut wide = args(f.ty).iter().any(|t| open[seat(*t)]); own.clear(); own.extend(b.list(f.own));
          sigs.clear(); sigs.extend(b.list(f.inside)); for x in b.which(f.at, f.at + f.len) { if let At::Func(j) = n.find(x) { let g = &b.funcs[j]; sigs.push(g.ty); if !n.plain[j] { own.push(g.ty); wide |= any[seat(back(g.ty))]; } } } sigs.push(f.ty); for l in [&mut sigs, &mut own] { l.sort_unstable(); l.dedup(); }
          m.extend(sigs.iter().map(|t| taken[seat(*t)]));
          if args(f.ty).iter().any(|t| leads[seat(*t)]) { for t in &made.list[made.from[i] as usize..made.from[i + 1] as usize] { let x = near(*t); a.push(x); m.push(x); } }
          // What it can get out of pointers that do not say what they lead to, if nobody has seen it.
          if casts.get(f.at).is_some() && !casts.dark.contains(&f.at) { o.0.put(&mut a); o.1.put(&mut m); continue; }
          a.extend(own.iter().map(|t| asked[seat(*t)])); if wide { a.extend(locals.iter().copied().chain(sigs.iter().flat_map(|t| parts(*t))).map(far)); }
          raw.extend(sigs.iter().map(|t| hidden[seat(back(*t))])); raw.retain(|x| *x != 0); raw.sort_unstable(); raw.dedup(); if !raw.is_empty() { types.clear(); types.extend(locals.iter().copied().chain(sigs.iter().flat_map(|t| parts(*t))).filter(|t| around[seat(*t)] != 0 && far(*t) != 0)); types.sort_unstable(); types.dedup(); for t in &types { let x = around[seat(*t)]; if raw.iter().any(|r| *asks.entry((x, *r)).or_insert_with(|| rs.meet(x, *r))) { a.push(far(*t)); } } }
          o.0.put(&mut a); o.1.put(&mut m); } o }); let (x, y): (Vec<Lists>, Vec<Lists>) = l.into_iter().unzip();
      let (a, m) = (sets.join(&Lists::all(x)), sets.join(&Lists::all(y))); 
      // What a function has from elsewhere, those that call it can get from it, as far as what it takes or gives leads there.
      let own: Vec<u32> = (0..total).map(|i| { let mut x = e[i]; for t in globals.get(i) { x = sets.or(x, far(*t)); } x }).collect(); let mut kinds: Map<u32, u32> = Map::default(); let mut out = |j: usize, x: u32, sets: &mut Sets| { let t = b.funcs[j].ty; let s = *kinds.entry(t).or_insert_with(|| if t == 0 || parts(t).any(|u| open[seat(u)]) { every } else { parts(t).fold(0, |x, u| sets.or(x, far(u))) }); sets.and(x, s) };
      let mut gives = vec![0u32; total]; let mut got = vec![0u32; total]; let mut work = Queue::new(&rank); for j in 0..total { if own[j] != 0 { gives[j] = out(j, own[j], &mut sets); if gives[j] != 0 { work.push(j); } } } while let Some(j) = work.pop() { for i in callers.get(j) { let i = *i as usize; let x = sets.or(got[i], gives[j]); if x == got[i] { continue; } got[i] = x; let x = sets.or(x, own[i]); let g = out(i, x, &mut sets); if g != gives[i] { gives[i] = g; work.push(i); } } }
      a.into_iter().zip(m).zip(got.into_iter().zip(own)).map(|((a, m), (g, x))| { let a = sets.or(a, g); let x = sets.or(x, g); if a == 0 { (0, 0, 0) } else { (a, m, x) } }).collect() }; mark(&format!("  what they can get hold of: {} sets of {} types in {} blocks", sets.list.len(), all.len(), sets.blocks.len()));
    let mut blame: Vec<u32> = far_params.iter().map(|(a, m, _)| sets.and(*a, *m)).collect(); /* What it gets hold of whoever calls it, and so do those that call it */ let mut always: Vec<u32> = far_params.iter().map(|(_, m, x)| sets.and(*x, *m)).collect(); let mut reasons: Vec<Why> = vec![]; let mut held = Sets::new(); let mut fixed: Vec<u32> = { let mut at: Map<Why, u32> = Map::default(); let mut l: Vec<(u32, BTreeSet<Why>)> = fixed.into_iter().collect(); l.sort_unstable_by_key(|x| x.0); let mut v = vec![0; total]; for (i, l) in l { let mut s = 0; for w in l { let i = *at.entry(w.clone()).or_insert_with(|| { reasons.push(w); reasons.len() as u32 - 1 }); let x = held.of([i]); s = held.or(s, x); } v[i as usize] = s; } v };
    // 5. What takes over, and who has to change along because something it calls does not.
    let at_old = Groups::new(pairs.iter().enumerate().map(|(p, (x, _))| (o.b.funcs[*x as usize].at, p as u32)).collect());
    let own: Vec<bool> = pairs.iter().map(|(x, y)| oh[*x as usize] != nh[*y as usize]).collect(); let mut changed = own.clone();
    let doors: Vec<Option<Why>> = pieces(count, 1 << 10, |x, y| (x..y).map(|p| if own[p] { entry(o.b, &o.b.funcs[pairs[p].0 as usize]) } else { None }).collect::<Vec<_>>()).concat();
    let judge = |p: usize, o: &mut Side, n: &mut Side| -> BTreeSet<Why> { let (x, y) = (pairs[p].0 as usize, pairs[p].1 as usize); let mut w = BTreeSet::new(); let (f, g) = (&o.b.funcs[x], &n.b.funcs[y]);
        if f.ty == 0 || g.ty == 0 { w.insert(Why::NoTypes); } else { if o.label(f.ty) != n.label(g.ty) || o.shape(f.ty) != n.shape(g.ty) { w.insert(Why::Signature); } if !f.open || !g.open { w.insert(Why::Closed); } } w.extend(if own[p] { doors[p].clone() } else { entry(o.b, f) });
        let at = at_old.get(f.at); if at.len() > 1 && at.iter().any(|q| { let q = pairs[*q as usize].1 as usize; n.b.funcs[q].at != g.at && nh[q] != nh[y] }) { w.insert(Why::Shared); } w };
    // A function hands on what it was given, so what stops one stops its callers, as far as they can hand it over. What did
    // not change is not in the way: calls to it end up in the old version. But who calls something that has to wait
    // changes along with it, and that can put more in the way, so this goes on until nothing moves.
    let mut why: Map<usize, BTreeSet<Why>> = Map::default(); let live = |j: usize, changed: &[bool]| { let l = partner.get(j); l.is_empty() || l.iter().any(|p| changed[*p as usize]) };
    let mut work = Queue::new(&rank); for j in 0..total { if live(j, &changed) { work.push(j); } } let mut told = vec![false; total];
    while let Some(j) = work.pop() {
        for p in partner.get(j) { let p = *p as usize; if changed[p] && !why.contains_key(&p) { let w = judge(p, o, n); why.insert(p, w); } }
        let stays = partner.get(j).iter().any(|p| { let p = *p as usize; changed[p] && (blame[j] != 0 || fixed[j] != 0 || !why[&p].is_empty()) }); let tell = stays && !told[j]; if tell { told[j] = true; } if blame[j] == 0 && fixed[j] == 0 && !tell { continue; }
        for i in callers.get(j) { let i = *i as usize; let mut more = false; let b = sets.and(blame[j], far_params[i].0); let b = sets.or(blame[i], b); let x = sets.or(always[i], always[j]); let b = sets.or(b, x); let f = held.or(fixed[i], fixed[j]); if b != blame[i] || f != fixed[i] || x != always[i] { always[i] = x; blame[i] = b; fixed[i] = f; more = true; }
            if tell { for p in partner.get(i) { let p = *p as usize; if !changed[p] { changed[p] = true; more = true; } } } if more && live(i, &changed) { work.push(i); } } }
    mark(&format!("  what stops what: {} sets in {} blocks", sets.list.len(), sets.blocks.len())); let jump: Vec<bool> = (0..count).map(|p| { let y = pairs[p].1 as usize; changed[p] && blame[y] == 0 && fixed[y] == 0 && why.get(&p).is_none_or(|w| w.is_empty()) }).collect();
    Outcome { pairs, changed, jump, own, places, threads, fresh, removed, why, blame, fixed, reasons, held, sets, shapes: all }
}

/// Rows of numbers, one for each of many things that are numbered themselves.
pub struct Table { from: Vec<u32>, list: Vec<u32> }
impl Table { fn new(n: usize, l: Vec<(u32, u32)>) -> Self { let mut from = vec![0u32; n + 1]; for x in &l { from[x.0 as usize + 1] += 1; } for i in 0..n { from[i + 1] += from[i]; } Table { from, list: l.into_iter().map(|x| x.1).collect() } } fn get(&self, i: usize) -> &[u32] { &self.list[self.from[i] as usize..self.from[i + 1] as usize] } }
impl Table {
    /// An order in which whatever leads to others comes before them, as far as that is possible.
    fn first(&self) -> Vec<u32> { let n = self.from.len() - 1; let (mut rank, mut next, mut work) = (vec![NONE; n], n as u32, vec![]); let mut seen = vec![false; n]; for root in 0..n { if seen[root] { continue; } seen[root] = true; work.push((root as u32, 0u32)); while let Some((x, i)) = work.last_mut() { let l = self.get(*x as usize); if let Some(k) = l.get(*i as usize) { *i += 1; let k = *k as usize; if !seen[k] { seen[k] = true; work.push((k as u32, 0)); } } else { next -= 1; rank[*x as usize] = next; work.pop(); } } } rank }
}
/// What is still to be done, each once, in a given order.
struct Queue<'r> { rank: &'r [u32], what: Vec<u32>, bits: Vec<u64>, at: usize }
impl<'r> Queue<'r> {
    fn new(rank: &'r [u32]) -> Self { let mut what = vec![0; rank.len()]; for (i, r) in rank.iter().enumerate() { what[*r as usize] = i as u32; } Queue { rank, what, bits: vec![0; rank.len() / 64 + 1], at: 0 } }
    fn push(&mut self, i: usize) { let r = self.rank[i] as usize; self.bits[r / 64] |= 1 << (r % 64); self.at = self.at.min(r / 64); }
    fn pop(&mut self) -> Option<usize> { while *self.bits.get(self.at)? == 0 { self.at += 1; } let w = &mut self.bits[self.at]; let r = self.at * 64 + w.trailing_zeros() as usize; *w &= *w - 1; Some(self.what[r] as usize) }
}
/// The types a name mentions between its brackets.
fn held(name: &str, whole: &Groups, out: &mut Vec<u32>) {
    let Some(from) = name.find('<') else { return }; let b = name.as_bytes(); let (mut depth, mut start) = (0, from + 1);
    for i in from..b.len() { let cut = match b[i] { b'<' | b'(' | b'[' => { depth += 1; false } b'>' | b')' | b']' if i > 0 && b[i - 1] != b'-' => { depth -= 1; depth == 0 } b',' => depth == 1, _ => false }; if !cut { continue; } if start < i { let x = name[start..i].trim(); match known(x).map(|w| whole.get(w)) { Some(t) if !t.is_empty() => out.extend(t), _ => held(x, whole, out) } } start = i + 1; if depth == 0 { break; } }
}

/// Every outermost pair of brackets in a name, with what is in it: two in `Map<K,V>::insert<K,V>`.
fn groups(name: &str) -> Vec<&str> {
    let name = plain(name); let b = name.as_bytes(); let (mut l, mut depth, mut start) = (vec![], 0, 0); for i in 0..b.len() { match b[i] { b'<' => { if depth == 0 { start = i; } depth += 1; } b'>' if depth > 0 && b[i - 1] != b'-' => { depth -= 1; if depth == 0 { l.push(&name[start..=i]); } } _ => {} } } l
}

pub fn last_part(name: &str) -> String { let name = plain(name); let mut depth = 0; let b = name.as_bytes(); let mut i = b.len(); while i > 1 { i -= 1; match b[i] { b'>' => depth += 1, b'<' => depth -= 1, b':' if depth == 0 && b[i - 1] == b':' => return name[i + 1..].split('<').next().unwrap_or("").to_string(), _ => {} } } name.split('<').next().unwrap_or("").to_string() }

/// The first five bytes become a jump. That is only fine if nothing jumps back into them.
fn entry(b: &Build, f: &Func) -> Option<Why> {
    let code = b.code(f); if f.len < 5 && !b.bytes(f.at + f.len, f.at + 5).iter().all(|x| *x == 0xcc || *x == 0) { return Some(Why::Short); }
    let mut d = iced_x86::Decoder::with_ip(64, code, f.at as u64, 0); let mut i = iced_x86::Instruction::default(); while d.can_decode() { d.decode_out(&mut i); if i.is_jcc_short_or_near() || i.is_jmp_short_or_near() || i.is_loop() || i.is_loopcc() || i.is_jcx_short() { let t = i.near_branch_target(); if t >= f.at as u64 && t < f.at as u64 + 5 { return Some(Why::Entry); } } }
    None
}
