//! A program in the form every compiler built on LLVM can write down. This is the only input the reader has: nothing in
//! here knows which language the program was written in, or which one it runs.
use std::collections::HashMap;
use std::sync::Arc as Rc;

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub enum Ty { Void, Int(u32), Half, Brain, F32, F64, X80, F128, Pair, Ptr, Arr(u64, Rc<Ty>), Vec(u32, Rc<Ty>), Struct(Rc<Vec<Ty>>, bool), Opaque,
    /// As many of these as the processor has room for, times this number.
    Scale(u32, Rc<Ty>),
    /// Something that only one processor or one tool knows: its name, and how many bits it has.
    Other(Rc<str>, u32) }

/// How the processor that a program was compiled for lays out its data, as LLVM writes it down (`target datalayout`).
#[derive(Clone, Debug)]
pub struct Layout { /** Bits of a pointer, and what it starts at a multiple of. Not every pointer fills its bytes. */ ptr: (u32, u64), ints: Vec<(u32, u64)>, floats: Vec<(u32, u64)>, vecs: Vec<(u32, u64)>, all: u64 }
impl Layout {
    pub fn new(s: &str) -> Layout {
        let mut l = Layout { ptr: (64, 8), ints: vec![(1, 1), (8, 1), (16, 2), (32, 4), (64, 4)], floats: vec![(16, 2), (32, 4), (64, 8), (128, 16)], vecs: vec![(64, 8), (128, 16)], all: 1 };
        for x in s.split('-') { let f: Vec<&str> = x.split(':').collect(); let n = |i: usize| f.get(i).and_then(|x| x.parse::<u64>().ok()); let Some(k) = f[0].chars().next() else { continue }; let bits = f[0][1..].parse::<u32>().ok();
            match k { 'p' if bits.unwrap_or(0) == 0 => if let (Some(a), Some(b)) = (n(1), n(2)) { l.ptr = (a as u32, (b / 8).max(1)) }, 'a' => if let Some(a) = n(1) { l.all = (a / 8).max(1) },
                'i' | 'f' | 'v' => if let (Some(b), Some(a)) = (bits, n(1)) { let v = match k { 'i' => &mut l.ints, 'f' => &mut l.floats, _ => &mut l.vecs }; v.retain(|x| x.0 != b); v.push((b, (a / 8).max(1))); v.sort(); }, _ => {} } } l
    }
    fn of(l: &[(u32, u64)], n: u32) -> Option<u64> { l.iter().find(|x| x.0 == n).map(|x| x.1) }
}
type Built = (Rc<Vec<Ty>>, u64, u64, bool);
thread_local! { /** Structures that were already measured: size, what they start at a multiple of, and whether that is only known later. */ static BUILT: std::cell::RefCell<HashMap<(usize, bool), Built>> = Default::default(); }
fn built(f: &Rc<Vec<Ty>>, packed: bool) -> (u64, u64, bool) {
    let k = (Rc::as_ptr(f) as usize, packed); if let Some(x) = BUILT.with(|b| b.borrow().get(&k).map(|x| (x.1, x.2, x.3))) { return x; }
    let a = if packed { 1 } else { f.iter().map(|t| t.align()).max().unwrap_or(1).max(layout().all) }; let mut e = 0u64; for t in f.iter() { if !packed { e = e.div_ceil(t.align()) * t.align(); } e = e.wrapping_add(t.size()); } let x = (e.div_ceil(a) * a, a, f.iter().any(|t| t.open())); BUILT.with(|b| b.borrow_mut().insert(k, (f.clone(), x.0, x.1, x.2))); x
}
static LAYOUT: std::sync::atomic::AtomicPtr<Layout> = std::sync::atomic::AtomicPtr::new(std::ptr::null_mut());
/// What has no layout written down has the one that LLVM takes then.
fn layout() -> &'static Layout { let p = LAYOUT.load(std::sync::atomic::Ordering::Acquire); if !p.is_null() { return unsafe { &*p }; } lay(""); layout() }
pub fn lay(s: &str) { LAYOUT.store(Box::leak(Box::new(Layout::new(s))), std::sync::atomic::Ordering::Release); BUILT.with(|b| b.borrow_mut().clear()); }
pub type T = Ty;
impl Ty {
    pub fn bits(&self) -> u32 { match self { T::Int(n) => *n, T::Half | T::Brain => 16, T::F32 => 32, T::F64 => 64, T::Ptr => layout().ptr.0, T::X80 => 80, T::F128 | T::Pair => 128, T::Other(_, n) => *n, _ => 0 } }
    pub fn float(&self) -> bool { matches!(self, T::Half | T::Brain | T::Pair | T::F32 | T::F64 | T::X80 | T::F128) }
    /// Many values of one kind side by side, as opposed to one value.
    pub fn parts(&self) -> Option<usize> { match self { T::Arr(n, _) => Some(*n as usize), T::Vec(n, _) => Some(*n as usize), T::Struct(f, _) => Some(f.len()), _ => None } }
    pub fn part(&self, i: usize) -> Ty { match self { T::Arr(_, t) | T::Vec(_, t) | T::Scale(_, t) => (**t).clone(), T::Struct(f, _) => f[i].clone(), _ => panic!("no parts in {self:?}") } }
    pub fn align(&self) -> u64 { let l = layout(); match self { T::Int(n) => Layout::of(&l.ints, *n).or(l.ints.iter().find(|x| x.0 > *n).map(|x| x.1)).unwrap_or(l.ints.last().unwrap().1), T::Ptr => l.ptr.1, _ if self.float() => { let n = self.bits(); Layout::of(&l.floats, n).unwrap_or((n as u64 / 8).next_power_of_two()) } T::Arr(_, t) => t.align(), T::Vec(n, t) | T::Scale(n, t) => { let b = *n as u64 * t.wide(); Layout::of(&l.vecs, b as u32).unwrap_or(b.div_ceil(8).next_power_of_two()) } T::Struct(f, packed) => built(f, *packed).1, T::Other(_, n) => (*n as u64 / 8).max(1), _ => 1 } }
    /// How many bits a value has when many are side by side.
    fn wide(&self) -> u64 { match self { T::Int(_) | T::Ptr => self.bits() as u64, _ if self.float() => self.bits() as u64, _ => self.size() * 8 } }
    /// How many bytes are read or written. What is put after it for the next one of its kind to be in the right place does not count.
    pub fn bytes(&self) -> u64 { match self { T::Vec(n, t) | T::Scale(n, t) => (*n as u64 * t.wide()).div_ceil(8), T::Arr(..) | T::Struct(..) => self.size(), _ => (self.bits() as u64).div_ceil(8) } }
    /// How far one of them is from the next.
    pub fn size(&self) -> u64 { match self { T::Arr(n, t) => n.wrapping_mul(t.size()), T::Struct(f, packed) => built(f, *packed).0, T::Void | T::Opaque => 0, _ => { let a = self.align(); self.bytes().div_ceil(a) * a } } }
    /// Whether its size is only known on the processor that runs it.
    pub fn open(&self) -> bool { match self { T::Scale(..) => true, T::Arr(_, t) | T::Vec(_, t) => t.open(), T::Struct(f, packed) => built(f, *packed).2, _ => false } }
    pub fn offset(&self, i: usize) -> u64 { match self { T::Struct(f, packed) => { let mut o = 0; for (k, t) in f.iter().enumerate() { let a = if *packed { 1 } else { t.align() }; o = (o + a - 1) / a * a; if k == i { return o; } o += t.size(); } o } T::Arr(_, t) => i as u64 * t.size(), T::Vec(_, t) => i as u64 * t.wide() / 8, _ => 0 } }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Bin { Add, Sub, Mul, UDiv, SDiv, URem, SRem, Shl, LShr, AShr, And, Or, Xor, FAdd, FSub, FMul, FDiv, FRem }
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Cast { Trunc, ZExt, SExt, FpTrunc, FpExt, FpToUi, FpToSi, UiToFp, SiToFp, PtrToInt, IntToPtr, Bitcast }
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Cmp { Eq, Ne, Ugt, Uge, Ult, Ule, Sgt, Sge, Slt, Sle, FFalse, Oeq, Ogt, Oge, Olt, Ole, One, Ord, Ueq, FUgt, FUge, FUlt, FUle, Une, Uno, FTrue }

/// A value that is known before the program starts.
#[derive(Clone, Debug)]
pub enum K { Int(u128), /** A number with more than 128 bits, as it is written. */ Wide(String), /** A calculation with others that are known, which there is no rule for yet. */ Calc(String, Vec<(Ty, K)>), Zero, Undef, Sym(String), Bytes(Vec<u8>), Many(Vec<(Ty, K)>), Gep(Ty, Vec<(Ty, K)>), Cast(Cast, Ty, Box<K>, Ty), Bin(Bin, Ty, Box<(K, K)>), Block(String, String) }
#[derive(Clone, Debug)]
pub enum Op { R(u32), K(Rc<K>), /** A constant that has been worked out: its place in the list of them. */ C(u32) }

#[derive(Clone, Debug)]
pub enum I {
    Bin(Bin, Ty, Op, Op), Neg(Ty, Op), Cmp(Cmp, Ty, Op, Op), Cast(Cast, Ty, Op, Ty), Pick(Ty, Op, Op, Op, bool), Copy(Ty, Op),
    Load(Ty, Op), Store(Ty, Op, Op), At(Op, i64, Vec<(i64, u32, Op)>), Room(u64, u64, Ty, Op),
    Take(Ty, Op, Vec<usize>), Put(Ty, Op, Ty, Op, Vec<usize>), TakeAt(Ty, Op, Ty, Op), PutAt(Ty, Op, Op, Ty, Op), Mix(Ty, Op, Op, Vec<u32>),
    Call(Ty, Op, Vec<(Ty, Op, Option<Ty>)>), Rmw(String, Ty, Op, Op), Swap(Ty, Op, Op, Op), Nothing,
    /// It only makes a value out of these. There is no rule yet to carry it out.
    Calc(String, Vec<(Ty, Op)>),
    /// It can do anything that a call can, with these. There is no rule yet to carry it out. What the reader does not know at all is an error.
    Unknown(String, Vec<(Ty, Op)>),
}
#[derive(Clone, Debug)]
pub enum End { Go(u32), If(Op, u32, u32), Switch(Ty, Op, u32, Vec<(u128, u32)>), Jump(Op, Vec<u32>), Ret(Option<(Ty, Op)>), Never, Try(u32, u32), /** Words for the processor itself went to one of these. */ Any(Vec<u32>) }
#[derive(Clone, Debug)]
pub struct Line { pub to: Option<u32>, pub i: I, pub dbg: u32, /** Which field of which structure it touches, as the compiler noted it. */ pub field: u32, /** The structure that an address is worked out in. */ pub of: Option<Rc<str>>, /** Which line of the text it is. */ pub row: u32, /** Others may change what is there at any time, or wait for this. */ pub loose: bool }
#[derive(Clone, Debug, Default)]
pub struct Block { pub name: String, pub phis: Vec<(u32, Ty, Vec<(Op, u32)>)>, pub lines: Vec<Line>, pub end: Option<End>, pub marks: Vec<(u32, Op)>, pub row: u32 }
#[derive(Clone, Debug)]
pub struct Fun { pub name: String, pub ret: Ty, pub params: Vec<(Ty, u32, Option<Ty>)>, pub more: bool, pub blocks: Vec<Block>, pub regs: u32, pub dbg: u32, pub names: Vec<String>, pub row: u32 }
#[derive(Clone, Debug)]
pub struct Global { pub name: String, pub ty: Ty, pub init: Option<K>, pub align: u64, pub constant: bool, pub dbg: u32 }
#[derive(Default, Clone)]
pub struct Module { pub types: HashMap<String, Ty>, pub globals: Vec<Global>, pub funs: Vec<Fun>, pub outside: HashMap<String, (Ty, bool)>, pub alias: Vec<(String, K)>, pub meta: HashMap<u32, String>, pub of: HashMap<String, usize>, pub gof: HashMap<String, usize>, /** What all this was read from. Only running it needs that. */ pub text: Rc<str> }

pub struct P<'a> { pub s: &'a [u8], pub i: usize, named: &'a HashMap<String, Ty>, /** Some computers have more than one memory: which one the last address was for. */ space: u32 }
type R<X> = Result<X, String>;
const SKIP: &[&str] = &["nsw", "nuw", "exact", "disjoint", "nneg", "samesign", "inbounds", "nusw", "fast", "nnan", "ninf", "nsz", "arcp", "contract", "afn", "reassoc", "volatile", "inrange"];
impl<'a> P<'a> {
    pub fn new(s: &'a str, named: &'a HashMap<String, Ty>) -> Self { P { s: s.as_bytes(), i: 0, named, space: 0 } }
    pub fn ws(&mut self) { while self.i < self.s.len() && (self.s[self.i] == b' ' || self.s[self.i] == b'\t') { self.i += 1; } }
    pub fn peek(&mut self) -> u8 { self.ws(); *self.s.get(self.i).unwrap_or(&0) }
    pub fn eat(&mut self, c: u8) -> bool { if self.peek() == c { self.i += 1; true } else { false } }
    pub fn must(&mut self, c: u8) -> R<()> { if self.eat(c) { Ok(()) } else { Err(format!("wanted '{}' at: {}", c as char, self.rest())) } }
    pub fn rest(&self) -> String { String::from_utf8_lossy(&self.s[self.i..self.s.len().min(self.i + 90)]).into() }
    pub fn word(&mut self) -> &'a str { self.ws(); let a = self.i; while self.i < self.s.len() && (self.s[self.i].is_ascii_alphanumeric() || b"_.-+".contains(&self.s[self.i])) { self.i += 1; } std::str::from_utf8(&self.s[a..self.i]).unwrap() }
    pub fn see(&mut self, w: &str) -> bool { let a = self.i; if self.word() == w { true } else { self.i = a; false } }
    pub fn flags(&mut self) { loop { let a = self.i; let w = self.word(); if w.is_empty() || !SKIP.contains(&w) { self.i = a; return; } if w == "inrange" && self.peek() == b'(' { self.round(); } } }
    /// Skips something in brackets.
    pub fn round(&mut self) { let mut d = 0; while self.i < self.s.len() { match self.s[self.i] { b'(' | b'[' | b'{' => d += 1, b')' | b']' | b'}' => { d -= 1; if d == 0 { self.i += 1; return; } } b'"' => { self.i += 1; while self.s[self.i] != b'"' { self.i += 1; } } _ => {} } self.i += 1; } }
    /// The name after % or @.
    pub fn name(&mut self) -> String { if self.i < self.s.len() && self.s[self.i] == b'"' { self.i += 1; let a = self.i; while self.s[self.i] != b'"' { self.i += 1; } let r = String::from_utf8_lossy(&self.s[a..self.i]).into(); self.i += 1; return r; } let a = self.i; while self.i < self.s.len() && (self.s[self.i].is_ascii_alphanumeric() || b"_.$-".contains(&self.s[self.i])) { self.i += 1; } String::from_utf8_lossy(&self.s[a..self.i]).into() }
    pub fn ty(&mut self) -> R<Ty> {
        let mut t = match self.peek() {
            b'%' => { self.i += 1; let n = self.name(); self.named.get(&n).cloned().unwrap_or(T::Opaque) }
            b'[' => { self.i += 1; let n = self.word().parse().map_err(|_| "size")?; self.see("x"); let t = self.ty()?; self.must(b']')?; T::Arr(n, Rc::new(t)) }
            b'{' => { self.i += 1; T::Struct(Rc::new(self.tys(b'}')?), false) }
            b'<' => { self.i += 1; if self.eat(b'{') { let f = self.tys(b'}')?; self.must(b'>')?; T::Struct(Rc::new(f), true) } else { let w = self.word(); if w == "vscale" { self.see("x"); let n = self.word().parse().map_err(|_| "size")?; self.see("x"); let t = self.ty()?; self.must(b'>')?; return Ok(T::Scale(n, Rc::new(t))); } let n = w.parse().map_err(|_| "size")?; self.see("x"); let t = self.ty()?; self.must(b'>')?; T::Vec(n, Rc::new(t)) } }
            _ => { let a = self.i; let w = self.word(); match w { "void" => T::Void, "half" => T::Half, "float" => T::F32, "double" => T::F64, "x86_fp80" => T::X80, "fp128" => T::F128, "bfloat" => T::Brain, "ppc_fp128" => T::Pair, "x86_mmx" => T::Other(w.into(), 64), "x86_amx" => T::Other(w.into(), 8192), "target" => { let a = self.i; self.round(); T::Other(String::from_utf8_lossy(&self.s[a..self.i]).into(), 0) } "ptr" => { if self.see("addrspace") { let a = self.i; self.round(); if let Some(n) = std::str::from_utf8(&self.s[a + 1..self.i - 1]).ok().and_then(|x| x.trim().parse().ok()) { if n != 0 { self.space = n; } } } T::Ptr } "opaque" | "label" | "metadata" | "token" => T::Opaque, _ if w.starts_with('i') && w[1..].parse::<u32>().is_ok() => T::Int(w[1..].parse().unwrap()), _ => { self.i = a; return Err(format!("no type at: {}", self.rest())); } } }
        };
        while self.peek() == b'(' { self.round(); t = T::Opaque; } Ok(t) // a function's own type says nothing that is not said at the call as well
    }
    fn tys(&mut self, end: u8) -> R<Vec<Ty>> { let mut l = vec![]; if self.eat(end) { return Ok(l); } loop { l.push(self.ty()?); if self.eat(end) { return Ok(l); } self.must(b',')?; } }
    pub fn k(&mut self, t: &Ty) -> R<K> {
        match self.peek() {
            b'@' => { self.i += 1; Ok(K::Sym(self.name())) }
            b'c' if self.s.get(self.i + 1) == Some(&b'"') => { self.i += 2; let mut b = vec![]; while self.s[self.i] != b'"' { if self.s[self.i] == b'\\' && self.s[self.i + 1] == b'\\' { b.push(b'\\'); self.i += 2; } else if self.s[self.i] == b'\\' { b.push(u8::from_str_radix(std::str::from_utf8(&self.s[self.i + 1..self.i + 3]).unwrap(), 16).unwrap()); self.i += 3; } else { b.push(self.s[self.i]); self.i += 1; } } self.i += 1; Ok(K::Bytes(b)) }
            b'[' => { self.i += 1; self.many(b']') } b'{' => { self.i += 1; self.many(b'}') }
            b'<' => { self.i += 1; if self.eat(b'{') { let r = self.many(b'}'); self.must(b'>')?; r } else { self.many(b'>') } }
            _ => {
                let w = self.word(); if w.is_empty() { return Err(format!("no value at: {}", self.rest())); }
                match w {
                    "null" | "zeroinitializer" | "none" => Ok(K::Zero), "undef" | "poison" => Ok(K::Undef), "true" => Ok(K::Int(1)), "false" => Ok(K::Int(0)),
                    "splat" => { self.must(b'(')?; let u = self.ty()?; let v = self.k(&u)?; self.must(b')')?; Ok(K::Many(vec![(u, v); t.parts().unwrap_or(1)])) }
                    "blockaddress" => { self.must(b'(')?; self.must(b'@')?; let f = self.name(); self.must(b',')?; self.must(b'%')?; let b = self.name(); self.must(b')')?; Ok(K::Block(f, b)) }
                    "dso_local_equivalent" | "no_cfi" => { self.must(b'@')?; Ok(K::Sym(self.name())) }
                    "getelementptr" => { self.flags(); self.must(b'(')?; let u = self.ty()?; self.must(b',')?; match self.many(b')')? { K::Many(l) => Ok(K::Gep(u, l)), _ => unreachable!() } }
                    _ if cast(w).is_some() => { self.must(b'(')?; let u = self.ty()?; let v = self.k(&u)?; self.see("to"); let to = self.ty()?; self.must(b')')?; Ok(K::Cast(cast(w).unwrap(), u, Box::new(v), to)) }
                    _ if bin(w).is_some() => { self.flags(); self.must(b'(')?; let u = self.ty()?; let a = self.k(&u)?; self.must(b',')?; self.ty()?; let b = self.k(&u)?; self.must(b')')?; Ok(K::Bin(bin(w).unwrap(), u, Box::new((a, b)))) }
                    "icmp" | "fcmp" | "extractelement" | "insertelement" | "shufflevector" | "select" | "fneg" | "extractvalue" | "insertvalue" | "ptrauth" => { let mut s = w.to_string(); self.flags(); while self.peek() != b'(' { let x = self.word(); if x.is_empty() { return Err(format!("no value at: {}", self.rest())); } s.push(' '); s.push_str(x); } self.i += 1; let mut l = vec![]; loop { if self.peek().is_ascii_digit() { s.push(' '); s.push_str(self.word()); } else { let t = self.ty()?; let k = self.k(&t)?; l.push((t, k)); } if self.eat(b')') { break; } self.must(b',')?; } Ok(K::Calc(s, l)) }
                    _ if t.bits() > 128 && w.trim_start_matches('-').bytes().all(|c| c.is_ascii_digit()) => Ok(number(w, t).map_or(K::Wide(w.into()), K::Int)), _ => number(w, t).map(K::Int).ok_or(format!("no value: {w} {}", self.rest())),
                }
            }
        }
    }
    fn many(&mut self, end: u8) -> R<K> { let mut l = vec![]; if self.eat(end) { return Ok(K::Many(l)); } loop { self.see("inrange"); let t = self.ty()?; let k = self.k(&t)?; l.push((t, k)); if self.eat(end) { return Ok(K::Many(l)); } self.must(b',')?; } }
}
fn number(w: &str, t: &Ty) -> Option<u128> {
    if let Some(h) = w.strip_prefix("0x") {
        if let Some(h) = h.strip_prefix('K') { return u128::from_str_radix(h, 16).ok(); } if let Some(h) = h.strip_prefix('R') { return u128::from_str_radix(h, 16).ok(); } if let Some(h) = h.strip_prefix(['L', 'M']) { let (a, b) = h.split_at(16); return Some(u128::from_str_radix(a, 16).ok()? | u128::from_str_radix(b, 16).ok()? << 64); } if let Some(h) = h.strip_prefix('H') { return u128::from_str_radix(h, 16).ok(); }
        let d = u64::from_str_radix(h, 16).ok()?; return Some(if *t == T::F32 { (f64::from_bits(d) as f32).to_bits() as u128 } else { d as u128 });
    }
    if t.float() { let d: f64 = w.parse().ok()?; return Some(if *t == T::F32 { (d as f32).to_bits() as u128 } else { d.to_bits() as u128 }); }
    let n = t.bits(); if n > 128 && w.starts_with('-') { return None; } let v = if let Some(m) = w.strip_prefix('-') { (m.parse::<u128>().ok()?).wrapping_neg() } else { w.parse::<u128>().ok()? }; Some(if n < 128 && n > 0 { v & ((1u128 << n) - 1) } else { v })
}
pub fn bin(w: &str) -> Option<Bin> { use Bin::*; Some(match w { "add" => Add, "sub" => Sub, "mul" => Mul, "udiv" => UDiv, "sdiv" => SDiv, "urem" => URem, "srem" => SRem, "shl" => Shl, "lshr" => LShr, "ashr" => AShr, "and" => And, "or" => Or, "xor" => Xor, "fadd" => FAdd, "fsub" => FSub, "fmul" => FMul, "fdiv" => FDiv, "frem" => FRem, _ => return None }) }
pub fn cast(w: &str) -> Option<Cast> { use Cast::*; Some(match w { "trunc" => Trunc, "zext" => ZExt, "sext" => SExt, "fptrunc" => FpTrunc, "fpext" => FpExt, "fptoui" => FpToUi, "fptosi" => FpToSi, "uitofp" => UiToFp, "sitofp" => SiToFp, "ptrtoint" => PtrToInt, "inttoptr" => IntToPtr, "bitcast" | "addrspacecast" => Bitcast, _ => return None }) }
fn cmp(w: &str, f: bool) -> Option<Cmp> { use Cmp::*; Some(match (w, f) { ("eq", _) => Eq, ("ne", _) => Ne, ("ugt", false) => Ugt, ("uge", false) => Uge, ("ult", false) => Ult, ("ule", false) => Ule, ("sgt", _) => Sgt, ("sge", _) => Sge, ("slt", _) => Slt, ("sle", _) => Sle, ("false", _) => FFalse, ("oeq", _) => Oeq, ("ogt", _) => Ogt, ("oge", _) => Oge, ("olt", _) => Olt, ("ole", _) => Ole, ("one", _) => One, ("ord", _) => Ord, ("ueq", _) => Ueq, ("ugt", true) => FUgt, ("uge", true) => FUge, ("ult", true) => FUlt, ("ule", true) => FUle, ("une", _) => Une, ("uno", _) => Uno, ("true", _) => FTrue, _ => return None }) }

/// Names inside one function: values and blocks.
struct Names { regs: HashMap<String, u32>, blocks: HashMap<String, u32>, list: Vec<String> }
impl Names { fn reg(&mut self, n: String) -> u32 { if let Some(r) = self.regs.get(&n) { return *r; } let r = self.list.len() as u32; self.list.push(n.clone()); self.regs.insert(n, r); r } }

fn op(p: &mut P, t: &Ty, n: &mut Names) -> R<Op> { if p.peek() == b'%' { p.i += 1; return Ok(Op::R(n.reg(p.name()))); } Ok(Op::K(Rc::new(p.k(t)?))) }
fn top(p: &mut P, n: &mut Names) -> R<(Ty, Op)> { let t = p.ty()?; let o = op(p, &t, n)?; Ok((t, o)) }
fn label(p: &mut P, n: &Names) -> R<u32> { p.see("label"); p.must(b'%')?; let b = p.name(); n.blocks.get(&b).copied().ok_or(format!("no block {b}")) }

/// Words between the parts of a call or a function that say something about values: only `byval` changes what happens.
pub fn words(p: &mut P, named: &HashMap<String, Ty>) -> R<Option<Ty>> {
    let mut by = None; loop { p.ws(); let a = p.i; let c = p.peek(); if c == b'"' { p.name(); if p.eat(b'=') { p.name(); } continue; } if !c.is_ascii_alphabetic() { return Ok(by); } let w = p.word();
        if w == "ptr" || w == "void" || w == "x86_fp80" || w == "metadata" || w == "token" || w == "opaque" || matches!(w, "float" | "double" | "half" | "fp128" | "label" | "bfloat" | "ppc_fp128" | "x86_mmx" | "x86_amx" | "target") || w.starts_with('i') && w[1..].parse::<u32>().is_ok() || p.s[a] == b'c' && p.s.get(a + 1) == Some(&b'"') || matches!(w, "null" | "undef" | "poison" | "true" | "false" | "zeroinitializer" | "none" | "splat" | "blockaddress" | "getelementptr" | "asm" | "dso_local_equivalent" | "no_cfi" | "icmp" | "fcmp" | "extractelement" | "insertelement" | "shufflevector" | "select" | "fneg" | "extractvalue" | "insertvalue" | "ptrauth") || cast(w).is_some() || bin(w).is_some() || w.is_empty() { p.i = a; return Ok(by); }
        if w == "align" { p.word(); continue; }
        if p.i < p.s.len() && p.s[p.i] == b'(' { if w == "byval" || w == "byref" && false { p.i += 1; by = Some(p.ty()?); p.must(b')')?; } else { p.round(); } } let _ = named; }
}
fn call(p: &mut P, n: &mut Names, named: &HashMap<String, Ty>) -> R<I> { let begin = p.i;
    p.flags(); words(p, named)?; p.flags(); words(p, named)?; let ret = p.ty()?; // `void (ptr, ...)` gives the whole type of the function; only what it returns matters here
    let ret = if ret == T::Opaque { let e = p.i; p.i = begin; p.flags(); words(p, named)?; p.flags(); words(p, named)?; let r = first(p)?; p.i = e; r } else { ret };
    let f = if p.see("asm") { p.flags(); while p.peek() != b'"' { if p.word().is_empty() { return Err(format!("asm: {}", p.rest())); } } let w = p.name(); p.must(b',')?; p.ws(); let how = p.name(); Op::K(Rc::new(K::Sym(if w.is_empty() { "asm:".into() } else { format!("asm:{w}:{how}") }))) } else { op(p, &T::Ptr, n)? }; p.must(b'(')?; let (mut args, mut rest) = (vec![], false); if !p.eat(b')') { loop { if p.peek() == b'.' { p.word(); rest = true; } else if p.see("metadata") { p.ws(); let mut d = 0; while p.i < p.s.len() { match p.s[p.i] { b'(' => d += 1, b')' if d > 0 => d -= 1, b')' | b',' if d == 0 => break, _ => {} } p.i += 1; } } else { let t = p.ty()?; let by = words(p, named)?; let o = op(p, &t, n)?; args.push((t, o, by)); } if p.eat(b')') { break; } p.must(b',')?; } }
    // More that is handed over: `[ "name"(values), … ]`, and whatever this function was given beyond what it has names for.
    let mut what = String::new(); loop { p.ws(); if p.peek() == b'#' { p.i += 1; p.word(); continue; } if p.peek() == b'"' { p.name(); if p.eat(b'=') { p.name(); } continue; } if p.peek() == b'[' { break; } let a = p.i; let w = p.word(); if w.is_empty() || matches!(w, "to" | "unwind") { p.i = a; break; } if p.i < p.s.len() && p.s[p.i] == b'(' { p.round(); } }
    let mut also = vec![]; if p.eat(b'[') { while !p.eat(b']') { if p.peek() != b'"' { return Err(format!("what is handed over: {}", p.rest())); } what.push_str(" and "); what.push_str(&p.name()); p.must(b'(')?; if !p.eat(b')') { loop { if p.see("metadata") { while !matches!(p.peek(), b',' | b')') { p.i += 1; } } else { also.push(top(p, n)?); } if p.eat(b')') { break; } p.must(b',')?; } } p.eat(b','); } }
    if rest { what.push_str(" and the rest"); } if !what.is_empty() { let mut l = vec![(T::Ptr, f)]; let by: Vec<String> = args.iter().enumerate().filter_map(|(i, x): (usize, &(Ty, Op, Option<Ty>))| Some(format!(" {i} by value {:?}", x.2.as_ref()?))).collect(); l.extend(args.into_iter().map(|a| (a.0, a.1))); l.extend(also); return Ok(I::Unknown(format!("call{what}{}", by.concat()), l)); }
    // Words for the processor stand for a call, since nothing is known about what they do. Without any words, they only keep a value where it is.
    if let Op::K(k) = &f { if matches!(&**k, K::Sym(s) if s == "asm:") { if ret == T::Void { return Ok(I::Nothing); } if args.len() == 1 && args[0].0 == ret { return Ok(I::Copy(ret, args.pop().unwrap().1)); } } }
    Ok(I::Call(ret, f, args))
}
pub fn first(p: &mut P) -> R<Ty> { match p.peek() { b'%' | b'[' | b'{' | b'<' => { let s = p.i; let t = p.ty()?; if t == T::Opaque { p.i = s; if p.s[s] == b'%' { p.i += 1; let n = p.name(); return Ok(p.named.get(&n).cloned().unwrap_or(T::Opaque)); } } Ok(t) } _ => { let a = p.i; let w = p.word(); if w == "target" { p.i = a; return p.ty(); } let s = w.to_string(); let mut q = P::new(&s, p.named); q.ty() } } }
/// An address worked out from another one: a fixed distance, and distances that depend on values.
fn at(t: Ty, l: Vec<(Ty, Op)>) -> (Op, i64, Vec<(i64, u32, Op)>) {
    let mut it = l.into_iter(); let base = it.next().unwrap().1; let (mut off, mut var, mut cur) = (0i64, vec![], None::<Ty>);
    for (it, o) in it { let (size, next): (i64, Ty) = match &cur { None => (t.size() as i64, t.clone()), Some(T::Struct(f, p)) => { let Op::K(k) = &o else { panic!() }; let i = match &**k { K::Int(i) => *i as usize, _ => 0 }; off += T::Struct(f.clone(), *p).offset(i) as i64; cur = Some(f[i].clone()); continue; } Some(c) => { let e = c.part(0); (e.size() as i64, e) } };
        match &o { Op::K(k) if matches!(**k, K::Int(_) | K::Zero) => { let b = it.bits(); let v = match &**k { K::Int(v) => ((*v << (128 - b)) as i128 >> (128 - b)) as i64, _ => 0 }; off = off.wrapping_add(v.wrapping_mul(size)); } _ => var.push((size, it.bits(), o)) } cur = Some(next); }
    let b = T::Ptr.bits().clamp(1, 64); (base, off << (64 - b) >> (64 - b), var) // addresses go round: there are no more of them than a pointer has bits for
}
fn line(s: &str, n: &mut Names, named: &HashMap<String, Ty>, b: &mut Block) -> R<()> {
    let mut p = P::new(s, named); let to = if p.peek() == b'%' { p.i += 1; let r = n.reg(p.name()); p.must(b'=')?; Some(r) } else { None };
    let dbg = s.rfind(", !dbg !").and_then(|i| s[i + 8..].split(|c: char| !c.is_ascii_digit()).next().and_then(|x| x.parse().ok())).unwrap_or(0);
    let mut w = p.word(); if matches!(w, "tail" | "musttail" | "notail") { w = p.word(); }
    // Ways out of a call that did not end well, and what is done on them. What was thrown is not known, as if a call had given it.
    let step = |b: &mut Block, to: Option<u32>, s: String, l: Vec<(Ty, Op)>| b.lines.push(Line { to, i: I::Unknown(s, l), dbg, field: 0, of: None, row: 0, loose: false });
    let i = match w {
        "landingpad" => { let a = p.i; I::Unknown(format!("what was thrown {}", s[a..].split(", !").next().unwrap().trim()), vec![]) }
        "resume" => { let x = top(&mut p, n)?; step(b, None, "throw on".into(), vec![x]); b.end = Some(End::Never); return Ok(()); }
        "catchpad" | "cleanuppad" => { p.see("within"); let mut l = vec![(T::Opaque, op(&mut p, &T::Opaque, n)?)]; p.must(b'[')?; while !p.eat(b']') { l.push(top(&mut p, n)?); p.eat(b','); } I::Unknown(w.into(), l) }
        "catchswitch" => { p.see("within"); let o = op(&mut p, &T::Opaque, n)?; step(b, to, w.into(), vec![(T::Opaque, o)]); p.must(b'[')?; let mut l = vec![]; while !p.eat(b']') { l.push(label(&mut p, n)?); p.eat(b','); } p.see("unwind"); if !p.see("to") { l.push(label(&mut p, n)?); } b.end = Some(End::Any(l)); return Ok(()); }
        "catchret" | "cleanupret" => { p.see("from"); let o = op(&mut p, &T::Opaque, n)?; step(b, None, w.into(), vec![(T::Opaque, o)]); b.end = Some(if w == "catchret" { p.see("to"); End::Go(label(&mut p, n)?) } else { p.see("unwind"); if p.see("to") { End::Never } else { End::Go(label(&mut p, n)?) } }); return Ok(()); }
        "va_arg" => { let x = top(&mut p, n)?; p.must(b',')?; let t = p.ty()?; I::Unknown(format!("the next one of the rest {t:?}"), vec![x]) }
        "addrspacecast" => { let from = p.i; let (t, a) = top(&mut p, n)?; p.see("to"); p.ty()?; I::Calc(format!("another memory {}", s[from..p.i].split(' ').filter(|x| !x.starts_with(['%', '@'])).collect::<Vec<_>>().join(" ")), vec![(t, a)]) }
        _ if bin(w).is_some() => { p.flags(); let (t, a) = top(&mut p, n)?; p.must(b',')?; let c = op(&mut p, &t, n)?; I::Bin(bin(w).unwrap(), t, a, c) }
        _ if cast(w).is_some() => { p.flags(); let (t, a) = top(&mut p, n)?; if !p.see("to") { return Err("to".into()); } let u = p.ty()?; I::Cast(cast(w).unwrap(), t, a, u) }
        "fneg" => { p.flags(); let (t, a) = top(&mut p, n)?; I::Neg(t, a) }
        "icmp" | "fcmp" => { p.flags(); let c = cmp(p.word(), w == "fcmp").ok_or("compare")?; let (t, a) = top(&mut p, n)?; p.must(b',')?; let d = op(&mut p, &t, n)?; I::Cmp(c, t, a, d) }
        "select" => { p.flags(); let (ct, c) = top(&mut p, n)?; p.must(b',')?; let (t, a) = top(&mut p, n)?; p.must(b',')?; let (_, d) = top(&mut p, n)?; I::Pick(t, c, a, d, ct.parts().is_some() || matches!(ct, T::Scale(..))) }
        "freeze" => { let (t, a) = top(&mut p, n)?; I::Copy(t, a) }
        "phi" => { p.flags(); let t = p.ty()?; let mut l = vec![]; while p.peek() == b'[' { p.must(b'[')?; let o = op(&mut p, &t, n)?; p.must(b',')?; p.must(b'%')?; let bn = p.name(); l.push((o, *n.blocks.get(&bn).ok_or("phi")?)); p.must(b']')?; if !p.eat(b',') || p.peek() != b'[' { break; } } b.phis.push((to.unwrap(), t, l)); return Ok(()); }
        "load" => { p.see("atomic"); p.flags(); let t = p.ty()?; p.must(b',')?; let (_, a) = top(&mut p, n)?; I::Load(t, a) }
        "store" => { p.see("atomic"); p.flags(); let (t, v) = top(&mut p, n)?; p.must(b',')?; let (_, a) = top(&mut p, n)?; I::Store(t, v, a) }
        "getelementptr" => { p.flags(); let t = p.ty()?; let mut l = vec![]; while p.eat(b',') { if p.peek() == b'!' { break; } p.flags(); l.push(top(&mut p, n)?); } if t.open() || l.iter().any(|x| x.0.parts().is_some() || matches!(x.0, T::Scale(..))) { I::Calc(format!("at {t:?} of {:?}", l.iter().map(|x| &x.0).collect::<Vec<_>>()), l) } else { let (o, d, v) = at(t, l); I::At(o, d, v) } }
        "alloca" => { p.see("inalloca"); p.see("swifterror"); let t = p.ty()?; let (mut al, mut c) = (t.align(), Op::K(Rc::new(K::Int(1)))); let mut ct = T::Int(32); while p.eat(b',') { if p.see("align") { al = p.word().parse().unwrap_or(16); } else if p.peek() == b'!' || p.see("addrspace") { break; } else { let (t, o) = top(&mut p, n)?; ct = t; c = o; } } I::Room(t.size(), al.max(1), ct, c) }
        "extractvalue" => { let (t, a) = top(&mut p, n)?; let mut l = vec![]; while p.eat(b',') { if p.peek() == b'!' { break; } l.push(p.word().parse().map_err(|_| "index")?); } I::Take(t, a, l) }
        "insertvalue" => { let (t, a) = top(&mut p, n)?; p.must(b',')?; let (u, c) = top(&mut p, n)?; let mut l = vec![]; while p.eat(b',') { if p.peek() == b'!' { break; } l.push(p.word().parse().map_err(|_| "index")?); } I::Put(t, a, u, c, l) }
        "extractelement" => { let (t, a) = top(&mut p, n)?; p.must(b',')?; let (u, i) = top(&mut p, n)?; I::TakeAt(t, a, u, i) }
        "insertelement" => { let (t, a) = top(&mut p, n)?; p.must(b',')?; let (_, v) = top(&mut p, n)?; p.must(b',')?; let (u, i) = top(&mut p, n)?; I::PutAt(t, a, v, u, i) }
        "shufflevector" => { let (t, a) = top(&mut p, n)?; p.must(b',')?; let (_, c) = top(&mut p, n)?; p.must(b',')?; let m = p.ty()?; let l = match p.k(&m)? { K::Many(l) => l.iter().map(|(_, k)| if let K::Int(i) = k { *i as u32 } else { 0 }).collect(), _ => vec![0; m.parts().unwrap_or(1)] }; I::Mix(t, a, c, l) }
        "call" => { if s.contains("@llvm.dbg.") || s.contains("@llvm.lifetime.") || s.contains("@llvm.assume(") || s.contains("@llvm.experimental.noalias") { if let Some(x) = mark(s, n, named) { b.marks.push(x); } return Ok(()); } call(&mut p, n, named)? }
        "invoke" => { let c = call(&mut p, n, named)?; b.lines.push(Line { to, i: c, dbg, field: 0, of: None, row: 0, loose: false }); if !p.see("to") { return Err(format!("where to after a call: {}", p.rest())); } let a = label(&mut p, n)?; p.see("unwind"); let u = label(&mut p, n)?; b.end = Some(End::Try(a, u)); return Ok(()); }
        "atomicrmw" => { p.flags(); let o = p.word().to_string(); let (_, a) = top(&mut p, n)?; p.must(b',')?; let (t, v) = top(&mut p, n)?; I::Rmw(o, t, a, v) }
        "cmpxchg" => { p.see("weak"); p.flags(); let (_, a) = top(&mut p, n)?; p.must(b',')?; let (t, c) = top(&mut p, n)?; p.must(b',')?; let (_, v) = top(&mut p, n)?; I::Swap(t, a, c, v) }
        "fence" => I::Nothing,
        "br" => { b.end = Some(if p.peek() == b'l' { End::Go(label(&mut p, n)?) } else { let (_, c) = top(&mut p, n)?; p.must(b',')?; let x = label(&mut p, n)?; p.must(b',')?; End::If(c, x, label(&mut p, n)?) }); return Ok(()); }
        "switch" => { let (t, v) = top(&mut p, n)?; p.must(b',')?; let d = label(&mut p, n)?; p.must(b'[')?; let (mut l, mut wide) = (vec![], false); while !p.eat(b']') { let t = p.ty()?; let k = match p.k(&t)? { K::Int(k) => k, K::Wide(_) => { wide = true; 0 } _ => return Err("case".into()) }; p.must(b',')?; l.push((k, label(&mut p, n)?)); }
            if wide { let to = l.iter().map(|x| x.1).chain([d]).collect(); step(b, None, format!("one of {}", &s[s.find('[').unwrap()..]), vec![(t, v)]); b.end = Some(End::Any(to)); return Ok(()); } b.end = Some(End::Switch(t, v, d, l)); return Ok(()); }
        "indirectbr" => { let (_, v) = top(&mut p, n)?; p.must(b',')?; p.must(b'[')?; let mut l = vec![]; while !p.eat(b']') { l.push(label(&mut p, n)?); p.eat(b','); } b.end = Some(End::Jump(v, l)); return Ok(()); }
        "ret" => { b.end = Some(End::Ret(if p.see("void") { None } else { Some(top(&mut p, n)?) })); return Ok(()); }
        "unreachable" => { b.end = Some(End::Never); return Ok(()); }
        "callbr" => { let c = match call(&mut p, n, named)? { I::Nothing | I::Copy(..) => I::Unknown("words for the processor".into(), vec![]), c => c }; b.lines.push(Line { to, i: c, dbg, field: 0, of: None, row: 0, loose: false }); if !p.see("to") { return Err(format!("where to after a call: {}", p.rest())); } let mut l = vec![label(&mut p, n)?]; p.must(b'[')?; while !p.eat(b']') { l.push(label(&mut p, n)?); p.eat(b','); } b.end = Some(End::Any(l)); return Ok(()); }
        _ => return Err(format!("nothing is known about {w}")),
    };
    // Another memory than the usual one: what is there is not told apart further.
    let i = if p.space == 0 { i } else { let space = p.space; match i { I::Load(t, a) => I::Unknown(format!("read {t:?} from memory {space}"), vec![(T::Ptr, a)]), I::Store(t, v, a) => I::Unknown(format!("write {t:?} to memory {space}"), vec![(t, v), (T::Ptr, a)]), I::Rmw(o, t, a, v) => I::Unknown(format!("at once {o} {t:?} in memory {space}"), vec![(T::Ptr, a), (t, v)]), I::Swap(t, a, c, v) => I::Unknown(format!("at once swap {t:?} in memory {space}"), vec![(T::Ptr, a), (t.clone(), c), (t, v)]), i => i } };
    let field = s.rfind(", !tbaa !").and_then(|i| s[i + 9..].split(|c: char| !c.is_ascii_digit()).next().and_then(|x| x.parse().ok())).unwrap_or(0); let of = if let I::At(..) = &i { s.find("getelementptr ").and_then(|k| s[k + 14..].trim_start_matches("inbounds ").strip_prefix('%')).and_then(|x| x.split(',').next()).map(|x| x.trim_matches('"').into()) } else { None }; let loose = w == "fence" || matches!(w, "load" | "store") && { let x = if w == "load" { s.split(" = load ").nth(1) } else { s.trim_start().strip_prefix("store ") }.unwrap_or(""); x.starts_with("atomic") || x.starts_with("volatile") }; b.lines.push(Line { to, i, dbg, field, of, row: 0, loose }); Ok(())
}
/// Which variable of the source a value is, as the compiler wrote it down for debuggers.
fn mark(s: &str, n: &mut Names, named: &HashMap<String, Ty>) -> Option<(u32, Op)> { let a = s.find("@llvm.dbg.value(metadata ").or(s.find("@llvm.dbg.declare(metadata "))?; let r = &s[a..]; let mut p = P::new(&r[r.find("metadata ")? + 9..], named); if p.peek() == b'!' { return None; } let (_, o) = top(&mut p, n).ok()?; let v = r.split("metadata !").nth(1)?; if !r.contains("!DIExpression()") { return None; } Some((v.split(|c: char| !c.is_ascii_digit()).next()?.parse().ok()?, o)) }

pub fn read(text: &str) -> R<Module> { all(text, false) }
/// Only the types and the functions.
pub fn code(text: &str) -> R<Module> { all(text, true) }
fn all(text: &str, code: bool) -> R<Module> {
    let mut m = Module::default(); let lines: Vec<&str> = text.lines().collect(); lay(lines.iter().take_while(|l| !l.starts_with("define")).find_map(|l| l.strip_prefix("target datalayout = \"")?.strip_suffix('"')).unwrap_or(""));
    // Types may be named before they are described, so they are gone over until nothing is new.
    let decl: Vec<(&str, &str)> = lines.iter().filter(|l| l.starts_with('%')).filter_map(|l| l.split_once(" = type ")).collect(); let key = |s: &str| s[1..].trim_matches('"').to_string(); let mut left = decl;
    while !left.is_empty() { let was = left.len(); let mut next = vec![]; for (n, t) in left { let known = { let mut ok = true; let b = t.as_bytes(); let mut i = 0; while i < b.len() { if b[i] == b'%' { let mut p = P { s: b, i: i + 1, named: &m.types, space: 0 }; let x = p.name(); if !m.types.contains_key(&x) { ok = false; } i = p.i; } else { i += 1; } } ok }; if known { let v = P::new(t, &m.types).ty()?; m.types.insert(key(n), v); } else { next.push((n, t)); } } if next.len() == was { for (n, _) in next { m.types.insert(key(n), T::Opaque); } break; } left = next; }
    let mut funs = vec![]; let mut i = 0; while i < lines.len() {
        let l = lines[i]; i += 1; let c = l.as_bytes().first().copied().unwrap_or(0);
        if code && c != b'd' { continue; }
        if c == b'@' { global(l, &mut m).map_err(|e| format!("{e}\n  in {}", &l[..l.len().min(200)]))?; }
        else if l.starts_with("declare") { let mut p = P::new(&l[7..], &m.types); while p.eat(b'!') { p.word(); } words(&mut p, &m.types)?; let t = first(&mut p).map_err(|e| format!("{e}\n  in {l}"))?; words(&mut p, &m.types)?; p.must(b'@')?; let n = p.name(); m.outside.insert(n, (t, l.contains("..."))); }
        else if l.starts_with("define") {
            let mut e = i; while lines[e] != "}" { e += 1; }
            funs.push((i, e)); i = e + 1;
        } else if c == b'!' && l.as_bytes().get(1).is_some_and(|c| c.is_ascii_digit()) { if let Some((n, t)) = l[1..].split_once(" = ") { m.meta.insert(n.parse().unwrap(), t.trim_start_matches("distinct ").to_string()); } }
    }
    for f in crate::each(&funs, |(i, e)| { let l = lines[*i - 1]; fun(l, *i as u32 - 1, &lines[*i..*e], &m.types).map_err(|x| format!("{x}\n  in {}", &l[..l.len().min(160)])) }) { let f = f?; m.of.insert(f.name.clone(), m.funs.len()); m.funs.push(f); }
    for (i, g) in m.globals.iter().enumerate() { m.gof.insert(g.name.clone(), i); } Ok(m)
}
fn dbg(l: &str) -> u32 { l.rfind("!dbg !").and_then(|i| l[i + 6..].split(|c: char| !c.is_ascii_digit()).next().and_then(|x| x.parse().ok())).unwrap_or(0) }
fn global(l: &str, m: &mut Module) -> R<()> {
    let mut p = P::new(l, &m.types); p.i = 1; let name = p.name(); p.must(b'=')?; let mut ext = false; let constant; loop { let w = p.word(); match w { "external" | "extern_weak" => ext = true, "global" => { constant = false; break; } "constant" => { constant = true; break; } "alias" | "ifunc" => { p.ty()?; p.must(b',')?; p.see("ptr"); let k = p.k(&T::Ptr)?; m.alias.push((name, k)); return Ok(()); } "" => return Err("global".into()), _ => { if p.peek() == b'(' { p.round(); } } } }
    let ty = p.ty()?; let init = if ext { None } else { Some(p.k(&ty)?) }; let align = l.find(", align ").and_then(|i| l[i + 8..].split(|c: char| !c.is_ascii_digit()).next().and_then(|x| x.parse().ok())).unwrap_or(ty.align()); m.globals.push(Global { name, ty, init, align, constant, dbg: dbg(l) }); Ok(())
}
fn fun(head: &str, row: u32, body: &[&str], named: &HashMap<String, Ty>) -> R<Fun> {
    let mut p = P::new(&head[6..], named); words(&mut p, named)?; let ret = first(&mut p)?; words(&mut p, named)?; p.must(b'@')?; let name = p.name(); p.must(b'(')?; let mut n = Names { regs: HashMap::new(), blocks: HashMap::new(), list: vec![] }; let (mut params, mut more) = (vec![], false);
    if !p.eat(b')') { loop { if p.peek() == b'.' { p.word(); more = true; } else { let t = p.ty()?; let by = words(&mut p, named)?; let r = if p.eat(b'%') { let x = p.name(); n.reg(x) } else { let x = format!("arg{}", params.len()); n.reg(x) }; params.push((t, r, by)); } if p.eat(b')') { break; } p.must(b',')?; } }
    // A long switch is written over many lines: they are put back together first.
    let mut rows: Vec<String> = vec![]; let mut at: Vec<u32> = vec![]; let mut open = false; for (i, l) in body.iter().enumerate() { if l.is_empty() || l.starts_with(';') { continue; } if open { let r = rows.last_mut().unwrap(); r.push(' '); r.push_str(l.trim()); if l.trim_start().starts_with(']') { open = false; } continue; } rows.push(l.to_string()); at.push(row + 1 + i as u32); let t = l.trim_start(); if t.starts_with("switch ") && t.ends_with('[') { open = true; } else if l.starts_with(' ') && (t.starts_with("to label") || t.starts_with("unwind label") || t.starts_with("cleanup") || t.starts_with("catch ") || t.starts_with("filter ")) && rows.len() > 1 && !t.starts_with("cleanupret") && !t.starts_with("cleanuppad") { let x = rows.pop().unwrap(); at.pop(); let r = rows.last_mut().unwrap(); r.push(' '); r.push_str(x.trim()); } }
    let is_label = |l: &str| !l.starts_with(' ') && (l.contains(':')); let lname = |l: &str| { if let Some(r) = l.strip_prefix('"') { r.split('"').next().unwrap().to_string() } else { l.split(':').next().unwrap().to_string() } };
    let mut blocks = vec![]; if !rows.first().is_some_and(|l| is_label(l)) { let k = params.iter().filter(|_| true).count(); let e = (0..=k).rev().find(|k| !n.regs.contains_key(&k.to_string()) && (*k == 0 || n.regs.contains_key(&(k - 1).to_string()))).unwrap_or(0).to_string(); n.blocks.insert(e.clone(), 0); blocks.push(Block { name: e, ..Default::default() }); }
    for l in &rows { if is_label(l) { let x = lname(l); n.blocks.insert(x.clone(), blocks.len() as u32); blocks.push(Block { name: x, ..Default::default() }); } }
    let mut k = if rows.first().is_some_and(|l| is_label(l)) { usize::MAX } else { 0 }; for (l, at) in rows.iter().zip(&at) { if is_label(l) { k = k.wrapping_add(1); continue; } let b = &mut blocks[k]; let was = b.lines.len(); line(l, &mut n, named, b).map_err(|e| format!("{e}\n  at {}", l.trim()))?; if b.lines.len() > was { b.lines[was].row = *at; } if b.end.is_some() { b.row = *at; } }
    Ok(Fun { name, ret, params, more, blocks, regs: n.list.len() as u32, dbg: dbg(head), names: n.list, row })
}
/// One field of what the compiler wrote down about the source: `name: "Proto"`, `size: 32`, `elements: !45`.
pub fn tag<'a>(s: &'a str, k: &str) -> Option<&'a str> { let mut at = 0; loop { let i = s[at..].find(k)? + at; let ok = i > 0 && matches!(s.as_bytes()[i - 1], b'(' | b' ') && s[i + k.len()..].starts_with(": "); if ok { let r = &s[i + k.len() + 2..]; return Some(if let Some(q) = r.strip_prefix('"') { &q[..q.find('"')?] } else { let e = r.find([',', ')']).unwrap_or(r.len()); &r[..e] }); } at = i + 1; } }
pub fn refer(s: &str, k: &str) -> Option<u32> { tag(s, k)?.strip_prefix('!')?.parse().ok() }
impl I {
    /// Every value this uses, with its type.
    pub fn each(&mut self, f: &mut dyn FnMut(&Ty, &mut Op)) {
        match self {
            I::Bin(_, t, a, b) | I::Cmp(_, t, a, b) | I::Mix(t, a, b, _) => { f(t, a); f(t, b); } I::Neg(t, a) | I::Copy(t, a) | I::Cast(_, t, a, _) | I::Take(t, a, _) => f(t, a),
            I::Pick(t, c, a, b, many) => { let ct = if *many { T::Vec(t.parts().unwrap_or(1) as u32, Rc::new(T::Int(1))) } else { T::Int(1) }; f(&ct, c); f(t, a); f(t, b); }
            I::Load(_, a) => f(&T::Ptr, a), I::Store(t, v, a) => { f(t, v); f(&T::Ptr, a); } I::At(b, _, l) => { f(&T::Ptr, b); for (_, n, o) in l { f(&T::Int(*n), o); } } I::Room(_, _, t, c) => f(t, c),
            I::Put(t, a, u, b, _) | I::TakeAt(t, a, u, b) => { f(t, a); f(u, b); } I::PutAt(t, a, v, u, i) => { f(t, a); f(&t.part(0), v); f(u, i); } I::Call(_, g, l) => { f(&T::Ptr, g); for (t, a, _) in l { f(t, a); } }
            I::Rmw(_, t, a, v) => { f(&T::Ptr, a); f(t, v); } I::Swap(t, a, c, v) => { f(&T::Ptr, a); f(t, c); f(t, v); } I::Nothing => {} I::Calc(_, l) | I::Unknown(_, l) => for (t, o) in l { f(t, o); }
        }
    }
}
impl End { pub fn each(&mut self, f: &mut dyn FnMut(&Ty, &mut Op)) { match self { End::If(c, ..) => f(&T::Int(1), c), End::Switch(t, v, ..) => f(t, v), End::Jump(v, _) => f(&T::Ptr, v), End::Ret(Some((t, v))) => f(t, v), _ => {} } } }
impl Module {
    pub fn list(&self, id: u32) -> Vec<u32> { self.meta.get(&id).map(|s| s.trim_start_matches("!{").trim_end_matches('}').split(", ").filter_map(|x| x.strip_prefix('!')?.parse().ok()).collect()).unwrap_or_default() }
    pub fn info(&self, id: u32) -> &str { self.meta.get(&id).map(|s| s.as_str()).unwrap_or("") }
}
