import Midair.Map
/-!
# One process of an application, while an update happens

Every process counts the work that it began or was given. Work has a **home**: the process in which something from outside began it. Work that
is handed to another process, and everything that comes of it there, is a child of the work that handed it on, and nothing ends before its
children have. So when a home sees that one of its own pieces of work is gone, nothing of it is left anywhere, in no process and in no message.

Processes come and go. Each update is for a fixed set of them (`peers`), and every process hears of that set before anything else. Work that
came from a process that is not in it may have no home any more, so it counts as being at home where it is now (`loose`). What still arrives
from there later is treated as if it came from outside. Something that a lost process had sent may still be on its way, and would come from
the old version. So before an update gets anywhere, everybody makes sure that nothing more can come from those that were lost (`mourns`).

What may not begin during an update are the places in `waits`. All the rest goes on as always.
-/
namespace Midair

/-- A piece of work in one process. -/
structure Job where
  id : Nat
  /-- Where it came in at. -/
  name : Name
  /-- The process and the number of the work that it belongs to. At home, that is itself. -/
  home : Nat × Nat
  /-- How many times it was handed on since it came in. -/
  depth : Nat
  /-- Who handed it on, and is told when it is over. -/
  parent : Option (Nat × Nat)
  /-- Nobody can be relied on to wait for it. -/
  loose : Bool
  /-- What is under way or waiting here. -/
  here : Nat
  /-- To whom it was handed on, once for each time that is not over yet. -/
  out : List Nat
deriving Repr, DecidableEq, Inhabited

/-- What goes along with everything that one process sends another. -/
structure Ticket where
  parent : Nat × Nat
  name : Name
  home : Nat × Nat
  depth : Nat
deriving Repr, DecidableEq, Inhabited

inductive Gate where
  /-- No update is going on. -/
  | idle
  /-- One is being made ready. Everything begins as always. -/
  | staged
  /-- What waits does not begin any more. Some that began before is still going on. -/
  | closing
  /-- Nothing that waits is going on. It can still give up by itself. -/
  | drained
  /-- It has promised to follow the decision, whatever that will be. -/
  | promised
  /-- The new version is in place, and what waits has not been let in yet. -/
  | switched
deriving Repr, DecidableEq, Inhabited

def Gate.closed : Gate → Bool | .idle | .staged => false | _ => true

/-- What the coordinator says. -/
inductive Order where | stage | close | arm | switch | release | retire | abort
deriving Repr, DecidableEq, Inhabited

/-- What a process says to the coordinator. -/
inductive Report where | staged | drained | armed | switched | released | retired | refused (why : Nat)
deriving Repr, DecidableEq, Inhabited

/-- What the host is asked to do. It answers with `did`. -/
inductive Deed where
  /-- Load and check all that is new, out of sight. Nothing of it may have an effect. -/
  | stage
  /-- Make what the switch needs from what is there now. Nothing that waits is going on anywhere. -/
  | convert
  /-- Put the new version in place. -/
  | switch
  /-- Let go of what the old version needed. -/
  | retire
  /-- Let go of what was made ready. -/
  | drop
deriving Repr, DecidableEq, Inhabited

structure Member where
  me : Nat
  /-- The version that runs here. -/
  version : Name := []
  /-- The version that the update is to. -/
  target : Name := []
  gate : Gate := .idle
  /-- The last update it took part in. -/
  attempt : Nat := 0
  waits : List Name := []
  /-- The processes that this update is for. -/
  peers : List Nat := []
  /-- Processes that are gone, but something from them might still arrive. -/
  mourns : List Nat := []
  /-- The new version has been made ready here. -/
  ready : Bool := false
  /-- The host was asked to put it in place and has not answered yet. It is asked once. -/
  asked : Bool := false
  jobs : List Job := []
  next : Nat := 0
  /-- Whoever brings work here can wait for a while, so there is no need to give up when something comes in. -/
  patient : Bool := false
deriving Repr, Inhabited

inductive Act where
  | tell (attempt : Nat) (r : Report)
  | do (attempt : Nat) (d : Deed)
  /-- It may begin, and this is its number. -/
  | begun (job : Nat)
  /-- Not now. Ask again when it is let in. -/
  | wait
  /-- This goes along with what is sent. -/
  | ticket (t : Ticket)
  /-- Tell that process that what it handed on is over. -/
  | over (parent : Nat × Nat)
  /-- Everything that had to wait may begin. -/
  | open
  /-- The host has lost count. -/
  | unknown (job : Nat)
  /-- Say `gone` as soon as nothing more can arrive from that process. -/
  | mourn (who : Nat)
deriving Repr, DecidableEq, Inhabited

def Job.atHome (j : Job) : Bool := j.parent.isNone || j.loose
def Member.job? (m : Member) (id : Nat) : Option Job := m.jobs.find? (·.id == id)
/-- Work at its home that has to be over before the update. Work that nobody is waiting for elsewhere is at home. -/
def Member.busy (m : Member) : Bool := m.jobs.any fun j => j.atHome && m.waits.contains j.name

/-- Says so if the last of it has just ended. -/
def Member.settle (m : Member) : Member × List Act :=
  if m.gate = .closing ∧ m.busy = false then ({ m with gate := .drained }, [.tell m.attempt .drained]) else (m, [])

def Job.done (j : Job) : Bool := j.here == 0 && j.out.isEmpty
def Job.overs (j : Job) : List Act := match j.parent with | some p => [.over p] | none => []

/-- Changes a piece of work, and forgets it when it is over. -/
def Member.put (m : Member) (j : Job) : Member × List Act :=
  if j.done then
    let (m, acts) := { m with jobs := m.jobs.filter (·.id != j.id) }.settle
    (m, j.overs ++ acts)
  else ({ m with jobs := m.jobs.map fun k => if k.id == j.id then j else k }, [])

/-- From these processes, nobody can be relied on to wait for what they handed on. -/
def Member.loosen (m : Member) (who : Nat → Bool) : Member :=
  { m with jobs := m.jobs.map fun j => { j with loose := j.loose || (match j.parent with | some p => who p.1 | none => false) } }

/-- A process is not there any more. What it had been given is over, and what came from it is at home here. -/
def Member.gone (m : Member) (k : Nat) : Member × List Act :=
  let d := m.loosen (· == k)
  let jobs := d.jobs.map fun j => { j with out := j.out.filter (· != k) }
  let (d, acts) := { d with jobs := jobs.filter (!·.done) }.settle
  let last := d.mourns.contains k && d.mourns.all (· == k)
  ({ d with mourns := d.mourns.filter (· != k) }, (jobs.filter (·.done)).flatMap Job.overs ++ acts ++
    if last && d.ready && d.gate = .staged then [.tell d.attempt .staged] else [])

def Member.start (m : Member) (n : Name) (t : Option Ticket) (loose : Bool) : Member × Nat :=
  let j : Job := match t with
    | none => { id := m.next, name := n, home := (m.me, m.next), depth := 0, parent := none, loose := false, here := 1, out := [] }
    | some t => { id := m.next, name := n, home := t.home, depth := t.depth + 1, parent := some t.parent, loose, here := 1, out := [] }
  ({ m with jobs := j :: m.jobs, next := m.next + 1 }, m.next)

/-- Goes back to how it was before the update was offered. -/
def Member.reset (m : Member) : Member := { m with gate := .idle, waits := [], mourns := [], ready := false, asked := false }

/-- Something wants to begin, and nobody here or elsewhere would be kept from ending if it had to wait. Before it has promised anything, a process
that cannot make others wait gives the update up at once: the person using it comes first. -/
def Member.enter (m : Member) (n : Name) (t : Option Ticket) (loose : Bool) : Member × List Act :=
  if m.gate.closed && m.waits.contains n then
    if (m.gate = .closing ∨ m.gate = .drained) ∧ m.patient = false then
      let (d, id) := m.reset.start n t loose
      (d, [.tell m.attempt (.refused 1), .do m.attempt .drop, .open, .begun id])
    else (m, [.wait])
  else
    let (m, id) := m.start n t loose
    (m, [.begun id])

def Member.begin (m : Member) (n : Name) : Member × List Act := m.enter n none false

/-- Work that another process handed on. It always begins, because whoever waits for it could otherwise never end. Only what comes from a process that this update is not for is like something from outside. -/
def Member.take (m : Member) (t : Ticket) : Member × List Act :=
  if m.gate = .idle ∨ m.peers.contains t.parent.1 then
    let (m, id) := m.start t.name (some t) false
    (m, [.begun id])
  else m.enter t.name (some t) true

/-- One more thing under way in a piece of work. -/
def Member.more (m : Member) (id : Nat) : Member × List Act :=
  match m.job? id with
  | some j => if 0 < j.here then m.put { j with here := j.here + 1 } else (m, [.unknown id])
  | none => (m, [.unknown id])

def Member.less (m : Member) (id : Nat) : Member × List Act :=
  match m.job? id with
  | some j => if 0 < j.here then m.put { j with here := j.here - 1 } else (m, [.unknown id])
  | none => (m, [.unknown id])

/-- It hands something on to a process. This has to be said before it is sent. -/
def Member.hand (m : Member) (id to : Nat) : Member × List Act :=
  match m.job? id with
  | some j => if 0 < j.here then
      let (m, acts) := m.put { j with out := to :: j.out }
      (m, .ticket { parent := (m.me, id), name := j.name, home := j.home, depth := j.depth } :: acts)
    else (m, [.unknown id])
  | none => (m, [.unknown id])

/-- What that process had been given is over. If it is not known here, that process was thought to be gone. -/
def Member.over (m : Member) (id who : Nat) : Member × List Act :=
  match m.job? id with
  | some j => if who ∈ j.out then m.put { j with out := j.out.erase who } else (m, [])
  | none => (m, [])

/-- The coordinator says something. What belongs to another attempt, or comes at the wrong time, is not heard. -/
def Member.hear (m : Member) (a : Nat) (target : Name) (waits : List Name) (peers lost : List Nat) : Order → Member × List Act
  -- A new attempt means that the one before was given up, even if that has not been heard yet. What is switched hears of its release first.
  | .stage => if m.attempt < a ∧ m.gate ≠ .switched then
      ({ m with gate := .staged, attempt := a, target, waits, peers, mourns := lost, ready := false, asked := false },
        (if m.gate = .idle then [] else [.do m.attempt .drop, .open]) ++ .do a .stage :: lost.map .mourn) else (m, [])
  | .close => if m.gate = .staged ∧ m.attempt = a then { m with gate := .closing }.settle else (m, [])
  | .arm => if m.gate = .drained ∧ m.attempt = a then (m, [.do a .convert]) else (m, [])
  | .switch => if m.gate = .promised ∧ m.attempt = a ∧ m.asked = false then ({ m with asked := true }, [.do a .switch]) else (m, [])
  | .release => if m.gate = .switched ∧ m.attempt = a then (m.reset, [.open, .tell a .released]) else (m, [])
  | .retire => if m.gate = .idle ∧ m.attempt = a then (m, [.do a .retire]) else (m, [])
  | .abort => if m.gate ≠ .idle ∧ m.gate ≠ .switched ∧ m.attempt = a then (m.reset, [.do a .drop, .open]) else (m, [])

/-- The host has done something, or could not. -/
def Member.did (m : Member) (a : Nat) (d : Deed) (ok : Bool) : Member × List Act :=
  if m.attempt ≠ a then (m, []) else
  match d, m.gate with
  | .stage, .staged =>
    if ok then ({ m with ready := true }, if m.mourns = [] then [.tell a .staged] else [])
    else (m.reset, [.tell a (.refused 2), .do a .drop, .open])
  | .convert, .drained => if ok then ({ m with gate := .promised }, [.tell a .armed]) else (m.reset, [.tell a (.refused 2), .do a .drop, .open])
  -- There is no way back from here. Whoever runs the host is told, and may try again.
  | .switch, .promised =>
    if m.asked = false then (m, []) else
    if ok then ({ m with gate := .switched, version := m.target, asked := false }, [.tell a .switched]) else ({ m with asked := false }, [.tell a (.refused 3)])
  | .retire, .idle => if ok then (m, [.tell a .retired]) else (m, [])
  | _, _ => (m, [])

inductive Event where
  | begin (n : Name) | take (t : Ticket) | more (job : Nat) | less (job : Nat) | hand (job to : Nat) | over (job who : Nat)
  /-- This process is not there any more. Nothing that it sent arrives after that. -/
  | gone (who : Nat)
  | hear (attempt : Nat) (target : Name) (waits : List Name) (peers lost : List Nat) (o : Order)
  | did (attempt : Nat) (d : Deed) (ok : Bool)
  /-- From now on, whoever brings work here can wait, or cannot. -/
  | can (b : Bool)
deriving Repr, DecidableEq, Inhabited

/-- All that can happen to a process. -/
def Member.step (m : Member) : Event → Member × List Act
  | .begin n => m.begin n | .take t => m.take t | .more j => m.more j | .less j => m.less j | .hand j k => m.hand j k | .over j k => m.over j k
  | .gone k => m.gone k
  | .hear a t w p l o => m.hear a t w p l o
  | .did a d ok => m.did a d ok
  | .can b => ({ m with patient := b }, [])

end Midair
