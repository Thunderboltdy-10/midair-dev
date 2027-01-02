# Shared protocol design

[Implementation order](README.md) · [Delivery](delivery.md) · [Verification](verification.md)

**This document describes the target contract.** [Current results](README.md#where-it-stands) and [Lean proof assumptions](../../core/README.md) identify what is implemented and verified. [Protocol v1](../../PROTOCOL.md) describes the earlier prototype. A v1 release or a fleet readiness response alone cannot authorize this transition.

The implemented path has three checks. Each answers a different question.

| Question | Current check | Remaining obligation |
|---|---|---|
| Can build B follow A? | The [checker](../../core/Midair/Check.lean) validates a plan against both maps. The publisher must also be able to emit the patch. | Show that the translator and library descriptions include the actual program’s relevant effects. |
| Is this the right release here? | The [updater](../../js/updater.js) verifies repository metadata. The [device](../../js/check.js) checks release identity, the running base and the supplied plan against the maps. | Establish [offline trust](delivery.md#current-evidence-and-open-checks) and distribution policy for each channel. |
| Did the installation switch? | [`active_is_true`](../../core/Midair/Safe.lean#L1478-L1480) ties an active result to the target on disk and all modeled participants. | The host must track real work and report actual switches and durable writes correctly. The theorem supplies no independent attestation of an arbitrary device. |

## The promise

An action such as saving a document, including nested work, messages and the final reply, observes behavior and data consistent with one application release. Unchanged, compatible behavior can be shared. No externally visible effect is duplicated by an update. The runtime retains current state, never a history of inputs.

Start with one installation, one coordinator, one update at a time, two participants and a fixed loader. Use a single application decision even when different groups become ready at different times. Exclude distributed consensus, arbitrary top-level initialization, concurrent incompatible writers, native engine changes and irreversible storage migrations from this first case.

## What building it has shown

- **Being ready at the same time is not enough.** Work that is under way has to be counted across processes, replies included. The core counts as Dijkstra and Scholten do: whoever hands something on is not done before that is done.
- **Account for messages after process death.** What a dead process had sent may still arrive. Work that it began counts until nothing of it can come any more. If there never was a line to it, none that turns up later may be listened to.
- **The user wins until the decision.** If something begins that would have to wait, and the process cannot make it wait, the attempt is given up. Only for the moment between the promise and the release does it have to wait.
- **"The same shape" is not enough, and neither is "the same writers".** A number can keep its type and change its unit. The rule is now: what is kept has the value that the same events would have given it in the new version. For that, a map says for each thing that is kept which beginnings change it, and a digest of how.
- **Display is not state.** If each change of a text on the screen counted as a change of what is kept, almost no release could go in. What the program writes to the page counts only if the program also reads it back.
- **The decision code is compiled from Lean.** Hosts execute the same functions used in the proofs. The compiler, translation to WebAssembly and execution engine remain trusted.

## Division of work

| Owner | Input and output |
|---|---|
| Build binding | Derive a conservative program map from the actual build, including generated code. Identify stable entries, state, effects, work boundaries, message endpoints and unknowns. Bind the map to the final artifact digest. |
| Shared planner | Compare two maps and capability sets. Produce a deterministic plan with dependency groups, conversion rules, required evidence and refusal reasons. No language, framework, OS or application name decides safety. |
| Shared checker | Independently validate the plan against both maps. At activation, check fresh instance facts, permissions, membership and preconditions. Never accept a planner's unverified claim that a dependency is absent. |
| Shared coordinator | Compute next state and commands from current state and a validated event. Model I/O completion, failure, time and membership changes as events. The same transition rules drive tests and real hosts. |
| Runtime binding | Supply facts and execute operations the host actually supports. Report observations or failures. Keep loading, scheduling, IPC and durable storage primitives here. |

Prefer generated metadata and existing runtime facilities. A binding can advertise fewer capabilities. It cannot weaken a precondition. A new source language can work unchanged when its output satisfies a supported contract.

## Build contract

These are logical records. Specify a versioned encoding and test vectors before shipping the [signed format](delivery.md#release-record).

| Record | Essential fields |
|---|---|
| Build | Application and build identity, roles, entry points, dependency digests, runtime requirements, map format |
| Unit | Stable ID, owning role, behavior digest, signature, calls, captured references, reads, writes, sends, receives, effects, copies or inlined uses, uncertainties |
| State | Owner, identity and aliases, shape, representation version, invariants, lifetime, access paths, persistence and resource constraints |
| Plan | Exact base and target, affected closure, required roles, capabilities, preparation, conversions, work rule, preconditions, postconditions, retirement and evidence |
| Attempt | Coordinator epoch, unique attempt ID, base and target digests, plan digest, generation, fixed role-to-instance membership, phase and per-member acknowledgments |
| Result | Build identities, checker version, verified roles, durable decision, phase reached and bounded reason code. Keep separate from user content. |

### Planning algorithm

1. Match stable identities. Start from added, removed and changed behavior, dependencies, state layouts, initialization and message contracts. Ambiguous identity cannot justify dropping a value.
2. Follow dependencies in both builds until the affected set stops growing. Include indirect callers, readers, writers, escaped closures, callbacks, inlined code and both ends of a changed message. Group anything that must change together.
3. At an unknown edge, widen to an enclosing unit only when its entire interface, effects and ownership are accounted for. A stateless unit with a stable boundary can hide its internal language. Otherwise defer.
4. Keep compatible state and resource owners in place. Allow conversions only with a total mapping that preserves specified meaning, identity, aliases and bounds. Check all access paths, including old stored values and external readers. Track conversion exactly once per representation. A default for new objects alone is insufficient.
5. First implement unchanged state and a changed function in each of two roles. Add one verified field initialization next. Defer ambiguous units, hidden callbacks, untracked workers and changed external contracts. Derive a stable ordering for plans and reason codes so independent checks agree.

Use **drain** first. Stop new affected operations and let admitted ones finish. A later **overlap** mode needs evidence for version routing, compatible shared reads and writes, effects and eventual reclamation. Retaining old code by itself proves none of these. Never permit a per-group flip to expose a partial application release.

## Work and membership

Register each root before it runs. Propagate its generation and operation identity through nested calls, asynchronous continuations, IPC and replies. Count a send before handing it off. Transfer responsibility without a gap until consumption or an acknowledged terminal outcome. A zero local stack count cannot establish global quiescence. Message contents remain in the ordinary application transport.

Admit nested work of existing operations during drain. Otherwise an old caller can deadlock on its own reply. A dormant listener that will start fresh work must resolve through a stable entry. A continuation of existing work retains its original generation. Unknown callback ownership makes the change ineligible.

Keep unaffected typing and unrelated work running. Verify independence if they share data. Revalidate state revisions late and prevent conflicting changes through activation. If the ordinary owner cannot safely hold an affected new action within budget, abort before deciding. Never build an input queue in Midair. Require a host guarantee for the short interval after a decision when abort is no longer available.

## Transition rules

Each control message carries the attempt identity, expected generation, phase, role and instance. Authenticate senders through the host. Bind acknowledgments to the exact plan. Idempotently repeat identical commands, ignore stale messages and reject conflicting ones. Each role may own multiple instances. Every required instance must participate.

| Phase | Guard and effect |
|---|---|
| Prepare | Verify release and local capabilities, stage a complete offline image, reserve resources and prepare inactive routes. No visible initializer, duplicate listener, business write or network request from staged code. |
| Ready | All members attest to their prepared digests. Close admission to affected roots on every member. A membership change or refusal before the decision invalidates the attempt. |
| Drain | Wait for admission closure everywhere and all affected work, messages and callbacks to finish. A deadline or uncertain ownership leads to precommit abort. |
| Arm | Revalidate base, instance set, state revisions and conversions. Prepare private new state and routes. Require all armed acknowledgments with entries still closed. |
| Decide | Publish one durable record selecting the target and its complete next-launch image. Wait for confirmed durability. An ambiguous write requires reading the authoritative decision before proceeding. |
| Activate | Bind the committed routes behind closed entries. Check every required role, generation, state mapping and resource owner against postconditions. A failed member must recover against the same decision. |
| Release | After all activation acknowledgments, admit new affected roots under the committed generation. Members can already service committed nested calls. Confirm release everywhere. |
| Retire | Check no unsafe old references remain. Reclaim obsolete modules, plans and staging files within budget. Check the durable launch selection and report completion. |

## Failure and reporting

- **Rejected** means invalid metadata, authorization, payload or evidence. No new code executes. Avoid retrying identical invalid bytes.
- **Deferred** means a valid update cannot currently proceed. Abort private preparations before commit, restore old admission and retry on relevant changes. Fence lost participants until reconciled.
- **Recovery required** means a decision is uncertain or activation failed after commit. Keep affected work closed until the decision is resolved. No timeout or missing acknowledgment can justify unilateral rollback. Reconcile to the committed target after a confirmed commit.
- **Active** means all required members are serving the target. **Complete** additionally requires verified postconditions, safe retirement and a durable offline launch path. Downloaded, verified, active and complete are distinct states.

An automatic retry cannot repeat a business effect. A crash that destroyed application memory needs the app's own recovery. Report that interruption separately from live success. A later bad release needs a newly authorized forward correction unless a checked inverse and compatible external state exist.
