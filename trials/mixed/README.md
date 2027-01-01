# One save, two versions

`node mixed.js` tries every order in which a save, its reply and an update can happen, between a window and the program behind it. Version A sends 7 seconds, version B sends 7,000 milliseconds, and each writer understands its own sender. The store always means milliseconds.

| How the two halves change | Shortest schedule that goes wrong |
|---|---|
| Each when it hears of it | save, writer becomes B, deliver: **7** is stored instead of 7000 |
| Both in the same instant | save, both become B, deliver: **7** again |
| Nothing new starts, what is under way ends, then both | none in all 33 states, and B is always reached |

**What it decided.** Being ready at the same time is not enough, even if the change itself takes no time at all. What is under way has to be counted across processes, replies included. The [shared core](../../core/README.md) does that, and the same schedules are run against it.
