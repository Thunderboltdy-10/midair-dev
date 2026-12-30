# Trial: the Codex CLI, updated while it works

30 December 2026. OpenAI's Codex CLI (Rust, about 565 MB as a program with everything midair needs in it) was built twice, 0.179.0 and 0.180.0, in a folder of its own. The old one was started, given work, and turned into the new one in the middle of it. The installed Codex was not used.

## Result

| | |
|---|---|
| Short jobs (five or more commands) | 4 of 4 finished and closed cleanly, one of them under a debugger |
| Long job (`gpt-6-luna`, xhigh): a spreadsheet program with tests | Finished and closed cleanly. Updated after 1:45 of 6:47 minutes. Its 24 tests pass, and four calculations checked by hand are right |
| Pause | 42 to 316 ms |
| Functions that take over at once | 60,210 |
| Changed functions that wait for new data | 89,641 |
| Writing the update | about 3.5 minutes, 20.5 GB of memory at the peak |

One command failed in every short job. That was not the update: the model wrote wrong quotes itself, and did so in four runs without an update too.

## What it broke first, and the cause behind it

| Seen as | Cause | Now |
|---|---|---|
| Crash after a function was swapped for another with the same name | The compiler gives many things one name (`_::impl$0::deserialize::__Visitor`) | Such things are known by what is in them |
| "typed extension data stored an incompatible value" | The compiler gave 13 types another internal number, so data was not recognised | Every type both versions know keeps its old number |
| Memory damaged while closing | New code emptied an old map, with the new size of its items (1,088 bytes instead of 1,080). The pointer it gets says nothing about the items | A function also counts as knowing the types it was made for |

Each has a test in `test/rust.test.js`.

## Found afterwards

The comparison let some functions take over although they could be given old data of another shape through global data. That is fixed, and such functions now wait. This trial ran before the fix, so it may have contained unsafe switches. It has not been repeated.

## What this does not show

- One pair of versions, one update per run, Windows only.
- What exists keeps its old code if its shape changed, so a session that is already open is partly still the old version.
- The old numbers of types were put into the program file by a script, because this Codex was built before midair could do that itself. The tests cover midair's own way.
