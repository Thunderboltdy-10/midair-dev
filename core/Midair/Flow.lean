import Midair.Program
import Std.Data.HashMap
/-!
# What can be where

Follows every value through the whole program: which objects a register, a variable or a field can hold. It is about places in the code that make
objects, not about single objects, and it only errs by finding too much. Nothing is run.

Number 0 stands for everything outside. What gets there can be called, and looked into, by anybody.
-/
namespace Midair.Flow
open Form

/-- A place that makes an object, or a function. -/
structure Obj where
  fn : Nat
  at_ : Nat
  /-- The function that it is, if it is one. -/
  is : Option Nat
  text : Nat
deriving Repr, Inhabited

/-- Fields are numbers: 0 is any field, 1 what is behind, then the texts, then what a function holds on to. -/
abbrev Key := Nat
def anyKey : Key := 0
def upKey : Key := 1

structure Flow where
  objs : Array Obj
  /-- Where the registers of each function begin. -/
  base : Array Nat
  size : Array Nat
  /-- What is in each place. First come the registers, then the variables, then what functions give back, then fields. -/
  has : Array (List Nat)
  varAt : Nat
  /-- What each function gives back, and after that what each one fails with. -/
  retAt : Nat
  fieldAt : Std.HashMap Nat Nat
  /-- Which fields each object has, and where. -/
  fields : Array (List (Key × Nat))
  /-- Which object each step makes. -/
  maker : Std.HashMap Nat Nat
  /-- The processes in which somebody outside has each object in hand. What is sent to another process is a copy there, and only what belongs to this process can change it. -/
  out : Array (List Nat)
  /-- Functions that somebody outside can call. -/
  open_ : Array Bool
  /-- The objects that each function is. -/
  sites : Array (List Nat)
  /-- Which functions each step can begin, and whether it can lead outside. -/
  calls : Std.HashMap Nat (List Nat × Bool)
  /-- The processes in which somebody is asked whom nobody has described. He can put something else into whatever he gets at, also functions in the place of ours. Those that are described do not. -/
  strange : List Nat := []
  grew : Bool
  /-- Everything that is called by a name has been looked for, so that what is not there can be taken for something outside. -/
  sure : Bool
  /-- Fields that only ever have a text outside. -/
  said : List (Nat × Key) := []
  /-- What the class of something says that has nothing in it but things that are put in, such as a list. -/
  items : Key := 0
  /-- The field of a class of which everything is known, or 0. -/
  sure_ : Nat := 0
deriving Inhabited

def Flow.at_ (s : Flow) (n : Nat) : List Nat := (s.has[n]?).getD []
abbrev M := StateM Flow

def Flow.key (p : Program) (t : Nat) : Key := if p.text t == [94] then upKey else if p.text t == [42] then anyKey else t + 2
/-- A field whose name begins with a dot is not used from outside. A binding gives such names to what only the program itself can mean. -/
def Flow.keyOf (p : Program) (t : Option Nat) : Key := t.elim anyKey (Flow.key p)
def closed (p : Program) (k : Key) : Bool := k ≥ 2 && match p.text (k - 2) with | 46 :: _ => true | _ => false
/-- Names that begin with `[` are for what is in something, like the entries of a list, and can be worked out. Others are written in the program. -/
def item (p : Program) (k : Key) : Bool := k == anyKey || k ≥ 2 && match p.text (k - 2) with | 91 :: _ => true | _ => false
/-- `[0`, `[1` and so on, which are the places in a list, or `[#`, which a step says that looks at all of them and at nothing else. -/
def numeric (p : Program) (k : Key) : Bool := match p.text (k - 2) with | _ :: l => !l.isEmpty && l.all fun c => 48 ≤ c && c ≤ 57 || c == 35 | _ => false
def numbers (p : Program) (k : Key) : Bool := k ≥ 2 && (p.text (k - 2) == [91, 35] || p.text (k - 2) == [91, 64])
/-- `[@`: the places in a list in which there is something, and not only a text or a number. -/
def things (p : Program) (k : Key) : Bool := k ≥ 2 && p.text (k - 2) == [91, 64]
/-- Can these two mean the same field? -/
def same (p : Program) (j k : Key) : Bool := j == k || j == anyKey && item p k || k == anyKey && item p j || numbers p k && j ≥ 2 && item p j && numeric p j
/-- What says itself what is in it, in a field `(whole)`, is not looked through with `[@`. -/
def wholeKey (p : Program) (k : Key) : Bool := k ≥ 2 && p.text (k - 2) == "(whole)".toUTF8.toList
def skips (p : Program) (k : Key) (fs : List (Key × Nat)) : Bool := things p k && fs.any fun (j, _) => wholeKey p j
def Flow.holdKey (p : Program) (i : Nat) : Key := p.texts.size + 2 + i
def width (p : Program) : Nat := p.texts.size + 2 + 4096

def Ins.top (i : Ins) : Nat := (i.looks ++ i.gives.toList).foldl (fun n r => max n (r + 1)) 0

def start (p : Program) : Flow := Id.run do
  let mut base := #[]
  let mut size := #[]
  let mut at_ := 0
  let mut objs : Array Obj := #[{ fn := 0, at_ := 0, is := none, text := 0 }]
  let mut maker : Std.HashMap Nat Nat := {}
  let mut sites : Array (List Nat) := (List.replicate p.fns.size []).toArray
  for f in [0:p.fns.size] do
    let fn := p.fn f
    let n := fn.code.foldl (fun n i => max n (Ins.top i)) (fn.tries.foldl (fun n t => max n (t.2.2.2 + 1)) fn.params)
    base := base.push at_; size := size.push n; at_ := at_ + n
    for i in [0:fn.code.size] do
      match (fn.code[i]?).getD .wait with
      | .make _ t | .tie _ t _ _ => maker := maker.insert (f * 1048576 + i) objs.size; objs := objs.push { fn := f, at_ := i, is := none, text := t }
      | .func _ g _ => maker := maker.insert (f * 1048576 + i) objs.size; sites := sites.modify g (objs.size :: ·); objs := objs.push { fn := f, at_ := i, is := some g, text := (p.fn g).name }
      | _ => pure ()
  let varAt := at_
  let retAt := at_ + p.vars.size
  let total := retAt + 2 * p.fns.size
  return { objs, maker, base, size, has := (List.replicate total []).toArray, varAt, retAt, fieldAt := {}, fields := (List.replicate objs.size []).toArray,
           out := (List.replicate objs.size []).toArray.set! 0 (dedup (p.fns.toList.map (·.role))), open_ := p.fns.map (·.root), sites, calls := {}, grew := false, sure := false,
           said := (p.asks.toList.filter fun a => a.there && a.plain).map fun a => (a.role, a.text + 2),
           items := match p.texts.findIdx? (· == "(items)".toUTF8.toList) with | some t => t + 2 | none => 0,
           sure_ := match p.texts.findIdx? (· == "(known)".toUTF8.toList) with | some t => t + 2 | none => 0 }

def Flow.of (s : Flow) (o : Nat) : List (Key × Nat) := (s.fields[o]?).getD []
def Flow.isOut (s : Flow) (o : Nat) : Bool := !((s.out[o]?).getD []).isEmpty
def Flow.outIn (s : Flow) (role o : Nat) : Bool := ((s.out[o]?).getD []).contains role
/-- Can something be in here that nobody knows of? -/
def Flow.odd (s : Flow) (o : Nat) : Bool := ((s.out[o]?).getD []).any s.strange.contains
/-- Is there nothing in this but things that are put in? Then a name that somebody wrote down is none of them, only a number is. -/
def Flow.isList (s : Flow) (o : Nat) : Bool := s.items != 0 && (s.of o).any fun (j, at_) => j == upKey && ((s.has[at_]?).getD []).any fun c => (s.of c).any (·.1 == s.items)
/-- The fields that somebody can mean who has this name and something from outside: what was put there, and everything that got there. With `role`, only what this process can get at itself. Who looks
  can also have a copy of what another process has, so that this is for whoever changes something. -/
def Flow.beyond (p : Program) (s : Flow) (k : Key) (role : Option Nat := none) : List (Nat × Key × Nat) :=
  (List.range s.objs.size).flatMap fun o => if !(match role with | some r => s.outIn r o | none => s.isOut o) then [] else ((s.of o).filter fun (j, _) => j == k || same p j k && !(j == anyKey && k != anyKey && s.isList o && !numeric p k)).map fun (j, at_) => (o, j, at_)

def look (n : Nat) : M (List Nat) := do return ((← get).has[n]?).getD []
def add (n : Nat) (l : List Nat) : M Unit := do
  if l.isEmpty then return
  let old ← look n
  if old.isEmpty then modify fun s => { s with has := s.has.set! n l, grew := true } else
  let new := both_ old l
  if new.length != old.length then modify fun s => { s with has := s.has.set! n new, grew := true }

def reg (f r : Nat) : M Nat := do return ((← get).base[f]?).getD 0 + r
/-- The place of a field, made when somebody puts something there. -/
def field (p : Program) (o : Nat) (k : Key) : M Nat := do
  let s ← get
  match s.fieldAt[o * width p + k]? with
  | some n => return n
  | none =>
    let n := s.has.size
    set { s with has := s.has.push [], fieldAt := s.fieldAt.insert (o * width p + k) n, fields := s.fields.modify o ((k, n) :: ·), grew := true }
    return n

/-- What is found in an object under a name: in itself, and apart from that in what is behind it. -/
def find (p : Program) (k : Key) : Nat → List Nat → List Nat → List Nat → Bool → List Nat × List Nat → M (List Nat × List Nat)
  | 0, _, _, _, _, r => return r
  | _ + 1, [], [], _, _, r => return r
  | n + 1, [], next, seen, _, r => find p k n next [] seen true r
  | n + 1, o :: l, next, seen, deep, (own, behind) => do
    if seen.contains o then find p k n l next seen deep (own, behind) else
    let fs := ((← get).fields[o]?).getD []
    let fs := if skips p k fs then [] else fs
    let mut got := []
    let mut up := []
    for (j, at_) in fs do
      if j == upKey then up ← look at_
      if same p j k then got := both_ got (← look at_)
    find p k n l (both_ up next) (o :: seen) deep (if deep then (own, both_ behind got) else (both_ own got, behind))

/-- Everything that the name can mean in any of these. Outside, it can be whatever was ever put under this name into something that got there. -/
def load (p : Program) (l : List Nat) (k : Key) : M (List Nat × List Nat) := do
  let s ← get
  let (own, behind) ← find p k (s.objs.size + s.objs.size + 2) (l.filter (· != 0)) [] [] false ([], [])
  if l.contains 0 then
    let mut r := both_ [0] own
    for (_, _, at_) in s.beyond p k do r := both_ r (← look at_)
    return (r, behind)
  if l.any s.odd then
    let mut r := both_ [0] own
    for (j, at_) in s.of 0 do if same p j k then r := both_ r (← look at_)
    return (r, behind)
  return (own, behind)

def escape (role : Nat) (l : List Nat) : M Unit := do
  for o in l do
    if !(← get).outIn role o then modify fun s => { s with out := s.out.modify o (role :: ·), grew := true }

/-- What can have failed at this step goes to whoever catches it there, and otherwise to whoever calls. -/
def hurt (p : Program) (f at_ : Nat) (l : List Nat) : M Unit := do
  let s ← get
  let n := match (p.fn f).tries.find? fun (a, b, _, _) => a ≤ at_ && at_ < b with
    | some (_, _, _, r) => (s.base[f]?).getD 0 + r
    | none => s.retAt + p.fns.size + f
  add n l

def enter (p : Program) (f at_ d g : Nat) (self : Option (List Nat)) (args : List Arg) : M Unit := do
  let g := ((((p.fn f).copies[at_]?).getD []).lookup g).getD g
  let fn := p.fn g
  if fn.asked then if let some (r, _) := args.getLast? then if !(← look (← reg f r)).contains 0 then return
  let firstArg := if fn.this || self.isSome then 1 else 0
  if let some s := self then if fn.params > 0 then add (← reg g 0) s
  let mut i := firstArg
  for (r, name) in args do
    let v ← look (← reg f r)
    if name == 0 then
      -- What is too much is not looked at. A binding says it if a function can get hold of it in another way.
      if i < fn.params then add (← reg g i) v
      i := i + 1
    else match fn.names.findIdx? (· + 1 == name) with
      | some j => add (← reg g j) v
      | none => escape fn.role v
  add (← reg f d) (← look ((← get).retAt + g))
  hurt p f at_ (← look ((← get).retAt + p.fns.size + g))
  let k := f * 1048576 + at_
  modify fun s => match s.calls[k]? with
    | some (l, o) => if l.contains g then s else { s with calls := s.calls.insert k (both_ [g] l, o), grew := true }
    | none => { s with calls := s.calls.insert k ([g], false), grew := true }

/-- Can a function of the program be found from here? What belongs to a library of the language is none. -/
def calls_ (p : Program) (s : Flow) : Nat → List Nat → List Nat → Bool
  | 0, _, _ => true
  | _ + 1, [], _ => false
  | n + 1, o :: l, seen =>
    if o == 0 || seen.contains o then calls_ p s n l seen else
    if (((s.objs[o]?).bind (·.is)).map fun g => !(p.fn g).quiet).getD false then true else
    calls_ p s n ((s.of o).foldl (fun l (_, at_) => ((s.has[at_]?).getD []) ++ l) l) (o :: seen)
def Flow.fuel_ (s : Flow) : Nat := s.has.foldl (fun n l => n + l.length + 1) 16

/-- A step that leads outside: everything it gives can be used there from now on. Who only looks keeps nothing. Who only looks and calls functions later keeps these, and that in which there are some. -/
def leave (p : Program) (looks : Array (Option (Bool × Bool))) (f at_ d t : Nat) (args : List Nat) : M Unit := do
  let known := (looks[p.askAt f t]?).getD none
  if known.isNone && !(← get).strange.contains (p.fn f).role then modify fun s => { s with strange := (p.fn f).role :: s.strange, grew := true }
  let (only, later) := known.getD (false, false)
  if !only then for r in args do escape (p.fn f).role (← look (← reg f r))
  else if later then for r in args do
    let s ← get
    escape (p.fn f).role ((← look (← reg f r)).filter fun o => o != 0 && calls_ p s s.fuel_ [o] [])
  add (← reg f d) [0]
  hurt p f at_ [0]
  let k := f * 1048576 + at_
  modify fun s => match s.calls[k]? with
    | some (_, true) => s
    | some (l, false) => { s with calls := s.calls.insert k (l, true), grew := true }
    | none => { s with calls := s.calls.insert k ([], true), grew := true }

def whole : List Nat := "()".toUTF8.toList.map UInt8.toNat
def callKey (p : Program) (text : String) : Option Key := (p.texts.findIdx? (· == text.toUTF8.toList)).map (· + 2)

/-- Calls whatever these are. -/
def begin_ (p : Program) (looks : Array (Option (Bool × Bool))) (own self : Option Key) (f at_ d t : Nat) (args : List Arg) : List Nat → Option (List Nat) → M Unit := fun l me => do
  for x in l do
    if x == 0 then leave p looks f at_ d t (args.map (·.1)) else
    match ((← get).objs[x]?).bind (·.is) with
    | some g => enter p f at_ d g me args
    | none =>
      let mut any := false
      -- A class is called, or something whose class says what that means.
      if let some k := own then
        for y in (← load p [x] k).1 do if let some g := ((← get).objs[y]?).bind (·.is) then any := true; enter p f at_ d g none args
      if let some k := self then if !any then
        for y in (← load p [x] k).2 do if let some g := ((← get).objs[y]?).bind (·.is) then any := true; enter p f at_ d g (some [x]) args
      -- Where it is sure that only functions are called, this is none, and so it is not called.
      if !any && !(p.fn f).typed && !(p.fn f).strict && (← get).sure then escape (p.fn f).role [x]; leave p looks f at_ d t (args.map (·.1))

/-- Is everything known that this can do? Then it is not what something else is asked of. -/
def knows (p : Program) (x : Nat) : M Bool := do
  let k := (← get).sure_
  return k != 0 && !(← load p [x] k).2.isEmpty

def step (p : Program) (looks : Array (Option (Bool × Bool))) (theres mines plains : Array Bool) (own self : Option Key) (f i : Nat) (ins : Ins) : M Unit := do
  match ins with
  | .move d a => add (← reg f d) (← look (← reg f a))
  | .make d _ | .func d _ _ =>
    if let some o := (← get).maker[f * 1048576 + i]? then
      add (← reg f d) [o]
      if let .func _ _ holds := ins then
        let mut j := 0
        for a in holds do add (← field p o (Flow.holdKey p j)) (← look (← reg f a)); j := j + 1
  | .held d j => for o in ((← get).sites[f]?).getD [] do add (← reg f d) (← look (← field p o (Flow.holdKey p j)))
  | .get d o t => let (a, b) ← load p (← look (← reg f o)) (Flow.key p t); add (← reg f d) (both_ a b)
  | .take d o _ t => let (a, b) ← load p (← look (← reg f o)) (Flow.keyOf p t); add (← reg f d) (both_ a b)
  | .put o t a => store (← look (← reg f o)) (Flow.key p t) (← look (← reg f a))
  | .fill o _ a => store (← look (← reg f o)) anyKey (← look (← reg f a))
  | .read d g => add (← reg f d) (← look ((← get).varAt + g))
  | .write g a => add ((← get).varAt + g) (← look (← reg f a))
  | .call d g args => enter p f i d g none args
  | .apply d a args => begin_ p looks own self f i d p.texts.size args (← look (← reg f a)) none
  | .send d o t args =>
    for x in ← look (← reg f o) do
      if x == 0 then
        if !((p.fn f).typed && (mines[p.askAt f t]?).getD false) then leave p looks f i d t (args.map (·.1))
        -- It can be something of ours that got there.
        let mine := (← load p [0] (Flow.key p t)).1
        let s ← get
        begin_ p looks own self f i d t args (mine.filter fun y => (((s.objs[y]?).bind (·.is)).isSome)) (some [0])
      else
      let (a, b) ← load p [x] (Flow.key p t)
      -- In a library it is only asked whether it can do that, unless somebody outside knows more about it. What everything can do, it does without anybody else.
      if a.isEmpty && b.isEmpty && (← get).sure && !((p.fn f).typed && ((p.fn f).quiet || (mines[p.askAt f t]?).getD false || (plains[p.askAt f t]?).getD false || (← knows p x)) && !(← get).isOut x) then escape (p.fn f).role [x]; leave p looks f i d t (args.map (·.1))
      -- What an object has itself gets the object only if it says that it wants it.
      let (wants, others) := (← get) |> fun s => a.partition fun y => match ((s.objs[y]?).bind (·.is)) with | some g => (p.fn g).this | none => false
      begin_ p looks own self f i d t args others none
      begin_ p looks own self f i d t args wants (some [x])
      begin_ p looks own self f i d t args b (some [x])
  | .ask d t args =>
    if (theres[p.askAt f t]?).getD false then
      if let some (o, _) := args.head? then if !(← look (← reg f o)).contains 0 then return
    leave p looks f i d t (args.map (·.1))
  | .ret a => add ((← get).retAt + f) (← look (← reg f a))
  | .fail a =>
    let v ← look (← reg f a)
    if !(p.fn f).typed then escape (p.fn f).role v
    hurt p f i v
  | .sift d a k =>
    let s ← get
    let class_ := if k ≥ 4 then s.at_ (s.varAt + k - 4) else []
    let of_ := fun o => (s.of o).any fun (j, at_) => j == upKey && (s.at_ at_).any class_.contains
    add (← reg f d) ((s.at_ ((s.base[f]?).getD 0 + a)).filter fun o => if k ≥ 4 then o == 0 || !of_ o else if k ≥ 2 then (o == 0) == (k == 2) else o == 0 || (((s.objs[o]?).bind (·.is)).isSome) == (k == 1))
  | .tie d _ itself args =>
    let mut stays := itself
    for (a, name) in args do if name != 0 && !(← look (← reg f a)).isEmpty then stays := true
    if stays then if let some o := (← get).maker[f * 1048576 + i]? then add (← reg f d) [o]
  | .mix d _ args => for a in args do add (← reg f d) (← look (← reg f a))
  | .work _ t _ | .test _ t _ => if p.fragile t then hurt p f i [0]
  | .wait => hurt p f i [0]
  | .const .. | .branch .. | .jump .. => pure ()
where
  store (l : List Nat) (k : Key) (v : List Nat) : M Unit := do
    for x in l do
      if x == 0 then
        let at_ ← field p 0 k
        if !(← get).said.contains ((p.fn f).role, k) then escape (p.fn f).role v; add at_ v
        for (_, _, at_) in (← get).beyond p k (some (p.fn f).role) do add at_ v
      else add (← field p x k) v

def looksOf (p : Program) : Array (Option (Bool × Bool)) := p.table none fun a => some (a.looks, a.later)

def theresOf (p : Program) : Array Bool := p.table false (·.there)

def round (p : Program) (looks : Array (Option (Bool × Bool))) (theres mines plains : Array Bool) : M Unit := do
  let own := callKey p "()"
  let self := callKey p "(self)"
  modify fun s => { s with grew := false }
  -- What the library always has comes first, because by its class it is known what a list is.
  let (first, rest) := (List.range p.fns.size).partition fun f => (p.fn f).start && (p.fn f).quiet
  for f in first ++ rest do
    let fn := p.fn f
    if ((← get).open_[f]?).getD true then
      for r in [0:fn.params] do add (← reg f r) [0]
      escape fn.role (← look ((← get).retAt + f))
      escape fn.role (← look ((← get).retAt + p.fns.size + f))
    -- Where the language does not say what can be done with what, anything can fail.
    if !fn.typed then for (_, _, _, r) in fn.tries do add (← reg f r) [0]
    for i in [0:fn.code.size] do step p looks theres mines plains own self f i ((fn.code[i]?).getD .wait)
  -- What is outside can be looked into, apart from what a function holds on to: that is only there for the function itself.
  let s ← get
  for o in [1:s.objs.size] do
    if s.isOut o then
      for (k, at_) in (s.fields[o]?).getD [] do if !closed p k && k < p.texts.size + 2 then for r in (s.out[o]?).getD [] do escape r (← look at_)
      if let some g := (s.objs[o]?).bind (·.is) then
        if !(p.fn g).quiet && !((← get).open_[g]?).getD true then modify fun s => { s with open_ := s.open_.set! g true, grew := true }

def rounds (p : Program) (looks : Array (Option (Bool × Bool))) (theres mines plains : Array Bool) : Nat → Flow → Option Flow
  | 0, _ => none
  | n + 1, s => let s := (round p looks theres mines plains |>.run s).2; if s.grew then rounds p looks theres mines plains n s else if s.sure then some s else rounds p looks theres mines plains n { s with sure := true }

/-- Goes round until nothing new is found. `none` only if the program is too large. -/
def flow (p : Program) : Option Flow := rounds p (looksOf p) (theresOf p) (p.table false (·.mine)) (p.table false (·.plain)) 10000 (start p)

def Flow.at' (s : Flow) (n : Nat) : List Nat := (s.has[n]?).getD []
def Flow.reg (s : Flow) (f r : Nat) : List Nat := s.at' ((s.base[f]?).getD 0 + r)
def Flow.called (s : Flow) (f i : Nat) : List Nat × Bool := (s.calls[f * 1048576 + i]?).getD ([], false)
end Midair.Flow
