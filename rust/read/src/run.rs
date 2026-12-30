//! Runs a program by the rules, with real numbers and in real memory. Whatever a program gets from its system is called for real.
//! It is slow and never meant for users: it shows that the rules are the right ones, by letting them run what already has tests.
use crate::ir::*;
use crate::rules::{self, Rules, Val};
use std::collections::HashMap;
use std::rc::Rc;

pub struct Real;
fn mask(n: u32) -> u128 { if n >= 128 { u128::MAX } else { (1 << n) - 1 } }
fn sx(v: u128, n: u32) -> i128 { if n == 0 { 0 } else { (v << (128 - n)) as i128 >> (128 - n) } }
fn f(v: u128, t: &Ty) -> f64 { match t { Ty::F32 => f32::from_bits(v as u32) as f64, Ty::F64 => f64::from_bits(v as u64), _ => panic!("no rule yet for calculating with {t:?}") } }
fn un(v: f64, t: &Ty) -> u128 { match t { Ty::F32 => (v as f32).to_bits() as u128, _ => v.to_bits() as u128 } }
extern "C" { fn fmod(a: f64, b: f64) -> f64; fn fmodf(a: f32, b: f32) -> f32; fn dlsym(h: *mut u8, n: *const u8) -> *mut u8; fn dlopen(n: *const u8, f: i32) -> *mut u8; fn mmap(a: *mut u8, n: usize, p: i32, f: i32, fd: i32, o: i64) -> *mut u8; }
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

#[cfg(all(target_arch = "x86_64", unix))]
std::arch::global_asm!(".globl midair_native", "midair_native:", "push rbp", "mov rbp, rsp", "push rbx", "push r12", "mov rbx, r9", "mov r11, rdi", "mov r10, rsi", "mov r12, rdx", // f, ints, floats, stack, count, out
    "mov rax, r8", "inc rax", "and rax, -2", "shl rax, 3", "sub rsp, rax", "xor eax, eax", "2:", "cmp rax, r8", "jge 3f", "mov rdx, [rcx + rax*8]", "mov [rsp + rax*8], rdx", "inc rax", "jmp 2b", "3:",
    "movsd xmm0, [r12]", "movsd xmm1, [r12+8]", "movsd xmm2, [r12+16]", "movsd xmm3, [r12+24]", "movsd xmm4, [r12+32]", "movsd xmm5, [r12+40]", "movsd xmm6, [r12+48]", "movsd xmm7, [r12+56]",
    "mov rdi, [r10]", "mov rsi, [r10+8]", "mov rdx, [r10+16]", "mov rcx, [r10+24]", "mov r8, [r10+32]", "mov r9, [r10+40]", "mov eax, 8", "call r11", "mov [rbx], rax", "mov [rbx+8], rdx", "movsd [rbx+16], xmm0", "movsd [rbx+24], xmm1", "lea rsp, [rbp-16]", "pop r12", "pop rbx", "pop rbp", "ret");
// The way back: the system calls one of the program's functions, such as the one that compares two entries for `qsort`.
#[cfg(all(target_arch = "x86_64", unix))]
std::arch::global_asm!(".globl midair_enter", "midair_enter:", "push rbp", "mov rbp, rsp", "sub rsp, 112", "mov [rsp], rdi", "mov [rsp+8], rsi", "mov [rsp+16], rdx", "mov [rsp+24], rcx", "mov [rsp+32], r8", "mov [rsp+40], r9", "movsd [rsp+48], xmm0", "movsd [rsp+56], xmm1", "movsd [rsp+64], xmm2", "movsd [rsp+72], xmm3", "mov rdi, r11", "mov rsi, rsp", "lea rdx, [rbp+16]", "call midair_back", "movq xmm0, rax", "leave", "ret");
#[cfg(all(target_arch = "x86_64", unix))]
extern "C" { fn midair_enter(); }
static mut ME: *mut Machine = std::ptr::null_mut();
#[no_mangle] unsafe extern "C" fn midair_back(i: u64, regs: *const u64, stack: *const u64) -> u64 {
    let me = &mut *ME; let (mut ni, mut nf, mut ns) = (0, 0, 0); let mut next = |fl: bool| if fl && nf < 4 { nf += 1; *regs.add(5 + nf) } else if !fl && ni < 6 { ni += 1; *regs.add(ni - 1) } else { ns += 1; *stack.add(ns - 1) };
    let args: Vec<(Ty, V)> = me.m.funs[i as usize].params.iter().map(|p| (p.0.clone(), Val::S(next(p.0.float()) as u128))).collect(); let sp = me.sp;
    match me.within(i as usize, args) { Ok(v) => { me.sp = sp; v.s() as u64 } Err(e) => { eprintln!("{e}"); std::process::exit(1) } }
}
#[cfg(all(target_arch = "x86_64", unix))]
extern "C" { fn midair_native(f: u64, ints: *const u64, floats: *const u64, stack: *const u64, n: usize, out: *mut u64); }
#[cfg(not(all(target_arch = "x86_64", unix)))]
unsafe fn midair_native(_: u64, _: *const u64, _: *const u64, _: *const u64, _: usize, _: *mut u64) { panic!("running a program by the rules works on x86-64 Linux only"); }

unsafe fn load(t: &Ty, p: u64) -> V { match t.parts() { Some(n) => Val::A(Rc::new((0..n).map(|i| load(&t.part(i), p + t.offset(i))).collect())), None => Val::S(match t { Ty::Int(b) if *b <= 8 => *(p as *const u8) as u128 & mask(*b), Ty::Int(b) if *b <= 16 => (p as *const u16).read_unaligned() as u128, Ty::Int(b) if *b <= 32 => (p as *const u32).read_unaligned() as u128 & mask(*b), Ty::F32 => (p as *const u32).read_unaligned() as u128, Ty::Ptr | Ty::F64 => (p as *const u64).read_unaligned() as u128, Ty::Int(b) if *b <= 64 => (p as *const u64).read_unaligned() as u128 & mask(*b), _ => { let mut b = [0u8; 16]; let n = ((t.bits() + 7) / 8) as usize; std::ptr::copy_nonoverlapping(p as *const u8, b.as_mut_ptr(), n); u128::from_le_bytes(b) } }) } }
unsafe fn store(t: &Ty, v: &V, p: u64) { match t.parts() { Some(n) => for i in 0..n { store(&t.part(i), v.part(i), p + t.offset(i)); }, None => { let v = v.s(); match (t.bits() + 7) / 8 { 1 => *(p as *mut u8) = v as u8, 2 => (p as *mut u16).write_unaligned(v as u16), 4 => (p as *mut u32).write_unaligned(v as u32), 8 => (p as *mut u64).write_unaligned(v as u64), n => std::ptr::copy_nonoverlapping(v.to_le_bytes().as_ptr(), p as *mut u8, n as usize) } } } }

struct Frame { fun: usize, block: usize, line: usize, regs: Vec<V>, sp: u64, more: Vec<(Ty, V)>, to: Option<u32> }
pub struct Machine { m: Module, pool: Vec<V>, code: u64, own: Vec<String>, frames: Vec<Frame>, sp: u64, jumps: Vec<(usize, usize, usize, Option<u32>)>, pub steps: u64, blocks: HashMap<(String, String), u64>, targets: Vec<(usize, usize)>, home: Vec<u64> }
const FN: u64 = 16;
pub type R<X> = Result<X, String>;
impl Machine {
    pub fn new(mut m: Module) -> R<Machine> {
        unsafe {
            let zone = |n: usize, p| mmap(std::ptr::null_mut(), n, p, 0x4022, -1, 0) as u64; // private, without reserving
            for l in ["libm.so.6", "libreadline.so.8", "libdl.so.2"] { let c = std::ffi::CString::new(l).unwrap(); dlopen(c.as_ptr() as _, 0x101); }
            let own: Vec<String> = m.outside.keys().filter(|n| n.starts_with("llvm.") || n.contains("setjmp") || n.contains("longjmp")).cloned().collect();
            let mut targets = vec![]; let mut blocks = HashMap::new(); let code = zone(1 << 26, 7); let mut next = code + (m.funs.len() + own.len()) as u64 * FN;
            for (i, f) in m.funs.iter().enumerate() { for (k, b) in f.blocks.iter().enumerate() { blocks.insert((f.name.clone(), b.name.clone()), next); targets.push((i, k)); next += 1; } } assert!(next < code + (1 << 26));
            let home: Vec<u64> = m.globals.iter().map(|g| if g.init.is_some() { let a = g.align.max(16) as usize; std::alloc::alloc_zeroed(std::alloc::Layout::from_size_align(g.ty.size().max(1) as usize, a).unwrap()) as u64 } else { let c = std::ffi::CString::new(g.name.as_str()).unwrap(); dlsym(std::ptr::null_mut(), c.as_ptr() as _) as u64 }).collect();
            #[cfg(all(target_arch = "x86_64", unix))] for i in 0..m.funs.len() as u64 { let a = code + i * FN; let slot = code + (1 << 26) - 8; let mut b = vec![0x41, 0xBB]; b.extend((i as u32).to_le_bytes()); b.extend([0xFF, 0x25]); b.extend(((slot - (a + 12)) as i32).to_le_bytes()); std::ptr::copy_nonoverlapping(b.as_ptr(), a as *mut u8, 12); *(slot as *mut u64) = midair_enter as *const () as u64; }
            let size = 1usize << 28; let sp = zone(size, 3) + size as u64;
            let mut me = Machine { m: Module::default(), pool: vec![], code, own, frames: vec![], sp, jumps: vec![], steps: 0, blocks, targets, home }; std::mem::swap(&mut me.m, &mut m);
            for i in 0..me.m.globals.len() { if let Some(k) = me.m.globals[i].init.clone() { let t = me.m.globals[i].ty.clone(); let v = me.k(&t, &k)?; store(&t, &v, me.home[i]); } }
            let mut funs = std::mem::take(&mut me.m.funs); me.m.funs = vec![]; let names: HashMap<String, usize> = me.m.of.clone(); let _ = names;
            let mut bad = None; for f in &mut funs { for b in &mut f.blocks { let mut fix = |t: &Ty, o: &mut Op| if let Op::K(k) = o { match me.k(t, k) { Ok(v) => { me.pool.push(v); *o = Op::C(me.pool.len() as u32 - 1); } Err(e) => bad = Some(e) } }; for (_, t, l) in &mut b.phis { for (o, _) in l { fix(t, o); } } for l in &mut b.lines { l.i.each(&mut fix); } if let Some(e) = &mut b.end { e.each(&mut fix); } } }
            me.m.funs = funs; if let Some(e) = bad { return Err(e); } Ok(me)
        }
    }
    fn addr(&self, n: &str) -> R<u64> {
        if let Some(i) = self.m.of.get(n) { return Ok(self.code + *i as u64 * FN); } if let Some(i) = self.m.gof.get(n) { return Ok(self.home[*i]); } if let Some((_, k)) = self.m.alias.iter().find(|a| a.0 == n) { return Ok(self.k(&Ty::Ptr, k)?.s() as u64); }
        if let Some(i) = self.own.iter().position(|x| x == n) { return Ok(self.code + (self.funs() + i) as u64 * FN); } let c = std::ffi::CString::new(n).unwrap(); Ok(unsafe { dlsym(std::ptr::null_mut(), c.as_ptr() as _) } as u64) // 0 if there is none: calling it is an error, naming it is not
    }
    fn funs(&self) -> usize { self.m.of.len() }
    fn k(&self, t: &Ty, k: &K) -> R<V> {
        Ok(match k {
            K::Int(v) => Val::S(*v & mask(t.bits())), K::Zero | K::Undef => rules::zero(&mut Real, t), K::Sym(n) => Val::S(self.addr(n)? as u128), K::Bytes(b) => Val::A(Rc::new(b.iter().map(|x| Val::S(*x as u128)).collect())), K::Many(l) => Val::A(Rc::new(l.iter().map(|(t, k)| self.k(t, k)).collect::<R<Vec<_>>>()?)),
            K::Cast(o, u, k, to) => Val::S(Real.cast(*o, u, &self.k(u, k)?.s(), to)), K::Bin(o, u, p) => Val::S(Real.bin(*o, u, &self.k(u, &p.0)?.s(), &self.k(u, &p.1)?.s())), K::Block(f, b) => Val::S(self.blocks[&(f.clone(), b.clone())] as u128),
            K::Gep(u, l) => { let mut a = self.k(&l[0].0, &l[0].1)?.s() as i128; let mut cur = None::<Ty>; for (it, k) in &l[1..] { let v = sx(self.k(it, k)?.s(), it.bits()); match cur { None => { a += v * u.size() as i128; cur = Some(u.clone()); } Some(c) => { a += if let Ty::Struct(..) = c { c.offset(v as usize) as i128 } else { v * c.part(0).size() as i128 }; cur = Some(c.part(if let Ty::Struct(..) = c { v as usize } else { 0 })); } } } Val::S(a as u64 as u128) }
        })
    }
    #[inline] fn get(&self, o: &Op) -> V { match o { Op::R(r) => self.frames.last().unwrap().regs[*r as usize].clone(), Op::C(c) => self.pool[*c as usize].clone(), Op::K(_) => unreachable!() } }
    fn set(&mut self, to: Option<u32>, v: V) { if let Some(r) = to { self.frames.last_mut().unwrap().regs[r as usize] = v; } }
    fn go(&mut self, b: u32) { let fr = self.frames.last().unwrap(); let (f, from) = (&self.m.funs[fr.fun], fr.block as u32); let l: Vec<(u32, V)> = f.blocks[b as usize].phis.iter().map(|(r, _, l)| (*r, self.get(&l.iter().find(|x| x.1 == from).unwrap().0))).collect(); let fr = self.frames.last_mut().unwrap(); for (r, v) in l { fr.regs[r as usize] = v; } fr.block = b as usize; fr.line = 0; }
    fn room(&mut self, n: u64, a: u64) -> u64 { self.sp = (self.sp - n) & !(a.max(16) - 1); self.sp }
    fn enter(&mut self, i: usize, args: Vec<(Ty, V)>, to: Option<u32>) -> R<()> {
        let f = &self.m.funs[i]; let sp = self.sp; let mut regs = vec![Val::S(0); f.regs as usize]; let n = f.params.len(); let by: Vec<Option<Ty>> = f.params.iter().map(|p| p.2.clone()).collect(); let rs: Vec<u32> = f.params.iter().map(|p| p.1).collect(); if self.frames.len() > 150_000 { return Err("too deep".into()); }
        let mut more = vec![]; for (k, (t, v)) in args.into_iter().enumerate() { if k < n { let v = if let Some(t) = &by[k] { let p = self.room(t.size(), t.align()); unsafe { std::ptr::copy_nonoverlapping(v.s() as u64 as *const u8, p as *mut u8, t.size() as usize); } Val::S(p as u128) } else { v }; regs[rs[k] as usize] = v; } else { more.push((t, v)); } }
        self.frames.push(Frame { fun: i, block: 0, line: 0, regs, sp, more, to }); Ok(())
    }
    /// Starts a function and stays with it until it is done.
    pub fn call(&mut self, name: &str, args: Vec<u64>) -> R<u64> {
        let i = *self.m.of.get(name).ok_or(format!("no function {name}"))?; let a = self.m.funs[i].params.iter().map(|p| p.0.clone()).zip(args.into_iter().map(|a| Val::S(a as u128))).collect(); unsafe { ME = self; } self.within(i, a).map(|v| v.s() as u64)
    }
    fn within(&mut self, i: usize, a: Vec<(Ty, V)>) -> R<V> {
        let base = self.frames.len(); self.enter(i, a, None)?; let mut last = Val::S(0);
        while self.frames.len() > base { if let Some(v) = self.step(base).map_err(|e| format!("{e}\n  in {}", self.whereabouts()))? { last = v; } } Ok(last)
    }
    pub fn whereabouts(&self) -> String { self.frames.iter().rev().take(12).map(|f| format!("{}:{}", self.m.funs[f.fun].name, self.m.funs[f.fun].blocks[f.block].name)).collect::<Vec<_>>().join(" < ") }
    fn step(&mut self, base: usize) -> R<Option<V>> {
        let fr = self.frames.last_mut().unwrap(); let (fi, bi, li) = (fr.fun, fr.block, fr.line); fr.line += 1; self.steps += 1; let m: *const Module = &self.m; let b = unsafe { &(&(*m).funs)[fi].blocks[bi] }; // the program itself never changes while it runs
        if li < b.lines.len() {
            let l = &b.lines[li]; match &l.i {
                I::Load(t, a) => { let p = self.get(a).s() as u64; if p < 4096 { return Err(format!("reads at {p}")); } let v = unsafe { load(t, p) }; self.set(l.to, v); }
                I::Store(t, v, a) => { let p = self.get(a).s() as u64; if p < 4096 { return Err(format!("writes at {p}")); } let v = self.get(v); unsafe { store(t, &v, p) }; }
                I::Room(n, a, _, c) => { let c = self.get(c).s() as u64; let p = self.room(n * c, *a); self.set(l.to, Val::S(p as u128)); }
                I::Call(t, f, args) => { let f = self.get(f).s() as u64; let a: Vec<(Ty, V, Option<Ty>)> = args.iter().map(|(t, o, b)| (t.clone(), self.get(o), b.clone())).collect(); return self.invoke(t, f, a, l.to); }
                I::Rmw(o, t, a, v) => { let p = self.get(a).s() as u64; let old = unsafe { load(t, p) }; let (x, y) = (old.s(), self.get(v).s()); let n = match (o.as_str(), bin(o)) { ("xchg", _) => y, ("nand", _) => !(x & y) & mask(t.bits()), ("max", _) => if sx(x, t.bits()) > sx(y, t.bits()) { x } else { y }, ("min", _) => if sx(x, t.bits()) < sx(y, t.bits()) { x } else { y }, ("umax", _) => x.max(y), ("umin", _) => x.min(y), (_, Some(b)) => Real.bin(b, t, &x, &y), _ => return Err(format!("no rule for atomicrmw {o}")) }; unsafe { store(t, &Val::S(n), p) }; self.set(l.to, old); }
                I::Swap(t, a, c, v) => { let p = self.get(a).s() as u64; let old = unsafe { load(t, p) }; let same = old.s() == self.get(c).s(); if same { let v = self.get(v); unsafe { store(t, &v, p) }; } self.set(l.to, Val::A(Rc::new(vec![old, Val::S(same as u128)]))); }
                I::Nothing => {} I::Unknown(s) => return Err(format!("no rule for {s}")),
                i => { let v = { let me: &Machine = self; rules::pure(&mut Real, i, &|o| me.get(o)) }.unwrap(); self.set(l.to, v); }
            }
            return Ok(None);
        }
        match b.end.as_ref().ok_or("a block without an end")? {
            End::Go(b) | End::Try(b, _) => self.go(*b), End::If(c, x, y) => { let c = self.get(c).s() & 1 == 1; self.go(if c { *x } else { *y }); } End::Switch(_, v, d, l) => { let v = self.get(v).s(); let b = l.iter().find(|x| x.0 == v).map(|x| x.1).unwrap_or(*d); self.go(b); }
            End::Jump(v, _) => { let a = self.get(v).s() as u64; let first = self.code + (self.funs() + self.own.len()) as u64 * FN; let (_, b) = self.targets[(a - first) as usize]; self.go(b as u32); }
            End::Ret(v) => { let v = v.as_ref().map(|(_, v)| self.get(v)); let f = self.frames.pop().unwrap(); self.sp = f.sp; let v = v.unwrap_or(Val::S(0)); if self.frames.len() > base { self.set(f.to, v); return Ok(None); } return Ok(Some(v)); }
            End::Never => return Err("reached what can never be reached".into()), End::Unknown(s) => return Err(format!("no rule for {s}")),
        } Ok(None)
    }
    fn invoke(&mut self, t: &Ty, f: u64, a: Vec<(Ty, V, Option<Ty>)>, to: Option<u32>) -> R<Option<V>> {
        let k = f.wrapping_sub(self.code) / FN; let n = self.funs() as u64; if f >= self.code && k < n { self.enter(k as usize, a.into_iter().map(|(t, v, _)| (t, v)).collect(), to)?; return Ok(None); }
        if f >= self.code && k < n + self.own.len() as u64 { let name = self.own[(k - n) as usize].clone(); let s = |i: usize| a[i].1.s() as u64; let is = |x: &str| name.strip_prefix("llvm.").is_some_and(|r| r == x || r.starts_with(x) && r.as_bytes()[x.len()] == b'.');
            unsafe {
                if is("memcpy") || is("memmove") { std::ptr::copy(s(1) as *const u8, s(0) as *mut u8, s(2) as usize); return Ok(None); } if is("memset") { std::ptr::write_bytes(s(0) as *mut u8, s(1) as u8, s(2) as usize); return Ok(None); }
                if name.contains("longjmp") { let tok = *(s(0) as *const u64) as usize; let v = (s(1) as u32).max(1); let (depth, b, l, r) = *self.jumps.get(tok).ok_or("jumps to where nothing was marked")?; if depth > self.frames.len() { return Err("jumps to a call that is over".into()); } while self.frames.len() > depth { self.sp = self.frames.pop().unwrap().sp; } let fr = self.frames.last_mut().unwrap(); fr.block = b; fr.line = l; self.set(r, Val::S(v as u128)); return Ok(None); }
                if name.contains("setjmp") { let fr = self.frames.last().unwrap(); let j = (self.frames.len(), fr.block, fr.line, to); let i = self.jumps.iter().position(|x| x.0 >= self.frames.len()).unwrap_or(self.jumps.len()); self.jumps.truncate(i.max(self.jumps.iter().rposition(|x| x.0 < self.frames.len()).map_or(0, |x| x + 1))); self.jumps.push(j); *(s(0) as *mut u64) = self.jumps.len() as u64 - 1; self.set(to, Val::S(0)); return Ok(None); }
                if is("va_start") { let more = std::mem::take(&mut self.frames.last_mut().unwrap().more); let mut n = 0u64; let mut at = vec![]; for (t, _) in &more { if *t == Ty::X80 { n = (n + 15) & !15; } at.push(n); n += if t.bits() > 64 { 16 } else { 8 }; } let p = self.room(n + 16, 16); for ((t, v), o) in more.iter().zip(at) { store(t, v, p + o); } self.frames.last_mut().unwrap().more = more; let l = s(0); *(l as *mut u32) = 48; *((l + 4) as *mut u32) = 176; *((l + 8) as *mut u64) = p; *((l + 16) as *mut u64) = 0; return Ok(None); }
                if is("va_copy") { std::ptr::copy_nonoverlapping(s(1) as *const u8, s(0) as *mut u8, 24); return Ok(None); } if is("va_end") || is("prefetch") || is("stackrestore") || is("dbg") { return Ok(None); } if is("frameaddress") { let p = self.sp; self.set(to, Val::S(p as u128)); return Ok(None); } if is("returnaddress") { self.set(to, Val::S(0)); return Ok(None); } if is("stacksave") { let p = self.sp; self.set(to, Val::S(p as u128)); return Ok(None); } if is("trap") { return Err("gives up".into()); }
            }
            let ts: Vec<Ty> = a.iter().map(|x| x.0.clone()).collect(); let vs: Vec<V> = a.iter().map(|x| x.1.clone()).collect(); let v = rules::named(&mut Real, &name, t, &ts, &vs).ok_or(format!("no rule for {name}"))?; self.set(to, v); return Ok(None);
        }
        if f < 4096 { return Err(format!("calls {f}")); }
        // Something of the system: hand it over the way a compiler would.
        let (mut ints, mut fl, mut st, mut ni, mut nf) = ([0u64; 6], [0u64; 8], vec![], 0, 0);
        for (t, v, by) in &a { if let Some(b) = by { let n = (b.size() + 7) / 8; for i in 0..n { st.push(unsafe { *((v.s() as u64 + i * 8) as *const u64) }); } continue; } let v = v.s(); if matches!(t, Ty::F64 | Ty::F32) { if nf < 8 { fl[nf] = v as u64; nf += 1; continue; } } else if t.bits() <= 64 { if ni < 6 { ints[ni] = v as u64; ni += 1; continue; } } else if *t == Ty::X80 && st.len() % 2 == 1 { st.push(0); } st.push(v as u64); if t.bits() > 64 { st.push((v >> 64) as u64); } }
        let mut out = [0u64; 4]; unsafe { midair_native(f, ints.as_ptr(), fl.as_ptr(), st.as_ptr(), st.len(), out.as_mut_ptr()); }
        let one = |t: &Ty, i: &mut usize, k: &mut usize| -> R<V> { Ok(Val::S(if t.float() { if *t == Ty::X80 { return Err("no rule for what comes back in x87".into()); } *k += 1; out[1 + *k] as u128 } else { *i += 1; out[*i - 1] as u128 } & mask(t.bits()))) }; let (mut i, mut k2) = (0, 0);
        let v = if *t == Ty::Void { Val::S(0) } else if let Some(n) = t.parts() { Val::A(Rc::new((0..n).map(|x| one(&t.part(x), &mut i, &mut k2)).collect::<R<Vec<_>>>()?)) } else { one(t, &mut i, &mut k2)? }; self.set(to, v); Ok(None)
    }
}
