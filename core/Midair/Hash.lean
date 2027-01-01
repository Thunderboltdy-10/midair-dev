/-!
# A short name for a long text

SHA-256, as in FIPS 180-4. It is only used to keep maps small. That two texts with the same digest are the same text is assumed, not proven.
-/
namespace Midair.Hash

def ks : Array UInt32 := #[
  0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
  0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
  0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
  0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2]

def rot (x : UInt32) (n : UInt32) : UInt32 := (x >>> n) ||| (x <<< (32 - n))

structure St where
  a : UInt32 := 0x6a09e667
  b : UInt32 := 0xbb67ae85
  c : UInt32 := 0x3c6ef372
  d : UInt32 := 0xa54ff53a
  e : UInt32 := 0x510e527f
  f : UInt32 := 0x9b05688c
  g : UInt32 := 0x1f83d9ab
  h : UInt32 := 0x5be0cd19

def at_ (w : Array UInt32) (i : Nat) : UInt32 := (w[i]?).getD 0

def block (s : St) (m : Array UInt32) : St := Id.run do
  let mut w := m
  for i in [16:64] do
    let x := at_ w (i - 15)
    let y := at_ w (i - 2)
    w := w.push (at_ w (i - 16) + (rot x 7 ^^^ rot x 18 ^^^ (x >>> 3)) + at_ w (i - 7) + (rot y 17 ^^^ rot y 19 ^^^ (y >>> 10)))
  let mut t := s
  for i in [0:64] do
    let x := t.h + (rot t.e 6 ^^^ rot t.e 11 ^^^ rot t.e 25) + ((t.e &&& t.f) ^^^ ((t.e ^^^ 0xffffffff) &&& t.g)) + at_ ks i + at_ w i
    let y := (rot t.a 2 ^^^ rot t.a 13 ^^^ rot t.a 22) + ((t.a &&& t.b) ^^^ (t.a &&& t.c) ^^^ (t.b &&& t.c))
    t := { a := x + y, b := t.a, c := t.b, d := t.c, e := t.d + x, f := t.e, g := t.f, h := t.g }
  return { a := s.a + t.a, b := s.b + t.b, c := s.c + t.c, d := s.d + t.d, e := s.e + t.e, f := s.f + t.f, g := s.g + t.g, h := s.h + t.h }

def bytesOf (x : UInt32) : List UInt8 := [(x >>> 24).toUInt8, (x >>> 16).toUInt8, (x >>> 8).toUInt8, x.toUInt8]

def sha256 (l : List UInt8) : List UInt8 := Id.run do
  let mut s : St := {}
  let mut m : Array UInt32 := #[]
  let mut w : UInt32 := 0
  let mut n := 0
  for b in l do
    w := (w <<< 8) ||| b.toUInt32
    n := n + 1
    if n % 4 == 0 then m := m.push w; w := 0
    if n % 64 == 0 then s := block s m; m := #[]
  let bits := n * 8
  let zeros := (119 - n % 64) % 64
  for b in (128 : UInt8) :: (List.replicate zeros 0 ++ bytesOf (UInt32.ofNat (bits / 4294967296)) ++ bytesOf (UInt32.ofNat (bits % 4294967296))) do
    w := (w <<< 8) ||| b.toUInt32
    n := n + 1
    if n % 4 == 0 then m := m.push w; w := 0
    if n % 64 == 0 then s := block s m; m := #[]
  return [s.a, s.b, s.c, s.d, s.e, s.f, s.g, s.h].flatMap bytesOf

/-- The first half of it, which is enough. -/
def short (l : List UInt8) : List UInt8 := (sha256 l).take 16
end Midair.Hash
