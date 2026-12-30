//! Takes a function that is in the middle of something over to its new code. Which instruction of the new code is which one of the old,
//! where the new one goes on, and which slot now holds what used to be in another one, all follows from what the instructions mean.
//! Where that does not add up, it says so, and why.
use super::book::{Ins, Slot};
use std::collections::{BTreeMap, BTreeSet, HashSet};

/// Where a function goes on in the new code when it goes on there in the old, and what each slot has to hold then.
#[derive(Clone, Debug, PartialEq)]
pub struct Way { pub from: usize, pub to: usize, /** The slot in the new code, and the one that has it in the old. */ pub slots: Vec<(Slot, Slot)> }
type Same<'a> = &'a dyn Fn((u64, i64), (u64, i64)) -> bool;

/// The longest run of pairs, in order.
fn pairs(n: usize, m: usize, eq: &dyn Fn(usize, usize) -> bool) -> Vec<(usize, usize)> {
    let mut a = 0; while a < n && a < m && eq(a, a) { a += 1; } let mut z = 0; while z < n - a && z < m - a && eq(n - 1 - z, m - 1 - z) { z += 1; } let (p, q) = (n - a - z, m - a - z); let mut out: Vec<(usize, usize)> = (0..a).map(|i| (i, i)).collect();
    if p > 0 && q > 0 && p * q <= 16_000_000 { let mut best = vec![0u32; (p + 1) * (q + 1)]; let at = |i: usize, j: usize| i * (q + 1) + j; for i in (0..p).rev() { for j in (0..q).rev() { best[at(i, j)] = if eq(a + i, a + j) { best[at(i + 1, j + 1)] + 1 } else { best[at(i + 1, j)].max(best[at(i, j + 1)]) }; } } let (mut i, mut j) = (0, 0); while i < p && j < q { if eq(a + i, a + j) { out.push((a + i, a + j)); i += 1; j += 1; } else if best[at(i + 1, j)] >= best[at(i, j + 1)] { i += 1; } else { j += 1; } } }
    out.extend((0..z).rev().map(|k| (n - 1 - k, m - 1 - k))); out
}
/// Which instruction of the old code each one of the new is, and whether it says the very same.
pub fn align(a: &[Ins], b: &[Ins], same: Same) -> Vec<Option<(usize, bool)>> {
    let eq = |i: usize, j: usize| { let (x, y) = (&a[i], &b[j]); x.kind == y.kind && x.says == y.says && x.uses.len() == y.uses.len() && x.uses.iter().zip(&y.uses).all(|(p, q)| same(*p, *q)) }; let mut to = vec![None; b.len()]; let mut l = pairs(a.len(), b.len(), &eq); for (i, j) in &l { to[*j] = Some((*i, true)); }
    // What was changed is still the same step, if it does the same with something else.
    l.push((a.len(), b.len())); let (mut i, mut j) = (0, 0); for (p, q) in l { for (x, y) in pairs(p - i, q - j, &|x, y| a[i + x].kind == b[j + y].kind) { to[j + y] = Some((i + x, false)); } i = p + 1; j = q + 1; } to
}
/// How an instruction gets to a slot: by one of the places that it names, or on the way from one of them up or down.
#[derive(Clone, Copy, PartialEq, Debug)] enum By { One(usize, bool), Run(usize) }
struct Side<'a> { l: &'a [Ins], before: Vec<Vec<(usize, usize)>>, /** What can be reached from the start without coming by the place in question. */ first: HashSet<usize>, at: usize }
impl<'a> Side<'a> {
    fn new(l: &'a [Ins], at: usize) -> Self { let mut before = vec![vec![]; l.len()]; for (i, x) in l.iter().enumerate() { for (j, n) in x.next.iter().enumerate() { before[n.1].push((i, j)); } } let mut first = HashSet::new(); let mut q = vec![0]; while let Some(i) = q.pop() { if i == at || !first.insert(i) { continue; } q.extend(l[i].next.iter().map(|n| n.1)); } Side { l, before, first, at } }
    /// What goes from a slot on over this one.
    fn over(x: &Ins, s: Slot, fills: bool) -> Vec<By> { x.runs.iter().enumerate().filter(|(_, r)| r.0 == fills && r.1 .0 == s.0 && match r.2 { 1 => r.1 .1 <= s.1, -1 => r.1 .1 >= s.1 && s.1 >= r.4, _ => true }).map(|(k, _)| By::Run(k)).collect() }
    /// Who reads what a slot holds now, and how.
    fn uses(&self, s: Slot) -> Vec<(usize, By)> {
        // What was put down before the place that a run starts from was filled is not part of that run: what is handed over is put down one after the other.
        let mut old: BTreeMap<i32, bool> = BTreeMap::new(); let mut out = vec![]; let mut seen: BTreeSet<(usize, BTreeSet<i32>)> = BTreeSet::new(); let mut q = vec![(self.at, BTreeSet::new())]; let bases: BTreeSet<i32> = self.l.iter().flat_map(|x| x.runs.iter().filter(|r| !r.0 && !r.3 && r.2 == 1 && r.1 .0 == s.0 && r.1 .1 < s.1).map(|r| r.1 .1)).collect();
        while let Some((i, new)) = q.pop() { if !seen.insert((i, new.clone())) || seen.len() > 200_000 { continue; } let x = &self.l[i]; out.extend(x.reads.iter().enumerate().filter(|(_, r)| r.0 == s).map(|(k, r)| (i, By::One(k, r.1))));
            for y in Self::over(x, s, false) { let By::Run(k) = y else { continue }; let r = x.runs[k]; let b = r.1 .1; if r.3 || r.2 != 1 || b == s.1 || !new.contains(&b) && *old.entry(b).or_insert_with(|| self.later(s, (s.0, b))) { out.push((i, y)); } }
            if x.fills.iter().any(|f| f.0 == s && f.1 > 0) { continue; } let mut new = new; for b in &bases { if x.fills.iter().any(|f| f.0 == (s.0, *b) && f.1 > 0) { new.insert(*b); } } for (j, n) in x.next.iter().enumerate() { if !x.also.contains(&(j, s)) { q.push((n.1, new.clone())); } } }
        out.sort_by_key(|x| x.0); out.dedup(); out
    }
    /// Whether slot `s` could have been filled after `b` was.
    fn later(&self, s: Slot, b: Slot) -> bool { let mut seen = HashSet::new(); let mut q: Vec<(usize, usize)> = self.before[self.at].clone(); while let Some((i, j)) = q.pop() { if !seen.insert((i, j)) { continue; } let x = &self.l[i]; if x.fills.iter().any(|f| f.0 == s) || !Self::over(x, s, true).is_empty() && !x.fills.iter().any(|f| f.0 == b) { return true; } if x.fills.iter().any(|f| f.0 == b && f.1 > 0) || x.also.contains(&(j, b)) { continue; } q.extend(&self.before[i]); } false }
    /// Who filled it, and whether it could still be as it was at the start. `once`: only what happens before this place is reached for the first time.
    fn fills(&self, s: Slot, once: bool) -> (Vec<(usize, By)>, bool) { let (mut out, mut start) = (vec![], self.at == 0); let mut seen = HashSet::new(); let mut q: Vec<(usize, usize)> = self.before[self.at].clone(); while let Some((i, j)) = q.pop() { if once && !self.first.contains(&i) || !seen.insert((i, j)) { continue; } let x = &self.l[i]; let l: Vec<(usize, u8)> = x.fills.iter().enumerate().filter(|(_, f)| f.0 == s).map(|(k, f)| (k, f.1)).collect(); out.extend(l.iter().map(|f| (i, By::One(f.0, f.1 > 0)))); if l.iter().any(|f| f.1 > 0) || x.also.contains(&(j, s)) { continue; } out.extend(Self::over(x, s, true).into_iter().map(|y| (i, y))); if i == 0 { start = true; } q.extend(&self.before[i]); } (out, start) }
}
impl Side<'_> {
    /// The instructions that could have made something which goes on using what a slot holds now.
    fn caught(&self, s: Slot) -> Vec<usize> { let mut seen = HashSet::new(); let mut out = vec![]; let mut q: Vec<(usize, usize)> = self.before[self.at].clone(); while let Some((i, j)) = q.pop() { if !seen.insert((i, j)) { continue; } let x = &self.l[i]; if x.caught.contains(&s) { out.push(i); } if x.fills.iter().any(|f| f.0 == s && f.1 > 0) || x.also.contains(&(j, s)) { continue; } q.extend(&self.before[i]); } out.sort(); out.dedup(); out }
}
fn name(s: Slot) -> String { format!("{}{}", (b'a' + s.0) as char, s.1) }
type To = [Option<(usize, bool)>];
/// What only the running program can say about the slots of a call.
pub struct Seen<'a> { /** Whether something about a slot itself is noted down in it. */ pub pinned: &'a dyn Fn(Slot, u8, u8) -> bool, /** Whether anything points to it. */ pub held: &'a dyn Fn(Slot) -> bool }
/// The slots that the new code needs when it goes on at `q`, and where the old one has them when it goes on at `p`. `now`: the instruction
/// of each that has just been carried out.
fn slots(a: &[Ins], b: &[Ins], to: &To, p: usize, q: usize, now: Option<(usize, usize)>, seen: &Seen) -> Result<Vec<(Slot, Slot)>, String> {
    let (old, new) = (Side::new(a, p), Side::new(b, q)); let all: BTreeSet<Slot> = b.iter().flat_map(|x| x.reads.iter().map(|r| r.0).chain(x.fills.iter().map(|f| f.0))).collect(); let mut out = vec![]; let mut open: Vec<(Slot, Slot)> = vec![]; let mut many: Vec<(Slot, BTreeSet<Slot>)> = vec![];
    let with = |x: &Ins, y: &Ins, by: By, s: Slot, fills: bool| -> Option<(Slot, By)> { match by { By::One(k, _) => if fills { (x.fills.len() == y.fills.len()).then(|| (x.fills[k].0, by)) } else { (x.reads.len() == y.reads.len()).then(|| (x.reads[k].0, by)) }, By::Run(k) => (x.runs.len() == y.runs.len()).then(|| ((x.runs[k].1 .0, x.runs[k].1 .1 + s.1 - y.runs[k].1 .1), by)) } };
    for s in all { let uses = new.uses(s); if uses.is_empty() { continue; } let (fills, start) = new.fills(s, true); if fills.is_empty() && !start { continue; } let mut sure: BTreeSet<Slot> = BTreeSet::new(); let mut maybe: BTreeSet<Slot> = BTreeSet::new(); let mut given: BTreeSet<Slot> = BTreeSet::new();
        for (l, f) in [(&uses, false), (&fills, true)] { for (i, by) in l { let Some((j, _)) = to[*i] else { continue }; let Some((t, y)) = with(&a[j], &b[*i], *by, s, f) else { continue }; let had = if f { old.fills(t, false).0 } else { old.uses(t) }; if had.iter().any(|u| u.0 == j && std::mem::discriminant(&u.1) == std::mem::discriminant(&y)) { if matches!(by, By::One(..)) { sure.insert(t); } else { maybe.insert(t); if f { given.insert(t); } } } } }
        // Nothing was ever put into it: it can only be something that the function was given.
        if start && fills.is_empty() && sure.is_empty() && maybe.is_empty() { let given = old.fills(s, false) == (vec![], true) && a.iter().any(|x| x.reads.iter().any(|r| r.0 == s)); if given { sure.insert(s); } else if !uses.iter().any(|u| matches!(u.1, By::One(_, true))) { continue; } else { return Err(format!("{} was not used before", name(s))); } } let list = |l: &BTreeSet<Slot>| l.iter().map(|t| name(*t)).collect::<Vec<_>>().join(" or "); let need = uses.iter().any(|u| matches!(u.1, By::One(_, true)));
        if sure.len() > 1 { return Err(format!("{} could be {}", name(s), list(&sure))); } if let Some(t) = sure.pop_first() { out.push((s, t)); continue; }
        if need { match maybe.len() { 1 => out.push((s, maybe.pop_first().unwrap())), 0 if fills.is_empty() => {} 0 => return Err(format!("{} is new and has nothing in it yet", name(s))), _ => return Err(format!("{} could be {}", name(s), list(&maybe))) } continue; }
        // Nobody names it. It is only on the way of something that goes over many slots.
        if !fills.iter().any(|f| matches!(f.1, By::One(..))) { many.push((s, given)); continue; } if uses.iter().any(|u| !matches!(to[u.0], Some((_, true)))) || maybe.len() != 1 { return Err(format!("{} is new and may not have anything in it yet", name(s))); } open.push((s, maybe.pop_first().unwrap())); }
    // What a function that was made in here goes on using has to stay the very same variable, also if nothing in here uses it any more.
    let theirs: BTreeSet<Slot> = a.iter().flat_map(|x| x.caught.iter().copied()).collect(); for t in theirs { if out.iter().any(|x| x.1 == t) { continue; } let l = old.caught(t); if l.is_empty() || !(seen.held)(t) { continue; }
        let mut now = BTreeSet::new(); for (i, x) in b.iter().enumerate() { let Some((j, _)) = to[i] else { continue }; if l.contains(&j) && a[j].caught.len() == x.caught.len() { now.extend(a[j].caught.iter().zip(&x.caught).filter(|p| *p.0 == t).map(|p| *p.1)); } }
        if now.len() != 1 || out.iter().any(|x| now.contains(&x.0)) { return Err(format!("a function that was made in here still uses {}", name(t))); } out.push((now.pop_first().unwrap(), t)); }
    let moved = out.iter().any(|s| s.0 != s.1); if let Some(s) = open.iter().find(|s| moved || s.1 != s.0) { return Err(format!("what {} holds is not known for sure", name(s.0))); }
    // What a call gave back beyond what it was asked for by name.
    for (s, l) in many { if !moved && (l.is_empty() || l.contains(&s)) { continue; } if l.len() != 1 { return Err(format!("what {} holds is not known for sure", name(s))); } out.push((s, *l.first().unwrap())); } let moved = out.iter().any(|s| s.0 != s.1);
    if moved { if let Some(s) = out.iter().find(|s| s.0 != s.1 && a.iter().flat_map(|x| &x.pins).any(|p| p.0 == s.1 && (seen.pinned)(p.0, p.1, p.2))) { return Err(format!("{} cannot be moved", name(s.0))); }
        // Something that was put down without a number of its own for each part goes to whoever comes next.
        if let Some((i, _)) = now { for r in a[i].runs.iter().filter(|r| r.0 && !r.3) { if a[p].runs.iter().any(|u| !u.0 && !u.3 && u.1 .0 == r.1 .0 && u.1 .1 <= r.1 .1) { return Err("what it is about to be given goes straight on".into()); } } } }
    Ok(out)
}
/// A function is in the middle of instruction `at` of its old code. Which instruction of the new code that is, and how it goes on from there.
pub fn carry(a: &[Ins], b: &[Ins], to: &To, at: usize, seen: &Seen) -> Result<(usize, Vec<Way>), String> {
    let me = to.iter().position(|x| *x == Some((at, true))).ok_or("what it is doing right now was changed")?; let mut out = vec![];
    for (j, p) in &a[at].next { let q = b[me].next.iter().find(|x| x.0 == *j).ok_or("it could go on in another way")?.1; out.push(Way { from: *p, to: q, slots: slots(a, b, to, *p, q, Some((at, me)), seen)? }); }
    if out.is_empty() { return Err("it is about to end".into()); } Ok((me, out))
}
/// Whether something was changed that will not be reached from here: what only happens at the start.
pub fn past(b: &[Ins], to: &To, me: usize) -> bool { let mut seen: HashSet<usize> = HashSet::new(); let mut q: Vec<usize> = b[me].next.iter().map(|w| w.1).collect(); while let Some(i) = q.pop() { if seen.insert(i) { q.extend(b[i].next.iter().map(|n| n.1)); } } (0..b.len()).any(|i| !seen.contains(&i) && i != me && !matches!(to[i], Some((_, true)))) }
/// The instructions that a function which is at `at` can still come to, and during which it could be taken over. `go`: whether to look on.
pub fn places(a: &[Ins], b: &[Ins], to: &To, at: usize, seen: &Seen, go: &mut dyn FnMut() -> bool) -> Vec<usize> { let mut had: HashSet<usize> = HashSet::new(); let mut q: std::collections::VecDeque<usize> = a[at].next.iter().map(|n| n.1).collect(); let mut out = vec![]; while let Some(i) = q.pop_front() { if !had.insert(i) { continue; } if !go() { break; } if carry(a, b, to, i, seen).is_ok() { out.push(i); } q.extend(a[i].next.iter().map(|n| n.1)); } out }
/// One past the last slot that is used, for each place that slots are counted from.
pub fn room(l: &[Ins], frame: u8) -> i32 { l.iter().flat_map(|x| x.reads.iter().map(|r| r.0).chain(x.fills.iter().map(|f| f.0))).filter(|s| s.0 == frame).map(|s| s.1 + 1).max().unwrap_or(0) }
