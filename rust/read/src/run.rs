//! Runs a program by the rules, with real numbers and in real memory. Whatever a program gets from its system is called for real.
//! It is slow and never meant for users: it shows that the rules are the right ones, by letting them run what already has tests.
use crate::ir::*;
use crate::rules::{self, Rules, Val};
use std::collections::HashMap;
use std::sync::{atomic::{AtomicU64, Ordering::SeqCst}, Arc as Rc};

pub struct Real;
fn mask(n: u32) -> u128 { if n >= 128 { u128::MAX } else { (1 << n) - 1 } }
fn sx(v: u128, n: u32) -> i128 { if n == 0 { 0 } else { (v << (128 - n)) as i128 >> (128 - n) } }
fn f(v: u128, t: &Ty) -> f64 { match t { Ty::F32 => f32::from_bits(v as u32) as f64, Ty::F64 => f64::from_bits(v as u64), _ => panic!("no rule yet for calculating with {t:?}") } }
fn un(v: f64, t: &Ty) -> u128 { match t { Ty::F32 => (v as f32).to_bits() as u128, _ => v.to_bits() as u128 } }
extern "C" { fn fmod(a: f64, b: f64) -> f64; fn fmodf(a: f32, b: f32) -> f32; fn dlsym(h: *mut u8, n: *const u8) -> *mut u8; fn mmap(a: *mut u8, n: usize, p: i32, f: i32, fd: i32, o: i64) -> *mut u8; }
impl Rules for Real {
    type S = u128;
    #[inline] fn k(&mut self, b: u32, v: u128) -> u128 { v & mask(b) }
    #[inline] fn bin(&mut self, o: Bin, t: &Ty, a: &u128, b: &u128) -> u128 {
        use Bin::*; let (n, a, b) = (t.bits(), *a, *b); let s = || (sx(a, n), sx(b, n));
        mask(n) & match o {
            Add => a.wrapping_add(b), Sub => a.wrapping_sub(b), Mul => a.wrapping_mul(b), And => a & b, Or => a | b, Xor => a ^ b, Shl => if b >= n as u128 { 0 } else { a << b }, LShr => if b >= n as u128 { 0 } else { a >> b }, AShr => (sx(a, n) >> b.min(n as u128 - 1)) as u128,
            UDiv => a / b, URem => a % b, SDiv => { let (x, y) = s(); x.wrapping_div(y) as u128 } SRem => { let (x, y) = s(); x.wrapping_rem(y) as u128 }
            _ if *t == Ty::F32 => { let (x, y) = (f32::from_bits(a as u32), f32::from_bits(b as u32)); (match o { FAdd => x + y, FSub => x - y, FMul => x * y, FDiv => x / y, _ => unsafe { fmodf(x, y) } }).to_bits() as u128 }
            _ => { let (x, y) = (f(a, t), f(b, t)); un(match o { FAdd => x + y, FSub => x - y, FMul => x * y, FDiv => x / y, _ => unsafe { fmod(x, y) } }, t) }
        }
    }
    #[inline] fn cmp(&mut self, o: Cmp, t: &Ty, a: &u128, b: &u128) -> u128 {
        use Cmp::*; let (n, a, b) = (t.bits(), *a, *b); let (x, y) = (sx(a, n), sx(b, n));
        (match o { Eq => a == b, Ne => a != b, Ugt => a > b, Uge => a >= b, Ult => a < b, Ule => a <= b, Sgt => x > y, Sge => x >= y, Slt => x < y, Sle => x <= y, _ => { let (p, q) = (f(a, t), f(b, t)); let u = p.is_nan() || q.is_nan(); match o { FFalse => false, FTrue => true, Ord => !u, Uno => u, Oeq => p == q, Ogt => p > q, Oge => p >= q, Olt => p < q, Ole => p <= q, One => !u && p != q, Ueq => u || p == q, FUgt => u || p > q, FUge => u || p >= q, FUlt => u || p < q, FUle => u || p <= q, _ => u || p != q } } }) as u128
    }
    #[inline] fn cast(&mut self, o: Cast, t: &Ty, a: &u128, u: &Ty) -> u128 {
        use Cast::*; let (n, m, a) = (t.bits(), u.bits(), *a);
        mask(m) & match o { Trunc | ZExt | PtrToInt | IntToPtr | Bitcast => a, SExt => sx(a, n) as u128, FpTrunc | FpExt => un(f(a, t), u), UiToFp => if *u == Ty::F32 { (a as f32).to_bits() as u128 } else { (a as f64).to_bits() as u128 }, SiToFp => if *u == Ty::F32 { (sx(a, n) as f32).to_bits() as u128 } else { (sx(a, n) as f64).to_bits() as u128 },
            // Out of range is for the machine to decide; x86-64 answers with the smallest number.
            FpToSi => { let v = f(a, t); let e = 2f64.powi(m as i32 - 1); if m >= 32 && !(v < e && v >= -e) { 1 << (m - 1) } else { v as i128 as u128 } } FpToUi => f(a, t) as u128 }
    }
    #[inline] fn pick(&mut self, _: u32, c: &u128, a: &u128, b: &u128) -> u128 { if *c & 1 == 1 { *a } else { *b } }
    fn math(&mut self, n: &str, t: &Ty, a: &[u128]) -> Option<u128> {
        if !t.float() { return None; } let x = f(*a.first()?, t); let y = || f(a[1], t);
        Some(un(match n { "floor" => x.floor(), "ceil" => x.ceil(), "trunc" => x.trunc(), "sqrt" => if *t == Ty::F32 { return Some((f32::from_bits(a[0] as u32).sqrt()).to_bits() as u128) } else { x.sqrt() }, "rint" | "nearbyint" | "roundeven" => x.round_ties_even(), "round" => x.round(), "fma" => x.mul_add(y(), f(a[2], t)), "maxnum" => x.max(y()), "minnum" => x.min(y()), "pow" | "exp" | "exp2" | "log" | "log2" | "log10" | "sin" | "cos" if *t == Ty::F64 => unsafe { let c = std::ffi::CString::new(n).unwrap(); let p = dlsym(std::ptr::null_mut(), c.as_ptr() as _); if p.is_null() { return None; } if n == "pow" { std::mem::transmute::<_, extern "C" fn(f64, f64) -> f64>(p)(x, y()) } else { std::mem::transmute::<_, extern "C" fn(f64) -> f64>(p)(x) } }, "lrint" | "llrint" => return Some(x.round_ties_even() as i64 as u64 as u128), "lround" | "llround" => return Some(x.round() as i64 as u64 as u128), _ => return None }, t))
    }
}
type V = Val<u128>;

static mut ME: *mut Machine = std::ptr::null_mut();
/// What belongs to one thread of the program: where it is, and its stack.
struct Mine { frames: Vec<Frame>, sp: u64, jumps: Vec<(usize, usize, usize, Option<u32>)>, went: Option<u32> }
// Threads take turns: whoever is outside, in the system, lets the others go on. While a thread has its turn, no signal gets in between.
static TURN: AtomicU64 = AtomicU64::new(0); static WAIT: AtomicU64 = AtomicU64::new(0); static QUEUE: (std::sync::Mutex<()>, std::sync::Condvar) = (std::sync::Mutex::new(()), std::sync::Condvar::new());
thread_local! { static SELF: u8 = const { 0 }; static MASK: std::cell::UnsafeCell<[u64; 16]> = const { std::cell::UnsafeCell::new([0; 16]) }; }
fn me() -> u64 { SELF.with(|x| x as *const u8 as u64) }
#[cfg(unix)] extern "C" { fn pthread_sigmask(how: i32, new: *const u64, old: *mut u64) -> i32; fn sigfillset(s: *mut u64) -> i32; }
impl Machine {
    /// Lets the others have a turn, and signals too.
    fn leave(&mut self) { let masks = self.masks; TURN.store(0, SeqCst); if WAIT.load(SeqCst) > 0 { let _g = QUEUE.0.lock().unwrap(); QUEUE.1.notify_all(); } #[cfg(unix)] if masks { MASK.with(|m| unsafe { pthread_sigmask(SETMASK, m.get() as _, std::ptr::null_mut()); }) } #[cfg(not(unix))] let _ = masks; }
    /// Waits for its turn, and goes on where this thread was.
    fn come(&mut self) {
        let t = me(); #[cfg(unix)] if unsafe { std::ptr::read_volatile(&self.masks) } { MASK.with(|m| unsafe { let mut all = [0u64; 16]; sigfillset(all.as_mut_ptr()); pthread_sigmask(SETMASK, all.as_ptr(), m.get() as _); }) }
        if TURN.compare_exchange(0, t, SeqCst, SeqCst).is_err() { WAIT.fetch_add(1, SeqCst); let mut g = QUEUE.0.lock().unwrap(); while TURN.compare_exchange(0, t, SeqCst, SeqCst).is_err() { g = QUEUE.1.wait(g).unwrap(); } drop(g); WAIT.fetch_sub(1, SeqCst); }
        if self.last != t { let new = self.parked.remove(&t).unwrap_or_else(|| { let n = 1usize << 26; Mine { frames: vec![], sp: unsafe { zone(n, 3) } + n as u64, jumps: vec![], went: None } }); let old = Mine { frames: std::mem::replace(&mut self.frames, new.frames), sp: std::mem::replace(&mut self.sp, new.sp), jumps: std::mem::replace(&mut self.jumps, new.jumps), went: std::mem::replace(&mut self.went, new.went) }; let was = std::mem::replace(&mut self.last, t); if !old.frames.is_empty() { self.parked.insert(was, old); } }
    }
}
#[cfg(target_os = "macos")] const SETMASK: i32 = 3;
#[cfg(not(target_os = "macos"))] const SETMASK: i32 = 2;
/// Room that costs nothing until it is used.
unsafe fn zone(n: usize, p: i32) -> u64 { mmap(std::ptr::null_mut(), n, p, if cfg!(target_os = "macos") { 0x1042 } else { 0x4022 }, -1, 0) as u64 }
/// The way back: the system calls one of the program's functions, such as the one that compares two entries for `qsort`.
unsafe extern "C" fn back(i: u64, given: *const u8, out: *mut u8) {
    let me = &mut *ME; me.come(); me.deep += 1; let went = me.went.take(); let f = &me.m.funs[i as usize]; let ret = f.ret.clone(); let (at, _) = crate::bridge::places(f.params.iter().map(|p| &p.0)); let args: Vec<(Ty, V)> = f.params.iter().zip(at).map(|(p, o)| (p.0.clone(), load(&p.0, given as u64 + o))).collect(); let sp = me.sp;
    match me.within(i as usize, args) { Ok(v) => { me.sp = sp; if ret != Ty::Void { store(&ret, &v, out as u64); } me.went = went; me.deep -= 1; me.leave(); } Err(e) => { eprintln!("{e}"); std::process::exit(1) } }
}

unsafe fn load(t: &Ty, p: u64) -> V { match t.parts() { Some(n) => Val::A(Rc::new((0..n).map(|i| load(&t.part(i), p + t.offset(i))).collect())), None => Val::S(match t { Ty::Int(b) if *b <= 8 => *(p as *const u8) as u128 & mask(*b), Ty::Int(b) if *b <= 16 => (p as *const u16).read_unaligned() as u128, Ty::Int(b) if *b <= 32 => (p as *const u32).read_unaligned() as u128 & mask(*b), Ty::F32 => (p as *const u32).read_unaligned() as u128, Ty::Ptr | Ty::F64 => (p as *const u64).read_unaligned() as u128, Ty::Int(b) if *b <= 64 => (p as *const u64).read_unaligned() as u128 & mask(*b), _ => { let mut b = [0u8; 16]; let n = ((t.bits() + 7) / 8) as usize; std::ptr::copy_nonoverlapping(p as *const u8, b.as_mut_ptr(), n); u128::from_le_bytes(b) } }) } }
unsafe fn store(t: &Ty, v: &V, p: u64) { match t.parts() { Some(n) => for i in 0..n { store(&t.part(i), v.part(i), p + t.offset(i)); }, None => { let v = v.s(); match (t.bits() + 7) / 8 { 1 => *(p as *mut u8) = v as u8, 2 => (p as *mut u16).write_unaligned(v as u16), 4 => (p as *mut u32).write_unaligned(v as u32), 8 => (p as *mut u64).write_unaligned(v as u64), n => std::ptr::copy_nonoverlapping(v.to_le_bytes().as_ptr(), p as *mut u8, n as usize) } } } }

/// Where a value came from. Marks travel with values while a program is watched: through registers, memory, calls and calculations.
#[derive(Clone, Debug)]
pub enum From {
    /// Read from memory: `off` bytes behind the value with the mark `base`. `was` is the mark it had when it was written there.
    Read { base: u32, off: i64, was: u32, value: u64, step: u64, depth: u32, by: Place },
    /// Handed out by the system, or room on the stack.
    New { value: u64, step: u64 }, Many(Vec<u32>),
    /// The same thing without, or with, what is kept in its spare bits.
    Same { of: u32, value: u64 },
}
/// A step of a program: function, block, line.
pub type Place = (u32, u32, u32);
/// What a program did, for finding out how it works (find.rs).
#[derive(Default)]
pub struct Trace {
    pub from: Vec<From>, pub mem: HashMap<u64, (u64, u32)>,
    /// Where one of many ways was chosen, and how often which one was.
    pub forks: HashMap<(u32, u32), HashMap<u32, u64>>,
    /// The steps that read the next instruction of a program, and every time one did: when, how deep, the mark of its address, how far behind it.
    pub fetch: std::collections::HashSet<Place>, pub fetched: Vec<(u64, u32, u32, i64)>, pub entered: Vec<(u64, u32, u32)>,
    /// Every file the program opened: when, which, and what each function that was running then had been given.
    pub opened: Vec<(u64, String, Vec<(u32, Vec<u64>)>)>,
    /// For each of these, who of them was given its name: which function, as which argument, and how.
    pub told: Vec<Vec<(usize, usize, Told)>>,
    /// Calls through a pointer that were made, and for some of them: which function it was, where in memory the pointer was read first, and what the function was given.
    pub through: HashMap<Place, Vec<(u32, u64, Vec<u64>)>>,
    /// The memory the system handed out that was not given back yet, and who asked for the big pieces: how much, and what each function that was running then had been given.
    pub pieces: std::collections::BTreeMap<u64, u64>, /** When each of them was. */ pub born: HashMap<u64, u64>, pub asked: Vec<(u64, Vec<(u32, Vec<u64>)>)>,
    /// Set to true to have `stack` filled in: what is running now, and what each was given.
    pub ask: std::cell::Cell<bool>, pub stack: Vec<(u32, Vec<u64>)>,
}
impl Trace {
    fn put(&mut self, f: From) -> u32 { if self.from.is_empty() { self.from.push(From::New { value: 0, step: 0 }); } self.from.push(f); self.from.len() as u32 - 1 }
    pub fn value(&self, n: u32) -> u64 { match self.from.get(n as usize) { Some(From::Read { value, .. } | From::New { value, .. } | From::Same { value, .. }) => *value, _ => 0 } }
    fn mem_copy(&mut self, from: u64, to: u64, n: u64) { let l: Vec<_> = (0..n / 8).map(|i| self.mem.get(&(from + i * 8)).copied()).collect(); for (i, x) in l.into_iter().enumerate() { let a = to + i as u64 * 8; match x { Some(x) => { self.mem.insert(a, x); } None => { self.mem.remove(&a); } } } }
    fn wrote(&mut self, t: &Ty, p: u64, v: &V, m: u32) { match t.parts() { Some(n) => { let l = if let Some(From::Many(l)) = self.from.get(m as usize) { l.clone() } else { vec![] }; for i in 0..n.min(64) { self.wrote(&t.part(i), p + t.offset(i), v.part(i), l.get(i).copied().unwrap_or(0)); } } None => { if t.size() == 8 && m != 0 { self.mem.insert(p, (v.s() as u64, m)); } else { self.mem.remove(&(p & !7)); } } } }
    fn read(&mut self, t: &Ty, p: u64, v: &V, base: u32, step: u64, depth: u32, by: Place) -> u32 { match t.parts() { Some(n) => { let l = (0..n.min(64)).map(|i| self.read(&t.part(i), p + t.offset(i), v.part(i), base, step, depth, by)).collect(); self.put(From::Many(l)) } None => { if t.size() != 8 { return 0; } let value = v.s() as u64; let was = match self.mem.get(&p) { Some((x, m)) if *x == value => *m, _ => 0 }; let off = p.wrapping_sub(self.value(base)) as i64; self.put(From::Read { base, off, was, value, step, depth, by }) } } }
}
/// How something says a text: it is where the text is, it points to where that is, or the text is inside of it, that far from its start.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Told { Text, To, Inside(i64) }
/// Reads memory that may not be there.
pub fn peek(p: u64) -> Option<u64> { extern "C" { fn process_vm_readv(pid: i32, l: *const u64, n: u64, r: *const u64, m: u64, f: u64) -> isize; fn getpid() -> i32; } let mut v = [0u64]; let l = [v.as_mut_ptr() as u64, 8, p, 8]; (unsafe { process_vm_readv(getpid(), l.as_ptr(), 1, l[2..].as_ptr(), 1, 0) } == 8).then_some(v[0]) }
pub fn told(p: u64, text: &str) -> Option<Told> {
    let says = |p: u64| { let mut s = vec![]; 'a: for i in 0.. { let Some(w) = peek(p + i * 8) else { return false }; for b in w.to_le_bytes() { if b == 0 { break 'a; } s.push(b); } if s.len() > text.len() { return false; } } s == text.as_bytes() };
    if p < 4096 || peek(p).is_none() { return None; } if says(p) { return Some(Told::Text); } if peek(p).filter(|q| *q > 4096).is_some_and(says) { return Some(Told::To); } (1..10).map(|k| k * 8).find(|k| says(p + k)).map(|k| Told::Inside(k as i64))
}
/// What is running now, from the outside in, and what each was given.
fn running(l: &[Frame], m: &Module) -> Vec<(u32, Vec<u64>)> { l.iter().map(|f| (f.fun as u32, m.funs[f.fun].params.iter().map(|p| match &f.regs[p.1 as usize] { Val::S(v) => *v as u64, _ => 0 }).collect())).collect() }
struct Frame { born: u64, marks: Vec<u32>, fun: usize, block: usize, line: usize, regs: Vec<V>, sp: u64, more: Vec<(Ty, V)>, to: Option<u32> }
/// Called each time the program chooses its next instruction at the place that is watched: which call of the function it is, and what is in its registers. What memory was used since the last time is listed.
pub struct Watch { pub at: (usize, usize), pub used: Vec<(u64, u32, bool)>, pub tell: Box<dyn FnMut(u64, usize, &[V], &mut Vec<(u64, u32, bool)>)> }
pub struct Machine { pub m: Module, /** The functions of the program that the system may call, by where it calls them. */ held: crate::Map<u64, usize>, back: crate::Map<usize, u64>, out: Vec<extern "C" fn(u64, *const u8, *mut u8)>, outside: HashMap<String, u64>, /** How the program ends itself, how many times the system has called back and not heard yet, and what it ended with. */ enders: Vec<u64>, deep: u32, over: Option<u64>, /** Which way the processor went, if it was asked. */ went: Option<u32>, /** What each other thread was in the middle of. */ parked: HashMap<u64, Mine>, last: u64, masks: bool, pub watch: Option<Watch>, spare: Vec<Vec<Vec<V>>>, pub trace: Option<Box<Trace>>, /** Looks at the program after each of its instructions, and says what to write into its memory. */ pub each: Option<Box<dyn FnMut(&Trace) -> Vec<(u64, u64)>>>, realloc: u64, pool: Vec<V>, code: u64, own: Vec<String>, frames: Vec<Frame>, sp: u64, jumps: Vec<(usize, usize, usize, Option<u32>)>, pub steps: u64, blocks: HashMap<(String, String), u64>, targets: Vec<(usize, usize)>, home: Vec<u64>, openers: Vec<(u64, usize)>, /** `malloc`, `calloc`, `realloc`, `free`. */ rooms: [u64; 4] }
/// How a program opens a file, and which argument says which one. This belongs to the system, not to a language.
pub const OPENERS: &[(&str, usize)] = &[("fopen", 0), ("fopen64", 0), ("open", 0), ("open64", 0), ("openat", 1), ("openat64", 1), ("freopen", 0), ("freopen64", 0)];
const FN: u64 = 16;
pub type R<X> = Result<X, String>;
impl Machine {
    pub fn new(mut m: Module) -> R<Machine> {
        unsafe {
            let bridge = crate::bridge::build(&mut m, back as *const () as u64)?;
            let mut own: Vec<String> = m.outside.keys().filter(|n| n.starts_with("llvm.") || n.contains("setjmp") || n.contains("longjmp")).cloned().collect();
            for f in &mut m.funs { for b in &mut f.blocks { for l in &mut b.lines { if let I::Call(_, Op::K(k), _) = &l.i { if let K::Sym(s) = &**k { if s.starts_with("asm:") && !own.contains(s) { own.push(s.clone()); } } } } } }
            let mut targets = vec![]; let mut blocks = HashMap::new(); let code = zone(1 << 26, 0); let mut next = code + (m.funs.len() + own.len()) as u64 * FN;
            for (i, f) in m.funs.iter().enumerate() { for (k, b) in f.blocks.iter().enumerate() { blocks.insert((f.name.clone(), b.name.clone()), next); targets.push((i, k)); next += 1; } } assert!(next < code + (1 << 26));
            let home: Vec<u64> = m.globals.iter().map(|g| if g.init.is_some() { let a = g.align.max(16) as usize; std::alloc::alloc_zeroed(std::alloc::Layout::from_size_align(g.ty.size().max(1) as usize, a).unwrap()) as u64 } else { bridge.outside.get(&g.name).copied().unwrap_or(0) }).collect();
            let size = 1usize << 28; let sp = zone(size, 3) + size as u64;
            let realloc = dlsym(std::ptr::null_mut(), b"realloc\0".as_ptr()) as u64; let mut me = Machine { watch: None, held: bridge.back.iter().map(|x| (x.1, x.0)).collect(), back: bridge.back.into_iter().collect(), out: bridge.out, enders: ["exit", "_exit", "_Exit"].iter().filter_map(|n| bridge.outside.get(*n).copied()).filter(|a| *a != 0).collect(), deep: 0, over: None, went: None, parked: HashMap::new(), last: me(), masks: false, outside: bridge.outside, spare: vec![vec![]; m.funs.len()], m: Module::default(), trace: None, each: None, realloc, pool: vec![], code, own, frames: vec![], sp, jumps: vec![], steps: 0, blocks, targets, home, rooms: [&b"malloc\0"[..], b"calloc\0", b"realloc\0", b"free\0"].map(|n| dlsym(std::ptr::null_mut(), n.as_ptr()) as u64), openers: OPENERS.iter().map(|(n, k)| (dlsym(std::ptr::null_mut(), std::ffi::CString::new(*n).unwrap().as_ptr() as _) as u64, *k)).filter(|x| x.0 != 0).collect() }; std::mem::swap(&mut me.m, &mut m);
            for i in 0..me.m.globals.len() { if let Some(k) = me.m.globals[i].init.clone() { let t = me.m.globals[i].ty.clone(); let v = me.k(&t, &k)?; store(&t, &v, me.home[i]); } }
            let mut funs = std::mem::take(&mut me.m.funs); me.m.funs = vec![]; let names: HashMap<String, usize> = me.m.of.clone(); let _ = names;
            let mut bad = None; for f in &mut funs { for b in &mut f.blocks { let mut fix = |t: &Ty, o: &mut Op| if let Op::K(k) = o { match me.k(t, k) { Ok(v) => { me.pool.push(v); *o = Op::C(me.pool.len() as u32 - 1); } Err(e) => bad = Some(e) } }; for (_, t, l) in &mut b.phis { for (o, _) in l { fix(t, o); } } for l in &mut b.lines { l.i.each(&mut fix); } if let Some(e) = &mut b.end { e.each(&mut fix); } } }
            me.masks = ["signal", "sigaction", "bsd_signal", "sysv_signal", "__sysv_signal"].iter().any(|n| me.m.outside.contains_key(*n)); me.m.funs = funs; if let Some(e) = bad { return Err(e); } Ok(me)
        }
    }
    fn addr(&self, n: &str) -> R<u64> {
        if let Some(i) = self.m.of.get(n) { return Ok(self.back.get(i).copied().unwrap_or(self.code + *i as u64 * FN)); } if let Some(i) = self.m.gof.get(n) { return Ok(self.home[*i]); } if let Some((_, k)) = self.m.alias.iter().find(|a| a.0 == n) { return Ok(self.k(&Ty::Ptr, k)?.s() as u64); }
        if let Some(i) = self.own.iter().position(|x| x == n) { return Ok(self.code + (self.funs() + i) as u64 * FN); } Ok(self.outside.get(n).copied().unwrap_or(0)) // 0 if there is none: calling it is an error, naming it is not
    }
    fn funs(&self) -> usize { self.m.of.len() }
    /// Which function of the program is at this address.
    #[inline] fn which(&self, f: u64) -> Option<usize> { let k = f.wrapping_sub(self.code) / FN; if f >= self.code && k < self.funs() as u64 { Some(k as usize) } else { self.held.get(&f).copied() } }
    fn k(&self, t: &Ty, k: &K) -> R<V> {
        Ok(match k { K::Wide(s) => return Err(format!("no rule for a number as long as {s}")), K::Calc(s, _) => return Err(format!("no rule for the constant {s}")),
            K::Int(v) => Val::S(*v & mask(t.bits())), K::Zero | K::Undef => rules::zero(&mut Real, t), K::Sym(n) => Val::S(self.addr(n)? as u128), K::Bytes(b) => Val::A(Rc::new(b.iter().map(|x| Val::S(*x as u128)).collect())), K::Many(l) => Val::A(Rc::new(l.iter().map(|(t, k)| self.k(t, k)).collect::<R<Vec<_>>>()?)),
            K::Cast(o, u, k, to) => Val::S(Real.cast(*o, u, &self.k(u, k)?.s(), to)), K::Bin(o, u, p) => Val::S(Real.bin(*o, u, &self.k(u, &p.0)?.s(), &self.k(u, &p.1)?.s())), K::Block(f, b) => Val::S(self.blocks[&(f.clone(), b.clone())] as u128),
            K::Gep(u, l) => { let mut a = self.k(&l[0].0, &l[0].1)?.s() as i128; let mut cur = None::<Ty>; for (it, k) in &l[1..] { let v = sx(self.k(it, k)?.s(), it.bits()); match cur { None => { a += v * u.size() as i128; cur = Some(u.clone()); } Some(c) => { a += if let Ty::Struct(..) = c { c.offset(v as usize) as i128 } else { v * c.part(0).size() as i128 }; cur = Some(c.part(if let Ty::Struct(..) = c { v as usize } else { 0 })); } } } Val::S(a as u64 as u128) }
        })
    }
    #[inline] fn get(&self, o: &Op) -> V { match o { Op::R(r) => self.frames.last().unwrap().regs[*r as usize].clone(), Op::C(c) => self.pool[*c as usize].clone(), Op::K(_) => unreachable!() } }
    #[inline] fn mark(&self, o: &Op) -> u32 { match o { Op::R(r) => self.frames.last().unwrap().marks.get(*r as usize).copied().unwrap_or(0), _ => 0 } }
    #[inline] fn note(&mut self, to: Option<u32>, m: u32) { if let Some(r) = to { if let Some(x) = self.frames.last_mut().unwrap().marks.get_mut(r as usize) { *x = m; } } }
    /// The mark of what a calculation gives: moving a pointer, or hiding something in its spare bits, does not change where it came from.
    fn marked(&mut self, i: &I) -> u32 { match i { I::At(b, ..) => self.mark(b), I::Cast(_, _, a, _) | I::Copy(_, a) => self.mark(a), I::Bin(_, _, a, b) => { let m = self.mark(a); if m != 0 { m } else { self.mark(b) } } I::Pick(_, c, a, b, false) => if self.get(c).s() & 1 == 1 { self.mark(a) } else { self.mark(b) },
        I::Take(_, a, l) => { let mut m = self.mark(a); let tr = self.trace.as_ref().unwrap(); for i in l { m = match tr.from.get(m as usize) { Some(From::Many(l)) => l.get(*i).copied().unwrap_or(0), _ => 0 }; } m }
        I::Put(_, a, _, b, l) if l.len() == 1 => { let (m, n) = (self.mark(a), self.mark(b)); let tr = self.trace.as_mut().unwrap(); let mut v = match tr.from.get(m as usize) { Some(From::Many(l)) => l.clone(), _ => vec![] }; if v.len() <= l[0] { v.resize(l[0] + 1, 0); } v[l[0]] = n; tr.put(From::Many(v)) } _ => 0 } }
    fn set(&mut self, to: Option<u32>, v: V) { if let Some(r) = to { self.frames.last_mut().unwrap().regs[r as usize] = v; } }
    fn go(&mut self, b: u32) { let m: *const Module = &self.m; if unsafe { (&(*m).funs)[self.frames.last().unwrap().fun].blocks[b as usize].phis.is_empty() } { let fr = self.frames.last_mut().unwrap(); fr.block = b as usize; fr.line = 0; return; } let fr = self.frames.last().unwrap(); let (f, from) = (&self.m.funs[fr.fun], fr.block as u32); let l: Vec<(u32, V)> = f.blocks[b as usize].phis.iter().map(|(r, _, l)| (*r, self.get(&l.iter().find(|x| x.1 == from).unwrap().0))).collect(); let ms: Vec<(u32, u32)> = if self.trace.is_some() { f.blocks[b as usize].phis.iter().map(|(r, _, l)| (*r, self.mark(&l.iter().find(|x| x.1 == from).unwrap().0))).collect() } else { vec![] }; let fr = self.frames.last_mut().unwrap(); for (r, m) in ms { fr.marks[r as usize] = m; } for (r, v) in l { fr.regs[r as usize] = v; } fr.block = b as usize; fr.line = 0; }
    fn room(&mut self, n: u64, a: u64) -> u64 { self.sp = (self.sp - n) & !(a.max(16) - 1); self.sp }
    fn enter(&mut self, i: usize, args: Vec<(Ty, V)>, given: &[u32], to: Option<u32>) -> R<()> {
        let m: *const Module = &self.m; let f = unsafe { &(&(*m).funs)[i] }; let sp = self.sp; let mut regs = self.spare[i].pop().unwrap_or_else(|| vec![Val::S(0); f.regs as usize]); let n = f.params.len(); /* what is left in used registers is never read: every value is given before it is used */ if self.frames.len() > 150_000 { return Err("too deep".into()); }
        let mut more = vec![]; for (k, (t, v)) in args.into_iter().enumerate() { if k < n { let v = if let Some(t) = &f.params[k].2 { let p = self.room(t.size(), t.align()); unsafe { std::ptr::copy_nonoverlapping(v.s() as u64 as *const u8, p as *mut u8, t.size() as usize); } Val::S(p as u128) } else { v }; regs[f.params[k].1 as usize] = v; } else { more.push((t, v)); } }
        let mut marks = vec![]; if self.trace.is_some() { marks = vec![0; regs.len()]; for (k, p) in f.params.iter().enumerate() { marks[p.1 as usize] = if p.2.is_some() { 0 } else { given.get(k).copied().unwrap_or(0) }; } let at = (self.steps, self.frames.len() as u32, i as u32); self.trace.as_mut().unwrap().entered.push(at); }
        self.frames.push(Frame { born: self.steps, marks, fun: i, block: 0, line: 0, regs, sp, more, to }); Ok(())
    }
    pub fn own(&self) -> Vec<(u64, u64)> { self.m.globals.iter().zip(&self.home).map(|(g, h)| (*h, g.ty.size())).collect() }
    /// Whether this is inside the data the program came with.
    pub fn fixed(&self, a: u64) -> bool { self.m.globals.iter().zip(&self.home).any(|(g, h)| a >= *h && a < h + g.ty.size()) }
    pub fn main(&mut self, args: &[&str]) -> R<u64> { let args: Vec<std::ffi::CString> = args.iter().map(|s| std::ffi::CString::new(*s).unwrap()).collect(); let n = args.len() as u64; let mut p: Vec<u64> = args.into_iter().map(|s| s.into_raw() as u64).collect(); p.push(0); self.call("main", vec![n, Box::leak(p.into_boxed_slice()).as_ptr() as u64]) }
    /// Starts a function and stays with it until it is done.
    pub fn call(&mut self, name: &str, args: Vec<u64>) -> R<u64> {
        let i = *self.m.of.get(name).ok_or(format!("no function {name}"))?; let a = self.m.funs[i].params.iter().map(|p| p.0.clone()).zip(args.into_iter().map(|a| Val::S(a as u128))).collect(); unsafe { ME = self; } self.last = me(); self.come(); self.deep = 0; let r = self.within(i, a).map(|v| v.s() as u64); self.leave(); match self.over.take() { Some(c) => Ok(c), _ => r }
    }
    fn within(&mut self, i: usize, a: Vec<(Ty, V)>) -> R<V> {
        let base = self.frames.len(); self.enter(i, a, &[], None)?; let mut last = Val::S(0);
        while self.frames.len() > base { if let Some(v) = self.step(base).map_err(|e| format!("{e}\n  in {}", self.whereabouts()))? { last = v; } } Ok(last)
    }
    pub fn whereabouts(&self) -> String { self.frames.iter().rev().take(12).map(|f| format!("{}:{}", self.m.funs[f.fun].name, self.m.funs[f.fun].blocks[f.block].name)).collect::<Vec<_>>().join(" < ") }
    fn step(&mut self, base: usize) -> R<Option<V>> {
        let fr = self.frames.last_mut().unwrap(); let (fi, bi, li) = (fr.fun, fr.block, fr.line); self.steps += 1; if self.steps & 0xfffff == 0 { self.leave(); std::thread::yield_now(); self.come(); return Ok(None); } let fr = self.frames.last_mut().unwrap(); fr.line += 1; let m: *const Module = &self.m; let b = unsafe { &(&(*m).funs)[fi].blocks[bi] }; // the program itself never changes while it runs
        if li < b.lines.len() {
            let l = &b.lines[li]; match &l.i {
                I::Load(t, a) => { let p = self.get(a).s() as u64; if p < 4096 { return Err(format!("reads at {p}")); } if let Some(w) = &mut self.watch { w.used.push((p, t.bytes() as u32, false)); } let v = unsafe { load(t, p) }; if self.trace.is_some() { let (b, d, s) = (self.mark(a), self.frames.len() as u32, self.steps); let at = (fi as u32, bi as u32, li as u32); let tr = self.trace.as_mut().unwrap(); if tr.fetch.contains(&at) { let off = p.wrapping_sub(tr.value(b)) as i64; tr.fetched.push((s, d, b, off)); if let Some(e) = &mut self.each { for (a, v) in e(tr) { unsafe { *(a as *mut u64) = v; } } if tr.ask.take() { tr.stack = running(&self.frames, &self.m); } } } let m = tr.read(t, p, &v, b, s, d, at); self.note(l.to, m); } self.set(l.to, v); }
                I::Store(t, v, a) => { let p = self.get(a).s() as u64; if p < 4096 { return Err(format!("writes at {p}")); } if let Some(w) = &mut self.watch { w.used.push((p, t.bytes() as u32, true)); } let m = if self.trace.is_some() { self.mark(v) } else { 0 }; let v = self.get(v); if let Some(tr) = &mut self.trace { tr.wrote(t, p, &v, m); } unsafe { store(t, &v, p) }; }
                I::Room(n, a, _, c) => { let c = self.get(c).s() as u64; let p = self.room(n * c, *a); self.fresh(l.to, p); self.set(l.to, Val::S(p as u128)); }
                I::Call(t, f, args) => { if let (Some(tr), Op::R(_)) = (&mut self.trace, f) { tr.through.entry((fi as u32, bi as u32, li as u32)).or_default(); } let through = if self.trace.is_some() && matches!(f, Op::R(_)) { Some(self.mark(f)) } else { None }; let f = self.get(f).s() as u64; let a: Vec<(Ty, V, Option<Ty>)> = args.iter().map(|(t, o, b)| (t.clone(), self.get(o), b.clone())).collect(); if let Some(mut n) = through { let g = self.which(f).map_or(u32::MAX, |g| g as u32); let tr = self.trace.as_mut().unwrap(); if tr.through[&(fi as u32, bi as u32, li as u32)].len() < 200 { let mut from = 0; loop { match tr.from.get(n as usize) { Some(From::Read { base, off, was, .. }) => { from = tr.value(*base).wrapping_add(*off as u64); n = *was; } Some(From::Same { of, .. }) => n = *of, _ => break } } tr.through.get_mut(&(fi as u32, bi as u32, li as u32)).unwrap().push((g, from, a.iter().map(|x| if let Val::S(v) = &x.1 { *v as u64 } else { 0 }).collect())); } } let ms: Vec<u32> = if self.trace.is_some() { args.iter().map(|x| self.mark(&x.1)).collect() } else { vec![] }; return self.invoke(t, f, a, &ms, l.to, l.row); }
                I::Rmw(o, t, a, v) => { let p = self.get(a).s() as u64; let old = unsafe { load(t, p) }; let (x, y) = (old.s(), self.get(v).s()); let n = match (o.as_str(), bin(o)) { ("xchg", _) => y, ("nand", _) => !(x & y) & mask(t.bits()), ("max", _) => if sx(x, t.bits()) > sx(y, t.bits()) { x } else { y }, ("min", _) => if sx(x, t.bits()) < sx(y, t.bits()) { x } else { y }, ("umax", _) => x.max(y), ("umin", _) => x.min(y), (_, Some(b)) => Real.bin(b, t, &x, &y), _ => return Err(format!("no rule for atomicrmw {o}")) }; unsafe { store(t, &Val::S(n), p) }; self.set(l.to, old); }
                I::Swap(t, a, c, v) => { let p = self.get(a).s() as u64; let old = unsafe { load(t, p) }; let same = old.s() == self.get(c).s(); if same { let v = self.get(v); unsafe { store(t, &v, p) }; } self.set(l.to, Val::A(Rc::new(vec![old, Val::S(same as u128)]))); }
                I::Nothing => {} I::Unknown(s, _) | I::Calc(s, _) => return Err(format!("no rule for {s}")),
                i => { let v = { let me: &Machine = self; rules::pure(&mut Real, i, &|o| me.get(o)) }.unwrap(); if self.trace.is_some() { let mut m = self.marked(i); if m != 0 && matches!(i, I::Bin(Bin::And | Bin::Or | Bin::Xor | Bin::Shl | Bin::LShr | Bin::AShr, ..)) { m = self.trace.as_mut().unwrap().put(From::Same { of: m, value: v.s() as u64 }); } self.note(l.to, m); } self.set(l.to, v); }
            }
            return Ok(None);
        }
        if self.watch.as_ref().is_some_and(|w| w.at == (fi, bi)) { let mut w = self.watch.take().unwrap(); let fr = self.frames.last().unwrap(); (w.tell)(fr.born, self.frames.len(), &fr.regs, &mut w.used); w.used.clear(); self.watch = Some(w); }
        match b.end.as_ref().ok_or("a block without an end")? {
            End::Go(b) | End::Try(b, _) => self.go(*b), End::If(c, x, y) => { let c = self.get(c).s() & 1 == 1; self.go(if c { *x } else { *y }); } End::Switch(_, v, d, l) => { let v = self.get(v).s(); let b = l.iter().find(|x| x.0 == v).map(|x| x.1).unwrap_or(*d); if l.len() > 20 { self.fork(fi, bi, b); } self.go(b); }
            End::Jump(v, _) => { let a = self.get(v).s() as u64; let first = self.code + (self.funs() + self.own.len()) as u64 * FN; let (_, b) = self.targets[(a - first) as usize]; self.fork(fi, bi, b as u32); self.go(b as u32); }
            End::Ret(v) => { let m = match v { Some((_, o)) if self.trace.is_some() => self.mark(o), _ => 0 }; let v = v.as_ref().map(|(_, v)| self.get(v)); let mut f = self.frames.pop().unwrap(); self.sp = f.sp; self.spare[f.fun].push(std::mem::take(&mut f.regs)); let v = v.unwrap_or(Val::S(0)); if self.frames.len() > base { self.note(f.to, m); self.set(f.to, v); return Ok(None); } return Ok(Some(v)); }
            End::Never => return Err("reached what can never be reached".into()), End::Any(l) => { let to = *l.get(self.went.take().ok_or("no rule for words for the processor")? as usize).ok_or("a way that is not there")?; self.go(to); }
        } Ok(None)
    }
    fn fresh(&mut self, to: Option<u32>, value: u64) { let step = self.steps; if let Some(tr) = &mut self.trace { let m = tr.put(From::New { value, step }); self.note(to, m); } }
    fn fork(&mut self, f: usize, b: usize, to: u32) { if let Some(tr) = &mut self.trace { *tr.forks.entry((f as u32, b as u32)).or_default().entry(to).or_default() += 1; } }
    fn invoke(&mut self, t: &Ty, f: u64, a: Vec<(Ty, V, Option<Ty>)>, marks: &[u32], to: Option<u32>, way: u32) -> R<Option<V>> {
        if let Some(k) = self.which(f) { self.enter(k, a.into_iter().map(|(t, v, _)| (t, v)).collect(), marks, to)?; return Ok(None); }
        let k = f.wrapping_sub(self.code) / FN; let n = self.funs() as u64; if f >= self.code && k < n + self.own.len() as u64 && !self.own[(k - n) as usize].starts_with("asm:") { let name = self.own[(k - n) as usize].clone(); let s = |i: usize| a[i].1.s() as u64; let is = |x: &str| name.strip_prefix("llvm.").is_some_and(|r| r == x || r.starts_with(x) && r.as_bytes()[x.len()] == b'.');
            unsafe {
                if is("memcpy") || is("memmove") { std::ptr::copy(s(1) as *const u8, s(0) as *mut u8, s(2) as usize); if let Some(tr) = &mut self.trace { tr.mem_copy(s(1), s(0), s(2)); } return Ok(None); } if is("memset") { std::ptr::write_bytes(s(0) as *mut u8, s(1) as u8, s(2) as usize); return Ok(None); }
                if name.contains("longjmp") { let tok = *(s(0) as *const u64) as usize; let v = (s(1) as u32).max(1); let (depth, b, l, r) = *self.jumps.get(tok).ok_or("jumps to where nothing was marked")?; if depth > self.frames.len() { return Err("jumps to a call that is over".into()); } while self.frames.len() > depth { let mut f = self.frames.pop().unwrap(); self.sp = f.sp; self.spare[f.fun].push(std::mem::take(&mut f.regs)); } let fr = self.frames.last_mut().unwrap(); fr.block = b; fr.line = l; self.set(r, Val::S(v as u128)); return Ok(None); }
                if name.contains("setjmp") { let fr = self.frames.last().unwrap(); let j = (self.frames.len(), fr.block, fr.line, to); let i = self.jumps.iter().position(|x| x.0 >= self.frames.len()).unwrap_or(self.jumps.len()); self.jumps.truncate(i.max(self.jumps.iter().rposition(|x| x.0 < self.frames.len()).map_or(0, |x| x + 1))); self.jumps.push(j); *(s(0) as *mut u64) = self.jumps.len() as u64 - 1; self.set(to, Val::S(0)); return Ok(None); }
                if is("va_start") { let more = std::mem::take(&mut self.frames.last_mut().unwrap().more); let mut n = 0u64; let mut at = vec![]; for (t, _) in &more { if *t == Ty::X80 { n = (n + 15) & !15; } at.push(n); n += if t.bits() > 64 { 16 } else { 8 }; } let p = self.room(n + 16, 16); for ((t, v), o) in more.iter().zip(at) { store(t, v, p + o); } self.frames.last_mut().unwrap().more = more; let l = s(0); *(l as *mut u32) = 48; *((l + 4) as *mut u32) = 176; *((l + 8) as *mut u64) = p; *((l + 16) as *mut u64) = 0; return Ok(None); }
                if is("va_copy") { std::ptr::copy_nonoverlapping(s(1) as *const u8, s(0) as *mut u8, 24); return Ok(None); } if is("va_end") || is("prefetch") || is("stackrestore") || is("dbg") { return Ok(None); } if is("frameaddress") { let p = self.sp; self.set(to, Val::S(p as u128)); return Ok(None); } if is("returnaddress") { self.set(to, Val::S(0)); return Ok(None); } if is("stacksave") { let p = self.sp; self.set(to, Val::S(p as u128)); return Ok(None); } if is("trap") { return Err("gives up".into()); }
            }
            let ts: Vec<Ty> = a.iter().map(|x| x.0.clone()).collect(); let vs: Vec<V> = a.iter().map(|x| x.1.clone()).collect(); let v = rules::named(&mut Real, &name, t, &ts, &vs).ok_or(format!("no rule for {name}"))?; self.set(to, v); return Ok(None);
        }
        if f < 4096 { return Err(format!("calls {f}")); }
        let room = if self.trace.is_some() { self.rooms.iter().position(|r| *r == f) } else { None }; let want = room.map_or(0, |k| match k { 0 => a[0].1.s(), 1 => a[0].1.s() * a[1].1.s(), 2 => a[1].1.s(), _ => 0 } as u64);
        if room.is_some() && want >= 1024 && self.trace.as_ref().unwrap().asked.len() < 4000 { let l = running(&self.frames, &self.m); self.trace.as_mut().unwrap().asked.push((want, l)); } let was = if matches!(room, Some(2 | 3)) { let p = a[0].1.s() as u64; self.trace.as_mut().unwrap().pieces.remove(&p).unwrap_or(0) } else { 0 };
        if self.trace.is_some() { if let Some((_, k)) = self.openers.iter().find(|x| x.0 == f) { let p = a[*k].1.s() as u64; let path = unsafe { std::ffi::CStr::from_ptr(p as *const std::ffi::c_char) }.to_string_lossy().into_owned(); let l = running(&self.frames, &self.m); let s = self.steps; let by = l.iter().enumerate().flat_map(|(i, (_, a))| a.iter().enumerate().filter_map(|(k, p)| told(*p, &path).map(|t| (i, k, t))).collect::<Vec<_>>()).collect(); let tr = self.trace.as_mut().unwrap(); tr.told.push(by); tr.opened.push((s, path, l)); } }
        if self.deep == 0 && self.enders.contains(&f) { self.over = Some(a[0].1.s() as u32 as u64); return Err("the program ended itself".into()); }
        // Something of the system, or for the processor itself: the bridge knows how it wants to have what it is given.
        let Some(go) = (way as usize).checked_sub(1).and_then(|w| self.out.get(w)).copied() else { return Err(format!("no way to call {f:x}")) }; let (at, n) = crate::bridge::places(a.iter().map(|x| &x.0)); let (mut given, mut out) = (vec![0u128; n as usize / 16 + 1], vec![0u128; t.size() as usize / 16 + 3]);
        for ((t, v, _), o) in a.iter().zip(at) { unsafe { store(t, v, given.as_mut_ptr() as u64 + o); } } out[crate::bridge::after(t) as usize / 16] = u32::MAX as u128; self.leave(); go(f, given.as_ptr() as _, out.as_mut_ptr() as _); self.come(); let w = out[crate::bridge::after(t) as usize / 16] as u32; self.went = (w != u32::MAX).then_some(w);
        let v = if *t == Ty::Void { Val::S(0) } else { unsafe { load(t, out.as_ptr() as u64) } }; let got = if *t == Ty::Ptr { v.s() as u64 } else { 0 };
        if f == self.realloc && was != 0 && got != 0 && got != a[0].1.s() as u64 { self.trace.as_mut().unwrap().mem_copy(a[0].1.s() as u64, got, was.min(want)); } if want > 0 && got != 0 { let s = self.steps; let tr = self.trace.as_mut().unwrap(); tr.pieces.insert(got, want); tr.born.insert(got, s); } if *t == Ty::Ptr { self.fresh(to, got); }
        self.set(to, v); Ok(None)
    }
}
