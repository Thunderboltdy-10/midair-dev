# Delivery and the installed desktop milestone

[Implementation order](README.md) · [Shared protocol](protocol.md) · [Verification](verification.md)

## Current evidence and open checks

The [desktop harness](../../test/desktop/world.js) builds an installer containing the initial image, loader and public trust root. The [publisher](../../js/publish.js) signs metadata with test keys. [The updater](../../js/updater.js) retrieves the release over local HTTPS in this scenario, checks TUF metadata and fetches objects by digest. [The device check](../../js/check.js) evaluates the release and the plan for the running build. [The store](../../js/store.js) keeps two decision slots for recovery. See [installed results](README.md#where-it-stands).

Three issues to settle before distribution follow. The later sections describe the target contract.

1. **Independent integration.** [The harness](../../test/desktop/world.js) imports the publisher and [packager](../../js/electron/pack.js) from this repository and rewrites the example's entry point. Give a clean consumer project a packed dependency and a documented build hook. Verify that only public imports are needed, that the package includes the core and workers, and that no signing secret, checkout, custom launch command or test certificate is needed on the user's machine.
2. **Offline trust and recovery.** The store rechecks content digests against a local record and checksums the decision slots. Specify what protects that record after online verification. If the cache is untrusted, retain independently verifiable evidence of the accepted release and its sequence for offline launch. Test interrupted and short writes, absent or empty decision slots after a prior decision, and an unavailable network. Distinguish an initial installation from lost recovery evidence. The [current storage tests](../../test/binding/release.test.js) cover simulated stops and nonempty damaged slots. Physical power loss remains a separate question.
3. **Older builds.** `releaseOf` examines prior releases and puts one plan reference and patch references per compatible base in a single record. The JS updater refuses a release record over 1,000,000 bytes. More published builds grow both publishing work and client metadata, even if a user never types a key.

### Size check for older builds

A synthetic serialization check at fa5d0da used [`write` and `readRecord`](../../js/release.js) with app `editor`, channel `stable`, loader 1, no platform entries, two files (`window.js` and `background.js`), one map and one plan plus two role patches per distinct base. Each object reference declared 1,024 bytes. These are encoded record sizes, excluding the objects and TUF metadata.

| Compatible bases | Record bytes |
|---:|---:|
| 1 | 726 |
| 200 | 74,158 |
| 1,000 | 369,358 |
| 3,000 | 1,107,358 |

This measures the format only. It does not mean that an application failed after 3,000 updates. The limit depends on the number of compatible builds, roles, files and sizes. A small first guard is to check the client limit before signing. Then compare a bounded signed index with separate authenticated entries for the exact running build. Keep the complete next-launch image independently reachable. Test the oldest supported build skipping an incompatible release, a missing entry and an interrupted download. Never substitute a plan from a neighboring version.

## Standalone package trial

**Next product milestone.** A separate Electron project installs one local package tarball, produces an installer and publishes a useful change while an installed copy stays open. Use the existing [publisher](../../js/publish.js), [packager](../../js/electron/pack.js), [host](../../js/electron/main.js) and core where they meet this contract. No public registry publication is needed for the trial.

At the review checkout, `npm pack --dry-run --ignore-scripts --offline` selected 642 files, including 196 under `test/` and 36 under `trials/`. The [public exports](../../package.json) still point to `src/`. Keep the older implementation available for comparison. Give the new package an explicit file list and a separate public entry point so existing users of the prototype keep their current behavior.

| Consumer action | Package obligation |
|---|---|
| Add the dependency and integrate once | Provide a documented build hook and startup integration. Keep language discovery, analysis and publishing tools on the build side. Include only the loader, required workers, runtime, checker, public trust material and application artifacts on the device. |
| Build a candidate | From ordinary build output, produce the full image and a report for each supported base. Name the missing fact or host capability when a live plan cannot be emitted. Show the difference between a temporary wait and an unsupported change. Never request an answer during publication. |
| Publish | Sign immutable artifacts and required transitions. Verify each promised live route can actually be packaged. Retain the complete image for installation and recovery. No release secrets in the consumer application. |
| Run normally | Discover, verify and [keep track of pending updates](protocol.md#keep-valid-releases-pending). Report running, pending and completed versions separately through a small local status interface. No prompts, restart command or user activity log. |

**First useful change.** Correct an export formatter in the background process and the corresponding preview in the window. Keep the saved document format and editing state unchanged. Hold one export in flight while typing. The old export must finish exactly once with the old format. The next export and preview must agree on the new format, including an escaped quote and a line break. Compare the synthetic bytes externally. Check focus, selection, undo, connection and process identity. Repeat with a release that cannot load followed by a valid correction.

**Pass condition.** Start in a clean directory with the packed dependency and the app’s own source. No imports from a Midair checkout, fixture rewrites, development server, special launcher or manual per-release mapping. Install, publish, activate and reopen offline. Record integration time, app edits, package contents, interruption and pending reasons. Then repeat with consecutive upstream changes in a second project. Keep the authored scenario and real release outcomes separate.

### Find a safe route before publication

This is a proposal for increasing live coverage. The current [publisher](../../js/publish.js) tries direct plans from earlier builds. Extend the build check in this order.

1. Try a verified direct transition from each supported base to the target. For every miss, identify the first blocking state, effect or host capability.
2. If a direct change is unsafe, look for a short path through already authorized intermediate builds. Respect mandatory migrations, withdrawals, release ordering and platform requirements. Verify every edge from its exact base. Bound the search and recheck actual state and capabilities on the device.
3. For a common failure class, consider generating a separate compatibility release at build time. For example, introduce a field with a uniquely determined default while both old and new representations are accepted. Preserve object identity, convert existing records exactly once, then switch readers. Require evidence for each intermediate state, failure boundary and final behavior before signing. Ambiguous conversions remain pending.
4. Test coverage on the resulting signed releases. An app still running A cannot count as updated just because B is on disk. A machine that reaches only an intermediate build still owes the final change.

Never have the client invent a partial release by mixing selected files. Keep the existing application usable while an uncommitted update waits. A valid release may require a newer host or information no longer available, so automatic delivery cannot promise universal live activation.

## Developer and user paths

The developer adds a build integration once. Generate the runtime metadata, compare builds, check the plan, sign it and publish immutable artifacts before the metadata that advertises them. The install package includes the trust root, fixed loader, checker and initial application image. A user opens the app as usual. Never require a wrapper command or an attached debugger.

One application release binds its window, background logic and required workers together. Validate everything ahead of the visible switch. A publisher can host the same immutable files on an ordinary HTTPS server. The installed loader pins the trust root, app identity, channel and accepted formats. It checks at startup, periodically with jitter and after reconnecting. Back off after failures, without delaying startup.

## Release record

| Signed or transitively authenticated fields | Rule enforced on the client |
|---|---|
| Format, app, channel, publisher, sequence, release digest | Reject unknown critical semantics, wrong identity, conflicting reuse of a sequence or unauthorized downgrade. |
| Exact base digests, target digest and plan per base | Select only a plan from the actual running build. Display version strings carry no authority. |
| OS, architecture, ABI, runtime range, loader and checker versions | Check the local installation and policy. A universal binary still needs a compatible slice. |
| Required roles and their entry points, payload digests, lengths and full launch image | Verify every member of one release before activation. Bind assets, message schemas, dependencies and next-launch files too. |
| Map, conversion, preconditions, proof evidence and postconditions | Check independently. A publisher signature establishes authorization only. |
| Expiring repository metadata, key roles and rotation | Use an established [TUF](https://theupdateframework.github.io/specification/latest/) implementation for freshness, key rotation and rollback defenses. |

## Installation rules

Use an untrusted mirror, bounded downloads, strict parsing and immutable content-addressed staging. Disallow path escapes, ambiguous encodings, unexpected files and unbounded decompression. Verify the bytes actually loaded, including cached files. Never execute a downloaded module to inspect its metadata.

The publisher keeps private keys outside source and client builds. Separate OS package signing, release authorization and emergency key recovery. Persist the highest accepted metadata versions separately from the active release. Expired metadata blocks fresh acceptance while a previously accepted local release can start offline under its installed policy.

**Compatibility.** The [existing signature](https://github.com/Thunderboltdy-10/midair-dev/blob/c2157d8/src/core/update.js) covers fewer fields. Specify a separate format, canonical bytes, bounds and negative test vectors before claiming wire compatibility. Never silently downgrade checks.

## Durable selection

1. Keep the loader, application version and operating system package version distinct. The loader owns one update decision per installation. Serialize competing instances or defer safely if exclusive ownership cannot be established.
2. Stage the complete verified target privately on the same storage volume. Reuse verified unchanged files. Flush data and metadata before making a target selectable. Keep the current image intact. The launch record refers only to authenticated immutable artifacts.
3. At the [decision point](protocol.md#transition-rules), make the generation and next-launch selection durable together. Document filesystem guarantees on each tested OS. A rename alone is insufficient evidence of power-loss safety.
4. On recovery, validate the last complete decision and the selected files. Distinguish an incomplete new write from a corrupt committed target. If the decision is ambiguous, do not guess or silently load an older vulnerable version. Repair from verified artifacts or report recovery required.
5. Keep a bounded cache and minimum recovery record. Reclaim files only after no running or recovery path can reference them. Keep anti-rollback metadata separate. Provide checked direct paths from older supported builds, so a skipped incompatible release need not block all future compatible fixes. Never skip a required migration.

## Installed desktop milestone

The first target is a directly distributed Electron editor. Keep the following acceptance checks for a clean standard-user installation and direct macOS distribution. Keep the main coordinator, preload bridge and Electron fixed. Change the window and isolated background application logic. Use the same planner, decision function and checker as the in-memory case.

- Build version A with a public test key. Install on a clean profile. Open it normally with the sandbox enabled. The installed app must work without a checkout, development server, custom launch flags or private signing key.
- Deliver version B from a separate HTTPS release origin. Verify the app can start and keep working with the origin unavailable. Confirm neither side independently polls and activates a partial release.
- Keep typing, selecting text and using undo with unsaved edits, an open connection and a save in flight. Observe changed user-visible behavior and a changed background operation. Confirm the same window, document, processes and connection, correct final state and exactly one write per save through an independent observer.
- Repeat with a rejected release, a busy participant and then a valid one. Check deferral keeps old behavior usable and eventual activation succeeds when the obstruction clears. Inspect network and storage using synthetic inputs for unintended capture.
- After observing live success, close voluntarily and reopen offline. Verify the same new application behavior. Record the installer, package channel, OS, CPU, signing status, protection settings, measured interruptions and limitations.

After a code-only change succeeds, repeat with one existing in-memory record gaining a verified field. Keep saved data compatible. Test preexisting aliases and new records.

A test key demonstrates the update path. Report publisher identity, OS signing, notarization and store eligibility separately. A packaged development build alone cannot pass this installation milestone. Treat missing platforms, certificates and physical devices as untested and continue independent work.

## macOS

### Distribution determines the design

**Mac App Store.** [App Review Guidelines 2.4.5(iv), 2.4.5(vii) and 2.5.2](https://developer.apple.com/app-store/review/guidelines/#software-requirements) restrict additional downloaded code and require store updates. Treat independent Midair delivery of changed executable functionality as unavailable on this channel. A separately reviewed use of behavior already shipped in the app is a different product capability.

**Direct distribution.** Investigate an app signed with Developer ID, hardened, [notarized](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution) and stapled. Notarization evaluates the submitted software. It gives no blanket approval for future modules. A Midair signature does not replace an Apple signature or notarization where required.

### The candidate worth testing

1. Keep the signed app bundle, trusted startup code, preload bridge and native runtime intact. Apple describes [crashes from modifying signed code files in place](https://developer.apple.com/documentation/security/updating-mac-software).
2. Store verified, versioned application artifacts in an app-owned location. Treat that storage as untrusted. Reverify before execution. Preserve [Electron integrity checks](https://www.electronjs.org/docs/latest/tutorial/asar-integrity), context isolation, renderer sandbox and restrictive content policy.
3. Keep privileged operations behind a fixed, narrow interface. The first target updates renderer behavior and isolated background application logic. An update to arbitrary privileged main-process code would require a separate security decision.
4. Respect the [Hardened Runtime](https://developer.apple.com/documentation/security/hardened-runtime) and [library validation](https://developer.apple.com/documentation/bundleresources/entitlements/com.apple.security.cs.disable-library-validation). Under default validation native libraries generally require Apple or matching Team ID signatures. No extra security exceptions solely to make Midair work.

### What would rule this path out?

If normal installation accepts the shell but policy blocks the new behavior, classify the exact payload and channel as blocked. Do not recast executable features as data to bypass review. Test whether a supported change inside a preinstalled feature meets the customer need. Count that separately from general code replacement.

**Evidence required.** Download a real distribution build onto clean Apple Silicon and Intel Macs where supported. Test first launch, live update, denial, relaunch offline and unchanged bundle integrity. Keep Gatekeeper and endpoint protection enabled. A blocked path is an unsupported result. The existing CI run cannot establish this.

## Other targets and trust

| Environment | Proposed boundary and validation |
|---|---|
| Windows direct | Publisher-sign and timestamp installer and binaries. Test x64 and ARM64 on clean standard-user machines. Record [SmartScreen](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation) reputation warnings separately from [Smart App Control](https://learn.microsoft.com/en-us/windows/apps/develop/smart-app-control/overview), Defender detections and enterprise policy blocks. Signed files can still trigger warnings. |
| Microsoft Store | Separate [packaged and publisher-hosted Win32 distribution](https://learn.microsoft.com/en-us/windows/apps/distribute-through-store/how-to-distribute-your-win32-app-through-microsoft-store). Check [Store policies](https://learn.microsoft.com/en-us/windows/apps/publish/store-policies) for each. Leave OS-managed package updates to the OS. |
| Linux | Start with one named distribution and package format. Preserve package-manager ownership. Treat [Flatpak](https://docs.flatpak.org/en/latest/sandbox-permissions.html), other sandboxes and managed systems as separate targets. No root requirement for the live switch. |
| Web | Respect origin, code policy, browser caching and multi-tab version skew. [Service worker activation](https://web.dev/articles/service-worker-lifecycle) alone does not update code already executing in a tab. |
| Servers | Apply the same work and state rules to requests, transactions and streams. [NGINX](https://nginx.org/en/docs/control.html) illustrates replacing workers while retaining service. An old open stream can still prevent completion. |

### Why a security team might reject Midair

An updater authorized to replace running behavior is a supply-chain risk. Keep it embedded and limited to one application. Exclude attaching to other processes, arbitrary memory patching, elevated services, security exclusions and automatic execution from remote URLs. Follow [Electron’s security guidance](https://www.electronjs.org/docs/latest/tutorial/security) for every bridge.

Provide a readable threat model, published release metadata, reproducible test artifacts, a signed revocation path and administrator controls to disable or pin updates. Test the identical release package against enabled defenses. Investigate false positives through [official review](https://www.microsoft.com/en-us/wdsi/filesubmission) with publisher authorization. Never request customer exclusions.

**Open risk.** An authorized malicious release can still harm the app within its permissions. Minimize privileges, isolate changing code, separate release roles and specify what a compromised publisher could do.
