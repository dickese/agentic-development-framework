# Runtime Adapter Contract

## Purpose

Define the runtime-neutral interface between Framework Core and a concrete execution runtime. Framework Core owns task policy, workflow governance, allocation policy, and acceptance rules (see [Execution Governance](execution-governance.md), [Task Model](task-model.md), [Agent Allocation](agent-allocation.md), and [Verification](verification.md)). A runtime adapter translates those requirements into one runtime's native mechanisms. This contract must be implementable by more than one runtime: it names no vendor, product, or API.

Target shape:

```text
Human → Framework Core → Runtime Adapter Contract → Runtime-specific adapters
                                                      ├─ OpenCode (first)
                                                      └─ LoopForge (optional)
```

## Principles

1. **Core owns policy, adapters own mechanism.** Approval, dependency, scope, independence, and acceptance rules are defined by Core. An adapter enforces them with native permissions, hooks, guarded tools, or state-transition gates, and reports when it cannot.
2. **State machines stay distinct.** Framework task lifecycle, runtime run/session lifecycle, workspace lifecycle, and Git delivery state are separate. An adapter maps between them explicitly; it never conflates a successful runtime run with an accepted framework task.
3. **Fail closed on mandatory policy.** If a mandatory capability or enforcement mechanism is unavailable, dispatch is refused (see [Execution Governance](execution-governance.md)), not silently downgraded to prompt-only instructions.
4. **Reuse native runtime capability.** Adapters must not rebuild scheduling, sessions, workspaces, or permission engines that the runtime already provides. Adapter code implements only framework-specific behavior the runtime lacks.
5. **Every operation is auditable.** Dispatch, gate decisions, attempts, and reconciliation outcomes are recorded against framework identifiers, independent of runtime session history.

## Identifiers

| Identifier | Owner | Meaning |
|---|---|---|
| `task_id` | Framework | Task being executed (`TASK-###` pattern from the task template). |
| `attempt_id` | Framework | One concrete execution try for a task/step. Immutable once recorded; a retry creates a new attempt, never overwrites. |
| `runtime_id` | Adapter | Which runtime implementation is acting (e.g. its product name plus adapter version). |
| `runtime_run_id` | Runtime | Runtime's own run/session identifier for the attempt, when it exposes one. |
| `executor_profile` | Framework allocation | Concrete profile selected by [Agent Allocation](agent-allocation.md) (runtime + agent + model/tool configuration). |
| `dispatch_key` | Framework | Idempotency key for one intended dispatch, derived from `task_id` + `attempt_id`. Replaying the same key must not create a second execution. |
| `context_package_id` / `context_hash` | Framework | Bounded context package delivered to the executor and its content hash (see [Context Engineering](context-engineering.md)). |
| `workspace_ref` | Adapter | Opaque reference to the isolated workspace/worktree used for the attempt, when isolation is required. |

Attempt records bind these identifiers together; reconciliation (§State reconciliation) uses `attempt_id` as the join key and tolerates a missing `runtime_run_id`.

## Operations

Markers: **M** = mandatory for conformance, **O** = optional (may be declared unsupported, with the fallback in §Unsupported behavior).

| Operation | M/O | Inputs → Outputs |
|---|---|---|
| `discoverCapabilities` | M | Environment → capability profile(s) in the vocabulary of [Runtime Capability Model](runtime-capability-model.md), including enforcement capabilities and limits. |
| `deliverContext` | M | Context package (instructions, skills, artifact references, constraints) → delivery receipt (package id/hash accepted, channel used). |
| `dispatchAttempt` | M | Approved task/step reference, `attempt_id`, `dispatch_key`, required capabilities, workspace requirement, timeout → runtime run reference or a typed refusal. Gate checks (§Gate semantics) run before any runtime session is created. |
| `getAttemptStatus` | M | `attempt_id` / `runtime_run_id` → runtime status, progress summary, terminal outcome when finished. |
| `cancelAttempt` | O | Attempt reference → cancellation accepted/unsupported, final status. |
| `retryOrContinueAttempt` | O | Attempt reference + new `attempt_id` (retry) or continuation instruction → new/continued runtime run reference. |
| `collectEvidence` | M | Attempt reference → evidence bundle: outputs, changed-file summary, command results, logs/artifacts references, runtime identity. Evidence is collected, not judged; judgement belongs to [Verification](verification.md) and acceptance gates. |
| `prepareWorkspace` / `releaseWorkspace` | O when no isolation needed; M when the task requires isolation | Repository + base revision + branch policy → `workspace_ref`; release is conditional on the worktree/Git policies, never forced on ambiguous state. |
| `reconcileAttempt` | M | Attempt reference → reconciled status (runtime truth merged into framework attempt record, discrepancies reported). |

Execution control beyond status — pause/resume — is optional unless a runtime declares it; the contract requires only that lack of support is discoverable, not improvised.

## Dispatch semantics

- **Gate before session creation.** The adapter evaluates the dispatch preconditions of [Execution Governance](execution-governance.md) (approved/`ready` task, satisfied blocking dependencies, available context, eligible executor profile, workspace/permission constraints) before creating any runtime session or mutating task state.
- **Idempotency.** `dispatchAttempt` with an already-accepted `dispatch_key` returns the existing attempt reference and creates no new execution. Concurrent duplicates are serialized or rejected with `DISPATCH_CONFLICT`; exactly one wins.
- **Asynchronous by default.** Dispatch returns promptly with a run reference; long execution must not hold the dispatch call open. Completion is learned via events where available and/or `getAttemptStatus` polling. An adapter must state which it supports.
- **Timeout.** Each dispatch carries an explicit timeout (adapter default must be declared). Timeout of the *runtime run* is not proof of framework failure or success: the attempt is reconciled from runtime state and recorded as timed-out/partial, then handled by retry policy.
- **Cancellation.** Where supported, cancellation stops the runtime run and is recorded on the attempt. Where unsupported, the adapter declares it and the operator (or a timeout) owns stopping; the attempt record must say so.

## Errors

Adapters return typed refusals, not silent failures. Minimum taxonomy:

| Code | Meaning | Retryable |
|---|---|---|
| `TASK_NOT_APPROVED` | Task is not in an approved/dispatchable state. | No — requires human approval or a state change. |
| `DEPENDENCY_BLOCKED` | A blocking dependency is unsatisfied or missing. | No — until the dependency completes. |
| `CAPABILITY_UNAVAILABLE` | No eligible executor profile satisfies the hard constraints. | Possibly — after environment/profile change. |
| `CONTEXT_MISSING` / `CONTEXT_INVALID` | Required context absent or failed validation. | After recompilation. |
| `WORKSPACE_CONFLICT` | Isolation/workspace requirement cannot be satisfied safely. | Possibly. |
| `POLICY_DENIED` | A governance gate denied the operation (dispatch, mutation, acceptance). | Only via the human/waiver path in Execution Governance. |
| `DISPATCH_CONFLICT` | Concurrent state transition lost the optimistic-concurrency check. | Yes — re-read state and retry the request. |
| `RUNTIME_UNAVAILABLE` | Runtime/authentication/connectivity failure before dispatch. | Yes, bounded. |
| `PARTIAL_FAILURE` | Runtime run ended with incomplete outputs or unknown side effects. | Via explicit new attempt after reconciliation. |
| `EVIDENCE_INCOMPLETE` | Evidence required for the requested transition is missing. | After evidence is produced/reviewed. |

Error responses carry a human-readable reason and the gate/rule that fired, so the orchestrator can report *which* precondition failed.

## State reconciliation

- The framework attempt record is the durable record; runtime state is the execution truth. Reconciliation merges runtime outcome into the attempt record and reports discrepancies (runtime claims success but evidence missing; runtime lost but framework still `in_progress`; unknown run id).
- Never infer success from a missing event, a timeout, or process exit alone.
- A reconciled runtime success moves the framework task at most to `review`. Transition to `done` additionally requires the acceptance gate of [Execution Governance](execution-governance.md) and [Verification](verification.md).
- Cancellation, failure, and partial results are recorded on the attempt with the same fidelity as success.

## Partial failure and recovery

- Side effects before failure (partial edits, created files, consumed steps) are inventoried in evidence (`changed-file summary`, workspace diff) so a follow-up attempt or a human can resume safely.
- Recovery is always a new attempt with a new `attempt_id` and a recompiled/revalidated context when task or project context changed; adapters must not resume silently into changed scope.
- Shared-state mutations (task status file, integration branch, worktree registry) are serialized and atomic at the adapter boundary; two concurrent transitions on the same task must produce one winner and one `DISPATCH_CONFLICT`, never a corrupted record.

## Unsupported behavior

- Mandatory operation unsupported ⇒ the adapter is not conformant for tasks that need it; dispatch for such tasks is refused with the typed code above.
- Optional operation unsupported ⇒ declared in the capability profile; the workflow proceeds with the documented fallback (e.g. polling instead of events, operator-managed cancellation, shared workspace only for read-only work).
- Enforcement unsupported ⇒ see Execution Governance: the framework must not pretend a prompt is a gate.

## Conformance

An adapter conforms when it: (1) publishes a capability profile in the Runtime Capability Model vocabulary; (2) implements the mandatory operations with the semantics above; (3) enforces the mandatory governance gates at operation/state boundaries (not only in prompts); and (4) demonstrates allowed/denied behavior for dispatch, reviewer mutation, and acceptance with behavioral tests.
