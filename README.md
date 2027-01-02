# Midair

Midair aims to deliver signed application updates while people keep working. Developers embed a package at build time. Users open the app normally. Their open window, unsaved edits and connections should survive an update without an input history.

**Experimental.** An installed Electron editor changes its window and background logic while someone types and saves. A second app, React TodoMVC, takes two test updates, one halfway through a word. Both run in the [desktop tests](docs/plan/README.md#where-it-stands) on Linux, Windows and macOS. These use test keys and one window. Changes that would reinterpret existing state wait for the next launch.

**[Start with the plan and current evidence](docs/plan/README.md)** · [Shared protocol](docs/plan/protocol.md) · [Verification](docs/plan/verification.md)

- The [shared core](core/README.md) runs the Lean decision functions compiled to WebAssembly. Safety proofs depend on accurate program descriptions and hosts that track work correctly. Both still need verification.
- [Language support](docs/languages.md) explains how builds feed one analysis. [JavaScript and Electron](docs/javascript.md) describes the desktop and browser path.
- The [root package](package.json) still exports the original prototype under `src/`. The installed tests build from this checkout. A standalone package for the new path remains a product milestone.
- The [original in-place prototype](docs/typescript.md) implements parts of [protocol v1](PROTOCOL.md).
- The [language factory](docs/factory.md) explores generating runtime facts from interpreters.
- The [research record](docs/plan/research.md) separates earlier results from what the shipped package needs to establish.

## Replay prototype

> **Developer experiments with synthetic data only.** This separate prototype records incoming activity and replays it. Its language counts, performance and proofs apply to replay. It is excluded from the installed product.

<details>
<summary>Historical usage, experiments and limits</summary>

To try replay with a test program, put `midair` in front of its command.

```sh
midair node server.js
midair python3 -m myapp
midair ./my-server --port 8080
```

Now change one of its files, or build it anew. A moment later the new version is running, and it is as if it had been there all along.

**Status: working prototype.** Not used in production. What is missing is said [below](#what-it-cannot-do-yet).

## How it works

Midair stands between the program and whoever talks to it, and writes down everything that comes in. When a file that the program was made from changes:

1. The new version starts, out of sight, while the old one goes on serving.
2. It lives through everything that came in so far, in the same order, by the same clock, and with chance falling the same way. What the old one was told from outside, by a database say, it is told too: nobody outside is asked twice.
3. When it has come to where the old one is, it takes its place between one moment and the next. Connections stay open, and its own calls to others go on where they were.

So nothing is converted. If prices were kept in euros and are kept in cents now, every sale is worked out anew by the new version, from what was really typed in. Files that the program writes are its own in the same way: the new version writes them anew, out of sight, and they take the place of the old ones at the same moment.

If the new version does not work (it does not start, it ends, or it does not build), the old one goes on as it was, and midair says why.

There is nothing in midair about any language or framework. It deals with what every program does on every system: it reads and writes, waits, asks for the time and for chance, and talks to others. The functions that it listens at are the system's own. There is one library beside them: OpenSSL, which programs in most languages have their secrets from, and which makes its own chance from what the system gave it once.

## Install

It is built from source, with [Rust](https://rustup.rs):

```sh
git clone https://github.com/Thunderboltdy-10/midair-dev && cd midair-dev
(cd rust && cargo build --release -p midair-run -p midair-outside)     # on a Mac: sh rust/mac.sh
```

`rust/target/release/midair` is the program, and the library next to it (`libmidair_outside.so`, `.dylib` or `midair_outside.dll`) has to stay next to it. Put that folder in your `PATH`.

| | |
|---|---|
| Linux | x86-64 and ARM, also programs that bring no library of their own (Go, Zig) |
| macOS | Apple processors and Intel |
| Windows | x64 and ARM |

## Using it

Put `midair` in front of whatever starts your program: `midair npm start`, `midair make run`, `midair sh start.sh`. Everything that command starts belongs to the program.

- **Which files count.** The ones that the program, or anything it started, has read, and the program itself. There is nothing to list. Files that the program writes itself do not count.
- **Programs that have to be built.** Run what the build makes (`midair ./server`) and build it as always; the update comes when the new one is there. Or let the command build it (`midair go run .`).
- **Configuration files** count like any other file: change the port's settings or a template, and that is an update too.
- **Stopping it** is as without midair: Ctrl+C, or a signal, goes to the program.

There is nothing to set. These help to see what happens:

| Variable | |
|---|---|
| `MIDAIR_VERBOSE=1` | says what every update took, and what for |
| `MIDAIR_JOURNAL=<folder>` | writes down what came in and who got what, so that it can be proven that an update was right (see below) |
| `MIDAIR_CHANCE=<any text>` | the program's chance falls the same way each time it is run, to compare two runs |

### Trying a change in the replay prototype

To try a change in a program that runs under `midair`, save the file and look at the program: do not start it again. What midair says goes to the error output: `<files>: updated in …` when the new version is in front, or `the program goes on as it was. The new version did not work: …` and the reason. Nothing in the program has to be written in a special way, and data that is only in memory needs no conversion.

## What has been tried

- **Languages.** The same small shop in 42 of them or so, from C, Rust, Go and Zig to Python, Ruby, PHP, Java, C#, Haskell, Erlang and Julia (`test/again/run.js`), on Linux, macOS and Windows, on both kinds of processors. Which of them run on a machine depends on what is installed there.
- **Real programs, with the updates they really had.** Each is started at some commit, used, and brought to the next commits of its own history one after the other. Next to it runs one that had been the new version all along, and all answers have to be the same: PostgreSQL, Redis, nginx, HAProxy, Mosquitto (C), llama.cpp's server (C++), Vaultwarden, lldap, miniserve (Rust), Gogs, PocketBase, Miniflux, Memos (Go), Umami with Next.js, Node-RED, Etherpad, json-server (Node), Datasette, Healthchecks with Django, CTFd with Flask, Mealie with FastAPI (Python), Campfire with Rails (Ruby), Snipe-IT with Laravel, the demo of Symfony, Kanboard (PHP), Spring PetClinic (Java), BaGetter with ASP.NET (C#), LavinMQ (Crystal) and Convos (Perl). The development servers of Next.js and Vite took updates too; those were only tried by hand so far.

```sh
node test/again/run.js                       # every language that is installed
node test/again/history/run.js nginx 5       # five commits of nginx
```

## What is proven

Tests only show what was tried. So an update can be checked afterwards, by a program that is itself proven. `proofs/Life.lean` says in [Lean](https://lean-lang.org) what it means that an update was right, and that whatever its checker says yes to is so:

- The new version got everything that had come in, in the same order, as if it had been there all along, and nothing else.
- Everybody outside hears one version after the other, and never both in one answer.
- What the new version was told by others, such as a database, is what they had really answered back then. Only the version in front asks them anything, and nothing is asked twice.
- midair hangs up on somebody only when the version in front has, and when they have been told everything. Nobody is told anything after that.
- Everything the version in front prints is shown, in that order, and nothing that the other ones print.
- A name that midair changes on the way out or in always stands for one and the same thing.
- Where something else was put in the place of a name (a number for a session, say, that each version makes up for itself), it is a name that this version had really given.
- Until a new version takes over, it finds every file as it was before the program, or as it wrote it itself, and it writes only to a place of its own, never to where the files really are.
- Once it has taken over, every file is what it would be if only this version had ever been there.
- Whatever a new version gets from chance while it catches up is what the version before had got, or something that nobody had ever got, and that only when nothing was left of what was asked for at the same place and moment. No two who ask get the same.
- The time of the day that it is told is one that the version before had been told as well, or it lies between the last thing that had come in and the next one and does not go back. Only a thread that asks more than 32 times in between may be told something later.

`MIDAIR_JOURNAL` writes the record, and `test/again/proof.js` checks it, and checks that the same record with something made wrong in it is refused. What it takes as given: that midair writes down what it does, and that a program only knows what it gets. What is not in the proof yet: which files a program sees when it looks at what is in a directory, their dates and rights, clocks that only say how much time has passed, and the time in programs that ask the system without any library. Of a thread that asks for the time all the time, only some of the answers are.

There is a second part, about languages instead of updates: [a map of everything an interpreter can do](docs/factory.md), proven to miss nothing, for any language that is compiled with LLVM.

## What it cannot do yet

- **A long life takes longer to live through.** The new version goes through all that came in since the program was started. Waiting takes no time, but work does. On our machine, a small server in Node went through 120,000 things, from 40,000 visitors, in 9 seconds. Meanwhile the old version goes on serving.
- **Chance that comes from which thread was first.** Two runs of such a program differ without midair as well. On Windows, that is so for Java and its relatives and for Erlang and Elixir.
- **Calls to others that are locked** (with TLS, or a password that is asked anew each time) cannot be gone on with: the new version calls again.
- **Something new that is asked outside.** At its start, a new version may ask others something that the old one never asked, and that is really asked. In the middle of what came in later, it gets no answer, since the moment for it is long over; midair says so.
- **macOS**: programs that the system protects from being looked into, and programs without the system's library.
- **Windows**: 32-bit programs, named pipes, and programs that take chance or the time straight from the processor.
- Programs that leave whoever started them (`daemon`): let them run in the foreground.
- Changing how a database that others use, too, is laid out, is up to your program, as it is without midair.

## The rest of this repository

- `rust/run` is midair, `rust/outside` the library that stands between a program and its system, `test/again` what tries them.
- `proofs` are the proofs, `factory` and `rust/read` [the maps of languages](docs/factory.md).
- `src`, `python` and `native` are [the first midair](docs/typescript.md), which plans an update for TypeScript or Python and makes it inside the program.

</details>
