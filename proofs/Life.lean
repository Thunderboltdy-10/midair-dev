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

`Calls`, further down, says the same about what the program asks others, such as a database: what a version is told was really answered back then,
only the one in front asks, and nothing is asked twice.

`Ends`, `Prints` and `Names`, at the end, are about who hangs up when, what a program prints, and names: those that midair itself changes in what
goes out and comes back after an update, and those of computers that were looked up.

What is taken as given: that midair writes down what it does, and that a running program is one that only knows what it gets. What is not in here
yet: the files that a program writes, and the time and the chance that a new version is told while it catches up.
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

/-! # What a program asks others, and the names it gives

A program does not only answer, it also asks: a database, a bank. Nobody there may be asked twice for the same thing, and the new version has to
hear what was really answered back then. midair writes that down as well, and `Calls.check` reads it. What a yes means:

* `nothing_made_up`: whatever a version is told in a call was really said by somebody outside, before.
* `only_who_is_in_front`: whoever is asked outside is asked by the version that is the program at that moment, or by one that called there itself
  at its own start, for something that nobody had ever asked. The check counts those.
* `nothing_twice`: what goes outside is what the version said there, in that order, and no part of it goes there twice.
* `the_same_question`: a version is told an answer only if it has put the same question, word for word. The check counts the ones where the
  question was another one.
* `names_of_its_own`: when a name in something is replaced, then by one that this version has really given. -/
namespace Calls

inductive Deed where
  | act (a : Act)
  /-- A life gets through to somebody outside. -/
  | reach (l k : Nat)
  /-- A life says something in a call. -/
  | asks (l k : Nat) (b : Bytes)
  /-- That goes outside. -/
  | sent (l k : Nat) (b : Bytes)
  /-- Somebody outside says something in a call. These are counted, in all calls together. -/
  | back (k : Nat) (b : Bytes)
  /-- A life is told the n-th of them. -/
  | hears (l k n : Nat) (how : List Piece)
deriving Inhabited

/-! ## What happened, said without the check -/

def front (t : List Deed) : Nat := t.foldl (fun f d => match d with | .act (.turn l) => l | _ => f) 0
def asked (l k : Nat) (t : List Deed) : List UInt8 := t.flatMap fun | .asks l' k' b => if l' = l ∧ k' = k then b.toList else [] | _ => []
def went (l k : Nat) (t : List Deed) : List UInt8 := t.flatMap fun | .sent l' k' b => if l' = l ∧ k' = k then b.toList else [] | _ => []
/-- What came back, in all calls. -/
def backs (t : List Deed) : List (Nat × Bytes) := t.filterMap fun | .back k b => some (k, b) | _ => none
/-- What had gone out in a call since something last came back there. The last thing first. -/
def since' (k : Nat) : List Deed → List UInt8
  | [] => []
  | .sent _ k' b :: r => if k' = k then since' k r ++ b.toList else since' k r
  | .back k' _ :: r => if k' = k then [] else since' k r
  | _ :: r => since' k r
def since (k : Nat) (t : List Deed) : List UInt8 := since' k t.reverse
/-- All that a life said in one place: on a connection, or in a call. -/
def text (l : Nat) (call : Bool) (c : Nat) (t : List Deed) : List UInt8 := t.flatMap fun
  | .act (.said l' c' b) => if l' = l ∧ call = false ∧ c' = c then b.toList else []
  | .asks l' k b => if l' = l ∧ call = true ∧ k = c then b.toList else []
  | _ => []
def Part (a b : List UInt8) : Prop := ∃ x y, b = x ++ a ++ y

/-! ## The check -/

/-- A list that is as long as it has to be. -/
def put (d : α) (a : Array α) (i : Nat) (x : α) : Array α := if h : i < a.size then a.set i x else (a ++ Array.replicate (i - a.size) d).push x
theorem put_get (d : α) (a : Array α) (i x j) : (put d a i x).getD j d = if i = j then x else a.getD j d := by
  unfold put; split
  · rename_i h; simp only [Array.getD_eq_getD_getElem?, Array.getElem?_set]; split
    · subst_vars; simp
    · rfl
  · rename_i h; simp only [Array.getD_eq_getD_getElem?, Array.getElem?_push, Array.getElem?_append, Array.size_append, Array.size_replicate]
    have e : a.size + (i - a.size) = i := by omega
    simp only [e, Array.getElem?_replicate]; by_cases k : i = j
    · subst k; simp
    · have k' : ¬ j = i := fun e => k e.symm
      simp only [k, k', if_false]; split
      · rfl
      · rw [Array.getElem?_eq_none (by omega)]; split <;> simp_all

/-- One text for each life and place. -/
abbrev Table := Array (Array Bytes)
def Table.at (t : Table) (l k : Nat) : Bytes := (t.getD l #[]).getD k #[]
def Table.put (t : Table) (l k : Nat) (b : Bytes) : Table := Calls.put #[] t l (Calls.put #[] (t.getD l #[]) k b)
theorem Table.put_at (t : Table) (l k b l' k') : (t.put l k b).at l' k' = if l = l' ∧ k = k' then b else t.at l' k' := by
  unfold Table.put Table.at; rw [put_get]; by_cases h : l = l'
  · subst h; simp only [if_true, true_and]; rw [put_get]
  · simp [h]

structure St where
  front : Nat := 0
  /-- What came back: in which call, what had been asked there since the time before, and what it was. -/
  backs : Array (Nat × Bytes × Bytes) := #[]
  /-- What has gone out in each call since something came back. -/
  out : Array Bytes := #[]
  /-- Who called there while it was still out of sight. -/
  own : Array (Option Nat) := #[]
  /-- What each life has asked in each call since it heard something there, and what of it is still to go outside. -/
  asks : Table := #[]
  owed : Table := #[]
  /-- All that each life has said on connections and in calls. -/
  said : Table := #[]
  told : Table := #[]
  /-- Who was told what although they had asked otherwise. -/
  other : List (Nat × Nat × Nat) := []
deriving Inhabited

def St.speaks (s : St) (l k : Nat) : Bool := l == s.front || s.own.getD k none == some l

/-- Whether a text is a part of another one. -/
def isPart (a b : Bytes) : Bool := (List.range (b.size + 1)).any fun i => b.getD i 0 == a.getD 0 0 && b.extract i (i + a.size) == a
def St.knows (s : St) (l : Nat) (b : Bytes) : Bool := (s.said.getD l #[]).any (isPart b) || (s.told.getD l #[]).any (isPart b)
/-- Every name that is put in place of another one is one that this life has given. -/
def St.named (s : St) (l : Nat) (how : List Piece) : Bool := how.all fun | .name _ b => s.knows l b | _ => true

/-- What the one that takes over has asked and the one before has not. -/
def rest (out asks : Bytes) : Bytes := if out.isPrefixOf asks then asks.extract out.size asks.size else #[]

def St.next1 (s : St) (l k : Nat) : Bytes := if s.own.getD k none == some l then s.owed.at l k else rest (s.out.getD k #[]) (s.asks.at l k)
/-- What is still to go outside when this one takes over. -/
def St.next (s : St) (l : Nat) : Array Bytes := (Array.range (max (s.asks.getD l #[]).size (s.owed.getD l #[]).size)).map (s.next1 l)

def step (s : St) : Deed → Option St
  | .act (.said l c b) => some { s with said := s.said.put l c (s.said.at l c ++ b) }
  | .act (.give l _ _ how) => if s.named l how then some s else none
  | .act (.came _ _ how) => if s.named s.front how then some s else none
  | .act (.turn l) => if l > s.front then
      some { s with front := l, owed := Calls.put #[] s.owed l (s.next l) } else none
  | .act _ => some s
  | .reach l k => if s.own.getD k none == none then some { s with own := if l = s.front then s.own else Calls.put none s.own k (some l), owed := if l = s.front then s.owed else s.owed.put l k #[] } else none
  | .asks l k b => some { s with asks := s.asks.put l k (s.asks.at l k ++ b), told := s.told.put l k (s.told.at l k ++ b), owed := if s.speaks l k then s.owed.put l k (s.owed.at l k ++ b) else s.owed }
  | .sent l k b => if s.speaks l k && b.isPrefixOf (s.owed.at l k) then some { s with owed := s.owed.put l k ((s.owed.at l k).extract b.size (s.owed.at l k).size), out := Calls.put #[] s.out k (s.out.getD k #[] ++ b) } else none
  | .back k b => some { s with backs := s.backs.push (k, s.out.getD k #[], b), out := Calls.put #[] s.out k #[] }
  | .hears l k n how => do
    let (_, q, b) ← s.backs[n]?
    let _ ← change (.data b) how
    if s.named l how then
      (if q.isPrefixOf (s.asks.at l k) then some { s with asks := s.asks.put l k ((s.asks.at l k).extract q.size (s.asks.at l k).size) }
      else some { s with asks := s.asks.put l k #[], other := (l, k, n) :: s.other })
    else none

def run (s : St) (t : List Deed) : Option St := t.foldlM step s
def check (t : List Deed) : Option St := run {} t

/-! ## The proof -/

theorem front_snoc (t d) : front (t ++ [d]) = match d with | .act (.turn l) => l | _ => front t := by simp only [front, List.foldl_append, List.foldl_cons, List.foldl_nil]
theorem asked_snoc (l k t d) : asked l k (t ++ [d]) = asked l k t ++ asked l k [d] := by simp [asked]
theorem went_snoc (l k t d) : went l k (t ++ [d]) = went l k t ++ went l k [d] := by simp [went]
theorem backs_snoc (t d) : backs (t ++ [d]) = backs t ++ backs [d] := by simp [backs]
theorem text_snoc (l i c t d) : text l i c (t ++ [d]) = text l i c t ++ text l i c [d] := by simp [text]
theorem since_snoc (k t d) : since k (t ++ [d]) = match d with | .sent _ k' b => if k' = k then since k t ++ b.toList else since k t | .back k' _ => if k' = k then [] else since k t | _ => since k t := by
  simp only [since, List.reverse_append, List.reverse_cons, List.reverse_nil, List.nil_append, List.cons_append]; cases d <;> rfl

theorem isPart_is {a b} (h : isPart a b = true) : Part a.toList b.toList := by
  simp only [isPart, List.any_eq_true, Bool.and_eq_true, beq_iff_eq] at h; obtain ⟨i, _, _, e⟩ := h
  have e := congrArg Array.toList e; simp only [Array.toList_extract, List.extract_eq_drop_take] at e
  refine ⟨b.toList.take i, (b.toList.drop i).drop (i + a.size - i), ?_⟩; rw [← e, List.append_assoc, List.take_append_drop, List.take_append_drop]

structure Inv (t : List Deed) (s : St) : Prop where
  front : s.front = front t
  backs : ∀ n k q b, s.backs[n]? = some (k, q, b) → ∃ t₀ t₁, t = t₀ ++ .back k b :: t₁ ∧ (backs t₀).length = n ∧ q.toList = since k t₀
  count : s.backs.size = (Calls.backs t).length
  out : ∀ k, (s.out.getD k #[]).toList = since k t
  own : ∀ k l, s.own.getD k none = some l → .reach l k ∈ t
  asks : ∀ l k, ∃ p, asked l k t = p ++ (s.asks.at l k).toList
  said : ∀ l c, (s.said.at l c).toList = text l false c t
  told : ∀ l c, (s.told.at l c).toList = text l true c t
  owed : ∀ l k, s.speaks l k = true → (went l k t ++ (s.owed.at l k).toList).Sublist (asked l k t)
  went : ∀ l k, (Calls.went l k t).Sublist (asked l k t)
  quiet : ∀ l k, s.front < l → s.own.getD k none ≠ some l → Calls.went l k t = []

theorem Inv.start : Inv [] {} := by
  refine ⟨rfl, ?_, rfl, ?_, ?_, ?_, ?_, ?_, ?_, ?_, ?_⟩ <;> intros <;> simp_all [Table.at, since, since', text, asked, Calls.went]

theorem next_at (s : St) (l k) : (s.next l).getD k #[] = s.next1 l k := by
  unfold St.next; rw [Array.getD_eq_getD_getElem?, Array.getElem?_map, Array.getElem?_range]; split
  · rfl
  · rename_i h; have a : s.asks.at l k = #[] := by unfold Table.at; rw [Array.getD_eq_getD_getElem?, Array.getElem?_eq_none (by omega)]; rfl
    have o : s.owed.at l k = #[] := by unfold Table.at; rw [Array.getD_eq_getD_getElem?, Array.getElem?_eq_none (by omega)]; rfl
    simp [St.next1, a, o, rest]
theorem turn_at (s : St) (l j k) : Table.at (Calls.put #[] s.owed l (s.next l)) j k = if l = j then s.next1 l k else s.owed.at j k := by
  unfold Table.at; rw [put_get]; split
  · exact next_at s l k
  · rfl

/-- What is left of something that began with something else. -/
theorem after {a b : Bytes} (h : a.isPrefixOf b = true) : b.toList = a.toList ++ (b.extract a.size b.size).toList := by
  rw [← Array.isPrefixOf_toList, List.isPrefixOf_iff_prefix] at h; obtain ⟨r, h⟩ := h
  have w : b.size - a.size = r.length := by have := congrArg List.length h; simp only [List.length_append, Array.length_toList] at this; omega
  simp only [Array.toList_extract, List.extract_eq_drop_take, w]; rw [← h]; simp
theorem rest_ends (a b : Bytes) : ∃ p, b.toList = p ++ (rest a b).toList := by
  unfold rest; split
  · exact ⟨_, after ‹_›⟩
  · exact ⟨b.toList, by simp⟩

/-- Nothing that the check looks at has changed. -/
theorem Inv.same {t s d} (h : Inv t s) (f : Calls.front (t ++ [d]) = Calls.front t) (b : Calls.backs [d] = []) (o : ∀ k, since k (t ++ [d]) = since k t)
    (a : ∀ l k, asked l k [d] = []) (w : ∀ l k, Calls.went l k [d] = []) (x : ∀ l i c, text l i c [d] = []) : Inv (t ++ [d]) s := by
  refine ⟨f ▸ h.front, ?_, ?_, ?_, ?_, ?_, ?_, ?_, ?_, ?_, ?_⟩
  · intro n k q b' e; obtain ⟨t₀, t₁, r, g⟩ := h.backs n k q b' e; exact ⟨t₀, t₁ ++ [d], by rw [r]; simp, g⟩
  · rw [backs_snoc, b, List.append_nil]; exact h.count
  · intro k; rw [o]; exact h.out k
  · intro k l e; exact List.mem_append_left _ (h.own k l e)
  · intro l k; rw [asked_snoc, a, List.append_nil]; exact h.asks l k
  · intro l c; rw [text_snoc, x, List.append_nil]; exact h.said l c
  · intro l c; rw [text_snoc, x, List.append_nil]; exact h.told l c
  · intro l k e; rw [asked_snoc, a, went_snoc, w, List.append_nil, List.append_nil]; exact h.owed l k e
  · intro l k; rw [asked_snoc, a, went_snoc, w, List.append_nil, List.append_nil]; exact h.went l k
  · intro l k e g; rw [went_snoc, w, List.append_nil]; exact h.quiet l k e g

theorem keep {t : List Deed} {s : St} (h : Inv t s) (d) : ∀ n k q b, s.backs[n]? = some (k, q, b) → ∃ t₀ t₁, t ++ [d] = t₀ ++ .back k b :: t₁ ∧ (backs t₀).length = n ∧ q.toList = since k t₀ :=
  fun n k q b e => by obtain ⟨t₀, t₁, r, g⟩ := h.backs n k q b e; exact ⟨t₀, t₁ ++ [d], by rw [r]; simp, g⟩

theorem Inv.step {t s d s'} (h : Inv t s) (e : step s d = some s') : Inv (t ++ [d]) s' := by
  have hb := keep h d; have ho : ∀ k l, s.own.getD k none = some l → .reach l k ∈ t ++ [d] := fun k l e => List.mem_append_left _ (h.own k l e)
  cases d with
  | act a => cases a with
    | came c m how => simp only [Calls.step] at e; split at e <;> cases e; exact h.same (by rw [front_snoc]) rfl (fun k => by rw [since_snoc]) (fun _ _ => rfl) (fun _ _ => rfl) (fun _ _ _ => rfl)
    | begin => cases e; exact h.same (by rw [front_snoc]) rfl (fun k => by rw [since_snoc]) (fun _ _ => rfl) (fun _ _ => rfl) (fun _ _ _ => rfl)
    | give l c m how => simp only [Calls.step] at e; split at e <;> cases e; exact h.same (by rw [front_snoc]) rfl (fun k => by rw [since_snoc]) (fun _ _ => rfl) (fun _ _ => rfl) (fun _ _ _ => rfl)
    | told c b => cases e; exact h.same (by rw [front_snoc]) rfl (fun k => by rw [since_snoc]) (fun _ _ => rfl) (fun _ _ => rfl) (fun _ _ _ => rfl)
    | said l c b =>
      cases e; refine ⟨by rw [front_snoc]; exact h.front, hb, ?_, ?_, ho, ?_, ?_, ?_, ?_, ?_, ?_⟩
      · rw [backs_snoc]; simpa [Calls.backs] using h.count
      · intro k; rw [since_snoc]; exact h.out k
      · intro l k; rw [asked_snoc]; simpa [asked] using h.asks l k
      · intro l' c'; rw [text_snoc, Table.put_at]; split
        · rename_i q; obtain ⟨r, r'⟩ := q; subst r; subst r'; rw [Array.toList_append, h.said]; congr 1; simp [text]
        · rename_i q; rw [h.said]; simp [text]; intro a b; exact absurd ⟨a, b⟩ q
      · intro l' c'; rw [text_snoc, h.told]; simp [text]
      · intro l k e; rw [asked_snoc, went_snoc]; simpa [asked, Calls.went] using h.owed l k e
      · intro l k; rw [asked_snoc, went_snoc]; simpa [asked, Calls.went] using h.went l k
      · intro l k e g; rw [went_snoc]; simpa [Calls.went] using h.quiet l k e g
    | turn l =>
      simp only [Calls.step] at e; split at e <;> cases e; rename_i lt
      refine ⟨by rw [front_snoc], hb, ?_, ?_, ho, ?_, ?_, ?_, ?_, ?_, ?_⟩
      · rw [backs_snoc]; simpa [Calls.backs] using h.count
      · intro k; rw [since_snoc]; exact h.out k
      · intro l k; rw [asked_snoc]; simpa [asked] using h.asks l k
      · intro l' c'; rw [text_snoc, h.said]; simp [text]
      · intro l' c'; rw [text_snoc, h.told]; simp [text]
      · intro j k e; rw [asked_snoc, went_snoc, turn_at]; simp only [asked, Calls.went, List.flatMap_cons, List.flatMap_nil, List.append_nil]; split
        · subst j; unfold St.next1; split
          · rename_i o; exact h.owed l k (by simp only [St.speaks, o, Bool.or_true])
          · rename_i o; have := h.quiet l k lt (by simpa using o); rw [Calls.went] at this; rw [this]; obtain ⟨p, a⟩ := h.asks l k; obtain ⟨r, b⟩ := rest_ends (s.out.getD k #[]) (s.asks.at l k)
            rw [asked] at a; rw [a, b, ← List.append_assoc]; exact List.sublist_append_right _ _
        · rename_i n; refine h.owed j k ?_; simp only [St.speaks, Bool.or_eq_true, beq_iff_eq] at e ⊢; rcases e with e | e; exact absurd e.symm n; exact .inr e
      · intro l k; rw [asked_snoc, went_snoc]; simpa [asked, Calls.went] using h.went l k
      · intro j k e g; rw [went_snoc]; simpa [Calls.went] using h.quiet j k (Nat.lt_trans lt e) g
  | reach l k =>
    simp only [Calls.step] at e; split at e <;> cases e; rename_i free; simp only [beq_iff_eq] at free
    refine ⟨by rw [front_snoc]; exact h.front, hb, ?_, ?_, ?_, ?_, ?_, ?_, ?_, ?_, ?_⟩
    · rw [backs_snoc]; simpa [Calls.backs] using h.count
    · intro k; rw [since_snoc]; exact h.out k
    · intro k' l' e; dsimp only at e; split at e
      · exact ho k' l' e
      · rw [put_get] at e; split at e
        · cases e; subst_vars; simp
        · exact ho k' l' e
    · intro l k; rw [asked_snoc]; simpa [asked] using h.asks l k
    · intro l' c'; rw [text_snoc, h.said]; simp [text]
    · intro l' c'; rw [text_snoc, h.told]; simp [text]
    · intro j i e; rw [asked_snoc, went_snoc]; simp only [asked, Calls.went, List.flatMap_cons, List.flatMap_nil, List.append_nil]; split
      · rename_i f; rw [if_pos f] at e; exact h.owed j i e
      · rename_i f; rw [if_neg f] at e; rw [Table.put_at]; split
        · simpa using h.went j i
        · rename_i n; refine h.owed j i ?_; simp only [St.speaks, Bool.or_eq_true, beq_iff_eq] at e ⊢; rcases e with e | e; exact .inl e; rw [put_get] at e; split at e
          · cases e; exact absurd ⟨rfl, ‹_›⟩ n
          · exact .inr e
    · intro l k; rw [asked_snoc, went_snoc]; simpa [asked, Calls.went] using h.went l k
    · intro j i e g; rw [went_snoc]; have : s.own.getD i none ≠ some j := by
        intro q; apply g; dsimp only; split; exact q; rw [put_get]; split
        · subst_vars; rw [free] at q; cases q
        · exact q
      simpa [Calls.went] using h.quiet j i e this
  | asks l k b =>
    cases e; refine ⟨by rw [front_snoc]; exact h.front, hb, ?_, ?_, ho, ?_, ?_, ?_, ?_, ?_, ?_⟩
    · rw [backs_snoc]; simpa [Calls.backs] using h.count
    · intro k; rw [since_snoc]; exact h.out k
    · intro j i; rw [asked_snoc, Table.put_at]; obtain ⟨p, a⟩ := h.asks j i; refine ⟨p, ?_⟩; split
      · rename_i q; obtain ⟨r, r'⟩ := q; subst r; subst r'; rw [a]; simp [asked]
      · rename_i q; rw [a]; simp [asked]; intro a b; exact absurd ⟨a, b⟩ q
    · intro l' c'; rw [text_snoc, h.said]; simp [text]
    · intro l' c'; rw [text_snoc, Table.put_at]; split
      · rename_i q; obtain ⟨r, r'⟩ := q; subst r; subst r'; rw [Array.toList_append, h.told]; congr 1; simp [text]
      · rename_i q; rw [h.told]; simp [text]; intro a b; exact absurd ⟨a, b⟩ q
    · intro j i e; have e : s.speaks j i = true := e; have w := h.owed j i e; rw [asked_snoc, went_snoc]; by_cases q : l = j ∧ k = i
      · obtain ⟨r, r'⟩ := q; subst r; subst r'; dsimp only; rw [if_pos e, Table.put_at, if_pos ⟨rfl, rfl⟩]; simp only [asked, Calls.went, List.flatMap_cons, List.flatMap_nil, List.append_nil, and_self, if_true, Array.toList_append] at w ⊢; rw [← List.append_assoc]; exact w.append (List.Sublist.refl _)
      · dsimp only; have z : Table.at (if s.speaks l k = true then s.owed.put l k (s.owed.at l k ++ b) else s.owed) j i = s.owed.at j i := by split; rw [Table.put_at, if_neg q]; rfl
        rw [z]; simpa [asked, Calls.went, q] using w
    · intro j i; rw [asked_snoc, went_snoc]; simp only [Calls.went, List.flatMap_cons, List.flatMap_nil, List.append_nil]; exact (h.went j i).trans (List.sublist_append_left _ _)
    · intro l k e g; rw [went_snoc]; simpa [Calls.went] using h.quiet l k e g
  | sent l k b =>
    simp only [Calls.step] at e; split at e <;> cases e; rename_i ok; simp only [Bool.and_eq_true] at ok; obtain ⟨sp, pre⟩ := ok
    have w := h.owed l k sp; rw [after pre, ← List.append_assoc] at w
    refine ⟨by rw [front_snoc]; exact h.front, hb, ?_, ?_, ho, ?_, ?_, ?_, ?_, ?_, ?_⟩
    · rw [backs_snoc]; simpa [Calls.backs] using h.count
    · intro i; rw [since_snoc, put_get]; dsimp only; by_cases q : k = i
      · subst q; rw [if_pos rfl, if_pos rfl, Array.toList_append, h.out]
      · rw [if_neg q, if_neg q]; exact h.out i
    · intro l k; rw [asked_snoc]; simpa [asked] using h.asks l k
    · intro l' c'; rw [text_snoc, h.said]; simp [text]
    · intro l' c'; rw [text_snoc, h.told]; simp [text]
    · intro j i e; rw [asked_snoc, went_snoc, Table.put_at]; by_cases q : l = j ∧ k = i
      · obtain ⟨r, r'⟩ := q; subst r; subst r'; simpa [asked, Calls.went] using w
      · simpa [asked, Calls.went, q] using h.owed j i e
    · intro j i; rw [asked_snoc, went_snoc]; by_cases q : l = j ∧ k = i
      · obtain ⟨r, r'⟩ := q; subst r; subst r'; simpa [asked, Calls.went] using (List.sublist_append_left _ _).trans w
      · simpa [asked, Calls.went, q] using h.went j i
    · intro j i e g; rw [went_snoc, h.quiet j i e g]; simp only [Calls.went, List.flatMap_cons, List.flatMap_nil, List.append_nil, List.nil_append]; rw [if_neg]; rintro ⟨r, r'⟩; subst r; subst r'
      simp only [St.speaks, Bool.or_eq_true, beq_iff_eq] at sp; rcases sp with sp | sp; exact absurd sp (Nat.ne_of_gt e); exact g sp
  | back k b =>
    cases e; refine ⟨by rw [front_snoc]; exact h.front, ?_, ?_, ?_, ho, ?_, ?_, ?_, ?_, ?_, ?_⟩
    · intro n k' q b' e; dsimp only at e; rw [Array.getElem?_push] at e; split at e
      · cases e; exact ⟨t, [], rfl, by rw [← h.count]; symm; assumption, h.out k⟩
      · exact hb n k' q b' e
    · rw [backs_snoc]; simp [Calls.backs, h.count]
    · intro i; rw [since_snoc, put_get]; dsimp only; by_cases q : k = i
      · subst q; rw [if_pos rfl, if_pos rfl]
      · rw [if_neg q, if_neg q]; exact h.out i
    · intro l k; rw [asked_snoc]; simpa [asked] using h.asks l k
    · intro l' c'; rw [text_snoc, h.said]; simp [text]
    · intro l' c'; rw [text_snoc, h.told]; simp [text]
    · intro l k e; rw [asked_snoc, went_snoc]; simpa [asked, Calls.went] using h.owed l k e
    · intro l k; rw [asked_snoc, went_snoc]; simpa [asked, Calls.went] using h.went l k
    · intro l k e g; rw [went_snoc]; simpa [Calls.went] using h.quiet l k e g
  | hears l k n how =>
    obtain ⟨⟨k', q, b⟩, hn, e⟩ := bind_some e; obtain ⟨m, hm, e⟩ := bind_some e
    have z : ∀ x o, (∃ p, asked l k t = p ++ x.toList) → Inv (t ++ [.hears l k n how]) { s with asks := s.asks.put l k x, other := o } := fun x o a => by
      refine ⟨by rw [front_snoc]; exact h.front, hb, ?_, ?_, ho, ?_, ?_, ?_, ?_, ?_, ?_⟩
      · rw [backs_snoc]; simpa [Calls.backs] using h.count
      · intro k; rw [since_snoc]; exact h.out k
      · intro j i; rw [asked_snoc, Table.put_at]; split
        · rename_i q; obtain ⟨r, r'⟩ := q; subst r; subst r'; simpa [asked] using a
        · simpa [asked] using h.asks j i
      · intro l' c'; rw [text_snoc, h.said]; simp [text]
      · intro l' c'; rw [text_snoc, h.told]; simp [text]
      · intro l k e; rw [asked_snoc, went_snoc]; simpa [asked, Calls.went] using h.owed l k e
      · intro l k; rw [asked_snoc, went_snoc]; simpa [asked, Calls.went] using h.went l k
      · intro l k e g; rw [went_snoc]; simpa [Calls.went] using h.quiet l k e g
    obtain ⟨p, a⟩ := h.asks l k; split at e
    · split at e <;> cases e
      · have pre : q.isPrefixOf (s.asks.at l k) = true := ‹_›; exact z _ _ ⟨p ++ q.toList, by rw [a, after pre]; simp⟩
      · exact z _ _ ⟨asked l k t, by simp⟩
    · cases e

theorem holds {t s} (h : check t = some s) : Inv t s := by
  have : ∀ (b a : List Deed) (s₀ : St), Inv a s₀ → run s₀ b = some s → Inv (a ++ b) s := by
    intro b; induction b with
    | nil => intro a s₀ i e; cases e; rw [List.append_nil]; exact i
    | cons x b ih => intro a s₀ i e; simp only [run, List.foldlM_cons] at e; obtain ⟨s₁, e₁, e⟩ := bind_some e; have := ih (a ++ [x]) s₁ (i.step e₁) e; simpa using this
  simpa using this t [] {} Inv.start h

/-- What was before one of the deeds, and what the check made of it. -/
theorem at_it {t₀ d t₁ s} (h : check (t₀ ++ d :: t₁) = some s) : ∃ s₀ s₁, Inv t₀ s₀ ∧ step s₀ d = some s₁ ∧ run s₁ t₁ = some s := by
  simp only [check, run, List.foldlM_append, List.foldlM_cons] at h; obtain ⟨s₀, e₀, h⟩ := bind_some h; obtain ⟨s₁, e₁, h⟩ := bind_some h; exact ⟨s₀, s₁, holds e₀, e₁, h⟩

/-! ## What a yes means -/

/-- **Nothing is made up.** What a version is told in a call has come from outside before, and is as it was, but for names. -/
theorem nothing_made_up {t₀ t₁ s l k n how} (h : check (t₀ ++ .hears l k n how :: t₁) = some s) : ∃ k' b m, (backs t₀)[n]? = some (k', b) ∧ change (.data b) how = some m := by
  obtain ⟨s₀, s₁, i, e, _⟩ := at_it h; obtain ⟨⟨k', q, b⟩, hn, e⟩ := bind_some e; obtain ⟨m, hm, _⟩ := bind_some e
  obtain ⟨a, c, r, len, _⟩ := i.backs n k' q b hn; refine ⟨k', b, m, ?_, hm⟩
  have z : backs (a ++ .back k' b :: c) = backs a ++ (k', b) :: backs c := by unfold Calls.backs; rw [List.filterMap_append]; rfl
  rw [r, z, ← len, List.getElem?_append_right (Nat.le_refl _), Nat.sub_self]; rfl

/-- **Only who is in front** asks somebody outside, or who called there itself while it was out of sight. -/
theorem only_who_is_in_front {t₀ t₁ s l k b} (h : check (t₀ ++ .sent l k b :: t₁) = some s) : l = front t₀ ∨ .reach l k ∈ t₀ := by
  obtain ⟨s₀, s₁, i, e, _⟩ := at_it h; simp only [step] at e; split at e <;> cases e; rename_i ok _; rw [Bool.and_eq_true] at ok; have ok := ok.1; simp only [St.speaks, Bool.or_eq_true, beq_iff_eq] at ok
  rcases ok with e | e; exact .inl (i.front ▸ e); exact .inr (i.own k l e)

/-- **Nothing twice.** What went outside is what the version said there, in that order, and nothing of it went there twice. -/
theorem nothing_twice {t s} (h : check t = some s) (l k : Nat) : (went l k t).Sublist (asked l k t) := (holds h).went l k

theorem other_stays {t s s'} (h : run s t = some s') : ∀ x ∈ s.other, x ∈ s'.other := by
  induction t generalizing s with
  | nil => cases h; exact fun _ => id
  | cons d t ih =>
    simp only [run, List.foldlM_cons] at h; obtain ⟨s₁, e, h⟩ := bind_some h; intro x hx; refine ih h x ?_; cases d with
    | act a => cases a <;> simp only [step] at e <;> (try split at e) <;> cases e <;> exact hx
    | reach _ _ => simp only [step] at e; split at e <;> cases e; exact hx
    | asks _ _ _ => cases e; exact hx
    | sent _ _ _ => simp only [step] at e; split at e <;> cases e; exact hx
    | back _ _ => cases e; exact hx
    | hears _ _ _ _ => obtain ⟨_, _, e⟩ := bind_some e; obtain ⟨_, _, e⟩ := bind_some e; split at e; split at e <;> cases e; exact hx; exact List.mem_cons_of_mem _ hx; cases e

/-- **The same question.** Whoever is told an answer has asked, in the same words, what was asked outside for it. That holds for all that the
check does not name. -/
theorem the_same_question {t₀ t₁ s l k n how} (h : check (t₀ ++ .hears l k n how :: t₁) = some s) (o : (l, k, n) ∉ s.other) :
    ∃ k' b a c, t₀ = a ++ .back k' b :: c ∧ (backs a).length = n ∧ Part (since k' a) (asked l k t₀) := by
  obtain ⟨s₀, s₁, i, e, r⟩ := at_it h; obtain ⟨⟨k', q, b⟩, hn, e⟩ := bind_some e; obtain ⟨m, hm, e⟩ := bind_some e; split at e
  case isFalse => cases e
  obtain ⟨a, c, x, len, w⟩ := i.backs n k' q b hn; refine ⟨k', b, a, c, x, len, ?_⟩; split at e <;> cases e
  · have p : q.isPrefixOf (s₀.asks.at l k) = true := ‹_›; obtain ⟨y, z⟩ := i.asks l k; rw [z, after p, w]; exact ⟨y, _, by rw [List.append_assoc]⟩
  · exact absurd (other_stays r _ (List.mem_cons_self ..)) o

theorem there {a : Array α} {d : α} {i : Nat} (h : i < a.size) : a.getD i d = a[i] := by simp [Array.getD, h]
/-- Which pieces a deed puts in place of others, and for whom. -/
def renames (t : List Deed) : Deed → Option (Nat × List Piece) | .act (.came _ _ how) => some (front t, how) | .act (.give l _ _ how) => some (l, how) | .hears l _ _ how => some (l, how) | _ => none

/-- **Names of its own.** A name that is put in place of another one was given before by the version that it is for. -/
theorem names_of_its_own {t₀ d t₁ s l how a b} (h : check (t₀ ++ d :: t₁) = some s) (r : renames t₀ d = some (l, how)) (p : .name a b ∈ how) :
    ∃ call c, Part b.toList (text l call c t₀) := by
  obtain ⟨s₀, s₁, i, e, _⟩ := at_it h; have k : s₀.named l how = true := by
    cases d with
    | act a => cases a <;> simp only [renames, Option.some.injEq, Prod.mk.injEq, reduceCtorEq] at r <;> obtain ⟨r, r'⟩ := r <;> subst r <;> subst r' <;> simp only [step] at e <;> split at e <;> cases e
               · rw [← i.front]; assumption
               · assumption
    | hears l' k n how' => simp only [renames, Option.some.injEq, Prod.mk.injEq] at r; obtain ⟨r, r'⟩ := r; subst r; subst r'; obtain ⟨_, _, e⟩ := bind_some e; obtain ⟨_, _, e⟩ := bind_some e; split at e; assumption; cases e
    | _ => cases r
  simp only [St.named, List.all_eq_true] at k; have k := k _ p; simp only [St.knows, Bool.or_eq_true, Array.any_eq_true] at k
  rcases k with ⟨c, lt, k⟩ | ⟨c, lt, k⟩
  · refine ⟨false, c, ?_⟩; rw [← i.said]; unfold Table.at; rw [there lt]; exact isPart_is k
  · refine ⟨true, c, ?_⟩; rw [← i.told]; unfold Table.at; rw [there lt]; exact isPart_is k

#print axioms nothing_made_up
#print axioms only_who_is_in_front
#print axioms nothing_twice
#print axioms the_same_question
#print axioms names_of_its_own
end Calls

/-! # Who hangs up, what is printed, and what things are called outside

Three more things pass midair's doors, and each has a check of its own, made of the same acts. What a yes means:

* `Ends.not_cut_short`: midair hangs up on somebody only when the version in front has hung up there, and when all that was said to them has gone out.
* `Ends.nothing_after`: nobody is told anything after that.
* `Ends.hung_up_too`: when the version in front has hung up on somebody, midair has as well, unless the check names them as still waiting for it.
* `Prints.as_printed`: what the program prints, and nothing else, is what the one in front printed while it was in front: all of it, in that order.
* `Names.one_meaning`: when midair itself changes a name in what goes out or comes back, a name outside always stands for one and the same thing of the
  version in front. So nobody gets what belongs to somebody else.
* `Names.same_length`, `Names.looked_up`: nothing but names is changed there, and a looked-up name stands for what it stood for back then. -/

/-- Everything that midair writes down. -/
inductive Deed where
  | call (d : Calls.Deed)
  /-- What somebody is told, and how the names in it are called outside. -/
  | told (c : Nat) (b : Bytes) (how : List Piece)
  | sent (l k : Nat) (b : Bytes) (how : List Piece)
  /-- What came back, as it was said outside, and how the version in front calls that. -/
  | back (k : Nat) (b : Bytes) (how : List Piece)
  /-- A life has nothing more to say on a connection, or does not let in who comes there. -/
  | ends (l c : Nat)
  /-- midair hangs up on somebody. -/
  | shut (c : Nat)
  /-- A life prints something: on which of its two ways. -/
  | prints (l e : Nat) (b : Bytes)
  | shown (e : Nat) (b : Bytes)
  /-- Somebody outside was asked what a name stands for. -/
  | stands (q a : Bytes)
  /-- A life is told that. -/
  | learns (l : Nat) (q a : Bytes)
deriving Inhabited

def Deed.call? : Deed → Option Calls.Deed
  | .call d => some d
  | .told c b _ => some (.act (.told c b))
  | .sent l k b _ => some (.sent l k b)
  | .back k b how => match change (.data b) how with | some (.data b) => some (.back k b) | _ => none
  | _ => none
def Deed.act? (d : Deed) : Option Act := match d.call? with | some (.act a) => some a | _ => none
def calls (t : List Deed) : List Calls.Deed := t.filterMap Deed.call?
def plain (t : List Deed) : List Act := t.filterMap Deed.act?

/-- What holds at first and after every step holds at the end of what the check says yes to. -/
theorem always {σ δ : Type} {step : σ → δ → Option σ} (P : List δ → σ → Prop) (next : ∀ t s d s', P t s → step s d = some s' → P (t ++ [d]) s') :
    ∀ (b a : List δ) (s₀ s : σ), P a s₀ → b.foldlM step s₀ = some s → P (a ++ b) s := by
  intro b; induction b with
  | nil => intro a s₀ s h e; cases e; rw [List.append_nil]; exact h
  | cons x b ih =>
    intro a s₀ s h e; simp only [List.foldlM_cons] at e; obtain ⟨s₁, e₁, e⟩ := bind_some e
    have := ih (a ++ [x]) s₁ s (next a s₀ x s₁ h e₁) e; simpa using this
/-- The check had said yes to what came before. -/
theorem before {σ δ : Type} {step : σ → δ → Option σ} {t₀ t₁ : List δ} {d : δ} {z s : σ} (h : (t₀ ++ d :: t₁).foldlM step z = some s) :
    ∃ s₀ s₁, t₀.foldlM step z = some s₀ ∧ step s₀ d = some s₁ ∧ t₁.foldlM step s₁ = some s := by
  rw [List.foldlM_append] at h; obtain ⟨s₀, e₀, h⟩ := bind_some h; rw [List.foldlM_cons] at h; obtain ⟨s₁, e₁, h⟩ := bind_some h; exact ⟨s₀, s₁, e₀, e₁, h⟩

namespace Ends

structure St where
  life : Life.St := first
  /-- Which life has hung up where: there is something there. -/
  over : Calls.Table := #[]
  shut : Array Bool := #[]
  /-- Where an older version hung up, and the one in front has not. -/
  cut : List Nat := []
deriving Inhabited

def St.hung (s : St) (l c : Nat) : Bool := (s.over.at l c).size > 0

def rest (s : St) : Deed → Option St
  | .ends l c => some { s with over := s.over.put l c #[1] }
  | .shut c => match s.life.outs[c]? with
    | some x => if s.hung s.life.front c && !s.shut.getD c false && x.owed.size == 0 then some { s with shut := Calls.put false s.shut c true } else none
    | none => none
  | _ => some s
def act (s : St) (a : Act) : Option St := do
  let life ← Life.step s.life a
  match a with
  | .told c _ => if s.shut.getD c false then none else some { s with life }
  | .turn l => some { s with life, cut := (List.range s.shut.size).filter (fun c => s.shut.getD c false && !s.hung l c) ++ s.cut }
  | _ => some { s with life }
def step (s : St) (d : Deed) : Option St := match d.act? with | some a => act s a | none => rest s d
def check (t : List Deed) : Option St := t.foldlM step {}
/-- On whom the one in front has hung up, and midair has not. -/
def St.waiting (s : St) : List Nat := (List.range (s.over.getD s.life.front #[]).size).filter fun c => s.hung s.life.front c && !s.shut.getD c false

structure Inv (t : List Deed) (s : St) : Prop where
  life : Life.check (plain t) = some s.life
  over : ∀ l c, s.hung l c = true ↔ .ends l c ∈ t
  shut : ∀ c, s.shut.getD c false = true ↔ .shut c ∈ t

theorem act_none {d : Deed} (h : d.act? = none) (t) : plain (t ++ [d]) = plain t := by simp [plain, h]
theorem act_some {d : Deed} {a} (h : d.act? = some a) (t) : plain (t ++ [d]) = plain t ++ [a] := by simp [plain, h]
theorem more {t : List Act} {s a s'} (h : Life.check t = some s) (e : Life.step s a = some s') : Life.check (t ++ [a]) = some s' := by
  simp only [Life.check, run, List.foldlM_append] at h ⊢; rw [h]; simpa using e

theorem Inv.step (t s d s') (h : Inv t s) (e : Ends.step s d = some s') : Inv (t ++ [d]) s' := by
  unfold Ends.step at e; split at e
  · rename_i a k; obtain ⟨life, e₁, e⟩ := bind_some e
    have no : (∀ l c, d ≠ .ends l c) ∧ ∀ c, d ≠ .shut c := by constructor <;> intros <;> rintro rfl <;> cases k
    have keep : s'.life = life ∧ s'.over = s.over ∧ s'.shut = s.shut := by split at e; · split at e <;> cases e; exact ⟨rfl, rfl, rfl⟩
                                                                           all_goals cases e; exact ⟨rfl, rfl, rfl⟩
    obtain ⟨a₁, a₂, a₃⟩ := keep; refine ⟨?_, fun l c => ?_, fun c => ?_⟩
    · rw [act_some k, a₁]; exact more h.life e₁
    · unfold St.hung; rw [a₂]; refine (h.over l c).trans ?_; simp [Ne.symm (no.1 l c)]
    · rw [a₃]; refine (h.shut c).trans ?_; simp [Ne.symm (no.2 c)]
  · rename_i k; refine ⟨?_, ?_, ?_⟩
    · rw [act_none k]; cases d <;> simp only [rest] at e <;> first | (cases e; exact h.life) | (split at e <;> try split at e) <;> cases e <;> exact h.life
    · intro l c; by_cases q : ∃ l' c', d = .ends l' c'
      · obtain ⟨l', c', q⟩ := q; subst q; cases e; unfold St.hung; rw [Calls.Table.put_at]; by_cases z : l' = l ∧ c' = c
        · obtain ⟨rfl, rfl⟩ := z; simp
        · rw [if_neg z]; refine (h.over l c).trans ?_; simp; intro a b; exact absurd ⟨a.symm, b.symm⟩ z
      · have o : s'.over = s.over := by cases d <;> simp only [rest] at e <;> first | exact absurd ⟨_, _, rfl⟩ q | (cases e; rfl) | (split at e <;> try split at e) <;> cases e <;> rfl
        unfold St.hung; rw [o]; refine (h.over l c).trans ?_; simp; intro z; exact absurd ⟨_, _, z.symm⟩ q
    · intro c; by_cases q : ∃ c', d = .shut c'
      · obtain ⟨c', q⟩ := q; subst q; simp only [rest] at e; split at e <;> try split at e
        all_goals cases e
        rw [Calls.put_get]; by_cases z : c' = c
        · subst z; simp
        · rw [if_neg z]; refine (h.shut c).trans ?_; simp; intro a; exact absurd a.symm z
      · have o : s'.shut = s.shut := by cases d <;> simp only [rest] at e <;> first | exact absurd ⟨_, rfl⟩ q | (cases e; rfl)
        rw [o]; refine (h.shut c).trans ?_; simp; intro z; exact absurd ⟨_, z.symm⟩ q

theorem Inv.start : Inv [] {} := ⟨rfl, fun l c => by simp [St.hung, Calls.Table.at], fun c => by simp⟩
theorem holds {t s} (h : check t = some s) : Inv t s := by simpa using always Inv Inv.step t [] {} s Inv.start h

/-- **Nobody is cut short.** When midair hangs up on somebody, the version that is in front then has hung up there, and they have been told everything:
one answer after another, each of them from one version, from its first byte to its last, unless the check had named them before. -/
theorem not_cut_short {t₀ t₁ s c} (h : check (t₀ ++ .shut c :: t₁) = some s) :
    .ends (frontOf (plain t₀)) c ∈ t₀ ∧ ∃ s₀, Life.check (plain t₀) = some s₀ ∧ (c ∉ s₀.mixed →
      ∃ g, (heard c (plain t₀)).toList = flat g ∧ g.length = (on c (got s₀.front (plain t₀))).length + 1 ∧ ∀ (i : Nat) b, g[i]? = some b → Voice c (plain t₀) i b) := by
  obtain ⟨s₀, s₁, e₀, e₁, _⟩ := before h; have i := holds e₀; simp only [step, Deed.act?, Deed.call?, rest] at e₁; split at e₁
  case h_2 => cases e₁
  rename_i x hx; split at e₁
  case isFalse => cases e₁
  rename_i q; simp only [Bool.and_eq_true, beq_iff_eq] at q; obtain ⟨⟨a, _⟩, z⟩ := q; refine ⟨frontOf_is i.life ▸ (i.over _ c).1 a, s₀.life, i.life, fun n => ?_⟩
  obtain ⟨g, k, r⟩ := one_voice i.life hx n; refine ⟨g, ?_, r⟩; rw [← k]; simp [Array.eq_empty_of_size_eq_zero z]

/-- **Nothing after that.** -/
theorem nothing_after {t₀ t₁ s c} (h : check (t₀ ++ .shut c :: t₁) = some s) : ∀ d ∈ t₁, ∀ b, d.act? ≠ some (.told c b) := by
  intro d m b q; obtain ⟨u, v, rfl⟩ := List.append_of_mem m
  have h' : check ((t₀ ++ .shut c :: u) ++ d :: v) = some s := by simpa using h
  obtain ⟨s₀, s₁, e₀, e₁, _⟩ := before h'; have i := holds e₀; have k := (i.shut c).2 (by simp)
  simp only [step, q, act] at e₁; obtain ⟨_, _, e₁⟩ := bind_some e₁; rw [if_pos k] at e₁; cases e₁

/-- **Hung up there, hung up here.** -/
theorem hung_up_too {t s c} (h : check t = some s) (k : .ends (frontOf (plain t)) c ∈ t) (n : c ∉ s.waiting) : .shut c ∈ t := by
  have i := holds h; rw [← frontOf_is i.life] at k; have a := (i.over _ c).2 k; refine (i.shut c).1 ?_
  cases z : s.shut.getD c false with
  | true => rfl
  | false =>
    refine absurd ?_ n; simp only [St.waiting, List.mem_filter, List.mem_range, Bool.and_eq_true]; refine ⟨?_, a, by rw [z]; rfl⟩
    simp only [St.hung, Calls.Table.at, decide_eq_true_eq] at a; apply Classical.byContradiction; intro lt
    rw [Array.getD_eq_getD_getElem?, Array.getElem?_eq_none (by omega)] at a; simp at a

end Ends

namespace Prints

/-- What the one in front printed on one of the two ways, and what of that was shown. The front is who took over last. -/
def front (t : List Deed) : Nat := t.foldl (fun f d => match d with | .call (.act (.turn l)) => l | _ => f) 0
def printed' (e : Nat) : List Deed → List UInt8
  | [] => []
  | .prints l e' b :: r => if l = front r.reverse ∧ e' = e then printed' e r ++ b.toList else printed' e r
  | _ :: r => printed' e r
def printed (e : Nat) (t : List Deed) : List UInt8 := printed' e t.reverse
def shown (e : Nat) (t : List Deed) : List UInt8 := t.flatMap fun | .shown e' b => if e' = e then b.toList else [] | _ => []

structure St where
  front : Nat := 0
  owed : Array Bytes := #[]
deriving Inhabited

def step (s : St) : Deed → Option St
  | .call (.act (.turn l)) => if s.owed.all (·.size == 0) then some { s with front := l } else none
  | .prints l e b => if l = s.front then some { s with owed := Calls.put #[] s.owed e (s.owed.getD e #[] ++ b) } else some s
  | .shown e b => if b.isPrefixOf (s.owed.getD e #[]) then some { s with owed := Calls.put #[] s.owed e ((s.owed.getD e #[]).extract b.size (s.owed.getD e #[]).size) } else none
  | _ => some s
def check (t : List Deed) : Option St := t.foldlM step {}

structure Inv (t : List Deed) (s : St) : Prop where
  front : s.front = Prints.front t
  all : ∀ e, printed e t = shown e t ++ (s.owed.getD e #[]).toList

theorem printed_snoc (e t d) : printed e (t ++ [d]) = match d with | .prints l e' b => if l = front t ∧ e' = e then printed e t ++ b.toList else printed e t | _ => printed e t := by
  simp only [printed, List.reverse_append, List.reverse_cons, List.reverse_nil, List.nil_append, List.singleton_append]; cases d <;> simp [printed']
theorem shown_snoc (e t d) : shown e (t ++ [d]) = shown e t ++ shown e [d] := by simp [shown]
theorem quiet {e d} {a : List UInt8} (h : shown e [d] = []) : a ++ shown e [d] = a := by rw [h, List.append_nil]
theorem front_snoc (t d) : front (t ++ [d]) = match d with | .call (.act (.turn l)) => l | _ => front t := by simp only [front, List.foldl_append, List.foldl_cons, List.foldl_nil]

theorem Inv.start : Inv [] {} := ⟨rfl, fun e => by simp [printed, printed', shown]⟩
theorem Inv.step (t s d s') (h : Inv t s) (k : Prints.step s d = some s') : Inv (t ++ [d]) s' := by
  unfold Prints.step at k; split at k
  · split at k <;> cases k; refine ⟨by rw [front_snoc], fun e => ?_⟩; rw [printed_snoc, shown_snoc, quiet rfl]; exact h.all e
  · rename_i l e' b; split at k <;> cases k
    · rename_i f; refine ⟨by rw [front_snoc]; exact h.front, fun e => ?_⟩; rw [printed_snoc, shown_snoc, Calls.put_get]; simp only [← h.front, f, true_and]; by_cases q : e' = e
      · subst q; simp [shown, h.all e']
      · simp only [q, if_false]; rw [quiet rfl]; exact h.all e
    · rename_i f; refine ⟨by rw [front_snoc]; exact h.front, fun e => ?_⟩; rw [printed_snoc, shown_snoc]; rw [quiet rfl]; simp only [← h.front, f, false_and, if_false]; exact h.all e
  · rename_i e' b; split at k <;> cases k; rename_i p; refine ⟨by rw [front_snoc]; exact h.front, fun e => ?_⟩; rw [printed_snoc, shown_snoc, Calls.put_get]; by_cases q : e' = e
    · subst q; simp only [if_true]; rw [h.all e', Calls.after p]; simp [shown]
    · rw [if_neg q, quiet (by simp [shown, q])]; exact h.all e
  · rename_i n₁ n₂ n₃; cases k; refine ⟨?_, fun e => ?_⟩
    · rw [front_snoc]; split; exact absurd rfl (n₁ _); exact h.front
    · rw [printed_snoc, shown_snoc]; cases d with
      | prints l e' b => exact absurd rfl (n₂ l e' b)
      | shown e' b => exact absurd rfl (n₃ e' b)
      | _ => rw [quiet rfl]; exact h.all e
theorem holds {t s} (h : check t = some s) : Inv t s := by simpa using always Inv Inv.step t [] {} s Inv.start h

/-- **As it was printed.** What is shown is what the one in front printed while it was in front, in that order, but for the last of it that is still on its way.
Whenever another version takes over, nothing of that is. -/
theorem as_printed {t s} (h : check t = some s) (e : Nat) : (∃ rest, printed e t = shown e t ++ rest) ∧ ∀ t₀ l t₁, t = t₀ ++ .call (.act (.turn l)) :: t₁ → printed e t₀ = shown e t₀ := by
  refine ⟨⟨_, (holds h).all e⟩, fun t₀ l t₁ q => ?_⟩; subst q; obtain ⟨s₀, s₁, e₀, e₁, _⟩ := before h; simp only [step] at e₁; split at e₁
  case isFalse => cases e₁
  rename_i a; have i := (holds e₀).all e; rw [i]; simp only [Array.all_eq_true, beq_iff_eq] at a; rw [Array.getD_eq_getD_getElem?]; cases k : s₀.owed[e]? with
  | none => simp
  | some b => obtain ⟨lt, k⟩ := Array.getElem?_eq_some_iff.1 k; subst k; simp [Array.eq_empty_of_size_eq_zero (a e lt)]

end Prints

namespace Names

/-- The names that midair changes here: what they are called outside, and by the version in front. -/
def changes : Deed → List (Bytes × Bytes)
  | .told _ _ how | .sent _ _ _ how => how.filterMap fun | .name a b => some (b, a) | _ => none
  | .back _ _ how | .call (.act (.came _ _ how)) => how.filterMap fun | .name a b => some (a, b) | _ => none
  | _ => []
/-- What goes out or comes back is the same but for names, and as long. -/
def fits (b : Bytes) (how : List Piece) : Bool := match change (.data b) how with | some (.data b') => b'.size == b.size && how.all (fun | .size .. => false | _ => true) | _ => false

structure St where
  means : List (Bytes × Bytes) := []
  /-- What names stood for that were looked up. -/
  stood : List (Bytes × Bytes) := []
deriving Inhabited

def add (m : List (Bytes × Bytes)) : List (Bytes × Bytes) → Option (List (Bytes × Bytes))
  | [] => some m
  | (y, x) :: r => match m.find? (·.1 == y) with | some p => if p.2 == x then add m r else none | none => add ((y, x) :: m) r

def step (s : St) (d : Deed) : Option St := do
  let means ← add s.means (changes d)
  match d with
  | .call (.act (.turn _)) => some { s with means := [] }
  | .told _ b how | .sent _ _ b how | .back _ b how => if fits b how then some { s with means } else none
  | .stands q a => some { means, stood := (q, a) :: s.stood }
  | .learns _ q a => if s.stood.contains (q, a) then some { s with means } else none
  | _ => some { s with means }
def check (t : List Deed) : Option St := t.foldlM step {}

/-- Each name outside is there once. -/
def One (m : List (Bytes × Bytes)) : Prop := ∀ y x x', (y, x) ∈ m → (y, x') ∈ m → x = x'
theorem add_is {m l m'} (h : add m l = some m') : (One m → One m') ∧ (∀ p ∈ m, p ∈ m') ∧ ∀ p ∈ l, p ∈ m' := by
  induction l generalizing m with
  | nil => cases h; exact ⟨id, fun _ h => h, fun _ h => by cases h⟩
  | cons p l ih =>
    obtain ⟨y, x⟩ := p; simp only [add] at h; split at h
    · rename_i p f; split at h
      · rename_i e; simp only [beq_iff_eq] at e; obtain ⟨a, b, c⟩ := ih h; refine ⟨a, b, fun q m => ?_⟩
        rcases List.mem_cons.1 m with m | m
        · have k := List.find?_some f; simp only [beq_iff_eq] at k; have : p = (y, x) := Prod.ext k e
          subst m; rw [← this]; exact b _ (List.mem_of_find?_eq_some f)
        · exact c q m
      · cases h
    · rename_i f; obtain ⟨a, b, c⟩ := ih h; have n : ∀ z, (y, z) ∉ m := fun z k => by have := List.find?_eq_none.1 f _ k; simp at this
      refine ⟨fun o => a fun y' u v k k' => ?_, fun q k => b q (List.mem_cons_of_mem _ k), fun q m => ?_⟩
      · rcases List.mem_cons.1 k with k | k <;> rcases List.mem_cons.1 k' with k' | k'
        · cases k; cases k'; rfl
        · cases k; exact absurd k' (n _)
        · cases k'; exact absurd k (n _)
        · exact o y' u v k k'
      · rcases List.mem_cons.1 m with m | m; subst m; exact b _ (List.mem_cons_self ..); exact c q m

def turns : Deed → Bool | .call (.act (.turn _)) => true | _ => false
/-- What was changed since a version last took over. -/
def since (t : List Deed) : List (Bytes × Bytes) := t.foldl (fun r d => if turns d then [] else r ++ changes d) []
structure Inv (t : List Deed) (s : St) : Prop where
  one : One s.means
  all : ∀ p ∈ since t, p ∈ s.means
  stood : ∀ q a, (q, a) ∈ s.stood → .stands q a ∈ t
theorem since_snoc (t d) : since (t ++ [d]) = if turns d then [] else since t ++ changes d := by simp only [since, List.foldl_append, List.foldl_cons, List.foldl_nil]
theorem Inv.start : Inv [] {} := ⟨fun _ _ _ h _ => (nomatch h), fun _ h => (nomatch h), fun _ _ h => nomatch h⟩
theorem Inv.step (t s d s') (h : Inv t s) (k : Names.step s d = some s') : Inv (t ++ [d]) s' := by
  obtain ⟨m, e, k⟩ := bind_some k; obtain ⟨a, b, c⟩ := add_is e
  have old : ∀ q a, (q, a) ∈ s.stood → .stands q a ∈ t ++ [d] := fun q a k => List.mem_append_left _ (h.stood q a k)
  have usual : turns d = false → s'.means = m → (∀ q a, (q, a) ∈ s'.stood → .stands q a ∈ t ++ [d]) → Inv (t ++ [d]) s' := fun n w o => by
    refine ⟨w ▸ a h.one, fun p k => ?_, o⟩; rw [since_snoc, n] at k; simp only [Bool.false_eq_true, if_false, List.mem_append] at k; rw [w]; rcases k with k | k; exact b p (h.all p k); exact c p k
  split at k
  · cases k; exact ⟨fun _ _ _ h _ => (nomatch h), fun p k => by rw [since_snoc] at k; simp [turns] at k, old⟩
  · split at k <;> cases k; exact usual rfl rfl old
  · split at k <;> cases k; exact usual rfl rfl old
  · split at k <;> cases k; exact usual rfl rfl old
  · cases k; refine usual rfl rfl fun q a k => ?_; rcases List.mem_cons.1 k with k | k; cases k; simp; exact old q a k
  · split at k <;> cases k; exact usual rfl rfl old
  · rename_i n _ _ _ _ _; cases k; refine usual ?_ rfl old; unfold turns; split; exact absurd rfl (n _); rfl
theorem holds {t s} (h : check t = some s) : Inv t s := by simpa using always Inv Inv.step t [] {} s Inv.start h

/-- **One meaning.** As long as the same version is in front, a name outside stands for one thing only. So two things never have the same name there. -/
theorem one_meaning {t s} (h : check t = some s) (y x x' : Bytes) (a : (y, x) ∈ since t) (b : (y, x') ∈ since t) : x = x' :=
  (holds h).one y x x' ((holds h).all _ a) ((holds h).all _ b)

/-- What is told outside is what the program said but for names, and as long as that. The same goes for what comes back. -/
theorem same_length {t₀ t₁ s d b how} (h : check (t₀ ++ d :: t₁) = some s) (w : (∃ c, d = .told c b how) ∨ (∃ l k, d = .sent l k b how) ∨ ∃ k, d = .back k b how) :
    ∃ b', change (.data b) how = some (.data b') ∧ b'.size = b.size := by
  obtain ⟨s₀, s₁, _, e, _⟩ := before h; obtain ⟨m, _, e⟩ := bind_some e
  have f : fits b how = true := by rcases w with ⟨_, rfl⟩ | ⟨_, _, rfl⟩ | ⟨_, rfl⟩ <;> dsimp only at e <;> split at e <;> first | assumption | cases e
  unfold fits at f; split at f
  · rename_i b' q; simp only [Bool.and_eq_true, beq_iff_eq] at f; exact ⟨b', q, f.1⟩
  · cases f

/-- What a version is told that a name stands for is what somebody outside had said about that name before. -/
theorem looked_up {t₀ t₁ s l q a} (h : check (t₀ ++ .learns l q a :: t₁) = some s) : .stands q a ∈ t₀ := by
  obtain ⟨s₀, s₁, e₀, e, _⟩ := before h; unfold step at e; obtain ⟨m, _, e⟩ := bind_some e
  replace e : (if s₀.stood.contains (q, a) then some { s₀ with means := m } else none) = some s₁ := e; split at e
  · rename_i c; exact (holds e₀).stood q a (by simpa using c)
  · cases e

end Names

#print axioms Ends.not_cut_short
#print axioms Ends.nothing_after
#print axioms Ends.hung_up_too
#print axioms Prints.as_printed
#print axioms Names.one_meaning
#print axioms Names.same_length
#print axioms Names.looked_up

/-! ## Reading what midair wrote down

One act after the other: a byte that says which one, numbers with four bytes each, and texts with their length before them. -/

abbrev Read := StateT Nat (ReaderT ByteArray Option)
def byte : Read UInt8 := do let b ← read; let i ← get; if h : i < b.size then set (i + 1); return b[i] else failure
def num : Read Nat := do let a ← byte; let b ← byte; let c ← byte; let d ← byte; return a.toNat + b.toNat * 256 + c.toNat * 65536 + d.toNat * 16777216
def text : Read Bytes := do let n ← num; let b ← read; let i ← get; if i + n ≤ b.size then set (i + n); return (b.extract i (i + n)).data else failure
def pieces : Read (List Piece) := do
  let n ← num; let mut how := #[]
  for _ in [0:n] do how := how.push (← match ← byte with | 0 => Piece.same <$> text | 1 => Piece.name <$> text <*> text | 2 => Piece.size <$> text <*> text | _ => failure)
  return how.toList
def message : Read (Msg × List Piece) := do
  let m ← match ← byte with | 0 => Msg.opened <$> num | 1 => Msg.data <$> text | 2 => pure .hung | _ => failure
  return (m, ← pieces)
def act : Read Deed := do match ← byte with
  | 0 => let c ← num; let (m, how) ← message; return .call (.act (.came c m how))
  | 1 => return .call (.act .begin)
  | 2 => let l ← num; let c ← num; let (m, how) ← message; return .call (.act (.give l c m how))
  | 3 => return .call (.act (.said (← num) (← num) (← text)))
  | 4 => return .told (← num) (← text) (← pieces)
  | 5 => return .call (.act (.turn (← num)))
  | 6 => return .call (.reach (← num) (← num))
  | 7 => return .call (.asks (← num) (← num) (← text))
  | 8 => return .sent (← num) (← num) (← text) (← pieces)
  | 9 => return .back (← num) (← text) (← pieces)
  | 10 => let l ← num; let k ← num; let n ← num; let (_, how) ← message; return .call (.hears l k n how)
  | 11 => return .ends (← num) (← num)
  | 12 => return .shut (← num)
  | 13 => return .prints (← num) (← num) (← text)
  | 14 => return .shown (← num) (← text)
  | 15 => return .stands (← text) (← text)
  | 16 => return .learns (← num) (← text) (← text)
  | _ => failure
/-- All acts, in order. Nothing may be left over. -/
def acts (b : ByteArray) : Option (List Deed) := Id.run do
  let mut i := 0; let mut all := #[]
  for _ in [0:b.size] do
    if i ≥ b.size then break
    match (act.run i).run b with | some (a, j) => all := all.push a; i := j | none => return none
  return some all.toList

def Act.say : Act → String
  | .came c _ _ => s!"something came in on connection {c}" | .begin => "a life began" | .give l c _ _ => s!"life {l} got something on connection {c}"
  | .said l c b => s!"life {l} said {b.size} bytes on connection {c}" | .told c b => s!"connection {c} was told {b.size} bytes" | .turn l => s!"life {l} took over"
def Calls.Deed.say : Calls.Deed → String
  | .act a => a.say | .reach l k => s!"life {l} got through in call {k}" | .asks l k b => s!"life {l} said {b.size} bytes in call {k}" | .sent l k b => s!"{b.size} bytes of life {l} went out in call {k}"
  | .back k b => s!"{b.size} bytes came back in call {k}" | .hears l k n _ => s!"life {l} was told answer {n} in call {k}"
def Deed.say : Deed → String
  | .call d => d.say | .told c b _ => s!"connection {c} was told {b.size} bytes" | .sent l k b _ => s!"{b.size} bytes of life {l} went out in call {k}" | .back k b _ => s!"{b.size} bytes came back in call {k}"
  | .ends l c => s!"life {l} hung up on connection {c}" | .shut c => s!"connection {c} was closed" | .prints l _ b => s!"life {l} printed {b.size} bytes" | .shown _ b => s!"{b.size} bytes were shown"
  | .stands .. => "a name was looked up" | .learns l .. => s!"life {l} was told what a name stands for"
/-- Which deed was the first that may not be. -/
def wrong (t : List Deed) : String := Id.run do
  let mut e : Ends.St := {}; let mut c : Calls.St := {}; let mut p : Prints.St := {}; let mut n : Names.St := {}; let mut k := 0; for d in t do
    if let some x := d.call? then match Calls.step c x with | some c' => c := c' | none => return s!"no, at act {k}: {d.say}, and that may not be{match x with | .act _ | .hears .. => ", unless a name in it is one that nobody had given" | _ => ""}"
    match Ends.step e d with | some e' => e := e' | none => return s!"no, at act {k}: {d.say}, and it was not the time for that"
    match Prints.step p d with | some p' => p := p' | none => return s!"no, at act {k}: {d.say}, and what is printed is not what was shown"
    match Names.step n d with | some n' => n := n' | none => return s!"no, at act {k}: {d.say}, and a name in it is not what it should be"
    k := k + 1
  return "no"

end Midair.Life
open Midair.Life in
def main (args : List String) : IO UInt32 := do
  let mut bad : UInt32 := 0; for a in args do
    let t ← match acts (← IO.FS.readBinFile a) with | some t => pure t | none => IO.println s!"{a}: no, it cannot be read"; bad := 1; continue
    match Ends.check t, Calls.check (calls t), Prints.check t, Names.check t with
    | some e, some c, some p, some _ =>
      let s := e.life; let n := (plain t).countP fun | .turn _ => true | _ => false; let m := s.mixed.eraseDups; let own := (c.own.toList.filterMap id).length; let told := t.countP fun | .call (.hears ..) => true | _ => false
      let names := t.foldl (fun n d => n + (match d with | .call _ => 0 | d => (Names.changes d).length)) 0; let cut := e.cut.eraseDups; let waiting := e.waiting; let left := p.owed.foldl (· + ·.size) 0
      IO.println s!"{a}: yes. {(arrived (plain t)).length} things came in on {s.outs.size} connections, {n} updates, {if m.isEmpty then "every answer from one version" else s!"answers from more than one version on {m}"}; {c.backs.size} answers came from outside, {told} times a version was told one, {c.other.length} of them after another question, and {own} calls were made before their time; {t.countP fun | .shut _ => true | _ => false} hang-ups{if cut.isEmpty then "" else s!", on {cut} only the old version"}{if waiting.isEmpty then "" else s!", still to come on {waiting}"}; {(t.map fun | .shown _ b => b.size | _ => 0).sum} bytes printed{if left == 0 then "" else s!", {left} still to come"}; {names} names changed on the way, {t.countP fun | .learns .. => true | _ => false} looked up again"
    | _, _, _, _ => IO.println s!"{a}: {wrong t}"; bad := 1
  return bad
