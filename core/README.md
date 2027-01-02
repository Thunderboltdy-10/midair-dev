# The shared core

The planner, checker and update coordination rules are written once in [Lean](https://lean-lang.org). `sh core/build.sh` checks the proofs and compiles the core to `out/midair.wasm`. The JavaScript and native hosts load the same bytes. Translators and hosts supply facts the core relies on. A host may refuse a plan it cannot carry out.

| File | What it decides |
|---|---|
| `Midair/Planner.lean`, `Check.lean` | From the maps of two builds: may the new one follow while the old one runs, and what has to wait. The planner may be as clever as it likes. Only what the checker accepts counts. |
| `Midair/Member.lean` | For one process: what may begin, what is still going on, when the new code goes in. |
| `Midair/Coord.lean` | For the whole application: one decision, for all processes. |
| `Midair/Release.lean` | Whether a signed release is meant for this installation, and which version the disk says is installed after a stop at any moment. |
| `Midair/Program.lean`, `Webs.lean`, `Flow.lean`, `Slice.lean`, `Describe.lean`, `Hash.lean` | From a program in [a form that knows no language](../docs/languages.md) to its map. |
| `Midair/Data.lean`, `Map.lean`, `Api.lean` | How all of this is written as bytes, and the one way in. |

## What is proven

The claims below hold under [the host assumptions](Midair/System.lean#L9-L25). The model permits process death and late, duplicated or missing coordination messages. Hosts must account for work and transfers, respect waits, report switches and disk outcomes faithfully, and keep one coordinator alive. The assumptions on work tickets are stricter than those on coordination messages.

- **Each operation sees one version** ([`one_version`](Midair/Safe.lean#L1259-L1262)). Across processes, all modeled reads for an operation agree with one version. The [list of reads](Midair/System.lean#L45-L48) exists only in the proof. A running app does not record inputs to establish this property.
- **The disk goes first** (`disk_only_forward`, `switch_after_all`). New code goes in only after all processes have promised and the decision is on the disk. From then on there is only forward.
- **Nothing gets in between** (`nothing_between`). While processes run different versions, nothing that could notice is going on anywhere.
- **A result is true** (`active_is_true`, `deferred_is_true`). "Active" means that every process runs the new version, "deferred" that every process still runs the old one.
- **The checker establishes properties of the supplied maps.** [`kept` and `missed_nothing`](Midair/Check.lean#L207-L242) constrain how retained and new cells can be filled. [`good_of_plan`](Midair/System.lean#L210) connects an accepted plan to coordination. Work allowed to start without waiting reaches the same parts with the same digests in both maps. These theorems do not compare the contents of a real heap.
- **Recovery has a precise condition.** In [`decided_or_not`](Midair/Release.lean), the old slot remains intact and an interrupted write leaves the other slot incomplete or exactly as intended. Under those assumptions the reader selects the old or the new decision. Physical storage behavior still needs validation.
- **An accepted release matches the installation.** [`judge_take`](Midair/Release.lean#L56-L57) checks application, channel, increasing sequence, loader version, declared platform restrictions and the running base. Signature verification happens outside this theorem.
- That updates can happen at all is shown by one that is carried out step by step (`Run.whole_update`).

[`Axioms.lean`](Axioms.lean) lists the results checked for dependencies beyond Lean’s usual axioms.

## What is not proven

- **That a map is right.** [Translators and library descriptions](../docs/languages.md) feed `Flow`, `Slice` and `Describe`. [Pages and Electron](../languages/js/build.js) use them too, then add facts such as asset digests. There is no proof yet that this path captures every way code can affect retained state. A missing effect can make the checker accept an incomplete description.
- **That a host keeps its side.** What is expected of one is listed at the top of `Midair/System.lean`. That the JavaScript hosts do it is tested.
- **That updates get through.** The theorems say that nothing wrong happens, not that something happens.
- **The tools**: the compiler of Lean, our small step from its output to C (`Emit.lean`), clang, and the WebAssembly engine.
- **A restart of the process that decides** while others go on. In Electron they end together.

## Working on it

With Lean 4.24.0 and clang:

```sh
sh core/build.sh                          # proofs, and the same bytes as are committed
node --test "test/core/*.test.js"         # the compiled core, through many orders of events
```
