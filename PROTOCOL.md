# The midair protocol, version 1

> This document describes the original in-place prototype. For the planned shared protocol, including application-wide activation, verification and recovery, see the [core design](docs/plan/protocol.md) and [implementation order](docs/plan/README.md). The new design has no assigned wire version yet.

Updating a running program has parts that are the same in every language and parts that are not. This file describes the shared parts, so that a new language only has to supply the rest.

Sections 1 to 5 describe what exists. Section 6 is the design for values that change their meaning; its last part lists what is built.

| Shared | Per language (an *adapter*) |
|---|---|
| Program map format | Reading a project into a program map |
| Planner: what changes, in what order, what together | Loading new code beside old code |
| Update index, hashes, signatures | Redirecting a call |
| Meaning of `none`, `overlap` and `quiet` | Converting a piece of data |
| Fleet switching | Knowing when old work has finished |

## 1. Program map

```jsonc
{
  "midair": 1, "language": "python", "version": "2.0.0",
  "modules": { "app": 1 },
  "units": {
    "app#greet": {
      "module": "app", "kind": "function", "hash": "…",
      "sig": { "params": [{ "type": "str", "optional": false }], "returns": "str" },
      "uses": ["app#RATE"],                 // other units it refers to
      "shapes": { "app#User": ["name"] }    // data fields it touches; "*" means the whole value
    }
  },
  "shapes": { "app#User": { "kind": "class", "module": "app", "fields": { "name": { "type": "str", "optional": false, "default": "''" } } } }
}
```

- `kind` is `function`, `method`, `constructor`, `closure` (created while running), `value` (a constant that is part of the code), `state` (live data), or `effect` (top-level code that runs once).
- Unit ids must stay the same from version to version. `hash` must change when behaviour can change, and should not when only comments or layout do.
- `fixed: "reason"` marks a unit that cannot be replaced live. `stuck: "reason"` marks a closure whose running copies cannot be moved to the new code.
- `solo` lists, per shape and field, the argument (or `this`) through which a function handles that value of one object by itself. `loose` lists the fields a unit uses in any other way: totals, sorting, handing them on.
- `makes` lists the shapes a unit creates, `vars` the outer variables it uses, and `endless` marks a loop that never ends.
- `contract` says what the program exchanges with others (6.3): `types` by name, each with the shape's `id`, `sends`, `gets` and where other shared types sit in its fields (`f`); `sent` and `got`, the fields of types without a name; `doubts`, the places the adapter could not follow; and `n`, the entry this release is at.
- `runtime` is the level of the runtime the adapter writes updates for. An update that needs another level than the running program has cannot be applied; the planner says so at release, and the program checks it again before anything else.
- Files that run as programs of their own (workers) are not part of the main program. An adapter plans them, but the running program does not load them: running workers finish with the code they have, new ones start with the new code.
- `renewed` lists files whose units carry a version in their id (`app/draw.ts@2.0.0#paint`), see 2.1.
- An adapter without types uses `"any"`, and must then report every unit that *might* touch a field.

### Types

A type is written as data, so that two ways to write the same type are equal and the planner can tell whether an old value still fits. `type` on a field or a state is for people; `is` holds the tree, and is left out if `type` already is one. `src/core/types.js` has the full list and the comparison, which every language shares:

`"string"` and other simple words, `{l}` one exact value, `{u}` one of these, `{n}` all of these, `{a}` list, `{t}` fixed list, `{r, g}` something with a name (`lib:Map` or a shape of the program), `{o, i}` fields, `{f, y}` a function, `{e, v}` members of an enum, `{p}` a type parameter, `{x}` anything else, as text. An adapter may use `{x}` wherever it is not sure: the planner then compares the text.

### More about shapes

- `kind` is `class`, `record` (a type that others fill in) or `made` (an object written down with functions inside). Data without a name is a `record` whose key ends in `{}`; it only has to be listed if the program can hold on to it.
- `by` says where the objects of a type come from: `c:<class>`, `o:<made shape>`, `r:<another type>`, `lit` (written down on the spot) or `?` (cannot be known). If classes alone make them, no question is needed about the type itself.
- `gives` lists fields that every place starts with the same constant. `one` marks an object that is made only once, when the program starts.
- `also` names members that are not fields, `base` those that come from a base type, `sets` those that can be assigned to.
- On `made` shapes, `fn` lists the functions by field, and `lack` on a field says why old objects cannot get it.

### More about a program

- `enums` maps members to values, and a fact whose place holds one names it in `enum`.
- `renames` lists fields that got another name: `sure` if unchanged code proves it, `maybe` if the author has to say.
- `keyed` lists what is looked up by the result of a function, so that the plan can warn when that function changes.
- On units: `shared` marks a constant that other code may hold on to, so it is changed in place. `fills` marks top-level code that only sets up objects of the program and can be run again. `once` marks an async closure that runs where it is written: it is waited for. `starts` lists what each field of an object starts with.

### Facts

`facts` says, for every place that stores a number, string or yes/no, how values get there and what is done with them. The planner uses it to notice values that keep their type but change their meaning.

```jsonc
"facts": {
  "app#Item.price": {
    "type": "n",                                     // "n" number, "s" string, "b" yes/no
    "at": { "shape": "app#Item", "field": "price" }, // where it lives, so it can be converted; null if it cannot be
    "writes": [{ "at": "app#add", "e": { "op": "*", "a": [{ "in": "add(0)" }, { "n": 100 }] } }],
    "reads":  [{ "at": "app#show", "e": { "op": "text", "a": [{ "s": "€" }, { "op": "/", "a": [{ "hole": 1 }, { "n": 100 }] }] } }]
  }
}
```

- Expressions: `{n}` number, `{s}` text, `{loc}` another stored value, `{in}` an unknown input, `{hole}` the value being read, `{op, a}` an operation. Unknown functions are `call:<name>`, plus a fingerprint of their code if it is part of the program.
- Optional on a place: `transient` (a local variable), `outside` (values also come from outside), `via` (async units that may be holding one). `again` (the value can be worked out from the other fields in `needs`, with the functions in `fns` and the constants in `values`, none of which change anything). On a write: `g` (fingerprint of the conditions around it), `open` (stands for callers that may not exist). On a read: `soft` (the value just leaves the program).
- An expression must depend only on code that affects the value. If tracing gets too large, look less far; never cut a list short, or unrelated edits will look like changes.

The planner looks for a conversion under which all new writes and reads match the old ones. If one exists and a changed reader confirms it, it is applied. If only reads changed, stored values are still right. Otherwise the author is asked.

## 2. Plan

The planner compares two maps and returns ordered steps.

1. **add**: new units. Nothing calls them yet, so they go in first.
2. **switch**: one step per linked group. Units are linked when seeing one new and one old could break: a changed signature and its callers, a changed data shape and everything that touches it, a changed constant and its readers, new state and its users.
3. **run**: new top-level code the author asked to run.
4. **retire**: units nothing refers to any more.

Every switch step says how to treat work that is already in progress:

| `wait` | Meaning | Used when |
|---|---|---|
| `none` | Switch at any safe point | Old and new versions are interchangeable |
| `overlap` | Work in progress keeps the old code for this group; new work gets the new code | Signatures changed, or data changed and can be converted both ways |
| `quiet` | Switch only when none of the group's old code is in progress, including the removed units listed in `gone` | Data changed and cannot be converted back, a value changed its meaning, or a variable was renamed |

A program that is never idle can be made so by holding new calls to the group for a moment. Work that has begun must still be able to make its own calls, or the two wait for each other, and a program must not end because its calls are held.

New modules go in first, complete and in the order in which they would load, before any switch: the starting value of one may need a function of another.

### 2.1 Files that are renewed

Some objects cannot be converted, because they hold something outside the program: programs of a graphics card, a device, a window. The author lists the files that make them under `renew`. Such a file counts as a **new** module that happens to have the same name.

- The new module is loaded next to the old one. Objects made by the old one keep the old code for as long as they exist.
- Whoever loads the file from then on gets the new one. The program makes new objects and drops the old ones when it hears of the update (`renewed` in the event).
- What a renewed file needs from other files must be the same for both. If something it relies on changed, that file has to be renewed as well, or the release is refused.
- The adapter cannot know what the old objects have put elsewhere (lists, registers, listeners). The program must take that back itself.

A plan with open `questions` or `blockers` is not live and must not be published as live.

## 3. Rules for every adapter

1. **All or nothing.** All of a step's changes become visible in the same instant, to every thread.
2. **Fail before, not during.** Anything that can fail or take time happens before the first switch. If an update fails, the program is exactly as it was.
3. **Identity survives.** References taken before the update (stored functions, class objects, handlers) reach the new code.
4. **Convert on use.** Existing data is converted when touched, or before it leaves the program whole, never by stopping to scan memory.
5. **Never starve.** An adapter must be able to complete a step in a program that is never idle, for example by holding new calls to the group for a bounded time.
6. **Never rely on speed.** Any thread, the one that updates included, can be paused at any point for any time. First make sure no old work can begin, then look whether any is running, then switch.
7. **Old work is counted.** Old code may only be dropped when no unfinished work can reach it.
8. **Old and new must be distinguishable.** A value whose meaning changed is converted exactly once. If the adapter cannot tell for every such value whether it was stored before or after the switch, it must refuse the release.
9. **Nothing is lost silently.** If a new variable takes the place of a removed one, the live value is carried over (`carry` in the plan) or the author says it may go.

## 4. Updates

`index.json` lists releases; it is written last.

```jsonc
{ "midair": 1, "app": "shop", "latest": "2.0.0",
  "releases": [{ "app": "shop", "from": "1.0.0", "to": "2.0.0", "live": true, "file": "updates/1.0.0--2.0.0.mjs", "hash": "sha256…",
                 "build": "builds/2.0.0.json.gz", "buildHash": "sha256…", "sig": "base64 Ed25519" }] }
```

`sig` signs the UTF-8 text of `JSON.stringify(["midair-1", app, from, to, live, file, hash, build ?? null, buildHash ?? null])`. A program applies a release only if `app` matches, `from` is its current version, the signature is valid and the file matches `hash`. Missing several releases means applying them in order.

## 5. Fleets

`POST /fleet/ready {id, fleet, app, version, to}` once an update is prepared, or with `error` if it cannot be. The answer is `{"verdict": "go" | "abort" | null}`; `null` means ask again. The server says `go` when every live member that is not yet on `to` is ready, and `abort` as soon as one fails. `POST /fleet/beat` keeps a member counted.

## 6. When a value changes its meaning

`price` goes from euros to cents. The name and the type stay the same, but it is now a different thing. Everything here follows from one rule:

> **A value is identified by its place and its meaning, never by its name alone.** A new meaning is a new value that happens to share the name.

The source code keeps saying `price`. Nothing is added to variables.

The guarantee is: **never less safe than a restart.** Whatever a restart would get right, a live update gets right too, or it does not go live.

### 6.1 History

Data that programs share, such as everything an app and its server send each other, belongs to a *contract*: one JSON file that all of them release against. A contract has one counter. A release that changes the meaning or the form of anything in it adds one entry and raises the counter.

```jsonc
{ "midair": 1, "contract": "shop", "n": 2,
  "programs": { "server": { "release": "2.0.0", "n": 2, "sends": ["Item"], "gets": ["Item"] },
                "app":    { "release": "1.4.0", "n": 1, "sends": ["Item"], "gets": ["Item"] } },
  "history": [ { "n": 2, "release": "server 2.0.0", "changes": {
    "Item": { "f": { "price": { "k": 100, "c": 0 } } } } } ] }       // old * k + c
```

- An entry holds, per type: `f` (a formula `k`, `c`, `round`; a table `map`; or functions `up`, `down`, per field), fields that are `gone`, `add`ed or `changed`, and functions `up` and `down` for the whole object. `unreadable` or `unwritable` says there is no way up or down.
- Types are matched by name, because that is all two separate programs have in common.
- One counter for all programs, because their own version numbers cannot be compared.
- A program that makes a change another one made before it **follows** the entry that is already there, and inherits its functions. A release that follows only part of an entry is refused. So is one that changes something new while it is behind.
- A way down counts only if going down and up again gives back the same value. Otherwise an old program that sends back what it received would damage it.

### 6.2 Inside one program

Old code gets the old value and new code gets the new one. A value that only exists with its old meaning is dealt with by the first of these that applies:

1. **Link.** A formula, a table of codes, or a function from the author.
2. **Assign again.** Run the new code that assigns it. Allowed only if that code changes nothing else and everything it needs is still there.
3. **Keep.** The item stays with the code that understands it. Allowed only where a piece of code handles that item by itself. The plan says so, because fixes in the new code do not reach kept items. That old code is surrounded by newer code from then on, so a release that changes something it relies on, or that uses the value in a new place, needs a restart.

If the code looks like a formula with a mistake in it (one place does not fit), neither 2 nor 3 is used. The author is asked, because a line was probably forgotten.

Code that **mixes** items (totals, sorting, comparing) needs 1 or 2. If neither applies, the author is asked; with questions off, the release waits for the next start.

An old value is dropped when no unfinished work, no closure left on old code and no kept item can still need it. It is never dropped silently.

### 6.3 Between programs

- **What is sent has the oldest form that can still be made.** Old programs therefore need no change, and nobody has to say what they can read. This holds for requests, sockets, queues and broadcasts alike.
- **A message carries a label only if there is no such form:** `{"midair": "shop:3", "data": …}`. It is one per message, never one per value, and it is part of the data, so it survives queues and caches.
- **A message without a label has form 1.** That includes everything sent before there was a contract.
- **The newer side converts**, because only it knows both meanings: down before sending, up on arrival.
- A program never reads a message with a higher number than its own. It reports "update required" (`MIDAIR_UPDATE`, status 426) and looks for an update at once.
- Old programs are given up on purpose only: per type (`'drop'`, when a change has no way down), or for everything below a number.
- Within one running program the contract changes in the same instant as the code. Work that began earlier keeps the contract it began with.

An adapter finds the places where shared types become text and where text becomes a shared type. Where it loses track (data without a type, a library that may or may not send what it is given), it asks. It never assumes.

### 6.4 Outside services

Their code cannot be read and they do not know our labels.

- **A service is a place whose form does not change** (6.5). What is sent is converted back to that form, and what arrives is converted to today's. An adapter lists these places in `contract.services`: the address, the name of the setting that holds it, the package, or `requests` for whoever calls this program. The author is asked once for each.
- **What is sent must not change its meaning.** The same item has to produce the same request before and after the release. If it does not, the author is asked.
- **Answers to waiting code** are handled by the version that asked.
- **Late answers** (webhooks) need no bookkeeping: everything outside always has the same form. The exception is a service that changed together with the program. An answer to an earlier request then still has the old form, and that cannot be seen.
- **An unannounced change on their side** cannot be known.

### 6.5 Stored data

**What is saved keeps the form it was first saved in.** Whoever reads it converts it to today's form, whoever saves it converts it back. Nothing has to be moved, and programs of different versions can use the same place at the same time.

- **Places.** An adapter says where each value is saved or read: `node:fs`, `pg`, … The history (6.1) is the program's own unless it is shared. An own history applies to saved data and outside services. With a shared one, only strangers count as services: the other programs read the labels.
- **Base number.** For each place and type: the entry whose form is used there (`contract.base`, 1 if absent). A place used for the first time starts with today's form. If the author converted what is saved, its base moves to the current entry.
- **Doors.** A value that is saved or read on its own (a query parameter, a column, a number in a text) has no type to hang a history on. Each such spot in the code is a door: `contract.doors[id] = { m: place, way: 'in' | 'out', unit, conv }`, with `conv` the whole way from the saved form to today's. In the facts a door is a stored value with `door: 'in' | 'out'`.
- **Labels** (6.3) are used where the content is JSON and there is no way back to the old form. Rows and text cannot carry one: then the author has to convert.
- **The author is asked** once for each place that others can write to (databases, caches, queues), whenever a value goes to a place unseen (`contract.blind`), and when a query that contains amounts or codes is new or changed.

### 6.6 What is built

| Part | State |
|---|---|
| Noticing a change, links (6.2, 1), asking, `"questions": false` | Built |
| Waiting code finishes on the version that asked (6.4) | Built |
| Two meanings side by side, assign again, keep, finding mixed use (6.2) | Built for number, text and yes/no fields of named types in TypeScript. Keep covers top-level functions and class methods, not inline functions, async functions or React components. Everything else asks |
| The same for Python, and 6.3 for Python | Not possible yet: its objects do not say how old they are |
| History, labels, newer side converts (6.1, 6.3) | Built for JSON between TypeScript programs |
| Outside services: what is sent, answers, late answers (6.4) | Built for TypeScript. Tested with a stand-in network and small stand-ins for `stripe`, `axios` and `express`, never with a real service |
| Files, browser storage, queues, caches, databases (6.5) | Built for TypeScript. Tested with files, `localStorage` and `node:sqlite`, and with small stand-ins for `pg`, `ioredis`, `bullmq` and `mongodb`. ORMs are not tested. IndexedDB is planned the same way, but was never run |

A part counts as built when random releases under load, checked against a program that was never updated, show no wrong value; for 6.3 to 6.5, in every combination of old and new.
