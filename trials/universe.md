# Trial: midair on Universe

A real app, not a sample: 272 TypeScript files, about 16,000 long lines of 3D maths and WebGPU, no build step of its own. The update goes from the version before a big change to the newest one: 113 files, +1,872 / −543 lines, including new shaders and new kinds of graphics-card programs.

Worked through as a developer would: README, `midair init`, `midair release`, and fixing what gets in the way. Everything happened in a copy; the real project folder was only read.

## Diary

| # | What got in the way | What happened with it |
|---|---|---|
| 1 | The first release ran over 4 minutes without printing anything, and would have taken 20 or more | Long calculations are followed less far, repeated work is remembered: about 1 minute. It now says what it is doing |
| 2 | `init` wrote `src/main.ts` as the entry file. There is no such file, and `release` did not mind | `init` looks at the web page and the usual places; `release` refuses an entry that does not exist |
| 3 | `init` did not see that this is a web page, and the README explained only Node | It sees it, sets `"host": "browser"` and says what to change in the page. README section added |
| 4 | A page needed an import map and midair's own files on the server | Every build brings them along. The page loads one file: `/dist/start.js` |
| 5 | Nobody said whether to keep the `releases` folder | `init` says so |
| 6 | Test files were part of the release, and a running page would have loaded them | Tests, and what only tests use, are left out |
| 7 | `import live from 'midair'`, straight from the README, is a type error in strict TypeScript | Types added |
| 8 | A build replaced the files of the version before it. A page that is still open and loads a part later would have got the new part into the old program | Every version has a folder of its own |
| 9 | Files named only while running (`import(path)`) and workers (`new URL('./worker.ts', import.meta.url)`) did not work in an update | Both work. New workers start with the new code |
| 10 | The record of one release was 44 MB | Compressed: 1.5 MB |
| 11 | Comparing the versions crashed on a getter that is part of a loop | Fixed |
| 12 | Comparing took over 3 minutes | About half a minute |
| 13 | **189 questions**, 166 of them "did this value change its meaning?" In a big change nearly everything is connected to something that changed | It asks only if a value itself is treated differently somewhere. 2 were left, and every planted change in the tests is still found |
| 14 | 21 questions of the kind "how do existing objects get their graphics-card programs?" There is no good answer to that | New answer `renew`: those files are loaded afresh next to the old ones, old objects keep their old code, and the program builds new ones and swaps them |
| 15 | A worker file that is new in the update counted as part of the page | Workers are programs of their own |
| 16 | The first live try was refused by the running page: it had an older midair inside than the update expected. It kept running, untouched | `release` says so beforehand, and an update names the level it needs |
| 17 | The second live try was refused as well: the starting value of a new file needed a function of another new file that came later. The page kept running, untouched | New files go in first, complete, in the order in which they load |
| 18 | The third live try worked, and looked right. Counting the names showed 61,265 places instead of 33,959: the rebuilt layers had registered their places a second time | The app now notes what each layer registers and listens to, and takes it back at the swap. midair cannot see this, so the README says it |
| 19 | One entry (the Local Group) was missing after the rebuild: the app registers it only if something does not exist yet | One line changed in the app |
| 20 | Every rebuild kept about 165 MB of the layers before it | Two references in the app's own swap code removed. Found only by building three times in a row |
| 21 | The page heard dozens of internal `drained` events for one update | They stay inside |
| 22 | Three functions of the user interface stay on their old code until a restart, because they need values that the running copies never kept | The release says so beforehand. Not solved |
| 23 | A release takes 1.5 to 3 minutes | Not solved. Fine for a release, too slow for trying things out |
| 24 | Not from Universe, but found by running all tests again and again next to it: on a busy computer, a program that is never idle could wait 7 to 17 seconds for one update | The long wait happens only once now. Worst case in the test: 6.6 instead of 10.8 seconds |
| 25 | Also found that way, and worse: in a Python program on a busy computer, running code could see half an update. It took one run in many | The switch no longer depends on being fast: new calls wait first, then midair looks for running old code, then it switches. A test pauses it at the worst moments on purpose; the old version fails that every time |

Without `renew`, this update could not have gone live. It needed about 35 lines in the app: build the layers again unseen, swap them, take back what the old ones registered. That is the real cost for an app that keeps its programs on a graphics card, and an update of ordinary code does not need it.

## Results

Measured from outside, in Chrome without a window, on a computer that was also doing other things.

| Question | Answer |
|---|---|
| Is the updated page really the new version? | Yes. Five views (three galaxies, two nebulae) match a fresh start of the new version as closely as two fresh starts match each other. The old version differs in 6 to 17 % of the pixels in the three galaxies |
| Was anything lost? | No. Place, direction, time and settings are the same before and after. All 33,959 names of a fresh start are there, plus one that the app itself loses on a normal start (see below) |
| How long is the switch? | 5 to 14 ms of work in total, spread over 23 steps |
| How long until everything is new? | The code about 10 to 15 s after the deploy, most of it waiting for the next check. All drawing parts 15 to 26 s after that |
| Does it stutter? | A little. The slowest picture took 71 to 92 ms around the switch and 79 to 129 ms while the drawing parts were rebuilt. Normal is 8 ms, with single ones of 20 to 30 ms. A normal start has pauses of over 2 s |
| In the middle of a flight, with time running? | Works. The clock never ran backwards, and the person and the ship, first loaded after the update, were the new ones |
| What does midair cost the rest of the time? | Not measurable: 121 pictures per second with and without it (three runs each, in turn), the same time on the graphics card, 6 MB more memory |
| Memory after an update? | 490 MB. A fresh start needs about 220 MB. It does not grow with further rebuilds (495 MB) |
| Failed updates | Two of the live tries. Both times the page went on with the old version, untouched |

Both versions used today's large data files, because those are not kept in git. The live runs were made before the last change to how long midair waits for a program that is never idle (24); the tests cover that one.

Not tried: other browsers, phones, a visible window, a person or ship in use at the moment of the update, several releases in a row with real changes.

Found in the app on the way: the newest version no longer has "Jet of 3C 273" in its search. The entry was only made if the black holes loaded before the galaxies, and since the big change they did not. Fixed in Universe afterwards (`7e90b63`).

The code added to the app is not part of this repository.
