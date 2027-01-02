# Every language

There is one analysis, one planner, one protocol and one updater. A language adds a **translator**, which writes down what a program does in a form that knows no language, and a **host**, which puts new code in place. Neither decides anything.

**Status: experimental.** A small web server in each of Python, Java, Kotlin, Scala and JavaScript gets three signed updates in a row while requests are on their way ([the test](../languages/test/server.test.js)). Ruby has a translator and no host yet. Nobody uses it yet.

| | Translator | Host | Engine |
|---|---|---|---|
| Python | from source ([program.py](../languages/python/program.py)) | changes `__code__` of the functions that are there | [native](../engine/README.md) |
| Java, Kotlin, Scala | from bytecode, one for all three ([program.js](../languages/jvm/program.js)) | redefines classes, and puts what is new into classes of its own | native |
| JavaScript on Node, in a browser and in Electron | from what the bundler wrote, one for all three ([program.js](../languages/js/program.js), [javascript.md](javascript.md)) | functions ask whether there is a newer one of them ([image.js](../js/build/image.js)) | [js/](../js), in the page or the process |
| Ruby | from what Ruby's own compiler writes ([read.rb](../languages/ruby/read.rb), [program.js](../languages/ruby/program.js)) | not written yet | |

All of them load the same bytes, [`core/out/midair.wasm`](../core/README.md).

## The form

[`core/Midair/Program.lean`](../core/Midair/Program.lean) is the whole of it: functions as lists of small steps, such as `get`, `put`, `call`, `send`, `branch` and `wait`. There are 27 kinds. Values are in registers, in variables of the program and in fields of objects. An object may have another one behind it (`^`), where what it does not have itself is looked for. That is enough for classes, prototypes and modules.

The core makes the map from it: what follows what (`Flow.lean`), which steps matter for each thing that is kept (`Slice.lean`), and what the parts are called (`Describe.lean`). A variable that got another name, two lines that could as well be in the other order, or a helper that was split in two is the same program. An update can go in live if each thing that is kept would have come out the same.

Some rules are worth knowing:

- **The outside keeps things.** Whatever is given to something that no description names may be kept there, changed, called, and handed back later under any name.
- **What a translator cannot follow it says so** (`lost`), with the source text of it. Then a change of that text is a change, and everything that reaches it is taken to do anything.
- **A wait matters if something that matters can come after it.** Between two steps others may run. That is a difference for a counter that is read before and written after. It is none for the last step of a function.
- **What is empty has to be known to be empty.** If a step does something with a value and nothing was found that the value could be, then either it is explained (nobody ever puts anything there) or the map misses something. In the second case the whole program is taken to do anything, and no update goes in that changes more than what is shown. This net has caught most of the mistakes in the tables below.
- **Who catches what fails** gets it, also what the language raises by itself, such as a place that is not in a list. Steps that can fail by themselves are marked with `!`.
- **The time of a timer** does not matter for what is kept, only for what is done outside. What the timer does matters.

## The library of a language

`list.append`, `ArrayList.add` and `Array.push` are the same thing. [`link.js`](../languages/link.js) has more than 80 kinds of it, each with a few steps in the form, and a language has a table that says which name is which (`"append": "add/2"`). What the system does is a table as well: what it `reads` and `writes`, whether it can fail, and whether it keeps what it is given. A name that is in no table may do anything, so a gap makes updates wait and does not let wrong ones in. A wrong line in a table can.

### Tables are checked against the language

A table is written by hand, and so it can be wrong. [One test](../languages/test/tables.test.js) therefore calls everything that the tables name on real objects, more than 4900 times in JavaScript, Python, Java, Scala and Kotlin, with lists, maps, functions and things that can be recognised. It notes what comes back, whether that is the thing or something that has it, what was put where, what was called with what, what the answer depends on, and whether the answer still belongs to what it came from. All of that has to be in what the kind says. It takes about 20 seconds.

The first runs found dozens of lines that left something out. One mistake let in an update that should have waited (Kotlin's `maxByOrNull`), and `max` in Python and the first entry of a map in Scala were described as giving back a list. Two cases are left out on purpose: `Collections.shuffle` with a `Random` of the program's own, and `copy.deepcopy` with a memo.

[A second test](../languages/test/ways.test.js) goes the other way, from the code to one number that is kept: more than 650 small programs (211 in Java and in Python, 119 in Kotlin, 118 in Scala) that reach it over inheritance, closures, iterators, sorted sets, errors, properties and so on. If the number is counted in another unit, the update must not go in. If only a text changes, it should. Each language has a short list (`LESS`) where more is refused than would have to be.

### Where tables will come from

Calling everything finds what a table says wrongly. It is a bad way to find out what there is: each gap means another round, and there is always one more library. Most languages publish what their libraries do in a form that programs can read:

| | Published as | What it is good for besides |
|---|---|---|
| Ruby | RBS, which comes with Ruby: about 2000 definitions in the core, and standard libraries | gems publish the same |
| Python | [typeshed](https://github.com/python/typeshed), and types in packages | says which classes cannot be changed |
| JavaScript | the definitions that come with TypeScript, for the language and the browser, and those of packages | `ReadonlyArray` and its like say what changes nothing |
| Java, Kotlin, Scala, .NET | the library itself is bytecode | can be followed where it is small enough |

**[`signature.js`](../languages/signature.js) makes steps of the form from a signature**, for every language in the same way. `map` is `(list(E),{E:U})list(U)`: a list with things of some kind, and a function that makes something else of each. Whoever knows nothing of a thing cannot make one, so a `U` that comes back can only come from that function. That is a reason, and not a guess. Whatever a signature leaves open is taken to happen: functions are called as often as somebody likes, every answer depends on everything, and what is changed gets everything that it could hold.

Two things are not in a signature. **Whether something is changed** comes from classes that cannot be changed (Python, TypeScript) or from calling it on a frozen object (Ruby), and where neither says so, it is taken to be changed. **Whether something outside is touched** is not said anywhere, so that whatever is not plain data counts as outside and can touch everything there.

So the tables that are written by hand stay for where it pays to know more, and everything else comes from signatures instead of being refused.

**State: begun.** `signature.js` reads five signatures of Ruby as it should. No table uses it yet, and nothing reads RBS, typeshed or TypeScript's definitions yet.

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
2. **A table** for the library.
   Let the table test call it, with a small probe in the language ([the one for JavaScript](../languages/test/tables/probe.mjs)).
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
