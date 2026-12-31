// How the address of somebody is written, on every system.
pub fn addr(p: &Peer) -> SocketAddr { SocketAddr::new(if p.family == 4 { IpAddr::V4(Ipv4Addr::new(p.addr[0], p.addr[1], p.addr[2], p.addr[3])) } else { IpAddr::V6(Ipv6Addr::from(p.addr)) }, p.port) }
pub fn peer(a: &SocketAddr) -> Peer { let mut addr = [0; 16]; match a.ip() { IpAddr::V4(x) => addr[..4].copy_from_slice(&x.octets()), IpAddr::V6(x) => addr = x.octets() } Peer { family: if a.is_ipv4() { 4 } else { 6 }, port: a.port(), addr } }
/// Where a call goes: `4 <address in hex> <port>`, `6 …`, or `u <path>`.
pub fn peer_of(to: &str) -> Option<Peer> { let w: Vec<&str> = to.split(' ').collect(); let [f @ ("4" | "6"), a, p] = w[..] else { return None }; let mut addr = [0u8; 16]; for (i, b) in addr.iter_mut().enumerate() { *b = u8::from_str_radix(a.get(i * 2..i * 2 + 2)?, 16).ok()?; } Some(Peer { family: f.parse().ok()?, port: p.parse().ok()?, addr }) }
