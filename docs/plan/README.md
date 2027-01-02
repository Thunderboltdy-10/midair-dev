# Midair implementation plan

**Start here.** Build a shared live-update protocol first. Prove it against an installed desktop app early. This is a work plan. It began from [c2157d8](https://github.com/Thunderboltdy-10/midair-dev/tree/c2157d8), which has prototypes and model proofs. What has been reached since is under [where it stands](#where-it-stands).

**First user outcome.** Open an installed editor normally. While typing and saving, receive one signed release that changes the open window and background behavior. Keep the same session, edits, undo, focus and connection, and save exactly once. Later launch offline into the new version. No special command, input log, prompts, reload or restart to activate.

## Work in this order

| Step | Build and demonstrate before expanding scope |
|---|---|
| 0 · Expose the risk | [Delay a save](verification.md#first-experiment) between two participants. Reproduce a mixed result under deliberately independent switching. Keep the smallest failing schedule. |
| 1 · Shared core | Implement the [contract](protocol.md) as a deterministic planner, checker and transition function. Drive it with two in-memory participants, a controllable clock and storage faults. Start the Lean model here. Demonstrate progress for a supported case and safety on refusal. |
| 2 · Real delivery | Connect the same core to one [signed release and durable loader](delivery.md). Exercise two real processes and offline recovery. Try packaging with normal security controls before investing further in integration. |
| 3 · Installed desktop | Meet the [desktop acceptance criteria](delivery.md#installed-desktop-milestone) on one real installation first. Repeat on Windows, macOS and Linux, distinguishing each CPU and channel. |
| 4 · Reliability and proof | Tie build and device checks to runtime behavior, inject failures, test repeated updates and measure long sessions. Use a second independently written desktop app. |
| 5 · Breadth | [Freeze the interface](research.md#portability) and test an unseen language, then a different runtime. Exercise a server request and a live web tab. Expand supported edits based on measured misses. |

**Begin with steps 0 and 1.** Run the experiment, then implement the smallest real path from two build descriptions to one checked decision. Continue into subsequent steps when their dependencies are ready. Keep detailed category work behind the shared contract.

## Where it stands

| Step | State |
|---|---|
| 0 · Expose the risk | **Done.** [The experiment](../../trials/mixed/README.md) gives a mixed result even when both sides are ready at the same time. |
| 1 · Shared core | **Done, and proven** for the functions that are shipped. [What is and is not proven](../../core/README.md). |
| 2 · Real delivery | **Works, tested.** Signed releases with TUF, a decision on the disk that survives a stop at each step. |
| 3 · Installed desktop | **Works** with an installer on Linux, Windows and macOS, each on both kinds of processor ([run](https://github.com/Thunderboltdy-10/midair-dev/actions/runs/53200358547), at 8f43213). |
| 4 · Reliability and proof | **Begun.** The background can die before an update. A hundred updates in a row leave nothing behind ([test](../../test/binding/many.test.js)). [A second application](../../test/desktop/todo.js), TodoMVC with React as others have written it, is installed and updated twice on Linux x64. Runs over days are not part of the plan. |
| 5 · Breadth | **Begun.** Servers in Python, Java, Kotlin, Scala and JavaScript, and pages in a browser, get signed updates while they are used. All languages share one analysis, written in Lean ([how](../languages.md)). |

The installed run is [one program for all systems](../../test/desktop/installed.js). Somebody types and saves through the keyboard of the system. A release that cannot follow changes nothing. Another one comes while a save is stuck: it waits, typing goes on, and it goes in when the save is over (the stuck save is only tried on Linux and macOS). Window and background then behave in the new way, in the same processes, with the same connection, every key and each save once. Undo still works, and the next start without a network is the new version.

What this does not show: the applications are signed with test keys and not for any store, notarization is not tried, the user of the build machines on Windows and macOS has more rights than most, and the editor was written for this.

**The second application** has one line more than its authors wrote, which puts the list into the title of the window, so that it can be seen from outside. Somebody writes one thing after another while an update comes. Another update comes when half a word is written, and the word goes on. This run found two mistakes that no test had: a `title` in a list was taken for the title of the page, and React did not show a part anew when nothing above it had changed. The updates themselves were written for the test. Since 2023 its authors have changed the code of this application three times. One of these changes makes no difference to the built program, and the other two would have to wait for the next start: a field that got another attribute, and a larger rewrite.

**Known limits.** One window. Only releases whose kept data means the same ([what that allows](../javascript.md#when-an-update-can-go-in-live)). [React](../javascript.md#react) works with function components only.

**Servers.** [One test for all languages](../../languages/test/server.test.js): four people ask all the time, two of them for answers that take a while. Three updates come, and the last takes back what the others brought. Each answer is from one version, nothing is counted twice or forgotten, and the process stays the same. The analysis gives the same answer in all five languages, for 13 edits that may go in and for 16 that must not. It does so for Ruby as well, which has no host yet and so is not updated while it runs.

**Pages.** [A board and TodoMVC with React](../../test/web/page.test.js) are open in Chromium, Firefox and WebKit and get two releases each while somebody types. A piece of code that is not what was signed is not run.

**Histories.** Every commit of a game and of an editor that others have written was built and compared with the one before. 2048: of 76, 19 make no difference, 7 could go in live, 49 wait for the next start, and one could not be read. ZenPen: of 86, 60, 11 and 15. Most that wait change HTML or styles, or what is kept. One more rule was tried, that an update may go in if what is kept *could* have come out like that. It would have gained about 10 of 66, and is a guess about what the developer means, so it was left out.

**Tables and ways.** What is known of each library is [checked against the language itself](../languages.md#tables-are-checked-against-the-language), more than 4900 calls, and more than 650 small programs try every way from the code to one number that is kept. Pages and desktop applications use the same analysis as the servers.

## Directions

Decided on 2027-01-02, after it became clear that finding out by testing what each library does does not come to an end.

1. **Libraries from what languages publish, not from testing.** Ruby's RBS, Python's typeshed and TypeScript's definitions are read into [one short form](../languages.md#where-tables-will-come-from), and the shared code makes steps from it. What they leave open is taken to happen. Tables by hand stay where it pays to know more. A name that nobody describes is still refused.
2. **One translator for machines with a stack.** The bytecode of Java and of Ruby is read by two programs that have much in common. What they share becomes one, and a language adds a list of what its instructions do. .NET and PHP should then need little more than that list. C, C++, Rust, Go and Swift come over WebAssembly or LLVM. About seven readers would cover nearly all languages in use.
3. **Frameworks.** Common ones for servers come right after that, because few servers do without: Express, Flask, Django, FastAPI, Spring, Rails. Then Vue, Svelte and Angular.
4. **Fewer tests by hand.** A change runs the tests of what it touches. The whole set, which takes ten minutes, runs in GitHub Actions. Tests check samples. They are not how we find out what there is.
5. **Proof of the analysis.** The rules of the planner, the check and the coordination are proven. The part that makes the map from a program is not, and it is where a mistake would do most harm.

**Three things cannot be taken from a compiler:** what each of its instructions means, which is written down once for each family; what functions in native code do; and how code is replaced while it runs, which is different in each runtime.

**Next, in this order:** signatures for Ruby, Ruby's host and its server test, the shared translator, frameworks for servers, .NET. After that: HTML and styles that change live, several processes of one server, several windows, the proof of the analysis, and signing for stores.

## When the core is ready for its first host

- Two build maps and a capability description yield the same plan regardless of input order. Drop a required edge from the plan and the checker catches it. Supply an unknown capability and the planner defers.
- Two simulated roles use the same commands and guards that the first real host will use. Run [C1–C7](verification.md#core-cases) without a browser or app-specific branches. A delayed reply cannot disappear between counting and activation.
- The first Lean result names the invariant, modeled transitions and assumptions. Keep unproved implementation gaps visible. The test driver has a short, documented command.

## Working rules

- Evaluate existing code against the invariants. Reuse it, adapt it or replace it with evidence. Preserve prior experiments. The [research record](research.md) covers alternatives, known limits, prior art and adoption.
- Keep production free of input recording and replay. No separate updater per language, app-specific decisions in the core or guesses about unknown state. Defer automatically when safety is unclear. Count deferrals against coverage.
- Use [focused tests and GitHub Actions](verification.md#execution-budget). Commit coherent increments. Keep private keys, personal details and machine paths out of this public repo.
- Update this page at each milestone with the tested commit, checks, result, limits and next unblocked task. Label proposals, experiments, installed results and proofs separately. Keep counterexamples. Get agreement before changing direction.
