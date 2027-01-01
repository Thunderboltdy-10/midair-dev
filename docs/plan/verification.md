# Verification and efficient testing

[Implementation order](README.md) · [Shared protocol](protocol.md) · [Installed milestone](delivery.md#installed-desktop-milestone)

## First experiment

Use a throwaway deterministic test with a window role, a background role and a synthetic store. Use explicit gates to control sends, writes and acknowledgments. No real network, sleep-based races or OS matrix required.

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

Start alongside C1–C5. For each theorem name the inputs, trust assumptions, implementation entry point and negative example. Distinguish checked models, executed checks, installation evidence and end-to-end proofs.

1. **Build.** Prove that accepting a plan covers the affected dependency closure and meets conversion and capability obligations relative to the supplied maps. Bind the evidence to both artifacts. Account explicitly for the trusted gap from executable to map.
2. **Protocol.** Model the transition relation including messages in flight, retries, membership change, precommit abort and postcommit recovery. Prove single-generation work, one durable decision, no premature release and safe retirement. Prove conditional progress under fair delivery, terminating affected work, stable membership and available storage.
3. **Device.** Check actual runtime facts against the plan, then check observed roles, state invariants, resource ownership and durable selection. Tie each real operation and failure path to allowed transitions. Prefer executing the checked decision procedure directly. Otherwise establish refinement. Differential tests find discrepancies but cannot prove refinement.
4. **Trust.** List any unverified compiler, observation, loader, transport, verifier, storage and OS assumptions. Prohibit proof placeholders or unreviewed axioms. Keep local evidence bounded and free of user data. A release signature authenticates the publisher. A status flag alone proves no transition.

[Map.lean](../../proofs/Map.lean) covers accepted models. [Promise.lean](../../proofs/Promise.lean) concerns reads under its step rules. Its conversion theorem assumes preserved meaning and its always theorem allows old work to continue indefinitely. [Life.lean](../../proofs/Life.lean) concerns replay. [General validity is undecidable](https://doi.org/10.1109/32.485222) under Gupta and colleagues' model. Prove sufficient rules and measure exclusions.

## Execution budget

These are working targets. Investigate missed targets and retain necessary checks.

| When | Run |
|---|---|
| Each edit | Aim for seconds. Run the smallest relevant case and the affected Lean file. Keep dependencies and build outputs warm. Use a fixed clock and reproducible seeds. |
| A coherent change | Aim for a few minutes. Run adjacent cases plus one real integration check on the primary host. Capture a minimal failure before broadening. |
| A platform question | Use one standard GitHub-hosted runner for the missing OS or CPU. Check the exact SHA and actual passed, skipped, failed and cancelled counts. |
| A milestone | Run the relevant matrix and longer tests in parallel on a fixed revision. Preserve results by revision, job and seed. Recheck only invalidated evidence after fixes. |

### Current entry points

- **The core:** `sh core/build.sh` for the proofs and the shipped bytes, `node --test "test/core/*.test.js"` for the compiled core. [core.yml](../../.github/workflows/core.yml) does both, on three systems.
- **JavaScript and the desktop:** `node --test "test/binding/*.test.js"`, and `node test/desktop/installed.js` with a real installer. [binding.yml](../../.github/workflows/binding.yml) runs the installed editor on six kinds of machines and keeps pictures of what was on the screen.

- For the original JS path use Node 22 and `npm ci` once per dependency change. Examples are `node --test test/async.test.js` or `node --test test/releases.test.js test/chain.test.js`. For the model use Lean 4.24.0 and `lean proofs/Promise.lean`. Add a direct command for the new core cases with their first implementation.
- [test.yml](../../.github/workflows/test.yml) runs a broad suite on pushes to main and pull requests, including replay, interpreter builds and LLVM. [desktop.yml](../../.github/workflows/desktop.yml) covers the development fixture, can run manually and has path filters. The [mac](../../.github/workflows/mac.yml) and [Windows](../../.github/workflows/windows.yml) workflows include replay work. None substitutes for installed acceptance.
- Batch work into meaningful commits. For fast iteration use local checks or a scoped workflow on a development branch. Plan a focused core job with explicit case selection, timeouts, cache keys and a concise summary when the core exists. Keep required checks intact. Never run untrusted commands with secrets or expose signing keys, traces or private paths in public jobs.
- While Actions runs, continue independent work. Reuse matching results and avoid duplicate dispatches, tight polling or repeated full suites. Diagnose failures before retrying. Record infrastructure failures and missing access separately. Follow relevant jobs through completion before claiming a pass.

## Milestone measurements

Measure the same app with and without Midair. Report activation time, network time, CPU, peak memory, disk and download sizes, retained generations, longest affected pause and p50/p95/p99/worst input delay. Use constant live state and vary age and update count independently. Inspect module caches, callbacks and timers. Use synthetic data with no production tracing of inputs or hashes of user content.

Initial targets to evaluate on named hardware are below one 60 Hz frame of extra p99 input delay and no updater-induced UI stall above 50 ms. Try 100 accelerated updates after basic recovery passes. Reserve a 14-day soak for a milestone on a suitable long-lived machine. A short CI job cannot demonstrate weeks of continuity. Continue other work while longer checks run.

Preselect consecutive historical releases per app. Report completed live changes over **all selected pairs**, with deferrals, build failures, timeouts, crashes, data losses, required app edits and uncertainty. Separate platform, runtime, update class and installation channel. If unsafe behavior appears, preserve the counterexample, narrow the claim and fix it before expanding the supported class.
