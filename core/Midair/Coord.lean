import Midair.Member
/-!
# The one that decides

There is one for each installation. It brings every process through the same steps, and there is one decision for all of them: a single record
on the disk that names the version that runs now and is started next time. Until that is written it can give up at any moment. From then on it
can only go forward.
-/
namespace Midair

inductive Phase where
  | idle
  /-- Every process makes the new version ready. -/
  | staging
  /-- What can notice the change does not begin any more, and what began comes to its end. -/
  | closing
  /-- Nothing of it is left anywhere. Each process makes the last things ready and promises to follow. -/
  | arming
  /-- The decision is being written. -/
  | storing
  /-- Nobody knows whether it was written. It has to be read again. -/
  | unsure
  /-- It is decided. Every process puts the new version in place. -/
  | switching
  /-- It is in place everywhere, and everything may begin again. -/
  | releasing
  /-- It is running. What the old version needed is let go. -/
  | retiring
deriving Repr, DecidableEq, Inhabited

/-- Before the decision, everything can be taken back. -/
def Phase.open : Phase → Bool | .staging | .closing | .arming => true | _ => false

structure Coord where
  phase : Phase := .idle
  /-- What the disk says, as far as is known. -/
  version : Name
  target : Name := []
  attempt : Nat := 0
  waits : List Name := []
  members : List Nat := []
  /-- Who has not answered yet. -/
  waiting : List Nat := []
  /-- Processes that started in the middle of an update. They are let in when it is over. -/
  outside : List Nat := []
  /-- Processes that are gone, and not everybody has said yet that nothing more can come from them. -/
  lost : List Nat := []
deriving Repr, Inhabited

/-- How an attempt came out. -/
inductive Result where
  /-- It was given up, by this process or by nobody in particular, and the old version goes on. -/
  | deferred (why : Nat) (who : Option Nat)
  /-- Every process runs the new version, and it will be started next time. -/
  | active
  /-- And nothing of the old one is left. -/
  | complete
  /-- It is decided, but this process could not follow. What can notice stays closed there. -/
  | stuck (who : Nat)
deriving Repr, DecidableEq, Inhabited

inductive Command where
  | order (to : Nat) (attempt : Nat) (target : Name) (waits : List Name) (peers lost : List Nat) (o : Order)
  /-- Write the decision so that it stays written. -/
  | store (attempt : Nat) (version : Name)
  /-- Read what is written. -/
  | look (attempt : Nat)
  /-- A process may start, with this version. -/
  | admit (who : Nat) (version : Name)
  /-- Say `late` if this phase is not over in time. -/
  | watch (attempt : Nat) (p : Phase)
  | result (attempt : Nat) (r : Result)
deriving Repr, DecidableEq, Inhabited

inductive Happening where
  | offer (version : Name) (waits : List Name)
  | report (who : Nat) (attempt : Nat) (r : Report)
  | join (who : Nat)
  | leave (who : Nat)
  | late (attempt : Nat) (p : Phase)
  | stored (attempt : Nat) (ok : Option Bool)
  | found (attempt : Nat) (version : Name)
  /-- Try once more with those who could not follow. -/
  | again
deriving Repr, DecidableEq, Inhabited

def Coord.say (c : Coord) (o : Order) (m : Nat) : Command := .order m c.attempt c.target c.waits c.members c.lost o
def Coord.tell (c : Coord) (o : Order) : List Command := c.members.map (c.say o)

/-- Lets in whoever came in the meantime. -/
def Coord.rest (c : Coord) : Coord × List Command :=
  ({ c with phase := .idle, waiting := [], target := [], waits := [], members := c.members ++ c.outside, outside := [] }, c.outside.map (.admit · c.version))

/-- Gives up. Only before the decision, or when it is certain that nothing was written. -/
def Coord.abort (c : Coord) (why : Nat) (who : Option Nat) : Coord × List Command :=
  let (d, more) := c.rest
  (d, c.tell .abort ++ .result c.attempt (.deferred why who) :: more)

/-- The next step, once everybody has answered. -/
def Coord.advance (c : Coord) : Coord × List Command :=
  if c.waiting ≠ [] then (c, []) else
  match c.phase with
  | .staging => ({ c with phase := .closing, waiting := c.members, lost := [] }, .watch c.attempt .closing :: c.tell .close)
  | .closing => ({ c with phase := .arming, waiting := c.members }, .watch c.attempt .arming :: c.tell .arm)
  | .arming => ({ c with phase := .storing }, [.store c.attempt c.target])
  | .switching => ({ c with phase := .releasing, waiting := c.members }, c.tell .release)
  | .releasing => ({ c with phase := .retiring, waiting := c.members }, .result c.attempt .active :: .watch c.attempt .retiring :: c.tell .retire)
  | .retiring => let (d, more) := c.rest; (d, .result c.attempt .complete :: more)
  | _ => (c, [])

/-- What a process has to say for the phase to go on. -/
def Phase.answer : Phase → Option Report
  | .staging => some .staged | .closing => some .drained | .arming => some .armed
  | .switching => some .switched | .releasing => some .released | .retiring => some .retired | _ => none

/-- It is written: from now on there is only forward. -/
def Coord.decided (c : Coord) : Coord × List Command :=
  ({ c with phase := .switching, version := c.target, waiting := c.members }, c.tell .switch)

def Coord.step (c : Coord) : Happening → Coord × List Command
  | .offer v w =>
    if c.phase = .idle ∧ v ≠ c.version then
      let d := { c with phase := .staging, target := v, attempt := c.attempt + 1, waits := w, waiting := c.members }
      (d, .watch d.attempt .staging :: d.tell .stage)
    else (c, [])
  | .report m a r =>
    if a ≠ c.attempt ∨ m ∉ c.members then (c, []) else
    match r with
    | .refused why => if c.phase.open then c.abort why (some m) else if c.phase = .switching then (c, [.result a (.stuck m)]) else (c, [])
    | r => if c.phase.answer = some r then ({ c with waiting := c.waiting.filter (· != m) }, []) else (c, [])
  | .join m =>
    if m ∈ c.members ∨ m ∈ c.outside then (c, []) else
    if c.phase.open then { c with outside := c.outside ++ [m] }.abort 4 (some m)
    else if c.phase = .idle then ({ c with members := c.members ++ [m] }, [.admit m c.version])
    else ({ c with outside := c.outside ++ [m] }, [])
  | .leave m =>
    let d := { c with members := c.members.filter (· != m), waiting := c.waiting.filter (· != m), outside := c.outside.filter (· != m), lost := if m ∈ c.members then m :: c.lost else c.lost }
    if c.phase.open ∧ m ∈ c.members then d.abort 5 (some m) else (d, [])
  | .late a p =>
    if a = c.attempt ∧ p = c.phase then
      if p.open then c.abort 6 c.waiting.head? else if p = .retiring then c.rest else (c, [])
    else (c, [])
  | .stored a ok =>
    if a = c.attempt ∧ c.phase = .storing then
      match ok with
      | some true => c.decided
      | some false => c.abort 7 none
      | none => ({ c with phase := .unsure }, [.look a])
    else (c, [])
  | .found a v =>
    if a = c.attempt ∧ c.phase = .unsure then
      if v = c.target then c.decided else if v = c.version then c.abort 7 none else (c, [])
    else (c, [])
  | .again => if c.phase = .switching then (c, c.waiting.map (c.say .switch)) else (c, [])

/-- What happens, and every step that follows from it at once. -/
def Coord.on (c : Coord) (h : Happening) : Coord × List Command :=
  let rec go : Nat → Coord × List Command → Coord × List Command
    | 0, r => r
    | n + 1, (c, out) => let (d, more) := c.advance; if d.phase = c.phase then (c, out) else go n (d, out ++ more)
  go 8 (c.step h)

end Midair
