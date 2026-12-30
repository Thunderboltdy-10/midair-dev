//! Reads one build: the program file, and what the compiler and the linker wrote down about it.
use crate::debug::*;
use crate::fast::*;
use std::borrow::Cow;
use std::path::Path;
use std::sync::Mutex;
pub use crate::lang::{packages, standard};

pub type Res<T> = Result<T, Box<dyn std::error::Error + Send + Sync>>;

/// A place where the linker wrote an address. `to` is what the compiler meant.
#[derive(Clone, Copy, Debug)]
pub struct Fix { pub at: u32, pub to: u32, pub kind: u16 }
pub const ADDR64: u16 = 1; pub const RVA32: u16 = 3; pub const SECREL: u16 = 11;
pub fn is_rel(kind: u16) -> bool { (4..=9).contains(&kind) }

/// A row in one long list.
#[derive(Clone, Copy, Debug, Default)] pub struct Span { pub at: u32, pub n: u32 }
impl Span { fn of<T>(self, l: &[T]) -> &[T] { &l[self.at as usize..(self.at + self.n) as usize] } }

#[derive(Clone, Copy, Debug)]
pub struct Func { pub name: Word, pub at: u32, pub len: u32, pub ty: u32, pub open: bool, /** Where it is written: the file's name with a print of its content. */ pub file: Word, pub line: u32, pub locals: Span, /** The types of the functions that were built into it. */ pub inside: Span, /** Those of them that are not Rust's own. */ pub own: Span }
#[derive(Clone, Copy, Debug)]
pub struct Data { pub name: Word, pub at: u32, pub ty: u32 }
/// One part of a thing: its place, name and type.
#[derive(Clone, Copy, Debug)] pub struct Part { pub at: u32, pub name: Word, pub ty: u32 }

#[derive(Clone, Copy, Debug)]
pub enum Type {
    /// A thing with parts: how big it is, and which parts it has.
    Parts { name: Word, size: u64, parts: Span, whole: bool },
    Pointer(u32), Array(u32, u32), Call { args: Span, back: u32 }, Same(u32), Plain(u32), Unknown,
}

pub struct Section { pub at: u32, pub size: u32, pub flags: u32, data: Cow<'static, [u8]> }
pub struct Build { pub file: &'static [u8], pub stamp: u32, pub sections: Vec<Section>, pub fixes: Vec<Fix>, near: Vec<u32>, pub funcs: Vec<Func>, pub data: Vec<Data>, pub threads: Vec<Data>, pub types: Vec<Type>, pub first: u32, pub parts: Vec<Part>, pub lists: Vec<u32>, pub tls: u32, pub chunks: Vec<(u32, u32)>, /** Which build of which package something comes from, by its place: a program can hold several versions of one. */ pub marks: Map<u32, u32>, pub sets: Vec<Vec<u32>>, pub packs: Vec<(String, String)>, /** Types that are only announced somewhere, by the name no other type has. */ pub exact: Map<u32, u32>, /** Files with things only they can see. */ pub homes: Vec<Word>, /** Functions of a language that promises little, and what the linker calls them. */ pub loose: Set<u32>, pub publics: Vec<(u32, Word)>, /** What the compiler showed about them. */ pub casts: Option<String>, pub unique: crate::casts::Unique }

const NEAR: u32 = 6;
/// The name of nothing.
pub fn nameless() -> Word { static E: std::sync::OnceLock<Word> = std::sync::OnceLock::new(); *E.get_or_init(|| word("")) }

/// The pieces a program was linked from: where its symbols are, how many bytes of them and where its lines start, and which file it is and came from.
fn modules(d: &[u8]) -> Vec<(usize, usize, usize, String, String)> { let mut l = vec![]; let m = &d[64..64 + u32at(d, 24) as usize]; let mut at = 0; while at + 64 < m.len() { let (stream, syms, c11, c13) = (u16at(m, at + 34) as usize, u32at(m, at + 36) as usize, u32at(m, at + 40) as usize, u32at(m, at + 44) as usize); let (own, rest) = text_then(&m[at + 64..]); let (obj, rest) = text_then(rest); l.push((stream, syms, c11 + syms, { let _ = c13; obj.into_owned() }, own.into_owned())); at = (m.len() - rest.len() + 3) & !3; } l }
/// The object files of a program that did not come with the compiler.
pub fn pieces_of(exe: &Path) -> Res<Vec<String>> { let pdb = Pdb::open(&exe.with_extension("pdb"))?; let d = pdb.stream(3); if d.len() < 64 { return Err("no debug information".into()); } Ok(modules(&d).into_iter().filter(|m| m.3 == m.4 && m.0 != 0xffff && !crate::lang::system(&m.3)).map(|m| m.4).collect()) }

impl Build {
    pub fn section(&self, at: u32) -> Option<&Section> { self.sections.iter().find(|s| at >= s.at && at < s.at + s.size) }
    pub fn runs(&self, at: u32) -> bool { self.section(at).is_some_and(|s| s.flags & 0x2000_0000 != 0) }
    pub fn writable(&self, at: u32) -> bool { self.section(at).is_some_and(|s| s.flags & 0x8000_0000 != 0) }
    /// What lies between two addresses, up to the end of that section.
    pub fn bytes(&self, at: u32, end: u32) -> &[u8] { match self.section(at) { Some(s) if end > at => &s.data[(at - s.at) as usize..(end.min(s.at + s.size) - s.at) as usize], _ => &[] } }
    pub fn code(&self, f: &Func) -> &[u8] { self.bytes(f.at, f.at + f.len) }
    pub fn u32(&self, at: u32) -> u32 { self.bytes(at, at + 4).try_into().map_or(0, u32::from_le_bytes) }
    pub fn u64(&self, at: u32) -> u64 { self.bytes(at, at + 8).try_into().map_or(0, u64::from_le_bytes) }
    fn fix(&self, at: u32) -> usize { let k = (at >> NEAR) as usize; let Some(i) = self.near.get(k) else { return self.fixes.len() }; let mut i = *i as usize; while i < self.fixes.len() && self.fixes[i].at < at { i += 1; } i }
    pub fn fixes_in(&self, at: u32, end: u32) -> &[Fix] { &self.fixes[self.which(at, end)] }
    /// The numbers of the addresses between two places.
    pub fn which(&self, at: u32, end: u32) -> std::ops::Range<usize> { let a = self.fix(at); a..self.fix(end).max(a) }
    /// The distance from what the compiler meant to what the linker wrote.
    pub fn add(&self, f: &Fix) -> i64 { self.off(f, self.said(f)) }
    /// What the linker wrote.
    pub fn said(&self, f: &Fix) -> i64 { if f.kind == ADDR64 { self.u64(f.at) as i64 } else { self.u32(f.at) as i32 as i64 } }
    pub fn off(&self, f: &Fix, said: i64) -> i64 { match f.kind { ADDR64 => said - self.base() as i64 - f.to as i64, RVA32 => said - f.to as i64, k if is_rel(k) => f.at as i64 + 4 + (k - 4) as i64 + said - f.to as i64, SECREL => said - (f.to as i64 - self.tls as i64), _ => 0 } }
    /// The program's file need not stay in memory there. It comes back if somebody looks again.
    pub fn forget(&self, at: u32, end: u32) { let b = self.bytes(at, end); if self.file.as_ptr_range().contains(&b.as_ptr()) { forget(b); } }
    pub fn base(&self) -> u64 { let pe = u32at(self.file, 0x3c) as usize; u64::from_le_bytes(self.file[pe + 48..pe + 56].try_into().unwrap()) }
    /// Where the last section ends.
    pub fn end(&self) -> u32 { self.sections.iter().map(|s| s.at + s.size).max().unwrap_or(0) }
    pub fn ty(&self, i: u32) -> Type { if i < 0x1000 { return Type::Plain(i); } self.types.get((i.wrapping_sub(self.first)) as usize).copied().unwrap_or(Type::Unknown) }
    /// All types with their numbers.
    pub fn all_types(&self) -> impl Iterator<Item = (u32, &Type)> { self.types.iter().enumerate().map(|(i, t)| (self.first + i as u32, t)) }
    pub fn parts(&self, s: Span) -> &[Part] { s.of(&self.parts) }
    pub fn list(&self, s: Span) -> &[u32] { s.of(&self.lists) }

    pub fn read(exe: &Path) -> Res<Build> {
        let file: &'static [u8] = Box::leak(Box::new(map(exe)?)); if file.len() < 0x40 || &file[..2] != b"MZ" { return Err(format!("{} is not a Windows program", exe.display()).into()); }
        let pe = u32at(file, 0x3c) as usize; let count = u16at(file, pe + 6) as usize; let first = pe + 24 + u16at(file, pe + 20) as usize; let mut sections = vec![];
        for i in 0..count { let s = first + i * 40; let (size, at, rs, ro) = (u32at(file, s + 8), u32at(file, s + 12), u32at(file, s + 16) as usize, u32at(file, s + 20) as usize); let n = rs.min(size as usize); let data = &file[if n > 0 { ro..ro + n } else { 0..0 }]; let data = if n == size as usize { Cow::Borrowed(data) } else { let mut v = data.to_vec(); v.resize(size as usize, 0); Cow::Owned(v) }; sections.push(Section { at, size, flags: u32at(file, s + 36), data }); }
        let mut b = Build { file, stamp: u32at(file, pe + 8), sections, fixes: vec![], near: vec![], funcs: vec![], data: vec![], threads: vec![], types: vec![], first: 0x1000, parts: vec![], lists: vec![], tls: 0, chunks: vec![], marks: Map::default(), sets: vec![], packs: vec![], exact: Map::default(), homes: vec![], loose: Set::default(), publics: vec![], casts: std::fs::read_to_string(exe.with_extension("casts")).ok(), unique: Default::default() };
        let base = b.base(); b.tls = match u32at(file, pe + 24 + 112 + 9 * 8) { 0 => 0, d => (b.u64(d) - base) as u32 };
        let pdb = Pdb::open(&exe.with_extension("pdb"))?; let rva = { let l: Vec<u32> = b.sections.iter().map(|s| s.at).collect(); move |sect: u16, off: u32| l.get((sect as usize).wrapping_sub(1)).map(|a| a.wrapping_add(off)) };

        // Every address the linker wrote, with what it stands for.
        let dbi = pdb.stream(3); let d = &dbi[..]; if d.len() < 64 { return Err("no debug information".into()); } let h = |i: usize| u32at(d, 24 + i * 4) as usize;
        let at = 64 + h(0) + h(1) + h(2) + h(3) + h(4) + h(7); let stream = if h(6) >= 6 { u16at(d, at + 4) } else { 0xffff };
        if stream == 0xffff { return Err(format!("{} was linked without /PROFILE, which midair needs to know what every address stands for", exe.display()).into()); }
        // Where every piece of every object file ended up.
        { let from = 64 + h(0); let step = if u32at(d, from) == 0xeffe0000 + 20140516 { 32 } else { 28 }; for c in d[from + 4..from + h(1)].chunks_exact(step) { let (i, at, n) = (u16at(c, 0) as usize, u32at(c, 4), u32at(c, 8)); if let Some(s) = b.sections.get(i.wrapping_sub(1)) { b.chunks.push((s.at + at, n)); } } }
        let modules = modules(d);

        let raw = |b: &Build| -> (Vec<Fix>, Vec<u32>) { let stream = stream as usize; by_place(fill(pdb.size(stream) / 12, 1 << 17, |a, e| { let raw = pdb.part(stream, a * 12, (e - a) * 12); (0..e - a).map(move |i| { let c = &raw[i * 12..]; Fix { at: u32at(c, 4), to: u32at(c, 8), kind: u16at(c, 0) } }) }), b.end()) };
        // What a function that was built into another one takes and gives, and what it belongs to.
        let ids = || -> (u32, Vec<(u32, u32, bool)>) { let s = pdb.stream(4); if s.len() < 56 { return (0x1000, vec![]); } let first = u32at(&s, 8); let mut l: Vec<(u32, u32, bool)> = vec![]; let mut ours = vec![]; for (kind, r) in (Records { b: &s, at: u32at(&s, 4) as usize }) { let mut own = false; l.push(match kind { 0x1605 => { own = standard(&line(&r[4..])); (0, 0, false) } 0x1601 => (u32at(r, 4), 0, ours.get(u32at(r, 0).wrapping_sub(first) as usize).copied().unwrap_or(false)), 0x1602 => (u32at(r, 4), u32at(r, 0), false), _ => (0, 0, false) }); ours.push(own); } (first, l) };
        let ((fixes, near), (types, parts, args, first_type, exact, secret, unique), (id0, ids)) = std::thread::scope(|s| { let x = s.spawn(|| raw(&b)); let y = s.spawn(|| read_types(&pdb, b.casts.is_some())); let z = ids(); (x.join().unwrap(), y.join().unwrap(), z) }); b.fixes = fixes; b.near = near; b.types = types; b.parts = parts; b.lists = args; b.first = first_type; b.exact = exact; b.unique = unique; let mut own = crate::lang::Own { secret, ..Default::default() }; crate::mark("  fixes and types");
        let words = pdb.named("/names").map(|i| pdb.stream(i)).unwrap_or(Bytes::Copy(vec![]));

        type Module = (Vec<Func>, Vec<Data>, Vec<Data>, Vec<u32>, Vec<(u32, u32)>, u8); let b1 = &b; let order: Vec<usize> = { let mut l: Vec<usize> = (0..modules.len()).collect(); l.sort_by_key(|i| std::cmp::Reverse(modules[*i].1)); l };
        let done: Vec<(usize, Option<Module>)> = pieces(order.len(), 1, |i, _| { let i = order[i]; let (stream, syms, lines, from, file) = &modules[i]; if *stream == 0xffff { return (i, None); } let s = pdb.stream(*stream); let (mut f, mut g, mut t, mut pool, mut within, mut c): Module = Default::default(); let mut end = 0; let (mut locals, mut inside, mut own): (Vec<u32>, Vec<u32>, Vec<(u32, u32)>) = Default::default();
            let mut close = |f: &mut Vec<Func>, locals: &mut Vec<u32>, inside: &mut Vec<u32>, own: &mut Vec<(u32, u32)>| { if let Some(f) = f.last_mut() { own.sort_unstable(); own.dedup(); let mut own2: Vec<u32> = own.iter().filter(|x| !matches!(b1.ty(x.1), Type::Parts { name, .. } if standard(text(name)))).map(|x| x.0).collect(); own2.dedup(); let mut put = |l: &mut Vec<u32>| { l.sort_unstable(); l.dedup(); let at = pool.len() as u32; pool.extend_from_slice(l); l.clear(); Span { at, n: pool.len() as u32 - at } }; f.locals = put(locals); f.inside = put(inside); f.own = put(&mut own2); } locals.clear(); inside.clear(); own.clear(); };
            let name = |b: &[u8], open: bool, c: &mut u8| if *c == 0 { word(&line(b)) } else { let n = crate::lang::spelled(line(b)); if open { word(&n) } else { *c = 2; crate::lang::hidden(&n, file) } }; let mut all = Records { b: &s[..(*syms).min(s.len())], at: 4 }; while let Some((kind, r)) = all.next() { match kind {
                0x113c | 0x1116 => c = crate::lang::c_like(r, from) as u8,
                0x110f | 0x1110 | 0x1146 | 0x1147 | 0x1155 | 0x1156 => if let Some(at) = rva(u16at(r, 32), u32at(r, 28)) { close(&mut f, &mut locals, &mut inside, &mut own); end = u32at(r, 4) as usize; let open = matches!(kind, 0x1110 | 0x1147); f.push(Func { name: name(&r[35..], open, &mut c), at, len: u32at(r, 12), ty: u32at(r, 24), open, file: nameless(), line: 0, locals: Span::default(), inside: Span::default(), own: Span::default() }); },
                0x113e => locals.push(u32at(r, 0)), 0x1111 => locals.push(u32at(r, 4)),
                0x114d | 0x115d => if let Some(x) = ids.get(u32at(r, 8).wrapping_sub(id0) as usize) { if x.0 != 0 { inside.push(x.0); if !x.2 { own.push((x.0, x.1)); } } },
                0x110c | 0x110d | 0x111c | 0x111d => if let Some(at) = rva(u16at(r, 8), u32at(r, 4)) { if c > 0 && all.at <= end { within.extend(f.last().map(|f| (at, f.at))); } g.push(Data { name: name(&r[10..], matches!(kind, 0x110d | 0x111d), &mut c), at, ty: u32at(r, 0) }); },
                0x1112 | 0x1113 => if let Some(at) = rva(u16at(r, 8), u32at(r, 4)) { if c > 0 && all.at <= end { within.extend(f.last().map(|f| (at, f.at))); } t.push(Data { name: name(&r[10..], kind == 0x1113, &mut c), at, ty: u32at(r, 0) }); },
                _ => {} } } close(&mut f, &mut locals, &mut inside, &mut own);
            // Which file each function is written in, with a print of the file's content.
            let (mut sums, mut tables): (&[u8], Vec<&[u8]>) = (&[], vec![]); let mut at = *lines; while at + 8 <= s.len() { let (k, n) = (u32at(&s, at), u32at(&s, at + 4) as usize); let e = (at + 8 + n).min(s.len()); match k { 0xf4 => sums = &s[at + 8..e], 0xf2 => tables.push(&s[at + 8..e]), _ => {} } at = (e + 3) & !3; }
            let mut spots: Map<u32, (u32, u32)> = f.iter().map(|f| (f.at, (u32::MAX, 0))).collect(); for t in tables { if t.len() < 12 { continue; } let Some(start) = rva(u16at(t, 4), u32at(t, 0)) else { continue }; let mut p = 12; while p + 12 <= t.len() { let (id, n, size) = (u32at(t, p), u32at(t, p + 4) as usize, u32at(t, p + 8) as usize); for i in 0..n { let q = p + 12 + 8 * i; if q + 8 > t.len() { break; } if let Some(x) = spots.get_mut(&start.wrapping_add(u32at(t, q))) { let l = u32at(t, q + 4) & 0xff_ffff; if x.0 == u32::MAX && l != 0xfeefee && l != 0xf00f00 { *x = (id, l); } } } p += size.max(12); } }
            let mut seen: Map<u32, Word> = Map::default(); for f in &mut f { let (id, l) = spots[&f.at]; if id == u32::MAX { continue; } f.line = l; f.file = *seen.entry(id).or_insert_with(|| { let Some(c) = sums.get(id as usize..).filter(|c| c.len() >= 6) else { return nameless() }; let n = c[4] as usize; let name = words.get(12 + u32at(c, 0) as usize..).map(line).unwrap_or_default(); let how = match c[5] { 0 => "None", 1 => "Md5", 2 => "Sha1", _ => "Sha256" }; let sum = c.get(6..6 + n).unwrap_or(&[]); word(&if c[5] == 0 { format!("{name}|None") } else { format!("{name}|{how}({sum:x?})") }) }); }
            (i, Some((f, g, t, pool, within, c))) });
        let mut sorted: Vec<Option<Module>> = (0..modules.len()).map(|_| None).collect(); for (i, m) in done { sorted[i] = m; } crate::mark("  modules");
        let mut homes: Vec<(std::ops::Range<usize>, u8, Word)> = vec![]; let mut sets: Map<Vec<Word>, u32> = Map::default();
        for (m, x) in sorted.into_iter().zip(&modules) { let Some((mut f, g, t, pool, within, c)) = m else { continue }; if c > 0 { own.inside.extend(within); if c > 1 { b.homes.push(word(&x.4)); } if !crate::lang::system(&x.3) { own.loose.extend(f.iter().map(|f| f.at)); } } let lib = crate::lang::package(&x.3).map(|l| word(&l)); if let Some(lib) = lib { homes.extend([(b.funcs.len()..b.funcs.len() + f.len(), 0, lib), (b.data.len()..b.data.len() + g.len(), 1, lib), (b.threads.len()..b.threads.len() + t.len(), 2, lib)]); }
            let to = b.lists.len() as u32; b.lists.extend(pool); for f in &mut f { for s in [&mut f.locals, &mut f.inside, &mut f.own] { s.at += to; } } b.funcs.extend(f); b.data.extend(g); b.threads.extend(t); }

         // What the linker itself has names for.
        let known: Set<u32> = b.funcs.iter().map(|f| f.at).collect(); let named: Set<u32> = b.data.iter().map(|f| f.at).collect(); let mut bare: Vec<Func> = vec![]; let bare_one = |name: Word, at: u32, len: u32, open: bool| Func { name, at, len, ty: 0, open, file: nameless(), line: 0, locals: Span::default(), inside: Span::default(), own: Span::default() };
        let mut numbers: Map<Word, Vec<Word>> = Map::default(); { type Found = (Vec<Func>, Vec<Data>, Vec<Data>, (Vec<Vec<Word>>, Vec<(u32, u32)>), Vec<(Word, Word)>, Vec<(u32, Word)>); let loose = &own.loose;
            let l: Vec<Found> = Long::new(&pdb, u16at(d, 20) as usize, 0).each(|_, s| { let mut o: Found = Default::default(); let mut lists: Map<Vec<Word>, u32> = Map::default(); let mut some: Vec<Word> = vec![]; for (kind, r) in s.all() { match kind {
                0x110e => if let Some(at) = rva(u16at(r, 8), u32at(r, 4)) { if at == 0 { continue; } let name = line(&r[10..]); if loose.contains(&at) { o.5.push((at, word(&name))); } packages(&name, &mut some); if !some.is_empty() { let k = match lists.get(&some) { Some(k) => *k, None => { let k = o.3.0.len() as u32; o.3.0.push(some.clone()); lists.insert(some.clone(), k); k } }; o.3.1.push((at, k)); } if u32at(r, 0) & 3 != 0 { if !known.contains(&at) { o.0.push(bare_one(word(&name), at, 0, true)); } } else if !named.contains(&at) { o.1.push(Data { name: word(&name), at, ty: 0 }); } },
                0x1107 | 0x112d => if let Some((v, rest)) = number(&r[4..]) { let n = line(rest); if let Some((t, w)) = crate::lang::case(&n) { o.4.push((word(t), word(&format!("{w}={v}")))); } },
                0x110c | 0x110d | 0x111c | 0x111d => if let Some(at) = rva(u16at(r, 8), u32at(r, 4)) { if !named.contains(&at) { o.1.push(Data { name: word(&line(&r[10..])), at, ty: u32at(r, 0) }); } },
                0x1112 | 0x1113 => if let Some(at) = rva(u16at(r, 8), u32at(r, 4)) { o.2.push(Data { name: word(&line(&r[10..])), at, ty: u32at(r, 0) }); },
                _ => {} } } o });
            let mut has: Set<u32> = b.threads.iter().map(|t| t.at).collect(); let mut set = |l: Vec<Word>, all: &mut Vec<Vec<Word>>| -> u32 { let n = all.len() as u32; *sets.entry(l).or_insert_with_key(|l| { all.push(l.clone()); n }) }; let mut all: Vec<Vec<Word>> = vec![]; let mut both: Map<(u32, u32), u32> = Map::default(); b.marks.reserve(l.iter().map(|x| x.3.1.len()).sum());
            for (f, g, t, m, c, p) in l { own.public.extend(p); bare.extend(f); b.data.extend(g); for t in t { if has.insert(t.at) { b.threads.push(t); } } for (t, w) in c { numbers.entry(t).or_default().push(w); }
                let ids: Vec<u32> = m.0.into_iter().map(|l| set(l, &mut all)).collect(); for (at, k) in m.1 { let k = ids[k as usize]; let e = b.marks.entry(at).or_insert(k); if *e != k { *e = *both.entry((*e, k)).or_insert_with(|| { let mut l = all[*e as usize].clone(); for w in all[k as usize].clone() { if !l.contains(&w) { l.push(w); } } set(l, &mut all) }); } } }
            // What the linker has no name for is told apart by the file of the package it came from.
            for (l, what, w) in homes { let i = set(vec![w], &mut all); for k in l { let at = match what { 0 => b.funcs[k].at, 1 => b.data[k].at, _ => b.threads[k].at }; b.marks.entry(at).or_insert(i); } }
            let mut packed: Map<Word, u32> = Map::default(); b.sets = all.iter().map(|l| l.iter().map(|w| { let n = b.packs.len() as u32; *packed.entry(*w).or_insert_with(|| { let t = text(*w); b.packs.push(match t.split_once(' ') { Some((h, k)) => (k.to_string(), h.to_string()), None => { let (h, k) = t.split_once('_').unwrap(); (k.trim_start_matches(|c: char| c.is_ascii_digit()).trim_start_matches('_').to_string(), h.to_string()) } }); n }) }).collect()).collect(); } own.complete(&mut b); crate::mark("  globals");
        // Functions nobody described: their length comes from the table the system uses to unwind.
        let (px, pn) = (u32at(file, pe + 24 + 112 + 3 * 8), u32at(file, pe + 24 + 116 + 3 * 8)); let mut ends: Map<u32, u32> = Map::default(); for c in b.bytes(px, px + pn).chunks_exact(12) { ends.insert(u32at(c, 0), u32at(c, 4)); }
        for f in &mut bare { if let Some(e) = ends.get(&f.at) { f.len = e - f.at; } }
         // Some have no name either: they are only known by what is in them.
        { let named: Set<u32> = known.iter().copied().chain(bare.iter().map(|f| f.at)).collect(); let mut over: Vec<(u32, u32)> = b.funcs.iter().map(|f| (f.at, f.at + f.len)).collect(); over.sort_unstable(); let mut all: Vec<(u32, u32)> = ends.iter().map(|(a, e)| (*a, *e)).collect(); let code: Vec<(u32, u32)> = b.sections.iter().filter(|s| s.flags & 0x2000_0000 != 0).map(|s| (s.at, s.at + s.size)).collect(); all.extend(b.chunks.iter().filter(|c| c.1 > 0 && !ends.contains_key(&c.0) && code.iter().any(|s| c.0 >= s.0 && c.0 < s.1)).map(|c| (c.0, c.0 + c.1))); all.sort_unstable(); let mut i = 0; for (a, e) in &all { while i < over.len() && over[i].0 <= *a { i += 1; } if !(i > 0 && *a < over[i - 1].1) && !named.contains(a) { bare.push(bare_one(nameless(), *a, e - a, false)); } } }
         b.funcs.extend(bare); b.funcs.sort_by(|a, b| a.at.cmp(&b.at).then_with(|| if a.name == b.name { std::cmp::Ordering::Equal } else { text(a.name).cmp(text(b.name)) }));
         // A short function that calls nothing is not in that table. It goes on to the end of its piece, or to where the next one starts.
        { let mut all: Vec<(u32, u32)> = b.chunks.iter().filter(|c| c.1 > 0).map(|c| (c.0, c.0 + c.1)).collect(); all.sort_unstable(); let next: Vec<u32> = b.funcs.iter().map(|f| f.at).collect(); for f in b.funcs.iter_mut().filter(|f| f.len == 0) { let i = all.partition_point(|c| c.0 <= f.at); if i == 0 || f.at >= all[i - 1].1 { continue; } let k = next.partition_point(|a| *a <= f.at); let end = next.get(k).map_or(all[i - 1].1, |n| all[i - 1].1.min(*n)); f.len = end - f.at; } }
         // Threads' own variables that only the linker names.
        { let used: Set<u32> = b.fixes.iter().filter(|f| f.kind == SECREL).map(|f| f.to).collect(); let has: Set<u32> = b.threads.iter().map(|t| t.at).collect(); let more: Vec<Data> = b.data.iter().filter(|d| used.contains(&d.at) && !has.contains(&d.at)).copied().collect(); b.threads.extend(more); }
        b.data.sort_by(|a, b| a.at.cmp(&b.at).then_with(|| if a.name == b.name { a.ty.cmp(&b.ty) } else { text(a.name).cmp(text(b.name)) })); b.data.dedup_by(|a, b| a.at == b.at && a.name == b.name && a.ty == b.ty); b.threads.sort_by_key(|t| t.at);

         // The values an enum's cases are told apart by belong to its shape.
        if !numbers.is_empty() { for v in numbers.values_mut() { v.sort_by_key(|w| text(*w)); v.dedup(); } for i in 0..b.types.len() { if let Type::Parts { name, size, parts, whole } = b.types[i] { if let Some(l) = numbers.get(&name) { let at = b.parts.len() as u32; let old = parts.at as usize..(parts.at + parts.n) as usize; b.parts.extend_from_within(old); b.parts.extend(l.iter().map(|w| Part { at: 0, name: *w, ty: 0 })); b.types[i] = Type::Parts { name, size, parts: Span { at, n: b.parts.len() as u32 - at }, whole }; } } } }
         crate::mark("  build done"); Ok(b)
    }
}

/// The types of a program: each by its number, the parts of all of them, and the lists of what functions take.
fn read_types(pdb: &Pdb, all: bool) -> (Vec<Type>, Vec<Part>, Vec<u32>, u32, Map<u32, u32>, Vec<(u32, Word)>, crate::casts::Unique) {
    let s = pdb.part(2, 0, 56); if s.len() < 56 { return (vec![], vec![], vec![], 0x1000, Map::default(), vec![], Default::default()); } let first = u32at(&s, 8); let long = Long::new(pdb, 2, u32at(&s, 4) as usize);
    // Everything is read once. What a type says about its parts is the number of another record, and that is looked up afterwards.
    #[derive(Clone, Copy, Default)] struct List { at: Span, more: u32 }
    #[derive(Default)] struct Found { types: Vec<Type>, lists: Vec<(u32, List, bool)>, parts: Vec<Part>, args: Vec<u32>, methods: Vec<(u32, u32)>, only: Vec<(u64, u32, bool)>, secret: Vec<(u32, Word)>, loose: Vec<(u64, u32)> }
    let l: Vec<Found> = long.each(|from, p| { let mut o = Found::default(); let far = std::cell::RefCell::new(None); o.types.reserve(p.len()); for (i, (k, r)) in p.all().enumerate() { let i = (from + i) as u32; let (only, secret, loose) = (&mut o.only, &mut o.secret, &mut o.loose); let mut made = |rest: &[u8], size: u64, fields: u32, prop: u16| { let whole = prop & 0x80 == 0; let (name, rest) = text_then(rest); let name = word(&crate::lang::spelled(name)); /* a name no other type has */ if prop & 0x200 != 0 { let u = line(rest); only.push((print(u.as_bytes(), 1), first + i, whole)); if all && whole { loose.extend(crate::lang::loosely(&u).map(|l| (print(l.as_bytes(), 1), first + i))); } if let Some(n) = crate::lang::number_of(&u) { secret.push((first + i, n)); } } Type::Parts { name, size, parts: Span { at: fields, n: 0 }, whole } };
        o.types.push(match k { 0x1001 => Type::Same(u32at(r, 0)), /* some bits: how many of what, from where */ 0x1205 => Type::Plain(1 << 31 | (r[4] as u32) << 20 | (r[5] as u32) << 12 | u32at(r, 0).min(0xfff)), 0x1002 => Type::Pointer(u32at(r, 0)), 0x1503 => number(&r[8..]).map_or(Type::Unknown, |n| Type::Array(u32at(r, 0), n.0 as u32)),
            0x1008 => Type::Call { args: Span { at: u32at(r, 8), n: 0 }, back: u32at(r, 0) }, 0x1009 => { let t = u32at(r, 8); if t != 0 { o.methods.push((i, t)); } Type::Call { args: Span { at: u32at(r, 16), n: 0 }, back: u32at(r, 0) } }
            0x1504 | 0x1505 | 0x1519 => number(&r[16..]).map_or(Type::Unknown, |(n, rest)| made(rest, n as u64, u32at(r, 4), u16at(r, 2))),
            0x1608 | 0x1609 => number(&r[18..]).map_or(Type::Unknown, |(n, rest)| made(rest, n as u64, u32at(r, 4), u16at(r, 0))),
            0x1506 => number(&r[8..]).map_or(Type::Unknown, |(n, rest)| made(rest, n as u64, u32at(r, 4), u16at(r, 2))), /* what an enum is made of is its size */ 0x1507 => made(&r[12..], u32at(r, 4) as u64, u32at(r, 8), u16at(r, 2)),
            0x1201 => { let n = u32at(r, 0); let from = o.args.len() as u32; o.args.extend((0..n as usize).map(|j| u32at(r, 4 + 4 * j))); o.lists.push((i, List { at: Span { at: from, n }, more: 0 }, false)); Type::Unknown }
            0x1203 => { let at = o.parts.len(); let list = |i: u32, f: &mut dyn FnMut(&[u8])| { let i = i.wrapping_sub(first) as usize; if i >= from + p.len() { return; } if i >= from { return f(p.get(i - from).1); } let mut far = far.borrow_mut(); if !matches!(&*far, Some((a, p)) if i >= *a && i < *a + Piece::len(p)) { *far = Some(long.back(i)); } let (a, p) = far.as_ref().unwrap(); f(p.get(i - a).1) }; if let Some(more) = fields(r, &mut o.parts, &list) { o.lists.push((i, List { at: Span { at: at as u32, n: (o.parts.len() - at) as u32 }, more }, true)); } else { o.parts.truncate(at); } Type::Unknown }
            _ => Type::Unknown }); } o });
    let sum = |f: fn(&Found) -> usize| l.iter().map(f).sum::<usize>(); let mut lists = vec![List::default(); sum(|x| x.types.len())]; let (mut types, mut parts, mut args) = (Vec::with_capacity(lists.len()), Vec::with_capacity(sum(|x| x.parts.len())), Vec::with_capacity(sum(|x| x.args.len()))); let (mut methods, mut only, mut secret, mut loose) = (vec![], vec![], vec![], vec![]);
    for x in l { for (i, mut l, part) in x.lists { l.at.at += if part { parts.len() } else { args.len() } as u32; lists[i as usize] = l; } types.extend(x.types); parts.extend(x.parts); args.extend(x.args); methods.extend(x.methods); only.push(x.only); secret.extend(x.secret); loose.extend(x.loose); } loose.sort_unstable();
    let get = |i: u32| lists.get(i.wrapping_sub(first) as usize).copied().unwrap_or_default(); let long = Mutex::new(vec![]);
    change(&mut types, 1 << 14, |i, t| match t { Type::Parts { parts, .. } => { let l = get(parts.at); if l.more != 0 { long.lock().unwrap().push((i, parts.at)); } *parts = l.at; } Type::Call { args, .. } => *args = get(args.at).at, _ => {} });
    // Types that are only announced somewhere, each with the one that is written out under the same name no other type has.
    let mut full: Map<u64, u32> = Map::default(); for (h, i, _) in only.iter().flatten().filter(|x| x.2) { full.entry(*h).or_insert(*i); } let exact = pieces(only.len(), 1, |a, _| only[a].iter().filter(|x| !x.2).filter_map(|(h, i, _)| full.get(h).map(|f| (*i, *f))).collect::<Vec<_>>()).into_iter().flatten().collect();
    // A method also takes what it belongs to, and a list that did not fit into one record goes on in another.
    for (i, t) in methods { if let Type::Call { args: a, .. } = &mut types[i as usize] { let from = args.len() as u32; args.push(t); args.extend_from_within(a.at as usize..(a.at + a.n) as usize); *a = Span { at: from, n: a.n + 1 }; } }
    let mut long = long.into_inner().unwrap(); long.sort_unstable(); for (i, mut m) in long { let from = parts.len() as u32; while m != 0 { let l = get(m); parts.extend_from_within(l.at.at as usize..(l.at.at + l.at.n) as usize); m = l.more; } if let Type::Parts { parts: p, .. } = &mut types[i] { *p = Span { at: from, n: parts.len() as u32 - from }; } }
    (types, parts, args, first, exact, secret, crate::casts::Unique { exact: if all { full } else { Map::default() }, loose })
}
/// Addresses in the order they are in, each once, and for every small piece of the program which is the first after its start.
fn by_place(mut l: Vec<Fix>, end: u32) -> (Vec<Fix>, Vec<u32>) {
    if !pieces(l.len(), 1 << 18, |a, e| l[a.max(1) - 1..e].windows(2).all(|w| w[0].at < w[1].at)).into_iter().all(|x| x) { l = sort(l, |f| f.at); l.dedup_by_key(|f| f.at); }
    let near = fill((end >> NEAR) as usize + 2, 1 << 16, |a, e| { let l = &l; let to = |k: usize| (k as u64) << NEAR; let mut i = l.partition_point(|f| (f.at as u64) < to(a)); (a..e).map(move |k| { while i < l.len() && (l[i].at as u64) < to(k) { i += 1; } i as u32 }) }); (l, near)
}
/// The parts in one list, and the number of the list it goes on in.
fn fields(mut r: &[u8], out: &mut Vec<Part>, list: &dyn Fn(u32, &mut dyn FnMut(&[u8]))) -> Option<u32> {
    // What can be called through a table is part of how a thing looks: whoever has one may call it.
    let first = |attr: u16| matches!(attr >> 2 & 7, 4 | 6);
    while r.len() >= 2 { if r[0] >= 0xf0 { r = r.get((r[0] & 15).max(1) as usize..)?; continue; } let k = u16at(r, 0); let b = &r[2..]; match k {
        0x150d => { let (n, x) = number(b.get(6..)?)?; let (t, x) = text_then(x); out.push(Part { at: n as u32, name: word(&t), ty: u32at(b, 2) }); r = x; }
        0x1502 => { let (n, x) = number(b.get(2..)?)?; let (t, x) = text_then(x); out.push(Part { at: 0, name: word(&format!("{t}={n}")), ty: 0 }); r = x; }
        0x1400 | 0x151a => { let (n, x) = number(b.get(6..)?)?; out.push(Part { at: n as u32, name: nameless(), ty: u32at(b, 2) }); r = x; }
        0x1401 | 0x1402 => { let (n, x) = number(b.get(10..)?)?; let (at, x) = number(x)?; out.push(Part { at: n as u32, name: word(&format!("virtual {at}")), ty: u32at(b, 2) }); r = x; }
        0x1404 => return Some(u32at(b, 2)), 0x1409 => r = b.get(6..)?, 0x150e | 0x1510 => r = text_then(b.get(6..)?).1,
        0x150f => { let (t, x) = text_then(b.get(6..)?); r = x; list(u32at(b, 2), &mut |mut l| while l.len() >= 8 { let v = first(u16at(l, 0)); if v && l.len() >= 12 { out.push(Part { at: u32at(l, 8), name: word(&format!("{t}()")), ty: u32at(l, 4) }); } l = l.get(if v { 12 } else { 8 }..).unwrap_or(&[]); }); }
        0x1511 => { let v = first(u16at(b, 0)); let (t, x) = text_then(b.get(if v { 10 } else { 6 }..)?); r = x; if v { out.push(Part { at: u32at(b, 6), name: word(&format!("{t}()")), ty: u32at(b, 2) }); } } _ => return None } } Some(0)
}
