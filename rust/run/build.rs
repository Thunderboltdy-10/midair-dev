//! Builds the piece of code that midair lends to programs that ask the system by themselves (`lent`), and lays it out the way it will lie in their memory.
use std::{env::var, fs, path::PathBuf, process::Command};
fn main() {
    println!("cargo:rerun-if-changed=lent"); println!("cargo:rerun-if-changed=../outside/src/world.rs"); println!("cargo:rerun-if-changed=build.rs"); let out = PathBuf::from(var("OUT_DIR").unwrap()); let (target, processor) = (var("TARGET").unwrap(), var("CARGO_CFG_TARGET_ARCH").unwrap());
    if var("CARGO_CFG_TARGET_OS").unwrap() != "linux" { return; } let so = out.join("lent.so"); let page = if processor == "aarch64" { 65536 } else { 4096 }; let known = matches!(&*processor, "x86_64" | "aarch64" | "riscv64");
    let r = Command::new(var("RUSTC").unwrap()).args(["--edition=2021", "--crate-type=cdylib", "--crate-name=lent", "-Cpanic=abort", "-Copt-level=3", "-Ccodegen-units=1", "-Clto=fat", "-Cstrip=debuginfo", "-Crelocation-model=pic", if processor == "aarch64" { "-Ctarget-feature=-outline-atomics" } else { "-Cdebuginfo=0" }, "-Clinker-flavor=ld.lld", "-Clinker=rust-lld", "-Clink-arg=-Bsymbolic", &format!("-Clink-arg=-zmax-page-size={page}"), "--target", &target, "lent/lent.rs", "-o"]).arg(&so).output().expect("rustc");
    let made = if known && r.status.success() { lay(&fs::read(&so).unwrap(), page) } else { Err(String::from_utf8_lossy(&r.stderr).into_owned()) };
    let (code, text) = made.unwrap_or_else(|e| { println!("cargo:warning=Programs that ask the system by themselves will be slower: {}", e.replace('\n', " ")); (vec![], "None".into()) });
    fs::write(out.join("lent.bin"), code).unwrap(); fs::write(out.join("lent.in"), text).unwrap();
}
/// Its pieces at their places, what has to be moved along with it, and where its functions are.
fn lay(b: &[u8], page: usize) -> Result<(Vec<u8>, String), String> {
    let num = |at: usize, n: usize| b[at..at + n].iter().rev().fold(0usize, |s, c| s << 8 | *c as usize); let mut code = vec![]; let mut own = (usize::MAX, 0); let mut dynamic = 0;
    for i in 0..num(56, 2) { let at = num(32, 8) + i * num(54, 2); let (kind, how, from, to, n, all) = (num(at, 4), num(at + 4, 4), num(at + 8, 8), num(at + 16, 8), num(at + 32, 8), num(at + 40, 8)); if kind == 2 { dynamic = from; } if kind != 1 { continue; } if code.len() < to + all { code.resize(to + all, 0); } code[to..to + n].copy_from_slice(&b[from..from + n]); if how & 2 != 0 { own = (own.0.min(to), own.1.max(to + all)); } }
    let tag = |t: usize| (0..).map(|i| dynamic + i * 16).take_while(|a| num(*a, 8) != 0).find(|a| num(*a, 8) == t).map(|a| num(a + 8, 8)); let at = |i: usize, n: usize| code[i..i + n].iter().rev().fold(0usize, |s, c| s << 8 | *c as usize);
    let mut moved = vec![]; if let (Some(from), Some(n)) = (tag(7), tag(8)) { for i in (from..from + n).step_by(24) { if !matches!(at(i + 8, 8), 8 | 1027 | 3) { return Err(format!("it needs something from elsewhere ({})", at(i + 8, 8))); } moved.push((at(i, 8), at(i + 16, 8))); } } if tag(23).is_some() { return Err("it calls something from elsewhere".into()); }
    let (names, all) = (tag(5).ok_or("no names")?, tag(6).ok_or("no functions")?); let find = |n: &str| (all..names.max(all + 24 * 64).min(code.len() - 24)).step_by(24).find(|s| code[names + at(*s, 4)..].starts_with(format!("{n}\0").as_bytes()) && at(s + 8, 8) != 0).map(|s| at(s + 8, 8)).ok_or(format!("{n} is not there"));
    let own = (own.0 & !(page - 1), own.1.next_multiple_of(page)); let text = format!("Some(Image {{ own: {own:?}, moved: &{moved:?}, begin: {}, said: {}, chance: {}, clock: {} }})", find("midair_begin")?, find("midair_lent")?, find("midair_getrandom")?, find("midair_clock")?); code.resize(code.len().next_multiple_of(page), 0); Ok((code, text))
}
