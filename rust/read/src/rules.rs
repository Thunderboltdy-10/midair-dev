//! What each step of a program does. This is the only place that says it. The same rules are used twice: with real numbers
//! (run.rs), where whole programs can be compared with the real thing, and with unknowns (follow.rs), where something is
//! proven for every number at once.
use crate::ir::{Bin, Cast, Cmp, Ty, I};
use std::sync::Arc as Rc;

#[derive(Clone, Debug, PartialEq)]
pub enum Val<S> { S(S), A(Rc<Vec<Val<S>>>) }
impl<S: Clone> Val<S> { pub fn s(&self) -> S { match self { Val::S(s) => s.clone(), Val::A(l) => l[0].s() } } pub fn part(&self, i: usize) -> &Val<S> { match self { Val::A(l) => &l[i], v => v } } }

/// The few things a set of values has to be able to do. Everything else is put together from them.
pub trait Rules {
    type S: Clone;
    fn k(&mut self, bits: u32, v: u128) -> Self::S;
    fn bin(&mut self, o: Bin, t: &Ty, a: &Self::S, b: &Self::S) -> Self::S;
    fn cmp(&mut self, o: Cmp, t: &Ty, a: &Self::S, b: &Self::S) -> Self::S;
    fn cast(&mut self, o: Cast, t: &Ty, a: &Self::S, u: &Ty) -> Self::S;
    fn pick(&mut self, bits: u32, c: &Self::S, a: &Self::S, b: &Self::S) -> Self::S;
    /// A calculation on numbers with a point that machines have a name for: `floor`, `sqrt`, …
    fn math(&mut self, f: &str, t: &Ty, a: &[Self::S]) -> Option<Self::S>;
}
pub fn zero<R: Rules>(r: &mut R, t: &Ty) -> Val<R::S> { match t.parts() { Some(n) => Val::A(Rc::new((0..n).map(|i| zero(r, &t.part(i))).collect())), None => Val::S(r.k(t.bits(), 0)) } }
fn each<S: Clone>(t: &Ty, n: usize, mut f: impl FnMut(&Ty, usize) -> Val<S>) -> Val<S> { Val::A(Rc::new((0..n).map(|i| f(&t.part(i), i)).collect())) }
fn put<S: Clone>(v: &Val<S>, at: &[usize], x: Val<S>) -> Val<S> { match at { [] => x, [i, rest @ ..] => { let Val::A(l) = v else { return x }; let mut l = (**l).clone(); l[*i] = put(&l[*i], rest, x); Val::A(Rc::new(l)) } } }

/// Everything that only works something out from values and touches nothing. `None`: not that kind of step.
pub fn pure<R: Rules>(r: &mut R, i: &I, get: &dyn Fn(&crate::ir::Op) -> Val<R::S>) -> Option<Val<R::S>> {
    Some(match i {
        I::Bin(o, t, a, b) => { let (a, b) = (get(a), get(b)); match t.parts() { Some(n) => each(t, n, |u, i| Val::S(r.bin(*o, u, &a.part(i).s(), &b.part(i).s()))), None => Val::S(r.bin(*o, t, &a.s(), &b.s())) } }
        I::Neg(t, a) => { let a = get(a); let mut one = |t: &Ty, a: &R::S| { let n = Ty::Int(t.bits()); let m = r.k(t.bits(), 1u128 << (t.bits() - 1)); r.bin(Bin::Xor, &n, a, &m) }; match t.parts() { Some(n) => each(t, n, |u, i| Val::S(one(u, &a.part(i).s()))), None => Val::S(one(t, &a.s())) } }
        I::Cmp(o, t, a, b) => { let (a, b) = (get(a), get(b)); match t.parts() { Some(n) => each(t, n, |u, i| Val::S(r.cmp(*o, u, &a.part(i).s(), &b.part(i).s()))), None => Val::S(r.cmp(*o, t, &a.s(), &b.s())) } }
        I::Cast(o, t, a, u) => { let a = get(a); match (t.parts(), u.parts()) { (Some(n), Some(m)) if n == m => each(t, n, |x, i| Val::S(r.cast(*o, x, &a.part(i).s(), &u.part(i)))), (None, None) => Val::S(r.cast(*o, t, &a.s(), u)), _ => recut(r, t, &a, u) } }
        I::Pick(t, c, a, b, many) => { let (c, a, b) = (get(c), get(a), get(b)); if *many { each(t, t.parts().unwrap(), |u, i| Val::S(r.pick(u.bits(), &c.part(i).s(), &a.part(i).s(), &b.part(i).s()))) } else { pick(r, t, &c.s(), &a, &b) } }
        I::Copy(_, a) => get(a),
        I::At(b, off, l) => { let mut x = get(b).s(); for (size, bits, o) in l { let v = get(o).s(); let v = if *bits < 64 { r.cast(Cast::SExt, &Ty::Int(*bits), &v, &Ty::Int(64)) } else { v }; let v = if *size == 1 { v } else { let k = r.k(64, *size as u64 as u128); r.bin(Bin::Mul, &Ty::Int(64), &v, &k) }; x = r.bin(Bin::Add, &Ty::Int(64), &x, &v); } if *off != 0 { let k = r.k(64, *off as u64 as u128); x = r.bin(Bin::Add, &Ty::Int(64), &x, &k); } Val::S(x) }
        I::Take(_, a, l) => { let mut v = get(a); for i in l { v = v.part(*i).clone(); } v } I::Put(_, a, _, b, l) => put(&get(a), l, get(b)),
        I::TakeAt(t, a, u, i) => { let (a, i) = (get(a), get(i).s()); let e = t.part(0); let mut v = a.part(0).s(); for k in 1..t.parts().unwrap() { let n = r.k(u.bits(), k as u128); let c = r.cmp(Cmp::Eq, u, &i, &n); v = r.pick(e.bits(), &c, &a.part(k).s(), &v); } Val::S(v) }
        I::PutAt(t, a, v, u, i) => { let (a, v, i) = (get(a), get(v).s(), get(i).s()); each(t, t.parts().unwrap(), |e, k| { let n = r.k(u.bits(), k as u128); let c = r.cmp(Cmp::Eq, u, &i, &n); Val::S(r.pick(e.bits(), &c, &v, &a.part(k).s())) }) }
        I::Mix(t, a, b, m) => { let (a, b, n) = (get(a), get(b), t.parts().unwrap()); Val::A(Rc::new(m.iter().map(|i| if (*i as usize) < n { a.part(*i as usize).clone() } else { b.part(*i as usize - n).clone() }).collect())) }
        _ => return None,
    })
}
pub fn pick<R: Rules>(r: &mut R, t: &Ty, c: &R::S, a: &Val<R::S>, b: &Val<R::S>) -> Val<R::S> { match t.parts() { Some(n) => each(t, n, |u, i| pick(r, u, c, a.part(i), b.part(i))), None => Val::S(r.pick(t.bits(), c, &a.s(), &b.s())) } }
/// The same bits, cut into other pieces.
fn recut<R: Rules>(r: &mut R, t: &Ty, a: &Val<R::S>, u: &Ty) -> Val<R::S> {
    let all = (t.size() * 8) as u32; let w = Ty::Int(all); let mut x = r.k(all, 0);
    let n = t.parts().unwrap_or(1); for i in 0..n { let e = if t.parts().is_some() { t.part(i) } else { t.clone() }; let b = Ty::Int(e.bits()); let v = a.part(i).s(); let v = r.cast(Cast::ZExt, &b, &v, &w); let k = r.k(all, i as u128 * e.bits() as u128); let v = r.bin(Bin::Shl, &w, &v, &k); x = r.bin(Bin::Or, &w, &x, &v); }
    let mut one = |i: usize, e: &Ty| { let k = r.k(all, i as u128 * e.bits() as u128); let v = r.bin(Bin::LShr, &w, &x, &k); Val::S(r.cast(Cast::Trunc, &w, &v, &Ty::Int(e.bits()))) }; match u.parts() { Some(n) => each(u, n, |e, i| one(i, e)), None => one(0, u) }
}
/// What compilers call by a name of LLVM instead of writing it out. `None`: this one is not known, or it touches memory.
pub fn named<R: Rules>(r: &mut R, name: &str, t: &Ty, ts: &[Ty], a: &[Val<R::S>]) -> Option<Val<R::S>> {
    let mut it = name.strip_prefix("llvm.")?.split('.'); let mut f = it.next()?.to_string(); if matches!(f.as_str(), "uadd" | "usub" | "sadd" | "ssub" | "umul" | "smul" | "vector" | "sshl" | "ushl" | "is" | "expect" | "get") { f = format!("{f}.{}", it.next()?); if f == "vector.reduce" || f.ends_with(".with") { f = format!("{f}.{}", it.next()?); } }
    if let Some(o) = f.strip_prefix("vector.reduce.") { let u = ts[0].part(0); let mut x = a[0].part(0).s(); for i in 1..ts[0].parts()? { let y = a[0].part(i).s(); x = match crate::ir::bin(o) { Some(o) => r.bin(o, &u, &x, &y), None => r2(r, o, &u, &x, &y)? }; } return Some(Val::S(x)); }
    if f.ends_with(".with.overflow") { let (u, x, y) = (&ts[0], a[0].s(), a[1].s()); let n = u.bits(); let (o, c) = match &f[1..4] { "add" => (Bin::Add, f.starts_with('s')), "sub" => (Bin::Sub, f.starts_with('s')), _ => (Bin::Mul, f.starts_with('s')) }; let w = Ty::Int(if o == Bin::Mul { 2 * n } else { n + 1 }.max(n + 1)); let e = if c { Cast::SExt } else { Cast::ZExt }; let (p, q) = (r.cast(e, u, &x, &w), r.cast(e, u, &y, &w)); let v = r.bin(o, &w, &p, &q); let s = r.cast(Cast::Trunc, &w, &v, u); let back = r.cast(e, u, &s, &w); let over = r.cmp(Cmp::Ne, &w, &back, &v); return Some(Val::A(Rc::new(vec![Val::S(s), Val::S(over)]))); }
    if let Some(n) = t.parts() { if matches!(f.as_str(), "smax" | "smin" | "umax" | "umin" | "abs" | "ctpop" | "ctlz" | "cttz" | "bswap" | "fabs" | "floor" | "ceil" | "sqrt" | "fmuladd" | "fma" | "fshl" | "fshr" | "bitreverse" | "uadd.sat" | "usub.sat" | "trunc" | "rint" | "nearbyint" | "copysign" | "maxnum" | "minnum") { let u = t.part(0); let us: Vec<Ty> = ts.iter().map(|x| if x.parts().is_some() { x.part(0) } else { x.clone() }).collect(); return (0..n).map(|i| { let l: Vec<_> = a.iter().map(|v| v.part(i).clone()).collect(); named(r, &format!("llvm.{f}.x"), &u, &us, &l) }).collect::<Option<Vec<_>>>().map(|l| Val::A(Rc::new(l))); } }
    let x = a.first().map(|v| v.s()); let n = ts.first().map(|t| t.bits()).unwrap_or(0); let u = ts.first().cloned().unwrap_or(Ty::Void);
    Some(Val::S(match f.as_str() {
        "smax" | "smin" | "umax" | "umin" => r2(r, &f, &u, &x?, &a[1].s())?,
        "abs" => { let x = x?; let z = r.k(n, 0); let m = r.bin(Bin::Sub, &u, &z, &x); let c = r.cmp(Cmp::Slt, &u, &x, &z); r.pick(n, &c, &m, &x) }
        "ctpop" => { let x = x?; let mut s = r.k(n, 0); for i in 0..n { let b = bit(r, &u, &x, i); s = r.bin(Bin::Add, &u, &s, &b); } s }
        "ctlz" | "cttz" => { let x = x?; let mut s = r.k(n, n as u128); for i in 0..n { let at = if f == "ctlz" { i } else { n - 1 - i }; let b = bit(r, &u, &x, at); let z = r.k(n, 0); let c = r.cmp(Cmp::Ne, &u, &b, &z); let v = r.k(n, if f == "ctlz" { n - 1 - i } else { n - 1 - i } as u128); s = r.pick(n, &c, &v, &s); } s }
        "bswap" => { let x = x?; let mut s = r.k(n, 0); for i in 0..n / 8 { let k = r.k(n, (i * 8) as u128); let y = r.bin(Bin::LShr, &u, &x, &k); let m = r.k(n, 255); let y = r.bin(Bin::And, &u, &y, &m); let k = r.k(n, (n - 8 - i * 8) as u128); let y = r.bin(Bin::Shl, &u, &y, &k); s = r.bin(Bin::Or, &u, &s, &y); } s }
        "bitreverse" => { let x = x?; let mut s = r.k(n, 0); for i in 0..n { let b = bit(r, &u, &x, i); let k = r.k(n, (n - 1 - i) as u128); let y = r.bin(Bin::Shl, &u, &b, &k); s = r.bin(Bin::Or, &u, &s, &y); } s }
        "fshl" | "fshr" => { let w = Ty::Int(2 * n); let (h, l) = (r.cast(Cast::ZExt, &u, &x?, &w), r.cast(Cast::ZExt, &u, &a[1].s(), &w)); let k = r.k(2 * n, n as u128); let h = r.bin(Bin::Shl, &w, &h, &k); let v = r.bin(Bin::Or, &w, &h, &l); let m = r.k(n, n as u128); let c = r.bin(Bin::URem, &u, &a[2].s(), &m); let c = r.cast(Cast::ZExt, &u, &c, &w); if f == "fshl" { let v = r.bin(Bin::Shl, &w, &v, &c); let v = r.bin(Bin::LShr, &w, &v, &k); r.cast(Cast::Trunc, &w, &v, &u) } else { let v = r.bin(Bin::LShr, &w, &v, &c); r.cast(Cast::Trunc, &w, &v, &u) } }
        "uadd.sat" => { let (x, y) = (x?, a[1].s()); let s = r.bin(Bin::Add, &u, &x, &y); let c = r.cmp(Cmp::Ult, &u, &s, &x); let m = r.k(n, if n == 128 { u128::MAX } else { (1 << n) - 1 }); r.pick(n, &c, &m, &s) }
        "usub.sat" => { let (x, y) = (x?, a[1].s()); let s = r.bin(Bin::Sub, &u, &x, &y); let c = r.cmp(Cmp::Ult, &u, &x, &y); let z = r.k(n, 0); r.pick(n, &c, &z, &s) }
        "expect" | "expect.with" | "ssa" | "launder" | "strip" | "ptrmask" if f != "ptrmask" => x?, "threadlocal" => x?, "is.constant" => r.k(1, 0), "get.rounding" => r.k(t.bits(), 1), // to the nearest: what every program starts with
        "objectsize" => r.k(t.bits(), u64::MAX as u128),
        "fmuladd" => { let v = r.bin(Bin::FMul, &u, &x?, &a[1].s()); r.bin(Bin::FAdd, &u, &v, &a[2].s()) } // LLVM leaves it open whether this rounds once or twice; so do compilers for x86-64 without FMA: twice
        "fabs" => { let i = Ty::Int(n); let m = r.k(n, (1u128 << (n - 1)) - 1); r.bin(Bin::And, &i, &x?, &m) }
        "copysign" => { let i = Ty::Int(n); let s = r.k(n, 1u128 << (n - 1)); let m = r.k(n, (1u128 << (n - 1)) - 1); let p = r.bin(Bin::And, &i, &x?, &m); let q = r.bin(Bin::And, &i, &a[1].s(), &s); r.bin(Bin::Or, &i, &p, &q) }
        // Whatever is given a place in memory may read or write there.
        _ if ts.contains(&Ty::Ptr) || *t == Ty::Void => return None,
        _ => { let l: Vec<R::S> = a.iter().map(|v| v.s()).collect(); r.math(&f, &u, &l)? }
    }))
}
fn r2<R: Rules>(r: &mut R, f: &str, u: &Ty, x: &R::S, y: &R::S) -> Option<R::S> { let c = match f { "smax" => Cmp::Sgt, "smin" => Cmp::Slt, "umax" => Cmp::Ugt, "umin" => Cmp::Ult, _ => return None }; let c = r.cmp(c, u, x, y); Some(r.pick(u.bits(), &c, x, y)) }
fn bit<R: Rules>(r: &mut R, u: &Ty, x: &R::S, i: u32) -> R::S { let k = r.k(u.bits(), i as u128); let y = r.bin(Bin::LShr, u, x, &k); let o = r.k(u.bits(), 1); r.bin(Bin::And, u, &y, &o) }
