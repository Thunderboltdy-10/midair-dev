//! Numbers, texts and lists, written the way the core writes them (core/Midair/Data.lean).
#[derive(Clone, Debug, PartialEq)]
pub enum Val { Num(u64), Text(Vec<u8>), List(Vec<Val>), /** Something that is already written down. */ Packed(Vec<u8>) }
use Val::*;
impl From<u64> for Val { fn from(n: u64) -> Val { Num(n) } }
impl From<&str> for Val { fn from(s: &str) -> Val { Text(s.as_bytes().to_vec()) } }
impl From<&String> for Val { fn from(s: &String) -> Val { Text(s.as_bytes().to_vec()) } }
impl From<Vec<Val>> for Val { fn from(l: Vec<Val>) -> Val { List(l) } }
#[macro_export] macro_rules! list { ($($x:expr),* $(,)?) => { $crate::val::Val::List(vec![$($crate::val::Val::from($x)),*]) } }

fn nat(mut n: u64, out: &mut Vec<u8>) { while n >= 128 { out.push((n % 128 + 128) as u8); n /= 128; } out.push(n as u8); }
impl Val {
    pub fn pack(&self) -> Vec<u8> { let mut out = vec![]; self.write(&mut out); out }
    fn write(&self, out: &mut Vec<u8>) {
        match self { Num(n) => { out.push(2); nat(*n, out) } Text(b) => { out.push(3); nat(b.len() as u64, out); out.extend(b) } List(l) => { out.push(0); for x in l { x.write(out) } out.push(1) } Packed(b) => out.extend(b) }
    }
    pub fn num(&self) -> Option<u64> { if let Num(n) = self { Some(*n) } else { None } }
    pub fn text(&self) -> Option<String> { if let Text(b) = self { String::from_utf8(b.clone()).ok() } else { None } }
    pub fn list(&self) -> Option<&[Val]> { if let List(l) = self { Some(l) } else { None } }
    pub fn at(&self, i: usize) -> Option<&Val> { self.list()?.get(i) }
    pub fn texts(&self) -> Option<Vec<String>> { self.list()?.iter().map(Val::text).collect() }
}
/// Reads what `pack` writes, and refuses everything else.
pub fn unpack(b: &[u8]) -> Option<Val> {
    fn nat(b: &[u8], i: &mut usize) -> Option<u64> {
        let (mut n, mut shift) = (0u64, 0u32);
        loop { let c = *b.get(*i)? as u64; *i += 1; let part = c & 127; if shift > 63 || part << shift >> shift != part { return None } n |= part << shift; if c < 128 { return if c == 0 && shift > 0 { None } else { Some(n) } } shift += 7; }
    }
    let (mut i, mut open) = (0, vec![vec![]]);
    while i < b.len() {
        let t = b[i]; i += 1;
        let v = match t { 0 => { open.push(vec![]); continue } 1 => { if open.len() < 2 { return None } List(open.pop()?) } 2 => Num(nat(b, &mut i)?), 3 => { let n = usize::try_from(nat(b, &mut i)?).ok()?; let to = i.checked_add(n)?; let s = b.get(i..to)?.to_vec(); i = to; Text(s) } _ => return None };
        open.last_mut()?.push(v);
    }
    let mut all = if open.len() == 1 { open.pop()? } else { return None }; if all.len() == 1 { all.pop() } else { None }
}
