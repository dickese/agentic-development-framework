# OpenCode adapter (initial implementation)

Targets **OpenCode 2.6.7**. The runtime contract, capability model, and execution governance under `specifications/architecture/` govern this adapter. See the official V2 [server plugin](https://opencode.ai/docs/build/plugins/server/), [agent](https://opencode.ai/docs/agents/), [permissions](https://opencode.ai/docs/permissions/), and [OpenAPI](https://opencode.ai/docs/openapi.json) references. The adapter pins its runtime version until revalidated.

## Install and operate

1. Copy the adapter `.mjs` files (`index.mjs`, `artifacts.mjs`, `governance.mjs`, `allocation.mjs`, `orchestrator.mjs`, `engineering.mjs`, `operator.mjs`; excluding tests), `package.json`, and `package-lock.json` to `<workspace>/.opencode/plugins/framework/`; run `npm ci --ignore-scripts` there. Copy the Markdown agent definitions (`framework-coordinator.md`, `framework-orchestrator.md`, `framework-reviewer.md`, plus any project executor subagents) into `.opencode/agents/`. Keep the canonical task schema and global skills at their existing framework paths. Node 24 is used for the operator CLI and tests.
2. Configure `.opencode/framework.json` with an optional `orchestrator` block (`{"agent":"framework-orchestrator","model":{"providerID":"9router","id":"agent-heavy"},"variant":"medium"}`; defaults: agent `framework-orchestrator`, whose definition pins `9router/agent-heavy#medium`) and `profiles`. Each profile: `{id, agent, model?: {providerID, id}, roles?: [...], variants?: ["low","medium","high"], capabilities: [...]}`. The six 9Router profiles (`agent-build|heavy|review|fast|vision|docs`) are the reference mapping — see the Photo App workspace `.opencode/framework.json`. Model IDs and variants are project/runtime configuration only; Core task semantics reference roles and capabilities. A variant is resolved only when the profile declares it (live `#medium` probes on 2.6.7 succeeded, but undeclared support is recorded as `resolved_variant: null`, never assumed). No adapter credentials or environment variables are needed. Profile capability claims are local operator configuration, filtered against discovered agents and configured models; discovery does not probe authentication by issuing inference.
3. From the framework workspace root, start OpenCode with `--agent framework-coordinator`. Create a linked Git worktree from the approved application base (OpenCode's native worktree facility or `git worktree add`). Put it beneath the framework workspace so it inherits the agent and plugin configuration. Leave the user's application checkout alone. The adapter validates a pre-provisioned worktree and does not create, integrate, or delete it. Use exact repository-prefixed writable file paths.
4. After human approval, the operator runs `node .opencode/plugins/framework/operator.mjs approve TASK-001 <worktree> <approval-reference>`. Ask the coordinator to dispatch with a stable request key, reconcile with `framework_status`, and start `framework_review`. Both child sessions are OpenCode-native. Read the review in OpenCode and record actual check results and criterion evidence with their artifact paths. The executor and coordinator cannot use shell or modify ledger files through their managed tooling; the operator runs deterministic tests/build and visual checks. Reviewer permissions allow only native read, glob, and grep.
5. Run `node .opencode/plugins/framework/operator.mjs output TASK-001` for the output revision. From a trusted terminal, prepare a JSON evidence packet and use `node .opencode/plugins/framework/operator.mjs accept TASK-001 <packet-path>` after the human accepts the output. A packet contains `attemptId`, `outputRevision`, `approval` (explicit human decision reference), `criteria` (keyed by criterion ID), `checks` (keyed by required or conditional check name), and `review` (with `sessionID`). Every evidence entry contains `passed: true`, a workspace-relative `execution-history/` file path, and `hash` (obtained with `operator.mjs hash TASK-001 <path>`). The operator attests the meaning and provenance of these files; the adapter checks their content hashes and attempt/output binding. Conditional checks are treated as required in this milestone.

## Dedicated Orchestrator session and allocation

For dedicated mode, configure `orchestrator` and install `commands/framework.md` in `.opencode/commands/`. Use `/framework start`, `/framework inspect`, `/framework recover`, and `/framework resume <instruction>` from an ordinary chat. The initial turn reports readiness; `/framework resume` can queue a bounded instruction such as requesting status or cancellation for a specific Attempt. Only the registered session and its configured agent can use the coordination tools in dedicated mode. The standalone `framework-coordinator` remains a compatibility path when `orchestrator` is omitted. Approval and acceptance stay on the trusted operator CLI.

The user's ordinary chat is the **control surface**, not the orchestrator. Control tools callable only from a non-managed session: `framework_session_start` (create the dedicated `framework-orchestrator` session, seeded with a prompt rebuilt from persisted ledger state), `framework_session_inspect` (read-only snapshot: ready set, per-task status, overdue attempts, registry), `framework_session_recover` (mark the current orchestrator lost, recreate from state; unchanged state rebuilds the identical context hash). Coordinator tools (`framework_dispatch/status/cancel/review/recover/capabilities/engineering`) accept the coordinator agent or a session registered in `execution-history/opencode/orchestrator.json`. Managed executors/reviewers can never call session-control tools.

Allocation (`allocation.mjs`, Orchestrator-owned): hard-filter profiles by required capabilities, then role preference — architecture or high/critical complexity/risk → `agent-heavy`; bounded implementation → `agent-build`; review/visual/docs/investigation → `agent-review`/`agent-vision`/`agent-docs`/`agent-fast` (review and visual independence are hard constraints: no silent fallback). Task hints are additive optional schema fields `execution.allocation.role|complexity` and `execution.timeout_ms`. Every attempt records `allocation` (reason, fallback), requested model/variant and resolved variant, and `deadline_at`; overdue attempts reconcile to `unknown` on `framework_status` — a timeout never implies success. Retries are new attempts with fresh keys. See [ADR-001](../../specifications/architecture/adr-001-operational-orchestrator.md).

## Engineering capability operations (operator CLI and managed `framework_engineering`)

Set `engineeringProfile` to a trusted workspace-relative configuration file to enable managed verification on new Attempts. `verificationBindings` can map an operation name to a Task check ID (for example `{ "capture-ui": "browser-ui-verification" }`); check commands are already keyed by check ID. The tool runs after execution finishes and before independent review starts. It records the check's result file, hash, and output fingerprint on the Attempt. For managed Engineering Attempts, the acceptance packet must reference the latest passing result for each required check at that output fingerprint. Project scripts and their dependencies run with the user's privileges; use only trusted command bindings and worktrees. `source_commit` is the Git base SHA when the output is uncommitted; the output fingerprint binds the exact changed files checked against that base.

`engineering.mjs` implements the MVP engineering-capability providers (`specifications/architecture/engineering-capability-architecture.md`): `repository.workspace` (git CLI), `shell.process.execute` (this runner — operator CLI, plus the coordinator-only managed `framework_engineering` tool; managed executors remain denied shell/execute and cannot call it), `build.test.run` and `browser.ui.verify` (project scripts named in an operator profile), `application.lifecycle` (profile start/readiness/stop) and `evidence.collect` (filesystem under `execution-history/`, never the project worktree). All descriptors are exported as `PROVIDERS` with status `declared`. Managed invocation (`runAttemptEngineering`) binds the profile to the ledger attempt — task revision, attempt id, workspace/environment, tested source commit — so results are provenance-bound inside the Attempt workflow; the operator CLI path is unchanged.

Operator commands (JSON on stdout; errors on stderr with exit 1; `profileRef` defaults to `capabilities/photo-app.profile.json`):

```text
node operator.mjs check       TASK-001 <checkId> [profileRef]
node operator.mjs start       TASK-001 [profileRef]
node operator.mjs wait-ready  TASK-001 [profileRef]
node operator.mjs capture-ui  TASK-001 [profileRef]
node operator.mjs stop        TASK-001 [profileRef]
```

Each operation returns/writes an operation result (`succeeded|failed|partial|unavailable|cancelled|timed_out`) with provenance (task/attempt/environment, tested source commit, correlation ID, timestamps) and keeps operation status separate from the domain outcome (`exit_code`/`domain_ok`: a check that ran and exited 3 is `succeeded` with `domain_ok: false`). Logs/results land in `execution-history/opencode/<task_id>/operations/<correlation_id>.*`, app output in `.../app.log`/`app-runtime.json`, UI captures in `.../ui/<correlation_id>/`. `start` only means the process spawned — readiness requires `wait-ready`. Commands run as argv arrays with explicit cwd, an env allowlist (`PATH`, `SystemRoot`, `TEMP`, `TMP`, `LOCALAPPDATA` plus profile env keys), a timeout and ~1MB/stream caps; secrets are never logged. On Windows `.cmd` commands (e.g. `npm.cmd`) run via ComSpec with quoted argv, so profile args must avoid cmd metacharacters.

Minimal profile (JSON; `worktree` is an absolute path, everything else is operator-configured per project):

```json
{
  "schema_version": "1.0",
  "task_id": "TASK-001",
  "attempt_id": "attempt-1",
  "environment_id": "worktree-1",
  "worktree": "/absolute/path/to/worktree",
  "checks": {
    "build":  { "command": "npm.cmd", "args": ["run", "build"], "timeout_ms": 180000 },
    "test":   { "command": "npm.cmd", "args": ["test"], "timeout_ms": 180000, "env": { "CI": "true" } }
  },
  "app": { "command": "npm.cmd", "args": ["run", "dev"], "readiness_url": "http://127.0.0.1:5173/", "readiness_text": "optional marker", "timeout_ms": 30000, "port": 5173 },
  "capture": { "script": "tools/capture-ui.mjs", "viewport": { "width": 1280, "height": 800 }, "timeout_ms": 60000 }
}
```

A check entry may optionally set `capability_id`/`provider_id`; `capture.script` may be absolute or relative to `worktree` and is invoked as `[node, script, baseUrl, outDir, width, height]` with `baseUrl` from `capture.base_url` or the origin of `app.readiness_url`; its `report.json` fields (title, console-error/failed-request counts, …) are copied into the result `domain` object. Optional top-level `env` and per-section `env`/`cwd` are also honored. An unknown `checkId` or a missing capture script yields status `unavailable` (never a throw/silent skip).

## Contract mapping and limits

| Operation | Mapping and limits |
|---|---|
| Discovery | Native agent/model registry plus declared skill capabilities; eligible profiles are filtered by capabilities and selected by role and risk. No automatic browser, simulator, or infrastructure discovery. |
| Context | Validate task with the canonical schema, resolve local context and selected skill bodies, apply a byte budget, and send a snapshot in the child prompt. Ledger records the content hash and reference list. No implicit import of legacy task records. |
| Dispatch | Require an operator approval for the compiled revision, completed managed blocking dependencies, and the approved linked worktree. Persist a reservation before session creation. Duplicate keys return the original attempt. One active implementation per worktree. |
| Status and cancellation | Read the session outcome; `session.interrupt` requests cancellation. Reconcile explicitly with `framework_status`, which first marks attempts past `deadline_at` as `unknown` (never success/failure). Deadline detection is on reconciliation. An uncertain or overdue Attempt retains the worktree reservation until the runtime confirms a terminal outcome. Request interruption for a live overrun; a failed or cancelled Attempt can be retried with a new key after inspecting partial changes. No managed continuation. |
| Workspace | Reuse Git/OpenCode worktrees and session moves. Session permissions allow only approved exact edit targets; a Git worktree is not an OS sandbox. Dependent tasks currently reuse the same worktree and its accepted outputs; no automated cross-worktree artifact promotion. |
| Evidence | Preserve native session identity, output fingerprint, review identity and message references. Operator collects deterministic checks and visual artifacts. The guarded `accept` operation checks evidence and permissions against the exact task/output. |
| Recovery | File lock plus atomic replacement for managed mutations. `execution-history/opencode/TASK-*.json` is the authoritative runtime lifecycle overlay; task YAML remains the approved intent artifact. If admission is ambiguous and the existing child has not started, `framework_recover` reuses its session and prompt IDs. A process crash may leave a lock; an operator must confirm that the writer is dead and recover under exclusive access. No automatic retry of ambiguous admissions. |

The guard is scoped to the managed workflow. The host user, arbitrary plugins, unguarded agents, direct server APIs, and direct file changes are part of the trusted environment. Do not grant these paths to a managed agent or allow untrusted plugins/configuration in the worktree. Keep the worktree exclusively in framework use during an attempt. Do not treat the ledger or an approval reference as a security boundary against a process with the host user's filesystem privileges. OpenCode version changes require fresh probes for plugin/tool registration, permission and tool hooks, child creation/move, and session outcomes.

Run `npm ci --ignore-scripts` and `npm test` in this directory to check the governance rules without a model or LoopForge.

## Validation on OpenCode 2.6.7

The `photo-app` smoke run verified local plugin and agent discovery, custom tool registration, native child creation and movement to a linked Git worktree, compiled prompt admission, recovery using the original child ID, scoped file writes, session outcome reconciliation, and independent review. A blocked dependency was rejected and repeating the dispatch key returned the original child. The unit suite also exercises approval, exclusive dispatch, failed and interrupted outcomes, reviewer permission rules, and acceptance with missing, failing, and complete evidence. Live review is separate from human acceptance. Event-driven reconciliation and automatic interruption are not implemented. Issue #7 adds a live dedicated-session start/replacement smoke; it does not constitute a new Photo App feature acceptance.

Probes against the actual review child's native permission endpoint allowed `read` and denied `edit`, `shell`, `bash`, `task`, and the `framework_capabilities` extension. The executor child allowed `edit` on the declared file and denied `edit` on the page outside its scope, `shell`, and `framework_capabilities`. These are permission decisions, not executions of mutation tools. The managed reviewer successfully read the output in the worktree.
