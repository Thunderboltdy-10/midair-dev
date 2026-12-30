//! Interpreters often cut small pieces of memory out of big ones on their own. Then nobody else can tell what there is, how big it is, or
//! when it goes. For things that are too big for that they ask the system, so they can do that for everything: this finds where they decide,
//! and has them always decide the same. Everything they do with a piece stays as it is.
use crate::find::defs;
use crate::ir::*;
use crate::rules::Rules;
use crate::run::{Place, Trace};
use std::collections::{BTreeMap, HashMap, HashSet};

/// A decision about how big something is, and the way it goes for big things.
pub type Forced = (Place, bool);
const TRY: [u64; 14] = [1, 8, 16, 24, 40, 64, 100, 128, 200, 256, 500, 512, 1000, 4000]; const HUGE: u64 = 1 << 28;
/// What a value is if `n` is that big. Only what follows from `n` alone.
fn given(f: &Fun, d: &HashMap<u32, (u32, u32)>, n: u32, v: u64, o: &Op, deep: u32) -> Option<u128> {
    let r = match o { Op::R(r) => *r, Op::K(k) => return if let K::Int(x) = &**k { Some(*x) } else { None }, _ => return None }; if r == n { return Some(v as u128); } if deep > 8 { return None; }
    let (b, l) = d.get(&r).filter(|x| x.1 < u32::MAX / 2)?; let go = |t: &Ty, o: &Op| given(f, d, n, v, o, deep + 1).map(|x| if t.bits() < 128 { x & ((1 << t.bits()) - 1) } else { x }); let mut real = crate::run::Real; match &f.blocks[*b as usize].lines[*l as usize].i { I::Bin(o, t, a, b) if t.parts().is_none() && !matches!(o, Bin::UDiv | Bin::SDiv | Bin::URem | Bin::SRem) => { let (a, b) = (go(t, a)?, go(t, b)?); Some(real.bin(*o, t, &a, &b)) } I::Cast(o, t, a, u) if t.parts().is_none() => { let a = go(t, a)?; Some(real.cast(*o, t, &a, u)) } I::Cmp(o, t, a, b) if t.parts().is_none() => { let (a, b) = (go(t, a)?, go(t, b)?); Some(real.cmp(*o, t, &a, &b)) } _ => None }
}
/// Finds the decisions. `t`: what the interpreter did while it ran a program.
pub fn rooms(m: &Module, t: &Trace) -> Vec<Forced> {
    // Who hands the size on to the system, give or take what they note down next to it, and is behind most of what is asked for.
    let mut by: BTreeMap<(u32, u32), HashSet<usize>> = BTreeMap::new(); for (k, (n, l)) in t.asked.iter().enumerate() { for (f, given) in l.iter().rev() { let mut any = false; for (i, v) in given.iter().enumerate() { if matches!(m.funs[*f as usize].params[i].0, Ty::Int(64 | 32)) && n.wrapping_sub(*v) <= 64 { by.entry((*f, i as u32)).or_default().insert(k); any = true; } } if !any { break; } } }
    if std::env::var("WHY").is_ok() { eprintln!("asked {} times; through {:?}", t.asked.len(), by.iter().map(|x| (&m.funs[x.0 .0 as usize].name, x.0 .1, x.1.len())).collect::<Vec<_>>()); for (p, _, l) in &t.opened { eprintln!("opened at {p}: {:?}", l.iter().map(|x| &m.funs[x.0 as usize].name).collect::<Vec<_>>()); } }
    let mut out = vec![]; let mut done = HashSet::new(); let mut todo: std::collections::VecDeque<((u32, u32), usize)> = by.iter().map(|x| (*x.0, 0)).collect();
    while let Some(((fi, i), deep)) = todo.pop_front() { if !done.insert((fi, i)) { continue; } let f = &m.funs[fi as usize]; let d = defs(f); let n = f.params[i as usize].1;
        for (bi, b) in f.blocks.iter().enumerate() { for (li, l) in b.lines.iter().enumerate() { match &l.i {
            I::Cmp(o, ..) if !matches!(o, Cmp::Eq | Cmp::Ne) => { let to = Op::R(l.to.unwrap()); let at = |v| given(f, &d, n, v, &to, 0); if let Some(big) = at(HUGE) { let l: Vec<bool> = TRY.iter().map(|v| at(*v) == Some(big)).collect(); let k = l.iter().position(|x| *x).unwrap_or(l.len()); if k > 2 && k < l.len() && l[k..].iter().all(|x| *x) { out.push(((fi, bi as u32, li as u32), big != 0, fi)); } } }
            I::Call(_, Op::K(k), a) if deep == 0 => if let K::Sym(s) = &**k { if let Some(g) = m.of.get(s) { if m.funs[*g].ret == Ty::Ptr { for (j, x) in a.iter().enumerate() { if matches!(&x.1, Op::R(r) if *r == n) && j < m.funs[*g].params.len() { todo.push_back(((*g as u32, j as u32), 1)); } } } } }
            _ => {} } } } }
    out.sort(); out.dedup(); out.into_iter().map(|x| (x.0, x.1)).collect()
}
/// Writes the interpreter down with these decisions made. Nothing at all is still a case of its own.
pub fn force(text: &str, m: &Module, l: &[Forced]) -> String {
    let mut t: Vec<String> = text.lines().map(|s| s.to_string()).collect(); for (p, big) in l { let g = &m.funs[p.0 as usize]; let y = &g.blocks[p.1 as usize].lines[p.2 as usize]; let s = &mut t[y.row as usize]; let i = s.find(" = ").unwrap(); let to = s[..i].trim().to_string(); *s = format!("  {to} = or i1 {big}, {big}"); } let mut s = t.join("\n"); s.push('\n'); s
}
pub fn show(m: &Module, l: &[Forced]) { for (p, big) in l { println!("always decides as for big pieces: {} ({big})", crate::find::place(m, *p)); } }
