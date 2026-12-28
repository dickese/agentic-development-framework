# Ownership Boundaries and Issue #5 Migration

## Status and scope

This document records a **provisional ownership baseline under evaluation** and a migration assessment for `feature/issue-5-opencode-runtime`.

The Core / Orchestrator / Runtime responsibility split is the working model used for comparison and documentation alignment; it is not a final Architecture Decision Record and does not irrevocably select deployment topology. It does **not** decide the Orchestrator's implementation engine, process topology, persistence technology, or whether any external orchestration primitive will be reused.

This is a documentation and migration-planning artifact only. It does not authorize code refactoring, branch deletion, branch merging, or runtime-engine selection.

## Ownership model

| Area | Framework Core | Framework Orchestrator | Runtime Adapter | Runtime |
|---|---|---|---|---|
| Requirements and feature artifacts | Owns definitions and approved revisions | Reads relevant references | No ownership | No ownership |
| Task definitions, dependency semantics, Task lifecycle | Owns authoritative state and transition rules | Reads readiness; requests authorized transitions | No ownership | No ownership |
| Context/skill policy and package semantics | Owns policy and expected content | Coordinates compilation and delivery for an Attempt | Transports context using supported mechanisms | Consumes context |
| Governance, approval, verification and acceptance policy | Owns rules and acceptance authority | Applies workflow coordination and requests guarded operations | Maps enforceable rules to runtime controls and reports gaps | Enforces native permissions/controls |
| Scheduling and concurrency | Supplies policy/constraints | Owns decisions and coordination | Reports runtime limits/capabilities | Enforces native session/agent limits |
| Agent/executor allocation | Owns runtime-independent policy and Task requirements | Discovers eligible profiles, selects and records one | Reports actual profile capabilities | Exposes available agents/models/tools |
| Execution Attempt lifecycle and durable Attempt history | Defines required invariants, not Attempt ownership | Owns Attempt creation, state, retry, recovery and reconciliation | Performs runtime operations and returns observations | Owns native run/session lifecycle only |
| Session, agent/subagent, model and tool execution | No ownership | Requests and tracks through Adapter | Translates Framework requests to runtime APIs | Owns execution and native resources |
| Workspace/worktree and Git delivery coordination | Owns policy | Coordinates lifecycle, isolation, integration and cleanup | May expose runtime-specific workspace primitives | May provide native workspace/session support |
| Evidence | Defines evidence requirements and acceptance meaning | Coordinates collection, binds evidence to Attempt | Collects/transports runtime outputs and evidence | Produces raw outputs/logs/artifacts |
| Task acceptance | Sole Framework authority | Submits evidence and requests transition | Cannot accept | Cannot accept |

### Authority rules

1. Ownership is authority over authoritative state and decisions, not exclusive read access.
2. Core and Orchestrator are logical modules inside the Framework. They may initially communicate through in-process typed interfaces; separate services, network APIs, and agent-facing tools are not required.
3. Tool calling is not the mandatory communication model. Use the simplest suitable interface: function/API, SDK, event, CLI, or tool at the relevant boundary.
4. The Orchestrator depends on a runtime-neutral Adapter Contract, not directly on a vendor SDK.
5. Runtime events are observations. The Adapter reports runtime facts; the Orchestrator reconciles Attempt state; Core validates Task transitions.
6. A Runtime cannot mutate authoritative Task state or declare Framework acceptance. A successful runtime run can move a Task at most to `review`.
7. A retry creates a new immutable Attempt. It does not overwrite the failed Attempt or create a new Task.
8. Prompts and skills are advisory. Mandatory governance must be enforced at guarded operation boundaries.

## Issue #5 branch migration assessment

Target branch: `feature/issue-5-opencode-runtime`  
Reviewed branch head: `e5a23f55e4990d15efaccc80888c3d91a1075269`

The table describes the intended disposition if the Issue #5 work is later integrated. It is not an instruction to perform the migration now. Issue #5's original scope and acceptance criteria should also be revisited before implementation resumes: its current architecture-boundary text does not yet name the Orchestrator as the owner of Attempt lifecycle/scheduling, and its non-goal against building a generic scheduler must be clarified so it does not accidentally prohibit Framework-owned coordination.

**Issue #7 branch status:** [ADR-001](adr-001-operational-orchestrator.md) implements allocation, Attempt reconciliation, and a dedicated OpenCode session on top of the guarded operator workflow. Task YAML and the task-keyed overlay are used together; the operator CLI records approval and acceptance in that overlay. This is a co-located implementation of part of the ownership model. The Issue #5 assessment below remains historical, and the artifact-first planning prerequisite remains [Issue #9](https://github.com/dickese/agentic-development-framework/issues/9).

| Existing path / area on Issue #5 | Current responsibility observed | Target owner / disposition | Migration guidance |
|---|---|---|---|
| Issue #5 description / acceptance criteria | Defines Core ownership and adapter enforcement but does not explicitly establish the Orchestrator's Attempt/scheduling ownership; its non-goal discourages a generic scheduler. | Update issue scope after architecture review | Add the Core–Orchestrator boundary and clarify that the Framework may own minimal deterministic scheduling/Attempt coordination while reusing runtime execution primitives. Do not imply a decision to build a large generic engine. |\n| `specifications/architecture/system-architecture.md` | Describes Core, Orchestrator, adapters, runtime and state separation, but has some broad/overlapping ownership language. | Core + Orchestrator + Runtime boundary | Align with the ownership table in this document. Keep the Framework-owned Orchestrator and external Runtime distinction explicit. |
| `specifications/architecture/task-model.md` | Defines Task lifecycle and Attempts, but Attempt authority is not explicit enough. | Task = Core; Attempt = Orchestrator | Keep Task schema/semantics in Core. Make Attempt an independently owned immutable execution record; runtime IDs are references. |
| `specifications/architecture/agent-allocation.md` | Defines capability matching, scoring and fallback pipeline. | Policy = Core; allocation execution = Orchestrator; discovery = Adapter | Core owns requirements and policy. Orchestrator executes filtering/scoring/selection and records rationale. Adapter only discovers/reports capabilities. |
| `specifications/architecture/runtime-adapter-contract.md` | Contract includes context delivery, dispatch, status, cancellation, evidence, workspace and reconciliation; adapter also appears responsible for dispatch gates and durable Attempt reconciliation. | Runtime Adapter boundary | Keep runtime capability discovery, context transport, dispatch, status, cancel, raw evidence collection and runtime-reference lookup. Move scheduler, retry policy, Attempt persistence/state transitions and workflow reconciliation authority to Orchestrator. Adapter reports runtime truth; it must not own the Attempt record. |
| `specifications/architecture/runtime-capability-model.md` | Defines runtime-neutral capability vocabulary and enforcement descriptors. | Shared contract; Core defines required capabilities, Adapter reports facts, Orchestrator consumes | Mostly retain. Clarify capability values as declared/verified/unknown where necessary; do not let a runtime claim satisfy an unverified governance-critical requirement. |
| `specifications/architecture/execution-governance.md` | Says Core owns governance, but also says Core evaluates readiness and allocates eligible roles; adapter performs enforcement and transition gates. | Policy/authorization = Core; coordination = Orchestrator; runtime enforcement = Adapter/Runtime | Separate policy decision from enforcement mechanism. Core owns approval and acceptance rules; Orchestrator coordinates guarded dispatch and transitions; Adapter enforces runtime-specific controls and reports unsupported/bypass paths. |
| `specifications/architecture/verification.md` | Defines risk tiers, evidence, independence, visual verification and acceptance. | Policy/criteria = Core; collection orchestration = Orchestrator; raw evidence = Adapter/Runtime | Retain policy and evidence semantics. State that Orchestrator coordinates checks/review and binds evidence to an Attempt; Core decides whether Task acceptance conditions are met. |
| `skills/adapters/opencode/SKILL.md` | Explains OpenCode as executor/runtime adapter and canonical skill/context loading. | Runtime-specific guidance | Retain. Remove any instruction that gives OpenCode ownership of Framework scheduling, Attempt lifecycle, retry/recovery or Task acceptance. |
| `skills/adapters/loopforge/SKILL.md` | Calls LoopForge optional and says Core retains dispatch and acceptance authority; discourages rebuilding scheduler. | Optional Runtime Adapter guidance | Retain runtime-specific mapping guidance, but revise language that implies LoopForge owns the Framework scheduler or Attempt lifecycle. Reuse LoopForge primitives only behind the Adapter Contract and only where ownership remains with Framework. |
| `adapters/opencode/index.mjs` | Exposes plugin tools including dispatch, recover, status, cancel and review. | Runtime Adapter surface, with thin integration entry points | Keep only runtime-facing operations and adapter integration. Move orchestration commands to Framework Orchestrator APIs/tools. A plugin may expose Framework tools, but it must not be the authoritative scheduler or Attempt manager. |
| `adapters/opencode/artifacts.mjs` | Contains local artifact/task loading, context assembly, lock helpers and JSON execution ledger. | Split across Core and Orchestrator | Task/artifact validation and context semantics belong to Core. Durable Attempt ledger, idempotency and Attempt locking belong to Orchestrator. Keep adapter-local helpers only for runtime-specific transport/serialization. |
| `adapters/opencode/governance.mjs` | Mixes workspace validation/snapshot, dispatch preparation, dependency checks, profile selection, Attempt reservation and reconciliation. | Split across Core, Orchestrator and Adapter | Core: Task/dependency/approval/acceptance validation. Orchestrator: schedule, allocate, reserve Attempt, concurrency, retry/reconcile. Adapter: OpenCode session dispatch/status/cancel, native permission mapping and runtime evidence collection. Workspace primitives may be exposed by Adapter; lifecycle policy and coordination stay with Orchestrator. |
| `adapters/opencode/operator.mjs` | CLI directly invokes ledger, approval, status and acceptance operations. | Framework operator interface | Convert conceptually into a thin client of Core/Orchestrator application interfaces. It must not directly mutate Adapter-owned or duplicated Task/Attempt state. |
| `adapters/opencode/agents/framework-coordinator.md` | Coordinator agent may plan/coordinate work from within OpenCode. | Reassess; non-authoritative helper only | Keep only if it performs a bounded reasoning task. It must not replace deterministic scheduling, allocation, Attempt management or Core approval/acceptance authority. |
| `adapters/opencode/agents/framework-reviewer.md` | Runtime reviewer role with constrained permissions. | Runtime-specific reviewer profile | Retain if useful. Reviewer produces review evidence; Core policy determines whether independent review is required and whether evidence satisfies acceptance. |
| `adapters/opencode/governance.test.mjs` | Tests combined governance, ledger and adapter behavior. | Split test ownership | Preserve behavioral coverage. Move/duplicate tests with the corresponding Core and Orchestrator modules; keep adapter tests for runtime permission mapping and session operations. |
| `adapters/opencode/README.md` and package metadata | Describes adapter package, setup and current feature scope. | Runtime Adapter documentation | Update after contract and code boundaries are migrated; document only adapter responsibilities and supported OpenCode operations. |
| `execution-history/opencode/*` (runtime data path) | Stores task-keyed execution history/Attempt data for the OpenCode implementation. | Orchestrator-owned execution store | Treat as legacy data to migrate or read compatibly during transition. Do not make OpenCode-specific storage the canonical Attempt store. Storage technology remains undecided. |

## Migration principles

- **Do not rewrite first.** Preserve behavior and tests while moving each responsibility to its owner.
- **Separate policy from enforcement.** Core owns the rule; Orchestrator coordinates the guarded operation; Adapter/Runtime enforce the runtime-specific mechanism.
- **Separate Task from Attempt.** Core's Task record must not become a mirror of runtime session state. Orchestrator owns Attempt records and references runtime IDs.
- **Keep the Adapter thin.** It may discover capabilities, deliver context, create/query/cancel runtime executions, collect raw outputs, and map native permissions. It must not schedule Framework Tasks or decide acceptance.
- **Avoid duplicate stores.** There must be one authoritative Task state and one authoritative Attempt store. Do not maintain competing ledgers in Core, Orchestrator, and Adapter.
- **Keep runtime integration replaceable.** OpenCode-specific behavior stays behind the Adapter Contract. LoopForge remains optional.
- **Do not choose implementation technology here.** JSON vs SQLite, SDK vs HTTP server, embedded vs separate process, and reuse of external orchestration primitives remain open decisions.

## Open questions intentionally deferred

1. Which Orchestrator execution primitives should be implemented directly versus reused from an existing library/project?
2. What is the minimum durable Attempt store and concurrency mechanism for the intended local-first deployment?
3. Should the Orchestrator and Runtime Adapter run in one process or separate processes for the first implementation?
4. Which OpenCode SDK/API integration mode is stable for the user's installed version?
5. Which workspace operations belong in the Framework workspace service versus a runtime adapter capability?

These questions must be answered by a later architecture/implementation decision, not inferred from this ownership alignment.
