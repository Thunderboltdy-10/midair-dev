//! Writes down every function of an interpreter for `proofs/Map.lean`: its steps, what the map says about them, and the notes that say why
//! that is right. Only the steps have to be written down faithfully, and that is one rule per kind of step (`step`). The map and the notes
//! are worked out in any way that is quick: if anything in them is wrong, the check says no.
use crate::ir::*;
use std::collections::{HashMap, HashSet};
use std::fmt::Write;
use std::sync::Arc as Rc;

/// Everything that has a name gets a number. Different names never get the same one.
#[derive(Default)]
pub struct Names { of: HashMap<String, u32>, pub list: Vec<String> }
impl Names { fn get(&mut self, s: String) -> u32 { if let Some(n) = self.of.get(&s) { return *n; } let n = self.list.len() as u32; self.list.push(s.clone()); self.of.insert(s, n); n } }

#[derive(Clone, Debug)]
enum S { Work(u32, u32, Vec<u32>), Load(u32, u32, u32), Look(u32, u32, u32), Store(u32, u32, u32), Call(Option<u32>, u32, Vec<u32>) }
type Phis = Vec<(u32, Vec<(u32, u32)>)>;
struct B { phis: Phis, steps: Vec<S>, by: Vec<u32>, outs: Vec<u32> }
struct Prog { blocks: Vec<B>, last: Phis, /** What nothing in here changes: what it was given, constants, its own room. */ fixed: Vec<u32> }

impl Prog { fn renamed(&self, to: &[u32]) -> Prog { let z = |n: &u32| to[*n as usize]; Prog { last: self.last.clone(), fixed: self.fixed.clone(), blocks: self.blocks.iter().map(|b| B { phis: b.phis.clone(), by: b.by.clone(), outs: b.outs.clone(), steps: b.steps.iter().map(|s| match s { S::Work(t, o, a) => S::Work(*t, z(o), a.clone()), S::Load(t, n, a) => S::Load(*t, z(n), *a), S::Look(t, n, a) => S::Look(*t, z(n), *a), S::Store(n, v, a) => S::Store(z(n), *v, *a), S::Call(t, f, a) => S::Call(*t, z(f), a.clone()) }).collect() }).collect() } } }

/// The functions of which the compiler itself says that they only calculate.
pub fn pure(text: &str) -> HashSet<String> {
    let sets: HashSet<&str> = text.lines().filter_map(|l| l.strip_prefix("attributes #")).filter(|l| l.contains("memory(none)") && l.contains("willreturn") && l.contains("nounwind")).filter_map(|l| l.split(' ').next()).collect();
    text.lines().filter(|l| l.starts_with("declare ") && l.rsplit('#').next().is_some_and(|x| sets.contains(x.trim()))).filter_map(|l| { let r = &l[l.find('@')? + 1..]; Some(r[..r.find('(')?].trim_matches('"').to_string()) }).collect()
}

struct Make<'a> { names: &'a mut Names, pure: &'a HashSet<String>, regs: u32, consts: HashMap<String, u32>, fixed: Vec<u32> }
impl Make<'_> {
    fn op(&mut self, t: &Ty, o: &Op) -> Result<u32, String> { let s = match o { Op::R(r) => return Ok(*r), Op::K(k) => format!("{t:?} {k:?}"), Op::C(_) => return Err("a constant without its text".into()) }; if let Some(r) = self.consts.get(&s) { return Ok(*r); } let r = self.regs; self.regs += 1; self.names.get(s.clone()); self.consts.insert(s, r); self.fixed.push(r); Ok(r) }
    fn ops(&mut self, i: &I) -> Result<Vec<u32>, String> { let mut l = vec![]; i.clone().each(&mut |t, o| l.push((t.clone(), o.clone()))); l.iter().map(|(t, o)| self.op(t, o)).collect() }
    /// One step, as it is.
    fn step(&mut self, l: &Line, first: bool, out: &mut Vec<S>) -> Result<(), String> {
        let a = self.ops(&l.i)?; let n = &mut *self.names; let to = l.to; let mut work = |n: &mut Names, s: String, a: Vec<u32>| { if let Some(to) = to { out.push(S::Work(to, n.get(s), a)); } };
        match &l.i {
            I::Bin(o, t, ..) => work(n, format!("{o:?} {t:?}"), a), I::Neg(t, _) => work(n, format!("neg {t:?}"), a), I::Cmp(c, t, ..) => work(n, format!("is {c:?} {t:?}"), a), I::Cast(c, t, _, u) => work(n, format!("{c:?} {t:?} {u:?}"), a), I::Pick(t, _, _, _, m) => work(n, format!("pick {t:?} {m}"), a), I::Copy(t, _) => work(n, format!("same {t:?}"), a),
            I::At(_, d, v) => work(n, format!("at {d} {:?}", v.iter().map(|x| (x.0, x.1)).collect::<Vec<_>>()), a), I::Take(t, _, p) => work(n, format!("take {t:?} {p:?}"), a), I::Put(t, _, u, _, p) => work(n, format!("put {t:?} {u:?} {p:?}"), a), I::TakeAt(t, ..) => work(n, format!("take at {t:?}"), a), I::PutAt(t, ..) => work(n, format!("put at {t:?}"), a), I::Mix(t, _, _, m) => work(n, format!("mix {t:?} {m:?}"), a),
            I::Load(t, _) => { let k = n.get(format!("{t:?}")); let to = to.ok_or("a read for nothing")?; out.push(if l.loose { S::Look(to, k, a[0]) } else { S::Load(to, k, a[0]) }); }
            I::Store(t, ..) => { let k = n.get(format!("{t:?}")); out.push(S::Store(k, a[0], a[1])); }
            I::Room(s, al, t, c) => { let Some(to) = to else { return Ok(()) }; if first && matches!(c, Op::K(_)) { self.fixed.push(to); } else { out.push(S::Call(Some(to), n.get(format!("room {s} {al} {t:?}")), a)); } }
            I::Rmw(o, t, ..) => out.push(S::Call(to, n.get(format!("at once {o} {t:?}")), a)), I::Swap(t, ..) => out.push(S::Call(to, n.get(format!("at once swap {t:?}")), a)),
            I::Call(t, f, l) => { let by: Vec<String> = l.iter().enumerate().filter_map(|(i, x)| Some(format!(" {i} by value {:?}", x.2.as_ref()?))).collect(); let by = by.concat(); match f { Op::K(k) if matches!(&**k, K::Sym(_)) => { let K::Sym(s) = &**k else { unreachable!() }; let a = a[1..].to_vec(); if self.pure.contains(s) && by.is_empty() && *t != Ty::Void { work(n, format!("call {s}"), a) } else { out.push(S::Call(to, n.get(format!("call {s}{by}")), a)) } } _ => out.push(S::Call(to, n.get(format!("call what it is given{by}")), a)) } }
            I::Nothing => if l.loose { out.push(S::Call(to, n.get("wait for others".into()), a)) } else if to.is_some() { return Err("nothing gives something".into()) },
            // What is written for the processor itself: it can do anything that a call can.
            I::Unknown(s, _) if s.starts_with("asm ") => out.push(S::Call(to, n.get(s.clone()), a)),
            I::Unknown(s, _) => return Err(format!("no rule for {s}")),
        } Ok(())
    }
}
fn prog(f: &Fun, names: &mut Names, pure: &HashSet<String>) -> Result<(Prog, u32), String> {
    let mut m = Make { names, pure, regs: f.regs, consts: HashMap::new(), fixed: f.params.iter().map(|p| p.1).collect() }; let n = f.blocks.len() as u32; let mut last = vec![]; let mut blocks = vec![];
    for (bi, b) in f.blocks.iter().enumerate() {
        let mut phis = vec![]; for (r, t, l) in &b.phis { let mut x = vec![]; for (o, from) in l { x.push((*from, m.op(t, o)?)); } phis.push((*r, x)); }
        let mut steps = vec![]; for l in &b.lines { m.step(l, bi == 0, &mut steps)?; } let mut e = b.end.clone().ok_or("a block without an end")?; let mut used = vec![]; e.each(&mut |t, o| used.push((t.clone(), o.clone()))); let mut by = vec![]; if !matches!(e, End::Ret(_)) { for (t, o) in &used { by.push(m.op(t, o)?); } }
        // Words for the processor can choose the way themselves. Then that is what they give.
        let outs = match &e { End::Go(a) => vec![*a], End::If(_, a, c) | End::Try(a, c) => vec![*a, *c], End::Switch(_, _, d, l) => { let mut v: Vec<u32> = std::iter::once(*d).chain(l.iter().map(|x| x.1)).collect(); v.sort(); v.dedup(); v } End::Jump(_, l) => l.clone(), End::Any(l) => { let Some(S::Call(to, ..)) = steps.last_mut() else { return Err("a jump out of nothing".into()) }; by = vec![*to.get_or_insert_with(|| { m.regs += 1; m.regs - 1 })]; let mut l = l.clone(); l.sort(); l.dedup(); l } End::Ret(v) => { if let Some((t, o)) = v { last.push((bi as u32, m.op(t, o)?)); } vec![n] } End::Never => vec![], End::Unknown(s) => return Err(format!("no rule for {s}")) };
        blocks.push(B { phis, steps, by, outs });
    }
    let last = if last.is_empty() { vec![] } else { vec![(m.regs, last)] }; let regs = m.regs + 1; let fixed = m.fixed; Ok((Prog { blocks, last, fixed }, regs))
}

#[derive(Clone, PartialEq, Eq, Hash, Debug)]
enum Node { Reg(u32), Work(u32, Vec<u32>), Mem(u32, u32) }
#[derive(PartialEq, Eq, Hash, Clone)]
enum Claim { Read(u32, u32, u32), Write(u32, u32, u32), Call(Option<u32>, u32, Vec<u32>) }
/// Every value there is, said once, and the registers that each of them depends on.
#[derive(Default)]
struct Table { of: crate::Map<Node, u32>, list: Vec<Node>, on: Vec<Rc<Vec<u32>>>, own: crate::Map<u32, u32>, fixed: crate::Set<u32> }
type Env = crate::Map<u32, u32>;
impl Table {
    fn get(&mut self, n: Node) -> u32 {
        if let Some(i) = self.of.get(&n) { return *i; } let i = self.list.len() as u32;
        let on = match &n { Node::Reg(r) => { self.own.insert(*r, i); Rc::new(if self.fixed.contains(r) { vec![] } else { vec![*r] }) } Node::Mem(_, a) => self.on[*a as usize].clone(), Node::Work(_, l) => { let mut x: Vec<u32> = l.iter().flat_map(|a| self.on[*a as usize].iter().copied()).collect(); x.sort(); x.dedup(); match l.iter().find(|a| self.on[**a as usize].len() == x.len()) { Some(a) => self.on[*a as usize].clone(), None => Rc::new(x) } } };
        self.list.push(n.clone()); self.on.push(on); self.of.insert(n, i); i
    }
    /// What is known about a register, or else its own name.
    fn look(&mut self, e: &Env, r: u32) -> u32 { match e.get(&r) { Some(i) => *i, None => self.get(Node::Reg(r)) } }
    fn needs(&self, i: u32, r: u32) -> bool { self.on[i as usize].binary_search(&r).is_ok() }
}
fn uses(s: &S) -> Vec<u32> { match s { S::Work(_, _, a) | S::Call(_, _, a) => a.clone(), S::Load(_, _, a) | S::Look(_, _, a) => vec![*a], S::Store(_, v, a) => vec![*v, *a] } }
fn gives(s: &S) -> Option<u32> { match s { S::Work(t, ..) | S::Load(t, ..) | S::Look(t, ..) => Some(*t), S::Call(t, ..) => *t, _ => None } }

/// What is known after a block, if this is known before it. `see` gets every step with what goes in and what it gives.
fn through(b: &B, e: &mut Env, clean: &mut bool, t: &mut Table, see: &mut dyn FnMut(&S, &[u32], Option<u32>)) {
    for s in &b.steps { let a: Vec<u32> = uses(s).into_iter().map(|r| t.look(e, r)).collect(); let mut g = match s { S::Work(_, o, _) => Some(t.get(Node::Work(*o, a.clone()))), S::Load(_, n, _) if *clean => Some(t.get(Node::Mem(*n, a[0]))), _ => None };
        if let Some(r) = gives(s) { if g.is_some_and(|i| t.needs(i, r)) { g = None; } if t.own.contains_key(&r) { e.retain(|_, i| !t.needs(*i, r)); } match g { Some(i) => { e.insert(r, i); } None => { e.remove(&r); } } }
        see(s, &a, g); if matches!(s, S::Store(..) | S::Call(..)) { *clean = false; } }
}
#[derive(Default, Debug)]
pub struct Count { pub funs: usize, pub steps: usize, pub claims: usize, pub names: usize, pub left: Vec<String> }

fn one(id: u32, p: &Prog, regs: u32, c: &mut Count, out: &mut String) {
    let n = p.blocks.len(); let mut t = Table { fixed: p.fixed.iter().copied().collect(), ..Default::default() };
    let mut from = vec![vec![]; n]; for (i, b) in p.blocks.iter().enumerate() { for o in &b.outs { if (*o as usize) < n { from[*o as usize].push(i); } } }
    // What is still needed when a block begins.
    let words = regs as usize / 64 + 1; let mut need = vec![vec![0u64; words]; n]; let on = |v: &mut Vec<u64>, r: u32| v[r as usize / 64] |= 1 << (r % 64); let off = |v: &mut Vec<u64>, r: u32| v[r as usize / 64] &= !(1 << (r % 64));
    let mut todo: Vec<usize> = (0..n).collect(); let mut waits = vec![true; n]; while let Some(i) = todo.pop() { waits[i] = false; let b = &p.blocks[i]; let mut v = vec![0u64; words]; for o in &b.outs { let o = *o as usize; let phis = if o == n { &p.last } else { let mut w = need[o].clone(); for (r, _) in &p.blocks[o].phis { off(&mut w, *r); } for k in 0..words { v[k] |= w[k]; } &p.blocks[o].phis }; for (_, l) in phis { for (f, a) in l { if *f as usize == i { on(&mut v, *a); } } } } for r in &b.by { on(&mut v, *r); } for s in b.steps.iter().rev() { if let Some(r) = gives(s) { off(&mut v, r); } for r in uses(s) { on(&mut v, r); } } if v != need[i] { need[i] = v; for f in &from[i] { if !waits[*f] { waits[*f] = true; todo.push(*f); } } } }
    let mut order = vec![]; let mut seen = vec![false; n]; let mut st = vec![(0usize, 0usize)]; seen[0] = true; while let Some((b, k)) = st.pop() { if let Some(o) = p.blocks[b].outs.get(k) { st.push((b, k + 1)); let o = *o as usize; if o < n && !seen[o] { seen[o] = true; st.push((o, 0)); } } else { order.push(b); } } order.reverse();
    let mut before: Vec<Option<(Env, bool)>> = vec![None; n]; let mut after: Vec<Option<(Env, bool)>> = vec![None; n]; before[0] = Some((Env::default(), true)); let fixed = t.fixed.clone();
    let entered = |phis: &Phis, f: usize, r: u32| phis.iter().find(|x| x.0 == r).and_then(|x| x.1.iter().find(|y| y.0 as usize == f)).map_or(r, |y| y.1);
    // A register that once could not be told keeps its own name there: that way this comes to an end.
    let mut own: Vec<crate::Set<u32>> = vec![Default::default(); n]; let mut round = 0; loop { let mut same = true; round += 1; for &i in &order { if i != 0 {
            let l: Vec<usize> = from[i].iter().copied().filter(|f| after[*f].is_some()).collect(); let mut e = Env::default(); let phis = &p.blocks[i].phis;
            for w in 0..words { let mut bits = need[i][w]; while bits != 0 { let r = w as u32 * 64 + bits.trailing_zeros(); bits &= bits - 1; if fixed.contains(&r) || own[i].contains(&r) { continue; } let mut v = None; let mut ok = true; for f in &l { let a = entered(phis, *f, r); let x = t.look(&after[*f].as_ref().unwrap().0, a); if *v.get_or_insert(x) != x { ok = false; break; } }
                match v { Some(x) if ok && t.list[x as usize] != Node::Reg(r) && !phis.iter().any(|q| t.needs(x, q.0)) && (round < 9 || before[i].as_ref().is_none_or(|b| b.0.get(&r) == Some(&x))) => { e.insert(r, x); } _ => { own[i].insert(r); } } } }
            let clean = l.iter().all(|f| after[*f].as_ref().unwrap().1); let now = Some((e, clean)); if now == before[i] { continue; } before[i] = now; }
            else if after[0].is_some() { continue; } same = false; let (mut e, mut clean) = before[i].clone().unwrap(); through(&p.blocks[i], &mut e, &mut clean, &mut t, &mut |_, _, _| {}); after[i] = Some((e, clean)); }
        if same { break; } }
    let mut claims: Vec<Claim> = vec![]; let mut has: crate::Set<Claim> = Default::default(); let mut notes = vec![None; n]; let (mut next, mut turns, mut joins) = (vec![], vec![], vec![]); let mut used: crate::Set<u32> = Default::default();
    for &i in &order { let (e0, c0) = before[i].clone().unwrap(); let (mut e, mut clean) = (e0.clone(), c0); let mut g = vec![]; through(&p.blocks[i], &mut e, &mut clean, &mut t, &mut |s, a, x| { g.push(x); used.extend(a.iter().copied()); used.extend(x); let k = match s { S::Load(r, n, _) | S::Look(r, n, _) => Claim::Read(*r, *n, a[0]), S::Store(n, ..) => Claim::Write(*n, a[1], a[0]), S::Call(r, f, _) => Claim::Call(*r, *f, a.to_vec()), S::Work(..) => return }; if has.insert(k.clone()) { claims.push(k); } });
        let l: Vec<u32> = p.blocks[i].by.iter().map(|r| t.look(&e, *r)).collect(); used.extend(l.iter().copied()); turns.push((i, l));
        for o in &p.blocks[i].outs { let phis = if *o as usize == n { &p.last } else { &p.blocks[*o as usize].phis }; let l: Vec<(u32, u32)> = phis.iter().map(|q| (q.0, t.look(&e, entered(phis, i, q.0)))).collect(); used.extend(l.iter().map(|x| x.1)); if *o as usize == n { next.push((i, l)); } else { for (r, x) in l { joins.push((*o, i, r, x)); } } }
        let mut e: Vec<(u32, u32)> = e0.into_iter().collect(); e.sort(); used.extend(e.iter().map(|x| x.1)); notes[i] = Some((e, c0, g)); }
    // Only what is said somewhere, in the same order as before.
    let mut keep: Vec<bool> = vec![false; t.list.len()]; for u in used { keep[u as usize] = true; } for i in (0..t.list.len()).rev() { if keep[i] { match &t.list[i] { Node::Reg(_) => {} Node::Work(_, l) => for a in l { keep[*a as usize] = true; }, Node::Mem(_, a) => keep[*a as usize] = true } } }
    let mut at = vec![0u32; t.list.len()]; let mut k = 0; for i in 0..at.len() { if keep[i] { at[i] = k; k += 1; } } let z = |i: u32| at[i as usize] as usize; let kept: Vec<usize> = (0..at.len()).filter(|i| keep[*i]).collect();
    let steps: usize = p.blocks.iter().map(|b| b.steps.len() + b.phis.len()).sum(); c.funs += 1; c.steps += steps; c.claims += claims.len(); c.names += kept.iter().filter(|i| matches!(&t.list[**i], Node::Reg(r) if !fixed.contains(r))).count();
    let mut o = |x: usize| { write!(out, "{x} ").unwrap(); }; let y = |x: &Option<u32>| x.map_or(0, |v| v as usize + 1); macro_rules! phis { ($l:expr) => { o($l.len()); for (r, l) in $l { o(*r as usize); o(l.len()); for (f, a) in l { o(*f as usize); o(*a as usize); } } } } macro_rules! list { ($l:expr) => { o($l.len()); for a in $l.iter() { o(*a as usize); } } } macro_rules! vals { ($l:expr) => { o($l.len()); for a in $l.iter() { o(z(*a)); } } }
    o(id as usize); o(n); for b in &p.blocks { phis!(&b.phis); o(b.steps.len()); for s in &b.steps { match s { S::Work(t, k, a) => { o(0); o(*t as usize); o(*k as usize); list!(a); } S::Load(t, n, a) => { o(1); o(*t as usize); o(*n as usize); o(*a as usize); } S::Look(t, n, a) => { o(2); o(*t as usize); o(*n as usize); o(*a as usize); } S::Store(n, v, a) => { o(3); o(*n as usize); o(*v as usize); o(*a as usize); } S::Call(t, f, a) => { o(4); o(y(t)); o(*f as usize); list!(a); } } } list!(&b.by); list!(&b.outs); } phis!(&p.last);
    o(kept.len()); for i in &kept { match &t.list[*i] { Node::Reg(r) => { o(0); o(*r as usize); } Node::Work(k, a) => { o(1); o(*k as usize); vals!(a); } Node::Mem(n, a) => { o(2); o(*n as usize); o(z(*a)); } } }
    o(claims.len()); for x in &claims { match x { Claim::Read(r, n, a) => { o(0); o(*r as usize); o(*n as usize); o(z(*a)); } Claim::Write(n, a, v) => { o(1); o(*n as usize); o(z(*a)); o(z(*v)); } Claim::Call(r, f, l) => { o(2); o(y(r)); o(*f as usize); vals!(l); } } }
    o(turns.len()); for (b, l) in &turns { o(*b); vals!(l); } o(joins.len()); for (m, f, r, x) in &joins { o(*m as usize); o(*f); o(*r as usize); o(z(*x)); } o(next.len()); for (b, l) in &next { o(*b); o(l.len()); for a in l { o(z(a.1)); } }
    o(regs as usize); for r in 0..regs { o(t.own.get(&r).filter(|i| keep[**i as usize]).map_or(0, |i| z(*i) + 1)); } o(regs as usize); for r in 0..regs { o(fixed.contains(&r) as usize); } o(kept.len()); for i in &kept { list!(t.on[*i]); }
    for x in &notes { match x { None => o(0), Some((e, c, g)) => { o(1); o(*c as usize); o(e.len()); for (r, i) in e { o(*r as usize); o(z(*i)); } o(g.len()); for a in g { o(a.map_or(0, |i| z(i) + 1)); } } } } out.push('\n');
}
/// Everything the interpreter is made of, one function on each line.
pub fn cert(text: &str, m: &Module) -> (String, Count) {
    let pure = pure(text); let funs: Vec<&Fun> = m.funs.iter().filter(|f| !f.blocks.is_empty()).collect();
    // Every function is written down with names of its own first, then they all get the same names, in the order of the functions.
    let made = crate::each(&funs, |f| { let mut n = Names::default(); let id = n.get(format!("call {}", f.name)); (id, prog(f, &mut n, &pure), n) });
    let mut names = Names::default(); let made: Vec<_> = made.into_iter().map(|(id, p, n)| { let to: Vec<u32> = n.list.into_iter().map(|s| names.get(s)).collect(); (to[id as usize], p, to) }).collect();
    let mut long: Vec<usize> = (0..made.len()).collect(); long.sort_by_key(|i| std::cmp::Reverse(made[*i].1.as_ref().map_or(0, |p| p.0.blocks.len())));
    let wrote = crate::each(&long, |i| { let (id, p, to) = &made[*i]; let Ok((p, regs)) = p else { return (String::new(), Count::default()) }; let mut p = p.renamed(to); p.fixed.sort(); let (mut s, mut c) = (String::new(), Count::default()); one(*id, &p, *regs, &mut c, &mut s); (s, c) });
    let mut place = vec![0; long.len()]; for (k, i) in long.iter().enumerate() { place[*i] = k; } let (mut c, mut out) = (Count::default(), String::with_capacity(wrote.iter().map(|w| w.0.len()).sum()));
    for (i, x) in made.iter().enumerate() { match &x.1 { Ok(_) => { let (s, k) = &wrote[place[i]]; out.push_str(s); c.funs += k.funs; c.steps += k.steps; c.claims += k.claims; c.names += k.names; } Err(e) => c.left.push(format!("{}: {e}", funs[i].name)) } } (out, c)
}
