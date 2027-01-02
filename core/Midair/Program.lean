import Midair.Map
/-!
# One form for every program

What a build tool of any language writes down about a program, before anything is decided: its functions as lists of small steps, and nothing about
the language itself. A binding only translates what its compiler puts out (bytecode, for most). What a library of the language does is written in the
same form, so the analysis knows no library and no language either.

Values live in registers of a function, in variables of the whole program, and in fields of objects. An object may have another one behind it, in its
field `up`, where whatever it does not have itself is looked for: the class of an object, a prototype, a module.
-/
namespace Midair.Form

/-- What a function is called with: a register, and after the name of a parameter if the caller says it (0 if not, otherwise one more than the text). -/
abbrev Arg := Nat × Nat

/-- One step. `d` is the register that gets the result. `t` is a text: a constant, a field, the name of something. -/
inductive Ins where
  | const (d t : Nat)
  | move (d a : Nat)
  /-- Works something out from values alone, and from what is in the objects among them. It changes nothing and cannot notice anything else. -/
  | work (d t : Nat) (args : List Nat)
  /-- The same, where what is in the objects has nothing to do with it: whether two are the same one, or whether there is one at all. -/
  | test (d t : Nat) (args : List Nat)
  /-- The same, but what comes out can be one of the objects that went in, or have in it what they have, like two lists one after the other. -/
  | mix (d t : Nat) (args : List Nat)
  /-- Makes an object. `t` says what the developer calls it. -/
  | make (d t : Nat)
  /-- Makes a function that holds on to some values. -/
  | func (d f : Nat) (holds : List Nat)
  | held (d i : Nat)
  | get (d o t : Nat)
  | put (o t a : Nat)
  /-- A field whose name is worked out. It can be any of those whose names begin with `[`. With `nth`, it is a place in a list, and so only one of those with a number. -/
  | take (d o i : Nat) (nth : Option Nat)
  | fill (o i a : Nat)
  | read (d g : Nat)
  | write (g a : Nat)
  | call (d f : Nat) (args : List Arg)
  | send (d o t : Nat) (args : List Arg)
  | apply (d a : Nat) (args : List Arg)
  /-- Something outside is asked, which may keep what it is given and may call it. -/
  | ask (d t : Nat) (args : List Arg)
  | branch (c l : Nat)
  | jump (l : Nat)
  | ret (a : Nat)
  | fail (a : Nat)
  /-- Others may run before the next step. -/
  | wait
  /-- Says what stays from one time to the next of something that is shown or put together again and again. The arguments with a name are parts of it, and each of them only
  counts if something that stays is in it. Without one, and without `itself`, nothing stays, and then it does not matter what it was given. -/
  | tie (d t : Nat) (itself : Bool) (args : List Arg)
  /-- The same, where it is known to be none of ours that is no function (1), to be no function (0), to come from outside (2), to be one of ours (3), or not to be of the class that is in the variable with this number less 4. -/
  | sift (d a : Nat) (which : Nat)
deriving Repr, Inhabited, BEq

structure Fn where
  name : Nat
  role : Nat
  params : Nat
  /-- Somebody outside can begin it from the beginning. -/
  root : Bool
  /-- It runs once, when the program starts. -/
  start : Bool
  /-- Always gets the object it is called on, or nothing, before everything else. -/
  this : Bool
  /-- Its work cannot be counted. -/
  endless : Bool
  /-- What a library of the language does, written down by us. Whoever calls it from outside does nothing that they could not do to the object themselves. -/
  quiet : Bool
  /-- The compiler has made sure that things are what they are taken for. Where no object is known, there is none, and not one that was lost. -/
  typed : Bool
  /-- It is what something outside does, such as a library that is not part of the program, written down by us. Whoever it calls is called from outside. -/
  foreign : Bool
  /-- It only does something with what comes from outside, which it is given last. -/
  asked : Bool := false
  /-- What is called here and is no function fails, and nothing else comes of it. -/
  strict : Bool := false
  /-- What the parameters are called, for callers that say it, and then what it holds on to. -/
  names : List Nat
  code : Array Ins
  /-- From, to, where it goes on after something failed, and the register with what it was. -/
  tries : List (Nat × Nat × Nat × Nat)
  /-- For each step, functions of a library that this step has a copy of: the function and the copy. What goes through one of them has nothing to do with what goes through another. -/
  copies : Array (List (Nat × Nat)) := #[]
deriving Repr, Inhabited

/-- What is known about something outside: a call of the system or of a library that is not part of the program. Without this, it may do anything. -/
structure Ask where
  text : Nat
  /-- The process for which this is so. The same name can mean something else in another one. -/
  role : Nat
  /-- It keeps nothing of what it is given, and changes nothing in it. -/
  looks : Bool
  /-- It does not fail in ordinary use. -/
  calm : Bool
  /-- It is what every text and number can do, when it is called on one: it gives something back, and changes nothing. -/
  plain : Bool
  /-- What it is given besides functions only says when they are called. -/
  timer : Bool
  /-- It is what something outside does by itself when one of its fields is looked at or changed. If the first that it is given can only be ours, nothing happens.
  Together with `plain`, and with the name of a field: whatever is put there becomes a text outside, and is not kept as what it was. -/
  there : Bool
  /-- The functions that it gets are only called after everything that is going on is over, such as what waits for a click. That they will be called is something that is kept,
  under the names in `writes`. What they look at is kept as well, and has names of its own. -/
  later : Bool
  /-- Somebody reads it, and that is all. What was written while the program started stays until the program writes it again. -/
  shown : Bool
  /-- Only what belongs to the program itself can do it. When it is called on something that cannot, it is not that which is there. -/
  mine : Bool
  /-- Names for what lies outside: the files, a table, the answer to somebody. What it gives back depends on `reads`, and it changes `writes`. -/
  reads : List Nat
  writes : List Nat
deriving Repr, Inhabited

structure Program where
  app : Name
  build : Name
  roles : List Name
  texts : Array Name
  fns : Array Fn
  /-- The variables of the whole program: their name, the process that has them, and the form of what they keep. -/
  vars : Array (Nat × Nat × Nat)
  asks : Array Ask
deriving Repr, Inhabited

def Arg.read? : Val → Option Arg
  | .num r => some (r, 0) | .list [.num t, .num r] => some (r, t + 1) | _ => none

def Ins.read? : Val → Option Ins
  | .list (.num 12 :: .num d :: .num f :: l) => (l.mapM Arg.read?).map (.call d f)
  | .list (.num 13 :: .num d :: .num o :: .num t :: l) => (l.mapM Arg.read?).map (.send d o t)
  | .list (.num 14 :: .num d :: .num a :: l) => (l.mapM Arg.read?).map (.apply d a)
  | .list (.num 15 :: .num d :: .num t :: l) => (l.mapM Arg.read?).map (.ask d t)
  | .list (.num 23 :: .num d :: .num t :: .num s :: l) => (l.mapM Arg.read?).map (.tie d t (s == 1))
  | .list (.num k :: l) => do
    let l ← l.mapM Val.nat?
    match k, l with
    | 24, [d, a, k] => some (.sift d a k)
    | 0, [d, t] => some (.const d t) | 1, [d, a] => some (.move d a) | 2, d :: t :: l => some (.work d t l) | 3, [d, t] => some (.make d t)
    | 4, d :: f :: l => some (.func d f l) | 5, [d, i] => some (.held d i) | 6, [d, o, t] => some (.get d o t) | 7, [o, t, a] => some (.put o t a)
    | 8, [d, o, i] => some (.take d o i none) | 22, [d, o, i, t] => some (.take d o i (some t)) | 9, [o, i, a] => some (.fill o i a) | 10, [d, g] => some (.read d g) | 11, [g, a] => some (.write g a)
    | 16, [c, l] => some (.branch c l) | 17, [l] => some (.jump l) | 18, [a] => some (.ret a) | 19, [a] => some (.fail a) | 20, [] => some .wait | 21, d :: t :: l => some (.mix d t l) | 25, d :: t :: l => some (.test d t l)
    | _, _ => none
  | _ => none

/-- The registers that a step looks at. -/
def Ins.looks : Ins → List Nat
  | .move _ a | .sift _ a _ => [a] | .work _ _ l | .test _ _ l | .mix _ _ l => l | .func _ _ l => l | .get _ o _ => [o] | .put o _ a => [o, a] | .take _ o i _ => [o, i] | .fill o i a => [o, i, a]
  | .write _ a => [a] | .call _ _ l => l.map (·.1) | .send _ o _ l => o :: l.map (·.1) | .apply _ a l => a :: l.map (·.1) | .ask _ _ l | .tie _ _ _ l => l.map (·.1) | .branch c _ => [c] | .ret a => [a] | .fail a => [a] | _ => []
/-- The register that a step fills. -/
def Ins.gives : Ins → Option Nat
  | .const d _ | .move d _ | .work d _ _ | .mix d _ _ | .make d _ | .func d _ _ | .held d _ | .get d _ _ | .take d _ _ _ | .read d _ | .call d _ _ | .send d _ _ _ | .apply d _ _ | .ask d _ _ | .tie d _ _ _ | .sift d _ _ | .test d _ _ => some d
  | _ => none
def Ins.fits (fns vars texts size : Nat) : Ins → Bool
  | .const _ t | .work _ t _ | .test _ t _ | .mix _ t _ | .make _ t | .get _ _ t | .put _ t _ | .send _ _ t _ | .ask _ t _ | .tie _ t _ _ => t < texts
  | .func _ f _ | .call _ f _ => f < fns
  | .read _ g | .write g _ => g < vars
  | .sift _ _ k => k < 4 + vars
  | .branch _ l | .jump l => l < size
  | _ => true

def Fn.read? : Val → Option Fn
  | .list [.num name, .num role, .num params, .num marks, .list names, .list code, .list tries, .list own] => do
    let names ← names.mapM Val.nat?
    let code ← code.mapM Ins.read?
    let tries ← tries.mapM fun | .list [.num a, .num b, .num c, .num d] => some (a, b, c, d) | _ => none
    let own ← own.mapM fun | .list [.num i, .num g, .num h] => some (i, g, h) | _ => none
    some { name, role, params, root := marks % 2 == 1, start := marks / 2 % 2 == 1, this := marks / 4 % 2 == 1, endless := marks / 8 % 2 == 1, quiet := marks / 16 % 2 == 1, typed := marks / 32 % 2 == 1, foreign := marks / 64 % 2 == 1, asked := marks / 128 % 2 == 1, strict := marks / 256 % 2 == 1, names, code := code.toArray, tries,
           copies := if own.isEmpty then #[] else own.foldl (fun a (i, g, h) => a.modify i ((g, h) :: ·)) (Array.replicate code.length []) }
  | _ => none

def Ask.read? : Val → Option Ask
  | .list [.num text, .num marks, r, w, .num role] => do some { text, role, looks := marks % 2 == 1, calm := marks / 2 % 2 == 1, plain := marks / 4 % 2 == 1, timer := marks / 8 % 2 == 1, there := marks / 16 % 2 == 1, later := marks / 32 % 2 == 1, shown := marks / 64 % 2 == 1, mine := marks / 128 % 2 == 1, reads := ← r.many Val.nat?, writes := ← w.many Val.nat? }
  | _ => none

def Program.read? : Val → Option Program
  | .list [.num 1, .text app, .text build, roles, texts, .list fns, .list vars, .list asks] => do
    let roles ← roles.many Val.text?
    let texts ← texts.many Val.text?
    let fns ← fns.mapM Fn.read?
    let vars ← vars.mapM fun | .list [.num n, .num r, .num f] => some (n, r, f) | _ => none
    let asks ← asks.mapM Ask.read?
    let p : Program := { app, build, roles, texts := texts.toArray, fns := fns.toArray, vars := vars.toArray, asks := asks.toArray }
    guard (fns.all fun f => f.name < p.texts.size && f.role < roles.length && f.code.all (Ins.fits p.fns.size p.vars.size p.texts.size f.code.size) && (f.tries.all fun t => t.2.2.1 < f.code.size) && f.copies.all fun l => l.all fun (_, h) => h < p.fns.size)
    guard (vars.all fun v => v.1 < p.texts.size && v.2.1 < roles.length && v.2.2 < p.texts.size)
    guard (asks.all fun a => a.text < p.texts.size && a.role < roles.length && (a.reads ++ a.writes).all (· < p.texts.size))
    some p
  | _ => none

def Program.text (p : Program) (t : Nat) : Name := (p.texts[t]?).getD []
def Program.fn (p : Program) (f : Nat) : Fn := (p.fns[f]?).getD default
/-- Where in a table of everything outside something is that a function asks. -/
def Program.askAt (p : Program) (f t : Nat) : Nat := (p.fn f).role * (p.texts.size + 1) + t
def Program.table {α : Type} (p : Program) (none_ : α) (of : Ask → α) : Array α :=
  p.asks.foldl (fun a k => a.set! (k.role * (p.texts.size + 1) + k.text) (of k)) (Array.replicate (p.roles.length * (p.texts.size + 1)) none_)
/-- `!` is before what can fail by itself, such as a place that is not there. `!=` and `!` alone (not) are not that. -/
def Program.fragile (p : Program) (t : Nat) : Bool := match p.text t with | [33] => false | 33 :: 61 :: _ => false | 33 :: _ => true | _ => false

/-! ## Sets of numbers, in order -/

def both_ : List Nat → List Nat → List Nat
  | [], l => l
  | l, [] => l
  | a :: l, b :: r => if a < b then a :: both_ l (b :: r) else if b < a then b :: both_ (a :: l) r else a :: both_ l r
termination_by a b => a.length + b.length
end Midair.Form
