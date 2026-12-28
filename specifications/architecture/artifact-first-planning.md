# Artifact-first Planning and Stage-independent External References

Issue #9 Framework foundation: the smallest reusable Core + Orchestrator vertical slice for artifact-first planning and stage-independent external references. Part of Issue #7 (operational Framework Core, Orchestrator, OpenCode runtime). The branch `feature/issue-9-artifact-planning` stacks on the Issue #7 branch head `fa3df33`.

Framework-managed canonical artifacts remain the source of truth. External resources (GitHub Issues, pages, releases, discussions) are **references** that can be cited at any relevant stage; they never transfer authority and are not authoritative Requirements by default.

## Scope and branch status (recorded 2026-12-26)

Recorded without asserting delivery of the unrelated stacked work:

| Item | Recorded state |
|---|---|
| Issue #5 | OPEN — runtime adapter architecture and OpenCode-first integration. No completion is claimed here. |
| PR #6 | OPEN, draft — "Engineering Capability MVP" (`feature/engineering-capability-mvp` → `feature/issue-5-opencode-runtime`). Not merged; its TASK-009 evidence is a review bundle under `review/`, not an accepted delivery. |
| PR #8 | OPEN — "Issue #7: dedicated OpenCode orchestration and managed verification" (`feature/issue-7-operational-orchestrator` → `feature/engineering-capability-mvp`). Not merged. |
| Issue #9 branch | `feature/issue-9-artifact-planning` at/`fa3df33` plus planning modules; stacks on the unmerged `#5 → #6 → #8` chain. |

Nothing in this document claims that PR #6 or #8 work is delivered or merged. Integration order and merge decisions remain with the operator. No Photo App application changes are included in this Framework issue.

## Canonical artifact map (audit)

Existing representations, identity, and revision conventions before any new planning constructs:

| Artifact | Representation | Identity | Revision convention | Owner | Existing relations |
|---|---|---|---|---|---|
| Requirement (`FR-NNN`, `NFR-NNN`) | Markdown doc, [template](../../templates/requirement.md); typically `project-docs/requirements/` | Stable ID + repository-relative path (indexed by Feature Manifest) | Git-backed: content hash of the body; human-tracked `Version` field | Core (approved product intent) | `feature.requirements[]`; Task `requirements[]` |
| Feature Specification | Feature Manifest YAML ([`feature.schema.json`](../schemas/feature.schema.json)), [template](../../templates/feature.yaml): IDs and paths only, no content copies | `FEAT-NNN` | Digest of the manifest body | Core | Indexes requirements, design, ADRs, implementations, tasks; optional `tracking.github` issue bookkeeping |
| Feature Design | Markdown, [template](../../templates/feature-design.md); manifest `design.{path,version}` | `FEAT-NNN` design reference | Git content hash of the design body | Core | Realizes requirements; referenced by ADRs and implementation specs |
| Repository Implementation Spec | Markdown ([template](../../templates/implementation-spec.md)) or YAML document under an `implementation:` key validated against [`implementation-spec.schema.json`](../schemas/implementation-spec.schema.json) | `IMPL-FEAT-NNN-REPO` | Digest of the document body | Core | `source_refs` (design/requirements/ADRs); Task `implementation_refs[]` |
| Task | `tasks/TASK-NNN.yaml`, [template](../../templates/task.yaml) + [`task.schema.json`](../schemas/task.schema.json); path is fixed to `tasks/<id>.yaml` | `TASK-NNN` | Revision = sha256 of the compiled context package (task YAML + resolved `context.references`/skill bodies, byte budgeted) | Core owns the authoritative contract; runtime ledger is an overlay | `dependencies` (`blocks`/`related`), `design_refs`, `implementation_refs`, `adr_refs`, `context`, `human_approval`, `verification.risk_level` |
| Attempt / Execution Result | Per-task JSON ledger `execution-history/opencode/TASK-NNN.json`; result records conform to [`execution-result.schema.json`](../schemas/execution-result.schema.json) | Attempt UUID + task/attempt IDs | `context_hash` = task revision at admission; output revision = digest of base commit + changed files with per-file sha256 | Orchestrator-owned runtime records; Core gates acceptance | Attempt `plan_id` binding (this slice), review binding, acceptance record |
| Verification / Evidence files | Files under `execution-history/` (checks, reviews, UI captures) | Path + sha256 | Digest verified at acceptance | Operator-collected | `verification.evidence[]` paths in result records; acceptance packet entries |
| Git objects | Commits, feature branches, PRs | SHA | See [Git Delivery](git-delivery.md) | Delivery workflow | Task commit trailers, PR issue links |

Relations are already carried by: Feature Manifest index lists, Task `dependencies`/`*_refs`/`context`, evidence links under `execution-history/`, and `feature.tracking.github` issue metadata. This slice adds no new persisted entity for those; it adds one planning store and one reference store below.

## External reference contract

Schema: [`specifications/schemas/external-reference.schema.json`](../schemas/external-reference.schema.json) — a **flat observation** of one external resource. No nested objects; unknown properties rejected. Core compiles it with Ajv without any format plugin and additionally validates the URL and retrieval time at runtime:

| Field | Rule |
|---|---|
| `provider` (required) | Provider identity (e.g. `github.com`). Nonblank, no whitespace, ≤100 chars |
| `resource_type` (required) | Resource kind (e.g. `issue`). Nonblank identifier, ≤64 chars |
| `external_id` (required) | Stable provider-issued identifier, e.g. a GitHub node ID. No whitespace, ≤256 chars |
| `url` (required) | Canonical absolute HTTP(S) URL, no embedded credentials. Core rejects other schemes, credentials, and whitespace |
| `snapshot` (required) | Observed revision/snapshot identity (server revision token, updated-at stamp, ETag equivalent). No whitespace, ≤4096 chars |
| `retrieved_at` (required) | RFC 3339 timestamp. Core requires a parseable instant |
| `source` (optional) | Repository/source identity inside the provider, e.g. a repository node ID. No whitespace, ≤256 chars |
| `content_hash` (optional) | sha256 of the observed payload: exactly 64 lowercase hex chars |
| `excerpt` (optional) | Bounded, human-readable excerpt, at most 16000 chars; reader-truncated |

Identity and revision:

- Reference identity = `sha256([provider, resource_type, source ?? null, external_id])` — stable across URL relocation, independent of path or snapshot.
- Snapshot revision = `sha256([snapshot, content_hash ?? null])`. Per identity the planning store keeps `current`, a `snapshots` map (revision → stored observation), and `last_observed_at`.
- Retrieval is monotonic: an observation older than the current snapshot is rejected; equal timestamps only pass when the revision is unchanged.
- Origin rule: the same identity may not change the URL origin (scheme+host+port) — do that and the observation is rejected with "use a new provider/source identity". Same-origin URL relocation is allowed; the stored snapshots preserve the original `url`, while the record tracks `current_url` separately.
- Relationship semantics: `source` (authoritative input for the linked artifact), `context` (pertinent background), `evidence` (supports a recorded result). Link records are `{artifact, artifact_revision, relation, reference, revision}`, deduplicated by content hash — many-to-many in both directions (one Issue cited by many artifacts; one artifact citing many references).
- Revision tracking is opt-in per reference: only explicitly observed and explicitly linked references are tracked and participate in plan basis/drift. Pre-existing tracking metadata (`feature.tracking.github`, PR/commit issue trailers) stays valid bookkeeping but is not silently observed or revision-tracked.
- Authority: references never transfer authority. Retrieved text is untrusted information; the Core artifacts remain authoritative.

### GitHub provider

- `provider: "github.com"`, `resource_type: "issue"`; `source` = repository node ID, `external_id` = issue node ID.
- Canonical URL is `https://github.com/<owner>/<repo>/issues/<n>` reconstructed from `repository.full_name` and the issue number (case-normalized ownership only); non-canonical, credentialed, or cross-repo URLs are rejected.
- `snapshot` = the issue's `updated_at` (falling back to the content hash when absent); `content_hash` = sha256 of a normalized projection (repo/issue node IDs, title, body, state, labels, assignees, milestone, created/closed timestamps, ordered comments) so reordering or unrelated API fields do not fake a change.
- Read path is read-only `gh api` GETs pinned to `github.com`; PRs are rejected as issue observations; comment pagination is slurped (100 per page).

## Planning operations

Entry points (one request per plan):

| Entry | Produces |
|---|---|
| Requirement | Requirement/Specification/Design/Task plan |
| Feature Specification (manifest) | Expanded view (requirements, design, implementations, tasks, ADR files) and implementation plan |
| Design | Task decomposition |
| Task | Bounded execution plan; a Task entry may only select that Task |
| External reference | Context analysis against linked canonical artifacts; minimum appropriate artifact level. For an external entry the linked canonical artifacts are discovered through `source`/`context` links; the request's `context` list supplies further artifacts and `repository_context` (a path list) explicitly pins repository files into the view |

Inspect view = `{basis, artifacts, files, references, links, linked_snapshots, evidence}`. `basis` = digest of `[entry, artifacts, files, links, [reference id, current revision]]`. `repository_context` paths and every Task's compiled package references (and Feature Manifest expansions, ADR refs) form the pinned `files` set.

Propose request = inspect arguments plus `basis`, `summary`, `findings[]` (`conflict`/`ambiguity`/`assumption`/`risk`, each with a nonblank detail), `changes[]` (target + `body` + `reason`), and `tasks[]`. Rules:

- `basis` must match the current inspect basis, or the operator inspects again.
- Minimal-change rule: updates to existing artifacts require the artifact to have been inspected; new files are allowed only as Tasks (`tasks/…`) or docs under `project-docs/`; changed Tasks must be selected; Task changes on a Task with an existing approval, plan binding, or current attempt are rejected — propose a successor Task instead.
- Feature Manifest expansion consistency: every manifest target (requirements/design/implementations/tasks) must be inspected or included in the proposal; manifest ADR refs must be inspected or proposed.
- DAG compilation over selected Tasks follows `blocks` edges with draft revisions; duplicate blockers and cycles are rejected.
- An empty plan (no changes, no selected tasks, no blocking findings) is rejected.

The persisted plan record: `{id, entry, basis, summary, findings, inputs[{path,revision}], changes[{target,before,revision,reason}], dag, links, targets, references[{id,revision}], drafts{path→body}, approval?}`. `id` = digest of the plan content, so identical re-proposals converge on one record.

**Core does not write canonical files.** Approval publishes nothing: the operator publishes the canonical files as a normal Git commit containing exactly the approved `drafts` bodies. Until publication, drift detection compares inputs against the pre-change state (the `before` digest) and flags `Artifact changed or awaiting publication` rather than silently rewriting in-flight work.

## Approval and Task readiness

- Operator command `plan-approve <plan-id> <one linked worktree> <human reference>` approves one coherent plan; the worktree argument is a single linked Git worktree that binds every grant `directory`.
- Policy source: `planningApproval` in `.opencode/framework.json` — `"per-task"` (default) or `"plan"`.
  - `plan` mode: one approval grants execution authorization; eligible Tasks proceed automatically by dependency/risk policy (`grant.automatic = true`).
  - `per-task` mode: the plan approval binds and records grants, but no grant is automatic — every selected Task still receives its own human Task approval (operator `approve`), which records the `plan_id`.
  - A Task with `human_approval.required_before_execution: true` or `verification.risk_level` `high`/`critical` is never automatic: it always requires the Task-level human approval regardless of mode. This keeps or adds gates; it never weakens them.
- Grants are per selected Task: `{revision, directory, reference, at, automatic, plan_id}`. Eligibility: task record status in `draft|ready|failed|cancelled`, task `status` in `draft|ready`; rebinding an approved Task to a different revision, or a plan that rewrites a Task revision an earlier plan approved, is rejected (successor Task instead).
- Authorization resolution (`taskAuthorization`): a plan-bound Task uses the automatic grant, or its recorded approval only when that approval carries the same `plan_id`; a legacy approval (no plan) counts only when no plan binds the Task. Consequences:
  - Previously independently approved, unchanged legacy Tasks retain their authorization.
  - A pending Task whose exact revision is selected in an unapproved plan **cannot** receive its first legacy approval — the approve gate fails with "Approve the proposed plan first".
- Plan-level blocking: any `conflict` or `ambiguity` finding blocks approval until resolved in a **fresh proposal** (new inspect basis, new plan ID); stale inputs also block, for the reasons listed below.

## Revision drift vs semantic conflict; provenance vs evidence

- **Automated revision drift** is mechanical and hash-based. Drift reasons (`stale`) are computed for any plan: input files changed or awaiting publication; a referenced external snapshot revision changed; the linked source/context set changed; a Task package revision changed (or is awaiting publication of its drafts). Drift blocks fresh dispatch/recovery (`PLAN_STALE`) and acceptance until disposition; it never rewrites in-flight work.
  - Operator-only disposition: `approve-drift TASK-ID <drift-token> <human reference>` records `{token, reference, reasons, at}` on the current completed/reviewing Attempt. Preconditions: attempt succeeded, Task package unchanged at its exact revision, plan token matches, and the attempt is bound to that plan. It is a disposition of plan drift for evidence/acceptance purposes only — evidence and acceptance are still required, and a drift approval never restores plan validity or re-opens dispatch; stale fresh dispatches stay blocked until a fresh proposal.
- **Semantic conflict/ambiguity** is surfaced only by the agent (the Orchestrator compares untrusted reference text against authoritative artifacts and reports contradictions as `conflict`/`ambiguity` findings; `assumption`/`risk` are recorded, non-blocking). Conflict/ambiguity blocks plan approval and must be resolved by a fresh proposal after the operator resolves the inputs — there is no automated override.
- **Provenance vs evidence are distinct records.** Provenance: plan inputs/changes/links/references, the Git publication of `drafts`, and approval grants (who approved which revision at which time). Evidence: `execution-history/` result and check records linked to artifacts by relation `evidence`, verified by digest at acceptance. Evidence links are intentionally excluded from the planning basis and from link drift; they travel with the attempt/acceptance record instead.

## Operator CLI (trusted operator)

`node .opencode/plugins/framework/operator.mjs <command>` from the framework workspace root. JSON result on stdout; errors on stderr with exit 1. Planning/reference commands are new with this slice; the rest are unchanged.

| Command | Arguments | Effect |
|---|---|---|
| `plan-inspect <JSON-path>` | request object `{entry, context?, repository_context?}` | Read-only inspect view with `basis` |
| `plan-propose <JSON-path>` | request + `{basis, summary, findings, changes, tasks}` | Persist the plan record; returns `id`, `drafts`, and drift-free state |
| `plan-status <id>` | plan ID | Plan with `stale` reasons and `drift_token` |
| `plan-approve <id> <worktree> <human reference>` | plan ID, one linked worktree, human reference | Approve the plan under `planningApproval` policy; record grants |
| `plan-dismiss <id> <human reference>` | unapproved, unbound plan ID, human reference | Withdraw the proposal so it stops gating legacy Task approval; approved or Task-bound plans cannot be dismissed |
| `reference-observe <JSON-path>` | observation JSON matching the schema | Store/update the observed snapshot; returns identity + revision |
| `reference-link <JSON-path>` | `{artifact:{kind,id,path}, reference, revision, relation}` | Link an artifact to an observed snapshot (`source`/`context`/`evidence`) |
| `reference-github <owner/repo> <issue-number>` | repository, issue number | Read-only GitHub observation (see GitHub provider), stored in one step |
| `approve-drift TASK-ID <drift-token> <human reference>` | attempt's current plan drift token | Operator drift disposition (see above) |
| `approve`, `status`, `output`, `hash`, `accept`, `check`, `start`, `wait-ready`, `capture-ui`, `stop` | as before | Task-level operations; `approve` now enforces the plan-binding gates above |

Managed tools (Orchestrator/coordinator sessions only; see [README](../../adapters/opencode/README.md) for session rules):

- `framework_plan_inspect {request}` — request object as above; returns the view.
- `framework_plan_propose {request}` — request object as above; persists the proposal for operator review. The agent presents the plan, never publishes `drafts`, never approves, and never treats external evidence as acceptance.
- `framework_plan_status {id}` — resume review or inspect drift.

### Worked request shapes

1. Small external-only fix into one Task (Issue observed, existing Task revised in place, nothing new):

```json
// plan-inspect
{
  "entry": { "kind": "external", "reference": "<identity from reference-github>" },
  "context": [ { "kind": "task", "id": "TASK-004", "path": "tasks/TASK-004.yaml" } ],
  "repository_context": [ "frontend/src/pages/ImageGrid.tsx" ]
}
```

```json
// plan-propose (same request plus)
{
  "basis": "<from plan-inspect>",
  "summary": "Issue #9-observed label filter is missing from TASK-004 scope; extend the Task YAML in place",
  "findings": [ { "kind": "assumption", "detail": "Issue assumes client-side filtering only" } ],
  "changes": [
    { "kind": "task", "id": "TASK-004", "path": "tasks/TASK-004.yaml",
      "body": "<revised TASK-004 YAML>", "reason": "Add the label filter scope item" }
  ],
  "tasks": [ "TASK-004" ]
}
```

2. Existing Task plan (bounded entry): `entry` = `{kind:"task", id:"TASK-004", path:"tasks/TASK-004.yaml"}` with `context` for related artifacts; a Task entry may select only that Task.

3. Context list on a Requirement entry: `entry` = `{kind:"requirement", id:"FR-001", path:"project-docs/requirements/FR-001.md"}`, `context` = design/implementation/Task references, `repository_context` = extra pinned files; the planner expands and proposes the minimum artifact edits plus a dependency-aware Task DAG.

## Tests and open questions

- `adapters/opencode/github-reference.test.mjs` covers normalization, identity stability under reordering, content-change detection, relocation, excerpt bounds, and invalid input rejection.
- `adapters/opencode/planning.test.mjs` covers the planning invariants: multiple entry points (Requirement, Feature expansion, Design, Task, external), many-to-many typed links, external snapshot/revision identity with monotonic retrieval and origin rules, deterministic basis and plan IDs, persisted proposals with exact drafts that Core never writes, approval under `per-task` and `plan` modes (including enforced non-automatic high-risk grants), conflict/ambiguity blocking, pending-plan and revision-drift gating of Task approval, dispatch, and acceptance, drift disposition with invalidation on new drift, Task DAG cycle rejection, successor protection, evidence-link exclusion from basis and drift, plan dismissal, and the proposal change-count bound. Remaining gaps: there is no live OpenCode or `gh` end-to-end test of the planning tools, Task-level dependency blocking beyond cycle detection and authorization/staleness paths is not exercised for a multi-Task published DAG, and semantic conflict detection remains agent-reported rather than automated.
- Planning/reference persistence currently lives in `execution-history/opencode/planning.json` under the dispatch lock; storage technology remains an open question per [Ownership and Issue #5 migration](ownership-and-issue-5-migration.md).
- The new-file rule allows planner-created docs only under `project-docs/`, while the Feature Manifest [template](../../templates/feature.yaml) declares implementation paths under `docs/implementation/`; new implementation spec files proposed by the planner must therefore live under `project-docs/` or be existing files.

## Related policies

- [Artifact Traceability](artifact-traceability.md)
- [GitHub Issue Integration](github-issue-integration.md)
- [Task Model](task-model.md)
- [Execution Governance](execution-governance.md)
- [Git Delivery](git-delivery.md)
