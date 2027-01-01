# The factory: a map of a language, proven to miss nothing

Being built. `factory/languages.json` says where a language's own source is and how it is built, never how it works. `node factory/build.js lua` then

1. builds the language with its own build files, with `factory/bin/cc` in place of the compiler, which keeps the whole program in LLVM form as well;
2. reads that (`rust/read/src/ir.rs`). One set of rules (`rules.rs`) says what each step does. To check the rules, the language runs on them (`run.rs`) and has to pass its own tests;
3. watches it run its own tests while every value carries where it was read from (`find.rs`). That shows how a held function leads to its code, and so which field to replace;
4. lists every step in the interpreter that could ever read that field, and which ones do so while a call is running;
5. writes a pack (`factory/packs`) and tries it: a function held by a running program is replaced, and has to go on with the state it had.

Then `node factory/live.js lua` makes the interpreter that people would run. It is the language's own, compiled at full speed, with a few doors in it: places where midair can come in (`doors.rs` finds them, `rust/inside` is what they open to). When a file is saved, the interpreter loads it once more with its own code, midair compares the two versions function by function, and the ones that changed are replaced wherever they are held. Functions that are running finish first. What the program has in memory stays.

## What the instructions of a language mean

`rust/read/src/follow.rs` carries out an interpreter's own steps with unknowns in place of numbers, by the same rules that run whole programs. What comes out holds for every number at once: for each kind of instruction, which slots of the running function it reads and writes, how long it is and where it can go on. Then real programs are run, and every single step is held against that.

| | Lua | Wren | QuickJS | Python |
|---|---|---|---|---|
| Kinds of instructions | 83 | 77 | 256 | 256 |
| Of those, with a step that has no rule | 0 | 0 | 0 | 0 |
| Instructions held against it (kinds that ran) | 488,499 (81) | 39,808 (48) | 7,824 (142) | 301,447 (157) |
| Went somewhere else than worked out | 0 | 0 | 0 | 0 |

This is tested, not proven: slots can be used through a pointer that something else holds, and how far a function goes from a place in memory that it is given is what real programs show. The next part is what replaces such tests step by step.

## Proof that nothing was missed

What tests cannot show is that there is nothing else. `proofs/Map.lean` says what it means that a map of an interpreter misses nothing: whatever one of its functions does, at whatever moment and with whatever values, the map has every read, every write and every call, with the exact place and the exact values, what decides where it goes on, and what it gives back. There is no "unknown" in it: a value that comes out of memory, out of a call or around a loop gets a name, and the map says what each name stands for. The file has a check for all of that, and Lean has proven, once and for every interpreter, that a yes from this check can be believed. `node factory/proof.js lua` writes down all functions of an interpreter with their maps, runs the check on them, and then makes sure that it says no to maps with one thing taken out.

| | Functions, all of them proven | Steps | Things that can happen | Maps with one thing taken out, all refused | Writing it down and proving it, 4 processors |
|---|---|---|---|---|---|
| Lua 5.4 | 1,089 | 23,772 | 10,462 | 1,873 | 0.2 s |
| Wren 0.4 | 496 | 8,454 | 4,389 | 1,615 | 0.1 s |
| JavaScript (QuickJS) | 1,993 | 78,718 | 30,767 | 1,792 | 0.5 s |
| Python 3.13 | 12,546 | 317,057 | 137,828 | 1,404 | 3.0 s |
| Ruby 3.4 (`miniruby`) | 14,688 | 294,188 | 151,333 | 1,336 | 2.1 s |
| PHP 8.4 (without extensions) | 8,374 | 564,028 | 215,655 | 1,483 | 6.5 s |
| Perl 5.40 | 3,381 | 229,880 | 89,769 | 1,510 | 1.5 s |
| Tcl 8.6 | 2,892 | 203,333 | 92,406 | 1,504 | 1.7 s |
| Janet 1.37 | 1,521 | 36,199 | 16,133 | 1,689 | 0.3 s |

The last five were added with nothing but where their source is and how it is built (`"only": "proof"` in `languages.json`: midair cannot update programs in them yet). Words written for the processor itself count as a call that can do anything. Parts that a language loads from files of their own, and machine code that it makes while it runs, are not in these maps.

**This is not only so for these nine.** `always_mapped` in the same file proves that every program made of LLVM's steps has a map that misses nothing, whichever language it belongs to, and `plain` makes it. What was left was that midair knows all of LLVM's steps. `node factory/llvm.js` holds it against LLVM's own tests: 33,801 programs with every kind of step, for every processor LLVM knows, 322,157 functions, all mapped and proven (one more describes a structure with more parts than there is memory, and is left out). 49,920 sizes and places of random data for 416 kinds of computer are the ones LLVM works out.

No program of the language is run for this, and a new language needs nothing new. What it stands on: that `midair-read` writes the steps down as they are (one rule for each kind of step, in `cert.rs`), that LLVM's steps mean what LLVM says, that the interpreter does nothing LLVM leaves undefined, and that Lean is right.

What is not proven yet: this map says everything about each function of an interpreter by itself. What midair makes of it, such as which slots an instruction uses and where a running function goes on, is worked out by `tell.rs` and `carry.rs`, and held against real programs as said above. Those are to be taken from the proven map next, with a proof of their own.

```sh
node factory/build.js lua && node factory/live.js lua
node factory/run.js factory/work/lua/lua-5.4.7/src/lua.doors app.lua     # now edit app.lua while it runs
```

## Main loops

A function that never ends takes on its new code too, between two rounds of its loop, in Lua so far. midair lines up the old and the new instructions, works out from the book of the language which value belongs in which slot now, moves them, and lets the function go on in its new code. If it is not sure about even one of them, the old code goes on and midair says why. `node factory/shake.js lua` puts Lua's own tests in a loop that never ends and changes the file 25 times a second: 11 of 11 end without a mistake. `literals.lua` is not among them, as it compares the addresses of texts in the code, and those are new ones after an update.

| | Lua 5.4 | JavaScript (QuickJS) | Python 3.13 |
|---|---|---|---|
| Its own tests end the same with doors, also while their files are saved again and again | 28 of 28 | 5 of 5 | 20 of 20, most of the time (see below) |
| Versions a running program took on in 4 seconds, with nothing lost | 154 of 159 | 157 of 158 | 142 of 146 |
| How long the program stands still for each, with 5,000 to 10,000 functions held | 4 to 8 ms | 2 ms | 6 ms |
| Speed next to the ordinary build | the same; work on text about 15% slower | the same; work on text about 45%, making many small objects about 55% slower | the same; loops and work on text about 10 to 15% slower |

Python's `test_threading` crashed in 2 of 15 runs while its file was being saved over and over: when another thread raises an exception in the thread that midair is loading a new version in, Python's own loader takes it for its own and ends the program. Not fixed yet; an interrupt from the keyboard could be lost in the same few milliseconds. `test_gc` failed once in the same way of running: it counts everything the program has in memory at two moments, and an update in between adds to that. One test, Lua's `gc.lua`, checks to the kilobyte how much memory is in use. It ends the same with doors, but not while its file is being loaded again. A wider run, without saving files, went over 357 files of Python's own tests: 355 ended the same way; the other two ended well with doors, while the ordinary build used up its minute.

No line in any of them is about one language. An update waits for the moment between two rounds of the outermost loop that runs, so a round sees one version from start to end; if no such moment comes within a second, it is made at the next safe one. Several files that are saved together change together or not at all. What does not work yet: a function that never stops running (a main loop) keeps its old code in QuickJS and Python, and in Lua where a value cannot be placed for sure, such as a new variable from before the loop; a function that uses other variables from around it than before needs a restart, and midair says so; lines at the top of a file, new functions and new imports among them, only run at the start; other threads' own stacks are not looked at. In Lua and Python, files that the program loads itself are updated too, in QuickJS that has not been tried. Wren has no doors yet.

Nothing in `rust/read` or `rust/inside` knows any language. This part needs x86-64 Linux with clang, lld and llvm 18; it runs when midair is built, never on the computer of someone who uses it.

`proofs/Promise.lean` states the promise (every piece of work sees one version of the program, never a mix) and proves that the rules for swap and keep hold it, for any program and any order of events. `proofs/Map.lean` is about the maps, as said above. The packs are not used by `midair <command>` yet, which has a proof of its own about every update (`proofs/Life.lean`, see the [README](../README.md)). Nothing ties the code that makes an update inside an interpreter to `Promise.lean` yet.
