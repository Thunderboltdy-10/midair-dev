//! What each instruction of an interpreted language means, worked out from the interpreter itself: its steps are carried out with
//! unknowns in place of numbers, by the same rules that run.rs uses with real ones. What comes out holds for every number at once:
//! which places of a running function an instruction reads and writes, how long it is, and where it goes on.
use crate::ir::*;
use crate::rules::{self, Rules, Val};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::rc::Rc;

pub type S = u32;
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub enum Bit { Zero, One, Of(S, u32) }
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub enum N {
    K(u128), /** A number plus some unknowns, each so many times. */ Sum(i64, Vec<(S, i64)>), /** Bits of unknowns, put together anew. */ Bits(Vec<Bit>),
    /** What a register held when the instruction began. */ Was(u32), /** What is in memory at a place; 0: when the instruction began, otherwise after the step that is given. */ In(S, u32),
    /** One of several, depending on the way that was taken. */ Way(u32), /** What a step that is not looked into gives. */ Any(u32), Sym(Rc<str>),
    Bin(Bin, S, S), Cmp(Cmp, S, S), Cast(Cast, S), Pick(S, S, S), Math(Rc<str>, Vec<S>),
}
#[derive(Default)]
pub struct Sym { pub n: Vec<(N, u32)>, of: HashMap<(N, u32), S>, /** Bits that are known for the instruction at hand. */ pub known: HashMap<(S, u32), bool>, pub is: HashMap<u32, S> }
const M: fn(u32) -> u128 = |b| if b >= 128 { u128::MAX } else { (1 << b) - 1 };
impl Sym {
    pub fn new(&mut self, n: N, bits: u32) -> S { let k = (n, bits); if let Some(s) = self.of.get(&k) { return *s; } self.n.push(k.clone()); self.of.insert(k, self.n.len() as u32 - 1); self.n.len() as u32 - 1 }
    pub fn w(&self, s: S) -> u32 { self.n[s as usize].1 }
    pub fn num(&self, s: S) -> Option<u128> { if let N::K(v) = &self.n[s as usize].0 { Some(*v) } else { None } }
    fn kk(&mut self, v: u128, b: u32) -> S { self.new(N::K(v & M(b)), b) }
    /// As a number plus unknowns.
    pub fn sum(&self, s: S) -> (i64, Vec<(S, i64)>) { match &self.n[s as usize] { (N::K(v), b) => (sext(*v, *b), vec![]), (N::Sum(c, l), _) => (*c, l.clone()), _ => (0, vec![(s, 1)]) } }
    pub fn add(&mut self, a: (i64, Vec<(S, i64)>), b: (i64, Vec<(S, i64)>), times: i64, bits: u32) -> S {
        let mut l: BTreeMap<S, i64> = a.1.into_iter().collect(); for (s, k) in b.1 { let e = l.entry(s).or_insert(0); *e = cut(e.wrapping_add(k.wrapping_mul(times)), bits); } let c = cut(a.0.wrapping_add(b.0.wrapping_mul(times)), bits);
        let l: Vec<(S, i64)> = l.into_iter().map(|(s, k)| (s, cut(k, bits))).filter(|x| x.1 != 0).collect(); if l.is_empty() { return self.kk(c as u128, bits); } if c == 0 && l.len() == 1 && l[0].1 == 1 { return l[0].0; } self.new(N::Sum(c, l), bits)
    }
    /// Where each bit comes from.
    pub fn bits(&self, s: S) -> Vec<Bit> {
        let (n, w) = &self.n[s as usize]; let l: Vec<Bit> = match n { N::K(v) => (0..*w).map(|i| if v >> i & 1 == 1 { Bit::One } else { Bit::Zero }).collect(), N::Bits(l) => l.clone(),
            N::Sum(0, l) if l.len() == 1 && l[0].1 > 0 && l[0].1.count_ones() == 1 => { let k = l[0].1.trailing_zeros() as usize; let b = self.bits(l[0].0); (0..*w as usize).map(|i| if i < k { Bit::Zero } else { b[i - k].clone() }).collect() } _ => (0..*w).map(|i| Bit::Of(s, i)).collect() };
        if self.known.is_empty() { l } else { l.into_iter().map(|b| match &b { Bit::Of(s, i) => match self.known.get(&(*s, *i)) { Some(true) => Bit::One, Some(false) => Bit::Zero, None => b }, _ => b }).collect() }
    }
    pub fn of_bits(&mut self, l: Vec<Bit>) -> S {
        let w = l.len() as u32; if l.iter().all(|b| !matches!(b, Bit::Of(..))) { return self.kk(l.iter().enumerate().fold(0, |v, (i, b)| v | ((*b == Bit::One) as u128) << i), w); }
        if let Bit::Of(s, 0) = l[0] { if self.w(s) == w && l.iter().enumerate().all(|(i, b)| *b == Bit::Of(s, i as u32)) { return s; } }
        let z = l.iter().take_while(|b| **b == Bit::Zero).count(); if z > 0 && z < 62 && w <= 64 { let mut r: Vec<Bit> = l[z..].to_vec(); r.resize(w as usize, Bit::Zero); let s = self.of_bits(r); return self.add((0, vec![]), (0, vec![(s, 1)]), 1 << z, w); }
        self.new(N::Bits(l), w)
    }
    /// The least and the greatest number this can be, read as one with a sign.
    fn range(&self, s: S) -> (i128, i128) {
        let (n, w) = &self.n[s as usize]; let all = if *w > 64 { (i128::MIN / 4, i128::MAX / 4) } else { (-(1i128 << (w - 1)), (1i128 << (w - 1)) - 1) };
        let r = match n { N::K(v) => { let v = sext(*v, (*w).min(64)) as i128; (v, v) } N::Bits(l) => { let up = l.iter().rposition(|b| *b != Bit::Zero).map_or(0, |i| i + 1); if up as u32 == *w || up > 100 { all } else { (0, (1i128 << up) - 1) } }
            N::Sum(c, l) => { let (mut a, mut b) = (*c as i128, *c as i128); for (s, k) in l { let (x, y) = self.range(*s); let (x, y) = (x * *k as i128, y * *k as i128); a += x.min(y); b += x.max(y); } (a, b) } N::Pick(_, a, b) => { let (a, b) = (self.range(*a), self.range(*b)); (a.0.min(b.0), a.1.max(b.1)) } _ => all };
        if r.0 < all.0 || r.1 > all.1 { all } else { r }
    }
}
fn cut(v: i64, b: u32) -> i64 { if b >= 64 { v } else { sext(v as u128 & M(b), b) } }
fn sext(v: u128, b: u32) -> i64 { if b >= 64 || b == 0 { v as i64 } else { ((v as i64) << (64 - b)) >> (64 - b) } }
impl Rules for Sym {
    type S = S;
    fn k(&mut self, bits: u32, v: u128) -> S { self.kk(v, bits) }
    fn bin(&mut self, o: Bin, t: &Ty, a: &S, b: &S) -> S {
        let w = t.bits(); let (a, b) = (*a, *b); if t.float() { return self.new(N::Bin(o, a, b), w); }
        if let (Some(x), Some(y)) = (self.num(a), self.num(b)) { if !matches!(o, Bin::UDiv | Bin::SDiv | Bin::URem | Bin::SRem) || y != 0 { let v = crate::run::Real.bin(o, t, &x, &y); return self.kk(v, w); } }
        if w <= 64 { match o { Bin::Add => { let (x, y) = (self.sum(a), self.sum(b)); return self.add(x, y, 1, w); } Bin::Sub => { let (x, y) = (self.sum(a), self.sum(b)); return self.add(x, y, -1, w); }
            Bin::Mul => { let (a, k) = if let Some(k) = self.num(a) { (b, Some(k)) } else { (a, self.num(b)) }; if let Some(k) = k { let x = self.sum(a); return self.add((0, vec![]), x, sext(k, w), w); } }
            Bin::Shl => if let Some(k) = self.num(b) { if k < 63 { let x = self.sum(a); return self.add((0, vec![]), x, 1 << k, w); } } _ => {} } }
        let k = self.num(b).map(|k| k as usize); let n = w as usize;
        match (o, k) { (Bin::LShr, Some(k)) if k < n => { let l = self.bits(a); return self.of_bits((0..n).map(|i| l.get(i + k).cloned().unwrap_or(Bit::Zero)).collect()); } (Bin::AShr, Some(k)) if k < n => { let l = self.bits(a); return self.of_bits((0..n).map(|i| l[(i + k).min(n - 1)].clone()).collect()); }
            (Bin::Shl, Some(k)) if k < n => { let l = self.bits(a); return self.of_bits((0..n).map(|i| if i < k { Bit::Zero } else { l[i - k].clone() }).collect()); }
            (Bin::And | Bin::Or | Bin::Xor, _) => { let (x, y) = (self.bits(a), self.bits(b)); let l: Option<Vec<Bit>> = x.into_iter().zip(y).map(|(x, y)| Some(match (o, &x, &y) { (Bin::And, Bit::Zero, _) | (Bin::And, _, Bit::Zero) => Bit::Zero, (Bin::And, Bit::One, _) => y, (Bin::And, _, Bit::One) => x, (Bin::Or, Bit::One, _) | (Bin::Or, _, Bit::One) => Bit::One, (Bin::Or | Bin::Xor, Bit::Zero, _) => y, (Bin::Or | Bin::Xor, _, Bit::Zero) => x, (Bin::Xor, Bit::One, Bit::One) => Bit::Zero, _ if x == y => if o == Bin::Xor { Bit::Zero } else { x }, _ => return None })).collect(); if let Some(l) = l { return self.of_bits(l); } } _ => {} }
        self.new(N::Bin(o, a, b), w)
    }
    fn cmp(&mut self, o: Cmp, t: &Ty, a: &S, b: &S) -> S {
        let (a, b) = (*a, *b); if t.float() { return self.new(N::Cmp(o, a, b), 1); } if let (Some(x), Some(y)) = (self.num(a), self.num(b)) { let v = crate::run::Real.cmp(o, t, &x, &y); return self.kk(v, 1); }
        if a == b { let v = matches!(o, Cmp::Eq | Cmp::Uge | Cmp::Ule | Cmp::Sge | Cmp::Sle); return self.kk(v as u128, 1); }
        if t.bits() <= 64 { let (x, y) = (self.range(a), self.range(b)); let same = x.0 >= 0 && y.0 >= 0; let r = match o { Cmp::Eq | Cmp::Ne if x.1 < y.0 || y.1 < x.0 => Some(o == Cmp::Ne), Cmp::Slt => less(x, y), Cmp::Ult if same => less(x, y), Cmp::Sgt => less(y, x), Cmp::Ugt if same => less(y, x), Cmp::Sge => less(x, y).map(|v| !v), Cmp::Uge if same => less(x, y).map(|v| !v), Cmp::Sle => less(y, x).map(|v| !v), Cmp::Ule if same => less(y, x).map(|v| !v), _ => None }; if let Some(v) = r { return self.kk(v as u128, 1); }
            if matches!(o, Cmp::Eq | Cmp::Ne) { let (x, y) = (self.bits(a), self.bits(b)); if x.iter().zip(&y).any(|p| matches!(p, (Bit::One, Bit::Zero) | (Bit::Zero, Bit::One))) { return self.kk((o == Cmp::Ne) as u128, 1); } } }
        self.new(N::Cmp(o, a, b), 1)
    }
    fn cast(&mut self, o: Cast, t: &Ty, a: &S, u: &Ty) -> S {
        let (a, n, w) = (*a, t.bits() as usize, u.bits() as usize); if let Some(x) = self.num(a) { let v = crate::run::Real.cast(o, t, &x, u); return self.kk(v, w as u32); }
        match o { Cast::PtrToInt | Cast::IntToPtr | Cast::Bitcast if n == w => return a, Cast::Trunc => { if w <= 64 && n <= 64 { { let (c, l) = self.sum(a); if l.len() > 1 || c != 0 { let mut out = (cut(c, w as u32), vec![]); for (s, k) in l { let b = self.bits(s); let s = self.of_bits(b[..w].to_vec()); out.1.push((s, k)); } let mut acc = self.kk(out.0 as u128, w as u32); for (s, k) in out.1 { let (x, y) = (self.sum(acc), self.sum(s)); acc = self.add(x, y, k, w as u32); } return acc; } } } let l = self.bits(a); return self.of_bits(l[..w].to_vec()); }
            Cast::ZExt | Cast::SExt | Cast::PtrToInt | Cast::IntToPtr if w > n => { let sign = o == Cast::SExt; if let N::Sum(c, l) = self.n[a as usize].0.clone() { let r = self.raw(a); if w <= 64 && r.0 >= -(1i128 << (n - 1)) && r.1 < 1i128 << (n - 1) && (sign || r.0 >= 0) { let mut acc = self.kk(c as u128, w as u32); for (s, k) in l { let sg = self.range(s).0 < 0; let s = self.cast(if sg { Cast::SExt } else { Cast::ZExt }, t, &s, u); let (x, y) = (self.sum(acc), self.sum(s)); acc = self.add(x, y, k, w as u32); } return acc; } }
                if let N::Pick(c, x, y) = self.n[a as usize].0.clone() { let (x, y) = (self.cast(o, t, &x, u), self.cast(o, t, &y, u)); return self.pick(w as u32, &c, &x, &y); }
                let mut l = self.bits(a); let last = if sign { l[n - 1].clone() } else { Bit::Zero }; l.resize(w, last); return self.of_bits(l); } _ => {} }
        self.new(N::Cast(o, a), w as u32)
    }
    fn pick(&mut self, bits: u32, c: &S, a: &S, b: &S) -> S { if a == b { return *a; } match self.num(*c) { Some(1) => *a, Some(_) => *b, None => self.new(N::Pick(*c, *a, *b), bits) } }
    fn math(&mut self, f: &str, t: &Ty, a: &[S]) -> Option<S> { Some(self.new(N::Math(f.into(), a.to_vec()), t.bits())) }
}
impl Sym { /// The range without room for it: whether a sum fits is what is asked.
    fn raw(&self, s: S) -> (i128, i128) { if let N::Sum(c, l) = &self.n[s as usize].0 { let (mut a, mut b) = (*c as i128, *c as i128); for (s, k) in l { let (x, y) = self.range(*s); let (x, y) = (x * *k as i128, y * *k as i128); a += x.min(y); b += x.max(y); } (a, b) } else { self.range(s) } } }
fn gcd(a: i64, b: i64) -> i64 { if b == 0 { a } else { gcd(b, a % b) } }
fn less(x: (i128, i128), y: (i128, i128)) -> Option<bool> { if x.1 < y.0 { Some(true) } else if x.0 >= y.1 { Some(false) } else { None } }

#[derive(Clone, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum Do { Read(u32), Write(u32, S), /** Handed to a function, as which of its arguments. */ Give(Rc<str>, u32) }
#[derive(Default, Debug)]
pub struct Means { pub does: Vec<(Do, S, (u32, u32))>, /** The state at the next instruction, for every way there, and the blocks that lead to it. */ pub next: BTreeMap<Vec<S>, BTreeSet<u32>>, /** The blocks that can be gone through, and where to. */ pub ways: BTreeMap<u32, BTreeSet<u32>>, pub leaves: bool, pub blocks: usize, pub odd: Vec<String>, /** What each unknown that depends on the way can be. */ pub alts: HashMap<u32, Vec<S>> }
/// The place where the next instruction is chosen, and what the interpreter knows there.
pub struct Heart { pub fun: usize, pub block: u32, pub state: Vec<(u32, u32)>, pub kinds: Vec<(u32, u32)> }

pub fn hearts(m: &Module) -> Vec<Heart> {
    let mut out = vec![]; for (fi, f) in m.funs.iter().enumerate() { for (bi, b) in f.blocks.iter().enumerate() { let Some(End::Jump(v, _)) = &b.end else { continue }; let Op::R(v) = v else { continue }; let names: HashMap<&str, u32> = f.blocks.iter().enumerate().map(|(i, b)| (b.name.as_str(), i as u32)).collect();
        let Some(table) = b.lines.iter().find(|l| l.to == Some(*v)).and_then(|l| if let I::Load(_, Op::R(a)) = &l.i { b.lines.iter().find(|l| l.to == Some(*a)) } else { None }).and_then(|l| if let I::At(Op::K(k), ..) = &l.i { if let K::Sym(s) = &**k { m.gof.get(s) } else { None } } else { None }) else { continue }; let Some(K::Many(l)) = &m.globals[*table].init else { continue };
        let kinds = l.iter().enumerate().filter_map(|(i, (_, k))| if let K::Block(_, n) = k { names.get(n.as_str()).map(|b| (i as u32, *b)) } else { None }).collect(); out.push(Heart { fun: fi, block: bi as u32, state: b.phis.iter().map(|p| (p.0, p.1.bits())).collect(), kinds }); } } out.sort_by_key(|h| std::cmp::Reverse(m.funs[h.fun].blocks.len())); out
}

/// Carries out everything that can follow from `from` until the next instruction is chosen.
pub struct Walk<'a> { pub m: &'a Module, pub y: Sym, pub f: &'a Fun, stop: u32, own: HashSet<u32>, env: HashMap<u32, Val<S>>, ways: HashMap<u32, HashSet<S>>, /** For every block where ways meet: which way brings what. */ meet: HashMap<u32, BTreeMap<u32, Vec<(u32, Val<S>)>>>, /** In which block a register of the kind that depends on the way is given its value. */ home: HashMap<u32, u32>, /** Blocks that were gone through before any instruction, and what they give a value to. */ early: HashMap<u32, u32>, /** For those that an instruction goes through again: which blocks come after it, and which can be reached without it. */ again: HashMap<u32, (HashSet<u32>, HashSet<u32>)>, here: u32 }
impl<'a> Walk<'a> {
    /// `f`: the function of the heart, with small ones written out in it or not.
    pub fn new(m: &'a Module, f: &'a Fun, h: &Heart) -> Self { // Whatever has to be gone through on the way to the first instruction.
        let without = |p: u32| { let mut s = HashSet::from([0u32]); let mut q = vec![0u32]; if p == 0 { return false; } while let Some(b) = q.pop() { if b == h.block { return true; } for n in outs(&f.blocks[b as usize]) { if n != p && s.insert(n) { q.push(n); } } } false };
        let early = (0..f.blocks.len() as u32).filter(|p| *p != h.block && !without(*p)).flat_map(|p| { let b = &f.blocks[p as usize]; b.phis.iter().map(|x| x.0).chain(b.lines.iter().filter_map(|l| l.to)).map(move |r| (r, p)).collect::<Vec<_>>() }).collect();
        Walk { m, y: Sym::default(), f, stop: h.block, early, again: HashMap::new(), here: 0, own: HashSet::new(), env: HashMap::new(), ways: HashMap::new(), meet: HashMap::new(), home: HashMap::new() } }
    fn konst(&mut self, t: &Ty, k: &K) -> Val<S> {
        match k { K::Int(v) => Val::S(self.y.kk(*v, t.bits())), K::Zero | K::Undef => rules::zero(&mut self.y, t), K::Sym(s) => Val::S(self.y.new(N::Sym(s.as_str().into()), 64)), K::Many(l) => Val::A(Rc::new(l.iter().map(|(t, k)| self.konst(t, k)).collect())), K::Bytes(b) => Val::A(Rc::new(b.iter().map(|b| Val::S(self.y.kk(*b as u128, 8))).collect())),
            K::Cast(o, u, k, to) => { let a = self.konst(u, k).s(); Val::S(self.y.cast(*o, u, &a, to)) } K::Bin(o, u, p) => { let (a, b) = (self.konst(u, &p.0).s(), self.konst(u, &p.1).s()); Val::S(self.y.bin(*o, u, &a, &b)) } K::Block(f, b) => Val::S(self.y.new(N::Sym(format!("{f}%{b}").into()), 64)),
            K::Gep(u, l) => { let a = self.konst(&l[0].0, &l[0].1).s(); let mut off = 0i64; let mut cur = None::<Ty>; for (it, k) in &l[1..] { let v = self.konst(it, k).s(); let v = sext(self.y.num(v).unwrap_or(0), it.bits()); match cur { None => { off += v * u.size() as i64; cur = Some(u.clone()); } Some(c) => { let s = matches!(c, Ty::Struct(..)); off += if s { c.offset(v as usize) as i64 } else { v * c.part(0).size() as i64 }; cur = Some(c.part(if s { v as usize } else { 0 })); } } } let x = self.y.sum(a); Val::S(self.y.add(x, (off, vec![]), 1, 64)) } }
    }
    fn get(&mut self, t: &Ty, o: &Op) -> Val<S> { match o { Op::K(k) => self.konst(t, k), Op::R(r) => { if let Some(p) = self.early.get(r) { if let Some((after, before)) = self.again.get(p) { let old = !after.contains(&self.here); if old || before.contains(&self.here) { let was = if let Some(s) = self.y.is.get(r) { Val::S(*s) } else { self.was(t, *r, 0) }; if old { return was; } if let Some(v) = self.env.get(r).cloned() { let id = self.f.regs + r; return self.merge(id, t, &[was, v], 0); } return was; } } } if let Some(v) = self.env.get(r) { return v.clone(); } if let Some(s) = self.y.is.get(r) { return Val::S(*s); } self.was(t, *r, 0) } Op::C(_) => unreachable!() } }
    fn was(&mut self, t: &Ty, r: u32, k: u32) -> Val<S> { match t.parts() { Some(n) => Val::A(Rc::new((0..n).map(|i| self.was(&t.part(i), r, k * 16 + i as u32 + 1)).collect())), None => Val::S(self.y.new(N::Was(r + k * 1_000_000), t.bits())) } }
    fn any(&mut self, t: &Ty, r: u32, k: u32) -> Val<S> { match t.parts() { Some(n) => Val::A(Rc::new((0..n).map(|i| self.any(&t.part(i), r, k * 16 + i as u32 + 1)).collect())), None => Val::S(self.y.new(N::Any(r + k * 1_000_000), t.bits())) } }
    fn load(&mut self, t: &Ty, a: S, when: u32) -> Val<S> { match t.parts() { Some(n) => Val::A(Rc::new((0..n).map(|i| { let x = self.y.sum(a); let p = self.y.add(x, (t.offset(i) as i64, vec![]), 1, 64); self.load(&t.part(i), p, when) }).collect())), None => { let s = self.y.new(N::In(a, when), t.bits()); let b = self.y.bits(s); Val::S(self.y.of_bits(b)) } } }
    fn merge(&mut self, r: u32, t: &Ty, l: &[Val<S>], k: u32) -> Val<S> { match t.parts() { Some(n) => Val::A(Rc::new((0..n).map(|i| { let p: Vec<Val<S>> = l.iter().map(|v| v.part(i).clone()).collect(); self.merge(r, &t.part(i), &p, k * 16 + i as u32 + 1) }).collect())), None => { let me = self.y.new(N::Way(r + k * 1_000_000), t.bits()); let e = self.ways.entry(r + k * 1_000_000).or_default(); for v in l { if v.s() != me { e.insert(v.s()); } } if e.len() == 1 { let s = *e.iter().next().unwrap(); if !l.iter().any(|v| v.s() == me) || self.own.contains(&r) { return Val::S(s); } } Val::S(me) } } }
    /// Everything that instruction `kind` can do.
    pub fn kind(&mut self, kind: u32, from: u32) -> Means {
        self.env.clear(); self.ways.clear(); self.own.clear(); self.y.known.clear(); self.y.is.clear(); let f = self.f; let b = &f.blocks[self.stop as usize]; let Some(End::Jump(Op::R(v), _)) = &b.end else { return Means::default() }; let line = |r: u32| b.lines.iter().find(|l| l.to == Some(r)).map(|l| &l.i);
        let pick = line(*v).and_then(|i| if let I::Load(_, Op::R(a)) = i { line(*a) } else { None }).and_then(|i| if let I::At(_, _, l) = i { Some(l.last().unwrap().2.clone()) } else { None }).unwrap(); let mut start = Means::default();
        self.again.clear(); for turn in 0..2 { self.env.clear(); for (li, l) in b.lines.iter().enumerate() { let mut wet = false; let v = self.step(&l.i, l.to, &mut wet, (self.stop, li as u32), 1 << 30 | li as u32, &mut start); if let (Some(r), Some(v)) = (l.to, v) { self.env.insert(r, v); } }
            if turn == 0 { let x = self.get(&Ty::Int(64), &pick).s(); for (i, b) in self.y.bits(x).into_iter().enumerate() { if let Bit::Of(s, k) = b { self.y.known.insert((s, k), kind >> i.min(31) & 1 == 1); if let N::Was(r) = self.y.n[s as usize].0 { let w = self.y.w(s); let v = self.y.kk(kind as u128, w); self.y.is.insert(r, v); } } } } }
        let base = std::mem::take(&mut self.env); self.from(from, base)
    }
    fn from(&mut self, from: u32, base: HashMap<u32, Val<S>>) -> Means {
        self.env = base; let f = self.f; let mut seen: HashMap<u32, HashSet<u32>> = HashMap::from([(from, HashSet::from([u32::MAX]))]); let mut out = Means::default(); let mut order = vec![]; { let mut done = HashSet::new(); let mut st = vec![(from, 0usize)]; done.insert(from); let next = |b: u32| -> Vec<u32> { if b == self.stop { return vec![]; } outs(&f.blocks[b as usize]) }; while let Some((b, i)) = st.pop() { let n = next(b); if i < n.len() { st.push((b, i + 1)); if done.insert(n[i]) { st.push((n[i], 0)); } } else { order.push(b); } } order.reverse(); } for b in &order { if *b != self.stop { let b = &f.blocks[*b as usize]; self.own.extend(b.phis.iter().map(|p| p.0)); self.own.extend(b.lines.iter().filter_map(|l| l.to)); } }
        self.again.clear(); let inside: HashSet<u32> = order.iter().copied().collect(); let twice: HashSet<u32> = self.early.values().copied().filter(|p| inside.contains(p)).collect(); let walk = |from: Vec<u32>, not: u32| { let mut s: HashSet<u32> = from.iter().copied().filter(|b| *b != not).collect(); let mut q: Vec<u32> = s.iter().copied().collect(); while let Some(b) = q.pop() { if b == self.stop { continue; } for n in outs(&f.blocks[b as usize]) { if n != not && s.insert(n) { q.push(n); } } } s }; let l: Vec<_> = twice.into_iter().map(|p| { let mut a = walk(outs(&f.blocks[p as usize]), u32::MAX); a.insert(p); (p, (a, walk(vec![from], p))) }).collect(); self.again.extend(l);
        for round in 0..40 { let mut same = true; out = Means::default(); let mut dirty: HashMap<u32, bool> = HashMap::new();
            for &b in &order { if b == self.stop && b != from { continue; } let Some(ins) = seen.get(&b).cloned() else { continue }; out.blocks += 1; let x = &f.blocks[b as usize]; self.here = b; let mut wet = ins.iter().any(|p| dirty.get(p).copied().unwrap_or(false)) || ins.iter().any(|p| *p != u32::MAX && !dirty.contains_key(p));
                if b != from { let mut by: BTreeMap<u32, Vec<(u32, Val<S>)>> = BTreeMap::new(); let new: Vec<(u32, Val<S>)> = x.phis.iter().map(|(r, t, l)| { self.home.insert(*r, b); let mut v = vec![]; for (o, p) in l { if ins.contains(p) { if let Op::R(q) = o { if self.later(*q) { continue; } } self.here = *p; let g = self.get(t, o); self.here = b; by.entry(*p).or_default().push((*r, g.clone())); v.push(g); } } (*r, self.merge(*r, t, &v, 0)) }).collect(); self.meet.insert(b, by); for (r, v) in new { if self.env.get(&r) != Some(&v) { self.env.insert(r, v); same = false; } } }
                for (li, l) in x.lines.iter().enumerate() { let at = (b, li as u32); let site = b << 12 | li as u32 | 1 << 30; let v = self.step(&l.i, l.to, &mut wet, at, site, &mut out); if let (Some(r), Some(v)) = (l.to, v) { if self.env.get(&r) != Some(&v) { self.env.insert(r, v); same = false; } } }
                dirty.insert(b, wet); let mut go: Vec<u32> = vec![]; match &x.end { Some(End::Go(n)) => go.push(*n), Some(End::If(c, a, z)) => { let c = self.get(&Ty::Int(1), c).s(); match self.y.num(c) { Some(1) => go.push(*a), Some(_) => go.push(*z), None => go.extend([*a, *z]) } } Some(End::Switch(t, v, d, l)) => { let v = self.get(t, v).s(); match self.y.num(v) { Some(k) => go.push(l.iter().find(|x| x.0 == k).map_or(*d, |x| x.1)), None => { go.push(*d); go.extend(l.iter().map(|x| x.1)); } } } Some(End::Ret(_)) => out.leaves = true, Some(End::Never) | None => {} Some(End::Jump(_, l)) => go.extend(l), Some(End::Try(a, z)) => go.extend([*a, *z]), Some(End::Unknown(s)) => out.odd.push(s.clone()) }
                for n in go { if seen.entry(n).or_default().insert(b) { same = false; } if n == self.stop { let l: Vec<S> = f.blocks[n as usize].phis.iter().map(|(_, t, l)| { let o = l.iter().find(|x| x.1 == b).unwrap().0.clone(); self.get(t, &o).s() }).collect(); out.next.entry(l).or_default().insert(b); } } }
            if same { let l = std::mem::take(&mut out.next); for (n, b) in l { for b in b { self.apart(n.clone(), b, &mut vec![], &mut out); } } out.alts = self.ways.iter().map(|(r, l)| { let mut l: Vec<S> = l.iter().copied().collect(); l.sort(); (*r, l) }).collect(); for (n, l) in &seen { for b in l { out.ways.entry(*b).or_default().insert(*n); } } return out; } if round == 39 { out.odd.push("does not come to rest".into()); } } out
    }
    /// Every way into a block where ways meet, one by one, as long as they are few.
    fn apart(&mut self, n: Vec<S>, by: u32, seen: &mut Vec<u32>, out: &mut Means) {
        let mut hit = None; for s in &n { self.find(*s, &mut |w| if let Some(b) = self.home.get(&(w % 1_000_000)) { if hit.is_none() && w < 1_000_000 && !seen.contains(b) { hit = Some(*b); } }); }
        let Some(b) = hit.filter(|_| out.next.len() < 400 && seen.len() < 24) else { out.next.entry(n).or_default().insert(by); return }; seen.push(b); let l = self.meet.get(&b).cloned().unwrap_or_default();
        for (p, v) in l { let to: HashMap<S, S> = v.iter().filter_map(|(r, v)| if let Val::S(v) = v { Some((self.y.new(N::Way(*r), self.y.w(*v)), *v)) } else { None }).collect(); let mut had = HashMap::new(); let m = n.iter().map(|s| self.put(*s, &to, &mut had)).collect(); self.apart(m, p, seen, out); } seen.pop();
    }
    /// Every unknown that depends on the way, in a value.
    fn find(&self, s: S, f: &mut dyn FnMut(u32)) { match &self.y.n[s as usize].0 { N::Way(r) => f(*r), n => for p in parts(n) { self.find(p, f) } } }
    /// A value with something else in place of some unknowns.
    pub fn put(&mut self, s: S, to: &HashMap<S, S>, had: &mut HashMap<S, S>) -> S {
        if let Some(v) = to.get(&s).or_else(|| had.get(&s)) { return *v; } let (n, w) = self.y.n[s as usize].clone(); let t = Ty::Int(w);
        let v = match &n { N::Sum(c, l) => { let mut a = self.y.kk(*c as u128, w); for (x, k) in l { let x = self.put(*x, to, had); let (p, q) = (self.y.sum(a), self.y.sum(x)); a = self.y.add(p, q, *k, w); } a }
            N::Bits(l) => { let l = l.iter().map(|b| if let Bit::Of(x, i) = b { let x = self.put(*x, to, had); self.y.bits(x)[*i as usize].clone() } else { b.clone() }).collect(); self.y.of_bits(l) } N::In(a, k) => { let a = self.put(*a, to, had); let s = self.y.new(N::In(a, *k), w); let b = self.y.bits(s); self.y.of_bits(b) }
            N::Bin(o, a, b) => { let (a, b) = (self.put(*a, to, had), self.put(*b, to, had)); self.y.bin(*o, &t, &a, &b) } N::Cmp(o, a, b) => { let u = Ty::Int(self.y.w(*a)); let (a, b) = (self.put(*a, to, had), self.put(*b, to, had)); if a == s || b == s { s } else { self.y.cmp(*o, &u, &a, &b) } }
            N::Cast(o, a) => { let u = Ty::Int(self.y.w(*a)); let a = self.put(*a, to, had); if matches!(o, Cast::ZExt | Cast::SExt | Cast::Trunc) { self.y.cast(*o, &u, &a, &t) } else { self.y.new(N::Cast(*o, a), w) } } N::Pick(c, a, b) => { let (c, a, b) = (self.put(*c, to, had), self.put(*a, to, had), self.put(*b, to, had)); self.y.pick(w, &c, &a, &b) } _ => s }; had.insert(s, v); v
    }
    /// Whether a register is given its value only later on in a loop, and has none yet.
    fn later(&self, r: u32) -> bool { !self.env.contains_key(&r) && !self.y.is.contains_key(&r) && self.own.contains(&r) }
    fn step(&mut self, i: &I, to: Option<u32>, wet: &mut bool, at: (u32, u32), site: u32, out: &mut Means) -> Option<Val<S>> {
        match i {
            I::Load(t, a) => { let a = self.get(&Ty::Ptr, a).s(); out.does.push((Do::Read(t.size() as u32), a, at)); let when = if *wet { site } else { 0 }; Some(self.load(t, a, when)) }
            I::Store(t, v, a) => { let v = self.get(t, v).s(); let a = self.get(&Ty::Ptr, a).s(); out.does.push((Do::Write(t.size() as u32, v), a, at)); *wet = true; None }
            I::Room(..) => Some(Val::S(self.y.new(N::Was(to.unwrap()), 64))), I::Nothing => None,
            I::Call(t, g, l) => { let args: Vec<Val<S>> = l.iter().map(|(t, a, _)| self.get(t, a)).collect(); let name: Rc<str> = match g { Op::K(k) => if let K::Sym(s) = &**k { s.as_str().into() } else { "?".into() }, _ => "?".into() };
                if name.starts_with("llvm.") { let ts: Vec<Ty> = l.iter().map(|x| x.0.clone()).collect(); if let Some(v) = rules::named(&mut self.y, &name, t, &ts, &args) { return Some(v); }
                    if name.starts_with("llvm.mem") { let n = self.y.num(args[2].s()).unwrap_or(0) as u32; let v = self.any(&Ty::Int(64), site, 0).s(); out.does.push((Do::Write(n, v), args[0].s(), at)); if !name.starts_with("llvm.memset") { out.does.push((Do::Read(n), args[1].s(), at)); } *wet = true; return None; } }
                for (k, v) in args.iter().enumerate() { if let Val::S(s) = v { if self.y.w(*s) == 64 { out.does.push((Do::Give(name.clone(), k as u32), *s, at)); } } } *wet = true; to.map(|r| self.any(t, r, 0)) }
            I::Rmw(_, t, a, _) | I::Swap(t, a, ..) => { let a = self.get(&Ty::Ptr, a).s(); let v = self.any(&Ty::Int(64), site, 0).s(); out.does.push((Do::Read(t.size() as u32), a, at)); out.does.push((Do::Write(t.size() as u32, v), a, at)); *wet = true; let t = if let I::Swap(..) = i { Ty::Struct(Rc::new(vec![t.clone(), Ty::Int(1)]), false) } else { t.clone() }; to.map(|r| self.any(&t, r, 0)) }
            I::Unknown(s) => { out.odd.push(s.clone()); None }
            _ => { let mut ops: Vec<(Ty, Op)> = vec![]; i.clone().each(&mut |t, o| ops.push((t.clone(), o.clone()))); let mut had: HashMap<u32, Val<S>> = HashMap::new(); let mut ks: Vec<(*const K, Val<S>)> = vec![]; for (t, o) in &ops { let v = self.get(t, o); match o { Op::R(r) => { had.insert(*r, v); } Op::K(k) => ks.push((Rc::as_ptr(k), v)), _ => {} } }
                rules::pure(&mut self.y, i, &|o| match o { Op::R(r) => had[r].clone(), Op::K(k) => ks.iter().find(|x| x.0 == Rc::as_ptr(k)).unwrap().1.clone(), _ => unreachable!() }) }
        }
    }
    /// For people to read.

    pub fn say(&self, s: S) -> String { let (n, w) = &self.y.n[s as usize]; let nm = |r: u32| { let r = r % 1_000_000; self.f.blocks.iter().flat_map(|b| &b.marks).find(|x| matches!(x.1, Op::R(q) if q == r)).map(|x| self.name(x.0)).filter(|s| !s.is_empty()).unwrap_or(format!("r{r}")) };
        match n { N::K(v) => format!("{}", sext(*v, *w)), N::Sum(c, l) => { let mut s = l.iter().map(|(x, k)| if *k == 1 { self.say(*x) } else { format!("{k}*{}", self.say(*x)) }).collect::<Vec<_>>().join("+"); if *c != 0 { s += &format!("{c:+}"); } format!("({s})") }
            N::Bits(l) => { let mut p = vec![]; let mut i = 0; while i < l.len() { let mut j = i + 1; match &l[i] { Bit::Of(s, b) if j < l.len() && l[j] == l[i] => { while j < l.len() && l[j] == l[i] { j += 1; } p.push(format!("{}[{b}]..", self.say(*s))); } Bit::Of(s, b) => { while j < l.len() && l[j] == Bit::Of(*s, b + (j - i) as u32) { j += 1; } p.push(format!("{}[{b}..{}]{}", self.say(*s), b + (j - i) as u32, if i > 0 { format!("<<{i}") } else { String::new() })); } Bit::One => p.push(format!("1<<{i}")), Bit::Zero => {} } i = j; } p.join("|") }
            N::Was(r) => nm(*r), N::In(a, k) => format!("{}[{}]", if *k == 0 { "" } else { "'" }, self.say(*a)), N::Way(r) => format!("one{}", r % 1_000_000), N::Any(r) => format!("any{}", r % 1_000_000), N::Sym(s) => format!("@{s}"), N::Bin(o, a, b) => format!("{o:?}({},{})", self.say(*a), self.say(*b)), N::Cmp(o, a, b) => format!("{o:?}({},{})", self.say(*a), self.say(*b)), N::Cast(o, a) => format!("{o:?}({})", self.say(*a)), N::Pick(c, a, b) => format!("({}?{}:{})", self.say(*c), self.say(*a), self.say(*b)), N::Math(f, l) => format!("{f}({})", l.iter().map(|x| self.say(*x)).collect::<Vec<_>>().join(",")) } }
    fn name(&self, id: u32) -> String { tag(self.m.info(id), "name:").map(|s| s.trim_matches('"').to_string()).unwrap_or_default() }
}
fn outs(b: &Block) -> Vec<u32> { match &b.end { Some(End::Go(a)) => vec![*a], Some(End::If(_, a, b)) | Some(End::Try(a, b)) => vec![*a, *b], Some(End::Switch(_, _, d, l)) => std::iter::once(*d).chain(l.iter().map(|x| x.1)).collect(), Some(End::Jump(_, l)) => l.clone(), _ => vec![] } }

pub fn show(m: &Module) -> Result<(), String> {
    let l = hearts(m); let h = l.first().ok_or("no heart")?; let f = flat(m, h.fun, 40); let mut w = Walk::new(m, &f, h); println!("{} blocks, {} with small functions written out", m.funs[h.fun].blocks.len(), f.blocks.len()); println!("{}: {} kinds, state {:?}", m.funs[h.fun].name, h.kinds.len(), h.state.iter().map(|s| { let v = w.y.new(N::Was(s.0), s.1); w.say(v) }).collect::<Vec<_>>());
    let only = std::env::var("KIND").ok().and_then(|x| x.parse::<u32>().ok()); let mut by: BTreeMap<u32, Vec<u32>> = BTreeMap::new(); for (k, b) in &h.kinds { by.entry(*b).or_default().push(*k); }
    for (b, ks) in by { if only.is_some_and(|k| !ks.contains(&k)) { continue; } let r = w.kind(only.unwrap_or(ks[0]), b); println!("--- {ks:?} ({} blocks{}{})", r.blocks, if r.leaves { ", can leave" } else { "" }, if r.odd.is_empty() { String::new() } else { format!(", odd {:?}", r.odd) }); let mut seen = HashSet::new();
        for (d, a, _) in &r.does { let s = match d { Do::Read(n) => format!("  reads {n} at {}", w.say(*a)), Do::Write(n, v) => format!("  writes {n} at {} := {}", w.say(*a), w.say(*v)), Do::Give(f, k) => format!("  gives {f}#{k} {}", w.say(*a)) }; let s = s.chars().take(260).collect::<String>(); if seen.insert(s.clone()) { println!("{s}"); } }
        for n in r.next.keys() { println!("  then {}", n.iter().map(|s| w.say(*s).chars().take(160).collect::<String>()).collect::<Vec<_>>().join(" ; ")); } } Ok(())
}
fn parts(n: &N) -> Vec<S> { match n { N::Sum(_, l) => l.iter().map(|x| x.0).collect(), N::Bits(l) => { let mut v: Vec<S> = l.iter().filter_map(|b| if let Bit::Of(s, _) = b { Some(*s) } else { None }).collect(); v.dedup(); v } N::In(a, _) | N::Cast(_, a) => vec![*a], N::Bin(_, a, b) | N::Cmp(_, a, b) => vec![*a, *b], N::Pick(a, b, c) => vec![*a, *b, *c], N::Math(_, l) => l.clone(), _ => vec![] } }

/// How many blocks a function has together with everything it calls; nothing if it calls something that cannot be seen or itself.
fn whole(m: &Module, g: usize, on: &mut Vec<usize>, had: &mut HashMap<usize, Option<usize>>) -> Option<usize> {
    if let Some(n) = had.get(&g) { return *n; } if on.contains(&g) || on.len() > 6 { return None; } on.push(g); let f = &m.funs[g]; let mut n = Some(f.blocks.len());
    'all: for l in f.blocks.iter().flat_map(|b| &b.lines) { if let I::Call(_, o, _) = &l.i { let s = if let Op::K(k) = o { if let K::Sym(s) = &**k { s.as_str() } else { "" } } else { "" }; if s.starts_with("llvm.") { continue; } n = match (n, m.of.get(s)) { (Some(n), Some(h)) if !m.funs[*h].blocks.is_empty() && n < 200 => whole(m, *h, on, had).map(|k| k + n), _ => None }; if n.is_none() { break 'all; } } } on.pop(); had.insert(g, n); n
}
/// A function with the small functions it calls written out in it, so that nothing they do is out of sight.
pub fn flat(m: &Module, fi: usize, most: usize) -> Fun {
    let mut f = m.funs[fi].clone(); let mut size = HashMap::new(); let mut deep: Vec<Vec<usize>> = vec![vec![fi]; f.blocks.len()]; let mut b = 0;
    while b < f.blocks.len() {
        let hit = f.blocks[b].lines.iter().enumerate().find_map(|(i, l)| { let I::Call(_, Op::K(k), _) = &l.i else { return None }; let K::Sym(s) = &**k else { return None }; let g = *m.of.get(s)?; let y = &m.funs[g]; if y.blocks.is_empty() || y.more || deep[b].contains(&g) || !(y.blocks.len() <= 3 && deep[b].len() < 3 || whole(m, g, &mut vec![], &mut size).is_some_and(|n| n <= most)) { return None; } Some((i, g)) });
        let Some((i, g)) = hit else { b += 1; continue }; let g_ = &m.funs[g]; let (r0, b0) = (f.regs, f.blocks.len() as u32); f.regs += g_.regs; let after = b0 + g_.blocks.len() as u32;
        let tail = f.blocks[b].lines.split_off(i); let I::Call(t, _, args) = &tail[0].i else { unreachable!() }; let (t, args, to) = (t.clone(), args.clone(), tail[0].to);
        let mut rest = Block { name: format!("{}+", f.blocks[b].name), lines: tail[1..].to_vec(), end: f.blocks[b].end.take(), row: f.blocks[b].row, ..Default::default() }; for (n, (t, r, _)) in g_.params.iter().enumerate() { let Some(a) = args.get(n) else { continue }; f.blocks[b].lines.push(Line { to: Some(r + r0), i: I::Copy(t.clone(), a.1.clone()), dbg: 0, field: 0, of: None, row: 0 }); } f.blocks[b].end = Some(End::Go(b0));
        let was = b as u32; for x in outs(&rest) { for p in &mut f.blocks[x as usize].phis { for q in &mut p.2 { if q.1 == was { q.1 = after; } } } }
        let mut rets = vec![]; let mut d = deep[b].clone(); d.push(g); for (n, x) in g_.blocks.iter().enumerate() { let mut x = x.clone(); x.name = format!("{}.{}", g_.name, x.name); let mut mv = |_: &Ty, o: &mut Op| if let Op::R(r) = o { *r += r0; };
            for p in &mut x.phis { p.0 += r0; for q in &mut p.2 { mv(&Ty::Void, &mut q.0); q.1 += b0; } } for l in &mut x.lines { if let Some(r) = &mut l.to { *r += r0; } l.i.each(&mut mv); } for y in &mut x.marks { mv(&Ty::Void, &mut y.1); }
            if let Some(e) = &mut x.end { e.each(&mut mv); match e { End::Go(a) => *a += b0, End::If(_, a, c) | End::Try(a, c) => { *a += b0; *c += b0; } End::Switch(_, _, d, l) => { *d += b0; for x in l { x.1 += b0; } } End::Jump(_, l) => for x in l { *x += b0; }, End::Ret(v) => { rets.push((v.as_ref().map(|x| x.1.clone()), b0 + n as u32)); *e = End::Go(after); } _ => {} } } f.blocks.push(x); deep.push(d.clone()); }
        if let Some(r) = to { rest.phis.push((r, t, rets.into_iter().filter_map(|(v, b)| Some((v?, b))).collect())); } let mut own = deep[b].clone(); std::mem::swap(&mut own, &mut deep[b]); f.blocks.push(rest); deep.push(own); deep[b] = deep.last().unwrap().clone(); b += 1; } f
}

/// What a function does with a place it is handed: how far from it it reads and writes, whether it goes on from there up or down, and
/// whether it keeps the place somewhere, so that what happens to it cannot be followed.
#[derive(Default, Clone, PartialEq, Debug)]
pub struct Use { pub at: BTreeSet<(i64, u32, bool)>, pub up: [bool; 2], pub down: [bool; 2], pub kept: bool }
impl Use { fn add(&mut self, o: &Use, by: Way) { match by { Way::By(d) => { self.at.extend(o.at.iter().map(|(p, n, w)| (p + d, *n, *w))); } w => for (_, _, wr) in &o.at { self.dir(w, *wr); } } for i in 0..2 { self.up[i] |= o.up[i]; self.down[i] |= o.down[i]; } self.kept |= o.kept; }
    fn dir(&mut self, w: Way, wr: bool) { match w { Way::Up => self.up[wr as usize] = true, Way::Down => self.down[wr as usize] = true, _ => { self.up[wr as usize] = true; self.down[wr as usize] = true; } } }
    fn hit(&mut self, w: Way, n: u32, wr: bool) { if let Way::By(d) = w { self.at.insert((d, n, wr)); } else { self.dir(w, wr); } } }
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Debug)]
enum Way { By(i64), Up, Down, Both }
fn on(a: Way, b: Way) -> Way { match (a, b) { (Way::By(x), Way::By(y)) => Way::By(x + y), (Way::By(0), w) | (w, Way::By(0)) => w, (Way::Up, Way::By(x)) | (Way::By(x), Way::Up) if x > 0 => Way::Up, (Way::Down, Way::By(x)) | (Way::By(x), Way::Down) if x < 0 => Way::Down, (Way::Up, Way::Up) => Way::Up, (Way::Down, Way::Down) => Way::Down, _ => Way::Both } }
pub struct Uses<'a> { m: &'a Module, had: HashMap<(usize, usize), Use> }
impl<'a> Uses<'a> {
    pub fn new(m: &'a Module) -> Self { Uses { m, had: HashMap::new() } }
    pub fn of(&mut self, name: &str, arg: usize) -> Use { self.m.of.get(name).copied().map_or(Use { kept: true, ..Default::default() }, |g| self.look(g, arg, 0)) }
    fn look(&mut self, g: usize, arg: usize, deep: usize) -> Use {
        if let Some(x) = self.had.get(&(g, arg)) { return x.clone(); } let f = &self.m.funs[g]; if f.blocks.is_empty() || deep > 16 || arg >= f.params.len() { return Use { kept: true, ..Default::default() }; } self.had.insert((g, arg), Use::default()); // calls itself: that adds nothing new at first, and it is looked at again below
        for _ in 0..6 { let new = self.once(g, arg, deep); let same = self.had[&(g, arg)] == new; self.had.insert((g, arg), new); if same { break; } } self.had[&(g, arg)].clone()
    }
    fn once(&mut self, g: usize, arg: usize, deep: usize) -> Use {
        let f = &self.m.funs[g]; let mut at: HashMap<u32, BTreeSet<Way>> = HashMap::from([(f.params[arg].1, BTreeSet::from([Way::By(0)]))]); let mut out = Use::default();
        // Too many places for one register: a loop that goes from one to the next.
        let few = |v: BTreeSet<Way>| -> BTreeSet<Way> { if v.len() <= 12 { return v; } let (mut up, mut down) = (false, false); for w in &v { match w { Way::By(x) => { up |= *x > 0; down |= *x < 0; } Way::Up => up = true, Way::Down => down = true, Way::Both => { up = true; down = true; } } } BTreeSet::from([Way::By(0), if up && down { Way::Both } else if down { Way::Down } else { Way::Up }]) };
        for _ in 0..60 { let mut more = false; for b in &f.blocks { let mut put = |at: &mut HashMap<u32, BTreeSet<Way>>, r: u32, v: BTreeSet<Way>| { if v.is_empty() { return; } let mut w = at.get(&r).cloned().unwrap_or_default(); w.extend(v); let w = few(w); if at.get(&r) != Some(&w) { at.insert(r, w); more = true; } };
            for (r, _, l) in &b.phis { let mut v = BTreeSet::new(); for (o, _) in l { if let Op::R(q) = o { if let Some(x) = at.get(q) { v.extend(x); } } } put(&mut at, *r, v); }
            for l in &b.lines { let has = |o: &Op| if let Op::R(r) = o { at.get(r).cloned() } else { None }; let mut gives = BTreeSet::new();
                match &l.i { I::Load(t, a) => for o in has(a).into_iter().flatten() { out.hit(o, t.size() as u32, false); }, I::Store(t, v, a) => { out.kept |= has(v).is_some(); for o in has(a).into_iter().flatten() { out.hit(o, t.size() as u32, true); } }
                    I::At(b, o, l) => { out.kept |= l.iter().any(|x| has(&x.2).is_some()); if let Some(x) = has(b) { gives = x.iter().map(|y| if l.is_empty() { on(*y, Way::By(*o)) } else { Way::Both }).collect(); } } I::Copy(_, a) | I::Cast(Cast::Bitcast, _, a, _) => gives = has(a).unwrap_or_default(),
                    I::Pick(_, _, a, b, _) => { gives = has(a).unwrap_or_default(); gives.extend(has(b).unwrap_or_default()); } I::Cmp(..) => {}
                    I::Call(_, g, l) => { let n = if let Op::K(k) = g { if let K::Sym(s) = &**k { s.clone() } else { String::new() } } else { String::new() }; for (k, (_, a, _)) in l.iter().enumerate() { if let Some(x) = has(a) { if n.starts_with("llvm.mem") { let size = if let Op::K(k) = &l[2].1 { if let K::Int(v) = &**k { Some(*v as u32) } else { None } } else { None }; for o in x { match size { Some(n) => out.hit(o, n, k == 0), None => out.hit(on(o, Way::Up), 0, k == 0) } } continue; } if n.starts_with("llvm.") { continue; } let u = match self.m.of.get(n.as_str()) { Some(h) => self.look(*h, k, deep + 1), None => Use { kept: true, ..Default::default() } }; for o in &x { out.add(&u, *o); } } } }
                    i => { let mut bad = false; i.clone().each(&mut |_, o| bad |= has(o).is_some()); out.kept |= bad; } }
                if let Some(r) = l.to { put(&mut at, r, gives); } }
            if let Some(End::Ret(Some((_, Op::R(r))))) = &b.end { out.kept |= at.contains_key(r); } }
            if !more { return out; } } out.kept = true; out
    }
}

/// An instruction, the ordinary way: how the next one is found from what the code says, and what is read and written on the way there.
#[derive(Default, Debug)]
pub struct Plain { pub next: Vec<Vec<S>>, /** Written or read; whether that always happens; where; how much; what is written. Of a size that is not known: 0. */ pub does: Vec<(bool, bool, S, u32, Option<S>)>, /** The same where a loop goes from place to place: from where, and whether up (1), down (-1) or who knows (2). */ pub runs: Vec<(bool, S, i8)>, /** A function that is given such a place keeps it: that it only goes up from there is what real programs show, not something that was proven. */ pub kept: bool, pub elsewhere: usize, pub leaves: bool, pub odd: Vec<String> }
/// What all instructions together are like: which part of the state is the place in the code, and which parts follow from the code alone.
/// `codes`: places in the code, always as far from each other; `bases`: places in a running function that instructions move or leave alone.
pub struct Book { pub pc: usize, pub known: Vec<bool>, pub codes: Vec<bool>, pub bases: Vec<bool>, pub areas: Vec<Area>, pub kinds: BTreeMap<u32, Plain> }
/// Memory that instructions reach with numbers from the code: what it is found by, how far apart the things in it are, whether instructions write there.
#[derive(Clone, Debug)]
pub struct Area { pub by: Vec<(S, i64)>, pub step: i64, pub first: i64, pub written: bool, pub moves: bool }
impl<'a> Walk<'a> {
    /// Whether a value follows from the code and the place in it.
    pub fn told(&self, s: S, state: &[(u32, u32)], known: &[bool], codes: &[bool]) -> bool {
        match &self.y.n[s as usize].0 { N::K(_) => true, N::Was(r) => state.iter().position(|x| x.0 == *r).is_some_and(|i| known[i]), N::In(a, _) => { let (_, l) = self.y.sum(*a); let me = |s: S| matches!(&self.y.n[s as usize].0, N::Was(r) if state.iter().zip(codes).any(|(x, c)| *c && x.0 == *r)); l.iter().filter(|x| me(x.0) && x.1 == 1).count() == 1 && l.iter().all(|x| self.told(x.0, state, known, codes)) }
            N::Pick(_, a, b) => self.told(*a, state, known, codes) && self.told(*b, state, known, codes), n @ (N::Sum(..) | N::Bits(_) | N::Cast(..) | N::Bin(..)) => parts(n).into_iter().all(|p| self.told(p, state, known, codes)), _ => false }
    }
    pub fn book(&mut self, h: &Heart, u: &mut Uses) -> Book {
        let l: Vec<(u32, Means)> = { let mut had: HashMap<u32, ()> = HashMap::new(); let _ = &mut had; h.kinds.iter().map(|(k, b)| (*k, self.kind(*k, *b))).collect() }; let n = h.state.len();
        // The place in the code is the part of the state that the next instruction is read by; of the rest, what follows from it in nearly every kind is known.
        let reads = |w: &Self, p: usize| l.iter().flat_map(|(_, m)| m.next.keys()).filter(|x| (0..n).any(|q| { let mut hit = false; w.each(x[q], &mut |s| if let N::In(a, _) = &w.y.n[s as usize].0 { hit |= *a == x[p]; }); hit })).count(); let first = |w: &Self, p: usize| w.f.blocks[h.block as usize].lines.iter().any(|l| matches!(&l.i, I::Load(_, Op::R(r)) if *r == h.state[p].0));
        let pc = (0..n).max_by_key(|p| reads(self, *p) + first(self, *p) as usize * 1_000_000).unwrap(); let me: Vec<S> = h.state.iter().map(|x| self.y.new(N::Was(x.0), x.1)).collect(); let all: Vec<Vec<S>> = l.iter().flat_map(|(_, m)| m.next.keys().cloned()).collect();
        // What is always as far from the place in the code is one, too.
        let mut codes = vec![false; n]; codes[pc] = true; for q in 0..n { if q != pc && h.state[q].1 == 64 { let mut c: HashMap<i64, usize> = HashMap::new(); for x in &all { let (a, b) = (self.y.sum(x[q]), self.y.sum(x[pc])); let d = self.y.add(a, b, -1, 64); if let Some(d) = self.y.num(d) { *c.entry(d as i64).or_default() += 1; } } codes[q] = c.values().max().is_some_and(|m| m * 10 > all.len() * 9); } }
        let mut known = vec![true; n]; loop { let was = known.clone(); for p in 0..n { if known[p] { let (mut yes, mut no) = (0, 0); for x in &all { if x[p] != me[p] && self.told(x[pc], &h.state, &was, &codes) { if self.told(x[p], &h.state, &was, &codes) { yes += 1 } else { no += 1 } } } if no * 20 > yes { known[p] = false; } } } if known == was { break; } }
        let all: Vec<Vec<S>> = all.into_iter().filter(|x| self.told(x[pc], &h.state, &known, &codes)).collect();
        let bases: Vec<bool> = (0..n).map(|q| !codes[q] && h.state[q].1 == 64 && { let has = all.iter().filter(|x| { let mut hit = false; self.each(x[q], &mut |s| hit |= s == me[q]); hit }).count(); has * 2 > all.len() }).collect();
        let mut kinds = BTreeMap::new(); for (k, m) in l {
            let mut o = Plain { leaves: m.leaves, odd: m.odd.clone(), ..Default::default() }; let mut good: BTreeSet<u32> = BTreeSet::new(); for (x, by) in &m.next { if self.told(x[pc], &h.state, &known, &codes) { o.next.push(x.clone()); good.extend(by); } else { o.elsewhere += 1; } }
            // Only what can still lead to the next instruction the ordinary way.
            let mut back: BTreeMap<u32, Vec<u32>> = BTreeMap::new(); for (a, l) in &m.ways { for b in l { back.entry(*b).or_default().push(*a); } } let reach = |without: Option<u32>| { let mut s: BTreeSet<u32> = good.iter().copied().filter(|b| Some(*b) != without).collect(); let mut q: Vec<u32> = s.iter().copied().collect(); while let Some(b) = q.pop() { for a in back.get(&b).into_iter().flatten() { if Some(*a) != without && *a != u32::MAX && s.insert(*a) { q.push(*a); } } } s };
            let on = reach(None); let start = h.kinds.iter().find(|x| x.0 == k).unwrap().1; let mut must: HashMap<u32, bool> = HashMap::new(); let mut had = HashSet::new();
            for (d, a, at) in &m.does { if !on.contains(&at.0) { continue; } let sure = *must.entry(at.0).or_insert_with(|| at.0 == start || !reach(Some(at.0)).contains(&start)); let l = match d { Do::Read(n) => vec![(false, sure, *a, *n, None)], Do::Write(n, v) => vec![(true, sure, *a, *n, Some(*v))],
                Do::Give(f, i) => { if !self.place(*a) { continue; } let x = u.of(f, *i as usize); for w in [false, true] { for (d, yes) in [(1i8, x.up[w as usize] || x.kept), (-1, x.down[w as usize])] { if yes && !self.loops(*a) && !o.runs.contains(&(w, *a, d)) { o.runs.push((w, *a, d)); } } } o.kept |= x.kept; x.at.into_iter().map(|(p, n, w)| { let x = self.y.sum(*a); (w, false, self.y.add(x, (p, vec![]), 1, 64), n, None) }).collect() } }; for x in l { if !had.insert(x) { continue; } if self.loops(x.2) { let mut l = vec![]; self.runs(x.2, &m.alts, 0, &mut vec![], &mut l); for (a, d) in l { if d == 0 { o.does.push((x.0, false, a, x.3, None)); } else if !o.runs.contains(&(x.0, a, d)) { o.runs.push((x.0, a, d)); } } } else { o.does.push(x); } } }
            kinds.insert(k, o); }
        // Places that a number from the code picks out, by what else they are found by.
        let mut book = Book { pc, known, codes, bases, areas: vec![], kinds }; let mut found: BTreeMap<Vec<(S, i64)>, (i64, i64, bool, bool)> = BTreeMap::new();
        for o in book.kinds.values() { for (wr, a) in o.does.iter().map(|x| (&x.0, &x.2)).chain(o.runs.iter().map(|x| (&x.0, &x.1))) { let (by, own, c) = self.split(*a, h, &book); if by.is_empty() || by.iter().any(|x| matches!(self.y.n[x.0 as usize].0, N::In(_, w) if w != 0)) { continue; } let step = own.iter().fold(0i64, |g, x| gcd(g, x.1.abs())); let moves = by.len() == 1 && (0..n).any(|q| book.bases[q] && by[0].0 == me[q] && all.iter().any(|x| x[q] != me[q] && { let (a, b) = (self.y.sum(x[q]), self.y.sum(me[q])); let d = self.y.add(a, b, -1, 64); self.y.num(d).is_some() })); if step == 0 && !moves { continue; } let e = found.entry(by).or_insert((0, i64::MAX, false, moves)); e.0 = gcd(e.0, step); if step != 0 { e.1 = e.1.min(c); } e.2 |= wr; } }
        book.areas = found.into_iter().map(|(by, x)| Area { by, step: x.0, first: if x.1 == i64::MAX { 0 } else { x.1 }, written: x.2, moves: x.3 }).collect(); book
    }
    /// A place, as what it is found by, what the code adds to that, and a number.
    pub fn split(&self, a: S, h: &Heart, b: &Book) -> (Vec<(S, i64)>, Vec<(S, i64)>, i64) { let num: Vec<bool> = (0..h.state.len()).map(|i| b.known[i] && !b.bases[i]).collect(); let (c, l) = self.y.sum(a); let (own, by) = l.into_iter().partition(|x| self.told(x.0, &h.state, &num, &b.codes)); (by, own, c) }
    /// What a value was, given what was in the registers when the instruction began. Every possible one, if it depends on something else.
    pub fn real(&self, s: S, reg: &dyn Fn(u32) -> Option<u64>, out: &mut Vec<u128>) -> bool {
        use crate::run::Real; let (n, w) = &self.y.n[s as usize]; let t = Ty::Int(*w); let one = |s: S| { let mut l = vec![]; (self.real(s, reg, &mut l) && l.len() == 1).then(|| l[0]) }; let m = M(*w);
        match n { N::K(v) => out.push(*v), N::Was(r) if *r < 1_000_000 => { let Some(v) = reg(*r) else { return false }; out.push(v as u128 & m); } N::In(a, _) => { let mut l = vec![]; if !self.real(*a, reg, &mut l) { return false; } for a in l { let Some(v) = crate::run::peek(a as u64) else { return false }; out.push(v as u128 & m); } }
            N::Sum(c, l) => { let mut v = vec![*c as u64]; for (x, k) in l { let mut y = vec![]; if !self.real(*x, reg, &mut y) || v.len() * y.len() > 64 { return false; } v = v.iter().flat_map(|a| y.iter().map(move |b| a.wrapping_add((*b as u64).wrapping_mul(*k as u64)))).collect(); } out.extend(v.into_iter().map(|v| v as u128 & m)); }
            N::Bits(l) => { let mut had: Vec<(S, Vec<u128>)> = vec![]; for x in parts(n) { if had.iter().any(|h| h.0 == x) { continue; } let mut v = vec![]; if !self.real(x, reg, &mut v) { return false; } had.push((x, v)); } let n = had.iter().map(|h| h.1.len()).max().unwrap_or(1); if had.iter().filter(|h| h.1.len() > 1).count() > 1 { return false; } for i in 0..n { out.push(l.iter().enumerate().fold(0u128, |v, (k, b)| v | match b { Bit::Zero => 0, Bit::One => 1, Bit::Of(s, j) => { let h = &had.iter().find(|h| h.0 == *s).unwrap().1; h[i.min(h.len() - 1)] >> j & 1 } } << k)); } }
            N::Pick(c, a, b) => { let _ = c; if !self.real(*a, reg, out) || !self.real(*b, reg, out) { return false; } } N::Bin(o, a, b) => { let (Some(a), Some(b)) = (one(*a), one(*b)) else { return false }; if matches!(o, Bin::UDiv | Bin::SDiv | Bin::URem | Bin::SRem) && b == 0 { return false; } out.push(Real.bin(*o, &t, &a, &b)); }
            N::Cast(o, a) if matches!(o, Cast::ZExt | Cast::SExt | Cast::Trunc) => { let Some(v) = one(*a) else { return false }; out.push(Real.cast(*o, &Ty::Int(self.y.w(*a)), &v, &t)); } _ => return false }
        out.sort(); out.dedup(); out.len() <= 64
    }
    fn loops(&self, a: S) -> bool { let mut hit = false; self.find(a, &mut |_| hit = true); hit }
    /// Where a place that depends on the way can be: single places, or from one on in some direction.
    fn runs(&mut self, a: S, alts: &HashMap<u32, Vec<S>>, dir: i8, seen: &mut Vec<u32>, out: &mut Vec<(S, i8)>) {
        let both = |a: i8, b: i8| if a == 0 || a == b { b } else if b == 0 { a } else { 2 }; if !self.loops(a) { if !out.contains(&(a, dir)) { out.push((a, dir)); } return; } let (c, l) = self.y.sum(a);
        let Some(i) = l.iter().position(|x| matches!(self.y.n[x.0 as usize].0, N::Way(_))) else { /* inside of something else: one after the other, if it is not a loop */ let mut r = None; self.find(a, &mut |w| r = Some(w)); let r = r.unwrap(); let l = alts.get(&r).cloned().unwrap_or_default(); let looped = l.iter().any(|v| { let mut hit = false; self.find(*v, &mut |w| hit |= w == r); hit }); if !looped && !l.is_empty() && l.len() < 9 && !seen.contains(&r) && seen.len() < 12 && out.len() < 40 { seen.push(r); let me = self.y.n.iter().position(|n| n.0 == N::Way(r)).unwrap() as S; for v in l { let b = self.put(a, &HashMap::from([(me, v)]), &mut HashMap::new()); self.runs(b, alts, dir, seen, out); } seen.pop(); return; } let (c, l) = self.y.sum(a); let rest: Vec<(S, i64)> = l.into_iter().filter(|x| !self.loops(x.0)).collect(); let z = self.y.k(64, 0); let z = self.y.sum(z); let a = self.y.add(z, (c, rest), 1, 64); if !out.contains(&(a, 2)) { out.push((a, 2)); } return };
        let (w, k) = l[i]; let N::Way(r) = self.y.n[w as usize].0 else { unreachable!() }; let mut rest = l.clone(); rest.remove(i); if seen.contains(&r) || seen.len() > 12 || out.len() > 40 { let z = self.y.k(64, 0); let z = self.y.sum(z); let rest = rest.into_iter().filter(|x| !self.loops(x.0)).collect(); let a = self.y.add(z, (c, rest), 1, 64); out.push((a, 2)); return; } seen.push(r);
        let l: Vec<S> = alts.get(&r).cloned().unwrap_or_default(); let mut d = dir; let mut from = vec![]; for v in &l { let (step, x) = self.y.sum(*v); let own = x.iter().any(|y| y.0 == w && y.1 == 1); if own && x.len() == 1 { if step != 0 { d = both(d, if step.signum() * k.signum() > 0 { 1 } else { -1 }); } } else if own { d = 2; } else { from.push(*v); } }
        for v in from { let x = self.y.sum(v); let a = self.y.add((c, rest.clone()), x, k, 64); self.runs(a, alts, d, seen, out); } seen.pop();
    }
    /// Whether a value is a place that is found from a register with a number known from the code: a slot, not a thing that a slot holds.
    fn place(&self, s: S) -> bool { let (_, l) = self.y.sum(s); l.iter().any(|x| x.1 == 1 && matches!(self.y.n[x.0 as usize].0, N::Was(_) | N::Way(_))) }
    fn each(&self, s: S, f: &mut dyn FnMut(S)) { f(s); for p in parts(&self.y.n[s as usize].0) { self.each(p, f); } }
}
pub fn show_book(m: &Module) -> Result<(), String> {
    let l = hearts(m); let h = l.first().ok_or("no heart")?; let f = flat(m, h.fun, 40); let mut w = Walk::new(m, &f, h); let b = w.book(h, &mut Uses::new(m)); let st: Vec<String> = h.state.iter().map(|s| { let v = w.y.new(N::Was(s.0), s.1); w.say(v) }).collect();
    let some = |l: &[bool]| st.iter().zip(l).filter(|x| *x.1).map(|x| x.0.as_str()).collect::<Vec<_>>().join(" "); println!("state {st:?}, code at {} ({}), follow from it: {}, places in a call: {}", st[b.pc], some(&b.codes), some(&b.known), some(&b.bases)); for a in &b.areas { println!("area {}: {} apart from {}{}{}", a.by.iter().map(|(s, k)| if *k == 1 { w.say(*s) } else { format!("{k}*{}", w.say(*s)) }).collect::<Vec<_>>().join("+"), a.step, a.first, if a.written { ", written" } else { "" }, if a.moves { ", moves" } else { "" }); } for (k, o) in &b.kinds { println!("--- [{k}] {} ways{}{}{}", o.next.len(), if o.elsewhere > 0 { format!(", {} elsewhere", o.elsewhere) } else { String::new() }, if o.leaves { ", can leave" } else { "" }, if o.odd.is_empty() { String::new() } else { format!(", odd {:?}", o.odd) });
        for (wr, sure, a, n, v) in &o.does { let s = format!("  {}{} {n} at {}{}", if *sure { "" } else { "may " }, if *wr { "write" } else { "read" }, w.say(*a), v.map_or(String::new(), |v| format!(" := {}", w.say(v)))); println!("{}", s.chars().take(240).collect::<String>()); } for (wr, a, d) in &o.runs { println!("  may {} from {} {}", if *wr { "write" } else { "read" }, w.say(*a), match d { 1 => "up", -1 => "down", _ => "anywhere" }); } for n in &o.next { println!("  then {}", n.iter().map(|s| w.say(*s).chars().take(160).collect::<String>()).collect::<Vec<_>>().join(" ; ")); } } Ok(())
}

/// Holds what was worked out against what happens when a real program runs: for each instruction, whether it went on where it can, and
/// touched only what it can.
pub fn check(m: &Module, args: &[&str]) -> Result<(), String> {
    use std::cell::RefCell; let l = hearts(m); let h = l.into_iter().next().ok_or("no heart")?; let f: &'static Fun = Box::leak(Box::new(flat(m, h.fun, 40))); let m2: &'static Module = Box::leak(Box::new(m.clone())); let mut w = Walk::new(m2, f, &h); let b = w.book(&h, &mut Uses::new(m)); let at = (h.fun, h.block as usize);
    let table: HashMap<u32, u32> = h.kinds.iter().copied().collect(); let _ = table; let target: HashMap<u32, Vec<u32>> = HashMap::new(); let _ = target;
    #[derive(Default)] struct Seen { last: HashMap<u64, (u32, Vec<Option<Vec<Vec<u128>>>>, Vec<(u64, u32)>, Vec<(u64, u64)>, Vec<u64>, Vec<u64>)>, good: HashMap<u32, usize>, other: HashMap<u32, usize>, bad: BTreeMap<u32, (usize, String)>, stray: BTreeMap<u32, (usize, String)>, /** How far the slots go that a call was seen to use on its own. */ far: HashMap<u64, u64>, all: usize, now: u64 }
    let seen = Rc::new(RefCell::new(Seen::default())); let s2 = seen.clone(); let d = f.blocks[h.block as usize].clone(); let Some(End::Jump(Op::R(v), _)) = &d.end else { return Err("?".into()) }; let v = *v; let areas: Vec<Area> = b.areas.iter().filter(|a| a.written).cloned().collect(); let all = b.kinds.len(); let which = |f: &dyn Fn(&Plain) -> bool| b.kinds.iter().filter(|x| f(x.1)).map(|x| *x.0).collect::<Vec<u32>>(); let (odd, kept) = (which(&|p| !p.odd.is_empty()), which(&|p| p.kept));
    let line = |r: u32| d.lines.iter().find(|l| l.to == Some(r)).map(|l| l.i.clone()); let pick = line(v).and_then(|i| if let I::Load(_, Op::R(a)) = i { line(a) } else { None }).and_then(|i| if let I::At(_, _, l) = i { Some(l.last().unwrap().2.clone()) } else { None }).unwrap(); let Op::R(pick) = pick else { return Err("?".into()) };
    let state = h.state.clone(); let mut x = crate::run::Machine::new(m.clone())?;
    x.watch = Some(crate::run::Watch { at, used: vec![], tell: Box::new(move |born, _, regs, used| {
        let s = &mut *s2.borrow_mut(); s.all += 1; let far = std::mem::take(&mut s.far); let get = |r: u32| match regs.get(r as usize) { Some(Val::S(v)) => *v as u64, _ => 0 }; let maybe = |r: u32| ((r as usize) < regs.len()).then(|| get(r)); let kind = get(pick) as u32; let same = s.now == born; s.now = born;
        if let Some((k, next, places, open, spots, tops_was)) = s.last.remove(&born) { let regs_before: HashMap<u32, u64> = b.areas.iter().filter(|a| a.moves).filter_map(|a| if let N::Was(r) = w.y.n[a.by[0].0 as usize].0 { Some(r) } else { None }).zip(tops_was).collect();
            let now: Vec<u128> = state.iter().map(|x| get(x.0) as u128 & M(x.1)).collect(); let tops: Vec<u64> = b.areas.iter().filter(|a| a.moves).filter_map(|a| if let N::Was(r) = w.y.n[a.by[0].0 as usize].0 { Some(get(r).max(regs_before.get(&r).copied().unwrap_or(0))) } else { None }).collect(); let hit = next.iter().any(|n| n.as_ref().is_some_and(|n| n.iter().zip(&now).enumerate().all(|(i, (l, v))| !b.known[i] || l.contains(v)))); let ordinary = b.kinds.get(&k).is_some_and(|x| x.elsewhere == 0);
            if hit { *s.good.entry(k).or_default() += 1; if same { for (p, n, wr) in used.iter() { if p.wrapping_sub(now[b.pc] as u64) >= 16 && spots.iter().any(|q| *p >= *q && *p < if tops.iter().any(|t| *t >= *q && *t < q + 65536) { tops.iter().filter(|t| **t >= *q && **t < q + 65536).max().copied().unwrap() } else { q + far.get(&born).copied().unwrap_or(0) }) && !places.iter().any(|(a, k)| *p >= *a && p + *n as u64 <= a + *k as u64) && !open.iter().any(|(a, _)| p >= a) { let e = s.stray.entry(k).or_default(); e.0 += 1; if e.0 == 1 { e.1 = format!("{} {n} at {:?}", if *wr { "writes" } else { "reads" }, spots.iter().map(|q| p.wrapping_sub(*q) as i64).collect::<Vec<_>>()); } } } } }
            else if !ordinary { *s.other.entry(k).or_default() += 1; } else { let e = s.bad.entry(k).or_default(); e.0 += 1; if e.0 == 1 { e.1 = format!("went to {now:x?}, could go to {next:x?}"); } } }
        s.far = far; let Some(o) = b.kinds.get(&kind) else { return }; let val = |s: S| { let mut l = vec![]; w.real(s, &maybe, &mut l).then_some(l) };
        let next = o.next.iter().map(|n| n.iter().enumerate().map(|(i, s)| if b.known[i] { val(*s) } else { Some(vec![]) }).collect::<Option<Vec<_>>>()).collect(); let (mut places, mut open) = (vec![], vec![]);
        for (_, a, d) in &o.runs { let (by, _, _) = w.split(*a, &h, &b); let l = if *d == 1 { val(*a) } else { by.iter().find(|x| x.1 == 1 && matches!(w.y.n[x.0 as usize].0, N::Was(_))).and_then(|x| val(x.0)).map(|l| l.into_iter().map(|a| a.saturating_sub(65536)).collect()) }; if let Some(l) = l { open.extend(l.iter().map(|a| (*a as u64, 0))); } }
        for (_, _, a, n, _) in &o.does { let l = val(*a); match l { Some(l) => places.extend(l.iter().map(|a| (*a as u64, *n))), None => {} } }
        let spots = areas.iter().filter(|a| !a.moves).filter_map(|a| a.by.iter().try_fold(0u64, |t, (s, k)| val(*s).filter(|l| l.len() == 1).map(|l| t.wrapping_add((l[0] as u64).wrapping_mul(*k as u64)))).map(|t| t.wrapping_add(a.first as u64))).collect(); let tops = b.areas.iter().filter(|a| a.moves).filter_map(|a| if let N::Was(r) = w.y.n[a.by[0].0 as usize].0 { Some(get(r)) } else { None }).collect(); let spots: Vec<u64> = spots; { let e = s.far.entry(born).or_default(); for (p, n) in &places { for q in &spots { if *p >= *q && *p < q + 65536 { *e = (*e).max(p + *n as u64 - q); } } } } s.last.insert(born, (kind, next, places, open, spots, tops)); if s.last.len() > 10_000 { s.last.clear(); }
    }) });
    let code = x.main(args); let s = seen.borrow(); let ran: Vec<u32> = s.good.keys().chain(s.other.keys()).chain(s.bad.keys()).copied().collect::<BTreeSet<u32>>().into_iter().collect(); eprintln!("midair {{\"all\":{all},\"odd\":{odd:?},\"kept\":{kept:?},\"ran\":{ran:?},\"instructions\":{},\"wrong\":{},\"stray\":{}}}", s.all, s.bad.values().map(|x| x.0).sum::<usize>(), s.stray.values().map(|x| x.0).sum::<usize>()); println!("ended with {code:?}; {} instructions of {} kinds; {} went on as they can, {} went into or out of a function", s.all, s.good.len().max(s.other.len()), s.good.values().sum::<usize>(), s.other.values().sum::<usize>());
    for (k, (n, t)) in &s.bad { println!("[{k}] {n} times wrong: {}", t.chars().take(700).collect::<String>()); } for (k, (n, t)) in &s.stray { println!("[{k}] {n} times a slot was used through a pointer that something else holds: {t}"); } if s.bad.is_empty() { Ok(()) } else { Err("not every instruction does what was worked out for it".into()) }
}
