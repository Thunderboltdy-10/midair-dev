//! What a program made up and gave away: numbers of orders, of sessions, of forms. Whoever got such a name sends it back later on. A new version
//! may make up other ones, so a name in what comes in has to become the one that this version gave away in the same place.
use std::collections::{HashMap, HashSet};
use std::sync::Arc;

/// Where a name first was: which answer to which connection, and what was around it.
#[derive(Clone)] struct Place { name: Box<[u8]>, before: Box<[u8]>, after: Box<[u8]> }
#[derive(Default)] struct Answer { /** All names in it, old ones too, as one number. */ all: u64, new: Vec<Place>, /** How much of it was read. */ read: usize }
/// All names that one life made up.
#[derive(Default)] pub struct Names { known: HashSet<Box<[u8]>>, answers: HashMap<(u64, u32), Answer> }
pub type Turn = HashMap<Box<[u8]>, Box<[u8]>>;

/// Goes through the words of a text; what is written as %3D is not part of one.
fn words(b: &[u8], mut i: usize, mut f: impl FnMut(usize, usize)) { while i < b.len() { if b[i] == b'%' && i + 2 < b.len() && b[i + 1].is_ascii_hexdigit() && b[i + 2].is_ascii_hexdigit() { i += 3; continue; } if !part(b[i]) { i += 1; continue; } let from = i; while i < b.len() && part(b[i]) { i += 1; } if i - from >= 4 && i - from <= 512 { f(from, i); } } }
fn part(c: u8) -> bool { c.is_ascii_alphanumeric() || c == b'_' || c == b'-' }
/// Whether something may be made up. Being too generous does no harm: only what the other version calls something else in the same place is changed.
fn may(w: &[u8]) -> bool { let n = w.iter().filter(|c| c.is_ascii_digit()).count(); n > 0 || w.iter().all(|c| matches!(c, b'a'..=b'f')) || w.len() >= 6 && w.iter().skip(1).any(|c| c.is_ascii_uppercase()) && w.iter().any(|c| c.is_ascii_lowercase()) }
fn number(w: &[u8]) -> bool { w.len() < 10 && w.iter().all(|c| c.is_ascii_digit()) }
fn text(c: Option<&u8>) -> bool { c.is_none_or(|c| (b' '..=b'~').contains(c) || c.is_ascii_whitespace()) }

impl Names {
    /// Reads on in an answer. What came in from outside before is not made up.
    pub fn read(&mut self, conn: u64, nth: u32, b: &[u8], given: &HashSet<Box<[u8]>>, mut seen: impl FnMut(&[u8])) {
        let a = self.answers.entry((conn, nth)).or_default(); let mut from = a.read.min(b.len()); a.read = b.len(); if from > 0 && from < b.len() { while from > 0 && part(b[from]) && part(b[from - 1]) { from -= 1; } }
        words(b, from, |i, j| { let w = &b[i..j]; if !may(w) || !text(i.checked_sub(1).map(|i| &b[i])) || !text(b.get(j)) { return; } for c in w { a.all = (a.all ^ *c as u64).wrapping_mul(0x100000001b3); } a.all = a.all.rotate_left(7) ^ 1; seen(w); if self.known.contains(w) || given.contains(w) { return; } self.known.insert(w.into()); a.new.push(Place { name: w.into(), before: b[i.saturating_sub(48)..i].into(), after: b[j..(j + 16).min(b.len())].into() }); });
    }
    /// How long an answer was.
    pub fn long(&self, conn: u64, nth: u32) -> usize { self.answers.get(&(conn, nth)).map_or(0, |a| a.read) }
    /// What came in, as far as it is not made up by the program itself.
    pub fn came(&self, b: &[u8], given: &mut HashSet<Box<[u8]>>) { words(b, 0, |i, j| { let w = &b[i..j]; if may(w) && !self.known.contains(w) && !given.contains(w) { given.insert(w.into()); } }); }
    /// How the names of an old answer are called in the new one.
    pub fn turn(&self, new: &Names, conn: u64, nth: u32, to: &mut Turn) {
        let (Some(a), Some(b)) = (self.answers.get(&(conn, nth)), new.answers.get(&(conn, nth))) else { return }; if a.all == b.all || a.new.is_empty() || b.new.is_empty() { return; } let mut used = vec![false; b.new.len()];
        for (i, x) in a.new.iter().enumerate() {
            let near = |y: &Place| x.before.iter().rev().zip(y.before.iter().rev()).take_while(|(x, y)| x == y).count() + x.after.iter().zip(y.after.iter()).take_while(|(x, y)| x == y).count();
            let best = (i.saturating_sub(64)..(i + 64).min(b.new.len())).filter(|j| !used[*j]).map(|j| (if b.new[j].name == x.name { 99 } else { near(&b.new[j]) }, std::cmp::Reverse(j.abs_diff(i)), j)).max(); let Some((_, _, j)) = best.filter(|b| b.0 >= 4) else { continue }; used[j] = true; let y = &b.new[j].name; if *y == x.name || number(&x.name) && number(y) { to.remove(&x.name); } else { to.insert(x.name.clone(), y.clone()); }
        }
    }
}

/// Where the body of a request begins, and how long it says it is, if this is the beginning of one.
fn request(b: &[u8]) -> Option<(usize, usize, std::ops::Range<usize>)> { let line = b.iter().take(8192).position(|c| *c == b'\r')?; if !b[..line].ends_with(b"HTTP/1.1") && !b[..line].ends_with(b"HTTP/1.0") { return None; } let end = b.windows(4).position(|w| w == b"\r\n\r\n")? + 4; let mut i = line + 2; while i < end - 2 { let j = i + b[i..end].iter().position(|c| *c == b'\r')?; if j - i > 15 && b[i..i + 15].eq_ignore_ascii_case(b"content-length:") { let from = i + 15 + b[i + 15..j].iter().take_while(|c| **c == b' ').count(); let to = from + b[from..j].iter().take_while(|c| c.is_ascii_digit()).count(); return Some((end, std::str::from_utf8(&b[from..to]).ok()?.parse().ok()?, from..to)); } i = j + 2; } None }
/// How much of a request is still missing.
pub fn missing(b: &[u8]) -> usize { request(b).map_or(0, |(end, n, _)| (end + n).saturating_sub(b.len())) }
/// A piece of what came in that reads otherwise now: a name, or the number that says how long all of it is.
#[derive(Clone, Debug)] pub struct Piece { pub at: std::ops::Range<usize>, pub new: Box<[u8]>, pub size: bool }
/// What came in, with the names that this version uses, and what was changed for that. `more` is what comes after it on the same connection.
pub fn turned(b: &[u8], to: &Turn, more: &dyn Fn(usize) -> Vec<u8>, live: bool) -> Option<(Arc<[u8]>, Vec<Piece>)> {
    if to.is_empty() { return None; } let head = request(b); let (end, long) = head.as_ref().map_or((0, 0..0), |h| (h.0, h.2.clone())); let (mut how, mut grown) = (vec![], 0isize);
    // Somebody who asks whether what they have is still the newest has what the old version gave them.
    let old = |i: usize| live && i < end && { let l = b[..i].iter().rposition(|c| *c == b'\n').map_or(0, |l| l + 1); b[l..].len() > 3 && b[l..l + 3].eq_ignore_ascii_case(b"if-") };
    words(b, 0, |i, j| if let Some(n) = to.get(&b[i..j]) { if old(i) || i < long.end && j > long.start { return; } how.push(Piece { at: i..j, new: n.clone(), size: false }); if i >= end { grown += n.len() as isize - (j - i) as isize; } });
    if let Some((end, n, _)) = head { let miss = (end + n).saturating_sub(b.len()); if miss > 0 { let m = more(miss); let m = &m[..miss.min(m.len())]; words(m, 0, |i, j| if let Some(n) = to.get(&m[i..j]) { grown += n.len() as isize - (j - i) as isize; }); } if grown != 0 { let at = how.iter().position(|p| p.at.start >= long.end).unwrap_or(how.len()); how.insert(at, Piece { at: long, new: (n as isize + grown).to_string().into_bytes().into(), size: true }); } }
    if how.is_empty() { return None; } let (mut o, mut last) = (Vec::with_capacity(b.len() + 64), 0); for p in &how { o.extend_from_slice(&b[last..p.at.start]); o.extend_from_slice(&p.new); last = p.at.end; } o.extend_from_slice(&b[last..]); Some((o.into(), how))
}

#[cfg(test)] mod tests { use super::*;
    fn t(s: &str) -> Vec<u8> { s.as_bytes().to_vec() }
    #[test] fn a_name_becomes_what_the_new_version_calls_it() {
        let given = HashSet::new(); let (mut a, mut b) = (Names::default(), Names::default()); a.read(1, 1, &t("HTTP/1.1 201 Created\r\nContent-Length: 27\r\n\r\n{\"title\":\"x\",\"id\":\"a3f1\"}"), &given, |_| {}); b.read(1, 1, &t("HTTP/1.1 201 Created\r\nContent-Length: 34\r\n\r\n{\"title\":\"x\",\"id\":\"N6n8vvDY9FQ\"}"), &given, |_| {}); let mut to = Turn::new(); a.turn(&b, 1, 1, &mut to); assert_eq!(to.len(), 1);
        let r = turned(&t("PATCH /posts/a3f1 HTTP/1.1\r\nContent-Length: 13\r\nIf-Match: a3f1\r\n\r\n{\"id\":\"a3f1\"}"), &to, &|_| vec![], true).unwrap().0; assert_eq!(&*r, &t("PATCH /posts/N6n8vvDY9FQ HTTP/1.1\r\nContent-Length: 20\r\nIf-Match: a3f1\r\n\r\n{\"id\":\"N6n8vvDY9FQ\"}")[..]);
        let r = turned(&t("PATCH /posts/a3f1 HTTP/1.1\r\nContent-Length: 13\r\n\r\n"), &to, &|_| t("{\"id\":\"a3f1\"}"), true).unwrap().0; assert!(r.windows(18).any(|w| w == b"Content-Length: 20"));
    }
    #[test] fn what_somebody_else_named_stays() { let mut given = HashSet::new(); let (mut a, mut b) = (Names::default(), Names::default()); a.came(b"id=77aa88bb", &mut given); a.read(1, 1, b"you said 77aa88bb", &given, |_| {}); b.read(1, 1, b"you said 99cc00dd", &given, |_| {}); let mut to = Turn::new(); a.turn(&b, 1, 1, &mut to); assert!(to.is_empty()); }
    #[test] fn names_that_moved_on_by_one_are_not_mixed_up() { let given = HashSet::new(); let (mut a, mut b) = (Names::default(), Names::default()); for (n, (x, y)) in [("aa11", "bb22"), ("bb22", "cc33")].iter().enumerate() { a.read(n as u64, 1, format!("{{\"id\":\"{x}\"}}").as_bytes(), &given, |_| {}); b.read(n as u64, 1, format!("{{\"id\":\"{y}\"}}").as_bytes(), &given, |_| {}); } let mut to = Turn::new(); for n in 0..2 { a.turn(&b, n, 1, &mut to); } assert_eq!(&*turned(b"aa11 bb22", &to, &|_| vec![], true).unwrap().0, b"bb22 cc33"); }
}
