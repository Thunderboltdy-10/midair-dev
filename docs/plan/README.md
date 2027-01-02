# Midair implementation plan

**The test of success is an ordinary release reaching a person who never closes their app.** The developer adds Midair once. The user opens the application normally. A signed update changes the running behavior without losing a document, duplicating a save, dropping a connection, recording input or asking anyone a question.

Keep the shared [protocol](protocol.md) and in-place switch. A build describes the work and data it can affect. The installed core checks the release against the running version, waits for affected work across processes, and coordinates one decision. A busy app can retry. If a release is safe only on the next launch, stage it and count it as a missed live update.

[Current evidence](#where-it-stands) · [Agreed direction](#directions) · [Review recommendations](#what-to-measure-next) · [Fast checks](verification.md#current-entry-points)

## Where it stands

Reviewed at [fa5d0da](https://github.com/Thunderboltdy-10/midair-dev/tree/fa5d0da). The [original plan](https://github.com/Thunderboltdy-10/midair-dev/tree/47db1fe/docs/plan) began with the prototypes at c2157d8. The next agreed task is the [Ruby library experiment](../languages.md#first-experiment-with-ruby).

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

The agreed order from 2027-01-02 stands. These are plans, with the current boundary for each.

1. **Ruby library descriptions.** [The shared signature reader](../languages.md#where-tables-will-come-from) accepts a compact notation. Next, import a small slice of RBS and check its effect descriptions. Use published sources for discovery and real calls to find contradictions. Keep existing tables while comparing decisions.
2. **Ruby host.** Run the same server scenario with counted work, a live change, a safe refusal and the same process. Make the tested Ruby version explicit.
3. **Shared bytecode translation.** Extract common JVM and Ruby stack operations. Keep instruction meanings, dispatch and runtime capabilities explicit. Test reuse on a compiler targeting an existing runtime with the interface frozen. The number of readers needed for other languages remains unknown.
4. **Server frameworks, then .NET.** Try a request that starts a callback after the response. Show who owns that work before generalizing across Express, Flask, Django, FastAPI, Spring or Rails. Framework type definitions omit some lifetime rules.
5. **Further scope.** HTML and styles, multiple server processes, multiple windows, proof of the analysis and distribution signing. Vue, Svelte, Angular, PHP and LLVM or WebAssembly targets remain candidates.

## What to measure next

**Proposed priority change, pending agreement.** Try the standalone desktop package before expanding across server frameworks. The test would show whether another team can use the protocol without maintaining a private integration.

- **Can another developer embed it?** Install a packed dependency into a clean project outside this repository. The [current package](../../package.json) still exports the original `src/` path. Use only public entry points to build, sign, install and deliver a change. Record application edits, integration time and any private imports. Repeat with a maintainer's own pair of releases before claiming [adoption](research.md#adoption).
- **How many actual releases reach the running app?** Fix the history comparison, rank the causes of deferral and try the largest safe class on a held-out app. If styles dominate, test a presentation-only change alongside a layout read that changes stored state. Preserve both outcomes.
- **Does cost stay bounded?** Separate application age, live state size and the number of published versions. Exercise a long-offline client and [bound the signed record](delivery.md#current-evidence-and-open-checks). Track input latency and retained resources with normal runtime settings.
- **Can we trust the map?** Start with [one small proof obligation](../languages.md#first-experiment-with-ruby) as the new library path takes shape. Keep a counterexample for each assumption that fails.

## Working rules

- Keep production free of input recording and replay. Use synthetic data for experiments. Preserve older work and reuse it where the assumptions match.
- Keep language and framework names out of the decision rules. Unknown effects must be covered conservatively or cause automatic deferral. No prompts or guesses.
- Use [focused tests and GitHub Actions](verification.md#execution-budget). Keep private keys, personal details and machine paths out of this public repo.
- Update the evidence at each milestone with the commit, checks, result, limits and next task. Get agreement before changing direction.
