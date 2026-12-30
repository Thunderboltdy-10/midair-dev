//! `midair-release <old.exe> <new.exe> <folder>`: writes the update that turns one running build into the other.
mod casts; mod compare; mod debug; mod fast; mod lang; mod names; mod places; mod read;
use compare::*; use fast::*; use read::*;
use std::path::Path;

const JUMP: u8 = 1; const BACK: u8 = 2; const REL: u8 = 3; const ABS: u8 = 4; const TLS: u8 = 5; const PLACE: u8 = 6; const THREAD: u8 = 7; const ID: u8 = 8;

/// Says how long everything took so far and how much memory is in use, if MIDAIR_TIMES is set.
pub fn mark(what: &str) { static ON: std::sync::OnceLock<Option<std::time::Instant>> = std::sync::OnceLock::new(); if let Some(t) = ON.get_or_init(|| std::env::var_os("MIDAIR_TIMES").map(|_| std::time::Instant::now())) { #[repr(C)] #[derive(Default)] struct C { cb: u32, faults: u32, peak: usize, now: usize, a: [usize; 4], file: usize, peakfile: usize } #[link(name = "kernel32")] extern "system" { fn GetCurrentProcess() -> isize; fn GetProcessTimes(h: isize, a: *mut u64, b: *mut u64, c: *mut u64, d: *mut u64) -> i32; fn K32GetProcessMemoryInfo(h: isize, c: *mut C, n: u32) -> i32; } let mut c = C { cb: 72, ..Default::default() }; let mut w = [0u64; 4]; unsafe { K32GetProcessMemoryInfo(GetCurrentProcess(), &mut c, 72); let p = w.as_mut_ptr(); GetProcessTimes(GetCurrentProcess(), p, p.add(1), p.add(2), p.add(3)); } eprintln!("{:7.2}s work {:6.2}s now {:5.2} GB peak {:5.2} GB own {:5.2} GB  {what}", t.elapsed().as_secs_f64(), (w[2] + w[3]) as f64 / 1e7, c.now as f64 / 1e9, c.peak as f64 / 1e9, c.file as f64 / 1e9); } }
fn main() { if let Err(e) = run() { eprintln!("midair: {e}"); std::process::exit(1); } }
fn run() -> Res<()> {
    mark("start"); let args: Vec<String> = std::env::args().skip(1).filter(|a| !a.starts_with("--")).collect(); let all = std::env::args().any(|a| a == "--all"); let time = std::time::Instant::now();
    if let [one] = &args[..] { if std::env::args().any(|a| a == "--pieces") { for p in pieces_of(Path::new(one))? { println!("{p}"); } return Ok(()); } let b = Build::read(Path::new(one))?; for f in &b.funcs { println!("{:x}+{:x} {} {} {}", f.at, f.len, if f.open { "open" } else { "closed" }, text(f.name), text(f.file)); } for d in &b.data { println!("{:x} data {}", d.at, text(d.name)); } println!("tls {:x}", b.tls); for f in &b.fixes { if f.kind == SECREL { println!("secrel at {:x} to {:x} says {:x}", f.at, f.to, b.u32(f.at)); } } return Ok(()); }
    let [old, new, out] = &args[..] else { return Err("usage: midair-release <old.exe> <new.exe> <folder for the update> [--all]".into()) };
    let folder = Path::new(out); std::fs::create_dir_all(folder)?; let copy = { let (from, to) = (Path::new(new).to_owned(), folder.join("new.part")); std::thread::spawn(move || std::fs::copy(from, to)) };
    let (o, n) = (Build::read(Path::new(old))?, Build::read(Path::new(new))?); let read = time.elapsed();
    mark("both read"); let (none, names) = (names::Names::default(), names::Names::learn(&o, &n)); mark("names"); let (mut a, mut b) = std::thread::scope(|s| { let a = s.spawn(|| Side::new(&o, &none)); let b = Side::new(&n, &names); (a.join().unwrap(), b) }); mark("  sides"); let meaning: Vec<String> = std::env::args().filter_map(|a| a.strip_prefix("--meaning=").map(|m| m.split(',').map(String::from).collect::<Vec<_>>())).flatten().collect(); let r = compare(&mut a, &mut b, &meaning);
    mark("compared"); let mut steps: Vec<u8> = vec![]; let mut put = |what: u8, a: u32, b: u32, c: u32| { steps.push(what); for x in [a, b, c] { steps.extend(x.to_le_bytes()); } };
    let mut live: Vec<&str> = vec![]; let mut away: Vec<(u32, u32)> = vec![]; let (mut back, mut done): (Set<u32>, Set<u32>) = Default::default(); for (p, (x, y)) in r.pairs.iter().enumerate() { let (f, g) = (&o.funcs[*x as usize], &n.funcs[*y as usize]); if r.jump[p] { if done.insert(f.at) { put(JUMP, f.at, g.at, f.len); live.push(lang::plain(text(f.name))); } } else if !r.changed[p] && g.len >= 5 && back.insert(g.at) { put(BACK, g.at, f.at, 0); away.push((g.at, g.at + g.len)); } }
    // A function that goes back to its old version is never run, and its first bytes are the way there.
    away.sort_unstable();
    let mut more = pieces(n.fixes.len(), 1 << 16, |from, to| { let mut out: Vec<(u8, u32, u32, u32)> = vec![]; for k in from..to { let f = &n.fixes[k]; if n.runs(f.to) { continue; } let i = away.partition_point(|a| a.0 <= f.at); if i > 0 && f.at < away[i - 1].1 { continue; } match b.find(k) {
        At::Data(d) if n.writable(d) => if let Some(q) = r.places.get(&d) { let off = b.off(k); match f.kind { ADDR64 => out.push((ABS, f.at, (*q as i64 + off.max(0)) as u32, off.min(0) as i32 as u32)), k if is_rel(k) => out.push((REL, f.at, *q, (f.at as i64 + 4 + (k as i64 - 4) - off) as u32)), _ => {} } },
        At::Thread(d) => if let Some(q) = r.threads.get(&d) { out.push((TLS, f.at, q - o.tls, b.off(k) as i32 as u32)); }, _ => {} } } out });
    for (w, x, y, z) in more.drain(..).flatten() { put(w, x, y, z); }
    for (q, p) in &r.places { put(PLACE, *q, *p, b.end(*q) - q); } for (q, p) in &r.threads { let next = r.threads.range(q + 1..).next().map_or(4096, |x| x.0 - q); put(THREAD, q - n.tls, p - o.tls, next); }
    for (at, was) in ids(&o, &n, &names) { put(ID, at, was as u32, (was >> 32) as u32); }
    mark("steps and ids");  copy.join().map_err(|_| "the new program could not be copied")??; std::fs::rename(folder.join("new.part"), folder.join("new.bin"))?; let mut head = b"MID1".to_vec(); head.extend(o.stamp.to_le_bytes()); head.extend(n.stamp.to_le_bytes()); head.extend((steps.len() as u32 / 13).to_le_bytes()); head.extend(&steps); head.extend(live.join("\n").as_bytes()); std::fs::write(folder.join("update.part"), head)?; std::fs::rename(folder.join("update.part"), folder.join("update.bin"))?;

    mark("written"); let count = r.jump.iter().filter(|j| **j).count(); println!("{count} functions take over at once, {} are new, {} are gone. Read in {:.1?}, compared in {:.1?}.", r.fresh, r.removed, read, time.elapsed() - read);
    if !r.shapes.is_empty() { println!("{} types lie in memory differently: what already exists keeps its old code, everything new gets the new code.", r.shapes.len()); }
    let mut late: Vec<(&str, usize)> = r.pairs.iter().enumerate().filter(|(p, _)| r.own[*p] && !r.jump[*p]).map(|(p, (x, _))| (lang::plain(text(o.funcs[*x as usize].name)), p)).collect(); late.sort();
    if !late.is_empty() { println!("{} changed functions wait for something new to work on:", late.len()); for (f, p) in late.iter().take(if all { usize::MAX } else { 15 }) { let w = r.why(*p).iter().map(|w| w.to_string()).collect::<Vec<_>>().join("; "); println!("  {f}: {}", if all { w.clone() } else { w.chars().take(160).collect() }); } if late.len() > 15 && !all { println!("  … --all shows the rest"); } }
    if !names.unsure.is_empty() { println!("{} things without a name cannot be told apart, so the old ones stay as they are: {}", names.unsure.len(), names.unsure.iter().take(8).cloned().collect::<Vec<_>>().join(", ")); }
    if all { for (p, (x, _)) in r.pairs.iter().enumerate() { if r.jump[p] { println!("  live {}", lang::plain(text(o.funcs[*x as usize].name))); } } }
    Ok(())
}

/// Every type has a number the program uses to ask what is in a box for anything. The compiler may give the same type another
/// one next time, and then nothing that is already there would be recognised. So wherever the new version has the number of a
/// type both know, it gets the one the old version uses. This also goes for types with another shape: what may touch them is
/// decided in `compare`, and half of the code going by one number and half by the other would find nothing at all.
fn ids(o: &Build, n: &Build, names: &names::Names) -> Vec<(u32, u64)> {
    let all = |b: &Build, names: &names::Names| { let mut m: Map<Word, std::collections::BTreeSet<(u64, u64)>> = Map::default(); for f in pieces(b.funcs.len(), 1 << 14, |x, y| b.funcs[x..y].iter().filter(|f| f.len > 0 && lang::numbers(text(f.name))).collect::<Vec<_>>()).concat() { if let Some(i) = id(b, f) { m.entry(names.old(f.name)).or_default().insert(i); } } m };
    let (a, b) = (all(o, &names::Names::default()), all(n, names)); let mut to: Map<u64, u64> = Map::default();
    let mut l: Vec<_> = b.iter().collect(); l.sort_by_key(|x| text(*x.0)); for (name, x) in l { let Some(y) = a.get(name) else { continue }; if x.len() != 1 || y.len() != 1 { continue; } let (x, y) = (x.first().unwrap(), y.first().unwrap()); to.insert(x.0, y.0); to.insert(x.1, y.1); }
    if to.is_empty() { return vec![]; } let mut first = vec![false; 1 << 16]; for k in to.keys() { first[(*k & 0xffff) as usize] = true; } let step = 1 << 20; let mut out = vec![];
    for s in &n.sections { let l = n.bytes(s.at, s.at + s.size); let size = l.len().saturating_sub(7); out.extend(pieces(size, step, |a, e| (a..e).filter(|i| first[u16::from_le_bytes([l[*i], l[*i + 1]]) as usize]).filter_map(|i| to.get(&u64::from_le_bytes(l[i..i + 8].try_into().unwrap())).map(|v| (s.at + i as u32, *v))).collect::<Vec<_>>()).into_iter().flatten()); } out
}
/// The number a type's own function gives: it lies somewhere as a whole, or comes in two halves in the code.
fn id(b: &Build, f: &Func) -> Option<(u64, u64)> {
    if let Some(x) = b.fixes_in(f.at, f.at + f.len).iter().find(|x| !b.runs(x.to)) { return Some((b.u64(x.to), b.u64(x.to + 8))); }
    let mut l = vec![]; let mut d = iced_x86::Decoder::with_ip(64, b.code(f), f.at as u64, 0); while d.can_decode() { let i = d.decode(); for k in 0..i.op_count() { if i.op_kind(k) == iced_x86::OpKind::Immediate64 { l.push(i.immediate64()); } } } (l.len() == 2).then(|| (l[0], l[1]))
}
