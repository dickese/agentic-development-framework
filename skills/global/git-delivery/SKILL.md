---
id: git-delivery
version: 1.0.0
category: workflow
purpose: Apply framework Git policies for task commits, feature integration, pull requests, and risk-based merge decisions.
description: "Apply framework Git policies for task commits, feature integration, pull requests, and risk-based merge decisions."
triggers: [approved-implementation-task, task-ready-for-commit, feature-integration, pull-request-delivery]
exclusions: [discussion-only, research-only]
prerequisites: [condition:approved-task, skill:code-review]
outputs: [task-commit, integration-evidence, pull-request, delivery-record]
conflicts: []
context:
  priority: conditional
  estimated_tokens: 1500
sources:
  - framework: specifications/architecture/git-delivery.md
    concepts: [git-delivery, task-commit, feature-integration, pull-request]
---

# Git Delivery

Follow \`specifications/architecture/git-delivery.md\` as the canonical policy.

1. Confirm repository, target branch, feature branch, task branch, task ID, and write ownership before changing Git state.
2. For parallel work, use the task's assigned branch/worktree. Never commit to another worker's branch or the shared feature branch.
3. Before committing, verify task acceptance criteria, required checks, independent review, and scope ownership.
4. Inspect the complete staged diff. Stage only task-owned files and exclude secrets, local configuration, unrelated changes, and generated artifacts.
5. Create a coherent task commit using the Conventional Commit format and task/issue trailers when available. Do not commit every implementation slice by default.
6. Report commit SHA, changed files, checks, review verdict, and any unverified areas.
7. Hand off the task branch to the integration coordinator. Do not independently merge into the shared feature branch.
8. The integration coordinator serializes merges, checks target freshness, handles conflicts explicitly, and runs integration checks.
9. Create or update one feature-level PR by default. Include issue, acceptance criteria, task commits, verification evidence, agent review, and risks.
10. Apply risk-based merge policy. Agent review must be a required host check/status if the Git host is expected to enforce it.
11. Preserve evidence and update task/feature/issue delivery metadata after merge.

## Guardrails

- Never use force-push or rewrite shared/published history as a routine operation.
- Never mark a task accepted based only on successful command execution.
- Never auto-merge when a required check is missing, pending, or failed.
- High/Critical risk, scope changes, irreversible operations, and unresolved blockers require human approval.
- Worktree removal and branch deletion are governed separately by \`worktree-management\`.
