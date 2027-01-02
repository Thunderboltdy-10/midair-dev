# Midair implementation plan

**The test of success is an ordinary release reaching a person who never closes their app.** The developer adds Midair once. The user opens the application normally. A signed update changes the running behavior without losing a document, duplicating a save, dropping a connection, recording input or asking anyone a question.

Keep the shared [protocol](protocol.md) and in-place switch. A build describes the work and data it can affect. The installed core checks the release against the running version, waits for affected work across processes, and coordinates one decision. A busy app can retry. If a release is safe only on the next launch, stage it and count it as a missed live update.

[Current evidence](#where-it-stands) · [Agreed direction](#directions) · [Review recommendations](#what-to-measure-next) · [Fast checks](verification.md#current-entry-points)

## Where it stands

Reviewed at [fa5d0da](https://github.com/Thunderboltdy-10/midair-dev/tree/fa5d0da). The [original plan](https://github.com/Thunderboltdy-10/midair-dev/tree/47db1fe/docs/plan) began with the prototypes at c2157d8. The next product milestone is the [standalone package trial](delivery.md#standalone-package-trial). The next language experiment is [shared discovery](../languages.md#discover-by-build-format).

| Area | Evidence | Limit |
|---|---|---|
| Coordination | [Independent switching](../../trials/mixed/README.md) produced mixed results. The [Lean core](../../core/README.md) now checks plans and coordinates a switch. [Proof and compiled-byte checks](https://github.com/Thunderboltdy-10/midair-dev/actions/runs/53287243631) passed at 2a65be0, the last core change in this review. | Safety relies on accurate maps, accounting for all work, truthful device observations and a continuing coordinator. There is no general proof that a release will eventually activate. |
| Delivery | [Tests](../../test/binding/release.test.js) check TUF metadata, changed files, an incomplete signed plan, a skipped release and simulated storage failures. | [Recovery, trust and size limits](delivery.md#current-evidence-and-open-checks) still need attention. |
| Installed desktop | [All six installer jobs](https://github.com/Thunderboltdy-10/midair-dev/actions/runs/53290051717) passed for Linux, Windows and macOS on x64 and ARM64. Each runs the editor and React TodoMVC. | One window, test keys, a local HTTPS origin and a fixed Electron shell. Public distribution signing, notarization, endpoint policies and store acceptance remain open. |
| Long sessions | [200 updates](../../test/binding/many.test.js) with typing, saves and one connection. The test compares first and last core memory and checks estimated heap growth below 1 KiB per update. | Forced garbage collection, optimizations disabled, two heap minima. This cannot establish zero retained memory or weeks of uptime. |
| Servers | [One scenario](../../languages/test/server.test.js) exercises concurrent requests and three updates in JavaScript, Python, Java, Kotlin and Scala. [Linux x64 run](https://github.com/Thunderboltdy-10/midair-dev/actions/runs/53290051748/job/165032345762) at fa5d0da. | Small servers. Ruby has a translator and no live host. A translated example and a running update are different results. |
| Web | [The board and TodoMVC](../../test/web/page.test.js) receive releases during use in Chromium, Firefox and WebKit. [Reference run](https://github.com/Thunderboltdy-10/midair-dev/actions/runs/53290051875) at fa5d0da. | Each tab acts independently. HTML and stylesheet files stay fixed during live updates. |

### What the desktop tests observe

[The editor](../../test/desktop/installed.js) first recovers from a killed background process. During the later live update it checks process continuity, the connection count, ordered save numbers, the change in save format, text length, the title and undo. The deliberately blocked save runs on Linux and macOS. A voluntary offline relaunch verifies the new behavior persists. Equal length alone cannot establish equal contents. Add an exact comparison with the synthetic document, selection and undo state, including a same-length substitution that must fail.

[TodoMVC](../../test/desktop/todo.js) uses upstream React code with a title reporting the list for observation. Two test-authored changes go in, one while a word is unfinished. The exercise exposed a mistaken interpretation of `title` and missed React redraws. In the earlier inspection of three upstream changes, one left the built program unchanged and two required a new launch. Keep those results separate from the authored edits.

**Supported changes** preserve the meaning of retained state. Display logic or calculations can change when the build can account for their effects. Reinterpreting a stored counter, adding untracked listeners, changing hook order or replacing Electron itself falls outside this path. [JavaScript limits](../javascript.md#when-an-update-can-go-in-live) · [Design alternatives](research.md#alternative-mechanisms)

### What earlier histories tell us

| App | Called unchanged | Planner allowed | Next launch | Unreadable |
|---|---:|---:|---:|---:|
| 2048 | 19 | 7 | 49 | 1 |
| ZenPen | 60 | 11 | 15 | 0 |

The earlier comparison allowed **18 of 82 changes classified as different** across these two apps. That is a clue about what to investigate. It says nothing about how many patches were produced, installed or activated. It also excludes unchanged and unreadable cases. The [history tool needs repair](verification.md#release-history) before these numbers can serve as a baseline. Keep the stricter state rule. A value that *could* have occurred in the new version is insufficient evidence of the user's intent.

## Directions

**Finish one useful update through the package before expanding across server frameworks.** Keep the same in-place protocol, automatic safety checks and privacy boundary. The steps below are a recommended sequence. The Ruby experiment can proceed independently of the packaging work.

1. **Keep delivery moving.** Reproduce [a failed load hiding a later fix](protocol.md#keep-valid-releases-pending) with a controlled clock. Separate discovery from activation. [Check available routes at build time](delivery.md#find-a-safe-route-before-publication). Account for required releases across retries, outages and crashes. A next-launch fallback remains a missed live update.
2. **Prove the package is usable.** [Install a packed dependency](delivery.md#standalone-package-trial) in a clean Electron project. Correct an export and its preview during editing. Verify exactly what the user sees, what the app writes and which build actually runs. Use [short checks for long sessions](verification.md#short-checks-for-long-sessions).
3. **Measure real coverage.** [Repair the history comparison](verification.md#release-history). Select consecutive releases in advance. Count completed live updates over all selected changes, show the reasons for every miss and track time spent pending. Try the most frequent safe improvement on another app. If styles dominate, test a presentation-only change and a layout read that changes stored state.
4. **Reduce repeated language work.** In the existing Ruby experiment, [derive instruction inventories](../languages.md#what-can-already-be-extracted) and [import RBS declarations](../languages.md#first-experiment-with-ruby). Share stack translation with the JVM where the rules agree. Use probes to contradict assumptions, and [batch compiler work](verification.md#where-ci-time-goes). Preserve the existing readers until comparisons pass.

### Further scope

Keep the Ruby host and server test, shared translator, framework support and .NET on the roadmap. HTML and styles, multiple windows and server processes, analysis proofs and distribution signing remain open. Start a small proof with each new shared rule. Validate real distribution channels before claiming production support. Use a maintainer’s own release pair to evaluate [adoption](research.md#adoption).

## What to measure next

- **User outcome.** How many releases actually changed the running app? Which required changes still have no safe route? How long did users wait? Show superseded releases separately from activations.
- **Developer effort.** How many app edits or new language rules were needed? How quickly did the first relevant check finish?
- **Cost over time.** Does memory, storage, retry work or [release size](delivery.md#size-check-for-older-builds) grow with session age or publication history when live state stays fixed?

## Working rules

- Keep production free of input recording and replay. Use synthetic data for experiments. Preserve older work and reuse it where the assumptions match.
- Keep language and framework names out of the decision rules. Unknown effects must be covered conservatively or cause automatic deferral. No prompts or guesses.
- Use [focused tests and GitHub Actions](verification.md#execution-budget). Keep private keys, personal details and machine paths out of this public repo.
- Update the evidence at each milestone with the commit, checks, result, limits and next task. Get agreement before changing direction.
