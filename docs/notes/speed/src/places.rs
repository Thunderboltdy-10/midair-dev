//! Where everything in a build lies, what every address in it leads to, and a print of each thing that leaves out where
//! it is and what it points to. All of this is true for a build alone, whatever it is compared with.
use crate::fast::*;
use crate::read::*;
use std::sync::atomic::{AtomicU64, Ordering::Relaxed};

/// Finds the last of many sorted addresses that is not after a given one, without a search through all of them.
#[derive(Default)] pub struct Quick { pub l: Vec<u32>, near: Vec<u32> }
impl Quick {
    pub fn new(l: Vec<u32>, end: u32) -> Self { let mut near = vec![0u32; (end >> 8) as usize + 2]; let mut i = 0; for (k, n) in near.iter_mut().enumerate() { while i < l.len() && (l[i] as u64) < (k as u64) << 8 { i += 1; } *n = i as u32; } Quick { l, near } }
    #[inline] pub fn last(&self, at: u32) -> Option<usize> { let k = (at >> 8) as usize; let (a, b) = if k + 1 < self.near.len() { (self.near[k] as usize, self.near[k + 1] as usize) } else { (0, self.l.len()) }; let i = a + self.l[a..b].partition_point(|s| *s <= at); i.checked_sub(1) }
    #[inline] pub fn is(&self, at: u32) -> Option<usize> { self.last(at).filter(|i| self.l[*i] == at) }
}

/// Everything has a number: first the places where functions start, then where data starts, then the threads' own variables.
pub struct Places { pub heads: Quick, /** The first function at each such place. */ pub who: Vec<u32>, pub starts: Quick, pub own: Quick, /** What each address of the build leads to. */ pub to: Vec<u32>, /** A print of each function, and of all data that stays as it is. */ pub funcs: Vec<u64>, pub data: Vec<u64>, /** Which packages a place belongs to, as a number of `Build::sets`. */ pub marks: Quick, pub mark: Vec<u32> }
/// An address that leads to nothing anybody knows.
pub const LOST: u32 = u32::MAX;

impl Places {
    pub fn new(b: &Build) -> Self {
        let end = b.end(); let mut heads: Vec<(u32, u32)> = b.funcs.iter().enumerate().map(|(i, f)| (f.at, i as u32)).collect(); heads.dedup_by_key(|h| h.0); let who: Vec<u32> = heads.iter().map(|h| h.1).collect(); let heads = Quick::new(heads.into_iter().map(|h| h.0).collect(), end);
        // Data starts wherever anybody points to, and where the linker put a new piece.
        let bits: Vec<AtomicU64> = vec![0u64; end as usize / 64 + 1].into_iter().map(AtomicU64::new).collect(); let set = |at: u32| { let w = &bits[at as usize / 64]; let k = 1 << (at % 64); if w.load(Relaxed) & k == 0 { w.fetch_or(k, Relaxed); } };
        let more = pieces(b.fixes.len(), 1 << 18, |x, y| { let (mut far, mut own) = (vec![], vec![]); for f in &b.fixes[x..y] { if f.kind == SECREL { own.push(f.to); } else if f.to > end { far.push(f.to); } else if !b.runs(f.to) { set(f.to); } } own.sort_unstable(); own.dedup(); (far, own) }); let (far, own): (Vec<Vec<u32>>, Vec<Vec<u32>>) = more.into_iter().unzip();
        for d in &b.data { set(d.at); } for s in &b.sections { set(s.at); set(s.at + s.size); } for c in b.chunks.iter().filter(|c| c.1 > 0 && !b.runs(c.0)) { set(c.0); set(c.0 + c.1); }
        let mut starts: Vec<u32> = pieces(bits.len(), 1 << 16, |x, y| { let mut l = vec![]; for i in x..y { let mut w = bits[i].load(Relaxed); while w != 0 { l.push(i as u32 * 64 + w.trailing_zeros()); w &= w - 1; } } l }).concat(); drop(bits); let mut far = far.concat(); far.sort_unstable(); far.dedup(); starts.extend(far);
        let mut own = own.concat(); own.sort_unstable(); own.dedup(); let mut p = Places { heads, who, starts: Quick::new(starts, end), own: Quick::new(own, end), to: vec![], funcs: vec![], data: vec![], marks: Quick::default(), mark: vec![] }; let l = sort(b.marks.iter().map(|(a, s)| (*a, *s)).collect::<Vec<_>>(), |x| x.0); p.marks = Quick::new(l.iter().map(|x| x.0).collect(), end); p.mark = l.into_iter().map(|x| x.1).collect();
        p.to = fill(b.fixes.len(), 1 << 16, |x, y| b.fixes[x..y].iter().map(|f| p.leads(b, f)));
        p.funcs = pieces(b.funcs.len(), 1 << 13, |x, y| { let mut room = Room::default(); let l = &b.funcs[x..y]; let mut v: Vec<u64> = Vec::with_capacity(l.len()); for (i, f) in l.iter().enumerate() { let same = i > 0 && l[i - 1].at == f.at && l[i - 1].len == f.len; v.push(if same { v[i - 1] } else { p.print(b, f.at, f.at + f.len, &mut room) }); } b.forget(l[0].at, l[l.len() - 1].at); v }).concat();
        p.data = pieces(p.starts.l.len(), 1 << 14, |x, y| { let mut room = Room::default(); let v: Vec<u64> = (x..y).map(|i| if b.writable(p.starts.l[i]) { 0 } else { p.print(b, p.starts.l[i], p.end(b, i), &mut room) }).collect(); b.forget(p.starts.l[x], p.starts.l[y - 1]); v }).concat(); p
    }
    fn leads(&self, b: &Build, f: &Fix) -> u32 {
        let (h, s) = (self.heads.l.len(), self.starts.l.len()); if f.kind == SECREL { return self.own.is(f.to).map_or(LOST, |i| (h + s + i) as u32); }
        if b.runs(f.to) { return self.heads.last(f.to).filter(|i| { let len = b.funcs[self.who[*i] as usize].len; len == 0 || f.to < self.heads.l[*i] + len }).map_or(LOST, |i| i as u32); } self.starts.last(f.to).map_or(LOST, |i| (h + i) as u32)
    }
    /// How many things there are.
    pub fn count(&self) -> usize { self.heads.l.len() + self.starts.l.len() + self.own.l.len() }
    /// Where one of them is.
    pub fn at(&self, i: usize) -> u32 { let (h, s) = (self.heads.l.len(), self.starts.l.len()); if i < h { self.heads.l[i] } else if i < h + s { self.starts.l[i - h] } else { self.own.l[i - h - s] } }
    /// Where the n-th piece of data ends.
    pub fn end(&self, b: &Build, i: usize) -> u32 { let at = self.starts.l[i]; b.section(at).map_or(at, |s| self.starts.l.get(i + 1).copied().unwrap_or(at).min(s.at + s.size)) }
    /// The shortest function at a place.
    pub fn short(&self, b: &Build, i: usize) -> usize { let (from, to) = (self.who[i] as usize, self.who.get(i + 1).map_or(b.funcs.len(), |x| *x as usize)); (from..to).min_by_key(|k| b.funcs[*k].len).unwrap() }
    /// How far from its start an address leads into what it leads to.
    pub fn off(&self, b: &Build, k: usize) -> i64 { let f = &b.fixes[k]; b.add(f) + match self.to[k] { LOST => 0, i => f.to as i64 - self.at(i as usize) as i64 } }
    fn print(&self, b: &Build, at: u32, end: u32, room: &mut Room) -> u64 {
        let Room { bytes, list } = room; bytes.clear(); list.clear(); bytes.extend_from_slice(b.bytes(at, end)); for k in b.which(at, end) { let f = &b.fixes[k]; let from = (f.at - at) as usize; let n = if f.kind == ADDR64 { 8 } else { 4 };
            let v = match bytes.get(from..from + n) { Some(x) if n == 8 => i64::from_le_bytes(x.try_into().unwrap()), Some(x) => i32::from_le_bytes(x.try_into().unwrap()) as i64, None => b.said(f) }; let to = bytes.len().min(from + n); bytes[from.min(to)..to].fill(0);
            list.push(from as u64 | (f.kind as u64) << 32); list.push(match self.to[k] { LOST => print(&f.to.to_le_bytes(), (b.stamp as u64) << 32 | b.funcs.len() as u64), i => (b.off(f, v) + f.to as i64 - self.at(i as usize) as i64) as u64 }); }
        let list = unsafe { std::slice::from_raw_parts(list.as_ptr() as *const u8, list.len() * 8) }; print(list, print(bytes, 0))
    }
}
#[derive(Default)] struct Room { bytes: Vec<u8>, list: Vec<u64> }
