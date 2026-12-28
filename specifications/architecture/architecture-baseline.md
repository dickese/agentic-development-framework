# Architecture Baseline: Ownership and Engineering Capabilities

## Status
**Proposed working architecture baseline for review**. This consolidates the ownership direction and establishes Engineering Capability Architecture as a cross-cutting concern. It is not a final ADR or an implementation decision.

This baseline does not select an Orchestrator engine, runtime API/SDK, process topology, persistence technology, tool protocol, environment provider, or deployment model. It does not authorize code refactoring, branch merging, or deletion.

## 1. Architectural intent
The Framework is a reusable, human-governed system for autonomous software delivery. Agents should be able to execute bounded engineering work, observe real outcomes, verify changes, repair failures, and produce reviewable delivery artifacts.

The architecture has three complementary concerns:
1. **Workflow authority and governance:** authorized work, constraints, approval, verification requirements and acceptance.
2. **Execution coordination:** scheduling, executor allocation, Attempts, concurrency, retry, recovery and reconciliation.
3. **Engineering capabilities and environments:** concrete engineering operations, the environments in which they run, and observable results/evidence.

Engineering Capability Architecture is cross-cutting. It is not a fourth owner of Task or Attempt state.

## 2. Logical ownership baseline

| Concern | Authoritative owner | Adjacent responsibilities |
|---|---|---|
| Requirement intent, priorities and material scope approval | Human | Core records approved, versioned decisions |
| Requirements, feature artifacts, ADRs, approved implementation constraints | Framework Core | Orchestrator consumes approved references |
| Task schema, identity/revision, dependencies, lifecycle and transitions | Framework Core | Orchestrator reads readiness and requests validated transitions |
| Workflow semantics, skill/context policy and context package semantics | Framework Core | Orchestrator coordinates compilation and delivery |
| Approval, authorization, verification criteria and acceptance policy | Framework Core | Orchestrator coordinates guarded operations; Adapter/Runtime enforce supported controls |
| Scheduling, concurrency, allocation execution, Attempt lifecycle, retry, recovery and reconciliation | Framework Orchestrator | Core supplies policy; Adapter reports runtime capabilities and observations |
| Runtime capability discovery and runtime-specific translation | Runtime Adapter | Orchestrator consumes profiles; Core defines runtime-independent requirements |
| Native sessions, agents/subagents, model/tool execution, runtime permissions and events | External Runtime | Adapter exposes supported contract and limitations |
| Environment provisioning and workspace/worktree coordination | Orchestrator under Core policy | Environment providers provision resources; Runtime may expose native workspace primitives |
| Engineering capability contracts and composition conventions | Framework architecture/specifications | Providers implement; skills/workflows consume |
| Raw command output, test reports, screenshots, logs and artifacts | Tools, providers or Runtime produce | Orchestrator binds/collects; Core defines acceptance meaning |
| Final Task acceptance and transition to `done` | Framework Core | Orchestrator submits evidence; Runtime cannot accept |

Ownership means authority over authoritative state and decisions, not exclusive read access or ability to invoke operations.

Keep state domains distinct:
- **Task:** Core-owned authoritative work item and lifecycle.
- **Execution Attempt:** Orchestrator-owned immutable record of one execution try.
- **Runtime session/run:** Runtime-owned resource referenced by an Attempt.
- **Environment/workspace:** resources associated with an Attempt; lifecycle coordinated by Orchestrator.
- **Engineering operation/evidence:** outputs associated with an Attempt and, where relevant, a tested source revision.

A retry creates a new Attempt. Runtime completion is an observation, not Task acceptance. A successful Attempt can move a Task at most to review; only Core may accept it.

Core and Orchestrator may initially be modules in one process with typed interfaces. Separate services, agent-facing tools between them, or a particular persistence technology are not required.

On the Issue #7 implementation branch, these responsibilities are co-located in the OpenCode adapter package. Task intent and acceptance rules remain Core concerns, while the Orchestrator builds the readiness snapshot, allocates and reconciles Attempts, and coordinates retry and recovery. The adapter maps those operations to OpenCode sessions, agents, models, and tools. [ADR-001](adr-001-operational-orchestrator.md) records the narrower implementation decision; artifact-first planning and stage-independent external references remain [Issue #9](https://github.com/dickese/agentic-development-framework/issues/9).

## 3. Engineering Capability Architecture

### 3.1 Definition
An **Engineering Capability** is a reusable, discoverable ability to perform or observe an engineering operation in a defined context. Examples include repository modification, shell execution, dependency setup, build/test, browser automation, DOM and network inspection, screenshot capture, API/database checks, log retrieval, Git delivery and CI status inspection.

Capabilities describe what can be done and under which constraints. They do not define the full workflow or grant workflow authorization.

### 3.2 Terminology

| Concept | Meaning | Example |
|---|---|---|
| Tool | Concrete callable operation/interface | Playwright action, shell command, Git CLI |
| Capability | Reusable engineering ability exposed by tools/providers | Browser automation, integration testing |
| Capability provider | Implements/exposes a capability | Playwright, local shell, GitHub API, test runner |
| Environment | Isolated context/resources where operations execute | Worktree, dependencies, services, browser |
| Environment provider | Provisions/manages environments | Local process manager, Docker Compose, remote devbox |
| Skill | Instructions for an agent to use capabilities correctly | Visual verification procedure |
| Workflow | Ordered process, dependencies, gates and outcomes | Implement → build → test → browser verify → repair |
| Runtime | Executes agents, models and tool interactions | OpenCode |
| Runtime Adapter | Maps Framework requests/observations to a Runtime | OpenCode adapter |

A tool may contribute to multiple capabilities; a capability may have multiple providers. Skills compose capabilities; workflows compose skills, capabilities and policy gates.

Do not require every tool to be MCP. Use the simplest suitable interface: native runtime tool, CLI, library/SDK, service API, event interface or MCP. Standardize capability contracts, not a universal protocol.

### 3.3 Initial capability taxonomy
1. **Repository and Workspace:** repository inspection/editing, diff/status, worktrees, isolation, integration and cleanup.
2. **Shell and Process Execution:** command execution, environment configuration, process lifecycle, readiness, timeout and exit status.
3. **Build and Test:** dependency setup, build, lint, type-check, unit/integration/E2E/regression tests and structured reports.
4. **Browser and UI Engineering:** browser lifecycle, navigation/interaction, DOM/accessibility inspection, screenshots, responsive checks, console/network observations and visual comparison.
5. **Backend, API and Data:** API checks, database inspection, migrations, test data and service health.
6. **Observability and Diagnostics:** logs, browser console/network, traces, metrics, runtime errors and diagnostic bundles.
7. **Git and Delivery:** branch/commit/diff, PR operations, CI status and review feedback.
8. **External/Platform Validation:** simulator/device, deployment preview, hosted CI and external integration checks when needed.

Cross-cutting properties include availability, supported operations, input/output schemas, permissions, isolation, cost/latency, timeout/cancellation, idempotency, reliability and evidence support.

### 3.4 Capability contract and discovery
The later specification must define:
- stable capability identifier/version;
- provider identity/version and implementation reference;
- supported operations and input/output schemas;
- preconditions and compatible environment/resource types;
- permissions, mutation scope and isolation guarantees;
- timeout, cancellation, idempotency and failure semantics;
- availability and operational constraints;
- evidence/artifact types and retrieval method;
- limitations and unsupported operations;
- declared versus verified capability status.

Discovery distinguishes **declared**, **verified** and **unknown** support. A declaration alone cannot satisfy a governance-critical requirement. Filter hard constraints before scoring preferences. Missing required capabilities block dispatch or require an explicitly authorized fallback; verification must never be silently downgraded.

Keep two related discovery views separate:
- **Engineering capability discovery:** tools/providers and environment operations available for the Task.
- **Runtime capability discovery:** agent profiles, subagents, session control, context injection, hooks, native permissions and runtime tool access.

Issue #5's Runtime Capability Model describes Runtime/executor facts; it does not replace the broader Engineering Capability Architecture.

### 3.5 Environment lifecycle
An execution environment is the concrete, Attempt-associated context for capabilities. It may include a worktree, dependencies, configuration, services, database, application processes, browser sessions, test data and artifacts.

The Orchestrator coordinates a lifecycle:
1. Resolve approved Task revision and required capability/environment profile.
2. Select or provision an isolated workspace/environment.
3. Prepare dependencies, configuration and services.
4. Start processes and wait for explicit readiness/health conditions.
5. Bind Runtime session and capability providers to the correct environment.
6. Let the agent execute, inspect, verify and repair within authorized scope.
7. Collect results, logs, reports, screenshots and evidence.
8. Stop, retain or clean up resources under policy.

Separate **Environment Providers** from **Capability Providers**. Docker Compose may provision services while Playwright provides browser automation against that environment. Different environment providers may expose the same logical capabilities.

Browser sessions, reports and screenshots must be associated with the correct Attempt/environment. Evidence should identify Task revision and, where applicable, commit SHA, workspace revision, provider/tool version and capture time.

### 3.6 Skills and workflow composition
- Skills are canonical, versioned instructions declaring triggers, prerequisites, required capabilities, procedure, outputs, failure handling and evidence expectations.
- Workflow templates define phase/step order, dependencies, policy gates, retry/refinement behavior and expected artifacts.
- Workflows may select different providers based on project/environment configuration without changing semantic intent.
- Skills must not claim unavailable capabilities. Prompts alone do not enforce permissions or acceptance.
- Keep reusable capability guidance separate from project setup and runtime-specific adapter guidance.

### 3.7 Verification and evidence
Core owns verification policy, risk tiers, acceptance criteria and the meaning of sufficient evidence. Orchestrator coordinates verification and associates evidence with the Attempt. Providers and Runtime produce raw observations/artifacts.

Evidence should be traceable to Task ID/revision, Attempt ID, environment/workspace and tested source revision, capability/provider and tool versions, operation/check identity, outcome, timestamps and artifact references/hashes where applicable.

UI evidence may include browser actions, viewport, screenshots, console/network errors and comparison findings. A screenshot alone does not prove functional correctness. Build/test evidence should preserve command identity, exit status and structured report references. Provider success cannot accept a Task.

### 3.8 Runtime compatibility
Engineering capabilities must not be hardwired to OpenCode or another Runtime.
- Runtime Adapters expose runtime-specific execution mechanisms and report actual Runtime capabilities.
- Capability Providers expose engineering operations independently where practical.
- Runtime-native tools and external CLI/API capabilities may coexist.
- Framework resolves requirements/constraints before dispatch; Adapter maps execution requests and reports limitations.
- A Runtime unable to enforce a mandatory policy or provide a required capability must be rejected for that Task or used only through an explicitly authorized alternative.
- OpenCode remains the first integration target; LoopForge remains optional.

## 4. Relationship to canonical documents
- `specifications/architecture/system-architecture.md`: high-level components and ownership.
- `task-model.md`: Task semantics/lifecycle; Attempt ownership is Orchestrator.
- `agent-allocation.md`: allocation policy/procedure; consumes capability requirements and runtime profiles, without duplicating capability contracts.
- `runtime-adapter-contract.md`: Runtime integration boundary.
- `runtime-capability-model.md`: Runtime/executor capabilities, not all engineering capabilities.
- `verification.md`: risk tiers, evidence expectations and acceptance.
- `skill-governance.md` and `skill-selection.md`: skill governance and selection.
- [engineering-capability-architecture.md](engineering-capability-architecture.md) defines the Hybrid capability contract, taxonomy/discovery, provider integration, environment lifecycle, workflow composition and evidence model.

## 5. Orchestration principle
Keep Orchestrator small and deterministic: obtain authorized ready work; select eligible executor and capability/environment providers; create an immutable Attempt; provision/associate environment; dispatch through Adapter; monitor and coordinate verification; collect/bind evidence; request Core acceptance; manage retry, recovery, reconciliation and cleanup.

The agent owns the inner engineering loop within its authorized Attempt: inspect → implement → execute checks → observe → diagnose → repair → re-check → report. Framework controls scope, permissions, environment boundaries, budgets, required checks and acceptance. Agent cannot self-authorize policy changes or declare Task completion.

## 6. Explicitly unresolved
Orchestrator engine/library; persistence/concurrency mechanism; process topology; capability schema/registry implementation; local/container/remote environment defaults; browser provider/integration; local versus hosted CI; evidence storage/retention/transport; and which operations are Framework services versus Runtime-native tools remain open.

## 7. Design principles
1. Preserve Core / Orchestrator / Runtime ownership.
2. Engineering Capability Architecture is cross-cutting, not a new state owner.
3. Separate engineering capabilities from runtime capabilities.
4. Separate Environment Providers from Capability Providers.
5. Reuse mature tools and native runtime features; standardize integration contracts rather than rebuilding them.
6. Make verification executable and observable, not merely prompt instructions.
7. Bind evidence to Task revision, Attempt, environment and tested source revision.
8. Keep policy authority in Core and execution coordination in Orchestrator.
9. Keep Runtime adapters replaceable: OpenCode first, LoopForge optional.
10. Defer implementation technology until justified by contracts and use cases.
