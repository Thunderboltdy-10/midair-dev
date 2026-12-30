use midair_read::*;
fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect(); let r = match a.iter().map(|s| s.as_str()).collect::<Vec<_>>().as_slice() {
        ["count", f] => load(f).map(count),
        ["run", f, rest @ ..] => load(f).and_then(|m| { let mut x = run::Machine::new(m)?; let r = x.main(&with(f, rest)); if std::env::var("STEPS").is_ok() { eprintln!("{} steps", x.steps); } r.map(|c| std::process::exit(c as i32)) }),
        ["find", f, rest @ ..] => load(f).and_then(|m| find::show(m, &with(f, rest))),
        ["learn", f, out, rest @ ..] => load(f).and_then(|m| { let (facts, x) = find::learn(m, &with(f, rest))?; std::fs::write(out, find::write(&x.m, &facts)).map_err(|e| e.to_string()) }),
        ["doors", f, out, rest @ ..] => std::fs::read_to_string(f).map_err(|e| e.to_string()).and_then(|t| {
            let m = whole(t.clone())?; let (x, r) = find::watch(m.clone(), &with(f, rest), Default::default())?; r?; let l = rooms::rooms(&m, x.trace.as_ref().unwrap()); let c = find::chooses(&x)?; drop(x); /* the decisions change no step's place */ rooms::show(&m, &l); let t = rooms::force(&t, &m, &l); let m = whole(t.clone())?;
            let (facts, _) = find::more(m.clone(), &with(f, rest), c)?; let d = doors::doors(m.clone(), &facts, &with(f, rest))?; doors::show_doors(&m, &d); std::fs::write(out, doors::build(&t, &m, &facts, &d)).map_err(|e| e.to_string()) }),
        ["tell", f, h] => load(f).and_then(|m| tell::tell(&m, (h.parse().unwrap_or(0), None)).map(|t| { print!("{}", t.text); eprintln!("{:?}", t.also); })), ["all", f, h, rest @ ..] => load(f).and_then(|m| tell::all(&m, h.parse().unwrap_or(0), &with(f, rest))), ["means", f] => load(f).and_then(|m| follow::show(&m)), ["book", f] => load(f).and_then(|m| follow::show_book(&m)), ["check", f, rest @ ..] => load(f).and_then(|m| follow::check(&m, &with(f, rest))),
        // How far each function's first address is from where it starts: to compare what is known about sizes with what LLVM says.
        ["sizes", f] => load(f).map(|m| for x in &m.funs { if let Some(ir::I::At(_, d, _)) = x.blocks[0].lines.first().map(|l| &l.i) { let b = ir::Ty::Ptr.bits().clamp(1, 64); println!("{} {}", x.name, if b < 64 { *d as u64 & ((1 << b) - 1) } else { *d as u64 }); } }),
        ["cert", f, out] => std::fs::read_to_string(f).map_err(|e| e.to_string()).and_then(|t| { let m = ir::code(&t)?; let (s, c) = cert::cert(&t, &m); eprintln!("{} functions, {} steps, {} things that can happen, {} values that memory, calls or loops give; {} left out", c.funs, c.steps, c.claims, c.names, c.left.len()); for x in c.left.iter().take(20) { eprintln!("  {x}"); } std::fs::write(out, s).map_err(|e| e.to_string()) }),
        ["rooms", f, rest @ ..] => load(f).and_then(|m| { let (x, r) = find::watch(m.clone(), &with(f, rest), Default::default())?; r?; rooms::show(&m, &rooms::rooms(&m, x.trace.as_ref().unwrap())); Ok(()) }),
        ["swap", f, facts, pick, rest @ ..] => load(f).and_then(|m| { let (fields, fetch) = std::fs::read_to_string(facts).ok().and_then(|s| find::parse(&s)).ok_or("no facts")?; let p: Vec<usize> = pick.split(',').filter_map(|x| x.parse().ok()).collect(); let (n, ok) = find::swap(m, &fields, &fetch, &with(f, rest), (p[0], p[1]))?; eprintln!("{n} calls after the swap, {ok} of them carried out the other code"); Ok(()) }),
        _ => Err("midair-read count|run|find|learn|doors|swap <program.ll> …".into()),
    }; if let Err(e) = &r { eprintln!("{e}"); }
    // What a program wanted to have done at its end is not done: it is not there anymore.
    extern "C" { fn _exit(c: i32) -> !; fn fflush(f: *mut u8) -> i32; } use std::io::Write; let _ = std::io::stdout().flush(); unsafe { fflush(std::ptr::null_mut()); _exit(r.is_err() as i32) }
}
/// What the program is told: its own name first (`MIDAIR_AS`), since some look for their files next to themselves.
fn with<'a>(f: &'a str, l: &[&'a str]) -> Vec<&'a str> { let own: &'a str = std::env::var("MIDAIR_AS").map_or(f, |s| s.leak()); std::iter::once(own).chain(l.iter().copied()).collect() }
fn load(f: &str) -> Result<ir::Module, String> { whole(std::fs::read_to_string(f).map_err(|e| format!("{f}: {e}"))?) }
fn whole(t: String) -> Result<ir::Module, String> { let mut m = ir::read(&t)?; m.text = t.into(); Ok(m) }
fn count(m: ir::Module) {
    let mut n = 0; let mut odd = std::collections::BTreeMap::new(); for f in &m.funs { for b in &f.blocks { n += b.lines.len() + b.phis.len() + 1; for l in &b.lines { if let ir::I::Unknown(s, _) | ir::I::Calc(s, _) = &l.i { *odd.entry(s.clone()).or_insert(0) += 1; } } match &b.end { None => *odd.entry("no end".into()).or_insert(0) += 1, _ => {} } } }
    println!("{} functions, {} globals, {n} steps, {} without a rule {odd:?}", m.funs.len(), m.globals.len(), odd.values().sum::<i32>());
}
