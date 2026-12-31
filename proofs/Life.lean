/-!
# An update, and what is proven about it

A running program is updated by a second life of it, with the new code. It starts out of sight and gets everything that the program ever got from
outside, in the same order. Then it takes the place of the old one.

midair writes down what passes its doors. `check` reads that and says yes or no. This file proves what a yes means, for every program, in
any language, with any number of updates:

* `as_if_always`: the program that is in front has got, on every connection, what came in there, in that order: nothing is missing, nothing
  came twice. So it is what the new version would be if it had been there all along.
* `one_voice`: every answer that somebody got was said by one version, from its first byte to its last. The check counts the ones where that is
  not so, and gives their connections.
* `nobody_late`: a version only takes over when it has answered whatever the one before has answered. Otherwise its own answer would still
  come, and whoever has one already would take it for the answer to the next thing.

What is taken as given: that midair writes down what it does, and that a running program is one that only knows what it gets.
-/
namespace Midair.Life

abbrev Bytes := Array UInt8

/-- What can come in on a connection: somebody comes to a port, says something, or has nothing more to say. -/
inductive Msg where
  | opened (port : Nat)
  | data (b : Bytes)
  | hung
deriving DecidableEq, Inhabited

/-- A version may call something else that the old one had made up, like the number of an order. Then what came in is told to it with its own
names. `how` says piece by piece what became of a message. -/
inductive Piece where
  | same (b : Bytes)
  | name (old new : Bytes)
  /-- The number that says how long the message is. -/
  | size (old new : Bytes)
deriving Inhabited

def Piece.old : Piece → Bytes | same b => b | name a _ => a | size a _ => a
def Piece.new : Piece → Bytes | same b => b | name _ b => b | size _ b => b
def olds (l : List Piece) : Bytes := l.foldl (fun r p => r ++ p.old) #[]
def news (l : List Piece) : Bytes := l.foldl (fun r p => r ++ p.new) #[]
def digits (b : Bytes) : Bool := b.all fun c => 48 ≤ c && c ≤ 57
/-- Lengths are numbers, and nothing else may be called one. -/
def Piece.fine : Piece → Bool | same _ => true | name a b => a.size > 0 && b.size > 0 | size a b => digits a && digits b

/-- The second message is the first one, but for names and the length that follows from them. -/
def Renamed (a b : Msg) : Prop := ∃ l : List Piece, (∀ p ∈ l, p.fine) ∧ a = .data (olds l) ∧ b = .data (news l)
/-- The same message, after any number of versions with names of their own. -/
inductive Like : Msg → Msg → Prop
  | same (a) : Like a a
  | named {a b c} : Like a b → Renamed b c → Like a c

/-- What midair writes down. Lives and connections have numbers. -/
inductive Act where
  /-- Something comes in from outside. -/
  | came (c : Nat) (m : Msg) (how : List Piece)
  /-- A life of the program begins. The first one is number 0. -/
  | begin
  /-- A life gets something. -/
  | give (l c : Nat) (m : Msg) (how : List Piece)
  /-- A life says something. -/
  | said (l c : Nat) (b : Bytes)
  /-- Somebody outside gets it. -/
  | told (c : Nat) (b : Bytes)
  /-- From now on this life is the program. -/
  | turn (l : Nat)
deriving Inhabited

/-- What becomes of a message with these changes. -/
def change (m : Msg) (how : List Piece) : Option Msg := match how with
  | [] => some m
  | l => if l.all Piece.fine && m == .data (olds l) then some (.data (news l)) else none

theorem change_like {m m' : Msg} {how} (h : change m how = some m') : Like m m' := by
  unfold change at h; split at h
  · cases h; exact .same _
  · split at h
    · rename_i g; simp only [Bool.and_eq_true, List.all_eq_true, beq_iff_eq] at g; cases h; exact .named (.same _) ⟨how, g.1, g.2, rfl⟩
    · cases h

theorem Like.trans {a b c : Msg} (x : Like a b) (y : Like b c) : Like a c := by induction y with | same => exact x | named _ r ih => exact .named ih r

/-- One life: what it got, in order, and what it said on each connection since it last got something there. -/
structure One where
  gave : Array (Nat × Msg) := #[]
  now : Array Bytes := #[]
deriving Inhabited

/-- A connection as the one at the other end has it: what is still on its way there, and the answer that he is getting. -/
structure Out where
  owed : Bytes := #[]
  sent : Bytes := #[]
  /-- The answer is from an older version, and the one that is in front now had another one. -/
  old : Bool := false
deriving Inhabited

structure St where
  log : Array (Nat × Msg) := #[]
  /-- Lives that are over are gone. -/
  lives : Array (Option One) := #[]
  outs : Array Out := #[]
  front : Nat := 0
  /-- The connections on which an answer was begun by one version and goes on with another one, or on which one took over that had not answered yet. -/
  mixed : List Nat := []
deriving Inhabited

/-- What came in on one connection. -/
def on (c : Nat) (l : List (Nat × Msg)) : List Msg := l.filterMap fun x => if x.1 = c then some x.2 else none

/-- The answer that somebody has gets the rest from the new version, if it says the same as far as that goes. -/
def join (o : Out) (b : Bytes) : Out := if o.sent.isPrefixOf b then { owed := o.owed ++ b.extract o.sent.size b.size, sent := b, old := false } else { o with old := true }

/-- Whether this is what a life has to get next. The one in front gets everything in order on each connection; one that is out of sight, in order altogether. -/
def due (s : St) (l : Nat) (o : One) (c : Nat) (m : Msg) (how : List Piece) : Bool :=
  if l = s.front then how.isEmpty && (on c s.log.toList)[(on c o.gave.toList).length]? == some m else s.log[o.gave.size]? == some (c, m)

/-- Where the new version has said nothing yet to what somebody has an answer to. -/
def late (s : St) (new : One) : List Nat := (List.range s.outs.size).filter fun c => (s.outs.getD c {}).sent.size > 0 && (new.now.getD c #[]).size == 0

def step (s : St) : Act → Option St
  | .came c m how => do
    let m ← change m how
    match m with
    | .opened _ => if c = s.outs.size then some { s with log := s.log.push (c, m), outs := s.outs.push {}, lives := s.lives.map (Option.map fun l => { l with now := l.now.push #[] }) } else none
    | _ => if c < s.outs.size then some { s with log := s.log.push (c, m) } else none
  | .begin => some { s with lives := s.lives.push (some { now := Array.replicate s.outs.size #[] }) }
  | .give l c m how => do
    let o ← s.lives[l]?.join
    let m' ← change m how
    if due s l o c m how then some { s with
      lives := s.lives.setIfInBounds l (some { gave := o.gave.push (c, m'), now := o.now.setIfInBounds c #[] })
      outs := if l = s.front then s.outs.modify c fun o => { o with sent := #[], old := false } else s.outs } else none
  | .said l c b => do
    let o ← s.lives[l]?.join
    let x ← s.outs[c]?
    some { s with
      lives := s.lives.setIfInBounds l (some { o with now := o.now.modify c (· ++ b) })
      outs := if l = s.front then s.outs.setIfInBounds c { x with owed := x.owed ++ b, sent := x.sent ++ b } else s.outs
      mixed := if l = s.front ∧ x.old ∧ b.size > 0 then c :: s.mixed else s.mixed }
  | .told c b => do
    let x ← s.outs[c]?
    if b.isPrefixOf x.owed then some { s with outs := s.outs.setIfInBounds c { x with owed := x.owed.extract b.size x.owed.size } } else none
  | .turn l => do
    let new ← s.lives[l]?.join
    let old ← s.lives[s.front]?.join
    if l ≠ s.front ∧ new.gave.size = s.log.size ∧ old.gave.size = s.log.size then
      some { s with front := l, lives := s.lives.mapIdx fun i o => if i = l then o else none, log := new.gave, outs := s.outs.mapIdx (fun c o => join o (new.now.getD c #[])), mixed := late s new ++ s.mixed }
    else none

def run (s : St) (t : List Act) : Option St := t.foldlM step s
/-- The first life is there from the start, for all to see. -/
def first : St := { lives := #[some {}] }
def check (t : List Act) : Option St := run first t

/-! ## What that means, said without the check -/

/-- What came in from outside. -/
def arrived (t : List Act) : List (Nat × Msg) := t.filterMap fun | .came c m _ => some (c, m) | _ => none
/-- What a life got. -/
def got (l : Nat) (t : List Act) : List (Nat × Msg) := t.filterMap fun | .give l' c m how => if l' = l then (change m how).map (c, ·) else none | _ => none
/-- What somebody was told in all. -/
def heard (c : Nat) (t : List Act) : Bytes := t.foldl (fun r a => match a with | .told c' b => if c' = c then r ++ b else r | _ => r) #[]
/-- What a life said in all on one connection, one after the other: first before it got anything there, and then after each thing that it got. -/
def answers (l c : Nat) (t : List Act) : List Bytes := t.foldl (fun r a => match a with
  | .give l' c' _ _ => if l' = l ∧ c' = c then #[] :: r else r
  | .said l' c' b => if l' = l ∧ c' = c then (match r with | [] => [b] | x :: r => (x ++ b) :: r) else r
  | _ => r) [#[]]

/-! ## The proof -/

/-- Two lists that are as long, and alike place by place. -/
inductive Pairs (R : α → β → Prop) : List α → List β → Prop
  | nil : Pairs R [] []
  | cons {x y a b} : R x y → Pairs R a b → Pairs R (x :: a) (y :: b)

theorem Pairs.length {R : α → β → Prop} {a b} (h : Pairs R a b) : a.length = b.length := by induction h with | nil => rfl | cons _ _ ih => simp [ih]
theorem Pairs.snoc {R : α → β → Prop} {a b x y} (h : Pairs R a b) (r : R x y) : Pairs R (a ++ [x]) (b ++ [y]) := by
  induction h with | nil => exact .cons r .nil | cons q _ ih => exact .cons q ih
theorem Pairs.trans {R : α → β → Prop} {S : β → γ → Prop} {U : α → γ → Prop} (f : ∀ x y z, R x y → S y z → U x z) {a b c} (h : Pairs R a b) (g : Pairs S b c) : Pairs U a c := by
  induction h generalizing c with | nil => cases g; exact .nil | cons q _ ih => cases g with | cons r g => exact .cons (f _ _ _ q r) (ih g)
theorem Pairs.same {R : α → α → Prop} (f : ∀ x, R x x) : ∀ a, Pairs R a a | [] => .nil | x :: a => .cons (f x) (Pairs.same f a)
theorem Pairs.take {R : α → β → Prop} {a b} (h : Pairs R a b) : ∀ n, Pairs R (a.take n) (b.take n) := by
  induction h with | nil => intro n; simp; exact .nil | cons q _ ih => intro n; cases n with | zero => exact .nil | succ n => exact .cons q (ih n)

/-- The same connection, and the same thing. -/
def Alike (a b : Nat × Msg) : Prop := a.1 = b.1 ∧ Like a.2 b.2
theorem Alike.trans {a b c} (x : Alike a b) (y : Alike b c) : Alike a c := ⟨x.1.trans y.1, x.2.trans y.2⟩

/-- What is alike in all is alike on every connection. -/
theorem Pairs.on {a b} (c : Nat) (h : Pairs Alike a b) : Pairs Like (on c a) (on c b) := by
  induction h with
  | nil => exact .nil
  | @cons x y _ _ r _ ih =>
    have e := r.1; simp only [Life.on, List.filterMap_cons] at *
    by_cases k : x.1 = c
    · have k' : y.1 = c := e ▸ k
      simp only [k, k', if_true]; exact .cons r.2 ih
    · have k' : ¬ y.1 = c := e ▸ k
      simp only [k, k', if_false]; exact ih

theorem on_snoc (c a x) : on c (a ++ [x]) = on c a ++ (if x.1 = c then [x.2] else []) := by simp only [on, List.filterMap_append, List.filterMap_cons, List.filterMap_nil]; split <;> simp_all
theorem arrived_snoc (t a) : arrived (t ++ [a]) = arrived t ++ arrived [a] := by simp [arrived]
theorem got_snoc (l t a) : got l (t ++ [a]) = got l t ++ got l [a] := by simp [got]
/-- One thing less is on its way. -/
theorem on_next {c m} : ∀ {r : List (Nat × Msg)}, (on c r)[0]? = some m → ∃ r', r.length = r'.length + 1 ∧ on c r = m :: on c r' ∧ ∀ d, d ≠ c → on d r = on d r'
  | [], h => by simp [on] at h
  | x :: r, h => by
    by_cases k : x.1 = c
    · refine ⟨r, rfl, ?_, fun d n => ?_⟩
      · simp only [on, List.filterMap_cons, k, if_true] at h ⊢; simpa using h
      · have : ¬ x.1 = d := fun e => n (e.symm.trans k)
        simp only [on, List.filterMap_cons, this, if_false]
    · have e : on c (x :: r) = on c r := by simp only [on, List.filterMap_cons, k, if_false]
      rw [e] at h; obtain ⟨r', a, b, f⟩ := on_next h; refine ⟨x :: r', by simp [a], ?_, fun d n => ?_⟩
      · rw [e, b]; simp only [on, List.filterMap_cons, k, if_false]
      · have := f d n; simp only [on, List.filterMap_cons] at this ⊢; rw [this]
theorem take_next {a : List α} {n x} (g : a[n]? = some x) : a.take (n + 1) = a.take n ++ [x] := by rw [List.take_succ, g]; rfl

/-- A life that is still there. -/
def St.has (s : St) (l : Nat) (o : One) : Prop := s.lives[l]? = some (some o)

/-- What holds after every step. -/
structure Inv (t : List Act) (s : St) : Prop where
  log : Pairs Alike (arrived t) s.log.toList
  /-- What the one in front has not got yet is only on its way. -/
  front : ∃ o, s.has s.front o ∧ ∃ r : List (Nat × Msg), s.log.size = o.gave.size + r.length ∧ ∀ c, on c s.log.toList = on c o.gave.toList ++ on c r
  behind : ∀ l o, l ≠ s.front → s.has l o → Pairs Alike (s.log.toList.take o.gave.size) o.gave.toList
  got : ∀ l o, s.has l o → Life.got l t = o.gave.toList
  later : ∀ l, s.lives.size ≤ l → Life.got l t = []

theorem join_some {x : Option (Option α)} {o} (h : x.join = some o) : x = some (some o) := by cases x with | none => cases h | some y => exact congrArg some h

theorem Inv.start : Inv [] first := by
  refine ⟨.nil, ⟨{}, rfl, [], rfl, fun c => rfl⟩, ?_, ?_, fun _ _ => rfl⟩
  · intro l o n h; cases l with | zero => exact absurd rfl n | succ l => simp [St.has, first] at h
  · intro l o h; cases l with | zero => simp [St.has, first] at h; subst h; rfl | succ l => simp [St.has, first] at h

/-- Nothing about what the lives got changes. -/
theorem Inv.quiet {t s a s'} (h : Inv t s) (g : arrived [a] = []) (g' : ∀ l, Life.got l [a] = []) (f : s'.front = s.front) (e : s'.log = s.log) (n : s'.lives.size = s.lives.size)
    (v : ∀ l o, s'.has l o → ∃ p, s.has l p ∧ p.gave = o.gave) (w : ∀ l o, s.has l o → ∃ p, s'.has l p ∧ p.gave = o.gave) : Inv (t ++ [a]) s' := by
  refine ⟨?_, ?_, ?_, ?_, ?_⟩
  · rw [arrived_snoc, g, List.append_nil, e]; exact h.log
  · obtain ⟨o, ho, p⟩ := h.front; obtain ⟨q, hq, r⟩ := w _ o ho; exact ⟨q, f ▸ hq, by rw [r, e]; exact p⟩
  · intro l o k ho; obtain ⟨p, hp, r⟩ := v l o ho; rw [e, ← r]; exact h.behind l p (f ▸ k) hp
  · intro l o ho; obtain ⟨p, hp, r⟩ := v l o ho; rw [got_snoc, g', List.append_nil, ← r]; exact h.got l p hp
  · intro l k; rw [got_snoc, g', List.append_nil]; exact h.later l (n ▸ k)

theorem Inv.came {t s c m how m'} (h : Inv t s) (k : change m how = some m') {outs} {lives : Array (Option One)} (n : lives.size = s.lives.size)
    (v : ∀ l o, lives[l]? = some (some o) → ∃ p, s.has l p ∧ p.gave = o.gave) (w : ∀ l o, s.has l o → ∃ p, lives[l]? = some (some p) ∧ p.gave = o.gave) :
    Inv (t ++ [.came c m how]) { s with log := s.log.push (c, m'), outs := outs, lives := lives } := by
  have g : ∀ l, Life.got l [.came c m how] = [] := fun l => rfl
  refine ⟨?_, ?_, ?_, ?_, ?_⟩
  · rw [arrived_snoc]; simp only [Array.toList_push]; exact h.log.snoc ⟨rfl, change_like k⟩
  · obtain ⟨o, ho, z, n, p⟩ := h.front; obtain ⟨q, hq, r⟩ := w _ o ho
    exact ⟨q, hq, z ++ [(c, m')], by simp [n, r]; omega, fun d => by simp only [Array.toList_push, r]; rw [on_snoc, on_snoc, p d, List.append_assoc]⟩
  · intro l o k ho; obtain ⟨p, hp, r⟩ := v l o ho; have b := h.behind l p k hp; have z := b.length
    simp only [Array.toList_push, ← r]; rw [List.take_append_of_le_length]; exact b; simp at z ⊢; omega
  · intro l o ho; obtain ⟨p, hp, r⟩ := v l o ho; rw [got_snoc, g, List.append_nil, ← r]; exact h.got l p hp
  · intro l k; rw [got_snoc, g, List.append_nil]; exact h.later l (n ▸ k)

theorem has_set {s : St} {l k : Nat} {o p x : One} (_ : s.has l x) (e : (s.lives.setIfInBounds l (some o))[k]? = some (some p)) : (k = l ∧ p = o) ∨ (k ≠ l ∧ s.has k p) := by
  rw [Array.getElem?_setIfInBounds] at e; split at e
  · rename_i q; subst q; split at e
    · simp at e; exact .inl ⟨rfl, e.symm⟩
    · cases e
  · rename_i q; exact .inr ⟨fun r => q r.symm, e⟩
theorem set_has {s : St} {l : Nat} {o x : One} (h : s.has l x) : (s.lives.setIfInBounds l (some o))[l]? = some (some o) := by
  obtain ⟨b, _⟩ := Array.getElem?_eq_some_iff.1 h; rw [Array.getElem?_setIfInBounds]; simp [b]
theorem set_other {s : St} {l k : Nat} {o : One} (n : k ≠ l) : (s.lives.setIfInBounds l (some o))[k]? = s.lives[k]? := by
  rw [Array.getElem?_setIfInBounds, if_neg (Ne.symm n)]

theorem Inv.give {t s l c m how m' o} (h : Inv t s) (ho : s.has l o) (k : change m how = some m')
    (ok : due s l o c m how) {outs now} :
    Inv (t ++ [.give l c m how]) { s with lives := s.lives.setIfInBounds l (some { gave := o.gave.push (c, m'), now := now }), outs := outs } := by
  have g : ∀ j, Life.got j [.give l c m how] = if l = j then [(c, m')] else [] := fun j => by simp only [Life.got, List.filterMap_cons, List.filterMap_nil, k]; split <;> simp_all
  unfold due at ok; refine ⟨?_, ?_, ?_, ?_, ?_⟩
  · rw [arrived_snoc]; exact (List.append_nil _).symm ▸ h.log
  · by_cases f : l = s.front
    · subst f; rw [if_pos rfl] at ok; simp only [Bool.and_eq_true, List.isEmpty_iff, beq_iff_eq] at ok; obtain ⟨hw, ok⟩ := ok; subst hw; cases k
      obtain ⟨p, hp, z, n, q⟩ := h.front; have : p = o := by have := hp.symm.trans ho; simpa using this
      subst this; rw [q c, List.getElem?_append_right (Nat.le_refl _), Nat.sub_self] at ok; obtain ⟨z', a, b, f⟩ := on_next ok
      refine ⟨_, set_has ho, z', by simp [n, a]; omega, fun d => ?_⟩
      simp only [Array.toList_push]; rw [on_snoc, q d]; by_cases e : c = d
      · subst e; simp only [if_true]; rw [b]; simp
      · simp only [e, if_false, List.append_nil]; rw [f d (Ne.symm e)]
    · obtain ⟨p, hp, q⟩ := h.front; exact ⟨p, (set_other (Ne.symm f)).trans hp, q⟩
  · intro j p n hp; rcases has_set ho hp with ⟨e, r⟩ | ⟨e, hp⟩
    · subst e; subst r; rw [if_neg n] at ok; simp only [beq_iff_eq] at ok; simp only [Array.size_push, Array.toList_push]
      rw [take_next (by simpa using ok)]; exact (h.behind j o n ho).snoc ⟨rfl, change_like k⟩
    · exact h.behind j p n hp
  · intro j p hp; rcases has_set ho hp with ⟨e, r⟩ | ⟨e, hp⟩
    · subst e; subst r; rw [got_snoc, g, if_pos rfl, h.got j o ho]; simp
    · rw [got_snoc, g, if_neg (Ne.symm e), List.append_nil]; exact h.got j p hp
  · intro j b; simp only [Array.size_setIfInBounds] at b; have : l < s.lives.size := (Array.getElem?_eq_some_iff.1 ho).1
    rw [got_snoc, g, if_neg (by omega), List.append_nil]; exact h.later j b

theorem bind_some {x : Option α} {f : α → Option β} {y} (h : x.bind f = some y) : ∃ a, x = some a ∧ f a = some y := by cases x with | none => cases h | some a => exact ⟨a, rfl, h⟩

theorem Inv.step {t s a s'} (h : Inv t s) (e : step s a = some s') : Inv (t ++ [a]) s' := by
  cases a with
  | came c m how =>
    obtain ⟨m', k, e⟩ := bind_some e; split at e
    · split at e
      · cases e; refine h.came k (by simp) ?_ ?_
        · intro l o; simp only [Array.getElem?_map, Option.map_eq_some_iff]; rintro ⟨x, hx, y, r, q⟩; subst r; subst q; exact ⟨y, hx, rfl⟩
        · intro l o ho; exact ⟨{ o with now := o.now.push #[] }, by simp only [Array.getElem?_map, show s.lives[l]? = some (some o) from ho, Option.map_some], rfl⟩
      · cases e
    · split at e
      · cases e; exact h.came k rfl (fun l o ho => ⟨o, ho, rfl⟩) (fun l o ho => ⟨o, ho, rfl⟩)
      · cases e
  | begin =>
    simp only [Life.step] at e; cases e
    have old : ∀ l, l < s.lives.size → (s.lives.push (some { now := Array.replicate s.outs.size #[] }))[l]? = s.lives[l]? := fun l b => by rw [Array.getElem?_push]; simp; omega
    have new : ∀ l o, (s.lives.push (some { now := Array.replicate s.outs.size #[] }))[l]? = some (some o) → s.has l o ∨ (l = s.lives.size ∧ o.gave = #[]) := fun l o h => by
      rw [Array.getElem?_push] at h; split at h
      · cases h; exact .inr ⟨‹_›, rfl⟩
      · exact .inl h
    refine ⟨?_, ?_, ?_, ?_, ?_⟩
    · rw [arrived_snoc]; exact (List.append_nil _).symm ▸ h.log
    · obtain ⟨p, hp, q⟩ := h.front; exact ⟨p, (old _ (Array.getElem?_eq_some_iff.1 hp).1).trans hp, q⟩
    · intro l o n ho; rcases new l o ho with ho | ⟨_, r⟩
      · exact h.behind l o n ho
      · simp [r]; exact .nil
    · intro l o ho; rw [got_snoc]; show Life.got l t ++ [] = _; rw [List.append_nil]; rcases new l o ho with ho | ⟨e, r⟩
      · exact h.got l o ho
      · rw [r]; exact h.later l (by omega)
    · intro l b; rw [got_snoc]; show Life.got l t ++ [] = _; rw [List.append_nil]; simp at b; exact h.later l (by omega)
  | give l c m how =>
    obtain ⟨o, ho, e⟩ := bind_some e; obtain ⟨m', k, e⟩ := bind_some e; split at e <;> cases e
    exact h.give (join_some ho) k ‹_›
  | said l c b =>
    obtain ⟨o, ho, e⟩ := bind_some e; obtain ⟨x, hx, e⟩ := bind_some e; cases e
    have ho := join_some ho
    refine h.quiet rfl (fun _ => rfl) rfl rfl (by simp) ?_ ?_
    · intro j p hp; rcases has_set ho hp with ⟨e, r⟩ | ⟨_, hp⟩
      · subst e; subst r; exact ⟨o, ho, rfl⟩
      · exact ⟨p, hp, rfl⟩
    · intro j p hp; by_cases e : j = l
      · subst e; have : p = o := by have := hp.symm.trans ho; simpa using this
        subst this; exact ⟨_, set_has ho, rfl⟩
      · exact ⟨p, (set_other e).trans hp, rfl⟩
  | told c b =>
    obtain ⟨x, hx, e⟩ := bind_some e; split at e <;> cases e
    exact h.quiet rfl (fun _ => rfl) rfl rfl rfl (fun l o ho => ⟨o, ho, rfl⟩) (fun l o ho => ⟨o, ho, rfl⟩)
  | turn l =>
    obtain ⟨new, hn, e⟩ := bind_some e; obtain ⟨old, ho', e⟩ := bind_some e; split at e
    case isFalse => cases e
    rename_i q; cases e; obtain ⟨n, z, _⟩ := q; have hn := join_some hn
    have only : ∀ j o, (s.lives.mapIdx fun i o => if i = l then o else none)[j]? = some (some o) → j = l ∧ o = new := fun j o h => by
      rw [Array.getElem?_mapIdx] at h; simp only [Option.map_eq_some_iff] at h; obtain ⟨x, hx, r⟩ := h; split at r
      · subst r; subst j; have := hx.symm.trans hn; exact ⟨rfl, by simpa using this⟩
      · cases r
    have b := h.behind l new n hn; rw [List.take_of_length_le (by simp [z])] at b
    refine ⟨?_, ?_, ?_, ?_, ?_⟩
    · rw [arrived_snoc]; show Pairs Alike (arrived t ++ []) new.gave.toList; rw [List.append_nil]; exact Pairs.trans (R := Alike) (S := Alike) (U := Alike) (fun _ _ _ x y => Alike.trans x y) h.log b
    · exact ⟨new, by simp [St.has, Array.getElem?_mapIdx, show s.lives[l]? = _ from hn], [], rfl, fun c => by simp [on]⟩
    · intro j o k ho; exact absurd (only j o ho).1 k
    · intro j o ho; obtain ⟨r, r'⟩ := only j o ho; subst r; subst r'; rw [got_snoc]; exact (List.append_nil _).symm ▸ h.got j o hn
    · intro j b; rw [got_snoc]; simp at b; exact (List.append_nil _).symm ▸ h.later j b

/-- What one more thing does to what a life said. -/
def more (l c : Nat) (r : List Bytes) : Act → List Bytes
  | .give l' c' _ _ => if l' = l ∧ c' = c then #[] :: r else r
  | .said l' c' b => if l' = l ∧ c' = c then (match r with | [] => [b] | x :: r => (x ++ b) :: r) else r
  | _ => r
theorem answers_snoc (l c t a) : answers l c (t ++ [a]) = more l c (answers l c t) a := by simp only [answers, List.foldl_append, List.foldl_cons, List.foldl_nil]; cases a <;> rfl
theorem heard_snoc (c t a) : heard c (t ++ [a]) = heard c t ++ heard c [a] := by
  simp only [heard, List.foldl_append, List.foldl_cons, List.foldl_nil]; cases a <;> simp; split <;> simp

/-- The life was the program at some time. -/
def Was (l : Nat) (t : List Act) : Prop := l = 0 ∨ .turn l ∈ t
/-- This is what a version that was the program then said there after the n-th thing that it got. -/
def Voice (c : Nat) (t : List Act) (n : Nat) (b : Bytes) : Prop := ∃ l, Was l t ∧ (answers l c t).reverse[n]? = some b
def flat (l : List Bytes) : List UInt8 := (l.map Array.toList).flatten

structure Heard (t : List Act) (s : St) (c : Nat) (x : Out) (g : List Bytes) : Prop where
  all : (heard c t).toList ++ x.owed.toList = flat g ++ x.sent.toList
  count : ∀ o, s.has s.front o → g.length = (on c o.gave.toList).length
  voice : c ∉ s.mixed → ∀ n b, g[n]? = some b → Voice c t n b
  new : c ∉ s.mixed → x.old = false → (answers s.front c t).head? = some x.sent
  old : c ∉ s.mixed → x.old = true → Voice c t g.length x.sent
  some : x.old = true → x.sent.size > 0

structure Said (t : List Act) (s : St) : Prop where
  real : ∀ x ∈ s.log.toList, x.1 < s.outs.size
  size : ∀ l o, s.has l o → o.now.size = s.outs.size
  now : ∀ l o c b, s.has l o → o.now[c]? = some b → (answers l c t).head? = some b
  count : ∀ l o c, s.has l o → (answers l c t).length = (on c o.gave.toList).length + 1
  later : ∀ l c, s.lives.size ≤ l → answers l c t = [#[]]
  fresh : ∀ c, s.outs.size ≤ c → (∀ l, answers l c t = [#[]]) ∧ heard c t = #[]
  gone : ∀ l o, Was l t → l ≠ s.front → ¬ s.has l o
  was : Was s.front t
  known : ∀ l, Was l t → l < s.lives.size
  outs : ∀ c x, s.outs[c]? = some x → ∃ g, Heard t s c x g

theorem Said.start : Said [] first := by
  have z : ∀ l o, first.has l o → l = 0 ∧ o = {} := fun l o h => by
    cases l with | zero => simp [St.has, first] at h; exact ⟨rfl, h.symm⟩ | succ l => simp [St.has, first] at h
  refine ⟨?_, ?_, ?_, ?_, ?_, ?_, ?_, ?_, ?_, ?_⟩
  · intro x h; simp [first] at h
  · intro l o h; rw [(z l o h).2]; rfl
  · intro l o c b h; rw [(z l o h).2]; intro h; simp at h
  · intro l o c h; rw [(z l o h).2]; rfl
  · intro _ _ _; rfl
  · intro _ _; exact ⟨fun _ => rfl, rfl⟩
  · intro l o w n h; exact n (z l o h).1
  · exact .inl rfl
  · intro l w; rcases w with rfl | w; exact Nat.zero_lt_one; cases w
  · intro c x h; simp [first] at h

theorem Was.snoc {l t} (a) (h : Was l t) : Was l (t ++ [a]) := h.imp id fun h => List.mem_append_left _ h
theorem Was.back {l t a} (h : Was l (t ++ [a])) (n : ∀ k, a ≠ .turn k) : Was l t := h.imp id fun h => by
  rcases List.mem_append.1 h with h | h; exact h; simp at h; exact absurd h.symm (n l)

/-- What was said before stays as it was, if only something is added to the last thing that somebody else says. -/
theorem Voice.keep {c t n b a} (h : Voice c t n b) (k : ∀ l, Was l t → (answers l c t).reverse[n]? = some b → (answers l c (t ++ [a])).reverse[n]? = some b) : Voice c (t ++ [a]) n b := by
  obtain ⟨l, w, e⟩ := h; exact ⟨l, w.snoc a, k l w e⟩

theorem has_one {s : St} {l o p} (h : s.has l o) (g : s.has l p) : p = o := by have := g.symm.trans h; simpa using this
theorem rev_head {r : List Bytes} {b} (h : r.head? = some b) : r.reverse[r.length - 1]? = some b := by cases r with | nil => cases h | cons x r => simp at h; subst h; simp
theorem rev_cons {r : List Bytes} {n : Nat} {b} (x) (h : r.reverse[n]? = some b) : (x :: r).reverse[n]? = some b := by
  have := (List.getElem?_eq_some_iff.1 h).1; rw [List.reverse_cons, List.getElem?_append_left this]; exact h
theorem rev_tail {r : List Bytes} {n : Nat} {b x} (y) (h : (x :: r).reverse[n]? = some b) (k : n < r.length) : (y :: r).reverse[n]? = some b := by
  rw [List.reverse_cons, List.getElem?_append_left (by simpa using k)] at h ⊢; exact h

/-- If nothing is said or given, nothing changes about who said what. -/
theorem Said.quiet {t s a s'} (h : Said t s) (m : ∀ l c r, more l c r a = r) (n : ∀ k, a ≠ .turn k) (q : ∀ c, heard c [a] = #[])
    (f : s'.front = s.front) (e : s'.lives = s.lives) (o : s'.outs = s.outs) (x : s'.mixed = s.mixed) (real : ∀ x ∈ s'.log.toList, x.1 < s.outs.size) : Said (t ++ [a]) s' := by
  have an : ∀ l c, answers l c (t ++ [a]) = answers l c t := fun l c => (answers_snoc l c t a).trans (m l c _)
  have he : ∀ c, heard c (t ++ [a]) = heard c t := fun c => by rw [heard_snoc, q]; simp
  have ha : ∀ l o, s'.has l o ↔ s.has l o := fun l o => by unfold St.has; rw [e]
  refine ⟨by rw [o]; exact real, ?_, ?_, ?_, ?_, ?_, ?_, ?_, ?_, ?_⟩
  · intro l p k; rw [o]; exact h.size l p ((ha l p).1 k)
  · intro l p c b k; rw [an]; exact h.now l p c b ((ha l p).1 k)
  · intro l p c k; rw [an]; exact h.count l p c ((ha l p).1 k)
  · intro l c k; rw [an]; exact h.later l c (e ▸ k)
  · intro c k; rw [he]; simp only [an]; exact h.fresh c (o ▸ k)
  · intro l p w k g; exact h.gone l p (w.back n) (f ▸ k) ((ha l p).1 g)
  · rw [f]; exact h.was.snoc a
  · intro l w; rw [e]; exact h.known l (w.back n)
  · intro c y k; obtain ⟨g, k⟩ := h.outs c y (o ▸ k); refine ⟨g, ?_, ?_, ?_, ?_, ?_, ?_⟩
    · rw [he]; exact k.all
    · intro p r; rw [f, ha] at r; exact k.count p r
    · intro i j b z; exact (k.voice (x ▸ i) j b z).keep fun l _ => by rw [an]; exact id
    · intro i z; rw [f, an]; exact k.new (x ▸ i) z
    · intro i z; exact (k.old (x ▸ i) z).keep fun l _ => by rw [an]; exact id

    · exact k.some
theorem on_none {c} {l : List (Nat × Msg)} (h : ∀ x ∈ l, x.1 ≠ c) : on c l = [] := by
  simp only [on, List.filterMap_eq_nil_iff]; intro x m; rw [if_neg (h x m)]
theorem Inv.within {t s c l o} (h : Inv t s) (r : ∀ x ∈ s.log.toList, x.1 < s.outs.size) (k : s.outs.size ≤ c) (ho : s.has l o) : on c o.gave.toList = [] := by
  have z : on c s.log.toList = [] := on_none fun x m e => by have := r x m; omega
  by_cases f : l = s.front
  · subst f; obtain ⟨p, hp, r, _, q⟩ := h.front; rw [has_one ho hp] at q; have := q c; rw [z] at this; exact (List.append_eq_nil_iff.1 this.symm).1
  · have := ((h.behind l o f ho).on c).length; rw [on_none] at this
    · simpa using this.symm
    · intro x m e; have := r x (List.mem_of_mem_take m); omega

theorem Said.opened {t s c m how m'} (h : Said t s) (i : Inv t s) (e : c = s.outs.size) :
    Said (t ++ [.came c m how]) { s with log := s.log.push (c, m'), outs := s.outs.push {}, lives := s.lives.map (Option.map fun l => { l with now := l.now.push #[] }) } := by
  have an : ∀ l c', answers l c' (t ++ [.came c m how]) = answers l c' t := fun l c' => (answers_snoc l c' t _).trans rfl
  have he : ∀ c', heard c' (t ++ [.came c m how]) = heard c' t := fun c' => by rw [heard_snoc]; simp [heard]
  have back : ∀ l o, (s.lives.map (Option.map fun l => { l with now := l.now.push #[] }))[l]? = some (some o) → ∃ p, s.has l p ∧ o = { p with now := p.now.push #[] } := fun l o k => by
    simp only [Array.getElem?_map, Option.map_eq_some_iff] at k; obtain ⟨x, hx, y, r, q⟩ := k; subst r; exact ⟨y, hx, q.symm⟩
  refine ⟨?_, ?_, ?_, ?_, ?_, ?_, ?_, ?_, ?_, ?_⟩
  · intro x k; simp only [Array.toList_push, List.mem_append, List.mem_singleton, Array.size_push] at k ⊢; rcases k with k | k
    · have := h.real x k; omega
    · subst k; simp [e]
  · intro l o k; obtain ⟨p, hp, q⟩ := back l o k; subst q; simp [h.size l p hp]
  · intro l o d b k g; obtain ⟨p, hp, q⟩ := back l o k; subst q; rw [an]; simp only [Array.getElem?_push] at g; split at g
    · rename_i q; cases g; rw [(h.fresh d (by rw [q, h.size l p hp]; exact Nat.le_refl _)).1 l]; rfl
    · exact h.now l p d b hp g
  · intro l o d k; obtain ⟨p, hp, q⟩ := back l o k; subst q; rw [an]; exact h.count l p d hp
  · intro l d k; rw [an]; exact h.later l d (by simpa using k)
  · intro d k; rw [he]; simp only [an]; exact h.fresh d (by simp at k; omega)
  · intro l o w n k; obtain ⟨p, hp, _⟩ := back l o k; exact h.gone l p (w.back (by simp)) n hp
  · exact h.was.snoc _
  · intro l w; simpa using h.known l (w.back (by simp))
  · intro d x k; simp only [Array.getElem?_push] at k; split at k
    · rename_i q; cases k; have fr := h.fresh d (by omega); refine ⟨[], ?_, ?_, ?_, ?_, ?_, ?_⟩
      · rw [he, fr.2]; rfl
      · intro o k; obtain ⟨p, hp, r⟩ := back _ o k; subst r; rw [i.within h.real (by omega) hp]; rfl
      · intro _ n b k; simp at k
      · intro _ _; rw [an, fr.1]; rfl
      · intro _ k; cases k
      · intro z; cases z
    · obtain ⟨g, k⟩ := h.outs d x k; refine ⟨g, ?_, ?_, ?_, ?_, ?_, ?_⟩
      · rw [he]; exact k.all
      · intro o q; obtain ⟨p, hp, r⟩ := back _ o q; subst r; exact k.count p hp
      · intro i j b z; exact (k.voice i j b z).keep fun l _ => by rw [an]; exact id
      · intro i z; rw [an]; exact k.new i z
      · intro i z; exact (k.old i z).keep fun l _ => by rw [an]; exact id

      · exact k.some
theorem Said.begin {t s} (h : Said t s) : Said (t ++ [.begin]) { s with lives := s.lives.push (some { now := Array.replicate s.outs.size #[] }) } := by
  have an : ∀ l c, answers l c (t ++ [.begin]) = answers l c t := fun l c => (answers_snoc l c t _).trans rfl
  have he : ∀ c, heard c (t ++ [.begin]) = heard c t := fun c => by rw [heard_snoc]; simp [heard]
  have back : ∀ l o, (s.lives.push (some { now := Array.replicate s.outs.size #[] }))[l]? = some (some o) → s.has l o ∨ (l = s.lives.size ∧ o = { now := Array.replicate s.outs.size #[] }) := fun l o h => by
    rw [Array.getElem?_push] at h; split at h
    · cases h; exact .inr ⟨‹_›, rfl⟩
    · exact .inl h
  have fr : s.front < s.lives.size := h.known _ h.was
  refine ⟨h.real, ?_, ?_, ?_, ?_, ?_, ?_, h.was.snoc _, ?_, ?_⟩
  · intro l o k; rcases back l o k with k | ⟨_, k⟩; exact h.size l o k; subst k; simp
  · intro l o c b k g; rw [an]; rcases back l o k with k | ⟨q, k⟩; exact h.now l o c b k g; subst k; simp [Array.getElem?_replicate] at g; rw [h.later l c (by omega)]; simp [g.2]
  · intro l o c k; rw [an]; rcases back l o k with k | ⟨q, k⟩; exact h.count l o c k; subst k; rw [h.later l c (by omega)]; rfl
  · intro l c k; rw [an]; exact h.later l c (by simp at k; omega)
  · intro c k; rw [he]; simp only [an]; exact h.fresh c k
  · intro l o w n k; have w := w.back (by simp); rcases back l o k with k | ⟨q, _⟩; exact h.gone l o w n k; have := h.known l w; omega
  · intro l w; have := h.known l (w.back (by simp)); simp; omega
  · intro c x k; obtain ⟨g, k⟩ := h.outs c x k; refine ⟨g, ?_, ?_, ?_, ?_, ?_, ?_⟩
    · rw [he]; exact k.all
    · intro o q; rcases back _ o q with q | ⟨q, _⟩; exact k.count o q; exact absurd q (Nat.ne_of_lt fr)
    · intro i j b z; exact (k.voice i j b z).keep fun l _ => by rw [an]; exact id
    · intro i z; rw [an]; exact k.new i z
    · intro i z; exact (k.old i z).keep fun l _ => by rw [an]; exact id

    · exact k.some
theorem Said.give {t s l c m how m' o} (h : Said t s) (ho : s.has l o) (ok : due s l o c m how) :
    Said (t ++ [.give l c m how]) { s with
      lives := s.lives.setIfInBounds l (some { gave := o.gave.push (c, m'), now := o.now.setIfInBounds c #[] })
      outs := if l = s.front then s.outs.modify c fun o => { o with sent := #[], old := false } else s.outs } := by
  have an : ∀ k d, answers k d (t ++ [.give l c m how]) = if l = k ∧ c = d then #[] :: answers k d t else answers k d t := fun k d => answers_snoc k d t _
  have he : ∀ d, heard d (t ++ [.give l c m how]) = heard d t := fun d => by rw [heard_snoc]; simp [heard]
  have keep : ∀ k d (n : Nat) b, (answers k d t).reverse[n]? = some b → (answers k d (t ++ [.give l c m how])).reverse[n]? = some b := fun k d n b g => by
    rw [an]; split; exact rev_cons _ g; exact g
  have cs : c < s.outs.size := by
    unfold due at ok; split at ok
    · simp only [Bool.and_eq_true, beq_iff_eq] at ok; have q := List.mem_of_getElem? ok.2; simp only [on, List.mem_filterMap] at q; obtain ⟨x, k, q⟩ := q
      split at q; rename_i e; subst e; exact h.real x k; cases q
    · simp only [beq_iff_eq] at ok; exact h.real (c, m) (List.mem_of_getElem? (by simpa using ok))
  have sz : (if l = s.front then s.outs.modify c fun o => { o with sent := #[], old := false } else s.outs).size = s.outs.size := by split <;> simp
  refine ⟨by rw [sz]; exact h.real, ?_, ?_, ?_, ?_, ?_, ?_, h.was.snoc _, ?_, ?_⟩
  · intro k p hp; rw [sz]; rcases has_set ho hp with ⟨_, r⟩ | ⟨_, hp⟩; subst r; simp [h.size l o ho]; exact h.size k p hp
  · intro k p d b hp g; rw [an]; rcases has_set ho hp with ⟨e, r⟩ | ⟨e, hp⟩
    · subst e; subst r; simp only [Array.getElem?_setIfInBounds] at g; by_cases q : c = d
      · subst q; simp [h.size k o ho, cs] at g; simp [g]
      · simp only [q, if_false] at g; simp only [q, and_false, if_false]; exact h.now k o d b ho g
    · rw [if_neg (fun q => e q.1.symm)]; exact h.now k p d b hp g
  · intro k p d hp; rw [an]; rcases has_set ho hp with ⟨e, r⟩ | ⟨e, hp⟩
    · subst e; subst r; simp only [Array.toList_push]; rw [on_snoc]; by_cases q : c = d
      · subst q; simp [h.count k o c ho]
      · simp only [q, and_false, if_false, List.append_nil]; exact h.count k o d ho
    · rw [if_neg (fun q => e q.1.symm)]; exact h.count k p d hp
  · intro k d b; simp only [Array.size_setIfInBounds] at b; have := (Array.getElem?_eq_some_iff.1 ho).1; rw [an, if_neg (by omega)]; exact h.later k d b
  · intro d k; rw [sz] at k; have := h.fresh d k; rw [he]; refine ⟨fun j => ?_, this.2⟩; rw [an, if_neg (by omega)]; exact this.1 j
  · intro k p w n hp; have w' := w.back (by simp); rcases has_set ho hp with ⟨e, _⟩ | ⟨_, hp⟩; subst e; exact h.gone k o w' n ho; exact h.gone k p w' n hp
  · intro k w; simpa using h.known k (w.back (by simp))
  · intro d x k; dsimp only at k
    by_cases f : l = s.front
    · rw [if_pos f] at k; rw [Array.getElem?_modify] at k; by_cases q : c = d
      · subst q; simp only [if_true, Option.map_eq_some_iff] at k; obtain ⟨y, hy, r⟩ := k; subst r; obtain ⟨g, k⟩ := h.outs c y hy; have cn := k.count o (f ▸ ho)
        refine ⟨g ++ [y.sent], ?_, ?_, ?_, ?_, ?_, ?_⟩
        · rw [he, k.all]; simp [flat]
        · intro p hp; rcases has_set ho hp with ⟨_, r⟩ | ⟨e, _⟩
          · subst r; simp only [Array.toList_push]; rw [on_snoc]; simp [cn]
          · exact absurd f.symm e
        · intro i j b z; by_cases lt : j < g.length
          · rw [List.getElem?_append_left lt] at z; exact (k.voice i j b z).keep fun l _ => keep l c j b
          · have : j = g.length := by have := (List.getElem?_eq_some_iff.1 z).1; simp at this; omega
            subst this; simp at z; subst z; have v : Voice c t g.length y.sent := by
              cases old : y.old with
              | true => exact k.old i old
              | false => exact ⟨s.front, h.was, by have a := rev_head (k.new i old); rw [h.count s.front o c (f ▸ ho), Nat.add_sub_cancel, ← cn] at a; exact a⟩
            exact v.keep fun l _ => keep l c _ _
        · intro _ _; rw [an]; simp [f]
        · intro _ z; cases z
        · intro z; cases z
      · rw [if_neg q] at k; obtain ⟨g, k⟩ := h.outs d x k; refine ⟨g, ?_, ?_, ?_, ?_, ?_, ?_⟩
        · rw [he]; exact k.all
        · intro p hp; rcases has_set ho hp with ⟨_, r⟩ | ⟨e, _⟩
          · subst r; simp only [Array.toList_push]; rw [on_snoc]; simp only [q, if_false, List.append_nil]; exact k.count o (f ▸ ho)
          · exact absurd f.symm e
        · intro i j b z; exact (k.voice i j b z).keep fun l _ => keep l d j b
        · intro i z; rw [an, if_neg (fun e => q e.2)]; exact k.new i z
        · intro i z; exact (k.old i z).keep fun l _ => keep l d _ _
        · exact k.some
    · rw [if_neg f] at k; obtain ⟨g, k⟩ := h.outs d x k; refine ⟨g, ?_, ?_, ?_, ?_, ?_, ?_⟩
      · rw [he]; exact k.all
      · intro p hp; rcases has_set ho hp with ⟨e, _⟩ | ⟨_, hp⟩; exact absurd e.symm f; exact k.count p hp
      · intro i j b z; exact (k.voice i j b z).keep fun l _ => keep l d j b
      · intro i z; rw [an, if_neg (fun e => f e.1)]; exact k.new i z
      · intro i z; exact (k.old i z).keep fun l _ => keep l d _ _

      · exact k.some
theorem Said.said {t s l c b o x} (h : Said t s) (ho : s.has l o) (hx : s.outs[c]? = some x) :
    Said (t ++ [.said l c b]) { s with
      lives := s.lives.setIfInBounds l (some { o with now := o.now.modify c (· ++ b) })
      outs := if l = s.front then s.outs.setIfInBounds c { x with owed := x.owed ++ b, sent := x.sent ++ b } else s.outs
      mixed := if l = s.front ∧ x.old ∧ b.size > 0 then c :: s.mixed else s.mixed } := by
  have cs : c < s.outs.size := (Array.getElem?_eq_some_iff.1 hx).1
  have an : ∀ k d, ¬(l = k ∧ c = d) → answers k d (t ++ [.said l c b]) = answers k d t := fun k d n => (answers_snoc k d t _).trans (if_neg n)
  have hit : ∃ y r, answers l c t = y :: r ∧ answers l c (t ++ [.said l c b]) = (y ++ b) :: r := by
    have q := h.count l o c ho; cases e : answers l c t with
    | nil => rw [e] at q; cases q
    | cons y r => exact ⟨y, r, rfl, by rw [answers_snoc, e]; simp [more]⟩
  obtain ⟨y, r, e1, e2⟩ := hit
  have he : ∀ d, heard d (t ++ [.said l c b]) = heard d t := fun d => by rw [heard_snoc]; simp [heard]
  have sz : (if l = s.front then s.outs.setIfInBounds c { x with owed := x.owed ++ b, sent := x.sent ++ b } else s.outs).size = s.outs.size := by split <;> simp
  have rc : r.length = (on c o.gave.toList).length := by have q := h.count l o c ho; rw [e1] at q; simpa using q
  -- Whoever was the program and is not any more says nothing.
  have dead : ∀ k, Was k t → k ≠ s.front → l ≠ k := fun k w n e => h.gone k o w n (e ▸ ho)
  -- What was said before the last thing came in is over.
  have keep : ∀ k d (n : Nat) b', Was k t → (k = s.front → n < (on d o.gave.toList).length ∨ l ≠ s.front) → (answers k d t).reverse[n]? = some b' → (answers k d (t ++ [.said l c b])).reverse[n]? = some b' := fun k d n b' w a g => by
    by_cases q : l = k ∧ c = d
    · obtain ⟨q, q'⟩ := q; subst q; subst q'; by_cases f : l = s.front
      · rcases a f with a | a
        · rw [e2]; rw [e1] at g; exact rev_tail _ g (rc ▸ a)
        · exact absurd f a
      · exact absurd rfl (dead l w f)
    · rw [an k d q]; exact g
  refine ⟨by rw [sz]; exact h.real, ?_, ?_, ?_, ?_, ?_, ?_, h.was.snoc _, ?_, ?_⟩
  · intro k p hp; rw [sz]; rcases has_set ho hp with ⟨_, q⟩ | ⟨_, hp⟩; subst q; simp [h.size l o ho]; exact h.size k p hp
  · intro k p d b' hp g; rcases has_set ho hp with ⟨e, q⟩ | ⟨e, hp⟩
    · subst e; subst q; simp only [Array.getElem?_modify] at g; by_cases q : c = d
      · subst q; simp only [if_true, Option.map_eq_some_iff] at g; obtain ⟨z, hz, g⟩ := g; subst g; have := h.now k o c z ho hz; rw [e1] at this; simp at this; subst this; rw [e2]; rfl
      · rw [if_neg q] at g; rw [an k d (fun e => q e.2)]; exact h.now k o d b' ho g
    · rw [an k d (fun q => e q.1.symm)]; exact h.now k p d b' hp g
  · intro k p d hp; have n : (answers k d (t ++ [.said l c b])).length = (answers k d t).length := by
      by_cases q : l = k ∧ c = d
      · obtain ⟨q, q'⟩ := q; subst q; subst q'; rw [e1, e2]; rfl
      · rw [an k d q]
    rw [n]; rcases has_set ho hp with ⟨e, q⟩ | ⟨_, hp⟩; subst e; subst q; exact h.count k o d ho; exact h.count k p d hp
  · intro k d q; simp only [Array.size_setIfInBounds] at q; have := (Array.getElem?_eq_some_iff.1 ho).1; rw [an k d (by omega)]; exact h.later k d q
  · intro d k; rw [sz] at k; have := h.fresh d k; rw [he]; refine ⟨fun j => ?_, this.2⟩; rw [an j d (by omega)]; exact this.1 j
  · intro k p w n hp; have w' := w.back (by simp); rcases has_set ho hp with ⟨e, _⟩ | ⟨_, hp⟩; subst e; exact h.gone k o w' n ho; exact h.gone k p w' n hp
  · intro k w; simpa using h.known k (w.back (by simp))
  · intro d z k; dsimp only at k
    have cn : ∀ {g : List Bytes}, (∀ p, s.has s.front p → g.length = (on d p.gave.toList).length) → ∀ p, (s.lives.setIfInBounds l (some { o with now := o.now.modify c (· ++ b) }))[s.front]? = some (some p) → g.length = (on d p.gave.toList).length := fun a p hp => by
      rcases has_set ho hp with ⟨e, q⟩ | ⟨_, hp⟩; subst q; exact a o (e ▸ ho); exact a p hp
    by_cases f : l = s.front
    · rw [if_pos f] at k; rw [Array.getElem?_setIfInBounds] at k; by_cases q : c = d
      · subst q; simp only [if_true, cs] at k; cases k; obtain ⟨g, k⟩ := h.outs c x hx; have len := k.count o (f ▸ ho)
        have mx : c ∉ (if l = s.front ∧ x.old ∧ b.size > 0 then c :: s.mixed else s.mixed) → c ∉ s.mixed ∧ (x.old = true → b = #[]) := fun i => by
          split at i
          · exact absurd (List.mem_cons_self ..) i
          · rename_i n; refine ⟨i, fun o => ?_⟩; have : ¬ b.size > 0 := fun p => n ⟨f, o, p⟩; exact Array.eq_empty_of_size_eq_zero (by omega)
        refine ⟨g, ?_, cn k.count, ?_, ?_, ?_, ?_⟩
        · rw [he]; simp only [Array.toList_append]; rw [← List.append_assoc, k.all, List.append_assoc]
        · intro i j b' z; have lt := (List.getElem?_eq_some_iff.1 z).1; exact (k.voice (mx i).1 j b' z).keep fun m w => keep m c j b' w fun _ => .inl (len ▸ lt)
        · intro i old; have := k.new (mx i).1 old; dsimp only; subst f; rw [e1] at this; simp at this; subst this; rw [e2]; rfl
        · intro i old; have := (mx i).2 old; subst this; simp only [Array.append_empty]; obtain ⟨m, w, e⟩ := k.old (mx i).1 old; refine ⟨m, w.snoc _, ?_⟩
          by_cases q : l = m
          · subst q; rw [e2, Array.append_empty, ← e1]; exact e
          · rw [an m c (fun e => q e.1)]; exact e
        · intro o; have := k.some o; simp only [Array.size_append]; omega
      · rw [if_neg q] at k; obtain ⟨g, k⟩ := h.outs d z k
        have mx : d ∉ (if l = s.front ∧ x.old ∧ b.size > 0 then c :: s.mixed else s.mixed) → d ∉ s.mixed := fun i => by split at i; exact fun n => i (List.mem_cons_of_mem _ n); exact i
        have ke : ∀ m (n : Nat) b', (answers m d t).reverse[n]? = some b' → (answers m d (t ++ [.said l c b])).reverse[n]? = some b' := fun m n b' g => by rw [an m d (fun e => q e.2)]; exact g
        refine ⟨g, ?_, cn k.count, ?_, ?_, ?_, ?_⟩
        · rw [he]; exact k.all
        · intro i j b' z; exact (k.voice (mx i) j b' z).keep fun m _ => ke m j b'
        · intro i old; rw [an _ d (fun e => q e.2)]; exact k.new (mx i) old
        · intro i old; exact (k.old (mx i) old).keep fun m _ => ke m _ _
        · exact k.some
    · rw [if_neg f] at k; obtain ⟨g, k⟩ := h.outs d z k; simp only [f, false_and, if_false]
      refine ⟨g, ?_, cn k.count, ?_, ?_, ?_, ?_⟩
      · rw [he]; exact k.all
      · intro i j b' z; exact (k.voice i j b' z).keep fun m w => keep m d j b' w fun _ => .inr f
      · intro i old; rw [an _ d (fun e => f e.1)]; exact k.new i old
      · intro i old; exact (k.old i old).keep fun m w => keep m d _ _ w fun _ => .inr f

      · exact k.some
theorem Said.told {t s c b x} (h : Said t s) (hx : s.outs[c]? = some x) (p : b.isPrefixOf x.owed) :
    Said (t ++ [.told c b]) { s with outs := s.outs.setIfInBounds c { x with owed := x.owed.extract b.size x.owed.size } } := by
  have an : ∀ l d, answers l d (t ++ [.told c b]) = answers l d t := fun l d => (answers_snoc l d t _).trans rfl
  have he : ∀ d, heard d (t ++ [.told c b]) = heard d t ++ if c = d then b else #[] := fun d => by rw [heard_snoc]; simp [heard]
  have cs : c < s.outs.size := (Array.getElem?_eq_some_iff.1 hx).1
  refine ⟨by simpa using h.real, by simpa using h.size, ?_, ?_, ?_, ?_, ?_, h.was.snoc _, ?_, ?_⟩
  · intro l o d b' k; rw [an]; exact h.now l o d b' k
  · intro l o d k; rw [an]; exact h.count l o d k
  · intro l d k; rw [an]; exact h.later l d k
  · intro d k; simp at k; rw [he, if_neg (by omega)]; simp only [an]; exact ⟨(h.fresh d k).1, by simp [(h.fresh d k).2]⟩
  · intro l o w n k; exact h.gone l o (w.back (by simp)) n k
  · intro l w; exact h.known l (w.back (by simp))
  · have re : ∀ d y y' g, Heard t s d y g → y'.sent = y.sent → y'.old = y.old → (heard d (t ++ [.told c b])).toList ++ y'.owed.toList = (heard d t).toList ++ y.owed.toList → Heard (t ++ [.told c b]) { s with outs := s.outs.setIfInBounds c { x with owed := x.owed.extract b.size x.owed.size } } d y' g := fun d y y' g k a a' a'' => by
      refine ⟨by rw [a'', a]; exact k.all, k.count, ?_, ?_, ?_, ?_⟩
      · intro i j b z; exact (k.voice i j b z).keep fun l _ => by rw [an]; exact id
      · intro i z; rw [an, a]; exact k.new i (a' ▸ z)
      · intro i z; rw [a]; exact (k.old i (a' ▸ z)).keep fun l _ => by rw [an]; exact id
      · rw [a, a']; exact k.some
    intro d y k; dsimp only at k; rw [Array.getElem?_setIfInBounds] at k; by_cases q : c = d
    · subst q; simp only [if_true, cs] at k; cases k; obtain ⟨g, k⟩ := h.outs c x hx; refine ⟨g, re c x _ g k rfl rfl ?_⟩
      rw [he, if_pos rfl]; rw [← Array.isPrefixOf_toList, List.isPrefixOf_iff_prefix] at p; obtain ⟨r, p⟩ := p
      have w : x.owed.size - b.size = r.length := by have := congrArg List.length p; simp at this; omega
      simp only [Array.toList_append, Array.toList_extract, List.append_assoc, List.extract_eq_drop_take, w]; rw [← p]; simp
    · rw [if_neg q] at k; obtain ⟨g, k⟩ := h.outs d y k; exact ⟨g, re d y y g k rfl rfl (by rw [he, if_neg q]; simp)⟩

theorem Said.turn {t s l new old} (h : Said t s) (i : Inv t s) (hn : s.has l new) (ho : s.has s.front old) (n : l ≠ s.front) (z : new.gave.size = s.log.size) (z' : old.gave.size = s.log.size) :
    Said (t ++ [.turn l]) { s with front := l, lives := s.lives.mapIdx fun i o => if i = l then o else none, log := new.gave, outs := s.outs.mapIdx (fun c o => join o (new.now.getD c #[])), mixed := late s new ++ s.mixed } := by
  have an : ∀ k d, answers k d (t ++ [.turn l]) = answers k d t := fun k d => (answers_snoc k d t _).trans rfl
  have he : ∀ d, heard d (t ++ [.turn l]) = heard d t := fun d => by rw [heard_snoc]; simp [heard]
  have only : ∀ j o, (s.lives.mapIdx fun i o => if i = l then o else none)[j]? = some (some o) → j = l ∧ o = new := fun j o h => by
    rw [Array.getElem?_mapIdx] at h; simp only [Option.map_eq_some_iff] at h; obtain ⟨x, hx, r⟩ := h; split at r
    · subst r; subst j; exact ⟨rfl, has_one hn hx⟩
    · cases r
  have b := i.behind l new n hn; rw [List.take_of_length_le (by simp [z])] at b
  have same : ∀ c, (on c old.gave.toList).length = (on c new.gave.toList).length := fun c => by
    obtain ⟨p, hp, r, y, q⟩ := i.front; rw [has_one ho hp] at y q; have : r = [] := List.eq_nil_of_length_eq_zero (by omega)
    subst this; have q := q c; simp only [on, List.filterMap_nil, List.append_nil] at q; rw [← (b.on c).length]; simp only [on, q]
  refine ⟨?_, ?_, ?_, ?_, ?_, ?_, ?_, .inr (by simp), ?_, ?_⟩
  · intro x k; simp only [Array.size_mapIdx]; obtain ⟨j, lt, e⟩ := List.getElem_of_mem k
    have b' := b; clear b; have : ∀ {a b : List (Nat × Msg)}, Pairs Alike a b → (∀ x ∈ a, x.1 < s.outs.size) → ∀ x ∈ b, x.1 < s.outs.size := fun p => by
      induction p with
      | nil => intro _ x k; cases k
      | cons r _ ih => intro a x k; rcases List.mem_cons.1 k with k | k; rw [k, ← r.1]; exact a _ (List.mem_cons_self ..); exact ih (fun x m => a x (List.mem_cons_of_mem _ m)) x k
    exact this b' h.real x k
  · intro j o k; obtain ⟨_, e⟩ := only j o k; subst e; simpa using h.size l o hn
  · intro j o c b' k g; obtain ⟨e, e'⟩ := only j o k; subst e; subst e'; rw [an]; exact h.now j o c b' hn g
  · intro j o c k; obtain ⟨e, e'⟩ := only j o k; subst e; subst e'; rw [an]; exact h.count j o c hn
  · intro j c k; rw [an]; exact h.later j c (by simpa using k)
  · intro c k; rw [he]; simp only [an]; exact h.fresh c (by simpa using k)
  · intro j o _ k g; exact k (only j o g).1
  · intro j w; simp only [Array.size_mapIdx]; rcases w with rfl | w
    · exact h.known 0 (.inl rfl)
    · rcases List.mem_append.1 w with w | w; exact h.known j (.inr w); simp at w; subst w; exact (Array.getElem?_eq_some_iff.1 hn).1
  · intro c x k; simp only [Array.getElem?_mapIdx, Option.map_eq_some_iff] at k; obtain ⟨y, hy, r⟩ := k; subst r; obtain ⟨g, k⟩ := h.outs c y hy
    have len := k.count old ho; have cs := (Array.getElem?_eq_some_iff.1 hy).1
    have cn : ∀ p, (s.lives.mapIdx fun i o => if i = l then o else none)[l]? = some (some p) → g.length = (on c p.gave.toList).length := fun p q => by rw [(only l p q).2, len]; exact same c
    have vo : c ∉ late s new ++ s.mixed → ∀ (j : Nat) b', g[j]? = some b' → Voice c (t ++ [.turn l]) j b' := fun i j b' z => (k.voice (fun h => i (List.mem_append_right _ h)) j b' z).keep fun m _ => by rw [an]; exact id
    have head : (answers l c t).head? = some (new.now.getD c #[]) := by
      have lt : c < new.now.size := by rw [h.size l new hn]; exact cs
      have := h.now l new c new.now[c] hn (Array.getElem?_eq_getElem lt); rw [this]; simp [Array.getD, lt]
    refine ⟨g, ?_, cn, ?_, ?_, ?_, ?_⟩
    · rw [he]; unfold join; split
      · rename_i p; rw [← Array.isPrefixOf_toList, List.isPrefixOf_iff_prefix] at p; obtain ⟨r, p⟩ := p
        simp only [Array.toList_append, Array.toList_extract]; have w : (new.now.getD c #[]).size - y.sent.size = r.length := by have := congrArg List.length p; simp only [List.length_append, Array.length_toList] at this; omega
        rw [← List.append_assoc, k.all, List.append_assoc]; congr 1; rw [← p]; simp only [List.extract_eq_drop_take, w]; simp
      · exact k.all
    · exact vo
    · intro _ o; rw [an]; unfold join at o ⊢; split at o
      · rename_i p; rw [if_pos p]; exact head
      · cases o
    · intro i' o; have i : c ∉ s.mixed := fun h => i' (List.mem_append_right _ h); unfold join at o ⊢; split at o
      · cases o
      · rename_i p; rw [if_neg p]; dsimp only; have v : Voice c t g.length y.sent := by
          cases od : y.old with
          | true => exact k.old i od
          | false => exact ⟨s.front, h.was, by have a := rev_head (k.new i od); rw [h.count s.front old c ho, Nat.add_sub_cancel, ← len] at a; exact a⟩
        exact v.keep fun m _ => by rw [an]; exact id
    · intro o; unfold join at o ⊢; split at o
      · cases o
      · rename_i p; rw [if_neg p]; dsimp only; rcases Nat.eq_zero_or_pos y.sent.size with e | e
        · rw [Array.eq_empty_of_size_eq_zero e] at p; exact absurd (by rw [← Array.isPrefixOf_toList]; simp) p
        · exact e

theorem Said.step {t s a s'} (h : Said t s) (i : Inv t s) (e : step s a = some s') : Said (t ++ [a]) s' := by
  cases a with
  | came c m how =>
    obtain ⟨m', k, e⟩ := bind_some e; split at e
    · split at e
      · cases e; exact h.opened i ‹_›
      · cases e
    · split at e
      · rename_i q; cases e; refine h.quiet (fun _ _ _ => rfl) (by simp) (fun _ => rfl) rfl rfl rfl rfl ?_
        intro x k; simp only [Array.toList_push, List.mem_append, List.mem_singleton] at k; rcases k with k | k; exact h.real x k; subst k; exact q
      · cases e
  | begin => cases e; exact h.begin
  | give l c m how => obtain ⟨o, ho, e⟩ := bind_some e; obtain ⟨m', k, e⟩ := bind_some e; split at e <;> cases e; exact h.give (join_some ho) ‹_›
  | said l c b => obtain ⟨o, ho, e⟩ := bind_some e; obtain ⟨x, hx, e⟩ := bind_some e; cases e; exact h.said (join_some ho) hx
  | told c b => obtain ⟨x, hx, e⟩ := bind_some e; split at e <;> cases e; exact h.told hx ‹_›
  | turn l =>
    obtain ⟨new, hn, e⟩ := bind_some e; obtain ⟨old, ho, e⟩ := bind_some e; split at e
    case isFalse => cases e
    rename_i q; cases e; exact h.turn i (join_some hn) (join_some ho) q.1 q.2.1 q.2.2

theorem holds {t s} (h : check t = some s) : Inv t s ∧ Said t s := by
  have : ∀ (b a : List Act) (s₀ : St), Inv a s₀ → Said a s₀ → run s₀ b = some s → Inv (a ++ b) s ∧ Said (a ++ b) s := by
    intro b; induction b with
    | nil => intro a s₀ i d e; cases e; rw [List.append_nil]; exact ⟨i, d⟩
    | cons x b ih =>
      intro a s₀ i d e; simp only [run, List.foldlM_cons] at e; obtain ⟨s₁, e₁, e⟩ := bind_some e
      have := ih (a ++ [x]) s₁ (i.step e₁) (d.step i e₁) e; simpa using this
  simpa using this t [] first Inv.start Said.start h

/-! ## What a yes means -/

/-- Any program: how it may begin, what may become of it when it gets something or says something, and what may become of it by itself: with
time, by chance, or because one part of it was faster than another. -/
structure Prog where
  State : Type
  begins : State → Prop
  gets : State → Nat → Msg → State → Prop
  says : State → Nat → Bytes → State → Prop
  alone : State → State → Prop

inductive Doing where
  | gets (c : Nat) (m : Msg)
  | says (c : Nat) (b : Bytes)

/-- The program can have done this since it began, and be like this now. -/
inductive Lived (P : Prog) : List Doing → P.State → Prop
  | begins {x} : P.begins x → Lived P [] x
  | gets {d x c m y} : Lived P d x → P.gets x c m y → Lived P (d ++ [.gets c m]) y
  | says {d x c b y} : Lived P d x → P.says x c b y → Lived P (d ++ [.says c b]) y
  | alone {d x y} : Lived P d x → P.alone x y → Lived P d y

/-- What a life did, as midair wrote it down. -/
def doings (l : Nat) (t : List Act) : List Doing := t.filterMap fun
  | .give l' c m how => if l' = l then (change m how).map (.gets c) else none
  | .said l' c b => if l' = l then some (.says c b) else none
  | _ => none
/-- What somebody got who did that. -/
def inputs (d : List Doing) : List (Nat × Msg) := d.filterMap fun | .gets c m => some (c, m) | _ => none

theorem inputs_doings (l t) : inputs (doings l t) = got l t := by
  simp only [inputs, doings, got, List.filterMap_filterMap]; congr 1; funext a; cases a with
  | give l' c m how => dsimp only; split; cases change m how <;> rfl; rfl
  | said l' c b => dsimp only; split <;> rfl
  | _ => rfl

/-- **As if it had always been there.** Whatever the program is like now, the version in front can have got there by itself from its very start,
with nothing else than what came in from outside: everything, on every connection in the order in which it came. Only `rest` it has not got yet,
and that is nothing if as many things were given to it as came in. -/
theorem as_if_always (P : Prog) {t s x} (h : check t = some s) (l : Lived P (doings s.front t) x) :
    ∃ d, Lived P d x ∧ ∃ rest : Nat, (arrived t).length = (inputs d).length + rest ∧
      ∀ c, Pairs Like ((on c (arrived t)).take (on c (inputs d)).length) (on c (inputs d)) ∧ (rest = 0 → Pairs Like (on c (arrived t)) (on c (inputs d))) := by
  obtain ⟨i, _⟩ := holds h; obtain ⟨o, ho, r, n, q⟩ := i.front; refine ⟨_, l, r.length, ?_, fun c => ?_⟩
  · rw [inputs_doings, i.got _ _ ho, i.log.length]; simpa using n
  · rw [inputs_doings, i.got _ _ ho]; have p := i.log.on c; constructor
    · have p := p.take (on c o.gave.toList).length; rw [q c, List.take_append_of_le_length (Nat.le_refl _), List.take_length] at p; exact p
    · intro e; have e := List.eq_nil_of_length_eq_zero e; subst e; have := q c; simp only [on, List.filterMap_nil, List.append_nil] at this; simp only [on, this] at p ⊢; exact p

/-- In the moment when a version takes over, it has got everything, and in one order. -/
theorem all_of_it {t s l} (h : check (t ++ [.turn l]) = some s) : Pairs Alike (arrived t) (inputs (doings l t)) := by
  obtain ⟨s₁, e₁, e⟩ : ∃ s₁, check t = some s₁ ∧ step s₁ (.turn l) = some s := by
    simp only [check, run, List.foldlM_append] at h; obtain ⟨s₁, e₁, e⟩ := bind_some h; exact ⟨s₁, e₁, by simpa using e⟩
  obtain ⟨i, _⟩ := holds e₁; obtain ⟨new, hn, e⟩ := bind_some e; obtain ⟨old, _, e⟩ := bind_some e; split at e
  case isFalse => cases e
  rename_i q; have hn := join_some hn; have b := i.behind l new q.1 hn; rw [List.take_of_length_le (by simp [q.2.1])] at b
  rw [inputs_doings, i.got l new hn]; exact Pairs.trans (R := Alike) (S := Alike) (U := Alike) (fun _ _ _ x y => Alike.trans x y) i.log b

/-- **One voice.** What somebody was told, and what is still on its way there, is one answer after another: one for the time before anything
came from there, and one for each thing that came. Each of them is, from its first byte to its last, what one version said then that was the
program. That holds for every connection that the check does not name. -/
theorem one_voice {t s c x} (h : check t = some s) (hx : s.outs[c]? = some x) (n : c ∉ s.mixed) :
    ∃ g, (heard c t).toList ++ x.owed.toList = flat g ∧ g.length = (on c (got s.front t)).length + 1 ∧ ∀ (i : Nat) b, g[i]? = some b → Voice c t i b := by
  obtain ⟨i, d⟩ := holds h; obtain ⟨g, k⟩ := d.outs c x hx; obtain ⟨o, ho, _⟩ := i.front; have len := k.count o ho
  refine ⟨g ++ [x.sent], ?_, ?_, fun j b z => ?_⟩
  · rw [k.all]; simp [flat]
  · rw [i.got _ _ ho]; simp [len]
  · by_cases lt : j < g.length
    · rw [List.getElem?_append_left lt] at z; exact k.voice n j b z
    · have : j = g.length := by have := (List.getElem?_eq_some_iff.1 z).1; simp at this; omega
      subst this; simp at z; subst z; cases od : x.old with
      | true => exact k.old n od
      | false => exact ⟨s.front, d.was, by have a := rev_head (k.new n od); rw [d.count s.front o c ho, Nat.add_sub_cancel, ← len] at a; exact a⟩

/-- The one that is the program after all this. -/
def frontOf (t : List Act) : Nat := t.foldl (fun f a => match a with | .turn l => l | _ => f) 0
theorem frontOf_is {t s} (h : check t = some s) : s.front = frontOf t := by
  have : ∀ (b : List Act) (s₀ : St) (f : Nat), s₀.front = f → run s₀ b = some s → s.front = b.foldl (fun f a => match a with | .turn l => l | _ => f) f := by
    intro b; induction b with
    | nil => intro s₀ f e h; cases h; exact e
    | cons a b ih =>
      intro s₀ f e h; simp only [run, List.foldlM_cons] at h; obtain ⟨s₁, e₁, h⟩ := bind_some h; refine ih s₁ _ ?_ h; cases a with
      | came c m how => obtain ⟨m', _, e₁⟩ := bind_some e₁; split at e₁ <;> split at e₁ <;> cases e₁ <;> exact e
      | begin => cases e₁; exact e
      | give l c m how => obtain ⟨_, _, e₁⟩ := bind_some e₁; obtain ⟨_, _, e₁⟩ := bind_some e₁; split at e₁ <;> cases e₁; exact e
      | said l c b => obtain ⟨_, _, e₁⟩ := bind_some e₁; obtain ⟨_, _, e₁⟩ := bind_some e₁; cases e₁; exact e
      | told c b => obtain ⟨_, _, e₁⟩ := bind_some e₁; split at e₁ <;> cases e₁; exact e
      | turn l => obtain ⟨_, _, e₁⟩ := bind_some e₁; obtain ⟨_, _, e₁⟩ := bind_some e₁; split at e₁ <;> cases e₁; rfl
  exact this t first 0 rfl h

/-- **Nobody is late.** If the program has said something to the last thing that came from somebody, then the version that takes over has said
something to it too. -/
theorem nobody_late {t s l c a} (h : check (t ++ [.turn l]) = some s) (n : c ∉ s.mixed) (ha : (answers (frontOf t) c t).head? = some a) (some_ : a.size > 0) :
    ∃ b, (answers l c t).head? = some b ∧ b.size > 0 := by
  obtain ⟨s₁, e₁, e⟩ : ∃ s₁, check t = some s₁ ∧ step s₁ (.turn l) = some s := by
    simp only [check, run, List.foldlM_append] at h; obtain ⟨s₁, e₁, e⟩ := bind_some h; exact ⟨s₁, e₁, by simpa using e⟩
  obtain ⟨_, d⟩ := holds e₁; obtain ⟨new, hn, e⟩ := bind_some e; obtain ⟨old, _, e⟩ := bind_some e; split at e
  case isFalse => cases e
  have hn := join_some hn; cases e; rw [← frontOf_is e₁] at ha
  by_cases lt : c < s₁.outs.size
  case neg => rw [(d.fresh c (by omega)).1] at ha; cases ha; cases some_
  obtain ⟨g, k⟩ := d.outs c s₁.outs[c] (Array.getElem?_eq_getElem lt); have i : c ∉ s₁.mixed := fun h => n (List.mem_append_right _ h)
  have sent : s₁.outs[c].sent.size > 0 := by
    cases o : s₁.outs[c].old with
    | true => exact k.some o
    | false => have := k.new i o; rw [ha] at this; cases this; exact some_
  have lt' : c < new.now.size := by rw [d.size l new hn]; exact lt
  refine ⟨new.now[c], d.now l new c _ hn (Array.getElem?_eq_getElem lt'), ?_⟩; rcases Nat.eq_zero_or_pos new.now[c].size with z | z
  · refine absurd (List.mem_append_left _ ?_) n; simp only [late, List.mem_filter, List.mem_range, Bool.and_eq_true, beq_iff_eq, decide_eq_true_eq]; exact ⟨lt, by simpa [Array.getD, lt] using sent, by simpa [Array.getD, lt'] using z⟩
  · exact z

#print axioms as_if_always
#print axioms nobody_late
#print axioms all_of_it
#print axioms one_voice

/-! ## Reading what midair wrote down

One act after the other: a byte that says which one, numbers with four bytes each, and texts with their length before them. -/

abbrev Read := StateT Nat (ReaderT ByteArray Option)
def byte : Read UInt8 := do let b ← read; let i ← get; if h : i < b.size then set (i + 1); return b[i] else failure
def num : Read Nat := do let a ← byte; let b ← byte; let c ← byte; let d ← byte; return a.toNat + b.toNat * 256 + c.toNat * 65536 + d.toNat * 16777216
def text : Read Bytes := do let n ← num; let b ← read; let i ← get; if i + n ≤ b.size then set (i + n); return (b.extract i (i + n)).data else failure
def message : Read (Msg × List Piece) := do
  let m ← match ← byte with | 0 => Msg.opened <$> num | 1 => Msg.data <$> text | 2 => pure .hung | _ => failure
  let n ← num; let mut how := #[]
  for _ in [0:n] do how := how.push (← match ← byte with | 0 => Piece.same <$> text | 1 => Piece.name <$> text <*> text | 2 => Piece.size <$> text <*> text | _ => failure)
  return (m, how.toList)
def act : Read Act := do match ← byte with
  | 0 => let c ← num; let (m, how) ← message; return .came c m how
  | 1 => return .begin
  | 2 => let l ← num; let c ← num; let (m, how) ← message; return .give l c m how
  | 3 => return .said (← num) (← num) (← text)
  | 4 => return .told (← num) (← text)
  | 5 => return .turn (← num)
  | _ => failure
/-- All acts, in order. Nothing may be left over. -/
def acts (b : ByteArray) : Option (List Act) := Id.run do
  let mut i := 0; let mut all := #[]
  for _ in [0:b.size] do
    if i ≥ b.size then break
    match (act.run i).run b with | some (a, j) => all := all.push a; i := j | none => return none
  return some all.toList

def Act.say : Act → String
  | .came c _ _ => s!"something came in on connection {c}" | .begin => "a life began" | .give l c _ _ => s!"life {l} got something on connection {c}"
  | .said l c b => s!"life {l} said {b.size} bytes on connection {c}" | .told c b => s!"connection {c} was told {b.size} bytes" | .turn l => s!"life {l} took over"
/-- Which act was the first that may not be. -/
def wrong (t : List Act) : String := Id.run do
  let mut s := first; let mut k := 0; for a in t do
    match step s a with | some s' => s := s'; k := k + 1 | none => return s!"no, at act {k}: {a.say}, and it was not the time for that"
  return "no"

end Midair.Life
open Midair.Life in
def main (args : List String) : IO UInt32 := do
  let mut bad : UInt32 := 0; for a in args do
    let t ← match acts (← IO.FS.readBinFile a) with | some t => pure t | none => IO.println s!"{a}: no, it cannot be read"; bad := 1; continue
    match check t with
    | none => IO.println s!"{a}: {wrong t}"; bad := 1
    | some s => let n := (t.filter fun | .turn _ => true | _ => false).length; let m := s.mixed.eraseDups; IO.println s!"{a}: yes. {(arrived t).length} things came in on {s.outs.size} connections, {n} updates, {if m.isEmpty then "every answer from one version" else s!"answers from more than one version on {m}"}"
  return bad
