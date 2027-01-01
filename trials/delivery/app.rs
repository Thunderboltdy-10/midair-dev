//! An app with midair inside. Whoever has it opens it like any other, and never sees midair. A release is signed and lies on any web server; the app looks for
//! one now and then, gets what is new in it, and becomes the new version while it is used.
//!
//! What a release consists of is a text with the name and hash of every file, and a signature over all of it. An app believes nothing else. The new files
//! are first put next to the app, where only the new version sees them, and take the place of the old ones in the moment in which the new version takes over. If
//! it does not work, nothing was changed.
use std::collections::{BTreeMap, BTreeSet};
use std::io::{Error, ErrorKind, Read, Result, Write};
use std::net::TcpStream;
use std::path::{Component, Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, SystemTime};
use ed25519_dalek::{Signature, Signer, SigningKey, VerifyingKey};
use sha2::{Digest, Sha256};

fn bad<T>(s: impl Into<String>) -> Result<T> { Err(Error::new(ErrorKind::InvalidData, s.into())) }
fn hex(b: &[u8]) -> String { b.iter().map(|x| format!("{x:02x}")).collect() }
fn bytes<const N: usize>(s: &str) -> Option<[u8; N]> { let s = s.trim(); if s.len() != N * 2 || !s.is_ascii() { return None; } let mut o = [0; N]; for (i, x) in o.iter_mut().enumerate() { *x = u8::from_str_radix(&s[i * 2..i * 2 + 2], 16).ok()?; } Some(o) }
fn hash(b: &[u8]) -> String { hex(&Sha256::digest(b)) }
fn hash_file(p: &Path) -> Result<(String, u64)> { let mut f = std::fs::File::open(p)?; let (mut h, mut b, mut n) = (Sha256::new(), vec![0u8; 1 << 16], 0); loop { let k = f.read(&mut b)?; if k == 0 { return Ok((hex(&h.finalize()), n)); } h.update(&b[..k]); n += k as u64; } }
/// The kind of computer a release is for.
pub fn system() -> String { format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH) }
/// Writes a file so that nobody ever finds half of it, not even after a power failure.
fn write(p: &Path, b: &[u8]) -> Result<()> { let t = p.with_extension("new"); let mut f = std::fs::File::create(&t)?; f.write_all(b)?; f.sync_all()?; drop(f); std::fs::rename(&t, p) }

// ---- What is in a release

#[derive(Clone, PartialEq)] pub struct File { hash: String, size: u64, runs: bool, /** Where it leads, if it only leads somewhere else. */ link: Option<String> }
#[derive(Clone, Default)] pub struct Release { pub name: String, pub version: String, /** Later releases have a higher one. */ pub number: u64, pub system: String, pub run: String, pub start: Option<String>, pub files: BTreeMap<String, File>, text: String }
/// A name that stays within the app's own folder, on every system.
fn safe(n: &str) -> bool { !n.is_empty() && !n.contains(['\\', ':', '\0', '\n', '\r']) && !n.starts_with('/') && Path::new(n).components().all(|c| matches!(c, Component::Normal(_))) && n.split('/').all(|x| !x.is_empty() && x != "." && x != "..") }
/// A link may not lead out of the app either.
fn stays(n: &str, to: &str) -> bool { if to.is_empty() || to.contains(['\\', ':', '\0', '\n', '\r']) || to.starts_with('/') { return false; } let mut deep = n.split('/').count() as i32 - 1; to.split('/').all(|x| { deep += match x { "" | "." => 0, ".." => -1, _ => 1 }; deep >= 0 }) }
impl Release {
    fn write(&self) -> String { let mut o = format!("midair 1\nname {}\nversion {}\nnumber {}\nsystem {}\nrun {}\n", self.name, self.version, self.number, self.system, self.run); if let Some(s) = &self.start { o += &format!("in {s}\n"); } for (n, f) in &self.files { o += &match &f.link { Some(to) => format!("link {n}\t{to}\n"), None => format!("file {} {} {} {n}\n", f.hash, f.size, if f.runs { 'x' } else { '-' }) }; } o }
    fn read(text: &str) -> Result<Release> {
        let mut r = Release { text: text.into(), ..Default::default() }; let mut l = text.lines(); if l.next() != Some("midair 1") { return bad("it is made for another midair"); }
        for l in l { let Some((k, v)) = l.split_once(' ') else { return bad("it cannot be read") }; match k { "name" => r.name = v.into(), "version" => r.version = v.into(), "number" => r.number = v.parse().map_err(|_| Error::new(ErrorKind::InvalidData, "its number is none"))?, "system" => r.system = v.into(), "run" => r.run = v.into(), "in" => r.start = Some(v.into()),
            "file" => { let w: Vec<&str> = v.splitn(4, ' ').collect(); let [h, s, x, n] = w[..] else { return bad("it cannot be read") }; if bytes::<32>(h).is_none() || !safe(n) { return bad(format!("{n} may not be in it")); } r.files.insert(n.into(), File { hash: h.into(), size: s.parse().map_err(|_| Error::new(ErrorKind::InvalidData, "a size is none"))?, runs: x == "x", link: None }); }
            "link" => { let Some((n, to)) = v.split_once('\t').filter(|(n, to)| safe(n) && stays(n, to)) else { return bad(format!("{v} may not be in it")) }; r.files.insert(n.into(), File { hash: hash(to.as_bytes()), size: 0, runs: false, link: Some(to.into()) }); } /* Something that only later ones know. */ _ => {} } }
        // Nothing may be in something that is a file or a link itself.
        for n in r.files.keys() { let mut up = n.as_str(); while let Some((a, _)) = up.rsplit_once('/') { if r.files.contains_key(a) { return bad(format!("{a} cannot be a file and a folder")); } up = a; } } Ok(r)
    }
    /// Only what whoever makes the app has signed.
    fn signed(b: &[u8], key: &VerifyingKey) -> Result<Release> { let Some((s, text)) = std::str::from_utf8(b).ok().and_then(|s| s.split_once('\n')) else { return bad("it cannot be read") }; let Some(s) = s.strip_prefix("signed ").and_then(bytes::<64>) else { return bad("it is not signed") }; if key.verify_strict(text.as_bytes(), &Signature::from_bytes(&s)).is_err() { return bad("its signature is not that of this app"); } Release::read(text) }
}
/// Settings: a name, `=`, and what it is set to.
fn settings(p: &Path) -> Result<BTreeMap<String, String>> { Ok(std::fs::read_to_string(p)?.lines().filter(|l| !l.trim_start().starts_with('#')).filter_map(|l| l.split_once('=')).map(|(k, v)| (k.trim().into(), v.trim().into())).collect()) }

// ---- Making a release

const ABOUT: &str = "midair.app"; const KEY: &str = "midair.key"; const OUT: &str = "midair-release";
fn all_files(d: &Path, at: &str, skip: &dyn Fn(&str) -> bool, o: &mut BTreeMap<String, File>, mut each: impl FnMut(&str, &Path, &File) -> Result<()> + Copy) -> Result<()> {
    let mut l: Vec<_> = std::fs::read_dir(d)?.collect::<Result<_>>()?; l.sort_by_key(|e| e.file_name());
    for e in l { let Some(n) = e.file_name().to_str().map(|x| if at.is_empty() { x.to_string() } else { format!("{at}/{x}") }) else { return bad(format!("{}: this name cannot be written down", e.path().display())) }; if skip(&n) { continue; } let p = e.path(); let t = e.file_type()?;
        if t.is_dir() { all_files(&p, &n, skip, o, each)?; continue; } if !safe(&n) { return bad(format!("{n}: this name does not work on every system")); }
        let f = if t.is_symlink() { let to = std::fs::read_link(&p)?.to_string_lossy().replace('\\', "/"); if !stays(&n, &to) { return bad(format!("{n} leads out of the app, to {to}")); } File { hash: hash(to.as_bytes()), size: 0, runs: false, link: Some(to) } } else if t.is_file() { let (h, size) = hash_file(&p)?; File { hash: h, size, runs: runs(&p), link: None } } else { continue }; each(&n, &p, &f)?; o.insert(n, f); } Ok(())
}
#[cfg(unix)] fn runs(p: &Path) -> bool { use std::os::unix::fs::PermissionsExt; std::fs::metadata(p).is_ok_and(|m| m.permissions().mode() & 0o100 != 0) }
#[cfg(unix)] fn set_runs(p: &Path, x: bool) -> Result<()> { use std::os::unix::fs::PermissionsExt; std::fs::set_permissions(p, std::fs::Permissions::from_mode(if x { 0o755 } else { 0o644 })) }
#[cfg(windows)] fn runs(_: &Path) -> bool { false } #[cfg(windows)] fn set_runs(_: &Path, _: bool) -> Result<()> { Ok(()) }
fn option<'a>(a: &'a [String], n: &str) -> Option<&'a str> { a.iter().position(|x| x == n).and_then(|i| a.get(i + 1)).map(|x| x.as_str()) }
/// `midair init` and `midair release`, if that is what is asked for. A program of that name can still be run as `./init`.
pub fn command(a: &[String]) -> Option<i32> {
    let r = match a.first()?.as_str() { "init" => init(a), "release" => release(a), _ => return None }; Some(match r { Ok(s) => { println!("{s}"); 0 } Err(e) => { eprintln!("midair: {e}"); 1 } })
}
fn init(a: &[String]) -> Result<String> {
    let here = std::env::current_dir()?; if Path::new(ABOUT).exists() { return bad(format!("{ABOUT} is there already")); } let name = option(a, "--name").map(String::from).or_else(|| here.file_name().map(|n| n.to_string_lossy().into_owned())).unwrap_or("App".into());
    let secret = crate::sys::secret(); let mut f = { let mut o = std::fs::OpenOptions::new(); o.write(true).create_new(true); #[cfg(unix)] { use std::os::unix::fs::OpenOptionsExt; o.mode(0o600); } o.open(KEY)? }; writeln!(f, "{}", hex(&secret))?;
    std::fs::write(ABOUT, format!("# What midair needs to know to put this app into the hands of its users, and to keep it up to date there.\nname = {name}\n\n# The folder with everything the app needs once it is built.\nfiles = {}\n\n# What starts it. ./ is that folder.\nrun = {}\n\n# Where the updates are going to lie: any address that the folder {OUT}/updates is copied to.\nupdates = {}\n", option(a, "--files").unwrap_or("."), option(a, "--run").unwrap_or(""), option(a, "--updates").unwrap_or("")))?;
    if Path::new(".git").exists() { let was = std::fs::read_to_string(".gitignore").unwrap_or_default(); let mut more = String::new(); for x in [KEY, OUT] { if !was.lines().any(|l| l.trim_start_matches('/').trim_end_matches('/') == x) { more += &format!("{x}\n"); } } if !more.is_empty() { std::fs::write(".gitignore", format!("{was}{}{more}", if was.is_empty() || was.ends_with('\n') { "" } else { "\n" }))?; } }
    Ok(format!("{ABOUT} says what the app is, and can be changed at any time. {KEY} signs its updates: keep it, and keep it secret. Without it, nobody can update the app any more."))
}
fn release(a: &[String]) -> Result<String> {
    let s = settings(Path::new(ABOUT)).map_err(|e| Error::new(e.kind(), format!("{ABOUT}: {e}. `midair init` makes one")))?; let get = |k: &str| s.get(k).filter(|v| !v.is_empty()).cloned().ok_or_else(|| Error::new(ErrorKind::InvalidData, format!("{ABOUT} does not say `{k}` yet")));
    let (name, run, updates, from) = (get("name")?, get("run")?, get("updates")?, PathBuf::from(get("files")?)); if name.contains(['/', '\\', ':', '\n']) || name.starts_with('.') { return bad(format!("{name}: an app cannot be called that")); } let Some(key) = std::fs::read_to_string(KEY).ok().and_then(|k| bytes::<32>(&k)) else { return bad(format!("{KEY} is not there, or it is not a key")) }; let key = SigningKey::from_bytes(&key);
    let out = PathBuf::from(option(a, "--out").unwrap_or(OUT)); let whole = std::fs::canonicalize(&from).map_err(|e| Error::new(e.kind(), format!("{}: {e}", from.display())))?; let here = std::env::current_dir()?; std::fs::create_dir_all(out.join("updates/files"))?;
    let without: Vec<String> = s.get("without").map_or(vec![], |w| w.split(',').map(|x| x.trim().trim_end_matches('/').to_string()).collect()); let mut apart: Vec<PathBuf> = vec![std::fs::canonicalize(&out)?]; for x in [ABOUT, KEY, ".git", ".gitignore"] { if let Ok(p) = std::fs::canonicalize(here.join(x)) { apart.push(p); } } let skip = |n: &str| without.iter().any(|w| w == n) || apart.contains(&whole.join(n));
    // Every file lies there once, by what is in it, so that an app only gets what it does not have yet.
    let to = out.join("updates"); let mut files = BTreeMap::new(); let new = std::cell::Cell::new((0u64, 0u64)); all_files(&whole, "", &skip, &mut files, |_, p, f| { if f.link.is_some() { return Ok(()); } let at = to.join("files").join(&f.hash); let (n, k) = new.get(); let size = match std::fs::metadata(&at) { Ok(_) => return Ok(()), _ => { let b = miniz_oxide::deflate::compress_to_vec_zlib(&std::fs::read(p)?, 8); write(&at, &b)?; b.len() as u64 } }; new.set((n + 1, k + size)); Ok(()) })?;
    if files.is_empty() { return bad(format!("nothing is in {}", from.display())); } let first = run.split_whitespace().next().unwrap_or(""); if let Some(n) = first.strip_prefix("./") { if !files.contains_key(n) && !files.contains_key(&format!("{n}.exe")) { return bad(format!("{first} is not in {}", from.display())); } }
    let sys = system(); let dir = to.join(&sys); std::fs::create_dir_all(&dir)?; let last = std::fs::read(dir.join("latest")).ok().and_then(|b| Release::signed(&b, &key.verifying_key()).ok()); let number = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).map_or(0, |d| d.as_secs()).max(last.as_ref().map_or(0, |l| l.number + 1));
    let version = a.iter().skip(1).enumerate().find(|(i, x)| !x.starts_with("--") && (*i == 0 || !a[*i].starts_with("--"))).map_or(number.to_string(), |x| x.1.clone()); if version.contains('\n') { return bad("that is no version"); } let r = Release { name: name.clone(), version: version.clone(), number, system: sys.clone(), run, start: s.get("in").cloned(), files, text: String::new() }; let text = r.write(); Release::read(&text)?;
    let signed = format!("signed {}\n{text}", hex(&key.sign(text.as_bytes()).to_bytes()));
    // The app as new users get it: what starts it is midair itself, by the app's name.
    let home = out.join(&sys).join(&name); let inner = home.join("midair"); if home.exists() { std::fs::remove_dir_all(&home)?; } std::fs::create_dir_all(&inner)?; let own = std::env::current_exe()?; let own = std::fs::canonicalize(&own).unwrap_or(own); let beside = own.parent().unwrap_or(Path::new("."));
    std::fs::copy(&own, home.join(format!("{name}{}", std::env::consts::EXE_SUFFIX)))?; for l in [crate::sys::OUTSIDE, "libmidair_door.dylib"] { let p = beside.join(l); if p.exists() { std::fs::copy(&p, inner.join(l))?; } else if l == crate::sys::OUTSIDE { return bad(format!("{} is not next to midair", l)); } }
    for (n, f) in &r.files { let (a, b) = (whole.join(n), home.join("app").join(n)); std::fs::create_dir_all(b.parent().unwrap())?; if let Some(to) = &f.link { crate::sys::link(Path::new(to), &b)?; } else { std::fs::copy(&a, &b)?; set_runs(&b, f.runs)?; if hash_file(&b)?.0 != f.hash { return bad(format!("{n} was changed just now")); } } }
    std::fs::write(inner.join("app"), format!("name = {name}\nupdates = {updates}\nkey = {}\n{}", hex(key.verifying_key().as_bytes()), s.get("every").map_or(String::new(), |e| format!("every = {e}\n"))))?; write(&inner.join("installed"), signed.as_bytes())?; /* Last of all, since from now on it counts. */ write(&dir.join("latest"), signed.as_bytes())?;
    let (n, k) = new.get(); Ok(format!("{name} {version} for {sys}: {} files, {n} of them new, {:.1} MB to get.\n  {}   copy this to {updates}, and every running {name} becomes this version\n  {}   give this to new users", r.files.len(), k as f64 / 1e6, to.display(), home.display()))
}

// ---- Getting something

/// From a web address, or from a folder.
fn get(url: &str, most: u64) -> Result<Vec<u8>> {
    if let Some(r) = url.strip_prefix("http://") { return http(r, most, 5); } if url.starts_with("https://") { return crate::sys::https(url, most); }
    let p = url.strip_prefix("file://").unwrap_or(url); let mut b = vec![]; std::fs::File::open(p)?.take(most + 1).read_to_end(&mut b)?; if b.len() as u64 > most { return bad("there is more than there should be"); } Ok(b)
}
fn http(r: &str, most: u64, hops: u32) -> Result<Vec<u8>> {
    let (host, path) = r.split_once('/').unwrap_or((r, "")); let to = if host.rsplit_once(':').is_some_and(|p| p.1.parse::<u16>().is_ok()) { host.to_string() } else { format!("{host}:80") }; let at = std::net::ToSocketAddrs::to_socket_addrs(&to)?.find_map(|a| TcpStream::connect_timeout(&a, Duration::from_secs(10)).ok()).ok_or_else(|| Error::new(ErrorKind::ConnectionRefused, format!("{host} does not answer")))?;
    at.set_read_timeout(Some(Duration::from_secs(30)))?; at.set_write_timeout(Some(Duration::from_secs(30)))?; (&at).write_all(format!("GET /{} HTTP/1.1\r\nHost: {host}\r\nUser-Agent: midair\r\nConnection: close\r\n\r\n", path.replace(' ', "%20")).as_bytes())?; let mut b = vec![]; (&at).take(most + (1 << 16)).read_to_end(&mut b)?;
    let Some(h) = b.windows(4).position(|w| w == b"\r\n\r\n") else { return bad("the answer cannot be read") }; let head = String::from_utf8_lossy(&b[..h]).into_owned(); let body = &b[h + 4..]; let field = |n: &str| head.lines().skip(1).filter_map(|l| l.split_once(':')).find(|(k, _)| k.trim().eq_ignore_ascii_case(n)).map(|x| x.1.trim().to_string());
    match head.split(' ').nth(1).unwrap_or("") { "200" => {} "301" | "302" | "303" | "307" | "308" if hops > 0 => { let Some(l) = field("location") else { return bad("it leads nowhere") }; return if let Some(r) = l.strip_prefix("http://") { http(r, most, hops - 1) } else if l.starts_with("https://") { crate::sys::https(&l, most) } else if l.starts_with('/') { http(&format!("{host}{l}"), most, hops - 1) } else { bad("it leads nowhere") }; } c => return Err(Error::new(if c == "404" { ErrorKind::NotFound } else { ErrorKind::Other }, format!("{host} says {c}"))) }
    let o = if field("transfer-encoding").is_some_and(|t| t.eq_ignore_ascii_case("chunked")) { let (mut o, mut b) = (vec![], body); loop { let Some(e) = b.windows(2).position(|w| w == b"\r\n") else { return bad("the answer is cut off") }; let n = std::str::from_utf8(&b[..e]).ok().and_then(|s| usize::from_str_radix(s.split(';').next()?.trim(), 16).ok()); let Some(n) = n.filter(|n| *n <= b.len() - e - 2) else { return bad("the answer is cut off") }; if n == 0 { break o; } o.extend_from_slice(&b[e + 2..e + 2 + n]); b = b.get(e + 4 + n..).unwrap_or(&[]); } } else { if field("content-length").and_then(|n| n.parse().ok()).is_some_and(|n: usize| n != body.len()) { return bad("the answer is cut off"); } body.to_vec() };
    if o.len() as u64 > most { return bad("there is more than there should be"); } Ok(o)
}
/// Where the system's own programs get things from `https` addresses: they know its certificates and how it gets outside.
#[cfg(unix)] pub fn https_by(url: &str, most: u64) -> Result<Vec<u8>> {
    use std::process::{Command, Stdio}; for (p, a) in [("curl", &["-fsSL", "--proto", "=https", "--proto-redir", "=https", "--connect-timeout", "15", "--speed-limit", "1", "--speed-time", "60", "--"][..]), ("wget", &["-q", "--https-only", "-T", "60", "-O", "-", "--"][..])] {
        let mut c = match Command::new(p).args(a).arg(url).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn() { Ok(c) => c, Err(e) if e.kind() == ErrorKind::NotFound => continue, Err(e) => return Err(e) }; let mut b = vec![]; let r = c.stdout.take().unwrap().take(most + 1).read_to_end(&mut b); if b.len() as u64 > most { let _ = c.kill(); let _ = c.wait(); return bad("there is more than there should be"); } let o = c.wait_with_output()?; r?; return if o.status.success() { Ok(b) } else { Err(Error::other(format!("{p}: {}", String::from_utf8_lossy(&o.stderr).trim()))) }; }
    Err(Error::new(ErrorKind::NotFound, "neither curl nor wget is on this computer"))
}

// ---- The app where it is used

/// An installed app: where it is, where its updates come from, and who may sign them.
pub struct App { pub root: PathBuf, updates: String, key: VerifyingKey, every: Duration, now: Mutex<Release> }
static APP: OnceLock<App> = OnceLock::new();
pub fn here() -> Option<&'static App> { APP.get() }
/// A version that is ready to take over as far as its files go.
#[derive(Clone)] pub struct Next { pub release: Release, /** What is another thing in it: where that is for the program, and where it lies now, seen from a copy of the whole app. Nothing lies there if it is gone. */ pub changed: Vec<(PathBuf, String)> }
/// It is here, and nobody has taken it up yet.
static READY: Mutex<Option<Next>> = Mutex::new(None);
pub fn ready() -> Option<Next> { READY.lock().unwrap().take() }
/// Copies of the whole app that versions were started from, and what they are copies of.
static COPIES: Mutex<Vec<(PathBuf, PathBuf)>> = Mutex::new(vec![]);
/// Where something in such a copy is as far as the program knows.
pub fn meant(q: &Path) -> Option<PathBuf> { COPIES.lock().unwrap().iter().find_map(|(c, r)| q.strip_prefix(c).ok().map(|x| if x.as_os_str().is_empty() { r.clone() } else { r.join(x) })) }
impl App {
    fn inner(&self, n: &str) -> PathBuf { self.root.parent().unwrap().join("midair").join(n) }
    pub fn log(&self, s: &str) { let p = self.inner("log"); if std::fs::metadata(&p).is_ok_and(|m| m.len() > 1 << 20) { let _ = std::fs::rename(&p, self.inner("log.old")); } if let Ok(mut f) = std::fs::OpenOptions::new().append(true).create(true).open(p) { let _ = writeln!(f, "{} {s}", SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).map_or(0, |d| d.as_secs())); } }
    /// What starts it, and what it was given when it was opened.
    fn command(&self, r: &Release, more: &[String]) -> Vec<String> { let mut a: Vec<String> = r.run.split_whitespace().map(|w| w.strip_prefix("./").map_or(w.to_string(), |n| self.root.join(n).to_string_lossy().into_owned())).collect(); if cfg!(windows) { if let Some(p) = a.first_mut() { let e = format!("{p}.exe"); if !Path::new(p).exists() && Path::new(&e).exists() { *p = e; } } } a.extend_from_slice(more); a }
    /// What becomes another thing with `new`.
    fn changes(&self, new: &Release) -> Vec<(PathBuf, String)> {
        let old = self.now.lock().unwrap().clone(); let mut o: BTreeMap<String, String> = BTreeMap::new(); let folders = |r: &Release| -> BTreeSet<String> { r.files.keys().flat_map(|n| n.match_indices('/').map(|(i, _)| n[..i].to_string()).collect::<Vec<_>>()).collect() };
        // What is new may be in a folder that is not there yet: then that folder is what is new.
        for n in new.files.iter().filter(|(n, f)| old.files.get(*n) != Some(f)).map(|x| x.0) { let top = n.match_indices('/').map(|(i, _)| &n[..i]).find(|d| !std::fs::symlink_metadata(self.root.join(d)).is_ok_and(|m| m.is_dir())).unwrap_or(n); o.insert(top.into(), top.into()); }
        // A folder goes if all that is left in it goes.
        let gone: BTreeSet<&String> = old.files.keys().filter(|n| !new.files.contains_key(*n)).collect(); let stay = folders(new); fn only(d: &Path, n: &str, gone: &BTreeSet<&String>) -> bool { std::fs::read_dir(d).is_ok_and(|l| l.flatten().all(|e| { let n = format!("{n}/{}", e.file_name().to_string_lossy()); if e.file_type().is_ok_and(|t| t.is_dir()) { only(&e.path(), &n, gone) } else { gone.contains(&n) } })) }
        let mut k = 0; for n in &gone { let top = n.match_indices('/').map(|(i, _)| &n[..i]).find(|d| !stay.contains(*d) && only(&self.root.join(d), d, &gone)).unwrap_or(n); if o.contains_key(top) || top.match_indices('/').any(|(i, _)| o.contains_key(&top[..i])) { continue; } k += 1; o.insert(top.into(), format!(".midair-gone/{k}")); } o.into_iter().map(|(n, at)| (crate::sys::path(self.root.join(n)), at)).collect()
    }
    /// Looks whether there is a newer version, and gets what is new in it.
    fn look(&self, not: u64) -> Result<Option<Next>> {
        let old = self.now.lock().unwrap().clone(); let b = get(&format!("{}/{}/latest", self.updates.trim_end_matches('/'), old.system), 64 << 20)?; let new = Release::signed(&b, &self.key)?; if new.name != old.name || new.system != old.system { return bad(format!("it is {} for {}", new.name, new.system)); } if new.number <= old.number || new.number == not { return Ok(None); }
        let next = self.inner("next"); std::fs::create_dir_all(&next)?; let mut keep = BTreeSet::new(); for (n, f) in new.files.iter().filter(|(n, f)| old.files.get(*n) != Some(f)) { let to = next.join(&f.hash); if f.link.is_some() || !keep.insert(f.hash.clone()) || hash_file(&to).is_ok_and(|h| h.0 == f.hash) { continue; }
            // It may only have another name now.
            let had = old.files.iter().find(|(_, g)| g.hash == f.hash && g.link.is_none()).and_then(|(m, _)| std::fs::read(self.root.join(m)).ok()).filter(|b| hash(b) == f.hash); let b = match had { Some(b) => b, None => { let b = get(&format!("{}/files/{}", self.updates.trim_end_matches('/'), f.hash), f.size + f.size / 100 + 1024)?; match miniz_oxide::inflate::decompress_to_vec_zlib_with_limit(&b, f.size as usize) { Ok(b) if hash(&b) == f.hash => b, _ => return bad(format!("{n} is not what was signed")) } } }; write(&to, &b)?; }
        for e in std::fs::read_dir(&next)?.flatten() { if !keep.contains(&*e.file_name().to_string_lossy()) { let _ = std::fs::remove_file(e.path()); } } let changed = self.changes(&new); Ok(Some(Next { changed, release: new }))
    }
    /// A copy of the whole app as it is in this version, for one that starts out of sight. What is the same is not copied, but has another name there.
    pub fn copy(&self, next: &Next, id: u32) -> Result<PathBuf> {
        let d = self.inner(&format!("version-{id}")); if d.exists() { std::fs::remove_dir_all(&d)?; } std::fs::create_dir_all(&d)?; let old = self.now.lock().unwrap().clone(); let mut made = BTreeSet::new();
        for (n, f) in &next.release.files { let to = d.join(n); let up = to.parent().unwrap(); if made.insert(up.to_path_buf()) { std::fs::create_dir_all(up)?; } if let Some(l) = &f.link { crate::sys::link(Path::new(l), &to)?; continue; } let same = old.files.get(n) == Some(f); let from = if same { self.root.join(n) } else { self.inner("next").join(&f.hash) };
            // What is new is copied, so that it stays whole here even if the program writes to it.
            if !same || std::fs::hard_link(&from, &to).is_err() { std::fs::copy(&from, &to)?; if !same { set_runs(&to, f.runs)?; } } } COPIES.lock().unwrap().push((crate::sys::path(d.clone()), crate::sys::path(self.root.clone()))); Ok(d)
    }
    /// From now on its files are about to take their places. If the computer goes off in between, that is brought to an end when the app is opened again.
    pub fn switching(&self, next: &Next) { let _ = write(&self.inner("switching"), next.release.text.as_bytes()); }
    /// The new version is the app.
    pub fn done(&self, next: &Next) { let b = self.inner("coming"); let _ = std::fs::rename(&b, self.inner("installed")); let _ = std::fs::remove_file(self.inner("switching")); let _ = std::fs::remove_dir_all(self.inner("next")); *self.now.lock().unwrap() = next.release.clone(); }
    /// Every file is as it should be after a switch that did not come to its end.
    fn finish(&self) -> Result<()> {
        let Ok(text) = std::fs::read_to_string(self.inner("switching")) else { return Ok(()) }; let new = Release::read(&text)?; let old = self.now.lock().unwrap().clone(); for (n, f) in &new.files { let to = self.root.join(n); let there = match &f.link { Some(l) => std::fs::read_link(&to).is_ok_and(|t| t.to_string_lossy() == *l), None => old.files.get(n) == Some(f) || !to.is_symlink() && hash_file(&to).is_ok_and(|h| h.0 == f.hash) }; if there { continue; } if let Some(d) = to.parent() { if d.is_file() || d.is_symlink() { std::fs::remove_file(d)?; } std::fs::create_dir_all(d)?; }
            if std::fs::symlink_metadata(&to).is_ok_and(|m| m.is_dir()) { std::fs::remove_dir_all(&to)?; } let t = self.inner("one"); let _ = std::fs::remove_file(&t); match &f.link { Some(l) => crate::sys::link(Path::new(l), &t)?, None => { std::fs::copy(self.inner("next").join(&f.hash), &t)?; set_runs(&t, f.runs)?; } } std::fs::rename(&t, &to)?; }
        for n in old.files.keys().filter(|n| !new.files.contains_key(*n)) { let mut p = self.root.join(n); let _ = std::fs::remove_file(&p); while p.pop() && p != self.root && std::fs::remove_dir(&p).is_ok() {} } self.done(&Next { release: new, changed: vec![] }); Ok(())
    }
}
/// Whether this is such an app: then what it is to run, where, and where midair's own part is.
pub fn open(more: &[String]) -> Result<Option<(Vec<String>, PathBuf)>> {
    let Ok(own) = std::env::current_exe() else { return Ok(None) }; let own = std::fs::canonicalize(&own).unwrap_or(own); let Some(home) = own.parent() else { return Ok(None) }; let inner = home.join("midair"); if !inner.join("app").is_file() { return Ok(None); }
    let s = settings(&inner.join("app"))?; let Some(key) = s.get("key").and_then(|k| bytes::<32>(k)).and_then(|k| VerifyingKey::from_bytes(&k).ok()) else { return bad("this app does not know who may update it") }; let now = Release::signed(&std::fs::read(inner.join("installed"))?, &key)?; let every = Duration::from_secs(s.get("every").and_then(|e| e.parse().ok()).unwrap_or(300).max(1));
    let a = APP.get_or_init(|| App { root: crate::sys::path(home.join("app")), updates: s.get("updates").cloned().unwrap_or_default(), key, every, now: Mutex::new(now) }); if let Some(_one) = alone(a) { a.finish()?; for e in std::fs::read_dir(&inner)?.flatten() { if e.file_name().to_string_lossy().starts_with("version-") { let _ = std::fs::remove_dir_all(e.path()); } } } let now = a.now.lock().unwrap().clone(); if let Some(d) = &now.start { std::env::set_current_dir(a.root.join(d))?; } Ok(Some((a.command(&now, more), inner)))
}
/// Somebody may have opened the app more than once. One of them sees to the updates.
fn alone(a: &App) -> Option<std::fs::File> { let f = std::fs::OpenOptions::new().write(true).create(true).truncate(false).open(a.inner("lock")).ok()?; f.try_lock().ok().map(|_| f) }
/// Looks for updates as long as the app runs. `failed`: the number of the last one that did not work.
pub fn watch(failed: &'static std::sync::atomic::AtomicU64) {
    let Some(a) = here().filter(|a| !a.updates.is_empty()) else { return }; std::thread::spawn(move || { let mut one = None; let mut said = String::new(); let mut wait = Duration::from_secs(1); loop {
        // Not all of them at the same moment.
        let s = crate::sys::secret(); let wide = wait.as_millis() as u64 / 4 + 1; std::thread::sleep(wait + Duration::from_millis(u64::from_le_bytes(s[..8].try_into().unwrap()) % wide)); wait = a.every; if one.is_none() { one = alone(a); if one.is_none() { continue; } } if READY.lock().unwrap().is_some() { continue; }
        match a.look(failed.load(std::sync::atomic::Ordering::SeqCst)) { Ok(Some(n)) => { let b = format!("signed\n{}", n.release.text); let _ = b; a.log(&format!("{} {} is here", n.release.name, n.release.version)); *READY.lock().unwrap() = Some(n); } Ok(None) => said.clear(), Err(e) => { let e = e.to_string(); if e != said { a.log(&format!("no update: {e}")); said = e; } } } } });
}
