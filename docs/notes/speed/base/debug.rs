//! Reads what Microsoft's linker (or any that writes the same) wrote down about a program: a PDB file.
//! It is a small file system of numbered streams, cut into pages. Only what a comparison needs is taken out.
use crate::read::Res;
use std::borrow::Cow;
use std::path::Path;

pub fn u16at(b: &[u8], o: usize) -> u16 { u16::from_le_bytes(b[o..o + 2].try_into().unwrap()) }
pub fn u32at(b: &[u8], o: usize) -> u32 { u32::from_le_bytes(b[o..o + 4].try_into().unwrap()) }
/// A file as memory: the system brings in what is looked at, and may drop it again.
pub fn map(path: &Path) -> Res<memmap2::Mmap> { let f = std::fs::File::open(path).map_err(|e| format!("{}: {e}", path.display()))?; Ok(unsafe { memmap2::Mmap::map(&f)? }) }
/// The text up to the next zero.
pub fn line(b: &[u8]) -> Cow<'_, str> { let e = std::ffi::CStr::from_bytes_until_nul(b).map_or(b.len(), |c| c.to_bytes().len()); String::from_utf8_lossy(&b[..e]) }
/// The text, and what comes after it.
pub fn text_then(b: &[u8]) -> (Cow<'_, str>, &[u8]) { let e = std::ffi::CStr::from_bytes_until_nul(b).map_or(b.len(), |c| c.to_bytes().len()); (String::from_utf8_lossy(&b[..e]), b.get(e + 1..).unwrap_or(&[])) }
/// A number that is written as short as it can be, and what comes after it.
pub fn number(b: &[u8]) -> Option<(i128, &[u8])> {
    let k = u16::from_le_bytes(b.get(..2)?.try_into().ok()?); if k < 0x8000 { return Some((k as i128, &b[2..])); } let g = |n: usize| b.get(2..2 + n); macro_rules! n { ($t:ty, $n:expr) => { (<$t>::from_le_bytes(g($n)?.try_into().ok()?) as i128, &b[2 + $n..]) } }
    Some(match k { 0x8000 => n!(i8, 1), 0x8001 => n!(i16, 2), 0x8002 => n!(u16, 2), 0x8003 => n!(i32, 4), 0x8004 => n!(u32, 4), 0x8009 => n!(i64, 8), 0x800a => n!(u64, 8), 0x8017 | 0x8018 => n!(i128, 16), _ => return None })
}

pub struct Pdb { file: memmap2::Mmap, page: usize, sizes: Vec<u32>, pages: Vec<u32>, from: Vec<usize> }
impl Pdb {
    pub fn open(path: &Path) -> Res<Pdb> {
        let file = map(path)?; let bad = || format!("{} is not debug information midair can read", path.display()); if !file.starts_with(b"Microsoft C/C++ MSF 7.00\r\n\x1aDS\0\0\0") { return Err(bad().into()); }
        let (page, size, at) = (u32at(&file, 32) as usize, u32at(&file, 44) as usize, u32at(&file, 52) as usize); let list = |at: usize, n: usize| -> Vec<u32> { (0..n).map(|i| u32at(&file, at + 4 * i)).collect() };
        let mut dir = Vec::with_capacity(size + page); for p in list(at * page, size.div_ceil(page)) { dir.extend_from_slice(file.get(p as usize * page..(p as usize + 1) * page).ok_or_else(bad)?); }
        let n = u32at(&dir, 0) as usize; let sizes: Vec<u32> = (0..n).map(|i| match u32at(&dir, 4 + 4 * i) { u32::MAX => 0, s => s }).collect(); let mut from = vec![0]; for s in &sizes { from.push(from.last().unwrap() + (*s as usize).div_ceil(page)); }
        let start = 4 + 4 * n; let pages = (0..from[n]).map(|i| u32at(&dir, start + 4 * i)).collect(); Ok(Pdb { file, page, sizes, pages, from })
    }
    /// One stream in full. If its pages follow each other nothing is copied.
    pub fn stream(&self, i: usize) -> Cow<'_, [u8]> {
        if i >= self.sizes.len() { return Cow::Borrowed(&[]); } let (l, size) = (&self.pages[self.from[i]..self.from[i + 1]], self.sizes[i] as usize); if l.windows(2).all(|w| w[1] == w[0] + 1) { let at = l.first().map_or(0, |p| *p as usize * self.page); return Cow::Borrowed(&self.file[at..at + size]); }
        let one = |p: u32, to: &mut [u8]| { let at = p as usize * self.page; to.copy_from_slice(&self.file[at..at + to.len()]) }; let mut out = vec![0u8; size]; if size < 1 << 24 { for (to, p) in out.chunks_mut(self.page).zip(l) { one(*p, to); } return Cow::Owned(out); }
        let many = 1 << 10; { let work = std::sync::Mutex::new(out.chunks_mut(self.page * many).zip(l.chunks(many))); let (work, one) = (&work, &one); std::thread::scope(|s| for _ in 0..crate::fast::hands() { s.spawn(move || loop { let Some((to, l)) = work.lock().unwrap().next() else { return }; for (to, p) in to.chunks_mut(self.page).zip(l) { one(*p, to); } }); }); } Cow::Owned(out)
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
/// Where to cut a long stream of records so that no record is cut.
pub fn cuts(b: &[u8], from: usize, step: usize) -> Vec<usize> { let mut l = vec![from]; let mut at = from; while at + 4 <= b.len() { let n = u16at(b, at) as usize; if n < 2 { break; } if at - l[l.len() - 1] >= step { l.push(at); } at += 2 + n; } l.push(at.min(b.len())); l }
