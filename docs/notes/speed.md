# Making `midair-release` faster and lighter: where this stands

State of 2026-12-30. Work was stopped in the middle, nothing here is merged into `rust/`.

## In short

- Goal: Codex (3.6 GB of debug information per build) in under 8 s and under 3 GB. **Not reached.**
- Memory: peak 7.24 GB before, 5.31 GB now. While reading: 7.2 GB before, 3.0 GB now.
- Time: **no run on a quiet machine yet**, so there is no honest final number. The old tool took 19.1 s when quiet.
  Under load, the slow parts of the comparison got clearly shorter (table below).
- The result for Codex is byte for byte the same up to and including step 4.
- **Step 5 is not proven on Codex.** That run was stopped. It passed the three small pairs.
- The index (keep a small file instead of the old debug information) is designed, not started.
- The running program and the JS/TS/Python side were **not measured**. What is said about them below comes from reading the code.

## What is in `docs/notes/speed/`

- `base/`: the version of `rust/release/src` all of this builds on (copied 2026-12-30, 11:42).
- `src/`: the same with all steps. It compiles without warnings. New file: `places.rs`.
- `patches/`: the steps, to be applied to `base/` in the order 1-3, 4, 5 with `patch -p1`. Together they give exactly `src/`.
  `old-1` and `old-2` show the first two steps on their own. They fit an older version and are only for reading.
- `tools/`: the scripts for measuring and merging.

| Patch | What it does | Gain | Same output |
|---|---|---|---|
| `old-1` read in pieces | Reads the debug file in 4 MB pieces and lets go of each one after use | peak while reading 7.24 → 2.97 GB, whole run 5.36 GB | Codex yes |
| `old-2` places | Works out once per build where everything lies, what each address leads to, and a print of it | prints: 25 → 13 s of processor time | Codex yes |
| `1-3` | Both of these, plus sorting on many cores and flat lists instead of hash maps | peak 5.27 GB | Codex yes, on the version before `base/` |
| `4` | Callees first in both loops, code decoded on many cores, reasons only made when printed, the program copied in the background | see table | Codex yes, on the version before `base/` |
| `5` | Reads numbered names without asking for memory each time; the copied program gets its name only when it is complete | not measured | small pairs yes, **Codex not run** |

"The version before `base/`" differs from `base/` only in `casts.rs`, `lang.rs` and one line of `compare.rs`.
For Codex, `base/` and that version write the same file.

## Times

Everything here was measured while other builds used all cores, so read it as a rough comparison only.
The newest version without my steps took between 63 and 117 s in the same kind of run that takes 19 s when quiet.

| Version | Time | Processor time | Peak |
|---|---|---|---|
| Start, quiet machine (number I was given) | 19.1 s | | 7.25 GB |
| Newest without my steps, run 1 | 117 s | 120 s | 7.26 GB |
| Newest without my steps, run 2 | 63.5 s | 114 s | 7.24 GB |
| Step 1 | 108 s | 127 s | 5.36 GB |
| Step 2 | 51 s | 94 s | 5.33 GB |
| Step 3 (machine badly overloaded) | 154 s | 207 s | 5.27 GB |
| Step 4 | 64 s | 97 s | 5.31 GB |

By part, newest without my steps (run 1) against step 4, processor time in seconds:

| Part | Before | Step 4 |
|---|---|---|
| Reading both builds | 36.0 | 35.2 |
| Names | 19.9 | 20.5 (step 5 aims at this) |
| Where things are, and prints | 31.8 | 18.4 |
| Pairs, variables, shapes, uses | 5.6 | 3.4 |
| What they can get hold of | 18.4 | 14.7 |
| What stops what | 4.2 (20.5 s on the clock) | 2.4 (4.8 s on the clock) |
| Steps and type numbers | 2.6 | 2.2 |

## What helped, what did not

- Helped: letting go of file pages, one pass over the types, prints that do not depend on the other build, callees first.
- Memory is now used by the comparison, not by reading: about 2.7 GB when both builds are read, 5.3 GB later.
- Did not help: one shared file handle for all threads (they wait for each other).
- Little difference: mapping the file or reading it with a 256 KB buffer. For 2 GB: 0.23 s against 0.27 s.
- Names sorted and stored without repeated beginnings: 649 MB → 299 MB. Cut at brackets into words: about 113 to 150 MB (estimate).

## Reference and open questions

- `out/ref2/update.bin` is the reference. `out/ref3` was made from `base/` and is the same file.
  `out/ref` is from the C++ port before the safety fix, `out/ref-before-cpp` is older still.
- Result for Codex now: 60,211 functions take over, 69,429 are new, 47,262 are gone.
- History: 60,210 at first, 60,215 with the C++ port, 60,211 with the safety fix.

**The five extra pairings of the C++ port.** All five look right: same source lines, same names in 0.179 and 0.180.
They are `drain_async_hook_results`, a sort closure in `build_alias_plan`, two in `tempfile` (`create_helper`, `make_in`)
and `prepare_for_client` in `codex_network_proxy`. Of the 67 "go back to the old one" steps they add, 64 are equal
instruction for instruction. The other 3 differ only in pointers to the text of a panic location.

**The jumps the safety fix removed.** Exactly four, and none came in. All are tokio's `raw::vtable<T, S>` for the task
of `session_lock::start_media` (plain and in a `Pin<Box>`, for both kinds of runtime).
- The code that makes this task waits, because its type reaches types with another shape.
- So old code would have made the task and then asked the new function for its table of functions.
- That mixes an old task with new code. The old jumps look really unsafe, and the rule not too careful.
- **Open:** it is not proven that the bytes of the task itself changed, only that something it reaches did.

**`rust/release/src` has moved on** since `base/` was copied (a new rule about kinds the finished program has no type for).
A trial merge gave two conflicts:
1. `compare.rs`: the line that makes `casts` moved up. Take the new place, and keep my `let rank = callers.first();` before `far_params`.
2. `read.rs`, `read_types`: the new branch for types that have no unique name (`name:…`). In my version it belongs into the
   closure `made`, as an `else if all && whole` that adds to `loose`.

My loops go callees first. Check that the new `sets` and `kinds` code does not depend on the order. Then make a new reference.

## Not checked

- `test/rust.test.js` and `test/cpp.test.js` have **not** been run with steps 1 to 5. Do this before merging.
- The small pairs are one real pair, the same pair backwards, and a program against itself. They contain no C++.
- `fast.rs` has unit tests. They passed at step 3 and were not run again after that.

## The index: the plan

When a build is put aside, write one file next to it. A release then reads only the new build, and the old debug file can go.

- Everything about the old build is already independent of the new one, because it is never renamed. `Places` was made for this.
- Store the lists of `Build` and `Places` as they are, plus the names and the hash table of names.
- Load it first, into an empty name table. Then the numbers of the names can stay the same, and nothing has to be looked up.
- When it is written at the end of a release, the table holds names of both builds: number the names of the new one again.
- Any stored print of a name must come from its text, never from its number.
- Head: format version, stamp, size and a print of the program. If anything does not fit, make it again. Write to another name, then rename.
- Size: about 1.5 GB if stored plainly (addresses 392 MB, names 649 MB, what addresses lead to 131 MB, types 142 MB).
  Packed names and addresses should bring it to about 700 MB. These are estimates.
- `keep()` in `src/native.js` would call `midair-release --index <program>` and need not copy the `.pdb` any more.
  Keep the `.casts` file as it is. Leave the `.pdb` until the index has proven itself.

Counts per Codex build, for planning: 1.6 M functions, 32.7 M addresses, 5.9 M types, 2.7 M parts, 13.2 M list entries, 2.2 M names.

## The running program (`rust/midair/src/win.rs`), from reading only

1. **The pause that is reported is only the last try.** Earlier tries also stop all threads. Patch:
   `paused = t.elapsed();` → `paused = paused.max(t.elapsed());`
2. **More than 4096 threads: the rest is not stopped**, and nobody is told. This is a safety matter. Patch: in the loop that opens
   threads, if `count == held.len()`, close what is open and return an error.
3. A thread that starts between the list of threads and the stop is not stopped either. Idea: go through the threads with
   `NtGetNextThread` until no new one turns up.
4. If something fails after `map`, the new version stays in memory. For Codex that is 575 MB per failed try.
   `map` cleans up after itself, `bring` does not. It has to undo `RtlAddFunctionTable` and `IMAGES` too.
5. The new program is read into memory and then copied to its place, so it is there twice for a moment.
   Patch: open the file as a mapping and copy the sections from that.
6. After the update, `running` stops every thread once more, one by one, to walk its stack. This is not in the reported pause.
7. Every update keeps the whole new program in private memory. See the bold ideas.

To measure: a program with 1, 100 and 2,000 threads. Note the time to load, the longest gap a busy thread sees, and private memory before and after.

## JS, TypeScript and Python, from reading only

Nothing here was profiled. Start with `node --cpu-prof` on a release with one changed line in a big project.

1. `src/ts/adapter.js`, `openProject`: the program is built from nothing each time. If one process does it more than once, hand over the last one:
   `ts.createProgram(cfg.fileNames, options, host, before)`, with `before` as a new argument of `openProject`.
   The host must then give back the same source file object for a file that did not change, as it already does for `.d.ts`.
2. Same place: `JSON.stringify(o)` is made for every `.d.ts` file. Keep the text for each `o` in a `WeakMap`.
3. `src/release.js`, `loadDecisions`: a full type check for one small file at every release that has one.
   Keep the answer by a print of the text and of whatever else the check reads. Measure first, it may not matter.
4. `src/native.js`, `keep`: copies the whole debug file, 3.6 GB for Codex. The index makes this unnecessary.
5. `python/midair/runtime.py`, `_tasks`: from Python 3.14 on it goes through all objects of the program. That grows with the
   program's memory. Measure with a few million objects before changing anything.

I looked for hooks that cost something all the time and did not get far enough to say anything about them.

## Next steps, in order

1. Run Codex with step 5 and compare with `out/ref3`.
2. Merge onto the newest `rust/release/src`, make a new reference, run the Rust and C++ tests with the tool.
3. Time old, newest and mine on a quiet machine, one at a time.
4. Build the index. Measure the first release, later ones, and a one-line change.
5. Get the comparison under 3 GB: find what grows from 2.7 to 5.3 GB, let go of the old build's lists when they are done.
6. In `values()`, go on peeling until a round brings less than about a sixteenth. Today 2.3 M things go to the slow part on one core.
7. Skip object files that are the same in both builds, if step 4 leaves anything to gain there.
8. Measure the running program and the JS/TS/Python side.

## How to measure

The big files are outside the repo, in `<workspace>/`: `old/codex.exe` and `new/codex.exe` with their `.pdb`, and the workspace `<workspace>/perf`.

    export PERF=<workspace>/perf; cd $PERF
    CARGO_TARGET_DIR=$PERF/target cargo build --release --offline -p midair-release
    bash small.sh target/release/midair-release.exe            # seconds; must say "ok ok ok"
    bash when.sh 8 bash codex.sh target/release/midair-release.exe   # must say "identical file True"

- The first number of each line is time on the clock, `work` is processor time, `peak` is memory. `MIDAIR_TIMES=1` turns this on.
- Codex needs 6 to 8 GB free. Never run two at once. Run it in the background, as `timeout` hides what it says.
- `prof.sh` says where the time goes. It uses `work/prof.py`, `work/prof.rs` and the `look` crate (in `tools/`).
- New reference: build the version without speed work, run it on Codex, keep its `update.bin`, name it in `codex.sh`.
  Then `small.sh <that program> ref`.
- Tests with this tool: set `MIDAIR_RUST` to a folder with `midair-release.exe` and `midair-rustc.exe`.
- Merge: `merge.py <old base> <mine> <newest> <out>`. It works word by word, because the lines are long. A normal merge fails on them.
- `step0/` to `step5/` in the workspace are copies after each step.

## Rules that must stay

- The output must be the same as that of the newest version without speed work. Never leave out a check for speed, never sample.
- What a function gets from globals stops all its callers.
- Keep the shape of `Build`: the Linux and Mac readers fill it too. Nothing that is only about PDB files in `compare.rs`.

## Bold ideas

- Write the new program so that the system can map it as it is (sections on 64 KB). Then only pages that an update changes cost memory,
  not 575 MB each time. Code pages could be shared with the file.
- Let the linker wrapper write the index while it links. Then there would be no debug file to read for the new build either.
- Keep the results per function by its print. A one-line change would then only look at what that change can reach.
- Keep a small process running with the last build in memory. Later releases would start where the last one ended.
- Free old versions in the running program once no thread, table or pointer leads into them.
