# Verification and efficient testing

[Implementation order](README.md) · [Shared protocol](protocol.md) · [Installed milestone](delivery.md#installed-desktop-milestone)

## First experiment

The [initial experiment](../../trials/mixed/README.md) already exposed the mixed result. Keep the following scenario as a regression specification with a window role, a background role and a synthetic store. Use explicit gates to control sends, writes and acknowledgments. No real network, sleep-based races or OS matrix required.

1. In A the window sends 7 seconds. In B it sends 7,000 milliseconds. Each matching background writer stores the same 7,000 milliseconds. The store's unit stays fixed. Choose values safely inside both ranges.
2. Hold an A message before delivery. Deliberately switch only the writer to B. Verify an independent store assertion catches the wrong value. Reverse the order too. This is a fault injected into the test, not a claim about a shipped program.
3. Hold the reply after the write. Request an update, a second save and unrelated typing. Verify the original write is never repeated, the old reply reaches the right action and no affected new action crosses a partial decision.
4. With the shared coordinator, unknown units must defer. For the first positive build pair change formatting and background behavior with an unchanged message contract. Check that the fixture detects both wrong behavior and a system that never updates. Later enable the unit change only with checked endpoint coverage and conversion semantics.
5. Keep the minimized counterexample and reuse the exact schedule with real processes, then with the installed editor. Never ship the fixture or an input recorder.

## Core cases

Give every case a stable name, initial state, ordered events and expected observations. Check actual behavior outside the coordinator as well as state transitions. Include one successful update and at least one failing mutation for each claimed guarantee.

| Case | Perturbation | Required observation |
|---|---|---|
| C1 | Two changes on independent roles, both delivery orders | One decision, coherent old and new work, eventual completion when all guards hold |
| C2 | Remove a dependency, capability or callback owner | Checker rejects an incomplete plan or safely defers unknown state |
| C3 | Delayed send, nested call and delayed acknowledgment | No false drain, lost reply, duplicate save or deadlock on nested work |
| C4 | Duplicate, stale or reordered acknowledgment, replaced member | No phase advance from stale evidence. Reconcile membership before serving |
| C5 | One participant fails, budget expires or laptop sleeps before commit | Abort private work, retain usable old routes, retry when safe |
| C6 | Crash on either side of each durability boundary or lose the decision acknowledgment | Reopen one complete verified image. Resolve uncertainty before admitting affected work |
| C7 | Lose a participant after commit | Recover committed behavior or report recovery required. No partial success or unilateral rollback |
| C8 | Invalid signature, wrong app, base, CPU or channel, expired metadata, downgrade, changed cache, incomplete download | No candidate execution. Existing accepted release still starts offline |
| C9 | Add a field to aliased existing state, then attempt an ambiguous rename or overflow | Preserve identity and meaning exactly once in the supported case. Refuse the unsafe case |
| C10 | Never-ending task, fixed live data, repeated updates and a skipped release | Bounded interference, visible deferrals, no history growth, later verified path still possible |

## Lean and runtime correspondence

Start with the [current proofs and assumptions](../../core/README.md) and [theorems checked in CI](../../core/Axioms.lean). The cases above and goals below include future work such as state migration and conditional progress. For each theorem name the inputs, trust assumptions, implementation entry point and negative example. Distinguish checked models, executed checks, installation evidence and end-to-end proofs.

1. **Build.** Prove that accepting a plan covers the affected dependency closure and meets conversion and capability obligations relative to the supplied maps. Bind the evidence to both artifacts. Account explicitly for the trusted gap from executable to map.
2. **Protocol.** Model the transition relation including messages in flight, retries, membership change, precommit abort and postcommit recovery. Prove single-generation work, one durable decision, no premature release and safe retirement. Prove conditional progress under fair delivery, terminating affected work, stable membership and available storage.
3. **Device.** Check actual runtime facts against the plan, then check observed roles, state invariants, resource ownership and durable selection. Tie each real operation and failure path to allowed transitions. Prefer executing the checked decision procedure directly. Otherwise establish refinement. Differential tests find discrepancies but cannot prove refinement.
4. **Trust.** List any unverified compiler, observation, loader, transport, verifier, storage and OS assumptions. Prohibit proof placeholders or unreviewed axioms. Keep local evidence bounded and free of user data. A release signature authenticates the publisher. A status flag alone proves no transition.

Earlier proofs have a separate scope. [Map.lean](../../proofs/Map.lean) covers accepted models. [Promise.lean](../../proofs/Promise.lean) concerns reads under its step rules. Its conversion theorem assumes preserved meaning and its always theorem allows old work to continue indefinitely. [Life.lean](../../proofs/Life.lean) concerns replay. [General validity is undecidable](https://doi.org/10.1109/32.485222) under Gupta and colleagues' model. Prove sufficient rules and measure exclusions.

## Execution budget

These are working targets. Investigate missed targets and retain necessary checks.

| When | Run |
|---|---|
| Each edit | Aim for seconds. Run the smallest relevant case and the affected Lean file. Keep dependencies and build outputs warm. Use a fixed clock and reproducible seeds. |
| A coherent change | Aim for a few minutes. Run adjacent cases plus one real integration check on the primary host. Capture a minimal failure before broadening. |
| A platform question | Use one standard GitHub-hosted runner for the missing OS or CPU. Check the exact SHA and actual passed, skipped, failed and cancelled counts. |
| A milestone | Run the relevant matrix and longer tests in parallel on a fixed revision. Preserve results by revision, job and seed. Recheck only invalidated evidence after fixes. |

### Current entry points

Use Node 22 as in CI and run `npm ci --ignore-scripts` once per dependency change for these checks. Choose the relevant line. The examples use a POSIX shell.

```sh
node --test test/core/core.test.js languages/test/core.test.js test/binding/live.test.js test/binding/release.test.js
ONLY=js node --test languages/test/shop.test.js
node --test --test-name-pattern='^js$' languages/test/tables.test.js
node --test --test-name-pattern='when a button can be used' test/binding/view.test.js
```

- **Core.** The first line passed 40 tests in about 13 seconds on Linux with Node 24 at fa5d0da. It uses the committed WebAssembly. Rebuild changed Lean code with `sh core/build.sh`. [Core CI](../../.github/workflows/core.yml) checks proofs and byte equality on Linux and exercises the compiled core with 3,000 seeds on three systems.
- **Seed selection.** Keep the default 120 seeds in [the core cases](../../test/core/core.test.js). At fa5d0da, 32 seeds missed the deliberately broken host that ignored a wait. Seed 38 exposed the ignored wait. Seed 5 exposed an unreported send. Turn those schedules into fixed regression cases before reducing randomized work.
- **Languages.** `ONLY` selects languages for the shop and server suites. The tables suite uses the Node test-name filter. Confirm the named tests ran. [Tool detection](../../languages/test/langs.js) can omit a missing compiler before any test is registered.
- **Installed and web.** [Binding CI](../../.github/workflows/binding.yml) installs Electron applications on disposable machines. [Web CI](../../.github/workflows/web.yml) provisions Playwright and a pinned React app. Follow those setups for a host change. [The older workflow](../../.github/workflows/test.yml) and root `npm test` cover different paths.

### Where CI time goes

The [2a65be0 language run](https://github.com/Thunderboltdy-10/midair-dev/actions/runs/53287243639) spent 12–76 seconds per machine on table probes and 127–513 seconds per machine on the shared core and shop comparisons. These are individual step durations on six parallel machines. In [one Linux job at fa5d0da](https://github.com/Thunderboltdy-10/midair-dev/actions/runs/53290051748/job/165032345762), Kotlin took about 100 seconds and Scala 68 seconds in the shop suite. Ruby took 2 seconds. [The ARM64 job](https://github.com/Thunderboltdy-10/midair-dev/actions/runs/53290051748/job/165032345607) omitted Ruby. Both reported zero skips.

**Development targets.** Aim for a first relevant answer in 30 seconds locally and a focused integration result within three minutes on a warm runner. Measure queue time separately. For a delivery change, run the [pending-release schedule](protocol.md#keep-valid-releases-pending) first, then one clean package consumer. For a language change, start with the changed descriptions and their dependents. These checks are the plan for faster feedback. The existing workflows still run wider matrices.

**Proposed changes to [language CI](../../.github/workflows/languages.yml)**

1. Print the expected and actual tool versions and language list. Fail a job that silently omits a required compiler. Pin Ruby 3.3 or later for the RBS experiment and require an explicit Ruby result.
2. Generate descriptions from pinned sources. Select tests by the changed descriptions and their dependents. Retain tiny positive and negative examples, including unknown effects. Put new discoveries in the shared regression suite.
3. [The shop](../../languages/test/shop.test.js) compiles each edit separately. Try one warm compiler per toolchain or batch isolated variants as in [ways](../../languages/test/ways.test.js). Compare output and decisions against independent builds before reusing them. Cache by compiler, flags, sources, libraries and translator version.
4. Run portable comparisons on one pinned system after confirming platform equivalence. Keep a small real update on each affected runtime and OS. Preserve broad checks for shared protocol changes, drift checks and milestones. Include transitive imports in filters, such as `languages/signature.js` through `languages/link.js` for web builds.
5. Compare time to first useful failure, total runner minutes and missed regressions on the same revision. Keep required checks intact. While CI runs, continue independent work. Reuse matching results and investigate failures before retrying.

## Milestone measurements

Measure the same app with and without Midair. Report activation time, network time, CPU, peak memory, disk and download sizes, retained generations, longest affected pause and p50/p95/p99/worst input delay. Use constant live state and vary age and update count independently. Inspect module caches, callbacks and timers. Use synthetic data with no production tracing of inputs or hashes of user content.

Initial targets on named hardware are below one 60 Hz frame of extra p99 input delay and no updater-induced UI stall above 50 ms.

### Short checks for long sessions

No two-week run is planned. Vary elapsed time, release count and live state independently. Keep the following cases deterministic and repeatable in minutes.

- Advance a controlled clock across long idle periods, expiry, retry deadlines, sleep and resume. Distinguish wall time for signed expiry from elapsed time for scheduling. Check reconnect after several missed releases and refresh expired metadata before accepting an update.
- Keep a save in flight and one connection open. Advance the retry clock while B is blocked and C becomes available. Verify discovery, bounded retry work, exact contents, eventual activation when safe and no duplicate effect.
- Complement [the 200-update memory test](../../test/binding/many.test.js) with a short run under normal optimizations. Hold document size constant. Compare heap, open handles, timer count, cached builds, disk use and input latency after warm-up and after many updates.
- Generate [many prior versions](delivery.md#size-check-for-older-builds) without running each for a day. Check discovery and direct delivery from the oldest supported base, then a case with a mandatory intermediate step.

Report simulated time, real elapsed time and update count separately. Advancing clocks cannot reproduce every runtime leak, device sleep behavior or operating system failure over weeks.

## Release history

At [fa5d0da](https://github.com/Thunderboltdy-10/midair-dev/blob/fa5d0da/test/history.js#L11-L26), `node --check test/history.js` fails at an extra closing brace on line 17. Repair the syntax and add a tiny fixture before running another full history. The script selects JavaScript and page changes, compares concatenated scripts, and calls the planner directly. It can miss style changes, count an HTML edit as unchanged, and compare across an unreadable revision.

- Pin each repository and ordered revision list. Select adjacent pairs before building. Keep both pairs touching an unreadable revision visible as unknown. Do not silently bridge them.
- Use the actual [build](../../languages/js/build.js) and [publisher](../../js/publish.js), including HTML, styles, dependencies and patch generation. Include a CSS-only change, an HTML-only change, an unreadable middle revision and a case where planning passes but patch generation refuses.
- Report all selected pairs, unchanged builds, unreadable pairs, planner decisions, generated patches and verified live activations separately. Give each deferral a reason. Keep unattempted installations separate from failures. Disclose application edits, timeouts, losses and platform limits.
- Rank missed updates by cause. Test a new rule on an app outside the sample before broadening it. Preserve any unsafe example and narrow the supported class immediately.
