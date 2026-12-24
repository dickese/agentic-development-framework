# Runtime Capability Model

## Purpose

Define a normalized vocabulary for describing what a runtime (and each executor profile within it) can do, so [Agent Allocation](agent-allocation.md) can match tasks to executors without naming a specific runtime in task definitions. This document defines the *model*; the allocation procedure (extraction, filtering, scoring, selection, fallback recording) stays canonical in `agent-allocation.md` and is not duplicated here.

## Concepts

- **Capability:** a normalized, runtime-independent ability from the vocabulary below (e.g. `sessions.child`). Tasks may require capabilities; adapters declare which they support.
- **Executor profile:** a concrete runtime/model/tool/agent configuration that can fulfill a role. A profile *offers* capabilities. Profiles are discovered per environment (installed runtime, configured models, authenticated providers), never assumed from documentation alone.
- **Requirement:** task-declared need, split into **hard constraints** and **preferences** (next section).
- **Enforcement capability:** a capability describing *how strongly* a runtime can enforce a governance rule (§Enforcement descriptors), consumed by [Execution Governance](execution-governance.md).

Vendor capability names map onto this vocabulary in the adapter's profile; the vocabulary itself stays runtime-neutral. Runtime-specific extensions use an `x-<runtime>-` prefix and must not be required by framework task templates.

## Capability vocabulary

| Capability | Meaning |
|---|---|
| `agent.roles` | Executor profiles fulfill named roles (planner, implementer, reviewer, QA/verifier, visual reviewer). Declared per profile. |
| `sessions.child` | A session can dispatch child sessions/subagents with fresh context. |
| `sessions.parallel` | Multiple child sessions/attempts may run concurrently (declared with a numeric limit). |
| `sessions.continue` | An existing session/attempt can be continued with follow-up input addressed to the same executor. |
| `sessions.cancel` | A running attempt can be cancelled through the runtime/adapter and its terminal state observed. |
| `tools.read` / `tools.edit` / `tools.shell` / `tools.glob` / `tools.grep` | Native file/search/shell tools exist and are usable in the profile's workspace. |
| `tools.code-execute` | A code-evaluation tool can run nested tool calls (must be deniable independently; see enforcement). |
| `tools.custom` | Runtime/plugin custom tools can be registered (guarded framework operations may be exposed this way). |
| `permissions.rules` | Ordered allow/ask/deny rules per action+resource can be configured per agent. |
| `permissions.deny-final` | A configured `deny` cannot be overridden by user approval or saved allowances. |
| `permissions.saved-approvals` | Interactive approvals can be persisted per project (rules outranked by `deny`). |
| `hooks.permission-evaluate` | A plugin/adapter hook runs after rule evaluation and can change a decision to deny before the action executes. |
| `hooks.tool-execute-before` | A hook runs before a tool executes and can reject the call with a reason. |
| `hooks.session-prompt` | Prompt admission can be inspected/transformed (context injection point). |
| `hooks.session-context` | Outgoing model requests can be transformed (system/messages/tools) per request. |
| `hooks.events` | Typed runtime events can be subscribed to (state-change notifications). |
| `context.dynamic-injection` | Task-specific context (skills, references, instructions) can be injected for one attempt without editing global configuration. |
| `skills.native-discovery` | The runtime discovers/loads framework skills from a configured source; otherwise context delivery must carry skill bodies/references. |
| `workspace.worktree` | Isolated Git worktrees can be created/listed/removed natively. |
| `workspace.isolation` | Attempts can run in isolated writable workspaces (worktree or dedicated workspace). |
| `workspace.shared-readonly` | Read-only shared workspace access for exploration/review. |
| `browser.inspect` | A browser tool/profile can drive a real browser. |
| `visual.inspect` | Screenshots/images can be captured and inspected by a vision-capable profile. |
| `evidence.collection` | Outputs, logs, diffs, command results and artifacts of an attempt can be collected programmatically. |
| `execution.status` | Attempt status/result can be queried (polling or events). |
| `execution.timeout` | Per-attempt timeouts are enforceable. |

Profiles also declare **limits** (max parallel attempts, per-session step limits, concurrency of effectful operations) and **constraints** (authentication present, model context size class, allowed workspace roots, network availability). A limit or constraint the adapter cannot verify must be declared as unknown, not as satisfied.

## Profile representation

Illustrative shape (YAML). Field-level schema may be added when a concrete artifact needs it; until then this shape is the interoperability agreement between discovery and allocation.

```yaml
schema_version: "1.0"          # capability-model vocabulary version
runtime:
  id: opencode                  # adapter's runtime_id
  version: "2.6.7"              # installed/tested version this profile was verified against
  adapter_version: "1.0.0"
profiles:
  - executor_profile: opencode-main
    agent_id: build             # runtime agent/profile name, if any
    roles: [implementer, planner]
    capabilities:
      sessions.child: { supported: true, limit: 8 }
      permissions.deny-final: { supported: true }
      hooks.permission-evaluate: { supported: true }
      workspace.worktree: { supported: true }
      visual.inspect: { supported: false }
    limits: { max_parallel_attempts: 4 }
    constraints: { authenticated: true, workspace_roots: ["project"] }
```

## Hard constraints vs preferences

- **Hard constraints** are eligibility filters. A profile that lacks a required capability, violates a declared limit, cannot authenticate, or cannot enforce a mandatory governance rule is *ineligible* — no score compensates. Examples: task requires `workspace.isolation` + `visual.inspect`; governance requires a deny-capable permission mechanism for a reviewer role.
- **Preferences** rank eligible profiles (quality, reliability, latency, cost, context headroom). Scoring weights and the selection procedure are owned by [Agent Allocation](agent-allocation.md).
- Task definitions express both kinds in capability terms, never as hard-coded runtime/profile names. Allocation resolves names at dispatch time and records the chosen profile and reason on the attempt.

## Compatibility and fallback

Compatibility check (conceptual; procedure in `agent-allocation.md`): every hard requirement ∈ profile capabilities (with limits respected), enforcement descriptors meet the governance level the task/policy requires, and constraints (auth, workspace, policy) hold. If no profile is compatible, dispatch is refused with `CAPABILITY_UNAVAILABLE` — falling back to a profile that drops a hard constraint is never silent: it requires the same hard constraints and equivalent permissions, and the fallback reason is recorded (see `agent-allocation.md` §Fallback).

## Enforcement descriptors

Because governance strength varies by runtime, profiles declare enforcement capabilities explicitly:

| Descriptor | Meaning |
|---|---|
| `enforcement.dispatch-gate` | Adapter can refuse to create a runtime session for a task that fails Core preconditions. |
| `enforcement.tool-guard` | Adapter can deny a mutating tool call for a role (e.g. read-only reviewer) before it executes, across edit/shell/custom-tool paths the runtime exposes. |
| `enforcement.transition-gate` | Adapter can gate framework state transitions (e.g. →`done`) on evidence/approval checks at the operation boundary. |
| `enforcement.known-bypasses` | Declared list of mutation/transition paths the runtime cannot fully control (e.g. host shell authority outside managed tools). Governance treats undeclared-but-known bypasses as adapter defects. |

[Execution Governance](execution-governance.md) maps mandatory invariants to minimum enforcement descriptors; a profile not meeting them is ineligible for roles/tasks that require them.

## Discovery duties

Adapters discover profiles from the actual environment: installed version, configured agents/models, authenticated providers, and empirically verified behavior (a documented API that the installed version lacks is *unsupported* until tested). Profiles record the runtime version they were verified against. When a runtime upgrade changes behavior, the profile is re-verified before it is relied on again.
