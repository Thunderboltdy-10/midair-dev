# Evidence, alternatives and open questions

[Implementation order](README.md) · [Shared protocol](protocol.md) · [Verification](verification.md)

## Starting evidence at c2157d8

| Existing work | Keep it for | Do not infer |
|---|---|---|
| [Desktop test](https://github.com/Thunderboltdy-10/midair-dev/blob/c2157d8/test/desktop.test.js#L41-L68) and [five passing jobs](https://github.com/Thunderboltdy-10/midair-dev/actions/runs/53178177956) | Window and process identity, simulated typing, signed changes and large note counts. The run was at 9f0b7d6. Later changes through the baseline touched only trials. | Installation, production hardening, cross-process atomicity or weeks-long behavior. The test uses a development folder, loopback and a disabled sandbox. |
| [First runtime](https://github.com/Thunderboltdy-10/midair-dev/blob/c2157d8/src/runtime/core.js) and [delivery](https://github.com/Thunderboltdy-10/midair-dev/blob/c2157d8/src/runtime/node.js) | Version routing, quiet periods, data conversions, staging and signing. | A complete application-wide commit, rollback of external effects or a verified loader. |
| [Language factory](https://github.com/Thunderboltdy-10/midair-dev/blob/c2157d8/docs/factory.md) and [native trials](https://github.com/Thunderboltdy-10/midair-dev/tree/c2157d8/trials/doors) | Generated runtime facts and evidence that several toolchains share facilities. | Complete heap discovery or safe support for every language. |
| [Side-by-side trial](https://github.com/Thunderboltdy-10/midair-dev/tree/c2157d8/trials/beside) and [delivery draft](https://github.com/Thunderboltdy-10/midair-dev/tree/c2157d8/trials/delivery) | Preserve the small C result and packaging ideas for comparison. | A general migration engine or a tested installer. |
| [Replay research](https://github.com/Thunderboltdy-10/midair-dev/blob/c2157d8/proofs/Life.lean) | Optional developer experiments with made-up input only. | Shippable continuity, language support or proof of the proposed protocol. |

### What to inspect before reuse

- Compare [planner grouping](../../src/core/planner.js), [release compilation](../../src/release.js) and [runtime work tracking](../../src/runtime/core.js) against the shared invariants. Preserve passing behavior and minimize each mismatch. Keep the old v1 path identifiable while new semantics are under test.
- The [Node](../../src/runtime/node.js) and [browser](../../src/runtime/browser.js) hosts currently find and apply their own updates. The Node path can stage the full build after a live apply. The planned coordinator needs every required artifact ready before committing.
- The [fleet client](../../src/fleet/client.js) has a readiness barrier. A simultaneous go-ahead alone cannot exclude an in-flight reply, prevent effects during staging or recover a durable decision.
- Check every proposed mechanism against the smallest counterexample. Preserve the old approach as research when a replacement is needed. Implementation choices can evolve while the product requirements hold.

## Portability

> Put the common contract at the output of the toolchain. A future language can be supported automatically if its output already meets a verified contract.

### One planner, several ways to supply facts

| Target already produced by the app | What Midair might reuse | What still needs evidence |
|---|---|---|
| Standard JavaScript modules | Existing module loader and generated call routing | Bundler transformations, dynamic access, closures, effects and identity |
| A common managed runtime | Its type information and supported replacement operations | Stack behavior, object layout limits and native calls. [Java example](https://docs.oracle.com/en/java/javase/21/docs/api/java.instrument/java/lang/instrument/Instrumentation.html) |
| Native compiler output | A compiler or linker pass, stable call entries and emitted metadata | Optimized code, inlining, allocators, unwinding, runtime registration and target ABI |
| Interpreters | Generated summaries of interpreter behavior | Roots, active frames, side effects and version-specific layout |
| [WebAssembly components](https://component-model.bytecodealliance.org/language-support.html) | Typed [interfaces and resource handles](https://component-model.bytecodealliance.org/design/wit.html) across languages | Only if the app can target them. Internal state and desktop APIs still need a plan. |

A runtime binding reports capabilities and performs checked operations. It cannot decide that a change is safe on its own. The shared core handles dependency grouping, eligibility, conversion rules, release selection, commit, evidence and rejection. No language switches in those decisions.

### What was found

| Tried | Result |
|---|---|
| An analysis for each language | Worked for JavaScript, and would have been written again for each of the others, with its mistakes. Given up for [one form for every program](../languages.md). |
| Bytecode as that form | Only the JVM's keeps classes and fields. Python's changes with every release, and JavaScript has none. So the form is our own, and translators are small. |
| One updater in each language | Given up for one native library with a C interface ([engine](../../engine/README.md)). It runs the same WebAssembly as pages do, with `wasmi`. That is slower than native code, but the proven functions are the same bytes everywhere. |
| New methods on the JVM | `redefineClasses` cannot add any. Hidden classes and nestmates cannot be reached by name from old code. What is new goes into classes of its own next to the old ones. |
| Following the library of a language | Fine for small ones, hopeless for Scala's. A table of what each name does is smaller and can be read by a person. |
| Tables by hand, with a test that calls everything | It finds wrong lines, and it found dozens. It does not find what is missing, and every library needs the same work again. [Signatures that languages publish](../languages.md#where-tables-will-come-from) are to take over. |
| Ruby's source | Not needed. Its compiler breaks every syntax down to about 65 instructions that are in use. |
| A main loop that starts a thread for each request | Was described as if it did the work of the threads itself, so every change was one of the start. Such threads now stand for themselves, in Ruby and in Python. |
| Waiting, for programs with one thread | A server on Node cannot stop a call that has begun. At first any overlap ended the attempt, and a busy server never got an update. Now requests wait for the few milliseconds, and only what cannot wait ends it. |

### When the component boundary is enough

If a component owns no persistent state and all interaction crosses a stable interface, replace it as a unit. Its internal language can be opaque. If it owns state, retain the owner and replace behavior around it, or supply a checked conversion. A garbage collector can locate references and debug data can describe layouts. Neither explains the intended meaning of the data.

**Claim test.** Freeze Midair before selecting a held-out language that targets an existing contract. Build, update and verify without changes to the core, binding, application logic or per-language configuration. Report the exact target and supported edit classes. A new runtime with unknown guarantees remains unsupported.

### Test the boundary on a different runtime

After freezing the core, try one target with genuinely different execution and state guarantees. Require the same positive and negative [protocol cases](verification.md#core-cases). Record changes to the compiler, binding, core and application separately. Unsupported operations must yield explicit capability failures. Then test a request spanning an update on a server and state in an already-open browser tab. Do not count ordinary page refresh or connection replacement as preserved work.

## Alternative mechanisms

**Selection rule.** Choose by which state, ongoing work and effects can be accounted for. The size of an update is a poor proxy. Changing one line from seconds to milliseconds can be riskier than replacing an entire stateless module.

| Idea | What would justify using it |
|---|---|
| A · Replace behavior in place | The owner and data can stay alive and every affected entry can be redirected safely. This is the recommended first path. |
| B · Start a new version alongside | A replaceable worker has a complete current-state export and controlled initialization. Prove resource ownership and avoid duplicate effects. Measure peak memory and takeover time. |
| C · Both under one planner | The second mechanism passes the same work, state, privacy and recovery checks. A failed in-place plan alone never authorizes a different mechanism. |
| D · Developer-only replay | Synthetic fixtures can compare expected behavior against a clean version. Keep tooling outside release artifacts and avoid real sessions. |
| Generated runtime support | Compiler passes, interpreter maps, GC metadata and [debug information](https://llvm.org/docs/SourceLevelDebugging.html) establish enough facts across multiple languages to remove manual work. Validate against optimized builds. |
| Replace the engine itself | A stable owner can retain the real window, input composition, accessible UI, graphics resources and connections across takeover within platform rules. This remains research. |

### Two cases that decide the design

**The invisible preference.** A user choosing 14 and an untouched default of 14 can look identical. When the default changes to 16, a fresh-copy comparison cannot distinguish them. Keep an existing explicit preference marker if available. A new marker helps future changes only. Do not infer past intent.

**The endless operation.** Treat a safe loop iteration or stream message as a work boundary only when the runtime can justify it. Otherwise retain or defer within budget. A version flag that advances while the application still runs the old loop indefinitely does not count as completion.

If a future result changes these conclusions, keep the old evidence and explain why the new conditions change the decision.

## Prior art

**Live updating has substantial prior art.** The product hypothesis worth testing is automatic, verified continuity for installed desktop apps, including work crossing processes, with no input history and measurable support across toolchains.

| Precedent | Overlap and remaining question |
|---|---|
| [Erlang/OTP](https://www.erlang.org/doc/system/release_handling.html) | Real release upgrades with explicit upgrade instructions. Can Midair infer the needed instructions safely? |
| [Ginseng](https://www.cs.umd.edu/~mwh/papers/ginseng.pdf) and [Kitsune](https://www.cs.umd.edu/~mwh/papers/kitsune.pdf) | Compiler preparation, C state transfer and whole-program updates have been demonstrated. Automatic coverage across runtimes is open here. |
| [Transactional version consistency](https://mhicks.me/papers/contexteffs.pdf) | Proves consistency for programmer-designated work. Detecting these boundaries automatically across desktop processes is the harder claim. |
| [Mutable Checkpoint-Restart](https://download.vusec.net/papers/middleware-2014.pdf) | Reuses startup and transfers state in four C servers. Uses startup replay and 334 lines of preparation annotations in total. |
| [Chromium component updater](https://chromium.googlesource.com/chromium/src/+/main/components/component_updater/README.md) | A deployed desktop browser updates signed components independently. The components already have explicit boundaries. |
| [Live++](https://liveplusplus.tech/) and [Flutter hot reload](https://docs.flutter.dev/tools/hot-reload) | Demonstrate changing a running app for developers. End-user deployment and release trust add separate constraints. |
| [Shorebird](https://docs.shorebird.dev/code-push/faq/) and [Expo](https://docs.expo.dev/eas-update/how-it-works/) | Real distribution of app changes. Shorebird documents restart-required patches, and Expo describes launch-time selection. |
| [Electron](https://www.electronjs.org/docs/latest/api/auto-updater) and [Sparkle](https://sparkle-project.org/documentation/) | Established desktop delivery paths. Keep conventional delivery for the shell. Measure the extra value of live application changes. |

### A claim that can be tested

Publish the fraction of unmodified historical releases that take effect live, preserve current work and pass independent checks on installed builds. Compare against conventional update and restore, and a hand-separated component design.

This is a scoped review. Originality, patentability, freedom to operate and exclusive market position are unestablished. Preserve dated drafts and review public disclosures before making an IP claim.

## Adoption

**There is evidence of interruption and evidence of a market for adjacent tools.** No primary customer research has established demand, safety acceptance or willingness to pay for Midair.

- [VS Code issue 309223](https://github.com/microsoft/vscode/issues/309223) describes postponing an update during builds and tests. The reporter also wanted fewer releases. [Slack](https://slack.com/help/articles/360048367814-Update-the-Slack-desktop-app) explicitly tells desktop users to restart for updates.
- [Electron issue 10903](https://github.com/electron/electron/issues/10903) asks for installation at quit or launch. That is a cheaper alternative for some teams.
- [Shorebird offers paid plans](https://shorebird.dev/pricing/) for patch delivery. [Windows Hotpatch](https://learn.microsoft.com/en-us/windows/deployment/windows-autopatch/manage/windows-autopatch-hotpatch-updates) targets managed devices. These offers cannot tell us whether desktop teams would trust an embedded live updater.

### Test buying behavior before expanding the engine

Start with directly distributed, long-running editors, monitoring consoles and developer tools. Seek maintainers who own their release process and can supply a historical change. Avoid making a safety-critical application the first deployment.

1. Interview ten release owners across at least five independent teams, plus security reviewers and daily users. Ask about the last delayed release, time to adoption, forced restarts, abandoned work, support cost and current mitigations.
2. With permission, classify ten consecutive real releases per participating app. Include unsupported releases. Compare with restart-and-restore, update-on-quit and built-in components. Ask whether the changes that matter actually qualify.
3. Show the same demo with an unsigned rejection and a safe deferral. Ask security what would disqualify it. Offer self-hosted delivery and local-only checks. Ask users when they would want a visible warning about changed behavior.
4. Ask for a concrete next step. Would a team make a build available, assign an engineer, permit an internal pilot and name a budget owner?

**Suggested adoption evidence.** Seek three concrete app evaluations, two teams willing to install internally and one security review with no unresolved critical objection. Seek an actual paid pilot before claiming pricing validation. These research targets do not block engineering. External outreach and publication of customer material require separate authorization.
