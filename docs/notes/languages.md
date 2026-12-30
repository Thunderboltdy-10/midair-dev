# Languages in midair: notes

State: 2026-12-30. For whoever carries on with the understanding of programs, in any language.
Read `PROTOCOL.md` first: it describes the program map and the facts.

## The goal

Practically any language should work with very little work per language.
What a language means is never written by hand. It comes from the language's own compiler, interpreter,
type checker or grammar. Only swapping code in a running program may differ per language.

midair never guesses silently. What it does not understand, it asks about or refuses.

## How far it is

| Part | State |
|---|---|
| 1. One follower for TypeScript, JavaScript and Python | Works. TypeScript's own follower is gone. A few gaps, see "Known faults" |
| 2. One map builder | Only a draft: `docs/notes/map-draft.js`. It has never been run and nothing uses it |
| 3. Shrink `src/lang/languages.js` | Not started |
| 4. Proof with an unprepared language (Lua) | Not started |
| 5. Speed of `factsOf` and the map builder on large input | Not measured. Only learning was made faster |

Rust and C++ have their own reader (`src/lang/mir.js`, `src/lang/ir.js`, `src/rust.js`) and are not described here.
They share `src/core/meaning.js` and `src/core/planner.js` with the rest.

## What exists, and where

### Shared: `src/lang`

- `syntax.js` cuts any program into constructs with holes, using a tree-sitter grammar.
- `core.js` is the small core language every other language is turned into. It can be run.
- `learn.js` finds out what a construct means: it runs examples in the real language and looks for a core term that does the same.
- `builtins.js` does the same for functions and methods. It also collects how a call, a list and so on are written (`forms`).
- `lab.js` starts the real language and runs the experiments. `labs/` has one small program per language that runs them.
- `read.js` turns a program into terms of the core language. It also learns what is new on first use.
- `follow.js` runs the terms with symbols instead of values and writes down the facts.
- `types.js` says what a typed language may tell the follower: the type at a position, which declaration a name is, which function a call leads to, where doors to the outside are.
- `facts.js` has `factsOf()`, the entry point. It runs all of this in a helper thread, which stays alive for the next question.
- `teach.js` teaches a language from a folder of programs and writes `known/<language>.json`.
- `known/*.json` is what was learned. It ships with midair.
- `languages.js` is everything that is still written per language.

### Per language

- TypeScript: `src/ts/types.js` (81 lines) fills the types table from the compiler. The compiler removes the types, and the learned JavaScript is followed. `src/ts/adapter.js` builds the map and generates code.
- `src/ts/flow.js` went from 737 to 200 lines. What is left asks the type checker: where a value is declared, whether it is a stable place, what a function gives back, doors, and the proof that a renamed field is the same one (`certify`).
- Python: `python/midair/analyze.py` (207 lines) builds the map by hand from Python's `ast`. `src/python.js` calls it and `factsOf`.
- `python/midair/runtime.py` swaps the code in a running Python program.

### Outside the repository

- `%LOCALAPPDATA%/midair/met.json`: what this computer learned on first use. It can be deleted at any time; it is then learned again.
  Entries for functions carry a hash of `builtins.js` and `core.js`, so they are never used by a newer learner.
  Entries for wrappers (`python wraps`) do not carry one yet.
- `<workspace>/scratch-lang`: helper scripts and example programs of this work. Nothing in midair needs it. Worth a look:
  - `before/`: src, test and python as they were before part 1, to compare against. Its `node_modules` is a link to midair's: remove the link itself first, never delete through it.
  - `cmp.mjs both file.ts`: the facts of a file by the old and the new code. `f1.mjs before|new file.ts name`: the same for one place, short.
  - `planit.mjs old.ts new.ts`: what midair plans between two texts.
  - `terms.mjs language file`: the terms of a program. `miss.mjs language folder`: what is not understood in it.
  - `some.mjs language .push/1 max/2`: learns single functions and compares them with what is known.
  - `auto.sh`: how many random unit changes midair converts on its own (see "What is proven").
  - `corp`, `corp2`, `corp3`, `c4`: programs JavaScript was taught from, together with midair's own `src`. `corp-py`: the same for Python, together with `python/`.

## How learning works

1. Example programs only show *how* things are written. Nobody says what anything means.
2. Every construct and function is tried with small values of every sort: numbers, texts, lists, maps, functions, true and false, nothing.
3. All core calculations that could fit are compared with what really happened. One disagreement is enough to drop a candidate.
4. If several still fit, the learner looks for values on which they differ and tries those.
   If one is left, it is tried where it says something unusual. This is how `endsWith` was told apart from `startsWith`, and `lastIndexOf` from `indexOf`.
5. If nothing fits but the function changes nothing, it is `some`: a value worked out from its arguments. If it changes something, it is `?` and the follower treats it as unknown.
6. What does the same to two and to three things does it to any number of them. That covers `Math.max(0, ...list)`.

Teach again after changing `syntax.js`, `learn.js`, `builtins.js` or `core.js`:

```sh
AGAIN=1 node src/lang/teach.js javascript <folders with programs> src
AGAIN=1 node src/lang/teach.js python <folders with programs> python
```

`AGAIN=1` forgets the functions first. `ONLY=a||b` limits it to constructs that contain a or b, `DRY=1` writes nothing, `WHY=…` says why something was not understood.
It takes 3 to 8 minutes on a busy computer and up to about 1 GB of memory.
Afterwards, read the changed lines of `known/*.json`: a wrong meaning there is a silent mistake later.

## Why it was decided this way

- **Learn by running, not by reading documentation or writing tables.** It is the only way that needs no work per language and cannot be out of date.
- **One follower.** Two of them had to be fixed twice and disagreed in small things.
- **Types are optional.** The follower works without them; a type checker only makes it more exact. So any typed language can fill the same table later.
- **Learned meanings are shipped as JSON.** They can be read, compared and checked in a review, and users do not wait for them.
- **A function that nobody calls, exports or mentions is not followed.** It can never run, and it made midair ask about values that were clear. This only applies to files that have a list of exports.
- **Many experiments share one time limit** in the JavaScript lab. One limit per experiment cost 1 ms each and reported wrong errors on a busy computer.

## What is proven

RESULTS

Learning speed: the same 3978 JavaScript experiments took 29.6 s before and 2.4 s now. Teaching all JavaScript functions took 525 s before and about 157 s after the first of two improvements.

**Watch this number.** Passing tests can hide a step back. With the first version of the new follower nearly all tests passed, but only 3 of 24 random unit changes were converted without asking; the old code did 24 of 24.
The new one is at 24 of 24 again. `units-random1` and `units-random2` print it as `# seed 1: 6 converted on their own, 0 asked`.
The same comparison has not been made for the `random`, `saved`, `services` and `wire` tests.

## Known faults

- Python constructs that are not understood yet, counted in 43 files: `x: T = v` (96), `*` between parameters (76), `yield` (75), `f(*list)` (60), `raise … from …` (42), `except E as e` (40), `**kws` (39), `assert`, `del`, `yield from`, `a = b = 1`.
  They count as unknown, so midair asks more than needed. They do not make it guess.
- JavaScript: `for (;;)` without all of its parts, `import.meta`, `f?.()`, `yield*`, `for await`, `super(…)` without types.
- Python's `known` file: a few functions were learned again on their own after the last teaching run (`.add`, `max`, `min`, `sum`, `str`, `.discard`), because the learner was improved after it. A fresh teaching run should give the same and more.
- `dict.values()` comes out as `some` when it is learned again, although the shipped file has the right `values`. Look into this before the next Python run, or it gets worse.
- `map.set(key)` with one argument is learned as "make sure it is there". Harmless, but not right.
- The names of reasons can differ from before. The refusal is the same; the sentence may not be.
- Very long programs hit the work limit in `follow.js` (`WORK`). They are then reported in `gaveUp`. Not tested on large input since part 1.

## Next steps, in order

1. Run `sh test/all.sh` on a quiet computer. Compare the `# seed` lines with those of `before/`.
2. Teach Python the constructs listed above. Most fail for one of three shared reasons in `learn.js`:
   - a part that never matters is refused. A type or a bare name may well not matter: `x: int` does nothing.
   - some things only make sense in one place (`*` between parameters, `as e` after `except`), and are tried elsewhere.
   - `yield` is only tried where the lab cannot show it.
3. Part 2. Start from `docs/notes/map-draft.js`:
   - it needs `.type` on terms: the text of the `<type>` hole, set in `Reader.node`
   - it needs `.names` on unknown terms: the names in them, so that nothing they mention is lost
   - it needs `root`, the syntax tree, from `Reader.read`
   - compare it with `analyze.py` on the test programs and on real packages: same unit ids, kinds, uses and shapes. Hashes may differ; what counts as changed may not.
   - then remove `analyze.py`, and the import links in `src/python.js` (the draft has a shared `finder`)
   - only then look at what of the TypeScript adapter fits. Types of fields, closures and generated code will probably stay.
4. Part 3. `languages.js` still says by hand: how files import and export, how to run the language, a few templates (`value`, `store`, `loop`, …), and how to try wrappers. The templates can probably be found in the grammar and by trying.
5. Part 4, Lua. Its grammar is in `node_modules/@tree-sitter-grammars`. Get a portable interpreter into `<workspace>/tools`, install nothing. Count the lines written. Anything written for Lua that is not about Lua is a hole in the shared part.
6. Part 5. Measure on something large, such as `node_modules/typescript/lib`. Keep the terms and the map of a file by the hash of its text, so that unchanged files cost nothing.

## How to add a language

Today, for understanding only (map and swapping are extra):

1. A tree-sitter grammar: put its `.wasm`, its `node-types.json` and its licence into `src/lang/grammars`.
2. An entry in `src/lang/languages.js`: file endings, how to start the language, how to write a value, an assignment, a function body and a loop, and how files import.
3. A lab in `src/lang/labs`: a small program in that language. It reads pieces of code as JSON, runs each one with the same starting variables as the other labs, and prints what happened. `python.py` is the example to copy. Experiments must not be able to touch files or the network.
4. `node src/lang/teach.js <language> <folder with programs>`. Use programs in many styles.
5. Read what was not understood, and the learned meanings.
6. Write tests in the way of `test/python-units2.test.js`: one small shop in many styles, from euros to cents.

## How to run the tests

```sh
sh test/all.sh                                   # everything, in groups
node --test test/units.test.js                   # one file
node --test --test-name-pattern="promises" test/units2.test.js
```

- `load`, `patience` and the `random` tests measure time. If one fails on a busy computer, run it alone before you believe it.
- The first run after changing the learner is slower, because new functions are learned.

## Ideas for later

- **Let the follower check itself.** Run the program's own functions in the lab with made-up values and compare with what the facts predict. A wrong meaning would then show up by itself, in every language.
- **Teach from the language's own test suite or standard library.** Every interpreter ships with thousands of programs that show every way of writing something.
- **Learn from pairs.** Take a small program in a known language and in a new one that print the same. That gives constructs a meaning much faster than trying blindly.
- **One shared collection of learned functions.** What one computer finds out about a public package could be proposed to all, as long as no code and no names of projects leave the computer. It has to be opt-in.
- **Use compiler output wherever there is one.** Rust and C++ already work that way. Java, C#, Go, Swift and Zig have a readable middle form too, and WebAssembly would cover many at once.
- **Type checkers as a common service.** Many languages have a language server. If the types table could be filled from it, typed languages would need no adapter for types.
- **Learn how to swap as well.** Try in the lab whether a function, a method or a class can be replaced while it is in use, and what happens to running calls. The last part that differs per language would then be mostly found out too.
