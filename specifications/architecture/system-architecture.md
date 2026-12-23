# System Architecture

## Purpose

Provide a reusable control plane for human-governed software delivery across projects and execution runtimes. The framework coordinates work; it is not itself an agent runtime.

## Logical components

1. **Human interface:** captures requirements, brainstorms, reviews design, approves task plans, and accepts outcomes.
2. **Planning capability:** converts approved solution direction into task specifications and dependency graphs. It does not silently alter user-approved scope.
3. **Task and knowledge repository:** Git stores requirements, feature designs, ADRs, repository-scoped implementation specifications, Feature Manifests, task specs, architecture constraints, skills, and workflow templates.
4. **Orchestrator:** dispatches only approved, dependency-ready tasks; manages retries, context handoffs, executor allocation, worktree ownership, integration coordination, and state reconciliation.
5. **Context compiler:** builds bounded, versioned context packages for each execution step or attempt.
6. **Capability registry and allocator:** matches task needs to available executor profiles.
7. **Execution backbone:** LoopForge provides workflow runtime, agents, sessions, workspaces, logs, artifacts, and approvals where supported.
8. **Verification and acceptance:** gathers evidence, applies risk-based checks, and requests human acceptance where required.
9. **Git delivery and workspace lifecycle:** applies task commit, feature integration, PR/merge, and safe worktree cleanup policies.

## Control flow

Human requirement → brainstorm/design → approved requirement → feature design and relevant ADRs → repository implementation specifications → task decomposition and traceability update → human approval → persist task graph → synchronize execution metadata → compile context → allocate executor and isolated worktree → dispatch workflow → collect evidence → verify/review → task commit → serialized feature integration → feature-level verification → PR/merge according to risk → worktree reconciliation and cleanup → update task and knowledge records.

## Ownership boundaries

| Concern | Authority |
|---|---|
| Requirement intent, solution direction, decomposition approval | Human |
| Draft task specs and proposed dependencies | Planning capability |
| Approved scope and acceptance criteria | Human-owned, versioned in Git |
| Dispatch, retries, runtime coordination, worktree lifecycle | Orchestrator |
| Code and execution artifacts | Executor within granted workspace/branch scope |
| Shared feature branch integration | Integration coordinator only |
| Verification evidence | Automated checks and/or independent reviewer |
| Final acceptance | Human when required by policy |

Executors cannot redefine acceptance criteria or expand scope. Requirements, feature design, ADRs, and repository implementation specifications are versioned source artifacts; tasks reference them rather than copying them. Scope or source changes become proposals requiring approval, followed by impact analysis and task/context reconciliation.

## Reuse-first policy

Before implementing a capability, inspect LoopForge's installed version and documented interfaces. Reuse native workflow, agent, runtime, workspace, approval, logging, and artifact features. Add a thin adapter only where required. Do not duplicate process, session, sandbox, or scheduler infrastructure without demonstrated gaps.

## State separation

Keep these state machines distinct:
- Framework task lifecycle.
- LoopForge workflow/run/node lifecycle.
- Executor session lifecycle.
- Managed worktree lifecycle.
- Git branch/PR delivery state.

A successful runtime run may move a framework task to \`review\`, not directly to \`done\`. Task completion, feature completion, PR merge, and worktree removal are separate events.

## Git and workspace safety

Each concurrent task receives an isolated writable worktree and branch. The orchestrator owns worktree registration and cleanup. Only the integration coordinator writes to the shared feature branch. Worktrees are removed only after execution has stopped, all required commits are integrated, and tracked/untracked changes and actual Git metadata have been checked. Ambiguous or dirty workspaces are retained.

See [Git Delivery Policy](git-delivery.md) and [Worktree Lifecycle Policy](worktree-lifecycle.md).

## Reliability

Use idempotent dispatch keys, persist attempt identifiers, reconcile state from the execution backbone, retain attempt history, and make retries explicit. Never infer success solely from a missing event or timeout. Git integration and cleanup operations must be serialized where they mutate shared state and must be safely reconcilable after partial failure.

## Security

Keep credentials in the runtime's secret store. Never commit tokens, private prompts containing secrets, or unrestricted environment dumps. Grant least-privilege workspace and tool access.
