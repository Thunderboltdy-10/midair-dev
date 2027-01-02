import Midair.Planner
import Midair.Coord
import Midair.Release
import Midair.Describe
/-!
# The one door

Everything that any host in any language asks of midair goes through `call`: a number that says what is asked, some bytes in, some bytes out.
The bytes are those of `Data.lean`. This function is what is compiled and shipped.
-/
namespace Midair

structure Core where
  member : Option Member := none
  coord : Option Coord := none
deriving Inhabited

def Order.num : Order → Nat | .stage => 0 | .close => 1 | .arm => 2 | .switch => 3 | .release => 4 | .retire => 5 | .abort => 6
def Order.of? : Nat → Option Order | 0 => some .stage | 1 => some .close | 2 => some .arm | 3 => some .switch | 4 => some .release | 5 => some .retire | 6 => some .abort | _ => none
def Deed.num : Deed → Nat | .stage => 0 | .convert => 1 | .switch => 2 | .retire => 3 | .drop => 4
def Deed.of? : Nat → Option Deed | 0 => some .stage | 1 => some .convert | 2 => some .switch | 3 => some .retire | 4 => some .drop | _ => none
def Report.val : Report → Val
  | .staged => .num 0 | .drained => .num 1 | .armed => .num 2 | .switched => .num 3 | .released => .num 4 | .retired => .num 5 | .refused w => .list [.num w]
def Report.of? : Val → Option Report
  | .num 0 => some .staged | .num 1 => some .drained | .num 2 => some .armed | .num 3 => some .switched | .num 4 => some .released | .num 5 => some .retired
  | .list [.num w] => some (.refused w) | _ => none
def Phase.num : Phase → Nat
  | .idle => 0 | .staging => 1 | .closing => 2 | .arming => 3 | .storing => 4 | .unsure => 5 | .switching => 6 | .releasing => 7 | .retiring => 8
def Phase.of? : Nat → Option Phase
  | 0 => some .idle | 1 => some .staging | 2 => some .closing | 3 => some .arming | 4 => some .storing | 5 => some .unsure | 6 => some .switching | 7 => some .releasing | 8 => some .retiring | _ => none
def Gate.num : Gate → Nat | .idle => 0 | .staged => 1 | .closing => 2 | .drained => 3 | .promised => 4 | .switched => 5

def both (a b : Nat) : Val := .list [.num a, .num b]
def Ticket.val (t : Ticket) : Val := .list [both t.parent.1 t.parent.2, .text t.name, both t.home.1 t.home.2, .num t.depth]
def Ticket.of? : Val → Option Ticket
  | .list [.list [.num a, .num b], .text n, .list [.num c, .num d], .num e] => some ⟨(a, b), n, (c, d), e⟩ | _ => none

def Event.of? : Val → Option Event
  | .list [.num 0, .text n] => some (.begin n)
  | .list [.num 1, t] => (Ticket.of? t).map .take
  | .list [.num 2, .num j] => some (.more j)
  | .list [.num 3, .num j] => some (.less j)
  | .list [.num 4, .num j, .num k] => some (.hand j k)
  | .list [.num 5, .num j, .num k] => some (.over j k)
  | .list [.num 6, .num a, .text t, w, p, l, .num o] => do some (.hear a t (← w.many Val.text?) (← p.many Val.nat?) (← l.many Val.nat?) (← Order.of? o))
  | .list [.num 7, .num a, .num d, .num ok] => do if ok < 2 then some (.did a (← Deed.of? d) (ok == 1)) else none
  | .list [.num 8, .num k] => some (.gone k)
  | .list [.num 9, .num b] => if b < 2 then some (.can (b == 1)) else none
  | _ => none

def Act.val : Act → Val
  | .tell a r => .list [.num 0, .num a, r.val]
  | .do a d => .list [.num 1, .num a, .num d.num]
  | .begun j => .list [.num 2, .num j]
  | .wait => .list [.num 3]
  | .ticket t => .list [.num 4, t.val]
  | .over p => .list [.num 5, .num p.1, .num p.2]
  | .open => .list [.num 6]
  | .unknown j => .list [.num 7, .num j]
  | .mourn k => .list [.num 8, .num k]

def Happening.of? : Val → Option Happening
  | .list [.num 0, .text v, w] => (w.many Val.text?).map (.offer v)
  | .list [.num 1, .num m, .num a, r] => (Report.of? r).map (.report m a)
  | .list [.num 2, .num m] => some (.join m)
  | .list [.num 3, .num m] => some (.leave m)
  | .list [.num 7] => some .again
  | .list [.num 4, .num a, .num p] => (Phase.of? p).map (.late a)
  | .list [.num 5, .num a, .num s] => match s with | 0 => some (.stored a (some false)) | 1 => some (.stored a (some true)) | 2 => some (.stored a none) | _ => none
  | .list [.num 6, .num a, .text v] => some (.found a v)
  | _ => none

def Result.val : Result → Val
  | .deferred w who => .list (.num 0 :: .num w :: who.toList.map .num)
  | .active => .list [.num 1]
  | .complete => .list [.num 2]
  | .stuck m => .list [.num 3, .num m]

def Command.val : Command → Val
  | .order m a t w p l o => .list [.num 0, .num m, .num a, .text t, .list (w.map .text), .list (p.map .num), .list (l.map .num), .num o.num]
  | .store a v => .list [.num 1, .num a, .text v]
  | .look a => .list [.num 2, .num a]
  | .admit m v => .list [.num 3, .num m, .text v]
  | .watch a p => .list [.num 4, .num a, .num p.num]
  | .result a r => .list [.num 5, .num a, r.val]

def Reasons.val (r : Reasons) : Val := .list (r.map fun (w, n) => .list [.num w.num, .text n])

def fault (s : String) : Val := .list [.num 255, .text s.toUTF8.toList]

/-- Two maps in the form that is signed. -/
def maps (a b : Val) : Option (Map × Map) := do some (← Map.read a, ← Map.read b)

def answer (c : Core) (op : Nat) (v : Val) : Core × Val :=
  match op, v with
  -- 0: from what a build tool found to the map that is signed.
  | 0, v => (c, match Map.make v with | .ok m => .list [.num 1, m] | .error e => .list [.num 0, .text e])
  -- 1: a plan for two maps, or why there is none.
  | 1, .list [a, b] => (c, match maps a b with
    | none => fault "map"
    | some (a, b) => let p := propose a b
      match p.reasons a b with | [] => .list [.num 1, p.val a b] | r => .list [.num 0, Reasons.val (dedup r)])
  -- 2: is this plan right for these two maps? The one who asks may not know who made it.
  | 2, .list [a, b, p] => (c, match maps a b with
    | none => fault "map"
    | some (a, b) => match Plan.read a b p with
      | none => .list [.num 0, Reasons.val [(.mismatch, b.app)]]
      | some q => match q.reasons a b with | [] => .list [.num 1] | r => .list [.num 0, Reasons.val (dedup r)])
  -- 3: this is a process with a number.
  | 3, .list [.num me, .num patient, .text version] => ({ c with member := some { me, version, patient := patient == 1 } }, .list [])
  -- 4: something happened in it.
  | 4, v => match c.member, Event.of? v with
    | some m, some e => let (m, acts) := m.step e; ({ c with member := some m }, .list (acts.map Act.val))
    | _, _ => (c, fault "event")
  -- 5: this is the one that decides, and this is the version on the disk.
  | 5, .text v => ({ c with coord := some { version := v } }, .list [])
  -- 6: something happened to it.
  | 6, v => match c.coord, Happening.of? v with
    | some k, some h => let (k, out) := k.on h; ({ c with coord := some k }, .list (out.map Command.val))
    | _, _ => (c, fault "happening")
  -- 7: how things stand, to show or to log. Names and numbers of parts only.
  | 7, _ => (c, .list [
      match c.member with | none => .list [] | some m => .list [.num m.gate.num, .num m.attempt, .num m.jobs.length, .num (if m.busy then 1 else 0),
        .list (m.jobs.filterMap fun j => if j.atHome && m.waits.contains j.name then some (.text j.name) else none), .text m.version],
      match c.coord with | none => .list [] | some k => .list [.num k.phase.num, .num k.attempt, .text k.version, .list (k.members.map .num), .list (k.waiting.map .num)]])
  -- 8: is this release for us?
  | 8, .list [.list [.text a, .text ch, .text pl, .num l, .text b, .num s], .list (.num 1 :: .text ra :: .text rch :: .num rs :: .text rb :: .num rl :: rp :: bases :: _)] =>
    (c, match rp.many Val.text?, bases.many Val.text? with
      | some rp, some bases => match ({ app := a, channel := ch, platform := pl, loader := l, build := b, sequence := s } : Place).judge { app := ra, channel := rch, sequence := rs, build := rb, loader := rl, platforms := rp, bases } with
        | .take => .list [.num 0] | .same => .list [.num 1] | .noWay => .list [.num 2] | .refuse w => .list [.num 3, .num w]
      | _, _ => fault "release")
  -- 9: what was decided last, and where the next decision goes.
  | 9, .list [.list [.num wa, .num ca, .text ba], .list [.num wb, .num cb, .text bb]] =>
    let a : Slot := ⟨wa == 1, ca, ba⟩
    let b : Slot := ⟨wb == 1, cb, bb⟩
    (c, .list [.num (nextPlace a b), match decided a b with | none => .list [] | some s => .list [.num s.count, .text s.build]])
  -- 10: the map of a program in the form that every language is brought into. 11: what it is made from, for people.
  | 10, v => (c, match Form.Program.read? v with
    | none => fault "program"
    | some p => match Describe.describe p false with | some a => .list [.num 1, a.val p, .list (a.entered.map .text)] | none => fault "too large")
  | 11, v => (c, match (Form.Program.read? v).bind (Describe.describe · true) with
    | none => fault "program"
    | some a => .list (a.shown.map fun (a, b, t) => .list [.text a, .text b, .text t]))
  | _, _ => (c, fault "question")

@[export midair_call]
def call (c : Core) (op : UInt32) (b : List UInt8) : Core × List UInt8 :=
  match Val.decode b with
  | none => (c, (fault "bytes").bytes)
  | some v => let (c, r) := answer c op.toNat v; (c, r.bytes)

@[export midair_new]
def new (_ : Unit) : Core := {}

end Midair
