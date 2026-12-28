# ADR-001: Operational Orchestrator, allocation, and dedicated session persistence

- Status: accepted (Issue #7 implementation)
- Date: 2026-12-25
- Decision owners: Framework Orchestrator (Issue #7)

## Context
The adapter had guarded dispatch/review/acceptance and operator-only engineering providers, but: profile selection was first-match with no role/complexity/variant logic; engineering checks were unreachable inside a managed Attempt; the "orchestrator" was the user's own chat session; attempts had no deadline; and there was no scheduling/recovery view independent of chat history. Issue #7 requires Core/Orchestrator/Runtime separation with state surviving chat closure and session recreation.

## Decision
1. **Allocation is Orchestrator-owned** (`allocation.mjs`): task facts (role, complexity, risk, required capabilities — additive optional fields in the task schema) are hard-filtered against project profiles, then the role-preferred family wins: `agent-heavy` for architecture and high/critical complexity or risk, `agent-build` for bounded implementation, `agent-review`/`agent-vision`/`agent-docs`/`agent-fast` for their roles. Review/visual independence is a hard constraint (no silent fallback). Every attempt records profile, model, requested vs resolved variant, and the reason. Model IDs stay in project `framework.json`; Core/task semantics stay model-independent.
2. **Variants are declared per profile.** At the Issue #7 milestone, live probes on OpenCode v2.6.7 succeeded for `9router/agent-fast#medium` and `9router/agent-heavy#medium`. A probe covers only the selected model and variant. Allocation resolves a variant only when the profile declares it; otherwise it records `resolved_variant: null`. See the [Phase 1 handoff](../../adapters/opencode/phase-1-handoff.md) for the later workspace inventory and probes.
3. **Dedicated Orchestrator session** (`framework-orchestrator` primary agent, default `9router/agent-heavy#medium`, configurable via `framework.json`): ordinary-session control tools start, inspect, resume, or replace it. In dedicated mode, only the configured agent in the currently registered session can use the coordination tools. The initial prompt is rebuilt from a bounded ledger snapshot; a replacement does not read previous chat history.
4. **Deadlines:** Attempts carry `deadline_at` (Task `timeout_ms` → profile → 30 min default). An overdue Attempt remains `unknown` and retains its workspace reservation until a terminal runtime outcome is observed. A retry uses a fresh Attempt after reconciliation.
5. **Engineering in Attempts:** The coordinator invokes existing PR #6 providers from a trusted project binding, after execution and before independent review. The ledger stores the result hash and output fingerprint. Core requires current, passing managed check evidence before accepting an Attempt using that binding. Managed executors keep no shell. The operator CLI remains available.

## Alternatives considered
1. Separate Orchestrator service/process — rejected: no demonstrated need; logical modules in the adapter process keep one state owner per concern (architecture-baseline §2).
2. Hardcoding 9Router model IDs in Core profiles — rejected: violates runtime independence; project config owns provider mapping.
3. Letting the user session dispatch directly — rejected: breaks reviewer/executor separation and the dedicated-session requirement.

## Consequences
### Positive
- Dynamic, auditable allocation; critical work escalates to `agent-heavy`, bounded work stays on `agent-build`.
- A replacement Orchestrator can rebuild its initial readiness and Attempt summary from persisted state after session loss.
- Engineering evidence is provenance-bound inside the managed workflow.

### Negative / trade-offs
- A live OpenCode 2.6.7 session export after a successful dedicated Orchestrator turn recorded `9router/agent-heavy` and variant `medium`. The downstream provider's internal model and reasoning settings are not inferred from that record.
- Scheduling is a snapshot over persisted ledgers; deadlines are reconciled on demand. The first prompt tells the Orchestrator to wait for instructions, but a fresh `resume` is not an additional enforced gate for an already-approved Task.
- Recover replaces the registry entry and rebuilds the seed context. It does not interrupt the previous native session or replay commands. Approval and acceptance remain operator actions. Managed engineering runs trusted project bindings.

## Validation
`npm test` in `adapters/opencode` (23 tests): allocation escalation/hard-role/variant rules, attempt metadata and deadline, retry after terminal reconciliation, context-hash equality across simulated session loss, and current-output engineering evidence. Live Photo App control-session inspection, dedicated-session initialization, and explicit replacement preserved the context hash for unchanged Task state. No application Task was dispatched during this smoke test.
