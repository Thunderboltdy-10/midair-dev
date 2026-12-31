/// How long an instruction of this processor is. None where there cannot be one.
pub fn length(b: &[u8]) -> Option<usize> { laid(b).map(|p| p.0) }
/// The same, and where in it the distance to a place stands that is given as seen from here, if there is one.
pub fn laid(b: &[u8]) -> Option<(usize, Option<usize>)> { let mut near = None;
    let at = |i: usize| b.get(i).copied(); let (mut i, mut short, mut wide) = (0, false, false);
    loop { match at(i)? { 0x66 => short = true, 0x26 | 0x2e | 0x36 | 0x3e | 0x64 | 0x65 | 0x67 | 0xf0 | 0xf2 | 0xf3 => {} _ => break } i += 1; if i > 14 { return None; } }
    if at(i)? & 0xf0 == 0x40 { wide = at(i)? & 8 != 0; i += 1; } let number = if short && !wide { 2 } else { 4 }; let op = at(i)?; i += 1;
    let second = |o: u8| matches!(o, 0x70..=0x73 | 0xa4 | 0xac | 0xba | 0xc2 | 0xc4..=0xc6) as usize;
    // Whether it says what it works on, and how many bytes come at the end.
    let (mut place, mut rest) = match op {
        0x0f => { let o = at(i)?; i += 1; match o { 0x38 => { i += 1; (true, 0) } 0x3a => { i += 1; (true, 1) } 0x0f => (true, 1), 0x80..=0x8f => (false, 4), 0x05..=0x09 | 0x0b | 0x0e | 0x30..=0x37 | 0x77 | 0xa0..=0xa2 | 0xa8..=0xaa | 0xc8..=0xcf => (false, 0), 0x04 | 0x0a | 0x0c | 0x24..=0x27 | 0x39 | 0x3b..=0x3f | 0xa6 | 0xa7 => return None, o => (true, second(o)) } }
        0xc5 => { let o = at(i + 1)?; i += 2; (o != 0x77, second(o)) }
        0xc4 | 0x62 => { let n = if op == 0xc4 { 2 } else { 3 }; let map = at(i)? & if op == 0xc4 { 0x1f } else { 7 }; let o = at(i + n)?; i += n + 1; match map { 1 => (op == 0x62 || o != 0x77, second(o)), 3 => (true, 1), 2 | 5 | 6 => (true, 0), _ => return None } }
        0x00..=0x3f => match op & 7 { 0..=3 => (true, 0), 4 => (false, 1), 5 => (false, number), _ => return None },
        0x50..=0x5f | 0x6c..=0x6f | 0x90..=0x99 | 0x9b..=0x9f | 0xa4..=0xa7 | 0xaa..=0xaf | 0xc3 | 0xc9 | 0xcb | 0xcc | 0xcf | 0xd7 | 0xec..=0xef | 0xf1 | 0xf4 | 0xf5 | 0xf8..=0xfd => (false, 0),
        0x63 | 0x84..=0x8f | 0xd0..=0xd3 | 0xd8..=0xdf | 0xfe | 0xff => (true, 0), 0x68 | 0xa9 => (false, number), 0x69 | 0x81 | 0xc7 => (true, number), 0x6b | 0x80 | 0x83 | 0xc0 | 0xc1 | 0xc6 => (true, 1),
        0x6a | 0x70..=0x7f | 0xa8 | 0xb0..=0xb7 | 0xcd | 0xe0..=0xe7 | 0xeb => (false, 1), 0xa0..=0xa3 => (false, 8), 0xb8..=0xbf => (false, if wide { 8 } else { number }), 0xc2 | 0xca => (false, 2), 0xc8 => (false, 3), 0xe8 | 0xe9 => (false, 4),
        0xf6 | 0xf7 => (true, if at(i)? >> 3 & 7 < 2 { if op == 0xf6 { 1 } else { number } } else { 0 }), _ => return None };
    if place { let m = at(i)?; i += 1; let (how, on) = (m >> 6, m & 7); if how != 3 && on == 4 { if how == 0 && at(i)? & 7 == 5 { rest += 4; } i += 1; } match how { 0 if on == 5 => { near = Some(i); rest += 4 } 1 => rest += 1, 2 => rest += 4, _ => {} } place = false; } let _ = place;
    if i + rest <= b.len() && i + rest <= 15 { Some((i + rest, near)) } else { None }
}
