//! Puts doors into an interpreter: a few places in its own code where midair can come in while it runs. Where they go is found by
//! reading the interpreter and by watching it load a program. Everything that has to be done to the program's memory is done by the
//! interpreter's own code; midair only says when. Nothing in here knows any language.
use crate::find::*;
use crate::ir::*;
use crate::run::{From, Place, OPENERS};
use std::cell::RefCell;
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::rc::Rc;

/// The fields that hold the same in all things of one kind: where, how big, what.
#[derive(Clone, Debug, Default)]
pub struct Kind { pub seen: usize, pub same: BTreeMap<(u32, u32), u64> }
impl Kind {
    fn look(&mut self, p: u64, fields: &[(u32, u32)]) { let get = |f: &(u32, u32)| { let mut b = [0u8; 8]; unsafe { std::ptr::copy_nonoverlapping((p + f.0 as u64) as *const u8, b.as_mut_ptr(), f.1 as usize); } u64::from_le_bytes(b) }; if self.seen == 0 { self.same = fields.iter().map(|f| (*f, get(f))).collect(); } else { self.same.retain(|f, v| get(f) == *v); } self.seen += 1; }
    pub fn join(&mut self, k: &Kind) { if self.seen == 0 { *self = k.clone(); } else if k.seen > 0 { self.same.retain(|f, v| k.same.get(f) == Some(v)); self.seen += k.seen; } }
}
/// The fields of a structure, one after the other, down to single numbers and pointers.
fn leaves(t: &Ty, at: u64, out: &mut Vec<(u32, u32)>) { match t.parts() { Some(n) if at < 256 => for i in 0..n.min(64) { leaves(&t.part(i), at + t.offset(i), out); }, Some(_) => {} None => if t.size() > 0 && t.size() <= 8 && *t != Ty::Ptr { out.push((at as u32, t.size() as u32)); } } }
/// What has to happen after something new was put into something old, so that the interpreter's own cleaning up does not lose it: when
/// these things about the two are so, this function is called. Learned from where the interpreter itself does it.
#[derive(Clone, Debug)]
pub struct After { pub when: Vec<(Vec<Do>, bool)>, pub call: String, pub args: Vec<Arg> }
#[derive(Clone, Debug, PartialEq)]
pub enum Arg { Holder, Value, State }
/// One step of a small calculation; the numbers say which step before it is meant, 0 and 1 being the holder and the value.
#[derive(Clone, Debug, PartialEq)]
pub enum Do { Read(usize, i64, Ty), Bin(Bin, Ty, usize, usize), Cmp(Cmp, Ty, usize, usize), Cast(Cast, Ty, usize, Ty), Num(Ty, u128) }

#[derive(Clone, Debug)]
pub struct Doors {
    /// The function that loads a file and runs it, and which of what it is given is the interpreter's state.
    pub load: usize, pub state: usize,
    /// Calls to functions that are allowed to load and run files themselves, and what they are given as the state.
    pub rest: Vec<(Place, Op)>,
    pub holder: Kind, pub code: Kind,
    /// A running call keeps where it is at this distance; it knows who called it by one of these, and is itself known to it by one of those.
    pub at: Vec<i64>, pub up: Vec<i64>, pub down: Vec<i64>,
    /// What is read from the code when a function is made from it.
    pub makes: Vec<i64>, /** What is read from it to run it: where, how big. */ pub needs: Vec<(i64, u64)>, pub start: i64, /** What the interpreter notes down at the start of everything it cleans up on its own, and where the code leads to such things. */ pub head: Vec<(i64, u64)>, pub things: Vec<(i64, u64, i64)>, /** Fields that only say what is next in a list the interpreter keeps for itself: how big the structure is, and where in it. */ pub links: Vec<(u64, i64)>, /** How a call leads to the function that it runs. */ pub runs: Vec<i64>, pub after: Option<After>,
}

fn sym(o: &Op) -> Option<&str> { match o { Op::K(k) => match &**k { K::Sym(s) => Some(s), _ => None }, _ => None } }
/// Reads memory that may not be there.
fn read(p: u64) -> Option<u64> { extern "C" { fn process_vm_readv(pid: i32, l: *const u64, n: u64, r: *const u64, m: u64, f: u64) -> isize; fn getpid() -> i32; } let mut v = [0u64]; let l = [v.as_mut_ptr() as u64, 8, p, 8]; (unsafe { process_vm_readv(getpid(), l.as_ptr(), 1, l[2..].as_ptr(), 1, 0) } == 8).then_some(v[0]) }
/// The kinds of a function's parameters in the words of its source.
fn kinds(m: &Module, f: &Fun) -> Vec<String> {
    fn name(m: &Module, id: u32, d: u32) -> String { let s = m.info(id); if d > 8 { return "?".into(); } let on = |x: &str| refer(s, "baseType").map_or("void".into(), |t| name(m, t, d + 1)) + x; match tag(s, "tag") { Some("DW_TAG_pointer_type") => on("*"), Some("DW_TAG_const_type" | "DW_TAG_volatile_type" | "DW_TAG_restrict_type") => on(""), Some("DW_TAG_typedef") => { let t = refer(s, "baseType").map(|t| m.info(t)); if t.is_some_and(|t| tag(t, "tag") == Some("DW_TAG_pointer_type")) { on("") } else { tag(s, "name").unwrap_or("?").into() } } _ => tag(s, "name").unwrap_or("?").into() } }
    let Some(t) = refer(m.info(f.dbg), "type").and_then(|t| refer(m.info(t), "types")) else { return vec![] };
    m.info(t).trim_start_matches("!{").trim_end_matches('}').split(", ").skip(1).map(|x| x.strip_prefix('!').and_then(|x| x.parse().ok()).map_or("...".into(), |i| name(m, i, 0))).collect()
}
/// The type itself, without the other names it goes by.
fn plain(m: &Module, mut t: u32) -> u32 { for _ in 0..12 { match tag(m.info(t), "tag") { Some("DW_TAG_typedef" | "DW_TAG_const_type" | "DW_TAG_volatile_type") => match refer(m.info(t), "baseType") { Some(b) => t = b, None => break }, _ => break } } t }
/// What a pointer points to.
fn target(m: &Module, t: u32) -> Option<u32> { let s = m.info(plain(m, t)); (tag(s, "tag") == Some("DW_TAG_pointer_type")).then(|| refer(s, "baseType")).flatten().map(|t| full(m, plain(m, t))) }
/// A structure is sometimes only named; elsewhere it is described.
fn full(m: &Module, t: u32) -> u32 { let s = m.info(t); if s.contains("DIFlagFwdDecl") { if let Some(n) = tag(s, "name") { let k = format!("name: \"{n}\""); if let Some((i, _)) = m.meta.iter().filter(|x| x.1.starts_with("!DICompositeType(tag: DW_TAG_structure_type") && x.1.contains(&k) && !x.1.contains("DIFlagFwdDecl")).min_by_key(|x| x.0) { return *i; } } } t }
/// The fields of a structure as its source has them: where, how big, their names, their types.
fn members(m: &Module, t: u32) -> Vec<(i64, u64, String, u32)> { let s = m.info(t); let num = |s: &str, k| tag(s, k).and_then(|x| x.parse::<u64>().ok()).unwrap_or(0) / 8; refer(s, "elements").map_or(vec![], |e| m.list(e)).into_iter().filter_map(|e| { let s = m.info(e); Some((num(s, "offset") as i64, num(s, "size"), tag(s, "name").unwrap_or("").to_string(), refer(s, "baseType")?)) }).collect() }
fn layout(m: &Module, name: &str) -> Vec<(i64, u64, String, u32)> { let k = format!("name: \"{name}\""); let mut l: Vec<_> = m.meta.iter().filter(|x| x.1.starts_with("!DICompositeType(tag: DW_TAG_structure_type") && x.1.contains(&k) && !x.1.contains("DIFlagFwdDecl")).map(|x| *x.0).collect(); l.sort(); l.first().map_or(vec![], |t| members(m, *t)) }
/// Every pointer inside a type, also those that share their place with something else.
fn pointers(m: &Module, t: u32, at: i64, out: &mut Vec<(i64, u32)>) { let t = plain(m, t); if out.len() > 64 { return; } match tag(m.info(t), "tag") { Some("DW_TAG_pointer_type") => out.push((at, t)), Some("DW_TAG_structure_type" | "DW_TAG_union_type") => for (o, _, _, t) in members(m, t) { pointers(m, t, at + o, out); }, _ => {} } }
/// Which functions a function can get to without going through a pointer.
fn reach(m: &Module, from: usize) -> HashSet<String> { let mut seen = HashSet::new(); let mut todo = vec![from]; while let Some(i) = todo.pop() { for b in &m.funs[i].blocks { for l in &b.lines { if let I::Call(_, f, _) = &l.i { if let Some(s) = sym(f) { if seen.insert(s.to_string()) { if let Some(k) = m.of.get(s) { todo.push(*k); } } } } } } } seen }
/// Functions whose address somebody keeps, so that they can be called through a pointer.
fn kept(m: &Module) -> BTreeSet<usize> {
    fn k(m: &Module, x: &K, out: &mut BTreeSet<usize>) { match x { K::Sym(s) => { if let Some(i) = m.of.get(s) { out.insert(*i); } } K::Many(l) | K::Gep(_, l) => for (_, x) in l { k(m, x, out); }, K::Cast(_, _, x, _) => k(m, x, out), K::Bin(_, _, p) => { k(m, &p.0, out); k(m, &p.1, out); } _ => {} } }
    let mut out = BTreeSet::new(); for g in &m.globals { if let Some(x) = &g.init { k(m, x, &mut out); } }
    for f in &m.funs { for b in &f.blocks { for l in &b.lines { let mut i = l.i.clone(); if let I::Call(_, _, a) = &i { for (_, o, _) in a { if let Op::K(x) = o { k(m, x, &mut out); } } } else { i.each(&mut |_, o| if let Op::K(x) = o { k(m, x, &mut out); }); } } } } out
}

/// Watches the interpreter load and run a program. `m` is the interpreter, the last argument the program.
pub fn doors(m: Module, f: &Facts, args: &[&str]) -> Result<Doors, String> {
    let (what, _, _) = readers(&m, f); let holder: Rc<str> = what.split('+').next().unwrap().into();
    // What the structure of the code is called: the one that a field is taken of right after a call read where the code is.
    let mut code: HashMap<Rc<str>, usize> = HashMap::new(); for p in &f.by { let g = &m.funs[p.0 as usize]; let to = g.blocks[p.1 as usize].lines[p.2 as usize].to; for b in &g.blocks { for l in &b.lines { if let (I::At(Op::R(r), ..), Some(s)) = (&l.i, &l.of) { if Some(*r) == to { *code.entry(s.clone()).or_default() += 1; } } } } } let code = code.into_iter().max_by_key(|x| x.1).map(|x| x.0);
    let parts = |s: Option<&Rc<str>>| { let mut l = vec![]; if let Some(t) = s.and_then(|s| m.types.get(&**s)) { leaves(t, 0, &mut l); } l }; let (hold, cody) = (parts(Some(&holder)), parts(code.as_ref())); let (h2, c2) = (hold.clone(), cody.clone()); let off2 = *f.fields.last().unwrap();
    let n = f.fields.len(); let off = f.fields[n - 1]; let path = args.last().unwrap().to_string();
    let mut x = crate::run::Machine::new(m.clone())?; x.trace = Some(Box::new(crate::run::Trace { fetch: f.fetch.clone(), ..Default::default() })); let own = x.own();
    #[derive(Default)] struct Seen { go: Follow, holder: Kind, code: Kind, first: Option<(u64, u32)>, start: i64, at: BTreeMap<i64, usize>, up: BTreeMap<i64, usize>, down: BTreeMap<i64, usize>, places: HashSet<u64>, /** Ways from a call to the function it runs that have always been right. */ runs: Option<Vec<Vec<i64>>> }
    let seen = Rc::new(RefCell::new(Seen::default())); let (s2, file) = (seen.clone(), path.clone()); let fields = f.fields.clone();
    x.each = Some(Box::new(move |t| {
        let s = &mut *s2.borrow_mut(); let e = *t.fetched.last().unwrap(); let before = t.fetched.len().checked_sub(2).map_or(0, |i| t.fetched[i].0); let c = s.go.next(t, e); let fresh = c.is_some();
        if let Some(c) = c { let code = c.way[0].value; if c.way.len() >= n && c.way.iter().zip(&fields).all(|(l, o)| l.off == *o) && !own.iter().any(|(a, k)| code >= *a && code < a + k) {
            let w = &c.way[n - 1]; s.holder.look(w.object, &h2); s.code.look(w.value, &c2); if s.first.is_none() { s.start = c.start; } if s.first.is_none() && t.opened.iter().any(|o| o.1 == file && o.0 < e.0) { s.first = Some((e.0, e.1)); } } else { return vec![]; } }
        // Where a call that goes on keeps what comes next, and how the interpreter got to that.
        let plain = |mut n: u32| { while let Some(From::Same { of, .. }) = t.from.get(n as usize) { n = *of; } n }; if let Some(From::Read { base, off, step, .. }) = t.from.get(plain(e.2) as usize) { if *step > before { let place = t.value(*base); s.places.insert(place);
            if !fresh && s.go.now.1 != 0 { let word = |p: u64| (p > 4096 && p % 8 == 0).then(|| read(p)).flatten(); let ends = |p: u64| { let mut q = word(p.wrapping_add(off2 as u64)); for o in fields[..n - 1].iter().rev() { q = q.and_then(|q| word(q.wrapping_add(*o as u64))); } q == Some(s.go.now.1) }; let go = |l: &[i64]| l.iter().try_fold(place, |p, o| word(p.wrapping_add(*o as u64)));
                match &mut s.runs { None => { let mut l = vec![]; for a in (0..64).step_by(8) { if go(&[a]).is_some_and(&ends) { l.push(vec![a]); } for b in (0..64).step_by(8) { if go(&[a, b]).is_some_and(&ends) { l.push(vec![a, b]); } } } if !l.is_empty() { s.runs = Some(l); } } Some(l) => if s.places.len() < 5000 { l.retain(|x| go(x).is_some_and(&ends)); } } } *s.at.entry(*off).or_default() += 1;
            if let Some(From::Read { base, off, .. }) = t.from.get(plain(*base) as usize) { if s.places.contains(&t.value(*base)) { *(if fresh { &mut s.down } else { &mut s.up }).entry(*off).or_default() += 1; } } } } vec![]
    }));
    x.main(args)?; let t = x.trace.take().unwrap(); x.each = None; let s = Rc::try_unwrap(seen).ok().unwrap().into_inner(); let m = &m;
    let (first, _) = s.first.ok_or("the program's file was not seen to be opened and run")?; let open = t.opened.iter().find(|o| o.1 == path).unwrap();
    // The innermost function that was running both when the file was opened and when its code was started loads and runs it.
    let stack = |at: u64| { let mut l: Vec<(u64, u32)> = vec![]; for (s, d, f) in &t.entered { if *s > at { break; } l.truncate(*d as usize); l.push((*s, *f)); } l }; let (a, b) = (stack(open.0), stack(first)); let both = a.iter().zip(&b).take_while(|(x, y)| x == y).count();
    let word = read;
    let says = |p: u64| { let mut s = vec![]; 'a: for i in 0.. { let Some(w) = word(p + i * 8) else { return false }; for b in w.to_le_bytes() { if b == 0 { break 'a; } s.push(b); } if s.len() > path.len() { return false; } } s == path.as_bytes() };
    let load = open.2[..both.min(open.2.len())].iter().rposition(|(_, l)| l.iter().any(|p| says(*p) || word(*p).is_some_and(says))).ok_or("no function that loads and runs a file is told which one")?; let load = open.2[load].0 as usize;
    // Functions that load and run files on their own, called through pointers: where they are called, so can `load` be.
    let heart = m.funs[f.heart.0 as usize].name.clone(); let of = kinds(m, &m.funs[load]); let same = |f: &Fun| (f.ret.clone(), f.params.iter().map(|p| p.0.clone()).collect::<Vec<_>>());
    let able: Vec<usize> = kept(m).into_iter().filter(|i| { let r = reach(m, *i); r.contains(&heart) && OPENERS.iter().any(|o| r.contains(o.0)) }).collect();
    let mut rest = vec![]; let mut votes: BTreeMap<usize, usize> = BTreeMap::new();
    for (fi, g) in m.funs.iter().enumerate() { for (bi, b) in g.blocks.iter().enumerate() { for (li, l) in b.lines.iter().enumerate() { if let I::Call(r, Op::R(_), a) = &l.i { if !t.through.contains(&(fi as u32, bi as u32, li as u32)) { continue; } let sig = (r.clone(), a.iter().map(|x| x.0.clone()).collect::<Vec<_>>());
        if let Some((j, k)) = able.iter().filter(|i| same(&m.funs[**i]) == sig).find_map(|i| kinds(m, &m.funs[*i]).iter().enumerate().find_map(|(j, k)| Some((j, of.iter().position(|o| o == k && o.ends_with('*') && o != "char*")?)))) { *votes.entry(k).or_default() += 1; rest.push(((fi as u32, bi as u32, li as u32), a[j].1.clone())); } } } } }
    let state = votes.into_iter().max_by_key(|x| x.1).ok_or(format!("no place where {} could be called again ({} functions load files on their own)", m.funs[load].name, able.len()))?.0; let state_kind = of[state].clone();
    // What is read from code when a function is made from code that is there already.
    let stores = |i: usize| { let g = &m.funs[i]; let d = defs(g); let mut l = vec![]; for (b, x) in g.blocks.iter().enumerate() { for (k, y) in x.lines.iter().enumerate() { if let I::Store(Ty::Ptr, v, Op::R(a)) = &y.i { if let Some((p, q)) = d.get(a).filter(|x| x.1 < u32::MAX / 2) { let z = &g.blocks[*p as usize].lines[*q as usize]; if let I::At(h, o, w) = &z.i { if *o == off && w.is_empty() && z.of.as_ref() == Some(&holder) { l.push((b, k, h.clone(), v.clone())); } } } } } } l };
    let mut makes = BTreeSet::new(); let mut users: BTreeSet<usize> = f.by.iter().map(|p| p.0 as usize).chain([f.heart.0 as usize]).collect(); let mut after = None;
    for i in 0..m.funs.len() { let l = stores(i); if l.is_empty() { continue; } let g = &m.funs[i]; let d = defs(g);
        for (b, k, h, v) in &l { if after.is_none() { after = follow(m, g, &d, *b, *k, h, v, &state_kind); }
            let old = |o: &Op| match o { Op::R(r) => match d.get(r) { None => true, Some((b, l)) if *l < u32::MAX / 2 => matches!(g.blocks[*b as usize].lines[*l as usize].i, I::Load(..) | I::Cast(..)), _ => false }, _ => false };
            if old(v) { users.insert(i); for x in &g.blocks { for y in &x.lines { if let I::Load(_, Op::R(a)) = &y.i { if let Some((p, q)) = d.get(a).filter(|x| x.1 < u32::MAX / 2) { if let I::At(Op::R(b), o, w) = &g.blocks[*p as usize].lines[*q as usize].i { if w.is_empty() && matches!(v, Op::R(v) if v == b) { makes.insert(*o); } } } } } } } } }
    // Running code reads these fields of it: whoever carries out instructions, starts a call or makes a function does, and whoever they hand the code to.
    let mut needs = BTreeSet::new(); let is = |l: &Line| code.is_some() && l.of == code; for i in users.clone() { let g = &m.funs[i]; let d = defs(g); for b in &g.blocks { for l in &b.lines { if let I::Call(_, f, a) = &l.i { if let Some(k) = sym(f).and_then(|s| m.of.get(s)) { let params = kinds(m, &m.funs[*k]); if a.iter().enumerate().any(|(i, x)| x.0 == Ty::Ptr && params.get(i).is_some_and(|p| code.as_ref().is_some_and(|c| *p == format!("{}*", c.trim_start_matches("struct."))))) { users.insert(*k); } } } } } let _ = d; }
    for i in users { let g = &m.funs[i]; let d = defs(g); for b in &g.blocks { for l in &b.lines { if let I::Load(t, Op::R(a)) = &l.i { if let Some((p, q)) = d.get(a).filter(|x| x.1 < u32::MAX / 2) { let z = &g.blocks[*p as usize].lines[*q as usize]; if let I::At(_, o, w) = &z.i { if is(z) && w.is_empty() { needs.insert((*o, t.size())); } } } } } } }
    // What a function and its code both begin with is what everything begins with that is cleaned up. What says which kind it is stays the same.
    let fields = |n: &str| -> Vec<(i64, u64, String, u32)> { layout(m, n.trim_start_matches("struct.")) }; let (a, b) = (fields(&holder), code.as_ref().map_or(vec![], |c| fields(c))); let both: Vec<&(i64, u64, String, u32)> = a.iter().zip(&b).take_while(|(x, y)| x.0 == y.0 && x.1 == y.1 && x.2 == y.2).map(|x| x.0).collect(); let starts = |l: &[(i64, u64, String, u32)]| both.len() > 1 && l.len() >= both.len() && both.iter().zip(l).all(|(x, y)| x.0 == y.0 && x.2 == y.2);
    let head: Vec<(i64, u64)> = both.iter().filter(|x| !s.code.same.contains_key(&(x.0 as u32, x.1 as u32))).map(|x| (x.0, x.1)).collect();
    let mut things = vec![]; for (o, _, _, t) in b.iter().filter(|x| needs.contains(&(x.0, 8))) { let Some(e) = target(m, *t) else { continue }; let n = tag(m.info(e), "size").and_then(|s| s.parse::<u64>().ok()).unwrap_or(0) / 8; if n == 0 { continue; } let mut l = vec![]; pointers(m, e, 0, &mut l); for (p, t) in l { if target(m, t).is_some_and(|t| starts(&members(m, t))) && !things.contains(&(*o, n, p)) { things.push((*o, n, p)); } } }
    let mut links: BTreeSet<(u64, i64)> = BTreeSet::new(); if let Some(any) = b.first().filter(|_| !head.is_empty()).and_then(|x| target(m, x.3)) { let is = |t: u32| target(m, t).is_some_and(|x| x == any || target(m, x) == Some(any)); fn go(m: &Module, t: u32, at: i64, is: &dyn Fn(u32) -> bool, out: &mut Vec<i64>) { for (o, _, _, t) in members(m, t) { if is(t) { out.push(at + o); } else if tag(m.info(plain(m, t)), "tag") == Some("DW_TAG_structure_type") { go(m, plain(m, t), at + o, is, out); } } }
        for (t, s) in &m.meta { if s.starts_with("!DICompositeType(tag: DW_TAG_structure_type") && !s.contains("DIFlagFwdDecl") { let n = tag(s, "size").and_then(|x| x.parse::<u64>().ok()).unwrap_or(0) / 8; let mut l = vec![]; if n <= 1 << 16 { go(m, *t, 0, &is, &mut l); } links.extend(l.into_iter().map(|o| (n, o))); } } } let links: Vec<_> = links.into_iter().collect();
    let runs = s.runs.and_then(|l| l.into_iter().min_by_key(|x| x.len())).unwrap_or_default();
    let most = |h: &BTreeMap<i64, usize>| { let n: usize = h.values().sum(); h.iter().filter(|x| *x.1 * 20 > n).map(|x| *x.0).collect::<Vec<_>>() };
    Ok(Doors { load, state, rest, holder: s.holder, code: s.code, at: most(&s.at), up: most(&s.up), down: most(&s.down), makes: makes.into_iter().collect(), needs: needs.into_iter().collect(), start: s.start, head, things, links, runs, after })
}
/// What the interpreter does right after it put `v` into `h`: conditions about the two, and a call that is given both.
fn follow(m: &Module, g: &Fun, d: &HashMap<u32, (u32, u32)>, b: usize, k: usize, h: &Op, v: &Op, state: &str) -> Option<After> {
    fn calc(g: &Fun, d: &HashMap<u32, (u32, u32)>, h: &Op, v: &Op, o: &Op, out: &mut Vec<Do>) -> Option<usize> {
        match (o, h, v) { (Op::R(a), Op::R(b), _) if a == b => return Some(0), (Op::R(a), _, Op::R(b)) if a == b => return Some(1), _ => {} }
        let r = match o { Op::K(k) => { let K::Int(n) = &**k else { if matches!(**k, K::Zero) { out.push(Do::Num(Ty::Int(8), 0)); return Some(out.len() + 1); } return None }; out.push(Do::Num(Ty::Int(8), *n)); return Some(out.len() + 1); } Op::R(r) => r, _ => return None }; let (b, l) = d.get(r).filter(|x| x.1 < u32::MAX / 2)?;
        let x = match &g.blocks[*b as usize].lines[*l as usize].i { I::Load(t, a) => { let (p, o) = match a { Op::R(r) => match d.get(r).filter(|x| x.1 < u32::MAX / 2).map(|(b, l)| &g.blocks[*b as usize].lines[*l as usize].i) { Some(I::At(p, o, w)) if w.is_empty() => (p.clone(), *o), _ => (a.clone(), 0) }, _ => return None }; Do::Read(calc(g, d, h, v, &p, out)?, o, t.clone()) } I::Bin(o, t, a, b) => { let (a, b) = (calc(g, d, h, v, a, out)?, calc(g, d, h, v, b, out)?); Do::Bin(*o, t.clone(), a, b) } I::Cmp(o, t, a, b) => { let (a, b) = (calc(g, d, h, v, a, out)?, calc(g, d, h, v, b, out)?); Do::Cmp(*o, t.clone(), a, b) } I::Cast(o, t, a, u) => { let a = calc(g, d, h, v, a, out)?; Do::Cast(*o, t.clone(), a, u.clone()) } _ => return None };
        out.push(x); Some(out.len() + 1)
    }
    let same = |a: &Op, b: &Op| matches!((a, b), (Op::R(a), Op::R(b)) if a == b); let mut todo = vec![(b, k + 1, vec![])]; let mut n = 0;
    while let Some((b, k, when)) = todo.pop() { n += 1; if n > 12 { break; } let x = &g.blocks[b];
        for l in &x.lines[k..] { if let I::Call(_, f, a) = &l.i { if let (Some(f), true, true) = (sym(f), a.iter().any(|x| same(&x.1, h)), a.iter().any(|x| same(&x.1, v))) { let of = kinds(m, &m.funs[*m.of.get(f)?]); let args = a.iter().enumerate().map(|(i, x)| if same(&x.1, h) { Some(Arg::Holder) } else if same(&x.1, v) { Some(Arg::Value) } else if of.get(i).is_some_and(|k| k == state) { Some(Arg::State) } else { None }).collect::<Option<Vec<_>>>()?; return Some(After { when, call: f.into(), args }); } break; } }
        match &x.end { Some(End::Go(b)) => todo.push((*b as usize, 0, when)), Some(End::If(c, p, q)) => { let mut l = vec![]; if calc(g, d, h, v, c, &mut l).is_some() { for (b, yes) in [(*p, true), (*q, false)] { let mut w = when.clone(); w.push((l.clone(), yes)); todo.push((b as usize, 0, w)); } } } _ => {} } }
    None
}

/// Writes the interpreter down again, with the doors in it. What the doors open to is in rust/inside.
pub fn build(text: &str, m: &Module, f: &Facts, d: &Doors) -> String {
    let mut l: Vec<String> = text.lines().map(|s| s.to_string()).collect(); let off = *f.fields.last().unwrap();
    let named = |g: &Fun, o: &Op| match o { Op::R(r) => { let n = &g.names[*r as usize]; if n.bytes().all(|c| c.is_ascii_alphanumeric() || b"_.$-".contains(&c)) { format!("%{n}") } else { format!("%{n:?}") } } _ => "null".into() }; let mut more: HashMap<usize, String> = HashMap::new(); let n = std::cell::Cell::new(0); let new = || { n.set(n.get() + 1); format!("%midair.{}", n.get()) };
    for p in &f.by { let g = &m.funs[p.0 as usize]; let y = &g.blocks[p.1 as usize].lines[p.2 as usize]; let I::Load(_, a) = &y.i else { continue }; let to = named(g, &Op::R(y.to.unwrap())); let v = new(); let s = &mut l[y.row as usize]; *s = s.replacen(&format!("{to} ="), &format!("{v} ="), 1); s.push_str(&format!("\n  {to} = call ptr @midair_in(ptr {}, ptr {v})", named(g, a))); }
    for (p, state) in &d.rest { let g = &m.funs[p.0 as usize]; let y = &g.blocks[p.1 as usize].lines[p.2 as usize]; more.insert(y.row as usize, format!("  call void @midair_rest(ptr {})", named(g, state))); }
    // Whatever `load` is given is kept, so that it can be called again.
    let g = &m.funs[d.load]; let ty = |t: &Ty| match t { Ty::Ptr => "ptr".into(), Ty::Int(n) => format!("i{n}"), Ty::F64 => "double".into(), Ty::F32 => "float".into(), t => panic!("{t:?}") }; let at = g.blocks[0].lines.iter().find(|x| !matches!(x.i, I::Room(..))).map_or(g.blocks[0].row, |x| x.row) as usize; let mut s = String::new(); for (i, p) in g.params.iter().enumerate() { s.push_str(&format!("  store {} {}, ptr @midair_arg{i}\n", ty(&p.0), named(g, &Op::R(p.1)))); } s.push_str("  call void @midair_load()"); more.insert(at, s);
    for (i, s) in more { let old = std::mem::take(&mut l[i]); l[i] = s + "\n" + &old; }
    // What the compiler concluded about functions holds no longer now that there is more in them; it will find out again.
    let gone = ["noinline", "nofree", "norecurse", "nosync", "readnone", "readonly", "writeonly", "nocapture"]; for s in &mut l { if s.starts_with("attributes ") { if s.contains("nocallback") { continue; } if let Some(a) = s.find("memory(") { let b = s[a..].find(')').unwrap() + a + 1; s.replace_range(a..b, ""); } for w in gone { *s = s.replace(&format!(" {w} "), " "); } } else if s.starts_with("define") || s.contains("call ") { for w in &gone[4..] { *s = s.replace(&format!(" {w} "), " "); } } for (o, _) in OPENERS { if s.contains(&format!("@{o}")) { for e in ["(", ",", ")", " "] { *s = s.replace(&format!("@{o}{e}"), &format!("@midair_{o}{e}")); } } } }
    let head = &l[g.row as usize]; let cc = ["fastcc", "coldcc", "ccc"].iter().find(|c| head.contains(&format!(" {c} "))).unwrap_or(&""); let mut s = String::from("\n@midair_flag = external global i32\ndeclare ptr @midair_enter(ptr, ptr)\ndeclare void @midair_pause(ptr)\ndeclare void @midair_load()\n");
    s.push_str("define internal ptr @midair_in(ptr %a, ptr %v) alwaysinline { %f = load i32, ptr @midair_flag\n %c = icmp eq i32 %f, 0\n br i1 %c, label %no, label %yes, !prof !{!\"branch_weights\", i32 100000, i32 1}\nno:\n ret ptr %v\nyes:\n %w = call ptr @midair_enter(ptr %a, ptr %v)\n ret ptr %w\n}\n");
    s.push_str("define internal void @midair_rest(ptr %a) alwaysinline { %f = load i32, ptr @midair_flag\n %c = icmp eq i32 %f, 0\n br i1 %c, label %no, label %yes, !prof !{!\"branch_weights\", i32 100000, i32 1}\nno:\n ret void\nyes:\n call void @midair_pause(ptr %a)\n ret void\n}\n");
    let mut a = vec![]; let mut b = String::new(); for (i, p) in g.params.iter().enumerate() { let t = ty(&p.0); s.push_str(&format!("@midair_arg{i} = global {t} {}\n", if t == "ptr" { "null" } else if t.starts_with('i') { "0" } else { "0.0" })); b.push_str(&format!(" %a{i} = load {t}, ptr @midair_arg{i}\n")); a.push(format!("{t} %a{i}")); }
    let ret = match &g.ret { Ty::Void => "void".to_string(), t => ty(t) }; s.push_str(&format!("define void @midair_again() {{\n{b} {}call {cc} {ret} @{}({})\n ret void\n}}\n", if ret == "void" { "" } else { "%r = " }, g.name, a.join(", "))); s.push_str(&format!("@midair_args = constant [{} x ptr] [{}]\n@midair_state = alias ptr, ptr @midair_arg{}\n", a.len() + 1, (0..a.len()).filter(|i| a[*i].starts_with("ptr")).map(|i| format!("ptr @midair_arg{i}")).chain((0..=a.iter().filter(|x| !x.starts_with("ptr")).count()).map(|_| "ptr null".into())).collect::<Vec<_>>().join(", "), d.state));
    s.push_str("define void @midair_after(ptr %h, ptr %v) {\n"); if let Some(p) = &d.after { for (k, (l, yes)) in p.when.iter().enumerate() { let nm = |i: usize| match i { 0 => "%h".to_string(), 1 => "%v".into(), i => match &l[i - 2] { Do::Num(_, n) => n.to_string(), _ => format!("%c{k}.{i}") } }; let last = l.len() + 1; for (i, x) in l.iter().enumerate() { let to = nm(i + 2); match x { Do::Num(..) => {} Do::Read(p, o, t) => s.push_str(&format!(" {to}.p = getelementptr i8, ptr {}, i64 {o}\n {to} = load {}, ptr {to}.p\n", nm(*p), ty(t))), Do::Bin(o, t, a, b) => s.push_str(&format!(" {to} = {} {} {}, {}\n", format!("{o:?}").to_lowercase(), ty(t), nm(*a), nm(*b))), Do::Cmp(o, t, a, b) => s.push_str(&format!(" {to} = icmp {} {} {}, {}\n", format!("{o:?}").to_lowercase(), ty(t), nm(*a), nm(*b))), Do::Cast(o, t, a, u) => s.push_str(&format!(" {to} = {} {} {} to {}\n", format!("{o:?}").to_lowercase(), ty(t), nm(*a), ty(u))) } } s.push_str(&format!(" br i1 {}, label {}, label {}\ny{k}:\n", nm(last), if *yes { format!("%y{k}") } else { "%no".into() }, if *yes { "%no".into() } else { format!("%y{k}") })); }
        let f = &m.funs[m.of[&p.call]]; let cc = if l[f.row as usize].contains(" fastcc ") { "fastcc " } else { "" }; let r = match &f.ret { Ty::Void => "void".to_string(), t => ty(t) }; s.push_str(&format!(" %s = load ptr, ptr @midair_state\n {}call {cc}{r} @{}({})\n br label %no\nno:\n", if r == "void" { "" } else { "%r = " }, p.call, p.args.iter().map(|a| match a { Arg::Holder => "ptr %h", Arg::Value => "ptr %v", Arg::State => "ptr %s" }).collect::<Vec<_>>().join(", "))); } s.push_str(" ret void\n}\n");
    let kind = |k: &Kind| k.same.iter().map(|(a, b)| format!("{}:{}:{b}", a.0, a.1)).collect::<Vec<_>>().join(","); let nums = |l: &[i64]| l.iter().map(|x| x.to_string()).collect::<Vec<_>>().join(","); let facts = format!("holder {off}\nway {}\nholders {}\ncodes {}\nat {}\nup {}\ndown {}\nmakes {}\nneeds {}\nstart {}\nhead {}\nthings {}\nlinks {}\nruns {}\n", nums(&f.fields[..f.fields.len() - 1]), kind(&d.holder), kind(&d.code), nums(&d.at), nums(&d.up), nums(&d.down), nums(&d.makes), d.needs.iter().map(|x| format!("{}:{}", x.0, x.1)).collect::<Vec<_>>().join(","), d.start, d.head.iter().map(|x| format!("{}:{}", x.0, x.1)).collect::<Vec<_>>().join(","), d.things.iter().map(|x| format!("{}:{}:{}", x.0, x.1, x.2)).collect::<Vec<_>>().join(","), d.links.iter().map(|x| format!("{}:{}", x.0, x.1)).collect::<Vec<_>>().join(","), nums(&d.runs));
    s.push_str(&format!("@midair_facts = constant [{} x i8] c\"{}\\00\"\n", facts.len() + 1, facts.replace('\n', "\\0A"))); let mut out = l.join("\n"); out.push_str(&s); out
}
pub fn show_doors(m: &Module, d: &Doors) { println!("{} loads a file and runs it; its state is what it is given as number {}", m.funs[d.load].name, d.state); println!("it can be called again before: {}", d.rest.iter().map(|p| place(m, p.0)).collect::<Vec<_>>().join(", ")); println!("a function starts with {:?} ({} seen)\nits code with {:?} ({} seen)", d.holder.same, d.holder.seen, d.code.same, d.code.seen); println!("a call keeps its place at {:?}, its caller at {:?}, whom it calls at {:?}", d.at, d.up, d.down); println!("making a function reads {:?} of the code, running it {:?}", d.makes, d.needs); println!("lists of its own: {:?}; from a call to its function: {:?}", d.links, d.runs); println!("everything starts with {:?}; the code leads to such things at {:?}", d.head, d.things); println!("after putting code into a function: {:?}", d.after); }
