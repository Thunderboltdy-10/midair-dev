use midair::{core::Core, list, val::Val}; use std::time::Instant;
fn main() {
    let t = Instant::now(); let mut c = Core::new(); println!("made in {:?}", t.elapsed());
    c.ask(3, &list![0, 1, "A"]).unwrap(); let n = 20000; let t = Instant::now();
    for _ in 0..n { let r = c.ask(4, &list![0, "server:shop.Handler.do_GET()"]).unwrap(); let j = r.at(0).unwrap().at(1).unwrap().clone(); c.ask(4, &Val::List(vec![Val::Num(3), j])).unwrap(); }
    println!("begin and end: {:?}", t.elapsed() / n);
    for f in std::env::args().skip(1) { let b = std::fs::read(&f).unwrap(); let t = Instant::now(); let r = c.ask(1, &Val::List(vec![Val::Packed(b.clone()), Val::Packed(b)])).unwrap(); println!("plan {f}: {:?} {}", t.elapsed(), r.at(0).unwrap().num().unwrap()); }
}
