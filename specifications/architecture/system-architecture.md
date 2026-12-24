# System Architecture

## Purpose

Provide a reusable, human-governed framework for planning and coordinating software delivery across projects and execution runtimes. The Framework owns workflow semantics and execution coordination; it does not implement the model/tool execution environment itself.

## Logical components

1. **Human interface:** captures requirements, participates in brainstorming/design, approves material plans and scope, and accepts outcomes when policy requires.
2. **Framework Core:** owns durable development knowledge and workflow semantics: requirements and feature artifacts, Task definitions and dependency semantics, Task lifecycle, context/skill policies, governance rules, verification criteria, and acceptance decisions.
3. **Orchestrator:** an internal Framework component that coordinates execution: scheduling ready Tasks, applying allocation policy, managing Execution Attempts, concurrency, dispatch, retries, recovery, reconciliation, and coordination of workspaces/integration.
4. **Runtime Adapter Contract:** a runtime-neutral boundary used by the Orchestrator to request and observe execution capabilities.
5. **Runtime-specific adapters:** translate the contract to a concrete runtime's supported APIs and report capabilities, limitations, events, and outcomes. OpenCode is the first integration target; LoopForge remains optional.
6. **Runtime:** an external execution provider that owns its sessions, agents/subagents, model and tool interactions, runtime permissions, and native execution lifecycle.
7. **Git-backed knowledge repository:** stores requirements, feature designs, ADRs, repository implementation specifications, Feature Manifests, Task specs, architecture constraints, skills, and workflow templates.
8. **Verification and acceptance:** Core defines the criteria and authority; Orchestrator coordinates evidence collection/review; runtime and tools provide raw execution outputs and evidence.
9. **Git delivery and workspace lifecycle:** Framework policy governs task commits, feature integration, PR/merge, and safe worktree cleanup; Orchestrator coordinates those operations.

## Ownership boundaries

| Concern | Owner / authority | Responsibilities of other components |
|---|---|---|
| Requirement intent, product priorities, material scope approval | Human | Core records approved, versioned decisions and artifacts. |
| Requirement, Feature Design, ADR, Implementation Spec, Feature Manifest | Core | Orchestrator reads references needed to schedule and execute work. |
| Task schema, dependency semantics, Task lifecycle and transitions | Core | Orchestrator requests permitted transitions and consumes ready/blocked state. |
| Context and skill policy; task-specific context package semantics | Core | Orchestrator requests/coordinates compilation and delivers the package through an adapter. |
| Governance, approval rules, verification criteria, acceptance policy | Core | Orchestrator checks/requests authorization at workflow boundaries; Adapter maps enforceable constraints to runtime controls. |
| Scheduling, concurrency, allocation execution, Execution Attempt lifecycle, retry/recovery/reconciliation | Orchestrator | Core supplies policy and Task state; Adapter supplies runtime operations and observations. |
| Runtime capability discovery and runtime-specific mapping | Runtime Adapter | Orchestrator uses reported capabilities for allocation; Core defines runtime-independent requirements/policy. |
| Sessions, agents/subagents, model calls, tool calls, native runtime permissions and runtime events | Runtime | Adapter exposes the supported subset; Orchestrator tracks references and outcomes. |
| Workspace/worktree coordination and Git integration lifecycle | Orchestrator under Core policy | Adapter/runtime may provide native workspace primitives; Git operations remain subject to Framework policy. |
| Evidence collection | Orchestrator coordinates; Adapter/Runtime provide | Core defines evidence requirements and evaluates acceptance. |
| Final Task acceptance and transition to `done` | Core | Orchestrator submits evidence and requests the transition; Runtime cannot accept a Task. |

**Ownership means authority over the authoritative state and decisions, not exclusive ability to read data or invoke operations.** Components may expose capabilities through functions, typed APIs, SDKs, events, CLI commands, tools, or persistence interfaces. Tool-calling is not a mandatory communication mechanism between internal modules.

## State separation

Keep at least these state machines distinct:

- **Task lifecycle (Core-owned):** business/workflow state such as `draft`, `ready`, `in_progress`, `review`, and `done`.
- **Execution Attempt lifecycle (Orchestrator-owned):** one concrete try to execute a Task or bounded step. A Task may have multiple immutable attempts.
- **Runtime session/run lifecycle (Runtime-owned):** session, agent and run state as defined by the selected runtime.
- **Workspace/worktree lifecycle (Orchestrator-coordinated):** reservation, use, integration eligibility, cleanup eligibility and removal under Framework policy.
- **Git delivery state:** branch, commit, PR and merge state, observed from Git hosting and repositories.

A runtime completion event updates/reconciles an Attempt; it does not directly complete a Task. A successful Attempt can move a Task at most to `review`. Only Core may authorize the Task transition to `done` after required verification, evidence and approvals are satisfied.

## Interaction model

The Framework Core and Orchestrator are logical modules within the Framework. They may initially run in the same process and communicate through typed application interfaces; they do not need to expose network services or agent-facing tools to one another.

The Orchestrator depends on the Runtime Adapter Contract rather than a vendor SDK. A runtime adapter may use a runtime SDK/API, plugin tool, CLI, event stream, or a combination. The selected transport is an implementation detail and must not move ownership of Task or Attempt state into the runtime.

Events and polling are observations, not authority transfers: the Adapter reports runtime facts; the Orchestrator reconciles Attempt state; Core validates Task transitions.

## Control flow

Human requirement and design → Core persists approved artifacts and Task graph → Core exposes dispatchable Task information → Orchestrator schedules and allocates → Orchestrator creates an Attempt and requests execution through an Adapter → Runtime creates/manages sessions and agents → Adapter reports status/results → Orchestrator reconciles the Attempt and collects evidence → Core-governed verification/acceptance → Core records Task transition → Orchestrator coordinates Git delivery and workspace lifecycle under policy.

Planning, brainstorming, approval, and material scope changes remain human-governed. The Orchestrator does not autonomously redefine approved scope or acceptance criteria.

## Reliability

Persist Attempt identity and dispatch idempotency before causing runtime side effects. Preserve attempt history; retries create new attempts. Reconcile after restarts using runtime references and runtime observations. Never infer success solely from a missing event, timeout, or process exit. Serialize conflicting operations on the same Task, Attempt, workspace, or shared Git target.

## Runtime independence

The Framework owns orchestration semantics but does not prescribe a specific orchestration engine, process topology, persistence technology, or runtime SDK. Prefer the smallest implementation that satisfies the contracts. OpenCode is the first adapter target; other adapters must not require changes to Core workflow semantics.

## Security

Keep credentials in the runtime's secret store. Grant least-privilege workspace and tool access. Runtime prompts and agent instructions are advisory; mandatory governance must be enforced at guarded operation boundaries, not by prompt text alone.

See [Ownership Boundaries and Issue #5 Migration](ownership-and-issue-5-migration.md), [Task Model](task-model.md), [Agent Allocation](agent-allocation.md), [Execution Governance](execution-governance.md), [Runtime Adapter Contract](runtime-adapter-contract.md), and [Risk-Based Verification](verification.md).
