import Midair.Flow
import Midair.Hash
import Std.Data.HashMap
import Midair.Webs
/-!
# What a program does to each thing that it keeps

For everything that somebody outside can begin, and for each thing that is kept, this finds the steps that it can depend on, and writes them down in
their order, without what does not matter for it. If this text is the same in two versions, then the thing gets the same value in both, whatever else
has changed. The map (`Map.lean`) has a digest of each text.

A step matters if it puts something where a step that matters looks, or if it decides which step that matters comes next. Steps that do not matter
are left out, and the others are joined where those were.
-/
namespace Midair.Slice
open Flow Form

/-- What one step does. Places are those of `Flow`, then one for each name for something outside, then one for each function that says that it failed. -/
structure Eff where
  gives : List Nat := []
  /-- What only says when something happens. -/
  times : List Nat := []
  needs : List Nat := []
  gos : List Nat := []
  /-- The parameters of what is called, and where they come from. -/
  binds : List (Nat × Nat) := []
  /-- Where its own result goes. -/
  dst : Option Nat := none
  out : Bool := false
  /-- Those that it calls itself. The others can be called by somebody outside who gets them here. -/
  own : List Nat := []
  /-- It can fail by itself, as far as a program expects that. -/
  risky : Bool := false
  /-- It fails by itself with some of what it is given, such as with a place that is not there. -/
  breaks : Bool := false
  /-- Functions whose failures come back to here. What is kept outside fails there. -/
  hurts : List Nat := []
  /-- Something is put where nobody knows, or something is called that nobody knows. -/
  lost : Bool := false
  /-- Somebody outside is asked about whom nothing is known. -/
  strange : Bool := false
  /-- Names for what calls something of ours from now on. -/
  keeps : List Nat := []
  shown : Bool := false
deriving Inhabited

structure Look where
  p : Program
  s : Flow
  effs : Array (Array Eff)
  /-- Where the steps of each function begin, in one long list. -/
  from_ : Array Nat
  total : Nat
  /-- What is outside of each process. -/
  topics : Array (List Nat)
  places : Nat
  /-- It can end with a failure that the program itself makes. -/
  fails : Array Bool
  /-- Something outside that it asks can fail. -/
  asks : Array Bool
  /-- For each function that is a start: the steps after which it can only end with a failure. -/
  doomed : Array (Array Bool) := #[]
  /-- Functions that can let others run before they are done. -/
  stalls : Array Bool := #[]
  /-- What is asked about is a program whose start did not fail. It is running, so that is known. -/
  lives : Bool := false
  /-- Where each step can go on, and the same for a program that is running. -/
  nexts : Array (Array (List Nat)) := #[]
  lively : Array (Array (List Nat)) := #[]
  /-- For each place, the functions for which it means something that somebody looks there. -/
  hears : Array (List Nat) := #[]
  /-- The functions that can begin each one. -/
  callers : Array (List Nat) := #[]
deriving Inhabited

def Look.topic (l : Look) (t : Nat) : Nat := l.s.has.size + t
def Look.any (l : Look) : Nat := l.s.has.size + l.p.texts.size
def Look.failed (l : Look) (f : Nat) : Nat := l.s.has.size + l.p.texts.size + 1 + f
def Look.eff (l : Look) (f i : Nat) : Eff := (((l.effs[f]?).getD #[])[i]?).getD {}

def union (l : List (List Nat)) : List Nat := l.foldl both_ []
def sorted (l : List Nat) : List Nat := dedup (l.mergeSort (· ≤ ·))

/-- Everything that can be found from these objects: where it is, and the objects. Without `up`, not what is behind them. -/
def contents (p : Program) (s : Flow) (all : Bool) (up : Bool := true) : Nat → List Nat → Array Bool → List Nat → List Nat → List Nat × List Nat
  | 0, _, _, places, objs => (places, objs)
  | _ + 1, [], _, places, objs => (places, objs)
  | n + 1, o :: l, seen, places, objs =>
    if o == 0 || (seen[o]?).getD true then contents p s all up n l seen places objs else
    let fs := ((s.fields[o]?).getD []).filter fun (k, _) => (all || !closed p k) && (up || k != upKey)
    let next := fs.foldl (fun l (_, at_) => s.at' at_ ++ l) l
    contents p s all up n next (seen.set! o true) (fs.map (·.2) ++ places) (o :: objs)

def fuel (s : Flow) : Nat := s.has.foldl (fun n l => n + l.length + 1) 16

/-- The places that a name can mean in these objects, and in what is behind them. -/
def found (p : Program) (s : Flow) (k : Key) : Nat → List Nat → List Nat → List Nat → List Nat
  | 0, _, _, out => out
  | _ + 1, [], _, out => out
  | n + 1, o :: l, seen, out =>
    if o == 0 || seen.contains o then found p s k n l seen out else
    let fs := (s.fields[o]?).getD []
    let fs := if skips p k fs then [] else fs
    let hit := fs.filter fun (j, _) => j == upKey || same p j k
    let up := (fs.filter fun (j, _) => j == upKey).flatMap fun (_, at_) => s.at' at_
    found p s k n (l ++ up) (o :: seen) (hit.map (·.2) ++ out)

def places (p : Program) (s : Flow) (l : List Nat) (k : Key) : List Nat :=
  let own := found p s k (2 * s.objs.size + l.length + 4) l [] []
  let strange := if l.contains 0 then (s.beyond p k).map (·.2.2) else if l.any s.odd then ((s.of 0).filter fun (j, _) => same p j k).map (·.2) else []
  sorted (own ++ strange)
/-- Where something is put: only in the objects themselves. -/
def targets (p : Program) (s : Flow) (role : Nat) (l : List Nat) (k : Key) : List Nat :=
  sorted (l.flatMap fun o => if o == 0 then (s.beyond p k (some role)).map (·.2.2)
    else match s.fieldAt[o * width p + k]? with | some n => [n] | none => [])

/-- The same, without going anywhere where nothing is. -/
def inside (p : Program) (s : Flow) (all up : Bool) (n : Nat) (l : List Nat) : List Nat × List Nat :=
  if l.isEmpty then ([], []) else contents p s all up n l (Array.replicate s.objs.size false) [] []

def effect (p : Program) (s : Flow) (n : Nat) (known : Array (Option Ask)) (topics seen_ : List Nat) (f i : Nat) (ins : Ins) : Eff :=
  let r := fun x => (s.base[f]?).getD 0 + x
  let at_ := s.has.size
  let topic := fun t => at_ + t
  -- What nobody has described can read and change everything that is known of the outside, and that which nobody has named.
  let every := (topics.map topic) ++ [at_ + p.texts.size]
  -- Who is known to begin whatever waits for it, such as a click, does not look at what is only shown.
  let most := ((topics.filter fun t => !seen_.contains t).map topic) ++ [at_ + p.texts.size]
  let (gos, out) := s.called f i
  let args := fun (l : List Arg) (self : Option Nat) => gos.flatMap fun g =>
    let fn := p.fn g
    let base := (s.base[g]?).getD 0
    let first := if fn.this || self.isSome then 1 else 0
    (match self with | some o => if fn.params > 0 then [(base, r o)] else [] | none => []) ++
    (l.foldl (fun (j, out) (a, name) => if name == 0 then (j + 1, if j < fn.params then (base + j, r a) :: out else out) else
      (j, match fn.names.findIdx? (· + 1 == name) with | some k => (base + k, r a) :: out | none => out)) (first, [])).2
  -- Something of a library that is given what it has no name for does something with it that nobody has described.
  let odd := fun (l : List Arg) => gos.any fun g => (p.fn g).quiet && l.any fun (_, name) => name != 0 && !(p.fn g).names.any (· + 1 == name)
  let outside := fun (e : Eff) (t : Nat) (l : List Nat) =>
    if !out then e else
    let k := (known[p.askAt f t]?).getD none
    let later := (k.map (·.later)).getD false
    let fn := fun o => later && (((s.objs[o]?).bind (·.is)).isSome)
    -- Where a field of something outside is looked at or changed, what the program put into other fields of it does not matter. The names of what it reads say what does.
    let given := if (k.map (·.there)).getD false then l.drop 1 else l
    let (ps, os) := inside p s false true n ((union (given.map fun a => s.at' (r a))).filter fun o => !fn o)
    -- What belongs to a library of the language is the same for everybody, and nobody outside puts something else there.
    let fixed := os.flatMap fun o => match s.objs[o]? with | some x => if (p.fn x.fn).quiet && (p.fn x.fn).start then (s.of o).map (·.2) else [] | none => []
    let ps := if fixed.isEmpty then ps else ps.filter fun n => !fixed.contains n
    -- Whoever can do anything can also be what something of ours waits for, such as a click that the program itself makes.
    let any := match k with | none => true | some k => k.reads.any (fun t => (p.text t) == [42])
    -- And nobody outside of one process calls a function that is in another one.
    let runs := ((if any then os ++ (List.range s.objs.size).filter s.isOut else if later then [] else os).filterMap fun o => ((s.objs[o]?).bind (·.is))).filter fun g => !(p.fn g).quiet && (p.fn g).role == (p.fn f).role
    let (fs, ts) := if (k.map (·.timer)).getD false then l.partition (fun a => !(s.at' (r a)).isEmpty) else (l, [])
    { e with out := true, times := ts.map r, strange := k.isNone, shown := (k.map (·.shown)).getD false, keeps := (match k with | some k => if k.later then k.writes.map topic else [] | none => []), gos := sorted (e.gos ++ runs), hurts := if ((k.map (·.looks)).getD true) then sorted (e.gos ++ runs) else e.gos, risky := !(k.map (·.calm)).getD false,
             needs := e.needs ++ fs.map r ++ ps ++ (match k with | some k => if k.reads.any (fun t => (p.text t) == [42]) then most else k.reads.map topic | none => every),
             gives := e.gives ++ (match k with | some k => (if k.writes.any (fun t => (p.text t) == [42]) then most else k.writes.map topic) ++ (if k.looks then [] else ps) | none => every ++ ps) }
  let base : Eff := { gives := (ins.gives.map r).toList, needs := ins.looks.map r, dst := ins.gives.map r, own := gos, hurts := gos }
  match ins with
  | .func _ g holds =>
    let o := (s.maker[f * 1048576 + i]?).getD 0
    let hs := (List.range holds.length).filterMap fun j => s.fieldAt[o * width p + Flow.holdKey p j]?
    let _ := g
    { base with gives := base.gives ++ hs, needs := [], binds := (List.zip (List.range holds.length) holds).filterMap fun (j, a) => (s.fieldAt[o * width p + Flow.holdKey p j]?).map (·, r a) }
  | .held _ j => { base with needs := ((s.sites[f]?).getD []).filterMap fun o => s.fieldAt[o * width p + Flow.holdKey p j]? }
  | .get _ o t => { base with needs := base.needs ++ places p s (s.at' (r o)) (Flow.key p t) }
  | .take _ o _ t =>
    let l := places p s (s.at' (r o)) (Flow.keyOf p t)
    { base with needs := base.needs ++ if (t.map fun t => things p (Flow.key p t)).getD false then l.filter fun n => !(s.at' n).isEmpty else l }
  | .tie d _ _ l => { base with needs := if (s.at' (r d)).isEmpty then [] else (l.filter fun (a, name) => name == 0 || !(s.at' (r a)).isEmpty).map (r ·.1) }
  | .work _ t l | .mix _ t l =>
    let os := union (l.map fun a => s.at' (r a))
    -- What comes from outside can be anything that got there.
    let os := if os.contains 0 then os ++ (List.range s.objs.size).filter (s.outIn (p.fn f).role) else os
    -- `!` is before what can fail by itself, such as a place that is not there.
    { base with breaks := p.fragile t, needs := base.needs ++ (inside p s true false n os).1 }
  | .put o t _ => { base with gives := targets p s (p.fn f).role (s.at' (r o)) (Flow.key p t), lost := (s.at' (r o)).isEmpty }
  | .fill o _ _ => { base with gives := targets p s (p.fn f).role (s.at' (r o)) anyKey, lost := (s.at' (r o)).isEmpty }
  | .read _ g => { base with needs := [s.varAt + g] }
  | .write g _ => { base with gives := [s.varAt + g] }
  | .call _ _ l => { base with lost := odd l, needs := [], gos, binds := args l none }
  | .apply _ a l =>
    outside { base with lost := gos.isEmpty && !out || odd l, needs := if gos.length == 1 && !out then [] else [r a], gos, binds := args l none ++ args l (some a) } p.texts.size (a :: l.map (·.1))
  | .send _ o t l =>
    outside { base with lost := gos.isEmpty && !out && !(((known[p.askAt f t]?).getD none).map (·.plain)).getD false || odd l, needs := if gos.length == 1 && !out then [] else r o :: (if gos.isEmpty then l.map (r ·.1) else []) ++ places p s (s.at' (r o)) (Flow.key p t), gos, binds := args l none ++ args l (some o) } t (o :: l.map (·.1))
  | .test _ t _ => { base with breaks := p.fragile t }
  | .ask _ t l => outside { base with needs := [], gos } t (l.map (·.1))
  | _ => base

/-- The place where a failure at this step is caught. -/
def Look.caught (l : Look) (f i : Nat) : Option Nat := (((l.p.fn f).tries.find? fun (a, b, _, _) => a ≤ i && i < b).map (·.2.2.1))

def spread (n : Nat) (calls : Nat → List Nat) (a : Array Bool) : Nat → Array Bool
  | 0 => a
  | k + 1 =>
    let (b, more) := (List.range n).foldl (fun (a, more) f => if !(a[f]?).getD true && (calls f).any (fun g => (a[g]?).getD false) then (a.set! f true, true) else (a, more)) (a, false)
    if more then spread n calls b k else b

/-- The steps of a function that can be reached from its beginning. -/
def alive (f : Fn) : Nat → List Nat → Array Bool → Array Bool
  | 0, _, a => a
  | _ + 1, [], a => a
  | n + 1, i :: l, a => if (a[i]?).getD true then alive f n l a else
    alive f n (((f.tries.filter fun (x, y, _, _) => x ≤ i && i < y).map (·.2.2.1)) ++ f.after i ++ l) (a.set! i true)

def prepare_ (p : Program) (s : Flow) : Look := Id.run do
  let known : Array (Option Ask) := p.table none some
  let n := fuel s
  -- What only one process can get at, such as the page that is shown, is nothing that an unknown call in another one can change.
  let mine := fun r => p.asks.toList.filter (·.role == r)
  let topics := ((List.range p.roles.length).map fun r => sorted ((mine r).flatMap fun k => k.reads ++ k.writes)).toArray
  let shows := ((List.range p.roles.length).map fun r => sorted (((mine r).filter (·.shown)).flatMap (·.writes))).toArray
  let mut effs := #[]
  let mut from_ := #[]
  let mut total := 0
  for f in [0:p.fns.size] do
    let code := (p.fn f).code
    let ts := (topics[(p.fn f).role]?).getD []
    let seen_ := (shows[(p.fn f).role]?).getD []
    let mut l := #[]
    let live := alive (p.fn f) (code.size * ((p.fn f).tries.length + 3) + 2) [0] (Array.replicate code.size false)
    for i in [0:code.size] do l := l.push (if (live[i]?).getD false then effect p s n known ts seen_ f i ((code[i]?).getD .wait) else {})
    effs := effs.push l
    from_ := from_.push total
    total := total + code.size
  let l : Look := { p, s, effs, from_, total, topics, places := s.has.size + p.texts.size + 1 + p.fns.size, fails := #[], asks := #[] }
  -- A failure spreads to whoever calls, where nobody catches it.
  let open_ := fun f => ((List.range (p.fn f).code.size).filter fun i => (l.caught f i).isNone)
  let own := (List.range p.fns.size).map fun f => (open_ f).any fun i => match ((p.fn f).code[i]?) with | some (.fail _) => true | _ => (l.eff f i).breaks
  let risk := (List.range p.fns.size).map fun f => (open_ f).any fun i => (l.eff f i).risky
  let calls := ((List.range p.fns.size).map fun f => sorted ((open_ f).flatMap fun i => (l.eff f i).hurts)).toArray
  let wait := (List.range p.fns.size).map fun f => (p.fn f).code.any fun | .wait => true | _ => false
  let itself := ((List.range p.fns.size).map fun f => sorted (((l.effs[f]?).getD #[]).toList.flatMap (·.own))).toArray
  return { l with stalls := spread p.fns.size (fun f => (itself[f]?).getD []) wait.toArray p.fns.size, fails := spread p.fns.size (fun f => (calls[f]?).getD []) own.toArray p.fns.size, asks := spread p.fns.size (fun f => (calls[f]?).getD []) risk.toArray p.fns.size }

/-! ## Which steps matter -/

structure State where
  /-- Places that somebody looks at whom this depends on. -/
  need : Array Bool
  /-- Steps that matter. -/
  on : Array Bool
  /-- Functions that do something which matters, apart from what they give back. Whoever calls another one without looking at the answer could as well not do it. -/
  acts : Array Bool
  /-- Functions after whose end something can come that matters. -/
  follows : Array Bool := #[]
  /-- Functions for which something has changed since they were looked at. -/
  due : Array Bool := #[]
  more : Bool
deriving Inhabited

abbrev S := StateM State
def State.has (s : State) (n : Nat) : Bool := (s.need[n]?).getD true
def State.is (s : State) (n : Nat) : Bool := (s.on[n]?).getD true
def stir (fns : List Nat) (s : State) : State := fns.foldl (fun s f => { s with due := s.due.set! f true, more := true }) s
def want (k : Look) (l : List Nat) : S Unit := for n in l do
  if !(← get).has n then modify fun s => stir ((k.hears[n]?).getD []) { s with need := s.need.set! n true }
def mark (f n : Nat) : S Unit := do if !(← get).is n then modify fun s => stir [f] { s with on := s.on.set! n true }
def follow (f : Nat) : S Unit := do if !((← get).follows[f]?).getD true then modify fun s => stir [f] { s with follows := s.follows.set! f true }
def act (k : Look) (f : Nat) : S Unit := do if !((← get).acts[f]?).getD true then modify fun s => stir ((k.callers[f]?).getD []) { s with acts := s.acts.set! f true }

/-- Where a failure at this step leads, if it can fail. The end is after the last step, and a failure that is not caught is one further. -/
def Look.failure (l : Look) (f i : Nat) : Option Nat :=
  let e := l.eff f i
  let size := (l.p.fn f).code.size
  let c := l.caught f i
  match ((l.p.fn f).code[i]?) with
  | some (.fail _) => some (c.getD (size + 1))
  | _ => if e.breaks || e.hurts.any (fun g => (l.fails[g]?).getD false) then some (c.getD (size + 1)) else if c.isSome && (e.risky || e.hurts.any fun g => (l.asks[g]?).getD false) then c else none

/-- Where it can go on after this step, as it is written. -/
def Look.all (l : Look) (f i : Nat) : List Nat :=
  let size := (l.p.fn f).code.size
  match ((l.p.fn f).code[i]?) with
  | none => []
  | some (.jump t) => [t]
  | some (.branch _ t) => if t == i + 1 then [t] else [i + 1, t]
  | some (.ret _) => [size]
  | some (.fail _) => (l.failure f i).toList
  | _ => (i + 1) :: (l.failure f i).toList

/-- From here, only failures. Where something goes round for ever, that is not said. -/
def Look.doom (l : Look) (f : Nat) : Array Bool :=
  let size := (l.p.fn f).code.size
  let rec go : Nat → Array Bool → Array Bool
    | 0, a => a
    | n + 1, a =>
      let (b, more) := (List.range size).foldr (fun i (a, more) =>
        if (a[i]?).getD true then (a, more) else
        let t := l.all f i
        if !t.isEmpty && t.all (fun j => (a[j]?).getD false) then (a.set! i true, true) else (a, more)) (a, false)
      if more then go n b else b
  go (size + 1) ((Array.replicate (size + 1) false).push true)
/-- Where it can go on after this step. -/
def Look.next (l : Look) (f i : Nat) : List Nat := (((if l.lives then l.lively else l.nexts)[f]?).getD #[])[i]?.getD []

def prepare (p : Program) (s : Flow) : Look :=
  let l := prepare_ p s
  let l := { l with doomed := ((List.range p.fns.size).map fun f => if (p.fn f).start then l.doom f else #[]).toArray }
  let nexts := ((List.range p.fns.size).map fun f => ((List.range (p.fn f).code.size).map fun i => l.all f i).toArray).toArray
  let lively := nexts.mapIdx fun f a => if (p.fn f).start then a.map fun t => t.filter fun j => !(((l.doomed[f]?).getD #[])[j]?).getD false else a
  Id.run do
    let mut hears : Array (List Nat) := Array.replicate l.places []
    let mut callers : Array (List Nat) := Array.replicate p.fns.size []
    for f in [0:p.fns.size] do
      let effs := ((l.effs[f]?).getD #[]).toList
      let places := (s.retAt + f) :: l.failed f :: ((p.fn f).tries.map fun t => (s.base[f]?).getD 0 + t.2.2.2) ++ effs.flatMap fun e => e.gives ++ e.binds.map (·.1)
      for n in sorted places do hears := hears.modify n (f :: ·)
      for g in sorted (effs.flatMap (·.gos)) do callers := callers.modify g (f :: ·)
    return { l with nexts, lively, hears, callers }

/-- For each step, the steps that matter which can be the first to come. -/
def Look.firsts (l : Look) (f : Nat) (s : State) : Nat → Array (List Nat) → Array (List Nat)
  | 0, a => a
  | n + 1, a =>
    let size := (l.p.fn f).code.size
    let base := (l.from_[f]?).getD 0
    let (b, more) := (List.range size).foldr (fun i (a, more) =>
      if s.is (base + i) then (a, more) else
      let new := union ((l.next f i).map fun j => (a[j]?).getD [])
      if new.length == ((a[i]?).getD []).length then (a, more) else (a.set! i new, true)) (a, false)
    if more then l.firsts f s n b else b
def Look.begin_ (l : Look) (f : Nat) (s : State) : Array (List Nat) :=
  let size := (l.p.fn f).code.size
  let base := (l.from_[f]?).getD 0
  ((List.range size).map fun i => if s.is (base + i) then [i] else []).toArray ++ #[[size], [if s.has (l.failed f) then size + 1 else size]]
def Look.ahead (l : Look) (f : Nat) (s : State) : Array (List Nat) := l.firsts f s ((l.p.fn f).code.size + 2) (l.begin_ f s)

/-- Somebody who matters comes next in one case and somebody else in another, so what decides it matters. -/
def decide_ (l : Look) (f : Nat) : S Unit := do
  let size := (l.p.fn f).code.size
  let base := (l.from_[f]?).getD 0
  let (on, a) ← modifyGet fun s =>
    let on := ((List.range size).map fun i => s.is (base + i)).toArray
    ((on, if !on.any id && !s.has (l.failed f) then #[] else l.ahead f s), s)
  if a.isEmpty then return
  let on := fun i => (on[i]?).getD true
  let mut found := false
  for i in [0:size] do
    if on i then continue
    match (l.next f i).map fun j => (a[j]?).getD [] with
    | x :: rest => if rest.any (· != x) then found := true; mark f (base + i); split_ i
    | [] => pure ()
  if !found then
    for i in [0:size] do
      if !on i && (l.next f i).length > 1 && ((a[i]?).getD []).length > 1 then mark f (base + i); split_ i
where
  split_ (i : Nat) : S Unit := do
    for g in (l.eff f i).hurts do if (l.fails[g]?).getD false then want l [l.failed g]

/-- Looks once at those functions for which something has changed. -/
def pass (l : Look) (fns : List Nat) : S Unit := do
  for f in fns do
    if !((← get).due[f]?).getD false then continue
    modify fun s => { s with due := s.due.set! f false }
    let fn := l.p.fn f
    let base := (l.from_[f]?).getD 0
    -- That others may run matters only if something that matters can still come then.
    let stalls := (l.stalls[f]?).getD true
    let (goes, rest) ← modifyGet fun s => (((s.follows[f]?).getD true, if stalls then l.ahead f s else #[]), s)
    for i in [0:fn.code.size] do
      let e := l.eff f i
      let later := stalls && (goes || (l.next f i).any fun j => ((rest[j]?).getD []).any (· != fn.code.size))
      if later then for g in e.own do if (l.stalls[g]?).getD true then follow g
      let (on, given, gives, acts) ← modifyGet fun s => ((s.is (base + i), e.gives.any s.has, (match fn.code[i]? with | some (.ret _) => s.has (s0 + f) | _ => false), e.gives.any (fun g => g ≥ l.s.varAt && s.has g) || e.gos.any (fun g => (s.acts[g]?).getD false) ||
        (match (fn.code[i]?).getD .wait with
         | .wait => later
         | .fail _ => s.has (l.failed f)
         | _ => false)), s)
      if acts then act l f
      if on || acts || given || gives then
        mark f (base + i)
        let plain := match (fn.code[i]?).getD .wait with | .func .. => false | _ => true
        if plain then want l (if l.lives then e.needs else e.times ++ e.needs)
        -- What a function gives back to somebody outside matters only if what they then do does.
        if ← modifyGet fun s => (e.gives.any s.has, s) then want l (e.gos.map (s0 + ·))
      for (a, b) in e.binds do if (← get).has a then want l [b]
      -- Whoever looks at what was caught looks at everything that could have been thrown.
      for (a, b, _, r) in fn.tries do
        if a ≤ i && i < b && (← get).has ((l.s.base[f]?).getD 0 + r) && (l.failure f i).isSome then
          mark f (base + i); want l e.needs; for g in e.hurts do if (l.fails[g]?).getD false then want l [l.failed g]
    decide_ l f
where s0 := l.s.retAt

def close (l : Look) (fns : List Nat) : Nat → State → State
  | 0, s => s
  | n + 1, s => let s := (pass l fns |>.run { s with more := false }).2; if s.more then close l fns n s else s

/-! ## Writing it down -/

def digits (n : Nat) : Name := if n < 10 then [UInt8.ofNat (48 + n)] else digits (n / 10) ++ [UInt8.ofNat (48 + n % 10)]
termination_by n
decreasing_by omega
def str (s : String) : Name := s.toUTF8.toList

/-- Numbers for registers, in the order in which they come. -/
abbrev Names := List (Nat × Nat)
def reg (need : Bool) (r : Nat) (n : Names) : Name × Names :=
  if !need then (str "_", n) else match n.find? (·.1 == r) with
  | some (_, k) => (37 :: digits k, n)
  | none => (37 :: digits n.length, (r, n.length) :: n)
def regs (l : List (Bool × Nat)) (n : Names) : Name × Names :=
  let (out, n) := l.foldl (fun (out, n) (b, r) => let (t, n) := reg b r n; (out ++ (if out.isEmpty then [] else [44]) ++ t, n)) ([], n)
  (40 :: out ++ [41], n)

structure Named where
  sites : Array Name
  fns : Array Name
  /-- Objects that are kept. Of all others only what is done with them matters, and not where they are made. -/
  kept : Array Bool := #[]
  /-- What several functions that can be called in one place are called, where that is written down only once. -/
  sets : Std.HashMap (List Nat) Name := {}
deriving Inhabited

/-- Those that can be called in one place. What they are called decides the order, and not where they are written. -/
def Named.all (names : Named) (gos : List Nat) : Name := (gos.map fun g => (names.fns[g]?).getD []).mergeSort (fun a b => !Name.lt b a) |>.flatMap (· ++ [124])

def Look.write (l : Look) (names : Named) (s : State) (f i : Nat) (n : Names) : Name × Names :=
  let base := (l.s.base[f]?).getD 0
  let has := fun r => s.has (base + r)
  let e := l.eff f i
  let t := l.p.text
  let into := fun (d : Nat) (n : Names) => let (x, n) := reg (has d) d n; (x ++ [61], n)
  let fnNames := match e.gos with | [] => [] | [_] => names.all e.gos | l => (names.sets[l]?).getD (names.all l)
  let risk := if (l.caught f i).isSome && !e.out && e.gos.any (fun g => (l.asks[g]?).getD false) then str " may fail" else []
  let site := fun (_ : Nat) => (names.sites[(l.s.maker[f * 1048576 + i]?).getD 0]?).getD []
  let call := fun (d : Nat) (self : Option Nat) (args : List Arg) (out : Name) =>
    let bound := fun a => e.binds.any fun (x, y) => y == base + a && s.has x
    let (x, n) := regs ((self.toList.map fun o => (e.out || e.needs.contains (base + o) || bound o, o)) ++ args.map fun (a, _) => (e.out || bound a, a)) n
    let said := args.flatMap fun (_, k) => if k == 0 then [] else t (k - 1) ++ [61]
    let (y, n) := into d n
    (y ++ str "go " ++ fnNames ++ (if e.out then str "outside " ++ out else []) ++ x ++ said ++ risk, n)
  match ((l.p.fn f).code[i]?).getD .wait with
  | .const d x => let (y, n) := into d n; (y ++ str "'" ++ t x, n)
  | .move d a => let (x, n) := reg true a n; let (y, n) := into d n; (y ++ x, n)
  | .work d x args | .mix d x args | .test d x args => let (z, n) := regs (args.map (true, ·)) n; let (y, n) := into d n; (y ++ t x ++ z, n)
  | .make d _ => let (y, n) := into d n; (y ++ str "new " ++ site 0, n)
  -- What a function holds on to without a need is left out, and the rest is told apart by its order among those that are needed.
  | .func d _ holds =>
    let o := (l.s.maker[f * 1048576 + i]?).getD 0
    let (z, n) := regs ((holds.zipIdx.filter fun (_, j) => ((l.s.fieldAt[o * width l.p + Flow.holdKey l.p j]?).map s.has).getD false).map fun (a, _) => (true, a)) n
    let (y, n) := into d n
    (y ++ str "fn " ++ site 0 ++ z, n)
  | .held d j =>
    let needed := fun j => ((l.s.sites[f]?).getD []).any fun o => ((l.s.fieldAt[o * width l.p + Flow.holdKey l.p j]?).map s.has).getD false
    let (y, n) := into d n
    (y ++ str "held " ++ digits ((List.range j).filter needed).length, n)
  | .get d o x => let (z, n) := reg true o n; let (y, n) := into d n; (y ++ z ++ [46] ++ t x, n)
  | .put o x a => let (z, n) := regs [(true, o), (true, a)] n; (str "put ." ++ t x ++ z, n)
  | .take d o a _ => let (z, n) := regs [(true, o), (true, a)] n; let (y, n) := into d n; (y ++ str "take" ++ z, n)
  | .fill o a b => let (z, n) := regs [(true, o), (true, a), (true, b)] n; (str "fill" ++ z, n)
  | .read d g => let (y, n) := into d n; (y ++ [36] ++ t ((l.p.vars[g]?).getD default).1, n)
  | .write g a => let (z, n) := reg true a n; (36 :: t ((l.p.vars[g]?).getD default).1 ++ [61] ++ z, n)
  | .call d _ args => call d none args []
  | .send d o x args => if e.gos.isEmpty && !e.out then (let (z, n) := regs ((true, o) :: args.map fun (a, _) => (true, a)) n; let (y, n) := into d n; (y ++ [46] ++ t x ++ z, n)) else call d (some o) args (t x)
  | .apply d a args => call d (some a) args []
  | .ask d x args => call d none args (t x)
  | .sift d a k => let (x, n) := reg true a n; let (y, n) := into d n; (y ++ str (["no function ", "function ", "from outside ", "ours "].getD k "another kind ") ++ x, n)
  | .tie d x _ args =>
    let l := args.filter fun (a, _) => e.needs.contains (base + a)
    let (z, n) := regs (l.map fun (a, _) => (true, a)) n
    let (y, n) := into d n
    (y ++ str "tie " ++ t x ++ z ++ l.flatMap (fun (_, k) => if k == 0 then [95, 44] else t (k - 1) ++ [44]), n)
  | .branch c _ => let (z, n) := reg true c n; (str "if " ++ z, n)
  | .jump _ => (str "jump", n)
  | .ret a => let (z, n) := reg true a n; (str "return " ++ z, n)
  | .fail a => let (z, n) := reg true a n; (str "fail " ++ z, n)
  | .wait => (str "others", n)

/-- The steps of a function that matter, in the order in which they can come. -/
def Look.print (l : Look) (names : Named) (s : State) (f : Nat) : Name := Id.run do
  let a := l.ahead f s
  let size := (l.p.fn f).code.size
  let first := fun i => match (a[i]?).getD [] with | x :: _ => x | [] => size + 2
  let mut num : Array (Option Nat) := Array.replicate (size + 3) none
  let mut order := #[first 0]
  num := num.set! (first 0) (some 0)
  let mut out : List Name := []
  let mut n : Names := []
  -- The parameters are told apart by their place.
  for r in [0:(l.p.fn f).params] do
    if s.has ((l.s.base[f]?).getD 0 + r) then
      let (t, m) := reg true r n
      n := m; out := (t ++ str " is given " ++ digits r ++ [10]) :: out
  for at_ in [0:size + 3] do
    if at_ ≥ order.size then break
    let i := (order[at_]?).getD 0
    if i ≥ size then
      out := (digits at_ ++ str (if i == size then " end\n" else if i == size + 1 then " failed\n" else " never\n")) :: out
      continue
    let (t, m) := l.write names s f i n
    n := m
    let mut to := []
    for j in (if (l.next f i).all fun j => first j == first ((l.next f i).headD 0) then (l.next f i).take 1 else l.next f i) do
      let k := first j
      match (num[k]?).getD none with
      | some x => to := x :: to
      | none => num := num.set! k (some order.size); to := order.size :: to; order := order.push k
    out := (digits at_ ++ [32] ++ t ++ str " >" ++ (to.reverse.flatMap fun x => 32 :: digits x) ++ [10]) :: out
  return out.reverse.flatten

/-- The functions that can run when one begins. -/
def Look.reach (l : Look) (who : Eff → List Nat) : Nat → List Nat → Array Bool → List Nat → List Nat
  | 0, _, _, out => out.reverse
  | _ + 1, [], _, out => out.reverse
  | n + 1, f :: rest, seen, out => if (seen[f]?).getD true then l.reach who n rest seen out else
    l.reach who n (((l.effs[f]?).getD #[]).foldr (fun e r => who e ++ r) rest) (seen.set! f true) (f :: out)
def Look.reachOf (l : Look) (f : Nat) (who : Eff → List Nat := (·.gos)) : List Nat := l.reach who (l.effs.foldl (fun n a => n + a.foldl (fun n e => n + e.gos.length) 1) 2) [f] (Array.replicate l.p.fns.size false) []

structure Result where
  text : Name
  /-- The places that it looks at, other than registers. -/
  needs : List Nat
  /-- It asks somebody outside, or lets others run. -/
  open_ : Bool
  /-- The functions that are in it, in their order. -/
  order : List Nat := []
deriving Inhabited

/-- Where somebody begins in what is the same for several of them. -/
def Result.from_ (r : Result) (x : Nat) : Name := r.text ++ str " from " ++ (match r.order.findIdx? (· == x) with | some k => digits k | none => [45])

/-- Everything that can be come to, in the order in which it is come to. -/
def walk (leads : Nat → List Nat) : Nat → List Nat → Array Bool → List Nat → List Nat × Array Bool
  | 0, _, seen, out => (out.reverse, seen)
  | _ + 1, [], seen, out => (out.reverse, seen)
  | n + 1, f :: rest, seen, out => if (seen[f]?).getD true then walk leads n rest seen out else walk leads n (leads f ++ rest) (seen.set! f true) (f :: out)

/-- What matters for these places and these steps. -/
def Look.closure (l : Look) (fns : List Nat) (need : List Nat) (on : List Nat) : State := close l fns (l.places + l.total + 2) { need := need.foldl (fun a n => a.set! n true) (Array.replicate l.places false), on := on.foldl (fun a n => a.set! n true) (Array.replicate l.total false), acts := ((List.range l.p.fns.size).map fun f => on.any fun n => (l.from_[f]?).getD 0 ≤ n && n < (l.from_[f]?).getD 0 + (l.p.fn f).code.size).toArray, follows := Array.replicate l.p.fns.size false, due := Array.replicate l.p.fns.size true, more := true }

/-- Do these two say the same? What was asked about, which is at `c` and at `d`, is not in any text. -/
def State.like (s t : State) (c d : Nat) : Bool := s.on == t.on && (s.need == t.need || s.need.size == t.need.size && (s.need.set! c true).set! d true == (t.need.set! c true).set! d true)

/-- What matters, written down, or nothing if no step does. -/
def Look.said (l : Look) (names : Named) (fns : List Nat) (s : State) : Result := Id.run do
  let mut out := []
  let mut seen := Array.replicate l.places false
  let mut needs := []
  let mut open_ := false
  -- A function that is only called, or given to somebody who calls it, is known by its place in this text. Only what is kept has to have its name.
  let steps := fun f => (List.range (l.p.fn f).code.size).any fun i => s.is ((l.from_[f]?).getD 0 + i)
  let keeps := fun (o : Nat) => (names.kept[o]?).getD true
  -- They come in the order in which something that matters leads to them, so that what does not matter cannot move them.
  let on := fns.foldl (fun a f => if steps f then a.set! f true else a) (Array.replicate l.p.fns.size false)
  if !on.any id then return { text := [], needs := [], open_ := false }
  let steps := fun f => (on[f]?).getD false
  let used := fns.filter steps
  let leads := fun f => (((l.effs[f]?).getD #[]).toList.zipIdx).flatMap fun (e, i) => if s.is ((l.from_[f]?).getD 0 + i) then e.gos.filter steps else []
  let (first, met) := walk leads (used.foldl (fun n f => n + (leads f).length + 1) 2) (used.take 1) (Array.replicate l.p.fns.size false) []
  let fns := first ++ used.filter fun f => !(met[f]?).getD true
  let used := fns
  let mut called := Array.replicate l.p.fns.size (str "-")
  for (f, i) in used.zipIdx do called := called.set! f (digits i)
  for f in [0:l.p.fns.size] do if ((l.s.sites[f]?).getD []).any keeps then called := called.set! f ((names.fns[f]?).getD [])
  let names : Named := { names with fns := called, sites := names.sites.mapIdx fun o n => if keeps o then n else match (l.s.objs[o]?).bind (·.is) with | some g => (called[g]?).getD [] | none => str "-" }
  let mut names := names
  for f in fns do
    for i in [0:(l.p.fn f).code.size] do
      if !s.is ((l.from_[f]?).getD 0 + i) then continue
      let gos := (l.eff f i).gos
      if gos.length > 1 && !names.sets.contains gos then
        let k := 64 :: digits names.sets.size ++ [124]
        out := (k ++ str " is " ++ names.all gos ++ [10]) :: out
        names := { names with sets := names.sets.insert gos k }
  let mut first_ := true
  for f in fns do
    let base := (l.from_[f]?).getD 0
    let size := (l.p.fn f).code.size
    let steps := (List.range size).filter fun i => s.is (base + i)
    if steps.isEmpty then continue
    for i in steps do
      let e := l.eff f i
      if e.out || (match (l.p.fn f).code[i]? with | some .wait => true | _ => false) then open_ := true
      for n in e.needs do if n ≥ l.s.varAt && !(seen[n]?).getD true then seen := seen.set! n true; needs := n :: needs
    out := (if first_ then str "begin:\n" else (names.fns[f]?).getD [] ++ str ":\n") :: out
    first_ := false
    out := l.print names s f :: out
  return { text := out.reverse.flatten, needs := sorted needs, open_, order := used }
/-- What matters for these places and these steps, or nothing if no step does. -/
def Look.slice (l : Look) (names : Named) (fns : List Nat) (need : List Nat) (on : List Nat) : Result := l.said names fns (l.closure fns need on)
end Midair.Slice
