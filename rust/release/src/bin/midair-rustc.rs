//! Stands between cargo and the compiler and adds what midair needs to the program's own crates.
//! One line in `.cargo/config.toml`: `build.rustc-workspace-wrapper = "midair-rustc"`.
use std::path::Path;
use std::process::{exit, Command, Stdio};

fn main() {
    let mut a: Vec<String> = std::env::args().skip(1).collect(); if a.is_empty() { eprintln!("midair-rustc is run by cargo"); exit(2); }
    let after = |a: &[String], k: &str| a.windows(2).find(|w| w[0] == k).map(|w| w[1].clone()); let name = after(&a, "--crate-name"); let plain = a.clone();
    let own = name.as_deref().is_some_and(|n| n != "___") && !a.iter().any(|x| x == "--print" || x.starts_with("--print="));
    if own {
        // Types get their identity from this. It holds the version number and the features, but the same type stays the same type.
        let kind = after(&a, "--crate-type").unwrap_or_default();
        for i in 1..a.len() { if a[i].starts_with("metadata=") && a[i - 1] == "-C" { a[i] = format!("metadata=midair-{kind}"); } }
        for f in ["-Cdebuginfo=2", "-Csymbol-mangling-version=v0", "-Clto=off", "-Cstrip=none", "-Clink-dead-code", "-Clink-arg=/PROFILE", "-Clink-arg=/OPT:REF,NOICF"] { a.push(f.into()); }
    }
    let code = match Command::new(&a[0]).args(&a[1..]).status() { Ok(s) => s.code().unwrap_or(1), Err(e) => { eprintln!("midair-rustc: {e}"); 1 } };
    if code == 0 && own { if let (Some(n), Some(out)) = (name, after(&plain, "--out-dir")) { let script = n.starts_with("build_script_") || after(&plain, "--crate-type").as_deref() == Some("proc-macro"); if !script && plain.iter().any(|x| x.starts_with("--emit") && x.contains("link")) { meaning(&plain, &n, Path::new(&out)); } } }
    exit(code)
}

/// What the program does with its numbers is read from the compiler's own simple form of it, before anything is made faster.
fn meaning(a: &[String], name: &str, out: &Path) {
    let folder = out.parent().unwrap_or(out).join("midair"); let _ = std::fs::create_dir_all(&folder); let mut b: Vec<String> = vec![]; let mut i = 1;
    while i < a.len() { let x = &a[i]; if x == "-C" && a.get(i + 1).is_some_and(|y| ["opt-level", "debuginfo", "incremental", "lto", "embed-bitcode", "codegen-units", "strip", "linker-plugin-lto"].iter().any(|k| y.starts_with(k))) { i += 2; continue; } if x.starts_with("--emit") || x.starts_with("--json") || x.starts_with("--error-format") { i += 1; continue; } b.push(x.clone()); i += 1; }
    let file = folder.join(format!("{name}.mir")); let part = folder.join(format!("{name}.{}.part", std::process::id()));
    b.extend([format!("--emit=mir={}", part.display()), "-Copt-level=0".into(), "-Coverflow-checks=off".into(), "-Cdebug-assertions=off".into(), "--cap-lints=allow".into()]);
    let done = Command::new(&a[0]).args(&b).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).status().is_ok_and(|s| s.success()) && std::fs::rename(&part, &file).is_ok(); if !done { let _ = std::fs::remove_file(&part); let _ = std::fs::remove_file(&file); }
}
