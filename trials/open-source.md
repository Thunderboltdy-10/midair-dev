# Trial: midair on open-source projects

Real commits of real projects, each turned into a live update of a running copy of the commit before. The project's own tests then say whether the updated copy is as good as a fresh start. `trials/replay/` holds the scripts.

Two kinds of runs:

- **Planning only:** can this commit go live without asking anything? 11 projects.
- **With behaviour:** the update really lands, before the tests and also *in the middle of* each test that has more than one step. 10 projects.

## Results

| | |
|---|---|
| Commits that go live without a question | **189 of 203** (93%). At the start of this trial it was 340 of 394 (86%), over a longer list of commits |
| Updates that really landed | 42 of 45 commits; the other 3 were asked about or refused beforehand |
| Test results compared with a fresh start | 7,372. **1 differs**: a stopwatch test in valtio that allows 0.1 ms and took 0.107 ms, on a busy computer |
| Tests with the update in the middle | 3,408. **9 differ**, all for the one reason below |
| Switching | 0.09 ms in the middle, 1.4 ms at worst |
| Whole update, in the background | 3.4 ms in the middle, 32 ms at worst |

The largest project was about 17,500 lines (hono). Runs were cut off by time, so not every project got the same number of commits. The counts come from the last run of each project; the fixes that followed were checked with all of midair's own tests (286) and new cases for each.

**The one that differs:** chess.js stores comments under the text of a position, and the commit changed how that text is written. Comments from before the update are then not found. midair cannot know which text the old one would be now. It says so in the plan, but does not stop the release.

**The 14 that are asked about** are real questions: a new field only the author can fill in, a variable that holds something else now, removed top-level code, or old code that has to stay and would call something that changed.

## What was wrong, and the cause behind it

| Seen as | Cause | Now |
|---|---|---|
| Objects from a function lacked new methods; reordered enums, renamed fields and fields turned into accessors lost their value, silently | midair only understood types with a name, and compared types as text | Types are data. Objects written down on the spot, enums, renames and constants are followed |
| `return { n, tags: [] }`: old objects had no `tags`, silently | The same, for data without functions | Such data has an identity of its own |
| `return price * 100` turned into `return price`: old prices were a hundredth, silently. With named types too | A value that is only handed on was never compared | It is, wherever the other version does something with it |
| jotai: "readAtomState is not a function" after an update | Only calls by name counted. This one went through a list of functions | Calls through data are followed. The release is refused if old code would make one |
| jotai: an update could never land | midair opens files that were not needed yet. One needed a package that is not installed | Such a part is left alone |
| A field named `toString` crashed the comparison or was missed | Every JavaScript object seems to have one | Only real fields count |
| immer: no commit went live | Names of symbols carry a number that changes each time | The number is left out |

## Speed of a release

Processor time on a laptop that was doing other things as well. "TypeScript" is what the compiler itself needs to read and check the project.

| Project | Lines | TypeScript | midair |
|---|---|---|---|
| immer | 2,700 | 2.5 s | 0.9 s |
| h3 | 14,800 | 3.3 s | 3.9 s |
| hono | 17,500 | 5.3 s | 5.1 s |
| xstate | large types | 13.2 s | 7.2 s |

midair's part was about 11 s for xstate alone before this trial.

In the running program, a call through midair costs about 3 billionths of a second more than a plain one. Creating a function while running costs about 20 billionths more.
