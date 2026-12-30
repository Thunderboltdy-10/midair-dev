//! Finds out how an interpreter works by reading it and watching it: where its instructions are carried out, and how it gets
//! from a function that a program holds to the code of that function. Nothing in here knows any language.
use crate::ir::*;
use crate::run::{From, Machine, Place, Trace};
use std::collections::{HashMap, HashSet};
use std::sync::Arc as Rc;

/// Who gives each value inside one function.
pub fn defs(f: &Fun) -> HashMap<u32, (u32, u32)> { let mut d = HashMap::new(); for (b, x) in f.blocks.iter().enumerate() { for (l, y) in x.lines.iter().enumerate() { if let Some(r) = y.to { d.insert(r, (b as u32, l as u32)); } } for (k, p) in x.phis.iter().enumerate() { d.insert(p.0, (b as u32, u32::MAX - k as u32)); } } d }

/// The place where the interpreter chooses what to do for an instruction: of all places with many ways, the one that went most of them.
pub fn heart(m: &Module, t: &Trace) -> Option<(u32, u32)> { t.forks.iter().filter(|(h, _)| !fetches(m, **h).is_empty()).max_by_key(|(_, w)| { let n: u64 = w.values().sum(); w.len() as u64 * w.len() as u64 * (64 - n.leading_zeros() as u64) }).map(|x| *x.0) }

/// Which steps read the instruction that is chosen by. A read from a fixed table only translates: what is looked up in it counts.
pub fn fetches(m: &Module, at: (u32, u32)) -> HashSet<Place> {
    let f = &m.funs[at.0 as usize]; let d = defs(f); let mut out = HashSet::new(); let mut seen = HashSet::new();
    let mut todo = vec![match &f.blocks[at.1 as usize].end { Some(End::Switch(_, v, ..)) | Some(End::Jump(v, _)) => v.clone(), _ => return out }];
    while let Some(o) = todo.pop() {
        let Op::R(r) = o else { continue }; if !seen.insert(r) { continue; } let Some((b, l)) = d.get(&r) else { continue }; if *l > u32::MAX / 2 { todo.extend(f.blocks[*b as usize].phis[(u32::MAX - *l) as usize].2.iter().map(|x| x.0.clone())); continue; }
        let mut i = f.blocks[*b as usize].lines[*l as usize].i.clone();
        if let I::Load(_, a) = &i { let table = match a { Op::R(a) => match d.get(a) { Some((b, l)) if *l < u32::MAX / 2 => match &f.blocks[*b as usize].lines[*l as usize].i { I::At(Op::R(_), ..) => None, I::At(_, _, l) => Some(l.iter().map(|x| x.2.clone()).collect::<Vec<_>>()), _ => None }, _ => None }, _ => Some(vec![]) }; match table { Some(l) => todo.extend(l), None => { out.insert((at.0, *b, *l)); } } continue; }
        if !matches!(i, I::Call(..)) { i.each(&mut |_, o| todo.push(o.clone())); }
    }
    out
}

/// One step of the way from a held function to its code: the field at `off` of the object at `object` was read, and gave `value`.
#[derive(Clone, Debug)]
pub struct Link { pub object: u64, pub off: i64, pub value: u64, pub by: Place, pub step: u64 }
/// One run of one function of the program: the way to its code, from the code outwards.
#[derive(Clone, Debug)]
pub struct Call { pub run: u32, pub before: u64, pub step: u64, pub depth: u32, pub start: i64, pub way: Vec<Link> }
/// Follows which functions a program carries out, instruction by instruction. A call begins with reading where its code is. Whatever leads
/// back to that very read belongs to that call, however often it was put away and taken out again: a function that called another one and
/// goes on, or one that was paused.
#[derive(Default)]
pub struct Follow { before: u64, known: HashMap<u32, (u32, u64)>, /** The call that is running now, and its code. */ pub now: (u32, u64) }
impl Follow {
    /// A call, if this instruction is the first of one.
    pub fn next(&mut self, t: &Trace, (step, depth, mark, off): (u64, u32, u32, i64)) -> Option<Call> {
        let before = std::mem::replace(&mut self.before, step); let plain = |mut n: u32| { while let Some(From::Same { of, .. }) = t.from.get(n as usize) { n = *of; } n };
        let mut n = plain(mark); loop { if let Some(k) = self.known.get(&n) { self.now = *k; self.known.insert(mark, self.now); return None; } match t.from.get(n as usize) { Some(From::Read { was, .. }) => n = plain(*was), _ => break } }
        // What was read since the instruction before belongs to the call. Of a value that was copied on the way, the first place it was read from counts.
        let (mut m, mut way, mut entry) = (mark, vec![], 0); while way.len() < 8 { let mut n = plain(m); let mut best = None; while let Some(From::Read { base, off, was, value, step, by, .. }) = t.from.get(n as usize) { if *step <= before { break; } best = Some(Link { object: t.value(*base), off: *off, value: *value, by: *by, step: *step }); if way.is_empty() { entry = n; } m = *base; n = plain(*was); } let Some(l) = best else { break }; way.push(l); }
        let code = way.first().map_or(t.value(mark), |l| l.value); self.now = (if entry != 0 { entry } else { mark }, code); self.known.insert(self.now.0, self.now); self.known.insert(mark, self.now);
        (!way.is_empty()).then(|| Call { run: self.now.0, before, step, depth, start: (t.value(mark) as i64).wrapping_add(off).wrapping_sub(code as i64), way })
    }
}
pub fn calls(t: &Trace) -> Vec<Call> { let mut f = Follow::default(); t.fetched.iter().filter_map(|x| f.next(t, *x)).collect() }

/// What was found out about an interpreter. All of it comes from its own code and from watching it run programs.
#[derive(Clone, Debug)]
pub struct Facts {
    pub heart: (u32, u32), pub ways: usize, pub fetch: HashSet<Place>,
    /// The fields from a function that a program holds to its code, from the code outwards. Replacing the last one replaces the function
    /// everywhere at once, whoever holds it.
    pub fields: Vec<i64>, pub by: Vec<Place>,
    /// Steps that read the last field again in the middle of a call. After a swap they would give a running call something of the new version.
    pub again: Vec<Place>,
    pub calls: usize,
}
/// Learns from one run. The fields: what every call goes through, at the same distance each time, and what never changes its value. A slot
/// where a program keeps whatever it is about to call is used for one function after another, which is how it can be told apart.
pub fn learn(m: Module, args: &[&str]) -> Result<(Facts, Machine), String> { let (x, r) = watch(m.clone(), args, HashSet::new())?; r?; let c = chooses(&x)?; drop(x); more(m, args, c) }
/// Where the instructions are chosen, how many kinds of them there were, and which steps read them.
pub fn chooses(x: &Machine) -> Result<((u32, u32), usize, HashSet<Place>), String> { let t = x.trace.as_ref().unwrap(); let heart = heart(&x.m, t).ok_or("no place that chooses between instructions")?; Ok((heart, t.forks[&heart].len(), fetches(&x.m, heart))) }
/// Learns the rest from a second run.
pub fn more(m: Module, args: &[&str], (heart, ways, fetch): ((u32, u32), usize, HashSet<Place>)) -> Result<(Facts, Machine), String> {
    let (x, r) = watch(m, args, fetch.clone())?; r?; let t = x.trace.as_ref().unwrap(); let mut go = Follow::default(); let mut ends: HashMap<u32, u64> = HashMap::new(); let l: Vec<Call> = t.fetched.iter().filter_map(|f| { let c = go.next(t, *f); ends.insert(go.now.0, f.0); c }).collect(); if l.is_empty() { return Err("no calls seen".into()); }
    let l: Vec<Call> = l.into_iter().filter(|c| !x.fixed(c.way[0].value)).collect(); // what is in the interpreter's own data belongs to it, not to a program
    let mut kinds: HashMap<Vec<i64>, usize> = HashMap::new();
    for n in 1..7 {
        let mut holds: HashMap<i64, HashMap<u64, (u64, bool)>> = HashMap::new(); for c in &l { if let Some(w) = c.way.get(n - 1) { let e = holds.entry(w.off).or_default().entry(w.object).or_insert((w.value, false)); if e.0 != w.value { e.1 = true; } } }
        let slot = |o: i64| { let h = &holds[&o]; h.values().filter(|x| x.1).count() * 4 > h.len() }; // memory is used again for other things, so one now and then says nothing
        for c in &l { if c.way.len() >= n && !slot(c.way[n - 1].off) && (n == 1 || kinds.contains_key(&sig(&c.way[..n - 1]))) { *kinds.entry(sig(&c.way[..n])).or_default() += 1; } }
    }
    if std::env::var("WHY").is_ok() { let mut l: Vec<_> = kinds.iter().collect(); l.sort_by_key(|x| (x.0.len(), std::cmp::Reverse(*x.1))); for (k, n) in l.iter().take(40) { eprintln!("{n:5} {k:?}"); } }
    // As far out as most calls agree.
    let mut fields: Vec<i64> = vec![]; while let Some((k, _)) = kinds.iter().filter(|(k, n)| k.len() == fields.len() + 1 && k.starts_with(&fields) && **n * 2 > l.len()).max_by_key(|x| x.1) { fields = k.clone(); } if fields.is_empty() { return Err("calls have no field in common".into()); }
    let n = fields.len(); let l: Vec<Call> = l.into_iter().filter(|c| sig(&c.way).starts_with(&fields)).collect(); let mut by: Vec<Place> = l.iter().map(|c| c.way[n - 1].by).collect::<HashSet<_>>().into_iter().collect(); by.sort();
    // For each function that was called through this field: from when until when each call ran, and when a new one was being started.
    let mut of: HashMap<(u64, u64), (Vec<(u64, u64)>, Vec<(u64, u64)>)> = HashMap::new(); for c in &l { let w = &c.way[n - 1]; let e = of.entry((w.object.wrapping_add(w.off as u64), w.value)).or_default(); e.0.push((c.step, ends[&c.run])); e.1.push((c.before, c.step)); }
    let mut again = HashSet::new(); for f in &t.from { if let From::Read { base, off, step, by, value, .. } = f { if let Some((runs, starts)) = of.get(&(t.value(*base).wrapping_add(*off as u64), *value)) { if runs.iter().any(|r| *step > r.0 && *step < r.1) && !starts.iter().any(|s| *step > s.0 && *step <= s.1) { again.insert(*by); } } } }
    let mut again: Vec<Place> = again.into_iter().collect(); again.sort(); let calls = l.len(); Ok((Facts { heart, ways, fetch, fields, by, again, calls }, x))
}
fn sig(l: &[Link]) -> Vec<i64> { l.iter().map(|l| l.off).collect() }

pub fn watch(m: Module, args: &[&str], fetch: HashSet<Place>) -> Result<(Machine, Result<u64, String>), String> { let mut x = Machine::new(m)?; x.trace = Some(Box::new(Trace { fetch, ..Default::default() })); let r = x.main(args); Ok((x, r)) }
/// Every step in the whole interpreter that could read a held function's way to its code, run or not. The compiler wrote down for each
/// read which field of which structure it is; it relies on that itself when it moves reads around. The second list: reads that it knows
/// nothing about, of the right size and at the right distance, or at one that depends on values.
pub fn readers(m: &Module, f: &Facts) -> (String, Vec<Place>, Vec<Place>) {
    let line = |p: &Place| &m.funs[p.0 as usize].blocks[p.1 as usize].lines[p.2 as usize]; let off = *f.fields.last().unwrap(); let tag = |n: u32| -> Option<(u32, i64)> { let s = m.info(n).trim_start_matches("!{"); let mut it = s.split(", "); let a = it.next()?.strip_prefix('!')?.parse().ok()?; it.next()?; Some((a, it.next()?.trim_end_matches('}').strip_prefix("i64 ")?.parse().ok()?)) };
    // Where the address of a read comes from: how far from which structure, if it says so.
    let from = |g: &Fun, d: &HashMap<u32, (u32, u32)>, a: &Op| -> Option<(Option<Rc<str>>, Option<i64>)> { let Op::R(r) = a else { return None }; Some(match d.get(r) { Some((b, l)) if *l < u32::MAX / 2 => { let y = &g.blocks[*b as usize].lines[*l as usize]; match &y.i { I::At(_, o, v) => (y.of.clone(), v.is_empty().then_some(*o)), _ => (None, Some(0)) } } _ => (None, Some(0)) }) };
    let mut own: HashSet<(u32, i64)> = HashSet::new(); let mut called: HashSet<Rc<str>> = HashSet::new(); for p in &f.by { let y = line(p); if let Some(t) = tag(y.field) { if t.1 != 0 || off == 0 { own.insert(t); } } if let I::Load(_, a) = &y.i { let g = &m.funs[p.0 as usize]; if let Some((Some(s), Some(o))) = from(g, &defs(g), a) { if o == off { called.insert(s); } } } }
    let what = called.iter().map(|s| format!("{s}+{off}")).collect::<Vec<_>>().join(", ");
    let (mut sure, mut maybe) = (vec![], vec![]); for (i, g) in m.funs.iter().enumerate() { let d = defs(g); for (b, x) in g.blocks.iter().enumerate() { for (l, y) in x.lines.iter().enumerate() {
        let I::Load(t, a) = &y.i else { continue }; if t.size() != 8 { continue; } let at = (i as u32, b as u32, l as u32); let Some((s, o)) = from(g, &d, a) else { continue }; let named = s.as_ref().is_some_and(|s| called.contains(s));
        if tag(y.field).is_some_and(|t| own.contains(&t)) || named && o == Some(off) { sure.push(at); } else if tag(y.field).is_some_and(|t| t.1 != 0 || m.info(t.0).matches(", ").count() > 2) || s.as_ref().is_some_and(|s| s.starts_with("struct.") && !named) {} else if o.is_none_or(|o| o == off) { maybe.push(at); }
    } } }
    (what, sure, maybe)
}

/// Tries the facts out on a program: two of its functions change places while it runs. `pick` names them by one call of each, counted
/// from the end of the program, the later one last; it happens as soon as that call is over.
/// Changing places instead of copying keeps every count of who holds what right, however a language cleans up. Gives how many calls went
/// through one of them afterwards, and how many of those carried out the other code.
pub fn swap(m: Module, fields: &[i64], fetch: &HashSet<Place>, args: &[&str], pick: (usize, usize)) -> Result<(usize, usize), String> {
    let n = fields.len(); type One = (u64, u64, u64); let of = move |c: &Call, f: &[i64], own: &[(u64, u64)]| -> Option<One> { let code = c.way[0].value; (sig(&c.way).starts_with(f) && !own.iter().any(|(a, n)| code >= *a && code < a + n)).then(|| (c.way[n - 1].object, c.way[n - 1].value, code)) };
    let count = { let (x, r) = watch(m.clone(), args, fetch.clone())?; r?; let own = x.own(); let l: Vec<One> = calls(x.trace.as_ref().unwrap()).iter().filter_map(|c| of(c, fields, &own)).collect(); if std::env::var("WHY").is_ok() { for (i, c) in l.iter().enumerate().skip(l.len().saturating_sub(50)) { eprintln!("call {} from the end: {:x}", l.len() - i, c.0); } } l.len() }; if count < pick.0.max(pick.1) { return Err(format!("only {count} calls")); }
    let mut x = Machine::new(m)?; x.trace = Some(Box::new(Trace { fetch: fetch.clone(), ..Default::default() })); let told = std::sync::Arc::new(std::cell::Cell::new((0, 0))); let tell = told.clone(); let (off, f, mut go) = (fields[n - 1] as u64, fields.to_vec(), Follow::default()); let (mut l, mut done, mut by): (Vec<One>, bool, u32) = (vec![], false, 0); let (p, q) = (count - pick.0, count - pick.1); let own = x.own();
    x.each = Some(Box::new(move |t| {
        let caller = go.now.0; if let Some(c) = go.next(t, *t.fetched.last().unwrap()) { if let Some(e) = of(&c, &f, &own) { if done { for (i, j) in [(p, q), (q, p)] { if e.0 == l[i].0 { let (a, b) = tell.get(); tell.set((a + 1, b + (e.2 == l[j].2) as usize)); } } } else { l.push(e); if l.len() == q + 1 { by = caller; } } } return vec![]; }
        if !done && l.len() > q { let (a, b) = (l[p], l[q]); if go.now.0 == by { // whoever called it goes on, so it is over
            done = true; return vec![(a.0.wrapping_add(off), b.1), (b.0.wrapping_add(off), a.1)]; } } vec![]
    }));
    x.main(args)?; Ok(told.get())
}
/// Where a step is, in the words of whoever wrote the interpreter.
pub fn place(m: &Module, p: Place) -> String { let f = &m.funs[p.0 as usize]; let d = f.blocks[p.1 as usize].lines.get(p.2 as usize).map_or(0, |l| l.dbg); format!("{}:{}", f.name, tag(m.info(d), "line").unwrap_or("?")) }
/// Facts, written down. `raw` is what `swap` reads; the rest is for people and says where in the interpreter's source something is.
pub fn write(m: &Module, f: &Facts) -> String {
    let (what, sure, maybe) = readers(m, f); let names = |l: &[Place]| { let mut n: Vec<String> = l.iter().map(|p| place(m, *p)).collect(); n.sort(); n.dedup(); format!("[{}]", n.iter().map(|s| format!("{s:?}")).collect::<Vec<_>>().join(",")) }; let nums = |l: &[i64]| l.iter().map(|x| x.to_string()).collect::<Vec<_>>().join(","); let p3 = |p: &Place| format!("{}.{}.{}", p.0, p.1, p.2);
    let mut fetch: Vec<Place> = f.fetch.iter().copied().collect(); fetch.sort(); let raw = format!("{};{}", nums(&f.fields), fetch.iter().map(p3).collect::<Vec<_>>().join(","));
    format!("{{\"instructions\":{:?},\"kinds\":{},\"fields\":[{}],\"field\":{what:?},\"calls\":{},\"start\":{},\"again\":{},\"can\":{},\"unknown\":{},\"raw\":{raw:?}}}\n", m.funs[f.heart.0 as usize].name, f.ways, nums(&f.fields), f.calls, names(&f.by), names(&f.again), names(&sure), names(&maybe))
}
pub fn parse(s: &str) -> Option<(Vec<i64>, HashSet<Place>)> { let (a, b) = s.trim().split_once(';')?; Some((a.split(',').map(|x| x.parse().ok()).collect::<Option<_>>()?, b.split(',').map(|p| { let mut i = p.split('.').map(|x| x.parse().ok()); Some((i.next()??, i.next()??, i.next()??)) }).collect::<Option<_>>()?)) }
pub fn show(m: Module, args: &[&str]) -> Result<(), String> {
    let (f, x) = learn(m, args)?; let h = &x.m.funs[f.heart.0 as usize]; let end = &h.blocks[f.heart.1 as usize]; println!("instructions are carried out in {} ({} kinds seen, read at {} places)", h.name, f.ways, f.fetch.len()); let _ = end;
    println!("{} calls seen; a held function is at {} from its code; a call reads that at {}", f.calls, f.fields.iter().rev().map(|o| format!("+{o}")).collect::<Vec<_>>().join(" -> "), f.by.iter().map(|p| place(&x.m, *p)).collect::<Vec<_>>().join(", "));
    println!("read again while a call is running: {}", if f.again.is_empty() { "never".into() } else { f.again.iter().map(|p| place(&x.m, *p)).collect::<Vec<_>>().join(", ") });
    let (what, sure, maybe) = readers(&x.m, &f); let names = |l: &[Place]| { let mut n: Vec<String> = l.iter().map(|p| place(&x.m, *p)).collect(); n.sort(); n.dedup(); n }; println!("{what}: {} steps can read it: {}", sure.len(), names(&sure).join(" ")); println!("and {} the compiler knows nothing about: {}", maybe.len(), names(&maybe).iter().take(12).cloned().collect::<Vec<_>>().join(" ")); Ok(())
}
