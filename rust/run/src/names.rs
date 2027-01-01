//! What a program made up and gave away: numbers of orders, of sessions, of forms. Whoever got such a name sends it back later on. A new version
//! may make up other ones, so a name in what comes in has to become the one that this version gave away in the same place.
use std::collections::{HashMap, HashSet};
use std::sync::Arc;

/// Where a name first was: which answer to which connection, and what was around it.
#[derive(Clone)] struct Place { name: Box<[u8]>, before: Box<[u8]>, after: Box<[u8]> }
#[derive(Default)] struct Answer { /** All names in it, old ones too, as one number. */ all: u64, new: Vec<Place>, /** What may be one long name although it does not look like one word. */ long: Vec<Place>, /** How much of it was read. */ read: usize }
/// All names that one life made up.
#[derive(Default)] pub struct Names { /** After how many things each of them was first said. */ known: HashMap<Box<[u8]>, usize>, answers: HashMap<(u64, u32), Answer> }
pub type Turn = HashMap<Box<[u8]>, Box<[u8]>>;

/// Goes through the words of a text; what is written as %3D is not part of one.
pub fn words(b: &[u8], mut i: usize, mut f: impl FnMut(usize, usize)) { while i < b.len() { if b[i] == b'%' && i + 2 < b.len() && b[i + 1].is_ascii_hexdigit() && b[i + 2].is_ascii_hexdigit() { i += 3; continue; } if !part(b[i]) { i += 1; continue; } let from = i; while i < b.len() && part(b[i]) { i += 1; } if i - from >= 4 && i - from <= 8192 { f(from, i); } } }
/// Goes through what may be one name although there is more in it than letters: a key in base64 has `+` and `/` in it, and `=` at its end. It is told as it is
/// by itself, since the same one may also be written as %2F or \/.
fn blobs(b: &[u8], mut i: usize, mut f: impl FnMut(usize, usize, Vec<u8>)) {
    while i < b.len() { let (from, mut own, mut glue, mut kinds) = (i, vec![], false, 0u8); while let Some((c, n)) = one(b, i) { if c == b'=' { /* Only at the end: a name and its value are two things. */ let mut j = i; let mut k = 0; while let Some((b'=', n)) = one(b, j) { j += n; k += 1; } if k > 2 || one(b, j).is_some() || own.is_empty() { break; } own.resize(own.len() + k, b'='); i = j; glue = true; break; } glue |= !part(c); kinds |= if c.is_ascii_digit() { 1 } else if c.is_ascii_uppercase() { 2 } else if c.is_ascii_lowercase() { 4 } else { 0 }; own.push(c); i += n; }
        if glue && kinds == 7 && (16..=8192).contains(&own.len()) { f(from, i, own); } if i == from { i += 1; } }
}
/// One letter of such a name, and how much room it takes.
fn one(b: &[u8], i: usize) -> Option<(u8, usize)> { let c = *b.get(i)?; if part(c) || matches!(c, b'+' | b'/' | b'=') { return Some((c, 1)); } if c == b'\\' && b.get(i + 1) == Some(&b'/') { return Some((b'/', 2)); } if c != b'%' { return None; } match (b.get(i + 1)?, b.get(i + 2)?.to_ascii_uppercase()) { (b'2', b'B') => Some((b'+', 3)), (b'2', b'F') => Some((b'/', 3)), (b'3', b'D') => Some((b'=', 3)), _ => None } }
/// Writes such a name in the way in which another one was written.
fn like(was: &[u8], n: &[u8]) -> Vec<u8> { let (coded, back) = (was.contains(&b'%'), was.windows(2).any(|w| w == b"\\/")); let mut o = Vec::with_capacity(n.len() + 16); for c in n { match c { b'+' | b'/' | b'=' if coded => o.extend_from_slice(match c { b'+' => b"%2B", b'/' => b"%2F", _ => b"%3D" }), b'/' if back => o.extend_from_slice(b"\\/"), c => o.push(*c) } } o }
/// Whether two such names have nothing in common. Places in a directory often have, and are several names.
fn apart(a: &[u8], b: &[u8]) -> bool { let l = |b: &[u8]| -> HashSet<Box<[u8]>> { b.split(|c| !part(*c)).filter(|w| w.len() > 1).map(|w| w.into()).collect() }; l(a).is_disjoint(&l(b)) }
fn part(c: u8) -> bool { c.is_ascii_alphanumeric() || c == b'_' || c == b'-' }
/// Whether something may be made up. Being too generous does no harm: only what the other version calls something else in the same place is changed.
fn may(w: &[u8]) -> bool { let n = w.iter().filter(|c| c.is_ascii_digit()).count(); n > 0 || w.iter().all(|c| matches!(c, b'a'..=b'f')) || w.len() >= 6 && w.iter().skip(1).any(|c| c.is_ascii_uppercase()) && w.iter().any(|c| c.is_ascii_lowercase()) }
fn number(w: &[u8]) -> bool { w.len() < 10 && w.iter().all(|c| c.is_ascii_digit()) }
fn text(c: Option<&u8>) -> bool { c.is_none_or(|c| (b' '..=b'~').contains(c) || c.is_ascii_whitespace()) }

impl Names {
    /// Reads on in an answer. What came in from outside before is not made up.
    pub fn read(&mut self, conn: u64, nth: u32, b: &[u8], given: &HashSet<Box<[u8]>>, at: usize, mut seen: impl FnMut(&[u8])) {
        let a = self.answers.entry((conn, nth)).or_default(); let mut from = a.read.min(b.len()); a.read = b.len(); if from > 0 && from < b.len() { while from > 0 && part(b[from]) && part(b[from - 1]) { from -= 1; } }
        words(b, from, |i, j| { let w = &b[i..j]; if !may(w) || !text(i.checked_sub(1).map(|i| &b[i])) || !text(b.get(j)) { return; } for c in w { a.all = (a.all ^ *c as u64).wrapping_mul(0x100000001b3); } a.all = a.all.rotate_left(7) ^ 1; seen(w); if self.known.contains_key(w) || given.contains(w) { return; } self.known.insert(w.into(), at); a.new.push(Place { name: w.into(), before: b[i.saturating_sub(48)..i].into(), after: b[j..(j + 16).min(b.len())].into() }); });
        while from > 0 && (one(b, from - 1).is_some() || matches!(b[from - 1], b'%' | b'\\')) { from -= 1; }
        blobs(b, from, |i, j, w| { if !text(i.checked_sub(1).map(|i| &b[i])) || !text(b.get(j)) { return; } seen(&w); if self.known.contains_key(&w[..]) || given.contains(&w[..]) { return; } self.known.insert(w[..].into(), at); a.long.push(Place { name: w.into(), before: b[i.saturating_sub(48)..i].into(), after: b[j..(j + 16).min(b.len())].into() }); });
    }
    /// After how many things a name was first said.
    pub fn since(&self, w: &[u8]) -> Option<usize> { self.known.get(w).copied() }
    /// How long an answer was.
    pub fn long(&self, conn: u64, nth: u32) -> usize { self.answers.get(&(conn, nth)).map_or(0, |a| a.read) }
    /// What came in, as far as it is not made up by the program itself.
    pub fn came(&self, b: &[u8], given: &mut HashSet<Box<[u8]>>) { words(b, 0, |i, j| { let w = &b[i..j]; if may(w) && !self.known.contains_key(w) && !given.contains(w) { given.insert(w.into()); } }); blobs(b, 0, |_, _, w| { if !self.known.contains_key(&w[..]) { given.insert(w.into()); } }); }
    /// How the names of an old answer are called in the new one.
    pub fn turn(&self, new: &Names, conn: u64, nth: u32, to: &mut Turn, from: (&Origin, &Origin)) {
        // What looks made by chance was also made up by whoever said it first, unless they were told it.
        let made = |x: &[u8], y: &[u8]| (!drawn(x) || from.0.own(x).is_some()) && (!drawn(y) || from.1.own(y).is_some());
        let (Some(a), Some(b)) = (self.answers.get(&(conn, nth)), new.answers.get(&(conn, nth))) else { return }; if a.all == b.all { return; }
        for (i, j) in pairs(&a.long, &b.long) { let (x, y) = (&a.long[i].name, &b.long[j].name); if x == y { to.remove(x); } else if apart(x, y) { to.insert(x.clone(), y.clone()); } }
        for (i, j) in pairs(&a.new, &b.new) { let (x, y) = (&a.new[i].name, &b.new[j].name); if x == y || number(x) && number(y) { to.remove(x); } else if made(x, y) { to.insert(x.clone(), y.clone()); } }
    }
}
/// Which name in an old answer is in the same place as which one in the new.
fn pairs(a: &[Place], b: &[Place]) -> Vec<(usize, usize)> { let mut l = vec![]; if a.is_empty() || b.is_empty() { return l; } let mut used = vec![false; b.len()];
        for (i, x) in a.iter().enumerate() {
            let near = |y: &Place| x.before.iter().rev().zip(y.before.iter().rev()).take_while(|(x, y)| x == y).count() + x.after.iter().zip(y.after.iter()).take_while(|(x, y)| x == y).count();
            let best = (i.saturating_sub(64)..(i + 64).min(b.len())).filter(|j| !used[*j]).map(|j| (if b[j].name == x.name { 99 } else { near(&b[j]) }, std::cmp::Reverse(j.abs_diff(i)), j)).max(); let Some((_, _, j)) = best.filter(|b| b.0 >= 4) else { continue }; used[j] = true; l.push((i, j));
        }
    l
}

/// Names that are taken. A new version may have made up fewer names than the old one by the time it takes over, and would then make up, for something new,
/// one that somebody outside already has for something else: whoever asks for theirs would get what belongs to somebody else. So such a name has another one
/// outside, and is translated on its way out and back in.
#[derive(Default)] pub struct Taken { /** What older versions gave away and the one in front does not know of. */ names: HashSet<Box<[u8]>>, out: Turn, back: Turn, /** The same for numbers of 16 bytes that are not written out. */ raw: HashMap<[u8; 16], Box<[u8]>>, raw_out: HashMap<[u8; 16], [u8; 16]>, raw_back: HashMap<[u8; 16], [u8; 16]> }
/// Whether something looks as if chance had made it. What is only written down somewhere does not, nor what proves what a file has in it, since others check that.
pub fn drawn(w: &[u8]) -> bool {
    if !(16..=512).contains(&w.len()) || w.starts_with(b"sha256-") || w.starts_with(b"sha384-") || w.starts_with(b"sha512-") { return false; } let digits = w.iter().filter(|c| c.is_ascii_digit()).count(); if digits < w.len() / 12 || digits == 0 || !w.iter().any(|c| c.is_ascii_alphabetic()) { return false; }
    let turns = w.windows(2).filter(|p| p[0].is_ascii_alphanumeric() && p[1].is_ascii_alphanumeric() && p[0].is_ascii_digit() != p[1].is_ascii_digit()).count(); w.iter().all(|c| c.is_ascii_hexdigit() || *c == b'-') && turns >= 2 || turns >= 5 || w.iter().any(|c| c.is_ascii_uppercase()) && w.iter().any(|c| c.is_ascii_lowercase()) && turns >= 3
}
/// A text with the names that look made by chance called otherwise. Its length stays what it is.
pub fn called<'a>(b: &'a [u8], to: &Turn) -> std::borrow::Cow<'a, [u8]> { if to.is_empty() { return b.into(); } let mut l = vec![]; words(b, 0, |i, j| if let Some(n) = to.get(&b[i..j]) { if n.len() == j - i && drawn(n) { l.push((i, n)); } }); if l.is_empty() { return b.into(); } let mut o = b.to_vec(); for (i, n) in l { o[i..i + n.len()].copy_from_slice(n); } o.into() }
/// A text without the names in it: all of them look the same.
pub fn plain(b: &[u8]) -> std::borrow::Cow<'_, [u8]> { let mut l = vec![]; words(b, 0, |i, j| if drawn(&b[i..j]) { l.push(i..j); }); if l.is_empty() { return b.into(); } let mut o = b.to_vec(); for r in l { o[r].fill(b'0'); } o.into() }
/// Where a version has its names from: whether it made them up or was told them, by somebody who came or by somebody it called, and after how many things.
#[derive(Default)] pub struct Origin(HashMap<Box<[u8]>, (bool, usize)>);
impl Origin {
    fn add(&mut self, b: &[u8], own: bool, at: usize) { words(b, 0, |i, j| if drawn(&b[i..j]) && !self.0.contains_key(&b[i..j]) { self.0.insert(b[i..j].into(), (own, at)); }); }
    pub fn said(&mut self, b: &[u8], at: usize) { self.add(b, true, at); }
    pub fn told(&mut self, b: &[u8], at: usize) { self.add(b, false, at); }
    /// What the lives before this one said and were told still stands, if it has not said anything about it itself.
    pub fn after(&mut self, old: Origin) { for (w, o) in old.0 { self.0.entry(w).or_insert(o); } }
    fn own(&self, w: &[u8]) -> Option<usize> { self.0.get(w).filter(|o| o.0).map(|o| o.1) }
}
/// The old version asked this after `i` things, and the new one asks the same with other names in it. What both of them make up here is the same thing: `to` is how the
/// new one calls what the old one named, `out` the other way round. What they have from somewhere else, or had before, is not.
pub fn pair(old: (&[u8], &Origin, usize), new: (&[u8], &Origin), to: &mut Turn, out: &mut Turn) { let names = |b: &[u8]| { let mut l: Vec<Box<[u8]>> = vec![]; words(b, 0, |i, j| if drawn(&b[i..j]) { l.push(b[i..j].into()); }); l }; let (a, b) = (names(old.0), names(new.0)); if a.len() != b.len() { return; } for (y, x) in a.into_iter().zip(b) { if x != y && x.len() == y.len() && !new.1.0.contains_key(&x) && old.1.own(&y) == Some(old.2) && !out.contains_key(&x) && !to.contains_key(&y) { to.insert(y.clone(), x.clone()); out.insert(x, y); } } }
/// The 16 bytes that a name of 32 hexadecimal digits stands for.
fn number_of(w: &[u8]) -> Option<[u8; 16]> { let mut o = [0; 16]; let mut n = 0; for c in w.iter().filter(|c| **c != b'-') { if n == 32 { return None; } o[n / 2] = o[n / 2] << 4 | (*c as char).to_digit(16)? as u8; n += 1; } (n == 32).then_some(o) }
/// The first 8 bytes that a name is written from, in hexadecimal digits or in base64. What some kinds of names say about themselves in there does not count.
pub fn stuff(w: &[u8]) -> Option<u64> {
    let hex: Vec<u8> = w.iter().filter(|c| **c != b'-').take(16).map_while(|c| (*c as char).to_digit(16).map(|n| n as u8)).collect(); let mut o = [0u8; 8]; if hex.len() == 16 { for i in 0..8 { o[i] = hex[2 * i] << 4 | hex[2 * i + 1]; } return Some(bare(o)); }
    let (mut n, mut all) = (0, 0u128); for c in w.iter().take(11) { let v = match c { b'A'..=b'Z' => c - b'A', b'a'..=b'z' => c - b'a' + 26, b'0'..=b'9' => c - b'0' + 52, b'-' | b'+' => 62, b'_' | b'/' => 63, _ => return None }; all = all << 6 | v as u128; n += 1; } if n < 11 { return None; } o.copy_from_slice(&((all >> 2) as u64).to_be_bytes()); Some(bare(o))
}
pub fn bare(mut b: [u8; 8]) -> u64 { b[6] &= 15; u64::from_be_bytes(b) }
/// Another name that looks the same.
fn another(w: &[u8]) -> Box<[u8]> { use std::hash::{BuildHasher, Hasher}; let mut o = w.to_vec(); let hex = w.iter().all(|c| c.is_ascii_hexdigit() || *c == b'-'); let chance = std::collections::hash_map::RandomState::new(); let from = w.len() - 12; for (i, c) in o.iter_mut().enumerate().skip(from) { let mut h = chance.build_hasher(); h.write_usize(i); let n = h.finish(); *c = match *c { b'0'..=b'9' | b'a'..=b'f' if hex => b"0123456789abcdef"[n as usize % 16], b'0'..=b'9' | b'A'..=b'F' if hex => b"0123456789ABCDEF"[n as usize % 16], b'0'..=b'9' => b'0' + (n % 10) as u8, b'a'..=b'z' => b'a' + (n % 26) as u8, b'A'..=b'Z' => b'A' + (n % 26) as u8, c => c }; } o.into() }
impl Taken {
    /// Another version is in front. `t` is how it calls what the old one called otherwise, `asked` what the old one had called what the new one has named in what
    /// it asked outside: there it has the old name.
    pub fn turn(&mut self, old: &Origin, new: &Origin, t: &Turn, asked: &Turn) { self.names.extend(old.0.iter().filter(|(w, o)| o.0 && !new.0.contains_key(*w)).map(|(w, _)| w.clone())); let out = &self.out; self.names.retain(|w| !new.0.contains_key(w) && !out.contains_key(w)); self.raw = self.names.iter().filter_map(|w| Some((number_of(w)?, w.clone()))).collect(); let was = std::mem::take(&mut self.out); for (x, y) in asked { self.out.insert(x.clone(), was.get(y).unwrap_or(y).clone()); } for (k, v) in was { let k = t.get(&k).cloned().unwrap_or(k); self.out.entry(k).or_insert(v); } self.out.retain(|a, b| a != b); self.back = self.out.iter().map(|(a, b)| (b.clone(), a.clone())).collect(); self.numbers(); }
    /// The version in front calls one thing what another one is called outside, for example when all its names have moved on by one. `t`: what it calls what is outside.
    /// `cast`: what both versions got from chance. Whatever was made of that keeps the name it has outside for good: it means nothing by itself, unlike what is
    /// worked out from what a file has in it, which is rightly something else now.
    /// `moved`: which of these pairs can be shown to be the same thing, where nobody can tell from the name what it was made of. What is called after what a file has in it is not.
    pub fn mixed(&mut self, t: &Turn, cast: impl FnOnce(&HashSet<u64>) -> [HashSet<u64>; 2], moved: impl FnOnce(&[(&[u8], &[u8])]) -> HashSet<Box<[u8]>>) {
        let free: Vec<(u64, u64, &[u8])> = t.iter().filter(|(y, x)| x != y && x.len() == y.len() && !self.out.contains_key(*x)).filter_map(|(y, x)| Some((stuff(y)?, stuff(x)?, &y[..]))).collect();
        let [a, b] = if free.is_empty() { Default::default() } else { cast(&free.iter().flat_map(|f| [f.0, f.1]).collect()) }; let same: HashSet<&[u8]> = free.iter().filter(|f| a.contains(&f.0) && b.contains(&f.1)).map(|f| f.2).collect();
        let l: Vec<(&[u8], &[u8])> = t.iter().filter(|(y, x)| x != y && x.len() == y.len() && x.len() >= 8 && !number(x) && t.contains_key(*x) && !same.contains(&y[..]) && !self.out.contains_key(*x)).map(|(y, x)| (&y[..], &x[..])).collect(); let more = if l.is_empty() { HashSet::new() } else { moved(&l) };
        for (y, x) in t { if x != y && x.len() == y.len() && (more.contains(y) || same.contains(&y[..])) && !self.out.contains_key(x) { self.out.insert(x.clone(), y.clone()); self.back.insert(y.clone(), x.clone()); } } self.numbers(); }
    /// Whether a long answer stops in the middle of a name that is called something else outside, since the rest of it has yet to come.
    pub fn cut(&self, b: &[u8]) -> bool { if b.len() < 4096 || self.out.is_empty() { return false; } let t = &b[b.iter().rposition(|c| !part(*c)).map_or(0, |i| i + 1)..]; !t.is_empty() && self.out.keys().any(|k| k.len() > t.len() && k.starts_with(t)) }
    /// Whether this is called something else outside.
    pub fn other(&self, w: &[u8]) -> bool { self.out.contains_key(w) }
    fn numbers(&mut self) { self.raw_out = self.out.iter().filter_map(|(a, b)| Some((number_of(a)?, number_of(b)?))).collect(); self.raw_back = self.raw_out.iter().map(|(a, b)| (*b, *a)).collect(); }
    pub fn none(&self) -> bool { self.names.is_empty() && self.out.is_empty() }
    fn numbers_in(b: &mut [u8], to: &HashMap<[u8; 16], [u8; 16]>, how: &mut Vec<Piece>) { if to.is_empty() { return; } let (mut i, k) = (0, how.len()); while i + 16 <= b.len() { if let Some(n) = to.get(&b[i..i + 16]).filter(|_| how[..k].iter().all(|p| p.at.end <= i || p.at.start >= i + 16)) { b[i..i + 16].copy_from_slice(n); how.push(Piece { at: i..i + 16, new: n[..].into(), size: false }); i += 16; } else { i += 1; } } how.sort_by_key(|p| p.at.start); }
    fn names_in(b: &mut [u8], to: &Turn, how: &mut Vec<Piece>) { if to.is_empty() { return; } words(b, 0, |i, j| if let Some(n) = to.get(&b[i..j]) { how.push(Piece { at: i..j, new: n.clone(), size: false }); }); for p in how { b[p.at.clone()].copy_from_slice(&p.new); } }
    /// What the version in front says, as it is said outside, and `how` that is. Gives back the names that got another one just now, the other one first.
    pub fn outward(&mut self, b: &mut [u8], how: &mut Vec<Piece>) -> Vec<(Box<[u8]>, Box<[u8]>)> {
        let mut new = vec![]; if self.none() { return new; } if !self.names.is_empty() { let mut l: Vec<Box<[u8]>> = vec![]; words(b, 0, |i, j| if self.names.contains(&b[i..j]) { l.push(b[i..j].into()); }); if !self.raw.is_empty() { for w in b.windows(16) { if let Some(n) = self.raw.get(w) { l.push(n.clone()); } } } for w in l { if !self.names.remove(&w) { continue; } if let Some(n) = number_of(&w) { self.raw.remove(&n); } let o = another(&w); self.out.insert(w.clone(), o.clone()); self.back.insert(o.clone(), w.clone()); new.push((o, w)); } if !new.is_empty() { self.numbers(); } }
        Self::names_in(b, &self.out, how); Self::numbers_in(b, &self.raw_out, how); new
    }
    /// What comes in, as the version in front calls it. A name that somebody outside tells it is not made up again.
    pub fn inward(&mut self, b: &mut [u8]) -> Vec<Piece> { let mut how = vec![]; if self.none() { return how; } Self::names_in(b, &self.back, &mut how); Self::numbers_in(b, &self.raw_back, &mut how); self.came(b); how }
    pub fn came(&mut self, b: &[u8]) { if self.names.is_empty() { return; } let mut l: Vec<Box<[u8]>> = vec![]; words(b, 0, |i, j| if self.names.contains(&b[i..j]) { l.push(b[i..j].into()); }); if !self.raw.is_empty() { for w in b.windows(16) { if let Some(n) = self.raw.get(w) { l.push(n.clone()); } } } for w in l { self.names.remove(&w); if let Some(n) = number_of(&w) { self.raw.remove(&n); } } }
}

/// Where the body of a request begins, and how long it says it is, if this is the beginning of one.
fn request(b: &[u8]) -> Option<(usize, usize, std::ops::Range<usize>)> { let line = b.iter().take(8192).position(|c| *c == b'\r')?; if !b[..line].ends_with(b"HTTP/1.1") && !b[..line].ends_with(b"HTTP/1.0") { return None; } let end = b.windows(4).position(|w| w == b"\r\n\r\n")? + 4; let mut i = line + 2; while i < end - 2 { let j = i + b[i..end].iter().position(|c| *c == b'\r')?; if j - i > 15 && b[i..i + 15].eq_ignore_ascii_case(b"content-length:") { let from = i + 15 + b[i + 15..j].iter().take_while(|c| **c == b' ').count(); let to = from + b[from..j].iter().take_while(|c| c.is_ascii_digit()).count(); return Some((end, std::str::from_utf8(&b[from..to]).ok()?.parse().ok()?, from..to)); } i = j + 2; } None }
/// How much of a request is still missing.
pub fn missing(b: &[u8]) -> usize { request(b).map_or(0, |(end, n, _)| (end + n).saturating_sub(b.len())) }
/// A piece of what came in that reads otherwise now: a name, or the number that says how long all of it is.
#[derive(Clone, Debug)] pub struct Piece { pub at: std::ops::Range<usize>, pub new: Box<[u8]>, pub size: bool }
/// The names in a text that are called something else now, the long ones first.
fn others(b: &[u8], to: &Turn, mut f: impl FnMut(usize, usize, Box<[u8]>)) { let mut l = vec![]; blobs(b, 0, |i, j, w| if let Some(n) = to.get(&w[..]) { l.push((i, j, like(&b[i..j], n).into())); }); let n = l.len(); words(b, 0, |i, j| if let Some(w) = to.get(&b[i..j]) { if l[..n].iter().all(|x| j <= x.0 || i >= x.1) { l.push((i, j, w.clone())); } }); l.sort_by_key(|x| x.0); for (i, j, n) in l { f(i, j, n); } }
/// What came in, with the names that this version uses, and what was changed for that. `more` is what comes after it on the same connection.
pub fn turned(b: &[u8], to: &Turn, more: &dyn Fn(usize) -> Vec<u8>, live: bool) -> Option<(Arc<[u8]>, Vec<Piece>)> {
    if to.is_empty() { return None; } let head = request(b); let (end, long) = head.as_ref().map_or((0, 0..0), |h| (h.0, h.2.clone())); let (mut how, mut grown) = (vec![], 0isize);
    // Somebody who asks whether what they have is still the newest has what the old version gave them.
    let old = |i: usize| live && i < end && { let l = b[..i].iter().rposition(|c| *c == b'\n').map_or(0, |l| l + 1); b[l..].len() > 3 && b[l..l + 3].eq_ignore_ascii_case(b"if-") };
    others(b, to, |i, j, n| { if old(i) || i < long.end && j > long.start { return; } if i >= end { grown += n.len() as isize - (j - i) as isize; } how.push(Piece { at: i..j, new: n, size: false }); });
    if let Some((end, n, _)) = head { let miss = (end + n).saturating_sub(b.len()); if miss > 0 { let m = more(miss); let m = &m[..miss.min(m.len())]; others(m, to, |i, j, n| grown += n.len() as isize - (j - i) as isize); } if grown != 0 { let at = how.iter().position(|p| p.at.start >= long.end).unwrap_or(how.len()); how.insert(at, Piece { at: long, new: (n as isize + grown).to_string().into_bytes().into(), size: true }); } }
    if how.is_empty() { return None; } let (mut o, mut last) = (Vec::with_capacity(b.len() + 64), 0); for p in &how { o.extend_from_slice(&b[last..p.at.start]); o.extend_from_slice(&p.new); last = p.at.end; } o.extend_from_slice(&b[last..]); Some((o.into(), how))
}

#[cfg(test)] mod tests { use super::*;
    fn t(s: &str) -> Vec<u8> { s.as_bytes().to_vec() }
    #[test] fn a_name_becomes_what_the_new_version_calls_it() {
        let given = HashSet::new(); let (mut a, mut b) = (Names::default(), Names::default()); a.read(1, 1, &t("HTTP/1.1 201 Created\r\nContent-Length: 27\r\n\r\n{\"title\":\"x\",\"id\":\"a3f1\"}"), &given, 0, |_| {}); b.read(1, 1, &t("HTTP/1.1 201 Created\r\nContent-Length: 34\r\n\r\n{\"title\":\"x\",\"id\":\"N6n8vvDY9FQ\"}"), &given, 0, |_| {}); let mut to = Turn::new(); a.turn(&b, 1, 1, &mut to, (&says(b""), &says(b""))); assert_eq!(to.len(), 1);
        let r = turned(&t("PATCH /posts/a3f1 HTTP/1.1\r\nContent-Length: 13\r\nIf-Match: a3f1\r\n\r\n{\"id\":\"a3f1\"}"), &to, &|_| vec![], true).unwrap().0; assert_eq!(&*r, &t("PATCH /posts/N6n8vvDY9FQ HTTP/1.1\r\nContent-Length: 20\r\nIf-Match: a3f1\r\n\r\n{\"id\":\"N6n8vvDY9FQ\"}")[..]);
        let r = turned(&t("PATCH /posts/a3f1 HTTP/1.1\r\nContent-Length: 13\r\n\r\n"), &to, &|_| t("{\"id\":\"a3f1\"}"), true).unwrap().0; assert!(r.windows(18).any(|w| w == b"Content-Length: 20"));
    }
    #[test] fn what_somebody_else_named_stays() { let mut given = HashSet::new(); let (mut a, mut b) = (Names::default(), Names::default()); a.came(b"id=77aa88bb", &mut given); a.read(1, 1, b"you said 77aa88bb", &given, 0, |_| {}); b.read(1, 1, b"you said 99cc00dd", &given, 0, |_| {}); let mut to = Turn::new(); a.turn(&b, 1, 1, &mut to, (&says(b""), &says(b""))); assert!(to.is_empty()); }
    #[test] fn names_that_moved_on_by_one_are_not_mixed_up() { let given = HashSet::new(); let (mut a, mut b) = (Names::default(), Names::default()); for (n, (x, y)) in [("aa11", "bb22"), ("bb22", "cc33")].iter().enumerate() { a.read(n as u64, 1, format!("{{\"id\":\"{x}\"}}").as_bytes(), &given, 0, |_| {}); b.read(n as u64, 1, format!("{{\"id\":\"{y}\"}}").as_bytes(), &given, 0, |_| {}); } let mut to = Turn::new(); for n in 0..2 { a.turn(&b, n, 1, &mut to, (&says(b""), &says(b""))); } assert_eq!(&*turned(b"aa11 bb22", &to, &|_| vec![], true).unwrap().0, b"bb22 cc33"); }
    #[test] fn what_chance_made_keeps_its_name_outside() { let (y, x, z, v): (&[u8], &[u8], &[u8], &[u8]) = (b"7605c84f-2f1e-49bf-b0bb-670d5e0903a9", b"e1f3202c-e6a8-4bb3-9d27-74553e1fa42f", b"2ba7c95e7d33ba7c95e7d33aa7c95e1f", b"9fd1a5b0c44e9fd1a5b0c44e77d1a5b0"); let t: Turn = [(y.into(), x.into()), (z.into(), v.into())].into();
        let of = |b: [u8; 8]| HashSet::from([bare(b)]); let mut k = Taken::default(); k.mixed(&t, |_| [of([0x76, 5, 0xc8, 0x4f, 0x2f, 0x1e, 0xa9, 0xbf]), of([0xe1, 0xf3, 0x20, 0x2c, 0xe6, 0xa8, 0x0b, 0xb3])], |_| HashSet::new()); let mut b = [x, b" ", v].concat(); k.outward(&mut b, &mut vec![]); assert_eq!(b, [y, b" ", v].concat()); assert_eq!(stuff(b"AAECAwQFBgcICQ"), Some(bare([0, 1, 2, 3, 4, 5, 6, 7]))); }
    #[test] fn a_key_with_other_signs_in_it_is_one_name() {
        let given = HashSet::new(); let (mut a, mut b) = (Names::default(), Names::default()); a.read(1, 1, br#"{"token":"Pl7lho/jLdR+UPpXnE5f/gx5rI0==","at":"/p/pad-a1b2/Files1"}"#, &given, 0, |_| {}); b.read(1, 1, br#"{"token":"Gvf/wLTErrTGm8Buzcried8D+rw06==","at":"/p/pad-c3d4/Files1"}"#, &given, 0, |_| {}); let mut to = Turn::new(); a.turn(&b, 1, 1, &mut to, (&says(b""), &says(b"")));
        assert_eq!(&*turned(b"Bearer Pl7lho/jLdR+UPpXnE5f/gx5rI0==\r\ntoken=Pl7lho%2FjLdR%2BUPpXnE5f%2Fgx5rI0%3D%3D; /p/pad-a1b2/x", &to, &|_| vec![], true).unwrap().0, &b"Bearer Gvf/wLTErrTGm8Buzcried8D+rw06==\r\ntoken=Gvf%2FwLTErrTGm8Buzcried8D%2Brw06%3D%3D; /p/pad-c3d4/x"[..]);
    }
    fn says(b: &[u8]) -> Origin { let mut o = Origin::default(); o.said(b, 1); o }
    #[test] fn a_name_that_is_taken_gets_another_one() {
        let (a, b) = (b"id 28b0f3de-1c2d-4e5f-83de-dbcce1b3bca1 utf8mb4_general_ci", b"id 11b0f3de-1c2d-4e5f-83de-dbcce1b3bca1"); assert_eq!(says(a).0.len(), 1); let mut t = Taken::default(); t.turn(&says(a), &says(b), &Turn::new(), &Turn::new());
        let mut o = b.to_vec(); assert!(t.outward(&mut o, &mut vec![]).is_empty()); assert_eq!(&o, b); let mut o = a.to_vec(); let new = t.outward(&mut o, &mut vec![]); assert_eq!(new.len(), 1); assert_ne!(&o, a); assert_eq!(o.len(), a.len()); let mut again = a.to_vec(); assert!(t.outward(&mut again, &mut vec![]).is_empty()); assert_eq!(o, again);
        t.inward(&mut o); assert_eq!(&o, a); let mut raw = number_of(&a[3..39]).unwrap().to_vec(); let was = raw.clone(); t.outward(&mut raw, &mut vec![]); assert_ne!(raw, was); t.inward(&mut raw); assert_eq!(raw, was);
    }
    #[test] fn a_name_that_came_in_is_known() { let a = b"28b0f3de-1c2d-4e5f-83de-dbcce1b3bca1"; let mut t = Taken::default(); t.turn(&says(a), &Origin::default(), &Turn::new(), &Turn::new()); t.inward(&mut a.to_vec()); let mut o = a.to_vec(); t.outward(&mut o, &mut vec![]); assert_eq!(&o, a); let mut told = Origin::default(); told.told(a, 1); let mut t = Taken::default(); t.turn(&told, &Origin::default(), &Turn::new(), &Turn::new()); t.outward(&mut o, &mut vec![]); assert_eq!(&o, a); }
    #[test] fn what_somebody_outside_keeps_has_the_name_from_then() {
        let (y, x) = (b"put 28b0f3de-1c2d-4e5f-83de-dbcce1b3bca1 at 10:01", b"put 11b0f3de-1c2d-4e5f-83de-dbcce1b3bca1 at 10:02"); let (mut to, mut out) = (Turn::new(), Turn::new()); pair((y, &says(y), 1), (x, &says(x)), &mut to, &mut out); assert!(to.is_empty(), "it had that before"); let mut told = Origin::default(); told.told(y, 1); pair((y, &told, 1), (x, &Origin::default()), &mut to, &mut out); assert!(to.is_empty(), "the old one was told that");
        pair((y, &says(y), 1), (x, &Origin::default()), &mut to, &mut out); assert_eq!(&*called(b"28b0f3de-1c2d-4e5f-83de-dbcce1b3bca1", &to), b"11b0f3de-1c2d-4e5f-83de-dbcce1b3bca1"); let mut t = Taken::default(); t.turn(&Origin::default(), &Origin::default(), &to, &out); let mut o = b"get 11b0f3de-1c2d-4e5f-83de-dbcce1b3bca1".to_vec(); t.outward(&mut o, &mut vec![]); assert_eq!(&o, b"get 28b0f3de-1c2d-4e5f-83de-dbcce1b3bca1"); t.inward(&mut o); assert_eq!(&o, b"get 11b0f3de-1c2d-4e5f-83de-dbcce1b3bca1");
    }
}
