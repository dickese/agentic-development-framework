# Task Model

## Ownership

The proposed ownership baseline is that Framework Core owns the authoritative Task definition, dependency semantics, Task lifecycle, and permitted Task transitions; the Orchestrator owns the lifecycle and durable records of individual Execution Attempts. A Runtime owns its native session/run lifecycle; its identifiers are references attached to an Attempt, not substitutes for Task or Attempt identity. This boundary is under architectural evaluation and does not select an implementation engine or process topology.

The Core and Orchestrator are logical modules inside the Framework. This document does not prescribe whether they are separate processes or which persistence technology is used.

## Hierarchy

- **Initiative (optional):** groups outcomes; not required for every task.
- **Task:** independently acceptable deliverable with explicit scope and acceptance criteria.
- **Phase:** major stage in a workflow, such as implementation or verification.
- **Step:** bounded operation within a phase, such as editing a component or running a test.
- **Execution Attempt:** one concrete try at executing a Task or bounded step; owned by the Orchestrator.
- **Agent:** a dynamically assigned runtime resource, not a fixed child or authoritative state owner of a Task.

## Adaptive granularity

Create a separate task when one or more apply:
- It has an independently reviewable deliverable or acceptance criteria.
- It has distinct ownership/capability and can be executed independently.
- It has a meaningful dependency or parallelization boundary.
- It has a distinct risk, context, or release boundary.
- The parent would otherwise be too large to plan or verify reliably.

Keep work as a step when it is a small operation, refinement, or fix within the same deliverable, owner, and context. Do not create tasks for every CSS adjustment or test command.

Examples:
- Backend and frontend work may be separate tasks when each has a stable contract and independent acceptance.
- Integration is a task only when it produces an independently accepted deliverable; otherwise it is a phase.
- A scoped bug fix is normally one task containing reproduce → diagnose → fix → regression test → review.
- Visual polish within a feature remains a refinement step unless it has an independent deliverable.

## Task types

`feature`, `implementation`, `bugfix`, `visual`, `refactor`, `investigation`.

Task type describes intent. Workflow template describes the process. Do not conflate them.

## Task lifecycle (Core-owned)

`draft` → `ready` → `in_progress` → `review` → `done`.

Additional states: `blocked`, `failed`, `cancelled`. State transitions require recorded reasons where they are not straightforward.

- `ready`: approved and dependencies satisfied.
- `in_progress`: at least one authorized execution is active.
- `review`: execution finished and evidence is awaiting verification/acceptance.
- `done`: acceptance criteria are satisfied and acceptance is recorded by Core.
- `blocked`: cannot proceed due to a dependency, missing input, or environment issue.
- `failed`: attempts exhausted or terminal failure declared under Core policy; may be reopened by an explicit decision.
- `cancelled`: work is intentionally stopped through an authorized decision.

The Orchestrator may request a Task transition but cannot independently bypass Core validation or write authoritative Task state.

## Dependencies (Core-owned)

Represent dependencies as directed edges with a relation and optional required artifacts. A Task is dispatchable only when all blocking dependencies are satisfied. Detect cycles before approval. The Orchestrator consumes dependency readiness from Core; it does not redefine dependency semantics.

## Execution Attempts (Orchestrator-owned)

Each retry creates a new immutable Attempt record. Preserve:
- Task ID and Task revision.
- Attempt ID, attempt sequence, and dispatch/idempotency key.
- Selected executor profile and adapter/runtime identity/version.
- Runtime session/run reference(s), when exposed.
- Context package ID/revision/hash.
- Workspace/worktree reference and base revision.
- Attempt status, timestamps, retry/recovery relationship and reason.
- Collected outputs, evidence references, and reconciliation history.

A Task may have zero, one, or many Attempts. Attempt status does not replace Task status. A Runtime session completion is an observation used to reconcile the Attempt; it is not itself Task acceptance.

## Change control

The Task owner may propose changes to scope, dependencies, or acceptance criteria. Material changes require human approval and a new Task-spec revision before dispatch continues. Existing Attempts remain bound to the revision and context with which they were dispatched.

See [System Architecture](system-architecture.md), [Execution Governance](execution-governance.md), and [Runtime Adapter Contract](runtime-adapter-contract.md).
