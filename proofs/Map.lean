import Std.Data.HashSet
import Std.Data.HashMap
/-!
# The map of a language misses nothing

What an instruction of a language does is worked out from the interpreter's own steps: what it can read, write and call, and in which
state it can go on. This file says what it means that nothing was left out, and proves that `check` only ever says yes if that is so.

It is proven once, for every interpreter. Nothing in here knows a language: to add one, its steps and the map are handed to `check`,
together with notes that say why the map is right. The notes need not be trusted: if anything in them is wrong, the answer is no.

* The map has no "unknown" in it. What comes out of memory or out of a call can be anything, so it gets a name (its register), and the map
  says which read, which call or which other values that name stands for. Everything else is said in terms of those names.
* What a single calculation does (`World`) is left open: the proof holds whatever it is.
* After something was written, or something else was called, memory can hold anything. So can whatever a call gives back.
* Where a program can branch, it may go either way.
-/
set_option linter.unusedSectionVars false
set_option linter.unusedSimpArgs false
namespace Midair.Map

/-- One step. Numbers stand for registers, for the name of a calculation, for a size in memory and for the name of a function. -/
inductive Ins where
  | work (to op : Nat) (args : List Nat)
  | load (to size at_ : Nat)
  /-- Memory that others may change at any time. -/
  | look (to size at_ : Nat)
  | store (size value at_ : Nat)
  | call (to : Option Nat) (what : Nat) (args : List Nat)

structure Block where
  /-- Which register gets which other one, by the block that it comes from. -/
  phis : List (Nat × List (Nat × Nat))
  steps : List Ins
  /-- The registers that decide where it goes on. -/
  by_ : List Nat
  /-- Where it can go on. One past the last block is the place where the next instruction is chosen. -/
  outs : List Nat

/-- The steps of one kind of instruction, or of one function, beginning with the first block. -/
structure Prog where
  blocks : Array Block
  /-- The state that the next instruction begins with, or what the function gives back. -/
  last : List (Nat × List (Nat × Nat))

/-! ## What can happen -/

section
variable {V : Type} [Inhabited V]

/-- Values, and what calculations make of them. -/
abbrev World (V : Type) := Nat → List V → V

structure Now (V : Type) where
  regs : Nat → V
  mem : Nat → V → V

/-- What others can notice, and which register gets what comes of it. -/
inductive Event (V : Type) where
  | read (to size : Nat) (at_ : V)
  | write (size : Nat) (at_ value : V)
  | call (to : Option Nat) (what : Nat) (args : List V)

def put (f : Nat → V) (r : Nat) (v : V) : Nat → V := fun x => if x = r then v else f x

inductive Step (W : World V) : Ins → Now V → Option (Event V) → Now V → Prop where
  | work (s : Now V) (to op args) : Step W (.work to op args) s none { s with regs := put s.regs to (W op (args.map s.regs)) }
  | load (s : Now V) (to n a) : Step W (.load to n a) s (some (.read to n (s.regs a))) { s with regs := put s.regs to (s.mem n (s.regs a)) }
  | look (s : Now V) (to n a) (v : V) : Step W (.look to n a) s (some (.read to n (s.regs a))) { s with regs := put s.regs to v }
  | store (s : Now V) (n v a) (m : Nat → V → V) : Step W (.store n v a) s (some (.write n (s.regs a) (s.regs v))) { s with mem := m }
  | call (s : Now V) (f args) (m : Nat → V → V) : Step W (.call none f args) s (some (.call none f (args.map s.regs))) { s with mem := m }
  | gives (s : Now V) (to f args) (m : Nat → V → V) (v : V) :
      Step W (.call (some to) f args) s (some (.call (some to) f (args.map s.regs))) { regs := put s.regs to v, mem := m }

/-- The value a register has once a block has been entered. -/
def enter (phis : List (Nat × List (Nat × Nat))) (from_ : Nat) (f : Nat → V) (r : Nat) : V :=
  match phis.lookup r with
  | none => f r
  | some l => match l.lookup from_ with | some a => f a | none => f r

/-- Being in block `b` with these steps still to do. -/
inductive At (W : World V) (P : Prog) (r0 : Nat → V) (m0 : Nat → V → V) : Nat → List Ins → Now V → Prop where
  | begin {b} : P.blocks[0]? = some b → At W P r0 m0 0 b.steps ⟨r0, m0⟩
  | step {n i l s e t} : At W P r0 m0 n (i :: l) s → Step W i s e t → At W P r0 m0 n l t
  | goes {n b s m c} : At W P r0 m0 n [] s → P.blocks[n]? = some b → m ∈ b.outs → P.blocks[m]? = some c →
      At W P r0 m0 m c.steps ⟨enter c.phis n s.regs, s.mem⟩

/-! ## The map, and the notes -/

/-- What a value is. `args` are earlier entries of the same table. -/
inductive Node where
  /-- What is in this register now. -/
  | reg (r : Nat)
  | work (op : Nat) (args : List Nat)
  /-- What memory held there when everything began. -/
  | mem (size at_ : Nat)
deriving DecidableEq, Hashable

/-- One thing that can happen. -/
inductive Claim where
  | read (to size at_ : Nat)
  | write (size at_ value : Nat)
  | call (to : Option Nat) (what : Nat) (args : List Nat)
deriving DecidableEq, Hashable

abbrev Env := List (Nat × Nat)

/-- What is known at the start of a block, and what each of its steps gives. -/
structure Note where
  env : Env
  /-- Nothing has been written to memory yet. -/
  clean : Bool
  gives : List (Option Nat)

structure Map where
  table : Array Node
  claims : List Claim
  /-- By which values each block chooses where to go on. -/
  turns : List (Nat × List Nat)
  /-- What a register can get when a block is entered: the block, the one it comes from, the register, and the value. -/
  joins : List ((Nat × Nat) × (Nat × Nat))
  /-- The state that the next instruction can begin with, by the block that it comes from. -/
  next : List (Nat × List Nat)
  /-- The entry of each register that has a name of its own. -/
  own : Array (Option Nat)
  /-- Registers that nothing here changes. -/
  fixed : Array Bool
  /-- The other registers that each entry depends on. -/
  on : Array (List Nat)
  notes : Array (Option Note)

/-- What an entry of the table stands for. -/
def ev (W : World V) (t : Array Node) (f : Nat → V) (m0 : Nat → V → V) : Nat → Nat → V
  | 0, _ => default
  | k + 1, i => match t[i]? with
    | some (.reg r) => f r
    | some (.work op args) => W op (args.map (ev W t f m0 k))
    | some (.mem n a) => m0 n (ev W t f m0 k a)
    | none => default

def val (W : World V) (t : Array Node) (m0 : Nat → V → V) (f : Nat → V) (i : Nat) : V := ev W t f m0 (i + 1) i

/-- What happens is exactly what the map says. -/
def Claim.is (ρ : Nat → V) : Claim → Event V → Prop
  | .read r n a, .read q m v => r = q ∧ n = m ∧ ρ a = v
  | .write n a x, .write m v w => n = m ∧ ρ a = v ∧ ρ x = w
  | .call r f l, .call q g k => r = q ∧ f = g ∧ l.map ρ = k
  | _, _ => False

/-- **Nothing is missing**: whatever the instruction does, at whatever moment, with whatever values, the map has it, with the exact place
and the exact values. It says by what each way on is chosen, what every name stands for, and in which state it can go on. -/
def Complete (P : Prog) (M : Map) : Prop :=
  ∀ (V : Type) [Inhabited V] (W : World V) (r0 : Nat → V) (m0 : Nat → V → V) (n : Nat) (l : List Ins) (s : Now V), At W P r0 m0 n l s →
    (∀ i k e t, l = i :: k → Step W i s (some e) t → ∃ c ∈ M.claims, c.is (val W M.table m0 s.regs) e) ∧
    (∀ b, l = [] → P.blocks[n]? = some b →
      (∃ x ∈ M.turns, x.1 = n ∧ x.2.map (val W M.table m0 s.regs) = b.by_.map s.regs) ∧
      (∀ m ∈ b.outs, m ≤ P.blocks.size) ∧
      (∀ m ∈ b.outs, ∀ c, P.blocks[m]? = some c → ∀ p ∈ c.phis, ∃ x ∈ M.joins, x.1 = (m, n) ∧ x.2.1 = p.1 ∧
        val W M.table m0 s.regs x.2.2 = enter c.phis n s.regs p.1) ∧
      (P.blocks.size ∈ b.outs → ∃ x ∈ M.next, x.1 = n ∧ x.2.map (val W M.table m0 s.regs) = P.last.map fun p => enter P.last n s.regs p.1))
end

/-! ## The check -/

def Node.before (i : Nat) : Node → Bool
  | .reg _ => true
  | .work _ l => l.all (· < i)
  | .mem _ a => a < i

/-- How to find out whether the map says something. The proof is about walking through its lists (`Has.lists`); what runs are tables made
from them (`Has.tables`), which give the same answers (`tables_are`). -/
structure Has where
  claim : Claim → Bool
  turn : Nat × List Nat → Bool
  join : (Nat × Nat) × (Nat × Nat) → Bool
  next : Nat × List Nat → Bool

def Has.lists (M : Map) : Has := ⟨M.claims.contains, M.turns.contains, M.joins.contains, M.next.contains⟩
def Has.tables (M : Map) : Has :=
  let c := Std.HashSet.ofList M.claims
  let t := Std.HashSet.ofList M.turns
  let j := Std.HashSet.ofList M.joins
  let n := Std.HashSet.ofList M.next
  ⟨fun x => c.contains x, fun x => t.contains x, fun x => j.contains x, fun x => n.contains x⟩

theorem tables_are (M : Map) : Has.tables M = Has.lists M := by
  simp only [Has.tables, Has.lists, Has.mk.injEq]
  exact ⟨funext fun _ => Std.HashSet.contains_ofList, funext fun _ => Std.HashSet.contains_ofList,
    funext fun _ => Std.HashSet.contains_ofList, funext fun _ => Std.HashSet.contains_ofList⟩

/-- The same for what is known about registers. -/
def quick (e : Env) : Std.HashMap Nat Nat := e.foldr (fun x t => t.insert x.1 x.2) ∅
theorem quick_is (e : Env) (r : Nat) : (quick e)[r]? = e.lookup r := by
  induction e with
  | nil => simp [quick]
  | cons x l ih =>
    obtain ⟨a, b⟩ := x
    have : quick ((a, b) :: l) = (quick l).insert a b := rfl
    rw [this, Std.HashMap.getElem?_insert, List.lookup]
    by_cases h : a = r
    · subst h; simp
    · have h1 : (a == r) = false := by simpa using h
      have h2 : (r == a) = false := by simpa using fun e => h e.symm
      simp only [h1, h2]; exact ih

def isFixed (M : Map) (r : Nat) : Bool := M.fixed[r]? == some true
def ons (M : Map) (i : Nat) : List Nat := (M.on[i]?).getD []

/-- Whether everything that an entry depends on is written down. -/
def Node.told (M : Map) (l : List Nat) : Node → Bool
  | .reg r => isFixed M r || l.contains r
  | .work _ a => a.all fun x => (ons M x).all l.contains
  | .mem _ a => (ons M a).all l.contains

def ordered (M : Map) : Bool := (List.range M.table.size).all fun i => match M.table[i]? with
  | some n => n.before i && n.told M (ons M i) && (ons M i).all fun r => ((M.own[r]?).join).isSome
  | none => true

def owned (M : Map) : Bool := (List.range M.own.size).all fun r => match M.own[r]? with | some (some i) => M.table[i]? == some (.reg r) | _ => true

def look (M : Map) (e : Env) (r : Nat) : Option Nat := match e.lookup r with | some i => some i | none => (M.own[r]?).join

def looks (M : Map) (e : Env) (l : List Nat) : Option (List Nat) := l.mapM (look M e)

/-- The register `r` has something else in it now. -/
def drop (M : Map) (e : Env) (r : Nat) : Env := if ((M.own[r]?).join).isSome then e.filter fun x => x.1 != r && !(ons M x.2).contains r else e.filter (·.1 != r)
def set (M : Map) (e : Env) (r : Nat) (x : Option Nat) : Env := match x with
  | some i => (r, i) :: drop M e r
  | none => drop M e r

def fits (M : Map) (r : Nat) (g : Option Nat) (n : Option Node) : Bool :=
  !isFixed M r && match g with | none => true | some k => n.isSome && M.table[k]? == n && !(ons M k).contains r

/-- What is read is only known if nothing was written before. -/
def first (clean : Bool) (n x : Nat) : Option Node := if clean then some (.mem n x) else none

def one (H : Has) (M : Map) (i : Ins) (g : Option Nat) (e : Env) (clean : Bool) : Option (Env × Bool) :=
  match i with
  | .work to op args => if fits M to g ((looks M e args).map (.work op)) then some (set M e to g, clean) else none
  | .load to n a => match look M e a with
    | some x => if H.claim (.read to n x) && fits M to g (first clean n x) then some (set M e to g, clean) else none
    | none => none
  | .look to n a => match look M e a with
    | some x => if H.claim (.read to n x) && fits M to g none then some (set M e to g, clean) else none
    | none => none
  | .store n v a => match look M e a, look M e v with
    | some x, some y => if H.claim (.write n x y) then some (e, false) else none
    | _, _ => none
  | .call none f args => match looks M e args with
    | some l => if H.claim (.call none f l) then some (e, false) else none
    | none => none
  | .call (some r) f args => match looks M e args with
    | some l => if H.claim (.call (some r) f l) && fits M r g none then some (set M e r g, false) else none
    | none => none

def all (H : Has) (M : Map) : List Ins → List (Option Nat) → Env → Bool → Option (Env × Bool)
  | [], [], e, c => some (e, c)
  | i :: l, g :: k, e, c => match one H M i g e c with | some (e, c) => all H M l k e c | none => none
  | _, _, _, _ => none

/-- What is known about a register once a block has been entered, in terms of what was there before. -/
def entered (phis : List (Nat × List (Nat × Nat))) (from_ : Nat) (look : Nat → Option Nat) (r : Nat) : Option Nat :=
  match phis.lookup r with
  | none => look r
  | some l => match l.lookup from_ with | some a => look a | none => look r

def lookQuick (M : Map) (e : Std.HashMap Nat Nat) (r : Nat) : Option Nat := match e[r]? with | some i => some i | none => (M.own[r]?).join
theorem lookQuick_is (M : Map) (e : Env) : lookQuick M (quick e) = look M e := by funext r; simp only [lookQuick, look, quick_is]

def edge (H : Has) (P : Prog) (M : Map) (n : Nat) (at_ : Nat → Option Nat) (clean : Bool) (m : Nat) : Bool :=
  if m = P.blocks.size then (match P.last.mapM fun p => entered P.last n at_ p.1 with | some l => H.next (n, l) | none => false) else
  match P.blocks[m]?, M.notes[m]? with
  | some b, some (some k) => (!k.clean || clean) &&
    b.phis.all (fun p => !isFixed M p.1 && match entered b.phis n at_ p.1 with | some i => H.join ((m, n), (p.1, i)) | none => false) &&
    k.env.all fun x => entered b.phis n at_ x.1 == some x.2 && (ons M x.2).all fun r => (b.phis.lookup r).isNone
  | _, _ => false

def block (H : Has) (P : Prog) (M : Map) (n : Nat) : Bool :=
  match P.blocks[n]?, M.notes[n]? with
  | some b, some (some k) => match all H M b.steps k.gives k.env k.clean with
    | some (e, c) => (match looks M e b.by_ with | some l => H.turn (n, l) | none => false) && (let q := quick e; b.outs.all (edge H P M n (lookQuick M q) c))
    | none => false
  | _, _ => true

def checkBy (H : Has) (P : Prog) (M : Map) : Bool :=
  ordered M && owned M && (match M.notes[0]? with | some (some k) => k.env.isEmpty | _ => false) && (List.range P.blocks.size).all (block H P M)

def check (P : Prog) (M : Map) : Bool := checkBy (Has.tables M) P M

/-! ## Why a yes can be believed -/

section
variable {V : Type} [Inhabited V] {W : World V} {P : Prog} {M : Map} {r0 : Nat → V} {m0 : Nat → V → V}

theorem small {α : Type} {t : Array α} {i : Nat} {n : α} (hi : t[i]? = some n) : i < t.size := by
  rcases Nat.lt_or_ge i t.size with h | h
  · exact h
  · rw [Array.getElem?_eq_none h] at hi; cases hi

theorem ordered_at (h : ordered M = true) {i : Nat} {n : Node} (hi : M.table[i]? = some n) :
    n.before i = true ∧ n.told M (ons M i) = true ∧ ∀ r ∈ ons M i, ((M.own[r]?).join).isSome = true := by
  have := List.all_eq_true.mp h i (List.mem_range.mpr (small hi))
  rw [hi] at this; simp only [Bool.and_eq_true] at this
  exact ⟨this.1.1, this.1.2, fun r hr => List.all_eq_true.mp this.2 r hr⟩

/-- An entry stands for the same as long as nothing it depends on changes, and however far one looks, if it is far enough. -/
theorem ev_same (h : ordered M = true) {f f' : Nat → V} : ∀ (k g i : Nat), i < k → i < g →
    (∀ r, isFixed M r = true ∨ r ∈ ons M i → f r = f' r) → ev W M.table f m0 k i = ev W M.table f' m0 g i := by
  intro k
  induction k with
  | zero => intro g i hf; exact absurd hf (Nat.not_lt_zero _)
  | succ k ih =>
    intro g i hf hg hs
    cases g with
    | zero => exact absurd hg (Nat.not_lt_zero _)
    | succ g =>
      unfold ev
      cases hn : M.table[i]? with
      | none => rfl
      | some n =>
        obtain ⟨hb, ht, _⟩ := ordered_at h hn
        cases n with
        | reg r =>
          simp only [Node.told, Bool.or_eq_true] at ht
          exact hs r (ht.imp id fun x => by simpa using x)
        | work op l =>
          have : l.map (ev W M.table f m0 k) = l.map (ev W M.table f' m0 g) := List.map_congr_left fun x hx => by
            have hx' : x < i := by simpa using List.all_eq_true.mp hb x hx
            have ht' := List.all_eq_true.mp ht x hx
            exact ih g x (by omega) (by omega) fun r hr => hs r (hr.imp id fun q => by simpa using List.all_eq_true.mp ht' r q)
          simp only [this]
        | mem q a =>
          have ha : a < i := by simpa [Node.before] using hb
          simp only [ih g a (by omega) (by omega) fun r hr => hs r (hr.imp id fun q => by simpa using List.all_eq_true.mp ht r q)]

theorem val_same (h : ordered M = true) {f f' : Nat → V} {i : Nat} (hs : ∀ r, isFixed M r = true ∨ r ∈ ons M i → f r = f' r) :
    val W M.table m0 f i = val W M.table m0 f' i := ev_same h _ _ i (Nat.lt_succ_self i) (Nat.lt_succ_self i) hs

theorem val_reg {f : Nat → V} {i r : Nat} (h : M.table[i]? = some (.reg r)) : val W M.table m0 f i = f r := by simp [val, ev, h]

theorem val_work (o : ordered M = true) {f : Nat → V} {i op : Nat} {l : List Nat} (h : M.table[i]? = some (.work op l)) :
    val W M.table m0 f i = W op (l.map (val W M.table m0 f)) := by
  have hb := (ordered_at o h).1
  have : l.map (ev W M.table f m0 i) = l.map (val W M.table m0 f) := List.map_congr_left fun x hx => by
    have hx' : x < i := by simpa using List.all_eq_true.mp hb x hx
    exact ev_same o i (x + 1) x hx' (Nat.lt_succ_self x) fun _ _ => rfl
  simp [val, ev, h, ← this]

theorem val_mem (o : ordered M = true) {f : Nat → V} {i n a : Nat} (h : M.table[i]? = some (.mem n a)) :
    val W M.table m0 f i = m0 n (val W M.table m0 f a) := by
  have ha : a < i := by simpa [Node.before] using (ordered_at o h).1
  have := ev_same (W := W) (f := f) (f' := f) (m0 := m0) o i (a + 1) a ha (Nat.lt_succ_self a) fun _ _ => rfl
  simp [val, ev, h, this]

/-- What is noted about the registers is so. -/
def Holds (W : World V) (M : Map) (m0 : Nat → V → V) (e : Env) (f : Nat → V) : Prop := ∀ r i, e.lookup r = some i → f r = val W M.table m0 f i

theorem look_ok (w : owned M = true) {e : Env} {f : Nat → V} (he : Holds W M m0 e f) {r i : Nat} (hi : look M e r = some i) :
    val W M.table m0 f i = f r := by
  unfold look at hi
  cases h : e.lookup r with
  | some j => rw [h] at hi; cases hi; exact (he r _ h).symm
  | none =>
    rw [h] at hi; dsimp only at hi
    cases hr : M.own[r]? with
    | none => simp [hr] at hi
    | some x =>
      have : x = some i := by simpa [hr] using hi
      subst this
      have := List.all_eq_true.mp w r (List.mem_range.mpr (small hr))
      rw [hr] at this
      exact val_reg (by simpa using this)

theorem mapM_ok {α : Type} {ρ : Nat → V} (f : α → V) (g : α → Option Nat) (h : ∀ x i, g x = some i → ρ i = f x) :
    ∀ (l : List α) (k : List Nat), l.mapM g = some k → k.map ρ = l.map f := by
  intro l
  induction l with
  | nil => intro k hk; simp at hk; subst hk; rfl
  | cons x l ih =>
    intro k hk
    cases hx : g x with
    | none => simp [List.mapM_cons, hx] at hk
    | some i =>
      cases hl : l.mapM g with
      | none => simp [List.mapM_cons, hx, hl] at hk
      | some k' =>
        simp [List.mapM_cons, hx, hl] at hk; subst hk
        simp [h x i hx, ih k' hl]

theorem looks_ok (w : owned M = true) {e : Env} {f : Nat → V} (he : Holds W M m0 e f) {l k : List Nat} (h : looks M e l = some k) :
    k.map (val W M.table m0 f) = l.map f := mapM_ok f (look M e) (fun _ _ hx => look_ok w he hx) l k h

theorem lookup_mem {β : Type} {l : List (Nat × β)} {r : Nat} {i : β} (h : l.lookup r = some i) : (r, i) ∈ l := by
  induction l with
  | nil => simp at h
  | cons x l ih =>
    obtain ⟨a, b⟩ := x
    by_cases hr : r = a
    · subst hr; simp [List.lookup] at h; subst h; simp
    · have : (r == a) = false := by simpa using hr
      simp only [List.lookup, this] at h; exact List.mem_cons_of_mem _ (ih h)

/-- Every note is so, also one that another one hides. -/
def Every (W : World V) (M : Map) (m0 : Nat → V → V) (e : Env) (f : Nat → V) : Prop := ∀ x ∈ e, f x.1 = val W M.table m0 f x.2

theorem Every.holds {e : Env} {f : Nat → V} (h : Every W M m0 e f) : Holds W M m0 e f := fun _ _ hi => h _ (lookup_mem hi)

theorem untouched (o : ordered M = true) {f : Nat → V} {r i : Nat} {v : V} (hf : isFixed M r = false) (hr : r ∉ ons M i) :
    val W M.table m0 (put f r v) i = val W M.table m0 f i := val_same o fun x hx => by
  have : x ≠ r := by
    intro e; subst e
    rcases hx with h | h
    · rw [hf] at h; cases h
    · exact hr h
  simp [put, this]

theorem unnamed (o : ordered M = true) {r i : Nat} (h : ((M.own[r]?).join).isSome = false) (hi : i < M.table.size) : r ∉ ons M i := by
  intro hr
  have := (ordered_at o (Array.getElem?_eq_getElem hi)).2.2 r hr
  rw [h] at this; cases this


theorem val_none {f f' : Nat → V} {i : Nat} (h : M.table[i]? = none) : val W M.table m0 f i = val W M.table m0 f' i := by simp [val, ev, h]

theorem drop_ok (o : ordered M = true) {e : Env} {f : Nat → V} {r : Nat} {v : V} (hf : isFixed M r = false) (he : Every W M m0 e f) :
    Every W M m0 (drop M e r) (put f r v) := by
  intro x hx
  unfold drop at hx
  split at hx
  · obtain ⟨hm, hq⟩ := List.mem_filter.mp hx
    simp only [Bool.and_eq_true, bne_iff_ne, ne_eq, Bool.not_eq_true', List.contains_eq_mem, decide_eq_false_iff_not] at hq
    rw [untouched o hf hq.2, ← he x hm]; simp [put, hq.1]
  · rename_i hn
    obtain ⟨hm, hq⟩ := List.mem_filter.mp hx
    simp only [bne_iff_ne, ne_eq] at hq
    have : val W M.table m0 (put f r v) x.2 = val W M.table m0 f x.2 := by
      cases ht : M.table[x.2]? with
      | none => exact val_none ht
      | some n => exact untouched o hf (unnamed o (by simpa using hn) (small ht))
    rw [this, ← he x hm]; simp [put, hq]

theorem set_ok (o : ordered M = true) {e : Env} {f : Nat → V} {r : Nat} {g : Option Nat} {n : Option Node} {v : V} (hg : fits M r g n = true)
    (hv : ∀ k q, g = some k → n = some q → M.table[k]? = some q → val W M.table m0 f k = v) (he : Every W M m0 e f) :
    isFixed M r = false ∧ Every W M m0 (set M e r g) (put f r v) := by
  unfold fits at hg
  simp only [Bool.and_eq_true, Bool.not_eq_true'] at hg
  refine ⟨hg.1, ?_⟩
  cases g with
  | none => exact drop_ok o hg.1 he
  | some k =>
    have h2 := hg.2
    simp only [Bool.and_eq_true, Bool.not_eq_true', List.contains_eq_mem, decide_eq_false_iff_not] at h2
    intro x hx
    rcases List.mem_cons.mp hx with h | h
    · subst h
      cases n with
      | none => simp at h2
      | some q => rw [untouched o hg.1 h2.2, hv k q rfl rfl (by simpa using h2.1.2)]; simp [put]
    · exact drop_ok o hg.1 he x h

/-- What is known at a moment. -/
structure Known (W : World V) (M : Map) (m0 : Nat → V → V) (e : Env) (clean : Bool) (s : Now V) : Prop where
  env : Every W M m0 e s.regs
  mem : clean = true → s.mem = m0

/-- One step that was found to be right: what it does is in the map, and what is noted afterwards is so. -/
theorem one_ok (o : ordered M = true) (w : owned M = true) {i : Ins} {g : Option Nat} {e e' : Env} {c c' : Bool} {s t : Now V}
    {x : Option (Event V)} (h : one (Has.lists M) M i g e c = some (e', c')) (k : Known W M m0 e c s) (st : Step W i s x t) :
    Known W M m0 e' c' t ∧ ∀ y, x = some y → ∃ a ∈ M.claims, a.is (val W M.table m0 s.regs) y := by
  have la : ∀ {r i}, look M e r = some i → val W M.table m0 s.regs i = s.regs r := fun h => look_ok w k.env.holds h
  have ls : ∀ {l k'}, looks M e l = some k' → k'.map (val W M.table m0 s.regs) = l.map s.regs := fun h => looks_ok w k.env.holds h
  cases st with
  | work _ to op args =>
    simp only [one] at h
    split at h
    · rename_i hc; cases h
      refine ⟨⟨(set_ok o hc ?_ k.env).2, k.mem⟩, by intro y hy; cases hy⟩
      intro j q _ hn ht
      cases hl : looks M e args with
      | none => simp [hl] at hn
      | some l => simp [hl] at hn; subst hn; rw [val_work o ht, ls hl]
    · cases h
  | load _ to n a =>
    simp only [one] at h
    split at h
    · rename_i x hx
      split at h
      · rename_i hc; simp only [Bool.and_eq_true] at hc; cases h
        refine ⟨⟨(set_ok o hc.2 ?_ k.env).2, k.mem⟩, ?_⟩
        · intro j q _ hn ht
          cases hcl : c with
          | false => simp [first, hcl] at hn
          | true => simp [first, hcl] at hn; subst hn; rw [val_mem o ht, k.mem hcl, la hx]
        · intro y hy; cases hy; refine ⟨_, List.contains_iff_mem.mp hc.1, ?_⟩; simp only [Claim.is, true_and]; exact la hx
      · cases h
    · cases h
  | look _ to n a v =>
    simp only [one] at h
    split at h
    · rename_i x hx
      split at h
      · rename_i hc; simp only [Bool.and_eq_true] at hc; cases h
        refine ⟨⟨(set_ok o hc.2 (by intro j q _ hn; cases hn) k.env).2, k.mem⟩, ?_⟩
        intro y hy; cases hy; refine ⟨_, List.contains_iff_mem.mp hc.1, ?_⟩; simp only [Claim.is, true_and]; exact la hx
      · cases h
    · cases h
  | store _ n v a m =>
    simp only [one] at h
    split at h
    · rename_i x y hx hy
      split at h
      · rename_i hc; cases h
        refine ⟨⟨k.env, by intro hh; cases hh⟩, ?_⟩
        intro z hz; cases hz; refine ⟨_, List.contains_iff_mem.mp hc, ?_⟩; simp only [Claim.is, true_and]; exact ⟨la hx, la hy⟩
      · cases h
    · cases h
  | call _ f args m =>
    simp only [one] at h
    split at h
    · rename_i l hl
      split at h
      · rename_i hc; cases h
        refine ⟨⟨k.env, by intro hh; cases hh⟩, ?_⟩
        intro z hz; cases hz; refine ⟨_, List.contains_iff_mem.mp hc, ?_⟩; simp only [Claim.is, true_and]; exact ls hl
      · cases h
    · cases h
  | gives _ to f args m v =>
    simp only [one] at h
    split at h
    · rename_i l hl
      split at h
      · rename_i hc; simp only [Bool.and_eq_true] at hc; cases h
        refine ⟨⟨(set_ok o hc.2 (by intro j q _ hn; cases hn) k.env).2, by intro hh; cases hh⟩, ?_⟩
        intro z hz; cases hz; refine ⟨_, List.contains_iff_mem.mp hc.1, ?_⟩; simp only [Claim.is, true_and]; exact ls hl
      · cases h
    · cases h

theorem entered_ok (w : owned M = true) {e : Env} {f : Nat → V} (he : Every W M m0 e f) (phis : List (Nat × List (Nat × Nat))) (n r i : Nat)
    (h : entered phis n (look M e) r = some i) : val W M.table m0 f i = enter phis n f r := by
  unfold entered at h; unfold enter
  cases hp : phis.lookup r with
  | none => simp only [hp] at h ⊢; exact look_ok w he.holds h
  | some l => cases hl : l.lookup n with
    | none => simp only [hp, hl] at h ⊢; exact look_ok w he.holds h
    | some a => simp only [hp, hl] at h ⊢; exact look_ok w he.holds h

/-- What `check` makes sure of, wherever one is. -/
def Fine (W : World V) (P : Prog) (M : Map) (m0 : Nat → V → V) (n : Nat) (l : List Ins) (s : Now V) : Prop :=
  ∃ e c k e' c' b, all (Has.lists M) M l k e c = some (e', c') ∧ Known W M m0 e c s ∧ P.blocks[n]? = some b ∧
    (match looks M e' b.by_ with | some l => M.turns.contains (n, l) | none => false) = true ∧ b.outs.all (edge (Has.lists M) P M n (look M e') c') = true

theorem begins (h : (List.range P.blocks.size).all (block (Has.lists M) P M) = true) {n : Nat} {b : Block} {k : Note} (hb : P.blocks[n]? = some b)
    (hk : M.notes[n]? = some (some k)) {s : Now V} (ok : Known W M m0 k.env k.clean s) : Fine W P M m0 n b.steps s := by
  have := List.all_eq_true.mp h n (List.mem_range.mpr (small hb))
  simp only [block, hb, hk, lookQuick_is] at this
  split at this
  · rename_i e c ha
    simp only [Bool.and_eq_true] at this
    exact ⟨_, _, _, _, _, b, ha, ok, hb, this.1, this.2⟩
  · cases this

theorem fine (h : checkBy (Has.lists M) P M = true) {n : Nat} {l : List Ins} {s : Now V} (a : At W P r0 m0 n l s) : Fine W P M m0 n l s := by
  simp only [checkBy, Bool.and_eq_true] at h
  obtain ⟨⟨⟨o, w⟩, h0⟩, hb⟩ := h
  induction a with
  | begin b0 =>
    split at h0
    · rename_i k hk
      refine begins hb b0 hk ⟨?_, fun _ => rfl⟩
      intro x hx; rw [List.isEmpty_iff.mp h0] at hx; cases hx
    · cases h0
  | step _ st ih =>
    obtain ⟨e, c, k, e', c', b, ha, ok, hb', ht, ho⟩ := ih
    cases k with
    | nil => simp [all] at ha
    | cons g k =>
      simp only [all] at ha
      split at ha
      · rename_i e1 c1 h1
        exact ⟨e1, c1, k, e', c', b, ha, (one_ok o w h1 ok st).1, hb', ht, ho⟩
      · cases ha
  | @goes n b s m c _ hb1 hm hc ih =>
    obtain ⟨e, cl, k, e', c', b', ha, ok, hb', _, ho⟩ := ih
    rw [hb1] at hb'; cases hb'
    cases k with
    | cons g k => simp [all] at ha
    | nil =>
      simp [all] at ha; obtain ⟨rfl, rfl⟩ := ha
      have he := List.all_eq_true.mp ho m hm
      have hne : m ≠ P.blocks.size := by
        intro hh; subst hh; simp at hc
      simp only [edge, hne, if_false, hc] at he
      split at he
      · rename_i b2 k2 hb2 hk2
        cases hb2
        simp only [Bool.and_eq_true, Bool.or_eq_true] at he
        refine begins hb hc hk2 ⟨?_, ?_⟩
        · intro x hx
          have hx := List.all_eq_true.mp he.2 x hx
          simp only [Bool.and_eq_true] at hx
          have h1 := entered_ok w ok.env c.phis n x.1 x.2 (by simpa using hx.1)
          refine h1.symm.trans (val_same o fun r hr => ?_)
          have hn : c.phis.lookup r = none := by
            rcases hr with hr | hr
            · cases hl : c.phis.lookup r with
              | none => rfl
              | some l => have := List.all_eq_true.mp he.1.2 (r, l) (lookup_mem hl); simp [hr] at this
            · simpa using List.all_eq_true.mp hx.2 r hr
          simp only [enter, hn]
        · intro hcl; rcases he.1.1 with h1 | h1
          · rw [hcl] at h1; cases h1
          · exact ok.mem h1
      · cases he
end

/-- **If the check says yes, nothing is missing.** For every interpreter, every instruction, and everything that can happen while it runs. -/
theorem complete (P : Prog) (M : Map) (h : check P M = true) : Complete P M := by
  intro V _ W r0 m0 n l s a
  rw [check, tables_are] at h
  obtain ⟨e, c, k, e', c', b, ha, ok, hb, ht, ho⟩ := fine h a
  simp only [checkBy, Bool.and_eq_true] at h
  obtain ⟨⟨⟨o, w⟩, _⟩, _⟩ := h
  refine ⟨?_, ?_⟩
  · intro i r ev t hl st; subst hl
    cases k with
    | nil => simp [all] at ha
    | cons g k =>
      simp only [all] at ha
      split at ha
      · rename_i h1; exact (one_ok o w h1 ok st).2 ev rfl
      · cases ha
  · intro b' hl hb'; subst hl; rw [hb] at hb'; cases hb'
    cases k with
    | cons g k => simp [all] at ha
    | nil =>
      simp [all] at ha; obtain ⟨rfl, rfl⟩ := ha
      refine ⟨?_, ?_, ?_, ?_⟩
      · split at ht
        · rename_i l hl; exact ⟨_, by simpa using ht, rfl, looks_ok w ok.env.holds hl⟩
        · cases ht
      · intro m hm
        have he := List.all_eq_true.mp ho _ hm
        unfold edge at he
        split at he
        · omega
        · split at he
          · rename_i hb2 _; exact Nat.le_of_lt (small hb2)
          · cases he
      · intro m hm c' hc p hp
        have he := List.all_eq_true.mp ho _ hm
        have hne : m ≠ P.blocks.size := by
          intro hh; subst hh; simp at hc
        simp only [edge, hne, if_false, hc] at he
        split at he
        · rename_i b2 k2 hb2 _
          cases hb2
          simp only [Bool.and_eq_true] at he
          have hq := List.all_eq_true.mp he.1.2 p hp
          simp only [Bool.and_eq_true] at hq
          have hq := hq.2
          split at hq
          · rename_i i hi; exact ⟨_, List.contains_iff_mem.mp hq, rfl, rfl, entered_ok w ok.env _ _ _ _ hi⟩
          · cases hq
        · cases he
      · intro hm
        have he := List.all_eq_true.mp ho _ hm
        simp only [edge, if_true] at he
        split at he
        · rename_i l hl
          exact ⟨_, List.contains_iff_mem.mp he, rfl, mapM_ok (fun (p : Nat × List (Nat × Nat)) => enter P.last n s.regs p.1) _ (fun x i hx => entered_ok w ok.env _ _ _ _ hx) _ _ hl⟩
        · cases he

#print axioms complete

/-! ## Every program has a map

The check above answers for one program at a time. This is about all of them: whatever a program does, as long as it is made of these steps
and goes nowhere outside itself, it has a map that misses nothing, and `plain` makes it. So a language that is new cannot turn out to have
none. The maps that midair makes say more about each value; if one of them were ever refused, this one is always there. -/

def Ins.within (N : Nat) : Ins → Bool
  | .work to _ l => decide (to < N) && l.all (decide <| · < N)
  | .load to _ a | .look to _ a => decide (to < N) && decide (a < N)
  | .store _ v a => decide (v < N) && decide (a < N)
  | .call to _ l => (match to with | none => true | some r => decide (r < N)) && l.all (decide <| · < N)

def within (N : Nat) (phis : List (Nat × List (Nat × Nat))) : Bool := phis.all fun p => decide (p.1 < N) && p.2.all fun q => decide (q.2 < N)

/-- It uses no register beyond the first `N`, and goes nowhere outside itself. -/
def Prog.within (P : Prog) (N : Nat) : Bool :=
  (P.blocks.toList.all fun b => Map.within N b.phis && b.steps.all (Ins.within N) && b.by_.all (decide <| · < N) && b.outs.all (decide <| · ≤ P.blocks.size)) &&
    Map.within N P.last

def Ins.says : Ins → Option Claim
  | .work .. => none
  | .load to n a | .look to n a => some (.read to n a)
  | .store n v a => some (.write n a v)
  | .call to f l => some (.call to f l)

/-- The register that a register gets its value from when a block is entered. -/
def source (phis : List (Nat × List (Nat × Nat))) (from_ r : Nat) : Nat :=
  match phis.lookup r with
  | none => r
  | some l => match l.lookup from_ with | some a => a | none => r

/-- Every value by its own name, and everything that happens in terms of those. -/
def plain (P : Prog) (N : Nat) : Map where
  table := (Array.range N).map .reg
  claims := P.blocks.toList.flatMap fun b => b.steps.filterMap Ins.says
  turns := (List.range P.blocks.size).filterMap fun n => P.blocks[n]?.map fun b => (n, b.by_)
  joins := (List.range P.blocks.size).flatMap fun n => match P.blocks[n]? with
    | none => []
    | some b => b.outs.flatMap fun m => match P.blocks[m]? with | none => [] | some c => c.phis.map fun p => ((m, n), (p.1, source c.phis n p.1))
  next := (List.range P.blocks.size).map fun n => (n, P.last.map fun p => source P.last n p.1)
  own := (Array.range N).map some
  fixed := #[]
  on := (Array.range N).map fun r => [r]
  notes := P.blocks.map fun b => some ⟨[], false, b.steps.map fun _ => none⟩

section
variable {P : Prog} {N : Nat}

theorem plain_look {r : Nat} (h : r < N) : look (plain P N) [] r = some r := by simp [look, plain, h]
theorem plain_looks {l : List Nat} (h : l.all (decide <| · < N) = true) : looks (plain P N) [] l = some l := by
  induction l with
  | nil => simp [looks]
  | cons x l ih =>
    simp only [List.all_cons, Bool.and_eq_true, decide_eq_true_eq] at h
    have := ih h.2
    simp only [looks] at this
    simp [looks, List.mapM_cons, plain_look h.1, this]
theorem plain_fixed (r : Nat) : isFixed (plain P N) r = false := by simp [isFixed, plain]
theorem plain_set (r : Nat) : set (plain P N) [] r none = [] := by simp [set, drop]
theorem plain_fits (r : Nat) (n : Option Node) : fits (plain P N) r none n = true := by simp [fits, plain_fixed]

theorem plain_one {i : Ins} (h : i.within N = true) (c : ∀ x, i.says = some x → x ∈ (plain P N).claims) :
    one (Has.lists (plain P N)) (plain P N) i none [] false = some ([], false) := by
  have k : ∀ x, i.says = some x → (Has.lists (plain P N)).claim x = true := fun x hx => List.contains_iff_mem.mpr (c x hx)
  cases i with
  | work to op l => simp [one, plain_fits, plain_set]
  | load to n a =>
    simp only [Ins.within, Bool.and_eq_true, decide_eq_true_eq] at h
    simp [one, plain_look h.2, plain_fits, plain_set, k _ rfl]
  | look to n a =>
    simp only [Ins.within, Bool.and_eq_true, decide_eq_true_eq] at h
    simp [one, plain_look h.2, plain_fits, plain_set, k _ rfl]
  | store n v a =>
    simp only [Ins.within, Bool.and_eq_true, decide_eq_true_eq] at h
    simp [one, plain_look h.1, plain_look h.2, k _ rfl]
  | call to f l =>
    simp only [Ins.within, Bool.and_eq_true] at h
    cases to with
    | none => simp [one, plain_looks h.2, k _ rfl]
    | some r => simp [one, plain_looks h.2, plain_fits, plain_set, k _ rfl]

theorem plain_all {l : List Ins} (h : l.all (Ins.within N) = true) (c : ∀ i ∈ l, ∀ x, i.says = some x → x ∈ (plain P N).claims) :
    all (Has.lists (plain P N)) (plain P N) l (l.map fun _ => none) [] false = some ([], false) := by
  induction l with
  | nil => rfl
  | cons i l ih =>
    simp only [List.all_cons, Bool.and_eq_true] at h
    simp only [List.map_cons, all, plain_one h.1 (c i (by simp))]
    exact ih h.2 fun j hj => c j (by simp [hj])

theorem source_within {phis : List (Nat × List (Nat × Nat))} (h : within N phis = true) (n : Nat) {r : Nat} (hr : r < N) : source phis n r < N := by
  unfold source
  cases hp : phis.lookup r with
  | none => exact hr
  | some l =>
    have := List.all_eq_true.mp h _ (lookup_mem hp)
    simp only [Bool.and_eq_true] at this
    dsimp only
    cases hl : l.lookup n with
    | none => exact hr
    | some a => simpa using List.all_eq_true.mp this.2 _ (lookup_mem hl)

theorem plain_entered {phis : List (Nat × List (Nat × Nat))} (h : within N phis = true) (n : Nat) {r : Nat} (hr : r < N) :
    entered phis n (look (plain P N) []) r = some (source phis n r) := by
  have s := source_within h n hr
  unfold entered; unfold source at s ⊢
  cases hp : phis.lookup r with
  | none => exact plain_look hr
  | some l =>
    rw [hp] at s; dsimp only at s ⊢
    cases hl : l.lookup n with
    | none => exact plain_look hr
    | some a => rw [hl] at s; exact plain_look s

theorem plain_mapM {phis : List (Nat × List (Nat × Nat))} (h : within N phis = true) (n : Nat) (l : List (Nat × List (Nat × Nat))) (hl : ∀ p ∈ l, p.1 < N) :
    l.mapM (fun p => entered phis n (look (plain P N) []) p.1) = some (l.map fun p => source phis n p.1) := by
  induction l with
  | nil => simp
  | cons p l ih => simp [List.mapM_cons, plain_entered h n (hl p (by simp)), ih fun q hq => hl q (by simp [hq])]

/-- **Every program has a map that misses nothing.** -/
theorem every (h : P.within N = true) (some_ : 0 < P.blocks.size) : check P (plain P N) = true := by
  simp only [Prog.within, Bool.and_eq_true] at h
  obtain ⟨hb, hl⟩ := h
  rw [check, tables_are]
  simp only [checkBy, Bool.and_eq_true]
  refine ⟨⟨⟨?_, ?_⟩, ?_⟩, ?_⟩
  · refine List.all_eq_true.mpr fun i hi => ?_
    have hi : i < N := by simpa [plain] using hi
    simp [plain, hi, Node.before, Node.told, ons]
  · refine List.all_eq_true.mpr fun i hi => ?_
    have hi : i < N := by simpa [plain] using hi
    simp [plain, hi]
  · simp [plain, Array.getElem?_eq_getElem some_]
  · refine List.all_eq_true.mpr fun n hn => ?_
    have hn : n < P.blocks.size := by simpa using hn
    have e := Array.getElem?_eq_getElem hn
    have hw := List.all_eq_true.mp hb P.blocks[n] (by simp)
    simp only [Bool.and_eq_true] at hw
    obtain ⟨⟨⟨_, hs⟩, hy⟩, ho⟩ := hw
    have notes : ∀ (m : Nat) (hm : m < P.blocks.size), (plain P N).notes[m]? = some (some ⟨[], false, P.blocks[m].steps.map fun _ => none⟩) := by
      intro m hm; simp [plain, hm]
    have a := plain_all (P := P) hs fun i hi x hx => by
      simp only [plain, List.mem_flatMap, List.mem_filterMap]
      exact ⟨_, by simp, i, hi, hx⟩
    simp only [block, e, notes n hn, a, lookQuick_is, plain_looks hy, Bool.and_eq_true]
    refine ⟨List.contains_iff_mem.mpr ?_, List.all_eq_true.mpr fun m hm => ?_⟩
    · simp only [plain, List.mem_filterMap, List.mem_range]
      exact ⟨n, hn, by simp [e]⟩
    · have hm' : m ≤ P.blocks.size := by simpa using List.all_eq_true.mp ho m hm
      unfold edge
      split
      · rw [plain_mapM hl n P.last fun p hp => by
          have := List.all_eq_true.mp hl p hp
          simp only [Bool.and_eq_true, decide_eq_true_eq] at this; exact this.1]
        refine List.contains_iff_mem.mpr ?_
        simp only [plain, List.mem_map, List.mem_range]
        exact ⟨n, hn, rfl⟩
      · rename_i hne
        have hlt : m < P.blocks.size := by omega
        have em := Array.getElem?_eq_getElem hlt
        simp only [em, notes m hlt, Bool.and_eq_true, List.all_nil, Bool.not_false, Bool.true_or, true_and, and_true]
        have hc := List.all_eq_true.mp hb P.blocks[m] (by simp)
        simp only [Bool.and_eq_true] at hc
        refine List.all_eq_true.mpr fun p hp => ?_
        have hp1 := List.all_eq_true.mp hc.1.1.1 p hp
        simp only [Bool.and_eq_true, decide_eq_true_eq] at hp1
        simp only [plain_fixed, plain_entered hc.1.1.1 n hp1.1, Bool.not_false, Bool.true_and]
        refine List.contains_iff_mem.mpr ?_
        simp only [plain, List.mem_flatMap, List.mem_range]
        refine ⟨n, hn, ?_⟩
        rw [e]; simp only [List.mem_flatMap]
        refine ⟨m, hm, ?_⟩
        rw [em]; simp only [List.mem_map]
        exact ⟨p, hp, rfl⟩
end

/-- So nothing that is made of these steps is without one, whichever language it belongs to. -/
theorem always_mapped (P : Prog) (N : Nat) (h : P.within N = true) (some_ : 0 < P.blocks.size) : ∃ M, Complete P M :=
  ⟨plain P N, complete P _ (every h some_)⟩

#print axioms always_mapped

/-! ## Reading what `midair-read cert` wrote: one function on each line, everything in numbers -/

abbrev Read := StateT Nat (ReaderT (Array Nat) Option)
def nat : Read Nat := do
  let i ← get
  let l ← read
  match l[i]? with
  | some n => StateT.set (i + 1); pure n
  | none => failure
def many {α : Type} (r : Read α) : Read (List α) := do
  let n ← nat
  let mut l := #[]
  for _ in [0:n] do l := l.push (← r)
  pure l.toList
def pair {α β : Type} (a : Read α) (b : Read β) : Read (α × β) := do let x ← a; let y ← b; pure (x, y)
/-- One more than the number, or 0 if there is none. -/
def may : Read (Option Nat) := do match ← nat with | 0 => pure none | n + 1 => pure (some n)
def phis : Read (List (Nat × List (Nat × Nat))) := many (pair nat (many (pair nat nat)))
def ins : Read Ins := do
  match ← nat with
  | 0 => pure (.work (← nat) (← nat) (← many nat))
  | 1 => pure (.load (← nat) (← nat) (← nat))
  | 2 => pure (.look (← nat) (← nat) (← nat))
  | 3 => pure (.store (← nat) (← nat) (← nat))
  | 4 => pure (.call (← may) (← nat) (← many nat))
  | _ => failure
def node : Read Node := do
  match ← nat with
  | 0 => pure (.reg (← nat))
  | 1 => pure (.work (← nat) (← many nat))
  | 2 => pure (.mem (← nat) (← nat))
  | _ => failure
def claim : Read Claim := do
  match ← nat with
  | 0 => pure (.read (← nat) (← nat) (← nat))
  | 1 => pure (.write (← nat) (← nat) (← nat))
  | 2 => pure (.call (← may) (← nat) (← many nat))
  | _ => failure
def note : Read (Option Note) := do
  match ← nat with
  | 0 => pure none
  | _ => pure (some { clean := (← nat) == 1, env := ← many (pair nat nat), gives := ← many may })
def function : Read (Nat × Prog × Map) := do
  let name ← nat
  let blocks ← many do pure { phis := ← phis, steps := ← many ins, by_ := ← many nat, outs := ← many nat : Block }
  let last ← phis
  let table ← many node
  let claims ← many claim
  let turns ← many (pair nat (many nat))
  let joins ← many (pair (pair nat nat) (pair nat nat))
  let next ← many (pair nat (many nat))
  let own ← many may
  let fixed ← many nat
  let on ← many (many nat)
  let mut notes := #[]
  for _ in blocks do notes := notes.push (← note)
  if (← get) != (← read).size then failure
  pure (name, { blocks := blocks.toArray, last }, { table := table.toArray, claims, turns, joins, next, own := own.toArray, fixed := (fixed.map (· == 1)).toArray, on := on.toArray, notes })

def numbers (s : String) : Array Nat := Id.run do
  let mut l := #[]
  let mut n := 0
  let mut on := false
  for c in s.toUTF8 do
    if 48 ≤ c && c ≤ 57 then n := n * 10 + (c.toNat - 48); on := true
    else if on then l := l.push n; n := 0; on := false
  if on then l.push n else l

end Midair.Map

open Midair.Map in
/-- One line of a file: which function, how many steps, how many things that can happen, and the answer. It is also looked at whether
`every` holds for this program. -/
def answer (line : String) : Option (Nat × Nat × Nat × Bool) :=
  match (function.run 0).run (numbers line) with
  | none => none
  | some ((name, p, m), _) => some (name, p.blocks.foldl (fun n b => n + b.steps.length + b.phis.length) 0, m.claims.length, p.within m.own.size && check p m)

def main (args : List String) : IO UInt32 := do
  let mut bad : UInt32 := 0
  for f in args do
    let h ← IO.FS.Handle.mk f .read
    -- Functions have nothing to do with each other, so several are looked at at once. Few at a time go to one worker, long ones alone.
    let mut work := #[]
    let mut some_ := #[]
    let mut size := 0
    repeat
      let l ← h.getLine
      if l.isEmpty then break
      some_ := some_.push l
      size := size + l.utf8ByteSize
      if size > 200000 then
        let now := some_
        work := work.push (Task.spawn fun _ => now.map answer)
        some_ := #[]
        size := 0
    let now := some_
    work := work.push (Task.spawn fun _ => now.map answer)
    let mut funs := 0
    let mut steps := 0
    let mut claims := 0
    let mut no := 0
    for t in work do
      for a in t.get do
        funs := funs + 1
        match a with
        | none => IO.println s!"{f}: line {funs} cannot be read"; no := no + 1
        | some (name, n, c, ok) =>
          steps := steps + n
          claims := claims + c
          if !ok then IO.println s!"{f}: function {name}, line {funs}: no"; no := no + 1
    IO.println s!"{f}: {funs - no} of {funs} functions, {steps} steps: nothing is missing in what the map says; {claims} things that can happen"
    if no != 0 || funs == 0 then bad := 1
  pure bad
