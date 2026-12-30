//! Reads what Microsoft's linker (or any that writes the same) wrote down about a program: a PDB file.
//! It is a small file system of numbered streams, cut into pages. Only what a comparison needs is taken out.
use crate::read::Res;
use std::borrow::Cow;
use std::path::Path;
use std::sync::Mutex;

pub fn u16at(b: &[u8], o: usize) -> u16 { u16::from_le_bytes(b[o..o + 2].try_into().unwrap()) }
pub fn u32at(b: &[u8], o: usize) -> u32 { u32::from_le_bytes(b[o..o + 4].try_into().unwrap()) }
/// A file as memory: the system brings in what is looked at, and may drop it again.
pub fn map(path: &Path) -> Res<memmap2::Mmap> { let f = std::fs::File::open(path).map_err(|e| format!("{}: {e}", path.display()))?; Ok(unsafe { memmap2::Mmap::map(&f)? }) }
/// Lets the system take back the memory of a part of a mapped file.
pub fn forget(b: &[u8]) {
    #[cfg(windows)] unsafe { #[link(name = "kernel32")] extern "system" { fn VirtualUnlock(at: *const u8, n: usize) -> i32; } VirtualUnlock(b.as_ptr(), b.len()); }
    #[cfg(unix)] unsafe { extern "C" { fn madvise(at: *mut u8, n: usize, how: i32) -> i32; } let (a, e) = ((b.as_ptr() as usize).next_multiple_of(1 << 14), (b.as_ptr() as usize + b.len()) & !((1 << 14) - 1)); if e > a { madvise(a as *mut u8, e - a, 4); } }
}
/// The text up to the next zero.
pub fn line(b: &[u8]) -> Cow<'_, str> { let e = std::ffi::CStr::from_bytes_until_nul(b).map_or(b.len(), |c| c.to_bytes().len()); String::from_utf8_lossy(&b[..e]) }
/// The text, and what comes after it.
pub fn text_then(b: &[u8]) -> (Cow<'_, str>, &[u8]) { let e = std::ffi::CStr::from_bytes_until_nul(b).map_or(b.len(), |c| c.to_bytes().len()); (String::from_utf8_lossy(&b[..e]), b.get(e + 1..).unwrap_or(&[])) }
/// A number that is written as short as it can be, and what comes after it.
pub fn number(b: &[u8]) -> Option<(i128, &[u8])> {
    let k = u16::from_le_bytes(b.get(..2)?.try_into().ok()?); if k < 0x8000 { return Some((k as i128, &b[2..])); } let g = |n: usize| b.get(2..2 + n); macro_rules! n { ($t:ty, $n:expr) => { (<$t>::from_le_bytes(g($n)?.try_into().ok()?) as i128, &b[2 + $n..]) } }
    Some(match k { 0x8000 => n!(i8, 1), 0x8001 => n!(i16, 2), 0x8002 => n!(u16, 2), 0x8003 => n!(i32, 4), 0x8004 => n!(u32, 4), 0x8009 => n!(i64, 8), 0x800a => n!(u64, 8), 0x8017 | 0x8018 => n!(i128, 16), _ => return None })
}

/// Some bytes of a file. They are brought in when they are looked at, and gone when nobody needs them any more.
pub enum Bytes { Here(memmap2::Mmap), Copy(Vec<u8>) }
impl std::ops::Deref for Bytes { type Target = [u8]; #[inline] fn deref(&self) -> &[u8] { match self { Bytes::Here(m) => m, Bytes::Copy(v) => v } } }

pub struct Pdb { file: std::fs::File, page: usize, sizes: Vec<u32>, pages: Vec<u32>, from: Vec<usize> }
impl Pdb {
    pub fn open(path: &Path) -> Res<Pdb> {
        let file = map(path)?; let bad = || format!("{} is not debug information midair can read", path.display()); if !file.starts_with(b"Microsoft C/C++ MSF 7.00\r\n\x1aDS\0\0\0") { return Err(bad().into()); }
        let (page, size, at) = (u32at(&file, 32) as usize, u32at(&file, 44) as usize, u32at(&file, 52) as usize); let list = |at: usize, n: usize| -> Vec<u32> { (0..n).map(|i| u32at(&file, at + 4 * i)).collect() };
        let mut dir = Vec::with_capacity(size + page); for p in list(at * page, size.div_ceil(page)) { dir.extend_from_slice(file.get(p as usize * page..(p as usize + 1) * page).ok_or_else(bad)?); }
        let n = u32at(&dir, 0) as usize; let sizes: Vec<u32> = (0..n).map(|i| match u32at(&dir, 4 + 4 * i) { u32::MAX => 0, s => s }).collect(); let mut from = vec![0]; for s in &sizes { from.push(from.last().unwrap() + (*s as usize).div_ceil(page)); }
        let start = 4 + 4 * n; let pages: Vec<u32> = (0..from[n]).map(|i| u32at(&dir, start + 4 * i)).collect(); if pages.iter().any(|p| (*p as usize + 1) * page > file.len()) { return Err(bad().into()); } Ok(Pdb { file: std::fs::File::open(path)?, page, sizes, pages, from })
    }
    pub fn size(&self, i: usize) -> usize { self.sizes.get(i).map_or(0, |s| *s as usize) }
    /// One stream in full.
    pub fn stream(&self, i: usize) -> Bytes { self.part(i, 0, self.size(i)) }
    /// Up to so many bytes of a stream. If its pages follow each other nothing is copied.
    pub fn part(&self, i: usize, at: usize, n: usize) -> Bytes {
        let n = n.min(self.size(i).saturating_sub(at)); if n == 0 { return Bytes::Copy(vec![]); } let l = &self.pages[self.from[i] + at / self.page..self.from[i] + (at + n).div_ceil(self.page)]; let from = at % self.page;
        let view = |p: u32, off: usize, n: usize| unsafe { memmap2::MmapOptions::new().offset((p as usize * self.page + off) as u64).len(n).map(&self.file).expect("the debug information can be read") };
        if l.windows(2).all(|w| w[1] == w[0] + 1) { return Bytes::Here(view(l[0], from, n)); } let mut out = Vec::with_capacity(l.len() * self.page); for r in l.chunk_by(|a, b| *b == a + 1) { let last = r.as_ptr_range().end == l.as_ptr_range().end; let n = if last { from + n - out.len() } else { r.len() * self.page }; out.extend_from_slice(&view(r[0], 0, n)); } out.drain(..from); Bytes::Copy(out)
    }
    /// The number of a stream that has a name.
    pub fn named(&self, name: &str) -> Option<usize> {
        let b = self.stream(1); let n = u32at(&b, 28) as usize; let words = &b[32..32 + n]; let mut p = 32 + n; let count = u32at(&b, p) as usize; p += 8; for _ in 0..2 { p += 4 + 4 * u32at(&b, p) as usize; }
        (0..count).map(|i| (u32at(&b, p + 8 * i) as usize, u32at(&b, p + 8 * i + 4) as usize)).find(|(k, _)| line(&words[*k..]) == name).map(|x| x.1)
    }
}
/// The records of a stream, one after the other: what kind it is, and what it says.
pub struct Records<'a> { pub b: &'a [u8], pub at: usize }
impl<'a> Iterator for Records<'a> { type Item = (u16, &'a [u8]); #[inline] fn next(&mut self) -> Option<Self::Item> { if self.at + 4 > self.b.len() { return None; } let n = u16at(self.b, self.at) as usize; let e = self.at + 2 + n; if n < 2 || e > self.b.len() { self.at = self.b.len(); return None; } let r = (u16at(self.b, self.at + 2), &self.b[self.at + 4..e]); self.at = e; Some(r) } }

/// A long stream of records, handed out piece by piece. No record is cut, and only what is being worked on is in memory.
pub struct Long<'a> { pdb: &'a Pdb, stream: usize, next: Mutex<(usize, usize)>, /** Which record each piece starts with, and where. */ cuts: Mutex<Vec<(usize, usize)>> }
const PIECE: usize = 1 << 22;
impl<'a> Long<'a> {
    pub fn new(pdb: &'a Pdb, stream: usize, at: usize) -> Self { Long { pdb, stream, next: Mutex::new((0, at)), cuts: Mutex::new(vec![]) } }
    /// A piece from there on, where its records are, and where the last one ends.
    fn cut(&self, at: usize) -> (Bytes, Vec<u32>, usize) { let b = self.pdb.part(self.stream, at, PIECE + (1 << 17)); let (mut l, mut p) = (vec![], 0); while p < PIECE && p + 4 <= b.len() { let e = p + 2 + u16at(&b, p) as usize; if e < p + 4 || e > b.len() { break; } l.push(p as u32); p = e; } (b, l, p) }
    fn piece(&self) -> Option<(usize, usize, Bytes, Vec<u32>)> { let mut g = self.next.lock().unwrap(); let (first, at) = *g; let (b, l, n) = self.cut(at); if l.is_empty() { return None; } *g = (first + l.len(), at + n); let mut c = self.cuts.lock().unwrap(); c.push((first, at)); Some((c.len() - 1, first, b, l)) }
    /// What `f` makes of each piece, in order. It is given the number of the first record, and all of them.
    pub fn each<T: Send>(&self, f: impl Fn(usize, &Piece) -> T + Sync) -> Vec<T> {
        let mut l: Vec<(usize, T)> = std::thread::scope(|s| { let l: Vec<_> = (0..crate::fast::hands()).map(|_| s.spawn(|| { let mut out = vec![]; while let Some((i, first, b, l)) = self.piece() { out.push((i, f(first, &Piece { b, l }))); } out })).collect(); l.into_iter().flat_map(|t| t.join().unwrap()).collect() }); l.sort_unstable_by_key(|x| x.0); l.into_iter().map(|x| x.1).collect()
    }
    /// The piece an earlier record is in, and which record that starts with.
    pub fn back(&self, i: usize) -> (usize, Piece) { let (first, at) = { let c = self.cuts.lock().unwrap(); c[c.partition_point(|c| c.0 <= i) - 1] }; let (b, l, _) = self.cut(at); (first, Piece { b, l }) }
}
pub struct Piece { b: Bytes, l: Vec<u32> }
impl Piece {
    pub fn len(&self) -> usize { self.l.len() }
    pub fn get(&self, i: usize) -> (u16, &[u8]) { let p = self.l[i] as usize; (u16at(&self.b, p + 2), &self.b[p + 4..p + 2 + u16at(&self.b, p) as usize]) }
    pub fn all(&self) -> impl Iterator<Item = (u16, &[u8])> { (0..self.len()).map(|i| self.get(i)) }
}
