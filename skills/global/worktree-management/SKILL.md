---
id: worktree-management
version: 1.0.0
category: workflow
purpose: Safely allocate, reconcile, integrate, retain, and clean up managed Git worktrees used by parallel executions.
description: "Safely allocate, reconcile, integrate, retain, and clean up managed Git worktrees used by parallel executions."
triggers: [parallel-task-dispatch, task-integration, task-execution-ended, feature-merged, worktree-maintenance]
exclusions: [discussion-only, unmanaged-user-workspace]
prerequisites: [condition:repository-identified, skill:git-delivery]
outputs: [worktree-registration, integration-handoff, cleanup-report, cleanup-audit]
conflicts: []
context:
  priority: conditional
  estimated_tokens: 1700
sources:
  - framework: specifications/architecture/worktree-lifecycle.md
    concepts: [worktree-lifecycle, worktree-cleanup, integration-coordination]
---

# Worktree Management

Follow \`specifications/architecture/worktree-lifecycle.md\` as the canonical policy.

## Allocation

1. Register the repository, managed path, task/attempt, owner/session, branch, target branch, base SHA, and retention policy before dispatch.
2. Allocate one writable worktree and branch per concurrently executing task.
3. Ensure no active execution owns the same branch or worktree.
4. Keep the shared feature branch writable only by the integration coordinator.
5. Never automatically manage the primary checkout or an explicitly persistent workspace.

## Handoff and integration

1. When implementation ends, mark the worktree finalizing; do not remove it.
2. Confirm the session is stopped and hand off the task branch, commit SHA, changed-file summary, verification evidence, and unresolved concerns.
3. Let the integration coordinator serialize merges into the feature branch.
4. Keep the worktree when integration, review, or verification fails.
5. After integration, re-check branch reachability and actual workspace status before marking eligible.

## Cleanup

1. Treat the orchestrator as the sole authority for removal and branch deletion.
2. Acquire a cleanup lock and reconcile execution/session state.
3. Validate the exact registered path, repository, branch, and actual \`git worktree list --porcelain\` entry.
4. Check tracked and untracked changes and confirm all required commits are reachable from the target branch.
5. If any state is dirty, active, unmerged, persistent, or ambiguous, retain or block the worktree.
6. Remove eligible worktrees using the normal non-force Git operation.
7. Verify removal and record the outcome before considering branch deletion separately.
8. Produce a dry-run report for periodic/bulk cleanup and use age only to select candidates for inspection.
9. Reconcile partial failures before retrying; never assume a failed cleanup did nothing.

## Forbidden routine actions

- Do not run \`git worktree remove --force\`.
- Do not run broad \`git clean -fdx\` against managed or user workspaces.
- Do not delete a branch while its worktree exists or while its commits are not integrated.
- Do not delete based only on task status, age, missing session metadata, or a worker's assertion.
- Do not run actual \`git worktree prune\` until dry-run results and absent directories are verified.
- Do not let an implementation agent remove its own worktree.

When cleanup cannot be proven safe, prefer disk usage over data loss: mark the record blocked/retained and report the exact reason.
