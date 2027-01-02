import Midair.Each
/-!
# An update is safe, whatever happens

`System.lean` says what an application is and what a host is assumed to do. `Each.lean` shows that whatever one process does, a certain list of facts
(`Inv`) goes on to hold. Here the same is shown for the one that decides, and for a process that dies. What follows from it is at the end:

* `one_version`: all that is ever done for something that came in, in any process, is as it is in one single version.
* `switch_after_all`, `disk_only_forward`: no process switches before the decision is on the disk, and it is not on the disk before every process that
  runs has promised it. It never changes back.
* `nothing_between`: what has to wait does not begin again before every process runs the new version.
* `active_is_true`, `deferred_is_true`: an update is never said to be done when it is not, and never said to be put off when something changed.

`Run.lean` has a whole update that really happens, so that none of this is true only because nothing can. Nothing is proven here about how long an update takes,
or that one ever succeeds.
-/
namespace Midair

section
variable {P : Program} {w : World}

theorem gone_loose (m : Member) (k : Nat) : ∀ j ∈ (m.gone k).1.jobs, ∀ x, j.parent = some x → x.1 = k → j.loose = true := by
  intro j hj x hx e
  simp only [Member.gone, settle_jobs, Member.loosen, List.mem_filter, List.mem_map] at hj
  obtain ⟨⟨_, ⟨j0, _, rfl⟩, rfl⟩, _⟩ := hj
  dsimp only at hx ⊢
  simp [hx, e]

/-- Whatever goes on in the work of a process, all of it still holds. -/
theorem inv_work {p to m m' l wire} {k : Option Nat} (i : Inv P w) (h : w.procs p = some m) (to_ : to ∈ w.started) (cm : Calm p k m m' l)
    (g : Went (fun q => w.procs q ≠ none) (fun q => k = some q) p to m m' w.wire (sent p to l ++ wire))
    (kc : ∀ q, k = some q → w.procs q = none ∧ Clean (w.act p to wire (m', l)) p q) : Inv P (w.act p to wire (m', l)) :=
  inv_calm i ⟨⟨h, rfl, rfl, rfl, rfl, to_⟩, rfl, rfl, rfl, rfl⟩ g cm kc

theorem inv_gone {p m k} (i : Inv P w) (h : w.procs p = some m) (dead : w.procs k = none) (no : ∀ t, .ticket p t ∈ w.wire → t.parent.1 ≠ k) :
    Inv P (w.act p p w.wire (m.gone k)) := by
  obtain ⟨f, wk⟩ := i.work
  have g := went_gone (live := fun q => w.procs q ≠ none) (p := p) p (w := w.wire) (wk.once h) (wk.old h) (k := k) (by simp [dead])
  refine inv_work (k := some k) i h (wk.live h) (calm_gone m k) ?_ ?_
  · have e : (fun q => some k = some q) = (· = k) := by funext q; simp [eq_comm]
    rw [e]; exact g
  · rintro q e; cases e
    refine ⟨dead, ?_, ?_⟩
    · intro n hn
      simp only [World.act, if_true] at hn
      cases hn; exact gone_loose m k
    · intro t ht
      rcases g.tickets p t ht with ht | ⟨_, j, _, rfl⟩
      · exact no t ht
      · rintro rfl; rw [h] at dead; cases dead

/-- A process dies. -/
theorem inv_die (i : Inv P w) (p : Nat) : Inv P { w with procs := fun q => if q = p then none else w.procs q } := by
  obtain ⟨f, wk⟩ := i.work
  have sub : ∀ {q n}, (if q = p then none else w.procs q) = some n → w.procs q = some n := by intro q n; split <;> simp
  have some_ : ∀ {q}, (if q = p then none else w.procs q) ≠ none → w.procs q ≠ none := by intro q; split <;> simp
  have hm : ∀ {h n}, Home w.procs w.started f h n → Home (fun q => if q = p then none else w.procs q) w.started f h n := fun ⟨a, b, c⟩ => ⟨a, b, fun m x => c m (sub x)⟩
  have cl : ∀ {r q}, Clean w r q → Clean { w with procs := fun q => if q = p then none else w.procs q } r q := fun ⟨a, b⟩ => ⟨fun m x => a m (sub x), b⟩
  have st : ∀ {ws}, Still w ws → Still { w with procs := fun q => if q = p then none else w.procs q } ws := fun ⟨a, b⟩ => ⟨fun q m x => a q m (sub x), fun q t x y => b q t x (some_ y)⟩
  have gone : ∀ {q}, (if q = p then none else w.procs q) = none → w.procs q = none ∨ q = p ∧ ∃ m, w.procs p = some m := by
    intro q h
    by_cases e : q = p
    · subst e; cases h : w.procs q <;> simp
    · simp [e] at h; exact .inl h
  refine ⟨⟨f, ?_⟩, ?_, ?_, ?_, ?_⟩
  · refine ⟨fun x => wk.live (sub x), fun x => wk.once (sub x), fun x => wk.old (sub x), fun x y => wk.tie (sub x) (sub y), ?_, fun x => wk.endsJ (sub x), fun x => wk.deep (sub x), wk.endsT, wk.endsO,
      fun x j hj => hm (wk.homeJ (sub x) j hj), fun q t ht => hm (wk.homeT q t ht), fun s hs => hm (wk.homeS s hs)⟩
    intro q r j x d n hk hn
    refine wk.kin (p := q) ?_ (sub hn)
    rcases hk with ⟨a, ha, b⟩ | ⟨a, b⟩
    · exact .inl ⟨a, sub ha, b⟩
    · exact .inr ⟨some_ a, b⟩
  · exact ⟨fun x => i.log.jobs (sub x), fun q t ht x => i.log.tickets q t ht (some_ x), i.log.all⟩
  · intro q m x
    have fm := i.fine (sub x)
    exact ⟨fm.me, fm.member, fm.att, fm.data, fm.version, fm.switched, fm.early, fm.arming, fm.sure, fm.asked, fm.order, fm.late, fm.reports, fm.back⟩
  · have o := i.sound
    exact ⟨o.orders, o.known, o.reports, o.deeds, o.members, o.waits, o.outside, fun q hq => ⟨(o.lost q hq).1, by dsimp only; split; rfl; exact (o.lost q hq).2⟩,
      o.closing, o.waiting, o.good, o.after, o.disk⟩
  · have e := i.ends
    refine ⟨?_, ?_, ?_, ?_, ?_, fun ph => st (e.still ph)⟩
    · intro r q m hr hq
      rcases gone hq with h | ⟨rfl, n, h⟩
      · exact (e.lost r q m (sub hr) h).imp_left cl
      · exact .inr (.inl (i.fine h).member)
    · exact fun ph r m hr a b q hq => (e.mourn ph r m (sub hr) a b q hq).imp_right cl
    · exact fun ph r m hr a q hq => cl (e.staged ph r m (sub hr) a q hq)
    · intro ph
      refine (e.drained ph).imp ?_ fun h r m hr => h r m (sub hr)
      rintro ⟨q, hq, dead⟩
      exact ⟨q, hq, by dsimp only; split; rfl; exact dead⟩
    · intro ph
      refine (e.arming ph).imp st ?_
      rintro ⟨q, hq, a, b⟩
      exact ⟨q, hq, a, fun m hm => b m (sub hm)⟩

/-- Something never arrives. -/
theorem inv_lose (i : Inv P w) (x : Wire) : Inv P { w with wire := w.wire.erase x } := by
  obtain ⟨f, wk⟩ := i.work
  have sub : ∀ {y}, y ∈ w.wire.erase x → y ∈ w.wire := List.mem_of_mem_erase
  have less : ∀ p q s, ties (w.wire.erase x) p q s ≤ ties w.wire p q s := fun p q s => List.erase_sublist.countP_le
  have cl : ∀ {r q}, Clean w r q → Clean { w with wire := w.wire.erase x } r q := fun ⟨a, b⟩ => ⟨a, fun t h => b t (sub h)⟩
  have st : ∀ {ws}, Still w ws → Still { w with wire := w.wire.erase x } ws := fun ⟨a, b⟩ => ⟨a, fun q t h => b q t (sub h)⟩
  refine ⟨⟨f, ?_⟩, ?_, ?_, ?_, ?_⟩
  · refine ⟨wk.live, wk.once, wk.old, ?_, ?_, wk.endsJ, wk.deep, fun q t h => wk.endsT q t (sub h), fun a b c h => wk.endsO a b c (sub h), wk.homeJ,
      fun q t h => wk.homeT q t (sub h), wk.homeS⟩
    · intro p q m n hp hq s
      have := wk.tie hp hq s
      have := less p q s
      dsimp only; omega
    · intro q r j y d n hk hn
      refine wk.kin (p := q) ?_ hn
      exact hk.imp_right fun ⟨a, t, ht, b⟩ => ⟨a, t, sub ht, b⟩
  · exact ⟨i.log.jobs, fun q t h => i.log.tickets q t (sub h), i.log.all⟩
  · intro q m x
    have fm := i.fine x
    exact ⟨fm.me, fm.member, fm.att, fm.data, fm.version, fm.switched, fm.early, fm.arming, fm.sure, fm.asked, fm.order, fm.late, fm.reports, fm.back⟩
  · have o := i.sound
    exact ⟨o.orders, o.known, o.reports, o.deeds, o.members, o.waits, o.outside, o.lost, o.closing, o.waiting, o.good, o.after, o.disk⟩
  · have e := i.ends
    exact ⟨fun p q m a b => (e.lost p q m a b).imp_left cl, fun ph p m a b c q d => (e.mourn ph p m a b c q d).imp_right cl, fun ph p m a b q c => cl (e.staged ph p m a b q c),
      e.drained, fun ph => (e.arming ph).imp_left st, fun ph => st (e.still ph)⟩

/-- Work reads something. -/
theorem inv_read {p m j u} (i : Inv P w) (h : w.procs p = some m) (hj : j ∈ m.jobs) (may : P.uses m.version j.name u) :
    Inv P { w with seen := ⟨j.home, j.name, u, m.version⟩ :: w.seen } := by
  obtain ⟨f, wk⟩ := i.work
  have hs : ∀ s ∈ ⟨j.home, j.name, u, m.version⟩ :: w.seen, Home w.procs w.started f s.home s.name := by
    intro s hs
    rcases List.mem_cons.1 hs with rfl | hs
    · exact wk.homeJ h j hj
    · exact wk.homeS s hs
  have own : Told P (⟨j.home, j.name, u, m.version⟩ :: w.seen) m.version j.home := by
    intro s hs e
    rcases List.mem_cons.1 hs with rfl | hs
    · exact ⟨may, rfl⟩
    · exact i.log.jobs h j hj s hs e
  have other : ∀ {v h1}, h1 ≠ j.home → Told P w.seen v h1 → Told P (⟨j.home, j.name, u, m.version⟩ :: w.seen) v h1 := by
    intro v h1 ne t s hs e
    rcases List.mem_cons.1 hs with rfl | hs
    · exact absurd e.symm ne
    · exact t s hs e
  have mid : Told P (⟨j.home, j.name, u, m.version⟩ :: w.seen) w.c.version j.home :=
    (bridge (w := { w with seen := ⟨j.home, j.name, u, m.version⟩ :: w.seen }) (i.fine h).version hs (wk.homeJ h j hj)
      fun sw => (i.ends.still (.inr (.inr sw))).1 p m h j hj).1 own
  refine ⟨⟨f, ?_⟩, ?_, ?_, ?_, ?_⟩
  · exact ⟨wk.live, wk.once, wk.old, wk.tie, wk.kin, wk.endsJ, wk.deep, wk.endsT, wk.endsO, wk.homeJ, wk.homeT, hs⟩
  · refine ⟨?_, ?_, ?_⟩
    · intro q n hn k hk
      by_cases e : k.home = j.home
      · refine (bridge (w := { w with seen := ⟨j.home, j.name, u, m.version⟩ :: w.seen }) (i.fine hn).version hs (wk.homeJ hn k hk)
          fun sw => (i.ends.still (.inr (.inr sw))).1 q n hn k hk).2 ?_
        rw [e]; exact mid
      · exact other e (i.log.jobs hn k hk)
    · intro q t ht live
      by_cases e : t.home = j.home
      · dsimp only; rw [e]; exact mid
      · exact other e (i.log.tickets q t ht live)
    · intro h1
      by_cases e : h1 = j.home
      · exact .inr ⟨_, List.mem_cons_self, e.symm, by rw [e]; exact own⟩
      · rcases i.log.all h1 with no | ⟨s, hs, e', t⟩
        · refine .inl fun s hs => ?_
          rcases List.mem_cons.1 hs with rfl | hs
          · exact fun z => e z.symm
          · exact no s hs
        · exact .inr ⟨s, List.mem_cons_of_mem _ hs, e', other e t⟩
  · intro q n x
    have fm := i.fine x
    exact ⟨fm.me, fm.member, fm.att, fm.data, fm.version, fm.switched, fm.early, fm.arming, fm.sure, fm.asked, fm.order, fm.late, fm.reports, fm.back⟩
  · have o := i.sound
    exact ⟨o.orders, o.known, o.reports, o.deeds, o.members, o.waits, o.outside, o.lost, o.closing, o.waiting, o.good, o.after, o.disk⟩
  · have e := i.ends
    exact ⟨e.lost, e.mourn, e.staged, e.drained, e.arming, e.still⟩

theorem inv_write {v} (i : Inv P w) (ph : w.c.phase = .storing) (o : .store w.c.attempt v ∈ w.orders) : Inv P { w with disk := v } := by
  have tv : v = w.c.target := (i.sound.orders _ o).2 rfl (by simp [ph])
  obtain ⟨f, wk⟩ := i.work
  refine ⟨⟨f, ?_⟩, ?_, ?_, ?_, ?_⟩
  · exact ⟨wk.live, wk.once, wk.old, wk.tie, wk.kin, wk.endsJ, wk.deep, wk.endsT, wk.endsO, wk.homeJ, wk.homeT, wk.homeS⟩
  · exact ⟨i.log.jobs, i.log.tickets, i.log.all⟩
  · intro q n x
    have fm := i.fine x
    exact ⟨fm.me, fm.member, fm.att, fm.data, fm.version, fm.switched, fm.early, fm.arming, fm.sure, fm.asked, fm.order, fm.late, fm.reports, fm.back⟩
  · have o := i.sound
    exact ⟨o.orders, o.known, o.reports, o.deeds, o.members, o.waits, o.outside, o.lost, o.closing, o.waiting, o.good, o.after, .inr ⟨.inl ph, tv⟩⟩
  · have e := i.ends
    exact ⟨e.lost, e.mourn, e.staged, e.drained, e.arming, e.still⟩

end

/-! ## What the one that decides does -/

theorem admitted_append (a b : List Command) : admitted (a ++ b) = admitted a ++ admitted b := by
  induction a with
  | nil => rfl
  | cons x l ih => cases x <;> simp [admitted, ih]
theorem admitted_say (c : Coord) (o : Order) (l : List Nat) : admitted (l.map (c.say o)) = [] := by
  induction l with
  | nil => rfl
  | cons x l ih => simpa [admitted, Coord.say] using ih
theorem admitted_admit (l : List Nat) (v : Name) : admitted (l.map (.admit · v)) = l.map (·, v) := by
  induction l with
  | nil => rfl
  | cons x l ih => simpa [admitted] using ih

def newcomer (P : Program) (v : Name) (q : Nat) : Member := { me := q, version := v, patient := P.patient q }

theorem letIn_all (P : Program) (v : Name) (l : List Nat) (w : World) : (w.letIn P (l.map (·, v))).c = w.c ∧ (w.letIn P (l.map (·, v))).orders = w.orders ∧
    (w.letIn P (l.map (·, v))).reports = w.reports ∧ (w.letIn P (l.map (·, v))).deeds = w.deeds ∧ (w.letIn P (l.map (·, v))).wire = w.wire ∧
    (w.letIn P (l.map (·, v))).disk = w.disk ∧ (w.letIn P (l.map (·, v))).seen = w.seen ∧
    (∀ q, q ∈ (w.letIn P (l.map (·, v))).started ↔ q ∈ l ∨ q ∈ w.started) ∧
    (∀ q, (w.letIn P (l.map (·, v))).procs q = if q ∈ l then some (newcomer P v q) else w.procs q) := by
  induction l generalizing w with
  | nil => simp [World.letIn]
  | cons x l ih =>
    simp only [List.map_cons, World.letIn]
    obtain ⟨a1, a2, a3, a4, a5, a6, a7, a8, a9⟩ := ih { w with procs := fun q => if q = x then some { me := x, version := v, patient := P.patient x } else w.procs q, started := x :: w.started }
    refine ⟨a1, a2, a3, a4, a5, a6, a7, ?_, ?_⟩
    · intro q; rw [a8]; simp only [List.mem_cons]; grind
    · intro q; rw [a9]; simp only [List.mem_cons, newcomer]; grind

/-- The one that decides did something, and let in the processes in `k`. -/
structure Decided (P : Program) (w w' : World) (c : Coord) (l : List Command) (k : List Nat) : Prop where
  now : w'.c = c
  orders : w'.orders = l ++ w.orders
  reports : w'.reports = w.reports
  deeds : w'.deeds = w.deeds
  wire : w'.wire = w.wire
  disk : w'.disk = w.disk
  seen : w'.seen = w.seen
  started : ∀ q, q ∈ w'.started ↔ q ∈ k ∨ q ∈ w.started
  procs : ∀ q, w'.procs q = if q ∈ k then some (newcomer P c.version q) else w.procs q

theorem decided_of (P : Program) (w : World) (c : Coord) (l : List Command) (k : List Nat) (h : admitted l = k.map (·, c.version)) : Decided P w (w.decide P (c, l)) c l k := by
  unfold World.decide
  dsimp only
  rw [h]
  obtain ⟨a1, a2, a3, a4, a5, a6, a7, a8, a9⟩ := letIn_all P c.version k { w with c := c, orders := l ++ w.orders }
  exact ⟨a1, a2, a3, a4, a5, a6, a7, a8, a9⟩

section
variable {P : Program} {w w' : World} {c : Coord} {l : List Command} {k : List Nat} (i : Inv P w) (d : Decided P w w' c l k) (new : ∀ q ∈ k, q ∉ w.started)
include i d new

omit i new in
theorem was {q m} (h : w'.procs q = some m) : q ∈ k ∧ m = newcomer P c.version q ∨ w.procs q = some m := by
  rw [d.procs] at h
  split at h
  · cases h; exact .inl ⟨by assumption, rfl⟩
  · exact .inr h
theorem stays {q m} (h : w.procs q = some m) : w'.procs q = some m := by
  rw [d.procs, if_neg]
  · exact h
  · obtain ⟨f, wk⟩ := i.work
    exact fun x => new q x (wk.live h)
omit i new in
theorem gone_was {q} (h : w'.procs q = none) : w.procs q = none := by
  rw [d.procs] at h; split at h
  · cases h
  · exact h
omit i new in
theorem clean_decide {r q} (h : Clean w r q) : Clean w' r q := by
  refine ⟨fun m hm j hj => ?_, by rw [d.wire]; exact h.2⟩
  rcases was d hm with ⟨_, rfl⟩ | hm
  · simp [newcomer] at hj
  · exact h.1 m hm j hj
theorem clean_new {r q} (h : r ∈ k) : Clean w' r q := by
  obtain ⟨f, wk⟩ := i.work
  refine ⟨fun m hm j hj => ?_, ?_⟩
  · rw [d.procs, if_pos h] at hm; cases hm
    simp [newcomer] at hj
  · rw [d.wire]
    intro t ht
    exact absurd (wk.endsT r t ht).1 (new r h)
theorem still_decide {ws} (h : Still w ws) : Still w' ws := by
  obtain ⟨f, wk⟩ := i.work
  refine ⟨fun q m hm j hj => ?_, fun q t ht live => ?_⟩
  · rcases was d hm with ⟨_, rfl⟩ | hm
    · simp [newcomer] at hj
    · exact h.1 q m hm j hj
  · rw [d.wire] at ht
    refine h.2 q t ht fun z => live ?_
    rw [d.procs, if_neg, z]
    exact fun x => new q x (wk.endsT q t ht).1

/-- Work goes on as it was. -/
theorem work_decide : ∃ f, Work w' f := by
  obtain ⟨f, wk⟩ := i.work
  have wa := fun {q m} => was (q := q) (m := m) d
  have hm : ∀ {h n}, Home w.procs w.started f h n → Home w'.procs w'.started f h n := by
    rintro h n ⟨a, b, c⟩
    refine ⟨a, (d.started _).2 (.inr b), fun m x => ?_⟩
    rcases wa x with ⟨x, _⟩ | x
    · exact absurd b (new _ x)
    · exact c m x
  refine ⟨f, ?_⟩
  constructor
  · intro q m x
    rw [d.started]
    exact (wa x).imp (·.1) wk.live
  · intro q m x
    rcases wa x with ⟨_, rfl⟩ | x
    · simp [newcomer]
    · exact wk.once x
  · intro q m x
    rcases wa x with ⟨_, rfl⟩ | x
    · simp [newcomer]
    · exact wk.old x
  · intro r q m n hr hq s
    rw [d.wire]
    rcases wa hr with ⟨nr, rfl⟩ | hr
    · have : ties w.wire r q s = 0 := by
        apply Classical.byContradiction
        intro z
        obtain ⟨x, hx, e⟩ := List.countP_pos_iff.1 (Nat.pos_of_ne_zero z)
        cases x <;> simp only [Wire.ties, decide_eq_true_eq] at e
        · exact new r nr (e.1 ▸ (wk.endsT _ _ hx).1)
        · exact new r nr (e.1 ▸ (wk.endsO _ _ _ hx).1)
      simp [newcomer, kids, this]
    · rcases wa hq with ⟨nq, rfl⟩ | hq
      · have a : ties w.wire r q s = 0 := by
          apply Classical.byContradiction
          intro z
          obtain ⟨x, hx, e⟩ := List.countP_pos_iff.1 (Nat.pos_of_ne_zero z)
          cases x <;> simp only [Wire.ties, decide_eq_true_eq] at e
          · have := (wk.endsT _ _ hx).2
            rw [e.2] at this; exact new q nq this
          · exact new q nq (e.2.1 ▸ (wk.endsO _ _ _ hx).2)
        have b : kids m.jobs q s = 0 := by
          apply Classical.byContradiction
          intro z
          obtain ⟨x, hx, e⟩ := List.countP_pos_iff.1 (Nat.pos_of_ne_zero z)
          exact new q nq (wk.endsJ hr x hx _ (by simpa using e))
        omega
      · exact wk.tie hr hq s
  · intro r q s x y n hk hq j hj e
    rcases wa hq with ⟨_, rfl⟩ | hq
    · simp [newcomer] at hj
    · refine wk.kin (p := r) ?_ hq j hj e
      rcases hk with ⟨m, hm, z⟩ | ⟨live, t, ht, z⟩
      · rcases wa hm with ⟨_, rfl⟩ | hm
        · simp [newcomer] at z
        · exact .inl ⟨m, hm, z⟩
      · rw [d.wire] at ht
        refine .inr ⟨fun z => live ?_, t, ht, z⟩
        rw [d.procs, if_neg, z]
        exact fun x => new r x (wk.endsT r t ht).1
  · intro q m hq j hj x hx
    rw [d.started]
    rcases wa hq with ⟨_, rfl⟩ | hq
    · simp [newcomer] at hj
    · exact .inr (wk.endsJ hq j hj x hx)
  · intro q m hq j hj x hx
    rcases wa hq with ⟨_, rfl⟩ | hq
    · simp [newcomer] at hj
    · exact wk.deep hq j hj x hx
  · intro q t ht
    rw [d.wire] at ht
    simp only [d.started]
    exact ⟨.inr (wk.endsT q t ht).1, .inr (wk.endsT q t ht).2⟩
  · intro b q s ht
    rw [d.wire] at ht
    simp only [d.started]
    exact ⟨.inr (wk.endsO b q s ht).1, .inr (wk.endsO b q s ht).2⟩
  · intro q m hq j hj
    rcases wa hq with ⟨_, rfl⟩ | hq
    · simp [newcomer] at hj
    · exact hm (wk.homeJ hq j hj)
  · intro q t ht
    rw [d.wire] at ht
    exact hm (wk.homeT q t ht)
  · intro s hs
    rw [d.seen] at hs
    exact hm (wk.homeS s hs)

theorem log_decide (v : c.version = w.c.version ∨ Still w w.c.waits ∧ Good P w.c.version c.version w.c.waits) : Log P w' := by
  obtain ⟨f, wk⟩ := i.work
  refine ⟨?_, ?_, by rw [d.seen]; exact i.log.all⟩
  · intro q m hq j hj
    rw [d.seen]
    rcases was d hq with ⟨_, rfl⟩ | hq
    · simp [newcomer] at hj
    · exact i.log.jobs hq j hj
  · intro q t ht live
    rw [d.wire] at ht
    have live : w.procs q ≠ none := by
      refine fun z => live ?_
      rw [d.procs, if_neg, z]
      exact fun x => new q x (wk.endsT q t ht).1
    have old := i.log.tickets q t ht live
    rw [d.seen, d.now]
    rcases v with v | ⟨s, g⟩
    · rw [v]; exact old
    · refine old.swap g fun s' hs e => ?_
      have a := (wk.homeS s' hs).1
      have b := (wk.homeT q t ht).1
      rw [e] at a; rw [← a, b]; exact s.2 q t ht live

end

/-- All that is left to show when nobody is let in. -/
theorem inv_step {P w c l} (i : Inv P w) (none_ : admitted l = []) (v : c.version = w.c.version ∨ Still w w.c.waits ∧ Good P w.c.version c.version w.c.waits)
    (fine : ∀ p m, w.procs p = some m → Fine P w p m → Fine P { w with c := c, orders := l ++ w.orders } p m)
    (sound : Sound P w → Sound P { w with c := c, orders := l ++ w.orders })
    (ends : Ends w → Ends { w with c := c, orders := l ++ w.orders }) : Inv P (w.decide P (c, l)) := by
  have d := decided_of P w c l [] (by simpa using none_)
  have e : w.decide P (c, l) = { w with c := c, orders := l ++ w.orders } := by simp [World.decide, none_, World.letIn]
  have a := work_decide i d (by simp)
  have b := log_decide i d (by simp) v
  rw [e] at a b ⊢
  exact ⟨a, b, fun {p m} h => fine p m h (i.fine h), sound i.sound, ends i.ends⟩

/-- What the one that decides says in one go: one order to some processes, and words that are not for a process. -/
def Says (c : Coord) (o : Order) (ms : List Nat) (l : List Command) : Prop :=
  ∀ x ∈ l, (∃ p ∈ ms, x = c.say o p) ∨ ((∀ p a t ws pe lo o, x ≠ .order p a t ws pe lo o) ∧ ∀ a v, x = .store a v → a = c.attempt ∧ v = c.target)

theorem Says.order {c o ms l p a t ws pe lo o'} (s : Says c o ms l) (h : .order p a t ws pe lo o' ∈ l) :
    p ∈ ms ∧ a = c.attempt ∧ t = c.target ∧ ws = c.waits ∧ lo = c.lost ∧ o' = o := by
  rcases s _ h with ⟨q, hq, e⟩ | ⟨e, _⟩
  · simp only [Coord.say, Command.order.injEq] at e
    obtain ⟨rfl, rfl, rfl, rfl, _, rfl, rfl⟩ := e
    exact ⟨hq, rfl, rfl, rfl, rfl, rfl⟩
  · exact absurd rfl (e p a t ws pe lo o')

theorem Says.cons {c o ms l x} (s : Says c o ms l) (h : ∀ p a t ws pe lo o, x ≠ .order p a t ws pe lo o) (h' : ∀ a v, x = .store a v → a = c.attempt ∧ v = c.target) : Says c o ms (x :: l) := by
  intro y hy
  rcases List.mem_cons.1 hy with rfl | hy
  · exact .inr ⟨h, h'⟩
  · exact s y hy

theorem says_tell (c : Coord) (o : Order) : Says c o c.members (c.tell o) := by
  intro x hx
  obtain ⟨p, hp, rfl⟩ := List.mem_map.1 hx
  exact .inl ⟨p, hp, rfl⟩
theorem says_none (c : Coord) (o : Order) : Says c o [] [] := by intro x hx; cases hx

/-- Everything that was ordered still fits when the next thing is said. -/
theorem orders_step {P} {w : World} {c c0 : Coord} {o ms l} (s : Sound P w) (sy : Says c0 o ms l)
    (same : c0.attempt = c.attempt ∧ (c.phase ≠ .idle → c0.target = c.target ∧ c0.waits = c.waits) ∧ (c.phase = .staging → c0.lost = c.lost))
    (new : Fits c.phase o) (st : c.phase = .staging → c.attempt ≠ w.c.attempt) (old : w.c.attempt < c.attempt ∨
      w.c.attempt = c.attempt ∧ (c.phase ≠ .idle → w.c.phase ≠ .idle ∧ c.target = w.c.target ∧ c.waits = w.c.waits) ∧ ∀ o, Fits w.c.phase o → Fits c.phase o) :
    ∀ x ∈ l ++ w.orders, OrderOk c x := by
  intro x hx
  rcases List.mem_append.1 hx with hx | hx
  · obtain ⟨a1, a2, a3⟩ := same
    rcases sy x hx with ⟨q, hq, rfl⟩ | ⟨e, e'⟩
    · exact ⟨by omega, fun _ => ⟨a2, a3, new⟩⟩
    · cases x <;> simp only [OrderOk]
      · exact absurd rfl (e _ _ _ _ _ _ _)
      · obtain ⟨rfl, rfl⟩ := e' _ _ rfl
        exact ⟨by omega, fun _ z => (a2 z).1⟩
  · have := s.orders x hx
    cases x <;> simp only [OrderOk] at this ⊢
    · refine ⟨by omega, fun e => ?_⟩
      obtain ⟨a, b, c'⟩ := old.resolve_left (by omega)
      obtain ⟨t1, t2, t3⟩ := this.2 (by omega)
      refine ⟨fun z => ?_, fun z => absurd a.symm (st z), c' _ t3⟩
      obtain ⟨b1, b2, b3⟩ := b z
      rw [b2, b3]; exact t1 b1
    · refine ⟨by omega, fun e z => ?_⟩
      obtain ⟨a, b, c'⟩ := old.resolve_left (by omega)
      obtain ⟨b1, b2, b3⟩ := b z
      rw [b2]; exact this.2 (by omega) b1

/-- The phase goes on with the same attempt, the same processes and the same plan. -/
structure Next (w : World) (c : Coord) : Prop where
  attempt : c.attempt = w.c.attempt
  target : c.target = w.c.target
  waits : c.waits = w.c.waits
  members : c.members = w.c.members
  outside : c.outside = w.c.outside
  idle : w.c.phase ≠ .idle
  staging : c.phase ≠ .staging

theorem sound_next {P} {w : World} {c : Coord} {o l} (n : Next w c) (s : Sound P w) (sy : Says w.c o w.c.members l) (new : Fits c.phase o) (fits : ∀ o, Fits w.c.phase o → Fits c.phase o)
    (lost : ∀ q ∈ c.lost, q ∈ w.c.lost) (closing : c.phase = .closing → c.lost = [] ∧ w.c.phase = .staging)
    (waiting : c.waiting = c.members ∨ c.phase.answer = none ∧ c.waiting = w.c.waiting)
    (good : c.phase.open ∨ c.phase = .storing ∨ c.phase = .unsure → c.version = w.c.version ∧ (w.c.phase.open ∨ w.c.phase = .storing ∨ w.c.phase = .unsure))
    (after : c.phase = .switching ∨ c.phase = .releasing ∨ c.phase = .retiring → c.target = c.version)
    (disk : w.disk = c.version ∨ (c.phase = .storing ∨ c.phase = .unsure) ∧ w.disk = c.target) : Sound P { w with c := c, orders := l ++ w.orders } := by
  obtain ⟨n1, n2, n3, n4, n5, n6, n7⟩ := n
  constructor <;> dsimp only
  · exact orders_step s sy ⟨n1.symm, fun _ => ⟨n2.symm, n3.symm⟩, fun h => absurd h n7⟩ new (fun h => absurd h n7) (.inr ⟨n1.symm, fun _ => ⟨n6, n2, n3⟩, fits⟩)
  · intro p a t ws pe lo o' h
    rcases List.mem_append.1 h with h | h
    · have := (sy.order h).1
      exact s.members p this
    · exact s.known _ _ _ _ _ _ _ h
  · intro p a r h
    have := s.reports p a r h
    rw [n1]
    refine ⟨this.1, this.2.1, fun e1 e2 => ⟨n7, fun e3 => ?_⟩⟩
    exact (this.2.2 e1 e2).1 (closing e3).2
  · intro p a h
    have := s.deeds p a h
    rw [n1]
    refine ⟨this.1, fun e1 => ⟨n7, fun e3 => ?_⟩⟩
    exact (this.2 e1).1 (closing e3).2
  · rw [n4]; exact s.members
  · rcases waiting with h | ⟨_, h⟩
    · rw [h]; exact fun _ h => h
    · rw [h, n4]; exact s.waits
  · rw [n5]; exact s.outside
  · exact fun q hq => s.lost q (lost q hq)
  · exact fun h => (closing h).1
  · intro p hp nw r hr
    rcases waiting with h | ⟨h, _⟩
    · exact absurd (h ▸ hp) nw
    · rw [h] at hr; cases hr
  · intro h
    obtain ⟨a, b⟩ := good h
    rw [n2, n3, a]; exact s.good b
  · exact after
  · exact disk

/-- Everybody has answered. -/
theorem answered {P w p m r} (i : Inv P w) (e : w.c.waiting = []) (a : w.c.phase.answer = some r) (h : w.procs p = some m) :
    (p, w.c.attempt, r) ∈ w.reports ∧ m.attempt = w.c.attempt ∧ Means m.gate r := by
  have fm := i.fine h
  have := i.sound.waiting p fm.member (by simp [e]) r a
  have b := fm.reports _ _ this
  have c := fm.att
  exact ⟨this, by omega, b.2 (by omega)⟩

theorem Gate.any (g : Gate) : g = .idle ∨ g = .staged ∨ g = .closing ∨ g = .drained ∨ g = .promised ∨ g = .switched := by cases g <;> simp

local syntax "fine_next" : tactic
set_option hygiene false in
macro_rules | `(tactic| fine_next) => `(tactic| (
  have gs := m.gate.any
  constructor <;> dsimp only <;> first
    | assumption
    | (intro _ _ _ _ _ x; rcases List.mem_append.1 x with x | x
       · have := sy.order x; grind
       · have := f9 _ _ _ _ _ x; grind)
    | (intro _ _ _ _ _ _ _ _ _ _ x y; rcases List.mem_append.1 x with x | x <;> rcases List.mem_append.1 y with y | y
       · have := sy.order x; have := sy.order y; grind
       · have := sy.order x; grind
       · have := sy.order y; grind
       · exact f12 _ _ _ _ _ _ _ _ _ _ x y)
    | grind [Means, Fits]))

section
variable {P : Program} {w : World} (i : Inv P w) (e : w.c.waiting = [])
include i e

theorem inv_closing (ph : w.c.phase = .staging) : Inv P (w.decide P w.c.advance) := by
  simp only [Coord.advance, e, ph]
  have sy := (says_tell w.c .close).cons (x := .watch w.c.attempt .closing) (by simp) (by simp)
  refine inv_step i (by simpa [admitted] using admitted_say _ _ _) (.inl rfl) ?_ ?_ ?_
  · intro p m h fm
    obtain ⟨_, at_, me⟩ := answered i e (by rw [ph]; rfl) h
    obtain ⟨f0, f00, f8, f1, f7, f5, f2, f3, f4, f6, f9, f12, f10, f11⟩ := fm
    fine_next
  · intro s
    refine sound_next (o := .close) ⟨rfl, rfl, rfl, rfl, rfl, by simp [ph], by simp⟩ s sy (by simp [Fits]) ?_ (by simp) (by simp [ph]) (.inl rfl) ?_ (by simp) ?_
    · intro o; rw [ph]; cases o <;> simp [Fits]
    · simp [ph, Phase.open]
    · have := s.disk; simpa [ph] using this
  · intro en
    refine ⟨?_, by simp, by simp, ?_, by simp, by simp⟩
    · intro r q m hr hq
      rcases en.lost r q m hr hq with h | h | h
      · exact .inl h
      · exact .inr (.inl h)
      · exact .inl (en.staged ph r m hr (answered i e (by rw [ph]; rfl) hr).1 q h)
    · intro _
      refine .inr fun p m h a b => ?_
      have := ((i.fine h).early a).1 ph
      grind

omit i e in
/-- Whoever works for somebody is known there. -/
theorem kid_parent {f p m q n s x d} (wk : Work w f) (h : w.procs p = some m) (hq : w.procs q = some n) (hk : Kid w p q s x d) :
    ∃ k ∈ n.jobs, k.id = s ∧ k.name = x ∧ k.depth = d := by
  have : 0 < outs n.jobs s p := by
    have := wk.tie h hq s
    rcases hk with ⟨a, ha, j, hj, e1, _, _⟩ | ⟨_, t, ht, e1, _, _⟩
    · rw [h] at ha; cases ha
      have := kids_pos hj e1
      omega
    · have := ties_pos ht e1
      omega
  obtain ⟨k, hk', e⟩ := outs_pos this
  exact ⟨k, hk', e, wk.kin hk hq k hk' e⟩

/-- Nobody has any work left that has to wait: what it is part of would have to be going on at its home, and then that process would not have said that it is ready. -/
theorem all_still (ph : w.c.phase = .closing) (all : ∀ q ∈ w.c.members, w.procs q ≠ none) (dr : ∀ p m, w.procs p = some m → m.gate = .drained) : Still w w.c.waits := by
  obtain ⟨f, wk⟩ := i.work
  have ans := fun {p m} (h : w.procs p = some m) => answered i e (by rw [ph]; rfl) h
  have wa : ∀ {p m}, w.procs p = some m → m.waits = w.c.waits := fun {p m} h => ((i.fine h).data (ans h).2.1 (by simp [ph]) (by simp [dr p m h])).2
  have idle : ∀ {p m}, w.procs p = some m → ∀ j ∈ m.jobs, j.atHome = true → j.name ∉ w.c.waits := by
    intro p m h j hj home
    rcases i.ends.drained ph with ⟨q, hq, dead⟩ | b
    · exact absurd dead (all q hq)
    · have := b p m h (ans h).2.1 (dr p m h)
      simp only [Member.busy, List.any_eq_false, Bool.and_eq_true, not_and, wa h] at this
      simpa using this j hj home
  have clean : ∀ {p m q}, w.procs p = some m → w.procs q = none → Clean w p q := by
    intro p m q h dead
    rcases i.ends.lost p q m h dead with x | x | x
    · exact x
    · exact absurd dead (all q x)
    · rw [i.sound.closing ph] at x; cases x
  have home : ∀ d p m, w.procs p = some m → ∀ j ∈ m.jobs, j.depth = d → j.name ∉ w.c.waits := by
    intro d
    induction d using Nat.strongRecOn with
    | ind d ih =>
      intro p m h j hj e
      by_cases at_ : j.atHome = true
      · exact idle h j hj at_
      · cases pa : j.parent with
        | none => simp [Job.atHome, pa] at at_
        | some x =>
          cases hq : w.procs x.1 with
          | none =>
            have := (clean h hq).1 m h j hj x pa rfl
            simp [Job.atHome, this] at at_
          | some n =>
            have dp : ∃ d', j.depth = d' + 1 := wk.deep h j hj x pa
            obtain ⟨d', dp⟩ := dp
            obtain ⟨k, hk, _, e2, e3⟩ := kid_parent wk h hq (.inl ⟨m, h, j, hj, pa, rfl, dp⟩)
            rw [← e2]
            exact ih d' (by omega) _ n hq k hk e3
  refine ⟨fun p m h j hj => home _ p m h j hj rfl, ?_⟩
  intro p t ht live
  obtain ⟨m, h⟩ := Option.ne_none_iff_exists'.1 live
  cases hq : w.procs t.parent.1 with
  | none => exact absurd rfl ((clean h hq).2 t ht)
  | some n =>
    obtain ⟨k, hk, _, e, _⟩ := kid_parent wk h hq (.inr ⟨live, t, ht, rfl, rfl, rfl⟩)
    rw [← e]; exact home _ _ n hq k hk rfl

theorem inv_arming (ph : w.c.phase = .closing) : Inv P (w.decide P w.c.advance) := by
  simp only [Coord.advance, e, ph]
  have sy := (says_tell w.c .arm).cons (x := .watch w.c.attempt .arming) (by simp) (by simp)
  refine inv_step i (by simpa [admitted] using admitted_say _ _ _) (.inl rfl) ?_ ?_ ?_
  · intro p m h fm
    obtain ⟨_, at_, me⟩ := answered i e (by rw [ph]; rfl) h
    obtain ⟨f0, f00, f8, f1, f7, f5, f2, f3, f4, f6, f9, f12, f10, f11⟩ := fm
    simp only [Means] at me
    fine_next
  · intro s
    refine sound_next (o := .arm) ⟨rfl, rfl, rfl, rfl, rfl, by simp [ph], by simp⟩ s sy (by simp [Fits]) ?_ (by simp) (by simp) (.inl rfl) ?_ (by simp) ?_
    · intro o; rw [ph]; cases o <;> simp [Fits]
    · simp [ph, Phase.open]
    · have := s.disk; simpa [ph] using this
  · intro en
    refine ⟨en.lost, by simp, by simp, by simp, ?_, by simp⟩
    intro _
    have none_ : ∀ p, (p, w.c.attempt, .armed) ∉ w.reports := fun p x => ((i.sound.reports _ _ _ x).2.2 rfl rfl).2 ph
    by_cases all : ∀ q ∈ w.c.members, w.procs q ≠ none
    · by_cases dr : ∀ p m, w.procs p = some m → m.gate = .drained
      · have := all_still i e ph all dr
        exact .inl this
      · simp only [Classical.not_forall] at dr
        obtain ⟨p, m, h, g⟩ := dr
        refine .inr ⟨p, (i.fine h).member, none_ p, fun n hn => ?_⟩
        rw [show w.procs p = some n from hn] at h; cases h
        obtain ⟨_, at_, me⟩ := answered i e (by rw [ph]; rfl) hn
        have a := ((i.fine hn).early at_).2 ph
        have b := (i.fine hn).switched
        have gs := m.gate.any
        simp only [Means, ph] at me b
        grind
    · simp only [Classical.not_forall] at all
      obtain ⟨q, hq, z⟩ := all
      refine .inr ⟨q, hq, none_ q, fun n hn => ?_⟩
      rw [show w.procs q = some n from hn] at z; simp at z

theorem inv_storing (ph : w.c.phase = .arming) : Inv P (w.decide P w.c.advance) := by
  simp only [Coord.advance, e, ph]
  have sy : Says w.c .retire w.c.members [.store w.c.attempt w.c.target] := by intro x hx; simp at hx; subst hx; exact .inr (by simp)
  refine inv_step i rfl (.inl rfl) ?_ ?_ ?_
  · intro p m h fm
    obtain ⟨z, at_, me⟩ := answered i e (by rw [ph]; rfl) h
    obtain ⟨f0, f00, f8, f1, f7, f5, f2, f3, f4, f6, f9, f12, f10, f11⟩ := fm
    have ba := f11 _ z (.inl rfl)
    simp only [Means] at me
    fine_next
  · intro s
    refine sound_next (o := .retire) ⟨rfl, rfl, rfl, rfl, rfl, by simp [ph], by simp⟩ s sy (by simp [Fits]) ?_ (by simp) (by simp) (.inr ⟨rfl, e.symm⟩) ?_ (by simp) ?_
    · intro o; rw [ph]; cases o <;> simp [Fits]
    · simp [ph, Phase.open]
    · have := s.disk; simp [ph] at this; exact .inl this
  · intro en
    refine ⟨en.lost, by simp, by simp, by simp, by simp, fun _ => ?_⟩
    rcases en.arming ph with h | ⟨q, hq, no, _⟩
    · exact h
    · exact absurd (i.sound.waiting q hq (by simp [e]) _ (by rw [ph]; rfl)) no

theorem inv_releasing (ph : w.c.phase = .switching) : Inv P (w.decide P w.c.advance) := by
  simp only [Coord.advance, e, ph]
  have sy := says_tell w.c .release
  refine inv_step i (admitted_say _ _ _) (.inl rfl) ?_ ?_ ?_
  · intro p m h fm
    obtain ⟨z, at_, me⟩ := answered i e (by rw [ph]; rfl) h
    obtain ⟨f0, f00, f8, f1, f7, f5, f2, f3, f4, f6, f9, f12, f10, f11⟩ := fm
    simp only [Means] at me
    fine_next
  · intro s
    refine sound_next (o := .release) ⟨rfl, rfl, rfl, rfl, rfl, by simp [ph], by simp⟩ s sy (by simp [Fits]) ?_ (by simp) (by simp) (.inl rfl) (by simp [Phase.open]) (fun _ => s.after (.inl ph)) ?_
    · intro o; rw [ph]; cases o <;> simp [Fits]
    · have := s.disk; simp [ph] at this; exact .inl this
  · intro en
    exact ⟨en.lost, by simp, by simp, by simp, by simp, by simp⟩

theorem inv_retiring (ph : w.c.phase = .releasing) : Inv P (w.decide P w.c.advance) := by
  simp only [Coord.advance, e, ph]
  have sy := ((says_tell w.c .retire).cons (x := .watch w.c.attempt .retiring) (by simp) (by simp)).cons (x := .result w.c.attempt .active) (by simp) (by simp)
  refine inv_step i (by simpa [admitted] using admitted_say _ _ _) (.inl rfl) ?_ ?_ ?_
  · intro p m h fm
    obtain ⟨z, at_, me⟩ := answered i e (by rw [ph]; rfl) h
    obtain ⟨f0, f00, f8, f1, f7, f5, f2, f3, f4, f6, f9, f12, f10, f11⟩ := fm
    simp only [Means] at me
    fine_next
  · intro s
    refine sound_next (o := .retire) ⟨rfl, rfl, rfl, rfl, rfl, by simp [ph], by simp⟩ s sy (by simp [Fits]) ?_ (by simp) (by simp) (.inl rfl) (by simp [Phase.open]) (fun _ => s.after (.inr (.inl ph))) ?_
    · intro o; rw [ph]; cases o <;> simp [Fits]
    · have := s.disk; simp [ph] at this; exact .inl this
  · intro en
    exact ⟨en.lost, by simp, by simp, by simp, by simp, by simp⟩

end

section
variable {P : Program} {w : World} (i : Inv P w)
include i

/-- It is over, one way or the other, and whoever waited outside is let in. Or nothing was going on, and somebody comes. -/
theorem inv_idle {c c0 : Coord} {l : List Command} {k : List Nat} {ms : List Nat} (ph : c.phase = .idle) (was_ : w.c.phase ≠ .switching ∧ w.c.phase ≠ .releasing)
    (v : c.version = w.c.version) (at_ : c.attempt = w.c.attempt) (adm : admitted l = k.map (·, c.version)) (new : ∀ q ∈ k, q ∉ w.started)
    (sy : Says c0 .abort ms l) (e0 : c0.attempt = w.c.attempt) (hms : ∀ q ∈ ms, q ∈ w.started)
    (m1 : ∀ p m, w.procs p = some m → p ∈ c.members) (m2 : ∀ q ∈ k, q ∈ c.members) (m3 : ∀ q ∈ c.members, q ∈ k ∨ q ∈ w.started) (m4 : ∀ q ∈ c.waiting, q ∈ c.members)
    (out : ∀ q ∈ c.outside, q ∉ k ∧ q ∉ w.started) (lost : ∀ q ∈ c.lost, q ∈ w.started ∧ w.procs q = none)
    (ends : ∀ p q m, w.procs p = some m → w.procs q = none → Clean w p q ∨ q ∈ c.members ∨ q ∈ c.lost) (disk : w.disk = c.version) : Inv P (w.decide P (c, l)) := by
  have d := decided_of P w c l k adm
  have s := i.sound
  have ord := orders_step (c := c) s sy ⟨e0.trans at_.symm, by simp [ph], by simp [ph]⟩ (by simp [ph, Fits]) (by simp [ph]) (.inr ⟨at_.symm, by simp [ph], by
    obtain ⟨a, b⟩ := was_
    intro o; cases o <;> simp_all [Fits]⟩)
  generalize w.decide P (c, l) = w' at d
  refine ⟨work_decide i d new, log_decide i d new (.inl v), ?_, ?_, ?_⟩
  · intro p m h
    rcases was d h with ⟨hk, rfl⟩ | h
    · have no : ∀ a r, (p, a, r) ∉ w'.reports := by
        intro a r x; rw [d.reports] at x; exact new p hk (s.reports p a r x).1
      constructor <;> (try rw [d.now]) <;> try simp [newcomer, ph]
      · exact m2 p hk
      · intro a q t ws pe lo t' ws' pe' lo' _ y
        rw [d.orders] at y
        rcases List.mem_append.1 y with y | y
        · have := (sy.order y).2.2.2.2.2; cases this
        · exact absurd (s.known _ _ _ _ _ _ _ y) (new p hk)
      · intro a r x; exact absurd x (no a r)
    · obtain ⟨f0, f00, f8, f1, f7, f5, f2, f3, f4, f6, f9, f12, f10, f11⟩ := i.fine h
      obtain ⟨w1, w2⟩ := was_
      constructor <;> (try rw [d.now]) <;> (try rw [d.orders]) <;> (try rw [d.reports]) <;> first
        | assumption
        | exact m1 p m h
        | (intro _ _ _ _ _ x; rcases List.mem_append.1 x with x | x
           · have := sy.order x; grind
           · have := f9 _ _ _ _ _ x; grind)
        | (intro _ _ _ _ _ _ _ _ _ _ x y; rcases List.mem_append.1 x with x | x <;> rcases List.mem_append.1 y with y | y
           · have := sy.order x; grind
           · have := sy.order x; grind
           · have := sy.order y; grind
           · exact f12 _ _ _ _ _ _ _ _ _ _ x y)
        | grind [Means, Fits]
  · constructor <;> (try rw [d.now]) <;> (try simp only [ph, Phase.answer, Phase.open, reduceCtorEq, false_implies, implies_true, ne_eq, not_false_eq_true, and_self, or_self, Bool.false_eq_true])
    · rw [d.orders]; exact ord
    · intro p a t ws pe lo o h
      rw [d.orders] at h
      rw [d.started]
      rcases List.mem_append.1 h with h | h
      · exact .inr (hms p (sy.order h).1)
      · exact .inr (s.known _ _ _ _ _ _ _ h)
    · intro p a r h
      rw [d.reports] at h
      have := s.reports p a r h
      rw [d.started, at_]
      exact ⟨.inr this.1, this.2.1, trivial⟩
    · intro p a h
      rw [d.deeds] at h
      have := s.deeds p a h
      rw [at_]; exact ⟨this.1, trivial⟩
    · intro p h; rw [d.started]; exact m3 p h
    · exact m4
    · intro p h; rw [d.started]; have := out p h; grind
    · intro p h
      have := lost p h
      rw [d.started, d.procs, if_neg]
      · exact ⟨.inr this.1, this.2⟩
      · exact fun x => new p x this.1
    · rw [d.disk]; exact .inl disk
  · refine ⟨?_, ?_, ?_, ?_, ?_, ?_⟩ <;> rw [d.now] <;> try simp [ph]
    intro p q m hp hq
    have hq := gone_was d hq
    by_cases hk : p ∈ k
    · exact .inl (clean_new i d new hk)
    · rcases was d hp with ⟨x, _⟩ | hp
      · exact absurd x hk
      · exact (ends p q m hp hq).imp_left (clean_decide d)

theorem inv_offer {v ws} (ph : w.c.phase = .idle) (ne : v ≠ w.c.version) (good : Good P w.c.version v ws) : Inv P (w.decide P (w.c.step (.offer v ws))) := by
  simp only [Coord.step, ph, ne, ne_eq, not_false_eq_true, and_self, if_true]
  generalize hc : ({ w.c with phase := .staging, target := v, attempt := w.c.attempt + 1, waits := ws, waiting := w.c.members } : Coord) = c
  have sy := (says_tell c .stage).cons (x := .watch (w.c.attempt + 1) .staging) (by simp) (by simp)
  have hc' : c.phase = .staging ∧ c.target = v ∧ c.attempt = w.c.attempt + 1 ∧ c.waits = ws ∧ c.waiting = w.c.members ∧ c.members = w.c.members ∧ c.version = w.c.version ∧
    c.outside = w.c.outside ∧ c.lost = w.c.lost := by subst hc; exact ⟨rfl, rfl, rfl, rfl, rfl, rfl, rfl, rfl, rfl⟩
  clear hc
  obtain ⟨c1, c2, c3, c4, c5, c6, c7, c8, c9⟩ := hc'
  refine inv_step i (by simpa [admitted] using admitted_say _ _ _) (.inl c7) ?_ ?_ ?_
  · intro p m h fm
    obtain ⟨f0, f00, f8, f1, f7, f5, f2, f3, f4, f6, f9, f12, f10, f11⟩ := fm
    have rp := i.sound.reports p
    have od := i.sound.orders
    constructor <;> dsimp only <;> first
      | assumption
      | (intro _ _ _ _ _ x; rcases List.mem_append.1 x with x | x
         · have := sy.order x; grind
         · have := f9 _ _ _ _ _ x; grind)
      | (intro _ _ _ _ _ _ _ _ _ _ x y; rcases List.mem_append.1 x with x | x <;> rcases List.mem_append.1 y with y | y
         · have := sy.order x; grind
         · have := sy.order x; grind
         · have := sy.order y; have := od _ x; simp only [OrderOk] at this; omega
         · exact f12 _ _ _ _ _ _ _ _ _ _ x y)
      | (intro r x; have := (rp _ _ x).2.1; omega)
      | grind [Means, Fits]
  · intro s
    constructor <;> dsimp only
    · exact orders_step (o := .stage) s sy ⟨rfl, fun _ => ⟨rfl, rfl⟩, fun _ => rfl⟩ (by simp [Fits]) (fun _ => by omega) (.inl (by omega))
    · intro p a t ws pe lo o h
      rcases List.mem_append.1 h with h | h
      · exact s.members p (c6 ▸ (sy.order h).1)
      · exact s.known _ _ _ _ _ _ _ h
    · intro p a r h
      have := s.reports p a r h
      exact ⟨this.1, by omega, fun _ => by omega⟩
    · intro p a h
      have := s.deeds p a h
      exact ⟨by omega, fun _ => by omega⟩
    · rw [c6]; exact s.members
    · rw [c5, c6]; exact fun _ h => h
    · rw [c8]; exact s.outside
    · rw [c9]; exact s.lost
    · simp [c1]
    · intro p h h'; rw [c5] at h'; exact absurd (c6 ▸ h) h'
    · intro _; rw [c2, c4, c7]; exact ⟨ne, good⟩
    · simp [c1]
    · have := s.disk; simp [ph] at this; exact .inl (this.trans c7.symm)
  · intro en
    refine ⟨?_, ?_, ?_, ?_, ?_, ?_⟩ <;> dsimp only <;> (try simp [c1])
    · rw [c6, c9]; exact en.lost
    · intro p m h e; have := (i.fine h).att; omega
    · intro p m _ x; have := (i.sound.reports _ _ _ x).2.1; omega

/-- Nothing changes but who is still waited for, and perhaps something is said once more. -/
theorem inv_wait {ws l} (none_ : admitted l = []) (sy : Says w.c .switch w.c.members l ∧ w.c.phase = .switching ∨ Says w.c .retire w.c.members l)
    (sub : ∀ p ∈ ws, p ∈ w.c.members) (wa : ∀ p ∈ w.c.members, p ∉ ws → ∀ r, w.c.phase.answer = some r → (p, w.c.attempt, r) ∈ w.reports) : Inv P (w.decide P ({ w.c with waiting := ws }, l)) := by
  refine inv_step i none_ (.inl rfl) ?_ ?_ ?_
  · intro p m h fm
    obtain ⟨f0, f00, f8, f1, f7, f5, f2, f3, f4, f6, f9, f12, f10, f11⟩ := fm
    refine ⟨f0, f00, f8, f1, f7, f5, f2, f3, f4, f6, ?_, ?_, f10, f11⟩ <;> dsimp only
    · intro _ _ _ _ _ x; rcases List.mem_append.1 x with x | x
      · rcases sy with ⟨sy, ph⟩ | sy
        · have := sy.order x; grind
        · have := sy.order x; grind
      · exact f9 _ _ _ _ _ x
    · intro _ _ _ _ _ _ _ _ _ _ x y
      have y : _ ∈ w.orders := (List.mem_append.1 y).resolve_left fun y => by
        rcases sy with ⟨sy, _⟩ | sy
        · have := sy.order y; grind
        · have := sy.order y; grind
      rcases List.mem_append.1 x with x | x
      · rcases sy with ⟨sy, ph⟩ | sy
        · have := sy.order x; grind
        · have := sy.order x; grind
      · exact f12 _ _ _ _ _ _ _ _ _ _ x y
  · intro s
    refine ⟨?_, ?_, s.reports, s.deeds, s.members, sub, s.outside, s.lost, s.closing, wa, s.good, s.after, s.disk⟩ <;> dsimp only
    · have : ∀ {o}, Says w.c o w.c.members l → Fits w.c.phase o → ∀ x ∈ l ++ w.orders, OrderOk w.c x := by
        intro o sy ft x hx
        rcases List.mem_append.1 hx with hx | hx
        · rcases sy x hx with ⟨q, hq, rfl⟩ | ⟨e, e'⟩
          · exact ⟨Nat.le_refl _, fun _ => ⟨fun _ => ⟨rfl, rfl⟩, fun _ => rfl, ft⟩⟩
          · cases x <;> simp only [OrderOk]
            · exact absurd rfl (e _ _ _ _ _ _ _)
            · obtain ⟨rfl, rfl⟩ := e' _ _ rfl
              simp
        · exact s.orders x hx
      intro x hx
      have : OrderOk w.c x := sy.elim (fun a => this a.1 (by simp [a.2, Fits]) x hx) (fun a => this a (by simp [Fits]) x hx)
      cases x <;> exact this
    · intro p a t ws pe lo o h
      rcases List.mem_append.1 h with h | h
      · exact s.members p (sy.elim (fun a => (a.1.order h).1) fun a => (a.order h).1)
      · exact s.known _ _ _ _ _ _ _ h
  · exact fun en => ⟨en.lost, en.mourn, en.staged, en.drained, en.arming, en.still⟩

theorem inv_skip {l} (none_ : admitted l = []) (sy : Says w.c .retire w.c.members l) : Inv P (w.decide P (w.c, l)) :=
  inv_wait i (ws := w.c.waiting) none_ (.inr sy) i.sound.waits i.sound.waiting

theorem inv_outside {m} (new : m ∉ w.started) : Inv P (w.decide P ({ w.c with outside := w.c.outside ++ [m] }, [])) := by
  refine inv_step i rfl (.inl rfl) ?_ ?_ ?_
  · exact fun p m h fm => ⟨fm.me, fm.member, fm.att, fm.data, fm.version, fm.switched, fm.early, fm.arming, fm.sure, fm.asked, fm.order, fm.late, fm.reports, fm.back⟩
  · intro s
    refine ⟨fun x hx => ?_, s.known, s.reports, s.deeds, s.members, s.waits, ?_, s.lost, s.closing, s.waiting, s.good, s.after, s.disk⟩
    · have := s.orders x hx
      cases x <;> exact this
    · intro q hq
      rcases List.mem_append.1 hq with hq | hq
      · exact s.outside q hq
      · simp at hq; subst hq; exact new
  · exact fun en => ⟨en.lost, en.mourn, en.staged, en.drained, en.arming, en.still⟩

/-- A process is gone, and that does not end anything. -/
theorem inv_leave {m} (dead : w.procs m = none) (go : ¬(w.c.phase.open = true ∧ m ∈ w.c.members)) :
    Inv P (w.decide P ({ w.c with
      members := w.c.members.filter (· != m)
      waiting := w.c.waiting.filter (· != m)
      outside := w.c.outside.filter (· != m)
      lost := if m ∈ w.c.members then m :: w.c.lost else w.c.lost }, [])) := by
  refine inv_step i rfl (.inl rfl) ?_ ?_ ?_
  · intro p n h fm
    refine ⟨fm.me, ?_, fm.att, fm.data, fm.version, fm.switched, fm.early, fm.arming, fm.sure, fm.asked, fm.order, fm.late, fm.reports, fm.back⟩
    simp only [List.mem_filter, bne_iff_ne, ne_eq]
    exact ⟨fm.member, fun e => by rw [← e, h] at dead; cases dead⟩
  · intro s
    refine ⟨fun x hx => ?_, s.known, s.reports, s.deeds, ?_, ?_, ?_, ?_, ?_, ?_, s.good, s.after, s.disk⟩ <;> dsimp only
    · have := s.orders x hx
      cases x <;> try exact this
      refine ⟨this.1, fun e => ⟨(this.2 e).1, fun ph => ?_, (this.2 e).2.2⟩⟩
      dsimp only at ph ⊢
      rw [if_neg (fun h => go ⟨by rw [ph]; rfl, h⟩)]
      exact (this.2 e).2.1 ph
    · exact fun q hq => s.members q (List.mem_filter.1 hq).1
    · intro q hq
      obtain ⟨a, b⟩ := List.mem_filter.1 hq
      exact List.mem_filter.2 ⟨s.waits q a, b⟩
    · exact fun q hq => s.outside q (List.mem_filter.1 hq).1
    · intro q hq
      split at hq
      · rename_i h
        rcases List.mem_cons.1 hq with rfl | hq
        · exact ⟨s.members _ h, dead⟩
        · exact s.lost q hq
      · exact s.lost q hq
    · intro ph
      rw [if_neg (fun h => go ⟨by rw [ph]; rfl, h⟩)]
      exact s.closing ph
    · intro q hq nw r hr
      simp only [List.mem_filter, bne_iff_ne, ne_eq, not_and, Decidable.not_not] at hq nw
      exact s.waiting q hq.1 (fun z => hq.2 (nw z)) r hr
  · intro en
    have open_ : w.c.phase.open = true → m ∉ w.c.members := fun a b => go ⟨a, b⟩
    refine ⟨?_, ?_, ?_, ?_, ?_, en.still⟩ <;> dsimp only
    · intro p q n hp hq
      rcases en.lost p q n hp hq with h | h | h
      · exact .inl h
      · by_cases e : q = m
        · subst e; exact .inr (.inr (by simp [h]))
        · exact .inr (.inl (by simp [h, e]))
      · exact .inr (.inr (by split <;> simp [h]))
    · intro ph
      rw [if_neg (open_ (by rw [ph]; rfl))]
      exact en.mourn ph
    · intro ph
      rw [if_neg (open_ (by rw [ph]; rfl))]
      exact en.staged ph
    · intro ph
      refine (en.drained ph).imp_left ?_
      rintro ⟨q, hq, z⟩
      exact ⟨q, by simp only [List.mem_filter, bne_iff_ne, ne_eq]; exact ⟨hq, fun e => open_ (by rw [ph]; rfl) (e ▸ hq)⟩, z⟩
    · intro ph
      refine (en.arming ph).imp_right ?_
      rintro ⟨q, hq, z⟩
      exact ⟨q, by simp only [List.mem_filter, bne_iff_ne, ne_eq]; exact ⟨hq, fun e => open_ (by rw [ph]; rfl) (e ▸ hq)⟩, z⟩

theorem inv_unsure (ph : w.c.phase = .storing) : Inv P (w.decide P ({ w.c with phase := .unsure }, [.look w.c.attempt])) := by
  have sy : Says w.c .retire w.c.members [.look w.c.attempt] := by intro x hx; simp at hx; subst hx; exact .inr (by simp)
  refine inv_step i rfl (.inl rfl) ?_ ?_ ?_
  · intro p m h fm
    obtain ⟨f0, f00, f8, f1, f7, f5, f2, f3, f4, f6, f9, f12, f10, f11⟩ := fm
    fine_next
  · intro s
    refine sound_next (o := .retire) ⟨rfl, rfl, rfl, rfl, rfl, by simp [ph], by simp⟩ s sy (by simp [Fits]) ?_ (by simp) (by simp) (.inr ⟨rfl, rfl⟩) ?_ (by simp) ?_
    · intro o; rw [ph]; cases o <;> simp [Fits]
    · simp [ph]
    · exact s.disk.imp_right fun h => ⟨.inr rfl, h.2⟩
  · intro en
    exact ⟨en.lost, by simp, by simp, by simp, by simp, fun _ => en.still (.inl ph)⟩

/-- It is written. -/
theorem inv_decided (ph : w.c.phase = .storing ∨ w.c.phase = .unsure) (disk : w.disk = w.c.target) : Inv P (w.decide P w.c.decided) := by
  have sy := says_tell w.c .switch
  have st := i.ends.still (ph.imp_right .inl)
  have gd := (i.sound.good (.inr ph)).2
  refine inv_step i (admitted_say _ _ _) (.inr ⟨st, gd⟩) ?_ ?_ ?_
  · intro p m h fm
    obtain ⟨f0, f00, f8, f1, f7, f5, f2, f3, f4, f6, f9, f12, f10, f11⟩ := fm
    have at_ := (f4 (ph.imp_right .inl)).1
    have gt : m.gate = .promised := by have := (f4 (ph.imp_right .inl)).2; grind
    have v : m.version = w.c.version := by grind
    have vn : Good P m.version w.c.target w.c.waits := by rw [v]; exact gd
    fine_next
  · intro s
    refine sound_next (o := .switch) ⟨rfl, rfl, rfl, rfl, rfl, by rcases ph with h | h <;> simp [h], by simp⟩ s sy (by simp [Fits]) ?_ (by simp) (by simp) (.inl rfl) (by simp [Phase.open]) (by simp) (.inl disk)
    intro o; rcases ph with h | h <;> rw [h] <;> cases o <;> simp [Fits]
  · intro en
    exact ⟨en.lost, by simp, by simp, by simp, by simp, fun _ => st⟩

/-- It is given up. `c` is what the one that decides knows by now: somebody may have come or gone. -/
theorem inv_abort {c : Coord} {why : Nat} {who : Option Nat} (ph : w.c.phase.open = true ∨ w.c.phase = .storing ∨ w.c.phase = .unsure) (disk : w.disk = w.c.version)
    (v : c.version = w.c.version) (at_ : c.attempt = w.c.attempt)
    (m1 : ∀ p m, w.procs p = some m → p ∈ c.members) (m3 : ∀ q ∈ c.members, q ∈ w.started)
    (out : ∀ q ∈ c.outside, q ∉ w.started) (lost : ∀ q ∈ c.lost, q ∈ w.started ∧ w.procs q = none)
    (ends : ∀ p q m, w.procs p = some m → w.procs q = none → Clean w p q ∨ q ∈ c.members ∨ q ∈ c.lost) : Inv P (w.decide P (c.abort why who)) := by
  refine inv_idle i (k := c.outside) (c0 := c) (ms := c.members) rfl ?_ v at_ ?_ out ?_ at_ m3 ?_ ?_ ?_ (by simp) (by simp) lost ?_ (by rw [disk]; exact v.symm)
  · rcases ph with h | h | h
    · constructor <;> intro e <;> rw [e] at h <;> cases h
    · simp [h]
    · simp [h]
  · simp [Coord.tell, admitted_append, admitted_say, admitted, admitted_admit]
  · intro x hx
    rcases List.mem_append.1 hx with hx | hx
    · exact says_tell c .abort x hx
    · rcases List.mem_cons.1 hx with rfl | hx
      · exact .inr (by simp)
      · obtain ⟨q, _, rfl⟩ := List.mem_map.1 hx
        exact .inr (by simp)
  · exact fun p m h => List.mem_append_left _ (m1 p m h)
  · exact fun q h => List.mem_append_right _ h
  · intro q h
    rcases List.mem_append.1 h with h | h
    · exact .inr (m3 q h)
    · exact .inl h
  · exact fun p q m a b => (ends p q m a b).imp_right (.imp_left (List.mem_append_left _))

theorem inv_abort_same {why : Nat} {who : Option Nat} (ph : w.c.phase.open = true ∨ w.c.phase = .storing ∨ w.c.phase = .unsure) (disk : w.disk = w.c.version) :
    Inv P (w.decide P (w.c.abort why who)) :=
  inv_abort i ph disk rfl rfl (fun _ _ h => (i.fine h).member) i.sound.members i.sound.outside i.sound.lost i.ends.lost

/-- It is over, and nothing of the old version is left. -/
theorem inv_rest {l : List Command} (ph : w.c.phase = .retiring) (h : l = [] ∨ l = [.result w.c.attempt .complete]) : Inv P (w.decide P (w.c.rest.1, l ++ w.c.rest.2)) := by
  have s := i.sound
  refine inv_idle i (k := w.c.outside) (c0 := w.c) (ms := []) rfl (by simp [ph]) rfl rfl ?_ s.outside ?_ rfl (by simp) ?_ ?_ ?_ (by simp [Coord.rest]) (by simp [Coord.rest]) s.lost ?_ ?_
  · rcases h with rfl | rfl <;> simp [Coord.rest, admitted, admitted_admit]
  · intro x hx
    refine .inr ?_
    rcases List.mem_append.1 hx with hx | hx
    · rcases h with rfl | rfl <;> simp at hx
      subst hx; simp
    · obtain ⟨q, _, rfl⟩ := List.mem_map.1 hx
      simp
  · exact fun p m h => List.mem_append_left _ (i.fine h).member
  · exact fun q h => List.mem_append_right _ h
  · intro q h
    rcases List.mem_append.1 h with h | h
    · exact .inr (s.members q h)
    · exact .inl h
  · exact fun p q m a b => (i.ends.lost p q m a b).imp_right (.imp_left (List.mem_append_left _))
  · have := s.disk; simpa [ph] using this

theorem inv_advance : Inv P (w.decide P w.c.advance) := by
  have skip : Inv P (w.decide P (w.c, [])) := inv_skip i rfl (by intro x hx; cases hx)
  by_cases e : w.c.waiting = []
  · match ph : w.c.phase with
    | .staging => exact inv_closing i e ph
    | .closing => exact inv_arming i e ph
    | .arming => exact inv_storing i e ph
    | .switching => exact inv_releasing i e ph
    | .releasing => exact inv_retiring i e ph
    | .retiring =>
      have := inv_rest i (l := [.result w.c.attempt .complete]) ph (.inr rfl)
      simpa [Coord.advance, e, ph] using this
    | .idle | .storing | .unsure => simpa [Coord.advance, e, ph] using skip
  · simpa [Coord.advance, e] using skip

theorem inv_coord {h : Happening} (ok : w.honest P h) : Inv P (w.decide P (w.c.step h)) := by
  have s := i.sound
  have skip : Inv P (w.decide P (w.c, [])) := inv_skip i rfl (by intro x hx; cases hx)
  have early : w.c.phase.open = true → w.disk = w.c.version := by
    intro h; have := s.disk; rcases this with h' | ⟨h' | h', _⟩
    · exact h'
    · rw [h'] at h; cases h
    · rw [h'] at h; cases h
  cases h with
  | offer v ws =>
    by_cases c : w.c.phase = .idle ∧ v ≠ w.c.version
    · exact inv_offer i c.1 c.2 ok
    · simpa only [Coord.step, if_neg c] using skip
  | report m a r =>
    simp only [Coord.step]
    split
    · exact skip
    · rename_i c
      obtain ⟨rfl, c⟩ : a = w.c.attempt ∧ m ∈ w.c.members := by simpa using c
      have wait : ∀ r, (m, w.c.attempt, r) ∈ w.reports → w.c.phase.answer = some r → Inv P (w.decide P ({ w.c with waiting := w.c.waiting.filter (· != m) }, [])) := by
        intro r ok e
        refine inv_wait i rfl (.inr (by intro x hx; cases hx)) (fun p h => s.waits p (List.mem_filter.1 h).1) ?_
        intro p hp nw r' hr
        simp only [List.mem_filter, bne_iff_ne, ne_eq, not_and, Decidable.not_not] at nw
        by_cases h : p ∈ w.c.waiting
        · rw [nw h]; rw [e] at hr; cases hr; exact ok
        · exact s.waiting p hp h r' hr
      split
      · split
        · exact inv_abort_same i (.inl (by assumption)) (early (by assumption))
        · split
          · exact inv_skip i rfl (by intro x hx; simp at hx; subst hx; exact .inr (by simp))
          · exact skip
      · split
        · exact wait _ ok (by assumption)
        · exact skip
  | join m =>
    have new : m ∉ w.started := ok
    simp only [Coord.step]
    split
    · exact skip
    · rename_i c
      split
      · rename_i op
        refine inv_abort i (.inl op) (early op) rfl rfl (fun _ _ h => (i.fine h).member) s.members ?_ s.lost i.ends.lost
        intro q hq
        rcases List.mem_append.1 hq with hq | hq
        · exact s.outside q hq
        · simp at hq; subst hq; exact new
      · split
        · rename_i ph
          refine inv_idle i (k := [m]) (c0 := w.c) (ms := []) ph (by simp [ph]) rfl rfl rfl (by simpa using new) ?_ rfl (by simp) ?_ (by simp) ?_ (fun q h => List.mem_append_left _ (s.waits q h)) ?_ s.lost ?_ ?_
          · intro x hx; simp at hx; subst hx; exact .inr (by simp)
          · exact fun p n h => List.mem_append_left _ (i.fine h).member
          · intro q h
            rcases List.mem_append.1 h with h | h
            · exact .inr (s.members q h)
            · exact .inl h
          · intro q h
            exact ⟨by simp; rintro rfl; exact c (.inr h), s.outside q h⟩
          · exact fun p q m a b => (i.ends.lost p q m a b).imp_right (.imp_left (List.mem_append_left _))
          · have := s.disk; simpa [ph] using this
        · exact inv_outside i new
  | leave m =>
    have dead : w.procs m = none := ok
    simp only [Coord.step]
    split
    · rename_i c
      refine inv_abort i (.inl c.1) (early c.1) rfl rfl ?_ ?_ ?_ ?_ ?_ <;> dsimp only
      · intro p n h
        simp only [List.mem_filter, bne_iff_ne, ne_eq]
        exact ⟨(i.fine h).member, fun e => by rw [← e, h] at dead; cases dead⟩
      · exact fun q hq => s.members q (List.mem_filter.1 hq).1
      · exact fun q hq => s.outside q (List.mem_filter.1 hq).1
      · intro q hq
        rw [if_pos c.2] at hq
        rcases List.mem_cons.1 hq with rfl | hq
        · exact ⟨s.members _ c.2, dead⟩
        · exact s.lost q hq
      · intro p q n hp hq
        rw [if_pos c.2]
        rcases i.ends.lost p q n hp hq with h | h | h
        · exact .inl h
        · by_cases e : q = m
          · subst e; exact .inr (.inr (by simp))
          · exact .inr (.inl (by simp [h, e]))
        · exact .inr (.inr (by simp [h]))
    · exact inv_leave i dead (by assumption)
  | late a p =>
    simp only [Coord.step]
    split
    · rename_i c
      obtain ⟨_, rfl⟩ := c
      split
      · exact inv_abort_same i (.inl (by assumption)) (early (by assumption))
      · split
        · have := inv_rest i (l := []) (by assumption) (.inl rfl)
          simpa using this
        · exact skip
    · exact skip
  | stored a o =>
    simp only [Coord.step]
    split
    · rename_i c
      obtain ⟨rfl, ph⟩ := c
      split
      · exact inv_decided i (.inl ph) (ok.1 rfl)
      · refine inv_abort_same i (.inr (.inl ph)) ?_
        have := ok.2 rfl
        rcases s.disk with h | ⟨_, h⟩
        · exact h
        · exact absurd h this
      · exact inv_unsure i ph
    · exact skip
  | found a v =>
    simp only [Coord.step]
    have ok : v = w.disk := ok
    split
    · rename_i c
      obtain ⟨rfl, ph⟩ := c
      split
      · exact inv_decided i (.inr ph) (by rw [← ok]; assumption)
      · split
        · exact inv_abort_same i (.inr (.inr ph)) (by rw [← ok]; assumption)
        · exact skip
    · exact skip
  | again =>
    simp only [Coord.step]
    split
    · rename_i ph
      refine inv_wait i (ws := w.c.waiting) (admitted_say _ _ _) (.inl ⟨?_, ph⟩) s.waits s.waiting
      intro x hx
      obtain ⟨p, hp, rfl⟩ := List.mem_map.1 hx
      exact .inl ⟨p, s.waits p hp, rfl⟩
    · exact skip

end

/-! ## It holds at the start and after every step -/

theorem inv_first (P : Program) (v : Name) : Inv P (World.first v) := by
  refine ⟨⟨fun _ => [], ?_⟩, ?_, ?_, ?_, ?_⟩
  · constructor <;> simp [World.first]
  · constructor <;> simp [World.first]
  · simp [World.first]
  · constructor <;> simp [World.first, Phase.open]
  · constructor <;> simp [World.first]

theorem inv_all {P w w'} (i : Inv P w) (s : Step P w w') : Inv P w' := by
  obtain ⟨f, wk⟩ := i.work
  cases s with
  | coord h ok => exact inv_coord i ok
  | advance => exact inv_advance i
  | write h v o => exact inv_write i h o
  | die p => exact inv_die i p
  | lose x => exact inv_lose i x
  | begin p m h n => exact inv_work (k := none) i h (wk.live h) (calm_enter m n none false) (went_begin p (wk.once h) (wk.old h) (i.fine h).me n) (by simp)
  | take p m h t o now => exact inv_work (k := none) i h (wk.live h) (calm_take m t) (went_take p (wk.once h) (wk.old h) (i.fine h).me o now) (by simp)
  | more p m h j => exact inv_work (k := none) i h (wk.live h) (calm_more m j) (went_more p (wk.once h) (wk.old h) j) (by simp)
  | can p m h b => exact inv_work (k := none) i h (wk.live h) (calm_rfl rfl rfl rfl rfl rfl rfl rfl rfl rfl rfl) (went_same (wk.once h) (wk.old h) rfl rfl) (by simp)
  | less p m h j => exact inv_work (k := none) i h (wk.live h) (calm_less m j) (went_less p (wk.once h) (wk.old h) j) (by simp)
  | hand p m h j to o => exact inv_work (k := none) i h o (calm_hand m j to) (went_hand to (wk.once h) (wk.old h) (i.fine h).me j) (by simp)
  | over p m h j q o => exact inv_work (k := none) i h (wk.live h) (calm_over m j q) (went_over p (wk.once h) (wk.old h) o) (by simp)
  | gone p m h k dead no no' => exact inv_gone i h dead no
  | hear p m h a t ws pe lo o said => exact inv_hear i h said
  | did p m h a d ok asked => exact inv_did i h asked
  | read p m h j hj u may => exact inv_read i h hj may

theorem Reachable.inv {P v w} (r : Reachable P v w) : Inv P w := by
  induction r with
  | first => exact inv_first P v
  | step _ s i => exact inv_all i s

/-! ## What that means -/

/-- **Each operation sees one version of the application.** Take all that was ever read on behalf of something that came in, in whatever processes, and
however often the version was changed in the meantime. There is one version, in which something was read for it, that explains all of it: every part that was
read is one that it may reach in that version, and was the same as it is in that version. -/
theorem one_version {P v w} (r : Reachable P v w) (home : Nat × Nat) :
    (∀ s ∈ w.seen, s.home ≠ home) ∨
    ∃ s₀ ∈ w.seen, s₀.home = home ∧ ∀ s ∈ w.seen, s.home = home → P.uses s₀.version s.name s.part ∧ P.code s₀.version s.part = P.code s.version s.part :=
  r.inv.log.all home

theorem version_disk {P v w p m} (r : Reachable P v w) (h : w.procs p = some m) : m.version = w.disk ∨
    (w.c.phase = .storing ∨ w.c.phase = .unsure ∨ w.c.phase = .switching) ∧ m.gate = .promised ∧ m.attempt = w.c.attempt ∧ Good P m.version w.disk w.c.waits := by
  have i := r.inv
  have fm := i.fine h
  rcases i.sound.disk with d | ⟨ph, d⟩
  · rw [d]
    exact fm.version.imp_right fun ⟨a, b, c⟩ => ⟨.inr (.inr a), b, (fm.sure (.inr (.inr a))).1, c⟩
  · right
    have ph' : w.c.phase = .storing ∨ w.c.phase = .unsure ∨ w.c.phase = .switching := ph.imp_right .inl
    have su := fm.sure ph'
    have sw := fm.switched
    have gd := (i.sound.good (.inr ph)).2
    have v := fm.version
    refine ⟨ph', by grind, su.1, ?_⟩
    rw [d]
    have : m.version = w.c.version := by grind
    rw [this]; exact gd

/-- **Nothing that has to wait is going on while the processes are not all there yet.** As long as any process runs another version than the one that is
written down, nothing that has to wait is under way in any process, or on its way to one. What does go on finds the same in both versions. -/
theorem nothing_between {P v w p m} (r : Reachable P v w) (h : w.procs p = some m) (other : m.version ≠ w.disk) :
    (∀ q n, w.procs q = some n → ∀ j ∈ n.jobs, j.name ∉ w.c.waits) ∧ (∀ q t, .ticket q t ∈ w.wire → w.procs q ≠ none → t.name ∉ w.c.waits) ∧
    Good P m.version w.disk w.c.waits := by
  obtain ⟨ph, _, _, g⟩ := (version_disk r h).resolve_left other
  have := r.inv.ends.still ph
  exact ⟨this.1, this.2, g⟩

/-- What a step can do to the version of a process. -/
theorem act_version (w : World) (p to : Nat) (wire : List Wire) (r : Member × List Act) {q : Nat} {m m' : Member} (h : w.procs q = some m)
    (h' : (w.act p to wire r).procs q = some m') : m' = m ∨ q = p ∧ m' = r.1 := by
  simp only [World.act] at h'
  split at h'
  · cases h'; exact .inr ⟨by assumption, rfl⟩
  · rw [h] at h'; cases h'; exact .inl rfl

theorem letIn_other (P : Program) (l : List (Nat × Name)) (w : World) : (w.letIn P l).disk = w.disk ∧ ∀ q, (∀ x ∈ l, x.1 ≠ q) → (w.letIn P l).procs q = w.procs q := by
  induction l generalizing w with
  | nil => simp [World.letIn]
  | cons x l ih =>
    obtain ⟨k, v⟩ := x
    simp only [World.letIn]
    obtain ⟨a, b⟩ := ih { w with procs := fun q => if q = k then some { me := k, version := v, patient := P.patient k } else w.procs q, started := k :: w.started }
    refine ⟨a, fun q h => ?_⟩
    rw [b q fun y hy => h y (by simp [hy])]
    have := h (k, v) (by simp)
    simp only
    rw [if_neg fun e => this e.symm]

theorem admitted_abort (c : Coord) (why : Nat) (who : Option Nat) : admitted (c.abort why who).2 = c.outside.map (·, c.version) := by
  simp [Coord.abort, Coord.rest, Coord.tell, admitted_append, admitted_say, admitted, admitted_admit]

/-- Whoever is let in has never run before. -/
theorem admits_new {P w h} (i : Inv P w) (ok : w.honest P h) : (∀ x ∈ admitted (w.c.step h).2, x.1 ∉ w.started) ∧ ∀ x ∈ admitted w.c.advance.2, x.1 ∉ w.started := by
  have out := i.sound.outside
  have o1 : ∀ v : Name, ∀ x ∈ w.c.outside.map (·, v), x.1 ∉ w.started := by
    intro v x hx; obtain ⟨q, hq, rfl⟩ := List.mem_map.1 hx; exact out q hq
  have ab : ∀ why who, ∀ x ∈ admitted (w.c.abort why who).2, x.1 ∉ w.started := by
    intro why who; rw [admitted_abort]; exact o1 _
  have tl : ∀ o, admitted (w.c.tell o) = [] := fun o => admitted_say _ _ _
  constructor
  · cases h with
    | offer v ws => simp only [Coord.step]; split <;> simp [admitted, Coord.tell, admitted_say]
    | report m a r =>
      simp only [Coord.step]
      split
      · simp [admitted]
      · split
        · split
          · exact ab _ _
          · split <;> simp [admitted]
        · split <;> simp [admitted]
    | join m =>
      have new : m ∉ w.started := ok
      simp only [Coord.step]
      split
      · simp [admitted]
      · split
        · rw [admitted_abort]
          intro x hx
          simp only [List.map_append, List.mem_append] at hx
          rcases hx with hx | hx
          · exact o1 _ x hx
          · simp at hx; subst hx; exact new
        · split <;> simp [admitted, new]
    | leave m =>
      simp only [Coord.step]
      split
      · rw [admitted_abort]
        intro x hx
        obtain ⟨q, hq, rfl⟩ := List.mem_map.1 hx
        exact out q (List.mem_filter.1 hq).1
      · simp [admitted]
    | late a p =>
      simp only [Coord.step]
      split
      · split
        · exact ab _ _
        · split
          · simp only [Coord.rest, admitted_admit]; exact o1 _
          · simp [admitted]
      · simp [admitted]
    | stored a o =>
      simp only [Coord.step]
      split
      · split
        · simp [Coord.decided, tl]
        · exact ab _ _
        · simp [admitted]
      · simp [admitted]
    | found a v =>
      simp only [Coord.step]
      split
      · split
        · simp [Coord.decided, tl]
        · split
          · exact ab _ _
          · simp [admitted]
      · simp [admitted]
    | again => simp only [Coord.step]; split <;> simp [admitted, admitted_say]
  · unfold Coord.advance
    split
    · simp [admitted]
    · split <;> simp only [admitted, tl, Coord.rest, admitted_admit] <;> first | exact o1 _ | simp

/-- **The decision is written down before any process switches, and no process switches unless every process that runs has promised it.** -/
theorem switch_after_all {P v w w' p m m'} (r : Reachable P v w) (s : Step P w w') (h : w.procs p = some m) (h' : w'.procs p = some m') (new : m'.version ≠ m.version) :
    m'.version = w.disk ∧ w'.disk = w.disk ∧ w.c.phase = .switching ∧ ∀ q n, w.procs q = some n → n.attempt = w.c.attempt ∧ (n.gate = .promised ∨ n.gate = .switched) := by
  have i := r.inv
  have calm : ∀ {k p0 to wire m0} {r0 : Member × List Act}, w.procs p0 = some m0 → Calm p0 k m0 r0.1 r0.2 → (w.act p0 to wire r0).procs p = some m' → False := by
    intro k p0 to wire m0 r0 h0 c e
    rcases act_version w p0 to wire r0 h e with rfl | ⟨rfl, rfl⟩
    · exact new rfl
    · rw [h] at h0; cases h0; exact new c.version
  obtain ⟨f, wk⟩ := i.work
  have keep : ∀ {r0 : Coord × List Command}, (∀ x ∈ admitted r0.2, x.1 ∉ w.started) → (w.decide P r0).procs p = some m' → m' = m := by
    intro r0 no e
    rw [World.decide, (letIn_other P _ _).2 p fun x hx e => no x hx (e ▸ wk.live h)] at e
    dsimp only at e
    rw [h] at e; cases e; rfl
  cases s with
  | coord hp ok => exact absurd (by rw [keep (admits_new i ok).1 h']) new
  | advance => exact absurd (by rw [keep (admits_new (h := .again) i trivial).2 h']) new
  | write => rw [show w.procs p = some m' from h'] at h; cases h; exact absurd rfl new
  | die q =>
    dsimp only at h'
    split at h'
    · cases h'
    · rw [h] at h'; cases h'; exact absurd rfl new
  | begin p0 m0 h0 n => exact (calm h0 (calm_enter (k := none) m0 n none false) h').elim
  | take p0 m0 h0 t o now => exact (calm h0 (calm_take (k := none) m0 t) h').elim
  | more p0 m0 h0 j => exact (calm h0 (calm_more (k := none) m0 j) h').elim
  | can p0 m0 h0 b => exact (calm h0 (calm_rfl (k := none) rfl rfl rfl rfl rfl rfl rfl rfl rfl rfl) h').elim
  | less p0 m0 h0 j => exact (calm h0 (calm_less (k := none) m0 j) h').elim
  | hand p0 m0 h0 j to o => exact (calm h0 (calm_hand (k := none) m0 j to) h').elim
  | over p0 m0 h0 j q o => exact (calm h0 (calm_over (k := none) m0 j q) h').elim
  | gone p0 m0 h0 k dead no no' => exact (calm h0 (calm_gone m0 k) h').elim
  | read | lose => rw [show w.procs p = some m' from h'] at h; cases h; exact absurd rfl new
  | hear p0 m0 h0 a t ws pe lo o said =>
    rcases act_version w p0 _ _ _ h h' with rfl | ⟨rfl, rfl⟩
    · exact absurd rfl new
    · rw [h] at h0; cases h0
      refine absurd ?_ new
      cases o <;> simp only [Member.step, Member.hear] <;> split <;> (try rfl)
      unfold Member.settle; split <;> rfl
  | did p0 m0 h0 a d ok asked =>
    rcases act_version w p0 _ _ _ h h' with rfl | ⟨rfl, rfl⟩
    · exact absurd rfl new
    · rw [h] at h0; cases h0
      have fm := i.fine h
      revert new
      simp only [Member.step, Member.did]
      split
      · simp
      split
      · split <;> simp [Member.reset]
      · split <;> simp [Member.reset]
      · rename_i e g
        split
        · simp
        · rename_i as
          obtain ⟨_, at_, ph⟩ := fm.asked (by simpa using as)
          split
          · intro _
            have t := (fm.data at_ (by simp [ph]) (by simp [g])).1
            have d := i.sound.disk
            simp only [ph, reduceCtorEq, or_self, false_and, or_false] at d
            exact ⟨by dsimp only; rw [d, t, i.sound.after (.inl ph)], rfl, ph, fun q n hq => (i.fine hq).sure (.inr (.inr ph))⟩
          · simp
      · split <;> simp
      · simp

/-- **What is written never changes back.** It only ever changes in one way: when every process that runs has promised the update, and all of them still run what
had been written until then, it becomes the version that the update is to. -/
theorem disk_only_forward {P v w w'} (r : Reachable P v w) (s : Step P w w') (new : w'.disk ≠ w.disk) :
    w'.disk = w.c.target ∧ w.disk = w.c.version ∧ ∀ p m, w.procs p = some m → m.version = w.disk ∧ m.gate = .promised ∧ m.attempt = w.c.attempt ∧ m.target = w.c.target := by
  have i := r.inv
  have keep : ∀ {r0 : Coord × List Command}, (w.decide P r0).disk = w.disk := fun {r0} => (letIn_other P _ _).1
  cases s with
  | write ph x o =>
    have t : x = w.c.target := (i.sound.orders _ o).2 rfl (by simp [ph])
    subst t
    have d := (i.sound.disk).resolve_right fun z => new z.2.symm
    refine ⟨rfl, d, fun p m h => ?_⟩
    have fm := i.fine h
    have a := fm.sure (.inl ph)
    have b := fm.switched
    have c := fm.version
    have g : m.gate = .promised := by grind
    exact ⟨by rw [d]; grind, g, a.1, (fm.data a.1 (by simp [ph]) (by simp [g])).1⟩
  | coord => exact absurd keep new
  | advance => exact absurd keep new
  | _ => exact absurd rfl new

/-- **An update counts as done only when it is.** When the one that decides says so, every process that runs is in the version that is written down. -/
theorem active_is_true {P v w a} (r : Reachable P v w) (h : .result a .active ∈ w.c.advance.2) :
    w.disk = w.c.target ∧ ∀ p m, w.procs p = some m → m.version = w.c.target := by
  have i := r.inv
  have ph : w.c.phase = .releasing := by
    revert h
    unfold Coord.advance
    split
    · simp
    · split <;> simp_all [Coord.tell, Coord.say, Coord.rest]
  have d := i.sound.disk
  have t := i.sound.after (.inr (.inl ph))
  simp only [ph, reduceCtorEq, or_self, false_and, or_false] at d
  refine ⟨by rw [d, t], fun p m h => ?_⟩
  have v := (i.fine h).version
  simp only [ph, reduceCtorEq, false_and, or_false] at v
  rw [v, t]

/-- **And when it says that an update was put off, nothing was changed.** -/
theorem deferred_is_true {P v w h a why who} (r : Reachable P v w) (ok : w.honest P h) (d : .result a (.deferred why who) ∈ (w.c.step h).2) :
    w.disk = w.c.version ∧ ∀ p m, w.procs p = some m → m.version = w.c.version := by
  have i := r.inv
  have dk := i.sound.disk
  have op : w.c.phase.open = true → w.disk = w.c.version ∧ w.c.phase ≠ .switching := by
    intro h; constructor
    · rcases dk with x | ⟨x | x, _⟩
      · exact x
      · rw [x] at h; cases h
      · rw [x] at h; cases h
    · intro x; rw [x] at h; cases h
  have : w.disk = w.c.version ∧ w.c.phase ≠ .switching := by
    revert d
    cases h with
    | offer => simp only [Coord.step]; split <;> simp [Coord.tell, Coord.say]
    | report m b r =>
      simp only [Coord.step]
      split
      · simp
      · split
        · split
          · exact fun _ => op (by assumption)
          · split <;> simp
        · split <;> simp
    | join =>
      simp only [Coord.step]
      split
      · simp
      · split
        · exact fun _ => op (by assumption)
        · split <;> simp
    | leave =>
      simp only [Coord.step]
      split
      · rename_i c; exact fun _ => op c.1
      · simp
    | late =>
      simp only [Coord.step]
      split
      · split
        · rename_i c o; exact fun _ => op (by rw [← c.2]; exact o)
        · split <;> simp [Coord.rest]
      · simp
    | stored b o =>
      simp only [Coord.step]
      split
      · rename_i c
        split
        · simp [Coord.decided, Coord.tell, Coord.say]
        · exact fun _ => ⟨dk.resolve_right fun z => ok.2 rfl z.2, by simp [c.2]⟩
        · simp
      · simp
    | found b x =>
      simp only [Coord.step]
      split
      · rename_i c
        split
        · simp [Coord.decided, Coord.tell, Coord.say]
        · split
          · rename_i e; exact fun _ => ⟨by rw [← e]; exact Eq.symm ok, by simp [c.2]⟩
          · simp
      · simp
    | again => simp only [Coord.step]; split <;> simp [Coord.say]
  refine ⟨this.1, fun p m h => ?_⟩
  exact (i.fine h).version.resolve_right fun z => this.2 z.1

end Midair
