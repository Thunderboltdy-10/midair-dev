//! What code does behind the back of its types, as the compiler's own simple form of the program shows it (`lang/ir.js`
//! writes it down next to a build that is put aside). A language that allows a pointer to nothing in particular to become a
//! pointer to anything says nothing about that in the finished program. Here it is only found out which function and which
//! type of a build is meant. A changed function nothing is known about may do anything.
use crate::fast::*;
use crate::lang;
use crate::read::*;

/// What one function takes out of pointers that do not say it, and what it hides behind such ones.
#[derive(Default)] struct Row { name: Word, spot: u64, any: bool, lost: bool, digs: Vec<u32>, hides: Vec<u32>, refs: Vec<u32> }
/// The types of a build by the names no other type has: exactly, and without what two compilers count differently.
#[derive(Default)] pub struct Unique { pub exact: Map<u64, u32>, pub loose: Vec<(u64, u32)> }
/// For each function of the new build what it digs out and hides, and what is dug out and hidden anywhere, before or now.
#[derive(Default)] pub struct Casts { pub on: bool, of: Map<u32, Found>, /** No evidence at all. */ pub dark: Set<u32>, pub dug: Vec<u32>, pub hidden: Vec<u32>, /** Something may be dug out that nobody knows of. */ pub unsure: bool, pub missing: Vec<Word> }
#[derive(Default, Clone)] pub struct Found { pub digs: Vec<u32>, pub hides: Vec<u32>, pub any: bool }

/// Where something is written: a file is the same if its last name and its content are.
fn spot(file: &str, line: u32) -> u64 { let (name, sum) = file.rsplit_once('|').unwrap_or((file, "")); print(format!("{}|{sum}|{line}", name.rsplit(['/', '\\']).next().unwrap_or("").to_ascii_lowercase()).as_bytes(), 2) }
/// The rows of one build, with its types as the numbers of `n`. Whatever `n` has no type for cannot be another one there.
fn rows(t: &str, n: &Unique) -> Vec<Row> {
    let mut types: Vec<Vec<u32>> = vec![]; let mut l: Vec<Row> = vec![]; for x in t.lines() { let v: Vec<&str> = x.split('\t').collect(); match v[..] {
        ["t", name] => { let mut l: Vec<u32> = n.exact.get(&print(name.as_bytes(), 1)).copied().into_iter().collect(); if let Some(m) = lang::loosely(name) { let h = print(m.as_bytes(), 1); let i = n.loose.partition_point(|x| x.0 < h); l.extend(n.loose[i..].iter().take_while(|x| x.0 == h).map(|x| x.1)); } types.push(l); }
        ["f", name, _, file, line, flags, digs, hides, ups, refs] => { let all = |s: &str| -> Vec<u32> { let mut l: Vec<u32> = s.split(' ').filter_map(|x| x.split('>').next()?.parse::<usize>().ok()).flat_map(|i| types[i].iter().copied()).collect(); l.sort_unstable(); l.dedup(); l };
            l.push(Row { name: word(name), spot: spot(file, line.parse().unwrap_or(0)), any: flags.contains('*'), lost: flags.contains('?'), digs: all(digs), hides: all(&format!("{hides} {ups}")), refs: refs.split(' ').filter_map(|x| x.parse().ok()).collect() }); }
        _ => {} } } l
}
/// Which rows belong to each function of a build. The linker's name is exact. What has none, because only its own file can see it, is all that is written at its place.
fn whose(b: &Build, rows: &[Row]) -> Map<u32, Vec<u32>> {
    /* some have no place either, only what they do */ let ends = |s: &str| -> Vec<u32> { rows.iter().enumerate().filter(|(_, r)| text(r.name).starts_with(s)).map(|x| x.0 as u32).collect() }; let same = |w: &str| lang::loosely(w).map_or_else(|| word(w), |x| word(&x)); let mut by: Map<Word, Vec<u32>> = Map::default(); let mut at: Map<u64, Vec<u32>> = Map::default(); for (i, r) in rows.iter().enumerate() { by.entry(same(text(r.name))).or_default().push(i as u32); at.entry(r.spot).or_default().push(i as u32); }
    let mut of: Map<u32, Vec<u32>> = Map::default(); for (a, w) in &b.publics { let l = by.get(&same(text(*w))).or_else(|| lang::also(text(*w)).and_then(|x| by.get(&same(&x)))); if let Some(l) = l { of.entry(*a).or_default().extend(l); } }
    let known: Set<u32> = b.publics.iter().map(|x| x.0).collect(); for f in b.funcs.iter().filter(|f| b.loose.contains(&f.at) && !(f.open && known.contains(&f.at))) { let l = match at.get(&spot(text(f.file), f.line)) { Some(l) => l.clone(), None => lang::prepares(text(f.name)).map(ends).unwrap_or_default() }; if !l.is_empty() { of.entry(f.at).or_default().extend(l); } }
    for l in of.values_mut() { l.sort_unstable(); l.dedup(); } of
}
impl Casts {
    pub fn new(o: &Build, n: &Build) -> Casts {
        let mut c = Casts { on: !o.loose.is_empty() || !n.loose.is_empty(), ..Default::default() }; if !c.on { return c; } for (b, new) in [(o, false), (n, true)] {
            let rows = b.casts.as_deref().map(|t| rows(t, &n.unique)).unwrap_or_default(); let of = whose(b, &rows); /* the kinds of function a row became */ let mut real: Vec<Vec<u32>> = vec![vec![]; rows.len()]; for f in &b.funcs { for r in of.get(&f.at).into_iter().flatten() { real[*r as usize].push(f.ty); } }
            for r in &rows { c.dug.extend(&r.digs); c.hidden.extend(&r.hides); c.unsure |= r.lost; }
            for f in b.funcs.iter().filter(|f| b.loose.contains(&f.at) && !lang::piece(text(f.name))) { let Some(l) = of.get(&f.at) else { c.unsure = true; if new { c.dark.insert(f.at); } if f.name != nameless() { c.missing.push(f.name); } continue; }; if !new { continue; }
                // What was built into it is a part of it: whatever has no code of its own, or is said to be in here.
                let inside: Set<u32> = b.list(f.inside).iter().copied().collect(); let mut seen: Set<u32> = l.iter().copied().collect(); let mut work = l.clone(); let e = c.of.entry(f.at).or_default(); while let Some(r) = work.pop() { let r = &rows[r as usize]; e.digs.extend(&r.digs); e.hides.extend(&r.hides); e.any |= r.any; if r.lost { c.dark.insert(f.at); }
                    for g in &r.refs { if !seen.contains(g) && (real[*g as usize].is_empty() || real[*g as usize].iter().any(|t| *t == 0 || inside.contains(t))) { seen.insert(*g); work.push(*g); } } } } }
        for l in [&mut c.dug, &mut c.hidden].into_iter().chain(c.of.values_mut().flat_map(|f| [&mut f.digs, &mut f.hides])) { l.sort_unstable(); l.dedup(); } c.missing.sort_unstable(); c.missing.dedup(); c
    }
    pub fn get(&self, at: u32) -> Option<&Found> { self.of.get(&at) }
}
