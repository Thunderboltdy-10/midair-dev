import Midair.Data
/-!
# What a build says about a program

A map lists every part of a whole application, in all its processes, and what each part can reach. It names no language, framework or system.
Whatever a build cannot follow, it has to say: a part marked `unknown` may reach anything.
-/
namespace Midair

abbrev Name := List UInt8

/-- What a part is. -/
inductive Kind where
  /-- Something that runs. -/
  | code
  /-- Something that keeps a value: a variable, a field of a kind of object, a variable that a function inside another one still holds. -/
  | cell
  /-- What two parts have agreed on: a message, a file format, the parameters of something called from elsewhere. -/
  | contract
  /-- What runs once, when the program starts. -/
  | start
deriving DecidableEq, Repr, Inhabited

structure Part where
  name : Name
  /-- Which process it lives in. -/
  role : Nat
  kind : Kind
  /-- Changes whenever what it does, or the form of what it keeps, can have changed. -/
  digest : Name
  /-- Every part it may reach, in any process. Places in the list of parts. -/
  uses : List Nat
  /-- For a cell, the value it begins with, if that is a constant. Written down in a way that is the same only for the same value. -/
  first : Option Name
  /-- For a cell, every way in which something is put into it: who does it, and what is put in. -/
  writes : List (Nat × Name)
  /-- For code that others hold on to: the variables around it that it needs. -/
  holds : List Nat
  /-- Something outside can begin it: a key, a click, a timer, a message, a request. -/
  root : Bool
  /-- It may reach things that are not listed. -/
  unknown : Bool
  /-- It may put something into a cell in a way that is not listed. -/
  hidden : Bool
  /-- Its work cannot be counted, so nobody can say when it has ended. -/
  uncounted : Bool
  /-- For something that runs at the start: it only adds something, and means the same when it runs later. -/
  late : Bool
deriving Repr, Inhabited, DecidableEq

structure Map where
  app : Name
  build : Name
  roles : List Name
  parts : Array Part
deriving Repr, Inhabited

def Map.at? (m : Map) (i : Nat) : Option Part := m.parts[i]?

/-! ## Order and lookup -/

def Name.lt : Name → Name → Bool
  | [], [] => false
  | [], _ :: _ => true
  | _ :: _, [] => false
  | a :: l, b :: r => if a < b then true else if b < a then false else Name.lt l r

theorem Name.lt_irrefl (a : Name) : Name.lt a a = false := by
  induction a with
  | nil => rfl
  | cons x a ih => simp [Name.lt, ih, UInt8.lt_irrefl]

theorem Name.lt_trans : ∀ {a b c : Name}, Name.lt a b = true → Name.lt b c = true → Name.lt a c = true
  | [], [], _, h, _ => by simp [Name.lt] at h
  | [], _ :: _, [], _, h => by simp [Name.lt] at h
  | [], _ :: _, _ :: _, _, _ => by simp [Name.lt]
  | _ :: _, [], _, h, _ => by simp [Name.lt] at h
  | _ :: _, _ :: _, [], _, h => by simp [Name.lt] at h
  | x :: a, y :: b, z :: c, h1, h2 => by
    simp only [Name.lt] at *
    simp only [UInt8.lt_iff_toNat_lt] at *
    by_cases hxy : x.toNat < y.toNat
    · by_cases hyz : y.toNat < z.toNat
      · rw [if_pos (by omega)]
      · rw [if_neg hyz] at h2
        by_cases hzy : z.toNat < y.toNat
        · simp [hzy] at h2
        · rw [if_pos (by omega)]
    · rw [if_neg hxy] at h1
      by_cases hyx : y.toNat < x.toNat
      · simp [hyx] at h1
      · rw [if_neg hyx] at h1
        by_cases hyz : y.toNat < z.toNat
        · rw [if_pos (by omega)]
        · rw [if_neg hyz] at h2
          by_cases hzy : z.toNat < y.toNat
          · simp [hzy] at h2
          · rw [if_neg hzy] at h2
            rw [if_neg (by omega), if_neg (by omega)]; exact Name.lt_trans h1 h2

/-- Does `p` hold for every number below `n`? -/
def below : Nat → (Nat → Bool) → Bool
  | 0, _ => true
  | n + 1, p => p n && below n p

theorem below_iff {n : Nat} {p : Nat → Bool} : below n p = true ↔ ∀ i < n, p i = true := by
  induction n with
  | zero => simp [below]
  | succ n ih =>
    simp only [below, Bool.and_eq_true, ih]
    exact ⟨fun h i hi => by rcases Nat.lt_succ_iff_lt_or_eq.mp hi with h' | rfl; exact h.2 i h'; exact h.1,
           fun h => ⟨h n (by omega), fun i hi => h i (by omega)⟩⟩

/-- In order, each name once, and nothing points to where nothing is. -/
def Map.tidy (m : Map) : Bool :=
  below m.parts.size fun i => match m.parts[i]? with
    | none => false
    | some p => (match m.parts[i + 1]? with | some q => Name.lt p.name q.name | none => true)
        && p.uses.all (· < m.parts.size) && p.writes.all (·.1 < m.parts.size) && p.holds.all (· < m.parts.size) && p.role < m.roles.length

theorem Map.tidy_part {m : Map} (h : m.tidy = true) {i : Nat} {p : Part} (hp : m.at? i = some p) :
    (∀ j ∈ p.uses, j < m.parts.size) ∧ (∀ w ∈ p.writes, w.1 < m.parts.size) := by
  have hi : i < m.parts.size := by
    rcases Nat.lt_or_ge i m.parts.size with h | h
    · exact h
    · simp [Map.at?, Array.getElem?_eq_none h] at hp
  have := below_iff.mp h i hi
  simp only [Map.at?] at hp
  rw [hp] at this
  simp only [Bool.and_eq_true, List.all_eq_true, decide_eq_true_eq] at this
  exact ⟨this.1.1.1.2, this.1.1.2⟩

theorem Map.ordered {m : Map} (h : m.tidy = true) : ∀ {i j : Nat} {p q : Part}, i < j → m.at? i = some p → m.at? j = some q →
    Name.lt p.name q.name = true := by
  intro i j
  induction j with
  | zero => intro _ _ h; omega
  | succ j ih =>
    intro p q hij hp hq
    have hj : j + 1 < m.parts.size := by
      rcases Nat.lt_or_ge (j + 1) m.parts.size with h | h
      · exact h
      · simp [Map.at?, Array.getElem?_eq_none h] at hq
    have t := below_iff.mp h j (by omega)
    have hmid : m.parts[j]? = some m.parts[j] := Array.getElem?_eq_getElem (by omega)
    simp only [Map.at?] at hq hp
    rw [hmid, hq] at t
    simp only [Bool.and_eq_true] at t
    rcases Nat.lt_succ_iff_lt_or_eq.mp hij with h' | rfl
    · exact Name.lt_trans (ih h' hp hmid) t.1.1.1.1
    · rw [hmid] at hp; simp only [Option.some.injEq] at hp; subst hp; exact t.1.1.1.1

/-- A name stands for one part. -/
theorem Map.once {m : Map} (h : m.tidy = true) {i j : Nat} {p q : Part} (hp : m.at? i = some p) (hq : m.at? j = some q)
    (e : p.name = q.name) : i = j := by
  rcases Nat.lt_trichotomy i j with l | l | l
  · have := m.ordered h l hp hq; rw [e, Name.lt_irrefl] at this; simp at this
  · exact l
  · have := m.ordered h l hq hp; rw [e, Name.lt_irrefl] at this; simp at this

/-- Where a name is, looking in the middle first. -/
def Map.find (m : Map) (n : Name) : Option Nat := go m.parts.size 0 m.parts.size
where
  go : Nat → Nat → Nat → Option Nat
  | 0, _, _ => none
  | fuel + 1, lo, hi =>
    if hi ≤ lo then none else
    let mid := (lo + hi) / 2
    match m.parts[mid]? with
    | none => none
    | some p => if Name.lt n p.name then go fuel lo mid else if Name.lt p.name n then go fuel (mid + 1) hi else some mid

/-! ## Reading and writing

Parts refer to each other by their place in the list, and to what is put into cells by its place in a table of texts, because the same few texts come
back very often. A build tool may have both lists in any order. In the form that is signed they are in order. -/

def Kind.num : Kind → Nat | .code => 0 | .cell => 1 | .contract => 2 | .start => 3
def Kind.of? : Nat → Option Kind | 0 => some .code | 1 => some .cell | 2 => some .contract | 3 => some .start | _ => none

def flag (b : Bool) (n : Nat) : Nat := if b then n else 0
def Part.marks (p : Part) : Nat := flag p.root 1 + flag p.unknown 2 + flag p.hidden 4 + flag p.uncounted 8 + flag p.late 16

def Val.nat? : Val → Option Nat | .num n => some n | _ => none
def Val.text? : Val → Option Name | .text t => some t | _ => none
def Val.list? : Val → Option (List Val) | .list l => some l | _ => none
def Val.many {α : Type} (f : Val → Option α) : Val → Option (List α) | .list l => l.mapM f | _ => none

/-- Reads places in turn: who puts something in, and what. -/
def fillsOf (texts : Array Name) : List Val → List (Nat × Name) → Option (List (Nat × Name))
  | [], out => some out.reverse
  | .num u :: .num t :: l, out => match texts[t]? with | some n => fillsOf texts l ((u, n) :: out) | none => none
  | _, _ => none

def Part.read (texts : Array Name) : Val → Option Part
  | .list [.text name, .num role, .num kind, .text digest, .num marks, uses, first, .list writes, holds] => do
    let kind ← Kind.of? kind
    guard (marks < 32)
    let uses ← uses.many Val.nat?
    let first ← match first with | .list [] => some none | .list [.text f] => some (some f) | _ => none
    let writes ← fillsOf texts writes []
    let holds ← holds.many Val.nat?
    some { name, role, kind, digest, uses, first, writes, holds, root := marks % 2 == 1, unknown := marks / 2 % 2 == 1, hidden := marks / 4 % 2 == 1, uncounted := marks / 8 % 2 == 1, late := marks / 16 % 2 == 1 }
  | _ => none

/-- The form that is signed. -/
def Map.read : Val → Option Map
  | .list [.num 2, .text app, .text build, roles, texts, parts] => do
    let roles ← roles.many Val.text?
    let texts ← texts.many Val.text?
    let parts ← parts.many (Part.read texts.toArray)
    let m : Map := { app, build, roles, parts := parts.toArray }
    if m.tidy then some m else none
  | _ => none

theorem Map.read_tidy {v : Val} {m : Map} (h : Map.read v = some m) : m.tidy = true := by
  unfold Map.read at h
  split at h
  · simp only [Option.bind_eq_bind, Option.bind_eq_some_iff] at h
    obtain ⟨_, _, _, _, _, _, h⟩ := h
    split at h
    · next t => simp only [Option.some.injEq] at h; subst h; exact t
    · simp at h
  · simp at h

/-- Each thing once, where the same things are next to each other. -/
def dedup {α : Type} [BEq α] (l : List α) : List α :=
  (l.foldl (fun out a => match out with | b :: _ => if a == b then out else a :: out | [] => [a]) []).reverse
def sortNats (l : List Nat) : List Nat := dedup (l.mergeSort (· ≤ ·))

/-- In order, and where each one has gone. -/
def ranks (l : List Name) : List (Name × Nat) × Array Nat := Id.run do
  let order := l.zipIdx.mergeSort fun a b => !Name.lt b.1 a.1
  let mut out := Array.replicate order.length 0
  let mut i := 0
  for (_, was) in order do
    out := out.set! was i
    i := i + 1
  return (order, out)

def moved (to : Array Nat) : Val → Option Nat | .num i => to[i]? | _ => none
def movedPairs (parts texts : Array Nat) : List Val → List (Nat × Nat) → Option (List (Nat × Nat))
  | [], out => some out
  | .num u :: .num t :: l, out => match parts[u]?, texts[t]? with | some u, some t => movedPairs parts texts l ((u, t) :: out) | _, _ => none
  | _, _ => none
def flat (l : List (Nat × Nat)) : List Val := (l.foldl (fun out p => .num p.2 :: .num p.1 :: out) []).reverse

/-- From the form a build tool writes to the one that is signed. The order in which a tool found things makes no difference. What comes out can be read. -/
def Map.make : Val → Except Name Val
  | .list [.num 2, .text app, .text build, roles, texts, .list parts] => Id.run do
    let bad (s : String) : Except Name Val := .error s.toUTF8.toList
    let some texts := texts.many Val.text? | bad "texts"
    let (texts, toText) := ranks texts
    let given := parts.toArray
    let (order, toPart) := ranks (parts.map fun | .list (.text n :: _) => n | _ => [])
    let mut out := []
    for (n, i) in order do
      let some (.list [name, role, kind, digest, marks, uses, first, .list writes, holds]) := given[i]? | return .error n
      let some uses := uses.many (moved toPart) | return .error n
      let some writes := movedPairs toPart toText writes [] | return .error n
      let some holds := holds.many (moved toPart) | return .error n
      let writes := dedup (writes.mergeSort fun a b => a.1 < b.1 || a.1 == b.1 && a.2 ≤ b.2)
      out := .list [name, role, kind, digest, marks, .list ((sortNats uses).map .num), first, .list (flat writes), .list ((sortNats holds).map .num)] :: out
    let v : Val := .list [.num 2, .text app, .text build, roles, .list (texts.map fun t => .text t.1), .list out.reverse]
    if (Map.read v).isSome then .ok v else bad "two parts with one name, or something that is not in its form"
  | _ => .error "form".toUTF8.toList

end Midair
