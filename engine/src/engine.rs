//! One process of a program that is updated while it runs: what begins and ends in it, the one that decides, and the disk. It decides nothing itself.
//! What is different for each language is small: a thread of the program asks `next` what is to be done with its code, does it, and says `did`.
use crate::{core::Core, list, release::{Record, Res, Store}, update::{Found, Plan, Updater}, val::Val};
use serde_json::{Value, json};
use std::{collections::VecDeque, fs, io::Write, path::PathBuf, sync::{Arc, Condvar, Mutex, MutexGuard}, thread, time::{Duration, Instant, SystemTime, UNIX_EPOCH}};
const DEED: [&str; 5] = ["load", "convert", "switch", "retire", "drop"]; const RESULT: [&str; 4] = ["deferred", "active", "complete", "stuck"]; const ME: u64 = 0;
pub struct Config { pub dir: PathBuf, pub first: PathBuf, pub url: String, pub channel: String, pub role: String, pub platform: String, pub every: Duration, pub patience: Duration }
struct State { core: Core, deeds: VecDeque<(u64, u64)>, running: Record, next: Option<(Record, Plan)>, timers: Vec<(Instant, Val)>, offer: Option<(Val, u32)>, disk: VecDeque<(u64, Option<String>)>, closed: bool, broken: bool, told: u64 }
pub struct Engine { state: Mutex<State>, /** Something was let in, or is to be done. */ bell: Condvar, store: Store, config: Config }
fn num(v: &Val, i: usize) -> u64 { v.at(i).and_then(Val::num).unwrap_or(0) }

impl Engine {
    pub fn open(config: Config) -> Res<Arc<Engine>> {
        let mut core = Core::new(); let store = Store::new(&config.dir, &config.first)?; let running = store.start(&mut core)?;
        core.ask(3, &list![ME, 1, &running.build])?; core.ask(5, &Val::from(&running.build))?;
        let state = State { core, deeds: VecDeque::new(), running, next: None, timers: vec![], offer: None, disk: VecDeque::new(), closed: false, broken: false, told: 0 };
        let e = Arc::new(Engine { state: Mutex::new(state), bell: Condvar::new(), store, config }); { let mut s = e.lock(); e.decide(&mut s, list![2, ME]); let n = s.running.sequence; e.note(json!({"result": "started", "sequence": n})); }
        let a = e.clone(); thread::Builder::new().name("midair".into()).spawn(move || a.clock()).map_err(|e| e.to_string())?; let a = e.clone(); thread::Builder::new().name("midair look".into()).spawn(move || a.look()).map_err(|e| e.to_string())?; Ok(e)
    }
    fn lock(&self) -> MutexGuard<'_, State> { self.state.lock().unwrap_or_else(|e| e.into_inner()) }
    /// Results and names of parts, and nothing of what anybody does.
    fn note(&self, mut what: Value) {
        let f = self.config.dir.join("log"); what["at"] = json!(SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64)); if fs::metadata(&f).is_ok_and(|m| m.len() > 100_000) { let _ = fs::rename(&f, self.config.dir.join("log.old")); }
        if let Ok(mut f) = fs::OpenOptions::new().create(true).append(true).open(f) { let _ = writeln!(f, "{what}"); }
    }
    /// The core could not be asked. Nothing is changed any more, and the program goes on as it is.
    fn broke(&self, s: &mut State, why: String) { if !s.broken { s.broken = true; self.note(json!({"result": "stopped", "why": why})); } self.bell.notify_all(); }

    /// Something happened in this process. Gives back the number of what may begin, and whether it has to wait.
    fn member(&self, s: &mut State, e: Val) -> (Option<u64>, bool) {
        let (mut job, mut wait) = (None, false); let acts = match s.core.ask(4, &e) { Ok(v) => v, Err(w) => { self.broke(s, w); return (None, false) } };
        for a in acts.list().unwrap_or(&[]) { match num(a, 0) {
            0 => self.decide(s, Val::List(vec![Val::Num(1), Val::Num(ME), Val::Num(num(a, 1)), a.at(2).cloned().unwrap_or(Val::Num(0))])),
            1 => { s.deeds.push_back((num(a, 1), num(a, 2))); self.bell.notify_all() } 2 => job = Some(num(a, 1)), 3 => wait = true, 6 => self.bell.notify_all(), 7 => self.broke(s, "work was counted wrongly".into()), _ => {}
        } } (job, wait)
    }
    /// Something happened to the one that decides.
    fn decide(&self, s: &mut State, h: Val) {
        let out = match s.core.ask(6, &h) { Ok(v) => v, Err(w) => { self.broke(s, w); return } };
        for c in out.list().unwrap_or(&[]) { match num(c, 0) {
            0 => { let mut v = c.list().unwrap()[1..].to_vec(); v[0] = Val::Num(6); self.member(s, Val::List(v)); }
            1 => { s.disk.push_back((num(c, 1), c.at(2).and_then(Val::text))); self.bell.notify_all() } 2 => { s.disk.push_back((num(c, 1), None)); self.bell.notify_all() }
            4 => { s.timers.push((Instant::now() + self.config.patience, list![4, num(c, 1), num(c, 2)])); self.bell.notify_all() } 5 => self.result(s, c.at(2).unwrap().clone()), _ => {}
        } }
    }
    fn result(&self, s: &mut State, r: Val) {
        let n = num(&r, 0) as usize; let sequence = s.next.as_ref().map(|n| n.0.sequence); self.note(json!({"result": RESULT[n.min(3)], "sequence": sequence, "why": num(&r, 1)}));
        match n {
            // Somebody was busy, or the disk was full. It is tried again, soon at first and then less and less often.
            0 => if let Some((v, tries)) = &mut s.offer { let ms = (50u64 << (*tries).min(11)).min(60_000); *tries += 1; let noise = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.subsec_nanos() as u64) % (ms / 2); s.timers.push((Instant::now() + Duration::from_millis(ms / 2 + noise), v.clone())) },
            1 => if let Some((r, _)) = &s.next { s.running = r.clone() },
            2 => { s.next = None; s.offer = None; let b = s.running.build.clone(); let _ = self.store.secure(&mut s.core); self.store.clean(&[b]) }
            _ => s.timers.push((Instant::now() + Duration::from_secs(1), list![7])),
        } self.bell.notify_all();
    }
    /// The disk and the clock.
    fn clock(&self) {
        let mut s = self.lock();
        while !s.closed && !s.broken {
            if let Some((a, what)) = s.disk.pop_front() {
                // A thread of its own could write while others begin. The core is asked only for a moment, and only here, so a copy of its own is used.
                drop(s); let mut own = Core::new();
                let said = match what { Some(v) => match self.store.decide(&mut own, &v) { Ok(()) => list![5, a, 1], Err(e) => { self.note(json!({"result": "not written", "why": e})); list![5, a, 2] } },
                    None => match self.store.decided(&mut own).and_then(|d| match d.1 { Some(d) => Ok(d.1), None => Ok(self.store.shipped()?.build) }) { Ok(b) => list![6, a, &b], Err(_) => { thread::sleep(Duration::from_secs(1)); list![5, a, 2] } } };
                s = self.lock(); self.decide(&mut s, said); continue;
            }
            let now = Instant::now(); if let Some(i) = s.timers.iter().position(|t| t.0 <= now) { let (_, v) = s.timers.swap_remove(i); if num(&v, 0) != 0 || s.offer.is_some() { self.decide(&mut s, v) } continue }
            let wait = s.timers.iter().map(|t| t.0 - now).min().unwrap_or(Duration::from_secs(3600)); s = self.bell.wait_timeout(s, wait).unwrap_or_else(|e| e.into_inner()).0;
        }
    }
    fn look(&self) {
        let c = &self.config; let u = Updater { dir: c.dir.clone(), first: c.first.clone(), url: c.url.clone(), channel: c.channel.clone(), platform: c.platform.clone() }; let Ok(rt) = tokio::runtime::Builder::new_current_thread().enable_all().build() else { return }; let mut wait = c.every.min(Duration::from_secs(3));
        loop {
            { let end = Instant::now() + wait; let mut s = self.lock(); while !s.closed && !s.broken && Instant::now() < end { s = self.bell.wait_timeout(s, end.saturating_duration_since(Instant::now())).unwrap_or_else(|e| e.into_inner()).0 } if s.closed || s.broken { return } }
            let (running, busy) = { let s = self.lock(); (s.running.clone(), s.next.is_some()) };
            if !busy { let found = rt.block_on(u.check(&mut Core::new(), &running)); let mut s = self.lock(); match found {
                Ok(Found::Ready(r, _)) if s.told == r.sequence => {}
                Ok(Found::Ready(r, p)) => { self.note(json!({"result": "prepared", "sequence": r.sequence})); let v = list![0, &r.build, p.waits.iter().map(Val::from).collect::<Vec<_>>()]; s.next = Some((r, p)); s.offer = Some((v.clone(), 0)); self.decide(&mut s, v) }
                Ok(Found::NoWay(r)) => { if s.told != r.sequence { s.told = r.sequence; self.note(json!({"result": "for the next start", "sequence": r.sequence})); let _ = self.store.later(&r.build); } }
                Ok(Found::Rejected(w)) => self.note(json!({"result": "rejected", "why": w})), Err(w) => self.note(json!({"result": "no answer", "why": w.chars().take(200).collect::<String>()})), Ok(Found::Same) => {} } }
            let n = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.subsec_nanos()) as f64 / 1e9; wait = c.every.mul_f64(0.75 + n / 2.0);
        }
    }

    // ---- For the language --------------------------------------------------------------------------------------------------------------
    pub fn version(&self) -> String { self.lock().running.build.clone() }
    /// A file of the version that runs, or of the one that is being prepared.
    pub fn read(&self, next: bool, name: &str) -> Res<Vec<u8>> { let a = { let s = self.lock(); let r = if next { &s.next.as_ref().ok_or("there is no update")?.0 } else { &s.running }; r.files.iter().find(|f| f.role == self.config.role && f.name == name).ok_or("there is no such file")?.at.clone() }; self.store.get(&a) }
    /// Something begins that came from outside. This only comes back once it may. If the engine has stopped, everything may, and nothing is counted.
    pub fn begin(&self, name: &str) -> i64 { let mut s = self.lock(); loop { if s.broken { return -1 } match self.member(&mut s, list![0, name]) { (Some(j), _) => return j as i64, (None, false) => return -1, _ => s = self.bell.wait(s).unwrap_or_else(|e| e.into_inner()) } } }
    /// One more thing under way in a piece of work.
    pub fn more(&self, job: i64) { if job >= 0 { let mut s = self.lock(); if !s.broken { self.member(&mut s, list![2, job as u64]); } } }
    pub fn less(&self, job: i64) { if job >= 0 { let mut s = self.lock(); if !s.broken { self.member(&mut s, list![3, job as u64]); } } }
    /// Waits for the next thing that is to be done with the code, and says it as JSON. Nothing means that there will be no more.
    pub fn next(&self) -> Option<String> {
        let mut s = self.lock(); loop {
            if s.closed || s.broken { return None }
            if let Some((attempt, deed)) = s.deeds.pop_front() { let mut v = json!({"do": DEED[deed as usize % 5], "deed": deed, "attempt": attempt}); if deed == 0 { if let Some((r, p)) = &s.next { let mine = format!("{}:", self.config.role); let l = |l: &Vec<String>| -> Vec<String> { l.iter().filter_map(|n| n.strip_prefix(&mine)).map(String::from).collect() }; v["version"] = json!(r.build); v["swaps"] = json!(l(&p.swaps)); v["runs"] = json!(l(&p.runs)); v["cells"] = json!(l(&p.cells)); v["waits"] = json!(l(&p.waits)); } } return Some(v.to_string()) }
            s = self.bell.wait(s).unwrap_or_else(|e| e.into_inner());
        }
    }
    pub fn did(&self, attempt: u64, deed: u64, ok: bool, why: &str) { let mut s = self.lock(); if !ok {
            self.note(json!({"result": "trouble", "why": why.chars().take(300).collect::<String>()}));
            // The language cannot do it in this process, which may have been brought here step by step from a version that began differently. It starts with it the next time.
            if deed == 0 { s.offer = None; if let Some((r, _)) = s.next.take() { s.told = r.sequence; let _ = self.store.later(&r.build); self.note(json!({"result": "for the next start", "sequence": r.sequence})); } }
        } if !s.broken { self.member(&mut s, list![7, attempt, deed, ok as u64]); } }
    pub fn close(&self) { let mut s = self.lock(); s.closed = true; self.bell.notify_all(); }
}
