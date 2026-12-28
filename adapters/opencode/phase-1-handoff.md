# Phase 1 handoff: Framework OpenCode workspace

> **HISTORICAL RECORD — retained for audit history, not current operating guidance.** This handoff describes the
> Phase 1 state and the Phase 2 entry plan as written at the time. Machine-specific absolute paths are shown as
> placeholders (`<framework-checkout>`, `<photo-app-workspace>`). Issue #9 planning and stage-independent external
> references, described below as a future prerequisite, are now implemented and installed by the adapter; see
> [README.md](README.md) for current installation and operating instructions.

## Source and installation

- Repository: `<framework-checkout>`, branch `feature/issue-7-operational-orchestrator`, base `fa3df3316485ce9107b2be283874bc9602990774`. The existing checkout was clean at entry and was the only Framework worktree. The live remote branch and open PR #8 pointed to that same commit; open PR #6 was at `fa1c9641204a5d315ff6fc0b4fafcba00c2f175d` and is in its ancestry. Issues #5, #7, and #9 were open. Phase 1 changes are working-tree changes on that base.
- Installed runtime resources: Framework adapter `0.1.0` from `fa3df3316485ce9107b2be283874bc9602990774`. OpenCode **2.6.7**, Node **24.19.0**, npm **11.17.0**, Windows. The adapter is version-gated to 2.6.7.
- Follow [Install and synchronize](README.md#install-and-synchronize). In this repository the project configuration lives in `.opencode/framework.json` and the six project agent definitions in `.opencode/agents/agent-*.md`. The generated plugin, installed `framework-*` agents and command, resource manifest, and `execution-history/` are ignored. The self-install recorded ownership of 13 generated runtime files; it reused the 30 Git-owned schema and skill files without rewriting their Windows line endings. Task sources go in `tasks/`; referenced artifacts are workspace-relative. The Framework uses no project engineering binding for the startup smoke.
- Install npm dependencies before opening the location. The shared service tried to import the plugin while npm dependencies were absent and continued to report `Cannot find package 'yaml'` after reload even though Node could import the installed plugin. A fresh private server loaded the same plugin and completed the smoke. If the shared service retains such an error, use `opencode --standalone .` from the Framework root; verify registration before use.

## Agent and model inventory

The `agent` column is an OpenCode agent ID. The model column is a provider/model ID. The OpenCode location's model registry exposed `low`, `medium`, and `high` on **each** row. This is registry availability, independent of whether a specific model/variant was exercised and of the downstream router's reasoning settings. No requested ID or variant was absent from the post-bootstrap registry.

| Role | OpenCode agent | Model | Live evidence |
|---|---|---|---|
| Bounded implementation | `agent-build` | `9router/agent-build` | `medium` implemented and exercised the installer as a native subagent |
| Architecture and critical implementation | `agent-heavy` | `9router/agent-heavy` | `low` and `high` text probes returned `OK`; `medium` ran native architecture audit and dedicated control/session smoke |
| Independent review | `agent-review` | `9router/agent-review` | `medium` ran the independent bootstrap review |
| Bounded investigation | `agent-fast` | `9router/agent-fast` | `medium` text probe returned `OK` and a standalone control session inspected the registry |
| Visual evidence | `agent-vision` | `9router/agent-vision` | Registry only; no visual task needed |
| Documentation | `agent-docs` | `9router/agent-docs` | `medium` text probe returned `OK`; delegated documentation did not finish |

The dedicated primary agent is `framework-orchestrator` with `9router/agent-heavy#medium`. Managed `framework_review` uses the separate read-only `framework-reviewer` agent with the selected review profile's model. Bootstrap review is a native subagent assignment, independent of that managed Attempt path.

## Verification and limitations

- `npm ci --ignore-scripts` succeeded in both source and installed plugin directories. `npm test` in `adapters/opencode/` passed **26/26**: the 23 existing tests cover approval and dependency gates, allocation and Attempt model recording, recovery hash, deadlines, reservation, permissions, review/evidence acceptance, and managed engineering result provenance. The three installer tests cover preview, installation scope, repeat apply, preservation of project settings and modified generated files, missing revision, linked destination rejection, and retaining the old manifest when an owned file changes after preflight. Linked worktrees in those tests are disposable fixtures.
- The OpenCode command API invoked the installed `/framework` definition from an ordinary `build` session. `/framework start` returned a separate native session at the Framework root; `/framework inspect` read the registry and an empty ready set; `/framework resume Reply with READY. Do not use tools or dispatch anything.` queued a turn observed in the dedicated session; `/framework recover` marked the old registration lost and seeded a new session. Both initial and replacement contexts used hash `4d9b3663a5a8c4df85cba0c4c49323cf38fb29f2fe11a7d8dfe035432abd360a` for unchanged empty state. The replacement had one seed turn and no prior chat history. The first `/framework start` invocation chose inspect; retry invoked the intended tool. The Markdown command is interpreted by the model.
- The registered replacement Orchestrator later called `framework_capabilities` and returned all six configured profiles. That is live adapter discovery of native agents and models, not execution of a managed Attempt.
- An installed-adapter probe used synthetic executor/reviewer identities and the registered Orchestrator identity. The permission hook, pre-execution hook, and tool entry denied each of the four control operations. The registered Orchestrator could not dispatch a synthetic unapproved Task, and neither approval nor acceptance was exposed as a tool. The synthetic files were removed. This tests adapter gates directly; no application Task was dispatched, and live managed child permission enforcement was not repeated in Phase 1.
- Runtime success reaches review, not acceptance. Core remains responsible for authoritative artifacts, policies, approval, verification requirements, and acceptance. The Orchestrator allocates and reconciles Attempts; OpenCode provides native sessions, subagents, models, and tool execution; the adapter maps these contracts. Engineering capabilities are cross-cutting contracts with reusable providers and trusted project bindings.
- Recovery does not interrupt the old native session or replay commands. Active registry entries can survive a failed create/prompt; `inspect` shows persisted state rather than native liveness. Deadlines reconcile on demand. A new `/framework resume` is not a second gate for a previously approved Task. Capability config, referenced scripts, and the operator terminal are trusted. Issue #9 was then a separate prerequisite for artifact-first planning and stage-independent external references. Historical note: the Issue #9 planning runtime, external-reference schema, and planning schemas are now implemented and shipped by the installer; see `README.md` in this directory.

## Workstreams

- Architecture: native Explore audited the existing ownership/ADR/governance boundaries; `agent-heavy` audited workspace routing, session replacement, and command risks. Both identified the difference between persisted registration and native session liveness. No edits by those agents.
- Resources: the existing global `explorer` (`9router/agent-build`, no pinned variant) audited the plugin layout, four mandatory skills, schema, fixture assumptions, and version gate. Before bootstrap, the six desired model IDs were already present but their corresponding agent IDs were absent. The lead installed the adapter and wrote `.gitignore`, the Framework config, and six workspace agent definitions.
- Adoption: `agent-build` implemented `adapters/opencode/install.mjs`; the lead added `adapters/opencode/install.test.mjs`, ran the full suite, and applied and re-previewed the installer in the Framework workspace.
- Documentation: `agent-docs` was assigned the architecture notes but was stopped after returning no deliverable. The lead updated `README.md`, `CHANGELOG.md`, `adapters/opencode/README.md`, this handoff, and `specifications/architecture/{architecture-baseline,ownership-and-issue-5-migration,adr-001-operational-orchestrator}.md` using the read-only audits and runtime evidence. The proposal and ADR statuses were preserved.
- Independent review: `agent-review` inspected the installer, test coverage, workspace configuration, adapter boundaries, and documentation without making edits. It identified a manifest-provenance gap when reusing an owned file. The lead added a pre-publication digest and safe-path recheck for all current owned files and a regression test. The reviewer verified the fix. These integrity checks still require an idle workspace; they do not lock out concurrent writers.

## Phase 2 — separate OpenCode session

1. Open a separate session for `<photo-app-workspace>`. Inspect that workspace's Git state and local OpenCode config there before changes. Confirm the Framework source revision and read the [installation guide](README.md#install-and-synchronize).
2. Preview the installer targeting the Phase 2 workspace. Resolve any conflicting local files deliberately; preserve project-specific agents, tasks, state, and capability bindings. Apply the pinned canonical resources and run the locked npm install at the destination plugin directory.
3. Validate the destination's `framework.json`, actual executor agent IDs, 9Router model IDs/variants or project equivalents, and trusted project capability bindings. Confirm runtime registration using the installed OpenCode version. Smoke `/framework inspect`, `start`, `resume` with a no-op, and `recover` without approving or dispatching an application Task.
4. Record evidence and project-specific settings in that session. Check Issue #9 separately before starting any workflow that depends on artifact-first planning. Phase 1 did not inspect or change the Phase 2 workspace.
