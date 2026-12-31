//! What a name stands for. Whoever answers that lives outside, and may answer something else tomorrow, or only after a long time. So what the one in front is told
//! is kept, and whoever lives through that again is told the same, at once. Only what nobody has asked yet is really asked.
use super::*; use std::fmt::Write;

#[cfg(target_os = "macos")] use mac::looking;
#[cfg(not(target_os = "macos"))] fn looking<R>(f: impl FnOnce() -> R) -> R { f() }
#[cfg(target_os = "macos")] extern "C" { static mut h_errno: c_int; fn gethostbyname(n: P8) -> *mut hostent; fn gethostbyname2(n: P8, f: c_int) -> *mut hostent; fn gethostbyaddr(a: *const c_void, n: socklen_t, f: c_int) -> *mut hostent; }
#[cfg(not(target_os = "macos"))] extern "C" { fn __h_errno_location() -> *mut c_int; }
#[cfg(target_os = "macos")] unsafe fn herr() -> *mut c_int { &raw mut h_errno }
#[cfg(not(target_os = "macos"))] unsafe fn herr() -> *mut c_int { __h_errno_location() }
#[cfg(target_os = "macos")] macro_rules! sys { ($n:ident($($a:ty),*) -> $r:ty) => { $n as unsafe extern "C" fn($($a),*) -> $r }; }
#[cfg(not(target_os = "macos"))] macro_rules! sys { ($n:ident($($a:ty),*) -> $r:ty) => { real!($n($($a),*) -> $r) }; }
extern "C" { fn inet_pton(f: c_int, s: P8, o: *mut c_void) -> c_int; fn inet_ntop(f: c_int, a: *const c_void, o: *mut c_char, n: socklen_t) -> P8; }

fn hex(b: &[u8]) -> String { b.iter().fold(String::new(), |mut s, x| { let _ = write!(s, "{x:02x}"); s }) }
fn bytes(s: &str) -> Vec<u8> { (0..s.len() / 2).filter_map(|i| u8::from_str_radix(s.get(i * 2..i * 2 + 2)?, 16).ok()).collect() }
unsafe fn text(p: P8) -> String { if p.is_null() { "-".into() } else { hex(std::ffi::CStr::from_ptr(p).to_bytes()) } }
unsafe fn raw<'a>(p: *const c_void, n: usize) -> &'a [u8] { std::slice::from_raw_parts(p as *const u8, n) }
/// What was said to this question back then, if this life has not come any further yet.
fn known(key: &str) -> Option<String> { again()?; ask(&format!("named {key}")).filter(|r| r != "=" && !r.is_empty()) }
unsafe fn tell(key: &str, said: &str) { let (e, h) = (*errno(), *herr()); ask(&format!("name {key} {said}")); *errno() = e; *herr() = h; }
/// An address that is written out is no name, so nobody is asked.
unsafe fn plain(n: P8) -> bool { let mut a = [0u64; 2]; [AF_INET, AF_INET6].iter().any(|f| inet_pton(*f, n, a.as_mut_ptr() as _) == 1) }

type Info = unsafe extern "C" fn(P8, P8, *const addrinfo, *mut *mut addrinfo) -> c_int;
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn getaddrinfo(n: P8, s: P8, h: *const addrinfo, o: *mut *mut addrinfo) -> c_int {
    let f: Info = real!(getaddrinfo(P8, P8, *const addrinfo, *mut *mut addrinfo) -> c_int); if n.is_null() || o.is_null() || world().is_none() || plain(n) { return looking(|| f(n, s, h, o)); }
    let w = if h.is_null() { [-1, 0, 0, 0] } else { [(*h).ai_flags, (*h).ai_family, (*h).ai_socktype, (*h).ai_protocol] }; let key = format!("a,{},{},{},{},{},{}", text(n), text(s), w[0], w[1], w[2], w[3]);
    if let Some(r) = known(&key).and_then(|v| infos(&v, w[0].max(0), f, o)) { return r; }
    let r = looking(|| f(n, s, h, o)); let mut said = format!("{r},{}", *errno()); if r == 0 { let mut p = *o; while !p.is_null() { let a = &*p; let (port, scope, at): (u16, u32, &[u8]) = match a.ai_family { AF_INET => { let s = &*(a.ai_addr as *const sockaddr_in); (s.sin_port, 0, raw(&s.sin_addr as *const _ as _, 4)) } AF_INET6 => { let s = &*(a.ai_addr as *const sockaddr_in6); (s.sin6_port, s.sin6_scope_id, raw(&s.sin6_addr as *const _ as _, 16)) } _ => { p = a.ai_next; continue } };
        let _ = write!(said, ";{},{},{},{port},{scope},{},{}", a.ai_family, a.ai_socktype, a.ai_protocol, hex(at), text(a.ai_canonname)); p = a.ai_next; } } tell(&key, &said); r
}
/// The system makes the pieces, since it is also who takes them back: one for each address, written out.
unsafe fn infos(v: &str, flags: c_int, f: Info, o: *mut *mut addrinfo) -> Option<c_int> {
    let mut l = v.split(';'); let (r, e) = l.next()?.split_once(',')?; let r: c_int = r.parse().ok()?; if r != 0 { *errno() = e.parse().ok()?; return Some(r); }
    let mut first: *mut addrinfo = std::ptr::null_mut(); let mut last = &raw mut first; for x in l { let ok = (|| { let x: Vec<&str> = x.split(',').collect(); let [fam, kind, proto, port, scope, at, canon] = x[..] else { return None }; let mut h: addrinfo = std::mem::zeroed(); h.ai_flags = AI_NUMERICHOST; h.ai_family = fam.parse().ok()?; h.ai_socktype = kind.parse().ok()?; h.ai_protocol = proto.parse().ok()?;
            let at = bytes(at); if at.len() != if h.ai_family == AF_INET { 4 } else { 16 } { return None; } let mut t = [0 as c_char; 64]; if inet_ntop(h.ai_family, at.as_ptr() as _, t.as_mut_ptr(), 64).is_null() { return None; } let mut one = std::ptr::null_mut(); if f(t.as_ptr(), std::ptr::null(), &h, &mut one) != 0 || one.is_null() { return None; }
            let a = &mut *one; if !a.ai_next.is_null() { freeaddrinfo(a.ai_next); a.ai_next = std::ptr::null_mut(); } a.ai_flags = flags; *last = one; last = &raw mut a.ai_next; let port = port.parse().ok()?; if a.ai_family == AF_INET { (*(a.ai_addr as *mut sockaddr_in)).sin_port = port; } else { let s = &mut *(a.ai_addr as *mut sockaddr_in6); s.sin6_port = port; s.sin6_scope_id = scope.parse().ok()?; }
            if canon != "-" { let mut c = bytes(canon); c.push(0); free(a.ai_canonname as _); a.ai_canonname = strdup(c.as_ptr() as _); } Some(()) })(); if ok.is_none() { if !first.is_null() { freeaddrinfo(first); } return None; } }
    if first.is_null() { return None; } *o = first; Some(0)
}
#[cfg_attr(not(target_os = "macos"), no_mangle)] pub unsafe extern "C" fn getnameinfo(a: *const sockaddr, n: socklen_t, h: *mut c_char, hl: socklen_t, s: *mut c_char, sl: socklen_t, k: c_int) -> c_int {
    let f = real!(getnameinfo(*const sockaddr, socklen_t, *mut c_char, socklen_t, *mut c_char, socklen_t, c_int) -> c_int); let look = || looking(|| f(a, n, h, hl, s, sl, k)); if a.is_null() || h.is_null() || hl == 0 || k & NI_NUMERICHOST != 0 || world().is_none() { return look(); }
    let who = match (*a).sa_family as c_int { AF_INET if n as usize >= std::mem::size_of::<sockaddr_in>() => { let s = &*(a as *const sockaddr_in); format!("{}:{}", hex(raw(&s.sin_addr as *const _ as _, 4)), s.sin_port) } AF_INET6 if n as usize >= std::mem::size_of::<sockaddr_in6>() => { let s = &*(a as *const sockaddr_in6); format!("{}:{}:{}", hex(raw(&s.sin6_addr as *const _ as _, 16)), s.sin6_port, s.sin6_scope_id) } _ => return look() };
    let serv = !s.is_null() && sl > 0; let key = format!("n,{who},{k},{}", serv as u8); let put = |o: *mut c_char, n: socklen_t, t: &str| { let mut b = bytes(t); b.push(0); if b.len() > n as usize { return false; } std::ptr::copy_nonoverlapping(b.as_ptr(), o as _, b.len()); true };
    if let Some(r) = known(&key).and_then(|v| { let v: Vec<&str> = v.split(',').collect(); let [r, e, x, y] = v[..] else { return None }; let r: c_int = r.parse().ok()?; if r != 0 { *errno() = e.parse().ok()?; return Some(r); } (put(h, hl, x) && (!serv || put(s, sl, y))).then_some(0) }) { return r; }
    let r = look(); if r != EAI_OVERFLOW { tell(&key, &format!("{r},{},{},{}", *errno(), if r == 0 { text(h) } else { "-".into() }, if r == 0 && serv { text(s) } else { "-".into() })); } r
}

// ---- The older way to ask
unsafe fn host(p: *const hostent, e: c_int) -> String { if p.is_null() { return format!("{e}"); } let h = &*p; let list = |mut l: *mut *mut c_char, n: Option<usize>| { let mut o = vec![]; while !l.is_null() && !(*l).is_null() { o.push(n.map_or_else(|| text(*l), |n| hex(raw(*l as _, n)))); l = l.add(1); } o.join("/") }; format!("0;{};{};{};{};{}", text(h.h_name), h.h_addrtype, h.h_length, list(h.h_aliases, None), list(h.h_addr_list, Some(h.h_length.max(0) as usize))) }
/// Puts all of it into the room that is there. Says how it went: there is somebody, there is nobody and why, or the room is too small.
enum Found { Yes, No(c_int), Small }
unsafe fn found(v: &str, h: *mut hostent, room: *mut u8, n: usize) -> Option<Found> {
    let v: Vec<&str> = v.split(';').collect(); let [_, name, fam, len, also, at] = v[..] else { return v[0].parse().ok().map(Found::No) }; let split = |s: &str| s.split('/').filter(|s| !s.is_empty()).map(bytes).collect::<Vec<_>>(); let (also, at) = (split(also), split(at)); let word = std::mem::size_of::<usize>(); let skip = room.align_offset(16); let lists = (also.len() + at.len() + 2) * word; let mut name = bytes(name); name.push(0);
    if skip + lists + at.len() * 16 + name.len() + also.iter().map(|a| a.len() + 1).sum::<usize>() > n { return Some(Found::Small); } let (p, mut to) = (room.add(skip) as *mut *mut c_char, room.add(skip + lists)); let mut k = 0; let mut put = |b: &[u8], end: usize| { std::ptr::copy_nonoverlapping(b.as_ptr(), to, b.len()); let r = to as *mut c_char; to = to.add(end); r };
    let addrs = p; for a in &at { *p.add(k) = put(a, 16); k += 1; } *p.add(k) = std::ptr::null_mut(); k += 1; let aliases = p.add(k); for a in &also { let mut a = a.clone(); a.push(0); *p.add(k) = put(&a, a.len()); k += 1; } *p.add(k) = std::ptr::null_mut();
    (*h).h_name = put(&name, name.len()); (*h).h_aliases = aliases; (*h).h_addrtype = fam.parse().ok()?; (*h).h_length = len.parse().ok()?; (*h).h_addr_list = addrs; Some(Found::Yes)
}
/// What this returns stays in one place that the next question uses again, as always with these.
unsafe fn old_way(key: String, look: impl FnOnce() -> *mut hostent) -> *mut hostent {
    std::thread_local! { static LAST: std::cell::Cell<*mut c_void> = const { std::cell::Cell::new(std::ptr::null_mut()) }; } const N: usize = 1 << 14;
    if let Some(v) = known(&key) { let mut p = LAST.get(); if p.is_null() { p = libc::calloc(1, N); LAST.set(p); } if !p.is_null() { match found(&v, p as _, (p as *mut u8).add(64), N - 64) { Some(Found::Yes) => return p as _, Some(Found::No(e)) => { *herr() = e; return std::ptr::null_mut(); } _ => {} } } }
    let r = looking(look); tell(&key, &host(r, *herr())); r
}
unsafe fn by_name(n: P8, f: c_int) -> Option<String> { (!n.is_null() && world().is_some() && !plain(n)).then(|| format!("h,{},{f}", text(n))) }
unsafe fn by_addr(a: *const c_void, n: socklen_t, f: c_int) -> Option<String> { (!a.is_null() && world().is_some() && matches!(n, 4 | 16)).then(|| format!("r,{},{f}", hex(raw(a, n as usize)))) }
#[cfg_attr(not(target_os = "macos"), export_name = "gethostbyname")] pub unsafe extern "C" fn gethostbyname_(n: P8) -> *mut hostent { let f = sys!(gethostbyname(P8) -> *mut hostent); match by_name(n, AF_INET) { Some(k) => old_way(k, || f(n)), None => looking(|| f(n)) } }
#[cfg_attr(not(target_os = "macos"), export_name = "gethostbyname2")] pub unsafe extern "C" fn gethostbyname2_(n: P8, w: c_int) -> *mut hostent { let f = sys!(gethostbyname2(P8, c_int) -> *mut hostent); match by_name(n, w) { Some(k) => old_way(k, || f(n, w)), None => looking(|| f(n, w)) } }
#[cfg_attr(not(target_os = "macos"), export_name = "gethostbyaddr")] pub unsafe extern "C" fn gethostbyaddr_(a: *const c_void, l: socklen_t, w: c_int) -> *mut hostent { let f = sys!(gethostbyaddr(*const c_void, socklen_t, c_int) -> *mut hostent); match by_addr(a, l, w) { Some(k) => old_way(k, || f(a, l, w)), None => looking(|| f(a, l, w)) } }
/// Here whoever asks brings the room for the answer.
#[cfg(not(target_os = "macos"))] unsafe fn with_room(key: Option<String>, h: *mut hostent, b: *mut c_char, n: size_t, o: *mut *mut hostent, e: *mut c_int, look: impl FnOnce() -> c_int) -> c_int {
    let Some(key) = key else { return look() }; if let Some(v) = known(&key) { match found(&v, h, b as _, n) { Some(Found::Yes) => { *o = h; return 0; } Some(Found::No(x)) => { *o = std::ptr::null_mut(); *e = x; return 0; } Some(Found::Small) => { *o = std::ptr::null_mut(); *e = -1; *errno() = ERANGE; return ERANGE; } None => {} } }
    let r = look(); if r != ERANGE { tell(&key, &host(*o, *e)); } r
}
#[cfg(not(target_os = "macos"))] #[no_mangle] pub unsafe extern "C" fn gethostbyname_r(n: P8, h: *mut hostent, b: *mut c_char, l: size_t, o: *mut *mut hostent, e: *mut c_int) -> c_int { let f = real!(gethostbyname_r(P8, *mut hostent, *mut c_char, size_t, *mut *mut hostent, *mut c_int) -> c_int); with_room(by_name(n, AF_INET), h, b, l, o, e, || f(n, h, b, l, o, e)) }
#[cfg(not(target_os = "macos"))] #[no_mangle] pub unsafe extern "C" fn gethostbyname2_r(n: P8, w: c_int, h: *mut hostent, b: *mut c_char, l: size_t, o: *mut *mut hostent, e: *mut c_int) -> c_int { let f = real!(gethostbyname2_r(P8, c_int, *mut hostent, *mut c_char, size_t, *mut *mut hostent, *mut c_int) -> c_int); with_room(by_name(n, w), h, b, l, o, e, || f(n, w, h, b, l, o, e)) }
#[cfg(not(target_os = "macos"))] #[no_mangle] pub unsafe extern "C" fn gethostbyaddr_r(a: *const c_void, k: socklen_t, w: c_int, h: *mut hostent, b: *mut c_char, l: size_t, o: *mut *mut hostent, e: *mut c_int) -> c_int { let f = real!(gethostbyaddr_r(*const c_void, socklen_t, c_int, *mut hostent, *mut c_char, size_t, *mut *mut hostent, *mut c_int) -> c_int); with_room(by_addr(a, k, w), h, b, l, o, e, || f(a, k, w, h, b, l, o, e)) }
