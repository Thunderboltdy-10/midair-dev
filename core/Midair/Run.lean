import Midair.Safe
/-!
# An update from beginning to end

What is proven in `Safe.lean` would also be true if nothing could ever happen. So here is one whole update, step by step: two processes, work that
goes from one to the other, work that goes on while the version changes under it, and work that begins when it is over.
-/
namespace Midair.Run

/-- A version that says nothing but its number, and two places where work comes in. What comes in at the first has to wait, because the part that it uses changes. -/
def old : Name := [1]
def new : Name := [2]
def busy : Name := [10]
def calm : Name := [11]

/-- The part that is not the same in the new version, and one that is. -/
def changed : Name := [20]
def same : Name := [21]

def reach (n u : Name) : Bool := (n == busy && u == changed) || (n == calm && u == same)
def app : Program where
  uses _ n u := reach n u = true
  code v u := if u = changed then v else []
  patient _ := false

theorem good : Good app old new [busy] := by
  intro n hn u
  simp only [List.mem_singleton] at hn
  simp only [app, reach, beq_eq_false_iff_ne.2 hn, Bool.false_and, Bool.false_or, Bool.and_eq_true, beq_iff_eq, true_and, and_imp]
  rintro _ rfl; rfl

/-- One thing that happens. -/
inductive Move where
  | coord (h : Happening) | advance | write (v : Name) | act (p : Nat) (e : Event) | read (p i : Nat) (u : Name)

/-- Whether the one that decides can be told this now. -/
def may (w : World) : Happening → Bool
  | .offer v l => w.c.version == old && v == new && l == [busy]
  | .report p a r => decide ((p, a, r) ∈ w.reports)
  | .join p => decide (p ∉ w.started)
  | .leave p => (w.procs p).isNone
  | .stored _ o => o == some true && w.disk == w.c.target
  | .found _ v => v == w.disk
  | .late _ _ | .again => true

theorem may_honest {w : World} {h : Happening} (ok : may w h = true) : w.honest app h := by
  cases h <;> simp_all [World.honest, may]
  exact good

/-- Does it, if it can happen now. -/
def play (w : World) : Move → Option World
  | .coord h => if may w h then some (w.decide app (w.c.step h)) else none
  | .advance => some (w.decide app w.c.advance)
  | .write v => if w.c.phase = .storing ∧ .store w.c.attempt v ∈ w.orders then some { w with disk := v } else none
  | .act p e => match w.procs p with
    | none => none
    | some m => match e with
      | .begin n => some (w.act p p w.wire (m.step (.begin n)))
      | .more j => some (w.act p p w.wire (m.step (.more j)))
      | .less j => some (w.act p p w.wire (m.step (.less j)))
      | .can b => some (w.act p p w.wire (m.step (.can b)))
      | .take t => if .ticket p t ∈ w.wire ∧ (m.step (.take t)).2 ≠ [.wait] then some (w.act p p (w.wire.erase (.ticket p t)) (m.step (.take t))) else none
      | .hand j to => if to ∈ w.started then some (w.act p to w.wire (m.step (.hand j to))) else none
      | .over j q => if .over q p j ∈ w.wire then some (w.act p p (w.wire.erase (.over q p j)) (m.step (.over j q))) else none
      | .gone _ => none
      | .hear a t ws pe lo o => if .order p a t ws pe lo o ∈ w.orders then some (w.act p p w.wire (m.step (.hear a t ws pe lo o))) else none
      | .did a d ok => if (p, a, d) ∈ w.deeds then some (w.act p p w.wire (m.step (.did a d ok))) else none
  | .read p i u => match w.procs p with
    | none => none
    | some m => match m.jobs.find? (·.id == i) with
      | none => none
      | some j => if reach j.name u then some { w with seen := ⟨j.home, j.name, u, m.version⟩ :: w.seen } else none

/-- What can be played is a step. -/
theorem play_step {w w' : World} {x : Move} (h : play w x = some w') : Step app w w' := by
  cases x with
  | coord h' =>
    simp only [play] at h
    split at h <;> cases h
    rename_i ok
    exact .coord w h' (may_honest ok)
  | advance => cases h; exact .advance w
  | write v =>
    simp only [play] at h
    split at h <;> cases h
    rename_i c; exact .write w c.1 v c.2
  | act p e =>
    simp only [play] at h
    split at h
    · cases h
    rename_i m hm
    cases e <;> simp only at h
    case gone => cases h
    case begin n => cases h; exact .begin w p m hm n
    case more n => cases h; exact .more w p m hm n
    case less n => cases h; exact .less w p m hm n
    case can b => cases h; exact .can w p m hm b
    all_goals split at h <;> cases h
    · rename_i t c; exact .take w p m hm t c.1 c.2
    · rename_i j to c; exact .hand w p m hm j to c
    · rename_i j q c; exact .over w p m hm j q c
    · rename_i c; exact .hear w p m hm _ _ _ _ _ _ c
    · rename_i c; exact .did w p m hm _ _ _ c
  | read p i u =>
    simp only [play] at h
    split at h
    · cases h
    rename_i m hm
    split at h
    · cases h
    rename_i j hj
    split at h <;> cases h
    rename_i c
    exact .read w p m hm j (List.mem_of_find?_eq_some hj) u c

def playAll (w : World) : List Move → Option World
  | [] => some w
  | x :: l => match play w x with | some w' => playAll w' l | none => none

theorem playAll_reachable {v : Name} {w w' : World} (l : List Move) (r : Reachable app v w) (h : playAll w l = some w') : Reachable app v w' := by
  induction l generalizing w with
  | nil => cases h; exact r
  | cons x l ih =>
    simp only [playAll] at h
    split at h
    · rename_i hx; exact ih (r.step (play_step hx)) h
    · cases h

/-- Both processes hear this order, their hosts do what it asks for, if anything, and both answer. -/
def round (o : Order) (d : Option Deed) (r : Report) (between : List Move) : List Move :=
  let one (p : Nat) : List Move := .act p (.hear 1 new [busy] [0, 1] [] o) :: (d.map fun d => Move.act p (.did 1 d true)).toList
  one 0 ++ between ++ one 1 ++ [.coord (.report 0 1 r), .coord (.report 1 1 r), .advance]

def moves : List Move :=
  [.coord (.join 0), .coord (.join 1),
   -- Something comes in at the first process, and a part of it is done in the second.
   .act 0 (.begin busy), .read 0 0 changed, .act 0 (.hand 0 1), .act 1 (.take { parent := (0, 0), name := busy, home := (0, 0), depth := 0 }), .read 1 0 changed,
   -- Something else begins that will still be going on when all is over.
   .act 0 (.begin calm), .read 0 1 same,
   .coord (.offer new [busy])] ++
  round .stage (some .stage) .staged [] ++
  -- Now the first work has to end, and it does, on both sides.
  [.act 0 (.hear 1 new [busy] [0, 1] [] .close), .act 1 (.hear 1 new [busy] [0, 1] [] .close),
   .act 1 (.less 0), .act 0 (.less 0), .act 0 (.over 0 1), .coord (.report 1 1 .drained), .coord (.report 0 1 .drained), .advance] ++
  round .arm (some .convert) .armed [] ++
  [.write new, .coord (.stored 1 (some true))] ++
  -- The one process has switched and the other has not. What does not have to wait goes on.
  round .switch (some .switch) .switched [.read 0 1 same, .act 0 (.hand 1 1), .act 1 (.take { parent := (0, 1), name := calm, home := (0, 1), depth := 0 }), .read 1 1 same] ++
  round .release none .released [] ++
  round .retire (some .retire) .retired [] ++
  -- And what had to wait can begin.
  [.act 1 (.begin busy), .read 1 2 changed]

/-- How it comes out: the new version is on the disk and runs in both processes, which are open, and everything that began was done. -/
def came (w : World) : Bool :=
  w.c.phase == .idle && w.c.version == new && w.disk == new &&
  (match w.procs 0, w.procs 1 with | some a, some b => a.version == new && b.version == new && a.gate == .idle && b.gate == .idle | _, _ => false) &&
  (w.seen.map fun s => (s.home, s.name, s.part, s.version)) ==
    -- What came in first has seen only the old version, in both processes, and what came in last only the new one. The one between was going on in both.
    [((1, 2), busy, changed, new), ((0, 1), calm, same, old), ((0, 1), calm, same, new), ((0, 1), calm, same, old), ((0, 0), busy, changed, old), ((0, 0), busy, changed, old)]

/-- **A whole update can really happen**, from an application in which nothing runs to one in which both processes run the new version, with work before it, all
through it, and after it. -/
theorem whole_update : ∃ w, Reachable app old w ∧ came w = true := by
  have h : ((playAll (World.first old) moves).any came) = true := by decide +kernel
  obtain ⟨w, hw, c⟩ := (Option.any_eq_true ..).1 h
  exact ⟨w, playAll_reachable moves .first hw, c⟩

end Midair.Run
