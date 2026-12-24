# Git Delivery Policy

## Purpose

Define a consistent delivery boundary for task commits, feature branches, pull requests, merge decisions, and post-merge cleanup. This policy is runtime-independent; adapters may implement it using the available Git host and workspace tools.

GitHub Issue intake, traceability, permissions, lifecycle synchronization, and closure are governed by [GitHub Issue Integration](github-issue-integration.md). This document defines only the Git delivery touchpoints.

## Delivery hierarchy

- **Task commit:** records one independently completed and reviewed task.
- **Feature branch:** integrates the commits belonging to one feature or independently deliverable unit.
- **Pull request:** reviews and integrates the feature as a whole.
- **Target branch:** receives the completed feature, normally `main`.

Task completion, feature completion, and PR merge are distinct events. A task may become accepted after its task-level checks and review pass; it does not need to wait for the feature PR to merge.

## Branch strategy

1. Create one feature branch from the agreed target branch for a feature, for example `feature/issue-123-image-upload`.
2. For parallel implementation, allocate a distinct task branch and managed worktree to each concurrently executing task, for example `task/task-001-upload-api`.
3. For serial tasks, the orchestrator may use the feature branch directly when there is no concurrent writer.
4. Never allow multiple agents to write or commit concurrently to the same branch/worktree.
5. Only the integration coordinator may merge task branches into the shared feature branch.
6. Task branches must identify their target feature branch and task owner in execution metadata.
7. Do not force-push or rewrite published history unless an explicitly approved recovery procedure requires it.

## Task commit policy

Create the default task commit only after all of the following are true:

- The task acceptance criteria are satisfied.
- Required risk-based verification checks have passed and evidence is recorded.
- Required independent review has no unresolved blocking findings.
- The staged diff contains only changes owned by that task.
- No unresolved scope change or ownership conflict remains.

Use one coherent commit per completed task by default, not one commit per acceptance criterion or implementation slice. Additional commits are allowed when they represent a meaningful checkpoint or recovery boundary and are explained in the task evidence.

If verification or review fails, refine or retry the task; do not create a completion commit that implies acceptance. Do not stage unrelated files, secrets, local configuration, generated artifacts, or another worker's changes.

### Commit message

Use Conventional Commits:

```text
<type>(<scope>): <description>

Task: TASK-001
Issue: #123
```

Allowed common types: `feat`, `fix`, `refactor`, `test`, `docs`, `chore`, `perf`, `ci`. Scope is optional when it adds no useful information. Task and Issue trailers are included when their identifiers exist.

## Integration policy

1. The task owner completes, verifies, reviews, and commits on its own task branch.
2. The orchestrator records the task commit SHA and checks that the task branch is ready to integrate.
3. The integration coordinator checks the target feature branch head and compares it with the base observed when the task was prepared.
4. Integrate one task branch at a time. Re-check the target head before each merge; never assume a previously inspected head is still current.
5. Prefer a normal non-force merge into the feature branch so task history and provenance remain recoverable.
6. If the task branch is behind the feature branch, assess whether it can be merged safely. Resolve conflicts through the task owner or integration coordinator with explicit diff review and targeted verification.
7. Never resolve conflicts by blindly selecting `ours` or `theirs`, discarding unknown changes, or force-updating the shared branch.
8. Run the relevant integration checks after each material integration and the feature-level verification before PR readiness.
9. Record source branch, target branch, source commit, resulting target commit, merge result, and verification evidence.

The integration coordinator is the only writer to the shared feature branch during parallel integration. A failed or ambiguous merge leaves the task branch and worktree retained for recovery.

## Pull request policy

- Default to one PR per feature or independently deliverable unit, not one PR per task.
- Task commits accumulate on the feature branch; the PR is the feature-level integration/review boundary.
- A draft PR may be opened after the first useful commit for a large feature. Keep it updated and mark it ready only after integration and feature-level verification.
- A small feature may open its PR only after integration and verification.
- A task may have its own PR only when it is independently releasable, has a clear integration boundary, and can be merged without depending on sibling tasks.

PR descriptions should include the originating GitHub Issue(s), feature ID, feature summary, acceptance criteria, task IDs/commits, verification evidence, agent review result, and known risks or limitations. Link the PR from each relevant issue. Use closing keywords such as `Closes #123` only when merging that PR will satisfy the issue's full acceptance conditions; otherwise use a plain reference such as `Refs #123`.

## Merge policy

Merge eligibility is risk-based:

| Risk | Default merge condition |
|---|---|
| Low | Required CI and independent agent review pass; auto-merge is allowed |
| Medium | Required CI and independent agent review pass; auto-merge is allowed unless project policy requires human approval |
| High | Explicit human approval plus required checks and review |
| Critical | Explicit human approval, all applicable checks, independent review, and any required security/release approval |

Scope or architecture changes, unresolved blocking findings, data-destructive actions, irreversible operations, and policy exceptions require human approval.

GitHub auto-merge can enforce only the required reviews and status checks configured on the repository. If agent review is a merge prerequisite, publish its result as a required GitHub check/status (for example, `agent-review`). A local review report alone is not enforceable by GitHub auto-merge. Never treat a missing check as a pass.

For a clean linear `main`, squash merge is the default. Use rebase or merge commits only when preserving individual task commits in the target branch is an explicit project requirement. Enable automatic deletion of merged PR branches where appropriate; local worktree cleanup remains a separate responsibility.

## Post-merge

After a PR is merged:

1. Record the merge commit and final PR state.
2. Update feature/task/issue delivery metadata according to [GitHub Issue Integration](github-issue-integration.md).
3. Mark associated task worktrees and branches for reconciliation.
4. Remove only managed worktrees that pass the Worktree Lifecycle Policy.
5. Delete local or remote task/feature branches only after confirming they are fully integrated and no longer required.
6. Preserve evidence and attempt history even after the workspace is removed.

See [Worktree Lifecycle](worktree-lifecycle.md) for workspace cleanup safeguards.
