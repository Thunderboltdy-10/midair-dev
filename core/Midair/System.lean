import Midair.Coord
import Midair.Planner
/-!
# A whole application, with everything that can go wrong

The processes and the one that decides are the real ones: what they do is `Member.step`, `Coord.step` and `Coord.advance`, the functions that
are compiled and shipped. Around them is the worst world that is still allowed. Orders and answers are never used up, so each of them may come
late, twice, or in any order, or never. Processes start and die at any moment. Anything that can happen may happen next.

**What is taken as given about a host.** Everything else in this file may go wrong.

1. What begins from outside is announced with `begin`, and does not begin when the answer is `wait`. What a piece of work does belongs to a job
   that is counted, and it only reaches what the map of the version that runs there says (`Program.uses`).
2. What is handed to another process goes with the ticket that `hand` gave, and only to a process that has been let in. When a process reports
   that something is over, or hands something on, that arrives at most once, in any order, or never. A ticket that got the answer `wait` is kept, or never begins.
3. That a process is gone (`gone`, `leave`) is only said when it is. `gone` is said when nothing that it had sent can arrive any more. Numbers of
   processes are never used again.
4. `did` is only said of something that was asked for. The version that runs in a process is the one that the core says: putting the new one in
   place happens at one moment, and that is when `did switch` is said.
5. What is said about the disk is so, and a write has ended, one way or the other, once anything was said about it.
6. An update is only offered with a plan that the checker accepts. That this gives `Good` is proven at the end of this file.
7. There is one that decides, it does not forget, and it goes on for as long as any process does. A process that is let in starts with the version that it was
   let in with.
-/
namespace Midair

/-- What the versions of an application are like, as far as it matters here. -/
structure Program where
  /-- In this version, work that came in at this place may reach this part. -/
  uses : Name → Name → Name → Prop
  /-- What this part is in this version. -/
  code : Name → Name → Name
  /-- Which processes can make others wait when they begin. Any of them can say something else later (`can`). -/
  patient : Nat → Bool

/-- What came in at a place that does not have to wait finds the same in both versions. -/
def Good (P : Program) (v v' : Name) (waits : List Name) : Prop :=
  ∀ n, n ∉ waits → ∀ u, (P.uses v n u ↔ P.uses v' n u) ∧ (P.uses v n u → P.code v u = P.code v' u)

/-- What is on its way between processes. -/
inductive Wire where
  | ticket (to : Nat) (t : Ticket)
  | over (by_ to job : Nat)
deriving DecidableEq

/-- Some work read a part. Nothing in the real thing writes this down. It is only here to say what is promised. -/
structure Seen where
  home : Nat × Nat
  name : Name
  part : Name
  version : Name

structure World where
  c : Coord
  /-- The processes that run now. -/
  procs : Nat → Option Member := fun _ => none
  /-- All that ever ran. -/
  started : List Nat := []
  /-- All that was ever ordered, answered and asked of hosts. -/
  orders : List Command := []
  reports : List (Nat × Nat × Report) := []
  deeds : List (Nat × Nat × Deed) := []
  wire : List Wire := []
  disk : Name
  seen : List Seen := []

def World.first (v : Name) : World := { c := { version := v }, disk := v }

/-- The processes that are let in. -/
def admitted : List Command → List (Nat × Name)
  | [] => []
  | .admit m v :: l => (m, v) :: admitted l
  | _ :: l => admitted l

def World.letIn (P : Program) (w : World) : List (Nat × Name) → World
  | [] => w
  | (k, v) :: l => World.letIn P { w with procs := fun q => if q = k then some { me := k, version := v, patient := P.patient k } else w.procs q, started := k :: w.started } l

/-- The one that decides did something. -/
def World.decide (P : Program) (w : World) (r : Coord × List Command) : World :=
  World.letIn P { w with c := r.1, orders := r.2 ++ w.orders } (admitted r.2)

/-- What a host does with what the core said: it sends it. `to` is where something was handed to. -/
def sent (p to : Nat) : List Act → List Wire
  | [] => []
  | .ticket t :: l => .ticket to t :: sent p to l
  | .over x :: l => .over p x.1 x.2 :: sent p to l
  | _ :: l => sent p to l
def told (p : Nat) : List Act → List (Nat × Nat × Report)
  | [] => []
  | .tell a r :: l => (p, a, r) :: told p l
  | _ :: l => told p l
def asks (p : Nat) : List Act → List (Nat × Nat × Deed)
  | [] => []
  | .do a d :: l => (p, a, d) :: asks p l
  | _ :: l => asks p l

/-- A process did something. `wire` is what is still on its way without what it just took. -/
def World.act (w : World) (p to : Nat) (wire : List Wire) (r : Member × List Act) : World :=
  { w with procs := fun q => if q = p then some r.1 else w.procs q, reports := told p r.2 ++ w.reports, deeds := asks p r.2 ++ w.deeds,
           wire := sent p to r.2 ++ wire }

/-- What a host may tell the one that decides. -/
def World.honest (P : Program) (w : World) : Happening → Prop
  | .offer v waits => Good P w.c.version v waits
  | .report p a r => (p, a, r) ∈ w.reports
  | .join p => p ∉ w.started
  | .leave p => w.procs p = none
  | .stored _ ok => (ok = some true → w.disk = w.c.target) ∧ (ok = some false → w.disk ≠ w.c.target)
  | .found _ v => v = w.disk
  | .late _ _ | .again => True

/-- Everything that can happen. -/
inductive Step (P : Program) : World → World → Prop
  | coord (w : World) (h : Happening) (ok : w.honest P h) : Step P w (w.decide P (w.c.step h))
  | advance (w : World) : Step P w (w.decide P w.c.advance)
  /-- What was ordered reaches the disk. -/
  | write (w : World) (h : w.c.phase = .storing) (v : Name) (o : .store w.c.attempt v ∈ w.orders) : Step P w { w with disk := v }
  | die (w : World) (p : Nat) : Step P w { w with procs := fun q => if q = p then none else w.procs q }
  /-- Something that was on its way never arrives, as when its sender or its receiver dies. -/
  | lose (w : World) (x : Wire) : Step P w { w with wire := w.wire.erase x }
  | begin (w : World) (p : Nat) (m : Member) (h : w.procs p = some m) (n : Name) : Step P w (w.act p p w.wire (m.step (.begin n)))
  | take (w : World) (p : Nat) (m : Member) (h : w.procs p = some m) (t : Ticket) (o : .ticket p t ∈ w.wire) (now : (m.step (.take t)).2 ≠ [.wait]) :
      Step P w (w.act p p (w.wire.erase (.ticket p t)) (m.step (.take t)))
  | more (w : World) (p : Nat) (m : Member) (h : w.procs p = some m) (j : Nat) : Step P w (w.act p p w.wire (m.step (.more j)))
  | can (w : World) (p : Nat) (m : Member) (h : w.procs p = some m) (b : Bool) : Step P w (w.act p p w.wire (m.step (.can b)))
  | less (w : World) (p : Nat) (m : Member) (h : w.procs p = some m) (j : Nat) : Step P w (w.act p p w.wire (m.step (.less j)))
  | hand (w : World) (p : Nat) (m : Member) (h : w.procs p = some m) (j to : Nat) (o : to ∈ w.started) : Step P w (w.act p to w.wire (m.step (.hand j to)))
  | over (w : World) (p : Nat) (m : Member) (h : w.procs p = some m) (j q : Nat) (o : .over q p j ∈ w.wire) :
      Step P w (w.act p p (w.wire.erase (.over q p j)) (m.step (.over j q)))
  | gone (w : World) (p : Nat) (m : Member) (h : w.procs p = some m) (k : Nat) (dead : w.procs k = none)
      (none : ∀ t, .ticket p t ∈ w.wire → t.parent.1 ≠ k) (none' : ∀ j, .over k p j ∉ w.wire) : Step P w (w.act p p w.wire (m.step (.gone k)))
  | hear (w : World) (p : Nat) (m : Member) (h : w.procs p = some m) (a : Nat) (t : Name) (ws : List Name) (pe lo : List Nat) (o : Order)
      (said : .order p a t ws pe lo o ∈ w.orders) : Step P w (w.act p p w.wire (m.step (.hear a t ws pe lo o)))
  | did (w : World) (p : Nat) (m : Member) (h : w.procs p = some m) (a : Nat) (d : Deed) (ok : Bool) (asked : (p, a, d) ∈ w.deeds) :
      Step P w (w.act p p w.wire (m.step (.did a d ok)))
  /-- Work that is going on reads something, in the version that runs in its process. -/
  | read (w : World) (p : Nat) (m : Member) (h : w.procs p = some m) (j : Job) (hj : j ∈ m.jobs) (u : Name) (may : P.uses m.version j.name u) :
      Step P w { w with seen := ⟨j.home, j.name, u, m.version⟩ :: w.seen }

inductive Reachable (P : Program) (v : Name) : World → Prop
  | first : Reachable P v (World.first v)
  | step {w w' : World} : Reachable P v w → Step P w w' → Reachable P v w'

/-! ## What the checker has to do with it

An application whose versions are described by maps, which are what the build makes and the checker reads, is a `Program`. Work comes in at the
parts that something outside can begin. What an accepted plan says has to wait is enough, in the sense of `Good`. So an offer that follows an
accepted plan is an honest one. -/

/-- How a part with this name is described. -/
def Map.digest (m : Map) (u : Name) : Name :=
  ((List.range m.parts.size).findSome? fun i => match m.at? i with | some p => if p.name = u then some p.digest else none | none => none).getD []

def Program.of (maps : Name → Map) (patient : Nat → Bool) : Program where
  uses v n u := ∃ i p j q, (maps v).at? i = some p ∧ p.root = true ∧ p.name = n ∧ Reach (maps v) i j ∧ (maps v).at? j = some q ∧ q.name = u
  code v u := (maps v).digest u
  patient := patient

theorem Map.digest_eq {m : Map} (h : m.tidy = true) {i : Nat} {p : Part} (hp : m.at? i = some p) : m.digest p.name = p.digest := by
  unfold Map.digest
  cases e : List.findSome? _ _ with
  | none =>
    have := List.findSome?_eq_none_iff.1 e i (List.mem_range.2 (at_lt hp))
    simp [hp] at this
  | some d =>
    obtain ⟨k, _, hk⟩ := List.exists_of_findSome?_eq_some e
    split at hk
    · rename_i q hq
      split at hk
      · rename_i n
        cases Map.once h hq hp n
        rw [hp] at hq; cases hq; cases hk; rfl
      · cases hk
    · cases hk

theorem mem_foldl {f : List Name → Name → List Name} (hf : ∀ out a y, y ∈ out ∨ y = a → y ∈ f out a) {x : Name} (l out : List Name) (h : x ∈ out ∨ x ∈ l) :
    x ∈ l.foldl f out := by
  induction l generalizing out with
  | nil => simpa using h
  | cons a l ih =>
    refine ih _ ?_
    rcases h with h | h
    · exact .inl (hf _ _ _ (.inl h))
    · rcases List.mem_cons.1 h with h | h
      · exact .inl (hf _ _ _ (.inr h))
      · exact .inr h

theorem mem_dedup {x : Name} {l : List Name} (h : x ∈ l) : x ∈ dedup l := by
  refine List.mem_reverse.2 (mem_foldl (fun out a y hy => ?_) l [] (.inr h))
  dsimp only
  split
  · split
    · rename_i e
      rcases hy with hy | rfl
      · exact hy
      · rw [beq_iff_eq.1 e]; exact List.mem_cons_self
    · rcases hy with hy | rfl
      · exact List.mem_cons_of_mem _ hy
      · exact List.mem_cons_self
  · rcases hy with hy | rfl
    · cases hy
    · exact List.mem_cons_self

theorem mem_names {m : Map} {p : Nat → Part → Bool} {i : Nat} {x : Part} (hx : m.at? i = some x) (h : p i x = true) : x.name ∈ Plan.names m p := by
  simp only [Plan.names, List.mem_filterMap, List.mem_range]
  exact ⟨i, at_lt hx, by simp [hx, h]⟩

/-- **What an accepted plan lets wait is enough.** -/
theorem good_of_plan {maps : Name → Map} {patient : Nat → Bool} {v v' : Name} {c : Plan} (h : c.holds (maps v) (maps v') = true) :
    Good (Program.of maps patient) v v' (c.gates (maps v) (maps v')) := by
  intro n hn u
  have gate : ∀ x, x ∈ Plan.names (maps v) (fun i p => p.root && c.ta i) ++ Plan.names (maps v') (fun j q => q.root && c.tb j) → x ∈ c.gates (maps v) (maps v') := by
    intro x hx
    exact mem_dedup (List.mem_mergeSort.2 hx)
  have ca : ∀ {i p}, (maps v).at? i = some p → p.root = true → p.name = n → c.ta i = false := by
    intro i p hp r e
    cases t : c.ta i with
    | false => rfl
    | true => exact absurd (gate n (List.mem_append_left _ (e ▸ mem_names hp (by simp [r, t])))) hn
  have cb : ∀ {j q}, (maps v').at? j = some q → q.root = true → q.name = n → c.tb j = false := by
    intro i p hp r e
    cases t : c.tb i with
    | false => rfl
    | true => exact absurd (gate n (List.mem_append_right _ (e ▸ mem_names hp (by simp [r, t])))) hn
  have al : ∀ {p q : Part}, p.alike c q = true → p.name = q.name ∧ p.digest = q.digest ∧ p.root = q.root := by
    intro p q h; simp only [Part.alike, Bool.and_eq_true, beq_iff_eq] at h; grind
  obtain ⟨ta, tb⟩ := holds_tidy h
  have there : ∀ {i p j q}, (maps v).at? i = some p → p.root = true → p.name = n → Reach (maps v) i j → (maps v).at? j = some q → q.name = u →
      (Program.of maps patient).uses v' n u ∧ (maps v).digest u = (maps v').digest u := by
    intro i p j q hp r e re hq eu
    have t := ca hp r e
    obtain ⟨_, _, j0, q0, hj0, hq0, _, a0, _⟩ := same_step h hp t
    obtain ⟨j', w, x, y, hj, _, rb, hx, hy, a, _⟩ := unaffected h re hp t
    rw [hj0] at hj; cases hj
    rw [hq] at hx; cases hx
    obtain ⟨n1, _, r1⟩ := al a0
    obtain ⟨n2, d2, _⟩ := al a
    refine ⟨⟨j0, q0, w, y, hq0, by rw [← r1, r], by rw [← n1, e], rb, hy, by rw [← n2, eu]⟩, ?_⟩
    have a := Map.digest_eq ta hq
    have b := Map.digest_eq tb hy
    rw [eu] at a; rw [← n2, eu] at b
    rw [a, b, d2]
  constructor
  · constructor
    · rintro ⟨i, p, j, q, hp, r, e, re, hq, eu⟩
      exact (there hp r e re hq eu).1
    · rintro ⟨j, q, w, y, hq, r, e, re, hy, eu⟩
      have t := cb hq r e
      have nw := holds_new h hq
      simp only [Plan.new, List.append_eq_nil_iff] at nw
      have nw := nw.1.2
      split at nw
      · simp only [List.append_eq_nil_iff, need_nil, t] at nw
        exact absurd nw.1.1.1 (by simp)
      · rename_i i hi
        simp only [List.append_eq_nil_iff, need_nil, Bool.and_eq_true, beq_iff_eq, Option.isSome_iff_exists, t, Bool.false_or, Bool.not_eq_true'] at nw
        obtain ⟨⟨⟨hg, p, hp⟩, ta0⟩, _⟩ := nw
        obtain ⟨_, _, j0, q0, hj0, hq0, _, a0, _⟩ := same_step h hp ta0
        rw [hg] at hj0; cases hj0
        rw [hq] at hq0; cases hq0
        obtain ⟨n1, _, r1⟩ := al a0
        obtain ⟨x, hx, tx, rx⟩ := unaffected' h re hp ta0 hg
        obtain ⟨_, w', px, y', _, hw', _, hpx, hy', a, _⟩ := unaffected h rx hp ta0
        rw [hx] at hw'; cases hw'
        rw [hy] at hy'; cases hy'
        exact ⟨i, p, x, px, hp, by rw [r1, r], by rw [n1, e], rx, hpx, by rw [(al a).1, eu]⟩
  · rintro ⟨i, p, j, q, hp, r, e, re, hq, eu⟩
    exact (there hp r e re hq eu).2

end Midair
