# The engine for every language that is not JavaScript

How a language is added is in [docs/languages.md](../docs/languages.md).

One native library (Rust, with a small C interface) that does everything that does not depend on the language: the disk of an installation, signed
releases ([TUF](https://theupdateframework.io), with the `tough` library), when to look, the one that decides, and the counting of what is under way.
It decides nothing itself. It carries the same bytes of the [core](../core/README.md) that every other host loads, and asks it.

A language adds one small file that knows how code is replaced there. It has four things to do:

1. **Open** the installation, get the image of the version that starts, and run it.
2. Say **begin** before anything that was called from outside goes on, and **less** when it is over. `begin` comes back when it may go on. That is
   nearly always at once. Only while an update that it would notice is going in does it wait.
3. Ask for the **next** thing to be done, on a thread of its own, do it, and say that it **did**.
4. Nothing else. It keeps no lists and no state of updates.

| Function | |
|---|---|
| `midair_open(json)` | `dir` (of this installation), `first` (what came with the installer), `url`, and if need be `channel`, `role`, `every` and `patience` in milliseconds. Gives the version. |
| `midair_read(next, name)` | A file of the version that runs, or with `next` of the one that is being prepared. It was looked at again just before. |
| `midair_begin(name)` | A number for this piece of work, or -1 if nothing is counted any more. |
| `midair_more(job)`, `midair_less(job)` | One more or one less thing under way in it. |
| `midair_next()` | Waits. JSON: `do` is `load`, `convert`, `switch`, `retire` or `drop`, and `load` says by name what is new. Null when there will be no more. |
| `midair_did(attempt, deed, ok, why)` | After each of them. Everything that can go wrong has to go wrong in `load`, where nothing has been changed yet. |
| `midair_free(p)`, `midair_close()` | |

What is given back starts with 1 if it went well, then four bytes with the length, lowest first, then the bytes.

If the core cannot be asked, or work was counted wrongly, nothing is changed any more, nothing waits, and the program goes on as it is. `log` in the
directory of the installation says what happened: results and names of parts, and nothing of what anybody does.

**What is known.** Servers in Python, Java, Kotlin and Scala get signed updates while requests are on their way (`languages/test/server.test.js`). One `begin` with its end takes
about 50 µs, because the core is interpreted (`cargo run --release --example speed`).

**What is missing.** Several processes that are updated as one (the core can do it, and the desktop uses it, but this library only has one process so far).
