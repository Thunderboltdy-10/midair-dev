//! What a release is made of (js/release.js writes them), and the disk of one installation. Files are kept under their digest and looked at again each
//! time they are used. Which version starts is written in two places in turn, so that the last decision is still there if the machine stops in the
//! middle of the next.
use crate::{core::Core, list, val::{Val, unpack}};
use sha2::{Digest, Sha256};
use std::{collections::HashSet, fs::{self, File}, io::Write, path::{Path, PathBuf}};
pub const LOADER: u64 = 1;
pub type Res<T> = Result<T, String>;
pub fn say<E: std::fmt::Display>(e: E) -> String { e.to_string() }
pub fn sha(b: &[u8]) -> String { Sha256::digest(b).iter().map(|x| format!("{x:02x}")).collect() }

#[derive(Clone, Debug)] pub struct At { pub digest: String, pub size: u64 }
#[derive(Clone, Debug)] pub struct Item { pub role: String, pub name: String, pub at: At }
#[derive(Clone, Debug)] pub struct Step { pub base: String, pub plan: At, pub patches: Vec<(String, At)> }
#[derive(Clone, Debug)] pub struct Record { pub value: Val, pub app: String, pub channel: String, pub sequence: u64, pub build: String, pub files: Vec<Item>, pub map: At, pub steps: Vec<Step> }

fn at(v: &[Val]) -> Option<At> { let [d, n] = v else { return None }; let d = d.text()?; (d.len() == 64 && d.bytes().all(|c| matches!(c, b'0'..=b'9' | b'a'..=b'f'))).then_some(At { digest: d, size: n.num()? }) }
fn plain(name: &str) -> bool { name.split('/').all(|p| p.starts_with(|c: char| c.is_ascii_alphanumeric() || c == '_' || c == '-') && p.chars().all(|c| c.is_ascii_alphanumeric() || "_.-".contains(c))) }
impl Record {
    /// Reads a record, and refuses everything that is not exactly one.
    pub fn read(b: &[u8]) -> Res<Record> { Record::of(unpack(b).ok_or("this is not a release")?).ok_or("this is not a release".into()) }
    fn of(v: Val) -> Option<Record> {
        let [one, app, channel, seq, build, loader, platforms, bases, files, map, steps] = v.list()? else { return None };
        if one.num()? != 1 { return None } loader.num()?; platforms.texts()?;
        let r = Record { app: app.text()?, channel: channel.text()?, sequence: seq.num()?, build: build.text()?, map: at(map.list()?)?,
            files: files.list()?.iter().map(|f| { let [role, name, rest @ ..] = f.list()? else { return None }; Some(Item { role: role.text()?, name: name.text().filter(|n| plain(n))?, at: at(rest)? }) }).collect::<Option<_>>()?,
            steps: steps.list()?.iter().map(|s| { let [base, plan, patches] = s.list()? else { return None }; Some(Step { base: base.text()?, plan: at(plan.list()?)?, patches: patches.list()?.iter().map(|p| { let [role, rest @ ..] = p.list()? else { return None }; Some((role.text()?, at(rest)?)) }).collect::<Option<_>>()? }) }).collect::<Option<_>>()?, value: Val::Num(0) };
        let id = sha(&list![&r.app, r.files.iter().map(|f| list![&f.role, &f.name, &f.at.digest]).collect::<Vec<_>>()].pack());
        if id != r.build || bases.texts()? != r.steps.iter().map(|s| s.base.clone()).collect::<Vec<_>>() { return None } Some(Record { value: v, ..r })
    }
    pub fn step(&self, base: &str) -> Option<&Step> { self.steps.iter().find(|s| s.base == base) }
    /// What is needed to start it, and what is needed to get to it from a build.
    pub fn needs(&self, base: Option<&str>) -> Vec<At> { let mut l: Vec<At> = self.files.iter().map(|f| f.at.clone()).collect(); l.push(self.map.clone()); if let Some(s) = base.and_then(|b| self.step(b)) { l.push(s.plan.clone()); l.extend(s.patches.iter().map(|p| p.1.clone())) } l }
}

pub struct Store { dir: PathBuf, first: PathBuf }
type Slot = (u64, u64, String);
impl Store {
    /// `dir` belongs to this installation alone. `first` is what came with the installer, and is only read.
    pub fn new(dir: &Path, first: &Path) -> Res<Store> { for d in ["objects", "builds"] { fs::create_dir_all(dir.join(d)).map_err(say)? } Ok(Store { dir: dir.into(), first: first.into() }) }
    fn settle(dir: &Path) -> std::io::Result<()> { if cfg!(windows) { Ok(()) } else { File::open(dir)?.sync_all() } }
    /// It is there completely, or not at all.
    fn whole(&self, file: PathBuf, b: &[u8]) -> Res<()> { let tmp = file.with_extension(format!("{}.part", std::process::id())); (|| { let mut f = File::create(&tmp)?; f.write_all(b)?; f.sync_all()?; drop(f); fs::rename(&tmp, &file)?; Store::settle(file.parent().unwrap()) })().map_err(say) }
    /// The bytes, after they were looked at.
    pub fn get(&self, a: &At) -> Res<Vec<u8>> { for d in [&self.first, &self.dir] { if let Ok(b) = fs::read(d.join("objects").join(&a.digest)) { if b.len() as u64 == a.size && sha(&b) == a.digest { return Ok(b) } } } Err(format!("a file is missing or was changed: {}", a.digest)) }
    pub fn put(&self, a: &At, b: &[u8]) -> Res<()> { if b.len() as u64 != a.size || sha(b) != a.digest { return Err("what was downloaded is not what was signed".into()) } self.whole(self.dir.join("objects").join(&a.digest), b) }
    fn all(&self, r: &Record) -> Res<()> { for f in r.needs(None) { self.get(&f)?; } Ok(()) }
    pub fn keep(&self, b: &[u8]) -> Res<Record> { let r = Record::read(b)?; self.all(&r)?; self.whole(self.dir.join("builds").join(&r.build), b)?; Ok(r) }
    pub fn shipped(&self) -> Res<Record> { Record::read(&fs::read(self.first.join("record")).map_err(say)?) }
    pub fn record(&self, build: &str) -> Res<Record> { let s = self.shipped()?; if s.build == build { return Ok(s) } if build.len() != 64 || !plain(build) { return Err("there is no such build".into()) } let r = Record::read(&fs::read(self.dir.join("builds").join(build)).map_err(say)?)?; if r.build == build { Ok(r) } else { Err("another build".into()) } }

    fn slot(&self, i: u64) -> Slot {
        (|| { let b = fs::read(self.dir.join(format!("decision{i}"))).ok()?; let (body, sum) = b.split_at_checked(b.len().checked_sub(32)?)?; if Sha256::digest(body)[..] != *sum { return None } let v = unpack(body)?; Some((1, v.at(0)?.num()?, v.at(1)?.text()?)) })().unwrap_or((0, 0, String::new()))
    }
    /// Where the next decision goes, and what was decided last, if anything ever was. If that cannot be read, nobody guesses, and an older version is not started in silence.
    pub fn decided(&self, core: &mut Core) -> Res<(u64, Option<(u64, String)>)> {
        let v = |s: Slot| list![s.0, s.1, &s.2]; let r = core.ask(9, &list![v(self.slot(0)), v(self.slot(1))])?; let bad = || String::from("the core answers strangely"); let place = r.at(0).and_then(Val::num).ok_or_else(bad)?; let d = r.at(1).and_then(Val::list).ok_or_else(bad)?;
        if let [n, b] = d { return Ok((place, Some((n.num().ok_or_else(bad)?, b.text().ok_or_else(bad)?)))) }
        if self.dir.join("began").exists() && [0, 1].iter().any(|i| fs::metadata(self.dir.join(format!("decision{i}"))).is_ok_and(|m| m.len() > 0)) { return Err("what was decided cannot be read".into()) } Ok((place, None))
    }
    fn write_slot(&self, i: u64, n: u64, build: &str) -> Res<()> { let mut b = list![n, build].pack(); let sum = Sha256::digest(&b); b.extend(&sum[..]); (|| { let mut f = File::create(self.dir.join(format!("decision{i}")))?; f.write_all(&b)?; f.sync_all()?; Store::settle(&self.dir) })().map_err(say) }
    /// From here on this build is the one that starts. Everything it needs is there already.
    pub fn decide(&self, core: &mut Core, build: &str) -> Res<()> {
        self.all(&self.record(build)?)?; let (place, d) = self.decided(core)?; self.write_slot(place, d.map_or(0, |d| d.0) + 1, build)?;
        if self.decided(core)?.1.is_none_or(|d| d.1 != build) { return Err("the decision was not written".into()) } if !self.dir.join("began").exists() { self.whole(self.dir.join("began"), b"1")? } Ok(())
    }
    /// Writes the last decision in the other place too. After that, one of them can be lost.
    pub fn secure(&self, core: &mut Core) -> Res<()> { let (place, d) = self.decided(core)?; if let Some((n, b)) = d { if [0, 1].iter().any(|i| { let s = self.slot(*i); s.0 == 0 || s.1 != n }) { self.write_slot(place, n, &b)? } } Ok(()) }
    /// There is no way to this one while the program runs. It is for the next time that it is started.
    pub fn later(&self, build: &str) -> Res<()> { self.whole(self.dir.join("later"), build.as_bytes()) }
    /// What starts now: what was decided, or what is newer and came with the installer or could not be reached while the program ran.
    pub fn start(&self, core: &mut Core) -> Res<Record> {
        let s = self.shipped()?; let r = match self.decided(core)?.1 { None => s, Some((_, b)) => { let r = self.record(&b)?; self.all(&r)?; if s.sequence > r.sequence { s } else { r } } };
        if let Some(l) = fs::read_to_string(self.dir.join("later")).ok().and_then(|b| self.record(&b).ok()).filter(|l| l.sequence > r.sequence && self.all(l).is_ok()) { self.decide(core, &l.build)?; return Ok(l) } Ok(r)
    }
    /// Deletes what none of these builds needs.
    pub fn clean(&self, builds: &[String]) { let keep: HashSet<String> = builds.iter().filter_map(|b| self.record(b).ok()).flat_map(|r| r.needs(None)).map(|a| a.digest).collect(); for (d, f) in [("objects", &(|n: &String| keep.contains(n)) as &dyn Fn(&String) -> bool), ("builds", &|n: &String| builds.contains(n))] { for e in fs::read_dir(self.dir.join(d)).into_iter().flatten().flatten() { if e.file_name().into_string().is_ok_and(|n| !f(&n)) { let _ = fs::remove_file(e.path()); } } } }
}
