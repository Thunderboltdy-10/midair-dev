//! Writes down what passes midair's doors, for the check from proofs/Life.lean, which says whether an update kept what is promised. MIDAIR_JOURNAL
//! says in which directory. All of this happens while the hub is held, so what is written is the order in which it happened.
use crate::names::Piece;
use crate::What;
use std::collections::{HashMap, HashSet};
use std::io::Write;
use std::sync::{Mutex, MutexGuard, OnceLock};

struct Journal { to: std::fs::File, conns: HashMap<u64, u32>, /** The program's own calls, and how many answers came back in them. */ calls: HashMap<u64, u32>, answers: u32, lives: HashMap<u32, u32>, /** Which lives have what the program is typed, and which get its signals. */ typed: Vec<(u32, u64)>, /** Who hung up where, and on whom midair did. */ over: HashSet<(u32, u32)>, shut: HashSet<u32> }
/// What the program is typed comes in as if it were a connection of its own.
const TYPED: u64 = u64::MAX;
/// So do signals.
const SIGNALS: u64 = u64::MAX - 1;
static J: OnceLock<Option<Mutex<Journal>>> = OnceLock::new();
fn j() -> Option<MutexGuard<'static, Journal>> { J.get_or_init(|| Some(Mutex::new(Journal { to: std::fs::File::create(std::path::Path::new(&std::env::var_os("MIDAIR_JOURNAL").filter(|p| !p.is_empty())?).join(format!("{}-{:x}.acts", std::process::id(), crate::sys::now()))).ok()?, conns: HashMap::new(), calls: HashMap::new(), answers: 0, lives: HashMap::new(), typed: vec![], over: HashSet::new(), shut: HashSet::new() }))).as_ref().map(|j| j.lock().unwrap_or_else(|e| e.into_inner())) }

fn num(o: &mut Vec<u8>, n: u32) { o.extend_from_slice(&n.to_le_bytes()); }
fn text(o: &mut Vec<u8>, b: &[u8]) { num(o, b.len() as u32); o.extend_from_slice(b); }
/// What became of a text: where it stays as it was, and where something else is in its place.
fn pieces(o: &mut Vec<u8>, bytes: &[u8], how: &[Piece]) {
    let (mut all, mut at) = (vec![], 0); if !how.is_empty() { for p in how { if p.at.start > at { all.push((0, &bytes[at..p.at.start], &b""[..])); } all.push((if p.size { 2 } else { 1 }, &bytes[p.at.clone()], &p.new[..])); at = p.at.end; } if at < bytes.len() { all.push((0, &bytes[at..], b"")); } }
    num(o, all.len() as u32); for (k, a, b) in all { o.push(k); text(o, a); if k > 0 { text(o, b); } }
}
fn message(o: &mut Vec<u8>, what: &What, how: &[Piece]) {
    match what { What::Open { port, .. } => { o.push(0); num(o, *port as u32); } What::Data { bytes, .. } | What::Typed { bytes } => { o.push(1); text(o, bytes); } What::End { .. } | What::Done => o.push(2), What::Signal { s, all } => { o.push(1); text(o, &[*s as u8, *all as u8]); } }
    if let What::Data { bytes, .. } = what { pieces(o, bytes, how); } else { num(o, 0); }
}
fn conn(what: &What) -> u64 { match what { What::Open { conn, .. } | What::Data { conn, .. } | What::End { conn } => *conn, What::Signal { .. } => SIGNALS, _ => TYPED } }
impl Journal {
    fn call(&mut self, conn: u64) -> u32 { let n = self.calls.len() as u32; *self.calls.entry(conn).or_insert(n) }
    fn write(&mut self, o: &[u8]) { let _ = self.to.write_all(o); }
    fn came(&mut self, what: &What, how: &[Piece]) { let c = conn(what); let n = self.conns.len() as u32; if matches!(what, What::Open { .. }) || c >= SIGNALS && !self.conns.contains_key(&c) { self.conns.insert(c, n); } let Some(&n) = self.conns.get(&c) else { return }; let mut o = vec![0]; num(&mut o, n); message(&mut o, what, how); self.write(&o); }
    fn give(&mut self, life: u32, what: &What, how: &[Piece]) { let (Some(&l), Some(&c)) = (self.lives.get(&life), self.conns.get(&conn(what))) else { return }; let mut o = vec![2]; num(&mut o, l); num(&mut o, c); message(&mut o, what, how); self.write(&o); }
}
fn opens(conn: u64) -> What { What::Open { conn, port: 0, from: crate::Peer { family: 0, port: 0, addr: [0; 16] } } }
/// Something came in from outside. `how` says which names in it are changed for the version in front.
pub fn came(what: &What, how: &[Piece]) { let Some(mut j) = j() else { return }; let c = conn(what); if c >= SIGNALS && !j.conns.contains_key(&c) { j.came(&opens(c), &[]); } j.came(what, how); }
pub fn begin(life: u32) { let Some(mut j) = j() else { return }; let n = j.lives.len() as u32; j.lives.insert(life, n); if n > 0 { j.write(&[1]); } }
pub fn give(life: u32, what: &What, how: &[Piece]) { let Some(mut j) = j() else { return }; let c = conn(what); if c >= SIGNALS && !j.typed.contains(&(life, c)) { j.typed.push((life, c)); j.give(life, &opens(c), &[]); } j.give(life, what, how); }
pub fn said(life: u32, conn: u64, b: &[u8]) { if b.is_empty() { return; } let Some(mut j) = j() else { return }; let Some(&l) = j.lives.get(&life) else { return }; let (k, c) = match j.conns.get(&conn) { Some(&c) => (3, c), None => (7, j.call(conn)) }; let mut o = vec![k]; num(&mut o, l); num(&mut o, c); text(&mut o, b); j.write(&o); }
/// `how` says which names in it are changed on the way out.
pub fn told(conn: u64, b: &[u8], how: &[Piece]) { if b.is_empty() { return; } let Some(mut j) = j() else { return }; let Some(&c) = j.conns.get(&conn) else { return }; let mut o = vec![4]; num(&mut o, c); text(&mut o, b); pieces(&mut o, b, how); j.write(&o); }
pub fn turn(life: u32) { let Some(mut j) = j() else { return }; let Some(&l) = j.lives.get(&life) else { return }; let mut o = vec![5]; num(&mut o, l); j.write(&o); }
/// A life got through to somebody outside.
pub fn reach(life: u32, conn: u64) { let Some(mut j) = j() else { return }; let Some(&l) = j.lives.get(&life) else { return }; let mut o = vec![6]; num(&mut o, l); let c = j.call(conn); num(&mut o, c); j.write(&o); }
/// What a life says in a call goes outside.
pub fn sent(life: u32, conn: u64, b: &[u8], how: &[Piece]) { if b.is_empty() { return; } let Some(mut j) = j() else { return }; let Some(&l) = j.lives.get(&life) else { return }; let mut o = vec![8]; num(&mut o, l); let c = j.call(conn); num(&mut o, c); text(&mut o, b); pieces(&mut o, b, how); j.write(&o); }
/// Somebody outside says something in a call: the how manieth answer that is. `how` says which names in it are changed on the way in.
pub fn back(conn: u64, b: &[u8], how: &[Piece]) -> u32 { let Some(mut j) = j() else { return 0 }; let mut o = vec![9]; let c = j.call(conn); num(&mut o, c); text(&mut o, b); pieces(&mut o, b, how); j.write(&o); j.answers += 1; j.answers - 1 }
/// A life is told an answer that came back then, maybe with names of its own.
pub fn hears(life: u32, conn: u64, a: &crate::Answer) {
    let Some(mut j) = j() else { return }; let Some(&l) = j.lives.get(&life) else { return }; let mut how = vec![]; if a.b != a.was { crate::names::words(&a.was, 0, |i, k| if a.b.get(i..k).is_some_and(|b| *b != a.was[i..k]) { how.push(Piece { at: i..k, new: a.b[i..k].into(), size: false }); }); }
    let mut o = vec![10]; num(&mut o, l); let c = j.call(conn); num(&mut o, c); num(&mut o, a.no); o.push(2); pieces(&mut o, &a.was, &how); j.write(&o);
}
/// A life has nothing more to say to somebody, or does not let them in.
pub fn ends(life: u32, conn: u64) { let Some(mut j) = j() else { return }; let (Some(&l), Some(&c)) = (j.lives.get(&life), j.conns.get(&conn)) else { return }; if !j.over.insert((l, c)) { return; } let mut o = vec![11]; num(&mut o, l); num(&mut o, c); j.write(&o); }
/// midair hangs up on somebody.
pub fn shut(conn: u64) { let Some(mut j) = j() else { return }; let Some(&c) = j.conns.get(&conn) else { return }; if !j.shut.insert(c) { return; } let mut o = vec![12]; num(&mut o, c); j.write(&o); }
/// A life prints something, and everybody sees it if that life is in front.
pub fn prints(life: u32, err: bool, b: &[u8], seen: bool) { let Some(mut j) = j() else { return }; let Some(&l) = j.lives.get(&life) else { return }; let mut o = vec![13]; num(&mut o, l); num(&mut o, err as u32); text(&mut o, b); if seen { o.push(14); num(&mut o, err as u32); text(&mut o, b); } j.write(&o); }
/// What a name stands for was asked outside.
pub fn stands(name: &str, what: &str) { let Some(mut j) = j() else { return }; let mut o = vec![15]; text(&mut o, name.as_bytes()); text(&mut o, what.as_bytes()); j.write(&o); }
/// A life is told what it stood for back then.
pub fn learns(life: u32, name: &str, what: &str) { let Some(mut j) = j() else { return }; let Some(&l) = j.lives.get(&life) else { return }; let mut o = vec![16]; num(&mut o, l); text(&mut o, name.as_bytes()); text(&mut o, what.as_bytes()); j.write(&o); }
