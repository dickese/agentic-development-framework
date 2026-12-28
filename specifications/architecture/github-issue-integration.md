# GitHub Issue Integration Policy

## Purpose

Define how GitHub Issues participate in the framework lifecycle without replacing framework artifacts or executable tasks. This policy is provider-aware in its concepts but GitHub-specific in its first integration.

## Authority and responsibility

Keep three responsibilities distinct:

| Layer | Responsibility | Source of truth |
|---|---|---|
| GitHub Issue | Work tracking: intake, discussion, status, labels, assignees, milestone, PR links | Current coordination state and discussion |
| Framework artifacts | Requirements, Feature Design, ADRs, repository Implementation Specs, Task specs | Approved intent, design decisions, scope, acceptance criteria, executable task contract |
| Orchestrator/executors | Dependency scheduling, context compilation, execution, verification, evidence | Execution attempts, task state proposals, verification evidence |

A GitHub Issue is not a replacement for a Requirement, Feature Manifest, Feature Design, ADR, Implementation Spec, or Task. Do not duplicate full artifact content into the issue; summarize it and link to canonical paths/revisions.

## Mapping model

- A GitHub Issue may initiate a bug fix, feature, investigation, documentation change, or a bounded task.
- A feature may have one primary GitHub Issue and optional related/follow-up issues.
- A framework Feature Manifest may reference multiple GitHub Issues through its optional `feature.tracking.github.issues` list. Record the repository, issue number, URL, and relationship role.
- A framework Task remains the unit of execution. It may be linked from an issue body/comment by its stable `TASK-NNN` ID and repository-relative path. Do not create one GitHub Issue per task by default.
- A task-specific GitHub Issue is appropriate only when the task needs independent discussion, ownership, prioritization, or visibility outside the feature issue.
- A PR links back to the originating issue(s), feature ID, task IDs, and relevant acceptance criteria. Use GitHub closing keywords only when the PR truly completes the issue.

Recommended relationship:

`GitHub Issue ↔ Feature Manifest → Requirement → Feature Design / ADRs → Repository Implementation Spec → Task → PR / commits`

The issue is an external tracking reference, not an additional mandatory artifact in the canonical chain.

## GitHub as an external reference provider

Issues can additionally be observed as stage-independent external references (see [Artifact-first Planning](artifact-first-planning.md)) with `provider: "github.com"`, `resource_type: "issue"`, `source` = repository node ID, and `external_id` = issue node ID. The operator reads an issue read-only (`operator.mjs reference-github <owner/repo> <issue-number>`, pinned `gh api` GETs) and stores the observation (`reference-observe`); `reference-link` then attaches typed `source`/`context`/`evidence` links to canonical artifacts. An observed reference is revision-tracked (snapshot revision, monotonic retrieval, origin rules) only after it is explicitly observed and linked; the existing `feature.tracking.github` metadata and issue trailers on commits/PRs remain valid bookkeeping but are not automatically observed or revision-tracked. An observed issue never becomes an authoritative Requirement; conflicts between the observed text and an approved artifact follow the drift handling below.

## Issue intake and classification

When an issue is selected as work input:

1. Read the full issue title, body, labels, state, comments, linked PRs, and available repository context.
2. Classify the request as one of: `bug`, `feature`, `task`, `investigation`, `documentation`, or `question`. Preserve existing labels; classification is not permission to rewrite them.
3. Extract the reported problem, desired outcome, scope, constraints, reproduction/evidence, acceptance expectations, affected repository/surfaces, and dependencies.
4. Separate facts from assumptions. Identify ambiguity, missing evidence, contradictory requests, and potential scope expansion.
5. Decide the next valid lifecycle action:
   - Clarification needed: ask focused questions in the issue; do not invent acceptance criteria.
   - Small, fully specified change: reference the issue from a task and proceed through the applicable approval gate.
   - Feature or multi-task change: draft the requirement/feature artifacts and connect them through a Feature Manifest.
   - Investigation: define a bounded question, evidence expectations, and a decision/hand-off output.
   - Question or discussion only: do not dispatch implementation.
6. Present material classification or scope uncertainty to the human before planning or execution.

An issue being open, labelled `ready`, or assigned does not by itself authorize implementation. Framework approval gates still apply.

## Create and update rules

### Create

Create an issue only when requested by the human or when the approved project workflow explicitly delegates issue creation. Before creating, search for an existing issue covering the same outcome to avoid duplicates.

A useful issue should contain:
- concise problem/context and intended outcome;
- in-scope and explicit out-of-scope items when known;
- observable acceptance criteria or a note that discovery is required;
- constraints, dependencies, evidence/reproduction steps when relevant;
- links to canonical requirement/design/task artifacts when they exist.

Use repository-supported labels and templates; do not invent labels or milestones. Keep issue bodies concise and link to detailed framework artifacts.

### Update

- Preserve human-authored intent and discussion. Make narrow, attributable edits; do not replace an issue body wholesale merely to add status.
- Update labels, assignees, milestone, or state only when authorized and when the repository's existing conventions are known.
- Add links to Feature Manifest, tasks, commits, and PRs as they become available.
- Reflect meaningful transitions such as accepted for planning, in progress, blocked, ready for review, and delivered using existing repository conventions. Prefer a concise comment when changing the body would erase useful history.
- Do not claim completion based solely on an executor reporting success. Require task acceptance and relevant verification evidence.

## Lifecycle synchronization

| Framework event | GitHub Issue action |
|---|---|
| Issue accepted as work input | Record issue reference in the Feature Manifest or task context; clarify missing information |
| Requirement/design planning begins | Comment or update with linked artifact references when useful; do not imply implementation has started |
| Human approves scope and dispatch | Mark as in progress only if repository conventions and authorization permit |
| Task starts | Update issue only when it materially improves coordination; avoid noisy per-step comments |
| Work becomes blocked | Report the blocker, its impact, owner/action needed, and whether human input is required |
| Implementation/PR is ready | Link the PR and summarize verification evidence and known limitations |
| PR merged and all issue acceptance conditions met | Close as completed, if authorized |
| Work explicitly rejected/cancelled/not planned | Close with the corresponding reason only after human decision |
| Issue reopened or scope changes | Re-run intake and traceability impact analysis; pause affected tasks when approved scope may have changed |

Issue state and framework artifact state are related but not identical. Never infer that a closed issue means all framework tasks are accepted, or that a completed task means the feature issue should be closed.

## Permissions and human approval

- Read issues and comments when repository access permits and the issue is the selected work input.
- Draft proposed issue text, labels, and links without writing to GitHub when write permission or authorization is absent.
- Create, edit, assign, label, comment, close, or reopen issues only when the user explicitly requests the action or has delegated that action in an approved workflow.
- Human approval is required for material changes to requirements, acceptance criteria, product behavior, feature scope, architecture, priority, or release intent.
- Executors may report facts, progress, blockers, and evidence. They may not silently approve scope changes or close an issue to conceal incomplete work.

## Conflict and drift handling

1. Treat approved framework artifacts as authoritative for requirements, design, architecture decisions, task scope, and acceptance criteria.
2. Treat the latest human-authored issue discussion as important evidence of intent, but not as an implicit approval to mutate canonical artifacts.
3. If issue text conflicts with an approved artifact, pause affected work, identify the exact conflict, and request human resolution.
4. If an approved artifact changes, run the Artifact Traceability impact procedure and update the issue summary/links only after approval.
5. If the issue changes while work is running, compare the new content with the task's source revisions. Continue only if there is no material impact; otherwise pause affected tasks.
6. Keep a minimal audit trail: issue URL/number, relevant comments or timestamps, linked artifact revisions, task IDs, PR, and decisions. Do not copy entire issue threads into context packages.

## Context engineering

For an executor, include only:
- issue title and concise problem/outcome summary;
- issue URL and relevant discussion excerpts when they affect the task;
- canonical requirement/design/ADR/implementation/task references and revisions;
- task-specific acceptance criteria and approved scope;
- relevant PR/commit references if needed.

Do not pass the full issue history or unrelated comments by default. The task spec and context package remain the execution contract.

## Completion and closure

Close an issue as completed only when:
- its acceptance conditions are satisfied;
- all linked required tasks are accepted;
- required feature-level verification/review has passed;
- the relevant PR is merged (unless the issue explicitly tracks work that does not require a PR); and
- closure is authorized by the user or approved workflow.

If only part of the work is complete, keep the issue open and report the completed and remaining scope. Use the correct close reason for cancelled or not-planned work; do not label incomplete work as completed.

## Related policies

- [Artifact Traceability](artifact-traceability.md)
- [Git Delivery](git-delivery.md)
- [Skill Selection](skill-selection.md)
