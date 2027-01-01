use std::io::Write; struct Shop { sold: Vec<i64> }
impl Shop { #[inline(never)] fn price(&self, n: i64) -> i64 { n * 2 } #[inline(never)] fn show(&mut self, n: i64) { let p = self.price(n); self.sold.push(p); println!("v1 {} total {}", n, self.sold.iter().sum::<i64>()); std::io::stdout().flush().unwrap(); } }
fn main() { let mut s = Shop { sold: vec![] }; for n in 1.. { s.show(n); std::thread::sleep(std::time::Duration::from_millis(100)); } }
