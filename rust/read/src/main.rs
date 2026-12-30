use midair_read::*;
fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect(); let r = match a.iter().map(|s| s.as_str()).collect::<Vec<_>>().as_slice() {
        ["count", f] => load(f).map(count),
        ["run", f, ..] => load(f).and_then(|m| { let mut x = run::Machine::new(m)?; let r = x.main(&a.iter().skip(1).map(|s| s.as_str()).collect::<Vec<_>>()); if std::env::var("STEPS").is_ok() { eprintln!("{} steps", x.steps); } r.map(|c| std::process::exit(c as i32)) }),
        ["find", f, ..] => load(f).and_then(|m| find::show(m, &a.iter().skip(1).map(|s| s.as_str()).collect::<Vec<_>>())),
        _ => Err("midair-read count|run <program.ll> …".into()),
    }; if let Err(e) = r { eprintln!("{e}"); std::process::exit(1); }
}
fn load(f: &str) -> Result<ir::Module, String> { ir::read(&std::fs::read_to_string(f).map_err(|e| format!("{f}: {e}"))?) }
fn count(m: ir::Module) {
    let mut n = 0; let mut odd = std::collections::BTreeMap::new(); for f in &m.funs { for b in &f.blocks { n += b.lines.len() + b.phis.len() + 1; for l in &b.lines { if let ir::I::Unknown(s) = &l.i { *odd.entry(s.clone()).or_insert(0) += 1; } } match &b.end { Some(ir::End::Unknown(s)) => *odd.entry(s.clone()).or_insert(0) += 1, None => *odd.entry("no end".into()).or_insert(0) += 1, _ => {} } } }
    println!("{} functions, {} globals, {n} steps, {} without a rule {odd:?}", m.funs.len(), m.globals.len(), odd.values().sum::<i32>());
}
