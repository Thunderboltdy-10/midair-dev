//! What code does behind the back of its types, as the compiler's own simple form of the program shows it (`lang/ir.js`
//! writes it down next to a build that is put aside). A language that allows a pointer to nothing in particular to become a
//! pointer to anything says nothing about that in the finished program. Here it is only found out which function and which
//! type of a build is meant. A changed function nothing is known about may do anything.
use crate::fast::*;
use crate::lang;
use crate::read::*;

/// One type that is hidden or taken out somewhere: what it is called, its numbers in the new build, whether the old build says
/// something about it too, and how it lies in memory in the old and in the new version as the second compiler sees it.
#[derive(Default)] pub struct Kind { pub name: Word, pub types: Vec<u32>, both: bool, shapes: [Vec<Word>; 2] }
/// What one function takes out of pointers that do not say it, and what it hides behind such ones, by the numbers of the kinds.
#[derive(Default)] struct Row { name: Word, spot: u64, any: bool, lost: bool, digs: Vec<u32>, hides: Vec<u32>, refs: Vec<u32> }
#[derive(Default, Clone)] pub struct Found { pub digs: Vec<u32>, pub hides: Vec<u32>, pub any: bool }
/// The types of a build by the names no other type has: exactly, and without what two compilers count differently.
#[derive(Default)] pub struct Unique { pub exact: Map<u64, u32>, pub loose: Vec<(u64, u32)> }
/// For each function of the new build what it digs out and hides, and what is dug out and hidden anywhere, before or now.
#[derive(Default)] pub struct Casts { pub on: bool, pub kinds: Vec<Kind>, of: Map<u32, Found>, /** What each function does itself, in both builds. */ does: [Map<u32, Vec<u32>>; 2], /** No evidence at all. */ pub dark: Set<u32>, pub dug: Vec<u32>, pub hidden: Vec<u32>, /** Something may be dug out that nobody knows of. */ pub unsure: bool, pub missing: Vec<Word> }

impl Unique {
    pub fn get(&self, name: &str, loose: Option<&str>) -> Vec<u32> { let mut l: Vec<u32> = self.exact.get(&print(name.as_bytes(), 1)).copied().into_iter().collect(); if let Some(m) = loose { let h = print(m.as_bytes(), 1); let i = self.loose.partition_point(|x| x.0 < h); l.extend(self.loose[i..].iter().take_while(|x| x.0 == h).map(|x| x.1)); } l.sort_unstable(); l.dedup(); l }
}
fn tidy<T: Ord>(mut l: Vec<T>) -> Vec<T> { l.sort_unstable(); l.dedup(); l }
/// Where something is written: a file is the same if its last name and its content are.
fn spot(file: &str, line: u32) -> u64 { let (name, sum) = file.rsplit_once('|').unwrap_or((file, "")); print(format!("{}|{sum}|{line}", name.rsplit(['/', '\\']).next().unwrap_or("").to_ascii_lowercase()).as_bytes(), 2) }
/// Which rows belong to each function of a build. The linker's name is exact. What has none, because only its own file can see it, is all that is written at its place.
fn whose(b: &Build, rows: &[Row]) -> Map<u32, Vec<u32>> {
    let same = |w: &str| lang::loosely(w).map_or_else(|| word(w), |x| word(&x)); let mut by: Map<Word, Vec<u32>> = Map::default(); let mut at: Map<u64, Vec<u32>> = Map::default(); for (i, r) in rows.iter().enumerate() { by.entry(same(text(r.name))).or_default().push(i as u32); at.entry(r.spot).or_default().push(i as u32); }
    let mut of: Map<u32, Vec<u32>> = Map::default(); for (a, w) in &b.publics { let l = by.get(&same(text(*w))).or_else(|| lang::also(text(*w)).and_then(|x| by.get(&same(&x)))); if let Some(l) = l { of.entry(*a).or_default().extend(l); } }
    // Some have no place either, only what they do.
    let ends = |s: &str| -> Vec<u32> { rows.iter().enumerate().filter(|(_, r)| text(r.name).starts_with(s)).map(|x| x.0 as u32).collect() }; let known: Set<u32> = b.publics.iter().map(|x| x.0).collect();
    for f in b.funcs.iter().filter(|f| b.loose.contains(&f.at) && !(f.open && known.contains(&f.at))) { let l = match at.get(&spot(text(f.file), f.line)) { Some(l) => l.clone(), None => lang::prepares(text(f.name)).map(ends).unwrap_or_default() }; if !l.is_empty() { of.entry(f.at).or_default().extend(l); } }
    of.into_iter().map(|(a, l)| (a, tidy(l))).collect()
}
impl Casts {
    pub fn new(o: &Build, n: &Build) -> Casts {
        let mut c = Casts { on: !o.loose.is_empty() || !n.loose.is_empty(), ..Default::default() }; if !c.on { return c; } let mut ids: Map<Word, u32> = Map::default(); let mut olds: Vec<bool> = vec![]; let mut bytes = false;
        for (new, b) in [o, n].into_iter().enumerate() { let mut types: Vec<u32> = vec![]; let mut rows: Vec<Row> = vec![]; for x in b.casts.as_deref().unwrap_or("").lines() { let v: Vec<&str> = x.split('\t').collect(); match v[..] {
                ["t", name, shape] => { let loose = lang::loosely(name); let k = *ids.entry(word(loose.as_deref().unwrap_or(name))).or_insert_with(|| { /* in C a type has only its plain name */ let loose = if name.starts_with("name:") { Some(name.to_string()) } else { loose.clone() }; let l = n.unique.get(name, loose.as_deref()); let named = l.first().and_then(|t| if let Type::Parts { name, .. } = n.ty(*t) { Some(name) } else { None }); c.kinds.push(Kind { name: named.unwrap_or_else(|| word(&lang::said(name))), types: l, ..Default::default() }); olds.push(!o.unique.get(name, loose.as_deref()).is_empty()); c.kinds.len() as u32 - 1 }); let e = &mut c.kinds[k as usize]; e.both = olds[k as usize]; e.shapes[new].push(word(shape)); types.push(k); }
                ["f", name, _, file, line, flags, digs, hides, ups, refs] => { let all = |s: &str| tidy(s.split(' ').filter_map(|x| Some(types[x.split('>').next()?.parse::<usize>().ok()?])).collect());
                    rows.push(Row { name: word(name), spot: spot(file, line.parse().unwrap_or(0)), any: flags.contains('*'), lost: flags.contains('?'), digs: all(digs), hides: all(&format!("{hides} {ups}")), refs: refs.split(' ').filter_map(|x| x.parse().ok()).collect() }); }
                _ => {} } }
            let of = whose(b, &rows); /* the kinds of function a row became */ let mut real: Vec<Vec<u32>> = vec![vec![]; rows.len()]; for f in &b.funcs { for r in of.get(&f.at).into_iter().flatten() { real[*r as usize].push(f.ty); } }
            for r in &rows { c.dug.extend(&r.digs); c.hidden.extend(&r.hides); c.unsure |= r.lost; bytes |= r.any; }
            for f in b.funcs.iter().filter(|f| b.loose.contains(&f.at) && !lang::piece(text(f.name))) { let Some(l) = of.get(&f.at) else { c.unsure = true; if new == 1 { c.dark.insert(f.at); } if f.name != nameless() { c.missing.push(f.name); } continue; };
                c.does[new].entry(f.at).or_insert_with(|| tidy(l.iter().flat_map(|r| rows[*r as usize].digs.iter().chain(&rows[*r as usize].hides).copied()).collect())); if new == 0 { continue; }
                // What was built into it is a part of it: whatever has no code of its own, or is said to be in here.
                let inside: Set<u32> = b.list(f.inside).iter().copied().collect(); let mut seen: Set<u32> = l.iter().copied().collect(); let mut work = l.clone(); let e = c.of.entry(f.at).or_default(); while let Some(r) = work.pop() { let r = &rows[r as usize]; e.digs.extend(&r.digs); e.hides.extend(&r.hides); e.any |= r.any; if r.lost { c.dark.insert(f.at); }
                    for g in &r.refs { if !seen.contains(g) && (real[*g as usize].is_empty() || real[*g as usize].iter().any(|t| *t == 0 || inside.contains(t))) { seen.insert(*g); work.push(*g); } } } e.digs = tidy(std::mem::take(&mut e.digs)); e.hides = tidy(std::mem::take(&mut e.hides)); } }
        // Who reads plain bytes may read anything that is hidden.
        if bytes { let l = c.hidden.clone(); c.dug.extend(l); } c.dug = tidy(std::mem::take(&mut c.dug)); c.hidden = tidy(std::mem::take(&mut c.hidden)); c.missing = tidy(std::mem::take(&mut c.missing)); c
    }
    pub fn get(&self, at: u32) -> Option<&Found> { self.of.get(&at) }
    /// Kinds that are not what they were, although the finished programs do not show it. Either only the second compiler knows
    /// how such a type lies in memory, or the code that took out one type takes out another one now: nobody can tell what is
    /// there already. `pairs` are the places of the functions both builds have.
    pub fn other(&self, o: &Build, n: &Build, pairs: &[(u32, u32)]) -> Vec<u32> {
        let mut out: Vec<u32> = self.kinds.iter().enumerate().filter(|(_, k)| (k.types.is_empty() || !k.both) && k.shapes.iter().all(|s| !s.is_empty())).filter(|(_, k)| { let [a, b] = [0, 1].map(|i| tidy(k.shapes[i].clone())); a != b }).map(|x| x.0 as u32).collect();
        let without = |a: &[u32], b: &[u32]| -> Vec<u32> { a.iter().filter(|x| !b.contains(x)).copied().collect() }; let (mut gone, mut come): (Vec<u32>, Vec<u32>) = Default::default(); let mut had: [Set<u32>; 2] = Default::default();
        for (x, y) in pairs { let at = [o.funcs[*x as usize].at, n.funcs[*y as usize].at]; let l = |i: usize| self.does[i].get(&at[i]).map_or(&[][..], |l| l); let (a, b) = (without(l(0), l(1)), without(l(1), l(0))); had[0].insert(at[0]); had[1].insert(at[1]); if !a.is_empty() && !b.is_empty() { out.extend(a.iter().chain(&b)); } gone.extend(a); come.extend(b); }
        for (i, l) in [&mut gone, &mut come].into_iter().enumerate() { l.extend(self.does[i].iter().filter(|x| !had[i].contains(x.0)).flat_map(|x| x.1)); } let (a, b) = (without(&gone, &come), without(&come, &gone)); if !a.is_empty() && !b.is_empty() { out.extend(a.into_iter().chain(b)); } tidy(out)
    }
}
