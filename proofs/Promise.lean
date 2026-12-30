/-!
# The promise

Every piece of work a program does sees one version of the program: the one before an update or the one after it, never a mix.

This file says exactly what that means and proves that midair's rules keep it: for every program, any number of updates, and every
order in which things can happen. Nothing is tried out here. Lean checks every step of the argument.

* A `Place` is anything an update can change: where a function's code is, a constant, the form in which a value is kept.
* `Program` says which version each place holds.
* A `Work` is one thing the program is busy with: a call that is running or paused, a request that is being answered.
-/
namespace Midair

abbrev Place := Nat
abbrev Program := Place → Nat

structure Work where
  /-- What it has read so far: which place, and which version it found there. -/
  used : List (Place × Nat)
  /-- What it may still read. midair takes this from the complete list of steps that can read a place, so it may be too much, never too little. -/
  may : Place → Prop
  /-- Set when it was told to finish on what was there before. It then reads from here instead. -/
  kept : Option Program

structure State where
  now : Program
  /-- Every version the program as a whole has ever been. -/
  past : List Program
  works : List Work

/-- Where a piece of work reads from. -/
def Work.sees (w : Work) (now : Program) : Program := w.kept.getD now

/-- **The promise** for one piece of work: there is one version of the whole program that explains everything it ever read. -/
def Work.whole (w : Work) (s : State) : Prop := ∃ v ∈ s.past, ∀ r ∈ w.used, r.2 = v r.1

/-- An update puts new content into some places and leaves the others alone. -/
def Program.update (p : Program) (changed : Place → Prop) [DecidablePred changed] (new : Program) : Program :=
  fun x => if changed x then new x else p x

/-- **Swap** is allowed for a piece of work if it has not used anything that changes, and nothing that changed before it, or if it will
never use anything that changes again. -/
def Work.ready (w : Work) (now : Program) (changed : Place → Prop) : Prop :=
  (w.kept = none ∧ ∀ r ∈ w.used, r.2 = now r.1 ∧ ¬ changed r.1) ∨ ∀ x, w.may x → ¬ changed x

/-- **Keep**: it finishes on what it has been reading all along. -/
def Work.keep (w : Work) (now : Program) : Work := { w with kept := some (w.sees now) }

/-- Everything that can happen, in any order. -/
inductive Step : State → State → Prop
  /-- New work starts, and may read anything. -/
  | start (s : State) (may : Place → Prop) : Step s { s with works := ⟨[], may, none⟩ :: s.works }
  /-- Some work reads a place that it may read. -/
  | read (s : State) (a b : List Work) (w : Work) (x : Place) (h : s.works = a ++ w :: b) (m : w.may x) :
      Step s { s with works := a ++ { w with used := (x, w.sees s.now x) :: w.used } :: b }
  /-- Some work gets further, so that it may read less than before. -/
  | further (s : State) (a b : List Work) (w : Work) (may : Place → Prop) (h : s.works = a ++ w :: b) (m : ∀ x, may x → w.may x) :
      Step s { s with works := a ++ { w with may := may } :: b }
  /-- Some work is done. -/
  | done (s : State) (a b : List Work) (w : Work) (h : s.works = a ++ w :: b) : Step s { s with works := a ++ b }
  /-- midair updates the program. All work that is not `ready` is kept on what it had. -/
  | update (s : State) (changed : Place → Prop) [DecidablePred changed] (new : Program) (f : Work → Work)
      (rule : ∀ w ∈ s.works, (f w = w ∧ w.ready s.now changed) ∨ f w = w.keep s.now) :
      Step s ⟨s.now.update changed new, s.now.update changed new :: s.past, s.works.map f⟩

inductive Reachable (first : Program) : State → Prop
  | start : Reachable first ⟨first, [first], []⟩
  | step {s t : State} : Reachable first s → Step s t → Reachable first t

/-- What stays true all along: one version explains what was read, and also everything that may still be read. -/
def Work.fine (w : Work) (s : State) : Prop := ∃ v ∈ s.past, (∀ r ∈ w.used, r.2 = v r.1) ∧ ∀ x, w.may x → w.sees s.now x = v x

theorem stays {s t : State} (h : Step s t) (now : s.now ∈ s.past) (all : ∀ w ∈ s.works, w.fine s) :
    t.now ∈ t.past ∧ ∀ w ∈ t.works, w.fine t := by
  cases h with
  | start may =>
    refine ⟨now, fun w hw => ?_⟩
    rcases List.mem_cons.mp hw with rfl | hw
    · exact ⟨s.now, now, fun r hr => absurd hr (by simp), fun _ _ => rfl⟩
    · exact all w hw
  | read a b w x h m =>
    rw [h] at all
    refine ⟨now, fun u hu => ?_⟩
    rcases List.mem_append.mp hu with hu | hu
    · exact all u (List.mem_append.mpr (.inl hu))
    · rcases List.mem_cons.mp hu with rfl | hu
      · obtain ⟨v, hv, hr, hm⟩ := all w (List.mem_append.mpr (.inr (List.mem_cons_self ..)))
        refine ⟨v, hv, fun r hr' => ?_, hm⟩
        rcases List.mem_cons.mp hr' with rfl | hr'
        · exact hm x m
        · exact hr r hr'
      · exact all u (List.mem_append.mpr (.inr (List.mem_cons_of_mem _ hu)))
  | further a b w may h m =>
    rw [h] at all
    refine ⟨now, fun u hu => ?_⟩
    rcases List.mem_append.mp hu with hu | hu
    · exact all u (List.mem_append.mpr (.inl hu))
    · rcases List.mem_cons.mp hu with rfl | hu
      · obtain ⟨v, hv, hr, hm⟩ := all w (List.mem_append.mpr (.inr (List.mem_cons_self ..)))
        exact ⟨v, hv, hr, fun x hx => hm x (m x hx)⟩
      · exact all u (List.mem_append.mpr (.inr (List.mem_cons_of_mem _ hu)))
  | done a b w h =>
    rw [h] at all
    refine ⟨now, fun u hu => ?_⟩
    rcases List.mem_append.mp hu with hu | hu
    · exact all u (List.mem_append.mpr (.inl hu))
    · exact all u (List.mem_append.mpr (.inr (List.mem_cons_of_mem _ hu)))
  | update changed new f rule =>
    refine ⟨List.mem_cons_self .., fun u hu => ?_⟩
    obtain ⟨w, hw, rfl⟩ := List.mem_map.mp hu
    obtain ⟨v, hv, hr, hm⟩ := all w hw
    rcases rule w hw with ⟨e, ⟨hk, hu⟩ | never⟩ | e
    · -- It has used nothing that changes: from now on it belongs to the new version, and always could have.
      rw [e]
      refine ⟨_, List.mem_cons_self .., fun r hr' => ?_, fun x _ => by simp [Work.sees, hk]⟩
      obtain ⟨same, not⟩ := hu r hr'
      simp [Program.update, not, same]
    · -- It will use nothing that changes: it stays with the version it had.
      rw [e]
      refine ⟨v, List.mem_cons_of_mem _ hv, hr, fun x hx => ?_⟩
      have := hm x hx
      cases hk : w.kept with
      | none => simpa [Work.sees, hk, Program.update, never x hx] using this
      | some p => simpa [Work.sees, hk] using this
    · -- It is kept on what it had.
      rw [e]
      exact ⟨v, List.mem_cons_of_mem _ hv, hr, fun x hx => by simpa [Work.keep, Work.sees] using hm x hx⟩

/-- **The promise holds**: whatever a program does, however often it is updated, in whatever order, no piece of work ever sees a mix. -/
theorem promise {first : Program} {s : State} (h : Reachable first s) : ∀ w ∈ s.works, w.whole s := by
  have : s.now ∈ s.past ∧ ∀ w ∈ s.works, w.fine s := by
    induction h with
    | start => exact ⟨List.mem_cons_self .., fun w hw => absurd hw (by simp)⟩
    | step _ h ih => exact stays h ih.1 ih.2
  exact fun w hw => let ⟨v, hv, hr, _⟩ := this.2 w hw; ⟨v, hv, hr⟩

/-- **An update never has to be refused, and never has to wait**: keeping is always allowed, so there is always a way that holds. -/
theorem always (s : State) (changed : Place → Prop) [DecidablePred changed] (new : Program) :
    ∃ t, Step s t ∧ t.now = s.now.update changed new :=
  ⟨_, .update s changed new (Work.keep · s.now) (fun _ _ => .inr rfl), rfl⟩

/-- **And the rule is needed.** This is Lua, where a running call reads its constants (place 1) again after a call that it made. Put new
code (place 0) and new constants in without looking at who is running, and that call has old code with new constants: no version of the
program explains it. Lua's own tests never show it. -/
theorem needed : ¬ ∃ v ∈ [fun _ => 2, fun _ => 1], ∀ r ∈ [((1 : Place), 2), (0, 1)], r.2 = (v : Program) r.1 := by
  rintro ⟨v, hv, h⟩
  have one := h (1, 2) (by simp)
  have zero := h (0, 1) (by simp)
  rcases List.mem_cons.mp hv with rfl | hv
  · simp at zero
  · rcases List.mem_cons.mp hv with rfl | hv
    · simp at one
    · simp at hv

/-- **Convert**: a value that was kept in the old form is put into the new one. If what the old code understood by the old value is what
the new code understands by the converted one, then everything the new code works out from it is what the old code would have. -/
theorem convert {Raw Meaning Answer : Type} (old new : Raw → Meaning) (put : Raw → Raw) (right : ∀ r, new (put r) = old r)
    (code : Meaning → Answer) (r : Raw) : code (new (put r)) = code (old r) := by rw [right]

end Midair

#print axioms Midair.promise
#print axioms Midair.always
#print axioms Midair.needed
#print axioms Midair.convert
