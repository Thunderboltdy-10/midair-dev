# The shared core

Everything that Midair *decides* is in this folder, written once, in [Lean](https://lean-lang.org). The same functions are what the theorems are about and what is shipped: `sh core/build.sh` checks the proofs and compiles the functions to `out/midair.wasm`, which every host loads. No host, language or framework decides anything about safety by itself.

| File | What it decides |
|---|---|
| `Midair/Planner.lean`, `Check.lean` | From the maps of two builds: may the new one follow while the old one runs, and what has to wait. The planner may be as clever as it likes. Only what the checker accepts counts. |
| `Midair/Member.lean` | For one process: what may begin, what is still going on, when the new code goes in. |
| `Midair/Coord.lean` | For the whole application: one decision, for all processes. |
| `Midair/Release.lean` | Whether a signed release is meant for this installation, and which version the disk says is installed after a stop at any moment. |
| `Midair/Program.lean`, `Webs.lean`, `Flow.lean`, `Slice.lean`, `Describe.lean`, `Hash.lean` | From a program in [a form that knows no language](../docs/languages.md) to its map. |
| `Midair/Data.lean`, `Map.lean`, `Api.lean` | How all of this is written as bytes, and the one way in. |

## What is proven

About the functions above, for any number of processes and any order of events. Messages may come late, twice, in another order or never, and processes may die at any moment.

- **Each operation sees one version** (`one_version`). Everything that was read on behalf of one thing that came in, in whatever process, is as in one single version.
- **The disk goes first** (`disk_only_forward`, `switch_after_all`). New code goes in only after all processes have promised and the decision is on the disk. From then on there is only forward.
- **Nothing gets in between** (`nothing_between`). While processes run different versions, nothing that could notice is going on anywhere.
- **A result is true** (`active_is_true`, `deferred_is_true`). "Active" means that every process runs the new version, "deferred" that every process still runs the old one.
- **An accepted plan is a right one, as far as the maps are** (`unaffected`, `missed_nothing`, `kept`, `still_there`, `nothing_wild`, `good_of_plan`). What is kept in memory has the value that the same events would have given it in the new version.
- **A stop at any moment leaves one whole version** (`decided_or_not`), and a release for something else is not taken (`judge_take`).
- That updates can happen at all is shown by one that is carried out step by step (`Run.whole_update`).

`Axioms.lean` lists what each theorem rests on: the three usual axioms of Lean, and nothing else.

## What is not proven

- **That a map is right.** For most languages the map is made here, by the functions in `Flow`, `Slice` and `Describe`, from what [a translator](../docs/languages.md) wrote down. They are written in Lean and shipped like the rest, but **there is no theorem about them yet**, and none about the translators. Pages and desktop applications still use [an older analysis](../docs/javascript.md). If a way from the code to something that is kept is missed, the proofs are about the wrong thing. This is tested, not proven, and it has been wrong before.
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
