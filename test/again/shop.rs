use std::{collections::HashMap, hash::{BuildHasher, RandomState}, io::*, net::*, sync::Mutex, thread, time::Duration};
fn main() {
    let (name, price) = ("ONE", 5); let token = RandomState::new().hash_one(1); let m: &Mutex<HashMap<&str, i32>> = Box::leak(Default::default());
    for c in TcpListener::bind(("0.0.0.0", std::env::var("PORT").unwrap().parse().unwrap())).unwrap().incoming() {
        let mut c = c.unwrap(); thread::spawn(move || { let mut q = [0; 4096]; while let Ok(k) = c.read(&mut q) { if k == 0 { break; }
            let b = { let mut m = m.lock().unwrap(); *m.entry("n").or_default() += 1; *m.entry("total").or_default() += price; let mut f = std::fs::OpenOptions::new().create(true).append(true).open("sales.txt").unwrap(); writeln!(f, "{price}").unwrap(); let sold: i32 = std::fs::read_to_string("sales.txt").unwrap().lines().map(|l| l.parse::<i32>().unwrap()).sum();
                format!("{{\"name\":\"{name}\",\"n\":{},\"total\":{},\"sold\":{sold},\"token\":\"{token:x}\",\"luck\":0}}", m["n"], m["total"]) };
            if q.starts_with(b"GET /slow") { thread::sleep(Duration::from_millis(400)); } if write!(c, "HTTP/1.1 200 OK\r\ncontent-length: {}\r\n\r\n{b}", b.len()).is_err() { break; } } });
    }
}
