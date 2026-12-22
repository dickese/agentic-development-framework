# Agent Allocation

## Principle

Task specifications express required capabilities and constraints, not fixed runtime names. Resolve an executor dynamically at dispatch time.

## Capability examples

- Language/framework implementation.
- Repository navigation and code editing.
- Shell/test execution.
- Browser or simulator interaction.
- Visual inspection.
- Independent code review.
- Security analysis.
- Long-running workflow support.

## Allocation pipeline

1. Extract required capabilities and constraints from the approved task and current step.
2. Discover executor profiles that are available in the current environment.
3. Filter profiles that fail hard constraints: capability, authentication, tool access, workspace compatibility, policy, or concurrency.
4. Score eligible profiles for quality, reliability, availability, latency, and cost.
5. Select a profile and record the reason.
6. Verify workspace isolation and dispatch limits.
7. Dispatch and record the chosen profile in the execution attempt.

Illustrative score: `score = wC·capability + wQ·quality + wR·reliability + wA·availability − wL·latency − wK·cost`. Hard constraints are filters, not weighted preferences.

## Roles and profiles

Roles describe responsibilities (planner, backend developer, frontend developer, general coder, reviewer, QA verifier, visual reviewer). Executor profiles describe concrete runtime/model/tool configurations. Keep roles reusable; do not create a new role for each task.

## Parallelism

Parallelize only independent work with stable interfaces. Backend and frontend tasks may run concurrently after the contract is agreed. Do not allow concurrent writes to the same files. Use isolated worktrees/workspaces and an explicit integration step where needed.

Typical policy:
- Small scoped fix: one executor.
- Independent backend/frontend deliverables: up to two implementation executors.
- Review: separate reviewer when risk or policy requires independence.
- Do not spawn agents merely because a workflow contains multiple phases.

## Fallback

Fallback is allowed only to a profile that satisfies the same hard constraints and has equivalent permissions. Record fallback reason and profile. Never silently downgrade required verification or security capability.

## Initial integration status

OpenCode through the configured 9Router endpoint is the first verified executor path. Codex execution through LoopForge is pending a separate validation of authentication, runtime, workspace, tool behavior, and subscription compatibility.
