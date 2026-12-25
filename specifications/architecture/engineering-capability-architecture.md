# Engineering Capability Architecture

## Status

**Working architecture specification for the MVP vertical slice.** This document defines the Framework-level contract and composition model for engineering capabilities. It is intended to guide repository alignment and a bounded implementation; it is not a decision to build a generic tool platform.

The selected direction is **Hybrid**:
- The Framework defines capability vocabulary, contracts, workflow requirements, compatibility rules, and evidence expectations.
- Providers may be supplied by the Runtime, project scripts, local CLI/tools, libraries/SDKs, MCP integrations, or external services.
- The Framework discovers and selects compatible providers for a workflow; it does not require every operation to pass through one protocol or central tool gateway.
- Reuse existing providers wherever practical. Add Framework-owned glue only for missing contracts, policy enforcement, lifecycle coordination, or evidence traceability.

This document does not select a registry technology, schema serialization format, provider SDK, process topology, persistence layer, or universal invocation protocol.

## 1. Purpose and scope

The Framework must let an agent complete a bounded engineering loop in a real project: inspect and modify source, run project checks, start the application, interact with it through a browser, observe failures, repair them, re-run checks, and return reviewable evidence.

Engineering Capability Architecture describes:
1. What engineering abilities a workflow requires.
2. How implementations of those abilities declare and expose themselves.
3. How the Framework discovers, validates, selects, and invokes providers.
4. Which environment a provider operates against.
5. How results and evidence are associated with a Task and Execution Attempt.

It does **not** own Task lifecycle, Attempt lifecycle, workflow policy, runtime sessions, or final acceptance.

### 1.1 Ownership boundaries

| Concern | Owner |
|---|---|
| Capability vocabulary, provider contract, workflow capability requirements and compatibility semantics | Framework architecture / Core policy |
| Task identity/revision, authorization, workflow semantics, verification policy and acceptance | Framework Core |
| Provider selection/coordination for an Attempt, environment lifecycle coordination, invocation tracking, retries and evidence association | Framework Orchestrator |
| Runtime-native sessions, agents, model/tool execution, runtime permissions and events | External Runtime |
| Translation between Framework execution requests and Runtime APIs | Runtime Adapter |
| Concrete engineering operations | Capability Providers |
| Concrete environment provisioning and lifecycle operations | Environment Providers |
| Project-specific commands, ports, readiness checks and app conventions | Project configuration/scripts |

Core and Orchestrator remain logical Framework modules and may initially be implemented in one process. This architecture introduces no fourth state-owning component.

### 1.2 Distinguish related concepts

| Term | Definition | Example |
|---|---|---|
| Tool | A concrete callable operation or interface | `git`, shell command, Playwright API, OpenCode tool |
| Engineering Capability | A stable, provider-independent ability required by a workflow | Browser UI verification |
| Capability Provider | An implementation exposing one or more capabilities | Playwright provider, local process provider, GitHub API |
| Environment | The resources and configuration in which work/checks run | Git worktree, dependencies, app server, browser |
| Environment Provider | Provisions or manages environments | Local worktree/process setup, Docker Compose, remote dev environment |
| Skill | Agent-facing instructions for using capabilities safely and effectively | UI verification procedure |
| Workflow | Phases, dependencies, gates, retries and expected outcomes | Implement → test → launch → inspect UI → repair |
| Runtime | Executes agents, models and native tools | OpenCode |
| Runtime Adapter | Connects Framework execution semantics to a Runtime | OpenCode adapter |

A provider can expose multiple capabilities; a capability can have multiple providers. A provider is not necessarily a separate service or process.

## 2. Design principles

1. **Contract-first, provider-neutral:** workflows depend on capability identifiers and contracts, not concrete tools.
2. **Hybrid by design:** providers may come from Runtime, project scripts, CLI, libraries/SDKs, MCP or external services.
3. **No universal tool protocol:** choose the simplest suitable invocation mechanism per provider.
4. **Reuse before build:** prefer mature project/runtime tools; implement adapters or glue only where required.
5. **Separate capability from environment:** a browser provider is not an environment provider; a Docker Compose environment may host an app that Playwright tests.
6. **Separate engineering and runtime capabilities:** browser automation/build/test are engineering capabilities; subagents, session control and context injection are runtime capabilities.
7. **Declare, then verify:** a declaration is not proof that a provider works in the current project/environment.
8. **Policy is not a prompt:** authorization, mutation boundaries, mandatory checks and acceptance must be enforced at Framework/runtime boundaries where possible.
9. **Observable outcomes:** operations return structured outcomes and references to logs/reports/artifacts, not only prose.
10. **Evidence provenance:** evidence must identify what source revision and Attempt it actually verifies.
11. **Graceful limitation handling:** missing mandatory capability blocks dispatch or requires an explicitly approved alternative; never silently weaken verification.
12. **Keep Orchestrator small:** coordinate capabilities and lifecycle; let the agent own the inner inspect–implement–verify–repair loop within authorized bounds.

## 3. Capability taxonomy

Taxonomy is a vocabulary for requirements and discovery, not a mandate to implement one provider per category.

| Capability family | Representative capabilities | MVP |
|---|---|---|
| Repository & Workspace | inspect/edit files, diff/status, create/use isolated worktree, changed-file inventory | Required |
| Shell & Process | execute command, environment variables, process start/stop, readiness, timeout/cancel, exit status | Required |
| Build & Test | install/restore dependencies, build, lint, type-check, unit/integration/E2E tests, report collection | Required |
| Application Lifecycle | start/stop app/services, health/readiness checks, port discovery, retain logs | Required |
| Browser & UI Verification | launch/connect browser, navigate, interact, inspect DOM/accessibility, screenshot, console/network capture, viewport control | Required |
| Observability & Diagnostics | retrieve process/app/browser logs, errors, traces and diagnostic bundle | Basic logs required; broader tracing optional |
| Backend, API & Data | API requests/assertions, database inspection, migrations, test data setup | Optional for UI MVP |
| Git & Delivery | branch/commit/diff, push, PR creation, CI status and review feedback | Commit identity required; PR optional |
| External / Platform Validation | simulator/device, hosted preview, deployment checks, external integration | Out of MVP |

Capabilities should be named by stable semantic intent, e.g. `repository.workspace.inspect`, `process.command.execute`, `application.lifecycle.start`, `browser.session.capture_screenshot`. Names are illustrative until reconciled with existing repository conventions. Avoid naming a capability after its implementation (e.g. `playwright.click`) unless the operation is genuinely provider-specific.

### 3.1 Capability requirement levels

A workflow requirement should classify each capability as:
- **Required:** absence or incompatibility blocks the workflow.
- **Conditional:** required only when a declared condition applies (e.g. UI changed).
- **Optional:** improves feedback but does not block.
- **Alternative:** one of a declared set of providers/capabilities may satisfy the requirement.

A requirement may include minimum operations, environment constraints, permission needs, evidence outputs, and quality constraints. Workflow policy determines whether a fallback is acceptable.

## 4. Capability contract

The contract is a logical model. Do not prematurely require a central registry, remote API, MCP server, or one serialized schema.

### 4.1 Provider descriptor

A provider declaration should contain, at minimum:

| Field | Meaning |
|---|---|
| `provider_id` | Stable provider identity |
| `provider_version` | Provider implementation/version |
| `capabilities` | Capability IDs and supported contract versions/operations |
| `invocation_kind` | Runtime-native, project script, CLI, library/SDK, MCP, service API or other declared kind |
| `implementation_ref` | How the integration is located/configured; avoid storing secrets |
| `environment_constraints` | Required OS, workspace type, network, services, browser, ports or resource constraints |
| `permissions` | Read/write scope, network access, secrets access and other relevant permissions |
| `operational_limits` | Timeout, concurrency, rate/cost limits, cancellation and reliability constraints |
| `evidence_support` | Output/artifact types and retrieval mechanism |
| `status` | Declared, verified, unavailable, degraded or unknown |
| `limitations` | Unsupported operations and known constraints |

Provider descriptors are metadata, not authorization grants. Secrets and credentials must be resolved through the environment/runtime's approved secret mechanism and must not be copied into descriptors, prompts, logs or evidence.

### 4.2 Capability operation contract

Each operation should define:
- stable capability ID, contract version and operation name;
- typed input and output shape, including required/optional fields;
- preconditions and expected environment/resource;
- required permission and mutation scope;
- timeout and cancellation behavior;
- idempotency/retry semantics;
- success, failure, partial-success and unavailable outcomes;
- structured diagnostics and artifact/evidence references;
- provider identity/version and operation correlation ID.

A logical operation result should distinguish:
- `succeeded`: operation completed and its declared success condition was met;
- `failed`: operation ran but its success condition was not met;
- `partial`: some effects/results exist but completion is uncertain or incomplete;
- `unavailable`: provider/capability cannot currently be used;
- `cancelled`: operation was cancelled;
- `timed_out`: operation exceeded its limit.

Do not collapse a test failure into provider failure: a test command may execute successfully as an operation while reporting that tests failed. Preserve both operation status and domain outcome/exit code.

### 4.3 Contract boundaries

- The Framework owns semantic identifiers, compatibility expectations, required result semantics and evidence provenance.
- Each provider owns its implementation details and translates native results into the contract.
- Runtime Adapter exposes Runtime-native tools/sessions and reports Runtime constraints; it does not become the universal provider for all engineering operations.
- Project configuration declares project-specific commands and readiness rules; it does not redefine Framework capability semantics.
- The agent may invoke only providers and operations made available for its authorized Attempt.

## 5. Discovery, validation and selection

Discovery should be scoped to a Task/Attempt and its environment, not a global inventory of every tool installed on a machine.

### 5.1 Discovery sources

The Framework may discover providers from:
- Runtime Adapter capability/profile declarations;
- project configuration and executable project scripts;
- known local CLI tools/libraries;
- configured MCP integrations;
- external service integrations;
- Framework-bundled providers, if a concrete need justifies them.

Discovery source does not determine trust. All sources must be validated against the same contract and policy.

### 5.2 Support states

Keep these states distinct:
- **Declared:** provider claims support based on configuration/metadata.
- **Verified:** a bounded probe or successful operation confirms support in the current context.
- **Degraded:** provider is present but one or more operations/constraints are impaired.
- **Unavailable:** provider cannot currently be invoked.
- **Unknown:** not enough information to determine support.

A declaration alone cannot satisfy a critical requirement. Verification may be a lightweight probe (version/help/health/readiness) or an actual operation; the required strength depends on risk.

### 5.3 Selection procedure

1. Resolve workflow requirements and policy from the approved Task revision.
2. Discover candidate providers in the target environment/runtime.
3. Eliminate candidates that fail hard constraints: operation support, contract compatibility, permissions, isolation, environment compatibility, required evidence and mandatory reliability constraints.
4. Verify candidates when declaration is insufficient.
5. Rank remaining candidates by practical preferences such as reuse/native fit, reliability, latency, cost, setup complexity and evidence quality.
6. Record selected provider/version and relevant limitations in the Attempt.
7. Re-evaluate if a provider becomes unavailable; fallback only to a candidate that satisfies the same mandatory requirements and is allowed by policy.

Do not let an agent silently choose a weaker verification path. A required capability gap must block or request an authorized decision.

### 5.4 Engineering vs Runtime capability discovery

Maintain separate but composable profiles:

- **Engineering Capability Profile:** repository, shell, build/test, application lifecycle, browser, API, diagnostics and delivery providers available for the project/environment.
- **Runtime Capability Profile:** agent roles, model/tool access, subagents, session lifecycle, context injection, hooks/events, native permissions and runtime-specific workspace support.

Allocation may consume both profiles, but the two vocabularies and ownership models must not be merged. This specification does not replace the Runtime Capability Model in Issue #5.

## 6. Provider integration strategy

Use an adapter only where it adds value. The invocation mechanism is selected per provider and may vary across capabilities.

| Provider kind | Prefer when | Framework integration expectation |
|---|---|---|
| Runtime-native tool | Operation is already safely available in the selected Runtime | Adapter exposes its availability, permissions and result/evidence mapping |
| Project script | Project already defines canonical build/test/start/check commands | Project config references the script; provider captures exit status and outputs |
| Local CLI/process | Mature local tool is suitable and environment access is controlled | Process wrapper handles cwd, args, env allowlist, timeout, cancellation, stdout/stderr and exit status |
| Library/SDK | In-process integration materially simplifies typed operations | Thin provider maps native API to contract |
| MCP | Existing MCP server provides useful capabilities and is supported by the Runtime | Treat it as one provider transport, not the architecture itself |
| External service/API | Hosted browser, CI, device farm or platform service is needed | Provider handles authentication, rate limits, async jobs, polling/webhooks and artifact retrieval |

### 6.1 Safety and execution rules

- Prefer argument arrays and explicit working directories over shell-string interpolation.
- Apply command allowlists/denylists or scoped policy where appropriate; do not assume prompts are enforcement.
- Use environment-variable allowlists and secret references; never log secret values.
- Set timeouts, cancellation and output-size limits.
- Record command identity, working directory, environment identity, exit code and artifact references.
- Make destructive operations explicit and approval-gated.
- Isolate write operations to the authorized workspace.
- Preserve provider-specific diagnostics without leaking credentials or unrelated workspace data.

The Framework should not build a generic shell, browser, process, Git or MCP platform if mature providers already satisfy the contract.

## 7. Environment architecture and lifecycle

An Environment is a scoped collection of resources for one Attempt or a deliberately shared, policy-approved execution context. It is not synonymous with a provider.

### 7.1 Environment descriptor

At minimum, identify:
- environment ID and lifecycle status;
- owning Attempt and Task revision;
- repository/workspace path and source revision;
- environment provider(s) and versions;
- OS/runtime/toolchain and relevant dependency profile;
- service/process identities, ports and readiness state;
- browser/session identity when applicable;
- permitted filesystem/network/secret scopes;
- created/updated timestamps;
- retained artifacts and cleanup/retention policy.

### 7.2 Lifecycle

1. **Resolve:** load approved Task revision, workflow requirements and environment constraints.
2. **Allocate:** create/select an isolated workspace (normally a dedicated Git worktree for the MVP).
3. **Prepare:** install/restore dependencies and load approved configuration.
4. **Start dependencies:** launch required services and wait for explicit health/readiness checks.
5. **Bind:** associate providers and Runtime session with the correct workspace/environment.
6. **Execute:** agent performs bounded engineering work and verification/repair iterations.
7. **Collect:** gather operation results, logs, test reports, screenshots and provenance metadata.
8. **Stop:** stop processes and release transient resources.
9. **Retain or clean:** preserve required evidence and reviewable work; clean only resources eligible under worktree/environment policy.

Readiness must be explicit and observable; a process merely starting is not proof that an application is ready. Startup failure must produce diagnostics and must not proceed to browser verification as if healthy.

### 7.3 Isolation and cleanup

- Each Attempt must have an identifiable workspace boundary.
- Concurrent Attempts must not mutate the same working tree unless an explicit coordination policy permits it.
- Runtime sessions and providers must be bound to the correct Attempt/environment.
- Never force-delete dirty, active, unmerged, persistent or ambiguous workspaces.
- Evidence must survive cleanup of transient processes and browser sessions.
- Environment cleanup is Orchestrator-coordinated and policy-controlled; providers perform the underlying operations.

## 8. Skills and workflow composition

Skills and workflows consume capability contracts; they do not define provider implementations.

### 8.1 Skill metadata expectations

A capability-using skill should declare:
- trigger and exclusions;
- prerequisites;
- required/conditional/optional capability IDs and operations;
- expected inputs and outputs;
- procedure and safe-use guidance;
- failure handling and retry guidance;
- evidence to produce and how to interpret it;
- project-specific configuration it expects;
- runtime-specific caveats, if any.

Skills must check availability before instructing the agent to use a capability. A skill cannot make an unavailable tool available and cannot grant permissions.

### 8.2 Workflow composition

A workflow template defines:
- phases and their dependencies;
- required capability requirements per phase;
- agent responsibilities and handoff artifacts;
- policy/approval gates;
- verification loops and retry bounds;
- evidence requirements and completion conditions.

The MVP workflow is:

1. Resolve Task, constraints, acceptance criteria and required capabilities.
2. Prepare isolated worktree/environment.
3. Inspect project conventions and implement the bounded UI change.
4. Run required build/test/lint checks.
5. Start/restart the application and verify readiness.
6. Execute browser/UI checks at defined viewport(s).
7. Inspect screenshots, DOM/accessibility, console and network findings.
8. Diagnose and repair within Task scope.
9. Re-run affected checks and repeat browser verification, within configured iteration/time budget.
10. Collect evidence and report remaining limitations.
11. Submit for independent review/Core acceptance.

The agent owns the inner engineering loop (steps 3–9) within the authorized Attempt. Framework controls scope, available capabilities, permissions, budgets, mandatory checks and acceptance.

## 9. Verification and evidence integration

### 9.1 Responsibility split

- **Core:** defines verification tier, required checks, acceptance criteria and what evidence is sufficient.
- **Orchestrator:** schedules verification, associates operation results/evidence with the Attempt, checks completeness and submits evidence for acceptance.
- **Capability Provider / Runtime:** performs operations and produces raw observations/artifacts.
- **Agent:** interprets observations, repairs defects and reports findings; cannot waive mandatory checks or accept the Task.

### 9.2 Evidence provenance

Every material evidence record should carry or reference:
- Task ID and Task revision;
- Attempt ID;
- Environment/workspace ID;
- tested source revision/commit SHA (or explicit uncommitted workspace snapshot identity);
- capability ID, provider ID/version and operation;
- invocation/correlation ID and timestamps;
- outcome, exit code or structured finding;
- artifact references and integrity hashes where practical;
- relevant parameters (e.g. browser version, viewport, test command) with secrets redacted.

Evidence must describe the revision actually tested. If source changes after a check, that check cannot be treated as evidence for the later revision without rerunning or proving equivalence.

### 9.3 UI evidence

For the MVP, collect a useful minimum:
- browser target/base URL and readiness result;
- browser/tool version and viewport;
- test scenario/steps and outcome;
- screenshot(s) after the relevant UI state is reached;
- console errors and relevant failed network requests;
- concise agent findings and unresolved issues.

A screenshot alone is not proof of correctness. Pair visual evidence with functional interaction/assertions and build/test outcomes. Do not store secrets, personal data or unnecessary full-page content in evidence.

### 9.4 Acceptance boundary

A successful command, browser session, Runtime run or provider result is not Task acceptance. Core applies the approved verification policy and required human/reviewer approvals before transitioning the Task to `done`.

## 10. Runtime compatibility

- Engineering capability contracts remain Runtime-neutral.
- Runtime Adapter reports Runtime-specific execution features and limitations.
- Runtime-native tools may be providers, but are not the only provider source.
- An agent's available tools must be reconciled with the Framework's selected provider set and permissions for the Attempt.
- Runtime compatibility requires the Runtime to support the workflow's agent/session/context/control needs; engineering capability compatibility is checked separately.
- If a Runtime cannot enforce a mandatory boundary, the Framework must use another enforceable mechanism or reject that Runtime for the Task.
- OpenCode is the first Runtime integration target. LoopForge remains an optional adapter and must not be a prerequisite.
- This specification does not redefine the Runtime Adapter Contract or Runtime Capability Model tracked by Issue #5.

## 11. MVP vertical slice

### 11.1 Goal

Demonstrate that one agent can autonomously complete a bounded UI engineering Task in an isolated worktree, use real project feedback to repair defects, and produce evidence that Framework Core can evaluate.

### 11.2 Required capabilities

| Capability | Minimum MVP operations |
|---|---|
| Repository & Workspace | inspect repository, read/write within worktree, diff/status, identify tested revision |
| Shell & Process | execute project command, capture stdout/stderr/exit code, timeout/cancel |
| Build & Test | invoke project build/test scripts and retain reports |
| Application Lifecycle | start/stop app, wait for readiness, capture startup logs |
| Browser & UI Verification | navigate/interact, inspect relevant DOM/state, capture screenshot, collect console/network errors |
| Evidence | persist references and provenance for reports, screenshots, logs and commit/source revision |

Git worktree creation may initially be coordinated by existing scripts/CLI rather than a new Workspace service. Browser verification should reuse an existing compatible browser automation provider (e.g. Playwright) if available.

### 11.3 Acceptance criteria

The vertical slice is successful when:
1. A Task is authorized and dispatched with explicit scope and acceptance criteria.
2. A dedicated worktree/environment is created and associated with one Attempt.
3. The agent can inspect and modify only the authorized project workspace through available controls.
4. Project build/test commands execute and preserve exit status and reports.
5. The application starts and a readiness condition is observed.
6. Browser verification reaches the target UI state and captures screenshot plus relevant console/network findings.
7. A defect found by checks/inspection can be repaired and the relevant checks rerun.
8. Evidence identifies Task revision, Attempt, environment and tested source revision/commit SHA.
9. The agent reports results and limitations for review; it cannot mark the Task accepted/done.
10. Failure, timeout or missing required capability is surfaced explicitly; no silent verification downgrade occurs.

### 11.4 Out of scope

- Generic marketplace or dynamic remote registry.
- Universal MCP gateway or universal tool protocol.
- Building a new browser automation engine, test runner, shell platform or process supervisor.
- Multi-runtime support beyond keeping contracts neutral and validating the OpenCode path.
- Full backend/API/database capability family unless the selected demo Task requires it.
- Automatic PR/merge or autonomous acceptance.
- A new database or distributed Orchestrator solely for this slice.

## 12. Implementation sequence

1. **Repository audit:** inventory existing contracts, skills, workflow templates, scripts, schemas and Runtime integration. Map reuse/gap/conflict; do not create duplicate concepts.
2. **Contract alignment:** define the smallest provider descriptor, capability requirement and operation result needed by the vertical slice. Reuse existing schema conventions.
3. **Project profile:** identify photo-app commands, package manager, app startup/readiness, target UI route/state, test setup and environment constraints.
4. **Provider mapping:** map each required operation to an existing Runtime tool, project script, CLI or Playwright integration; record verified/unverified status and limitations.
5. **Environment setup:** define worktree, dependency, process, readiness, browser and cleanup lifecycle.
6. **Workflow/skill composition:** connect existing implementation, test, browser verification and evidence skills; add only missing reusable guidance.
7. **Evidence and governance:** ensure evidence provenance and Core acceptance boundary are represented in the existing Task/Attempt/verification model.
8. **Vertical-slice execution:** run the end-to-end scenario in photo-app, capture artifacts and fix observed gaps.
9. **Migration report:** list files changed, contracts reused/added, migration/deprecation actions, unresolved decisions and follow-up issues.

Do not implement a generalized provider registry before the audit proves it is needed. A small static project/runtime provider manifest or configuration may be sufficient for the MVP.

## 13. Open decisions to defer

The following remain deliberately open until the audit and vertical slice provide evidence:
- serialized contract format and schema location;
- static configuration vs in-memory registry vs persistent registry;
- provider discovery timing and caching;
- whether operation invocation is direct function, Runtime tool, CLI wrapper, MCP or service API;
- exact browser provider and browser execution location;
- local vs containerized vs remote environment;
- evidence storage/retention and artifact transport;
- whether any capability operation needs a Framework-owned guarded tool;
- which parts of environment lifecycle should be reusable Framework services versus project scripts.

Resolve only decisions required to complete the MVP, document rationale and alternatives, and avoid turning incidental implementation choices into architecture-wide commitments.
