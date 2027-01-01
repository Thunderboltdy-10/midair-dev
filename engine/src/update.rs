//! Looks for a release, and gets everything that it needs and that the core accepts. It only prepares. When to switch is not its business.
use crate::{core::Core, list, release::{At, LOADER, Record, Res, Store, say}, val::{Val, unpack}};
use futures_util::StreamExt;
use std::{path::{Path, PathBuf}, time::Duration};
use tough::{DefaultTransport, RepositoryLoader, TargetName, Transport};
use url::Url;
pub const WHY: [&str; 7] = ["", "another application", "another channel", "older than what runs", "the number of this version with other contents", "needs a newer installer", "not for this system"];
pub const REASON: [&str; 11] = ["", "the plan leaves something out", "the plan does not fit", "kept in another form", "means something else now", "has missed what happened before", "its work cannot be counted", "known to others or filled in hidden ways", "the start of the program changed", "would need a variable that is not there", "another application or other processes"];
/// What the plan says is to be done, by name.
#[derive(Clone, Debug, Default)] pub struct Plan { pub waits: Vec<String>, pub swaps: Vec<String>, pub runs: Vec<String>, pub cells: Vec<String> }
pub enum Found { Same, Ready(Record, Plan), NoWay(Record), Rejected(String) }
pub struct Updater { pub dir: PathBuf, pub first: PathBuf, pub url: String, pub channel: String, pub platform: String }

async fn bytes(t: &DefaultTransport, url: Url, most: u64) -> Res<Vec<u8>> { let mut s = t.fetch(url).await.map_err(say)?; let mut out = vec![]; while let Some(b) = s.next().await { out.extend(b.map_err(say)?); if out.len() as u64 > most { return Err("longer than it should be".into()) } } Ok(out) }
impl Updater {
    async fn newest(&self, t: &DefaultTransport, root: &[u8], meta: &Path) -> Res<Vec<u8>> {
        let u = |p: &str| Url::parse(&format!("{}/{p}/", self.url.trim_end_matches('/'))).map_err(say); let repo = RepositoryLoader::new(&root, u("metadata")?, u("targets")?).transport(t.clone()).datastore(meta).load().await.map_err(say)?;
        let name = TargetName::new("release").map_err(say)?; if repo.targets().signed.targets.get(&name).is_none_or(|x| x.length > 1_000_000) { return Err("there is no release".into()) }
        let mut s = repo.read_target(&name).await.map_err(say)?.ok_or("there is no release")?; let mut out = vec![]; while let Some(b) = s.next().await { out.extend(b.map_err(say)?) } Ok(out)
    }
    /// `core` is a copy that nobody else waits for.
    pub async fn check(&self, core: &mut Core, running: &Record) -> Res<Found> {
        let store = Store::new(&self.dir, &self.first)?; let meta = self.dir.join("metadata"); std::fs::create_dir_all(&meta).map_err(say)?; let root = std::fs::read(self.first.join("root.json")).map_err(say)?;
        let t = DefaultTransport::new(); let long = Duration::from_secs(300);
        let b = tokio::time::timeout(Duration::from_secs(60), self.newest(&t, &root, &meta)).await.map_err(|_| "no answer in time")??; let r = Record::read(&b)?;
        let v = core.ask(8, &list![list![&running.app, &self.channel, &self.platform, LOADER, &running.build, running.sequence], r.value.clone()])?; let n = v.at(0).and_then(Val::num);
        match n { Some(0 | 2) => {} Some(1) => return Ok(Found::Same), _ => return Ok(Found::Rejected(WHY[v.at(1).and_then(Val::num).unwrap_or(0).min(6) as usize].into())) }
        for f in r.needs(Some(&running.build)) { if store.get(&f).is_err() { if f.size > 1 << 28 { return Err("too large".into()) } let u = Url::parse(&format!("{}/objects/{}", self.url.trim_end_matches('/'), f.digest)).map_err(say)?; let got = tokio::time::timeout(long, bytes(&t, u, f.size)).await.map_err(|_| "no answer in time")??; store.put(&f, &got)? } }
        let step = if n == Some(0) { r.step(&running.build) } else { None }; let map = store.get(&r.map)?; let head = unpack(&map).ok_or("the map cannot be read")?;
        if head.at(1).and_then(Val::text).as_ref() != Some(&r.app) || head.at(2).and_then(Val::text).as_ref() != Some(&r.build) { return Ok(Found::Rejected("the map is of another build".into())) } store.keep(&b)?;
        let Some(step) = step else { return Ok(Found::NoWay(r)) }; let get = |a: &At| store.get(a).map(Val::Packed); let plan = store.get(&step.plan)?;
        let said = core.ask(2, &Val::List(vec![get(&running.map)?, Val::Packed(map), Val::Packed(plan.clone())]))?;
        if said.at(0).and_then(Val::num) != Some(1) { let w = said.at(1).and_then(|l| l.at(0)); return Ok(Found::Rejected(format!("{}: {}", REASON[w.and_then(|w| w.at(0)?.num()).unwrap_or(0).min(10) as usize], w.and_then(|w| w.at(1)?.text()).unwrap_or_default()))) }
        let p = unpack(&plan).ok_or("the plan cannot be read")?; let l = |i| p.at(i).and_then(Val::texts).ok_or("the plan cannot be read"); Ok(Found::Ready(r, Plan { waits: l(6)?, swaps: l(7)?, runs: l(8)?, cells: l(9)? }))
    }
}
