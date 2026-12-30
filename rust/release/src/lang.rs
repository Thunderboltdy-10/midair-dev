//! Everything that is about one language and not about programs in general: what its own library is called, how its
//! compiler names things, and what tells two things with the same name apart. Nothing in here decides anything.
use crate::fast::*;
use crate::read::*;
use std::borrow::Cow;
use std::sync::atomic::{AtomicBool, Ordering::Relaxed};

// ---- Rust

/// Is this something of the language itself? Its pointers are what their types say, whatever they look like inside.
pub fn standard(name: &str) -> bool { let n = name.strip_prefix("enum2$<").unwrap_or(name); ["core", "alloc", "std", "hashbrown"].iter().any(|c| n.strip_prefix(c).is_some_and(|r| r.is_empty() || r.starts_with("::"))) || ["ref$<", "ref_mut$<", "slice2$<", "str$", "ptr_", "dyn$<", "impl$<"].iter().any(|c| n.starts_with(c)) }
/// The packages in the linker's name of something, each with the number that sets its versions apart: `2QxK7gM75DC_4rand`.
pub fn packages(name: &str, l: &mut Vec<Word>) { l.clear(); if !name.starts_with("_R") { return; } let b = name.as_bytes(); let mut i = 2; while let Some(k) = name[i..].find("Cs") { let from = i + k + 2; i = from; let mut e = from; while e < b.len() && b[e].is_ascii_alphanumeric() { e += 1; } if e >= b.len() || b[e] != b'_' || e == from { continue; } let mut d = e + 1; while d < b.len() && b[d].is_ascii_digit() { d += 1; } let Ok(n) = name[e + 1..d].parse::<usize>() else { continue }; let d = if b.get(d) == Some(&b'_') { d + 1 } else { d }; if n == 0 || d + n > b.len() || !name.is_char_boundary(d + n) { continue; } let x = word(&name[from..d + n]); if !l.contains(&x) { l.push(x); } i = d + n; } }
/// Is it the language's own, or one of the few functions the compiler adds?
pub fn plain_own(name: &str) -> bool { standard(name) || name.starts_with("__rust") }
/// The file name of a package, as the linker knows it, with the number of this build of it.
pub fn package(file: &str) -> Option<String> { let (k, h) = file.rsplit(['/', '\\']).next()?.strip_prefix("lib")?.strip_suffix(".rlib")?.rsplit_once('-')?; Some(format!("{h} lib {k}")) }
/// `closure_env$3` is what `closure$3` has with it: they have one number together.
pub fn along(name: &str) -> Option<String> { name.strip_suffix("_env$").map(|n| format!("{n}$")) }
/// The value an enum's case is told apart by, and which enum: `Kind::DISCR_EXACT`.
pub fn case(name: &str) -> Option<(&str, &str)> { name.rsplit_once("::").filter(|x| x.1.starts_with("DISCR_")) }
/// The names of the traits in a type: what is behind those is only known by what can be asked of it.
pub fn traits(name: &str) -> Vec<&str> { name.match_indices("dyn$<").map(|(k, _)| { let x = &name[k + 5..]; let mut d = 0; let e = x.char_indices().find(|(_, c)| { match c { '<' | '(' => d += 1, '>' | ')' if d > 0 => d -= 1, '>' | ',' if d == 0 => return true, _ => {} } false }).map_or(x.len(), |e| e.0); x[..e].trim() }).collect() }
pub fn any_of(name: &str) -> String { format!("dyn$<{name}>") }
/// What is behind these gives itself back as whatever it is asked for by name.
pub fn anything(name: &str) -> bool { matches!(name, "core::any::Any" | "core::error::Error") }
/// Is this the table of what a type does for a trait? Says which trait.
pub fn table(name: &str) -> Option<&str> { let t = name.strip_prefix("impl$<")?.strip_suffix(">::vtable$")?; let mut depth = 0; let mut cut = 0; for (i, c) in t.char_indices() { match c { '<' => depth += 1, '>' => depth -= 1, ',' if depth == 0 => cut = i, _ => {} } } Some(t[cut + 1..].trim()) }
/// A function that says which number a type has.
pub fn numbers(name: &str) -> bool { name.starts_with("core::any::impl$0::type_id<") }
/// Many things have the same name in here (`_::impl$0::deserialize::__Visitor`).
pub fn unnamed(name: &str) -> bool { name.contains("::_::") }
/// Only there for whoever debugs.
pub fn only_said(name: &str) -> bool { name.ends_with("::VariantNames") }
/// Pointers that code does not follow by itself: it calls something for that.
pub fn closed(name: &str) -> bool { name.starts_with("core::ptr::non_null::NonNull<") || name.starts_with("ptr_") }
/// What a pointer to it leads to may be anything.
pub fn nothing(name: &str) -> bool { name == "tuple$<>" || name.ends_with("::c_void") }
pub fn raw(name: &str) -> bool { ["NonNull<", "ptr_mut$<", "ptr_const$<", "AtomicPtr<"].iter().any(|x| name.contains(x)) }
/// Things that are a pointer but not by their type: whether what it leads to is a part of it, only in its name, or not said at all.
pub enum Holds { Part, Name, Unsaid }
pub fn holds(name: &str) -> Option<Holds> { if name.starts_with("core::ptr::non_null::NonNull<") { return Some(Holds::Part); } if name.starts_with("core::sync::atomic::Atomic") && name.contains("ptr_") || name.starts_with("core::sync::atomic::AtomicPtr<") { return Some(if name.contains("tuple$<>") || name.contains("c_void") || name.contains("<u8>") { Holds::Unsaid } else { Holds::Name }); } None }

// ---- C and C++

/// What a thing is called in the program ends here. What follows tells it apart from others with the same name: the linker's
/// name, `in` and the function it is in, or `=` and the file nobody outside of can see it.
pub const MORE: char = '\u{1}';
pub fn plain(name: &str) -> &str { match name.as_bytes().iter().position(|b| *b == 1) { Some(i) => &name[..i], None => name } }
/// Does the compiler that made this say it is C or C++? `r` is what it says about itself, `file` what it made this for.
pub fn c_like(r: &[u8], file: &str) -> bool { if r[0] == 1 && !NUMBERS.load(Relaxed) && !system(file) { NUMBERS.store(true, Relaxed); } if r[0] < 2 && r[1] & 4 != 0 && !system(file) { WHOLE.store(true, Relaxed); } r[0] < 2 }
/// Was the program made as a whole by the linker (`/GL`)? Then functions no longer agree on how they are called, and none can be replaced alone.
pub fn whole() -> bool { WHOLE.load(Relaxed) }
static WHOLE: AtomicBool = AtomicBool::new(false);
/// Did this come with the compiler or the system? Such code was made before the program and knows nothing of it.
pub fn system(file: &str) -> bool { let f = file.to_ascii_lowercase().replace('/', "\\"); ["\\vc\\tools\\msvc\\", "\\windows kits\\", "d:\\a\\_work\\"].iter().any(|p| f.contains(p)) }
/// Things without a name of their own have a number in it (`<lambda_1>`, `__l2`), which `names` takes care of.
static NUMBERS: AtomicBool = AtomicBool::new(false);
fn lambda(name: &str) -> bool { name.contains("<lambda_") || name.contains("::__l") }
/// Is there a number in it that only counts?
pub fn counts(name: &str) -> bool { name.as_bytes().contains(&b'$') || NUMBERS.load(Relaxed) && lambda(name) }
/// What the numbers follow in a name, and where what they may be in ends: what the linker calls something is exact.
pub fn number_at(name: &str, i: usize) -> Option<usize> { let s = &name.as_bytes()[i..]; let (n, ok): (usize, &[u8]) = match s[0] { b'$' => (1, b""), b'<' if s.starts_with(b"<lambda_") => (8, b">"), b'_' if s.starts_with(b"__l") && name[..i].ends_with("::") => (3, b"::"), _ => return None }; let e = s[n..].iter().take_while(|c| c.is_ascii_digit()).count(); (e > 0 && s[n + e..].starts_with(ok)).then_some(i + n) }
pub fn exact(name: &str) -> usize { let b = name.as_bytes(); let mut i = 0; while let Some(k) = b[i..].iter().position(|c| *c == 1) { i += k; if !b[i + 1..].starts_with(b"in ") { return i; } i += 1; } b.len() }
/// Where something is at home, for what is numbered there: what is in no other thing belongs to the file.
pub fn root(name: &str) -> &str { let r = name.split("::").next().unwrap_or(""); if r.starts_with("<lambda_") { "<lambda_" } else { r } }

/// What is inside of a function is called `` `f'::`2'::x `` in functions and `f::__l2::x` in types. Here it is always the latter.
pub fn spelled(name: Cow<str>) -> Cow<str> {
    if !name.as_bytes().contains(&b'`') || !name.contains("'::`") { return name; } let b = name.as_bytes(); let block = |i: usize| { let n = b[i.min(b.len())..].iter().skip(1).take_while(|c| c.is_ascii_digit()).count(); (b.get(i) == Some(&b'`') && n > 0 && b.get(i + 1 + n) == Some(&b'\'')).then_some(i + 1 + n) };
    let (mut gone, mut open) = (vec![], vec![]); for i in 0..b.len() { match b[i] { b'`' => open.push(i), b'\'' => if let Some(a) = open.pop() { if name[i + 1..].starts_with("::") && block(i + 3).is_some() || block(a) == Some(i) { gone.extend([a, i]); } }, _ => {} } }
    let mut out = String::with_capacity(name.len()); for (i, c) in name.char_indices() { if gone.contains(&i) { if block(i).is_some() { out.push_str("__l"); } } else { out.push(c); } } out.into()
}
/// Something only its own file can see: another file may have something else with this name.
pub fn hidden(name: &str, file: &str) -> Word { if lambda(name) { word(name) } else { word(&format!("{name}{MORE}={file}")) } }
/// Which file a name says it is hidden in, and where that starts.
pub fn home(name: &str) -> Option<(usize, &str)> { let i = name.as_bytes().windows(2).rposition(|w| w == b"\x01=")?; Some((i + 2, &name[i + 2..])) }
/// The same file may lie somewhere else in the other build. It is the one whose way there ends the same for longest.
pub fn files(o: &Build, n: &Build) -> Map<String, String> {
    let all = |b: &Build| -> Vec<&'static str> { let mut l: Vec<&str> = b.homes.iter().map(|w| text(*w)).collect(); l.sort(); l.dedup(); l }; let (a, b) = (all(o), all(n)); let same = |x: &str, y: &str| x.rsplit(['/', '\\']).zip(y.rsplit(['/', '\\'])).take_while(|(x, y)| x.eq_ignore_ascii_case(y)).count();
    // Only those whose last part is the same can be meant.
    let last = |x: &str| x.rsplit(['/', '\\']).next().unwrap_or("").to_ascii_lowercase(); let by = |l: &[&'static str]| { let mut m: Map<String, Vec<usize>> = Map::default(); for (i, x) in l.iter().enumerate() { m.entry(last(x)).or_default().push(i); } m }; let (am, bm) = (by(&a), by(&b));
    let best = |x: &str, l: &[&str], m: &Map<String, Vec<usize>>| -> Option<usize> { let s: Vec<(usize, usize)> = m.get(&last(x))?.iter().map(|i| (if x == l[*i] { usize::MAX } else { same(x, l[*i]) }, *i)).collect(); let top = s.iter().max()?.0; let mut t = s.iter().filter(|k| k.0 == top); let i = t.next()?.1; t.next().is_none().then_some(i) };
    b.iter().enumerate().filter_map(|(i, x)| { let k = best(x, &a, &am)?; (a[k] != *x && best(a[k], &b, &bm) == Some(i)).then(|| (x.to_string(), a[k].to_string())) }).collect()
}

/// What only programs in C and C++ need while they are read.
#[derive(Default)] pub struct Own { /** Functions that did not come with the compiler. */ pub loose: Set<u32>, /** Variables inside of functions, with the function. */ pub inside: Vec<(u32, u32)>, /** What the linker calls such functions. */ pub public: Vec<(u32, Word)>, /** Types that no other file can see, with the number of theirs. */ pub secret: Vec<(u32, Word)> }
/// The part of a linker's name that says it is only known in one file: `?A0x96869a85`.
pub fn number_of(unique: &str) -> Option<Word> { let i = unique.find("?A0x")?; let r = &unique[i..]; Some(word(&r[..r.find('@').unwrap_or(r.len())])) }
/// The name of a type without what each compiler counts in its own way: the numbers of files, of blocks and of lambdas. More
/// than one type may be left with it.
pub fn loosely(name: &str) -> Option<String> {
    let b = name.as_bytes(); let hex = |i: usize| b.len() >= i + 8 && b[i..i + 8].iter().all(|c| c.is_ascii_hexdigit()); let mut out = String::new(); let (mut i, mut from) = (0, 0); let mut cut = |a: usize, e: usize, from: &mut usize| { out.push_str(&name[*from..a]); *from = e; e };
    while i < b.len() { let r = &b[i..]; i = if r.starts_with(b"<lambda_") { cut(i + 8, i + 8 + r[8..].iter().take_while(|c| c.is_ascii_digit()).count(), &mut from) } else if r.starts_with(b"?A0x") && hex(i + 4) { cut(i + 4, i + 12, &mut from) } else if r[0] == b'`' && hex(i + 1) { cut(i, i + 9, &mut from) }
        else if r[0] == b'?' { let n = if r.get(1).is_some_and(|c| c.is_ascii_digit()) { 1 } else { match r[1..].iter().take_while(|c| (b'A'..=b'P').contains(c)).count() { 0 => 0, n if r.get(n + 1) == Some(&b'@') => n + 1, _ => 0 } }; if n > 0 && r[n + 1..].starts_with(b"??") { cut(i + 1, i + 1 + n, &mut from) } else { i + 1 } } else { i + 1 }; }
    if from == 0 { return None; } out.push_str(&name[from..]); Some(out)
}
/// `.?AUItem@shop@@` is `shop::Item`.
pub fn said(name: &str) -> String { let n = name.strip_prefix("name:").unwrap_or(name); match n.strip_prefix(".?A").and_then(|x| x.strip_suffix("@@")) { Some(x) if x.len() > 1 && !x.contains(['?', '$', '<']) => x[1..].split('@').rev().collect::<Vec<_>>().join("::"), _ => n.into() } }
/// One compiler makes a function for one thing or many that are deleted, the other one only for one.
pub fn also(name: &str) -> Option<String> { name.strip_prefix("??_E").map(|r| format!("??_G{r}")) }
/// What cleans up or goes on after an exception is a function of its own for the system, but a part of the one it is named after:
/// nothing else ever runs it.
pub fn piece(name: &str) -> bool { let n = plain(name).trim_end_matches(|c: char| c.is_ascii_digit()); ["dtor$", "catch$", "filt$", "fin$"].iter().any(|x| n.strip_suffix(x).is_some_and(|r| r.ends_with(['$', ':']))) }
/// A function that makes or ends a variable before or after everything else: how the linker's name of such a one starts.
pub fn prepares(name: &str) -> Option<&'static str> { let n = name.strip_prefix("`dynamic ")?; Some(if n.starts_with("init") { "??__E" } else { "??__F" }) }
/// A variable that some code has to fill before anybody uses it has a second one next to it that leads to that code.
pub fn filled(name: &str) -> Option<&str> { plain(name).strip_suffix("$initializer$") }
impl Own {
    /// Gives functions the linker's name in addition, which has everything in it that they take, and variables inside of
    /// functions the function they are in. Types only one file can see get their file.
    pub fn complete(mut self, b: &mut Build) {
        b.loose = self.loose; if !self.public.is_empty() { self.public.sort_unstable(); self.public.dedup(); let of = |at: u32| { let i = self.public.partition_point(|x| x.0 < at); self.public[i..].iter().take_while(move |x| x.0 == at).map(|x| x.1) };
            for f in b.funcs.iter_mut().filter(|f| f.open && b.loose.contains(&f.at)) { let name = text(f.name); if lambda(name) { continue; } let last = crate::compare::last_part(name); let fits = |m: &Word| { let m = text(*m); let Some(m) = m.strip_prefix('?') else { return m == name }; m.starts_with(&format!("{last}@")) || m.starts_with(&format!("?${last}@")) || m.starts_with("?0") && !last.starts_with('~') || m.starts_with("?1") && last.starts_with('~') || m.starts_with('?') && last.starts_with("operator") };
                let mut l: Vec<Word> = of(f.at).collect(); if l.len() > 1 { l.retain(fits); } if let [m] = l[..] { if m != f.name { f.name = word(&format!("{name}{MORE}{}", text(m))); } } } }
        b.publics = self.public; if !self.inside.is_empty() { let by: Map<u32, Word> = { let want: Set<u32> = self.inside.iter().map(|x| x.1).collect(); b.funcs.iter().filter(|f| want.contains(&f.at)).map(|f| (f.at, f.name)).collect() }; let inside: Map<u32, u32> = self.inside.iter().copied().collect(); for d in b.data.iter_mut().chain(&mut b.threads) { if let Some(f) = inside.get(&d.at).and_then(|f| by.get(f)) { d.name = word(&format!("{}{MORE}in {}", plain(text(d.name)), text(*f))); } } }
        if self.secret.is_empty() { return; } let secret: Map<u32, Word> = self.secret.into_iter().collect(); let mut of: Map<Word, Word> = Map::default();
        for f in b.funcs.iter().filter(|f| !f.open && f.ty != 0) { let Some((_, file)) = home(text(f.name)) else { continue }; let mut l: Vec<(u32, u8)> = b.list(f.locals).iter().chain([&f.ty]).map(|t| (*t, 0)).collect(); while let Some((t, d)) = l.pop() { if let Some(n) = secret.get(&t) { of.entry(*n).or_insert_with(|| word(file)); } if d > 3 { continue; } match b.ty(t) { Type::Pointer(u) | Type::Same(u) | Type::Array(u, _) => l.push((u, d + 1)), Type::Call { args, back } => l.extend(b.list(args).iter().copied().chain([back]).map(|t| (t, d + 1))), _ => {} } } }
        for (i, n) in secret { let k = (i - b.first) as usize; if let Type::Parts { name, .. } = &mut b.types[k] { *name = word(&format!("{}{MORE}={}", text(*name), text(*of.get(&n).unwrap_or(&n)))); } }
    }
}
