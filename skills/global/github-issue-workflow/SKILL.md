---
id: github-issue-workflow
version: 1.0.0
category: workflow
purpose: Intake, classify, connect, and synchronize GitHub Issues with approved framework artifacts, tasks, pull requests, and delivery state.
description: "Intake, classify, connect, and synchronize GitHub Issues with approved framework artifacts, tasks, pull requests, and delivery state."
triggers: [github-issue-mentioned, issue-driven-work, create-or-update-github-issue, issue-status-synchronization]
exclusions: [discussion-without-issue-action, git-delivery-without-issue-reference]
prerequisites: [skill:framework-artifact-authoring, condition:github-tool-available-when-writing]
outputs: [issue-intake-summary, issue-artifact-links, issue-lifecycle-update, issue-delivery-summary]
conflicts: []
context:
  priority: conditional
  estimated_tokens: 1800
sources:
  - framework: specifications/architecture/github-issue-integration.md
    concepts: [github-issue-integration, issue-intake, issue-lifecycle-synchronization]
---

# GitHub Issue Workflow

Follow `specifications/architecture/github-issue-integration.md` as the canonical policy. This skill coordinates GitHub tracking with framework artifacts; it does not replace task planning or Git delivery.

## 1. Intake

1. Confirm the repository and issue identity. Read the issue body, labels, state, relevant comments, and linked PRs when tools permit.
2. Classify it as bug, feature, task, investigation, documentation, or question.
3. Extract problem, intended outcome, scope, constraints, evidence, acceptance expectations, affected repositories, and dependencies.
4. Separate confirmed facts from assumptions. Identify missing information, contradictions, duplicates, and possible scope changes.
5. Decide whether the issue is ready for clarification, discovery/design, task planning, implementation, or discussion only.
6. Do not treat an open/assigned/labelled issue as implementation approval.

## 2. Connect to framework artifacts

1. For a small, fully specified change, link the issue from the task context and relevant task/commit/PR metadata; do not create a feature document just to hold one link.
2. For feature or multi-task work, connect the issue to the Feature Manifest using the optional `feature.tracking.github.issues` reference defined by the feature schema.
3. Preserve the canonical chain: Requirement → Feature Design/ADRs → Repository Implementation Spec → Task.
4. Link stable artifact IDs and repository-relative paths from the issue. Keep detailed specifications in version-controlled framework artifacts, not duplicated in the issue body.
5. Keep GitHub Issue as a tracking/discussion object. Do not turn it into a substitute for a framework Task.

## 3. Create or update an issue

1. Search for an existing issue before creating a new one.
2. Create only when the human requests it or an approved workflow explicitly delegates issue creation.
3. Use repository-supported templates and labels; inspect existing conventions rather than inventing them.
4. Keep updates narrow. Preserve human-authored intent and discussion; prefer a comment for progress updates when editing the body would erase history.
5. Before writing, verify tool availability, target repository, issue number, authorization, and exact intended mutation.
6. If write access or authorization is missing, return a ready-to-apply proposal instead of claiming the issue was changed.

## 4. Synchronize lifecycle

- At intake: record the issue URL/number in the Feature Manifest or task context.
- At approval/dispatch: update status only when authorized and useful.
- At task start: avoid noisy per-step comments.
- When blocked: report the concrete blocker, impact, required decision/action, and affected task IDs.
- At PR readiness: link the PR and provide concise verification evidence and known limitations.
- After merge: update feature/task/issue delivery metadata.
- Close only when issue acceptance conditions, linked required tasks, and feature-level checks are complete and the PR is merged (unless no PR is applicable). Respect the approved close reason.

Do not assume the GitHub issue state and framework artifact state are interchangeable.

## 5. Handle drift and scope changes

1. Compare issue changes with the task's approved source revisions.
2. If issue discussion conflicts with approved requirements, design, ADRs, implementation spec, or task scope, pause affected work and request human resolution.
3. For approved scope changes, run Artifact Traceability impact analysis, update affected artifacts, and recompile task context before resuming.
4. Preserve prior attempts and evidence against the revisions they used.

## 6. Context handoff

Pass executors a concise issue summary, URL, only relevant discussion excerpts, canonical artifact references/revisions, approved task scope/ACs, and necessary PR/commit references. Do not inject the full issue thread into every executor context.

## Guardrails

- Human approval gates and artifact authority always take precedence over issue labels or status.
- Never silently modify approved scope, acceptance criteria, architecture, priority, or release intent.
- Never close an issue to indicate progress or hide incomplete work.
- Never claim a GitHub mutation succeeded unless the connected tool confirms it.
- Delegate task decomposition to `task-planning` and commits/PRs/merge decisions to `git-delivery`; do not duplicate those procedures here.
