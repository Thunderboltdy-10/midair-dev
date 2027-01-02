# Language support

The goal is to support a new language through an existing compiler target and runtime wherever possible. A **translator** describes what the build does. A **host** tracks active work and installs the patch. The shared core analyzes dependencies, checks the plan and coordinates the switch. Unknown instructions, library effects or runtime capabilities can rule out a live update.

**Experimental.** A small web server in each of Python, Java, Kotlin, Scala and JavaScript gets three signed updates in a row while requests are on their way ([the test](../languages/test/server.test.js)). Ruby has a translator and no host yet. The tests exercise small applications.

| | Translator | Host | Engine |
|---|---|---|---|
| Python | from source ([program.py](../languages/python/program.py)) | changes `__code__` of the functions that are there | [native](../engine/README.md) |
| Java, Kotlin, Scala | from bytecode, one for all three ([program.js](../languages/jvm/program.js)) | redefines classes, and puts what is new into classes of its own | native |
| JavaScript on Node, in a browser and in Electron | from what the bundler wrote, one for all three ([program.js](../languages/js/program.js), [javascript.md](javascript.md)) | functions ask whether there is a newer one of them ([image.js](../js/build/image.js)) | [js/](../js), in the page or the process |
| Ruby | from what Ruby's own compiler writes ([read.rb](../languages/ruby/read.rb), [program.js](../languages/ruby/program.js)) | not written yet | |

All implemented hosts load the same bytes, [`core/out/midair.wasm`](../core/README.md).

## The form

[`core/Midair/Program.lean`](../core/Midair/Program.lean) is the whole of it: functions as lists of small steps, such as `get`, `put`, `call`, `send`, `branch` and `wait`. There are 27 kinds. Values are in registers, in variables of the program and in fields of objects. An object may have another one behind it (`^`), where what it does not have itself is looked for. That is enough for classes, prototypes and modules.

The core follows values through the program (`Flow.lean`), identifies which steps can affect each retained value (`Slice.lean`) and describes the parts (`Describe.lean`). The goal is to recognize harmless edits such as renaming a local variable while deferring changes that reinterpret existing state. [The accuracy of this analysis is still unproven](../core/README.md#what-is-not-proven).

Some rules are worth knowing:

- **The outside keeps things.** Whatever is given to something that no description names may be kept there, changed, called, and handed back later under any name.
- **What a translator cannot follow it says so** (`lost`), with the source text of it. Then a change of that text is a change, and everything that reaches it is taken to do anything.
- **A wait matters if something that matters can come after it.** Between two steps others may run. That is a difference for a counter that is read before and written after. It is none for the last step of a function.
- **What is empty has to be known to be empty.** If a step does something with a value and nothing was found that the value could be, then either it is explained (nobody ever puts anything there) or the map misses something. In the second case the whole program is taken to do anything, and no update goes in that changes more than what is shown. This net has caught most of the mistakes in the tables below.
- **Who catches what fails** gets it, also what the language raises by itself, such as a place that is not in a list. Steps that can fail by themselves are marked with `!`.
- **The time of a timer** does not matter for what is kept, only for what is done outside. What the timer does matters.

## The library of a language

Python’s `list.append`, Java’s `ArrayList.add` and JavaScript’s `Array.push` all add to a collection. Their return values differ. [The linker](../languages/link.js) shares operations such as adding an element. Each language supplies a table mapping library calls to those operations, including what they read, write, return, keep or call. A missing entry should lead to conservative behavior. An incorrect entry can cause an unsafe acceptance.

### Tables are checked against the language

The current tables are written by hand. [The probe suite](../languages/test/tables.test.js) samples calls on real objects in JavaScript, Python, Java, Scala and Kotlin, using lists, maps, functions and recognizable values. It notes what comes back, whether that is the thing or something that has it, what was put where, what was called with what, what the answer depends on, and whether the answer still belongs to what it came from. Every observed effect should appear in the description. A passing sample leaves other inputs, overloads and runtime versions open.

The first runs found dozens of lines that left something out. One mistake let in an update that should have waited (Kotlin's `maxByOrNull`), and `max` in Python and the first entry of a map in Scala were described as giving back a list. Two cases are left out on purpose: `Collections.shuffle` with a `Random` of the program's own, and `copy.deepcopy` with a memo.

[A second test](../languages/test/ways.test.js) goes the other way, from the code to one number that is kept: more than 650 small programs (211 in Java and in Python, 119 in Kotlin, 118 in Scala) that reach it over inheritance, closures, iterators, sorted sets, errors, properties and so on. If the number is counted in another unit, the update must not go in. If only a text changes, it should. Each language has a short list (`LESS`) where more is refused than would have to be.

### Where tables will come from

**As of [fa5d0da](https://github.com/Thunderboltdy-10/midair-dev/commit/fa5d0da)** the shared [signature reader](../languages/signature.js) accepts a short notation such as `(list(E),{E:U})list(U)` for a mapping operation. [The linker](../languages/link.js) can turn it into shared steps. The first examples were written by hand. No library table uses this path yet. Importing published declarations is the next experiment.

Use published declarations to find names, overloads, parameter types, callbacks and possible return types. **Treat effects as a separate question.** A function of type `(x: T) => T` can return its argument and also save it in a global. TypeScript's [readonly rules](https://www.typescriptlang.org/docs/handbook/2/objects.html#readonly-properties) still allow writes through another reference. A successful call on a frozen object only describes that call. Keep possible writes and later callbacks in the analysis until there is evidence to exclude them.

| Source | Extract automatically | Check separately |
|---|---|---|
| [Ruby RBS](https://github.com/ruby/rbs/tree/v3.9.5/core) | Names, aliases, blocks, overloads and type parameters | Receiver mutation, deferred enumeration, dynamic dispatch and exceptions |
| [Python typeshed](https://github.com/python/typeshed) and package stubs | Versioned definitions, protocols and overloads | Magic methods, aliasing, native behavior and retained objects |
| [TypeScript declarations](https://github.com/microsoft/TypeScript/tree/main/src/lib) and package types | Browser and library members, callback arguments and return shapes | Event lifetime, scheduling, external state and reads through other references |
| JVM and .NET metadata and bytecode | Actual calls and fields in small analyzable bodies | Open dispatch, native calls and code loaded at runtime |

#### First experiment with Ruby

[RBS defines `collect` and `collect!`](https://github.com/ruby/rbs/blob/v3.9.5/core/array.rbs#L1250-L1294) and [aliases them to `map` and `map!`](https://github.com/ruby/rbs/blob/v3.9.5/core/array.rbs#L2390-L2420). With a block, one returns a new array and the other changes the receiver. Without a block, both return an enumerator. Collapsing those cases into a single “map” rule loses when work happens and what it can change.

1. Pin the runtime, RBS revision, parser and generator. Read the declarations with the format's parser. Resolve aliases and overloads. Generate one shared description per reachable variant. Cache by source digest, runtime, generator and effect rules. Invalidate dependent descriptions when those inputs change.
2. Keep the evidence for each effect alongside its rule. Use the runtime's versioned documentation and implementation to check mutation, returned aliases, stored references, callback arguments and lifetime, exceptions, suspension and outside work. Reuse shared operations such as “writes receiver” across languages. Keep any audited native summaries small.
3. For each missing fact, include every possible effect the shared form can represent. If that still leaves a gap, mark the operation unknown and defer affected changes. Do the same for unresolved dispatch or a version mismatch. Do not fetch documentation or prompt a user during an update.
4. Compare generated and existing descriptions **without changing release decisions**. Run small counterexamples for mutation through an alias, later enumeration, a callback that raises and a harmless text change. Check one new library on the same rules. Record the work done by hand, changes in deferrals and time to regenerate after one edit.
5. Inspect every newly allowed change. A passing probe can miss an effect. Enable a generated rule only when its assumptions are explicit, its effects are covered and the negative cases still defer. Keep the probes for regressions and version drift. Expand to another format once the same effect rules work unchanged.

A useful first Lean goal is to show that, for a small subset of the shared steps, every modeled write or callback that can reach retained state appears in the computed dependencies. This leaves the accuracy of declarations, effect rules and translation as separate obligations.

### Frameworks

A framework is not followed. It is outside, like the system, and a list says what it does. There are lists for React with function components, for its router, and for the servers that come with each language. **Express, Django, Flask, FastAPI, Spring, Rails, Vue, Svelte and Angular have none**, so a program that uses one of them is refused. Most publish signatures like the ones above. They say what a framework is given and gives back. When it calls the program, and what it keeps, has to be written down for each.

### What was tried and is not done

- **Scala's own library** was followed at first, like any other bytecode. It is so large and so generic that the answer was always no. Now it has a table.
- **An analysis for each language.** Each one found the same mistakes again.
- **Bytecode of the Java machine as the form for everybody.** It says too little about closures and modules, and too much about the stack.
- **One connection that is answered again and again in Ruby's shop.** An answer that cannot be written ends the connection, so what is counted later depends on what was said before. That is right, and it has nothing to do with the language, so Ruby's shop answers once for each connection, as the others do for each request.
- **The same names for a file and a connection.** Ruby calls both `read` and `write`. Then an answer to somebody could be what is read next. What `File.open` gives back now has a class of its own.
- **Every list of names written out.** A program that hands its own collection to Scala's library has 128 functions that anybody may call. What was said about each was a megabyte of text, mostly the same lists of names. They are now written once, and what is the same for several things is worked out once: 99 seconds became 3.

## To add a language

1. **A translator.** Take the output of a compiler if there is one that keeps classes and fields. An instruction that the translator does not know has to stop it. Compilers have a list of their instructions, so this can be complete. Write `{ roles, fns, vars, asks, … }` as [`link.js`](../languages/link.js) says at the top. Emit `lost` for all that is not done yet, and begin with little.
2. **Library facts.** Start with [published declarations and effect evidence](#where-tables-will-come-from) for reachable operations. Validate a sample with a small probe ([JavaScript example](../languages/test/tables/probe.mjs)).
3. **The shop.** Write [the small server](../languages/test/shop/shop.js) in the language, and its edits in [`languages/test/edits/`](../languages/test/edits). The same edits exist for each language, and the answers have to be the same: 13 that go in live, and 16 that must not ([cases.js](../languages/test/cases.js)).
4. **A host** with the four duties that [the engine](../engine/README.md) lists, and an entry in [`langs.js`](../languages/test/langs.js). Then the server test runs. Add the ways in [`languages/test/ways/`](../languages/test/ways) that the language has.

If step 3 needs a change in the core, that change is for all languages. So far it was, each time.

## What is taken as given

If one of these is not so, an update could be wrong. They are tested at most, and not proven.

- **The translator and the tables are right.** The proofs begin at the map.
- **Errors that nobody expects** (no memory, a missing method) are not considered. Those that are thrown and those that the tables name are.
- **The program that runs did start.** Its first lines did not fail.
- **Locks** do not count as something that is kept.
- **Code that runs when a class is first used** (Java) counts as part of the start.
- **Work that nobody waits for** is analysed as if it ran where it was begun. A thread in Ruby or Python is something of its own: what it does is not part of who started it.
- **Ruby's shop says what Ruby is** to the other languages: the 29 edits get the same answers. The tables of Ruby were not checked by calling, and there are no small programs for it yet.
- **Saved files** are as with any update: the new version has to be able to read what the old one wrote.

## What does not work yet

- Python: generators that are kept in a variable, most decorators, `__new__` and metaclasses are `lost`.
- JavaScript: generators, `eval` and classes that extend something of the system are `lost`.
- Java, Kotlin, Scala: what is looked for by its name while the program runs, and proxies, are `lost`.
- Ruby: there is no host, so nothing is updated while it runs. Methods and classes that are made while the program runs, `eval`, `method_missing` and `define_method` with a name that is worked out are `lost`.
- Large programs take a while to analyse when they are released (seconds, not in the running program).
- One process for each server. The core can do more, and the desktop uses it.
- Node: requests to `http.createServer` wait a moment while an update goes in. Anything else that comes at that moment, such as a timer, ends the attempt, and it is tried again.
- New variables need a plain first value, and libraries are not replaced.

## Trying it

```sh
npm ci --ignore-scripts
(cd engine && cargo build --release)
node languages/test/tools.js                 # compilers for Kotlin and Scala
node --test languages/test/*.test.js         # ONLY=py,js for some of them
```
