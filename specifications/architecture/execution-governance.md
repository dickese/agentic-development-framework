# Execution Governance

Framework Core owns governance. The human approves scope, material changes, and acceptance when required. Core evaluates readiness, allocates eligible roles, and authorizes transitions. Adapters translate those decisions into runtime operations, enforce the constraints on each operation, and report outcomes. Operators and privileged extensions belong to the trusted computing base.

| Enforcement level | Purpose |
|---|---|
| Advisory | Prompts and skills guide decisions; they do not grant authority. |
| Runtime policy | Deny unauthorized tools and workspace access using native controls. |
| Guarded operation | Validate current authorization immediately before dispatch or other side effects. |
| Mandatory transition gate | Validate current state and evidence atomically before recording acceptance. |

Adapters declare verified enforcement and known gaps in the [capability model](runtime-capability-model.md). If a mandatory control is unsupported or unverified, refuse the affected operation. Use another eligible profile or a human-operated step only if it meets the same policy. Prompts cannot substitute for mandatory controls.

## Dispatch and scope

Dispatch requires a valid task, human approval bound to the approved task revision, satisfied blocking dependencies and required artifacts, validated context, and an eligible profile and workspace that enforce the approved permissions. Recheck these at the dispatch boundary for every new attempt. See [Task Model](task-model.md), [Agent Allocation](agent-allocation.md), and the [Runtime Adapter Contract](runtime-adapter-contract.md).

Executors work only within approved scope and workspace grants. Material changes pause affected work until the human approves the revised scope. Executors cannot issue approvals or accept their own results; a coordinator may request dispatch and gather evidence without assuming approval authority.

## Review and acceptance

Where independence is required, bind review evidence to a distinct authorized reviewer and the output revision. A read-only role must have no supported implementation mutation path, including edit, shell, Git, delegated work, and extension tools. Use deny-by-default tool access or stronger isolation if the runtime cannot characterize all paths.

Only a guarded operation may record `done`. Require an execution result, evidence for every required criterion and check, any required independent review, and any required human acceptance approval, bound to the task and output revisions. Failed checks, stale evidence, and missing approvals block acceptance. Runtime success alone cannot accept a task. [Verification](verification.md) defines tiers and evidence; [Task Model](task-model.md) defines lifecycle.
