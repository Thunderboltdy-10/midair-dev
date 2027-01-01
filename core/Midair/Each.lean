import Midair.System
/-!
# What one process does leaves everything as it should be

First, that nobody is ever forgotten: whoever gave something to another process knows of it for as long as it is going on there or on its way (`Fair`, `Went`).
Then the facts that always hold (`Inv`). Then that they still hold after anything that one process can do: work (`inv_calm`), an order that it hears, however
late (`inv_hear`), and something that its host has done (`inv_did`).
-/
namespace Midair

/-! ## Work and what is on its way -/

def Wire.ties (p q i : Nat) : Wire → Bool
  | .ticket to t => decide (to = p ∧ t.parent = (q, i))
  | .over b to j => decide (b = p ∧ to = q ∧ j = i)

/-- How much there is of what job `i` of process `q` gave to process `p`: here it is not finished, or the word that it is has not arrived. -/
def kids (js : List Job) (q i : Nat) : Nat := js.countP fun j => decide (j.parent = some (q, i))
def ties (w : List Wire) (p q i : Nat) : Nat := w.countP (·.ties p q i)
/-- How much job `i` still waits for from process `p`. -/
def outs : List Job → Nat → Nat → Nat
  | [], _, _ => 0
  | j :: l, i, p => (if j.id = i then j.out.count p else 0) + outs l i p

theorem outs_append (a b : List Job) (i p : Nat) : outs (a ++ b) i p = outs a i p + outs b i p := by
  induction a with
  | nil => simp [outs]
  | cons x l ih => simp [outs, ih]; omega

theorem outs_zero {l : List Job} {i : Nat} (h : ∀ j ∈ l, j.id ≠ i) (p : Nat) : outs l i p = 0 := by
  induction l with
  | nil => rfl
  | cons x l ih => simp [outs, h x (by simp), ih (fun j hj => h j (by simp [hj]))]

theorem outs_pos {l : List Job} {i p : Nat} (h : 0 < outs l i p) : ∃ j ∈ l, j.id = i := by
  apply Classical.byContradiction
  intro n
  have := outs_zero (l := l) (i := i) (fun j hj e => n ⟨j, hj, e⟩) p
  omega

/-- One process has other work than before, and other things are on their way: nobody is owed more than is waited for. -/
def Fair (live : Nat → Prop) (p : Nat) (js js' : List Job) (w w' : List Wire) : Prop :=
  ∀ r q i, live r → live q →
    (if r = p then kids js' q i else 0) + ties w' r q i + (if q = p then outs js i r else 0) ≤
    (if r = p then kids js q i else 0) + ties w r q i + (if q = p then outs js' i r else 0)

theorem Fair.trans {live p a b c w x y} (h : Fair live p a b w x) (k : Fair live p b c x y) : Fair live p a c w y := by
  intro r q i hr hq
  have := h r q i hr hq
  have := k r q i hr hq
  omega

theorem Fair.refl {live p a w} : Fair live p a a w w := fun _ _ _ _ _ => Nat.le_refl _

/-- Where a piece of work in the list is, when every number is there once. -/
theorem split_job {l : List Job} {i : Nat} {j : Job} (nd : (l.map (·.id)).Nodup) (h : l.find? (·.id == i) = some j) :
    ∃ a b, l = a ++ j :: b ∧ j.id = i ∧ (∀ k ∈ a, k.id ≠ i) ∧ ∀ k ∈ b, k.id ≠ i := by
  induction l with
  | nil => simp at h
  | cons x l ih =>
    simp only [List.map_cons, List.nodup_cons, List.mem_map, not_exists, not_and] at nd
    by_cases e : x.id = i
    · simp [e] at h
      subst h
      exact ⟨[], l, rfl, e, by simp, fun k hk c => nd.1 k hk (by rw [c, e])⟩
    · simp [e] at h
      obtain ⟨a, b, hl, hi, ha, hb⟩ := ih nd.2 h
      exact ⟨x :: a, b, by simp [hl], hi, by simpa [e] using ha, hb⟩

theorem same_id {l : List Job} (nd : (l.map (·.id)).Nodup) {a b : Job} (ha : a ∈ l) (hb : b ∈ l) (e : a.id = b.id) : a = b := by
  induction l with
  | nil => simp at ha
  | cons x l ih =>
    simp only [List.map_cons, List.nodup_cons, List.mem_map, not_exists, not_and] at nd
    rcases List.mem_cons.1 ha with h | h <;> rcases List.mem_cons.1 hb with k | k
    · rw [h, k]
    · subst h; exact absurd e.symm (nd.1 b k)
    · subst k; exact absurd e (nd.1 a h)
    · exact ih nd.2 h k

theorem map_same {l : List Job} {j' : Job} (h : ∀ k ∈ l, k.id ≠ j'.id) : (l.map fun k => if k.id == j'.id then j' else k) = l := by
  induction l with
  | nil => rfl
  | cons x l ih =>
    have := h x (by simp)
    have := ih fun k hk => h k (by simp [hk])
    simp_all

theorem filter_same {l : List Job} {i : Nat} (h : ∀ k ∈ l, k.id ≠ i) : l.filter (·.id != i) = l := by
  simpa [List.filter_eq_self] using h

/-- The messages that say that the finished ones of these are over. -/
def ends (p : Nat) (js : List Job) : List Wire := js.filterMap fun j => j.parent.map fun x => .over p x.1 x.2

theorem settle_jobs (m : Member) : m.settle.1.jobs = m.jobs ∧ m.settle.1.next = m.next := by
  unfold Member.settle; split <;> simp
theorem settle_me (m : Member) : m.settle.1.me = m.me := by
  unfold Member.settle; split <;> simp
theorem put_me (m : Member) (j : Job) : (m.put j).1.me = m.me := by
  unfold Member.put; split <;> simp [settle_me]
theorem settle_sent (m : Member) (p to : Nat) : sent p to m.settle.2 = [] := by
  unfold Member.settle; split <;> simp [sent]
theorem sent_append (p to : Nat) (a b : List Act) : sent p to (a ++ b) = sent p to a ++ sent p to b := by
  induction a with
  | nil => rfl
  | cons x l ih => cases x <;> simp [sent, ih]
theorem sent_overs (p to : Nat) (j : Job) : sent p to j.overs = ends p [j] := by
  unfold Job.overs ends; cases h : j.parent <;> simp [sent, h]
theorem sent_all_overs (p to : Nat) (js : List Job) : sent p to (js.flatMap Job.overs) = ends p js := by
  induction js with
  | nil => rfl
  | cons x l ih => rw [List.flatMap_cons, sent_append, ih, sent_overs]; simp [ends, List.filterMap_cons]; cases x.parent <;> simp

theorem ties_append (a b : List Wire) (p q i : Nat) : ties (a ++ b) p q i = ties a p q i + ties b p q i := by simp [ties]
theorem ties_erase {x : Wire} {w : List Wire} (o : x ∈ w) (p q i : Nat) : ties (w.erase x) p q i + (if x.ties p q i then 1 else 0) = ties w p q i := by
  have := (List.perm_cons_erase o).countP_eq (fun x => x.ties p q i)
  simp only [List.countP_cons] at this
  simp only [ties]; omega
theorem ties_ends (p : Nat) (js : List Job) (r q i : Nat) : ties (ends p js) r q i = if r = p then kids js q i else 0 := by
  induction js with
  | nil => simp [ties, ends, kids]
  | cons x l ih =>
    have : ends p (x :: l) = ends p [x] ++ ends p l := by simp [ends, List.filterMap_cons]; cases x.parent <;> simp
    rw [this, ties_append, ih]
    have : kids (x :: l) q i = kids [x] q i + kids l q i := by simp [kids, List.countP_cons]; omega
    rw [this]
    cases h : x.parent with
    | none => simp [ends, kids, ties, h]
    | some y =>
      obtain ⟨y1, y2⟩ := y
      simp only [ends, kids, ties, h, List.filterMap_cons, Option.map, List.filterMap_nil, List.countP_cons, List.countP_nil, Wire.ties]
      grind

/-- What is finished is forgotten, and whoever waits for it hears of it. -/
theorem fair_done {live p w} (js : List Job) : Fair live p js (js.filter (!·.done)) w (ends p (js.filter (·.done)) ++ w) := by
  intro r q i _ _
  rw [ties_append, ties_ends]
  have a : kids (js.filter (!·.done)) q i + kids (js.filter (·.done)) q i = kids js q i := by
    induction js with
    | nil => rfl
    | cons x l ih => cases h : x.done <;> simp [kids, List.countP_cons, h] at ih ⊢ <;> omega
  have b : outs (js.filter (!·.done)) i r = outs js i r := by
    clear a
    induction js with
    | nil => rfl
    | cons x l ih =>
      cases h : x.done
      · simp [outs, h, ih]
      · have : x.out = [] := by simp [Job.done] at h; exact h.2
        simp [outs, h, ih, this]
  rw [b]
  split <;> omega

/-- Changing one job, which keeps its place, and then forgetting it if it is finished. -/
theorem put_jobs {m : Member} {a b : List Job} {j j' : Job} (h : m.jobs = a ++ j :: b) (e : j'.id = j.id) (ha : ∀ k ∈ a, k.id ≠ j.id) (hb : ∀ k ∈ b, k.id ≠ j.id)
    (p to : Nat) : ((m.put j').1.jobs = if j'.done then a ++ b else a ++ j' :: b) ∧ (m.put j').1.next = m.next ∧ sent p to (m.put j').2 = if j'.done then ends p [j'] else [] := by
  have fa := filter_same ha
  have fb := filter_same hb
  have ma := map_same (l := a) (j' := j') (by rwa [e])
  have mb := map_same (l := b) (j' := j') (by rwa [e])
  unfold Member.put
  by_cases d : j'.done
  · simp [d, settle_jobs, settle_sent, sent_append, sent_overs, h, e, fa, fb]
  · simp only [e, beq_iff_eq] at ma mb
    simp [d, sent, h, e, ma, mb]

/-- It is the same piece of work, somewhat later. Only what came from a process in `K` may have lost whoever waited for it. -/
structure Same (K : Nat → Prop) (j j' : Job) : Prop where
  id : j'.id = j.id
  name : j'.name = j.name
  home : j'.home = j.home
  depth : j'.depth = j.depth
  parent : j'.parent = j.parent
  loose : j'.loose = j.loose ∨ j'.loose = true ∧ ∃ x, j.parent = some x ∧ K x.1

/-- It has just begun here: it came in from outside, or with a ticket. -/
def Fresh (p : Nat) (m m' : Member) (w : List Wire) (j : Job) : Prop :=
  j.id = m.next ∧ m'.next = m.next + 1 ∧
  ((j.parent = none ∧ j.home = (p, m.next) ∧ (m'.gate.closed = false ∨ j.name ∉ m'.waits)) ∨
   ∃ t, .ticket p t ∈ w ∧ j.parent = some t.parent ∧ j.name = t.name ∧ j.home = t.home ∧ j.depth = t.depth + 1 ∧
    (j.loose = true → m'.gate.closed = false ∨ j.name ∉ m'.waits))

/-- All that has to be known about what became of the work in one process. -/
structure Went (live K : Nat → Prop) (p to : Nat) (m m' : Member) (w w' : List Wire) : Prop where
  fair : Fair live p m.jobs m'.jobs w w'
  once : (m'.jobs.map (·.id)).Nodup
  old : ∀ j ∈ m'.jobs, j.id < m'.next
  next : m.next ≤ m'.next
  from_ : ∀ j' ∈ m'.jobs, (∃ j ∈ m.jobs, Same K j j') ∨ Fresh p m m' w j'
  tickets : ∀ q t, .ticket q t ∈ w' → .ticket q t ∈ w ∨ q = to ∧ ∃ j ∈ m.jobs, t = { parent := (p, j.id), name := j.name, home := j.home, depth := j.depth }
  overs : ∀ b q i, .over b q i ∈ w' → .over b q i ∈ w ∨ b = p ∧ ∃ j ∈ m.jobs, j.parent = some (q, i)

theorem Same.rfl {K j} : Same K j j := ⟨Eq.refl _, Eq.refl _, Eq.refl _, Eq.refl _, Eq.refl _, .inl (Eq.refl _)⟩

/-- Nothing about the work changed. -/
theorem went_same {live K p to} {m m' : Member} {w : List Wire} (nd : (m.jobs.map (·.id)).Nodup) (lt : ∀ j ∈ m.jobs, j.id < m.next)
    (h : m'.jobs = m.jobs) (n : m'.next = m.next) : Went live K p to m m' w w where
  fair := by rw [h]; exact .refl
  once := by rwa [h]
  old := by rwa [h, n]
  next := by omega
  from_ := fun j hj => .inl ⟨j, by rwa [← h], .rfl⟩
  tickets := fun _ _ h => .inl h
  overs := fun _ _ _ h => .inl h

theorem mem_ends {p : Nat} {js : List Job} {x : Wire} (h : x ∈ ends p js) : ∃ j ∈ js, ∃ y, j.parent = some y ∧ x = .over p y.1 y.2 := by
  simp only [ends, List.mem_filterMap, Option.map_eq_some_iff] at h
  obtain ⟨j, hj, y, hy, e⟩ := h
  exact ⟨j, hj, y, hy, e.symm⟩

/-- One piece of work changed what it waits for. `w` is what was on its way before, `w1` what is now, apart from what follows when it is finished. -/
theorem went_put {live K p to} {m : Member} {j j' : Job} {w w1 : List Wire} (nd : (m.jobs.map (·.id)).Nodup) (lt : ∀ j ∈ m.jobs, j.id < m.next)
    (h : m.job? j.id = some j) (s : Same (fun _ => False) j j')
    (fair : ∀ r q i, live r → live q → ties w1 r q i + (if q = p ∧ j.id = i then j.out.count r else 0) ≤ ties w r q i + (if q = p ∧ j.id = i then j'.out.count r else 0))
    (tk : ∀ q t, .ticket q t ∈ w1 → .ticket q t ∈ w ∨ q = to ∧ ∃ j ∈ m.jobs, t = { parent := (p, j.id), name := j.name, home := j.home, depth := j.depth })
    (ov : ∀ b q i, .over b q i ∈ w1 → .over b q i ∈ w) :
    Went live K p to m (m.put j').1 w (sent p to (m.put j').2 ++ w1) := by
  obtain ⟨a, b, hl, _, ha, hb⟩ := split_job nd h
  obtain ⟨e1, e2, e3⟩ := put_jobs hl s.id ha hb p to
  have fair1 : Fair live p m.jobs (a ++ j' :: b) w w1 := by
    intro r q i hr hq
    have := fair r q i hr hq
    have k : kids (a ++ j' :: b) q i = kids m.jobs q i := by simp [hl, kids, List.countP_cons, s.parent]
    rw [k, hl]
    simp only [outs_append, outs, s.id]
    grind
  have mem : ∀ x ∈ (m.put j').1.jobs, x = j' ∨ x ∈ m.jobs := by
    rw [e1, hl]; intro x; split <;> simp <;> grind
  have jm : j ∈ m.jobs := by rw [hl]; simp
  refine ⟨?_, ?_, ?_, by omega, ?_, ?_, ?_⟩
  · rw [e1, e3]
    split
    · rename_i d
      refine fair1.trans ?_
      intro r q i hr hq
      rw [ties_append, ties_ends]
      have o : j'.out = [] := by simp [Job.done] at d; exact d.2
      simp only [outs_append, outs, kids, List.countP_append, List.countP_cons, o, List.count_nil, List.countP_nil]
      grind
    · simpa using fair1
  · rw [e1]
    rw [hl] at nd
    simp only [List.map_append, List.map_cons, List.nodup_append, List.nodup_cons] at nd
    split <;> simp only [List.map_append, List.map_cons, List.nodup_append, List.nodup_cons, s.id] <;> grind
  · intro x hx
    rw [e2]
    rcases mem x hx with rfl | hx
    · rw [s.id]; exact lt j jm
    · exact lt x hx
  · intro x hx
    rcases mem x hx with rfl | hx
    · exact .inl ⟨j, jm, s.id, s.name, s.home, s.depth, s.parent, by rcases s.loose with h | ⟨_, _, _, h⟩; exact .inl h; exact h.elim⟩
    · exact .inl ⟨x, hx, .rfl⟩
  · intro q t ht
    rw [e3] at ht
    rcases List.mem_append.1 ht with ht | ht
    · split at ht
      · obtain ⟨_, _, _, _, e⟩ := mem_ends ht; cases e
      · simp at ht
    · exact tk q t ht
  · intro x q i hx
    rw [e3] at hx
    rcases List.mem_append.1 hx with hx | hx
    · split at hx
      · obtain ⟨k, hk, y, hy, e⟩ := mem_ends hx
        simp at hk; subst hk
        cases e
        exact .inr ⟨rfl, j, jm, by rw [← s.parent, hy]⟩
      · simp at hx
    · exact .inl (ov x q i hx)

theorem went_none {live K p to} {m : Member} {w : List Wire} {l : List Act} (nd : (m.jobs.map (·.id)).Nodup) (lt : ∀ j ∈ m.jobs, j.id < m.next)
    (h : sent p to l = []) : Went live K p to m m w (sent p to l ++ w) := by
  rw [h]; exact went_same nd lt rfl rfl

theorem job_id {m : Member} {i : Nat} {j : Job} (h : m.job? i = some j) : j.id = i := by
  have := List.find?_some h; simpa using this

section
variable {live K : Nat → Prop} {p : Nat} (to : Nat) {m : Member} {w : List Wire} (nd : (m.jobs.map (·.id)).Nodup) (lt : ∀ j ∈ m.jobs, j.id < m.next)
include nd lt

theorem went_more (i : Nat) : Went live K p to m (m.more i).1 w (sent p to (m.more i).2 ++ w) := by
  unfold Member.more
  split
  · rename_i j h
    split
    · exact went_put (j := j) nd lt (job_id h ▸ h) ⟨rfl, rfl, rfl, rfl, rfl, .inl rfl⟩ (fun _ _ _ _ _ => Nat.le_refl _) (fun _ _ h => .inl h) (fun _ _ _ h => h)
    · exact went_none nd lt rfl
  · exact went_none nd lt rfl

theorem went_less (i : Nat) : Went live K p to m (m.less i).1 w (sent p to (m.less i).2 ++ w) := by
  unfold Member.less
  split
  · rename_i j h
    split
    · exact went_put (j := j) nd lt (job_id h ▸ h) ⟨rfl, rfl, rfl, rfl, rfl, .inl rfl⟩ (fun _ _ _ _ _ => Nat.le_refl _) (fun _ _ h => .inl h) (fun _ _ _ h => h)
    · exact went_none nd lt rfl
  · exact went_none nd lt rfl

theorem went_hand (me : m.me = p) (i : Nat) : Went live K p to m (m.hand i to).1 w (sent p to (m.hand i to).2 ++ w) := by
  unfold Member.hand
  split
  · rename_i j h
    have e := job_id h
    split
    · have jm : j ∈ m.jobs := List.mem_of_find?_eq_some h
      have g := went_put (live := live) (K := K) (p := p) (to := to) (w := w) (j := j) (j' := { j with out := to :: j.out })
        (w1 := .ticket to { parent := (p, i), name := j.name, home := j.home, depth := j.depth } :: w) nd lt (e ▸ h) ⟨rfl, rfl, rfl, rfl, rfl, .inl rfl⟩
        (by intro r q k _ _; simp only [ties, List.countP_cons, Wire.ties, List.count_cons, e, Prod.mk.injEq, decide_eq_true_eq, beq_iff_eq]; grind)
        (by intro q t ht; rcases List.mem_cons.1 ht with ht | ht
            · cases ht; exact .inr ⟨rfl, j, jm, by rw [e]⟩
            · exact .inl ht)
        (by intro b q k hk; simpa using hk)
      refine { g with fair := ?_, tickets := ?_, overs := ?_ }
      · refine g.fair.trans ?_
        intro r q k _ _
        simp only [sent, put_me, me, ties, List.countP_cons, List.cons_append, List.countP_append]
        omega
      · intro q t ht; exact g.tickets q t (by simp [sent, put_me, me] at ht ⊢; grind)
      · intro b q k ht; exact g.overs b q k (by simp [sent, put_me, me] at ht ⊢; grind)
    · exact went_none nd lt rfl
  · exact went_none nd lt rfl

theorem went_over {i q : Nat} (o : .over q p i ∈ w) : Went live K p to m (m.over i q).1 w (sent p to (m.over i q).2 ++ w.erase (.over q p i)) := by
  have cnt := ties_erase o
  have sub : ∀ x, x ∈ w.erase (.over q p i) → x ∈ w := fun x => List.mem_of_mem_erase
  have less : ∀ (l : List Act), sent p to l = [] → Went live K p to m m w (sent p to l ++ w.erase (.over q p i)) := by
    intro l h
    rw [h]
    refine { went_same (live := live) (K := K) (p := p) (to := to) (w := w) nd lt rfl rfl with fair := ?_, tickets := ?_, overs := ?_ }
    · intro r k s _ _
      have := cnt r k s
      simp only [List.nil_append]; omega
    · exact fun a t h => .inl (sub _ h)
    · exact fun _ _ _ h => .inl (sub _ h)
  unfold Member.over
  split
  · rename_i j h
    have e := job_id h
    split
    · rename_i hq
      refine went_put (j := j) nd lt (e ▸ h) ⟨rfl, rfl, rfl, rfl, rfl, .inl rfl⟩ ?_ (fun _ _ h => .inl (sub _ h)) (fun _ _ _ h => sub _ h)
      intro r k s _ _
      have := cnt r k s
      have c := List.count_erase (a := r) (b := q) (l := j.out)
      have : 0 < j.out.count q := List.count_pos_iff.2 hq
      simp only [Wire.ties] at *
      grind
    · exact less _ rfl
  · exact less _ rfl

/-- Something begins that had not been there. `w1` is what is on its way after it was taken. -/
theorem went_start {m1 m' : Member} {w1 : List Wire} {n : Name} {t : Option Ticket} {l : Bool} (j1 : m1.jobs = m.jobs) (n1 : m1.next = m.next) (me : m1.me = p)
    (h : m' = (m1.start n t l).1)
    (tk : match t with
      | none => w1 = w ∧ (m'.gate.closed = false ∨ n ∉ m'.waits)
      | some t => n = t.name ∧ .ticket p t ∈ w ∧ w1 = w.erase (.ticket p t) ∧ (l = true → m'.gate.closed = false ∨ n ∉ m'.waits)) :
    Went live K p to m m' w w1 := by
  have sub : ∀ x, x ∈ w1 → x ∈ w := by
    cases t <;> grind [List.mem_of_mem_erase]
  have new : ∀ j ∈ m'.jobs, j ∈ m.jobs ∨ Fresh p m m' w j := by
    subst h
    cases t <;> simp only [Member.start, List.mem_cons, j1, n1] at tk ⊢
    · rintro j (rfl | h)
      · exact .inr ⟨rfl, by simp, .inl ⟨rfl, by simp [me], by simpa using tk.2⟩⟩
      · exact .inl h
    · rintro j (rfl | h)
      · exact .inr ⟨rfl, by simp, .inr ⟨_, tk.2.1, rfl, tk.1, rfl, rfl, by simpa using tk.2.2.2⟩⟩
      · exact .inl h
  have nx : m'.next = m.next + 1 := by subst h; cases t <;> simp [Member.start, n1]
  refine ⟨?_, ?_, ?_, by omega, ?_, fun _ _ h => .inl (sub _ h), fun _ _ _ h => .inl (sub _ h)⟩
  · intro r q k _ _
    cases t with
    | none => subst h; simp only [Member.start, kids, outs, j1, tk.1, List.countP_cons, List.count_nil]; grind
    | some t =>
      have := ties_erase tk.2.1 r q k
      simp only [Wire.ties, decide_eq_true_eq] at this
      subst h
      simp only [Member.start, kids, outs, j1, List.countP_cons, List.count_nil, tk.2.2.1, Option.some.injEq, decide_eq_true_eq]
      grind
  · subst h
    cases t <;> simp only [Member.start, List.map_cons, List.nodup_cons, j1, n1] <;>
      exact ⟨by simp only [List.mem_map, not_exists, not_and]; intro j hj e; have := lt j hj; omega, nd⟩
  · intro j hj
    rw [nx]
    rcases new j hj with h | h
    · have := lt j h; omega
    · rw [h.1]; omega
  · intro j hj
    rcases new j hj with h | h
    · exact .inl ⟨j, h, .rfl⟩
    · exact .inr h

theorem went_begin (me : m.me = p) (n : Name) : Went live K p to m (m.begin n).1 w (sent p to (m.begin n).2 ++ w) := by
  unfold Member.begin Member.enter
  split
  · split
    · exact went_start (m1 := m.reset) (l := false) (t := none) to nd lt rfl rfl me rfl ⟨rfl, .inl rfl⟩
    · exact went_none nd lt rfl
  · rename_i h
    exact went_start (m1 := m) (l := false) (t := none) to nd lt rfl rfl me rfl ⟨rfl, by simpa [Member.start, Decidable.or_iff_not_imp_left] using h⟩

theorem went_take (me : m.me = p) {t : Ticket} (o : .ticket p t ∈ w) (now : (m.take t).2 ≠ [.wait]) :
    Went live K p to m (m.take t).1 w (sent p to (m.take t).2 ++ w.erase (.ticket p t)) := by
  unfold Member.take Member.enter at *
  split
  · exact went_start (m1 := m) (t := some t) to nd lt rfl rfl me rfl ⟨rfl, o, rfl, by simp⟩
  · rename_i h1
    rw [if_neg h1] at now
    split
    · rename_i h2
      rw [if_pos h2] at now
      split
      · exact went_start (m1 := m.reset) (t := some t) to nd lt rfl rfl me rfl ⟨rfl, o, rfl, fun _ => .inl rfl⟩
      · rename_i h3; rw [if_neg h3] at now; exact absurd rfl now
    · rename_i h
      exact went_start (m1 := m) (t := some t) to nd lt rfl rfl me rfl ⟨rfl, o, rfl, by simpa [Member.start, Decidable.or_iff_not_imp_left] using h⟩

theorem went_gone {k : Nat} (dead : ¬live k) : Went live (· = k) p to m (m.gone k).1 w (sent p to (m.gone k).2 ++ w) := by
  let f : Job → Job := fun j => { j with loose := j.loose || (match j.parent with | some p => p.1 == k | none => false), out := j.out.filter (· != k) }
  have e1 : (m.gone k).1.jobs = (m.jobs.map f).filter (!·.done) := by
    simp [Member.gone, settle_jobs, Member.loosen, f, Function.comp_def]
    rfl
  have e2 : (m.gone k).1.next = m.next := by simp [Member.gone, settle_jobs, Member.loosen]
  have e3 : sent p to (m.gone k).2 = ends p ((m.jobs.map f).filter (·.done)) := by
    have : ∀ (b : Prop) [Decidable b] (a : Nat), sent p to (if b then [.tell a .staged] else []) = [] := by intro b _ a; split <;> rfl
    simp [Member.gone, sent_append, settle_sent, sent_all_overs, Member.loosen, f, Function.comp_def, this]
    rfl
  have mem : ∀ j' ∈ m.jobs.map f, ∃ j ∈ m.jobs, Same (· = k) j j' := by
    intro j' h
    obtain ⟨j, hj, rfl⟩ := List.mem_map.1 h
    refine ⟨j, hj, rfl, rfl, rfl, rfl, rfl, ?_⟩
    cases h : j.loose <;> cases h' : j.parent <;> simp [f, h, h']
    grind
  refine ⟨?_, ?_, ?_, by omega, ?_, ?_, ?_⟩
  · rw [e1, e3]
    refine Fair.trans (b := m.jobs.map f) (x := w) ?_ (fair_done _)
    intro r q i hr _
    have a : kids (m.jobs.map f) q i = kids m.jobs q i := by simp [kids, List.countP_map, Function.comp_def, f]
    have b : outs (m.jobs.map f) i r = outs m.jobs i r := by
      have rk : r ≠ k := fun e => dead (e ▸ hr)
      clear a e1 e3 mem nd lt
      induction m.jobs with
      | nil => rfl
      | cons x l ih => simp [outs, ih, f, List.count_filter, rk]
    rw [a, b]
    exact Nat.le_refl _
  · rw [e1]
    have : ((m.jobs.map f).map (·.id)) = m.jobs.map (·.id) := by simp [Function.comp_def, f]
    exact (this ▸ nd).sublist (List.filter_sublist.map _)
  · rw [e1, e2]
    intro j hj
    obtain ⟨i, hi, s⟩ := mem j (List.mem_filter.1 hj).1
    rw [s.id]; exact lt i hi
  · rw [e1]
    intro j hj
    exact .inl (mem j (List.mem_filter.1 hj).1)
  · intro q t h
    rw [e3] at h
    rcases List.mem_append.1 h with h | h
    · obtain ⟨_, _, _, _, e⟩ := mem_ends h; cases e
    · exact .inl h
  · intro b q i h
    rw [e3] at h
    rcases List.mem_append.1 h with h | h
    · obtain ⟨j, hj, y, hy, e⟩ := mem_ends h
      obtain ⟨i, hi, s⟩ := mem j (List.mem_filter.1 hj).1
      cases e
      exact .inr ⟨rfl, i, hi, by rw [← s.parent, hy]⟩
    · exact .inl h

end

/-! ## What always holds -/

/-- What came in at `h` has always the same name, and nothing that begins later can be taken for it. -/
def Home (procs : Nat → Option Member) (started : List Nat) (f : Nat × Nat → Name) (h : Nat × Nat) (n : Name) : Prop :=
  f h = n ∧ h.1 ∈ started ∧ ∀ m, procs h.1 = some m → h.2 < m.next

/-- Process `p` has, or will get, something named `x` from job `i` of `q`, which is `d` steps away from where it came in. -/
def Kid (w : World) (p q i : Nat) (x : Name) (d : Nat) : Prop :=
  (∃ m, w.procs p = some m ∧ ∃ j ∈ m.jobs, j.parent = some (q, i) ∧ j.name = x ∧ j.depth = d + 1) ∨
  (w.procs p ≠ none ∧ ∃ t, .ticket p t ∈ w.wire ∧ t.parent = (q, i) ∧ t.name = x ∧ t.depth = d)

/-- The work in all processes fits together. -/
structure Work (w : World) (f : Nat × Nat → Name) : Prop where
  live : ∀ {p m}, w.procs p = some m → p ∈ w.started
  once : ∀ {p m}, w.procs p = some m → (m.jobs.map (·.id)).Nodup
  old : ∀ {p m}, w.procs p = some m → ∀ j ∈ m.jobs, j.id < m.next
  /-- Whoever gave something away knows of it until it is over. -/
  tie : ∀ {p q m n}, w.procs p = some m → w.procs q = some n → ∀ i, kids m.jobs q i + ties w.wire p q i ≤ outs n.jobs i p
  kin : ∀ {p q i x d n}, Kid w p q i x d → w.procs q = some n → ∀ k ∈ n.jobs, k.id = i → k.name = x ∧ k.depth = d
  endsJ : ∀ {p m}, w.procs p = some m → ∀ j ∈ m.jobs, ∀ x, j.parent = some x → x.1 ∈ w.started
  deep : ∀ {p m}, w.procs p = some m → ∀ j ∈ m.jobs, ∀ x, j.parent = some x → ∃ d, j.depth = d + 1
  endsT : ∀ p t, .ticket p t ∈ w.wire → p ∈ w.started ∧ t.parent.1 ∈ w.started
  endsO : ∀ b q i, .over b q i ∈ w.wire → b ∈ w.started ∧ q ∈ w.started
  homeJ : ∀ {p m}, w.procs p = some m → ∀ j ∈ m.jobs, Home w.procs w.started f j.home j.name
  homeT : ∀ p t, .ticket p t ∈ w.wire → Home w.procs w.started f t.home t.name
  homeS : ∀ s ∈ w.seen, Home w.procs w.started f s.home s.name

/-- All that was read for what came in at `h` is as it is in version `v`. -/
def Told (P : Program) (seen : List Seen) (v : Name) (h : Nat × Nat) : Prop :=
  ∀ s ∈ seen, s.home = h → P.uses v s.name s.part ∧ P.code v s.part = P.code s.version s.part

structure Log (P : Program) (w : World) : Prop where
  jobs : ∀ {p m}, w.procs p = some m → ∀ j ∈ m.jobs, Told P w.seen m.version j.home
  tickets : ∀ p t, .ticket p t ∈ w.wire → w.procs p ≠ none → Told P w.seen w.c.version t.home
  /-- All of it is as one of the versions says in which something was read. -/
  all : ∀ h, (∀ s ∈ w.seen, s.home ≠ h) ∨ ∃ s ∈ w.seen, s.home = h ∧ Told P w.seen s.version h

/-- From `q` nothing can arrive any more at `p`, and nobody at `p` relies on it. -/
def Clean (w : World) (p q : Nat) : Prop :=
  (∀ m, w.procs p = some m → ∀ j ∈ m.jobs, ∀ x, j.parent = some x → x.1 = q → j.loose = true) ∧ ∀ t, .ticket p t ∈ w.wire → t.parent.1 ≠ q

/-- Nothing that has to wait is going on anywhere. -/
def Still (w : World) (waits : List Name) : Prop :=
  (∀ p m, w.procs p = some m → ∀ j ∈ m.jobs, j.name ∉ waits) ∧ ∀ p t, .ticket p t ∈ w.wire → w.procs p ≠ none → t.name ∉ waits

/-- Which orders there can be in which phase. -/
def Fits (f : Phase) : Order → Prop
  | .stage | .retire => True
  | .close => f ≠ .staging
  | .arm => f ≠ .staging ∧ f ≠ .closing
  | .switch => f = .idle ∨ f = .switching ∨ f = .releasing ∨ f = .retiring
  | .release => f = .idle ∨ f = .releasing ∨ f = .retiring
  | .abort => f = .idle

def OrderOk (c : Coord) : Command → Prop
  | .order _ a t ws _ lo o => a ≤ c.attempt ∧ (a = c.attempt → (c.phase ≠ .idle → t = c.target ∧ ws = c.waits) ∧ (c.phase = .staging → lo = c.lost) ∧ Fits c.phase o)
  | .store a v => a ≤ c.attempt ∧ (a = c.attempt → c.phase ≠ .idle → v = c.target)
  | _ => True

/-- What an answer still means for the process that gave it. -/
def Means (g : Gate) : Report → Prop
  | .drained => g ≠ .staged ∧ g ≠ .closing
  | .armed => g ≠ .staged ∧ g ≠ .closing ∧ g ≠ .drained
  | .switched => g = .switched ∨ g = .idle
  | .released => g = .idle
  | _ => True

/-- What holds of each process that runs, apart from its work. -/
structure Fine (P : Program) (w : World) (p : Nat) (m : Member) : Prop where
  me : m.me = p
  member : p ∈ w.c.members
  att : m.attempt ≤ w.c.attempt
  data : m.attempt = w.c.attempt → w.c.phase ≠ .idle → m.gate ≠ .idle → m.target = w.c.target ∧ m.waits = w.c.waits
  version : m.version = w.c.version ∨ w.c.phase = .switching ∧ m.gate = .promised ∧ Good P m.version w.c.version w.c.waits
  switched : m.gate = .switched → m.attempt = w.c.attempt ∧ (w.c.phase = .switching ∨ w.c.phase = .releasing)
  early : m.attempt = w.c.attempt → (w.c.phase = .staging → m.gate = .idle ∨ m.gate = .staged) ∧ (w.c.phase = .closing → m.gate ≠ .promised)
  arming : w.c.phase = .arming → m.attempt = w.c.attempt ∧ (m.gate = .drained ∨ m.gate = .promised ∨ m.gate = .idle)
  sure : w.c.phase = .storing ∨ w.c.phase = .unsure ∨ w.c.phase = .switching → m.attempt = w.c.attempt ∧ (m.gate = .promised ∨ m.gate = .switched)
  asked : m.asked = true → m.gate = .promised ∧ m.attempt = w.c.attempt ∧ w.c.phase = .switching
  /-- The word to switch only ever finds those that wait for it. -/
  order : ∀ q t ws pe lo, .order q m.attempt t ws pe lo .switch ∈ w.orders → m.attempt = w.c.attempt ∧ w.c.phase = .switching ∨ m.gate = .idle ∨ m.gate = .switched
  /-- What was switched has nothing left that could still make a process take part. -/
  late : ∀ a q t ws pe lo t' ws' pe' lo', .order q a t ws pe lo .switch ∈ w.orders → .order p a t' ws' pe' lo' .stage ∈ w.orders → a ≤ m.attempt
  reports : ∀ a r, (p, a, r) ∈ w.reports → a ≤ m.attempt ∧ (a = m.attempt → Means m.gate r)
  back : ∀ r, (p, w.c.attempt, r) ∈ w.reports → r = .armed ∨ r = .switched → m.gate = .idle → w.c.phase = .idle ∨ w.c.phase = .releasing ∨ w.c.phase = .retiring

/-- What holds of the one that decides, and of all that was ever said. -/
structure Sound (P : Program) (w : World) : Prop where
  orders : ∀ o ∈ w.orders, OrderOk w.c o
  known : ∀ p a t ws pe lo o, .order p a t ws pe lo o ∈ w.orders → p ∈ w.started
  reports : ∀ p a r, (p, a, r) ∈ w.reports → p ∈ w.started ∧ a ≤ w.c.attempt ∧ (a = w.c.attempt → r = .armed → w.c.phase ≠ .staging ∧ w.c.phase ≠ .closing)
  deeds : ∀ p a, (p, a, .convert) ∈ w.deeds → a ≤ w.c.attempt ∧ (a = w.c.attempt → w.c.phase ≠ .staging ∧ w.c.phase ≠ .closing)
  members : ∀ p ∈ w.c.members, p ∈ w.started
  waits : ∀ p ∈ w.c.waiting, p ∈ w.c.members
  outside : ∀ p ∈ w.c.outside, p ∉ w.started
  lost : ∀ p ∈ w.c.lost, p ∈ w.started ∧ w.procs p = none
  closing : w.c.phase = .closing → w.c.lost = []
  /-- Whoever is not waited for any more has answered. -/
  waiting : ∀ p ∈ w.c.members, p ∉ w.c.waiting → ∀ r, w.c.phase.answer = some r → (p, w.c.attempt, r) ∈ w.reports
  good : w.c.phase.open ∨ w.c.phase = .storing ∨ w.c.phase = .unsure → w.c.target ≠ w.c.version ∧ Good P w.c.version w.c.target w.c.waits
  after : w.c.phase = .switching ∨ w.c.phase = .releasing ∨ w.c.phase = .retiring → w.c.target = w.c.version
  disk : w.disk = w.c.version ∨ (w.c.phase = .storing ∨ w.c.phase = .unsure) ∧ w.disk = w.c.target

/-- What is known about work that cannot go on, and about what has to end. -/
structure Ends (w : World) : Prop where
  /-- From a process that is gone something can only come if its end is not yet dealt with. -/
  lost : ∀ p q m, w.procs p = some m → w.procs q = none → Clean w p q ∨ q ∈ w.c.members ∨ q ∈ w.c.lost
  mourn : w.c.phase = .staging → ∀ p m, w.procs p = some m → m.attempt = w.c.attempt → m.gate = .staged → ∀ q ∈ w.c.lost, q ∈ m.mourns ∨ Clean w p q
  staged : w.c.phase = .staging → ∀ p m, w.procs p = some m → (p, w.c.attempt, .staged) ∈ w.reports → ∀ q ∈ w.c.lost, Clean w p q
  /-- Either a process is gone, and then this attempt ends, or what is drained stays so. -/
  drained : w.c.phase = .closing → (∃ q ∈ w.c.members, w.procs q = none) ∨ ∀ p m, w.procs p = some m → m.attempt = w.c.attempt → m.gate = .drained → m.busy = false
  /-- Either somebody can never promise it any more, and then this attempt ends, or nothing that has to wait is going on. -/
  arming : w.c.phase = .arming → Still w w.c.waits ∨
    ∃ p ∈ w.c.members, (p, w.c.attempt, .armed) ∉ w.reports ∧ ∀ m, w.procs p = some m → m.gate = .idle
  still : w.c.phase = .storing ∨ w.c.phase = .unsure ∨ w.c.phase = .switching → Still w w.c.waits

structure Inv (P : Program) (w : World) : Prop where
  work : ∃ f, Work w f
  log : Log P w
  fine : ∀ {p m}, w.procs p = some m → Fine P w p m
  sound : Sound P w
  ends : Ends w

/-! ## What one process does -/

/-- What working changes about the part that a process has in an update. -/
structure Calm (p : Nat) (k : Option Nat) (m m' : Member) (l : List Act) : Prop where
  me : m'.me = m.me
  version : m'.version = m.version
  attempt : m'.attempt = m.attempt
  asks : ∀ x ∈ asks p l, x = (p, m.attempt, .drop)
  rest : (m'.gate = m.gate ∧ m'.target = m.target ∧ m'.waits = m.waits ∧ m'.asked = m.asked ∧
      (∀ q ∈ m.mourns, q ∈ m'.mourns ∨ k = some q) ∧
      (∀ x ∈ told p l, x = (p, m.attempt, .staged) ∧ m.gate = .staged ∧ ∀ q ∈ m.mourns, k = some q)) ∨
    (m.gate = .closing ∧ m'.gate = .drained ∧ m'.target = m.target ∧ m'.waits = m.waits ∧ m'.asked = m.asked ∧ m'.busy = false ∧
      ∀ x ∈ told p l, x = (p, m.attempt, .drained)) ∨
    ((m.gate = .closing ∨ m.gate = .drained) ∧ m'.gate = .idle ∧ m'.asked = false ∧ ∀ x ∈ told p l, x = (p, m.attempt, .refused 1))

theorem told_append (p : Nat) (a b : List Act) : told p (a ++ b) = told p a ++ told p b := by
  induction a with
  | nil => rfl
  | cons x l ih => cases x <;> simp [told, ih]
theorem asks_append (p : Nat) (a b : List Act) : asks p (a ++ b) = asks p a ++ asks p b := by
  induction a with
  | nil => rfl
  | cons x l ih => cases x <;> simp [asks, ih]
theorem told_overs (p : Nat) (j : Job) : told p j.overs = [] ∧ asks p j.overs = [] := by
  unfold Job.overs; split <;> simp [told, asks]
theorem told_all_overs (p : Nat) (js : List Job) : told p (js.flatMap Job.overs) = [] ∧ asks p (js.flatMap Job.overs) = [] := by
  induction js with
  | nil => simp [told, asks]
  | cons x l ih => simp [told_append, asks_append, told_overs, ih]

theorem calm_rfl {p k} {m m' : Member} {l : List Act} (h1 : m'.me = m.me) (h2 : m'.version = m.version) (h3 : m'.attempt = m.attempt) (h4 : m'.gate = m.gate)
    (h5 : m'.target = m.target) (h6 : m'.waits = m.waits) (h7 : m'.asked = m.asked) (h8 : m'.mourns = m.mourns) (t : told p l = []) (a : asks p l = []) :
    Calm p k m m' l :=
  ⟨h1, h2, h3, by simp [a], .inl ⟨h4, h5, h6, h7, by rw [h8]; exact fun _ h => .inl h, by simp [t]⟩⟩

theorem calm_settle {p k} (m : Member) : Calm p k m m.settle.1 m.settle.2 := by
  unfold Member.settle
  split
  · rename_i h
    exact ⟨rfl, rfl, rfl, by simp [asks], .inr (.inl ⟨h.1, rfl, rfl, rfl, rfl, h.2, by simp [told]⟩)⟩
  · exact calm_rfl rfl rfl rfl rfl rfl rfl rfl rfl rfl rfl

theorem calm_put {p k} (m : Member) (j : Job) : Calm p k m (m.put j).1 (m.put j).2 := by
  unfold Member.put
  split
  · have h := calm_settle (p := p) (k := k) { m with jobs := m.jobs.filter (·.id != j.id) }
    exact ⟨h.me, h.version, h.attempt, by simpa [asks_append, told_overs] using h.asks, by simpa [told_append, told_overs] using h.rest⟩
  · exact calm_rfl rfl rfl rfl rfl rfl rfl rfl rfl rfl rfl

theorem start_ctl (m : Member) (n : Name) (t : Option Ticket) (l : Bool) : (m.start n t l).1 = { m with jobs := (m.start n t l).1.jobs, next := m.next + 1 } := by
  cases t <;> rfl

theorem calm_start {p k} (m : Member) (n : Name) (t : Option Ticket) (l : Bool) (i : Nat) : Calm p k m (m.start n t l).1 [.begun i] := by
  rw [start_ctl]; exact calm_rfl rfl rfl rfl rfl rfl rfl rfl rfl rfl rfl

theorem calm_enter {p k} (m : Member) (n : Name) (t : Option Ticket) (l : Bool) : Calm p k m (m.enter n t l).1 (m.enter n t l).2 := by
  unfold Member.enter
  split
  · split
    · rename_i h
      dsimp only
      rw [start_ctl]
      exact ⟨rfl, rfl, rfl, by simp [asks], .inr (.inr ⟨h.1, rfl, rfl, by simp [told]⟩)⟩
    · exact calm_rfl rfl rfl rfl rfl rfl rfl rfl rfl rfl rfl
  · exact calm_start ..

theorem calm_take {p k} (m : Member) (t : Ticket) : Calm p k m (m.take t).1 (m.take t).2 := by
  unfold Member.take
  split
  · exact calm_start (p := p) (k := k) m t.name (some t) false _
  · exact calm_enter ..

theorem calm_more {p k} (m : Member) (i : Nat) : Calm p k m (m.more i).1 (m.more i).2 := by
  unfold Member.more
  split <;> (try split) <;> first | exact calm_put .. | exact calm_rfl rfl rfl rfl rfl rfl rfl rfl rfl rfl rfl

theorem calm_less {p k} (m : Member) (i : Nat) : Calm p k m (m.less i).1 (m.less i).2 := by
  unfold Member.less
  split <;> (try split) <;> first | exact calm_put .. | exact calm_rfl rfl rfl rfl rfl rfl rfl rfl rfl rfl rfl

theorem calm_hand {p k} (m : Member) (i to : Nat) : Calm p k m (m.hand i to).1 (m.hand i to).2 := by
  unfold Member.hand
  split <;> (try split) <;> first | exact calm_rfl rfl rfl rfl rfl rfl rfl rfl rfl rfl rfl | skip
  rename_i j _ _
  have h := calm_put (p := p) (k := k) m { j with out := to :: j.out }
  exact ⟨h.me, h.version, h.attempt, by simpa [asks] using h.asks, by simpa [told] using h.rest⟩

theorem calm_over {p k} (m : Member) (i q : Nat) : Calm p k m (m.over i q).1 (m.over i q).2 := by
  unfold Member.over
  split <;> (try split) <;> first | exact calm_put .. | exact calm_rfl rfl rfl rfl rfl rfl rfl rfl rfl rfl rfl

theorem calm_gone {p} (m : Member) (k : Nat) : Calm p (some k) m (m.gone k).1 (m.gone k).2 := by
  unfold Member.gone
  dsimp only
  generalize hd : ({ m.loosen (· == k) with jobs := _ } : Member) = d
  have h := calm_settle (p := p) (k := some k) d
  have e : d.me = m.me ∧ d.version = m.version ∧ d.attempt = m.attempt ∧ d.gate = m.gate ∧ d.target = m.target ∧ d.waits = m.waits ∧ d.asked = m.asked ∧ d.mourns = m.mourns := by
    subst hd; exact ⟨rfl, rfl, rfl, rfl, rfl, rfl, rfl, rfl⟩
  refine ⟨h.me.trans e.1, h.version.trans e.2.1, h.attempt.trans e.2.2.1, ?_, ?_⟩
  · have := h.asks
    intro x hx
    simp only [asks_append, told_all_overs, List.nil_append, List.mem_append] at hx
    rcases hx with hx | hx
    · rw [← e.2.2.1]; exact this x hx
    · split at hx <;> simp [asks] at hx
  · obtain ⟨_, _, ea, eg, et, ew, es, em⟩ := e
    have r := h.rest
    simp only [told_append, told_all_overs, List.nil_append, List.mem_append]
    rw [ea, eg, et, ew, es, em] at r
    rcases r with ⟨a1, a2, a3, a4, a5, a6⟩ | ⟨a1, a2, a3, a4, a5, a6, a7⟩ | ⟨a1, a2, a3, a4⟩
    · refine .inl ⟨a1, a2, a3, a4, ?_, ?_⟩
      · intro q hq
        rcases a5 q hq with h | h
        · by_cases e : q = k
          · exact .inr (by rw [e])
          · exact .inl (by simp [h, e])
        · exact .inr h
      · rintro x (hx | hx)
        · exact a6 x hx
        · split at hx
          · rename_i c
            simp only [Bool.and_eq_true, List.all_eq_true, decide_eq_true_eq, beq_iff_eq] at c
            simp only [told, List.mem_cons, List.not_mem_nil, or_false] at hx
            rw [h.attempt, ea] at hx
            refine ⟨hx, by rw [← a1]; exact c.2, fun q hq => ?_⟩
            rcases a5 q hq with h | h
            · rw [c.1.1.2 q h]
            · exact h
          · simp [told] at hx
    · refine .inr (.inl ⟨a1, a2, a3, a4, a5, a6, ?_⟩)
      rintro x (hx | hx)
      · exact a7 x hx
      · simp [a2, told] at hx
    · refine .inr (.inr ⟨a1, a2, a3, ?_⟩)
      rintro x (hx | hx)
      · exact a4 x hx
      · simp [a2, told] at hx

/-- In this process something happened, and nothing else changed about work. -/
structure Moved (w w' : World) (p to : Nat) (m m' : Member) : Prop where
  was : w.procs p = some m
  procs : w'.procs = fun q => if q = p then some m' else w.procs q
  started : w'.started = w.started
  seen : w'.seen = w.seen
  c : w'.c = w.c
  to : to ∈ w.started

theorem Moved.cases {w w' p to m m'} (h : Moved w w' p to m m') {q n} (e : w'.procs q = some n) : q = p ∧ n = m' ∨ q ≠ p ∧ w.procs q = some n := by
  rw [h.procs] at e; dsimp only at e; split at e
  · cases e; exact .inl ⟨by assumption, rfl⟩
  · exact .inr ⟨by assumption, e⟩
theorem Moved.self {w w' p to m m'} (h : Moved w w' p to m m') : w'.procs p = some m' := by rw [h.procs]; simp
theorem Moved.other {w w' p to m m'} (h : Moved w w' p to m m') {q} (e : q ≠ p) : w'.procs q = w.procs q := by rw [h.procs]; simp [e]
theorem Moved.dead {w w' p to m m'} (h : Moved w w' p to m m') {q} : w'.procs q = none ↔ w.procs q = none := by
  by_cases e : q = p
  · subst e; simp [h.self, h.was]
  · rw [h.other e]

theorem kids_pos {js : List Job} {q i : Nat} {j : Job} (h : j ∈ js) (e : j.parent = some (q, i)) : 0 < kids js q i :=
  List.countP_pos_iff.2 ⟨j, h, by simpa using e⟩
theorem ties_pos {w : List Wire} {p q i : Nat} {t : Ticket} (h : .ticket p t ∈ w) (e : t.parent = (q, i)) : 0 < ties w p q i :=
  List.countP_pos_iff.2 ⟨_, h, by simpa [Wire.ties] using e⟩

section
variable {w w' : World} {p to : Nat} {m m' : Member} {K : Nat → Prop} (mv : Moved w w' p to m m')
  (g : Went (fun q => w.procs q ≠ none) K p to m m' w.wire w'.wire)
include mv g

theorem work_act {f} (h : Work w f) : ∃ f, Work w' f := by
  have hp := h.live mv.was
  have some_ : ∀ {q n}, w.procs q = some n → w.procs q ≠ none := by intro q n e; simp [e]
  have tie : ∀ {r q a b}, w'.procs r = some a → w'.procs q = some b → ∀ i, kids a.jobs q i + ties w'.wire r q i ≤ outs b.jobs i r := by
    intro r q a b ha hb i
    rcases mv.cases ha with ⟨rfl, rfl⟩ | ⟨n1, ha⟩ <;> rcases mv.cases hb with ⟨rfl, rfl⟩ | ⟨n2, hb⟩
    · have := h.tie mv.was mv.was i
      have := g.fair _ _ i (some_ mv.was) (some_ mv.was)
      simp at this; omega
    · have := h.tie mv.was hb i
      have := g.fair r q i (some_ mv.was) (some_ hb)
      simp [n2] at this; omega
    · have := h.tie ha mv.was i
      have := g.fair r q i (some_ ha) (some_ mv.was)
      simp [n1] at this; omega
    · have := h.tie ha hb i
      have := g.fair r q i (some_ ha) (some_ hb)
      simp [n1, n2] at this; omega
  have home : ∀ {f' h1 n}, Home w.procs w.started f h1 n → (f' h1 = f h1) → Home w'.procs w'.started f' h1 n := by
    rintro f' h1 n ⟨a, b, c⟩ e
    refine ⟨by rw [e, a], by rw [mv.started]; exact b, fun x hx => ?_⟩
    rcases mv.cases hx with ⟨e1, rfl⟩ | ⟨_, hx⟩
    · have := c m (by rw [e1]; exact mv.was)
      have := g.next; omega
    · exact c x hx
  have old : ∀ {q n}, w'.procs q = some n → ∀ j ∈ n.jobs, j.id < n.next := by
    intro q n e
    rcases mv.cases e with ⟨rfl, rfl⟩ | ⟨_, e⟩
    · exact g.old
    · exact h.old e
  have kid : ∀ {r q i x d}, Kid w' r q i x d → Kid w r q i x d ∨ q = p ∧ ∃ j ∈ m.jobs, j.id = i ∧ j.name = x ∧ j.depth = d := by
    rintro r q i x d (⟨a, ha, j, hj, e1, e2, e3⟩ | ⟨ha, t, ht, e1, e2, e3⟩)
    · rcases mv.cases ha with ⟨rfl, rfl⟩ | ⟨_, ha⟩
      · rcases g.from_ j hj with ⟨j0, h0, s⟩ | ⟨_, _, ⟨n, _⟩ | ⟨t, ht, t1, t2, _, t3, _⟩⟩
        · exact .inl (.inl ⟨m, mv.was, j0, h0, by rw [← s.parent, e1], by rw [← s.name, e2], by rw [← s.depth, e3]⟩)
        · rw [n] at e1; cases e1
        · rw [t1] at e1
          exact .inl (.inr ⟨some_ mv.was, t, ht, Option.some.inj e1, by rw [← t2, e2], by omega⟩)
      · exact .inl (.inl ⟨a, ha, j, hj, e1, e2, e3⟩)
    · rw [Ne, mv.dead] at ha
      rcases g.tickets r t ht with ht | ⟨_, j, hj, rfl⟩
      · exact .inl (.inr ⟨ha, t, ht, e1, e2, e3⟩)
      · cases e1; exact .inr ⟨rfl, j, hj, rfl, e2, e3⟩
  -- What is new has no children yet.
  have alone : ∀ {r i x d}, Kid w r p i x d → i < m.next := by
    intro r i x d hk
    have : ∃ a, w.procs r = some a ∧ 0 < outs m.jobs i r := by
      rcases hk with ⟨a, ha, j, hj, e1, _, _⟩ | ⟨ha, t, ht, e1, _, _⟩
      · have := h.tie ha mv.was i
        have := kids_pos hj e1
        exact ⟨a, ha, by omega⟩
      · obtain ⟨a, ha⟩ := Option.ne_none_iff_exists'.1 ha
        have := h.tie ha mv.was i
        have := ties_pos ht e1
        exact ⟨a, ha, by omega⟩
    obtain ⟨_, _, o⟩ := this
    obtain ⟨j, hj, e⟩ := outs_pos o
    rw [← e]; exact h.old mv.was j hj
  -- Something that came in just now gets its name.
  have names : ∃ f' : Nat × Nat → Name, (∀ h1, h1 ≠ (p, m.next) → f' h1 = f h1) ∧ ∀ j ∈ m'.jobs, j.id = m.next → j.home = (p, m.next) → f' (p, m.next) = j.name := by
    by_cases n : ∃ j ∈ m'.jobs, j.id = m.next
    · obtain ⟨j, hj, e⟩ := n
      refine ⟨fun h1 => if h1 = (p, m.next) then j.name else f h1, fun h1 n => by simp [n], fun k hk e' _ => ?_⟩
      have : k = j := same_id g.once hk hj (by rw [e, e'])
      simp [this]
    · exact ⟨f, fun _ _ => rfl, fun j hj e _ => absurd ⟨j, hj, e⟩ n⟩
  obtain ⟨f', f1, f2⟩ := names
  have notnew : ∀ {h1 n}, Home w.procs w.started f h1 n → f' h1 = f h1 := by
    intro h1 n ⟨_, _, c⟩
    refine f1 h1 fun e => ?_
    have := c m (by rw [e]; exact mv.was)
    rw [e] at this; simp at this
  refine ⟨f', ?_, ?_, old, tie, ?_, ?_, ?_, ?_, ?_, ?_, ?_, ?_⟩
  · intro q n e
    rw [mv.started]
    rcases mv.cases e with ⟨rfl, rfl⟩ | ⟨_, e⟩
    · exact hp
    · exact h.live e
  · intro q n e
    rcases mv.cases e with ⟨rfl, rfl⟩ | ⟨_, e⟩
    · exact g.once
    · exact h.once e
  · intro r q i x d n hk hn k kn ki
    rcases mv.cases hn with ⟨rfl, rfl⟩ | ⟨n2, hn⟩
    · rcases g.from_ k kn with ⟨k0, h0, s⟩ | fr
      · rcases kid hk with hk | ⟨_, j, hj, e1, e2, e3⟩
        · have := h.kin hk mv.was k0 h0 (by rw [← s.id, ki])
          rw [s.name, s.depth]; exact this
        · have : k0 = j := same_id (h.once mv.was) h0 hj (by rw [e1, ← ki, s.id])
          rw [s.name, s.depth, this]; exact ⟨e2, e3⟩
      · have : i < m.next := by
          rcases kid hk with hk | ⟨_, j, hj, e1, _, _⟩
          · exact alone hk
          · rw [← e1]; exact h.old mv.was j hj
        have := fr.1; omega
    · rcases kid hk with hk | ⟨e, _⟩
      · exact h.kin hk hn k kn ki
      · exact absurd e n2
  · intro q n e j hj x hx
    rw [mv.started]
    rcases mv.cases e with ⟨rfl, rfl⟩ | ⟨_, e⟩
    · rcases g.from_ j hj with ⟨j0, h0, s⟩ | ⟨_, _, ⟨n, _⟩ | ⟨t, ht, t1, _⟩⟩
      · exact h.endsJ mv.was j0 h0 x (by rw [← s.parent, hx])
      · rw [n] at hx; cases hx
      · rw [t1] at hx; cases hx; exact (h.endsT _ t ht).2
    · exact h.endsJ e j hj x hx
  · intro q n e j hj x hx
    rcases mv.cases e with ⟨rfl, rfl⟩ | ⟨_, e⟩
    · rcases g.from_ j hj with ⟨j0, h0, s⟩ | ⟨_, _, ⟨n, _⟩ | ⟨t, _, _, _, _, t4, _⟩⟩
      · rw [s.depth]; exact h.deep mv.was j0 h0 x (by rw [← s.parent, hx])
      · rw [n] at hx; cases hx
      · exact ⟨_, t4⟩
    · exact h.deep e j hj x hx
  · intro q t ht
    rw [mv.started]
    rcases g.tickets q t ht with ht | ⟨rfl, j, hj, rfl⟩
    · exact h.endsT q t ht
    · exact ⟨mv.to, hp⟩
  · intro b q i hb
    rw [mv.started]
    rcases g.overs b q i hb with hb | ⟨rfl, j, hj, e⟩
    · exact h.endsO b q i hb
    · exact ⟨hp, h.endsJ mv.was j hj _ e⟩
  · intro q n e j hj
    rcases mv.cases e with ⟨rfl, rfl⟩ | ⟨_, e⟩
    · rcases g.from_ j hj with ⟨j0, h0, s⟩ | ⟨i, nx, ⟨_, hh, _⟩ | ⟨t, ht, _, t2, t3, _⟩⟩
      · have := h.homeJ mv.was j0 h0
        rw [s.home, s.name]; exact home this (notnew this)
      · refine ⟨by rw [hh]; exact f2 j hj i hh, by rw [hh, mv.started]; exact hp, fun x hx => ?_⟩
        rw [hh] at hx ⊢
        rw [mv.self] at hx; cases hx; dsimp only; omega
      · have := h.homeT _ t ht
        rw [t2, t3]; exact home this (notnew this)
    · have := h.homeJ e j hj
      exact home this (notnew this)
  · intro q t ht
    rcases g.tickets q t ht with ht | ⟨_, j, hj, rfl⟩
    · have := h.homeT q t ht
      exact home this (notnew this)
    · have := h.homeJ mv.was j hj
      exact home this (notnew this)
  · intro s hs
    rw [mv.seen] at hs
    have := h.homeS s hs
    exact home this (notnew this)

end

/-- And this is what it said and asked for. -/
structure Acted (w w' : World) (p to : Nat) (m m' : Member) (l : List Act) : Prop extends Moved w w' p to m m' where
  orders : w'.orders = w.orders
  reports : w'.reports = told p l ++ w.reports
  deeds : w'.deeds = asks p l ++ w.deeds
  disk : w'.disk = w.disk

theorem Good.symm {P a b l} (h : Good P a b l) : Good P b a l := fun n hn u =>
  ⟨(h n hn u).1.symm, fun x => ((h n hn u).2 ((h n hn u).1.2 x)).symm⟩

theorem Told.swap {P seen a b l h} (g : Good P a b l) (n : ∀ s ∈ seen, s.home = h → s.name ∉ l) (t : Told P seen a h) : Told P seen b h := by
  intro s hs e
  have := t s hs e
  have := g s.name (n s hs e) s.part
  exact ⟨this.1.1 (t s hs e).1, by rw [← this.2 (t s hs e).1]; exact (t s hs e).2⟩

/-- For work that does not have to wait, it is the same whether one asks in the version that runs in the process or in the one that is decided. -/
theorem bridge {P} {w : World} {f h n} {m : Member} (fm : m.version = w.c.version ∨ w.c.phase = .switching ∧ m.gate = .promised ∧ Good P m.version w.c.version w.c.waits)
    (wk : ∀ s ∈ w.seen, Home w.procs w.started f s.home s.name) (hm : Home w.procs w.started f h n) (ok : w.c.phase = .switching → n ∉ w.c.waits) :
    Told P w.seen m.version h ↔ Told P w.seen w.c.version h := by
  rcases fm with e | ⟨sw, _, g⟩
  · rw [e]
  · have : ∀ s ∈ w.seen, s.home = h → s.name ∉ w.c.waits := by
      intro s hs e
      have a := (wk s hs).1
      have b := hm.1
      rw [e] at a; rw [← a, b]; exact ok sw
    exact ⟨Told.swap g this, Told.swap g.symm this⟩

section
variable {P : Program} {w w' : World} {p to : Nat} {m m' : Member} {k : Option Nat} {l : List Act} (i : Inv P w) (ac : Acted w w' p to m m' l)
  (g : Went (fun q => w.procs q ≠ none) (fun q => k = some q) p to m m' w.wire w'.wire)
include i ac g

theorem log_act (v : m'.version = m.version) : Log P w' := by
  obtain ⟨f, wk⟩ := i.work
  have mv := ac.toMoved
  refine ⟨?_, ?_, by rw [mv.seen]; exact i.log.all⟩
  · intro q n e j hj
    rw [mv.seen]
    rcases mv.cases e with ⟨rfl, rfl⟩ | ⟨_, e⟩
    · rw [v]
      rcases g.from_ j hj with ⟨j0, h0, s⟩ | ⟨_, _, ⟨_, hh, _⟩ | ⟨t, ht, _, _, t3, _⟩⟩
      · rw [s.home]; exact i.log.jobs mv.was j0 h0
      · intro s hs e
        have := (wk.homeS s hs).2.2 m (by rw [e, hh]; exact mv.was)
        rw [e, hh] at this; simp at this
      · have live : w.procs q ≠ none := by simp [mv.was]
        rw [t3, bridge (i.fine mv.was).version wk.homeS (wk.homeT _ t ht) fun sw => (i.ends.still (.inr (.inr sw))).2 _ t ht live]
        exact i.log.tickets _ t ht live
    · exact i.log.jobs e j hj
  · intro q t ht live
    rw [mv.seen, mv.c]
    rw [Ne, mv.dead] at live
    rcases g.tickets q t ht with ht | ⟨_, j, hj, rfl⟩
    · exact i.log.tickets q t ht live
    · dsimp only
      rw [← bridge (i.fine mv.was).version wk.homeS (wk.homeJ mv.was j hj) fun sw => (i.ends.still (.inr (.inr sw))).1 _ m mv.was j hj]
      exact i.log.jobs mv.was j hj

omit i in
theorem clean_act {r q : Nat} (dead : w.procs q = none) (h : Clean w r q) : Clean w' r q := by
  have mv := ac.toMoved
  refine ⟨?_, ?_⟩
  · intro n e j hj x hx xq
    rcases mv.cases e with ⟨rfl, rfl⟩ | ⟨_, e⟩
    · rcases g.from_ j hj with ⟨j0, h0, s⟩ | ⟨_, _, ⟨n, _⟩ | ⟨t, ht, t1, _⟩⟩
      · have := h.1 m mv.was j0 h0 x (by rw [← s.parent, hx]) xq
        rcases s.loose with e | ⟨e, _⟩
        · rw [e, this]
        · exact e
      · rw [n] at hx; cases hx
      · rw [t1] at hx
        exact absurd (by rw [Option.some.inj hx]; exact xq) (h.2 t ht)
    · exact h.1 n e j hj x hx xq
  · intro t ht
    rcases g.tickets r t ht with ht | ⟨_, j, hj, rfl⟩
    · exact h.2 t ht
    · rintro rfl; rw [mv.was] at dead; cases dead

omit i in
theorem still_act (h : Still w w.c.waits) (cl : m'.gate.closed = true ∧ m'.waits = w.c.waits) : Still w' w.c.waits := by
  have mv := ac.toMoved
  refine ⟨?_, ?_⟩
  · intro q n e j hj
    rcases mv.cases e with ⟨rfl, rfl⟩ | ⟨_, e⟩
    · rcases g.from_ j hj with ⟨j0, h0, s⟩ | ⟨_, _, ⟨_, _, z⟩ | ⟨t, ht, _, t2, _⟩⟩
      · rw [s.name]; exact h.1 _ m mv.was j0 h0
      · simpa [cl] using z
      · rw [t2]; exact h.2 _ t ht (by simp [mv.was])
    · exact h.1 q n e j hj
  · intro q t ht live
    rw [Ne, mv.dead] at live
    rcases g.tickets q t ht with ht | ⟨_, j, hj, rfl⟩
    · exact h.2 q t ht live
    · exact h.1 _ m mv.was j hj

theorem ends_act (cm : Calm p k m m' l) (kc : ∀ q, k = some q → w.procs q = none ∧ Clean w' p q) : Ends w' := by
  have mv := ac.toMoved
  have fm := i.fine mv.was
  have cl := fun {r q} => clean_act (r := r) (q := q) ac g
  have same : ∀ x ∈ told p l, x.2.2 ≠ .armed := by have := cm.rest; grind
  constructor
  · intro r q n hr hq
    rw [mv.dead] at hq
    rw [mv.c]
    rcases mv.cases hr with ⟨rfl, rfl⟩ | ⟨_, hr⟩
    · exact (i.ends.lost _ q m mv.was hq).imp_left (cl hq)
    · exact (i.ends.lost _ q n hr hq).imp_left (cl hq)
  · intro ph r n hr att gt q hq
    rw [mv.c] at ph att hq
    have dead := (i.sound.lost q hq).2
    rcases mv.cases hr with ⟨rfl, rfl⟩ | ⟨_, hr⟩
    · rcases cm.rest with ⟨a1, _, _, _, a5, _⟩ | h | h
      · rcases i.ends.mourn ph _ m mv.was (by rw [← cm.attempt, att]) (by rw [← a1, gt]) q hq with h | h
        · rcases a5 q h with h | h
          · exact .inl h
          · exact .inr (kc q h).2
        · exact .inr (cl dead h)
      · rw [h.2.1] at gt; cases gt
      · rw [h.2.1] at gt; cases gt
    · exact (i.ends.mourn ph _ n hr att gt q hq).imp_right (cl dead)
  · intro ph r n hr rep q hq
    rw [mv.c] at ph hq rep
    have dead := (i.sound.lost q hq).2
    rw [ac.reports] at rep
    rcases List.mem_append.1 rep with rep | old
    · rcases cm.rest with ⟨_, _, _, _, _, a6⟩ | ⟨_, _, _, _, _, _, h⟩ | ⟨_, _, _, h⟩
      · obtain ⟨e, st, al⟩ := a6 _ rep
        simp only [Prod.mk.injEq, and_true] at e
        obtain ⟨rfl, e⟩ := e
        rcases i.ends.mourn ph _ m mv.was e.symm st q hq with h | h
        · exact (kc q (al q h)).2
        · exact cl dead h
      · have := h _ rep; simp at this
      · have := h _ rep; simp at this
    · rcases mv.cases hr with ⟨rfl, rfl⟩ | ⟨_, hr⟩
      · exact cl dead (i.ends.staged ph _ m mv.was old q hq)
      · exact cl dead (i.ends.staged ph _ n hr old q hq)
  · intro ph
    rw [mv.c] at ph ⊢
    simp only [mv.dead]
    rcases Classical.em (∃ q ∈ w.c.members, w.procs q = none) with h | no
    · exact .inl h
    refine .inr ?_
    have old := (i.ends.drained ph).resolve_left no
    intro r n hr att gt
    rcases mv.cases hr with ⟨rfl, rfl⟩ | ⟨_, hr⟩
    · rcases cm.rest with ⟨a1, _, a3, _⟩ | h | h
      · have b := old _ m mv.was (by rw [← cm.attempt, att]) (by rw [← a1, gt])
        simp only [Member.busy, List.any_eq_false, Bool.and_eq_true, not_and, a3] at b ⊢
        intro j hj home
        rcases g.from_ j hj with ⟨j0, h0, s⟩ | ⟨_, _, ⟨_, _, z⟩ | ⟨t, ht, t1, _, _, _, z⟩⟩
        · rw [s.name]
          refine b j0 h0 ?_
          simp only [Job.atHome, Bool.or_eq_true] at home ⊢
          rw [s.parent] at home
          refine home.imp_right fun lo => ?_
          rcases s.loose with e | ⟨_, x, hx, e⟩
          · rw [← e, lo]
          · have dead := (kc _ e).1
            rcases i.ends.lost _ _ m mv.was dead with h | h | h
            · exact h.1 m mv.was j0 h0 x hx rfl
            · exact absurd ⟨_, h, dead⟩ no
            · rw [i.sound.closing ph] at h; cases h
        · simp [gt, Gate.closed, a3] at z; simpa using z
        · have : j.loose = true := by simpa [Job.atHome, t1] using home
          have := z this
          simp [gt, Gate.closed, a3] at this; simpa using this
      · exact h.2.2.2.2.2.1
      · rw [h.2.1] at gt; cases gt
    · exact old _ n hr att gt
  · intro ph
    rw [mv.c] at ph ⊢
    have ar := fm.arming ph
    rcases i.ends.arming ph with h | ⟨q, hq, rep, idle⟩
    · by_cases idle : m'.gate = .idle
      · refine .inr ⟨p, fm.member, ?_, fun n hn => by rw [mv.self] at hn; cases hn; exact idle⟩
        rw [ac.reports, List.mem_append]
        rintro (x | x)
        · exact same _ x rfl
        · have a := (fm.reports _ _ x).2 ar.1.symm
          have b := fm.back _ x (.inl rfl)
          have c := cm.rest
          simp only [Means] at a
          simp only [ph] at b
          grind
      · refine .inl (still_act ac g h ?_)
        have c := cm.rest
        have d := fm.data ar.1 (by simp [ph])
        grind [Gate.closed]
    · refine .inr ⟨q, hq, ?_, ?_⟩
      · rw [ac.reports, List.mem_append]
        rintro (x | x)
        · exact same _ x rfl
        · exact rep x
      · intro n hn
        rcases mv.cases hn with ⟨rfl, rfl⟩ | ⟨_, hn⟩
        · have a := idle m mv.was
          have c := cm.rest
          grind
        · exact idle n hn
  · intro ph
    rw [mv.c] at ph ⊢
    refine still_act ac g (i.ends.still ph) ?_
    have a := fm.sure ph
    have c := cm.rest
    have d := fm.data a.1 (by rcases ph with h | h | h <;> simp [h])
    grind [Gate.closed]

end

theorem mem_told {p : Nat} {l : List Act} {x : Nat × Nat × Report} (h : x ∈ told p l) : x.1 = p := by
  induction l with
  | nil => simp [told] at h
  | cons y l ih => cases y <;> simp [told] at h <;> grind
theorem mem_asks {p : Nat} {l : List Act} {x : Nat × Nat × Deed} (h : x ∈ asks p l) : x.1 = p := by
  induction l with
  | nil => simp [asks] at h
  | cons y l ih => cases y <;> simp [asks] at h <;> grind

section
variable {P : Program} {w w' : World} {p to : Nat} {m m' : Member} {k : Option Nat} {l : List Act} (i : Inv P w) (ac : Acted w w' p to m m' l)
include i ac

/-- What one process does changes nothing for the others. -/
theorem fine_act (own : Fine P w' p m') {q n} (h : w'.procs q = some n) : Fine P w' q n := by
  have mv := ac.toMoved
  rcases mv.cases h with ⟨rfl, rfl⟩ | ⟨ne, h⟩
  · exact own
  · have o := i.fine h
    have r : ∀ a r, (q, a, r) ∈ w'.reports → (q, a, r) ∈ w.reports := by
      intro a r hr
      rw [ac.reports] at hr
      rcases List.mem_append.1 hr with hr | hr
      · exact absurd (mem_told hr) ne
      · exact hr
    have c := mv.c
    constructor <;> (try rw [c])
    · exact o.me
    · exact o.member
    · exact o.att
    · exact o.data
    · exact o.version
    · exact o.switched
    · exact o.early
    · exact o.arming
    · exact o.sure
    · exact o.asked
    · rw [ac.orders]; exact o.order
    · rw [ac.orders]; exact o.late
    · exact fun a x hx => o.reports a x (r a x hx)
    · exact fun x hx => o.back x (r _ x hx)

/-- What was said and asked for is the only thing that is new to the one that decides. -/
theorem sound_act (a : ∀ x ∈ told p l, x.2.1 = m.attempt ∧ (x.2.2 = .armed → m.attempt = w.c.attempt → w.c.phase ≠ .staging ∧ w.c.phase ≠ .closing))
    (d : ∀ x ∈ asks p l, x.2.2 = .convert → x.2.1 = m.attempt ∧ (m.attempt = w.c.attempt → w.c.phase ≠ .staging ∧ w.c.phase ≠ .closing)) : Sound P w' := by
  have mv := ac.toMoved
  have o := i.sound
  have fm := i.fine mv.was
  obtain ⟨f, wk⟩ := i.work
  have st := wk.live mv.was
  constructor <;> (try rw [mv.c])
  · rw [ac.orders]; exact o.orders
  · rw [ac.orders, mv.started]; exact o.known
  · intro q b r h
    rw [ac.reports] at h
    rw [mv.started]
    rcases List.mem_append.1 h with h | h
    · obtain ⟨e, f⟩ := a _ h
      have := mem_told h
      dsimp only at e f this
      exact ⟨this ▸ st, e ▸ fm.att, fun x y => f y (e ▸ x)⟩
    · exact o.reports q b r h
  · intro q b h
    rw [ac.deeds] at h
    rcases List.mem_append.1 h with h | h
    · obtain ⟨e, f⟩ := d _ h rfl
      dsimp only at e
      exact ⟨e ▸ fm.att, fun x => f (e ▸ x)⟩
    · exact o.deeds q b h
  · rw [mv.started]; exact o.members
  · exact o.waits
  · rw [mv.started]; exact o.outside
  · rw [mv.started]; intro q hq; rw [mv.dead]; exact o.lost q hq
  · exact o.closing
  · intro q hq nw r hr; rw [ac.reports]; exact List.mem_append_right _ (o.waiting q hq nw r hr)
  · exact o.good
  · exact o.after
  · rw [ac.disk]; exact o.disk

theorem fine_calm (cm : Calm p k m m' l) : Fine P w' p m' := by
  have mv := ac.toMoved
  have o := i.fine mv.was
  have c := mv.c
  obtain ⟨e1, e2, e3, _, rest⟩ := cm
  have rep : ∀ a r, (p, a, r) ∈ w'.reports → a ≤ m.attempt ∧ (a = m.attempt → Means m'.gate r) := by
    intro a r h
    rw [ac.reports] at h
    rcases List.mem_append.1 h with h | h
    · rcases rest with x | x | x <;> (have := x; grind [Means])
    · have := o.reports a r h
      refine ⟨this.1, fun e => ?_⟩
      have := this.2 e
      cases r <;> simp only [Means] at this ⊢ <;> grind
  have ph1 := o.data
  have ph2 := o.early
  have ph3 := o.arming
  have ph4 := o.sure
  have ph5 := o.switched
  have ph6 := o.asked
  have ph7 := o.version
  constructor <;> (try rw [c])
  · rw [e1, o.me]
  · exact o.member
  · rw [e3]; exact o.att
  · grind
  · grind
  · grind
  · grind
  · grind
  · grind
  · grind
  · rw [ac.orders, e3]; have := o.order; intro q t ws pe lo h; have := this q t ws pe lo h; grind
  · rw [ac.orders, e3]; exact o.late
  · rw [e3]; exact rep
  · intro r h a g
    rw [ac.reports] at h
    rcases List.mem_append.1 h with h | h
    · grind
    · have := o.back r h a
      have := (o.reports _ _ h)
      have := o.att
      grind [Means]

end

/-- Work never harms anything. -/
theorem inv_calm {P w w' p to m m' k l} (i : Inv P w) (ac : Acted w w' p to m m' l)
    (g : Went (fun q => w.procs q ≠ none) (fun q => k = some q) p to m m' w.wire w'.wire) (cm : Calm p k m m' l)
    (kc : ∀ q, k = some q → w.procs q = none ∧ Clean w' p q) : Inv P w' := by
  obtain ⟨f, wk⟩ := i.work
  refine ⟨work_act ac.toMoved g wk, log_act i ac g cm.version, fine_act i ac (fine_calm i ac cm), sound_act i ac ?_ ?_, ends_act i ac g cm kc⟩
  · have := cm.rest
    grind
  · have := cm.asks
    grind

section
variable {P : Program} {w w' : World} {p : Nat} {m m' : Member} {l : List Act} (i : Inv P w) (ac : Acted w w' p p m m' l)
  (ej : m'.jobs = m.jobs) (en : m'.next = m.next) (ew : w'.wire = w.wire)
include i ac ej en ew

/-- The same for what the one that decides or the host says to a process: its work stays as it is. -/
theorem inv_turn (v : m'.version = m.version ∨ Log P w') (own : Fine P w' p m')
    (a : ∀ x ∈ told p l, x.2.1 = m.attempt ∧ (x.2.2 = .armed → m.attempt = w.c.attempt → w.c.phase ≠ .staging ∧ w.c.phase ≠ .closing))
    (d : ∀ x ∈ asks p l, x.2.2 = .convert → x.2.1 = m.attempt ∧ (m.attempt = w.c.attempt → w.c.phase ≠ .staging ∧ w.c.phase ≠ .closing))
    (e1 : w.c.phase = .staging → m'.attempt = w.c.attempt → m'.gate = .staged → ∀ q ∈ w.c.lost, q ∈ m'.mourns ∨ Clean w p q)
    (e2 : w.c.phase = .staging → ∀ x ∈ told p l, x = (p, w.c.attempt, .staged) → ∀ q ∈ w.c.lost, Clean w p q)
    (e3 : w.c.phase = .closing → m'.attempt = w.c.attempt → m'.gate = .drained → m'.busy = false ∨ m.attempt = w.c.attempt ∧ m.gate = .drained ∧ m'.waits = m.waits)
    (e4 : w.c.phase = .arming → m.gate = .idle → m'.gate = .idle ∧ ∀ x ∈ told p l, x.2.2 ≠ .armed) : Inv P w' := by
  obtain ⟨f, wk⟩ := i.work
  have mv := ac.toMoved
  have g : Went (fun q => w.procs q ≠ none) (fun q => none = some q) p p m m' w.wire w'.wire := by
    rw [ew]; exact went_same (wk.once mv.was) (wk.old mv.was) ej en
  have cl : ∀ {r q}, w.procs q = none → Clean w r q → Clean w' r q := fun {r q} => clean_act (r := r) (q := q) ac g
  have st : ∀ ws, Still w ws → Still w' ws := by
    intro ws h
    refine ⟨?_, ?_⟩
    · intro q n e
      rcases mv.cases e with ⟨rfl, rfl⟩ | ⟨_, e⟩
      · rw [ej]; exact h.1 _ m mv.was
      · exact h.1 q n e
    · intro q t ht live
      rw [ew] at ht; rw [Ne, mv.dead] at live
      exact h.2 q t ht live
  refine ⟨work_act mv g wk, v.elim (log_act i ac g) id, fine_act i ac own, sound_act i ac a d, ?_⟩
  constructor <;> (try rw [mv.c])
  · intro r q n hr hq
    rw [mv.dead] at hq
    rcases mv.cases hr with ⟨rfl, rfl⟩ | ⟨_, hr⟩
    · exact (i.ends.lost _ q m mv.was hq).imp_left (cl hq)
    · exact (i.ends.lost _ q n hr hq).imp_left (cl hq)
  · intro ph r n hr att gt q hq
    have dead := (i.sound.lost q hq).2
    rcases mv.cases hr with ⟨rfl, rfl⟩ | ⟨_, hr⟩
    · exact (e1 ph att gt q hq).imp_right (cl dead)
    · exact (i.ends.mourn ph _ n hr att gt q hq).imp_right (cl dead)
  · intro ph r n hr rep q hq
    have dead := (i.sound.lost q hq).2
    rw [ac.reports] at rep
    rcases List.mem_append.1 rep with rep | old
    · have := mem_told rep
      dsimp only at this; subst this
      exact cl dead (e2 ph _ rep rfl q hq)
    · rcases mv.cases hr with ⟨rfl, rfl⟩ | ⟨_, hr⟩
      · exact cl dead (i.ends.staged ph _ m mv.was old q hq)
      · exact cl dead (i.ends.staged ph _ n hr old q hq)
  · intro ph
    simp only [mv.dead]
    refine (i.ends.drained ph).imp_right fun old => ?_
    intro r n hr att gt
    rcases mv.cases hr with ⟨rfl, rfl⟩ | ⟨_, hr⟩
    · rcases e3 ph att gt with h | ⟨h1, h2, h3⟩
      · exact h
      · have := old _ m mv.was h1 h2
        simpa only [Member.busy, ej, h3] using this
    · exact old _ n hr att gt
  · intro ph
    refine (i.ends.arming ph).imp (st _) ?_
    rintro ⟨q, hq, rep, idle⟩
    refine ⟨q, hq, ?_, ?_⟩
    · rw [ac.reports, List.mem_append]
      rintro (x | x)
      · have := mem_told x
        dsimp only at this; subst this
        exact (e4 ph (idle m mv.was)).2 _ x rfl
      · exact rep x
    · intro n hn
      rcases mv.cases hn with ⟨rfl, rfl⟩ | ⟨_, hn⟩
      · exact (e4 ph (idle m mv.was)).1
      · exact idle n hn
  · exact fun ph => st _ (i.ends.still ph)

end

theorem told_mourn (p : Nat) (l : List Nat) : told p (l.map .mourn) = [] ∧ asks p (l.map .mourn) = [] := by
  induction l with
  | nil => simp [told, asks]
  | cons x l ih => simpa [told, asks] using ih
theorem sent_mourn (p to : Nat) (l : List Nat) : sent p to (l.map .mourn) = [] := by
  induction l with
  | nil => rfl
  | cons x l ih => simpa [sent] using ih

/-- What holds of one process, looked at once more after a change of a few of its fields. -/
local syntax "check_fine" : tactic
set_option hygiene false in
macro_rules | `(tactic| check_fine) => `(tactic| (
  clear turn same skip
  constructor <;> dsimp only [World.act, told, List.cons_append, List.nil_append, Member.reset] <;> first
    | assumption
    | (intro a' r x
       have := f10 a' r
       cases r <;> simp only [List.mem_cons, Prod.mk.injEq, Means] at * <;> grind)
    | grind [Means, Fits]))

/-- An order arrives, perhaps late, perhaps once more. -/
theorem inv_hear {P w p m a t ws pe lo o} (i : Inv P w) (h : w.procs p = some m) (said : .order p a t ws pe lo o ∈ w.orders) :
    Inv P (w.act p p w.wire (m.hear a t ws pe lo o)) := by
  have ok := i.sound.orders _ said
  simp only [OrderOk] at ok
  have fm := i.fine h
  have turn := fun (m' : Member) (l : List Act) (a : m'.jobs = m.jobs) (b : m'.next = m.next) (c : sent p p l = []) (v : m'.version = m.version) =>
    inv_turn (w' := w.act p p w.wire (m', l)) i ⟨⟨h, rfl, rfl, rfl, rfl, i.work.elim fun _ k => k.live h⟩, rfl, rfl, rfl, rfl⟩ a b (by simp [World.act, c]) (.inl v)
  have same : ∀ l, sent p p l = [] → told p l = [] → (∀ x ∈ asks p l, x.2.2 = .convert → x.2.1 = m.attempt ∧ (m.attempt = w.c.attempt → w.c.phase ≠ .staging ∧ w.c.phase ≠ .closing)) →
      Inv P (w.act p p w.wire (m, l)) := by
    intro l s t d
    refine turn _ _ rfl rfl s rfl ?_ (by simp [t]) d ?_ (by simp [t]) ?_ ?_
    · exact ⟨fm.me, fm.member, fm.att, fm.data, fm.version, fm.switched, fm.early, fm.arming, fm.sure, fm.asked, fm.order, fm.late, by simpa [World.act, t] using fm.reports, by simpa [World.act, t] using fm.back⟩
    · exact fun ph at_ gt => i.ends.mourn ph p m h at_ gt
    · intro _ x y; exact .inr ⟨x, y, rfl⟩
    · simp [t]
  have skip := same [] rfl rfl (by simp [asks])
  obtain ⟨f0, f00, f8, f1, f7, f5, f2, f3, f4, f6, f9, f12, f10, f11⟩ := fm
  cases o <;> simp only [Member.hear] <;> split <;> try exact skip
  · -- stage
    rename_i c
    obtain ⟨c1, c2⟩ := c
    have no : ∀ q t ws pe lo, .order q a t ws pe lo .switch ∉ w.orders := by
      intro q t' ws' pe' lo' x
      have := f12 _ _ _ _ _ _ _ _ _ _ x said
      omega
    have tl : told p ((if m.gate = .idle then [] else [.do m.attempt .drop, .open]) ++ .do a .stage :: lo.map .mourn) = [] := by
      split <;> simp [told, told_mourn]
    have al : ∀ x ∈ asks p ((if m.gate = .idle then [] else [.do m.attempt .drop, .open]) ++ .do a .stage :: lo.map .mourn), x.2.2 ≠ .convert := by
      split <;> simp [asks, told_mourn]
    refine turn _ _ rfl rfl (by split <;> simp [sent, sent_mourn]) rfl ?_ (by simp [tl]) (fun x hx e => absurd e (al x hx)) ?_ (by simp [tl]) (by simp) (by grind)
    · constructor <;> dsimp only [World.act]
      · exact f0
      · exact f00
      · exact ok.1
      · grind
      · grind
      · simp
      · simp
      · grind
      · grind
      · simp
      · exact fun q t ws pe lo x => absurd x (no q t ws pe lo)
      · intro a' q t' ws' pe' lo' x1 x2 x3 x4 x y
        have := f12 _ _ _ _ _ _ _ _ _ _ x y
        omega
      · rw [tl]
        intro a' r x
        have := f10 a' r x
        exact ⟨by omega, by omega⟩
      · simp
    · intro ph e _ q hq
      left; dsimp only; rw [(ok.2 e).2.1 ph]; exact hq
  · -- close
    rename_i c
    obtain ⟨c1, rfl⟩ := c
    unfold Member.settle
    split
    · rename_i z
      refine turn _ _ rfl rfl rfl rfl ?_ (by simp [told]) (by simp [asks]) (by simp) (by simp [told]) (fun _ _ _ => .inl z.2) (by simp [c1])
      check_fine
    · refine turn _ _ rfl rfl rfl rfl ?_ (by simp [told]) (by simp [asks]) (by simp) (by simp [told]) (by simp) (by simp [c1])
      check_fine
  · -- arm
    rename_i c
    obtain ⟨c1, rfl⟩ := c
    refine same _ rfl rfl ?_
    simpa [asks, Fits] using fun e => (ok.2 e).2.2
  · -- switch
    rename_i c
    obtain ⟨c1, rfl, c3⟩ := c
    have sw := f9 _ _ _ _ _ said
    refine turn _ _ rfl rfl rfl rfl ?_ (by simp [told]) (by simp [asks]) (by simp [c1]) (by simp [told]) (by simp [c1]) (by simp [c1])
    check_fine
  · -- release
    rename_i c
    obtain ⟨c1, rfl⟩ := c
    refine turn _ _ rfl rfl rfl rfl ?_ (by simp [told]) (by simp [asks]) (by simp [Member.reset]) (by simp [told]) (by simp [Member.reset]) (by simp [c1])
    check_fine
  · -- retire
    exact same _ rfl rfl (by simp [asks])
  · -- abort
    rename_i c
    obtain ⟨c1, c2, rfl⟩ := c
    refine turn _ _ rfl rfl rfl rfl ?_ (by simp [told]) (by simp [asks]) (by simp [Member.reset]) (by simp [told]) (by simp [Member.reset]) (by simp [Member.reset, told])
    check_fine

/-- The host answers. -/
theorem inv_did {P w p m a d ok} (i : Inv P w) (h : w.procs p = some m) (asked : (p, a, d) ∈ w.deeds) : Inv P (w.act p p w.wire (m.did a d ok)) := by
  have fm := i.fine h
  have turn := fun (m' : Member) (l : List Act) (a : m'.jobs = m.jobs) (b : m'.next = m.next) (c : sent p p l = []) =>
    inv_turn (w' := w.act p p w.wire (m', l)) i ⟨⟨h, rfl, rfl, rfl, rfl, i.work.elim fun _ k => k.live h⟩, rfl, rfl, rfl, rfl⟩ a b (by simp [World.act, c])
  have same : ∀ l, sent p p l = [] → (∀ x ∈ told p l, x = (p, m.attempt, .retired) ∧ m.gate = .idle) → asks p l = [] → Inv P (w.act p p w.wire (m, l)) := by
    intro l s t d
    have rp : ∀ a r, (p, a, r) ∈ told p l ++ w.reports → (p, a, r) ∈ w.reports ∨ (a = m.attempt ∧ r = .retired) := by
      intro a r x
      rcases List.mem_append.1 x with x | x
      · have := (t _ x).1; grind
      · exact .inl x
    refine turn _ _ rfl rfl s (.inl rfl) ?_ (by grind) (by simp [d]) ?_ (by grind) ?_ (by grind)
    · refine ⟨fm.me, fm.member, fm.att, fm.data, fm.version, fm.switched, fm.early, fm.arming, fm.sure, fm.asked, fm.order, fm.late, ?_, ?_⟩
      · intro a r x
        rcases rp a r x with x | ⟨x, y⟩
        · exact fm.reports a r x
        · rw [x, y]; simp [Means]
      · intro r x
        rcases rp _ r x with x | ⟨x, y⟩
        · exact fm.back r x
        · rw [y]; simp
    · exact fun ph at_ gt => i.ends.mourn ph p m h at_ gt
    · intro _ x y; exact .inr ⟨x, y, rfl⟩
  have skip := same [] rfl (by simp [told]) rfl
  have log := i.log
  obtain ⟨f0, f00, f8, f1, f7, f5, f2, f3, f4, f6, f9, f12, f10, f11⟩ := fm
  have back : m.attempt = a → (m.gate = .staged ∨ m.gate = .drained) → Inv P (w.act p p w.wire (m.reset, [.tell a (.refused 2), .do a .drop, .open])) := by
    rintro rfl c
    refine turn _ _ rfl rfl rfl (.inl rfl) ?_ (by simp [told]) (by simp [asks]) (by simp [Member.reset]) (by simp [told]) (by simp [Member.reset]) (by simp [Member.reset, told])
    check_fine
  unfold Member.did
  split
  · exact skip
  rename_i e
  have e : m.attempt = a := by simpa using e
  split
  · -- made ready
    rename_i c
    split
    · subst e
      by_cases z : m.mourns = []
      · rw [if_pos z]
        refine turn _ _ rfl rfl rfl (.inl rfl) ?_ (by simp [told]) (by simp [asks]) ?_ ?_ (by simp [c]) (by simp [c])
        · check_fine
        · exact fun ph at_ gt => i.ends.mourn ph p m h at_ gt
        · intro ph x hx ex q hq
          simp only [told, List.mem_cons, List.not_mem_nil, or_false] at hx
          rw [hx] at ex
          have := i.ends.mourn ph p m h (by simpa using ex) c q hq
          simpa [z] using this
      · rw [if_neg z]
        refine turn _ _ rfl rfl rfl (.inl rfl) ?_ (by simp [told]) (by simp [asks]) ?_ (by simp [told]) (by simp [c]) (by simp [c])
        · check_fine
        · exact fun ph at_ gt => i.ends.mourn ph p m h at_ gt
    · exact back e (.inl c)
  · -- converted
    rename_i c
    split
    · have d := i.sound.deeds _ _ asked
      have no : ∀ q t ws pe lo, .order q a t ws pe lo .switch ∉ w.orders := by
        intro q t ws pe lo x
        have := f9 q t ws pe lo (e ▸ x)
        grind
      subst e
      refine turn _ _ rfl rfl rfl (.inl rfl) ?_ (by simpa [told] using d.2) (by simp [asks]) (by simp) (by simp [told]) (by simp) (by simp [c])
      check_fine
    · exact back e (.inr c)
  · -- put in place
    rename_i c
    subst e
    split
    · exact skip
    rename_i as
    obtain ⟨_, e, ph⟩ := f6 (by simpa using as)
    split
    · obtain ⟨tv, _⟩ := f1 e (by simp [ph]) (by simp [c])
      have tv : m.target = w.c.version := tv.trans (i.sound.after (.inl ph))
      refine turn _ _ rfl rfl rfl (.inr ?_) ?_ (by simp [told]) (by simp [asks]) (by simp) (by simp [told]) (by simp) (by simp [c])
      · obtain ⟨f, wk⟩ := i.work
        refine ⟨?_, ?_, log.all⟩
        · intro q n hq j hj
          simp only [World.act] at hq ⊢
          split at hq
          · cases hq
            dsimp only at hj ⊢
            rw [tv, ← bridge (P := P) (m := m) f7 wk.homeS (wk.homeJ h j hj) fun _ => (i.ends.still (.inr (.inr ph))).1 p m h j hj]
            exact log.jobs h j hj
          · exact log.jobs hq j hj
        · intro q t ht live
          refine log.tickets q t ht fun z => live ?_
          simp only [World.act]
          split
          · rename_i x; rw [x, h] at z; cases z
          · exact z
      · check_fine
    · refine turn _ _ rfl rfl rfl (.inl rfl) ?_ (by simp [told]) (by simp [asks]) (by simp [c]) (by simp [told]) (by simp [c]) (by simp [c])
      check_fine
  · -- let go
    rename_i c
    subst e
    split
    · exact same _ rfl (by simp [told, c]) rfl
    · exact skip
  · exact skip

end Midair
