import Midair.Program
/-!
# One register for one thing

Compilers use a register again when they no longer need what was in it. Here each use gets a register of its own, together with exactly the steps whose
value it can see, so that two things which only shared a register have nothing to do with each other.
-/
namespace Midair.Form

def Ins.renamed (i : Ins) (give : Nat → Nat) (look : Nat → Nat) : Ins :=
  let args := fun (l : List Arg) => l.map fun (r, n) => (look r, n)
  match i with
  | .const d t => .const (give d) t | .move d a => .move (give d) (look a) | .work d t l => .work (give d) t (l.map look) | .test d t l => .test (give d) t (l.map look) | .mix d t l => .mix (give d) t (l.map look) | .make d t => .make (give d) t
  | .func d f l => .func (give d) f (l.map look) | .held d j => .held (give d) j | .get d o t => .get (give d) (look o) t | .put o t a => .put (look o) t (look a)
  | .take d o j t => .take (give d) (look o) (look j) t | .fill o j a => .fill (look o) (look j) (look a) | .read d g => .read (give d) g | .write g a => .write g (look a)
  | .call d f l => .call (give d) f (args l) | .send d o t l => .send (give d) (look o) t (args l) | .apply d a l => .apply (give d) (look a) (args l)
  | .sift d a k => .sift (give d) (look a) k
  | .ask d t l => .ask (give d) t (args l) | .tie d t s l => .tie (give d) t s (args l) | .branch c l => .branch (look c) l | .ret a => .ret (look a) | .fail a => .fail (look a) | .jump l => .jump l | .wait => .wait

/-- Where the steps of a function can go on, without failures. -/
def Fn.after (f : Fn) (i : Nat) : List Nat := match (f.code[i]?).getD (.ret 0) with
  | .jump l => [l] | .branch _ l => [i + 1, l] | .ret _ | .fail _ => [] | _ => [i + 1]

/-- The steps whose value somebody sees who looks at a register just before a step. Each step is there by its number, what a function gets comes after all steps, and then what a handler gets. -/
def seen (f : Fn) (before : Array (List Nat)) (width r : Nat) : Nat → List Nat → Array Bool → List Nat → List Nat
  | 0, _, _, out => out
  | _ + 1, [], _, out => out
  | n + 1, i :: todo, been, out =>
    if (been[i]?).getD true then seen f before width r n todo been out else
    let been := been.set! i true
    let size := f.code.size
    let out := if i == 0 then (size + r) :: out else out
    let caught := f.tries.zipIdx.filter fun ((_, _, h, _), _) => h == i
    let out := (caught.filterMap fun ((_, _, _, q), k) => if q == r then some (size + width + k) else none) ++ out
    let fromFailures := caught.flatMap fun ((a, b, _, q), _) => if q == r then [] else (List.range (min b size - a)).map (· + a)
    let (stop, go) := ((before[i]?).getD []).partition fun p => ((f.code[p]?).getD .wait).gives == some r
    seen f before width r n (go ++ fromFailures ++ todo) been (stop ++ out)

def top (up : Array Nat) : Nat → Nat → Nat
  | 0, i => i
  | n + 1, i => let j := (up[i]?).getD i; if j == i then i else top up n j

def Fn.split (f : Fn) : Fn := Id.run do
  let size := f.code.size
  let width := f.code.foldl (fun n i => (i.looks ++ i.gives.toList).foldl (fun n r => max n (r + 1)) n) (f.tries.foldl (fun n t => max n (t.2.2.2 + 1)) f.params)
  let mut before : Array (List Nat) := Array.replicate (size + 1) []
  for i in [0:size] do for j in f.after i do before := before.modify j (i :: ·)
  let all := size + width + f.tries.length
  let mut up := Array.range all
  -- Registers that somebody looks at, and who they can have it from.
  let mut uses : Array (List (Nat × Nat)) := Array.replicate size []
  for i in [0:size] do
    for r in (((f.code[i]?).getD .wait).looks).eraseDups do
      match seen f before width r (2 * size * (f.tries.length + 2) + before.foldl (fun n l => n + l.length) 2) [i] (Array.replicate (size + 1) false) [] with
      | [] => pure ()
      | d :: l =>
        for e in l do
          let a := top up all d
          let b := top up all e
          if a != b then up := up.set! (max a b) (min a b)
        uses := uses.modify i ((r, d) :: ·)
  -- What a function gets keeps its number. Everything else gets a new one.
  let mut number : Array (Option Nat) := Array.replicate all none
  let mut next := f.params
  for r in [0:f.params] do
    let a := top up all (size + r)
    if ((number[a]?).getD none).isNone then number := number.set! a (some r)
  for d in [0:all] do
    let a := top up all d
    if ((number[a]?).getD none).isNone then number := number.set! a (some next); next := next + 1
  let name := fun d => ((number[top up all d]?).getD none).getD 0
  let mut code := #[]
  for i in [0:size] do
    let l := (uses[i]?).getD []
    code := code.push (((f.code[i]?).getD .wait).renamed (fun _ => name i) (fun r => match l.find? (·.1 == r) with | some (_, d) => name d | none => next))
  -- A copy of something that is only filled in one place is the same as the thing itself, if it is only filled in one place too. Whoever looks at the
  -- copy has come by the place where it was made, and the thing cannot have been filled again in between without the copy being made again.
  let mut fills := Array.replicate (next + 1) 0
  for r in [0:width] do
    let n := name (size + r)
    if r < f.params || (uses.any fun l => l.any fun (x, d) => x == r && top up all d == top up all (size + r)) then fills := fills.modify n (· + 1)
  for k in [0:f.tries.length] do fills := fills.modify (name (size + width + k)) (· + 1)
  for i in code do match i.gives with | some d => fills := fills.modify d (· + 1) | none => pure ()
  let once := fun r => (fills[r]?).getD 2 == 1
  let mut stands := Array.range (next + 1)
  for i in code do match i with
    | .move d a => if once d && once a && d != a && d ≥ f.params then stands := stands.set! d a
    | _ => pure ()
  let is := fun r => top stands (next + 1) r
  code := code.mapIdx fun i x => match x with
    | .move d _ => if is d != d then .jump (i + 1) else x.renamed id is
    | _ => x.renamed id is
  return { f with code, tries := f.tries.zipIdx.map fun ((a, b, h, _), k) => (a, b, h, name (size + width + k)) }

def Program.split (p : Program) : Program := { p with fns := p.fns.map Fn.split }
end Midair.Form
