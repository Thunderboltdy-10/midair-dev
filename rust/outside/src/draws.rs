// Some processors give chance to whoever asks them, and nobody else hears what they said. The places in a program where they are asked are found in its code. The first
// byte of each then becomes one that only a system may use, so that the program stops there, and midair gives it the chance that it asked for.
/// Whether the processor is asked for chance at `k`. Bytes that only look like it lie everywhere, so the code is read from `from` on, where surely an instruction
/// begins. Where nobody knows such a place, all who start a little before it have to come to it: they fall into step after a few instructions.
pub fn draws(b: &[u8], k: usize, from: Option<usize>) -> bool {
    if k + 3 > b.len() || b[k] != 0x0f || b[k + 1] != 0xc7 || b[k + 2] < 0xf0 { return false; } let end = k + 3;
    let comes = |mut c: usize| { while c < end { let m = length(&b[c..])?; if c + m == end { return Some(b[c..k].iter().all(|x| *x == 0x66 || x & 0xf0 == 0x40)); } c += m; } Some(false) };
    if let Some(c) = from { return c < end && comes(c) == Some(true); } let (mut all, mut some) = (0, 0); for c in end.saturating_sub(99)..end.saturating_sub(35) { if let Some(y) = comes(c) { all += 1; some += y as u32; } } all > 40 && some == all
}
/// Who stopped at such a place: which of its registers wants the chance, how many bytes of it, and how long the instruction is.
pub unsafe fn drawn_to(at: *const u8) -> Option<(usize, usize, usize)> { let (mut k, mut n, mut rex) = (0, 4, 0); loop { match *at.add(k) { 0x66 => n = 2, b if b & 0xf0 == 0x40 => rex = b, 0xf4 => break, _ => return None } k += 1; if k > 4 { return None; } } let m = *at.add(k + 2); if *at.add(k + 1) != 0xc7 || m < 0xf0 { return None; } Some(((m & 7 | (rex & 1) << 3) as usize, if rex & 8 != 0 { 8 } else { n }, k + 3)) }
/// What is in the register then. That it worked is said by one of the flags, and the others are off.
pub fn drawn_in(was: u64, v: u64, n: usize) -> u64 { match n { 8 => v, 2 => was & !0xffff | v & 0xffff, _ => v & 0xffff_ffff } } pub const FLAGS: u64 = 0x8d5;
