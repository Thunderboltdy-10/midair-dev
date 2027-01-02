# Every language

There is one analysis, one planner, one protocol and one updater. A language adds a **translator**, which writes down what a program does in a form that knows no language, and a **host**, which puts new code in place. Neither decides anything.

**Status: experimental.** A small web server in each of Python, Java, Kotlin, Scala and JavaScript gets three signed updates in a row while requests are on their way ([the test](../languages/test/server.test.js)). Nobody uses it yet.

| | Translator | Host | Engine |
|---|---|---|---|
| Python | from source ([program.py](../languages/python/program.py)) | changes `__code__` of the functions that are there | [native](../engine/README.md) |
| Java, Kotlin, Scala | from bytecode, one for all three ([program.js](../languages/jvm/program.js)) | redefines classes, and puts what is new into classes of its own | native |
| JavaScript on Node | from what the bundler wrote ([program.js](../languages/js/program.js)) | functions ask whether there is a newer one of them ([image.js](../js/build/image.js)) | [js/](../js), in the same process |
| JavaScript in a browser, and in Electron | an older one, for the page only ([javascript.md](javascript.md)) | the same | js/, in the page or the processes |

All of them load the same bytes, [`core/out/midair.wasm`](../core/README.md).

## The form

[`core/Midair/Program.lean`](../core/Midair/Program.lean) is the whole of it: functions as lists of small steps, such as `get`, `put`, `call`, `send`, `branch` and `wait`. There are 22 kinds. Values are in registers, in variables of the program and in fields of objects. An object may have another one behind it (`^`), where what it does not have itself is looked for. That is enough for classes, prototypes and modules.

The core makes the map from it: what follows what (`Flow.lean`), which steps matter for each thing that is kept (`Slice.lean`), and what the parts are called (`Describe.lean`). A variable that got another name, two lines that could as well be in the other order, or a helper that was split in two is the same program. An update can go in live if each thing that is kept would have come out the same.

Some rules are worth knowing:

- **The outside keeps things.** Whatever is given to something that no description names may be kept there, changed, called, and handed back later under any name.
- **What a translator cannot follow it says so** (`lost`), with the source text of it. Then a change of that text is a change, and everything that reaches it is taken to do anything.
- **A wait matters if something that matters can come after it.** Between two steps others may run. That is a difference for a counter that is read before and written after. It is none for the last step of a function.
- **The time of a timer** does not matter for what is kept, only for what is done outside. What the timer does matters.

## The library of a language

`list.append`, `ArrayList.add` and `Array.push` are the same thing. [`link.js`](../languages/link.js) has 45 kinds of it, each with a few steps in the form, and a language has a table that says which name is which (`"append": "add/2"`). What the system does is a table as well: what it `reads` and `writes`, whether it can fail, and whether it keeps what it is given. A name that is in no table may do anything, so a gap makes updates wait and does not let wrong ones in. A wrong line in a table can.

Scala's own library was followed at first, like any other bytecode. It is so large and so generic that the answer was always no. Now it has a table.

## To add a language

1. **A translator.** Take the output of a compiler if there is one that keeps classes and fields. Write `{ roles, fns, vars, asks, … }` as [`link.js`](../languages/link.js) says at the top. Emit `lost` for all that is not done yet, and begin with little.
2. **A table** for the library.
3. **The shop.** Write [the small server](../languages/test/shop/shop.js) in the language, and its edits in [`languages/test/edits/`](../languages/test/edits). The same edits exist for each language, and the answers have to be the same: 13 that go in live, and 16 that must not ([cases.js](../languages/test/cases.js)).
4. **A host** with the four duties that [the engine](../engine/README.md) lists, and an entry in [`langs.js`](../languages/test/langs.js). Then the server test runs.

If step 3 needs a change in the core, that change is for all languages. So far it was, each time.

## What is taken as given

If one of these is not so, an update could be wrong. They are tested at most, and not proven.

- **The translator and the tables are right.** The proofs begin at the map.
- **Errors that nobody expects** (no memory, a missing method) are not considered. Those that are thrown and those that the tables name are.
- **The program that runs did start.** Its first lines did not fail.
- **Locks** do not count as something that is kept.
- **Code that runs when a class is first used** (Java) counts as part of the start.
- **Work that nobody waits for** is analysed as if it ran where it was begun.
- **Saved files** are as with any update: the new version has to be able to read what the old one wrote.

## What does not work yet

- Python: generators, `async`, decorators and arguments without a fixed number are `lost`.
- JavaScript: generators, `arguments`, `eval` and classes that extend something of the system are `lost`.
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
