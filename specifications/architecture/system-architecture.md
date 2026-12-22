# System Architecture

## Purpose

Provide a reusable control plane for human-governed software delivery across projects and execution runtimes. The framework coordinates work; it is not itself an agent runtime.

## Logical components

1. **Human interface:** captures requirements, brainstorms, reviews design, approves task plans, and accepts outcomes.
2. **Planning capability:** converts approved solution direction into task specifications and dependency graphs. It does not silently alter user-approved scope.
3. **Task and knowledge repository:** Git stores requirements, task specs, architecture constraints, ADRs, skills, and workflow templates.
4. **Orchestrator:** dispatches only approved, dependency-ready tasks; manages retries, context handoffs, and state reconciliation.
5. **Context compiler:** builds bounded, versioned context packages for each execution step or attempt.
6. **Capability registry and allocator:** matches task needs to available executor profiles.
7. **Execution backbone:** LoopForge provides workflow runtime, agents, sessions, workspaces, logs, artifacts, and approvals where supported.
8. **Verification and acceptance:** gathers evidence, applies risk-based checks, and requests human acceptance where required.

## Control flow

Human requirement → brainstorm/design → approved requirement → task decomposition → human approval → persist task graph → synchronize execution metadata → compile context → allocate executor → dispatch workflow → collect evidence → verify → human acceptance → update task and knowledge records.

## Ownership boundaries

| Concern | Authority |
|---|---|
| Requirement intent, solution direction, decomposition approval | Human |
| Draft task specs and proposed dependencies | Planning capability |
| Approved scope and acceptance criteria | Human-owned, versioned in Git |
| Dispatch, retries, runtime coordination | Orchestrator |
| Code and execution artifacts | Executor within granted workspace scope |
| Verification evidence | Automated checks and/or independent reviewer |
| Final acceptance | Human when required by policy |

Executors cannot redefine acceptance criteria or expand scope. Scope changes become proposals requiring approval.

## Reuse-first policy

Before implementing a capability, inspect LoopForge's installed version and documented interfaces. Reuse native workflow, agent, runtime, workspace, approval, logging, and artifact features. Add a thin adapter only where required. Do not duplicate process, session, sandbox, or scheduler infrastructure without demonstrated gaps.

## State separation

Keep three state machines distinct:
- Framework task lifecycle.
- LoopForge workflow/run/node lifecycle.
- Executor session lifecycle.

A successful runtime run may move a framework task to `review`, not directly to `done`.

## Reliability

Use idempotent dispatch keys, persist attempt identifiers, reconcile state from the execution backbone, retain attempt history, and make retries explicit. Never infer success solely from a missing event or timeout.

## Security

Keep credentials in the runtime's secret store. Never commit tokens, private prompts containing secrets, or unrestricted environment dumps. Grant least-privilege workspace and tool access.
