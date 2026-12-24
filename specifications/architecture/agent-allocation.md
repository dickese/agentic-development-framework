# Agent Allocation

## Ownership

The proposed ownership baseline is that Framework Core owns the runtime-independent allocation policy and the capability requirements expressible in Task specifications. The Orchestrator executes the allocation procedure for each dispatch and records the selected profile and rationale on the Execution Attempt. Runtime adapters discover and report capabilities of the actual runtime environment; they do not choose which Task should run or own allocation policy. This responsibility split is under architectural evaluation; the implementation engine remains undecided.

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

The Core defines the policy and interprets Task requirements. The Orchestrator performs the following procedure at dispatch time:

1. Read the approved Task revision, current step, hard capability requirements, and preferences from Core.
2. Discover available executor profiles through the selected Runtime Adapter using the Runtime Capability Model.
3. Filter profiles that fail hard constraints: capability, authentication, tool access, workspace compatibility, policy, or concurrency.
4. Score eligible profiles for quality, reliability, availability, latency, and cost.
5. Select a profile and record the reason, capability snapshot, and adapter/runtime version on the Attempt.
6. Check Framework dispatch authorization and workspace/concurrency constraints before dispatch.
7. Request execution through the selected adapter.

Illustrative score: `score = wC·capability + wQ·quality + wR·reliability + wA·availability − wL·latency − wK·cost`. Hard constraints are filters, not weighted preferences.

## Roles and profiles

Roles describe responsibilities (planner, backend developer, frontend developer, general coder, reviewer, QA verifier, visual reviewer). Executor profiles describe concrete runtime/model/tool configurations. Keep roles reusable; do not create a new role for each task.

## Parallelism

The Orchestrator schedules only independent work with stable interfaces. Parallelize only when dependencies, workspace isolation, concurrency limits, and write scopes permit it. Backend and frontend tasks may run concurrently after the contract is agreed. Do not allow concurrent writes to the same files. Use isolated worktrees/workspaces and an explicit integration step where needed.

Typical policy:
- Small scoped fix: one executor.
- Independent backend/frontend deliverables: up to two implementation executors.
- Review: separate reviewer when risk or policy requires independence.
- Do not spawn agents merely because a workflow contains multiple phases.

## Fallback

The Orchestrator may select a fallback only if it satisfies the same hard constraints and equivalent permissions. Record fallback reason and profile. Never silently downgrade required verification or security capability.

See [Runtime Capability Model](runtime-capability-model.md) and [Execution Governance](execution-governance.md).
