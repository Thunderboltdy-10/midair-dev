import Midair.Slice
import Midair.Webs
/-!
# From a program to its map

The names, the cells, who begins what, and the digests. What comes out is what `Map.make` takes.
-/
namespace Midair.Describe
open Flow Slice Form

/-- What an object is called: what it is, who makes it, and where it goes first. A number only where that is not enough. -/
def siteNames (p : Program) (s : Flow) : Array Name := Id.run do
  let mut out : Array Name := #[]
  let mut seen : List Name := []
  for o in [0:s.objs.size] do
    if o == 0 then out := out.push (str "outside"); continue
    let x := (s.objs[o]?).getD default
    if let some g := x.is then
      let n := p.text (p.fn g).name
      let k := seen.countP (· == n)
      seen := n :: seen
      out := out.push (if k == 0 then n else n ++ [35] ++ digits k)
      continue
    let fn := p.fn x.fn
    let only := fun r => s.reg x.fn r == [o]
    let goes := ((List.range fn.code.size).drop x.at_).findSome? fun i => match (fn.code[i]?).getD .wait with
      | .put _ t a => if only a then some (p.text t) else none
      | .write g a => if only a then some (p.text ((p.vars[g]?).getD default).1) else none
      | _ => none
    let n := p.text fn.name ++ [47] ++ p.text x.text ++ (match goes with | some t => 62 :: t | none => [])
    let k := seen.countP (· == n)
    seen := n :: seen
    out := out.push (if k == 0 then n else n ++ [35] ++ digits k)
  return out

def keyName (p : Program) (s : Flow) (o : Nat) (k : Key) : Name :=
  if k == anyKey then str "*" else if k == upKey then str "^" else if k < p.texts.size + 2 then p.text (k - 2) else
  let j := k - (p.texts.size + 2)
  let fn := p.fn (((s.objs[o]?).bind (·.is)).getD 0)
  123 :: (match fn.names[fn.params + j]? with | some t => p.text t | none => digits j) ++ [125]

structure Cell where
  place : Nat
  name : Name
  role : Nat
  form : Name
deriving Inhabited

structure Out where
  name : Name
  role : Nat
  kind : Kind
  digest : Name
  marks : Nat
  uses : List Nat := []
  first : Option Name := none
  writes : List (Nat × Nat) := []
  holds : List Nat := []
deriving Inhabited

/-- What a library of the language puts somewhere while the program starts, and nobody else does. It is the same in every version, and is no more kept than the code is.
What the functions in it do is part of whatever calls them. -/
def given_ (l : Look) : Array Bool := Id.run do
  let own := fun (f : Fn) => f.quiet && f.start
  let mut a := Array.replicate l.places false
  for f in [0:l.p.fns.size] do if own (l.p.fn f) then for e in ((l.effs[f]?).getD #[]) do for g in e.gives do if l.s.varAt ≤ g then a := a.set! g true
  for f in [0:l.p.fns.size] do if !own (l.p.fn f) then for e in ((l.effs[f]?).getD #[]) do for g in e.gives do a := a.set! g false
  return a

/-- The cells, and which objects can be found from something that is kept. -/
def cells (l : Look) (sites : Array Name) (given_ : Array Bool) : Array Cell × Array Bool := Id.run do
  let p := l.p
  let s := l.s
  -- Who looks at something while the program starts, and never again, has looked at it before anything else could happen.
  let mut again_ := Array.replicate p.fns.size false
  for x in [0:p.fns.size] do
    if (s.open_[x]?).getD true || (p.fn x).start && (l.stalls[x]?).getD true then for f in l.reachOf x do again_ := again_.set! f true
  let role := fun (r : Nat) (n : Name) => (p.roles[r]?).getD [] ++ [58] ++ n
  let mut out : Array Cell := #[]
  for g in [0:p.vars.size] do
    let (n, r, f) := (p.vars[g]?).getD default
    if (given_[s.varAt + g]?).getD false then continue
    out := out.push { place := s.varAt + g, name := role r (p.text n), role := r, form := p.text f }
  -- What can be found from a variable, or from a function that somebody outside holds on to.
  let held := (List.range s.objs.size).filter fun o => match ((s.objs[o]?).bind (·.is)) with | some g => (s.open_[g]?).getD false | none => false
  let (_, kept) := contents p s true true (fuel s) (held ++ union ((List.range p.vars.size).map fun g => s.at' (s.varAt + g))) (Array.replicate s.objs.size false) [] []
  let keeps := kept.foldl (fun a o => a.set! o true) (Array.replicate s.objs.size false)
  let mut looked := Array.replicate s.has.size false
  for f in [0:p.fns.size] do
    if !(again_[f]?).getD true then continue
    for i in [0:(p.fn f).code.size] do
      match ((p.fn f).code[i]?).getD .wait with
      | .get .. | .take .. | .send .. => for n in (l.eff f i).needs do if n < s.has.size then looked := looked.set! n true
      | _ => pure ()
  for o in [0:s.objs.size] do
    let known := s.isOut o
    let keep := (keeps[o]?).getD false
    if !known && !keep then continue
    for (k, at_) in (s.fields[o]?).getD [] do
      if !keep && !(looked[at_]?).getD false || (given_[at_]?).getD false then continue
      let r := (p.fn ((s.objs[o]?).getD default).fn).role
      out := out.push { place := at_, name := role r ((sites[o]?).getD [] ++ [46] ++ keyName p s o k), role := r, form := [] }
  -- What lies outside is kept as well, if the program looks at it again.
  let mut again : List Nat := []
  for f in [0:p.fns.size] do
    for i in [0:(p.fn f).code.size] do
      let e := l.eff f i
      again := e.keeps ++ again
      if !(again_[f]?).getD true then continue
      if e.out then again := e.needs.filter (fun n => s.has.size ≤ n && n < s.has.size + p.texts.size + 1) ++ again
  for t in sorted again do
    let r := (l.topics.findIdx? (·.contains (t - s.has.size))).getD 0
    out := out.push { place := t, name := role r (str "outside " ++ (if t == l.any then str "anything" else p.text (t - s.has.size))), role := r, form := [] }
  return (out, keeps.mapIdx fun o k => k || s.isOut o)

/-- Functions that somebody calls of whom only we have written down what they do. -/
def entered (l : Look) : List Nat := Id.run do
  let p := l.p
  let own := fun f => ((l.effs[f]?).getD #[]).toList.flatMap (·.own)
  let inner := l.reach (fun e => e.own.filter fun g => (p.fn g).quiet || (p.fn g).foreign) (l.effs.foldl (fun n a => n + a.foldl (fun n e => n + e.own.length) 1) 2 + p.fns.size) ((List.range p.fns.size).filter fun f => (p.fn f).foreign) (Array.replicate p.fns.size false) []
  return (sorted (inner.flatMap own)).filter fun g => !((p.fn g).quiet || (p.fn g).foreign)

def whole (l : Look) (names : Named) (f : Nat) : Name :=
  l.print names { need := Array.replicate l.places true, on := Array.replicate l.total true, acts := #[], more := false } f

structure Answer where
  parts : Array Out
  texts : Array Name
  /-- For people who look at it: who, what, and the steps. -/
  shown : List (Name × Name × Name)
  /-- Functions that are called from outside, by something of which it is written down what it does. -/
  entered : List Name

/-- Who is ever begun or called. -/
def reached (l : Look) : Array Bool := Id.run do
  let n := l.p.fns.size
  let mut r := Array.replicate n false
  for x in [0:n] do
    if (l.p.fn x).start || (l.s.open_[x]?).getD true then for f in l.reachOf x do r := r.set! f true
  return r
/-- Where nothing is, it has to be known why: it is what a plain value is, or what is in something where nobody has put anything. Everything else is something that could not be followed. This gives the
  steps of each function that do something with such a thing. It is for languages that say what can be done with what, because in others, this is asked of every step. -/
def gaps (l : Look) (reached : Array Bool) : Array (List Nat) := Id.run do
  let p := l.p
  let s := l.s
  let n := p.fns.size
  let empty := fun x => (s.at' x).isEmpty
  let mut ok := Array.replicate s.has.size false
  -- What nobody ever writes is nothing.
  let mut written := Array.replicate s.has.size false
  for f in [0:n] do
    let r := fun x => (s.base[f]?).getD 0 + x
    for i in (p.fn f).code do
      for d in i.gives do written := written.set! (r d) true
      match i with | .write g _ => written := written.set! (s.varAt + g) true | _ => pure ()
    for x in [0:(p.fn f).params] do written := written.set! (r x) true
    for (a, b, _, c) in (p.fn f).tries do
      if (List.range (b - a)).any fun k => match ((p.fn f).code[a + k]?) with | some (.fail _) => true | _ => false then written := written.set! (r c) true
  -- The same for what is in something, where nobody who is ever called puts anything.
  for f in [0:n] do
    if (reached[f]?).getD true then
      let fn := p.fn f
      let r := fun x => (s.base[f]?).getD 0 + x
      for i in [0:fn.code.size] do
        for x in match (fn.code[i]?).getD .wait with
          | .put o t _ => targets p s fn.role (s.at' (r o)) (Flow.key p t)
          | .fill o _ _ => targets p s fn.role (s.at' (r o)) anyKey
          | .func _ _ holds => let o := (s.maker[f * 1048576 + i]?).getD 0; (List.range holds.length).filterMap fun j => s.fieldAt[o * width p + Flow.holdKey p j]?
          | _ => [] do written := written.set! x true
  for x in [s.retAt + 2 * n:s.has.size] do if !(written[x]?).getD true then ok := ok.set! x true
  for x in [0:s.retAt] do if !(written[x]?).getD true then ok := ok.set! x true
  for f in [0:n] do if !(p.fn f).code.any (fun | .ret _ => true | _ => false) then ok := ok.set! (s.retAt + f) true
  -- What is behind something is looked through, and is not what was asked for.
  let mut up := Array.replicate s.has.size false
  for o in [0:s.objs.size] do for (k, x) in s.of o do if k == upKey then up := up.set! x true
  for _ in [0:200] do
    let mut more := false
    for f in [0:n] do
      if !(reached[f]?).getD true then continue
      let fn := p.fn f
      let r := fun x => (s.base[f]?).getD 0 + x
      for i in [0:fn.code.size] do
        let yes := fun x => (ok[x]?).getD false
        let into := fun (l : List Arg) (self : Option Nat) => (s.called f i).1.flatMap fun g =>
          let gn := p.fn g
          let base := (s.base[g]?).getD 0
          let first := if gn.this || self.isSome then 1 else 0
          (match self with | some o => if gn.params > 0 && yes (r o) then [base] else [] | none => []) ++
          let (count, given) := l.foldl (fun (j, out) (a, name) => if name == 0 then (j + 1, if j < gn.params && yes (r a) then (base + j) :: out else out) else
            (j, match gn.names.findIdx? (· + 1 == name) with | some k => if yes (r a) then (base + k) :: out else out | none => out)) (first, [])
          -- What is not given is nothing.
          ((List.range gn.params).drop count).map (base + ·) ++ given
        let back := fun (o : Option Nat) => let (gos, out) := s.called f i; out || gos.any (fun g => yes (s.retAt + g)) || gos.isEmpty && (match o with | some o => !empty (r o) || yes (r o) | none => true)
        let within := fun (o : Nat) (k : Key) => if empty (r o) then yes (r o) else let ps := (places p s (s.at' (r o)) k).filter fun x => !(up[x]?).getD false; ps.isEmpty || ps.any yes
        let now := match (fn.code[i]?).getD .wait with
          | .const d _ | .work d _ _ | .test d _ _ | .mix d _ _ | .sift d _ _ | .ask d _ _ | .tie d _ _ _ => [r d]
          | .move d a => if yes (r a) then [r d] else []
          | .get d o t => if within o (Flow.key p t) then [r d] else []
          | .take d o _ t => if within o (Flow.keyOf p t) then [r d] else []
          | .read d g => if yes (s.varAt + g) then [r d] else []
          | .write g a => if yes (r a) then [s.varAt + g] else []
          | .put o t a => if yes (r a) then targets p s fn.role (s.at' (r o)) (Flow.key p t) else []
          | .fill o _ a => if yes (r a) then targets p s fn.role (s.at' (r o)) anyKey else []
          | .func _ _ holds => let o := (s.maker[f * 1048576 + i]?).getD 0
            (List.zip (List.range holds.length) holds).filterMap fun (j, a) => if yes (r a) then s.fieldAt[o * width p + Flow.holdKey p j]? else none
          | .held d j => if ((s.sites[f]?).getD []).any fun o => match s.fieldAt[o * width p + Flow.holdKey p j]? with | some x => yes x | none => true then [r d] else []
          | .ret a => if yes (r a) then [s.retAt + f] else []
          | .call d _ l => into l none ++ if back none then [r d] else []
          | .apply d a l => into l none ++ into l (some a) ++ if back (some a) then [r d] else []
          | .send d o _ l => into l none ++ into l (some o) ++ if back (some o) then [r d] else []
          | _ => []
        for x in now do if !(ok[x]?).getD true then ok := ok.set! x true; more := true
    if !more then break
  return Array.ofFn (n := n) fun f =>
    if !(p.fn f).typed || !(reached[f.val]?).getD true then [] else
    let gone := fun x => let y := (s.base[f.val]?).getD 0 + x; empty y && !(ok[y]?).getD false
    (List.range (p.fn f).code.size).filter fun i => match ((p.fn f).code[i]?).getD .wait with
      | .get _ o _ | .take _ o _ _ | .put o _ _ | .fill o _ _ | .send _ o _ _ => gone o
      | .apply _ a _ => gone a
      | .fail a => gone a
      | _ => false
/-- Who cannot be followed. -/
def lost (l : Look) : Array Bool :=
  let r := reached l
  let g := gaps l r
  Array.ofFn (n := l.p.fns.size) fun f => !((g[f.val]?).getD []).isEmpty || !(l.p.fn f).typed && (r[f.val]?).getD true && ((l.effs[f.val]?).getD #[]).any (·.lost)

def describe (given : Program) (show_ : Bool) : Option Answer := do
  let p := given.split
  let s ← flow p
  -- What cannot be followed can call everything that there is, at any time and with anything.
  let wild := (lost (prepare p s)).any id
  let p := if wild then { p with fns := p.fns.map fun f => if f.quiet || f.foreign || f.start then f else { f with root := true } } else p
  let s ← if wild then flow p else some s
  let l := prepare p s
  let sites := siteNames p s
  let role := fun (r : Nat) (n : Name) => (p.roles[r]?).getD [] ++ [58] ++ n
  let library := given_ l
  let (cs, kept) := cells l sites library
  let names : Named := { sites, kept, fns := p.fns.map fun f => role f.role (p.text f.name ++ str "()") }
  some <| Id.run do
    let mut texts : Array Name := #[]
    let mut ids : Std.HashMap (List Nat) Nat := {}
    let mut shown := []
    let n := p.fns.size
    -- The functions come first, then the cells.
    let mut parts : Array Out := #[]
    let mut whereCell : Array (List Nat) := Array.replicate l.places []
    for c in [0:cs.size] do whereCell := whereCell.modify ((cs[c]?).getD default).place (fun l => (n + c) :: l)
    -- Who gets there as well: how often, and with what, is not seen in any cell.
    let lost := lost l
    let some_ := lost.any id
    for f in [0:n] do
      let fn := p.fn f
      if fn.quiet && fn.start then
        parts := parts.push { name := role fn.role (p.text fn.name ++ str "()"), role := fn.role, kind := .start, digest := str "library", marks := 16 }
        continue
      let effs := ((l.effs[f]?).getD #[]).toList
      let touched := effs.flatMap fun e => (e.needs ++ e.gives).filter (· ≥ s.varAt)
      let made := fn.code.toList.filterMap fun | .func _ g _ => some g | _ => none
      let open_ := (s.open_[f]?).getD true
      let holds := ((s.sites[f]?).getD []).flatMap fun o => ((s.fields[o]?).getD []).filterMap fun (k, at_) => if k ≥ p.texts.size + 2 then some at_ else none
      parts := parts.push { name := role fn.role (p.text fn.name ++ str "()"), role := fn.role, kind := if fn.start then .start else .code, digest := Hash.short (whole l names f),
                            marks := (if open_ && !fn.start then 1 else 0) + (if fn.endless then 8 else 0) + (if (lost[f]?).getD false then 6 else if some_ && (l.reachOf f).any (fun g => (lost[g]?).getD false) then 4 else 0),
                            uses := sorted (effs.flatMap (·.gos) ++ made ++ (sorted touched).flatMap fun t => (whereCell[t]?).getD []),
                            holds := sorted (holds.flatMap fun t => (whereCell[t]?).getD []) }
    for c in cs do parts := parts.push { name := c.name, role := c.role, kind := .cell, digest := Hash.short c.form, marks := 0 }
    -- What each beginning does to each cell.
    let mut begun : Array (List (Nat × Result)) := Array.replicate cs.size []
    -- Where everything can begin at any time, each cell can become whatever all of them together make of it. That is asked once, and not for every one of them.
    let mut all_ := Array.replicate n false
    if wild then for x in [0:n] do if !(p.fn x).start && (s.open_[x]?).getD true then for f in l.reachOf x do all_ := all_.set! f true
    let every := (List.range n).filter fun f => (all_[f]?).getD false
    -- In a large program, not even each cell is asked about by itself: whatever changes anything changes all of them.
    let steps := every.foldl (fun n f => n + (p.fn f).code.size) 0
    let whole_ : Option Result := if wild && cs.size * steps > 1000000 then
      let r := reached l
      let fns := (List.range n).filter fun f => (r[f]?).getD false
      let r := l.slice names fns (cs.toList.map (·.place)) (fns.flatMap fun f => ((List.range (p.fn f).code.size).filter fun i => let e := l.eff f i; e.out && !e.shown || e.lost && !(p.fn f).typed).map ((l.from_[f]?).getD 0 + ·))
      some { r with text := Hash.short r.text, open_ := true } else none
    -- Those who can get to the same functions change the same things in the same way, apart from where they begin. That too is asked once for all of them, and what it is asked with is in the order of the
    -- one whose name comes first.
    let mut sets : Std.HashMap (List Nat) (Nat × List Nat) := {}
    for x in [0:n] do
      if wild || (p.fn x).start || !(s.open_[x]?).getD true then continue
      let fns := l.reachOf x
      let key := sorted fns
      match sets[key]? with
      | some (y, _) => if Name.lt ((names.fns[x]?).getD []) ((names.fns[y]?).getD []) then sets := sets.insert key (x, fns)
      | none => sets := sets.insert key (x, fns)
    -- What a function holds on to is written down with it.
    let holds_ := ((List.range s.objs.size).flatMap fun o => (s.of o).filterMap fun (k, x) => if k ≥ p.texts.size + 2 then some x else none).foldl (fun a x => a.set! x true) (Array.replicate l.places false)
    let mut once : Std.HashMap (Nat × Nat) Result := {}
    for x in [0:n] do
      let fn := p.fn x
      if !(fn.start || (s.open_[x]?).getD true) then continue
      let fns := l.reachOf x
      let (first_, order) := if fn.start then (x, fns) else if wild then (n, every) else (sets[sorted fns]?).getD (x, fns)
      let itself := if fn.start then l.reachOf x (·.own) else []
      let mut fills := Array.replicate l.places false
      let mut asks := []
      let mut last : List (Nat × State × Result) := []
      for f in fns do
        for i in [0:(p.fn f).code.size] do
          let e := l.eff f i
          for g in e.gives do fills := fills.set! g true
          -- What cannot be followed in a beginning is done once, and it can have done anything.
          if (e.out && !e.shown || e.lost && !(p.fn f).typed) && itself.contains f then asks := ((l.from_[f]?).getD 0 + i) :: asks
      for c in [0:cs.size] do
        let cell := (cs[c]?).getD default
        if !(fills[cell.place]?).getD false then continue
        let r ← match if whole_.isSome then whole_ else if fn.start then none else once[(first_, c)]? with
          | some r => do
            if show_ && !r.text.isEmpty then shown := (role fn.role (p.text fn.name ++ str "()"), cell.name, r.from_ x) :: shown
            pure r
          | none => do
            let l := { l with lives := true }
            let s := l.closure order [cell.place] []
            -- Things that belong together have the same said about them, and it is written down once.
            match if (holds_[cell.place]?).getD true then none else last.find? fun (d, t, _) => s.like t cell.place d with
            | some (_, _, r) =>
              if show_ && !r.text.isEmpty then shown := (role fn.role (p.text fn.name ++ str "()"), cell.name, r.from_ x) :: shown
              if !fn.start then once := once.insert (first_, c) r
              pure r
            | none => do
            let r := l.said names order s
            if show_ && !r.text.isEmpty then shown := (role fn.role (p.text fn.name ++ str "()"), cell.name, r.text) :: shown
            let r := if r.text.isEmpty then r else { r with text := Hash.short r.text }
            if !r.text.isEmpty && !(holds_[cell.place]?).getD true then last := (cell.place, s, r) :: last.take 3
            if !fn.start then once := once.insert (first_, c) r
            pure r
        if r.text.isEmpty then continue
        let r := if fn.start then r else { r with text := r.from_ x }
        begun := begun.modify c ((x, r) :: ·)
      if fn.start && !fn.quiet then
        let r := whole_.getD (l.slice names fns [] asks)
        if show_ then shown := (role fn.role (p.text fn.name ++ str "()"), str "what it does outside", r.text) :: shown
        parts := parts.modify x fun o => { o with digest := Hash.short r.text, marks := o.marks + (if r.text.isEmpty then 16 else 0) }
    -- A value that only the start gives, and always the same one, belongs to the cell.
    let mut settled := library
    for t in [s.varAt:l.places] do
      if ((whereCell[t]?).getD []).isEmpty && !(library[t]?).getD false then settled := settled.set! t false
    for _ in [0:cs.size + 1] do
      let mut more := false
      for c in [0:cs.size] do
        let cell := (cs[c]?).getD default
        if (settled[cell.place]?).getD true || cell.place ≥ s.has.size then continue
        match (begun[c]?).getD [] with
        | [(x, r)] => if (p.fn x).start && !r.open_ && r.needs.all (fun t => t == cell.place || (settled[t]?).getD false) then settled := settled.set! cell.place true; more := true
        | _ => pure ()
      if !more then break
    for c in [0:cs.size] do
      let cell := (cs[c]?).getD default
      let mut first : Option Name := some (str "nothing")
      let mut writes := []
      for (x, r) in (begun[c]?).getD [] do
        let pure_ := (p.fn x).start && !r.open_ && r.needs.all (fun t => t == cell.place || (settled[t]?).getD false)
        if pure_ && first == some (str "nothing") then first := some (Hash.short r.text) else
          let key := r.text.map UInt8.toNat
          let id ← match ids[key]? with
            | some i => pure i
            | none => do let i := texts.size; texts := texts.push (Hash.short r.text); ids := ids.insert key i; pure i
          writes := (x, id) :: writes
          if (p.fn x).start then first := none
      parts := parts.modify (n + c) fun o => { o with first, writes }
    if show_ then
      let holes := gaps l (reached l)
      for f in [0:n] do
        for i in [0:(p.fn f).code.size] do
          let e := l.eff f i
          let hole := ((holes[f]?).getD []).contains i
          if hole || !(p.fn f).quiet && (e.lost && !(p.fn f).typed || e.strange) then
            let all : State := { need := Array.replicate l.places true, on := #[], acts := #[], more := false }
            shown := ((names.fns[f]?).getD [], str (if hole || e.lost then "cannot be followed" else "nothing is known of"), digits i ++ [32] ++ (l.write names all f i []).1 ++ [10]) :: shown
    return { parts, texts, shown := shown.reverse, entered := (entered l).map fun f => (names.fns[f]?).getD [] }

/-- What a build tool gives to `Map.make`. -/
def Answer.val (p : Program) (a : Answer) : Val :=
  .list [.num 2, .text p.app, .text p.build, .list (p.roles.map .text), .list (a.texts.toList.map .text), .list (a.parts.toList.map fun o =>
    .list [.text o.name, .num o.role, .num o.kind.num, .text o.digest, .num o.marks, .list (o.uses.map .num), .list (o.first.toList.map .text),
           .list (o.writes.flatMap fun (a, b) => [.num a, .num b]), .list (o.holds.map .num)])]
end Midair.Describe
