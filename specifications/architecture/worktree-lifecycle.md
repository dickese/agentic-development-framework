# Worktree Lifecycle Policy

## Purpose

Define safe ownership, integration, retention, and cleanup for Git worktrees used by parallel agents. The orchestrator owns lifecycle decisions; coding agents must not independently remove shared or managed worktrees.

## Lifecycle

A managed worktree follows these logical states:

- \`reserved\`: registered and allocated but execution has not started.
- \`active\`: an execution/session may be using the worktree.
- \`finalizing\`: implementation has stopped and task verification/review/integration is in progress.
- \`eligible\`: execution is confirmed stopped, changes are accounted for, and cleanup preconditions pass.
- \`retained\`: workspace must be preserved for continuation, recovery, or unresolved changes.
- \`blocked\`: state is ambiguous or a safety precondition failed; no destructive action is allowed.
- \`removed\`: worktree removal succeeded and the result was recorded.

A state transition must be recorded with timestamp, reason, task/attempt identity, branch, path, and relevant commit SHAs. Task lifecycle and worktree lifecycle are separate state machines.

## Registration and ownership

Every managed worktree must be registered before dispatch with at least:

- repository identity and canonical repository path;
- worktree path and whether it is inside the framework-managed worktree root;
- task ID, execution attempt ID, and owning agent/session;
- task branch and intended target branch;
- base commit SHA observed at creation;
- creation time and last activity time;
- persistence/cleanup policy;
- current lifecycle state.

The orchestrator is the lifecycle authority. A worker may modify files and commit only within its assigned workspace and branch. A worker may report that a workspace is ready for cleanup, but must not remove the worktree, delete its branch, or prune repository metadata.

Do not register a user's primary checkout or an explicitly persistent workspace as an automatically removable worktree.

## Parallel workspace rules

1. Each concurrently executing task receives a separate worktree and branch.
2. Two active agents must never share a writable worktree or branch.
3. The feature branch is a shared integration target, not a concurrent worker workspace.
4. Only the integration coordinator writes to the shared feature branch.
5. A task worktree remains available until its task changes are integrated and execution has stopped.
6. Worktree paths must be resolved from registered metadata and checked to be inside the expected repository/worktree root before any destructive operation.

## Integration and cleanup eligibility

A worktree becomes \`eligible\` only when every applicable condition is verified:

- The owning execution/session has ended; no agent or process is still expected to use the workspace.
- Required task acceptance criteria, verification, and independent review have passed.
- All commits that must be retained are integrated into the registered target branch.
- The worktree has no uncommitted tracked changes and no untracked files that may contain user or agent work.
- No task-specific commit remains outside the target branch.
- The worktree is not primary, persistent, or protected by an explicit retention request.
- The registered path, branch, repository, and actual Git worktree metadata agree.

Use actual Git state, not task status alone. A task marked \`done\` does not prove that its changes were merged or that its worktree is safe to remove.

Recommended checks include:

- \`git status --porcelain=v1 --untracked-files=all\` to detect tracked and untracked changes;
- \`git diff\` and \`git diff --cached\` to inspect unstaged and staged changes;
- \`git log <target>..<task-branch>\` to detect commits not reachable from the target;
- \`git merge-base --is-ancestor <task-branch> <target>\` to confirm full integration;
- \`git worktree list --porcelain\` to verify actual worktree registration and paths.

Commands are examples; adapters must account for platform and Git version differences. If any check fails, is unavailable, or returns ambiguous data, mark the worktree \`retained\` or \`blocked\`; do not guess.

## Removal procedure

1. Acquire an orchestrator-level cleanup lock for the repository/worktree record to prevent concurrent lifecycle operations.
2. Reconcile the execution/session state and confirm no active owner.
3. Resolve and validate the registered path; reject unexpected paths and primary worktrees.
4. Re-run Git status and commit-reachability checks immediately before removal.
5. Confirm no uncommitted or untracked work will be lost. Ignored build/cache files may be removed with the ephemeral workspace, but never run broad clean commands against the repository or outside the registered worktree.
6. Remove the worktree using the normal non-force operation, such as \`git worktree remove <path>\`.
7. Verify the path is absent and the worktree is no longer listed.
8. Mark the registry record \`removed\` and retain a cleanup audit record.
9. Consider branch deletion separately, only after confirming integration and checking that no open PR, active execution, or other worktree depends on the branch.

Do not use \`git worktree remove --force\`, \`git clean -fdx\`, forced branch deletion, or force-push as routine cleanup. A force operation requires an explicit recovery decision, a verified backup/preservation of valuable changes, and human approval when data loss is possible.

Worktree removal and branch deletion are separate operations. Failure to remove a worktree must not trigger branch deletion. Failure to delete a branch does not justify force-removing a worktree.

## Retention and failure handling

Retain the worktree when any of the following applies:

- the execution/session may still be active;
- there are dirty or untracked files;
- commits are not integrated;
- review or verification has unresolved blocking findings;
- merge conflicts or integration checks failed;
- repository/worktree metadata does not match;
- the path is persistent, user-owned, or outside the managed root;
- cleanup outcome is uncertain.

For cancelled or failed tasks, preserve any unmerged commits or uncommitted work before cleanup. A failed task is not automatically disposable. Recovery may create a new attempt/worktree after the prior attempt has been safely archived or explicitly abandoned.

## Reconciliation and stale worktrees

Run reconciliation on these triggers:

- after a task is integrated and its execution has ended;
- after a feature PR is merged or closed;
- during periodic maintenance.

Suggested configurable defaults: mark inactive worktrees as stale candidates after 24 hours and perform a deeper reconciliation after 72 hours. Age or inactivity is only a trigger for inspection, never sufficient authorization to delete.

Reconciliation must classify each worktree as eligible, retained, or blocked and produce a dry-run report before bulk cleanup. Orphaned worktrees with no matching active execution must be inspected for dirty state, unmerged commits, and recoverable artifacts. Never interpret a missing execution record as proof that the workspace is disposable.

Use \`git worktree prune --dry-run\` to inspect stale administrative metadata. Run actual prune only after confirming the corresponding worktree directory is absent and no recoverable work remains. Pruning metadata is not a substitute for safely removing a worktree.

## Idempotency and audit

Cleanup must be idempotent: retrying after a partial failure must reconcile actual Git state and continue safely without deleting unrelated resources. Record:

- worktree and branch identity;
- task and attempt IDs;
- target branch and commit reachability result;
- pre-removal status;
- cleanup actor and reason;
- removal/prune result and timestamp;
- branch deletion result, recorded separately.

A dry-run report should list eligible, retained, and blocked worktrees with reasons and proposed actions. The orchestrator must not execute destructive actions for blocked or retained entries.
