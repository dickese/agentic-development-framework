# OpenCode adapter (initial implementation)

Targets **OpenCode 2.6.7**. The runtime contract, capability model, and execution governance under `specifications/architecture/` govern this adapter. See the official V2 [server plugin](https://opencode.ai/docs/build/plugins/server/), [agent](https://opencode.ai/docs/agents/), [permissions](https://opencode.ai/docs/permissions/), and [OpenAPI](https://opencode.ai/docs/openapi.json) references. The adapter pins its runtime version until revalidated.

## Install and synchronize

From a Framework checkout with Node 24 and Git, preview the pinned resource set for an existing workspace, then apply it when the preview is clear. For a Framework self-install, use `.` as the workspace.

```powershell
node adapters/opencode/install.mjs <workspace> --revision <framework-commit>
node adapters/opencode/install.mjs <workspace> --revision <framework-commit> --apply
npm --prefix <workspace>/.opencode/plugins/framework ci --ignore-scripts
```

The workspace must use ordinary local paths. Run apply while the destination is idle and under your exclusive control. The plugin derives its root from `<workspace>/.opencode/plugins/framework/`. The installer reads committed Framework resources: the adapter modules (including the Issue #9 `planning.mjs` and `github-reference.mjs` runtime) and npm manifests, the three `framework-*` agent definitions, the `/framework` command, the Task, feature, implementation-spec, and external-reference schemas, and canonical global skills. Context compilation always loads `framework-operating-contract`, `skill-selection`, `context-engineering`, and `minimal-implementation`; other global skills are loaded when a Task names them. Keep the canonical schemas and global skills at their existing framework paths: Core loads `specifications/schemas/task.schema.json`, `feature.schema.json`, `implementation-spec.schema.json` (YAML repository implementation documents), and `external-reference.schema.json` (Issue #9 planning) from the framework root; `planning.mjs` and `operator.mjs` resolve them relative to the workspace root. Task YAML belongs in `tasks/`, referenced artifacts stay at project-owned workspace-relative paths, and runtime state is written beneath `execution-history/opencode/`. Keep `execution-history/`, `node_modules/`, and any private local config or evidence out of Git. The Framework checkout ignores its generated runtime copies and local install manifest.

Preview reports the requested source revision, the previous installation revision, and per-file actions. A conflict blocks apply. Existing resources that already match the source can be reused; only files recorded as installer-owned can be updated automatically, and only when they still match the recorded bytes. Identical unowned copies are reported as `reuse` and copies that differ only in CRLF/LF line endings as `reuse-line-endings`; neither is claimed, so they do not become installer-owned. The installer validates the manifest entries against the resources actually present at the manifest's declared Git revision, which must remain available locally: every baseline resource and skill present there must be listed with its canonical digest, and later-managed resources that did not exist at that revision are not required in an older manifest. The requested target revision still requires every managed resource. It leaves previously installed files that are no longer in scope on disk and drops their ownership entries. Keep `.opencode/framework-install.json` local to retain update provenance. File replacements are atomic individually; an apply is not a single transaction. If interrupted, preview again at the **same** revision: the Photo App adoption option can reclaim listed resources already written. Without an adoption plan a partial fresh install may leave canonical files unowned; restore the pre-install snapshot before retrying if complete ownership is required. Conflicting files require operator review before retrying.

### Adopt the pre-existing Photo App runtime

Run the installer from a checkout of this adoption release. Use the same full commit for `--revision` so both the resources and the `photo-app-phase2` adoption plan come from that revision:

```powershell
$workspace = 'D:\prj\photo-app'
$revision = (git rev-parse HEAD).Trim()
node adapters/opencode/install.mjs $workspace --revision $revision --adopt photo-app-phase2
# After inspecting the complete preview and ensuring exclusive access:
node adapters/opencode/install.mjs $workspace --revision $revision --adopt photo-app-phase2 --apply
node adapters/opencode/install.mjs $workspace --revision $revision
npm --prefix "$workspace/.opencode/plugins/framework" ci --ignore-scripts
```

The plan covers only the 43 resources audited at Phase 2 entry. It is unchanged when the installer resource set grows: the five resources added to the managed set later (`planning.mjs`, `github-reference.mjs`, `external-reference.schema.json`, and the `feature` and `implementation-spec` schemas planning loads) are not in the adoption plan. On an existing Photo App workspace the three Issue #9 resources install as newly owned `create` files; an unowned file at one of those paths that differs from the pinned bytes still blocks apply as a conflict, and an identical one is reused without being claimed (`reuse`). `migrate` means the unowned file matched the plan's SHA-256 and will be replaced by the committed resource. `adopt` means the listed file already matches the destination revision and will be claimed without rewriting it. A changed legacy file, an altered installer-owned file, or a linked target still blocks apply. The plan and destination paths get no access to application code, project configuration, worktrees, Task YAML, or runtime ledgers. After apply, preview without `--adopt` reports 48 `reuse-owned` files only when every managed file is installer-owned (for example a fresh install). Unowned files that already equal the canonical bytes are reported as `reuse` and stay unclaimed, and unowned files that differ only by CRLF/LF line endings are reported as `reuse-line-endings` and stay unclaimed; neither is counted as owned. In particular, the two pre-existing planning schema copies in Photo App match canonical bytes apart from line endings, so after apply its preview reports 46 `reuse-owned` plus 2 `reuse-line-endings`. To make those copies installer-owned, move them aside after review and let a fresh preview create them (or adopt them explicitly in a future plan). Keep the existing `opencode.json` skill source (`./skills/global`); the Framework now supplies those skills' discovery descriptions. Do not use the legacy Photo App sync script to rewrite installer-owned copies.

Before applying in Photo App, archive the current resource and Task evidence outside managed directories and ensure no managed work is active. Canonical skill content participates in the Task revision, so existing approvals can become stale. Retain old Task and ledger records as historical evidence. Recreate eligible work from this release's [`templates/task.yaml`](../../templates/task.yaml) as drafts; assign unused IDs for replacements if an existing ledger has attempts or acceptance history. Carry over human-approved scope and criteria, use `{ task_id: TASK-NNN, relation: blocks }` for real prerequisites (`related` for informational links), and use existing workspace-relative artifact paths in the context. For managed execution, set the repository, `git-worktree` isolation, and exact repository-prefixed writable file paths. Set role, complexity, capability requirements, and timeout as appropriate; model and provider choices stay in project profiles. Run `node .opencode/plugins/framework/operator.mjs validate TASK-NNN` from the workspace root. It checks schema and context and prints the resulting revision without touching the ledger. The approval command separately validates the actual linked worktree; human approval is required for the new revision. Do not reuse old approval hashes or edit ledgers to advance state.

Start `opencode --standalone .` at the Photo App workspace root, run `/framework inspect` in an ordinary control session, and check the existing registration and eligible work before choosing a session-control action. Test fresh start and recovery only in a workspace with no active managed work, preferably an isolated empty fixture. The adapter compiles the selected skills into context and hashes the content; skill metadata is validated in the Framework test suite and selection policy is authoring guidance, not an automated runtime gate. The Issue #9 planning runtime modules, the external-reference schema, and the feature and implementation-spec schemas planning loads install with the adapter; no separate Issue #9 installation step is required.

The installer does not synchronize project settings. Review and preserve the target's existing `.opencode/framework.json`, capability bindings, and executor agents. Use the [Framework workspace config](../../.opencode/framework.json) and [local agent definitions](../../.opencode/agents/) as examples. An `orchestrator` block selects a primary agent, a model `{providerID, id}`, and a variant; each `profiles` entry declares an independent `agent` ID, model, roles, variants, and capabilities. Declare only locally available capabilities. Confirm agent registration with `opencode debug agents` and candidate models with `opencode models` from the target workspace. Variant declaration is an allocation input, not an inference probe. Keep provider credentials in the existing OpenCode configuration. A capability binding is optional for a startup smoke; configure `engineeringProfile` and `verificationBindings` only when trusted project operations are ready. The optional `planningApproval` key (`"per-task"` default, or `"plan"`) selects the plan-approval policy used by `operator.mjs plan-approve`; per-task keeps every selected Task needing its own Task approval, plan mode makes non-gated grants automatic.

Open OpenCode at the installed workspace root, using an ordinary primary agent. If an existing shared service cached an import failure before npm finished, use a fresh `opencode --standalone .` from the workspace. Use the [dedicated-session commands](#dedicated-orchestrator-session-and-allocation) to test registration before creating or approving work. `/framework inspect` is a read-only first check. For managed work after bootstrap:

1. Pre-provision a linked Git worktree beneath the workspace from the approved application base, leaving the ordinary application checkout alone. The adapter validates this worktree; it does not create, integrate, or delete it. Use exact repository-prefixed writable file paths.
2. After human approval, run `node .opencode/plugins/framework/operator.mjs approve TASK-001 <worktree> <approval-reference>` from the workspace root. Ask the dedicated Orchestrator to dispatch with a stable request key, reconcile via `framework_status`, and start `framework_review`. Executor and reviewer sessions are OpenCode-native. The reviewer can read, glob, and grep; the executor has no managed shell. Record actual check results and criterion evidence with their artifact paths.
3. Run `node .opencode/plugins/framework/operator.mjs output TASK-001` for the output revision. From a trusted terminal, prepare a JSON evidence packet and use `node .opencode/plugins/framework/operator.mjs accept TASK-001 <packet-path>` after the human accepts the output. A packet contains `attemptId`, `outputRevision`, `approval` (explicit human decision reference), `criteria` (keyed by criterion ID), `checks` (keyed by required or conditional check name), and `review` (with `sessionID`). Every evidence entry contains `passed: true`, a workspace-relative `execution-history/` file path, and `hash` (obtained with `operator.mjs hash TASK-001 <path>`). The operator attests the meaning and provenance of these files; the adapter checks their content hashes and attempt/output binding. Conditional checks are treated as required in this milestone.

## Dedicated Orchestrator session and allocation

For dedicated mode, configure `orchestrator` and install `commands/framework.md` in `.opencode/commands/`. Use `/framework start`, `/framework inspect`, `/framework recover`, and `/framework resume <instruction>` from an ordinary chat. The initial turn is instructed to report readiness and wait. `/framework resume` queues a bounded instruction such as requesting status or cancellation for a specific Attempt; a fresh resume is not an enforced gate on an already-approved Task. Only the registered session and its configured agent can use coordination tools in dedicated mode. The standalone `framework-coordinator` remains a compatibility path when `orchestrator` is omitted. Approval and acceptance stay on the trusted operator CLI.

The user's ordinary chat is the **control surface**. Control tools callable only from a non-managed session: `framework_session_start` (create and seed the dedicated session from persisted ledger state), `framework_session_inspect` (read-only ready set, per-Task status, overdue attempts, registry), `framework_session_resume` (queue an instruction), and `framework_session_recover` (mark the registered session lost and replace it; unchanged state rebuilds the identical context hash). Recovery re-seeds context; it does not interrupt the previous native session or replay its commands. Coordinator tools (`framework_dispatch/status/cancel/review/recover/capabilities/engineering`) require the configured agent in the registered session in dedicated mode. Managed executors and reviewers cannot call session-control tools.

Allocation (`allocation.mjs`, Orchestrator-owned): hard-filter profiles by required capabilities, then role preference — architecture or high/critical complexity/risk → `agent-heavy`; bounded implementation → `agent-build`; review/visual/docs/investigation → `agent-review`/`agent-vision`/`agent-docs`/`agent-fast` (review and visual independence are hard constraints: no silent fallback). Task hints are additive optional schema fields `execution.allocation.role|complexity` and `execution.timeout_ms`. Every attempt records `allocation` (reason, fallback), requested model/variant and resolved variant, and `deadline_at`; overdue attempts reconcile to `unknown` on `framework_status` — a timeout never implies success. Retries are new attempts with fresh keys. See [ADR-001](../../specifications/architecture/adr-001-operational-orchestrator.md).

## Artifact-first planning and external references (Issue #9)

Planning records live in `execution-history/opencode/planning.json` (references, links, proposals, task plan bindings). Canonical artifact bodies are never written by Core: a proposed plan carries exact `drafts`; the operator publishes them through the normal Git workflow (one coherent commit), after which Core's drift detection sees the published revisions. See [Artifact-first Planning and External References](../../specifications/architecture/artifact-first-planning.md) for the full contract, audit map, and worked request examples.

Operator planning/reference commands (JSON on stdout; errors on stderr with exit 1; request files are JSON, read workspace-relative):

```text
node operator.mjs plan-inspect    <JSON-path>                  # {entry:{kind,id,path}|{kind:"external",reference}, context:[...], repository_context:[paths]}
node operator.mjs plan-propose    <JSON-path>                  # inspect request + basis, summary, findings, changes, tasks
node operator.mjs plan-status     <plan-id>                    # plan + stale reasons + drift_token
node operator.mjs plan-approve    <plan-id> <worktree> <human reference>
node operator.mjs plan-dismiss    <plan-id> <human reference>  # withdraw an unapproved proposal not bound to a Task
node operator.mjs reference-observe <JSON-path>                # one external-reference.schema.json observation
node operator.mjs reference-link  <JSON-path>                  # {artifact:{kind,id,path}, reference, revision, relation}
node operator.mjs reference-github <owner/repo> <issue-number> # read-only gh api read + observe
node operator.mjs approve-drift   TASK-001 <drift-token> <human reference>
```

Approval policy: `plan-approve` approves the coherent plan under `planningApproval` (`per-task` default or `plan`). Grants bind each selected Task to its exact revision and the single linked worktree; a Task with `human_approval.required_before_execution` or `verification.risk_level` high/critical is never automatic and always requires its own Task approval (`operator.mjs approve`, which records the `plan_id`). Previously independently approved, unchanged legacy Tasks keep their authorization; a pending Task selected in an unapproved plan cannot receive its first legacy approval. `plan-dismiss` withdraws an unapproved proposal that is not bound to a Task so it stops gating legacy Task approval. `approve-drift` is an operator-only disposition of plan drift on a completed/reviewing Attempt whose Task package is unchanged: it records the exact drift reasons and token on the Attempt (evidence and acceptance are still required) and never restores plan validity or unblocks fresh dispatch/recovery.

Managed tools (dedicated Orchestrator/coordinator sessions only): `framework_plan_inspect` and `framework_plan_propose` accept a `request` object (the inspect/propose JSON above); `framework_plan_status` takes `{id}`. Worked request examples (external-only fix into one Task, existing-Task plan, context lists) are in the architecture doc. The agent presents the plan for operator review; it must not publish drafts, approve plans, or treat external evidence as acceptance.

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
