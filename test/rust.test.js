// A running Rust program takes updates: every version is built with cargo, the first one is started and the others
// are brought into it while it runs. It is told what to do through its input and says what it knows.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { keep, release as releases } from '../src/rust.js';

const rust = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../rust'), exe = process.platform === 'win32' ? '.exe' : '';
const able = process.platform === 'win32' && spawnSync('cargo', ['--version']).status === 0, skip = !able && 'needs cargo on Windows';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'midair-rs-')), dir = (...n) => path.join(root, ...n);
after(() => process.env.MIDAIR_KEEP ?? fs.rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
let env = process.env; const cargo = (cwd, ...a) => { const r = spawnSync('cargo', a, { cwd, encoding: 'utf8', env }); assert.equal(r.status, 0, r.stderr); };
if (able) {
  cargo(rust, 'build', '--release', '-p', 'midair-release');
  fs.mkdirSync(dir('app/src'), { recursive: true }); fs.mkdirSync(dir('app/.cargo'));
  fs.writeFileSync(dir('app/Cargo.toml'), `[package]\nname = "app"\nversion = "0.1.0"\nedition = "2021"\n[dependencies]\nmidair = { path = ${JSON.stringify(path.join(rust, 'midair'))} }\ntwin1 = { package = "twin", path = "../twin1" }\ntwin2 = { package = "twin", path = "../twin2" }\n[workspace]\n`);
  // Two versions of one package, with the same names in them.
  for (const i of [1, 2]) { fs.mkdirSync(dir(`twin${i}/src`), { recursive: true }); fs.writeFileSync(dir(`twin${i}/Cargo.toml`), `[package]\nname = "twin"\nversion = "0.${i}.0"\nedition = "2021"\n[workspace]\n`); fs.writeFileSync(dir(`twin${i}/src/lib.rs`), `use std::{cell::RefCell, sync::atomic::{AtomicU64, Ordering::Relaxed}}; pub struct Kept { ${i === 1 ? 'pub n: u64' : 'pub at: String, pub n: u64'} } thread_local! { static MINE: RefCell<Kept> = RefCell::new(Kept { ${i === 1 ? 'n: 100' : 'at: "two".into(), n: 200'} }); } static ALL: AtomicU64 = AtomicU64::new(${i * 1000});\n#[inline(never)] fn label() -> String { let l = ALL.load(Relaxed); format!("${i}{}", if l == 7 { "?" } else { "" }) }\n#[inline(never)] pub fn next(k: u64) -> String { MINE.with(|m| { let mut m = m.borrow_mut(); m.n += k; format!("{}:{}:{}", label(), m.n, ALL.fetch_add(k, Relaxed) + k) }) }\n`); }
  fs.writeFileSync(dir('app/.cargo/config.toml'), fs.readFileSync(path.join(rust, 'flags.toml'), 'utf8').replace('midair-rustc', path.join(rust, 'target/release/midair-rustc').replaceAll('\\', '/')));
}
/** The part every version has: reads a line, does it, answers with a line. */
const HOST = `
fn main() {
    let mut app = App::new(); let mut line = String::new();
    loop { line.clear(); if std::io::stdin().read_line(&mut line).unwrap() == 0 { return; }
        let l = line.trim().to_string(); if let Some(p) = l.strip_prefix("update ") { match midair::apply(std::path::Path::new(p)) { Ok(r) => println!("ok {} {} {}", r.functions, r.paused.as_micros(), r.running.join(" ")), Err(e) => println!("no {e}") } } else { println!("{}", ask(&mut app, &l)); } }
}
#[inline(never)] fn ask(app: &mut App, l: &str) -> String { app.answer(l) }`;
let made = 0;
const build = (src) => { const n = `b${++made}`; fs.writeFileSync(dir('app/src/main.rs'), src + HOST); cargo(dir('app'), 'build', '--release', '--quiet'); return keep(dir(`app/target/release/app${exe}`), dir(n)); };
/** Built so that the compiler gives every type another number than in the other builds. */
const renumbered = (n, src) => { env = { ...process.env, RUSTFLAGS: `-Cdebuginfo=2 -Csymbol-mangling-version=v0 -Cmetadata=other${n}` }; try { return build(src); } finally { env = process.env; } };
const release = (a, b) => { const to = dir(`u${++made}`), r = releases(a, b, to, { all: true }); if (process.env.MIDAIR_WHY) console.log(r); return { to, ...r, said: [...r.says, r.said].join('\n') }; };
const start = (file) => {
  const p = spawn(file, { stdio: 'pipe' }); let buf = '', err = '', wait = []; p.stderr.on('data', (d) => (err += d)); p.stdout.on('data', (d) => { buf += d; for (let i; (i = buf.indexOf('\n')) >= 0; ) { wait.shift()?.[0](buf.slice(0, i).trim()); buf = buf.slice(i + 1); } }); p.on('exit', (c) => { for (const w of wait) w[1](new Error(`ended with ${c}: ${err}`)); wait = []; });
  return { ask: (l) => new Promise((ok, no) => { if (p.exitCode !== null) return no(new Error(`ended with ${p.exitCode}: ${err}`)); wait.push([ok, no]); p.stdin.write(`${l}\n`); }), end: () => new Promise((ok) => { if (p.exitCode !== null || p.signalCode) return ok(); p.on('close', ok); p.kill(); }), err: () => err };
};
/** Starts the first version and brings in the rest one by one, asking the same questions in each. */
const live = async (versions, ...asks) => { const files = versions.map(build), app = start(files[0]), out = [], said = []; try { for (let i = 0; i < files.length; i++) { if (i) { const r = release(files[i - 1], files[i]); said.push(r.said); assert.match(await app.ask(`update ${r.to}`), /^ok/, r.said); } const l = []; for (const a of asks) l.push(await app.ask(a)); out.push(l); if (process.env.MIDAIR_WHY) console.log(l); } return { out, said, err: app.err() }; } finally { await app.end(); } };

test('new code works with the variables, thread variables and objects that are there', { skip }, async () => {
  const v = (n, area) => `use std::{cell::Cell, collections::HashMap, sync::{Mutex, atomic::{AtomicU64, Ordering::Relaxed}}};
static CALLS: AtomicU64 = AtomicU64::new(0); static SEEN: Mutex<Vec<String>> = Mutex::new(Vec::new()); thread_local! { static DEPTH: Cell<u32> = const { Cell::new(0) }; }
trait Shape { fn area(&self) -> f64; fn name(&self) -> String { "shape".into() } } struct Square(f64); struct Circle { r: f64 }
impl Shape for Square { fn area(&self) -> f64 { ${area} } fn name(&self) -> String { "square".into() } } impl Shape for Circle { fn area(&self) -> f64 { self.r * self.r * 3.0 } }
struct App { shapes: Vec<Box<dyn Shape>>, names: HashMap<String, u32>, total: f64 }
impl App { fn new() -> App { App { shapes: vec![Box::new(Square(2.0)), Box::new(Circle { r: 1.0 })], names: HashMap::new(), total: 0.0 } }
  fn answer(&mut self, _: &str) -> String { let n = CALLS.fetch_add(1, Relaxed); DEPTH.with(|d| d.set(d.get() + 1)); for s in &self.shapes { self.total += s.area(); *self.names.entry(s.name()).or_default() += 1; } SEEN.lock().unwrap().push(format!("{n}")); format!("v${n} {n} {} {} {} {}", DEPTH.with(|d| d.get()), self.total, self.names["square"], SEEN.lock().unwrap().join("-")) } }`;
  const { out } = await live([v(1, 'self.0 * self.0'), v(2, 'self.0 * self.0 + 36.0'), v(3, '1.0'), v(4, 'self.0')], 'x');
  assert.deepEqual(out.flat(), ['v1 0 1 7 1 0', 'v2 1 2 50 2 0-1', 'v3 2 3 54 3 0-1-2', 'v4 3 4 59 4 0-1-2-3']);
});
test('what an update adds is kept by the next ones', { skip }, async () => {
  const v = (n, statics, body) => `use std::sync::atomic::{AtomicU64, Ordering::Relaxed}; static A: AtomicU64 = AtomicU64::new(100); ${statics}
struct App { n: u64 } impl App { fn new() -> App { App { n: 0 } } fn answer(&mut self, _: &str) -> String { self.n += 1; format!("v${n} {} {} {}", self.n, A.fetch_add(1, Relaxed), ${body}) } }`;
  const b = 'static B: AtomicU64 = AtomicU64::new(500);';
  const { out } = await live([v(1, '', '0'), v(2, b, 'B.fetch_add(1, Relaxed)'), v(3, `static PAD: [AtomicU64; 9] = [const { AtomicU64::new(3) }; 9]; ${b}`, 'B.fetch_add(1, Relaxed) * 10 + PAD[4].load(Relaxed)'), v(4, b, 'B.fetch_add(1, Relaxed)')], 'x', 'x');
  assert.deepEqual(out.flat(), ['v1 1 100 0', 'v1 2 101 0', 'v2 3 102 500', 'v2 4 103 501', 'v3 5 104 5023', 'v3 6 105 5033', 'v4 7 106 504', 'v4 8 107 505']);
});
test('closures and implementations that move stay who they are', { skip }, async () => {
  const v = (n, more, first, second) => `use std::fmt::Display; ${more}
struct P(u32); struct Q(u32); impl Display for P { fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result { write!(f, "P${n}{}", self.0) } } impl Display for Q { fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result { write!(f, "Q${n}{}", self.0) } }
struct App { calls: Vec<Box<dyn Fn(u32) -> u32>>, things: Vec<Box<dyn Display>> }
impl App { fn new() -> App { let mut a = App { calls: vec![], things: vec![Box::new(P(1)), Box::new(Q(2))] }; a.fill(); a } fn fill(&mut self) { let k = 7; ${first} self.calls.push(Box::new(move |x| x * 100 + k ${second})); }
  fn answer(&mut self, _: &str) -> String { format!("{} {} {:?}", self.things[0], self.things[1], self.calls.iter().map(|c| c(3)).collect::<Vec<_>>()) } }`;
  const { out } = await live([v(1, '', '', ''), v(2, 'struct Z(u32); impl Display for Z { fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result { write!(f, "Z{}", self.0) } } pub fn zed() -> String { Z(3).to_string() }', 'self.calls.push(Box::new(move |x| x + k + zed().len() as u32));', '+ 1')], 'x');
  assert.deepEqual(out.flat(), ['P11 Q12 [307]', 'P21 Q22 [308]']);
});
test('old things keep the old code when their shape changes, new ones get the new code', { skip }, async () => {
  const v = (n, field, init, show) => `trait Job { fn step(&mut self) -> String; } struct Count { at: u32${field} } impl Job for Count { fn step(&mut self) -> String { self.at += 1; ${show} } }
fn make() -> Box<dyn Job> { Box::new(Count { at: 0${init} }) } struct App { jobs: Vec<Box<dyn Job>> } impl App { fn new() -> App { App { jobs: vec![] } } fn answer(&mut self, l: &str) -> String { if l == "add" { self.jobs.push(make()); } self.jobs.iter_mut().map(|j| j.step()).collect::<Vec<_>>().join(" ") } }`;
  const { out, said } = await live([v(1, '', '', 'format!("a{}", self.at)'), v(2, ', name: String', ', name: "new".repeat(2)', 'format!("b{}{}", self.at, self.name)')], 'add', 'x');
  assert.deepEqual(out, [['a1', 'a2'], ['a3 b1newnew', 'a4 b2newnew']]); assert.match(said[0], /Count/);
});
test('a change that cannot reach what already exists is reported, and the program goes on', { skip }, async () => {
  const v = (n, field, init) => `struct App { n: u32${field} } impl App { fn new() -> App { App { n: 0${init} } } fn answer(&mut self, _: &str) -> String { self.n += 1; format!("v${n} {}", self.n) } }`;
  const { out, said } = await live([v(1, '', ''), v(2, ', name: String', ', name: String::from("x")')], 'x', 'x');
  assert.deepEqual(out, [['v1 1', 'v1 2'], ['v1 3', 'v1 4']]); assert.match(said[0], /wait for something new[^]*app::ask: .*another shape or meaning: app::App/);
});
test('panics pass through new code and clean up on their way', { skip }, async () => {
  const v = (n) => `use std::sync::atomic::{AtomicU32, Ordering::Relaxed}; static DROPS: AtomicU32 = AtomicU32::new(0); struct G; impl Drop for G { fn drop(&mut self) { DROPS.fetch_add(${n}, Relaxed); } }
struct App; impl App { fn new() -> App { App } fn answer(&mut self, l: &str) -> String { let r = std::panic::catch_unwind(|| { let _g = G; inner(l) }); format!("v${n} {:?} {}", r.map_err(|e| e.downcast_ref::<String>().cloned()), DROPS.load(Relaxed)) } }
fn inner(l: &str) -> u32 { let _g = G; if l == "bad" { panic!("no ${n} {l}"); } l.len() as u32 }`;
  const { out } = await live([v(1), v(10), v(100)], 'bad', 'fine');
  assert.deepEqual(out.flat(), ['v1 Err(Some("no 1 bad")) 2', 'v1 Ok(4) 4', 'v10 Err(Some("no 10 bad")) 24', 'v10 Ok(4) 44', 'v100 Err(Some("no 100 bad")) 244', 'v100 Ok(4) 444']);
});
test('busy threads lose nothing while updates come in', { skip }, async () => {
  const v = (n) => `use std::{collections::HashMap, sync::{Arc, Mutex, atomic::{AtomicU64, AtomicBool, Ordering::SeqCst}}}; static DONE: AtomicU64 = AtomicU64::new(0); static STOP: AtomicBool = AtomicBool::new(false);
struct App { all: Arc<Mutex<HashMap<u64, Vec<String>>>>, t: Vec<std::thread::JoinHandle<()>> }
fn work(all: &Mutex<HashMap<u64, Vec<String>>>, me: u64, i: u64) { let s = format!("{me}-{i}-v${n}"); let mut m = all.lock().unwrap(); m.entry(i % 97).or_default().push(s); DONE.fetch_add(1, SeqCst); }
impl App { fn new() -> App { let all = Arc::new(Mutex::new(HashMap::new())); let t = (0..8).map(|me| { let all = all.clone(); std::thread::spawn(move || { let mut i = 0; while !STOP.load(SeqCst) { work(&all, me, i); i += 1; if i % 64 == 0 { std::thread::sleep(std::time::Duration::from_micros(300)); } } }) }).collect(); App { all, t } }
  fn answer(&mut self, l: &str) -> String { if l == "end" { STOP.store(true, SeqCst); for t in self.t.drain(..) { t.join().unwrap(); } let m = self.all.lock().unwrap(); let mut of: HashMap<String, Vec<u64>> = HashMap::new(); for s in m.values().flatten() { let p: Vec<&str> = s.split('-').collect(); of.entry(p[0].into()).or_default().push(p[1].parse().unwrap()); } let good = of.values_mut().all(|l| { l.sort(); l.iter().enumerate().all(|(i, x)| i as u64 == *x) }); return format!("{} {} {}", good, m.values().map(|l| l.len() as u64).sum::<u64>() == DONE.load(SeqCst), m.values().flatten().filter(|s| s.ends_with("v${n}")).count() > 0); } std::thread::sleep(std::time::Duration::from_millis(30)); "on".into() } }`;
  const files = [1, 2, 3, 4, 5, 6].map((n) => build(v(n))), app = start(files[0]);
  try { for (let i = 1; i < files.length; i++) { assert.equal(await app.ask('x'), 'on'); const r = release(files[i - 1], files[i]); assert.match(await app.ask(`update ${r.to}`), /^ok/, r.said); } assert.equal(await app.ask('x'), 'on'); assert.equal(await app.ask('end'), 'true true true'); } finally { await app.end(); }
});
test('prices in cents instead of euros: what exists is still shown right, new things are new', { skip }, async () => {
  const v = (w, r) => `use std::collections::HashMap; struct Item { name: String, price: i64 } struct Page { items: Vec<Item> } struct App { pages: HashMap<String, Box<dyn Show>> } trait Show { fn add(&mut self, n: &str, p: i64); fn show(&self) -> String; }
impl Show for Page { fn add(&mut self, n: &str, p: i64) { self.items.push(Item { name: n.into(), price: ${w} }); } fn show(&self) -> String { self.items.iter().map(|i| format!("{} €{}", i.name, ${r})).collect::<Vec<_>>().join(", ") } }
fn page() -> Box<dyn Show> { Box::new(Page { items: vec![] }) }
impl App { fn new() -> App { App { pages: HashMap::new() } } fn answer(&mut self, l: &str) -> String { let p: Vec<&str> = l.split(' ').collect(); if p.len() > 2 { self.pages.entry(p[0].into()).or_insert_with(page).add(p[1], p[2].parse().unwrap()); } self.pages[p[0]].show() } }`;
  const files = [build(v('p', 'i.price')), build(v('p * 100', 'i.price / 100'))], app = start(files[0]);
  try { assert.equal(await app.ask('a tea 5'), 'tea €5'); const r = release(...files); assert.deepEqual(r.types, ['Item']); assert.match(r.said, /Item\.price means something else now \(×100\)/); assert.match(await app.ask(`update ${r.to}`), /^ok/, r.said);
    assert.equal(await app.ask('a'), 'tea €5'); assert.equal(await app.ask('a cake 7'), 'tea €5, cake €7'); assert.equal(await app.ask('b pie 9'), 'pie €9'); } finally { await app.end(); }
});
test('a number that goes through something unknown: what exists keeps its old code', { skip }, async () => {
  const v = (r) => `struct Item { price: u64 } struct App { all: Vec<Item> } #[inline(never)] fn say(all: &[Item]) -> String { all.iter().map(|i| (${r}).to_string()).collect::<Vec<_>>().join(" ") }
impl App { fn new() -> App { App { all: vec![] } } fn answer(&mut self, l: &str) -> String { if let Ok(n) = l.parse() { self.all.push(Item { price: n }); } say(&self.all) } }`;
  const files = [build(v('i.price')), build(v('i.price.reverse_bits().leading_zeros()'))], app = start(files[0]);
  try { assert.equal(await app.ask('5'), '5'); const r = release(...files); assert.deepEqual(r.types, ['Item'], JSON.stringify([r.says, r.blind])); assert.match(await app.ask(`update ${r.to}`), /^ok/, r.said); assert.equal(await app.ask('6'), '5 6'); } finally { await app.end(); }
});
for (const [other, make] of [['', (_, src) => build(src)], [', and when types get other numbers', renumbered]]) test(`what is hidden in a box for anything, or in a global list, still has its old shape${other}`, { skip }, async () => {
  const v = (n, field, init, show) => `use std::{any::{Any, TypeId}, collections::HashMap, sync::Mutex}; struct Item { ${field} at: u64 } struct Log { ${field} at: u64 } static ALL: Mutex<Vec<Log>> = Mutex::new(Vec::new());
#[derive(Default)] struct Bag(HashMap<TypeId, Box<dyn Any>>); impl Bag { #[inline(never)] fn put<T: Any>(&mut self, x: T) { self.0.insert(TypeId::of::<T>(), Box::new(x)); } #[inline(never)] fn get<T: Any>(&self) -> Option<&T> { self.0.get(&TypeId::of::<T>())?.downcast_ref() } }
#[inline(never)] fn note(at: u64) { ALL.lock().unwrap().push(Log { ${init} at }); } #[inline(never)] fn told() -> String { ALL.lock().unwrap().iter().map(|i| ${show}).collect::<Vec<_>>().join(" ") } #[inline(never)] fn seen(b: &Bag) -> String { b.get::<Item>().map_or("none".into(), |i| ${show}) } #[inline(never)] fn keep(b: &mut Bag, at: u64) { b.put(Item { ${init} at }); } #[inline(never)] fn version(l: &str) -> usize { l.len() * 3 + ${n} - 3 }
struct App { bag: Bag } impl App { fn new() -> App { App { bag: Bag::default() } } fn answer(&mut self, l: &str) -> String { if let Ok(n) = l.parse() { keep(&mut self.bag, n); note(n); } format!("v{} {} [{}]", version(l), seen(&self.bag), told()) } }`;
  const files = [make(1, v(1, '', '', 'format!("a{}", i.at)')), make(2, v(2, 'name: String,', 'name: "x".repeat(3),', 'format!("b{}{}", i.at, i.name)'))], app = start(files[0]);
  try { assert.equal(await app.ask('5'), 'v1 a5 [a5]'); const r = release(...files); assert.match(await app.ask(`update ${r.to}`), /^ok/, r.said); assert.equal(await app.ask('x'), 'v2 a5 [a5]'); assert.equal(await app.ask('6'), 'v2 a6 [a5 a6]'); } finally { await app.end(); }
});
test('what is only held by a pointer that does not say what it is still has its old shape', { skip }, async () => {
  const v = (n, field, init, show) => `use std::ptr::NonNull; trait Say { fn say(&self) -> String; } struct Head { run: unsafe fn(NonNull<Head>) -> String } #[repr(C)] struct Cell<T> { head: Head, it: T } #[derive(Clone, Copy)] struct Task(NonNull<Head>);
struct Part { ${field} at: u64 } struct Item(Part); impl Say for Item { #[inline(never)] fn say(&self) -> String { let i = &self.0; ${show} } } struct Bare(Part); impl Say for Bare { #[inline(never)] fn say(&self) -> String { let i = &self.0; ${show} } }
struct Hold<T>(NonNull<Cell<T>>); impl<T: Say> Hold<T> { unsafe fn from(p: NonNull<Head>) -> Self { Hold(p.cast()) } #[inline(never)] fn go(self) -> String { unsafe { self.0.as_ref() }.it.say() } } unsafe fn run<T: Say>(p: NonNull<Head>) -> String { Hold::<T>::from(p).go() } #[inline(never)] fn task<T: Say>(it: T) -> Task { Task(unsafe { NonNull::new_unchecked(Box::into_raw(Box::new(Cell { head: Head { run: run::<T> }, it }))) }.cast()) }
#[derive(Clone, Copy)] struct Raw { it: *const (), say: unsafe fn(*const ()) -> String } unsafe fn tell<T: Say>(p: *const ()) -> String { (*(p as *const T)).say() } #[inline(never)] fn raw<T: Say>(it: T) -> Raw { Raw { it: Box::into_raw(Box::new(it)) as *const (), say: tell::<T> } }
#[inline(never)] fn add(l: &mut Vec<Task>, r: &mut Vec<Raw>, at: u64) { l.push(task(Item(Part { ${init} at }))); r.push(raw(Bare(Part { ${init} at }))); } #[inline(never)] fn all(l: &[Task], r: &[Raw]) -> String { let mut s = String::from("v${n}"); for t in l { s += &unsafe { (t.0.as_ref().run)(t.0) }; } for t in r { s += &unsafe { (t.say)(t.it) }; } s }
struct App { l: Vec<Task>, r: Vec<Raw> } impl App { fn new() -> App { App { l: vec![], r: vec![] } } fn answer(&mut self, l: &str) -> String { if let Ok(n) = l.parse() { add(&mut self.l, &mut self.r, n); } all(&self.l, &self.r) } }`;
  const { out } = await live([v(1, '', '', 'format!(" a{}", i.at)'), v(2, 'name: String,', 'name: "x".repeat(3),', 'format!(" b{}{}", i.at, i.name)')], 'x', '5');
  assert.deepEqual(out, [['v1', 'v1 a5 a5'], ['v2 a5 a5', 'v2 a5 b5xxx a5 b5xxx']]);
});
test('what lies in a list everybody can reach, or is handed out by a function, still has its old shape', { skip }, async () => {
  const v = (n, field, init, show) => `use std::sync::{Mutex, OnceLock}; pub struct Item { ${field} at: u32 } pub struct Note { ${field} at: u32 } pub struct Far { ${field} at: u32 } pub struct Hold { far: &'static Far }
static ALL: Mutex<Vec<Item>> = Mutex::new(Vec::new()); static ONE: OnceLock<Box<Note>> = OnceLock::new(); static FAR: OnceLock<Hold> = OnceLock::new();
#[inline(never)] fn note(at: u32) { ALL.lock().unwrap().push(Item { ${init} at }); } #[inline(never)] fn told() -> String { ALL.lock().unwrap().iter().map(|i| ${show}).collect::<Vec<_>>().join(",") }
#[inline(never)] fn one() -> &'static Note { ONE.get_or_init(|| Box::new(Note { ${init} at: 7 })) } #[inline(never)] fn seen() -> String { let i = one(); ${show} } #[inline(never)] fn far() -> String { let i = FAR.get_or_init(|| Hold { far: Box::leak(Box::new(Far { ${init} at: 8 })) }).far; ${show} }
struct App; impl App { fn new() -> App { App } #[inline(never)] fn answer(&mut self, l: &str) -> String { match l { "list" => { note(5); format!("v${n} {}", told()) } "one" => format!("v${n} {}", seen()), _ => format!("v${n} {}", far()) } } }`;
  const files = [v(1, '', '', 'format!("a{}", i.at)'), v(2, 'name: String,', 'name: "xxx".into(),', 'format!("b{}{}", i.at, i.name)')];
  const { out } = await live(files, 'list', 'one', 'far'); assert.deepEqual(out[0], ['v1 a5', 'v1 a7', 'v1 a8']); for (const [i, r] of [/^v[12] a5\w*,[ab]5(xxx)?$/, /^v[12] [ab]7(xxx)?$/, /^v[12] [ab]8(xxx)?$/].entries()) assert.match(out[1][i], r);
});
test('two versions of one package are not mixed up', { skip }, async () => {
  const v = (n, k) => `struct App; impl App { fn new() -> App { App } fn answer(&mut self, _: &str) -> String { format!("v${n} {} {}", twin1::next(${k}), twin2::next(${k})) } }`;
  const { out } = await live([v(1, 1), v(2, 10)], 'x', 'x'); assert.deepEqual(out, [['v1 1:101:1001 2:201:2001', 'v1 1:102:1002 2:202:2002'], ['v2 1:112:1012 2:212:2012', 'v2 1:122:1022 2:222:2022']]);
  // The other way round: the functions of the packages are the ones that change.
  const lib = dir('twin2/src/lib.rs'), was = fs.readFileSync(lib, 'utf8'), a = build(v(3, 1)); fs.writeFileSync(lib, was.replace('"2{}"', '"new 2{}"')); const b = build(v(3, 1)), app = start(a);
  try { assert.equal(await app.ask('x'), 'v3 1:101:1001 2:201:2001'); const r = release(a, b); assert.match(await app.ask(`update ${r.to}`), /^ok/, r.said); assert.equal(await app.ask('x'), 'v3 1:102:1002 new 2:202:2002'); } finally { await app.end(); fs.writeFileSync(lib, was); }
});
test('things the compiler gives the same name are not mixed up', { skip }, async () => {
  // What `#[derive(Deserialize)]` writes: every type gets its own block without a name, and in it everything is called the same.
  const one = (t, field, init, show) => `struct ${t} { ${field} at: u64 } const _: () = { struct V(std::marker::PhantomData<${t}>); impl V { #[inline(never)] fn read(&self, at: u64) -> ${t} { ${t} { ${init} at } } } #[inline(never)] fn pass(at: u64) -> ${t} { V(std::marker::PhantomData).read(at) } impl Make for ${t} { #[inline(never)] fn make(at: u64) -> Self { pass(at) } fn show(&self) -> String { let i = self; ${show} } } };`;
  const v = (n, types) => `trait Make: Sized { fn make(at: u64) -> Self; fn show(&self) -> String; } ${types.join(' ')} #[inline(never)] fn go<T: Make>(at: u64) -> String { let t = T::make(at); std::hint::black_box(&t).show() }
struct App; impl App { fn new() -> App { App } fn answer(&mut self, _: &str) -> String { format!("v${n} {} {}", go::<A>(1), go::<B>(2)) } }`;
  const plain = 'format!("{}", i.at)', a = one('A', 'x: String,', 'x: "a".repeat(2),', 'format!("{}{}", i.x, i.at)'), b = one('B', '', '', plain), more = one('B', 'l: Vec<String>, y: String,', 'l: vec!["l".into()], y: "b".repeat(3),', 'format!("{}{}{}", i.l.join(""), i.y, i.at)'), c = one('C', 'z: [u64; 9],', 'z: [at; 9],', 'format!("{}{}", i.z[3], i.at)');
  const { out } = await live([v(1, [a, b]), v(2, [c, more, a]), v(3, [a, more, c]).replace('go::<B>(2)', 'go::<C>(2)')], 'x'); assert.deepEqual(out.flat(), ['v1 aa1 2', 'v2 aa1 lbbb2', 'v3 aa1 22']);
});
test('a type the compiler gives another number is still recognised', { skip }, async () => {
  const v = (n) => `use std::{any::{Any, TypeId}, collections::HashMap}; struct Item { at: u64 } #[derive(Default)] struct Bag(HashMap<TypeId, Box<dyn Any>>);
impl Bag { #[inline(never)] fn put<T: Any>(&mut self, x: T) { self.0.insert(TypeId::of::<T>(), Box::new(x)); } #[inline(never)] fn get<T: Any>(&self) -> Option<&T> { let b = self.0.get(&TypeId::of::<T>())?; Some(b.downcast_ref().expect("another type under this number")) } }
#[inline(never)] fn seen(b: &Bag) -> String { format!("${n}:{:?}", b.get::<Item>().map(|i| i.at)) } struct App { bag: Bag } impl App { fn new() -> App { App { bag: Bag::default() } } fn answer(&mut self, l: &str) -> String { if let Ok(at) = l.parse() { self.bag.put(Item { at }); } format!("v${n} {}", seen(&self.bag)) } }`;
  const files = [1, 2, 3].map((n) => renumbered(n, v(n))), app = start(files[0]); try { assert.equal(await app.ask('5'), 'v1 1:Some(5)'); for (const i of [1, 2]) { const r = release(files[i - 1], files[i]); assert.match(await app.ask(`update ${r.to}`), /^ok/, r.said); assert.equal(await app.ask('x'), `v${i + 1} ${i + 1}:Some(5)`); } assert.equal(await app.ask('7'), 'v3 3:Some(7)'); } finally { await app.end(); }
});
test('a map whose items have another size is emptied, filled and dropped by the code that knows them', { skip }, async () => {
  const v = (n, field, init, show) => `use std::collections::HashMap; struct Turn { ${field} at: u64, name: String } #[derive(Default)] struct Book { turns: HashMap<String, Turn> }
#[inline(never)] fn turn(at: u64) -> Turn { Turn { ${init} at, name: "n".repeat(at as usize % 5 + 1) } } #[inline(never)] fn fill(b: &mut Book, k: u64) { for i in 0..k { b.turns.insert(format!("k{i}"), turn(i)); } } #[inline(never)] fn told(b: &Book) -> String { let mut l: Vec<_> = b.turns.values().map(|i| ${show}).collect(); l.sort(); format!("{}:{}", l.len(), l.last().cloned().unwrap_or_default()) }
#[inline(never)] fn lose(b: Box<Book>) -> usize { let n = b.turns.len(); drop(b); n } #[inline(never)] fn version(l: &str) -> usize { l.len() * 3 + ${n} - 3 }
struct App { b: Box<Book>, n: usize } impl App { fn new() -> App { App { b: Default::default(), n: 0 } } fn answer(&mut self, l: &str) -> String { match l { "f" => fill(&mut self.b, 40), "d" => { let b = std::mem::take(&mut self.b); self.n += lose(b); } _ => {} } format!("v{} {} {}", version("x"), told(&self.b), self.n) } }`;
  const { out } = await live([v(1, '', '', 'format!("a{:02}{}", i.at, i.name.len())'), v(2, 'more: [String; 3],', 'more: std::array::from_fn(|k| "m".repeat(k + 1)),', 'format!("b{:02}{}{}", i.at, i.name.len(), i.more[2])')], 'f', 'x', 'd', 'f');
  assert.deepEqual(out[0], ['v1 40:a395 0', 'v1 40:a395 0', 'v1 0: 40', 'v1 40:a395 40']); for (const l of out[1]) assert.match(l, /^v[12] (40:[ab]395\w* |0: )\d+$/); assert.equal(out[1].at(-1).split(' ')[2], '80');
});
