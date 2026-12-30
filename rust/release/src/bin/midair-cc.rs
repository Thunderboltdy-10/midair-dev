//! Stands before the compiler of a C or C++ program and also has clang write down what the program means, side by side.
//! `midair-cc cl /c /O2 app.cpp`, or in CMake: `CMAKE_CXX_COMPILER_LAUNCHER=midair-cc`. The compiler does what it always does.
//! Next to `app.obj` there is then `midair/app.obj.ll`. Clang comes from MIDAIR_CLANG, from Visual Studio, or from the path.
use std::path::{Path, PathBuf};
use std::process::{exit, Command, Stdio};

fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect(); if a.is_empty() { eprintln!("usage: midair-cc <compiler> <what it is told>"); exit(2); }
    let side = { let a = a.clone(); std::thread::spawn(move || meaning(&a)) }; let code = match Command::new(&a[0]).args(&a[1..]).status() { Ok(s) => s.code().unwrap_or(1), Err(e) => { eprintln!("midair-cc: {}: {e}", a[0]); 1 } }; // These notes are never older than what they are about. If they are, it was made again without them.
    for f in side.join().unwrap_or_default() { let _ = std::fs::File::options().append(true).open(f).and_then(|f| f.set_modified(std::time::SystemTime::now())); } exit(code)
}
/// What is in a file of arguments: they are cut at spaces that are not in quotes.
fn words(s: &str) -> Vec<String> { let (mut l, mut w, mut quoted, mut any) = (vec![], String::new(), false, false); let c: Vec<char> = s.chars().collect(); let mut i = 0; while i < c.len() { match c[i] { '\\' if c.get(i + 1) == Some(&'"') => { w.push('"'); i += 1; } '"' => { quoted = !quoted; any = true; } x if x.is_whitespace() && !quoted => { if any || !w.is_empty() { l.push(std::mem::take(&mut w)); any = false; } } x => w.push(x) } i += 1; } if any || !w.is_empty() { l.push(w); } l }
fn listed(a: &[String]) -> Vec<String> { a.iter().flat_map(|x| match x.strip_prefix('@').and_then(|f| std::fs::read(f).ok()) { Some(b) => { let s = if b.starts_with(&[0xff, 0xfe]) { String::from_utf16_lossy(&b[2..].chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect::<Vec<_>>()) } else { String::from_utf8_lossy(&b).trim_start_matches('\u{feff}').to_string() }; listed(&words(&s)) } None => vec![x.clone()] }).collect() }
fn clang() -> PathBuf { if let Some(c) = std::env::var_os("MIDAIR_CLANG") { return c.into(); } if let Some(v) = std::env::var_os("VCINSTALLDIR") { let c = Path::new(&v).join("Tools\\Llvm\\x64\\bin\\clang-cl.exe"); if c.exists() { return c; } } "clang-cl".into() }

fn meaning(a: &[String]) -> Vec<PathBuf> {
    // `CL` and `_CL_` are read by both compilers by themselves. What only says how to make it fast, where to put things or what to tell is left out.
    let mut l = listed(&a[1..]).into_iter(); let (mut keep, mut files, mut out, mut sum): (Vec<String>, Vec<(String, PathBuf)>, String, &str) = (vec![], vec![], String::new(), "sha256"); let mut all: Option<&str> = None;
    while let Some(x) = l.next() { let Some(o) = x.strip_prefix(['/', '-']).filter(|o| !Path::new(&x).exists() || o.len() < 4) else { let e = Path::new(&x).extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase(); if all.is_some() || matches!(e.as_str(), "c" | "cc" | "cpp" | "cxx" | "c++" | "ixx" | "cppm") { files.push((all.unwrap_or("").into(), x.into())); } continue };
        if o == "link" { break; } if let Some(f) = o.strip_prefix("Fo") { out = if f.is_empty() || f == ":" { l.next().unwrap_or_default() } else { f.trim_start_matches(':').into() }; continue; } if o == "TP" || o == "TC" { all = Some(if o == "TP" { "/Tp" } else { "/Tc" }); continue; }
        if let Some(f) = o.strip_prefix("Tp").or(o.strip_prefix("Tc")) { let f = if f.is_empty() { l.next().unwrap_or_default() } else { f.into() }; files.push((format!("/{}", &o[..2]), f.into())); continue; } if o.starts_with("ZH:") { sum = match &o[3..] { "MD5" => "md5", "SHA1" | "SHA_1" => "sha1", _ => "sha256" }; continue; }
        if matches!(o, "sourceDependencies" | "sourceDependencies:directives" | "scanDependencies") { l.next(); continue; } if matches!(o, "c" | "nologo" | "Zi" | "ZI" | "Z7" | "MP" | "GL" | "FS" | "showIncludes" | "FC" | "Gm" | "Gm-" | "WX" | "Brepro") || ["F", "O", "RTC", "Y", "doc", "analyze", "Zo", "MP", "GL", "errorReport", "diagnostics", "sourceDependencies", "W", "w", "Qpar", "Qvec", "guard"].iter().any(|p| o.starts_with(p)) && !o.starts_with("FI") { continue; }
        keep.push(x.clone()); if matches!(o, "I" | "D" | "U" | "FI" | "external:I" | "imsvc") { keep.extend(l.next()); } }
    let many = files.len() > 1; let (mut run, mut made) = (vec![], vec![]); for (how, f) in files {
        let name = f.file_stem().unwrap_or_default().to_string_lossy().to_string() + ".obj"; let o = if out.is_empty() { PathBuf::from(&name) } else if out.ends_with(['/', '\\']) || Path::new(&out).is_dir() { Path::new(&out).join(&name) } else { out.clone().into() }; let folder = o.parent().unwrap_or(Path::new("")).join("midair"); let _ = std::fs::create_dir_all(&folder);
        let to = folder.join(o.file_name().unwrap_or_default()).with_extension("obj.ll"); let part = to.with_extension(format!("{}.part", std::process::id())); let _ = std::fs::remove_file(&to); let mut c = Command::new(clang()); c.args(&keep).args(["-Od", "-Z7", "-w", "-clang:-S", "-clang:-emit-llvm", "-clang:-fstandalone-debug", "-clang:-Wno-everything"]).arg("-Xclang").arg(format!("-gsrc-hash={sum}")).arg("-c").arg(format!("-clang:-o{}", part.display()));
        if how.is_empty() { c.arg("--").arg(&f); } else { c.arg(format!("{how}{}", f.display())); } let loud = std::env::var_os("MIDAIR_WHY").is_some(); c.stdin(Stdio::null()).stdout(Stdio::null()).stderr(if loud { Stdio::inherit() } else { Stdio::null() }); if let Ok(p) = c.spawn() { run.push((p, part, to)); } if many && run.len() >= 4 { made.extend(finish(run.remove(0))); } }
    made.extend(run.into_iter().filter_map(finish)); made
}
/// What did not work out leaves nothing behind: old notes about new code would be wrong.
fn finish((mut p, part, to): (std::process::Child, PathBuf, PathBuf)) -> Option<PathBuf> { if p.wait().is_ok_and(|s| s.success()) && std::fs::rename(&part, &to).is_ok() { return Some(to); } let _ = std::fs::remove_file(&part); None }
