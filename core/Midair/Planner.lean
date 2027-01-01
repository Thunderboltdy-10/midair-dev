import Midair.Check
/-!
# Making a plan

Nothing here has to be trusted: whatever it makes goes through the checker. It matches parts by name, finds what is not the same, and follows
everything backwards that can reach such a part, in both versions, until nothing is added.
-/
namespace Midair

/-- Goes through both lists at once. Both are in order. -/
def pair (a b : Map) : Array (Option Nat) × Array (Option Nat) := Id.run do
  let mut to := Array.replicate a.parts.size none
  let mut back := Array.replicate b.parts.size none
  let mut j := 0
  for h : i in [0:a.parts.size] do
    let p := a.parts[i]'(Membership.get_elem_helper h rfl)
    for _ in [0:b.parts.size] do
      match b.at? j with
      | none => break
      | some q =>
        if Name.lt q.name p.name then j := j + 1
        else
          if q.name == p.name && q.kind == p.kind && q.role == p.role then to := to.set! i (some j); back := back.set! j (some i)
          break
  return (to, back)

/-- Who uses each part. -/
def users (m : Map) : Array (List Nat) := Id.run do
  let mut out := Array.replicate m.parts.size []
  let mut i := 0
  for p in m.parts do
    for j in p.uses do out := out.modify j (i :: ·)
    i := i + 1
  return out

/-- Everything that leads to one of `start`. -/
def spread (size edges : Nat) (next : Nat → List Nat) (start : List Nat) : Array Bool := Id.run do
  let mut seen := Array.replicate size false
  let mut todo := start
  for _ in [0:edges + start.length + 1] do
    match todo with
    | [] => break
    | x :: rest =>
      if (seen[x]?).getD true then todo := rest
      else
        seen := seen.set! x true
        todo := next x ++ rest
  return seen

def propose (a b : Map) : Plan := Id.run do
  let (to, back) := pair a b
  let n := a.parts.size
  let m := b.parts.size
  let c : Plan := { touchedA := #[], touchedB := #[], fresh := #[], to, back }
  let ua := users a
  let ub := users b
  let edges := a.parts.foldl (fun s p => s + p.uses.length) 0 + b.parts.foldl (fun s p => s + p.uses.length) 0 + 2 * (n + m)
  -- Parts of the new version come after those of the old one.
  let mut seeds := []
  for i in [0:n] do
    if let some p := a.at? i then
      let same := !p.unknown && match c.goes i with | some j => (match b.at? j with | some q => p.alike c q | none => false) | none => false
      if !same then seeds := i :: seeds
  for j in [0:m] do
    if let some q := b.at? j then if q.unknown || (c.came j).isNone then seeds := (n + j) :: seeds
  let both := spread (n + m) edges (fun x =>
    if x < n then (match c.goes x with | some j => [n + j] | none => []) ++ (ua[x]?).getD []
    else (match c.came (x - n) with | some i => [i] | none => []) ++ ((ub[x - n]?).getD []).map (n + ·)) seeds
  let c := { c with touchedA := both.extract 0 n, touchedB := both.extract n (n + m) }
  let mut fill := []
  if c.newCells b then
    for j in [0:m] do
      if let some q := b.at? j then
        if q.unknown || q.hidden && q.kind != .contract then fill := j :: fill
        if q.kind == .cell && (c.came j).isNone then fill := q.writes.map (·.1) ++ fill
  return { c with fresh := spread m edges (fun x => (ub[x]?).getD []) fill }

/-! ## What the plan comes to -/

def Plan.names (m : Map) (p : Nat → Part → Bool) : List Name :=
  (List.range m.parts.size).filterMap fun i => match m.at? i with | some x => if p i x then some x.name else none | none => none

def merge (a b : List Name) : List Name := dedup ((a ++ b).mergeSort fun x y => !Name.lt y x)

/-- What can begin in either version and can reach a change: this waits. -/
def Plan.gates (c : Plan) (a b : Map) : List Name := merge (Plan.names a fun i p => p.root && c.ta i) (Plan.names b fun j q => q.root && c.tb j)
/-- Code that is new or not the same. -/
def Plan.swaps (c : Plan) (a b : Map) : List Name :=
  Plan.names b fun j q => q.kind == .code && match c.came j with | some i => (match a.at? i with | some p => p.digest != q.digest | none => true) | none => true
/-- What runs once, because the running program was started without it. -/
def Plan.runs (c : Plan) (b : Map) : List Name := Plan.names b fun j q => q.kind == .start && (c.came j).isNone
def Plan.cells (c : Plan) (b : Map) : List Name := Plan.names b fun j q => q.kind == .cell && (c.came j).isNone

def places (x : Array Bool) : List Nat := (List.range x.size).filter fun i => (x[i]?).getD false
def spots (n : Nat) (l : List Nat) : Array Bool := l.foldl (fun s i => s.set! i true) (Array.replicate n false)

/-- What is signed: which two builds, and the marks. Where each part went is found again by everybody who reads it. -/
def Plan.val (c : Plan) (a b : Map) : Val :=
  .list [.num 1, .text a.build, .text b.build, .list ((places c.touchedA).map .num), .list ((places c.touchedB).map .num), .list ((places c.fresh).map .num),
    .list ((c.gates a b).map .text), .list ((c.swaps a b).map .text), .list ((c.runs b).map .text), .list ((c.cells b).map .text)]

/-- Reads a plan for two maps. What it says will be done has to be what follows from its marks. -/
def Plan.read (a b : Map) (v : Val) : Option Plan :=
  match v with
  | .list (.num 1 :: .text x :: .text y :: ta :: tb :: fr :: _) => do
    if x != a.build || y != b.build then none else
    let ta ← ta.many Val.nat?
    let tb ← tb.many Val.nat?
    let fr ← fr.many Val.nat?
    let (to, back) := pair a b
    let c : Plan := { touchedA := spots a.parts.size ta, touchedB := spots b.parts.size tb, fresh := spots b.parts.size fr, to, back }
    if c.val a b == v then some c else none
  | _ => none

end Midair
