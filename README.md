# midair

Update running programs without stopping them. No restart, no maintenance window, no lost memory.

You release a new version. midair compares it with the last one, works out what has to change and in what order, and publishes a small signed update. Every running copy fetches it, switches in well under a millisecond, and carries on with its connections, sessions and variables intact.

**Status: working prototype.** Not published to npm, not used in production. See [what it cannot do](#what-it-cannot-do).

## Use it (TypeScript on Node)

```sh
npm install <path-to-this-folder>
npx midair init              # writes midair.json, a signing key and a notice in AGENTS.md
npx midair release 1.0.0
npx midair run               # start your program
# edit your code…
npx midair release           # running copies update themselves
```

The notice tells coding agents, in a few lines, that this program is updated while it runs and what to avoid. Everything else in your `AGENTS.md` stays as it is. Run `midair init` again to add or refresh it in an existing project; delete it if you do not want it.

Keep the `releases` folder: the next release is compared with it. Commit it, or store it where you build. Files that only tests use are left out.

## Use it (web page)

`midair init` finds the page and the TypeScript file it loads. Then:

1. Let the page load `/dist/start.js` instead of that file.
2. Serve the folders `dist` and `releases`. Do not let `start.js` and `releases/index.json` be cached.
3. Keep the folders of older versions in `dist` for as long as pages may still be open: such a page loads the rest of its files from there.

Open pages look for updates every 30 seconds (`"pollMs"`). Your code can listen without importing anything: `addEventListener('midair', (e) => { if (e.detail.type === 'updated') … })`. Workers started with `new Worker(new URL('./worker.ts', import.meta.url))` work too: new ones start with the new code. Pictures, styles, shaders and data files are not part of an update; your page has to load those again itself.

## What a release would do

`midair plan` shows it:

```
1.0.0 -> 1.1.0
  1. add             fullName
  2. switch together greet, badge, User (data)  [old calls finish on the old code]
  3. switch          tax  [any time]
```

When only you can know the answer, it asks, and writes a file with the types filled in:

```ts
export default {
  shapes: {
    'src/main.ts#User': {
      up(old: { name: string }) { const [first, last] = old.name.split(' '); return { first, last }; },
      // Optional: lets unfinished old work and new work share the same values, so nothing waits.
      down(now: { first: string; last: string }) { return { name: `${now.first} ${now.last}` }; },
    },
  },
};
```

Other answers: `meaning`, `saved`, `services`, `outside`, `contract` and `wire` (see below), `vars` (starting value for a new variable inside a running closure), `state` (`'keep'` or a function; for a renamed variable `{ from: 'src/main.ts#total', up: (live) => … }`, or `'new'` to start afresh), `effects` (`'run'` or `'skip'`), `allow` (closures you know are not running).

Questions are for you, the developer, in the terminal, before anything is published. Users of your program never see them. To never be asked, set `"questions": false` in `midair.json`. Whatever midair is not sure of is then published without going live: running programs keep the version they have, and use the new one when they next start. Later releases wait for that start too.

### What needs no answer

- **New fields** that start empty (`[]`, `{}`, `0`, `false`, `''`, `null`): old objects get them. In a class, any starting value will do, because every object gets the same one. Anything else is asked about, and the question says what new objects start with.
- **Another name for the same field**, method, or variable, also `_count` becoming `#count` or a field becoming a getter and setter: midair puts the old name back, and if the code then reads exactly as before, the value moves along. If it only looks like a rename, it asks.
- **Objects without a class**: `return { add() {…} }` gets the functions that new ones have, with the variables of the call that made it. Data whose type has no name, such as `Map<string, { hits: number }>`, is treated like any other.
- **Enums** whose members were moved around: stored numbers are changed to match. A member that is gone is asked about.
- **Constants** are replaced. If other code may hold on to a constant object, it stays the same object with new contents.

### Things that cannot be converted

Some objects cannot be turned into new ones: a drawing layer with programs on the graphics card, an open connection, a view of another library. Let the program build them again:

```ts
renew: ['src/render/**']   // files, * and ** allowed
```

These files are loaded afresh, next to the old ones. What they made before keeps running on its old code, and nothing in it is converted. After the update, build the new objects and swap them in when they are ready. The `updated` event lists the files in `renewed`. midair refuses the release if an old part would trip over something that changed around it. Take back what the old objects have put elsewhere (entries in a list or register, event listeners), or it is there twice: midair cannot see that.

### When a value changes its meaning

`price` goes from euros to cents. Its type is still `number`, so nothing looks wrong, but every price already in memory is now read as a hundredth of what it was. midair compares what the code does with each stored value before and after:

- **The code proves it** (`price * 100` is stored, `price / 100` is shown): old values are converted, in the same instant as the code. `midair plan` prints `converts stored values: …`. This also covers offsets, renamed codes (`'open'` to `'OPEN'`) and yes/no swaps.
- **There is no formula**, for example `score` used to count clicks and is now a rating: midair lets the new code work it out again if the object still holds what that takes. Otherwise old objects keep their old value and stay with the old code, as long as no code mixes them with new ones. `midair plan` says which.
- **It looks like a change, but the code does not add up**, for example because one place was forgotten: the release waits, and names the places that do not fit. Answer `'same'`, `'new'` if it now means something unrelated, or give a function:
  ```ts
  meaning: { 'src/main.ts#Item.price': (old: number) => old * 100 }
  ```
- **Old and new objects could not be told apart**, for example because a library makes them: the release is refused. Use a new field name, or say what the library returns with `outside: { name: 'new' | 'kept' }`.

In Python midair notices, but never converts: it asks you for a new name, or for `meaning = {'app#Item.price': 'same'}`.

`midair release --rehearse` first tries the update on a real running copy of the previous release. This **starts your program**, so point it at test services with `"rehearse": { "env": { … }, "check": "midair/check.js" }` in `midair.json`.

### Data that is saved

A price saved last month is still in euros after your program moves to cents. midair leaves everything that is saved in the form it was first saved in, and converts it on the way in and out. No migration runs, and old and new copies of your program can use the same database at the same time.

This works on its own for files, `localStorage` and IndexedDB. For databases, caches and queues midair asks once, because you may have converted the data yourself:

```ts
saved: { 'Item in pg': 'kept' }   // or 'new' if you converted what is saved there
```

- **What it follows:** JSON, whole rows, single columns, query parameters, and numbers or codes in lines of text. It knows `node:fs`, `node:sqlite` and common packages such as `pg`, `mysql2`, `better-sqlite3`, `mongodb`, `ioredis`, `redis`, `bullmq`. Name others in `midair.json`: `"stores": ["my-db"]`.
- **What it cannot follow, it asks about**, for example a helper that saves `unknown[]`.
- **Amounts written into a query** (`WHERE price > 1000`) are not converted. They have to be in the form that is saved. midair asks when such a query is new or changed.
- **Other programs that read the same data** see the old form, as before.
- **Whole-number columns** can refuse a converted value: 450 cents is 4.5 in a column that was made for euros.
- **Without a formula** (see above) nothing can be converted on the way. Convert the data yourself and answer `'new'`, or use a new name.

The history is kept in `releases/data.json`. Keep that file: without it, midair no longer knows which form is saved. `"contract": false` in `midair.json` switches all of this off.

### Outside services

A payment provider does not change when your program does. If prices move to cents, it still wants euros, and what it sends back is still in euros. midair notices when a release would send something else (700 instead of 7), and asks once for each service:

```ts
services: { 'api.pay.com': 'kept' }   // midair converts what is sent and what comes back
```

Say `'new'` only if that side changes at the same moment as your program.

- **What counts as outside:** addresses in `fetch`, `axios` and similar packages, common SDKs such as `stripe`, and `requests`: whoever calls your own server (Express, Fastify, Koa, Hono, Next, plain Node). Name others in `midair.json`: `"services": ["my-sdk"]`. An unknown package that is handed a changed type only gets a note.
- **Replies that arrive after an update**, such as webhooks, are converted too. Code that was already waiting for a reply finishes on the version that asked.
- **A changed calculation in what you send** is asked about, even if nothing else changed. If it was intended, say `'new'`.
- **After `'new'`**, a late reply to an older request is read as the new form. midair cannot tell the two apart.
- **If they change something without telling you**, midair cannot know.

### An app and its server

They are never updated at the same moment, so for a while one of them thinks in euros and the other in cents. Give them a shared file, in the `midair.json` of each:

```json
"contract": "../shop.contract.json"
```

Commit that file. The first release of each program registers it there; change nothing in the shared data until all of them have. From then on every release records what changed in the data they exchange, and the newer program converts for the older one, in both directions. Your code stays as it is, and programs you have not updated keep working. `midair plan` prints `shared data: shop:1 -> shop:2`, and `midair contract` shows who is where.

- **Release them in any order.** The second program to make the same change needs no second answer.
- **When there is no way back**, midair asks. Give `contract: { Item: { down: (now) => … } }`, or `'drop'` to stop serving programs from before this change. Those then get an error with code `MIDAIR_UPDATE`, never a wrong value, and look for an update at once.
- **When it cannot follow your data**, for example because a library may or may not send it, it asks once under `wire` and remembers the answer.
- **Outside services** do not know this file. midair asks once whether an address is one of your programs (`wire: { 'api.pay.com': 'shared' }`) or not (`'service'`). It cannot ask when the address comes from a setting, and then takes it for one of yours. List such a setting by name: `"services": ["PAY_URL"]`.
- `midair contract drop 5` stops supporting everything older than `shop:5`.

The same type must have the same name in both programs. This covers JSON between TypeScript programs (`JSON.parse`, `JSON.stringify`, `fetch`, `res.json`, sockets), not query strings, form data, or Python. A type checker such as zod sees the message before it is converted, so say what the data is first (`as Item`). Converting a list of 200 items takes about half a millisecond; when nothing differs the cost is a few percent.

## How it works

- **Build.** Your source is compiled so each function has a slot, checked with one comparison per call. Functions created while running also get an accessor for their variables, so newer code can use them.
- **Plan.** The planner is shared by every language. See [PROTOCOL.md](PROTOCOL.md).
- **Switch.** New code is loaded beside the old, then each linked group's slots are filled inside one task. Async work that began earlier keeps its old code until it finishes; endless loops move over at each turn. If data changed and the code using it is never idle, new calls to it are held for a moment, up to a second at a time, until the ones in progress are done.
- **Data** is converted the first time it is touched, so there is no scan and no freeze.
- **Restarting** starts the newest version received.

Listen in from your code: `import live from 'midair'; live.on((e) => …)` with `updated`, `failed`, `waiting`, `restart-required`, `error`. `live.rollback()` undoes the last update if it changed code only.

## Several servers at once

`midair serve` hosts releases. With `"fleet": { "url": "http://…", "name": "eu" }` in `midair.json`, all members prepare, then switch together; if one cannot, none do. Set `MIDAIR_FLEET_TOKEN` on both sides.

The layout of a database is not covered: add new columns before the release, remove old ones after it.

## Other targets

- **React**: set `"jsxImportSource": "midair/react"` and render `live(() => <App />)`. State survives; a component whose list of hooks changed starts fresh.
- **Python** (3.11 and 3.14 tested): `"language": "python"` in `midair.json`, then `midair release`. In the program, `midair.live('1.0.0')` and `midair.watch('releases')`. Unchanged programs pay nothing. Put answers in `midair/<version>.py` as `shapes`, `state`, `effects` and `meaning`. Pass `verify=midair.verifier(public_key)` to check signatures (needs `cryptography`); **without it, updates are not verified**.
- **Native code** (`native/`, Rust, Windows x64): rewrites the machine code of running functions. This is the engine only: you say which functions to replace. It is not connected to the planner.

## The factory: languages without hand-written parts

Being built. `factory/languages.json` says where a language's own source is and how it is built, never how it works. `node factory/build.js lua` then

1. builds the language with its own build files, with `factory/bin/cc` in place of the compiler, which keeps the whole program in LLVM form as well;
2. reads that (`rust/read/src/ir.rs`). One set of rules (`rules.rs`) says what each step does. To check the rules, the language runs on them (`run.rs`) and has to pass its own tests;
3. watches it run its own tests while every value carries where it was read from (`find.rs`). That shows how a held function leads to its code, and so which field to replace;
4. lists every step in the interpreter that could ever read that field, and which ones do so while a call is running;
5. writes a pack (`factory/packs`) and tries it: a function held by a running program is replaced, and has to go on with the state it had.

Then `node factory/live.js lua` makes the interpreter that people would run. It is the language's own, compiled at full speed, with a few doors in it: places where midair can come in (`doors.rs` finds them, `rust/inside` is what they open to). When a file is saved, the interpreter loads it once more with its own code, midair compares the two versions function by function, and the ones that changed are replaced wherever they are held. Functions that are running finish first. What the program has in memory stays.

### What the instructions of a language mean

`rust/read/src/follow.rs` carries out an interpreter's own steps with unknowns in place of numbers, by the same rules that run whole programs. What comes out holds for every number at once: for each kind of instruction, which slots of the running function it reads and writes, how long it is and where it can go on. Then real programs are run, and every single step is held against that.

| | Lua | Wren | QuickJS | Python |
|---|---|---|---|---|
| Kinds of instructions | 83 | 77 | 256 | 256 |
| Of those, with a step that has no rule | 0 | 0 | 0 | 0 |
| Instructions held against it (kinds that ran) | 488,499 (81) | 39,808 (48) | 7,824 (142) | 301,447 (157) |
| Went somewhere else than worked out | 0 | 0 | 0 | 0 |

This is tested, not proven: slots can be used through a pointer that something else holds, and how far a function goes from a place in memory that it is given is what real programs show. The next part is what replaces such tests step by step.

### Proof that nothing was missed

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

### Main loops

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

`proofs/Promise.lean` states the promise (every piece of work sees one version of the program, never a mix) and proves that the rules for swap and keep hold it, for any program and any order of events. `proofs/Map.lean` is about the maps, as said above. The packs are not used by the rest of midair yet, and nothing ties the code that makes an update to `Promise.lean` yet.

## What it cannot do

- Update Node, Python, native modules, or code inside npm packages. An upgraded package makes the release "restart required".
- Find again what is stored under a name that is worked out differently now (`notes[this.key()]`, when `key` changed). `midair plan` points out such places.
- Notice every change of *meaning*. It reads your code, so it cannot see one that is not in it: a server that starts sending cents while your code stays the same. It can also miss one when values pass through `any`, or through Python code that looks names up while running. If in doubt, use a new field name: that is always safe.
- Turn a method into a field that holds a function, or back.
- Change a class's base class, decorated classes, or TypeScript namespaces.
- See inside values typed `any`: unchanged code that copies such an object whole may see old fields until it is touched.
- Follow saved data through an ORM (Prisma, Drizzle, TypeORM). This is untested, so convert the data yourself or use a new name.
- Undo an update that changed data.
- Guarantee that every old closure can move on. When one cannot, the plan says so, and blocks the release if it would break.
- Python: change the type of an attribute (use a new name), or update the files on disk.

## Tests

```sh
npm test                      # TypeScript, React, browser, fleets, saved and shared data, Python
cd native && cargo test       # native
node bench/overhead.js        # cost of being updatable
node bench/wire.js            # cost of a contract, per message
```
