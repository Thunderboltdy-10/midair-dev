import Midair.Map
/-!
# May this version follow that one, while it runs?

The checker gets two maps and a plan, and gives a list of reasons why not. An empty list means yes. It does not trust whoever made the plan.

* `touched` parts are those that are not the same in both versions, and everything that can reach one. What can begin there has to wait.
* `fresh` parts of the new version are those that can reach something that fills a cell which the old version does not have.

What an empty list means is proven at the end, for all maps and all plans:

* `unaffected`: what begins at a place that does not have to wait finds the very same parts in both versions, however far it goes. So it
  cannot notice the change, whenever that comes.
* `kept`: everything that fills a cell of the running program fills it in the same way in the new version, and the new version fills it in no other
  way, except from places that the old one did not have. So the cell has the value that the same events would have given it in the new version.
* `missed_nothing`: a cell that is new has the value it would have if the new version had been running all along, because nothing that could
  have filled it has had an occasion to.
-/
namespace Midair

structure Plan where
  touchedA : Array Bool
  touchedB : Array Bool
  fresh : Array Bool
  /-- Where each part of the old version is in the new one. -/
  to : Array (Option Nat)
  back : Array (Option Nat)
deriving Inhabited

def Plan.ta (c : Plan) (i : Nat) : Bool := (c.touchedA[i]?).getD true
def Plan.tb (c : Plan) (i : Nat) : Bool := (c.touchedB[i]?).getD true
def Plan.fr (c : Plan) (i : Nat) : Bool := (c.fresh[i]?).getD true
def Plan.goes (c : Plan) (i : Nat) : Option Nat := (c.to[i]?).getD none
def Plan.came (c : Plan) (i : Nat) : Option Nat := (c.back[i]?).getD none

/-- Why an update cannot be made. The numbers are part of the format. -/
inductive Why where
  /-- 1. The plan leaves out something that can reach a change. Whoever made it is at fault. -/
  | incomplete
  /-- 2. The plan does not fit the maps. -/
  | mismatch
  /-- 3. A cell keeps something in another form now. -/
  | form
  /-- 4. What happened so far would have left something else in a cell if the new version had been running, such as euros where it expects cents. -/
  | meaning
  /-- 5. A new cell has missed what happened before it was there. -/
  | missed
  /-- 6. Code whose work cannot be counted would change. -/
  | uncounted
  /-- 7. Something may fill cells in ways nobody knows, or is agreed on with somebody outside, and it would change. -/
  | hidden
  /-- 8. What runs at the start of the program is not the same. -/
  | start
  /-- 9. Code that somebody outside may hold on to is gone, or would need a variable that it did not need before. -/
  | holds
  /-- 10. It is another application, or its processes are not the same ones. -/
  | other
deriving DecidableEq, Repr, Inhabited

def Why.num : Why → Nat
  | .incomplete => 1 | .mismatch => 2 | .form => 3 | .meaning => 4 | .missed => 5 | .uncounted => 6 | .hidden => 7 | .start => 8 | .holds => 9 | .other => 10

abbrev Reasons := List (Why × Name)
def need (ok : Bool) (w : Why) (n : Name) : Reasons := if ok then [] else [(w, n)]

theorem need_nil {ok w n} : need ok w n = [] ↔ ok = true := by cases ok <;> simp [need]

/-- Everything the value in a cell can have come from. -/
def Part.sources (p : Part) : List Name := p.first.toList ++ p.writes.map (·.2)

def absent (m : Map) (n : Name) : Bool := below m.parts.size fun i => match m.at? i with | some p => p.name != n | none => true

/-- The same in both versions, apart from what is checked about cells by themselves. -/
def Part.alike (c : Plan) (p q : Part) : Bool :=
  p.name == q.name && p.role == q.role && p.kind == q.kind && p.digest == q.digest && p.root == q.root && p.hidden == q.hidden
    && p.uses.map c.goes == q.uses.map some

/-- What has to hold for a part of the old version. -/
def Plan.old (c : Plan) (b : Map) (i : Nat) (p : Part) : Reasons :=
  need ((!p.unknown || c.ta i) && p.uses.all (fun j => !c.ta j || c.ta i)) .incomplete p.name ++
  (match c.goes i with
   | none => need (c.ta i) .incomplete p.name ++ need (absent b p.name) .mismatch p.name ++ need (!p.hidden) .hidden p.name ++ need (p.kind != .start) .start p.name ++
      need (!p.root) .holds p.name
   | some j => match b.at? j with
     | none => [(.mismatch, p.name)]
     | some q => need (p.name == q.name && p.kind == q.kind && p.role == q.role && c.came j == some i) .mismatch p.name ++
        need (c.ta i || p.alike c q && !c.tb j) .incomplete p.name ++
        need (!p.hidden || p.digest == q.digest) .hidden p.name ++
        need (p.kind != .start || p.digest == q.digest) .start p.name ++
        (if p.kind == .cell then need (p.digest == q.digest) .form p.name ++ need (p.sources.all q.sources.contains && q.first == p.first && q.writes.all fun w => p.sources.contains w.2 || (c.came w.1).isNone) .meaning p.name else []) ++
        need (p.kind != .code || q.holds.all fun h => p.holds.any fun g => c.goes g == some h) .holds p.name) ++
  need (!p.uncounted || !c.ta i) .uncounted p.name

/-- What has to hold for a part of the new version. -/
def Plan.new (c : Plan) (a : Map) (j : Nat) (q : Part) : Reasons :=
  need ((!q.unknown || c.tb j) && q.uses.all (fun k => !c.tb k || c.tb j)) .incomplete q.name ++
  (match c.came j with
   | none => need (c.tb j) .incomplete q.name ++ need (absent a q.name) .mismatch q.name ++ need (q.kind != .start || q.late) .start q.name ++
      (if q.kind == .cell then need (q.first.isSome && q.writes.all fun w => c.fr w.1) .missed q.name else [])
   | some i => need (c.goes i == some j && (a.at? i).isSome) .mismatch q.name ++ need (c.tb j || !c.ta i) .incomplete q.name ++
      need (!c.fr j || !q.root && q.kind != .start) .missed q.name) ++
  need (q.uses.all fun k => !c.fr k || c.fr j) .incomplete q.name

def Plan.newCells (c : Plan) (b : Map) : Bool := !below b.parts.size fun j => match b.at? j with | some q => q.kind != .cell || (c.came j).isSome | none => true

/-- Was it already like this in the old version? -/
def Plan.wasWild (c : Plan) (a : Map) (j : Nat) (q : Part) : Bool :=
  match c.came j with | some i => (match a.at? i with | some p => p.unknown == q.unknown && p.hidden == q.hidden | none => false) | none => false
/-- It may do more than is listed. -/
def Part.wild (q : Part) : Bool := (q.unknown || q.hidden) && q.kind != .contract

/-- Every reason against it. -/
def Plan.reasons (c : Plan) (a b : Map) : Reasons :=
  need (a.app == b.app && a.roles == b.roles) .other b.app ++
  need (a.tidy && b.tidy) .mismatch b.app ++
  (List.range a.parts.size).flatMap (fun i => match a.at? i with | some p => c.old b i p | none => []) ++
  (List.range b.parts.size).flatMap (fun j => match b.at? j with | some q => c.new a j q | none => []) ++
  (if c.newCells b then (List.range b.parts.size).flatMap (fun j => match b.at? j with | some q => need (!(q.unknown || q.hidden && q.kind != .contract) || c.fr j) .missed q.name | none => []) else []) ++
  (List.range b.parts.size).flatMap (fun j => match b.at? j with | some q => need (!q.wild || c.wasWild a j q || c.fr j) .hidden q.name | none => [])

def Plan.holds (c : Plan) (a b : Map) : Bool := (c.reasons a b).isEmpty

/-! ## What an empty list means -/

inductive Reach (m : Map) : Nat → Nat → Prop
  | here (i) : Reach m i i
  | there {i j k p} : m.at? i = some p → j ∈ p.uses → Reach m j k → Reach m i k

theorem at_lt {m : Map} {i : Nat} {p : Part} (h : m.at? i = some p) : i < m.parts.size := by
  rcases Nat.lt_or_ge i m.parts.size with l | l
  · exact l
  · simp [Map.at?, Array.getElem?_eq_none l] at h

section
variable {a b : Map} {c : Plan}

theorem holds_old (h : c.holds a b = true) {i : Nat} {p : Part} (hp : a.at? i = some p) : c.old b i p = [] := by
  simp only [Plan.holds, Plan.reasons, List.isEmpty_iff, List.append_eq_nil_iff, List.flatMap_eq_nil_iff, List.mem_range] at h
  have := h.1.1.1.2 i (at_lt hp); rw [hp] at this; exact this

theorem holds_new (h : c.holds a b = true) {j : Nat} {q : Part} (hq : b.at? j = some q) : c.new a j q = [] := by
  simp only [Plan.holds, Plan.reasons, List.isEmpty_iff, List.append_eq_nil_iff, List.flatMap_eq_nil_iff, List.mem_range] at h
  have := h.1.1.2 j (at_lt hq); rw [hq] at this; exact this

theorem holds_tidy (h : c.holds a b = true) : a.tidy = true ∧ b.tidy = true := by
  simp only [Plan.holds, Plan.reasons, List.isEmpty_iff, List.append_eq_nil_iff, need_nil, Bool.and_eq_true] at h
  exact h.1.1.1.1.2

/-- A part that is not touched is the same in the new version, and so is everything it uses. -/
theorem same_step (h : c.holds a b = true) {i : Nat} {p : Part} (hp : a.at? i = some p) (ht : c.ta i = false) :
    (∀ j ∈ p.uses, c.ta j = false) ∧ p.unknown = false ∧
    ∃ j q, c.goes i = some j ∧ b.at? j = some q ∧ c.came j = some i ∧ p.alike c q = true ∧ c.tb j = false := by
  have o := holds_old h hp
  simp only [Plan.old, List.append_eq_nil_iff, need_nil, ht, Bool.or_false, Bool.and_eq_true, List.all_eq_true, Bool.not_eq_true'] at o
  refine ⟨fun j hj => o.1.1.2 j hj, o.1.1.1, ?_⟩
  have o := o.1.2
  split at o
  · simp [need] at o
  · next j hj =>
    split at o
    · simp at o
    · next q hq =>
      simp only [List.append_eq_nil_iff, need_nil, Bool.and_eq_true, beq_iff_eq, Bool.not_eq_true', Bool.false_or] at o
      exact ⟨j, q, hj, hq, o.1.1.1.1.1.2, o.1.1.1.1.2.1, o.1.1.1.1.2.2⟩

/-- **What does not have to wait cannot notice.** Whatever it can reach in the old version is there in the new one, the same, and can be reached in the same way. -/
theorem unaffected (h : c.holds a b = true) {i v : Nat} (r : Reach a i v) :
    ∀ {p}, a.at? i = some p → c.ta i = false →
      ∃ j w x y, c.goes i = some j ∧ c.goes v = some w ∧ Reach b j w ∧ a.at? v = some x ∧ b.at? w = some y ∧ x.alike c y = true ∧ c.ta v = false := by
  induction r with
  | here i =>
    intro p hp ht
    obtain ⟨_, _, j, q, hj, hq, _, al, _⟩ := same_step h hp ht
    exact ⟨j, j, p, q, hj, hj, .here j, hp, hq, al, ht⟩
  | @there i k v p' hp' hk _ ih =>
    intro p hp ht
    rw [hp'] at hp; simp only [Option.some.injEq] at hp; subst hp
    obtain ⟨hu, _, j, q, hj, hq, _, al, _⟩ := same_step h hp' ht
    obtain ⟨pk, hpk⟩ : ∃ pk, a.at? k = some pk := ⟨_, Array.getElem?_eq_getElem ((Map.tidy_part (holds_tidy h).1 hp').1 k hk)⟩
    obtain ⟨jk, w, x, y, hjk, hw, rb, hx, hy, e, tv⟩ := ih hpk (hu k hk)
    refine ⟨j, w, x, y, hj, hw, .there hq ?_ rb, hx, hy, e, tv⟩
    simp only [Part.alike, Bool.and_eq_true, beq_iff_eq] at al
    have : some jk ∈ q.uses.map some := by rw [← al.2, ← hjk]; exact List.mem_map.mpr ⟨k, hk, rfl⟩
    simpa using this

/-- And the other way round: it finds nothing in the new version that the old one does not have. -/
theorem unaffected' (h : c.holds a b = true) {j w : Nat} (r : Reach b j w) :
    ∀ {i p}, a.at? i = some p → c.ta i = false → c.goes i = some j → ∃ v, c.goes v = some w ∧ c.ta v = false ∧ Reach a i v := by
  induction r with
  | here j => intro i p _ ht hj; exact ⟨i, hj, ht, .here i⟩
  | @there j k w q hq hk _ ih =>
    intro i p hp ht hj
    obtain ⟨hu, _, j', q', hj', hq', _, al, _⟩ := same_step h hp ht
    rw [hj] at hj'; simp only [Option.some.injEq] at hj'; subst hj'
    rw [hq] at hq'; simp only [Option.some.injEq] at hq'; subst hq'
    simp only [Part.alike, Bool.and_eq_true, beq_iff_eq] at al
    have : some k ∈ p.uses.map c.goes := by rw [al.2]; exact List.mem_map.mpr ⟨k, hk, rfl⟩
    obtain ⟨g, hg, e⟩ := List.mem_map.mp this
    obtain ⟨pg, hpg⟩ : ∃ pg, a.at? g = some pg := ⟨_, Array.getElem?_eq_getElem ((Map.tidy_part (holds_tidy h).1 hp).1 g hg)⟩
    obtain ⟨v, hv, tv, rv⟩ := ih hpg (hu g hg) e
    exact ⟨v, hv, tv, .there hp hg rv⟩

theorem absent_iff {m : Map} {n : Name} (h : absent m n = true) {i : Nat} {p : Part} (hp : m.at? i = some p) : p.name ≠ n := by
  have := below_iff.mp h i (at_lt hp); rw [hp] at this; simpa using this

/-- **What is there stays right.** A cell that both versions have keeps its form and begins with the same value. Each way in which it is filled is also the new version's own, and the new version has no other, except from places that the old one did not have. A cell is matched whenever its name is in both. -/
theorem kept (h : c.holds a b = true) {i j : Nat} {p q : Part} (hp : a.at? i = some p) (hq : b.at? j = some q) (hn : p.name = q.name) (hc : p.kind = .cell) :
    c.goes i = some j ∧ q.kind = .cell ∧ p.digest = q.digest ∧ (∀ s ∈ p.sources, s ∈ q.sources) ∧ q.first = p.first ∧
      ∀ w ∈ q.writes, w.2 ∈ p.sources ∨ c.came w.1 = none := by
  have o := holds_old h hp
  simp only [Plan.old, List.append_eq_nil_iff] at o
  have o := o.1.2
  split at o
  · simp only [List.append_eq_nil_iff, need_nil] at o
    exact absurd hn.symm (absent_iff o.1.1.1.2 hq)
  · next j' hj' =>
    split at o
    · simp at o
    · next q' hq' =>
      simp only [hc, beq_self_eq_true, if_true, List.append_eq_nil_iff, need_nil, Bool.and_eq_true, beq_iff_eq, List.all_eq_true, List.contains_iff_mem, Bool.or_eq_true, Option.isNone_iff_eq_none] at o
      have e : j' = j := Map.once (holds_tidy h).2 hq' hq (by rw [← o.1.1.1.1.1.1.1.1, hn])
      subst e; rw [hq] at hq'; simp only [Option.some.injEq] at hq'; subst hq'
      exact ⟨hj', o.1.1.1.1.1.1.1.2.symm, o.1.2.1, o.1.2.2.1.1, o.1.2.2.1.2, o.1.2.2.2⟩

theorem fresh_back (h : c.holds a b = true) {i u : Nat} (r : Reach b i u) : c.fr u = true → c.fr i = true := by
  induction r with
  | here => exact id
  | there hp hj _ ih =>
    intro hu
    have n := holds_new h hp
    simp only [Plan.new, List.append_eq_nil_iff, need_nil, List.all_eq_true] at n
    have := n.2 _ hj
    rw [ih hu] at this; simpa using this

/-- What can fill a cell of the new version: what is listed, and everything that may do more than is listed. -/
def Fills (b : Map) (q : Part) (u : Nat) : Prop := (∃ w ∈ q.writes, w.1 = u) ∨ ∃ x, b.at? u = some x ∧ (x.unknown = true ∨ x.hidden = true ∧ x.kind ≠ .contract)

/-- **Nothing was missed.** A cell that only the new version has begins with a constant, and whatever could have filled it can only be begun from places that the old version did not have. -/
theorem missed_nothing (h : c.holds a b = true) {j : Nat} {q : Part} (hq : b.at? j = some q) (hc : q.kind = .cell)
    (hnew : ∀ i p, a.at? i = some p → p.name ≠ q.name) :
    q.first.isSome ∧ ∀ u, Fills b q u → ∀ r x, Reach b r u → b.at? r = some x → (x.root = true ∨ x.kind = .start) →
      ∀ i p, a.at? i = some p → p.name ≠ x.name := by
  have n := holds_new h hq
  simp only [Plan.new, List.append_eq_nil_iff] at n
  have n := n.1.2
  split at n
  · next hcame =>
    simp only [hc, beq_self_eq_true, if_true, List.append_eq_nil_iff, need_nil, Bool.and_eq_true, List.all_eq_true] at n
    have hcells : c.newCells b = true := by
      simp only [Plan.newCells, Bool.not_eq_true']
      cases e : below b.parts.size _ with
      | false => rfl
      | true => have := below_iff.mp e j (at_lt hq); rw [hq] at this; simp [hc, hcame] at this
    refine ⟨n.2.1, fun u hu r x hr hx root i p hp => ?_⟩
    have fu : c.fr u = true := by
      rcases hu with ⟨w, hw, rfl⟩ | ⟨y, hy, k⟩
      · exact n.2.2 w hw
      · have h' := h
        simp only [Plan.holds, Plan.reasons, List.isEmpty_iff, List.append_eq_nil_iff, hcells, if_true, List.flatMap_eq_nil_iff, List.mem_range] at h'
        have := h'.1.2 u (at_lt hy); rw [hy] at this; simp only [need_nil] at this
        rcases k with k | ⟨k, k'⟩
        · simpa [k] using this
        · simpa [k, k'] using this
    have hf := fresh_back h hr fu
    have m := holds_new h hx
    simp only [Plan.new, List.append_eq_nil_iff] at m
    have m := m.1.2
    split at m
    · simp only [List.append_eq_nil_iff, need_nil] at m
      exact absent_iff m.1.1.2 hp
    · simp only [List.append_eq_nil_iff, need_nil, hf, Bool.not_true, Bool.false_or, Bool.and_eq_true, Bool.not_eq_true', bne_iff_ne] at m
      rcases root with e | e
      · rw [m.2.1] at e; simp at e
      · exact absurd e m.2.2
  · next i hi =>
    simp only [List.append_eq_nil_iff, need_nil, Bool.and_eq_true, beq_iff_eq, Option.isSome_iff_exists] at n
    -- It is matched with a part of the old version, which then has its name.
    obtain ⟨⟨⟨hg, p, hp⟩, _⟩, _⟩ := n
    have o := holds_old h hp
    simp only [Plan.old, List.append_eq_nil_iff, hg, hq, need_nil, Bool.and_eq_true, beq_iff_eq] at o
    exact absurd o.1.2.1.1.1.1.1.1.1.1 (hnew i p hp)

/-- **Nothing becomes unknown.** Where the new version may do more than is listed, the old one could already, or nothing that the old version has can begin it. -/
theorem nothing_wild (h : c.holds a b = true) {j : Nat} {q : Part} (hq : b.at? j = some q) (hw : q.wild = true) : c.wasWild a j q = true ∨ c.fr j = true := by
  simp only [Plan.holds, Plan.reasons, List.isEmpty_iff, List.append_eq_nil_iff, List.flatMap_eq_nil_iff, List.mem_range] at h
  have := h.2 j (at_lt hq); rw [hq] at this; simpa [need_nil, hw] using this

/-- **Nobody is left with code that is gone.** Whatever something outside can begin in the old version is still there in the new one. -/
theorem still_there (h : c.holds a b = true) {i : Nat} {p : Part} (hp : a.at? i = some p) (hr : p.root = true) :
    ∃ j q, c.goes i = some j ∧ b.at? j = some q ∧ q.name = p.name := by
  have o := holds_old h hp
  simp only [Plan.old, List.append_eq_nil_iff] at o
  have o := o.1.2
  split at o
  · simp [need, hr] at o
  · next j hj =>
    split at o
    · simp at o
    · next q hq =>
      simp only [List.append_eq_nil_iff, need_nil, Bool.and_eq_true, beq_iff_eq] at o
      exact ⟨j, q, hj, hq, o.1.1.1.1.1.1.1.1.symm⟩

end
end Midair
