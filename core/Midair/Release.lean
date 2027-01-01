import Midair.Map
/-!
# Is this release for us, and which one starts next time?

A signature says who made a release. It does not say that the release is meant for this application, on this machine, after the version that runs.
That is decided here. What is written on the disk about the version to start with is also read here, because a machine can lose its power in the
middle of writing it.
-/
namespace Midair

structure Release where
  app : Name
  channel : Name
  /-- Goes up by at least one with every release of a channel. -/
  sequence : Nat
  build : Name
  /-- The oldest loader that can carry it. -/
  loader : Nat
  /-- The systems and processors it is for. None means all. -/
  platforms : List Name
  /-- The builds that it can follow while they run. -/
  bases : List Name
deriving Repr, DecidableEq

structure Place where
  app : Name
  channel : Name
  platform : Name
  loader : Nat
  /-- The build that runs, and its number. -/
  build : Name
  sequence : Nat
deriving Repr, DecidableEq

inductive Verdict where
  /-- It can follow while the application runs. -/
  | take
  /-- It is what runs already. -/
  | same
  /-- It is right, but there is no way to it from the version that runs. -/
  | noWay
  /-- It is not for us. -/
  | refuse (why : Nat)
deriving Repr, DecidableEq

def Place.judge (p : Place) (r : Release) : Verdict :=
  if r.app ≠ p.app then .refuse 1 else
  if r.channel ≠ p.channel then .refuse 2 else
  if r.sequence < p.sequence then .refuse 3 else
  if r.sequence = p.sequence then (if r.build = p.build then .same else .refuse 4) else
  if p.loader < r.loader then .refuse 5 else
  if r.platforms ≠ [] ∧ p.platform ∉ r.platforms then .refuse 6 else
  if p.build ∈ r.bases then .take else .noWay

/-- **Only what is meant for us, and never an older one.** -/
theorem Place.judge_take {p : Place} {r : Release} (h : p.judge r = .take) :
    r.app = p.app ∧ r.channel = p.channel ∧ p.sequence < r.sequence ∧ r.loader ≤ p.loader ∧ (r.platforms = [] ∨ p.platform ∈ r.platforms) ∧ p.build ∈ r.bases := by
  unfold Place.judge at h
  repeat' split at h
  all_goals first | (simp at h; done) | skip
  rename_i h1 h2 h3 h4 h5 h6 h7
  refine ⟨by simpa using h1, by simpa using h2, by omega, by omega, ?_, h7⟩
  by_cases e : r.platforms = []
  · exact .inl e
  · exact .inr (by simpa [e] using h6)

/-- One of the two places on the disk where the decision is written. `whole` says that what is there is complete: its checksum is right. -/
structure Slot where
  whole : Bool
  count : Nat
  build : Name
deriving Repr, DecidableEq

def newer : Option Slot → Slot → Option Slot
  | o, s => if s.whole = false then o else match o with | none => some s | some t => if t.count < s.count then some s else some t

/-- What was decided last. Nothing if neither place can be read, and then nobody guesses. -/
def decided (a b : Slot) : Option Slot := newer (newer none a) b

/-- The place for the next decision is the one that does not hold the last. -/
def nextPlace (a b : Slot) : Nat := match decided a b with | none => 0 | some s => if a.whole ∧ a.count = s.count then 1 else 0

/-- **A decision is there or it is not.** Whatever the machine leaves of `new` when it stops in the middle of writing it: the last decision stands, or the new one does. -/
theorem decided_or_not (old new : Slot) (h : old.whole = true) (hn : old.count < new.count) (left : Slot)
    (hl : left.whole = false ∨ left = new) :
    (decided old left = some old ∨ decided old left = some new) ∧ (decided left old = some old ∨ decided left old = some new) := by
  rcases hl with e | rfl
  · simp [decided, newer, h, e]
  · cases e : left.whole <;> simp [decided, newer, h, e, hn, Nat.not_lt.mpr (Nat.le_of_lt hn)]

end Midair
