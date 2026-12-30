//! The compiler numbers what has no name (`impl$3`, `closure$0`). Adding one shifts all that follow, so the
//! numbers of the new build are first brought back to the ones the same things had in the old build.
use crate::fast::*;
use crate::lang::{along, counts, files, home, root};
use crate::read::*;
use std::borrow::Cow;
use std::hash::{Hash, Hasher};
use std::rc::Rc;

/// What is known about one numbered thing: prints of what is in it with types and without types, its full names, and its functions.
#[derive(Default)] struct Entry { num: u32, full: Vec<u64>, rest: Vec<u64>, names: Vec<Word>, funcs: Vec<u32> }
/// One name with a number in it: the path that leads there, the number, and what comes after it.
#[derive(Clone, Copy)] struct Row { path: Word, num: u32, full: u64, rest: u64, name: Word, func: u32 }
const NONE: u32 = u32::MAX;

#[derive(Default)]
pub struct Names { map: Map<String, String>, /** Which lengths the names in there have. */ long: Vec<bool>, files: Map<String, String>, pub unsure: Vec<String>, all: Map<Word, Word> }

type Places = Vec<(usize, usize, usize)>;
/// What ends or begins something in a name, by its first byte.
const SIGNS: [bool; 256] = { let mut t = [false; 256]; let b = b"$<_`' ,(>"; let mut i = 0; while i < b.len() { t[b[i] as usize] = true; i += 1; } t };
/// All numbered places in a name, from the outside in: (the path that leads there, where the number starts and ends).
fn numbered<T>(name: &str, f: impl FnOnce(&Places) -> T) -> T {
    thread_local!(static ROOM: std::cell::Cell<(Places, Vec<usize>)> = const { std::cell::Cell::new((vec![], vec![])) }); let (mut out, mut starts) = ROOM.take(); out.clear(); starts.clear(); starts.push(0);
    let b = &name.as_bytes()[..crate::lang::exact(name)]; let mut i = 0; let mut quoted = 0;
    while let Some(n) = b[i..].iter().position(|c| SIGNS[*c as usize]) { i += n; if matches!(b[i], b'$' | b'<' | b'_') { if let Some(s) = crate::lang::number_at(name, i) { let mut e = s; while e < b.len() && b[e].is_ascii_digit() { e += 1; } out.push((*starts.last().unwrap(), s, e)); i = e + (b[i] == b'<') as usize; continue; } }
        match b[i] { b'`' => quoted += 1, b'\'' if quoted > 0 => quoted -= 1, b' ' | b',' if quoted > 0 => {} b'<' => starts.push(i + 1), b',' | b' ' | b'(' => if let Some(s) = starts.last_mut() { *s = i + 1; }, b'>' => if starts.len() > 1 { starts.pop(); }, _ => {} } i += 1; }
    let r = f(&out); ROOM.set((out, starts)); r
}

impl Names {
    pub fn to_old<'s>(&self, name: &'s str) -> Cow<'s, str> {
        if !self.files.is_empty() { if let Some((i, f)) = home(name) { let k = i - 2; let (n, f) = (self.to_old(&name[..k]), self.files.get(f).map_or(f, |x| x.as_str())); return Cow::Owned(format!("{n}{}{f}", &name[k..i])); } }
        if self.map.is_empty() || !counts(name) { return Cow::Borrowed(name); }
        numbered(name, |l| { let mut out = String::new(); let mut p = 0; for (from, s, e) in l { if !self.long.get(e - from).is_some_and(|x| *x) { continue; } if let Some(n) = self.map.get(&name[*from..*e]) { out.push_str(&name[p..*s]); out.push_str(n); p = *e; } } if p == 0 { return Cow::Borrowed(name); } out.push_str(&name[p..]); Cow::Owned(out) })
    }
    /// The same for a name the new build has, already worked out.
    pub fn old(&self, w: Word) -> Word { if self.all.is_empty() { w } else { self.all.get(&w).copied().unwrap_or(w) } }
    fn finish(&mut self, n: &Build) {
        if self.map.is_empty() && self.files.is_empty() { return; } let mut l: Vec<Word> = n.funcs.iter().map(|f| f.name).chain(n.data.iter().chain(&n.threads).map(|d| d.name)).chain(n.types.iter().filter_map(|t| if let Type::Parts { name, .. } = t { Some(*name) } else { None })).chain(n.parts.iter().map(|p| p.name)).collect(); l.sort_unstable(); l.dedup();
        self.all = spread(l.len(), |i| { let was = text(l[i]); let now = self.to_old(was); (now != was).then(|| (l[i], word(&now))) }).into_iter().flatten().collect();
    }
    /// Pairs the numbered things of both builds by what is in them, level by level.
    pub fn learn(o: &Build, n: &Build) -> Names {
        // The numbers follow the source, so only files that changed can have shifted any.
        let all_files = |b: &Build| -> Set<Word> { b.funcs.iter().map(|f| f.file).collect() }; let (same, had) = (all_files(o), all_files(n)); let crate_of = root;
        let moved = |f: &Func, other: &Set<Word>| f.file != nameless() && !other.contains(&f.file); let crates: Set<&'static str> = o.funcs.iter().filter(|f| moved(f, &had)).chain(n.funcs.iter().filter(|f| moved(f, &same))).map(|f| crate_of(text(f.name))).collect();
        // What is in one may be built into functions that only mention it: `call<main::__l2::<lambda_1>>`.
        let mentions = |b: &Build| -> Map<Word, Vec<u32>> { let mut m: Map<Word, Vec<u32>> = Map::default(); for (w, i) in pieces(b.funcs.len(), 1 << 12, |a, e| { let mut v = vec![]; for i in a..e { let name = text(b.funcs[i].name); if !name.contains('<') || !counts(name) { continue; } numbered(name, |l| for (from, _, e) in l { if *from > 0 { if let Some(w) = known(&name[*from..*e]) { v.push((w, i as u32)); } } }); } v }).into_iter().flatten() { let l = m.entry(w).or_default(); if l.last() != Some(&i) { l.push(i); } } m }; type Once = std::sync::OnceLock<Map<Word, Vec<u32>>>; let (told, tells) = (Once::new(), Once::new());
        let all = |e: &Entry, m: &Once, b: &Build| -> Vec<u32> { if !e.funcs.is_empty() { return e.funcs.clone(); } let m = m.get_or_init(|| mentions(b)); let mut l: Vec<u32> = e.names.iter().filter_map(|x| m.get(x)).flatten().copied().collect(); l.sort_unstable(); l.dedup(); l };
        // Everything with a number in its name, functions first, and how many such numbers there are on the way to it.
        let list = |b: &Build| -> Vec<(u32, u8)> { let k = b.funcs.len(); pieces(k + b.types.len(), 1 << 13, |a, e| (a..e).filter_map(|i| { let name = if i < k { b.funcs[i].name } else if let Type::Parts { name, whole: true, .. } = b.types[i - k] { name } else { return None }; let name = text(name); if !counts(name) || !crates.contains(crate_of(name)) { return None; } let c = numbered(name, |l| l.iter().filter(|x| x.0 == 0).count().min(255) as u8); (c > 0).then_some((i as u32, c)) }).collect::<Vec<_>>()).into_iter().flatten().collect() };
        let (ol, nl) = (list(o), list(n)); let none = Names::default(); let mut names = Names { files: files(o, n), ..Default::default() }; for depth in 0..8usize {
            let rows = |b: &Build, all: &[(u32, u8)], names: &Names| -> Vec<Row> { let k = b.funcs.len(); let mut l: Vec<Row> = pieces(all.len(), 1 << 11, |a, e| { let (mut seen, mut plain): (Map<Word, u64>, Map<Word, u64>) = Default::default(); all[a..e].iter().filter(|x| x.1 as usize > depth).map(|(i, _)| { let i = *i as usize; let (w, func) = if i < k { (b.funcs[i].name, i as u32) } else if let Type::Parts { name, .. } = b.types[i - k] { (name, NONE) } else { unreachable!() };
                let name = text(w); let renamed = names.to_old(name); let top = |s: &str| numbered(s, |l| l.iter().filter(|x| x.0 == 0).nth(depth).copied()); let (x, y) = (top(name).unwrap(), top(&renamed).unwrap()); let head = &renamed[..y.1]; let env = along(head); let path = word(env.as_deref().unwrap_or(head));
                let rest = print(strip(&renamed[y.2..]).as_bytes(), env.is_some() as u64); let mut h = Print::default(); rest.hash(&mut h); if func != NONE { sig(b, b.funcs[i].ty, names, &mut seen, &mut h); } else if let Type::Parts { size, parts, .. } = b.types[i - k] { size.hash(&mut h); for p in b.parts(parts) { bare(p.name, &none, &mut plain).hash(&mut h); } }
                Row { path, num: name[x.1..x.2].parse().unwrap_or(0), full: h.finish(), rest, name: word(&name[..x.2]), func } }).collect::<Vec<_>>() }).into_iter().flatten().collect(); l.sort_by_key(|r| (r.path, r.num)); l };
            let (a, b) = (rows(o, &ol, &none), rows(n, &nl, &names)); if b.is_empty() { break; }
            let ranges = |l: &[Row]| -> Vec<(Word, Span)> { let mut v: Vec<(Word, Span)> = vec![]; for (i, r) in l.iter().enumerate() { match v.last_mut() { Some(x) if x.0 == r.path => x.1.n += 1, _ => v.push((r.path, Span { at: i as u32, n: 1 })) } } v };
            let entries = |l: &[Row], s: Span| -> Vec<Entry> { let mut v: Vec<Entry> = vec![]; for r in &l[s.at as usize..(s.at + s.n) as usize] { if v.last().is_none_or(|e| e.num != r.num) { v.push(Entry { num: r.num, ..Default::default() }); } let e = v.last_mut().unwrap(); e.full.push(r.full); e.rest.push(r.rest); if !e.names.contains(&r.name) { e.names.push(r.name); } if r.func != NONE { e.funcs.push(r.func); } } for e in &mut v { e.full.sort_unstable(); e.full.dedup(); e.rest.sort_unstable(); e.rest.dedup(); } v };
            let at: Map<Word, Span> = ranges(&a).into_iter().collect(); let mut paths: Vec<(Word, Span, Span)> = ranges(&b).into_iter().filter_map(|(p, s)| at.get(&p).map(|t| (p, *t, s))).filter(|x| crates.contains(crate_of(text(x.0)))).collect(); paths.sort_by_key(|p| text(p.0));
            let l: Vec<(Vec<String>, Vec<(String, String)>)> = pieces(paths.len(), 16, |from, to| { let (mut unsure, mut found) = (vec![], vec![]); for (_, s, t) in &paths[from..to] { let (x, y) = (entries(&a, *s), entries(&b, *t));
                if x.iter().chain(&y).any(|e| !e.funcs.is_empty()) && !x.iter().flat_map(|e| &e.funcs).any(|i| moved(&o.funcs[*i as usize], &had)) && !y.iter().flat_map(|e| &e.funcs).any(|i| moved(&n.funcs[*i as usize], &same)) { continue; } if x.len() == y.len() && x.iter().zip(&y).all(|(x, y)| x.num == y.num && x.rest == y.rest) { continue; }
                let mut used = vec![false; x.len()]; let mut to: Vec<Option<usize>> = vec![None; y.len()];
                let (known, made) = (std::cell::RefCell::new(Map::<usize, Rc<Words>>::default()), std::cell::RefCell::new(Map::<usize, Rc<Words>>::default())); let before = |t: usize| known.borrow_mut().entry(t).or_insert_with(|| Rc::new(words(o, &all(&x[t], &told, o)))).clone(); let after = |j: usize| made.borrow_mut().entry(j).or_insert_with(|| Rc::new(words(n, &all(&y[j], &tells, n)))).clone();
                // First what is the same in full, then what has the same parts. Both keep the order. If one of several could be
                // meant, the code itself has to say which one it is, and if it does not, nothing takes over: guessing would run the wrong one.
                for full in [true, false] { for j in 0..y.len() { if to[j].is_some() { continue; } let v = &y[j]; let low = to[..j].iter().flatten().next_back().map_or(0, |t| t + 1); let high = to[j + 1..].iter().flatten().next().copied().unwrap_or(x.len()); let fits = |a: &Entry, b: &Entry| if full { a.full == b.full } else { a.rest == b.rest };
                    let mine: Vec<usize> = (low..high.max(low)).filter(|t| !used[*t] && fits(&x[*t], v)).collect(); if mine.is_empty() { continue; } let rivals = y.iter().enumerate().filter(|(i, e)| to[*i].is_none() && fits(e, v)).count();
                    let pick = if mine.len() == rivals { Some(mine[0]) } else { let s: Vec<f64> = mine.iter().map(|t| alike(&before(*t), &after(j))).collect(); let k = (0..s.len()).max_by(|a, b| s[*a].total_cmp(&s[*b])).unwrap(); let next = s.iter().enumerate().filter(|(i, _)| *i != k).map(|(_, x)| *x).fold(0.0, f64::max); let other = y.iter().enumerate().filter(|(i, e)| *i != j && to[*i].is_none() && fits(e, v)).map(|(i, _)| alike(&before(mine[k]), &after(i))).fold(0.0, f64::max); (s[k] >= 0.5 && s[k] > next + 0.05 && s[k] > other + 0.05 || s[k] >= 0.25 && s[k] > 3.0 * next.max(other)).then(|| mine[k]) };
                    if let Some(t) = pick { used[t] = true; to[j] = Some(t); } } }
                // Then what has most of its parts in common, if both sides agree on that.
                let common = |a: &Entry, b: &Entry| { let k = a.rest.iter().filter(|w| b.rest.binary_search(w).is_ok()).count(); if k == 0 { 0.0 } else { k as f64 / (a.rest.len() + b.rest.len() - k) as f64 } };
                loop { let mut best: Option<(f64, usize, usize)> = None; for j in 0..y.len() { if to[j].is_some() { continue; } let low = to[..j].iter().flatten().next_back().map_or(0, |t| t + 1); let high = to[j + 1..].iter().flatten().next().copied().unwrap_or(x.len()); for t in low..high.max(low) { if used[t] { continue; } let c = common(&x[t], &y[j]); if c >= 0.34 && best.map_or(true, |b| c > b.0) { best = Some((c, t, j)); } } }
                    let Some((c, t, j)) = best else { break }; let tie = (0..y.len()).any(|i| i != j && to[i].is_none() && common(&x[t], &y[i]) >= c) || (0..x.len()).any(|i| i != t && !used[i] && common(&x[i], &y[j]) >= c); if tie { break; } used[t] = true; to[j] = Some(t); }
                for (t, u) in used.iter().enumerate() { if !u && y.iter().enumerate().any(|(j, e)| to[j].is_none() && e.rest == x[t].rest) { unsure.push(text(x[t].names[0]).to_string()); } }
                for (j, v) in y.iter().enumerate() { let new = match to[j] { Some(t) => x[t].num.to_string(), None if x.iter().any(|e| e.num == v.num) => format!("{}new", v.num), None => continue }; if new != v.num.to_string() { found.extend(v.names.iter().map(|l| (text(*l).to_string(), new.clone()))); } } } (unsure, found) });
            for (u, f) in l { names.unsure.extend(u); for (w, n) in f { if names.long.len() <= w.len() { names.long.resize(w.len() + 1, false); } names.long[w.len()] = true; names.map.insert(w, n); } } }
        names.finish(n); names
    }
}
/// The steps of a function's code, in words that say nothing about where things are, and how often each occurs.
type Words = (Map<u64, i32>, i32);
fn words(b: &Build, l: &[u32]) -> Words { let mut m: Map<u64, i32> = Map::default(); let mut c = 0;
    for i in l { let f = &b.funcs[*i as usize]; let mut d = iced_x86::Decoder::with_ip(64, b.code(f), f.at as u64, 0); let mut last = 0; while d.can_decode() { let i = d.decode(); let to = b.fixes_in(i.ip() as u32, i.next_ip() as u32).first().and_then(|x| b.funcs.binary_search_by_key(&x.to, |f| f.at).ok()).map_or(print(b"", 1), |k| print(strip(crate::lang::plain(text(b.funcs[k].name))).as_bytes(), 1));
        let num = (0..i.op_count()).filter_map(|k| i.try_immediate(k).ok()).next().unwrap_or(0); let mut h = Print::default(); (i.mnemonic() as u32, num, to).hash(&mut h); for k in i.op_kinds() { (k as u32).hash(&mut h); } let w = h.finish(); let mut h = Print::default(); (last, w).hash(&mut h); *m.entry(h.finish()).or_default() += 1; *m.entry(w).or_default() += 1; c += 2; last = w; } } (m, c) }
/// How much of the code of two things is the same, from 0 to 1.
fn alike((x, i): &Words, (y, j): &Words) -> f64 { if i + j == 0 { return 1.0; } 2.0 * x.iter().map(|(k, v)| *v.min(y.get(k).unwrap_or(&0))).sum::<i32>() as f64 / (i + j) as f64 }
/// Numbers say nothing here: they are what is being looked for.
fn strip(s: &str) -> Cow<'_, str> { if !counts(s) { return Cow::Borrowed(s); } numbered(s, |l| { if l.is_empty() { return Cow::Borrowed(s); } let mut out = String::with_capacity(s.len()); let mut p = 0; for (_, a, b) in l { out.push_str(&s[p..*a]); p = *b; } out.push_str(&s[p..]); Cow::Owned(out) }) }
fn bare(w: Word, names: &Names, seen: &mut Map<Word, u64>) -> u64 { *seen.entry(w).or_insert_with(|| print(strip(&names.to_old(text(w))).as_bytes(), 0)) }
/// What a function takes and gives, by names.
fn sig(b: &Build, t: u32, names: &Names, seen: &mut Map<Word, u64>, h: &mut Print) { match b.ty(t) { Type::Parts { name, .. } => bare(name, names, seen).hash(h), Type::Pointer(u) => { 1u8.hash(h); sig(b, u, names, seen, h) } Type::Array(u, n) => { (2u8, n).hash(h); sig(b, u, names, seen, h) } Type::Same(u) => sig(b, u, names, seen, h), Type::Plain(s) => (3u8, s).hash(h), Type::Unknown => 4u8.hash(h), Type::Call { args, back } => { (5u8, args.n, back == 0).hash(h); for a in b.list(args) { sig(b, *a, names, seen, h); } if back != 0 { sig(b, back, names, seen, h); } } } }
